CREATE TABLE IF NOT EXISTS customer_drafts (
 workspace_id TEXT NOT NULL REFERENCES auth_workspaces(id) ON DELETE CASCADE,
 id TEXT NOT NULL,
 mailbox_id TEXT NOT NULL,
 sender_email TEXT NOT NULL,
 recipient TEXT NOT NULL,
 subject TEXT NOT NULL,
 body TEXT NOT NULL,
 updated_at TEXT NOT NULL,
 PRIMARY KEY (workspace_id,id)
);
CREATE INDEX IF NOT EXISTS customer_drafts_workspace_updated
 ON customer_drafts(workspace_id,updated_at DESC,id);
