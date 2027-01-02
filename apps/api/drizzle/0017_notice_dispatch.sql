-- Keep the summary queue durable even if the Workflow loses the /ingest acknowledgement.
CREATE TRIGGER notice_summary_enqueue AFTER INSERT ON notice_keyword_outbox
BEGIN
  INSERT OR IGNORE INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
  SELECT id,board_id,title,substr(registered_at,1,10),0,0,'WAIT' FROM notice_articles WHERE id=NEW.article_id;
  INSERT OR IGNORE INTO notice_translations(article_id,status) VALUES(NEW.article_id,'WAIT');
END;
CREATE TRIGGER notice_summary_revise AFTER UPDATE OF title,content ON notice_articles
WHEN NEW.board_id<>9 AND NEW.is_deleted=0 AND (NEW.title<>OLD.title OR NEW.content IS NOT OLD.content)
  AND (SELECT owner FROM notice_sync WHERE id=1)='d1'
BEGIN
  INSERT INTO notice_summaries(article_id,board_id,title,registered_at,hit,listed_at,status)
  VALUES(NEW.id,NEW.board_id,NEW.title,substr(NEW.registered_at,1,10),0,0,'WAIT')
  ON CONFLICT(article_id) DO UPDATE SET title=excluded.title,registered_at=excluded.registered_at,
    source_fingerprint=NULL,summary_json=NULL,run_id=NULL,ready_at=NULL,status='WAIT',attempt=0;
  INSERT INTO notice_translations(article_id,status) VALUES(NEW.id,'WAIT')
  ON CONFLICT(article_id) DO UPDATE SET status='WAIT',source_version=NULL,source_fingerprint=NULL,
    body_version=NULL,attempt=0,run_id=NULL,ready_at=NULL,title_en=NULL,content_en=NULL,summary_json=NULL;
END;
