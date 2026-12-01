-- Sendar customer workspaces only. Never infer consent from legacy imports.
ALTER TABLE customer_lead_batches ADD COLUMN consent_confirmed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customer_lead_batches ADD COLUMN consent_business TEXT NOT NULL DEFAULT '';
ALTER TABLE customer_lead_batches ADD COLUMN consent_source TEXT NOT NULL DEFAULT '';
ALTER TABLE customer_lead_batches ADD COLUMN consent_at TEXT;
ALTER TABLE customer_lead_batches ADD COLUMN consent_recorded_by TEXT;
ALTER TABLE customer_lead_batches ADD COLUMN consent_recorded_at TEXT;
CREATE TABLE customer_suppressions(
 workspace_id TEXT NOT NULL REFERENCES auth_workspaces(id) ON DELETE CASCADE,
 email TEXT NOT NULL COLLATE NOCASE,created_at TEXT NOT NULL,source TEXT NOT NULL,
 PRIMARY KEY(workspace_id,email)
);
CREATE INDEX customer_outbox_recipient ON customer_outbox(workspace_id,recipient COLLATE NOCASE,status);
CREATE TRIGGER customer_campaign_consent_claim BEFORE UPDATE OF status ON customer_outbox
 WHEN NEW.status='sending' AND OLD.status='queued' AND NEW.campaign_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM customer_leads l JOIN customer_lead_batches b ON b.id=l.batch_id AND b.workspace_id=l.workspace_id
 WHERE l.id=NEW.lead_id AND l.workspace_id=NEW.workspace_id AND l.email=NEW.recipient COLLATE NOCASE
 AND b.consent_confirmed=1 AND b.consent_business<>'' AND b.consent_source<>'' AND b.consent_at IS NOT NULL)
 OR EXISTS(SELECT 1 FROM customer_suppressions s WHERE s.workspace_id=NEW.workspace_id AND s.email=NEW.recipient COLLATE NOCASE)
 THEN RAISE(IGNORE) END;
END;
