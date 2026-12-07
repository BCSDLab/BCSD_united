import { fetchOrigin } from '@api/koin-db/origin';
import { campusCacheBodyAllowed, campusTtl } from '@api/koin-db/public-campus';
import { catalogCacheBodyAllowed, catalogTtl } from '@api/koin-db/public-catalog';
import { referenceTtl } from '@api/koin-db/public-reference';
import { schedulesTtl } from '@api/koin-db/public-schedules';
import type { Bindings } from '@api/runtime';

const deadline = 'X-Koin-Internal-Expires';
const maxBytes = 1024 * 1024;
const dayMs = 86_400_000;
const kstOffsetMs = 9 * 3_600_000;
const ordinaryHeader =
  /^(?:accept(?:-encoding|-language)?|connection|host|origin|referer|user-agent|priority|sec-(?:fetch|ch-ua)(?:-[\w-]+)?|cf-(?:connecting-ip|ipcountry|ray|visitor)|cdn-loop|x-(?:real-ip|forwarded-(?:for|proto|host|port)))$/i;
const ordinaryVary = /^(?:origin|accept-encoding|access-control-request-(?:method|headers))$/i;

/** 인증·조건부·범위·사용자 지정 헤더가 없고 JSON을 받는 요청만 Worker가 대신 답한다. 나머지는 Java가 원래 요청 그대로 처리한다. */
export function anonymousJsonRead(request: Request): boolean {
  for (const name of request.headers.keys()) if (!ordinaryHeader.test(name)) return false;
  const accept = request.headers.get('Accept');
  return !accept || /^(?:application\/json|\*\/\*|application\/json,\s*text\/plain,\s*\*\/\*)$/i.test(accept);
}

function ttlFor(request: Request, url: URL, now: Date): number {
  if (request.method !== 'GET' || url.search.length > 1024) return 0;
  const ttl = referenceTtl(url, now) || campusTtl(url, now) || catalogTtl(url, now) || schedulesTtl(url, now);
  if (!ttl || !anonymousJsonRead(request)) return 0;
  // 경로별 TTL과 무관하게 어떤 항목도 KST 자정을 넘겨 제공하지 않는다.
  return Math.min(ttl, Math.floor((dayMs - ((now.getTime() + kstOffsetMs) % dayMs)) / 1000));
}

function storable(response: Response): boolean {
  const h = response.headers;
  return (
    response.status === 200 &&
    response.body !== null &&
    /^application\/json(?:\s*;|$)/i.test(h.get('Content-Type') ?? '') &&
    !['set-cookie', 'cache-control', 'pragma', 'expires', 'age', 'content-range', 'www-authenticate'].some((name) =>
      h.has(name),
    ) &&
    !h
      .get('vary')
      ?.split(',')
      .some((name) => !ordinaryVary.test(name.trim())) &&
    Number(h.get('content-length')) <= maxBytes
  );
}

async function publish(cache: Cache, key: Request, response: Response, path: string, expires: number): Promise<void> {
  const reader = response.body!.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      void reader.cancel();
      return;
    }
    chunks.push(value);
  }
  const blob = new Blob(chunks);
  const body: unknown = JSON.parse(await blob.text());
  if (!campusCacheBodyAllowed(path, body) || !catalogCacheBodyAllowed(path, body)) return;
  const ttl = Math.floor((expires - Date.now()) / 1000);
  if (ttl < 1) return;
  const headers = new Headers({
    'Content-Type': response.headers.get('Content-Type')!,
    'Cache-Control': `public, max-age=${ttl}`,
    [deadline]: String(expires),
  });
  for (const name of [
    'access-control-allow-origin',
    'access-control-allow-credentials',
    'access-control-expose-headers',
    'x-content-type-options',
  ]) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  await cache.put(key, new Response(blob, { headers }));
}

// HIT만 Worker 응답이다. MISS·저장 실패는 Java 응답을 그대로 내며 원본 재호출은 하지 않는다.
export async function fetchPublicOrOrigin(
  request: Request,
  url: URL,
  env: Bindings,
  defer: (p: Promise<void>) => void,
) {
  const now = new Date();
  const ttl = ttlFor(request, url, now);
  const cache = ttl && typeof caches !== 'undefined' ? caches.default : undefined;
  const origin = request.headers.get('Origin') ?? '';
  if (!cache || (origin && !env.AUTH_ALLOWED_ORIGINS?.split(',').some((item) => item.trim() === origin))) {
    return { response: await fetchOrigin(request, env), backend: 'aws' as const };
  }
  // 캐시 키에는 Java에 보낸 경로·쿼리와 허용된 CORS 출처만 넣는다. 쿠키·토큰은 넣지 않는다.
  // 같은 조회의 인코딩·순서 변형이 항목을 따로 만들지 않도록 해석한 쿼리를 이름순으로 다시 적는다. 같은 이름의 값 순서는 유지한다.
  const query = new URLSearchParams([...url.searchParams].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))).toString();
  const cacheUrl = new URL(url.origin);
  cacheUrl.pathname = '/_koin_public_cache/v1';
  cacheUrl.searchParams.set('path', query ? `${url.pathname}?${query}` : url.pathname);
  cacheUrl.searchParams.set('origin', origin);
  const key = new Request(cacheUrl);
  try {
    const hit = await cache.match(key);
    if (hit && Number(hit.headers.get(deadline)) > Date.now()) {
      const response = new Response(hit.body, hit);
      response.headers.delete(deadline);
      response.headers.delete('Age');
      response.headers.set('Cache-Control', 'no-store');
      response.headers.set('Vary', 'Origin');
      return { response, backend: 'workers' as const };
    }
  } catch {
    /* Cache API 장애는 Java로 우회한다. */
  }
  const response = await fetchOrigin(request, env);
  if (storable(response))
    defer(publish(cache, key, response.clone(), url.pathname, now.getTime() + ttl * 1000).catch(() => {}));
  return { response, backend: 'aws' as const };
}
