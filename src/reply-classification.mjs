// Classification uses MIME headers, not an AI guess about message wording.
// A candidate is not proof of a human: nonstandard automation can omit headers.
export function classifyIncomingReply(parsed){
 const headers=parsed.headers;
 if(!headers?.get)return 'unverified';
 const value=name=>String(headers.get(name)||'').trim().toLowerCase();
 const type=headers.get('content-type'),contentType=String(type?.value||type||'').toLowerCase();
 const addresses=parsed.from?.value||[];
 if(addresses.length!==1)return 'unverified';
 const sender=String(addresses[0].address||'').toLowerCase();
 if(/^(?:mailer-daemon|postmaster)@/.test(sender)||contentType.includes('multipart/report')||contentType.includes('delivery-status')||contentType.includes('disposition-notification'))return 'system';
 const submitted=value('auto-submitted').split(';')[0].trim();
 if(submitted&&submitted!=='no')return 'automatic';
 if(['x-autoreply','x-autorespond','x-auto-response','x-auto-reply'].some(name=>{const v=value(name);return v&&!['no','false','0'].includes(v);}))return 'automatic';
 if(/^(?:bulk|list|junk|auto_reply|auto-reply)$/.test(value('precedence'))||value('list-id')||headers.get('list')?.id||value('feedback-type'))return 'automatic';
 if(/^\s*(?:automatic reply|auto(?:matic)?[ -]?response|out of (?:the )?office|delivery status notification|undeliver(?:able|ed)|read receipt)\s*[:\-]/i.test(parsed.subject||''))return 'automatic';
 return 'candidate';
}
