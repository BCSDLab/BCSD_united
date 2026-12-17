import assert from 'node:assert/strict';
import { createHash, createHmac, generateKeyPairSync } from 'node:crypto';
import { registerHooks } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const platform =
  'data:text/javascript,' +
  encodeURIComponent('export class DurableObject { constructor(ctx,env) {this.ctx=ctx;this.env=env;} }');
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'cloudflare:workers') return { url: platform, shortCircuit: true };
    if (
      specifier.startsWith('./') &&
      context.parentURL?.includes('/apps/error-automation/src/') &&
      !specifier.endsWith('.ts')
    )
      return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
const { externalWorkflowRequest, WorkflowJobs } = await import('../src/workflow.ts');
const { sources } = await import('../src/workflow-contract.ts');
const sha = 'a'.repeat(40),
  base = 'b'.repeat(40),
  head = 'c'.repeat(40),
  candidate = '1'.repeat(40),
  hash = 'd'.repeat(64);
const blob = 'e'.repeat(40),
  content = 'package in.koreatech; // fixture\n';
const headTree = 'f'.repeat(40),
  baseTree = '0'.repeat(40);
const changedFiles = [
  { filename: 'feature/search/src/main/java/in/koreatech/Search.kt', status: 'modified', sha: blob },
  { filename: 'feature/search/src/test/java/in/koreatech/SearchTest.kt', status: 'added', sha: blob },
];
function manifestFor(files) {
  const sha256 = createHash('sha256').update(content).digest('hex');
  const paths = files.map((f) => f.filename).sort();
  return createHash('sha256')
    .update(JSON.stringify(paths.map((path) => ({ path, sha256 }))))
    .digest('hex');
}
const manifestHash = manifestFor(changedFiles);
const privateKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({
  type: 'pkcs1',
  format: 'pem',
});
const android = {
  source: 'crashlytics',
  repository: 'BCSDLab/KOIN_ANDROID',
  baseBranch: 'production',
  targetBranches: ['develop'],
  project: 'kap-chat',
  firebaseApp: '1:340135824028:android:a70d4f89dd450f04',
  workflowRepository: 'BCSDLab/BCSD_united',
  workflowFile: 'crashlytics-autofix.yml',
  workflowId: 11,
  pinnedSha: sha,
  workflowRef: `harness-integration-${sha}`,
  publisherLogin: 'fixer[bot]',
};
function alert(overrides = {}) {
  return {
    issue_id: 'native-issue',
    app_id: android.firebaseApp,
    app_version: '4.2.0',
    alert_id: 'cloud-event-delivery',
    received_at: new Date().toISOString(),
    title: 'Native title',
    subtitle: 'Native subtitle',
    kind: 'fatal',
    ...overrides,
  };
}
function sign(path, body, secret, method = 'POST', forward = false, timestamp = String(Math.floor(Date.now() / 1000))) {
  const raw = typeof body === 'string' ? body : body === null ? '' : JSON.stringify(body);
  return new Request(`https://automation.example${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Koin-Timestamp': timestamp,
      'X-Koin-Signature': createHmac('sha256', secret)
        .update(forward ? `${timestamp}.${raw}` : `${timestamp}.${method}.${path}.${raw}`)
        .digest('hex'),
    },
    ...(method === 'GET' ? {} : { body: raw }),
  });
}
function common(h, source = 'crashlytics', overrides = {}) {
  return {
    version: 1,
    source,
    identity: h.job.identity,
    githubRunId: '123',
    githubRunAttempt: h.attempt,
    githubHeadSha: sha,
    ...overrides,
  };
}
function evidence(h, overrides = {}) {
  return {
    ...common(h),
    appVersion: h.job.alert.app_version,
    sourceSha: null,
    nativeEventId: null,
    occurredAt: new Date().toISOString(),
    evidenceSha256: hash,
    contextSha256: hash,
    ...overrides,
  };
}
function verification(h, overrides = {}) {
  return {
    ...common(h),
    status: 'passed',
    baseSha: base,
    headSha: candidate,
    manifestSha256: manifestHash,
    passedChecks: ['base-fail-fixed-pass:Example', 'preserved-behavior:Example', 'relevant-static-build'],
    unverifiedChecks: [
      'original-apk-avd-replay',
      'full-android-build',
      'unsupported-test-discovery:feature/search/src/test/java/UnsupportedTest.kt',
    ],
    ...overrides,
  };
}
function harness(t, config = android) {
  const stores = new Map(),
    dispatches = [],
    reads = [],
    alarms = [];
  const h = {
    attempt: 1,
    runPatch: {},
    publicationPatch: {},
    dispatchError: null,
    fetchError: null,
    job: null,
    dispatches,
    reads,
    stores,
    alarms,
  };
  const env = {
    ENVIRONMENT: 'production',
    EXTERNAL_WORKFLOW_SOURCES: JSON.stringify([config]),
    EXTERNAL_GITHUB_APP_ID: '123',
    EXTERNAL_GITHUB_INSTALLATION_ID: '456',
    EXTERNAL_GITHUB_APP_PRIVATE_KEY: privateKey,
    HARNESS_CALLBACK_SECRET: 'callback-secret-isolated-'.padEnd(40, 'c'),
    CRASHLYTICS_FORWARD_SECRET: 'forward-secret-isolated-'.padEnd(40, 'f'),
  };
  env.WORKFLOW_JOBS = {
    getByName(repository) {
      if (!stores.has(repository)) {
        const db = new DatabaseSync(':memory:');
        const storage = {
          sql: {
            exec(query, ...params) {
              const statement = db.prepare(query);
              const rows = statement.columns().length ? statement.all(...params) : (statement.run(...params), []);
              return { toArray: () => rows };
            },
          },
          sync: async () => {},
          setAlarm: async (value) => alarms.push(value),
        };
        stores.set(repository, { db, queue: new WorkflowJobs({ storage }, env) });
      }
      return stores.get(repository).queue;
    },
  };
  h.env = env;
  t.after(() => {
    for (const { db } of stores.values()) db.close();
  });
  t.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    const href = String(url);
    reads.push({ href, method: options.method ?? 'GET' });
    if (h.fetchError) throw new Error('transport unavailable');
    if (href.endsWith('/access_tokens')) {
      const request = JSON.parse(options.body),
        repository = request.repositories[0];
      assert.equal(request.repositories.length, 1);
      assert.ok([config.repository.split('/')[1], config.workflowRepository.split('/')[1]].includes(repository));
      if (`BCSDLab/${repository}` === config.workflowRepository)
        assert.deepEqual(request.permissions, { contents: 'read', actions: 'write' });
      else assert.deepEqual(request.permissions, { contents: 'read', pull_requests: 'read' });
      return Response.json({
        token: 'fixture-only-token',
        expires_at: new Date(Date.now() + 3600000).toISOString(),
        permissions: request.permissions,
        repositories: [{ full_name: `BCSDLab/${repository}` }],
      });
    }
    if (h.override) {
      const result = await h.override(href, options);
      if (result) return result;
    }
    if (href.includes('/dispatches')) {
      const input = JSON.parse(options.body);
      dispatches.push(input);
      h.job = JSON.parse(
        stores
          .get(android.repository.toLowerCase())
          .db.prepare('SELECT job FROM workflow_jobs ORDER BY seq DESC LIMIT 1')
          .get().job,
      );
      if (h.dispatchError === 'throw') throw new Error('lost response');
      if (h.dispatchError) return new Response(null, { status: h.dispatchError });
      return new Response(null, { status: 204 });
    }
    if (href.endsWith('/actions/workflows/11'))
      return Response.json({ id: 11, path: `.github/workflows/${config.workflowFile}`, state: 'active' });
    if (href.includes('/actions/runs/123'))
      return Response.json({
        id: 123,
        run_attempt: h.attempt,
        event: 'workflow_dispatch',
        workflow_id: h.job.config.workflowId,
        path: `.github/workflows/${h.job.config.workflowFile}`,
        head_sha: sha,
        head_branch: android.workflowRef,
        display_title: h.job.runId,
        repository: { full_name: config.workflowRepository },
        head_repository: { full_name: config.workflowRepository },
        created_at: h.job.observedAt,
        ...h.runPatch,
      });
    if (href.includes('/actions/workflows/') && href.includes('/runs?')) return Response.json({ workflow_runs: [] });
    if (href.includes(`/commits/${android.workflowRef}`)) return Response.json({ sha });
    if (href.endsWith('/commits/production')) return Response.json({ sha: base });
    if (href.endsWith(`/git/commits/${base}`)) return Response.json({ sha: base, tree: { sha: baseTree } });
    if (href.includes('/git/commits/'))
      return Response.json({ sha: head, parents: [{ sha: base }], tree: { sha: headTree } });
    if (href.includes('/git/trees/')) {
      const baseline = href.includes(baseTree),
        files = baseline ? changedFiles.filter((f) => f.status === 'modified') : changedFiles;
      return Response.json({
        sha: baseline ? baseTree : headTree,
        truncated: false,
        tree: files.map((f) => ({ path: f.filename, type: 'blob', mode: '100644', sha: f.sha })),
      });
    }
    if (href.includes(`/compare/${base}...${head}`))
      return Response.json({ status: 'ahead', total_commits: 1, files: changedFiles });
    if (href.includes('/compare/')) return Response.json({ status: 'ahead', merge_base_commit: { sha: base } });
    if (href.includes('/git/blobs/'))
      return Response.json({
        sha: blob,
        encoding: 'base64',
        size: Buffer.byteLength(content),
        content: Buffer.from(content).toString('base64'),
      });
    if (href.endsWith('/pulls/9')) {
      return Response.json({
        number: 9,
        state: 'open',
        draft: false,
        merged_at: null,
        user: { login: 'fixer[bot]' },
        body: `[Crashlytics](https://console.firebase.google.com/project/${android.project}/crashlytics/app/android:in.koreatech.koin/issues/${h.job.alert.issue_id})`,
        head: { sha: head, ref: h.publication.branch, repo: { full_name: android.repository } },
        base: { ref: 'develop', repo: { full_name: android.repository } },
        ...h.publicationPatch,
      });
    }
    throw new Error('Unexpected fixture URL ' + href);
  });
  h.call = async (request) => externalWorkflowRequest(request, env, new URL(request.url));
  h.ingress = async (value = alert()) =>
    h.call(sign('/webhooks/crashlytics', value, env.CRASHLYTICS_FORWARD_SECRET, 'POST', true));
  h.callback = async (phase, value) =>
    h.call(sign(`/workflow/runs/${h.job.runId}/${phase}`, value, env.HARNESS_CALLBACK_SECRET));
  h.queue = () => env.WORKFLOW_JOBS.getByName(android.repository.toLowerCase());
  return h;
}
function publication(h) {
  const digest = createHash('sha256')
    .update(JSON.stringify([h.job.alert.app_id, h.job.alert.issue_id, h.job.alert.app_version]))
    .digest('hex');
  h.publication = {
    ...common(h),
    branch: `fix/crashlytics-${digest.slice(0, 16)}`,
    baseSha: base,
    headSha: head,
    manifestSha256: manifestHash,
    pullRequests: [{ number: 9, base: 'develop' }],
  };
  return h.publication;
}

test('forward authentication binds raw bytes, timestamp and bounded native scope before dispatch', async (t) => {
  const h = harness(t),
    data = alert();
  let request = sign(
    '/webhooks/crashlytics',
    data,
    h.env.CRASHLYTICS_FORWARD_SECRET,
    'POST',
    true,
    String(Math.floor(Date.now() / 1000) - 301),
  );
  assert.equal((await h.call(request)).status, 401);
  request = sign('/webhooks/crashlytics', data, 'wrong-key-'.padEnd(40, 'x'), 'POST', true);
  assert.equal((await h.call(request)).status, 401);
  request = sign('/webhooks/crashlytics', JSON.stringify(data) + ' ', h.env.CRASHLYTICS_FORWARD_SECRET, 'POST', true);
  request.headers.set(
    'X-Koin-Signature',
    createHmac('sha256', h.env.CRASHLYTICS_FORWARD_SECRET)
      .update(`${request.headers.get('X-Koin-Timestamp')}.${JSON.stringify(data)}`)
      .digest('hex'),
  );
  assert.equal((await h.call(request)).status, 401);
  assert.equal((await h.ingress(alert({ app_id: 'other-app' }))).status, 422);
  assert.equal((await h.ingress(alert({ kind: 'unknown' }))).status, 422);
  assert.equal((await h.ingress(alert({ repository: 'attacker/repo' }))).status, 400);
  assert.equal((await h.ingress(alert({ subtitle: 'x'.repeat(17000) }))).status, 413);
  assert.equal(h.dispatches.length, 0);
});

test('all five native alert fields survive dispatch; version dedup and source repository queues are durable', async (t) => {
  const h = harness(t);
  for (const kind of ['fatal', 'nonfatal', 'anr', 'regression', 'velocity']) {
    const data = alert({ app_version: kind, title: '원래 제목', subtitle: 'line1\nline2', kind });
    assert.equal((await h.ingress(data)).status, 202);
    assert.ok(
      h.reads.some(
        ({ href, method }) =>
          href === 'https://api.github.com/repos/BCSDLab/BCSD_united/actions/workflows/11/dispatches' &&
          method === 'POST',
      ),
    );
    assert.deepEqual(JSON.parse(h.dispatches.at(-1).inputs.alert), data);
    assert.equal((await h.ingress({ ...data, alert_id: 'retry-delivery' })).status, 202);
  }
  assert.equal(h.dispatches.length, 5);
  assert.deepEqual([...h.stores.keys()], [android.repository.toLowerCase()]);
  assert.equal(await h.call(new Request('https://automation.example/webhooks/unknown')), null);
  const serialized = JSON.stringify(h.dispatches);
  for (const secret of [h.env.HARNESS_CALLBACK_SECRET, h.env.CRASHLYTICS_FORWARD_SECRET])
    assert.equal(serialized.includes(secret), false);
});

test('standalone host uses the same pinned dispatch and verification gate', async (t) => {
  const config = { ...android, workflowRepository: 'BCSDLab/KOIN_CRASHLYTICS_AUTOFIX', workflowFile: 'autofix.yml' };
  const h = harness(t, config);
  const preflight = await h.call(
    sign('/webhooks/crashlytics/preflight', null, h.env.CRASHLYTICS_FORWARD_SECRET, 'GET', true),
  );
  assert.equal(preflight.status, 200);
  const binding = await preflight.json();
  assert.equal(binding.workflowRepository, config.workflowRepository);
  assert.equal(binding.workflowFile, config.workflowFile);
  assert.equal(h.dispatches.length, 0);
  assert.equal((await h.ingress()).status, 202);
  assert.ok(
    h.reads.some(
      ({ href, method }) =>
        href === `https://api.github.com/repos/${config.workflowRepository}/actions/workflows/11/dispatches` &&
        method === 'POST',
    ),
  );
  assert.equal((await h.callback('evidence', evidence(h))).status, 200);
  const pub = publication(h);
  assert.equal((await h.callback('publication', pub)).status, 409);
  assert.equal((await h.callback('verification', verification(h))).status, 200);
  assert.equal((await h.callback('publication', pub)).status, 200);
});

test('preflight only reads canonical bindings, checks pin and never enqueues', async (t) => {
  const h = harness(t);
  const result = await h.call(
    sign('/webhooks/crashlytics/preflight', null, h.env.CRASHLYTICS_FORWARD_SECRET, 'GET', true),
  );
  assert.equal(result.status, 200);
  const value = await result.json();
  assert.equal(value.configured, true);
  assert.equal(value.firebaseApp, android.firebaseApp);
  assert.equal(value.baseBranch, 'production');
  assert.deepEqual(value.targetBranches, ['develop']);
  assert.equal(h.dispatches.length, 0);
  assert.equal(h.stores.size, 0);
  assert.equal(
    h.reads.some((r) => r.href.endsWith('/dispatches')),
    false,
  );
  h.override = async (href) => (href.includes('/commits/harness-integration-') ? Response.json({ sha: base }) : null);
  assert.equal(
    (await h.call(sign('/webhooks/crashlytics/preflight', null, h.env.CRASHLYTICS_FORWARD_SECRET, 'GET', true))).status,
    503,
  );
});

test('missing/invalid external configuration is explicit and never changes legacy routing', async (t) => {
  const h = harness(t);
  h.env.EXTERNAL_WORKFLOW_SOURCES = '[]';
  assert.equal((await h.ingress()).status, 503);
  for (const path of ['/webhooks/sentry', '/webhooks/cloudflare'])
    assert.equal(await h.call(new Request(`https://automation.example${path}`)), null);
  for (const policy of [
    { baseBranch: 'develop' },
    { targetBranches: ['production'] },
    { targetBranches: ['production', 'develop'] },
    { targetBranches: [['develop']] },
  ]) {
    h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([{ ...android, ...policy }]);
    assert.throws(() => sources(h.env));
  }
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([{ ...android, repository: 'attacker/repository' }]);
  assert.throws(() => sources(h.env));
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([{ ...android, workflowRef: 'main' }]);
  assert.throws(() => sources(h.env));
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([
    { ...android, workflowRepository: 'BCSDLab/KOIN_CRASHLYTICS_AUTOFIX' },
  ]);
  assert.throws(() => sources(h.env));
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([{ ...android, workflowFile: 'autofix.yml' }]);
  assert.throws(() => sources(h.env));
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([
    { ...android, workflowRepository: 'other/automation', workflowFile: 'autofix.yml' },
  ]);
  assert.throws(() => sources(h.env));
  h.env.EXTERNAL_WORKFLOW_SOURCES = JSON.stringify([android]);
  h.env.HARNESS_CALLBACK_SECRET = h.env.CRASHLYTICS_FORWARD_SECRET;
  assert.equal((await h.ingress()).status, 503);
  assert.equal(h.dispatches.length, 0);
});

test('lost dispatch response never causes duplicate paid work on retry or alarm', async (t) => {
  const h = harness(t),
    data = alert();
  h.dispatchError = 'throw';
  assert.equal((await h.ingress(data)).status, 503);
  assert.equal((await h.ingress(data)).status, 503);
  await h.queue().alarm();
  assert.equal(h.dispatches.length, 1);
  assert.equal((await h.queue().receipt(h.job.runId)).status, 'dispatch-uncertain');
});

test('known 429 rejection retries only dispatch, retaining original immutable alert', async (t) => {
  const h = harness(t),
    data = alert();
  h.dispatchError = 429;
  assert.equal((await h.ingress(data)).status, 503);
  h.dispatchError = null;
  await h.queue().alarm();
  assert.equal(h.dispatches.length, 2);
  assert.deepEqual(h.dispatches[0], h.dispatches[1]);
  assert.equal((await h.ingress(data)).status, 202);
});

test('callback authentication, workflow ref/path/source identity and run mismatches fail closed', async (t) => {
  const h = harness(t);
  await h.ingress();
  const data = evidence(h);
  assert.equal(
    (await h.call(sign(`/workflow/runs/${h.job.runId}/evidence`, data, h.env.CRASHLYTICS_FORWARD_SECRET))).status,
    401,
  );
  assert.equal((await h.callback('evidence', { ...data, source: 'unknown' })).status, 409);
  for (const patch of [
    { head_sha: base },
    { workflow_id: 99 },
    { head_branch: 'main' },
    { path: '.github/workflows/untrusted.yml' },
    { event: 'push' },
    { display_title: 'another-run' },
    { head_repository: { full_name: 'attacker/repo' } },
  ]) {
    h.runPatch = patch;
    assert.equal((await h.callback('evidence', data)).status, 409);
  }
  h.runPatch = {};
  assert.equal((await h.callback('evidence', data)).status, 200);
  assert.equal((await h.callback('evidence', data)).status, 200);
  assert.equal((await h.callback('evidence', { ...data, evidenceSha256: 'e'.repeat(64) })).status, 409);
});

test('explicit later GitHub rerun resumes immutable evidence and rejects stale/changed attempts', async (t) => {
  const h = harness(t);
  await h.ingress();
  const data = evidence(h);
  assert.equal((await h.callback('evidence', data)).status, 200);
  h.attempt = 2;
  assert.equal((await h.callback('evidence', { ...data, githubRunAttempt: 2 })).status, 200);
  assert.equal((await h.callback('evidence', data)).status, 409);
  assert.equal(
    (await h.callback('evidence', { ...data, githubRunAttempt: 2, nativeEventId: 'another-event' })).status,
    409,
  );
  assert.equal(h.dispatches.length, 1);
});

test('trusted evidence and complete passed proof are required before publication', async (t) => {
  const h = harness(t);
  assert.equal((await h.ingress()).status, 202);
  assert.equal((await h.callback('verification', verification(h))).status, 409);
  assert.equal((await h.callback('evidence', evidence(h))).status, 200);
  const pub = publication(h);
  assert.equal((await h.callback('publication', pub)).status, 409);
  assert.equal(
    (await h.callback('verification', verification(h, { status: 'pending', passedChecks: [] }))).status,
    200,
  );
  assert.equal((await h.callback('publication', pub)).status, 409);
  assert.equal((await h.callback('verification', verification(h, { passedChecks: ['success'] }))).status, 400);
  assert.equal((await h.callback('verification', verification(h, { status: 'failed', passedChecks: [] }))).status, 200);
  assert.equal((await h.callback('publication', pub)).status, 409);
  assert.equal((await h.queue().receipt(h.job.runId)).verification, 'failed');
  assert.equal(
    h.reads.some(({ href }) => href.includes('/git/') || href.includes('/pulls/')),
    false,
  );
});

test('a passed candidate binds one ordinary develop PR to the canonical bot branch and Crashlytics URL', async (t) => {
  const h = harness(t);
  await h.ingress();
  await h.callback('evidence', evidence(h));
  const proof = verification(h);
  assert.equal((await h.callback('verification', proof)).status, 200);
  const pub = publication(h);
  assert.notEqual(proof.headSha, pub.headSha);
  for (const patch of [
    { issueNumber: 7 },
    { pullRequests: [...pub.pullRequests, { number: 8, base: 'production' }] },
    { pullRequests: [{ number: 9, base: 'production' }] },
  ])
    assert.equal((await h.callback('publication', { ...pub, ...patch })).status, 400);
  for (const patch of [
    { draft: true },
    { state: 'closed' },
    { user: { login: 'other[bot]' } },
    { body: 'No Crashlytics link' },
    { head: { sha: candidate, ref: pub.branch, repo: { full_name: android.repository } } },
    { head: { sha: head, ref: 'fix/another-crash', repo: { full_name: android.repository } } },
    { base: { ref: 'production', repo: { full_name: android.repository } } },
  ]) {
    h.publicationPatch = patch;
    assert.equal((await h.callback('publication', pub)).status, 409);
  }
  h.publicationPatch = {};
  assert.equal((await h.callback('publication', { ...pub, headSha: sha })).status, 409);
  assert.equal((await h.callback('publication', pub)).status, 200);
  assert.equal((await (await h.callback('publication', pub)).json()).status, 'duplicate');
  assert.equal((await h.callback('failure', { ...common(h), code: 'post-publication-callback' })).status, 200);
  const receipt = await h.queue().receipt(h.job.runId);
  assert.equal(receipt.status, 'published');
  assert.equal(receipt.verification, 'passed');
});

test('callback signatures cannot be replayed on another phase and no-code failure is explicit', async (t) => {
  const h = harness(t);
  await h.ingress();
  const data = evidence(h);
  const valid = sign(`/workflow/runs/${h.job.runId}/evidence`, data, h.env.HARNESS_CALLBACK_SECRET);
  const replay = new Request(`https://automation.example/workflow/runs/${h.job.runId}/publication`, {
    method: 'POST',
    headers: valid.headers,
    body: JSON.stringify(data),
  });
  assert.equal((await h.call(replay)).status, 401);
  assert.equal((await h.callback('failure', { ...common(h), code: 'no-code' })).status, 200);
  const receipt = await h.queue().receipt(h.job.runId);
  assert.equal(receipt.status, 'failed');
  assert.equal(receipt.failure, 'no-code');
  assert.equal((await h.ingress(h.job.alert)).status, 422);
  assert.equal(h.dispatches.length, 1);
});

test('canonical workflow rejection is configuration failure, not successful dispatch', async (t) => {
  const h = harness(t);
  h.dispatchError = 422;
  const result = await h.ingress();
  assert.equal(result.status, 422);
  assert.equal((await result.json()).failure, 'workflow-configuration');
  assert.equal((await h.ingress(h.job.alert)).status, 422);
  assert.equal(h.dispatches.length, 1);
});

test('publication matches the verified base and actual remote bytes, not callback claims alone', async (t) => {
  const h = harness(t);
  await h.ingress();
  await h.callback('evidence', evidence(h));
  assert.equal((await h.callback('verification', verification(h))).status, 200);
  const pub = publication(h);
  assert.equal((await h.callback('publication', { ...pub, baseSha: sha })).status, 409);
  assert.equal((await h.callback('publication', { ...pub, manifestSha256: hash })).status, 409);
  h.override = async (href) =>
    href.endsWith(`/git/commits/${head}`)
      ? Response.json({ sha: head, parents: [{ sha }], tree: { sha: headTree } })
      : null;
  assert.equal((await h.callback('publication', pub)).status, 409);
  h.override = async (href) =>
    href.endsWith(`/git/blobs/${blob}`)
      ? Response.json({ sha: blob, encoding: 'base64', size: 3, content: 'YWJj' })
      : null;
  assert.equal((await h.callback('publication', pub)).status, 409);
  assert.equal((await h.queue().receipt(h.job.runId)).status, 'dispatched');
  h.override = null;
  assert.equal((await h.callback('publication', pub)).status, 200);
});

test('reruns may replace non-passing proof but cannot overwrite passed proof to admit a mismatch', async (t) => {
  const h = harness(t);
  await h.ingress();
  const native = evidence(h);
  await h.callback('evidence', native);
  assert.equal(
    (await h.callback('verification', verification(h, { status: 'unverified', passedChecks: [] }))).status,
    200,
  );
  assert.equal((await h.callback('verification', verification(h))).status, 409);
  h.attempt = 2;
  const proof = verification(h);
  assert.equal((await h.callback('verification', proof)).status, 200);
  assert.equal((await (await h.callback('verification', proof)).json()).status, 'duplicate');
  assert.equal((await h.callback('publication', { ...publication(h), manifestSha256: hash })).status, 409);

  h.attempt = 3;
  for (const patch of [{ manifestSha256: hash }, { headSha: head }, { status: 'failed', passedChecks: [] }])
    assert.equal((await h.callback('verification', verification(h, patch))).status, 409);
  assert.equal((await h.callback('publication', { ...publication(h), manifestSha256: hash })).status, 409);
  assert.equal((await (await h.callback('verification', verification(h))).json()).status, 'duplicate');
  assert.equal((await h.callback('verification', proof)).status, 409);
  assert.equal((await h.callback('publication', publication(h))).status, 200);

  h.attempt = 4;
  assert.equal(
    (await h.callback('evidence', { ...native, githubRunAttempt: h.attempt, nativeEventId: 'another-event' })).status,
    409,
  );
  assert.equal((await h.callback('verification', verification(h, { headSha: head }))).status, 409);
  assert.equal((await h.callback('publication', { ...publication(h), headSha: sha })).status, 409);
  assert.equal((await (await h.callback('publication', publication(h))).json()).status, 'duplicate');
  assert.equal(h.dispatches.length, 1);
});

test('canonical publication rejects executable modes, new source files, and changes to baseline tests', async (t) => {
  const h = harness(t);
  await h.ingress();
  await h.callback('evidence', evidence(h));
  assert.equal((await h.callback('verification', verification(h))).status, 200);
  const pub = publication(h);
  h.override = async (href) =>
    href.includes(`/git/trees/${headTree}`)
      ? Response.json({
          sha: headTree,
          truncated: false,
          tree: changedFiles.map((f) => ({ path: f.filename, type: 'blob', mode: '100755', sha: f.sha })),
        })
      : null;
  assert.equal((await h.callback('publication', pub)).status, 409);
  for (const files of [
    [...changedFiles, { ...changedFiles[0], filename: 'feature/search/src/main/java/New.kt', status: 'added' }],
    [{ ...changedFiles[0], filename: 'feature/search/nested/src/main/java/in/koreatech/Search.kt' }, changedFiles[1]],
    [...changedFiles, { ...changedFiles[1], filename: 'feature/search/src/androidTest/java/in/koreatech/UiTest.kt' }],
    [...changedFiles, { ...changedFiles[1], filename: '.github/workflows/pwn.yml' }],
    [
      ...changedFiles,
      { ...changedFiles[1], filename: 'feature/search/src/test/java/ExistingTest.kt', status: 'removed' },
    ],
  ]) {
    h.override = async (href) =>
      href.includes(`/compare/${base}...${head}`) ? Response.json({ status: 'ahead', total_commits: 1, files }) : null;
    assert.equal((await h.callback('publication', pub)).status, 409);
  }
  h.override = async (href) =>
    href.includes(`/git/trees/${baseTree}`)
      ? Response.json({
          sha: baseTree,
          truncated: false,
          tree: changedFiles.map((f) => ({ path: f.filename, type: 'blob', mode: '100644', sha: f.sha })),
        })
      : null;
  assert.equal((await h.callback('publication', pub)).status, 409);
  h.override = null;
  assert.equal((await h.callback('publication', pub)).status, 200);
});

test('matching base and blob hashes do not authorize editing an existing unit test', async (t) => {
  const h = harness(t);
  await h.ingress();
  await h.callback('evidence', evidence(h));
  const files = [
    ...changedFiles,
    { ...changedFiles[1], filename: 'feature/search/src/test/java/in/koreatech/ExistingTest.kt', status: 'modified' },
  ];
  const manifestSha256 = manifestFor(files);
  assert.equal((await h.callback('verification', verification(h, { manifestSha256 }))).status, 200);
  h.override = async (href) => {
    if (href.includes(`/compare/${base}...${head}`)) return Response.json({ status: 'ahead', total_commits: 1, files });
    if (href.includes('/git/trees/')) {
      const baseline = href.includes(baseTree);
      return Response.json({
        sha: baseline ? baseTree : headTree,
        truncated: false,
        tree: files
          .filter((f) => !baseline || f.status === 'modified')
          .map((f) => ({ path: f.filename, type: 'blob', mode: '100644', sha: baseline ? base : f.sha })),
      });
    }
    return null;
  };
  assert.equal((await h.callback('publication', { ...publication(h), manifestSha256 })).status, 409);
});

test('a protected nested test path cannot masquerade as modified production source', async (t) => {
  const h = harness(t);
  await h.ingress();
  await h.callback('evidence', evidence(h));
  assert.equal((await h.callback('verification', verification(h))).status, 200);
  const pub = publication(h);
  for (const path of [
    'feature/search/src/main/java/src/test/ExistingTest.kt',
    'feature/search/src/main/java/src/androidTest/ExistingTest.kt',
  ]) {
    h.override = async (href) =>
      href.includes(`/compare/${base}...${head}`)
        ? Response.json({
            status: 'ahead',
            total_commits: 1,
            files: [{ ...changedFiles[0], filename: path }, changedFiles[1]],
          })
        : null;
    assert.equal((await h.callback('publication', pub)).status, 409);
  }
});
