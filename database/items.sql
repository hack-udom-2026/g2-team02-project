CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  points INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0,
  duration_days INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  student_id TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'student',
  points INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  image TEXT NOT NULL,
  items TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  points INTEGER NOT NULL DEFAULT 0,
  rewarded INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  review_source TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS challenge_completions (
  user_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS challenge_submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  slot_index INTEGER,
  image TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  points INTEGER NOT NULL DEFAULT 0,
  rewarded INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  review_source TEXT NOT NULL DEFAULT '',
  reviewed_by INTEGER,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS mission_completions (
  user_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  completed_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS mission_progress (
  user_id INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  PRIMARY KEY (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS mission_slots (
  user_id INTEGER NOT NULL,
  slot_index INTEGER NOT NULL,
  item_id INTEGER NOT NULL,
  PRIMARY KEY (user_id, slot_index),
  UNIQUE (user_id, item_id)
);

CREATE TABLE IF NOT EXISTS used_images (
  user_id INTEGER NOT NULL,
  image_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, image_hash)
);

CREATE TABLE IF NOT EXISTS scan_checks (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL,
  image_hash TEXT NOT NULL,
  items TEXT NOT NULL,
  confident INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  used INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS teacher_roster (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  id_hmac TEXT NOT NULL UNIQUE,
  used_at TEXT,
  used_by INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS teacher_signup_attempts (
  attempt_key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  first_failed_at TEXT NOT NULL,
  locked_until TEXT
);

CREATE TRIGGER IF NOT EXISTS trg_award_points
AFTER UPDATE OF rewarded ON submissions
WHEN OLD.rewarded = 0 AND NEW.rewarded = 1 AND NEW.status = 'approved'
BEGIN
  UPDATE users SET points = points + NEW.points WHERE id = NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_award_challenge_points
AFTER UPDATE OF rewarded ON challenge_submissions
WHEN OLD.rewarded = 0 AND NEW.rewarded = 1 AND NEW.status = 'approved'
BEGIN
  UPDATE users SET points = points + NEW.points WHERE id = NEW.user_id;
END;

CREATE TRIGGER IF NOT EXISTS trg_record_mission_completion
AFTER UPDATE OF rewarded ON challenge_submissions
WHEN OLD.rewarded = 0 AND NEW.rewarded = 1 AND NEW.status = 'approved'
BEGIN
  INSERT OR IGNORE INTO mission_completions (user_id, item_id, completed_at)
  VALUES (NEW.user_id, NEW.item_id, COALESCE(NEW.reviewed_at, NEW.created_at));
END;
