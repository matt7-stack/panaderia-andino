'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
// Stable public identifier for this deployed source revision, not a license version.
const marker='2026.12.06-r8';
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
const markerPattern=/2026\.12\.06-r8(?:-[a-f0-9]{12})?/g;
const html=fs.readFileSync(path.join(root,sources[0]),'utf8');
const sw=fs.readFileSync(path.join(root,sources[1]),'utf8');
if(!html.includes('name="mattsystem-build" content="'+marker)||!sw.includes("const MATTSYSTEM_BUILD = '"+marker))throw new Error('Build markers missing or inconsistent');
// Restrict script execution in the shipped HTML, including its offline PWA copy.
// Compute hashes after stamping so they match the exact bytes the browser parses.
const vm=require('node:vm');
const trustedScriptUrls=[
 'https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',
 'https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js',
 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js'
];
function scriptCsp(source,filename){
 let document=source.replace(/\r\n?/g,'\n');
 const oldMeta=/<meta http-equiv="Content-Security-Policy" content="[^"]*" data-mattsystem-csp="1">\n?/g;
 document=document.replace(oldMeta,'');
 if(filename==='app.bundle.html'){
  // The maintenance screen is the only inline event handler in the app shell.
  const legacy='onclick="location.reload()"';
  const end=">Volver a comprobar</button></section></main>';";
  if(document.includes(legacy)){
   if(document.split(legacy).length!==2||document.split(end).length!==2)throw new Error('Unexpected maintenance handler');
   document=document.replace(legacy,'id="ms-maintenance-retry"').replace(end,end+"\n    document.getElementById('ms-maintenance-retry')?.addEventListener('click',()=>location.reload());");
  }
  if(!document.includes("document.getElementById('ms-maintenance-retry')?.addEventListener('click',()=>location.reload());"))throw new Error('Missing maintenance retry listener');
 }
 if(/<meta\b[^>]*http-equiv\s*=\s*["']Content-Security-Policy["']/i.test(document))throw new Error('Conflicting document CSP: '+filename);
 if(/\son[a-z]+\s*=\s*["']/i.test(document))throw new Error('Inline event handler must be replaced before enabling script CSP: '+filename);
 const inline=[];
 const scriptTags=[...document.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
 for(const [,attrs,code] of scriptTags){
  const src=attrs.match(/\bsrc\s*=\s*(["'])(.*?)\1/i);
  if(src){
   if(!/^\/(?!\/)/.test(src[2])&&!trustedScriptUrls.includes(src[2]))throw new Error('Unapproved script origin: '+src[2]);
   continue;
  }
  new vm.Script(code,{filename:filename+':inline-'+(inline.length+1)});
  inline.push("'sha256-"+crypto.createHash('sha256').update(code,'utf8').digest('base64')+"'");
 }
 if(!inline.length)throw new Error('No inline scripts to authorize: '+filename);
 const policy="script-src 'self' "+trustedScriptUrls.join(' ')+' '+[...new Set(inline)].join(' ')+"; script-src-attr 'none'; object-src 'none'; base-uri 'self'";
 const meta='<meta http-equiv="Content-Security-Policy" content="'+policy+'" data-mattsystem-csp="1">';
 const head=/<head(?:\s[^>]*)?>/i;
 if(!head.test(document))throw new Error('Missing document head: '+filename);
 const output=document.replace(head,tag=>tag+'\n'+meta+'\n');
 if(output.indexOf(meta)>output.search(/<script\b/i))throw new Error('CSP must precede the first script: '+filename);
 const outputInline=[...output.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(m=>!/\bsrc\s*=/i.test(m[1]));
 if(outputInline.length!==inline.length||outputInline.some(m=>!policy.includes("'sha256-"+crypto.createHash('sha256').update(m[2],'utf8').digest('base64')+"'")))throw new Error('CSP hash mismatch: '+filename);
 if(policy.includes("'unsafe-inline'")||policy.includes("'unsafe-eval'"))throw new Error('Unsafe CSP allowance');
 console.log('MATTSYSTEM browser CSP: '+filename+'; '+inline.length+' inline scripts verified; event attributes blocked');
 return output;
}
const {versionPwaAssets}=require('../lib/pwa-assets');
const {applyWorkspaceTheme}=require('../lib/workspace-theme');
// The original logo is rasterized at design time. Materialize the exact PNGs for PWA installation.
const raster=require('../icons/pwa-raster.json');
for(const size of [180,192,512]){
 const image=Buffer.from(raster[String(size)],'base64');
 if(image.readUInt32BE(16)!==size||image.readUInt32BE(20)!==size)throw Error('Invalid PWA icon dimensions');
 fs.writeFileSync(path.join(root,'icons','pwa-'+size+'.png'),image);
}
// Stamp the visible footer from the same build identifier as the metadata and PWA worker.
const footerPattern=/<span id="msInstalledBuild">[^<]*<\/span>/g;
const themedHtml=applyWorkspaceTheme(html).replace(markerPattern,build).replace('rel="apple-touch-icon" href="/icons/icon.svg?v=4"','rel="apple-touch-icon" href="/icons/pwa-180.png?v=1"');
if([...themedHtml.matchAll(footerPattern)].length!==1)throw new Error('Expected exactly one visible build footer');
const versioned=versionPwaAssets(root,themedHtml.replace(footerPattern,'<span id="msInstalledBuild">'+build+'</span>'),sw);
if(!versioned.html.includes('<span id="msInstalledBuild">'+build+'</span>')||!versioned.html.includes('name="mattsystem-build" content="'+build+'"'))throw new Error('Visible and metadata build identifiers differ');
const hardenedHtml=scriptCsp(versioned.html,sources[0]);
const indexPath=path.join(root,'index.html');
const hardenedIndex=scriptCsp(fs.readFileSync(indexPath,'utf8'),'index.html');
fs.writeFileSync(path.join(root,sources[0]),hardenedHtml);
fs.writeFileSync(indexPath,hardenedIndex);
fs.writeFileSync(path.join(root,sources[1]),versioned.worker.replace(markerPattern,build).replace(/mattsystem-pwa-v71(?:-[a-f0-9]{12})?/g,'mattsystem-pwa-v71-'+revision));
console.log('MATTSYSTEM deployment build: '+build+'; '+versioned.assetCount+' fingerprinted scripts');
