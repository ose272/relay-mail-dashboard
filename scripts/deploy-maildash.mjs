import { readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
// Pages serves the release directory as public files.
const publicRelease=new URL('../.pages-release/',import.meta.url);
for(const file of ['approved-ui/index.html','approved-auth/hosted-login.html']){
 const present=await stat(new URL(file,publicRelease)).catch(()=>null);
 if(!present?.isFile())throw new Error('Production bundle missing: '+file+'. Build the approved frontend before deploying.');
}

// Fail closed if a build accidentally stages the former UI again.
for (const [entry, expected] of [
 ['index.html','Landing page-html.zip'],
 ['approved-ui/index.html','Sendar-redesign-continued.zip'],
 ['approved-auth/hosted-login.html','email-verify.zip']
]) {
 const html=await readFile(new URL(entry,publicRelease),'utf8');
 const scripts=[...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(match=>match[1]);
 const contents=await Promise.all(scripts.map(src=>readFile(new URL(src.replace(/^\//,''),publicRelease),'utf8')));
 if(!contents.some(code=>code.includes(expected)))throw Error('Wrong frontend staged for '+entry+'. Expected '+expected);
}

const privateName=/^(?:\.git|\.env(?:\..*)?|\.dev\.vars(?:\..*)?|node_modules|wrangler(?:\..+)?\.(?:toml|jsonc?)|client_secret.*\.json)$/i;
const entries=await readdir(publicRelease,{recursive:true,withFileTypes:true});
const unexpected=entries.find(entry=>entry.isSymbolicLink()||privateName.test(entry.name)||/\.(?:map|pem|key|p12|pfx)$/i.test(entry.name));
if(unexpected)throw new Error('A source map, private configuration, key, or symlink is in the public release. Remove it before deploying.');

// The API requires the cached queue, usage guard, and bounce migrations. Fail closed instead of deploying against a
// quota-blocked database or a schema that has not been updated yet.
const schemaCheck=spawnSync(process.execPath,['node_modules/wrangler/bin/wrangler.js','d1','execute','relay-mail-dashboard','--remote','--config','wrangler.production.jsonc','--command',"SELECT name FROM d1_migrations WHERE name IN ('0026_cached_sender_budget.sql','0027_app_usage_guard.sql','0028_delivery_bounces.sql','0029_manual_sync_lease.sql','0030_campaign_cancellation.sql','0031_notification_deletion.sql','0032_plan_open_tracking.sql','0033_spam_replies.sql','0034_resumable_campaign_preparation.sql','0035_batch_delete_history_index.sql','0036_efficient_dashboard_queries.sql','0037_nonblocking_delivery_review.sql','0038_engagement_tracking.sql','0039_efficient_sender_and_counters.sql','0040_waiting_sender_capacity.sql','0041_campaign_reply_metrics.sql','0042_quota_expiry_wakeup.sql','0043_customer_accounts.sql','0044_campaign_history_guards.sql','0045_ten_hour_sending_window.sql','0046_queued_capacity_advances.sql','0047_live_workspace_activity.sql','0048_customer_google_oauth.sql','0049_google_oauth_diagnostics.sql','0050_customer_test_deliveries.sql','0051_customer_dashboard_and_google_login.sql','0052_privacy_cleanup_expiry.sql','0053_customer_gmail_inbox.sql','0054_customer_campaign_delivery.sql','0055_matched_reply_evidence.sql','0056_remove_campaign_day_wait.sql','0057_customer_marketing_consent.sql','0058_signup_welcome_emails.sql','0059_customer_app_password_mailboxes.sql','0060_customer_password_recovery.sql','0061_google_profile_photos.sql','0062_customer_email_verification.sql','0063_customer_drafts.sql','0064_customer_mailbox_notifications.sql','0065_remove_campaign_consent_requirement.sql','0066_allow_follow_up_after_delivery_review.sql','0067_customer_email_verification_otp.sql')",'--json'],{encoding:'utf8'});
let applied=[];
try{applied=JSON.parse(schemaCheck.stdout||'[]').flatMap(result=>result.results||[]);}catch{}
if(schemaCheck.status || applied.length!==42){
 console.error('Deployment held: apply migrations 0026 through 0067 after D1 quota is available. No production configuration was changed.');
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
