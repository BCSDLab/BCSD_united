-- 원문 및 기존 한국어 요약과 분리된 영어 캐시. 조회수·수정 시각을 버전으로 쓰지 않는다.
CREATE TABLE IF NOT EXISTS notice_translations (
  article_id INTEGER PRIMARY KEY REFERENCES notice_summaries(article_id) ON DELETE CASCADE,
  target_language TEXT NOT NULL DEFAULT 'en' CHECK (target_language='en'),
  source_version TEXT,
  source_fingerprint TEXT,
  status TEXT NOT NULL CHECK (status IN ('WAIT','PROCESSING','SUCCESS','FAILED','SKIPPED')),
  run_id TEXT,
  attempt INTEGER NOT NULL DEFAULT 0,
  ready_at INTEGER,
  title_en TEXT,
  content_en TEXT,
  summary_json TEXT CHECK (summary_json IS NULL OR json_valid(summary_json)),
  model TEXT,
  translated_at INTEGER,
  failure TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS notice_translations_work ON notice_translations(status,ready_at);

-- 기존 요약 원장과 같은 단위로 재시도·실패도 집계한다.
CREATE TABLE IF NOT EXISTS notice_translation_runs (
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
CREATE INDEX IF NOT EXISTS notice_translation_runs_time ON notice_translation_runs(finished_at);
CREATE INDEX IF NOT EXISTS notice_translation_runs_article ON notice_translation_runs(article_id,finished_at);

CREATE VIEW IF NOT EXISTS notice_ai_usage AS
  SELECT 'summary' AS task, * FROM notice_summary_runs
  UNION ALL SELECT 'translation_en', * FROM notice_translation_runs;
