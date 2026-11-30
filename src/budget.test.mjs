import test from 'node:test';import assert from 'node:assert/strict';import {usageBudgets,allowBudgetRead,paidWriteBudget,readUsageHistory} from '../functions/_lib/usage-budget.js';
test('paid daily budget permits busy days while a separate rolling ceiling preserves headroom',()=>{assert.deepEqual(usageBudgets(),{reads:4000000,writes:80000});const p=usageBudgets({APP_USAGE_TIER:'paid'});assert.equal(p.writes,5000000);assert.equal(paidWriteBudget(p,{rows_written:39000000}).writes,1000000);assert.equal(paidWriteBudget(p,{rows_written:40000000}).writes,0);assert.ok(p.reads*31<25000000000);});
test('paid hold permits inspection but never mail, retry, initiation, or sync mutations',()=>{assert.equal(allowBudgetRead({APP_USAGE_TIER:'paid'},'GET','/api/state'),true);for(const path of ['/api/sending/start','/api/mail/sync','/api/internal/send-tick'])assert.equal(allowBudgetRead({APP_USAGE_TIER:'paid'},'POST',path),false);assert.equal(allowBudgetRead({},'GET','/api/state'),false);});
import {createTestDb} from '../scripts/test-d1.mjs';import {onRequest} from '../functions/api/[[path]].js';
test('the formerly blocked daily usage is admitted without resetting counters or sending mail',async()=>{
 const db=createTestDb();try{
  const day=new Date().toISOString().slice(0,10);db.sqlite.prepare('INSERT INTO app_usage_days(day,rows_read,rows_written) VALUES(?,?,?)').run(day,15000000,1543845);
  const response=await onRequest({request:new Request('http://localhost/api/usage'),env:{DB:db,APP_USAGE_TIER:'paid'}}),usage=await response.json();
  assert.equal(response.status,200);assert.equal(usage.sendingHeld,false);assert.equal(usage.writeLimit,5000000);assert.equal(usage.rolling31DayWriteLimit,40000000);
  assert.ok(db.sqlite.prepare('SELECT rows_written FROM app_usage_days WHERE day=?').get(day).rows_written>=1543845);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM campaign_deliveries').get().n,0);
 }finally{db.sqlite.close();}
});
test('rolling guard includes prior thirty UTC days and blocks sending even below the daily ceiling',async()=>{
 const db=createTestDb();try{
  const day=new Date().toISOString().slice(0,10),prior=new Date(Date.now()-86400000).toISOString().slice(0,10),excluded=new Date(Date.now()-31*86400000).toISOString().slice(0,10);
  for(const [d,w] of [[excluded,90000000],[prior,39000000],[day,1000000]])db.sqlite.prepare('INSERT INTO app_usage_days(day,rows_read,rows_written) VALUES(?,?,?)').run(d,1,w);
  const env={DB:db,APP_USAGE_TIER:'paid'};const response=await onRequest({request:new Request('http://localhost/api/sending/start',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:'{}'}),env});
  assert.equal(response.status,503);assert.equal((await response.json()).code,'APP_USAGE_BUDGET');
  const usage=await (await onRequest({request:new Request('http://localhost/api/usage'),env})).json();assert.equal(usage.rolling31DayWrites,40000000);assert.equal(usage.writeLimit,1000000);assert.equal(usage.sendingHeld,true);
 }finally{db.sqlite.close();}
});
test('prior-history cache shares concurrent lookups but refreshes at a UTC date change',async()=>{
 let calls=0;const db={prepare:()=>({bind:()=>({first:async()=>{calls++;await new Promise(r=>setTimeout(r,2));return {rows_written:123};}})})};
 const values=await Promise.all(Array.from({length:20},()=>readUsageHistory(db,'2026-11-30')));assert.equal(calls,1);assert.equal(values[0].rows_written,123);
 await readUsageHistory(db,'2026-12-01');assert.equal(calls,2);
});
test('a missing rolling-usage check fails closed without dispatching or erasing history',async()=>{
 const db=createTestDb();try{const prepare=db.prepare;db.prepare=sql=>{if(sql.includes('SUM(rows_written)'))throw Error('D1 temporarily unavailable');return prepare(sql);};
  const response=await onRequest({request:new Request('http://localhost/api/usage'),env:{DB:db,APP_USAGE_TIER:'paid'}});assert.equal(response.status,503);assert.equal((await response.json()).code,'APP_USAGE_UNAVAILABLE');
 }finally{db.sqlite.close();}
});
test('paid dashboard remains readable at the write hold while sending remains blocked',async()=>{const db=createTestDb();try{db.sqlite.prepare('INSERT INTO app_usage_days(day,rows_read,rows_written) VALUES(?,?,?)').run(new Date().toISOString().slice(0,10),1,5000001);const env={DB:db,APP_USAGE_TIER:'paid'};const state=await onRequest({request:new Request('http://localhost/api/state'),env});assert.equal(state.status,200);const start=await onRequest({request:new Request('http://localhost/api/sending/start',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:'{}'}),env});assert.equal(start.status,503);assert.equal((await start.json()).code,'APP_USAGE_BUDGET');assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM campaigns').get().n,0);}finally{db.sqlite.close();}});

test('inbox and sending mutations share the exact approved daily write ceiling',async()=>{const {requestUsageBudgets}=await import('../functions/_lib/usage-budget.js');for(const path of ['/api/internal/send-tick','/api/mail/sync'])assert.equal(requestUsageBudgets({APP_USAGE_TIER:'paid'},'POST',path).writes,5000000);assert.equal(requestUsageBudgets({},'POST','/api/mail/sync').writes,80000);});

test('transient usage reads retry boundedly and permanent failures remain fail-closed',async()=>{const {readUsageDay}=await import('../functions/_lib/usage-budget.js');let calls=0;const db={prepare:()=>({bind:()=>({first:async()=>{calls++;if(calls<3)throw Error('D1 overloaded');return{rows_read:12,rows_written:34};}})})};assert.deepEqual(await readUsageDay(db,'2026-11-23'),{rows_read:12,rows_written:34});assert.equal(calls,3);calls=0;const broken={prepare:()=>({bind:()=>({first:async()=>{calls++;throw Error('no such table');}})})};await assert.rejects(()=>readUsageDay(broken,'2026-11-23'),/no such table/);assert.equal(calls,1);});
test('inbox mutations stop at the same paid daily cap as sending',async()=>{const db=createTestDb();try{db.sqlite.prepare('INSERT INTO app_usage_days(day,rows_read,rows_written) VALUES(?,?,?)').run(new Date().toISOString().slice(0,10),1,5000001);const response=await onRequest({request:new Request('http://localhost/api/mail/conversation',{method:'POST',headers:{Origin:'http://localhost','Content-Type':'application/json'},body:JSON.stringify({manual:true,threadId:'missing'})}),env:{DB:db,APP_USAGE_TIER:'paid'}});assert.equal((await response.json()).code,'APP_USAGE_BUDGET');}finally{db.sqlite.close();}});
