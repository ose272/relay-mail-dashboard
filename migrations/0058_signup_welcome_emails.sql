CREATE TABLE auth_welcome_emails(
 user_id TEXT PRIMARY KEY REFERENCES auth_users(id) ON DELETE CASCADE,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','sending','sent','failed','uncertain')),
 attempts INTEGER NOT NULL DEFAULT 0,
 created_at TEXT NOT NULL,
 next_attempt_at TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX auth_welcome_due ON auth_welcome_emails(next_attempt_at, user_id) WHERE status='pending';
CREATE INDEX auth_welcome_inflight ON auth_welcome_emails(updated_at) WHERE status='sending';
