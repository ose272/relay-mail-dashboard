import {spawnSync} from 'node:child_process';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..'),frontend=path.join(root,'design/mail-dash-builder');
const result=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','--base=/relay-admin/'],{cwd:frontend,stdio:'inherit'});
if(result.status)throw Error('Legacy dashboard build failed.');
for(const destination of ['public/relay-admin','.pages-release/relay-admin']){
 const target=path.join(root,destination);await mkdir(target,{recursive:true});await cp(path.join(frontend,'dist'),target,{recursive:true});
 const html=path.join(target,'index.html');await writeFile(html,(await readFile(html,'utf8')).replace(/\r/g,''));
 await mkdir(path.join(target,'signin'),{recursive:true});await cp(path.join(root,'public/login.html'),path.join(target,'signin/index.html'));
}
for(const name of ['login.js','styles.css'])await cp(path.join(root,'public',name),path.join(root,'.pages-release',name));
// Only the compiled legacy asset directory bypasses auth; HTML remains protected.
const routes=JSON.parse(await readFile(path.join(root,'public/_routes.json'),'utf8'));
if(!routes.exclude.includes('/relay-admin/assets/*'))routes.exclude.push('/relay-admin/assets/*');
for(const directory of ['public','.pages-release'])await writeFile(path.join(root,directory,'_routes.json'),JSON.stringify(routes,null,2)+'\n');
console.log('Legacy administrator UI staged separately at /relay-admin/.');
