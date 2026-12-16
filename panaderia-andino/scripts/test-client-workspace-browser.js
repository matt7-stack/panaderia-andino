'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const {applyWorkspaceTheme}=require('../lib/workspace-theme');
const rawHtml=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const html=applyWorkspaceTheme(rawHtml);
assert.equal(applyWorkspaceTheme(html),html,'Theme application must be idempotent');
assert.equal(html.replace(/<style id="ms-workspace-theme">[\s\S]*?<\/style>\n/,''),rawHtml,'Theme must preserve the application shell');
const contrast=(a,b)=>{const lum=h=>h.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
for(const [a,b] of [['#211D36','#F6F5FA'],['#5E5A72','#FFFFFF'],['#FFFFFF','#6246B9'],['#F1F5F9','#29254A'],['#D3CEE5','#29254A'],['#19162F','#B9AAFF'],['#4C3694','#EEE9FF'],['#DCD2FF','#3A315E'],['#F5CA85','#44366C']])assert(contrast(a,b)>=4.5,`Theme contrast ${a} ${b}`);
const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
const script=html.match(/<script id="ms-client-plan-design">([\s\S]*?)<\/script>/)[1];
const pages=['movimientos','notas','productos','empleados','modulos','configuracion','notificaciones','info','contacto-soporte','guia-uso','erp'];
const markers={movimientos:['movementSearch','movementStartDate','movementEndDate','exportMovements','movementsTableBody'],notas:['newInvoiceButton','invoiceSearch','invoicesTableBody','msInvoiceStatusFilter','msInvoiceClearFilters'],productos:['productForm','saveProductButton','productSearch','productsTableBody'],empleados:['addEmployeeButton','payEmployeeButton','employeesTableBody','employeePaymentsTableBody','businessEmployeeCreateForm'],modulos:['licensedModulesGrid','licensedModulePanel','opsSearch'],configuracion:['businessForm','preferencesForm','addPaymentMethod'],notificaciones:['refreshNotificationsButton','notificationsList'],info:['licenseVerifyForm','verifyLicenseCodeButton','requestLicenseActivation'], 'contacto-soporte':['clientSupportTicketForm','refreshClientSupportTickets'], 'guia-uso':['msTourStart'],erp:['erpTabs','erpBranchSelect','erpContent']};
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:1440,height:900}});
  await page.route('**/*',r=>r.abort());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main class="page-content"></main></body></html>');
  const erpMarkup=erp.match(/page\.innerHTML='([^']+)';/)[1];
  await page.evaluate(({html,pages,erpMarkup})=>{
    const source=new DOMParser().parseFromString(html,'text/html');
    for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
    const main=document.querySelector('main');
    for(const key of pages){
      let section=source.getElementById('page-'+key);
      if(key==='erp'){section=document.createElement('section');section.id='page-erp';section.className='page-view';section.innerHTML=erpMarkup;}
      if(!section)throw Error('Missing actual workspace '+key);
      section.classList.remove('active');main.append(section);
    }
    // Existing authorization flags, intentionally retained by the presentation layer.
    window.PanaderiaAuth={user:null};
    const toolbar=document.querySelector('#opsToolbar');toolbar.hidden=false;
    const host=document.querySelector('#licensedModulesGrid');
    for(let i=0;i<4;i++){
      const category=document.createElement('div');category.className='module-category';category.innerHTML='<div class="module-category-heading"><h2>Herramientas</h2><p>Operaciones autorizadas</p></div><div class="module-category-grid"><button type="button" class="licensed-module-card"><span class="licensed-module-card-copy"><strong>Herramienta</strong><small>Detalle</small></span></button><button type="button" class="licensed-module-card" hidden>Sin permiso</button></div>';host.append(category);
    }
    for(const table of main.querySelectorAll('.table-responsive table')){
      const body=table.tBodies[0];if(!body||body.children.length)continue;
      const tr=body.insertRow();for(let i=0;i<(table.tHead?.rows[0]?.cells.length||4);i++){const td=tr.insertCell();td.textContent=i===0?'09/12/2026':'Registro de ejemplo';}
    }
  },{html,pages,erpMarkup});
  await page.addScriptTag({content:script});
  for(const plan of ['basic','professional','enterprise']){
    await page.evaluate(plan=>{window.PanaderiaAuth.user={role:'admin',license:{valid:true,plan}};window.dispatchEvent(new Event('panaderia:authenticated'));},plan);
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
      for(const width of [320,390,768,1440]){
        await page.setViewportSize({width,height:900});
        for(const id of pages){
          await page.evaluate(id=>{for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-'+id);window.scrollTo(0,0);},id);
          const metrics=await page.evaluate(({id,ids})=>{
            const root=document.getElementById('page-'+id),heading=root.querySelector('.page-heading');
            const bounds=heading.getBoundingClientRect();
            const buttons=[...root.querySelectorAll('.page-heading button')].filter(b=>!b.hidden&&b.getBoundingClientRect().width>0);
            const filters=root.querySelector('.filter-bar:has(#movementSearch)');
            return {heading:bounds.width,headingRight:bounds.right,doc:document.documentElement.scrollWidth,viewport:innerWidth,missing:ids.filter(id=>!root.querySelector('#'+id)),buttonHeights:buttons.map(b=>b.getBoundingClientRect().height),filterCols:filters?getComputedStyle(filters).gridTemplateColumns.split(' ').length:null,hiddenControls:[...root.querySelectorAll('[hidden]')].filter(n=>n.id==='supervisorEmployeeAccounts'||n.id==='requestLicenseActivation'||n.id==='licenseActivationPanel'||n.id==='licensedModulePanel'||n.classList.contains('licensed-module-card')).filter(n=>getComputedStyle(n).display!=='none').map(n=>n.id||n.textContent)};
          },{id,ids:markers[id]});
          assert.deepEqual(metrics.missing,[],'Control removed '+id);
          assert(metrics.heading>0&&metrics.headingRight<=width+2,'Heading overflow '+JSON.stringify({plan,theme,width,id,metrics}));
          assert(metrics.doc<=width+2,'Document overflow '+JSON.stringify({plan,theme,width,id,metrics}));
          assert.deepEqual(metrics.hiddenControls,[],'Hidden controls exposed '+id);
          if(width<768)assert(metrics.buttonHeights.every(h=>h>=43&&h<=72),'Touch control height outside compact range '+JSON.stringify({plan,width,id,metrics}));
          if(id==='movimientos'&&width===1440)assert.equal(metrics.filterCols,plan==='basic'?1:3,'Plan-specific filters');
        }
      }
    }
  }

    // Full application shell, actual heading markup, real CSS. Catch the large vertical gaps
    // and stretched controls reported by a signed-in customer, including standalone buttons.
    const headerPage=await browser.newPage({viewport:{width:390,height:850}});
    await headerPage.route('**/*',r=>r.abort());
    await headerPage.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>.d-flex{display:flex!important}.flex-wrap{flex-wrap:wrap!important}.gap-2{gap:.5rem!important}.d-none{display:none!important}</style></head><body></body></html>');
    const headerPages=['dashboard','movimientos','notas','productos','empleados','modulos','notificaciones','info','configuracion','guia-uso','contacto-soporte','novedades'];
    await headerPage.evaluate(({html,headerPages})=>{
      const source=new DOMParser().parseFromString(html,'text/html');
      for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
      const shell=document.createElement('div');shell.className='app-shell';
      shell.append(source.querySelector('.sidebar'));
      const main=document.createElement('main');main.className='main-content';
      main.append(source.querySelector('.topbar.account-topbar'));
      document.body.append(shell);shell.append(main);
      const content=document.createElement('div');content.className='page-content';main.append(content);
      for(const key of headerPages){
        const original=source.getElementById('page-'+key),section=original.cloneNode(false);
        section.classList.remove('active');section.append(original.querySelector('.page-heading').cloneNode(true));
        if(key==='dashboard'){
          const daily=original.querySelector('#msClientDaily').cloneNode(true);daily.hidden=false;
          for(const [label,description] of [['Registrar ingreso','Movimiento general'],['Registrar gasto','Por sucursal'],['Nueva nota','Comprobante interno']]){
            const button=document.createElement('button'),symbol=document.createElement('i'),copy=document.createElement('span'),title=document.createElement('strong'),hint=document.createElement('small');
            button.type='button';button.className='ms-daily-action';symbol.className='bi bi-plus-circle';title.textContent=label;hint.textContent=description;copy.append(title,hint);button.append(symbol,copy);daily.querySelector('#msClientDailyActions').append(button);
          }
          section.append(daily);
        }
        content.append(section);
      }
      const utility=document.getElementById('businessUtilityButton');utility.hidden=false;
      const install=document.createElement('button');install.className='btn btn-bakery';install.textContent='Instalar app (PWA)';document.getElementById('releaseRefresh').after(install);
      document.getElementById('releasePushToggle').textContent='Desactivar notificaciones';
      document.getElementById('topbarCurrentDate').textContent='11/12/2026';
      document.getElementById('monthFilter').value='2026-12';
      window.PanaderiaAuth={user:null};
    },{html,headerPages});
    await headerPage.addScriptTag({content:script});
    assert(await headerPage.locator('.app-shell').isHidden(),'The private shell must start locked in the visual fixture');
    for(const plan of ['basic','professional','enterprise',null]){
      await headerPage.evaluate(plan=>{window.PanaderiaAuth.user={role:'admin',license:{valid:true,isTrial:true,plan,modules:['dashboard','movements','invoices','products','employees']}};document.documentElement.setAttribute('data-ms-authenticated','true');window.dispatchEvent(new Event('panaderia:authenticated'));},plan);
      for(const theme of ['light','dark']){
        await headerPage.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
        for(const width of [320,360,390,430,768,1440]){
          await headerPage.setViewportSize({width,height:850});
          for(const id of headerPages){
            const m=await headerPage.evaluate(id=>{
              for(const section of document.querySelectorAll('.page-view'))section.classList.toggle('active',section.id==='page-'+id);
              const root=document.getElementById('page-'+id),h=root.querySelector('.page-heading'),r=h.getBoundingClientRect();
              const title=h.querySelector('h1'),sub=h.querySelector('.page-subtitle'),copy=title.parentElement;
              const shown=el=>!el.hidden&&getComputedStyle(el).display!=='none'&&el.getBoundingClientRect().width>0;
              const buttons=[...h.querySelectorAll('button,a.btn')].filter(shown).map(el=>{const b=el.getBoundingClientRect();return {h:b.height,t:b.top,b:b.bottom,l:b.left,r:b.right};});
              const contentBottom=Math.max(title.getBoundingClientRect().bottom,sub?.getBoundingClientRect().bottom||0);
              const copyBottom=copy.getBoundingClientRect().bottom;
              const lastBottom=Math.max(contentBottom,...buttons.map(b=>b.b));
              return {headingHeight:r.height,headingRight:r.right,copyGap:copyBottom-contentBottom,bottomGap:r.bottom-lastBottom,buttons,background:getComputedStyle(h).backgroundImage,titleColor:getComputedStyle(title).color,brandAccent:getComputedStyle(document.documentElement).getPropertyValue('--ms-brand-button').trim(),overflow:document.documentElement.scrollWidth-innerWidth};
            },id);
            const detail=JSON.stringify({plan,theme,width,id,m});
            assert(m.headingHeight>0&&m.headingHeight<=265,'Oversized heading '+detail);
            assert(m.copyGap<=12&&m.bottomGap<=26,'Empty heading space '+detail);
            assert(m.buttons.every(b=>b.h>=43&&b.h<=72&&b.r<=m.headingRight+1),'Oversized or overflowing button '+detail);
            assert(m.headingRight<=width+2&&m.overflow<=2,'Horizontal overflow '+detail);
            assert.match(m.background,/linear-gradient/,'Missing corporate header '+detail);
            assert.equal(m.titleColor,'rgb(241, 245, 249)','Unreadable header '+detail);
            assert.equal(m.brandAccent,theme==='light'?'#6246B9':'#B9AAFF','Workspace theme '+detail);
            if(id==='dashboard'){
              const d=await headerPage.evaluate(()=>{
                const help=document.getElementById('msClientDailyHelp');
                const hb=help.getBoundingClientRect(),parent=help.closest('.ms-daily-head').getBoundingClientRect(),month=document.getElementById('monthFilter'),mb=month.getBoundingClientRect(),mp=month.parentElement.getBoundingClientRect();
                const actions=[...document.querySelectorAll('#msClientDailyActions .ms-daily-action')].map(el=>{const r=el.getBoundingClientRect(),i=el.firstElementChild.getBoundingClientRect(),copy=el.lastElementChild.getBoundingClientRect();return {height:r.height,left:i.left-r.left,textGap:copy.left-i.right,justify:getComputedStyle(el).justifyContent};});
                return {helpHeight:hb.height,helpWidth:hb.width,helpRight:hb.right,parentRight:parent.right,whiteSpace:getComputedStyle(help).whiteSpace,monthWidth:mb.width,monthRight:mb.right,monthContainerRight:mp.right,monthValue:month.value,actions};
              });
              const dd=JSON.stringify({plan,theme,width,d});
              assert(d.helpHeight>=43&&d.helpHeight<=60&&d.helpWidth>=85&&d.helpRight<=d.parentRight+1&&d.whiteSpace==='nowrap','Dashboard search label '+dd);
              assert(d.monthWidth>=160&&d.monthRight<=d.monthContainerRight+1&&d.monthValue==='2026-12','Month control truncated '+dd);
              assert(d.actions.length===3&&d.actions.every(a=>a.height>=57&&a.height<=95&&a.left>=5&&a.left<=20&&a.textGap>=4&&a.textGap<=18&&['flex-start','start','flow-start'].includes(a.justify)),'Daily shortcuts alignment '+dd);
            }
          }
        }
      }
    }
    await headerPage.close();
    console.log('PASS compact client headers: all 12 sections, four trial/plan cases, six viewports, light/dark, bounded control heights and no blank space');

    // Render the real licensed navigation and cards against deliberately stale configuration.
    await page.evaluate(html=>{
      const source=new DOMParser().parseFromString(html,'text/html');
      const nav=source.querySelector('.nav-menu');document.body.append(nav);
      const erpNav=document.createElement('a');erpNav.dataset.pageLink='erp';erpNav.className='nav-link';nav.append(erpNav);
      window.PanaderiaAuth.user={id:'trial-qa',businessId:'business-qa',role:'admin',license:{valid:true,isTrial:true,plan:'basic',code:'synthetic',modules:['dashboard','movements','products']},businessConfig:{modules:['dashboard','movements','products','employees','inventory','sales','delivery'],licensedModules:['sales','inventory']}};
      window.dispatchEvent(new Event('panaderia:authenticated'));
      for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-modulos');
      const start=html.indexOf('  const BUSINESS_MODULE_META={'),end=html.indexOf('  // BEGIN ADMIN_HOME:',start);
      if(start<0||end<start)throw Error('Licensed module renderer missing');
      const helpers='const $=s=>document.querySelector(s),$$=s=>Array.from(document.querySelectorAll(s));function setText(s,v){const e=$(s);if(e)e.textContent=v;}function notify(m){window.lastDenied=m;}function pageNavigate(){}';
      // Execute the actual application functions, with only external navigation and toast mocked.
      (new Function(helpers+String.fromCharCode(10)+html.slice(start,end)))();
      window.MattsystemRefreshLicensedModules();
    },html);
    const trialCards=()=>page.locator('#licensedModulesGrid [data-module-key]').evaluateAll(nodes=>nodes.map(n=>n.dataset.moduleKey).sort());
    assert.deepEqual(await trialCards(),['movements','products']);
    // Regression: the production navigation calls the assistance banner after applying license visibility.
    await page.evaluate(html=>{
      const start=html.indexOf('  function updateAdminSupportBanner() {');
      const end=html.indexOf('  let supportOpening=false;',start);
      if(start<0||end<start)throw Error('Assistance banner function missing');
      const banner=document.createElement('div');banner.id='adminSupportBanner';document.body.append(banner);
      const helpers='const $=s=>document.querySelector(s);const cloudBusinesses=[],cloudReady=false;function setText(){}';
      (new Function(helpers+String.fromCharCode(10)+html.slice(start,end)+';updateAdminSupportBanner();'))();
    },html);
    for(const key of ['dashboard','movimientos','productos','modulos'])assert.equal(await page.locator('.nav-menu [data-page-link="'+key+'"]').evaluate(el=>el.hidden),false);
    for(const key of ['notas','empleados','erp'])assert.equal(await page.locator('.nav-menu [data-page-link="'+key+'"]').evaluate(el=>el.hidden),true);
    await page.evaluate(()=>{
      window.dispatchEvent(new CustomEvent('panaderia:business-addons-ready',{detail:{userId:'trial-qa',businessId:'business-qa',licenseCode:'synthetic',modules:['receivables']}}));
      window.MattsystemOpenLicensedModule('inventory');
    });
    assert.deepEqual(await trialCards(),['movements','products']);
    assert.match(await page.evaluate(()=>window.lastDenied),/no está habilitado/);
    assert.equal(await page.locator('#licensedModulePanel').evaluate(el=>el.hidden),true);
    const tones=await page.locator('#licensedModulesGrid .module-category').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).getPropertyValue('--ops-accent').trim()));
    assert.equal(new Set(tones).size,2,'Distinct category colors');
    await page.locator('#opsSearch').fill('imposible-de-encontrar');
    assert.equal(await page.locator('#licensedModulesGrid .licensed-module-card:not([hidden])').count(),0);
    for(const group of await page.locator('#licensedModulesGrid .module-category').all())assert.equal(await group.evaluate(n=>getComputedStyle(n).display),'none');
    await page.locator('#opsSearch').fill('');
    await page.evaluate(()=>{window.PanaderiaAuth.user={...window.PanaderiaAuth.user,role:'supervisor',permissions:{'products.view':true}};window.dispatchEvent(new Event('panaderia:authenticated'));});
    assert.deepEqual(await trialCards(),['products']);
    await page.evaluate(()=>{window.PanaderiaAuth.user={...window.PanaderiaAuth.user,role:'admin',license:{valid:true,isTrial:true,plan:'basic',modules:['dashboard']}};window.dispatchEvent(new Event('panaderia:authenticated'));});
    assert.deepEqual(await trialCards(),[]);
    assert.equal(await page.locator('#businessToolsNav').evaluate(el=>el.hidden),true);
    // Header and brand must work even if an active trial lacks a recognized plan identifier.
    await page.evaluate(html=>{
      const source=new DOMParser().parseFromString(html,'text/html');
      document.body.prepend(source.querySelector('.topbar.account-topbar'));
      document.querySelector('#topbarCurrentDate').textContent='11/12/2026';
      window.PanaderiaAuth.user={...window.PanaderiaAuth.user,license:{valid:true,isTrial:true,modules:['dashboard']}};
      window.dispatchEvent(new Event('panaderia:authenticated'));
    },html);
    assert.equal(await page.evaluate(()=>document.body.dataset.msClientSession),'true');
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900});
      const bounds=await page.evaluate(()=>{
        const date=document.querySelector('#topbarCurrentDate'),account=document.querySelector('#accountMenuToggle');
        const a=date.getBoundingClientRect(),b=account.getBoundingClientRect();
        return {date:a.width,account:b.width,delta:Math.abs((a.top+a.bottom-b.top-b.bottom)/2),right:b.right,viewport:innerWidth,visible:getComputedStyle(account.querySelector('.account-trigger-label')).display};
      });
      assert(bounds.date>0&&bounds.account>0&&bounds.delta<=3&&bounds.right<=width+2,'Date/account alignment '+JSON.stringify(bounds));
      assert.notEqual(bounds.visible,'none','Account label missing');
    }
    await page.evaluate(()=>document.querySelector('.topbar.account-topbar').remove());
    await page.evaluate(()=>document.querySelector('.nav-menu').remove());
    console.log('PASS trial navigation: active license only, staff permissions, no stale addon, hidden categories, colored cards');

    // Exercise the real analytics pane, with a simulated authenticated report.
    const analyticsPage=await browser.newPage({viewport:{width:390,height:850},acceptDownloads:true});
    const analyticsErrors=[];analyticsPage.on('pageerror',e=>analyticsErrors.push(e.message));
    await analyticsPage.setContent('<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:12px;font:14px system-ui}.d-flex{display:flex}.flex-wrap{flex-wrap:wrap}.flex-grow-1{flex-grow:1}.gap-2{gap:8px}.row{display:flex;flex-wrap:wrap;gap:8px}.col-12{flex:1 1 100%;min-width:0}.form-control{width:100%;min-width:0}.btn{max-width:100%}.ms-catalog-metrics{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.ms-catalog-metric{padding:8px;border:1px solid #888}.ms-catalog-metric small{display:block}.border{border:1px solid #aaa}.p-3{padding:12px}.text-muted{color:#666}.progress{background:#ddd}.progress-bar{height:100%;background:#12946a}@media(min-width:1200px){.col-xl-6{flex:1 1 45%}.ms-catalog-metrics{grid-template-columns:repeat(4,minmax(0,1fr))}}</style><body><main id="analytics"></main></body></html>');
    const startAnalytics=erp.indexOf('  function catalogAnalyticsDate('),endAnalytics=erp.indexOf('  function setCatalogWorkspaceStep',startAnalytics);
    assert(startAnalytics>=0&&endAnalytics>startAnalytics);
    await analyticsPage.addScriptTag({content:`let scope='business-a',owner=true; const user=()=>({businessConfig:{industry:'barberias_peluquerias'}}),canConfigureCatalog=()=>owner,catalogPageActive=()=>true,erpScope=()=>scope,money=n=>'Gs. '+n.toLocaleString('es-PY'),catalogWorkspaceGuide=()=>['Barbería / peluquería'],esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'); let apiCalls=0;window.PanaderiaAuth={api:async()=>{apiCalls++;return {daily:[{day:'2026-12-15',event_type:'visit',total:15},{day:'2026-12-15',event_type:'whatsapp_click',total:3}],products:[{product_key:'a',views:5,cart_adds:2}],orders:{received:2},sales:{completed:1,total:20000}}}};`+erp.slice(startAnalytics,endAnalytics)+`const pane=catalogAnalyticsPane({products:[{id:'a',name:'Corte clásico',category:'Cortes'}],profile:{salesMode:'whatsapp'}});document.getElementById('analytics').append(pane);loadCatalogAnalytics(pane);window.analyticsTest={pane,owner:value=>owner=value,scope:value=>scope=value,calls:()=>apiCalls};`});
    await analyticsPage.getByText('Período consultado:',{exact:false}).waitFor();
    assert(await analyticsPage.getByText('Consultas de servicios y productos',{exact:true}).isVisible());
    assert(await analyticsPage.getByText('Categorías más consultadas',{exact:true}).isVisible());
    for(const width of [320,390,768,1440]){
      await analyticsPage.setViewportSize({width,height:850});
      const w=await analyticsPage.evaluate(()=>document.documentElement.scrollWidth);
      assert(w<=width+2,'Analytics horizontal overflow '+width+' '+w);
    }
    const download=analyticsPage.waitForEvent('download');
    await analyticsPage.getByRole('button',{name:'Exportar CSV'}).click();
    assert((await download).suggestedFilename().startsWith('mattsystem-catalogo-'));
    await analyticsPage.locator('#catalogAnalyticsFrom').evaluate(e=>{e.value='2026-12-13';e.dispatchEvent(new Event('change'));});
    assert(await analyticsPage.getByRole('button',{name:'Exportar CSV'}).isDisabled());
    await analyticsPage.locator('[data-analytics-period="30"]').click();
    await analyticsPage.getByText('Período consultado:',{exact:false}).waitFor();
    const calls=await analyticsPage.evaluate(()=>window.analyticsTest.calls());
    await analyticsPage.evaluate(()=>window.analyticsTest.owner(false));
    await analyticsPage.locator('[data-analytics-period="7"]').click();
    assert.equal(await analyticsPage.evaluate(()=>window.analyticsTest.calls()),calls);
    assert(await analyticsPage.getByRole('button',{name:'Exportar CSV'}).isDisabled());
    assert.deepEqual(analyticsErrors,[]);
    await analyticsPage.close();
    console.log('PASS catalog analytics: rubro-specific labels, grouped categories, CSV, viewport sizes and owner guard');

    // The same controls are moved, not duplicated, when a licensed tool opens.
    await page.evaluate(()=>{
      const src=document.querySelector('#page-movimientos'),dst=document.querySelector('#licensedModuleContent');
      for(const p of document.querySelectorAll('.page-view'))p.classList.toggle('active',p.id==='page-modulos');
      while(src.firstChild)dst.append(src.firstChild);
      document.querySelector('#licensedModulePanel').hidden=false;
      document.body.classList.add('licensed-module-modal-active');
    });
    assert.equal(await page.locator('#licensedModuleContent #movementSearch').count(),1);
    assert.equal(await page.locator('#movementSearch').count(),1);
    await page.evaluate(()=>{window.PanaderiaAuth.user={isPlatformAdmin:true,license:{valid:true,plan:'enterprise'}};document.body.classList.add('platform-admin');window.dispatchEvent(new Event('panaderia:authenticated'));});
    assert.equal(await page.evaluate(()=>document.body.dataset.msClientPlan),undefined);
    assert.deepEqual(errors,[]);
    console.log('PASS client workspaces: 11 sections, 3 plans, 4 viewport sizes, 2 themes, preserved controls, hidden state and module mounting');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
