import { chmod, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { z } from 'zod';
import { BATCH_SIZE, modelRequest, monthKey, type TokenUsage } from './contract';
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
      if (name === 'estimate' || name === 'translation_estimate') {
        const metric = name === 'estimate' ? 'estimated_usd' : 'translation_estimated_usd';
        if (values.unpriced === 0) lines.push(`koin_notice_${period}_${metric} ${(count ?? 0) / 1e9}`);
      } else if (count !== null || !values.attempts) lines.push(`koin_notice_${period}_${name} ${count ?? 0}`);
    }
  }
  await writeFile(temp, lines.join('\n') + '\n', { mode: 0o644 });
  await chmod(temp, 0o644);
  await rename(temp, file);
}

async function execute(token: string, month?: string) {
  const socket = new WebSocket(`wss://${host}/execute${month ? `/${month}` : ''}`, {
    headers: { Authorization: `Bearer ${token}` },
    followRedirects: false,
    handshakeTimeout: 20_000,
    maxPayload: 256 * 1024,
  });
  const { promise, resolve, reject } = Promise.withResolvers<z.infer<typeof completed>['result']>();
  const timeout = setTimeout(() => socket.terminate(), 18 * 60_000);
  socket.on('open', () => socket.send('start'));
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
  if (process.argv[2] === '--status') {
    console.log(JSON.stringify(state.parse(await request('state'))));
    return;
  }
  const month =
    process.argv[2] === '--backfill' && process.argv.length === 4 ? monthKey.parse(process.argv[3]) : undefined;
  if (!month && process.argv.length !== 2) throw new Error('Usage: run [--status | --backfill YYYY-MM]');
  console.log(JSON.stringify(await request(month ? `backfill/${month}` : 'sync')));
  const limit = month ? 500 : BATCH_SIZE;
  let attempts = 0;
  const work = async () => {
    while (attempts++ < limit) {
      const result = await execute(token, month);
      if (result.status === 'idle') return;
      console.log(JSON.stringify(result));
    }
  };
  const results = await Promise.allSettled(Array.from({ length: month ? 3 : 1 }, work));
  const current = state.parse(await request('state'));
  await exportMetrics(current);
  console.log(JSON.stringify(current));
  for (const result of results) if (result.status === 'rejected') throw result.reason;
}

run().catch((error: unknown) => {
  console.error(
    'Notice job failed:',
    error instanceof z.ZodError ? 'invalid protocol' : error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
