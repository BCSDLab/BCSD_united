-- 두 수집 작업이 모두 끝난 뒤 받은 최신 공개 게시판 집계만 보관한다.
CREATE TABLE notice_batch (
  id INTEGER PRIMARY KEY CHECK (id=1),
  finished_at INTEGER NOT NULL,
  views_json TEXT NOT NULL CHECK (json_valid(views_json))
) STRICT;
