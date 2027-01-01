import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import gateway from './gateway';
import type { Bindings } from '@api/runtime';
import { readNoticeList } from './notice-list';

const now = Date.parse('2027-01-01T00:00:00Z');
const url = (query: string) => new URL(`https://api.test/articles?${query}`);

class LocalStatement {
  constructor(
    readonly sqlite: DatabaseSync,
    readonly sql: string,
    readonly args: SQLInputValue[] = [],
  ) {}
  bind(...args: SQLInputValue[]) {
    return new LocalStatement(this.sqlite, this.sql, args);
  }
  execute() {
    return { success: true, results: this.sqlite.prepare(this.sql).all(...this.args) };
  }
}

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0013_notice_articles.sql'), 'utf8'));
  sqlite.prepare('UPDATE notice_sync SET synced_at = ?, revision = 1, ready = 1 WHERE id = 1').run(now);
  const insert = sqlite.prepare(`INSERT INTO notice_articles
    (id, board_id, post, title, author, hit, portal_hit, registered_at, updated_at,
     is_deleted, is_notice, content, url, attachments, revision)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const add = (
    id: number,
    board: number,
    post: number,
    date: string,
    notice: number,
    deleted = 0,
    hit = 2,
    portalHit = 3,
  ) =>
    insert.run(
      id,
      board,
      post,
      `Title ${id}`,
      board === 9 ? 'BCSD Lab' : `Author ${id}`,
      hit,
      portalHit,
      date,
      '2026-12-31 09:01:02',
      deleted,
      notice,
      null,
      null,
      '[]',
      1,
    );
  add(21625, 5, 12, '2026-12-30 10:00:00', 1);
  add(21626, 6, 13, '2026-12-30 10:00:00', 1, 0, 7, 1);
  add(21627, 9, 0, '2026-12-31 11:00:00', 0);
  add(21628, 5, 14, '2026-12-31 13:00:00', 1, 1);
  add(21629, 7, 15, '2026-12-29 00:00:00', 0);
  add(21630, 5, 16, '2026-12-31 09:00:00', 0);
  sqlite.exec(`INSERT INTO notice_counts(board_id,total) VALUES
    (4,2),(5,2),(6,1),(7,1),(8,0),(9,1),(12,0),(13,0)`);
  let batches = 0;
  const db = {
    prepare: (sql: string) => new LocalStatement(sqlite, sql),
    batch: async (statements: LocalStatement[]) => {
      batches++;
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
  return { sqlite, db, batches: () => batches };
}

test('only anonymous reads use the production notice projection; side effects reach the origin once', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const env = {
    ENVIRONMENT: 'production',
    DB: f.db,
    KOIN_NOTICE_READS: 'true',
    KOIN_DB_BRIDGE_TOKEN: 'b'.repeat(64),
  } as Bindings;
  t.mock.method(Date, 'now', () => now);
  const upstream = t.mock.method(globalThis, 'fetch', async () => Response.json({ origin: true }));
  const get = (path: string, headers?: HeadersInit) => gateway.request(`https://example.test${path}`, { headers }, env);
  const list = await get('/articles?boardId=4');
  assert.equal(list.headers.get('X-Koin-Backend'), 'workers');
  assert.equal(list.headers.get('X-Koin-Source'), 'd1');
  assert.equal(upstream.mock.callCount(), 0);
  for (const path of [
    '/articles/21625',
    '/v2/articles/21625',
    '/articles/search?query=title',
    '/articles/hot',
    '/articles?boardId=14',
  ]) {
    assert.equal((await get(path)).headers.get('X-Koin-Backend'), 'aws');
  }
  for (const headers of [new Headers({ Cookie: 'a=b' }), new Headers({ Authorization: 'Bearer fake' })]) {
    assert.equal((await get('/articles?boardId=4', headers)).headers.get('X-Koin-Backend'), 'aws');
  }
  assert.equal(f.batches(), 1);
  assert.equal(upstream.mock.callCount(), 7);
});

test('real notice migration yields Java-shaped board and virtual notice pages in one D1 snapshot', async () => {
  const f = fixture();
  try {
    const response = await readNoticeList(f.db, url('boardId=4'), now);
    assert.equal(response?.status, 200);
    assert.equal(response.headers.get('X-Koin-Source'), 'd1');
    assert.deepEqual(await response.json(), {
      articles: [
        {
          id: 21626,
          board_id: 6,
          title: 'Title 21626',
          author: 'Author 21626',
          hit: 8,
          registered_at: '2026-12-30',
          updated_at: '2026-12-31 09:01:02',
          is_reported: false,
        },
        {
          id: 21625,
          board_id: 5,
          title: 'Title 21625',
          author: 'Author 21625',
          hit: 5,
          registered_at: '2026-12-30',
          updated_at: '2026-12-31 09:01:02',
          is_reported: false,
        },
      ],
      total_count: 2,
      current_count: 2,
      total_page: 1,
      current_page: 1,
    });
    assert.equal(f.batches(), 1);
    const second = await readNoticeList(f.db, url('limit=1&page=2&boardId=5'), now + 150_000);
    assert.deepEqual(await second?.json(), {
      articles: [
        {
          id: 21625,
          board_id: 5,
          title: 'Title 21625',
          author: 'Author 21625',
          hit: 5,
          registered_at: '2026-12-30',
          updated_at: '2026-12-31 09:01:02',
          is_reported: false,
        },
      ],
      total_count: 2,
      current_count: 1,
      total_page: 2,
      current_page: 2,
    });
    const lab = await readNoticeList(f.db, url('boardId=9'), now);
    assert.deepEqual((await lab?.json<{ articles: unknown[] }>())?.articles, [
      {
        id: 21627,
        board_id: 9,
        title: 'Title 21627',
        author: 'BCSD Lab',
        hit: 5,
        registered_at: '2026-12-31',
        updated_at: '2026-12-31 09:01:02',
        is_reported: false,
      },
    ]);
  } finally {
    f.sqlite.close();
  }
});

test('filtered-end ambiguity, freshness and unready snapshots fall back to Java', async () => {
  const f = fixture();
  try {
    assert.equal(await readNoticeList(f.db, url('boardId=4&page=2&limit=2'), now), null);
    assert.equal(await readNoticeList(f.db, url('boardId=5&page=3&limit=1'), now), null);
    assert.equal(await readNoticeList(f.db, url('boardId=4'), now - 1), null);
    assert.equal(await readNoticeList(f.db, url('boardId=4'), now + 150_001), null);
    f.sqlite.exec('UPDATE notice_sync SET ready=0');
    assert.equal(await readNoticeList(f.db, url('boardId=4'), now), null);
    f.sqlite.exec('UPDATE notice_sync SET ready=1, revision=0');
    assert.equal(await readNoticeList(f.db, url('boardId=4'), now), null);
  } finally {
    f.sqlite.close();
  }
});

test('only canonical, bounded notice list requests reach D1', async () => {
  const f = fixture();
  try {
    for (const query of [
      '',
      'boardId=14',
      'boardId=10',
      'boardId=04',
      'boardId=4&boardId=5',
      'boardId=4&page=0',
      'boardId=4&page=2147483648',
      'boardId=4&limit=51',
      'boardId=4&userId=1',
      'boardId=4&&page=1',
      'boardId=4&',
      'boardId=4&query=test',
      'boardId=%34',
    ])
      assert.equal(await readNoticeList(f.db, url(query), now), null, query);
    assert.equal(await readNoticeList(f.db, new URL('https://api.test/articles/search?boardId=4'), now), null);
    assert.equal(f.batches(), 0);
  } finally {
    f.sqlite.close();
  }
});

test('pages beyond 100 are served when the filtered snapshot proves the page exists', async () => {
  const f = fixture();
  try {
    const insert = f.sqlite.prepare(`INSERT INTO notice_articles
      (id, board_id, post, title, author, hit, portal_hit, registered_at, updated_at,
       is_deleted, is_notice, content, url, attachments, revision)
      VALUES (?, 12, ?, 'Title', 'Author', 0, 0, '2026-12-15 10:00:00',
        '2026-12-15 10:00:00', 0, 1, NULL, NULL, '[]', 1)`);
    for (let i = 0; i < 101; i++) insert.run(30000 + i, 200 + i);
    f.sqlite.exec('UPDATE notice_counts SET total=101 WHERE board_id=12');
    const response = await readNoticeList(f.db, url('boardId=12&limit=1&page=101'), now);
    assert.deepEqual(await response?.json(), {
      articles: [
        {
          id: 30000,
          board_id: 12,
          title: 'Title',
          author: 'Author',
          hit: 0,
          registered_at: '2026-12-15',
          updated_at: '2026-12-15 10:00:00',
          is_reported: false,
        },
      ],
      total_count: 101,
      current_count: 1,
      total_page: 101,
      current_page: 101,
    });
  } finally {
    f.sqlite.close();
  }
});

test('empty valid boards return an empty Java page; D1 errors never return partial lists', async () => {
  const f = fixture();
  try {
    const empty = await readNoticeList(f.db, url('boardId=8'), now);
    assert.deepEqual(await empty?.json(), {
      articles: [],
      total_count: 0,
      current_count: 0,
      total_page: 0,
      current_page: 1,
    });
    f.sqlite.exec('DELETE FROM notice_counts WHERE board_id=8');
    assert.equal(await readNoticeList(f.db, url('boardId=8'), now), null);
    f.sqlite.exec('DROP TABLE notice_sync');
    assert.equal(await readNoticeList(f.db, url('boardId=8'), now), null);
  } finally {
    f.sqlite.close();
  }
});
