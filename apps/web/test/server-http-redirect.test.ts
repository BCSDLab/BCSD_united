import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

test('web server handles canonical origins and Apple Universal Links before SSR', async (t) => {
  const key = '.well-known/apple-app-site-association';
  const association = { applinks: { details: [{ components: [{ '/': '*/lost-item*' }] }] } };
  const files = new Map([[key, association]]);
  const metadata = { httpEtag: '"aasa"' };
  const env = {
    KOIN_ENVIRONMENT: 'preview',
    WELL_KNOWN: {
      head: async (path: string) => (files.has(path) ? metadata : null),
      get: async (path: string) =>
        files.has(path) ? { ...metadata, body: Response.json(files.get(path)).body } : null,
    },
  };
  Object.assign(globalThis, { __serverTestEnv: env });
  t.after(() => Reflect.deleteProperty(globalThis, '__serverTestEnv'));
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'cloudflare:workers') {
        return { url: 'data:text/javascript,export const env = globalThis.__serverTestEnv', shortCircuit: true };
      }
      if (specifier === '@tanstack/react-start/server') {
        return {
          url: 'data:text/javascript,export const createStartHandler = () => async () => new Response(null); export const defaultStreamHandler = () => {}',
          shortCircuit: true,
        };
      }
      if (specifier === '@tanstack/react-start/server-entry') {
        return { url: 'data:text/javascript,export const createServerEntry = entry => entry', shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
  });
  // 모듈 로드 전 Cloudflare 및 React Start 의존성을 모의하기 위해 동적 import가 필요하다.
  t.after(() => hooks.deregister());
  const { default: server } = await import('../src/server');

  for (const host of ['koreatech.in', 'stage.koreatech.in']) {
    for (const origin of [`http://${host}`, `http://${host}:8080`, `https://${host}:2053`]) {
      const response = await server.fetch(new Request(`${origin}/articles/20632?search=test%20value&sort=recent`));
      assert.equal(response.status, 308);
      assert.equal(response.headers.get('Location'), `https://${host}/articles/20632?search=test%20value&sort=recent`);
    }

    const post = await server.fetch(new Request(`http://${host}/api/articles`, { method: 'POST' }));
    assert.equal(post.status, 308);
    assert.equal(post.headers.get('Location'), `https://${host}/api/articles`);
  }

  for (const url of ['http://localhost:3000/', 'http://koin-web.example.workers.dev/', 'https://koreatech.in/']) {
    const response = await server.fetch(new Request(url));
    assert.equal(response.status, 200);
  }

  await t.test('both app domains serve the extensionless JSON directly, without SSR or a redirect', async () => {
    for (const host of ['koreatech.in', 'stage.koreatech.in']) {
      const url = `https://${host}/${key}`;
      const response = await server.fetch(new Request(url));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Content-Type'), 'application/json');
      assert.equal(response.headers.get('Cache-Control'), 'public, max-age=300');
      assert.equal(response.headers.get('X-Robots-Tag'), 'noindex, nofollow');
      assert.deepEqual(await response.json(), association);

      const head = await server.fetch(new Request(url, { method: 'HEAD' }));
      assert.equal(head.status, 200);
      assert.equal(head.headers.get('Content-Type'), 'application/json');
      assert.equal(head.headers.get('X-Robots-Tag'), 'noindex, nofollow');
      assert.equal(head.headers.get('ETag'), response.headers.get('ETag'));
      assert.equal(head.body, null);
    }
  });

  await t.test('the association is read-only and missing data never becomes a cached HTML response', async () => {
    const url = `https://koreatech.in/${key}`;
    const put = await server.fetch(new Request(url, { method: 'PUT' }));
    assert.equal(put.status, 405);
    assert.equal(put.headers.get('Allow'), 'GET, HEAD');

    files.clear();
    const missing = await server.fetch(new Request(url));
    assert.equal(missing.status, 503);
    assert.equal(missing.headers.get('Cache-Control'), 'no-store');
  });
});
