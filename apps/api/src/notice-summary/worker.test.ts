import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { collectedViews } from './batch';
import { MODEL, meter, type Receipt, type PortalReport } from './contract';
import { checkRetainedEdition, publishDaily } from './daily';
import { discoverNotices } from './inbox';
import { runQueue } from './runner';
import { claimNext, finish, refreshFeed, saveSummary, sync } from './store';
import worker, { executeOne } from './worker';

const key = 'a'.repeat(64);
const batchKey = 'c'.repeat(64);
const now = Date.parse('2026-12-29T15:01:00Z');
const item = (id: number) => ({ id, boardId: 5, registeredAt: '2026-12-30', title: `공지 ${id}` });
const usage = { inputTokens: 100, cachedInputTokens: 40, outputTokens: 20, totalTokens: 120 };
function fixture(t: TestContext) {
  t.mock.method(Date, 'now', () => now);
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0006_notice_summaries.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0007_notice_translations.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0008_notice_feed.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0009_notice_daily.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0010_notice_batch.sql'), 'utf8'));
  sqlite.function('unixepoch', (precision) =>
    precision === 'subsec' ? Date.now() / 1000 : Math.floor(Date.now() / 1000),
  );
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0011_notice_lease_clock.sql'), 'utf8'));
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0012_notice_lease_precision.sql'), 'utf8'));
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
      { DB: db, NOTICE_EXECUTOR_TOKEN: key, NOTICE_BATCH_TOKEN: batchKey },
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
    [6, 5, 4, 3, 2, 1].map((n) => ({ ...item(n), registeredAt: '2026-12-29' })),
    now,
    0,
  );
  const jobs = await Promise.all(Array.from({ length: 6 }, () => next()));
  assert.deepEqual(
    jobs.map((j) => j?.id),
    [6, 5, 4, 3, 2, undefined],
  );
  await sync(db, [item(7), item(1), item(6)], now + 1, 6);
  assert.equal((await next())?.id, 7);
  assert.equal((await next())?.id, 1);
  assert.equal(await next(), null);
});

test('a committed notice is claimable before batch completion; competing deliveries and retries preserve its lease', async (t) => {
  const { send, next, sqlite } = fixture(t);
  const receipt = { observedAt: now, notices: [item(42)] };
  assert.equal((await send('ingest', receipt)).status, 401);
  assert.equal((await send('updates', undefined, batchKey)).status, 401);
  for (const notices of [
    [],
    [item(42), item(42)],
    [{ ...item(42), boardId: 14 }],
    [{ ...item(42), boardId: 9 }],
    [item(42), { ...item(43), boardId: 7 }],
    [{ ...item(42), registeredAt: '2026-12-28' }],
    [{ ...item(42), url: 'https://example.org' }],
  ])
    assert.equal((await send('ingest', { ...receipt, notices }, batchKey)).status, 400);
  for (const observedAt of [now - 3_600_001, now + 60_001])
    assert.equal((await send('ingest', { ...receipt, observedAt }, batchKey)).status, 409);
  assert.equal(await next(), null);
  const deliveries = await Promise.all([send('ingest', receipt, batchKey), send('ingest', receipt, batchKey)]);
  assert.deepEqual(
    deliveries.map((r) => r.status),
    [200, 200],
  );
  assert.equal((await send('sync')).status, 409);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  assert.deepEqual(await (await send('updates')).json(), { pending: true });
  const job = (await next())!;
  assert.equal(job.id, 42);
  await send('ingest', { ...receipt, notices: [{ ...item(42), title: '지연된 수집 결과' }] }, batchKey);
  assert.equal(await next(), null);
  assert.equal(sqlite.prepare('SELECT run_id FROM notice_translations').get()!.run_id, job.runId);
  assert.equal(sqlite.prepare('SELECT title FROM notice_summaries').get()!.title, job.title);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, null);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_batch').get()!.n, 0);
});

test('committed private board notices wait in the existing summary queue', async (t) => {
  const { next, send, sqlite } = fixture(t);
  for (const boardId of [8, 12, 13]) {
    const receipt = { observedAt: now, notices: [{ ...item(50 + boardId), boardId }] };
    assert.equal((await send('ingest', receipt, batchKey)).status, 200);
  }
  assert.deepEqual(
    (await Promise.all([next(), next(), next(), next()])).map((job) => job?.boardId).sort(),
    [undefined, 8, 12, 13].sort(),
  );
  assert.equal(sqlite.prepare("SELECT count(*) n FROM notice_summaries WHERE status='WAIT'").get()!.n, 3);
});

test('a midnight recovery finds missed and non-portal registrations, excludes the archive and keeps the daily cursor', async (t) => {
  const { db, next, send, sqlite } = fixture(t);
  await sync(db, [], now - 150_000, 40);
  const previousDay = { ...item(41), registeredAt: '2026-12-29' };
  const queued = await send('ingest', { observedAt: now - 120_000, notices: [previousDay] }, batchKey);
  assert.equal(queued.status, 200);
  const fresh = { ...item(42), boardId: 13 };
  const list = async (page: number) => ({
    notices: (page === 1
      ? [fresh, previousDay]
      : [
          { ...item(39), boardId: 8, registeredAt: '2026-12-29' },
          { ...item(36), registeredAt: '2026-12-01' },
        ]
    ).map((entry) => ({ ...entry, updatedAt: '2026-12-30' })),
    hasMore: page === 1,
  });
  await discoverNotices(db, now, list);
  await discoverNotices(db, now + 60_000, list);
  assert.deepEqual(
    (await Promise.all([next(), next(), next(), next()])).map((job) => job?.id),
    [42, 41, 39, undefined],
  );
  assert.equal(sqlite.prepare('SELECT latest FROM notice_feed').get()!.latest, 40);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, now - 150_000);
  await discoverNotices(db, now + 120_000, async () => ({
    notices: [{ ...fresh, title: '정정 안내', updatedAt: '2026-12-30' }],
    hasMore: false,
  }));
  assert.equal((await next())?.title, '정정 안내');
  assert.equal(await next(), null);
});

test('minute runs summarize and translate once, leave daily news alone and recheck edits without billing unchanged content', async (t) => {
  const { db, send, sqlite } = fixture(t);
  const receipt = { observedAt: now, notices: [item(42)] };
  const request = async (path: string) => (await send(path)).json();
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      articles: [
        {
          id: 42,
          board_id: 5,
          title: '공지 42',
          registered_at: '2026-12-30',
          updated_at: '2026-12-30',
          hit: Date.now(),
        },
      ],
      current_page: 1,
      total_page: 1,
      current_count: 1,
      total_count: 1,
    }),
  );
  let calls = 0;
  let executors = 0;
  let metrics = 0;
  const tick = () =>
    runQueue(
      ['--notices'],
      request,
      async (month, daily) => {
        assert.equal(month, undefined);
        assert.equal(daily, undefined);
        executors++;
        return executeOne(
          db,
          null,
          async (prompt, record) => {
            calls++;
            record(usage);
            return prompt.user.includes('texts')
              ? JSON.stringify(['Notice 42', 'Enroll in the course.', 'Please enroll in the course.'])
              : JSON.stringify({ items: [{ icon_key: 'ACTION', text: '교육을 신청해 주세요.' }] });
          },
          source,
        );
      },
      async () => {
        metrics++;
      },
    );
  await send('ingest', receipt, batchKey);
  await tick();
  assert.equal(calls, 2);
  assert.equal(sqlite.prepare('SELECT title_en FROM notice_translations').get()!.title_en, 'Notice 42');
  assert.equal(sqlite.prepare('SELECT status FROM notice_summaries').get()!.status, 'SUCCESS');
  await send('ingest', receipt, batchKey);
  await tick();
  assert.equal(metrics, 1);
  assert.equal(executors, 2);
  const later = now + 600_000;
  t.mock.method(Date, 'now', () => later);
  const report = {
    date: '2026-12-30',
    finishedAt: later,
    views: [{ boardId: 5, post: 37788, title: '공지 42', hit: 10 }],
  };
  await send('batch', report, batchKey);
  await tick();
  await send('batch', report, batchKey);
  await tick();
  assert.equal(metrics, 2);
  assert.equal(calls, 2);
  assert.equal(sqlite.prepare('SELECT verified_at FROM notice_translations').get()!.verified_at, later);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_daily').get()!.n, 0);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, null);
});

test('batch notifications are write-only, validated and ordered; yesterday cannot trigger a new edition', async (t) => {
  const { send, sqlite, db } = fixture(t);
  const view = { boardId: 5, post: 101, title: '학교 소식', hit: 123 };
  const report = { date: '2026-12-30', finishedAt: now, views: [view] };
  assert.equal((await send('sync')).status, 409);
  assert.equal((await send('batch', report)).status, 401);
  for (const path of ['sync', 'state', 'backfill/2026-12', 'batch/2026-12']) {
    assert.equal((await send(path, undefined, batchKey)).status, 401);
  }
  for (const invalid of [
    { ...report, views: [{ ...view, boardId: 9 }] },
    { ...report, views: [{ ...view, hit: -1 }] },
    { ...report, views: [view, { ...view, hit: 77 }] },
    { ...report, views: [{ ...view, url: 'https://example.org/' }] },
  ])
    assert.equal((await send('batch', invalid, batchKey)).status, 400);
  assert.equal((await send('batch', { ...report, date: '2026-12-29' }, batchKey)).status, 409);
  assert.equal((await send('batch', { ...report, finishedAt: now + 120_000 }, batchKey)).status, 409);
  assert.equal((await send('batch', { ...report, extra: 'x'.repeat(256 * 1024) }, batchKey)).status, 413);
  assert.equal((await send('batch', report, batchKey)).status, 200);
  for (const finishedAt of [now, now - 1]) {
    assert.equal((await send('batch', { ...report, finishedAt, views: [] }, batchKey)).status, 200);
  }
  const request = { date: report.date, syncedAt: now };
  await sync(db, [item(1)], now, 0);
  assert.deepEqual(await collectedViews(db, request), [view]);
  const newer = { ...report, finishedAt: now + 1, views: [{ ...view, hit: 999 }] };
  t.mock.method(Date, 'now', () => newer.finishedAt);
  assert.equal((await send('batch', newer, batchKey)).status, 200);
  assert.deepEqual(await collectedViews(db, request), [view]);
  await sync(db, [item(1)], newer.finishedAt, 1);
  assert.deepEqual(await collectedViews(db, { date: report.date, syncedAt: newer.finishedAt }), newer.views);
  assert.equal(await collectedViews(db, request), null);
  assert.equal(await collectedViews(db, { ...request, syncedAt: now - 1 }), null);
  assert.equal(await collectedViews(db, { ...request, date: '2026-12-31' }), null);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_ai_usage').get()!.n, 0);
  t.mock.method(Date, 'now', () => now + 86_400_000);
  assert.equal((await send('sync')).status, 409);
  assert.equal((await send('batch', report, batchKey)).status, 409);
  const empty = { date: '2026-12-31', finishedAt: Date.now(), views: [] };
  assert.equal((await send('batch', empty, batchKey)).status, 200);
  await sync(db, [], Date.now(), 1);
  assert.deepEqual(await collectedViews(db, { date: empty.date, syncedAt: Date.now() }), []);
});

test('the completed batch feeds the whole public day, reusing translations and ignoring KOIN combined hits', async (t) => {
  const { db, send, sqlite, next } = fixture(t);
  const date = '2026-12-30';
  const views = Array.from({ length: 7 }, (_, i) => ({
    boardId: 5,
    post: 101 + i,
    title: `공지 ${i + 1}`,
    hit: 7 - i,
  }));
  const articles = views.map(({ title }, i) => ({
    id: i + 1,
    board_id: 5,
    title,
    registered_at: date,
    updated_at: date,
    hit: i * 500,
  }));
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      articles,
      current_page: 1,
      total_page: 1,
      current_count: articles.length,
      total_count: articles.length,
    }),
  );
  assert.equal((await send('batch', { date, finishedAt: now, views }, batchKey)).status, 200);
  const synced = await (await send('sync')).json<{ daily: { date: string; syncedAt: number } }>();
  assert.deepEqual(synced.daily, { date, syncedAt: now });
  const load = async ({ id }: { id: number }) => ({
    ...(await source()),
    articleId: id,
    title: `공지 ${id}`,
    portalNum: 100 + id,
    existing: [{ icon: 'x', text: '교육에 참여해 주세요.' }],
  });
  for (let i = 0; i < articles.length; i++) {
    const result = await executeOne(
      db,
      null,
      async (prompt, record) => {
        record(usage);
        const [title] = JSON.parse(prompt.user).texts as string[];
        return JSON.stringify([title!.replace('공지', 'Notice'), 'Attend the course.', 'Please enroll in the course.']);
      },
      load,
    );
    assert.equal(result.status, 'SUCCESS');
  }
  assert.equal(await next(), null);
  const batch = await collectedViews(db, synced.daily);
  assert.ok(batch);
  const result = await publishDaily(db, { ...synced.daily, views: batch }, async (prompt, record) => {
    assert.deepEqual(
      JSON.parse(prompt.user).sources.map((row: { title: string }) => row.title),
      ['공지 1', '공지 2', '공지 3'],
    );
    record(usage);
    return JSON.stringify(story);
  });
  assert.equal(result.status, 'SUCCESS');
  t.mock.method(Date, 'now', () => now + 3_600_000);
  assert.equal((await send('sync')).status, 200);
  for (let i = 0; i < articles.length; i++) {
    const cached = await executeOne(db, null, async () => assert.fail('unchanged notice billed'), load);
    assert.equal(cached.status, 'SUCCESS');
    assert.equal(cached.calls, 0);
  }
  assert.equal(sqlite.prepare('SELECT sum(calls) n FROM notice_ai_usage').get()!.n, 8);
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

test('a withdrawn notice cannot complete a stale lease or be claimed again after a time-out', async (t) => {
  const { db, next, sqlite } = fixture(t);
  await sync(db, [item(10), item(11)], now, 0);
  const job = (await next())!;
  await sync(db, [], now + 100, 11);
  assert.equal(
    await finish(
      db,
      job,
      { status: 'FAILED', failure: 'SOURCE', version: null, fingerprint: null, usage: [] },
      now + 200,
    ),
    false,
  );
  assert.equal(await next(now + 21 * 60_000), null);
  assert.equal(sqlite.prepare("SELECT count(*) n FROM notice_translations WHERE failure='UNLISTED'").get()!.n, 2);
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

test('yesterday’s interrupted feed finishes before a new page-one sync can publish today’s ranking', async (t) => {
  const { db, sqlite } = fixture(t);
  await sync(db, [item(1)], now, 0);
  const pageOf = (id: number, date: string, hasMore: boolean) => ({
    notices: [{ ...item(id), registeredAt: date, updatedAt: date }],
    hasMore,
  });
  const partial = await refreshFeed(db, now + 10, async (page) => pageOf(12 - page, '2026-12-30', true));
  assert.equal(partial.nextPage, 11);
  const tomorrow = now + 86_400_000;
  t.mock.method(Date, 'now', () => tomorrow);
  const pages: number[] = [];
  const list = async (page: number) => {
    pages.push(page);
    return page === 1 ? pageOf(12, '2026-12-31', false) : pageOf(1, '2026-12-30', false);
  };
  const resumed = await refreshFeed(db, tomorrow, list);
  assert.equal(resumed.nextPage, 1);
  assert.equal(resumed.daily, null);
  const today = await refreshFeed(db, tomorrow + 1, list);
  assert.deepEqual(today.daily, { date: '2026-12-31', syncedAt: tomorrow + 1 });
  assert.deepEqual(pages, [11, 1]);
  assert.equal(sqlite.prepare('SELECT latest FROM notice_feed').get()!.latest, 12);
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
  await sync(db, [item(40)], now + 1, 40);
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
    digests: 0,
    digest_tokens: 0,
    digest_estimate: 0,
    estimate: 49200,
    unpriced: 0,
  });
  const row = sqlite
    .prepare('SELECT summary_json,total_tokens FROM notice_summaries JOIN notice_summary_runs USING(article_id)')
    .get()!;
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
  bodyVersion: 'b'.repeat(64),
  portalNum: 37788,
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
  const verified = await executeOne(
    db,
    '2026-12',
    async () => assert.fail('head-only change billed Luna'),
    async () => ({ ...(await source()), version: 'a'.repeat(64) }),
  );
  assert.equal(verified.status, 'SUCCESS');
  assert.equal(
    sqlite.prepare('SELECT source_version FROM notice_translations WHERE article_id=42').get()!.source_version,
    'a'.repeat(64),
  );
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

test('a closed notice replaces cached and upstream invitations, then reuses the corrected result', async (t) => {
  const { db, sqlite } = fixture(t);
  const title = '[마감] 교육 신청';
  const notice = { ...item(42), title };
  const existing = [{ icon: 'x', text: '교육을 신청해 주세요.' }];
  const load = async () => ({ ...(await source()), title, existing });
  const { fingerprint, version, bodyVersion } = await load();
  await sync(db, [notice], now, 0);
  sqlite
    .prepare(`UPDATE notice_summaries SET status='SUCCESS',source_fingerprint=?,summary_json=?`)
    .run(fingerprint, JSON.stringify(existing));
  sqlite
    .prepare(
      `UPDATE notice_translations SET status='SUCCESS',title_en='Closed',source_version=?,body_version=?,source_fingerprint=?`,
    )
    .run(version, bodyVersion, fingerprint);
  const corrected = await executeOne(
    db,
    null,
    async (prompt, record) => {
      record(usage);
      if (prompt.user.includes('texts'))
        return JSON.stringify(['Registration is closed.', 'Please register for the course.']);
      return JSON.stringify({ items: [{ icon_key: 'NOTICE', text: '교육 신청이 마감되었습니다.' }] });
    },
    load,
  );
  assert.equal(corrected.status, 'SUCCESS');
  const stored = sqlite.prepare('SELECT summary_json FROM notice_summaries WHERE article_id=42').get()!;
  assert.equal(JSON.parse(String(stored.summary_json))[0].text, '교육 신청이 마감되었습니다.');
  await sync(db, [notice], now + 1, 42, true);
  const verified = await executeOne(db, '2026-12', async () => assert.fail('corrected notice billed twice'), load);
  assert.equal(verified.status, 'SUCCESS');
});

test('a previously skipped full strike can publish the title status without replaying cancelled instructions', async (t) => {
  const { db, sqlite } = fixture(t);
  const title = '(마감) 교육 모집';
  const notice = { ...item(42), title };
  const snapshot = await source();
  await sync(db, [notice], now, 0);
  sqlite.prepare(`UPDATE notice_summaries SET status='SKIPPED',source_fingerprint=?`).run(snapshot.fingerprint);
  sqlite
    .prepare(`UPDATE notice_translations SET status='SUCCESS',title_en='Recruiting',body_version=?,source_version=?`)
    .run(snapshot.bodyVersion, snapshot.version);
  const result = await executeOne(
    db,
    null,
    async (prompt, record) => {
      record(usage);
      if (prompt.user.includes('texts'))
        return JSON.stringify(['Training applications closed', 'Applications have closed.', 'Apply now.']);
      assert.doesNotMatch(prompt.user, /지금 신청/);
      return JSON.stringify({ items: [{ icon_key: 'NOTICE', text: '교육 모집이 마감되었습니다.' }] });
    },
    async () => ({
      ...snapshot,
      title,
      contentText: '',
      html: '<p><strike>지금 신청하세요.</strike></p>',
      struckOnly: true,
      existing: [{ icon: 'x', text: '지금 신청하세요.' }],
    }),
  );
  assert.equal(result.status, 'SUCCESS');
  assert.equal(result.summary, 'SUCCESS');
  const row = sqlite
    .prepare('SELECT s.summary_json,t.content_en FROM notice_summaries s JOIN notice_translations t USING(article_id)')
    .get()!;
  assert.match(String(row.summary_json), /교육 모집이 마감되었습니다/);
  assert.equal(row.content_en, '<p><del>Apply now.</del></p>');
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

const story = {
  title: '수강 신청과 도서관 이용 안내',
  body: '학교가 수강 신청 일정을 안내했습니다. 도서관을 이용할 학생들은 변경된 운영 시간도 확인하시기 바랍니다.',
  titleEn: 'Course registration and library hours',
  bodyEn: 'The university announced registration dates and asked students to check the revised library hours.',
};

async function dailyFixture(t: TestContext) {
  const f = fixture(t);
  const notices = [1, 2, 3, 4, 5].map((id) => ({ ...item(id), title: `[교내활동] 공지 ${id}` }));
  const snapshot = await refreshFeed(f.db, now, async () => ({
    notices: notices.map((row) => ({ ...row, updatedAt: row.registeredAt })),
    hasMore: false,
  }));
  assert.deepEqual(snapshot.daily, { date: '2026-12-30', syncedAt: now });
  for (const { id } of notices) {
    f.sqlite
      .prepare(`UPDATE notice_summaries SET portal_num=?,status='SUCCESS',summary_json=?,source_fingerprint=?,hit=?
      WHERE article_id=?`)
      .run(
        id + 100,
        JSON.stringify([{ icon: 'x', text: '수강 신청 일정과 도서관 이용 안내입니다.' }]),
        'f'.repeat(64),
        id * 1000,
        id,
      );
    f.sqlite
      .prepare(`UPDATE notice_translations SET status='SUCCESS',title_en=?,body_version=?,source_fingerprint=?,verified_at=?
      WHERE article_id=?`)
      .run(`Notice ${id}`, 'b'.repeat(64), 'f'.repeat(64), now, id);
  }
  const report: PortalReport = {
    date: '2026-12-30',
    syncedAt: now,
    views: [100, 200, 200, 0].map((hit, i) => ({ post: 101 + i, hit, boardId: 5, title: `공지 ${i + 1}` })),
  };
  return { ...f, report, notices };
}

test('only the evening run can publish after draining; concurrent runs, late notices and midnight cannot republish', async (t) => {
  const { db, sqlite, report, send } = await dailyFixture(t);
  const evening = Date.parse('2026-12-30T18:30:00+09:00');
  let clock = evening - 1;
  t.mock.method(Date, 'now', () => clock);
  const early = await worker.fetch(
    new Request('https://unit.test/daily', {
      headers: { Authorization: `Bearer ${key}`, Upgrade: 'websocket' },
    }),
    { DB: db, NOTICE_EXECUTOR_TOKEN: key, NOTICE_BATCH_TOKEN: batchKey },
  );
  assert.equal(early.status, 409);
  let calls = 0;
  const run = () => {
    let drained = false;
    return runQueue(
      ['--daily'],
      async (path) => {
        assert.equal(path, 'sync');
        return { nextPage: null, daily: { date: report.date, syncedAt: report.syncedAt } };
      },
      async (_month, daily) => {
        if (!daily) {
          drained = true;
          return { status: 'idle' };
        }
        assert.ok(drained);
        return publishDaily(db, { ...daily, views: report.views }, async (_prompt, record) => {
          calls++;
          record(usage);
          return JSON.stringify(story);
        });
      },
      async () => {
        assert.ok(drained);
      },
    );
  };
  await assert.rejects(run(), /not due/);
  clock = evening;
  await Promise.all([run(), run()]);
  assert.equal(calls, 1);
  const edition = sqlite.prepare('SELECT source_key,title,checked_at FROM notice_daily').get();
  clock += 3 * 3_600_000;
  const delivery = await send('ingest', { observedAt: clock, notices: [item(42)] }, batchKey);
  assert.equal(delivery.status, 200);
  assert.equal((await claimNext(db, clock, null))?.id, 42);
  await run();
  assert.deepEqual(sqlite.prepare('SELECT source_key,title,checked_at FROM notice_daily').get(), edition);
  clock = Date.parse('2026-12-31T00:00:00+09:00');
  await assert.rejects(run(), /not due/);
  assert.equal(calls, 1);
});

test('one KST edition freezes the portal ranking even if later hits or the leaders change', async (t) => {
  const { db, sqlite, send, report } = await dailyFixture(t);
  report.views.push({ boardId: 6, post: 105, hit: 50000, title: '공지 5' });
  const first = await publishDaily(db, report, async (prompt, record) => {
    assert.deepEqual(
      JSON.parse(prompt.user).sources.map((row: { title: string }) => row.title),
      ['[교내활동] 공지 3', '[교내활동] 공지 2', '[교내활동] 공지 1'],
    );
    record(usage);
    return JSON.stringify(story);
  });
  assert.equal(first.status, 'SUCCESS');
  const cannotRewrite = async () => assert.fail('published date billed twice');
  report.views[0]!.hit = 999;
  assert.equal((await publishDaily(db, report, cannotRewrite)).status, 'idle');
  report.views[3]!.hit = 1000;
  assert.equal((await publishDaily(db, report, cannotRewrite)).status, 'idle');
  await publishDaily(db, { ...report, views: [] }, cannotRewrite);
  assert.equal(sqlite.prepare('SELECT hit FROM notice_summaries WHERE article_id=1').get()!.hit, 100);
  const article = sqlite.prepare('SELECT title,checked_at FROM notice_daily').get()!;
  assert.equal(article.title, story.title);
  assert.equal(article.checked_at, now);
  const metrics = await (await send('state')).json<{ today: Record<string, number> }>();
  assert.equal(metrics.today.digest_tokens, 120);
  assert.equal(metrics.today.digests, 1);
  assert.equal(metrics.today.translation_tokens, 0);
  assert.equal(metrics.today.digest_estimate, 16400);
  assert.equal(metrics.today.calls, 1);
});

test('same-title correction queues the source before publication; a head-only change renews the version', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  const later = now + 3_600_000;
  t.mock.method(Date, 'now', () => later);
  await sync(db, notices, later, 5);
  const nextSource = async () => ({ ...(await source()), articleId: 1, portalNum: 101, title: notices[0]!.title });
  const single = { ...report, syncedAt: later, views: report.views.slice(0, 1) };
  await publishDaily(
    db,
    single,
    async () => assert.fail('stale article published'),
    async () => ({ ...(await nextSource()), bodyVersion: 'd'.repeat(64), fingerprint: 'a'.repeat(64) }),
  );
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_daily').get()!.n, 0);
  assert.equal(
    sqlite.prepare('SELECT summary_json FROM notice_summaries WHERE article_id=1').get()!.summary_json,
    null,
  );
  assert.equal((await claimNext(db, later, null))?.id, 1);
  const published = await publishDaily(
    db,
    { ...single, views: report.views.slice(1, 2) },
    async (_prompt, record) => {
      record(usage);
      return JSON.stringify(story);
    },
    async () => ({ ...(await nextSource()), articleId: 2, portalNum: 102, title: notices[1]!.title }),
  );
  assert.equal(published.status, 'SUCCESS');
  assert.equal(
    sqlite.prepare('SELECT source_version FROM notice_translations WHERE article_id=2').get()!.source_version,
    'e'.repeat(64),
  );
});

test('the live window keeps every citation from the last published date across a busy new day', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  const infer = async (_prompt: unknown, record: (u: typeof usage) => void) => {
    record(usage);
    return JSON.stringify(story);
  };
  await publishDaily(db, report, infer);
  const tomorrow = now + 86_400_000;
  t.mock.method(Date, 'now', () => tomorrow);
  const fresh = Array.from({ length: 50 }, (_, i) => ({ ...item(55 - i), registeredAt: '2026-12-31' }));
  await refreshFeed(db, tomorrow, async (page) => ({
    notices: (page === 1 ? fresh : notices).map((row) => ({ ...row, updatedAt: row.registeredAt })),
    hasMore: page === 1,
  }));
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_summaries WHERE listed_at=?').get(tomorrow)!.n, 55);
  assert.equal((await publishDaily(db, report, async () => assert.fail('yesterday'))).status, 'idle');
  const next = {
    ...report,
    syncedAt: tomorrow,
    date: '2026-12-31',
    views: [{ boardId: 5 as const, post: 155, hit: 3, title: '공지 55' }],
  };
  assert.equal((await publishDaily(db, next, async () => assert.fail('no pending source'))).status, 'idle');
  sqlite.exec(`UPDATE notice_summaries SET status='SUCCESS', portal_num=155, source_fingerprint='f',
    summary_json='[{"icon":"x","text":"수강 신청"}]' WHERE article_id=55;
    UPDATE notice_translations SET status='SUCCESS', title_en='Course registration', body_version='b',
    verified_at=${tomorrow},source_fingerprint='f' WHERE article_id=55`);
  assert.equal((await publishDaily(db, next, infer)).status, 'SUCCESS');
  assert.deepEqual(
    sqlite
      .prepare('SELECT day FROM notice_daily_runs ORDER BY day')
      .all()
      .map((row) => row.day),
    ['2026-12-30', '2026-12-31'],
  );
});

test('backfill keeps a published citation through formatting changes but not a changed registration link', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  sqlite
    .prepare(`UPDATE notice_translations SET content_en=?,source_version=?`)
    .run('<p><a href="https://school.test/enroll">Enroll</a></p>', 'e'.repeat(64));
  await sync(db, notices.slice(0, 2), now + 1, 5, true);
  for (let i = 0; i < 2; i++) {
    const result = await executeOne(
      db,
      '2026-12',
      async (_prompt, record) => {
        record(usage);
        return JSON.stringify(['Course registration notice.', 'Enroll']);
      },
      async ({ id }) => ({
        ...(await source()),
        articleId: id,
        title: notices[id - 1]!.title,
        bodyVersion: 'c'.repeat(64),
        portalNum: 100 + id,
        html: `<p><a href="https://school.test/${id === 1 ? 'enroll' : 'changed'}">등록</a></p>`,
      }),
    );
    assert.equal(result.status, 'SUCCESS');
    assert.equal(result.summary, 'CACHED');
  }
  const edition = sqlite.prepare('SELECT title,source_key FROM notice_daily').get()!;
  assert.equal(edition.title, story.title);
  const pins = JSON.parse(String(edition.source_key));
  assert.equal(pins[0].version, 'c'.repeat(64));
  assert.equal(pins[1].version, 'b'.repeat(64));
  assert.equal(pins[2].version, 'b'.repeat(64));
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_daily_runs').get()!.n, 1);
});

test('with no new edition, a same-title correction to a retained citation invalidates the old body', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  const tomorrow = now + 86_400_000;
  t.mock.method(Date, 'now', () => tomorrow);
  const feed = await refreshFeed(db, tomorrow, async () => ({
    notices: notices.map((row) => ({ ...row, updatedAt: row.registeredAt })),
    hasMore: false,
  }));
  assert.equal(feed.daily, null);
  const checked: number[] = [];
  for (let i = 0; i < 3; i++) {
    const result = await executeOne(
      db,
      null,
      async (_prompt, record) => {
        record(usage);
        return JSON.stringify(['Notice 2', 'Attend the course.', 'Please enroll in the course.']);
      },
      async ({ id }) => {
        checked.push(id);
        const original = await source();
        return {
          ...original,
          articleId: id,
          portalNum: 100 + id,
          title: notices[id - 1]!.title,
          bodyVersion: id === 2 ? 'd'.repeat(64) : original.bodyVersion,
          fingerprint: id === 2 ? 'a'.repeat(64) : original.fingerprint,
          existing: [{ icon: 'x', text: '교육에 참여해 주세요.' }],
        };
      },
    );
    assert.equal(result.status, 'SUCCESS');
  }
  assert.deepEqual(checked.sort(), [1, 2, 3]);
  assert.equal(await claimNext(db, tomorrow, null), null);
  const matching = sqlite
    .prepare(`SELECT count(*) n FROM notice_daily d JOIN json_each(d.source_key) j
    JOIN notice_translations t ON t.article_id=j.value->>'$.id' AND t.body_version=j.value->>'$.version'`)
    .get()!;
  assert.equal(matching.n, 2);
  assert.equal(sqlite.prepare('SELECT sum(calls) n FROM notice_daily_runs').get()!.n, 1);
});

test('no batch: withdrawal hides the retained issue without advancing the cursor or spending tokens', async (t) => {
  const { db, sqlite, report, send } = await dailyFixture(t);
  await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  t.mock.method(Date, 'now', () => now + 86_400_000);
  t.mock.method(globalThis, 'fetch', async () =>
    Response.json({
      articles: [],
      current_page: 1,
      total_page: 0,
      current_count: 0,
      total_count: 0,
    }),
  );
  assert.equal((await send('sync')).status, 409);
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, null);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, now);
  assert.equal(sqlite.prepare('SELECT sum(calls) n FROM notice_ai_usage').get()!.n, 1);
});

test('missing batch checks continue past page ten and never mistake a failed response for a withdrawal', async (t) => {
  const { db, sqlite, report, notices, send } = await dailyFixture(t);
  await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  const tomorrow = now + 86_400_000;
  t.mock.method(Date, 'now', () => tomorrow);
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }));
  const missing = await send('sync');
  assert.equal(missing.status, 409);
  assert.deepEqual(await missing.json(), { error: 'batch-not-ready' });
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, now);
  const list = async (page: number) => ({
    notices: (page === 11 ? notices : [item(100 - page)]).map((row) => ({ ...row, updatedAt: row.registeredAt })),
    hasMore: page < 12,
  });
  await checkRetainedEdition(db, tomorrow, list, async ({ id }) => ({
    ...(await source()),
    articleId: id,
    portalNum: id + 100,
    title: notices[id - 1]!.title,
  }));
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, now);
  await checkRetainedEdition(
    db,
    tomorrow + 1,
    async (page) => {
      const response = await list(page);
      return { ...response, notices: response.notices.filter((entry) => entry.id !== 2) };
    },
    async () => assert.fail('missing citation cannot be revalidated'),
  );
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, null);
});

test('no batch: a failed lookup preserves the issue, but a confirmed same-title edit hides the citation', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  const tomorrow = now + 86_400_000;
  await assert.rejects(
    checkRetainedEdition(db, tomorrow, async () => {
      throw new Error('source unavailable');
    }),
    /unavailable/,
  );
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, now);
  await checkRetainedEdition(
    db,
    tomorrow,
    async () => ({
      notices: notices.map((row) => ({ ...row, updatedAt: row.registeredAt })),
      hasMore: false,
    }),
    async ({ id }) => ({
      ...(await source()),
      articleId: id,
      title: notices[id - 1]!.title,
      portalNum: id + 100,
      bodyVersion: (id === 2 ? 'a' : 'b').repeat(64),
    }),
  );
  assert.equal(sqlite.prepare('SELECT status FROM notice_translations WHERE article_id=2').get()!.status, 'WAIT');
  assert.equal(sqlite.prepare('SELECT status FROM notice_translations WHERE article_id=1').get()!.status, 'SUCCESS');
  assert.equal(sqlite.prepare('SELECT sum(calls) n FROM notice_ai_usage').get()!.n, 1);
});

test('slow revalidation leaves the previous translation public without allowing a second verifier', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  await publishDaily(db, { ...report, views: report.views.slice(0, 1) }, async (_prompt, record) => {
    record(usage);
    return JSON.stringify(story);
  });
  const tomorrow = now + 86_400_000;
  t.mock.method(Date, 'now', () => tomorrow);
  await refreshFeed(db, tomorrow, async () => ({
    notices: notices.map((row) => ({ ...row, updatedAt: row.registeredAt })),
    hasMore: false,
  }));
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const recheck = executeOne(
    db,
    null,
    async () => assert.fail('unchanged notice billed'),
    async ({ id }) => {
      started.resolve();
      await gate.promise;
      return { ...(await source()), articleId: id, title: notices[id - 1]!.title, portalNum: id + 100 };
    },
  );
  await started.promise;
  assert.equal(
    sqlite.prepare("SELECT title_en FROM notice_translations WHERE article_id=1 AND status='SUCCESS'").get()!.title_en,
    'Notice 1',
  );
  assert.equal(await claimNext(db, tomorrow, null), null);
  gate.resolve();
  assert.equal((await recheck).status, 'SUCCESS');
  assert.equal(
    sqlite.prepare('SELECT verified_at FROM notice_translations WHERE article_id=1').get()!.verified_at,
    tomorrow,
  );
});

test('a resumed feed can commit its original timestamp once the real publication lease has expired', async (t) => {
  const { db, sqlite, notices } = await dailyFixture(t);
  const started = now + 1000;
  sqlite
    .prepare(`INSERT INTO notice_daily(day,source_key,run_id,ready_at)
    VALUES('2026-12-30','[]','abandoned',?)`)
    .run(now + 300_550);
  sqlite
    .prepare('INSERT INTO notice_feed_pages(next_page,started_at,rows_json) VALUES(11,?,?)')
    .run(started, JSON.stringify(notices));
  const lastPage = async () => ({ notices: [], hasMore: false });
  await assert.rejects(refreshFeed(db, started, lastPage), /NOTICE_PUBLICATION_IN_PROGRESS/);
  const resumed = now + 300_551;
  t.mock.method(Date, 'now', () => resumed);
  const result = await refreshFeed(db, resumed, lastPage);
  assert.equal(result.daily?.syncedAt, started);
  assert.equal(sqlite.prepare('SELECT count(*) n FROM notice_feed_pages').get()!.n, 0);
});

test('parallel or late digest jobs cannot double bill, replace a newer snapshot or expose unverified data', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  const { promise, resolve } = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const slow = publishDaily(db, report, async (_prompt, record) => {
    started.resolve();
    await promise;
    record(usage);
    return JSON.stringify(story);
  });
  await started.promise;
  const duplicate = await publishDaily(db, report, async () => assert.fail('concurrent inference'));
  assert.equal(duplicate.status, 'idle');
  await assert.rejects(sync(db, notices, now + 100, 5), /NOTICE_PUBLICATION_IN_PROGRESS/);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, now);
  assert.equal(sqlite.prepare('SELECT max(listed_at) latest FROM notice_summaries').get()!.latest, now);
  resolve();
  assert.equal((await slow).status, 'SUCCESS');
  assert.equal(sqlite.prepare('SELECT title FROM notice_daily').get()!.title, story.title);
  assert.equal(sqlite.prepare('SELECT sum(calls) n FROM notice_daily_runs').get()!.n, 1);
  await sync(db, notices, now + 200, 5);
  assert.equal(sqlite.prepare('SELECT synced FROM notice_feed').get()!.synced, now + 200);
  assert.equal((await publishDaily(db, report, async () => assert.fail('old snapshot'))).status, 'idle');
});

test('an abandoned lease releases the feed, but a late result is billed as failed, not published', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  const outcome = await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    const later = now + 6 * 60_000;
    t.mock.method(Date, 'now', () => later);
    await sync(db, notices, later, 5);
    return JSON.stringify(story);
  });
  assert.equal(outcome.status, 'FAILED');
  assert.equal(sqlite.prepare('SELECT title FROM notice_daily').get()!.title, null);
  const row = sqlite.prepare('SELECT status,failure,total_tokens FROM notice_daily_runs').get()!;
  assert.deepEqual([row.status, row.failure, row.total_tokens], ['FAILED', 'SUPERSEDED', 120]);
  assert.equal(
    (await publishDaily(db, { ...report, syncedAt: Date.now() }, async () => assert.fail('double billing'))).status,
    'idle',
  );
});

test('failed daily prose is metered, never visible, and cannot spend more tokens that day', async (t) => {
  const { db, sqlite, report, notices } = await dailyFixture(t);
  const first = await publishDaily(db, report, async (_prompt, record) => {
    record(usage);
    return '{}';
  });
  assert.equal(first.status, 'FAILED');
  assert.equal(sqlite.prepare('SELECT checked_at FROM notice_daily').get()!.checked_at, null);
  const later = now + 5 * 60_000;
  t.mock.method(Date, 'now', () => later);
  await sync(db, notices, later, 5);
  const retry = await publishDaily(db, { ...report, syncedAt: later }, async () => assert.fail('second paid attempt'));
  assert.equal(retry.status, 'idle');
  assert.equal(sqlite.prepare('SELECT title FROM notice_daily').get()!.title, null);
  assert.equal(sqlite.prepare('SELECT sum(total_tokens) n FROM notice_ai_usage').get()!.n, 120);
});
