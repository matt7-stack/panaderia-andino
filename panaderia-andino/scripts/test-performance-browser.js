'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const http=require('node:http');
const os=require('node:os');
const {chromium}=require('playwright');
const {versionPwaAssets}=require('../lib/pwa-assets');
const root=path.resolve(__dirname,'..');
const generated=versionPwaAssets(root,fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),fs.readFileSync(path.join(root,'sw.js'),'utf8'));
const assets=[...generated.html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]+)"[^>]*>/gi)].map(m=>m[1]);
assert.equal(assets.length,generated.assetCount);
const raster=require('../icons/pwa-raster.json');
const counts=new Map();
let apiReads=0,transientNavigation=0,blockedCanonical=false,legacyWorker=false;
// Deliberately reproduce a historical installation which intercepts the
// canonical launch and serves a static, scriptless offline document.
const legacyWorkerFixture=`
self.addEventListener('install',e=>e.waitUntil(caches.open('mattsystem-pwa-qa-legacy').then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('fetch',e=>{
 const path=new URL(e.request.url).pathname;
 if(e.request.method==='GET'&&e.request.mode==='navigate'&&['/','/index.html','/app.bundle.html'].includes(path)){
  e.respondWith(new Response('<!doctype html><main id="msOfflineEntry"><h1>Sin conexión con MATTSYSTEM</h1><a href="/app.bundle.html">Volver a intentar</a></main>',{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}}));
 }
});`;
const types={'.js':'application/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.webmanifest':'application/manifest+json','.png':'image/png'};
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://127.0.0.1');
 const key=url.pathname+url.search;
 counts.set(key,(counts.get(key)||0)+1);
 res.setHeader('Cache-Control','no-store, max-age=0');
 if(url.pathname==='/perf-shell.html'){res.setHeader('Content-Type','text/html');return res.end('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="manifest" href="/manifest.webmanifest"><title>MATTSYSTEM PWA QA</title>');}
 if(url.pathname==='/api/perf-probe'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({counter:++apiReads}));}
 if(url.pathname==='/app.bundle.html'&&blockedCanonical&&req.method==='GET'){res.statusCode=503;return res.end('Canonical navigation temporarily unavailable');}
 if(url.pathname==='/app.bundle.html'&&url.searchParams.has('msnav')&&transientNavigation>0){transientNavigation--;res.statusCode=503;return res.end('Transient QA');}
 if(url.pathname==='/app.bundle.html'||url.pathname==='/acceso'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(generated.html);}
 if(url.pathname==='/sw.js'){res.setHeader('Content-Type','application/javascript; charset=utf-8');return res.end(legacyWorker?legacyWorkerFixture:generated.worker);}
 const png=url.pathname.match(/^\/icons\/pwa-(180|192|512)\.png$/);if(png){res.setHeader('Content-Type','image/png');return res.end(Buffer.from(raster[png[1]],'base64'));}
 if(!/^\/(?:icons\/)?[a-z0-9._-]+$/i.test(url.pathname)){res.statusCode=404;return res.end();}
 const file=path.join(root,url.pathname.slice(1));
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.statusCode=404;return res.end();}
 res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');
 res.end(fs.readFileSync(file));
});
const networkFor=urls=>urls.reduce((total,url)=>total+(counts.get(url)||0),0);
(async()=>{
 let context,profile,oldContext,oldProfile;
 try{
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const origin='http://127.0.0.1:'+server.address().port;
  profile=fs.mkdtempSync(path.join(os.tmpdir(),'ms-pwa-qa-'));
  context=await chromium.launchPersistentContext(profile,{headless:true,args:['--no-sandbox'],serviceWorkers:'allow',...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  const page=await context.newPage();
  await page.goto(origin+'/perf-shell.html');
  await page.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js',{scope:'/'});});
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null,{}, {timeout:30000});
  assert.ok(networkFor(assets)>=assets.length,'All fingerprinted assets must be precached');
  const manifest=await page.evaluate(async()=>await (await fetch('/manifest.webmanifest')).json());
  assert.equal(manifest.start_url,'/app.bundle.html');assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'/');
  for(const size of [192,512]){const icon=manifest.icons.find(i=>i.sizes===size+'x'+size&&i.type==='image/png');assert(icon);const image=await page.evaluate(async src=>{const img=new Image();img.src=src;await img.decode();return [img.naturalWidth,img.naturalHeight];},icon.src);assert.deepEqual(image,[size,size]);}
  const cdp=await context.newCDPSession(page);const appManifest=await cdp.send('Page.getAppManifest');assert.deepEqual(appManifest.errors||[],[],'Chromium manifest validation');const installability=await cdp.send('Page.getInstallabilityErrors');assert.deepEqual(installability.installabilityErrors,[],'Chromium PWA installability');await cdp.detach();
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
  transientNavigation=1;
  const recovered=await page.goto(origin+'/app.bundle.html?qa=transient',{waitUntil:'domcontentloaded'});
  assert.equal(recovered.status(),200);assert.equal(transientNavigation,0);
  assert.equal(await page.locator('#msOfflineEntry').count(),0,'transient 503 must recover before showing offline');
  await page.goto(origin+'/perf-shell.html');
  await page.evaluate(()=>localStorage.setItem('qa-pwa-sentinel','keep'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-pwa-sentinel')),'keep');
  await context.setOffline(true);
  const offline=await read(assets);
  assert.equal(offline.bytes,warm.bytes);
  assert.equal(networkFor(assets)-before,0);
  // The service worker opens an actual safe offline document, not private HTML or a browser error.
  let response=await page.goto(origin+'/app.bundle.html',{waitUntil:'domcontentloaded'});
  assert.equal(response.status(),200);await page.locator('#msOfflineEntry').waitFor({state:'visible'});
  assert.equal(await page.locator('.app-shell').count(),0);
  assert.equal(await page.locator('#msOfflineEntry a:not(.ms-recovery-alternate)').getAttribute('href'),'/app.bundle.html');
  assert.equal(await page.locator('#msOfflineEntry .ms-recovery-alternate').getAttribute('href'),'/acceso');
  await page.waitForFunction(()=>{const e=document.querySelector('#msOfflineEntry img');return e?.complete&&e.naturalWidth===192;});
  assert.equal(await page.evaluate(async()=>{try{await fetch('/api/perf-probe');return false;}catch{return true;}}),true);
  assert.equal(apiReads,2);
  // The failed public navigation commits a Chromium error document asynchronously.
  // Use a separate tab so that it cannot interrupt the private recovery navigation.
  const storefront=await context.newPage();
  await assert.rejects(storefront.goto(origin+'/catalogo/qa-ficticio'));
  await storefront.close();
  // A cold offline launch recovers without manual interaction once connectivity returns.
  await page.goto(origin+'/app.bundle.html?qa=recovery#guia-uso',{waitUntil:'domcontentloaded'});
  await page.locator('#msOfflineEntry').waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#msOfflineEntry a')?.getAttribute('href')==='/app.bundle.html?qa=recovery#guia-uso');
  blockedCanonical=true;
  await context.setOffline(false);
  await page.waitForURL(origin+'/acceso?qa=recovery#guia-uso',{timeout:30000});
  await page.locator('#msOfflineEntry').waitFor({state:'detached',timeout:30000});
  await page.locator('meta[name="mattsystem-build"]').waitFor({state:'attached',timeout:30000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-pwa-sentinel')),'keep');
  // The active worker also recovers an online canonical 503 via the alternate.
  const alternate=await page.goto(origin+'/app.bundle.html?qa=alternate',{waitUntil:'domcontentloaded'});
  assert.equal(alternate.status(),200);assert.equal(new URL(page.url()).pathname,'/acceso');
  assert.equal(new URL(page.url()).searchParams.get('qa'),'alternate');
  assert.equal(await page.locator('#msOfflineEntry').count(),0);
  blockedCanonical=false;
  // The alternate itself shows the same non-sensitive recovery when truly offline.
  await context.setOffline(true);
  await page.goto(origin+'/acceso?qa=alias-offline#guia-uso',{waitUntil:'domcontentloaded'});
  await page.locator('#msOfflineEntry').waitFor({state:'visible'});
  assert.equal(await page.locator('.app-shell').count(),0);
  await context.setOffline(false);
  await page.locator('#msOfflineEntry').waitFor({state:'detached',timeout:30000});
  assert.equal(new URL(page.url()).pathname,'/acceso');
  await page.locator('meta[name="mattsystem-build"]').waitFor({state:'attached',timeout:30000});
  assert.equal(await page.evaluate(()=>localStorage.getItem('qa-pwa-sentinel')),'keep');
  await page.goto(origin+'/perf-shell.html');
  // Exercise the actual shared guide UI in both scopes; sign-out removes all links.
  await page.setContent('<html lang="es"><body><aside id="sidebar"><nav class="nav-menu"><a data-page-link="guia-uso" href="#guia-uso">Guía de uso</a></nav></aside><section id="page-guia-uso" class="active"><div class="page-heading">Guía de uso</div></section></body></html>');
  await page.evaluate(()=>{window.PanaderiaAuth={user:{id:'qa-client',role:'admin',isPlatformAdmin:false}};});
  await page.addScriptTag({path:path.join(root,'quick-guide.js')});
  await page.locator('#msOfficialManual a[href="/api/manuals/client"]').waitFor();
  assert.equal(await page.locator('#msOfficialManual a[href="/api/manuals/client?download=1"]').count(),1);
  assert.equal(await page.locator('#msAdminManualNav').count(),0);
  await page.evaluate(()=>{window.PanaderiaAuth.user={id:'qa-platform',role:'admin',isPlatformAdmin:true};window.dispatchEvent(new Event('panaderia:authenticated'));});
  await page.locator('#msOfficialManual a[href="/api/manuals/administrator"]').waitFor();
  assert.equal(await page.locator('#msOfficialManual a[href="/api/manuals/administrator?download=1"]').count(),1);
  assert.equal(await page.locator('#msOfficialManual a[href="/api/manuals/client"]').count(),0);
  await page.locator('#msAdminManualNav').waitFor();
  await page.evaluate(()=>{
   const original=document.querySelector('a[data-page-link="guia-uso"]');
   original.hidden=true;window.qaGuideRoute='';
   document.addEventListener('click',event=>{
    const link=event.target.closest('[data-page-link]');
    if(!link||link.hidden||link.getAttribute('aria-disabled')==='true')return;
    event.preventDefault();window.qaGuideRoute=link.dataset.pageLink;
   });
  });
  await page.locator('#msAdminManualNav').click();
  assert.equal(await page.evaluate(()=>window.qaGuideRoute),'guia-uso');
  assert.equal(await page.locator('a[data-page-link="guia-uso"]').evaluate(el=>el.hidden),true);
  await page.evaluate(()=>document.body.classList.add('admin-support-mode'));
  await page.locator('#msOfficialManual a[href="/api/manuals/client"]').waitFor();
  assert.equal(await page.locator('#msAdminManualNav').count(),0);
  await page.evaluate(()=>{window.PanaderiaAuth.user=null;window.dispatchEvent(new Event('panaderia:logout'));});
  await page.locator('#msOfficialManual').waitFor({state:'detached'});
  await page.goto(origin+'/perf-shell.html');
  // Exercise the real operations-tool queue using browser IndexedDB and a synthetic API.
  const toolSource=fs.readFileSync(path.join(root,'operations-tools.js'),'utf8');
  const queueSource=toolSource.slice(toolSource.indexOf('  const idb = {'),toolSource.indexOf('  const enabledModules='));
  assert(!toolSource.includes('loadXLSX().catch(()=>{});await syncQueue()'),'Excel must be loaded on demand');
  await page.addScriptTag({content:'(()=>{const uid=()=>crypto.randomUUID();'+queueSource+';window.qaOffline={idb,queueOrSend,syncQueue,refresh};})()'});
  await page.evaluate(()=>{
   window.qaUserA={id:'qa-user',businessId:'qa-a'};window.qaUserB={id:'qa-user',businessId:'qa-b'};
   window.qaSent=[];window.PanaderiaAuth={user:window.qaUserA,api:async(_path,options={})=>{
    if(options.method==='POST'){const payload=JSON.parse(options.body);window.qaSent.push([window.PanaderiaAuth.user.businessId,payload.operationId]);if(window.qaSwitch){window.qaSwitch=false;window.PanaderiaAuth.user=window.qaUserB;}return {ok:true};}
    return {tasks:[],attachments:[]};
   }};
  });
  await context.setOffline(true);
  const queued=await page.evaluate(async()=>{const a=await qaOffline.queueOrSend({action:'task_create',operationId:'qa-1',title:'Tarea ficticia'});const b=await qaOffline.queueOrSend({action:'task_create',operationId:'qa-2',title:'Otra tarea ficticia'});return [a.queued,b.queued,(await qaOffline.idb.all('qa-a:qa-user')).length];});
  assert.deepEqual(queued,[true,true,2]);assert.deepEqual(await page.evaluate(()=>qaSent),[]);
  await context.setOffline(false);
  await page.evaluate(async()=>{window.qaSwitch=true;await qaOffline.syncQueue();});
  assert.deepEqual(await page.evaluate(()=>qaSent),[['qa-a','qa-1']]);
  assert.deepEqual(await page.evaluate(async()=> (await qaOffline.idb.all('qa-a:qa-user')).map(x=>x.operationId)),['qa-2']);
  await page.evaluate(async()=>{await qaOffline.syncQueue();window.PanaderiaAuth.user=window.qaUserA;await qaOffline.syncQueue();await qaOffline.syncQueue();});
  assert.deepEqual(await page.evaluate(()=>qaSent),[['qa-a','qa-1'],['qa-a','qa-2']]);
  assert.equal(await page.evaluate(async()=> (await qaOffline.idb.all('qa-a:qa-user')).length),0);
  // A separate persisted historical profile must be able to open the alternate
  // entry before any worker replacement; this is the independent escape route.
  // Close the first browser so its normal worker cannot see the old fixture.
  await context.close();context=null;
  legacyWorker=true;
  oldProfile=fs.mkdtempSync(path.join(os.tmpdir(),'ms-pwa-legacy-qa-'));
  const mobile={headless:true,args:['--no-sandbox'],serviceWorkers:'allow',viewport:{width:390,height:844},isMobile:true,hasTouch:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})};
  oldContext=await chromium.launchPersistentContext(oldProfile,mobile);
  const oldPage=await oldContext.newPage();
  await oldPage.goto(origin+'/perf-shell.html');
  await oldPage.evaluate(async()=>{localStorage.setItem('qa-existing-installation','keep');await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'});});
  await oldPage.waitForFunction(()=>navigator.serviceWorker.controller!==null,{}, {timeout:30000});
  await oldPage.goto(origin+'/app.bundle.html',{waitUntil:'domcontentloaded'});
  await oldPage.locator('#msOfflineEntry').waitFor({state:'visible'});
  assert.equal(await oldPage.locator('#msOfflineEntry .ms-recovery-alternate').count(),0);
  await oldContext.close();oldContext=null;
  oldContext=await chromium.launchPersistentContext(oldProfile,mobile);
  const reopened=await oldContext.newPage();
  await reopened.goto(origin+'/app.bundle.html?qa=legacy',{waitUntil:'domcontentloaded'});
  await reopened.locator('#msOfflineEntry').waitFor({state:'visible'});
  const legacyAlternate=await reopened.goto(origin+'/acceso?qa=legacy#guia-uso',{waitUntil:'domcontentloaded'});
  assert.equal(legacyAlternate.status(),200);
  assert.equal(await reopened.locator('meta[name="mattsystem-build"]').count(),1);
  assert.equal(await reopened.locator('#msOfflineEntry').count(),0);
  assert.equal(await reopened.evaluate(()=>localStorage.getItem('qa-existing-installation')),'keep');
  assert.equal(new URL(reopened.url()).searchParams.get('qa'),'legacy');
  assert.equal(new URL(reopened.url()).hash,'#guia-uso');
  console.log('PASS legacy mobile profile: same-origin alternate entry works even when canonical remains trapped; no storage reset.');
  legacyWorker=false;
  await reopened.evaluate(async()=>{window.qaLegacyController=navigator.serviceWorker.controller;const reg=await navigator.serviceWorker.getRegistration('/');await reg.update();});
  await reopened.waitForFunction(async()=>{const reg=await navigator.serviceWorker.getRegistration('/'),controller=navigator.serviceWorker.controller;return controller&&controller!==window.qaLegacyController&&controller===reg?.active&&controller.state==='activated'&&!(await caches.keys()).includes('mattsystem-pwa-qa-legacy');},{},{timeout:30000});
  // Verify the new worker can open the canonical entry now. Reopening the old
  // launcher on a real Android is a separate verification, not claimed here.
  await reopened.goto(origin+'/app.bundle.html?qa=updated',{waitUntil:'domcontentloaded'});
  await reopened.locator('meta[name="mattsystem-build"]').waitFor({state:'attached',timeout:30000});
  assert.equal(await reopened.locator('#msOfflineEntry').count(),0);
  assert.equal(await reopened.evaluate(()=>localStorage.getItem('qa-existing-installation')),'keep');
  console.log('PASS legacy mobile profile: replacement worker opens canonical entry; physical installed launcher remains unverified.');
  console.log('PASS PWA manifest, PNG icons, cold offline entry, network-only API and public routes, durable offline queue, session isolation, reconnect without duplicate sends.');
  console.log('PWA PERFORMANCE '+JSON.stringify({scripts:assets.length,baselineRequests,warmRequests,uncompressedScriptBytes:warm.bytes,baselineLocalMs:baseline.elapsedMs,warmLocalMs:warm.elapsedMs,offline:true,apiNetworkReads:apiReads,environment:'isolated local Chromium'}));
 }finally{
  if(oldContext)await oldContext.close();
  if(oldProfile)fs.rmSync(oldProfile,{recursive:true,force:true});
  if(context)await context.close();
  if(profile)fs.rmSync(profile,{recursive:true,force:true});
  await new Promise(resolve=>server.close(resolve));
 }
})().catch(error=>{console.error(error);process.exitCode=1;});
