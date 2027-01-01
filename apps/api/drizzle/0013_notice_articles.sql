-- The legacy import allocated different article IDs. Never repoint its FK-linked reports or AI summaries.
CREATE TABLE notice_articles (
  id INTEGER PRIMARY KEY CHECK(id>0),
  board_id INTEGER NOT NULL CHECK(board_id IN (5,6,7,8,9,12,13)),
  post INTEGER NOT NULL CHECK((board_id=9 AND post=0) OR (board_id<>9 AND post>0)),
  title TEXT NOT NULL,
  author TEXT NOT NULL,
  hit INTEGER NOT NULL CHECK(hit>=0),
  portal_hit INTEGER NOT NULL CHECK(portal_hit>=0),
  registered_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  is_deleted INTEGER NOT NULL CHECK(is_deleted IN (0,1)),
  is_notice INTEGER NOT NULL CHECK(is_notice IN (0,1)),
  content TEXT,
  url TEXT,
  attachments TEXT NOT NULL CHECK(json_valid(attachments)),
  revision INTEGER NOT NULL
) STRICT;
CREATE UNIQUE INDEX notice_portal_identity ON notice_articles(board_id,post) WHERE post>0;
CREATE INDEX notice_board_date ON notice_articles(board_id,registered_at DESC,id DESC) WHERE is_deleted=0;
CREATE INDEX notice_all_date ON notice_articles(registered_at DESC,id DESC) WHERE is_deleted=0 AND is_notice=1;

-- A board commit may omit IDs (older backfills, replays). Resolve these only from the canonical export.
CREATE TABLE notice_crawl (
  board_id INTEGER NOT NULL,
  post INTEGER NOT NULL,
  observed_at INTEGER NOT NULL,
  expected_id INTEGER,
  source TEXT CHECK(source IS NULL OR json_valid(source)),
  verified_at INTEGER,
  PRIMARY KEY(board_id,post)
) STRICT;
CREATE INDEX notice_unverified ON notice_crawl(board_id,post) WHERE verified_at IS NULL;
CREATE TABLE notice_counts (
  board_id INTEGER PRIMARY KEY,
  total INTEGER NOT NULL CHECK(total>=0)
) STRICT;
CREATE TABLE notice_sync (
  id INTEGER PRIMARY KEY CHECK(id=1),
  revision INTEGER NOT NULL DEFAULT 0,
  synced_at INTEGER NOT NULL DEFAULT 0,
  ready INTEGER NOT NULL DEFAULT 0 CHECK(ready IN (0,1)),
  importing INTEGER NOT NULL DEFAULT 0,
  next_page INTEGER NOT NULL DEFAULT 0 CONSTRAINT notice_page_sequence CHECK(next_page>=0)
) STRICT;
INSERT INTO notice_sync(id) VALUES(1);
