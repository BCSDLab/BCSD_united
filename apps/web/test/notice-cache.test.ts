import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';

import { readNoticeCache } from '../src/api/articles/noticeCache.server';

const version = 'b'.repeat(64);
const fingerprint = 'a'.repeat(64);
const original = { id: 42, boardId: 5, title: '등록금 안내', sourceVersion: version, bodyVersion: 'd'.repeat(64) };

function fixture(t: { after: (callback: () => void) => void }) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0006_notice_summaries.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0007_notice_translations.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0009_notice_daily.sql', import.meta.url), 'utf8'));
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({ first: async () => sqlite.prepare(sql).get(...values) }),
    }),
  } as unknown as D1Database;
  sqlite
    .prepare(`INSERT INTO notice_summaries
    (article_id,board_id,title,registered_at,hit,listed_at,status,source_fingerprint,summary_json)
    VALUES (42,5,?,'2026-12-30',5,1,'SUCCESS',?,?)`)
    .run(
      original.title,
      fingerprint,
      JSON.stringify([
        { icon: '📣', text: '신청 기간 안내' },
        { icon: '📅', text: '1월 1일 신청' },
      ]),
    );
  sqlite
    .prepare(`INSERT INTO notice_translations
    (article_id,source_version,source_fingerprint,status,title_en,content_en,summary_json)
    VALUES (42,?,?,'SUCCESS','Tuition notice','<p>Apply now</p>',?)`)
    .run(
      version,
      fingerprint,
      JSON.stringify([
        { icon: '📣', text: 'Application window' },
        { icon: '📅', text: 'Apply January 1' },
      ]),
    );
  return { sqlite, db };
}

test('detail uses matching original title, fingerprint and article GET source version; leaves original accessible on stale cache', async (t) => {
  const { sqlite, db } = fixture(t);
  assert.deepEqual(await readNoticeCache(db, original), {
    koreanSummary: [
      { icon: '📣', text: '신청 기간 안내' },
      { icon: '📅', text: '1월 1일 신청' },
    ],
    english: {
      title: 'Tuition notice',
      content: '<p>Apply now</p>',
      summary: [
        { icon: '📣', text: 'Application window' },
        { icon: '📅', text: 'Apply January 1' },
      ],
    },
  });
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: 'c'.repeat(64) }))?.english, null);
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: null }))?.english, null);
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: 'not-a-digest' }))?.english, null);
  assert.equal(await readNoticeCache(db, { ...original, title: '수정된 안내' }), null);
  assert.equal(await readNoticeCache(db, { ...original, boardId: 2 }), null);
  sqlite.prepare('UPDATE notice_translations SET source_fingerprint = ? WHERE article_id = 42').run('d'.repeat(64));
  assert.equal((await readNoticeCache(db, original))?.english, null);
  sqlite
    .prepare('UPDATE notice_translations SET source_fingerprint = ?, status = ? WHERE article_id = 42')
    .run(fingerprint, 'FAILED');
  assert.equal((await readNoticeCache(db, original))?.english, null);
  sqlite.prepare('DELETE FROM notice_translations WHERE article_id = 42').run();
  assert.deepEqual(
    (await readNoticeCache(db, original))?.koreanSummary?.map((item) => item.text),
    ['신청 기간 안내', '1월 1일 신청'],
  );
  assert.equal((await readNoticeCache(db, original))?.english, null);
});

test('a portal script change preserves the English edition, but a changed notice body hides both stale summaries', async (t) => {
  const { db, sqlite } = fixture(t);
  sqlite.prepare('UPDATE notice_translations SET body_version=? WHERE article_id=42').run(original.bodyVersion);
  const recrawled = { ...original, sourceVersion: 'c'.repeat(64) };
  assert.equal((await readNoticeCache(db, recrawled))?.english?.title, 'Tuition notice');
  assert.equal(await readNoticeCache(db, { ...original, bodyVersion: 'e'.repeat(64) }), null);
  assert.equal((await readNoticeCache(db, { ...recrawled, sourceVersion: null }))?.english, null);
});

test('image-only notice can show English body without a summary and never displays stale Korean items', async (t) => {
  const { sqlite, db } = fixture(t);
  sqlite.prepare('UPDATE notice_summaries SET status = ?, summary_json = NULL WHERE article_id = 42').run('SKIPPED');
  sqlite.prepare('UPDATE notice_translations SET summary_json = ? WHERE article_id = 42').run('[]');
  assert.deepEqual(await readNoticeCache(db, original), {
    koreanSummary: null,
    english: { title: 'Tuition notice', content: '<p>Apply now</p>', summary: null },
  });
  sqlite
    .prepare('UPDATE notice_summaries SET status = ?, summary_json = ? WHERE article_id = 42')
    .run('WAIT', JSON.stringify([{ icon: '📣', text: 'stale' }]));
  assert.equal((await readNoticeCache(db, original))?.koreanSummary, null);
});
