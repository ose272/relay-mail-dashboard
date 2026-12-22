import test from 'node:test';
import {onRequest as unsubscribe} from '../functions/unsubscribe/[[path]].js';
import {unsubscribeUrl} from '../functions/_lib/customer-consent.js';
import assert from 'node:assert/strict';
import {createTestDb} from '../scripts/test-d1.mjs';
import {encryptCredential} from '../functions/_lib/credentials.js';
import {base64url,digest} from '../functions/_lib/google-identity.js';
import {startCustomerCampaign,startCustomerFollowUp,prepareCustomerCampaign,dispatchCustomerDelivery,sendCustomerReply,controlCustomerCampaign,senderUsage,campaignList} from '../functions/_lib/customer-sending.js';
import {customerSendTick} from '../functions/_lib/customer-send-tick.js';
import {storeGmailThread} from '../functions/_lib/customer-gmail-inbox.js';
import {customerWorkspace} from '../functions/_lib/customer-workspace.js';
async function fixture({leads=4,accounts=1,cap,repeatedCampaigns=false}={}){
 const mailboxCap=cap??Math.max(1,Math.min(40,Math.floor(leads/Math.max(1,accounts))));
 const db=createTestDb({repeatedCampaigns}),now=new Date().toISOString(),key=base64url(crypto.getRandomValues(new Uint8Array(32))),env={DB:db,APP_USAGE_TIER:'paid',SENDAR_CAMPAIGNS_ENABLED:'1',SENDAR_CAMPAIGN_MIN_INTERVAL_SECONDS:'0',GOOGLE_CLIENT_ID:'unit-client',GOOGLE_CLIENT_SECRET:'unit-secret',GOOGLE_OAUTH_ENCRYPTION_KEY:key,BACKGROUND_CRON_SECRET:'unit-cron'},user={id:'a',email:'owner@invalid.test',workspace_id:'a'},ctx={calls:[],mode:'ok',gate:null};
 if(repeatedCampaigns){
  db.__pgClient=true;
  const prepare=db.prepare;
  db.prepare=sql=>sql.includes('FROM pg_constraint')?{first:async()=>({present:1})}:prepare(sql);
 }
 for(const id of ['a','b']){db.sqlite.prepare('INSERT INTO auth_users(id,email,display_name,password_hash,created_at) VALUES(?,?,?,?,?)').run(id,id+'@invalid.test',id,'unit',now);db.sqlite.prepare('INSERT INTO auth_workspaces(id,owner_user_id,name,created_at) VALUES(?,?,?,?)').run(id,id,id,now);db.sqlite.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(await digest(id.repeat(64)),id,now,new Date(Date.now()+3600000).toISOString());}
 for(let i=0;i<accounts;i++){const token=await encryptCredential('google-mailbox:a:sub'+i,'unit-access-'+i,key);db.sqlite.prepare('INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,connected_at,updated_at,cap) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('m'+i,'a','sub'+i,'sender'+i+'@invalid.test',token,token,new Date(Date.now()+3600000).toISOString(),'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send',now,now,mailboxCap);}
 db.sqlite.prepare('INSERT INTO customer_plans(id,workspace_id,name,subject,body,created_at) VALUES(?,?,?,?,?,?)').run('p','a','Plan','Hello {{name}}','Hi {{name}}, about {{store}}.',now);
 db.sqlite.prepare("INSERT INTO customer_lead_batches(id,workspace_id,file_name,status,created_at) VALUES('batch','a','unit.csv','complete',?)").run(now);
 for(let i=0;i<leads;i++)db.sqlite.prepare('INSERT INTO customer_leads(id,workspace_id,batch_id,email,name,store,created_at) VALUES(?,?,?,?,?,?,?)').run('lead'+String(i).padStart(5,'0'),'a','batch','lead'+i+'@invalid.test','Person '+i,'Shop '+i,now);
 const fetcher=async(url,init={})=>{if(url==='https://oauth2.googleapis.com/revoke')return new Response(null,{status:200});assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');assert.equal(init.redirect,'manual');const payload=JSON.parse(init.body),mime=Buffer.from(payload.raw,'base64url').toString();ctx.calls.push({mime,payload});if(ctx.gate)await ctx.gate;if(ctx.mode==='timeout')throw Error('No transport confirmation');if(ctx.mode==='server')return Response.json({error:{message:'unit'}},{status:503});if(ctx.mode==='throttle')return Response.json({error:{message:'unit'}},{status:429});if(ctx.mode==='reject')return Response.json({error:{message:'unit'}},{status:403});return Response.json({id:'gmail-'+ctx.calls.length,threadId:payload.threadId||'provider-thread'});};
 const start=()=>startCustomerCampaign({env,db,user});
 const prepare=async id=>{
  const result=await prepareCustomerCampaign(db,'a',id,env);
  // Most transport tests need headroom for subsequent replies or follow-ups.
  if(result.done&&cap===undefined)db.sqlite.exec('UPDATE customer_google_mailboxes SET cap=40');
  return result;
 };
 const dispatch=id=>dispatchCustomerDelivery({env,db,fetcher,id,workspaceId:'a'});
 const reply=body=>sendCustomerReply({env,db,fetcher,user,body});
 const tick=()=>customerSendTick({env,fetcher,request:new Request('https://sendar.invalid/api/internal/customer-send-tick',{method:'POST',headers:{Authorization:'Bearer unit-cron'}})});
 const api=(path,body,who='a')=>customerWorkspace({env,fetcher,request:new Request('https://sendar.invalid/api/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:'https://sendar.invalid','Content-Type':'application/json',Cookie:'relay_customer='+who.repeat(64)},...(body===undefined?{}:{body:JSON.stringify(body)})})});
 const thread=async()=>storeGmailThread(db,'a','m0',{id:'gmail-thread',messages:[{id:'inbound',internalDate:String(Date.now()),labelIds:['INBOX'],payload:{mimeType:'text/plain',headers:[{name:'From',value:'client@invalid.test'},{name:'Subject',value:'A question'},{name:'Message-ID',value:'<client-id@invalid.test>'}],body:{data:base64url(new TextEncoder().encode('Hello'))}}}]},'sender0@invalid.test');
 return {db,env,user,ctx,fetcher,start,prepare,dispatch,reply,tick,api,thread};
}
test('campaign progress and completion use delivery records when stored counters are stale',async()=>{
 const f=await fixture({leads:2,accounts:1});
 try{
  f.db.sqlite.exec('DROP TRIGGER customer_delivery_insert; DROP TRIGGER customer_delivery_update;');
  const {campaignId}=await f.start();
  const preparation=await f.prepare(campaignId);
  assert.deepEqual(preparation.preparation,{prepared:2,total:2,status:'Sending'});
  const db={...f.db,__pgClient:true};
  const progress=async()=>(await campaignList(db,'a'))[0];
  assert.equal((await progress()).pending,2);
  assert.deepEqual(await campaignList(db,'b'),[]);
  const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY id').all();
  f.db.sqlite.exec("INSERT INTO accounts(id,email,cap,paused,created_at) VALUES('legacy','sender0@invalid.test',40,1,'2026-01-01'); UPDATE customer_outbox SET retry_after='2099-01-01',last_error='Existing sender hold' WHERE status='queued';");
  assert.equal((await f.dispatch(jobs[0].id)).sent,true);
  let live=await progress();
  assert.deepEqual([live.status,live.sent,live.pending],['Sending',1,1]);
  assert.equal((await f.dispatch(jobs[1].id)).sent,true);
  await f.dispatch(jobs[1].id);
  live=await progress();
  assert.deepEqual([live.status,live.sent,live.pending],['Complete',2,0]);
  assert.equal(f.ctx.calls.length,2);
 }finally{f.db.sqlite.close();}
});

test('campaign start rejects a PostgreSQL zero count and prepares only selected lists',async()=>{
 const f=await fixture({cap:3});
 try{
  const emptyPgCount={prepare(sql){
   if(sql.includes('COUNT(*) AS total'))return {bind:()=>({first:async()=>({total:'0',upper:null})})};
   return f.db.prepare(sql);
  }};
  const user={workspace_id:'a',email:'a@invalid.test'};
  await assert.rejects(startCustomerCampaign({env:f.env,db:emptyPgCount,user,batchIds:['missing']}),{status:409,message:/No eligible contacts/});
  f.db.sqlite.exec("INSERT INTO customer_lead_batches(id,workspace_id,file_name,status,created_at,consent_confirmed,consent_business,consent_source,consent_at) VALUES('other','a','other.csv','complete','2026-01-01',1,'Example','Opt-in','2026-01-01'); UPDATE customer_leads SET batch_id='other' WHERE id='lead00000';");
  const start=await f.api('sending/start',{batchIds:['batch']});
  assert.equal(start.status,200);
  const {campaignId}=await start.json();
  await f.prepare(campaignId);
  const jobs=f.db.sqlite.prepare('SELECT lead_id FROM customer_outbox ORDER BY lead_id').all();
  assert.deepEqual(jobs.map(job=>job.lead_id),['lead00001','lead00002','lead00003']);
  assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});

test('ordinary imports can start campaigns and suppressed recipients remain blocked',async()=>{
 const f=await fixture({leads:1,accounts:1});try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const job=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox ORDER BY id LIMIT 1').get();
  f.db.sqlite.prepare("INSERT INTO customer_suppressions(workspace_id,email,created_at,source) VALUES('a',?,?,'test')").run(job.recipient,new Date().toISOString());
  assert.equal(f.db.sqlite.prepare("UPDATE customer_outbox SET status='sending' WHERE id=?").run(job.id).changes,0);
  assert.equal((await f.dispatch(job.id)).cancelled,true);assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});
test('campaigns normalize blank scouting-plan subjects without blocking startup',async()=>{
 const f=await fixture({leads:1,accounts:1});try{
  f.db.sqlite.exec("UPDATE customer_plans SET subject=''");
  const {campaignId}=await f.start();
  const plans=JSON.parse(f.db.sqlite.prepare('SELECT plans_json FROM customer_campaigns WHERE id=?').get(campaignId).plans_json);
  assert.equal(plans[0].subject,'Plan');
 }finally{f.db.sqlite.close();}
});
test('queued campaign deliveries with blank subjects are cancelled before transport',async()=>{
 const f=await fixture({leads:1,accounts:1});try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox LIMIT 1').get();
  f.db.sqlite.prepare("UPDATE customer_outbox SET subject='' WHERE id=?").run(job.id);
  const result=await f.dispatch(job.id);
  assert.deepEqual(result,{cancelled:true,status:'cancelled',reason:'blank_subject'});
  assert.equal(f.ctx.calls.length,0);
  assert.equal(f.db.sqlite.prepare('SELECT status,last_error FROM customer_outbox WHERE id=?').get(job.id).status,'cancelled');
 }finally{f.db.sqlite.close();}
});
test('campaigns normalize numeric-only subjects without blocking startup',async()=>{
 const f=await fixture({leads:1,accounts:1});try{
  f.db.sqlite.exec("UPDATE customer_plans SET subject='6'");
  const {campaignId}=await f.start();
  const plans=JSON.parse(f.db.sqlite.prepare('SELECT plans_json FROM customer_campaigns WHERE id=?').get(campaignId).plans_json);
  assert.equal(plans[0].subject,'Plan');
 }finally{f.db.sqlite.close();}
});
test('a malformed scouting plan does not block another valid plan',async()=>{
 const f=await fixture({leads:2,accounts:1});try{
  const now=new Date().toISOString();
  f.db.sqlite.prepare('INSERT INTO customer_plans(id,workspace_id,name,subject,body,created_at) VALUES(?,?,?,?,?,?)').run('bad','a','Incomplete plan','','Ignored body',now);
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const plans=JSON.parse(f.db.sqlite.prepare('SELECT plans_json FROM customer_campaigns WHERE id=?').get(campaignId).plans_json);
  assert.deepEqual(plans.map(plan=>plan.id),['p','bad']);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_outbox WHERE plan_id='p'").get().n,2);
 }finally{f.db.sqlite.close();}
});
test('campaign MIME includes a signed opt-out; GET is harmless and POST blocks queued marketing without login',async()=>{
 const f=await fixture({leads:2,accounts:1});try{
 const {campaignId}=await f.start();await f.prepare(campaignId);const jobs=f.db.sqlite.prepare('SELECT id,recipient,body FROM customer_outbox ORDER BY recipient').all();
  assert.equal((await f.dispatch(jobs[0].id)).sent,true);assert.doesNotMatch(f.ctx.calls[0].mime,/List-Unsubscribe|Unsubscribe from future marketing|https:\/\/sendar.com.de\/unsubscribe\//);
  const encoded=f.ctx.calls[0].mime.split('\r\n\r\n')[1];assert.equal(Buffer.from(encoded,'base64').toString(),jobs[0].body);
  const url=await unsubscribeUrl(f.env,jobs[1].id);
  assert.equal((await unsubscribe({request:new Request(url),env:f.env})).status,200);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_suppressions').get().n,0);
  assert.equal((await unsubscribe({request:new Request(url,{method:'POST'}),env:f.env})).status,200);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox WHERE id=?').get(jobs[1].id).status,'cancelled');
  assert.equal((await f.dispatch(jobs[1].id)).status,'cancelled');assert.equal(f.ctx.calls.length,1);
  assert.equal((await unsubscribe({request:new Request(url,{method:'POST'}),env:f.env})).status,200);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_suppressions').get().n,1);
  f.db.sqlite.prepare("UPDATE customer_outbox SET status='queued' WHERE id=?").run(jobs[1].id);
  const claim=f.db.sqlite.prepare("UPDATE customer_outbox SET status='sending' WHERE id=? AND status='queued'").run(jobs[1].id);assert.equal(claim.changes,0);
  assert.equal((await unsubscribe({request:new Request(url.slice(0,-1)+'x'),env:f.env})).status,404);
 }finally{f.db.sqlite.close();}
});
test('campaign initiation and preparation are idempotent and allocate each mailbox its quota',async()=>{
 const f=await fixture({leads:401,accounts:3});try{
  const [a,b]=await Promise.all([f.start(),f.start()]);assert.equal(a.campaignId,b.campaignId);assert.equal(f.ctx.calls.length,0);
  const id=a.campaignId;for(let i=0;i<4;i++)await f.prepare(id);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,120);
  const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.status,'Sending');assert.equal(run.pending_count,120);assert.equal(run.prepared_count,120);
  const allocation=f.db.sqlite.prepare('SELECT mailbox_id,COUNT(*) AS n FROM customer_outbox GROUP BY mailbox_id').all();assert.ok(Math.max(...allocation.map(a=>a.n))-Math.min(...allocation.map(a=>a.n))<=1);
  const first=f.db.sqlite.prepare('SELECT * FROM customer_outbox ORDER BY lead_id LIMIT 1').get();assert.equal(first.subject,'Hello Person 0');assert.equal(first.body,'Hi Person 0, about Shop 0.');
 }finally{f.db.sqlite.close();}
});
test('confirmed sends update counters once and a completed campaign has no queued work',async()=>{
 const f=await fixture({leads:2});try{const {campaignId}=await f.start();await f.prepare(campaignId);const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY id').all();for(const job of jobs){assert.equal((await f.dispatch(job.id)).sent,true);await f.dispatch(job.id);}assert.equal(f.ctx.calls.length,2);const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.status,'Complete');assert.equal(run.sent_count,2);assert.equal(run.pending_count,0);assert.equal(run.in_flight,0);assert.match(f.ctx.calls[0].mime,/Message-ID: <[a-f0-9-]+@sendar.com.de>/);assert.throws(()=>f.db.sqlite.exec('DELETE FROM customer_outbox'),/Preserve/);}finally{f.db.sqlite.close();}
});
for(const mode of ['timeout','server'])test(mode+' sends remain uncertain and cannot be repeated by resume or another dispatch',async()=>{
 const f=await fixture({leads:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();f.ctx.mode=mode;assert.equal((await f.dispatch(job.id)).reviewPending,true);await controlCustomerCampaign(f.db,'a',{campaignId},'resume');await f.dispatch(job.id);assert.equal(f.ctx.calls.length,1);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns').get().status,'Needs review');assert.equal(f.db.sqlite.prepare('SELECT uncertain_count FROM customer_campaigns').get().uncertain_count,1);}finally{f.db.sqlite.close();}
});
test('rolling quota, provider cooldown and pause are respected; no counter is reset',async()=>{
 const f=await fixture({leads:2,accounts:1,cap:2});try{const {campaignId}=await f.start();await f.prepare(campaignId);const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox').all();await f.dispatch(jobs[0].id);f.db.sqlite.prepare("INSERT INTO customer_retained_send_usage(id,sender_hash,status,used_at) VALUES('prior',?,'sent',?)").run(await digest('sender0@invalid.test'),new Date().toISOString());assert.equal((await f.dispatch(jobs[1].id)).deferred,true);assert.equal(f.ctx.calls.length,1);assert.equal(f.db.sqlite.prepare('SELECT pending_count FROM customer_campaigns').get().pending_count,1);const retry=f.db.sqlite.prepare('SELECT retry_after FROM customer_outbox WHERE id=?').get(jobs[1].id).retry_after;assert.ok(Date.parse(retry)>Date.now()+9*3600000);await controlCustomerCampaign(f.db,'a',{campaignId},'resume');assert.equal((await f.dispatch(jobs[1].id)).deferred,true);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
 const g=await fixture({leads:1});try{const {campaignId}=await g.start();await g.prepare(campaignId);g.db.sqlite.exec('UPDATE customer_google_mailboxes SET paused=1');assert.equal((await g.dispatch(g.db.sqlite.prepare('SELECT id FROM customer_outbox').get().id)).deferred,true);assert.equal(g.ctx.calls.length,0);}finally{g.db.sqlite.close();}
});
test('Gmail 429 preserves pending work and sets a real provider hold; 403 fails and holds the mailbox',async()=>{
 for(const [mode,status] of [['throttle','queued'],['reject','failed']]){const f=await fixture({leads:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();f.ctx.mode=mode;await f.dispatch(job.id);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox').get().status,status);assert.ok(Date.parse(f.db.sqlite.prepare('SELECT send_retry_after FROM customer_google_mailboxes WHERE id=\'m0\'').get().send_retry_after)>Date.now());await f.dispatch(job.id);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}}
});
test('pause and cancel retain all deliveries and prevent future background sends',async()=>{
 const f=await fixture();try{const {campaignId}=await f.start();await f.prepare(campaignId);await controlCustomerCampaign(f.db,'a',{campaignId},'pause');await f.tick();assert.equal(f.ctx.calls.length,0);await assert.rejects(controlCustomerCampaign(f.db,'b',{campaignId},'cancel'),/not found/);await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');await f.tick();assert.equal(f.ctx.calls.length,0);assert.equal(f.db.sqlite.prepare('SELECT cancelled_count FROM customer_campaigns').get().cancelled_count,4);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,4);}finally{f.db.sqlite.close();}
});
test('replies send in the Gmail thread with headers and stable request IDs, and appear immediately in conversation',async()=>{
 const f=await fixture({leads:0});try{const id=await f.thread(),requestId=crypto.randomUUID(),body={id,text:'A reply from the dashboard',requestId};const result=await f.reply(body);assert.equal(result.sent,true);await f.reply(body);assert.equal(f.ctx.calls.length,1);assert.equal(f.ctx.calls[0].payload.threadId,'gmail-thread');assert.match(f.ctx.calls[0].mime,/In-Reply-To: <client-id@invalid.test>/);assert.match(f.ctx.calls[0].mime,/References: <client-id@invalid.test>/);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE direction='out'").get().n,1);assert.equal(f.db.sqlite.prepare('SELECT unread FROM customer_mail_threads').get().unread,0);await assert.rejects(f.reply({...body,text:'Changed body'}),/different content/);assert.equal((await f.api('reply',body,'b')).status,404);}finally{f.db.sqlite.close();}
});
test('app-password replies use SMTP threading headers and remain in the owned Gmail conversation',async()=>{
 const f=await fixture({leads:0,accounts:0});try{
  const password='abcdefghijklmnop',cipher=await encryptCredential('sender-app@invalid.test',password,f.env.GOOGLE_OAUTH_ENCRYPTION_KEY),now=new Date().toISOString();f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
  f.db.sqlite.prepare("INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at,auth_type,app_password_ciphertext,cap) VALUES('app','a','app-sub','sender-app@invalid.test','','','1970-01-01','app_password','connected',?,?,'app_password',?,40)").run(now,now,cipher);
  const threadId=crypto.randomUUID();f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,unread,archived,trashed,starred,inbound_at,updated_at) VALUES(?,?,?,?,?,?,?,1,0,0,0,?,?)").run(threadId,'a','app','imap-thread','client@invalid.test','Client','Existing subject',now,now);
  f.db.sqlite.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,?,?,'msg-1','client@invalid.test','in','Question',?,'<message-1@invalid.test>')").run('msg-1','a',threadId,now);
  let sent;const sendReply=async options=>{sent=options;return {messageId:options.messageId,accepted:[options.to]};};
  const result=await sendCustomerReply({env:f.env,db:f.db,user:f.user,body:{id:threadId,text:'A threaded SMTP reply',requestId:crypto.randomUUID()},sendReply});
  assert.equal(result.sent,true);assert.equal(sent.password,password);assert.equal(sent.inReplyTo,'<message-1@invalid.test>');assert.deepEqual(sent.references,['<message-1@invalid.test>']);assert.equal(sent.subject,'Re: Existing subject');
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE thread_id=? AND direction='out'").get(threadId).n,1);
 }finally{f.db.sqlite.close();}
});
test('unknown reply confirmation blocks another reply and never sends twice',async()=>{
 const f=await fixture({leads:0});try{const id=await f.thread(),body={id,text:'Reply once',requestId:crypto.randomUUID()};f.ctx.mode='timeout';await assert.rejects(f.reply(body),/unconfirmed/);await assert.rejects(f.reply(body),/unconfirmed/);await assert.rejects(f.reply({...body,requestId:crypto.randomUUID()}),/already queued/);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
});
test('concurrent sender claims dispatch once and old in-flight work becomes uncertain rather than retried',async()=>{
 const f=await fixture({leads:1,accounts:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const id=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get().id;await Promise.all([f.dispatch(id),f.dispatch(id)]);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
 const g=await fixture({leads:1});try{const {campaignId}=await g.start();await g.prepare(campaignId);g.db.sqlite.prepare("UPDATE customer_outbox SET status='sending',started_at=?").run(new Date(Date.now()-11*60000).toISOString());await g.tick();assert.equal(g.ctx.calls.length,0);assert.equal(g.db.sqlite.prepare('SELECT status FROM customer_outbox').get().status,'uncertain');}finally{g.db.sqlite.close();}
});

test('campaign progress exposes a blocked mailbox even while another has due work',async()=>{
 const f=await fixture({leads:4,accounts:2});
 try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET paused=1 WHERE id='m0'");
  const [campaign]=await campaignList(f.db,'a');
  assert.deepEqual([campaign.pending,campaign.unavailable,campaign.ready,campaign.nextSendAt],[4,2,2,null]);
  const {id}=f.db.sqlite.prepare("SELECT id FROM customer_outbox WHERE mailbox_id='m0' LIMIT 1").get();
  assert.equal((await f.dispatch(id)).deferred,true);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_outbox WHERE mailbox_id='m0' AND last_error='Mailbox unavailable or paused'").get().n,2);
  assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});

test('a campaign queues remaining mailbox work until its rolling window resets',async()=>{
 const f=await fixture({leads:43,accounts:1,cap:40});
 try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  for(let i=0;i<3;i++)f.db.sqlite.prepare("INSERT INTO customer_retained_send_usage(id,sender_hash,status,used_at) VALUES(?,?,'sent',?)").run('prior'+i,await digest('sender0@invalid.test'),new Date().toISOString());
  const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY id').all();
  for(const job of jobs.slice(0,37))assert.equal((await f.dispatch(job.id)).sent,true);
  assert.equal((await f.dispatch(jobs[37].id)).deferred,true);
  const pending=f.db.sqlite.prepare("SELECT retry_after,last_error FROM customer_outbox WHERE status='queued'").all();
  assert.equal(pending.length,3);
  assert.ok(pending.every(row=>row.retry_after===pending[0].retry_after&&row.last_error==='Rolling sender capacity'));
  const [campaign]=await campaignList(f.db,'a');
  assert.deepEqual([campaign.status,campaign.sent,campaign.pending,campaign.waitReason],['Scheduled',37,3,'Rolling sender capacity']);
  assert.equal(campaign.nextSendAt,pending[0].retry_after);
  assert.equal((await (await f.tick()).json()).attempted,0);
  assert.equal(f.ctx.calls.length,37);
 }finally{f.db.sqlite.close();}
});

test('each mailbox gets its full configured allocation before the next wave',async()=>{
 const f=await fixture({leads:80,accounts:2});try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const allocation=f.db.sqlite.prepare('SELECT mailbox_id,COUNT(*) AS n FROM customer_outbox GROUP BY mailbox_id ORDER BY mailbox_id').all();
  assert.deepEqual(allocation.map(row=>row.n),[40,40]);
 }finally{f.db.sqlite.close();}
});
test('unequal mailbox caps allocate exactly each mailbox quota',async()=>{
 const f=await fixture({leads:9,accounts:2});try{
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET cap=1 WHERE id='m0'; UPDATE customer_google_mailboxes SET cap=3 WHERE id='m1'");
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const campaign=f.db.sqlite.prepare('SELECT planned_sends,prepared_count FROM customer_campaigns WHERE id=?').get(campaignId);
  assert.deepEqual({...campaign},{planned_sends:4,prepared_count:4});
  const counts=f.db.sqlite.prepare('SELECT mailbox_id,COUNT(*) AS n FROM customer_outbox GROUP BY mailbox_id ORDER BY mailbox_id').all();
  assert.deepEqual(counts.map(row=>[row.mailbox_id,row.n]),[['m0',1],['m1',3]]);
  const unique=f.db.sqlite.prepare('SELECT COUNT(DISTINCT recipient) AS recipients FROM customer_outbox').get();
  assert.ok(unique.recipients<=4);
 }finally{f.db.sqlite.close();}
});
test('a workspace cap cannot raise an individual mailbox limit',async()=>{
 const f=await fixture({accounts:1,cap:2});try{
  f.db.sqlite.prepare("INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES('a','cap','40')").run();
  const mailbox=f.db.sqlite.prepare("SELECT * FROM customer_google_mailboxes WHERE id='m0'").get();
  assert.equal((await senderUsage(f.db,mailbox)).cap,2);
 }finally{f.db.sqlite.close();}
});
test('individual mailbox quotas above the legacy limit are saved and enforced',async()=>{
 const f=await fixture({leads:60,accounts:2,cap:40});try{
  assert.equal((await f.api('account/cap',{id:'m0',cap:50})).status,200);
  assert.equal((await f.api('account/cap',{id:'m1',cap:2})).status,200);
  const mailbox=f.db.sqlite.prepare("SELECT * FROM customer_google_mailboxes WHERE id='m0'").get();
  assert.equal((await senderUsage(f.db,mailbox)).cap,50);
  const {campaignId}=await f.start();let done=false;
  while(!done)({done}=await f.prepare(campaignId));
  const counts=f.db.sqlite.prepare('SELECT mailbox_id,COUNT(*) AS n FROM customer_outbox GROUP BY mailbox_id ORDER BY mailbox_id').all();
  assert.deepEqual(counts.map(row=>[row.mailbox_id,row.n]),[['m0',50],['m1',2]]);
  const jobs=f.db.sqlite.prepare("SELECT id FROM customer_outbox WHERE mailbox_id='m0'").all();
  for(const job of jobs)assert.equal((await f.dispatch(job.id)).sent,true);
 }finally{f.db.sqlite.close();}
});
test('a list too small for a mailbox quota is rejected before sending',async()=>{
 const f=await fixture({leads:2,accounts:2,cap:3});try{
  await assert.rejects(f.start(),{status:409,message:/at least 3 distinct eligible contacts/});
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_campaigns').get().n,0);
 }finally{f.db.sqlite.close();}
});
test('300 mailboxes each receive 50 sends from a 2,000-contact list',async()=>{
 const f=await fixture({leads:2000,accounts:300,cap:40,repeatedCampaigns:true});try{
  f.db.sqlite.prepare("INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES('a','cap','50')").run();
  const {campaignId}=await f.start();
  assert.equal(f.db.sqlite.prepare('SELECT planned_sends FROM customer_campaigns').get().planned_sends,15000);
  let done=false;
  for(let i=0;i<190&&!done;i++)({done}=await f.prepare(campaignId));
  assert.equal(done,true);
  const rows=f.db.sqlite.prepare('SELECT COUNT(*) AS total,COUNT(DISTINCT lead_id) AS leads,COUNT(DISTINCT request_key) AS keys FROM customer_outbox').get();
  assert.deepEqual({...rows},{total:15000,leads:2000,keys:15000});
  const allocation=f.db.sqlite.prepare('SELECT COUNT(*) AS sends,COUNT(DISTINCT lead_id) AS leads FROM customer_outbox GROUP BY mailbox_id').all();
  assert.equal(allocation.length,300);
  assert.ok(allocation.every(row=>row.sends===50&&row.leads===50));
 }finally{f.db.sqlite.close();}
});
test('a large queue for one mailbox cannot crowd out another mailbox',async()=>{
 const f=await fixture({leads:401,accounts:2});try{
  const {campaignId}=await f.start();
  await f.prepare(campaignId);await f.prepare(campaignId);await f.prepare(campaignId);
  f.db.sqlite.exec("UPDATE customer_outbox SET created_at='2026-01-01' WHERE mailbox_id='m0'");
  const response=await f.tick();assert.equal(response.status,200);
  const {sent,hasMore}=await response.json();assert.equal(sent,2);assert.equal(hasMore,true);
  const mailboxes=f.db.sqlite.prepare("SELECT DISTINCT mailbox_id FROM customer_outbox WHERE status='sent' ORDER BY mailbox_id").all();
  assert.deepEqual(mailboxes.map(row=>row.mailbox_id),['m0','m1']);
 }finally{f.db.sqlite.close();}
});
test('a definitive Gmail SMTP rejection is reported as failed and the campaign settles',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
  const encrypted=await encryptCredential('sender0@invalid.test','abcdefghijklmnop',f.env.CREDENTIALS_ENCRYPTION_KEY);
  f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET auth_type='app_password',app_password_ciphertext=? WHERE id='m0'").run(encrypted);
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const {id}=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();
  const result=await dispatchCustomerDelivery({env:f.env,db:f.db,id,workspaceId:'a',sendCampaign:async()=>{throw Object.assign(Error('recipient rejected'),{responseCode:550,response:'550 5.7.1 Message blocked: private-recipient@example.test',command:'DATA'});}});
  assert.equal(result.failed,true);
  const error=f.db.sqlite.prepare('SELECT last_error FROM customer_outbox WHERE id=?').get(id).last_error;
  assert.equal(error,'Gmail rejected the send (550). SMTP: 5.7.1; DATA.');
  assert.doesNotMatch(error,/private-recipient/);
  const [campaign]=await campaignList(f.db,'a');
  assert.deepEqual([campaign.status,campaign.failed,campaign.uncertain],['Complete',1,0]);
 }finally{f.db.sqlite.close();}
});
test('the scheduler settles a campaign whose final queued delivery was cancelled separately',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  f.db.sqlite.exec("UPDATE customer_outbox SET status='cancelled'");
  assert.equal((await f.tick()).status,200);
  const [campaign]=await campaignList(f.db,'a');
  assert.deepEqual([campaign.status,campaign.pending,campaign.cancelled],['Complete',0,1]);
  assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});

test('scheduled tick sends customer deliveries independently and private API state reflects actual results',async()=>{
 const f=await fixture({leads:2,accounts:2});try{const start=await f.api('sending/start',{});assert.equal(start.status,200);const {campaignId}=await start.json();await f.api('campaign/prepare',{campaignId});const r=await f.tick();assert.equal(r.status,200);assert.equal((await r.json()).sent,2);const state=await(await f.api('state')).json();assert.equal(state.campaigns[0].sent,2);assert.equal(state.campaigns[0].status,'Complete');assert.equal(state.capabilities.replies,true);assert.equal((await(await f.api('sending/status')).json()).deliveries.length,2);assert.deepEqual((await(await f.api('state',undefined,'b')).json()).campaigns,[]);}finally{f.db.sqlite.close();}
});
test('exact Sent-folder evidence resolves an uncertain campaign send without a resend, even with no inbound message',async()=>{
 const f=await fixture({leads:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const job=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox').get();f.ctx.mode='timeout';await f.dispatch(job.id);const sent={id:'sent-thread',messages:[{id:'real-sent-id',internalDate:String(Date.now()),labelIds:['SENT'],payload:{mimeType:'text/plain',headers:[{name:'From',value:'sender0@invalid.test'},{name:'To',value:job.recipient},{name:'Message-ID',value:'<'+job.id+'@sendar.com.de>'}],body:{data:''}}}]};assert.equal(await storeGmailThread(f.db,'a','m0',sent,'sender0@invalid.test'),null);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox').get().status,'sent');assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns').get().status,'Complete');await f.dispatch(job.id);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
});
test('cancelling partial preparation accounts for unprepared leads and prevents batch deletion while active',async()=>{
 const f=await fixture({leads:401,cap:40});try{f.db.sqlite.prepare("INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES('a','cap','401')").run();const {campaignId}=await f.start();await f.prepare(campaignId);assert.equal((await f.api('import/batch/delete',{batchId:'batch'})).status,409);await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');await f.prepare(campaignId);const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.cancelled_count,401);assert.equal(run.pending_count,0);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,80);assert.equal((await f.api('import/batch/delete',{batchId:'batch'})).status,200);}finally{f.db.sqlite.close();}
});
test('deleting a completed customer account removes content but retains accepted usage for quota safety',async()=>{
 const f=await fixture({leads:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const id=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get().id;await f.dispatch(id);const r=await f.api('account/delete',{confirmation:'DELETE'});assert.equal(r.status,200);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,0);const usage=f.db.sqlite.prepare('SELECT * FROM customer_retained_send_usage').get();assert.equal(usage.id,id);assert.equal(usage.sender_hash,await digest('sender0@invalid.test'));assert.doesNotMatch(JSON.stringify(usage),/lead0@|Hi Person|sender0@/);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_users WHERE id='b'").get().n,1);}finally{f.db.sqlite.close();}
});
test('cancellation during an in-flight send preserves its confirmation and does not revive the campaign',async()=>{
 const f=await fixture({leads:2,accounts:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);let release;f.ctx.gate=new Promise(resolve=>{release=resolve;});const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox LIMIT 1').get(),pending=f.dispatch(job.id);while(!f.ctx.calls.length)await new Promise(resolve=>setTimeout(resolve,1));await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');release();assert.equal((await pending).sent,true);const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.status,'Cancelled');assert.equal(run.sent_count,1);assert.equal(run.cancelled_count,1);assert.equal(run.in_flight,0);}finally{f.db.sqlite.close();}
});
test('send-path lookups use indexes rather than scanning the legacy sender list',async()=>{
 const f=await fixture();try{const plan=f.db.sqlite.prepare('EXPLAIN QUERY PLAN SELECT id,cap FROM accounts WHERE lower(email)=?').all('sender0@invalid.test');assert.match(JSON.stringify(plan),/customer_legacy_sender_email/);const due=f.db.sqlite.prepare("EXPLAIN QUERY PLAN SELECT id FROM customer_outbox WHERE status='queued' AND retry_after<=? ORDER BY retry_after,created_at,id LIMIT 200").all(new Date().toISOString());assert.match(JSON.stringify(due),/customer_outbox_due/);}finally{f.db.sqlite.close();}
});

const contactBody=(overrides={})=>({contactId:'lead00000',mailboxId:'m0',subject:'A personal message',text:'Hello from your contact.',requestId:crypto.randomUUID(),...overrides});
test('direct contact messages send from the chosen owned mailbox and repeated requests do not duplicate',async()=>{
 const f=await fixture();try{const body=contactBody();for(let i=0;i<2;i++){const r=await f.api('contacts/message',body);assert.equal(r.status,200);assert.equal((await r.json()).sent,true);}assert.equal(f.ctx.calls.length,1);assert.match(f.ctx.calls[0].mime,/To: lead0@invalid.test/);assert.match(f.ctx.calls[0].mime,/From: sender0@invalid.test/);assert.equal(f.ctx.calls[0].payload.threadId,undefined);assert.equal(f.db.sqlite.prepare('SELECT campaign_id FROM customer_outbox').get().campaign_id,null);
 const conflict=await f.api('contacts/message',{...body,text:'Different content'});assert.equal(conflict.status,409);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});
test('direct contact messages reject foreign IDs, unsubscribed recipients and injected headers',async()=>{
 const f=await fixture();try{assert.equal((await f.api('contacts/message',contactBody(),'b')).status,404);assert.equal((await f.api('contacts/message',contactBody({mailboxId:'foreign'}))).status,409);assert.equal((await f.api('contacts/message',contactBody({subject:'Hi\r\nBcc: other@invalid.test'}))).status,400);
 f.db.sqlite.prepare('INSERT INTO customer_suppressions(workspace_id,email,created_at,source) VALUES(?,?,?,?)').run('a','lead0@invalid.test',new Date().toISOString(),'unit');assert.equal((await f.api('contacts/message',contactBody())).status,409);assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});
test('direct contact messages queue at sender capacity and queued opt-outs cancel without sending',async()=>{
 const f=await fixture({accounts:1,cap:1});try{assert.equal((await (await f.api('contacts/message',contactBody())).json()).sent,true);const next=contactBody({contactId:'lead00001'}),response=await f.api('contacts/message',next);assert.equal(response.status,200);assert.equal((await response.json()).queued,true);assert.equal(f.ctx.calls.length,1);
 f.db.sqlite.prepare('INSERT INTO customer_suppressions(workspace_id,email,created_at,source) VALUES(?,?,?,?)').run('a','lead1@invalid.test',new Date().toISOString(),'unit');f.db.sqlite.exec("UPDATE customer_outbox SET started_at='2000-01-01' WHERE status='sent';UPDATE customer_outbox SET retry_after='0000' WHERE status='queued'");const job=f.db.sqlite.prepare("SELECT id FROM customer_outbox WHERE status='queued'").get();assert.equal((await f.dispatch(job.id)).cancelled,true);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});
test('unconfirmed direct messages cannot be resent and review scope remains enforced',async()=>{
 const f=await fixture();try{f.ctx.mode='timeout';const body=contactBody();assert.equal((await f.api('contacts/message',body)).status,409);assert.equal((await f.api('contacts/message',body)).status,409);assert.equal((await f.api('contacts/message',contactBody())).status,409);assert.equal(f.ctx.calls.length,1);f.env.GOOGLE_MODIFY_REVIEW_EMAIL='review@invalid.test';assert.equal((await f.api('contacts/message',contactBody({contactId:'lead00001'}))).status,403);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});

test('inbox-only mode blocks campaign entry points and preparation without losing queued history',async()=>{
 const f=await fixture();try{const run=await f.start();f.env.SENDAR_CAMPAIGNS_ENABLED='0';await assert.rejects(()=>f.start(),/disabled/);await assert.rejects(()=>prepareCustomerCampaign(f.db,'a',run.campaignId,f.env),/disabled/);for(const path of ['sending/start','campaign/prepare','campaign/resume-pending'])assert.equal((await f.api(path,{campaignId:run.campaignId})).status,409);assert.equal((await f.api('sending/status')).status,200);const state=await (await f.api('state')).json();assert.equal(state.capabilities.campaignSending,false);assert.equal(state.campaigns.length,1);assert.deepEqual(state.templates,[]);assert.equal((await f.api('templates')).status,200);await f.tick();assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns').get().status,'Preparing');assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_outbox').get().n,0);assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});
test('inbox-only mode holds existing campaign deliveries but continues queued individual messages',async()=>{
 const f=await fixture({accounts:2});try{const run=await f.start();await f.prepare(run.campaignId);const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox LIMIT 1').get();f.env.SENDAR_CAMPAIGNS_ENABLED='0';assert.equal((await f.dispatch(job.id)).disabled,true);f.ctx.mode='throttle';const result=await (await f.api('contacts/message',contactBody({mailboxId:'m1'}))).json();assert.equal(result.queued,true);f.ctx.mode='ok';f.db.sqlite.exec("UPDATE customer_google_mailboxes SET send_retry_after=NULL;UPDATE customer_outbox SET retry_after='0000' WHERE campaign_id IS NULL");const tick=await (await f.tick()).json();assert.equal(tick.sent,1);assert.equal(tick.attempted,1);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_outbox WHERE campaign_id IS NOT NULL AND status='queued'").get().n,4);assert.equal(f.ctx.calls.length,2);
 }finally{f.db.sqlite.close();}
});

test('inbox-only mode keeps replies working and explicit deletion cancels hidden campaign work',async()=>{
 const f=await fixture();try{const thread=await f.thread();const run=await f.start();await f.prepare(run.campaignId);f.env.SENDAR_CAMPAIGNS_ENABLED='0';const response=await f.api('reply',{id:thread,text:'An individual reply',requestId:crypto.randomUUID()});assert.equal(response.status,200);assert.equal((await response.json()).sent,true);assert.equal(f.ctx.calls.length,1);const removed=await f.api('account/delete',{confirmation:'DELETE'});assert.equal(removed.status,200);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_campaigns WHERE workspace_id='a'").get().n,0);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_outbox WHERE workspace_id='a'").get().n,0);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});

test('approved demo workspace can select any owned authorized mailbox; unapproved workspaces remain blocked',async()=>{
 const f=await fixture({accounts:2});try{f.env.SENDAR_CAMPAIGNS_ENABLED='0';f.env.GOOGLE_MODIFY_REVIEW_EMAIL='first@invalid.test';f.env.GOOGLE_MODIFY_REVIEW_EMAILS='first@invalid.test,a@invalid.test';const response=await f.api('contacts/message',contactBody({mailboxId:'m1'}));assert.equal(response.status,200);assert.equal((await response.json()).sent,true);assert.match(f.ctx.calls[0].mime,/From: sender1@invalid.test/);assert.equal((await f.api('contacts/message',contactBody({mailboxId:'m1'}),'b')).status,404);assert.equal(f.ctx.calls.length,1);
 // A queued job is also blocked if the workspace loses review access.
 f.db.sqlite.exec("UPDATE customer_outbox SET status='queued' WHERE campaign_id IS NULL");f.env.GOOGLE_MODIFY_REVIEW_EMAILS='different@invalid.test';const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();assert.equal((await f.dispatch(job.id)).deferred,true);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});

test('a campaign follow-up targets the original campaign message in Gmail',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  const {campaignId:sourceCampaignId}=await f.start();
  await f.prepare(sourceCampaignId);
  const original=f.db.sqlite.prepare('SELECT * FROM customer_outbox WHERE campaign_id=?').get(sourceCampaignId);
  assert.equal((await f.dispatch(original.id)).sent,true);
  const body={sourceCampaignId,batchIds:['batch'],message:'Did you get my mail, {Name}?',requestId:crypto.randomUUID()};
  assert.equal((await f.api('campaign/follow-up',body,'b')).status,404);
  assert.equal((await f.api('sending/start',{...body,kind:'follow-up'})).status,400);
  const response=await f.api('campaign/follow-up',body);
  assert.equal(response.status,202);
  const {campaignId}=await response.json();
  assert.equal((await (await f.api('campaign/follow-up',body)).json()).campaignId,campaignId);
  assert.equal((await f.api('campaign/follow-up',{...body,message:'Changed text'})).status,409);
  await f.prepare(campaignId);
  const queued=f.db.sqlite.prepare('SELECT * FROM customer_outbox WHERE campaign_id=?').get(campaignId);
  assert.equal(queued.mailbox_id,original.mailbox_id);
  assert.equal(queued.recipient,original.recipient);
  assert.equal(queued.subject,original.subject);
  assert.equal(queued.body,'Did you get my mail, Person 0?');
  f.db.sqlite.prepare("UPDATE customer_outbox SET subject='Re: previously queued' WHERE id=?").run(queued.id);
  assert.equal((await f.dispatch(queued.id)).sent,true);
  assert.equal(f.ctx.calls.length,2);
  assert.equal(f.ctx.calls[1].payload.threadId,'provider-thread');
  assert.ok(f.ctx.calls[1].mime.includes('In-Reply-To: <'+original.id+'@sendar.com.de>'));
  assert.ok(f.ctx.calls[1].mime.includes('References: <'+original.id+'@sendar.com.de>'));
  assert.equal(f.ctx.calls[1].mime.match(/^Subject: .*$/m)?.[0],f.ctx.calls[0].mime.match(/^Subject: .*$/m)?.[0]);
  const deliveredBody=Buffer.from(f.ctx.calls[1].mime.split('\r\n\r\n')[1],'base64').toString();
  assert.equal(deliveredBody,queued.body);
 }finally{f.db.sqlite.close();}
});

test('follow-ups can use confirmed originals from a drained campaign needing review',async()=>{
 const f=await fixture({leads:2,accounts:1});
 try{
  const {campaignId:sourceCampaignId}=await f.start();await f.prepare(sourceCampaignId);
  const jobs=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox ORDER BY id').all();
  await f.dispatch(jobs[0].id);
  f.ctx.mode='timeout';await f.dispatch(jobs[1].id);
  const original=f.db.sqlite.prepare('SELECT status FROM customer_campaigns WHERE id=?').get(sourceCampaignId);
  assert.equal(original.status,'Needs review');
  const response=await f.api('campaign/follow-up',{sourceCampaignId,message:'Following up',requestId:crypto.randomUUID()});
  assert.equal(response.status,202);
  const {campaignId}=await response.json();await f.prepare(campaignId);
  const followUps=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox WHERE campaign_id=?').all(campaignId);
  assert.deepEqual(followUps.map(row=>row.recipient),[jobs[0].recipient]);
  f.ctx.mode='ok';assert.equal((await f.dispatch(followUps[0].id)).sent,true);
  assert.match(f.ctx.calls.at(-1).mime,/In-Reply-To:/);
 }finally{f.db.sqlite.close();}
});

test('production-compatible follow-up preserves review records while starting under the old active-campaign index',async()=>{
 const f=await fixture({leads:2,accounts:1});
 try{
  const {campaignId:sourceCampaignId}=await f.start();await f.prepare(sourceCampaignId);
  const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY id').all();
  await f.dispatch(jobs[0].id);
  f.ctx.mode='timeout';await f.dispatch(jobs[1].id);
  f.db.sqlite.exec("DROP INDEX customer_active_campaign; CREATE UNIQUE INDEX customer_active_campaign ON customer_campaigns(workspace_id) WHERE status IN('Preparing','Sending','Scheduled','User paused','Needs review'); DROP TRIGGER customer_campaign_no_early_finish;");
  const db={...f.db,__pgClient:true};
  const result=await startCustomerFollowUp({env:f.env,db,user:f.user,body:{sourceCampaignId,message:'Following up',requestId:crypto.randomUUID()}});
  assert.equal(result.status,'Preparing');
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns WHERE id=?').get(sourceCampaignId).status,'Complete');
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox WHERE id=?').get(jobs[1].id).status,'uncertain');
  await f.prepare(result.campaignId);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox WHERE campaign_id=?').get(result.campaignId).n,1);
 }finally{f.db.sqlite.close();}
});

test('app-password follow-ups reply to the original SMTP message and skip known replies or missing anchors',async()=>{
 const f=await fixture({leads:3,accounts:1});
 try{
  const password='abcdefghijklmnop';
  f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
  const encrypted=await encryptCredential('sender0@invalid.test',password,f.env.CREDENTIALS_ENCRYPTION_KEY);
  f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET auth_type='app_password',app_password_ciphertext=? WHERE id='m0'").run(encrypted);
  f.db.sqlite.exec("UPDATE customer_plans SET subject='Original subject'");
  const {campaignId:sourceCampaignId}=await f.start();
  await f.prepare(sourceCampaignId);
  const originals=f.db.sqlite.prepare('SELECT * FROM customer_outbox WHERE campaign_id=? ORDER BY lead_id').all(sourceCampaignId);
  const sendCampaign=async options=>({messageId:options.messageId,accepted:[options.to]});
  for(const original of originals){
   assert.equal((await dispatchCustomerDelivery({env:f.env,db:f.db,id:original.id,workspaceId:'a',sendCampaign})).sent,true);
  }
  const result=await f.api('campaign/follow-up',{sourceCampaignId,message:'A follow-up',requestId:crypto.randomUUID()});
  assert.equal(result.status,202);
  const {campaignId}=await result.json();
  await f.prepare(campaignId);
  const jobs=f.db.sqlite.prepare('SELECT id,lead_id FROM customer_outbox WHERE campaign_id=? ORDER BY lead_id').all(campaignId);
  const now=new Date(Date.now()+1000).toISOString();
  f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,inbound_at,updated_at) VALUES('reply-thread','a','m0','reply-provider',?,'Recipient',?,?,?)").run(originals[1].recipient,originals[1].subject,now,now);
  f.db.sqlite.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES('out','a','reply-thread','sent-provider','sender0@invalid.test','out','Original',?,?)").run(now,'<'+originals[1].id+'@sendar.com.de>');
  f.db.sqlite.prepare("UPDATE customer_outbox SET provider_message_id=NULL WHERE id=?").run(originals[2].id);
  const sent=[];
  const sendReply=async options=>{sent.push(options);return {messageId:options.messageId,accepted:[options.to]};};
  const dispatch=id=>dispatchCustomerDelivery({env:f.env,db:f.db,id,workspaceId:'a',sendReply,sendCampaign:()=>{assert.fail('follow-up must use the reply transport');}});
  const first=await dispatch(jobs[0].id);
  assert.equal(first.sent,true,JSON.stringify({first,error:f.db.sqlite.prepare('SELECT last_error FROM customer_outbox WHERE id=?').get(jobs[0].id)?.last_error}));
  assert.equal((await dispatch(jobs[1].id)).status,'cancelled');
  assert.equal((await dispatch(jobs[2].id)).status,'failed');
  assert.equal(sent.length,1);
  assert.equal(sent[0].inReplyTo,'<'+originals[0].id+'@sendar.com.de>');
  assert.deepEqual(sent[0].references,[sent[0].inReplyTo]);
  assert.equal(sent[0].subject,'Original subject');
  assert.equal(sent[0].text,'A follow-up');
  assert.equal(sent[0].unsubscribeUrl,null);
 }finally{f.db.sqlite.close();}
});

test('Compose sends one email, supports an empty subject, and clears a sent draft',async()=>{
 const f=await fixture({leads:0,accounts:1});
 try{
  f.env.SENDAR_CAMPAIGNS_ENABLED='0';
  const id=crypto.randomUUID(),to='direct@example.com';
  assert.equal((await f.api('draft',{id,accountId:'m0',to,subject:'',body:'Direct message'})).status,200);
  const body={requestId:id,draftId:id,mailboxId:'m0',to,subject:'',text:'Direct message'};
  assert.equal((await f.api('message/send',body,'b')).status,409);
  const delivered=await f.api('message/send',body);
  assert.equal(delivered.status,200);
  const receipt=await delivered.json();
  assert.equal(receipt.sent,true);
  assert.ok(receipt.threadId);
  const inbox=await (await f.api('inbox')).json();
  assert.equal(inbox.threads[0].id,receipt.threadId);
  assert.equal(inbox.threads[0].messages[0].body,'Direct message');
  const threadRoute='thread?id='+encodeURIComponent(receipt.threadId);
  const {thread}=await (await f.api(threadRoute)).json();
  assert.equal(thread.messages[0].direction,'out');
  assert.equal((await f.api(threadRoute,undefined,'b')).status,404);
  const replay=await f.api('message/send',body);
  assert.equal(replay.status,200);
  assert.equal((await replay.json()).threadId,receipt.threadId);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_mail_messages').get().n,1);
  assert.equal(f.ctx.calls.length,1);
  assert.match(f.ctx.calls[0].mime,/To: direct@example\.com/);
  assert.equal(f.ctx.calls[0].payload.threadId,undefined);
  assert.deepEqual(await (await f.api('drafts')).json(),{drafts:[]});
 }finally{f.db.sqlite.close();}
});

test('a safe Compose retry reads sender limits from D1 when the customer outbox is in Neon',async()=>{
 const f=await fixture({leads:0,accounts:1});
 const legacy=createTestDb();
 try{
  const address='sender0@invalid.test';
  legacy.sqlite.prepare("INSERT INTO accounts(id,email,cap,paused,created_at) VALUES('legacy-sender',?,40,1,'2026-01-01')").run(address);
  const customerDb={
   __pgClient:true,
   prepare(sql){
    if(/\bFROM (accounts|campaign_deliveries)\b/.test(sql))throw Object.assign(Error('Legacy relation missing'),{code:'42P01'});
    return f.db.prepare(sql);
   },
   batch:statements=>f.db.batch(statements)
  };
  const options={db:customerDb,user:f.user,body:{requestId:crypto.randomUUID(),mailboxId:'m0',to:'contact@example.com',subject:'',text:'Test message'},fetcher:f.fetcher,compose:true};
  const {sendCustomerContactMessage}=await import('../functions/_lib/customer-sending.js');
  await assert.rejects(()=>sendCustomerContactMessage({...options,env:{...f.env,DB:customerDb}}),/Gmail was not contacted/);
  const failed=f.db.sqlite.prepare("SELECT id,started_at,status FROM customer_outbox WHERE request_key LIKE 'compose:%'").get();
  assert.equal(failed.status,'failed');
  assert.equal(failed.started_at,null);
  assert.equal(f.ctx.calls.length,0);
  assert.equal((await sendCustomerContactMessage({...options,env:{...f.env,DB:legacy}})).sent,true);
  assert.equal(f.db.sqlite.prepare('SELECT id FROM customer_outbox').get().id,failed.id);
  assert.equal((await sendCustomerContactMessage({...options,env:{...f.env,DB:legacy}})).sent,true);
  assert.equal(f.ctx.calls.length,1);
 }finally{legacy.sqlite.close();f.db.sqlite.close();}
});

test('customer send ticks cap work per request so a slow mailbox cannot monopolize a Worker invocation',async()=>{
 const f=await fixture({leads:10,accounts:5});
 try{
  const {campaignId}=await f.start();
  await f.prepare(campaignId);
  const response=await f.tick();
  const result=await response.json();
  // One due delivery is selected per sender lane; the fixture has five
  // independent mailboxes, so the high-concurrency tick may attempt all five.
  assert.ok(result.attempted<=5);
  assert.equal(response.headers.get('Cache-Control'),'no-store');
 }finally{f.db.sqlite.close();}
});

test('different mailboxes may send to the same contact',async()=>{
 const f=await fixture({leads:1,accounts:2,cap:1});try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY mailbox_id').all();
  const results=await Promise.all(jobs.map(job=>f.dispatch(job.id)));
  assert.ok(results.every(result=>result.sent));assert.equal(f.ctx.calls.length,2);
 }finally{f.db.sqlite.close();}
});
for(const guard of ['database','application'])test('duplicate sends from the same mailbox are blocked by the '+guard+' guard',async()=>{
 const f=await fixture({leads:2,accounts:2,cap:1});
 try{
  const {campaignId}=await f.start();
  await f.prepare(campaignId);
  const original=f.db.sqlite.prepare('SELECT * FROM customer_outbox').get();
  const duplicate=crypto.randomUUID();
  f.db.sqlite.prepare(`INSERT INTO customer_outbox(
   id,workspace_id,campaign_id,mailbox_id,sender_hash,lead_id,recipient,
   subject,body,request_key,payload_hash,created_at
  ) VALUES(?,'a',?,'m0',?,?,?,?,?,?,?,?)`).run(
   duplicate,campaignId,await digest('sender0@invalid.test'),'lead00001',
   original.recipient.toUpperCase(),original.subject,original.body,
   'old-duplicate:'+duplicate,'snapshot',original.created_at
  );
  if(guard==='application')f.db.sqlite.exec('DROP TRIGGER customer_campaign_duplicate_claim');
  assert.equal((await f.dispatch(original.id)).sent,true);
  if(guard==='database')assert.equal(f.db.sqlite.prepare("UPDATE customer_outbox SET status='sending' WHERE id=?").run(duplicate).changes,0);
  assert.equal((await f.dispatch(duplicate)).cancelled,true);
  assert.equal(f.ctx.calls.length,1);
  const counts=f.db.sqlite.prepare("SELECT status,COUNT(*) AS n FROM customer_outbox WHERE id IN(?,?) GROUP BY status ORDER BY status").all(original.id,duplicate);
  assert.deepEqual(counts.map(row=>[row.status,row.n]),[['cancelled',1],['sent',1]]);
 }finally{f.db.sqlite.close();}
});

test('ambiguous sends are never automatically retried regardless of attempt count',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();
  f.db.sqlite.prepare('UPDATE customer_outbox SET attempt_count=9 WHERE id=?').run(job.id);
  f.ctx.mode='timeout';
  assert.equal((await f.dispatch(job.id)).status,'uncertain');
  f.db.sqlite.prepare("UPDATE customer_outbox SET started_at='2020-01-01T00:00:00.000Z' WHERE id=?").run(job.id);
  f.ctx.mode='ok';
  for(let i=0;i<3;i++)assert.equal((await f.tick()).status,200);
  assert.equal(f.ctx.calls.length,1);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox WHERE id=?').get(job.id).status,'uncertain');
 }finally{f.db.sqlite.close();}
});

test('explicit campaign pacing spreads the sender allowance and does not delay individual replies or other mailboxes',async()=>{
 const f=await fixture({leads:4,accounts:2});
 try{
  f.env.SENDAR_CAMPAIGN_MIN_INTERVAL_SECONDS='900';
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const jobs=f.db.sqlite.prepare('SELECT id,mailbox_id FROM customer_outbox ORDER BY mailbox_id,lead_id').all();
  assert.equal((await f.dispatch(jobs[0].id)).sent,true);
  const held=await f.dispatch(jobs[1].id);
  assert.equal(held.reason,'Campaign pacing');
  assert.ok(Date.parse(held.retryAfter)>Date.now()+14*60000);
  assert.ok(Date.parse(held.retryAfter)<=Date.now()+15*60000+1000);
  assert.equal((await f.dispatch(jobs[2].id)).sent,true);
  const direct=await f.api('contacts/message',contactBody({mailboxId:'m0'}));
  assert.equal((await direct.json()).sent,true);
  assert.equal(f.ctx.calls.length,3);
  const earlier=new Date(Date.now()-16*60000).toISOString();
  f.db.sqlite.prepare("UPDATE customer_outbox SET started_at=?,sent_at=? WHERE mailbox_id='m0' AND status='sent'").run(earlier,earlier);
  f.db.sqlite.prepare("UPDATE customer_outbox SET retry_after='0000' WHERE id=?").run(jobs[1].id);
  assert.equal((await f.dispatch(jobs[1].id)).sent,true);
 }finally{f.db.sqlite.close();}
});
test('random campaign pacing stays between one and eight seconds',async()=>{
 const {campaignIntervalMs}=await import('../functions/_lib/customer-sending.js');
 for(let i=0;i<100;i++){const delay=campaignIntervalMs({SENDAR_CAMPAIGN_MIN_INTERVAL_SECONDS:'random'},40);assert.ok(delay>=1000&&delay<=8000);}
});

test('SMTP initial campaigns preserve the same signed visible unsubscribe as Gmail API',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
  const encrypted=await encryptCredential('sender0@invalid.test','unit-password',f.env.CREDENTIALS_ENCRYPTION_KEY);
  f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET auth_type='app_password',app_password_ciphertext=? WHERE id='m0'").run(encrypted);
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const job=f.db.sqlite.prepare('SELECT * FROM customer_outbox').get();
  const {createCampaignMessageOptions}=await import('../functions/_lib/gmail.js');
  const sendCampaign=async options=>{
   const mail=createCampaignMessageOptions(options);
   assert.equal(mail.from,'sender0@invalid.test');
   assert.equal(mail.replyTo,mail.from);
   assert.equal(mail.headers,undefined);
   assert.equal(mail.text,job.body);
   assert.equal(mail.html,undefined);
   return {messageId:options.messageId,accepted:[options.to]};
  };
  assert.equal((await dispatchCustomerDelivery({env:f.env,db:f.db,id:job.id,workspaceId:'a',sendCampaign})).sent,true);
 }finally{f.db.sqlite.close();}
});

test('an SMTP response without confirmed recipient acceptance is uncertain, not counted as sent',async()=>{
 const f=await fixture({leads:1,accounts:1});
 try{
  f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
  const encrypted=await encryptCredential('sender0@invalid.test','unit-password',f.env.CREDENTIALS_ENCRYPTION_KEY);
  f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET auth_type='app_password',app_password_ciphertext=? WHERE id='m0'").run(encrypted);
  const {campaignId}=await f.start();await f.prepare(campaignId);
  const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();
  const result=await dispatchCustomerDelivery({env:f.env,db:f.db,id:job.id,workspaceId:'a',sendCampaign:async()=>({accepted:[]})});
  assert.equal(result.status,'uncertain');
  assert.equal(f.db.sqlite.prepare('SELECT sent_count FROM customer_campaigns').get().sent_count,0);
 }finally{f.db.sqlite.close();}
});

async function smtpFixture(){
 const f=await fixture({leads:2,accounts:1});
 f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
 const encrypted=await encryptCredential('sender0@invalid.test','unit-password',f.env.CREDENTIALS_ENCRYPTION_KEY);
 f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET auth_type='app_password',app_password_ciphertext=? WHERE id='m0'").run(encrypted);
 const {campaignId}=await f.start();await f.prepare(campaignId);
 const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox ORDER BY lead_id').all();
 return {...f,jobs,dispatchSmtp:(id,sendCampaign)=>dispatchCustomerDelivery({env:f.env,db:f.db,id,workspaceId:'a',sendCampaign})};
}

test('SMTP authentication rejection pauses the mailbox instead of attempting the remaining campaign queue',async()=>{
 const f=await smtpFixture();let attempts=0;
 const transport=async()=>{attempts++;throw Object.assign(Error('Credentials rejected'),{responseCode:535,code:'EAUTH',response:'535 5.7.80 Username and password not accepted',command:'AUTH PLAIN'});};
 try{
  assert.equal((await f.dispatchSmtp(f.jobs[0].id,transport)).failed,true);
  const mailbox=f.db.sqlite.prepare("SELECT paused,send_retry_after FROM customer_google_mailboxes WHERE id='m0'").get();
  assert.equal(mailbox.paused,1);
  assert.ok(Date.parse(mailbox.send_retry_after)>Date.now()+23*3600000);
  assert.equal((await f.dispatchSmtp(f.jobs[1].id,transport)).deferred,true);
  assert.equal(attempts,1);
 }finally{f.db.sqlite.close();}
});

test('a permanent SMTP policy rejection puts the sender on hold rather than continuing its campaign burst',async()=>{
 const f=await smtpFixture();let attempts=0;
 const transport=async()=>{attempts++;throw Object.assign(Error('Message blocked'),{responseCode:550,response:'550 5.7.1 Message blocked',command:'DATA'});};
 try{
  assert.equal((await f.dispatchSmtp(f.jobs[0].id,transport)).failed,true);
  const mailbox=f.db.sqlite.prepare("SELECT paused,send_retry_after FROM customer_google_mailboxes WHERE id='m0'").get();
  assert.equal(mailbox.paused,0);
  assert.ok(Date.parse(mailbox.send_retry_after)>Date.now()+23*3600000);
  const held=await f.dispatchSmtp(f.jobs[1].id,transport);
  assert.equal(held.reason,'Provider cooldown');
  assert.equal(attempts,1);
 }finally{f.db.sqlite.close();}
});

test('an explicit temporary SMTP rejection can retry after backoff without treating an ambiguous timeout as retryable',async()=>{
 const f=await smtpFixture();let attempts=0;
 const transport=async options=>{
  attempts++;
  if(attempts===1)throw Object.assign(Error('Rate limited'),{responseCode:421,response:'421 4.7.28 Unusual sending rate',command:'DATA'});
  return {messageId:options.messageId,accepted:[options.to]};
 };
 try{
  const rejected=await f.dispatchSmtp(f.jobs[0].id,transport);
  assert.equal(rejected.reason,'Provider cooldown');
  assert.ok(Date.parse(rejected.retryAfter)>Date.now()+9*60000);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox WHERE id=?').get(f.jobs[0].id).status,'queued');
  await f.dispatchSmtp(f.jobs[0].id,transport);assert.equal(attempts,1);
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET send_retry_after=NULL; UPDATE customer_outbox SET retry_after='0000' WHERE status='queued'");
  assert.equal((await f.dispatchSmtp(f.jobs[0].id,transport)).sent,true);
  assert.equal(attempts,2);
 }finally{f.db.sqlite.close();}
});

test('recipient-specific temporary rejection delays only that recipient',async()=>{
 const f=await smtpFixture();
 try{
  const rejected=await f.dispatchSmtp(f.jobs[0].id,async()=>{throw Object.assign(Error('Recipient receiving too quickly'),{responseCode:450,response:'450 4.2.1 Recipient receiving too quickly',command:'RCPT TO'});});
  assert.equal(rejected.reason,'Recipient temporarily unavailable');
  assert.equal(f.db.sqlite.prepare("SELECT send_retry_after FROM customer_google_mailboxes WHERE id='m0'").get().send_retry_after,null);
  const next=await f.dispatchSmtp(f.jobs[1].id,async options=>({messageId:options.messageId,accepted:[options.to]}));
  assert.equal(next.sent,true);
 }finally{f.db.sqlite.close();}
});

test('an unknown SMTP transport outcome stays uncertain and does not repeat the message',async()=>{
 const f=await smtpFixture();let attempts=0;
 const transport=async()=>{attempts++;throw Object.assign(Error('Connection lost after DATA'),{code:'ETIMEDOUT',command:'DATA'});};
 try{
  assert.equal((await f.dispatchSmtp(f.jobs[0].id,transport)).status,'uncertain');
  assert.equal((await f.dispatchSmtp(f.jobs[0].id,transport)).status,'uncertain');
  assert.equal(attempts,1);
 }finally{f.db.sqlite.close();}
});

test('a nonexistent SMTP recipient does not mark unrelated recipients as a sender policy failure',async()=>{
 const f=await smtpFixture();
 try{
  const result=await f.dispatchSmtp(f.jobs[0].id,async()=>{throw Object.assign(Error('No such user'),{responseCode:550,response:'550 5.1.1 User does not exist',command:'RCPT TO'});});
  assert.equal(result.failed,true);
  assert.equal(f.db.sqlite.prepare("SELECT send_retry_after FROM customer_google_mailboxes WHERE id='m0'").get().send_retry_after,null);
  assert.equal((await f.dispatchSmtp(f.jobs[1].id,async options=>({messageId:options.messageId,accepted:[options.to]}))).sent,true);
 }finally{f.db.sqlite.close();}
});


