import test from 'node:test';
import assert from 'node:assert/strict';
import {createTestDb} from '../scripts/test-d1.mjs';
import {encryptCredential} from '../functions/_lib/credentials.js';
import {base64url,digest} from '../functions/_lib/google-identity.js';
import {syncCustomerMailbox,updateCustomerThread,trashCustomerThreads,customerThreads} from '../functions/_lib/customer-gmail-inbox.js';
import {customerGoogleOAuth} from '../functions/_lib/customer-google-oauth.js';
const text=value=>base64url(new TextEncoder().encode(value));
async function fixture(){
 const db=createTestDb(),now=new Date().toISOString(),key=base64url(crypto.getRandomValues(new Uint8Array(32)));
 function message(id,from,body,out,age){return{id,internalDate:String(Date.now()-age),labelIds:out?['SENT']:['INBOX','UNREAD'],payload:{mimeType:'text/plain',headers:[{name:'From',value:from},{name:'Subject',value:'Conversation'},{name:'Message-ID',value:'<'+id+'@invalid.test>'}],body:{data:text(body)}}};}
 for(const id of ['a','b']){db.sqlite.prepare('INSERT INTO auth_users(id,email,display_name,password_hash,created_at) VALUES(?,?,?,?,?)').run(id,id+'@invalid.test',id,'unit',now);db.sqlite.prepare('INSERT INTO auth_workspaces(id,owner_user_id,name,created_at) VALUES(?,?,?,?)').run(id,id,id,now);}
 const encrypted=await encryptCredential('google-mailbox:a:unit-sub','unit-access',key);
 db.sqlite.prepare('INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,connected_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run('m','a','unit-sub','sender@invalid.test',encrypted,encrypted,new Date(Date.now()+3600000).toISOString(),'https://www.googleapis.com/auth/gmail.modify',now,now);
 const env={DB:db,GOOGLE_OAUTH_ENCRYPTION_KEY:key},user={id:'a',workspace_id:'a'},ctx={calls:[],mutation:'ok',nextPage:false,reply:false,pageResults:null,fullThreads:null,rejectThread:null,rejectFullThread:null,message};
 const fetcher=async(url,init={})=>{ctx.calls.push({url,method:init.method||'GET',body:init.body});assert.equal(init.redirect,'manual');const u=new URL(url);
  if(u.pathname.endsWith('/threads')){const token=u.searchParams.get('pageToken')||'first';if(ctx.pageResults?.[token])return Response.json(ctx.pageResults[token]);return Response.json({threads:[{id:'t1'}],...(ctx.nextPage?{nextPageToken:'page-two'}:{})});}
  const fullThread=u.pathname.match(/\/threads\/([^/]+)$/)?.[1];
  if(fullThread&&!init.method){if(ctx.rejectFullThread===fullThread)return Response.json({error:{message:'unit'}},{status:503});if(ctx.fullThreads?.[fullThread])return Response.json(ctx.fullThreads[fullThread]);if(fullThread==='t1')return Response.json({id:'t1',messages:[message('msg1','sender@invalid.test','My original message',true,180000),message('msg2','client@invalid.test','Client reply',false,120000),...(ctx.reply?[message('msg3','sender@invalid.test','Replied on phone',true,60000)]:[])]});}
  if(u.pathname.endsWith('/trash')||u.pathname.endsWith('/modify')){if(ctx.mutation==='timeout')throw Error('Unconfirmed socket');const actionThread=u.pathname.match(/\/threads\/([^/]+)\/(?:trash|modify)$/)?.[1];if(ctx.rejectThread===actionThread||ctx.mutation==='reject')return Response.json({error:'unit'},{status:403});return Response.json({id:actionThread||'t1'});}
  throw Error('Unexpected provider URL');
 };
 const sync=(extra={},who=user)=>syncCustomerMailbox({env,db,user:who,fetcher,body:{accountId:'m',manual:true,includeSent:true,...extra}});
 const update=(body,extra={})=>updateCustomerThread({env,db,user,fetcher,body,...extra});
 return {db,env,user,ctx,fetcher,sync,update};
}
async function addAppMailboxThread(f,id='app-thread'){
 f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;
 const now=new Date().toISOString(),email='app-sender@invalid.test',password='abcdefghijklmnop';
 const cipher=await encryptCredential(email,password,f.env.CREDENTIALS_ENCRYPTION_KEY);
 f.db.sqlite.prepare("INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at,auth_type,app_password_ciphertext) VALUES('app','a','app-sub',?,'','','1970-01-01','app_password','connected',?,?,'app_password',?)").run(email,now,now,cipher);
 f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,unread,archived,trashed,starred,inbound_at,updated_at) VALUES(?,'a','app',?,'client@invalid.test','Client','Thread',0,0,0,0,?,?)").run(id,'imap-provider-'+id,now,now);
 f.db.sqlite.prepare("INSERT INTO customer_mail_messages(id,workspace_id,thread_id,provider_id,sender_email,direction,body,sent_at,message_id) VALUES(?,? ,?,'stored-message','client@invalid.test','in','Reply',?,?)").run('message-'+id,'a',id,now,'<reply-'+id+'@invalid.test>');
 return {id,email,password};
}
test('manual Gmail sync stores both sides once, keeps mobile reply status and resumes bounded pages',async()=>{
 const f=await fixture();try{
  f.db.sqlite.prepare("INSERT INTO customer_workspace_settings(workspace_id,key,value) VALUES('a','includeSpamFolders','true')").run();
  f.ctx.nextPage=true;assert.equal((await f.sync()).hasMore,true);
  let threads=await customerThreads(f.db,'a');assert.equal(threads.length,1);let full=(await customerThreads(f.db,'a',threads[0].id))[0];assert.equal(full.messages.length,2);assert.equal(full.unread,1);
  f.ctx.reply=true;await f.sync();full=(await customerThreads(f.db,'a',threads[0].id))[0];assert.equal(full.unread,0);assert.equal(full.messages.length,3);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_mail_messages').get().n,3);
  const lists=f.ctx.calls.filter(c=>new URL(c.url).pathname.endsWith('/threads'));assert.equal(new URL(lists[1].url).searchParams.get('pageToken'),'page-two');assert.equal(new URL(lists[0].url).searchParams.get('includeSpamTrash'),'true');assert.equal(new URL(lists[0].url).searchParams.get('q'),'in:anywhere -in:trash');assert.equal(new URL(lists[0].url).searchParams.get('maxResults'),'100');
  const latest=await f.sync();assert.equal(latest.hasMore,true);
  assert.deepEqual(await customerThreads(f.db,'b'),[]);
 }finally{f.db.sqlite.close();}
});
test('Gmail sync checks the newest page while resuming an older page token',async()=>{
 const f=await fixture();try{
  f.ctx.nextPage=true;
  assert.equal((await f.sync()).hasMore,true);
  f.ctx.nextPage=false;
  f.ctx.pageResults={first:{threads:[{id:'t1'},{id:'t-new'}],nextPageToken:'page-two'},'page-two':{threads:[{id:'t2'}],nextPageToken:'page-three'}};
  f.ctx.fullThreads={
   t2:{id:'t2',messages:[f.ctx.message('msg2','client@invalid.test','Older reply',false,120000)]},
   't-new':{id:'t-new',messages:[f.ctx.message('msg-new','client@invalid.test','Arrived after cursor',false,1000)]}
  };
  assert.equal((await f.sync()).hasMore,true);
  const threads=await customerThreads(f.db,'a');
  assert.ok(f.db.sqlite.prepare("SELECT id FROM customer_mail_threads WHERE provider_id='t-new'").get());
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE provider_id='msg-new'").get().n,1);
  assert.ok(f.ctx.calls.filter(call=>new URL(call.url).pathname.endsWith('/threads')).some(call=>!new URL(call.url).searchParams.has('pageToken')));
 }finally{f.db.sqlite.close();}
});
test('a partial Gmail page does not commit its page token and resumes duplicate-free',async()=>{
 const f=await fixture();try{
  f.ctx.pageResults={first:{threads:[{id:'t1'},{id:'t2'}],nextPageToken:'page-two'},'page-two':{threads:[]}};
  f.ctx.fullThreads={t2:{id:'t2',messages:[f.ctx.message('msg-two','client@invalid.test','Second reply',false,90000)]}};
  f.ctx.rejectFullThread='t2';
  await assert.rejects(f.sync(),/Google request failed/);
  assert.equal(f.db.sqlite.prepare("SELECT sync_cursor FROM customer_google_mailboxes WHERE id='m'").get().sync_cursor,null);
  f.ctx.rejectFullThread=null;
  assert.equal((await f.sync()).hasMore,true);
  assert.equal((await f.sync()).hasMore,false);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE provider_id='msg-two'").get().n,1);
 }finally{f.db.sqlite.close();}
});
test('old replies remain visible after the former 24-hour cutoff',async()=>{
 const f=await fixture();try{await f.sync();const old=new Date(Date.now()-45*86400000).toISOString();f.db.sqlite.prepare('UPDATE customer_mail_threads SET inbound_at=? WHERE workspace_id=?').run(old,'a');const rows=await customerThreads(f.db,'a');assert.equal(rows.length,1);assert.equal(rows[0].inboundAt,old);}finally{f.db.sqlite.close();}
});
test('app-password sync imports All Mail and Spam messages into stable conversations',async()=>{
 const f=await fixture();try{
  f.env.CREDENTIALS_ENCRYPTION_KEY=f.env.GOOGLE_OAUTH_ENCRYPTION_KEY;const password='abcdefghijklmnop',cipher=await encryptCredential('sender2@invalid.test',password,f.env.CREDENTIALS_ENCRYPTION_KEY),now=new Date().toISOString();
  f.db.sqlite.prepare("INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at,auth_type,app_password_ciphertext) VALUES('app','a','app-sub','sender2@invalid.test','','','1970-01-01','app_password','connected',?,?,'app_password',?)").run(now,now,cipher);
  const mailboxFetcher=async(email,secret,checkpoints)=>{assert.equal(email,'sender2@invalid.test');assert.equal(secret,password);assert.deepEqual(checkpoints,{});return {folders:{all:{uid:25,uidValidity:'1'},spam:{uid:4,uidValidity:'2'}},hasMore:false,messages:[
   {messageId:'<question@invalid.test>',externalId:'INBOX:1:2',fromAddress:'client@invalid.test',fromName:'Client',subject:'Old question',text:'Question',date:new Date(Date.now()-40*86400000).toISOString(),unread:true},
   {messageId:'<answer@invalid.test>',inReplyTo:'<question@invalid.test>',references:['<question@invalid.test>'],externalId:'MAILBOX:All Mail:1:3',fromAddress:'sender2@invalid.test',fromName:'',subject:'Old question',text:'Answer',date:new Date(Date.now()-39*86400000).toISOString(),unread:false},
   {providerThreadId:'spam-thread',messageId:'<spam@invalid.test>',externalId:'MAILBOX:Spam:2:4',fromAddress:'other@invalid.test',fromName:'Other',subject:'Spam reply',text:'Spam',date:new Date().toISOString(),unread:true}
  ]};};
  const result=await syncCustomerMailbox({env:f.env,db:f.db,user:f.user,mailboxFetcher,body:{accountId:'app',manual:true}});assert.equal(result.synced,2);assert.equal(result.hasMore,false);
  const threads=await customerThreads(f.db,'a');assert.equal(threads.length,2);const history=(await customerThreads(f.db,'a',threads.find(t=>t.email==='client@invalid.test').id))[0];assert.equal(history.messages.length,2);assert.ok(Date.parse(history.inboundAt)<Date.now()-24*3600000);
  const automatic=()=>syncCustomerMailbox({env:f.env,db:f.db,user:f.user,body:{accountId:'app',mode:'inbox'},mailboxFetcher:async()=>{
   assert.fail('A recent or overlapping automatic check must not reach Gmail');
  }});
  assert.deepEqual(await automatic(),{skipped:true});
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET last_sync_at='2020-01-01',sync_lease_until='2099-01-01' WHERE id='app'");
  assert.deepEqual(await automatic(),{skipped:true});
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET sync_lease_until=NULL WHERE id='app'");
  const later=await syncCustomerMailbox({env:f.env,db:f.db,user:f.user,mailboxFetcher:async(email,secret,checkpoints,options)=>{assert.deepEqual(checkpoints,{all:{uid:25,uidValidity:'1'},spam:{uid:4,uidValidity:'2'}});assert.equal(options.repairRecent,true);return {folders:{all:{uid:26,uidValidity:'1'},spam:{uid:4,uidValidity:'2'}},hasMore:false,messages:[{messageId:'<later-reply@invalid.test>',inReplyTo:'<answer@invalid.test>',references:['<question@invalid.test>','<answer@invalid.test>'],externalId:'MAILBOX:All Mail:1:4',fromAddress:'client@invalid.test',fromName:'Client',subject:'Re: Old question',text:'Re: Old question',date:new Date().toISOString(),unread:true}]};},body:{accountId:'app',mode:'inbox',repairRecent:true}});assert.equal(later.synced,1);
  const afterLater=await customerThreads(f.db,'a');assert.equal(afterLater.length,2);const original=(await customerThreads(f.db,'a',threads.find(t=>t.email==='client@invalid.test').id))[0];assert.equal(original.messages.length,3);
  const saved=f.db.sqlite.prepare('SELECT sync_query,sync_cursor FROM customer_google_mailboxes WHERE id=?').get('app');assert.equal(saved.sync_query,'app-password:all-mail');assert.match(saved.sync_cursor,/"spam"/);
  await assert.rejects(syncCustomerMailbox({env:f.env,db:f.db,user:f.user,body:{accountId:'app',manual:true},mailboxFetcher:async()=>{
   f.db.sqlite.exec("UPDATE customer_google_mailboxes SET status='disconnected',sync_lease=NULL,sync_lease_until=NULL WHERE id='app'");
   return {folders:{all:{uid:99,uidValidity:'1'}},messages:[]};
  }}),/disconnected during sync/);
  assert.equal(f.db.sqlite.prepare("SELECT sync_cursor FROM customer_google_mailboxes WHERE id='app'").get().sync_cursor,saved.sync_cursor);
 }finally{f.db.sqlite.close();}
});
test('partial app-password sync persists a safe UID cursor and resumes without duplicates',async()=>{
 const f=await fixture();try{
  await addAppMailboxThread(f);
  const date=new Date().toISOString();
  const first={messageId:'<page-one@invalid.test>',externalId:'MAILBOX:All:1:1',fromAddress:'first@invalid.test',fromName:'First',subject:'Paged thread',text:'First page',date,unread:true};
  const second={messageId:'<page-two@invalid.test>',inReplyTo:first.messageId,references:[first.messageId],externalId:'MAILBOX:All:1:2',fromAddress:'second@invalid.test',fromName:'Second',subject:'Paged thread',text:'Second page',date:new Date(Date.now()+1).toISOString(),unread:true};
  let calls=0;
  const fetcher=async(_email,_password,checkpoints)=>{
   calls++;
   if(calls===1){assert.deepEqual(checkpoints,{});return{messages:[first],folders:{all:{uid:1,uidValidity:'1'}},hasMore:true};}
   if(calls===2)assert.deepEqual(checkpoints,{all:{uid:1,uidValidity:'1'}});
   else assert.deepEqual(checkpoints,{all:{uid:2,uidValidity:'1'}});
   return{messages:calls===2?[second]:[],folders:{all:{uid:2,uidValidity:'1'}},hasMore:false};
  };
  const sync=()=>syncCustomerMailbox({env:f.env,db:f.db,user:f.user,mailboxFetcher:fetcher,body:{accountId:'app',manual:true}});
  assert.equal((await sync()).hasMore,true);assert.equal((await sync()).hasMore,false);assert.equal((await sync()).synced,0);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE workspace_id='a'").get().n,3);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_mail_messages WHERE provider_id IN('<page-one@invalid.test>','<page-two@invalid.test>')").get().n,2);
  assert.equal((await customerThreads(f.db,'a')).filter(thread=>thread.subject==='Paged thread').length,1);
 }finally{f.db.sqlite.close();}
});
test('different app-password mailboxes can sync concurrently under independent leases',async()=>{
 const f=await fixture();try{
  const first=await addAppMailboxThread(f);
  const now=new Date().toISOString(),secondEmail='second-app@invalid.test',secondPassword='qrstuvwxyzabcdef';
  const secondCipher=await encryptCredential(secondEmail,secondPassword,f.env.CREDENTIALS_ENCRYPTION_KEY);
  f.db.sqlite.prepare("INSERT INTO customer_google_mailboxes(id,workspace_id,google_sub,email,refresh_ciphertext,access_ciphertext,access_expires_at,granted_scopes,status,connected_at,updated_at,auth_type,app_password_ciphertext) VALUES('app2','a','app-sub-2',?,'','','1970-01-01','app_password','connected',?,?,'app_password',?)").run(secondEmail,now,now,secondCipher);
  let entered=0,active=0,peak=0,release;const both=new Promise(resolve=>{release=resolve;});
  const mailboxFetcher=async()=>{active++;entered++;peak=Math.max(peak,active);if(entered===2)release();await both;active--;return{messages:[],folders:{all:{uid:0,uidValidity:'1'}},hasMore:false};};
  const run=accountId=>syncCustomerMailbox({env:f.env,db:f.db,user:f.user,mailboxFetcher,body:{accountId,manual:true}});
  await Promise.all([run('app'),run('app2')]);
  assert.equal(peak,2);assert.equal(f.db.sqlite.prepare('SELECT COUNT(*) AS n FROM customer_mail_actions').get().n,0);
  assert.equal(f.db.sqlite.prepare("SELECT COUNT(*) AS n FROM customer_google_mailboxes WHERE sync_lease IS NOT NULL").get().n,0);
  assert.ok(first.id);
 }finally{f.db.sqlite.close();}
});
test('foreign mailboxes, automatic scans and overlapping syncs never reach Google',async()=>{
 const f=await fixture();try{await assert.rejects(f.sync({}, {id:'b',workspace_id:'b'}),/not found/);await assert.rejects(f.sync({manual:false}),/explicitly triggered/);assert.equal(f.ctx.calls.length,0);f.db.sqlite.prepare('UPDATE customer_google_mailboxes SET sync_lease_until=?').run(new Date(Date.now()+60000).toISOString());assert.equal((await f.sync()).busy,true);assert.equal(f.ctx.calls.length,0);}finally{f.db.sqlite.close();}
});
test('Trash requires confirmation, the modify grant and ownership; only the Gmail trash endpoint is called',async()=>{
 const f=await fixture();try{
  await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;f.ctx.calls=[];
  await assert.rejects(f.update({id,trashed:true}),/Confirm/);assert.equal(f.ctx.calls.length,0);
  await assert.rejects(updateCustomerThread({env:f.env,db:f.db,user:{workspace_id:'b'},fetcher:f.fetcher,body:{id,trashed:true,confirmation:'TRASH'}}),/not found/);
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET granted_scopes='https://www.googleapis.com/auth/gmail.readonly'");await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'}),/Reconnect/);assert.equal(f.ctx.calls.length,0);
  f.db.sqlite.exec("UPDATE customer_google_mailboxes SET granted_scopes='https://www.googleapis.com/auth/gmail.modify'");await f.update({id,trashed:true,confirmation:'TRASH'});assert.deepEqual(await customerThreads(f.db,'a'),[]);assert.equal(f.ctx.calls.length,1);assert.match(f.ctx.calls[0].url,/\/threads\/t1\/trash$/);assert.equal(f.ctx.calls[0].method,'POST');await f.update({id,trashed:true,confirmation:'TRASH'});assert.equal(f.ctx.calls.length,1);
 }finally{f.db.sqlite.close();}
});
test('unconfirmed Trash stays visible and an explicit idempotent retry can confirm it',async()=>{
 const f=await fixture();try{await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;f.ctx.calls=[];f.ctx.mutation='timeout';await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'}),/may have completed/);assert.equal((await customerThreads(f.db,'a')).length,1);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_mail_actions').get().status,'uncertain');assert.equal(f.ctx.calls.length,1);f.ctx.mutation='';await f.update({id,trashed:true,confirmation:'TRASH'});assert.equal(f.ctx.calls.length,2);assert.equal((await customerThreads(f.db,'a')).length,0);}finally{f.db.sqlite.close();}
});
test('the next explicit sync reconciles an uncertain OAuth Trash action from Gmail labels',async()=>{
 const f=await fixture();try{
  await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;f.ctx.mutation='timeout';
  await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'}),/may have completed/);
  f.ctx.mutation='ok';f.ctx.fullThreads={t1:{id:'t1',messages:[
   {...f.ctx.message('msg1','sender@invalid.test','Original',true,180000),labelIds:['SENT','TRASH']},
   {...f.ctx.message('msg2','client@invalid.test','Reply',false,120000),labelIds:['TRASH']}
  ]}};
  await f.sync();
  assert.deepEqual(await customerThreads(f.db,'a'),[]);
  assert.equal(f.db.sqlite.prepare("SELECT status FROM customer_mail_actions WHERE kind='trash'").get().status,'confirmed');
 }finally{f.db.sqlite.close();}
});
test('OAuth provider rejection leaves the conversation visible and records a definite failure',async()=>{
 const f=await fixture();try{await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;f.ctx.mutation='reject';await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'}),/rejected/);assert.equal((await customerThreads(f.db,'a')).length,1);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_mail_actions').get().status,'failed');}finally{f.db.sqlite.close();}
});
test('app-password Trash uses confirmed IMAP move and only then hides the conversation',async()=>{
 const f=await fixture();try{
  const {id,email,password}=await addAppMailboxThread(f);
  let calls=0;await f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async(actualEmail,secret,ids)=>{calls++;assert.equal(actualEmail,email);assert.equal(secret,password);assert.deepEqual(ids,['<reply-'+id+'@invalid.test>']);return{confirmed:true,moved:1};}});
  assert.equal(calls,1);assert.deepEqual(await customerThreads(f.db,'a'),[]);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_mail_actions').get().status,'confirmed');assert.equal(f.ctx.calls.length,0);
  await f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async()=>{calls++;throw Error('must not repeat');}});assert.equal(calls,1);
 }finally{f.db.sqlite.close();}
});
test('app-password Trash failure stays visible, uncertain results require sync, and missing Trash is explicit',async()=>{
 const f=await fixture();try{
  const {id}=await addAppMailboxThread(f);
  await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async()=>{const error=new Error('provider timeout');error.uncertain=true;throw error;}}),/may have completed/);
  assert.equal((await customerThreads(f.db,'a')).length,1);assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_mail_actions').get().status,'uncertain');
  await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async()=>{assert.fail('uncertain Trash must not be retried');}}),/Sync the mailbox/);
 }finally{f.db.sqlite.close();}
});
test('an IMAP sync confirms an uncertain Trash move from the provider Trash folder',async()=>{
 const f=await fixture();try{
  const {id}=await addAppMailboxThread(f);
  await assert.rejects(f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async()=>{const error=new Error('provider timeout');error.uncertain=true;throw error;}}),/may have completed/);
  const now=new Date().toISOString();
  await syncCustomerMailbox({env:f.env,db:f.db,user:f.user,body:{accountId:'app',manual:true},mailboxFetcher:async()=>({folders:{all:{uid:1,uidValidity:'1'},trash:{uid:2,uidValidity:'1'}},hasMore:false,messages:[{messageId:'<reply-'+id+'@invalid.test>',fromAddress:'client@invalid.test',fromName:'Client',subject:'Thread',text:'Reply',date:now,externalId:'TRASH:1:2',inTrash:true,unread:false}]})});
  assert.equal((await customerThreads(f.db,'a')).length,0);
  assert.equal(f.db.sqlite.prepare('SELECT status FROM customer_mail_actions').get().status,'confirmed');
 }finally{f.db.sqlite.close();}
});
test('bulk Trash reports per-conversation success and partial provider failures',async()=>{
 const f=await fixture();try{
  await f.sync();const now=new Date().toISOString();
  for(const providerId of ['t2','t3'])f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,unread,archived,trashed,starred,inbound_at,updated_at) VALUES(?, 'a','m',?,'client@invalid.test','Client','Thread',0,0,0,0,?,?)").run('local-'+providerId,providerId,now,now);
  f.ctx.rejectThread='t2';
  const result=await trashCustomerThreads({env:f.env,db:f.db,user:f.user,fetcher:f.fetcher,body:{ids:[...((await customerThreads(f.db,'a')).map(thread=>thread.id))],confirmation:'TRASH'}});
  assert.equal(result.deleted,2);assert.equal(result.failed,1);assert.equal(result.results.find(item=>item.id==='local-t2').ok,false);assert.equal((await customerThreads(f.db,'a')).length,1);
 }finally{f.db.sqlite.close();}
});
test('read and archive changes use label modification and preserve local state until Gmail confirms',async()=>{
 const f=await fixture();try{await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;await f.update({id,unread:false,archived:true});const action=f.ctx.calls.at(-1);assert.match(action.url,/\/modify$/);assert.deepEqual(JSON.parse(action.body).removeLabelIds,['UNREAD','INBOX']);const row=(await customerThreads(f.db,'a',id))[0];assert.equal(row.unread,0);assert.equal(row.archived,1);}finally{f.db.sqlite.close();}
});
test('unverified new scopes cannot be started by general production users',async()=>{
 const f=await fixture();try{const now=new Date().toISOString();f.db.sqlite.prepare('INSERT INTO auth_sessions(token_hash,user_id,created_at,expires_at) VALUES(?,?,?,?)').run(await digest('a'.repeat(64)),'a',now,new Date(Date.now()+3600000).toISOString());const env={...f.env,GOOGLE_CLIENT_ID:'unit',GOOGLE_CLIENT_SECRET:'unit',GOOGLE_OAUTH_ORIGIN:'https://sendar.invalid',GOOGLE_MODIFY_REVIEW_EMAIL:'support.sendar@gmail.com'};const r=await customerGoogleOAuth({env,request:new Request('https://sendar.invalid/api/oauth/google/start',{method:'POST',headers:{Origin:'https://sendar.invalid','Content-Type':'application/json',Cookie:'relay_customer='+'a'.repeat(64)},body:'{}'})});assert.equal(r.status,403);assert.equal((await r.json()).code,'REVIEW_TEST_ONLY');}finally{f.db.sqlite.close();}
});

test('bulk Trash does not dispatch work after the request time budget expires',async()=>{
 const f=await fixture();try{let calls=0;const result=await trashCustomerThreads({env:f.env,db:f.db,user:f.user,body:{ids:['one','two'],confirmation:'TRASH'},timeoutMs:0,imapMover:async()=>{calls++;}});assert.equal(calls,0);assert.equal(result.deleted,0);assert.equal(result.failed,2);assert.ok(result.results.every(item=>!item.uncertain&&/time limit/.test(item.error)));}finally{f.db.sqlite.close();}
});

function seedCampaignDelivery(f,{id=crypto.randomUUID(),mailbox='m',recipient='client@invalid.test',status='sent',providerThread='t1',campaign='campaign'}={}){
 const now=new Date(Date.now()-600000).toISOString();
 if(campaign)f.db.sqlite.prepare("INSERT OR IGNORE INTO customer_campaigns(id,workspace_id,status,created_at,updated_at,planned_sends,lead_upper,senders_json,plans_json) VALUES(?,'a','Complete',?,?,1,'z','[]','[]')").run(campaign,now,now);
 f.db.sqlite.prepare("INSERT INTO customer_outbox(id,workspace_id,campaign_id,mailbox_id,sender_hash,recipient,subject,body,request_key,payload_hash,status,created_at,sent_at,provider_thread_id) VALUES(?,'a',?,?,'unit',?,'Original','Scouting plan',?,'unit',?,?,?,?)").run(id,campaign,mailbox,recipient,'campaign:'+id,status,now,status==='sent'?now:null,providerThread);
 return id;
}

test('Replies includes read and unread campaign replies but excludes ordinary mail, unsent campaigns and direct messages',async()=>{
 const f=await fixture();try{await f.sync();seedCampaignDelivery(f);const id=(await customerThreads(f.db,'a'))[0].id;await f.update({id,unread:false});let replies=await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:51});assert.equal(replies.length,1);assert.equal(replies[0].unread,0);assert.equal(replies[0].isCampaignReply,1);
 f.db.sqlite.prepare('UPDATE customer_outbox SET campaign_id=NULL').run();assert.equal((await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:51})).length,0);
 f.db.sqlite.prepare("UPDATE customer_outbox SET campaign_id='campaign',status='failed'").run();assert.equal((await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:51})).length,0);
 f.db.sqlite.prepare("UPDATE customer_outbox SET status='sent',recipient='another@invalid.test'").run();assert.equal((await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:51})).length,0);
 }finally{f.db.sqlite.close();}
});

test('IMAP exact reply headers link a scouting delivery even when the original Sent email was not imported',async()=>{
 const f=await fixture();try{await addAppMailboxThread(f);const delivery=seedCampaignDelivery(f,{mailbox:'app',providerThread:null});const incoming={messageId:'<new-reply@invalid.test>',inReplyTo:'<'+delivery+'@sendar.com.de>',references:[],fromAddress:'client@invalid.test',date:new Date().toISOString(),text:'Interested',subject:'Re: Scouting plan',inInbox:true,unread:false,replyKind:'candidate'};
 await syncCustomerMailbox({env:f.env,db:f.db,user:f.user,body:{accountId:'app',manual:true},mailboxFetcher:async()=>({messages:[incoming],folders:{},hasMore:false})});
 const replies=await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:51});assert.equal(replies.length,1);assert.equal(replies[0].unread,0);assert.equal(f.db.sqlite.prepare('SELECT thread_id FROM customer_outbox WHERE id=?').get(delivery).thread_id,replies[0].id);
 }finally{f.db.sqlite.close();}
});

test('a sync started before confirmed Trash cannot resurrect that conversation',async()=>{
 const f=await fixture();try{const {id}=await addAppMailboxThread(f);let release,entered;const started=new Promise(resolve=>entered=resolve);const gate=new Promise(resolve=>release=resolve);
 const sync=syncCustomerMailbox({env:f.env,db:f.db,user:f.user,body:{accountId:'app',manual:true},mailboxFetcher:async()=>{entered();await gate;return{messages:[{messageId:'<reply-'+id+'@invalid.test>',fromAddress:'client@invalid.test',date:new Date().toISOString(),text:'Old snapshot',inInbox:true}],folders:{}};}});
 await started;await new Promise(resolve=>setTimeout(resolve,5));await f.update({id,trashed:true,confirmation:'TRASH'},{imapMover:async()=>({confirmed:true,moved:1})});release();await sync;assert.equal((await customerThreads(f.db,'a')).length,0);
 }finally{f.db.sqlite.close();}
});

test('Replies filtering happens before the page limit and includes older follow-up replies',async()=>{
 const f=await fixture();try{await f.sync();seedCampaignDelivery(f,{campaign:'follow-up'});f.db.sqlite.prepare("UPDATE customer_campaigns SET plans_json=? WHERE id='follow-up'").run(JSON.stringify({kind:'follow-up',sourceCampaignId:'original'}));const expected=(await customerThreads(f.db,'a'))[0].id;const now=new Date().toISOString();for(let i=0;i<65;i++)f.db.sqlite.prepare("INSERT INTO customer_mail_threads(id,workspace_id,mailbox_id,provider_id,email,name,subject,inbound_at,updated_at) VALUES(?,'a','m',?,'ordinary@invalid.test','Ordinary','Unrelated',?,?)").run('ordinary-'+i,'ordinary-'+i,now,now);const page=await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:1});assert.equal(page.length,1);assert.equal(page[0].id,expected);await f.update({id:expected,unread:true});assert.equal((await customerThreads(f.db,'a',undefined,{replyOnly:true,limit:1}))[0].unread,1);assert.equal((await customerThreads(f.db,'b',undefined,{replyOnly:true,limit:51})).length,0);
 }finally{f.db.sqlite.close();}
});

test('trashing the page-boundary conversation keeps its workspace-scoped pagination cursor usable',async()=>{
 const {customerInboxCursor}=await import('../functions/_lib/customer-gmail-inbox.js');const f=await fixture();try{await f.sync();const id=(await customerThreads(f.db,'a'))[0].id;const before=await customerInboxCursor(f.db,'a',id);await f.update({id,trashed:true,confirmation:'TRASH'});const after=await customerInboxCursor(f.db,'a',id);assert.equal(after.sort_time,before.sort_time);assert.equal((await customerThreads(f.db,'a',undefined,{cursor:after,limit:51})).length,0);assert.equal(await customerInboxCursor(f.db,'b',id),null);}finally{f.db.sqlite.close();}
});
