import test from 'node:test';
import assert from 'node:assert/strict';
import {createTestDb} from '../scripts/test-d1.mjs';
import {digest} from '../functions/_lib/google-identity.js';
import {customerWorkspace} from '../functions/_lib/customer-workspace.js';
import {onRequest as middleware} from '../functions/_middleware.js';
import {onRequest as cleanup} from '../functions/api/internal/privacy-cleanup.js';
async function fixture(){
 const db=createTestDb(),now=new Date().toISOString();
 for(const id of ['a','b']){
  db.sqlite.prepare('INSERT INTO auth_users(id,email,display_name,password_hash,created_at) VALUES(?,?,?,?,?)').run(id,id+'@invalid.test',id,'unit',now);
  db.sqlite.prepare('INSERT INTO auth_workspaces(id,owner_user_id,name,created_at) VALUES(?,?,?,?)').run(id,id,id+' workspace',now);
  db.sqlite.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(await digest(id.repeat(64)),id,now,new Date(Date.now()+3600000).toISOString());
 }
 db.sqlite.exec("INSERT INTO accounts(id,email,credential_ciphertext,created_at) VALUES('legacy','private-legacy@invalid.test','unit-legacy-secret','2026-01-01')");
 const env={DB:db,ADMIN_LOGIN_DISABLED:'1',APP_USAGE_TIER:'paid',SENDAR_CAMPAIGNS_ENABLED:'1',CREDENTIALS_ENCRYPTION_KEY:'A'.repeat(43)};
 const call=(path,body,user='a')=>customerWorkspace({env,verifyMailbox:async()=>({imap:true,smtp:true}),healthChecker:async()=>({imap:true,smtp:true}),request:new Request('https://sendar.invalid/api/'+path,{method:body===undefined?'GET':'POST',headers:{Cookie:'relay_customer='+user.repeat(64),Origin:'https://sendar.invalid','Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})})});
 return {db,env,call};
}
test('imports preserve opt-outs across reimport',async()=>{
 const f=await fixture();try{
  const file={fileName:'opt-in.csv',text:'email,name\nconsented@invalid.test,Test contact'};
  const response=await f.call('import/progress',file);assert.equal(response.status,200);await response.text();
  const before=await (await f.call('state')).json(),lead=before.leads[0];
  assert.equal((await f.call('leads/suppress',{id:lead.id},'b')).status,404);
  assert.equal((await f.call('leads/suppress',{id:lead.id})).status,200);
  await (await f.call('import/progress',file)).text();
  assert.equal((await (await f.call('state')).json()).leads[0].status,'Unsubscribed');
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_suppressions').get().n,1);
 }finally{f.db.sqlite.close();}
});
test('contact-book imports stay private',async()=>{
 const f=await fixture();try{
  const r=await f.call('import/progress',{purpose:'contacts',fileName:'contacts.csv',text:'email,name\ncontact@invalid.test,Contact'});assert.equal(r.status,200);await r.text();
  const state=await(await f.call('state')).json();assert.equal(state.leads.length,1);
  assert.equal((await(await f.call('state',undefined,'b')).json()).leads.length,0);
 }finally{f.db.sqlite.close();}
});
test('app-password mailboxes are encrypted, workspace-owned and removable without exposing the secret',async()=>{
 const f=await fixture();try{
  assert.equal((await f.call('account/connect',{email:' Owner@Example.com ',appPassword:'abcd efgh ijkl mnop'})).status,200);
  const first=await f.call('state'),raw=await first.text(),account=JSON.parse(raw).accounts[0];assert.equal(account.email,'owner@example.com');assert.equal(account.authType,'app_password');assert.equal(account.connection,'Connected');assert.doesNotMatch(raw,/app_password_ciphertext|abcdefghijklmnop|refresh_ciphertext/);
  const listed=await f.call('accounts');
  assert.equal(listed.status,200);
  const listing=await listed.text();
  assert.deepEqual(JSON.parse(listing).accounts,[account]);
  assert.deepEqual(await (await f.call('accounts?view=count')).json(),{connected:1});
  assert.deepEqual(await (await f.call('accounts?view=count',undefined,'b')).json(),{connected:0});
  assert.doesNotMatch(listing,/app_password_ciphertext|abcdefghijklmnop|refresh_ciphertext/);
  assert.deepEqual(await (await f.call('accounts',undefined,'b')).json(),{accounts:[]});
  const stored=f.db.sqlite.prepare('SELECT * FROM customer_google_mailboxes WHERE id=?').get(account.id);assert.equal(stored.workspace_id,'a');assert.equal(stored.auth_type,'app_password');assert.notEqual(stored.app_password_ciphertext,'abcdefghijklmnop');
  const {decryptCredential}=await import('../functions/_lib/credentials.js');assert.equal(await decryptCredential(stored.email,stored.app_password_ciphertext,f.env.CREDENTIALS_ENCRYPTION_KEY),'abcdefghijklmnop');
  assert.equal((await f.call('account/connect',{email:'owner@example.com',appPassword:'abcdefghijklmnop'})).status,200);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_google_mailboxes WHERE workspace_id=?').get('a').n,1);
  assert.equal((await f.call('account/health/check',{accountId:account.id},'b')).status,404);
  assert.equal((await f.call('account/pause',{id:account.id,paused:true},'b')).status,404);
  assert.equal((await f.call('account/pause',{id:account.id,paused:true})).status,200);
  assert.equal((await (await f.call('accounts')).json()).accounts[0].paused,true);
  f.db.sqlite.prepare("INSERT INTO customer_outbox(id,workspace_id,mailbox_id,sender_hash,recipient,subject,body,request_key,payload_hash,created_at,retry_after,last_error) VALUES('held','a',?,'hash','test@invalid.test','Test','Test','compose:test','hash','2026-01-01','2099-01-01','Mailbox unavailable or paused')").run(account.id);
  assert.equal((await f.call('account/pause',{id:account.id,paused:false})).status,200);
  assert.equal((await (await f.call('accounts')).json()).accounts[0].paused,false);
  assert.equal(f.db.sqlite.prepare("SELECT retry_after FROM customer_outbox WHERE id='held'").get().retry_after,'0000');
  f.db.sqlite.prepare("UPDATE customer_google_mailboxes SET sync_lease='in-progress',sync_lease_until='2099-01-01' WHERE id=?").run(account.id);
  assert.equal((await f.call('account/disconnect',{accountId:account.id},'b')).status,404);
  assert.equal((await f.call('account/disconnect',{accountId:account.id})).status,200);const disconnected=f.db.sqlite.prepare('SELECT status,app_password_ciphertext,sync_lease FROM customer_google_mailboxes WHERE id=?').get(account.id);assert.equal(disconnected.status,'disconnected');assert.equal(disconnected.app_password_ciphertext,null);assert.equal(disconnected.sync_lease,null);
  assert.equal((await f.call('account/connect',{email:'bad',appPassword:'short'})).status,400);
  const invalid=await customerWorkspace({env:f.env,verifyMailbox:async()=>{throw Error('provider details must stay private');},request:new Request('https://sendar.invalid/api/account/connect',{method:'POST',headers:{Cookie:'relay_customer='+'a'.repeat(64),Origin:'https://sendar.invalid','Content-Type':'application/json'},body:JSON.stringify({email:'failed@example.com',appPassword:'abcdefghijklmnop'})})});assert.equal(invalid.status,422);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) n FROM customer_google_mailboxes WHERE lower(email)=?').get('failed@example.com').n,0);
 }finally{f.db.sqlite.close();}
});
test('another workspace cannot move a customer conversation to Trash',async()=>{
 const f=await fixture();try{
  const account=await(await f.call('account/connect',{email:'trash-owner@invalid.test',appPassword:'abcdefghijklmnop'})).json();
  const now=new Date().toISOString(),id='owned-thread';
  f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,inbound_at,updated_at) VALUES(?,'a',?,'provider-thread','client@invalid.test','Client','Subject',?,?)").run(id,account.id,now,now);
  const response=await f.call('thread/update',{id,trashed:true,confirmation:'TRASH'},'b');
  assert.equal(response.status,404);
  assert.equal(f.db.sqlite.prepare('SELECT trashed FROM customer_mail_threads WHERE id=?').get(id).trashed,0);
  assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_mail_actions').get().n,0);
 }finally{f.db.sqlite.close();}
});
test('new customers see real empty workspaces, private settings and plans; foreign IDs cannot be changed',async()=>{
 const f=await fixture();try{
  const r=await f.call('state'),raw=await r.text(),state=JSON.parse(raw);assert.equal(r.status,200);assert.equal(state.workspaceName,'a workspace');assert.deepEqual(state.accounts,[]);assert.doesNotMatch(raw,/private-legacy|unit-legacy-secret|ciphertext/);
  assert.equal((await f.call('template',{name:'A plan',subject:'Hello',body:'Hi {{name}}'})).status,200);
  const plan=(await(await f.call('state')).json()).templates[0];assert.ok(plan.id);
  assert.equal((await f.call('template/update',{id:plan.id,name:'Hacked',body:'Hacked'},'b')).status,404);
  assert.deepEqual((await(await f.call('state',undefined,'b')).json()).templates,[]);
  assert.equal((await f.call('settings',{workspaceName:'Private A',profileName:'Person A',includeSpamFolders:true})).status,200);
  assert.equal((await(await f.call('state')).json()).workspaceName,'Private A');assert.equal((await(await f.call('state',undefined,'b')).json()).workspaceName,'b workspace');
  assert.equal((await f.call('usage')).status,403);assert.equal((await f.call('sending/start',{})).status,409);
  const page=await middleware({env:f.env,request:new Request('https://sendar.invalid/sendar/',{headers:{Cookie:'relay_customer='+'a'.repeat(64)}}),next:()=>new Response('ORIGINAL APP SHELL')});assert.equal(await page.text(),'ORIGINAL APP SHELL');
 }finally{f.db.sqlite.close();}
});
test('streamed imports persist only to their owner, report actual duplicates and never delete another customer batch',async()=>{
 const f=await fixture();try{
  const contacts=Array.from({length:7200},(_,index)=>'import-'+index+'@invalid.test,Contact '+index);
  const text=['email,name',...contacts,contacts[0],'bad,Invalid'].join('\n');
  const r=await f.call('import/progress',{purpose:'contacts',fileName:'my-leads.csv',text});
  assert.equal(r.status,200);
  const events=(await r.text()).trim().split('\n').map(JSON.parse),done=events.at(-1);
  assert.deepEqual(events.filter(event=>event.phase==='importing').map(event=>event.completed),[...Array.from({length:29},(_,index)=>index*250),7200]);
  assert.equal(done.phase,'complete');assert.equal(done.result.imported,7200);assert.equal(done.result.duplicates,1);assert.equal(done.result.invalid,1);
  assert.equal((await(await f.call('state')).json()).leadCounts.active,7200);assert.equal((await(await f.call('state',undefined,'b')).json()).leads.length,0);
  assert.equal((await f.call('import/batch/delete',{batchId:done.result.batchId},'b')).status,404);
  const now=new Date().toISOString();
  f.db.sqlite.prepare("INSERT INTO customer_campaigns(id,workspace_id,status,created_at,updated_at,planned_sends,lead_upper,senders_json,plans_json) VALUES('review-run','a','User paused',?,?,0,'','[]','[]')").run(now,now);
  assert.equal((await f.call('import/batch/delete',{batchId:done.result.batchId})).status,409);
  f.db.sqlite.prepare("UPDATE customer_campaigns SET status='Needs review' WHERE id='review-run'").run();
  assert.equal((await f.call('import/batch/delete',{batchId:done.result.batchId})).status,200);assert.equal((await(await f.call('state')).json()).leads.length,0);
 }finally{f.db.sqlite.close();}
});
test('approved deletion requires intent and recent authentication, deletes only its owner, and retains minimal expiring quota',async()=>{
 const f=await fixture();try{
  const now=new Date().toISOString();
  f.db.sqlite.prepare('INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)').run('m','a','unit-sub','sender@invalid.test','','',now,'','disconnected',now,now);
  f.db.sqlite.prepare("INSERT INTO customer_test_deliveries(id,workspace_id,mailbox_id,recipient,capability_hash,expires_at,status,created_at,started_at,sent_at) VALUES('job','a','m','private-recipient@invalid.test','unit','2099-01-01','sent',?,?,?)").run(now,now,now);
  assert.equal((await f.call('account/delete',{})).status,400);
  f.db.sqlite.prepare('UPDATE auth_sessions SET created_at=? WHERE user_id=?').run(new Date(Date.now()-3600000).toISOString(),'a');assert.equal((await f.call('account/delete',{confirmation:'DELETE'})).status,409);
  f.db.sqlite.prepare('UPDATE auth_sessions SET created_at=? WHERE user_id=?').run(now,'a');
  const result=await f.call('account/delete',{confirmation:'DELETE',userId:'b',workspaceId:'b'});assert.equal(result.status,200);assert.match(result.headers.get('Set-Cookie'),/Max-Age=0/);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_users WHERE id='a'").get().n,0);assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_users WHERE id='b'").get().n,1);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_sessions WHERE user_id='a'").get().n,0);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_google_mailboxes').get().n,0);
  const retained=f.db.sqlite.prepare('SELECT * FROM customer_retained_send_usage').get();assert.equal(retained.sender_hash,await digest('sender@invalid.test'));assert.equal(retained.status,'sent');assert.doesNotMatch(JSON.stringify(retained),/sender@|private-recipient|ciphertext/);
  f.db.sqlite.prepare("INSERT INTO customer_retained_send_usage(id,sender_hash,status,used_at) VALUES('expired','unit','sent',?)").run(new Date(Date.now()-11*3600000).toISOString());
  assert.equal((await cleanup({env:f.env,request:new Request('https://sendar.invalid/api/internal/privacy-cleanup',{method:'POST'})})).status,403);
  const r=await cleanup({env:{...f.env,BACKGROUND_CRON_SECRET:'unit-secret'},request:new Request('https://sendar.invalid/api/internal/privacy-cleanup',{method:'POST',headers:{Authorization:'Bearer unit-secret'}})});assert.equal(r.status,200);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_retained_send_usage').get().n,1);
 }finally{f.db.sqlite.close();}
});

test('the customer JSON import route saves manual contacts and CSV lists with campaigns disabled',async()=>{
 const f=await fixture();
 try{
  f.env.SENDAR_CAMPAIGNS_ENABLED='0';
  const manual=await f.call('import',{fileName:'Added contact.csv',text:'name,email,store\n"First Contact","first@invalid.test","First Store"'});
  assert.equal(manual.status,200);
  const saved=await manual.json();
  assert.equal(saved.imported,1);
  const list=await f.call('import',{fileName:'contacts.csv',text:'name,email\nFirst Contact,first@invalid.test\nSecond Contact,second@invalid.test\nInvalid,invalid'});
  assert.equal(list.status,200);
  const imported=await list.json();
  assert.equal(imported.imported,1);
  assert.equal(imported.duplicates,1);
  assert.equal(imported.invalid,1);
  const state=await (await f.call('state')).json();
  assert.deepEqual(state.leads.map(lead=>lead.email).sort(),['first@invalid.test','second@invalid.test']);
  assert.equal(state.leadImportBatches.find(batch=>batch.id===saved.batchId).leadCount,1);
  assert.deepEqual((await (await f.call('state',undefined,'b')).json()).leads,[]);
 }finally{f.db.sqlite.close();}
});

test('active workspace screens have customer routes and preserve workspace boundaries',async()=>{
 const f=await fixture();
 try{
  f.env.SENDAR_CAMPAIGNS_ENABLED='0';
  const connected=await (await f.call('account/connect',{email:'inbox@example.com',appPassword:'abcdefghijklmnop'})).json();
  const now=new Date().toISOString();
  const saveThread=f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,inbound_at,updated_at) VALUES(?,'a',?,?,'contact@example.com','Contact','Subject',?,?)");
  for(let i=0;i<51;i++){const id='thread-'+String(i).padStart(2,'0');saveThread.run(id,connected.id,id,now,now);}
  f.db.sqlite.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at) VALUES('message','a','thread-00','provider-message','contact@example.com','in','Hello',?)").run(now);
  const saveMessage=f.db.sqlite.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at) VALUES(?,'a',?,?,'inbox@example.com','out','Sent',?)");
  const old=new Date(Date.now()-2*86400000).toISOString();
  const recent=new Date(Date.now()+1000).toISOString();
  saveMessage.run('latest','thread-50','provider-latest',recent);
  saveMessage.run('older','thread-49','provider-older',old);
  f.db.sqlite.prepare("UPDATE customer_mail_threads SET inbound_at=?,updated_at=? WHERE id='thread-50'").run(old,old);
  const sending=await (await f.call('state?view=sending')).json();
  assert.deepEqual(Object.keys(sending).sort(),['campaigns','capabilities','customerWorkspace','leadImportBatches']);
  const contacts=await (await f.call('state?view=contacts')).json();
  assert.deepEqual(Object.keys(contacts).sort(),['capabilities','customerWorkspace','leadCounts','leadImportBatches','leadPage','leads']);
  const overview=await (await f.call('state?view=overview')).json();
  assert.equal(overview.accounts.length,1);
  assert.equal(overview.threads.length,3);
  assert.equal(overview.threadCounts.total,51);
  assert.equal(overview.templates,undefined);
  assert.equal(overview.leads,undefined);
  const analytics=await (await f.call('state?view=analytics')).json();
  assert.equal(analytics.accounts.length,1);
  assert.equal(analytics.threads,undefined);
  assert.equal(analytics.leadImportBatches,undefined);
  assert.deepEqual((await (await f.call('state?view=overview',undefined,'b')).json()).accounts,[]);
  const page=await (await f.call('inbox')).json();
  assert.equal(page.threads.length,50);
  assert.equal(page.hasMore,true);
  assert.equal(page.threads[0].id,'thread-50');
  assert.deepEqual(page.threads.find(thread=>thread.id==='thread-00').messages.map(message=>message.body),['Hello']);
  const older=await (await f.call('inbox?cursor='+page.nextCursor)).json();
  assert.deepEqual(older.threads.map(thread=>thread.id),['thread-49']);
  assert.equal(older.hasMore,false);
  assert.equal((await f.call('inbox?cursor='+page.nextCursor,undefined,'b')).status,400);
  assert.deepEqual((await (await f.call('inbox',undefined,'b')).json()).threads,[]);
  assert.equal((await f.call('thread/update',{id:'thread-00',unread:true})).status,200);
  assert.equal((await (await f.call('thread?id=thread-00')).json()).thread.unread,1);
  const activity=await (await f.call('analytics/activity?days=7')).json();
  assert.equal(activity.days.length,7);
  assert.equal(activity.days.at(-1).received,1);
  assert.equal((await (await f.call('analytics/activity?days=7',undefined,'b')).json()).days.at(-1).received,0);
  assert.equal((await f.call('settings',{workspaceName:'Updated workspace',cap:17})).status,200);
  const settings=await (await f.call('settings')).json();
  assert.equal(settings.workspaceName,'Updated workspace');
  assert.equal(settings.cap,17);
  assert.equal((await f.call('settings',{cap:500})).status,200);
  assert.equal((await (await f.call('settings')).json()).cap,500);
  assert.equal((await f.call('account/cap',{id:connected.id,cap:500})).status,200);
  assert.deepEqual(await (await f.call('templates')).json(),{templates:[],campaignSending:false});
  assert.equal((await f.call('account/pause',{id:connected.id,paused:true})).status,200);

  const draft={id:'test-draft',accountId:connected.id,to:'contact@example.com',subject:'Hello',body:'Private message'};
  assert.equal((await f.call('draft',draft,'b')).status,404);
  assert.equal((await f.call('draft',draft)).status,200);
  assert.equal((await (await f.call('drafts')).json()).drafts[0].body,draft.body);
  assert.deepEqual(await (await f.call('drafts',undefined,'b')).json(),{drafts:[]});
  assert.equal((await f.call('draft/delete',{id:draft.id},'b')).status,404);
  assert.equal((await f.call('draft/delete',{id:draft.id})).status,200);

  assert.equal((await f.call('import',{fileName:'contacts.csv',text:'email,name\nfirst@example.com,First\nsecond@example.com,Second'})).status,200);
  const {leads}=await (await f.call('state')).json();
  assert.equal((await f.call('lead/delete',{id:leads[0].id},'b')).status,404);
  assert.equal((await f.call('lead/delete',{id:leads[0].id})).status,200);
  assert.equal((await (await f.call('lead/delete-many',{allActive:true})).json()).total,1);
 }finally{f.db.sqlite.close();}
});

test('profile photos and mailbox alerts are scoped, persistent and actionable',async()=>{
 const f=await fixture();
 try{
  const avatar='data:image/jpeg;base64,/9j/2Q==';
  assert.equal((await f.call('settings',{profileAvatarUrl:avatar})).status,200);
  assert.equal((await (await f.call('state')).json()).viewerAvatarUrl,avatar);
  assert.equal((await (await f.call('state',undefined,'b')).json()).viewerAvatarUrl,null);
  assert.equal((await f.call('settings',{profileAvatarUrl:'https://unexpected.example/image.jpg'})).status,400);

  const account=await (await f.call('account/connect',{email:'alert@example.com',appPassword:'abcdefghijklmnop'})).json();
  const health=await customerWorkspace({
   env:f.env,healthChecker:async()=>({imap:true,smtp:false}),
   request:new Request('https://sendar.invalid/api/account/health/check',{
    method:'POST',headers:{Cookie:'relay_customer='+'a'.repeat(64),Origin:'https://sendar.invalid','Content-Type':'application/json'},
    body:JSON.stringify({accountId:account.id})
   })
  });
  assert.equal(health.status,422);
  const {events}=await (await f.call('notifications')).json();
  assert.equal(events.length,1);
  assert.equal(events[0].accountEmail,'alert@example.com');
  assert.deepEqual((await (await f.call('notifications',undefined,'b')).json()).events,[]);
  assert.equal((await f.call('account/health/read',{eventId:events[0].id},'b')).status,404);
  assert.equal((await f.call('account/health/read',{eventId:events[0].id})).status,200);
  assert.ok((await (await f.call('notifications')).json()).events[0].readAt);
  assert.equal((await f.call('account/health/check',{accountId:account.id})).status,200);
  assert.ok((await (await f.call('notifications')).json()).events[0].resolvedAt);
  assert.equal((await f.call('notifications/delete',{eventId:events[0].id})).status,200);
  assert.deepEqual((await (await f.call('notifications')).json()).events,[]);
  assert.equal((await f.call('account/disconnect',{accountId:account.id})).status,200);
  const reconnect=await (await f.call('account/connect',{email:'alert@example.com',appPassword:'abcdefghijklmnop'})).json();
  assert.equal(reconnect.id,account.id);
 }finally{f.db.sqlite.close();}
});

test('direct contact lookup and campaign drafts stay scoped while campaign sending is paused',async()=>{
 const f=await fixture();
 try{
  f.env.SENDAR_CAMPAIGNS_ENABLED='0';
  await f.call('import',{fileName:'contact.csv',text:'name,email,store\nSample Contact,sample@example.com,Example Store'});
  const {leads:[lead]}=await (await f.call('state')).json();
  const result=await f.call('contact?id='+lead.id);
  assert.deepEqual((await result.json()).contact,{name:'Sample Contact',email:'sample@example.com',store:'Example Store'});
  assert.equal((await f.call('contact?id='+lead.id,undefined,'b')).status,404);
  const draft=await f.call('template',{name:'Scouting plan',subject:'A question for {Name}',body:'Hi {Name}'});
  assert.equal(draft.status,200);
  const {id}=await draft.json();
  const plans=await (await f.call('templates')).json();
  assert.equal(plans.campaignSending,false);
  assert.equal(plans.templates[0].id,id);
  assert.deepEqual((await (await f.call('templates',undefined,'b')).json()).templates,[]);
  assert.equal((await f.call('template/status',{id,paused:true})).status,200);
  assert.ok((await (await f.call('templates')).json()).templates[0].archivedAt);
  assert.equal((await f.call('template/restore',{id})).status,200);
  assert.equal((await f.call('sending/start',{})).status,409);
 }finally{f.db.sqlite.close();}
});

test('bulk Trash API returns an actionable error when conversations were not moved',async()=>{
 const f=await fixture();try{const response=await f.call('threads/trash',{ids:['missing'],confirmation:'TRASH'});assert.equal(response.status,409);const result=await response.json();assert.equal(result.ok,false);assert.equal(result.failed,1);assert.match(result.error,/0 conversation\(s\) moved; 1 not confirmed/);assert.match(result.error,/Conversation not found/);}finally{f.db.sqlite.close();}
});
