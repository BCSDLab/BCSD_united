import { koreanDate, meter, MODEL, summaryItems, type Inference, type PortalReport, type TokenUsage } from './contract';
import { writeDigest } from './digest';
import { listNotices, readNoticeSource } from './feed';

type Candidate = {
  id: number;
  boardId: number;
  post: number;
  title: string;
  summary: string;
  version: string;
  fingerprint: string;
  verifiedAt: number;
};

const normalize = (text: string) => text.normalize('NFC').replace(/\s+/gu, ' ').trim();

async function selectSources(db: D1Database, { date, syncedAt, views }: PortalReport) {
  // 같은 번호가 다른 게시판에 존재한다. 원문 URL로 확인한 게시판·글 번호와 등록일이 모두 일치해야 한다.
  const { results } = await db
    .prepare(`SELECT s.article_id id,s.board_id boardId,s.portal_num post,s.title,
      s.summary_json summary,t.body_version version,t.verified_at verifiedAt,s.source_fingerprint fingerprint
    FROM notice_summaries s JOIN notice_translations t USING(article_id)
    WHERE s.registered_at=? AND s.listed_at=? AND s.listed_at=(SELECT synced FROM notice_feed WHERE id=1)
      AND s.portal_num IS NOT NULL AND s.status='SUCCESS' AND json_array_length(s.summary_json)>0
      AND t.status='SUCCESS' AND t.run_id IS NULL AND t.source_fingerprint=s.source_fingerprint AND t.body_version IS NOT NULL
      AND t.target_language='en' AND length(trim(t.title_en))>0`)
    .bind(date, syncedAt)
    .all<Candidate>();
  const index = new Map<string, PortalReport['views'][number] | null>();
  for (const view of views) {
    const key = `${view.boardId}:${view.post}`;
    index.set(key, index.has(key) ? null : view);
  }
  const candidates = [];
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  for (const row of results) {
    const key = `${row.boardId}:${row.post}`;
    if (seen.has(key)) duplicates.add(key);
    seen.add(key);
    const view = index.get(key);
    if (!view) continue;
    const title = normalize(row.title);
    const original = normalize(view.title);
    // 코인은 일부 게시판에서 분류를 제목 앞에 붙인다.
    if (title !== original && title.replace(/^\[[^\]]+\]\s*/u, '') !== original) continue;
    candidates.push({ ...row, hit: view.hit });
  }
  return candidates
    .filter((row) => !duplicates.has(`${row.boardId}:${row.post}`))
    .sort((a, b) => b.hit - a.hit || b.id - a.id)
    .slice(0, 3);
}

/** 이번 수집 이후 검증하지 않은 원문은 발행 전에 대조한다. */
async function verifySource(
  db: D1Database,
  row: Omit<Candidate, 'summary'>,
  report: Pick<PortalReport, 'date' | 'syncedAt'>,
  now: number,
  load: typeof readNoticeSource,
  since = report.syncedAt,
) {
  if (row.verifiedAt >= since) return true;
  const source = await load(row);
  if (!source.version) throw new Error('Missing notice version');
  const unchanged =
    source.portalNum === row.post &&
    source.registeredAt.slice(0, 10) === report.date &&
    normalize(source.title) === normalize(row.title) &&
    source.bodyVersion === row.version &&
    source.fingerprint === row.fingerprint;
  const current = `article_id=? AND status='SUCCESS' AND body_version=? AND verified_at IS ?
    AND EXISTS(SELECT 1 FROM notice_summaries s WHERE s.article_id=? AND s.listed_at=?
      AND s.listed_at=(SELECT synced FROM notice_feed WHERE id=1))`;
  const args = [row.id, row.version, row.verifiedAt, row.id, report.syncedAt];
  if (unchanged) {
    await db
      .prepare(`UPDATE notice_translations SET verified_at=?,source_version=? WHERE ${current}`)
      .bind(now, source.version, ...args)
      .run();
    return true;
  }
  // 원문이 다르면 다음 실행기가 번역·요약을 다시 만들기 전까지 이전 날짜나 링크를 노출하지 않는다.
  await db.batch([
    db
      .prepare(`UPDATE notice_summaries SET summary_json=NULL,summarized_at=NULL,source_fingerprint=NULL,status='WAIT'
      WHERE article_id=? AND EXISTS(SELECT 1 FROM notice_translations WHERE ${current})`)
      .bind(row.id, ...args),
    db
      .prepare(`UPDATE notice_translations SET status='WAIT',attempt=0,ready_at=NULL,failure=NULL,
      title_en=NULL,content_en=NULL,summary_json=NULL,source_version=NULL,source_fingerprint=NULL,body_version=NULL,
      translated_at=NULL,verified_at=NULL WHERE ${current}`)
      .bind(...args),
  ]);
  return false;
}

/** 수집기 장애 중에도 공개 여부와 본문만 대조한다. 새 공지 수집·발행이나 모델 호출은 하지 않는다. */
export async function checkRetainedEdition(db: D1Database, now: number, list = listNotices, load = readNoticeSource) {
  const { results } = await db
    .prepare(`SELECT d.day date,d.checked_at checkedAt,f.synced syncedAt,
      s.article_id id,s.board_id boardId,s.portal_num post,s.title,
      ref.value->>'$.version' version,ref.value->>'$.fingerprint' fingerprint,t.verified_at verifiedAt
    FROM notice_daily d JOIN notice_feed f ON f.id=1 JOIN json_each(d.source_key) ref
    JOIN notice_summaries s ON s.article_id=ref.value->>'$.id' AND s.listed_at=f.synced
    JOIN notice_translations t USING(article_id)
    WHERE d.day=(SELECT day FROM notice_daily WHERE title IS NOT NULL ORDER BY day DESC LIMIT 1)
      AND d.checked_at IS NOT NULL AND t.status='SUCCESS' AND t.run_id IS NULL
      AND s.source_fingerprint=ref.value->>'$.fingerprint' AND t.body_version=ref.value->>'$.version'`)
    .all<Omit<Candidate, 'summary'> & { date: string; checkedAt: number; syncedAt: number }>();
  const edition = results[0];
  if (!edition) return;
  const missing = new Map(results.map((ref) => [ref.id, ref]));
  for (let page = 1; missing.size; page++) {
    const { notices, hasMore } = await list(page);
    for (const row of notices) {
      const ref = missing.get(row.id);
      if (ref && row.boardId === ref.boardId && row.title === ref.title && row.registeredAt === ref.date)
        missing.delete(row.id);
    }
    if (!hasMore || notices.some((row) => row.registeredAt < edition.date)) break;
  }
  if (missing.size) {
    await db
      .prepare(`UPDATE notice_daily SET checked_at=NULL WHERE day=? AND checked_at=?
      AND (SELECT synced FROM notice_feed WHERE id=1)=?`)
      .bind(edition.date, edition.checkedAt, edition.syncedAt)
      .run();
    return;
  }
  await Promise.all(results.map((row) => verifySource(db, row, edition, now, load, now)));
}

/** 원문 순위나 내용이 바뀌어도 KST 발행일마다 모델 호출을 한 번만 선점한다. */
export async function publishDaily(db: D1Database, report: PortalReport, infer: Inference, load = readNoticeSource) {
  const now = Date.now();
  const { date, syncedAt } = report;
  const idle = { status: 'idle' } as const;
  if (syncedAt > now || koreanDate(now) !== date || koreanDate(syncedAt) !== date) return idle;
  if (await db.prepare('SELECT 1 FROM notice_daily WHERE day=?').bind(date).first()) return idle;
  const sources = await selectSources(db, report);
  if (!sources.length) return idle;
  const valid = await Promise.all(sources.map((row) => verifySource(db, row, report, now, load)));
  if (valid.includes(false)) return idle;
  const key = JSON.stringify(
    sources.map(({ id, version, fingerprint }) => ({ id, version, fingerprint })).sort((a, b) => a.id - b.id),
  );
  const runId = crypto.randomUUID();
  // A timeout may already have spent tokens. Never reclaim a date, even with a different source set.
  const claimed = await db
    .prepare(`INSERT INTO notice_daily(day,source_key,run_id,ready_at,attempt)
      SELECT ?,?,?,?,1 WHERE (SELECT synced FROM notice_feed WHERE id=1)=?
      ON CONFLICT(day) DO NOTHING RETURNING day`)
    .bind(date, key, runId, now + 5 * 60_000, syncedAt)
    .first();
  if (!claimed) return idle;

  const usage: (TokenUsage | null)[] = [];
  let article;
  try {
    article = await writeDigest(
      date,
      sources.map(({ title, summary }) => ({
        title,
        items: summaryItems.parse(JSON.parse(summary)).map(({ text }) => text),
      })),
      infer,
      (value) => usage.push(value),
    );
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    console.error({ event: 'daily-news-failed', date, error: error.name });
  }
  const measured = meter(usage);
  const finished = Date.now();
  // 실제 발행에 성공한 경우에만 조회수와 기사를 함께 공개한다.
  const writes = article
    ? sources.map(({ id, hit, post }) =>
        db
          .prepare(`UPDATE notice_summaries SET hit=?
          WHERE article_id=? AND portal_num=? AND listed_at=? AND listed_at=(SELECT synced FROM notice_feed WHERE id=1)`)
          .bind(hit, id, post, syncedAt),
      )
    : [];
  const results = await db.batch<{ status: 'SUCCESS' | 'FAILED' }>([
    ...writes,
    db
      .prepare(`UPDATE notice_daily SET title=?,body=?,title_en=?,body_en=?,checked_at=?,run_id=NULL,ready_at=NULL
      WHERE day=? AND run_id=? AND (SELECT synced FROM notice_feed WHERE id=1)=?`)
      .bind(
        article?.title ?? null,
        article?.body ?? null,
        article?.titleEn ?? null,
        article?.bodyEn ?? null,
        article ? syncedAt : null,
        date,
        runId,
        syncedAt,
      ),
    db
      .prepare(`INSERT INTO notice_daily_runs(run_id,day,model,status,failure,finished_at,calls,unmetered_calls,
      input_tokens,cached_input_tokens,output_tokens,estimated_nano_usd,usage_json)
      SELECT ?,?,?,CASE WHEN published THEN 'SUCCESS' ELSE 'FAILED' END,
        CASE WHEN NOT published THEN ? END,?,?,?,?,?,?,?,?
      FROM (SELECT EXISTS(SELECT 1 FROM notice_daily WHERE day=? AND checked_at=? AND title IS NOT NULL) AS published)
      RETURNING status`)
      .bind(
        runId,
        date,
        MODEL,
        article ? 'SUPERSEDED' : 'DIGEST',
        finished,
        usage.length,
        measured.unknown,
        measured.input,
        measured.cached,
        measured.output,
        measured.estimate,
        JSON.stringify(usage),
        date,
        syncedAt,
      ),
  ]);
  return { date, status: results.at(-1)!.results[0]!.status, calls: usage.length };
}
