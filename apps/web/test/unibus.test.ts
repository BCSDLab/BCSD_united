import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test, { type TestContext } from 'node:test';

import { handleUnibus } from '../src/utils/ssr/unibus';

const UPSTREAM = 'https://koreatech.unibus.kr/api/v1/index.php';
const SECRET = 'test-only-unibus-session-secret-with-32-characters';
const CSRF = 'csrf-token-1';

interface UpstreamCall {
  action: string;
  method: string;
  cookie: string | null;
  body: unknown;
}

/** D1 대신 쓰는 SQLite. 웹이 쓰는 prepare → bind → first/run만 흉내 낸다. */
function d1(sqlite: DatabaseSync): D1Database {
  const prepared = (query: string, values: SQLInputValue[] = []) => ({
    bind: (...parameters: SQLInputValue[]) => prepared(query, parameters),
    first: async () => sqlite.prepare(query).get(...values) ?? null,
    run: async () => {
      const statement = sqlite.prepare(query);
      if (statement.columns().length > 0) statement.all(...values);
      else statement.run(...values);

      return { success: true, meta: {} };
    },
  });

  return { prepare: prepared } as unknown as D1Database;
}

function fixture(t: TestContext, respond: (call: UpstreamCall) => Response | Promise<Response>) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../api/drizzle/0005_unibus_session.sql'), 'utf8'));
  const calls: UpstreamCall[] = [];
  const agents: (string | null)[] = [];
  const forwardedFor: (string | null)[] = [];
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    assert.equal(`${url.origin}${url.pathname}`, UPSTREAM);
    const call = {
      action: `${url.searchParams.get('ctrl')}/${url.searchParams.get('action')}`,
      method: init.method ?? 'GET',
      cookie: new Headers(init.headers).get('Cookie'),
      body: typeof init.body === 'string' ? JSON.parse(init.body) : null,
    };
    calls.push(call);
    agents.push(new Headers(init.headers).get('User-Agent'));
    forwardedFor.push(new Headers(init.headers).get('X-Forwarded-For'));

    return respond(call);
  });
  // KOIN API가 보는 로그인 사용자. null이면 로그인하지 않은 상태다.
  let userId: number | null = 7;
  const koinCalls: string[] = [];
  const background: Promise<unknown>[] = [];
  const deps = {
    db: d1(sqlite),
    secret: SECRET,
    koinApi: async (path: string) => {
      koinCalls.push(path);
      if (path === '/v3/users/me') {
        return userId === null
          ? Response.json({ code: 'UNAUTHORIZED_USER', message: '인증이 필요합니다.' }, { status: 401 })
          : Response.json({ id: userId, login_id: 'koin' });
      }
      assert.equal(path, '/v2/web/auth/session');

      return Response.json({ authenticated: userId !== null, csrf_token: userId === null ? null : CSRF });
    },
    later: (work: Promise<unknown>) => void background.push(work),
    clientIp: '211.36.142.10' as string | null,
  };
  const request = (resource: 'session' | 'qrcode', method: string, body?: unknown, csrf: string | null = CSRF) =>
    handleUnibus(
      new Request(`https://koreatech.in/api/unibus/${resource}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
      resource,
      deps,
    );

  return {
    calls,
    agents,
    forwardedFor,
    koinCalls,
    sqlite,
    deps,
    as: (next: number | null) => (userId = next),
    link: (body: unknown, csrf?: string | null) => request('session', 'PUT', body, csrf),
    qr: () => request('qrcode', 'GET'),
    unlink: (csrf?: string | null) => request('session', 'DELETE', undefined, csrf),
    settle: () => Promise.all(background),
    rows: () => sqlite.prepare('SELECT user_id, session, expires_at FROM unibus_session ORDER BY user_id').all(),
  };
}

const NOW = Date.now();
const loggedIn = (
  value: string,
  attributes = `; expires=${new Date(NOW + 3_600_000).toUTCString()}; path=/; HttpOnly`,
) => new Response('{}', { headers: { 'Set-Cookie': `UNIBUS-KOREATECH-MOBILE=${value}${attributes}` } });
const qr = (headers: HeadersInit = {}) =>
  Response.json(
    {
      content: 'AbCdEf0123456789AbCdEf01',
      expire: 1797312665,
      expireDate: '2026-12-15 14:11:05',
      generate: 1797310865,
    },
    { headers },
  );
const body = async (response: Response) => (await response.json()) as { code: string; message: string };

test('연결하면 세션만 암호화해 저장하고, QR은 유니버스 화면과 같은 값을 돌려준다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : qr()));
  const linked = await f.link({ id: ' student ', password: 'pw 1' });
  assert.equal(linked.status, 204);
  const [row] = f.rows();
  assert.equal(row?.user_id, 7);
  assert.doesNotMatch(
    JSON.stringify(f.rows()),
    /session\.value-1|student|pw 1/,
    '평문 세션과 자격 증명은 저장하지 않는다',
  );
  assert.ok(Math.abs(Number(row?.expires_at) - (Date.now() + 3_600_000)) < 60_000);

  const response = await f.qr();
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.deepEqual(await response.json(), {
    value: '{"content":"AbCdEf0123456789AbCdEf01","expire":1797312665}',
    expires_at: 1797312665,
  });
  assert.deepEqual(f.calls, [
    { action: 'Auth/login', method: 'POST', cookie: null, body: { id: 'student', pass: 'pw 1' } },
    { action: 'QrCode/qrcode', method: 'GET', cookie: 'UNIBUS-KOREATECH-MOBILE=session.value-1', body: null },
  ]);
  // 유니버스는 User-Agent가 없는 요청을 403으로 막는다.
  assert.ok(f.agents.every((agent) => agent?.includes('KOIN')));
  assert.deepEqual(f.forwardedFor, ['211.36.142.10', '211.36.142.10']);
});

test('사용자 IP가 IPv6이거나 없으면 유니버스에 IPv4 자리 표시 주소를 넘긴다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : qr()));
  f.deps.clientIp = '2001:db8::1';
  await f.link({ id: 'student', password: 'pw' });
  f.deps.clientIp = null;
  await f.qr();
  assert.deepEqual(f.forwardedFor, ['0.0.0.0', '0.0.0.0']);
});

test('KOIN 로그인이 없으면 KOIN API의 401을 그대로 돌려주고 유니버스를 부르지 않는다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  f.as(null);
  for (const response of [await f.link({ id: 'student', password: 'pw' }), await f.qr(), await f.unlink()]) {
    assert.equal(response.status, 401);
    assert.equal((await body(response)).code, 'UNAUTHORIZED_USER');
  }
});

test('상태를 바꾸는 요청은 세션의 CSRF 토큰이 맞아야 한다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  for (const csrf of [null, 'other']) {
    const linked = await f.link({ id: 'student', password: 'pw' }, csrf);
    assert.equal(linked.status, 403);
    assert.equal((await body(linked)).code, 'INVALID_CSRF_TOKEN');
    assert.equal((await f.unlink(csrf)).status, 403);
  }
  assert.deepEqual(f.rows(), []);
});

test('연결은 사용자별이다: 다른 사용자는 남의 세션으로 QR을 받지 못하고, 옮겨 붙인 값도 풀리지 않는다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : qr()));
  await f.link({ id: 'student', password: 'pw' });
  f.as(8);
  const other = await f.qr();
  assert.equal(other.status, 404);
  assert.equal((await body(other)).code, 'UNIBUS_NOT_LINKED');
  f.sqlite.exec('INSERT INTO unibus_session SELECT 8, session, expires_at, updated_at FROM unibus_session');
  assert.equal((await f.qr()).status, 404);
  assert.equal(f.calls.filter((call) => call.action === 'QrCode/qrcode').length, 0);
});

test('틀린 계정은 유니버스 안내 문구와 함께 400이고 저장하지 않는다', async (t) => {
  const f = fixture(t, () => Response.json({ msg: '아이디 또는 비밀번호를 확인해주세요.' }, { status: 400 }));
  const response = await f.link({ id: 'student', password: 'wrong' });
  assert.equal(response.status, 400);
  assert.deepEqual(await body(response), {
    code: 'UNIBUS_LOGIN_FAILED',
    message: '아이디 또는 비밀번호를 확인해주세요.',
  });
  assert.deepEqual(f.rows(), []);
});

test('값이 빠진 연결 요청은 유니버스에 보내지 않는다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  for (const value of [
    { id: 'student' },
    { id: '  ', password: 'pw' },
    { id: 'a'.repeat(101), password: 'pw' },
    null,
  ]) {
    assert.equal((await f.link(value)).status, 400);
  }
  assert.deepEqual(f.rows(), []);
});

test('유니버스가 세션을 주지 않거나 응답하지 않으면 502이고 원인을 싣지 않는다', async (t) => {
  for (const respond of [
    () => new Response('{}'),
    () => new Response('oops', { status: 500 }),
    () => {
      throw new Error('socket hang up: secret-detail');
    },
  ]) {
    const f = fixture(t, respond);
    const response = await f.link({ id: 'student', password: 'pw' });
    assert.equal(response.status, 502);
    assert.doesNotMatch(await response.text(), /secret-detail|student/);
    assert.deepEqual(f.rows(), []);
    t.mock.restoreAll();
  }
});

test('암호화 키가 없거나 짧으면 유니버스에 로그인하지 않고 503이다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  f.deps.secret = 'short';
  const response = await f.link({ id: 'student', password: 'pw' });
  assert.equal(response.status, 503);
  assert.equal((await body(response)).code, 'UNIBUS_CONFIGURATION_ERROR');
});

test('세션 만료가 없거나 120일보다 길면 120일로 자른다', async (t) => {
  for (const attributes of ['', `; Max-Age=${400 * 86_400}`]) {
    const f = fixture(t, () => loggedIn('abc', attributes));
    await f.link({ id: 'student', password: 'pw' });
    const lifetime = Number(f.rows()[0]?.expires_at) - Date.now();
    assert.ok(Math.abs(lifetime - 120 * 86_400_000) < 60_000, String(lifetime));
    t.mock.restoreAll();
  }
});

test('Max-Age가 Expires보다 우선하고, Max-Age가 0 이하면 세션을 받지 않는다', async (t) => {
  const past = new Date(NOW - 86_400_000).toUTCString();
  const valid = fixture(t, () => loggedIn('abc', `; Expires=${past}; Max-Age=3600`));
  assert.equal((await valid.link({ id: 'student', password: 'pw' })).status, 204);
  const lifetime = Number(valid.rows()[0]?.expires_at) - Date.now();
  assert.ok(Math.abs(lifetime - 3_600_000) < 60_000, String(lifetime));
  t.mock.restoreAll();
  const future = new Date(NOW + 86_400_000).toUTCString();
  const ended = fixture(t, () => loggedIn('abc', `; Expires=${future}; Max-Age=0`));
  assert.equal((await ended.link({ id: 'student', password: 'pw' })).status, 502);
  assert.deepEqual(ended.rows(), []);
});

test('만료된 연결은 유니버스를 부르지 않고 없는 것으로 본다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : assert.fail('expired')));
  await f.link({ id: 'student', password: 'pw' });
  f.sqlite.exec('UPDATE unibus_session SET expires_at = 1');
  assert.equal((await f.qr()).status, 404);
});

test('유니버스가 세션을 거부하면 연결을 지우고, 형식이 다른 QR 응답은 값을 지어내지 않는다', async (t) => {
  let answer: () => Response = () => new Response('{"content":1,"expire":"2"}');
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : answer()));
  await f.link({ id: 'student', password: 'pw' });
  assert.equal((await f.qr()).status, 502);
  assert.equal(f.rows().length, 1, '일시 오류로는 연결을 지우지 않는다');
  answer = () => new Response(null, { status: 401 });
  const rejected = await f.qr();
  assert.equal(rejected.status, 404);
  assert.equal((await body(rejected)).code, 'UNIBUS_NOT_LINKED');
  assert.deepEqual(f.rows(), []);
});

test('유니버스가 세션을 갱신하면 새 값으로 다음 요청을 보낸다', async (t) => {
  let renewed = false;
  const f = fixture(t, (call) => {
    if (call.action === 'Auth/login') return loggedIn('first');
    if (renewed) return qr();
    renewed = true;

    return qr({ 'Set-Cookie': 'UNIBUS-KOREATECH-MOBILE=second; Max-Age=3600' });
  });
  await f.link({ id: 'student', password: 'pw' });
  await f.qr();
  await f.qr();
  assert.deepEqual(
    f.calls.slice(1).map(({ cookie }) => cookie),
    ['UNIBUS-KOREATECH-MOBILE=first', 'UNIBUS-KOREATECH-MOBILE=second'],
  );
});

test('QR 조회 중에 끊거나 다시 연결한 경우, 늦게 온 응답은 지금 연결을 되살리지도 지우지도 덮어쓰지도 않는다', async (t) => {
  let during: () => void = () => {};
  let answer: () => Response = qr;
  const f = fixture(t, (call) => {
    if (call.action === 'Auth/login') return loggedIn('first');
    during();

    return answer();
  });
  const renewed = () => qr({ 'Set-Cookie': 'UNIBUS-KOREATECH-MOBILE=renewed; Max-Age=3600' });

  await f.link({ id: 'student', password: 'pw' });
  during = () => f.sqlite.exec('DELETE FROM unibus_session');
  answer = renewed;
  assert.equal((await f.qr()).status, 200);
  assert.deepEqual(f.rows(), []);

  for (const late of [renewed, () => new Response(null, { status: 401 })]) {
    during = () => {};
    await f.link({ id: 'student', password: 'pw' });
    during = () => f.sqlite.exec("UPDATE unibus_session SET session = 'relinked'");
    answer = late;
    await f.qr();
    assert.deepEqual(
      f.rows().map(({ session }) => session),
      ['relinked'],
    );
  }
});

test('연결 해제는 유니버스 로그아웃을 기다리지 않고, 로그아웃이 실패해도 저장한 세션을 지운다', async (t) => {
  for (const logout of [
    () => new Response('{}'),
    () => {
      throw new Error('down');
    },
  ]) {
    let duringLogout: unknown[] | undefined;
    let release = () => {};
    const hung = new Promise<void>((resolve) => (release = resolve));
    const f = fixture(t, (call) => {
      if (call.action === 'Auth/login') return loggedIn('session.value-1');
      duringLogout = f.rows();

      return hung.then(logout);
    });
    await f.link({ id: 'student', password: 'pw' });
    const response = await f.unlink();
    assert.equal(response.status, 204, '유니버스 응답 전에 연결 해제가 끝나야 한다');
    assert.deepEqual(duringLogout, [], '로그아웃을 보낼 때 이미 연결이 없어야 한다');
    assert.deepEqual(f.rows(), []);
    release();
    await f.settle();
    assert.deepEqual(f.calls.at(-1), {
      action: 'Auth/logout',
      method: 'GET',
      cookie: 'UNIBUS-KOREATECH-MOBILE=session.value-1',
      body: null,
    });
    t.mock.restoreAll();
  }
});

test('지원하지 않는 메서드는 KOIN API도 부르지 않고 405다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  const response = await handleUnibus(
    new Request('https://koreatech.in/api/unibus/qrcode', { method: 'POST' }),
    'qrcode',
    f.deps,
  );
  assert.equal(response.status, 405);
  assert.deepEqual(f.koinCalls, []);
});
