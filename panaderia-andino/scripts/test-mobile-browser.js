#!/usr/bin/env node
'use strict';
// Browser checks for mobile readability. Uses actual MATTSYSTEM CSS and synthetic
// markup; no authentication credentials, network services or customer data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const html = fs.readFileSync(path.join(__dirname, '..', 'app.bundle.html'), 'utf8');
const head = html.slice(0, html.indexOf('</head>')); // Exclude printable-document CSS strings in inline application scripts.
const styles = Array.from(head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi), match => match[0]).join('\n');
assert.match(styles, /mattsystem-mobile-readable-v54/);

// Synthetic authenticated dashboard: preserve the real first-paint guard in imported CSS.
const pageMarkup = `<!doctype html><html lang="es" data-ms-authenticated="true"><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0}.row{display:flex;flex-wrap:wrap}.row>.col-6{flex:0 0 50%;max-width:50%}@media(min-width:992px){.row>.col-lg-4{flex:0 0 33.333%;max-width:33.333%}}</style>
${styles}</head><body class="platform-admin"><div class="app-shell">
<aside class="sidebar" id="sidebar"><nav class="nav-menu"><a class="nav-link" href="#administracion">Administración</a><a class="nav-link" href="#admin-licencias">Licencias</a><a class="nav-link" href="#admin-support">Soporte</a><a class="nav-link" href="#salud-sistema">Panel de salud</a></nav></aside>
<main class="main-content"><header class="topbar">
<button class="mobile-menu-button" id="menuToggle">Menú</button>
<div class="breadcrumb-label"><strong>Licencias y configuración</strong></div>
<div class="topbar-actions"><span class="topbar-current-date">03 dic 2026</span></div>
</header><div class="page-content"><section class="page-view active" id="page-admin-licencias">
<div class="page-heading"><h1>Administración de licencias</h1></div>
<div class="summary-grid"><article class="summary-card"><p class="summary-label">Usuarios activos</p><h2>120</h2></article><article class="summary-card"><p class="summary-label">Balance mensual</p><h2>Gs. 1.200.000</h2></article></div>
<article class="panel"><div class="panel-heading"><h3>Registrar licencia</h3><p>Completá las condiciones de tu licencia.</p></div>
<form class="settings-form" id="licenseCreateForm"><div class="row license-create-grid">
<div class="col-6 col-lg-4"><label class="form-label" for="business">Negocio</label><select id="business" class="form-select"><option>Seleccionar negocio</option></select></div>
<div class="col-6 col-lg-4"><label class="form-label" for="plan">Plan</label><select id="plan" class="form-select"><option>Básica</option></select></div>
<div class="col-6 col-lg-4"><label class="form-label" for="monthly">Cuota mensual</label><input id="monthly" class="form-control" value="120000"></div>
</div><div class="form-actions"><button type="button" class="btn btn-bakery">Guardar licencia</button></div></form></article>
<article class="panel"><div class="panel-heading"><h3>Licencias existentes</h3></div>
<div class="table-responsive"><table class="table"><thead><tr><th>Negocio</th><th>Licencia</th><th>Estado</th><th>Vencimiento</th><th>Acciones</th></tr></thead><tbody><tr><td>Negocio de ejemplo</td><td>Empresarial</td><td>Activa</td><td>2027-12-03</td><td><button class="btn">Gestionar</button></td></tr></tbody></table></div></article>
</section></div></main></div></body></html>`;

(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  let checks = 0;
  try {
    const page = await browser.newPage();
    for (const width of [320,375,390,430,575,767,768,1024]) {
      await page.setViewportSize({width,height:850});
      await page.setContent(pageMarkup);
      const metrics = await page.evaluate(() => {
        const style = selector => getComputedStyle(document.querySelector(selector));
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const columns = [...document.querySelectorAll('#licenseCreateForm .license-create-grid > div')].map(el => el.getBoundingClientRect());
        const wrapper = document.querySelector('.table-responsive');
        return {
          viewport:innerWidth,
          horizontalOverflow:document.documentElement.scrollWidth - innerWidth,
          bodyFont:parseFloat(style('body').fontSize),
          inputFont:parseFloat(style('#monthly').fontSize),
          inputHeight:rect('#monthly').height,
          buttonFont:parseFloat(style('.form-actions .btn').fontSize),
          buttonHeight:rect('.form-actions .btn').height,
          headingFont:parseFloat(style('.page-heading h1').fontSize),
          labelFont:parseFloat(style('.form-label').fontSize),
          summaryCols:style('.summary-grid').gridTemplateColumns.split(' ').length,
          columnsSameRow:columns[0].top === columns[1].top,
          columnWidths:columns.map(c=>c.width),
          wrapperWidth:wrapper.clientWidth,
          wrapperScrollWidth:wrapper.scrollWidth,
          overflowCandidates:[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right>innerWidth+2&&getComputedStyle(el).position!=='fixed';}).slice(0,12).map(el=>({tag:el.tagName,cls:el.className,id:el.id,right:Math.round(el.getBoundingClientRect().right),scroll:el.scrollWidth,client:el.clientWidth})),
          offenders: [...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.right > innerWidth+2 && r.width>0 && getComputedStyle(el).position !== 'fixed' && !el.closest('.table-responsive');}).slice(0,12).map(el=>({element:el.tagName,selector:el.id||String(el.className||'').slice(0,70),right:Math.round(el.getBoundingClientRect().right),width:Math.round(el.getBoundingClientRect().width)}))
        };
      });
      assert(metrics.horizontalOverflow <= 2, `Page overflows viewport ${width}px: ${JSON.stringify(metrics)}`);
      assert(metrics.headingFont >= 19, `Heading too small at ${width}px`);
      if(width <= 767) {
        assert(metrics.bodyFont >= 14, `Body too small at ${width}px`);
        assert(metrics.inputFont >= 16, `Input triggers browser zoom at ${width}px`);
        assert(metrics.inputHeight >= 44, `Input touch size too small at ${width}px`);
        // Allow only 0.001 CSS px of DOMRect floating-point noise (nominal 44px).
        assert(metrics.buttonFont >= 13 && metrics.buttonHeight >= 44 - 0.001, `Button unreadable at ${width}px: ${JSON.stringify({font:metrics.buttonFont,height:metrics.buttonHeight})}`);
        assert(metrics.labelFont >= 13, `Label too small at ${width}px`);
        if(width <= 575) assert(metrics.wrapperScrollWidth > metrics.wrapperWidth, `Table not independently scrollable at ${width}px`);
      }
      if(width <= 575) {
        assert(!metrics.columnsSameRow, `License form should be one column at ${width}px`);
        assert(metrics.summaryCols === 1, `Summary should be one column at ${width}px`);
      }
      checks++;
      console.log('PASS mobile/tablet',width+'px',JSON.stringify(metrics));
    }
    await page.setViewportSize({width:390,height:844});
    await page.setContent(pageMarkup);
    await page.evaluate(()=>document.body.classList.remove('platform-admin'));
    const client = await page.evaluate(()=>({
      display:getComputedStyle(document.querySelector('#menuToggle')).display,
      navOverflow:getComputedStyle(document.querySelector('.sidebar .nav-menu')).overflowX,
      scrollWidth:document.documentElement.scrollWidth
    }));
    assert.equal(client.display,'none','Customer should keep the existing horizontal navigation rather than a dead menu button');
    assert(client.scrollWidth <= 392,'Customer mobile shell should not overflow');
    checks++;
    console.log('PASS client mobile navigation',JSON.stringify(client));
    console.log(JSON.stringify({ok:true,checks,environment:'local synthetic browser fixture, original application CSS'},null,2));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Exercise the exact business form and submit handler from the released HTML.
// Mock only the external API, never create a real business or license.
(async () => {
  const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  try {
    const startMarker="} else if (mode === 'business') {";
    const endMarker="} else if (mode === 'business-config') {";
    const start=html.indexOf(startMarker),end=html.indexOf(endMarker,start+startMarker.length);
    assert(start>=0&&end>start,'Business wizard source must be present');
    const body=html.slice(start+startMarker.length,end);
    const submitMarker="} else if (simpleModalMode === 'business') {";
    const ss=html.indexOf(submitMarker),se=html.indexOf("} else if (simpleModalMode === 'category') {",ss);
    assert(ss>=0&&se>ss,'Business submit handler must be present');
    const submit=html.slice(ss+submitMarker.length,se);
    const page=await browser.newPage({viewport:{width:390,height:844}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="platform-admin" style="margin:0"><div id="simpleModal" class="modal show business-wizard-modal" style="display:block;position:fixed"><div class="modal-dialog modal-lg modal-dialog-scrollable"><div class="modal-content bakery-modal"><div class="modal-header"><h2 id="simpleModalTitle" class="modal-title"></h2></div><form id="simpleForm"><div class="modal-body" id="simpleModalFields"></div><div class="modal-footer"><button type="button">Cancelar</button><button type="submit">Guardar</button></div></form></div></div></div></body></html>');
    await page.addScriptTag({path:path.join(__dirname,'..','addon-recommendations.js')});
    await page.evaluate(({body,submit})=>{
      const base=['dashboard','movements','invoices','products','sales','inventory','cash'];
      const modules=[...base,'customers','suppliers','purchases','recipes','production','reports','employees','users','branches','delivery','receivables','product_scanner','thermal_printing','satisfaction_surveys'].map(key=>({module_key:key,title:key,active:true,implemented:true,commercial_mode:['branches','delivery','receivables','product_scanner','thermal_printing','satisfaction_surveys'].includes(key)?'addon':'core',setup_price:key==='branches'?250000:150000,monthly_price:key==='branches'?40000:25000}));
      const plans=[
        {plan_key:'basic',display_name:'Básica',modules:base,setup_amount:1200000,monthly_amount:120000,configuration_amount:250000,annual_discount_percent:15,permanent_price:4800000,module_prices:{}},
        {plan_key:'professional',display_name:'Profesional',modules:[...base,'reports','employees','users'],setup_amount:1500000,monthly_amount:200000,configuration_amount:400000,module_prices:{}},
        {plan_key:'enterprise',display_name:'Empresa',modules:modules.filter(m=>m.commercial_mode==='core').map(m=>m.module_key),setup_amount:2000000,monthly_amount:320000,configuration_amount:600000,module_prices:{}}
      ];
      window.qaCalls=[];window.qaNotices=[];
      window.PanaderiaAuth={user:{isPlatformAdmin:true},api:async(path,opts)=>{
        if(path==='/api/admin/price-catalog')return{plans,modules};
        if(path==='/api/admin/module-catalog')return{modules};
        if(path==='/api/admin/license-settings')return{settings:{trialEnabled:true,trialDays:7,deviceLimit:3}};
        if(path==='/api/admin/releases')return{releases:[]};
        if(path==='/api/admin/businesses'&&!opts)return{businesses:[{name:'Negocio QA existente',ruc:'12345-6'}]};
        if(path==='/api/admin/businesses'){const payload=JSON.parse(opts.body);window.qaCalls.push(payload);return payload.activationMode==='commercial'?{license:{id:'synthetic'}}:payload.activationMode==='trial'?{trialLicense:{trialDays:7}}:{};}
        throw Error('Unexpected mock endpoint '+path);
      }};
      const $=selector=>document.querySelector(selector);
      const setText=(selector,value)=>{$(selector).textContent=value;};
      const notify=message=>window.qaNotices.push(message);
      const simpleModalMode='business',fields=$('#simpleModalFields');
      let unavailableModules=new Set();
      new Function('fields','setText','notify','simpleModalMode','unavailableModules',body)(fields,setText,notify,simpleModalMode,unavailableModules);
      const simpleModal={hide(){}},refreshCloudBusinesses=async()=>{};
      const submitHandler=new Function('$','notify','simpleModal','refreshCloudBusinesses','name','return (async()=>{'+submit+'})();');
      window.qaSubmit=()=>submitHandler($,notify,simpleModal,refreshCloudBusinesses,$('#simpleName').value);
    },{body,submit});
    await page.waitForFunction(()=>document.querySelector('#businessLicensePricingSummary')?.textContent.includes('Total mensual'));
    assert.equal(await page.locator('#simpleModalTitle').textContent(),'Crear negocio y contratar licencia');
    assert.equal(await page.locator('#businessWizardProgress').textContent(),'Paso 1 de 5 · Datos del negocio');
    assert.equal(await page.locator('#businessActivationMode').isVisible(),false);
    assert.equal(await page.locator('#simpleForm button[type="submit"]').isVisible(),false);
    await page.locator('#businessWizardNext').click();
    assert.match(await page.locator('#businessWizardProgress').textContent(),/Paso 1 de 5/);
    await page.locator('#simpleName').fill('Negocio QA existente');
    await page.waitForFunction(()=>!document.querySelector('#businessWizardDuplicateNotice').hidden);
    await page.locator('#simpleName').fill('Nuevo QA');
    await page.locator('#simpleRuc').fill('12345-6');
    assert.equal(await page.locator('#businessWizardDuplicateNotice').isVisible(),true);
    await page.locator('#simpleRuc').fill('');
    assert.equal(await page.locator('#businessWizardDuplicateNotice').isVisible(),false);
    await page.locator('#businessWizardNext').click();
    assert.match(await page.locator('#businessWizardProgress').textContent(),/Paso 2 de 5/);
    assert.equal(await page.locator('[data-business-wizard-plan="basic"]').isVisible(),true);
    assert.match(await page.locator('[data-business-wizard-plan="basic"]').textContent(),/120[. ]?000/);
    await page.locator('[data-business-wizard-plan="professional"]').click();
    assert.equal(await page.locator('#businessLicensePlan').inputValue(),'professional');
    await page.locator('[data-business-wizard-plan="basic"]').click();
    await page.locator('#businessWizardNext').click();
    assert.equal(await page.locator('#businessCoreExtraPicker').isVisible(),true);
    await page.locator('[data-business-core-extra="reports"]').check();
    await page.locator('#businessWizardNext').click();
    assert.equal(await page.locator('#businessLicensePricingSummary').isVisible(),true);
    await page.locator('#businessWizardNext').click();
    assert.match(await page.locator('#businessWizardProgress').textContent(),/Paso 5 de 5/);
    assert.equal(await page.locator('#simpleForm button[type="submit"]').isVisible(),true);
    assert.match(await page.locator('#businessWizardReview').textContent(),/Nuevo QA/);
    await page.locator('#businessWizardBack').click();
    await page.locator('#businessWizardToggle').click();
    assert.equal(await page.locator('#simpleName').isVisible(),true);
    assert.equal(await page.locator('#businessActivationMode').isVisible(),true);
    assert.equal(await page.locator('[data-business-core-extra="reports"]').isChecked(),true);
    await page.locator('[data-business-core-extra="reports"]').uncheck();
    await page.locator('#simpleName').fill('');
    console.log('PASS five-step wizard, live catalog cards, duplicate warning, full form and preserved selection');

    for(const width of [320,360,390,430,575,767]){
      await page.setViewportSize({width,height:844});
      const metrics=await page.evaluate(()=>{
        const rect=selector=>document.querySelector(selector).getBoundingClientRect();
        const dialog=rect('#simpleModal .modal-dialog'),first=rect('#simpleName');
        const fields=['#businessInitialVersion','#businessIndustry','#simpleAddress','#simplePhone','#simpleEmail','#simpleRuc','#simpleOwner'].map(rect);
        const body=document.querySelector('#simpleModalFields');
        return {left:dialog.left,right:innerWidth-dialog.right,dialogWidth:dialog.width,bodyOverflow:body.scrollWidth-body.clientWidth,fields:fields.map(r=>({leftDiff:Math.abs(r.left-first.left),rightDiff:Math.abs(r.right-first.right)})),scrollable:body.scrollHeight>body.clientHeight};
      });
      assert(Math.abs(metrics.left-metrics.right)<=2,'Dialog must be centered: '+JSON.stringify(metrics));
      assert(metrics.dialogWidth>=width-18,'Dialog must use available width: '+JSON.stringify(metrics));
      assert(metrics.bodyOverflow<=2,'Business form must not overflow horizontally: '+JSON.stringify(metrics));
      assert(metrics.fields.every(r=>r.leftDiff<=2&&r.rightDiff<=2),'All business inputs must align: '+JSON.stringify(metrics));
      console.log('PASS business wizard alignment',width+'px',JSON.stringify(metrics));
    }
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.locator('#businessActivationMode').inputValue(),'pending');
    const industry=page.locator('#businessIndustry');
    assert.equal(await industry.isVisible(),true,'Business industry must be configurable independently of licensing');
    assert.equal(await industry.inputValue(),'comercios_generales');
    const availableIndustries=await industry.locator('option').evaluateAll(options=>options.map(o=>o.value));
    for(const key of ['restaurantes','panaderias','despensas_minimercados','ferreterias','empresas_servicios','otro_rubro'])assert(availableIndustries.includes(key),'Missing business industry: '+key);
    assert.equal(await page.locator('#businessConfigMode').isVisible(),false);
    assert.equal(await page.locator('#businessCommercialConfirmed').isDisabled(),true);
    assert.equal(await page.locator('#businessActivateTrial').isChecked(),false);
    await page.locator('#simpleName').fill('Synthetic QA');
    await page.locator('#businessActivationMode').selectOption('commercial');
    await page.locator('[data-business-core-extra="reports"]').check();
    await page.locator('[data-business-addon="branches"]').check();
    const scanner=page.locator('[data-business-addon="product_scanner"]'),hint=key=>page.locator('[data-addon-recommendation="'+key+'"]');
    assert.equal(await hint('product_scanner').textContent(),'Recomendado');
    assert.equal(await hint('branches').textContent(),'Si tiene varias sucursales');
    assert.equal(await scanner.isChecked(),false);
    await industry.selectOption('barberias_peluquerias');assert.equal(await hint('product_scanner').textContent(),'Poco necesario');
    await scanner.check();await industry.selectOption('restaurantes');assert.equal(await scanner.isChecked(),true);
    assert.equal(await hint('product_scanner').textContent(),'Opcional');assert.equal(await hint('thermal_printing').textContent(),'Recomendado');
    await scanner.uncheck();await industry.selectOption('comercios_generales');
    console.log('PASS complement recommendations by industry, manual selection persists, conditional branches');
    let totals=await page.evaluate(()=>window.__mattsystemUpdateBusinessPricingSummary());
    assert.equal(totals.initial,1600000);
    assert.equal(totals.monthly,185000);assert.equal(totals.payable,1665000);
    const originalPricing=JSON.parse(JSON.stringify(totals));
    const originalPlan=await page.locator('#businessLicensePlan').inputValue();
    for(const rubro of ['restaurantes','panaderias','ferreterias','restaurantes']){
      await industry.selectOption(rubro);
      assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window.__mattsystemUpdateBusinessPricingSummary()))),originalPricing,'Industry must not change pricing');
      assert.equal(await page.locator('#businessLicensePlan').inputValue(),originalPlan);
      assert.equal(await page.locator('[data-business-core-extra="reports"]').isChecked(),true);
      assert.equal(await page.locator('[data-business-addon="branches"]').isChecked(),true);
    }
    assert.equal(await page.locator('#businessCommercialConfirmed').isVisible(),true);
    await page.evaluate(()=>window.qaSubmit());
    assert.equal(await page.evaluate(()=>window.qaCalls.length),0,'Must require confirmation');
    await page.locator('#businessCommercialConfirmed').check();
    await page.evaluate(()=>window.qaSubmit());
    let payload=await page.evaluate(()=>window.qaCalls.at(-1));
    assert.equal(payload.industry,'restaurantes');assert.equal(payload.configMode,'template');assert.equal(payload.activationMode,'commercial');assert.equal(payload.commercialConfirmed,true);
    assert.deepEqual(payload.additionalCoreModules,['reports']);assert.deepEqual(payload.additionalModules,['branches']);
    await page.locator('#businessCommercialDuration').selectOption('year_1');
    assert.equal(await page.locator('#businessCommercialConfirmed').isChecked(),false);
    await page.locator('#businessCommercialConfirmed').check();
    await page.evaluate(()=>window.qaSubmit());
    assert.equal(await page.evaluate(()=>window.qaCalls.at(-1).commercialDuration),'year_1');
    totals=await page.evaluate(()=>window.__mattsystemUpdateBusinessPricingSummary());
    assert.equal(totals.monthly,0);assert.equal(totals.annual,1887000);assert.equal(totals.payable,3385000);
    await page.locator('#businessCommercialDuration').selectOption('permanent');
    totals=await page.evaluate(()=>window.__mattsystemUpdateBusinessPricingSummary());
    assert.equal(totals.initial,5200000);assert.equal(totals.monthly,65000);assert.equal(totals.payable,5265000);
    assert.equal(await page.locator('#businessCommercialConfirmed').isChecked(),false);
    await page.locator('#businessCommercialConfirmed').check();await page.evaluate(()=>window.qaSubmit());
    assert.equal(await page.evaluate(()=>window.qaCalls.at(-1).commercialDuration),'permanent');
    await page.locator('#businessActivationMode').selectOption('trial');
    assert.equal(await page.locator('#businessActivateTrial').isVisible(),true);
    assert.equal(await page.locator('[data-business-addon="branches"]').isDisabled(),false);
    assert.equal(await page.locator('[data-business-addon="branches"]').isChecked(),false);
    const allTrialExtras=page.locator('[data-business-core-extra],[data-business-addon]');
    assert.ok(await allTrialExtras.count()>2,'Trial exposes all available non-plan modules');
    await page.locator('#businessTrialSelectAll').click();
    assert.equal(await page.locator('[data-business-core-extra]:checked,[data-business-addon]:checked').count(),await allTrialExtras.count());
    assert.equal(await page.locator('#businessActivateTrial').isChecked(),false);
    await page.locator('#businessTrialClearAll').click();
    assert.equal(await page.locator('[data-business-core-extra]:checked,[data-business-addon]:checked').count(),0);
    await page.locator('[data-business-addon="branches"]').check();
    await page.locator('[data-business-core-extra="reports"]').check();
    assert.equal(await page.locator('#businessActivateTrial').isChecked(),false);
    totals=await page.evaluate(()=>window.__mattsystemUpdateBusinessPricingSummary());
    assert.equal(totals.initial,0);assert.equal(totals.monthly,0);
    await industry.selectOption('panaderias');
    assert.equal(await page.locator('[data-business-core-extra="reports"]').isChecked(),true);
    assert.equal(await page.locator('[data-business-addon="branches"]').isChecked(),true);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(JSON.stringify(window.__mattsystemUpdateBusinessPricingSummary()))),JSON.parse(JSON.stringify(totals)));
    await page.locator('#businessActivateTrial').check();
    await page.evaluate(()=>window.qaSubmit());
    payload=await page.evaluate(()=>window.qaCalls.at(-1));
    assert.equal(payload.industry,'panaderias');assert.equal(payload.configMode,'template');assert.equal(payload.activationMode,'trial');assert.equal(payload.activateTrial,true);assert.equal(payload.trialOptInConfirmed,true);
    assert.deepEqual(payload.additionalCoreModules,['reports']);assert.deepEqual(payload.additionalModules,['branches']);
    await page.locator('#businessActivationMode').selectOption('pending');
    assert.equal(await page.locator('[data-business-addon="branches"]').isChecked(),false,'Trial extras must not become a paid contract by switching mode');
    assert.equal(await page.locator('#businessTrialExtraActions').isVisible(),false);
    await page.locator('[data-business-addon="receivables"]').check();
    await industry.selectOption('ferreterias');
    assert.equal(await page.locator('[data-business-addon="receivables"]').isChecked(),true);
    await page.evaluate(()=>window.qaSubmit());
    payload=await page.evaluate(()=>window.qaCalls.at(-1));
    assert.equal(payload.industry,'ferreterias');assert.equal(payload.configMode,'template');assert.equal(payload.activationMode,'pending');assert.equal(payload.activateTrial,false);
    assert.deepEqual(payload.additionalModules,['receivables']);
    await page.locator('#businessLicensePlan').selectOption('enterprise');
    assert.equal(await page.locator('[data-business-core-extra]').count(),0);
    assert.equal(await page.locator('[data-business-addon="receivables"]').isChecked(),true);
    assert.deepEqual(errors,[],'No browser errors when exercising business wizard');
    console.log('PASS exact released business wizard: independent industry, unchanged prices and module choices, pending, paid monthly and annual, free trial, catalog calculation, validation and submit payload');
    // Exercise the actual commercial pipeline with synthetic catalog and saved quotations.
    const pipelineSection=html.match(/<section class="page-view" id="page-admin-commercial"[\s\S]*?<\/section>/)[0].replace('class="page-view"','class="page-view active"');
    const pipelineScript=html.match(/<script id="mattsystem-commercial-pipeline-and-price-history-20261128">([\s\S]*?)<\/script>/)[1];
    await page.setContent('<html><head>'+styles+'</head><body class="platform-admin">'+pipelineSection+'</body></html>');
    await page.evaluate(()=>{window.pipelineWrites=[];const plans=[{plan_key:'basic',display_name:'Básica',modules:['dashboard'],setup_amount:1200000,monthly_amount:120000,configuration_amount:250000,annual_discount_percent:15,permanent_price:4800000,full_sale_price:15000000,module_prices:{reports:{setup:150000,monthly:25000}}}];const modules=[{module_key:'dashboard',title:'Panel',active:true,implemented:true,commercial_mode:'core',setup_price:0,monthly_price:0},{module_key:'branches',title:'Sucursales',active:true,implemented:true,commercial_mode:'addon',setup_price:250000,monthly_price:40000},{module_key:'reports',title:'Informes',active:true,implemented:true,commercial_mode:'core',setup_price:999999,monthly_price:999999}];const quotations=[{id:'q1',prospect_name:'Prueba',prospect_email:'qa@example.invalid',status:'sent',plan_type:'monthly',setup_amount:1600000,monthly_amount:185000,annual_amount:0},{id:'q2',prospect_name:'Permanente',status:'accepted',plan_type:'permanent',setup_amount:4800000,monthly_amount:0,annual_amount:0,price_breakdown:{services:[{monthly:60000}]}}];window.PanaderiaAuth={user:{isPlatformAdmin:true},api:async(path,opts)=>{if(path==='/api/admin/price-catalog')return{plans,modules};if(path==='/api/admin/quotations')return{quotations};if(path==='/api/admin/sales-pipeline'){if(opts)window.pipelineWrites.push(JSON.parse(opts.body));return{items:[],summary:[]};}throw Error('Unexpected '+path);}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);});
    await page.addScriptTag({content:pipelineScript});
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:'admin-commercial'}})));
    await page.waitForFunction(()=>document.querySelector('#pipelineEstimatePlan').options.length===2&&document.querySelector('#pipelineQuote').options.length===3);
    await page.locator('#pipelineEstimatePlan').selectOption('basic');
    assert.equal(await page.locator('#pipelineValue').inputValue(),'2640000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'120000');
    await page.locator('#pipelineEstimateExtras').evaluate(e=>e.closest('details').open=true);
    await page.locator('#pipelineEstimateExtras input[value="branches"]').check();
    assert.equal(await page.locator('#pipelineValue').inputValue(),'3370000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'160000');
    await page.locator('#pipelineEstimateExtras input[value="reports"]').check();
    assert.equal(await page.locator('#pipelineValue').inputValue(),'3820000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'185000');
    await page.locator('#pipelineEstimateConfiguration').check();
    assert.equal(await page.locator('#pipelineValue').inputValue(),'4070000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'185000');
    await page.locator('#pipelineEstimateMode').selectOption('annual');
    assert.equal(await page.locator('#pipelineValue').inputValue(),'3737000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'0');
    await page.locator('#pipelineEstimateMode').selectOption('permanent');
    assert.equal(await page.locator('#pipelineValue').inputValue(),'5450000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'0');
    assert.deepEqual(await page.locator('#pipelineEstimateMode option').evaluateAll(options=>options.map(o=>o.value)),['monthly','annual','permanent']);
    await page.locator('#pipelineQuote').selectOption('q2');
    assert.equal(await page.locator('#pipelineValue').inputValue(),'5520000');
    assert.equal(await page.locator('#pipelineMonthlyAmount').inputValue(),'60000');
    await page.locator('#pipelineProspectName').fill('');
    await page.locator('#pipelineQuote').selectOption('q1');
    assert.equal(await page.locator('#pipelineValue').inputValue(),'3820000');
    assert.equal(await page.locator('#pipelineProspectName').inputValue(),'Prueba');
    await page.locator('#pipelineMonthlyAmount').fill('190000');
    await page.locator('#pipelineValue').fill('4000000');
    assert.equal(await page.locator('#pipelineQuote').inputValue(),'');
    await page.locator('#savePipelineProspect').click();
    await page.waitForFunction(()=>window.pipelineWrites.length===1);
    assert.equal(await page.evaluate(()=>window.pipelineWrites[0].estimatedValue),4000000);
    assert.equal(await page.evaluate(()=>window.pipelineWrites[0].estimatedMonthlyAmount),190000);
    assert.match(await page.locator('#page-admin-commercial h1').textContent(),/Seguimiento de ventas/);
    console.log('PASS pipeline estimates: catalog, overrides, configuration, annual discount, permanent, full sale, saved quotes and manual persistence');
    // Production health must not interpret an unrelated preview build as a production failure.
    const apiSource=fs.readFileSync(path.join(__dirname,'..','api','[...path].js'),'utf8');
    const getDeploymentSource=apiSource.slice(apiSource.indexOf('async function fetchVercelDeploymentHealth()'),apiSource.indexOf('function parseMoney(value)'));
    assert.match(getDeploymentSource,/async function fetchVercelDeploymentHealth/);
    assert.match(getDeploymentSource,/const getVercelDeploymentHealth = singleFlightTtl/);
    const makeHealth=(env,deployments)=>new Function('process','fetch','singleFlightTtl','qaPreview',getDeploymentSource+'\nreturn getVercelDeploymentHealth();')({env:{VERCEL_API_TOKEN:'synthetic',VERCEL_PROJECT_ID:'synthetic',...env}},async url=>{if(env.VERCEL_ENV==='production')assert.equal(new URL(url).searchParams.get('target'),'production');return{ok:true,json:async()=>({deployments})};},require('../lib/single-flight-ttl').singleFlightTtl,require('../lib/qa-preview-guard'));
    const current={uid:'dpl_current',target:'production',readyState:'READY'},preview={uid:'dpl_preview',target:null,readyState:'BUILDING'},failed={uid:'dpl_failed',target:'production',readyState:'ERROR'};
    const health=await makeHealth({VERCEL_ENV:'production',VERCEL_DEPLOYMENT_ID:'dpl_current'},[preview,failed,current]);
    assert.equal(health.status,'operational');assert.equal(health.latest.id,'dpl_current');
    assert.equal((await makeHealth({VERCEL_ENV:'production'},[preview,failed])).status,'critical');
    assert.equal((await makeHealth({VERCEL_ENV:'production'},[preview])).status,'unknown');
    assert.equal((await makeHealth({VERCEL_ENV:'preview',VERCEL_DEPLOYMENT_ID:'dpl_preview'},[current,preview])).status,'warning');
    console.log('PASS deployment health: production ignores unrelated preview builds and preserves real production failure checks');
    // Support queues remain compact and grow independently.
    const supportMarkup=html.match(/<section class="page-view" id="page-admin-support"[\s\S]*?<\/section>/)[0].replace('class="page-view"','class="page-view active"');
    const supportFixture='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="platform-admin"><main class="main-content"><div class="page-content">'+supportMarkup+'</div></main></body></html>';
    const readSupport=()=>page.evaluate(()=>({boxes:[...document.querySelectorAll('#page-admin-support .admin-support-uniform>.admin-support-queue-panel')].map(e=>{const r=e.getBoundingClientRect();return {width:r.width,height:r.height,left:r.left,overflow:e.scrollHeight-e.clientHeight};}),overflow:document.documentElement.scrollWidth-innerWidth}));
    for(const width of [320,390,767,1024,1440]){
      await page.setViewportSize({width,height:900});await page.setContent(supportFixture);
      await page.evaluate(()=>{document.querySelector('#adminSupportTickets').innerHTML='<p class="text-muted">No hay solicitudes.</p>';document.querySelector('#adminTrashList').innerHTML='<p class="text-muted">La papelera está vacía.</p>';});
      const empty=await readSupport();assert.equal(empty.boxes.length,3);
      assert(empty.boxes[1].height<empty.boxes[0].height&&empty.boxes[2].height<empty.boxes[0].height);
      for(const id of ['adminSupportTickets','adminTrashList']){
        await page.evaluate(id=>{document.getElementById(id).innerHTML=Array.from({length:12},(_,i)=>'<div class="trash-row"><strong>Elemento '+i+'</strong><p>Consulta de prueba con varias palabras.</p><button class="btn btn-outline-bakery">Acción</button></div>').join('');},id);
        const filled=await readSupport(),expanded=id==='adminSupportTickets'?1:2,other=expanded===1?2:1;
        assert(filled.boxes[expanded].height>empty.boxes[expanded].height+100);
        assert(Math.abs(filled.boxes[other].height-empty.boxes[other].height)<=2&&Math.abs(filled.boxes[0].height-empty.boxes[0].height)<=2);
        assert(filled.boxes.every(b=>Math.abs(b.width-filled.boxes[0].width)<=1&&Math.abs(b.left-filled.boxes[0].left)<=1&&b.overflow<=2)&&filled.overflow<=2);
        await page.evaluate(id=>{document.getElementById(id).innerHTML='<p class="text-muted">'+(id==='adminSupportTickets'?'No hay solicitudes.':'La papelera está vacía.')+'</p>';},id);
      }
      console.log('PASS compact support queues '+width+'px');
    }
    const actStart=html.indexOf('  let platformActivity=null'),actEnd=html.indexOf('  let adminBackupBusy',actStart);
    assert(actStart>=0&&actEnd>actStart);
    await page.setContent('<div id="adminUserCount"></div><div id="adminEmployeeCount"></div><div id="adminMovementCount"></div><div id="adminLastSync"></div>');
    await page.evaluate(async src=>{
      const $=s=>document.querySelector(s),setText=(s,v)=>{$(s).textContent=v;};
      window.PanaderiaAuth={user:{isPlatformAdmin:true},api:async()=>({systemActivity:{active_users:3,employees:2,movements:0,confirmed_at:'2026-12-04T13:00:00Z'}})};
      const run=new Function('$','setText','let cloudUsers=[],state={},cloudUpdatedAt=null,cloudReady=false;'+src+'\nreturn refreshPlatformActivity();');
      await run($,setText);
    },html.slice(actStart,actEnd));
    assert.equal(await page.locator('#adminMovementCount').textContent(),'0');
    assert.equal(await page.locator('#adminUserCount').textContent(),'3');
    assert.equal(await page.locator('#adminEmployeeCount').textContent(),'2');
    assert.match(await page.locator('#adminLastSync').textContent(),/10:00/);
    console.log('PASS administrator real counters and confirmed connection time');
  }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Real account header + disclosure script, with synthetic account only.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage();
  const header=html.match(/<header class="topbar account-topbar">[\s\S]*?<\/header>/)?.[0];
  const accountScript=html.match(/<script id="mattsystem-account-menu-script">[\s\S]*?<\/script>/)?.[0];
  const dateScript=html.match(/<script id="mattsystem-topbar-date-script-v44">[\s\S]*?<\/script>/)?.[0];
  const clientStyle=html.match(/<style id="client-mobile-menu-button-visibility-20261126">[\s\S]*?<\/style>/)?.[0]||'';
  const logoutStart=html.indexOf("  const logoutTopButton = document.getElementById('logoutTopButton');");
  const logoutEnd=html.indexOf('  // Formularios de movimientos',logoutStart);
  assert(header&&accountScript&&dateScript&&logoutStart>=0&&logoutEnd>logoutStart);
  const fixture=admin=>'<!doctype html><html lang="es" data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>.d-none{display:none!important}body{margin:0}</style>'+styles+clientStyle+'</head><body class="'+(admin?'platform-admin':'')+'"><div class="app-shell"><main class="main-content">'+header+'<main style="min-height:900px"><button id="outside">Otra acción</button></main></main></div>'+accountScript+dateScript+'</body></html>';
  for(const admin of [true,false]){
   for(const width of [320,375,390,575,767,768,1024,1440]){
    await page.setViewportSize({width,height:850});await page.setContent(fixture(admin));
    await page.evaluate(admin=>{document.querySelector('#globalMonthPicker').classList.toggle('d-none',admin);document.querySelector('#topUserName').textContent='Usuario ficticio de nombre largo';window.qaLogouts=0;window.qaPasswordCalls=0;window.PanaderiaAuth={user:{name:'Usuario ficticio',email:'test@example.invalid',role:admin?'admin':'employee',isPlatformAdmin:admin,businessName:'Negocio de pruebas',permissions:{'cash.view':true}},logout:()=>{window.qaLogouts++;},api:async(path,options)=>{if(path==='/api/auth/sessions'){if(window.qaDevicesFail)throw new Error('Synthetic device error');const current={id:'qa-current',label:'Synthetic shared browser',is_current:true,first_seen_at:'2026-12-03T10:00:00Z',last_seen_at:'2026-12-04T10:00:00Z'};const other={id:'qa-other',label:'Synthetic second browser',is_current:false,first_seen_at:'2026-12-03T10:00:00Z',last_seen_at:'2026-12-04T09:00:00Z'};return {sessions:admin?[current]:[current,other]};}if(path!=='/api/auth/change-password'||options.method!=='POST')throw new Error('Unexpected request');window.qaPasswordCalls++;const input=JSON.parse(options.body);if(input.currentPassword!=='synthetic-current-password')throw Object.assign(new Error('La contraseña actual no coincide.'),{code:'CURRENT_PASSWORD_INCORRECT'});if(input.newPassword!=='synthetic-new-password')throw new Error('Unexpected password');return {ok:true,user:{}};}};},admin);
    await page.evaluate(src=>{
      window.qaPendingWrite=false;
      new Function('cloudHasPendingWrite',src)(()=>window.qaPendingWrite);
    },html.slice(logoutStart,logoutEnd));
    const toggle=page.locator('#accountMenuToggle'),panel=page.locator('#accountMenuPanel'),logout=page.locator('#logoutTopButton'),date=page.locator('#topbarCurrentDate');
    await date.waitFor({state:'visible'});
    assert.match(await date.textContent(),/^\d{2}\/\d{2}\/\d{4}$/);
    assert.equal(await logout.isVisible(),false);
    await toggle.click();assert.equal(await panel.isVisible(),true);assert.equal(await toggle.getAttribute('aria-expanded'),'true');
    assert.equal(await page.locator('#accountPrivacyLink').isVisible(),false);
    assert.equal(await page.locator('#msAccountSettings').getAttribute('open'),null);
    await page.locator('#msAccountLegal>summary').click();
    for(const [id,fragment] of [['accountTermsLink','terminos'],['accountPrivacyLink','privacidad'],['accountCookiesLink','cookies']]){
      const link=page.locator('#'+id);
      assert.equal(await link.isVisible(),true);
      assert.equal(await link.getAttribute('href'),'/legal-'+fragment+'.html');
      assert.equal(await link.getAttribute('data-legal-document'),fragment);
      assert.equal(await link.getAttribute('target'),'_blank');
      assert.match(await link.getAttribute('rel'),/noopener/);
    }
    assert.equal(await page.locator('#accountRefundsLink').getAttribute('href'),'/reembolsos');
    assert(await page.locator('#accountStorageSettings[data-storage-settings]').isVisible());
    await page.locator('#msAccountLegal>summary').click();
    assert.equal(await page.locator('#accountPrivacyLink').isVisible(),false);
    const geometry=await page.evaluate(()=>{const r=id=>document.getElementById(id).getBoundingClientRect();const d=r('topbarCurrentDate'),p=r('accountMenuPanel'),a=r('accountMenuToggle'),title=r('breadcrumbCurrent');return{date:d.width>0&&d.left>=0&&d.right<=innerWidth+1,panel:p.left>=0&&p.right<=innerWidth+1&&p.bottom<=innerHeight,trigger:a.width>=43&&a.height>=43,dateTitleOverlap:title.right>d.left+1,overflow:document.documentElement.scrollWidth-innerWidth};});
    assert(geometry.date&&geometry.panel&&geometry.trigger&&!geometry.dateTitleOverlap&&geometry.overflow<=2,'Header geometry '+width+' '+JSON.stringify(geometry));
    await page.keyboard.press('Escape');assert.equal(await panel.isVisible(),false);assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    assert.equal(await page.evaluate(()=>document.activeElement.id),'accountMenuToggle');
    await toggle.click();
    // The taller menu may cover the fixture's content button on narrow screens.
    // Click the visible date in the header, outside the menu, without forcing the click.
    assert(await date.evaluate(el=>{const r=el.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!hit&&el.contains(hit)&&!document.getElementById('accountMenu').contains(hit);}),'Outside-click target must actually be exposed outside the account menu');
    await date.click();assert.equal(await panel.isVisible(),false);assert.equal(await toggle.getAttribute('aria-expanded'),'false');
    await toggle.click();await page.locator('#accountProfileButton').click();
    const dialog=page.locator('#accountDetailsDialog');
    assert.equal(await dialog.isVisible(),true);
    assert.equal(await page.locator('#accountProfileEmail').textContent(),'test@example.invalid');
    assert.equal(await page.locator('#accountProfileRole').textContent(),admin?'Administrador principal':'Empleado');
    assert.equal(await page.locator('#accountProfileBusiness').textContent(),admin?'MATTSYSTEM · Plataforma':'Negocio de pruebas');
    assert(await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
    await page.locator('#accountDetailsClose').click();
    await toggle.click();await page.locator('#msAccountSecurity>summary').click();await page.locator('#accountPasswordButton').click();
    assert.equal(await page.locator('#accountPasswordForm').isVisible(),true);
    if(width===320||width===1024){
      await page.locator('#accountCurrentPassword').fill('wrong-synthetic-password');
      await page.locator('#accountNewPassword').fill('synthetic-new-password');
      await page.locator('#accountConfirmPassword').fill('different-confirmation');
      await page.locator('#accountPasswordSubmit').click();
      assert.equal(await page.evaluate(()=>window.qaPasswordCalls),0);
      await page.locator('#accountConfirmPassword').fill('synthetic-new-password');
      await page.locator('#accountPasswordSubmit').click();
      await page.waitForFunction(()=>document.querySelector('#accountPasswordStatus').textContent.includes('no coincide'));
      assert.equal(await dialog.isVisible(),true);
      assert.equal(await page.locator('#accountCurrentPassword').inputValue(),'');
      await page.locator('#accountCurrentPassword').fill('synthetic-current-password');
      await page.locator('#accountPasswordSubmit').click();
      await page.waitForFunction(()=>document.querySelector('#accountPasswordStatus').dataset.success==='true');
      assert.equal(await page.evaluate(()=>window.qaPasswordCalls),2);
      assert.equal(await page.locator('#accountNewPassword').inputValue(),'');
      assert.equal(await page.evaluate(()=>window.PanaderiaAuth.user.permissions['cash.view']),true);
    }
    await page.locator('#accountDetailsClose').click();assert.equal(await dialog.isVisible(),false);
    await toggle.click();await page.locator('#msAccountSecurity>summary').click();await page.locator('#accountDevicesButton').click();
    await page.locator('#accountDevicesList .account-device-current').waitFor();
    assert.equal(await page.locator('#accountDetailsTitle').textContent(),'Mis dispositivos');
    assert.equal(await page.locator('#accountPasswordForm').isVisible(),false);
    assert.equal(await page.locator('#accountDevicesList .account-device-card').count(),admin?1:2);
    assert.match(await page.locator('#accountDevicesStatus').textContent(),admin?/1 sesión activa/:/2 sesiones activas/);
    assert.match(await page.locator('#accountDevicesList .account-device-current').textContent(),/Este dispositivo/);
    assert.equal(await page.locator('#accountDevicesList .account-device-current .account-session-revoke').count(),0);
    assert.equal(await page.locator('#accountDevicesList .account-session-revoke').count(),admin?0:1);
    if(!admin)assert.match(await page.locator('#accountDevicesList .account-session-revoke').textContent(),/Cerrar esta sesión/);
    assert(await dialog.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
    await page.locator('#accountDetailsClose').click();
    if(width===320){
      await page.evaluate(()=>{window.qaDevicesFail=true;});
      await toggle.click();await page.locator('#msAccountSecurity>summary').click();await page.locator('#accountDevicesButton').click();
      await page.locator('#accountDevicesRetry').waitFor();
      await page.evaluate(()=>{window.qaDevicesFail=false;});
      await page.locator('#accountDevicesRetry').click();
      await page.locator('#accountDevicesList .account-device-current').waitFor();
      await page.locator('#accountDetailsClose').click();
    }
    if(width===320){
      await page.evaluate(()=>{window.qaPendingWrite=true;});
      await toggle.click();
      page.once('dialog',dialog=>dialog.dismiss());
      await logout.click();
      assert.equal(await page.evaluate(()=>window.qaLogouts),0,'Cancelar debe conservar la sesion');
      // La confirmacion no debe dejar el boton bloqueado.
      assert.equal(await logout.isEnabled(),true);
      await page.evaluate(()=>{window.qaPendingWrite=false;});
      if(!await logout.isVisible())await toggle.click();
    }else await toggle.click();
    await logout.click();assert.equal(await page.evaluate(()=>window.qaLogouts),1);
    assert.equal(await page.locator('#globalMonthPicker').isVisible(),!admin);
    console.log('PASS account menu '+(admin?'admin':'client')+' '+width+'px');
   }
  }
  // Real profile dialog with the fallback resolver, using isolated synthetic reads.
  // The server session deliberately omits businessName, as in the reported Android issue.
  const profileSource=fs.readFileSync(path.join(__dirname,'..','client-shell.js'),'utf8').match(/\/\/ BEGIN ACCOUNT_PROFILE_BUSINESS([\s\S]*?)\/\/ END ACCOUNT_PROFILE_BUSINESS/)[1];
  const prepare=async(opts={})=>{
   await page.setViewportSize({width:390,height:820});await page.setContent(fixture(!!opts.platform));
   await page.evaluate(opts=>{
    window.qaCalls=[];window.qaResolve=null;
    const user={id:'qa-user',name:'Usuario QA',email:'profile@example.invalid',role:opts.role||'admin',businessId:opts.id===null?null:'qa-business',isPlatformAdmin:!!opts.platform,license:{valid:opts.valid!==false},businessName:opts.name||null};
    window.PanaderiaAuth={user,selectedBusinessId:opts.scope||'',api:async(path,options)=>{
     window.qaCalls.push({path,method:options.method});
     if(opts.wait)return new Promise(resolve=>{window.qaResolve=resolve;});
     if(opts.fail)throw Error('Synthetic read failure');
     return {data:{business:{id:opts.wrong?'other-business':'qa-business',name:'Comercio QA'}}};
    }};
   },opts);
   await page.addScriptTag({content:profileSource});
   assert.equal(await page.locator('#accountDetailsDialog').getAttribute('data-ms-business-identity-ready'),'true');
  };
  const openProfile=async()=>{await page.locator('#accountMenuToggle').click();await page.locator('#accountProfileButton').click();};
  const field=page.locator('#accountProfileBusiness'),dialog=page.locator('#accountDetailsDialog');
  for(const role of ['admin','supervisor','employee']){
   await prepare({role});await openProfile();
   await page.waitForFunction(()=>document.getElementById('accountProfileBusiness').textContent==='Comercio QA');
   assert.deepEqual(await page.evaluate(()=>window.qaCalls),[{path:role==='employee'?'/api/business/employee-data':'/api/data',method:'GET'}]);
   assert.equal(await page.evaluate(()=>window.PanaderiaAuth.user.businessName),null,'Do not mutate session identity');
   await page.locator('#accountDetailsClose').click();
  }
  for(const [opts,expected,reads] of [[{name:'Nombre de sesión'},'Nombre de sesión',0],[{platform:true},'MATTSYSTEM · Plataforma',0],[{wrong:true},'No se pudo consultar el negocio',1],[{fail:true},'No se pudo consultar el negocio',1],[{scope:'other-business'},'No se pudo consultar el negocio',0],[{id:null},'Sin negocio asignado',0],[{valid:false},'No se pudo consultar el negocio',0]]){
   await prepare(opts);await openProfile();
   await page.waitForFunction(expected=>document.getElementById('accountProfileBusiness').textContent===expected,expected);
   assert.equal(await field.textContent(),expected);
   assert.equal(await page.evaluate(()=>window.qaCalls.length),reads);
   await page.locator('#accountDetailsClose').click();
  }
  // Delayed response after session switch must not repopulate the old identity.
  await prepare({wait:true});await openProfile();
  await page.waitForFunction(()=>typeof window.qaResolve==='function');
  assert.equal(await field.textContent(),'Consultando negocio…');
  await page.evaluate(()=>{
   const finish=window.qaResolve;window.PanaderiaAuth.user={id:'qa-other',name:'Otro usuario',role:'admin',businessId:'other-business',license:{valid:true},businessName:'Otro negocio'};
   window.dispatchEvent(new CustomEvent('panaderia:authenticated'));finish({data:{business:{id:'qa-business',name:'Negocio anterior'}}});
  });
  await dialog.waitFor({state:'hidden'});await openProfile();
  assert.equal(await field.textContent(),'Otro negocio');assert.equal(await page.evaluate(()=>window.qaCalls.length),1);
  await page.locator('#accountDetailsClose').click();
  await prepare({wait:true});await openProfile();await page.waitForFunction(()=>typeof window.qaResolve==='function');
  await page.evaluate(()=>{const finish=window.qaResolve;window.PanaderiaAuth.user=null;window.dispatchEvent(new Event('panaderia:logout'));finish({data:{business:{id:'qa-business',name:'Negocio anterior'}}});});
  await dialog.waitFor({state:'hidden'});assert.equal(await field.textContent(),'');
  console.log('PASS profile business: scoped owner/supervisor/employee names, platform, no permission escalation, mismatch, errors and session change isolation');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Deployment card: real markup and CSS, no credentials or external requests.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage();
  const card=html.match(/<article class="panel mt-3 health-deploy-card" id="healthDeploymentCard">[\s\S]*?<\/article>/)?.[0];
  assert(card,'Deployment card markup missing');
  for(const width of [320,375,390,430,768,1024,1440]){
    await page.setViewportSize({width,height:850});
    await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style>'+styles+'</head><body class="platform-admin"><main style="padding:16px;max-width:900px;margin:auto">'+card+'</main></body></html>');
    await page.evaluate(()=>{
      const val=(id,value)=>document.getElementById(id).textContent=value;
      val('healthEnvironment','Pruebas (Preview)');val('healthRegion','gru1');val('healthLatestDeployment','Listo');document.getElementById('healthLatestDeployment').dataset.state='ready';val('healthLatestDeploymentDate','4/12/2026, 2:15:29 p. m.');val('healthLatestDeploymentTarget','Pruebas (Preview)');val('healthBranch','feat/very-long-branch-for-mobile-layout-2026-12-04');val('healthLatestDeploymentBranch','feat/very-long-branch-for-mobile-layout-2026-12-04');val('healthCommit','a'.repeat(40));val('healthLatestDeploymentCommit','b'.repeat(40));val('healthDeployment','dpl_'+ 'X'.repeat(30));const link=document.getElementById('healthLatestDeploymentUrl');link.href='https://example.invalid';link.hidden=false;
    });
    assert.equal(await page.locator('#healthCommit').isVisible(),false);
    assert.equal(await page.locator('#healthLatestDeploymentUrl').isVisible(),true);
    const metrics=()=>page.evaluate(()=>{
      const card=document.querySelector('#healthDeploymentCard'),rect=card.getBoundingClientRect();
      const boxes=[...card.querySelectorAll('section,dd,code,a')].filter(el=>el.getClientRects().length>0).map(el=>el.getBoundingClientRect());
      return {overflow:document.documentElement.scrollWidth-innerWidth,fits:boxes.every(r=>r.left>=rect.left-1&&r.right<=rect.right+1),columns:getComputedStyle(card.querySelector('.health-deploy-grid')).gridTemplateColumns.split(' ').length};
    });
    let m=await metrics();assert(m.overflow<=2&&m.fits);assert.equal(m.columns,width<768?1:2);
    await page.locator('#healthDeploymentCard summary').click();
    assert.equal(await page.locator('#healthCommit').isVisible(),true);
    m=await metrics();assert(m.overflow<=2&&m.fits,'Deployment identifiers overflow at '+width+'px');
    await page.locator('#healthDeploymentCard summary').click();
    assert.equal(await page.locator('#healthCommit').isVisible(),false);
    console.log('PASS health deployment card '+width+'px');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Legal notice persistence and responsive public documents on an isolated origin.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const legalDocs=Object.fromEntries(['terminos','privacidad','cookies'].map(key=>['/legal-'+key+'.html',fs.readFileSync(path.join(__dirname,'..','legal-'+key+'.html'),'utf8')]));
  const legalDialog=html.match(/<dialog id="mattsystemLegalDialog"[\s\S]*?<\/dialog>/)?.[0];
  const legalTemplates=[...html.matchAll(/<template id="legal-template-[^"]+">[\s\S]*?<\/template>/g)].map(m=>m[0]).join('');
  const legalScript=html.match(/<script id="mattsystem-legal-dialog-script">[\s\S]*?<\/script>/)?.[0];
  assert(legalDialog&&legalTemplates&&legalScript);
  const gate=html.match(/gate\.innerHTML = '(<aside class="ms-v1-intro"[\s\S]*?)';/)?.[1];
  const noticeScript=fs.readFileSync(path.join(__dirname,'..','storage-choice.js'),'utf8');
  assert(html.includes('/storage-choice.js'));
  assert(gate&&noticeScript,'Missing legal notice markup or script');
  const pageFooter=html.match(/<footer class="page-footer">[\s\S]*?<\/footer>/)?.[0];
  assert(pageFooter&&pageFooter.includes('© 2026 MATTSYSTEM')&&!pageFooter.includes('msInstalledBuild'),'Keep only the copyright, not the installed build identifier');
  assert(html.includes('name="mattsystem-build"')&&html.includes('id="msCheckUpdate"'),'Keep internal PWA version and manual update check');
  assert(!/mattsystem-legal-links|data-storage-settings|href=/.test(pageFooter),'Workspace footer must not repeat legal controls');
  const fixture='<!doctype html><html lang="es" class="auth-locked"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="auth-locked"><div id="authGate" class="auth-gate">'+gate+'</div><script>'+noticeScript+'</script>'+legalDialog+legalTemplates+legalScript+'</body></html>';
  const context=await browser.newContext({viewport:{width:320,height:640}});
  await context.route('https://legal.example.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:legalDocs[new URL(route.request().url()).pathname]||fixture}));
  const page=await context.newPage();
  await page.goto('https://legal.example.invalid/');
  assert.equal(await page.locator('#msStorageBox #no').isVisible(),true);
  assert.equal(await page.locator('.auth-legal-links a').count(),4);
  assert.equal(await page.locator('.auth-legal-links a[href="/reembolsos"]').count(),1);
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.locator('#msStorageBox #no').click();
  assert.equal(await page.locator('#msStorageBox #no').isVisible(),false);
  assert.equal(await page.evaluate(()=>localStorage.getItem('ms_storage_py_v1')),'no');
  await page.reload();
  assert.equal(await page.locator('#msStorageBox #no').isVisible(),false);
  const secondTab=await context.newPage();
  await secondTab.goto('https://legal.example.invalid/');
  assert.equal(await secondTab.locator('#msStorageBox #no').isVisible(),false);
  await page.bringToFront();
  await page.locator('[data-storage-settings]').click();
  await page.locator('#msStorageBox #yes').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('ms_storage_py_v1')),'yes');
  await page.locator('[data-storage-settings]').click();
  await page.locator('#msStorageBox summary').click();
  await page.locator('#msStorageBox input').uncheck();
  await page.locator('#msStorageBox #save').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('ms_storage_py_v1')),'no');
  const accountStorage=html.match(/<button[^>]*id="accountStorageSettings"[^>]*>[\s\S]*?<\/button>/)?.[0];
  assert(accountStorage,'Cookie preferences must be directly reachable from Mi cuenta');
  await secondTab.bringToFront();
  await secondTab.evaluate(markup=>{document.getElementById('authGate').remove();document.documentElement.classList.remove('auth-locked');document.body.classList.remove('auth-locked');document.documentElement.dataset.msAuthenticated='true';document.body.insertAdjacentHTML('beforeend',markup)},accountStorage);
  await secondTab.locator('#accountStorageSettings').click();
  await secondTab.locator('#msStorageBox #yes').click();
  assert.equal(await secondTab.evaluate(()=>localStorage.getItem('ms_storage_py_v1')),'yes');
  await secondTab.locator('#accountStorageSettings').click();
  await secondTab.locator('#msStorageBox #no').click();
  assert.equal(await secondTab.evaluate(()=>localStorage.getItem('ms_storage_py_v1')),'no');
  await page.bringToFront();
  const originalUrl=page.url();
  for(const key of ['terminos','privacidad','cookies']){
   await page.locator('.auth-legal-links [data-legal-document="'+key+'"]').click();
   const modal=page.locator('#mattsystemLegalDialog');assert(await modal.isVisible());assert.equal(page.url(),originalUrl);assert.equal(context.pages().length,2);
   assert.equal(await modal.locator('section#'+key).count(),1);
   for(const other of ['terminos','privacidad','cookies'].filter(x=>x!==key))assert.equal(await modal.locator('section#'+other).count(),0);
   assert(await modal.evaluate(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth+1&&r.top>=0&&r.bottom<=innerHeight+1;}));
   if(key==='cookies')assert.match(await modal.textContent(),/ms_team_session/);
   if(key==='privacidad')await page.keyboard.press('Escape');else await page.locator('#mattsystemLegalClose').click();
   await modal.waitFor({state:'hidden'});assert.equal(await page.locator('#msStorageBox #no').isVisible(),false);assert.equal(page.url(),originalUrl);
  }
  for(const key of ['terminos','privacidad','cookies']){
   await page.goto('https://legal.example.invalid/legal-'+key+'.html');assert.equal(await page.locator('section#'+key).count(),1);
   for(const other of ['terminos','privacidad','cookies'].filter(x=>x!==key))assert.equal(await page.locator('section#'+other).count(),0);
   assert.equal(await page.locator('a[href*="app.bundle.html"]').count(),0);
  }
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
  await page.evaluate(()=>{localStorage.removeItem('ms_storage_py_v1');sessionStorage.removeItem('ms_storage_py_v1');});
  await page.goto('https://legal.example.invalid/');
  assert.equal(await page.locator('#msStorageBox #no').isVisible(),true);
  await context.close();
  console.log('PASS legal links, one-time cookie notice, reload, new tab, clear preferences and mobile layout');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Commercial contracts: actual markup and JS, synthetic in-memory server, no customer data.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const context=await browser.newContext({viewport:{width:320,height:800}});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const section=html.match(/<section class="page-view" id="page-admin-contracts"[\s\S]*?<\/section>/)?.[0];
  const script=fs.readFileSync(path.join(__dirname,'..','admin-contracts.js'),'utf8');assert(section);
  const fixture='<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'<style>body{margin:0}.form-control,.form-select{display:block;width:100%;padding:8px;border:1px solid #ddd}.btn{padding:8px;border:1px solid #ddd}</style></head><body class="platform-admin"><main style="padding:8px;max-width:1000px;margin:auto">'+section.replace('class="page-view"','class="page-view active"')+'</main><script>window.confirm=()=>true;window.prompt=()=> "2026-12-04";window.qaRecords={};window.qaWrites=0;window.PanaderiaAuth={user:{id:"test-admin",isPlatformAdmin:true},api:async(path,opt)=>{const url=new URL(path,location.origin);if(!opt){const id=url.searchParams.get("id");return id?{item:qaRecords[id]}:{items:Object.values(qaRecords)};}const data=JSON.parse(opt.body);qaWrites++;const previous=qaRecords[data.id];const item=data.action?{...previous,status:data.action==="sign"?"signed":"archived",signed_on:data.signedOn||null,revision:previous.revision+1}:{id:data.id,title:data.title,category:data.category,document:data.document,client_name:data.document.clientName,status:"draft",revision:previous?previous.revision+1:1,updated_at:"2026-12-04T00:00:00Z"};qaRecords[item.id]=item;return {item};}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);</script><script>'+script+'</script></body></html>';
  await context.route('https://contracts.example.invalid/**',r=>r.fulfill({status:200,contentType:'text/html',body:fixture}));
  await page.goto('https://contracts.example.invalid/');
  await page.waitForFunction(()=>document.querySelector('#contract-providerName').value.length>0);
  assert.equal(await page.locator('#contract-category option').count(),8);
  for(const width of [320,390,768,1280]){
   await page.setViewportSize({width,height:800});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Contract form overflow at '+width);
  }
  await page.locator('#contract-category').selectOption('permanent');await page.locator('#contractTemplate').click();
  assert.match(await page.locator('#contract-title').inputValue(),/permanente/);
  await page.locator('#contract-clientName').fill('Cliente ficticio <test>');await page.locator('#contract-providerDoc').fill('TEST-PROVIDER');await page.locator('#contract-providerAddress').fill('Dirección ficticia');await page.locator('#contract-clientDoc').fill('TEST-CLIENT');await page.locator('#contract-clientAddress').fill('Dirección ficticia');await page.locator('#contract-payments').fill('Gs. 1.000.000');await page.locator('#contractSave').click();
  await page.waitForFunction(()=>document.querySelector('#contractStatus').textContent.includes('guardado'));
  assert(await page.locator('#contractPrint').isEnabled());assert(await page.locator('#contractList').textContent().then(t=>t.includes('Cliente ficticio <test>')));
  const popupPromise=page.waitForEvent('popup');await page.locator('#contractPrint').click();const popup=await popupPromise;await popup.locator('main').waitFor();assert.match(await popup.locator('main').textContent(),/Cliente ficticio <test>/);assert.equal(await popup.locator('test').count(),0);await popup.close();
  await page.locator('#contractSign').click();await page.waitForFunction(()=>document.querySelector('#contractMeta').textContent.includes('Firma registrada'));assert(await page.locator('#contractSave').isDisabled());assert(await page.locator('#contract-clientName').isDisabled());
  await page.locator('#contractCopy').click();assert(await page.locator('#contractSave').isEnabled());assert.match(await page.locator('#contract-title').inputValue(),/copia/);
  await page.evaluate(()=>{window.PanaderiaAuth.user={id:'test-employee',isPlatformAdmin:false};window.dispatchEvent(new Event('panaderia:authenticated'));});assert.equal(await page.locator('#contract-clientName').inputValue(),'');assert(await page.locator('#contractSave').isDisabled());assert.deepEqual(errors,[]);
  console.log('PASS contract templates, mobile layout, draft save, print escaping, signature lock, duplication and client denial');
  await context.close();
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});


// Actual appearance CSS and script with both roles, login control and a retained preference.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:850},colorScheme:'light'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const appearance=html.match(/<script id="mattsystem-appearance-script">[\s\S]*?<\/script>/)?.[0];
  const header=html.match(/<header class="topbar account-topbar">[\s\S]*?<\/header>/)?.[0];
  const account=html.match(/<script id="mattsystem-account-menu-script">[\s\S]*?<\/script>/)?.[0];
  const gate=html.match(/gate\.innerHTML = '(<aside class="ms-v1-intro"[\s\S]*?)';/)?.[1];
  assert(appearance&&header&&account&&gate);
  const fixture=admin=>'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#142b45">'+styles+appearance+'</head><body class="'+(admin?'platform-admin':'')+'"><main class="main-content">'+header+'<section class="page-view active"><article class="panel" id="themePanel"><h3>Datos</h3><p class="text-muted">Información</p><input id="themeField" class="form-control" value="120000"><table class="table data-table"><thead><tr><th>Importe</th></tr></thead><tbody><tr><td class="amount-income">120000</td></tr></tbody></table><button class="btn btn-bakery" type="button">Guardar</button></article><div class="modal-content bakery-modal" id="themeModal"><div class="modal-header">Modal</div><div class="modal-body">Contenido</div></div></section></main><div id="themeLogin" hidden>'+gate+'</div>'+account+'</body></html>';
  await page.route('https://theme-test.invalid/**',route=>route.fulfill({status:200,contentType:'text/html',body:fixture(true)}));
  await page.goto('https://theme-test.invalid/');
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'light');
  const light=await page.locator('#themePanel').evaluate(el=>getComputedStyle(el).backgroundColor);
  await page.locator('#accountMenuToggle').click();
  const select=page.locator('#msAccountSettingsBody select[data-mattsystem-appearance]');
  assert.equal(await select.isVisible(),false);await page.locator('#msAccountSettings>summary').click();
  await select.selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'dark');
  assert.equal(await page.locator('html').getAttribute('data-bs-theme'),'dark');
  const dark=await page.locator('#themePanel').evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));
  assert.notEqual(dark.background,light);
  const rgb=value=>value.match(/\d+/g).slice(0,3).map(Number);
  const luminance=value=>rgb(value).reduce((sum,n,i)=>sum+[.2126,.7152,.0722][i]*(n/255<=.04045?n/255/12.92:((n/255+.055)/1.055)**2.4),0);
  const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
  assert(luminance(dark.background)<.10&&contrast(dark.background,dark.color)>=4.5,JSON.stringify(dark));
  for(const id of ['themeField','themeModal']){const pair=await page.locator('#'+id).evaluate(el=>({background:getComputedStyle(el).backgroundColor,color:getComputedStyle(el).color}));assert(luminance(pair.background)<.14&&contrast(pair.background,pair.color)>=4.5,JSON.stringify(pair));}
  await page.reload();
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'dark');
  await page.locator('#accountMenuToggle').click();assert.equal(await select.isVisible(),false);await page.locator('#msAccountSettings>summary').click();assert.equal(await select.inputValue(),'dark');
  await page.emulateMedia({colorScheme:'light'});await select.selectOption('auto');
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'light');
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForFunction(()=>document.documentElement.dataset.mattsystemTheme==='dark');
  await select.selectOption('light');
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'light');
  assert.equal(await page.locator('html').getAttribute('data-bs-theme'),null);
  assert.equal(await page.locator('#themePanel').evaluate(el=>getComputedStyle(el).backgroundColor),light);
  await page.route('https://theme-test.invalid/client',route=>route.fulfill({status:200,contentType:'text/html',body:fixture(false)}));
  await page.goto('https://theme-test.invalid/client');
  await page.locator('#accountMenuToggle').click();await page.locator('#msAccountSettings>summary').click();await select.selectOption('dark');
  assert.equal(await page.locator('html').getAttribute('data-mattsystem-theme'),'dark');
  await page.evaluate(()=>{document.querySelector('#themeLogin').hidden=false;});
  const login=page.locator('#themeLogin select[data-mattsystem-appearance]');
  assert.equal(await login.inputValue(),'dark');await login.selectOption('light');
  assert.equal(await select.inputValue(),'light');
  assert.deepEqual(errors,[]);
  console.log('PASS optional dark mode: admin and client, mobile, form contrast, persistence, automatic scheme and login synchronization');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});

(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 const gate=html.match(/gate\.innerHTML = '(<aside class="ms-v1-intro"[\s\S]*?)';/)?.[1];
 const login=html.match(/function showLogin\(message = '', deferSupport = false\) \{[\s\S]*?content\.innerHTML = `([\s\S]*?)`;/)?.[1];
 assert(gate&&login);
 const markup=gate.replace('<div id="authContent"></div>','<div id="authContent">'+login+'</div>');
 const page=await browser.newPage();
 for(const width of [320,390,1024])for(const theme of ['light','dark']){
  await page.setViewportSize({width,height:width===320?600:800});
  await page.setContent('<!doctype html><html class="auth-locked" data-mattsystem-theme="'+theme+'"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body class="auth-locked"><div id="authGate" class="auth-gate">'+markup+'</div></body></html>');
  await page.locator('#authEmail').waitFor();
  const actual=await page.evaluate(()=>{const card=document.querySelector('.auth-card'),field=document.querySelector('#authEmail'),submit=document.querySelector('#authLoginButton'),appearance=document.querySelector('.auth-card .mattsystem-appearance'),r=card.getBoundingClientRect();return {left:r.left,right:r.right,viewport:innerWidth,fieldHeight:field.getBoundingClientRect().height,font:parseFloat(getComputedStyle(field).fontSize),buttonHeight:submit.getBoundingClientRect().height,appearanceOverflow:appearance.scrollWidth-appearance.clientWidth,legal:document.querySelectorAll('.auth-legal-links a').length};});
  assert(actual.left>=-1&&actual.right<=actual.viewport+1,JSON.stringify(actual));
  assert(actual.fieldHeight>=44&&actual.font>=16&&actual.buttonHeight>=44&&actual.appearanceOverflow<=1&&actual.legal===4,JSON.stringify(actual));
  await page.locator('#authEmail').fill('synthetic@example.invalid');
  await page.locator('#authPassword').fill('synthetic-password');
  assert.equal(await page.locator('#authPassword').getAttribute('type'),'password');
  await page.locator('.auth-legal-links a').last().scrollIntoViewIfNeeded();
  assert(await page.locator('.auth-legal-links a').last().isVisible());
 }
 console.log('PASS polished access screens, light/dark, compact mobile and desktop fields and legal links');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});

// Exercise the legal center with isolated, synthetic accounts only.
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  for(const admin of [true,false]){
   const p=await browser.newPage({viewport:{width:320,height:680}});p.setDefaultTimeout(4500);
   await p.route('**/*',r=>r.abort());
   await p.setContent('<!doctype html><html lang="es"><body><button id="msLegalAccount">Cuenta</button></body></html>');
   await p.evaluate(admin=>{
    window.calls=[];window.confirm=()=>true;
    window.PanaderiaAuth={user:{id:'QA',role:'admin',isPlatformAdmin:admin},api:async(_,o)=>{
      if(o){const input=JSON.parse(o.body);window.calls.push(input);return {ok:true};}
      return {requests:[{id:'qa',subject:'Solicitud QA',business:'Negocio ficticio',author:'Titular QA',kind:'cancel',created_at:'2026-12-10',license:'qa-12345678',license_revision:'r1',license_status:'active',plan:'Empresa',decision:{action:'approve',reason:'Revisada'}}],consents:[],reviews:[],due:[],version:'QA',acceptance:'Aceptación de prueba',current:admin?null:{id:'qa',plan:'Empresa'}};
    }};
   },admin);
   await p.addScriptTag({content:fs.readFileSync(path.join(__dirname,'..','legal-center.js'),'utf8')});
   await p.locator('#msLegalAccount').click();
   const dialog=p.locator('#msLegal');await dialog.getByText('Actualizar',{exact:true}).waitFor();
   assert(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth+1&&d.getBoundingClientRect().right<=innerWidth+1));
   if(admin){
    await dialog.getByText('Finalizar gestión',{exact:true}).click();await dialog.locator('textarea').fill('Solo simulación');
    await dialog.getByText('Cancelar esta licencia ahora',{exact:true}).click();
    const result=await p.evaluate(()=>window.calls[0]);assert.equal(result.action,'cancel');assert.equal(result.revision,'r1');assert.equal(result.confirm,true);
   }else{
    assert.equal(await dialog.getByText('Finalizar gestión',{exact:true}).count(),0);
    await dialog.getByText('Registrar aceptación',{exact:true}).click();assert.equal(await p.evaluate(()=>window.calls.length),0);
    await dialog.locator('input[type=checkbox]').check();await dialog.getByText('Registrar aceptación',{exact:true}).click();
    assert.equal(await p.evaluate(()=>window.calls[0].action),'accept');
    await dialog.getByText('Enviar solicitud',{exact:true}).click();assert.equal(await p.evaluate(()=>window.calls[1].kind),'refund');
   }
   await p.close();
  }
  console.log('PASS Centro legal · administrador y titular a 320 px, datos simulados');
 }finally{await browser.close();}
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
