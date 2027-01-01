import { createFileRoute } from '@tanstack/react-router';

import { fetchApiRequest, forwardedApiHeaders, getApiBaseUrl } from 'utils/ssr/apiTarget';

const API_PREFIX = '/api';
const HOP_BY_HOP_RESPONSE_HEADERS: Record<string, true> = {
  connection: true,
  'content-encoding': true,
  'content-length': true,
  'transfer-encoding': true,
};

function rewriteCookie(cookie: string): string {
  const path = /;\s*Path=([^;]*)/i.exec(cookie)?.[1] ?? '/';
  const browserPath = path === '/' ? '/' : `${API_PREFIX}${path}`;

  return `${cookie.replace(/;\s*Domain=[^;]*/gi, '').replace(/;\s*Path=[^;]*/gi, '')}; Path=${browserPath}`;
}

async function forward({ request }: { request: Request }): Promise<Response> {
  const url = new URL(request.url);
  // 라우터는 경로를 디코딩해 매칭하므로 원본 API 접두사도 확인한 뒤 upstream 경로를 만든다.
  if (url.pathname !== API_PREFIX && !url.pathname.startsWith(`${API_PREFIX}/`)) {
    return new Response('Not found.', { status: 404 });
  }
  let base: string;
  try {
    base = getApiBaseUrl();
  } catch {
    return new Response('API origin is not configured for this environment.', { status: 503 });
  }
  const suffix = `${url.pathname.slice(API_PREFIX.length)}${url.search}`;
  const headers = forwardedApiHeaders(request);
  const upstreamRequest = new Request(base.replace(/\/$/, '') + suffix, {
    method: request.method,
    headers,
    redirect: 'manual',
    signal: request.signal,
    ...(request.method !== 'GET' && request.method !== 'HEAD' ? { body: request.body } : {}),
  });
  // 프록시에서 제거하는 Authorization·조건부 요청 헤더도 직접 연결 여부 판정에 포함한다.
  const upstream = await fetchApiRequest(upstreamRequest, request);
  const responseHeaders = new Headers();
  upstream.headers.forEach((value, name) => {
    if (name.toLowerCase() !== 'set-cookie' && !Object.hasOwn(HOP_BY_HOP_RESPONSE_HEADERS, name.toLowerCase())) {
      responseHeaders.set(name, value);
    }
  });
  for (const cookie of upstream.headers.getSetCookie()) responseHeaders.append('Set-Cookie', rewriteCookie(cookie));

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export const Route = createFileRoute('/api/$')({
  server: {
    handlers: {
      GET: forward,
      HEAD: forward,
      POST: forward,
      PUT: forward,
      PATCH: forward,
      DELETE: forward,
      OPTIONS: forward,
    },
  },
});
