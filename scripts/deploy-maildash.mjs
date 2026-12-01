import { readFile, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
// The API requires the cached queue, usage guard, and bounce migrations. Fail closed instead of deploying against a
// quota-blocked database or a schema that has not been updated yet.
const schemaCheck=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','relay-mail-dashboard','--remote','--config','wrangler.production.jsonc','--command',"SELECT name FROM d1_migrations WHERE name IN ('0026_cached_sender_budget.sql','0027_app_usage_guard.sql','0028_delivery_bounces.sql','0029_manual_sync_lease.sql','0030_campaign_cancellation.sql','0031_notification_deletion.sql','0032_plan_open_tracking.sql','0033_spam_replies.sql','0034_resumable_campaign_preparation.sql','0035_batch_delete_history_index.sql','0036_efficient_dashboard_queries.sql','0037_nonblocking_delivery_review.sql','0038_engagement_tracking.sql','0039_efficient_sender_and_counters.sql','0040_waiting_sender_capacity.sql','0041_campaign_reply_metrics.sql','0042_quota_expiry_wakeup.sql','0043_customer_accounts.sql','0044_campaign_history_guards.sql','0045_ten_hour_sending_window.sql','0046_queued_capacity_advances.sql','0047_live_workspace_activity.sql','0048_customer_google_oauth.sql','0049_google_oauth_diagnostics.sql','0050_customer_test_deliveries.sql','0051_customer_dashboard_and_google_login.sql','0052_privacy_cleanup_expiry.sql','0053_customer_gmail_inbox.sql','0054_customer_campaign_delivery.sql','0055_matched_reply_evidence.sql','0056_remove_campaign_day_wait.sql','0057_customer_marketing_consent.sql')",'--json'],{encoding:'utf8'});
let applied=[];
try{applied=JSON.parse(schemaCheck.stdout||'[]').flatMap(result=>result.results||[]);}catch{}
if(schemaCheck.status || applied.length!==32){
 console.error('Deployment held: apply migrations 0026 through 0057 after D1 quota is available. No production configuration was changed.');
 process.exit(1);
}
const original=await readFile('wrangler.jsonc');
try {
 const production=JSON.parse(await readFile('wrangler.production.jsonc','utf8'));
 production.pages_build_output_dir='./.pages-release';
 await writeFile('wrangler.jsonc',JSON.stringify(production,null,2));
 const result=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','pages','deploy','./.pages-release','--project-name=relay-mail-dashboard','--branch=main','--commit-dirty=true','--commit-message=Connect Mail Dash React UI to production API'],{stdio:'inherit'});
 if(result.status)process.exitCode=result.status;
}finally{await writeFile('wrangler.jsonc',original);console.log('Restored placeholder Wrangler configuration.');}
