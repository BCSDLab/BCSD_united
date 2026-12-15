import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test, { type TestContext } from 'node:test';
import { Hono } from 'hono';
import { createDatabase } from '@api/db/client';
import { ApiError, errorResponse } from '@api/errors';
import type { ApiEnv, Bindings, Principal } from '@api/runtime';
import { registerUnibus } from './unibus';

const UPSTREAM = 'https://koreatech.unibus.kr/api/v1/index.php';
const env = { JWT_SECRET: 'test-only-signing-secret-with-32-characters' } as Bindings;

interface UpstreamCall {
  action: string;
  method: string;
  cookie: string | null;
  body: unknown;
}

function fixture(t: TestContext, respond: (call: UpstreamCall) => Response | Promise<Response>) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(
    'PRAGMA foreign_keys = ON; CREATE TABLE users (id INTEGER PRIMARY KEY); INSERT INTO users VALUES (7),(8);',
  );
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../../drizzle/0005_unibus_session.sql'), 'utf8'));
  const prepared = (query: string, values: SQLInputValue[] = []) => {
    const execute = () => {
      const statement = sqlite.prepare(query);
      const reads = statement.columns().length > 0;
      const results = reads ? statement.all(...values) : [];
      const changes = reads ? 0 : Number(statement.run(...values).changes);
      return { success: true, results, meta: { changes, last_row_id: 0, duration: 0 } };
    };
    return {
      bind: (...parameters: SQLInputValue[]) => prepared(query, parameters),
      all: async () => execute(),
      run: async () => execute(),
      raw: async () => execute().results.map((row) => Object.values(row)),
    };
  };
  const db = createDatabase({ prepare: prepared } as unknown as D1Database);
  const calls: UpstreamCall[] = [];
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
    return respond(call);
  });
  let principal: Principal | null = { id: 7, userType: 'STUDENT' };
  const app = new Hono<ApiEnv>();
  app.onError((error) => (error instanceof ApiError ? errorResponse(error) : Response.json({}, { status: 500 })));
  app.use('*', async (c, next) => {
    c.set('db', db);
    c.set('principal', principal);
    await next();
  });
  registerUnibus(app);
  const background: Promise<unknown>[] = [];
  const executionContext = {
    waitUntil: (work: Promise<unknown>) => void background.push(work),
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;
  const request = (path: string, init: RequestInit = {}) => app.request(path, init, env, executionContext);
  return {
    calls,
    /** 응답 뒤로 미룬 작업이 끝나기를 기다린다. */
    settle: () => Promise.all(background),
    sqlite,
    request,
    as: (next: Principal | null) => (principal = next),
    link: (body: unknown) =>
      request('/unibus/session', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }),
    rows: () => sqlite.prepare('SELECT user_id, session, expires_at FROM native_unibus_session ORDER BY user_id').all(),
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
interface ErrorBody {
  code: string;
  message: string;
}
const failure = async (response: Response): Promise<ErrorBody> => {
  const { code, message } = (await response.json()) as ErrorBody;
  return { code, message };
};
const code = async (response: Response) => (await failure(response)).code;

test('연결하면 세션만 암호화해 저장하고, QR은 유니버스 화면과 같은 값을 돌려준다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : qr()));
  const linked = await f.link({ id: ' student ', password: 'pw 1' });
  assert.equal(linked.status, 204);
  assert.equal(await linked.text(), '');
  const [row] = f.rows();
  assert.equal(row?.user_id, 7);
  assert.doesNotMatch(
    JSON.stringify(f.rows()),
    /session\.value-1|student|pw 1/,
    '평문 세션과 자격 증명은 저장하지 않는다',
  );
  assert.ok(Math.abs(Number(row?.expires_at) - (Date.now() + 3_600_000)) < 60_000);

  const response = await f.request('/unibus/qrcode');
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
});

test('KOIN 로그인 없이는 어떤 경로도 유니버스를 부르지 않는다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  f.as(null);
  assert.equal((await f.link({ id: 'student', password: 'pw' })).status, 401);
  assert.equal((await f.request('/unibus/qrcode')).status, 401);
  assert.equal((await f.request('/unibus/session', { method: 'DELETE' })).status, 401);
});

test('연결은 사용자별이다: 다른 사용자는 남의 세션으로 QR을 받지 못하고, 옮겨 붙인 값도 풀리지 않는다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : qr()));
  await f.link({ id: 'student', password: 'pw' });
  f.as({ id: 8, userType: 'STUDENT' });
  const other = await f.request('/unibus/qrcode');
  assert.equal(other.status, 404);
  assert.equal(await code(other), 'UNIBUS_NOT_LINKED');
  f.sqlite.exec(
    'INSERT INTO native_unibus_session SELECT 8, session, expires_at, updated_at FROM native_unibus_session',
  );
  assert.equal((await f.request('/unibus/qrcode')).status, 404);
  assert.equal(f.calls.filter((call) => call.action === 'QrCode/qrcode').length, 0);
});

test('틀린 계정은 유니버스 안내 문구와 함께 400이고 저장하지 않는다', async (t) => {
  const f = fixture(t, () => Response.json({ msg: '아이디 또는 비밀번호를 확인해주세요.' }, { status: 400 }));
  const response = await f.link({ id: 'student', password: 'wrong' });
  assert.equal(response.status, 400);
  assert.deepEqual(await failure(response), {
    code: 'UNIBUS_LOGIN_FAILED',
    message: '아이디 또는 비밀번호를 확인해주세요.',
  });
  assert.deepEqual(f.rows(), []);
});

test('값이 빠진 연결 요청은 유니버스에 보내지 않는다', async (t) => {
  const f = fixture(t, () => assert.fail('upstream must not be called'));
  for (const body of [{ id: 'student' }, { id: '  ', password: 'pw' }, { id: 'a'.repeat(101), password: 'pw' }, null]) {
    assert.equal((await f.link(body)).ok, false);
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

test('세션 만료가 없거나 120일보다 길면 120일로 자른다', async (t) => {
  for (const attributes of ['', `; Max-Age=${400 * 86_400}`]) {
    const f = fixture(t, () => loggedIn('abc', attributes));
    await f.link({ id: 'student', password: 'pw' });
    const lifetime = Number(f.rows()[0]?.expires_at) - Date.now();
    assert.ok(Math.abs(lifetime - 120 * 86_400_000) < 60_000, String(lifetime));
    t.mock.restoreAll();
  }
});

test('유니버스가 세션을 거부하면 연결을 지우고, 형식이 다른 QR 응답은 값을 지어내지 않는다', async (t) => {
  let answer: () => Response = () => new Response('{"content":1,"expire":"2"}');
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : answer()));
  await f.link({ id: 'student', password: 'pw' });
  assert.equal((await f.request('/unibus/qrcode')).status, 502);
  assert.equal(f.rows().length, 1, '일시 오류로는 연결을 지우지 않는다');
  answer = () => new Response(null, { status: 401 });
  const rejected = await f.request('/unibus/qrcode');
  assert.equal(rejected.status, 404);
  assert.equal(await code(rejected), 'UNIBUS_NOT_LINKED');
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
  await f.request('/unibus/qrcode');
  await f.request('/unibus/qrcode');
  assert.deepEqual(
    f.calls.slice(1).map(({ cookie }) => cookie),
    ['UNIBUS-KOREATECH-MOBILE=first', 'UNIBUS-KOREATECH-MOBILE=second'],
  );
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

test('QR 조회 중에 끊거나 다시 연결한 경우, 늦게 온 응답은 지금 연결을 되살리지도 지우지도 덮어쓰지도 않는다', async (t) => {
  let during: () => void = () => {};
  let answer: () => Response = qr;
  const f = fixture(t, (call) => {
    if (call.action === 'Auth/login') return loggedIn('first');
    during();
    return answer();
  });
  const renewed = () => qr({ 'Set-Cookie': 'UNIBUS-KOREATECH-MOBILE=renewed; Max-Age=3600' });

  // 조회 중에 연결을 끊었다: 갱신된 세션이 와도 연결은 없는 채로 남는다.
  await f.link({ id: 'student', password: 'pw' });
  during = () => f.sqlite.exec('DELETE FROM native_unibus_session');
  answer = renewed;
  assert.equal((await f.request('/unibus/qrcode')).status, 200);
  assert.deepEqual(f.rows(), []);

  // 조회 중에 다른 계정으로 다시 연결했다: 이전 세션의 갱신·거부 응답은 새 연결을 건드리지 않는다.
  for (const late of [renewed, () => new Response(null, { status: 401 })]) {
    during = () => {};
    await f.link({ id: 'student', password: 'pw' });
    during = () => f.sqlite.exec("UPDATE native_unibus_session SET session = 'relinked'");
    answer = late;
    await f.request('/unibus/qrcode');
    assert.deepEqual(
      f.rows().map(({ session }) => session),
      ['relinked'],
    );
  }
});

test('만료된 연결은 유니버스를 부르지 않고 없는 것으로 본다', async (t) => {
  const f = fixture(t, (call) => (call.action === 'Auth/login' ? loggedIn('session.value-1') : assert.fail('expired')));
  await f.link({ id: 'student', password: 'pw' });
  f.sqlite.exec('UPDATE native_unibus_session SET expires_at = 1');
  assert.equal((await f.request('/unibus/qrcode')).status, 404);
});

test('연결 해제는 유니버스 로그아웃을 기다리지 않고, 로그아웃이 실패해도 저장한 세션을 지운다', async (t) => {
  for (const logout of [
    () => new Response('{}'),
    () => {
      throw new Error('down');
    },
  ]) {
    let duringLogout: unknown[] | undefined;
    // 유니버스가 응답하지 않는 상황: 풀어 주기 전에는 로그아웃이 끝나지 않는다.
    let release = () => {};
    const hung = new Promise<void>((resolve) => (release = resolve));
    const f = fixture(t, (call) => {
      if (call.action === 'Auth/login') return loggedIn('session.value-1');
      duringLogout = f.rows();
      return hung.then(logout);
    });
    await f.link({ id: 'student', password: 'pw' });
    const response = await f.request('/unibus/session', { method: 'DELETE' });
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
