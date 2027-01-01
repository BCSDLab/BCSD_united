import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { receiveParity, writeSnapshot } from '../src/notice-mirror.ts';

const token = 'x'.repeat(64);
const now = Date.now();
const hash = 'a'.repeat(64);
const attachments = [{ name: '지원서.pdf', url: 'https://portal.koreatech.ac.kr/file', sha256: hash }];
const row = {
  id: 111,
  board_id: 12,
  post: 5,
  title: '실습',
  author: '담당자',
  is_notice: 1,
  is_deleted: 0,
  registered_at: '2027-01-01 10:20:30',
  updated_at: '2027-01-01 10:20:42',
  hit: 7,
  portal_hit: 12,
  content: `https://koin-notice-batch.bcsdlab.workers.dev/articles/content/board_12/${hash}.txt`,
  url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=151&ls=60&ln=1&dm=r&p=5',
  attachments,
};
const snapshot = {
  boardId: 12,
  observedAt: now - 5000,
  articles: [
    {
      post: 5,
      title: row.title,
      author: row.author,
      hit: 12,
      registeredAt: '2027-01-01T10:20:30',
      attachments,
      contentSha256: hash,
    },
  ],
  withdrawn: [],
};
const counts = { 5: 0, 6: 0, 7: 0, 8: 0, 9: 0, 12: 1, 13: 0 };
const initial = { base: 0, revision: now, full: true, final: true, page: 0, counts, rows: [row] };
function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  sql.exec(readFileSync(new URL('../../api/drizzle/0013_notice_articles.sql', import.meta.url), 'utf8'));
  function prepare(query, args = []) {
    const execute = () => ({ results: sql.prepare(query).all(...args) });
    return { bind: (...values) => prepare(query, values), all: execute, run: execute };
  }
  const db = {
    prepare,
    batch(statements) {
      sql.exec('BEGIN');
      try {
        const result = statements.map((s) => s.all());
        sql.exec('COMMIT');
        return result;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    },
  };
  const send = (page, key = token) => {
    const body = JSON.stringify(page);
    return receiveParity(
      new Request('https://unit.test/internal/notice-parity', {
        method: 'POST',
        body,
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': String(Buffer.byteLength(body)),
          Authorization: `Bearer ${key}`,
        },
      }),
      { MODE: 'production', DB: db, NOTICE_BATCH_TOKEN: token },
    );
  };
  const one = (query) => sql.prepare(query).get();
  return { db, send, one };
}

test('authenticated import blocks partial, out-of-order and stale snapshots; does not assign a new article ID', async (t) => {
  const { send, one } = fixture(t);
  assert.equal((await send(initial, 'bad')).status, 401);
  assert.equal((await send({ ...initial, rows: [{ ...row, board_id: 14 }] })).status, 400);
  assert.equal((await send({ ...initial, final: false })).status, 200);
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
  assert.equal((await send({ ...initial, page: 2, rows: [] })).status, 409);
  assert.equal((await send({ ...initial, page: 1, rows: [] })).status, 200);
  assert.equal(one('SELECT ready FROM notice_sync').ready, 1);
  assert.equal((await send({ ...initial, rows: [] })).status, 409);
  assert.equal(one('SELECT id FROM notice_articles').id, 111);
  assert.equal(one('SELECT total FROM notice_counts WHERE board_id=4').total, 1);
  assert.equal((await send({ ...initial, full: false, base: now - 1, revision: now + 1 })).status, 409);
  assert.equal(one('SELECT ready FROM notice_sync').ready, 1);
});

test('a differing attachment prevents publication until the committed source matches; local hits remain independent', async (t) => {
  const { db, send, one } = fixture(t);
  await writeSnapshot(db, snapshot, [{ id: 111, post: 5 }]);
  await writeSnapshot(db, { ...snapshot, observedAt: now - 10000, articles: [], withdrawn: [5] }, []);
  assert.deepEqual(await (await send({ probe: true })).json(), { posts: [{ board_id: 12, post: 5 }] });
  await send({ ...initial, rows: [{ ...row, attachments: [] }] });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
  const update = { ...initial, full: false, base: now, revision: now + 1 };
  await send(update);
  assert.equal(one('SELECT ready FROM notice_sync').ready, 1);
  assert.deepEqual(await (await send({ probe: true })).json(), { posts: [] });
  assert.equal(one('SELECT hit+portal_hit AS total FROM notice_articles').total, 19);
  await writeSnapshot(db, { ...snapshot, observedAt: now, articles: [], withdrawn: [5] }, []);
  await send({ ...update, base: now + 1, revision: now + 2 });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
  await send({
    ...update,
    base: now + 2,
    revision: now + 3,
    counts: { ...counts, 12: 0 },
    rows: [{ ...row, is_deleted: 1 }],
  });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 1);
  assert.equal(one('SELECT total FROM notice_counts WHERE board_id=4').total, 0);
});

test('an empty heartbeat cannot hide a missing board, stale ID or partially imported page', async (t) => {
  const { db, send, one } = fixture(t);
  await send({ ...initial, rows: [] });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
  await writeSnapshot(db, snapshot, [{ id: 99, post: 5 }]);
  await send({ ...initial, revision: now + 1 });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
  await send({ ...initial, base: now + 1, revision: now + 2, full: false, rows: [] });
  assert.equal(one('SELECT ready FROM notice_sync').ready, 0);
});
