'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),identity=require('../lib/catalog-identity');
const html=fs.readFileSync(path.join(__dirname,'..','catalogo.html'),'utf8');
const bid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1Z0AAAAASUVORK5CYII=','base64');
const origin='https://catalog.test',slug='qa-tienda';

const mapSource=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
const mapStart=mapSource.indexOf('  const validCatalogMap='),mapEnd=mapSource.indexOf('  const catalogLogoData=',mapStart);
assert(mapStart>=0&&mapEnd>mapStart);
const parseMapCoords=new Function(mapSource.slice(mapStart,mapEnd)+'\nreturn catalogMapCoordinates;')();
const coords={latitude:-25.5,longitude:-54.6};
assert.deepEqual(parseMapCoords('-25.5, -54.6'),coords);
assert.deepEqual(parseMapCoords('https://www.google.com/maps/search/?api=1&query=-25.5%2C-54.6'),coords);
assert.deepEqual(parseMapCoords('https://maps.google.com/?q=-25.5,-54.6'),coords);
for(const bad of ['https://maps.app.goo.gl/Example','https://www.google.com/maps/@-25.5,-54.6,18z','https://www.google.com/maps/dir/?query=-25.5,-54.6','https://www.google.com/maps/search/?query=-25.5,-54.6&q=-26,-55','https://example.invalid/maps?q=-25.5,-54.6','https://www.google.com/maps/search/?query=Restaurant','91,-54.6','-25.5,181','-25.5,',''])assert.equal(parseMapCoords(bad),null,bad);
console.log('PASS catalog GPS: explicit coordinates only, no viewport or short-link guesses, range validation.');




async function checkPublicTrackingBrowser(browser){
 // The service worker must leave both tracking assets and private status requests to the network.
 const vm=require('node:vm'),listeners={};
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'..','sw.js'),'utf8'),{URL,self:{location:{origin},addEventListener:(name,fn)=>{listeners[name]=fn;}}});
 for(const path of ['/seguimiento.html','/seguimiento.js','/api/catalog/order-status']){
  let intercepted=false;listeners.fetch({request:{url:origin+path,method:path.startsWith('/api')?'POST':'GET',mode:path.endsWith('.html')?'navigate':'cors'},respondWith(){intercepted=true;}});
  assert(!intercepted,'Tracking must never cache or fall back to the private app: '+path);
 }
 const trackingHtml=fs.readFileSync(path.join(__dirname,'..','seguimiento.html'),'utf8');
 const trackingJs=fs.readFileSync(path.join(__dirname,'..','seguimiento.js'),'utf8');
 const rid='88888888-8888-4888-8888-888888888888',calls=[];
 let current='pending',failure=0;
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin!==origin)return route.abort();
   if(u.pathname==='/seguimiento.html')return route.fulfill({contentType:'text/html',body:trackingHtml});
   if(u.pathname==='/seguimiento.js')return route.fulfill({contentType:'application/javascript',body:trackingJs});
   if(u.pathname==='/api/catalog/order-status'){
    calls.push({url:u.href,method:route.request().method(),body:route.request().postDataJSON(),headers:route.request().headers()});
    if(failure)return route.fulfill({status:failure,json:{error:'QA error'}});
    return route.fulfill({json:{orderNumber:'WEB-QA-LONG',displayOrderNumber:'PED-0001',orderDate:'2026-12-16',status:current,subtotal:18000,recipient_name:'PRIVATE-NAME',address:'PRIVATE-ADDRESS'}});
   }
   return route.abort();
  });
  await page.goto(origin+'/seguimiento.html#v1.invalid');
  assert.match(await page.locator('#notice').textContent(),/no es válido/);assert.equal(calls.length,0);
  await page.goto(origin+'/seguimiento.html#v1.'+bid+'.'+rid);
  await page.locator('#orderCard').waitFor({state:'visible'});await page.waitForFunction(()=>!document.querySelector('#refresh').disabled);
  assert.equal(calls.length,1);assert.equal(calls[0].method,'POST');assert.equal(calls[0].url,origin+'/api/catalog/order-status');assert.deepEqual(calls[0].body,{businessId:bid,requestId:rid});assert.equal(calls[0].headers.referer,undefined);
  assert.equal(await page.locator('#orderNumber').textContent(),'PED-0001');
  assert.equal(await page.locator('#orderDate').textContent(),'16/12/2026');
  assert.match(await page.locator('#statusTitle').textContent(),/Pedido recibido/);
  assert.doesNotMatch(await page.locator('body').textContent(),/PRIVATE-NAME|PRIVATE-ADDRESS/);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Tracking overflow '+width);
  }
  for(const [status,label] of [['confirmed','Pedido confirmado'],['preparing','En preparación'],['ready','Pedido listo'],['out_for_delivery','En camino'],['delivered','Pedido finalizado'],['cancelled','Pedido cancelado']]){
   current=status;await page.locator('#refresh').click();
   await page.waitForFunction(label=>document.querySelector('#statusTitle').textContent===label&&!document.querySelector('#refresh').disabled,label);
  }
  assert.equal(await page.locator('#steps').isVisible(),false);
  failure=503;await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#refresh').disabled&&document.querySelector('#notice').textContent.includes('última consulta'));
  failure=404;await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#orderCard').hidden&&document.querySelector('#notice').textContent.includes('No se encontró'));
  assert.deepEqual(errors,[]);
  console.log('PASS public private-link tracking: seven states, invalid link, POST bearer only, stale-state errors, privacy and four viewport sizes.');
 }finally{await page.close();}
}

async function checkCompactCashierBrowser(browser){
 const source=mapSource;
 const start=source.indexOf('  function orderTicketButton('),end=source.indexOf('  function renderNamedAccounts(',start);
 assert(start>=0&&end>start,'Extract only the existing order-ticket and compact-history helpers');
 const css=source.match(/style\.textContent\+='( \.ms-pos-primary[^\n]+)';document.head.appendChild/)[1];
 const render=new Function('esc','money','orderCanBeCollected','fulfillmentLabel','localFulfillment','orderPaymentControls',source.slice(source.indexOf('  function orderNeedsAttention('),source.indexOf('  function renderGastroCashier('))+source.slice(start,end)+'\nreturn renderCompactOrderHistory;')(v=>String(v??''),v=>'Gs. '+v,()=>true,()=> 'Retiro en el local',()=>true,()=>'<button>Registrar cobro</button>');
 const page=await browser.newPage({viewport:{width:390,height:844}});
 try{
  const orders=[{id:'qa',daily_order_number:'PED-0001',recipient_name:'Nombre de ejemplo de cliente',created_at:'2026-12-15T22:00:00Z',status:'confirmed',total:18000,items:[{quantity:1,description:'Pizza personalizada · Familiar · 2 sabores, borde de queso',unit_price:18000}]}];
  await page.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><style>*{box-sizing:border-box}body{font:15px Arial;margin:12px}'+css+'</style><details><summary class="ms-pos-primary"><span class="ms-pos-primary-icon">+</span><span><strong>Nuevo pedido manual</strong><small>Registrar un pedido del local, retiro o delivery</small></span></summary><form><input placeholder="Cliente"></form></details>'+render(orders,true,{confirmed:'Confirmado'},()=>'<option>Confirmado</option>'));
  await page.locator('.ms-pos-primary').click();assert(await page.locator('form').isVisible());await page.locator('.ms-pos-primary').click();
  await page.locator('.ms-history-heading').click();
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Collapsed history overflows '+width);
   await page.locator('.ms-order-history-row>summary').click();assert(await page.locator('.ms-history-items').isVisible());
   assert(await page.getByRole('button',{name:'Imprimir pedido'}).isVisible());
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Expanded history overflows '+width);
   await page.locator('.ms-order-history-row>summary').click();
  }
  const result=await page.evaluate(async({helpers,order})=>{
   const run=new Function('esc','money','fulfillmentLabel','orderPaymentMethod','currentModule','canModule','canDeliveryOffice','cache','user','window','erpScope','activeBranchId','api',helpers+'\nreturn {openOrderTicket};');
   let opened=0,alerts=0;
   const proxy={alert(){alerts++;},open(){opened++;throw Error('Ticket must not use popup');},addEventListener:window.addEventListener.bind(window),removeEventListener:window.removeEventListener.bind(window)};
   const mock={...order,catalog_paid:true,payment_method:'Transferencia',recipient_name:'<img src=x onerror=alert(1)>',phone:'999-PRIVATE',address:'private-address'};
   const args=[v=>String(v??''),v=>'Gs. '+v,()=> 'Retiro en el local',o=>o.payment_method,'delivery',()=>true];
   let reads=0;const scope=()=> 'qa',api=async(module,method)=>{assertBrowserRead(module,method);reads++;return {orders:[mock]};};
   const assertBrowserRead=(module,method)=>{if(module!=='delivery'||method!=='GET')throw Error('Print must only read');};
   await run(...args,()=>false,{delivery:{orders:[]}},()=>({businessName:'Negocio QA'}),proxy,scope,'qa',api).openOrderTicket(mock.id);
   const denied=!document.getElementById('msTicketDialog')&&reads===0;
   await run(...args,()=>true,{delivery:{orders:[]}},()=>({businessName:'Negocio QA'}),proxy,scope,'qa',api).openOrderTicket('missing');
   const missing=!document.getElementById('msTicketDialog')&&alerts===1;
   await run(...args,()=>true,{delivery:{orders:[]}},()=>({businessName:'Negocio QA'}),proxy,scope,'qa',api).openOrderTicket(mock.id);
   const dialog=document.getElementById('msTicketDialog'),doc=dialog.querySelector('iframe').contentDocument;
   const paidText=doc.querySelector('main').textContent,unsafe=doc.querySelector('img,script')!==null,inside=dialog.open&&doc.querySelector('main').nextElementSibling.classList.contains('print-tools');
   dialog.close();await new Promise(resolve=>setTimeout(resolve,10));
   await run(...args,()=>true,{delivery:{orders:[mock]}},()=>({businessName:'Negocio QA'}),proxy,scope,'qa',async()=>({orders:[{...mock,catalog_paid:false}]})).openOrderTicket(mock.id);
   const second=document.getElementById('msTicketDialog'),unpaidText=second.querySelector('iframe').contentDocument.querySelector('main').textContent;
   second.close();return {denied,missing,opened,paidText,unsafe,inside,unpaidText};
  },{helpers:source.slice(source.indexOf('  function thermalLayout('),source.indexOf('  function thermalPanel('))+source.slice(start,end),order:orders[0]});
  assert(result.denied&&result.missing&&result.opened===0&&result.inside&&!result.unsafe);
  assert.match(result.paidText,/Negocio QA.*PED-0001.*Pizza personalizada.*Gs\. 18000.*Cobro registrado · Transferencia/s);
  assert(!result.paidText.includes('999-PRIVATE')&&!result.paidText.includes('private-address'));
  assert.match(result.unpaidText,/Sin cobro registrado/);assert.match(result.paidText,/Generado con MATTSYSTEM/);assert(!result.unpaidText.includes('Transferencia'));
  console.log('PASS order tickets: correct payment state, read-only and unauthorized roles, escaped content and compact history at four widths.');
 }finally{await page.close();}
}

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
    'const api=async(module,method,body,query)=>{const params=new URLSearchParams(query),id=body?.id||params.get("id"),op=body?.op||params.get("op"),o=state.orders.find(x=>x.id===id);state.calls.push({module,method,op,id,body});if(!o)throw Error("Unknown synthetic order");const proofs=state.proofs[id]||(state.proofs[id]=[]);if(op==="choose"){await new Promise(r=>setTimeout(r,40));if(state.failChooseFor===id)throw Error("QA choice failed");o.cashier_payment_choice=body.method;return {method:body.method};}if(op==="list")return {paid:o.catalog_paid===true,method:o.catalog_paid?o.payment_method:o.cashier_payment_choice,proofs:proofs.map(({base64,...p})=>p)};if(op==="attach"){proofs.push({id:"proof-"+proofs.length,name:body.name,mime:body.mime,uploadedBy:"QA cashier",createdAt:"2026-12-14T10:00:00Z",base64:body.base64});return {paid:o.catalog_paid===true};}if(op==="read")return proofs.find(p=>p.id===params.get("proofId"));if(op==="collect"){if(body.confirmed!==true||(o.catalog_paid&&body.method!==o.payment_method)||body.total!==o.total)throw Error("Unconfirmed payment");if(!o.catalog_paid){o.cashier_payment_choice=body.method;o.catalog_paid=true;o.payment_method=body.method;state.sales++;}await new Promise(r=>setTimeout(r,80));if(state.loseResponse){state.loseResponse=false;throw Error("QA lost response");}return {saleId:"synthetic-sale"};}throw Error("Unexpected op "+op);};'+
    helpers+'\n'+change+'\ndocument.addEventListener("click",async event=>{'+click+'\n});window.qaPaymentRender=render;render();');
   setup($,esc,state);
  },{helpers:source.slice(start,end),change:source.slice(changeStart,changeEnd),click:source.slice(clickStart,clickEnd)});
  for(const [id,label] of [['order-c','Tarjeta (integración pendiente)'],['order-d','QR (integración pendiente)'],['order-e','A definir']]){
   const box=page.locator('[data-order-payment-box][data-order-id="'+id+'"]').first();
   assert.equal(await box.locator('[data-catalog-payment]').inputValue(),'','Unsupported payment must not select cash');
   assert.match(await box.locator('[data-order-payment-status]').textContent(),/Este medio no está integrado/);
   assert.ok((await box.locator('[data-catalog-payment]').textContent()).includes(label),'Missing unsupported method label: '+label);
   assert.equal(await box.locator('[data-catalog-collect]').isDisabled(),true,'Unsupported payment must not allow collection');
  }
  const undefinedBox=page.locator('[data-order-payment-box][data-order-id="order-e"]').first();
  await undefinedBox.locator('[data-catalog-payment]').selectOption('Efectivo');
  assert.equal(await undefinedBox.locator('[data-catalog-collect]').isEnabled(),true);
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.length),0,'Method selection is local; no separate save');
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),0,'Selecting a payment method does not register a sale');
  const order=page.locator('[data-order-payment-box][data-order-id="order-a"]').first();
  await order.locator('[data-catalog-payment]').selectOption('Transferencia');
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.length),0,'No preliminary payment save');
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
  await page.waitForFunction(()=>document.querySelector('[data-order-id="order-a"] [data-order-payment-status]').textContent.includes('QA lost response'));
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.op==='collect').length),1,'Double click must send only one request');
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),1);
  await collect.click();
  await page.waitForFunction(()=>!document.querySelector('[data-order-id="order-a"] [data-catalog-collect]'));
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),1,'Retry must retain the synthetic sale');
  const calls=await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.op==='collect'));
  assert.equal(calls.length,2);assert(calls.every(c=>c.body.method==='Transferencia'&&c.body.total===25000&&c.body.confirmed));
  assert.match(await page.evaluate(()=>window.qaPayment.confirms.at(-1)),/Gs\. 25000 por Transferencia/);
  await order.locator('[data-order-proof]').click();
  await page.locator('#msOrderProofDialog').getByText('Cobro registrado',{exact:true}).waitFor();
  assert.equal(await page.locator('#msOrderProofDialog [data-proof-download]').count(),2);
  await page.locator('#msOrderProofDialog [data-proof-close]').click();
  assert.equal(await page.locator('[data-order-id="legacy-manual"]').count(),0,'Legacy manual orders must never be eligible for a second collection');
  const second=page.locator('[data-order-payment-box][data-order-id="order-b"]').first();
  await second.locator('[data-catalog-payment]').selectOption('Transferencia');
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.id==='order-b').length),0);
  await second.locator('[data-catalog-collect]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-order-id="order-b"] [data-catalog-collect]'));
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),2);
  assert.equal(await page.evaluate(()=>window.qaPayment.proofs['order-b'].length),0,'Transfer receipt is optional');
  const defaultCash=page.locator('[data-order-id="order-f"]');
  const before=await page.evaluate(()=>window.qaPayment.confirms.length);
  await defaultCash.locator('[data-catalog-collect]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-order-id="order-f"] [data-catalog-collect]'));
  assert.equal(await page.evaluate(()=>window.qaPayment.sales),3);
  assert.equal(await page.evaluate(()=>window.qaPayment.confirms.length),before+1,'Only one confirmation for default cash');
  assert.equal(await page.evaluate(()=>window.qaPayment.calls.filter(c=>c.id==='order-f'&&c.op==='choose').length),0);
  assert.deepEqual(await page.evaluate(()=>window.qaPayment.alerts),[],'No successful payment alerts');
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS order payments: 4 viewports, persistent choice, PNG and PDF uploads, no payment on attachment, download, confirmation, double click, retry, optional proof.');
}


async function checkRestaurantScreens(browser){
 const page=await browser.newPage({viewport:{width:400,height:820},reducedMotion:'reduce'});
 const errors=[],orders=[];
 page.on('pageerror',e=>errors.push(e.message));
 const business={id:bid,slug:'qa-restaurante',name:'Restaurante QA',menuType:'gastronomic',pickup:true,delivery:false,
   template:'restaurant',layout:'grid',salesMode:'orders',sections:['home','products','hours','location','contact'],
   address:'Calle QA',hours:'Todos los días',whatsapp:'595981123456',hasCover:true};
 const products=['Hamburguesa clásica','Hamburguesa con panceta','Hamburguesa doble cheddar','Agua mineral 500 ml','Gaseosa cola 500 ml','Gaseosa limón 500 ml','Papas fritas'].map((name,i)=>({
   id:'plato-'+i,name,category:i<3?'Hamburguesas':i<6?'Bebidas':'Acompañamientos',price:[18000,28000,30000,4000,7000,7000,12000][i],available:true,hasImage:true,orderLimit:8
 }));
 const response={business,products,acceptingOrders:true},url=origin+'/catalogo/'+business.slug;
 const visible=async(s,v)=>assert.equal(await page.locator(s).isVisible(),v,s+' in '+page.url());
 const click=s=>page.locator(s).click();
 async function screen(name){
   const home=name==='inicio';
   await page.locator('body[data-restaurant-page="'+name+'"]').waitFor();
   for(const nav of ['#restaurantBottomNav','#shopNav']){
     const current=page.locator(nav+' [aria-current="page"]');
     assert.equal(await current.count(),1);
     assert.equal(await current.getAttribute('href'),'#'+name);
   }
   await visible('.shop-hero',home);await visible('#catalogGrid',home);
   await visible('#restaurantCategories',home);await visible('#cartPanel',name==='carrito');
   await visible('#comercio',name==='informacion');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Page overflow on '+name);
 }
 try{
   await page.route('**/*',r=>{
     const u=new URL(r.request().url());
     if(u.origin!==origin)return r.abort();
     if(u.pathname==='/catalogo/'+business.slug)return r.fulfill({contentType:'text/html',body:identity.renderPage(html,{business},origin)});
     if(u.pathname==='/api/catalog/public')return r.fulfill({json:response});
     if(u.pathname==='/api/catalog/asset')return r.fulfill({contentType:'image/png',body:png});
     if(u.pathname==='/api/catalog/order')orders.push(r.request().method());
     return r.fulfill({json:{}});
   });
   await page.goto(url);
   for(const width of [320,360,390,430,768,1440]){
     await page.setViewportSize({width,height:820});await screen('inicio');
     const layout=await page.evaluate(()=>{
       const groups=[...document.querySelectorAll('.restaurant-group')],grid=document.querySelector('#catalogGrid');
       const row=[...groups[0].querySelectorAll('.item')].map(el=>el.getBoundingClientRect());
       const hero=document.querySelector('.shop-hero').getBoundingClientRect(),cover=document.querySelector('#shopCoverFigure').getBoundingClientRect();
       return {
         coverFits:Math.abs(hero.width-cover.width)<2&&Math.abs(hero.y-cover.y)<2,
         fullWidth:groups.length===3&&groups.every(g=>g.clientWidth>=grid.clientWidth-2),
         threeAcross:row.length===3&&row.every(b=>b.width>=90&&Math.abs(b.y-row[0].y)<2)&&row[1].x>row[0].x&&row[2].x>row[1].x,
         prices:[...grid.querySelectorAll('.price')].every(p=>p.scrollWidth<=p.clientWidth+1&&p.offsetHeight<=parseFloat(getComputedStyle(p).lineHeight)+1),
         controls:grid.querySelectorAll('.restaurant-add').length===0&&grid.querySelectorAll('.store-detail-link').length===7
       };
     });
     assert.deepEqual(layout,{coverFits:true,fullWidth:true,threeAcross:true,prices:true,controls:true},'Card sizes at '+width);
   }
   await page.setViewportSize({width:390,height:820});
   await click('#restaurantBottomCart');await screen('carrito');
   await visible('#orderForm',false);await visible('#cartContinue',true);
   await click('#cartContinue');await screen('inicio');
   assert.equal(await page.locator('#restaurantBottomCarta').isVisible(),false);
   assert.equal(await page.locator('#shopNav a[href="#carta"]').count(),0);
   assert.equal(await page.locator('#catalogGrid .restaurant-add').count(),0);
   await click('#producto-plato-0 .product-photo');
   await page.locator('#menuDialog').waitFor({state:'visible'});
   assert.equal(await page.locator('#menuDishName').textContent(),'Hamburguesa clásica');
   assert.equal(await page.locator('#restaurantBottomCartCount').textContent(),'0');
   await click('#menuAdd');await page.locator('#menuDialog').waitFor({state:'hidden'});
   await screen('inicio');assert.equal(await page.locator('#restaurantBottomCartCount').textContent(),'1');
   await click('#restaurantHeaderCart');await screen('carrito');
   assert.equal(await page.locator('#rememberCart').count(),0);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('mattsystem:catalog-cart:v1:'))),true);
   await page.locator('#recipient').fill('Cliente QA');
   await click('#restaurantBottomCart');await screen('carrito');
   await click('#restaurantMenuToggle');await click('#shopNav a[href="#informacion"]');await screen('informacion');
   await visible('#shopNav',false);await visible('#shopMap',true);await visible('#hoursText',true);
   await page.goBack();await screen('carrito');
   assert.equal(await page.locator('#recipient').inputValue(),'Cliente QA');
   assert.match(await page.locator('#cartTotal').textContent(),/18[.\s]?000/);
   await page.goForward();await screen('informacion');
   await click('#restaurantBottomHome');await screen('inicio');
   await click('#restaurantCategories [data-category="Bebidas"]');await screen('inicio');
   assert.equal(await page.locator('#catalogGrid .item').count(),3);
   await click('#restaurantBottomInfo');await screen('informacion');
   await page.reload();await screen('informacion');
   await click('#restaurantMenuToggle');await click('#shopNav a[href="#carrito"]');
   await screen('carrito');assert.equal(await page.locator('.cart-line').count(),1);
   assert.equal(await page.locator('#recipient').inputValue(),'');
   assert.equal(await page.locator('#cartMemoryNotice').isVisible(),false);
   const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('mattsystem:catalog-cart:v1:')))));
   assert.equal(saved.automatic,true);assert.equal(saved.lines.length,1);assert.doesNotMatch(JSON.stringify(saved),/Cliente QA|recipient|phone|address/);
   await click('.cart-remove');await visible('#orderForm',false);
   assert.equal(await page.evaluate(()=>Object.keys(localStorage).some(k=>k.startsWith('mattsystem:catalog-cart:v1:'))),false);
   await click('#restaurantBottomHome');await click('.hero-action');await screen('inicio');
   await page.goto(url+'#producto-plato-4');await screen('inicio');await visible('#producto-plato-4',true);
   response.acceptingOrders=false;business.salesMode='menu';
   await page.reload();await screen('inicio');
   await visible('#restaurantBottomCart',false);assert.equal(await page.locator('#shopNav a[href="#carrito"]').count(),0);
   response.schedule={enabled:true,open:false};
   await page.reload();await page.locator('#closedNotice').waitFor();
   for(const selector of ['#restaurantBottomNav','#cartPanel','#catalogGrid','.shop-hero'])await visible(selector,false);
   assert.deepEqual(orders,[]);assert.deepEqual(errors,[]);
   console.log('PASS restaurant screens: six widths, both menus, history, category links, prices, cart state and closed store');
 }finally{await page.close();}
}

async function refreshRestaurantCheckout(page){
 await page.locator('#restaurantBottomHome').click();
 if(!await page.locator('#refreshCatalog').isVisible())await page.locator('#restaurantSearchToggle').click();
 await Promise.all([page.waitForResponse(r=>r.url().includes('/api/catalog/public?')),page.locator('#refreshCatalog').click()]);
 await page.waitForFunction(()=>!document.querySelector('#refreshCatalog').disabled);
 await page.locator('#restaurantBottomCart').click();
}

async function checkPizzaPhotoConfigurator(browser){
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],assetRequests=[],posts=[];
 page.on('pageerror',e=>errors.push(e.message));
 const ids={pizza:pid,first:'33333333-3333-4333-8333-333333333333',second:'44444444-4444-4444-8444-444444444444',drink:'55555555-5555-4555-8555-555555555555',burger:'66666666-6666-4666-8666-666666666666'};
 const business={id:bid,slug:'qa-pizza-photos',name:'Pizzería QA',menuType:'gastronomic',pickup:true,delivery:false,salesMode:'orders',template:'restaurant'};
 const spec={sizes:[{id:'personal',label:'Personal · 4 porciones',price:25000,maxFlavors:1,available:true},{id:'grande',label:'Grande · 8 porciones',price:60000,maxFlavors:2,available:true}],groups:[{id:'ms-pizza-border-paid-v2',label:'Borde',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'with-border',label:'Con borde',extra:5000,bySize:{grande:7000},available:true},{id:'without-border',label:'Sin borde',extra:0,bySize:{},available:true}]},{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'pepperoni',label:'Pepperoni',extra:0,bySize:{},available:true}]}],allowNotes:true};
 const items=[{id:ids.pizza,name:'Armá tu pizza',category:'Pizzas',price:1200000000,available:true,orderLimit:3,hasImage:true,menuSpec:spec},{id:ids.first,name:'Pizza Muzzarella',category:'Pizzas',price:25000,available:true,hasImage:true},{id:ids.second,name:'Pizza Pepperoni',category:'Pizzas',price:25000,available:true,hasImage:true},{id:ids.drink,name:'Agua',category:'Bebidas',price:5000,available:true},{id:ids.burger,name:'Hamburguesa QA',category:'Hamburguesas',description:'Carne, lechuga y tomate',price:25000,available:true,orderLimit:3,hasImage:true,menuSpec:{sizes:[],groups:[{id:'ms-product-extras-v1',label:'Extras',kind:'options',min:0,max:2,pricing:'sum',options:[{id:'queso',label:'Queso extra',extra:5000,bySize:{},available:true},{id:'panceta',label:'Panceta',extra:7000,bySize:{},available:true}]}],allowNotes:true}}];
 const coffeeId='77777777-7777-4777-8777-777777777777';
 items.push({id:coffeeId,name:'Café QA personalizable',category:'Bebidas',price:10000,available:true,orderLimit:3,hasImage:true,menuSpec:{sizes:[{id:'chico',label:'Chico',price:10000,maxFlavors:1,available:true},{id:'grande',label:'Grande',price:15000,maxFlavors:1,available:true}],groups:[{id:'leche',label:'Tipo de leche',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'entera',label:'Entera',extra:0,bySize:{},available:true},{id:'avena',label:'Avena',extra:3000,bySize:{grande:4000},available:true}]}],allowNotes:true}});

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
  await card.waitFor({state:'visible'});
  assert.equal(await page.locator('#cartPanel').isVisible(),false,'Empty checkout must be hidden');
  await card.locator('.product-photo').click();
  await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.getAttribute('data-pizza'),'true');
  assert.equal(await card.locator('.product-config-tag').textContent(),'Personalizá');
  assert.equal(await dialog.locator('#pizzaBrand').textContent(),'Pizzería QA');
  assert.match(await dialog.locator('#menuError').textContent(),/Elegí el sabor/);
  assert.equal(await dialog.locator('.menu-dialog-footer #menuError').isVisible(),true);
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
   assert(await dialog.locator('#menuAdd').isVisible());
   const geometry=await dialog.evaluate(el=>{const box=el.getBoundingClientRect(),footer=el.querySelector('.menu-dialog-footer').getBoundingClientRect(),button=el.querySelector('#menuAdd').getBoundingClientRect(),preview=el.querySelector('.menu-preview').getBoundingClientRect(),options=el.querySelector('.menu-options').getBoundingClientRect();return {footerVisible:footer.bottom<=innerHeight+1&&button.bottom<=box.bottom+1,split:preview.width>200&&options.left>preview.right+8};});
   assert(geometry.footerVisible,'Pizza footer must remain within viewport at '+width);
   if(width===1440)assert(geometry.split,'Desktop configurator must use two distinct columns');
   assert(await dialog.locator('.menu-dialog-footer #pizzaQuantityRow').isVisible(),'Quantity beside total '+width);
   if(width<=390){const rect=await dialog.boundingBox();assert(rect.x<=1&&rect.y<=1&&rect.width>=width-1&&rect.height>=843,'Mobile pizza should use full viewport');}
   if(process.env.MS_QA_SCREENSHOTS_DIR&&[390,1440].includes(width)){fs.mkdirSync(process.env.MS_QA_SCREENSHOTS_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.MS_QA_SCREENSHOTS_DIR,'catalog-pizza-'+width+'.png'),animations:'disabled'});}
  }
  await dialog.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await page.locator('#cartTotal').textContent(),/134[.\s]?000/);
  await card.locator('button[aria-label="Ver detalle de Armá tu pizza"]').click();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert(await dialog.locator('#pizzaMore').isDisabled(),'Shared stock must limit the remaining quantity');
  await dialog.locator('#menuClose').click();
  const coffee=page.locator('#producto-'+coffeeId);
  await coffee.locator('.store-detail-link').click();await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.getAttribute('data-pizza'),'false');assert.equal(await dialog.getAttribute('data-configurable'),'true');
  assert.equal(await dialog.locator('input[value="entera"]').getAttribute('type'),'radio');
  assert.match(await dialog.locator('#menuError').textContent(),/Tipo de leche/);
  await dialog.locator('input[value="entera"]').check();assert.match(await dialog.locator('#menuPrice').textContent(),/10[.\s]?000/);
  await dialog.locator('input[value="avena"]').check();assert.equal(await dialog.locator('input[value="entera"]').isChecked(),false);
  assert.match(await dialog.locator('#menuPrice').textContent(),/13[.\s]?000/);
  await dialog.locator('input[name="menuSize"][value="grande"]').check();assert.match(await dialog.locator('#menuPrice').textContent(),/19[.\s]?000/);
  await dialog.locator('#menuClose').click();
  const drink=page.locator('#producto-'+ids.drink);
  assert.equal(await drink.getAttribute('data-pizza-product'),null);
  await drink.getByRole('button',{name:'Ver detalle de Agua'}).click();
  await dialog.waitFor({state:'visible'});
  assert.match(await dialog.locator('#menuPrice').textContent(),/5[.\s]?000/);
  await dialog.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await page.locator('#cartTotal').textContent(),/139[.\s]?000/);
  const burger=page.locator('#producto-'+ids.burger);
  assert.match(await burger.locator('.description').textContent(),/Carne, lechuga y tomate/);
  await burger.locator('.store-detail-link').click();await dialog.waitFor({state:'visible'});
  assert.match(await dialog.locator('#menuPrice').textContent(),/25[.\s]?000/);
  assert.equal(await dialog.locator('#menuAdd').isEnabled(),true,'Extras must be optional');
  await dialog.locator('input[value="queso"]').check();
  assert.match(await dialog.locator('#menuPrice').textContent(),/30[.\s]?000/);
  assert.match(await dialog.locator('#pizzaPricing').textContent(),/Extras.*5[.\s]?000/);
  assert.equal(await dialog.locator('#menuNotes').isVisible(),true);
  await dialog.locator('#menuNotes').fill('Sin cebolla\nBien cocida');
  await dialog.locator('input[value="panceta"]').check();
  await dialog.locator('#pizzaMore').click();
  assert.match(await dialog.locator('#menuPrice').textContent(),/74[.\s]?000/);
  await dialog.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await page.locator('#cartTotal').textContent(),/213[.\s]?000/);
  assert.match(await page.locator('#cartLines').textContent(),/Sin cebolla Bien cocida/);
  // The persisted cart deliberately excludes free-text customization lines.
  await page.reload();await page.locator('#restaurantBottomCart').click();
  assert.match(await page.locator('#cartTotal').textContent(),/139[.\s]?000/);
  assert.match(await page.locator('#cartMemoryNotice').textContent(),/indicaciones especiales deben agregarse nuevamente/);
  assert.doesNotMatch(await page.locator('#cartLines').textContent(),/Sin cebolla/);
  await page.locator('#cartContinue').click();
  await burger.locator('.store-detail-link').click();await dialog.waitFor({state:'visible'});
  await dialog.locator('input[value="queso"]').check();
  await dialog.locator('input[value="panceta"]').check();
  await dialog.locator('#pizzaMore').click();
  await dialog.locator('#menuAdd').click();
  await dialog.waitFor({state:'hidden'});
  assert.match(await page.locator('#cartTotal').textContent(),/213[.\s]?000/);
  await page.reload();await page.locator('#restaurantBottomCart').click();
  assert.match(await page.locator('#cartTotal').textContent(),/213[.\s]?000/);
  assert.match(await page.locator('#cartLines').textContent(),/Queso extra, Panceta|Panceta, Queso extra/);
  assert.equal(await page.locator('#cartMemoryNotice').isVisible(),false);
  assert(assetRequests.includes(ids.first)&&assetRequests.includes(ids.second));
  assert.deepEqual(posts,[]);assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS pizza photo configurator: card click, single flavor, two clipped photos, size-based border, quantity, shared stock, responsive layout and normal product detail and optional burger extras.');
}

async function checkCartaScrollStability(browser){
 const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=src.indexOf('  function safeCartaImage('),end=src.indexOf('  function closeCartaPresentation(',start);
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.setContent('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;font:16px system-ui}input,select{max-width:100%}[hidden]{display:none!important}</style></head><body><div id="cartaPageContent"></div></body></html>');
  await page.evaluate(({source,image})=>{
    const setup=new Function('image',`
      const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/"/g,'&quot;').replace(/</g,'&lt;'),money=n=>'Gs. '+n,activeBranchId='qa',allowed=()=>false;
      let pending=[],released=false;
      const api=()=>released?Promise.resolve({image}):new Promise(resolve=>pending.push(resolve));
      `+source+`
      installCartaLayout();const root=$('#cartaPageContent'),products=Array.from({length:25},(_,i)=>({id:'p'+i,name:'Plato '+i,category:'Comidas',sale_price:25000,stock_mode:'unlimited'}));
      root.innerHTML=cartaPresentationHTML({brand:{name:'Carta QA'},products,details:products.map(p=>({id:p.id,hasImage:true,description:'Carne, tomate y queso'}))});
      loadCartaImages(root,()=>true);window.qaReleaseCarta=()=>{released=true;pending.splice(0).forEach(resolve=>resolve({image}));};
    `);setup(image);
  },{source:src.slice(start,end),image:'data:image/png;base64,'+png.toString('base64')});
  await page.evaluate(()=>window.scrollTo(0,600));
  await page.waitForFunction(()=>scrollY>100);
  const before=await page.evaluate(()=>({y:scrollY,top:document.querySelectorAll('[data-carta-product]')[6].getBoundingClientRect().top,height:document.querySelectorAll('.ms-carta-photo')[6].getBoundingClientRect().height}));
  await page.evaluate(()=>window.qaReleaseCarta());
  await page.waitForFunction(()=>[...document.querySelectorAll('[data-carta-asset]')].some(img=>!img.hidden&&img.complete));
  await page.waitForTimeout(150);
  const after=await page.evaluate(()=>({y:scrollY,top:document.querySelectorAll('[data-carta-product]')[6].getBoundingClientRect().top,height:document.querySelectorAll('.ms-carta-photo')[6].getBoundingClientRect().height}));
  assert(before.height>0&&Math.abs(before.height-after.height)<1&&Math.abs(before.y-after.y)<2&&Math.abs(before.top-after.top)<2,'Delayed authenticated photos must not move Carta while scrolling');
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS Carta: delayed authenticated photos preserve scroll position and reserved geometry.');
}

async function checkWaiterWorkspace(browser){
 const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const block=(a,b)=>{const from=src.indexOf(a),to=src.indexOf(b,from+1);assert(from>=0&&to>from);return src.slice(from,to);};
 const source=block('  // PRODUCT_SCANNER_BEGIN','  // DEVICES_WORKSPACE_BEGIN')+block('  function safeCartaImage(','  function closeCartaPresentation(')+block('  function posHasOptions(','  function orderTicketButton(')+block('  function renderNamedAccounts(','  function printNamedAccount(')+block('  function waiterWorkspaceAllowed(','  function renderDelivery(')+block('  async function submitForm(',"  document.addEventListener('change',event=>{");
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;padding:10px;font:15px system-ui;--bs-body-color:#162339;--bs-body-bg:#fff;--bs-border-color:#ccd2d9}.form-control,.form-select{max-width:100%;width:100%}.ms-pos-grid{display:grid}.btn{font:inherit;cursor:pointer;max-width:100%;white-space:normal}.ms-pos-product{display:flex;flex-direction:column;min-width:0}.ms-pos-line{display:flex;flex-wrap:wrap;gap:5px}.ms-pos-line input[name=quantity]{max-width:52px}.border{border:1px solid #ddd}[hidden]{display:none!important}dialog{max-width:95vw}input,select,textarea{max-width:100%}</style></head><body><section id="erpContent"><main id="qa"></main></section></body></html>');
  await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../workspace-theme.css'),'utf8')+'\nbody button{flex:1;white-space:normal;overflow-wrap:anywhere;word-break:break-word}'});
  await page.evaluate(({source,pid})=>{
   const state={review:false,cashier:false,calls:[],webPending:true,writes:[],quotes:[],alerts:[]};
   window.qaWaiter=state;
   const esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),$=(selector,root=document)=>root.querySelector(selector);
   const inner=new Function('state','esc','$','pid',`
     const activeBranchId='branch-qa',currentModule='delivery',actor={role:'employee'},user=()=>actor,canModule=()=>true,canDeliveryOffice=()=>true,gastroBusiness=()=>true,erpScope=()=> 'qa-owner',gastroVisible=()=>true;
     const allowed=k=>k==='delivery.view'||k==='delivery.waiter'&&!state.cashier||k==='delivery.manage'&&state.review,money=n=>'Gs. '+n,newIdempotencyKey=()=> 'qa-id',fulfillmentLabel=()=> 'Retiro';
     const menuSpec={sizes:[],groups:[{id:'extras',label:'Extras',kind:'options',min:0,max:1,pricing:'sum',options:[{id:'queso',label:'Queso extra',extra:5000,bySize:{},available:true}]}],allowNotes:true};
     const pizzaSpec={sizes:[{id:'personal',label:'Personal',price:20000,maxFlavors:1,available:true},{id:'mediana',label:'Mediana',price:30000,maxFlavors:2,available:true}],groups:[{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzza',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'pepperoni',label:'Pepperoni',extra:0,bySize:{mediana:5000},available:true}]},{id:'borde',label:'Borde',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'sin',label:'Sin borde',extra:0,bySize:{},available:true},{id:'con',label:'Con borde',extra:5000,bySize:{},available:true}]}],allowNotes:true};
     const products=[{id:pid,sku:'00123',name:'Hamburguesa QA',category:'Comidas',sale_price:25000,stock_mode:'tracked',stock:3},{id:'drink',requires_kitchen:false,sku:'00456',name:'Bebida QA',category:'Bebidas',sale_price:8000,stock_mode:'unlimited'},{id:'sold',name:'Agotado QA',category:'Acompañamientos',sale_price:10000,stock_mode:'tracked',stock:0},{id:'dessert',name:'Postre QA',category:'Especialidades de la casa',sale_price:10000,stock_mode:'unlimited'},{id:'pizza',name:'Pizza QA',category:'Pizzas familiares',sale_price:20000,stock_mode:'unlimited'}],details=[{id:pid,description:'Carne y tomate',hasImage:false,menuSpec},{id:'drink',menuSpec:null},{id:'sold',menuSpec:null},{id:'pizza',description:'Elegí uno o dos sabores',hasImage:false,menuSpec:pizzaSpec}];
     const own={branchId:activeBranchId,scope:'own',orders:[{id:'my-order',order_number:'PED-MIO',room_table:'2',status:'ready',items:[{quantity:1,description:'Hamburguesa QA'}]}],tables:[{table_no:2,count:1}],activity:{ready:1,pending:0,preparing:0}};
     const web={id:'web-qa',catalog_order:true,status:'pending',order_number:'WEB-QA',recipient_name:'Cliente web',total:25000,items:[{quantity:1,description:'Hamburguesa QA'}]};
     const office=()=>({orders:[state.webPending?web:{...web,status:'confirmed'}],kitchen:{enabled:true}});
     const api=async (module,method,body,q='')=>{state.calls.push({module,method,body,q});if(method==='POST'){state.writes.push(body);return {order:{order_number:'PED-QA',status:'confirmed'}};}if(method==='PATCH'){if(!state.review)throw Error('Forbidden');state.webPending=false;return {ok:true};}return q==='employeeHome=1'?own:office();};
     let data,cache;
     const clientV1=()=>false,loadModule=async()=>{};window.alert=message=>state.alerts.push(message);window.PanaderiaAuth={api:async q=>{state.quotes.push(q);return {quote:{state:'quoted',fee:5000}};}};
     `+source+`
     document.addEventListener('submit',submitForm);return (cashier=false)=>{state.cashier=cashier;stopWaiterWorkspace();data={room:{waiter:!state.review,tables_count:6},products,scannerEnabled:true,posMenuDetails:details,posMenuReady:true,deliveryEnabled:cashier,...office()};cache={delivery:data};document.querySelector('#qa').innerHTML=cashier?renderQuickOrder(data):waiterTabs(data);if(cashier){installQuickOrderStyles();document.querySelector('[data-pos-panel]').open=true;}else startWaiterWorkspace(document.querySelector('[data-waiter-workspace]'),data);};
   `);
   window.qaRenderWaiter=inner(state,esc,$,pid);window.qaRenderWaiter();
  },{source,pid});
  const root=page.locator('[data-waiter-workspace]');
  for(const width of [320,360,390,768,1440]){
   await page.setViewportSize({width,height:844});
   const layout=await root.locator('.ms-pos-chips').evaluate(strip=>({fit:strip.scrollWidth>strip.clientWidth,nowrap:[...strip.querySelectorAll('button')].every(b=>getComputedStyle(b).whiteSpace==='nowrap'&&b.scrollWidth<=b.clientWidth+2),visible:[...strip.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height<=48),width:document.documentElement.scrollWidth}));
   assert(layout.nowrap&&layout.visible,'Category chips must retain whole words at '+width);
   assert(layout.width<=width+2,'Category strip causes page overflow '+width);
   if(width<=390)assert(layout.fit,'Many categories should scroll horizontally '+width);
  }
  await page.setViewportSize({width:390,height:844});
  await page.waitForFunction(()=>document.querySelector('[data-waiter-mine]').textContent.includes('PED-MIO'));
  assert.equal(await root.locator('[data-waiter-tab="web"]').count(),0);
  assert.equal(await page.evaluate(()=>window.qaWaiter.calls.some(c=>c.q==='officePulse=1')),false);
  await root.locator('[data-waiter-tab="tables"]').click();
  await root.locator('[data-waiter-table="2"]').click();
  assert.equal(await root.locator('[name=roomTable]').inputValue(),'2');
  assert.equal(await root.locator('[data-pos-review-open]').isEnabled(),false);assert.equal(await root.locator('[data-pos-product="sold"]').isEnabled(),false);
  await root.locator('#msOrderScanCode').fill('00123');await root.locator('#msOrderScanCode').press('Enter');
  const dialog=page.locator('#msPosOptionsDialog');await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.locator('[data-pos-option-add]').isEnabled(),true,'Waiter may configure optional extras without cashier permission');
  await dialog.locator('[data-pos-option="queso"]').check();
  assert.match(await dialog.locator('[data-pos-option-price]').textContent(),/30000/);
  await dialog.locator('[data-pos-option-adjust="1"]').click();assert.match(await dialog.locator('[data-pos-option-price]').textContent(),/60000/);
  await dialog.locator('[data-pos-option-adjust="-1"]').click();
  await dialog.locator('[data-pos-option-add]').click();await dialog.waitFor({state:'hidden'});
  assert.match(await root.locator('[data-waiter-cart-total]').textContent(),/30000/);
  await root.locator('[data-pos-category-chip="Bebidas"]').click();assert.equal(await root.locator('[data-pos-product="'+pid+'"]').isVisible(),false);
  await root.locator('#msOrderScanCode').fill('00456');await root.locator('[data-ms-order-scan]').click();
  const sheet=root.locator('[data-ms-order-sheet]');
  assert.equal(await sheet.isVisible(),true);
  assert.deepEqual(await sheet.locator('th').allTextContents(),['Cant.','Descripción','Precio','Total']);
  assert.equal(await sheet.locator('tbody tr').count(),2);
  await root.locator('#msOrderScanCode').fill('00456');await root.locator('[data-ms-order-scan]').click();
  assert.deepEqual(await sheet.locator('tbody tr').last().locator('td').allTextContents(),['2','Bebida QA','Gs. 8000','Gs. 16000']);
  assert.equal(await sheet.locator('[data-ms-order-sheet-total]').textContent(),'Gs. 46000');
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Order scanner sheet overflow '+width);}
  await page.setViewportSize({width:390,height:844});
  await root.locator('[data-pos-review-open]').click();
  await root.locator('.erp-delivery-item[data-product-id="drink"] [data-pos-adjust="-1"]').click();
  assert.equal(await sheet.locator('[data-ms-order-sheet-total]').textContent(),'Gs. 38000');
  assert.equal(await root.locator('[data-pos-menu]').isVisible(),false);assert.equal(await root.locator('[data-pos-review]').isVisible(),true);
  assert.match(await root.locator('[data-pos-total]').textContent(),/38000/);
  assert.equal(await root.locator('[data-pos-submit]').isEnabled(),true);
  assert.equal(await root.locator('[name=recipientName]').evaluate(el=>el.required),false);
  await root.locator('[data-waiter-tab="mine"]').click();assert.match(await root.locator('[data-waiter-mine]').textContent(),/PED-MIO.*Listo/s);
  await root.locator('[data-waiter-tab="new"]').click();assert.match(await root.locator('[data-pos-total]').textContent(),/38000/);
  await root.locator('[data-pos-back]').last().click();assert.equal(await root.locator('[data-pos-category-chip="Bebidas"]').getAttribute('aria-pressed'),'true');
  assert.equal(await root.locator('[data-pos-product="drink"]').isVisible(),true);await root.locator('[data-pos-review-open]').click();assert.match(await root.locator('[data-pos-total]').textContent(),/38000/);
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Waiter order workspace overflows '+width);
   for(const theme of ['light','dark']){
    await page.evaluate(t=>document.documentElement.dataset.mattsystemTheme=t,theme);
    const controls=await root.locator('.ms-pos-quantity').evaluateAll(groups=>groups.filter(g=>g.getBoundingClientRect().width>0).map(g=>{
     const [minus,input,plus,remove]=Array.from(g.children).map(el=>el.getBoundingClientRect());
     return {y:[minus,input,plus,remove].map(r=>r.top+r.height/2),height:[minus,input,plus].map(r=>r.height),ordered:minus.right<=input.left+1&&input.right<=plus.left+1&&plus.right<remove.left};
    }));
    assert(controls.length===2,'Two visible order rows');
    assert(controls.every(q=>Math.max(...q.y)-Math.min(...q.y)<=2&&q.ordered&&q.height.every(h=>h>=44)),'Order quantity geometry '+width+' '+theme+' '+JSON.stringify(controls));
   }
  }
  await root.locator('[data-pos-submit]').click();await page.waitForFunction(()=>window.qaWaiter.writes.length===1);
  const waiterWrite=await page.evaluate(()=>window.qaWaiter.writes[0]);assert.equal(waiterWrite.roomTable,2);assert.equal(waiterWrite.fulfillment,'local');assert.equal(waiterWrite.paymentMethod,'');assert.equal(waiterWrite.items.length,2);assert.equal(waiterWrite.items[0].unitPrice,30000);assert.deepEqual(waiterWrite.items[0].selection.choices,{extras:['queso']});
  await page.evaluate(()=>{window.qaWaiter.review=true;window.qaRenderWaiter();});
  await page.waitForFunction(()=>document.querySelector('[data-waiter-web-count]').textContent==='1');
  await root.locator('[data-waiter-tab="web"]').click();
  await root.locator('[data-waiter-review="web-qa"][data-waiter-status="confirmed"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-waiter-web-count]').textContent==='0');
  assert.equal(await page.evaluate(()=>window.qaWaiter.calls.filter(c=>c.method==='PATCH').length),1);
  assert.match(await root.locator('[data-waiter-web-active]').textContent(),/WEB-QA.*Por preparar/s);
  await page.evaluate(()=>window.qaRenderWaiter(true));
  const cashier=page.locator('[data-pos-form]');
  await cashier.locator('[data-pos-product="pizza"]').click();await dialog.waitFor({state:'visible'});
  assert.equal(await dialog.locator('[data-pos-option-add]').isDisabled(),true);
  await dialog.locator('[data-pos-size]').selectOption('mediana');
  await dialog.locator('[data-pos-option="muzza"]').check();await dialog.locator('[data-pos-option="pepperoni"]').check();
  assert.match(await dialog.locator('[data-pos-group="sabores"] [data-pos-group-hint]').textContent(),/2\/2/);
  assert.equal(await dialog.locator('[data-pos-option="con"]').getAttribute('type'),'radio');
  await dialog.locator('[data-pos-option="sin"]').check();await dialog.locator('[data-pos-option="con"]').check();
  assert.equal(await dialog.locator('[data-pos-option="sin"]').isChecked(),false);
  assert.equal(await dialog.locator('[data-pos-option-price]').textContent(),'Gs. 40000');
  await dialog.locator('[data-pos-option-adjust="1"]').click();assert.equal(await dialog.locator('[data-pos-option-price]').textContent(),'Gs. 80000');
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:844});
   const geometry=await dialog.evaluate(el=>{const bounds=el.getBoundingClientRect(),footer=el.querySelector('footer').getBoundingClientRect(),preview=el.querySelector('.ms-pos-options-preview').getBoundingClientRect(),fields=el.querySelector('.ms-pos-options-fields').getBoundingClientRect();return {visible:footer.bottom<=innerHeight+1&&footer.bottom<=bounds.bottom+1,overflow:el.scrollWidth>el.clientWidth+2,full:bounds.width>=innerWidth-1&&bounds.height>=innerHeight-1,split:fields.left>preview.right+5};});
   assert(geometry.visible&&!geometry.overflow,'Internal configurator layout '+width+' '+JSON.stringify(geometry));
   for(const theme of ['light','dark']){
    await page.evaluate(t=>document.documentElement.dataset.mattsystemTheme=t,theme);
    const controls=await dialog.locator('.ms-pos-options-qty>.d-flex').evaluate(g=>{
     const [minus,value,plus]=Array.from(g.children).map(el=>el.getBoundingClientRect());
     return {y:[minus,value,plus].map(r=>r.top+r.height/2),heights:[minus,value,plus].map(r=>r.height),ordered:minus.right<=value.left+1&&value.right<=plus.left+1};
    });
    assert(Math.max(...controls.y)-Math.min(...controls.y)<=2&&controls.ordered&&controls.heights.every(h=>h>=44),'Options quantity geometry '+width+' '+theme+' '+JSON.stringify(controls));
   }
   if(width<=390)assert(geometry.full,'Internal mobile pizza fills the screen');
   if(width===1440)assert(geometry.split,'Internal desktop modal splits photo and options');
  }
  await dialog.locator('[data-pos-option-cancel]').click();await dialog.waitFor({state:'hidden'});
  assert.equal(await cashier.locator('.erp-delivery-item').count(),0,'Cancel must not add a line');
  await page.setViewportSize({width:390,height:844});
  await cashier.locator('[data-pos-product="drink"]').click();await cashier.locator('[data-pos-review-open]').click();
  assert.equal(await cashier.locator('[data-pos-submit-label]').textContent(),'Registrar pedido');
  assert.match(await cashier.locator('[data-pos-route]').textContent(),/Sin envío a cocina/);
  assert.equal(await cashier.locator('[name=recipientName]').evaluate(el=>el.required),false);
  await page.evaluate(()=>window.qaRenderWaiter(true));

  await cashier.locator('[data-pos-mode="delivery"]').click();
  await cashier.locator('[data-pos-product="drink"]').click();
  await cashier.locator('[data-pos-review-open]').click();
  await cashier.locator('[name=recipientName]').fill('Cliente QA');await cashier.locator('[name=address]').fill('Dirección QA');
  await cashier.locator('[data-pos-delivery-fields] details summary').click();
  await cashier.locator('[name=deliveryLatitude]').fill('-25.5');await cashier.locator('[name=deliveryLongitude]').fill('-54.6');
  await page.waitForFunction(()=>window.qaWaiter.quotes.some(q=>q.includes('latitude=-25.5')&&q.includes('longitude=-54.6'))&&document.querySelector('[data-pos-form]').dataset.deliveryQuoteState==='quoted');
  assert.match(await cashier.locator('[data-pos-total]').textContent(),/13000/);
  await cashier.locator('[data-pos-submit]').click();await page.waitForFunction(()=>window.qaWaiter.writes.length===2);
  const cashierWrite=await page.evaluate(()=>window.qaWaiter.writes[1]);assert.equal(cashierWrite.fulfillment,'delivery');assert.equal(cashierWrite.recipientName,'Cliente QA');assert.equal(cashierWrite.deliveryFee,0,'Automatic delivery must be recalculated by the server, not submitted as a manual price');assert.deepEqual(cashierWrite.deliveryLocation,{latitude:-25.5,longitude:-54.6});assert.equal(cashierWrite.items[0].unitPrice,8000);
  assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS waiter: direct order entry, own-order isolation, table selection, extras without cashier rights, responsive layout, actual saved POS payloads, automatic delivery tariff, and authorized web review.');
}

async function checkDeliveryScannerSheet(browser){
 const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const block=(a,b)=>{const from=src.indexOf(a),to=src.indexOf(b,from+1);assert(from>=0&&to>from);return src.slice(from,to);};
 const source=block('  // PRODUCT_SCANNER_BEGIN','  // DEVICES_WORKSPACE_BEGIN')+block('  function deliveryItemRow(){','  function recipeIngredientRow(){')+
  "document.addEventListener('change',event=>{\n"+block("    const select=event.target.closest('.erp-line-item select", "  document.addEventListener('change',async event=>{")+
  "document.addEventListener('click',event=>{\n"+block("    const removeRow=event.target.closest('[data-erp-remove-row]');","    const tab=event.target.closest('[data-erp-tab]');")+"});";
 const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  await page.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;padding:10px;font:15px system-ui;--bs-body-color:#162339;--bs-body-bg:#fff;--bs-border-color:#ccd2d9}.form-control,.form-select{width:100%;max-width:100%}button{max-width:100%;white-space:normal}</style></head><body><form data-erp-form="delivery"><div id="scan"></div><div id="erpDeliveryItems"></div></form></body></html>');
  await page.addStyleTag({content:fs.readFileSync(path.join(__dirname,'../workspace-theme.css'),'utf8')});
  await page.evaluate(source=>{
   const esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
   new Function('esc',`
     const activeBranchId='qa',currentModule='delivery',canModule=()=>true,allowed=k=>k==='delivery.manage'||k==='delivery.price_override',user=()=>({role:'admin'}),money=n=>'Gs. '+n,erpScope=()=> 'qa';
     const cache={delivery:{scannerEnabled:true,products:[{id:'a',sku:'00123',name:'Artículo A',sale_price:6000,stock_mode:'tracked',stock:2},{id:'b',sku:'00555',name:'Artículo B',sale_price:8000,stock_mode:'unlimited'}]}};
     const operationalProducts=()=>cache.delivery.products;
     `+source+`
     document.querySelector('#scan').innerHTML=orderScannerPanel(cache.delivery);
     document.querySelector('#erpDeliveryItems').innerHTML=deliveryItemRow();
     document.querySelector('form').addEventListener('submit',e=>{e.preventDefault();window.qaSubmitted=true;});
   `)(esc);
  },source);
  const scan=async code=>{await page.locator('#msOrderScanCode').fill(code);await page.locator('#msOrderScanCode').press('Enter');};
  const sheet=page.locator('[data-ms-order-sheet]'),total=sheet.locator('[data-ms-order-sheet-total]');
  assert.equal(await sheet.isVisible(),false);
  await scan('00123');await scan('00123');
  assert.deepEqual(await sheet.locator('tbody tr').first().locator('td').allTextContents(),['2','Artículo A','Gs. 6000','Gs. 12000']);
  await scan('00123');assert.match(await page.locator('[data-ms-order-scan-status]').textContent(),/stock/i);
  assert.equal(await total.textContent(),'Gs. 12000');
  await scan('00555');assert.equal(await total.textContent(),'Gs. 20000');
  assert.equal(await sheet.locator('tbody tr').count(),2);
  await scan('desconocido');assert.equal(await sheet.locator('tbody tr').count(),2);
  const second=page.locator('.erp-delivery-item').last();
  await second.locator('[name=quantity]').fill('');assert.equal(await total.textContent(),'Revisá los artículos');
  await scan('00555');assert.match(await page.locator('[data-ms-order-scan-status]').textContent(),/cantidad/i);
  assert.equal(await second.locator('[name=quantity]').inputValue(),'');assert.equal(await total.textContent(),'Revisá los artículos');
  await second.locator('[name=quantity]').fill('1.234');assert.equal(await total.textContent(),'Revisá los artículos');
  await scan('00555');assert.match(await page.locator('[data-ms-order-scan-status]').textContent(),/cantidad/i);
  assert.equal(await second.locator('[name=quantity]').inputValue(),'1.234');
  await second.locator('[name=quantity]').fill('1.25');await scan('00555');assert.equal(await second.locator('[name=quantity]').inputValue(),'2.25');
  await second.locator('[name=quantity]').fill('3');assert.equal(await total.textContent(),'Gs. 36000');
  await second.locator('[name=unitPrice]').fill('9000');assert.equal(await total.textContent(),'Gs. 39000');
  await second.locator('[data-erp-remove-row]').click();assert.equal(await total.textContent(),'Gs. 12000');
  assert.equal(await sheet.locator('tbody tr').count(),1);
  const remaining=page.locator('.erp-delivery-item').first();
  await remaining.locator('[name=productId]').selectOption('b');
  assert.deepEqual(await sheet.locator('tbody tr').first().locator('td').allTextContents(),['2','Artículo B','Gs. 8000','Gs. 16000']);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:844});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Delivery scanner sheet overflow '+width);}
  await page.locator('form').evaluate(form=>form.reset());await sheet.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.qaSubmitted===true),false);assert.deepEqual(errors,[]);
 }finally{await page.close();}
 console.log('PASS non-POS order scanner sheet: leading zero, stock limit, merging, manual quantity and price, removal, invalid input, no write, responsive layout.');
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
   const setup=new Function('content','$','esc','state','pid',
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
  await form.locator('[name=quickMode3]').selectOption('1');
  await form.locator('[data-quick-add-flavor="Mozzarella"]').click();
  await form.locator('[data-quick-add-flavor="Pepperoni"]').click();
  await form.locator('[data-quick-add-flavor="Mozzarella"]').click();
  assert.equal(await form.locator('[name=quickFlavors]').inputValue(),'Mozzarella\nPepperoni');
  assert.equal(await form.locator('[data-quick-extras]').isVisible(),true);
  await form.locator('[data-extra-add]').click();
  await form.locator('[data-extra-name]').first().fill('Queso extra');
  await form.locator('[data-extra-price]').first().fill('5000');
  await form.locator('[data-extra-add]').click();
  await form.locator('[data-extra-name]').last().fill('Aceitunas');
  await form.locator('[data-extra-price]').last().fill('3000');
  await form.locator('[data-extra-available]').last().uncheck();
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
  assert.deepEqual(spec.sizes.map(s=>s.maxFlavors),[1,2,2,1]);
  const pizzaExtras=spec.groups.find(g=>g.id==='ms-product-extras-v1');
  assert.deepEqual(pizzaExtras.options.map(o=>[o.label,o.extra,o.available]),[['Queso extra',5000,true],['Aceitunas',3000,false]]);
  assert.equal(pizzaExtras.min,0);
  assert.equal(menu.quoteMenuSelection(spec,{sizeId:spec.sizes[2].id,choices:{[spec.groups[0].id]:['with-border'],[spec.groups[1].id]:spec.groups[1].options.map(o=>o.id),[pizzaExtras.id]:[pizzaExtras.options[0].id]},notes:''},25000).unitPrice,67000);
  assert.throws(()=>menu.quoteMenuSelection(spec,{sizeId:spec.sizes[2].id,choices:{[spec.groups[0].id]:['with-border'],[spec.groups[1].id]:spec.groups[1].options.map(o=>o.id),[pizzaExtras.id]:[pizzaExtras.options[1].id]},notes:''},25000));
  assert.equal(menu.quoteMenuSelection(spec,{sizeId:spec.sizes[2].id,choices:{[spec.groups[0].id]:['with-border'],[spec.groups[1].id]:spec.groups[1].options.map(o=>o.id)},notes:''},25000).unitPrice,62000);
  assert.deepEqual(spec.sizes.map(s=>spec.groups[0].options[0].bySize[s.id]),[0,0,7000,0]);
  for(const border of ['with-border','without-border'])assert.equal(menu.quoteMenuSelection(spec,{sizeId:spec.sizes[0].id,choices:{[spec.groups[0].id]:[border],[spec.groups[1].id]:[spec.groups[1].options[0].id]},notes:''},25000).unitPrice,25000,'Zero surcharge must remain a valid free-border option');
  assert.equal(await page.evaluate(()=>window.qaQuickState.reloads),1);
  // Reopen the actual existing product, retain its identity and preserve other fields.
  await page.evaluate(pid=>{const legacy=structuredClone(window.qaQuickState.existingSpec);legacy.groups[0].id='ms-pizza-border-free-v1';legacy.groups[0].options[0].extra=0;legacy.groups[0].options[0].bySize={};window.qaQuickState.existingSpec=legacy;window.qaQuickState.products=[{id:pid,name:'Pizza QA',category:'Pizzas',price:25000,available:true}];window.qaQuickRender();},pid);
  await page.locator('[data-quick-existing-pizza]').click();
  await form.locator('[name=quickExisting]').selectOption(pid);
  await page.waitForFunction(()=>document.querySelector('[data-quick-existing-note]').textContent.includes('Configuración guardada cargada'));
  assert.equal(await form.locator('[name=quickName]').inputValue(),'Pizza QA');
  assert.equal(await form.locator('[name=quickName]').evaluate(el=>el.readOnly),true);
  assert.equal(await form.locator('[name=quickBorder2]').inputValue(),'0','Legacy free-border template must load into the owner surcharge editor');
  assert.equal(await form.locator('[name=quickBorder0]').inputValue(),'0');
  assert.equal(await form.locator('[name=quickMode3]').inputValue(),'1');
  assert.equal(await form.locator('[data-extra-name]').first().inputValue(),'Queso extra');
  assert.equal(await form.locator('[data-extra-price]').first().inputValue(),'5000');
  assert.equal(await form.locator('[data-extra-available]').last().isChecked(),false);
  await form.locator('[data-extra-price]').first().fill('6000');
  await form.locator('[data-extra-remove]').last().click();
  await form.locator('[name=quickMode3]').selectOption('2');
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
  assert.deepEqual(editedSpec.sizes.map(s=>s.maxFlavors),[1,2,2,2]);
  assert.deepEqual(editedSpec.groups[1].options.map(o=>o.id),spec.groups[1].options.map(o=>o.id));
  const editedExtras=editedSpec.groups.find(g=>g.id==='ms-product-extras-v1');
  assert.deepEqual(editedExtras.options.map(o=>[o.id,o.label,o.extra]),[[pizzaExtras.options[0].id,'Queso extra',6000]]);
  assert.equal(menu.quoteMenuSelection(editedSpec,{sizeId:editedSpec.sizes[2].id,choices:{[editedSpec.groups[0].id]:['with-border'],[editedSpec.groups[1].id]:editedSpec.groups[1].options.map(o=>o.id),[editedExtras.id]:[editedExtras.options[0].id]},notes:''},25000).unitPrice,64500);
  assert.deepEqual(editedSpec.sizes.map(s=>editedSpec.groups[0].options[0].bySize[s.id]),[2500,2500,3500,2500]);
  assert.equal(menu.quoteMenuSelection(editedSpec,{sizeId:editedSpec.sizes[2].id,choices:{[editedSpec.groups[0].id]:['with-border'],[editedSpec.groups[1].id]:editedSpec.groups[1].options.map(o=>o.id)},notes:''},25000).unitPrice,58500);
  await page.evaluate(()=>{window.qaQuickState.calls=[];window.qaQuickRender();});
  await form.locator('[name=quickType]').selectOption('hamburger');
  await form.locator('[name=quickName]').fill('Hamburguesa QA');
  await form.locator('[name=quickPrice]').fill('25000');
  await form.locator('[data-extra-add]').click();
  await form.locator('[data-extra-name]').fill('Queso');
  await form.locator('[data-extra-price]').fill('5000');
  await publish.click();
  await page.waitForFunction(()=>document.querySelector('[data-quick-note]').textContent.includes('Producto publicado'));
  const extrasPub=await page.evaluate(()=>window.qaQuickState.calls.find(x=>x.url.endsWith('catalog-quick-publish')).body);
  const extrasSpec=menu.normalizeSpec(extrasPub.spec);
  assert.equal(extrasSpec.groups[0].min,0);
  assert.equal(extrasSpec.allowNotes,true);
  assert.equal(menu.quoteMenuSelection(extrasSpec,{sizeId:null,choices:{[extrasSpec.groups[0].id]:[extrasSpec.groups[0].options[0].id]},notes:''},25000).unitPrice,30000);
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
      'let catalogWorkspaceStep="overview";function catalogPageTitle(){return "Mi catálogo online";}function canConfigureCatalog(){return false;}function renderMenuDraft(c){return menuDraftAccess()&&c.available?"<article data-menu-draft>Menú gastronómico</article>":"";}\n'+source+'\nreturn {guide:catalogWorkspaceGuide,appearance(){const form=content.querySelector("[data-erp-form=catalog-settings]");refreshCatalogDesignPreview(form);return catalogAppearanceValues(form);},render(c,draft){catalogWorkspaceStep="overview";content.innerHTML=renderCatalogSettings({catalogSettings:c,catalogDraft:draft});organizeCatalogWorkspace(content);}};');
    const api=setup(content,esc,user,catalogOwner,canModule,n=>'Gs. '+n,()=>'/catalogo/qa',()=>true);
    window.qaWorkspace={guide:api.guide,appearance:api.appearance,render(industry,orders,role='admin',settings={},draft){window.PanaderiaAuth.user={role,businessConfig:{industry}};window.qaOrders=orders;api.render({available:true,enabled:false,accepting:false,ordersAvailable:orders,productIds:[],products:[{id:'a',name:'Producto QA',price:1000,available:true},{id:'b',name:'Otro QA',price:2000,available:false}],profile:{},...settings},draft);}};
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
  // A private draft must not turn a paused or schedule-closed live catalog into a green status.
  for(const [settings,draft,expected,tone] of [
    [{accepting:false},{settings:{accepting:true}},'Pausado','bg-secondary'],
    [{accepting:true,enabled:true,scheduleOpen:false},{settings:{accepting:true}},'Cerrado por horario','bg-secondary'],
    [{accepting:true,enabled:true,scheduleOpen:true},{settings:{accepting:false}},'Publicado','bg-success']
  ]){
    await page.evaluate(({settings,draft})=>window.qaWorkspace.render('empresas_servicios',true,'admin',settings,draft),{settings,draft});
    const status=page.locator('[data-catalog-live-state]');assert.equal(await status.textContent(),expected);assert(await status.evaluate((e,tone)=>e.classList.contains(tone),tone));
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
  await checkRestaurantScreens(browser);
  await checkPrivateShell(browser);
  await checkCatalogWorkspace(browser);
  await checkQuickCatalogProduct(browser);
  await checkWaiterWorkspace(browser);
  await checkDeliveryScannerSheet(browser);
  await checkCartaScrollStability(browser);
  await checkPizzaPhotoConfigurator(browser);
  await checkOrderPaymentBrowser(browser);
  await checkCompactCashierBrowser(browser);
  await checkPublicTrackingBrowser(browser);
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  let business={id:bid,slug,name:'Tienda QA',address:'Ciudad del Este',phone:'',hasLogo:true,hasCover:true,coverDescription:'Portada QA',promotion:'Especial de temporada',color:'#176b65',whatsapp:'595981123456',pickup:true,delivery:true,deliveryFee:5000,headline:'Bienvenidos a nuestra tienda',description:'Tu catálogo profesional',city:'Ciudad del Este, Paraguay',hours:'Lun a sáb, 08:00 a 19:00',deliveryInfo:'Consultar zonas de entrega',instagram:'tienda.qa',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención al cliente',number:'595982123456'},{label:'Sucursal Centro',number:'595983123456'}]},failOnce=true,accepting=true;
  const products=[{id:pid,name:'Torta QA',price:12000,category:'Pastelería',available:true,hasImage:true,featured:true,promotion:'Más vendido'},{id:'33333333-3333-4333-8333-333333333333',name:'Producto agotado',price:8000,category:'Otros',available:false}];
  let mapTileFails=true,tileRequests=0;
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.hostname==='tile.openstreetmap.org'){tileRequests++;return mapTileFails?route.abort('failed'):route.fulfill({status:200,contentType:'image/png',body:png});}
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.css'))return route.fulfill({status:200,contentType:'text/css',headers:{'access-control-allow-origin':'*'},body:'.leaflet-container{position:relative}.leaflet-control-attribution{font-size:10px}'});
   if(url.hostname==='cdn.jsdelivr.net'&&url.pathname.endsWith('/leaflet.js'))return route.fulfill({status:200,contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:`(()=>{const L={map(el){const m={el,handlers:{},setView(point,zoom){this.center=point;this.zoom=zoom;return this;},on(name,fn){this.handlers[name]=fn;return this;},invalidateSize(){this.invalidated=true;return this;},fire(name,event){this.handlers[name]?.(event);return this;}};window.__qaLeafletMap=m;return m;},tileLayer(url){return {handlers:{},on(name,fn){this.handlers[name]=fn;return this;},addTo(map){this.map=map;return this.redraw();},redraw(){this.map.el.replaceChildren();const tile=document.createElement('img');tile.width=256;tile.height=256;tile.onload=()=>{this.handlers.tileload?.();this.handlers.load?.()};tile.onerror=()=>this.handlers.load?.();this.map.el.append(tile);tile.src=url.replace('{z}','15').replace('{x}','11413').replace('{y}','18788');return this;}};},marker(point){const m={point,handlers:{},addTo(){return this;},on(name,fn){this.handlers[name]=fn;return this;},setLatLng(p){this.point=p;return this;},getLatLng(){return {lat:this.point[0],lng:this.point[1]};},fire(name){this.handlers[name]?.();return this;},remove(){}};window.__qaLeafletMarker=m;return m;}};window.L=L;})();`});
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo/'+slug){const testHtml=html.replace(/ integrity="sha256-[^"]+"/g,'');const body=identity.renderPage(testHtml,{business},origin);return route.fulfill({contentType:'text/html; charset=utf-8',headers:{'content-security-policy':identity.pageCsp(body),'referrer-policy':'strict-origin'},body});}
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
  const formats=[["general","Nuestros productos","Buscar productos"],["restaurant","Nuestros platos","Buscar un plato"],["cafe","Bebidas y especialidades","Buscar bebidas o alimentos"],["bakery","Panadería y confitería","Buscar panes, tortas o productos"],["market","Productos del supermercado","Buscar artículos"],["fashion","Nuestras colecciones","Buscar prendas y calzados"],["hardware","Materiales y herramientas","Buscar materiales o herramientas"],["technology","Equipos y accesorios","Buscar equipos o accesorios"],["butcher","Cortes y productos","Buscar cortes o productos"],["fresh","Frutas y verduras","Buscar frutas o verduras"],["pharmacy","Productos publicados","Buscar productos"],["distribution","Mercadería y suministros","Buscar mercadería"],["workshop","Servicios y repuestos","Buscar servicios o repuestos"],["salon","Servicios de belleza","Buscar servicios"],["aesthetics","Tratamientos y servicios","Buscar tratamientos o servicios"],["repair","Reparaciones y repuestos","Buscar reparaciones"],["services","Nuestros servicios","Buscar servicios"],["custom","Productos y servicios","Buscar productos o servicios"],["minimarket","Compra rápida","Buscar un artículo"],["grocery","Artículos de despensa","Buscar artículos"],["retail","Nuestros artículos","Buscar artículos"]];
  const originalBusiness=business;
  for(const [template,heading,search] of formats){
    business={...originalBusiness,template,headline:'',description:''};
    if(!await page.locator('#refreshCatalog').isVisible())await page.locator('#restaurantSearchToggle').click();
    await page.locator('#refreshCatalog').click();
    await page.waitForFunction(({template})=>document.body.dataset.catalogTemplate===template&&!document.querySelector('#refreshCatalog').disabled,{template});
    assert.equal(await page.locator('#productos h2').textContent(),heading);
    assert.equal(await page.locator('#search').getAttribute('placeholder'),search);
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:900});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Template overflow '+template+' at '+width);
    }
    assert.equal(await page.locator('#catalogGrid .item').count(),2);
    if(template!=='restaurant'){
      await page.locator('#restaurantBottomCarta').click();
      assert.equal(await page.locator('.shop-hero').isVisible(),false,template);
      assert(await page.locator('#catalogGrid').isVisible(),template);
      await page.locator('#producto-'+pid+' .store-detail-link').click();
      assert.equal(await page.locator('#menuDishName').textContent(),'Torta QA');
      await page.locator('#menuClose').click();
      await page.locator('#restaurantBottomInfo').click();
      assert(await page.locator('#comercio').isVisible(),template);
      assert.equal(await page.locator('#catalogGrid').isVisible(),false,template);
      await page.locator('#restaurantBottomHome').click();
      assert(await page.locator('.shop-hero').isVisible(),template);
      assert.equal(await page.locator('#comercio').isVisible(),false,template);
    }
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
  await page.getByRole('button',{name:'Ver detalle de Torta QA'}).click();
  await page.locator('#menuAdd').click();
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
  assert.equal(await page.locator('#cartPanel').isVisible(),false,'Removing last item hides the checkout');
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),true);
  console.log('PASS floating cart appears only with items; count, cart navigation and independent WhatsApp shortcut at four screen widths');
  assert.equal(await page.locator('.cart-line').count(),0);
  assert.match(await page.locator('#cartTotal').textContent(),/Gs\.\s*0/);
  assert.equal(await page.locator('#prepareOrder').isDisabled(),true);
  await page.getByRole('button',{name:'Ver detalle de Torta QA'}).click();
  await page.locator('#menuAdd').click();
  await page.locator('#restaurantBottomCart').click();
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  await page.locator('#recipient').fill('Cliente QA');
  await page.locator('#phone').fill('0981123456');
  await page.locator('#method').selectOption('delivery');
  await page.locator('#address').fill('Calle QA 123');
  await page.getByRole('button',{name:'Reintentar mapa'}).waitFor();
  assert.equal(await page.locator('#deliveryMap').isVisible(),false);
  assert.match(await page.locator('#deliveryMapStatus').textContent(),/No se pudo cargar el mapa/);
  await page.locator('#deliveryManualPoint').fill('-25.51, -54.61');
  await page.getByRole('button',{name:'Confirmar ubicación'}).click();
  assert.equal(await page.locator('#deliveryPin').inputValue(),'-25.51,-54.61');
  mapTileFails=false;
  await page.getByRole('button',{name:'Reintentar mapa'}).click();
  await page.locator('#deliveryMap').waitFor({state:'visible'});
  await page.waitForFunction(()=>!!window.__qaLeafletMap&&document.querySelector('#deliveryMap img')?.naturalWidth>0);
  assert.ok(tileRequests>0,'Production catalog CSP must allow tile images');
  assert.equal(await page.locator('#deliveryMapStatus').isVisible(),false);
  assert.ok(await page.evaluate(()=>window.__qaLeafletMap.invalidated),'Map size must be refreshed when cart is visible');
  // Force a provider failure on a fresh delivery map, then use the existing manual parser.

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
  const tracking=new URL(await page.locator('#orderTrackingLink').getAttribute('href'));
  assert.equal(await page.locator('#orderTrackingLink').isVisible(),true);
  assert.equal(tracking.origin,origin);assert.equal(tracking.pathname,'/seguimiento.html');assert.equal(tracking.search,'');assert.equal(tracking.hash,'#v1.'+bid+'.'+posts[1].requestId);
  const wa=new URL(await page.locator('#whatsappOrder').getAttribute('href'));
  assert.equal(wa.origin,'https://wa.me');assert.equal(wa.pathname,'/595981123456');assert.match(wa.searchParams.get('text'),/WEB-QA-001/);assert.match(wa.searchParams.get('text'),/transferencia/);
  await page.locator('#restaurantBottomHome').click();
  business={...business,whatsapp:'',contacts:[],delivery:false,pickup:true,latitude:null,longitude:null,address:'',city:'',hours:'',instagram:'',deliveryInfo:''};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#payment').options[1].disabled&&document.querySelector('#method').options.length===1&&document.querySelector('#method').value==='pickup');
  assert.equal(await page.locator('#method option[value=delivery]').count(),0);
  for(const selector of ['#addressField','#deliveryGpsControls','#deliveryFeeRow','#restaurantMethods [data-method=delivery]'])assert.equal(await page.locator(selector).isVisible(),false,selector);
  assert.doesNotMatch(await page.locator('#orderConditions').textContent(),/delivery|envío/i);
  assert.doesNotMatch(await page.locator('#shopServices').textContent(),/delivery/i);
  assert.equal(await page.locator('#payment').inputValue(),'cash');
  assert.equal(await page.locator('#contactCard').isVisible(),false);assert.equal(await page.locator('#locationCard').isVisible(),false);assert.equal(await page.locator('#socialCard').isVisible(),false);assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'No valid contact number means no shortcut');
  await page.getByRole('button',{name:'Ver detalle de Torta QA'}).click();
  await page.locator('#menuAdd').click();
  await page.locator('#restaurantBottomCart').click();
  await page.locator('#recipient').fill('Retiro QA');await page.locator('#phone').fill('0981123456');
  await page.locator('#prepareOrder').click();
  await page.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(await page.locator('#orderReviewDeliveryRow').isVisible(),false);
  assert.equal(posts.length,2);
  await page.locator('#orderReviewConfirm').click();
  await page.waitForFunction(()=>!document.querySelector('#summary').hidden&&document.querySelector('#whatsappOrder').hidden);
  assert.equal(posts.length,3);assert.equal(posts[2].method,'pickup');assert.equal(posts[2].expectedDeliveryFee,0);
  assert.equal(new URL(await page.locator('#orderTrackingLink').getAttribute('href')).hash,'#v1.'+bid+'.'+posts[2].requestId);
  await page.locator('#restaurantBottomHome').click();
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
  assert.equal(await page.locator('#comercio').isVisible(),false);
  await page.locator('#restaurantBottomInfo').click();
  await page.locator('#comercio').waitFor();
  assert.equal(await page.locator('#contactCard').isVisible(),false);
  assert.equal(await page.locator('#faqCard').isVisible(),true);
  assert.equal(await page.locator('#aboutCard').isVisible(),true);
  // Restaurant templates intentionally name the menu Carta, rather than the general retail label Productos.
   assert.deepEqual(await page.locator('#shopNav a').allTextContents(),['Inicio','Información']);
  assert.deepEqual(await page.locator('#shopInfoNav a').allTextContents(),['Ubicación','Condiciones y preguntas','Nosotros']);
  assert.equal(await page.locator('#whatsappShortcut').isVisible(),false,'A hidden contact section must not expose a floating contact link');
  assert.equal(await page.locator('#catalogGrid a.wa').count(),0);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Custom storefront overflow '+width);}
  await page.locator('#restaurantBottomHome').click();
  await page.locator('#producto-'+pid+' .store-detail-link').click();
  assert.equal(await page.locator('#storeDetail a.wa').count(),1);
  await page.locator('#storeClose').click();
  await page.locator('#restaurantSearchToggle').click();
  business={...business,mapUrl:'https://maps.app.goo.gl.evil.test/x'};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#shopMap').hidden);
  // Appearance is optional, isolated and safely reset when missing or invalid.
  business={...business,template:'general',layout:'grid',color:'#ffffff',appearance:{style:'elegant',font:'serif',buttons:'pill',photos:'portrait',density:'compact',background:'#000000'}};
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
  const spec={sizes:[{id:'mediana',label:'Mediana',price:45000,maxFlavors:1,available:true},{id:'familiar',label:'Familiar',price:80000,maxFlavors:2,available:true}],groups:[{id:'sabores',label:'Sabores',kind:'flavors',min:1,max:2,pricing:'max',options:[{id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'catupiry',label:'Catupiry',extra:10000,bySize:{familiar:12000},available:true}]},{id:'bordes',label:'Bordes',kind:'options',min:0,max:1,pricing:'sum',options:[{id:'cheddar',label:'Cheddar',extra:8000,bySize:{},available:true}]},{id:'ms-product-extras-v1',label:'Extras',kind:'options',min:0,max:2,pricing:'sum',options:[{id:'extra-queso',label:'Queso extra',extra:5000,bySize:{},available:true},{id:'extra-aceitunas',label:'Aceitunas',extra:3000,bySize:{},available:false}]}],allowNotes:true};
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
  assert.equal(await gastro.locator('#cartPanel').isVisible(),false);
  await gastro.getByRole('button',{name:'Ver detalle de Pizza QA'}).click();
  await gastro.locator('#menuDialog [data-pizza-flavor="1"]').selectOption('muzzarella');
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('#cartPanel').isVisible(),false);
  await gastro.locator('#restaurantBottomCart').click();
  await gastro.locator('#cartPanel').waitFor({state:'visible'});
  assert.equal(await gastro.locator('#date').isVisible(),false,'Gastronomic order date is automatic');
  gastroBusiness={...gastroBusiness,delivery:true,deliveryFee:5000};
  await refreshRestaurantCheckout(gastro);
  await gastro.waitForFunction(()=>document.querySelector('#method option[value=delivery]')!==null);
  await gastro.locator('#method').selectOption('delivery');
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),true);
  await gastro.locator('#address').fill('Dirección de prueba');
  gastroBusiness={...gastroBusiness,delivery:false};
  await refreshRestaurantCheckout(gastro);
  await gastro.waitForFunction(()=>document.querySelector('#method').value==='pickup'&&!document.querySelector('#method option[value=delivery]'));
  assert.equal(await gastro.locator('#address').inputValue(),'');
  assert.equal(await gastro.locator('#addressField').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryFeeRow').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryGpsControls').isVisible(),false);
  assert.equal(await gastro.locator('#deliveryLocationMap').getAttribute('href'),null);
  assert.doesNotMatch(await gastro.locator('#shopDeliveryInfo').textContent(),/delivery|envío/i);
  await gastro.locator('.cart-line').first().getByRole('button',{name:'Eliminar Pizza QA del carrito'}).click();
  assert.equal(await gastro.locator('#orderForm').isVisible(),false);
  assert.equal(await gastro.locator('.cart-line').count(),0);
  await gastro.locator('#cartContinue').click();
  assert.equal(await gastro.locator('#cartPanel').isVisible(),false);

  await gastro.getByRole('button',{name:'Ver detalle de Pizza QA'}).click();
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
  await gastro.getByRole('button',{name:'Ver detalle de Pizza QA'}).click();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('muzzarella');
  assert.equal(await dialog.locator('.pizza-part[data-side="full"]').count(),1);
  assert.match(await gastro.locator('#menuPrice').textContent(),/45[.\s]?000/);
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  assert.match(await gastro.locator('#cartTotal').textContent(),/145[.\s]?000/);
  dish={...dish,menuSpec:{...spec,sizes:spec.sizes.map(s=>s.id==='familiar'?{...s,price:81000}:s)}};
  await refreshRestaurantCheckout(gastro);
  await gastro.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('cambiaron'));
  assert(await gastro.locator('#prepareOrder').isDisabled());
  assert.equal(gastroPosts.length,0);
  await gastro.locator('.cart-line').first().getByRole('button',{name:'Eliminar Pizza QA del carrito'}).click();
  assert.equal(await gastro.locator('.cart-line').count(),1);
  await gastro.locator('#cartContinue').click();
  await gastro.getByRole('button',{name:'Ver detalle de Pizza QA'}).click();
  await dialog.locator('input[value=familiar]').check();
  await dialog.locator('[data-pizza-flavor="1"]').selectOption('catupiry');
  assert.equal(await dialog.locator('input[value="extra-aceitunas"]').isDisabled(),true);
  assert.match(await dialog.locator('#menuPrice').textContent(),/93[.\s]?000/);
  await dialog.locator('input[value="extra-queso"]').check();
  assert.match(await dialog.locator('#menuPrice').textContent(),/98[.\s]?000/);
  assert.match(await dialog.locator('#pizzaPricing').textContent(),/Extras.*5[.\s]?000/);
  await gastro.locator('#menuAdd').click();
  assert.equal(await gastro.locator('.cart-line').count(),2);
  await gastro.locator('#restaurantBottomCart').click();
  await gastro.locator('#recipient').fill('Cliente QA');await gastro.locator('#phone').fill('0981123456');
  await gastro.locator('#prepareOrder').click();
  await gastro.locator('#orderReviewDialog').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,0,'Pizza review cannot create an order');
  assert.equal(await gastro.locator('#orderReviewItems .review-item').count(),2);
  assert.match(await gastro.locator('#orderReviewTotal').textContent(),/143[.\s]?000/);
  assert.match(await gastro.locator('#orderReviewItems').textContent(),/Familiar/);
  for(const width of [320,390,768,1440]){await gastro.setViewportSize({width,height:900});assert(await gastro.locator('#orderReviewDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Review dialog overflow '+width);}
  await gastro.locator('#orderReviewConfirm').click();
  await gastro.locator('#receipt').waitFor({state:'visible'});
  assert.equal(gastroPosts.length,1);assert.equal(gastroPosts[0].items.length,2);
  assert.equal(gastroPosts[0].items.find(i=>i.selection.sizeId==='familiar').expectedPrice,98000);
  assert.deepEqual(gastroPosts[0].items.find(i=>i.selection.sizeId==='familiar').selection.choices['ms-product-extras-v1'],['extra-queso']);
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
   "window.qa={calls:[],stored:{},stocks:{},policies:{},codes:{},scannerEnabled:false,records:[],failManual:false,failPhoto:false,lastNotice:''};const saveState=()=>{pending=true;return true;};const cloudHasPendingWrite=()=>pending;async function flushCloudWrite(){window.qa.records=JSON.parse(JSON.stringify(state.products));window.qa.calls.push('sync');pending=false;}",
   "window.PanaderiaAuth={user:null,api:async(url,options)=>{const q=window.qa;if(url==='/api/business/availability-stock'){if(options?.method==='PATCH'){const p=JSON.parse(options.body);if(window.PanaderiaAuth.user?.role!=='admin')throw Error('Forbidden');if(Object.hasOwn(p,'sku')){if(!q.scannerEnabled||!q.records.some(r=>r.id===p.productId))throw Error('Forbidden');if(Object.entries(q.codes).some(([id,sku])=>id!==p.productId&&sku!==null&&sku===p.sku))throw Error('Código duplicado');if((q.codes[p.productId]??null)!==p.expectedSku&&(q.codes[p.productId]??null)!==p.sku)throw Error('Código cambiado');q.calls.push({codeChange:p});q.codes[p.productId]=p.sku;return {sku:p.sku};}if(!q.records.some(r=>r.id===p.productId)||((q.policies[p.productId]??true)!==p.expectedAvailable))throw Error('Availability changed');if(q.failManual){q.failManual=false;throw Error('Availability changed');}q.calls.push({manualChange:p});q.policies[p.productId]=p.catalogAvailable;return {catalogAvailable:p.catalogAvailable};}if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.productId))throw Error('Stock product not synchronized');if((q.stocks[p.productId]??0)!==p.expectedStock)throw Error('Stock changed');q.calls.push({stockChange:p});q.stocks[p.productId]=p.quantity;return {stock:p.quantity};}return {canManage:window.PanaderiaAuth.user?.role==='admin',canManageAvailability:window.PanaderiaAuth.user?.role==='admin',branchName:'Sucursal QA',scannerEnabled:q.scannerEnabled&&window.PanaderiaAuth.user?.role==='admin',products:q.records.map(r=>({id:r.id,stock:q.stocks[r.id]??0,catalogAvailable:q.policies[r.id]??true,stockMode:'limited',sku:q.codes[r.id]??null}))};}if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.key))throw Error('Product not synchronized');q.calls.push(p);if(q.failPhoto){q.failPhoto=false;throw Error('Límite alcanzado');}if(p.imageAction==='remove')delete q.stored[p.key];else q.stored[p.key]=p.image;return {hasImage:!!q.stored[p.key]};}const k=new URL(url,'https://qa.test').searchParams.get('key');return {hasImage:!!q.stored[k],image:q.stored[k],imageCount:Object.keys(q.stored).length,imageLimit:100};}};"
  ].join('\n');
  await photo.addScriptTag({content:harness+'\n'+app.slice(gateStart,gateEnd)+'\n'+erp.slice(compressionStart,compressionEnd)+'\n'+app.slice(formStart,formEnd)+'\nwindow.qaUser=(u)=>{window.PanaderiaAuth.user=u;window.dispatchEvent(new Event("panaderia:authenticated"));renderProducts();};window.qaState=()=>state.products;'});
  await photo.addScriptTag({content:'const erpScope=()=>JSON.stringify(window.PanaderiaAuth.user||null);let activeBranchId="qa";'+erp.slice(erp.indexOf('  // PRODUCT_PHOTO_CAMERA_BEGIN'),erp.indexOf('  // PRODUCT_PHOTO_CAMERA_END'))});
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
  assert(!(await photo.locator('#msAvailabilityCodePanel').isVisible()));
  await photo.evaluate(u=>{window.qa.scannerEnabled=true;window.qaUser({...u});},owner);
  await photo.waitForFunction(()=>!document.querySelector('#productBarcode').disabled);
  await photo.locator('#productBarcode').fill('00123');
  await photo.evaluate(()=>{window.MattsystemBarcodeCamera={open({isCurrent,onCode}){if(isCurrent())onCode('5901234123457','EAN_13');}};});
  await photo.locator('#msAvailabilityCodeCamera').click();
  assert.equal(await photo.locator('#productBarcode').inputValue(),'5901234123457');
  await photo.locator('#productBarcode').fill('00123');
  const file=Buffer.from(await photo.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=100;const ctx=c.getContext('2d');ctx.fillStyle='#176b65';ctx.fillRect(0,0,160,100);return c.toDataURL('image/png').split(',')[1];}),'base64');
  const attachment={name:'qa.png',mimeType:'image/png',buffer:file};
  await photo.locator('#productName').fill('Producto con foto');
  await photo.locator('#productPrice').fill('10000');
  await photo.locator('#productStock').fill('5');
  const photoCapture=photo.locator('[data-ms-photo-capture]'),cameraButton=photo.locator('[data-ms-photo-camera]');
  assert.equal(await photoCapture.getAttribute('capture'),'environment');
  assert.equal(await cameraButton.isVisible(),true);
  await photoCapture.evaluate(input=>{input.click=()=>{};});
  await cameraButton.click();
  await photoCapture.setInputFiles(attachment);
  assert.equal(await photo.locator('#msAvailabilityPhoto').evaluate(input=>input.files.length),1);
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  assert.match(await photo.locator('.ms-product-photo-camera [role=status]').textContent(),/Foto capturada/);
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  const created=await photo.evaluate(()=>({records:window.qa.records,calls:window.qa.calls}));
  assert.equal(created.records.length,1);assert.equal(created.records[0].id,pid);assert(!('image' in created.records[0]));
  assert.equal(created.calls[0],'sync');assert.deepEqual(created.calls[1].codeChange,{productId:pid,sku:'00123',expectedSku:null});assert.deepEqual(created.calls[2].stockChange,{productId:pid,quantity:5,expectedStock:0});assert.equal(created.calls[3].imageAction,'replace');
  assert.match(created.calls[3].image,/^data:image\/(jpeg|webp);base64,/);
  assert(Buffer.from(created.calls[3].image.split(',')[1],'base64').length<=96*1024);
  assert.match(await photo.locator('#productsTableBody').textContent(),/En stock.*5 disponibles/);
  assert.equal(await photo.evaluate(()=>window.qa.stocks[window.qa.records[0].id]),5);
  const manual=photo.locator('[data-manual-availability]');
  await photo.waitForFunction(()=>!!document.querySelector('[data-manual-availability]:checked:not(:disabled)'));
  await manual.click();
  await photo.waitForFunction(()=>document.querySelector('[data-manual-availability]:not(:checked):not(:disabled)')&&document.querySelector('#productsTableBody').textContent.includes('Pausado'));
  assert.equal(await photo.evaluate(()=>window.qa.stocks[window.qa.records[0].id]),5);
  assert.match(await photo.locator('#productsTableBody').textContent(),/En stock.*5 disponibles.*Pausado/);
  await photo.locator('#productStatusFilter').selectOption('paused');assert.equal(await manual.count(),1);
  await photo.locator('#productStatusFilter').selectOption('all');
  await photo.evaluate(()=>{window.qa.failManual=true;});
  await manual.click();await photo.waitForFunction(()=>document.querySelector('[data-manual-availability]:not(:checked):not(:disabled)')&&window.qa.lastNotice==='Availability changed');
  await manual.click();await photo.waitForFunction(()=>document.querySelector('[data-manual-availability]:checked:not(:disabled)')&&document.querySelector('#productsTableBody').textContent.includes('Habilitado'));
  assert.deepEqual(await photo.evaluate(()=>window.qa.calls.filter(c=>c.manualChange).map(c=>c.manualChange)),[{productId:pid,catalogAvailable:false,expectedAvailable:true},{productId:pid,catalogAvailable:true,expectedAvailable:false}]);
  assert.equal(await photo.evaluate(()=>window.qa.stocks[window.qa.records[0].id]),5);

  await photo.locator('[data-edit-product]').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía guardada.'));
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  assert.equal(await photo.locator('#productBarcode').inputValue(),'00123');
  await photo.locator('#productBarcode').fill('00456');
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  await photo.evaluate(()=>{window.qa.failPhoto=true;window.qa.lastNotice='';});
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>document.querySelector('#msAvailabilityPhotoStatus').textContent.includes('Fotografía pendiente'));
  assert.equal(await photo.locator('#productId').inputValue(),pid);
  assert.equal(await photo.locator('#msAvailabilityPhoto').evaluate(n=>n.files.length),1);
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  assert.equal((await photo.evaluate(()=>window.qaState())).length,1);
  assert.equal(await photo.evaluate(()=>window.qa.codes[window.qa.records[0].id]),'00456');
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
   assert(!(await photo.locator('[data-ms-photo-camera]').isVisible()),'Unauthorized capture button visible');
  }
  assert.deepEqual(photoErrors,[]);await photo.close();
  console.log('PASS manual availability: pause, paused filter, rejected update, enable, unchanged real stock with mocked transport.');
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
  for(const [action,sizes,groups] of [['drink-template',3,1],['dessert-template',2,2],['meal-template',0,3]]){
    await editorPage.locator('[data-menu-action='+action+']').click();
    assert.equal(await editorPage.locator('[data-menu-size]').count(),sizes);
    assert.equal(await editorPage.locator('[data-menu-group]').count(),groups);
    assert.equal(await editorPage.locator('[data-menu-action=pizza-template]').isDisabled(),true,'Preset cannot overwrite configured options');
    assert.equal(await editorPage.locator('[data-menu-notes]').isChecked(),true);
    for(const input of await editorPage.locator('[data-menu-size] [data-menu-value=price]').all())assert.equal(await input.inputValue(),'');
    for(const input of await editorPage.locator('[data-menu-option] [data-menu-value=label]').all())assert.equal(await input.inputValue(),'');
    while(await editorPage.locator('[data-menu-action=remove-size]').count())await editorPage.locator('[data-menu-action=remove-size]').first().click();
    while(await editorPage.locator('[data-menu-action=remove-group]').count())await editorPage.locator('[data-menu-action=remove-group]').first().click();
    assert.equal(await editorPage.locator('[data-menu-action=pizza-template]').isEnabled(),true);
  }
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
