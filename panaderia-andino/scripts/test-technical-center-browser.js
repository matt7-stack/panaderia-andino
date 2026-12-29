'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{chromium}=require('playwright');
const ui=require('../technical-center');
const script=fs.readFileSync(path.join(__dirname,'../technical-center.js'),'utf8');
const report={id:'00000000-0000-4000-8000-000000000001',schema:1,type:'integral',outcome:'review',operation:'Técnico integral',actor:{name:'Administrador QA',role:'Administrador principal'},startedAt:'2026-12-09T12:00:00Z',capturedAt:'2026-12-09T12:00:01Z',durationMs:1000,environment:'preview',commit:'a'.repeat(40),sections:[{title:'Resumen ejecutivo',rows:[{label:'Resultado',value:'Contenido detallado exclusivo del documento',unit:''}]},{title:'Plan de acción priorizado',rows:[{label:'Seguimiento',value:'Comprobar latencia y función',unit:''}]}],nextSteps:['Verificar el resultado']};
const pdf=Buffer.from(ui.operationPdf(report,true));
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 for(const width of [320,390,1440]){
  const page=await browser.newPage({viewport:{width,height:900},acceptDownloads:true});
  let popups=0;const errors=[];
  page.on('popup',()=>popups++);page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://technical-test.invalid/**',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/api/health/ready')return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true}})});
   if(url.pathname==='/technical-center.js')return route.fulfill({status:200,contentType:'application/javascript; charset=utf-8',body:script});
   if(url.pathname==='/api/admin/technical-reports'&&url.searchParams.get('download')==='pdf'){
    assert.equal(url.searchParams.get('id'),report.id);
    return route.fulfill({status:200,headers:{'content-type':'application/pdf','content-disposition':'attachment; filename="'+ui.operationFileName(report)+'"','cache-control':'private, no-store'},body:pdf});
   }
   return route.fulfill({status:200,contentType:'text/html; charset=utf-8',body:'<!doctype html><html lang="es-PY"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>body{margin:0;padding:8px;font:14px system-ui;color:#192a37;background:#fff}body.dark{color:#e5e8ea;background:#18232b;--bs-body-bg:#1e303b}</style></head><body class="platform-admin"><section id="page-admin-tecnico" class="active"><div id="msTechnicalMount"></div></section><script src="/technical-center.js"></script></body></html>'});
  });
  await page.addInitScript(({report})=>{
   window.qa={rows:[],listCalls:0,createCalls:0,caseCalls:0,repairCalls:0};
   window.PanaderiaAuth={user:{name:'Administrador QA',isPlatformAdmin:true},api:async(url,options={})=>{
    const u=new URL(url,location.origin);
    if(u.pathname==='/api/admin/technical-repair'){window.qa.repairCalls++;const input=JSON.parse(options.body);return {report:{...report,reference:input.requestId,type:'maintenance'},reportRecorded:true,alert:'not_required'};}
    if(u.pathname==='/api/admin/weekly-technical-report')return {enabled:true};
    if(u.pathname==='/api/admin/technical-incidents'){window.qa.caseCalls++;return {signals:[],incidents:[],repairSignals:[{id:'00000000-0000-4000-8000-000000000009',kind:'connection',at:'2026-12-09T10:00:00Z',after:'failed'}],actions:[],states:{}};}
    if(u.pathname==='/api/admin/technical-reports'){
     if(options.method==='POST'){
      const input=JSON.parse(options.body);
      if(input.action!=='generate'||input.format!=='integral')throw Error('Unexpected report');
      window.qa.createCalls++;window.qa.rows=[{id:report.id,type:report.type,outcome:report.outcome,operation:report.operation,actor_name:report.actor.name,captured_at:report.capturedAt,commit:report.commit}];return {report,reportRecorded:true};
     }
     window.qa.listCalls++;return {reports:window.qa.rows,more:false};
    }
    throw Error('Unexpected API '+u.pathname);
   }};
  },{report});
  await page.goto('https://technical-test.invalid/');
  assert.equal(await page.evaluate(()=>document.characterSet),'UTF-8');
  const panel=page.locator('.ms-tech');
  await panel.waitFor();
  assert.equal(await page.locator('[data-tech-tab]').count(),12);
  const pane=key=>page.locator('[data-tech-pane="'+key+'"]'),tab=key=>page.locator('[data-tech-tab="'+key+'"]');
  const choose=async key=>{
   const menu=panel.locator('select.tech-switch');
   if(await menu.isVisible())await menu.selectOption(key);
   else await tab(key).click();
   assert.equal(await tab(key).getAttribute('aria-pressed'),'true');
  };
  assert.equal(await pane('status').isVisible(),true);
  assert.equal(await pane('history').isVisible(),false);
  assert.equal(await panel.locator('.ms-tech-hero>small').isVisible(),false,'Redundant banner removed only for primary administration');
  const contrast=({fg,bg})=>{const lum=s=>{const v=s.match(/\d+/g).slice(0,3).map(Number).map(x=>{x/=255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});return .2126*v[0]+.7152*v[1]+.0722*v[2];};const a=lum(fg),b=lum(bg);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>{document.documentElement.dataset.mattsystemTheme=theme;document.body.classList.toggle('dark',theme==='dark');},theme);
   const buttons=await panel.evaluate(p=>{const box=p.querySelector('[data-tech-pane=status] .ms-tech-box'),targets=[...box.querySelectorAll('.ms-tech-btn')].filter(n=>n.getClientRects().length);return {surface:getComputedStyle(box).backgroundColor,text:getComputedStyle(box).color,buttons:targets.map(n=>({fg:getComputedStyle(n).color,bg:getComputedStyle(n).backgroundColor,height:n.getBoundingClientRect().height,disabled:n.disabled}))};});
   assert.equal(buttons.surface,theme==='dark'?'rgb(41, 37, 74)':'rgb(255, 255, 255)');
   assert(contrast({fg:buttons.text,bg:buttons.surface})>=4.5,'Readable technical center '+theme);
   assert(buttons.buttons.length>0&&buttons.buttons.every(b=>b.height>=44&&(b.disabled||contrast(b)>=4.5)),'Readable technical actions '+theme+' '+width+' '+JSON.stringify(buttons));
   const menu=panel.locator('select.tech-switch');
   if(await menu.isVisible()){assert((await menu.boundingBox()).height>=44);assert.equal(await menu.locator('option').count(),12);}
   else for(const t of await panel.locator('.ms-tech-tab:visible').all())assert((await t.boundingBox()).height>=44,'Desktop section target');
  }
  await page.evaluate(()=>{delete document.documentElement.dataset.mattsystemTheme;document.body.classList.remove('dark');});
  for(const key of ['repair','performance','database','infrastructure','tests','recovery','team','manual']){await choose(key);assert.equal(await pane(key).isVisible(),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Overflow '+key+' '+width);}
  assert.equal(await page.evaluate(()=>window.qa.caseCalls+window.qa.listCalls+window.qa.createCalls),0);
  await choose('repair');await pane('repair').getByRole('button',{name:'Ejecutar reparación segura'}).click();await page.waitForFunction(()=>window.qa.repairCalls===1);await pane('repair').getByText('Informe archivado.',{exact:false}).first().waitFor();assert.equal(await pane('repair').getByRole('button',{name:'Descargar evidencia local PDF'}).isVisible(),true);
  await choose('history');await page.waitForFunction(()=>window.qa.listCalls===1);
  await choose('reports');
  assert.equal(await pane('reports').isVisible(),true);
  assert.equal(await pane('history').isVisible(),false);
  await pane('reports').getByRole('button',{name:'Crear informe',exact:true}).click();
  await pane('reports').locator('.ms-tech-report-row').waitFor();
  assert.equal(await page.evaluate(()=>window.qa.createCalls),1);
  assert.equal(await pane('reports').getByText('Contenido detallado exclusivo del documento').count(),0);
  assert.equal(await panel.locator('iframe,embed,object').count(),0);
  const oldUrl=page.url();
  const download=async scope=>{
   const [file]=await Promise.all([page.waitForEvent('download'),scope.locator('.ms-tech-report-row').first().getByRole('button',{name:'Descargar informe PDF'}).click()]);
   assert.equal(file.suggestedFilename(),ui.operationFileName(report));
   assert.deepEqual(fs.readFileSync(await file.path()),pdf);
   assert.equal(page.url(),oldUrl);
  };
  await download(pane('reports'));
  await pane('reports').getByRole('button',{name:'Ver historial',exact:true}).click();
  await pane('history').locator('.ms-tech-report-row').waitFor();
  assert.equal(await pane('history').locator('.ms-tech-report-row').count(),1);
  assert.equal(await page.evaluate(()=>window.qa.listCalls),2);
  await download(pane('history'));
  // A dedicated one-shot route makes the session-expiry response observable and independent of a previous download.
  const expired=route=>route.fulfill({status:401,headers:{'content-type':'application/json','cache-control':'no-store'},body:JSON.stringify({error:'Sin sesión'})});
  const matchesDownload=url=>url.pathname==='/api/admin/technical-reports'&&url.searchParams.get('download')==='pdf';
  await page.route(matchesDownload,expired,{times:1});
  const card=pane('history').locator('.ms-tech-report-row');
  const downloadButton=card.getByRole('button',{name:'Descargar informe PDF'});
  const [denied]=await Promise.all([page.waitForResponse(res=>matchesDownload(new URL(res.url()))&&res.status()===401),downloadButton.click()]);
  assert.equal(denied.status(),401);
  await card.locator('.ms-tech-download-note[data-state="error"]').waitFor({state:'visible'});
  assert.match(await card.locator('.ms-tech-download-note').innerText(),/No se pudo descargar/);
  assert.equal(await downloadButton.isEnabled(),true);
  await download(pane('history'));
  assert.equal(page.url(),oldUrl);
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>document.body.classList.toggle('dark',theme==='dark'),theme);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'Horizontal overflow: '+width+' '+theme);
  }
  await choose('incidents');
  assert.equal(await pane('incidents').isVisible(),true);
  await page.waitForFunction(()=>window.qa.caseCalls===1,{},{timeout:10000});
  await pane('incidents').locator('[role="status"][data-state="ready"]').waitFor({state:'visible',timeout:10000});
  assert.equal(await pane('incidents').locator('[data-incident-empty="true"]').isVisible(),true);
  assert.match(await pane('incidents').locator('[data-incident-empty="true"]').innerText(),/No hay nuevas señales/);assert.equal(await pane('incidents').getByRole('button',{name:'Abrir expediente de reparación'}).isVisible(),true);
  await pane('incidents').getByRole('button',{name:'Consultar solicitudes lentas',exact:true}).click();
  await page.waitForFunction(()=>window.qa.caseCalls===2,{},{timeout:10000});
  assert.equal(await panel.locator('iframe,embed,object').count(),0);
  assert.equal(popups,0);
  assert.deepEqual(errors,[]);
  await page.evaluate(()=>{window.PanaderiaAuth.user.isPlatformAdmin=false;window.dispatchEvent(new Event('panaderia:authenticated'));});
  assert.equal(await page.locator('.ms-tech').count(),0);
  await page.close();
  console.log('PASS technical center: '+width+'px, light/dark, compact archive, direct PDF, expired-session handling, access isolation');
 }
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
