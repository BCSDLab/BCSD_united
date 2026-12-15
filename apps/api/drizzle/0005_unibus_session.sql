-- 통학버스 예약 서비스(유니버스) 연결. KOIN 사용자당 하나만 둔다.
-- session은 유니버스 세션 값을 AES-GCM으로 암호화한 값이다. 유니버스 아이디·비밀번호와 세션 평문은 저장하지 않는다.
CREATE TABLE native_unibus_session (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session TEXT NOT NULL,
  expires_at INTEGER NOT NULL CHECK (typeof(expires_at) = 'integer'),
  updated_at INTEGER NOT NULL CHECK (typeof(updated_at) = 'integer')
);
