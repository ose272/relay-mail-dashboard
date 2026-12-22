import {openCustomerDbWithBatch} from './customer-postgres.js';
import {campaignsEnabled} from './sendar-features.js';
import {meteredD1,readUsageDay,usageBudgets} from './usage-budget.js';
import {prepareCustomerCampaign,dispatchCustomerDelivery,settleCampaign} from './customer-sending.js';
import {digest} from './google-identity.js';

async function reassignQueuedFromUnavailableMailboxes(db, env, now){
  const stranded=(await db.prepare(`
    SELECT d.id,d.workspace_id,d.campaign_id
    FROM customer_outbox d
    JOIN customer_google_mailboxes m ON m.id=d.mailbox_id AND m.workspace_id=d.workspace_id
    JOIN customer_campaigns c ON c.id=d.campaign_id AND c.workspace_id=d.workspace_id
    WHERE d.status='queued' AND c.status IN('Sending','Scheduled','Needs review')
      AND COALESCE(json_extract(c.senders_json,'$.quotaAllocation'),0)=0
      AND (m.status<>'connected' OR m.paused=1)
    ORDER BY d.retry_after,d.created_at,d.id LIMIT 256
  `).all()).results;
  if(!stranded.length)return 0;
  const workspaces=[...new Set(stranded.map(job=>job.workspace_id))];
  let moved=0;
  for(const workspaceId of workspaces){
    const jobs=stranded.filter(job=>job.workspace_id===workspaceId);
    const accounts=(await db.prepare(`
      SELECT id,email FROM customer_google_mailboxes
      WHERE workspace_id=? AND status='connected' AND paused=0
        AND (auth_type='app_password' OR ?='1')
      ORDER BY connected_at,id LIMIT 1000
    `).bind(workspaceId,env.ALLOW_BACKGROUND_OAUTH==='1'?'1':'0').all()).results;
    if(!accounts.length)continue;
    const updates=[];
    for(let index=0;index<jobs.length;index++){
      const account=accounts[index%accounts.length];
      updates.push(db.prepare(`
        UPDATE customer_outbox
        SET mailbox_id=?,sender_hash=?,retry_after='0000',last_error='Reassigned from unavailable mailbox'
        WHERE id=? AND workspace_id=? AND status='queued'
      `).bind(account.id,await digest(String(account.email).toLowerCase()),jobs[index].id,workspaceId));
    }
    if(updates.length){await db.batch(updates);moved+=updates.length;}
  }
  return moved;
}

export async function customerSendTick({request,env,fetcher=fetch}){
 if(request.method!=='POST'||!env.BACKGROUND_CRON_SECRET||request.headers.get('Authorization')!=='Bearer '+env.BACKGROUND_CRON_SECRET)return Response.json({error:'Not authorized.'},{status:403});
 let meter,customerDb;const day=new Date().toISOString().slice(0,10);
 try{
  const initial=await readUsageDay(env.DB,day),limits=usageBudgets(env);if(initial.rows_read>=limits.reads||initial.rows_written>=limits.writes)return Response.json({held:true},{status:503});
  meter=meteredD1(env.DB,initial,limits);customerDb=await openCustomerDbWithBatch(env);const db=customerDb||meter.db,now=new Date().toISOString();let limit=256;try{const body=await request.json();if(Number.isInteger(body.limit))limit=Math.max(1,Math.min(256,body.limit));}catch{};
  const stale=(await db.prepare("SELECT id,workspace_id,campaign_id,status FROM customer_outbox WHERE status='sending' AND started_at<? ORDER BY started_at LIMIT 100").bind(new Date(Date.now()-600000).toISOString()).all()).results;
  if(stale.length){
   // Gmail may have accepted the message even when its response was lost.
   // Keep that uncertainty until Sent-folder evidence resolves it; sending
   // it again automatically can deliver a duplicate to the recipient.
   await db.batch(stale.filter(job=>job.status==='sending').map(job=>
    db.prepare("UPDATE customer_outbox SET status='uncertain',last_error='Gmail did not confirm delivery. Check Sent before any retry.' WHERE id=? AND workspace_id=? AND status='sending'")
      .bind(job.id,job.workspace_id)
   ));
   for(const job of stale)await settleCampaign(db,job.workspace_id,job.campaign_id);
  }
  const preparing=campaignsEnabled(env)?await db.prepare("SELECT id,workspace_id FROM customer_campaigns WHERE status='Preparing' AND (prepare_until IS NULL OR prepare_until<?) ORDER BY created_at LIMIT 1").bind(now).first():null;
  // Drain several preparation pages in one tick. A single 200-row page per
  // minute made large campaigns appear stuck for many minutes even though the
  // database work itself was healthy.
  if(preparing){
   for(let page=0;page<32;page++){
    const progress=await prepareCustomerCampaign(db,preparing.workspace_id,preparing.id,env);
    if(progress?.done||progress?.busy||progress?.status!=='Preparing')break;
   }
  }
  // A paused or disconnected sender must not strand the rest of a campaign.
  // Only queued work is moved; sent, sending and uncertain deliveries remain
  // untouched so this can never create a duplicate delivery.
  const reassigned=await reassignQueuedFromUnavailableMailboxes(db,env,now);
  // A review can resolve all uncertain deliveries while queued work remains.
  // Move that campaign back to Sending so a stale Needs review state cannot
  // strand the remaining queue or block a new campaign indefinitely.
  await db.prepare("UPDATE customer_campaigns SET status='Sending',next_send_at=NULL,updated_at=? WHERE status='Needs review' AND prepared_count>=planned_sends AND EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=customer_campaigns.id AND d.workspace_id=customer_campaigns.workspace_id AND d.status='queued') AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=customer_campaigns.id AND d.workspace_id=customer_campaigns.workspace_id AND d.status='uncertain')").bind(now).run();
  const jobs=(await db.prepare(`WITH due AS (
   SELECT d.id,d.workspace_id,d.campaign_id,d.retry_after,d.created_at,
    ROW_NUMBER() OVER (PARTITION BY d.sender_hash ORDER BY d.retry_after,d.created_at,d.id) AS sender_position,
    COUNT(*) OVER (PARTITION BY d.sender_hash) AS sender_pending
   FROM customer_outbox d
   WHERE d.status='queued' AND (d.retry_after<=? OR d.last_error='Existing sender hold')
    AND (d.campaign_id IS NULL OR (?=1 AND EXISTS(SELECT 1 FROM customer_campaigns c WHERE c.id=d.campaign_id AND c.workspace_id=d.workspace_id AND c.status IN('Sending','Scheduled','Needs review'))))
  )
  SELECT id,workspace_id,campaign_id,sender_pending FROM due WHERE sender_position=1
  ORDER BY retry_after,created_at,id LIMIT ?`).bind(now,Number(campaignsEnabled(env)),limit+1).all()).results;
  // Give each due sender a slot before considering more work from the same mailbox.
  const unique=jobs.slice(0,limit);let cursor=0,sent=0,uncertain=0,failed=0,deferred=0;
  // Each selected job belongs to a different sender lane. Neon can safely
  // fan these lanes out concurrently; the per-sender lock still prevents
  // duplicate sends from the same mailbox. D1 remains deliberately bounded.
  // One job per sender lane, with 256 lanes available. The sender lock still
  // prevents two deliveries from using the same mailbox concurrently.
  await Promise.all(Array.from({length:Math.min(256,unique.length)},async()=>{while(cursor<unique.length){const job=unique[cursor++];try{const result=await dispatchCustomerDelivery({env,db,id:job.id,workspaceId:job.workspace_id,legacyDb:meter.db,fetcher});sent+=Number(!!result.sent);uncertain+=Number(!!result.reviewPending);failed+=Number(!!result.failed);deferred+=Number(!!result.deferred);}catch{deferred++;}}}));
  const readyToSettle=(await db.prepare("SELECT c.id,c.workspace_id FROM customer_campaigns c WHERE c.status IN('Sending','Scheduled','Needs review') AND c.prepared_count>=c.planned_sends AND NOT EXISTS(SELECT 1 FROM customer_outbox d WHERE d.campaign_id=c.id AND d.workspace_id=c.workspace_id AND (d.status IN('queued','sending') OR (c.status='Needs review' AND d.status='uncertain'))) ORDER BY c.updated_at,c.id LIMIT 20").all()).results;
  for(const campaign of readyToSettle)await settleCampaign(db,campaign.workspace_id,campaign.id);
  return Response.json({ok:true,sent,uncertain,failed,deferred,reassigned,attempted:unique.length,hasMore:jobs.length>limit||unique.some(job=>Number(job.sender_pending)>1),preparing:!!preparing},{headers:{'Cache-Control':'no-store'}});
 }catch{return Response.json({error:'Customer send tick could not complete; queued work remains saved and unconfirmed messages require Sent-folder verification.'},{status:503});}
 finally{if(meter)await meter.flush(day).catch(()=>{});if(customerDb)await customerDb.close().catch(()=>{});}
}
