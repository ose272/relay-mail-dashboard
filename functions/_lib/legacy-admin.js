import {readSessionCookie,verifySession} from './auth.js';

// Exact origin only: never re-enable administrator access on Sendar or preview hosts.
export const legacyAdminHost='relay-mail-dashboard-9uo.pages.dev';
export function isLegacyAdminRequest(request){return new URL(request.url).hostname===legacyAdminHost;}

const json=(status,error)=>new Response(JSON.stringify({error}),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
async function asset(request,env,path){
 const response=await env.ASSETS.fetch(new Request(new URL(path,request.url),{method:request.method}));
 const headers=new Headers(response.headers);headers.set('Cache-Control','no-store');headers.set('X-Robots-Tag','noindex, nofollow');headers.set('X-Content-Type-Options','nosniff');headers.set('X-Frame-Options','DENY');
 return new Response(response.body,{status:response.status,headers});
}
export async function legacyAdminRequest({request,env,next}){
 const url=new URL(request.url),path=url.pathname;
 if(env.RELAY_MAIL_RETIRED==='1'){
  const scheduled=['/api/internal/privacy-cleanup','/api/internal/customer-send-tick'].includes(path);
  if(scheduled&&env.BACKGROUND_CRON_SECRET&&request.headers.get('Authorization')===`Bearer ${env.BACKGROUND_CRON_SECRET}`)return next();
  if(path.startsWith('/api/'))return json(scheduled?401:410,scheduled?'Not authorized.':'Relay Mail has been retired.');
  return new Response(null,{status:302,headers:{Location:'https://sendar.com.de/','Cache-Control':'no-store'}});
 }
 if(path.startsWith('/sendar')||path.startsWith('/api/auth/')||path.startsWith('/api/oauth/')||['/signup','/signup.html','/welcome','/welcome.html'].includes(path))return json(404,'This private Relay Mail workspace does not use Sendar customer accounts.');
 if(['GET','HEAD'].includes(request.method)&&['/login','/login.html','/signin','/signin.html'].includes(path))return asset(request,env,'/relay-admin/signin/');
 if(path==='/api/login'||path==='/api/logout')return next();
 if(path.startsWith('/track/open/')||path.startsWith('/track/click/')||path==='/track/open')return next();
 if(['/api/internal/send-tick','/api/internal/prepare-tick','/api/internal/privacy-cleanup','/api/internal/customer-send-tick'].includes(path)&&env.BACKGROUND_CRON_SECRET&&request.headers.get('Authorization')===`Bearer ${env.BACKGROUND_CRON_SECRET}`)return next();
 if(!env.DB||!env.DASHBOARD_PASSWORD||env.DASHBOARD_PASSWORD.length<10)return json(503,'Relay Mail administrator setup is incomplete.');
 // Customer cookies are deliberately ignored: they never authorize owner data.
 if(!await verifySession(readSessionCookie(request),env.DASHBOARD_PASSWORD)){
  if(path.startsWith('/api/'))return json(401,'Please sign in to Relay Mail.');
  return Response.redirect(new URL('/login',url),302);
 }
 if(['GET','HEAD'].includes(request.method)&&['/','/index.html','/relay-admin','/relay-admin/'].includes(path))return asset(request,env,'/relay-admin/');
 return next();
}
