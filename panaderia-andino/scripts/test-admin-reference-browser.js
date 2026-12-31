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
const contractScript=fs.readFileSync(path.join(root,'admin-contracts.js'),'utf8');
const start=nav.indexOf('/* MATTSYSTEM: nine approved owner reference workspaces');
assert(start>=0);
const script=nav.slice(start);
const ids=['admin-matt-ai','reportes-globales','admin-equipo','admin-commercial','admin-cotizador','admin-support','admin-version-published','admin-contracts','admin-precios'];
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{

  // Use the shipped license markup, preview logic and layout overrides, with
  // synthetic prices and businesses; never contact a real account or API.
  const licensePage=await browser.newPage({viewport:{width:1440,height:900}});
  const licenseErrors=[];licensePage.on('pageerror',e=>licenseErrors.push(e.message));
  await licensePage.route('**/*',r=>r.abort());
  await licensePage.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin"><main class="page-content"></main></body></html>');
  await licensePage.evaluate(html=>{
   const source=new DOMParser().parseFromString(html,'text/html');
   for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const css=document.createElement('style');
   css.textContent='body{margin:0}.page-content{width:100%;margin:0;padding:12px;box-sizing:border-box}.page-view.active{display:block!important}.form-control,.form-select{max-width:100%;box-sizing:border-box}.table-responsive{overflow-x:auto;max-width:100%}';
   document.head.append(css);
   const section=source.getElementById('page-admin-licencias');section.classList.add('active');
   document.querySelector('main').append(section);
   const select=document.getElementById('licenseBusiness');
   for(const [id,pending] of [['qa-a',['branches']],['qa-b',['receivables']]]){
    const option=new Option(id,id);option.dataset.pendingAddons=JSON.stringify(pending);select.add(option);
   }
   select.value='qa-a';
   window.PanaderiaAuth={user:{id:'qa-owner',isPlatformAdmin:true}};
   window.qaPlans=[
    {plan_key:'basic',monthly_amount:120000,setup_amount:100000,configuration_amount:250000,user_limit:5,device_limit:2,modules:['dashboard']},
    {plan_key:'professional',monthly_amount:200000,setup_amount:200000,configuration_amount:400000,user_limit:15,device_limit:8,modules:['dashboard','branches']},
    {plan_key:'enterprise',monthly_amount:320000,setup_amount:300000,configuration_amount:600000,user_limit:null,device_limit:null,modules:['dashboard','branches','receivables']}
   ];
   window.qaModules=[
    {module_key:'dashboard',title:'Inicio',implemented:true,commercial_mode:'core'},
    {module_key:'branches',title:'Sucursales',implemented:true,commercial_mode:'addon',setup_price:20000,monthly_price:30000},
    {module_key:'receivables',title:'Cuentas por cobrar',implemented:true,commercial_mode:'addon',setup_price:10000,monthly_price:15000}
   ];
  },html);
  const layoutMarker='/* License configuration: keep the optional service';
  assert(nav.includes(layoutMarker));
  await licensePage.addScriptTag({content:nav.slice(nav.indexOf(layoutMarker))});
  const previewStart=html.indexOf(' function previewLicenseMenu(){');
  const previewEnd=html.indexOf(" $('#licensePlanSettingsForm')?.addEventListener",previewStart);
  assert(previewStart>=0&&previewEnd>previewStart);
  await licensePage.addScriptTag({content:"const $=s=>document.querySelector(s);const esc=s=>String(s);let licensePlanSettings=window.qaPlans,licensePlanModuleCatalog=window.qaModules,licenseDraft=null,licenseContextReady=true;let createCatalogState={businessId:'',enabled:null,revision:0};function syncLicensePlanCards(){};"+html.slice(previewStart,previewEnd)+"\nupdateLicensePlanPreview();"});
  const branches=licensePage.locator('[data-license-addon="branches"]'),receivables=licensePage.locator('[data-license-addon="receivables"]');
  const config=licensePage.locator('#licenseIncludeConfiguration'),tier=licensePage.locator('#licenseConfigurationTier');
  const users=licensePage.locator('#licenseUserLimit'),devices=licensePage.locator('#licenseDeviceLimit');
  const amount=async label=>Number((await licensePage.locator('#licensePriceSummary > div').filter({hasText:label}).locator('strong').last().textContent()).replace(/[^0-9]/g,''));
  await licensePage.locator('.ms-lic-addons summary').click();
  await licensePage.locator('.ms-lic-advanced summary').click();
  assert.equal(await branches.isChecked(),true,'Pending add-on must be suggested once');
  assert.equal(await users.inputValue(),'5');assert.equal(await devices.inputValue(),'2');
  await users.fill('7');await devices.fill('4');
  await branches.uncheck();
  assert.equal(await branches.isChecked(),false,'Explicit deselection must survive rerender');
  await config.check();await tier.selectOption('professional');
  assert.equal(await users.inputValue(),'7');assert.equal(await devices.inputValue(),'4');
  assert.equal(await branches.isChecked(),false);
  assert.equal(await amount('Pago inicial total'),500000);
  await branches.check();
  assert.equal(await amount('Pago inicial total'),520000);
  assert.equal(await amount('Tarifa mensual de referencia'),150000);
  assert.equal(await amount('Cobros mensuales adicionales'),0);
  assert.equal(await amount('Importe anual contratado'),1800000);
  assert.equal(await amount('Total del primer año'),2320000);
  await config.uncheck();
  assert.equal(await tier.isDisabled(),true);assert.equal(await tier.isVisible(),false);
  assert.equal(await amount('Pago inicial total'),120000);
  await config.check();assert.equal(await tier.isEnabled(),true);
  assert.equal(await tier.inputValue(),'professional');assert.equal(await amount('Pago inicial total'),520000);
  for(const width of [320,390,768,1024,1440]){
   await licensePage.setViewportSize({width,height:900});
   const bounds=await licensePage.evaluate(()=>{
    const input=document.getElementById('licenseIncludeConfiguration'),label=input.closest('label'),hint=document.getElementById('licenseConfigurationPrice'),wrap=document.getElementById('licenseConfigurationTierWrap');
    const box=n=>{const r=n.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width,height:r.height};};
    return {check:box(input),label:box(label),hint:box(hint),tier:box(wrap),labelOverflow:label.scrollWidth-label.clientWidth};
   });
   assert(bounds.label.height>=44&&bounds.label.width>0&&bounds.label.right<=width+2,'Configuration control outside viewport '+width+' '+JSON.stringify(bounds));
   assert(bounds.check.width>=18&&bounds.check.x>=bounds.label.x&&bounds.check.right<=bounds.label.right,'Checkbox misaligned '+width);
   assert(bounds.hint.y>=bounds.label.bottom-1&&bounds.hint.right<=width+2,'Configuration price overlaps checkbox '+width);
   assert(bounds.tier.width>0&&bounds.tier.right<=width+2,'Configuration tier outside viewport '+width);
   assert(bounds.labelOverflow<=2,'Configuration label clipped '+width);
  }
  await licensePage.locator('#licensePlan').selectOption('professional');
  assert.equal(await branches.count(),0,'Plan-included add-on must not be charged twice');
  assert.equal(await amount('Tarifa mensual de referencia'),200000);
  assert.equal(await users.inputValue(),'15');assert.equal(await devices.inputValue(),'8');
  await licensePage.locator('#licensePlan').selectOption('basic');
  assert.equal(await branches.isChecked(),true,'Explicit add-on choice should survive plan changes');
  await licensePage.locator('#licenseBusiness').selectOption('qa-b');
  assert.equal(await branches.isChecked(),false,'No add-on selection may leak between businesses');
  assert.equal(await receivables.isChecked(),true,'New business suggestions must load');
  assert.equal(await users.inputValue(),'5');assert.equal(await devices.inputValue(),'2');
  await licensePage.locator('#licensePlan').selectOption('enterprise');
  assert.equal(await users.inputValue(),'');assert.equal(await devices.inputValue(),'');
  assert.equal(await amount('Tarifa mensual de referencia'),320000);
  assert.deepEqual(licenseErrors,[]);await licensePage.close();
  console.log('PASS license registration: independent setup fee, yearly totals, custom quotas, explicit add-on choices, business isolation and five viewport sizes');

  // The real menu grouping and the unique business heading must survive navigation.
  const menu=await browser.newPage({viewport:{width:390,height:900}});
  await menu.route('**/*',r=>r.abort());
  await menu.setContent('<!doctype html><html><head></head><body class="platform-admin"><nav class="nav-menu"></nav><main class="page-content"></main></body></html>');
  await menu.evaluate(html=>{
   const source=new DOMParser().parseFromString(html,'text/html');
   for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   for(const key of ['admin-precios','admin-equipo','admin-equipo-integrantes','admin-equipo-autorizaciones','admin-equipo-historial','admin-equipo-permisos','admin-panaderias','admin-control','admin-tecnico']){
    const link=source.querySelector('.nav-menu [data-page-link="'+key+'"]');if(!link)throw Error('Missing nav '+key);link.hidden=false;document.querySelector('.nav-menu').append(link);
   }
   const section=source.getElementById('page-admin-panaderias');section.classList.add('active');document.querySelector('main').append(section);
   window.PanaderiaAuth={user:{id:'qa-admin',isPlatformAdmin:true}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);
  },html);
  await menu.addScriptTag({content:nav.slice(0,nav.indexOf('/* Owner-only experience:'))});
  await menu.addScriptTag({content:script});
  assert.equal(await menu.locator('.nav-menu [data-page-link="admin-precios"]:visible').count(),1);
  assert.equal(await menu.locator('.nav-menu .admin-nav-group__toggle').filter({hasText:/^Precios$/}).count(),0);
  assert.equal(await menu.locator('.nav-menu [data-page-link^="admin-equipo-"]:visible').count(),0);
  assert.equal(await menu.locator('.nav-menu [data-page-link="admin-equipo"]:visible').count(),1);
  for(const width of [320,390,768,1440]){
   await menu.setViewportSize({width,height:900});
   assert.equal(await menu.locator('#page-admin-panaderias > .page-heading:visible').count(),1,'Negocios must retain its unique header');
   assert.match(await menu.locator('#page-admin-panaderias > .page-heading h1').textContent(),/Negocios/);
   assert.match(await menu.locator('#page-admin-panaderias > .page-heading').evaluate(n=>getComputedStyle(n).backgroundImage),/linear-gradient/);
  }
  assert.equal(await menu.locator('.nav-menu [data-page-link="admin-tecnico"]:visible').count(),1);
  assert(await menu.evaluate(()=>{const a=document.querySelector('[data-page-link="admin-control"]'),b=document.querySelector('[data-page-link="admin-tecnico"]');return a.closest('.admin-nav-group').nextElementSibling===b.closest('.admin-nav-group');}),'Centro técnico must immediately follow Centro de control');
  await menu.close();
  console.log('PASS owner navigation and unique Negocios heading');

  // New shared V1 administrator shell: actual sidebar and header, synthetic session.
  const shell=await browser.newPage({viewport:{width:390,height:740},hasTouch:true});
  const shellErrors=[];shell.on('pageerror',e=>shellErrors.push(e.message));
  await shell.route('**/*',r=>r.abort());
  await shell.setContent('<!doctype html><html data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin"><div class="app-shell"></div><div id="sidebarBackdrop" class="sidebar-backdrop"></div></body></html>');
  await shell.evaluate(html=>{
   const source=new DOMParser().parseFromString(html,'text/html');
   for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const sidebar=source.querySelector('#sidebar'),main=document.createElement('main');main.className='main-content';main.append(source.querySelector('.topbar.account-topbar'));
   const content=document.createElement('div');content.className='page-content';const home=source.querySelector('#page-admin-inicio');home.classList.add('active');const spacer=document.createElement('div');spacer.style.height='1200px';home.append(spacer);content.append(home);main.append(content);document.querySelector('.app-shell').append(sidebar,main);
   const storage=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)}});
   const allowed=['admin-inicio','admin-panaderias','admin-licencias','admin-usuarios','admin-tecnico','admin-control','admin-centro','administracion','admin-precios','admin-cotizador','admin-commercial','admin-contracts','reportes-globales','admin-matt-ai','admin-equipo','admin-notificaciones','admin-support','admin-version-published'];
   for(const link of sidebar.querySelectorAll('.nav-menu [data-page-link]')){link.hidden=!allowed.includes(link.dataset.pageLink);link.classList.toggle('active',link.dataset.pageLink==='admin-inicio');link.setAttribute('aria-hidden',String(link.hidden));link.removeAttribute('aria-current');}
   document.querySelector('#msOwnerToolbar').hidden=false;document.querySelector('#accountMenuPanel').hidden=true;
   window.qaAgendaCalls=[];
   window.PanaderiaAuth={user:{id:'qa-admin',isPlatformAdmin:true},api:async(url,options={})=>{
    const command=options.body?JSON.parse(options.body).command:'';
    window.qaAgendaCalls.push([url,command]);
    if(window.qaAgendaFail==='all'||window.qaAgendaFail==='billing'&&command==='billing')throw Error('Synthetic agenda read failure');
    if(url==='/api/admin/licenses')return {licenses:[{status:'active',business_name:'Comercio QA licencia',expires_at:'2027-01-07',plan:'basic'}]};
    if(url==='/api/admin/sales-pipeline')return {items:[{stage:'new',business_name:'Prospecto QA',next_follow_up_at:'2027-01-08'}]};
    if(command==='billing')return {items:[{state:'upcoming',business:'Cobro QA',due_date:'2027-01-09',expected:120000,allocated:0}]};
    if(command==='team')return {tasks:[{id:'qa-task',revision:1,status:'open',title:'Recordatorio QA',priority:'normal',due_date:'2027-01-10'}]};
    throw Error('Unexpected agenda API '+url+' '+command);
   }};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);
   window.qaRoute='admin-inicio';sidebar.querySelector('.nav-menu').addEventListener('click',e=>{const a=e.target.closest('[data-page-link]');if(!a)return;e.preventDefault();window.qaRoute=a.dataset.pageLink;for(const l of sidebar.querySelectorAll('.nav-menu [data-page-link]'))l.classList.toggle('active',l===a);sidebar.classList.remove('open');document.querySelector('#sidebarBackdrop').classList.remove('show');document.querySelector('#menuToggle').setAttribute('aria-expanded','false');window.dispatchEvent(new Event('panaderia:pagenavigate'));});
   document.querySelector('#menuToggle').addEventListener('click',()=>{const open=sidebar.classList.toggle('open');document.querySelector('#sidebarBackdrop').classList.toggle('show',open);document.querySelector('#menuToggle').setAttribute('aria-expanded',String(open));});
  },html);
  const shellMarker='/* MATTSYSTEM V1 — administrator shell.';
  // Reproduce the conflicting legacy logo pseudo-element in the shipped admin CSS.
  await shell.addStyleTag({content:'html body.platform-admin .sidebar .brand::after{content:"MATTSYSTEM";font-size:18px;font-weight:850}'});
  await shell.addScriptTag({content:nav.slice(0,nav.indexOf('/* Owner-only experience:'))});
  await shell.waitForFunction(()=>document.querySelector('.nav-menu').dataset.adminGrouped==='true');
  const prefStart=nav.indexOf('/* Owner-only experience:'),prefEnd=nav.indexOf('/* Administrative inbox:');
  assert(prefStart>=0&&prefEnd>prefStart);await shell.addScriptTag({content:nav.slice(prefStart,prefEnd)});
  const quickStart=nav.indexOf('/* Propuesta 8. Reuse the authenticated shell'),quickEnd=nav.indexOf('// Client dashboard and navigation.',quickStart);
  assert(quickStart>=0&&quickEnd>quickStart);await shell.addScriptTag({content:nav.slice(quickStart,quickEnd)});
  const agendaStart=nav.indexOf('/* Mobile shortcuts use the same session');
  const agendaEnd=nav.indexOf('/* One mobile list backed by the two original license tables. */');
  assert(agendaStart>=0&&agendaEnd>agendaStart);
  await shell.addScriptTag({content:nav.slice(agendaStart,agendaEnd)});
  assert(nav.includes(shellMarker));await shell.addScriptTag({content:nav.slice(nav.indexOf(shellMarker))});
  await shell.waitForFunction(()=>document.body.dataset.msAdminV1==='true');
  assert.deepEqual(await shell.locator('#msAdminV1Dock button').evaluateAll(xs=>xs.map(x=>x.dataset.msAdminV1Key)),['admin-inicio','admin-panaderias','admin-licencias','admin-usuarios','admin-agenda']);
  assert.match(await shell.locator('.topbar').evaluate(e=>getComputedStyle(e).backgroundImage),/linear-gradient/);
  assert.deepEqual(await shell.locator('.admin-nav-section-heading:visible').allTextContents(),['Gestión de plataforma','Comercial','Análisis y control','Soporte y comunicación']);
  assert.equal(await shell.locator('.admin-nav-group__toggle:visible').count(),0);
  for(const key of ['administracion','admin-centro','admin-licencias','admin-cotizador','admin-commercial','admin-contracts','admin-notificaciones','admin-support','admin-tecnico'])assert.equal(await shell.locator('.nav-menu [data-page-link="'+key+'"]').isVisible(),true,'Missing direct link '+key);
  assert.equal(await shell.locator('.nav-menu [data-page-link="dashboard"]').isVisible(),false);
  assert.equal(await shell.locator('.nav-menu [data-page-link^="admin-equipo-"]:visible').count(),0);
  for(const width of [320,390,520,768,900,1024,1200,1440]){
   await shell.setViewportSize({width,height:740});
   // Exercise the actual header on a long page rather than only its colors.
   await shell.evaluate(()=>window.scrollTo(0,0));
   await shell.waitForFunction(()=>window.scrollY===0);
   const headerAtTop=await shell.locator('.topbar.account-topbar').boundingBox();
   const contentAtTop=await shell.locator('.page-content').boundingBox();
   const workspaceAtTop=await shell.locator('.main-content').boundingBox();
   assert(headerAtTop&&workspaceAtTop&&Math.abs(headerAtTop.x-workspaceAtTop.x)<=1&&Math.abs(headerAtTop.width-workspaceAtTop.width)<=1,'Header must align with the workspace at '+width);
   const brand=await shell.locator('#msAdminV1Home').evaluate(e=>{const box=e.getBoundingClientRect(),text=e.querySelector('span').getBoundingClientRect(),logo=e.querySelector('img').getBoundingClientRect(),actions=[...document.querySelectorAll('#msOwnerSearch,#msOwnerBell,#accountMenuToggle,#msOwnerSidebar')].map(x=>x.getBoundingClientRect()).filter(r=>r.width>0&&r.height>0);return {height:box.height,left:box.left,right:box.right,textWidth:text.width,textRight:text.right,logoWidth:logo.width,logoRight:logo.right,textLeft:text.left,actionsLeft:Math.min(...actions.map(r=>r.left))};});
   assert(brand.height>=43.99&&brand.textWidth>50&&brand.logoWidth>=25&&brand.logoRight<=brand.textLeft+1&&brand.left>=headerAtTop.x-1&&brand.textRight<=brand.actionsLeft+2&&brand.right<=brand.actionsLeft+2,'Header brand overlaps actions '+width+' '+JSON.stringify(brand));
   assert(headerAtTop&&contentAtTop&&contentAtTop.y>=headerAtTop.y+headerAtTop.height-1,'Header overlaps the beginning of the workspace at '+width);
   await shell.evaluate(()=>window.scrollTo(0,420));
   await shell.waitForFunction(()=>window.scrollY>200);
   const headerOnScroll=await shell.locator('.topbar.account-topbar').boundingBox();
   assert(headerOnScroll&&Math.abs(headerOnScroll.y-headerAtTop.y)<=1&&Math.abs(headerOnScroll.x-headerAtTop.x)<=1&&Math.abs(headerOnScroll.width-headerAtTop.width)<=1,'Administrator header scrolls out of view at '+width+': '+JSON.stringify({headerAtTop,headerOnScroll}));
   assert(await shell.locator('#accountMenuToggle').evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return !!hit&&el.contains(hit);}), 'Account action stays reachable while scrolling at '+width);
   await shell.evaluate(()=>window.scrollTo(0,0));
   if(width<768){
    assert.equal(await shell.locator('#msAdminV1Dock').isVisible(),true);
    assert.equal(await shell.locator('#msMobileShortcuts').isVisible(),false,'Do not expose the older dock beneath V1');
    const agendaButton=shell.locator('#msAdminV1Dock [data-ms-admin-v1-key="admin-agenda"]');
    assert.equal(await agendaButton.textContent(),'Agenda');
    assert.equal(await agendaButton.getAttribute('aria-haspopup'),'dialog');
    assert.equal(await agendaButton.locator('.bi-calendar3').count(),1);
    assert((await agendaButton.boundingBox()).height>=44);
    await shell.locator('#menuToggle').click();
    await shell.waitForFunction(w=>Math.abs(document.querySelector('#sidebar').getBoundingClientRect().width-Math.min(w*.74,300))<2,width);
    assert.equal(await shell.locator('#msAdminV1Close').isVisible(),true);
    for(const theme of ['light','dark']){
     await shell.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
     const geometry=await shell.evaluate(()=>{
      const side=document.querySelector('#sidebar'),brand=side.querySelector('.brand'),label=side.querySelector('#msAdminV1SidebarLabel'),close=side.querySelector('#msAdminV1Close'),nav=side.querySelector('.nav-menu'),r=document.createRange();r.selectNodeContents(label);
      return {direction:getComputedStyle(brand).flexDirection,lines:r.getClientRects().length,pseudo:getComputedStyle(brand,'::after').content,labelRight:label.getBoundingClientRect().right,closeLeft:close.getBoundingClientRect().left,overflow:nav.scrollWidth-nav.clientWidth,labelHeight:label.getBoundingClientRect().height,ink:getComputedStyle(label).color};
     });
     assert.equal(geometry.direction,'row');assert.equal(geometry.lines,1);assert.equal(geometry.pseudo,'none');
     assert(geometry.labelRight<=geometry.closeLeft+1&&geometry.overflow<=2&&geometry.labelHeight<25,'Logo or menu overflow '+width+' '+theme+' '+JSON.stringify(geometry));
     assert.equal(geometry.ink,theme==='dark'?'rgb(245, 243, 255)':'rgb(35, 34, 62)');
    }

    await shell.locator('#msAdminV1Close').click();
    assert.equal(await shell.locator('#menuToggle').getAttribute('aria-expanded'),'false');
    const bottom=await shell.locator('#msAdminV1Dock').boundingBox();assert(bottom.y+bottom.height<=741&&bottom.x>=0&&bottom.x+bottom.width<=width+1);
   }else assert.equal(await shell.locator('#msAdminV1Dock').isVisible(),false);
  }
  await shell.setViewportSize({width:390,height:740});await shell.locator('#msAdminV1Dock [data-ms-admin-v1-key="admin-licencias"]').click();assert.equal(await shell.evaluate(()=>window.qaRoute),'admin-licencias');
  await shell.waitForFunction(()=>document.querySelector('#msAdminV1Dock [data-ms-admin-v1-key="admin-licencias"]').getAttribute('aria-current')==='page');
  const headerLogo=shell.locator('#msAdminV1Home');
  assert.equal(await headerLogo.textContent(),'MATTSYSTEM');
  assert.equal(await headerLogo.locator('img').getAttribute('src'),'/icons/icon.svg?v=4');
  await headerLogo.click();assert.equal(await shell.evaluate(()=>window.qaRoute),'admin-inicio');
  assert.deepEqual(shellErrors,[],'All shell scripts must initialize without exceptions');
  const quickLicenses=shell.locator('#msEightQuick [data-ms-owner-shortcut="adminLicensesNav"]');
  await quickLicenses.waitFor({state:'visible'});
  assert.equal(await quickLicenses.count(),1,'Default preferences must show authorized subscriptions shortcut');
  await shell.locator('#msOwnerCustomize').click();
  const prefs=shell.locator('#msOwnerCustomizeDialog');await prefs.waitFor({state:'visible'});
  assert.equal(await prefs.locator('input[data-home-panel]').count(),15);
  assert.equal(await prefs.locator('[data-home-preset=complete]').getAttribute('aria-pressed'),'true');
  await prefs.locator('[data-home-preset=compact]').click();
  assert.equal(await prefs.locator('[data-home-panel=compact]').isChecked(),true);
  assert.equal(await prefs.locator('[data-home-panel=backups]').isChecked(),false);
  await prefs.getByRole('button',{name:'Cerrar',exact:true}).click();
  assert.equal(await shell.locator('.ms-home-backup-grid').isVisible(),true,'Closing a draft must not apply it');
  await shell.locator('#msOwnerCustomize').click();await prefs.waitFor({state:'visible'});
  await prefs.locator('[data-home-order-row=metrics] summary').click();
  await prefs.locator('[data-home-panel=businesses]').uncheck();
  await prefs.locator('[data-home-panel=comparison]').uncheck();
  await prefs.locator('[data-home-order-row=shortcuts] summary').click();
  await prefs.locator('[data-home-panel="quick:adminLicensesNav"]').uncheck();
  await prefs.locator('[data-home-panel=activity]').uncheck();
  await prefs.locator('[data-home-panel=compact]').check();
  await prefs.locator('[data-home-order-row=shortcuts] [data-move="-1"]').click();
  assert.equal(await prefs.locator('[data-home-preset=custom]').getAttribute('aria-pressed'),'true');
  assert.deepEqual(await prefs.locator('#msOwnerOrderList>section').evaluateAll(xs=>xs.map(n=>n.dataset.homeOrderRow)),['shortcuts','metrics','activity','backups','version']);
  await prefs.getByRole('button',{name:'Aplicar',exact:true}).click();await prefs.waitFor({state:'hidden'});
  assert.equal(await shell.locator('#msHomeBusinesses').isVisible(),false);
  assert.equal(await shell.locator('#msHomeCompareUsers').isVisible(),false);
  await quickLicenses.waitFor({state:'detached'});
  assert.equal(await quickLicenses.count(),0);
  assert.equal(await shell.locator('.ms-home-activity').isVisible(),false);
  assert.equal(await shell.locator('.ms-home-health').isVisible(),true);
  assert.equal(await shell.locator('#msOwnerOrderedSections').isVisible(),true);
  assert.equal(await shell.locator('#msOwnerOrderedSections').evaluate(el=>el.firstElementChild.id),'msEightQuick');
  assert.equal(await shell.locator('#page-admin-inicio').evaluate(e=>e.classList.contains('ms-owner-compact')),true);
  await shell.evaluate(()=>{window.PanaderiaAuth.user={id:'qa-admin-other',isPlatformAdmin:true};window.dispatchEvent(new Event('panaderia:authenticated'));});
  assert.equal(await shell.locator('#msHomeBusinesses').isVisible(),true,'Preferences must not leak to another administrator');
  assert.equal(await shell.locator('#msOwnerOrderedSections').isVisible(),false);
  await quickLicenses.waitFor({state:'visible'});
  assert.equal(await quickLicenses.count(),1);
  await shell.evaluate(()=>{window.PanaderiaAuth.user={id:'qa-admin',isPlatformAdmin:true};window.dispatchEvent(new Event('panaderia:authenticated'));});
  assert.equal(await shell.locator('#msHomeBusinesses').isVisible(),false,'Preferences recovered for original administrator');
  assert.equal(await shell.locator('#msOwnerOrderedSections').evaluate(el=>el.firstElementChild.id),'msEightQuick');
  await shell.locator('#msOwnerCustomize').click();assert.equal(await prefs.locator('[data-home-panel=compact]').isChecked(),true);
  for(const theme of ['light','dark'])for(const width of [320,390,768]){
   await shell.setViewportSize({width,height:740});
   await shell.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
   const geometry=await prefs.evaluate(el=>{const r=el.getBoundingClientRect();return {width:r.width,left:r.left,right:r.right,overflow:el.scrollWidth-el.clientWidth,buttons:[...el.querySelectorAll('[data-move],.ms-owner-pref-footer button')].map(b=>b.getBoundingClientRect().height)}});
   assert(geometry.left>=-1&&geometry.right<=width+1&&geometry.overflow<=2&&geometry.buttons.every(h=>h>=43.99),'Customize dialog viewport geometry '+JSON.stringify(geometry));
  }
  await shell.setViewportSize({width:390,height:740});
  await prefs.getByRole('button',{name:'Restablecer vista'}).click();
  assert.equal(await prefs.locator('[data-home-panel=compact]').isChecked(),false);
  await prefs.getByRole('button',{name:'Aplicar',exact:true}).click();
  assert.equal(await shell.locator('#msHomeBusinesses').isVisible(),true);
  assert.equal(await shell.locator('#msOwnerOrderedSections').isVisible(),false);
  await quickLicenses.waitFor({state:'visible'});
  assert.equal(await quickLicenses.count(),1);
  assert.equal(await shell.locator('.ms-home-health').isVisible(),true);
  await shell.locator('#msAdminV1Dock [data-ms-admin-v1-key="admin-licencias"]').click();
  await shell.waitForFunction(()=>document.querySelector('#msAdminV1Dock [data-ms-admin-v1-key="admin-licencias"]').getAttribute('aria-current')==='page');
  console.log('PASS administrator brand returns from subscriptions; per-admin presets, staged apply/cancel, sortable sections, metrics, comparisons, shortcuts, panels, density and reset');
  const agendaButton=shell.locator('#msAdminV1Dock [data-ms-admin-v1-key="admin-agenda"]');
  const agenda=shell.locator('#msSalesAgenda');
  assert.equal(await agendaButton.getAttribute('aria-current'),null,'Agenda is not the license page');
  assert.deepEqual(await shell.evaluate(()=>window.qaAgendaCalls),[],'Agenda only loads on demand');
  for(const theme of ['light','dark'])for(const width of [320,390,520]){
   await shell.setViewportSize({width,height:740});
   await shell.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
   await agendaButton.click();
   await agenda.locator('.ag-list article').first().waitFor();
   assert.equal(await agenda.isVisible(),true);
   assert.equal(await agenda.locator('.ag-week button').count(),7);
   assert.equal(await agenda.locator('.ag-list article').count(),4);
   const colors=await agenda.evaluate(el=>{
    const rgb=s=>s.match(/\d+/g).slice(0,3).map(x=>{const v=Number(x)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
    const luminance=s=>rgb(s).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const article=el.querySelector('article'),note=article.querySelector('.ag-note'),bg=getComputedStyle(article).backgroundColor;
    const ratio=node=>{const a=luminance(bg),b=luminance(getComputedStyle(node).color);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);};
    return {background:getComputedStyle(el).backgroundColor,card:bg,note:ratio(note),labels:[...el.querySelectorAll('.ag-label span:first-child')].map(ratio),targets:[...el.querySelectorAll('.ag-month button')].map(b=>Math.round(b.getBoundingClientRect().height))};
   });
   assert.equal(colors.background,theme==='dark'?'rgb(25, 29, 52)':'rgb(245, 245, 252)');
   assert.equal(colors.card,theme==='dark'?'rgb(35, 38, 65)':'rgb(255, 255, 255)');
   assert(colors.note>=4.5&&colors.labels.every(x=>x>=4.5)&&colors.targets.every(x=>x>=44),'Agenda contrast or touch target '+JSON.stringify(colors));
   assert.equal(await shell.evaluate(()=>window.qaRoute),'admin-licencias','Agenda preserves the background route');
   const box=await agenda.boundingBox();
   assert(box&&box.x>=-1&&box.x+box.width<=width+1&&box.y>=-1&&box.y+box.height<=741,'Agenda must fit the mobile viewport');
   await agenda.getByLabel('Tipo de actividad').selectOption('Recordatorios');
   assert.equal(await agenda.locator('.ag-list article').count(),1);
   assert.match(await agenda.locator('.ag-list article').textContent(),/Recordatorio QA/);
   await agenda.getByRole('button',{name:'Cerrar agenda'}).click();
   assert.equal(await agenda.isVisible(),false);
  }
  assert.equal(await shell.evaluate(()=>window.qaAgendaCalls.length),24);
  // A failed source must not turn previously confirmed activity into a false zero.
  await shell.setViewportSize({width:390,height:740});
  for(const [lang,closeLabel,filterLabel,reminderLabel] of [
   ['en','Close agenda','Activity type','Reminders'],
   ['gn','Emboty agenda','Tembiapo rehegua','Mandu’arã'],
   ['pt','Fechar agenda','Tipo de atividade','Lembretes']
  ]){
   await shell.evaluate(l=>document.documentElement.lang=l,lang);
   await agendaButton.click();
   await agenda.locator('.ag-list article').first().waitFor();
   assert.equal(await agenda.getByLabel(filterLabel).locator('option[value=Recordatorios]').textContent(),reminderLabel);
   await agenda.getByLabel(filterLabel).selectOption('Recordatorios');
   assert.match(await agenda.locator('.ag-list article').textContent(),/Recordatorio QA/);
   await agenda.getByRole('button',{name:closeLabel}).click();
  }
  await shell.evaluate(()=>document.documentElement.lang='es-PY');
  await agendaButton.click();
  await agenda.locator('.ag-list article').first().waitFor();
  await shell.evaluate(()=>window.qaAgendaFail='billing');
  await agenda.getByRole('button',{name:'Actualizar agenda'}).click();
  await agenda.getByRole('status').filter({hasText:'No se pudo actualizar: Cobros'}).waitFor();
  assert.equal(await agenda.locator('.ag-list article').count(),4);
  assert.match(await agenda.locator('article[data-kind=Cobros]').textContent(),/Cobro QA/);
  await shell.evaluate(()=>window.qaAgendaFail='all');
  await agenda.getByRole('button',{name:'Cerrar agenda'}).click();
  await agendaButton.click();
  await agenda.getByText('No se pudo consultar toda la agenda. Actualizá para reintentar.').waitFor();
  assert.equal(await agenda.locator('.ag-list article').count(),0);
  assert.equal(await agenda.getByText('Sin actividades para esta selección.').count(),0);
  await shell.evaluate(()=>window.qaAgendaFail=null);
  await agenda.locator('.ag-empty').getByRole('button',{name:'Actualizar'}).click();
  await agenda.locator('.ag-list article').first().waitFor();
  assert.equal(await agenda.locator('.ag-list article').count(),4);
  await agenda.getByRole('button',{name:'Cerrar agenda'}).click();
  const verifiedAgendaCalls=await shell.evaluate(()=>window.qaAgendaCalls.length);
  console.log('PASS administrator Agenda: dark/light contrast and touch targets, four languages, source failure, last confirmed data and retry');
  assert.equal(await shell.locator('#msAdminV1Dock [data-ms-admin-v1-key="admin-tecnico"]').count(),0);
  await shell.locator('#menuToggle').click();
  await shell.locator('.nav-menu [data-page-link="admin-tecnico"]').click();
  assert.equal(await shell.evaluate(()=>window.qaRoute),'admin-tecnico','Technical center remains accessible in the sidebar');
  await shell.evaluate(()=>document.querySelector('.nav-menu [data-page-link="admin-licencias"]').setAttribute('aria-disabled','true'));
  await shell.waitForFunction(()=>!document.querySelector('#msAdminV1Dock [data-ms-admin-v1-key="admin-agenda"]'));
  await shell.evaluate(()=>window.dispatchEvent(new Event('panaderia:open-admin-agenda')));
  assert.equal(await agenda.isVisible(),false);
  assert.equal(await shell.evaluate(()=>window.qaAgendaCalls.length),verifiedAgendaCalls);
  await shell.evaluate(()=>document.querySelector('.nav-menu [data-page-link="admin-licencias"]').removeAttribute('aria-disabled'));
  await agendaButton.waitFor({state:'visible'});
  console.log('PASS administrator Agenda: original dialog, on-demand mocked data, 6 theme/viewport combinations, permissions and technical sidebar');
  await shell.evaluate(()=>document.querySelector('.nav-menu [data-page-link="admin-usuarios"]').hidden=true);await shell.waitForFunction(()=>!document.querySelector('#msAdminV1Dock [data-ms-admin-v1-key="admin-usuarios"]'));
  await shell.evaluate(()=>document.body.classList.add('admin-support-mode'));await shell.waitForFunction(()=>!document.body.hasAttribute('data-ms-admin-v1'));assert.equal(await shell.locator('#msAdminV1Dock').isVisible(),false);assert.equal(await headerLogo.isVisible(),false);
  await shell.evaluate(()=>window.dispatchEvent(new Event('panaderia:open-admin-agenda')));
  assert.equal(await agenda.isVisible(),false);
  assert.equal(await shell.evaluate(()=>window.qaAgendaCalls.length),verifiedAgendaCalls);
  await shell.evaluate(()=>{document.body.classList.remove('admin-support-mode','platform-admin');window.PanaderiaAuth.user.isPlatformAdmin=false;window.dispatchEvent(new Event('panaderia:authenticated'));});assert.equal(await shell.locator('#msAdminV1Dock').isVisible(),false);
  assert.deepEqual(shellErrors,[]);await shell.close();console.log('PASS V1 administrator shell: flat grouped menu, one-line brand, light/dark responsive drawer, authorized dock and business support isolation');



  // Compare actual core workspaces using the shared V1 visual layer, in both themes.
  const uniform=await browser.newPage({viewport:{width:390,height:820}});
  const uniformErrors=[];uniform.on('pageerror',e=>uniformErrors.push(e.message));await uniform.route('**/*',r=>r.abort());
  await uniform.setContent('<!doctype html><html data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin" data-ms-admin-v1="true"><main class="page-content"></main></body></html>');
  const areas=['admin-inicio','administracion','admin-centro','admin-panaderias','admin-licencias','admin-usuarios','admin-notificaciones','admin-control','admin-tecnico','admin-backups','admin-maintenance','salud-sistema','admin-security-overview'];
  await uniform.evaluate(({html,areas})=>{
    const src=new DOMParser().parseFromString(html,'text/html');for(const style of src.querySelectorAll('style'))document.head.append(style.cloneNode(true));
    const style=document.createElement('style');style.textContent='body{margin:0;--av1-paper:#fff;--av1-ink:#23223e;--av1-muted:#66677e;--av1-line:#e3e4ed;--av1-purple:#5942af;--av1-soft:#efebff;--av1-bg:#f4f5fa;--av1-gold:#e9c16a}html[data-mattsystem-theme=dark] body{--av1-paper:#232641;--av1-ink:#f5f3ff;--av1-muted:#c3c2d9;--av1-line:#3b3d59;--av1-purple:#d0c3ff;--av1-soft:#383052;--av1-bg:#14162b}.page-content{box-sizing:border-box;width:100%;padding:10px;margin:0}.page-view.active{display:block!important}';document.head.append(style);
    for(const id of areas){const s=src.getElementById('page-'+id);s.querySelectorAll('script').forEach(n=>n.remove());document.querySelector('main').append(s);}
    // Representative, strictly fictitious content including a long display
    // name, large count, and status labels that previously competed for width.
    const synthetic={msHomeName:'Administración de pruebas',msHomeBusinesses:'120.000',msHomeUsers:'985',msHomeLicenses:'12',msHomeModules:'144',msHomeSync:'Actualizado a las 20:00'};
    for(const [id,text] of Object.entries(synthetic))document.getElementById(id).textContent=text;
    for(const n of document.querySelectorAll('#page-admin-inicio .ms-home-state')){n.dataset.state='ok';n.textContent='Operativo';}
    window.originalAdminControls=[...document.querySelectorAll('main :is(input,select,textarea,button)[id]')].map(n=>({n,disabled:n.disabled,hidden:n.hidden}));
  },{html,areas});
  const visualMarker='/* MATTSYSTEM V1 — uniform administrator workspaces.';
  assert(nav.includes(visualMarker));await uniform.addScriptTag({content:nav.slice(nav.indexOf(visualMarker))});
  for(const theme of ['light','dark']){
    await uniform.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
    for(const width of [320,390,768,1440]){
     await uniform.setViewportSize({width,height:820});
     for(const area of areas){
      const result=await uniform.evaluate(area=>{
       for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-'+area);
       const p=document.getElementById('page-'+area),head=p.querySelector(':scope > .page-heading,:scope > .ms-home-hero,:scope > .admin-welcome,.cc-shell > .cc-heading');
       const visible=head&&head.getClientRects().length;
       const r=visible?head.getBoundingClientRect():null;
       return {palette:getComputedStyle(p).getPropertyValue('--m8-primary').trim(),heading:visible?getComputedStyle(head).backgroundImage:null,r:r?{left:r.left,right:r.right,height:r.height}:null,controlCount:p.querySelectorAll('button,input,select,textarea').length};
      },area);
      assert.equal(result.palette,'#5942af','Shared color missing '+area);
      if(result.r){assert.match(result.heading,/linear-gradient/);assert(result.r.left>=-1&&result.r.right<=width+2&&result.r.height>0,'Header geometry '+area+' '+theme+' '+width+' '+JSON.stringify(result));}
      if(area==='admin-inicio'){
       const home=await uniform.evaluate(()=>{
        const page=document.getElementById('page-admin-inicio'),cards=[...page.querySelectorAll('.ms-home-kpi')],grid=page.querySelector('.ms-home-kpis');
        const box=n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,height:r.height};};
        return {cards:cards.map(n=>({box:box(n),overflow:n.scrollWidth-n.clientWidth,background:getComputedStyle(n).backgroundColor})),columns:getComputedStyle(grid).gridTemplateColumns.split(' ').length,actions:[...page.querySelectorAll('.ms-home-link,#msHomeRefresh,#msOwnerCustomize')].map(box),heroActions:[...page.querySelectorAll('#msHomeRefresh,#msOwnerCustomize')].map(box),color:getComputedStyle(cards[0].querySelector('strong')).color,genericIntro:getComputedStyle(page.querySelector('.ms-home-hero>div:first-child>small')).display,visibleCounts:cards.every(c=>c.querySelector('strong').getClientRects().length>0)};
       });
       assert.equal(home.cards.length,4);
       assert.equal(home.genericIntro,'none');
       assert.equal(home.visibleCounts,true);
       assert(home.cards.every(c=>c.box.left>=-1&&c.box.right<=width+2&&c.overflow<=2),'Dashboard card overflow '+theme+' '+width+' '+JSON.stringify(home));
       assert(home.cards.every(c=>c.background===(theme==='dark'?'rgb(35, 38, 65)':'rgb(255, 255, 255)')),'Dashboard cards must follow theme');
       assert.equal(home.color,theme==='dark'?'rgb(245, 243, 255)':'rgb(35, 34, 62)');
       assert(home.actions.every(a=>a.height>=43&&a.left>=-1&&a.right<=width+2),'Dashboard actions clipped or too small '+theme+' '+width+' '+JSON.stringify(home.actions));
       assert(Math.abs(home.heroActions[0].top-home.heroActions[1].top)<1&&Math.abs((home.heroActions[0].right-home.heroActions[0].left)-(home.heroActions[1].right-home.heroActions[1].left))<=2,'Hero action alignment '+theme+' '+width+' '+JSON.stringify(home.heroActions));
       if(width<768)assert.equal(home.columns,2,'Mobile dashboard must retain two columns even on narrow phones');
      }
     }
    }
  }
  await uniform.evaluate(()=>{for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-admin-licencias');});
  const field=uniform.locator('#licenseBusiness');assert.equal(await field.evaluate(n=>getComputedStyle(n).borderRadius),'8px');
  assert.equal(await field.evaluate(n=>getComputedStyle(n).backgroundColor),'rgb(35, 38, 65)');
  assert(await uniform.evaluate(()=>window.originalAdminControls.every(({n,disabled,hidden})=>n.isConnected&&document.getElementById(n.id)===n&&n.disabled===disabled&&n.hidden===hidden)),'Visual changes must preserve controls and original state');
  await uniform.evaluate(()=>document.body.classList.add('admin-support-mode'));
  assert.notEqual(await uniform.locator('#page-admin-licencias').evaluate(n=>getComputedStyle(n).getPropertyValue('--m8-primary').trim()),'#5942af');
  assert.deepEqual(uniformErrors,[]);await uniform.close();console.log('PASS V1 workspace style: 13 core pages, 4 viewport sizes, 2 themes, original controls and support isolation');

  // Test the actual technical workspace, real download event and authorization boundaries.
  const tech=await browser.newPage({viewport:{width:390,height:900},acceptDownloads:true});
  const techErrors=[];tech.on('pageerror',e=>techErrors.push(e.message));
  await tech.route('**/*',r=>r.abort());
  await tech.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin"><section class="page-view active" id="page-admin-tecnico"><div id="msTechnicalMount"></div></section></body></html>');
  await tech.evaluate(()=>{
   window.calls=[];
   window.PanaderiaAuth={user:{id:'qa-owner',name:'María Técnica QA',isPlatformAdmin:true},api:async url=>{window.calls.push(url);return {capturedAt:'2026-12-08T23:40:00Z',overall:'warning',metrics:{checks:{application:{errors24h:2,slowApi24h:1,p95ApiMs:700},backups:{total:3,valid:2},database:{pingMs:140},platform:{deployment:{status:'unknown'}}}}};}};
   window.fetch=async url=>{window.calls.push(url);return {status:200,json:async()=>({ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true},environment:'preview',commit:'abcdef0123456789'})};};
  });
  await tech.addScriptTag({content:fs.readFileSync(path.join(root,'technical-center.js'),'utf8')});
  const pdfButton=tech.getByRole('button',{name:'Descargar informe PDF'});
  await tech.locator('.ms-tech').waitFor();assert.equal(await pdfButton.isDisabled(),true);
  await tech.getByRole('button',{name:'Ejecutar diagnóstico',exact:true}).click();
  await tech.waitForFunction(()=>document.querySelector('.ms-tech-status')?.textContent.includes('HTTP 200'));
  assert(await tech.evaluate(()=>window.calls.includes('/api/admin/health')));
  assert.equal(await pdfButton.isEnabled(),true);
  const [download]=await Promise.all([tech.waitForEvent('download'),pdfButton.click()]);
  assert.match(download.suggestedFilename(),/^MATTSYSTEM-MS-TEC-.*\.pdf$/);
  const file=await download.path(),pdfBytes=fs.readFileSync(file).toString('ascii');
  assert(pdfBytes.startsWith('%PDF-1.4'));assert(pdfBytes.includes('4d6172ed612054e9636e696361205141'));
  for(const width of [320,390,768,1440]){await tech.setViewportSize({width,height:900});assert(await tech.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Technical center has horizontal overflow');}
  await tech.getByRole('button',{name:'Medir latencia (3 intentos)'}).click();
  await tech.waitForFunction(()=>document.querySelector('.ms-tech-note')?.textContent.includes('3 intento(s)'));
  assert.equal(await tech.evaluate(()=>window.calls.filter(x=>x==='/api/health/ready').length),4);
  await tech.evaluate(()=>{window.PanaderiaAuth.user={id:'qa-client',isPlatformAdmin:false};window.dispatchEvent(new Event('panaderia:authenticated'));});
  assert.equal(await tech.locator('#msTechnicalMount .ms-tech').count(),0);
  assert.deepEqual(techErrors,[]);await tech.close();
  console.log('PASS technical center diagnosis, PDF download, latency, responsive layout and session isolation');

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
   await page.evaluate(()=>{document.body.dataset.msAdminV1='true';const colors={'--av1-paper':'#fff','--av1-ink':'#23223e','--av1-muted':'#66677e','--av1-line':'#e3e4ed','--av1-purple':'#5942af','--av1-soft':'#efebff','--av1-bg':'#f4f5fa','--av1-gold':'#e9c16a'};for(const [key,value] of Object.entries(colors))document.body.style.setProperty(key,value);});
   assert.equal(await page.locator('.nine-hero').evaluate(n=>getComputedStyle(n).getPropertyValue('--m8-primary').trim()),'#5942af');
   assert.equal(await page.locator('.nine-hero').count(),1,'Repeated navigation '+id);
   assert.equal(await page.locator('.nine-workspace').count(),1);
   assert.equal(await page.locator('.page-view.active > .page-heading:visible').count(),0,'Duplicate original header '+id);
   assert.equal(await page.locator('.page-view.active > .nine-hero:visible').count(),1,'Replacement heading missing '+id);
   assert(await page.evaluate(()=>window.originals.every(n=>n.isConnected&&document.getElementById(n.id)===n)),'An original control was removed or duplicated '+id);
   if(id==='admin-equipo'){
     const native=html.match(/<script id="ms-platform-team-native">([\s\S]*?)<\/script>/)[1];
     await page.evaluate(()=>{
       const member={id:'qa-member',name:'Integrante QA',email:'qa@example.invalid',role:'administrator',active:true,passwordReady:true,permissions:{businesses:'read'}};
       window.teamCalls=[];window.fixtureMembers=[member];window.fixtureTasks=[{id:'qa-task',title:'Tarea QA',status:'open',revision:1}];
       window.fetch=async(_url,options)=>{
         if(options.method==='POST'){
           const params=JSON.parse(options.body);window.teamCalls.push(params);
           if(params.command==='invite')window.fixtureMembers.push({id:'qa-invited',name:params.name,email:params.email,role:params.role,active:true,passwordReady:false,permissions:params.permissions,moduleViews:params.moduleViews});
         }
         return {ok:true,json:async()=>({members:window.fixtureMembers,requests:[],history:[]})};
       };
       window.PanaderiaAuth.api=async(_path,options)=>{
         const params=JSON.parse(options.body);window.teamCalls.push(params);
         if(params.command==='task_create'){window.fixtureTasks.push({id:'qa-created-task',title:params.title,status:'open',revision:1});return {ok:true};}
         return params.command==='team'?{members:window.fixtureMembers,tasks:window.fixtureTasks}:{businesses:[]};
       };
     });
     await page.addScriptTag({content:native});
     await page.locator('#msTeamNative .tw-tabs').waitFor();
     assert.equal(await page.locator('#msTeamNative .tw-stat').count(),4);
     assert.equal(await page.locator('#msTeamNative .tw-tabs button').count(),5);
     assert.equal(await page.locator('#msTeamNative .ms-member-card').count(),1);
     await page.locator('#msTeam-memberSearch').fill('No existe');
     assert.equal(await page.locator('#msTeamNative .ms-member-card').count(),0);
     await page.locator('#msTeam-memberSearch').fill('');
     assert.equal(await page.locator('#msTeamNative .ms-member-card').count(),1);
     await page.locator('#msTeamNative .tw-tabs button').filter({hasText:'Tareas'}).click();
     assert.match(await page.locator('#msTeamNative .tw-left').textContent(),/Tarea QA/);
     await page.locator('.tw-task-editor input[placeholder="Descripción breve de la tarea"]').fill('Tarea nueva QA');
     await page.locator('.tw-task-editor button[type=submit]').click();
     await page.waitForFunction(()=>window.teamCalls.some(x=>x.command==='task_create'&&x.title==='Tarea nueva QA'));
     await page.locator('.tw-left').getByText('Tarea nueva QA',{exact:true}).waitFor();
     await page.locator('#msTeamNative .tw-tabs button').filter({hasText:'Integrantes'}).click();
     await page.locator('#msTeamNative .team-invite > summary').click();
     await page.locator('#msTeamNative .tw-create summary').click();
     assert.equal(await page.locator('#msTeamNative .tw-create .ms-module-view-card').count(),19);
     assert.equal(await page.locator('.tw-create .team-permission-group').count(),4);
     const permissionSearch=page.locator('.tw-create [data-permission-search]');
     await permissionSearch.fill('licencias');
     assert.equal(await page.locator('.tw-create .ms-module-view-card:visible').count(),1);
     assert.equal(await page.locator('.tw-create [data-team-module="licenses"]').isVisible(),true);
     await permissionSearch.fill('');
     assert.equal(await page.locator('.tw-create .ms-module-view-card:visible').count(),19);

     const levels=await page.locator('.tw-create [data-team-module]').evaluateAll(nodes=>nodes.map(n=>Array.from(n.options,x=>x.value)));
     assert(levels.every(x=>JSON.stringify(x)===JSON.stringify(['none','read','request','direct'])),'All modules must expose four levels');
     const role=page.locator('.tw-create select').filter({has:page.locator('option[value="commercial"]')});
     await role.selectOption('commercial');
     assert.equal(await page.locator('.tw-create [data-team-module="commercial"]').inputValue(),'direct');
     assert.equal(await page.locator('.tw-create [data-team-module="health"]').inputValue(),'none');
     const permissionFilter=page.locator('.tw-create select[aria-label="Filtrar módulos por acceso"]');
     await permissionFilter.selectOption('enabled');
     assert.equal(await page.locator('.tw-create .ms-module-view-card:visible').count(),7);
     assert.equal(await page.locator('.tw-create [data-team-module="health"]').inputValue(),'none');
     await permissionFilter.selectOption('all');
     assert.match(await page.locator('.tw-create .team-permission-counts').textContent(),/7 módulos habilitados/);

     await role.selectOption('technical');
     assert.equal(await page.locator('.tw-create [data-team-module="health"]').inputValue(),'direct');
     assert.equal(await page.locator('.tw-create [data-team-module="finance"]').inputValue(),'none');
     await role.selectOption('administrator');
     assert(await page.locator('.tw-create [data-team-module]').evaluateAll(nodes=>nodes.every(n=>n.value==='none')),'Secondary administrator starts with no automatic grants');
     await page.locator('.tw-create [data-team-module="businesses"]').selectOption('direct');
     await page.locator('.tw-create input').first().fill('Invitado QA');
     await page.locator('.tw-create input[type=email]').fill('invited@example.invalid');
     await page.locator('.tw-create summary').click();
     await page.locator('.tw-create button[type=submit]').click();
     await page.waitForFunction(()=>window.teamCalls.some(x=>x.command==='invite'&&x.permissions.businesses==='direct'&&x.name==='Invitado QA'));
     await page.locator('.ms-member-card').filter({hasText:'Invitado QA'}).waitFor();
     await page.locator('#msTeamNative .team-fold:not(.team-invite) > summary').click();
     await page.locator('.tw-bottom .tw-shortcut').filter({hasText:'Asignar tarea'}).click();
     await page.locator('.tw-task-editor').waitFor();
     await page.locator('#msTeamNative .tw-tabs button').filter({hasText:'Integrantes'}).click();
   }
   if(id==='admin-contracts'){
     await page.evaluate(()=>{
       if(!crypto.randomUUID)Object.defineProperty(crypto,'randomUUID',{value:()=> 'aa49d293-0585-43f8-9a69-8d690763f0b8'});
       window.PanaderiaAuth.api=async()=>({items:[]});
       window.confirm=()=>true;
     });
     await page.addScriptTag({content:contractScript});
     await page.waitForFunction(()=>document.getElementById('contract-title').value.includes('mensual'));
     await page.locator('#contract-clientName').fill('Cliente QA');
     await page.locator('.nine-action').filter({hasText:/^Licencia anual$/}).click();
     assert.match(await page.locator('#contract-title').inputValue(),/anual/);
     assert.match(await page.locator('#contract-duration').inputValue(),/anual/);
     assert.equal(await page.locator('#contract-clientName').inputValue(),'Cliente QA');
     await page.locator('#contract-clauses').fill('Condición particular QA');
     await page.evaluate(()=>{window.confirm=()=>false;});
     await page.locator('#contract-category').selectOption('permanent');
     assert.equal(await page.locator('#contract-category').inputValue(),'annual');
     assert.equal(await page.locator('#contract-clauses').inputValue(),'Condición particular QA');
     await page.evaluate(()=>{window.confirm=()=>true;});
     await page.locator('#contract-category').selectOption('permanent');
     assert.match(await page.locator('#contract-title').inputValue(),/permanente/);
     assert.match(await page.locator('#contract-clauses').inputValue(),/derecho de uso/);
   }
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
     await page.locator('.ms-area-count').filter({hasText:'2 de 2'}).waitFor();
     await page.locator('.ms-ticket-states button').filter({hasText:'Abiertas'}).click();
     assert.equal(await page.locator('.support-ticket:visible').count(),1);
     await page.locator('.ticket-reply').fill('Borrador de prueba');
     await page.locator('.ms-ticket-states button').filter({hasText:'Cerradas'}).click();
     assert.equal(await page.locator('.support-ticket:visible').count(),1);
     await page.locator('.ms-ticket-states button').filter({hasText:'Abiertas'}).click();
     assert.equal(await page.locator('.ticket-reply').inputValue(),'Borrador de prueba');
     await page.getByRole('searchbox',{name:'Buscar solicitudes'}).fill('No existe');
     assert.equal(await page.locator('.support-ticket:visible').count(),0);
     await page.locator('.ms-area-count').filter({hasText:'No hay coincidencias'}).waitFor();
     assert.equal(await page.locator('.support-ticket:visible').count(),0);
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
     await page.evaluate(()=>{document.getElementById('priceCatalogPlans').innerHTML='<tr><td>Básico</td><td><input data-plan-price="basic" data-field="base" value="0"></td><td><input data-field="setup" value="0"></td><td><input data-field="monthly" value="120000"></td><td><input data-field="annual" value="0"></td><td data-plan-annual="basic">1440000</td><td><input data-field="permanent" value="1200000"></td></tr>';});
     await page.locator('#priceCatalogPlans td[data-price-label]').first().waitFor();
   }
   for(const width of [320,390,768,1440]){
     await page.setViewportSize({width,height:900});
     await page.evaluate(()=>{document.activeElement?.blur();for(let n=document.querySelector('.nine-workspace');n;n=n.parentElement){n.scrollLeft=0;}window.scrollTo(0,0);});
     await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
     const overflow=await page.evaluate(()=>({width:document.documentElement.scrollWidth,viewport:innerWidth,scrollX:window.scrollX,offenders:[...document.querySelectorAll('.nine-workspace *')].filter(n=>!n.closest('.table-responsive,.nine-kanban')&&n.getBoundingClientRect().right>innerWidth+2&&n.getBoundingClientRect().width>0).slice(0,12).map(n=>({id:n.id,tag:n.tagName,className:String(n.className),right:n.getBoundingClientRect().right}))}));
     assert(overflow.width<=width+2,'Horizontal document overflow '+id+' '+width+' '+JSON.stringify(overflow));
     if(width<=390){
       if(id==='admin-equipo'){
        const boxes=await page.locator('#msTeamNative .tw-tabs button').evaluateAll(nodes=>nodes.map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom};}));
        assert(boxes.every((a,i)=>boxes.every((b,j)=>i===j||a.right<=b.left+1||b.right<=a.left+1||a.bottom<=b.top+1||b.bottom<=a.top+1)),'Overlapping team tabs');
        const invite=page.locator('#msTeamNative .team-invite');
        if(!await invite.evaluate(d=>d.open))await invite.locator(':scope > summary').click();
        const form=await page.locator('#msTeamNative .tw-create').boundingBox(),directory=await page.locator('#msTeamNative .tw-directory').boundingBox(),tabsBox=await page.locator('#msTeamNative .tw-tabs').boundingBox();
        assert(form&&directory&&tabsBox&&form.y>=tabsBox.y+tabsBox.height-2&&directory.y>=form.y+form.height-2,'Team form overlaps tabs or directory on mobile');
       }
       if(id==='admin-cotizador'||id==='admin-precios'){
        const cards=await page.locator('.nine-plan-card').evaluateAll(nodes=>nodes.map(n=>{const css=getComputedStyle(n),r=n.getBoundingClientRect();return {direction:css.flexDirection,width:r.width,children:[...n.children].map(c=>({width:c.getBoundingClientRect().width,scroll:c.scrollWidth,client:c.clientWidth}))};}));
        assert(cards.length>0&&cards.every(c=>c.direction==='column'&&c.width>=160&&c.children.every(x=>x.scroll<=x.client+2)),'Fragmented mobile plan cards '+JSON.stringify(cards));
       }
       if(id==='admin-precios'){
        const display=await page.locator('#priceCatalogPlans tr').evaluate(n=>getComputedStyle(n).display);
        assert.equal(display,'grid','Price rows must stack on mobile');
        assert.equal(await page.locator('#priceCatalogPlans td[data-price-label]').count(),7);
       }
       const targets={'admin-equipo':'#msTeamNative .tw-tabs button','admin-matt-ai':'.ms-area-nav button','admin-support':'.ms-area-nav button','admin-version-published':'.ms-area-nav button','reportes-globales':'.stats-nav button'};
       const controls=await page.locator(targets[id]||'.nine-workspace>.nine-rail:first-child .nine-panel:first-child .nine-action').evaluateAll(nodes=>nodes.map(n=>({height:n.getBoundingClientRect().height,width:n.getBoundingClientRect().width})));
       assert(controls.length>0&&controls.every(n=>n.height>=44&&n.width>0),'Mobile action target too small '+id+' '+width+' '+JSON.stringify(controls));
       if(id==='admin-matt-ai'){
         const input=await page.locator('#maiInput').boundingBox(),send=await page.locator('#maiSend').boundingBox();
         assert(input&&send&&input.width>0&&send.width>0&&Math.abs(input.y-send.y)<3&&send.x+send.width<=width+2,'Mobile chat composer misaligned');
       }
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
  // The demonstration is intentionally standalone, with no account or
  // data-provider requests. Test the actual HTML and compact checkout.
  const demo=await browser.newPage({viewport:{width:390,height:820}});
  const demoErrors=[],demoRequests=[];demo.on('pageerror',e=>demoErrors.push(e.message));
  await demo.route('**/*',r=>{demoRequests.push(r.request().url());return r.abort();});
  await demo.setContent(fs.readFileSync(path.join(root,'demo.html'),'utf8'));
  assert.equal(await demo.locator('#results .pick').count(),0);
  await demo.locator('#search').fill('Café');await demo.getByRole('button',{name:'Agregar Café',exact:true}).click();
  await demo.getByRole('button',{name:'Agregar una unidad de Café',exact:true}).click();
  await demo.locator('#search').fill('pizza');await demo.getByRole('button',{name:'Agregar Pizza mediana',exact:true}).click();
  assert.equal(await demo.locator('#cart .cart-row').count(),2);
  assert.match(await demo.locator('#total').textContent(),/59[.,\s]000/);
  for(const theme of ['light','dark']){
   if(theme==='dark')await demo.locator('#theme').click();
   for(const width of [320,390,768,1440]){
    await demo.setViewportSize({width,height:820});
    const size=await demo.evaluate(()=>({scroll:document.documentElement.scrollWidth,actions:[...document.querySelectorAll('#cart .stepper button,#sale')].map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};})}));
    assert(size.scroll<=width+2,'Demo horizontal overflow at '+width+' '+theme);
    assert(size.actions.every(a=>a.left>=-1&&a.right<=width+2&&a.height>=(width<=720?43:39)),'Demo controls clipped '+JSON.stringify(size));
   }
  }
  await demo.locator('#customer').fill('Cliente ficticio');await demo.locator('#payment').selectOption('Transferencia');
  await demo.locator('#sale').click();assert.equal(await demo.locator('#sale').isDisabled(),true);assert.match(await demo.locator('#message').textContent(),/Venta ficticia registrada/);
  assert.equal(await demo.locator('#movements tr').count(),4);
  await demo.locator('#role').selectOption('employee');assert.equal(await demo.locator('#dashboard').isVisible(),false);assert.equal(await demo.locator('#businessDetails').isVisible(),false);
  await demo.locator('#reset').click();assert.equal(await demo.locator('#dashboard').isVisible(),true);assert.equal(await demo.locator('#movements tr').count(),3);
  // Optional loyalty cards use only the fictional checkout, with no external storage.
  for(let i=0;i<3;i++){
   await demo.locator('#loyaltyUseCard').click();
   await demo.locator('#search').fill('Café');
   await demo.getByRole('button',{name:'Agregar Café',exact:true}).click();
   await demo.locator('#sale').click();
  }
  assert.equal(await demo.locator('#loyaltyStamps .filled').count(),5);
  assert.match(await demo.locator('#loyaltyRemaining').textContent(),/Premio disponible/);
  await demo.locator('#loyaltyRedeem').click();
  assert.equal(await demo.locator('#loyaltyRedeem').isDisabled(),true);
  assert.equal(await demo.locator('#loyaltyStamps .filled').count(),0);
  await demo.locator('#loyaltyConfig summary').click();
  await demo.locator('#loyaltyTarget').fill('4');
  await demo.locator('#loyaltyProgramReward').fill('Corte de ejemplo');
  await demo.locator('#loyaltySave').click();
  await demo.locator('#loyaltyIssue').click();
  assert.equal(await demo.locator('#loyaltyStamps .loyalty-stamp').count(),4);
  assert.match(await demo.locator('#loyaltyReward').textContent(),/Corte de ejemplo/);
  assert.match(await demo.locator('#loyaltyCardName').textContent(),/Titular sin nombre/);
  for(const theme of ['dark','light']){
   if(theme==='light')await demo.locator('#theme').click();
   for(const width of [320,390,768,1440]){
    await demo.setViewportSize({width,height:820});
    const bounds=await demo.evaluate(()=>({scroll:document.documentElement.scrollWidth,actions:[...document.querySelectorAll('.loyalty-demo button,.loyalty-card')].filter(n=>n.getClientRects().length>0).map(n=>{const r=n.getBoundingClientRect();return {left:r.left,right:r.right,height:r.height};})}));
    assert(bounds.scroll<=width+2,'Loyalty demo horizontal overflow '+width+' '+theme);
    assert(bounds.actions.every(a=>a.left>=-1&&a.right<=width+2&&a.height>=43),'Loyalty controls outside viewport '+JSON.stringify(bounds));
   }
  }
  await demo.locator('#role').selectOption('employee');
  assert.equal(await demo.locator('#loyaltyConfig').isVisible(),false);
  assert.equal(await demo.locator('#loyaltyIssuePanel').isVisible(),false);
  await demo.locator('#reset').click();
  assert.equal(await demo.locator('#loyaltyStamps .filled').count(),2);
  assert.deepEqual(demoRequests,[],'Demo must not make network requests');assert.deepEqual(demoErrors,[]);await demo.close();console.log('PASS standalone demo checkout, loyalty, role presentation, theme, and four viewport sizes');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
