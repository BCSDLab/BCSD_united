import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';

import { readTodayNews } from '../src/api/articles/todayNews.server';

test('KST day, remote hits and a deterministic tie break select three public notices from the latest snapshot', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0006_notice_summaries.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0007_notice_translations.sql', import.meta.url), 'utf8'));
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({ all: async () => ({ results: sqlite.prepare(sql).all(...values) }) }),
    }),
  } as unknown as D1Database;
  const now = new Date('2026-12-29T15:03:00Z');
  const insert =
    sqlite.prepare(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status,summary_json)
    VALUES (?,5,'학교 소식',?,?,?,?,'[{"icon":"x","text":"신청 안내"}]')`);
  for (const [id, hit] of [
    [1, 10],
    [2, 30],
    [3, 30],
    [4, 20],
  ]) {
    insert.run(id, '2026-12-30', hit, now.getTime(), id === 2 ? 'WAIT' : 'SUCCESS');
  }
  insert.run(5, '2026-12-29', 9999, now.getTime(), 'SUCCESS');
  insert.run(6, '2026-12-30', 990, now.getTime() - 1, 'SUCCESS');
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0008_notice_feed.sql', import.meta.url), 'utf8'));
  sqlite
    .prepare('UPDATE notice_summaries SET summary_json = ? WHERE article_id = 3')
    .run(JSON.stringify([{ text: '신청 안내(https://forms.gle/abc)' }]));
  const current = await readTodayNews(db, now);
  assert.equal(current.date, '2026-12-30');
  assert.equal(current.expiresAt, now.getTime() + 20 * 60_000);
  assert.deepEqual(
    current.articles.map(({ id, hit, summary }) => [id, hit, summary]),
    [
      [3, 30, '신청 안내'],
      [2, 30, null],
      [4, 20, '신청 안내'],
    ],
  );
  const fingerprint = 'a'.repeat(64);
  const sourceVersion = 'b'.repeat(64);
  sqlite.prepare('UPDATE notice_summaries SET source_fingerprint = ? WHERE article_id = 3').run(fingerprint);
  sqlite
    .prepare(`INSERT INTO notice_translations
    (article_id,target_language,source_version,source_fingerprint,status,title_en,content_en,summary_json)
    VALUES (3,'en',?,?,?,?,?,?)`)
    .run(
      sourceVersion,
      fingerprint,
      'SUCCESS',
      'Campus news',
      '<p>English body</p>',
      JSON.stringify([{ icon: 'x', text: 'Apply now(https://forms.gle/abc)' }]),
    );
  const translated = await readTodayNews(db, now);
  assert.deepEqual(
    translated.articles.map(({ id, titleEn, summaryEn }) => [id, titleEn, summaryEn]),
    [
      [3, 'Campus news', 'Apply now'],
      [2, null, null],
      [4, null, null],
    ],
  );
  sqlite.prepare('UPDATE notice_translations SET source_fingerprint = ? WHERE article_id = 3').run('c'.repeat(64));
  assert.equal((await readTodayNews(db, now)).articles[0].titleEn, null);
  sqlite
    .prepare('UPDATE notice_translations SET source_fingerprint = ?, status = ? WHERE article_id = 3')
    .run(fingerprint, 'WAIT');
  assert.equal((await readTodayNews(db, now)).articles[0].titleEn, null);
  sqlite
    .prepare('UPDATE notice_translations SET status = ?, source_version = ? WHERE article_id = 3')
    .run('SUCCESS', 'invalid');
  assert.equal((await readTodayNews(db, now)).articles[0].titleEn, null);
  sqlite.prepare('UPDATE notice_translations SET source_version = ? WHERE article_id = 3').run(sourceVersion);
  sqlite.exec('PRAGMA ignore_check_constraints=ON');
  sqlite.prepare('UPDATE notice_translations SET target_language = ? WHERE article_id = 3').run('fr');
  sqlite.exec('PRAGMA ignore_check_constraints=OFF');
  assert.equal((await readTodayNews(db, now)).articles[0].titleEn, null);
  sqlite.exec('PRAGMA ignore_check_constraints=ON');
  sqlite.prepare('UPDATE notice_translations SET target_language = ? WHERE article_id = 3').run('en');
  sqlite.exec('PRAGMA ignore_check_constraints=OFF');
  assert.deepEqual((await readTodayNews(db, new Date(current.expiresAt))).articles, []);
  sqlite.exec('DELETE FROM notice_summaries WHERE article_id<>3');
  assert.deepEqual(
    (await readTodayNews(db, now)).articles.map((row) => row.id),
    [3],
  );
  sqlite.prepare('UPDATE notice_feed SET synced=?').run(now.getTime() + 1);
  assert.deepEqual((await readTodayNews(db, now)).articles, []);
});
