import { createFileRoute } from '@tanstack/react-router';
import { env } from 'cloudflare:workers';

import { hasExplicitPort, hasUnsafeR2Path, isR2ImageSource, r2ImagePrefix } from 'utils/worker/r2ImageSource';

const HOSTS: Record<string, true> = {
  'stage-static.koreatech.in': true,
  'static.koreatech.in': true,
  'bcsdlab.com': true,
  'placehold.co': true,
};
const WIDTHS = new Set([16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 3840]);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
const imageEnvironment: { readonly KOIN_ENVIRONMENT?: string; readonly R2_FILES_PUBLIC_URL?: string } = env;

function allowedSource(url: URL, origin: string, r2Prefix: URL | null): boolean {
  if (url.username || url.password || url.hash) return false;
  if (hasUnsafeR2Path(url, r2Prefix)) return false;
  if (isR2ImageSource(url, r2Prefix)) return true;
  if (url.origin === 'https://pub-035732b521844e3b9205d80d8d6efda1.r2.dev') {
    return imageEnvironment.KOIN_ENVIRONMENT === 'preview';
  }
  if (url.origin === origin) return url.pathname.startsWith('/assets/');

  return url.protocol === 'https:' && !url.port && Object.hasOwn(HOSTS, url.hostname);
}

interface ImageFetchResult {
  response: Response;
  originStatus: number | null;
  redirectCount: number;
  reason?:
    | 'redirect_not_allowed'
    | 'redirect_missing_location'
    | 'redirect_invalid_location'
    | 'redirect_limit'
    | 'fetch_failed';
}

function logImageFailure(
  stage: 'origin' | 'transform',
  reason: string,
  originStatus: number | null,
  redirectCount: number,
  transformErrorCode: number | null = null,
) {
  console.error('image_request_failure', { stage, reason, originStatus, redirectCount, transformErrorCode });
}

async function fetchImage(
  source: URL,
  request: Request,
  r2Prefix: URL | null,
  r2Source: boolean,
): Promise<ImageFetchResult> {
  let url = source;
  let originStatus: number | null = null;
  const origin = new URL(request.url).origin;
  for (let redirects = 0; ; redirects += 1) {
    if (!allowedSource(url, origin, r2Prefix) || isR2ImageSource(url, r2Prefix) !== r2Source)
      return {
        response: new Response(null, { status: 400 }),
        originStatus,
        redirectCount: redirects,
        reason: 'redirect_not_allowed',
      };
    let response: Response;
    try {
      response =
        url.origin === origin
          ? await env.ASSETS.fetch(new Request(url))
          : await fetch(url, {
              redirect: 'manual',
              headers: { Accept: 'image/*' },
              signal: AbortSignal.timeout(10_000),
            });
    } catch {
      return {
        response: new Response(null, { status: 502 }),
        originStatus: null,
        redirectCount: redirects,
        reason: 'fetch_failed',
      };
    }
    originStatus = response.status;
    if (response.status < 300 || response.status >= 400) return { response, originStatus, redirectCount: redirects };
    await response.body?.cancel();
    const redirectCount = redirects + 1;
    if (redirectCount > 3)
      return { response: new Response(null, { status: 502 }), originStatus, redirectCount, reason: 'redirect_limit' };
    const location = response.headers.get('location');
    if (!location)
      return {
        response: new Response(null, { status: 502 }),
        originStatus,
        redirectCount,
        reason: 'redirect_missing_location',
      };
    try {
      const next = new URL(location, url);
      if (isR2ImageSource(next, r2Prefix) && hasExplicitPort(location))
        return {
          response: new Response(null, { status: 400 }),
          originStatus,
          redirectCount,
          reason: 'redirect_not_allowed',
        };
      url = next;
    } catch {
      return {
        response: new Response(null, { status: 502 }),
        originStatus,
        redirectCount,
        reason: 'redirect_invalid_location',
      };
    }
  }
}

async function optimizeImage(request: Request): Promise<Response> {
  let r2Prefix: URL | null;
  try {
    r2Prefix = r2ImagePrefix(imageEnvironment.R2_FILES_PUBLIC_URL);
  } catch {
    return new Response('Invalid image source configuration', { status: 503 });
  }
  const url = new URL(request.url);
  const rawSource = url.searchParams.get('url');
  const width = Number(url.searchParams.get('w'));
  const quality = Number(url.searchParams.get('q') ?? '75');
  if (!rawSource || !WIDTHS.has(width) || !Number.isInteger(quality) || quality < 1 || quality > 100) {
    return new Response('Invalid image parameters', { status: 400 });
  }
  let source: URL;
  try {
    source = new URL(rawSource, url.origin);
  } catch {
    return new Response('Invalid image URL', { status: 400 });
  }
  if (!allowedSource(source, url.origin, r2Prefix)) return new Response('Image source is not allowed', { status: 400 });
  if (isR2ImageSource(source, r2Prefix) && hasExplicitPort(rawSource))
    return new Response('Image source is not allowed', { status: 400 });
  const r2Source = isR2ImageSource(source, r2Prefix);

  const accept = request.headers.get('accept') ?? '';
  let format: 'image/avif' | 'image/webp' | 'image/jpeg' = 'image/jpeg';
  if (accept.includes('image/avif')) format = 'image/avif';
  else if (accept.includes('image/webp')) format = 'image/webp';
  let cache: Cache | undefined;
  let cacheRequest: Request | undefined;
  if (!r2Source) {
    const key = new URL(url.origin + url.pathname);
    key.search = new URLSearchParams({ url: source.href, w: String(width), q: String(quality), format }).toString();
    cacheRequest = new Request(key);
    cache = await caches.open('images-v1');
    const cached = await cache.match(cacheRequest);
    if (cached) return cached;
  }

  const {
    response: upstream,
    originStatus,
    redirectCount,
    reason,
  } = await fetchImage(source, request, r2Prefix, r2Source);
  // 업로드 메타데이터에 잘못된 MIME 목록이 있어도 실제 이미지 바이트는 디코더가 검증한다.
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel();
    logImageFailure(
      'origin',
      reason ?? (upstream.ok ? 'missing_body' : 'upstream_status'),
      originStatus,
      redirectCount,
    );

    return new Response('Image source is unavailable', {
      status: upstream.status === 404 ? 404 : 502,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  let received = 0;
  const limited = upstream.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        if (received > MAX_IMAGE_BYTES) throw new RangeError('Image exceeds 20 MiB');
        controller.enqueue(chunk);
      },
    }),
  );
  let output: ImageTransformationResult;
  try {
    output = await env.IMAGES.input(limited).transform({ width, fit: 'scale-down' }).output({ format, quality });
  } catch (error) {
    const code = error instanceof Error && 'code' in error && typeof error.code === 'number' ? error.code : null;
    logImageFailure(
      'transform',
      received > MAX_IMAGE_BYTES ? 'image_too_large' : 'transform_failed',
      originStatus,
      redirectCount,
      code,
    );

    return new Response('Image transformation failed', {
      status: 502,
      headers: { 'Cache-Control': 'no-store' },
    });
  }
  const response = output.response({
    headers: {
      'Cache-Control': r2Source ? 'no-store' : 'public, max-age=2678400',
      Vary: 'Accept',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
  if (cache && cacheRequest) await cache.put(cacheRequest, response.clone());

  return response;
}

export const Route = createFileRoute('/api/image')({
  server: { handlers: { GET: ({ request }) => optimizeImage(request) } },
});
