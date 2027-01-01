import { z } from 'zod';
import { koreanDate, notice } from './contract';
import { listNotices } from './feed';
import { snapshot } from './jobs';
import { sync } from './store';

const committedBoard = z.strictObject({
  observedAt: z.int().positive(),
  notices: z
    .array(notice.extend({ boardId: z.literal([5, 6, 7, 8, 12, 13]) }))
    .min(1)
    .max(100),
});

/** 등록 영수증은 새 ID만 추가한다. 지연·중복 전송으로 기존 정정본이나 진행 중인 작업을 되돌리지 않는다. */
export async function acceptCommittedBoard(db: D1Database, input: unknown, now: number) {
  const parsed = committedBoard.safeParse(input);
  if (!parsed.success) return 400;
  const { observedAt, notices } = parsed.data;
  if (observedAt > now + 60_000 || observedAt < now - 3_600_000) return 409;
  const first = koreanDate(observedAt - 86_400_000);
  const last = koreanDate(observedAt + 60_000);
  const ids = new Set<number>();
  for (const row of notices) {
    if (row.boardId !== notices[0]!.boardId || row.registeredAt < first || row.registeredAt > last || ids.has(row.id))
      return 400;
    ids.add(row.id);
  }
  const rows = JSON.stringify(notices);
  await db.batch([
    db
      .prepare(`INSERT OR IGNORE INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
      SELECT value->>'$.id',value->>'$.boardId',value->>'$.title',value->>'$.registeredAt',0,0,'WAIT'
      FROM json_each(?)`)
      .bind(rows),
    db
      .prepare(`INSERT OR IGNORE INTO notice_translations(article_id,status)
      SELECT article_id,'WAIT' FROM notice_summaries WHERE status='WAIT'
        AND article_id IN (SELECT value->>'$.id' FROM json_each(?))`)
      .bind(rows),
  ]);
  return 200;
}

/** Java에서 직접 등록된 공지와 전송 누락을 보완한다. 조회수·수정 시각만으로 재요약하지 않는다. */
export async function discoverNotices(db: D1Database, now: number, list = listNotices) {
  const latest = await db.prepare('SELECT latest FROM notice_feed WHERE id=1').first<number>('latest');
  if (latest === null) throw new Error('Missing notice feed cursor');
  const since = koreanDate(now - 86_400_000);
  let page = 1;
  for (;;) {
    const { rows, nextPage } = await snapshot(latest, now, list, page, since);
    if (rows.length) {
      const { results } = await db
        .prepare(`SELECT j.key AS position FROM json_each(?) j
        LEFT JOIN notice_summaries s ON s.article_id=j.value->>'$.id'
        WHERE (s.article_id IS NULL AND (j.value->>'$.registeredAt'>=? OR (? > 0 AND j.value->>'$.id'>?)))
           OR s.title<>trim(j.value->>'$.title') OR s.board_id<>j.value->>'$.boardId'`)
        .bind(JSON.stringify(rows), since, latest, latest)
        .all<{ position: number }>();
      // 개별 요약은 메인에 공개된 목록·순위의 기준 시각을 바꾸지 않는다.
      if (results.length)
        await sync(
          db,
          results.map(({ position }) => rows[position]!),
          now,
          0,
          true,
        );
    }
    if (!nextPage) return;
    page = nextPage;
  }
}
