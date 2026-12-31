-- 완료 시각으로 수집 결과를 고정한다. 다음 수집이 와도 작성 중인 기사의 순위는 바뀌지 않는다.
CREATE TABLE notice_batch (
  finished_at INTEGER PRIMARY KEY,
  views_json TEXT NOT NULL CHECK (json_valid(views_json))
) STRICT;
ALTER TABLE notice_feed ADD COLUMN batch_finished_at INTEGER REFERENCES notice_batch(finished_at);

-- 발행 선점과 동기화는 별도 요청이다. 충돌 시 D1 배치 전체(원문 변경 포함)를 취소한다.
CREATE TRIGGER notice_feed_publication_guard BEFORE UPDATE OF synced ON notice_feed
WHEN EXISTS (SELECT 1 FROM notice_daily WHERE run_id IS NOT NULL AND ready_at > NEW.synced)
BEGIN
  SELECT RAISE(ABORT, 'NOTICE_PUBLICATION_IN_PROGRESS');
END;
