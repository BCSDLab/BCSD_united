import { timingSafeEqual } from 'node:crypto';
import { BATCH_SIZE, KST, koreanDate, meter, receipt, syncRequest, type Receipt } from './contract';

interface Env {
  DB: D1Database;
  NOTICE_EXECUTOR_TOKEN: string;
}
const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });
const day = 86_400_000;

async function state(db: D1Database, now: number) {
  const start = Math.floor((now + KST) / day) * day - KST;
  const [feed, usage] = await db.batch<Record<string, number | null>>([
    db.prepare('SELECT coalesce(max(article_id),0) AS latest, max(listed_at) AS synced FROM notice_summaries'),
    db
      .prepare(`SELECT count(*) AS attempts, sum(status='SUCCESS') AS summaries, sum(status='FAILED') AS failures,
      sum(status='SKIPPED') AS skipped, sum(calls) AS calls, sum(unmetered_calls) AS unmetered,
      sum(input_tokens) AS input, sum(cached_input_tokens) AS cached, sum(output_tokens) AS output,
      sum(estimated_nano_usd) AS estimate, count(*)-count(estimated_nano_usd) AS unpriced
      FROM notice_summary_runs WHERE finished_at >= ?`)
      .bind(start),
  ]);
  return reply({ ...feed!.results[0], today: usage!.results[0] });
}

async function sync(db: D1Database, payload: unknown, now: number) {
  const parsed = syncRequest.safeParse(payload);
  if (!parsed.success) return reply({ error: 'invalid-list' }, 400);
  const rows = parsed.data;
  const latest = await db.prepare('SELECT max(article_id) AS latest FROM notice_summaries').first<number>('latest');
  const today = koreanDate(now);
  const top = new Set(
    rows
      .filter((row) => row.registeredAt === today)
      .sort((a, b) => b.hit - a.hit || b.id - a.id)
      .slice(0, 3)
      .map((row) => row.id),
  );
  const batch = rows.map((row, index) => ({
    ...row,
    queue: latest === null ? index < BATCH_SIZE : row.id > latest || top.has(row.id),
  }));
  // List requests refresh rankings, not summary freshness: the origin touches updated_at even on a detail read.
  await db
    .prepare(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
    SELECT value->>'$.id',value->>'$.boardId',value->>'$.title',value->>'$.registeredAt',value->>'$.hit',?,
      CASE WHEN value->>'$.queue' THEN 'WAIT' ELSE 'LISTED' END FROM json_each(?) WHERE true
    ON CONFLICT(article_id) DO UPDATE SET board_id=excluded.board_id, title=excluded.title,
      registered_at=excluded.registered_at, hit=excluded.hit, listed_at=excluded.listed_at,
      status=CASE WHEN title<>excluded.title OR (status='LISTED' AND excluded.status='WAIT') THEN 'WAIT' ELSE status END,
      summary_json=CASE WHEN title=excluded.title THEN summary_json END,
      summarized_at=CASE WHEN title=excluded.title THEN summarized_at END,
      source_fingerprint=CASE WHEN title=excluded.title THEN source_fingerprint END,
      attempt=CASE WHEN title=excluded.title THEN attempt ELSE 0 END,
      ready_at=CASE WHEN title=excluded.title THEN ready_at END,
      run_id=CASE WHEN title=excluded.title THEN run_id END
    WHERE excluded.listed_at >= listed_at`)
    .bind(now, JSON.stringify(batch))
    .run();
  return reply({ synced: rows.length });
}

async function claimNext(db: D1Database, now: number) {
  const job = await db
    .prepare(`UPDATE notice_summaries SET status='PROCESSING',run_id=?,ready_at=?,attempt=attempt+1
    WHERE article_id=(SELECT article_id FROM notice_summaries
      WHERE (status='WAIT' OR (status IN ('FAILED','PROCESSING') AND ready_at<=?))
      ORDER BY attempt, registered_at DESC, hit DESC, article_id DESC LIMIT 1)
    RETURNING article_id AS id,board_id AS boardId,title,registered_at AS registeredAt,hit,run_id AS runId`)
    .bind(crypto.randomUUID(), now + 10 * 60_000, now)
    .first();
  return reply({ job });
}

async function finish(db: D1Database, result: Receipt, now: number) {
  const usage = meter(result.usage);
  // Commit the token ledger and the matching lease together. A lost acknowledgement never bills a second time.
  const records = await db.batch([
    db
      .prepare(`INSERT INTO notice_summary_runs(run_id,article_id,model,status,failure,finished_at,calls,unmetered_calls,
      input_tokens,cached_input_tokens,output_tokens,estimated_nano_usd,usage_json)
      SELECT run_id,article_id,?,?,?,?,?,?,?,?,?,?,? FROM notice_summaries
      WHERE run_id=? AND article_id=? AND status='PROCESSING' ON CONFLICT(run_id) DO NOTHING`)
      .bind(
        result.model,
        result.status,
        result.failure,
        now,
        result.usage.length,
        usage.unknown,
        usage.input,
        usage.cached,
        usage.output,
        usage.estimate,
        JSON.stringify(result.usage),
        result.runId,
        result.articleId,
      ),
    db
      .prepare(`UPDATE notice_summaries SET status=?,source_fingerprint=?,model=?,summary_json=?,summarized_at=?,run_id=NULL,
      ready_at=CASE WHEN ?='FAILED' AND attempt < 3 THEN ? + attempt*300000 END
      WHERE article_id=? AND run_id=? AND status='PROCESSING'`)
      .bind(
        result.status,
        result.fingerprint,
        result.model,
        result.items.length ? JSON.stringify(result.items) : null,
        result.status === 'SUCCESS' ? now : null,
        result.status,
        now,
        result.articleId,
        result.runId,
      ),
    db
      .prepare('SELECT run_id FROM notice_summary_runs WHERE run_id=? AND article_id=?')
      .bind(result.runId, result.articleId),
  ]);
  return records[2]!.results.length ? reply({ saved: result.runId }) : reply({ error: 'stale-claim' }, 409);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.search) return reply({ error: 'not-found' }, 404);
    const authorization = Buffer.from(request.headers.get('Authorization') ?? '');
    const expected = Buffer.from(`Bearer ${env.NOTICE_EXECUTOR_TOKEN}`);
    if (
      !env.NOTICE_EXECUTOR_TOKEN ||
      env.NOTICE_EXECUTOR_TOKEN.length < 32 ||
      authorization.length !== expected.length ||
      !timingSafeEqual(authorization, expected)
    )
      return reply({ error: 'unauthorized' }, 401);
    const now = Date.now();
    if (url.pathname === '/state') return state(env.DB, now);
    if (url.pathname === '/claim') return claimNext(env.DB, now);
    if (url.pathname !== '/sync' && url.pathname !== '/result') return reply({ error: 'not-found' }, 404);
    const length = Number(request.headers.get('Content-Length'));
    if (
      !Number.isSafeInteger(length) ||
      length < 1 ||
      length > 512 * 1024 ||
      request.headers.get('Content-Type') !== 'application/json'
    )
      return reply({ error: 'invalid-body' }, 400);
    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return reply({ error: 'invalid-json' }, 400);
    }
    if (url.pathname === '/sync') return sync(env.DB, payload, now);
    const result = receipt.safeParse(payload);
    return result.success ? finish(env.DB, result.data, now) : reply({ error: 'invalid-receipt' }, 400);
  },
} satisfies ExportedHandler<Env>;
