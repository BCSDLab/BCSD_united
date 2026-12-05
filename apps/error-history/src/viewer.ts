export type Env = Partial<Pick<Cloudflare.Env, 'ERROR_AUTOMATION' | 'ALLOWED_EMAIL'>> & {
  CF_ACCESS_AUD?: string;
  ERROR_HISTORY_TOKEN?: string;
};

const HISTORY_URL = 'https://error-automation.internal/history?limit=200';
const DEADLINE_MS = 5_000;
const MAX_HISTORY_BYTES = 2_097_152;
const encoder = new TextEncoder();

function failure(status: number, error: string, csp: string, allow?: string): Response {
  const response = Response.json({ error }, { status, headers: headers('application/json; charset=utf-8', csp) });
  if (allow) response.headers.set('allow', allow);
  return response;
}

function headers(contentType: string, csp: string): Headers {
  return new Headers({
    'content-type': contentType,
    'cache-control': 'private, no-store',
    'content-security-policy': csp,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
  });
}

/** 인라인 `<script>`·`<style>` 본문만 해시로 허용해 `'unsafe-inline'` 없이 단일 HTML을 제공한다. */
async function contentSecurityPolicy(html: string): Promise<string> {
  const hashes = async (tag: string) => {
    const sources: string[] = [];
    for (const match of html.matchAll(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'g'))) {
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(match[1])));
      sources.push(`'sha256-${btoa(String.fromCharCode(...digest))}'`);
    }
    return sources.length ? sources.join(' ') : "'none'";
  };
  return `default-src 'none'; script-src ${await hashes('script')}; style-src ${await hashes('style')}; connect-src 'self'; img-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
}

/** 크기 제한을 넘기기 전에 응답 본문을 끊어 읽고 UTF-8 JSON 객체인지 확인한다. */
async function readHistory(response: Response, signal: AbortSignal): Promise<string> {
  const length = response.headers.get('content-length');
  if (
    (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_HISTORY_BYTES)) ||
    !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type') ?? '') ||
    !response.body
  )
    throw new Error('Invalid history response');
  const reader = response.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > MAX_HISTORY_BYTES) throw new Error('Oversized history response');
      text += decoder.decode(chunk.value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    cancel();
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
  const value: unknown = JSON.parse(text);
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    !('version' in value) ||
    value.version !== 1 ||
    !('jobs' in value) ||
    !Array.isArray(value.jobs)
  )
    throw new Error('Malformed history response');
  return text;
}

async function proxyHistory(env: Env, csp: string): Promise<Response> {
  const binding = env.ERROR_AUTOMATION;
  const token = env.ERROR_HISTORY_TOKEN;
  if (!binding || !token || token.length < 32) return failure(503, 'history_unconfigured', csp);
  const controller = new AbortController();
  const { promise: deadline, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    controller.abort();
    reject(new Error('history deadline exceeded'));
  }, DEADLINE_MS);
  try {
    const task = async () => {
      const response = await binding.fetch(HISTORY_URL, {
        method: 'GET',
        headers: { authorization: `Bearer ${token}` },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (response.status !== 200 || response.redirected) {
        void response.body?.cancel().catch(() => {});
        throw new Error('history unavailable');
      }
      return readHistory(response, controller.signal);
    };
    const body = await Promise.race([task(), deadline]);
    return new Response(body, { headers: headers('application/json; charset=utf-8', csp) });
  } catch {
    return failure(502, 'history_unavailable', csp);
  } finally {
    clearTimeout(timer);
  }
}

/** Access가 검증한 audience와 허용된 단일 이메일만 처리 이력 화면과 데이터에 접근한다. */
export function createViewer(html: string) {
  let policy: Promise<string> | undefined;
  return {
    async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
      policy ??= contentSecurityPolicy(html);
      const csp = await policy;
      const url = new URL(request.url);
      if (url.pathname !== '/' && url.pathname !== '/api/history') return failure(404, 'not_found', csp);
      if (request.method !== 'GET' && !(url.pathname === '/' && request.method === 'HEAD'))
        return failure(405, 'method_not_allowed', csp, url.pathname === '/' ? 'GET, HEAD' : 'GET');
      if (request.url.includes('?') || url.hash) return failure(400, 'query_not_allowed', csp);
      const audience = env.CF_ACCESS_AUD;
      const allowed = env.ALLOWED_EMAIL;
      if (
        typeof audience !== 'string' ||
        !audience ||
        audience.length > 256 ||
        audience.trim() !== audience ||
        typeof allowed !== 'string' ||
        !allowed.includes('@')
      )
        return failure(503, 'private_view_unconfigured', csp);
      // 플랫폼 인증만 신뢰하고 클라이언트 헤더·쿠키를 권한으로 해석하지 않는다.
      if (!ctx?.access || ctx.access.aud !== audience) return failure(403, 'access_required', csp);
      let email: unknown;
      try {
        email = (await ctx.access.getIdentity())?.email;
      } catch {
        return failure(403, 'access_required', csp);
      }
      if (typeof email !== 'string' || email.toLowerCase() !== allowed.toLowerCase())
        return failure(403, 'access_denied', csp);
      if (url.pathname === '/api/history') return proxyHistory(env, csp);
      return new Response(request.method === 'HEAD' ? null : html, {
        headers: headers('text/html; charset=utf-8', csp),
      });
    },
  } satisfies ExportedHandler<Env>;
}
