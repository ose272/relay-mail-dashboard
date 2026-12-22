CREATE TABLE customer_password_reset_tokens(
 token_hash TEXT PRIMARY KEY,
 user_id TEXT NOT NULL REFERENCES auth_users(id) ON DELETE CASCADE,
 expires_at TEXT NOT NULL,
 created_at TEXT NOT NULL,
 used_at TEXT
);
CREATE INDEX customer_password_reset_user_expiry ON customer_password_reset_tokens(user_id,expires_at);
