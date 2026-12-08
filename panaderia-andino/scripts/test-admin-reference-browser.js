#!/usr/bin/env node
'use strict';
// Exercises all nine new layouts using the actual shipped page markup and
// styles, isolated from production credentials, APIs and customer data.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const nav=fs.readFileSync(path.join(root,'admin-nav.js'),'utf8');
const start=nav.indexOf('/* MATTSYSTEM: nine approved owner reference workspaces');
assert(start>=0);
const script=nav.slice(start);
const ids=['admin-matt-ai','reportes-globales','admin-equipo','admin-commercial','admin-cotizador','admin-support','admin-version-published','admin-contracts','admin-precios'];
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  for(const id of ids){
   const page=await browser.newPage({viewport:{width:1440,height:900}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>r.abort());
   await page.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin"><main class="page-content"></main></body></html>');
   await page.evaluate(({html,id})=>{
     const source=new DOMParser().parseFromString(html,'text/html');
     for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
     const css=document.createElement('style');
     css.textContent='body{margin:0}.page-content{width:100%;margin:0;padding:12px;box-sizing:border-box}.page-view.active{display:block!important}.form-control,.form-select{max-width:100%;box-sizing:border-box}.table-responsive{overflow-x:auto;max-width:100%}';
     document.head.append(css);
     const section=source.getElementById('page-'+id);if(!section)throw Error('Missing '+id);
     section.querySelectorAll('script').forEach(n=>n.remove());
     section.classList.add('active');
     document.querySelector('main').append(section);
     window.originals=[...section.querySelectorAll('[id]')];
     window.PanaderiaAuth={user:{id:'qa-client',isPlatformAdmin:false}};
     window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);
     if(id==='admin-matt-ai'){
       window.assistantHome=document.createComment('matt-ai-assistant-home');
       document.getElementById('maiAssistantPanel').before(window.assistantHome);
     }
   },{html,id});
   await page.addScriptTag({content:script});
   assert.equal(await page.locator('.nine-hero').count(),0,'Client received owner layout '+id);
   await page.evaluate(id=>{
      window.PanaderiaAuth.user={id:'qa-admin',isPlatformAdmin:true};
      document.body.classList.add('admin-support-mode');
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
   },id);
   assert.equal(await page.locator('.nine-hero').count(),0,'Business assistance received owner layout '+id);
   await page.evaluate(id=>{
      document.body.classList.remove('admin-support-mode');
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
   },id);
   assert.equal(await page.locator('.nine-hero').count(),1,'Repeated navigation '+id);
   assert.equal(await page.locator(':scope .nine-duplicate-heading:visible').count(),0,'Duplicate title remains visible '+id);
   assert.equal(await page.locator('.nine-hero-heading[role="heading"][aria-level="1"]:visible').count(),1,'Retained title is missing '+id);
   assert(await page.evaluate(()=>[...document.querySelectorAll('.nine-heading-actions button')].every(n=>n.isConnected&&n.getBoundingClientRect().height>0)),'Header actions were hidden '+id);
   if(id==='reportes-globales'){
     assert.equal(await page.locator('.nine-heading-actions [data-export-table]:visible').count(),2);
     assert.equal(await page.locator('#refreshGlobalReports:visible').count(),1);
   }
   assert.equal(await page.locator('.nine-workspace').count(),1);
   assert(await page.evaluate(()=>window.originals.every(n=>n.isConnected&&document.getElementById(n.id)===n)),'An original control was removed or duplicated '+id);
   if(id==='admin-matt-ai'){
     assert(await page.evaluate(()=>{
       const assistant=document.getElementById('maiAssistantPanel'),home=window.assistantHome;
       if(!home.isConnected||!home.parentElement.closest('.nine-main'))return false;
       const dialog=document.createElement('div');document.body.append(dialog);dialog.append(assistant);
       home.after(assistant);dialog.remove();
       return assistant.isConnected&&assistant.closest('.nine-main')!==null;
     }),'Account assistant restore anchor was detached');
   }
   if(id==='admin-commercial'){
     await page.evaluate(()=>{
       document.getElementById('salesPipelineList').innerHTML='<table><tbody><tr data-pipeline-row="qa" data-business-name="QA"><td><strong>Prospecto QA</strong></td><td><select data-field="stage"><option value="new">Nuevo</option></select></td><td><input data-field="estimatedValue" value="123000"></td><td></td><td><span>Sin fecha</span><input data-field="nextFollowUpAt"></td></tr></tbody></table>';
     });
     await page.locator('.nine-kanban-card').waitFor();
     assert.match(await page.locator('.nine-kanban-card').textContent(),/Prospecto QA/);
   }
   if(id==='admin-commercial'){
     await page.locator('.nine-search').fill('No existe');
     assert.equal(await page.locator('.nine-kanban-card').count(),0);
     assert.match(await page.locator('.nine-filter-status').textContent(),/0 de 1/);
     await page.locator('.nine-search').fill('prospecto qa');
     assert.equal(await page.locator('.nine-kanban-card').count(),1);
     await page.locator('.nine-filter').selectOption('lost');
     assert.equal(await page.locator('.nine-kanban-card').count(),0);
     await page.locator('.nine-filter').selectOption('');
     assert.equal(await page.locator('.nine-kanban-card').count(),1);
   }
   if(id==='admin-support'){
     await page.evaluate(()=>{document.getElementById('adminSupportTickets').innerHTML='<div class="support-ticket" data-ticket="qa-open"><strong>Consulta QA</strong><span class="badge">open</span><textarea class="ticket-reply"></textarea></div><div class="support-ticket" data-ticket="qa-closed"><strong>Otra consulta</strong><span class="badge">closed</span></div>';});
     await page.locator('.nine-filter-status').filter({hasText:'2 de 2'}).waitFor();
     await page.locator('.nine-filter').selectOption('open');
     assert.equal(await page.locator('.support-ticket:visible').count(),1);
     await page.locator('.ticket-reply').fill('Borrador de prueba');
     await page.locator('.nine-filter').selectOption('closed');
     assert.equal(await page.locator('.support-ticket:visible').count(),1);
     await page.locator('.nine-filter').selectOption('open');
     assert.equal(await page.locator('.ticket-reply').inputValue(),'Borrador de prueba');
     await page.locator('.nine-search').fill('No existe');
     assert.equal(await page.locator('.support-ticket:visible').count(),0);
     assert(await page.locator('.nine-filter-empty').isVisible());
   }
   if(id==='admin-cotizador'){
     await page.evaluate(()=>{const select=document.getElementById('quoteLicensePlan');select.innerHTML='<option value="basic" data-monthly="120000" data-annual-discount="0" data-user-limit="5" data-module-count="3">Básico</option><option value="professional" data-monthly="200000" data-annual-discount="10" data-user-limit="20" data-module-count="5">Profesional</option><option value="enterprise" data-monthly="320000" data-annual-discount="0">Empresa</option>';select.value='basic';document.getElementById('quotePlanPricing').innerHTML='<div class="col-md-6"><input class="form-control" type="number" data-quote-license="monthly" value="120000"></div><div class="col-md-6"><input class="form-control" type="number" data-quote-license="annual" value="0"></div>';select.addEventListener('change',()=>{document.getElementById('quotePlanPricing').querySelector('[data-quote-license="monthly"]').value=select.selectedOptions[0].dataset.monthly;});});
     await page.locator('.nine-plan-card').filter({hasText:'Profesional'}).waitFor();
     const professional=page.locator('.nine-plan-card').filter({hasText:'Profesional'});
     assert.match(await professional.textContent(),/200[.\s,]000/);
     assert.match(await professional.textContent(),/2[.\s,]160[.\s,]000/);
     await professional.click();assert.equal(await page.locator('#quoteLicensePlan').inputValue(),'professional');
   }
   if(id==='admin-precios'){
     await page.evaluate(()=>{
       const cells=(key,name)=>'<tr><td><strong>'+name+'</strong></td>'+['setup','configuration','monthly','annual'].map(f=>'<td><input type="number" class="form-control" data-plan-price="'+key+'" data-field="'+f+'" value="'+(f==='annual'?15:123456789)+'"></td>').join('')+'<td><strong data-plan-annual="'+key+'">Gs. 1.259.259.248</strong><small>12 cuotas menos descuento</small></td><td><input class="form-control" data-plan-price="'+key+'" data-field="permanent" type="number" value="123456789"></td></tr>';
       document.getElementById('priceCatalogPlans').innerHTML=cells('basic','Básico')+cells('professional','Profesional')+cells('enterprise','Empresa');
       document.getElementById('priceCatalogModules').innerHTML='<tr><td><strong>Pedidos y entregas a domicilio</strong><small class="d-block text-muted">Complemento adicional</small></td><td><input type="number" class="form-control" data-module-price="delivery" data-field="monthly" value="150000"></td><td><input type="number" class="form-control" data-module-price="delivery" data-field="setup" value="250000"></td><td>Disponible</td></tr>';
       document.getElementById('priceCatalogOther').innerHTML='<tr><td><strong>Configuración y personalización del sistema</strong></td><td><select class="form-select" data-other-concept="custom" data-field="mode"><option>Pago único</option><option>A cotizar</option></select></td><td><input class="form-control" type="number" data-other-concept="custom" data-field="price" value="1000000"></td><td><label class="form-check form-switch"><input type="checkbox" class="form-check-input" data-other-concept="custom" data-field="active" checked>Activo</label></td></tr>';
       document.getElementById('priceCatalogDurations').innerHTML='<div class="col-12 col-lg-4"><div class="border rounded-3"><strong>Profesional · precios por duración</strong><div class="d-flex justify-content-between"><span>5 años</span><strong>Gs. 6.296.296.239</strong></div></div></div>';
       document.getElementById('commercialPriceHistoryList').innerHTML='<table class="table"><thead><tr><th>Fecha</th><th>Concepto</th><th>Anterior</th><th>Nuevo</th></tr></thead><tbody><tr><td>08/12/2026</td><td>Profesional</td><td>monthly_amount: Gs. 123.456.789</td><td>monthly_amount: Gs. 1.000.000.000</td></tr></tbody></table>';
       window.qaCatalogInput=document.querySelector('[data-plan-price="professional"][data-field="monthly"]');
     });
     await page.locator('#priceCatalogPlans .pc-field-label').first().waitFor();
     assert.equal(await page.locator('#priceCatalogPlans tr.pc-message-row').count(),0);
     await page.locator('[data-plan-price="professional"][data-field="monthly"]').fill('200000');
     assert(await page.evaluate(()=>window.qaCatalogInput===document.querySelector('[data-plan-price="professional"][data-field="monthly"]')));
     assert.equal(await page.locator('[data-plan-price="professional"][data-field="monthly"]').inputValue(),'200000');
     assert.equal(await page.locator('#savePriceCatalog').count(),1);
   }
   for(const width of [320,390,768,1440]){
     await page.setViewportSize({width,height:900});
     await page.evaluate(()=>{document.activeElement?.blur();for(let n=document.querySelector('.nine-workspace');n;n=n.parentElement){n.scrollLeft=0;}window.scrollTo(0,0);});
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     const overflow=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,scrollX:window.scrollX,offenders:[...document.querySelectorAll('.nine-workspace *')].filter(n=>!n.closest('.table-responsive,.nine-kanban')&&n.getBoundingClientRect().right>innerWidth+2&&n.getBoundingClientRect().width>0).slice(0,12).map(n=>({id:n.id,tag:n.tagName,className:String(n.className),right:n.getBoundingClientRect().right}))}));
     assert(overflow.width<=width+2,'Horizontal document overflow '+id+' '+width+' '+JSON.stringify(overflow));
     if(width<=390){
       const controls=await page.locator('.nine-workspace>.nine-rail:first-child .nine-panel:first-child .nine-action').evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width})));
       assert(controls.length>0&&controls.every(n=>n.height>=44&&n.width>0),'Mobile action target too small '+id+' '+width+' '+JSON.stringify(controls));
       if(id==='admin-matt-ai'){
         const input=await page.locator('#maiInput').boundingBox(),send=await page.locator('#maiSend').boundingBox();
         assert(input&&send&&input.width>0&&send.width>0&&Math.abs(input.y-send.y)<3&&send.x+send.width<=width+2,'Mobile chat composer misaligned');
       }
     }
     if(id==='admin-precios'){
       const issues=await page.evaluate(()=>{
         const result=[],page=document.querySelector('#page-admin-precios'),form=document.getElementById('priceCatalogForm'),fr=form.getBoundingClientRect(),pr=page.getBoundingClientRect();
         const main=form.closest('.nine-main'),mr=main.getBoundingClientRect(),ms=getComputedStyle(main),available=mr.width-parseFloat(ms.paddingLeft)-parseFloat(ms.paddingRight)-parseFloat(ms.borderLeftWidth)-parseFloat(ms.borderRightWidth);if(fr.width<available-3||fr.width>available+3||mr.width<page.querySelector('.nine-workspace').getBoundingClientRect().width-3)result.push('form does not use the full workspace '+JSON.stringify({form:fr.width,available,main:mr.width,page:pr.width}));
         for(const row of page.querySelectorAll('.pc-card-table tbody>tr:not(.pc-message-row)')){
           const r=row.getBoundingClientRect(),cells=[...row.cells].map(n=>n.getBoundingClientRect());
           for(const cell of cells)if(cell.left<r.left-1||cell.right>r.right+1||cell.width<=0)result.push('cell clipped');
           for(let i=0;i<cells.length;i++)for(let j=i+1;j<cells.length;j++)if(Math.min(cells[i].right,cells[j].right)-Math.max(cells[i].left,cells[j].left)>1&&Math.min(cells[i].bottom,cells[j].bottom)-Math.max(cells[i].top,cells[j].top)>1)result.push('cells overlap');
           for(const field of row.querySelectorAll('input:not([type="checkbox"]),select')){const b=field.getBoundingClientRect(),c=field.closest('td').getBoundingClientRect();if(b.left<c.left-1||b.right>c.right+1||b.height<40)result.push('field clipped or too short');}
         }
         return result;
       });
       assert.deepEqual(issues,[],'Price catalog visual geometry '+width);
     }
     const rect=await page.locator('.nine-workspace').boundingBox();
     const hero=await page.locator('.nine-hero').boundingBox();
     const ancestors=await page.evaluate(()=>{const result=[];for(let n=document.querySelector('.nine-workspace');n;n=n.parentElement){const r=n.getBoundingClientRect();result.push({id:n.id,tag:n.tagName,cls:String(n.className),left:r.left,width:r.width,scrollLeft:n.scrollLeft,scrollWidth:n.scrollWidth,clientWidth:n.clientWidth});}return result;});
     assert(rect&&rect.width>0&&rect.x>=-1&&rect.x+rect.width<=width+2,'Workspace outside viewport '+id+' '+width+' '+JSON.stringify({rect,ancestors,overflow}));
     assert(hero&&hero.width>0&&hero.x>=-1&&hero.x+hero.width<=width+2,'Hero outside viewport '+id+' '+width);
   }
   assert.deepEqual(errors,[],'Browser errors '+id);
   await page.close();
   console.log('PASS administrator reference layout '+id+': owner only, original controls, repeated navigation and four viewport sizes');
  }
  const headers=await browser.newPage({viewport:{width:390,height:844}});
  await headers.route('**/*',r=>r.abort());
  await headers.setContent('<!doctype html><html><body class="platform-admin"><main class="page-content"></main></body></html>');
  await headers.evaluate(html=>{
    const source=new DOMParser().parseFromString(html,'text/html');
    for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
    for(const id of ['admin-control','admin-licencias','admin-inicio','admin-security-overview','movimientos']){
      const section=source.getElementById('page-'+id);
      section.querySelectorAll('script').forEach(n=>n.remove());
      document.querySelector('main').append(section);
    }
  },html);
  for(const id of ['admin-control','admin-licencias','admin-inicio','admin-security-overview','movimientos']){
    await headers.evaluate(id=>{document.querySelectorAll('.page-view').forEach(n=>n.classList.toggle('active',n.id==='page-'+id));},id);
    const selector=id==='admin-control'?'.cc-hero h2':id==='admin-inicio'?'.ms-home-hero h1':'.page-heading h1';
    assert.equal(await headers.locator('#page-'+id+' '+selector+':visible').count(),1,'Unique page heading missing '+id);
    if(id==='admin-control'){
      assert.equal(await headers.locator('#page-admin-control .cc-heading h1').count(),0);
      assert.equal(await headers.locator('#cc-refresh:visible').count(),1);
      assert.equal(await headers.locator('#cc-online:visible').count(),1);
    }
  }
  await headers.close();
  const menu=await browser.newPage({viewport:{width:390,height:844}});
  await menu.setContent('<!doctype html><html><body class="platform-admin"><nav class="nav-menu"><a class="nav-link" id="adminPricesNav" data-page-link="admin-precios" href="#admin-precios"><i class="bi bi-tags"></i><span>Catálogo de precios</span></a><a class="nav-link" data-page-link="admin-licencias" href="#admin-licencias"><span>Licencias</span></a></nav></body></html>');
  await menu.evaluate(()=>{window.PanaderiaAuth={user:{isPlatformAdmin:true}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);window.originalCatalogLink=document.getElementById('adminPricesNav');window.catalogClicks=0;window.originalCatalogLink.addEventListener('click',()=>window.catalogClicks++);});
  await menu.addScriptTag({content:nav.slice(0,nav.indexOf('/* Owner-only experience:'))});
  await menu.locator('.nav-menu[data-admin-grouped="true"]').waitFor();
  assert.equal(await menu.locator('.nav-menu [data-page-link="admin-precios"]').count(),1);
  assert.equal(await menu.locator('.nav-menu .admin-nav-group__toggle').filter({hasText:/^Precios$/}).count(),0);
  await menu.locator('#adminPricesNav').click();
  assert(await menu.evaluate(()=>window.originalCatalogLink===document.getElementById('adminPricesNav')&&window.catalogClicks===1));
  await menu.close();
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
