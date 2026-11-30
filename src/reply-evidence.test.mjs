import test from 'node:test';
import assert from 'node:assert/strict';
import {simpleParser} from 'mailparser';
import {classifyIncomingReply} from './reply-classification.mjs';
import {mergeConversation} from './conversations.mjs';
import {createTestDb} from '../scripts/test-d1.mjs';
import {loadEngagementAnalytics} from '../functions/_lib/engagement.js';

test('MIME headers distinguish ordinary replies from auto-replies, reports and mailing-list traffic',async()=>{
 for(const [extra,subject,from,expected] of [
  ['','Re: Proposal','lead@invalid.test','candidate'],
  ['Auto-Submitted: no\r\n','Re: Proposal','lead@invalid.test','candidate'],
  ['Auto-Submitted: auto-replied\r\n','Re: Proposal','lead@invalid.test','automatic'],
  ['Auto-Submitted: auto-generated\r\n','Re: Proposal','lead@invalid.test','automatic'],
  ['Precedence: bulk\r\n','Re: Proposal','lead@invalid.test','automatic'],
  ['List-ID: <list.invalid.test>\r\n','Re: Proposal','lead@invalid.test','automatic'],
  ['Content-Type: multipart/report; report-type=delivery-status; boundary=x\r\n','Status','lead@invalid.test','system'],
  ['','Delivery failed','mailer-daemon@invalid.test','system'],
  ['','Automatic reply: Proposal','lead@invalid.test','automatic']
 ]){const parsed=await simpleParser(`From: ${from}\r\nTo: sender@invalid.test\r\nSubject: ${subject}\r\nMessage-ID: <test@invalid.test>\r\n${extra}\r\nThank you`);assert.equal(classifyIncomingReply(parsed),expected);}
 assert.equal(classifyIncomingReply({}), 'unverified');
});
function fixture(){
 const db=createTestDb(),s=db.sqlite,stamp='2026-11-30T10:00:00.000Z';
 s.prepare("INSERT INTO accounts(id,email,created_at) VALUES('a','sender@invalid.test',?),('b','other@invalid.test',?)").run(stamp,stamp);
 s.prepare("INSERT INTO templates(id,name,body,subject,created_at) VALUES('p','Plan','Body','Subject',?)").run(stamp);
 s.prepare("INSERT INTO leads(id,email,created_at) VALUES('l','lead@invalid.test',?)").run(stamp);
 for(const id of ['c1','c2'])s.prepare("INSERT INTO campaigns(id,name,template_id,status,created_at,allocation_json) VALUES(?,?,'p','Sending',?,'[]')").run(id,id,stamp);
 for(const [id,campaign,date] of [['d1','c1',stamp],['d2','c2','2026-11-30T11:00:00.000Z']]){s.prepare("INSERT INTO campaign_deliveries(id,campaign_id,account_id,lead_id,batch_no,day_no,created_at) VALUES(?,?,'a','l',1,1,?)").run(id,campaign,stamp);s.prepare("UPDATE campaign_deliveries SET status='sent',sent_at=? WHERE id=?").run(date,id);}
 s.exec("INSERT INTO threads(id,name,email,subject,account_id) VALUES('t','Lead','lead@invalid.test','Discussion','a'),('wrong','Lead','lead@invalid.test','Discussion','b')");
 const insert=(id,{kind='candidate',sender='lead@invalid.test',thread='t',reply='<d1@relay-mail-dashboard.pages.dev>',refs=[],time='2026-11-30T12:00:00.000Z',direction='in'}={})=>s.prepare('INSERT INTO messages(id,thread_id,direction,body,time,message_id,in_reply_to,references_json,sender_email,reply_kind) VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,thread,direction,'Reply',time,`<${id}@invalid.test>`,reply,JSON.stringify(refs),sender,kind);
 return {db,s,insert};
}
test('matched reply rate uses exact campaign headers, correct mailbox/recipient and unique replied sends',async()=>{
 const {db,s,insert}=fixture();try{
  insert('auto',{kind:'automatic'});insert('dsn',{kind:'system'});insert('old',{time:'2026-11-30T09:00:00.000Z'});insert('forward',{sender:'third-party@invalid.test'});insert('wrong-box',{thread:'wrong'});insert('subject-only',{reply:''});insert('own-mobile',{direction:'out'});
  assert.equal((await loadEngagementAnalytics(db,{all:true})).replies,0);
  insert('first');insert('second');assert.equal((await loadEngagementAnalytics(db,{campaignId:'c1'})).replies,1);
  insert('later-campaign',{reply:'<d2@relay-mail-dashboard.pages.dev>',refs:['<d1@relay-mail-dashboard.pages.dev>']});assert.equal((await loadEngagementAnalytics(db,{campaignId:'c2'})).replies,1);
  assert.equal(s.prepare("SELECT delivery_id FROM campaign_reply_evidence WHERE message_id='later-campaign'").get().delivery_id,'d2');
  assert.equal((await loadEngagementAnalytics(db,{all:true})).plans[0].replies,2);
  s.prepare("INSERT INTO delivery_bounces(delivery_id,campaign_id,received_at,code,external_id) VALUES('d1','c1','2026-11-30T13:00:00.000Z','550','bounce')").run();
  const metrics=await loadEngagementAnalytics(db,{all:true});assert.equal(metrics.replies,1);assert.equal(metrics.delivered,1);
 }finally{s.close();}
});
test('legacy replies remain unverified until conversation recheck; corrections remove evidence and uncertainty waits for confirmation',async()=>{
 const {db,s,insert}=fixture();try{
  insert('legacy',{kind:'unverified'});assert.equal((await loadEngagementAnalytics(db,{campaignId:'c1'})).replies,0);assert.equal((await loadEngagementAnalytics(db,{campaignId:'c1'})).legacyReplies,1);
  const m={fromAddress:'lead@invalid.test',text:'Reply',date:'2026-11-30T12:00:00.000Z',messageId:'<legacy@invalid.test>',externalId:'all:1',inReplyTo:'<d1@relay-mail-dashboard.pages.dev>',replyKind:'candidate',unread:true};
  await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},[m]);assert.equal((await loadEngagementAnalytics(db,{campaignId:'c1'})).replies,1);
  await mergeConversation(db,{id:'t'},{id:'a',email:'sender@invalid.test'},[{...m,replyKind:'automatic'}]);assert.equal((await loadEngagementAnalytics(db,{campaignId:'c1'})).replies,0);
  s.exec("UPDATE campaign_deliveries SET status='uncertain' WHERE id='d2'");insert('uncertain',{reply:'<d2@relay-mail-dashboard.pages.dev>'});assert.equal((await loadEngagementAnalytics(db,{campaignId:'c2'})).replies,0);
  s.exec("UPDATE campaign_deliveries SET status='sent' WHERE id='d2'");assert.equal((await loadEngagementAnalytics(db,{campaignId:'c2'})).replies,1);
  const plan=s.prepare('EXPLAIN QUERY PLAN SELECT delivery_id FROM campaign_reply_evidence WHERE campaign_id=?').all('c1').map(x=>x.detail).join(' ');assert.match(plan,/reply_evidence_campaign/);
 }finally{s.close();}
});
