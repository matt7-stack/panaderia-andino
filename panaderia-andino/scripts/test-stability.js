'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{singleFlightTtl}=require('../lib/single-flight-ttl');
test('simultaneous project status reads share a request and expire',async()=>{
 let now=100,calls=0;
 const read=singleFlightTtl(async()=>({status:'operational',calls:++calls}),{ttlMs:15,clock:()=>now});
 const [a,b,c]=await Promise.all([read(),read(),read()]);
 assert.equal(calls,1);assert.deepEqual(a,b);assert.deepEqual(b,c);
 now=114;assert.equal((await read()).calls,1);
 now=115;assert.equal((await read()).calls,2);
});
test('failed and unhealthy reads can recover immediately',async()=>{
 let calls=0;
 const read=singleFlightTtl(async()=>{calls++;if(calls===1)throw Error('network');return {status:calls===2?'unknown':'operational'};},{cacheable:r=>r.status==='operational'});
 await assert.rejects(read(),/network/);
 assert.equal((await read()).status,'unknown');
 assert.equal((await read()).status,'operational');
 await read();assert.equal(calls,3);
});


test('health query grouping preserves the ordering of every result and leaves provider call independent',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const first=source.indexOf('const healthQueries=['),last=source.indexOf('const dbPingStarted=',first);
 assert.ok(first>=0&&last>first);
 const batches=[],queryTexts=[];let n=0,providerCalls=0,routeCalls=0;
 const sql=(parts)=>{if(parts.join('?').includes('WITH samples AS')){routeCalls++;return Promise.resolve([{route:'/api/auth/me',samples:2,slow:1,critical:0,p95:6000}]);}queryTexts.push(parts.join('?'));return ++n;};
 sql.transaction=async queries=>{batches.push(queries);return queries.map(id=>[{id}]);};
 const context=vm.createContext({sql,healthReview:require('../lib/health-review'),process:{env:{}},getVercelDeploymentHealth:async()=>{providerCalls++;return {status:'operational'};}});
 const result=await vm.runInContext('(async()=>{'+source.slice(first,last)+'return {database,counts,backups,licenses,payments,events,history,audit,tickets,dailyTrend,weeklyTrend,monthlyTrend,backupCron,securityStats,schemaStatus,moduleStatus,versionStatus,vercelDeployment,routeSummary};})()',context);
 assert.deepEqual(batches.map(b=>b.length),[6,5,6]);
 const eventAggregates=queryTexts.filter(q=>q.includes('FROM app_health_events')&&q.includes('events_24h'));
 assert.equal(eventAggregates.length,1);assert.match(eventAggregates[0],/percentile_cont/);assert.match(eventAggregates[0],/latency_samples/);
 const keys=['database','counts','backups','licenses','payments','events','history','audit','tickets','dailyTrend','weeklyTrend','monthlyTrend','backupCron','securityStats','schemaStatus','moduleStatus','versionStatus'];
 for(const [i,key] of keys.entries())assert.equal(result[key][0].id,i+1,key);
 assert.equal(providerCalls,1);assert.equal(result.vercelDeployment.status,'operational');assert.equal(routeCalls,1);assert.equal(result.routeSummary[0].route,'/api/auth/me');assert.equal(result.routeSummary[0].level,'Muy lenta');
});


test('PWA fingerprints the actual script bytes, matches the HTML URLs, and preserves backup recovery',()=>{
 const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
 const {versionPwaAssets}=require('../lib/pwa-assets'),root=path.resolve(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const result=versionPwaAssets(root,html,sw);
 assert.ok(result.assetCount>=10);
 const scripts=[...result.html.matchAll(/<script\b[^>]*\bsrc="(\/[^"]+)"[^>]*>/gi)].map(m=>m[1]);
 assert.equal(scripts.length,result.assetCount);
 for(const script of scripts){
  const url=new URL(script,'https://example.invalid');
  assert.equal(url.searchParams.get('msasset'),crypto.createHash('sha256').update(fs.readFileSync(path.join(root,url.pathname.slice(1)))).digest('hex'));
  assert.ok(result.worker.includes("'"+script+"'"),script);
 }
 assert.ok(result.worker.includes("'/backup-crypto.js'"));
 assert.match(result.html,/\/admin-nav\.js\?v=20261207-cc&msasset=[a-f0-9]{64}/);
});

test('fingerprinted PWA scripts are cache-first, API and historical URLs are never cached, and mismatches fail closed',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
 const root=path.resolve(__dirname,'..'),{versionPwaAssets}=require('../lib/pwa-assets');
 const result=versionPwaAssets(root,fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),fs.readFileSync(path.join(root,'sw.js'),'utf8'));
 const asset=result.html.match(/<script\b[^>]*\bsrc="(\/[^"]+)"[^>]*>/i)[1];
 const origin='https://example.invalid',url=new URL(asset,origin),bytes=fs.readFileSync(path.join(root,url.pathname.slice(1)));
 const listeners=new Map(),entries=new Map();let network=0,networkBody=bytes,puts=0;
 const key=r=>typeof r==='string'?new URL(r,origin).href:r.url;
 const cache={match:async r=>entries.get(key(r))?.clone(),put:async(r,response)=>{puts++;entries.set(key(r),response.clone());}};
 const context=vm.createContext({URL,Uint8Array,Response,crypto:crypto.webcrypto,caches:{open:async()=>cache,match:cache.match},self:{location:{origin},addEventListener:(type,fn)=>listeners.set(type,fn)},fetch:async()=>{network++;return new Response(networkBody);}});
 vm.runInContext(result.worker,context);
 function request(target,method='GET'){let response;listeners.get('fetch')({request:{url:new URL(target,origin).href,method,mode:'cors'},respondWith:p=>{response=p;}});return response;}
 assert.ok((await request(asset)).ok);assert.equal(network,1);assert.equal(puts,1);
 assert.ok((await request(asset)).ok);assert.equal(network,1);
 assert.equal(request('/api/data'),undefined);assert.equal(request('/api/data','POST'),undefined);
 assert.equal(request(url.pathname+'?msasset='+'0'.repeat(64)),undefined);
 entries.clear();networkBody='different script';
 assert.equal((await request(asset)).type,'error');assert.equal(puts,1);
});

test('general data access combines tenant and module checks but still denies unavailable businesses',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const start=source.indexOf('      const allowedQuery=sql',source.indexOf("    if (path === '/api/data') {"));
 const end=source.indexOf('      const moduleEnabled=key=>',start);
 assert.ok(start>=0&&end>start);
 let batches=0,active=true;
 const sql=(strings,...values)=>({text:strings.join('?'),values,then(resolve){return Promise.resolve(active?[{id:'b'}]:[]).then(resolve);}});
 sql.transaction=async queries=>{batches++;assert.equal(queries.length,2);assert.match(queries[0].text,/active=TRUE/);assert.match(queries[1].text,/app_business_config/);return [active?[{id:'b'}]:[],[{configured_modules:['dashboard','products'],licensed_modules:['products']}]];};
 const user={is_platform_admin:false},context=vm.createContext({sql,user,businessId:'b',process:{env:{}},res:{},send:(_res,status)=>status});
 const run=()=>vm.runInContext('(async()=>{'+source.slice(start,end)+'return enabledBusinessModules;})()',context);
 assert.deepEqual(Array.from(await run()),['products','dashboard']);assert.equal(batches,1);
 active=false;assert.equal(await run(),404);assert.equal(batches,2);
 active=true;user.is_platform_admin=true;assert.equal(await run(),null);assert.equal(batches,2);
});

test('PWA navigation fetches fresh private HTML and never substitutes the private shell for public pages',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.resolve(__dirname,'../sw.js'),'utf8');
 const origin='https://example.invalid',listeners=new Map(),requests=[];let online=true,cacheReads=0,failures=0,status=200,alternateAvailable=false;
 const context=vm.createContext({URL,Response,Headers,Date,AbortController,setTimeout,clearTimeout,self:{location:{origin},addEventListener:(type,fn)=>listeners.set(type,fn)},caches:{match:async(path)=>{cacheReads++;assert.equal(path,'/app.bundle.html');return new Response('OFFLINE PRIVATE SHELL');}},fetch:async(input,options)=>{requests.push({url:typeof input==='string'?input:input.url,options});if(!online)throw Error('offline');if(failures>0){failures--;throw Error('transient');}if(alternateAvailable&&options?.method==='HEAD'&&new URL(typeof input==='string'?input:input.url).pathname==='/acceso')return new Response(null,{status:200,headers:{'Content-Type':'text/html'}});return new Response(status===200?'LIVE HTML':'status '+status,{status});}});
 vm.runInContext(source,context);
 function nav(target,language='es'){let response;listeners.get('fetch')({request:{url:new URL(target,origin).href,method:'GET',mode:'navigate',headers:new Headers({'Accept-Language':language})},respondWith:p=>{response=p;}});return response;}
 for(const p of ['/registro.html','/suscripcion.html','/terminos','/privacidad','/reembolsos','/catalogo/menu','/desconocido','/api/auth/me']){
  assert.equal(nav(p),undefined,p);
 }
 assert.equal(cacheReads,0);
 assert.equal(await (await nav('/app.bundle.html?msbuild=abc')).text(),'LIVE HTML');
 const remote=new URL(requests.at(-1).url);
 assert.equal(remote.pathname,'/app.bundle.html');
 assert.equal(remote.searchParams.get('msbuild'),'abc');
 assert.ok(remote.searchParams.get('msnav'));
 assert.equal(requests.at(-1).options.cache,'no-store');
 assert.equal(requests.at(-1).options.credentials,'same-origin');
 assert.equal(await (await nav('/')).text(),'LIVE HTML');
 const beforeRetry=requests.length;failures=1;
 assert.equal(await (await nav('/app.bundle.html?route=guide')).text(),'LIVE HTML');
 assert.equal(requests.length,beforeRetry+2);
 assert.equal(new URL(requests.at(-1).url).searchParams.get('route'),'guide');
 status=403;const before403=requests.length;assert.equal((await nav('/app.bundle.html')).status,403);assert.equal(requests.length,before403+1);
 status=503;const before503=requests.length;assert.match(await (await nav('/')).text(),/msOfflineEntry/);assert.equal(requests.length,before503+3);
 alternateAvailable=true;const redirect=await nav('/app.bundle.html?route=guide');assert.equal(redirect.status,302);assert.equal(redirect.headers.get('location'),origin+'/acceso?route=guide');
 assert.equal(requests.at(-1).options.method,'HEAD');assert.equal(requests.at(-1).options.credentials,'same-origin');
 const aliasBefore=requests.length;assert.match(await (await nav('/acceso')).text(),/msOfflineEntry/);assert.equal(requests.length,aliasBefore+2,'Alternate entry never redirects to itself');
 alternateAvailable=false;
 status=200;
 online=false;
 assert.equal(nav('/registro.html'),undefined);
 assert.equal(nav('/suscripcion.html'),undefined);
 assert.equal(cacheReads,0);
 const offline=await nav('/app.bundle.html');assert.equal(offline.status,200);assert.equal(offline.headers.get('cache-control'),'no-store');
 const content=await offline.text();assert.match(content,/id="msOfflineEntry"/);assert.match(content,/Sin conexión con MATTSYSTEM/);assert.doesNotMatch(content,/OFFLINE PRIVATE SHELL|app-shell|<script(?! src="\/offline-recovery\.js\?v=1")/);assert.match(content,/offline-recovery\.js\?v=1/);assert.match(content,/class="ms-recovery-alternate" href="\/acceso"/);assert.match(offline.headers.get('content-security-policy'),/script-src 'self'/);
 assert.match(await (await nav('/','en-US')).text(),/MATTSYSTEM is not connected/);
 assert.equal(cacheReads,0);
});

test('PWA installation requests uncached shell resources before activating',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.resolve(__dirname,'../sw.js'),'utf8'),listeners=new Map();let precached=[],activated=false;
 const context=vm.createContext({URL,Request,self:{location:{origin:'https://example.invalid'},addEventListener:(t,fn)=>listeners.set(t,fn),skipWaiting:()=>{activated=true;}},caches:{open:async()=>({addAll:async requests=>{precached=requests;}})}});
 vm.runInContext(source,context);
 let installed;listeners.get('install')({waitUntil:p=>{installed=p;}});await installed;
 assert.ok(precached.length>10);assert.ok(precached.every(r=>r.cache==='reload'&&r.credentials==='same-origin'));
 assert.ok(precached.some(r=>new URL(r.url).pathname==='/app.bundle.html'));assert.ok(activated);
});

test('gastronomy localization preserves canonical payment values and leaves user data untouched',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const root=path.resolve(__dirname,'..'),shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8'),erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const from=shell.lastIndexOf('rows=')+5,to=shell.indexOf('],dict=',from)+1;
 const rows=JSON.parse(shell.slice(from,to)),dict=new Map(rows.map(r=>[r[0].toLocaleLowerCase('es'),r]));
 const langs=['es','en','pt'],source=shell.slice(shell.lastIndexOf('const translate=text=>'),shell.lastIndexOf('function updateText(root)'));
 const translate=new Function('langs','dict','language','text',source+'return translate(text);');
 for(const [label,en,pt] of [['Efectivo','Cash','Dinheiro'],['Transferencia','Bank transfer','Transferência'],['Tarjeta','Card','Cartão'],['Registrar pedido','Record order','Registrar pedido']]){
  assert.equal(translate(langs,dict,'en',label),en);
  assert.equal(translate(langs,dict,'pt',label),pt);
  assert.equal(translate(langs,dict,'es',label),label);
 }
 assert.equal(translate(langs,dict,'pt','Cliente QA 123'),'Cliente QA 123');
 for(const method of ['Efectivo','Transferencia','Tarjeta','QR']){
  assert.ok(erp.includes('<option value="'+method+'">'+method+'</option>'),method);
  assert.ok(!erp.includes('<option>'+method+'</option>'),method);
 }
 assert.ok(shell.includes('[data-pos-product] > small'));
 assert.ok(!shell.includes('"[data-pos-product]"'));
 assert.ok(shell.includes('[data-pos-form] select[name="paymentMethod"] option[value]'));
 assert.ok(shell.includes('[data-catalog-payment] option[value]'));
});

test('ERP localizations keep payment and inventory values, protect names, and retain experience headings',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const root=path.resolve(__dirname,'..'),shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8'),erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const from=shell.lastIndexOf('rows=')+5,to=shell.indexOf('],dict=',from)+1;
 const rows=JSON.parse(shell.slice(from,to)),dict=new Map(rows.map(r=>[r[0].toLocaleLowerCase('es'),r]));
 const langs=['es','en','pt'],source=shell.slice(shell.lastIndexOf('const translate=text=>'),shell.lastIndexOf('function updateText(root)'));
 const translate=new Function('langs','dict','language','text',source+'return translate(text);');
 for(const [label,en,pt] of [['Registrar venta','Record sale','Registrar venda'],['Historial de compras','Purchase history','Histórico de compras'],['Sin stock','Out of stock','Sem estoque'],['Solicitudes de suscripción','Subscription requests','Solicitações de assinatura']]){
  assert.equal(translate(langs,dict,'en',label),en);assert.equal(translate(langs,dict,'pt',label),pt);assert.equal(translate(langs,dict,'es',label),label);
 }
 for(const [value,label] of [['entry','Entrada'],['exit','Salida'],['waste','Pérdida de inventario'],['adjustment','Ajuste (nuevo stock)'],['Mixto','Efectivo + transferencia'],['Otro','Otro']])assert.ok(erp.includes('<option value="'+value+'">'+label+'</option>'),value);
 const guard=shell.slice(shell.lastIndexOf('function updateText(root)'),shell.lastIndexOf('function attr(el,key)'));
 assert.ok(guard.includes('[data-erp-form="sales"] select[name="paymentMethod"] option[value]'));
 assert.ok(guard.includes('[data-erp-form="inventory"] select[name="movementType"] option[value]'));
 for(const module of ['sales','inventory','purchases']){assert.ok(guard.includes('[data-erp-form="'+module+'"] select[name="productId"] option[value=""]'));assert.ok(!guard.includes('[data-erp-form="'+module+'"] select[name="productId"] option[value]'));}
 assert.ok(erp.includes('heading.dataset.msCanonicalHeading||heading.textContent.trim()'));
 assert.ok(erp.includes('heading.dataset.msCanonicalHeading=label'));
 assert.ok(!shell.includes('"#msInventoryProducts .ms-inventory-item"'));
 assert.ok(!shell.includes('"#msSubscriptionRequests"'));
});


test('backup health separates valid checksums, compatible coverage, and missed daily checks',()=>{
 const {backupCoverageStatus}=require('../lib/health-review');
 const healthy={active:2,total:15,valid:15,compatible:9,missing:0,failures:0,cronOverdue:false};
 assert.equal(backupCoverageStatus(healthy),'operational'); // history remains preserved
 assert.equal(backupCoverageStatus({...healthy,compatible:0,missing:2}),'warning');
 assert.equal(backupCoverageStatus({...healthy,missing:1}),'warning');
 assert.equal(backupCoverageStatus({...healthy,cronOverdue:true}),'warning');
 assert.equal(backupCoverageStatus({...healthy,valid:14}),'critical');
 assert.equal(backupCoverageStatus({...healthy,failures:1}),'critical');
 assert.equal(backupCoverageStatus({...healthy,total:0,valid:0,compatible:0}),'unknown');
 assert.equal(backupCoverageStatus({...healthy,active:0}),'not_applicable');
 const api=require('node:fs').readFileSync(require('node:path').join(__dirname,'../api/[...path].js'),'utf8');
 assert.match(api,/COUNT\(\*\) FILTER\(WHERE valid AND schema_compatible\)::int AS compatible/);
 assert.match(api,/bb\.valid AND bb\.schema_compatible/);
 assert.match(api,/backupCronAgeHours>36/);
});
