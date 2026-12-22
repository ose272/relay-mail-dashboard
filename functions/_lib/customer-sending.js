import {googleReviewEmailAllowed,googleReviewWorkspaceAllowed} from './google-review-access.js';
import {campaignsEnabled} from './sendar-features.js';
import {mailboxAccess,MailError} from './customer-gmail-inbox.js';
import {base64url,digest} from './google-identity.js';
import {SEND_WINDOW_MS} from '../../src/send-window.mjs';
import {recipientNotSuppressed} from './customer-consent.js';
import {decryptCredential} from './credentials.js';
import {sendThreadReply,sendCampaignMessage} from './gmail.js';
import {sendFailureHealth,smtpRetryMinutes} from '../../src/send-health.mjs';
const stamp=()=>new Date().toISOString(),plus=ms=>new Date(Date.now()+ms).toISOString();
const validEmail=s=>typeof s==='string'&&s.length<=254&&/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(s);
const validCampaignSubject=s=>typeof s==='string'&&s.trim().length>=3&&/[A-Za-z]/.test(s);
const normalizedCampaignSubject=plan=>{const subject=typeof plan.subject==='string'?plan.subject.trim():'';if(validCampaignSubject(subject))return subject;const name=typeof plan.name==='string'?plan.name.trim():'';return validCampaignSubject(name)?name:'Scouting plan';};
const scoped=googleReviewEmailAllowed;
const replySubject=subject=>/^re:/i.test(subject)?subject:'Re: '+subject;
const validMessageId=value=>typeof value==='string'&&/^<[^<>\s]+@[^<>\s]+>$/.test(value);
const personal=(text,lead)=>text.replace(/\{\{\s*(name|store|email)\s*\}\}|\{\s*(Name|Company|Email)\s*\}/g,(_,legacy,field)=>lead[legacy||(field==='Name'?'name':field==='Company'?'store':'email')]||'');
// The legacy mailbox column is limited to 40. Larger workspace limits use the
// workspace setting for mailboxes still on that default, while preserving
// explicitly smaller mailbox limits.
export const customerCap=(mailboxCap,workspaceCap,override)=>{
 if(override!=null)return Number(override);
 const individual=Number(mailboxCap)||40,configured=Number(workspaceCap)||40;
 return configured>40&&individual===40?configured:Math.min(individual,configured);
};
async function listCampaigns(db,ws){
 if(db.__pgClient){
  const {results}=await db.prepare(`WITH recent AS (
   SELECT * FROM customer_campaigns WHERE workspace_id=? ORDER BY created_at DESC,id LIMIT 100
  ), totals AS (
   SELECT d.campaign_id,d.status,COUNT(*) AS quantity FROM customer_outbox d
   JOIN recent c ON c.id=d.campaign_id AND c.workspace_id=d.workspace_id
   GROUP BY d.campaign_id,d.status
  )
  SELECT c.id,c.name,c.status,CASE WHEN c.plans_json LIKE '{%' THEN 'follow-up' ELSE 'initial' END AS send_kind,
   c.created_at AS created,c.planned_sends AS plannedSends,c.next_send_at AS nextSendAt,c.prepared_count AS prepared,
   t.status AS delivery_status,t.quantity
  FROM recent c LEFT JOIN totals t ON t.campaign_id=c.id ORDER BY c.created_at DESC,c.id`).bind(ws).all();
  const counters={sent:'sent',queued:'pending',uncertain:'uncertain',failed:'failed',cancelled:'cancelled',sending:'inFlight'};
  const campaigns=new Map();
  for(const {delivery_status,quantity,...row} of results){
   if(!campaigns.has(row.id))campaigns.set(row.id,{...row,sent:0,pending:0,uncertain:0,failed:0,inFlight:0,cancelled:row.status==='Cancelled'?Math.max(0,row.plannedSends-row.prepared):0});
   const key=counters[delivery_status];
   if(key)campaigns.get(row.id)[key]+=Number(quantity);
  }
  return [...campaigns.values()];
 }
 return (await db.prepare("SELECT id,name,status,CASE WHEN plans_json LIKE '{%' THEN 'follow-up' ELSE 'initial' END AS send_kind,created_at AS created,planned_sends AS plannedSends,sent_count AS sent,pending_count AS pending,uncertain_count AS uncertain,failed_count AS failed,cancelled_count AS cancelled,in_flight AS inFlight,next_send_at AS nextSendAt,prepared_count AS prepared FROM customer_campaigns WHERE workspace_id=? ORDER BY created_at DESC,id LIMIT 100").bind(ws).all()).results;
}
export async function campaignList(db,ws){
 const campaigns=await listCampaigns(db,ws);
 const active=campaigns.find(campaign=>['Sending','Scheduled'].includes(campaign.status)&&campaign.pending>0);
 if(!active)return campaigns;
 const now=stamp();
 const wait=await db.prepare(`SELECT
  SUM(CASE WHEN m.status<>'connected' OR m.paused=1 OR m.id IS NULL THEN 1 ELSE 0 END) AS unavailable,
  SUM(CASE WHEN m.status='connected' AND m.paused=0 AND (d.retry_after<=? OR d.last_error='Existing sender hold') THEN 1 ELSE 0 END) AS ready,
  MIN(CASE WHEN m.status='connected' AND m.paused=0 AND d.retry_after>? AND COALESCE(d.last_error,'')<>'Existing sender hold' THEN d.retry_after END) AS next_attempt,
  MIN(CASE WHEN m.status='connected' AND m.paused=0 AND d.retry_after>? THEN d.last_error END) AS reason,
  COUNT(DISTINCT CASE WHEN m.status='connected' AND m.paused=0 AND d.retry_after>? THEN d.last_error END) AS reasons
 FROM customer_outbox d LEFT JOIN customer_google_mailboxes m ON m.id=d.mailbox_id AND m.workspace_id=d.workspace_id
 WHERE d.workspace_id=? AND d.campaign_id=? AND d.status='queued'`).bind(now,now,now,now,ws,active.id).first();
 active.unavailable=Number(wait?.unavailable||0);
 active.ready=Number(wait?.ready||0);
 active.nextSendAt=wait?.next_attempt||null;
 active.waitReason=Number(wait?.reasons)===1?wait.reason:null;
 return campaigns;
}
export async function startCustomerCampaign({env,db,user,batchIds=[]}){
 if(!campaignsEnabled(env))throw new MailError(409,'Campaigns and bulk sending are currently disabled.');
 if(!Array.isArray(batchIds)||batchIds.length>90||batchIds.some(id=>typeof id!=='string'||!id||id.length>100))throw new MailError(400,'Choose up to 90 imported lists.');
 batchIds=[...new Set(batchIds)];
 const old=await db.prepare("SELECT id,status FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused') LIMIT 1").bind(user.workspace_id).first();if(old)return {ok:true,campaignId:old.id,status:old.status,reused:true};
 const allPlans=(await db.prepare('SELECT id,name,subject,body FROM customer_plans WHERE workspace_id=? AND archived_at IS NULL ORDER BY created_at,id LIMIT 100').bind(user.workspace_id).all()).results;
 const plans=allPlans.map(plan=>({...plan,subject:normalizedCampaignSubject(plan)}));
 if(!plans.length)throw new MailError(409,'Create at least one active scouting plan before starting a campaign.');
 const accounts=(await db.prepare("SELECT id,email,cap,quota_cap,auth_type FROM customer_google_mailboxes WHERE workspace_id=? AND status='connected' AND paused=0 ORDER BY connected_at,id").bind(user.workspace_id).all()).results.filter(account=>account.auth_type==='app_password'||scoped(env,user.email));
 const defaultCap=await db.prepare("SELECT value FROM customer_workspace_settings WHERE workspace_id=? AND key='cap'").bind(user.workspace_id).first();
 for(const account of accounts)account.cap=customerCap(account.cap,defaultCap?.value??account.cap,account.quota_cap);
 const listFilter=batchIds.length?' AND l.batch_id IN ('+batchIds.map(()=>'?').join(',')+')':'';
 const count=await db.prepare(`SELECT COUNT(*) AS total,MAX(l.id) AS upper FROM customer_leads l WHERE l.workspace_id=? AND l.status='Ready' AND ${recipientNotSuppressed()}`+listFilter).bind(user.workspace_id,...batchIds).first();
 if(!Number(count.total))throw new MailError(409,'No eligible contacts were found in the selected lists. Check that the lists contain active contacts who have not unsubscribed.');
 if(!plans.length)throw new MailError(409,'Create an active scouting plan in Drafts before starting a campaign.');
 if(!accounts.length)throw new MailError(409,'Connect an eligible mailbox in Connected accounts before starting a campaign.');
 const id=crypto.randomUUID(),now=stamp();for(const a of accounts)a.hash=await digest(a.email.toLowerCase());
 const contactCount=Number(count.total),maxCap=accounts.reduce((max,account)=>Math.max(max,account.cap),0);
 if(contactCount<maxCap)throw new MailError(409,`This campaign needs at least ${maxCap} distinct eligible contacts to give each mailbox its quota without repeating a contact from the same mailbox. Add ${maxCap-contactCount} more contacts.`);
 // Snapshot contacts separately so the campaign can reuse them across senders
 // without storing a potentially large list of assignments in one JSON value.
 const snapshot={accounts,batchIds,quotaAllocation:true,contactCount};
 const plannedSends=accounts.reduce((sum,account)=>sum+account.cap,0);
 try{await db.batch([
  db.prepare('INSERT INTO customer_campaigns(id,workspace_id,created_at,updated_at,planned_sends,lead_upper,senders_json,plans_json) VALUES(?,?,?,?,?,?,?,?)').bind(id,user.workspace_id,now,now,plannedSends,count.upper,JSON.stringify(snapshot),JSON.stringify(plans)),
  db.prepare(`INSERT INTO customer_campaign_contacts(campaign_id,position,lead_id) SELECT ?,ROW_NUMBER() OVER(ORDER BY l.id)-1,l.id FROM customer_leads l WHERE l.workspace_id=? AND l.status='Ready' AND ${recipientNotSuppressed()}`+listFilter+' AND l.id<=?').bind(id,user.workspace_id,...batchIds,count.upper)
 ]);}catch(e){const prior=await db.prepare("SELECT id,status FROM customer_campaigns WHERE workspace_id=? AND status IN('Preparing','Sending','Scheduled','User paused')").bind(user.workspace_id).first();if(prior)return {ok:true,campaignId:prior.id,status:prior.status,reused:true};throw e;}
 return {ok:true,campaignId:id,status:'Preparing'};
}
const followUpSourceFilter = `FROM customer_outbox o
 JOIN customer_leads l ON l.id=o.lead_id AND l.workspace_id=o.workspace_id AND lower(l.email)=lower(o.recipient)
 JOIN customer_google_mailboxes m ON m.id=o.mailbox_id AND m.workspace_id=o.workspace_id
 WHERE o.workspace_id=? AND o.campaign_id=? AND o.status='sent' AND o.sent_at IS NOT NULL
 AND o.request_key LIKE 'campaign:%' AND m.status='connected' AND m.paused=0
 AND (m.auth_type='app_password' OR ?=1)
 AND ((m.auth_type='app_password' AND COALESCE(o.provider_message_id,'')<>'') OR (m.auth_type<>'app_password' AND COALESCE(o.provider_thread_id,'')<>''))
 AND ${recipientNotSuppressed()}`;

export async function startCustomerFollowUp({env,db,user,body}){
 if(!campaignsEnabled(env))throw new MailError(409,'Campaigns and bulk sending are currently disabled.');
 const allowOAuth=scoped(env,user.email);
 const {requestId,sourceCampaignId,message}=body;
 const batchIds=body.batchIds??[];
 if(typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId)||typeof sourceCampaignId!=='string'||!sourceCampaignId||typeof message!=='string'||!message.trim()||message.length>20000||!Array.isArray(batchIds)||batchIds.length>100||batchIds.some(id=>typeof id!=='string'||!id||id.length>100)){
  throw new MailError(400,'Choose an original campaign and enter a follow-up of up to 20,000 characters.');
 }
 const ws=user.workspace_id,snapshot=JSON.stringify({sourceCampaignId,message,batchIds:[...new Set(batchIds)].sort(),...(allowOAuth?{}:{allowOAuth:false})});
 const existing=await db.prepare('SELECT id,status,plans_json FROM customer_campaigns WHERE workspace_id=? AND id=?').bind(ws,requestId).first();
 if(existing){
  if(existing.plans_json!==snapshot)throw new MailError(409,'This follow-up request was already used with different content.');
  return {ok:true,campaignId:existing.id,status:existing.status,reused:true};
 }
 const source=await db.prepare("SELECT c.name,c.status,c.plans_json FROM customer_campaigns c WHERE c.workspace_id=? AND c.id=? AND c.status IN('Complete','Needs review') AND c.prepared_count>=c.planned_sends AND c.plans_json LIKE '[%' AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.workspace_id=c.workspace_id AND d.campaign_id=c.id AND d.status IN('queued','sending'))").bind(ws,sourceCampaignId).first();
 if(!source)throw new MailError(404,'Choose an original campaign with no deliveries still queued or in progress.');
 let sourcePlans=[];try{sourcePlans=JSON.parse(source.plans_json);}catch{}
 if(!Array.isArray(sourcePlans)||sourcePlans.some(plan=>!validCampaignSubject(plan.subject)))throw new MailError(409,'The original campaign has a blank or invalid scouting-plan subject. Add a subject before starting a follow-up.');
 const listFilter=batchIds.length?' AND l.batch_id IN ('+batchIds.map(()=>'?').join(',')+')':'';
 const count=await db.prepare('SELECT COUNT(*) AS total,MAX(o.id) AS upper '+followUpSourceFilter+listFilter).bind(ws,sourceCampaignId,Number(allowOAuth),...batchIds).first();
 if(!Number(count.total))throw new MailError(409,'There are no confirmed original emails with an eligible sender and recipient for this follow-up.');
 const now=stamp();
 try{
  const statements=[];
  if(db.__pgClient&&source.status==='Needs review'){
   // Production's older unique index includes review-only campaigns. Close the
   // sending run, preserving each unconfirmed delivery and the review badge.
   statements.push(db.prepare("UPDATE customer_campaigns SET status='Complete',updated_at=?,next_send_at=NULL WHERE id=? AND workspace_id=? AND status='Needs review' AND prepared_count>=planned_sends AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=customer_campaigns.id AND d.workspace_id=customer_campaigns.workspace_id AND d.status IN('queued','sending'))").bind(now,sourceCampaignId,ws));
  }
  statements.push(db.prepare('INSERT INTO customer_campaigns(id,workspace_id,name,created_at,updated_at,planned_sends,lead_upper,senders_json,plans_json) VALUES(?,?,?,?,?,?,?,?,?)').bind(requestId,ws,'Follow-up: '+source.name,now,now,Number(count.total),count.upper,'[]',snapshot));
  if(statements.length===1)await statements[0].run();else await db.batch(statements);
 }catch(error){
  const prior=await db.prepare("SELECT id,status,plans_json FROM customer_campaigns WHERE workspace_id=? AND (id=? OR status IN('Preparing','Sending','Scheduled','User paused')) ORDER BY CASE WHEN id=? THEN 0 ELSE 1 END LIMIT 1").bind(ws,requestId,requestId).first();
  if(prior?.id===requestId&&prior.plans_json===snapshot)return {ok:true,campaignId:prior.id,status:prior.status,reused:true};
  if(prior)throw new MailError(409,'Finish or cancel the current campaign before starting this follow-up.');
  throw error;
 }
 return {ok:true,campaignId:requestId,status:'Preparing'};
}

async function prepareQuotaPage(db,ws,claim,lease,snapshot,plans,now){
 const offset=Number(claim.lead_cursor)||0,senders=snapshot.accounts;
 if(offset===0){
  const count=await db.prepare('SELECT COUNT(*) AS total FROM customer_campaign_contacts WHERE campaign_id=?').bind(claim.id).first();
  if(Number(count.total)!==snapshot.contactCount)throw new MailError(409,'The contact list changed during campaign creation. Cancel this campaign and start it again.');
 }
 const end=Math.min(offset+80,Number(claim.planned_sends)),slots=[];
 let senderIndex=0,firstSlot=0;
 while(senderIndex<senders.length&&offset>=firstSlot+senders[senderIndex].cap){firstSlot+=senders[senderIndex].cap;senderIndex++;}
 for(let ordinal=offset;ordinal<end;ordinal++){
  while(ordinal>=firstSlot+senders[senderIndex].cap){firstSlot+=senders[senderIndex].cap;senderIndex++;}
  const slot=ordinal-firstSlot,position=ordinal%snapshot.contactCount;
  slots.push({senderIndex,slot,position});
 }
 const positions=[...new Set(slots.map(slot=>slot.position))];
 const rows=positions.length?(await db.prepare(`SELECT c.position,l.id,l.email,l.name,l.store FROM customer_campaign_contacts c JOIN customer_leads l ON l.id=c.lead_id AND l.workspace_id=? WHERE c.campaign_id=? AND c.position IN (${positions.map(()=>'?').join(',')}) AND l.status='Ready' AND ${recipientNotSuppressed()}`).bind(ws,claim.id,...positions).all()).results:[];
 const contacts=new Map(rows.map(row=>[Number(row.position),row]));
 const statements=[];
 for(const slot of slots){
  const lead=contacts.get(slot.position);if(!lead)continue;
  const sender=senders[slot.senderIndex],plan=plans[slot.senderIndex%plans.length];
  const subject=personal(plan.subject,lead).replace(/[\r\n]/g,' ');
  const key='campaign:'+claim.id+':'+sender.id+':'+slot.slot;
  statements.push(db.prepare("INSERT INTO customer_outbox(id,workspace_id,campaign_id,mailbox_id,sender_hash,lead_id,plan_id,plan_name,recipient,subject,body,request_key,payload_hash,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_campaigns WHERE id=? AND workspace_id=? AND status='Preparing' AND prepare_lease=?) ON CONFLICT DO NOTHING").bind(crypto.randomUUID(),ws,claim.id,sender.id,sender.hash,lead.id,plan.id,plan.name,lead.email,subject,personal(plan.body,lead),key,'snapshot',now,claim.id,ws,lease));
 }
 const prepared=claim.prepared_count+statements.length,done=end>=Number(claim.planned_sends);
 statements.push(db.prepare("UPDATE customer_campaigns SET prepared_count=?,lead_cursor=?,status=CASE WHEN ? THEN 'Sending' ELSE status END,planned_sends=CASE WHEN ? THEN ? ELSE planned_sends END,updated_at=?,prepare_until=NULL,prepare_lease=NULL WHERE id=? AND workspace_id=? AND status='Preparing' AND prepare_lease=?").bind(prepared,String(end),Number(done),Number(done),prepared,now,claim.id,ws,lease));
 await db.batch(statements);
 if(done)await settleCampaign(db,ws,claim.id);
 return {ok:true,prepared,done,preparation:{prepared,total:done?prepared:claim.planned_sends,status:done?'Sending':'Preparing'}};
}

export async function prepareCustomerCampaign(db,ws,id,env={}){
 if(!campaignsEnabled(env))throw new MailError(409,'Campaigns and bulk sending are currently disabled.');
 const now=stamp(),lease=crypto.randomUUID();const claim=await db.prepare("UPDATE customer_campaigns SET prepare_lease=?,prepare_until=? WHERE id=? AND workspace_id=? AND status='Preparing' AND (prepare_until IS NULL OR prepare_until<?) RETURNING *").bind(lease,plus(60000),id,ws,now).first();if(!claim)return {busy:true};
 try{
  const plans=JSON.parse(claim.plans_json),followUp=!Array.isArray(plans);
  const senderSnapshot=JSON.parse(claim.senders_json);
  if(!followUp&&senderSnapshot.quotaAllocation)return await prepareQuotaPage(db,ws,claim,lease,senderSnapshot,plans,now);
  const senders=Array.isArray(senderSnapshot)?senderSnapshot:senderSnapshot.accounts;
  const batches=followUp?plans.batchIds:(senderSnapshot.batchIds||[]);
  // One pass through this wave respects each mailbox's configured cap. Repeat
  // the wave for later rolling windows without repeating any contact.
  const senderWave=[];
  if(!followUp&&senderSnapshot.capacityAllocation&&!senderSnapshot.repeatedAssignments){
   const maxCap=Math.max(0,...senders.map(sender=>Number(sender.cap)||0));
   for(let wave=0;wave<maxCap;wave++)for(let index=0;index<senders.length;index++){
    if(wave<Number(senders[index].cap))senderWave.push(index);
   }
  }

  const listFilter=batches.length?' AND l.batch_id IN ('+batches.map(()=>'?').join(',')+')':'';
  const repeated=senderSnapshot.repeatedAssignments;
  const offset=repeated?(Number(claim.lead_cursor)||0):0;
  // D1 has a conservative bound-parameter limit for the lead lookup. Keep
  // repeated allocation pages small; writes are still committed in safe
  // sub-batches below.
  const chunk=repeated?.slice(offset,offset+80);
  let repeatedRows;
  if(chunk){
   const leadIds=[...new Set(chunk.map(([leadId])=>leadId))];
   const {results}=leadIds.length
    ? await db.prepare(`SELECT l.id,l.email,l.name,l.store FROM customer_leads l WHERE l.workspace_id=? AND l.status='Ready' AND ${recipientNotSuppressed()} AND l.id IN (${leadIds.map(()=>'?').join(',')})`).bind(ws,...leadIds).all()
    : {results:[]};
   const leadsById=new Map(results.map(lead=>[lead.id,lead]));
   repeatedRows=chunk.flatMap(([leadId,senderIndex])=>leadsById.has(leadId)?[{...leadsById.get(leadId),senderIndex}]:[]);
  }
  const rows=repeatedRows??(followUp
    ? (await db.prepare('SELECT o.id,o.lead_id,o.mailbox_id,o.sender_hash,o.recipient,o.subject,o.plan_id,o.plan_name,l.name,l.store,l.email '+followUpSourceFilter+listFilter+' AND o.id>? AND o.id<=? ORDER BY o.id LIMIT 400').bind(ws,plans.sourceCampaignId,Number(plans.allowOAuth!==false),...batches,claim.lead_cursor,claim.lead_upper).all()).results
   : (await db.prepare(`SELECT l.id,l.email,l.name,l.store FROM customer_leads l WHERE l.workspace_id=? AND l.status='Ready' AND l.id>? AND l.id<=? AND ${recipientNotSuppressed()}`+listFilter+' ORDER BY l.id LIMIT 400').bind(ws,claim.lead_cursor,claim.lead_upper,...batches).all()).results);
  const statements=rows.map((lead,i)=>{
   const ordinal=claim.prepared_count+i;
   const senderIndex=lead.senderIndex??(senderWave.length?senderWave[ordinal%senderWave.length]:ordinal%senders.length);
   const a=followUp?{id:lead.mailbox_id,hash:lead.sender_hash}:senders[senderIndex];
   const p=followUp?{id:lead.plan_id,name:lead.plan_name,subject:lead.subject,body:plans.message}:plans[senderIndex%plans.length];
   const subject=(followUp?p.subject:personal(p.subject,lead)).replace(/[\r\n]/g,' ');
   const key=followUp?'follow-up:'+id+':'+lead.id:'campaign:'+id+':'+lead.id+(repeated?':'+a.id:'');
   return db.prepare("INSERT INTO customer_outbox(id,workspace_id,campaign_id,mailbox_id,sender_hash,lead_id,plan_id,plan_name,recipient,subject,body,request_key,payload_hash,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM customer_campaigns WHERE id=? AND workspace_id=? AND status='Preparing' AND prepare_lease=?) ON CONFLICT DO NOTHING").bind(crypto.randomUUID(),ws,id,a.id,a.hash,followUp?lead.lead_id:lead.id,p.id,p.name,followUp?lead.recipient:lead.email,subject,personal(p.body,lead),key,'snapshot',now,id,ws,lease);
  });
  const done=repeated?offset+chunk.length>=repeated.length:rows.length<400||claim.prepared_count+rows.length>=claim.planned_sends;
  const cursor=repeated?String(offset+chunk.length):rows.at(-1)?.id||claim.lead_cursor;
  statements.push(db.prepare("UPDATE customer_campaigns SET prepared_count=prepared_count+?,lead_cursor=?,status=CASE WHEN ? THEN 'Sending' ELSE status END,planned_sends=CASE WHEN ? THEN prepared_count+? ELSE planned_sends END,updated_at=?,prepare_until=NULL,prepare_lease=NULL WHERE id=? AND workspace_id=? AND status='Preparing' AND prepare_lease=?").bind(rows.length,cursor,Number(done),Number(done),rows.length,now,id,ws,lease));
  // Keep D1 transactions below the provider's practical write threshold. The
  // inserts are idempotent by request_key, so a retry can safely continue after
  // a partial page without duplicating deliveries.
  for(let i=0;i<statements.length;i+=100)await db.batch(statements.slice(i,i+100));
  if(done&&!rows.length)await settleCampaign(db,ws,id);const prepared=claim.prepared_count+rows.length;return {ok:true,prepared,done,preparation:{prepared,total:done?prepared:claim.planned_sends,status:done?'Sending':'Preparing'}};
 }finally{await db.prepare('UPDATE customer_campaigns SET prepare_until=NULL,prepare_lease=NULL WHERE id=? AND workspace_id=? AND prepare_lease=?').bind(id,ws,lease).run();}
}
export async function settleCampaign(db,ws,id){
 if(!id)return;
 await db.prepare("UPDATE customer_campaigns SET status=CASE WHEN EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=customer_campaigns.id AND d.workspace_id=customer_campaigns.workspace_id AND d.status='uncertain') THEN 'Needs review' ELSE 'Complete' END,next_send_at=NULL,updated_at=? WHERE id=? AND workspace_id=? AND status IN('Sending','Scheduled','Needs review') AND prepared_count>=planned_sends AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=customer_campaigns.id AND d.workspace_id=customer_campaigns.workspace_id AND d.status IN('queued','sending'))").bind(stamp(),id,ws).run();
}
export async function controlCustomerCampaign(db,ws,body,action){
 const id=body.campaignId,run=typeof id==='string'?await db.prepare('SELECT id,status FROM customer_campaigns WHERE id=? AND workspace_id=?').bind(id,ws).first():null;if(!run)throw new MailError(404,'Campaign not found.');
 if(action==='cancel'){await db.batch([db.prepare("UPDATE customer_campaigns SET status='Cancelled',cancelled_count=cancelled_count+MAX(0,planned_sends-prepared_count),updated_at=? WHERE id=? AND workspace_id=? AND status<>'Cancelled'").bind(stamp(),id,ws),db.prepare("UPDATE customer_outbox SET status='cancelled' WHERE campaign_id=? AND workspace_id=? AND status='queued'").bind(id,ws)]);return {ok:true};}
 if(action==='pause'){await db.prepare("UPDATE customer_campaigns SET status='User paused',updated_at=? WHERE id=? AND workspace_id=? AND status IN('Sending','Scheduled')").bind(stamp(),id,ws).run();return {ok:true};}
 if(['Cancelled','Complete'].includes(run.status))throw new MailError(409,'This campaign has ended.');
 await db.prepare("UPDATE customer_campaigns SET status='Sending',next_send_at=NULL,updated_at=? WHERE id=? AND workspace_id=? AND status IN('User paused','Scheduled','Needs review') AND prepared_count>=planned_sends").bind(stamp(),id,ws).run();await settleCampaign(db,ws,id);return {ok:true};
}
export async function senderUsage(db,row,legacyDb=db){
 const cutoff=new Date(Date.now()-SEND_WINDOW_MS).toISOString(),hash=await digest(row.email.toLowerCase());
 const [own,test,retained,legacy,preference]=await Promise.all([
  db.prepare("SELECT COUNT(*) AS used,MIN(started_at) AS earliest,MAX(COALESCE(sent_at,started_at)) AS latest FROM customer_outbox WHERE sender_hash=? AND status IN('sending','sent','uncertain') AND started_at>?").bind(hash,cutoff).first(),
  db.prepare("SELECT COUNT(*) AS used,MIN(d.started_at) AS earliest,MAX(COALESCE(d.sent_at,d.started_at)) AS latest FROM customer_test_deliveries d JOIN customer_google_mailboxes m ON m.id=d.mailbox_id WHERE m.google_sub=? AND d.status IN('sending','sent','uncertain') AND d.started_at>?").bind(row.google_sub,cutoff).first(),
  db.prepare('SELECT COUNT(*) AS used,MIN(used_at) AS earliest,MAX(used_at) AS latest FROM customer_retained_send_usage WHERE sender_hash=? AND used_at>?').bind(hash,cutoff).first(),
  legacyDb.prepare('SELECT id,cap,send_retry_after FROM accounts WHERE lower(email)=?').bind(row.email.toLowerCase()).first(),
  db.prepare("SELECT value FROM customer_workspace_settings WHERE workspace_id=? AND key='cap'").bind(row.workspace_id).first()
 ]);
 let history={used:0,earliest:null};
 if(legacy){
  const [usage,active]=await Promise.all([
   legacyDb.prepare("SELECT COUNT(*) AS used,MIN(COALESCE(sent_at,started_at)) AS earliest,MAX(COALESCE(sent_at,started_at)) AS latest FROM campaign_deliveries WHERE account_id=? AND status IN('sending','sent','uncertain') AND COALESCE(sent_at,started_at)>?").bind(legacy.id,cutoff).first(),
   legacyDb.prepare("SELECT 1 AS busy FROM campaign_deliveries d JOIN campaigns c ON c.id=d.campaign_id WHERE d.account_id=? AND (d.status='sending' OR (d.status='queued' AND c.status IN('Sending','Scheduled'))) LIMIT 1").bind(legacy.id).first()
  ]);
  history=usage;
  if(active)legacy.active=true;
 }
 const all=[own,test,retained,history],earliest=all.map(r=>r.earliest).filter(Boolean).sort()[0];const configured=customerCap(row.cap,preference?.value??row.cap,row.quota_cap);const legacyCap=legacy?.cap==null?configured:Number(legacy.cap);return {hash,used:all.reduce((n,r)=>n+Number(r.used||0),0),cap:Math.min(configured,legacyCap),latest:all.map(r=>r.latest).filter(Boolean).sort().at(-1)||null,retry:earliest?new Date(Date.parse(earliest)+SEND_WINDOW_MS+1000).toISOString():plus(60000),legacy};
}
export function campaignIntervalMs(env,cap){
 const configured=env.SENDAR_CAMPAIGN_MIN_INTERVAL_SECONDS;
 if(String(configured).toLowerCase()==='random')return 1000+Math.floor(Math.random()*7001);
 if(configured!==undefined&&String(configured).trim()!==''&&Number.isFinite(Number(configured))&&Number(configured)>=0){
  return Math.max(0,Number(configured))*1000;
 }
 // Campaign allocation already limits each mailbox to its configured rolling
 // window. Do not add an implicit 15-minute delay between messages: that made
 // a full 40-message mailbox allocation appear stalled for hours. Operators
 // can still set SENDAR_CAMPAIGN_MIN_INTERVAL_SECONDS explicitly when a
 // provider-specific pacing policy is required.
 return 0;
}
async function defer(db,job,until,reason){
 if(reason==='Campaign pacing'){
  await db.prepare("UPDATE customer_outbox SET retry_after=?,last_error=? WHERE workspace_id=? AND sender_hash=? AND campaign_id IS NOT NULL AND status='queued' AND retry_after<?").bind(until,reason,job.workspace_id,job.sender_hash,until).run();
 }
 const mailboxHold=['Rolling sender capacity','Provider cooldown','Shared sender cooldown','Gmail rate limit','Mailbox unavailable or paused','Sender in use by Relay Mail'].includes(reason);
 const deliveries=mailboxHold
  ?db.prepare("UPDATE customer_outbox SET retry_after=?,last_error=? WHERE workspace_id=? AND sender_hash=? AND status='queued' AND (retry_after<? OR last_error='Existing sender hold')").bind(until,reason,job.workspace_id,job.sender_hash,until)
  :db.prepare("UPDATE customer_outbox SET retry_after=?,last_error=? WHERE id=? AND workspace_id=? AND status='queued'").bind(until,reason,job.id,job.workspace_id);
 await db.batch([deliveries,...(job.campaign_id?[db.prepare("UPDATE customer_campaigns SET status='Scheduled',next_send_at=CASE WHEN next_send_at IS NULL OR next_send_at>? THEN ? ELSE next_send_at END WHERE id=? AND workspace_id=? AND status IN('Sending','Scheduled')").bind(until,until,job.campaign_id,job.workspace_id)]:[])]);
 return {deferred:true,retryAfter:until,reason};
}

const isDirectMessage=job=>!job.campaign_id&&/^(compose|contact):/.test(job.request_key);

async function showDirectSendInInbox(db,job,mailboxEmail){
 if(job.thread_id)return job.thread_id;
 const ws=job.workspace_id;
 const mailbox=mailboxEmail|| (await db.prepare('SELECT email FROM customer_google_mailboxes WHERE id=? AND workspace_id=?').bind(job.mailbox_id,ws).first())?.email;
 if(!mailbox)throw new Error('Sent mailbox missing from workspace.');
 const messageId=validMessageId(job.provider_message_id)?job.provider_message_id:'<'+job.id+'@sendar.com.de>';
 const providerThreadId=job.provider_thread_id||'imap_'+messageId.replace(/[^A-Za-z0-9_-]/g,'_').slice(0,180);
 const providerMessageId=job.provider_message_id||messageId;
 const contact=job.lead_id?await db.prepare('SELECT name FROM customer_leads WHERE id=? AND workspace_id=?').bind(job.lead_id,ws).first():null;
 await db.prepare('INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(mailbox_id,provider_id) DO NOTHING').bind(job.id,ws,job.mailbox_id,providerThreadId,job.recipient,contact?.name||job.recipient,job.subject,job.sent_at).run();
 const thread=await db.prepare('SELECT id FROM customer_mail_threads WHERE workspace_id=? AND mailbox_id=? AND provider_id=?').bind(ws,job.mailbox_id,providerThreadId).first();
 if(!thread)throw new Error('Sent conversation missing from workspace.');
 await db.batch([
  db.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,?,?,'out',?,?,?) ON CONFLICT(thread_id,provider_id) DO NOTHING").bind(crypto.randomUUID(),ws,thread.id,providerMessageId,mailbox,job.body,job.sent_at,messageId),
  db.prepare("UPDATE customer_outbox SET thread_id=? WHERE id=? AND workspace_id=? AND status='sent' AND thread_id IS NULL").bind(thread.id,job.id,ws)
 ]);
 return thread.id;
}

export async function dispatchCustomerDelivery({env,db,id,workspaceId,legacyDb=db.__pgClient?env.DB:db,fetcher=fetch,sendReply=sendThreadReply,sendCampaign=sendCampaignMessage}){
 const job=await db.prepare('SELECT * FROM customer_outbox WHERE id=? AND workspace_id=?').bind(id,workspaceId).first();if(!job)throw new MailError(404,'Delivery not found.');if(job.campaign_id&&!campaignsEnabled(env))return {disabled:true,status:job.status};if(job.status==='sent'&&isDirectMessage(job)){
  const threadId=await showDirectSendInInbox(db,job).catch(()=>null);
  return {status:'sent',sent:true,threadId};
 }
 if(job.status!=='queued')return {status:job.status,sent:job.status==='sent'};
 if(job.campaign_id&&!validCampaignSubject(job.subject)){
  await db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Invalid campaign subject blocked before delivery' WHERE id=? AND workspace_id=? AND status='queued'").bind(id,workspaceId).run();
  await settleCampaign(db,workspaceId,job.campaign_id);
  return {cancelled:true,status:'cancelled',reason:'blank_subject'};
 }
 const row=await db.prepare("SELECT * FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected'").bind(job.mailbox_id,workspaceId).first();
 if(!row||row.paused||(row.auth_type!=='app_password'&&!await googleReviewWorkspaceAllowed(env,db,workspaceId)))return defer(db,job,plus(3600000),'Mailbox unavailable or paused');
 if(row.send_retry_after&&row.send_retry_after>stamp())return defer(db,job,row.send_retry_after,'Provider cooldown');
 const owner=crypto.randomUUID(),hash=job.sender_hash;await db.prepare('INSERT INTO customer_sender_locks(sender_hash) VALUES(?) ON CONFLICT(sender_hash) DO NOTHING').bind(hash).run();
 const lock=await db.prepare('UPDATE customer_sender_locks SET owner=?,expires_at=? WHERE sender_hash=? AND expires_at<?').bind(owner,plus(300000),hash,stamp()).run();if(!lock.meta?.changes)return {busy:true};
 let dispatchStarted=false;
 const appPasswordUsed=row.auth_type==='app_password';
 try{
  const usage=await senderUsage(db,row,legacyDb);
  if(usage.legacy?.send_retry_after>stamp())return defer(db,job,usage.legacy.send_retry_after,'Shared sender cooldown');
  if(env.RELAY_MAIL_RETIRED!=='1'&&usage.legacy?.active)return defer(db,job,plus(3600000),'Sender in use by Relay Mail');
  if(job.campaign_id){
     const prior=await db.prepare("SELECT id FROM customer_outbox WHERE workspace_id=? AND campaign_id=? AND (mailbox_id=? OR COALESCE((SELECT json_extract(c.senders_json,'$.quotaAllocation') FROM customer_campaigns c WHERE c.id=customer_outbox.campaign_id AND c.workspace_id=customer_outbox.workspace_id),0)=0) AND recipient=? COLLATE NOCASE AND id<>? AND status IN('sending','sent','uncertain') LIMIT 1").bind(workspaceId,job.campaign_id,job.mailbox_id,job.recipient,id).first();
   if(prior){
    await db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Duplicate campaign recipient blocked' WHERE id=? AND workspace_id=? AND status='queued'").bind(id,workspaceId).run();
    await settleCampaign(db,workspaceId,job.campaign_id);
    return {cancelled:true,status:'cancelled'};
   }
  }
  if(usage.used>=usage.cap)return defer(db,job,usage.retry,'Rolling sender capacity');
  if(job.campaign_id){
   const next=Date.parse(usage.latest)+campaignIntervalMs(env,usage.cap);
   if(Number.isFinite(next)&&next>Date.now())return defer(db,job,new Date(next).toISOString(),'Campaign pacing');
  }
  if(job.campaign_id){const allowed=await db.prepare(`SELECT l.id FROM customer_leads l WHERE l.id=? AND l.workspace_id=? AND l.email=? COLLATE NOCASE AND ${recipientNotSuppressed()}`).bind(job.lead_id,workspaceId,job.recipient).first();if(!allowed){await db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Recipient unavailable or unsubscribed' WHERE id=? AND workspace_id=? AND status='queued'").bind(id,workspaceId).run();await settleCampaign(db,workspaceId,job.campaign_id);return {cancelled:true,status:'cancelled'};}}
  if(!job.campaign_id&&!job.thread_id&&await db.prepare('SELECT 1 AS blocked FROM customer_suppressions WHERE workspace_id=? AND email=? COLLATE NOCASE').bind(workspaceId,job.recipient).first()){await db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Recipient unsubscribed' WHERE id=? AND workspace_id=? AND status='queued'").bind(id,workspaceId).run();return {cancelled:true,status:'cancelled'};}
  let call=null,appPassword='';
  if(row.auth_type==='app_password'){
   if(!row.app_password_ciphertext)throw new MailError(409,'Reconnect this mailbox with a new app password.');
   appPassword=await decryptCredential(row.email,row.app_password_ciphertext,env.CREDENTIALS_ENCRYPTION_KEY);
  }else{
   const access=await mailboxAccess(env,db,workspaceId,row.id,fetcher),scopes=row.granted_scopes.split(/\s+/);
   if(!scopes.some(s=>s.endsWith('/gmail.send')||s.endsWith('/gmail.modify')))throw new MailError(409,'Reconnect this mailbox to grant sending permission.');
   call=access.call;
  }
  if(!validEmail(row.email)||!validEmail(job.recipient)||/[\r\n]/.test(job.subject))throw new MailError(400,'Invalid email headers.');
  let thread=null,last=null,references=[];if(job.thread_id){thread=await db.prepare('SELECT provider_id,trashed FROM customer_mail_threads WHERE id=? AND workspace_id=? AND mailbox_id=?').bind(job.thread_id,workspaceId,row.id).first();if(!thread||thread.trashed)throw new MailError(409,'Conversation is unavailable or in Trash.');references=(await db.prepare("SELECT message_id FROM customer_mail_messages WHERE thread_id=? AND workspace_id=? AND message_id<>'' ORDER BY sent_at,id LIMIT 100").bind(job.thread_id,workspaceId).all()).results.map(r=>r.message_id).filter(v=>v.startsWith('<')&&v.endsWith('>')&&!/[\r\n]/.test(v));last=references.at(-1)||'';}
  const followUp=job.campaign_id&&job.request_key.startsWith('follow-up:'+job.campaign_id+':');
  let originalThreadId=null,deliverySubject=job.subject;
  if(followUp){
   const sourceId=job.request_key.slice(('follow-up:'+job.campaign_id+':').length);
   const source=await db.prepare("SELECT o.id,o.provider_message_id,o.provider_thread_id,o.sent_at,o.subject FROM customer_outbox o JOIN customer_campaigns c ON c.id=o.campaign_id AND c.workspace_id=o.workspace_id WHERE o.id=? AND o.workspace_id=? AND o.mailbox_id=? AND o.lead_id=? AND lower(o.recipient)=lower(?) AND o.status='sent' AND o.request_key LIKE 'campaign:%' AND c.status IN('Complete','Needs review')").bind(sourceId,workspaceId,row.id,job.lead_id,job.recipient).first();
   if(!source||!source.sent_at||usage.hash!==job.sender_hash||(appPassword?!validMessageId(source.provider_message_id):!source.provider_thread_id))throw new MailError(409,'The original campaign email cannot be identified for a threaded reply.');
   const originalId='<'+source.id+'@sendar.com.de>';
   last=validMessageId(source.provider_message_id)?source.provider_message_id:originalId;
   if(!validMessageId(last))throw new MailError(409,'The original campaign email has no valid message ID.');
   references=[last];
   originalThreadId=source.provider_thread_id;
   deliverySubject=appPassword?source.subject.trim():source.subject;
   const replied=await db.prepare(`SELECT 1 AS replied FROM customer_mail_threads t
    WHERE t.workspace_id=? AND t.mailbox_id=? AND t.inbound_at>=? AND
    (t.provider_id=? OR EXISTS(SELECT 1 FROM customer_mail_messages m WHERE m.thread_id=t.id AND m.workspace_id=t.workspace_id AND m.direction='out' AND m.message_id IN (?,?))) LIMIT 1`).bind(workspaceId,row.id,source.sent_at,originalThreadId||'',last,originalId).first();
   if(replied){
    await db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Recipient already replied' WHERE id=? AND workspace_id=? AND status='queued'").bind(id,workspaceId).run();
    await settleCampaign(db,workspaceId,job.campaign_id);
    return {cancelled:true,status:'cancelled'};
   }
  }
  const claimed=await db.prepare(`
   UPDATE customer_outbox
   SET status='sending',started_at=?,attempt_count=COALESCE(attempt_count,0)+1,last_error=NULL
   WHERE id=? AND workspace_id=? AND status='queued'
    AND (retry_after<=? OR last_error='Existing sender hold')
    AND EXISTS (
     SELECT 1 FROM customer_google_mailboxes
     WHERE id=customer_outbox.mailbox_id AND workspace_id=customer_outbox.workspace_id
      AND status='connected' AND paused=0
      AND (send_retry_after IS NULL OR send_retry_after<=?)
    )
    AND (campaign_id IS NULL OR EXISTS (
     SELECT 1 FROM customer_campaigns
     WHERE id=customer_outbox.campaign_id AND workspace_id=customer_outbox.workspace_id
      AND status IN('Sending','Scheduled','Needs review')
    ))
    AND (campaign_id IS NULL OR NOT EXISTS (
     SELECT 1 FROM customer_outbox prior
     WHERE prior.workspace_id=customer_outbox.workspace_id
      AND prior.campaign_id=customer_outbox.campaign_id
      AND prior.mailbox_id=customer_outbox.mailbox_id AND prior.recipient=customer_outbox.recipient COLLATE NOCASE
      AND prior.id<>customer_outbox.id AND prior.status IN('sending','sent','uncertain')
    ))
    AND EXISTS (
     SELECT 1 FROM customer_sender_locks WHERE sender_hash=? AND owner=? AND expires_at>?
    )
  `).bind(stamp(),id,workspaceId,stamp(),stamp(),hash,owner,stamp()).run();
  if(!claimed.meta?.changes)return {busy:true};
  const headers=['From: '+row.email,'Reply-To: '+row.email,'To: '+job.recipient,...(deliverySubject?['Subject: =?UTF-8?B?'+btoa(String.fromCharCode(...new TextEncoder().encode(deliverySubject)))+'?=']:[]),'Date: '+new Date().toUTCString(),'Message-ID: <'+id+'@sendar.com.de>','MIME-Version: 1.0','Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64'];
  if(last)headers.push('In-Reply-To: '+last,'References: '+references.slice(-20).join(' '));
  // Send exactly the authored body. Do not append generated copy or links.
  const optOut=null;
  const text=job.body;
  const encoded=base64url(new TextEncoder().encode(text)).replaceAll('-','+').replaceAll('_','/');const content=encoded.padEnd(Math.ceil(encoded.length/4)*4,'=').match(/.{1,76}/g)?.join('\r\n')||'';const raw=base64url(new TextEncoder().encode(headers.join('\r\n')+'\r\n\r\n'+content));
  dispatchStarted=true;
  let providerMessageId='',providerThreadId=originalThreadId||thread?.provider_id||null;
  if(appPassword){
   const messageId='<'+id+'@sendar.com.de>';
   const result=job.thread_id||followUp
    ? await sendReply({email:row.email,password:appPassword,to:job.recipient,subject:deliverySubject,text,inReplyTo:last,references,messageId,unsubscribeUrl:optOut})
    : await sendCampaign({email:row.email,password:appPassword,to:job.recipient,subject:job.subject,text,messageId,unsubscribeUrl:optOut});
   const accepted=Array.isArray(result.accepted)?result.accepted.map(value=>String(value).toLowerCase()):[];
   if(!accepted.includes(job.recipient.toLowerCase()))throw new Error('SMTP did not confirm acceptance of this recipient.');
   providerMessageId=String(result.messageId||messageId);
  }else{
   const result=await call('messages/send',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({raw,...(providerThreadId?{threadId:providerThreadId}:{})})});if(typeof result.id!=='string'||!result.id)throw Error('Unconfirmed send');
   providerMessageId=result.id;providerThreadId=result.threadId||providerThreadId;
  }
  const now=stamp();await db.prepare("UPDATE customer_outbox SET status='sent',sent_at=?,provider_message_id=?,provider_thread_id=?,last_error=NULL WHERE id=? AND workspace_id=? AND status='sending'").bind(now,providerMessageId,providerThreadId,id,workspaceId).run();
  if(job.thread_id){await db.batch([db.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,?,?,'out',?,?,?) ON CONFLICT(thread_id,provider_id) DO NOTHING").bind(crypto.randomUUID(),workspaceId,job.thread_id,providerMessageId,row.email,job.body,now,'<'+id+'@sendar.com.de>'),db.prepare('UPDATE customer_mail_threads SET unread=0,updated_at=? WHERE id=? AND workspace_id=?').bind(now,job.thread_id,workspaceId)]);}
  if(followUp&&!job.thread_id){
   const local=originalThreadId?await db.prepare('SELECT id FROM customer_mail_threads WHERE workspace_id=? AND mailbox_id=? AND provider_id=? LIMIT 1').bind(workspaceId,row.id,originalThreadId).first():null;
   if(local){await db.batch([
    db.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,?,?,'out',?,?,?) ON CONFLICT(thread_id,provider_id) DO NOTHING").bind(crypto.randomUUID(),workspaceId,local.id,providerMessageId,row.email,job.body,now,'<'+id+'@sendar.com.de>'),
    db.prepare('UPDATE customer_outbox SET thread_id=? WHERE id=? AND workspace_id=? AND status=\'sent\'').bind(local.id,id,workspaceId)
   ]);}
  }
  if(isDirectMessage(job)){
   const threadId=await showDirectSendInInbox(db,{...job,sent_at:now,provider_message_id:providerMessageId,provider_thread_id:providerThreadId},row.email);
   return {sent:true,status:'sent',threadId};
  }
  await settleCampaign(db,workspaceId,job.campaign_id);return {sent:true,status:'sent'};
 }catch(e){
  const persisted=await db.prepare('SELECT status FROM customer_outbox WHERE id=? AND workspace_id=?').bind(id,workspaceId).first();if(persisted?.status==='sent')return {sent:true,status:'sent',refreshNeeded:true};
  if(dispatchStarted&&e.status===429){const retry=plus(3600000);await db.batch([db.prepare('UPDATE customer_google_mailboxes SET send_retry_after=? WHERE id=? AND workspace_id=?').bind(retry,row.id,workspaceId),db.prepare("UPDATE customer_outbox SET status='queued',retry_after=?,last_error='Gmail rate limit' WHERE id=? AND workspace_id=? AND status='sending'").bind(retry,id,workspaceId)]);return defer(db,job,retry,'Provider cooldown');}
  const smtpCode=Number(e.responseCode??e.status);
  const definite=appPasswordUsed&&smtpCode>=400&&smtpCode<=599||[400,401,403,404,413,422].includes(e.status);
  // Preserve useful provider diagnostics without storing response prose,
  // recipient addresses, credentials, or message content in the error record.
  const enhanced=String(e.response||'').match(/\b[245]\.\d{1,3}\.\d{1,3}\b/)?.[0];
  const stage=String(e.command||'').toUpperCase();
  const safeStage=['CONN','EHLO','HELO','STARTTLS','AUTH','AUTH PLAIN','AUTH LOGIN','MAIL FROM','RCPT TO','DATA'].includes(stage)?stage:null;
  const diagnostic=appPasswordUsed?[enhanced,safeStage].filter(Boolean).join('; '):'';
  if(dispatchStarted&&appPasswordUsed&&smtpCode>=400&&smtpCode<500&&(!enhanced||enhanced.startsWith('4.'))){
   // A negative SMTP reply explicitly rejects this attempt. It is safe to
   // keep it queued after backoff, unlike a connection loss after submission.
   const retry=plus(Math.max(10,smtpRetryMinutes(e,Number(job.attempt_count||0)+1))*60000);
   const recipientLimited=enhanced?.startsWith('4.2.')&&safeStage==='RCPT TO';
   await db.batch([
    db.prepare("UPDATE customer_outbox SET status='queued',retry_after=? WHERE id=? AND workspace_id=? AND status='sending'").bind(retry,id,workspaceId),
    ...(!recipientLimited?[db.prepare('UPDATE customer_google_mailboxes SET send_retry_after=? WHERE id=? AND workspace_id=?').bind(retry,row.id,workspaceId)]:[])
   ]);
   return defer(db,job,retry,recipientLimited?'Recipient temporarily unavailable':'Provider cooldown');
  }
  // A missing confirmation is not evidence of rejection. Never turn it into
  // a retry or a definitive failure based on an attempt counter.
  const status=dispatchStarted&&!definite?'uncertain':'failed';
  const deliveryError=status==='uncertain'
   ?'Gmail did not confirm delivery. Check Sent before any retry.'
   :'Gmail rejected the send ('+(appPasswordUsed?smtpCode:e.status)+').';
  await db.prepare("UPDATE customer_outbox SET status=?,last_error=? WHERE id=? AND workspace_id=? AND status IN('queued','sending')").bind(status,dispatchStarted?deliveryError+(diagnostic?' SMTP: '+diagnostic+'.':''):(e instanceof MailError?e.message:'Mailbox authorization failed; reconnect or retry after review.'),id,workspaceId).run();
  if(appPasswordUsed){
   const health=sendFailureHealth(e);
   const policyRejected=definite&&enhanced?.startsWith('5.7.');
   if(health?.pause||health?.code==='SMTP_LIMIT'||policyRejected){
    const hold=plus(health?.code==='SMTP_LIMIT'?Math.max(10,smtpRetryMinutes(e,Number(job.attempt_count||0)+1))*60000:86400000);
    await db.prepare('UPDATE customer_google_mailboxes SET paused=CASE WHEN ? THEN 1 ELSE paused END,send_retry_after=? WHERE id=? AND workspace_id=?').bind(Number(!!health?.pause),hold,row.id,workspaceId).run();
   }
  }
  if(e.status===403)await db.prepare('UPDATE customer_google_mailboxes SET send_retry_after=? WHERE id=? AND workspace_id=?').bind(plus(86400000),row.id,workspaceId).run();
  await settleCampaign(db,workspaceId,job.campaign_id);return {status,failed:status==='failed',reviewPending:status==='uncertain',preflightFailed:!dispatchStarted};
 }finally{await db.prepare("UPDATE customer_sender_locks SET owner=NULL,expires_at='0000' WHERE sender_hash=? AND owner=?").bind(hash,owner).run();}
}
export async function sendCustomerReply({env,db,user,body,fetcher=fetch,sendReply=sendThreadReply,sendCampaign=sendCampaignMessage}){
 if(typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||typeof body.text!=='string'||!body.text.trim()||body.text.length>20000)throw new MailError(400,'Enter a reply of up to 20,000 characters and a valid request ID.');
 const thread=await db.prepare('SELECT id,mailbox_id,email,subject FROM customer_mail_threads WHERE id=? AND workspace_id=? AND trashed=0').bind(body.id||'',user.workspace_id).first();if(!thread)throw new MailError(404,'Conversation not found.');
 const row=await db.prepare("SELECT email,auth_type FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected'").bind(thread.mailbox_id,user.workspace_id).first();if(!row)throw new MailError(409,'Reconnect the sender mailbox first.');if(row.auth_type!=='app_password'&&!scoped(env,user.email))throw new MailError(403,'Sending is limited to the review-test account while Google mailbox verification is pending.');
 const payload=await digest(thread.id+'\n'+body.text),key='reply:'+body.requestId;const prior=await db.prepare('SELECT id,status,payload_hash FROM customer_outbox WHERE workspace_id=? AND request_key=?').bind(user.workspace_id,key).first();if(prior&&prior.payload_hash!==payload)throw new MailError(409,'This reply request ID has already been used for different content.');
 const id=prior?.id||crypto.randomUUID();if(!prior){const blocked=await db.prepare("SELECT 1 AS blocked FROM customer_outbox WHERE workspace_id=? AND thread_id=? AND status IN('sending','uncertain','queued') LIMIT 1").bind(user.workspace_id,thread.id).first();if(blocked)throw new MailError(409,'A reply is already queued, sending or unconfirmed. Check its result before sending another.');await db.prepare('INSERT INTO customer_outbox(id,workspace_id,mailbox_id,sender_hash,thread_id,recipient,subject,body,request_key,payload_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id,request_key) DO NOTHING').bind(id,user.workspace_id,thread.mailbox_id,await digest(row.email.toLowerCase()),thread.id,thread.email,replySubject(thread.subject),body.text,key,payload,stamp()).run();}
 const saved=await db.prepare('SELECT id,status,payload_hash FROM customer_outbox WHERE workspace_id=? AND request_key=?').bind(user.workspace_id,key).first();if(saved.payload_hash!==payload)throw new MailError(409,'Reply content conflict.');
 const result=await dispatchCustomerDelivery({env,db,id:saved.id,workspaceId:user.workspace_id,fetcher,sendReply,sendCampaign});if(result.status==='uncertain'||result.status==='sending')throw new MailError(409,'Reply delivery is unconfirmed. Check Gmail Sent and sync; do not resend.');if(result.preflightFailed)throw new MailError(503,'Sendar could not prepare the reply. Gmail was not contacted.');if(result.failed)throw new MailError(409,'Gmail rejected the reply. Review the mailbox before trying again.');return {ok:true,...result,queued:!!result.deferred||!!result.busy};
}

export async function sendCustomerContactMessage({env,db,user,body,fetcher=fetch,sendCampaign=sendCampaignMessage,compose=false}){
 const subject=typeof body.subject==='string'?body.subject.trim():'';
 if(typeof body.requestId!=='string'||!/^[a-f0-9-]{36}$/.test(body.requestId)||typeof body.subject!=='string'||(!compose&&!subject)||subject.length>200||/[\r\n]/.test(body.subject)||typeof body.text!=='string'||!body.text.trim()||body.text.length>20000){
  throw new MailError(400,'Enter a valid subject and a message of up to 20,000 characters.');
 }
 const ws=user.workspace_id;
 const address=typeof body.to==='string'?body.to.trim().toLowerCase():'';
 if(compose&&!validEmail(address))throw new MailError(400,'Enter one valid recipient email address.');
 const lead=compose
  ? await db.prepare("SELECT id,email FROM customer_leads WHERE workspace_id=? AND email=? COLLATE NOCASE AND status<>'Archived'").bind(ws,address).first()
  : await db.prepare("SELECT id,email FROM customer_leads WHERE id=? AND workspace_id=? AND status<>'Archived'").bind(body.contactId||'',ws).first();
 if(!compose&&!lead)throw new MailError(404,'Contact not found.');
 const recipient=compose?address:lead.email;
 if(await db.prepare('SELECT 1 AS blocked FROM customer_suppressions WHERE workspace_id=? AND email=? COLLATE NOCASE').bind(ws,recipient).first())throw new MailError(409,'This contact has unsubscribed.');
 const row=await db.prepare("SELECT id,email,auth_type FROM customer_google_mailboxes WHERE id=? AND workspace_id=? AND status='connected' AND paused=0").bind(body.mailboxId||'',ws).first();
 if(!row)throw new MailError(409,'Choose an eligible connected mailbox.');
 if(row.auth_type!=='app_password'&&!scoped(env,user.email))throw new MailError(403,'Sending is limited to the review-test account while Google mailbox verification is pending.');
 const payload=await digest(JSON.stringify([compose?recipient:lead.id,row.id,subject,body.text]));
 const key=(compose?'compose:':'contact:')+body.requestId;
 const prior=await db.prepare('SELECT id,payload_hash,status,started_at,last_error FROM customer_outbox WHERE workspace_id=? AND request_key=?').bind(ws,key).first();
 if(prior&&prior.payload_hash!==payload)throw new MailError(409,'This message was already submitted with different content.');
 if(!prior){
  const blocked=await db.prepare("SELECT 1 AS blocked FROM customer_outbox WHERE workspace_id=? AND recipient=? COLLATE NOCASE AND mailbox_id=? AND campaign_id IS NULL AND thread_id IS NULL AND status IN('queued','sending','uncertain') LIMIT 1").bind(ws,recipient,row.id).first();
  if(blocked)throw new MailError(409,'A message to this contact is queued, sending or unconfirmed. Check Gmail Sent and sync before sending another.');
  await db.prepare('INSERT INTO customer_outbox(id,workspace_id,mailbox_id,sender_hash,lead_id,recipient,subject,body,request_key,payload_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(workspace_id,request_key) DO NOTHING').bind(crypto.randomUUID(),ws,row.id,await digest(row.email.toLowerCase()),lead?.id??null,recipient,subject,body.text,key,payload,stamp()).run();
 }
 const saved=await db.prepare('SELECT id,payload_hash FROM customer_outbox WHERE workspace_id=? AND request_key=?').bind(ws,key).first();
 if(prior?.status==='failed'&&!prior.started_at&&prior.last_error==='Mailbox authorization failed; reconnect or retry after review.'){
  await db.prepare("UPDATE customer_outbox SET status='queued',last_error=NULL WHERE id=? AND workspace_id=? AND status='failed' AND started_at IS NULL AND last_error=?").bind(prior.id,ws,prior.last_error).run();
 }
 if(saved.payload_hash!==payload)throw new MailError(409,'Message content conflict.');
 const result=await dispatchCustomerDelivery({env,db,id:saved.id,workspaceId:ws,fetcher,sendCampaign});
 if(['uncertain','sending'].includes(result.status))throw new MailError(409,'Delivery is unconfirmed. Check Gmail Sent and sync before sending again.');
 if(result.preflightFailed)throw new MailError(503,'Sendar could not prepare the message. Gmail was not contacted.');
 if(result.failed||result.status==='failed')throw new MailError(409,'Gmail rejected the message. Review the mailbox before trying again.');
 if(result.status==='cancelled')throw new MailError(409,'This message was cancelled.');
 const queued=!!(result.deferred||result.busy);
 if(compose&&(result.sent||queued)&&body.draftId===body.requestId){
  await db.prepare('DELETE FROM customer_drafts WHERE workspace_id=? AND id=?').bind(ws,body.draftId).run().catch(()=>{});
 }
 return {ok:true,...result,queued};
}
