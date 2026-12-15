'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),identity=require('../lib/catalog-identity');
const html=fs.readFileSync(path.join(__dirname,'..','catalogo.html'),'utf8');
const bid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1Z0AAAAASUVORK5CYII=','base64');
const origin='https://catalog.test',slug='qa-tienda';



async function checkOrderPaymentBrowser(browser){
 const source=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=source.indexOf('  const orderPaymentBusy=new Set();'),end=source.indexOf('  function renderGastroCashier(',start);
 const changeStart=source.indexOf("  document.addEventListener('change',async event=>{\n    const paymentSelect=");
 const changeEnd=source.indexOf("  document.addEventListener('change',event=>{const filter=",changeStart);
 const clickStart=source.indexOf("    const proofButton=event.target.closest('[data-order-proof]');"),clickEnd=source.indexOf("    const deliveryUpdate=",clickStart);
 assert(start>=0&&end>start&&changeStart>=0&&changeEnd>changeStart&&clickStart>=0&&clickEnd>clickStart,'Actual payment handlers must be tested');
 const page=await browser.newPage({viewport:{width:390,height:844},acceptDownloads:true}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.route('**/*',route=>route.abort());
  await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*,*::before,*::after{box-sizing:border-box}body{padding:10px;margin:0}input,select,textarea{max-width:100%;min-width:0}.form-control,.form-select{width:100%;display:block}button{white-space:normal;max-width:100%}.border{border:1px solid #ccc;padding:8px}.text-break{overflow-wrap:anywhere}.d-block{display:block}.d-flex{display:flex;flex-wrap:wrap}.w-100{width:100%}dialog{box-sizing:border-box;max-width:calc(100% - 20px)}</style></head><body><main id="payHost"></main></body></html>');
  await page.evaluate(({helpers,change,click})=>{
   const $=(q,root=document)=>root.querySelector(q),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const state={calls:[],orders:[{id:'order-a',catalog_order:true,catalog_payment_preference:'cash',status:'confirmed',total:25000},{id:'order-b',catalog_order:false,cashier_collectable:true,payment_method:'Efectivo',status:'confirmed',total:35000},{id:'order-c',catalog_order:false,cashier_collectable:true,payment_method:'Tarjeta',status:'confirmed',total:12000},{id:'order-d',catalog_order:false,cashier_collectable:true,payment_method:'QR',status:'confirmed',total:13000},{id:'order-e',catalog_order:false,cashier_collectable:true,payment_method:'',status:'confirmed',total:14000},{id:'legacy-manual',catalog_order:false,cashier_collectable:false,payment_method:'Transferencia',status:'delivered',total:50000}],proofs:{},sales:0,confirms:[],alerts:[],accept:true,loseResponse:true,failChooseFor:'',scope:'qa-owner',branch:'qa-branch',permitted:true};
   window.qaPayment=state;
   const setup=new Function('$','esc','state',
    'let currentModule="delivery",cache={};let activeBranchId="qa-branch";const erpScope=()=>state.scope,user=()=>({role:"admin"}),allowed=()=>state.permitted,money=n=>"Gs. "+n;'+
    'const render=()=>{$("#payHost").innerHTML=state.orders.map(o=>orderPaymentControls(o,true)).join("");};const loadModule=async()=>render();'+
    'window.confirm=m=>{state.confirms.push(m);return state.accept;};window.alert=m=>state.alerts.push(m);'+
    'const api=async(module,method,body,query)=>{const params=new URLSearchParams(query),id=body?.id||params.get("id"),op=body?.op||params.get("op"),o=state.orders.find(x=>x.id===id);state.calls.push({module,method,op,id,body});if(!o)throw Error("Unknown synthetic order");const proofs=state.proofs[id]||(state.proofs[id]=[]);if(op==="choose"){await new Promise(r=>setTimeout(r,40));if(state.failChooseFor===id)throw Error("QA choice failed");o.cashier_payment_choice=body.method;return {method:body.method};}if(op==="list")return {paid:o.catalog_paid===true,method:o.catalog_paid?o.payment_method:o.cashier_payment_choice,proofs:proofs.map(({base64,...p})=>p)};if(op==="attach"){proofs.push({id:"proof-"+proofs.length,name:body.name,mime:body.mime,uploadedBy:"QA cashier",createdAt:"2026-12-14T10:00:00Z",base64:body.base64});return {paid:o.catalog_paid===true};}if(op==="read")return proofs.find(p=>p.id===params.get("proofId"));if(op==="collect"){if(body.confirmed!==true||body.method!==o.cashier_payment_choice||body.total!==o.total)throw Error("Unconfirmed payment");if(!o.catalog_paid){o.catalog_paid=true;o.payment_method=body.method;state.sales++;}await new Promise(r=>setTimeout(r,80));if(state.loseResponse){state.loseResponse=false;throw Error("QA lost response");}return {saleId:"synthetic-sale"};}throw Error("Unexpected op "+op);};'+
    helpers+'\n'+change+'\ndocument.addEventListener("click",async event=>{'+click+'\n});window.qaPaymentRender=render;render();');
   setup($,esc,state);
  },{helpers:source.slice(start,end),change:source.slice(changeStart,changeEnd),click:source.slice(clickStart,clickEnd)});
  for(const [id,label] of [['order-c','Tarjeta (integración pendiente)'],['order-d','QR (integración pendiente)'],['order-e','A definir']]){
   const box=page.locator('[data-order-payment-box][data-order-id="'+id+'"]').first();
   assert.equal(await box.locator('[data-catalog-payment]').inputValue(),'','Unsupported payment must not select cash');
   assert.match(await box.locator('[data-order-payment-status]').textContent(),/Este medio no está integrado/);
   assert.ok((await box.locator('[data-catalog-payment]').textContent()).includes(label),'Missing unsupported method label: '+label);
   assert.equal(await box.locator('[data-catalog-collect]').count(),0,'Unsupported payment must not expose collection');
  }
  await page.evaluate(()=>{window.qaPayment.failChooseFor='order-e';});
  const undefinedBox=page.locator('[data-order-payment-box][data-order-id="order-e"]').first();
  await undefinedBox.locator('[data-catalog-payment]').selectOption('Efectivo');
  await page.waitForFunction(()=>document.querySelector('[data-order-id="order-e"] [data-order-payment-status]').textContent.includes('QA choice failed'));
  assert.equal(await undefinedBox.locator('[data-catalog-payment]').inputValue(),'','Failed selection must restore A definir, never Efectivo');
  await page.evaluate(()=>{window.qaPayment.failChooseFor='';});
  await undefinedBox.locator('[data-catalog-payment]').selectOption('Efectivo');
  await page.waitForFunction(()=>document.querySelector('[data-order-id="order-e"]').dataset.savedMethod==='Efectivo');
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),0,'Selecting a payment method does not register a sale');
  const order=page.locator('[data-order-payment-box][data-order-id="order-a"]').first();
  await order.locator('[data-catalog-payment]').selectOption('Transferencia');
  await page.waitForFunction(()=>document.querySelector('[data-order-id="order-a"]').dataset.savedMethod==='Transferencia');
  await page.evaluate(()=>{window.qaPayment.orders.push({id:'order-f',catalog_order:true,catalog_payment_preference:'cash',status:'confirmed',total:12000});window.qaPaymentRender();});
  assert.equal(await order.locator('[data-catalog-payment]').inputValue(),'Transferencia');
  assert.equal(await page.locator('[data-order-payment-box][data-order-id="order-f"] [data-catalog-payment]').inputValue(),'Efectivo');
  await order.locator('[data-order-proof]').click();
  const dialog=page.locator('#msOrderProofDialog');
  await dialog.locator('[data-proof-file]').waitFor();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>{const d=document.querySelector('#msOrderProofDialog');return d.getBoundingClientRect().width<=innerWidth&&d.scrollWidth<=d.clientWidth+2;}),'Proof dialog overflow at '+width);
  }
  await page.setViewportSize({width:390,height:844});
  await dialog.locator('[data-proof-file]').setInputFiles({name:'comprobante-qa.png',mimeType:'image/png',buffer:png});
  await dialog.getByText('Comprobante adjunto · pendiente de verificar',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),0);
  assert.equal(await dialog.getByText('comprobante-qa.png',{exact:true}).count(),1);
  assert.match(await dialog.locator('[data-proof-list]').textContent(),/QA cashier/);
  await page.setViewportSize({width:1440,height:900});
  await dialog.locator('[data-proof-file]').setInputFiles({name:'comprobante-qa.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nSynthetic QA file\n%%EOF')});
  await dialog.getByText('comprobante-qa.pdf',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),0);
  const downloadPromise=page.waitForEvent('download');
  await dialog.locator('[data-proof-download]').first().click();
  const download=await downloadPromise;
  assert.equal(download.suggestedFilename(),'comprobante-qa.png');
  await dialog.locator('[data-proof-close]').click();
  await dialog.waitFor({state:'detached'});
  const collect=order.locator('[data-catalog-collect]');
  await page.evaluate(()=>{window.qaPayment.accept=false;});
  await collect.click();
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.op==='collect').length),0,'Cancelled confirmation must not register');
  await page.evaluate(()=>{window.qaPayment.accept=true;document.querySelector('[data-order-id="order-a"] [data-catalog-collect]').click();document.querySelector('[data-order-id="order-a"] [data-catalog-collect]').click();});
  await page.waitForFunction(()=>window.qaPayment.alerts.includes('QA lost response'));
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.op==='collect').length),1,'Double click must send only one request');
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),1);
  await collect.click();
  await page.waitForFunction(()=>!document.querySelector('[data-order-id="order-a"] [data-catalog-collect]'));
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),1,'Retry must retain the synthetic sale');
  const calls=await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.op==='collect'));
  assert.equal(calls.length,2);assert(calls.every(c=>c.body.method==='Transferencia'&&c.body.total===25000&&c.body.confirmed));
  assert.match(await page.evaluate(()=>window.qaPayment.confirms.at(-1)),/Gs\. 25000 por Transferencia.*No se sumará efectivo/);
  await order.locator('[data-order-proof]').click();
  await page.locator('#msOrderProofDialog').getByText('Cobro registrado',{exact:true}).waitFor();
  assert.equal(await page.locator('#msOrderProofDialog [data-proof-download]').count(),2);
  await page.locator('#msOrderProofDialog [data-proof-close]').click();
  assert.equal(await page.locator('[data-order-id="legacy-manual"]').count(),0,'Legacy manual orders must never be eligible for a second collection');
  const second=page.locator('[data-order-payment-box][data-order-id="order-b"]').first();
  await second.locator('[data-catalog-payment]').selectOption('Transferencia');
  await page.waitForFunction(()=>document.querySelector('[data-order-id="order-b"]').dataset.savedMethod==='Transferencia');
  await second.locator('[data-catalog-collect]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-order-id="order-b"] [data-catalog-collect]'));
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),2);
  assert.equal(await page.evaluate(()=>window.qaPayment.proofs['order-b'].length),0,'Transfer receipt is optional');
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS order payments: 4 viewports, persistent choice, PNG and PDF uploads, no payment on attachment, download, confirmation, double click, retry, optional proof.');
}


async function checkPizzaPhotoConfigurator(browser){
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],assetRequests=[],posts=[];
 page.on('pageerror',e=>errors.push(e.message));
 const ids={pizza:pid,first:'33333333-3333-4333-8333-333333333333',second:'44444444-4444-4444-8444-444444444444',drink:'55555555-5555-4555-8555-555555555555'};
 const business={id:bid,slug:'qa-pizza-photos',name:'Pizzería QA',menuType:'gastronomic',pickup:true,delivery:false,salesMode:'orders',template:'restaurant'};
 const spec={sizes:[{id:'personal',label:'Personal · 4 porciones',price:25000,maxFlavors:1,available:true},{id:'grande',label:'Grande · 8 porciones',price:60000,maxFlavors:2,available:true}],groups:[{id:'ms-pizza-border-paid-v2',label:'Borde',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'with-border',label:'Con borde',extra:5000,bySize:{grande:7000},available:true},{id:'without-border',label:'Sin borde',extra:0,bySize:{},available:true}]},{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'pepperoni',label:'Pepperoni',extra:0,bySize:{},available:true}]}],allowNotes:true};
 const items=[{id:ids.pizza,name:'Armá tu pizza',category:'Pizzas',price:25000,available:true,orderLimit:3,hasImage:true,menuSpec:spec},{id:ids.first,name:'Pizza Muzzarella',category:'Pizzas',price:25000,available:true,hasImage:true},{id:ids.second,name:'Pizza Pepperoni',category:'Pizzas',price:25000,available:true,hasImage:true},{id:ids.drink,name:'Agua',category:'Bebidas',price:5000,available:true}];
 try{
  await page.route('**/*',route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo/qa-pizza-photos')return route.fulfill({contentType:'text/html',body:identity.renderPage(html,{business},origin)});
   if(url.pathname==='/api/catalog/public')return route.fulfill({json:{business,products:items,acceptingOrders:true}});
   if(url.pathname==='/api/catalog/asset'){assetRequests.push(url.searchParams.get('key'));return route.fulfill({contentType:'image/png',body:png});}
   if(url.pathname==='/api/catalog/order'){posts.push(route.request().postDataJSON());return route.fulfill({status:400,json:{error:'Synthetic test must not register orders'}});}
   return route.fulfill({status:404,body:'Not found'});
  });
  await page.goto(origin+'/catalogo/qa-pizza-photos');
  const card=page.locator('#producto-'+ids.pizza),dialog=page.locator('#menuDialog');
  await card.locator('.product-photo').click();
  await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.getAttribute('data-pizza'),'true');
  assert.equal(await dialog.locator('#pizzaBrand').textContent(),'Pizzería QA');
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  await dialog.locator('.pizza-part[data-side="full"] img').waitFor();
  assert.match(await dialog.locator('.pizza-part[data-side="full"] img').getAttribute('src'),new RegExp(ids.first));
  assert.match(await dialog.locator('#menuPrice').textContent(),/25[.\s]?000/);
  await dialog.locator('input[value="with-border"]').check();
  assert.match(await dialog.locator('#menuPrice').textContent(),/30[.\s]?000/);
  await dialog.locator('input[value="grande"]').check();
  await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').check();
  assert(await dialog.locator('#menuAdd').isDisabled());
  await dialog.locator('[data-pizza-flavor="2"]').selectOption('pepperoni');
  assert.match(await dialog.locator('.pizza-part[data-side="left"] img').getAttribute('src'),new RegExp(ids.first));
  assert.match(await dialog.locator('.pizza-part[data-side="right"] img').getAttribute('src'),new RegExp(ids.second));
  assert.match(await dialog.locator('#menuPrice').textContent(),/67[.\s]?000/);
  assert.equal(await dialog.locator('[data-pizza-flavor="2"] option[value="muzzarella"]').evaluate(option=>option.disabled),true,'Native second picker must disable first flavor');
  assert.equal(await dialog.locator('[data-pizza-flavor="1"] option[value="pepperoni"]').evaluate(option=>option.disabled),true,'Native first picker must disable second flavor');
  // Even a forced duplicate must not produce a valid cart selection.
  await dialog.locator('[data-pizza-flavor="2"]').evaluate(select=>{select.value='muzzarella';select.dispatchEvent(new Event('change',{bubbles:true}));});
  assert.equal(await dialog.locator('[data-pizza-flavor="2"]').inputValue(),'');
  assert(await dialog.locator('#menuAdd').isDisabled());
  await dialog.locator('[data-pizza-flavor="2"]').selectOption('pepperoni');
  assert.match(await dialog.locator('#menuPrice').textContent(),/67[.\s]?000/);
  await dialog.locator('input[value="personal"]').check();
  assert.equal(await dialog.locator('[data-pizza-flavor="2"]').isVisible(),false);
  assert.equal(await dialog.locator('[data-pizza-flavor="1"]').inputValue(),'muzzarella');
  assert.match(await dialog.locator('#menuPrice').textContent(),/30[.\s]?000/);
  await dialog.locator('input[value="grande"]').check();
  await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').check();
  await dialog.locator('[data-pizza-flavor="2"]').selectOption('pepperoni');
  await dialog.locator('#pizzaMore').click();
  assert.equal(await dialog.locator('#pizzaQuantity').textContent(),'2');
  assert.match(await dialog.locator('#menuPrice').textContent(),/134[.\s]?000/);
  assert.match(await dialog.locator('#pizzaPricing').textContent(),/14[.\s]?000/);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Pizza dialog overflow at '+width);
  }
  await dialog.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await page.locator('#cartTotal').textContent(),/134[.\s]?000/);
  await card.locator('button[aria-label="Personalizar Armá tu pizza"]').click();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert(await dialog.locator('#pizzaMore').isDisabled(),'Shared stock must limit the remaining quantity');
  await dialog.locator('#menuClose').click();
  const drink=page.locator('#producto-'+ids.drink);
  assert.equal(await drink.getAttribute('data-pizza-product'),null);
  await drink.getByRole('button',{name:'Agregar Agua al carrito'}).click();
  assert.equal(await dialog.isVisible(),false,'Normal product must keep one-click add');
  assert.match(await page.locator('#cartTotal').textContent(),/139[.\s]?000/);
  assert(assetRequests.includes(ids.first)&&assetRequests.includes(ids.second));
  assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS pizza photo configurator: card click, single flavor, two clipped photos, size-based border, quantity, shared stock, responsive layout and unchanged normal product.');
}

async function checkQuickCatalogProduct(browser){
 const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=src.indexOf('  function quickPizzaSizes('),end=src.indexOf('  function organizeCatalogWorkspace(',start);
 assert(start>=0&&end>start);
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*,*::before,*::after{box-sizing:border-box}body{padding:10px;margin:0}input,select,textarea{max-width:100%;min-width:0}.form-control,.form-select{width:100%;display:block}fieldset{width:100%;min-width:0}.row,.d-flex{display:flex;flex-wrap:wrap;gap:8px}.col-12{width:100%;min-width:0}.border{border:1px solid #ccc;padding:8px}[hidden]{display:none!important}@media(min-width:768px){.col-md-6,.col-sm-6{width:calc(50% - 4px)}}</style></head><body><main id="quickHost"></main></body></html>');
  await page.evaluate(({source,pid})=>{
   const content=document.querySelector('#quickHost');
   const $=(q,root=document)=>root.querySelector(q),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
   const state={calls:[],failPublish:true,allowed:true,gastronomic:true,confirm:true,dirty:false,reloads:0,products:[],existingSpec:null};
   window.qaQuickState=state;
   const setup=new Function('content','async function checkCatalogWorkspace(browser){
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8'),src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const css=app.match(/\/\* BEGIN MS_CATALOG_WORKSPACE \*\/([\s\S]*?)\/\* END MS_CATALOG_WORKSPACE \*\//)?.[1];
 const group=app.match(/<script id="mattsystem-client-menu-organization-20261202">([\s\S]*?)<\/script>/)?.[1];
 const choices=app.match(/<select id="businessIndustry"[^>]*>(.*?)<\/select>/s)?.[1];
 assert(css&&group&&choices);
 const industries=[...choices.matchAll(/<option value="([^"]+)">/g)].map(m=>m[1]);
 assert.equal(industries.length,21);
 const begin=src.indexOf('  function catalogScheduleFields(pf){'),end=src.indexOf('  function stopGastroPulse(){',begin);
 const designStart=src.indexOf('  const catalogSections='),designEnd=src.indexOf('  // Private, on-demand gastronomic editor',designStart);
 const gate=src.split('\n').find(l=>l.trim().startsWith('function gastroBusiness(){'));
 const menuAccess=src.split('\n').find(l=>l.trim().startsWith('function menuDraftAccess(){'));
 assert(begin>=0&&end>begin&&designStart>=0&&designEnd>designStart&&gate&&menuAccess);
 const prepStart=src.indexOf('  function preparationCashierAccess(){'),prepEnd=src.indexOf('  function renderPreparationProducts(',prepStart);
 assert(prepStart>=0&&prepEnd>prepStart);
 const page=await browser.newPage({viewport:{width:390,height:844}});
 try{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><style>*,*::before,*::after{box-sizing:border-box}body{margin:0;padding:10px}input,select,textarea{max-width:100%;min-width:0}button{white-space:normal}article{padding:10px}.row{display:flex;flex-wrap:wrap;gap:8px}.col-12{width:100%}.col-6{width:calc(50% - 4px)}.form-control,.form-select{width:100%}.d-flex{display:flex;flex-wrap:wrap;gap:6px}.d-none,[hidden]{display:none!important}.border{border:1px solid #ccc;padding:8px}'+css+'</style><nav class="nav-menu"><a data-page-link="productos" class="nav-link">Disponibilidad</a><a data-page-link="catalogo" class="nav-link" hidden>Mi catálogo online</a><a data-page-link="empleados" class="nav-link">Empleados</a></nav><section id="page-catalogo" class="active"><div id="catalogPageContent"></div></section>');
  await page.evaluate(({group,source,design,gate,menuAccess,preparation})=>{
    window.PanaderiaAuth={user:{role:'admin',businessConfig:{industry:'comercios_generales'}}};window.PanaderiaAuthReady=Promise.resolve();
    new Function(group)();
    const content=document.querySelector('#catalogPageContent'),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const user=()=>window.PanaderiaAuth.user,catalogOwner=()=>user().role==='admin',canModule=key=>key==='delivery'&&window.qaOrders;
    const setup=new Function('content','esc','user','catalogOwner','canModule','money','catalogLink','catalogPageActive',gate+'\n'+menuAccess+'\n'+design+'\n'+preparation+'\n'+
      'let catalogWorkspaceStep="overview";function catalogPageTitle(){return "Mi catálogo online";}function canConfigureCatalog(){return false;}function renderMenuDraft(c){return menuDraftAccess()&&c.available?"<article data-menu-draft>Menú gastronómico</article>":"";}\n'+source+'\nreturn {guide:catalogWorkspaceGuide,appearance(){const form=content.querySelector("[data-erp-form=catalog-settings]");refreshCatalogDesignPreview(form);return catalogAppearanceValues(form);},render(c){catalogWorkspaceStep="overview";content.innerHTML=renderCatalogSettings({catalogSettings:c});organizeCatalogWorkspace(content);}};');
    const api=setup(content,esc,user,catalogOwner,canModule,n=>'Gs. '+n,()=>'/catalogo/qa',()=>true);
    window.qaWorkspace={guide:api.guide,appearance:api.appearance,render(industry,orders,role='admin',settings={}){window.PanaderiaAuth.user={role,businessConfig:{industry}};window.qaOrders=orders;api.render({available:true,enabled:false,accepting:false,ordersAvailable:orders,productIds:[],products:[{id:'a',name:'Producto QA',price:1000,available:true},{id:'b',name:'Otro QA',price:2000,available:false}],profile:{},...settings});}};
    window.confirm=()=>true;
  },{group,source:src.slice(begin,end),design:src.slice(designStart,designEnd),gate,menuAccess,preparation:src.slice(prepStart,prepEnd)});
  await page.waitForFunction(()=>document.querySelector('[data-page-link="productos"]').nextElementSibling?.dataset.pageLink==='catalogo'&&document.querySelector('[data-page-link="catalogo"]').parentElement.dataset.clientNavGroup);
  for(const industry of industries){
    for(const orders of [false,true]){
      await page.evaluate(({industry,orders})=>window.qaWorkspace.render(industry,orders),{industry,orders});
      assert.equal(await page.locator('[data-catalog-step="orders"]').count(),orders?1:0);
      assert.equal(await page.locator('[data-catalog-step="menu"]').count(),orders&&['restaurantes','cafeterias_bares'].includes(industry)?1:0);
      assert.equal(await page.locator('[data-preparation-panel]').count(),orders&&['restaurantes','cafeterias_bares'].includes(industry)?1:0);
      if(orders&&['restaurantes','cafeterias_bares'].includes(industry)){assert.equal(await page.locator('[data-preparation-panel]').isVisible(),false);await page.locator('[data-catalog-step="menu"]').click();assert.equal(await page.locator('[data-preparation-panel]').isVisible(),true);await page.locator('[data-catalog-step="overview"]').click();}
      assert.equal(await page.locator('[data-catalog-step="overview"][aria-pressed="true"]').count(),1);
      assert.equal(await page.locator('[data-catalog-pane]:not([hidden])').count(),1);
      assert.equal(await page.locator('.ms-catalog-industry').textContent(),await page.evaluate(k=>window.qaWorkspace.guide(k).join(' · ').replace(' · '+window.qaWorkspace.guide(k)[1],'') ,industry));
    }
  }
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true));
  assert.equal(await page.locator('[data-catalog-metric="box-seam"]').textContent(),'0');
  assert.equal(await page.locator('[data-erp-form="catalog-settings"]').isVisible(),false);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-jump="products"]').count(),1);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true,'admin',{productIds:['a','b'],imageCount:2,imageLimit:40,enabled:true,accepting:true,profile:{salesMode:'browse',headline:'Servicios'}}));
  for(const [key,value] of [['box-seam','2'],['check-circle','1'],['dash-circle','1'],['image','2 / 40']])assert.equal(await page.locator('[data-catalog-metric="'+key+'"]').textContent(),value);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-copy]').count(),1);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-share]').count(),1);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-jump="contacts"]').count(),0);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true));
  await page.locator('[data-catalog-step="general"]').click();
  await page.locator('#catalogProfile_headline').fill('Servicio QA');
  await page.locator('[data-catalog-step="products"]').click();
  await page.locator('[data-catalog-products-bulk="select"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'2 seleccionados');
  await page.locator('#catalogProductStatus').selectOption('unavailable');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-bulk="clear"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'1 seleccionados');
  await page.locator('#catalogProductStatus').selectOption('all');
  await page.locator('#catalogProductSelection').selectOption('selected');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductSort').selectOption('price-desc');
  assert.equal(await page.locator('[data-catalog-product]').first().getAttribute('data-product-name'),'Otro QA');
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('[data-catalog-products-bulk="select"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'2 seleccionados');
  await page.locator('[data-catalog-step="hours"]').click();
  await page.locator('#scheduleOpen0_0').fill('08:00');
  await page.locator('#scheduleClose0_0').fill('18:00');
  await page.locator('[data-catalog-hours-copy="weekdays"]').click();
  assert.equal(await page.locator('#scheduleOpen4_0').inputValue(),'08:00');
  assert.equal(await page.locator('#scheduleOpen5_0').inputValue(),'');
  await page.locator('[data-catalog-step="general"]').click();
  assert.equal(await page.locator('#catalogProfile_headline').inputValue(),'Servicio QA');
  assert.match(await page.locator('[data-catalog-dirty]').textContent(),/sin guardar/);
  const values=await page.locator('[data-erp-form="catalog-settings"]').evaluate(form=>{const fd=new FormData(form);return {headline:fd.get('profile_headline'),products:fd.getAll('productIds'),hours:fd.get('scheduleOpen4_0')};});
  assert.deepEqual(values,{headline:'Servicio QA',products:['a','b'],hours:'08:00'});
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const key of ['overview','general','products','design','contacts','hours','orders','photos','promotions']){
      await page.locator('[data-catalog-step="'+key+'"]').click();
      assert.equal(await page.locator('[data-catalog-step][aria-pressed="true"]').count(),1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Catalog horizontal overflow at '+width+' '+key);
    }
  }
  await page.locator('[data-catalog-step="design"]').click();
  assert.equal(await page.locator('[data-catalog-branding]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="replace"]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="inherit"]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="hide"]').count(),1);
  assert.equal(await page.locator('[data-catalog-edit-identity]').count(),0);
  const appearance={style:'elegant',font:'serif',buttons:'pill',photos:'portrait',density:'compact',background:'#123456'};
  await page.evaluate(appearance=>window.qaWorkspace.render('empresas_servicios',true,'admin',{profile:{appearance}}),appearance);
  await page.locator('[data-catalog-step="design"]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaWorkspace.appearance()),appearance);
  assert.equal(await page.locator('#catalogDesignPreview').evaluate(el=>el.style.backgroundColor),'rgb(18, 52, 86)');
  await page.locator('#catalogAppearance_style').selectOption('minimal');
  await page.locator('#catalogAppearance_background').fill('#ffffff');
  assert.deepEqual(await page.evaluate(()=>window.qaWorkspace.appearance()),{...appearance,style:'minimal',background:'#ffffff'});
  assert.equal(await page.locator('#catalogDesignPreview').evaluate(el=>el.style.backgroundColor),'rgb(255, 255, 255)');
  await page.locator('#catalogAppearance_background').fill('red');
  assert.equal(await page.locator('#catalogAppearance_background').evaluate(el=>el.validity.patternMismatch),true);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true,'admin',{products:[{id:'a',name:'Café',category:'Bebidas',price:1000,available:true},{id:'b',name:'Pan',category:'Panadería',price:2000,available:false}],media:[{key:'a',featured:true}]}));
  await page.locator('[data-catalog-step="products"]').click();
  await page.locator('#catalogProductSearch').fill('cafe');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductCategory').selectOption('category:Panadería');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductSelection').selectOption('featured');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  assert.match(await page.locator('[data-catalog-dirty]').textContent(),/Configuración guardada/);
  for(const [industry,template] of Object.entries({"comercios_generales":"general","restaurantes":"restaurant","cafeterias_bares":"cafe","panaderias":"bakery","despensas_minimercados":"market","tiendas_ropa_calzados":"fashion","ferreterias":"hardware","electronica_tecnologia":"technology","carnicerias_pollerias":"butcher","fruterias_verdulerias":"fresh","farmacias":"pharmacy","distribuidoras":"distribution","talleres_mecanicos":"workshop","barberias_peluquerias":"salon","centros_estetica":"aesthetics","reparacion_celulares_computadoras":"repair","empresas_servicios":"services","otro_rubro":"custom","minimercados":"minimarket","despensas":"grocery","tiendas":"retail"})){
    await page.evaluate(industry=>window.qaWorkspace.render(industry,true,'admin',{productIds:['a','b']}),industry);
    await page.locator('[data-catalog-step="design"]').click();
    assert.equal(await page.locator('#catalogTemplate').inputValue(),template);
    assert.equal(await page.locator('#catalogTemplate option').count(),21);
    assert.equal(await page.locator('#catalogDesignPreview').getAttribute('data-template'),template);
  }
  await page.evaluate(()=>window.qaWorkspace.render('restaurantes',true,'admin',{profile:{template:'general'}}));
  await page.locator('[data-catalog-step="design"]').click();
  assert.equal(await page.locator('#catalogTemplate').inputValue(),'general','Saved templates must not be overwritten by recommendation');
  await page.evaluate(()=>window.qaWorkspace.render('restaurantes',true,'employee'));
  assert.equal(await page.locator('[data-catalog-step]').count(),0);
  console.log('PASS catalog workspace: 21 industry values, 42 entitlement combinations, ordered navigation, retained form data, bulk product selection, weekday copy, four viewport sizes and owner-only access');
 }finally{await page.close();}
}

// Test the exact shipped HTML before scripts and the actual auth guard with synthetic users.
async function checkPrivateShell(browser){
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 const css=app.match(/<style id="ms-auth-first-paint">([\s\S]*?)<\/style>/)?.[1];
 const start=app.indexOf('// BEGIN MS_AUTH_SHELL_GUARD'),end=app.indexOf('// END MS_AUTH_SHELL_GUARD',start);
 assert(css&&start>=0&&end>start);
 const source=app.slice(start,end);
 const cold=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 try{
  await cold.route('**/*',route=>route.request().url()==='https://auth-shell-qa.invalid/'?route.fulfill({contentType:'text/html; charset=utf-8',body:app}):route.abort());
  const initial=await cold.newPage();
  await initial.goto('https://auth-shell-qa.invalid/',{waitUntil:'domcontentloaded'});
  assert.equal(await initial.locator('.app-shell').count(),1);
  assert(await initial.locator('.app-shell').isHidden(),'Private panel must not appear before JS/credentials');
  assert.equal(await initial.locator('.app-shell').getAttribute('aria-hidden'),'true');
  assert.notEqual(await initial.locator('.app-shell').getAttribute('inert'),null);
 }finally{await cold.close();}
 const page=await browser.newPage();
 try{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><html class="auth-locked"><head><style>'+css+'</style></head><body class="auth-locked"><div class="app-shell" hidden inert aria-hidden="true"><button id="private">Panel privado</button></div><div id="gate"><input id="credentials"></div></body></html>');
  await page.evaluate(source=>{
    const gate=document.querySelector('#gate');
    window.PanaderiaAuth={user:null};
    window.qaGuard=new Function('gate',source+'\nreturn {lockPrivateShell,unlockPrivateShell};')(gate);
    window.qaGuard.lockPrivateShell();
  },source);
  const locked=async()=>{
    assert(await page.locator('.app-shell').isHidden());
    assert.equal(await page.locator('.app-shell').getAttribute('aria-hidden'),'true');
    assert.notEqual(await page.locator('.app-shell').getAttribute('inert'),null);
    assert.equal(await page.locator('html').getAttribute('data-ms-authenticated'),null);
  };
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    await locked();
    for(const invalid of [null,{id:'expired',license:{valid:false}},{id:'revoked',active:false,license:{valid:true}},{id:'missing-license'}]){
      assert(await page.evaluate(user=>{window.PanaderiaAuth.user=user;try{window.qaGuard.unlockPrivateShell(user);return false;}catch(_){return true;}},invalid));
      await locked();
    }
    for(const user of [{id:'verified-owner',license:{valid:true}},{id:'verified-platform',isPlatformAdmin:true}]){
      await page.evaluate(user=>{window.PanaderiaAuth.user=user;window.qaGuard.unlockPrivateShell(user);},user);
      assert(await page.locator('#private').isVisible());
      assert.equal(await page.locator('html').getAttribute('data-ms-authenticated'),'true');
      assert.equal(await page.locator('.app-shell').getAttribute('inert'),null);
      await page.evaluate(()=>{window.PanaderiaAuth.user=null;window.qaGuard.lockPrivateShell();});
      await locked();
    }
    assert(await page.evaluate(()=>{const u={id:'different',license:{valid:true}};window.PanaderiaAuth.user={...u};try{window.qaGuard.unlockPrivateShell(u);return false;}catch(_){return true;}}));
    await locked();
  }
 }finally{await page.close();}
 console.log('PASS real HTML before JavaScript and credentials; actual private shell guard at four widths, invalid sessions, verified users and relock');
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  await checkPrivateShell(browser);
  await checkCatalogWorkspace(browser);
  await checkQuickCatalogProduct(browser);
  await checkPizzaPhotoConfigurator(browser);
  await checkOrderPaymentBrowser(browser);
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  let business={id:bid,slug,name:'Tienda QA',address:'Ciudad del Este',phone:'',hasLogo:true,hasCover:true,coverDescription:'Portada QA',promotion:'Especial de temporada',color:'#176b65',whatsapp:'595981123456',pickup:true,delivery:true,deliveryFee:5000,headline:'Bienvenidos a nuestra tienda',description:'Tu catálogo profesional',city:'Ciudad del Este, Paraguay',hours:'Lun a sáb, 08:00 a 19:00',deliveryInfo:'Consultar zonas de entrega',instagram:'tienda.qa',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención al cliente',number:'595982123456'},{label:'Sucursal Centro',number:'595983123456'}]},failOnce=true,accepting=true;
  const products=[{id:pid,name:'Torta QA',price:12000,category:'Pastelería',available:true,hasImage:true,featured:true,promotion:'Más vendido'},{id:'33333333-3333-4333-8333-333333333333',name:'Producto agotado',price:8000,category:'Otros',available:false}];
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.css'))return route.fulfill({status:200,contentType:'text/css',body:'.leaflet-container{position:relative}.leaflet-control-attribution{font-size:10px}'});
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.js'))return route.fulfill({status:200,contentType:'application/javascript',body:`(()=>{const L={map(el){const m={el,handlers:{},setView(point,zoom){this.center=point;this.zoom=zoom;return this;},on(name,fn){this.handlers[name]=fn;return this;},invalidateSize(){return this;},fire(name,event){this.handlers[name]?.(event);return this;}};window.__qaLeafletMap=m;return m;},tileLayer(){return {addTo(){return this;}};},marker(point){const m={point,handlers:{},addTo(){return this;},on(name,fn){this.handlers[name]=fn;return this;},setLatLng(p){this.point=p;return this;},getLatLng(){return {lat:this.point[0],lng:this.point[1]};},fire(name){this.handlers[name]?.();return this;}};window.__qaLeafletMarker=m;return m;}};window.L=L;})();`});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo/'+slug){const testHtml=html.replace(/ integrity="sha256-[^"]+"/g,'');return route.fulfill({contentType:'text/html; charset=utf-8',body:identity.renderPage(testHtml,{business},origin)});}
   if(url.pathname==='/catalogo/'+slug+'/logo')return route.fulfill({contentType:'image/png',body:png});
   if(url.pathname==='/api/catalog/asset')return route.fulfill({contentType:'image/png',body:png});
   if(url.pathname==='/api/catalog/public')return route.fulfill({json:{business,products,acceptingOrders:accepting}});
   if(url.pathname==='/api/catalog/order'){
    const input=req.postDataJSON();posts.push(input);
    if(failOnce){failOnce=false;return route.abort('failed');}
    const subtotal=input.items.reduce((n,x)=>n+x.quantity*x.expectedPrice,0),fee=input.expectedDeliveryFee;
    return route.fulfill({status:201,json:{orderNumber:'WEB-QA-001',status:'pending',subtotal,deliveryFee:fee,total:subtotal+fee}});
   }
   return route.fulfill({status:404,body:'not found'});
  });
  await page.goto(origin+'/catalogo/'+slug);
  await page.getByRole('heading',{name:'Tienda QA'}).waitFor();
  await page.locator('#brandLogo').waitFor({state:'visible'});
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'),'Tienda QA | Catálogo online');
  assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'),origin+'/api/catalog/asset?slug='+slug+'&key=cover');
  await page.locator('#shopCoverFigure').waitFor({state:'visible'});await page.getByRole('img',{name:'Torta QA'}).waitFor({state:'visible'});assert.equal(await page.locator('#shopPromotion').textContent(),'Especial de temporada');assert.equal(await page.getByText('Más vendido',{exact:true}).count(),1);
  await page.getByRole('heading',{name:'Bienvenidos a nuestra tienda'}).waitFor();
  assert.equal(await page.locator('meta[property="og:description"]').getAttribute('content'),'Tu catálogo profesional');
  assert.equal(await page.locator('#shopContacts a').count(),3);
  assert.equal(new URL(await page.locator('#shopContacts a').nth(1).getAttribute('href')).pathname,'/595982123456');
  const map=new URL(await page.locator('#shopMap').getAttribute('href'));assert.equal(map.origin,'https://www.google.com');assert.equal(map.searchParams.get('query'),'-25.5,-54.6');
  assert.equal(await page.locator('#shopInstagram').getAttribute('href'),'https://www.instagram.com/tienda.qa/');
  assert.match(await page.locator('#shopHours').textContent(),/08:00/);
  for(const width of [320,360,390,768,1024,1440]){
   await page.setViewportSize({width,height:900});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow at '+width);
  }
  // All published templates use the exact same inventory and checkout, including mobile.
  const formats=[["general","Nuestros productos","Buscar productos"],["restaurant","Nuestra carta","Buscar un plato"],["cafe","Bebidas y especialidades","Buscar bebidas o alimentos"],["bakery","Panadería y confitería","Buscar panes, tortas o productos"],["market","Productos del supermercado","Buscar artículos"],["fashion","Nuestras colecciones","Buscar prendas y calzados"],["hardware","Materiales y herramientas","Buscar materiales o herramientas"],["technology","Equipos y accesorios","Buscar equipos o accesorios"],["butcher","Cortes y productos","Buscar cortes o productos"],["fresh","Frutas y verduras","Buscar frutas o verduras"],["pharmacy","Productos publicados","Buscar productos"],["distribution","Mercadería y suministros","Buscar mercadería"],["workshop","Servicios y repuestos","Buscar servicios o repuestos"],["salon","Servicios de belleza","Buscar servicios"],["aesthetics","Tratamientos y servicios","Buscar tratamientos o servicios"],["repair","Reparaciones y repuestos","Buscar reparaciones"],["services","Nuestros servicios","Buscar servicios"],["custom","Productos y servicios","Buscar productos o servicios"],["minimarket","Compra rápida","Buscar un artículo"],["grocery","Artículos de despensa","Buscar artículos"],["retail","Nuestros artículos","Buscar artículos"]];
  const originalBusiness=business;
  for(const [template,heading,search] of formats){
    business={...originalBusiness,template,headline:'',description:''};
    await page.locator('#refreshCatalog').click();
    await page.waitForFunction(({template})=>document.body.dataset.catalogTemplate===template&&!document.querySelector('#refreshCatalog').disabled,{template});
    assert.equal(await page.locator('#productos h2').textContent(),heading);
    assert.equal(await page.locator('#search').getAttribute('placeholder'),search);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Template overflow '+template+' at '+width);
    }
    assert.equal(await page.locator('#catalogGrid .item').count(),2);
    const food=['restaurant','cafe','bakery','butcher','fresh'].includes(template);
    assert.equal(await page.locator('body').getAttribute('data-food-menu'),String(food));
    assert.equal(await page.locator('#restaurantCategories [data-category="Pastelería"]').getAttribute('data-food-icon'),food?'cake':null);
    assert.equal(await page.locator('#restaurantCategories [data-category="Otros"]').getAttribute('data-food-icon'),food?'dish':null);
    assert.equal(await page.locator('#catalogGrid .food-card-copy').count(),food?2:0);
    if(food){assert.equal(await page.locator('#restaurantCategories [data-category="Pastelería"] svg').count(),1);assert.equal(await page.locator('#catalogGrid .food-photo-placeholder').count(),1);}
    const category=page.locator('#restaurantCategories button[data-category="Pastelería"]');
    await category.click();
    assert.equal(await page.locator('#catalogGrid .item').count(),1);
    await page.locator('#restaurantCategories button[data-category=""]').click();
    assert.equal(await page.locator('#catalogGrid .item').count(),2);
    assert.equal(await page.getByRole('button',{name:'Agregar Producto agotado al carrito'}).count(),0);
  }
  business=originalBusiness;
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.catalogTemplate==='general'&&!document.querySelector('#refreshCatalog').disabled);
  console.log('PASS all 21 public catalog templates, 84 responsive viewport combinations and category navigation');
  assert.equal(await page.locator('#cartShortcut').isVisible(),false,'Empty cart must not display a floating icon');
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),true,'Configured WhatsApp remains visible');
  assert.equal(new URL(await page.locator('#whatsappShortcut').getAttribute('href')).pathname,'/595981123456');
  assert.equal(await page.getByRole('button',{name:'Agregar Producto agotado al carrito'}).count(),0);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  assert.equal(await page.locator('#cartShortcut').isVisible(),true);
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'1');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    const boxes=await page.evaluate(()=>[document.querySelector('#whatsappShortcut'),document.querySelector('#cartShortcut')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};}));
    assert(boxes[0].right<boxes[1].left,'Floating buttons must not overlap at '+width);
    for(const box of boxes){assert(box.left>=0&&box.right<=width&&box.top>=0&&box.bottom<=900,'Shortcut outside viewport');assert(box.width>=44&&Math.abs(box.height-box.width)<1,'Shortcut must remain circular');}
  }
  await page.locator('#cartShortcut').click();
  assert.equal(await page.locator('#cartHeading').evaluate(el=>el===document.activeElement),true);
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'2');
  await page.getByRole('button',{name:'Quitar una unidad de Torta QA'}).click();
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'1');
  await page.getByRole('button',{name:'Eliminar Torta QA del carrito'}).click();
  assert.equal(await page.locator('#cartShortcut').isVisible(),false,'Removing last item hides the cart');
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),true);
  console.log('PASS floating cart appears only with items; count, cart navigation and independent WhatsApp shortcut at four screen widths');
  assert.equal(await page.locator('.cart-line').count(),0);
  assert.match(await page.locator('#cartTotal').textContent(),/Gs\.\s*0/);
  assert.equal(await page.locator('#prepareOrder').isDisabled(),true);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  await page.locator('#recipient').fill('Cliente QA');
  await page.locator('#phone').fill('0981123456');
  await page.locator('#method').selectOption('delivery');
  await page.locator('#address').fill('Calle QA 123');
  await page.locator('#deliveryMap').waitFor({state:'visible'});
  await page.waitForFunction(()=>!!window.__qaLeafletMap);
  await page.evaluate(()=>{Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_ok,fail){fail({code:1});}}});document.querySelector('#useDeliveryLocation').click();});
  await page.waitForFunction(()=>document.querySelector('#deliveryLocationStatus').textContent.includes('Permiso de ubicación denegado'));
  assert.equal(await page.locator('#deliveryMap').isVisible(),true,'Map remains available when GPS permission is denied');
  await page.evaluate(()=>window.__qaLeafletMap.fire('click',{latlng:{lat:-25.5171234,lng:-54.6172346}}));
  assert.equal(await page.locator('#deliveryPin').inputValue(),'-25.517123,-54.617235');
  await page.evaluate(()=>window.__qaLeafletMarker.setLatLng([-25.518, -54.618]).fire('dragend'));
  assert.equal(await page.locator('#deliveryPin').inputValue(),'-25.518,-54.618','Dragging the pin must update the exact saved point');
  assert.equal(await page.locator('#deliveryLocationMap').isVisible(),true);
  assert.equal(new URL(await page.locator('#deliveryLocationMap').getAttribute('href')).searchParams.get('query'),'-25.518,-54.618');
  await page.locator('#payment').selectOption('transfer');
  assert.match(await page.locator('#cartTotal').textContent(),/29[.\s]?000/);
  business={...business,deliveryFee:6000};
  await page.locator('#prepareOrder').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('confirmá nuevamente'));
  assert.equal(posts.length,0,'Must confirm changed delivery fee');
  assert.match(await page.locator('#cartTotal').textContent(),/30[.\s]?000/);
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(posts.length,0,'Review must not submit the order');
  assert.match(await page.locator('#orderReviewTotal').textContent(),/30[.\s]?000/);
  assert.match(await page.locator('#orderReviewItems').textContent(),/2 × Torta QA/);
  await page.locator('#orderReviewEdit').click();
  assert.equal(posts.length,0,'Editing must not submit');
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  await page.locator('#orderReviewConfirm').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('Reintentá el mismo pedido'));
  assert.equal(posts.length,1);
  assert.equal(await page.locator('#recipient').isDisabled(),true);
  await page.locator('#prepareOrder').click();
  await page.locator('#receipt').waitFor({state:'visible'});
  assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);
  assert.equal(posts[1].expectedDeliveryFee,6000);assert.equal(posts[1].paymentPreference,'transfer');assert.deepEqual(posts[1].location,{latitude:-25.518,longitude:-54.618});
  assert.match(await page.locator('#receipt').textContent(),/WEB-QA-001/);
  const wa=new URL(await page.locator('#whatsappOrder').getAttribute('href'));
  assert.equal(wa.origin,'https://wa.me');assert.equal(wa.pathname,'/595981123456');assert.match(wa.searchParams.get('text'),/WEB-QA-001/);assert.match(wa.searchParams.get('text'),/transferencia/);
  business={...business,whatsapp:'',contacts:[],delivery:false,pickup:true,latitude:null,longitude:null,address:'',city:'',hours:'',instagram:'',deliveryInfo:''};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#payment').options[1].disabled&&document.querySelector('#method').options.length===1&&document.querySelector('#method').value==='pickup');
  assert.equal(await page.locator('#method option[value=delivery]').count(),0);
  for(const selector of ['#addressField','#deliveryGpsControls','#deliveryFeeRow','#restaurantMethods [data-method=delivery]'])assert.equal(await page.locator(selector).isVisible(),false,selector);
  assert.doesNotMatch(await page.locator('#orderConditions').textContent(),/delivery|envío/i);
  assert.doesNotMatch(await page.locator('#shopServices').textContent(),/delivery/i);
  assert.equal(await page.locator('#payment').inputValue(),'cash');
  assert.equal(await page.locator('#contactCard').isVisible(),false);assert.equal(await page.locator('#locationCard').isVisible(),false);assert.equal(await page.locator('#socialCard').isVisible(),false);assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'No valid contact number means no shortcut');
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.locator('#recipient').fill('Retiro QA');await page.locator('#phone').fill('0981123456');
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(await page.locator('#orderReviewDeliveryRow').isVisible(),false);
  assert.equal(posts.length,2);
  await page.locator('#orderReviewConfirm').click();
  await page.waitForFunction(()=>!document.querySelector('#summary').hidden&&document.querySelector('#whatsappOrder').hidden);
  assert.equal(posts.length,3);assert.equal(posts[2].method,'pickup');assert.equal(posts[2].expectedDeliveryFee,0);
  accepting=false;
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#cartPanel').hidden);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.locator('#cartShortcut').isVisible(),false);
  // Explicit storefront options: no checkout, direct maps, private sections and ordered navigation.
  business={...business,whatsapp:'595981123456',mapUrl:'https://maps.app.goo.gl/Example1',sections:['products','location','faq','about'],faq:'Consultá el horario.',about:'Nuestra historia',template:'restaurant',layout:'list',salesMode:'whatsapp',showPrices:false,showStock:false};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.catalogLayout==='list'&&document.querySelector('#shopMap').getAttribute('href')==='https://maps.app.goo.gl/Example1');
  assert.equal(await page.locator('#catalogGrid .price').count(),0);
  assert.equal(await page.locator('#availability').isVisible(),false);
  assert.equal(await page.locator('#cartPanel').isVisible(),false);
  assert.equal(await page.locator('#contactCard').isVisible(),false);
  assert.equal(await page.locator('#faqCard').isVisible(),true);
  assert.equal(await page.locator('#aboutCard').isVisible(),true);
  // Restaurant templates intentionally name the menu Carta, rather than the general retail label Productos.
   assert.deepEqual(await page.locator('#shopNav a').allTextContents(),['Carta','Información']);
  assert.deepEqual(await page.locator('#shopInfoNav a').allTextContents(),['Ubicación','Preguntas frecuentes','Nosotros']);
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'A hidden contact section must not expose a floating contact link');
  assert.equal(await page.locator('#catalogGrid a.wa').count(),2);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Custom storefront overflow '+width);}
  business={...business,mapUrl:'https://maps.app.goo.gl.evil.test/x'};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#shopMap').hidden);
  // Appearance is optional, isolated and safely reset when missing or invalid.
  business={...business,layout:'grid',color:'#ffffff',appearance:{style:'elegant',font:'serif',buttons:'pill',photos:'portrait',density:'compact',background:'#000000'}};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.appearanceStyle==='elegant'&&!document.querySelector('#refreshCatalog').disabled);
  const theme=await page.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor,ink:getComputedStyle(document.body).color,hero:getComputedStyle(document.querySelector('.top')).color,photo:getComputedStyle(document.querySelector('.product-photo')).aspectRatio,font:getComputedStyle(document.body).fontFamily,button:getComputedStyle(document.querySelector('#refreshCatalog')).borderRadius}));
  assert.deepEqual({bg:theme.bg,ink:theme.ink,hero:theme.hero,photo:theme.photo,button:theme.button},{bg:'rgb(0, 0, 0)',ink:'rgb(255, 255, 255)',hero:'rgb(0, 0, 0)',photo:'3 / 4',button:'28px'});
  assert.match(theme.font,/Georgia/);
  for(const [style,photos,density] of [['minimal','square','compact'],['modern','wide','comfortable'],['commercial','portrait','default'],['classic','default','default']]){
    business={...business,appearance:{style,photos,density}};
    await page.locator('#refreshCatalog').click();
    await page.waitForFunction(style=>(document.body.dataset.appearanceStyle||'classic')===style&&!document.querySelector('#refreshCatalog').disabled,style);
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Appearance overflow '+style+' '+width);}
  }
  business={...business,color:'#176b65',appearance:{style:'bad',font:'url(x)',buttons:'bad',photos:'bad',density:'bad',background:'url(https://example.invalid)'}};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>!document.querySelector('#refreshCatalog').disabled&&document.documentElement.style.getPropertyValue('--catalog-brand')==='#176b65');
  assert.equal(await page.evaluate(()=>[...document.body.attributes].filter(a=>a.name.startsWith('data-appearance-')).length),0);
  assert.equal(await page.evaluate(()=>document.body.style.getPropertyValue('--catalog-custom-bg')),'');
  console.log('PASS catalog appearance: preferences, safe fallback, extreme colors and responsive styles');
  // Gastronomic menu: two configurations of the same dish, correct per-size totals,
  // server-side quote parity, availability changes, and a real submitted payload.
  const gastro=await browser.newPage({viewport:{width:390,height:844}}),gastroErrors=[],gastroPosts=[];
  gastro.on('pageerror',e=>gastroErrors.push(e.message));
  const spec={sizes:[{id:'mediana',label:'Mediana',price:45000,maxFlavors:1,available:true},{id:'familiar',label:'Familiar',price:80000,maxFlavors:2,available:true}],groups:[{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'catupiry',label:'Catupiry',extra:10000,bySize:{familiar:12000},available:true}]},{id:'bordes',label:'Bordes',kind:'options',min:0,max:1,pricing:'sum',options:[{id:'cheddar',label:'Cheddar',extra:8000,bySize:{},available:true}]}],allowNotes:true};
  let gastroBusiness={id:bid,slug:'qa-pizza',name:'Pizzería QA',menuType:'gastronomic',pickup:true,delivery:false,deliveryFee:0,whatsapp:'',salesMode:'orders',template:'restaurant',deliveryInfo:'Delivery a domicilio'};
  let dish={id:pid,name:'Pizza QA',price:45000,category:'Pizzas',available:true,menuSpec:spec};
  await gastro.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==='/catalogo/qa-pizza')return route.fulfill({contentType:'text/html',body:identity.renderPage(html,{business:gastroBusiness},origin)});
    if(url.pathname==='/api/catalog/public')return route.fulfill({json:{business:gastroBusiness,products:[dish],acceptingOrders:true}});
    if(url.pathname==='/api/catalog/order'){
      const payload=require('../lib/catalog-orders').normalizeOrder(route.request().postDataJSON());
      for(const item of payload.items){assert.equal(item.productId,pid);assert.equal(require('../lib/catalog-menu').quoteMenuSelection(dish.menuSpec,item.selection,dish.price).unitPrice,item.expectedPrice);}
      gastroPosts.push(payload);const subtotal=payload.items.reduce((a,x)=>a+x.quantity*x.expectedPrice,0);
      return route.fulfill({status:201,json:{orderNumber:'WEB-PIZZA-QA',subtotal,total:subtotal,status:'pending'}});
    }
    return route.fulfill({status:404,body:'Not found'});
  });
  await gastro.goto(origin+'/catalogo/qa-pizza');
  await gastro.waitForFunction(()=>document.querySelector('#method').options.length===1&&document.querySelector('#shopDeliveryTitle').textContent==='Retiro en el local');
  assert.equal(await gastro.locator('#restaurantCategories [data-category="Pizzas"]').getAttribute('data-food-icon'),'pizza');
  assert.equal(await gastro.locator('#method option[value=delivery]').count(),0);
  assert.equal(await gastro.locator('#restaurantMethods [data-method=delivery]').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),false);
  assert.doesNotMatch(await gastro.locator('#shopDeliveryInfo').textContent(),/delivery|envío/i);
  gastroBusiness={...gastroBusiness,delivery:true,deliveryFee:5000};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#method option[value=delivery]')!==null);
  await gastro.locator('#method').selectOption('delivery');
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),true);
  await gastro.locator('#address').fill('Dirección de prueba');
  gastroBusiness={...gastroBusiness,delivery:false};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#method').value==='pickup'&&!document.querySelector('#method option[value=delivery]'));
  assert.equal(await gastro.locator('#address').inputValue(),'');
  assert.equal(await gastro.locator('#addressField').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryFeeRow').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryLocationMap').getAttribute('href'),null);
  assert.doesNotMatch(await gastro.locator('#shopDeliveryInfo').textContent(),/delivery|envío/i);

  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  const dialog=gastro.locator('#menuDialog');
  await dialog.waitFor({state:'visible'});
  assert(await gastro.locator('#menuAdd').isDisabled());
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert(await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').isDisabled(),'One flavor in medium');
  await dialog.locator('input[value=familiar]').check();
  await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').check();
  assert(await gastro.locator('#menuAdd').isDisabled(),'Both halves required');
  await dialog.locator('[data-pizza-flavor="2"]').selectOption('catupiry');
  assert.equal(await dialog.locator('.pizza-part[data-side="left"]').count(),1);
  assert.equal(await dialog.locator('.pizza-part[data-side="right"]').count(),1);
  assert.match(await dialog.locator('#pizzaPhotoLabels').textContent(),/Mitad 1: Muzzarella.*Mitad 2: Catupiry/);
  await dialog.locator('input[value=cheddar]').check();
  await gastro.locator('#menuNotes').fill('Sin cebolla');
  assert.match(await gastro.locator('#menuPrice').textContent(),/100[.\s]?000/);
  for(const width of [320,390,768,1440]){await gastro.setViewportSize({width,height:900});assert(await gastro.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Gastro dialog overflow '+width);}
  await gastro.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await gastro.locator('#cartLines').textContent(),/Sin cebolla/);
  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert.equal(await dialog.locator('.pizza-part[data-side="full"]').count(),1);
  assert.match(await gastro.locator('#menuPrice').textContent(),/45[.\s]?000/);
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  assert.match(await gastro.locator('#cartTotal').textContent(),/145[.\s]?000/);
  dish={...dish,menuSpec:{...spec,sizes:spec.sizes.map(s=>s.id==='familiar'?{...s,price:81000}:s)}};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('cambiaron'));
  assert(await gastro.locator('#prepareOrder').isDisabled());
  assert.equal(gastroPosts.length,0);
  await gastro.locator('.cart-line').first().getByRole('button',{name:'Eliminar Pizza QA del carrito'}).click();
  assert.equal(await gastro.locator('.cart-line').count(),1);
  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  await dialog.locator('input[value=familiar]').check();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('catupiry');
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  await gastro.locator('#recipient').fill('Cliente QA');await gastro.locator('#phone').fill('0981123456');
  await gastro.locator('#prepareOrder').click();
  await gastro.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,0,'Pizza review cannot create an order');
  assert.equal(await gastro.locator('#orderReviewItems .review-item').count(),2);
  assert.match(await gastro.locator('#orderReviewTotal').textContent(),/138[.\s]?000/);
  assert.match(await gastro.locator('#orderReviewItems').textContent(),/Familiar/);
  for(const width of [320,390,768,1440]){await gastro.setViewportSize({width,height:900});assert(await gastro.locator('#orderReviewDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Review dialog overflow '+width);}
  await gastro.locator('#orderReviewConfirm').click();
  await gastro.locator('#receipt').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,1);assert.equal(gastroPosts[0].items.length,2);
  assert.equal(gastroPosts[0].items.find(i=>i.selection.sizeId==='familiar').expectedPrice,93000);
  assert.deepEqual(gastroErrors,[]);await gastro.close();
  console.log('PASS gastronomic public cart: two configurations, size flavor limits, size prices, extras, notes, price refresh, actual submission and four viewports.');

  // Test the legacy public availability catalog without ordering modules.
  const legacy=await browser.newPage({viewport:{width:390,height:844}}),legacyErrors=[],assetRequests=[];
  legacy.on('pageerror',e=>legacyErrors.push(e.message));
  await legacy.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(url.pathname==='/api/data')return route.fulfill({json:{business:{id:bid,name:'Disponibilidad QA'},products,acceptingOrders:false}});
   if(url.pathname==='/api/catalog/asset'){assetRequests.push(url.search);return route.fulfill({contentType:'image/png',body:png});}
   return route.fulfill({status:404,body:'Not found'});
  });
  await legacy.goto(origin+'/catalogo.html?businessId='+bid);
  await legacy.getByRole('img',{name:'Torta QA'}).waitFor({state:'visible'});
  assert.equal(await legacy.getByRole('img',{name:'Torta QA'}).getAttribute('src'),'/api/catalog/asset?businessId='+bid+'&key='+pid);
  await legacy.waitForFunction(()=>document.querySelector('.product-photo')?.complete);
  assert(assetRequests.some(q=>q.includes('businessId='+bid)&&q.includes('key='+pid)));
  assert.equal(await legacy.locator('#cartPanel').isVisible(),false);
  for(const width of [320,390,768,1440]){
   await legacy.setViewportSize({width,height:900});
   assert(await legacy.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Legacy catalog overflow '+width);
  }
  assert.deepEqual(legacyErrors,[]);
  await legacy.close();

  // Execute the real Availability form handlers and compressor in Chromium.
  // Only the session and backend persistence are synthetic; no customer data is touched.
  const app=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
  const erp=fs.readFileSync(path.join(__dirname,'..','erp-modules.js'),'utf8');
  const formStart=app.indexOf('  let msAvailabilityPhotoRevision='),formEnd=app.indexOf("  $('#copyCatalogLink')?.addEventListener",formStart);
  const gateStart=app.indexOf('  const BUSINESS_MODULE_META='),gateEnd=app.indexOf('  function clientOperationalKeys(',gateStart);
  const compressionStart=erp.indexOf('  async function compressCatalogImage('),compressionEnd=erp.indexOf('  function refreshCatalogMediaEditor(',compressionStart);
  assert(formStart>=0&&formEnd>formStart&&gateStart>=0&&gateEnd>gateStart&&compressionStart>=0&&compressionEnd>compressionStart);
  const photo=await browser.newPage({viewport:{width:390,height:900}}),photoErrors=[];
  photo.on('pageerror',e=>photoErrors.push(e.message));await photo.route('**/*',r=>r.abort());
  await photo.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body data-ms-client-session="true" data-ms-client-plan="basic" data-ms-experience="simple"><main class="page-content"></main></body></html>');
  await photo.evaluate(app=>{
   const source=new DOMParser().parseFromString(app,'text/html');
   for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const section=source.getElementById('page-productos');section.classList.add('active');document.querySelector('main').append(section);
  },app);
  const harness=[
   "const $=s=>document.querySelector(s);let state={products:[]},cloudReady=true,cloudSaving=false,cloudConflict=false,cloudSaveTimer=null,pending=false;",
   "const setText=(s,v)=>{const n=$(s);if(n)n.textContent=v;};const notify=m=>window.qa.lastNotice=m;const updateCounters=()=>{};const msDailyMatches=()=>true;const escapeHTML=v=>String(v??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));const money=String,parseGsAmount=Number,makeId=()=> '22222222-2222-4222-8222-222222222222';const confirmDelete=()=>true;",
   "window.qa={calls:[],stored:{},stocks:{},records:[],failPhoto:false,lastNotice:''};const saveState=()=>{pending=true;return true;};const cloudHasPendingWrite=()=>pending;async function flushCloudWrite(){window.qa.records=JSON.parse(JSON.stringify(state.products));window.qa.calls.push('sync');pending=false;}",
   "window.PanaderiaAuth={user:null,api:async(url,options)=>{const q=window.qa;if(url==='/api/business/availability-stock'){if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.productId))throw Error('Stock product not synchronized');if((q.stocks[p.productId]??0)!==p.expectedStock)throw Error('Stock changed');q.calls.push({stockChange:p});q.stocks[p.productId]=p.quantity;return {stock:p.quantity};}return {canManage:window.PanaderiaAuth.user?.role==='admin',branchName:'Sucursal QA',products:q.records.map(r=>({id:r.id,stock:q.stocks[r.id]??0}))};}if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.key))throw Error('Product not synchronized');q.calls.push(p);if(q.failPhoto){q.failPhoto=false;throw Error('Límite alcanzado');}if(p.imageAction==='remove')delete q.stored[p.key];else q.stored[p.key]=p.image;return {hasImage:!!q.stored[p.key]};}const k=new URL(url,'https://qa.test').searchParams.get('key');return {hasImage:!!q.stored[k],image:q.stored[k],imageCount:Object.keys(q.stored).length,imageLimit:100};}};"
  ].join('\n');
  await photo.addScriptTag({content:harness+'\n'+app.slice(gateStart,gateEnd)+'\n'+erp.slice(compressionStart,compressionEnd)+'\n'+app.slice(formStart,formEnd)+'\nwindow.qaUser=(u)=>{window.PanaderiaAuth.user=u;window.dispatchEvent(new Event("panaderia:authenticated"));renderProducts();};window.qaState=()=>state.products;'});
  const owner={id:'owner-qa',businessId:bid,role:'admin',license:{valid:true,isTrial:true,plan:'basic',modules:['dashboard','products']},businessConfig:{modules:['dashboard','products']}};
  for(const plan of ['basic','professional','enterprise'])for(const isTrial of [true,false]){
   await photo.evaluate(u=>window.qaUser(u),{...owner,license:{...owner.license,plan,isTrial}});
   assert(await photo.locator('#msAvailabilityPhoto').isVisible(),'Photo hidden for '+plan+'/'+isTrial);
  }
  for(const width of [320,390,768,1440]){
   await photo.setViewportSize({width,height:900});
   const rect=await photo.locator('#msAvailabilityPhoto').boundingBox();
   assert(rect&&rect.x>=-1&&rect.x+rect.width<=width+2,'Photo input overflow '+width);
  }
  await photo.evaluate(u=>window.qaUser(u),owner);
  await photo.waitForFunction(()=>!document.querySelector('#productStock').disabled&&document.querySelector('#msAvailabilityStockStatus').textContent.includes('Stock actualizado'));
  const file=Buffer.from(await photo.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=100;const ctx=c.getContext('2d');ctx.fillStyle='#176b65';ctx.fillRect(0,0,160,100);return c.toDataURL('image/png').split(',')[1];}),'base64');
  const attachment={name:'qa.png',mimeType:'image/png',buffer:file};
  await photo.locator('#productName').fill('Producto con foto');
  await photo.locator('#productPrice').fill('10000');
  await photo.locator('#productStock').fill('5');
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  const created=await photo.evaluate(()=>({records:window.qa.records,calls:window.qa.calls}));
  assert.equal(created.records.length,1);assert.equal(created.records[0].id,pid);assert(!('image' in created.records[0]));
  assert.equal(created.calls[0],'sync');assert.deepEqual(created.calls[1].stockChange,{productId:pid,quantity:5,expectedStock:0});assert.equal(created.calls[2].imageAction,'replace');
  assert.match(created.calls[2].image,/^data:image\/(jpeg|webp);base64,/);
  assert(Buffer.from(created.calls[2].image.split(',')[1],'base64').length<=96*1024);
  assert.match(await photo.locator('#productsTableBody').textContent(),/En stock.*5 disponibles/);
  assert.equal(await photo.evaluate(()=>window.qa.stocks[window.qa.records[0].id]),5);
  await photo.locator('[data-edit-product]').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía guardada.'));
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  await photo.evaluate(()=>{window.qa.failPhoto=true;window.qa.lastNotice='';});
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía pendiente'));
  assert.equal(await photo.locator('#productId').inputValue(),pid);
  assert.equal(await photo.locator('#msAvailabilityPhoto').evaluate(n=>n.files.length),1);
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  assert.equal((await photo.evaluate(()=>window.qaState())).length,1);
  await photo.locator('[data-edit-product]').click();
  await photo.waitForFunction(()=>!document.querySelector('#msAvailabilityRemoveLabel').hidden);
  assert.equal(await photo.locator('#productStock').inputValue(),'5');
  await photo.locator('#productStock').fill('0');
  await photo.locator('#msAvailabilityRemovePhoto').check();
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto actualizado y fotografía quitada.');
  assert.equal(await photo.evaluate(()=>Object.keys(window.qa.stored).length),0);
  assert.match(await photo.locator('#productsTableBody').textContent(),/Sin stock.*0 disponibles/);
  assert.deepEqual(await photo.evaluate(()=>window.qa.calls.filter(c=>c.stockChange).map(c=>c.stockChange)),[{productId:pid,quantity:5,expectedStock:0},{productId:pid,quantity:0,expectedStock:5}]);
  for(const user of [{...owner,role:'employee',permissions:{'products.manage':true}},{...owner,role:'supervisor',permissions:{'products.manage':true}},{...owner,isPlatformAdmin:true},{...owner,license:{...owner.license,valid:false}},{...owner,license:{...owner.license,modules:['dashboard']}}]){
   await photo.evaluate(u=>window.qaUser(u),user);
   assert(!(await photo.locator('#msAvailabilityPhoto').isVisible()),'Unauthorized photo input visible');
  }
  assert.deepEqual(photoErrors,[]);await photo.close();
  console.log('PASS availability photo and real-stock browser: actual form, six license/trial cases, four viewports, real compression, product-stock-photo persistence order, compare-and-set quantities, retry without duplicate, replacement, removal, positive and zero stock labels, denied roles and legacy public product image.');


  // Real owner draft controls, mocked authenticated transport with server-side validator.
  const menuLib=require('../lib/catalog-menu'),menuSrc=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
  const start=menuSrc.indexOf('  function menuDraftAccess(){'),end=menuSrc.indexOf('  function renderCatalogSettings(data){',start);
  assert(start>=0&&end>start);
  const industryGate=menuSrc.split('\n').find(line=>line.trim().startsWith('function gastroBusiness(){'));
  assert(industryGate,'Actual industry gate must exist');
  const editorPage=await browser.newPage({viewport:{width:390,height:844}}),editorErrors=[],menuCalls=[];
  editorPage.on('pageerror',e=>editorErrors.push(e.message));
  await editorPage.route(origin+'/editor-qa',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:12px;font:16px system-ui}input,select,button{max-width:100%}label{display:block}input:not([type=checkbox]),select{display:block;width:100%}.border{border:1px solid #ddd}.p-3{padding:12px}.p-2{padding:8px}[hidden]{display:none!important}</style><main id="editor"></main>'}));
  let draftType='commercial',draftSpec=null,prepState={enabled:false,unassigned:1,products:[{id:pid,name:'Pizza QA',category:'Pizzas',area:'unassigned'}]};
  await editorPage.exposeFunction('qaMenuApi',async (url,options)=>{
    menuCalls.push({url,options});const body=options.body?JSON.parse(options.body):null;
    if(url==='/api/business/catalog-preparation'){if(body){assert.deepEqual(body,{enabled:true,products:[{id:pid,area:'kitchen'}]});prepState={enabled:true,unassigned:0,products:[{id:pid,name:'Pizza QA',category:'Pizzas',area:'kitchen'}]};}return prepState;}
    if(body){const data=menuLib.normalizeDraft(body);if(data.action==='type')draftType=data.type;else{assert.equal(data.key,pid);assert.equal(draftType,'gastronomic');draftSpec=data.spec;}}
    const key=body?.key||new URL(url,origin).searchParams.get('key');
    return {type:draftType,key,spec:key?draftSpec:null,draftOnly:true};
  });
  await editorPage.goto(origin+'/editor-qa');
  await editorPage.evaluate(({source,industryGate,pid})=>{
    const $=(selector,root=document)=>root.querySelector(selector);
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let permitted=true,scope='owner-a',industry='restaurantes';
    const catalogOwner=()=>permitted,canModule=key=>permitted&&key==='delivery',erpScope=()=>scope,user=()=>({businessConfig:{industry}});
    window.PanaderiaAuth={api:(url,options)=>window.qaMenuApi(url,options)};
    // Load the exact editor implementation without unrelated application boot code.
    const setup=new Function('$','esc','catalogOwner','canModule','erpScope','user','pid',industryGate+'\n'+source+'\nconst c={available:true,products:[{id:pid,name:"Pizza QA",category:"Pizzas",price:45000}]}; document.querySelector("#editor").innerHTML=renderMenuDraft(c)+renderPreparationSettings(c);function canConfigureCatalog(){return catalogOwner();}function catalogPageActive(){return true;}document.addEventListener("click",e=>{const b=e.target.closest("[data-preparation-action]");if(b)handlePreparationClick(b);});document.addEventListener("click",handleMenuDraftClick);document.addEventListener("input",markMenuDraftDirty);window.qaMenuRender=()=>renderMenuDraft(c);');
    setup($,esc,catalogOwner,canModule,erpScope,user,pid);window.qaDeny=()=>{permitted=false;scope='employee';};window.qaIndustry=value=>{industry=value;};
  },{source:menuSrc.slice(start,end),industryGate,pid});
  await editorPage.locator('[data-preparation-action=load]').click();
  await editorPage.locator('[data-preparation-product]').waitFor({state:'visible'});
  await editorPage.locator('[data-preparation-enabled]').check();
  await editorPage.locator('[data-preparation-product]').selectOption('kitchen');
  await editorPage.locator('[data-preparation-action=save]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-preparation-status]').textContent.includes('Áreas guardadas'));
  assert.equal(prepState.enabled,true);
  assert.equal(await editorPage.locator('[data-preparation-product]').inputValue(),'kitchen');
  await editorPage.locator('[data-menu-action=open]').click();
  await editorPage.locator('#msMenuType').waitFor({state:'visible'});
  assert.equal(await editorPage.locator('[data-menu-gastro]').isVisible(),false);
  await editorPage.locator('#msMenuType').selectOption('gastronomic');
  await editorPage.locator('[data-menu-action=type]').click();
  await editorPage.locator('#msMenuProduct').waitFor({state:'visible'});
  await editorPage.locator('#msMenuProduct').selectOption(pid);
  await editorPage.locator('[data-menu-action=load]').click();
  await editorPage.locator('[data-menu-product]').waitFor({state:'visible'});
  await editorPage.locator('[data-menu-action=add-size]').click();
  const size=editorPage.locator('[data-menu-size]');
  await size.locator('[data-menu-value=label]').fill('Familiar');
  await size.locator('[data-menu-value=price]').fill('80000');
  await size.locator('[data-menu-value=maxFlavors]').fill('2');
  await editorPage.locator('[data-menu-action=add-flavors]').click();
  let group=editorPage.locator('[data-menu-group]').first();
  await group.locator('[data-menu-option] [data-menu-value=label]').first().fill('Muzzarella');
  await group.locator('[data-menu-action=add-option]').click();
  await group.locator('[data-menu-option] [data-menu-value=label]').last().fill('Catupiry');
  await group.locator('[data-menu-option] [data-menu-value=extra]').last().fill('10000');
  await group.locator('[data-menu-value=max]').fill('2');
  await group.locator('[data-menu-option]').last().locator('summary').click();
  await group.locator('[data-menu-option]').last().locator('[data-menu-size-ref]').fill('12000');
  await editorPage.locator('[data-menu-action=add-group]').click();
  group=editorPage.locator('[data-menu-group]').last();
  await group.locator('[data-menu-value=label]').first().fill('Borde');
  await group.locator('[data-menu-option] [data-menu-value=label]').fill('Cheddar');
  await group.locator('[data-menu-option] [data-menu-value=extra]').fill('8000');
  await editorPage.locator('[data-menu-action=save]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-status]').textContent.includes('Borrador del plato guardado'));
  assert.equal(draftSpec.sizes[0].price,80000);assert.equal(draftSpec.groups[0].options.length,2);
  assert.equal(draftSpec.groups[0].options[1].bySize[draftSpec.sizes[0].id],12000);
  assert.equal(menuLib.quoteMenuSelection(draftSpec,{sizeId:draftSpec.sizes[0].id,choices:{[draftSpec.groups[0].id]:draftSpec.groups[0].options.map(o=>o.id),[draftSpec.groups[1].id]:[draftSpec.groups[1].options[0].id]},notes:'Sin cebolla'},45000).unitPrice,100000);
  for(const width of [320,390,768,1440]){await editorPage.setViewportSize({width,height:900});assert(await editorPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Menu editor overflow '+width);}
  await editorPage.locator('[data-menu-action=load]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-status]').textContent.includes('Borrador guardado cargado'));
  assert.equal(await editorPage.locator('[data-menu-size] [data-menu-value=label]').inputValue(),'Familiar');
  await editorPage.locator('#msMenuType').selectOption('commercial');
  await editorPage.locator('[data-menu-action=type]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-gastro]').hidden);
  assert(draftSpec,'Changing type must preserve the saved draft');
  const beforeDenied=menuCalls.length;
  await editorPage.evaluate(()=>{window.qaIndustry('ferreterias');document.querySelector('[data-menu-action=type]').click();});
  assert.equal(await editorPage.evaluate(()=>window.qaMenuRender()),'','Non-gastronomic industry cannot configure dishes');
  assert.equal(menuCalls.length,beforeDenied);
  await editorPage.evaluate(()=>window.qaIndustry('cafeterias_bares'));
  assert.match(await editorPage.evaluate(()=>window.qaMenuRender()),/Menú gastronómico/);
  await editorPage.evaluate(()=>{window.qaDeny();document.querySelector('[data-menu-action=type]').click();});
  assert.equal(await editorPage.evaluate(()=>window.qaMenuRender()),'');
  assert.equal(menuCalls.length,beforeDenied);
  assert.deepEqual(editorErrors,[]);await editorPage.close();
  console.log('PASS gastronomic draft editor: actual controls, private mode, sizes, flavors, per-size pricing, reload, preserved drafts and denied roles.');

  assert.deepEqual(errors,[]);
  console.log('Catalog browser QA passed: 6 viewports, logo, metadata, delivery fee reconfirmation, retry identity, WhatsApp, cash pickup and hidden inactive checkout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
,'esc','state','pid',
    'let catalogDraftBusy=false,catalogDraftReady=true,catalogDraft=null,catalogPageData={available:true,enabled:false,accepting:false,productIds:[],ordersAvailable:true},cache={},catalogWorkspaceStep="overview";'+
    'const canConfigureCatalog=()=>state.allowed,allowed=()=>state.allowed,gastroBusiness=()=>state.gastronomic,menuDraftAccess=()=>state.gastronomic,erpScope=()=>"qa-owner",catalogPageActive=()=>true,catalogWorkspaceOtherDraft=()=>state.dirty,money=n=>"Gs. "+n;'+
    'let seq=0;const menuNewId=()=>"quick"+(++seq),pizzaBorderGroupId="ms-pizza-border-paid-v2";'+
    'const loadCatalogPage=async()=>{state.reloads++;const p=content.querySelector("[data-quick-note]");if(p)p.textContent="";};'+
    'window.confirm=()=>state.confirm;window.PanaderiaAuth={api:async(url,options)=>{const body=options.body?JSON.parse(options.body):null;state.calls.push({url,body});if(url.includes("/erp?"))return {product:{id:pid}};if(url.endsWith("catalog-media"))return {ok:true};if(url.endsWith("catalog-preparation"))return {enabled:true,products:body.products};if(url.includes("catalog-menu-draft?key="))return {key:pid,spec:structuredClone(state.existingSpec)};if(url.endsWith("catalog-quick-publish")){if(state.failPublish){state.failPublish=false;throw Error("QA connection failed");}state.existingSpec=structuredClone(body.spec);return {published:true,key:pid};}throw Error("Unexpected route "+url);}};'+
    source+'\nreturn ()=>{content.replaceChildren();catalogPageData.products=state.products;const pane=catalogQuickProductPane(content,catalogPageData);if(pane)content.append(pane);};');
   window.qaQuickRender=setup(content,$,esc,state,pid);window.qaQuickRender();
  },{source:src.slice(start,end),pid});
  const form=page.locator('[data-catalog-quick-form]');
  assert.equal(await form.isVisible(),true);
  await page.locator('[data-quick-toggle]').click();
  assert.equal(await form.isVisible(),false);
  await page.locator('[data-quick-toggle]').click();
  assert.equal(await form.isVisible(),true);
  await form.locator('[name=quickType]').selectOption('pizza');
  assert.equal(await form.locator('[data-quick-pizza]').isVisible(),true);
  assert.equal(await form.locator('[name=quickPrice]').isDisabled(),true);
  await form.locator('[name=quickName]').fill('Pizza QA');
  for(const [i,price] of ['25000','40000','55000','80000'].entries())await form.locator('[name=quickSize'+i+']').fill(price);
  await form.locator('[name=quickBorder2]').fill('7000');
  await form.locator('[data-quick-add-flavor="Mozzarella"]').click();
  await form.locator('[data-quick-add-flavor="Pepperoni"]').click();
  await form.locator('[data-quick-add-flavor="Mozzarella"]').click();
  assert.equal(await form.locator('[name=quickFlavors]').inputValue(),'Mozzarella\nPepperoni');
  assert.match(await form.locator('[data-quick-preview-price]').textContent(),/25000/);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Quick product form overflow '+width);
  }
  const publish=form.locator('[data-quick-intent=publish]');
  await page.evaluate(()=>window.qaQuickState.confirm=false);
  await publish.click();assert.equal(await page.evaluate(()=>window.qaQuickState.calls.length),0,'Cancelled publication must not write');
  await page.evaluate(()=>{window.qaQuickState.confirm=true;window.qaQuickState.dirty=true;});
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-status]').textContent.includes('Guardá primero'));
  assert.equal(await page.evaluate(()=>window.qaQuickState.calls.length),0,'Dirty unrelated form must not write');
  await page.evaluate(()=>window.qaQuickState.dirty=false);
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-status]').textContent.includes('QA connection failed'));
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-note]').textContent.includes('Producto publicado'));
  const calls=await page.evaluate(()=>window.qaQuickState.calls),creates=calls.filter(x=>x.url.includes('/erp?')),publications=calls.filter(x=>x.url.endsWith('catalog-quick-publish'));
  assert.equal(creates.length,1,'Retry must reuse saved product');
  assert.equal(publications.length,2);
  const preparations=calls.filter(x=>x.url.endsWith('catalog-preparation'));
  assert.ok(preparations.length>=1);
  assert.ok(preparations.every(x=>x.body.products[0].area==='kitchen'&&x.body.products[0].id===pid));
  const menu=require('../lib/catalog-menu'),spec=menu.normalizeSpec(publications[1].body.spec);
  assert.equal(publications[1].body.confirmed,true);assert.equal(publications[1].body.key,pid);
  assert.deepEqual(spec.sizes.map(x=>x.price),[25000,40000,55000,80000]);
  assert.equal(menu.quoteMenuSelection(spec,{sizeId:spec.sizes[2].id,choices:{[spec.groups[0].id]:['with-border'],[spec.groups[1].id]:spec.groups[1].options.map(o=>o.id)},notes:''},25000).unitPrice,62000);
  assert.deepEqual(spec.sizes.map(s=>spec.groups[0].options[0].bySize[s.id]),[0,0,7000,0]);
  for(const border of ['with-border','without-border'])assert.equal(menu.quoteMenuSelection(spec,{sizeId:spec.sizes[0].id,choices:{[spec.groups[0].id]:[border],[spec.groups[1].id]:[spec.groups[1].options[0].id]},notes:''},25000).unitPrice,25000,'Zero surcharge must remain a valid free-border option');
  assert.equal(await page.evaluate(()=>window.qaQuickState.reloads),1);
  // Reopen the actual existing product, retain its identity and preserve other fields.
  await page.evaluate(pid=>{window.qaQuickState.products=[{id:pid,name:'Pizza QA',category:'Pizzas',price:25000,available:true}];window.qaQuickRender();},pid);
  await page.locator('[data-quick-existing-pizza]').click();
  await form.locator('[name=quickExisting]').selectOption(pid);
  await page.waitForFunction(()=>document.querySelector('[data-quick-existing-note]').textContent.includes('Configuración guardada cargada'));
  assert.equal(await form.locator('[name=quickName]').inputValue(),'Pizza QA');
  assert.equal(await form.locator('[name=quickName]').evaluate(el=>el.readOnly),true);
  assert.equal(await form.locator('[name=quickBorder2]').inputValue(),'7000');
  assert.equal(await form.locator('[name=quickBorder0]').inputValue(),'0');
  await form.locator('[name=quickBorder0]').fill('2500');
  await form.locator('[data-quick-copy-border]').click();
  assert.equal(await form.locator('[name=quickBorder2]').inputValue(),'2500');
  await form.locator('[name=quickBorder2]').fill('3500');
  // Simulate concurrent editing; the stale form must not publish.
  const before=await page.evaluate(()=>window.qaQuickState.calls.length);
  await page.evaluate(()=>{window.qaQuickState.existingSpec.sizes[0].price=26000;});
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-status]').textContent.includes('cambió en otro dispositivo'));
  assert.equal(await page.evaluate(n=>window.qaQuickState.calls.slice(n).filter(c=>c.body).length,before),0);
  await page.evaluate(price=>{window.qaQuickState.existingSpec.sizes[0].price=price;},25000);
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-note]').textContent.includes('Producto publicado'));
  const existingCalls=await page.evaluate(n=>window.qaQuickState.calls.slice(n),before);
  assert.equal(existingCalls.filter(c=>c.body).length,1,'Existing pizza edit must only publish the selected menu spec');
  const edited=existingCalls.find(c=>c.url.endsWith('catalog-quick-publish')).body;
  assert.equal(edited.key,pid);
  const editedSpec=menu.normalizeSpec(edited.spec);
  assert.deepEqual(editedSpec.sizes.map(s=>s.id),spec.sizes.map(s=>s.id));
  assert.deepEqual(editedSpec.groups[1].options.map(o=>o.id),spec.groups[1].options.map(o=>o.id));
  assert.deepEqual(editedSpec.sizes.map(s=>editedSpec.groups[0].options[0].bySize[s.id]),[2500,2500,3500,2500]);
  assert.equal(menu.quoteMenuSelection(editedSpec,{sizeId:editedSpec.sizes[2].id,choices:{[editedSpec.groups[0].id]:['with-border'],[editedSpec.groups[1].id]:editedSpec.groups[1].options.map(o=>o.id)},notes:''},25000).unitPrice,58500);
  await page.evaluate(()=>{window.qaQuickState.gastronomic=false;window.qaQuickRender();});
  assert.equal(await form.isVisible(),true);
  assert.equal(await form.locator('[name=quickType] option[value=pizza]').count(),0);
  assert.equal(await form.locator('[name=quickPrice]').isEnabled(),true);
  await page.evaluate(()=>{window.qaQuickState.allowed=false;window.qaQuickRender();});
  assert.equal(await page.locator('[data-quick-toggle]').count(),0);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS quick catalog product: 4 viewports, pizza inputs, free/custom border, existing identity, stale edit protection, price preview, cancellation, dirty drafts, retry, non-gastronomic and owner access.');
}

async function checkCatalogWorkspace(browser){
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8'),src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const css=app.match(/\/\* BEGIN MS_CATALOG_WORKSPACE \*\/([\s\S]*?)\/\* END MS_CATALOG_WORKSPACE \*\//)?.[1];
 const group=app.match(/<script id="mattsystem-client-menu-organization-20261202">([\s\S]*?)<\/script>/)?.[1];
 const choices=app.match(/<select id="businessIndustry"[^>]*>(.*?)<\/select>/s)?.[1];
 assert(css&&group&&choices);
 const industries=[...choices.matchAll(/<option value="([^"]+)">/g)].map(m=>m[1]);
 assert.equal(industries.length,21);
 const begin=src.indexOf('  function catalogScheduleFields(pf){'),end=src.indexOf('  function stopGastroPulse(){',begin);
 const designStart=src.indexOf('  const catalogSections='),designEnd=src.indexOf('  // Private, on-demand gastronomic editor',designStart);
 const gate=src.split('\n').find(l=>l.trim().startsWith('function gastroBusiness(){'));
 const menuAccess=src.split('\n').find(l=>l.trim().startsWith('function menuDraftAccess(){'));
 assert(begin>=0&&end>begin&&designStart>=0&&designEnd>designStart&&gate&&menuAccess);
 const prepStart=src.indexOf('  function preparationCashierAccess(){'),prepEnd=src.indexOf('  function renderPreparationProducts(',prepStart);
 assert(prepStart>=0&&prepEnd>prepStart);
 const page=await browser.newPage({viewport:{width:390,height:844}});
 try{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><style>*,*::before,*::after{box-sizing:border-box}body{margin:0;padding:10px}input,select,textarea{max-width:100%;min-width:0}button{white-space:normal}article{padding:10px}.row{display:flex;flex-wrap:wrap;gap:8px}.col-12{width:100%}.col-6{width:calc(50% - 4px)}.form-control,.form-select{width:100%}.d-flex{display:flex;flex-wrap:wrap;gap:6px}.d-none,[hidden]{display:none!important}.border{border:1px solid #ccc;padding:8px}'+css+'</style><nav class="nav-menu"><a data-page-link="productos" class="nav-link">Disponibilidad</a><a data-page-link="catalogo" class="nav-link" hidden>Mi catálogo online</a><a data-page-link="empleados" class="nav-link">Empleados</a></nav><section id="page-catalogo" class="active"><div id="catalogPageContent"></div></section>');
  await page.evaluate(({group,source,design,gate,menuAccess,preparation})=>{
    window.PanaderiaAuth={user:{role:'admin',businessConfig:{industry:'comercios_generales'}}};window.PanaderiaAuthReady=Promise.resolve();
    new Function(group)();
    const content=document.querySelector('#catalogPageContent'),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    const user=()=>window.PanaderiaAuth.user,catalogOwner=()=>user().role==='admin',canModule=key=>key==='delivery'&&window.qaOrders;
    const setup=new Function('content','esc','user','catalogOwner','canModule','money','catalogLink','catalogPageActive',gate+'\n'+menuAccess+'\n'+design+'\n'+preparation+'\n'+
      'let catalogWorkspaceStep="overview";function catalogPageTitle(){return "Mi catálogo online";}function canConfigureCatalog(){return false;}function renderMenuDraft(c){return menuDraftAccess()&&c.available?"<article data-menu-draft>Menú gastronómico</article>":"";}\n'+source+'\nreturn {guide:catalogWorkspaceGuide,appearance(){const form=content.querySelector("[data-erp-form=catalog-settings]");refreshCatalogDesignPreview(form);return catalogAppearanceValues(form);},render(c){catalogWorkspaceStep="overview";content.innerHTML=renderCatalogSettings({catalogSettings:c});organizeCatalogWorkspace(content);}};');
    const api=setup(content,esc,user,catalogOwner,canModule,n=>'Gs. '+n,()=>'/catalogo/qa',()=>true);
    window.qaWorkspace={guide:api.guide,appearance:api.appearance,render(industry,orders,role='admin',settings={}){window.PanaderiaAuth.user={role,businessConfig:{industry}};window.qaOrders=orders;api.render({available:true,enabled:false,accepting:false,ordersAvailable:orders,productIds:[],products:[{id:'a',name:'Producto QA',price:1000,available:true},{id:'b',name:'Otro QA',price:2000,available:false}],profile:{},...settings});}};
    window.confirm=()=>true;
  },{group,source:src.slice(begin,end),design:src.slice(designStart,designEnd),gate,menuAccess,preparation:src.slice(prepStart,prepEnd)});
  await page.waitForFunction(()=>document.querySelector('[data-page-link="productos"]').nextElementSibling?.dataset.pageLink==='catalogo'&&document.querySelector('[data-page-link="catalogo"]').parentElement.dataset.clientNavGroup);
  for(const industry of industries){
    for(const orders of [false,true]){
      await page.evaluate(({industry,orders})=>window.qaWorkspace.render(industry,orders),{industry,orders});
      assert.equal(await page.locator('[data-catalog-step="orders"]').count(),orders?1:0);
      assert.equal(await page.locator('[data-catalog-step="menu"]').count(),orders&&['restaurantes','cafeterias_bares'].includes(industry)?1:0);
      assert.equal(await page.locator('[data-preparation-panel]').count(),orders&&['restaurantes','cafeterias_bares'].includes(industry)?1:0);
      if(orders&&['restaurantes','cafeterias_bares'].includes(industry)){assert.equal(await page.locator('[data-preparation-panel]').isVisible(),false);await page.locator('[data-catalog-step="menu"]').click();assert.equal(await page.locator('[data-preparation-panel]').isVisible(),true);await page.locator('[data-catalog-step="overview"]').click();}
      assert.equal(await page.locator('[data-catalog-step="overview"][aria-pressed="true"]').count(),1);
      assert.equal(await page.locator('[data-catalog-pane]:not([hidden])').count(),1);
      assert.equal(await page.locator('.ms-catalog-industry').textContent(),await page.evaluate(k=>window.qaWorkspace.guide(k).join(' · ').replace(' · '+window.qaWorkspace.guide(k)[1],'') ,industry));
    }
  }
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true));
  assert.equal(await page.locator('[data-catalog-metric="box-seam"]').textContent(),'0');
  assert.equal(await page.locator('[data-erp-form="catalog-settings"]').isVisible(),false);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-jump="products"]').count(),1);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true,'admin',{productIds:['a','b'],imageCount:2,imageLimit:40,enabled:true,accepting:true,profile:{salesMode:'browse',headline:'Servicios'}}));
  for(const [key,value] of [['box-seam','2'],['check-circle','1'],['dash-circle','1'],['image','2 / 40']])assert.equal(await page.locator('[data-catalog-metric="'+key+'"]').textContent(),value);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-copy]').count(),1);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-share]').count(),1);
  assert.equal(await page.locator('[data-catalog-pane="overview"] [data-catalog-jump="contacts"]').count(),0);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true));
  await page.locator('[data-catalog-step="general"]').click();
  await page.locator('#catalogProfile_headline').fill('Servicio QA');
  await page.locator('[data-catalog-step="products"]').click();
  await page.locator('[data-catalog-products-bulk="select"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'2 seleccionados');
  await page.locator('#catalogProductStatus').selectOption('unavailable');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-bulk="clear"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'1 seleccionados');
  await page.locator('#catalogProductStatus').selectOption('all');
  await page.locator('#catalogProductSelection').selectOption('selected');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductSort').selectOption('price-desc');
  assert.equal(await page.locator('[data-catalog-product]').first().getAttribute('data-product-name'),'Otro QA');
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('[data-catalog-products-bulk="select"]').click();
  assert.equal(await page.locator('#catalogSelectedCount').textContent(),'2 seleccionados');
  await page.locator('[data-catalog-step="hours"]').click();
  await page.locator('#scheduleOpen0_0').fill('08:00');
  await page.locator('#scheduleClose0_0').fill('18:00');
  await page.locator('[data-catalog-hours-copy="weekdays"]').click();
  assert.equal(await page.locator('#scheduleOpen4_0').inputValue(),'08:00');
  assert.equal(await page.locator('#scheduleOpen5_0').inputValue(),'');
  await page.locator('[data-catalog-step="general"]').click();
  assert.equal(await page.locator('#catalogProfile_headline').inputValue(),'Servicio QA');
  assert.match(await page.locator('[data-catalog-dirty]').textContent(),/sin guardar/);
  const values=await page.locator('[data-erp-form="catalog-settings"]').evaluate(form=>{const fd=new FormData(form);return {headline:fd.get('profile_headline'),products:fd.getAll('productIds'),hours:fd.get('scheduleOpen4_0')};});
  assert.deepEqual(values,{headline:'Servicio QA',products:['a','b'],hours:'08:00'});
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    for(const key of ['overview','general','products','design','contacts','hours','orders','photos','promotions']){
      await page.locator('[data-catalog-step="'+key+'"]').click();
      assert.equal(await page.locator('[data-catalog-step][aria-pressed="true"]').count(),1);
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Catalog horizontal overflow at '+width+' '+key);
    }
  }
  await page.locator('[data-catalog-step="design"]').click();
  assert.equal(await page.locator('[data-catalog-branding]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="replace"]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="inherit"]').count(),1);
  assert.equal(await page.locator('[data-catalog-brand-action="hide"]').count(),1);
  assert.equal(await page.locator('[data-catalog-edit-identity]').count(),0);
  const appearance={style:'elegant',font:'serif',buttons:'pill',photos:'portrait',density:'compact',background:'#123456'};
  await page.evaluate(appearance=>window.qaWorkspace.render('empresas_servicios',true,'admin',{profile:{appearance}}),appearance);
  await page.locator('[data-catalog-step="design"]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaWorkspace.appearance()),appearance);
  assert.equal(await page.locator('#catalogDesignPreview').evaluate(el=>el.style.backgroundColor),'rgb(18, 52, 86)');
  await page.locator('#catalogAppearance_style').selectOption('minimal');
  await page.locator('#catalogAppearance_background').fill('#ffffff');
  assert.deepEqual(await page.evaluate(()=>window.qaWorkspace.appearance()),{...appearance,style:'minimal',background:'#ffffff'});
  assert.equal(await page.locator('#catalogDesignPreview').evaluate(el=>el.style.backgroundColor),'rgb(255, 255, 255)');
  await page.locator('#catalogAppearance_background').fill('red');
  assert.equal(await page.locator('#catalogAppearance_background').evaluate(el=>el.validity.patternMismatch),true);
  await page.evaluate(()=>window.qaWorkspace.render('empresas_servicios',true,'admin',{products:[{id:'a',name:'Café',category:'Bebidas',price:1000,available:true},{id:'b',name:'Pan',category:'Panadería',price:2000,available:false}],media:[{key:'a',featured:true}]}));
  await page.locator('[data-catalog-step="products"]').click();
  await page.locator('#catalogProductSearch').fill('cafe');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductCategory').selectOption('category:Panadería');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  await page.locator('[data-catalog-products-reset]').click();
  await page.locator('#catalogProductSelection').selectOption('featured');
  assert.equal(await page.locator('[data-catalog-product]:visible').count(),1);
  assert.match(await page.locator('[data-catalog-dirty]').textContent(),/Configuración guardada/);
  for(const [industry,template] of Object.entries({"comercios_generales":"general","restaurantes":"restaurant","cafeterias_bares":"cafe","panaderias":"bakery","despensas_minimercados":"market","tiendas_ropa_calzados":"fashion","ferreterias":"hardware","electronica_tecnologia":"technology","carnicerias_pollerias":"butcher","fruterias_verdulerias":"fresh","farmacias":"pharmacy","distribuidoras":"distribution","talleres_mecanicos":"workshop","barberias_peluquerias":"salon","centros_estetica":"aesthetics","reparacion_celulares_computadoras":"repair","empresas_servicios":"services","otro_rubro":"custom","minimercados":"minimarket","despensas":"grocery","tiendas":"retail"})){
    await page.evaluate(industry=>window.qaWorkspace.render(industry,true,'admin',{productIds:['a','b']}),industry);
    await page.locator('[data-catalog-step="design"]').click();
    assert.equal(await page.locator('#catalogTemplate').inputValue(),template);
    assert.equal(await page.locator('#catalogTemplate option').count(),21);
    assert.equal(await page.locator('#catalogDesignPreview').getAttribute('data-template'),template);
  }
  await page.evaluate(()=>window.qaWorkspace.render('restaurantes',true,'admin',{profile:{template:'general'}}));
  await page.locator('[data-catalog-step="design"]').click();
  assert.equal(await page.locator('#catalogTemplate').inputValue(),'general','Saved templates must not be overwritten by recommendation');
  await page.evaluate(()=>window.qaWorkspace.render('restaurantes',true,'employee'));
  assert.equal(await page.locator('[data-catalog-step]').count(),0);
  console.log('PASS catalog workspace: 21 industry values, 42 entitlement combinations, ordered navigation, retained form data, bulk product selection, weekday copy, four viewport sizes and owner-only access');
 }finally{await page.close();}
}

// Test the exact shipped HTML before scripts and the actual auth guard with synthetic users.
async function checkPrivateShell(browser){
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 const css=app.match(/<style id="ms-auth-first-paint">([\s\S]*?)<\/style>/)?.[1];
 const start=app.indexOf('// BEGIN MS_AUTH_SHELL_GUARD'),end=app.indexOf('// END MS_AUTH_SHELL_GUARD',start);
 assert(css&&start>=0&&end>start);
 const source=app.slice(start,end);
 const cold=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 try{
  await cold.route('**/*',route=>route.request().url()==='https://auth-shell-qa.invalid/'?route.fulfill({contentType:'text/html; charset=utf-8',body:app}):route.abort());
  const initial=await cold.newPage();
  await initial.goto('https://auth-shell-qa.invalid/',{waitUntil:'domcontentloaded'});
  assert.equal(await initial.locator('.app-shell').count(),1);
  assert(await initial.locator('.app-shell').isHidden(),'Private panel must not appear before JS/credentials');
  assert.equal(await initial.locator('.app-shell').getAttribute('aria-hidden'),'true');
  assert.notEqual(await initial.locator('.app-shell').getAttribute('inert'),null);
 }finally{await cold.close();}
 const page=await browser.newPage();
 try{
  await page.route('**/*',r=>r.abort());
  await page.setContent('<!doctype html><html class="auth-locked"><head><style>'+css+'</style></head><body class="auth-locked"><div class="app-shell" hidden inert aria-hidden="true"><button id="private">Panel privado</button></div><div id="gate"><input id="credentials"></div></body></html>');
  await page.evaluate(source=>{
    const gate=document.querySelector('#gate');
    window.PanaderiaAuth={user:null};
    window.qaGuard=new Function('gate',source+'\nreturn {lockPrivateShell,unlockPrivateShell};')(gate);
    window.qaGuard.lockPrivateShell();
  },source);
  const locked=async()=>{
    assert(await page.locator('.app-shell').isHidden());
    assert.equal(await page.locator('.app-shell').getAttribute('aria-hidden'),'true');
    assert.notEqual(await page.locator('.app-shell').getAttribute('inert'),null);
    assert.equal(await page.locator('html').getAttribute('data-ms-authenticated'),null);
  };
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    await locked();
    for(const invalid of [null,{id:'expired',license:{valid:false}},{id:'revoked',active:false,license:{valid:true}},{id:'missing-license'}]){
      assert(await page.evaluate(user=>{window.PanaderiaAuth.user=user;try{window.qaGuard.unlockPrivateShell(user);return false;}catch(_){return true;}},invalid));
      await locked();
    }
    for(const user of [{id:'verified-owner',license:{valid:true}},{id:'verified-platform',isPlatformAdmin:true}]){
      await page.evaluate(user=>{window.PanaderiaAuth.user=user;window.qaGuard.unlockPrivateShell(user);},user);
      assert(await page.locator('#private').isVisible());
      assert.equal(await page.locator('html').getAttribute('data-ms-authenticated'),'true');
      assert.equal(await page.locator('.app-shell').getAttribute('inert'),null);
      await page.evaluate(()=>{window.PanaderiaAuth.user=null;window.qaGuard.lockPrivateShell();});
      await locked();
    }
    assert(await page.evaluate(()=>{const u={id:'different',license:{valid:true}};window.PanaderiaAuth.user={...u};try{window.qaGuard.unlockPrivateShell(u);return false;}catch(_){return true;}}));
    await locked();
  }
 }finally{await page.close();}
 console.log('PASS real HTML before JavaScript and credentials; actual private shell guard at four widths, invalid sessions, verified users and relock');
}
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  await checkPrivateShell(browser);
  await checkCatalogWorkspace(browser);
  await checkQuickCatalogProduct(browser);
  await checkPizzaPhotoConfigurator(browser);
  await checkOrderPaymentBrowser(browser);
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  let business={id:bid,slug,name:'Tienda QA',address:'Ciudad del Este',phone:'',hasLogo:true,hasCover:true,coverDescription:'Portada QA',promotion:'Especial de temporada',color:'#176b65',whatsapp:'595981123456',pickup:true,delivery:true,deliveryFee:5000,headline:'Bienvenidos a nuestra tienda',description:'Tu catálogo profesional',city:'Ciudad del Este, Paraguay',hours:'Lun a sáb, 08:00 a 19:00',deliveryInfo:'Consultar zonas de entrega',instagram:'tienda.qa',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención al cliente',number:'595982123456'},{label:'Sucursal Centro',number:'595983123456'}]},failOnce=true,accepting=true;
  const products=[{id:pid,name:'Torta QA',price:12000,category:'Pastelería',available:true,hasImage:true,featured:true,promotion:'Más vendido'},{id:'33333333-3333-4333-8333-333333333333',name:'Producto agotado',price:8000,category:'Otros',available:false}];
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.css'))return route.fulfill({status:200,contentType:'text/css',body:'.leaflet-container{position:relative}.leaflet-control-attribution{font-size:10px}'});
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.js'))return route.fulfill({status:200,contentType:'application/javascript',body:`(()=>{const L={map(el){const m={el,handlers:{},setView(point,zoom){this.center=point;this.zoom=zoom;return this;},on(name,fn){this.handlers[name]=fn;return this;},invalidateSize(){return this;},fire(name,event){this.handlers[name]?.(event);return this;}};window.__qaLeafletMap=m;return m;},tileLayer(){return {addTo(){return this;}};},marker(point){const m={point,handlers:{},addTo(){return this;},on(name,fn){this.handlers[name]=fn;return this;},setLatLng(p){this.point=p;return this;},getLatLng(){return {lat:this.point[0],lng:this.point[1]};},fire(name){this.handlers[name]?.();return this;}};window.__qaLeafletMarker=m;return m;}};window.L=L;})();`});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo/'+slug){const testHtml=html.replace(/ integrity="sha256-[^"]+"/g,'');return route.fulfill({contentType:'text/html; charset=utf-8',body:identity.renderPage(testHtml,{business},origin)});}
   if(url.pathname==='/catalogo/'+slug+'/logo')return route.fulfill({contentType:'image/png',body:png});
   if(url.pathname==='/api/catalog/asset')return route.fulfill({contentType:'image/png',body:png});
   if(url.pathname==='/api/catalog/public')return route.fulfill({json:{business,products,acceptingOrders:accepting}});
   if(url.pathname==='/api/catalog/order'){
    const input=req.postDataJSON();posts.push(input);
    if(failOnce){failOnce=false;return route.abort('failed');}
    const subtotal=input.items.reduce((n,x)=>n+x.quantity*x.expectedPrice,0),fee=input.expectedDeliveryFee;
    return route.fulfill({status:201,json:{orderNumber:'WEB-QA-001',status:'pending',subtotal,deliveryFee:fee,total:subtotal+fee}});
   }
   return route.fulfill({status:404,body:'not found'});
  });
  await page.goto(origin+'/catalogo/'+slug);
  await page.getByRole('heading',{name:'Tienda QA'}).waitFor();
  await page.locator('#brandLogo').waitFor({state:'visible'});
  assert.equal(await page.locator('meta[property="og:title"]').getAttribute('content'),'Tienda QA | Catálogo online');
  assert.equal(await page.locator('meta[property="og:image"]').getAttribute('content'),origin+'/api/catalog/asset?slug='+slug+'&key=cover');
  await page.locator('#shopCoverFigure').waitFor({state:'visible'});await page.getByRole('img',{name:'Torta QA'}).waitFor({state:'visible'});assert.equal(await page.locator('#shopPromotion').textContent(),'Especial de temporada');assert.equal(await page.getByText('Más vendido',{exact:true}).count(),1);
  await page.getByRole('heading',{name:'Bienvenidos a nuestra tienda'}).waitFor();
  assert.equal(await page.locator('meta[property="og:description"]').getAttribute('content'),'Tu catálogo profesional');
  assert.equal(await page.locator('#shopContacts a').count(),3);
  assert.equal(new URL(await page.locator('#shopContacts a').nth(1).getAttribute('href')).pathname,'/595982123456');
  const map=new URL(await page.locator('#shopMap').getAttribute('href'));assert.equal(map.origin,'https://www.google.com');assert.equal(map.searchParams.get('query'),'-25.5,-54.6');
  assert.equal(await page.locator('#shopInstagram').getAttribute('href'),'https://www.instagram.com/tienda.qa/');
  assert.match(await page.locator('#shopHours').textContent(),/08:00/);
  for(const width of [320,360,390,768,1024,1440]){
   await page.setViewportSize({width,height:900});
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow at '+width);
  }
  // All published templates use the exact same inventory and checkout, including mobile.
  const formats=[["general","Nuestros productos","Buscar productos"],["restaurant","Nuestra carta","Buscar un plato"],["cafe","Bebidas y especialidades","Buscar bebidas o alimentos"],["bakery","Panadería y confitería","Buscar panes, tortas o productos"],["market","Productos del supermercado","Buscar artículos"],["fashion","Nuestras colecciones","Buscar prendas y calzados"],["hardware","Materiales y herramientas","Buscar materiales o herramientas"],["technology","Equipos y accesorios","Buscar equipos o accesorios"],["butcher","Cortes y productos","Buscar cortes o productos"],["fresh","Frutas y verduras","Buscar frutas o verduras"],["pharmacy","Productos publicados","Buscar productos"],["distribution","Mercadería y suministros","Buscar mercadería"],["workshop","Servicios y repuestos","Buscar servicios o repuestos"],["salon","Servicios de belleza","Buscar servicios"],["aesthetics","Tratamientos y servicios","Buscar tratamientos o servicios"],["repair","Reparaciones y repuestos","Buscar reparaciones"],["services","Nuestros servicios","Buscar servicios"],["custom","Productos y servicios","Buscar productos o servicios"],["minimarket","Compra rápida","Buscar un artículo"],["grocery","Artículos de despensa","Buscar artículos"],["retail","Nuestros artículos","Buscar artículos"]];
  const originalBusiness=business;
  for(const [template,heading,search] of formats){
    business={...originalBusiness,template,headline:'',description:''};
    await page.locator('#refreshCatalog').click();
    await page.waitForFunction(({template})=>document.body.dataset.catalogTemplate===template&&!document.querySelector('#refreshCatalog').disabled,{template});
    assert.equal(await page.locator('#productos h2').textContent(),heading);
    assert.equal(await page.locator('#search').getAttribute('placeholder'),search);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Template overflow '+template+' at '+width);
    }
    assert.equal(await page.locator('#catalogGrid .item').count(),2);
    const food=['restaurant','cafe','bakery','butcher','fresh'].includes(template);
    assert.equal(await page.locator('body').getAttribute('data-food-menu'),String(food));
    assert.equal(await page.locator('#restaurantCategories [data-category="Pastelería"]').getAttribute('data-food-icon'),food?'cake':null);
    assert.equal(await page.locator('#restaurantCategories [data-category="Otros"]').getAttribute('data-food-icon'),food?'dish':null);
    assert.equal(await page.locator('#catalogGrid .food-card-copy').count(),food?2:0);
    if(food){assert.equal(await page.locator('#restaurantCategories [data-category="Pastelería"] svg').count(),1);assert.equal(await page.locator('#catalogGrid .food-photo-placeholder').count(),1);}
    const category=page.locator('#restaurantCategories button[data-category="Pastelería"]');
    await category.click();
    assert.equal(await page.locator('#catalogGrid .item').count(),1);
    await page.locator('#restaurantCategories button[data-category=""]').click();
    assert.equal(await page.locator('#catalogGrid .item').count(),2);
    assert.equal(await page.getByRole('button',{name:'Agregar Producto agotado al carrito'}).count(),0);
  }
  business=originalBusiness;
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.catalogTemplate==='general'&&!document.querySelector('#refreshCatalog').disabled);
  console.log('PASS all 21 public catalog templates, 84 responsive viewport combinations and category navigation');
  assert.equal(await page.locator('#cartShortcut').isVisible(),false,'Empty cart must not display a floating icon');
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),true,'Configured WhatsApp remains visible');
  assert.equal(new URL(await page.locator('#whatsappShortcut').getAttribute('href')).pathname,'/595981123456');
  assert.equal(await page.getByRole('button',{name:'Agregar Producto agotado al carrito'}).count(),0);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  assert.equal(await page.locator('#cartShortcut').isVisible(),true);
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'1');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:900});
    const boxes=await page.evaluate(()=>[document.querySelector('#whatsappShortcut'),document.querySelector('#cartShortcut')].map(el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};}));
    assert(boxes[0].right<boxes[1].left,'Floating buttons must not overlap at '+width);
    for(const box of boxes){assert(box.left>=0&&box.right<=width&&box.top>=0&&box.bottom<=900,'Shortcut outside viewport');assert(box.width>=44&&Math.abs(box.height-box.width)<1,'Shortcut must remain circular');}
  }
  await page.locator('#cartShortcut').click();
  assert.equal(await page.locator('#cartHeading').evaluate(el=>el===document.activeElement),true);
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'2');
  await page.getByRole('button',{name:'Quitar una unidad de Torta QA'}).click();
  assert.equal(await page.locator('#cartShortcutCount').textContent(),'1');
  await page.getByRole('button',{name:'Eliminar Torta QA del carrito'}).click();
  assert.equal(await page.locator('#cartShortcut').isVisible(),false,'Removing last item hides the cart');
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),true);
  console.log('PASS floating cart appears only with items; count, cart navigation and independent WhatsApp shortcut at four screen widths');
  assert.equal(await page.locator('.cart-line').count(),0);
  assert.match(await page.locator('#cartTotal').textContent(),/Gs\.\s*0/);
  assert.equal(await page.locator('#prepareOrder').isDisabled(),true);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  await page.locator('#recipient').fill('Cliente QA');
  await page.locator('#phone').fill('0981123456');
  await page.locator('#method').selectOption('delivery');
  await page.locator('#address').fill('Calle QA 123');
  await page.locator('#deliveryMap').waitFor({state:'visible'});
  await page.waitForFunction(()=>!!window.__qaLeafletMap);
  await page.evaluate(()=>{Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_ok,fail){fail({code:1});}}});document.querySelector('#useDeliveryLocation').click();});
  await page.waitForFunction(()=>document.querySelector('#deliveryLocationStatus').textContent.includes('Permiso de ubicación denegado'));
  assert.equal(await page.locator('#deliveryMap').isVisible(),true,'Map remains available when GPS permission is denied');
  await page.evaluate(()=>window.__qaLeafletMap.fire('click',{latlng:{lat:-25.5171234,lng:-54.6172346}}));
  assert.equal(await page.locator('#deliveryPin').inputValue(),'-25.517123,-54.617235');
  await page.evaluate(()=>window.__qaLeafletMarker.setLatLng([-25.518, -54.618]).fire('dragend'));
  assert.equal(await page.locator('#deliveryPin').inputValue(),'-25.518,-54.618','Dragging the pin must update the exact saved point');
  assert.equal(await page.locator('#deliveryLocationMap').isVisible(),true);
  assert.equal(new URL(await page.locator('#deliveryLocationMap').getAttribute('href')).searchParams.get('query'),'-25.518,-54.618');
  await page.locator('#payment').selectOption('transfer');
  assert.match(await page.locator('#cartTotal').textContent(),/29[.\s]?000/);
  business={...business,deliveryFee:6000};
  await page.locator('#prepareOrder').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('confirmá nuevamente'));
  assert.equal(posts.length,0,'Must confirm changed delivery fee');
  assert.match(await page.locator('#cartTotal').textContent(),/30[.\s]?000/);
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(posts.length,0,'Review must not submit the order');
  assert.match(await page.locator('#orderReviewTotal').textContent(),/30[.\s]?000/);
  assert.match(await page.locator('#orderReviewItems').textContent(),/2 × Torta QA/);
  await page.locator('#orderReviewEdit').click();
  assert.equal(posts.length,0,'Editing must not submit');
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  await page.locator('#orderReviewConfirm').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('Reintentá el mismo pedido'));
  assert.equal(posts.length,1);
  assert.equal(await page.locator('#recipient').isDisabled(),true);
  await page.locator('#prepareOrder').click();
  await page.locator('#receipt').waitFor({state:'visible'});
  assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);
  assert.equal(posts[1].expectedDeliveryFee,6000);assert.equal(posts[1].paymentPreference,'transfer');assert.deepEqual(posts[1].location,{latitude:-25.518,longitude:-54.618});
  assert.match(await page.locator('#receipt').textContent(),/WEB-QA-001/);
  const wa=new URL(await page.locator('#whatsappOrder').getAttribute('href'));
  assert.equal(wa.origin,'https://wa.me');assert.equal(wa.pathname,'/595981123456');assert.match(wa.searchParams.get('text'),/WEB-QA-001/);assert.match(wa.searchParams.get('text'),/transferencia/);
  business={...business,whatsapp:'',contacts:[],delivery:false,pickup:true,latitude:null,longitude:null,address:'',city:'',hours:'',instagram:'',deliveryInfo:''};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#payment').options[1].disabled&&document.querySelector('#method').options.length===1&&document.querySelector('#method').value==='pickup');
  assert.equal(await page.locator('#method option[value=delivery]').count(),0);
  for(const selector of ['#addressField','#deliveryGpsControls','#deliveryFeeRow','#restaurantMethods [data-method=delivery]'])assert.equal(await page.locator(selector).isVisible(),false,selector);
  assert.doesNotMatch(await page.locator('#orderConditions').textContent(),/delivery|envío/i);
  assert.doesNotMatch(await page.locator('#shopServices').textContent(),/delivery/i);
  assert.equal(await page.locator('#payment').inputValue(),'cash');
  assert.equal(await page.locator('#contactCard').isVisible(),false);assert.equal(await page.locator('#locationCard').isVisible(),false);assert.equal(await page.locator('#socialCard').isVisible(),false);assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'No valid contact number means no shortcut');
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.locator('#recipient').fill('Retiro QA');await page.locator('#phone').fill('0981123456');
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(await page.locator('#orderReviewDeliveryRow').isVisible(),false);
  assert.equal(posts.length,2);
  await page.locator('#orderReviewConfirm').click();
  await page.waitForFunction(()=>!document.querySelector('#summary').hidden&&document.querySelector('#whatsappOrder').hidden);
  assert.equal(posts.length,3);assert.equal(posts[2].method,'pickup');assert.equal(posts[2].expectedDeliveryFee,0);
  accepting=false;
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#cartPanel').hidden);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.locator('#cartShortcut').isVisible(),false);
  // Explicit storefront options: no checkout, direct maps, private sections and ordered navigation.
  business={...business,whatsapp:'595981123456',mapUrl:'https://maps.app.goo.gl/Example1',sections:['products','location','faq','about'],faq:'Consultá el horario.',about:'Nuestra historia',template:'restaurant',layout:'list',salesMode:'whatsapp',showPrices:false,showStock:false};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.catalogLayout==='list'&&document.querySelector('#shopMap').getAttribute('href')==='https://maps.app.goo.gl/Example1');
  assert.equal(await page.locator('#catalogGrid .price').count(),0);
  assert.equal(await page.locator('#availability').isVisible(),false);
  assert.equal(await page.locator('#cartPanel').isVisible(),false);
  assert.equal(await page.locator('#contactCard').isVisible(),false);
  assert.equal(await page.locator('#faqCard').isVisible(),true);
  assert.equal(await page.locator('#aboutCard').isVisible(),true);
  // Restaurant templates intentionally name the menu Carta, rather than the general retail label Productos.
   assert.deepEqual(await page.locator('#shopNav a').allTextContents(),['Carta','Información']);
  assert.deepEqual(await page.locator('#shopInfoNav a').allTextContents(),['Ubicación','Preguntas frecuentes','Nosotros']);
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'A hidden contact section must not expose a floating contact link');
  assert.equal(await page.locator('#catalogGrid a.wa').count(),2);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Custom storefront overflow '+width);}
  business={...business,mapUrl:'https://maps.app.goo.gl.evil.test/x'};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#shopMap').hidden);
  // Appearance is optional, isolated and safely reset when missing or invalid.
  business={...business,layout:'grid',color:'#ffffff',appearance:{style:'elegant',font:'serif',buttons:'pill',photos:'portrait',density:'compact',background:'#000000'}};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.body.dataset.appearanceStyle==='elegant'&&!document.querySelector('#refreshCatalog').disabled);
  const theme=await page.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor,ink:getComputedStyle(document.body).color,hero:getComputedStyle(document.querySelector('.top')).color,photo:getComputedStyle(document.querySelector('.product-photo')).aspectRatio,font:getComputedStyle(document.body).fontFamily,button:getComputedStyle(document.querySelector('#refreshCatalog')).borderRadius}));
  assert.deepEqual({bg:theme.bg,ink:theme.ink,hero:theme.hero,photo:theme.photo,button:theme.button},{bg:'rgb(0, 0, 0)',ink:'rgb(255, 255, 255)',hero:'rgb(0, 0, 0)',photo:'3 / 4',button:'28px'});
  assert.match(theme.font,/Georgia/);
  for(const [style,photos,density] of [['minimal','square','compact'],['modern','wide','comfortable'],['commercial','portrait','default'],['classic','default','default']]){
    business={...business,appearance:{style,photos,density}};
    await page.locator('#refreshCatalog').click();
    await page.waitForFunction(style=>(document.body.dataset.appearanceStyle||'classic')===style&&!document.querySelector('#refreshCatalog').disabled,style);
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Appearance overflow '+style+' '+width);}
  }
  business={...business,color:'#176b65',appearance:{style:'bad',font:'url(x)',buttons:'bad',photos:'bad',density:'bad',background:'url(https://example.invalid)'}};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>!document.querySelector('#refreshCatalog').disabled&&document.documentElement.style.getPropertyValue('--catalog-brand')==='#176b65');
  assert.equal(await page.evaluate(()=>[...document.body.attributes].filter(a=>a.name.startsWith('data-appearance-')).length),0);
  assert.equal(await page.evaluate(()=>document.body.style.getPropertyValue('--catalog-custom-bg')),'');
  console.log('PASS catalog appearance: preferences, safe fallback, extreme colors and responsive styles');
  // Gastronomic menu: two configurations of the same dish, correct per-size totals,
  // server-side quote parity, availability changes, and a real submitted payload.
  const gastro=await browser.newPage({viewport:{width:390,height:844}}),gastroErrors=[],gastroPosts=[];
  gastro.on('pageerror',e=>gastroErrors.push(e.message));
  const spec={sizes:[{id:'mediana',label:'Mediana',price:45000,maxFlavors:1,available:true},{id:'familiar',label:'Familiar',price:80000,maxFlavors:2,available:true}],groups:[{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'catupiry',label:'Catupiry',extra:10000,bySize:{familiar:12000},available:true}]},{id:'bordes',label:'Bordes',kind:'options',min:0,max:1,pricing:'sum',options:[{id:'cheddar',label:'Cheddar',extra:8000,bySize:{},available:true}]}],allowNotes:true};
  let gastroBusiness={id:bid,slug:'qa-pizza',name:'Pizzería QA',menuType:'gastronomic',pickup:true,delivery:false,deliveryFee:0,whatsapp:'',salesMode:'orders',template:'restaurant',deliveryInfo:'Delivery a domicilio'};
  let dish={id:pid,name:'Pizza QA',price:45000,category:'Pizzas',available:true,menuSpec:spec};
  await gastro.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
    if(url.pathname==='/catalogo/qa-pizza')return route.fulfill({contentType:'text/html',body:identity.renderPage(html,{business:gastroBusiness},origin)});
    if(url.pathname==='/api/catalog/public')return route.fulfill({json:{business:gastroBusiness,products:[dish],acceptingOrders:true}});
    if(url.pathname==='/api/catalog/order'){
      const payload=require('../lib/catalog-orders').normalizeOrder(route.request().postDataJSON());
      for(const item of payload.items){assert.equal(item.productId,pid);assert.equal(require('../lib/catalog-menu').quoteMenuSelection(dish.menuSpec,item.selection,dish.price).unitPrice,item.expectedPrice);}
      gastroPosts.push(payload);const subtotal=payload.items.reduce((a,x)=>a+x.quantity*x.expectedPrice,0);
      return route.fulfill({status:201,json:{orderNumber:'WEB-PIZZA-QA',subtotal,total:subtotal,status:'pending'}});
    }
    return route.fulfill({status:404,body:'Not found'});
  });
  await gastro.goto(origin+'/catalogo/qa-pizza');
  await gastro.waitForFunction(()=>document.querySelector('#method').options.length===1&&document.querySelector('#shopDeliveryTitle').textContent==='Retiro en el local');
  assert.equal(await gastro.locator('#restaurantCategories [data-category="Pizzas"]').getAttribute('data-food-icon'),'pizza');
  assert.equal(await gastro.locator('#method option[value=delivery]').count(),0);
  assert.equal(await gastro.locator('#restaurantMethods [data-method=delivery]').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),false);
  assert.doesNotMatch(await gastro.locator('#shopDeliveryInfo').textContent(),/delivery|envío/i);
  gastroBusiness={...gastroBusiness,delivery:true,deliveryFee:5000};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#method option[value=delivery]')!==null);
  await gastro.locator('#method').selectOption('delivery');
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),true);
  await gastro.locator('#address').fill('Dirección de prueba');
  gastroBusiness={...gastroBusiness,delivery:false};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#method').value==='pickup'&&!document.querySelector('#method option[value=delivery]'));
  assert.equal(await gastro.locator('#address').inputValue(),'');
  assert.equal(await gastro.locator('#addressField').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryFeeRow').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryLocationMap').getAttribute('href'),null);
  assert.doesNotMatch(await gastro.locator('#shopDeliveryInfo').textContent(),/delivery|envío/i);

  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  const dialog=gastro.locator('#menuDialog');
  await dialog.waitFor({state:'visible'});
  assert(await gastro.locator('#menuAdd').isDisabled());
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert(await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').isDisabled(),'One flavor in medium');
  await dialog.locator('input[value=familiar]').check();
  await dialog.locator('input[name="pizzaFlavorCount"][value="2"]').check();
  assert(await gastro.locator('#menuAdd').isDisabled(),'Both halves required');
  await dialog.locator('[data-pizza-flavor="2"]').selectOption('catupiry');
  assert.equal(await dialog.locator('.pizza-part[data-side="left"]').count(),1);
  assert.equal(await dialog.locator('.pizza-part[data-side="right"]').count(),1);
  assert.match(await dialog.locator('#pizzaPhotoLabels').textContent(),/Mitad 1: Muzzarella.*Mitad 2: Catupiry/);
  await dialog.locator('input[value=cheddar]').check();
  await gastro.locator('#menuNotes').fill('Sin cebolla');
  assert.match(await gastro.locator('#menuPrice').textContent(),/100[.\s]?000/);
  for(const width of [320,390,768,1440]){await gastro.setViewportSize({width,height:900});assert(await gastro.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Gastro dialog overflow '+width);}
  await gastro.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await gastro.locator('#cartLines').textContent(),/Sin cebolla/);
  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert.equal(await dialog.locator('.pizza-part[data-side="full"]').count(),1);
  assert.match(await gastro.locator('#menuPrice').textContent(),/45[.\s]?000/);
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  assert.match(await gastro.locator('#cartTotal').textContent(),/145[.\s]?000/);
  dish={...dish,menuSpec:{...spec,sizes:spec.sizes.map(s=>s.id==='familiar'?{...s,price:81000}:s)}};
  await gastro.locator('#refreshCatalog').click();
  await gastro.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('cambiaron'));
  assert(await gastro.locator('#prepareOrder').isDisabled());
  assert.equal(gastroPosts.length,0);
  await gastro.locator('.cart-line').first().getByRole('button',{name:'Eliminar Pizza QA del carrito'}).click();
  assert.equal(await gastro.locator('.cart-line').count(),1);
  await gastro.getByRole('button',{name:'Personalizar Pizza QA'}).click();
  await dialog.locator('input[value=familiar]').check();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('catupiry');
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  await gastro.locator('#recipient').fill('Cliente QA');await gastro.locator('#phone').fill('0981123456');
  await gastro.locator('#prepareOrder').click();
  await gastro.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,0,'Pizza review cannot create an order');
  assert.equal(await gastro.locator('#orderReviewItems .review-item').count(),2);
  assert.match(await gastro.locator('#orderReviewTotal').textContent(),/138[.\s]?000/);
  assert.match(await gastro.locator('#orderReviewItems').textContent(),/Familiar/);
  for(const width of [320,390,768,1440]){await gastro.setViewportSize({width,height:900});assert(await gastro.locator('#orderReviewDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Review dialog overflow '+width);}
  await gastro.locator('#orderReviewConfirm').click();
  await gastro.locator('#receipt').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,1);assert.equal(gastroPosts[0].items.length,2);
  assert.equal(gastroPosts[0].items.find(i=>i.selection.sizeId==='familiar').expectedPrice,93000);
  assert.deepEqual(gastroErrors,[]);await gastro.close();
  console.log('PASS gastronomic public cart: two configurations, size flavor limits, size prices, extras, notes, price refresh, actual submission and four viewports.');

  // Test the legacy public availability catalog without ordering modules.
  const legacy=await browser.newPage({viewport:{width:390,height:844}}),legacyErrors=[],assetRequests=[];
  legacy.on('pageerror',e=>legacyErrors.push(e.message));
  await legacy.route('**/*',async route=>{
   const url=new URL(route.request().url());if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
   if(url.pathname==='/api/data')return route.fulfill({json:{business:{id:bid,name:'Disponibilidad QA'},products,acceptingOrders:false}});
   if(url.pathname==='/api/catalog/asset'){assetRequests.push(url.search);return route.fulfill({contentType:'image/png',body:png});}
   return route.fulfill({status:404,body:'Not found'});
  });
  await legacy.goto(origin+'/catalogo.html?businessId='+bid);
  await legacy.getByRole('img',{name:'Torta QA'}).waitFor({state:'visible'});
  assert.equal(await legacy.getByRole('img',{name:'Torta QA'}).getAttribute('src'),'/api/catalog/asset?businessId='+bid+'&key='+pid);
  await legacy.waitForFunction(()=>document.querySelector('.product-photo')?.complete);
  assert(assetRequests.some(q=>q.includes('businessId='+bid)&&q.includes('key='+pid)));
  assert.equal(await legacy.locator('#cartPanel').isVisible(),false);
  for(const width of [320,390,768,1440]){
   await legacy.setViewportSize({width,height:900});
   assert(await legacy.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Legacy catalog overflow '+width);
  }
  assert.deepEqual(legacyErrors,[]);
  await legacy.close();

  // Execute the real Availability form handlers and compressor in Chromium.
  // Only the session and backend persistence are synthetic; no customer data is touched.
  const app=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
  const erp=fs.readFileSync(path.join(__dirname,'..','erp-modules.js'),'utf8');
  const formStart=app.indexOf('  let msAvailabilityPhotoRevision='),formEnd=app.indexOf("  $('#copyCatalogLink')?.addEventListener",formStart);
  const gateStart=app.indexOf('  const BUSINESS_MODULE_META='),gateEnd=app.indexOf('  function clientOperationalKeys(',gateStart);
  const compressionStart=erp.indexOf('  async function compressCatalogImage('),compressionEnd=erp.indexOf('  function refreshCatalogMediaEditor(',compressionStart);
  assert(formStart>=0&&formEnd>formStart&&gateStart>=0&&gateEnd>gateStart&&compressionStart>=0&&compressionEnd>compressionStart);
  const photo=await browser.newPage({viewport:{width:390,height:900}}),photoErrors=[];
  photo.on('pageerror',e=>photoErrors.push(e.message));await photo.route('**/*',r=>r.abort());
  await photo.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body data-ms-client-session="true" data-ms-client-plan="basic" data-ms-experience="simple"><main class="page-content"></main></body></html>');
  await photo.evaluate(app=>{
   const source=new DOMParser().parseFromString(app,'text/html');
   for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const section=source.getElementById('page-productos');section.classList.add('active');document.querySelector('main').append(section);
  },app);
  const harness=[
   "const $=s=>document.querySelector(s);let state={products:[]},cloudReady=true,cloudSaving=false,cloudConflict=false,cloudSaveTimer=null,pending=false;",
   "const setText=(s,v)=>{const n=$(s);if(n)n.textContent=v;};const notify=m=>window.qa.lastNotice=m;const updateCounters=()=>{};const msDailyMatches=()=>true;const escapeHTML=v=>String(v??'').replace(/[&<>\"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;',\"'\":'&#39;'}[c]));const money=String,parseGsAmount=Number,makeId=()=> '22222222-2222-4222-8222-222222222222';const confirmDelete=()=>true;",
   "window.qa={calls:[],stored:{},stocks:{},records:[],failPhoto:false,lastNotice:''};const saveState=()=>{pending=true;return true;};const cloudHasPendingWrite=()=>pending;async function flushCloudWrite(){window.qa.records=JSON.parse(JSON.stringify(state.products));window.qa.calls.push('sync');pending=false;}",
   "window.PanaderiaAuth={user:null,api:async(url,options)=>{const q=window.qa;if(url==='/api/business/availability-stock'){if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.productId))throw Error('Stock product not synchronized');if((q.stocks[p.productId]??0)!==p.expectedStock)throw Error('Stock changed');q.calls.push({stockChange:p});q.stocks[p.productId]=p.quantity;return {stock:p.quantity};}return {canManage:window.PanaderiaAuth.user?.role==='admin',branchName:'Sucursal QA',products:q.records.map(r=>({id:r.id,stock:q.stocks[r.id]??0}))};}if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.key))throw Error('Product not synchronized');q.calls.push(p);if(q.failPhoto){q.failPhoto=false;throw Error('Límite alcanzado');}if(p.imageAction==='remove')delete q.stored[p.key];else q.stored[p.key]=p.image;return {hasImage:!!q.stored[p.key]};}const k=new URL(url,'https://qa.test').searchParams.get('key');return {hasImage:!!q.stored[k],image:q.stored[k],imageCount:Object.keys(q.stored).length,imageLimit:100};}};"
  ].join('\n');
  await photo.addScriptTag({content:harness+'\n'+app.slice(gateStart,gateEnd)+'\n'+erp.slice(compressionStart,compressionEnd)+'\n'+app.slice(formStart,formEnd)+'\nwindow.qaUser=(u)=>{window.PanaderiaAuth.user=u;window.dispatchEvent(new Event("panaderia:authenticated"));renderProducts();};window.qaState=()=>state.products;'});
  const owner={id:'owner-qa',businessId:bid,role:'admin',license:{valid:true,isTrial:true,plan:'basic',modules:['dashboard','products']},businessConfig:{modules:['dashboard','products']}};
  for(const plan of ['basic','professional','enterprise'])for(const isTrial of [true,false]){
   await photo.evaluate(u=>window.qaUser(u),{...owner,license:{...owner.license,plan,isTrial}});
   assert(await photo.locator('#msAvailabilityPhoto').isVisible(),'Photo hidden for '+plan+'/'+isTrial);
  }
  for(const width of [320,390,768,1440]){
   await photo.setViewportSize({width,height:900});
   const rect=await photo.locator('#msAvailabilityPhoto').boundingBox();
   assert(rect&&rect.x>=-1&&rect.x+rect.width<=width+2,'Photo input overflow '+width);
  }
  await photo.evaluate(u=>window.qaUser(u),owner);
  await photo.waitForFunction(()=>!document.querySelector('#productStock').disabled&&document.querySelector('#msAvailabilityStockStatus').textContent.includes('Stock actualizado'));
  const file=Buffer.from(await photo.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=100;const ctx=c.getContext('2d');ctx.fillStyle='#176b65';ctx.fillRect(0,0,160,100);return c.toDataURL('image/png').split(',')[1];}),'base64');
  const attachment={name:'qa.png',mimeType:'image/png',buffer:file};
  await photo.locator('#productName').fill('Producto con foto');
  await photo.locator('#productPrice').fill('10000');
  await photo.locator('#productStock').fill('5');
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  const created=await photo.evaluate(()=>({records:window.qa.records,calls:window.qa.calls}));
  assert.equal(created.records.length,1);assert.equal(created.records[0].id,pid);assert(!('image' in created.records[0]));
  assert.equal(created.calls[0],'sync');assert.deepEqual(created.calls[1].stockChange,{productId:pid,quantity:5,expectedStock:0});assert.equal(created.calls[2].imageAction,'replace');
  assert.match(created.calls[2].image,/^data:image\/(jpeg|webp);base64,/);
  assert(Buffer.from(created.calls[2].image.split(',')[1],'base64').length<=96*1024);
  assert.match(await photo.locator('#productsTableBody').textContent(),/En stock.*5 disponibles/);
  assert.equal(await photo.evaluate(()=>window.qa.stocks[window.qa.records[0].id]),5);
  await photo.locator('[data-edit-product]').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía guardada.'));
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  await photo.evaluate(()=>{window.qa.failPhoto=true;window.qa.lastNotice='';});
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía pendiente'));
  assert.equal(await photo.locator('#productId').inputValue(),pid);
  assert.equal(await photo.locator('#msAvailabilityPhoto').evaluate(n=>n.files.length),1);
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  assert.equal((await photo.evaluate(()=>window.qaState())).length,1);
  await photo.locator('[data-edit-product]').click();
  await photo.waitForFunction(()=>!document.querySelector('#msAvailabilityRemoveLabel').hidden);
  assert.equal(await photo.locator('#productStock').inputValue(),'5');
  await photo.locator('#productStock').fill('0');
  await photo.locator('#msAvailabilityRemovePhoto').check();
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto actualizado y fotografía quitada.');
  assert.equal(await photo.evaluate(()=>Object.keys(window.qa.stored).length),0);
  assert.match(await photo.locator('#productsTableBody').textContent(),/Sin stock.*0 disponibles/);
  assert.deepEqual(await photo.evaluate(()=>window.qa.calls.filter(c=>c.stockChange).map(c=>c.stockChange)),[{productId:pid,quantity:5,expectedStock:0},{productId:pid,quantity:0,expectedStock:5}]);
  for(const user of [{...owner,role:'employee',permissions:{'products.manage':true}},{...owner,role:'supervisor',permissions:{'products.manage':true}},{...owner,isPlatformAdmin:true},{...owner,license:{...owner.license,valid:false}},{...owner,license:{...owner.license,modules:['dashboard']}}]){
   await photo.evaluate(u=>window.qaUser(u),user);
   assert(!(await photo.locator('#msAvailabilityPhoto').isVisible()),'Unauthorized photo input visible');
  }
  assert.deepEqual(photoErrors,[]);await photo.close();
  console.log('PASS availability photo and real-stock browser: actual form, six license/trial cases, four viewports, real compression, product-stock-photo persistence order, compare-and-set quantities, retry without duplicate, replacement, removal, positive and zero stock labels, denied roles and legacy public product image.');


  // Real owner draft controls, mocked authenticated transport with server-side validator.
  const menuLib=require('../lib/catalog-menu'),menuSrc=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
  const start=menuSrc.indexOf('  function menuDraftAccess(){'),end=menuSrc.indexOf('  function renderCatalogSettings(data){',start);
  assert(start>=0&&end>start);
  const industryGate=menuSrc.split('\n').find(line=>line.trim().startsWith('function gastroBusiness(){'));
  assert(industryGate,'Actual industry gate must exist');
  const editorPage=await browser.newPage({viewport:{width:390,height:844}}),editorErrors=[],menuCalls=[];
  editorPage.on('pageerror',e=>editorErrors.push(e.message));
  await editorPage.route(origin+'/editor-qa',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:12px;font:16px system-ui}input,select,button{max-width:100%}label{display:block}input:not([type=checkbox]),select{display:block;width:100%}.border{border:1px solid #ddd}.p-3{padding:12px}.p-2{padding:8px}[hidden]{display:none!important}</style><main id="editor"></main>'}));
  let draftType='commercial',draftSpec=null,prepState={enabled:false,unassigned:1,products:[{id:pid,name:'Pizza QA',category:'Pizzas',area:'unassigned'}]};
  await editorPage.exposeFunction('qaMenuApi',async (url,options)=>{
    menuCalls.push({url,options});const body=options.body?JSON.parse(options.body):null;
    if(url==='/api/business/catalog-preparation'){if(body){assert.deepEqual(body,{enabled:true,products:[{id:pid,area:'kitchen'}]});prepState={enabled:true,unassigned:0,products:[{id:pid,name:'Pizza QA',category:'Pizzas',area:'kitchen'}]};}return prepState;}
    if(body){const data=menuLib.normalizeDraft(body);if(data.action==='type')draftType=data.type;else{assert.equal(data.key,pid);assert.equal(draftType,'gastronomic');draftSpec=data.spec;}}
    const key=body?.key||new URL(url,origin).searchParams.get('key');
    return {type:draftType,key,spec:key?draftSpec:null,draftOnly:true};
  });
  await editorPage.goto(origin+'/editor-qa');
  await editorPage.evaluate(({source,industryGate,pid})=>{
    const $=(selector,root=document)=>root.querySelector(selector);
    const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
    let permitted=true,scope='owner-a',industry='restaurantes';
    const catalogOwner=()=>permitted,canModule=key=>permitted&&key==='delivery',erpScope=()=>scope,user=()=>({businessConfig:{industry}});
    window.PanaderiaAuth={api:(url,options)=>window.qaMenuApi(url,options)};
    // Load the exact editor implementation without unrelated application boot code.
    const setup=new Function('$','esc','catalogOwner','canModule','erpScope','user','pid',industryGate+'\n'+source+'\nconst c={available:true,products:[{id:pid,name:"Pizza QA",category:"Pizzas",price:45000}]}; document.querySelector("#editor").innerHTML=renderMenuDraft(c)+renderPreparationSettings(c);function canConfigureCatalog(){return catalogOwner();}function catalogPageActive(){return true;}document.addEventListener("click",e=>{const b=e.target.closest("[data-preparation-action]");if(b)handlePreparationClick(b);});document.addEventListener("click",handleMenuDraftClick);document.addEventListener("input",markMenuDraftDirty);window.qaMenuRender=()=>renderMenuDraft(c);');
    setup($,esc,catalogOwner,canModule,erpScope,user,pid);window.qaDeny=()=>{permitted=false;scope='employee';};window.qaIndustry=value=>{industry=value;};
  },{source:menuSrc.slice(start,end),industryGate,pid});
  await editorPage.locator('[data-preparation-action=load]').click();
  await editorPage.locator('[data-preparation-product]').waitFor({state:'visible'});
  await editorPage.locator('[data-preparation-enabled]').check();
  await editorPage.locator('[data-preparation-product]').selectOption('kitchen');
  await editorPage.locator('[data-preparation-action=save]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-preparation-status]').textContent.includes('Áreas guardadas'));
  assert.equal(prepState.enabled,true);
  assert.equal(await editorPage.locator('[data-preparation-product]').inputValue(),'kitchen');
  await editorPage.locator('[data-menu-action=open]').click();
  await editorPage.locator('#msMenuType').waitFor({state:'visible'});
  assert.equal(await editorPage.locator('[data-menu-gastro]').isVisible(),false);
  await editorPage.locator('#msMenuType').selectOption('gastronomic');
  await editorPage.locator('[data-menu-action=type]').click();
  await editorPage.locator('#msMenuProduct').waitFor({state:'visible'});
  await editorPage.locator('#msMenuProduct').selectOption(pid);
  await editorPage.locator('[data-menu-action=load]').click();
  await editorPage.locator('[data-menu-product]').waitFor({state:'visible'});
  await editorPage.locator('[data-menu-action=add-size]').click();
  const size=editorPage.locator('[data-menu-size]');
  await size.locator('[data-menu-value=label]').fill('Familiar');
  await size.locator('[data-menu-value=price]').fill('80000');
  await size.locator('[data-menu-value=maxFlavors]').fill('2');
  await editorPage.locator('[data-menu-action=add-flavors]').click();
  let group=editorPage.locator('[data-menu-group]').first();
  await group.locator('[data-menu-option] [data-menu-value=label]').first().fill('Muzzarella');
  await group.locator('[data-menu-action=add-option]').click();
  await group.locator('[data-menu-option] [data-menu-value=label]').last().fill('Catupiry');
  await group.locator('[data-menu-option] [data-menu-value=extra]').last().fill('10000');
  await group.locator('[data-menu-value=max]').fill('2');
  await group.locator('[data-menu-option]').last().locator('summary').click();
  await group.locator('[data-menu-option]').last().locator('[data-menu-size-ref]').fill('12000');
  await editorPage.locator('[data-menu-action=add-group]').click();
  group=editorPage.locator('[data-menu-group]').last();
  await group.locator('[data-menu-value=label]').first().fill('Borde');
  await group.locator('[data-menu-option] [data-menu-value=label]').fill('Cheddar');
  await group.locator('[data-menu-option] [data-menu-value=extra]').fill('8000');
  await editorPage.locator('[data-menu-action=save]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-status]').textContent.includes('Borrador del plato guardado'));
  assert.equal(draftSpec.sizes[0].price,80000);assert.equal(draftSpec.groups[0].options.length,2);
  assert.equal(draftSpec.groups[0].options[1].bySize[draftSpec.sizes[0].id],12000);
  assert.equal(menuLib.quoteMenuSelection(draftSpec,{sizeId:draftSpec.sizes[0].id,choices:{[draftSpec.groups[0].id]:draftSpec.groups[0].options.map(o=>o.id),[draftSpec.groups[1].id]:[draftSpec.groups[1].options[0].id]},notes:'Sin cebolla'},45000).unitPrice,100000);
  for(const width of [320,390,768,1440]){await editorPage.setViewportSize({width,height:900});assert(await editorPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Menu editor overflow '+width);}
  await editorPage.locator('[data-menu-action=load]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-status]').textContent.includes('Borrador guardado cargado'));
  assert.equal(await editorPage.locator('[data-menu-size] [data-menu-value=label]').inputValue(),'Familiar');
  await editorPage.locator('#msMenuType').selectOption('commercial');
  await editorPage.locator('[data-menu-action=type]').click();
  await editorPage.waitForFunction(()=>document.querySelector('[data-menu-gastro]').hidden);
  assert(draftSpec,'Changing type must preserve the saved draft');
  const beforeDenied=menuCalls.length;
  await editorPage.evaluate(()=>{window.qaIndustry('ferreterias');document.querySelector('[data-menu-action=type]').click();});
  assert.equal(await editorPage.evaluate(()=>window.qaMenuRender()),'','Non-gastronomic industry cannot configure dishes');
  assert.equal(menuCalls.length,beforeDenied);
  await editorPage.evaluate(()=>window.qaIndustry('cafeterias_bares'));
  assert.match(await editorPage.evaluate(()=>window.qaMenuRender()),/Menú gastronómico/);
  await editorPage.evaluate(()=>{window.qaDeny();document.querySelector('[data-menu-action=type]').click();});
  assert.equal(await editorPage.evaluate(()=>window.qaMenuRender()),'');
  assert.equal(menuCalls.length,beforeDenied);
  assert.deepEqual(editorErrors,[]);await editorPage.close();
  console.log('PASS gastronomic draft editor: actual controls, private mode, sizes, flavors, per-size pricing, reload, preserved drafts and denied roles.');

  assert.deepEqual(errors,[]);
  console.log('Catalog browser QA passed: 6 viewports, logo, metadata, delivery fee reconfirmation, retry identity, WhatsApp, cash pickup and hidden inactive checkout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
