-- Efficient lookup of scouting/follow-up delivery evidence for the Replies tab.
CREATE INDEX CONCURRENTLY IF NOT EXISTS customer_campaign_reply_lookup
ON customer_outbox(workspace_id,mailbox_id,lower(recipient),sent_at)
WHERE campaign_id IS NOT NULL AND status='sent';
