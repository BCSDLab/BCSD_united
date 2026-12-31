import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test, { type TestContext } from 'node:test';

import { readTodayNews } from '../src/api/articles/todayNews.server';
import { nextNewsRefreshMs } from '../src/api/articles/todayNewsSchedule';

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

test('an open tab refreshes across the evening publication window and KST year rollover, not every five minutes', () => {
  const before = new Date('2026-12-31T18:30:59.500+09:00');
  const first = new Date(before.getTime() + nextNewsRefreshMs(before));
  assert.equal(first.toISOString(), '2026-12-31T09:31:00.000Z');
  const late = new Date(first.getTime() + nextNewsRefreshMs(first));
  assert.equal(late.toISOString(), '2026-12-31T10:00:00.000Z');
  const midnight = new Date(late.getTime() + nextNewsRefreshMs(late));
  assert.equal(midnight.toISOString(), '2026-12-31T15:00:00.000Z');
  assert.equal(new Date(midnight.getTime() + nextNewsRefreshMs(midnight)).toISOString(), '2027-01-01T09:31:00.000Z');
});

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
    isToday: true,
  });
  assert.deepEqual(await readTodayNews(db, new Date(updated + 20 * 60_000)), issue);
  const midnight = Date.parse('2026-12-30T15:00:00Z');
  const previous = { ...issue, isToday: false };
  assert.deepEqual(await readTodayNews(db, new Date(midnight)), previous);
  sqlite.prepare('UPDATE notice_feed SET synced=?').run(midnight);
  sqlite.prepare('UPDATE notice_summaries SET listed_at=?').run(midnight);
  sqlite.exec(`INSERT INTO notice_daily(day,source_key,run_id)
    VALUES('2026-12-31','[]','running')`);
  assert.deepEqual(await readTodayNews(db, new Date(midnight + 3_600_000)), previous);
  sqlite.exec('UPDATE notice_daily SET run_id=NULL');
  assert.deepEqual(await readTodayNews(db, new Date('2027-01-02T15:00:00Z')), previous);
});

test('a new complete edition replaces the prior one and a withdrawal never revives an older edition', async (t) => {
  const { db, sqlite } = fixture(t);
  const tomorrow = updated + 86_400_000;
  sqlite.prepare('UPDATE notice_feed SET synced=?').run(tomorrow);
  sqlite.prepare('UPDATE notice_summaries SET listed_at=?').run(tomorrow);
  sqlite.exec(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status,portal_num,source_fingerprint)
    VALUES(4,5,'새 학사 일정','2026-12-31',120,${tomorrow},'SUCCESS',209,'new');
    INSERT INTO notice_translations(article_id,status,body_version,title_en,source_fingerprint)
    VALUES(4,'SUCCESS','v4','New calendar','new');
    INSERT INTO notice_daily(day,source_key,title,body,title_en,body_en,checked_at)
    VALUES('2026-12-31','[{"id":4,"version":"v4","fingerprint":"new"}]','새 주요 소식','본문','New issue','Body',${tomorrow})`);
  assert.equal((await readTodayNews(db, now))?.date, day);
  const current = await readTodayNews(db, new Date(tomorrow));
  assert.equal(current?.date, '2026-12-31');
  assert.equal(current?.isToday, true);
  assert.deepEqual(
    current?.sources.map((source) => source.id),
    [4],
  );
  sqlite.exec('UPDATE notice_summaries SET listed_at=0 WHERE article_id=4');
  assert.equal(await readTodayNews(db, new Date(tomorrow)), null);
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
