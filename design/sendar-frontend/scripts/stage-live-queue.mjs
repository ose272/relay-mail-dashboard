import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,readFile,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import ts from "typescript";
import {build} from "esbuild";

const hash = s => createHash("sha256").update(s).digest("hex");
const asset = "index-D2qLxOP6.js";
const original = await (await fetch("https://63ad315a.relay-mail-dashboard-9uo.pages.dev/approved-ui/assets/"+asset)).text();
assert.equal(hash(original),"e71899ea5b65e2c45cfdac38be960d9b7bcaacd3ce4ffbbd524da42c4898ac3d");
const start = original.indexOf("function Id({embedded:");
const end = original.indexOf('All contacts have been opened.',start);
assert.ok(start>0 && end>start);
const part = original.slice(start,end);
const begin = part.indexOf(',a.jsx("button",{type:"button",className:"button secondary"');
const finish = part.indexOf('m?a.jsx("p",{role:"status"',begin);
assert.ok(begin>0 && finish>begin);
const updated = (part.slice(0,begin)+']}),'+part.slice(finish))
  .replace('[y,E]=x.useState(""),','')
  .replace('Pg(be,()=>R)', 'Pg(be,()=>R,u)')
  .replace('m?a.jsx("p",{role:"status"', 'm&&!l.length?a.jsx("p",{role:"status"')
  .replace('children:_.length}', 'children:m&&!F?_.length+"…":_.length}');
const baseline=original.slice(0,start)+updated+original.slice(end);
assert.equal(hash(baseline),"64e115d61dec41ab1bf97149a11bb491598a798104e1868562213cad8ca64091");
const result = await build({
  entryPoints:["src/pages/ManualContactList.tsx"],
  bundle:true, format:"iife", globalName:"SendarQueue", write:false,
  outdir:"preview", minify:true, jsx:"automatic", external:["react","react/jsx-runtime"],
});
const component = result.outputFiles.find(file=>file.path.endsWith(".js")).text;
const styles = result.outputFiles.find(file=>file.path.endsWith(".css")).text;
const injection = `const manualReview=((require)=>{${component}
  const style=document.createElement("style");
  style.textContent=${JSON.stringify(styles)};
  document.head.appendChild(style);
  return SendarQueue;
})(name=>name==="react"?x:a);`;
const listStart = baseline.indexOf('a.jsx("div",{className:"manual-contact-sections"',start);
const listEnd = baseline.indexOf(':a.jsxs("div",{className:"empty-state"',listStart);
assert.ok(listStart>start && listEnd>listStart && listEnd-start<4000);
const extraSettings = ',{label:"Tracking preferences",slug:"tracking"},{label:"Sync preferences",slug:"sync"},{label:"Notification preferences",slug:"notifications"}';
assert.equal(baseline.split(extraSettings).length, 2);
const js = (baseline.slice(0,listStart)+'a.jsx(manualReview.ManualContactList,{contacts:l,loading:m})'+baseline.slice(listEnd))
  .replace(extraSettings, "")
  .replace("function Pd(){var zt,Yt;",()=>injection+"function Pd(){var zt,Yt;")
  .replace('[u,d]=x.useState("automatic")','[u,d]=x.useState(manualReview.readMode)')
  .replace('function Pd(){var zt,Yt;', 'function Pd(){var zt,Yt;x.useEffect(()=>manualReview.rememberMode(u));')
  .replace(',a.jsx("p",{children:"Each link opens your configured mail app with the recipient addressed."})','')
  .replace('className:"campaign-stop-cancel"', 'className:"btn secondary campaign-stop-cancel"');
assert.ok(js.includes("const manualReview=") && js.includes("manualReview.readMode") && js.includes("btn secondary campaign-stop-cancel"));
assert.ok(updated.includes("Pg(be,()=>R,u)") && updated.includes("m&&!l.length?") && updated.includes('m&&!F?'));
assert.ok(!js.includes("Open in Android sender") && !updated.includes("navigator.share"));
assert.ok(updated.includes("Restore all clicked") && updated.includes('children:"Restore"'));
assert.equal(ts.createSourceFile(asset,js,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS).parseDiagnostics.length,0);
const dir=await mkdtemp(join(tmpdir(),"sendar-queue-"));
await writeFile(join(dir,"queue.txt"),js,{flag:"wx"});
for(const file of ["worker.mjs","wrangler.jsonc"]){
  const template=await readFile(new URL("../../../scripts/manual-queue-worker/"+file,import.meta.url),"utf8");
  await writeFile(join(dir,file),template.replaceAll("index-qDJKWfLU","index-D2qLxOP6").replaceAll("queue-ada3678f","queue-"+hash(js).slice(0,8)),{flag:"wx"});
}
console.log(dir,hash(js));
