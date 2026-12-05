'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
// Stable public identifier for this deployed source revision, not a license version.
const marker='2026.12.05-r7';
const sources=['app.bundle.html','sw.js','admin-nav.js','package.json'];
const commit=String(process.env.VERCEL_GIT_COMMIT_SHA||'').toLowerCase();
function sourceDigest(){
 const hash=crypto.createHash('sha256');
 const skip=new Set(['node_modules','.git','.vercel','releases']);
 function walk(dir){
  for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   if(skip.has(entry.name)||entry.name.startsWith('.'))continue;
   const file=path.join(dir,entry.name);
   if(entry.isDirectory())walk(file);
   else if(entry.isFile()&&/\.(?:html|js|json|css|sql|svg|webmanifest)$/.test(entry.name)){hash.update(path.relative(root,file));hash.update(fs.readFileSync(file));}
  }
 }
 walk(root);return hash.digest('hex');
}
const revision=/^[a-f0-9]{40,64}$/.test(commit)?commit.slice(0,12):sourceDigest().slice(0,12);
const build=marker+'-'+revision;
const markerPattern=/2026\.12\.05-r7(?:-[a-f0-9]{12})?/g;
const html=fs.readFileSync(path.join(root,sources[0]),'utf8');
const sw=fs.readFileSync(path.join(root,sources[1]),'utf8');
if(!html.includes('name="mattsystem-build" content="'+marker)||!sw.includes("const MATTSYSTEM_BUILD = '"+marker))throw new Error('Build markers missing or inconsistent');
fs.writeFileSync(path.join(root,sources[0]),html.replace(markerPattern,build));
fs.writeFileSync(path.join(root,sources[1]),sw.replace(markerPattern,build).replace(/mattsystem-pwa-v69(?:-[a-f0-9]{12})?/g,'mattsystem-pwa-v69-'+revision));
console.log('MATTSYSTEM deployment build: '+build);
