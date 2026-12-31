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
const { safeMessage, safePath } = await import('../src/issue-display.ts');

test('keeps the JS property and public path while masking secrets and personal path parameters', () => {
  assert.equal(
    safeMessage("Cannot read properties of undefined (reading 'map')"),
    "Cannot read properties of undefined (reading 'map')",
  );
  assert.equal(safePath('/store/21/reviews?email=secret@example.test'), '/store/21/reviews');
  assert.equal(safePath('/api/v2/shops/164'), '/api/v2/shops/164');
  assert.equal(safePath('/auth/modifyinfo'), '/auth/modifyinfo');
  assert.equal(safePath('/callvan/111/report/456'), '/callvan/:id/report/:id');
  assert.equal(safePath('/order/cancel/very-sensitive'), '/order/cancel/:paymentId');
  assert.equal(safePath('/chat?roomId=private'), '/chat');
  assert.doesNotMatch(
    safeMessage('실패 access_token=private 이메일 person@example.org Cookie: user=alice; foo=secret'),
    /private|alice|secret|person@/,
  );
});
test('module failures keep real filenames and public routes but never signed query strings', () => {
  const syntax = "The requested module './StorePage-B6eaYs0y.js' does not provide an export named 't'";
  assert.equal(safeMessage(syntax), syntax);
  assert.equal(
    safeMessage('Unable to preload CSS for https://koreatech.in/assets/Login-Zg10zz2g.css?sig=private'),
    'Unable to preload CSS for /assets/Login-Zg10zz2g.css',
  );
  assert.equal(safeMessage('failed https://evil.invalid/assets/Login-Zg10zz2g.css?sig=private'), 'failed [주소]');
  assert.equal(safePath('/clubs/26'), '/clubs/26');
});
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
  dateCreated: new Date(observed).toISOString(),
  entries: [
    {
      type: 'request',
      data: {
        url: 'https://koreatech.in/store/164/info?user=secret@example.com',
        response: { status_code: '404' },
      },
    },
    {
      type: 'exception',
      data: {
        values: [
          {
            type: 'Error',
            value: '존재하지 않는 상점입니다. shopId: 164 secret@example.com <script>',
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

test('Sentry retains an actual public pathname without inventing a method and redacts exception values', async (t) => {
  const seen = fixtures(t, {
    [sentryEndpoint]: {
      id: 123,
      project: { slug: 'koin-united-prod' },
      status: 'unresolved',
      title: 'private title @secret@example.com',
      metadata: { type: 'TypeError' },
      firstSeen: new Date(observed - 86_400_000).toISOString(),
      lastSeen: new Date(observed).toISOString(),
      count: '30',
    },
    [`${sentryEndpoint}events/latest/`]: sentryEvent,
  });
  const draft = await buildIssueDraft(env, sentry, observed);
  assert.equal(draft.profile, 'other');
  assert.equal(draft.cached, false);
  assert.equal(draft.trace, undefined);
  assert.match(draft.body, /^## Sentry · koin-united-prod\n/);
  assert.deepEqual(draft.evidence, {
    path: '/store/164/info',
    method: null,
    status: 404,
    message: '존재하지 않는 상점입니다. shopId: 164 [이메일] [표시 내용]',
    frames: ['apps/web/src/components/Image.tsx:42'],
    at: observed,
  });
  assert.match(draft.title, /\/store\/164\/info 존재하지 않는 상점입니다\. shopId: 164/);
  assert.match(draft.body, /apps\/web\/src\/components\/Image\.tsx:42/);
  assert.match(draft.body, /```text\n존재하지 않는 상점입니다\. shopId: 164 \[이메일\]/);
  assert.match(draft.body, /응답 상태: HTTP 404/);
  assert.match(draft.body, /누적 발생: 30건/);
  assert.match(draft.body, /최초 발생: .* KST/);
  assert.match(draft.body, /최근 발생: .* KST/);
  assert.doesNotMatch(draft.title + draft.body, /GET \/store|private|secret|https?:|@|[<>]|context_line|private-token/);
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
  assert.deepEqual(draft.evidence, {
    path: null,
    method: null,
    status: null,
    message: '브라우저 오류',
    frames: [],
    at: null,
  });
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
  assert.deepEqual(draft.evidence.path, null);
  assert.deepEqual(draft.evidence.frames, []);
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
          error: {
            message: '이미지를 불러올 수 없습니다.',
            stack: 'at image (apps/web/src/utils/ts/apiClient.ts:337:12)',
          },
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
  assert.deepEqual(draft.evidence, {
    path: '/api/image',
    method: 'GET',
    status: 502,
    message: '이미지를 불러올 수 없습니다.',
    frames: ['apps/web/src/utils/ts/apiClient.ts:337:12'],
    at: observed,
  });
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
  assert.deepEqual(draft.evidence, {
    path: null,
    method: null,
    status: null,
    message: 'HttpServerError · HTTP 502',
    frames: [],
    at: null,
  });
});

test('Cloudflare projects unknown private route but preserves canonical provider title', async (t) => {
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
  assert.equal(draft.trace, undefined);
  assert.equal(draft.evidence.path, null);
  assert.equal(draft.evidence.message, 'Provider title with [주소] and [멘션]');
  assert.match(draft.title, /Provider title with \[주소\] and \[멘션\]/);
  assert.doesNotMatch(JSON.stringify(draft), /secret|https?:|@|[<>]/);
});

test('Cloudflare keeps a public shop 404 and exact source while stripping signed URLs from article errors', async (t) => {
  const issue = (title) => ({
    success: true,
    result: { issue: { id: '01234567-89ab-cdef-0123-456789abcdef', service: 'koin-web', status: 'active', title } },
  });
  fixtures(t, {
    [cfEndpoint]: issue('HttpServerError · HTTP 404'),
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/store/164?token=private', statusCode: 404 },
          error: {
            message: '존재하지 않는 상점입니다. shopId: 164',
            stack: 'Error: shop 164\\n at APIClient.createKoinError (apps/web/src/utils/ts/apiClient.ts:337:4)',
          },
        },
      ],
    },
  });
  const shop = await buildIssueDraft(env, cloudflare, observed);
  assert.equal(shop.notFoundCandidate, true);
  assert.deepEqual(shop.evidence, {
    path: '/store/164',
    method: 'GET',
    status: 404,
    message: '존재하지 않는 상점입니다. shopId: 164',
    frames: ['apps/web/src/utils/ts/apiClient.ts:337:4'],
    at: observed,
  });
  assert.match(shop.title, /GET \/store\/164 존재하지 않는 상점입니다\. shopId: 164/);
  assert.match(shop.body, /```text\n존재하지 않는 상점입니다\. shopId: 164\n```/);
  assert.doesNotMatch(JSON.stringify(shop), /token=private|Error: shop/);

  t.mock.restoreAll();
  fixtures(t, {
    [cfEndpoint]: issue('HttpServerError · HTTP 500'),
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/articles/13532', statusCode: 500 },
          error: {
            message:
              'URL로 부터 데이터를 불러오던 중 문제가 발생했습니다. 200 OK from GET https://cdn.invalid/signed?token=private null',
          },
        },
      ],
    },
  });
  const article = await buildIssueDraft(env, cloudflare, observed);
  assert.equal(article.evidence.path, '/articles/13532');
  assert.equal(
    article.evidence.message,
    'URL로 부터 데이터를 불러오던 중 문제가 발생했습니다. 200 OK from GET [주소] null',
  );
  assert.match(article.body, /HTTP 500/);
  assert.doesNotMatch(JSON.stringify(article), /signed|token=private|cdn.invalid/);
});

test('only matching web detail GETs can be suppressed, and a real failure wins over a newer expected response', async (t) => {
  const message = '존재하지 않는 상점입니다. shopId: 133';
  const row = {
    timestamp: observed,
    worker: { scriptName: 'koin-web' },
    invocation: { method: 'GET', path: '/store/133', statusCode: 404 },
    error: { message },
  };
  const draft = async (result, title = message) => {
    t.mock.restoreAll();
    fixtures(t, {
      [cfEndpoint]: {
        success: true,
        result: { issue: { id: '01234567-89ab-cdef-0123-456789abcdef', service: 'koin-web', status: 'active', title } },
      },
      [`${cfEndpoint}/occurrences?per_page=20`]: { success: true, result },
    });
    return buildIssueDraft(env, cloudflare, observed);
  };
  for (const change of [{ path: '/store/13' }, { path: '/store/133/info' }, { method: 'POST' }, { statusCode: 500 }]) {
    const other = { ...row, timestamp: observed - 10, invocation: { ...row.invocation, ...change } };
    const mixed = await draft([row, other]);
    assert.notEqual(mixed.notFoundCandidate, true);
    assert.equal(mixed.evidence.at, other.timestamp);
  }
  assert.notEqual((await draft([])).notFoundCandidate, true);
  assert.notEqual((await draft([row], 'Unrelated error')).notFoundCandidate, true);
  const unknown = { ...row, error: { message: '라우팅 오류' } };
  assert.notEqual((await draft([unknown], '라우팅 오류')).notFoundCandidate, true);
  const article = '게시글이 존재하지 않습니다. articleId: 13532';
  const event = { ...row, invocation: { ...row.invocation, path: '/articles/13532' }, error: { message: article } };
  assert.equal((await draft([event], article)).notFoundCandidate, true);
  assert.notEqual((await draft([row, event], 'HttpServerError · HTTP 404')).notFoundCandidate, true);
  assert.notEqual((await draft([row], article)).notFoundCandidate, true);
});

test('Sentry falls back to metadata value and reviewed transaction or URL tag without a method', async (t) => {
  fixtures(t, {
    [sentryEndpoint]: {
      id: 123,
      project: { slug: sentry.project },
      status: 'unresolved',
      metadata: { type: 'Error', value: '게시글을 불러올 수 없습니다.' },
    },
    [`${sentryEndpoint}events/latest/`]: {
      platform: 'javascript',
      sdk: { name: 'sentry.javascript.react' },
      groupID: '123',
      transaction: '/articles/13532',
      entries: [{ type: 'request', data: { url: 'https://evil.invalid/store/164' } }],
    },
  });
  const transaction = await buildIssueDraft(env, sentry, observed);
  assert.equal(transaction.evidence.path, '/articles/13532');
  assert.equal(transaction.evidence.method, null);
  assert.equal(transaction.evidence.message, '게시글을 불러올 수 없습니다.');
  t.mock.restoreAll();
  fixtures(t, {
    [sentryEndpoint]: { id: 123, project: { slug: sentry.project }, status: 'unresolved' },
    [`${sentryEndpoint}events/latest/`]: {
      platform: 'javascript',
      sdk: { name: 'sentry.javascript.react' },
      groupID: '123',
      tags: [{ key: 'url', value: 'https://koreatech.in/room?token=private' }],
    },
  });
  const tag = await buildIssueDraft(env, sentry, observed);
  assert.equal(tag.evidence.path, '/room');
  assert.equal(tag.evidence.method, null);
  assert.doesNotMatch(JSON.stringify(tag), /token=private|https?:/);
});

test('verified dispatch frames supplement only an exact occurrence route; stale routes do not replace other samples', async (t) => {
  const stored = {
    version: 1,
    identity: cloudflare,
    details: {
      verifiedEvidence: {
        route: '/store/164',
        requestMethod: 'GET',
        data: {
          source: 'cloudflare',
          issueId: cloudflare.sourceId,
          workerName: cloudflare.project,
          sourceFrames: [{ path: 'apps/web/src/utils/ts/apiClient.ts', line: 337, column: 4 }],
        },
      },
    },
  };
  const binding = {
    idFromName: (key) => {
      assert.match(key, /^cloudflare\//);
      return key;
    },
    get: () => ({
      fetch: async (url) => {
        assert.equal(url, 'https://error-dispatch.internal/diagnostics');
        return Response.json(stored);
      },
    }),
  };
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'HttpServerError · HTTP 404',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/store/164', statusCode: 404 },
          error: { message: '존재하지 않는 상점입니다. shopId: 164' },
        },
      ],
    },
  });
  const draft = await buildIssueDraft({ ...env, ERROR_ISSUES: binding }, cloudflare, observed);
  assert.deepEqual(draft.evidence.frames, ['apps/web/src/utils/ts/apiClient.ts:337:4']);
  t.mock.restoreAll();
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'HttpServerError · HTTP 404',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: {
      success: true,
      result: [
        {
          timestamp: observed,
          worker: { scriptName: 'koin-web' },
          invocation: { method: 'GET', path: '/store/165', statusCode: 404 },
          error: { message: '존재하지 않는 상점입니다. shopId: 165' },
        },
      ],
    },
  });
  const changed = await buildIssueDraft({ ...env, ERROR_ISSUES: binding }, cloudflare, observed);
  assert.equal(changed.evidence.path, '/store/165');
  assert.deepEqual(changed.evidence.frames, []);
  t.mock.restoreAll();
  fixtures(t, {
    [cfEndpoint]: {
      success: true,
      result: {
        issue: {
          id: '01234567-89ab-cdef-0123-456789abcdef',
          service: 'koin-web',
          status: 'active',
          title: 'HttpServerError · HTTP 404',
        },
      },
    },
    [`${cfEndpoint}/occurrences?per_page=20`]: { success: true, result: [] },
  });
  const backup = await buildIssueDraft({ ...env, ERROR_ISSUES: binding }, cloudflare, observed);
  assert.deepEqual(backup.evidence, {
    path: '/store/164',
    method: 'GET',
    status: null,
    message: 'HttpServerError · HTTP 404',
    frames: ['apps/web/src/utils/ts/apiClient.ts:337:4'],
    at: null,
  });
});

test('private route segments are masked in the evidence and never expose payment identifiers', async (t) => {
  fixtures(t, {
    [sentryEndpoint]: {
      id: 123,
      project: { slug: sentry.project },
      status: 'unresolved',
      metadata: { value: '결제 결과를 불러올 수 없습니다. paymentId: sensitive-value' },
    },
    [`${sentryEndpoint}events/latest/`]: {
      platform: 'javascript',
      sdk: { name: 'sentry.javascript.react' },
      groupID: '123',
      entries: [
        {
          type: 'request',
          data: { method: 'GET', url: 'https://koreatech.in/order/result/sensitive-value?token=private' },
        },
      ],
    },
  });
  const draft = await buildIssueDraft(env, sentry, observed);
  assert.equal(draft.evidence.path, '/order/result/:paymentId');
  assert.equal(draft.evidence.method, 'GET');
  assert.equal(draft.evidence.message, '결제 결과를 불러올 수 없습니다. [식별자]');
  assert.doesNotMatch(JSON.stringify(draft), /sensitive-value|token=private/);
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
