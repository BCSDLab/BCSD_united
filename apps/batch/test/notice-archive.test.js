import assert from 'node:assert/strict';
import test from 'node:test';
import { receiveArchive } from '../src/notice-archive.ts';
import { flushKeywords } from '../src/delivery.ts';
import { fixture } from './notice-database.js';

const token = 'a'.repeat(64);
const time = '2027-01-01 12:12:12';
test('import preserves attachment identities, views and summaries and is fenced after cutover', async (t) => {
  const { sql, one, own, db } = fixture(t);
  const send = (data, key = token) => {
    const body = JSON.stringify(data);
    return receiveArchive(
      new Request('https://unit.test/internal/notice-archive', {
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
  sql
    .prepare(`INSERT INTO notice_articles VALUES(1,5,2,'title','school',4,2,?,?,0,1,'content',NULL,?,1)`)
    .run(time, time, JSON.stringify([{ name: 'notice', url: 'https://files.test', sha256: token }]));
  const files = { kind: 'files', rows: [[345, 1, token, time, time]] };
  assert.equal((await send(files, 'fake')).status, 401);
  assert.equal((await send(files)).status, 200);
  assert.equal((await send(files)).status, 200);
  assert.equal((await send({ kind: 'summaries', rows: [[1, [{ icon: 'a', text: 'summary' }]]] })).status, 200);
  assert.equal((await send({ kind: 'hits', rows: [[1, 9, time]] })).status, 200);
  assert.equal(one('SELECT id FROM notice_attachments').id, 345);
  assert.equal(one('SELECT hit FROM notice_articles').hit, 9);
  assert.equal(one('SELECT COUNT(*) n FROM notice_archive_summaries').n, 1);
  own();
  assert.equal((await send(files)).status, 409);
  sql.exec("UPDATE notice_articles SET title='revised'");
  assert.equal(one('SELECT COUNT(*) n FROM notice_archive_summaries').n, 0);
  assert.equal(one('SELECT status FROM notice_summaries').status, 'WAIT');
});

test('only acknowledged notification IDs are consumed, even if the summary call never ran', async (t) => {
  const { sql, db, own, one } = fixture(t);
  own();
  sql.exec(`INSERT INTO notice_articles VALUES(1000000001,5,2,'title','school',0,2,'${time}','${time}',0,1,'content',NULL,'[]',1);
 INSERT INTO notice_keyword_outbox VALUES(1000000001,1,NULL)`);
  const env = { MODE: 'production', DB: db, NOTICE_INGEST_TOKEN: token };
  let attempts = 0;
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.koreatech.in/internal/notice-batch/keywords');
    assert.deepEqual(JSON.parse(init.body).articles, [{ id: 1000000001, boardId: 5, title: 'title' }]);
    if (++attempts === 1) return new Response(null, { status: 503 });
    return Response.json({ accepted: true });
  });
  await assert.rejects(flushKeywords(env), /503/);
  assert.equal(one('SELECT delivered_at FROM notice_keyword_outbox').delivered_at, null);
  assert.equal(one('SELECT status FROM notice_summaries').status, 'WAIT');
  assert.equal(await flushKeywords(env), 1);
  assert.equal(await flushKeywords(env), 0);
  assert.equal(attempts, 2);
});
