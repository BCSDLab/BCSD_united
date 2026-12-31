-- ready_at과 동일한 밀리초 단위로 만료를 판정한다.
DROP TRIGGER notice_feed_publication_guard;
CREATE TRIGGER notice_feed_publication_guard BEFORE UPDATE OF synced ON notice_feed
WHEN EXISTS (SELECT 1 FROM notice_daily WHERE run_id IS NOT NULL AND ready_at > round(unixepoch('subsec') * 1000))
BEGIN
  SELECT RAISE(ABORT, 'NOTICE_PUBLICATION_IN_PROGRESS');
END;
