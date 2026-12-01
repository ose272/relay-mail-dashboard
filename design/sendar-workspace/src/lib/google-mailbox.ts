import {api} from './api';
export async function connectGoogleMailbox(){
 const result=await api('oauth/google/start',{}),url=new URL(result.url);
 if(url.origin!=='https://accounts.google.com'||url.pathname!=='/o/oauth2/v2/auth')throw new Error('Unexpected Google authorization address.');
 window.location.assign(url.href);
}
