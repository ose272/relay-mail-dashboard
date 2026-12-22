import assert from "node:assert/strict";
import { loadManualQueue } from "../src/pages/manualQueue.ts";

for (const [size, count] of [[2485,75],[2856,75],[5538,105],[101,71]]) {
  const templates = Array.from({length:count}, (_, i) => ({
    id: String(i), name: String(i), subject: "subject " + i, body: "body " + i
  }));
  templates.unshift({id:"archived", archivedAt:"2026-01-01"});
  const leads = Array.from({length:size}, (_, i) => ({
    id:String(i+1), email:i+"@example.test", planId:"old", status:"Ready"
  }));
  const read = async path => {
    if (path === "templates") return { templates:templates.slice(0,100) };
    if (path === "state") return {templates};
    const start = Number(new URL(path,"https://example.test").searchParams.get("leadCursor"));
    const more = start + 100 < size;
    return {
      leads:leads.slice(start,start+100),
      leadCounts:{active:size},
      leadPage:{hasMore:more,nextCursor:more ? String(start+100) : null}
    };
  };
  const partial = [];
  const rows = await loadManualQueue(read, () => true, batch => partial.push(batch));
  assert.equal(partial[0].length, 100);
  for (const batch of partial) assert.deepEqual(batch, rows.slice(0, batch.length));
  assert.equal(rows.length,size);
  const counts = Array(count).fill(0);
  rows.forEach((row,i) => {
    assert.equal(row.email,leads[i].email);
    assert.equal(row.planId,String(i%count));
    assert.equal(row.planSubject,"subject " + i%count);
    assert.equal(row.planBody,"body " + i%count);
    counts[row.planId]++;
  });
  console.log(size,count,Math.min(...counts),Math.max(...counts));
}
