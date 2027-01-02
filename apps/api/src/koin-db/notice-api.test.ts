import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import gateway from './gateway';
import { maintainNotices } from './notice-api';
import type { Bindings } from '@api/runtime';

function fixture(t: test.TestContext) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  const dir = join(import.meta.dirname, '../../drizzle');
  for (const name of readdirSync(dir)
    .sort()
    .filter((name) => /^00(?:0[6-9]|1[0-7])_.*\.sql$/.test(name)))
    sql.exec(readFileSync(join(dir, name), 'utf8'));
  const prepare = (query: string, args: SQLInputValue[] = []) => {
    const stmt = sql.prepare(query);
    const all = () => ({ success: true, results: stmt.all(...args) });
    return {
      bind: (...values: SQLInputValue[]) => prepare(query, values),
      all,
      run: all,
      first: (col?: string) => {
        const row = stmt.get(...args);
        return (col ? row?.[col] : row) ?? null;
      },
    };
  };
  const db = { prepare, batch: (statements: { all: () => unknown }[]) => statements.map((s) => s.all()) };
  const env = {
    ENVIRONMENT: 'production',
    KOIN_DB_BRIDGE_TOKEN: 'b'.repeat(64),
    KOIN_NOTICE_PROXY_IP: '192.0.2.1',
    DB: db,
    KOIN_NOTICE_READS: 'true',
  } as unknown as Bindings;
  sql.exec(`INSERT INTO notice_counts SELECT value,0 FROM json_each('[4,5,6,7,8,9,12,13]');
 UPDATE notice_sync SET owner='d1',ready=1;
 INSERT INTO notice_articles VALUES(1000000001,5,123,'긴급 셔틀버스','학교',2,7,'2027-01-01 12:00:00','2027-01-01 13:00:00',0,1,'본문',NULL,'[]',1)`);
  const get = (path: string, headers?: HeadersInit) => gateway.request(`https://example.test${path}`, { headers }, env);
  return { get, sql, env };
}

test('D1 owns school reads regardless of cookie and cache directives and never retries a failed read on Java', async (t) => {
  const { get, env, sql } = fixture(t);
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ origin: true }));
  for (const headers of [
    new Headers({ Cookie: 'a=b' }),
    new Headers({ Authorization: 'Bearer fake' }),
    new Headers({ 'Cache-Control': 'no-cache' }),
  ]) {
    const response = await get('/articles?boardId=4&limit=1&utm_source=test', headers);
    assert.equal(response.headers.get('X-Koin-Source'), 'd1');
    assert.equal((await response.json<{ articles: { id: number }[] }>()).articles[0]?.id, 1000000001);
  }
  assert.equal((await get('/bus/notice')).headers.get('X-Koin-Source'), 'd1');
  assert.equal((await get('/articles/1000000001/comments')).status, 200);
  assert.equal(
    (await gateway.request('https://example.test/internal/notice-batch/snapshot', { method: 'POST' }, env)).status,
    410,
  );
  sql.exec('UPDATE notice_articles SET is_deleted=1');
  assert.equal((await get('/v2/articles/1000000001')).status, 404);
  assert.equal((await get('/articles/1000000001/comments')).status, 404);
  assert.equal(sql.prepare('SELECT total FROM notice_counts WHERE board_id=4').get()?.total, 0);
  assert.throws(() => sql.exec("UPDATE notice_sync SET owner='mysql'"), /D1 owns/);
  sql.exec('DROP TABLE notice_counts');
  assert.equal((await get('/articles?boardId=5')).status, 503);
  assert.equal(upstream.mock.callCount(), 0);
  assert.equal((await get('/articles?boardId=14')).headers.get('X-Koin-Backend'), 'aws');
  assert.equal(upstream.mock.callCount(), 1);
});

test('translation reads return the same stored source without consuming a visit or falling through to Java', async (t) => {
  const { get, sql } = fixture(t);
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ origin: true }));
  const headers = { 'CF-Connecting-IP': '192.0.2.1', 'X-Koin-Notice-Visitor': '192.0.2.2' };
  const source = (id: number) => get(`/v2/articles/${id}?view=translation-source`, headers);
  sql.exec(
    `INSERT INTO notice_archive_summaries VALUES (1000000001,'[{"icon":"\\ud83d\\udccc","text":"저장한 요약"}]')`,
  );
  const before = sql.prepare('SELECT total_changes() n').get()?.n;
  const response = await source(1000000001);
  assert.equal(response.status, 200);
  const data = await response.json<{ content: string; ai_summary: { status: string } }>();
  assert.equal(data.content, '본문');
  assert.equal(data.ai_summary.status, 'SUCCESS');
  assert.equal('attachments' in data, false);
  assert.equal((await source(42)).status, 404);
  assert.equal(sql.prepare('SELECT total_changes() n').get()?.n, before);
  const detail = await (await get('/v2/articles/1000000001', headers)).json<{ ai_summary: unknown; hit: number }>();
  assert.deepEqual(data.ai_summary, detail.ai_summary);
  assert.equal(detail.hit, 10);
  sql.exec('UPDATE notice_articles SET id=42');
  assert.equal((await source(42)).status, 200);
  sql.exec('UPDATE notice_articles SET is_deleted=1');
  assert.equal((await source(42)).status, 404);
  assert.equal(upstream.mock.callCount(), 0);
});

test('notice IP is delegated only by the production nginx, shared by v1/v2', async (t) => {
  const { get } = fixture(t);
  const view = async (proxy: string, visitor: string, v = '') => {
    const res = await get(`${v}/articles/1000000001`, { 'CF-Connecting-IP': proxy, 'X-Koin-Notice-Visitor': visitor });
    return (await res.json<{ hit: number }>()).hit;
  };
  assert.equal(await view('192.0.2.1', '192.0.2.2'), 10);
  assert.equal(await view('192.0.2.1', '192.0.2.2', '/v2'), 10);
  assert.equal(await view('192.0.2.1', '192.0.2.3'), 11);
  assert.equal(await view('192.0.2.2', '192.0.2.4'), 11);
});

test('operator removal and public community refresh leave school rows untouched', async (t) => {
  const { env, sql } = fixture(t);
  let active = true;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const board = Number(new URL(request.url).searchParams.get('boardId'));
    assert.ok([1, 2, 3, 9, 10].includes(board));
    const articles =
      board === 9 && !active
        ? []
        : [
            {
              board_id: board,
              id: board,
              title: 'title',
              author: null,
              hit: 1,
              registered_at: '2027-01-01',
              updated_at: '2027-01-01 09:00:00',
            },
          ];
    return Response.json({ articles, total_count: articles.length, current_page: 1 });
  });
  await maintainNotices(env, 60000);
  assert.equal(sql.prepare('SELECT count(*) n FROM notice_community').get()?.n, 4);
  assert.equal(sql.prepare('SELECT total FROM notice_counts WHERE board_id=4').get()?.total, 2);
  active = false;
  await maintainNotices(env, 120000);
  assert.equal(sql.prepare('SELECT total FROM notice_counts WHERE board_id=4').get()?.total, 1);
  assert.equal(sql.prepare('SELECT id FROM notice_articles WHERE is_deleted=0').get()?.id, 1000000001);
});
