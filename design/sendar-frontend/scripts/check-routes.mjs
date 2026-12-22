import fs from 'node:fs';
const source=fs.readFileSync('src/data/screens.ts','utf8');
const catalog=JSON.parse(fs.readFileSync('src/data/figma-catalog-frames.json','utf8').replace(/^\uFEFF/,''));
const core=(source.match(/figmaId:'/g)||[]).length;
const uniqueIds=new Set(catalog.map(frame=>frame.figmaId));
const pages=new Map();
for(const frame of catalog) pages.set(frame.page,(pages.get(frame.page)||0)+1);
if(core!==115 || catalog.length!==311 || uniqueIds.size!==311 ||
   pages.get('08 Prototype flows')!==70 || pages.get('09 Empty/loading/error state library')!==241 ||
   catalog.some(frame=>frame.figmaId.startsWith('catalog:'))) {
  console.error(`Route inventory check failed: ${core} core frame records; ${catalog.length} catalog records; ${uniqueIds.size} unique node IDs.`);
  process.exit(1);
}
console.log(`${core} exact core frame records and ${catalog.length} exact prototype/state frame records are declared.`);
