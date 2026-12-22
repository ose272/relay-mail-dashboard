BEGIN;
SET LOCAL lock_timeout = '5s';
ALTER TABLE customer_outbox
  DROP CONSTRAINT customer_outbox_campaign_id_lead_id_key,
  ADD CONSTRAINT customer_outbox_campaign_mailbox_lead_key
    UNIQUE (campaign_id, mailbox_id, lead_id);
COMMIT;
