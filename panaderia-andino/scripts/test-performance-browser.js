'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const {chromium}=require('playwright');
const {versionPwaAssets}=require('../lib/pwa-assets');
const root=path.resolve(__dirname,'..');
const generated=versionPwaAssets(root,fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),fs.readFileSync(path.join(root,'sw.js'),'utf8'));
const assets=[...generated.html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]+)"[^>]*>/gi)].map(m=>m[1]);
assert.equal(assets.length,generated.assetCount);
const counts=new Map();
let apiReads=0;
const types={'.js':'application/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const key=url.pathname+url.search;
 counts.set(key,(counts.get(key)||0)+1);
 res.setHeader('Cache-Control','no-store, max-age=0');
 if(url.pathname==='/perf-shell.html'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><title>Local PWA performance fixture</title>');}
 if(url.pathname==='/api/perf-probe'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({counter:++apiReads}));}
 if(url.pathname==='/app.bundle.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(generated.html);}
 if(url.pathname==='/sw.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');return res.end(generated.worker);}
 if(!/^\/(?:icons\/)?[a-z0-9._-]+$/i.test(url.pathname)){res.statusCode=404;return res.end();}
 const file=path.join(root,url.pathname.slice(1));
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
 res.end(fs.readFileSync(file));
});
const networkFor=urls=>urls.reduce((total,url)=>total+(counts.get(url)||0),0);
(async()=>{
 let browser,context;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  context=await browser.newContext({serviceWorkers:'allow'});
  const page=await context.newPage();
  await page.goto(origin+'/perf-shell.html');
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js',{scope:'/'});});
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{}, {timeout:30000});
  assert.ok(networkFor(assets)>=assets.length,'All fingerprinted assets must be precached');
  const legacy=assets.map(asset=>{const url=new URL(asset,origin);url.searchParams.delete('msasset');return url.pathname+url.search;});
  const read=urls=>page.evaluate(async urls=>{
   const start=performance.now();
   const sizes=await Promise.all(urls.map(async url=>{const response=await fetch(url,{cache:'no-store'});if(!response.ok)throw Error(url+' '+response.status);return (await response.arrayBuffer()).byteLength;}));
   return {bytes:sizes.reduce((sum,size)=>sum+size,0),elapsedMs:Math.round((performance.now()-start)*100)/100};
  },urls);
  const legacyBefore=networkFor(legacy);
  const baseline=await read(legacy);
  const baselineRequests=networkFor(legacy)-legacyBefore;
  assert.equal(baselineRequests,assets.length);
  const before=networkFor(assets);
  const warm=await read(assets);
  const warmRequests=networkFor(assets)-before;
  assert.equal(warmRequests,0);
  assert.equal(warm.bytes,baseline.bytes);
  const counters=await page.evaluate(async()=>[(await (await fetch('/api/perf-probe')).json()).counter,(await (await fetch('/api/perf-probe')).json()).counter]);
  assert.deepEqual(counters,[1,2]);assert.equal(apiReads,2);
  await context.setOffline(true);
  const offline=await read(assets);
  assert.equal(offline.bytes,warm.bytes);
  assert.equal(networkFor(assets)-before,0);
  console.log('PWA PERFORMANCE '+JSON.stringify({scripts:assets.length,baselineRequests,warmRequests,uncompressedScriptBytes:warm.bytes,baselineLocalMs:baseline.elapsedMs,warmLocalMs:warm.elapsedMs,offline:true,apiNetworkReads:apiReads,environment:'isolated local Chromium'}));
 }finally{
  if(context)await context.close();
  if(browser)await browser.close();
  await new Promise(resolve=>server.close(resolve));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
