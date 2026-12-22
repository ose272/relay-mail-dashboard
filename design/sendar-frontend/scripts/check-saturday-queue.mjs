import {readFile, mkdtemp, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
import ts from "typescript";

const response = await fetch("https://eb223b7b.relay-mail-dashboard-9uo.pages.dev/approved-ui/assets/index-qDJKWfLU.js");
assert.equal(response.status, 200);
const original = await response.text();
assert.equal(createHash("sha256").update(original).digest("hex"),
  "b2388c1d4a60a62e2c1ee45dd19691986dbbf92ea034dc9c9c446981f8e47089");
const loader = stripTypeScriptTypes(await readFile(new URL("../src/pages/manualQueue.ts", import.meta.url), "utf8"))
  .replace("export async function loadManualQueue", "async function loadManualQueue");
const before = 'je("state?view=contacts&leadScope=active").then(E=>{y&&u(Array.isArray(E.leads)?E.leads:[])})';
const after = '(()=>{' + loader + '\nreturn loadManualQueue(je,()=>y,u)})().then(E=>{y&&u(E)})';
const index = original.indexOf(before);
assert.ok(index > original.indexOf("function Nd({embedded:") && index < original.indexOf("Contact queue"));
assert.equal(index, original.lastIndexOf(before));
const waiting = 'm?a.jsx("p",{role:"status",children:"Loading contacts…"}):l.length?';
const count = 'a.jsx("span",{children:E.length})';
const showFirst = 'm&&!l.length?' + waiting.slice(2);
const showProgress = 'a.jsx("span",{children:m&&!S?E.length+"…":E.length})';
for (const token of [waiting, count]) {
  assert.ok(original.indexOf(token) > index && original.indexOf(token) < index + 2200);
}
const restoreAll = 'S&&a.jsx("button",{type:"button",className:"btn secondary",disabled:!E.length,onClick:()=>p([]),children:"Restore all clicked"}),';
const row = 'return a.jsxs("a",{className:`manual-contact-link';
const restoreOne = 'if(z)return a.jsxs("div",{className:"manual-contact-link",style:{textDecoration:"none",flexWrap:"wrap"},children:[a.jsx("span",{style:{minWidth:0,overflowWrap:"anywhere",color:"var(--muted)",opacity:0.48},children:I.email}),a.jsx("button",{type:"button",className:"btn secondary","aria-label":"Restore "+I.email,onClick:()=>p(previous=>previous.filter(key=>key!==(I.id||I.email))),children:"Restore"})]},I.id||I.email);';
assert.ok(original.indexOf(row)>index && original.indexOf(row)<index+2400);
const candidate = original.replace(waiting,showFirst).replace(count,restoreAll+showProgress).replace(row,restoreOne+row).replace(before, () => after);
assert.equal(candidate.replace(after, () => before).replace(showFirst,waiting).replace(restoreAll+showProgress,count).replace(restoreOne+row,row), original);
const parsed = ts.createSourceFile("candidate.js",candidate,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
assert.equal(parsed.parseDiagnostics.length,0);
console.log("Only manual queue changes. Syntax checked.");
if (process.argv.includes("--test")) {
  const jsx = await import("react/jsx-runtime");
  const list = ["one","two","three"].map(id=>({id,email:id+"@example.test",planSubject:id,planBody:"Test"}));
  let clicked = ["one","two","three"];
  const hooks = { useEffect() {}, useState() {
    const i = this.i++;
    return [[list,clicked,false,""][i], value=>{
      assert.equal(i,1);
      clicked = typeof value === "function" ? value(clicked) : value;
    }];
  }};
  const render = new Function("a","v","lr",candidate.slice(original.indexOf("function Nd({embedded:"), candidate.indexOf("function Ig({range:"))+";return Nd({embedded:true})");
  function controls() {
    hooks.i=0;
    const elements=[];
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.props) return;
      if (["a","button"].includes(node.type)) elements.push(node.props);
      visit(node.props.children);
    }
    visit(render(jsx,hooks,"i"));
    return elements;
  }
  controls().find(c=>c["aria-label"]==="Restore two@example.test").onClick();
  assert.deepEqual(clicked,["one","three"]);
  assert.match(controls().find(c=>c.href).href,/two%40example.test\?subject=two/);
  controls().find(c=>c.children==="Restore all clicked").onClick();
  assert.equal(controls().filter(c=>c.href).length,3);
  assert.equal(controls().find(c=>c.children==="Restore all clicked").disabled,true);
  console.log("Individual and bulk restoration passed.");
}
if (process.argv.includes("--stage")) {
  const folder = await mkdtemp(join(tmpdir(), "sendar-manual-"));
  const file = join(folder, "index-qDJKWfLU.js");
  await writeFile(file, candidate, {flag:"wx"});
  await writeFile(join(folder, "queue.txt"), candidate, {flag:"wx"});
  for (const name of ["worker.mjs", "wrangler.jsonc"]) {
    const source = new URL("../../../scripts/manual-queue-worker/" + name, import.meta.url);
    const version = createHash("sha256").update(candidate).digest("hex").slice(0,8);
    const content = (await readFile(source,"utf8")).replaceAll("queue-ada3678f.js","queue-"+version+".js");
    await writeFile(join(folder, name), content, {flag:"wx"});
  }
  console.log(file, createHash("sha256").update(candidate).digest("hex"));
}
