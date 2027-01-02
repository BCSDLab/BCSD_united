import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';
import { noticeSource } from '@koin/notice-source';
import type { Bindings } from '@api/runtime';
import { ApiError } from '@api/errors';
import { readNoticeDetail } from './notice-detail';

const NOW = Date.parse('2027-01-01T00:00:00Z');
const NEW_ID = 1_000_000_005;
const hash = 'a'.repeat(64);
const key = `articles/content/board_5/${hash}.txt`;
const objectUrl = `https://koin-notice-batch.bcsdlab.workers.dev/${key}`;

interface Detail {
  id: number;
  content: string | null;
  hit: number;
  registered_at: string;
  updated_at: string;
  prev_id: number | null;
  next_id: number | null;
  attachments: { id: number; name: string; url: string; created_at: string; updated_at: string }[];
  ai_summary: { status: string; items: { icon: string; text: string }[]; translation_source_version: string | null };
  translation_source_version: string;
}

async function jsonDetail(response: Promise<Response | null>): Promise<Detail> {
  return (await (await response)!.json()) as Detail;
}

class Statement {
  constructor(
    readonly sqlite: DatabaseSync,
    readonly sql: string,
    readonly args: SQLInputValue[] = [],
  ) {}
  bind(...args: SQLInputValue[]) {
    return new Statement(this.sqlite, this.sql, args);
  }
  async first<T>() {
    return (this.sqlite.prepare(this.sql).get(...this.args) ?? null) as T | null;
  }
  async all<T>() {
    return { success: true, results: this.sqlite.prepare(this.sql).all(...this.args) as T[] };
  }
}

function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0013_notice_articles.sql'), 'utf8'));
  sqlite.exec(`
    CREATE TABLE notice_attachments(id INTEGER PRIMARY KEY,article_id INTEGER NOT NULL,sha256 TEXT NOT NULL,
      name TEXT NOT NULL,url TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(article_id,sha256));
    CREATE TABLE notice_visits(article_id INTEGER,visitor TEXT,expires_at INTEGER,PRIMARY KEY(article_id,visitor));
    CREATE TABLE notice_summaries(article_id INTEGER PRIMARY KEY,status TEXT NOT NULL,source_fingerprint TEXT,summary_json TEXT);
    CREATE TABLE notice_archive_summaries(article_id INTEGER PRIMARY KEY,items TEXT NOT NULL);
  `);
  const insert = sqlite.prepare(`INSERT INTO notice_articles
    (id,board_id,post,title,author,hit,portal_hit,registered_at,updated_at,is_deleted,is_notice,content,url,attachments,revision)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,1)`);
  function add(id: number, board: number, registered: string, content: string | null, notice = 1, deleted = 0) {
    insert.run(
      id,
      board,
      board === 9 ? 0 : id,
      'Title',
      'Author',
      2,
      3,
      registered,
      '2026-12-31 09:01:02',
      deleted,
      notice,
      content,
      'https://portal.koreatech.ac.kr/',
      '[]',
    );
  }
  add(NEW_ID, 5, '2026-12-31 09:00:00', objectUrl);
  add(100, 6, '2026-12-30 09:00:00', 'old');
  add(101, 9, '2026-12-31 09:00:00', 'Koin');
  add(102, 7, '2026-12-31 09:00:00', 'public');
  add(103, 13, '2027-01-01 09:00:00', 'non-notice', 0);
  add(104, 5, '2027-01-01 10:00:00', 'later');
  add(105, 5, '2027-01-01 11:00:00', 'deleted', 1, 1);
  sqlite
    .prepare(`INSERT INTO notice_attachments VALUES (?,?,?,?,?,?,?)`)
    .run(87, NEW_ID, hash, 'file.txt', 'https://files.test/file.txt', '2026-12-31 09:01:02', '2026-12-31 09:01:02');
  const db = { prepare: (sql: string) => new Statement(sqlite, sql) } as unknown as D1Database;
  const reads: string[] = [];
  const env = {
    DB: db,
    NOTICES: {
      get: async (requested: string) => {
        reads.push(requested);
        return requested === key ? { size: 13, body: new Response('<p>hello</p>').body } : null;
      },
    },
  } as unknown as Bindings;
  const request = (ip?: string) =>
    new Request(`https://api.test/v2/articles/${NEW_ID}`, ip ? { headers: { 'CF-Connecting-IP': ip } } : undefined);
  const detail = (id = NEW_ID, board?: number, v2 = true, ip?: string, time = NOW) =>
    readNoticeDetail(request(ip), env, id, board, v2 ? 'v2' : 'v1', time);
  return { sqlite, env, detail, reads };
}

test('v1/v2 detail uses exact R2 key, Java neighbor ordering, attachment IDs and source versions', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const items = [{ icon: '📌', text: 'Date < 2027 & later' }];
  const fingerprint = (await noticeSource('Title', '<p>hello</p>')).fingerprint;
  f.sqlite
    .prepare('INSERT INTO notice_summaries VALUES (?,?,?,?)')
    .run(NEW_ID, 'SUCCESS', fingerprint, JSON.stringify(items));
  const v2 = (await f.detail())!;
  assert.equal(v2.headers.get('X-Koin-Source'), 'd1');
  const detail = (await v2.json()) as Detail;
  assert.equal(detail.id, NEW_ID);
  assert.equal(detail.content, '<p>hello</p>');
  assert.equal(detail.hit, 5);
  assert.equal(detail.registered_at, '2026-12-31');
  assert.equal(detail.updated_at, '2026-12-31 09:01:02');
  assert.equal(detail.prev_id, 102);
  assert.equal(detail.next_id, 103);
  assert.deepEqual(detail.attachments, [
    {
      id: 87,
      name: 'file.txt',
      url: 'https://files.test/file.txt',
      created_at: '2026-12-31 09:01:02',
      updated_at: '2026-12-31 09:01:02',
    },
  ]);
  assert.deepEqual(detail.ai_summary.items, items);
  assert.equal(detail.ai_summary.status, 'SUCCESS');
  assert.match(detail.translation_source_version, /^[a-f0-9]{64}$/);
  assert.equal(
    detail.translation_source_version,
    createHash('sha256')
      .update(JSON.stringify({ content: '<p>hello</p>' }))
      .digest('hex'),
  );
  assert.equal(
    detail.ai_summary.translation_source_version,
    createHash('sha256').update(JSON.stringify({ items })).digest('hex'),
  );
  assert.deepEqual(f.reads, [key]);

  const noticeBoard = await jsonDetail(f.detail(NEW_ID, 4));
  assert.equal(noticeBoard.prev_id, 102);
  assert.equal(noticeBoard.next_id, 104); // board 13 is not a notice
  const ownBoard = await jsonDetail(f.detail(NEW_ID, 5));
  assert.equal(ownBoard.prev_id, null);
  assert.equal(ownBoard.next_id, 104);
  const v1 = await jsonDetail(f.detail(NEW_ID, 5, false));
  assert.equal('ai_summary' in v1, false);
  assert.match(v1.content!, /<div class="ai-summary" role="note"/);
  assert.match(v1.content!, /Date &lt; 2027 &amp; later/);
  assert.ok(v1.content!.endsWith('<p>hello</p>'));
  assert.equal(v1.translation_source_version, detail.translation_source_version);
});

test('hashed visitor dedupe increments atomically once per hour and never tracks untrusted headers', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const ip = '203.0.113.42';
  assert.equal((await jsonDetail(f.detail(NEW_ID, undefined, true, ip))).hit, 6);
  assert.equal((await jsonDetail(f.detail(NEW_ID, undefined, true, ip, NOW + 3_599_999))).hit, 6);
  assert.equal((await jsonDetail(f.detail(NEW_ID, undefined, true, ip, NOW + 3_600_000))).hit, 7);
  assert.equal((await jsonDetail(f.detail(NEW_ID, undefined, true, '203.0.113.43'))).hit, 8);
  const visitor = f.sqlite.prepare('SELECT visitor FROM notice_visits LIMIT 1').get() as { visitor: string };
  assert.match(visitor.visitor, /^[a-f0-9]{64}$/);
  assert.notEqual(visitor.visitor, ip);
  const withoutTrustedIp = await readNoticeDetail(
    new Request('https://api.test/articles/100', { headers: { 'X-Forwarded-For': ip } }),
    f.env,
    100,
    undefined,
    'v2',
    NOW,
  );
  assert.equal(((await withoutTrustedIp!.json()) as Detail).hit, 5);
  assert.equal(f.sqlite.prepare('SELECT count(*) AS n FROM notice_visits').get()!.n, 2);
});

test('live fingerprint must match; imported summary is retained until source invalidation', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const archive = [{ icon: '✅', text: 'Old successful summary' }];
  f.sqlite
    .prepare('INSERT INTO notice_summaries VALUES (?,?,?,?)')
    .run(NEW_ID, 'SUCCESS', '0'.repeat(64), '[{"icon":"📌","text":"stale"}]');
  f.sqlite.prepare('INSERT INTO notice_archive_summaries VALUES (?,?)').run(NEW_ID, JSON.stringify(archive));
  assert.deepEqual((await jsonDetail(f.detail())).ai_summary.items, archive);
  f.sqlite.prepare('DELETE FROM notice_archive_summaries WHERE article_id=?').run(NEW_ID);
  const stale = (await jsonDetail(f.detail())).ai_summary;
  assert.equal(stale.status, 'UNAVAILABLE');
  assert.deepEqual(stale.items, []);
  const fingerprint = (await noticeSource('Title', '<p>hello</p>')).fingerprint;
  f.sqlite
    .prepare("UPDATE notice_summaries SET status='WAIT',source_fingerprint=?,summary_json=? WHERE article_id=?")
    .run(fingerprint, JSON.stringify([{ icon: '📌', text: 'Current' }]), NEW_ID);
  assert.equal((await jsonDetail(f.detail())).ai_summary.status, 'PENDING');
  f.sqlite.prepare("UPDATE notice_summaries SET status='SUCCESS' WHERE article_id=?").run(NEW_ID);
  assert.equal((await jsonDetail(f.detail())).ai_summary.status, 'SUCCESS');
  f.sqlite.prepare('UPDATE notice_summaries SET summary_json=NULL WHERE article_id=?').run(NEW_ID);
  assert.equal((await jsonDetail(f.detail())).ai_summary.status, 'UNAVAILABLE');
});

test('unknown legacy articles and board 9 stay with Java; new missing/deleted articles are 404', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  assert.equal(await f.detail(99), null);
  assert.equal(await f.detail(101), null);
  await assert.rejects(f.detail(NEW_ID, 9), (error: unknown) => error instanceof ApiError && error.status === 400);
  await assert.rejects(
    f.detail(1_000_000_099, 9),
    (error: unknown) => error instanceof ApiError && error.status === 404,
  );
  await assert.rejects(f.detail(105, 9), (error: unknown) => error instanceof ApiError && error.status === 404);
  await assert.rejects(f.detail(NEW_ID, 6), (error: unknown) => error instanceof ApiError && error.status === 400);
  assert.deepEqual(f.reads, []);
});

test('legacy static content is bounded and only trusted URLs are fetched', async (t) => {
  const f = fixture();
  t.after(() => f.sqlite.close());
  const url = 'https://static.koreatech.in/articles/content/board_6/old.txt';
  f.sqlite.prepare('UPDATE notice_articles SET content=? WHERE id=100').run(url);
  const fetches = t.mock.method(globalThis, 'fetch', async () => new Response('<p>old</p>'));
  assert.equal((await jsonDetail(f.detail(100))).content, '<p>old</p>');
  assert.equal(fetches.mock.callCount(), 1);
  f.sqlite.prepare('UPDATE notice_articles SET content=? WHERE id=100').run(`${url}?unsafe=1`);
  assert.equal((await jsonDetail(f.detail(100))).content, `${url}?unsafe=1`);
  assert.equal(fetches.mock.callCount(), 1);
  f.sqlite.prepare('UPDATE notice_articles SET content=? WHERE id=100').run(url);
  fetches.mock.mockImplementation(async (_input, init) => {
    assert.equal(init?.redirect, 'manual');
    return Response.redirect('https://example.org/untrusted', 302);
  });
  await assert.rejects(f.detail(100), /HTTP 302/);
  fetches.mock.mockImplementation(async () => new Response('x'.repeat(4 * 1024 * 1024 + 1)));
  await assert.rejects(f.detail(100), /too large/);
});
