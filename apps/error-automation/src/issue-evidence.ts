import { mappedSourcePath } from './tail';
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
export type IssueDraft = { title: string; body: string; profile: Profile; cached: boolean; trace?: Trace };

const CF_ACCOUNT = 'abe06b869950de952decf9df29c6f1a3';
const SENTRY_PROJECTS = ['koin-united-prod', 'koin-united-preview'] as const;
const CF_PROJECTS = ['koin-web', 'koin-api'] as const;
const ROUTES = [
  '/api/image',
  '/api/graduation/agree',
  '/auth',
  '/graduation',
  '/',
  '/timetable',
  '/store',
  '/room',
  '/cafeteria',
];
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
function route(method: unknown, path: unknown): string {
  if (typeof method !== 'string' || !METHODS.includes(method)) return '기타 요청';
  if (typeof path === 'string' && ROUTES.includes(path)) return `${method} ${path}`;
  if (typeof path === 'string' && path.endsWith('/.env')) return `${method} 환경 파일 탐색 경로`;
  return `${method} ${typeof path === 'string' && path.startsWith('/api/') ? 'API' : '웹'} 경로 (비공개)`;
}
function statusCode(value: unknown): number | null {
  return Number.isInteger(value) && (value as number) >= 100 && (value as number) <= 599 ? (value as number) : null;
}
function sentryRoute(env: Env, project: string, event: Record<string, unknown>): string | null {
  const configured = record(JSON.parse(env.SENTRY_PROJECT_HOSTS))?.[project];
  if (
    !Array.isArray(configured) ||
    !configured.length ||
    configured.some((host) => typeof host !== 'string' || !/^[a-z0-9.-]+$/.test(host))
  )
    throw new Error('Invalid Sentry project host configuration');
  if (!Array.isArray(event.entries)) return null;
  for (const item of event.entries.slice(0, 20)) {
    const entry = record(item);
    if (entry?.type !== 'request') continue;
    const data = record(entry.data);
    if (data?.method !== 'GET' || typeof data.url !== 'string') continue;
    try {
      const url = new URL(data.url);
      if (
        url.protocol === 'https:' &&
        !url.port &&
        !url.username &&
        !url.password &&
        configured.includes(url.hostname) &&
        ROUTES.includes(url.pathname)
      )
        return `GET ${url.pathname}`;
    } catch {
      // Invalid provider URL is not evidence of an application route.
    }
  }
  return null;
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

function sourceFrame(event: Record<string, unknown>): string | null {
  if (!Array.isArray(event.entries)) return null;
  for (const entryValue of event.entries.slice(0, 20)) {
    const entry = record(entryValue);
    if (entry?.type !== 'exception') continue;
    const values = record(entry.data)?.values;
    if (!Array.isArray(values)) continue;
    for (const exceptionValue of values.slice(0, 5)) {
      const frames = record(record(exceptionValue)?.stacktrace)?.frames;
      if (!Array.isArray(frames)) continue;
      for (const frameValue of frames.slice(-40).reverse()) {
        const frame = record(frameValue);
        if (frame?.inApp !== true || typeof frame.filename !== 'string') continue;
        const mapped = mappedSourcePath(frame.filename.replace(/^app:\/\/\//, '').replace(/^\.\//, ''), 'web');
        // Exclude virtual/bundled paths, query strings, markup, emails, and unbounded provider-controlled labels.
        if (
          mapped &&
          mapped.length <= 180 &&
          /^apps\/web\/src\/[A-Za-z0-9_./-]+\.(?:ts|tsx|js|jsx)$/.test(mapped) &&
          !mapped.includes('..') &&
          Number.isSafeInteger(frame.lineNo) &&
          (frame.lineNo as number) >= 1 &&
          (frame.lineNo as number) <= 1_000_000
        )
          return `${mapped}:${frame.lineNo}`;
      }
    }
  }
  return null;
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
  const exceptionType = record(issue.metadata)?.type;
  const category =
    typeof exceptionType === 'string' &&
    ['TypeError', 'ReferenceError', 'RangeError', 'SyntaxError'].includes(exceptionType)
      ? `브라우저 ${exceptionType}`
      : '브라우저 오류';
  const frame = browserEvent && sourceFrame(browserEvent);
  const reviewedRoute = browserEvent && sentryRoute(env, identity.project, browserEvent);
  const lines = [
    `## Sentry · ${identity.project}`,
    '',
    `- 오류 분류: ${category}`,
    `- 접수 시각: ${kst(observedAt)} KST`,
    `- 확인된 요청 경로: ${reviewedRoute ?? '없음'}`,
    `- 확인된 앱 소스 위치: ${frame ?? '없음'}`,
    '- 원본 예외 메시지, 요청 주소, 사용자 정보는 공개하지 않았습니다. 해당 소스 위치와 Sentry의 원본 이벤트를 권한이 있는 담당자가 대조해야 합니다.',
    '- 사용자 화면 또는 동일 입력으로의 재현은 확인되지 않았습니다.',
  ];
  return {
    title: `[${identity.project}] ${reviewedRoute ? `${reviewedRoute} ` : ''}${category}`,
    body: lines.join('\n'),
    profile: 'other',
    cached: false,
  };
}

type Occurrence = { at: number; route: string; status: number | null; trail: unknown[] };
function occurrence(value: unknown, project: string, observedAt: number): Occurrence | null {
  const row = record(value),
    worker = record(row?.worker),
    invocation = record(row?.invocation);
  if (!row || worker?.scriptName !== project || !invocation || !timestamp(row.timestamp, observedAt + 60_000))
    return null;
  return {
    at: row.timestamp as number,
    route: route(invocation.method, invocation.path),
    status: statusCode(invocation.statusCode),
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
    route: sample.route,
    at: sample.at,
    status: sample.status,
    version: null,
    events: events.length > 16 ? [...events.slice(0, 8), ...events.slice(-8)] : events,
    omitted: Math.max(0, events.length - 16),
    failure,
  };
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
  const http = /^HttpServerError · HTTP (5\d\d)$/.exec(title);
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
      const row = occurrence(value, project, checkedAt);
      return row ? [row] : [];
    })
    .sort((a, b) => b.at - a.at);
  const sample = http ? rows.find((row) => row.status === Number(http[1])) : rows[0];
  const profile: Profile =
    project === 'koin-web' && sample?.route === 'GET /api/image' && category === 'HTTP 502'
      ? 'image'
      : project === 'koin-web' && sample?.route === 'POST /api/graduation/agree' && category === 'HTTP 500'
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
      ? `- 기준 발생: ${kst(sample.at)} KST · ${sample.route} · ${sample.status === null ? 'HTTP 상태 기록 없음' : `HTTP ${sample.status}`}`
      : `- 접수 시각: ${kst(observedAt)} KST · 요청 경로와 응답 상태는 확인되지 않았습니다.`,
    '- 원본 오류 메시지, 요청 주소, 로그, 식별자는 공개하지 않았습니다. 발생 시각과 분류를 권한이 있는 담당자가 원본 진단과 대조해야 합니다.',
    '- 사용자 화면 또는 동일 입력으로의 재현은 확인되지 않았습니다.',
  ];
  if (sample && typeof fetchAt === 'number')
    lines.push(`- fetch 시작부터 오류 기록까지 ${sample.at - fetchAt}ms입니다. fetch 자체의 소요 시간은 아닙니다.`);
  const failure: Trace['failure'] =
    category === '네트워크 연결 끊김' ? 'connection' : profile === 'lifetime' ? 'promise' : 'unknown';
  return {
    title: `[${project}] ${sample ? `${sample.route} ` : ''}${category}`,
    body: lines.join('\n'),
    profile,
    cached,
    ...(sample ? { trace: publicTrace(sample, project, failure) } : {}),
  };
}

/** Read-only, fail-closed projection. Never return provider prose, URLs, request IDs, or source snippets. */
export async function buildIssueDraft(env: Env, identity: Identity, observedAt: number): Promise<IssueDraft | null> {
  if (!timestamp(observedAt, Date.now() + 60_000)) throw new Error('Invalid issue observation time');
  return identity.source === 'sentry'
    ? sentryDraft(env, identity, observedAt)
    : cloudflareDraft(env, identity, observedAt);
}
