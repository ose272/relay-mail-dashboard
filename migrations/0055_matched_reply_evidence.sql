-- Retain historic approximate counters; never relabel them as verified evidence.
ALTER TABLE messages ADD COLUMN reply_kind TEXT NOT NULL DEFAULT 'unverified' CHECK(reply_kind IN('unverified','candidate','automatic','system'));
ALTER TABLE threads ADD COLUMN reply_headers_checked INTEGER NOT NULL DEFAULT 0;
CREATE TABLE campaign_reply_evidence(
 message_id TEXT PRIMARY KEY REFERENCES messages(id) ON DELETE CASCADE,
 delivery_id TEXT NOT NULL REFERENCES campaign_deliveries(id),
 campaign_id TEXT NOT NULL REFERENCES campaigns(id),
 received_at TEXT NOT NULL
);
CREATE INDEX reply_evidence_campaign ON campaign_reply_evidence(campaign_id,delivery_id);
CREATE INDEX reply_evidence_delivery ON campaign_reply_evidence(delivery_id);
CREATE TRIGGER matched_reply_insert AFTER INSERT ON messages WHEN NEW.direction='in' AND NEW.reply_kind='candidate' AND NEW.message_id<>'' BEGIN
 INSERT OR IGNORE INTO campaign_reply_evidence(message_id,delivery_id,campaign_id,received_at)
 SELECT NEW.id,d.id,d.campaign_id,NEW.time FROM threads t JOIN leads l ON l.email=NEW.sender_email COLLATE NOCASE
 JOIN campaign_deliveries d INDEXED BY idx_delivery_lead_history ON d.lead_id=l.id
 WHERE t.id=NEW.thread_id AND d.account_id=t.account_id AND d.status IN('sent','sending','uncertain')
 AND julianday(NEW.time)>=julianday(COALESCE(d.sent_at,d.started_at))
 AND instr(NEW.in_reply_to||NEW.references_json,'<'||d.id||'@relay-mail-dashboard.pages.dev>')>0
 ORDER BY CASE WHEN instr(NEW.in_reply_to,'<'||d.id||'@relay-mail-dashboard.pages.dev>')>0 THEN 0 ELSE 1 END,COALESCE(d.sent_at,d.started_at) DESC,d.id DESC LIMIT 1;
END;
CREATE TRIGGER matched_reply_update AFTER UPDATE OF reply_kind,sender_email,in_reply_to,references_json,thread_id,time ON messages WHEN NEW.direction='in' BEGIN
 DELETE FROM campaign_reply_evidence WHERE message_id=NEW.id;
 INSERT OR IGNORE INTO campaign_reply_evidence(message_id,delivery_id,campaign_id,received_at)
 SELECT NEW.id,d.id,d.campaign_id,NEW.time FROM threads t JOIN leads l ON l.email=NEW.sender_email COLLATE NOCASE
 JOIN campaign_deliveries d INDEXED BY idx_delivery_lead_history ON d.lead_id=l.id
 WHERE NEW.reply_kind='candidate' AND NEW.message_id<>'' AND t.id=NEW.thread_id AND d.account_id=t.account_id AND d.status IN('sent','sending','uncertain')
 AND julianday(NEW.time)>=julianday(COALESCE(d.sent_at,d.started_at))
 AND instr(NEW.in_reply_to||NEW.references_json,'<'||d.id||'@relay-mail-dashboard.pages.dev>')>0
 ORDER BY CASE WHEN instr(NEW.in_reply_to,'<'||d.id||'@relay-mail-dashboard.pages.dev>')>0 THEN 0 ELSE 1 END,COALESCE(d.sent_at,d.started_at) DESC,d.id DESC LIMIT 1;
END;
