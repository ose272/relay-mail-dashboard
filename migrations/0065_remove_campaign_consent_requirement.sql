DROP TRIGGER IF EXISTS customer_campaign_consent_claim;
CREATE TRIGGER customer_campaign_recipient_claim BEFORE UPDATE OF status ON customer_outbox
 WHEN NEW.status='sending' AND OLD.status='queued' AND NEW.campaign_id IS NOT NULL BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM customer_leads l
 WHERE l.id=NEW.lead_id AND l.workspace_id=NEW.workspace_id AND l.email=NEW.recipient COLLATE NOCASE)
 OR EXISTS(SELECT 1 FROM customer_suppressions s WHERE s.workspace_id=NEW.workspace_id AND s.email=NEW.recipient COLLATE NOCASE)
 THEN RAISE(IGNORE) END;
END;
