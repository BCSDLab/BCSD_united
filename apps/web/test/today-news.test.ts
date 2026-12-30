import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';

import { readTodayNews } from '../src/api/articles/todayNews.server';

test('KST day, remote hits and a deterministic tie break select three public notices from the latest snapshot', async (t) => {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0006_notice_summaries.sql', import.meta.url), 'utf8'));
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
  sqlite
    .prepare('UPDATE notice_summaries SET summary_json = ? WHERE article_id = 3')
    .run(JSON.stringify([{ text: '신청 안내(https://forms.gle/abc)' }]));
  const current = await readTodayNews(db, now);
  assert.equal(current.date, '2026-12-30');
  assert.deepEqual(
    current.articles.map(({ id, hit, summary }) => [id, hit, summary]),
    [
      [3, 30, '신청 안내'],
      [2, 30, null],
      [4, 20, '신청 안내'],
    ],
  );
  assert.deepEqual((await readTodayNews(db, new Date(now.getTime() + 21 * 60_000))).articles, []);
  sqlite.exec('DELETE FROM notice_summaries WHERE article_id<>3');
  assert.deepEqual(
    (await readTodayNews(db, now)).articles.map((row) => row.id),
    [3],
  );
});
