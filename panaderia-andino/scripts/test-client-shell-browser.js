'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
const styles=html.slice(0,html.indexOf('</head>')).match(/<style\b[^>]*>[\s\S]*?<\/style>/gi).join('\n');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 let checks=0;
 try{
  const page=await browser.newPage({viewport:{width:320,height:740},hasTouch:true});
  await page.route('**/*',r=>r.abort());const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body data-ms-client-session="true" data-c8-owner data-ms-experience="intermediate"><div class="app-shell"></div><div class="sidebar-backdrop" id="sidebarBackdrop"></div></body></html>');
  await page.evaluate(html=>{
   const src=new DOMParser().parseFromString(html,'text/html'),app=document.querySelector('.app-shell');
   app.append(src.querySelector('#sidebar').cloneNode(true),src.querySelector('.main-content').cloneNode(true));
   for(const el of document.querySelectorAll('script'))el.remove();
   // ERP mounts its operational pages dynamically in the real app. The isolated fixture needs their route targets.
   for(const id of ['pedidos','cocina','repartos'])if(!document.getElementById('page-'+id)){const section=document.createElement('section');section.id='page-'+id;section.className='page-view';section.dataset.page=id;section.textContent='Pantalla de prueba: '+id;document.querySelector('.page-content').append(section);}
   const nav=document.querySelector('#sidebar .nav-menu');
   const authorized=['dashboard','notificaciones','pedidos','cocina','carta','productos','modulos','configuracion','info','movimientos','notas','contacto-soporte'];
   for(const link of nav.querySelectorAll('[data-page-link]')){link.hidden=!authorized.includes(link.dataset.pageLink);link.setAttribute('aria-hidden',String(link.hidden));}
   const grid=document.querySelector('#licensedModulesGrid');
   for(const [key,label] of [['cash','Caja'],['sales','Ventas'],['inventory','Inventario'],['sector','Encargos']]){
    const card=document.createElement('button');card.className='licensed-module-card';card.dataset.moduleKey=key;card.textContent=label;grid.append(card);
    const link=document.createElement('button');link.className='nav-link ms-eight-module';link.dataset.clientModule=key;link.innerHTML='<i class="bi bi-grid"></i><span>'+label+'</span>';nav.append(link);
   }
   window.PanaderiaAuth={user:{id:'qa',businessId:'business-qa',name:'Lorena Test',businessName:'Comercio QA',role:'admin',license:{valid:true},businessConfig:{industry:'restaurantes'}}};
   document.querySelector('#readinessBusinessIdentity').hidden=false;document.querySelector('#readinessBusinessTitle').textContent='Negocio de prueba';
   document.querySelector('#notificationNavCount').textContent='2';
   document.querySelector('#msClientDaily').hidden=false;
   document.querySelector('#msClientDailyActions').innerHTML='<button class="ms-daily-action">Registrar pedido</button><button class="ms-daily-action">Consultar stock</button>';
   const filler=document.createElement('div');filler.style.height='1250px';filler.style.flexShrink='0';filler.innerHTML='<label>Campo QA<input id="qaInput"></label>';document.querySelector('#page-dashboard').append(filler);
   window.fixtureNavigations=[];window.fixtureGuard=true;window.MattsystemClientNavigationGuard=()=>window.fixtureGuard;window.MattsystemClientBranchLabel=()=> 'Sucursal QA';
   nav.addEventListener('click',e=>{const link=e.target.closest('[data-page-link],[data-client-module]');if(!link)return;e.preventDefault();const key=link.dataset.pageLink||link.dataset.clientModule;window.fixtureNavigations.push(key);for(const n of nav.querySelectorAll('.active,[aria-current=page]')){n.classList.remove('active');n.removeAttribute('aria-current');}link.classList.add('active');link.setAttribute('aria-current','page');for(const view of document.querySelectorAll('.page-view'))view.classList.toggle('active',view.id==='page-'+(link.dataset.pageLink||'modulos'));for(const card of grid.querySelectorAll('.licensed-module-card'))card.classList.toggle('is-current',card.dataset.moduleKey===key);window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:key}}));});
   for(const view of document.querySelectorAll('.page-view'))view.classList.toggle('active',view.id==='page-dashboard');
   document.querySelector('#accountMenuPanel').hidden=true;
  },html);
  await page.addScriptTag({content:shell});
  await page.waitForSelector('#msV1Dock',{state:'visible'});
  const keys=()=>page.locator('#msV1Dock button').evaluateAll(n=>n.map(x=>x.dataset.msV1Key));
  assert.deepEqual(await keys(),['dashboard','pedidos','cash','cocina','carta']);checks++;
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:740});await page.waitForTimeout(100);
   const positions=()=>page.evaluate(()=>{const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}};return {h:rect('.topbar'),d:rect('#msV1Dock'),c:rect('.page-content'),overflow:document.documentElement.scrollWidth-innerWidth};});
   const before=await positions();
   assert(before.h.top>=-1&&before.h.bottom<=before.c.top+1&&before.c.bottom<=before.d.top+1&&before.d.bottom<=741,JSON.stringify({width,before}));
   assert(before.overflow<=1);await page.locator('.page-content').evaluate(el=>el.scrollTop=el.scrollHeight);
   const after=await positions();assert.equal(after.h.top,before.h.top);assert.equal(after.d.bottom,before.d.bottom);assert.equal(await page.evaluate(()=>window.scrollY),0);checks+=4;
   await page.locator('#menuToggle').click();await page.waitForSelector('#msV1DrawerNav',{state:'visible'});assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'true');
   assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="admin-inicio"]').count(),0);
   await page.locator('#msV1DrawerHeader button').click();assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');checks+=3;
  }
  await page.setViewportSize({width:320,height:740});await page.waitForTimeout(100);
  const swipe=async(x,y,dx,dy,target='.page-content')=>page.evaluate(({x,y,dx,dy,target})=>{const e=document.querySelector(target);const touch=(x,y)=>new Touch({identifier:1,target:e,clientX:x,clientY:y});e.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[touch(x,y)]}));e.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,touches:[touch(x+dx,y+dy)]}));e.dispatchEvent(new TouchEvent('touchend',{bubbles:true,changedTouches:[touch(x+dx,y+dy)]}));},{x,y,dx,dy,target});
  await swipe(30,180,105,4);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),true);
  await swipe(170,180,-110,4,'#msV1DrawerNav');assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(30,180,10,120);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(4,180,110,1);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(30,180,110,1,'#qaInput');assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);checks+=5;
  await page.locator('#msV1Dock [data-ms-v1-key="pedidos"]').click();await page.waitForSelector('#page-pedidos',{state:'visible'});
  await page.evaluate(()=>window.fixtureGuard=false);await page.locator('#msV1Home').click();assert.equal(await page.locator('#page-pedidos').evaluate(e=>e.classList.contains('active')),true);
  await page.evaluate(()=>window.fixtureGuard=true);await page.locator('#msV1Home').click();await page.waitForSelector('#page-dashboard',{state:'visible'});assert.equal(await page.evaluate(()=>window.PanaderiaAuth.user.businessId),'business-qa');checks+=3;
  await page.evaluate(()=>{window.PanaderiaAuth.user.businessConfig.industry='comercio';window.dispatchEvent(new Event('panaderia:authenticated'));});
  await page.waitForFunction(()=>document.querySelector('#msV1Dock button:nth-child(2)').dataset.msV1Key==='sales');assert.deepEqual((await keys()).slice(0,4),['dashboard','sales','cash','inventory']);checks++;
  await page.evaluate(()=>document.body.dataset.msExperience='simple');await page.waitForTimeout(50);assert.equal(await page.locator('#msClientDailyActions .ms-daily-action').nth(1).isVisible(),false);
  await page.evaluate(()=>document.body.dataset.msExperience='complete');assert.equal(await page.locator('#msClientDailyActions .ms-daily-action').nth(1).isVisible(),true);checks+=2;
  await page.evaluate(()=>{window.PanaderiaAuth.user.role='employee';document.body.dataset.msOwnerWorkMode='kitchen';for(const el of document.querySelectorAll('#sidebar .nav-menu .nav-link')){el.hidden=el.dataset.pageLink!=='cocina';}});
  await page.waitForFunction(()=>document.querySelector('#msV1Dock').childElementCount===1);assert.deepEqual(await keys(),['cocina']);assert.equal(await page.locator('#msV1Bell').isVisible(),false);checks+=2;
  await page.evaluate(()=>{window.PanaderiaAuth.user.isPlatformAdmin=true;document.body.classList.add('platform-admin');window.dispatchEvent(new Event('panaderia:authenticated'));});
  await page.waitForFunction(()=>!document.body.hasAttribute('data-ms-v1-shell'));assert.equal(await page.locator('#msV1Dock').isVisible(),false);assert.equal(await page.locator('#msV1Home').isVisible(),false);checks+=2;
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,checks,fixture:'actual app markup and CSS; synthetic session and navigation' }));
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
