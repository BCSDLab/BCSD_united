-- Java의 최신 공지는 D1에 복제한 new_articles보다 앞서므로 복제 테이블에 FK를 걸지 않는다.
CREATE TABLE IF NOT EXISTS notice_summaries (
  article_id INTEGER PRIMARY KEY,
  board_id INTEGER NOT NULL CHECK (board_id IN (5,6,7,8,9,12,13)),
  title TEXT NOT NULL,
  registered_at TEXT NOT NULL,
  hit INTEGER NOT NULL CHECK (hit >= 0),
  listed_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('LISTED','WAIT','PROCESSING','SUCCESS','SKIPPED','FAILED')),
  attempt INTEGER NOT NULL DEFAULT 0,
  ready_at INTEGER,
  run_id TEXT,
  source_fingerprint TEXT,
  model TEXT,
  summary_json TEXT CHECK (summary_json IS NULL OR json_valid(summary_json)),
  summarized_at INTEGER
) STRICT;
CREATE INDEX IF NOT EXISTS notice_summaries_ranking ON notice_summaries(registered_at, listed_at, hit DESC, article_id DESC);
CREATE INDEX IF NOT EXISTS notice_summaries_listing ON notice_summaries(listed_at);
CREATE INDEX IF NOT EXISTS notice_summaries_work ON notice_summaries(status, ready_at);

-- 한 행은 한 게시글 처리 시도다. 입력 합계에는 캐시 입력이 포함되고, usage_json에는 호출 순서대로 실측값만 남긴다.
CREATE TABLE IF NOT EXISTS notice_summary_runs (
  run_id TEXT PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES notice_summaries(article_id),
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS','SKIPPED','FAILED')),
  failure TEXT,
  finished_at INTEGER NOT NULL,
  calls INTEGER NOT NULL,
  unmetered_calls INTEGER NOT NULL,
  input_tokens INTEGER,
  cached_input_tokens INTEGER,
  output_tokens INTEGER,
  total_tokens INTEGER GENERATED ALWAYS AS (input_tokens + output_tokens) VIRTUAL,
  estimated_nano_usd INTEGER,
  usage_json TEXT NOT NULL CHECK (json_valid(usage_json))
) STRICT;
CREATE INDEX IF NOT EXISTS notice_summary_runs_time ON notice_summary_runs(finished_at);
CREATE INDEX IF NOT EXISTS notice_summary_runs_article ON notice_summary_runs(article_id, finished_at);
