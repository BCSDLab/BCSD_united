import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { test, type TestContext } from 'node:test';
import { MODEL, claim, meter, type Receipt } from './contract';
import worker from './worker';

const key = 'a'.repeat(64);
const now = Date.parse('2026-12-29T15:01:00Z');
const item = (id: number, hit = id) => ({ id, boardId: 5, registeredAt: '2026-12-30', title: `공지 ${id}`, hit });
const usage = { inputTokens: 100, cachedInputTokens: 40, outputTokens: 20, totalTokens: 120 };
function fixture(t: TestContext) {
  t.mock.method(Date, 'now', () => now);
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(join(import.meta.dirname, '../../drizzle/0006_notice_summaries.sql'), 'utf8'));
  function prepare(sql: string, args: SQLInputValue[] = []) {
    const execute = () => ({ results: sqlite.prepare(sql).all(...args) });
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      execute,
      run: async () => execute(),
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
  const next = async () => claim.nullable().parse((await (await send('claim')).json<{ job: unknown }>()).job);
  return { sqlite, send, next };
}

test('rejects unrelated callers and private feeds; sync prioritizes recent notices and does not backfill the archive', async (t) => {
  const { send, next } = fixture(t);
  assert.equal((await send('sync', [item(1)], 'b'.repeat(64))).status, 401);
  assert.equal((await send('sync', [{ ...item(1), boardId: 14 }])).status, 400);
  assert.equal(await next(), null);
  assert.equal(
    (
      await send(
        'sync',
        [6, 5, 4, 3, 2, 1].map((n) => item(n)),
      )
    ).status,
    200,
  );
  const jobs = await Promise.all(Array.from({ length: 6 }, next));
  assert.deepEqual(
    jobs.map((j) => j?.id),
    [6, 5, 4, 3, 2, undefined],
  );
  await send('sync', [item(7), item(1, 500), item(6, 200)]);
  assert.equal((await next())?.id, 1);
  assert.equal((await next())?.id, 7);
  assert.equal(await next(), null);
});

test('one receipt stores all generation and correction usage once; changes in hits do not repeat inference', async (t) => {
  const { send, next, sqlite } = fixture(t);
  await send('sync', [item(40)]);
  const job = await next();
  const result: Receipt = {
    articleId: 40,
    runId: job!.runId,
    model: MODEL,
    status: 'SUCCESS',
    items: [{ icon: 'x', text: '수강 신청 안내' }],
    failure: null,
    fingerprint: 'f'.repeat(64),
    usage: [usage, usage],
  };
  assert.equal((await send('result', { ...result, model: 'untrusted' })).status, 400);
  assert.equal((await send('result', { ...result, runId: crypto.randomUUID() })).status, 409);
  assert.equal((await send('result', { ...result, usage: [{ ...usage, totalTokens: 1 }] })).status, 400);
  assert.equal((await send('result', result)).status, 200);
  assert.equal((await send('result', result)).status, 200);
  await send('sync', [item(40, 1234)]);
  assert.equal(await next(), null);
  assert.deepEqual((await (await send('state')).json<{ today: unknown }>()).today, {
    attempts: 1,
    summaries: 1,
    failures: 0,
    skipped: 0,
    calls: 2,
    unmetered: 0,
    input: 200,
    cached: 80,
    output: 40,
    estimate: 32800,
    unpriced: 0,
  });
  const row = sqlite
    .prepare(`SELECT hit,summary_json,total_tokens FROM notice_summaries JOIN notice_summary_runs USING(article_id)`)
    .get()!;
  assert.equal(row.hit, 1234);
  assert.equal(row.total_tokens, 240);
  assert.deepEqual(JSON.parse(String(row.summary_json)), result.items);
  await send('sync', [{ ...item(40), title: '정정 공지' }]);
  assert.equal((await next())?.title, '정정 공지');
  assert.equal(sqlite.prepare('SELECT summary_json FROM notice_summaries').get()!.summary_json, null);
});

test('retry backoff and lease recovery reject stale completion; unknown usage is not zero dollars', async (t) => {
  const { send, next } = fixture(t);
  await send('sync', [item(42)]);
  const job = await next();
  const result = {
    articleId: 42,
    runId: job!.runId,
    model: MODEL,
    status: 'FAILED',
    failure: 'INFERENCE',
    fingerprint: null,
    items: [],
    usage: [null],
  };
  t.mock.method(Date, 'now', () => now + 11 * 60_000);
  const replacement = await next();
  assert.notEqual(replacement?.runId, job?.runId);
  assert.equal((await send('result', result)).status, 409);
  assert.equal((await send('result', { ...result, runId: replacement!.runId })).status, 200);
  assert.equal(await next(), null);
  const { today } = await (await send('state')).json<{ today: Record<string, number | null> }>();
  assert.equal(today.unmetered, 1);
  assert.equal(today.estimate, null);
  assert.equal(today.input, null);
  assert.equal(meter([usage, null]).input, 100);
  assert.equal(meter([{ ...usage, cachedInputTokens: null }]).estimate, null);
  t.mock.method(Date, 'now', () => now + 22 * 60_000);
  const last = await next();
  assert.equal((await send('result', { ...result, runId: last!.runId })).status, 200);
  t.mock.method(Date, 'now', () => now + 86400_000);
  assert.equal(await next(), null);
  assert.equal((await (await send('state')).json<{ today: { attempts: number } }>()).today.attempts, 0);
});
