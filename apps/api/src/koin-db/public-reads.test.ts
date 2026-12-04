import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import gateway from '@api/koin-db/gateway';
import type { Bindings } from '@api/runtime';

const env = { ENVIRONMENT: 'preview', AUTH_ALLOWED_ORIGINS: 'https://stage.koreatech.in' } as Bindings;
const entries = new Map<string, Response>();
const original = Object.getOwnPropertyDescriptor(globalThis, 'caches');
let pending: Promise<void>[];
beforeEach(() => {
  entries.clear();
  pending = [];
  Object.defineProperty(globalThis, 'caches', {
    configurable: true,
    value: {
      default: {
        match: async (key: Request) => entries.get(key.url)?.clone(),
        put: async (key: Request, response: Response) => entries.set(key.url, response),
      },
    },
  });
});
afterEach(() => {
  if (original) Object.defineProperty(globalThis, 'caches', original);
  else Reflect.deleteProperty(globalThis, 'caches');
});
async function get(path: string, headers?: HeadersInit, method = 'GET') {
  const ctx = {
    waitUntil(p: Promise<void>) {
      pending.push(p);
    },
  } as ExecutionContext;
  const response = await gateway.request(`https://worker.example${path}`, { method, headers }, env, ctx);
  await Promise.all(pending.splice(0));
  return response;
}

test('only repeated anonymous public GETs hit; query and CORS variants stay separate', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async (req: Request) => {
    const h = new Headers({ Vary: 'Origin, Accept-Encoding' });
    if (req.headers.has('Origin')) h.set('Access-Control-Allow-Origin', req.headers.get('Origin')!);
    return Response.json({ path: new URL(req.url).search }, { headers: h });
  });
  const path = '/depts/major?student_year=2025';
  assert.equal((await get(path)).headers.get('X-Koin-Backend'), 'aws');
  const hit = await get(path);
  assert.equal(hit.headers.get('X-Koin-Backend'), 'workers');
  assert.equal(hit.headers.get('Cache-Control'), 'no-store');
  assert.equal(hit.headers.has('X-Koin-Internal-Expires'), false);
  assert.deepEqual(await hit.json(), { path: '?student_year=2025' });
  assert.equal(fetch.mock.callCount(), 1);
  for (const [name, value] of [
    ['Cookie', 'session=a'],
    ['Authorization', 'Bearer a'],
    ['Range', 'bytes=0-9'],
    ['X-Koin-Service-Token', 'a'],
    ['If-None-Match', 'v1'],
    ['X-User', 'a'],
    ['Origin', 'https://other.example'],
  ]) {
    assert.equal((await get(path, { [name]: value })).headers.get('X-Koin-Backend'), 'aws');
  }
  assert.equal((await get('/depts/major?student_year=2026')).headers.get('X-Koin-Backend'), 'aws');
  assert.equal((await get(path, {}, 'POST')).headers.get('X-Koin-Backend'), 'aws');
  assert.equal((await get(path, { Origin: 'https://stage.koreatech.in' })).headers.get('X-Koin-Backend'), 'aws');
  assert.equal(
    (await get(path, { Origin: 'https://stage.koreatech.in' })).headers.get('Access-Control-Allow-Origin'),
    'https://stage.koreatech.in',
  );
  assert.equal((await get(path)).headers.get('Access-Control-Allow-Origin'), null);
});

test('private, invalid, oversized, deleted and unsuccessful responses never seed the cache', async (t) => {
  let response: Response;
  t.mock.method(globalThis, 'fetch', async () => response.clone());
  for (const candidate of [
    Response.json({ id: 1, is_deleted: true }),
    Response.json({ id: 2, is_deleted: false }),
    ...[
      ['Set-Cookie', 'a=1'],
      ['Cache-Control', 'private'],
      ['Vary', 'Accept-Language'],
    ].map(([name, value]) => Response.json({ id: 1, is_deleted: false }, { headers: { [name]: value } })),
    new Response('error', { status: 503 }),
    new Response('invalid', { headers: { 'Content-Type': 'application/json' } }),
    Response.json({ id: 1, is_deleted: false, description: 'a'.repeat(1024 * 1024) }),
  ]) {
    response = candidate;
    const r = await get('/lands/1');
    assert.equal(r.status, candidate.status);
    assert.equal(entries.size, 0);
  }
  response = Response.json({ id: 1, is_deleted: false });
  await get('/lands/1');
  assert.equal((await get('/lands/1')).headers.get('X-Koin-Backend'), 'workers');
});

test('weather cache stops at the hour, including when origin crosses the boundary', async (t) => {
  const start = Date.UTC(2026, 5, 1, 11, 59, 57);
  t.mock.timers.enable({ apis: ['Date'], now: start });
  let delayed = false;
  t.mock.method(globalThis, 'fetch', async () => {
    if (delayed) t.mock.timers.tick(4000);
    return Response.json({ hour: delayed ? 'old' : 'current' });
  });
  await get('/weather');
  assert.equal((await get('/weather')).headers.get('X-Koin-Backend'), 'workers');
  t.mock.timers.tick(3000);
  assert.equal((await get('/weather')).headers.get('X-Koin-Backend'), 'aws');
  entries.clear();
  t.mock.timers.tick(3_597_000);
  delayed = true;
  await get('/weather');
  assert.equal(entries.size, 0);
});

test('no entry outlives KST midnight, even on a route whose own TTL is longer', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 5, 1, 14, 59, 57) });
  t.mock.method(globalThis, 'fetch', async () => Response.json([]));
  await get('/shops/categories');
  assert.equal((await get('/shops/categories')).headers.get('X-Koin-Backend'), 'workers');
  t.mock.timers.tick(3000);
  assert.equal((await get('/shops/categories')).headers.get('X-Koin-Backend'), 'aws');
});

test('encoding and order variants of one query share an entry', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ recruitments: [] }));
  await get('/team-recruitments?status=RECRUITING&page=2');
  for (const query of ['page=2&status=RECRUITING', 'status=%52ECRUITING&page=2'])
    assert.equal((await get(`/team-recruitments?${query}`)).headers.get('X-Koin-Backend'), 'workers', query);
  assert.equal((await get('/team-recruitments?status=RECRUITING&page=3')).headers.get('X-Koin-Backend'), 'aws');
  assert.equal(fetch.mock.callCount(), 2);
});

test('a menu is stored only under the shop that owns it', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ id: 7, shop_id: 9, name: '김밥' }));
  await get('/shops/5/menus/7');
  assert.equal(entries.size, 0);
  await get('/shops/9/menus/7');
  assert.equal((await get('/shops/9/menus/7')).headers.get('X-Koin-Backend'), 'workers');
  assert.equal((await get('/shops/5/menus/7')).headers.get('X-Koin-Backend'), 'aws');
});
