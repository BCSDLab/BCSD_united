import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const main = 'https://api.koreatech.in';
const preview = 'https://api.stage.koreatech.in';

test('웹 서비스 바인딩은 운영 익명 공개 조회만 처리하고 쓰기·인증·검색을 재전송하지 않는다', async (t) => {
  const workerModule = 'data:text/javascript,export const env={}';
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'cloudflare:workers') return { url: workerModule, shortCircuit: true };

      return nextResolve(specifier, context);
    },
  });
  t.after(() => hooks.deregister());
  // 로컬 Node에서 제공하지 않는 Cloudflare 모듈을 설치한 뒤 실제 프록시와 SSR 요청 코드를 읽는다.
  const { env } = (await import(workerModule)) as { env: Record<string, unknown> };
  const { Route } = await import('../src/routes/api.$');
  const { fetchApiRequest } = await import('../src/utils/ssr/apiTarget');
  const http = t.mock.method(globalThis, 'fetch', async (request: Request) =>
    Response.json({ path: request.url, method: request.method }),
  );
  let fail: 'none' | 'error' | 'abort' | 'brokenBody' | 'lateCancel' | 'abortedResponse' = 'none';
  const cancellation = Promise.withResolvers<void>();
  let code = 200;
  let controller = new AbortController();
  const direct = t.mock.fn(async (r: Request) => {
    if (fail === 'brokenBody') {
      return new Response(
        new ReadableStream({
          start(stream) {
            stream.error(new Error('connection closed'));
          },
        }),
        { status: 503 },
      );
    }
    if (fail === 'lateCancel')
      return new Response(new ReadableStream({ cancel: () => cancellation.promise }), { status: 503 });
    if (fail === 'abortedResponse') {
      controller.abort();

      return new Response(null, { status: 503 });
    }
    if (fail === 'abort') controller.abort();
    if (fail !== 'none') throw new Error('binding unavailable');

    return Response.json(
      { resource: new URL(r.url).pathname },
      { status: code, headers: { 'X-Koin-Backend': 'workers' } },
    );
  });
  Object.assign(env, { KOIN_ENVIRONMENT: 'main', KOIN_API_ORIGIN: main, KOIN_PUBLIC_API: { fetch: direct } });
  const handlers = Route.options.server?.handlers as { GET: (context: { request: Request }) => Promise<Response> };
  const proxy = (path: string, headers?: Record<string, string>, signal?: AbortSignal) =>
    handlers.GET({ request: new Request(`https://koreatech.in/api${path}`, { headers, signal }) });
  for (const path of [
    '/depts',
    '/weather',
    '/dinings',
    '/dinings?date=270101',
    '/articles?boardId=5&page=2&limit=10',
    '/bus?bus_type=city&arrival=terminal&depart=koreatech',
    '/bus/timetable/city?bus_number=400&direction=종합터미널',
    '/banner-categories',
    '/v3/semesters',
    '/shops/categories',
    '/bus/courses',
  ]) {
    const response = await proxy(path, { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' });
    assert.equal(response.headers.get('X-Koin-Transport'), 'service', path);
    assert.equal(response.headers.get('X-Koin-Backend'), 'workers');
    assert.deepEqual(await response.json(), { resource: path.split('?')[0] });
  }
  const ssr = await fetchApiRequest(new Request(`${main}/weather`, { headers: { Origin: 'https://koreatech.in' } }));
  assert.deepEqual(await ssr.json(), { resource: '/weather' });
  assert.equal(http.mock.callCount(), 0);
  const json = await proxy('/weather', { Accept: 'application/json, text/plain, */*', 'Accept-Language': 'ko' });
  assert.equal(json.headers.get('X-Koin-Transport'), 'service');
  const sent = direct.mock.callCount();
  for (const h of [
    'Accept',
    'Cookie',
    'Authorization',
    'If-None-Match',
    'Range',
    'X-CSRF-Token',
    'X-Koin-Service-Token',
    'access_history_id',
  ]) {
    const response = await proxy('/depts', { [h]: 'not-a-credential' });
    assert.deepEqual(await response.json(), { path: `${main}/depts`, method: 'GET' });
  }
  for (const path of [
    '/articles/search?query=abc',
    '/v2/articles/123',
    '/articles?boardId=5&page=1&limit=10&query=abc',
    '/articles?boardId=2&page=1&limit=10',
    '/weather?time=1',
    '/v2/web/auth/session',
    '/graduation/agree',
    '/bus?bus_type=shuttle&depart=terminal&arrival=koreatech',
    '/dinings?date=270101&date=270102',
  ]) {
    const res = await proxy(path);
    assert.deepEqual(await res.json(), { path: main + path, method: 'GET' });
  }
  for (const method of ['HEAD', 'POST', 'PATCH', 'DELETE']) {
    const res = await fetchApiRequest(new Request(`${main}/depts`, { method }));
    assert.deepEqual(await res.json(), { path: `${main}/depts`, method });
  }
  Object.assign(env, { KOIN_ENVIRONMENT: 'preview', KOIN_API_ORIGIN: preview });
  assert.deepEqual(await (await proxy('/weather')).json(), { path: `${preview}/weather`, method: 'GET' });
  assert.equal(direct.mock.callCount(), sent);
  assert.throws(() => fetchApiRequest(new Request(`${main}/weather`)), /does not match the Worker environment/);
  Object.assign(env, { KOIN_ENVIRONMENT: 'main', KOIN_API_ORIGIN: main });
  const before = http.mock.callCount();
  for (const status of [400, 404, 429]) {
    code = status;
    assert.equal((await proxy('/weather')).status, status);
  }
  assert.equal(http.mock.callCount(), before);
  code = 503;
  controller = new AbortController();
  assert.deepEqual(await (await proxy('/weather', undefined, controller.signal)).json(), {
    path: `${main}/weather`,
    method: 'GET',
  });
  const fallbackSignal = (http.mock.calls.at(-1)?.arguments[1] as RequestInit | undefined)?.signal;
  assert.ok(fallbackSignal);
  assert.equal(fallbackSignal.aborted, false);
  controller.abort();
  assert.equal(fallbackSignal.aborted, true);
  fail = 'error';
  assert.deepEqual(await (await proxy('/weather')).json(), { path: `${main}/weather`, method: 'GET' });
  fail = 'brokenBody';
  assert.deepEqual(await (await proxy('/weather')).json(), { path: `${main}/weather`, method: 'GET' });
  fail = 'lateCancel';
  try {
    assert.deepEqual(await (await proxy('/weather')).json(), { path: `${main}/weather`, method: 'GET' });
  } finally {
    cancellation.resolve();
  }
  fail = 'abortedResponse';
  controller = new AbortController();
  await assert.rejects(proxy('/weather', undefined, controller.signal), { name: 'AbortError' });
  assert.equal(http.mock.callCount(), before + 4);
  fail = 'abort';
  controller = new AbortController();
  await assert.rejects(
    fetchApiRequest(new Request(`${main}/weather`, { signal: controller.signal })),
    /binding unavailable/,
  );
  assert.equal(http.mock.callCount(), before + 4);

  await t.test('5초 동안 헤더가 없으면 바인딩만 중단하고 같은 HTTP 요청을 한 번 보낸다', async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const signals: AbortSignal[] = [];
    env.KOIN_PUBLIC_API = {
      fetch: (_: Request, { signal }: { signal: AbortSignal }) => {
        signals.push(signal);
        const { promise, reject } = Promise.withResolvers<Response>();
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        return promise;
      },
    };
    const previous = http.mock.callCount();
    const req = new Request(`${main}/dinings?date=270101`);
    const pending = fetchApiRequest(req);
    t.mock.timers.tick(4_999);
    assert.equal(signals[0].aborted, false);
    assert.equal(http.mock.callCount(), previous);
    t.mock.timers.tick(1);
    assert.deepEqual(await (await pending).json(), { path: req.url, method: 'GET' });
    assert.equal(signals[0].aborted, true);
    assert.equal(req.signal.aborted, false);
    assert.equal(http.mock.callCount(), previous + 1);

    const caller = new AbortController();
    const cancelled = new Request(`${main}/weather`, { signal: caller.signal });
    const reading = fetchApiRequest(cancelled);
    caller.abort();
    assert.equal(signals[1].aborted, true);
    await assert.rejects(reading, { name: 'AbortError' });
    await assert.rejects(fetchApiRequest(cancelled), { name: 'AbortError' });
    t.mock.timers.tick(5_000);
    assert.equal(signals.length, 2);
    assert.equal(http.mock.callCount(), previous + 1);

    env.KOIN_PUBLIC_API = {
      fetch: async (_: Request, { signal }: { signal: AbortSignal }) => {
        signals.push(signal);
        return Response.json({ ok: true });
      },
    };
    const ready = await fetchApiRequest(req);
    t.mock.timers.tick(5_000);
    assert.equal(signals[2].aborted, false);
    assert.deepEqual(await ready.json(), { ok: true });
  });

  Object.assign(env, { KOIN_API: { fetch: async () => Response.json({ source: 'local' }) } });
  assert.deepEqual(await (await proxy('/weather')).json(), { source: 'local' });
});
