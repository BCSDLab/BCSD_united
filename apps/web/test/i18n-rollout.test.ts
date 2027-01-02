import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const source = (path: string) => JSON.stringify(new URL(`../src/${path}`, import.meta.url).href);

for (const flag of [undefined, 'false', 'true', 'TRUE', '1', ' true ', '']) {
  test(`다국어 플래그 ${JSON.stringify(flag) ?? '미설정'}의 요청·스냅샷·사전 동작`, () => {
    const env = { ...process.env };
    if (flag === undefined) delete env.NEXT_PUBLIC_I18N_ENABLED;
    else env.NEXT_PUBLIC_I18N_ENABLED = flag;
    const enabled = flag === 'true';
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        'tsx',
        '--input-type=module',
        '--eval',
        `
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const enabled = ${enabled};
const effective = enabled ? 'en-US' : 'ko-KR';
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') {
      return {
        url: 'data:text/javascript,export const env = {KOIN_ENVIRONMENT:"preview",KOIN_API_ORIGIN:"https://api.stage.koreatech.in"}; export const waitUntil = () => {};',
        shortCircuit: true,
      };
    }
    return nextResolve(specifier, context);
  },
});
const requested = [];
const dictionary = { 'found_status.FOUND': 'Found' };
globalThis.fetch = async (input) => {
  const url = new URL(typeof input === 'string' ? input : input.url);
  requested.push(url);
  return new Response(JSON.stringify(url.pathname.endsWith('/messages') ? dictionary : {}), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
};

try {
  // Worker 모듈 대체를 먼저 설치해야 하므로 대상 모듈은 정적 import할 수 없다.
  const { getEffectiveLanguage, parseLanguage, readStoredLanguage } = await import(${source('utils/language/language.ts')});
  assert.equal(getEffectiveLanguage(' EN-us '), effective);
  assert.equal(getEffectiveLanguage('ja-JP'), 'ko-KR');
  for (const value of [undefined, null, '', 'fr-FR']) {
    assert.equal(getEffectiveLanguage(value), 'ko-KR');
  }
  assert.equal(parseLanguage(' JA-jp '), null);

  const { LANGUAGE_COOKIE_KEY } = await import(${source('static/url.ts')});
  const { getRequestLanguage } = await import(${source('utils/language/requestLanguage.ts')});
  const { runWithServerRequestHeaders } = await import(${source('utils/ssr/cookieForwarding.ts')});
  const { default: APIClient } = await import(${source('utils/ts/apiClient.ts')});
  const headers = {
    cookie: LANGUAGE_COOKIE_KEY + '=en-US; unrelated=preserved',
    origin: 'https://example.test',
  };
  await runWithServerRequestHeaders(headers, async () => {
    assert.equal(getRequestLanguage(), effective);
    await APIClient.request({ method: 'GET', path: '/shops/categories' });
    await APIClient.request({ method: 'GET', path: '/shops/12/menus' });
  });
  assert.equal(requested[0].searchParams.get('language'), enabled ? 'en-US' : null);
  assert.equal(requested[1].searchParams.has('language'), false);
  assert.equal(getRequestLanguage(), 'ko-KR');

  const { getServerRequestContext } = await import(${source('utils/ssr/requestContext.ts')});
  const request = new Request('https://example.test/store', { headers: { cookie: headers.cookie } });
  const serverRequest = await getServerRequestContext(request);
  assert.equal(serverRequest.language, effective);
  assert.equal(request.headers.get('cookie'), headers.cookie);

  const { getServerMessages } = await import(${source('utils/language/serverMessages.ts')});
  const beforeMessages = requested.length;
  assert.deepEqual(await getServerMessages('en-US'), enabled ? dictionary : null);
  assert.deepEqual(await getServerMessages('en-US'), enabled ? dictionary : null);
  assert.equal(requested.length - beforeMessages, enabled ? 1 : 0);
  if (enabled) {
    assert.equal(requested.at(-1).pathname, '/languages/en-US/messages');
  }

  const { isDisabledLanguageSettingPath } = await import(${source('static/routeAccess.ts')});
  const { default: ROUTES } = await import(${source('static/routes.ts')});
  assert.equal(isDisabledLanguageSettingPath(ROUTES.SettingLanguage()), !enabled);
  assert.equal(isDisabledLanguageSettingPath(ROUTES.SettingLanguage() + '/'), !enabled);
  assert.equal(isDisabledLanguageSettingPath(ROUTES.Setting()), false);
  assert.equal(isDisabledLanguageSettingPath(ROUTES.SettingLanguage() + '-other'), false);

  globalThis.window = { location: { origin: 'https://example.test', protocol: 'https:' } };
  let cookie = headers.cookie;
  const writes = [];
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      get cookie() { return cookie; },
      set cookie(value) { writes.push(value); cookie = value; },
    },
  });
  assert.equal(readStoredLanguage(), 'en-US');
  assert.equal(getRequestLanguage(), effective);
  const { getClientRootSnapshot } = await import(${source('utils/ssr/pageLoader.ts')});
  const input = {
    ...serverRequest,
    language: 'ja-JP',
    mayBeSharedCached: false,
  };
  const client = await getClientRootSnapshot(input);
  assert.equal(client.serverRequest.language, effective);
  assert.equal(readStoredLanguage(), 'en-US');
  assert.equal(cookie, headers.cookie);
  assert.deepEqual(writes, []);

  cookie = '';
  assert.equal(getRequestLanguage(), 'ko-KR');
  const withoutCookie = await getClientRootSnapshot(input);
  assert.equal(withoutCookie.serverRequest.language, 'ko-KR');

  for (const code of ['zh-Hans', 'mn-MN', 'uz-Latn', 'my-MM', 'ja-JP']) {
    cookie = LANGUAGE_COOKIE_KEY + '=' + code;
    assert.equal(readStoredLanguage(), 'ko-KR');
    assert.equal(getRequestLanguage(), 'ko-KR');
    const migrated = await getClientRootSnapshot({ ...input, language: 'en-US' });
    assert.equal(migrated.serverRequest.language, 'ko-KR');
    const legacyRequest = new Request('https://example.test/store', { headers: { cookie } });
    assert.equal((await getServerRequestContext(legacyRequest)).language, 'ko-KR');
  }
  const { queryClient } = await import(${source('utils/ts/queryClient.ts')});
  queryClient.clear();
} finally {
  hooks.deregister();
}
`,
      ],
      {
        cwd: fileURLToPath(new URL('..', import.meta.url)),
        env,
        encoding: 'utf8',
        timeout: 15_000,
      },
    );
    assert.equal(result.status, 0, result.error?.message ?? `${result.stdout}\n${result.stderr}`);
  });
}
