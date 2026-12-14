#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
const styles=Array.from(html.slice(0,html.indexOf('</head>')).matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
const welcome=html.match(/<dialog id="msExperienceWelcome"[\s\S]*?<\/dialog>/)?.[0];
const settings=html.match(/<label\b[^>]*\bid="msExperienceSetting"[^>]*>[\s\S]*?<\/label>/)?.[0];
const start=html.indexOf('  const msExperienceLevels='),end=html.indexOf('  function msRenderClientDaily(){',start);
assert(welcome&&settings&&start>=0&&end>start);
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:320,height:650}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto('about:blank');
  await page.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body>'+settings+'<p id="msExperienceLevelHint" hidden></p>'+welcome+'<section><div id="movementCategoryFilter">Filtros</div><button id="exportMovements">Exportar</button></section><section id="msSmartSummary" hidden>Resumen</section></body></html>');
  await page.addScriptTag({content:`const $=s=>document.querySelector(s);let cloudReady=true;const setText=(s,v)=>{const n=$(s);if(n)n.textContent=v;};window.PanaderiaAuthReady=new Promise(()=>{});window.remoteLevel=null;window.PanaderiaAuth={user:{role:'admin',id:'owner',businessId:'test'},api:async(_url,options)=>{if(options?.method==='PUT')window.remoteLevel=JSON.parse(options.body).level;return {level:window.remoteLevel};}};`+html.slice(start,end)+'\nwindow.testSync=msExperienceSync;window.testApply=msExperienceApply;'});
  await page.evaluate(()=>window.testSync(true));
  assert(await page.locator('#msExperienceWelcome').evaluate(n=>n.open));
  for(const width of [320,375,430,768,1280]){
   await page.setViewportSize({width,height:650});
   const size=await page.locator('#msExperienceWelcome').boundingBox();assert(size&&size.x>=-1&&size.x+size.width<=width+1,'Welcome overflows '+width);
  }
  await page.locator('#msExperienceWelcomeChoice').selectOption('simple');
  await page.locator('#msExperienceWelcomeForm button').click();
  await page.waitForFunction(()=>document.body.dataset.msExperience==='simple'&&!document.querySelector('#msExperienceWelcome').open);
  assert.equal(await page.locator('#movementCategoryFilter').isVisible(),false);
  await page.locator('summary').filter({hasText:'Filtros adicionales'}).click();assert(await page.locator('#movementCategoryFilter').isVisible());
  await page.evaluate(()=>window.testApply());assert(await page.locator('#movementCategoryFilter').isVisible(),'Do not collapse tools on each redraw');
  await page.locator('#msExperienceLevel').selectOption('intermediate');await page.waitForFunction(()=>document.body.dataset.msExperience==='intermediate'&&!document.querySelector('#msExperienceLevel').disabled);assert(await page.locator('#movementCategoryFilter').isVisible());assert(!(await page.locator('#exportMovements').isVisible()));
  await page.locator('#msExperienceLevel').selectOption('complete');await page.waitForFunction(()=>document.body.dataset.msExperience==='complete'&&!document.querySelector('#msExperienceLevel').disabled);assert(await page.locator('#exportMovements').isVisible());assert(!(await page.locator('#msSmartSummary').isVisible()));
  await page.evaluate(async()=>{window.PanaderiaAuth.user={role:'employee',id:'employee',businessId:'test'};await window.testSync(true);});
  assert(!(await page.locator('#msExperienceLevel').isVisible()));assert(!(await page.locator('#msExperienceWelcome').evaluate(n=>n.open)));
  await page.evaluate(async()=>{window.PanaderiaAuth.user={role:'admin',id:'platform',isPlatformAdmin:true};await window.testSync(true);});
  assert(!(await page.locator('#msExperienceLevel').isVisible()));assert(!(await page.locator('#msExperienceWelcome').evaluate(n=>n.open)));

  // Exercise the new mode-specific styles against actual dashboard/workspace markup.
  // Synthetic tenants and cards: no live business data, credentials or network.
  const modes=await browser.newPage({viewport:{width:390,height:850}});
  const modeErrors=[];modes.on('pageerror',e=>modeErrors.push(e.message));
  await modes.route('**/*',r=>r.abort());
  await modes.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body data-ms-client-session="true"><main class="page-content"></main></body></html>');
  await modes.evaluate(({html,settings,welcome})=>{
    const source=new DOMParser().parseFromString(html,'text/html');
    for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
    const main=document.querySelector('main');
    main.append(source.getElementById('page-dashboard'),source.getElementById('page-modulos'));
    document.body.insertAdjacentHTML('beforeend',settings+'<p id="msExperienceLevelHint" hidden></p>'+welcome);
    document.getElementById('msClientDaily').hidden=false;
    document.getElementById('msSmartSummary').hidden=true;
    const grid=document.getElementById('licensedModulesGrid');
    const group=document.createElement('section');group.className='module-category';group.dataset.opsTone='teal';
    group.innerHTML='<div class="module-category-grid"><button type="button" class="licensed-module-card" data-module-key="products"><span class="licensed-module-card-icon">P</span><span class="licensed-module-card-copy"><strong>Disponibilidad</strong><small>Consultar productos</small><span class="licensed-module-card-status">Incluido</span></span></button><button type="button" class="licensed-module-card" hidden data-module-key="sales">Sin permiso</button></div>';
    grid.append(group);
  },{html,settings,welcome});
  await modes.addScriptTag({content:`const $=s=>document.querySelector(s);let cloudReady=true;const setText=(s,v)=>{const n=$(s);if(n)n.textContent=v;};window.PanaderiaAuthReady=new Promise(()=>{});window.remoteLevel='complete';window.PanaderiaAuth={user:{role:'admin',id:'mode-owner',businessId:'mode-test'},api:async(_url,options)=>{if(options?.method==='PUT')window.remoteLevel=JSON.parse(options.body).level;return {level:window.remoteLevel};}};`+html.slice(start,end)+'\nwindow.testSync=msExperienceSync;window.testApply=msExperienceApply;'});
  for(const plan of ['basic','professional','enterprise']){
    await modes.evaluate(async plan=>{document.body.dataset.msClientPlan=plan;window.PanaderiaAuth.user.license={valid:true,plan,modules:['dashboard','products']};await window.testSync(true);},plan);
    for(const theme of ['light','dark']){
      await modes.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
      for(const width of [320,390,768,1440]){
        await modes.setViewportSize({width,height:850});
        const heights=[];
        for(const level of ['simple','intermediate','complete']){
          await modes.locator('#msExperienceLevel').selectOption(level);
          await modes.waitForFunction(level=>document.body.dataset.msExperience===level&&!document.querySelector('#msExperienceLevel').disabled,level);
          await modes.evaluate(()=>{for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-dashboard');});
          const d=await modes.evaluate(()=>{
            const visible=n=>!!n&&n.getBoundingClientRect().width>0&&n.getBoundingClientRect().height>0&&getComputedStyle(n).display!=='none';
            return {label:document.getElementById('msDashboardExperienceLabel').textContent,month:visible(document.getElementById('incomeTotal')),recent:visible(document.querySelector('#page-dashboard .recent-panel')),chart:visible(document.querySelector('#page-dashboard .chart-panel')),protected:visible(document.getElementById('msSmartSummary'))};
          });
          assert.match(d.label,new RegExp({simple:'Simple',intermediate:'Intermedio',complete:'Completo'}[level]));
          assert.equal(d.month,level!=='simple','Monthly indicators '+plan+' '+level+' '+width);
          assert.equal(d.recent,level!=='simple','Recent activity '+plan+' '+level+' '+width);
          assert.equal(d.chart,level==='complete','Chart '+plan+' '+level+' '+width);
          assert.equal(d.protected,false,'Hidden feature exposed');
          await modes.evaluate(()=>{for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-modulos');});
          const m=await modes.evaluate(()=>{
            const c=document.querySelector('[data-module-key="products"]'),s=c.querySelector('small'),denied=document.querySelector('[data-module-key="sales"]');
            return {label:document.getElementById('msOpsExperienceLabel').textContent,height:c.getBoundingClientRect().height,description:getComputedStyle(s).display,denied:getComputedStyle(denied).display,available:c.getBoundingClientRect().width};
          });
          assert.match(m.label,new RegExp({simple:'Simple',intermediate:'Intermedio',complete:'Completo'}[level]));
          assert(m.available>0,'Authorized module lost');
          assert.equal(m.description==='none',level==='simple','Module description '+plan+' '+level+' '+width);
          assert.equal(m.denied,'none','Unauthorized module exposed');
          heights.push(m.height);
        }
        assert(heights[0]<heights[1]&&heights[1]<heights[2],'Distinct tool-card heights '+JSON.stringify({plan,theme,width,heights}));
      }
    }
  }
  assert.deepEqual(modeErrors,[]);
  await modes.close();
  console.log('PASS distinct client modes: three levels x three plans x four viewports x two themes; actual dashboard disclosures and module-card styles, no hidden feature exposure');

  assert.deepEqual(errors,[]);console.log('PASS experience browser: roles, three levels, welcome, responsive dialog, hidden permissions and repeat navigation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
