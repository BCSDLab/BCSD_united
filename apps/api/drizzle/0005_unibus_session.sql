-- 통학버스 예약 서비스(유니버스) 연결. KOIN 사용자당 하나만 둔다.
-- session은 유니버스 세션 값을 AES-GCM으로 암호화한 값이다. 유니버스 아이디·비밀번호와 세션 평문은 저장하지 않는다.
-- user_id는 KOIN API(Java)의 사용자 ID다. 가져온 users에 없는 새 회원도 있으므로 외래 키를 두지 않는다.
-- 다른 마이그레이션보다 먼저 원격에 직접 적용할 수 있게 IF NOT EXISTS로 둔다.
CREATE TABLE IF NOT EXISTS unibus_session (
  user_id INTEGER PRIMARY KEY,
  session TEXT NOT NULL,
  expires_at INTEGER NOT NULL CHECK (typeof(expires_at) = 'integer'),
  updated_at INTEGER NOT NULL CHECK (typeof(updated_at) = 'integer')
);
