import { configuration, identityKey, validateIdentity } from './index';
import { buildIssueDraft } from './issue-evidence';
import type { App, Env, Identity } from './types';

const ISSUE_PREFIX = 'https://github.com/BCSDLab/BCSD_united/issues/';
const PAGE_SIZE = 50;
const RECEIPT_TIMEOUT = 5 * 60_000;
type Pending = { identity_key: string; identity: string; enqueued_at: number };
type PublishedIssue = { number: number; source: 'cloudflare' | 'sentry'; project: string; app: App };

export function initializeIssueReports(sql: SqlStorage) {
  sql.exec(`CREATE TABLE IF NOT EXISTS issue_reports (
    identity_key TEXT PRIMARY KEY, issue_url TEXT, started_at INTEGER NOT NULL, receipt_id TEXT,
    draft TEXT, retry_at INTEGER
  )`);
  const columns = new Set(
    sql
      .exec<{ name: string }>('PRAGMA table_info(issue_reports)')
      .toArray()
      .map((c) => c.name),
  );
  if (!columns.has('receipt_id')) sql.exec('ALTER TABLE issue_reports ADD COLUMN receipt_id TEXT');
  if (!columns.has('draft')) sql.exec('ALTER TABLE issue_reports ADD COLUMN draft TEXT');
  if (!columns.has('retry_at')) sql.exec('ALTER TABLE issue_reports ADD COLUMN retry_at INTEGER');
  // A single GitHub report may represent multiple provider groups from the same request.
  sql.exec('CREATE INDEX IF NOT EXISTS issue_receipts ON issue_reports(receipt_id)');
}

// Only previously authenticated rows may use their original policy after rotation.
// The account, Worker, application and complete immutable key must still match.
function storedIdentity(env: Env, key: string, raw: string | null): Identity {
  const config = configuration(env);
  const [source, account, policy, worker, sourceId] = key.split('/');
  const candidate = raw ? JSON.parse(raw) : null;
  if (source !== 'cloudflare') {
    const identity = validateIdentity(candidate, config);
    if (identityKey(identity) !== key) throw new Error('Unexpected issue identity');
    return identity;
  }
  const registered = config.cloudflare.find((s) => s.accountId === account && s.workerName === worker);
  if (!registered || !/^[0-9a-f]{32}$/.test(policy)) throw new Error('Cloudflare source no longer registered');
  // Historical grouped reports predate the jobs table entry for the same identity.
  const identity = validateIdentity(
    candidate ?? {
      source,
      sourceId,
      project: worker,
      app: registered.app,
      scope: { accountId: account, policyId: policy, workerName: worker },
    },
    { ...config, cloudflare: [{ ...registered, policyId: policy }] },
  );
  if (identityKey(identity) !== key) throw new Error('Unexpected issue identity');
  return identity;
}

/** One confirmed report at a time. The caller can neither supply a provider URL nor enumerate unreported errors. */
export async function issueEvidence(env: Env, sql: SqlStorage, number: number, after: number) {
  const rows = sql
    .exec<{
      cursor: number;
      identity_key: string;
      identity: string | null;
      observed: number;
      receipt_id: string;
    }>(
      `SELECT r.rowid AS cursor,r.identity_key,j.identity,coalesce(j.enqueued_at,r.started_at) AS observed,r.receipt_id
      FROM issue_reports r LEFT JOIN jobs j USING(identity_key)
      WHERE r.issue_url=? AND r.rowid>? AND r.receipt_id IS NOT NULL ORDER BY r.rowid LIMIT 2`,
      `${ISSUE_PREFIX}${number}`,
      after,
    )
    .toArray();
  const row = rows[0];
  if (!row) return { status: 'not-found' };
  const identity = storedIdentity(env, row.identity_key, row.identity);
  const draft = await buildIssueDraft(env, identity, row.observed);
  const marker = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(row.receipt_id)));
  return {
    status: 'evidence',
    number,
    marker: Array.from(marker, (b) => b.toString(16).padStart(2, '0')).join(''),
    draft,
    nextAfter: rows.length > 1 ? row.cursor : null,
  };
}

/** One durable reservation before handing a sanitized draft to the separate GitHub writer. */
export async function nextIssue(env: Env, storage: DurableObjectStorage) {
  const sql = storage.sql;
  const now = Date.now();
  // The draft may have been lost in transit. Redeliver the same public projection
  // and marker, never a fresh identity. The bot reconciles the marker before POST.
  const retry = sql
    .exec<{ draft: string }>(
      `UPDATE issue_reports SET retry_at=? WHERE identity_key=(
       SELECT identity_key FROM issue_reports WHERE issue_url IS NULL AND draft IS NOT NULL AND retry_at<=?
       ORDER BY retry_at LIMIT 1
     ) RETURNING draft`,
      now + RECEIPT_TIMEOUT,
      now,
    )
    .toArray()[0];
  if (retry)
    return JSON.parse(retry.draft) as Awaited<ReturnType<typeof buildIssueDraft>> & {
      status: 'ready';
      receiptId: string;
    };
  // Rows queued during the deployment gap have no outcome. Never release prior holds or replay failures.
  // Set a retry deadline before network I/O so failed provider reads do not block other reports.
  const row = sql
    .exec<Pending>(
      `UPDATE jobs SET attempt=attempt+1, outcome='issue-pending',
       deadline_at=? + min(3600000, 60000 * (1 << min(attempt,6)))
     WHERE run_id=(SELECT run_id FROM jobs WHERE status='queued'
       AND ((? AND outcome IS NULL) OR outcome='issue-pending') AND (deadline_at IS NULL OR deadline_at<=?)
       AND (identity_key LIKE 'sentry/%' OR identity_key LIKE 'cloudflare/%')
       ORDER BY attempt, enqueued_at, run_id LIMIT 1)
     RETURNING identity_key,identity,enqueued_at`,
      now,
      env.ERROR_DELIVERY === 'verified-fix' ? 0 : 1,
      now,
    )
    .toArray()[0];
  if (!row) return { status: 'idle' };
  const key = row.identity_key;
  const identity = storedIdentity(env, key, row.identity);
  const finish = (outcome: 'issue-ambiguous' | 'issue-published' | 'issue-suppressed') => {
    sql.exec(
      "UPDATE jobs SET status=?, outcome=?, deadline_at=NULL WHERE identity_key=? AND status='queued'",
      outcome === 'issue-ambiguous' ? 'failed' : 'completed',
      outcome,
      key,
    );
  };
  const prior = () =>
    sql
      .exec<{ issue_url: string | null }>('SELECT issue_url FROM issue_reports WHERE identity_key=?', key)
      .toArray()[0];
  const existing = prior();
  if (existing) {
    finish(existing.issue_url ? 'issue-published' : 'issue-ambiguous');
    return existing.issue_url ? { status: 'duplicate', issueUrl: existing.issue_url } : { status: 'idle' };
  }
  const draft = await buildIssueDraft(env, identity, row.enqueued_at);
  if (!draft) {
    finish('issue-suppressed');
    return { status: 'suppressed' };
  }
  const ready = { ...draft, status: 'ready', receiptId: crypto.randomUUID() };
  const reserved = storage.transactionSync(() => {
    if (prior()) return false;
    sql.exec(
      `INSERT INTO issue_reports(identity_key,started_at,receipt_id,draft,retry_at) VALUES (?,?,?,?,?)`,
      key,
      now,
      ready.receiptId,
      JSON.stringify(ready),
      now + RECEIPT_TIMEOUT,
    );
    sql.exec(
      "UPDATE jobs SET outcome='issue-awaiting-receipt',deadline_at=NULL WHERE identity_key=? AND status='queued'",
      key,
    );
    return true;
  });
  if (!reserved) return { status: 'idle' };
  await storage.sync();
  return ready;
}

/** Acknowledge a matching live replay without inventing a GitHub URL. Keep the receipt for lost replies. */
export async function suppressIssue(storage: DurableObjectStorage, receiptId: string) {
  const sql = storage.sql;
  const accepted = storage.transactionSync(() => {
    const rows = sql
      .exec<{ identity_key: string; draft: string | null; outcome: string }>(
        `SELECT r.identity_key,r.draft,j.outcome FROM issue_reports r JOIN jobs j USING(identity_key)
         WHERE r.receipt_id=? AND r.issue_url IS NULL`,
        receiptId,
      )
      .toArray();
    if (rows.length !== 1) return false;
    const row = rows[0];
    if (row.outcome === 'issue-suppressed') return true;
    if (row.outcome !== 'issue-awaiting-receipt' || !row.draft || JSON.parse(row.draft).notFoundCandidate !== true)
      return false;
    sql.exec('UPDATE issue_reports SET draft=NULL,retry_at=NULL WHERE identity_key=?', row.identity_key);
    sql.exec("UPDATE jobs SET status='completed',outcome='issue-suppressed' WHERE identity_key=?", row.identity_key);
    return true;
  });
  if (accepted) await storage.sync();
  return accepted;
}

export async function confirmIssue(storage: DurableObjectStorage, receiptId: string, issueUrl: string) {
  const sql = storage.sql;
  const accepted = storage.transactionSync(() => {
    const rows = sql
      .exec<{ issue_url: string | null; outcome: string | null }>(
        'SELECT r.issue_url,j.outcome FROM issue_reports r LEFT JOIN jobs j USING(identity_key) WHERE r.receipt_id=?',
        receiptId,
      )
      .toArray();
    if (
      !rows.length ||
      rows.some((row) => row.outcome === 'issue-suppressed' || (row.issue_url && row.issue_url !== issueUrl))
    )
      return false;
    sql.exec(
      'UPDATE issue_reports SET issue_url=?,draft=NULL,retry_at=NULL WHERE receipt_id=? AND issue_url IS NULL',
      issueUrl,
      receiptId,
    );
    sql.exec(
      `UPDATE jobs SET status='completed', outcome='issue-published'
      WHERE outcome IN ('issue-ambiguous','issue-awaiting-receipt') AND identity_key IN (SELECT identity_key FROM issue_reports WHERE receipt_id=?)`,
      receiptId,
    );
    return true;
  });
  if (accepted) await storage.sync();
  return accepted;
}

/** Only confirmed issue numbers and allowlisted source metadata leave the private ledger. */
export function listIssues(env: Env, sql: SqlStorage, after: number) {
  const config = configuration(env);
  const rows = sql
    .exec<{ number: number; issue_url: string; key: string }>(
      `SELECT CAST(substr(issue_url, ?) AS INTEGER) AS number, issue_url, min(identity_key) AS key
     FROM issue_reports WHERE issue_url IS NOT NULL AND number > ?
     GROUP BY issue_url ORDER BY number LIMIT ?`,
      ISSUE_PREFIX.length + 1,
      after,
      PAGE_SIZE + 1,
    )
    .toArray();
  const issues: PublishedIssue[] = [];
  for (const { number, issue_url, key } of rows) {
    if (issues.length === PAGE_SIZE) break;
    if (!Number.isSafeInteger(number) || issue_url !== `${ISSUE_PREFIX}${number}`)
      throw new Error('Invalid issue receipt');
    const [source, scope, projectOrPolicy, worker] = key.split('/');
    if (source === 'sentry' && scope === config.organization && config.projects.has(projectOrPolicy)) {
      issues.push({ number, source, project: projectOrPolicy, app: 'web' });
    } else if (source === 'cloudflare') {
      // The immutable receipt key already names the authenticated Worker. Policy
      // IDs can rotate between intake and the fourteen-day eligibility check.
      const item = config.cloudflare.find((s) => s.accountId === scope && s.workerName === worker);
      if (!item) throw new Error('Unrecognized Cloudflare receipt');
      issues.push({ number, source, project: item.workerName, app: item.app });
    } else throw new Error('Unrecognized provider receipt');
  }
  return { status: 'published-issues', issues, nextAfter: rows.length > PAGE_SIZE ? issues.at(-1)!.number : null };
}
