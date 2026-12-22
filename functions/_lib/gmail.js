import {createGmailTrashSession} from './gmail-trash.js';
import {extractBounceReports} from '../../src/bounces.mjs';
import {classifyIncomingReply} from '../../src/reply-classification.mjs';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';

const messageLimit = 25;
const messageSizeLimit = 12_000;
const messageSourceLimit = 256_000;

function createImapClient(email, password) {
  return new ImapFlow({
    host: 'imap.gmail.com',
    port: 993,
    secure: true,
    auth: { user: email, pass: password },
    logger: false,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000,
    maxLiteralSize: 1_000_000,
    maxResponseSize: 12_000_000
  });
}

function createSmtpTransport(email, password) {
  // Gmail submission should identify the authenticated domain, not Sendar's
  // web host. The old `sendar.com.de` EHLO name does not match the outbound
  // SMTP identity and can look like a forged relay to reputation systems.
  const submissionName = String(email).split('@')[1] || 'localhost';
  return nodemailer.createTransport({
    host: 'smtp.gmail.com',
    name: submissionName,
    port: 587,
    secure: false,
    requireTLS: true,
    auth: { user: email, pass: password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 20_000
  });
}

export async function verifyGmailCredentials(email, password) {
  const client = createImapClient(email, password);
  let connected = false;
  try {
    await client.connect();
    connected = true;
    const lock = await client.getMailboxLock('INBOX', { readOnly: true, acquireTimeout: 10_000 });
    lock.release();
  } finally {
    if (connected) await client.logout();
  }

  const transport = createSmtpTransport(email, password);
  console.info('Auth SMTP credential length', email, password ? String(password).length : 0);
  try {
    await transport.verify();
    return { imap: true, smtp: true };
  } catch {
    return { imap: true, smtp: false };
  } finally {
    transport.close();
  }
}

function connectionErrorDetails(error) {
  return {
    code: String(error.responseCode || error.code || 'CONNECTION_ERROR').slice(0, 40),
    message: String(error.response || error.message || 'Connection failed.').replace(/\s+/g, ' ').slice(0, 240)
  };
}

export async function checkGmailHealth(email, password) {
  const client = createImapClient(email, password);
  let connected = false;
  let imapError = null;
  try {
    await client.connect();
    connected = true;
    const lock = await client.getMailboxLock('INBOX', { readOnly: true, acquireTimeout: 10_000 });
    lock.release();
  } catch (error) {
    imapError = connectionErrorDetails(error);
  } finally {
    if (connected) {
      try {
        await client.logout();
      } catch (error) {
        if (!imapError) imapError = connectionErrorDetails(error);
      }
    }
  }

  const transport = createSmtpTransport(email, password);
  let smtpError = null;
  try {
    await transport.verify();
  } catch (error) {
    smtpError = connectionErrorDetails(error);
  } finally {
    transport.close();
  }

  return { imap: !imapError, smtp: !smtpError, imapError, smtpError };
}

async function fetchRecentMailbox(email, password, mailboxPath, checkpoint, bouncesOnly = false, sharedClient = null, cache = new Map(), {recentOnly = false, customerMailbox = false} = {}) {
  const client = sharedClient || createImapClient(email, password);
  let connected = false;
  try {
    if(!sharedClient){await client.connect();connected=true;}
    if (!mailboxPath) {
      const sentFolder = (await client.list()).find(folder => folder.specialUse === '\\Sent');
      if (!sentFolder) throw new Error('Gmail Sent folder was not found.');
      mailboxPath = sentFolder.path;
    }
    const lock = await client.getMailboxLock(mailboxPath, { readOnly: true, acquireTimeout: 10_000 });
    try {
      const total = client.mailbox?.exists ?? 0;
      const uidValidity = String(client.mailbox?.uidValidity ?? 'unknown');
      const latestUid = Math.max(0, (client.mailbox?.uidNext ?? 1) - 1);
      const savedUid = Number.isSafeInteger(Number(checkpoint.uid)) ? Number(checkpoint.uid) : 0;
      const sameMailbox = checkpoint.uid > 0 && checkpoint.uidValidity === uidValidity;
      const firstUid = customerMailbox ? recentOnly ? Math.max(1, latestUid - messageLimit * 4 + 1) : sameMailbox ? savedUid + 1 : 1 : savedUid + 1;
      const lastUid = customerMailbox ? recentOnly ? latestUid : Math.min(latestUid, firstUid + messageLimit * 4 - 1) : sameMailbox ? Math.min(latestUid, savedUid + messageLimit) : latestUid;
      if (firstUid > latestUid) return { messages: [], checked: 0, uid: savedUid, uidValidity, more: false };
      if (!total) return { messages: [], checked: 0, uid: latestUid, uidValidity, more: false };

      let bounceUids=[];
      if(bouncesOnly){
        const found=await client.search({...(sameMailbox?{uid:`${firstUid}:${latestUid}`}:{since:new Date(Date.now()-30*86400000)}),or:[{from:'mailer-daemon'},{from:'postmaster'}]},{uid:true});
        bounceUids=(found || []).filter(uid=>!sameMailbox || uid>checkpoint.uid).sort((a,b)=>a-b);
        if(!bounceUids.length)return {messages:[],checked:0,uid:latestUid,uidValidity,more:false};
      }
      let pendingUids=[];
      if(!bouncesOnly&&(customerMailbox||sameMailbox)){
        const found=await client.search({uid:`${firstUid}:${lastUid}`},{uid:true});
        if(found===false||!Array.isArray(found))throw new Error('The mailbox did not return a complete UID search result.');
        pendingUids=found.filter(uid=>Number.isSafeInteger(uid)&&uid>=firstUid&&uid<=lastUid).sort((a,b)=>a-b);
      }
      const selectedUids = recentOnly ? pendingUids.slice(-messageLimit) : pendingUids.slice(0,messageLimit);
      if(!bouncesOnly&&customerMailbox&&!pendingUids.length){
        return {messages:[],checked:0,uid:recentOnly?savedUid:lastUid,uidValidity,more:!recentOnly&&lastUid<latestUid};
      }
      if(!bouncesOnly&&sameMailbox&&!pendingUids.length)return {messages:[],checked:0,uid:latestUid,uidValidity,more:false};
      const firstSequence = Math.max(1, total - messageLimit + 1);
      const range = bouncesOnly ? bounceUids.slice(0,messageLimit).join(',') : customerMailbox||sameMailbox ? selectedUids.join(',') : `${firstSequence}:${total}`;
      const cached=bouncesOnly?bounceUids.slice(0,messageLimit).map(uid=>cache.get(`${mailboxPath}:${uidValidity}:${uid}`)).filter(Boolean):[];
      const missingRange=bouncesOnly?bounceUids.slice(0,messageLimit).filter(uid=>!cache.has(`${mailboxPath}:${uidValidity}:${uid}`)).join(','):range;
      const fetched = missingRange ? await client.fetchAll(missingRange, {
        uid: true,
        threadId: true,
        envelope: true,
        internalDate: true,
        flags: true,
        labels: true,
        source: {maxLength:messageSourceLimit}
      }, (customerMailbox||sameMailbox||bouncesOnly) ? { uid: true } : undefined) : [];
      const fetchedByUid = new Map(fetched.map(item => [item.uid, item]));
      const messages = [...cached];
      const inspectedUids=bouncesOnly?bounceUids.slice(0,messageLimit):customerMailbox||sameMailbox?selectedUids:fetched.map(item=>item.uid).sort((a,b)=>a-b);
      let inspectedUid=recentOnly?savedUid:(customerMailbox&&!pendingUids.length?lastUid:pendingUids.length?pendingUids[0]-1:savedUid);
      for (const uid of inspectedUids) {
        const item=fetchedByUid.get(uid)||cache.get(`${mailboxPath}:${uidValidity}:${uid}`);
        if(!item?.source)break;
        const parsed=await parseMailboxMessage(item,mailboxPath,uidValidity);
        messages.push(parsed);
        inspectedUid=uid;
        cache.set(`${mailboxPath}:${uidValidity}:${uid}`,parsed);
      }
      const syncUid=bouncesOnly?(inspectedUids.length&&inspectedUid===inspectedUids.at(-1)?inspectedUid:savedUid):recentOnly?savedUid:customerMailbox?inspectedUid:sameMailbox?inspectedUid:messages.reduce((max,message)=>Math.max(max,Number(message.externalId.split(':').at(-1))||0),savedUid);
      const more=bouncesOnly?bounceUids.length>messageLimit:recentOnly?false:customerMailbox?(inspectedUid<lastUid||pendingUids.length>selectedUids.length||lastUid<latestUid):sameMailbox?pendingUids.length>selectedUids.length:syncUid<latestUid;
      return {
        messages,
        mailboxPath,
        checked: messages.length,
        uid: syncUid,
        uidValidity,
        more
      };
    } finally {
      lock.release();
    }
  } finally {
    if (connected) await client.logout();
  }
}

export async function fetchRecentInbox(email, password, checkpoint) {
  return fetchRecentMailbox(email, password, 'INBOX', checkpoint);
}

export async function fetchRecentBounces(email,password,checkpoint){
 return fetchRecentMailbox(email,password,'INBOX',checkpoint,true);
}

export async function fetchRecentSent(email, password, checkpoint) {
  return fetchRecentMailbox(email, password, '', checkpoint);
}

export async function sendThreadReply({ email, password, to, subject, text, inReplyTo, references, messageId, unsubscribeUrl }) {
  const transport = createSmtpTransport(email, password);
  try {
    return await transport.sendMail({
      from: email,
      replyTo: email,
      to,
      ...(subject ? {subject} : {}),
      text,
      inReplyTo: inReplyTo || undefined,
      references: references.length ? references : undefined,
      ...(unsubscribeUrl ? {headers:{'List-Unsubscribe':'<'+unsubscribeUrl+'>','List-Unsubscribe-Post':'List-Unsubscribe=One-Click'}} : {}),
      messageId
    });
  } finally {
    transport.close();
  }
}

// Shared Sendar account notices use a dedicated service mailbox configured as
// Pages secrets; customer mailbox credentials are never used for these emails.
export async function sendAccountNotice({ email, password, to, subject, text, env, requireBrevo = false, useGmail = false }) {
  const brevoKey = String(env?.BREVO_API_KEY || '').trim();
  if (!useGmail && brevoKey) {
    const result = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': brevoKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ sender: { email }, to: [{ email: to }], subject, textContent: text })
    });
    if (requireBrevo) {
      console.info('Brevo verification HTTP status', result.status);
      if (!result.ok) {
        const error = await result.json().catch(() => null);
        const code = [
          'account_under_validation', 'document_not_found', 'forbidden',
          'invalid_parameter', 'missing_parameter', 'not_enough_credits',
          'permission_denied', 'unauthorized'
        ].includes(error?.code) ? error.code : 'unknown';
        const message = typeof error?.message === 'string' ? error.message : '';
        const reasons = [
          ['transactional sending disabled or pending activation', /(?:smtp|transactional).*(?:not activated|not yet activated|disabled|suspended|not enabled|not been activated|not available|not allowed|validation)/i],
          ['sender rejected', /sender|from address|from email/i],
          ['recipient rejected', /recipient|blacklist|blocklist/i],
          ['sending limit reached', /credit|quota|send limit|daily limit/i],
          ['IP authorization', /unrecogni[sz]ed ip|ip address|allow.list/i],
          ['API credential rejected', /api.?key|credential|unauthorized/i],
          ['required request field missing', /missing|required/i],
          ['request field invalid', /invalid|malformed/i]
        ];
        const reason = reasons.find(([, pattern]) => pattern.test(message))?.[0] || 'unclassified';
        console.warn('Brevo verification rejection', code, reason);
        throw new Error('Brevo delivery rejected');
      }
    }
    if (result.ok) return result.json();
  }
  if (requireBrevo) throw new Error('Brevo delivery is not configured');
  const resendKey = String(env?.RESEND_API_KEY || '').trim();
  if (!useGmail && resendKey) {
    const result = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: email, to: [to], subject, text })
    });
    if (!result.ok) throw new Error(`Resend_${result.status}`);
    return result.json();
  }
  const transport = createSmtpTransport(email, password);
  try {
    const result = await transport.sendMail({ from: email, to, subject, text });
    if (useGmail) console.info('Gmail accepted account email');
    return result;
  } catch (error) {
    if (useGmail) {
      const status = Number.isInteger(error?.responseCode) ? error.responseCode : 'unavailable';
      console.warn('Gmail account email SMTP status', status);
    }
    throw error;
  } finally {
    transport.close();
  }
}

export function createCampaignMessageOptions({ email, to, subject, text, messageId, html, unsubscribeUrl }) {
  const options = { from: email, replyTo: email, to, text, messageId, html };
  if (unsubscribeUrl) {
    options.headers = {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click'
    };
  }
  if (subject?.trim()) options.subject = subject.trim();
  return options;
}

export async function sendCampaignMessage({ email, password, to, subject, text, messageId, html, unsubscribeUrl }) {
  const transport = createSmtpTransport(email, password);
  try {
    return await transport.sendMail(createCampaignMessageOptions({ email, to, subject, text, messageId, html, unsubscribeUrl }));
  } finally {
    transport.close();
  }
}

// One authenticated session per account. Sent reconciliation is opt-in, except
// when a known uncertain campaign attempt needs evidence from the Sent folder.
function retryableMailError(error){return /^(?:NOCONNECTION|ETIMEOUT|ETIMEDOUT|ECONNRESET|ECONNREFUSED|EAI_AGAIN|SOCKET|CONNECTIONCLOSED)$/i.test(String(error?.code || ''));}
export async function fetchAccountMail(email,password,checkpoints,{includeSent=false,client,createClient=createImapClient,retryDelayMs=250}={}){
 const result={incoming:null,bounceInbox:null,sent:null,inboxError:null,bounceError:null,sentError:null};
 const cache=new Map();
 for(let attempt=0;attempt<2;attempt++){
  if(attempt)await new Promise(resolve=>setTimeout(resolve,retryDelayMs));
  const current=attempt===0 && client?client:createClient(email,password);let connected=false,broken=null;
  try{
   await current.connect();connected=true;
   for(const [key,errorKey,path,checkpoint,bounces] of [['incoming','inboxError','INBOX',checkpoints.inbox,false],['bounceInbox','bounceError','INBOX',checkpoints.bounces,true],...(includeSent?[['sent','sentError','',checkpoints.sent,false]]:[])]){
    if(result[key])continue;
    if(broken){result[errorKey]=broken;continue;}
    try{result[key]=await fetchRecentMailbox(email,password,path,checkpoint,bounces,current,cache);result[errorKey]=null;}
    catch(error){result[errorKey]=error;if(retryableMailError(error))broken=error;}
   }
  }catch(error){for(const [key,errorKey] of [['incoming','inboxError'],['bounceInbox','bounceError'],...(includeSent?[['sent','sentError']]:[])])if(!result[key])result[errorKey]=error;}
  finally{if(connected)await current.logout().catch(()=>{});current.close?.();}
  if(![result.inboxError,result.bounceError,result.sentError].some(retryableMailError))break;
 }
 return result;
}

// Customer inboxes use app passwords. Read Gmail's All Mail and Spam folders
// with independent UID checkpoints so archived and spam replies are included.
export async function fetchCustomerMailbox(email,password,checkpoints,{client,createClient=createImapClient,includeSpam=true,repairRecent=false}={}){
 const current=client||createClient(email,password);let connected=false;
 try{
  await current.connect();connected=true;
  const folders=await current.list();
  const all=folders.find(folder=>folder.specialUse==='\\All')||folders.find(folder=>/all mail/i.test(folder.name||folder.path||''));
  const sent=folders.find(folder=>folder.specialUse==='\\Sent')||folders.find(folder=>/^sent(?: mail)?$/i.test(folder.name||folder.path||''));
  const spam=folders.find(folder=>folder.specialUse==='\\Junk')||folders.find(folder=>/^(spam|junk)$/i.test(folder.name||folder.path||''));
  const cache=new Map(),results={};
  const trash=folders.find(folder=>folder.specialUse==='\\Trash')||folders.find(folder=>/^(trash|deleted)$/i.test(folder.name||folder.path||''));
  const sources=[['inbox','INBOX'],...(all?[['all',all.path]]:[]),...(sent?[['sent',sent.path]]:[]),...(includeSpam&&spam?[['spam',spam.path]]:[]),...(trash?[['trash',trash.path]]:[])];
  for(const [key,folder] of sources){
   results[key]=await fetchRecentMailbox(email,password,folder,checkpoints[key]||{uid:0},false,current,cache,{customerMailbox:true});
  }
  // Revisit the latest messages without changing the incremental cursor.
  const repair=[];
  if(repairRecent){
   for(const [key,path] of sources){
    if(!checkpoints[key]?.uid)continue;
    repair.push(await fetchRecentMailbox(email,password,path,checkpoints[key],false,current,cache,{recentOnly:true,customerMailbox:true}));
   }
  }
  const messagesById=new Map();
  for(const result of [...repair,...Object.values(results)])for(const message of result.messages){
   const id=message.messageId||message.externalId;
   const prior=messagesById.get(id);
   if(!prior)messagesById.set(id,message);
  else{if(!prior.providerThreadId&&message.providerThreadId)prior.providerThreadId=message.providerThreadId;prior.inInbox=prior.inInbox||message.inInbox;prior.inTrash=prior.inTrash||message.inTrash;}
  }
  const messages=[...messagesById.values()];
  return {messages,checked:[...Object.values(results),...repair].reduce((total,result)=>total+result.checked,0),folders:Object.fromEntries([...Object.entries(checkpoints),...Object.entries(results).map(([key,result])=>[key,{uid:result.uid,uidValidity:result.uidValidity}])]),hasMore:Object.values(results).some(result=>result.more),folderErrors:{}};
 }finally{if(connected)await current.logout().catch(()=>{});current.close?.();}
}

export function createCustomerMailboxTrashSession(email,password,options={}) {
 return createGmailTrashSession(email,password,{createClient:createImapClient,...options});
}
export async function moveCustomerMailboxThreadToTrash(email,password,messageIds,options={}) {
 const session=createCustomerMailboxTrashSession(email,password,options);
 try {return await session.move(messageIds,options);} finally {session.close();}
}

async function parseMailboxMessage(item,mailboxPath,uidValidity){
        const parsed = await simpleParser(item.source, { skipHtml: true, skipImageLinks: true });
        const sender = parsed.from?.value?.[0];
        const fromAddress = sender?.address?.toLowerCase() || '';
        const recipients = [...(parsed.to?.value || []), ...(parsed.cc?.value || [])]
          .map(recipient => recipient.address?.toLowerCase())
          .filter(Boolean);
        return {
          providerThreadId:item.threadId?String(item.threadId):'',
          externalId: `${mailboxPath === 'INBOX' ? 'INBOX' : `MAILBOX:${mailboxPath}`}:${uidValidity}:${item.uid}`,
          subject: parsed.subject || item.envelope?.subject || 'No subject',
          fromName: sender?.name || '',
          fromAddress,
          replyKind:classifyIncomingReply(parsed),
          toAddresses: [...new Set(recipients)],
          date: item.internalDate?.toISOString() || parsed.date?.toISOString() || new Date().toISOString(),
          text: (parsed.text || '').slice(0, messageSizeLimit),
          messageId: parsed.messageId || '',
          inReplyTo: parsed.inReplyTo || '',
          references: Array.isArray(parsed.references) ? parsed.references : parsed.references ? [parsed.references] : [],
          bounceReports: mailboxPath==='INBOX' ? extractBounceReports({fromAddress,text:parsed.text || '',attachments:parsed.attachments,inReplyTo:parsed.inReplyTo,references:Array.isArray(parsed.references)?parsed.references:[]}) : [],
          inInbox:mailboxPath==='INBOX'||Boolean(item.labels?.has('\\Inbox')||item.labels?.has('INBOX')),
          inTrash:/trash|deleted/i.test(mailboxPath),
          unread: !item.flags?.has('\\Seen')
        };
}

export async function fetchGmailConversation(email,password,{providerThreadId,messageId,beforeUid=0,afterUid=0,uidValidity:previousValidity},{client=createImapClient(email,password)}={}){
 let connected=false;
 try{
  await client.connect();connected=true;
  const folder=(await client.list()).find(f=>f.specialUse==='\\All');
  if(!folder)throw new Error('The Gmail All Mail folder is unavailable. Enable it in Gmail IMAP settings to load the complete conversation.');
  const lock=await client.getMailboxLock(folder.path,{readOnly:true,acquireTimeout:10000});
  try{
   const uidValidity=String(client.mailbox.uidValidity);
   if(beforeUid && previousValidity && previousValidity!==uidValidity)beforeUid=0;
   let threadId=providerThreadId;
   if(!threadId){
    if(!messageId)throw new Error('No message identifier is available for this conversation. Sync the inbox first.');
    const matches=await client.search({header:{'Message-ID':messageId}},{uid:true});
    if(!matches?.length)throw new Error('This conversation was not found in Gmail All Mail.');
    const message=await client.fetchOne(matches.at(-1),{threadId:true},{uid:true});threadId=message.threadId?String(message.threadId):'';
   }
   if(!threadId)throw new Error('Gmail did not return a conversation identifier.');
   const found=await client.search({threadId},{uid:true});
   const all=(found || []).sort((a,b)=>a-b);
   const eligible=all.filter(uid=>beforeUid?uid<beforeUid:previousValidity===uidValidity && afterUid?uid>afterUid:true);
   const chosen=eligible.slice(-100);
   const messages=[];for(let start=0;start<chosen.length;start+=25)messages.push(...await client.fetchAll(chosen.slice(start,start+25).join(','),{uid:true,threadId:true,envelope:true,internalDate:true,flags:true,source:{maxLength:messageSourceLimit}},{uid:true}));
   const parsed=[];for(const item of messages){if(item.source)parsed.push(await parseMailboxMessage(item,folder.path,uidValidity));}
   return {providerThreadId:threadId,uidValidity,lastUid:all.at(-1)||0,messages:parsed.sort((a,b)=>a.date.localeCompare(b.date)),more:eligible.length>chosen.length,beforeUid:eligible.length>chosen.length?chosen[0]:null};
  }finally{lock.release();}
 }finally{if(connected)await client.logout().catch(()=>{});else client.close?.();}
}
