import test from 'node:test';
import assert from 'node:assert/strict';
import { createTestDb } from '../scripts/test-d1.mjs';
import { customerAuth } from '../functions/_lib/customer-auth.js';
import { onRequest as middleware } from '../functions/_middleware.js';

const env = { REGISTRATION_OPEN:'1', AUTH_EMAIL_VERIFICATION_REQUIRED:'1', BREVO_API_KEY:'local-test-only' };
async function fixture(t) {
 const db=createTestDb(); t.after(()=>db.sqlite.close()); const mail=[];
 const call=async(path,body,mailer=async message=>mail.push(message))=>customerAuth({request:new Request('https://local.test/api/auth/'+path,{method:'POST',headers:{Origin:'https://local.test','Content-Type':'application/json','CF-Connecting-IP':'192.0.2.99'},body:JSON.stringify(body)}),env:{...env,DB:db},mailer});
 const email='verification-review@example.test', password='UniqueTestPassword!2026';
 assert.equal((await call('signup',{name:'Verification Review',email,password})).status,201);
 const otp=()=>mail.at(-1).text.match(/code: (\d{6})/)[1];
 return {db,mail,call,email,password,otp};
}

test('OTP is cryptographically generated, hashed with its challenge, expires in ten minutes, and succeeds once',async(t)=>{
 const {db,call,email,password,otp}=await fixture(t); const code=otp();
 assert.match(code,/^\d{6}$/);
 const row=db.sqlite.prepare('SELECT * FROM customer_email_verification_otps').get();
 assert.notEqual(row.otp_hash,code); assert.match(row.otp_hash,/^[a-f0-9]{64}$/);
 assert.ok(Date.parse(row.expires_at)-Date.parse(row.created_at)>=599000);
 assert.ok(Date.parse(row.expires_at)-Date.parse(row.created_at)<=601000);
 assert.equal((await call('signin',{email,password})).status,403);
 const responses=await Promise.all([call('verify-otp',{email,otp:code}),call('verify-otp',{email,otp:code})]);
 assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
 assert.equal((await call('verify-otp',{email,otp:code})).status,400);
 assert.equal((await call('signin',{email,password})).status,200);
});

test('five wrong attempts lock a challenge, and an expired code cannot verify',async(t)=>{
 const {db,call,email,otp}=await fixture(t);const real=otp();const wrong=String((Number(real)+1)%1000000).padStart(6,'0');
 for(let i=0;i<5;i++)assert.equal((await call('verify-otp',{email,otp:wrong})).status,400);
 assert.equal((await call('verify-otp',{email,otp:real})).status,400);
 assert.equal(db.sqlite.prepare('SELECT attempts FROM customer_email_verification_otps').get().attempts,5);
 assert.equal((await call('resend-verification',{email})).status,200);
 const current=otp();db.sqlite.exec("UPDATE customer_email_verification_otps SET expires_at='2000-01-01T00:00:00Z'");
 assert.equal((await call('verify-otp',{email,otp:current})).status,400);
 assert.equal(db.sqlite.prepare('SELECT email_verified_at FROM auth_users').get().email_verified_at,null);
});

test('resend rotates the challenge, enforces the hourly limit, and reports delivery failures',async(t)=>{
 const {call,email,otp}=await fixture(t);const previous=otp();
 assert.equal((await call('resend-verification',{email})).status,200);
 const current=otp();
 if(previous!==current)assert.equal((await call('verify-otp',{email,otp:previous})).status,400);
 assert.equal((await call('resend-verification',{email},async()=>{throw Error('test provider failure')})).status,503);
 assert.equal((await call('resend-verification',{email})).status,200);
 assert.equal((await call('resend-verification',{email})).status,429);
});

test('an expired verification checkpoint can be renewed through the same OTP flow',async(t)=>{
 const {db,call,email,password,otp}=await fixture(t);
 assert.equal((await call('verify-otp',{email,otp:otp()})).status,200);
 db.sqlite.exec("UPDATE auth_users SET verification_checkpoint_at='2000-01-01T00:00:00Z'");
 assert.equal((await call('signin',{email,password})).status,403);
 assert.equal((await call('resend-verification',{email})).status,200);
 assert.equal((await call('verify-otp',{email,otp:otp()})).status,200);
 assert.equal((await call('signin',{email,password})).status,200);
});

test('verification route and OTP endpoint are reachable before sign in',async()=>{
 for(const path of ['/api/auth/verify-otp','/sendar/verify','/sendar/check-email','/approved-auth/assets/font.otf','/fonts/CreatoDisplay-Regular.otf']) {
  const response=await middleware({request:new Request('https://local.test'+path),env:{},next:()=>new Response('verification')});
  assert.equal(response.status,200);assert.equal(await response.text(),'verification');
 }
});
