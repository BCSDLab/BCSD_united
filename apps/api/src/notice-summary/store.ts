import { noticeResourceVersion } from '@koin/notice-source';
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
import { isPortalBoard } from './portal';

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
      sum(task='daily_news' AND status='SUCCESS') AS digests,
      sum(CASE WHEN task='daily_news' THEN total_tokens ELSE 0 END) AS digest_tokens,
      sum(CASE WHEN task='daily_news' THEN estimated_nano_usd ELSE 0 END) AS digest_estimate,
      sum(estimated_nano_usd) AS estimate, count(*)-count(estimated_nano_usd) AS unpriced
      FROM notice_ai_usage WHERE finished_at >= ?`);
  const [feed, daily, monthly] = await db.batch<Record<string, number | null>>([
    db.prepare('SELECT latest,synced FROM notice_feed WHERE id=1'),
    totals.bind(start),
    totals.bind(monthStart),
  ]);
  return { ...feed!.results[0], today: daily!.results[0], month: monthly!.results[0] };
}

const PUBLISHED_IDS = `SELECT value->>'$.id' FROM json_each(
  (SELECT source_key FROM notice_daily WHERE checked_at IS NOT NULL ORDER BY day DESC LIMIT 1)
)`;

/** Resume a long catch-up without advancing the public cursor until the final page arrives. */
export async function refreshFeed(db: D1Database, now: number, list = listNotices) {
  const cursor = await db
    .prepare(`SELECT latest,
    (SELECT day FROM notice_daily WHERE checked_at IS NOT NULL ORDER BY day DESC LIMIT 1) AS published,
    coalesce((SELECT max(next_page) FROM notice_feed_pages),1) AS page,
    coalesce((SELECT min(started_at) FROM notice_feed_pages),?) AS started
    FROM notice_feed WHERE id=1`)
    .bind(now)
    .first<{ latest: number; page: number; started: number; published: string | null }>();
  if (!cursor) throw new Error('Missing notice feed cursor');
  const { latest, page, started, published } = cursor;
  const window = await snapshot(latest, started, list, page, published ?? undefined);
  if (window.nextPage) {
    await db
      .prepare('INSERT OR IGNORE INTO notice_feed_pages(next_page,started_at,rows_json) VALUES (?,?,?)')
      .bind(window.nextPage, started, JSON.stringify(window.rows))
      .run();
    return { synced: null, nextPage: window.nextPage, daily: null };
  }
  async function publish(rows: typeof window.rows) {
    const synced = await sync(db, rows, started, latest);
    const date = koreanDate(started);
    // A resumed older window advances the cursor, but cannot stand in for today's collection.
    if (date !== koreanDate(now)) return { synced, nextPage: 1, daily: null };
    // Unchanged bodies reuse translations, including yesterday's still-visible citations.
    await db
      .prepare(`UPDATE notice_translations SET verified_at=NULL
      WHERE status='SUCCESS' AND verified_at<? AND article_id IN
        (SELECT article_id FROM notice_summaries WHERE listed_at=? AND
          (registered_at=? OR article_id IN (${PUBLISHED_IDS})))`)
      .bind(started, started, date)
      .run();
    const hasNews = rows.some((row) => row.registeredAt === date && isPortalBoard(row.boardId));
    return { synced, nextPage: null, daily: hasNews ? { date, syncedAt: started } : null };
  }
  if (page === 1) return publish(window.rows);
  const previous = await db
    .prepare('SELECT rows_json FROM notice_feed_pages ORDER BY next_page')
    .all<{ rows_json: string }>();
  const notices = new Map<number, Omit<Notice, 'updatedAt'>>();
  for (const part of previous.results) {
    for (const row of syncRequest.parse(JSON.parse(part.rows_json))) if (!notices.has(row.id)) notices.set(row.id, row);
  }
  for (const row of window.rows) if (!notices.has(row.id)) notices.set(row.id, row);
  return publish([...notices.values()]);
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
  const writes: D1PreparedStatement[] = [];
  for (let offset = 0; offset < rows.length; offset += 250) {
    const batch = JSON.stringify(
      rows.slice(offset, offset + 250).map((row, index) => ({
        ...row,
        queue: backfill || row.registeredAt === today || (latest === 0 ? offset + index < BATCH_SIZE : row.id > latest),
      })),
    );
    writes.push(
      db
        .prepare(`UPDATE notice_translations SET status='WAIT',attempt=0,ready_at=NULL,run_id=NULL,
      title_en=NULL,content_en=NULL,summary_json=NULL,source_version=NULL,body_version=NULL,source_fingerprint=NULL,translated_at=NULL,failure=NULL
      WHERE article_id IN (SELECT s.article_id FROM json_each(?) j JOIN notice_summaries s ON s.article_id=j.value->>'$.id'
        WHERE (s.title<>j.value->>'$.title' OR s.board_id<>j.value->>'$.boardId') AND s.listed_at<=?)`)
        .bind(batch, now),
      db
        .prepare(`INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
      SELECT value->>'$.id',value->>'$.boardId',value->>'$.title',value->>'$.registeredAt',0,?,
        CASE WHEN value->>'$.queue' THEN 'WAIT' ELSE 'LISTED' END FROM json_each(?) WHERE true
      ON CONFLICT(article_id) DO UPDATE SET board_id=excluded.board_id, title=excluded.title,
        registered_at=excluded.registered_at,listed_at=max(listed_at,excluded.listed_at),
        portal_num=CASE WHEN title=excluded.title AND board_id=excluded.board_id THEN portal_num END,
        hit=CASE WHEN title=excluded.title AND board_id=excluded.board_id THEN hit ELSE 0 END,
        status=CASE WHEN title<>excluded.title OR board_id<>excluded.board_id OR (status='LISTED' AND excluded.status='WAIT') THEN 'WAIT' ELSE status END,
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
      ON CONFLICT(article_id) DO UPDATE SET
        status=CASE WHEN failure='UNLISTED' THEN 'WAIT' ELSE status END,
        failure=NULL,ready_at=NULL,attempt=0,verified_at=NULL
      WHERE failure='UNLISTED' OR (? AND status='SUCCESS' AND run_id IS NULL)`)
        .bind(batch, Number(backfill)),
    );
  }
  // Only a complete live sync owns the homepage and its high-water mark, including an empty listing.
  if (!backfill) {
    const highWater = rows.reduce((id, row) => Math.max(id, row.id), latest);
    writes.push(
      db
        .prepare(`UPDATE notice_feed SET latest=max(latest,?),synced=?,
          batch_finished_at=(SELECT max(finished_at) FROM notice_batch WHERE finished_at<=?)
          WHERE id=1 AND (synced IS NULL OR synced<=?)`)
        .bind(highWater, now, now, now),
      db
        .prepare(`UPDATE notice_translations SET status='SKIPPED',failure='UNLISTED',ready_at=NULL,run_id=NULL
        WHERE status IN ('WAIT','FAILED','PROCESSING') AND article_id IN (
          SELECT article_id FROM notice_summaries WHERE registered_at=? AND listed_at>0 AND listed_at<?)`)
        .bind(today, now),
      db.prepare('DELETE FROM notice_feed_pages WHERE started_at<=?').bind(now),
    );
  }
  await db.batch(writes);
  return rows.length;
}

const NEXT_NOTICE = `SELECT t.article_id FROM notice_translations t JOIN notice_summaries s USING(article_id)
      WHERE (t.status='WAIT' OR (t.status IN ('FAILED','PROCESSING') AND t.ready_at<=?)
        OR (t.status='SUCCESS' AND t.verified_at IS NULL AND (t.run_id IS NULL OR t.ready_at<=?) AND
          (? IS NOT NULL OR s.registered_at=? OR s.article_id IN (${PUBLISHED_IDS}))))
        AND (? IS NULL OR substr(s.registered_at,1,7)=?)
        AND (s.registered_at<>? OR s.listed_at=0 OR s.listed_at=(SELECT synced FROM notice_feed WHERE id=1))
      ORDER BY t.status='SUCCESS',t.attempt,s.registered_at DESC,t.article_id DESC LIMIT 1`;

function noticeBindings(now: number, month: string | null) {
  const today = koreanDate(now);
  return [now, now, month, today, month, month, today];
}

export async function hasPendingNotice(db: D1Database, now: number) {
  return (
    (await db
      .prepare(NEXT_NOTICE)
      .bind(...noticeBindings(now, null))
      .first()) !== null
  );
}

export async function claimNext(db: D1Database, now: number, month: string | null) {
  const runId = crypto.randomUUID();
  const row = await db
    .prepare(`UPDATE notice_translations SET status=CASE WHEN status='SUCCESS' THEN status ELSE 'PROCESSING' END,
    run_id=?,ready_at=?,attempt=attempt+1
    WHERE article_id=(${NEXT_NOTICE})
    RETURNING article_id,status`)
    .bind(runId, now + 20 * 60_000, ...noticeBindings(now, month))
    .first<{ article_id: number; status: string }>();
  if (!row) return null;
  const value = await db
    .prepare(`SELECT s.article_id AS id,s.board_id AS boardId,s.title,s.registered_at AS registeredAt,t.run_id AS runId,
    s.source_fingerprint AS fingerprint,s.summary_json AS summary,s.status,t.title_en AS cachedTitle,
    t.source_version AS cachedVersion,t.body_version AS cachedBody
    FROM notice_summaries s JOIN notice_translations t USING(article_id) WHERE s.article_id=? AND t.run_id=?`)
    .bind(row.article_id, runId)
    .first<
      NoticeClaim & {
        fingerprint: string | null;
        summary: string | null;
        status: string;
        cachedTitle: string | null;
        cachedVersion: string | null;
        cachedBody: string | null;
      }
    >();
  if (!value) return null;
  const { fingerprint, summary, status, cachedTitle, cachedVersion, cachedBody, ...job } = value;
  return {
    ...claim.parse(job),
    verifying: row.status === 'SUCCESS',
    fingerprint,
    skipped: status === 'SKIPPED',
    cachedTitle,
    cachedVersion,
    cachedBody,
    items: status === 'SUCCESS' && summary ? summaryItems.parse(JSON.parse(summary)) : [],
  };
}

/** 검증 중에는 게시된 번역을 유지한다. 변경이 확인된 시점에만 기존 번역을 내린다. */
export async function markTranslationChanged(db: D1Database, job: NoticeClaim) {
  const changed = await db
    .prepare(`UPDATE notice_translations SET status='PROCESSING'
    WHERE article_id=? AND run_id=? AND status='SUCCESS' RETURNING article_id`)
    .bind(job.id, job.runId)
    .first();
  if (!changed) throw new Error('Stale verification lease');
}

/** 원문 검증만 마친 경우에는 기존 번역과 모델 원장을 덮어쓰지 않는다. */
export async function keepTranslation(
  db: D1Database,
  job: NoticeClaim,
  now: number,
  source?: { version: string | null; bodyVersion: string; portalNum: number | null },
) {
  const writes: D1PreparedStatement[] = [];
  if (source)
    writes.push(
      db
        .prepare(`UPDATE notice_summaries SET portal_num=? WHERE article_id=? AND
    EXISTS (SELECT 1 FROM notice_translations WHERE article_id=? AND run_id=?)`)
        .bind(source.portalNum, job.id, job.id, job.runId),
    );
  writes.push(
    db
      .prepare(`UPDATE notice_translations SET status='SUCCESS',run_id=NULL,ready_at=NULL,attempt=0,
    source_version=coalesce(?,source_version),body_version=coalesce(?,body_version),verified_at=?
    WHERE article_id=? AND run_id=? RETURNING article_id`)
      .bind(source?.version ?? null, source?.bodyVersion ?? null, source ? now : 0, job.id, job.runId),
  );
  if (!(await db.batch(writes)).at(-1)!.results.length) throw new Error('Stale verification lease');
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
  reusedSummaryHtml?: string;
  bodyVersion?: string;
  portalNum?: number | null;
  fingerprint: string | null;
  translated?: { title: string; content: string; items: { icon: string; text: string }[] };
}

/** 재수집 때 요약과 참조 대상이 모두 그대로면 기사 내용·순위는 건드리지 않고 해당 인용의 버전만 갱신한다. */
async function renewCitation(db: D1Database, job: NoticeClaim, result: EnglishResult) {
  if (!result.reusedSummaryHtml || !result.translated || !result.bodyVersion || !result.portalNum) return null;
  const previous = await db
    .prepare(`SELECT ref.key AS slot,ref.value AS citation,t.content_en AS html
      FROM notice_daily d JOIN json_each(d.source_key) ref
      JOIN notice_summaries s ON s.article_id=ref.value->>'$.id' AND s.registered_at=d.day
      JOIN notice_translations t USING(article_id)
      WHERE d.day=? AND d.checked_at IS NOT NULL AND s.article_id=? AND s.portal_num=? AND s.title=?
        AND s.status='SUCCESS' AND s.source_fingerprint=? AND s.source_fingerprint=ref.value->>'$.fingerprint'
        AND t.source_fingerprint=s.source_fingerprint AND t.body_version=ref.value->>'$.version'
        AND t.run_id=? AND t.status='PROCESSING'`)
    .bind(job.registeredAt, job.id, result.portalNum, job.title, result.fingerprint, job.runId)
    .first<{ slot: number; citation: string; html: string | null }>();
  if (!previous?.html) return null;
  const [oldResources, newResources] = await Promise.all([
    noticeResourceVersion(previous.html),
    noticeResourceVersion(result.reusedSummaryHtml),
  ]);
  if (oldResources !== newResources) return null;
  // 동시에 다른 인용을 확인해도 해당 위치만 비교·교체한다. 임대가 바뀐 실행기는 갱신할 수 없다.
  const path = `$[${previous.slot}]`;
  return db
    .prepare(`UPDATE notice_daily SET source_key=json_replace(source_key,?,?)
      WHERE day=? AND checked_at IS NOT NULL AND json_extract(source_key,?)=?
        AND EXISTS (SELECT 1 FROM notice_translations WHERE article_id=? AND run_id=? AND status='PROCESSING')`)
    .bind(`${path}.version`, result.bodyVersion, job.registeredAt, path, previous.citation, job.id, job.runId);
}

export async function finish(db: D1Database, job: NoticeClaim, result: EnglishResult, now: number) {
  const data = result.translated;
  const citation = result.reusedSummaryHtml ? await renewCitation(db, job, result) : null;
  const records = await db.batch([
    ...(citation ? [citation] : []),
    ledger(db, 'notice_translation_runs', job, result, now),
    db
      .prepare(`UPDATE notice_summaries SET portal_num=? WHERE article_id=? AND board_id=? AND title=?
      AND EXISTS (SELECT 1 FROM notice_translations WHERE article_id=? AND run_id=? AND status='PROCESSING')`)
      .bind(result.portalNum ?? null, job.id, job.boardId, job.title, job.id, job.runId),
    db
      .prepare(`UPDATE notice_translations SET status=?,source_version=?,body_version=?,source_fingerprint=?,model=?,title_en=?,content_en=?,
      summary_json=?,translated_at=?,verified_at=?,run_id=NULL,failure=?,ready_at=CASE WHEN ?='FAILED' AND attempt<3 THEN ?+attempt*300000 END
      WHERE article_id=? AND run_id=? AND status='PROCESSING' AND EXISTS
        (SELECT 1 FROM notice_summaries WHERE article_id=? AND title=?) RETURNING article_id`)
      .bind(
        result.status,
        result.version,
        result.bodyVersion ?? null,
        result.fingerprint,
        MODEL,
        data?.title ?? null,
        data?.content ?? null,
        data ? JSON.stringify(data.items) : null,
        data ? now : null,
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
  return records.at(-1)!.results.length === 1;
}
