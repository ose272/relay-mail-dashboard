import test from 'node:test';import assert from 'node:assert/strict';import scheduler from './send-scheduler.js';
test('customer dispatch uses one high-concurrency request per scheduled run',async()=>{
 const original=globalThis.fetch,limits=[];let preflights=0;
 try{globalThis.fetch=async(url,options)=>{if(String(url).endsWith('/customer-send-tick')){const limit=JSON.parse(options.body).limit;limits.push(limit);return Response.json({ok:true,attempted:limit,hasMore:false});}if(String(url).endsWith('/prepare-tick')){preflights++;return Response.json({dispatchReady:false});}throw Error('Unexpected scheduler route');};await scheduler.scheduled({}, {DASHBOARD_API_URL:'https://invalid.test',BACKGROUND_CRON_SECRET:'unit'});assert.equal(limits.length,1);assert.ok(limits[0]<=256);assert.equal(preflights,1);}finally{globalThis.fetch=original;}
});
test('an idle lane exits without spinning or stopping another lane that is still sending',async()=>{const original=globalThis.fetch,counts=new Map();try{globalThis.fetch=async(url,options)=>{if(String(url).endsWith('/customer-send-tick'))return Response.json({ok:true,sent:0});if(String(url).endsWith('/prepare-tick'))return Response.json({dispatchReady:true,senderSlots:[0,1]});const slot=JSON.parse(options.body).senderSlot,n=(counts.get(slot)||0)+1;counts.set(slot,n);return Response.json(slot===0?{busy:true,noReadySender:true}:n===1?{sent:true}:{done:true});};await scheduler.scheduled({}, {DASHBOARD_API_URL:'https://invalid.test',BACKGROUND_CRON_SECRET:'local-only'});assert.equal(counts.get(0),1);assert.equal(counts.get(1),2);}finally{globalThis.fetch=original;}});
test('scheduler launches only the actual ready lanes, deduplicates slots, and skips an empty list',async()=>{const original=globalThis.fetch;try{for(const slots of [[7,193,7,-1,200,'0'],[]]){const seen=[],active=[];let concurrent=0;globalThis.fetch=async(url,options)=>{if(String(url).endsWith('/customer-send-tick'))return Response.json({ok:true,sent:0});if(String(url).endsWith('/prepare-tick'))return Response.json({dispatchReady:true,senderSlots:slots});seen.push(JSON.parse(options.body).senderSlot);active.push(++concurrent);await new Promise(r=>setTimeout(r,5));concurrent--;return Response.json({ok:true,done:true});};await scheduler.scheduled({}, {DASHBOARD_API_URL:'https://invalid.test',BACKGROUND_CRON_SECRET:'local-only'});assert.deepEqual(seen,slots.length?[7,193,200]:[]);assert.ok(Math.max(0,...active)<=3);}}finally{globalThis.fetch=original;}});

test('retired Relay Mail scheduler only runs Sendar campaign dispatch',async()=>{
 const original=globalThis.fetch,paths=[];
 try{
  globalThis.fetch=async url=>{paths.push(new URL(url).pathname);return Response.json({attempted:0,hasMore:false});};
  await scheduler.scheduled({}, {DASHBOARD_API_URL:'https://invalid.test',BACKGROUND_CRON_SECRET:'unit',RELAY_MAIL_RETIRED:'1'});
  assert.deepEqual(paths,['/api/internal/customer-send-tick']);
 }finally{globalThis.fetch=original;}
});
