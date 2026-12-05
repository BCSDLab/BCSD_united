import assert from 'node:assert/strict';
import test from 'node:test';
import { createViewer } from '../src/viewer.ts';

const worker = createViewer('<main>history</main><style>main{}</style><script>void 0</script>');
const token = 'history-' + 'h'.repeat(40);
const email = 'pedogunu@gmail.com';
const snapshot = { version: 1, checkedAt: 1, limit: 200, total: 0, byStatus: {}, byKind: {}, jobs: [] };
const access = (identity = { email }, aud = 'history-app') => ({
  access: { aud, getIdentity: async () => identity },
});

function harness(upstream = () => Response.json(snapshot)) {
  const calls = [];
  const env = {
    CF_ACCESS_AUD: 'history-app',
    ALLOWED_EMAIL: email,
    ERROR_HISTORY_TOKEN: token,
    ERROR_AUTOMATION: {
      async fetch(url, init) {
        calls.push({ url, init });
        return upstream(url, init);
      },
    },
  };
  const request = (path, options = {}, ctx = access()) =>
    worker.fetch(new Request('https://history.example' + path, options), env, ctx);
  return { env, request, calls };
}

test('only the Access audience plus the allowed email can read the page or history', async () => {
  const h = harness();
  const forged = {
    headers: {
      'cf-access-jwt-assertion': 'forged',
      'cf-access-authenticated-user-email': email,
      cookie: 'CF_Authorization=forged',
    },
  };
  for (const path of ['/', '/api/history']) {
    assert.equal((await h.request(path, forged, {})).status, 403);
    assert.equal((await h.request(path, {}, access(undefined, 'other-app'))).status, 403);
    assert.equal((await h.request(path, forged, access({ email: 'someone@example.com' }))).status, 403);
    assert.equal((await h.request(path, {}, access(null))).status, 403);
    assert.equal(
      (
        await h.request(
          path,
          {},
          {
            access: {
              aud: 'history-app',
              getIdentity: async () => {
                throw new Error('identity unavailable');
              },
            },
          },
        )
      ).status,
      403,
    );
  }
  assert.equal(h.calls.length, 0);
  const page = await h.request('/', {}, access({ email: 'PedoGunu@Gmail.com' }));
  assert.equal(page.status, 200);
  assert.equal(await page.text(), '<main>history</main><style>main{}</style><script>void 0</script>');
  assert.equal(page.headers.get('cache-control'), 'private, no-store');
  assert.equal(page.headers.get('x-content-type-options'), 'nosniff');
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /script-src 'sha256-[A-Za-z0-9+/]+=*';/);
  assert.doesNotMatch(csp, /unsafe-inline/);
  const head = await h.request('/', { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
});

test('missing Access audience or allowed email fails closed before authentication', async () => {
  for (const change of [{ CF_ACCESS_AUD: undefined }, { CF_ACCESS_AUD: ' history-app' }, { ALLOWED_EMAIL: '' }]) {
    const h = harness();
    Object.assign(h.env, change);
    assert.equal((await h.request('/api/history')).status, 503);
    assert.equal(h.calls.length, 0);
  }
});

test('history is proxied through the service binding with the dedicated bearer', async () => {
  const h = harness();
  const response = await h.request('/api/history');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'private, no-store');
  assert.deepEqual(await response.json(), snapshot);
  assert.equal(h.calls.length, 1);
  assert.equal(h.calls[0].url, 'https://error-automation.internal/history?limit=200');
  assert.equal(h.calls[0].init.headers.authorization, 'Bearer ' + token);
  assert.equal(h.calls[0].init.redirect, 'manual');
});

test('upstream failures, malformed or oversized history, and missing credentials are not passed through', async () => {
  const cases = [
    () => new Response('nope', { status: 401 }),
    () => Response.json({ error: 'busy' }, { status: 503 }),
    () => new Response(null, { status: 302, headers: { location: 'https://attacker.example' } }),
    () => new Response('{"version":1,"jobs":[]}', { headers: { 'content-type': 'text/html' } }),
    () => Response.json({ version: 2, jobs: [] }),
    () => new Response('not json', { headers: { 'content-type': 'application/json' } }),
    () => Response.json({ version: 1, jobs: [], pad: 'x'.repeat(2_100_000) }),
    () => {
      throw new Error('binding down');
    },
  ];
  for (const upstream of cases) {
    const response = await harness(upstream).request('/api/history');
    assert.equal(response.status, 502);
    assert.deepEqual(await response.json(), { error: 'history_unavailable' });
  }
  const h = harness();
  h.env.ERROR_HISTORY_TOKEN = 'short';
  assert.equal((await h.request('/api/history')).status, 503);
  assert.equal(h.calls.length, 0);
});

test('history proxy has a bounded deadline', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const started = Promise.withResolvers();
  const h = harness(() => {
    started.resolve();
    return new Promise(() => {});
  });
  const pending = h.request('/api/history');
  await started.promise;
  t.mock.timers.tick(5000);
  assert.equal((await pending).status, 502);
});

test('unknown paths, other methods, and query strings are rejected without reading history', async () => {
  const h = harness();
  for (const path of ['/history', '/api', '/api/history/', '/favicon.ico'])
    assert.equal((await h.request(path)).status, 404, path);
  assert.equal((await h.request('/api/history', { method: 'POST' })).status, 405);
  assert.equal((await h.request('/api/history', { method: 'HEAD' })).status, 405);
  assert.equal((await h.request('/', { method: 'DELETE' })).status, 405);
  assert.equal((await h.request('/?limit=500')).status, 400);
  assert.equal((await h.request('/api/history?limit=500')).status, 400);
  assert.equal(h.calls.length, 0);
});
