import { DAILY_NEWS_LIFETIME_MS } from '@koin/notice-source';
import { koreanDate, meter, MODEL, summaryItems, type Inference, type PortalReport, type TokenUsage } from './contract';
import { writeDigest } from './digest';
import { readNoticeSource } from './feed';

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
      AND t.status='SUCCESS' AND t.source_fingerprint=s.source_fingerprint AND t.body_version IS NOT NULL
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

/** 조회수·수정 시각은 본문 정정을 구별할 수 없다. 상위 원문만 15분마다 다시 읽는다. */
async function verifySource(
  db: D1Database,
  row: Candidate,
  report: PortalReport,
  now: number,
  load: typeof readNoticeSource,
) {
  if (row.verifiedAt > now - 15 * 60_000) return true;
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

/** 조회수는 매번 갱신하되, 같은 날 같은 원문 조합이면 다시 작성하지 않는다. */
export async function publishDaily(db: D1Database, report: PortalReport, infer: Inference, load = readNoticeSource) {
  const now = Date.now();
  const { date, syncedAt } = report;
  const idle = { status: 'idle' } as const;
  if (koreanDate(now) !== date || koreanDate(syncedAt) !== date || syncedAt <= now - DAILY_NEWS_LIFETIME_MS)
    return idle;
  const sources = await selectSources(db, report);
  const valid = await Promise.all(sources.map((row) => verifySource(db, row, report, now, load)));
  if (!sources.length || valid.includes(false)) {
    await db
      .prepare(`UPDATE notice_daily SET checked_at=NULL WHERE day=? AND (SELECT synced FROM notice_feed WHERE id=1)=?`)
      .bind(date, syncedAt)
      .run();
    return idle;
  }
  const key = JSON.stringify(
    sources.map(({ id, version, fingerprint }) => ({ id, version, fingerprint })).sort((a, b) => a.id - b.id),
  );
  const runId = crypto.randomUUID();
  const writes = sources.map(({ id, hit, post }) =>
    db
      .prepare(`UPDATE notice_summaries SET hit=?
    WHERE article_id=? AND portal_num=? AND listed_at=? AND listed_at=(SELECT synced FROM notice_feed WHERE id=1)`)
      .bind(hit, id, post, syncedAt),
  );
  const batch = await db.batch([
    ...writes,
    db
      .prepare(`UPDATE notice_daily SET checked_at=? WHERE day=? AND source_key=? AND title IS NOT NULL
      AND (SELECT synced FROM notice_feed WHERE id=1)=?`)
      .bind(syncedAt, date, key, syncedAt),
    db
      .prepare(`INSERT INTO notice_daily(day,source_key,run_id,ready_at,attempt)
      SELECT ?,?,?,?,1 WHERE (SELECT synced FROM notice_feed WHERE id=1)=?
      ON CONFLICT(day) DO UPDATE SET source_key=excluded.source_key,run_id=excluded.run_id,ready_at=excluded.ready_at,
        title=NULL,body=NULL,title_en=NULL,body_en=NULL,checked_at=NULL,
        attempt=CASE WHEN source_key=excluded.source_key THEN attempt+1 ELSE 1 END
      WHERE source_key<>excluded.source_key OR (title IS NULL AND ready_at<=? AND attempt<3)
      RETURNING day`)
      .bind(date, key, runId, now + 5 * 60_000, syncedAt, now),
  ]);
  if (!batch.at(-1)!.results.length) return idle;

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
  const status = article ? 'SUCCESS' : 'FAILED';
  const measured = meter(usage);
  const finished = Date.now();
  // 늦게 도착한 결과도 사용량에는 포함하고, 새 기사의 임대를 덮지 못하게 한다.
  await db.batch([
    db
      .prepare(`INSERT INTO notice_daily_runs(run_id,day,model,status,failure,finished_at,calls,unmetered_calls,
      input_tokens,cached_input_tokens,output_tokens,estimated_nano_usd,usage_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(
        runId,
        date,
        MODEL,
        status,
        article ? null : 'DIGEST',
        finished,
        usage.length,
        measured.unknown,
        measured.input,
        measured.cached,
        measured.output,
        measured.estimate,
        JSON.stringify(usage),
      ),
    db
      .prepare(`UPDATE notice_daily SET title=?,body=?,title_en=?,body_en=?,checked_at=?,run_id=NULL,ready_at=?
      WHERE day=? AND run_id=? AND (SELECT synced FROM notice_feed WHERE id=1)=?`)
      .bind(
        article?.title ?? null,
        article?.body ?? null,
        article?.titleEn ?? null,
        article?.bodyEn ?? null,
        article ? syncedAt : null,
        article ? null : finished + 5 * 60_000,
        date,
        runId,
        syncedAt,
      ),
  ]);
  return { date, status, calls: usage.length };
}
