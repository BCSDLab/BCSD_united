-- 포털 글 번호는 게시판 안에서만 유일하다. 기존 합산 조회수는 일간 기사에 사용하지 않는다.
ALTER TABLE notice_summaries ADD COLUMN portal_num INTEGER;
ALTER TABLE notice_translations ADD COLUMN body_version TEXT;
ALTER TABLE notice_translations ADD COLUMN verified_at INTEGER;

-- 날짜는 한국 시간 기준이다. 교체 중이거나 철회된 기사는 checked_at이 없어 공개되지 않는다.
CREATE TABLE notice_daily (
  day TEXT PRIMARY KEY,
  source_key TEXT NOT NULL CHECK (json_valid(source_key)),
  title TEXT,
  body TEXT,
  title_en TEXT,
  body_en TEXT,
  checked_at INTEGER,
  run_id TEXT,
  ready_at INTEGER,
  attempt INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE notice_daily_runs (
  run_id TEXT PRIMARY KEY,
  day TEXT NOT NULL REFERENCES notice_daily(day),
  model TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('SUCCESS','FAILED')),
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
CREATE INDEX notice_daily_runs_time ON notice_daily_runs(finished_at);

DROP VIEW notice_ai_usage;
CREATE VIEW notice_ai_usage AS
  SELECT 'summary' AS task, * FROM notice_summary_runs
  UNION ALL SELECT 'translation_en', * FROM notice_translation_runs
  UNION ALL SELECT 'daily_news',run_id,NULL,model,status,failure,finished_at,calls,unmetered_calls,
    input_tokens,cached_input_tokens,output_tokens,total_tokens,estimated_nano_usd,usage_json FROM notice_daily_runs;
