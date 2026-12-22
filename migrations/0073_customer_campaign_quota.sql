-- A campaign snapshots eligible contacts once. Each sender may use the same
-- contact, but may contact that person only once in the campaign.
ALTER TABLE customer_google_mailboxes ADD COLUMN quota_cap INTEGER CHECK(quota_cap BETWEEN 1 AND 10000);
CREATE TABLE customer_campaign_contacts (
 campaign_id TEXT NOT NULL REFERENCES customer_campaigns(id) ON DELETE CASCADE,
 position INTEGER NOT NULL,
 lead_id TEXT NOT NULL,
 PRIMARY KEY(campaign_id,position),
 UNIQUE(campaign_id,lead_id)
);

DROP TRIGGER IF EXISTS customer_campaign_duplicate_claim;
CREATE TRIGGER customer_campaign_duplicate_claim
BEFORE UPDATE OF status ON customer_outbox
WHEN NEW.status='sending' AND OLD.status='queued'
 AND NEW.campaign_id IS NOT NULL
 AND EXISTS (
  SELECT 1 FROM customer_outbox prior
  WHERE prior.workspace_id=NEW.workspace_id
   AND prior.campaign_id=NEW.campaign_id
   AND (
    prior.mailbox_id=NEW.mailbox_id OR
    COALESCE((SELECT json_extract(c.senders_json,'$.quotaAllocation')
      FROM customer_campaigns c WHERE c.id=NEW.campaign_id
       AND c.workspace_id=NEW.workspace_id),0)=0
   )
   AND prior.recipient=NEW.recipient COLLATE NOCASE
   AND prior.id<>NEW.id
   AND prior.status IN('sending','sent','uncertain')
 )
BEGIN
 SELECT RAISE(IGNORE);
END;
