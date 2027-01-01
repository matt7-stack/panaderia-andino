'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
const legacy=fs.readFileSync(path.join(root,'admin-nav.js'),'utf8');
const ownerStyle=legacy.match(/style.id='ms-client-owner-eight';\s*style.textContent=`([\s\S]*?)`;/)[1];
const previousDockStyle=legacy.match(/bar.id='msMobileShortcuts';[^\n]*\n\s*style.textContent=`([\s\S]*?)`;/)[1];
const experienceSource=html.slice(html.indexOf('  const msExperienceLevels={'),html.indexOf('  function msRenderClientDaily(){'));assert(experienceSource.includes('function msExperienceSave'));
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
   const authorized=['dashboard','notificaciones','pedidos','cocina','carta','productos','modulos','configuracion','info','movimientos','notas','contacto-soporte','repartos','catalogo','empleados','guia-uso'];
   for(const link of nav.querySelectorAll('[data-page-link]')){link.hidden=!authorized.includes(link.dataset.pageLink);link.setAttribute('aria-hidden',String(link.hidden));}
   const grid=document.querySelector('#licensedModulesGrid');
   for(const [key,label] of [['cash','Caja y cobros'],['sales','Punto de venta'],['inventory','Inventario de cocina'],['sector','Mesas y reservas'],['recipes','Recetas y componentes'],['production','Producción de cocina'],['purchases','Compras de ingredientes'],['suppliers','Proveedores'],['customers','Clientes'],['receivables','Cuentas por cobrar'],['reports','Informes'],['branches','Sucursales']]){
    const card=document.createElement('button');card.className='licensed-module-card';card.dataset.moduleKey=key;card.textContent=label;grid.append(card);
    const link=document.createElement('button');link.className='nav-link ms-eight-module';link.dataset.clientModule=key;link.innerHTML='<i class="bi bi-grid"></i><span>'+label+'</span>';nav.append(link);
   }
   window.fixturePreferenceWrites=[];window.PanaderiaAuth={api:async(url,options={})=>{if(options.method==='PUT'){const level=JSON.parse(options.body).level;window.fixturePreferenceWrites.push(level);return {level};}return {level:window.fixturePreferenceWrites.at(-1)||'intermediate'};},user:{id:'qa',businessId:'business-qa',name:'Lorena Test',businessName:'Comercio QA',role:'admin',license:{valid:true},businessConfig:{industry:'restaurantes'}}};
   document.querySelector('#readinessBusinessIdentity').hidden=false;document.querySelector('#readinessBusinessTitle').textContent='Negocio de prueba';
   document.querySelector('#notificationNavCount').textContent='2';
   document.querySelector('#msClientDaily').hidden=false;
   document.querySelector('#msClientDailyActions').innerHTML='<button class="ms-daily-action"><i class="bi bi-bag"></i><span><strong>Registrar pedido</strong><small>Nuevo pedido para cocina</small></span></button><button class="ms-daily-action"><i class="bi bi-box"></i><span><strong>Consultar stock</strong><small>Productos y existencias</small></span></button>';
   const filler=document.createElement('div');filler.style.height='1250px';filler.style.flexShrink='0';filler.innerHTML='<label>Campo QA<input id="qaInput"></label>';document.querySelector('#page-dashboard').append(filler);
   window.MattsystemHomeBranchKey=()=> 'branch-qa';
   window.qaHomeReads=0;window.MattsystemHomeData=async()=>{window.qaHomeReads++;const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),day=['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');return {branch:'branch-qa',modules:['sales','cash','delivery'],data:{sales:{days:window.qaZeroHome?[]:[{day,amount:486000,count:5}],recent:[]},cash:{days:window.qaZeroHome?[]:[{day,amount:128000,count:2}],recent:[],cashOpen:true},delivery:{attention:{delayed:2},days:[{day,count:18,preparing:3}],recent:[{number:'PED-0001',amount:72000,created_at:new Date().toISOString(),status:'ready'}]}}};};
   window.fixtureNavigations=[];window.fixtureGuard=true;window.MattsystemClientNavigationGuard=()=>window.fixtureGuard;window.MattsystemClientBranchLabel=()=> 'Sucursal QA';
   nav.addEventListener('click',e=>{const link=e.target.closest('[data-page-link],[data-client-module]');if(!link)return;e.preventDefault();const key=link.dataset.pageLink||link.dataset.clientModule;window.fixtureNavigations.push(key);for(const n of nav.querySelectorAll('.active,[aria-current=page]')){n.classList.remove('active');n.removeAttribute('aria-current');}link.classList.add('active');link.setAttribute('aria-current','page');for(const view of document.querySelectorAll('.page-view'))view.classList.toggle('active',view.id==='page-'+(link.dataset.pageLink||'modulos'));for(const card of grid.querySelectorAll('.licensed-module-card'))card.classList.toggle('is-current',card.dataset.moduleKey===key);window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:key}}));});
   for(const view of document.querySelectorAll('.page-view'))view.classList.toggle('active',view.id==='page-dashboard');
   document.querySelector('#accountMenuPanel').hidden=true;
   // Mirror the shipped applyClientPlan placement of the original month filter.
   const period=document.querySelector('#msClientPeriodFilter'),picker=document.querySelector('#globalMonthPicker');
   document.querySelector('#msEasyToday').hidden=false;period.hidden=false;period.open=false;period.appendChild(picker);picker.classList.remove('d-none');
   document.querySelector('#msExperienceSetting').hidden=false;
   const exp=document.querySelector('#msExperienceLevel');exp.value='intermediate';
   const oldDock=document.createElement('nav');oldDock.id='msMobileShortcuts';oldDock.innerHTML='<button>Menú anterior</button>';document.body.append(oldDock);document.body.dataset.msShortcuts='true';
   window.fixtureLogout=0;document.querySelector('#logoutTopButton').addEventListener('click',()=>window.fixtureLogout++);

  },html);
  await page.addStyleTag({content:ownerStyle+'\n'+previousDockStyle});
  // Exercise the actual saved preference implementation, not a fake select change listener.
  await page.addScriptTag({content:`(()=>{const $=s=>document.querySelector(s),setText=(s,v)=>{const e=$(s);if(e)e.textContent=v;},cloudReady=true;const msRenderClientDaily=()=>{};${experienceSource}window.fixtureExperienceSync=msExperienceSync;})();`});
  await page.evaluate(()=>window.fixtureExperienceSync(true));await page.waitForFunction(()=>document.body.dataset.msExperience==='intermediate'&&!document.querySelector('#msExperienceLevel').disabled);
  await page.evaluate(()=>{
   window.qaHomeOriginal=window.MattsystemHomeData;
   const firstRead=new Promise(resolve=>{window.qaReleaseFirstRead=resolve;});
   window.MattsystemHomeData=async()=>{await firstRead;return window.qaHomeOriginal();};
   window.qaHomeStates=[];
   const observer=new MutationObserver(()=>{const chart=document.getElementById('msHomeChart');if(chart?.dataset.chartState)window.qaHomeStates.push(chart.dataset.chartState);});
   observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['data-chart-state']});
   window.qaObserveHome=observer;
  });
  await page.addScriptTag({content:shell});
  assert.deepEqual(errors,[],'Client shell must initialize without exceptions');
  await page.locator('#msHomeChart[data-chart-state=loading]').waitFor({state:'visible'});
  assert.match(await page.locator('#msHomeChart').textContent(),/Cargando indicadores/);
  assert.match(await page.locator('#msHomeOverview').textContent(),/Cargando indicadores/);
  assert.match(await page.locator('#msClientHomeActivity').textContent(),/Cargando actividad/);
  assert.equal(await page.locator('#msHomeChart .ms-home-axis').count(),0);
  assert.equal(await page.evaluate(()=>window.qaHomeStates.includes('unavailable')),false,'Initial pending request must not flash unavailable');
  await page.evaluate(()=>{window.qaObserveHome.disconnect();window.qaReleaseFirstRead();window.MattsystemHomeData=window.qaHomeOriginal;});checks+=5;
  await page.waitForSelector('#msV1Dock',{state:'visible'});await page.waitForSelector('#msHomeChart[data-chart-state=data]',{state:'visible'});assert.match(await page.locator('#msHomeOverview').textContent(),/486[.\s]000/);assert.match(await page.locator('#msHomeOverview').textContent(),/128[.\s]000/);assert.match(await page.locator('#msClientHomeActivity').textContent(),/PED-0001/);assert.match(await page.locator('#msHomeHero').textContent(),/Negocio de prueba/);assert.equal(await page.locator('#msHomeChart .ms-home-bar').count(),2);await page.locator('#msHomePeriod').selectOption('week');assert.equal(await page.locator('#msHomeChart .ms-home-bar').count(),14);assert.match(await page.locator('#msHomeChart .ms-home-period-label').textContent(),/Últimos 7 días/);await page.locator('#msHomePeriod').selectOption('month');assert.match(await page.locator('#msHomeChart .ms-home-period-label').textContent(),/Este mes/);assert(await page.locator('#msHomeChart .ms-home-bar.income').evaluateAll(bars=>bars.some(b=>parseFloat(b.style.height)>0)));await page.locator('#msHomePeriod').selectOption('today');checks+=9;
  assert.match(await page.locator('#msHomeControl').textContent(),/Pedidos con más de 24 h/);assert.equal(await page.locator('#msHomeControl .badge').textContent(),'2');
  // A failed read in a newly selected scope must report unavailable, not a fake zero or perpetual loading.
  await page.evaluate(()=>{window.MattsystemHomeBranchKey=()=> 'branch-failure-qa';window.MattsystemHomeData=()=>Promise.reject(new Error('Synthetic indicators failure'));window.dispatchEvent(new CustomEvent('panaderia:branch-changed'));});
  await page.locator('#msHomeChart[data-chart-state=unavailable]').waitFor({state:'visible'});
  assert.match(await page.locator('#msHomeChart').textContent(),/Indicadores no disponibles/);
  assert.equal(await page.locator('#msHomeChart .ms-home-axis').count(),0);
  await page.evaluate(()=>{window.MattsystemHomeBranchKey=()=> 'branch-qa';window.MattsystemHomeData=window.qaHomeOriginal;window.dispatchEvent(new CustomEvent('panaderia:branch-changed'));});
  await page.locator('#msHomeChart[data-chart-state=data]').waitFor({state:'visible'});assert.match(await page.locator('#msHomeChart .ms-home-chart-legend').textContent(),/486[.\\s]000/);checks+=3;
  // Actual navigation events and dashboard remounts within its TTL must not start new reads.
  const visits=await page.evaluate(async()=>{
   const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   await frame();const before=window.qaHomeReads;
   const nav=document.querySelector('#sidebar .nav-menu');
   for(let i=0;i<10;i++){
    nav.querySelector('[data-page-link=productos]').click();await frame();
    nav.querySelector('[data-page-link=dashboard]').click();await frame();
   }
   return {before,after:window.qaHomeReads};
  });
  assert.equal(visits.after,visits.before,'Ten returns to Home must reuse indicators during their TTL');checks++;
  const beforeMutation=await page.evaluate(()=>window.qaHomeReads);
  await page.evaluate(()=>{window.qaZeroHome=true;const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()),day=['year','month','day'].map(k=>parts.find(p=>p.type===k).value).join('-');window.MattsystemHomeGeneralData=()=>({days:[{day,income:900000,expense:300000}],recent:[]});window.dispatchEvent(new CustomEvent('mattsystem:operation-recorded'));window.dispatchEvent(new CustomEvent('mattsystem:home-data-changed'));});
  await page.locator('#msHomeChart .ms-home-zero-note').waitFor();assert.equal(await page.locator('#msHomeChart .ms-home-bar').count(),0);assert.equal(await page.locator('#msHomeChart .ms-home-axis').count(),0);assert.equal(await page.locator('#msHomeChart .ms-home-chart-legend').isVisible(),false);assert.equal(await page.evaluate(()=>window.qaHomeReads),beforeMutation+1,'Two change notifications coalesce into one refresh');checks+=4;
  // Empty periods should not draw invented tick values. Verify real geometry on both themes.
  for(const theme of ['light','dark'])for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:820});await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
   const layout=await page.locator('#msHomeChart').evaluate(el=>{const body=el.querySelector('.ms-home-chart-body'),head=el.querySelector('.ms-home-section-head'),note=el.querySelector('.ms-home-zero-note'),button=note.querySelector('button');const b=body.getBoundingClientRect(),n=note.getBoundingClientRect(),h=head.getBoundingClientRect(),r=el.getBoundingClientRect(),action=button.getBoundingClientRect(),source=el.querySelector('#msHomeChartSource').getBoundingClientRect();return {inside:body.contains(note)&&n.left>=r.left-1&&n.right<=r.right+1&&n.bottom<=r.bottom+1,below:b.top>=h.bottom-1&&n.top>=b.top-1,source:source.height>0&&source.top>=h.bottom-1&&b.top>=source.bottom-1,action:action.top>=n.top&&action.bottom<=n.bottom+1,compact:r.height<300};});
   assert.deepEqual(layout,{inside:true,below:true,source:true,action:true,compact:true},'Empty financial card is contained without overlapping controls at '+width+' '+theme);checks++;
   const polish=await page.evaluate(()=>{const hero=getComputedStyle(document.querySelector('#msHomeHero')),metrics=getComputedStyle(document.querySelector('#msHomeOverview .ms-home-metrics')),number=getComputedStyle(document.querySelector('#msHomeOverview .ms-home-metric strong')),period=getComputedStyle(document.querySelector('#msHomePeriod'));return {image:hero.backgroundImage,accent:hero.borderInlineStartWidth,metrics:metrics.borderRadius,amount:number.fontVariantNumeric,period:period.borderRadius};});
   assert.deepEqual(polish,{image:'none',accent:'3px',metrics:'10px',amount:'tabular-nums',period:'8px'},'Refined hierarchy uses solid branded header, compact metrics and readable amounts at '+width+' '+theme);checks++;

  }
  await page.setViewportSize({width:390,height:820});await page.evaluate(()=>document.documentElement.dataset.mattsystemTheme='light');
  await page.getByRole('button',{name:'Ver este mes',exact:true}).click();assert.equal(await page.locator('#msHomePeriod').inputValue(),'month');assert.equal(await page.locator('#msHomeChart .ms-home-zero-note button').count(),0);
  await page.locator('#msHomeChartSource').selectOption('general');await page.locator('#msHomeChart[data-chart-state=data]').waitFor({state:'visible'});
  assert.match(await page.locator('#msHomeChart .ms-home-chart-legend').textContent(),/900[.\s]000/);assert.match(await page.locator('#msHomeChart .ms-home-chart-legend').textContent(),/300[.\s]000/);
  await page.locator('#msHomeChartSource').selectOption('operational');await page.locator('#msHomeChart .ms-home-zero-note').waitFor();
  await page.evaluate(()=>{window.qaZeroHome=false;delete window.MattsystemHomeGeneralData;window.dispatchEvent(new CustomEvent('mattsystem:operation-recorded'));});await page.locator('#msHomeChart[data-chart-state=data]').waitFor({state:'visible'});await page.locator('#msHomePeriod').selectOption('today');
  assert.match(await page.locator('#msHomeChart .ms-home-chart-legend').textContent(),/486[.\s]000/);assert.match(await page.locator('#msHomeChart .ms-home-chart-legend').textContent(),/128[.\s]000/);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:820});
   const graph=await page.locator('#msHomeChart').evaluate(el=>{const head=el.querySelector('.ms-home-section-head').getBoundingClientRect(),axis=el.querySelector('.ms-home-axis').getBoundingClientRect(),plot=el.querySelector('.ms-home-plot').getBoundingClientRect(),legend=el.querySelector('.ms-home-chart-legend').getBoundingClientRect(),card=el.getBoundingClientRect();return {separate:axis.left>=card.left&&plot.left>=axis.right-1&&plot.right<=card.right+1&&axis.top>=head.bottom-1&&legend.top>=plot.bottom-1,wide:plot.width>=card.width-90,series:el.querySelectorAll('.ms-home-bar').length};});assert.deepEqual(graph,{separate:true,wide:true,series:2},'Populated graph preserves proportions at '+width);checks++;
  }
  await page.setViewportSize({width:390,height:820});
  // The profile, security, settings and legal actions remain the original controls.
  await page.evaluate(()=>document.querySelector('#accountMenuPanel').hidden=false);
  const config=page.locator('#msAccountSettings'),security=page.locator('#msAccountSecurity'),legal=page.locator('#msAccountLegal');
  assert.equal(await page.locator('#accountProfileButton').isVisible(),true);assert.equal(await page.locator('#logoutTopButton').isVisible(),true);
  for(const selector of ['#accountPasswordButton','#accountDevicesButton','#msAccountLanguage','#accountMenuPanel [data-mattsystem-appearance]','#accountPrivacyLink','#msCheckUpdate'])assert.equal(await page.locator(selector).isVisible(),false,selector+' must start collapsed');
  await config.locator('summary').click();
  assert.equal(await page.locator('#msAccountSettingsBody #msAccountLanguage').isVisible(),true);
  assert.equal(await page.locator('#msAccountSettingsBody [data-mattsystem-appearance]').isVisible(),true);
  assert.equal(await page.locator('#msAccountSettingsBody #msExperienceLevel').isVisible(),true);
  // Regression from the installed Android screenshots: check actual rendered heights,
  // not just minimum touch sizes or horizontal overflow.
  await page.evaluate(()=>{document.querySelector('#msWorkModeSetting').hidden=false;document.querySelector('#msWorkModeHint').hidden=false;});
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:820});
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
    const sizing=await page.locator('#msAccountSettingsBody').evaluate(root=>Array.from(root.querySelectorAll('label>select')).filter(e=>e.getBoundingClientRect().height>0).map(e=>({id:e.id||e.getAttribute('aria-label'),height:e.getBoundingClientRect().height,labelHeight:e.parentElement.getBoundingClientRect().height,contained:e.getBoundingClientRect().right<=e.parentElement.getBoundingClientRect().right+1})));
    assert(sizing.some(e=>e.id==='msWorkModeSelect')&&sizing.some(e=>e.id==='msExperienceLevel'),JSON.stringify(sizing));
    assert(sizing.every(e=>e.height>=44&&e.height<=52&&e.labelHeight<=124&&e.contained),'Account settings must remain compact: '+JSON.stringify({width,theme,sizing}));checks++;
   }
  }
  await page.evaluate(()=>{document.querySelector('#msWorkModeSetting').hidden=true;document.querySelector('#msWorkModeHint').hidden=true;document.documentElement.dataset.mattsystemTheme='light';});
  await page.setViewportSize({width:390,height:820});
  await security.locator('summary').click();assert.equal(await config.getAttribute('open'),null);assert.equal(await page.locator('#accountDevicesButton').isVisible(),true);assert.equal(await page.locator('#accountPasswordButton').isVisible(),true);
  await legal.locator('summary').click();assert.equal(await security.getAttribute('open'),null);assert.equal(await page.locator('#accountPrivacyLink').isVisible(),true);await legal.locator('summary').click();
  await page.evaluate(()=>document.querySelector('#accountMenuPanel').hidden=true);checks+=12;
  await page.evaluate(()=>{for(const el of document.querySelectorAll('.page-view'))el.classList.toggle('active',el.id==='page-configuracion');});
  await page.locator('#page-configuracion [data-settings-tab=preferences]').click();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:820});
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
    const sizing=await page.locator('#preferencesForm').evaluate(form=>{
     const rows=[...form.querySelectorAll('.preference-row')].map(row=>{
      const rect=row.getBoundingClientRect(),control=row.lastElementChild.getBoundingClientRect(),label=row.firstElementChild.getBoundingClientRect();
      return {height:rect.height,controlHeight:control.height,labelHeight:label.height,contained:control.right<=rect.right+1&&control.left>=rect.left-1&&control.bottom<=rect.bottom+1};
     });
     return {rows,formHeight:form.getBoundingClientRect().height};
    });
    assert.equal(sizing.rows.length,4);
    assert(sizing.rows.every(e=>e.height<=140&&e.labelHeight<=100&&e.contained),'Oversized preference rows '+JSON.stringify({width,theme,sizing}));
    assert(sizing.rows[0].controlHeight<=44&&sizing.rows[1].controlHeight<=48&&sizing.rows[2].controlHeight<=48&&sizing.rows[3].controlHeight>=44&&sizing.rows[3].controlHeight<=48,'Preference controls must have natural heights: '+JSON.stringify(sizing));
    assert(sizing.formHeight<=650,'General preferences must not require multiple empty scroll screens: '+JSON.stringify(sizing));checks++;
   }
  }
  await page.evaluate(()=>{for(const el of document.querySelectorAll('.page-view'))el.classList.toggle('active',el.id==='page-dashboard');document.documentElement.dataset.mattsystemTheme='light';document.querySelector('.page-content').scrollTop=0;});
  await page.setViewportSize({width:390,height:820});
  // Regression: the current V1 Home and account preference controls must be translated in the actual DOM.
  // Do not translate user/business names, order identifiers, amounts or select values.
  assert.deepEqual(await page.locator('#msAccountLanguage option').evaluateAll(options=>options.map(o=>o.value)),['es','en','pt']);
  const homeLangs=[
   ['en','Quick shortcuts','Sales','Today','Sales and expenses','Recent activity','Cash register open','Work mode','Light','Sign out','Orders'],

   ['pt','Acessos rápidos','Vendas','Hoje','Vendas e despesas','Atividade recente','Caixa aberto','Modo de trabalho','Claro','Sair','Pedidos'],
   ['es','Accesos rápidos','Ventas','Hoy','Ventas y gastos','Actividad reciente','Caja abierta','Modo de trabajo','Claro','Cerrar sesión','Pedidos']
  ];
  for(const [lang,shortcuts,sales,today,chart,activity,cash,mode,light,logout,orders] of homeLangs){
   await page.evaluate(lang=>{const e=document.querySelector('#msAccountLanguage');e.value=lang;e.dispatchEvent(new Event('change',{bubbles:true}));},lang);
   await page.waitForFunction(({shortcuts,sales,today,chart,activity,cash,mode,light,logout,orders})=>{
    const value=s=>document.querySelector(s)?.textContent.trim();
    return value('#msHomeLaunch h2')===shortcuts&&value('#msHomeOverview .ms-home-metric span')===sales&&value('#msHomeOverview h2')===today&&value('#msHomePeriod option[value=today]')===today&&value('#msHomeChart h2').toLowerCase()===chart.toLowerCase()&&value('#msClientHomeActivity h2')===activity&&value('#msHomeHero .ms-home-cash')===cash&&value('#msWorkModeSetting>span')===mode&&value('#accountMenuPanel [data-mattsystem-appearance] option[value=light]')===light&&value('#logoutTopButton>span')===logout&&value('#msHomePrimaryActions [data-ms-v1-key=pedidos]>span')===orders;
   },{shortcuts,sales,today,chart,activity,cash,mode,light,logout,orders});
   assert.equal(await page.locator('#msHomeHero h2').textContent(),'Negocio de prueba');
   assert.match(await page.locator('#msClientHomeActivity').textContent(),/PED-0001/);
   assert.match(await page.locator('#msHomeOverview .ms-home-metric strong').first().textContent(),/486[.\s]000/);
   assert.equal(await page.locator('#msHomePeriod').inputValue(),'today');
   assert.equal(await page.locator('#msWorkModeSelect option').first().getAttribute('value'),'admin');
   assert.equal(await page.locator('#msAccountSettings>summary>span').textContent(),({en:'Settings',pt:'Configurações',es:'Configuración'})[lang]);
   checks+=5;
  }
  const keys=()=>page.locator('#msV1Dock button').evaluateAll(n=>n.map(x=>x.dataset.msV1Key));
  const primaryKeys=()=>page.locator('#msHomePrimaryActions button').evaluateAll(n=>n.map(x=>x.dataset.msV1Key));
  assert.deepEqual(await primaryKeys(),['pedidos','cash','cocina']);assert.equal(await page.locator('#msHomePrimaryActions [data-ms-home-primary=true]').count(),1);
  assert.equal(await page.locator('#msHomeLaunch [data-ms-v1-key=pedidos]').count(),0,'Do not duplicate main shortcuts');
  assert.deepEqual(await keys(),['dashboard','pedidos','cash','cocina','repartos']);assert.equal(await page.locator('#msMobileShortcuts').isVisible(),false);assert.match(await page.locator('.topbar.account-topbar').evaluate(e=>getComputedStyle(e).backgroundImage),/linear-gradient/);assert.equal(await page.locator('#accountMenuToggle .avatar').getAttribute('data-v1-initials'),'LT');assert.equal(await page.locator('.topbar #globalMonthPicker').count(),0);checks+=3;
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:740});await page.waitForTimeout(100);
   const positions=()=>page.evaluate(()=>{const rect=s=>{const r=document.querySelector(s).getBoundingClientRect();return {top:r.top,bottom:r.bottom,left:r.left,right:r.right}};return {h:rect('.topbar'),d:rect('#msV1Dock'),c:rect('.page-content'),overflow:document.documentElement.scrollWidth-innerWidth};});
   const before=await positions();
   assert(before.h.top>=-1&&before.h.bottom<=before.c.top+1&&before.c.bottom<=before.d.top+1&&before.d.bottom<=741,JSON.stringify({width,before}));
   assert(before.overflow<=1);const mainActions=await page.locator('#msHomePrimaryActions button').evaluateAll(xs=>xs.map(n=>{const r=n.getBoundingClientRect();return {height:r.height,left:r.left,right:r.right}}));assert(mainActions.every(a=>a.height>=44&&a.left>=0&&a.right<=width+1));const homeOrder=await page.evaluate(()=>{const top=s=>document.querySelector(s).getBoundingClientRect().top;return [top('#msHomeHero'),top('#msHomePrimaryActions'),top('#msHomeOverview'),top('#msHomeChart'),top('#msHomeLaunch'),top('#msClientHomeActivity')];});assert(homeOrder.every((v,i)=>i===0||v>homeOrder[i-1]),JSON.stringify({width,homeOrder}));await page.locator('.page-content').evaluate(el=>el.scrollTop=el.scrollHeight);
   const after=await positions();assert.equal(after.h.top,before.h.top);assert.equal(after.d.bottom,before.d.bottom);assert.equal(await page.evaluate(()=>window.scrollY),0);checks+=4;
   await page.locator('#menuToggle').click();await page.waitForSelector('#msV1DrawerNav',{state:'visible'});assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'true');
   assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="admin-inicio"]').count(),0);
   await page.locator('#msV1DrawerHeader button').click();assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');checks+=3;
  }
  // Legacy client pages use the same real heading palette, including dark mode.
  const logoFile=path.join(root,'icons','icon.svg');if(fs.existsSync(logoFile))await page.locator('#msV1Home img').evaluate((el,logo)=>el.src=logo,'data:image/svg+xml;base64,'+fs.readFileSync(logoFile).toString('base64'));
  // Flat preview preserves the real product editor and account styling.
  await page.waitForFunction(()=>document.querySelector('#productForm')?.closest('details.ms-flat-disclosure'));
  await page.evaluate(()=>{for(const v of document.querySelectorAll('.page-view'))v.classList.toggle('active',v.id==='page-productos');const body=document.querySelector('#productsTableBody');body.innerHTML='<tr><td>Producto QA</td><td>Prueba</td><td>Gs. 25.000</td><td>En stock</td><td><button type="button" data-edit-product="qa-product">Editar</button></td></tr>';});
  await page.setViewportSize({width:390,height:820});
  assert.equal(await page.locator('#productForm').isVisible(),false);
  await page.locator('#productsTableBody [data-edit-product]').click();
  assert.equal(await page.locator('#productForm').isVisible(),true);
  assert.equal(await page.locator('#productsTableBody tr').evaluate(e=>getComputedStyle(e).display),'grid');
  const isolation=await page.evaluate(()=>{const css=document.querySelector('#ms-client-flat-preview'),account=document.querySelector('#accountMenuPanel'),before=getComputedStyle(account).padding;css.sheet.disabled=true;const without=getComputedStyle(account).padding;css.sheet.disabled=false;return before===without;});
  assert(isolation,'Account panel must be untouched by flat preview');checks+=4;
  await page.locator('details[data-ms-flat-disclosure="0"]>summary').click();
  assert.equal(await page.locator('#productForm').isVisible(),false);checks++;
  await page.evaluate(()=>{for(const v of document.querySelectorAll('.page-view'))v.classList.toggle('active',v.id==='page-dashboard');});
  const legacyPages=['dashboard','movimientos','notas','productos','empleados','modulos','configuracion','notificaciones','info','contacto-soporte','guia-uso','catalogo','carta'];
  for(const theme of ['light','dark']){
   await page.evaluate(theme=>{if(theme==='dark')document.documentElement.dataset.mattsystemTheme='dark';else delete document.documentElement.dataset.mattsystemTheme;},theme);
   for(const id of legacyPages){
    const result=await page.evaluate(id=>{const target=document.getElementById('page-'+id);if(!target)return null;for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p===target);const h=target.querySelector('.page-heading');if(!h)return null;const title=h.querySelector('h1'),style=getComputedStyle(h);return {image:style.backgroundImage,ink:title?getComputedStyle(title).color:null,bg:style.backgroundColor};},id);
    if(!result)continue;
    if(id==='dashboard'){assert.equal(result.image,'none','Flat home must not use a greeting card');assert.equal(result.ink,theme==='dark'?'rgb(208, 195, 255)':'rgb(89, 66, 175)');}else{assert.equal(result.image,'none','Legacy gradient in '+id+' '+theme);if(result.ink)assert.equal(result.ink,'rgb(255, 255, 255)',id+' '+theme);}checks++;
    for(const width of [320,390,1440]){
     await page.setViewportSize({width,height:820});
     const layout=await page.evaluate(id=>{const p=document.querySelector('#page-'+id),content=document.querySelector('.page-content');const h=p.querySelector('.page-heading');return {overflow:document.documentElement.scrollWidth-innerWidth,heading:h.getBoundingClientRect().width,height:h.getBoundingClientRect().height,content:content.clientWidth,dock:document.querySelector('#msV1Dock').getBoundingClientRect().top,contentBottom:content.getBoundingClientRect().bottom};},id);
     assert(layout.overflow<=1&&layout.heading<=layout.content+1&&layout.contentBottom<=layout.dock+1,'Legacy layout '+id+' '+theme+' '+width);if(['movimientos','notas','configuracion'].includes(id))assert(layout.height<240,'Oversized header '+id+' '+theme+' '+width+' '+layout.height);checks++;
     if(id==='productos'){
      if(width<=390){
       const compact=await page.locator('#page-productos > .page-heading').evaluate(h=>{const action=h.querySelector('.heading-actions'),summary=action.querySelector('.ms-experience-details:not(.ms-experience-expanded)>summary'),title=h.querySelector('h1');const r=h.getBoundingClientRect(),a=action.getBoundingClientRect(),t=title.getBoundingClientRect();return {height:r.height,actions:a.height,below:a.top>=t.bottom-1,summary:!!summary};});
       assert(compact.height<=160&&compact.actions<=112&&compact.below&&compact.summary,'Availability closed header should not reserve blank vertical space at '+width+' '+theme+' '+JSON.stringify(compact));checks++;
      }
      const share=await page.evaluate(()=>{const el=document.querySelector('#page-productos .page-heading .ms-experience-details>summary');if(!el)return null;const css=getComputedStyle(el);const lum=s=>{const rgb=s.match(/\d+(?:\.\d+)?/g).slice(0,3).map(v=>{const n=Number(v)/255;return n<=.04045?n/12.92:((n+.055)/1.055)**2.4;});return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};const ink=css.webkitTextFillColor||css.color,bg=css.backgroundColor,rect=el.getBoundingClientRect();return {contrast:(Math.max(lum(ink),lum(bg))+.05)/(Math.min(lum(ink),lum(bg))+.05),ink,bg,color:css.color,text:el.textContent.trim(),width:rect.width,height:rect.height,minHeight:css.minHeight};});
      assert.ok(share&&share.contrast>=4.5&&share.bg==='rgb(64, 54, 102)'&&share.color==='rgb(246, 240, 255)'&&share.width>0&&share.minHeight==='44px'&&Math.round(share.height*100)/100>=44&&share.text==='Compartir catálogo','Catalog share action must be readable at '+width+' '+theme+' '+JSON.stringify(share));checks++;
     }

    }
    if(process.env.MS_QA_SCREENSHOTS_DIR&&['movimientos','notas','productos','empleados','configuracion','notificaciones','info','contacto-soporte','guia-uso'].includes(id)){
     const out=process.env.MS_QA_SCREENSHOTS_DIR;fs.mkdirSync(out,{recursive:true});await page.setViewportSize({width:390,height:820});await page.locator('.page-content').evaluate(e=>e.scrollTop=0);await page.waitForTimeout(300);await page.screenshot({path:path.join(out,'cliente-'+id+'-'+theme+'.png')});
    }
   }
  }
  await page.evaluate(()=>{delete document.documentElement.dataset.mattsystemTheme;for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-dashboard');});
  await page.setViewportSize({width:390,height:740});await page.waitForTimeout(100);await page.locator('.page-content').evaluate(el=>el.scrollTop=0);
  const photos=process.env.MS_QA_SCREENSHOTS_DIR;
  if(photos){fs.mkdirSync(photos,{recursive:true});const iconPath=path.join(root,'icons','icon.svg');if(fs.existsSync(iconPath)){const logo='data:image/svg+xml;base64,'+fs.readFileSync(iconPath).toString('base64');await page.locator('#msV1Home img').evaluate((el,logo)=>el.src=logo,logo);}await page.screenshot({path:path.join(photos,'01-inicio.png')});}
  await page.locator('#menuToggle').click();await page.waitForTimeout(300);
  await page.evaluate(()=>document.querySelector('#licensedModulesGrid [data-module-key="inventory"]').hidden=true);await page.waitForTimeout(60);assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="inventory"]').count(),1);await page.evaluate(()=>document.querySelector('#licensedModulesGrid [data-module-key="inventory"]').hidden=false);
  assert.equal(await page.locator('.main-content').evaluate(e=>e.inert),true);
  assert.equal(await page.locator('#sidebar').getAttribute('aria-modal'),'true');
  await page.keyboard.press('Shift+Tab');assert.equal(await page.evaluate(()=>document.activeElement.textContent.trim()),'Salir');
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Cerrar menú');
  assert.equal(await page.locator('#msClientDailyActions .ms-daily-action > svg').count(),2);
  const navState=()=>page.evaluate(()=>{const r=id=>{const x=document.getElementById(id).getBoundingClientRect();return [Math.round(x.top),Math.round(x.bottom)]};const n=document.getElementById('msV1DrawerNav');return {header:r('msV1DrawerHeader'),nav:r('msV1DrawerNav'),footer:r('msV1DrawerFooter'),scroll:n.scrollTop,max:n.scrollHeight-n.clientHeight};});
  assert.equal(await page.locator('#msV1DrawerNav').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key=cash]').evaluate(e=>getComputedStyle(e).color),'rgb(35, 34, 62)');
  await page.evaluate(()=>document.documentElement.dataset.mattsystemTheme='dark');
  assert.equal(await page.locator('#msV1DrawerNav').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(35, 38, 65)');
  assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key=cash]').evaluate(e=>getComputedStyle(e).color),'rgb(245, 243, 255)');
  await page.evaluate(()=>delete document.documentElement.dataset.mattsystemTheme);
  // The slightly wider drawer must keep every control inside its boundaries at narrow and desktop viewport sizes.
  for(const width of [320,360,390,430,520,768,1440]){await page.setViewportSize({width,height:740});await page.waitForFunction(w=>Math.abs(document.querySelector('#sidebar').getBoundingClientRect().width-Math.min(w*.58,300))<1,width);const bounds=await page.evaluate(()=>{const s=document.querySelector('#sidebar'),r=s.getBoundingClientRect();const boxes=[...s.querySelectorAll('#msV1DrawerHeader button,#msV1DrawerNav button,#msV1DrawerFooter button,#msV1DrawerNav h2')];return {width:r.width,overflow:s.scrollWidth-s.clientWidth,navOverflow:document.querySelector('#msV1DrawerNav').scrollWidth-document.querySelector('#msV1DrawerNav').clientWidth,footerOverflow:document.querySelector('#msV1DrawerFooter').scrollWidth-document.querySelector('#msV1DrawerFooter').clientWidth,offenders:boxes.filter(el=>el.getClientRects().length&&(el.getBoundingClientRect().left<r.left-1||el.getBoundingClientRect().right>r.right+1||el.scrollWidth>el.clientWidth+1)).map(el=>el.textContent.trim())};});assert(bounds.width<=width*.58+1&&bounds.overflow<=1&&bounds.navOverflow<=1&&bounds.footerOverflow<=1&&!bounds.offenders.length,JSON.stringify({width,...bounds}));checks++;}
  await page.setViewportSize({width:390,height:740});await page.waitForTimeout(150);
  // Every authorized route is a direct button in a labeled group, never a disclosure.
  const flatStats=await page.evaluate(()=>{const n=document.querySelector('#msV1DrawerNav'),r=n.getBoundingClientRect(),rows=[...n.querySelectorAll('button[data-ms-v1-key]')];return {count:rows.length,visible:rows.filter(b=>b.getBoundingClientRect().top>=r.top&&b.getBoundingClientRect().bottom<=r.bottom+1).length,firstHeight:rows[0].getBoundingClientRect().height,font:parseFloat(getComputedStyle(rows[0]).fontSize),header:document.querySelector('#msV1DrawerHeader').getBoundingClientRect().height,footer:document.querySelector('#msV1DrawerFooter').getBoundingClientRect().height,disclosures:n.querySelectorAll('button[aria-expanded]').length,unique:new Set(rows.map(b=>b.dataset.msV1Key)).size};});
  console.log('Flat drawer 390x740:',flatStats);
  assert(flatStats.count>=25 && flatStats.unique===flatStats.count && flatStats.visible>=9 && flatStats.firstHeight>=38 && flatStats.font>=14 && flatStats.header<=100 && flatStats.footer<=155 && flatStats.disclosures===0,JSON.stringify(flatStats));checks++;
  const groupTitles=await page.locator('#msV1DrawerNav h2').allTextContents();for(const label of ['Principal','Ventas y pedidos','Productos e inventario','Compras y contactos','Finanzas','Negocio y equipo','Cuenta y ayuda'])assert(groupTitles.includes(label),label);
  assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="notificaciones"]').count(),1);
  assert.equal(await page.locator('#msV1Bell').isVisible(),true);
  for(const [key,label] of [['pedidos','Caja de pedidos'],['cash','Caja'],['sales','Ventas'],['inventory','Inventario'],['purchases','Compras'],['suppliers','Proveedores'],['customers','Clientes']]){
   const item=page.locator('#msV1DrawerNav [data-ms-v1-key="'+key+'"]');assert.equal(await item.count(),1);assert.equal(await item.innerText(),label);assert.equal(await item.isVisible(),true);
  }
  if(photos)await page.screenshot({path:path.join(photos,'02-menu-arriba.png')});
  const navTop=await navState();assert(navTop.max>0);assert(navTop.header[1]<=navTop.nav[0]+1&&navTop.nav[1]<=navTop.footer[0]+1&&navTop.footer[1]<=741);checks+=8;
  await page.locator('#msV1DrawerNav').evaluate(n=>n.scrollTop=n.scrollHeight);const navBottom=await navState();
  assert.deepEqual(navBottom.header,navTop.header);assert.deepEqual(navBottom.footer,navTop.footer);assert(navBottom.scroll>0&&Math.abs(navBottom.scroll-navBottom.max)<2);
  const last=await page.locator('#msV1DrawerNav button').last().boundingBox();assert(last.y+last.height<=navBottom.footer[0]+1);
  if(photos)await page.screenshot({path:path.join(photos,'03-menu-abajo.png')});
  await page.locator('#msV1DrawerNav').evaluate(n=>n.scrollTop=0);
  for(const [id,expected] of [['simple','simple'],['intermediate','intermediate'],['complete','complete']]){if(await page.locator('#menuToggle').getAttribute('aria-expanded')==='false')await page.locator('#menuToggle').click();await page.locator('#msV1DrawerFooter [data-version-key="'+id+'"]').click();await page.waitForFunction(v=>document.body.dataset.msExperience===v,expected);await page.waitForFunction(v=>document.querySelector('#msV1DrawerFooter [data-version-key="'+v+'"]').getAttribute('aria-pressed')==='true',id);await page.waitForFunction(()=>!document.querySelector('#msExperienceLevel').disabled);assert.equal(await page.locator('#msV1Context .v1-context-version').textContent(),'Versión '+(['complete','intermediate','simple'].indexOf(id)+1));assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');assert.equal(await page.locator('#msHomeLaunch').isVisible(),true);assert.equal(await page.locator('#msClientDaily').isVisible(),false);assert.equal(await page.locator('#msHomePrimaryActions [data-ms-v1-key],#msHomeLaunch [data-ms-v1-key]').count(),id==='simple'?4:id==='intermediate'?6:10);assert.equal(await page.locator('#msHomePrimaryActions [data-ms-v1-key]').count(),3);assert.equal(await page.locator('#page-dashboard details:visible').count(),0);assert.equal(await page.locator('#msHomeLaunch [data-ms-home-summary]').isVisible(),true);if(photos)await page.screenshot({path:path.join(photos,'nivel-'+id+'.png')});checks++;}
  assert.deepEqual(await page.evaluate(()=>window.fixturePreferenceWrites),['simple','intermediate','complete']);
  await page.locator('#msHomeLaunch [data-ms-home-summary]').click();
  assert.equal(await page.locator('#msHomeLaunch').isVisible(),false);
  assert.equal(await page.locator('#msHomePrimaryActions').isVisible(),false);
  assert.equal(await page.locator('#msHomeBack').isVisible(),true);
  assert.equal(await page.locator('#page-dashboard .summary-grid').isVisible(),true);
  await page.locator('#msHomeBack').click();
  await page.locator('#msHomePrimaryActions [data-ms-v1-key="pedidos"]').click();
  await page.waitForSelector('#page-pedidos',{state:'visible'});
  await page.locator('#msV1Home').click();
  await page.waitForSelector('#msHomeLaunch',{state:'visible'});
  checks+=6;

  // Translation preserves the real greeting name, branch name and numeric onboarding progress.
  const dictFrom=shell.lastIndexOf('rows=')+5,dictTo=shell.indexOf('],dict=',dictFrom)+1;
  const langRows=JSON.parse(shell.slice(dictFrom,dictTo)),dictionary=new Map(langRows.map(r=>[r[0].toLocaleLowerCase('es'),r]));
  const tr=new Function('langs','dict','language','text',shell.slice(shell.lastIndexOf('const translate=text=>'),shell.lastIndexOf('function updateText(root)'))+'return translate(text);');
  const langs=['es','en','pt'];
  assert.equal(tr(langs,dictionary,'en','¡Buenos días, Francisco!'),'Good morning, Francisco!');
  assert.equal(tr(langs,dictionary,'pt','Sucursal activa: Casa central'),'Filial ativa: Casa central');
  assert.equal(tr(langs,dictionary,'en','4 de 6 pasos completados'),'4 of 6 steps completed');
  assert.equal(tr(langs,dictionary,'en','✓ Completar identidad y contacto'),'✓ Complete business identity and contact details');
  assert.equal(tr(langs,dictionary,'es','¡Buenos días, Francisco!'),'¡Buenos días, Francisco!');
  checks+=5;

  await page.keyboard.press('Escape');assert.equal(await page.locator('#menuToggle').getAttribute('aria-expanded'),'false');checks+=9;
  await page.setViewportSize({width:320,height:740});await page.waitForTimeout(100);
  const swipe=async(x,y,dx,dy,target='.page-content')=>page.evaluate(({x,y,dx,dy,target})=>{const e=document.querySelector(target);const touch=(x,y)=>new Touch({identifier:1,target:e,clientX:x,clientY:y});e.dispatchEvent(new TouchEvent('touchstart',{bubbles:true,touches:[touch(x,y)]}));e.dispatchEvent(new TouchEvent('touchmove',{bubbles:true,touches:[touch(x+dx,y+dy)]}));e.dispatchEvent(new TouchEvent('touchend',{bubbles:true,changedTouches:[touch(x+dx,y+dy)]}));},{x,y,dx,dy,target});
  await swipe(30,180,105,4);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),true);
  await swipe(140,180,-110,4,'#msV1DrawerNav [data-ms-v1-key=pedidos]');assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  assert.equal(await page.locator('.main-content').evaluate(e=>e.inert),false);
  await page.waitForTimeout(410);
  await swipe(30,180,10,120);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(4,180,110,1);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(30,180,110,1,'#qaInput');assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  await swipe(100,180,105,4);assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),true);
  await page.keyboard.press('Escape');
  // Use Chromium's native touch input pipeline and real hit-testing, rather than only synthetic DOM events.
  const cdp=await page.context().newCDPSession(page);
  const nativeSwipe=async(x,y,dx,dy)=>{
   const send=(type,touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints});
   await send('touchStart',[{x,y,id:1}]);
   for(let i=1;i<=8;i++){await send('touchMove',[{x:x+dx*i/8,y:y+dy*i/8,id:1}]);await page.waitForTimeout(24);}
   await send('touchEnd',[]);
  };
  await page.locator('.page-content').evaluate(e=>e.scrollTop=0);
  const surface=await page.locator('.page-content').boundingBox();
  await nativeSwipe(95,Math.round(surface.y+110),115,2);
  await page.waitForFunction(()=>document.querySelector('#sidebar').classList.contains('open'));
  // The open class is set before the slide-in animation ends; wait for the actual drawer hit area.
  await page.waitForFunction(()=>Math.abs(document.querySelector('#sidebar').getBoundingClientRect().left)<1);
  const drawerBounds=await page.locator('#msV1DrawerNav').boundingBox();
  await nativeSwipe(Math.round(drawerBounds.x+drawerBounds.width-15),Math.round(drawerBounds.y+70),-110,2);
  await page.waitForFunction(()=>!document.querySelector('#sidebar').classList.contains('open'));
  await page.waitForTimeout(410);
  await nativeSwipe(90,Math.round(surface.y+300),4,-150);
  assert.equal(await page.locator('#sidebar').evaluate(e=>e.classList.contains('open')),false);
  // A real touch fling can keep scrolling after touchEnd. Verify vertical scrolling and let it settle before the next route/scroll preservation test.
  await page.waitForFunction(()=>document.querySelector('.page-content').scrollTop>0);
  await page.evaluate(async()=>{const el=document.querySelector('.page-content');let last=el.scrollTop,stableSince=performance.now(),started=stableSince;while(performance.now()-stableSince<200){await new Promise(requestAnimationFrame);const now=performance.now();if(el.scrollTop!==last){last=el.scrollTop;stableSince=now;}if(now-started>5000)throw new Error('Native vertical scroll did not settle');}});
  await cdp.detach();checks+=10;
  await page.locator('#msV1Dock [data-ms-v1-key="pedidos"]').click();await page.waitForSelector('#page-pedidos',{state:'visible'});
  await page.evaluate(()=>{const p=document.querySelector('#page-pedidos');p.style.minHeight='1300px';const field=document.createElement('input');field.id='qaDraft';p.append(field);field.value='Borrador de pedido';document.querySelector('.page-content').scrollTop=350;});
  await page.locator('#menuToggle').click();await page.locator('#msV1DrawerFooter [data-version-key=simple]').click();
  await page.waitForFunction(()=>document.body.dataset.msExperience==='simple'&&!document.querySelector('#msExperienceLevel').disabled);
  assert.equal(await page.locator('#qaDraft').inputValue(),'Borrador de pedido');
  assert.equal(await page.locator('.page-content').evaluate(e=>e.scrollTop),350);
  await page.evaluate(()=>window.fixtureGuard=false);await page.locator('#msV1Home').click();assert.equal(await page.locator('#page-pedidos').evaluate(e=>e.classList.contains('active')),true);
  await page.evaluate(()=>window.fixtureGuard=true);await page.locator('#msV1Home').click();await page.waitForSelector('#page-dashboard',{state:'visible'});assert.equal(await page.evaluate(()=>window.PanaderiaAuth.user.businessId),'business-qa');checks+=3;
  await page.evaluate(()=>{for(const v of document.querySelectorAll('.page-view'))v.classList.toggle('active',v.id==='page-modulos');const p=document.querySelector('#licensedModulePanel');p.hidden=false;p.classList.add('licensed-module-modal-open');p.setAttribute('aria-modal','true');document.body.classList.add('licensed-module-modal-active');window.dispatchEvent(new Event('panaderia:pagenavigate'));});
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('#licensedModulePanel')).position==='relative'&&!document.querySelector('#licensedModulePanel').hasAttribute('aria-modal'));
  assert.equal(await page.locator('#msV1Dock').isVisible(),true);assert.equal(await page.locator('#licensedModulePanel').getAttribute('aria-modal'),null);checks+=2;
  await page.evaluate(()=>{const p=document.querySelector('#licensedModulePanel');p.hidden=true;p.classList.remove('licensed-module-modal-open');document.body.classList.remove('licensed-module-modal-active');for(const v of document.querySelectorAll('.page-view'))v.classList.toggle('active',v.id==='page-dashboard');});
  await page.evaluate(()=>{const n=document.querySelector('#sidebar .nav-menu'),g=document.querySelector('#licensedModulesGrid');const c=document.createElement('button');c.className='licensed-module-card';c.dataset.moduleKey='products';c.textContent='Productos';g.append(c);const l=document.createElement('button');l.className='nav-link ms-eight-module';l.dataset.clientModule='products';l.textContent='Productos';n.append(l);});
  await page.waitForTimeout(100);assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key=products]').count(),0);assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key=productos]').count(),1);
  await page.evaluate(()=>{window.PanaderiaAuth.user.businessConfig.industry='comercio';window.dispatchEvent(new Event('panaderia:authenticated'));});
  await page.waitForFunction(()=>document.querySelector('#msV1Dock button:nth-child(2)').dataset.msV1Key==='sales');assert.deepEqual((await keys()).slice(0,4),['dashboard','sales','cash','inventory']);assert.deepEqual(await primaryKeys(),['sales','cash','inventory']);checks++;
  // The actual Sales shortcut and brand must return through the normal guard, retaining the tenant.
  await page.locator('#msV1Dock [data-ms-v1-key=sales]').click();
  await page.waitForFunction(()=>!document.querySelector('#page-dashboard').classList.contains('active'));
  await page.evaluate(()=>window.fixtureGuard=false);
  await page.locator('#msV1Home').click();assert.equal(await page.locator('#page-dashboard').evaluate(e=>e.classList.contains('active')),false);
  await page.evaluate(()=>window.fixtureGuard=true);
  await page.locator('#msV1Home').click();await page.waitForSelector('#page-dashboard',{state:'visible'});
  assert.equal(await page.locator('#msV1Home').textContent(),'MATTSYSTEM');
  assert.equal(await page.evaluate(()=>window.PanaderiaAuth.user.businessId),'business-qa');checks+=4;

  for(const [industry,expected,label] of [['panaderias',['dashboard','production','pedidos'],null],['barberias_peluquerias',['dashboard','sales','cash'],'Agenda'],['talleres_mecanicos',['dashboard','sales','cash'],'Órdenes'],['empresas_servicios',['dashboard','sales','cash'],'Agenda']]){
   await page.evaluate(industry=>{window.PanaderiaAuth.user.businessConfig.industry=industry;window.dispatchEvent(new Event('panaderia:authenticated'));},industry);
   await page.waitForFunction(expected=>Array.from(document.querySelectorAll('#msV1Dock button')).slice(0,3).map(x=>x.dataset.msV1Key).join()===expected.join(),expected);
   if(label)await page.waitForFunction(label=>document.querySelector('#msV1Dock [data-ms-v1-key="sales"]').textContent.trim()===label,label);
   assert.deepEqual((await primaryKeys()).slice(0,2),expected.slice(1));if(label)assert.equal(await page.locator('#msHomePrimaryActions [data-ms-v1-key=sales]').textContent(),label);
   assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="cocina"]').count(),0);assert.equal(await page.locator('#msV1DrawerNav [data-ms-v1-key="repartos"]').count(),0);checks+=3;
  }
  await page.evaluate(()=>{window.PanaderiaAuth.user.businessConfig.industry='restaurantes';window.PanaderiaAuth.user.role='employee';document.body.dataset.msOwnerWorkMode='kitchen';for(const el of document.querySelectorAll('#sidebar .nav-menu .nav-link')){el.hidden=el.dataset.pageLink!=='cocina';}});
  await page.waitForFunction(()=>document.querySelector('#msV1Dock').childElementCount===1);assert.deepEqual(await keys(),['cocina']);assert.equal(await page.locator('#msHomePrimaryActions').isVisible(),false);assert.equal(await page.locator('#msV1Bell').isVisible(),false);await page.locator('#menuToggle').click();assert.equal(await page.locator('#msV1DrawerFooter .v1-interface').isVisible(),false);await page.keyboard.press('Escape');checks+=3;
  await page.context().setOffline(true);await page.locator('#msClientOfflineNotice').waitFor({state:'visible'});assert.match(await page.locator('#msClientOfflineNotice').textContent(),/Sin conexión/);assert.equal(await page.locator('#msV1Dock').isVisible(),true);
  await page.context().setOffline(false);await page.locator('#msClientOfflineNotice').waitFor({state:'hidden'});checks+=3;
  await page.evaluate(()=>{window.PanaderiaAuth.user.isPlatformAdmin=true;document.body.classList.add('platform-admin');window.dispatchEvent(new Event('panaderia:authenticated'));});
  await page.waitForFunction(()=>!document.body.hasAttribute('data-ms-v1-shell'));assert.equal(await page.locator('#msV1Dock').isVisible(),false);assert.equal(await page.locator('#msV1Home').isVisible(),false);checks+=2;
  assert.equal(await page.locator('#msAccountInstall').count(),1);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({ok:true,checks,fixture:'actual app markup and CSS; synthetic session and navigation' }));
  // Real access markup; the auth backend is not called by this visual regression.
  const login=await browser.newPage({viewport:{width:1276,height:860}});
  try{
   await login.route('**/*',r=>r.abort());
   const gateMarkup=html.match(/gate\.innerHTML = '(<aside class="ms-v1-intro"[^\n]+)';/)[1];
   const loginMarkup=html.match(/content\.innerHTML = `(<div class="auth-heading"><span>BIENVENIDO[^\n]+)`;/)[1];
   const helpMarkup=html.match(/insertAdjacentHTML\('beforeend','(<div class="mt-2"><button type="button" id="loginForgotAccess"[^\n]+)'\);/)[1];
   await login.setContent('<!doctype html><html class="auth-locked" data-mattsystem-theme="light"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="auth-locked"><div id="authGate" class="auth-gate">'+gateMarkup+'</div></body></html>');
   await login.evaluate(({loginMarkup,helpMarkup,html})=>{const src=new DOMParser().parseFromString(html,'text/html');for(const style of src.body.querySelectorAll('style'))document.head.append(style.cloneNode(true));const access=document.querySelector('#authContent');access.innerHTML=loginMarkup;access.querySelector('.auth-support-actions').insertAdjacentHTML('beforeend',helpMarkup);}, {loginMarkup,helpMarkup,html});
   const loginLogo=path.join(root,'icons','icon.svg');if(fs.existsSync(loginLogo))await login.locator('#authGate img').evaluateAll((imgs,logo)=>imgs.forEach(i=>i.src=logo),'data:image/svg+xml;base64,'+fs.readFileSync(loginLogo).toString('base64'));
   await login.addScriptTag({content:shell});
   assert.equal(await login.locator('#authGate').getAttribute('data-ms-login-palette'),'dark');
   assert.equal(await login.locator('#msLoginInstall').isVisible(),true);
   assert.equal(await login.locator('.auth-card').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(12, 18, 48)');
   assert.match(await login.locator('.auth-card').evaluate(e=>getComputedStyle(e).backgroundImage),/radial-gradient/);assert.equal(await login.locator('.ms-login-main').evaluate(e=>getComputedStyle(e).borderTopWidth),'1px');
   assert.equal(await login.locator('html').getAttribute('data-mattsystem-theme'),'light');
   assert.equal(await login.locator('#authEmail').getAttribute('type'),'email');assert.equal(await login.locator('#authPassword').getAttribute('autocomplete'),'current-password');
   assert(await login.locator('#loginForm #loginForgotAccess').count()===1);assert(!(await login.locator('#loginActivateLicense').isVisible()));assert(await login.locator('#msCreateBusiness').isVisible());assert(await login.locator('#msLoginSubscription').isVisible());
   for(const [width,height] of [[320,568],[360,640],[390,720],[390,820],[768,820],[1276,820],[1440,900]]){
    await login.setViewportSize({width,height});
    const bounds=await login.evaluate(()=>{const gate=document.querySelector('#authGate'),r=gate.getBoundingClientRect(),button=document.querySelector('#authLoginButton').getBoundingClientRect(),forgot=document.querySelector('#loginForgotAccess').getBoundingClientRect(),footer=document.querySelector('.auth-legal-links').getBoundingClientRect();return {overflow:gate.scrollWidth-gate.clientWidth,vertical:gate.scrollHeight-gate.clientHeight,width:r.width,button:button.width,ordered:forgot.bottom<=button.top+1,footer:footer.bottom};});
    assert(bounds.overflow<=1&&bounds.width<=width+1&&bounds.button>200&&bounds.ordered,'Login layout at '+width+': '+JSON.stringify(bounds));assert.equal(await login.locator('.ms-v1-intro').isVisible(),width>840);
    assert.equal(await login.locator('.auth-brand').isVisible(),width<=840,'Brand visibility at '+width);
    if(width<=390)assert(bounds.vertical<=1&&bounds.footer<=height+1,'Single screen '+width+'×'+height+': '+JSON.stringify(bounds));
    if(photos&&[390,1276].includes(width)){await login.screenshot({path:path.join(photos,'login-'+width+'-'+height+'.png')});}
   }
   assert.equal(await login.locator('.mattsystem-appearance select').count(),0);
   assert.equal(await login.locator('[data-ms-login-appearance]').getAttribute('aria-label'),'Cambiar a modo claro');
   await login.locator('#authEmail').fill('prueba@example.invalid');
   await login.locator('#authPassword').fill('Ficticia123');
   await login.setViewportSize({width:320,height:360});
   // Keyboard-sized viewports must preserve the full form width in every language and theme.
   for(const mode of ['dark','light']){
    if(await login.locator('#authGate').getAttribute('data-ms-login-palette')!==mode)await login.locator('[data-ms-login-appearance]').click();
    for(const lang of ['es','en','pt']){
     await login.locator('#msLoginLanguage').selectOption(lang);
     for(const width of [320,390,430]){
      for(const height of [740,360]){
       await login.setViewportSize({width,height});
       await login.locator('#authPassword').focus();
       const sizes=await login.evaluate(()=>{const r=s=>document.querySelector(s).getBoundingClientRect().width;return {content:r('#authContent'),form:r('#loginForm'),email:r('#authEmail'),password:r('#authPassword'),submit:r('#authLoginButton'),overflow:document.querySelector('#authGate').scrollWidth-document.querySelector('#authGate').clientWidth};});
       for(const key of ['form','email','password','submit'])assert(Math.abs(sizes[key]-sizes.content)<=2,'Keyboard width '+mode+' '+lang+' '+width+'×'+height+' '+key+': '+JSON.stringify(sizes));
       assert(sizes.overflow<=1,'Keyboard horizontal overflow: '+JSON.stringify(sizes));
      }
     }
    }
   }
   await login.locator('#msLoginLanguage').selectOption('es');
   await login.locator('[data-ms-login-appearance]').click();
   await login.setViewportSize({width:320,height:360});
   await login.locator('#authLoginButton').scrollIntoViewIfNeeded();assert(await login.locator('#authLoginButton').evaluate(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight}));
   await login.locator('#forgotAccessHelp').evaluate(e=>e.hidden=false);await login.locator('#loginAccessSupport').scrollIntoViewIfNeeded();assert(await login.locator('#loginAccessSupport').isVisible());
   await login.locator('#forgotAccessHelp').evaluate(e=>e.hidden=true);
   await login.setViewportSize({width:390,height:720});
   await login.locator('[data-ms-login-appearance]').click();assert.equal(await login.locator('.auth-card').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(245, 247, 253)');
   assert.match(await login.locator('.auth-card').evaluate(e=>getComputedStyle(e).backgroundImage),/radial-gradient/);if(photos){await login.setViewportSize({width:390,height:820});await login.locator('#authGate').evaluate(e=>e.scrollTop=0);await login.screenshot({path:path.join(photos,'login-390-light.png')});}
   assert.equal(await login.locator('html').getAttribute('data-mattsystem-theme'),'light');
   assert.equal(await login.locator('[data-ms-login-appearance]').getAttribute('aria-label'),'Cambiar a modo oscuro');
   assert.equal(await login.locator('#authEmail').inputValue(),'prueba@example.invalid');
   assert.equal(await login.locator('#authPassword').inputValue(),'Ficticia123');
   await login.waitForFunction(()=>getComputedStyle(document.querySelector('#authPassword')).backgroundColor==='rgb(247, 249, 255)'&&getComputedStyle(document.querySelector('#authPassword')).color==='rgb(32, 40, 67)');
   assert.equal(await login.locator('#authPassword').evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(247, 249, 255)');
   assert.equal(await login.locator('#authPassword').evaluate(e=>getComputedStyle(e).color),'rgb(32, 40, 67)');
   await login.locator('#msLoginLanguage').selectOption('en');assert.equal(await login.locator('#authTitle').innerText(),'Sign in');assert.equal(await login.locator('#msCreateBusiness').innerText(),'Create my business');
   await login.locator('#msLoginLanguage').selectOption('pt');assert.equal(await login.locator('#authTitle').innerText(),'Entrar');
   await login.locator('#msLoginLanguage').selectOption('es');assert.equal(await login.locator('#authTitle').innerText(),'Iniciar sesión');assert.equal(await login.locator('#authPassword').inputValue(),'Ficticia123');

   await login.locator('[data-ms-login-appearance]').click();assert.equal(await login.locator('#authGate').getAttribute('data-ms-login-palette'),'dark');
   const offer=outcome=>login.evaluate(outcome=>{window.installRequests=window.installRequests||0;const e=new Event('beforeinstallprompt',{cancelable:true});e.prompt=async()=>{window.installRequests++;};e.userChoice=Promise.resolve({outcome});window.dispatchEvent(e);},outcome);
   await offer('dismissed');await login.locator('#msLoginInstall').click();await login.waitForFunction(()=>window.installRequests===1&&!document.querySelector('#msLoginInstall').disabled);assert.equal(await login.locator('#msLoginInstall').isVisible(),true);
   await offer('accepted');await login.locator('#msLoginInstall').click();await login.waitForFunction(()=>window.installRequests===2&&document.querySelector('#msLoginInstall').hidden);assert.equal(await login.locator('#msLoginInstall').isVisible(),false);
  }finally{await login.close();}
  await require('./test-client-operations-browser')(browser);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
