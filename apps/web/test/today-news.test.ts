import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test, { type TestContext } from 'node:test';

import { readTodayNews } from '../src/api/articles/todayNews.server';

const day = '2026-12-30';
const now = new Date('2026-12-29T15:03:00Z');
const updated = now.getTime();

function fixture(t: TestContext) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  for (const migration of [
    '0006_notice_summaries',
    '0007_notice_translations',
    '0008_notice_feed',
    '0009_notice_daily',
  ]) {
    sqlite.exec(readFileSync(new URL(`../../api/drizzle/${migration}.sql`, import.meta.url), 'utf8'));
  }
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({ first: async () => sqlite.prepare(sql).get(...values) ?? null }),
    }),
  } as unknown as D1Database;
  sqlite.prepare('UPDATE notice_feed SET synced=?').run(updated);
  const ids = [1, 2, 3];
  for (const id of ids) {
    sqlite
      .prepare(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status,portal_num,source_fingerprint)
      VALUES(?,5,?,?,?,?,'SUCCESS',?,?)`)
      .run(id, `학교 소식 ${id}`, day, id === 1 ? 11 : 50, updated, 200 + id, `${id}`);
    sqlite
      .prepare(`INSERT INTO notice_translations(article_id,status,body_version,title_en,source_fingerprint)
      VALUES(?,'SUCCESS',?,?,?)`)
      .run(id, `version-${id}`, `Campus news ${id}`, `${id}`);
  }
  const key = JSON.stringify(ids.map((id) => ({ id, version: `version-${id}`, fingerprint: `${id}` })));
  sqlite
    .prepare(`INSERT INTO notice_daily(day,source_key,title,body,title_en,body_en,checked_at)
    VALUES(?,?,'오늘의 학사 일정','신청 일정과 장소를 확인하세요.','Campus calendar','Check dates and locations.',?)`)
    .run(day, key, updated);
  return { sqlite, db };
}

test('one KST edition contains one bilingual story with portal-ranked citations, not separate headlines', async (t) => {
  const { db, sqlite } = fixture(t);
  const issue = await readTodayNews(db, now);
  assert.deepEqual(issue, {
    date: day,
    title: '오늘의 학사 일정',
    body: '신청 일정과 장소를 확인하세요.',
    titleEn: 'Campus calendar',
    bodyEn: 'Check dates and locations.',
    sources: [3, 2, 1].map((id) => ({
      id,
      title: `학교 소식 ${id}`,
      titleEn: `Campus news ${id}`,
      hit: id === 1 ? 11 : 50,
    })),
    expiresAt: updated + 20 * 60_000,
  });
  assert.equal(await readTodayNews(db, new Date(updated + 20 * 60_000)), null);
  const late = Date.parse('2026-12-30T14:58:00Z');
  sqlite.prepare('UPDATE notice_feed SET synced=?').run(late);
  sqlite.prepare('UPDATE notice_summaries SET listed_at=?').run(late);
  sqlite.prepare('UPDATE notice_daily SET checked_at=?').run(late);
  const midnight = Date.parse('2026-12-30T15:00:00Z');
  assert.equal((await readTodayNews(db, new Date(late)))?.expiresAt, midnight);
  assert.equal(await readTodayNews(db, new Date(midnight)), null);
});

test('withdrawn, stale, unverified or edited sources hide the entire issue immediately', async (t) => {
  const { db, sqlite } = fixture(t);
  for (const sql of [
    'UPDATE notice_summaries SET listed_at=1 WHERE article_id=1',
    'UPDATE notice_summaries SET portal_num=NULL WHERE article_id=1',
    'UPDATE notice_summaries SET board_id=9 WHERE article_id=1',
    "UPDATE notice_translations SET body_version='changed' WHERE article_id=1",
    "UPDATE notice_translations SET status='WAIT' WHERE article_id=2",
    "UPDATE notice_summaries SET source_fingerprint='edited' WHERE article_id=2",
    "UPDATE notice_summaries SET source_fingerprint='edited' WHERE article_id=2; UPDATE notice_translations SET source_fingerprint='edited' WHERE article_id=2",
    'UPDATE notice_daily SET checked_at=NULL',
    'UPDATE notice_feed SET synced=synced+1',
  ]) {
    sqlite.exec('SAVEPOINT before_edit');
    sqlite.exec(sql);
    assert.equal(await readTodayNews(db, now), null, sql);
    sqlite.exec('ROLLBACK TO before_edit; RELEASE before_edit');
  }
});
