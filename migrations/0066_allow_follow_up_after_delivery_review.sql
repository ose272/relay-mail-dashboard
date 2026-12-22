DROP INDEX IF EXISTS customer_active_campaign;
CREATE UNIQUE INDEX customer_active_campaign ON customer_campaigns(workspace_id)
 WHERE status IN('Preparing','Sending','Scheduled','User paused');
