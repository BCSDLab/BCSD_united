import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier.startsWith('./') &&
      context.parentURL?.includes('/apps/error-automation/src/') &&
      !specifier.endsWith('.ts')
    )
      return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});
const { buildIssueDraft } = await import('../src/issue-evidence.ts');
const observed = Date.now() - 30_000;
const env = {
  SENTRY_ORGANIZATION: 'bcsd',
  SENTRY_READ_TOKEN: 'local-sentry-read-secret',
  SENTRY_PROJECT_HOSTS: '{"koin-united-prod":["koreatech.in"],"koin-united-preview":["stage.koreatech.in"]}',
  CLOUDFLARE_DIAGNOSTICS_TOKEN: 'local-cloudflare-read-secret',
};
const sentry = {
  source: 'sentry',
  sourceId: '123',
  project: 'koin-united-prod',
  app: 'web',
  scope: { organization: 'bcsd' },
};
const cloudflare = {
  source: 'cloudflare',
  sourceId: '0123456789abcdef0123456789abcdef',
  project: 'koin-web',
  app: 'web',
  scope: {
    accountId: 'abe06b869950de952decf9df29c6f1a3',
    policyId: '3bcbfa2a0c04416ca7e3da038f77ac37',
    workerName: 'koin-web',
  },
};
const cfEndpoint =
  'https://api.cloudflare.com/client/v4/accounts/abe06b869950de952decf9df29c6f1a3/workers/observability/issues/01234567-89ab-cdef-0123-456789abcdef';
const sentryEndpoint = 'https://sentry.io/api/0/organizations/bcsd/issues/123/';

function fixtures(t, entries) {
  const seen = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const href = String(url);
    seen.push(href);
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'manual');
    assert.match(options.headers.Authorization, /^Bearer local-(?:sentry|cloudflare)-read-secret$/);
    if (!(href in entries)) throw new Error(`Unexpected provider request: ${href}`);
    const value = entries[href];
    return value instanceof Response ? value : Response.json(value);
  });
  return seen;
}

const sentryEvent = {
  platform: 'javascript',
  sdk: { name: 'sentry.javascript.react' },
  groupID: '123',
  eventID: 'f'.repeat(32),
  entries: [
    { type: 'request', data: { method: 'GET', url: 'https://koreatech.in/api/image?user=secret@example.com' } },
    {
      type: 'exception',
      data: {
        values: [
          {
            value: 'user secret@example.com <script>',
            stacktrace: {
              frames: [
                { filename: 'src/components/Image.tsx', lineNo: 42, inApp: true, context_line: 'private-token' },
                { filename: 'src/../../secret.ts', lineNo: 1, inApp: true },
              ],
            },
          },
        ],
      },
    },
  ],
};

test('Sentry draft retains reviewed route and known source line but no provider prose or identifiers', async (t) => {
  const seen = fixtures(t, {
    [sentryEndpoint]: {
      id: 123,
      project: { slug: 'koin-united-prod' },
      status: 'unresolved',
      title: 'private title @secret@example.com',
      metadata: { type: 'TypeError' },
    },
    [`${sentryEndpoint}events/latest/`]: sentryEvent,
  });
  const draft = await buildIssueDraft(env, sentry, observed);
  assert.equal(draft.profile, 'other');
  assert.equal(draft.cached, false);
  assert.equal(draft.trace, undefined);
  assert.match(draft.body, /^## Sentry · koin-united-prod\n/);
  assert.match(draft.title, /GET \/api\/image 브라우저 TypeError/);
  assert.match(draft.body, /apps\/web\/src\/components\/Image\.tsx:42/);
  assert.match(draft.body, /GET \/api\/image/);
  assert.doesNotMatch(draft.title + draft.body, /123|private|secret|https?:|@|[<>]|context_line|private-token/);
  assert.deepEqual(seen, [sentryEndpoint, `${sentryEndpoint}events/latest/`]);
});

test('a confirmed unresolved Sentry issue still gets a report when the event has expired', async (t) => {
  fixtures(t, {
    [sentryEndpoint]: { id: '123', project: { slug: sentry.project }, status: 'unresolved' },
    [`${sentryEndpoint}events/latest/`]: new Response(null, { status: 404 }),
  });
  const draft = await buildIssueDraft(env, sentry, observed - 15 * 86400000);
  assert.match(draft.body, /## Sentry · koin-united-prod/);
  assert.match(draft.body, /확인된 앱 소스 위치: 없음/);
  assert.match(draft.body, /확인된 요청 경로: 없음/);
});

test('Sentry withholds unreviewed URLs and paths', async (t) => {
  fixtures(t, {
    [sentryEndpoint]: { id: '123', project: { slug: 'koin-united-prod' }, status: 'unresolved' },
    [`${sentryEndpoint}events/latest/`]: {
      ...sentryEvent,
      groupID: 123,
      entries: [
        { type: 'request', data: { method: 'GET', url: 'https://evil.invalid/api/image?token=private' } },
        {
          type: 'exception',
          data: {
            values: [
              {
                stacktrace: {
                  frames: [
                    { filename: 'src/users/secret@example.com.ts', lineNo: 7, inApp: true },
                    { filename: 'src/safe.ts', lineNo: 0, inApp: true },
                  ],
                },
              },
            ],
          },
        },
      ],
    },
  });
  const draft = await buildIssueDraft(env, sentry, observed);
  assert.match(draft.body, /요청 경로: 없음/);
  assert.match(draft.body, /소스 위치: 없음/);
  assert.doesNotMatch(draft.title + draft.body, /evil|private|@|https?:|[<>]/);
});

test('Sentry rejects mismatched canonical project and event group', async (t) => {
  fixtures(t, {
    [sentryEndpoint]: { id: '123', project: { slug: 'unexpected' }, status: 'unresolved' },
  });
  await assert.rejects(buildIssueDraft(env, sentry, observed), /identity/);
  t.mock.restoreAll();
  fixtures(t, {
    [sentryEndpoint]: { id: '123', project: { slug: 'koin-united-prod' }, status: 'unresolved' },
    [`${sentryEndpoint}events/latest/`]: { ...sentryEvent, groupID: 999 },
  });
  await assert.rejects(buildIssueDraft(env, sentry, observed), /event identity/);
});

test('Cloudflare filters foreign samples and projects only numeric trace events', async (t) => {
  const trail = Array.from({ length: 22 }, (_, i) => ({
    type: i % 2 ? 'log' : 'span',
    name: i === 0 ? 'cache_match' : i === 2 ? 'fetch' : '<script>',
    message: 'personal secret@example.com',
    timestamp: observed - 1_000 + i,
  }));
  const seen = fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'HttpServerError · HTTP 502',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed + 10,
          worker: { scriptName: 'koin-api' },
          invocation: { method: 'GET', path: '/api/image', statusCode: 502 },
        },
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web', scriptVersion: { id: 'private-provider-id' } },
          invocation: { method: 'GET', path: '/api/image', statusCode: 502, id: 'private-request' },
          trail,
        },
        {
          timestamp: observed - 20,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/user/secret@example.com', statusCode: 502 },
        },
      ],
    },
  });
  const draft = await buildIssueDraft(env, cloudflare, observed);
  assert.equal(draft.profile, 'image');
  assert.equal(draft.cached, true);
  assert.match(draft.body, /^## Cloudflare Workers Issues · koin-web\n/);
  assert.match(draft.body, /GET \/api\/image · HTTP 502/);
  assert.equal(draft.trace.worker, 'koin-web');
  assert.equal(draft.trace.version, null);
  assert.equal(draft.trace.events.length, 16);
  assert.equal(draft.trace.omitted, 6);
  assert.deepEqual(draft.trace.events.map((item) => item.kind).slice(0, 4), ['cache_match', 'log', 'fetch', 'log']);
  assert.doesNotMatch(JSON.stringify(draft), /01234567|private|secret|https?:|@|[<>]|scriptVersion|invocation/);
  assert.deepEqual(seen, [cfEndpoint, `${cfEndpoint}/occurrences?per_page=20`]);
});

test('Cloudflare does not infer route or reproduction profile from a different HTTP status', async (t) => {
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'HttpServerError · HTTP 502',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/api/image', statusCode: 500 },
        },
      ],
    },
  });
  const draft = await buildIssueDraft(env, cloudflare, observed);
  assert.equal(draft.profile, 'other');
  assert.equal(draft.cached, false);
  assert.equal(draft.trace, undefined);
  assert.doesNotMatch(draft.title, /api\/image/);
});

test('Cloudflare unknown path is classified privately and missing samples never imply route or profile', async (t) => {
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'Provider title with https://private.invalid and @user',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/account/secret@example.com', statusCode: 500 },
        },
      ],
    },
  });
  const draft = await buildIssueDraft(env, cloudflare, observed);
  assert.equal(draft.profile, 'other');
  assert.equal(draft.trace.route, 'GET 웹 경로 (비공개)');
  assert.match(draft.title, /GET 웹 경로 \(비공개\) Worker 오류/);
  assert.doesNotMatch(JSON.stringify(draft), /secret|https?:|@|[<>]/);
});

test('resolved, ignored, low-risk and missing canonical issues suppress without requesting occurrences', async (t) => {
  for (const provider of [sentry, cloudflare]) {
    for (const status of ['resolved', 'ignored']) {
      const canonical =
        provider.source === 'sentry'
          ? { id: 123, project: { slug: 'koin-united-prod' }, status }
          : {
              success: true,
              result: {
                issue: {
                  id: '01234567-89ab-cdef-0123-456789abcdef',
                  service: 'koin-web',
                  status,
                  title: 'Worker error',
                },
              },
            };
      const seen = fixtures(t, { [provider.source === 'sentry' ? sentryEndpoint : cfEndpoint]: canonical });
      assert.equal(await buildIssueDraft(env, provider, observed), null);
      assert.equal(seen.length, 1);
      t.mock.restoreAll();
    }
    const seen = fixtures(t, {
      [provider.source === 'sentry' ? sentryEndpoint : cfEndpoint]: new Response(null, { status: 404 }),
    });
    assert.equal(await buildIssueDraft(env, provider, observed), null);
    assert.equal(seen.length, 1);
    t.mock.restoreAll();
  }
  const seen = fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'Potential vulnerability scan · private path · low risk',
        },
      },
    },
  });
  assert.equal(await buildIssueDraft(env, cloudflare, observed), null);
  assert.equal(seen.length, 1);
});

test('authentication, canonical mismatches, redirects and response drift fail closed', async (t) => {
  for (const [value, expected] of [
    [new Response(null, { status: 401 }), /provider unavailable/],
    [new Response(null, { status: 403 }), /provider unavailable/],
    [new Response(null, { status: 302, headers: { Location: 'https://evil.invalid' } }), /provider unavailable/],
    [{ success: true, result: { issue: { id: 'other', service: 'koin-web', status: 'active' } } }, /identity/],
  ]) {
    fixtures(t, { [cfEndpoint]: value });
    await assert.rejects(buildIssueDraft(env, cloudflare, observed), expected);
    t.mock.restoreAll();
  }
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'error',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: { success: true, result: { unexpected: 'not an array' } },
  });
  await assert.rejects(buildIssueDraft(env, cloudflare, observed), /occurrences response/);
  t.mock.restoreAll();
  fixtures(t, {
    [cfEndpoint]: new Response(JSON.stringify({ data: 'x'.repeat(500_000) }), {
      headers: { 'Content-Type': 'application/json' },
    }),
  });
  await assert.rejects(buildIssueDraft(env, cloudflare, observed), /exceeds limit/);
  t.mock.restoreAll();
  fixtures(t, {
    [sentryEndpoint]: { id: 123, project: { slug: 'koin-united-prod' }, status: 'unresolved' },
    [`${sentryEndpoint}events/latest/`]: new Response(null, { status: 403 }),
  });
  await assert.rejects(buildIssueDraft(env, sentry, observed), /provider unavailable/);
});
