ALTER TABLE customer_google_mailboxes ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'google_oauth' CHECK(auth_type IN('google_oauth','app_password'));
ALTER TABLE customer_google_mailboxes ADD COLUMN app_password_ciphertext TEXT;
CREATE UNIQUE INDEX customer_app_mailbox_email ON customer_google_mailboxes(workspace_id,lower(email)) WHERE auth_type='app_password' AND status<>'disconnected';
