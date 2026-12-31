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


  // Validate the shipped localization module with the original account controls and
  // the markup emitted by the V1 dashboard, without any account/network side effects.
  const localized=await browser.newPage({viewport:{width:390,height:740}});
  const localizationErrors=[];localized.on('pageerror',e=>localizationErrors.push(e.message));
  await localized.route('**/*',r=>r.abort());
  await localized.setContent('<!doctype html><html lang="es-PY"><body><header><strong id="breadcrumbCurrent">Inicio</strong></header><section id="msHomeHero"><div class="ms-home-hero-body"><h2>Negocio de prueba</h2><p>¡Buenos días, Francisco!</p><div class="ms-home-hero-meta"><span>Casa central · domingo</span><span class="ms-home-cash">Caja abierta</span></div></div></section><section id="msHomeOverview"><h2>Hoy</h2><select id="msHomePeriod" aria-label="Período"><option value="today">Hoy</option><option value="week">Últimos 7 días</option></select><button class="ms-home-metric" aria-label="Ventas"><span>Ventas</span><strong>Gs. 486.000</strong></button></section><section id="msHomeChart"><h2>Ventas y Gastos</h2><span class="ms-home-period-label">Hoy</span><select id="msHomeChartSource" aria-label="Origen del gráfico"><option value="operational">Ventas y gastos</option><option value="general">Movimientos generales</option></select><div class="ms-home-axis" aria-label="Importes en guaraníes"></div><div class="ms-home-bar" title="Ventas · 2026-12-27: Gs. 486.000" aria-label="Ventas · 2026-12-27: Gs. 486.000"></div><div class="ms-home-zero-note"><span>Sin movimientos en este período</span><button>Ver este mes</button></div></section><section id="msHomeLaunch"><h2>Accesos rápidos</h2><button data-ms-v1-key="pedidos"><span>Pedidos</span></button></section><section id="msClientHomeActivity"><div class="ms-home-section-head"><h2>Actividad reciente</h2><button>Ver todo</button></div><div class="ms-home-activity-list"><strong>PED-0001</strong><span class="ms-home-status">Listo</span></div></section></body></html>');
  await localized.evaluate(html=>{
   const source=new DOMParser().parseFromString(html,'text/html'),account=source.getElementById('accountMenuPanel');
   account.hidden=false;document.body.append(account);document.getElementById('msWorkModeSetting').hidden=false;
  },html);
  const shell=fs.readFileSync(path.join(__dirname,'..','client-shell.js'),'utf8'),from=shell.indexOf('/* MATTSYSTEM interface language preference:'),to=shell.indexOf('// Experimental client-only flat design.',from);
  assert(from>=0&&to>from);
  await localized.addScriptTag({content:shell.slice(from,to)});
  assert.equal(await localized.locator('#msAccountLanguage').isVisible(),false);
  await localized.locator('#msAccountSettings>summary').click();
  const cases=[
   ['en','Home','Quick shortcuts','Sales','Today','Sales and expenses','Recent activity','Cash register open','Work mode','Light','Sign out','Orders','No transactions in this period','Ready','General transactions'],
   ['gn','Ñepyrũ','Jeike pya’e','Ñemu','Ko árape','Ñemu ha gasto','Tembiapo ipyahúva','Káha ojepe’a','Mba’apo modo','Hesakã','Esẽ ne kuentágui','Pedido','Ndaipóri movimiento ko árape','Oĩmbáma','Movimiento opavave'],
   ['pt','Início','Acessos rápidos','Vendas','Hoje','Vendas e despesas','Atividade recente','Caixa aberto','Modo de trabalho','Claro','Sair','Pedidos','Sem movimentações neste período','Pronto','Movimentações gerais'],
   ['es','Inicio','Accesos rápidos','Ventas','Hoy','Ventas y Gastos','Actividad reciente','Caja abierta','Modo de trabajo','Claro','Cerrar sesión','Pedidos','Sin movimientos en este período','Listo','Movimientos generales']
  ];
  const targets=['#breadcrumbCurrent','#msHomeLaunch h2','#msHomeOverview .ms-home-metric span','#msHomePeriod option[value=today]','#msHomeChart h2','#msClientHomeActivity h2','#msHomeHero .ms-home-cash','#msWorkModeSetting>span','#accountMenuPanel [data-mattsystem-appearance] option[value=light]','#logoutTopButton>span','#msHomeLaunch [data-ms-v1-key=pedidos]>span','#msHomeChart .ms-home-zero-note span','#msClientHomeActivity .ms-home-status','#msHomeChartSource option[value=general]'];
  for(const [lang,...expected] of cases){
   await localized.locator('#msAccountLanguage').selectOption(lang);
   const actual=await localized.evaluate(targets=>targets.map(sel=>document.querySelector(sel).textContent.trim()),targets);
   assert.deepEqual(actual,expected,'V1 Home and account language '+lang);
   assert.equal(await localized.locator('#msHomeHero h2').textContent(),'Negocio de prueba');
   assert.equal(await localized.locator('#msHomeOverview .ms-home-metric strong').textContent(),'Gs. 486.000');
   assert.equal(await localized.locator('#msClientHomeActivity .ms-home-activity-list strong').textContent(),'PED-0001');
   assert.equal(await localized.locator('#msHomePeriod').inputValue(),'today');
   assert.equal(await localized.locator('#msHomeChartSource').inputValue(),'operational');
   assert.equal(await localized.locator('#msHomeChart .ms-home-bar').getAttribute('title'),expected[2]+' · 2026-12-27: Gs. 486.000');
  }
  // Real customer subscription, help and support views; only static text may change.
  const legalBefore=await localized.evaluate(html=>{
   const doc=new DOMParser().parseFromString(html,'text/html');
   for(const id of ['page-info','page-contacto-soporte','page-guia-uso','page-productos']){const section=doc.getElementById(id);section.classList.remove('active');document.body.append(section);}
   document.getElementById('licenseCodeInput').value='MTS-ABCD-123456';
   document.getElementById('customModuleName').value='Asunto';
   document.getElementById('customModuleDetails').value='Solicitar activación';
   document.getElementById('supportTicketSubject').value='Cámara';
   document.getElementById('supportTicketMessage').value='Enviar una solicitud';
   document.getElementById('clientSupportTickets').innerHTML='<article><h3>Asunto</h3><p>Enviar una solicitud</p></article>';
   document.getElementById('licenseInfoContent').innerHTML='<article><h3>Consultar renovación</h3><p>Gs. 120.000</p></article>';
   document.getElementById('msLegalAccept').checked=true;
   const share=document.getElementById('copyCatalogLink'),wrap=document.createElement('details');wrap.className='ms-experience-details';const summary=document.createElement('summary');summary.textContent='Compartir catálogo';share.before(wrap);wrap.append(summary,share);
   const portal=document.createElement('article');portal.id='msSubscriptionPortalCard';portal.innerHTML='<h3>Pagos y solicitudes</h3>';document.getElementById('page-info').append(portal);
   return document.querySelector('#licenseActivationPanel label').textContent;
  },html);
  const helpTargets=['#licenseCodePanel h3','#verifyLicenseCodeButton','#customModuleRequestForm label[for="customModuleName"]','#clientSupportTicketForm label[for="supportTicketSubject"]','#clientSupportCenter>.mt-3>h3','#page-guia-uso>article:nth-of-type(2)>h3','#page-guia-uso>article:nth-of-type(2) li:first-child','#msAvailabilityCodeCamera','#page-productos .page-heading .ms-experience-details>summary','#msSubscriptionPortalCard>h3'];
  const helpCases=[
   ['en',['Verify license code','Verify code','Which module or feature do you need?','Subject','Request tracking','1. Access, navigation and saving','Sign in with the email and password assigned to your user account. Do not share your credentials.','Camera','Share catalog','Payments and requests'],'E.g. MTS-XXXX-ABC123'],
   ['gn',['Ehechajey licencia código','Ehechajey código','Mba’e módulo térã función rehepa reikotevẽ?','Mba’e rehegua','Jerure rapykuere','1. Jeike, navegación ha ñongatu','Eike correo ha contraseña oñeme’ẽva nde usuario-pe reheve. Ani embohasa ne credenciales.','Cámara','Embohasa catálogo','Jehepyme’ẽ ha jerure'],'Techapyrã: MTS-XXXX-ABC123'],
   ['pt',['Verificar código de licença','Verificar código','De qual módulo ou função você precisa?','Assunto','Acompanhamento de solicitações','1. Acesso, navegação e salvamento','Entre com o e-mail e a senha atribuídos ao seu usuário. Não compartilhe suas credenciais.','Câmera','Compartilhar catálogo','Pagamentos e solicitações'],'Ex.: MTS-XXXX-ABC123'],
   ['es',['Verificar código de licencia','Verificar código','¿Qué módulo o función necesitás?','Asunto','Seguimiento de solicitudes','1. Acceso, navegación y guardado','Ingresá con el correo y la contraseña asignados a tu usuario. No compartas tus credenciales.','Cámara','Compartir catálogo','Pagos y solicitudes'],'Ej.: MTS-XXXX-ABC123']
  ];
  for(const [lang,want,placeholder] of helpCases){
   await localized.locator('#msAccountLanguage').selectOption(lang);
   const actual=await localized.evaluate(targets=>({text:targets.map(sel=>document.querySelector(sel).textContent.trim()),values:['licenseCodeInput','customModuleName','customModuleDetails','supportTicketSubject','supportTicketMessage'].map(id=>document.getElementById(id).value),record:document.querySelector('#clientSupportTickets h3').textContent,ticket:document.querySelector('#clientSupportTickets p').textContent,plan:document.querySelector('#licenseInfoContent h3').textContent,amount:document.querySelector('#licenseInfoContent p').textContent,legal:document.querySelector('#licenseActivationPanel label').textContent,consent:document.getElementById('msLegalAccept').checked,terms:document.querySelector('#licenseActivationPanel a').getAttribute('href'),placeholder:document.getElementById('licenseCodeInput').placeholder,guideRich:document.querySelector('#page-guia-uso>article:nth-of-type(4) strong')?.textContent}),helpTargets);
   assert.deepEqual(actual.text,want,lang+' customer help labels');
   assert.deepEqual(actual.values,['MTS-ABCD-123456','Asunto','Solicitar activación','Cámara','Enviar una solicitud'],lang+' preserve user inputs');
   assert.deepEqual([actual.record,actual.ticket,actual.plan,actual.amount],['Asunto','Enviar una solicitud','Consultar renovación','Gs. 120.000'],lang+' preserve ticket and license data');
   assert.equal(actual.legal,legalBefore);assert.equal(actual.consent,true);assert.equal(actual.terms,'/terminos');
   assert.equal(actual.placeholder,placeholder);assert.ok(actual.guideRich);
  }
  console.log('PASS customer subscription, support, help and camera labels in four languages; input values, ticket bodies, license data, consent and legal links preserved');
  assert.deepEqual(localizationErrors,[]);
  await localized.close();
  // Exercise the real administrator menu and all nineteen authorized links.
  const adminLocalized=await browser.newPage({viewport:{width:390,height:740}});
  const adminLanguageErrors=[];adminLocalized.on('pageerror',e=>adminLanguageErrors.push(e.message));
  await adminLocalized.route('**/*',r=>r.abort());
  await adminLocalized.setContent('<!doctype html><html lang="es-PY"><body class="platform-admin"></body></html>');
  const adminKeys=['admin-inicio','administracion','admin-centro','admin-panaderias','admin-usuarios','admin-equipo','admin-licencias','admin-cotizador','admin-commercial','admin-contracts','admin-precios','reportes-globales','admin-matt-ai','admin-control','admin-tecnico','admin-notificaciones','admin-support','admin-version-published'];
  await adminLocalized.evaluate(({html,adminKeys})=>{
   const source=new DOMParser().parseFromString(html,'text/html'),sidebar=source.getElementById('sidebar'),panel=source.getElementById('accountMenuPanel');
   for(const link of sidebar.querySelectorAll('.nav-menu [data-page-link]')){
    const allowed=adminKeys.includes(link.dataset.pageLink);
    link.hidden=!allowed;link.classList.remove('d-none');link.setAttribute('aria-hidden',String(!allowed));
   }
   panel.hidden=false;document.body.append(sidebar,panel);
   window.PanaderiaAuth={user:{id:'qa-owner',isPlatformAdmin:true}};
   window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);
  },{html,adminKeys});
  const adminNav=fs.readFileSync(path.join(__dirname,'..','admin-nav.js'),'utf8');
  await adminLocalized.addScriptTag({content:adminNav.slice(0,adminNav.indexOf('/* Owner-only experience:'))});
  await adminLocalized.waitForFunction(()=>document.querySelector('.nav-menu').dataset.adminGrouped==='true');
  await adminLocalized.addScriptTag({content:shell.slice(from,to)});
  assert.equal(await adminLocalized.locator('#msAccountLanguage').isVisible(),false);
  await adminLocalized.locator('#msAccountSettings>summary').click();
  const adminCases=[
   ['en',['Platform management','Sales management','Analytics and control','Support and communication'],['Home','Administrator','Management center','Businesses','Users and permissions','Work team','Subscriptions and licenses','Sales quote calculator','Sales tracking','Contracts','Price list','Statistics','MATT AI','Control center','Technical center','Notifications','Support','Cloud','Legal center']],
   ['gn',['Plataforma ñangareko','Ñemu ñangareko','Análisis ha ñangareko','Pytyvõ ha ñe’ẽmondo'],['Ñepyrũ','Ñangarekoha','Ñangareko renda','Negociokuéra','Poruhára ha ñemoneĩ','Mba’apoha equipo','Suscripción ha lisénsia','Ñemu repy papaha','Ñemu rapykuere','Contrato','Precio catálogo','Estadística','MATT AI','Control renda','Técnico renda','Marandu','Pytyvõ','Araí','Tekojoja renda']],
   ['pt',['Gestão da plataforma','Comercial','Análise e controle','Suporte e comunicação'],['Início','Administrador','Central de gestão','Negócios','Usuários e permissões','Equipe de trabalho','Assinaturas e licenças','Orçamentos comerciais','Acompanhamento de vendas','Contratos','Catálogo de preços','Estatísticas','MATT AI','Central de controle','Central técnica','Notificações','Suporte','Nuvem','Centro jurídico']],
   ['es',['Gestión de plataforma','Comercial','Análisis y control','Soporte y comunicación'],['Inicio','Administrador','Centro de gestión','Negocios','Usuarios y permisos','Equipo de trabajo','Suscripciones y licencias','Cotizador comercial','Seguimiento de ventas','Contratos','Catálogo de precios','Estadísticas','MATT AI','Centro de control','Centro técnico','Notificaciones','Soporte','Nube','Centro legal']]
  ];
  for(const [lang,sections,names] of adminCases){
   await adminLocalized.locator('#msAccountLanguage').selectOption(lang);
   const actual=await adminLocalized.evaluate(adminKeys=>({
    sections:[...document.querySelectorAll('.admin-nav-section-heading')].map(n=>n.textContent.trim()),
    names:[...adminKeys.map(k=>document.querySelector('.nav-menu [data-page-link="'+k+'"]>span').textContent.trim()),document.querySelector('#msLegalNav>span').textContent.trim()],
    hidden:[...document.querySelectorAll('.nav-menu [data-page-link^="admin-equipo-"]')].every(n=>n.hidden)
   }),adminKeys);
   assert.deepEqual(actual.sections,sections,'Administrator section language '+lang);
   assert.deepEqual(actual.names,names,'Administrator link language '+lang);
   assert.equal(actual.hidden,true,'No internal team routes revealed');
  }
  // Exercise the real administrative forms, not only menu links. Static
  // option labels may change, but their submitted values and real names may not.
  await adminLocalized.evaluate(html=>{
   const source=new DOMParser().parseFromString(html,'text/html');
   for(const id of ['admin-inicio','admin-panaderias','admin-licencias','admin-cotizador','admin-contracts','admin-commercial','admin-centro','admin-notificaciones','admin-control']){
    const page=source.getElementById('page-'+id);page.classList.remove('active');document.body.append(page);
   }
   document.getElementById('msHomeName').textContent='Pendiente';
   const fake=document.createElement('div');fake.className='msbd-title';const name=document.createElement('h2');name.textContent='Negocio';fake.append(name);document.getElementById('page-admin-panaderias').append(fake);
   const license=document.getElementById('licenseBusiness');license.add(new Option('Pendiente','business-qa'));license.value='business-qa';
   const target=document.getElementById('adminNotificationTarget');target.add(new Option('Pendiente','business-qa'));target.value='business-qa';
   const setup=document.getElementById('licenseConfigurationTier');setup.value='basic';setup.selectedOptions[0].textContent='Básica — Gs. 250.000';
   document.getElementById('businessStatusFilter').value='attention';
   document.getElementById('quotePaymentType').value='permanent';
   document.getElementById('contract-category').value='monthly';
   document.getElementById('pipelineSource').value='Referido';
   document.getElementById('platformExpenseCategory').value='Dominio';
   document.getElementById('adminFinanceMethod').value='Giro';
  },html);
  const controlCases=[
   ['admin-inicio','Usuarios totales','h2',['Total users','Poruhára opavave','Total de usuários','Usuarios totales']],
   ['admin-panaderias','Requieren atención','#businessStatusFilter option[value="attention"]',['Require attention','Ojehechajey va’erã','Requerem atenção','Requieren atención']],
   ['admin-cotizador','Permanente','#quotePaymentType option[value="permanent"]',['Permanent','Permanente','Permanente','Permanente']],
   ['admin-contracts','Licencia mensual','#contract-category option[value="monthly"]',['Monthly license','Licencia jasy rehegua','Licença mensal','Licencia mensual']],
   ['admin-commercial','Referido','#pipelineSource option[value="Referido"]',['Referral','Recomendación','Indicação','Referido']],
   ['admin-centro','Dominio','#platformExpenseCategory option[value="Dominio"]',['Domain','Dominio','Domínio','Dominio']],
   ['admin-notificaciones','Todas los negocios y sus usuarios','#adminNotificationTarget option[value="all"]',['All businesses and their users','Opa negocio ha iporuhára','Todos os negócios e seus usuários','Todas los negocios y sus usuarios']],
   ['admin-control','Revisar alertas','button[data-admin-go="actividad"]',['Review alerts','Ehecha marandu','Revisar alertas','Revisar alertas']]
  ];
  for(const [index,lang] of ['en','gn','pt','es'].entries()){
   await adminLocalized.locator('#msAccountLanguage').selectOption(lang);
   for(const [id,source,selector,labels] of controlCases){
    await adminLocalized.evaluate(id=>{
     for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-'+id);
     window.dispatchEvent(new Event('panaderia:pagenavigate'));
    },id);
    const root=adminLocalized.locator('#page-'+id);
    await adminLocalized.waitForFunction(({id,selector,want})=>[...document.getElementById('page-'+id).querySelectorAll(selector)].some(n=>n.textContent.trim()===want),{id,selector,want:labels[index]});
    assert.ok(await root.locator(selector).evaluateAll((nodes,want)=>nodes.some(n=>n.textContent.trim()===want),labels[index]),source+' · '+lang);
   }
   await adminLocalized.evaluate(()=>{
    for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-admin-licencias');
    window.dispatchEvent(new Event('panaderia:pagenavigate'));
   });
   const tierLabels=['Basic — Gs. 250.000','Básico — Gs. 250.000','Básica — Gs. 250.000','Básica — Gs. 250.000'];
   await adminLocalized.waitForFunction(want=>document.getElementById('licenseConfigurationTier').selectedOptions[0].textContent.trim()===want,tierLabels[index]);
   const values=await adminLocalized.evaluate(()=>({
    selected:['businessStatusFilter','quotePaymentType','contract-category','pipelineSource','platformExpenseCategory','adminFinanceMethod','licenseBusiness','adminNotificationTarget','licenseConfigurationTier'].map(id=>document.getElementById(id).value),
    names:[document.getElementById('msHomeName').textContent,document.querySelector('.msbd-title h2').textContent,document.getElementById('licenseBusiness').selectedOptions[0].textContent,document.getElementById('adminNotificationTarget').selectedOptions[0].textContent]
   }));
   assert.deepEqual(values.selected,['attention','permanent','monthly','Referido','Dominio','Giro','business-qa','business-qa','basic'],lang+' must preserve exact submitted values');
   assert.deepEqual(values.names,['Pendiente','Negocio','Pendiente','Pendiente'],lang+' must not translate business or person names');
  }
  // A client opened in support mode is not the platform administrator UI.
  await adminLocalized.evaluate(()=>{
   for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-admin-control');
   document.body.classList.add('admin-support-mode');
  });
  await adminLocalized.locator('#msAccountLanguage').selectOption('en');
  assert.equal(await adminLocalized.locator('#page-admin-control button[data-admin-go="actividad"]').first().textContent().then(t=>t.trim()),'Revisar alertas');
  await adminLocalized.evaluate(()=>document.body.classList.remove('admin-support-mode'));
  await adminLocalized.locator('#msAccountLanguage').selectOption('es');
  console.log('PASS administrator form labels, fixed option values, dynamic business/person names, support isolation and Spanish restoration in four languages');
  assert.deepEqual(adminLanguageErrors,[]);
  await adminLocalized.close();
  console.log('PASS all nineteen administrator links and four section headings in Spanish, English, Guarani and Portuguese');

  console.log('PASS four-language V1 Home and account controls, chart tooltips, empty states, canonical values and Spanish restoration');

  assert.deepEqual(errors,[]);console.log('PASS experience browser: roles, three levels, welcome, responsive dialog, hidden permissions and repeat navigation');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
