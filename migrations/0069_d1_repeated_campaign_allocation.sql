-- Allow one campaign contact to be assigned to multiple mailboxes while
-- retaining idempotency per mailbox/contact pair.
PRAGMA foreign_keys=OFF;
DROP TRIGGER IF EXISTS customer_delivery_insert;
DROP TRIGGER IF EXISTS customer_delivery_update;
DROP TRIGGER IF EXISTS customer_outbox_preserve_history;
DROP TRIGGER IF EXISTS customer_campaign_recipient_claim;
DROP TRIGGER IF EXISTS customer_campaign_consent_claim;
DROP TRIGGER IF EXISTS customer_campaign_no_early_finish;
ALTER TABLE customer_outbox RENAME TO customer_outbox_legacy;

CREATE TABLE customer_outbox (
 id TEXT PRIMARY KEY,workspace_id TEXT NOT NULL REFERENCES auth_workspaces(id),campaign_id TEXT REFERENCES customer_campaigns(id),
 mailbox_id TEXT NOT NULL REFERENCES customer_google_mailboxes(id),sender_hash TEXT NOT NULL,
 lead_id TEXT,plan_id TEXT,plan_name TEXT,thread_id TEXT REFERENCES customer_mail_threads(id),
 recipient TEXT NOT NULL,subject TEXT NOT NULL,body TEXT NOT NULL,request_key TEXT NOT NULL,payload_hash TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN('queued','sending','sent','uncertain','failed','cancelled')),
 created_at TEXT NOT NULL,started_at TEXT,sent_at TEXT,retry_after TEXT NOT NULL DEFAULT '0000',
 provider_message_id TEXT,provider_thread_id TEXT,last_error TEXT,
 UNIQUE(workspace_id,request_key),UNIQUE(campaign_id,mailbox_id,lead_id)
);

INSERT INTO customer_outbox
SELECT o.* FROM customer_outbox_legacy o
WHERE EXISTS (SELECT 1 FROM auth_workspaces w WHERE w.id=o.workspace_id)
  AND EXISTS (SELECT 1 FROM customer_google_mailboxes m WHERE m.id=o.mailbox_id)
  AND (o.campaign_id IS NULL OR EXISTS (SELECT 1 FROM customer_campaigns c WHERE c.id=o.campaign_id))
  AND (o.thread_id IS NULL OR EXISTS (SELECT 1 FROM customer_mail_threads t WHERE t.id=o.thread_id));
DROP TABLE customer_outbox_legacy;

CREATE INDEX customer_outbox_due ON customer_outbox(status,retry_after,created_at,id);
CREATE INDEX customer_outbox_campaign ON customer_outbox(workspace_id,campaign_id,status,created_at,id);
CREATE INDEX customer_outbox_sender_usage ON customer_outbox(sender_hash,status,started_at);
CREATE INDEX customer_outbox_thread ON customer_outbox(workspace_id,thread_id,created_at);
CREATE UNIQUE INDEX customer_one_pending_reply ON customer_outbox(workspace_id,thread_id) WHERE thread_id IS NOT NULL AND status IN('queued','sending','uncertain');
CREATE INDEX customer_outbox_stale ON customer_outbox(status,started_at,id);
CREATE INDEX customer_outbox_workspace_usage ON customer_outbox(workspace_id,status,started_at,sender_hash);
CREATE INDEX customer_outbox_workspace_activity ON customer_outbox(workspace_id,status,sent_at);
CREATE INDEX customer_outbox_campaign_activity ON customer_outbox(workspace_id,campaign_id,created_at DESC,id DESC);

CREATE TRIGGER customer_delivery_insert AFTER INSERT ON customer_outbox WHEN NEW.campaign_id IS NOT NULL BEGIN
 UPDATE customer_campaigns SET pending_count=pending_count+(NEW.status='queued'),in_flight=in_flight+(NEW.status='sending'),sent_count=sent_count+(NEW.status='sent'),uncertain_count=uncertain_count+(NEW.status='uncertain'),failed_count=failed_count+(NEW.status='failed'),cancelled_count=cancelled_count+(NEW.status='cancelled') WHERE id=NEW.campaign_id AND workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER customer_delivery_update AFTER UPDATE OF status ON customer_outbox WHEN NEW.campaign_id IS NOT NULL AND NEW.status<>OLD.status BEGIN
 UPDATE customer_campaigns SET pending_count=pending_count+(NEW.status='queued')-(OLD.status='queued'),in_flight=in_flight+(NEW.status='sending')-(OLD.status='sending'),sent_count=sent_count+(NEW.status='sent')-(OLD.status='sent'),uncertain_count=uncertain_count+(NEW.status='uncertain')-(OLD.status='uncertain'),failed_count=failed_count+(NEW.status='failed')-(OLD.status='failed'),cancelled_count=cancelled_count+(NEW.status='cancelled')-(OLD.status='cancelled'),updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=NEW.campaign_id AND workspace_id=NEW.workspace_id;
END;
CREATE TRIGGER customer_campaign_no_early_finish BEFORE UPDATE OF status ON customer_campaigns WHEN NEW.status='Complete' AND (NEW.prepared_count<NEW.planned_sends OR EXISTS(SELECT 1 FROM customer_outbox WHERE campaign_id=NEW.id AND status IN('queued','sending','uncertain'))) BEGIN SELECT RAISE(ABORT,'Unfinished deliveries remain'); END;
CREATE TRIGGER customer_outbox_preserve_history BEFORE DELETE ON customer_outbox WHEN OLD.status='sending' OR (OLD.status IN('sent','uncertain') AND NOT EXISTS(SELECT 1 FROM customer_retained_send_usage WHERE id=OLD.id)) BEGIN SELECT RAISE(ABORT,'Preserve accepted or unconfirmed delivery history'); END;
DROP TRIGGER IF EXISTS customer_campaign_recipient_claim;
CREATE TRIGGER customer_campaign_recipient_claim BEFORE UPDATE OF status ON customer_outbox WHEN NEW.status='sending' AND OLD.status='queued' AND NEW.campaign_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM customer_leads l WHERE l.id=NEW.lead_id AND l.workspace_id=NEW.workspace_id AND l.email=NEW.recipient COLLATE NOCASE) OR EXISTS(SELECT 1 FROM customer_suppressions s WHERE s.workspace_id=NEW.workspace_id AND s.email=NEW.recipient COLLATE NOCASE) THEN RAISE(IGNORE) END;
END;
PRAGMA foreign_keys=ON;
