import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const platform =
  'data:text/javascript,' +
  encodeURIComponent('export class DurableObject { constructor(ctx,env) { this.ctx=ctx; this.env=env; } }');
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'cloudflare:workers') return { url: platform, shortCircuit: true };
    if (
      specifier.startsWith('./') &&
      context.parentURL?.includes('/apps/error-automation/src/') &&
      !specifier.endsWith('.ts')
    )
      return nextResolve(`${specifier}.ts`, context);
    return nextResolve(specifier, context);
  },
});
const { default: worker } = await import('../src/index.ts');
const { AutofixQueue } = await import('../src/queue.ts');

const historyToken = 'read-only-history-' + 'h'.repeat(40);
const monitorToken = 'read-only-monitor-' + 'm'.repeat(40);
const executorToken = 'executor-only-' + 'e'.repeat(40);

function routeHarness(read) {
  const calls = [];
  let forbidden = 0;
  const never = () => {
    forbidden++;
    throw new Error('Privileged operation must not run');
  };
  const env = {
    ENVIRONMENT: 'production',
    ERROR_HISTORY_TOKEN: historyToken,
    ERROR_MONITOR_TOKEN: monitorToken,
    AUTOFIX_EXECUTOR_ID: 'koin-rocky-umpc',
    AUTOFIX_EXECUTOR_TOKEN: executorToken,
    OMP_GATEWAY: { fetch: never },
    ERROR_ISSUES: { get: never, idFromName: never },
    AUTOFIX_QUEUE: {
      getByName() {
        return {
          async historySnapshot(now, limit) {
            calls.push(limit);
            if (read) return read(now, limit);
            return { version: 1, checkedAt: now, limit, total: 0, byStatus: {}, byKind: {}, jobs: [] };
          },
          monitorSnapshot: never,
          claim: never,
          enqueue: never,
        };
      },
    },
  };
  const request = (path = '/history', token = historyToken, method = 'GET') =>
    worker.fetch(
      new Request('https://automation.example' + path, {
        method,
        headers: token ? { Authorization: 'Bearer ' + token } : {},
      }),
      env,
    );
  return { env, request, calls, forbidden: () => forbidden };
}

test('history requires its own bearer, GET, and only a numeric limit before reading storage', async () => {
  const h = routeHarness();
  assert.equal((await h.request('/history', null)).status, 401);
  assert.equal((await h.request('/history', monitorToken)).status, 401);
  assert.equal((await h.request('/history', executorToken)).status, 401);
  assert.equal((await h.request('/history', historyToken, 'POST')).status, 405);
  for (const query of ['?url=https://untrusted.example', '?limit=abc', '?limit=', '?limit=10&limit=20', '?limit=1&x=1'])
    assert.equal((await h.request('/history' + query)).status, 400, query);
  assert.deepEqual(h.calls, []);
  const response = await h.request('/history?limit=25');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal((await response.json()).limit, 25);
  assert.equal((await h.request()).status, 200);
  assert.deepEqual(h.calls, [25, 100]);
  assert.equal(h.forbidden(), 0);
});

test('history is unavailable when unset, too short, or shared with another credential', async () => {
  for (const value of [undefined, 'short', monitorToken, executorToken]) {
    const h = routeHarness();
    h.env.ERROR_HISTORY_TOKEN = value;
    assert.equal((await h.request('/history', value ?? historyToken)).status, 503);
    assert.deepEqual(h.calls, []);
  }
});

test('history storage failures and timeouts are reported without detail', async (t) => {
  const secret = 'private-storage-detail';
  const failing = routeHarness(() => {
    throw new Error(secret);
  });
  const response = await failing.request();
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes(secret));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const started = Promise.withResolvers();
  const slow = routeHarness(() => {
    started.resolve();
    return new Promise(() => {});
  });
  const pending = slow.request();
  await started.promise;
  t.mock.timers.tick(3000);
  assert.equal((await pending).status, 503);
});

function queueHarness(t) {
  const db = new DatabaseSync(':memory:');
  const alarms = [];
  const storage = {
    sql: {
      exec(query, ...params) {
        const statement = db.prepare(query);
        const rows = statement.columns().length ? statement.all(...params) : (statement.run(...params), []);
        return { toArray: () => rows, one: () => rows[0] };
      },
    },
    setAlarm: async (time) => alarms.push(time),
  };
  t.after(() => db.close());
  return { queue: new AutofixQueue({ storage }, {}), db, alarms };
}

test('history snapshot lists every job newest first with safe identity fields, review results and totals', (t) => {
  const h = queueHarness(t);
  const now = Date.UTC(2026, 11, 6);
  const insert = h.db.prepare(
    `INSERT INTO jobs (run_id, identity_key, identity, status, attempt, lease_hash, claim_nonce_hash, lease_expires,
      deadline_at, prepared, outcome, reason, pr_url, model_calls, model_input_tokens, model_output_tokens, enqueued_at)
     VALUES (?, ?, ?, ?, 1, 'private-lease-hash', 'private-nonce-hash', ?, ?, 'private-prepared-payload', ?, ?, ?, 3, 1200, 340, ?)`,
  );
  insert.run(
    'run-sentry',
    'sentry/bcsd/koin-united-prod/123',
    JSON.stringify({
      source: 'sentry',
      sourceId: '123',
      project: 'koin-united-prod',
      app: 'web',
      scope: { organization: 'bcsd' },
    }),
    'completed',
    null,
    null,
    'published',
    null,
    'https://github.com/BCSDLab/BCSD_united/pull/7',
    now - 4000,
  );
  insert.run(
    'run-cloudflare',
    'cloudflare/acct/policy/koin-api/9',
    JSON.stringify({
      source: 'cloudflare',
      sourceId: '9',
      project: 'koin-api',
      app: 'api',
      scope: { accountId: 'acct', policyId: 'policy', workerName: 'koin-api' },
    }),
    'leased',
    now + 60_000,
    now + 600_000,
    null,
    null,
    null,
    now - 1000,
  );
  insert.run(
    'run-slack',
    'slack-request/T1/E1',
    JSON.stringify({
      source: 'slack-request',
      teamId: 'T1',
      eventId: 'E1',
      channelId: 'C1',
      userId: 'U1',
      messageTs: '1.2',
      text: 'x'.repeat(300),
    }),
    'failed',
    null,
    null,
    'no-fix',
    'model declined',
    null,
    now - 2000,
  );
  insert.run(
    'run-pr',
    'github-pr/42/' + 'a'.repeat(40) + '/' + 'b'.repeat(40),
    JSON.stringify({ source: 'github-pr', pullNumber: 42, headSha: 'a'.repeat(40), baseSha: 'b'.repeat(40) }),
    'completed',
    null,
    null,
    'pr-reviewed',
    null,
    null,
    now - 3000,
  );
  insert.run('run-legacy', 'legacy/1', 'not-json', 'queued', null, null, null, null, null, now - 5000);
  h.db
    .prepare(
      `INSERT INTO pull_request_results (run_id, reviewed_head_sha, published_head_sha, decision, findings_count,
        passed_checks, comment_url, auto_merge, recorded_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      'run-pr',
      'a'.repeat(40),
      'c'.repeat(40),
      'changes-requested',
      2,
      '["typecheck","test"]',
      'https://github.com/BCSDLab/BCSD_united/pull/42#issuecomment-1',
      '{"status":"skipped","reason":"changes requested"}',
      now - 2500,
    );
  const before = h.db.prepare('SELECT * FROM jobs ORDER BY run_id').all();
  const changes = h.db.prepare('SELECT total_changes() AS count').get().count;

  const snapshot = h.queue.historySnapshot(now, 100);
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.checkedAt, now);
  assert.equal(snapshot.limit, 100);
  assert.equal(snapshot.total, 5);
  assert.deepEqual(snapshot.byStatus, { completed: 2, leased: 1, failed: 1, queued: 1 });
  assert.deepEqual(snapshot.byKind, { sentry: 1, cloudflare: 1, 'slack-request': 1, 'pull-request': 1, other: 1 });
  assert.deepEqual(
    snapshot.jobs.map(({ runId, kind }) => [runId, kind]),
    [
      ['run-cloudflare', 'cloudflare'],
      ['run-slack', 'slack-request'],
      ['run-pr', 'pull-request'],
      ['run-sentry', 'sentry'],
      ['run-legacy', 'other'],
    ],
  );
  const [cloudflare, slack, pr, sentry, legacy] = snapshot.jobs;
  assert.equal(cloudflare.identity.workerName, 'koin-api');
  assert.equal(cloudflare.leaseExpiresAt, now + 60_000);
  assert.equal(cloudflare.deadlineAt, now + 600_000);
  assert.deepEqual(cloudflare.model, { calls: 3, inputTokens: 1200, outputTokens: 340, startedAt: null });
  assert.equal(slack.identity.text, 'x'.repeat(200));
  assert.equal(slack.reason, 'model declined');
  assert.equal(pr.identity.pullNumber, 42);
  assert.deepEqual(pr.review, {
    reviewedHeadSha: 'a'.repeat(40),
    publishedHeadSha: 'c'.repeat(40),
    decision: 'changes-requested',
    findingsCount: 2,
    passedChecks: ['typecheck', 'test'],
    commentUrl: 'https://github.com/BCSDLab/BCSD_united/pull/42#issuecomment-1',
    autoMerge: { status: 'skipped', reason: 'changes requested' },
  });
  assert.equal(sentry.prUrl, 'https://github.com/BCSDLab/BCSD_united/pull/7');
  assert.equal(sentry.identity.sourceId, '123');
  assert.equal(sentry.review, null);
  assert.equal(legacy.identity.source, null);
  assert.doesNotMatch(JSON.stringify(snapshot), /private|lease_hash|nonce|prepared|teamId|eventId|organization|acct/);

  assert.deepEqual(h.db.prepare('SELECT * FROM jobs ORDER BY run_id').all(), before);
  assert.equal(h.db.prepare('SELECT total_changes() AS count').get().count, changes);
  assert.deepEqual(h.alarms, []);
});

test('history limit is clamped while totals still cover every job', (t) => {
  const h = queueHarness(t);
  const now = Date.UTC(2026, 11, 6);
  const insert = h.db.prepare(
    "INSERT INTO jobs (run_id, identity_key, identity, status, enqueued_at) VALUES (?, ?, '{}', 'queued', ?)",
  );
  for (let i = 0; i < 502; i++) insert.run(`run-${String(i).padStart(3, '0')}`, `sentry/x/${i}`, now - i);
  const one = h.queue.historySnapshot(now, 0);
  assert.equal(one.limit, 1);
  assert.deepEqual(
    one.jobs.map((job) => job.runId),
    ['run-000'],
  );
  assert.equal(one.total, 502);
  assert.deepEqual(one.byStatus, { queued: 502 });
  const capped = h.queue.historySnapshot(now, 9999);
  assert.equal(capped.limit, 500);
  assert.equal(capped.jobs.length, 500);
  assert.equal(capped.byKind.sentry, 502);
  assert.throws(() => h.queue.historySnapshot(now, Number.NaN));
  assert.throws(() => h.queue.historySnapshot(0, 10));
});
