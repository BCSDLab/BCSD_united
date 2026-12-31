-- NEW.synced는 여러 페이지 수집을 시작한 시각이다. 재개 시 잠금은 실제 커밋 시각으로 판단한다.
DROP TRIGGER notice_feed_publication_guard;
CREATE TRIGGER notice_feed_publication_guard BEFORE UPDATE OF synced ON notice_feed
WHEN EXISTS (SELECT 1 FROM notice_daily WHERE run_id IS NOT NULL AND ready_at > unixepoch() * 1000)
BEGIN
  SELECT RAISE(ABORT, 'NOTICE_PUBLICATION_IN_PROGRESS');
END;
