import test from 'node:test';import assert from 'node:assert/strict';
import {fetchAccountMail,fetchCustomerMailbox,fetchGmailConversation,moveCustomerMailboxThreadToTrash} from '../functions/_lib/gmail.js';
import {runSyncPool} from '../design/mail-dash-builder/src/lib/sync-pool.ts';
import {mergeConversation} from './conversations.mjs';
import {createTestDb} from '../scripts/test-d1.mjs';
import {onRequest} from '../functions/api/[[path]].js';
function mail(uid,from='lead@invalid.test',body='Reply',threadId='555'){return {uid,threadId,envelope:{messageId:'<m'+uid+'@invalid.test>'},flags:new Set(),source:Buffer.from(`From: ${from}\r\nTo: sender@invalid.test\r\nDate: Thu, 19 Nov 2026 12:00:00 +0000\r\nSubject: Client discussion\r\nMessage-ID: <m${uid}@invalid.test>\r\n\r\n${body}`)};}
function fakeClient(boxes,folders=[{path:'Sent',specialUse:'\\Sent'},{path:'All',specialUse:'\\All'}]){const calls={connect:0,logout:0,fetch:0,search:[],folders:[],moves:[]};let path='INBOX';return {calls,mailbox:null,async connect(){calls.connect++;},async logout(){calls.logout++;},async list(){return folders;},async getMailboxLock(p){path=p;calls.folders.push(p);const items=boxes[p]||[];this.mailbox={exists:items.length,uidValidity:1n,uidNext:(items.at(-1)?.uid || 0)+1};return{release(){}};},async search(query){calls.search.push(query);return (boxes[path]||[]).filter(m=>{if(query.threadId && m.threadId!==query.threadId)return false;if(query.header && !m.source.toString().includes(query.header['Message-ID']))return false;if(query.or && !query.or.some(q=>q.header?m.source.toString().includes(q.header['Message-ID']):/From: (mailer-daemon|postmaster)@/.test(m.source.toString())))return false;if(query.uid){const [a,b]=query.uid.split(':').map(Number);if(m.uid<a || m.uid>b)return false;}return true;}).map(m=>m.uid);},async fetchAll(range,q,options){calls.fetch++;const items=boxes[path]||[];const nums=range.includes(':')?(()=>{const [a,b]=range.split(':').map(Number);return options?.uid?items.filter(m=>m.uid>=a&&m.uid<=b).map(m=>m.uid):items.slice(a-1,b).map(m=>m.uid);})():range.split(',').map(Number);return items.filter(m=>nums.includes(m.uid));},async fetchOne(uid){return (boxes[path]||[]).find(m=>m.uid===uid);}};}
const checkpoints={inbox:{uid:0},bounces:{uid:0},sent:{uid:0}};
test('manual sync pool processes 800 accounts with at most 100 in flight and no repeats',async()=>{let active=0,peak=0;const seen=new Set();await runSyncPool(Array.from({length:800},(_,i)=>i),async id=>{active++;peak=Math.max(peak,active);assert.ok(!seen.has(id));seen.add(id);await Promise.resolve();active--;});assert.equal(peak,100);assert.equal(seen.size,800);});
test('fast reply sync uses one login and does not open Sent unless requested',async()=>{const client=fakeClient({INBOX:[mail(1)],Sent:[mail(2,'sender@invalid.test')]});const data=await fetchAccountMail('sender@invalid.test','local-only',checkpoints,{client});assert.equal(data.incoming.messages.length,1);assert.equal(client.calls.connect,1);assert.equal(client.calls.logout,1);assert.ok(!client.calls.folders.includes('Sent'));const full=fakeClient({INBOX:[mail(1)],Sent:[mail(2,'sender@invalid.test')]});await fetchAccountMail('sender@invalid.test','local-only',checkpoints,{client:full,includeSent:true});assert.ok(full.calls.folders.includes('Sent'));assert.equal(full.calls.connect,1);});
test('unchanged mailbox skips searches and body downloads',async()=>{const client=fakeClient({INBOX:[mail(4)]});await fetchAccountMail('sender@invalid.test','local-only',{...checkpoints,inbox:{uid:4,uidValidity:'1'},bounces:{uid:4,uidValidity:'1'}},{client});assert.equal(client.calls.fetch,0);assert.equal(client.calls.search.length,0);});
test('bounce reports already downloaded with Inbox are reused',async()=>{const client=fakeClient({INBOX:[mail(1,'mailer-daemon@googlemail.com')]});const data=await fetchAccountMail('sender@invalid.test','local-only',checkpoints,{client});assert.equal(data.bounceInbox.messages.length,1);assert.equal(client.calls.fetch,1);});
test('Gmail conversation includes incoming and mobile-sent messages, skips unchanged bodies, and pages older history',async()=>{const all=[mail(1,'sender@invalid.test','First'),mail(2,'lead@invalid.test','Client reply'),mail(3,'sender@invalid.test','Reply from mobile')];const client=fakeClient({All:all});const data=await fetchGmailConversation('sender@invalid.test','local-only',{messageId:'<m2@invalid.test>'},{client});assert.equal(data.messages.length,3);assert.equal(data.messages[2].text.trim(),'Reply from mobile');assert.equal(data.providerThreadId,'555');const unchanged=fakeClient({All:all});await fetchGmailConversation('sender@invalid.test','local-only',{providerThreadId:'555',afterUid:3,uidValidity:'1'},{client:unchanged});assert.equal(unchanged.calls.fetch,0);const big=Array.from({length:205},(_,i)=>mail(i+1));const first=await fetchGmailConversation('sender@invalid.test','local-only',{providerThreadId:'555'},{client:fakeClient({All:big})});assert.equal(first.messages.length,100);assert.equal(first.beforeUid,106);const older=await fetchGmailConversation('sender@invalid.test','local-only',{providerThreadId:'555',beforeUid:106,uidValidity:'1'},{client:fakeClient({All:big})});assert.equal(older.messages.length,100);assert.equal(older.beforeUid,6);});
test('conversation import preserves chronology, sender identities and duplicate protection',async()=>{const db=createTestDb(),s=db.sqlite;try{s.exec("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test','2026-01-01');INSERT INTO threads(id,name,email,subject,account_id) VALUES('t','Client','lead@invalid.test','Client discussion','a')");const messages=[{fromAddress:'sender@invalid.test',text:'First',date:'2026-11-18T10:00:00Z',messageId:'<first>',externalId:'all:1'},{fromAddress:'lead@invalid.test',text:'Reply',date:'2026-11-19T12:00:00Z',messageId:'<reply>',externalId:'all:2'},{fromAddress:'sender@invalid.test',text:'Mobile answer',date:'2026-11-19T13:00:00Z',messageId:'<mobile>',externalId:'all:3'}];assert.equal((await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},messages)).imported,3);assert.equal((await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},messages)).imported,0);assert.deepEqual(s.prepare("SELECT direction FROM messages WHERE thread_id='t' ORDER BY time").all().map(m=>m.direction),['out','in','out']);assert.equal(s.prepare("SELECT status FROM threads WHERE id='t'").get().status,'Replied');}finally{s.close();}});
test('manual sync lease rejects overlapping work and releases after an empty account',async()=>{const db=createTestDb();try{db.sqlite.exec("INSERT INTO accounts(id,email,created_at,connection,credential_ciphertext,sync_lease_token,sync_lease_until) VALUES('a','sender@invalid.test','2026-01-01','Connected','local-only','other','2999-01-01')");const request=()=>new Request('http://localhost/api/mail/sync',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({accountId:'a',manual:true})});let response=await onRequest({request:request(),env:{DB:db}});assert.equal((await response.json()).busy,true);db.sqlite.exec("UPDATE accounts SET sync_lease_until='2000-01-01'");response=await onRequest({request:request(),env:{DB:db}});assert.equal(response.status,200);assert.equal(db.sqlite.prepare("SELECT sync_lease_token FROM accounts WHERE id='a'").get().sync_lease_token,null);}finally{db.sqlite.close();}});
test('notifications paginate and can be marked read without changing account health',async()=>{const db=createTestDb();try{db.sqlite.exec("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test','2026-01-01')");for(let i=0;i<51;i++)db.sqlite.prepare("INSERT INTO account_health_events(id,account_id,status,message,created_at) VALUES(?,'a','Warning','Temporary limit','2026-11-19T12:00:00Z')").run('e'+String(i).padStart(3,'0'));let response=await onRequest({request:new Request('http://localhost/api/notifications'),env:{DB:db}});let data=await response.json();assert.equal(data.events.length,50);response=await onRequest({request:new Request('http://localhost/api/notifications?before='+data.nextCursor),env:{DB:db}});assert.equal((await response.json()).events.length,1);response=await onRequest({request:new Request('http://localhost/api/account/health/read',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({eventId:'e000'})}),env:{DB:db}});assert.equal(response.status,200);assert.ok(db.sqlite.prepare("SELECT read_at FROM account_health_events WHERE id='e000'").get().read_at);}finally{db.sqlite.close();}});

test('notification deletion hides feed entries while preserving restricted account health',async()=>{const db=createTestDb();try{db.sqlite.exec("INSERT INTO accounts(id,email,created_at,health_status) VALUES('a','sender@invalid.test','2026-01-01','Restricted');INSERT INTO account_health_events(id,account_id,status,message,created_at) VALUES('e','a','Restricted','Provider restriction','2026-11-19T12:00:00Z');INSERT INTO account_health_events(id,account_id,status,message,created_at,read_at) VALUES('read','a','Warning','Old warning','2026-11-18T12:00:00Z','2026-11-19T12:00:00Z')");const post=path=>onRequest({request:new Request('http://localhost/api/'+path,{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({eventId:'e'})}),env:{DB:db}});assert.equal((await post('notifications/delete')).status,200);const feed=await onRequest({request:new Request('http://localhost/api/notifications'),env:{DB:db}});assert.deepEqual((await feed.json()).events.map(e=>e.id),['read']);assert.equal((await post('notifications/delete-read')).status,200);assert.equal(db.sqlite.prepare("SELECT health_status FROM accounts WHERE id='a'").get().health_status,'Restricted');assert.equal(db.sqlite.prepare('SELECT COUNT(*) AS n FROM account_health_events WHERE deleted_at IS NULL').get().n,0);}finally{db.sqlite.close();}});
import {fetchAccountMail as reconnectMail} from '../functions/_lib/gmail.js';
test('a dropped read session reconnects once and an unchanged second session finishes cleanly',async()=>{const good=fakeClient({INBOX:[mail(1)]});let reconnects=0;const bad=fakeClient({INBOX:[mail(1)]});bad.getMailboxLock=async()=>{const e=new Error('Connection not available');e.code='NoConnection';throw e;};const result=await reconnectMail('sender@invalid.test','local-only',checkpoints,{client:bad,createClient:()=>{reconnects++;return good;},retryDelayMs:0});assert.equal(reconnects,1);assert.equal(result.incoming.messages.length,1);assert.equal(result.inboxError,null);assert.equal(result.bounceError,null);});
test('authentication failures do not trigger a reconnect loop',async()=>{const client=fakeClient({});let connects=0;client.connect=async()=>{connects++;const e=new Error('Credentials rejected');e.code='AUTHENTICATIONFAILED';throw e;};const result=await reconnectMail('sender@invalid.test','local-only',checkpoints,{client,createClient:()=>{throw Error('Unexpected reconnect');},retryDelayMs:0});assert.equal(connects,1);assert.equal(result.inboxError.code,'AUTHENTICATIONFAILED');});

test('mobile Sent reply clears unread, old Sent replay cannot hide a newer inbound, and read flags are respected',async()=>{const {applyIncomingState,applySentState}=await import('./thread-state.mjs');const db=createTestDb(),s=db.sqlite;try{s.exec("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test','2026-01-01');INSERT INTO threads(id,name,email,subject,account_id,unread,status) VALUES('t','Client','lead@invalid.test','Discussion','a',1,'Needs reply');INSERT INTO messages(id,thread_id,direction,body,time) VALUES('in','t','in','Question','2026-11-23T10:00:00Z');");await applySentState(db,'t','2026-11-23T11:00:00Z');assert.equal(s.prepare("SELECT unread FROM threads WHERE id='t'").get().unread,0);s.exec("UPDATE threads SET unread=1,status='Needs reply' WHERE id='t'");await applySentState(db,'t','2026-11-23T11:00:00Z');assert.equal(s.prepare("SELECT unread FROM threads WHERE id='t'").get().unread,0);s.exec("INSERT INTO messages(id,thread_id,direction,body,time) VALUES('new','t','in','Another question','2026-11-23T12:00:00Z');UPDATE threads SET unread=1,status='Needs reply' WHERE id='t'");await applySentState(db,'t','2026-11-23T11:00:00Z');assert.equal(s.prepare("SELECT unread FROM threads WHERE id='t'").get().unread,1);await applyIncomingState(db,'t',{date:'2026-11-23T12:00:00Z',unread:false});assert.equal(s.prepare("SELECT unread FROM threads WHERE id='t'").get().unread,0);s.exec("INSERT INTO messages(id,thread_id,direction,body,time) VALUES('sent','t','out','Mobile answer','2026-11-23T13:00:00Z');UPDATE threads SET unread=0,status='Replied' WHERE id='t'");await applyIncomingState(db,'t',{date:'2026-11-23T12:00:00Z',unread:true});assert.equal(s.prepare("SELECT status FROM threads WHERE id='t'").get().status,'Replied');}finally{s.close();}});

test('direct Gmail conversation recovers mobile reply missed by newest-25 Sent scan and ignores later unconfirmed draft',async()=>{const db=createTestDb(),s=db.sqlite;try{s.exec("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test','2026-01-01');INSERT INTO threads(id,name,email,subject,account_id,unread,status) VALUES('t','Client','lead@invalid.test','Discussion','a',1,'Needs reply');INSERT INTO messages(id,thread_id,direction,body,time,message_id,send_state) VALUES('old','t','in','Question','2026-11-19T12:00:00.000Z','<m1@invalid.test>','received'),('draft','t','out','Unconfirmed attempt','2026-11-19T15:00:00.000Z','<draft>','uncertain');");const mobile=mail(2,'sender@invalid.test','Mobile answer');mobile.source=Buffer.from(mobile.source.toString().replace('12:00:00','13:00:00'));const sent=Array.from({length:26},(_,i)=>i===0?mobile:mail(i+10,'sender@invalid.test','Other email','other'));const scanned=await fetchAccountMail('sender@invalid.test','test-only',checkpoints,{includeSent:true,client:fakeClient({INBOX:[],Sent:sent})});assert.equal(scanned.sent.messages.some(m=>m.messageId==='<m2@invalid.test>'),false);const history=await fetchGmailConversation('sender@invalid.test','test-only',{providerThreadId:'555',afterUid:0},{client:fakeClient({All:[mail(1),mobile]})});await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},history.messages);assert.equal(s.prepare("SELECT unread FROM threads WHERE id='t'").get().unread,0);assert.equal(s.prepare("SELECT send_state FROM messages WHERE id='draft'").get().send_state,'uncertain');s.exec("UPDATE messages SET message_id='<m2@invalid.test>',send_state='uncertain' WHERE direction='out' AND id<>'draft'");await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},history.messages);assert.equal(s.prepare("SELECT send_state FROM messages WHERE message_id='<m2@invalid.test>'").get().send_state,'sent');}finally{s.close();}});

test('100-message conversation batches respect D1 bindings, deduplicate within a batch, and avoid per-message round trips',async()=>{const db=createTestDb(),s=db.sqlite;try{s.exec("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test','2026-01-01');INSERT INTO threads(id,name,email,subject,account_id) VALUES('t','Client','lead@invalid.test','Discussion','a')");let calls=0;const prepare=db.prepare,batch=db.batch;const wrap=st=>({...st,bind:(...args)=>wrap(st.bind(...args)),first:async()=>{calls++;return st.first();},all:async()=>{calls++;return st.all();},run:async()=>{calls++;return st.run();}});db.prepare=sql=>wrap(prepare(sql));db.batch=async statements=>{calls++;return batch(statements);};const messages=Array.from({length:100},(_,i)=>({fromAddress:i%2?'sender@invalid.test':'lead@invalid.test',text:'Body',date:new Date(Date.UTC(2026,10,23,10,i)).toISOString(),messageId:`<batch-${i}>`,externalId:'all:'+i,unread:true}));const first=await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},[...messages,messages.at(-1)]);assert.equal(first.imported,100);assert.ok(calls<=5);calls=0;assert.equal((await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},messages)).imported,0);assert.ok(calls<=4);assert.equal(s.prepare('SELECT COUNT(*) n FROM messages').get().n,100);}finally{s.close();}});

test('external message deduplication uses the existing partial index instead of scanning messages',()=>{const db=createTestDb();try{const query="SELECT id,thread_id FROM messages WHERE external_id<>'' AND external_id=?";const plan=db.sqlite.prepare('EXPLAIN QUERY PLAN '+query).all('account:INBOX:1:1').map(row=>row.detail).join(' ');assert.match(plan,/SEARCH messages USING INDEX idx_messages_external_id/);assert.doesNotMatch(plan,/SCAN messages/);}finally{db.sqlite.close();}});

test('customer sync recovers Inbox replies beyond the existing All Mail cursor and deduplicates folders',async()=>{
 const shared=mail(8);
 const client=fakeClient({INBOX:[shared,mail(9)],All:[shared,mail(10,'sender@invalid.test')]});
 const result=await fetchCustomerMailbox('sender@invalid.test','local-only',{all:{uid:7,uidValidity:'1'}},{client,includeSpam:false});
 assert.deepEqual(result.messages.map(message=>message.messageId).sort(),['<m10@invalid.test>','<m8@invalid.test>','<m9@invalid.test>']);
 assert.equal(result.messages.find(message=>message.messageId==='<m8@invalid.test>').inInbox,true);
 assert.deepEqual(result.folders,{inbox:{uid:9,uidValidity:'1'},all:{uid:10,uidValidity:'1'},sent:{uid:0,uidValidity:'1'}});
 const next=await fetchCustomerMailbox('sender@invalid.test','local-only',result.folders,{client,includeSpam:false});
 assert.equal(next.messages.length,0);
 const arrived=mail(11);
 const afterArrival=await fetchCustomerMailbox('sender@invalid.test','local-only',result.folders,{client:fakeClient({INBOX:[shared,mail(9),arrived],All:[shared,mail(10,'sender@invalid.test'),arrived]}),includeSpam:false});
 assert.ok(afterArrival.messages.some(message=>message.messageId==='<m11@invalid.test>'));
});

test('customer IMAP sync covers Inbox, All Mail, Sent, Spam and Trash with folder-local cursors',async()=>{
 const incoming=mail(1),sent=mail(2,'sender@invalid.test','Mobile reply'),spam=mail(3),trashed=mail(4);
 const folders=[{path:'INBOX',specialUse:'\\Inbox'},{path:'All',specialUse:'\\All'},{path:'Sent',specialUse:'\\Sent'},{path:'Spam',specialUse:'\\Junk'},{path:'Trash',specialUse:'\\Trash'}];
 const client=fakeClient({INBOX:[incoming],All:[incoming,sent],Sent:[sent],Spam:[spam],Trash:[trashed]},folders);
 const result=await fetchCustomerMailbox('sender@invalid.test','local-only',{}, {client,includeSpam:true});
 assert.deepEqual(Object.keys(result.folders).sort(),['all','inbox','sent','spam','trash']);
 assert.deepEqual(client.calls.folders.sort(),['All','INBOX','Sent','Spam','Trash'].sort());
 assert.equal(result.messages.length,4);
 assert.equal(result.messages.find(message=>message.messageId==='<m2@invalid.test>').fromAddress,'sender@invalid.test');
 assert.equal(result.messages.find(message=>message.messageId==='<m1@invalid.test>').inInbox,true);
 assert.equal(result.messages.find(message=>message.messageId==='<m4@invalid.test>').inTrash,true);
});

test('manual customer sync recovers a recent reply behind an advanced Inbox cursor',async()=>{
 const inbox=mail(9);
 inbox.internalDate=new Date('2026-12-12T09:11:00.000Z');
 inbox.source=Buffer.from(inbox.source.toString().replace('Subject: Client discussion\r\n','In-Reply-To: <campaign@invalid.test>\r\n'));
 const client=fakeClient({INBOX:[inbox],All:[inbox]});
 const saved={inbox:{uid:9,uidValidity:'1'},all:{uid:9,uidValidity:'1'}};
 const incremental=await fetchCustomerMailbox('sender@invalid.test','local-only',saved,{client,includeSpam:false});
 assert.equal(incremental.messages.length,0);
 const repaired=await fetchCustomerMailbox('sender@invalid.test','local-only',saved,{client,includeSpam:false,repairRecent:true});
 assert.deepEqual(repaired.messages.map(message=>message.messageId),['<m9@invalid.test>']);
 assert.equal(repaired.messages[0].inInbox,true);
 assert.equal(repaired.messages[0].subject,'No subject');
 assert.equal(repaired.messages[0].date,'2026-12-12T09:11:00.000Z');
 assert.equal(repaired.messages[0].inReplyTo,'<campaign@invalid.test>');
 assert.deepEqual(repaired.folders,{...saved,sent:{uid:0,uidValidity:'1'}});
});

test('an IMAP fetch that omits an earlier UID does not advance past the uninspected message',async()=>{
 const first=mail(8),second=mail(9),third=mail(10);
 const client=fakeClient({INBOX:[first,second,third],All:[first,second,third]});
 const fetchAll=client.fetchAll.bind(client);
 client.fetchAll=async(...args)=>{const items=await fetchAll(...args);return items.filter(item=>item.uid!==9);};
 const result=await fetchCustomerMailbox('sender@invalid.test','local-only',{inbox:{uid:8,uidValidity:'1'},all:{uid:8,uidValidity:'1'}},{client,includeSpam:false});
 assert.equal(result.folders.inbox.uid,8);
 assert.equal(result.folders.all.uid,8);
 assert.equal(result.hasMore,true);
});

test('app-password Trash moves every stored conversation message into the provider Trash folder',async()=>{
 const client=fakeClient({All:[mail(1),mail(2)]},[{path:'All',specialUse:'\\All'},{path:'[Gmail]/Trash',specialUse:'\\Trash'}]);
 client.messageMove=async(range,destination,options)=>{client.calls.moves.push({range,destination,options});return{uidMap:new Map([[1,101],[2,102]])};};
 const result=await moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>','<m2@invalid.test>'],{client});
 assert.deepEqual(result,{confirmed:true,moved:2});assert.deepEqual(client.calls.moves,[{range:'1,2',destination:'[Gmail]/Trash',options:{uid:true}}]);
});

test('app-password Trash fails explicitly when the provider has no Trash folder',async()=>{
 const client=fakeClient({All:[mail(1)]});
 await assert.rejects(moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>'],{client}),/Trash folder is unavailable/);
 assert.equal(client.calls.moves.length,0);
});

test('Trash closes a stalled connection and returns a definite failure before dispatch',async()=>{
 const client=fakeClient({});let closed=0;client.connect=()=>new Promise(()=>{});client.close=()=>{closed++;};
 await assert.rejects(moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>'],{client,timeoutMs:15}),e=>e.uncertain===false&&/too long/.test(e.message));
 assert.ok(closed>0);assert.equal(client.calls.moves.length,0);
});

test('Trash timeout after MOVE is uncertain and does not wait for a hung logout',async()=>{
 const client=fakeClient({All:[mail(1)]},[{path:'All',specialUse:'\\All'},{path:'Trash',specialUse:'\\Trash'}]);let closed=0;client.close=()=>{closed++;};client.messageMove=()=>new Promise(()=>{});client.logout=()=>new Promise(()=>{});
 await assert.rejects(moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>'],{client,timeoutMs:15}),e=>e.uncertain===true&&/Sync.*check/.test(e.message));assert.ok(closed>0);
});

test('confirmed Trash closes immediately without waiting for logout',async()=>{
 const client=fakeClient({All:[mail(1)]},[{path:'All',specialUse:'\\All'},{path:'Trash',specialUse:'\\Trash'}]);let closed=0;client.close=()=>{closed++;};client.messageMove=async()=>({uidMap:new Map([[1,2]])});client.logout=()=>new Promise(()=>{});
 const result=await moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>'],{client,timeoutMs:50});assert.equal(result.confirmed,true);assert.ok(closed>0);
});

test('Gmail thread lookup handles Spam and already-trashed messages without per-message searches',async()=>{
 const boxes={All:[mail(1)],Spam:[mail(2)],Trash:[mail(3)]};const client=fakeClient(boxes,[{path:'All',specialUse:'\\All'},{path:'Spam',specialUse:'\\Junk'},{path:'Trash',specialUse:'\\Trash'}]);
 client.messageMove=async(range,destination)=>{client.calls.moves.push({range,destination});return{uidMap:new Map()};};
 const result=await moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['missing-rfc-id'],{client,providerThreadId:'555'});assert.equal(result.moved,2);assert.equal(client.calls.search.length,2);assert.ok(client.calls.search.every(query=>query.threadId==='555'));assert.equal(client.calls.connect,1);
});

test('retrying an already-trashed Gmail conversation confirms it without another MOVE',async()=>{
 const client=fakeClient({All:[],Trash:[mail(1)]},[{path:'All',specialUse:'\\All'},{path:'Trash',specialUse:'\\Trash'}]);client.messageMove=()=>assert.fail('already-trashed messages must not move again');
 const result=await moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',[],{client,providerThreadId:'555'});assert.deepEqual(result,{confirmed:true,moved:0});
});

test('stored IDs split between All Mail and Trash are idempotent',async()=>{
 const client=fakeClient({All:[mail(1)],Trash:[mail(2)]},[{path:'All',specialUse:'\\All'},{path:'Trash',specialUse:'\\Trash'}]);client.messageMove=async(range,destination)=>{client.calls.moves.push({range,destination});return{uidMap:new Map()};};
 const result=await moveCustomerMailboxThreadToTrash('sender@invalid.test','local-only',['<m1@invalid.test>','<m2@invalid.test>'],{client});assert.equal(result.moved,1);assert.equal(client.calls.moves.length,1);
});

test('bulk trash session reuses one Gmail authentication for multiple conversations',async()=>{
 const {createCustomerMailboxTrashSession}=await import('../functions/_lib/gmail.js');const client=fakeClient({All:[mail(1,'one@invalid.test','Reply','555'),mail(2,'two@invalid.test','Reply','777')]},[{path:'All',specialUse:'\\All'},{path:'Trash',specialUse:'\\Trash'}]);let lists=0;const list=client.list;client.list=async()=>{lists++;return list();};client.messageMove=async()=>({uidMap:new Map()});const session=createCustomerMailboxTrashSession('sender@invalid.test','local-only',{client});try{assert.equal((await session.move([],{providerThreadId:'555'})).moved,1);assert.equal((await session.move([],{providerThreadId:'777'})).moved,1);assert.equal(client.calls.connect,1);assert.equal(lists,1);assert.equal(client.calls.search.length,2);}finally{session.close();}
});
