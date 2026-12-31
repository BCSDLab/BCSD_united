import { isPublicNoticeBoard, type ArticleAiSummaryItem } from './entity';

export interface NoticeCache {
  koreanSummary: ArticleAiSummaryItem[] | null;
  english: { title: string; content: string; summary: ArticleAiSummaryItem[] | null } | null;
}

interface NoticeCacheRow {
  summary_json: string | null;
  title_en: string | null;
  content_en: string | null;
  summary_en: string | null;
}

function summaryItems(json: string | null): ArticleAiSummaryItem[] | null {
  if (!json) return null;
  try {
    const value: unknown = JSON.parse(json);
    if (
      !Array.isArray(value) ||
      !value.length ||
      !value.every(
        (item) =>
          item !== null &&
          typeof item === 'object' &&
          typeof item.icon === 'string' &&
          typeof item.text === 'string' &&
          item.text.trim(),
      )
    )
      return null;

    return value as ArticleAiSummaryItem[];
  } catch {
    return null;
  }
}

/** The source article owns identity and version; cache rows can only decorate that original. */
export async function readNoticeCache(
  db: D1Database,
  article: { id: number; boardId: number; title: string; sourceVersion?: string | null; bodyVersion: string },
): Promise<NoticeCache | null> {
  if (!Number.isSafeInteger(article.id) || article.id <= 0 || !isPublicNoticeBoard(article.boardId) || !article.title)
    return null;
  const version = /^[0-9a-f]{64}$/.test(article.sourceVersion ?? '') ? article.sourceVersion : null;
  const row = await db
    .prepare(`SELECT CASE WHEN s.status = 'SUCCESS' THEN s.summary_json END AS summary_json,
      t.title_en, t.content_en, t.summary_json AS summary_en
      FROM notice_summaries s
      LEFT JOIN notice_translations t ON t.article_id = s.article_id
        AND t.target_language = 'en' AND t.status = 'SUCCESS'
        AND t.source_fingerprint = s.source_fingerprint AND ? IS NOT NULL
        AND (t.body_version IS NOT NULL OR t.source_version = ?)
      WHERE s.article_id = ? AND s.board_id = ? AND s.title = ?
        AND s.source_fingerprint IS NOT NULL AND (t.body_version IS NULL OR t.body_version = ?)`)
    .bind(version, version, article.id, article.boardId, article.title, article.bodyVersion)
    .first<NoticeCacheRow>();
  if (!row) return null;

  const koreanSummary = summaryItems(row.summary_json);
  const englishSummary = summaryItems(row.summary_en);
  const english =
    row.title_en?.trim() && row.content_en?.trim()
      ? { title: row.title_en, content: row.content_en, summary: englishSummary }
      : null;

  return { koreanSummary, english };
}
