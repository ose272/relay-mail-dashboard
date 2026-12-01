import test from 'node:test';
import {onRequest as unsubscribe} from '../functions/unsubscribe/[[path]].js';
import {unsubscribeUrl} from '../functions/_lib/customer-consent.js';
import assert from 'node:assert/strict';
import {createTestDb} from '../scripts/test-d1.mjs';
import {encryptCredential} from '../functions/_lib/credentials.js';
import {base64url,digest} from '../functions/_lib/google-identity.js';
import {startCustomerCampaign,prepareCustomerCampaign,dispatchCustomerDelivery,sendCustomerReply,controlCustomerCampaign,senderUsage} from '../functions/_lib/customer-sending.js';
import {customerSendTick} from '../functions/_lib/customer-send-tick.js';
import {storeGmailThread} from '../functions/_lib/customer-gmail-inbox.js';
import {customerWorkspace} from '../functions/_lib/customer-workspace.js';
async function fixture({leads=4,accounts=2,cap=40}={}){
 const db=createTestDb(),now=new Date().toISOString(),key=base64url(crypto.getRandomValues(new Uint8Array(32))),env={DB:db,APP_USAGE_TIER:'paid',SENDAR_CAMPAIGNS_ENABLED:'1',GOOGLE_CLIENT_ID:'unit-client',GOOGLE_CLIENT_SECRET:'unit-secret',GOOGLE_OAUTH_ENCRYPTION_KEY:key,BACKGROUND_CRON_SECRET:'unit-cron'},user={id:'a',email:'owner@invalid.test',workspace_id:'a'},ctx={calls:[],mode:'ok',gate:null};
 for(const id of ['a','b']){db.sqlite.prepare('INSERT INTO auth_users(id,email,display_name,password_hash,created_at) VALUES(?,?,?,?,?)').run(id,id+'@invalid.test',id,'unit',now);db.sqlite.prepare('INSERT INTO auth_workspaces(id,owner_user_id,name,created_at) VALUES(?,?,?,?)').run(id,id,id,now);db.sqlite.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(await digest(id.repeat(64)),id,now,new Date(Date.now()+3600000).toISOString());}
 for(let i=0;i<accounts;i++){const token=await encryptCredential('google-mailbox:a:sub'+i,'unit-access-'+i,key);db.sqlite.prepare('INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,connected_at,updated_at,cap) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('m'+i,'a','sub'+i,'sender'+i+'@invalid.test',token,token,new Date(Date.now()+3600000).toISOString(),'https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send',now,now,cap);}
 db.sqlite.prepare('INSERT INTO customer_plans(id,workspace_id,name,subject,body,created_at) VALUES(?,?,?,?,?,?)').run('p','a','Plan','Hello {{name}}','Hi {{name}}, about {{store}}.',now);
 db.sqlite.prepare("INSERT INTO customer_lead_batches(id,workspace_id,file_name,status,created_at,consent_confirmed,consent_business,consent_source,consent_at) VALUES('batch','a','unit.csv','complete',?,1,'Test business','Synthetic opt-in','2026-01-01')").run(now);
 for(let i=0;i<leads;i++)db.sqlite.prepare('INSERT INTO customer_leads(id,workspace_id,batch_id,email,name,store,created_at) VALUES(?,?,?,?,?,?,?)').run('lead'+String(i).padStart(5,'0'),'a','batch','lead'+i+'@invalid.test','Person '+i,'Shop '+i,now);
 const fetcher=async(url,init={})=>{if(url==='https://oauth2.googleapis.com/revoke')return new Response(null,{status:200});assert.equal(url,'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');assert.equal(init.redirect,'manual');const payload=JSON.parse(init.body),mime=Buffer.from(payload.raw,'base64url').toString();ctx.calls.push({mime,payload});if(ctx.gate)await ctx.gate;if(ctx.mode==='timeout')throw Error('No transport confirmation');if(ctx.mode==='server')return Response.json({error:{message:'unit'}},{status:503});if(ctx.mode==='throttle')return Response.json({error:{message:'unit'}},{status:429});if(ctx.mode==='reject')return Response.json({error:{message:'unit'}},{status:403});return Response.json({id:'gmail-'+ctx.calls.length,threadId:payload.threadId||'provider-thread'});};
 const start=()=>startCustomerCampaign({env,db,user});
 const prepare=id=>prepareCustomerCampaign(db,'a',id,env);
 const dispatch=id=>dispatchCustomerDelivery({env,db,fetcher,id,workspaceId:'a'});
 const reply=body=>sendCustomerReply({env,db,fetcher,user,body});
 const tick=()=>customerSendTick({env,fetcher,request:new Request('https://sendar.invalid/api/internal/customer-send-tick',{method:'POST',headers:{Authorization:'Bearer unit-cron'}})});
 const api=(path,body,who='a')=>customerWorkspace({env,fetcher,request:new Request('https://sendar.invalid/api/'+path,{method:body===undefined?'GET':'POST',headers:{Origin:'https://sendar.invalid','Content-Type':'application/json',Cookie:'relay_customer='+who.repeat(64)},...(body===undefined?{}:{body:JSON.stringify(body)})})});
 const thread=async()=>storeGmailThread(db,'a','m0',{id:'gmail-thread',messages:[{id:'inbound',internalDate:String(Date.now()),labelIds:['INBOX'],payload:{mimeType:'text/plain',headers:[{name:'From',value:'client@invalid.test'},{name:'Subject',value:'A question'},{name:'Message-ID',value:'<client-id@invalid.test>'}],body:{data:base64url(new TextEncoder().encode('Hello'))}}}]},'sender0@invalid.test');
 return {db,env,user,ctx,fetcher,start,prepare,dispatch,reply,tick,api,thread};
}
test('unverified imports cannot start a campaign and missing consent cancels an already prepared send',async()=>{
 const f=await fixture({leads:1,accounts:1});try{
  f.db.sqlite.exec('UPDATE customer_lead_batches SET consent_confirmed=0');await assert.rejects(()=>f.start(),/consent/);assert.equal(f.ctx.calls.length,0);
  f.db.sqlite.exec('UPDATE customer_lead_batches SET consent_confirmed=1');const {campaignId}=await f.start();await f.prepare(campaignId);
  f.db.sqlite.exec('UPDATE customer_lead_batches SET consent_confirmed=0');const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();assert.equal((await f.dispatch(job.id)).cancelled,true);assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});
test('campaign MIME includes a signed opt-out; GET is harmless and POST blocks queued marketing without login',async()=>{
 const f=await fixture({leads:2,accounts:1});try{
  const {campaignId}=await f.start();await f.prepare(campaignId);const jobs=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox ORDER BY recipient').all();
  assert.equal((await f.dispatch(jobs[0].id)).sent,true);assert.match(f.ctx.calls[0].mime,/List-Unsubscribe: <https:\/\/sendar.com.de\/unsubscribe\//);
  const encoded=f.ctx.calls[0].mime.split('\r\n\r\n')[1];assert.match(Buffer.from(encoded,'base64').toString(),/Unsubscribe from future marketing: https:\/\/sendar.com.de\/unsubscribe\//);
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
test('campaign initiation/preparation is idempotent, snapshots one send per lead and fairly rotates senders',async()=>{
 const f=await fixture({leads:401,accounts:3});try{
  const [a,b]=await Promise.all([f.start(),f.start()]);assert.equal(a.campaignId,b.campaignId);assert.equal(f.ctx.calls.length,0);
  const id=a.campaignId;for(let i=0;i<4;i++)await f.prepare(id);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,401);
  const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.status,'Sending');assert.equal(run.pending_count,401);assert.equal(run.prepared_count,401);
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
 const f=await fixture({leads:2,accounts:1,cap:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const jobs=f.db.sqlite.prepare('SELECT id FROM customer_outbox').all();await f.dispatch(jobs[0].id);assert.equal((await f.dispatch(jobs[1].id)).deferred,true);assert.equal(f.ctx.calls.length,1);assert.equal(f.db.sqlite.prepare('SELECT pending_count FROM customer_campaigns').get().pending_count,1);const retry=f.db.sqlite.prepare('SELECT retry_after FROM customer_outbox WHERE id=?').get(jobs[1].id).retry_after;assert.ok(Date.parse(retry)>Date.now()+9*3600000);await controlCustomerCampaign(f.db,'a',{campaignId},'resume');assert.equal((await f.dispatch(jobs[1].id)).deferred,true);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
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
test('unknown reply confirmation blocks another reply and never sends twice',async()=>{
 const f=await fixture({leads:0});try{const id=await f.thread(),body={id,text:'Reply once',requestId:crypto.randomUUID()};f.ctx.mode='timeout';await assert.rejects(f.reply(body),/unconfirmed/);await assert.rejects(f.reply(body),/unconfirmed/);await assert.rejects(f.reply({...body,requestId:crypto.randomUUID()}),/already queued/);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
});
test('concurrent sender claims dispatch once and old in-flight work becomes uncertain rather than retried',async()=>{
 const f=await fixture({leads:1,accounts:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const id=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get().id;await Promise.all([f.dispatch(id),f.dispatch(id)]);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
 const g=await fixture({leads:1});try{const {campaignId}=await g.start();await g.prepare(campaignId);g.db.sqlite.prepare("UPDATE customer_outbox SET status='sending',started_at=?").run(new Date(Date.now()-11*60000).toISOString());await g.tick();assert.equal(g.ctx.calls.length,0);assert.equal(g.db.sqlite.prepare('SELECT status FROM customer_outbox').get().status,'uncertain');}finally{g.db.sqlite.close();}
});
test('scheduled tick sends customer deliveries independently and private API state reflects actual results',async()=>{
 const f=await fixture({leads:2,accounts:2});try{const start=await f.api('sending/start',{});assert.equal(start.status,200);const {campaignId}=await start.json();await f.api('campaign/prepare',{campaignId});const r=await f.tick();assert.equal(r.status,200);assert.equal((await r.json()).sent,2);const state=await(await f.api('state')).json();assert.equal(state.campaigns[0].sent,2);assert.equal(state.campaigns[0].status,'Complete');assert.equal(state.capabilities.replies,true);assert.equal((await(await f.api('sending/status')).json()).deliveries.length,2);assert.deepEqual((await(await f.api('state',undefined,'b')).json()).campaigns,[]);}finally{f.db.sqlite.close();}
});
test('exact Sent-folder evidence resolves an uncertain campaign send without a resend, even with no inbound message',async()=>{
 const f=await fixture({leads:1});try{const {campaignId}=await f.start();await f.prepare(campaignId);const job=f.db.sqlite.prepare('SELECT id,recipient FROM customer_outbox').get();f.ctx.mode='timeout';await f.dispatch(job.id);const sent={id:'sent-thread',messages:[{id:'real-sent-id',internalDate:String(Date.now()),labelIds:['SENT'],payload:{mimeType:'text/plain',headers:[{name:'From',value:'sender0@invalid.test'},{name:'To',value:job.recipient},{name:'Message-ID',value:'<'+job.id+'@sendar.com.de>'}],body:{data:''}}}]};assert.equal(await storeGmailThread(f.db,'a','m0',sent,'sender0@invalid.test'),null);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_outbox').get().status,'sent');assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns').get().status,'Complete');await f.dispatch(job.id);assert.equal(f.ctx.calls.length,1);}finally{f.db.sqlite.close();}
});
test('cancelling partial preparation accounts for unprepared leads and prevents batch deletion while active',async()=>{
 const f=await fixture({leads:401});try{const {campaignId}=await f.start();await f.prepare(campaignId);assert.equal((await f.api('import/batch/delete',{batchId:'batch'})).status,409);await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');await controlCustomerCampaign(f.db,'a',{campaignId},'cancel');await f.prepare(campaignId);const run=f.db.sqlite.prepare('SELECT * FROM customer_campaigns').get();assert.equal(run.cancelled_count,401);assert.equal(run.pending_count,0);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_outbox').get().n,200);assert.equal((await f.api('import/batch/delete',{batchId:'batch'})).status,200);}finally{f.db.sqlite.close();}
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
 const f=await fixture();try{const run=await f.start();delete f.env.SENDAR_CAMPAIGNS_ENABLED;await assert.rejects(()=>f.start(),/disabled/);await assert.rejects(()=>prepareCustomerCampaign(f.db,'a',run.campaignId,f.env),/disabled/);for(const path of ['sending/start','campaign/prepare','campaign/resume-pending','template'])assert.equal((await f.api(path,{campaignId:run.campaignId})).status,409);assert.equal((await f.api('sending/status')).status,409);const state=await (await f.api('state')).json();assert.equal(state.capabilities.campaignSending,false);assert.deepEqual(state.campaigns,[]);assert.deepEqual(state.templates,[]);await f.tick();assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_campaigns').get().status,'Preparing');assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_outbox').get().n,0);assert.equal(f.ctx.calls.length,0);
 }finally{f.db.sqlite.close();}
});
test('inbox-only mode holds existing campaign deliveries but continues queued individual messages',async()=>{
 const f=await fixture();try{const run=await f.start();await f.prepare(run.campaignId);const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox LIMIT 1').get();delete f.env.SENDAR_CAMPAIGNS_ENABLED;assert.equal((await f.dispatch(job.id)).disabled,true);f.ctx.mode='throttle';const result=await (await f.api('contacts/message',contactBody({mailboxId:'m1'}))).json();assert.equal(result.queued,true);f.ctx.mode='ok';f.db.sqlite.exec("UPDATE customer_google_mailboxes SET send_retry_after=NULL;UPDATE customer_outbox SET retry_after='0000' WHERE campaign_id IS NULL");const tick=await (await f.tick()).json();assert.equal(tick.sent,1);assert.equal(tick.attempted,1);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_outbox WHERE campaign_id IS NOT NULL AND status='queued'").get().n,4);assert.equal(f.ctx.calls.length,2);
 }finally{f.db.sqlite.close();}
});

test('inbox-only mode keeps replies working and explicit deletion cancels hidden campaign work',async()=>{
 const f=await fixture();try{const thread=await f.thread();const run=await f.start();await f.prepare(run.campaignId);delete f.env.SENDAR_CAMPAIGNS_ENABLED;const response=await f.api('reply',{id:thread,text:'An individual reply',requestId:crypto.randomUUID()});assert.equal(response.status,200);assert.equal((await response.json()).sent,true);assert.equal(f.ctx.calls.length,1);const removed=await f.api('account/delete',{confirmation:'DELETE'});assert.equal(removed.status,200);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_campaigns WHERE workspace_id='a'").get().n,0);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) n FROM customer_outbox WHERE workspace_id='a'").get().n,0);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});

test('approved demo workspace can select any owned authorized mailbox; unapproved workspaces remain blocked',async()=>{
 const f=await fixture();try{delete f.env.SENDAR_CAMPAIGNS_ENABLED;f.env.GOOGLE_MODIFY_REVIEW_EMAIL='first@invalid.test';f.env.GOOGLE_MODIFY_REVIEW_EMAILS='first@invalid.test,a@invalid.test';const response=await f.api('contacts/message',contactBody({mailboxId:'m1'}));assert.equal(response.status,200);assert.equal((await response.json()).sent,true);assert.match(f.ctx.calls[0].mime,/From: sender1@invalid.test/);assert.equal((await f.api('contacts/message',contactBody({mailboxId:'m1'}),'b')).status,403);assert.equal(f.ctx.calls.length,1);
 // A queued job is also blocked if the workspace loses review access.
 f.db.sqlite.exec("UPDATE customer_outbox SET status='queued' WHERE campaign_id IS NULL");f.env.GOOGLE_MODIFY_REVIEW_EMAILS='different@invalid.test';const job=f.db.sqlite.prepare('SELECT id FROM customer_outbox').get();assert.equal((await f.dispatch(job.id)).deferred,true);assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});
