import { kstDateKey } from 'utils/ts/calendar';

interface Headline {
  id: number;
  boardId: number;
  title: string;
  hit: number;
  summary: string | null;
}

/** Only the last complete public list is eligible; never increment article hits on a home view. */
export async function readTodayNews(db: D1Database, now: Date) {
  const date = kstDateKey(now);
  const { results } = await db
    .prepare(`SELECT article_id AS id, board_id AS boardId, title, hit,
    CASE WHEN status = 'SUCCESS' THEN json_extract(summary_json, '$[0].text') END AS summary
    FROM notice_summaries WHERE registered_at = ? AND listed_at >= ?
      AND listed_at = (SELECT max(listed_at) FROM notice_summaries)
    ORDER BY hit DESC, article_id DESC LIMIT 3`)
    .bind(date, now.getTime() - 20 * 60_000)
    .all<Headline>();

  // 메인 카드 전체가 원문 링크다. 안내 문구에 덧붙인 긴 외부 URL은 본문에서만 확인한다.
  for (const article of results) {
    if (article.summary) article.summary = article.summary.replace(/\(https?:\/\/[^\s()]+\)/giu, '').trim();
  }

  return { date, articles: results };
}
