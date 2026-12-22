function removeRepeatedText(value) {
 const links = [];
 const linkTokens = new Map();
 const withLinkTokens = value.replace(/https?:\/\/[^\s)>]+/gi, url => {
  let key = url;
  try { const parsed = new URL(url); key = `${parsed.origin}${parsed.pathname}`; } catch { /* use full URL */ }
  let token = linkTokens.get(key);
  if (!token) {
   token = `__MAIL_LINK_${links.length}__`;
   linkTokens.set(key, token);
   let display = url;
   if (url.length > 160) {
    try { const parsed = new URL(url); display = `${parsed.origin}${parsed.pathname}${parsed.search ? '?…' : ''}`; }
    catch { display = `${url.slice(0, 140)}…`; }
   }
   links.push(display);
  }
  return token;
 });
 const emails = [];
 const emailTokens = new Map();
 const protectedText = withLinkTokens.replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, email => {
  const key = email.toLowerCase();
  let token = emailTokens.get(key);
  if (!token) {
   token = `__MAIL_EMAIL_${emails.length}__`;
   emailTokens.set(key, token);
   emails.push(email);
  }
  return token;
 }).replace(/[ \t]+([,.;!?])/g, '$1').replace(/[ \t]{2,}/g, ' ');
 const seen = new Set();
 const sentences = protectedText.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g) || [protectedText];
 const kept = [];
 for (const sentence of sentences) {
  const key = sentence.toLowerCase().replace(/__MAIL_(?:EMAIL|LINK)_\d+__/g, ' ')
   .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  if (key.length >= 28 && seen.has(key)) continue;
  if (key.length >= 28) seen.add(key);
  kept.push(sentence);
 }
 return kept.join('')
  .replace(/__MAIL_EMAIL_(\d+)__/g, (_match, index) => emails[Number(index)] || '')
  .replace(/__MAIL_LINK_(\d+)__/g, (_match, index) => links[Number(index)] || '');
}

/** Display one message at a time and trim quoted mail copied into its body. */
export function messageTextOnly(value = '') {
 const source=String(value).replace(/\r\n?/g,'\n');
 const lines=source.split('\n'),kept=[];
 for(let i=0;i<lines.length;i++){
  const line=lines[i];
  if(/^\s*(?:-{2,}\s*(?:Original Message|Forwarded message)\s*-{2,}|Begin forwarded message:)\s*$/i.test(line))break;
  if(/^\s*From:\s*\S/i.test(line)){
   const headers=lines.slice(i,i+9).join('\n');
   if(/^\s*(?:Sent|Date):/im.test(headers)&&/^\s*To:/im.test(headers)&&/^\s*Subject:/im.test(headers))break;
  }
  if(/^\s*(?:On\s|Le\s|Am\s)/i.test(line)){
   let end=i;while(end<Math.min(lines.length,i+6)&&!/(?:wrote:|a écrit\s*:|schrieb.*:)\s*$/i.test(lines[end]))end++;
   const header=lines.slice(i,end+1).join(' ');
   if(end<Math.min(lines.length,i+6)&&/@|\b(?:19|20)\d{2}\b|\b\d{1,2}:\d{2}\b|\b(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun),/i.test(header)){
    if(!lines.slice(end+1).some(item=>/^\s*>/.test(item)))break;
    i=end;continue;
   }
  }
  if(/^\s*>/.test(line))continue;
  kept.push(line);
 }
 let text=removeRepeatedText(kept.join('\n').replace(/\n{3,}/g,'\n\n').trim());
 // Some Gmail security alerts include the same body once as linked text and
 // again as plain text. If a long opening is repeated later in the body, keep
 // the first copy and its new message text only.
 const opening=text.slice(0,140).trim();
 if(opening.length>=100){
  const repeatedAt=text.toLowerCase().indexOf(opening.toLowerCase(),140);
  if(repeatedAt>=140&&text.length-repeatedAt>=Math.max(140,text.length*0.24))text=text.slice(0,repeatedAt).trim();
 }
 // Some providers concatenate a second plain-text copy with small link or
 // whitespace differences. Detect a repeated opening phrase as well, so a
 // single alert is never rendered as a huge duplicated thread.
 const words=text.match(/\S+/g)||[];
 if(words.length>=18){
  const prefix=words.slice(0,14).join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ' ).trim();
  const normalized=text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ');
  const repeated=normalized.indexOf(prefix,Math.max(80,prefix.length+1));
  if(prefix.length>=45&&repeated>=prefix.length){
   const rawPrefix=words.slice(0,14).join(' ');
   const rawAt=text.toLowerCase().indexOf(rawPrefix.toLowerCase(),80);
   if(rawAt>0) text=text.slice(0,rawAt).trim();
  }
 }
 return text;
}
