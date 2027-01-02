import assert from 'node:assert/strict';
import { fixture } from './notice-database.js';
import test from 'node:test';
import { commitNotices, noticeCandidates } from '../src/notice-owner.ts';

const hash = 'a'.repeat(64);
const now = Date.parse('2027-01-01T00:10:00+09:00');
const content = `https://koin-notice-batch.bcsdlab.workers.dev/articles/content/board_5/${hash}.txt`;
const attachment = {
  sha256: 'b'.repeat(64),
  name: '원본.pdf',
  url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&p=10&a=fd&fs=1',
};
const article = (post, registeredAt = '2027-01-01T00:09:00') => ({
  post,
  title: `공지 ${post}`,
  author: '학생처',
  hit: 12,
  registeredAt,
  contentSha256: hash,
  attachments: post === 10 ? [attachment] : [],
});
const snapshot = (articles, withdrawn = [], observedAt = now) => ({ boardId: 5, observedAt, articles, withdrawn });

test('one atomic commit allocates reserved IDs, preserves local hits and attachment identity; retry returns its receipt', async (t) => {
  t.mock.method(Date, 'now', () => now + 1000);
  const { db, sql, one, all, own } = fixture(t);
  sql
    .prepare(`INSERT INTO notice_articles(id,board_id,post,title,author,hit,portal_hit,registered_at,updated_at,
    is_deleted,is_notice,content,url,attachments,revision) VALUES
    (77,5,10,'기존','학생처',30,0,'2026-12-31 23:59:00','2026-12-31 23:59:00',0,1,'legacy html','legacy url','[]',1)`)
    .run();
  own();
  const input = snapshot([article(10), article(11), article(12, '2026-12-29T00:00:00')]);
  const receipt = await commitNotices(db, input);
  assert.deepEqual(receipt, { boardId: 5, accepted: 3, withdrawn: 0, created: [{ post: 11, id: 1000000000 }] });
  assert.equal(one('SELECT hit FROM notice_articles WHERE id=77').hit, 18);
  assert.equal(one('SELECT content FROM notice_articles WHERE id=77').content, content);
  assert.equal(one('SELECT id FROM notice_articles WHERE post=12').id, 1000000001);
  assert.equal(one('SELECT revision FROM notice_articles WHERE post=11').revision, now);
  assert.deepEqual(
    all('SELECT article_id FROM notice_keyword_outbox').map((row) => row.article_id),
    [1000000000],
  );
  assert.deepEqual(
    all('SELECT sha256,name,url FROM notice_attachments WHERE article_id=77').map((row) => ({ ...row })),
    [attachment],
  );
  const attachmentId = one('SELECT id FROM notice_attachments WHERE article_id=77').id;
  assert.deepEqual(await commitNotices(db, input), receipt);
  assert.equal(one('SELECT id FROM notice_attachments WHERE article_id=77').id, attachmentId);
  assert.equal(one('SELECT COUNT(*) n FROM notice_articles').n, 3);
  assert.equal(one('SELECT COUNT(*) n FROM notice_keyword_outbox').n, 1);
});

test('conflicts, unknown withdrawals, inactive ownership and a failed batch leave no partial writes', async (t) => {
  t.mock.method(Date, 'now', () => now + 1000);
  const { db, sql, one, own } = fixture(t);
  await assert.rejects(commitNotices(db, snapshot([article(10)])), /owner/i);
  assert.equal(one('SELECT COUNT(*) n FROM notice_commits').n, 0);
  own();
  await assert.rejects(commitNotices(db, snapshot([article(10)], [500])), /withdrawal/i);
  assert.equal(one('SELECT COUNT(*) n FROM notice_articles').n, 0);
  const first = await commitNotices(db, snapshot([article(10)]));
  assert.equal(first.created[0].id, 1000000000);
  await assert.rejects(
    commitNotices(db, snapshot([{ ...article(10), title: '다른 제목' }])),
    /Invalid notice snapshot/,
  );
  await assert.rejects(commitNotices(db, snapshot([article(11)], [], now - 1000)), /stale/i);
  assert.equal(one('SELECT COUNT(*) n FROM notice_articles').n, 1);
  sql.exec(
    `CREATE TRIGGER block_new_notice BEFORE INSERT ON notice_articles WHEN NEW.post=12 BEGIN SELECT RAISE(ABORT,'failed insert'); END;`,
  );
  await assert.rejects(commitNotices(db, snapshot([article(11), article(12)], [], now + 1000)), /failed insert/);
  assert.equal(one('SELECT COUNT(*) n FROM notice_articles').n, 1);
  assert.equal(one('SELECT COUNT(*) n FROM notice_commits').n, 1);
});

test('portal-hit-only crawls preserve article updated_at and local visits', async (t) => {
  t.mock.method(Date, 'now', () => now + 5000);
  const { db, one, sql, own } = fixture(t);
  own();
  await commitNotices(db, snapshot([article(10)]));
  const original = one('SELECT updated_at FROM notice_articles WHERE post=10').updated_at;
  sql.exec('UPDATE notice_articles SET hit=7 WHERE post=10');
  await commitNotices(db, snapshot([{ ...article(10), hit: 14 }], [], now + 1000));
  assert.equal(one('SELECT updated_at FROM notice_articles WHERE post=10').updated_at, original);
  assert.equal(one('SELECT hit FROM notice_articles WHERE post=10').hit, 7);
  await commitNotices(db, snapshot([{ ...article(10), hit: 14, title: '변경된 공지' }], [], now + 2000));
  assert.notEqual(one('SELECT updated_at FROM notice_articles WHERE post=10').updated_at, original);
});

test('withdrawals require a previously known post, count only live rows, and never restore moderated records', async (t) => {
  t.mock.method(Date, 'now', () => now + 1000);
  const { db, one, own } = fixture(t);
  own();
  await commitNotices(db, snapshot([article(10), article(11)]));
  const removed = await commitNotices(db, snapshot([article(11)], [10], now + 1000));
  assert.equal(removed.withdrawn, 1);
  assert.equal(one('SELECT is_deleted FROM notice_articles WHERE post=10').is_deleted, 1);
  const replay = await commitNotices(db, snapshot([article(10), article(11)], [], now + 2000));
  assert.equal(replay.accepted, 2);
  assert.equal(replay.created.length, 0);
  assert.equal(one('SELECT is_deleted FROM notice_articles WHERE post=10').is_deleted, 1);
  const again = await commitNotices(db, snapshot([article(11)], [10], now + 3000));
  assert.equal(again.withdrawn, 0);
});

test('validates board snapshots, dates and attachment authority before writing', async (t) => {
  t.mock.method(Date, 'now', () => now + 1000);
  const { db, one, own } = fixture(t);
  own();
  const baseline = snapshot([article(10)]);
  for (const bad of [
    { ...baseline, boardId: 9 },
    { ...baseline, articles: [] },
    { ...baseline, observedAt: now - 3_600_002 },
    { ...baseline, articles: [article(10), article(10)] },
    { ...baseline, withdrawn: [10] },
    { ...baseline, articles: [{ ...article(10), registeredAt: '2027-02-30T00:00:00' }] },
    {
      ...baseline,
      articles: [{ ...article(10), attachments: [{ ...attachment, url: attachment.url.replace('p=10', 'p=9') }] }],
    },
    { ...baseline, articles: [{ ...article(10), attachments: [attachment, attachment] }] },
  ])
    await assert.rejects(commitNotices(db, bad), /Invalid notice snapshot/);
  assert.equal(one('SELECT COUNT(*) n FROM notice_commits').n, 0);
});

test('job snapshots preserve reserved filename characters but reject extra parameters and fragments', async (t) => {
  t.mock.method(Date, 'now', () => now + 1000);
  const { db, one, own } = fixture(t);
  own();
  const prefix = 'https://job.koreatech.ac.kr/App/System/Common/DownLoadAction.aspx?fN=';
  const job = (url) => ({ ...snapshot([{ ...article(10), attachments: [{ ...attachment, url }] }]), boardId: 8 });
  for (const value of ['', '%20+', 'a&fN=b', 'a&other=b', 'a#fragment', '%xx', 'a\nb']) {
    await assert.rejects(commitNotices(db, job(prefix + value)), /Invalid notice snapshot/);
  }
  await assert.rejects(commitNotices(db, job(prefix.replace('job.', 'other.') + 'a')), /Invalid notice snapshot/);
  const url = prefix + 'folder/(2027)/A%2BB%26C==';
  await commitNotices(db, job(url));
  assert.equal(one('SELECT url FROM notice_attachments').url, url);
});

test('candidate windows rotate by KST day, exclude deleted posts and pre-cutoff job notices', async (t) => {
  const { db, sql, own } = fixture(t);
  own();
  const insert = sql.prepare(`INSERT INTO notice_articles(id,board_id,post,title,author,hit,portal_hit,registered_at,
    updated_at,is_deleted,is_notice,content,url,attachments,revision) VALUES
    (?, ?, ?, '공지','담당자',0,0, ?, ?, ?, 1, NULL,NULL,'[]',1)`);
  for (let post = 1; post <= 210; post++) {
    const date = post === 210 ? '2026-09-27 23:59:59' : '2026-10-01 00:00:00';
    insert.run(post, 8, post, date, date, post === 209 ? 1 : 0);
  }
  assert.deepEqual((await noticeCandidates(db, 8, [208], now)).slice(0, 3), [207, 206, 205]);
  assert.equal((await noticeCandidates(db, 8, [208], now)).includes(209), false);
  assert.equal((await noticeCandidates(db, 8, [208], now)).includes(210), false);
  await assert.rejects(noticeCandidates(db, 5, [], now), /Invalid notice snapshot/);
  await assert.rejects(noticeCandidates(db, 9, [1], now), /Invalid notice snapshot/);
});
