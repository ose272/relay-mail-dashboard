CREATE TABLE IF NOT EXISTS customer_mailbox_notifications (
 id TEXT PRIMARY KEY,
 workspace_id TEXT NOT NULL REFERENCES auth_workspaces(id) ON DELETE CASCADE,
 mailbox_id TEXT NOT NULL,
 status TEXT NOT NULL,
 message TEXT NOT NULL,
 created_at TEXT NOT NULL,
 resolved_at TEXT,
 read_at TEXT,
 deleted_at TEXT,
 UNIQUE(workspace_id,mailbox_id)
);
CREATE INDEX IF NOT EXISTS customer_mailbox_notification_workspace
 ON customer_mailbox_notifications(workspace_id,created_at DESC,id);
