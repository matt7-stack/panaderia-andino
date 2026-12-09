'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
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
          if(width<768)assert(metrics.buttonHeights.every(h=>h>=43),'Touch control too small '+JSON.stringify({plan,width,id,metrics}));
          if(id==='movimientos'&&width===1440)assert.equal(metrics.filterCols,plan==='basic'?1:3,'Plan-specific filters');
        }
      }
    }
  }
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
