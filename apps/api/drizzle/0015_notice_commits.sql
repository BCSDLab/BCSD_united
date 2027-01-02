-- A board snapshot and its receipt are committed together. Historical receipts make retries idempotent.
CREATE TABLE notice_commits (
  board_id INTEGER NOT NULL CHECK(board_id IN (5,6,7,8,12,13)),
  observed_at INTEGER NOT NULL,
  fingerprint TEXT NOT NULL,
  accepted INTEGER NOT NULL CHECK(accepted>=0 AND accepted<=100),
  withdrawn_posts TEXT NOT NULL CHECK(json_valid(withdrawn_posts)),
  withdrawn_count INTEGER NOT NULL CHECK(withdrawn_count>=0),
  PRIMARY KEY(board_id,observed_at)
) STRICT;

CREATE TABLE notice_commit_created (
  board_id INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  post INTEGER NOT NULL,
  article_id INTEGER NOT NULL UNIQUE CHECK(article_id BETWEEN 1000000000 AND 2147483647),
  position INTEGER NOT NULL,
  recent INTEGER NOT NULL CHECK(recent IN (0,1)),
  PRIMARY KEY(board_id,observed_at,post),
  FOREIGN KEY(board_id,observed_at) REFERENCES notice_commits(board_id,observed_at)
) STRICT;

CREATE TRIGGER notice_commit_guard BEFORE INSERT ON notice_commits BEGIN
  SELECT RAISE(ABORT,'notice D1 owner is not ready') WHERE NOT EXISTS (
    SELECT 1 FROM notice_sync WHERE id=1 AND owner='d1' AND ready=1
  );
  SELECT RAISE(ABORT,'stale notice snapshot') WHERE EXISTS (
    SELECT 1 FROM notice_commits WHERE board_id=NEW.board_id AND observed_at>=NEW.observed_at
  );
  SELECT RAISE(ABORT,'unknown notice withdrawal') WHERE EXISTS (
    SELECT 1 FROM json_each(NEW.withdrawn_posts) w
    LEFT JOIN notice_articles a ON a.board_id=NEW.board_id AND a.post=w.value
    WHERE a.id IS NULL
  );
END;

-- Delivery workers drain this after the transaction commits; retries never enqueue a duplicate article.
CREATE TABLE notice_keyword_outbox (
  article_id INTEGER PRIMARY KEY,
  created_at INTEGER NOT NULL,
  delivered_at INTEGER
) STRICT;
