import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { MODEL, meter, type Receipt } from './contract';
import { claimNext, finish, refreshFeed, saveSummary, sync } from './store';
import worker, { executeOne } from './worker';

const key = 'a'.repeat(64);
const now = Date.parse('2026-12-29T15:01:00Z');
const item = (id: number, hit = id) => ({ id, boardId: 5, registeredAt: '2026-12-30', title: `공지 ${id}`, hit });
const usage = { inputTokens: 100, cachedInputTokens: 40, outputTokens: 20, totalTokens: 120 };
function fixture(t: TestContext) {
  t.mock.method(Date, 'now', () => now);
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0006_notice_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0007_notice_translations.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0008_notice_feed.sql'), 'utf8'));
  function prepare(sql: string, args: SQLInputValue[] = []) {
    const execute = () => ({ results: sqlite.prepare(sql).all(...args) });
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      execute,
      run: async () => execute(),
      all: async () => execute(),
      first: async (column?: string) => {
        const row = sqlite.prepare(sql).get(...args);
        return (column ? row?.[column] : row) ?? null;
      },
    };
  }
  const db = {
    prepare,
    batch: async (statements: { execute: () => { results: Record<string, unknown>[] } }[]) => {
      sqlite.exec('BEGIN');
      try {
        const rows = statements.map((s) => s.execute());
        sqlite.exec('COMMIT');
        return rows;
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  } as unknown as D1Database;
  async function send(path: string, payload?: unknown, token = key) {
    const body = JSON.stringify(payload);
    return worker.fetch(
      new Request(`https://unit.test/${path}`, {
        method: 'POST',
        body,
        headers: {
          'Content-Length': String(Buffer.byteLength(body ?? '')),
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
      }),
      { DB: db, NOTICE_EXECUTOR_TOKEN: key },
    );
  }
  const next = (at = now) => claimNext(db, at, null);
  return { sqlite, send, next, db };
}

test('rejects unrelated callers and private feeds; sync prioritizes recent notices and does not backfill the archive', async (t) => {
  const { db, send, next } = fixture(t);
  assert.equal((await send('sync', [item(1)], 'b'.repeat(64))).status, 401);
  assert.equal((await send('result', { status: 'SUCCESS' })).status, 404);
  assert.equal((await send('backfill/2026-13')).status, 400);
  await assert.rejects(sync(db, [{ ...item(1), boardId: 14 }], now, 0));
  await sync(
    db,
    [6, 5, 4, 3, 2, 1].map((n) => item(n)),
    now,
    0,
  );
  const jobs = await Promise.all(Array.from({ length: 6 }, () => next()));
  assert.deepEqual(
    jobs.map((j) => j?.id),
    [6, 5, 4, 3, 2, undefined],
  );
  await sync(db, [item(7), item(1, 500), item(6, 200)], now + 1, 6);
  assert.equal((await next())?.id, 1);
  assert.equal((await next())?.id, 7);
  assert.equal(await next(), null);
});

test('a complete empty listing withdraws pending notices without losing the live cursor; a relisted notice is eligible', async (t) => {
  const { db, next, send } = fixture(t);
  await sync(db, [item(42)], now, 0);
  await sync(db, [], now + 10, 42);
  const status = await (await send('state')).json<{ latest: number; synced: number }>();
  assert.equal(status.latest, 42);
  assert.equal(status.synced, now + 10);
  assert.equal(await next(), null);
  await sync(db, [item(42)], now + 20, 42);
  assert.equal((await next())?.id, 42);
});

test('catch-up commits all pages together, resumes after an interruption, and does not import older posts', async (t) => {
  const { db, sqlite } = fixture(t);
  await sync(db, [item(10)], now, 0);
  const pages: number[] = [];
  const list = async (page: number) => {
    pages.push(page);
    return { notices: [{ ...item(21 - page), registeredAt: '2026-12-29', updatedAt: '2026-12-29' }], hasMore: true };
  };
  assert.equal((await refreshFeed(db, now + 1, list)).nextPage, 11);
  assert.equal(sqlite.prepare('SELECT latest FROM notice_feed').get()!.latest, 10);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM notice_summaries').get()!.n, 1);
  await assert.rejects(
    refreshFeed(db, now + 2, async () => {
      throw new Error('source unavailable');
    }),
    /unavailable/,
  );
  assert.equal((await refreshFeed(db, now + 3, list)).synced, 11);
  assert.equal(pages.at(-1), 11);
  assert.equal(sqlite.prepare('SELECT latest FROM notice_feed').get()!.latest, 20);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM notice_summaries').get()!.n, 11);
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM notice_feed_pages').get()!.n, 0);
});

test('correction calls and translations are recorded once; hit changes never invalidate the cache', async (t) => {
  const { db, send, next, sqlite } = fixture(t);
  await sync(db, [item(40)], now, 0);
  const job = (await next())!;
  const result: Receipt = {
    articleId: 40,
    runId: job.runId,
    model: MODEL,
    status: 'SUCCESS',
    items: [{ icon: 'x', text: '수강 신청 안내' }],
    failure: null,
    fingerprint: 'f'.repeat(64),
    usage: [usage, usage],
  };
  assert.equal(await saveSummary(db, job, result, now), true);
  const translated = {
    status: 'SUCCESS' as const,
    failure: null,
    version: 'a'.repeat(64),
    fingerprint: result.fingerprint,
    translated: {
      title: 'Enrollment',
      content: '<p>Register</p>',
      items: [{ icon: 'x', text: 'Course registration' }],
    },
    usage: [usage],
  };
  assert.equal(await finish(db, job, translated, now), true);
  assert.equal(await finish(db, job, translated, now), false);
  await sync(db, [item(40, 1234)], now + 1, 40);
  assert.equal(await next(), null);
  assert.deepEqual((await (await send('state')).json<{ today: unknown }>()).today, {
    attempts: 2,
    summaries: 1,
    translations: 1,
    failures: 0,
    skipped: 0,
    calls: 3,
    unmetered: 0,
    input: 300,
    cached: 120,
    output: 60,
    translation_tokens: 120,
    translation_estimate: 16400,
    estimate: 49200,
    unpriced: 0,
  });
  const row = sqlite
    .prepare('SELECT hit,summary_json,total_tokens FROM notice_summaries JOIN notice_summary_runs USING(article_id)')
    .get()!;
  assert.equal(row.hit, 1234);
  assert.equal(row.total_tokens, 240);
  assert.deepEqual(JSON.parse(String(row.summary_json)), result.items);
  await sync(db, [{ ...item(40), title: '정정 공지' }], now + 2, 40);
  assert.equal((await next())?.title, '정정 공지');
  assert.equal(sqlite.prepare('SELECT summary_json FROM notice_summaries').get()!.summary_json, null);
  assert.equal(sqlite.prepare('SELECT title_en FROM notice_translations').get()!.title_en, null);
});

test('retry backoff and lease recovery reject stale completion; unknown usage is not zero dollars', async (t) => {
  const { db, send, next } = fixture(t);
  await sync(db, [item(42)], now, 0);
  const job = (await next())!;
  const result = { status: 'FAILED' as const, failure: 'INFERENCE', version: null, fingerprint: null, usage: [null] };
  const later = now + 21 * 60_000;
  const replacement = (await next(later))!;
  assert.notEqual(replacement.runId, job.runId);
  assert.equal(await finish(db, job, result, later), false);
  assert.equal(await finish(db, replacement, result, later), true);
  assert.equal(await next(later), null);
  const { today } = await (await send('state')).json<{ today: Record<string, number | null> }>();
  assert.equal(today.unmetered, 1);
  assert.equal(today.estimate, null);
  assert.equal(today.input, null);
  assert.equal(meter([usage, null]).input, 100);
  assert.equal(meter([{ ...usage, cachedInputTokens: null }]).estimate, null);
  const last = (await next(later + 10 * 60_000))!;
  assert.equal(await finish(db, last, result, later + 10 * 60_000), true);
  assert.equal(await next(now + 86_400_000), null);
  t.mock.method(Date, 'now', () => now + 86_400_000);
  const nextDay = await (
    await send('state')
  ).json<{ today: { attempts: number }; month: { attempts: number; unmetered: number } }>();
  assert.equal(nextDay.today.attempts, 0);
  assert.equal(nextDay.month.attempts, 2);
  assert.equal(nextDay.month.unmetered, 2);
  t.mock.method(Date, 'now', () => Date.parse('2026-12-31T15:00:00Z'));
  assert.equal((await (await send('state')).json<{ month: { attempts: number } }>()).month.attempts, 0);
});

const source = async () => ({
  articleId: 42,
  title: '공지 42',
  registeredAt: '2026-12-30',
  updatedAt: null,
  author: null,
  content: null,
  attachments: [],
  contentText: '교육을 신청해 주세요.',
  html: '<p>교육을 신청해 주세요.</p>',
  posters: [],
  attachmentTexts: [],
  hasTemporaryAttachmentFailure: false,
  fingerprint: 'f'.repeat(64),
  version: 'e'.repeat(64),
  existing: [],
});

test('December backfill preserves the live ranking; after bad English only the missing translation is billed again', async (t) => {
  const { db, sqlite, send } = fixture(t);
  await sync(db, [{ ...item(30), registeredAt: '2026-11-30' }], now, 0);
  await sync(db, [item(42)], now + 1, 30, true);
  const result = await executeOne(
    db,
    '2026-12',
    async (prompt, record) => {
      record(usage);
      if (prompt.user.includes('texts')) return '[]';
      return JSON.stringify({ items: [{ icon_key: 'ACTION', text: '교육을 신청해 주세요.' }] });
    },
    source,
  );
  assert.equal(result.status, 'FAILED');
  assert.equal(sqlite.prepare('SELECT status FROM notice_summaries WHERE article_id=42').get()!.status, 'SUCCESS');
  assert.equal((await (await send('state')).json<{ latest: number }>()).latest, 30);
  t.mock.method(Date, 'now', () => now + 300_000);
  const retry = await executeOne(
    db,
    '2026-12',
    async (prompt, record) => {
      assert.match(prompt.user, /texts/);
      record(usage);
      return JSON.stringify(['Notice 42', 'Enroll in the course.', 'Please enroll in the course.']);
    },
    source,
  );
  assert.equal(retry.status, 'SUCCESS');
  await sync(db, [item(42)], now + 300_001, 30, true);
  assert.equal(await claimNext(db, now + 900_000, '2026-12'), null);
  const stored = sqlite
    .prepare('SELECT title_en,content_en,summary_json FROM notice_translations WHERE article_id=42')
    .get()!;
  assert.equal(stored.title_en, 'Notice 42');
  assert.equal(stored.content_en, '<p>Please enroll in the course.</p>');
  assert.equal(JSON.parse(String(stored.summary_json))[0].text, 'Enroll in the course.');
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM notice_summary_runs').get()!.n, 1);
  assert.equal(sqlite.prepare('SELECT sum(total_tokens) AS n FROM notice_translation_runs').get()!.n, 360);
});

test('a Korean remnant triggers one metered correction of that entry without replacing other translations', async (t) => {
  const { db, sqlite } = fixture(t);
  await sync(db, [item(42)], now, 0);
  const inputs: string[][] = [];
  const result = await executeOne(
    db,
    null,
    async (prompt, record) => {
      record(usage);
      inputs.push(JSON.parse(prompt.user).texts);
      return JSON.stringify(
        inputs.length === 1 ? ['Notice 42', 'Please enroll.', '교육 registration'] : ['Register for the course.'],
      );
    },
    async () => ({ ...(await source()), existing: [{ icon: 'x', text: '교육에 참여해 주세요.' }] }),
  );
  assert.equal(result.status, 'SUCCESS');
  assert.deepEqual(inputs[1], ['교육을 신청해 주세요.']);
  const stored = sqlite
    .prepare(
      'SELECT title_en,content_en,summary_json,total_tokens FROM notice_translations JOIN notice_translation_runs USING(article_id)',
    )
    .get()!;
  assert.equal(stored.title_en, 'Notice 42');
  assert.equal(stored.content_en, '<p>Register for the course.</p>');
  assert.equal(JSON.parse(String(stored.summary_json))[0].text, 'Please enroll.');
  assert.equal(stored.total_tokens, 240);
});

test('public image-only notices use measured transcription for both the Korean summary and English body', async (t) => {
  const { db, sqlite } = fixture(t);
  await sync(db, [item(42)], now, 0);
  const image = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=16&a=id&p=7&fn=notice.jpg';
  const input = async () => ({
    ...(await source()),
    contentText: '',
    posters: [image],
    html: `<p><img src="${image}"></p>`,
  });
  const result = await executeOne(
    db,
    null,
    async (prompt, record) => {
      record(usage);
      if (prompt.poster) {
        assert.equal(prompt.poster, image);
        return JSON.stringify({ lines: ['전시회는 1월 5일에 개최합니다.'] });
      }
      if (prompt.user.includes('texts'))
        return JSON.stringify([
          'Exhibition notice',
          'The exhibition opens January 5.',
          'The exhibition will take place on January 5.',
        ]);
      assert.match(prompt.user, /전시회는 1월 5일에 개최합니다/);
      return JSON.stringify({ items: [{ icon_key: 'CALENDAR', text: '전시회는 1월 5일에 개최합니다.' }] });
    },
    input,
  );
  assert.equal(result.status, 'SUCCESS');
  const row = sqlite
    .prepare('SELECT t.content_en,s.summary_json FROM notice_translations t JOIN notice_summaries s USING(article_id)')
    .get()!;
  assert.match(String(row.content_en), /<img src="https:\/\/portal.koreatech.ac.kr/);
  assert.match(String(row.content_en), /<p>The exhibition will take place on January 5\.<\/p>/);
  assert.match(String(row.summary_json), /전시회는 1월 5일/);
  assert.equal(sqlite.prepare('SELECT sum(total_tokens) AS n FROM notice_ai_usage').get()!.n, 360);
});

test('a real upstream summary is reused; a missing version never publishes an unpinned translation', async (t) => {
  const { db, sqlite } = fixture(t);
  await sync(db, [item(42)], now, 0);
  const result = await executeOne(
    db,
    null,
    async (prompt, record) => {
      assert.match(prompt.user, /texts/);
      record(usage);
      return JSON.stringify(['Notice 42', 'Enroll in the course.', 'Please enroll in the course.']);
    },
    async () => ({ ...(await source()), existing: [{ icon: 'x', text: '교육에 참여해 주세요.' }] }),
  );
  assert.equal(result.status, 'SUCCESS');
  assert.equal(sqlite.prepare('SELECT count(*) AS n FROM notice_summary_runs').get()!.n, 0);
  await sync(db, [{ ...item(42), title: '정정' }], now + 1, 42);
  const invalid = await executeOne(
    db,
    null,
    async () => assert.fail('missing source version'),
    async () => ({ ...(await source()), title: '정정', version: null }),
  );
  assert.equal(invalid.status, 'FAILED');
  assert.equal(sqlite.prepare('SELECT title_en FROM notice_translations').get()!.title_en, null);
});
