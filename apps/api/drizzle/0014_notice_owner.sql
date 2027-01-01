ALTER TABLE notice_sync ADD COLUMN owner TEXT NOT NULL DEFAULT 'mysql' CHECK(owner IN ('mysql','d1'));
CREATE TABLE notice_attachments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  article_id INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(article_id,sha256)
) STRICT;
CREATE TABLE notice_archive_summaries (
  article_id INTEGER PRIMARY KEY,
  items TEXT NOT NULL CHECK(json_valid(items))
) STRICT;
CREATE TABLE notice_visits (
  article_id INTEGER NOT NULL,
  visitor TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  PRIMARY KEY(article_id,visitor)
) STRICT;
CREATE INDEX notice_visit_expiry ON notice_visits(expires_at);
CREATE TABLE notice_community (
  id INTEGER PRIMARY KEY,board_id INTEGER NOT NULL CHECK(board_id IN (1,2,3,10)),title TEXT NOT NULL,
  author TEXT,hit INTEGER NOT NULL,registered_at TEXT NOT NULL,updated_at TEXT NOT NULL
) STRICT;
CREATE INDEX notice_feed_date ON notice_articles(registered_at DESC,id DESC) WHERE is_deleted=0;

-- Old importer versions must fail closed, including a full replacement racing the flip.
CREATE TRIGGER notice_no_reverse_sync BEFORE UPDATE ON notice_sync WHEN OLD.owner='d1'
BEGIN
  SELECT RAISE(ABORT,'D1 owns school notices');
END;
CREATE TRIGGER notice_keep_history BEFORE DELETE ON notice_articles
WHEN OLD.board_id<>9 AND (SELECT owner FROM notice_sync WHERE id=1)='d1'
BEGIN
  SELECT RAISE(ABORT,'use a notice tombstone');
END;
CREATE TRIGGER notice_add AFTER INSERT ON notice_articles
WHEN (SELECT owner FROM notice_sync WHERE id=1)='d1'
BEGIN
  UPDATE notice_counts SET total=total+1 WHERE NEW.is_deleted=0 AND (board_id=NEW.board_id OR (board_id=4 AND NEW.is_notice=1));
  INSERT INTO notice_attachments(article_id,sha256,name,url,created_at,updated_at)
  SELECT NEW.id,value->>'sha256',value->>'name',value->>'url',NEW.updated_at,NEW.updated_at FROM json_each(NEW.attachments);
END;
CREATE TRIGGER notice_visibility AFTER UPDATE OF is_deleted,is_notice ON notice_articles
WHEN (NEW.is_deleted<>OLD.is_deleted OR NEW.is_notice<>OLD.is_notice) AND (SELECT owner FROM notice_sync WHERE id=1)='d1'
BEGIN
  UPDATE notice_counts SET total=total+OLD.is_deleted-NEW.is_deleted WHERE board_id=NEW.board_id;
  UPDATE notice_counts SET total=total+(1-NEW.is_deleted)*NEW.is_notice-(1-OLD.is_deleted)*OLD.is_notice WHERE board_id=4;
END;
CREATE TRIGGER notice_invalidate_archive AFTER UPDATE OF title,content,is_deleted ON notice_articles
WHEN NEW.title<>OLD.title OR NEW.content IS NOT OLD.content OR NEW.is_deleted=1
BEGIN
  DELETE FROM notice_archive_summaries WHERE article_id=NEW.id;
END;
CREATE TRIGGER notice_replace_files AFTER UPDATE OF attachments ON notice_articles
WHEN NEW.attachments<>OLD.attachments AND (SELECT owner FROM notice_sync WHERE id=1)='d1'
BEGIN
  DELETE FROM notice_attachments WHERE article_id=NEW.id AND sha256 NOT IN (SELECT value->>'sha256' FROM json_each(NEW.attachments));
  INSERT INTO notice_attachments(article_id,sha256,name,url,created_at,updated_at)
  SELECT NEW.id,value->>'sha256',value->>'name',value->>'url',datetime('now','+9 hours'),datetime('now','+9 hours') FROM json_each(NEW.attachments) WHERE true
  ON CONFLICT(article_id,sha256) DO UPDATE SET name=excluded.name,url=excluded.url,updated_at=excluded.updated_at
  WHERE name<>excluded.name OR url<>excluded.url;
END;
