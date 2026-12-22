CREATE TABLE IF NOT EXISTS customer_email_verification_tokens(
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL,
 used_at TEXT
);
CREATE INDEX IF NOT EXISTS customer_email_verification_user ON customer_email_verification_tokens(user_id,expires_at);
