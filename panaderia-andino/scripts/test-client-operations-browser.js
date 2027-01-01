'use strict';
// Private screens only: shipped renderers and form handlers, no live accounts or writes.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const {applyWorkspaceTheme}=require('../lib/workspace-theme');
const html=applyWorkspaceTheme(fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'));
assert.ok(html.includes('<style id="ms-workspace-theme">'),'Operational captures must use the stamped workspace theme');
const css=html.slice(0,html.indexOf('</head>')).match(/<style\b[^>]*>[\s\S]*?<\/style>/gi).join('\n');
const shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
const legacy=fs.readFileSync(path.join(root,'admin-nav.js'),'utf8');
const ownerStyle=legacy.match(/style.id='ms-client-owner-eight';\s*style.textContent=`([\s\S]*?)`;/)[1];
const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
const photos=process.env.MS_QA_SCREENSHOTS_DIR;
module.exports=async function checkOperationalScreens(browser){
 const page=await browser.newPage({viewport:{width:390,height:820},hasTouch:true});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 try{
  // Serve a private, synthetic origin so storage and browser form validation work.
  await page.route('**/*',r=>r.request().url()==='https://mattsystem-qa.invalid/'?r.fulfill({contentType:'text/html',body:'<!doctype html><html data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+css+'</head><body data-ms-client-session="true" data-c8-owner data-ms-experience="intermediate"><div class="app-shell"></div><div class="sidebar-backdrop" id="sidebarBackdrop"></div></body></html>'}):r.abort());
  await page.goto('https://mattsystem-qa.invalid/');
  await page.evaluate(html=>{
   const src=new DOMParser().parseFromString(html,'text/html'),app=document.querySelector('.app-shell');app.append(src.querySelector('#sidebar').cloneNode(true),src.querySelector('.main-content').cloneNode(true));
   for(const el of document.querySelectorAll('script'))el.remove();
   for(const style of src.body.querySelectorAll('style'))document.head.append(style.cloneNode(true));
   const nav=document.querySelector('#sidebar .nav-menu'),grid=document.querySelector('#licensedModulesGrid'),modules=['products','sales','cash','inventory','purchases','delivery','customers','suppliers','branches','production','recipes','reports'];
   const allowed=['dashboard','notificaciones','pedidos','cocina','carta','productos','modulos','repartos','catalogo','guia-uso','empleados','notas','configuracion'];
   for(const link of nav.querySelectorAll('[data-page-link]')){link.hidden=!allowed.includes(link.dataset.pageLink);link.setAttribute('aria-hidden',String(link.hidden));}
   for(const [key,label] of [['sales','Ventas'],['cash','Caja'],['inventory','Inventario'],['purchases','Compras'],['customers','Clientes'],['suppliers','Proveedores'],['branches','Sucursales'],['production','Producción'],['recipes','Recetas'],['reports','Informes']]){
    const card=document.createElement('button');card.className='licensed-module-card';card.dataset.moduleKey=key;card.textContent=label;grid.append(card);
    const link=document.createElement('button');link.className='nav-link ms-eight-module';link.dataset.clientModule=key;link.innerHTML='<i class="bi bi-grid"></i><span>'+label+'</span>';nav.append(link);
   }
   const period=document.querySelector('#msClientPeriodFilter');period.hidden=false;period.appendChild(document.querySelector('#globalMonthPicker'));
   document.querySelector('#accountMenuPanel').hidden=true;
   document.querySelector('#readinessBusinessTitle').textContent='Negocio QA';
   window.MattsystemClientBranchLabel=()=> 'Sucursal QA';
   const state=window.qaOps={writes:[],orders:[],sales:[],alerts:[],confirms:[],allowDiscard:true,closed:0,namedEnabled:false,accounts:[]};
   const products=[{id:'qa-product',name:'Sándwich de pollo',category:'Comidas',sale_price:18000,price:18000,cost_price:9000,stock:20,min_stock:3,unit:'unidad',active:true,available:true},{id:'qa-drink',name:'Agua mineral',category:'Bebidas',sale_price:5000,price:5000,stock:2,min_stock:4,active:true,available:true}];
   const details=products.map(p=>({id:p.id,menuSpec:null}));
   const base={products,customers:[{id:'qa-customer',name:'Cliente',last_name:'Ficticio',document:'QA-001',phone:'0000000',email:'cliente@example.invalid',active:true}],suppliers:[{id:'qa-supplier',name:'Proveedor ficticio',ruc:'QA-002',email:'proveedor@example.invalid',active:true}],branches:[{id:'qa-branch',name:'Sucursal QA',code:'QA-01',is_main:true,active:true,address:'Dirección ficticia',phone:'0000000',manager_name:'Encargado QA'}]};
   const assertBrowser=(value,message)=>{if(!value)throw Error(message);};
   window.alert=m=>state.alerts.push(String(m));window.confirm=m=>{state.confirms.push(String(m));return state.allowDiscard;};
   window.PanaderiaAuthReady=new Promise(()=>{});
   window.PanaderiaAuth={user:{id:'qa-owner',name:'Dueño QA',role:'admin',businessId:'qa-business',businessName:'Negocio QA',license:{valid:true,modules},businessConfig:{industry:'restaurantes',modules,catalogEnabled:true}},api:async(endpoint,options={})=>{
    const u=new URL(endpoint,location.origin),module=u.searchParams.get('module'),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;
    if(method!=='GET'){
     state.writes.push({module,method,body});
     if(method==='POST'&&module==='delivery'){
      const order={id:'qa-order-'+state.orders.length,daily_order_number:'PED-QA-001',order_number:'PED-QA-001',recipient_name:body.recipientName,created_at:'2026-12-20T12:00:00Z',status:'confirmed',catalog_paid:false,catalog_order:false,cashier_collectable:true,requires_kitchen:true,address:'LOCAL',notes:body.notes,total:body.items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,0),items:body.items.map(i=>({description:i.description,quantity:i.quantity,unit_price:i.unitPrice}))};state.orders.push(order);
      if(body.gastroAccountId){
        const accountId=body.gastroAccountId==='new'?crypto.randomUUID():body.gastroAccountId;
        let account=state.accounts.find(a=>a.id===accountId);
        if(!account){account={id:accountId,name:body.recipientName,table:body.roomTable??null,status:'open',total:0,roundCount:0,ids:[],createdAt:order.created_at};state.accounts.push(account);}
        assertBrowser(account.status==='open'&&account.name===body.recipientName&&account.table===(body.roomTable??null),'Account must be open with matching guest');
        order.gastro_account_id=accountId;order.round=++account.roundCount;account.total+=order.total;account.ids.push(order.id);
        return {order,accountId,round:order.round};
      }
      return {order};
     }
     if(method==='PATCH'&&module==='delivery'&&u.searchParams.has('kitchen')){
       const o=state.orders.find(x=>x.id===body.id);assertBrowser(o&&body.action==='kitchen_status'&&((o.status==='confirmed'&&body.status==='preparing')||(o.status==='preparing'&&body.status==='ready')),'Kitchen status transition');o.status=body.status;return {ok:true};
     }
     if(method==='PATCH'&&module==='delivery'&&u.searchParams.has('gastroAccounts')){
       const a=state.accounts.find(a=>a.id===body.id);assertBrowser(a&&body.confirmed===true&&body.total===a.total&&JSON.stringify(body.ids)===JSON.stringify(a.ids),'Grouped confirmation mismatch');
       if(body.action==='reverse'){
         assertBrowser(a.status==='paid'&&body.method===a.method&&typeof body.restock==='boolean'&&body.reason.length>=3,'Grouped reversal mismatch');
         a.status='reversed';a.reversal={reason:body.reason,restock:body.restock};state.orders.filter(o=>o.gastro_account_id===a.id).forEach(o=>{o.status='cancelled';o.catalog_reversed=true;});return {ok:true,accountId:a.id,status:'reversed'};
       }
       assertBrowser(a.status==='open'&&body.action==='collect','Expected open tab');
       a.status='paid';a.method=body.method;a.closedAt='2026-12-20T12:10:00Z';state.orders.filter(o=>o.gastro_account_id===a.id).forEach(o=>{o.catalog_paid=true;o.payment_method=body.method;});return {ok:true,accountId:a.id,status:'paid'};
     }
     if(method==='POST'&&module==='sales'){
      if(state.deferSale)await new Promise(resolve=>state.releaseSale=resolve);
      const sale={id:'qa-sale-'+state.sales.length,sale_number:'VTA-QA-001',created_at:'2026-12-20T12:00:00Z',status:'completed',customer_name:'Consumidor final',payment_method:body.paymentMethod,total:body.items.reduce((sum,i)=>sum+i.quantity*i.unitPrice,-(body.discount||0))};state.sales.push(sale);return {saleId:sale.id};
     }
     throw Error('Unexpected write in QA: '+module);
    }
    if(u.pathname.includes('thermal-print'))return {enabled:false};
    if(u.pathname.includes('catalog-settings'))return {available:true,enabled:false,accepting:false,ordersAvailable:true,productIds:[],products,profile:{}};
    if(u.pathname.includes('catalog-draft'))return {draft:null};
    if(u.pathname.includes('catalog-promotions'))return {promotions:[]};
    if(u.searchParams.has('gastroAccounts')){
      const a=state.accounts.find(a=>a.id===u.searchParams.get('id'));
      if(!a)return {accounts:state.accounts,canCollect:true,canReverse:true};
      return {account:a,canCollect:true,canReverse:true,rounds:state.orders.filter(o=>o.gastro_account_id===a.id).map(o=>({id:o.id,number:o.daily_order_number,round:o.round,status:o.status,total:o.total,notes:o.notes,createdAt:o.created_at,items:o.items.map(i=>({...i,line_total:i.quantity*i.unit_price}))}))};
    }
    if(u.searchParams.has('cartaAsset')){state.tvImageReads=(state.tvImageReads||0)+1;return {image:'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X/b0AAAAASUVORK5CYII='};}
    if(u.searchParams.has('carta')){
      state.tvCartaReads=(state.tvCartaReads||0)+1;if(state.tvCartaError)throw Object.assign(Error('Imposible actualizar'),{status:state.tvCartaError});
      if(state.tvCartaFixture)return {brand:{name:'Restaurante QA'},products:[{...products[0],sale_price:state.tvPrice||18000},products[1],{id:'qa-pizza',name:'Pizza QA',category:'Pizzas',sale_price:25000,stock:3,active:true},{id:'qa-zero',name:'Jugo agotado',category:'Bebidas',sale_price:9000,stock:0,active:true}],details:[{id:products[0].id,hasImage:true,description:'Pollo con vegetales'},details[1],{id:'qa-pizza',menuSpec:{sizes:[{label:'Mediana',price:25000,available:true},{label:'Grande',price:35000,available:true}],groups:[]}}]};
      return {products,details};
    }
    if(u.searchParams.has('kitchen'))return {enabled:true,canOperate:true,orders:state.orders.map(o=>({id:o.id,orderNumber:o.daily_order_number,recipientName:o.recipient_name,createdAt:o.created_at,status:o.status,fulfillment:'local',items:o.items,notes:o.notes}))};
    if(u.searchParams.has('dispatch'))return {enabled:true,serviceEnabled:true,canManage:true,orders:[]};
    if(u.searchParams.has('sector')){
      const user=window.PanaderiaAuth.user,sector=user.businessConfig.industry,owner=user.role==='admin';
      const agenda=['barberias_peluquerias','empresas_servicios'].includes(sector),job=sector==='talleres_mecanicos';
      const offer={id:'qa-offer',number:'01',kind:'offer',status:'active',product_id:'qa-product',data:{title:sector==='barberias_peluquerias'?'Corte de cabello':'Servicio técnico',alias:'Profesional QA',duration:30},history:[]};
      const visit={id:'qa-visit',number:'02',kind:'visit',status:'active',starts_at:'2026-12-21T13:00:00Z',data:{guest:'Cliente ficticio',phone:'',offer:offer.id},history:[]};
      const work={id:'qa-job',number:'03',kind:'job',status:'working',data:{guest:'Cliente ficticio',model:'Vehículo de prueba',diagnosis:'Revisión general',cost:0,labor:0},history:[]};
      return {...base,owner,sector,principal:true,canWrite:owner||user.permissions?.['sales.create']===true,staff:[{id:'qa-staff',name:'Profesional QA'}],sales:state.sales,entries:agenda?[offer,visit]:job?[work]:[]};
    }
    if(module==='delivery'){
      const bakery=window.PanaderiaAuth.user.businessConfig.industry==='panaderias';
      const orders=bakery?[{id:'qa-bakery',daily_order_number:'ENC-QA-001',recipient_name:'Cliente ficticio',created_at:'2026-12-20T12:00:00Z',scheduled_for:'2026-12-21T12:00:00Z',address:'RETIRO',status:'pending',total:45000,items:[{description:'Pan casero',quantity:3,unit_price:15000}]}]:state.orders;
      return {...base,orders,kitchen:{enabled:!bakery},deliveryEnabled:true,room:{bakery,owner:true,main:true,...(state.namedEnabled&&!bakery?{gastroAccountsEnabled:true,gastroAccounts:state.accounts,gastroCanCollect:true,gastroCanReverse:true}:{}),tables_count:3,seats:4,duration:90,lead_minutes:120,bookings:bakery?[]:[{id:'qa-booking',table_no:1,guest:'Reserva QA',party:3,starts_at:'2026-12-21T13:00:00Z',phone:'0000000',status:'confirmed'}],online:false}};
    }
    if(module==='production')return {...base,recipes:[{id:'qa-recipe',name:'Pan casero'}],batches:[{id:'qa-lot',recipe_name:'Pan casero',planned_quantity:24,status:'planned',notes:'[Turno 2026-12-21 Mañana]',created_at:'2026-12-20T12:00:00Z'}]};
    if(module==='sales')return {...base,sales:state.sales};
    if(module==='cash')return {branchId:'qa-branch',branchName:'Sucursal QA',canOperate:true,serverNow:Date.parse('2026-12-20T13:00:00Z'),accountingDate:'2026-12-20',sessions:[{id:'qa-cash',status:'open',opened_at:'2026-12-20T12:00:00Z',opening_amount:50000}],movements:[{created_at:'2026-12-20T12:00:00Z',movement_type:'entry',description:'Movimiento ficticio',category:'QA',amount:25000}],expenses:[{paid_at:'2026-12-20',description:'Gasto ficticio',category:'QA',payment_method:'Transferencia',cash_mode:'none',amount:7000}]};
    if(module==='inventory')return {...base,products:[...products,{id:'qa-unlimited',name:'Servicio QA',stock:0,min_stock:10,stock_mode:'unlimited'},{id:'qa-stockout',name:'Agotado QA',stock:0,min_stock:2,stock_mode:'limited'}],movements:[{created_at:'2026-12-20T12:00:00Z',product_name:'Sándwich de pollo',movement_type:'entry',quantity:4,unit_cost:9000,reference:'QA-INV'}]};
    if(module==='purchases')return {...base,purchases:[{id:'qa-purchase',document_number:'QA-COMPRA',created_at:'2026-12-20T12:00:00Z',supplier_name:'Proveedor ficticio',total:36000,status:'received'}]};
    if(module==='reports')return {...base,months:[{month:'2026-12',sales:50000,other_income:10000,cost_of_goods:15000,expenses:7000,net_profit:38000}]};
    return {...base,purchases:[],movements:[],entries:[]};
   }};
   document.querySelectorAll('.page-view').forEach(v=>v.classList.toggle('active',v.id==='page-dashboard'));
  },html);
  assert.equal(await page.locator('style#ms-workspace-theme').count(),1,'Actual workspace theme must be installed before capturing screens');
  // Export internal functions only inside this isolated test; production ERP stays unchanged.
  assert(erp.endsWith('})();\n\n')||/\}\)\(\);\s*$/.test(erp));
  await page.addScriptTag({content:erp.replace(/\}\)\(\);\s*$/, 'window.qaERP={init(){ensureUi();activeBranchId="qa-branch";branchChoices=[{id:"qa-branch",name:"Sucursal QA"}];document.querySelector("#erpBranchSelect").innerHTML="<option value=qa-branch>Sucursal QA</option>";},async open(key){stopGastroPulse();const source=document.querySelector("#page-erp"),panel=document.querySelector("#licensedModulePanel"),holder=document.querySelector("#licensedModuleContent");while(holder.firstChild)source.appendChild(holder.firstChild);source.hidden=false;panel.hidden=true;panel.classList.remove("licensed-module-modal-open");document.body.classList.remove("licensed-module-modal-active");const licensed=["sales","cash","inventory","purchases","production","recipes","reports"].includes(key);if(licensed){while(source.firstChild)holder.appendChild(source.firstChild);source.hidden=true;panel.hidden=false;panel.classList.add("licensed-module-modal-open");panel.setAttribute("aria-modal","true");document.body.classList.add("licensed-module-modal-active");document.querySelector("#licensedModuleTitle").textContent=labels[key].title;document.querySelector("#licensedModuleDescription").textContent="Consultá y registrá las operaciones autorizadas de este módulo.";}document.querySelectorAll(".page-view").forEach(v=>v.classList.toggle("active",v.id==="page-"+(licensed?"modulos":["carta","catalogo"].includes(key)?key:"erp")));directKitchenPage=key==="cocina";directDispatchPage=key==="repartos";directOrdersPage=["pedidos","cocina","repartos","mesas"].includes(key);deliveryKitchenView=directKitchenPage;const module=directOrdersPage?"delivery":key;const nav=document.querySelector("#sidebar .nav-menu");for(const n of nav.querySelectorAll(".active,[aria-current=page]")){n.classList.remove("active");n.removeAttribute("aria-current");}const navKey=key==="mesas"?"pedidos":key;const link=Array.from(nav.querySelectorAll("[data-page-link],[data-client-module]")).find(n=>n.dataset.pageLink===navKey||n.dataset.clientModule===navKey);if(link){link.classList.add("active");link.setAttribute("aria-current","page");}for(const c of document.querySelectorAll(".licensed-module-card"))c.classList.toggle("is-current",c.dataset.moduleKey===key);if(key==="carta"){await loadCartaPage();return;}if(key==="catalogo"){await loadCatalogPage();return;}selectModule(module);renderTabs();await loadModule(module);if(key==="mesas"){const content=document.querySelector("#erpContent");content.innerHTML=renderRoom(cache.delivery.room);}},stop:stopGastroPulse};})();')});
  await page.evaluate(()=>window.qaERP.init());
  const open=key=>page.evaluate(key=>window.qaERP.open(key),key);
  const controls=selector=>page.locator(selector).first().evaluate(form=>Array.from(form.querySelectorAll('input:not([type=hidden]), select, textarea, button[type=submit], [data-pos-submit], [data-pos-product]')).map(e=>[e.tagName,e.name||'',e.type||'',e.getAttribute('data-pos-product')||'',e.required, e.textContent.trim().replace(/\s+/g,' ').slice(0,150)]));
  await open('pedidos');const originalOrder=await controls('[data-pos-form]');
  await open('sales');const originalSale=await controls('form[data-erp-form="sales"]');
  const logoPath=path.join(root,'icons','icon.svg');
  await page.addStyleTag({content:ownerStyle});await page.addScriptTag({content:shell});await page.waitForSelector('#msV1Dock',{state:'visible'});
  if(fs.existsSync(logoPath))await page.locator('#msV1Home img').evaluate((el,logo)=>el.src=logo,'data:image/svg+xml;base64,'+fs.readFileSync(logoPath).toString('base64'));
  // Contrast checks must pair the foreground with its real painted background.
  // A dark title alone previously passed even when the header had a dark gradient.
  const checkContrast=async(name)=>assert.deepEqual(await page.evaluate(()=>{
   const visible=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
   const rgb=c=>c.match(/[\d.]+/g)?.map(Number)||[];
   const luminance=c=>rgb(c).slice(0,3).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   const problems=[];
   for(const head of document.querySelectorAll('.page-view.active .page-heading,#licensedModulePanel:not([hidden]) .licensed-module-panel-heading')){
    if(!visible(head))continue;
    if(getComputedStyle(head).backgroundImage!=='none')problems.push('Legacy heading gradient: '+head.innerText.slice(0,60));
    for(const text of head.querySelectorAll('h1,h2,.page-subtitle,#licensedModuleTitle,#licensedModuleDescription')){
     if(!visible(text)||!text.textContent.trim())continue;
     let background='rgb(255,255,255)';
     for(let node=text;node;node=node.parentElement){const style=getComputedStyle(node),parts=rgb(style.backgroundColor);if(style.backgroundImage!=='none'){problems.push('Gradient behind '+text.textContent.slice(0,40));break;}if(parts.length===3||parts[3]===1){background=style.backgroundColor;break;}}
     const a=luminance(getComputedStyle(text).color),b=luminance(background),ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
     if(ratio<4.5)problems.push(text.textContent.slice(0,50)+' contrast '+ratio.toFixed(2));
    }
   }
   const kitchen=document.querySelector('[data-kitchen-board]');
   if(kitchen&&visible(kitchen))for(const e of kitchen.querySelectorAll('.badge')){
    const a=luminance(getComputedStyle(e).color),b=luminance(getComputedStyle(e).backgroundColor);
    if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5)problems.push('Kitchen status badge contrast');
    if(e.getBoundingClientRect().height<24)problems.push('Kitchen status badge too small');
   }
   for(const e of document.querySelectorAll('.ms-inventory-item .ms-stock-badge')){
    if(!visible(e))continue;const a=luminance(getComputedStyle(e).color),b=luminance(getComputedStyle(e).backgroundColor);
    if((Math.max(a,b)+.05)/(Math.min(a,b)+.05)<4.5)problems.push('Inventory stock badge contrast');
   }
   return problems;
  }),[],name);
  const capture=async(name,selector)=>{
   await page.locator(selector).first().waitFor({state:'visible'});
   const heading=page.locator('.page-view.active > .page-heading h1, #licensedModulePanel:not([hidden]) #licensedModuleTitle').first();
   if(await heading.isVisible())assert.equal(await heading.evaluate(e=>getComputedStyle(e).color),'rgb(255, 255, 255)','Heading contrast in '+name);assert.equal(await page.locator("#erpContent .alert-danger:visible").count(),0,"Unexpected module error "+name);
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>{if(theme==='dark')document.documentElement.dataset.mattsystemTheme='dark';else delete document.documentElement.dataset.mattsystemTheme;},theme);
    for(const width of [320,390,1440]){await page.setViewportSize({width,height:820});await page.waitForTimeout(60);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Overflow '+name+' at '+width+' '+theme);assert(await page.locator('#msV1Dock').isVisible());await checkContrast(name+' '+theme+' '+width);}
    if(photos&&theme==='dark'&&['07-cocina','04-ventas','18-barberia-agenda'].includes(name)){await page.setViewportSize({width:390,height:820});await page.locator('.page-content').evaluate(e=>e.scrollTop=0);await page.screenshot({path:path.join(photos,name+'-dark.png')});}
   }
   await page.evaluate(()=>delete document.documentElement.dataset.mattsystemTheme);
   await page.setViewportSize({width:390,height:820});await page.locator('.page-content').evaluate(e=>e.scrollTop=0);
   if(photos){fs.mkdirSync(photos,{recursive:true});await page.screenshot({path:path.join(photos,name+'.png')});}
  };
  const checkRecords=async(kind,expected)=>{
   const table=page.locator('table[data-ms-records="'+kind+'"]');
   await table.locator('tbody td[data-ms-label]').first().waitFor({state:'attached'});
   // History is intentionally collapsible, so open its existing disclosure before measuring.
   await table.evaluate(el=>{for(let parent=el.parentElement;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;});
   await table.waitFor({state:'visible'});
   assert.match(await table.locator('tbody').textContent(),expected);
   const check=()=>table.evaluate(el=>({display:getComputedStyle(el).display,rows:Array.from(el.tBodies[0].rows,r=>Array.from(r.cells,c=>({text:c.textContent.trim(),label:c.dataset.msLabel,overflow:c.scrollWidth-c.clientWidth}))),headers:Array.from(el.tHead.rows[0].cells,c=>c.textContent.trim()),overflow:el.scrollWidth-el.clientWidth}));
   for(const width of [320,390,1440]){
    await page.setViewportSize({width,height:820});await page.waitForTimeout(80);
    const result=await check();assert.equal(result.display,width<=600?'block':'table',kind+' '+width);
    assert(result.rows.every(r=>r.every((c,i)=>c.label===result.headers[i])),kind+' preserves labels');
    if(width<=600&&await table.isVisible())assert(result.overflow<=2&&result.rows.every(r=>r.every(c=>c.overflow<=2)),kind+' row overflow '+width+': '+JSON.stringify(result));
   }
   await page.setViewportSize({width:390,height:820});
  };
  await open('sales');assert.deepEqual(await controls('form[data-erp-form="sales"]'),originalSale,'Sales controls unchanged');const saleForm=page.locator('form[data-erp-form="sales"]').first();
  const history=page.locator('#erpContent details.ms-experience-details').filter({has:page.locator('h3',{hasText:'Historial de ventas'})});
  for(const level of ['simple','intermediate','complete']){
   await page.evaluate(level=>{document.body.dataset.msExperience=level;window.dispatchEvent(new CustomEvent('mattsystem:experience-changed',{detail:{level}}));},level);
   assert.equal(await history.evaluate(el=>el.open),level!=='simple');assert(await saleForm.isVisible());assert(await saleForm.locator('[name=paymentMethod]').isVisible());assert.deepEqual(await controls('form[data-erp-form="sales"]'),originalSale);
  }
  await page.evaluate(()=>{document.body.dataset.msExperience='intermediate';window.dispatchEvent(new CustomEvent('mattsystem:experience-changed',{detail:{level:'intermediate'}}));});
  await capture('04-ventas','form[data-erp-form="sales"]');
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:820});
   assert.equal(await page.locator('#licensedModulePanel .licensed-module-panel-heading .eyebrow').isVisible(),false,'Decorative label is removed');
   assert(await page.locator('#licensedModuleTitle').isVisible());
   assert(await page.locator('#licensedModuleDescription').isVisible());
   const request=page.locator('#licensedModuleContent #erpRequestModuleButton');
   if(await request.isVisible()){
    const row=await request.evaluate(b=>{const h=b.closest('.page-heading'),rect=h.getBoundingClientRect(),btn=b.getBoundingClientRect();return {background:getComputedStyle(h).backgroundColor,button:btn.height,height:rect.height,inside:btn.left>=rect.left-1&&btn.right<=rect.right+1};});
    assert.equal(row.background,'rgba(0, 0, 0, 0)','Module request must not paint a duplicate heading');
    assert(row.button>=44-0.01&&row.height<=row.button+12&&row.inside,'Module request stays compact and accessible '+JSON.stringify(row));
   }
   const close=page.getByRole('button',{name:'Cerrar apartado',exact:true});
   assert(await close.isVisible());assert((await close.boundingBox()).height>=44,'Close retains a touch target');
  }
  await page.setViewportSize({width:390,height:820});
  await open('cash');await capture('05-caja','form[data-erp-form="cash"]');await checkRecords('expenses',/Gasto ficticio/);await checkRecords('cash-movements',/Movimiento ficticio/);
  const cash=page.locator('form[data-erp-form=cash]');
  await cash.locator('[name=description]').fill('Borrador de movimiento');
  await page.evaluate(()=>{const state=window.qaOps;state.allowDiscard=false;document.querySelector('#erpBranchSelect').add(new Option('Otra sucursal ficticia','qa-other'));document.querySelector('#closeLicensedModule').addEventListener('click',()=>state.closed++);document.addEventListener('keydown',e=>{if(e.key==='Escape')state.closed++;});});
  await page.locator('#erpBranchSelect').selectOption('qa-other');
  assert.equal(await page.locator('#erpBranchSelect').inputValue(),'qa-branch');
  assert.equal(await cash.locator('[name=description]').inputValue(),'Borrador de movimiento');
  await page.locator('#closeLicensedModule').click();await page.keyboard.press('Escape');await page.locator('#msV1Home').click();
  assert.equal(await page.evaluate(()=>window.qaOps.closed),0);
  assert.equal(await cash.locator('[name=description]').inputValue(),'Borrador de movimiento');
  assert.equal(await page.evaluate(()=>window.qaOps.confirms.filter(x=>x.includes('cambios sin guardar')).length),4);
  // A deliberate reset clears the draft guard.
  await cash.evaluate(f=>f.reset());assert.equal(await page.evaluate(()=>window.MattsystemClientNavigationGuard()),true);
  await page.evaluate(()=>window.qaOps.allowDiscard=true);
  await open('pedidos');assert.deepEqual(await controls('[data-pos-form]'),originalOrder,'Order controls unchanged');await capture('06-caja-de-pedidos','[data-pos-panel]');
  await page.locator('.ms-pos-primary').click();const order=page.locator('[data-pos-form]');await order.locator('[data-pos-product="qa-product"]').click();await order.locator('[data-pos-review-open]').click();await order.locator('[name=recipientName]').fill('Cliente QA');
  assert.match(await order.locator('[data-pos-total]').textContent(),/18[.\s]?000/);await order.locator('[data-pos-submit]').click();
  await page.waitForFunction(()=>window.qaOps.orders.length===1&&window.qaOps.alerts.some(s=>s.includes('confirmado correctamente')));
  assert.equal(await page.evaluate(()=>window.qaOps.sales.length),0);
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST']]);
  // A busy cashier must remain usable with wide labels, mixed statuses and transfers.
  {
  await page.evaluate(()=>{
   const s=window.qaOps;s.orders[0].created_at=new Date(Date.now()-48*3600000).toISOString();s.orders.push(
    {...s.orders[0],id:'qa-pending',daily_order_number:'PED-QA-002',status:'pending',catalog_order:true,recipient_name:'Nombre de cliente excepcionalmente largo de prueba',address:'Dirección ficticia de entrega con referencia extensa',phone:'0981000000',requires_kitchen:true,total:12345678,subtotal:12340678,delivery_fee:5000,cashier_payment_choice:'Transferencia',items:[{quantity:3,description:'Producto de nombre extenso con ingredientes y observaciones de prueba',line_total:12340678}]},
    {...s.orders[0],id:'qa-ready',daily_order_number:'PED-QA-003',status:'ready',created_at:new Date().toISOString(),catalog_order:true,recipient_name:'Cliente de retiro QA',address:'Retiro en el local',cashier_payment_choice:'Transferencia'},
    {...s.orders[0],id:'qa-preparing',daily_order_number:'PED-QA-004',status:'preparing',catalog_paid:true,payment_method:'Efectivo'});
  });
  await open('pedidos');
  const board=page.locator('[data-gastro-cashier]');
  await board.locator('[data-cashier-card="qa-ready"]').waitFor();
  const firstAction=board.locator('[data-cashier-pos-slot] [data-pos-panel]');assert(await firstAction.isVisible());
  assert(await page.evaluate(()=>{const b=document.querySelector('[data-gastro-cashier]'),room=document.querySelector('[data-ms-room]');return !!(b.compareDocumentPosition(room)&Node.DOCUMENT_POSITION_FOLLOWING);}), 'New order and active orders precede tables');
  assert.equal(await board.locator('[data-cashier-card]:visible').count(),4);
  const pending=board.locator('[data-cashier-card="qa-pending"]'),ready=board.locator('[data-cashier-card="qa-ready"]');
  assert(await pending.locator('[data-cashier-detail]').evaluate(d=>d.open),'Pending order detail opens to review');
  assert.equal(await ready.locator('[data-cashier-detail]').evaluate(d=>d.open),false,'Ready card stays compact');
  assert(await ready.locator('[data-order-proof]').isVisible());assert(await ready.locator('[data-catalog-collect]').isVisible());
  assert.equal(await ready.locator('[data-catalog-payment]').inputValue(),'Transferencia');
  assert.equal(await board.locator('[data-cashier-card="qa-preparing"] [data-catalog-collect]').count(),0,'Paid orders cannot collect twice');
  await board.locator('[data-cashier-filter="delayed"]').click();
  assert.equal(await board.locator('[data-cashier-card]:visible').count(),3);assert(!await ready.isVisible());assert(await pending.isVisible());
  await board.locator('[data-cashier-filter="ready"]').click();
  assert.equal(await board.locator('[data-cashier-card]:visible').count(),1);assert(await ready.isVisible());assert(!await pending.isVisible());
  assert.equal(await board.locator('[data-cashier-filter="ready"]').getAttribute('aria-pressed'),'true');
  await ready.locator('[data-cashier-detail] summary').first().click();assert(await ready.locator('[data-cashier-detail]').evaluate(d=>d.open));
  await board.locator('[data-cashier-filter="all"]').click();assert.equal(await board.locator('[data-cashier-card]:visible').count(),4);
  // Active ticket opens in place; mobile print must use the top-level window and only the rendered receipt.
  await ready.locator('[data-print-order]').click();
  const ticket=page.locator('#msTicketDialog'),frame=page.frameLocator('#msTicketDialog iframe');
  await frame.locator('main').waitFor({state:'visible'});
  assert.match(await frame.locator('main').innerText(),/PED-QA-003/);
  await page.evaluate(()=>{window.qaNativePrint=0;window.print=()=>window.qaNativePrint++;});
  await frame.getByRole('button',{name:'Imprimir',exact:true}).click();
  assert.equal(await page.evaluate(()=>window.qaNativePrint),1);
  assert.match(await page.locator('#msOrderPrintHost').textContent(),/PED-QA-003/);
  assert.equal(await page.locator('#msOrderPrintHost button').count(),0);
  await page.emulateMedia({media:'print'});
  assert.equal(await page.evaluate(()=>[...document.body.children].filter(n=>getComputedStyle(n).display!=='none').map(n=>n.id).join(',')),'msOrderPrintHost');
  await page.emulateMedia({media:'screen'});
  await page.evaluate(()=>window.dispatchEvent(new Event('afterprint')));
  assert.equal(await page.locator('#msOrderPrintHost').count(),0);
  const pdf=page.waitForEvent('download');await frame.getByRole('button',{name:'Compartir o guardar PDF'}).click();assert.match((await pdf).suggestedFilename(),/\.pdf$/i);
  await ticket.getByRole('button',{name:'Cerrar'}).click();await ticket.waitFor({state:'detached'});

  for(const theme of ['light','dark']){
   await page.evaluate(theme=>{if(theme==='dark')document.documentElement.dataset.mattsystemTheme='dark';else delete document.documentElement.dataset.mattsystemTheme;},theme);
   for(const width of [320,390,600,768,1024,1440]){
    await page.setViewportSize({width,height:820});await page.waitForTimeout(80);
    const geometry=await board.evaluate(b=>{
     const errors=[];const bounds=e=>e.getBoundingClientRect();const valid=e=>e.getClientRects().length>0&&bounds(e).width>0&&bounds(e).height>0;
     const cards=[...b.querySelectorAll('[data-cashier-card]')].filter(valid);
     for(const c of cards){const cr=bounds(c);if(c.scrollWidth>c.clientWidth+2)errors.push('Card overflow '+c.dataset.cashierCard);
      const sections=[...c.children].filter(valid);for(let i=1;i<sections.length;i++)if(bounds(sections[i-1]).bottom>bounds(sections[i]).top+1)errors.push('Sections overlap '+c.dataset.cashierCard);
      for(const control of c.querySelectorAll('button,select,a.btn,details.ms-cashier-detail>summary'))if(valid(control)){const r=bounds(control);if(r.left<cr.left-1||r.right>cr.right+1||r.height<43)errors.push('Invalid control '+control.textContent.trim());}
     }
     for(let i=0;i<cards.length;i++)for(let j=i+1;j<cards.length;j++){const a=bounds(cards[i]),c=bounds(cards[j]);if(Math.min(a.right,c.right)-Math.max(a.left,c.left)>1&&Math.min(a.bottom,c.bottom)-Math.max(a.top,c.top)>1)errors.push('Cards overlap');}
     if(b.scrollWidth>b.clientWidth+2||document.documentElement.scrollWidth>innerWidth+1)errors.push('Workspace overflow');
     return errors;
    });
    assert.deepEqual(geometry,[],theme+' '+width+' cashier geometry');
   }
   if(photos){await page.setViewportSize({width:390,height:820});await board.locator('.ms-cashier-list-head').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(photos,'06-caja-pedidos-activos-'+theme+'.png')});}
  }
  await page.evaluate(()=>{delete document.documentElement.dataset.mattsystemTheme;window.qaOps.orders.splice(1);});
  await page.setViewportSize({width:390,height:820});
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST']],'Filters and details issue no writes');
  }
  await open('cocina');await capture('07-cocina','.ms-kitchen-order');const kitchen=await page.locator('#erpContent').innerText();assert.match(kitchen,/Sándwich de pollo/);assert(!/Gs\.|Registrar cobro/.test(kitchen));
  // Real operational screen: stage divider, readable items, and a full-size preparation control.
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:820});
   const geometry=await page.locator('[data-kitchen-board]').evaluate(board=>{
    const stage=board.querySelector('.row>section>.border'),title=stage.querySelector('div:first-child'),item=board.querySelector('.ms-kitchen-order ul li'),button=board.querySelector('[data-kitchen-order]');
    return {stageBorder:getComputedStyle(stage).borderTopWidth,stageDivider:getComputedStyle(title).borderInlineStartWidth,font:parseFloat(getComputedStyle(item).fontSize),button:button.getBoundingClientRect().height,overflow:board.scrollWidth-board.clientWidth};
   });
   assert.equal(geometry.stageBorder,'0px');assert.equal(geometry.stageDivider,'3px');assert(geometry.font>=15&&geometry.button>=44&&geometry.overflow<=1,'Kitchen layout '+width+': '+JSON.stringify(geometry));
  }
  await page.setViewportSize({width:390,height:820});

  await open('carta');await capture('08-carta','[data-carta-open]');
  await open('repartos');await capture('09-repartos','#erpContent');
  await open('inventory');await capture('10-inventario','#msInventoryProducts');await checkRecords('inventory',/QA-INV/);
  assert.equal(await page.locator('[data-stock-product]').first().getAttribute('data-stock-state'),'out');
  assert.match(await page.locator('[data-stock-product="qa-unlimited"]').textContent(),/Sin límite/);
  await page.locator('#msInventoryStockFilter').selectOption('attention');assert.equal(await page.locator('[data-stock-product]:visible').count(),2);
  await page.locator('#msInventorySearch').fill('Agotado');assert.equal(await page.locator('[data-stock-product]:visible').count(),1);
  await open('purchases');await capture('11-compras','form[data-erp-form="purchases"]');await checkRecords('purchases',/QA-COMPRA/);
  assert(await page.locator('[data-erp-cancel-purchase="qa-purchase"]').count());
  await open('customers');await capture('22-clientes','form[data-erp-form="customers"]');await checkRecords('contacts',/Cliente Ficticio/);
  await open('suppliers');await capture('23-proveedores','form[data-erp-form="suppliers"]');await checkRecords('contacts',/Proveedor ficticio/);
  await open('reports');await capture('24-informes','table[data-ms-records=reports]');await checkRecords('reports',/38[.\s]?000/);
  await open('branches');await capture('25-sucursales','form[data-erp-form="branches"]');await checkRecords('branches',/Sucursal QA/);
  assert.equal(await page.locator('[data-branch-edit="qa-branch"]').count(),1);
  // Native legacy page markup; seed fictional records without replacing forms or changing handlers.
  const legacyPage=async key=>page.evaluate(key=>{
   document.querySelector('#licensedModulePanel').hidden=true;
   document.querySelector('#licensedModulePanel').classList.remove('licensed-module-modal-open');
   document.body.classList.remove('licensed-module-modal-active');
   document.querySelectorAll('.page-view').forEach(v=>v.classList.toggle('active',v.id==='page-'+key));
   for(const el of document.querySelectorAll('#sidebar [data-page-link],#sidebar [data-client-module]')){const on=el.dataset.pageLink===key;el.classList.toggle('active',on);if(on)el.setAttribute('aria-current','page');else el.removeAttribute('aria-current');}
   window.dispatchEvent(new Event('panaderia:pagenavigate'));
  },key);
  await page.evaluate(()=>{
   const rows={employeesTableBody:['Empleado ficticio','Cajero','Gs. 100.000','Diario','Activo','<button class="btn btn-sm">Editar</button>'],employeePaymentsTableBody:['21/12/2026','Empleado ficticio','Jornal','Efectivo','Gs. 100.000','<button class="btn btn-sm">Ver</button>'],invoicesTableBody:['00001','Cliente ficticio','21/12/2026','Gs. 180.000','Pendiente','Gs. 180.000','<div class="table-actions"><button class="btn btn-sm">Ver</button></div>']};
   for(const [id,cells] of Object.entries(rows))document.getElementById(id).innerHTML='<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>';
   const row=document.querySelector('#invoicesTableBody tr').cloneNode(true);row.hidden=true;document.getElementById('invoicesTableBody').append(row);
   document.getElementById('notificationsList').innerHTML='<article class="panel settings-card"><h3>Aviso ficticio</h3><p>Mensaje de prueba del negocio.</p></article>';
  });
  await legacyPage('empleados');await capture('26-empleados','#employeesTableBody');await checkRecords('employees',/Empleado ficticio/);await checkRecords('employee-payments',/100[.\s]?000/);
  await legacyPage('notas');await capture('27-notas','#invoicesTableBody');await checkRecords('invoices',/00001/);assert.equal(await page.locator('#invoicesTableBody tr[hidden]').isVisible(),false);
  await legacyPage('configuracion');await capture('28-configuracion','#businessForm');
  assert.equal(await page.locator('#businessName').evaluate(el=>getComputedStyle(el).fontSize),'16px');
  // Settings keeps the original forms, permission-hidden controls and save paths.
  const settings=page.locator('#page-configuracion'),tabs=settings.getByRole('tab');
  assert.equal(await tabs.count(),4);
  assert.equal(await tabs.first().getAttribute('aria-selected'),'true');
  const writesBeforeSettings=await page.evaluate(()=>window.qaOps.writes.length);
  await page.evaluate(()=>{
   document.querySelector('#incomeCategoriesList').innerHTML='<div class="category-item"><i class="bi bi-tag"></i><span>Categoría de prueba con nombre muy largo</span><button type="button" class="mini-delete">×</button></div>';
   document.querySelector('#paymentMethodsList').innerHTML='<div class="payment-method-item"><i class="bi bi-credit-card"></i><span>Transferencia bancaria</span><button type="button" class="mini-delete">×</button></div>';
  });
  for(const width of [320,390,768,1440]){
   await page.setViewportSize({width,height:820});
   for(const theme of ['light','dark']){
    await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
    for(const [index,key] of ['business','categories','payments','preferences'].entries()){
     await tabs.nth(index).click();
     const panel=settings.locator('#settings-'+key);
     assert(await panel.isVisible(),key+' panel is visible');
     assert.equal(await tabs.nth(index).getAttribute('aria-selected'),'true');
     assert.equal(await settings.locator('[data-settings-panel].active').count(),1);
     assert(await settings.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'Settings panel overflow '+key+' '+width+' '+theme);
     assert((await tabs.nth(index).boundingBox()).height>=44,'Accessible tab target');
     if(key==='categories'||key==='payments')assert((await panel.locator('.mini-delete').first().boundingBox()).width>=44,'Accessible row action');
     if(key==='preferences'){
      assert(await panel.locator('#preferencesForm').isVisible());
      assert(await panel.locator('#notificationPreferencesForm').isVisible());
      assert(await panel.locator('#msAutomationSettings').isHidden(),'Owner-only automation remains hidden until authorised loader');
      assert(await panel.evaluate(e=>e.lastElementChild.id==='msAutomationSettings'),'Automation follows general and device preferences');
     }
    }
   }
  }
  await tabs.last().focus();await tabs.last().press('Home');
  assert.equal(await tabs.first().getAttribute('aria-selected'),'true');
  assert(await tabs.first().evaluate(e=>document.activeElement===e));
  assert.equal(await page.evaluate(()=>window.qaOps.writes.length),writesBeforeSettings,'Tab navigation must never save settings');
  await page.evaluate(()=>delete document.documentElement.dataset.mattsystemTheme);
  await page.setViewportSize({width:390,height:820});


  // All three languages translate controls, never IDs, typed content or customer names.
  const label=page.locator('label[for="businessName"]'),field=page.locator('#businessName');
  const previous=await field.inputValue();
  await field.evaluate(e=>e.value='Nombre propio QA');
  await page.setViewportSize({width:320,height:820});
  for(const [lang,expected,tab,status,noteHeader] of [
   ['en','Business name','Business details','All statuses','Note no.'],

   ['pt','Nome do negócio','Dados do negócio','Todos os status','N.º nota'],
   ['es','Nombre del negocio','Datos del negocio','Todos los estados','N.º NOTA']
  ]){
   await page.evaluate(lang=>{const choice=document.getElementById('msAccountLanguage');choice.value=lang;choice.dispatchEvent(new Event('change',{bubbles:true}));},lang);
   await page.waitForFunction(({expected,tab,status,noteHeader})=>document.querySelector('label[for="businessName"]').textContent.trim()===expected&&document.querySelector('[data-settings-tab=business]').textContent.trim()===tab&&document.querySelector('#msInvoiceStatusFilter option[value=all]').textContent.trim()===status&&document.querySelector('#invoicesTableBody td').dataset.msLabel===noteHeader,{expected,tab,status,noteHeader});
   assert.equal(await label.textContent().then(x=>x.trim()),expected);
   assert.equal(await field.inputValue(),'Nombre propio QA');
   assert.equal(await page.locator('#msInvoiceStatusFilter option[value=all]').getAttribute('value'),'all');
   assert.equal(await page.locator('#invoicesTableBody tr').first().locator('td').nth(1).textContent(),'Cliente ficticio');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Settings language overflow '+lang);
  }
  await field.evaluate((e,old)=>e.value=old,previous);
  await page.setViewportSize({width:390,height:820});
  await legacyPage('notificaciones');await capture('29-notificaciones','#notificationsList article');
  await open('mesas');await capture('12-mesas-y-reservas','#erpContent');
  assert.equal(await page.locator('[data-erp-form=room_booking][data-id=qa-booking] button').count(),2);
  await open('catalogo');
  // An empty catalog intentionally starts with the product-creation pane; open the overview explicitly.
  await page.locator('[data-catalog-step="overview"]').click();
  await capture('13-mi-catalogo-online','[data-catalog-pane="overview"]');
  assert.equal(await page.getByText('CONFIGURACIÓN COMERCIAL',{exact:true}).count(),0);
  const liveState=page.locator('[data-catalog-live-state]');assert.equal(await liveState.textContent(),'Pausado');assert(await liveState.evaluate(e=>e.classList.contains('bg-secondary')));
  for(const width of [320,390,1440]){
   await page.setViewportSize({width,height:820});
   const actions=page.locator('.ms-catalog-overview-actions .btn:visible');assert(await actions.count());
   for(const action of await actions.all())assert((await action.boundingBox()).height>=44,'Catalog actions retain touch targets');
  }
  await page.setViewportSize({width:390,height:820});
  await page.evaluate(()=>{window.PanaderiaAuth.user.businessConfig.industry='comercios_generales';for(const link of document.querySelectorAll('#sidebar [data-page-link]'))if(['cocina','pedidos','repartos','carta'].includes(link.dataset.pageLink)){link.hidden=true;link.setAttribute('aria-hidden','true');}});
  await open('sales');const sale=page.locator('form[data-erp-form="sales"]').first();assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);assert(await sale.locator('.ms-sale-sheet').isHidden(),'No empty row or border before selecting a product');assert(await sale.locator('[data-ms-sale-empty]').isVisible());const search=sale.locator('[data-ms-sale-search]');await search.fill('a');assert.equal(await sale.locator('[data-ms-sale-pick]').count(),2);await search.press('ArrowDown');assert(await sale.locator('[data-ms-sale-pick]').first().evaluate(el=>el===document.activeElement));await page.keyboard.press('ArrowDown');assert(await sale.locator('[data-ms-sale-pick]').nth(1).evaluate(el=>el===document.activeElement));await page.keyboard.press('Escape');assert(await search.evaluate(el=>el===document.activeElement));assert.equal(await search.inputValue(),'');assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);await search.fill('sandwich');await search.press('ArrowDown');assert(await sale.locator('[data-ms-sale-pick="qa-product"]').evaluate(el=>el===document.activeElement));const searchTheme=await page.evaluate(()=>document.documentElement.dataset.mattsystemTheme||'light');for(const theme of ['light','dark']){await page.evaluate(t=>document.documentElement.dataset.mattsystemTheme=t,theme);const colors=await sale.locator('.ms-sale-pick-plus').evaluate(el=>{const css=getComputedStyle(el),lum=s=>s.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0),a=lum(css.color),b=lum(css.backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);});assert(colors>=4.5,'Search add icon contrast '+theme);}await page.evaluate(t=>document.documentElement.dataset.mattsystemTheme=t,searchTheme);await page.keyboard.press('Enter');assert(await search.evaluate(el=>el===document.activeElement));assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);assert(await sale.locator('.ms-sale-sheet').isVisible());assert(await sale.locator('[data-ms-sale-empty]').isHidden());await sale.locator('[data-ms-sale-adjust="-1"]').click();assert(await sale.locator('.ms-sale-sheet').isHidden(),'Removing last selected product hides empty sheet');await search.fill('sandwich');await search.press('Enter');assert(await sale.locator('.ms-sale-sheet').isVisible());await sale.locator('[name=quantity]').fill('2');await sale.locator('[name=paymentMethod]').selectOption('Transferencia');
  assert.match(await sale.locator('[data-sale-total]').textContent(),/36[.\s]?000/);await capture('14-comercio-venta','form[data-erp-form="sales"]');await sale.locator('[data-sale-total]').scrollIntoViewIfNeeded();if(photos)await page.screenshot({path:path.join(photos,'15-comercio-total-y-pago.png')});
  await page.evaluate(()=>{window.qaOps.allowDiscard=false;window.qaOps.deferSale=true;});
  assert.equal(await page.evaluate(()=>window.MattsystemClientNavigationGuard()),false);
  await sale.locator('button[type=submit]:not([data-save-quote])').click();
  await page.waitForFunction(()=>typeof window.qaOps.releaseSale==='function');
  await page.locator('#msV1Home').click();await page.locator('#closeLicensedModule').click();
  assert.equal(await page.evaluate(()=>window.qaOps.closed),0);
  assert.equal(await page.evaluate(()=>window.qaOps.alerts.filter(x=>x.includes('Esperá a que termine')).length),2);
  await page.evaluate(()=>{window.qaOps.allowDiscard=true;window.qaOps.releaseSale();});
  await page.waitForFunction(()=>window.qaOps.sales.length===1);
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST'],['sales','POST']]);
  assert.equal(await page.evaluate(()=>window.qaOps.sales[0].total),36000);assert.equal(await page.evaluate(()=>window.qaOps.sales[0].payment_method),'Transferencia');
  const setSector=async(industry,role='admin')=>{
   await page.evaluate(({industry,role})=>{const u=window.PanaderiaAuth.user;u.businessConfig.industry=industry;u.role=role;u.permissions=role==='employee'?{'sales.view':true}:{};for(const el of document.querySelectorAll('#sidebar [data-page-link],#sidebar [data-client-module]')){const key=el.dataset.pageLink||el.dataset.clientModule;const visible=role==='employee'?['dashboard','sales','guia-uso'].includes(key):['dashboard','notificaciones','productos','modulos','catalogo','guia-uso','sales','cash','inventory','customers','suppliers','purchases','branches',...(industry==='panaderias'?['pedidos','production','recipes']:[])].includes(key);el.hidden=!visible;el.setAttribute('aria-hidden',String(!visible));}window.dispatchEvent(new Event('panaderia:authenticated'));},{industry,role});
   await page.waitForFunction(role=>!document.querySelector('#msV1DrawerNav [data-ms-v1-key=cocina],#msV1DrawerNav [data-ms-v1-key=repartos]')&&(role!=='employee'||!document.querySelector('#msV1Dock [data-ms-v1-key=cash]')),role);
  };
  await setSector('panaderias');await open('production');await capture('16-panaderia-produccion','form[data-erp-form=production]');assert.match(await page.locator('#erpContent').innerText(),/Pan casero/);
  await page.waitForFunction(()=>document.querySelector('#msV1Dock [data-ms-v1-key=pedidos]')?.textContent==='Encargos');
  await open('pedidos');await capture('17-panaderia-encargos','form[data-erp-form=delivery]');assert.match(await page.locator('#erpContent').innerText(),/Encargos de panadería/);assert.match(await page.locator('#erpContent').innerText(),/ENC-QA-001/);assert.equal(await page.locator('[data-pos-panel]').count(),0);
  for(const [industry,name,label,kind] of [['barberias_peluquerias','18-barberia-agenda','Agenda de turnos','visit'],['empresas_servicios','19-servicios-agenda','Agenda de servicios','visit'],['talleres_mecanicos','20-taller-ordenes','Órdenes de trabajo','job']]){
   await setSector(industry);await open('sales');await page.locator('.work-body [data-entry]').first().waitFor({state:'visible'});assert.match(await page.locator('.work-body').locator('..').locator('h3').textContent(),new RegExp(label));assert.equal(await page.locator('.work-body form[data-task=new][data-kind='+kind+']').count(),1);await capture(name,'.work-body [data-entry]');assert.equal(await page.locator('#licensedModuleTitle').textContent(),kind==='job'?'Órdenes de trabajo y ventas':'Agenda y ventas');assert.equal(await page.locator('#msV1Dock [data-ms-v1-key=cash]').textContent(),'Cobros');
  }
  await setSector('barberias_peluquerias','employee');await open('sales');await page.locator('.work-body [data-entry]').first().waitFor({state:'visible'});assert.equal(await page.locator('.work-body form[data-task=new]').count(),0);assert.equal(await page.locator('form[data-erp-form=sales]').count(),0);assert.equal(await page.locator('#msV1Dock [data-ms-v1-key=cash]').count(),0);await capture('21-barberia-empleado-limitado','.work-body [data-entry]');assert.equal(await page.locator('#msV1Dock [data-ms-v1-key=sales]').textContent(),'Agenda');
  assert.deepEqual(await page.evaluate(()=>window.qaOps.writes.map(w=>[w.module,w.method])),[['delivery','POST'],['sales','POST']]);
  // Named local tabs: real DOM handlers, simulated scoped server. No live transactions.
  await setSector('restaurantes');
  await page.evaluate(()=>{window.qaOps.namedEnabled=true;window.qaOps.allowDiscard=true;});
  await open('pedidos');
  const board=page.locator('[data-gastro-board]'),pos=page.locator('[data-pos-form]');
  await board.locator('[data-gastro-add=new]').click();
  assert.equal(await pos.locator('[name=gastroAccountId]').inputValue(),'new');
  assert(await pos.locator('[data-pos-menu] [name=recipientName]').isVisible());
  await pos.locator('[name=gastroAccountId]').selectOption('');
  assert(!await pos.locator('[name=recipientName]').isVisible());
  await pos.locator('[name=gastroAccountId]').selectOption('new');
  assert(await pos.locator('[data-pos-menu] [name=recipientName]').isVisible());
  assert.equal(await pos.locator('[name=recipientName]').count(),1);
  await pos.locator('[name=recipientName]').fill('Mario QA');
  assert.equal(await pos.locator('[name=roomTable]').isEnabled(),true);
  await pos.locator('[name=roomTable]').selectOption('3');
  await pos.locator('[data-pos-product=qa-product]').click();await pos.locator('[data-pos-review-open]').click();
  assert.equal(await pos.locator('[data-pos-review] [name=recipientName]').inputValue(),'Mario QA');
  await pos.locator('[data-pos-review-heading] [data-pos-back],.ms-pos-review-heading [data-pos-back]').click();
  assert.equal(await pos.locator('[data-pos-menu] [name=recipientName]').inputValue(),'Mario QA');
  await pos.locator('[data-pos-review-open]').click();
  assert.equal(await pos.locator('[name=paymentMethod]').isDisabled(),true);
  await pos.locator('[data-pos-submit]').click();await page.waitForFunction(()=>window.qaOps.accounts.length===1&&window.qaOps.alerts.some(a=>a.includes('Comanda 1 guardada')));
  const id=await page.evaluate(()=>window.qaOps.accounts[0].id);
  await board.locator('[data-gastro-add="'+id+'"]').click();
  assert.equal(await pos.locator('[data-pos-menu] [name=recipientName]').inputValue(),'Mario QA');
  assert.equal(await pos.locator('[name=recipientName]').evaluate(e=>e.readOnly),true);
  await pos.locator('[data-pos-product=qa-drink]').click();await pos.locator('[data-pos-review-open]').click();
  assert.equal(await pos.locator('[name=recipientName]').inputValue(),'Mario QA');assert.equal(await pos.locator('[name=roomTable]').inputValue(),'3');assert.equal(await pos.locator('[name=roomTable]').isDisabled(),true);assert.equal(await pos.locator('[name=recipientName]').evaluate(e=>e.readOnly),true);
  await pos.locator('[data-pos-submit]').click();await page.waitForFunction(()=>window.qaOps.accounts[0].roundCount===2&&window.qaOps.alerts.some(a=>a.includes('Comanda 2 guardada')));
  await board.locator('[data-gastro-detail="'+id+'"]').click();
  const account=page.locator('#msNamedAccountDialog');await account.locator('[data-gastro-collect]').waitFor({state:'visible'});
  assert.match(await account.innerText(),/23[.\s]?000/);assert.match(await account.innerText(),/Mario QA · Mesa 3/);assert.equal(await account.locator('[data-gastro-print-round]').count(),2);
  // Ticket previews must stay inside the active account instead of opening another tab.
  const ticketDialog=page.locator('#msTicketDialog'),ticketFrame=page.frameLocator('#msTicketDialog iframe'),accountUrl=page.url();
  let ticketPopups=0;const countTicketPopup=()=>ticketPopups++;page.on('popup',countTicketPopup);
  const openTicket=async button=>{await button.click();await ticketDialog.waitFor({state:'visible'});await ticketFrame.locator('main').waitFor({state:'visible'});return ticketFrame;};
  const closeTicket=async()=>{await ticketDialog.getByRole('button',{name:'Cerrar'}).click();await ticketDialog.waitFor({state:'detached'});assert.ok(await account.isVisible(),'Account must remain open after ticket');assert.equal(page.url(),accountUrl);assert.equal(ticketPopups,0);};
  const comanda=await openTicket(account.locator('[data-gastro-print-round]').first());
  await comanda.locator('main').waitFor({state:'visible'});assert.match(await comanda.locator('main').innerText(),/Comanda 1/);assert.match(await comanda.locator('main').innerText(),/Mesa 3/);assert.match(await comanda.locator('main').innerText(),/Sándwich de pollo/);assert(!/Gs\.|Agua mineral|Total de la cuenta/.test(await comanda.locator('main').innerText()));await closeTicket();
  await account.locator('[name=method]').selectOption('Transferencia');await account.locator('[data-gastro-collect] button').click();
  await account.getByText('Cuenta cerrada correctamente. Podés imprimirla.').waitFor();
  assert.equal(await account.locator('[data-gastro-collect]').count(),0);
  const bill=await openTicket(account.locator('[data-gastro-print]'));
  const receipt=await bill.locator('main').innerText();assert.match(receipt,/Total de la cuenta/);assert.match(receipt,/23[.\s]?000/);assert.match(receipt,/Transferencia/);assert.match(receipt,/Sándwich de pollo/);assert.match(receipt,/Agua mineral/);await closeTicket();
  const accountWrites=await page.evaluate(()=>window.qaOps.writes.slice(2));assert.deepEqual(accountWrites.map(w=>w.method),['POST','POST','PATCH']);assert.equal(accountWrites[2].body.total,23000);assert.equal(accountWrites[2].body.ids.length,2);assert.equal(accountWrites[2].body.confirmed,true);assert.equal(accountWrites[0].body.roomTable,3);assert.equal(accountWrites[1].body.roomTable,3);
  await account.getByText('Anular cobro completo').click();
  await account.locator('[data-gastro-reverse] [name=reason]').fill('QA cancelación completa');
  await account.locator('[data-gastro-reverse] [name=restock]').selectOption('false');
  await account.locator('[data-gastro-reverse] button').click();
  await account.getByText('Cuenta anulada correctamente.').waitFor();
  assert.equal(await account.locator('[data-gastro-reverse]').count(),0);
  const reversedBill=await openTicket(account.locator('[data-gastro-print]'));
  const reversedText=await reversedBill.locator('main').innerText();assert.match(reversedText,/Cuenta anulada/);assert.match(reversedText,/Cobro revertido/);assert.match(reversedText,/Sándwich de pollo/);assert.match(reversedText,/Agua mineral/);await closeTicket();page.off('popup',countTicketPopup);
  const reverseWrite=await page.evaluate(()=>window.qaOps.writes.at(-1));assert.equal(reverseWrite.body.action,'reverse');assert.equal(reverseWrite.body.total,23000);assert.equal(reverseWrite.body.restock,false);
  await account.locator('[data-gastro-close]').click();await board.getByText('Historial de cuentas').waitFor();
  // Mode TV: actual browser dialogs, full viewport fallback, shared kitchen updates
  // and server-scoped menu data. Accelerate only presentation/poll intervals in QA.
  await page.evaluate(()=>{
   const nativeTimeout=window.setTimeout,nativeInterval=window.setInterval;
   window.qaTvRestore=()=>{window.setTimeout=nativeTimeout;window.setInterval=nativeInterval;delete document.documentElement.requestFullscreen;};
   window.setTimeout=(fn,ms,...args)=>nativeTimeout(fn,ms===30000?700:ms,...args);
   window.setInterval=(fn,ms,...args)=>nativeInterval(fn,ms===12000?1200:ms===120000?6000:ms,...args);
   document.documentElement.requestFullscreen=()=>Promise.reject(Error('Fullscreen unavailable in test TV'));
  });
  await page.setViewportSize({width:1920,height:1080});await open('cocina');
  const kitchenTvButton=page.locator('#erpContent [data-kitchen-tv]');await kitchenTvButton.click();
  const tv=page.locator('#msTvDialog');await tv.waitFor({state:'visible'});assert.equal(await tv.getAttribute('data-tv-mode'),'kitchen');
  assert.equal(await tv.locator('#erpContent').count(),1);assert.equal(await page.locator('#erpContent').count(),1);
  assert.match(await tv.innerText(),/Sándwich de pollo/);assert(!/Gs\.|Registrar cobro|0000000/.test(await tv.innerText()));
  const tvGeometry=await tv.evaluate(el=>{const rect=el.getBoundingClientRect(),style=getComputedStyle(el);return {width:rect.width,height:rect.height,x:rect.x,y:rect.y,client:[el.clientWidth,el.clientHeight],viewport:[innerWidth,innerHeight],visual:[visualViewport.width,visualViewport.height],computed:[style.width,style.height,style.maxHeight,style.overflow,style.borderWidth,style.padding],font:parseFloat(getComputedStyle(el.querySelector('.ms-kitchen-order li')).fontSize),columns:getComputedStyle(el.querySelector('[data-kitchen-board]>.row')).gridTemplateColumns.split(' ').length};});
  assert(tvGeometry.x===0&&tvGeometry.y===0&&tvGeometry.width===tvGeometry.viewport[0]&&tvGeometry.height===tvGeometry.viewport[1],JSON.stringify(tvGeometry));assert.deepEqual(tvGeometry.client,tvGeometry.viewport,JSON.stringify(tvGeometry));assert(tvGeometry.font>=24&&tvGeometry.columns===3,JSON.stringify(tvGeometry));
  if(photos)await page.screenshot({path:path.join(photos,'27-cocina-modo-tv.png')});
  await tv.locator('[data-kitchen-order="qa-order-0"][data-kitchen-status=preparing]').click();await tv.locator('[data-kitchen-order="qa-order-0"][data-kitchen-status=ready]').waitFor({state:'visible'});
  await tv.locator('[data-kitchen-order="qa-order-0"][data-kitchen-status=ready]').click();await page.waitForFunction(()=>window.qaOps.orders[0].status==='ready');
  await page.evaluate(()=>window.qaOps.orders.push({id:'qa-tv-new',daily_order_number:'PED-TV-202',recipient_name:'TV nuevo',created_at:'2026-12-20T12:05:00Z',status:'confirmed',notes:'Sin cebolla',items:[{quantity:2,description:'Comanda nueva',unit_price:6000}]}));
  await tv.getByText('Comanda nueva').waitFor({state:'visible'});assert.match(await tv.innerText(),/Sin cebolla/);assert(!/Gs\.|6000/.test(await tv.innerText()));
  await tv.locator('[data-tv-exit]').click();await tv.waitFor({state:'detached'});assert.equal(await page.locator('#page-erp #erpContent').count(),1);
  // A read-only carta automatically rotates categories and remains read-only for a manager.
  await page.evaluate(()=>window.qaOps.tvCartaFixture=true);await open('carta');
  await page.locator('#cartaPageContent [data-carta-tv]').click();await tv.waitFor({state:'visible'});assert.equal(await tv.getAttribute('data-tv-mode'),'carta');
  assert.match(await tv.innerText(),/Restaurante QA/);assert.match(await tv.innerText(),/18[.\s]?000/);assert.equal(await tv.locator('[data-carta-order-product],[data-carta-create-order]').count(),0);
  if(photos)await page.screenshot({path:path.join(photos,'28-carta-modo-tv.png')});
  await tv.getByText('Jugo agotado').waitFor({state:'visible',timeout:5000});assert.match(await tv.innerText(),/Sin stock/);
  await tv.locator('[data-tv-pause]').click();const paused=await tv.locator('.ms-tv-menu-heading').innerText();await page.waitForTimeout(1500);assert.equal(await tv.locator('.ms-tv-menu-heading').innerText(),paused);
  await tv.locator('[data-tv-slide="1"]').click();assert.match(await tv.innerText(),/Pizza QA/);assert.match(await tv.innerText(),/25[.\s]?000/);assert.match(await tv.innerText(),/35[.\s]?000/);
  await page.keyboard.press('ArrowRight');assert.match(await tv.innerText(),/Sándwich de pollo/);
  await page.evaluate(()=>window.qaOps.tvPrice=21000);await tv.locator('[data-tv-refresh]').click();await tv.getByText(/21[.\s]?000/).waitFor();
  const writesBefore=await page.evaluate(()=>window.qaOps.writes.length);await page.setViewportSize({width:390,height:820});
  assert.equal(await tv.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);assert.equal(await tv.locator('[data-carta-order-product]').count(),0);
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));assert.match(await tv.locator('[data-tv-status]').innerText(),/Sin conexión/);
  await page.evaluate(()=>{window.qaOps.tvCartaError=503;});await tv.locator('[data-tv-refresh]').click();await tv.getByText('Carta sin actualizar · reintentando').waitFor();
  await page.evaluate(()=>{window.qaOps.tvCartaError=403;});await tv.locator('[data-tv-refresh]').click();await tv.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>window.qaOps.writes.length),writesBefore,'TV carta must not make writes');
  await page.evaluate(()=>{window.qaOps.tvCartaError=0;});await open('carta');await page.locator('#cartaPageContent [data-carta-tv]').click();await tv.waitFor({state:'visible'});await page.keyboard.press('Escape');await tv.waitFor({state:'detached'});
  await open('carta');await page.locator('#cartaPageContent [data-carta-tv]').click();await tv.waitFor({state:'visible'});await page.evaluate(()=>window.dispatchEvent(new Event('panaderia:logout')));await tv.waitFor({state:'detached'});
  await page.evaluate(()=>{window.qaTvRestore();window.qaOps.tvCartaFixture=false;});
  console.log('PASS TV mode: 1920×1080 kitchen full viewport, status actions and polling; carta rotation, pause, keyboard, prices, stock, mobile, network errors and logout.');
  await page.evaluate(()=>window.qaERP.stop());
  assert.deepEqual(errors,[]);console.log('PASS private ERP screens: 26 QA screens, 3 widths, light/dark heading and kitchen status contrast; original and redesigned form controls match; actual order and sales forms, synthetic transport; sector boards and limited employee; kitchen receives order without sale, commerce records one transfer sale.');
 }finally{await page.close();}
};
