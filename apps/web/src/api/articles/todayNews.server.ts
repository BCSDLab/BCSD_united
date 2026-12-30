import { kstDateKey } from 'utils/ts/calendar';

export interface Headline {
  id: number;
  boardId: number;
  title: string;
  hit: number;
  summary: string | null;
  titleEn: string | null;
  summaryEn: string | null;
}

/** Only the last complete public list is eligible; never increment article hits on a home view. */
export async function readTodayNews(db: D1Database, now: Date) {
  const date = kstDateKey(now);
  const lifetime = 20 * 60_000;
  const { results } = await db
    .prepare(`SELECT s.article_id AS id, s.board_id AS boardId, s.title, s.hit, s.listed_at AS listedAt,
    CASE WHEN s.status = 'SUCCESS' THEN json_extract(s.summary_json, '$[0].text') END AS summary,
    t.title_en AS titleEn, json_extract(t.summary_json, '$[0].text') AS summaryEn
    FROM notice_summaries s
    LEFT JOIN notice_translations t ON t.article_id = s.article_id
      AND t.target_language = 'en' AND t.status = 'SUCCESS'
      AND t.source_fingerprint = s.source_fingerprint
      AND length(t.source_version) = 64 AND t.source_version NOT GLOB '*[^0-9a-f]*'
      AND length(trim(t.title_en)) > 0 AND length(trim(t.content_en)) > 0
    WHERE s.registered_at = ? AND s.listed_at > ?
      AND s.board_id IN (5,6,7,8,9,12,13)
      AND s.listed_at = (SELECT synced FROM notice_feed WHERE id=1)
    ORDER BY s.hit DESC, s.article_id DESC LIMIT 3`)
    .bind(date, now.getTime() - lifetime)
    .all<Headline & { listedAt: number }>();

  // 메인 카드 전체가 원문 링크다. 안내 문구에 덧붙인 긴 외부 URL은 본문에서만 확인한다.
  for (const article of results) {
    if (article.summary) article.summary = article.summary.replace(/\(https?:\/\/[^\s()]+\)/giu, '').trim();
    if (article.summaryEn) article.summaryEn = article.summaryEn.replace(/\(https?:\/\/[^\s()]+\)/giu, '').trim();
  }

  return { date, articles: results, expiresAt: results.length ? results[0].listedAt + lifetime : 0 };
}
