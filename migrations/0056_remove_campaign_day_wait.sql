-- Allocation day_no is ordering metadata, not an additional sending hold.
-- Keep rolling usage, provider/message retry timestamps and atomic claim guards.
DROP VIEW sender_readiness;
CREATE VIEW sender_readiness AS
 SELECT s.campaign_id,s.account_id,
 CASE WHEN d.id IS NOT NULL AND s.busy=0 AND a.paused=0 AND a.connection='Connected'
 AND a.smtp_verified_at IS NOT NULL AND a.credential_ciphertext IS NOT NULL THEN 1 ELSE 0 END AS enabled,
 CASE WHEN d.id IS NULL THEN '9999-12-31T00:00:00.000Z' ELSE
 MAX(COALESCE(d.retry_after,'0000'),COALESCE(a.send_retry_after,'0000'),
 CASE WHEN b.used_count>=b.cap THEN COALESCE(b.expires_at,'9999-12-31T00:00:00.000Z') ELSE '0000' END) END AS ready_at
 FROM sender_ready s JOIN accounts a ON a.id=s.account_id
 JOIN sender_budget b ON b.account_id=s.account_id LEFT JOIN campaign_deliveries d ON d.id=s.next_delivery_id;
UPDATE sender_ready SET(enabled,ready_at)=(SELECT enabled,ready_at FROM sender_readiness v
 WHERE v.campaign_id=sender_ready.campaign_id AND v.account_id=sender_ready.account_id)
 WHERE campaign_id IN(SELECT id FROM campaigns WHERE status IN('Preparing','Sending','Scheduled'));
UPDATE campaigns SET next_send_at=CASE WHEN
 (SELECT MIN(ready_at) FROM sender_ready r WHERE r.campaign_id=campaigns.id AND r.enabled=1 AND r.next_delivery_id IS NOT NULL)<=strftime('%Y-%m-%dT%H:%M:%fZ','now')
 THEN strftime('%Y-%m-%dT%H:%M:%fZ','now') ELSE
 (SELECT MIN(ready_at) FROM sender_ready r WHERE r.campaign_id=campaigns.id AND r.enabled=1 AND r.next_delivery_id IS NOT NULL) END,
 capacity_next_check_at=NULL
 WHERE status IN('Sending','Scheduled') AND pending_count>0 AND in_flight_count=0 AND COALESCE(wait_reason,'')<>'application_budget';
