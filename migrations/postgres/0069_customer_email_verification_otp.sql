BEGIN;
SET LOCAL lock_timeout = '5s';
CREATE TABLE IF NOT EXISTS customer_email_verification_otps (
  challenge_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
  otp_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  used_at TEXT
);
CREATE INDEX IF NOT EXISTS customer_email_verification_otp_user
  ON customer_email_verification_otps(user_id, expires_at);
ALTER TABLE auth_users ADD COLUMN IF NOT EXISTS verification_checkpoint_at TEXT;
COMMIT;
