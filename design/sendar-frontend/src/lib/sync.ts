export type MailboxSyncResult={imported:number;checked:number;caughtUp:boolean;lastSyncAt:string|null;skipped?:boolean};
type SyncOptions={signal?:AbortSignal;automatic?:boolean;onProgress?:(progress:MailboxSyncResult)=>void};

export async function syncMailboxAccount(accountId:string,maxBatches=5,{signal,automatic=false,onProgress}:SyncOptions={}):Promise<MailboxSyncResult>{
  let imported=0,checked=0,more=false,lastSyncAt:string|null=null;
  for(let batch=0;batch<maxBatches;batch++){
    const deadline=AbortSignal.timeout(180_000);
    const requestSignal=signal?AbortSignal.any([signal,deadline]):deadline;
    let data:any;
    try{
      const response=await fetch('/api/mail/sync',{
        method:'POST',credentials:'same-origin',cache:'no-store',signal:requestSignal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({accountId,...(automatic?{mode:'inbox',repairRecent:batch===0}:{manual:true,repairRecent:batch===0}),includeSent:true})
      });
      data=await response.json();
      if(response.ok&&data.skipped){return {imported,checked,caughtUp:true,lastSyncAt,skipped:true};}
      if(!response.ok||data.busy)throw new Error(data.busy?'This mailbox is already syncing. Try again shortly.':typeof data.error==='string'?data.error:'Mailbox sync failed.');
    }catch(error){
      if(deadline.aborted&&!signal?.aborted)throw new Error('Gmail sync is taking longer than expected. Try again shortly to continue from saved progress.');
      throw error;
    }
    imported+=Number(data.imported??data.synced??0);checked+=Number(data.checked||0);more=Boolean(data.more??data.hasMore);
    if(typeof data.lastSyncAt==='string')lastSyncAt=data.lastSyncAt;
    onProgress?.({imported,checked,caughtUp:!more,lastSyncAt});
    if(!more)break;
  }
  return {imported,checked,caughtUp:!more,lastSyncAt};
}
