import test from 'node:test';
import assert from 'node:assert/strict';
import {onRequest as middleware} from '../functions/_middleware.js';
import {onRequestPost as login} from '../functions/api/login.js';
import {createSession} from '../functions/_lib/auth.js';
import {createTestDb} from '../scripts/test-d1.mjs';
const origin='https://relay-mail-dashboard-9uo.pages.dev';
const secret='synthetic-owner-password-for-tests';
function environment(){return {ADMIN_LOGIN_DISABLED:'1',DASHBOARD_PASSWORD:secret,DB:{},ASSETS:{fetch:r=>new Response(new URL(r.url).pathname)}};}
test('legacy origin requires an owner session and serves its own UI, never the Sendar homepage',async()=>{
 const env=environment();
 const anon=await middleware({request:new Request(origin+'/'),env,next:()=>new Response('WRONG UI')});assert.equal(anon.headers.get('Location'),origin+'/login');
 const signin=await middleware({request:new Request(origin+'/login'),env,next:()=>new Response('WRONG UI')});assert.equal(await signin.text(),'/relay-admin/signin/');assert.equal(signin.headers.get('Cache-Control'),'no-store');
 const {token}=await createSession(secret);const headers={Cookie:'relay_session='+token};
 const ui=await middleware({request:new Request(origin+'/',{headers}),env,next:()=>new Response('WRONG UI')});assert.equal(await ui.text(),'/relay-admin/');
 const api=await middleware({request:new Request(origin+'/api/state',{headers}),env,next:()=>new Response('OWNER API')});assert.equal(await api.text(),'OWNER API');
});
test('customer cookies cannot authorize legacy data or activate customer endpoints there',async()=>{
 const env=environment(),headers={Cookie:'relay_customer='+'a'.repeat(64)};
 for(const path of ['/api/state','/api/accounts']){const result=await middleware({request:new Request(origin+path,{headers}),env,next:()=>new Response('LEAK')});assert.equal(result.status,401);}
 for(const path of ['/api/auth/signup','/api/oauth/google/start','/sendar/']){const result=await middleware({request:new Request(origin+path,{headers}),env,next:()=>new Response('MIXED')});assert.equal(result.status,404);}
});
test('Sendar and preview hosts still reject administrator login and valid owner cookies',async()=>{
 const env=environment(),{token}=await createSession(secret);
 for(const host of ['sendar.com.de','www.sendar.com.de','preview.relay-mail-dashboard-9uo.pages.dev']){
  const request=new Request('https://'+host+'/api/login',{method:'POST'});assert.equal((await login({request,env})).status,410);
  const api=await middleware({request:new Request('https://'+host+'/api/state',{headers:{Cookie:'relay_session='+token}}),env,next:()=>new Response('LEAK')});assert.equal(api.status,401);
  const hidden=await middleware({request:new Request('https://'+host+'/relay-admin/'),env,next:()=>new Response('LEAK')});assert.equal(hidden.status,404);
 }
});
test('legacy password login remains same-origin, rate-limited and sets only a host-bound owner cookie',async()=>{
 const db=createTestDb(),env={...environment(),DB:db};
 try{
  const req=(password,source=origin)=>new Request(origin+'/api/login',{method:'POST',headers:{Origin:source,'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify({password})});
  assert.equal((await login({request:req(secret,'https://sendar.com.de'),env})).status,403);
  const ok=await login({request:req(secret),env});assert.equal(ok.status,200);const cookie=ok.headers.get('Set-Cookie');assert.match(cookie,/HttpOnly; Secure; SameSite=Strict/);assert.doesNotMatch(cookie,/Domain=/i);
  for(let i=0;i<5;i++)assert.equal((await login({request:req('wrong'),env})).status,401);
  assert.equal((await login({request:req(secret),env})).status,429);
 }finally{db.sqlite.close();}
});
test('legacy scheduler authorization still requires its existing bearer secret',async()=>{
 const env={...environment(),BACKGROUND_CRON_SECRET:'synthetic-cron-token'};
 const request=new Request(origin+'/api/internal/send-tick',{method:'POST',headers:{Authorization:'Bearer synthetic-cron-token'}});const ok=await middleware({request,env,next:()=>new Response('AUTHORIZED')});assert.equal(await ok.text(),'AUTHORIZED');
 const blocked=await middleware({request:new Request(origin+'/api/internal/send-tick',{method:'POST'}),env,next:()=>new Response('LEAK')});assert.equal(blocked.status,401);
});
