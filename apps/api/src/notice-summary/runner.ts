import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { z } from 'zod';
import { dailyRequest, isDailyDue, modelRequest, monthKey, type TokenUsage } from './contract';
import { complete } from './luna';
import { PosterError } from './poster';

const host = 'koin-notice-summary.bcsdlab.workers.dev';
const count = z.int().nonnegative().nullable();
const totals = z.object({
  attempts: count,
  summaries: count,
  translations: count,
  failures: count,
  skipped: count,
  calls: count,
  unmetered: count,
  input: count,
  cached: count,
  output: count,
  translation_tokens: count,
  translation_estimate: count,
  digests: count,
  digest_tokens: count,
  digest_estimate: count,
  estimate: count,
  unpriced: count,
});
const state = z.object({
  latest: z.int().nonnegative(),
  synced: count,
  today: totals,
  month: totals,
});
const completed = z.object({
  result: z.union([
    z.object({ status: z.literal('idle') }),
    z.object({ date: z.iso.date(), status: z.enum(['SUCCESS', 'FAILED']), calls: z.int().nonnegative() }),
    z.object({
      id: z.int().positive(),
      status: z.enum(['SUCCESS', 'FAILED', 'SKIPPED']),
      summary: z.string().max(16),
      failure: z.string().max(48).nullable(),
      calls: z.int().nonnegative(),
    }),
  ]),
});

async function exportMetrics(current: z.infer<typeof state>) {
  const file = join(homedir(), '.local/share/butlerdash/textfile/koin-notice-summary.prom');
  const temp = `${file}.${process.pid}.tmp`;
  const lines = [`koin_notice_sync_timestamp_seconds ${(current.synced ?? 0) / 1000}`];
  for (const period of ['today', 'month'] as const) {
    const values = current[period];
    for (const [name, count] of Object.entries(values)) {
      if (name === 'estimate' || name === 'translation_estimate' || name === 'digest_estimate') {
        const metric = name.replace(/estimate$/, 'estimated_usd');
        if (values.unpriced === 0) lines.push(`koin_notice_${period}_${metric} ${(count ?? 0) / 1e9}`);
      } else if (count !== null || !values.attempts) lines.push(`koin_notice_${period}_${name} ${count ?? 0}`);
    }
  }
  await writeFile(temp, lines.join('\n') + '\n', { mode: 0o644 });
  await chmod(temp, 0o644);
  await rename(temp, file);
}

async function execute(token: string, month?: string, daily?: z.infer<typeof dailyRequest>) {
  const path = daily ? 'daily' : month ? `execute/${month}` : 'execute';
  const socket = new WebSocket(`wss://${host}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    followRedirects: false,
    handshakeTimeout: 20_000,
    maxPayload: 256 * 1024,
  });
  const { promise, resolve, reject } = Promise.withResolvers<z.infer<typeof completed>['result']>();
  const timeout = setTimeout(() => socket.terminate(), 18 * 60_000);
  socket.on('open', () => socket.send(daily ? JSON.stringify(daily) : 'start'));
  socket.on('error', () => reject(new Error('Worker socket failed')));
  socket.on('close', (code) => reject(new Error(`Worker socket closed (${code})`)));
  let busy = false;
  socket.on('message', async (data) => {
    try {
      if (busy) throw new Error('Invalid turn');
      const value: unknown = JSON.parse(data.toString());
      const done = completed.safeParse(value);
      if (done.success) {
        resolve(done.data.result);
        return;
      }
      const { id, prompt } = modelRequest.parse(value);
      busy = true;
      let usage: TokenUsage | null = null;
      let content = null,
        posterError;
      try {
        content = await complete(prompt, (u) => {
          usage = u;
        });
      } catch (error) {
        if (error instanceof PosterError) posterError = error.message;
        else if (!(error instanceof Error && error.message.startsWith('Luna gateway '))) throw error;
      }
      busy = false;
      socket.send(JSON.stringify(posterError ? { id, posterError } : { id, usage, content }));
    } catch {
      reject(new Error('Invalid Worker message'));
    }
  });
  try {
    return await promise;
  } finally {
    clearTimeout(timeout);
    socket.close();
  }
}

async function run() {
  const token = (await readFile('executor.token', 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid notice executor credential');
  const request = async (path: string) => {
    const response = await fetch(`https://${host}/${path}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) throw new Error(`${path} returned ${response.status}`);
    return response.json<unknown>();
  };
  const metrics = async () => {
    const current = state.parse(await request('state'));
    if (process.argv[2] !== '--status') await exportMetrics(current);
    console.log(JSON.stringify(current));
  };
  if (process.argv.length === 3 && (process.argv[2] === '--status' || process.argv[2] === '--metrics'))
    return metrics();
  await runQueue(process.argv.slice(2), request, (month, daily) => execute(token, month, daily), metrics);
}

export async function runQueue(
  args: string[],
  request: (path: string) => Promise<unknown>,
  executeJob: (month?: string, daily?: z.infer<typeof dailyRequest>) => Promise<{ status: string }>,
  metrics: () => Promise<void>,
) {
  const [mode] = args;
  const month = mode === '--backfill' && args.length === 2 ? monthKey.parse(args[1]) : undefined;
  if (!month && (args.length !== 1 || (mode !== '--notices' && mode !== '--daily')))
    throw new Error('Usage: run --notices | --daily | --status | --metrics | --backfill YYYY-MM');
  let daily: z.infer<typeof dailyRequest> | null = null;
  if (month) {
    console.log(JSON.stringify(await request(`backfill/${month}`)));
  } else if (mode === '--notices') {
    const { pending } = z.strictObject({ pending: z.boolean() }).parse(await request('updates'));
    if (!pending) return;
  } else {
    if (!isDailyDue(Date.now())) throw new Error('Daily news is not due before 18:30 KST');
    const syncResult = z.object({ nextPage: z.int().positive().nullable(), daily: dailyRequest.nullable() });
    let page = 1;
    let recovered = false;
    for (;;) {
      const synced = syncResult.parse(await request('sync'));
      if (!synced.nextPage) {
        daily = synced.daily;
        break;
      }
      if (synced.nextPage === 1 && !recovered) recovered = true;
      else if (synced.nextPage <= page) throw new Error('Notice cursor did not advance');
      page = synced.nextPage;
    }
  }
  // A whole day can contain more than five notices. Never publish a partially drained ranking.
  const limit = 500;
  let attempts = 0;
  const work = async () => {
    while (attempts++ < limit) {
      const result = await executeJob(month);
      if (result.status === 'idle') return;
      console.log(JSON.stringify(result));
    }
  };
  try {
    const results = await Promise.allSettled(Array.from({ length: month ? 3 : 1 }, work));
    for (const result of results) if (result.status === 'rejected') throw result.reason;
    if (daily) {
      if (attempts > limit) throw new Error('Incomplete daily notice queue');
      const result = await executeJob(undefined, daily);
      console.log(JSON.stringify(result));
      if (result.status === 'FAILED') throw new Error('Daily notice publication failed');
    }
  } finally {
    await metrics();
  }
}

if (import.meta.main)
  run().catch((error: unknown) => {
    console.error(
      'Notice job failed:',
      error instanceof z.ZodError ? 'invalid protocol' : error instanceof Error ? error.message : 'unknown error',
    );
    process.exitCode = 1;
  });
