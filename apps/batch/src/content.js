/** @param {Request} request @param {Env} env */
export async function serveContent(request, env) {
  const url = new URL(request.url);
  if (
    env.MODE === 'shadow' ||
    !['GET', 'HEAD'].includes(request.method) ||
    url.search ||
    !/^\/articles\/content\/board_[567]\/[0-9a-f]{64}\.txt$/.test(url.pathname)
  ) {
    return new Response(null, { status: 404 });
  }
  const key = url.pathname.slice(1);
  const object = request.method === 'HEAD' ? await env.NOTICES.head(key) : await env.NOTICES.get(key);
  if (!object) return new Response(null, { status: 404 });
  const headers = new Headers({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'public, max-age=300',
    'Content-Length': String(object.size),
    ETag: object.httpEtag,
  });
  if (request.headers.get('If-None-Match') === object.httpEtag) return new Response(null, { status: 304, headers });
  return new Response('body' in object ? /** @type {R2ObjectBody} */ (object).body : null, { headers });
}
