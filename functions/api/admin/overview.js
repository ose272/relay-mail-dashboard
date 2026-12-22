import {customerSession,readCustomerCookie,needsCustomerEmailVerification} from '../../_lib/customer-auth.js';
import {openCustomerDbWithBatch} from '../../_lib/customer-postgres.js';


const json=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','Vary':'Cookie'}});

export async function onRequest({request,env}){
  const ADMIN_EMAIL=String(env.SENDAR_ADMIN_EMAIL || "").trim().toLowerCase();
  if(!ADMIN_EMAIL)return json(403,{error:"Administrator access denied."});
  if(request.method!=='GET')return json(405,{error:'Method not allowed.'});
  if(!readCustomerCookie(request))return json(401,{error:'Sign in with the administrator account.'});
  let db;
  try{
    db=await openCustomerDbWithBatch(env);
    if(!db)return json(503,{error:'Customer database is unavailable.'});
    const session=await customerSession(db,request);
    if(!session || needsCustomerEmailVerification(env,session) || session.email.toLowerCase()!==ADMIN_EMAIL)return json(403,{error:'Administrator access denied.'});
    const [ws,users,mailboxes,messages,leads,campaigns,sends,recent]=await Promise.all([
      db.prepare('SELECT COUNT(*) AS total FROM auth_workspaces').first(),
      db.prepare("SELECT COUNT(*) AS total FROM auth_users WHERE lower(email)<>lower(?)").bind(ADMIN_EMAIL).first(),
      db.prepare("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='connected') AS connected FROM customer_google_mailboxes WHERE status<>'disconnected'").first(),
      db.prepare('SELECT COUNT(*) AS total FROM customer_mail_messages').first(),
      db.prepare('SELECT COUNT(*) AS total FROM customer_leads').first(),
      db.prepare('SELECT COUNT(*) AS total FROM customer_campaigns').first(),
      db.prepare("SELECT COUNT(*) AS total, COUNT(*) FILTER (WHERE status='sent') AS sent, COUNT(*) FILTER (WHERE status IN ('queued','sending','uncertain')) AS pending FROM customer_outbox").first(),
      db.prepare("SELECT id,email,display_name,created_at FROM auth_users WHERE lower(email)<>lower(?) ORDER BY created_at DESC LIMIT 20").bind(ADMIN_EMAIL).all()
    ]);
    return json(200,{admin:true,generatedAt:new Date().toISOString(),metrics:{workspaces:Number(ws?.total||0),users:Number(users?.total||0),mailboxes:Number(mailboxes?.total||0),connectedMailboxes:Number(mailboxes?.connected||0),messages:Number(messages?.total||0),leads:Number(leads?.total||0),campaigns:Number(campaigns?.total||0),sends:Number(sends?.total||0),sent:Number(sends?.sent||0),pending:Number(sends?.pending||0)},recentUsers:recent.results||[]});
  }catch(error){console.error('Admin metrics failed',error);return json(503,{error:'Admin metrics are temporarily unavailable.'});}
  finally{if(db)await db.close().catch(()=>{});}
}
