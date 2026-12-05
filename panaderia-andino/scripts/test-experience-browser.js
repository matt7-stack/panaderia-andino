#!/usr/bin/env node
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
const styles=Array.from(html.slice(0,html.indexOf('</head>')).matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
const welcome=html.match(/<dialog id="msExperienceWelcome"[\s\S]*?<\/dialog>/)?.[0];
const settings=html.match(/<label class="ms-experience-setting"[\s\S]*?<\/label>/)?.[0];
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
  assert.deepEqual(errors,[]);console.log('PASS experience browser: roles, three levels, welcome, responsive dialog, hidden permissions and repeat navigation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
