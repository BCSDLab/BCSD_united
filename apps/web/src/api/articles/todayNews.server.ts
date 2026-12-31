import { DAILY_NEWS_LIFETIME_MS } from '@koin/notice-source';

import { kstDateKey } from 'utils/ts/calendar';

interface NewsSource {
  id: number;
  title: string;
  titleEn: string;
  hit: number;
}

interface Edition {
  title: string;
  body: string;
  titleEn: string;
  bodyEn: string;
  checkedAt: number;
  sources: string;
}

/** 한 건이라도 철회·수정되면 그 공지를 인용한 기사 전체를 숨긴다. 메인 조회는 D1만 읽는다. */
export async function readTodayNews(db: D1Database, now: Date) {
  const date = kstDateKey(now);
  const edition = await db
    .prepare(`SELECT d.title,d.body,d.title_en AS titleEn,d.body_en AS bodyEn,d.checked_at AS checkedAt,
      json_group_array(json_object('id',s.article_id,'title',s.title,'titleEn',t.title_en,'hit',s.hit)
        ORDER BY s.hit DESC,s.article_id DESC) AS sources
    FROM notice_daily d JOIN notice_feed f ON f.id=1 JOIN json_each(d.source_key) ref
    JOIN notice_summaries s ON s.article_id=ref.value->>'$.id' AND s.registered_at=d.day AND s.listed_at=f.synced
      AND s.source_fingerprint=ref.value->>'$.fingerprint'
    JOIN notice_translations t ON t.article_id=s.article_id AND t.body_version=ref.value->>'$.version'
    WHERE d.day=? AND d.checked_at>? AND d.checked_at<=f.synced AND d.title IS NOT NULL
      AND s.status='SUCCESS' AND s.portal_num IS NOT NULL AND s.board_id IN (5,6,7)
      AND t.status='SUCCESS' AND t.target_language='en' AND t.source_fingerprint=s.source_fingerprint
    GROUP BY d.day HAVING count(*)=json_array_length(d.source_key)`)
    .bind(date, now.getTime() - DAILY_NEWS_LIFETIME_MS)
    .first<Edition>();
  if (!edition) return null;
  const { checkedAt, sources, ...text } = edition;
  const midnight = Date.parse(`${date}T00:00:00+09:00`) + 86_400_000;

  return {
    ...text,
    date,
    sources: JSON.parse(sources) as NewsSource[],
    expiresAt: Math.min(checkedAt + DAILY_NEWS_LIFETIME_MS, midnight),
  };
}
