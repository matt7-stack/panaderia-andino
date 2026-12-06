'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const script=fs.readFileSync(path.join(__dirname,'../matt-ai.js'),'utf8');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://matt-ai-test.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:'<!doctype html><html><body><button id="mattAiButton">Matt AI</button><button id="mattAiAdminOpen">Admin</button><script>'+script+'</script></body></html>'}));
 await page.addInitScript(()=>{
  const id='ab7ef837-0783-4b28-882d-d59ac2ec0132';
  window.mock={admin:true,enabled:true,requests:[]};
  window.PanaderiaAuth={user:{id},api:async(path,options={})=>{
   if(path!=='/api/matt-ai')throw Error('Unexpected route');
   const m=window.mock;
   if(options.method==='PUT'){m.requests.push({method:'PUT',body:JSON.parse(options.body)});m.enabled=JSON.parse(options.body).enabled;return {enabled:m.enabled};}
   if(options.method==='POST'){const b=JSON.parse(options.body);if(b.action==='question')return {topic:'expense'};m.requests.push({method:'POST',body:b});if(!m.enabled)throw Error('Suspendido');return b.action==='employee'?{employee:{id},accessLink:{path:'/app.bundle.html#acceso=example-test-token'}}:{replayed:false};}
   return {admin:m.admin,globalEnabled:m.enabled,available:m.enabled,expense:!m.admin&&m.enabled,employee:!m.admin&&m.enabled,branches:[{id,name:'Central'}],summary:{businesses:1,licenses:1,expiring:0,backups:0,assistant_businesses:0}};
  }};
 });
 page.on('dialog',d=>d.accept());
 await page.goto('https://matt-ai-test.invalid/');
 await page.evaluate(()=>{window.mock.admin=false;window.PanaderiaAuth.user.role='admin';window.PanaderiaAuth.user.isPlatformAdmin=false;});
 await page.locator('#mattAiAdminOpen').click();
 assert.equal(await page.locator('#mattAiDialog').isVisible(),false);
 await page.locator('#mattAiButton').click();
 await page.getByRole('button',{name:'Registrar un gasto'}).click();
 await page.getByRole('button',{name:'Central',exact:true}).click();
 const answer=async value=>{await page.getByRole('textbox',{name:'Tu respuesta'}).fill(value);await page.getByRole('button',{name:'Enviar',exact:true}).click();};
 await answer('50.000');await answer('Insumos');await answer('Compras');await page.getByRole('button',{name:'Hoy',exact:true}).click();await page.getByRole('button',{name:'Transferencia',exact:true}).click();
 await page.getByRole('button',{name:'Confirmar y guardar'}).waitFor();
 assert.equal(await page.evaluate(()=>window.mock.requests.filter(r=>r.method==='POST').length),0);
 await page.getByRole('button',{name:'Confirmar y guardar'}).click();
 await page.getByRole('button',{name:'Crear empleado'}).click();
 await answer('Empleado QA');await answer('empleado@example.invalid');await page.getByRole('button',{name:'Empleado',exact:true}).click();
 await page.getByRole('button',{name:'Confirmar y guardar'}).click();
 await page.getByRole('textbox',{name:'Enlace privado de acceso'}).waitFor();
 assert.equal(await page.getByRole('textbox',{name:'Enlace privado de acceso'}).inputValue(),'https://matt-ai-test.invalid/app.bundle.html#acceso=example-test-token');
 const saved=await page.evaluate(()=>window.mock.requests.filter(r=>r.method==='POST').map(r=>r.body));
 assert.equal(saved.length,2);assert.equal(saved[0].item.amount,50000);assert.equal(saved[0].confirm,true);assert.equal(saved[1].role,'employee');
 assert.deepEqual(errors,[]);
 console.log('PASS Matt AI guided expense and employee confirmation, access link, administrator control separation');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});

(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 const html=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 const adminScript=fs.readFileSync(path.join(__dirname,'../matt-ai-admin.js'),'utf8');
 const start=html.indexOf('<section class="page-view" id="page-admin-matt-ai"');
 const end=html.indexOf('</section>',start);
 assert(start>=0&&end>start);
 const css=(html.match(/<style\b[^>]*>[\s\S]*?<\/style>/gi)||[]).join('\n');
 const section=html.slice(start,end+10);
 const fixture='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body class="platform-admin"><button id="mattAiButton">Matt AI</button><div id="accountMenuPanel"></div><button id="accountMenuToggle">Cuenta</button>'+section+'<script>'+adminScript+'<\/script></body></html>';
 for(const width of [320,390,1440]){
 const page=await browser.newPage({viewport:{width,height:800}});const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://matt-ai-admin-test.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:fixture}));
 await page.addInitScript(()=>{
 window.qa={enabled:true,failStatus:false,failMetrics:true,freeAvailable:false,sent:[],metricsCalls:0,hold:false,fail:false,waiting:[],external:[]};
 window.PanaderiaAuth={user:{id:'qa',isPlatformAdmin:true},api:async(path,options={})=>{
 const q=window.qa;
 if(path==='/api/admin/matt-ai-status'){if(q.failStatus)throw Error('QA red');return {enabled:q.enabled,globalConfigured:true,freeEnabled:q.freeAvailable,freeReady:q.freeAvailable,freeAvailable:q.enabled&&q.freeAvailable,monthlyMax:1500,reserveUsd:.002};}
 if(path==='/api/admin/matt-ai-dashboard'){q.metricsCalls++;if(q.failMetrics)throw Error('QA indicadores');return {counts:{},activity:[],topics:[]};}
 if(path==='/api/matt-ai'&&options.method==='PUT'){q.enabled=JSON.parse(options.body).enabled;return {enabled:q.enabled};}
 if(path==='/api/matt-ai'&&options.method==='POST'){q.sent.push(JSON.parse(options.body));if(q.hold)return new Promise((resolve,reject)=>q.waiting.push({resolve,reject}));if(q.fail)throw Error('QA consulta interrumpida');return {topic:'businesses',data:{businesses:7,licenses:2,expiring:1}};}
 if(path==='/api/admin/matt-ai-free'&&options.method==='POST'){q.external.push(JSON.parse(options.body));throw Error('QA proveedor interrumpido');}
 throw Error('Unexpected request '+path);
 }};
 });
 await page.goto('https://matt-ai-admin-test.invalid/app.bundle.html');
 await page.evaluate(()=>{document.getElementById('page-admin-matt-ai').classList.add('active');window.MattsystemAdminAiChat.open();});
 const dialog=page.locator('#maiAdminChatDialog'),input=page.locator('#maiInput'),send=page.locator('#maiSend');
 await dialog.waitFor({state:'visible'});
 await page.waitForFunction(()=>!document.getElementById('maiSend').disabled);
 await page.waitForFunction(()=>window.qa.metricsCalls>0);
 await input.fill('Resumen de negocios');await send.click();
 await page.waitForFunction(()=>document.getElementById('maiChat').textContent.includes('Negocios activos: 7'));
 assert.equal(await page.evaluate(()=>window.qa.sent.length),1);
 assert.equal(await page.locator('#maiMode').inputValue(),'guided');
 assert.equal(await page.locator('#maiMode option[value="free"]').isDisabled(),true);
 await page.waitForFunction(()=>!document.getElementById('maiSend').disabled);
 assert(await input.evaluate(el=>{const r=el.getBoundingClientRect();return r.width>50&&r.left>=0&&r.right<=innerWidth+1;}));
 await page.evaluate(()=>window.qa.failStatus=true);
 await dialog.getByRole('button',{name:'Actualizar disponibilidad'}).click();
 await page.waitForFunction(()=>document.getElementById('maiAdminChatStatus').textContent.includes('QA red'));
 assert(await send.isDisabled());
 await page.evaluate(()=>{window.qa.failStatus=false;window.qa.enabled=false;});
 await dialog.getByRole('button',{name:'Actualizar disponibilidad'}).click();
 const reactivate=dialog.getByRole('button',{name:'Reactivar Matt AI'});
 await reactivate.waitFor({state:'visible'});assert(await send.isDisabled());
 page.once('dialog',d=>d.accept());await reactivate.click();
 await page.waitForFunction(()=>!document.getElementById('maiSend').disabled);
 assert.equal(await page.evaluate(()=>window.qa.enabled),true);
 await dialog.getByRole('button',{name:'Cerrar',exact:true}).click();
 assert.equal(await dialog.isVisible(),false);
 await page.evaluate(()=>{window.qa.freeAvailable=true;window.MattsystemAdminAiChat.open();});
 await page.waitForFunction(()=>!document.getElementById('maiMode').disabled);
 await page.locator('#maiMode').selectOption('free');
 await input.fill('Consulta sin enviar');
 page.once('dialog',d=>d.dismiss());await send.click();
 assert.equal(await input.inputValue(),'Consulta sin enviar');
 assert.equal(await page.evaluate(()=>window.qa.sent.length),1);
 // Explicit consent is required even on a retry; a failed provider call must preserve the text.
 page.once('dialog',d=>d.accept());await send.click();
 await page.waitForFunction(()=>document.getElementById('maiInput').value==='Consulta sin enviar'&&!document.getElementById('maiSend').disabled);
 assert.equal(await page.evaluate(()=>window.qa.external.length),1);
 assert.equal(await page.evaluate(()=>window.qa.external[0].externalConsent),true);
 await page.locator('#maiMode').selectOption('guided');
 await page.evaluate(()=>{window.qa.fail=true;});
 await input.fill('Consulta de prueba fallida');await send.click();
 await page.waitForFunction(()=>document.getElementById('maiInput').value==='Consulta de prueba fallida'&&!document.getElementById('maiSend').disabled);
 assert.match(await page.locator('#maiChat').textContent(),/QA consulta interrumpida/);
 await page.evaluate(()=>{window.qa.fail=false;window.qa.hold=true;});
 await send.click();
 await page.waitForFunction(()=>window.qa.waiting.length===1);
 await page.locator('#maiOperationStatus').waitFor({state:'visible'});
 assert(await send.isDisabled());
 // Simulate a fresh administrator session while the previous request is outstanding.
 await page.evaluate(()=>{window.PanaderiaAuth.user={id:'qa-new',isPlatformAdmin:true};window.dispatchEvent(new CustomEvent('panaderia:authenticated',{detail:window.PanaderiaAuth.user}));window.MattsystemAdminAiChat.open();});
 await page.waitForFunction(()=>!document.getElementById('maiSend').disabled);
 if(await page.locator('#maiMode').inputValue()!=='guided')await page.locator('#maiMode').selectOption('guided');
 await input.fill('Nueva sesión');await send.click();
 await page.waitForFunction(()=>window.qa.waiting.length===2);
 await page.evaluate(()=>window.qa.waiting[0].resolve({topic:'businesses',data:{businesses:999,licenses:0,expiring:0}}));
 // An old response must neither render private information nor unlock the current send.
 assert(await send.isDisabled());
 assert.doesNotMatch(await page.locator('#maiChat').textContent(),/999/);
 await page.evaluate(()=>window.qa.waiting[1].resolve({topic:'businesses',data:{businesses:8,licenses:2,expiring:1}}));
 await page.waitForFunction(()=>document.getElementById('maiChat').textContent.includes('Negocios activos: 8')&&!document.getElementById('maiSend').disabled);
 assert.doesNotMatch(await page.locator('#maiChat').textContent(),/999|Consulta de prueba fallida/);
 assert.equal(await page.locator('#maiOperationStatus').isVisible(),false);
 assert.deepEqual(errors,[]);
 await page.close();
 console.log('PASS Matt AI admin chat '+width+'px: metrics failure, send, reconnect, reactivation, consent, preserved input, session isolation');
 }
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
