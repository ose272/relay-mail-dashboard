-- Preserve existing history, including duplicate sends. Prevent a new claim
-- from contacting the same recipient from another mailbox in one campaign.
CREATE INDEX IF NOT EXISTS customer_campaign_recipient_status
ON customer_outbox(workspace_id,campaign_id,recipient COLLATE NOCASE,status);

CREATE TRIGGER IF NOT EXISTS customer_campaign_duplicate_claim
BEFORE UPDATE OF status ON customer_outbox
WHEN NEW.status='sending' AND OLD.status='queued'
 AND NEW.campaign_id IS NOT NULL
 AND EXISTS (
  SELECT 1 FROM customer_outbox prior
  WHERE prior.workspace_id=NEW.workspace_id
   AND prior.campaign_id=NEW.campaign_id
   AND prior.recipient=NEW.recipient COLLATE NOCASE
   AND prior.id<>NEW.id
   AND prior.status IN('sending','sent','uncertain')
 )
BEGIN
 SELECT RAISE(IGNORE);
END;
