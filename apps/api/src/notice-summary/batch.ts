import { batchSnapshot, koreanDate, type PortalReport } from './contract';

/** Only the crawler can publish views. A late delivery must not replace a newer complete collection. */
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
