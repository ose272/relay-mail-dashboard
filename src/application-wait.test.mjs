import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {createTestDb} from '../scripts/test-d1.mjs';
import {seedSenderQueue,claimReadyDeliverySql,selectReadyDelivery} from './ready-senders.mjs';

function populate(s){
 const stamp=new Date().toISOString();
 s.prepare("INSERT INTO templates(id,name,subject,body,created_at) VALUES('p','Plan','','Body',?)").run(stamp);
 s.prepare("INSERT INTO campaigns(id,name,template_id,status,created_at,allocation_json,planned_sends,pending_count) VALUES('c','Direct send','p','Sending',?,'[]',10,10)").run(stamp);
 for(const id of ['free','provider','message','quota','paused']){
  s.prepare("INSERT INTO accounts(id,email,cap,created_at,connection,credential_ciphertext,smtp_verified_at) VALUES(?,?,1,?,'Connected','synthetic',?)").run(id,id+'@invalid.test',stamp,stamp);
  for(let i=1;i<=2;i++){const d=id+i;s.prepare('INSERT INTO leads(id,email,created_at) VALUES(?,?,?)').run(d,d+'@invalid.test',stamp);s.prepare("INSERT INTO campaign_deliveries(id,campaign_id,account_id,lead_id,batch_no,day_no,created_at) VALUES(?,'c',?,?,1,99,?)").run(d,id,d,stamp);}
 }
 return stamp;
}
test('future allocation days no longer delay free accounts; atomic quota and retry restrictions still apply',async()=>{
 const db=createTestDb(),s=db.sqlite;try{
  const now=populate(s),provider=new Date(Date.now()+3600000).toISOString(),retry=new Date(Date.now()+7200000).toISOString();
  s.prepare("UPDATE accounts SET send_retry_after=? WHERE id='provider'").run(provider);
  s.prepare("UPDATE campaign_deliveries SET retry_after=? WHERE id='message1'").run(retry);
  s.prepare("UPDATE campaign_deliveries SET status='uncertain',started_at=? WHERE id='quota1'").run(now);
  s.exec("UPDATE accounts SET paused=1 WHERE id='paused'");await seedSenderQueue(db,'c');
  const candidate=await selectReadyDelivery(db,{campaignId:'c',nowIso:now});assert.equal(candidate.id,'free1');
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'provider1',now).changes,0);
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'message1',now).changes,0);
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'quota2',now).changes,0);
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'paused1',now).changes,0);
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'free1',now).changes,1);
  s.prepare("UPDATE campaign_deliveries SET status='sent',sent_at=? WHERE id='free1'").run(now);
  assert.equal(s.prepare(claimReadyDeliverySql).run(now,'free2',now).changes,0);
  assert.equal(s.prepare("SELECT day_no FROM campaign_deliveries WHERE id='free1'").get().day_no,99);
  assert.equal(s.prepare("SELECT status FROM campaign_deliveries WHERE id='quota1'").get().status,'uncertain');
 }finally{s.close();}
});
test('migration clears only allocation timing, preserves usage and manual pauses, and never revives cancellation',()=>{
 const s=new DatabaseSync(':memory:');try{
  for(const name of readdirSync(new URL('../migrations/',import.meta.url)).filter(n=>n.endsWith('.sql')).sort()){if(name.startsWith('0056'))break;s.exec(readFileSync(new URL('../migrations/'+name,import.meta.url),'utf8'));}
  const stamp=populate(s),future=new Date(Date.now()+3600000).toISOString();
  s.prepare("UPDATE accounts SET send_retry_after=? WHERE id='provider'").run(future);
  s.exec("INSERT INTO sender_ready(campaign_id,account_id,next_delivery_id) VALUES('c','free','free1'),('c','provider','provider1')");
  for(const [id,status] of [['paused-run','User paused'],['cancelled-run','Cancelled']])s.prepare("INSERT INTO campaigns(id,name,template_id,status,created_at,allocation_json,next_send_at) VALUES(?,?,'p',? ,?,'[]',?)").run(id,id,status,stamp,future);
  s.prepare("UPDATE campaigns SET status='Scheduled',next_send_at=? WHERE id='c'").run(future);
  const before=s.prepare('SELECT * FROM sender_budget ORDER BY account_id').all();
  s.exec(readFileSync(new URL('../migrations/0056_remove_campaign_day_wait.sql',import.meta.url),'utf8'));
  assert.deepEqual(s.prepare('SELECT * FROM sender_budget ORDER BY account_id').all(),before);
  assert.ok(s.prepare("SELECT next_send_at FROM campaigns WHERE id='c'").get().next_send_at<=new Date().toISOString());
  assert.equal(s.prepare("SELECT ready_at FROM sender_ready WHERE account_id='provider'").get().ready_at,future);
  for(const id of ['paused-run','cancelled-run'])assert.equal(s.prepare('SELECT next_send_at FROM campaigns WHERE id=?').get(id).next_send_at,future);
 }finally{s.close();}
});
