import { batchSnapshot, koreanDate, type PortalReport } from './contract';
import { acceptCommittedBoard } from './inbox';

/** 게시판별 등록은 개별 요약만 요청할 수 있다. 메인 순위에는 전체 수집 완료 결과만 쓴다. */
export async function acceptBatch(db: D1Database, request: Request, now: number) {
  const length = Number(request.headers.get('Content-Length'));
  if (!Number.isSafeInteger(length) || length <= 0 || length > 256 * 1024) return 413;
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return 415;
  let value: unknown;
  try {
    value = await request.json();
  } catch (error) {
    if (error instanceof SyntaxError) return 400;
    throw error;
  }
  if (new URL(request.url).pathname === '/ingest') return acceptCommittedBoard(db, value, now);
  const parsed = batchSnapshot.safeParse(value);
  if (!parsed.success) return 400;
  const { date, finishedAt, views } = parsed.data;
  if (
    date !== koreanDate(now) ||
    finishedAt > now + 60_000 ||
    finishedAt < now - 10 * 60_000 ||
    koreanDate(finishedAt) !== date
  )
    return 409;
  const seen = new Set<string>();
  for (const view of views) {
    const key = `${view.boardId}:${view.post}`;
    if (seen.has(key)) return 400;
    seen.add(key);
  }
  await db.batch([
    db
      .prepare('INSERT OR IGNORE INTO notice_batch(finished_at,views_json) VALUES(?,?)')
      .bind(finishedAt, JSON.stringify(views)),
    // 같은 제목으로 본문만 수정된 경우도 수집 완료 후 확인한다. 단순 재전송은 검증을 반복하지 않는다.
    db
      .prepare(`UPDATE notice_translations SET verified_at=NULL
        WHERE status='SUCCESS' AND run_id IS NULL AND verified_at<? AND article_id IN
          (SELECT article_id FROM notice_summaries WHERE registered_at=? AND board_id IN (5,6,7))
          AND ?=(SELECT max(finished_at) FROM notice_batch)`)
      .bind(finishedAt, date, finishedAt),
    db
      .prepare(`DELETE FROM notice_batch WHERE finished_at<? AND
      finished_at IS NOT (SELECT batch_finished_at FROM notice_feed WHERE id=1)`)
      .bind(now - 86_400_000),
  ]);
  return 200;
}

/** A collection completed after sync belongs to a different snapshot; never mix the two rankings. */
export async function collectedViews(db: D1Database, { date, syncedAt }: Pick<PortalReport, 'date' | 'syncedAt'>) {
  const row = await db
    .prepare(`SELECT b.finished_at,b.views_json FROM notice_feed f
      JOIN notice_batch b ON b.finished_at=f.batch_finished_at WHERE f.id=1 AND f.synced=?`)
    .bind(syncedAt)
    .first<{ finished_at: number; views_json: string }>();
  if (!row || koreanDate(row.finished_at) !== date) return null;
  return JSON.parse(row.views_json) as PortalReport['views'];
}
