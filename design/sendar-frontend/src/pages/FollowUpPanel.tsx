import {useRef,useState} from 'react';
import {Send} from 'lucide-react';

type Batch = {id:string;fileName:string;leadCount:number};
type Campaign = {id:string;name:string;status:string;created:string;send_kind?:string;sent:number;pending?:number;inFlight?:number};
type State = {
  leadImportBatches?:Batch[];
  campaigns?:Campaign[];
  capabilities?:{campaignSending?:boolean};
};

export function FollowUpPanel({data,loading,onRefresh}:{data:State|null;loading:boolean;onRefresh:()=>Promise<State>}){
  const [sourceCampaignId,setSourceCampaignId]=useState('');
  const [batchIds,setBatchIds]=useState<string[]>([]);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [feedback,setFeedback]=useState<{text:string;error:boolean}|null>(null);
  const request=useRef<{input:string;id:string}|null>(null);
  const campaigns=(data?.campaigns??[]).filter(campaign=>['Complete','Needs review'].includes(campaign.status) && !Number(campaign.pending||0) && !Number(campaign.inFlight||0) && Number(campaign.sent)>0 && campaign.send_kind!=='follow-up');
  const canSend=data?.capabilities?.campaignSending!==false;

  async function submit(){
    if(busy||!canSend||!sourceCampaignId||!message.trim())return;
    setBusy(true);
    setFeedback(null);
    const input=JSON.stringify({sourceCampaignId,batchIds,message});
    if(request.current?.input!==input)request.current={input,id:crypto.randomUUID()};
    try{
      const response=await fetch('/api/campaign/follow-up',{
        method:'POST',
        credentials:'same-origin',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({sourceCampaignId,batchIds,message,requestId:request.current.id})
      });
      const result=await response.json();
      if(!response.ok)throw Error(result.error||'Could not prepare the follow-up.');
      request.current=null;
      setMessage('');
      setFeedback({text:'Follow-up accepted. Check Sending activity for progress.',error:false});
      await onRefresh().catch(()=>{});
    }catch(error){
      setFeedback({text:error instanceof Error?error.message:'Could not prepare the follow-up.',error:true});
    }finally{
      setBusy(false);
    }
  }

  return <section className="card panel follow-up-panel">
    <div className="panel-head"><div><h2>Follow up on a previous campaign</h2><p>Each follow-up replies to the original campaign email from the same mailbox. Sendar skips recipients whose replies it has synced.</p></div></div>
    {loading?<p role="status">Loading completed campaigns…</p>:!canSend?<p>Campaign sending is currently disabled.</p>:!campaigns.length?<p>No original campaigns with confirmed sends and an empty queue are available.</p>:<form className="follow-up-form" onSubmit={event=>{event.preventDefault();void submit();}}>
      <label className="form-label">Original campaign<select required value={sourceCampaignId} disabled={busy} onChange={event=>setSourceCampaignId(event.target.value)}>
        <option value="">Choose an original campaign</option>
        {campaigns.map(campaign=><option key={campaign.id} value={campaign.id}>{campaign.name} · {new Date(campaign.created).toLocaleDateString()} · {Number(campaign.sent).toLocaleString()} sent</option>)}
      </select></label>
      {!!data?.leadImportBatches?.length&&<fieldset className="follow-up-list"><legend>Limit to selected lists (optional)</legend>
        {data.leadImportBatches.map(batch=><label key={batch.id}>
          <input type="checkbox" disabled={busy} checked={batchIds.includes(batch.id)} onChange={event=>setBatchIds(current=>event.target.checked?[...current,batch.id]:current.filter(id=>id!==batch.id))}/>
          <span>{batch.fileName}</span>
        </label>)}
      </fieldset>}
      <label className="form-label">Follow-up message<textarea required value={message} onChange={event=>setMessage(event.target.value)} disabled={busy} rows={6} maxLength={20000} placeholder="Write your reply. Use {Name} to personalize it."/></label>
      <div className="modal-actions"><button className="btn primary" type="submit" disabled={busy||!sourceCampaignId||!message.trim()}><Send size={15}/>{busy?'Preparing…':'Prepare follow-up'}</button></div>
    </form>}
    {feedback&&<p role={feedback.error?'alert':'status'} className="follow-up-feedback">{feedback.text}</p>}
  </section>;
}
