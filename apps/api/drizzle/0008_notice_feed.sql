-- 빈 목록도 정상 스냅샷이다. 최신 게시글 번호와 공개 목록의 수명을 개별 공지 행에서 분리한다.
CREATE TABLE IF NOT EXISTS notice_feed (
  id INTEGER PRIMARY KEY CHECK (id=1),
  latest INTEGER NOT NULL,
  synced INTEGER
) STRICT;
INSERT OR IGNORE INTO notice_feed(id,latest,synced)
  SELECT 1,coalesce(max(article_id),0),max(listed_at) FROM notice_summaries WHERE listed_at>0;

-- 장기 중단 뒤 여러 회차에 걸쳐 수집할 때 완성되지 않은 목록은 메인에 노출하지 않는다.
CREATE TABLE IF NOT EXISTS notice_feed_pages (
  next_page INTEGER PRIMARY KEY,
  started_at INTEGER NOT NULL,
  rows_json TEXT NOT NULL CHECK (json_valid(rows_json))
) STRICT;
