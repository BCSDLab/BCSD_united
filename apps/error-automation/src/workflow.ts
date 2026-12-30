import { DurableObject } from 'cloudflare:workers';
import type { Env } from './types';
import {
  client,
  GitHubWorkflowError,
  validatePublication,
  validateRun,
  validateWorkflow,
  type GitHubWorkflowClient,
} from './workflow-github';
import {
  bounded,
  credentials,
  digest,
  exact,
  HASH,
  iso,
  object,
  parse,
  SHA,
  signature,
  slug,
  sources,
  text,
  WorkflowError,
  type Json,
  type WorkflowJob,
  type WorkflowSource,
} from './workflow-contract';

interface Row extends Record<string, SqlStorageValue> {
  seq: number;
  run_id: string;
  job: string;
  status: string;
  dispatch_at: number | null;
  github_run: string | null;
  attempt: number;
  evidence: string | null;
  publication: string | null;
  verification: string | null;
  failure: string | null;
}
const COMMON = ['version', 'source', 'identity', 'githubRunId', 'githubRunAttempt', 'githubHeadSha'];
const PHASE_FIELDS: Record<string, string[]> = {
  evidence: ['appVersion', 'sourceSha', 'nativeEventId', 'occurredAt', 'evidenceSha256', 'contextSha256'],
  publication: ['branch', 'baseSha', 'headSha', 'manifestSha256', 'pullRequests'],
  verification: ['status', 'baseSha', 'headSha', 'manifestSha256', 'passedChecks', 'unverifiedChecks'],
  failure: ['code'],
};
function response(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...(status >= 500 ? { 'Retry-After': '30' } : {}) },
  });
}
function alertInput(data: Json, c: WorkflowSource): void {
  exact(data, ['issue_id', 'app_id', 'app_version', 'alert_id', 'received_at', 'title', 'subtitle', 'kind']);
  for (const [key, value] of Object.entries(data)) {
    const limit = key === 'title' ? 2000 : key === 'subtitle' ? 4000 : key === 'app_version' ? 128 : 256;
    if (typeof value !== 'string' || value.length > limit || value.includes('\0'))
      throw new WorkflowError(400, 'Invalid native alert field.');
  }
  slug(data.issue_id);
  text(data.app_version, 128);
  text(data.alert_id, 256);
  iso(data.received_at);
  if (typeof data.issue_id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(data.issue_id))
    throw new WorkflowError(400, 'Invalid native Crashlytics issue identifier.');
  if (
    data.app_id !== c.firebaseApp ||
    !['fatal', 'nonfatal', 'anr', 'regression', 'velocity'].includes(String(data.kind))
  )
    throw new WorkflowError(422, 'Crashlytics app or native alert kind is not configured.');
}
function stub(env: Env, c: WorkflowSource) {
  if (!env.WORKFLOW_JOBS) throw new WorkflowError(503, 'External workflow queue not configured.');
  return env.WORKFLOW_JOBS.getByName(c.repository.toLowerCase());
}
export async function externalWorkflowRequest(request: Request, env: Env, url: URL): Promise<Response | null> {
  const ingress = url.pathname === '/webhooks/crashlytics';
  const callback = /^\/workflow\/runs\/(wf-[a-f0-9]{64})\/(evidence|publication|verification|failure)$/.exec(
    url.pathname,
  );
  const preflight = url.pathname === '/webhooks/crashlytics/preflight';
  if (!ingress && !callback && !preflight) return null;
  try {
    if (url.protocol !== 'https:' || env.ENVIRONMENT !== 'production')
      throw new WorkflowError(503, 'External workflows require production HTTPS.');
    const config = sources(env);
    if (preflight) {
      if (request.method !== 'GET') return response(405, { error: 'Use GET.' });
      if (url.search || url.hash) throw new WorkflowError(400, 'Preflight query is not supported.');
      await signature(request, await bounded(request, 0), env.CRASHLYTICS_FORWARD_SECRET, true);
      const c = config[0];
      if (!c) throw new WorkflowError(503, 'Crashlytics source is not configured.');
      credentials(env);
      const api = await client(env, c.workflowRepository, true);
      await validateWorkflow(api, c);
      const sourceApi = await client(env, c.repository);
      const base = object(await sourceApi(`/commits/${c.baseBranch}`));
      if (typeof base.sha !== 'string' || !SHA.test(base.sha))
        throw new WorkflowError(503, 'Source repository branch is unavailable.');
      const { publisherLogin: _publisher, ...safe } = c;
      return response(200, { ...safe, configured: true });
    }
    if (url.search || url.hash) throw new WorkflowError(400, 'Query parameters are not supported.');
    if (ingress) {
      if (request.method !== 'POST') return response(405, { error: 'Use POST.' });
      const c = config[0];
      if (!c) throw new WorkflowError(503, 'Crashlytics source is not configured.');
      credentials(env);
      if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
        throw new WorkflowError(415, 'Use application/json.');
      const bytes = await bounded(request, 16384);
      await signature(request, bytes, env.CRASHLYTICS_FORWARD_SECRET, true);
      const alert = parse(bytes);
      alertInput(alert, c);
      const identity = `crashlytics/${c.project}/${c.firebaseApp}/${alert.issue_id}`;
      const runId = `wf-${await digest(JSON.stringify([identity, alert.app_version]))}`;
      // A retry keeps the original alert and never creates a second paid workflow.
      const previousValue: unknown = await stub(env, c).receipt(runId);
      const previous = previousValue === null ? null : object(previousValue);
      if (previous)
        return response(
          previous.status === 'failed'
            ? 422
            : ['dispatched', 'published'].includes(String(previous.status))
              ? 202
              : 503,
          previous,
        );
      const job: WorkflowJob = {
        runId,
        identity,
        source: 'crashlytics',
        config: c,
        alert,
        observedAt: new Date().toISOString(),
      };
      const admitted = object(await stub(env, c).enqueue(job));
      return response(
        admitted.status === 'failed' ? 422 : ['dispatched', 'published'].includes(String(admitted.status)) ? 202 : 503,
        admitted,
      );
    }
    credentials(env);
    const runId = callback![1],
      phase = callback![2];
    if (request.method !== 'POST') return response(405, { error: 'Use POST.' });
    if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json')
      throw new WorkflowError(415, 'Use application/json.');
    const bytes = await bounded(request, 16384);
    await signature(request, bytes, env.HARNESS_CALLBACK_SECRET);
    for (const c of config) {
      const queue = stub(env, c);
      if (!(await queue.contains(runId))) continue;
      return response(200, await queue.callback(runId, phase, parse(bytes), await digest(bytes)));
    }
    throw new WorkflowError(404, 'Unknown workflow run.');
  } catch (error) {
    // DO RPC preserves Error.message but not custom prototypes/status. Only enumerated errors escape this boundary.
    if (error instanceof WorkflowError) return response(error.status, { error: error.message });
    if (error instanceof Error && /^WorkflowError(?:400|404|409|413|422|503)$/.test(error.name))
      return response(Number(error.name.slice('WorkflowError'.length)), { error: error.message });
    return response(503, {
      error: 'External workflow operation unavailable; inspect the durable receipt before retrying.',
    });
  }
}

/** GHA jobs never enter AutofixQueue's Rocky/model/merge methods; Python remains the only external publisher. */
export class WorkflowJobs extends DurableObject<Env> {
  private pending: Promise<unknown> = Promise.resolve();
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS workflow_jobs (
      seq INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL UNIQUE, job TEXT NOT NULL,
      status TEXT NOT NULL, dispatch_at INTEGER, github_run TEXT, attempt INTEGER NOT NULL DEFAULT 0,
      evidence TEXT, publication TEXT, verification TEXT, failure TEXT)`);
  }
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const result = this.pending.then(fn, fn);
    this.pending = result.catch(() => {});
    return result;
  }
  private row(runId: string): Row | undefined {
    return this.ctx.storage.sql.exec<Row>('SELECT * FROM workflow_jobs WHERE run_id = ?', runId).toArray()[0];
  }
  async contains(runId: string): Promise<boolean> {
    return Boolean(this.row(runId));
  }
  async receipt(runId: string): Promise<Json | null> {
    const row = this.row(runId);
    return row
      ? {
          version: 1,
          runId,
          status: row.status,
          verification: row.verification ? object(JSON.parse(row.verification)).status : 'pending',
          failure: row.failure ? object(JSON.parse(row.failure)).code : null,
        }
      : null;
  }
  async enqueue(job: WorkflowJob): Promise<Json> {
    return this.serial(async () => {
      const configured = sources(this.env).find((c) => c.source === job.source);
      if (!configured || JSON.stringify(configured) !== JSON.stringify(job.config))
        throw new WorkflowError(409, 'Workflow route configuration mismatch.');
      const existing = this.ctx.storage.sql.exec<Row>('SELECT * FROM workflow_jobs LIMIT 1').toArray()[0];
      if (existing && (JSON.parse(existing.job) as WorkflowJob).config.repository !== job.config.repository)
        throw new WorkflowError(409, 'Repository queue isolation mismatch.');
      if (!this.row(job.runId)) {
        const count = this.ctx.storage.sql
          .exec<{ total: number }>(
            'SELECT count(*) AS total FROM workflow_jobs WHERE status IN (?,?,?,?)',
            'queued',
            'dispatching',
            'dispatched',
            'dispatch-uncertain',
          )
          .toArray()[0].total;
        if (count >= 100) throw new WorkflowError(503, 'Repository workflow queue is full.');
        this.ctx.storage.sql.exec(
          'INSERT INTO workflow_jobs (run_id,job,status) VALUES (?,?,?)',
          job.runId,
          JSON.stringify(job),
          'queued',
        );
        await this.ctx.storage.sync();
      }
      await this.dispatch(job.runId);
      return (await this.receipt(job.runId))!;
    });
  }
  private async dispatch(runId: string): Promise<void> {
    const row = this.row(runId);
    if (!row || row.status !== 'queued') return;
    const job = JSON.parse(row.job) as WorkflowJob;
    let api: GitHubWorkflowClient;
    try {
      credentials(this.env);
      api = await client(this.env, job.config.workflowRepository, true);
      await validateWorkflow(api, job.config);
    } catch (error) {
      if (
        error instanceof WorkflowError ||
        (error instanceof GitHubWorkflowError && [400, 401, 403, 404, 422].includes(error.status))
      ) {
        this.ctx.storage.sql.exec(
          'UPDATE workflow_jobs SET status = ?,failure = ? WHERE run_id = ?',
          'failed',
          JSON.stringify({ code: 'workflow-configuration' }),
          runId,
        );
        await this.ctx.storage.sync();
      } else await this.ctx.storage.setAlarm(Date.now() + 30000);
      return;
    }
    this.ctx.storage.sql.exec(
      'UPDATE workflow_jobs SET status = ?,dispatch_at = ? WHERE run_id = ?',
      'dispatching',
      Date.now(),
      runId,
    );
    await this.ctx.storage.sync();
    try {
      await api(`/actions/workflows/${job.config.workflowId}/dispatches`, 'POST', {
        ref: job.config.workflowRef,
        inputs: { alert: JSON.stringify(job.alert), harness_run_id: runId },
      });
      this.ctx.storage.sql.exec('UPDATE workflow_jobs SET status = ? WHERE run_id = ?', 'dispatched', runId);
    } catch (error) {
      if (error instanceof GitHubWorkflowError && error.status === 429) {
        this.ctx.storage.sql.exec('UPDATE workflow_jobs SET status = ? WHERE run_id = ?', 'queued', runId);
      } else if (error instanceof GitHubWorkflowError && [400, 401, 403, 404, 422].includes(error.status)) {
        this.ctx.storage.sql.exec(
          'UPDATE workflow_jobs SET status = ?,failure = ? WHERE run_id = ?',
          'failed',
          JSON.stringify({ code: 'workflow-configuration' }),
          runId,
        );
      } else {
        // A lost dispatch response is not proof of rejection. Never create a second potentially paid run.
        this.ctx.storage.sql.exec('UPDATE workflow_jobs SET status = ? WHERE run_id = ?', 'dispatch-uncertain', runId);
      }
    }
    await this.ctx.storage.sync();
    await this.ctx.storage.setAlarm(Date.now() + 30000);
  }
  async alarm(): Promise<void> {
    await this.serial(async () => {
      const cutoff = Date.now() - 86400000;
      this.ctx.storage.sql.exec(
        'UPDATE workflow_jobs SET status = ? WHERE status IN (?,?) AND dispatch_at < ?',
        'dispatch-unconfirmed',
        'dispatching',
        'dispatch-uncertain',
        cutoff,
      );
      this.ctx.storage.sql.exec(
        'UPDATE workflow_jobs SET status = ? WHERE status = ? AND dispatch_at < ?',
        'workflow-timeout',
        'dispatched',
        cutoff,
      );
      const queued = this.ctx.storage.sql
        .exec<Row>('SELECT * FROM workflow_jobs WHERE status = ? ORDER BY seq LIMIT 1', 'queued')
        .toArray()[0];
      if (queued) await this.dispatch(queued.run_id);
      const uncertain = this.ctx.storage.sql
        .exec<Row>(
          'SELECT * FROM workflow_jobs WHERE status IN (?,?) ORDER BY seq LIMIT 1',
          'dispatching',
          'dispatch-uncertain',
        )
        .toArray()[0];
      if (uncertain) {
        const job = JSON.parse(uncertain.job) as WorkflowJob;
        try {
          const api = await client(this.env, job.config.workflowRepository, true);
          const result = object(
            await api(`/actions/workflows/${job.config.workflowId}/runs?event=workflow_dispatch&per_page=100`),
          );
          if (Array.isArray(result.workflow_runs)) {
            const matches = result.workflow_runs
              .map(object)
              .filter((r) => r.display_title === job.runId && r.head_sha === job.config.pinnedSha);
            if (matches.length === 1) {
              const run = matches[0];
              await validateRun(this.env, job, {
                githubRunId: String(run.id),
                githubRunAttempt: run.run_attempt,
                githubHeadSha: run.head_sha,
              });
              this.ctx.storage.sql.exec(
                'UPDATE workflow_jobs SET status = ?,github_run = ? WHERE run_id = ?',
                'dispatched',
                String(run.id),
                job.runId,
              );
            }
          }
        } catch {
          /* Retain the durable ambiguous receipt; never infer permission to redispatch. */
        }
      }
      const active = this.ctx.storage.sql
        .exec<{ dispatch_at: number }>(
          'SELECT dispatch_at FROM workflow_jobs WHERE status = ? ORDER BY dispatch_at LIMIT 1',
          'dispatched',
        )
        .toArray()[0];
      if (queued || uncertain) await this.ctx.storage.setAlarm(Date.now() + 60000);
      else if (active) await this.ctx.storage.setAlarm(Math.max(Date.now() + 30000, active.dispatch_at + 86400000));
    });
  }
  async callback(runId: string, phase: string, data: Json, bodyHash: string): Promise<Json> {
    return this.serial(async () => {
      const row = this.row(runId);
      if (!row) throw new WorkflowError(404, 'Unknown workflow run.');
      const job = JSON.parse(row.job) as WorkflowJob;
      const fields = PHASE_FIELDS[phase];
      if (!fields) throw new WorkflowError(404, 'Unknown callback phase.');
      exact(data, [...COMMON, ...fields]);
      if (data.version !== 1 || data.source !== job.source || data.identity !== job.identity)
        throw new WorkflowError(409, 'Native source identity mismatch.');
      if (row.github_run && row.github_run !== data.githubRunId)
        throw new WorkflowError(409, 'Another workflow run already owns this job.');
      if (!Number.isSafeInteger(data.githubRunAttempt) || Number(data.githubRunAttempt) < row.attempt)
        throw new WorkflowError(409, 'Stale workflow attempt.');
      await validateRun(this.env, job, data);
      const column = phase as 'evidence' | 'publication' | 'verification' | 'failure';
      const prior = row[column] ? object(JSON.parse(row[column]!)) : null;
      const invariant = { ...data };
      delete invariant.githubRunAttempt;
      const invariantHash = await digest(JSON.stringify(invariant));
      if (prior) {
        const same = prior.invariantHash === invariantHash;
        if (same && (prior.githubRunAttempt !== data.githubRunAttempt || prior.bodyHash === bodyHash)) {
          this.ctx.storage.sql.exec(
            'UPDATE workflow_jobs SET attempt = ? WHERE run_id = ?',
            Number(data.githubRunAttempt),
            runId,
          );
          this.ctx.storage.sql.exec(
            `UPDATE workflow_jobs SET ${column} = ? WHERE run_id = ?`,
            JSON.stringify({ ...prior, githubRunAttempt: data.githubRunAttempt, bodyHash }),
            runId,
          );
          await this.ctx.storage.sync();
          return { version: 1, status: 'duplicate', runId, phase };
        }
        const completesPending =
          prior.status === 'pending' &&
          data.status !== 'pending' &&
          data.baseSha === prior.baseSha &&
          data.headSha === prior.headSha &&
          data.manifestSha256 === prior.manifestSha256;
        if (
          phase !== 'verification' ||
          prior.status === 'passed' ||
          row.publication ||
          !(completesPending || Number(data.githubRunAttempt) > Number(prior.githubRunAttempt))
        )
          throw new WorkflowError(409, 'Immutable callback conflict.');
      }
      if (phase === 'evidence') this.validateEvidence(job, data);
      if (phase === 'publication') {
        const proof = row.verification ? object(JSON.parse(row.verification)) : null;
        if (!row.evidence || proof?.status !== 'passed')
          throw new WorkflowError(409, 'Trusted evidence and passed verification must be recorded before publication.');
        await validatePublication(this.env, job, data, proof);
      }
      if (phase === 'verification') {
        if (!row.evidence || row.publication)
          throw new WorkflowError(409, 'Record trusted evidence before verification and verify before publication.');
        this.validateVerification(data);
      }
      if (phase === 'failure' && !/^[a-z][a-z0-9-]{0,79}$/.test(text(data.code, 80)))
        throw new WorkflowError(400, 'Invalid failure code.');
      const saved = JSON.stringify({ ...data, bodyHash, invariantHash });
      this.ctx.storage.sql.exec(`UPDATE workflow_jobs SET ${column} = ? WHERE run_id = ?`, saved, runId);
      this.ctx.storage.sql.exec(
        'UPDATE workflow_jobs SET github_run = ?,attempt = ? WHERE run_id = ?',
        String(data.githubRunId),
        Number(data.githubRunAttempt),
        runId,
      );
      if (phase === 'publication')
        this.ctx.storage.sql.exec('UPDATE workflow_jobs SET status = ? WHERE run_id = ?', 'published', runId);
      else if (phase === 'failure' && !row.publication)
        this.ctx.storage.sql.exec('UPDATE workflow_jobs SET status = ? WHERE run_id = ?', 'failed', runId);
      await this.ctx.storage.sync();
      return { version: 1, status: 'recorded', runId, phase };
    });
  }
  private validateEvidence(job: WorkflowJob, data: Json): void {
    if (
      data.appVersion !== job.alert.app_version ||
      data.sourceSha !== null ||
      !(
        data.nativeEventId === null ||
        (typeof data.nativeEventId === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(data.nativeEventId))
      ) ||
      !HASH.test(text(data.evidenceSha256)) ||
      !HASH.test(text(data.contextSha256))
    )
      throw new WorkflowError(400, 'Invalid immutable evidence binding.');
    if (data.occurredAt !== null) iso(data.occurredAt);
  }
  private validateVerification(data: Json): void {
    if (
      typeof data.status !== 'string' ||
      !['pending', 'passed', 'failed', 'unverified'].includes(data.status) ||
      !SHA.test(text(data.baseSha)) ||
      !SHA.test(text(data.headSha)) ||
      data.baseSha === data.headSha ||
      !HASH.test(text(data.manifestSha256))
    )
      throw new WorkflowError(400, 'Invalid verification binding.');
    for (const key of ['passedChecks', 'unverifiedChecks']) {
      const values = data[key];
      if (
        !Array.isArray(values) ||
        values.some((v) => typeof v !== 'string' || !/^[A-Za-z0-9_$.:/ -]{1,200}$/.test(v)) ||
        new Set(values).size !== values.length
      )
        throw new WorkflowError(400, 'Invalid scoped verification checks.');
    }
    const checks = data.passedChecks as string[],
      excluded = data.unverifiedChecks as string[];
    const requiredExcluded = ['original-apk-avd-replay', 'full-android-build'];
    if (requiredExcluded.some((v) => !excluded.includes(v)) || checks.some((v) => excluded.includes(v)))
      throw new WorkflowError(400, 'Excluded checks cannot be reported as passed.');
    if (
      data.status === 'passed' &&
      (!checks.some((v) => v.startsWith('base-fail-fixed-pass:')) ||
        !checks.some((v) => v.startsWith('preserved-behavior:')) ||
        !checks.includes('relevant-static-build'))
    )
      throw new WorkflowError(400, 'Scoped verifier proof is incomplete.');
  }
}
