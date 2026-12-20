'use strict';
// Private screens only: shipped renderers and form handlers, no live accounts or writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const css=html.slice(0,html.indexOf('</head>')).match(/<style\b[^>]*>[\s\S]*?<\/style>/gi).join('\n');
const shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
const photos=process.env.MS_QA_SCREENSHOTS_DIR;
module.exports=async function checkOperationalScreens(browser){
 const page=await browser.newPage({viewport:{width:390,height:820},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  // Serve a private, synthetic origin so storage and browser form validation work.
  await page.route('**/*',r=>r.request().url()==='https://mattsystem-qa.invalid/'?r.fulfill({contentType:'text/html',body:'<!doctype html><html data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body data-ms-client-session="true" data-ms-experience="intermediate"><div class="app-shell"></div><div class="sidebar-backdrop" id="sidebarBackdrop"></div></body></html>'}):r.abort());
  await page.goto('https://mattsystem-qa.invalid/');
  await page.evaluate(html=>{
   const src=new DOMParser().parseFromString(html,'text/html'),app=document.querySelector('.app-shell');app.append(src.querySelector('#sidebar').cloneNode(true),src.querySelector('.main-content').cloneNode(true));
   for(const el of document.querySelectorAll('script'))el.remove();
   for(const style of src.body.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const nav=document.querySelector('#sidebar .nav-menu'),grid=document.querySelector('#licensedModulesGrid'),modules=['products','sales','cash','inventory','purchases','delivery','customers','suppliers','branches'];
   const allowed=['dashboard','notificaciones','pedidos','cocina','carta','productos','modulos','repartos','catalogo','guia-uso'];
   for(const link of nav.querySelectorAll('[data-page-link]')){link.hidden=!allowed.includes(link.dataset.pageLink);link.setAttribute('aria-hidden',String(link.hidden));}
   for(const [key,label] of [['sales','Ventas'],['cash','Caja'],['inventory','Inventario'],['purchases','Compras'],['customers','Clientes'],['suppliers','Proveedores'],['branches','Sucursales']]){
    const card=document.createElement('button');card.className='licensed-module-card';card.dataset.moduleKey=key;card.textContent=label;grid.append(card);
    const link=document.createElement('button');link.className='nav-link ms-eight-module';link.dataset.clientModule=key;link.innerHTML='<i class="bi bi-grid"></i><span>'+label+'</span>';nav.append(link);
   }
   const period=document.querySelector('#msClientPeriodFilter');period.hidden=false;period.appendChild(document.querySelector('#globalMonthPicker'));
   document.querySelector('#accountMenuPanel').hidden=true;
   document.querySelector('#readinessBusinessTitle').textContent='Negocio QA';
   window.MattsystemClientBranchLabel=()=> 'Sucursal QA';
   const state=window.qaOps={writes:[],orders:[],sales:[],alerts:[]};
   const products=[{id:'qa-product',name:'Sándwich de pollo',category:'Comidas',sale_price:18000,price:18000,cost_price:9000,stock:20,min_stock:3,unit:'unidad',active:true,available:true},{id:'qa-drink',name:'Agua mineral',category:'Bebidas',sale_price:5000,price:5000,stock:2,min_stock:4,active:true,available:true}];
   const details=products.map(p=>({id:p.id,menuSpec:null}));
   const base={products,customers:[],suppliers:[],branches:[{id:'qa-branch',name:'Sucursal QA'}]};
   window.alert=m=>state.alerts.push(String(m));window.confirm=()=>true;
   window.PanaderiaAuthReady=new Promise(()=>{});
   window.PanaderiaAuth={user:{id:'qa-owner',name:'Dueño QA',role:'admin',businessId:'qa-business',businessName:'Negocio QA',license:{valid:true,modules},businessConfig:{industry:'restaurantes',modules,catalogEnabled:true}},api:async(endpoint,options={})=>{
    const u=new URL(endpoint,location.origin),module=u.searchParams.get('module'),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;
    if(method!=='GET'){
     state.writes.push({module,method,body});
     if(method==='POST'&&module==='delivery'){
      const order={id:'qa-order-'+state.orders.length,daily_order_number:'PED-QA-001',order_number:'PED-QA-001',recipient_name:body.recipientName,created_at:'2026-12-20T12:00:00Z',status:'confirmed',catalog_paid:false,catalog_order:false,cashier_collectable:true,requires_kitchen:true,address:'LOCAL',notes:body.notes,total:body.items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,0),items:body.items.map(i=>({description:i.description,quantity:i.quantity,unit_price:i.unitPrice}))};state.orders.push(order);return {order};
     }
     if(method==='POST'&&module==='sales'){
      const sale={id:'qa-sale-'+state.sales.length,sale_number:'VTA-QA-001',created_at:'2026-12-20T12:00:00Z',status:'completed',customer_name:'Consumidor final',payment_method:body.paymentMethod,total:body.items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,-(body.discount||0))};state.sales.push(sale);return {saleId:sale.id};
     }
     throw Error('Unexpected write in QA: '+module);
    }
    if(u.pathname.includes('thermal-print'))return {enabled:false};
    if(u.pathname.includes('catalog-settings'))return {available:true,enabled:false,accepting:false,ordersAvailable:true,productIds:[],products,profile:{}};
    if(u.pathname.includes('catalog-draft'))return {draft:null};
    if(u.pathname.includes('catalog-promotions'))return {promotions:[]};
    if(u.searchParams.has('carta'))return {products,details};
    if(u.searchParams.has('kitchen'))return {enabled:true,canOperate:true,orders:state.orders.map(o=>({id:o.id,orderNumber:o.daily_order_number,recipientName:o.recipient_name,createdAt:o.created_at,status:o.status,fulfillment:'local',items:o.items,notes:o.notes}))};
    if(u.searchParams.has('dispatch'))return {enabled:true,serviceEnabled:true,canManage:true,orders:[]};
    if(u.searchParams.has('sector'))return {...base,entries:[]};
    if(module==='delivery')return {...base,orders:state.orders,kitchen:{enabled:true},deliveryEnabled:true,room:{owner:true,main:true,tables_count:3,seats:4,duration:90,bookings:[],online:false}};
    if(module==='sales')return {...base,sales:state.sales};
    if(module==='cash')return {branchId:'qa-branch',branchName:'Sucursal QA',canOperate:true,serverNow:Date.parse('2026-12-20T13:00:00Z'),accountingDate:'2026-12-20',sessions:[{id:'qa-cash',status:'open',opened_at:'2026-12-20T12:00:00Z',opening_amount:50000}],movements:[],expenses:[]};
    return {...base,purchases:[],movements:[],entries:[]};
   }};
   document.querySelectorAll('.page-view').forEach(v=>v.classList.toggle('active',v.id==='page-dashboard'));
  },html);
  // Export internal functions only inside this isolated test; production ERP stays unchanged.
  assert(erp.endsWith('})();\n\n')||/\}\)\(\);\s*$/.test(erp));
  await page.addScriptTag({content:erp.replace(/\}\)\(\);\s*$/, 'window.qaERP={init(){ensureUi();activeBranchId="qa-branch";branchChoices=[{id:"qa-branch",name:"Sucursal QA"}];document.querySelector("#erpBranchSelect").innerHTML="<option value=qa-branch>Sucursal QA</option>";},async open(key){stopGastroPulse();const source=document.querySelector("#page-erp"),panel=document.querySelector("#licensedModulePanel"),holder=document.querySelector("#licensedModuleContent");while(holder.firstChild)source.appendChild(holder.firstChild);source.hidden=false;panel.hidden=true;panel.classList.remove("licensed-module-modal-open");document.body.classList.remove("licensed-module-modal-active");const licensed=["sales","cash","inventory","purchases"].includes(key);if(licensed){while(source.firstChild)holder.appendChild(source.firstChild);source.hidden=true;panel.hidden=false;panel.classList.add("licensed-module-modal-open");panel.setAttribute("aria-modal","true");document.body.classList.add("licensed-module-modal-active");document.querySelector("#licensedModuleTitle").textContent=labels[key].title;document.querySelector("#licensedModuleDescription").textContent="Consultá y registrá las operaciones autorizadas de este módulo.";}document.querySelectorAll(".page-view").forEach(v=>v.classList.toggle("active",v.id==="page-"+(licensed?"modulos":["carta","catalogo"].includes(key)?key:"erp")));directKitchenPage=key==="cocina";directDispatchPage=key==="repartos";directOrdersPage=["pedidos","cocina","repartos","mesas"].includes(key);deliveryKitchenView=directKitchenPage;const module=directOrdersPage?"delivery":key;const nav=document.querySelector("#sidebar .nav-menu");for(const n of nav.querySelectorAll(".active,[aria-current=page]")){n.classList.remove("active");n.removeAttribute("aria-current");}const navKey=key==="mesas"?"pedidos":key;const link=Array.from(nav.querySelectorAll("[data-page-link],[data-client-module]")).find(n=>n.dataset.pageLink===navKey||n.dataset.clientModule===navKey);if(link){link.classList.add("active");link.setAttribute("aria-current","page");}for(const c of document.querySelectorAll(".licensed-module-card"))c.classList.toggle("is-current",c.dataset.moduleKey===key);if(key==="carta"){await loadCartaPage();return;}if(key==="catalogo"){await loadCatalogPage();return;}selectModule(module);renderTabs();await loadModule(module);if(key==="mesas"){const content=document.querySelector("#erpContent");content.innerHTML=renderRoom(cache.delivery.room);}},stop:stopGastroPulse};})();')});
  await page.evaluate(()=>window.qaERP.init());
  const logoPath=path.join(root,'icons','icon.svg');
  await page.addScriptTag({content:shell});await page.waitForSelector('#msV1Dock',{state:'visible'});
  if(fs.existsSync(logoPath))await page.locator('#msV1Home img').evaluate((el,logo)=>el.src=logo,'data:image/svg+xml;base64,'+fs.readFileSync(logoPath).toString('base64'));
  const open=key=>page.evaluate(key=>window.qaERP.open(key),key);
  const capture=async(name,selector)=>{
   await page.locator(selector).first().waitFor({state:'visible'});
   const heading=page.locator('.page-view.active > .page-heading h1, #licensedModulePanel:not([hidden]) #licensedModuleTitle').first();
   if(await heading.isVisible())assert.equal(await heading.evaluate(e=>getComputedStyle(e).color),'rgb(35, 34, 62)','Heading contrast in '+name);assert.equal(await page.locator("#erpContent .alert-danger:visible").count(),0,"Unexpected module error "+name);
   for(const width of [320,390,1440]){await page.setViewportSize({width,height:820});await page.waitForTimeout(60);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow '+name+' at '+width);assert(await page.locator('#msV1Dock').isVisible());}
   await page.setViewportSize({width:390,height:820});await page.locator('.page-content').evaluate(e=>e.scrollTop=0);
   if(photos){fs.mkdirSync(photos,{recursive:true});await page.screenshot({path:path.join(photos,name+'.png')});}
  };
  await open('sales');await capture('04-ventas','form[data-erp-form="sales"]');
  await open('cash');await capture('05-caja','form[data-erp-form="cash"]');
  await open('pedidos');await capture('06-caja-de-pedidos','[data-pos-panel]');
  await page.locator('.ms-pos-primary').click();const order=page.locator('[data-pos-form]');await order.locator('[name=recipientName]').fill('Cliente QA');await order.locator('[data-pos-product="qa-product"]').click();
  assert.match(await order.locator('[data-pos-total]').textContent(),/18[.\s]?000/);await order.locator('[data-pos-submit]').click();
  await page.waitForFunction(()=>window.qaOps.orders.length===1&&window.qaOps.alerts.some(s=>s.includes('Cocina')));
  assert.equal(await page.evaluate(()=>window.qaOps.sales.length),0);
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST']]);
  await open('cocina');await capture('07-cocina','.ms-kitchen-order');const kitchen=await page.locator('#erpContent').innerText();assert.match(kitchen,/Sándwich de pollo/);assert(!/Gs\.|Registrar cobro/.test(kitchen));
  await open('carta');await capture('08-carta','[data-carta-open]');
  await open('repartos');await capture('09-repartos','#erpContent');
  await open('inventory');await capture('10-inventario','#msInventoryProducts');
  await open('purchases');await capture('11-compras','form[data-erp-form="purchases"]');
  await open('mesas');await capture('12-mesas-y-reservas','#erpContent');
  await open('catalogo');await capture('13-mi-catalogo-online','[data-catalog-step="overview"]');
  await page.evaluate(()=>{window.PanaderiaAuth.user.businessConfig.industry='comercios_generales';for(const link of document.querySelectorAll('#sidebar [data-page-link]'))if(['cocina','pedidos','repartos','carta'].includes(link.dataset.pageLink)){link.hidden=true;link.setAttribute('aria-hidden','true');}});
  await open('sales');const sale=page.locator('form[data-erp-form="sales"]').first();await sale.locator('[name=productId]').selectOption('qa-product');await sale.locator('[name=quantity]').fill('2');await sale.locator('[name=paymentMethod]').selectOption('Transferencia');
  assert.match(await sale.locator('[data-sale-total]').textContent(),/36[.\s]?000/);await capture('14-comercio-venta','form[data-erp-form="sales"]');await sale.locator('[data-sale-total]').scrollIntoViewIfNeeded();if(photos)await page.screenshot({path:path.join(photos,'15-comercio-total-y-pago.png')});
  await sale.locator('button[type=submit]:not([data-save-quote])').click();await page.waitForFunction(()=>window.qaOps.sales.length===1);
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST'],['sales','POST']]);
  assert.equal(await page.evaluate(()=>window.qaOps.sales[0].total),36000);assert.equal(await page.evaluate(()=>window.qaOps.sales[0].payment_method),'Transferencia');
  await page.evaluate(()=>window.qaERP.stop());
  assert.deepEqual(errors,[]);console.log('PASS private ERP screens: 12 QA captures, 3 widths; actual order and sales forms, synthetic transport; kitchen receives order without sale, commerce records one transfer sale.');
 }finally{await page.close();}
};
