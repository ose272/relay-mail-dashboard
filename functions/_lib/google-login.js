import {newSession} from './customer-auth.js';
import {openCustomerDbWithBatch} from './customer-postgres.js';
import {encryptCredential,decryptCredential} from './credentials.js';
import {randomToken,digest,pkceChallenge,providerJson,verifyGoogleIdentity} from './google-identity.js';
const cookieName='__Host-sendar_google_login';
const cookie=(token,age)=>`${cookieName}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const headers={'Cache-Control':'no-store','Referrer-Policy':'no-referrer'};
function origin(env){const u=new URL(env.GOOGLE_OAUTH_ORIGIN||'https://sendar.com.de');if(u.protocol!=='https:'||u.pathname!=='/'||u.search||u.hash)throw Error('Invalid origin');return u.origin;}
// Reuse the production OAuth callback already registered in Google Cloud. The
// mailbox handler dispatches login_* state to this account-login callback.
const callback='/api/oauth/google/callback';
export async function googleLoginStart({request,env}){
 const fail=(error,status)=>Response.json({error},{status,headers});
 if(request.method!=='POST')return fail('Method not allowed.',405);
 if(request.headers.get('Origin')!==origin(env)||new URL(request.url).origin!==origin(env))return fail('Start Google sign-in from sendar.com.de.',403);
 if(!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.GOOGLE_OAUTH_ENCRYPTION_KEY)return fail('Google sign-in is not configured.',503);
 const db=env.DB,now=new Date().toISOString(),ip=request.headers.get('CF-Connecting-IP')||'local',bucket=Math.floor(Date.now()/600000),key=await digest('google-login:'+ip+':'+bucket);
 const count=await db.prepare('INSERT INTO auth_rate_limits(key,attempts,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET attempts=attempts+1 WHERE attempts<=20 RETURNING attempts').bind(key,new Date((bucket+1)*600000).toISOString()).first();
 if(!count||count.attempts>20)return fail('Too many sign-in attempts. Wait a few minutes.',429);
 const state='login_'+randomToken(),browser=randomToken(),verifier=randomToken(),nonce=randomToken(),hash=await digest(state);
 await db.batch([
  db.prepare('DELETE FROM auth_google_login_states WHERE state_hash IN(SELECT state_hash FROM auth_google_login_states WHERE expires_at<=? ORDER BY expires_at LIMIT 20)').bind(now),
  db.prepare('INSERT INTO auth_google_login_states(state_hash,browser_hash,verifier_ciphertext,nonce_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').bind(hash,await digest(browser),await encryptCredential('google-login:'+hash,verifier,env.GOOGLE_OAUTH_ENCRYPTION_KEY),await digest(nonce),now,new Date(Date.now()+600000).toISOString())
 ]);
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');url.search=new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:origin(env)+callback,response_type:'code',scope:'openid email profile',state,nonce,code_challenge:await pkceChallenge(verifier),code_challenge_method:'S256',prompt:'select_account'}).toString();
 return Response.json({url:url.href},{headers:{...headers,'Set-Cookie':cookie(browser,600)}});
}
export async function googleLoginCallback({request,env,fetcher=fetch}){
 const target=code=>new Response(null,{status:303,headers:{...headers,Location:origin(env)+(code?'/sendar/signin?googleLogin='+encodeURIComponent(code):'/app/overview'),'Set-Cookie':cookie('',0)}});
 const url=new URL(request.url),state=url.searchParams.get('state'),browser=request.headers.get('Cookie')?.split(';').map(s=>s.trim()).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
 if(url.origin!==origin(env)||!/^login_[A-Za-z0-9_-]{43}$/.test(state||'')||!/^[A-Za-z0-9_-]{43}$/.test(browser||''))return target('expired');
 const db=env.DB;
 const saved=await db.prepare('DELETE FROM auth_google_login_states WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING *').bind(await digest(state),await digest(browser),new Date().toISOString()).first();
 if(!saved)return target('expired');if(url.searchParams.has('error'))return target('denied');
 const code=url.searchParams.get('code');if(!code||code.length>4096)return target('failed');
 try{
  const verifier=await decryptCredential('google-login:'+saved.state_hash,saved.verifier_ciphertext,env.GOOGLE_OAUTH_ENCRYPTION_KEY);
  const tokens=await providerJson(fetcher,'https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,code,code_verifier:verifier,redirect_uri:origin(env)+callback,grant_type:'authorization_code'})});
  const identity=await verifyGoogleIdentity(tokens.id_token,{clientId:env.GOOGLE_CLIENT_ID,nonceHash:saved.nonce_hash,fetcher});
  const customerDb=await openCustomerDbWithBatch(env); const userDb=customerDb||db;
  const user=await userDb.prepare('SELECT user_id FROM auth_google_identities WHERE google_sub=?').bind(identity.sub).first();let session;
  if(!user){
   // Google has verified ownership of this exact email address. Link it to an
   // existing password account so users can switch sign-in methods without
   // creating a second workspace. Never link by an unverified/display email.
   const existing=await userDb.prepare('SELECT id FROM auth_users WHERE lower(email)=lower(?)').bind(identity.email).first();
   if(existing){
    const stamp=new Date().toISOString();
    session=await newSession(userDb,existing.id,[
     userDb.prepare('INSERT INTO auth_google_identities(google_sub,user_id,created_at) VALUES(?,?,?)').bind(identity.sub,existing.id,stamp),
     userDb.prepare('UPDATE auth_users SET email_verified_at=COALESCE(email_verified_at,?),google_photo_url=? WHERE id=?').bind(stamp,identity.picture||null,existing.id)
    ]);
   } else {
   if(env.REGISTRATION_OPEN!=='1')return target('registration_closed');
   const id=crypto.randomUUID(),workspaceId=crypto.randomUUID(),stamp=new Date().toISOString();
   session=await newSession(userDb,id,[
    userDb.prepare('INSERT INTO auth_users(id,email,display_name,password_hash,created_at,email_verified_at,google_photo_url) VALUES(?,?,?,?,?,?,?)').bind(id,identity.email,identity.name||identity.email.split('@')[0],'!google-only',stamp,stamp,identity.picture),
    userDb.prepare("INSERT INTO auth_workspaces(id,owner_user_id,name,status,created_at) VALUES(?,?,?,'ready',?)").bind(workspaceId,id,'Your workspace',stamp),
    userDb.prepare('INSERT INTO auth_google_identities(google_sub,user_id,created_at) VALUES(?,?,?)').bind(identity.sub,id,stamp)
   ]);
   }
  }else session=await newSession(userDb,user.user_id,identity.picture?[userDb.prepare('UPDATE auth_users SET google_photo_url=? WHERE id=?').bind(identity.picture,user.user_id)]:[]);
  // Send only the customer session cookie on success. Combining it with the
  // OAuth-state deletion cookie can be collapsed by the Pages edge and leave
  // the browser without a usable customer session.
  const response=new Response(null,{status:302,headers:{...headers,Location:origin(env)+'/app/overview','Set-Cookie':session}});
  if(customerDb?.close)await customerDb.close().catch(()=>{});return response;
 }catch(error){
  console.error('google_login_failed',{
   name:String(error?.name||'Error').slice(0,80),
   message:String(error?.message||'Unknown OAuth failure').replace(/(token|secret|password|code|assertion)[^\s]*/gi,'$1=REDACTED').slice(0,240)
  });
  return target('failed');
 }
}
