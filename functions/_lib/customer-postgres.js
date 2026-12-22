// Neon is retired. Customer data is served exclusively from Cloudflare D1.
function rewrite(sql){
 let index=0;
 let text=String(sql).replace(/\?/g,()=>`$${++index}`)
   .replace(/\s+COLLATE\s+NOCASE/gi,'')
   .replace(/\bAS\s+([a-z][a-zA-Z0-9]*[A-Z][a-zA-Z0-9]*)\b/g, 'AS "$1"')
   .replace(/\bMAX\(\s*0\s*,/gi,'GREATEST(0,');
 text=text.replace(/substr\(datetime\(([\w.]+),'\+1 hour'\),1,10\)/gi,"(($1::timestamptz AT TIME ZONE 'Africa/Lagos')::date::text)");
 return {text,index};
}
function statement(client,sql,args=[]){
 const translated=rewrite(sql);
 const run=()=>client.query(translated.text,args);
 return {
  __pg:true,
  bind:(...values)=>statement(client,sql,values),
  all:async()=>{const result=await run();return {results:result.rows,meta:{rows_read:result.rowCount||0}};},
  first:async column=>{const result=await run();const row=result.rows[0]||null;return column?(row?.[column]??null):row;},
  run:async()=>{const result=await run();return {meta:{changes:result.rowCount||0,rows_written:result.rowCount||0}};},
 };
}
export async function openCustomerDb(env){
 return null;
}
// This wrapper preserves public behavior while making batch statements inspectable.
function patchPrepare(db){const prepare=db.prepare;db.prepare=sql=>{const item=prepare(sql);const bind=item.bind;item.bind=(...args)=>{const bound=bind(...args);bound.__sql=sql;bound.__args=args;return bound;};item.__sql=sql;item.__args=[];return item;};return db;}
export async function openCustomerDbWithBatch(env){const db=await openCustomerDb(env);return db?patchPrepare(db):db;}
