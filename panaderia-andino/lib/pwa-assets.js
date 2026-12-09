'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

// Keep original URLs usable by older commercial release HTML. Only the
// current build's explicitly fingerprinted scripts are eligible for SW caching.
function versionPwaAssets(root,html,worker){
 const base='https://mattsystem.invalid',assets=new Map();
 const output=html.replace(/(<script\b[^>]*\bsrc\s*=\s*["'])(\/(?!\/)[^"']+)(["'])/gi,(_,before,src,after)=>{
  const url=new URL(src,base);
  if(!/^\/[a-z0-9.-]+\.js$/i.test(url.pathname))throw Error('Unexpected local script path: '+src);
  const digest=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,url.pathname.slice(1)))).digest('hex');
  url.searchParams.set('msasset',digest);
  const asset=url.pathname+url.search;
  if(assets.has(url.pathname)&&assets.get(url.pathname)!==asset)throw Error('Conflicting script URLs: '+url.pathname);
  assets.set(url.pathname,asset);
  return before+asset+after;
 });
 if(!assets.size)throw Error('No local scripts to fingerprint');
 const shellPattern=/const APP_SHELL = \[([^\n]+)\];/;
 if(!shellPattern.test(worker))throw Error('Missing service worker shell');
 const covered=new Set();
 const versionedWorker=worker.replace(shellPattern,(_,body)=>{
  const original=[...body.matchAll(/'([^']+)'/g)].map(match=>match[1]),next=[];
  for(const entry of original){
   const pathname=new URL(entry,base).pathname;
   if(assets.has(pathname)){
    next.push(assets.get(pathname));covered.add(pathname);
    // The standalone local backup recovery HTML intentionally uses this URL.
    if(pathname==='/backup-crypto.js')next.push(entry);
   }else next.push(entry);
  }
  if(covered.size!==assets.size)throw Error('Uncached local scripts: '+[...assets.keys()].filter(key=>!covered.has(key)).join(', '));
  return 'const APP_SHELL = ['+[...new Set(next)].map(entry=>"'"+entry+"'").join(', ')+'];';
 });
 return {html:output,worker:versionedWorker,assetCount:assets.size};
}
module.exports={versionPwaAssets};
