import test from 'node:test';import assert from 'node:assert/strict';import bcrypt from 'bcryptjs';
import {createTestDb} from '../scripts/test-d1.mjs';import {customerAuth} from '../functions/_lib/customer-auth.js';import {onRequest as middleware} from '../functions/_middleware.js';
const password='Example8';
const req=(path,body,cookie='',origin='https://mail.invalid')=>new Request('https://mail.invalid/api/auth/'+path,{...(body===undefined?{}:{method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:cookie,'CF-Connecting-IP':'192.0.2.1'},body:JSON.stringify(body)}),...(body===undefined?{headers:{Cookie:cookie}}:{})});
const call=(db,path,body,cookie='',extra={},mailer)=>customerAuth({request:req(path,body,cookie),env:{DB:db,REGISTRATION_OPEN:'1',...extra},...(mailer?{mailer}:{})});
const cookieOf=r=>r.headers.get('Set-Cookie').split(';')[0];
test('signup creates a salted password, distinct pending workspace and opaque secure session without exposing private mail',async()=>{const db=createTestDb();try{const r=await call(db,'signup',{email:' First@Example.com ',name:'First User',password,role:'admin',workspaceId:'owner'});assert.equal(r.status,201);const data=await r.json(),cookie=cookieOf(r);assert.equal(data.user.email,'first@example.com');assert.equal(data.workspace.status,'pending_setup');assert.equal(data.user.emailVerified,false);assert.notEqual(data.workspace.id,'owner');assert.match(r.headers.get('Set-Cookie'),/HttpOnly; Secure; SameSite=Lax/);const saved=db.sqlite.prepare('SELECT * FROM auth_users').get();assert.notEqual(saved.password_hash,password);assert.equal(bcrypt.getRounds(saved.password_hash),12);assert.ok(await bcrypt.compare(password,saved.password_hash));assert.doesNotMatch(JSON.stringify(data),/password_hash|token_hash|credential/);const stored=db.sqlite.prepare('SELECT token_hash FROM auth_sessions').get().token_hash;assert.notEqual(stored,cookie.split('=')[1]);const me=await call(db,'session',undefined,cookie);assert.equal((await me.json()).user.id,data.user.id);for(const path of ['/api/state','/api/sending/status','/api/settings/features','/api/mail/sync']){const result=await middleware({request:new Request('https://mail.invalid'+path,{headers:{Cookie:cookie}}),env:{DB:db,DASHBOARD_PASSWORD:'local-only-administrator-secret'},next:()=>new Response('PRIVATE MAIL')});assert.ok([200,404,409].includes(result.status));assert.doesNotMatch(await result.text(),/PRIVATE MAIL|credential_ciphertext|legacy@invalid.test/);}const redirect=await middleware({request:new Request('https://mail.invalid/sendar/',{headers:{Cookie:cookie}}),env:{DB:db,DASHBOARD_PASSWORD:'local-only-administrator-secret'},next:()=>new Response('APP SHELL')});assert.equal(await redirect.text(),'APP SHELL');}finally{db.sqlite.close();}});
test('separate customers see only their own profile and logout revokes only the current session',async()=>{const db=createTestDb();try{const a=await call(db,'signup',{email:'a@example.com',name:'A User',password}),b=await call(db,'signup',{email:'b@example.com',name:'B User',password}),ac=cookieOf(a),bc=cookieOf(b);const ap=await(await call(db,'session',undefined,ac)).json(),bp=await(await call(db,'session',undefined,bc)).json();assert.notEqual(ap.user.id,bp.user.id);assert.notEqual(ap.workspace.id,bp.workspace.id);assert.equal((await call(db,'signin',{email:'A@EXAMPLE.COM',password})).status,200);assert.equal((await call(db,'signin',{email:'a@example.com',password:'wrong-password'})).status,401);const signedOut=await call(db,'signout',{},ac);assert.match(signedOut.headers.get('Set-Cookie'),/Max-Age=0/);assert.equal((await call(db,'session',undefined,ac)).status,401);assert.equal((await call(db,'session',undefined,bc)).status,200);db.sqlite.exec("UPDATE auth_sessions SET expires_at='2000-01-01T00:00:00Z'");assert.equal((await call(db,'session',undefined,bc)).status,401);}finally{db.sqlite.close();}});
test('registration rejects weak/truncated input, cross-origin requests and closed registration',async()=>{const db=createTestDb();try{assert.equal((await call(db,'signup',{email:'bad',name:'A',password})).status,400);assert.equal((await call(db,'signup',{email:'a@example.com',name:'A',password:'seven77'})).status,400);assert.equal((await call(db,'signup',{email:'a@example.com',name:'A',password:'😀'.repeat(30)})).status,400);assert.equal((await call(db,'signup',{email:'a@example.com',name:'A',password},'',{REGISTRATION_OPEN:'0'})).status,503);const cross=await customerAuth({request:req('signup',{email:'a@example.com',name:'A',password},'','https://other.invalid'),env:{DB:db,REGISTRATION_OPEN:'1'}});assert.equal(cross.status,403);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM auth_users').get().n,0);}finally{db.sqlite.close();}});
test('duplicate signup cannot create a second workspace, and anonymous session/config checks do no database work',async()=>{const db=createTestDb();try{const first=await call(db,'signup',{email:'a@example.com',name:'First',password});assert.equal(first.status,201);assert.equal((await call(db,'signup',{email:'A@example.com',name:'Other',password})).status,409);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM auth_workspaces').get().n,1);let queries=0;const noDb={prepare(){queries++;throw Error('not needed');}};assert.equal((await call(noDb,'session')).status,401);assert.equal((await call(noDb,'config')).status,200);assert.equal(queries,0);}finally{db.sqlite.close();}});
test('signup rate limits stop password hashing and account creation after the per-IP allowance',async()=>{const db=createTestDb();try{for(let i=0;i<5;i++)assert.equal((await call(db,'signup',{email:`a${i}@example.com`,name:'User',password:'seven77'})).status,400);assert.equal((await call(db,'signup',{email:'six@example.com',name:'User',password})).status,429);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM auth_users').get().n,0);}finally{db.sqlite.close();}});

test('password recovery uses a one-time hashed token, changes the password and revokes every active session',async()=>{const db=createTestDb(),sent=[],mailer=async message=>{sent.push(message);return {messageId:'local-message'}},mail={AUTH_EMAIL_FROM:'sendarsupport@gmail.com',AUTH_EMAIL_APP_PASSWORD:'abcdefghijklmnop'};try{const created=await call(db,'signup',{email:'reset@example.com',name:'Reset User',password}),oldCookie=cookieOf(created);await call(db,'signin',{email:'reset@example.com',password});const forgot=await call(db,'forgot-password',{email:'RESET@example.com'},'',mail,mailer);assert.equal(forgot.status,200);assert.match((await forgot.json()).message,/If an account matches/);assert.equal(sent.length,1);assert.equal(sent[0].to,'reset@example.com');assert.equal(sent[0].email,'sendarsupport@gmail.com');const token=new URL(sent[0].text.match(/https:\/\/sendar\.com\.de\/sendar\/reset-password\?token=([^\s]+)/)[0]).searchParams.get('token');assert.match(token,/^[A-Za-z0-9_-]{43}$/);const saved=db.sqlite.prepare('SELECT token_hash,used_at FROM customer_password_reset_tokens').get();assert.notEqual(saved.token_hash,token);assert.equal(saved.used_at,null);const nextPassword='Changed8';assert.equal((await call(db,'reset-password',{token,password:'seven77'})).status,400);const reset=await call(db,'reset-password',{token,password:nextPassword});assert.equal(reset.status,200);assert.equal((await reset.json()).ok,true);assert.equal(db.sqlite.prepare('SELECT COUNT(*) n FROM auth_sessions').get().n,0);assert.equal((await call(db,'session',undefined,oldCookie)).status,401);assert.equal((await call(db,'signin',{email:'reset@example.com',password:nextPassword})).status,200);assert.equal((await call(db,'reset-password',{token,password:'another-long-password-123'})).status,400);assert.ok(db.sqlite.prepare('SELECT used_at FROM customer_password_reset_tokens WHERE token_hash=?').get(saved.token_hash).used_at);}finally{db.sqlite.close();}});

test('forgot-password responses do not reveal whether an address is registered, and missing mail configuration is explicit',async()=>{const db=createTestDb(),sent=[],mailer=async message=>sent.push(message),mail={AUTH_EMAIL_FROM:'sendarsupport@gmail.com',AUTH_EMAIL_APP_PASSWORD:'abcdefghijklmnop'};try{await call(db,'signup',{email:'known@example.com',name:'Known User',password});const known=await call(db,'forgot-password',{email:'known@example.com'},'',mail,mailer),unknown=await call(db,'forgot-password',{email:'unknown@example.com'},'',mail,mailer);assert.equal(known.status,200);assert.equal(unknown.status,200);assert.deepEqual(await known.json(),await unknown.json());assert.equal(sent.length,1);const noProvider=await call(db,'forgot-password',{email:'known@example.com'});assert.equal(noProvider.status,503);assert.equal(sent.length,1);}finally{db.sqlite.close();}});

test('Brevo verification blocks sign-in until a fresh link is redeemed and logout revokes access', async () => {
 const db = createTestDb();
 const env = {AUTH_EMAIL_VERIFICATION_REQUIRED:'1',BREVO_API_KEY:'local-test-key',BREVO_VERIFICATION_FROM:'mail@sendar.com.de'};
 const signup = {email:'verification@example.com',name:'Verification Test',password};
 const sent = [];
 const mailer = async message => sent.push(message);
 const getToken = message => new URL(message.text.match(/https:\/\/[^\s]+/)[0]).searchParams.get('token');
 try {
  const created = await call(db,'signup',signup,'',env,mailer);
  assert.equal(created.status,201);
  assert.equal(created.headers.has('Set-Cookie'),false);
  const pending = await created.json();
  assert.equal(pending.verificationRequired,true);
  assert.equal(pending.verificationSent,true);
  assert.equal(pending.user.emailVerified,false);
  assert.equal(sent[0].email,'mail@sendar.com.de');
  assert.equal(sent[0].requireBrevo,true);
  assert.equal((await call(db,'signup',signup,'',env,mailer)).status,409);
  const blockedSignIn = await call(db,'signin',signup,'',env);
  assert.equal(blockedSignIn.status,403);
  assert.equal((await blockedSignIn.json()).code,'EMAIL_VERIFICATION_REQUIRED');
  assert.equal((await call(db,'verify-email',{token:'x'.repeat(43)},'',env)).status,400);
  const expired = getToken(sent[0]);
  assert.notEqual(db.sqlite.prepare('SELECT token_hash FROM customer_email_verification_tokens').get().token_hash,expired);
  db.sqlite.exec("UPDATE customer_email_verification_tokens SET expires_at='2000-01-01T00:00:00Z'");
  assert.equal((await call(db,'verify-email?token='+expired,undefined,'',env)).status,400);
  const resend = await call(db,'resend-verification',{email:signup.email},'',env,mailer);
  const unknown = await call(db,'resend-verification',{email:'unknown@example.com'},'',env,mailer);
  assert.deepEqual(await resend.json(),await unknown.json());
  assert.equal(sent.length,2);
  const current = getToken(sent[1]);
  const verified = await call(db,'verify-email?token='+current,undefined,'',env);
  assert.equal(verified.status,302);
  assert.equal(new URL(verified.headers.get('Location'),'https://mail.invalid').searchParams.get('mode'),'verify-email');
  assert.equal((await call(db,'signin',signup,'',env)).status,403);
  const confirmed = await call(db,'verify-email',{token:current},'',env);
  assert.equal(confirmed.status,200);
  assert.equal((await confirmed.json()).next,'/sendar/signin?verified=1');
  assert.equal((await call(db,'verify-email',{token:current},'',env)).status,400);
  const signedIn = await call(db,'signin',signup,'',env);
  assert.equal(signedIn.status,200);
  assert.equal((await signedIn.json()).user.emailVerified,true);
  const cookie = cookieOf(signedIn);
  assert.equal((await call(db,'signout',{},cookie,env)).status,200);
  assert.equal((await call(db,'session',undefined,cookie,env)).status,401);
 } finally {
  db.sqlite.close();
 }
});

test('Brevo delivery failure leaves signup unverified and eligible for resend', async () => {
 const db = createTestDb();
 const env = {AUTH_EMAIL_VERIFICATION_REQUIRED:'1',BREVO_API_KEY:'local-test-key'};
 const account = {email:'failed-verification@example.com',name:'Delivery Failure',password};
 try {
  const signup = await call(db,'signup',account,'',env,async () => {throw new Error('Simulated rejection');});
  assert.equal(signup.status,201);
  assert.equal(signup.headers.has('Set-Cookie'),false);
  const payload = await signup.json();
  assert.equal(payload.verificationRequired,true);
  assert.equal(payload.verificationSent,false);
  assert.equal(payload.user.emailVerified,false);
  assert.equal((await call(db,'signin',account,'',env)).status,403);
  const sent = [];
  for (let i = 0; i < 3; i++) {
   assert.equal((await call(db,'resend-verification',{email:account.email},'',env,async message => sent.push(message))).status,200);
  }
  assert.equal((await call(db,'resend-verification',{email:account.email},'',env,async message => sent.push(message))).status,429);
  assert.equal(sent.length,3);
 } finally {
  db.sqlite.close();
 }
});

test('a configured Gmail verification sender takes precedence over Brevo', async () => {
 const db = createTestDb();
 const env = {
  AUTH_EMAIL_VERIFICATION_REQUIRED:'1',
  AUTH_VERIFICATION_GMAIL_FROM:'sendarverifcatio@gmail.com',
  AUTH_VERIFICATION_GMAIL_APP_PASSWORD:'abcd efgh ijkl mnop',
  BREVO_API_KEY:'unused-local-test-key'
 };
 const sent = [];
 try {
  const created = await call(db,'signup',{email:'gmail-test@example.com',name:'Gmail Test',password},'',env,async message => sent.push(message));
  assert.equal(created.status,201);
  assert.equal((await created.json()).verificationSent,true);
  assert.equal(sent.length,1);
  assert.equal(sent[0].email,'sendarverifcatio@gmail.com');
  assert.equal(sent[0].useGmail,true);
  assert.equal(sent[0].requireBrevo,false);
  assert.equal(sent[0].password,'abcdefghijklmnop');
  const missing = await call(db,'resend-verification',{email:'gmail-test@example.com'},'',{...env,AUTH_VERIFICATION_GMAIL_APP_PASSWORD:''},async message => sent.push(message));
  assert.equal(missing.status,503);
  assert.equal(sent.length,1);
 } finally {
  db.sqlite.close();
 }
});

test('verification also blocks dashboard access through an existing customer session', async () => {
 const db = createTestDb();
 const env = {DB:db,REGISTRATION_OPEN:'1',AUTH_EMAIL_VERIFICATION_REQUIRED:'1',BREVO_API_KEY:'local-test-key'};
 const email = 'existing-unverified@example.com';
 const sent = [];
 const mailer = async message => sent.push(message);
 try {
  const created = await call(db,'signup',{email,name:'Existing User',password});
  const cookie = cookieOf(created);
  const browse = path => middleware({
   request:new Request('https://mail.invalid'+path,{headers:{Cookie:cookie}}),
   env,
   next:()=>new Response('PRIVATE DASHBOARD')
  });
  const blocked = await browse('/app/overview');
  assert.equal(blocked.status,302);
  assert.equal(new URL(blocked.headers.get('Location')).searchParams.get('mode'),'resend-verification');
  assert.equal((await browse('/api/state')).status,403);
  assert.equal((await call(db,'session',undefined,cookie,env)).status,403);
  assert.equal((await call(db,'resend-verification',{email},'',env,mailer)).status,200);
  assert.equal(sent.length,1);
  const token = new URL(sent[0].text.match(/https:\/\/[^\s]+/)[0]).searchParams.get('token');
  assert.equal((await call(db,'verify-email',{token},'',env)).status,200);
  assert.equal(await (await browse('/app/overview')).text(),'PRIVATE DASHBOARD');
  assert.equal((await browse('/api/state')).status,200);
  assert.equal((await call(db,'session',undefined,cookie,env)).status,200);
 } finally {
  db.sqlite.close();
 }
});

test('forgot password uses the configured Gmail sender and masks per-account delivery failures', async () => {
 const db = createTestDb();
 const email = 'gmail-recovery@example.com';
 const env = {
  AUTH_VERIFICATION_GMAIL_FROM:'support.sendar@gmail.com',
  AUTH_VERIFICATION_GMAIL_APP_PASSWORD:'abcd efgh ijkl mnop',
  BREVO_API_KEY:'unused-local-test-key'
 };
 const sent = [];
 try {
  await call(db,'signup',{email,name:'Recovery Test',password});
  const reset = await call(db,'forgot-password',{email},'',env,async message => sent.push(message));
  assert.equal(reset.status,200);
  const generic = await reset.json();
  assert.equal(sent.length,1);
  assert.equal(sent[0].email,'support.sendar@gmail.com');
  assert.equal(sent[0].useGmail,true);
  assert.equal(sent[0].password,'abcdefghijklmnop');
  assert.match(sent[0].text,/https:\/\/sendar\.com\.de\/sendar\/reset-password\?token=/);
  const failed = await call(db,'forgot-password',{email},'',env,async () => {throw Error('Simulated failure');});
  assert.equal(failed.status,200);
  assert.deepEqual(await failed.json(),generic);
 } finally {
  db.sqlite.close();
 }
});
