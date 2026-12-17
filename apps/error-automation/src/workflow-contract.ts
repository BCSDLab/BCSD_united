import type { Env } from './types';

export interface WorkflowSource {
  source: 'crashlytics';
  repository: string;
  baseBranch: string;
  targetBranches: string[];
  project: string;
  firebaseApp: string;
  workflowRepository: string;
  workflowFile: string;
  workflowId: number;
  pinnedSha: string;
  workflowRef: string;
  publisherLogin: string;
}
export type Json = Record<string, unknown>;
export interface WorkflowJob {
  runId: string;
  identity: string;
  source: 'crashlytics';
  config: WorkflowSource;
  alert: Json;
  observedAt: string;
}
export const SHA = /^[a-f0-9]{40}$/;
export const HASH = /^[a-f0-9]{64}$/;
const SLUG = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/;
const REPO = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
export class WorkflowError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = `WorkflowError${status}`;
    this.status = status;
  }
}
export function object(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new WorkflowError(400, 'Expected object.');
  return value as Json;
}
export function text(value: unknown, max = 200): string {
  // eslint-disable-next-line no-control-regex -- 식별자와 메타데이터의 제어 문자를 거부한다.
  if (typeof value !== 'string' || !value || value.length > max || /[\x00-\x1f\x7f]/.test(value))
    throw new WorkflowError(400, 'Invalid string.');
  return value;
}
export function slug(value: unknown): string {
  const result = text(value);
  if (!SLUG.test(result)) throw new WorkflowError(400, 'Invalid identifier.');
  return result;
}
export function exact(value: Json, keys: string[]): void {
  if (Object.keys(value).sort().join(',') !== keys.sort().join(',')) throw new WorkflowError(400, 'Invalid fields.');
}
export function iso(value: unknown): string {
  const result = text(value, 40);
  if (!/^\d{4}-\d\d-\d\dT/.test(result) || !Number.isFinite(Date.parse(result)))
    throw new WorkflowError(400, 'Invalid timestamp.');
  return result;
}
export function sources(env: Env): WorkflowSource[] {
  try {
    const input: unknown = JSON.parse(env.EXTERNAL_WORKFLOW_SOURCES ?? '[]');
    if (!Array.isArray(input) || input.length > 1) throw new Error();
    return input.map((raw) => {
      const c = object(raw);
      if (c.source !== 'crashlytics') throw new Error();
      exact(c, [
        'source',
        'repository',
        'baseBranch',
        'targetBranches',
        'workflowRepository',
        'workflowFile',
        'workflowId',
        'workflowRef',
        'pinnedSha',
        'publisherLogin',
        'project',
        'firebaseApp',
      ]);
      if (
        !REPO.test(text(c.workflowRepository)) ||
        !/^[A-Za-z0-9_-]+\.ya?ml$/.test(text(c.workflowFile)) ||
        !Number.isSafeInteger(c.workflowId) ||
        Number(c.workflowId) < 1 ||
        !SHA.test(text(c.pinnedSha)) ||
        !/^harness-integration-[a-f0-9]{40}$/.test(text(c.workflowRef)) ||
        !/^[A-Za-z0-9-]+(?:\[bot\])?$/.test(text(c.publisherLogin))
      )
        throw new Error();
      const workflowPathMatches =
        (c.workflowRepository === 'BCSDLab/BCSD_united' && c.workflowFile === 'crashlytics-autofix.yml') ||
        (c.workflowRepository === 'BCSDLab/KOIN_CRASHLYTICS_AUTOFIX' && c.workflowFile === 'autofix.yml');
      if (
        !workflowPathMatches ||
        c.repository !== 'BCSDLab/KOIN_ANDROID' ||
        c.baseBranch !== 'production' ||
        !Array.isArray(c.targetBranches) ||
        c.targetBranches.length !== 1 ||
        c.targetBranches[0] !== 'develop'
      )
        throw new Error();
      slug(c.project);
      slug(c.firebaseApp);
      return c as unknown as WorkflowSource;
    });
  } catch {
    throw new WorkflowError(503, 'Configure explicit Crashlytics scope and pinned workflow.');
  }
}
export function credentials(env: Env): void {
  const secrets = [
    env.HARNESS_CALLBACK_SECRET,
    env.CRASHLYTICS_FORWARD_SECRET,
    env.DIAGNOSTICS_READ_TOKEN,
    env.CLOUDFLARE_WEBHOOK_SECRET,
    env.ERROR_MONITOR_TOKEN,
    env.OMP_GATEWAY_MONITOR_TOKEN,
    env.AUTOFIX_EXECUTOR_TOKEN,
    env.OMP_GATEWAY_TOKEN,
  ].filter((x): x is string => Boolean(x));
  if (
    new Set(secrets).size !== secrets.length ||
    (env.HARNESS_CALLBACK_SECRET?.length ?? 0) < 32 ||
    !/^[1-9][0-9]*$/.test(env.EXTERNAL_GITHUB_APP_ID ?? '') ||
    !/^[1-9][0-9]*$/.test(env.EXTERNAL_GITHUB_INSTALLATION_ID ?? '') ||
    !env.EXTERNAL_GITHUB_APP_PRIVATE_KEY?.includes('-----BEGIN ') ||
    !env.WORKFLOW_JOBS ||
    (env.CRASHLYTICS_FORWARD_SECRET?.length ?? 0) < 32
  )
    throw new WorkflowError(503, 'External workflow credentials or isolated queue not configured.');
}
export async function digest(value: string | Uint8Array): Promise<string> {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}
export async function bounded(request: Request | Response, max: number): Promise<Uint8Array> {
  if (Number(request.headers.get('Content-Length')) > max) throw new WorkflowError(413, 'Body too large.');
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel();
        throw new WorkflowError(413, 'Body too large.');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const result = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    result.set(chunk, at);
    at += chunk.byteLength;
  }
  return result;
}
export function parse(bytes: Uint8Array): Json {
  try {
    return object(JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)));
  } catch {
    throw new WorkflowError(400, 'Invalid UTF-8 JSON.');
  }
}
export async function signature(
  request: Request,
  bytes: Uint8Array,
  key: string | undefined,
  forward = false,
): Promise<void> {
  if (!key || key.length < 32) throw new WorkflowError(503, 'Authentication not configured.');
  const timestamp = request.headers.get('X-Koin-Timestamp') ?? '';
  const supplied = request.headers.get('X-Koin-Signature') ?? '';
  if (
    !/^\d{10}$/.test(timestamp) ||
    Math.abs(Date.now() / 1000 - Number(timestamp)) > 300 ||
    !/^[a-f0-9]{64}$/.test(supplied)
  )
    throw new WorkflowError(401, 'Unauthorized.');
  const prefix = new TextEncoder().encode(
    forward ? `${timestamp}.` : `${timestamp}.${request.method}.${new URL(request.url).pathname}.`,
  );
  const message = new Uint8Array(prefix.length + bytes.length);
  message.set(prefix);
  message.set(bytes, prefix.length);
  const imported = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['verify'],
  );
  const sig = Uint8Array.from(supplied.match(/../g)!, (h) => parseInt(h, 16));
  if (!(await crypto.subtle.verify('HMAC', imported, sig, message))) throw new WorkflowError(401, 'Unauthorized.');
}
