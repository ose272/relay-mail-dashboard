async function serveApp(request,env){
 const page=await env.ASSETS.fetch(new Request(new URL('/approved-ui/index.html',request.url),{method:request.method}));
 const headers=new Headers(page.headers);headers.set('Cache-Control','no-store');headers.set('X-Content-Type-Options','nosniff');headers.set('Referrer-Policy','same-origin');
 return new Response(page.body,{status:page.status,headers});
}
export async function onRequest({request,env}){
 if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed.',{status:405,headers:{Allow:'GET, HEAD'}});
 return serveApp(request,env);
}
