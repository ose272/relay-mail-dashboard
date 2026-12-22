export async function onRequest({request,env}){
 if(!['GET','HEAD'].includes(request.method))return new Response('Method not allowed.',{status:405,headers:{Allow:'GET, HEAD','Cache-Control':'no-store'}});
 return env.ASSETS.fetch(new Request(new URL('/index.html',request.url),{method:request.method}));
}
