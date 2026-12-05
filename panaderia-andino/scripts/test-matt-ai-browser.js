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
 await page.locator('#mattAiAdminOpen').click();
 await page.getByRole('button',{name:'Resumen de la plataforma'}).click();
 assert.match(await page.locator('.matt-ai-log').innerText(),/Negocios activos: 1/);
 await page.getByRole('button',{name:'Suspender Matt AI para todos'}).click();
 await page.getByRole('button',{name:'Reactivar Matt AI'}).click();
 await page.getByRole('button',{name:'Suspender Matt AI para todos'}).waitFor();
 assert.equal(await page.evaluate(()=>window.mock.enabled),true);
 await page.getByRole('button',{name:'Cerrar',exact:true}).click();
 await page.evaluate(()=>{window.mock.admin=false;});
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
 console.log('PASS Matt AI guided expense and employee confirmation, access link, administrator suspension');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});