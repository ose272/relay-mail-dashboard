import {cp,mkdir,rm} from 'node:fs/promises';
import path from 'node:path';
import {spawnSync} from 'node:child_process';

const root=path.resolve(import.meta.dirname,'..');
const frontend=path.join(root,'design/sendar-frontend');
function vite(mode,outDir){const result=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','--mode',mode,'--outDir',outDir],{cwd:frontend,stdio:'inherit'});if(result.error)throw result.error;if(result.status)process.exit(result.status||1);}
vite('production-ui','dist-production');
vite('hosted-public','dist-public');
vite('hosted','dist-auth');
const copyTree=async(source,dest)=>{const target=path.resolve(root,dest);if(!target.startsWith(root+path.sep))throw Error('Invalid generated asset destination.');await rm(target,{recursive:true,force:true});await mkdir(target,{recursive:true});await cp(source,target,{recursive:true});};
await copyTree(path.join(frontend,'dist-production'),'public/approved-ui');
await copyTree(path.join(frontend,'dist-production'),'./.pages-release/approved-ui');
await copyTree(path.join(frontend,'dist-public/assets'),'public/approved-assets/assets');
await copyTree(path.join(frontend,'dist-public/assets'),'./.pages-release/approved-assets/assets');
await copyTree(path.join(frontend,'dist-auth'),'public/approved-auth');
await copyTree(path.join(frontend,'dist-auth'),'./.pages-release/approved-auth');
for(const dest of ['public/index.html','.pages-release/index.html'])await cp(path.join(frontend,'dist-public/hosted-public.html'),path.resolve(root,dest));
for(const name of ['sendar-loading-logo.png','sendar-logo.jpg','sendar-mark.svg']){
 const source=path.join(frontend,'public/assets',name);
 for(const dest of ['public/assets','./.pages-release/assets']){const target=path.resolve(root,dest);if(!target.startsWith(root+path.sep))throw Error('Invalid logo destination.');await mkdir(target,{recursive:true});await cp(source,path.join(target,name));}
 for(const dest of ['public/sendar/assets','./.pages-release/sendar/assets']){const target=path.resolve(root,dest);if(!target.startsWith(root+path.sep))throw Error('Invalid hosted logo destination.');await mkdir(target,{recursive:true});await cp(source,path.join(target,name));}
}
await mkdir(path.join(root,'.pages-release/assets'),{recursive:true});
await cp(path.join(frontend,'src/uploaded/fonts/LICENSES.txt'),path.join(root,'.pages-release/assets/inter-LICENSES.txt'));
console.log('Uploaded landing, web application and email verification bundles staged; the live app is served on authenticated /app/* routes.');
