import {
  BATCH_SIZE,
  claim,
  KST,
  koreanDate,
  meter,
  MODEL,
  summaryItems,
  syncRequest,
  type NoticeClaim,
  type Receipt,
} from './contract';
import { listNotices, type Notice } from './feed';
import { snapshot } from './jobs';

export async function state(db: D1Database, now: number) {
  const today = koreanDate(now);
  const start = Date.parse(today) - KST;
  const monthStart = Date.parse(`${today.slice(0, 7)}-01`) - KST;
  const totals = db.prepare(`SELECT count(*) AS attempts, sum(task='summary' AND status='SUCCESS') AS summaries,
      sum(task='translation_en' AND status='SUCCESS') AS translations, sum(status='FAILED') AS failures,
      sum(status='SKIPPED') AS skipped, sum(calls) AS calls, sum(unmetered_calls) AS unmetered,
      sum(input_tokens) AS input, sum(cached_input_tokens) AS cached, sum(output_tokens) AS output,
      sum(CASE WHEN task='translation_en' THEN total_tokens ELSE 0 END) AS translation_tokens,
      sum(CASE WHEN task='translation_en' THEN estimated_nano_usd ELSE 0 END) AS translation_estimate,
      sum(estimated_nano_usd) AS estimate, count(*)-count(estimated_nano_usd) AS unpriced
      FROM notice_ai_usage WHERE finished_at >= ?`);
  const [feed, daily, monthly] = await db.batch<Record<string, number | null>>([
    db.prepare('SELECT latest,synced FROM notice_feed WHERE id=1'),
    totals.bind(start),
    totals.bind(monthStart),
  ]);
  return { ...feed!.results[0], today: daily!.results[0], month: monthly!.results[0] };
}

/** Resume a long catch-up without advancing the public cursor until the final page arrives. */
export async function refreshFeed(db: D1Database, now: number, list = listNotices) {
  const cursor = await db
    .prepare(`SELECT latest,
    coalesce((SELECT max(next_page) FROM notice_feed_pages),1) AS page,
    coalesce((SELECT min(started_at) FROM notice_feed_pages),?) AS started
    FROM notice_feed WHERE id=1`)
    .bind(now)
    .first<{ latest: number; page: number; started: number }>();
  if (!cursor) throw new Error('Missing notice feed cursor');
  const { latest, page, started } = cursor;
  const window = await snapshot(latest, started, list, page);
  if (window.nextPage) {
    await db
      .prepare('INSERT OR IGNORE INTO notice_feed_pages(next_page,started_at,rows_json) VALUES (?,?,?)')
      .bind(window.nextPage, started, JSON.stringify(window.rows))
      .run();
    return { synced: null, nextPage: window.nextPage };
  }
  if (page === 1) return { synced: await sync(db, window.rows, started, latest) };
  const previous = await db
    .prepare('SELECT rows_json FROM notice_feed_pages ORDER BY next_page')
    .all<{ rows_json: string }>();
  const notices = new Map<number, Omit<Notice, 'updatedAt'>>();
  for (const part of previous.results) {
    for (const row of syncRequest.parse(JSON.parse(part.rows_json))) if (!notices.has(row.id)) notices.set(row.id, row);
  }
  for (const row of window.rows) if (!notices.has(row.id)) notices.set(row.id, row);
  return { synced: await sync(db, [...notices.values()], started, latest) };
}

export async function sync(
  db: D1Database,
  notices: Omit<Notice, 'updatedAt'>[],
  now: number,
  latest: number,
  backfill = false,
) {
  if (!notices.length && backfill) return 0;
  const rows = syncRequest.parse(notices);
  const today = koreanDate(now);
  const top = new Set(
    rows
      .filter((row) => row.registeredAt === today)
      .sort((a, b) => b.hit - a.hit || b.id - a.id)
      .slice(0, 3)
      .map((row) => row.id),
  );
  const writes: D1PreparedStatement[] = [];
  for (let offset = 0; offset < rows.length; offset += 250) {
    const batch = JSON.stringify(
      rows.slice(offset, offset + 250).map((row, index) => ({
        ...row,
        queue: backfill || (latest === 0 ? offset + index < BATCH_SIZE : row.id > latest || top.has(row.id)),
      })),
    );
    writes.push(
      db
        .prepare(`UPDATE notice_translations SET status='WAIT',attempt=0,ready_at=NULL,run_id=NULL,
      title_en=NULL,content_en=NULL,summary_json=NULL,source_version=NULL,source_fingerprint=NULL,translated_at=NULL,failure=NULL
      WHERE article_id IN (SELECT s.article_id FROM json_each(?) j JOIN notice_summaries s ON s.article_id=j.value->>'$.id'
        WHERE s.title<>j.value->>'$.title' AND s.listed_at<=?)`)
        .bind(batch, now),
      db
        .prepare(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
      SELECT value->>'$.id',value->>'$.boardId',value->>'$.title',value->>'$.registeredAt',value->>'$.hit',?,
        CASE WHEN value->>'$.queue' THEN 'WAIT' ELSE 'LISTED' END FROM json_each(?) WHERE true
      ON CONFLICT(article_id) DO UPDATE SET board_id=excluded.board_id, title=excluded.title,
        registered_at=excluded.registered_at,hit=excluded.hit,listed_at=max(listed_at,excluded.listed_at),
        status=CASE WHEN title<>excluded.title OR (status='LISTED' AND excluded.status='WAIT') THEN 'WAIT' ELSE status END,
        summary_json=CASE WHEN title=excluded.title THEN summary_json END,
        summarized_at=CASE WHEN title=excluded.title THEN summarized_at END,
        source_fingerprint=CASE WHEN title=excluded.title THEN source_fingerprint END,
        attempt=CASE WHEN title=excluded.title THEN attempt ELSE 0 END,
        ready_at=CASE WHEN title=excluded.title THEN ready_at END,
        run_id=CASE WHEN title=excluded.title THEN run_id END
      WHERE listed_at<=?`)
        .bind(backfill ? 0 : now, batch, now),
      db
        .prepare(`INSERT INTO notice_translations(article_id,status)
      SELECT article_id,'WAIT' FROM notice_summaries WHERE status<>'LISTED' AND article_id IN (SELECT value->>'$.id' FROM json_each(?))
      ON CONFLICT(article_id) DO UPDATE SET status='WAIT',failure=NULL,ready_at=NULL,attempt=0
      WHERE notice_translations.failure='UNLISTED'`)
        .bind(batch),
    );
  }
  // Only a complete live sync owns the homepage and its high-water mark, including an empty listing.
  if (!backfill) {
    const highWater = rows.reduce((id, row) => Math.max(id, row.id), latest);
    writes.push(
      db
        .prepare(`UPDATE notice_feed SET latest=max(latest,?),synced=? WHERE id=1 AND (synced IS NULL OR synced<=?)`)
        .bind(highWater, now, now),
      db
        .prepare(`UPDATE notice_translations SET status='SKIPPED',failure='UNLISTED',ready_at=NULL
        WHERE status IN ('WAIT','FAILED') AND article_id IN (
          SELECT article_id FROM notice_summaries WHERE registered_at=? AND listed_at>0 AND listed_at<?)`)
        .bind(today, now),
      db.prepare('DELETE FROM notice_feed_pages WHERE started_at<=?').bind(now),
    );
  }
  await db.batch(writes);
  return rows.length;
}

export async function claimNext(db: D1Database, now: number, month: string | null) {
  const runId = crypto.randomUUID();
  const row = await db
    .prepare(`UPDATE notice_translations SET status='PROCESSING',run_id=?,ready_at=?,attempt=attempt+1
    WHERE article_id=(SELECT t.article_id FROM notice_translations t JOIN notice_summaries s USING(article_id)
      WHERE (t.status='WAIT' OR (t.status IN ('FAILED','PROCESSING') AND t.ready_at<=?))
        AND (? IS NULL OR substr(s.registered_at,1,7)=?)
      ORDER BY t.attempt, s.registered_at DESC, s.hit DESC, t.article_id DESC LIMIT 1)
    RETURNING article_id`)
    .bind(runId, now + 20 * 60_000, now, month, month)
    .first<{ article_id: number }>();
  if (!row) return null;
  const value = await db
    .prepare(`SELECT s.article_id AS id,s.board_id AS boardId,s.title,s.registered_at AS registeredAt,s.hit,t.run_id AS runId,
    s.source_fingerprint AS fingerprint,s.summary_json AS summary,s.status,t.title_en AS cachedTitle,t.source_version AS cachedVersion
    FROM notice_summaries s JOIN notice_translations t USING(article_id) WHERE s.article_id=? AND t.run_id=?`)
    .bind(row.article_id, runId)
    .first<
      NoticeClaim & {
        fingerprint: string | null;
        summary: string | null;
        status: string;
        cachedTitle: string | null;
        cachedVersion: string | null;
      }
    >();
  if (!value) return null;
  const { fingerprint, summary, status, cachedTitle, cachedVersion, ...job } = value;
  return {
    ...claim.parse(job),
    fingerprint,
    skipped: status === 'SKIPPED',
    cachedTitle,
    cachedVersion,
    items: status === 'SUCCESS' && summary ? summaryItems.parse(JSON.parse(summary)) : [],
  };
}

type Outcome = Pick<Receipt, 'status' | 'usage'> & { failure: string | null };
function ledger(
  db: D1Database,
  table: 'notice_summary_runs' | 'notice_translation_runs',
  job: NoticeClaim,
  result: Outcome,
  now: number,
) {
  const measured = meter(result.usage);
  return db
    .prepare(`INSERT INTO ${table}(run_id,article_id,model,status,failure,finished_at,calls,unmetered_calls,
      input_tokens,cached_input_tokens,output_tokens,estimated_nano_usd,usage_json)
      SELECT run_id,article_id,?,?,?,?,?,?,?,?,?,?,? FROM notice_translations
      WHERE run_id=? AND article_id=? AND status='PROCESSING' ON CONFLICT(run_id) DO NOTHING`)
    .bind(
      MODEL,
      result.status,
      result.failure,
      now,
      result.usage.length,
      measured.unknown,
      measured.input,
      measured.cached,
      measured.output,
      measured.estimate,
      JSON.stringify(result.usage),
      job.runId,
      job.id,
    );
}

/** Save a completed summary before translating. A translation retry must reuse the Korean result. */
export async function saveSummary(db: D1Database, job: NoticeClaim, result: Receipt, now: number, fromSource = false) {
  const update = db
    .prepare(`UPDATE notice_summaries SET status=?,source_fingerprint=?,model=?,summary_json=?,summarized_at=?,
    run_id=NULL,attempt=attempt+1,ready_at=NULL WHERE article_id=? AND title=? AND EXISTS
    (SELECT 1 FROM notice_translations WHERE article_id=? AND run_id=? AND status='PROCESSING') RETURNING article_id`)
    .bind(
      result.status,
      result.fingerprint,
      fromSource ? null : MODEL,
      result.items.length ? JSON.stringify(result.items) : null,
      result.status === 'SUCCESS' ? now : null,
      job.id,
      job.title,
      job.id,
      job.runId,
    );
  const rows = await db.batch(fromSource ? [update] : [ledger(db, 'notice_summary_runs', job, result, now), update]);
  return rows.at(-1)!.results.length === 1;
}

export interface EnglishResult extends Outcome {
  version: string | null;
  fingerprint: string | null;
  translated?: { title: string; content: string; items: { icon: string; text: string }[] };
}
export async function finish(db: D1Database, job: NoticeClaim, result: EnglishResult, now: number) {
  const data = result.translated;
  const records = await db.batch([
    ledger(db, 'notice_translation_runs', job, result, now),
    db
      .prepare(`UPDATE notice_translations SET status=?,source_version=?,source_fingerprint=?,model=?,title_en=?,content_en=?,
      summary_json=?,translated_at=?,run_id=NULL,failure=?,ready_at=CASE WHEN ?='FAILED' AND attempt<3 THEN ?+attempt*300000 END
      WHERE article_id=? AND run_id=? AND status='PROCESSING' AND EXISTS
        (SELECT 1 FROM notice_summaries WHERE article_id=? AND title=?) RETURNING article_id`)
      .bind(
        result.status,
        result.version,
        result.fingerprint,
        MODEL,
        data?.title ?? null,
        data?.content ?? null,
        data ? JSON.stringify(data.items) : null,
        data ? now : null,
        result.failure,
        result.status,
        now,
        job.id,
        job.runId,
        job.id,
        job.title,
      ),
  ]);
  return records[1]!.results.length === 1;
}
