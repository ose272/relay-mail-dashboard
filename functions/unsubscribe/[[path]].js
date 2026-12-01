import {validUnsubscribe,suppressCustomerRecipient} from '../_lib/customer-consent.js';
const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex','Content-Security-Policy':"default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"};
const page=(status,text)=>new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sendar unsubscribe</title><h1>Sendar email preferences</h1>${text}`,{status,headers});
export async function onRequest({request,env}){
 if(!['GET','HEAD','POST'].includes(request.method))return page(405,'<p>Method not allowed.</p>');
 const token=new URL(request.url).pathname.match(/^\/unsubscribe\/([a-f0-9-]{36})\.([a-f0-9]{64})$/i);
 try{
  if(!token||!await validUnsubscribe(env,token[1],token[2]))return page(404,'<p>Invalid unsubscribe link.</p>');
  const job=await env.DB.prepare('SELECT workspace_id,recipient FROM customer_outbox WHERE id=? AND campaign_id IS NOT NULL').bind(token[1]).first();
  if(!job)return page(200,'<p>This mailing record is no longer available. Contact the sender to manage your subscription.</p>');
  if(request.method==='HEAD')return new Response(null,{headers});
  if(request.method==='GET')return page(200,'<p>Stop future marketing from this Sendar workspace. Opening this page has not changed your subscription.</p><form method="post"><input type="hidden" name="List-Unsubscribe" value="One-Click"><button type="submit">Unsubscribe from marketing</button></form>');
  await suppressCustomerRecipient(env.DB,job.workspace_id,job.recipient,'recipient-link');
  return page(200,'<p>You are unsubscribed. Future marketing from this workspace is blocked. A message already in flight may still arrive.</p>');
 }catch{return page(503,'<p>Could not save your preference. Please retry shortly.</p>');}
}
