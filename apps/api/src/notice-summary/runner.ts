import { chmod, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { BATCH_SIZE, claim, receipt, type Receipt } from './contract';
import { processNotice, snapshot } from './jobs';

const origin = 'https://koin-notice-summary.bcsdlab.workers.dev';
const pending = 'pending.json';
const count = z.int().nonnegative().nullable();
const state = z.object({
  latest: z.int().nonnegative(),
  synced: count,
  today: z.object({
    attempts: count,
    summaries: count,
    failures: count,
    skipped: count,
    calls: count,
    unmetered: count,
    input: count,
    cached: count,
    output: count,
    estimate: count,
    unpriced: count,
  }),
});

async function request(path: '/state' | '/sync' | '/claim' | '/result', payload?: unknown) {
  const token = (await readFile('executor.token', 'utf8')).trim();
  if (!/^[a-f0-9]{64}$/.test(token)) throw new Error('Invalid notice executor credential');
  const response = await fetch(origin + path, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: payload === undefined ? undefined : JSON.stringify(payload),
  });
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return response.json<unknown>();
}

async function acknowledge(result: Receipt) {
  const response = await request('/result', result);
  if (z.object({ saved: z.uuid() }).parse(response).saved !== result.runId)
    throw new Error('Mismatched notice receipt');
  await unlink(pending);
}

async function exportMetrics(current: z.infer<typeof state>) {
  const file = join(homedir(), '.local/share/butlerdash/textfile/koin-notice-summary.prom');
  const lines = [`koin_notice_sync_timestamp_seconds ${(current.synced ?? 0) / 1000}`];
  for (const [name, count] of Object.entries(current.today)) {
    if (name === 'estimate') {
      if (current.today.unpriced === 0) lines.push(`koin_notice_today_estimated_usd ${(count ?? 0) / 1e9}`);
    } else if (count !== null || !current.today.attempts) lines.push(`koin_notice_today_${name} ${count ?? 0}`);
  }
  await writeFile(`${file}.tmp`, lines.join('\n') + '\n', { mode: 0o644 });
  // The executor runs under umask 077; node_exporter reads only these aggregate counters as nobody.
  await chmod(`${file}.tmp`, 0o644);
  await rename(`${file}.tmp`, file);
}

async function run() {
  if (process.argv[2] === '--status') {
    console.log(JSON.stringify(state.parse(await request('/state'))));
    return;
  }
  if (process.argv.length !== 2) throw new Error('Expected no arguments or --status');
  const saved = await readFile(pending, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error;
    return null;
  });
  if (saved !== null) await acknowledge(receipt.parse(JSON.parse(saved)));
  const { latest } = state.parse(await request('/state'));
  const feed = await snapshot(latest, Date.now());
  if (z.object({ synced: z.int() }).parse(await request('/sync', feed)).synced !== feed.length)
    throw new Error('Incomplete notice sync');
  for (let i = 0; i < BATCH_SIZE; i++) {
    const { job } = z.object({ job: claim.nullable() }).parse(await request('/claim'));
    if (!job) break;
    const result = await processNotice(job);
    await writeFile(`${pending}.tmp`, JSON.stringify(result), { mode: 0o600, flush: true });
    await rename(`${pending}.tmp`, pending);
    await acknowledge(result);
    console.log(
      JSON.stringify({ id: job.id, status: result.status, failure: result.failure, calls: result.usage.length }),
    );
  }
  const current = state.parse(await request('/state'));
  await exportMetrics(current);
  console.log(JSON.stringify(current));
}

run().catch((error: unknown) => {
  console.error(
    'Notice job failed:',
    error instanceof z.ZodError ? 'invalid protocol' : error instanceof Error ? error.message : 'unknown error',
  );
  process.exitCode = 1;
});
