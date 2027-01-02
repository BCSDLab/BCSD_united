import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import type { Bindings } from '@api/runtime';
import { readNoticeFeed, refreshNoticeHot } from './notice-feed';

const now = Date.parse('2027-01-01T00:00:00Z');

class Statement {
  constructor(
    readonly sqlite: DatabaseSync,
    readonly sql: string,
    readonly values: SQLInputValue[] = [],
  ) {}
  bind(...values: SQLInputValue[]) {
    return new Statement(this.sqlite, this.sql, values);
  }
  execute() {
    return { success: true, results: this.sqlite.prepare(this.sql).all(...this.values) };
  }
}

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  for (const name of ['0013_notice_articles.sql', '0016_notice_hot.sql'])
    sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle', name), 'utf8'));
  sqlite.exec(`CREATE TABLE notice_community (
    id INTEGER PRIMARY KEY, board_id INTEGER, title TEXT, author TEXT, hit INTEGER,
    registered_at TEXT, updated_at TEXT
  ) STRICT`);
  const add = sqlite.prepare(`INSERT INTO notice_articles
    (id,board_id,post,title,author,hit,portal_hit,registered_at,updated_at,is_deleted,is_notice,content,url,attachments,revision)
    VALUES (?,?,?,?,?,?,?,?,?,0,?,?,NULL,'[]',1)`);
  add.run(101, 5, 11, '캠퍼스 정보', 'School', 3, 7, '2026-12-30 11:00:00', '2026-12-31 01:00:00', 1, null);
  add.run(102, 6, 12, '기숙사 안내', 'School', 5, 0, '2026-12-29 11:00:00', '2026-12-30 01:00:00', 1, null);
  add.run(103, 9, 0, '동아리 캠퍼스', 'BCSD Lab', 2, 0, '2026-12-31 11:00:00', '2026-12-31 11:00:00', 0, null);
  add.run(104, 5, 13, '삭제된 글', 'School', 100, 0, '2026-12-31 12:00:00', '2026-12-31 12:00:00', 1, null);
  sqlite.prepare('UPDATE notice_articles SET is_deleted=1 WHERE id=104').run();
  sqlite.exec(`INSERT INTO notice_community VALUES
    (201,1,'캠퍼스 소식',NULL,9,'2026-12-31 12:00:00','2026-12-31 12:00:00'),
    (202,2,'가까운 소식','Student',8,'2026-12-28 12:00:00','2026-12-28 12:00:00'),
    (203,10,'옛날 소식',NULL,900,'2026-10-01 12:00:00','2026-10-01 12:00:00');
    INSERT INTO notice_counts(board_id,total) VALUES
    (4,2),(5,1),(6,1),(7,0),(8,0),(9,1),(12,0),(13,0)`);
  const db = {
    prepare: (sql: string) => new Statement(sqlite, sql),
    batch: async (statements: Statement[]) => {
      sqlite.exec('BEGIN');
      try {
        const result = statements.map((statement) => statement.execute());
        sqlite.exec('COMMIT');
        return result;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as D1Database;
  const env = { DB: db, ENVIRONMENT: 'development' } as Bindings;
  const read = (path: string, headers?: HeadersInit) => {
    const request = new Request(`https://api.test${path}`, { headers });
    return readNoticeFeed(request, env, new URL(request.url), now);
  };
  return { sqlite, db, read, env };
}

test('school, virtual notice, board nine, and mixed feed have Java list shape and exclude deleted/lost items', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const school = await f.read('/articles?boardId=5');
  assert.equal(school?.headers.get('X-Koin-Source'), 'd1');
  assert.deepEqual(await school!.json(), {
    articles: [
      {
        id: 101,
        board_id: 5,
        title: '캠퍼스 정보',
        author: 'School',
        hit: 10,
        registered_at: '2026-12-30',
        updated_at: '2026-12-31 01:00:00',
        is_reported: false,
      },
    ],
    total_count: 1,
    current_count: 1,
    total_page: 1,
    current_page: 1,
  });
  const notice = await f.read('/articles?boardId=4');
  assert.deepEqual(
    ((await notice!.json()) as { articles: { id: number }[] }).articles.map((item) => item.id),
    [101, 102],
  );
  const boardNine = await f.read('/articles?boardId=9');
  assert.deepEqual(
    ((await boardNine!.json()) as { articles: { id: number }[] }).articles.map((item) => item.id),
    [103],
  );
  const mixed = await f.read('/articles?limit=3&page=2');
  assert.deepEqual(await mixed!.json(), {
    articles: [
      {
        id: 102,
        board_id: 6,
        title: '기숙사 안내',
        author: 'School',
        hit: 5,
        registered_at: '2026-12-29',
        updated_at: '2026-12-30 01:00:00',
        is_reported: false,
      },
      {
        id: 202,
        board_id: 2,
        title: '가까운 소식',
        author: 'Student',
        hit: 8,
        registered_at: '2026-12-28',
        updated_at: '2026-12-28 12:00:00',
        is_reported: false,
      },
      {
        id: 203,
        board_id: 10,
        title: '옛날 소식',
        author: null,
        hit: 900,
        registered_at: '2026-10-01',
        updated_at: '2026-10-01 12:00:00',
        is_reported: false,
      },
    ],
    total_count: 6,
    current_count: 3,
    total_page: 2,
    current_page: 2,
  });
  const clamped = await f.read('/articles?boardId=5&page=99&limit=1');
  assert.equal(((await clamped!.json()) as { current_page: number }).current_page, 1);
});

test('search matches two-character ngrams, escapes LIKE operators, and tracks one original Java search', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const requests: Request[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    requests.push(request);
    return Response.json({ articles: [{ id: -1 }] });
  });
  const response = await f.read('/articles/search?query=%EC%BA%A0%ED%8D%BC&page=2&limit=1', {
    'CF-Connecting-IP': '1.2.3.4',
  });
  assert.equal(response?.headers.get('X-Koin-Source'), 'd1');
  assert.deepEqual(await response!.json(), {
    articles: [
      {
        id: 103,
        board_id: 9,
        title: '동아리 캠퍼스',
        author: 'BCSD Lab',
        hit: 2,
        registered_at: '2026-12-31',
        updated_at: '2026-12-31 11:00:00',
        is_reported: false,
      },
    ],
    total_count: 3,
    current_count: 1,
    total_page: 3,
    current_page: 2,
  });
  assert.equal(requests.length, 1);
  const forwarded = new URL(requests[0].url);
  assert.equal(forwarded.pathname, '/articles/search');
  assert.equal(forwarded.searchParams.has('boardId'), false);
  assert.equal(forwarded.searchParams.get('limit'), '1');
  assert.equal(forwarded.searchParams.get('query'), '캠퍼');
  assert.equal(requests[0].headers.get('CF-Connecting-IP'), '1.2.3.4');
  const literal = await f.read('/articles/search?boardId=4&query=%25');
  assert.deepEqual(((await literal!.json()) as { total_count: number }).total_count, 0);
  assert.equal(requests.length, 2);
  const beyond = await f.read('/articles/search?boardId=5&query=%EC%BA%A0%ED%8D%BC&page=99');
  assert.deepEqual(await beyond!.json(), {
    articles: [],
    total_count: 1,
    current_count: 0,
    total_page: 1,
    current_page: 99,
  });
});

test('hot ranking uses hit deltas, then recent total-hit fallback and excludes obsolete articles', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  await refreshNoticeHot(f.db, now);
  f.sqlite.prepare('UPDATE notice_articles SET hit=hit+4 WHERE id=102').run();
  f.sqlite.prepare('UPDATE notice_community SET hit=hit+20 WHERE id=201').run();
  await refreshNoticeHot(f.db, now);
  const hot = await f.read('/articles/hot');
  assert.equal(hot?.headers.get('X-Koin-Source'), 'd1');
  const results = (await hot!.json()) as { id: number; hit: number; is_reported?: boolean }[];
  assert.deepEqual(
    results.map((row) => row.id),
    [201, 102, 101, 202, 103],
  );
  assert.equal(results[0].hit, 29);
  assert.equal(results[0].is_reported, undefined);
});

test('only owned routes reach D1; database and Java tracking outages never serve stale MySQL', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  for (const path of [
    '/articles?boardId=1',
    '/articles?boardId=14',
    '/articles/101',
    '/articles/hot/keyword',
    '/v2/articles/101',
    '/articles/search?query=a&boardId=10',
  ])
    assert.equal(await f.read(path), null);
  assert.equal(
    await readNoticeFeed(
      new Request('https://api.test/articles', { method: 'POST' }),
      f.env,
      new URL('https://api.test/articles'),
      now,
    ),
    null,
  );
  const broken = { ...f.env, DB: { batch: () => Promise.reject(Error('D1 down')) } as unknown as D1Database };
  await assert.rejects(
    readNoticeFeed(
      new Request('https://api.test/articles?boardId=5'),
      broken,
      new URL('https://api.test/articles?boardId=5'),
      now,
    ),
    { status: 503 },
  );
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const search = await f.read('/articles/search?query=campus&boardId=5');
  assert.equal(search?.status, 200);
  assert.equal(((await search!.json()) as { total_count: number }).total_count, 0);
});
