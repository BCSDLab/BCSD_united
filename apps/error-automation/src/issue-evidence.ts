import { safeFrame, safeMessage, safePath } from './issue-display';
import { extractStackFrames } from './tail';
import type { Env, Identity } from './types';

type Profile = 'image' | 'graduation' | 'lifetime' | 'other';
type Trace = {
  worker: 'koin-web' | 'koin-api';
  route: string;
  at: number;
  status: number | null;
  version: null;
  events: { at: number; kind: 'cache_match' | 'cache_put' | 'fetch' | 'log' | 'span' }[];
  omitted: number;
  failure: 'connection' | 'promise' | 'unknown';
};
export type IssueEvidence = {
  path: string | null;
  method: string | null;
  status: number | null;
  message: string;
  frames: string[];
  at: number | null;
};
export type IssueDraft = {
  title: string;
  body: string;
  profile: Profile;
  cached: boolean;
  trace?: Trace;
  evidence: IssueEvidence;
  notFoundCandidate?: true;
};

const CF_ACCOUNT = 'abe06b869950de952decf9df29c6f1a3';
const SENTRY_PROJECTS = ['koin-united-prod', 'koin-united-preview'] as const;
const CF_PROJECTS = ['koin-web', 'koin-api'] as const;
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD'];
const MAX_JSON = 500_000;
const MAX_TIME = 8_640_000_000_000_000 - 9 * 3_600_000;

class ProviderNotFound extends Error {}

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}
function timestamp(value: unknown, upper: number): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0 && (value as number) <= Math.min(upper, MAX_TIME);
}
function kst(value: number): string {
  return new Date(value + 9 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ');
}
function methodOf(value: unknown): string | null {
  return typeof value === 'string' && METHODS.includes(value.toUpperCase()) ? value.toUpperCase() : null;
}
function route(method: string | null, path: string | null): string {
  return path ? `${method ? `${method} ` : ''}${path}` : '없음';
}
function statusCode(value: unknown): number | null {
  const numeric = typeof value === 'string' && /^[1-5][0-9]{2}$/.test(value) ? Number(value) : value;
  return Number.isInteger(numeric) && (numeric as number) >= 100 && (numeric as number) <= 599
    ? (numeric as number)
    : null;
}
function sentryRequest(
  env: Env,
  project: string,
  event: Record<string, unknown>,
): { path: string | null; method: string | null } {
  const configured = record(JSON.parse(env.SENTRY_PROJECT_HOSTS))?.[project];
  if (
    !Array.isArray(configured) ||
    !configured.length ||
    configured.some((host) => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host))
  )
    throw new Error('Invalid Sentry project host configuration');
  for (const item of Array.isArray(event.entries) ? event.entries.slice(0, 20) : []) {
    const entry = record(item);
    if (entry?.type !== 'request') continue;
    const data = record(entry.data);
    if (typeof data?.url !== 'string') continue;
    const direct = safePath(data.url);
    if (direct) return { path: direct, method: methodOf(data.method) };
    try {
      const url = new URL(data.url);
      if (
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        configured.includes(url.hostname) &&
        safePath(url.pathname)
      )
        return { path: safePath(url.pathname), method: methodOf(data.method) };
    } catch {
      // Invalid provider URL is not evidence of an application route.
    }
  }
  const tags = record(event.tags);
  const entries = Array.isArray(event.tags) ? event.tags.slice(0, 30).map(record) : [];
  const tag = (key: string) => tags?.[key] ?? entries.find((item) => item?.key === key)?.value;
  // A concrete URL tag is more useful than a parameterized transaction label.
  const urlTag = tag('url');
  if (typeof urlTag === 'string') {
    try {
      const url = new URL(urlTag);
      const path = safePath(url.pathname);
      if (
        path &&
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        configured.includes(url.hostname)
      )
        return { path, method: null };
    } catch {
      // A tag is not proof of an application URL.
    }
  }
  for (const value of [event.transaction, tag('transaction')]) {
    if (typeof value !== 'string') continue;
    const match = /^(?:(GET|POST|HEAD|PUT|DELETE|PATCH) )?(\/\S*)$/.exec(value);
    const path = safePath(match?.[2]);
    if (path) return { path, method: match?.[1] ?? null };
  }
  return { path: null, method: null };
}

async function providerJson(url: string, token: string): Promise<Record<string, unknown>> {
  if (!token) throw new Error('Issue evidence credential unavailable');
  const response = await fetch(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  });
  if (response.status === 404) {
    await response.body?.cancel();
    throw new ProviderNotFound('Provider issue not found');
  }
  if (!response.ok || response.status >= 300 || !response.body) {
    await response.body?.cancel();
    throw new Error('Issue evidence provider unavailable');
  }
  let size = 0;
  const bounded = response.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        size += chunk.byteLength;
        if (size > MAX_JSON) throw new Error('Issue evidence response exceeds limit');
        controller.enqueue(chunk);
      },
    }),
  );
  const body = record(await new Response(bounded).json());
  if (!body) throw new Error('Invalid issue evidence response');
  return body;
}

async function storedEvidence(
  env: Env,
  identity: Identity,
): Promise<{ path: string; method: string; frames: string[] } | null> {
  if (!env.ERROR_ISSUES) return null;
  const key =
    identity.source === 'sentry'
      ? `sentry/${identity.scope.organization}/${identity.project}/${identity.sourceId}`
      : `cloudflare/${identity.scope.accountId}/${identity.scope.policyId}/${identity.project}/${identity.sourceId}`;
  const response = await env.ERROR_ISSUES.get(env.ERROR_ISSUES.idFromName(key)).fetch(
    'https://error-dispatch.internal/diagnostics',
  );
  if (response.status === 404) {
    await response.body?.cancel();
    return null;
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Stored issue evidence unavailable');
  }
  const stored = record(await response.json());
  const proof = record(record(stored?.details)?.verifiedEvidence);
  const data = record(proof?.data);
  if (
    JSON.stringify(stored?.identity) !== JSON.stringify(identity) ||
    !proof ||
    !data ||
    proof.requestMethod !== 'GET' ||
    data.source !== identity.source ||
    data.issueId !== identity.sourceId ||
    (identity.source === 'cloudflare' && data.workerName !== identity.project)
  )
    return null;
  const path = safePath(proof.route);
  if (!path || path !== proof.route) return null;
  const frames = Array.isArray(data.sourceFrames)
    ? data.sourceFrames.slice(0, 12).flatMap((frame) => {
        const safe = safeFrame(frame, identity.app);
        return safe ? [safe] : [];
      })
    : [];
  return { path, method: 'GET', frames };
}

function sentryExceptions(event: Record<string, unknown>): { type: unknown; message: unknown; frames: string[] } {
  const collected: string[] = [];
  let type: unknown;
  let message: unknown;
  if (!Array.isArray(event.entries)) return { type, message, frames: collected };
  for (const entryValue of event.entries.slice(0, 20)) {
    const entry = record(entryValue);
    if (entry?.type !== 'exception') continue;
    const values = record(entry.data)?.values;
    if (!Array.isArray(values)) continue;
    for (const exceptionValue of values.slice(0, 5)) {
      const exception = record(exceptionValue);
      if (!exception) continue;
      type ??= exception.type;
      message ??= exception.value;
      const frames = record(exception.stacktrace)?.frames;
      if (!Array.isArray(frames)) continue;
      for (const frameValue of frames.slice(-40).reverse()) {
        const frame = record(frameValue);
        if (frame?.inApp !== true) continue;
        const safe = safeFrame(frame, 'web');
        if (safe && !collected.includes(safe) && collected.length < 12) collected.push(safe);
      }
    }
  }
  return { type, message, frames: collected };
}

async function sentryDraft(
  env: Env,
  identity: Extract<Identity, { source: 'sentry' }>,
  observedAt: number,
): Promise<IssueDraft | null> {
  if (
    identity.scope.organization !== 'bcsd' ||
    env.SENTRY_ORGANIZATION !== 'bcsd' ||
    !SENTRY_PROJECTS.includes(identity.project as (typeof SENTRY_PROJECTS)[number]) ||
    identity.app !== 'web' ||
    !/^[1-9][0-9]*$/.test(identity.sourceId) ||
    !env.SENTRY_READ_TOKEN
  )
    throw new Error('Invalid Sentry issue scope');
  const endpoint = `https://sentry.io/api/0/organizations/${identity.scope.organization}/issues/${identity.sourceId}/`;
  let issue: Record<string, unknown>;
  try {
    issue = await providerJson(endpoint, env.SENTRY_READ_TOKEN);
  } catch (error) {
    if (error instanceof ProviderNotFound) return null;
    throw error;
  }
  if (String(issue.id) !== identity.sourceId || record(issue.project)?.slug !== identity.project)
    throw new Error('Unexpected Sentry issue identity');
  if (issue.status === 'resolved' || issue.status === 'ignored') return null;
  if (issue.status !== 'unresolved') throw new Error('Unexpected Sentry issue status');
  // The canonical issue may still be open after the last event has expired.
  let event: Record<string, unknown> | undefined;
  try {
    event = await providerJson(`${endpoint}events/latest/`, env.SENTRY_READ_TOKEN);
  } catch (error) {
    if (!(error instanceof ProviderNotFound)) throw error;
  }
  if (event?.groupID !== undefined && String(event.groupID) !== identity.sourceId)
    throw new Error('Unexpected Sentry event identity');
  const browserEvent =
    event?.platform === 'javascript' && record(event.sdk)?.name === 'sentry.javascript.react' ? event : null;
  const exception = browserEvent ? sentryExceptions(browserEvent) : null;
  const metadata = record(issue.metadata);
  const categoryType = exception?.type ?? metadata?.type;
  const category =
    typeof categoryType === 'string' &&
    ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError'].includes(categoryType)
      ? `브라우저 ${categoryType}`
      : '브라우저 오류';
  const request = browserEvent ? sentryRequest(env, identity.project, browserEvent) : { path: null, method: null };
  const path = request.path ?? safePath(issue.culprit);
  const method = request.method;
  const frames = exception?.frames ?? [];
  const message =
    safeMessage(exception?.message) || safeMessage(metadata?.value) || safeMessage(issue.title) || category;
  const requestEntry =
    browserEvent && Array.isArray(browserEvent.entries)
      ? browserEvent.entries.find((entry) => record(entry)?.type === 'request')
      : null;
  const requestData = record(record(requestEntry)?.data);
  const status = statusCode(record(requestData?.response)?.status_code ?? requestData?.status_code);
  const eventDate = browserEvent?.dateCreated ?? browserEvent?.dateReceived;
  const eventTime = typeof eventDate === 'string' ? Date.parse(eventDate) : NaN;
  const evidence: IssueEvidence = {
    path,
    method,
    status,
    message,
    frames,
    at:
      Number.isSafeInteger(eventTime) && eventTime > 0 && eventTime <= Date.now() + 60_000
        ? eventTime
        : browserEvent
          ? observedAt
          : null,
  };
  const lines = [
    `## Sentry · ${identity.project}`,
    '',
    `- 오류 분류: ${category}`,
    `- 접수 시각: ${kst(observedAt)} KST`,
    `- 확인된 요청 경로: ${route(method, path)}`,
    `- 확인된 앱 소스 위치: ${frames[0] ?? '없음'}`,
    `- 응답 상태: ${status === null ? '기록 없음' : `HTTP ${status}`}`,
  ];
  for (const [label, value] of [
    ['최초 발생', issue.firstSeen],
    ['최근 발생', issue.lastSeen],
  ] as const) {
    const time = typeof value === 'string' ? Date.parse(value) : NaN;
    if (Number.isSafeInteger(time) && time > 0 && time <= Date.now() + 60_000)
      lines.push(`- ${label}: ${kst(time)} KST`);
  }
  const count =
    typeof issue.count === 'string' && /^[1-9][0-9]{0,8}$/.test(issue.count) ? Number(issue.count) : issue.count;
  if (Number.isSafeInteger(count) && (count as number) > 0 && (count as number) <= 1_000_000_000)
    lines.push(`- 누적 발생: ${count}건`);
  lines.push('', '원본 오류 메시지:', '```text', message, '```');
  if (frames.length > 1) lines.push('', `- 추가 앱 소스 위치: ${frames.slice(1).join(', ')}`);
  return {
    title: `[${identity.project}] ${path ? `${route(method, path)} ` : ''}${message.slice(0, 90)}`,
    body: lines.join('\n'),
    profile: 'other',
    cached: false,
    evidence,
  };
}

type Occurrence = {
  at: number;
  path: string | null;
  method: string | null;
  status: number | null;
  message: string;
  matchesTitle: boolean;
  frames: string[];
  trail: unknown[];
};
function occurrence(
  value: unknown,
  project: string,
  app: Identity['app'],
  title: string,
  observedAt: number,
): Occurrence | null {
  const row = record(value),
    worker = record(row?.worker),
    invocation = record(row?.invocation);
  if (!row || worker?.scriptName !== project || !invocation || !timestamp(row.timestamp, observedAt + 60_000))
    return null;
  const error = record(row.error);
  const frames = Array.isArray(error?.frames)
    ? error.frames.slice(0, 12).flatMap((frame) => {
        const safe = safeFrame(frame, app);
        return safe ? [safe] : [];
      })
    : [];
  if (typeof error?.stack === 'string') {
    for (const frame of extractStackFrames([error.stack], app)) {
      const safe = safeFrame(frame, app);
      if (safe && !frames.includes(safe) && frames.length < 12) frames.push(safe);
    }
  }
  return {
    at: row.timestamp as number,
    path: safePath(invocation.path),
    method: methodOf(invocation.method),
    status: statusCode(invocation.statusCode),
    message: safeMessage(error?.message),
    matchesTitle:
      typeof error?.message === 'string' && (error.message === title || title.startsWith(`${error.message} · at `)),
    frames,
    trail: Array.isArray(row.trail) ? row.trail.slice(0, 100) : [],
  };
}
function publicTrace(sample: Occurrence, project: 'koin-web' | 'koin-api', failure: Trace['failure']): Trace {
  const events = sample.trail
    .flatMap((value) => {
      const item = record(value);
      if (!item || !['span', 'log'].includes(String(item.type)) || !timestamp(item.timestamp, sample.at)) return [];
      const kind =
        item.type === 'log'
          ? 'log'
          : item.name === 'cache_match' || item.name === 'cache_put' || item.name === 'fetch'
            ? item.name
            : 'span';
      return [{ at: item.timestamp as number, kind: kind as Trace['events'][number]['kind'] }];
    })
    .sort((a, b) => a.at - b.at);
  return {
    worker: project,
    route: route(sample.method, sample.path),
    at: sample.at,
    status: sample.status,
    version: null,
    events: events.length > 16 ? [...events.slice(0, 8), ...events.slice(-8)] : events,
    omitted: Math.max(0, events.length - 16),
    failure,
  };
}

// Only these detail loaders translate the corresponding domain error into notFound.
// An expired occurrence, a generic 404, or a different resource ID is not proof.
function missingDetail(row: Occurrence): boolean {
  if (row.method !== 'GET' || row.status !== 404 || !row.path) return false;
  const match = /^\/(store|articles)\/([1-9]\d{0,7})$/.exec(row.path);
  if (!match) return false;
  const [, kind, id] = match;
  return (
    row.message ===
    (kind === 'store' ? `존재하지 않는 상점입니다. shopId: ${id}` : `게시글이 존재하지 않습니다. articleId: ${id}`)
  );
}

async function cloudflareDraft(
  env: Env,
  identity: Extract<Identity, { source: 'cloudflare' }>,
  observedAt: number,
): Promise<IssueDraft | null> {
  if (
    identity.scope.accountId !== CF_ACCOUNT ||
    identity.scope.workerName !== identity.project ||
    !CF_PROJECTS.includes(identity.project as (typeof CF_PROJECTS)[number]) ||
    identity.app !== (identity.project === 'koin-web' ? 'web' : 'api') ||
    !/^[a-f0-9]{32}$/.test(identity.sourceId) ||
    !env.CLOUDFLARE_DIAGNOSTICS_TOKEN
  )
    throw new Error('Invalid Cloudflare issue scope');
  const project = identity.project as 'koin-web' | 'koin-api';
  const id = identity.sourceId.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/workers/observability/issues/${id}`;
  let result: Record<string, unknown>;
  try {
    result = await providerJson(endpoint, env.CLOUDFLARE_DIAGNOSTICS_TOKEN);
  } catch (error) {
    if (error instanceof ProviderNotFound) return null;
    throw error;
  }
  if (result.success !== true) throw new Error('Invalid Cloudflare issue response');
  const issue = record(record(result.result)?.issue);
  if (issue?.id !== id || issue.service !== project) throw new Error('Unexpected Cloudflare issue identity');
  if (
    issue.status === 'resolved' ||
    issue.status === 'ignored' ||
    (typeof issue.title === 'string' && /^Potential vulnerability scan · .* · low risk$/.test(issue.title))
  )
    return null;
  if (issue.status !== 'active') throw new Error('Unexpected Cloudflare issue status');
  const title = typeof issue.title === 'string' ? issue.title : '';
  const http = /^HttpServerError · HTTP ([45]\d\d)$/.exec(title);
  const category = http
    ? `HTTP ${http[1]}`
    : title === 'Network connection lost.'
      ? '네트워크 연결 끊김'
      : title.startsWith('This promise was created by a request that has since ended')
        ? '요청 종료 후 Promise 처리 오류'
        : 'Worker 오류';
  const response = await providerJson(`${endpoint}/occurrences?per_page=20`, env.CLOUDFLARE_DIAGNOSTICS_TOKEN);
  if (response.success !== true || !Array.isArray(response.result))
    throw new Error('Invalid Cloudflare occurrences response');
  const checkedAt = Date.now();
  const rows = response.result
    .slice(0, 20)
    .flatMap((value) => {
      const row = occurrence(value, project, identity.app, title, checkedAt);
      return row ? [row] : [];
    })
    .sort((a, b) => b.at - a.at);
  const canonicalMessage = safeMessage(title);
  const saved = await storedEvidence(env, identity);
  const matchesGroup = (row: Occurrence) => (http ? row.status === Number(http[1]) : row.matchesTitle);
  let sample =
    rows.find(matchesGroup) ?? (http ? undefined : rows.find((row) => row.path && (!saved || row.path === saved.path)));
  let notFoundCandidate = false;
  if (project === 'koin-web' && sample && matchesGroup(sample) && missingDetail(sample)) {
    // A newer normal response must not hide an actionable failure in the same group.
    const detailPath = sample.path;
    const failure = rows.find((row) => matchesGroup(row) && !missingDetail(row));
    if (failure) sample = failure;
    else notFoundCandidate = rows.every((row) => row.path === detailPath && missingDetail(row));
  }
  const path = sample?.path ?? (!http || !rows.length ? saved?.path : null) ?? null;
  const method = sample?.path ? sample.method : path && saved ? saved.method : (sample?.method ?? null);
  const frames = [...(sample?.frames ?? [])];
  if (saved && path === saved.path) {
    for (const frame of saved.frames) if (!frames.includes(frame) && frames.length < 12) frames.push(frame);
  }
  const message = sample?.message || canonicalMessage || category;
  const evidence: IssueEvidence = {
    path,
    method,
    status: sample?.status ?? null,
    message,
    frames,
    at: sample?.at ?? null,
  };
  const profile: Profile =
    project === 'koin-web' && path === '/api/image' && method === 'GET' && category === 'HTTP 502'
      ? 'image'
      : project === 'koin-web' && path === '/api/graduation/agree' && method === 'POST' && category === 'HTTP 500'
        ? 'graduation'
        : category === '요청 종료 후 Promise 처리 오류'
          ? 'lifetime'
          : 'other';
  const span = (name: string) =>
    sample?.trail.find((value) => {
      const item = record(value);
      return item?.type === 'span' && item.name === name && timestamp(item.timestamp, sample.at);
    });
  const cache = record(span('cache_match'))?.timestamp;
  const fetchAt = record(span('fetch'))?.timestamp;
  const cached = typeof cache === 'number' && typeof fetchAt === 'number' && cache <= fetchAt;
  const lines = [
    `## Cloudflare Workers Issues · ${project}`,
    '',
    `- 오류 분류: ${category}`,
    sample
      ? `- 기준 발생: ${kst(sample.at)} KST · ${route(method, path)} · ${sample.status === null ? 'HTTP 상태 기록 없음' : `HTTP ${sample.status}`}`
      : `- 접수 시각: ${kst(observedAt)} KST · ${route(method, path)} · HTTP 상태 기록 없음`,
    `- 확인된 앱 소스 위치: ${frames[0] ?? '없음'}`,
  ];
  for (const [label, value] of [
    ['최초 발생', issue.firstSeen],
    ['최근 발생', issue.lastSeen],
  ] as const) {
    const time = typeof value === 'string' ? Date.parse(value) : NaN;
    if (Number.isSafeInteger(time) && time > 0 && time <= checkedAt + 60_000)
      lines.push(`- ${label}: ${kst(time)} KST`);
  }
  const count =
    typeof issue.count === 'string' && /^[1-9][0-9]{0,8}$/.test(issue.count) ? Number(issue.count) : issue.count;
  if (Number.isSafeInteger(count) && (count as number) > 0 && (count as number) <= 1_000_000_000)
    lines.push(`- 누적 발생: ${count}건`);
  lines.push('', '원본 오류 메시지:', '```text', message, '```');
  if (frames.length > 1) lines.push('', `- 추가 앱 소스 위치: ${frames.slice(1).join(', ')}`);
  if (sample && typeof fetchAt === 'number')
    lines.push(`- fetch 시작부터 오류 기록까지 ${sample.at - fetchAt}ms입니다. fetch 자체의 소요 시간은 아닙니다.`);
  const failure: Trace['failure'] =
    category === '네트워크 연결 끊김' ? 'connection' : profile === 'lifetime' ? 'promise' : 'unknown';
  return {
    title: `[${project}] ${path ? `${route(method, path)} ` : ''}${message.slice(0, 90)}`,
    body: lines.join('\n'),
    profile,
    cached,
    evidence,
    ...(notFoundCandidate ? { notFoundCandidate: true } : {}),
    ...(sample?.path ? { trace: publicTrace(sample, project, failure) } : {}),
  };
}

/** Read-only, bounded projection of canonical provider errors and reviewed public evidence. */
export async function buildIssueDraft(env: Env, identity: Identity, observedAt: number): Promise<IssueDraft | null> {
  if (!timestamp(observedAt, Date.now() + 60_000)) throw new Error('Invalid issue observation time');
  return identity.source === 'sentry'
    ? sentryDraft(env, identity, observedAt)
    : cloudflareDraft(env, identity, observedAt);
}
