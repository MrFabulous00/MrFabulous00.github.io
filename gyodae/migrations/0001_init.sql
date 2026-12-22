-- 보드의 이름표는 비밀값의 해시뿐이고, 기록 내용(data)은 휴대폰에서 암호화한 글자열이다.
CREATE TABLE boards (
  id TEXT PRIMARY KEY,
  seq INTEGER NOT NULL DEFAULT 0,
  day INTEGER NOT NULL DEFAULT 0,
  writes INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL
) WITHOUT ROWID;

CREATE TABLE events (
  board TEXT NOT NULL,
  id TEXT NOT NULL,
  seq INTEGER NOT NULL,
  data TEXT,              -- 지운 기록은 NULL로 남겨 다른 휴대폰에도 지워졌다고 알린다
  at INTEGER NOT NULL,    -- 30일 뒤 지우기 위한 시각
  PRIMARY KEY (board, id)
) WITHOUT ROWID;

CREATE INDEX events_seq ON events (board, seq);
CREATE INDEX events_at ON events (at);
