import assert from 'node:assert/strict';
import test from 'node:test';
import { syncDepartments } from '@api/koin-db/depts';
import gateway from '@api/koin-db/gateway';
import type { Bindings } from '@api/runtime';

test('publishes the ordered Java response unchanged and falls back without replacing a valid snapshot', async (t) => {
  const time = Date.UTC(2026, 0, 1);
  const java =
    '[{"name":"컴퓨터공학부","curriculum_link":"https://example.org/b","dept_nums":["35","36"]},\n{"name":"건축공학부","curriculum_link":"https://example.org/a","dept_nums":["72"]}]';
  let upstream = java;
  let snapshot: { value: string; metadata: { fetchedAt: number } } | null = null;
  let offline = false;
  const kv = {
    put: async (_: string, value: string, options: { metadata: { fetchedAt: number } }) => {
      snapshot = { value, metadata: options.metadata };
    },
    getWithMetadata: async () => {
      if (offline) throw new Error('offline');
      return snapshot ?? { value: null, metadata: null };
    },
  };
  const env = { ENVIRONMENT: 'production', KOIN_DB_BRIDGE_TOKEN: 'x'.repeat(32), BATCH_KV: kv } as unknown as Bindings;
  const origin = t.mock.method(globalThis, 'fetch', async (request: Request) => {
    assert.ok(request.url.startsWith('https://admin.koreatech.in/_koin_api/'));
    return new Response(upstream);
  });
  const get = (path = '/depts', method = 'GET') => gateway.request(`https://unit.test${path}`, { method }, env);
  t.mock.method(Date, 'now', () => time);
  assert.equal((await get()).headers.get('X-Koin-Backend'), 'aws');
  await syncDepartments(env, time + 60_000);
  assert.equal(origin.mock.callCount(), 1);
  await syncDepartments(env, time);
  upstream = '{"error":"bad response"}';
  await assert.rejects(syncDepartments(env, time), /Invalid department list/);
  const hit = await get();
  assert.equal(hit.headers.get('X-Koin-Backend'), 'workers');
  assert.equal(await hit.text(), java);
  const withQuery = await get('/depts?language=ko-KR');
  assert.equal(withQuery.headers.get('X-Koin-Backend'), 'workers');
  assert.equal(await withQuery.text(), java);
  for (const [path, method] of [
    ['/dept', 'GET'],
    ['/depts/major', 'GET'],
    ['/depts', 'POST'],
  ] as const) {
    assert.equal((await get(path, method)).headers.get('X-Koin-Backend'), 'aws');
  }
  for (const [name, value] of [
    ['Cookie', 'session=a'],
    ['Authorization', 'Bearer a'],
    ['Accept', 'image/png'],
  ]) {
    const forwarded = await gateway.request('https://unit.test/depts', { headers: { [name]: value } }, env);
    assert.equal(forwarded.headers.get('X-Koin-Backend'), 'aws', name);
  }
  offline = true;
  assert.equal((await get()).headers.get('X-Koin-Backend'), 'aws');
  offline = false;
  t.mock.method(Date, 'now', () => time + 3_600_000);
  const stale = await get();
  assert.equal(stale.headers.get('X-Koin-Backend'), 'aws');
  assert.equal(await stale.text(), upstream);
});
