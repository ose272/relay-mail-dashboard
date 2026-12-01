export const consentEligible=(alias='l')=>`EXISTS(SELECT 1 FROM customer_lead_batches b WHERE b.id=${alias}.batch_id AND b.workspace_id=${alias}.workspace_id AND b.consent_confirmed=1 AND b.consent_business<>'' AND b.consent_source<>'' AND b.consent_at IS NOT NULL) AND NOT EXISTS(SELECT 1 FROM customer_suppressions s WHERE s.workspace_id=${alias}.workspace_id AND s.email=${alias}.email COLLATE NOCASE)`;
const encoder=new TextEncoder();
const signingKey=env=>{const secret=env.GOOGLE_OAUTH_ENCRYPTION_KEY;if(typeof secret!=='string'||secret.length<32)throw Error('Unsubscribe signing is not configured.');return crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);};
export async function unsubscribeUrl(env,id){const signature=new Uint8Array(await crypto.subtle.sign('HMAC',await signingKey(env),encoder.encode('sendar-unsubscribe:'+id)));return `https://sendar.com.de/unsubscribe/${id}.${Array.from(signature,b=>b.toString(16).padStart(2,'0')).join('')}`;}
export async function validUnsubscribe(env,id,signature){if(!/^[a-f0-9-]{36}$/i.test(id)||!/^[a-f0-9]{64}$/i.test(signature))return false;return crypto.subtle.verify('HMAC',await signingKey(env),Uint8Array.from(signature.match(/../g),v=>parseInt(v,16)),encoder.encode('sendar-unsubscribe:'+id));}
export async function suppressCustomerRecipient(db,workspaceId,email,source){
 const normalized=email.toLowerCase();await db.batch([
  db.prepare('INSERT INTO customer_suppressions(workspace_id,email,created_at,source) VALUES(?,?,?,?) ON CONFLICT(workspace_id,email) DO NOTHING').bind(workspaceId,normalized,new Date().toISOString(),source),
  db.prepare("UPDATE customer_outbox SET status='cancelled',last_error='Recipient unsubscribed' WHERE workspace_id=? AND recipient=? COLLATE NOCASE AND campaign_id IS NOT NULL AND status='queued'").bind(workspaceId,normalized)
 ]);
}
