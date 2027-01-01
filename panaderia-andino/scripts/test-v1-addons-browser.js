'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.join(__dirname,'..'),app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
const survey=app.slice(app.lastIndexOf('<script>',app.indexOf("const $=s=>document.querySelector(s),adminRoot=$('#msSatisfactionAdmin')"))+8,app.indexOf('</script>',app.indexOf("const $=s=>document.querySelector(s),adminRoot=$('#msSatisfactionAdmin')")));
const scanner=erp.slice(erp.indexOf('// PRODUCT_SCANNER_BEGIN'),erp.indexOf('// PRODUCT_SCANNER_END'));
const thermal=erp.slice(erp.indexOf('// THERMAL_PRINT_BEGIN'),erp.indexOf('// THERMAL_PRINT_END'));
const draw=erp.slice(erp.indexOf('  function drawOrderTicket('),erp.indexOf('  async function openOrderTicket('));
const secureContent=async(page,html)=>{await page.route('http://127.0.0.1:8383/',route=>route.fulfill({contentType:'text/html',body:html}));await page.goto('http://127.0.0.1:8383/')};
// Real browser video element and actual decoder, with a synthetic camera stream.
async function installCameraMock(page){
 const bits='00000000000000'+require('./scanner-test-fixtures').ean13('5901234123457')+'00000000000000';
 await page.route('http://127.0.0.1:8383/zxing-0.21.3.min.js',route=>route.fulfill({path:path.join(root,'zxing-0.21.3.min.js'),contentType:'application/javascript'}));
 await page.addStyleTag({content:fs.readFileSync(path.join(root,'workspace-theme.css'),'utf8')});
 await page.evaluate(bits=>{
  window.qaCamera={mode:'code',requests:[],tracks:[],resolve:null};
  function stream(blank){
   const portrait=window.qaCamera.mode==='portrait';
   const canvas=document.createElement('canvas');canvas.width=portrait?1080:bits.length*4;canvas.height=portrait?1920:240;
   const ctx=canvas.getContext('2d');
   const draw=()=>{ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);if(!blank){ctx.fillStyle='black';const step=portrait?2:4,x=(canvas.width-bits.length*step)/2,y=(canvas.height-(portrait?120:190))/2;for(let i=0;i<bits.length;i++)if(bits[i]==='1')ctx.fillRect(x+i*step,y,step,portrait?120:190);}};
   const media=canvas.captureStream(12),track=media.getVideoTracks()[0];window.qaCamera.tracks.push(track);
   draw();const interval=setInterval(()=>{if(track.readyState==='ended')clearInterval(interval);else draw();},65);return media;
  }
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{getUserMedia:constraints=>{
   window.qaCamera.requests.push(constraints);
   if(window.qaCamera.mode==='denied')return Promise.reject(new DOMException('denied','NotAllowedError'));
   if(window.qaCamera.mode==='pending')return new Promise(resolve=>{window.qaCamera.resolve=()=>resolve(stream(false));});
   return Promise.resolve(stream(window.qaCamera.mode==='blank'));
  }}});
 },bits);
 await page.addScriptTag({path:path.join(root,'barcode-camera.js')});
}
const markup='<main><section id="page-dashboard" class="active"><section id="msSatisfactionClient" hidden></section></section><section id="page-admin-notificaciones"><article id="msSatisfactionAdmin" hidden></article></section></main>';
(async()=>{
 const browser=await chromium.launch({headless:true,...((process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||process.env.CHROMIUM_PATH)?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 try{
  for(const width of [360,768,1280]){
   const page=await browser.newPage({viewport:{width,height:850}});
   await secureContent(page,markup);
   await page.evaluate(()=>{window.calls=[];window.responded=false;window.PanaderiaAuth={user:{id:'user1',businessId:'shop1',license:{valid:true,code:'qa'}},api:async(url,opt)=>{window.calls.push([url,opt.method]);if(opt.method==='POST'){window.responded=true;return {ok:true}}return {campaign:window.responded?null:{id:'campaign1',title:'Encuesta de prueba',question:'¿Cómo fue?',ends_at:'2027-01-01'}}}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user)});
   await page.addScriptTag({content:survey});
   await page.getByLabel('Valoración de 1 (muy insatisfecho) a 5 (muy satisfecho)').selectOption('5');
   await page.getByLabel('Comentario (opcional)').fill('Muy bien');
   await page.getByRole('button',{name:'Enviar respuesta'}).click();
   await page.getByText('Gracias por tu respuesta.').waitFor();
   await page.evaluate(()=>{document.querySelector('#page-dashboard').classList.remove('active');window.dispatchEvent(new CustomEvent('panaderia:pagenavigate'));document.querySelector('#page-dashboard').classList.add('active');window.dispatchEvent(new CustomEvent('panaderia:pagenavigate'))});
   await page.waitForFunction(()=>window.calls.filter(x=>x[1]==='GET').length===2);
   assert.equal(await page.getByRole('button',{name:'Enviar respuesta'}).count(),0);
   assert.equal(await page.locator('#msSatisfactionAdmin').isVisible(),false);
   assert.equal(await page.evaluate(()=>window.calls.filter(x=>x[1]==='POST').length),1);
   await page.close();
   console.log('Encuesta cliente '+width+'px: respuesta única y aislamiento visual');
  }
  const admin=await browser.newPage({viewport:{width:390,height:850}});
  await secureContent(admin,markup);
  await admin.evaluate(()=>{document.querySelector('#page-dashboard').classList.remove('active');document.querySelector('#page-admin-notificaciones').classList.add('active');window.sent=[];window.PanaderiaAuth={user:{id:'admin',isPlatformAdmin:true},api:async(url,opt)=>{if(opt.method==='POST'){window.sent.push(JSON.parse(opt.body));return {ok:true}}return {businesses:[{id:'shop1',name:'Negocio QA'}],campaigns:[]}}};window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user)});
  await admin.addScriptTag({content:survey});
  await admin.getByLabel('Negocio',{exact:true}).selectOption('shop1');
  await admin.getByRole('button',{name:'Programar encuesta'}).click();
  await admin.waitForFunction(()=>window.sent.length===1);
  assert.equal(await admin.evaluate(()=>window.sent[0].businessId),'shop1');
  assert.ok(await admin.evaluate(()=>Date.parse(window.sent[0].endsAt)>Date.parse(window.sent[0].startsAt)));
  assert.equal(await admin.locator('#msSatisfactionClient').isVisible(),false);
  await admin.close();console.log('Administrador: programación con destino y período');
  const page=await browser.newPage({viewport:{width:360,height:700}});
  await page.setContent('<form data-erp-form="sales"><div id="scan"></div><div id="erpSaleItems"><div class="erp-sale-item"><select name="productId"><option value="">Elegí</option><option value="p1">Producto</option></select><input name="quantity" type="number" value="1"></div></div><button type="submit">Registrar venta</button></form>');
  await page.addScriptTag({content:`const cache={sales:{scannerEnabled:true,products:[{id:'p1',sku:'00123',name:'Producto',active:true}]}};const currentModule='sales',canModule=()=>true,allowed=()=>true,user=()=>({role:'admin'});let calculations=0,submissions=0;const saleBreakdown=()=>calculations++;function saleItemRow(){return ''};document.addEventListener('submit',e=>{e.preventDefault();submissions++});`+scanner+`\ndocument.querySelector('#scan').innerHTML=scannerPanel(cache.sales);window.addonCounters=()=>({calculations,submissions});`});
  await page.locator('#msScanProductCode').fill('00123');await page.locator('#msScanProductCode').press('Enter');
  assert.equal(await page.locator('[name=productId]').inputValue(),'p1');assert.equal(await page.locator('[name=quantity]').inputValue(),'1');await page.locator('#msScanProductCode').fill('00123');await page.locator('#msScanProductCode').press('Enter');
  assert.equal(await page.locator('[name=quantity]').inputValue(),'2');assert.equal(await page.evaluate(()=>window.addonCounters().submissions),0);
  await page.close();console.log('Escáner: Enter agrega y acumula cantidad sin enviar venta');
  // Real browser form submission: a lost response must preserve the UUID,
  // including across reloading the page. No external API is contacted.
  const retryPage=await browser.newPage({viewport:{width:390,height:844}});
  const retryMarkup='<main><div data-online-sale-pending hidden></div><form data-erp-form="sales"><div class="erp-sale-item"><input name="productId"><input name="quantity" value="1"><input name="unitPrice" value="10000"></div><input name="consumerName"><input name="discount" value="0"><button type="submit">Registrar venta</button></form></main>';
  await secureContent(retryPage,retryMarkup);
  const extract=(a,b)=>{const i=erp.indexOf(a),j=erp.indexOf(b,i+1);assert(i>=0&&j>i);return erp.slice(i,j);};
  const retryFunctions=extract('  function pendingPrefix(){','  function bufferSale(payload){')+extract('  async function submitForm(event){',"  document.addEventListener('change',event=>{");
  const installRetry=async()=>retryPage.addScriptTag({content:`
    let cache={},currentModule='sales',activeBranchId='qa-branch';
    const user=()=>({id:'qa-user',businessId:'qa-shop'}),clientV1=()=>true,operationalProducts=()=>[{id:'p1',name:'Producto QA'}],saleBreakdown=()=>({paymentMethod:'Efectivo'}),loadModule=async()=>renderOnlineSalePending();
    window.calls=[];window.messages=[];window.mode='lost';window.confirmDifferent=true;window.alert=msg=>window.messages.push(msg);window.confirm=()=>window.confirmDifferent;
    const api=async (endpoint,method,payload)=>{window.calls.push(JSON.parse(JSON.stringify(payload)));if(payload.action==='verify_sale')return {saleId:payload.idempotencyKey,status:window.mode==='recovered'?'completed':'unconfirmed',saleNumber:'VTA-QA',total:10000};if(window.mode==='lost')throw Error('Conexión interrumpida');return {saleId:payload.idempotencyKey,saleNumber:'VTA-QA',duplicate:true};};
    `+retryFunctions+`
    renderOnlineSalePending();document.addEventListener('submit',submitForm);
  `});
  await installRetry();
  const retryForm=retryPage.locator('form'),submitRetry=async()=>{await retryForm.locator('[name=productId]').fill('p1');await retryForm.locator('[name=consumerName]').fill('Nombre QA privado');await retryForm.getByRole('button',{name:'Registrar venta'}).click();};
  await submitRetry();await retryPage.waitForFunction(()=>window.calls.length===1&&window.messages.length===1);
  const firstAttempt=await retryPage.evaluate(()=>window.calls[0].idempotencyKey);
  assert.match(firstAttempt,/^[0-9a-f-]{36}$/);assert.equal(await retryPage.locator('[data-online-sale-pending]').isVisible(),true);
  assert.equal(await retryPage.evaluate(()=>JSON.stringify(sessionStorage).includes('Nombre QA privado')),false);
  await retryPage.evaluate(()=>{window.confirmDifferent=false});
  await retryForm.locator('[name=quantity]').fill('2');await retryForm.getByRole('button',{name:'Registrar venta'}).click();
  await retryPage.waitForFunction(()=>!document.querySelector('form').dataset.submitting);
  assert.equal(await retryPage.evaluate(()=>window.calls.length),1);
  await retryForm.locator('[name=quantity]').fill('1');
  await retryPage.evaluate(()=>{window.mode='ok'});
  await submitRetry();await retryPage.waitForFunction(()=>window.calls.length===2&&window.messages.length===2);
  assert.equal(await retryPage.evaluate(()=>window.calls[1].idempotencyKey),firstAttempt);
  assert.equal(await retryPage.locator('[data-online-sale-pending]').isVisible(),false);
  await retryPage.evaluate(()=>{window.mode='lost'});
  await submitRetry();await retryPage.waitForFunction(()=>window.calls.length===3&&window.messages.length===3);
  const secondAttempt=await retryPage.evaluate(()=>window.calls[2].idempotencyKey);assert.notEqual(firstAttempt,secondAttempt);
  await retryPage.reload();await installRetry();
  assert.equal(await retryPage.locator('[data-online-sale-pending]').isVisible(),true);
  // A read-only check without a receipt retains the attempt.
  await retryPage.getByRole('button',{name:'Verificar'}).click();await retryPage.waitForFunction(()=>window.messages.length===1);
  assert.equal(await retryPage.locator('[data-online-sale-pending]').isVisible(),true);
  await retryPage.evaluate(()=>{window.mode='recovered'});
  await retryPage.getByRole('button',{name:'Verificar'}).click();await retryPage.waitForFunction(()=>window.messages.length===2);
  assert.equal(await retryPage.evaluate(()=>window.calls[1].idempotencyKey),secondAttempt);
  assert.equal(await retryPage.locator('[data-online-sale-pending]').isVisible(),false);
  assert.equal(await retryPage.evaluate(()=>window.calls.every(c=>c.action==='verify_sale')),true);
  await retryPage.close();console.log('Ventas: respuesta perdida, mismo UUID al reintentar, distinta venta tras confirmación, verificación tras recarga sin nuevo cobro');
  const offlinePage=await browser.newPage({viewport:{width:390,height:844}}),offlineErrors=[];
  offlinePage.on('pageerror',error=>offlineErrors.push(error.message));
  await secureContent(offlinePage,'<!doctype html><main id="erpContent"><article><div data-pending-sales hidden></div><form data-erp-form="sales"><input name="productId" value="qa-product"><input name="quantity" value="2"></form></article></main>');
  await offlinePage.addScriptTag({content:`
    let currentModule='sales',activeBranchId='qa-branch';
    const user=()=>({id:'qa-user',businessId:'qa-shop'}),erpScope=()=> 'qa-scope',allowed=()=>true,
      shiftClock={scope:'qa-scope',branchId:'qa-branch',open:{id:'qa-cash'}},clientDrafts=new WeakSet(),money=n=>'Gs. '+n;
    window.qaCalls=[];window.qaLoads=0;window.qaMode='fail';window.alert=()=>{};window.confirm=()=>true;
    const loadModule=async()=>{window.qaLoads++;};
    const api=async(module,method,p)=>{window.qaCalls.push(p.offline.id);if(window.qaMode==='fail')await new Promise((_,reject)=>{window.qaReject=()=>reject(Error('Conexión de prueba interrumpida'));});return {saleId:p.offline.id};};
    `+extract('  function pendingPrefix(){',"  window.addEventListener?.('online',()=>pendingSales")+`
    window.qaAdd=(price,time)=>{const before=new Set(Object.keys(localStorage));bufferSale({items:[{productId:'qa-product',description:'QA',quantity:1,unitPrice:price}],discount:0,paymentMethod:'Efectivo'});const key=Object.keys(localStorage).find(k=>!before.has(k)),p=JSON.parse(localStorage.getItem(key));p.offline.time=time;localStorage.setItem(key,JSON.stringify(p));return p.offline.id;};
    window.qaPrefix=pendingPrefix();window.qaSync=()=>pendingSales(true);
  `});
  const queuedIds=await offlinePage.evaluate(()=>[window.qaAdd(1000,1700000000000),window.qaAdd(2000,1700000001000),window.qaAdd(3000,1700000002000)]);
  await offlinePage.evaluate(()=>{window.qaRun=window.qaSync();});
  await offlinePage.waitForFunction(()=>typeof window.qaReject==='function');
  const queuePanel=offlinePage.locator('[data-pending-sales]'),queueRetry=queuePanel.getByRole('button',{name:'Sincronizar'});
  assert.equal(await queuePanel.locator('p').count(),3);assert.equal(await queueRetry.isDisabled(),true);
  await offlinePage.evaluate(async()=>{window.qaReject();await window.qaRun;});
  assert.equal(await queuePanel.locator('p').count(),3);assert.equal(await queueRetry.isEnabled(),true);
  assert.match(await queuePanel.locator('p').first().textContent(),/Conexión de prueba interrumpida/);
  assert.deepEqual(await offlinePage.evaluate(()=>window.qaCalls),[queuedIds[0]]);
  await offlinePage.evaluate(async()=>{window.qaMode='ok';await window.qaSync();});
  assert.match(await queuePanel.textContent(),/Se conservó la venta en curso/);
  assert.equal(await offlinePage.locator('[name=quantity]').inputValue(),'2');assert.equal(await offlinePage.evaluate(()=>window.qaLoads),0);
  assert.deepEqual(await offlinePage.evaluate(()=>window.qaCalls),[queuedIds[0],...queuedIds]);
  await offlinePage.evaluate(async()=>{window.qaAdd(4000,1700000003000);localStorage.setItem(window.qaPrefix+'damaged','{bad');await window.qaSync();});
  assert.match(await queuePanel.textContent(),/2 ventas pendientes/);assert.match(await queuePanel.textContent(),/1 venta no se puede leer/);
  assert.match(await queuePanel.textContent(),/Gs. 4000/);assert.equal(await queueRetry.isDisabled(),true);
  assert.equal(await offlinePage.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith(window.qaPrefix)).length),2);
  assert.deepEqual(await offlinePage.evaluate(()=>window.qaCalls),[queuedIds[0],...queuedIds]);assert.deepEqual(offlineErrors,[]);
  await offlinePage.close();console.log('PASS offline sales queue: complete list, chronological retry, current draft retained, unreadable record preserved without writes');
  const reversalPage=await browser.newPage({viewport:{width:390,height:844}});
  await secureContent(reversalPage,'<main id="history"></main>');
  await reversalPage.addScriptTag({content:`
    let currentModule='sales',cache={},activeBranchId='QA',permission=true;
    const user=()=>({role:'employee'}),allowed=k=>permission&&['sales.cancel','delivery.manage'].includes(k),erpScope=()=> 'qa-scope',esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),money=x=>'Gs. '+x;
    const record={id:'saleQA',sale_number:'PEDVTA-QA',order_income_managed:true,order_reversible:true,created_at:'2026-12-26T00:00:00Z',status:'completed',total:10000,payment_method:'Transferencia',items:[]};
    const orderCanBeCollected=o=>!o.room_table&&o.catalog_order===true,canOrderCollect=()=>true,orderPaymentMethod=o=>o.payment_method,orderPaymentDraft=new Map(),orderPaymentKey=id=>id;
    window.reversalCalls=[];window.reversalMode='conflict';window.alert=()=>{};
    const api=async (module,verb,payload)=>{window.reversalCalls.push({module,verb,payload});if(window.reversalMode==='conflict')throw Error('Revisá la caja de la sucursal.');record.status='cancelled';return {ok:true};};
    const loadModule=async()=>render();
    `+extract('  function saleHistoryCard(s,thermalEnabled=false){','  function renderSales(data){')+extract('  function orderPaymentControls(o,canWrite){','  async function saveOrderPaymentChoice(')+`
    function render(){document.querySelector('#history').innerHTML=saleHistoryCard(record,true);}
    window.renderWithPermission=v=>{permission=v;render();};
    render();document.addEventListener('click',e=>{const target=e.target.closest('[data-reverse-paid-order]');if(target)openPaidOrderReversal(target);});
    window.orderControls=()=>orderPaymentControls({id:'orderQA',catalog_order:true,catalog_paid:true,catalog_reversed:true,status:'cancelled',payment_method:'Transferencia',total:10000},true);
  `});
  await reversalPage.evaluate(()=>window.renderWithPermission(false));assert.equal(await reversalPage.locator('[data-reverse-paid-order]').count(),0);
  await reversalPage.evaluate(()=>window.renderWithPermission(true));
  await reversalPage.locator('#history summary').click();await reversalPage.getByRole('button',{name:'Revertir pedido'}).click();
  const cancellation=reversalPage.locator('#msPaidOrderReversal');await cancellation.waitFor({state:'visible'});
  assert.match(await cancellation.textContent(),/MATTSYSTEM no mueve dinero/);
  await cancellation.getByRole('button',{name:'Confirmar reversión'}).click();assert.equal(await reversalPage.evaluate(()=>window.reversalCalls.length),0);
  await cancellation.locator('[name=reason]').fill('Devolución verificada QA');await cancellation.locator('[name=stock][value=none]').check();await cancellation.locator('[name=confirmed]').check();
  await cancellation.getByRole('button',{name:'Confirmar reversión'}).click();await cancellation.getByText('Revisá la caja de la sucursal.').waitFor();
  assert.equal(await cancellation.isVisible(),true);
  await reversalPage.evaluate(()=>{window.reversalMode='ok'});
  await cancellation.getByRole('button',{name:'Confirmar reversión'}).click();await cancellation.waitFor({state:'detached'});
  assert.deepEqual(await reversalPage.evaluate(()=>window.reversalCalls[1]),{module:'sales',verb:'PATCH',payload:{action:'reverse_paid_order',id:'saleQA',total:10000,method:'Transferencia',reason:'Devolución verificada QA',restock:false,confirmed:true}});
  assert.equal(await reversalPage.locator('[data-reverse-paid-order]').count(),0);assert.equal(await reversalPage.getByText('Anulada',{exact:true}).count(),1);
  assert.match(await reversalPage.evaluate(()=>window.orderControls()),/Cobro revertido/);
  assert.doesNotMatch(await reversalPage.evaluate(()=>window.orderControls()),/data-catalog-collect|data-reverse-paid-order/);
  await reversalPage.close();console.log('Reversión: permisos, confirmación explícita, motivo, opción de stock y estado de cobro revertido');
  const compact=await browser.newPage({viewport:{width:390,height:844}});
  await compact.setContent('<!doctype html><html><head><style>*{box-sizing:border-box}body{margin:0;padding:10px;font:15px system-ui}button,select,input{font:inherit;max-width:100%}.row{display:flex;flex-wrap:wrap;gap:7px}.col-12{width:100%}.form-select,.form-control{width:100%}[hidden]{display:none!important}</style></head><body data-ms-client-session="true"><main class="page-content" id="qaSales"></main></body></html>');
  await compact.addStyleTag({content:fs.readFileSync(path.join(root,'workspace-theme.css'),'utf8')});
  const block=(a,b)=>{const i=erp.indexOf(a),j=erp.indexOf(b,i+1);assert(i>=0&&j>i);return erp.slice(i,j);};
  const compactSource=block('  function operationalProducts(){','  function purchaseItemRow(){')+block('  function money(value){','  function renderProducts(data)')+block('  function salePaymentFields(){','  function quoteCards(')+block('  function saleHistoryCard(s,thermalEnabled=false){','  function renderInventory(data){');
  const change=block(`    const select=event.target.closest('.erp-line-item select[name="productId"]');`,'  });');
  await compact.addScriptTag({content:
   `const cache={sales:{scannerEnabled:true,products:[{id:'p1',sku:'00123',name:'Bebida Nos',stock:10,sale_price:6000,active:true},{id:'p2',sku:'00555',name:'Otro producto con nombre largo',stock:20,sale_price:8000,active:true}],sales:[]}},currentModule='sales',canModule=()=>true,allowed=k=>k==='sales.create'||(k==='sales.price_override'&&window.qaPriceOverride===true)||(k==='sales.cancel'&&window.qaCancel===true),canRead=()=>true,user=()=>({role:'employee'}),esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),customerOptions=()=>'<option value="">Consumidor final</option><option value="qa-client">Cliente con ficha</option>',quoteCards=()=>'',commissionPanel=()=>'';`+scanner+compactSource+
   "\ndocument.addEventListener('change',event=>{"+change+"});"+
   `document.getElementById('qaSales').innerHTML=renderSales(cache.sales);const form=document.querySelector('form[data-erp-form="sales"]');for(const ev of ['input','change','click'])form.addEventListener(ev,refreshSale);saleBreakdown(form);
   window.saleSubmits=0;form.addEventListener('submit',event=>{event.preventDefault();window.saleSubmits++;});`});
  const sale=compact.locator('form[data-erp-form="sales"]'),row=sale.locator('.erp-sale-item').first();
  assert.equal(await row.locator('[data-ms-sale-adjust="1"]').isEnabled(),false);
  await sale.locator('[name=consumerName]').fill('Cliente ocasional');
  assert.equal(await sale.locator('[name=consumerName]').inputValue(),'Cliente ocasional');
  await sale.locator('.ms-sale-options summary').click();
  await sale.locator('[name=customerId]').selectOption('qa-client');
  assert.equal(await sale.locator('[name=consumerName]').isEnabled(),false);
  assert.equal(await sale.locator('[name=consumerName]').inputValue(),'');
  await sale.locator('[name=customerId]').selectOption('');
  assert.equal(await sale.locator('[name=consumerName]').isEnabled(),true);
  await sale.locator('.ms-sale-options summary').click();
  await compact.evaluate(()=>{window.qaCancel=true;document.querySelector('.ms-history-list').innerHTML=saleHistoryCard({id:'saleqa',sale_number:'WEBVTA-EXAMPLE-LONG-REFERENCE-123456789',created_at:new Date().toISOString(),status:'completed',customer_name:'María de prueba',total:14000,payment_method:'Efectivo',items:[{quantity:2,description:'Bebida',unit_price:7000,line_total:14000}]});});
  const history=compact.locator('[data-sale-history-card]');
  assert.match(await history.locator('summary').textContent(),/María de prueba.*14[.,]000/);
  assert.equal(await history.locator('.ms-history-reference').isVisible(),false);
  await history.locator('summary').click();
  assert.match(await history.locator('.ms-history-reference').textContent(),/WEBVTA-EXAMPLE-LONG/);
  assert.equal(await history.locator('[data-erp-cancel-sale]').count(),0,'A paid catalog order cannot use the generic cancellation');
  assert.match(await history.locator('.ms-sale-history-body').textContent(),/requiere reversión/);
  await history.locator('summary').click();
  await compact.evaluate(()=>{document.querySelector('.ms-history-list').innerHTML=saleHistoryCard({id:'counterqa',sale_number:'VTA-QA',created_at:new Date().toISOString(),status:'completed',total:6000,payment_method:'Efectivo',items:[]});});
  await history.locator('summary').click();
  assert.equal(await history.locator('[data-erp-cancel-sale="counterqa"]').isVisible(),true);
  await history.locator('summary').click();

  assert.equal(await sale.locator('[data-ms-sale-pick]').count(),0,'No product list before typing');
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);
  await sale.locator('[data-ms-sale-search]').fill('   ');
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);
  await sale.locator('[data-ms-sale-search]').fill('inexistente');
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),true);
  assert.match(await sale.locator('[data-ms-sale-pick-list]').textContent(),/No se encontraron/);
  await sale.locator('[data-ms-sale-search]').fill('Bebida');
  await sale.locator('[data-ms-sale-search]').press('Escape');
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);

  await sale.locator('[data-ms-sale-search]').fill('Bebida');await sale.locator('#msScanProductCode').fill('00123');await sale.locator('#msScanProductCode').press('Enter');
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);assert.equal(await sale.locator('[data-ms-sale-search]').inputValue(),'');
  assert.equal(await row.locator('[name=productId]').inputValue(),'p1');assert.match(await row.locator('[data-ms-sale-price]').textContent(),/6[.,]000/);
  assert(!/stock/i.test(await row.textContent()),'Checkout must not display real stock');
  await row.locator('[data-ms-sale-adjust="1"]').click();assert.equal(await row.locator('[name=quantity]').inputValue(),'2');
  assert.match(await sale.locator('[data-sale-total]').textContent(),/12[.,]000/);
  assert.match(await row.locator('[data-ms-sale-line-total]').textContent(),/12[.,]000/);
  assert.deepEqual(await sale.locator('[data-ms-sale-sheet-head] span').allTextContents(),['Cant.','Descripción','Precio','Total']);
  await sale.locator('#msScanProductCode').fill('00123');await sale.locator('#msScanProductCode').press('Enter');
  assert.equal(await row.locator('[name=quantity]').inputValue(),'3');
  assert.match(await row.locator('[data-ms-sale-line-total]').textContent(),/18[.,]000/);
  const quantity=row.locator('[name=quantity]');
  await quantity.fill('1.234');
  assert.equal(await quantity.evaluate(el=>el.validity.stepMismatch),true);
  await row.locator('[data-ms-sale-adjust="1"]').click();assert.equal(await quantity.inputValue(),'1.234');
  await sale.locator('#msScanProductCode').fill('00123');await sale.locator('#msScanProductCode').press('Enter');
  assert.match(await sale.locator('[data-ms-scan-status]').textContent(),/cantidad/i);
  assert.equal(await quantity.inputValue(),'1.234');
  await sale.locator('[data-ms-sale-search]').fill('Bebida');await sale.locator('[data-ms-sale-pick="p1"]').click();
  assert.match(await sale.locator('[data-ms-sale-pick-status]').textContent(),/cantidad/i);assert.equal(await quantity.inputValue(),'1.234');
  await sale.locator('[data-ms-sale-search]').press('Escape');
  await quantity.fill('1.25');await row.locator('[data-ms-sale-adjust="1"]').click();assert.equal(await quantity.inputValue(),'2.25');
  await quantity.fill('3');
  await row.locator('[data-ms-sale-adjust="-1"]').click();assert.equal(await row.locator('[name=quantity]').inputValue(),'2');
  await sale.locator('[data-ms-sale-search]').fill('nombre largo');assert.equal(await sale.locator('[data-ms-sale-pick]').count(),1);await sale.locator('[data-ms-sale-pick="p2"]').click();
  assert.equal(await sale.locator('[data-ms-sale-pick-list]').isVisible(),false);assert.equal(await sale.locator('[data-ms-sale-search]').inputValue(),'');
  assert.match(await sale.locator('[data-sale-total]').textContent(),/20[.,]000/);
  for(const width of [320,360,390,768,1280]){
   await compact.setViewportSize({width,height:844});
   const layout=await sale.evaluate(f=>({overflow:document.documentElement.scrollWidth,heights:[...f.querySelectorAll('.ms-sale-line')].map(r=>r.getBoundingClientRect().height),scanner:[...f.querySelectorAll('.ms-scan-controls>*')].map(e=>e.getBoundingClientRect().top),overflowElements:[...document.querySelectorAll('body *')].filter(el=>el.getBoundingClientRect().right>innerWidth+2&&!el.closest('.table-responsive')).slice(0,8).map(el=>[el.tagName,el.className,Math.round(el.getBoundingClientRect().right)])}));
   assert(layout.overflow<=width+2&&layout.heights.every(h=>h<=100),'Compact checkout overflow or excessive row height '+width+' '+JSON.stringify(layout));
   assert(Math.max(...layout.scanner)-Math.min(...layout.scanner)<=3,'Scanner should fit one row '+width);
   for(const theme of ['light','dark']){
    await compact.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
    const quantities=await sale.locator('.ms-sale-quantity').evaluateAll(groups=>groups.filter(g=>g.getBoundingClientRect().width>0).map(g=>{
     const [minus,input,plus]=Array.from(g.children).map(el=>el.getBoundingClientRect());
     const box=g.getBoundingClientRect(),row=g.closest('.ms-sale-line').getBoundingClientRect();
     return {centers:[minus,input,plus].map(r=>r.top+r.height/2),heights:[minus,input,plus].map(r=>r.height),ordered:minus.right<=input.left+1&&input.right<=plus.left+1,inside:minus.left>=box.left-1&&plus.right<=box.right+1&&box.right<=row.right+1};
    }));
    assert(quantities.length===2,'Expected two visible steppers');
    const contrast=await sale.locator('.ms-sale-product-name').first().evaluate(el=>{
     const lum=c=>c.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
     const a=lum(getComputedStyle(el).color),b=lum(getComputedStyle(el.closest('.ms-sale-line')).backgroundColor);return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    });
    assert(contrast>=4.5,'Readable product name '+theme+' '+width);
    for(const q of quantities){
     assert(Math.max(...q.centers)-Math.min(...q.centers)<=2&&q.ordered&&q.inside,'Horizontal quantity control '+width+' '+theme+' '+JSON.stringify(q));
     assert(q.heights.every(h=>h>=40),'Quantity targets must remain usable '+width+' '+theme);
    }
   }
  }
  await sale.locator('.erp-sale-item').last().locator('[data-ms-sale-adjust="-1"]').click();assert.equal(await sale.locator('.erp-sale-item').count(),1);
  await row.locator('[data-ms-sale-adjust="-1"]').click();await row.locator('[data-ms-sale-adjust="-1"]').click();assert.equal(await row.locator('[name=productId]').inputValue(),'');
  assert.equal(await compact.evaluate(()=>window.saleSubmits),0);
  // With the scanner off, product tap and search remain available independently.
  await compact.evaluate(()=>{cache.sales.scannerEnabled=false;document.getElementById('qaSales').innerHTML=renderSales(cache.sales);saleBreakdown(document.querySelector('form[data-erp-form="sales"]'));});
  assert.equal(await sale.locator('#msScanProductCode').count(),0);
  await sale.locator('[data-ms-sale-search]').fill('Bebida');await sale.locator('[data-ms-sale-pick="p1"]').click();await sale.locator('[data-ms-sale-search]').fill('Bebida');await sale.locator('[data-ms-sale-search]').press('Enter');
  assert.equal(await row.locator('[name=quantity]').inputValue(),'2');
  assert.match(await sale.locator('[data-sale-total]').textContent(),/12[.,]000/);
  assert.equal(await sale.locator('[data-ms-sale-item-count]').textContent(),'1 producto');
  assert.equal(await sale.locator('[data-ms-sale-name]').textContent(),'Bebida Nos');
  await compact.evaluate(()=>{cache.sales.scannerEnabled=true;document.getElementById('qaSales').innerHTML=renderSales(cache.sales);saleBreakdown(document.querySelector('form[data-erp-form="sales"]'));});
  await sale.locator('.ms-compact-scanner summary').click();assert.equal(await sale.locator('#msScanProductCode').isVisible(),false);
  await sale.locator('[data-ms-sale-search]').fill('nombre largo');await sale.locator('[data-ms-sale-pick="p2"]').click();assert.match(await sale.locator('[data-sale-total]').textContent(),/8[.,]000/);
  await sale.locator('.ms-compact-scanner summary').click();assert.equal(await sale.locator('#msScanProductCode').isVisible(),true);
  await sale.locator('#msScanProductCode').fill('00555');await sale.locator('#msScanProductCode').press('Enter');
  assert.equal(await row.locator('[name=quantity]').inputValue(),'2');assert.equal(await sale.locator('.erp-sale-item').count(),1);
  // Price override, when authorized, is reachable by tapping the formatted price, not a permanent input.
  await compact.setViewportSize({width:320,height:844});
  await compact.evaluate(()=>{window.qaPriceOverride=true;document.documentElement.dataset.mattsystemTheme='dark';document.getElementById('qaSales').innerHTML=renderSales(cache.sales);saleBreakdown(document.querySelector('form[data-erp-form="sales"]'));});
  await sale.locator('[data-ms-sale-search]').fill('Bebida');await sale.locator('[data-ms-sale-pick="p1"]').click();
  const priceButton=row.locator('[data-ms-sale-price-toggle]'),priceEditor=row.locator('[data-ms-sale-price-input]');
  assert.equal(await priceEditor.isVisible(),false);assert.match(await priceButton.textContent(),/6[.,]000/);
  await priceButton.click();assert.equal(await priceEditor.isVisible(),true);
  await priceEditor.fill('7500');await priceEditor.press('Enter');
  assert.equal(await priceEditor.isVisible(),false);assert.match(await priceButton.textContent(),/7[.,]500/);assert.match(await sale.locator('[data-sale-total]').textContent(),/7[.,]500/);
  await priceButton.click();await priceEditor.fill('');await priceEditor.press('Escape');
  assert.equal(await priceEditor.isVisible(),false);assert.equal(await priceEditor.inputValue(),'7500');
  assert.equal(await compact.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
  await compact.close();console.log('Ventas compactas: lista solo durante búsqueda, selección directa y escáner, precio editable bajo permiso, total y cinco tamaños de pantalla');
  const preview=await browser.newPage({viewport:{width:360,height:800}});
  await preview.setContent('<!doctype html><html><body><main id="erpContent"></main></body></html>');
  await preview.addStyleTag({content:fs.readFileSync(path.join(root,'workspace-theme.css'),'utf8')});
  await preview.addScriptTag({content:`const cache={sales:{thermalPrinting:{enabled:true,canManage:true,whiteLabel:false,settings:{widthMm:80,marginMm:3,template:'standard',destination:'Caja',branding:{name:'Negocio QA',footer:'Gracias'}}}}};const currentModule='sales',canModule=()=>true,user=()=>({role:'admin',businessName:'Negocio QA'}),esc=v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');`+thermal+draw+`document.querySelector('#erpContent').innerHTML=thermalPanel(cache.sales,'sales');`});
  await preview.locator('.ms-thermal-panel summary').click();
  const paper=preview.locator('.ms-ticket-paper');
  await paper.waitFor();assert.match(await paper.textContent(),/Negocio QA.*17[.\s]000/s);assert.match(await paper.textContent(),/Generado con MATTSYSTEM/);
  await preview.locator('[name=widthMm]').fill('58');await preview.locator('[name=template]').selectOption('compact');
  assert.equal(await paper.evaluate(el=>el.style.getPropertyValue('--ms-paper-width')),'58mm');assert.equal(await paper.evaluate(el=>el.classList.contains('is-compact')),true);
  await preview.locator('[name=marginMm]').fill('11');assert.equal(await paper.count(),0);
  await preview.locator('[name=marginMm]').fill('2');await paper.waitFor();assert.equal(await paper.evaluate(el=>el.style.getPropertyValue('--ms-paper-margin')),'2mm');
  for(const width of [320,390,1280]){await preview.setViewportSize({width,height:800});assert(await preview.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));}
  await preview.close();console.log('Vista previa térmica integrada: ancho, margen, plantilla y firma en el mismo render de ticket');
  const camera=await browser.newPage({viewport:{width:360,height:740}});
  await secureContent(camera,'<form data-erp-form="sales"><div id="scan"></div><div id="erpSaleItems"><div class="erp-sale-item"><select name="productId"><option value="">Elegí</option><option value="p1">Producto cámara</option></select><input name="quantity" type="number" value="1"></div></div><button type="submit">Registrar venta</button></form>');
  await installCameraMock(camera);
  await camera.addScriptTag({content:`const cache={sales:{scannerEnabled:true,products:[{id:'p1',sku:'5901234123457',name:'Producto cámara',active:true}]}};const currentModule='sales',canModule=()=>true,allowed=()=>window.qaSell!==false,user=()=>({role:'employee'}),erpScope=()=>window.qaScope||'shop1';let activeBranchId='main',calculations=0,submissions=0;const saleBreakdown=()=>calculations++;function saleItemRow(){return ''};document.addEventListener('submit',e=>{e.preventDefault();submissions++});`+scanner+`
document.querySelector('#scan').innerHTML=scannerPanel(cache.sales);window.cameraCounters=()=>({calculations,submissions});`});
  assert.equal(await camera.evaluate(()=>window.ZXing===undefined),true,'Library is loaded only on demand');
  const cameraButton=camera.locator('[data-ms-scan-camera]');
  await cameraButton.click();await camera.getByText('Producto cámara agregado a la venta.',{exact:false}).waitFor();
  assert.equal(await camera.locator('[name=productId]').inputValue(),'p1');assert.equal(await camera.locator('[name=quantity]').inputValue(),'1');
  assert.equal(await camera.evaluate(()=>window.qaCamera.tracks[0].readyState),'ended');
  assert.deepEqual(await camera.evaluate(()=>window.qaCamera.requests[0]),{audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1920},height:{ideal:1080}}});
  assert.equal(await camera.evaluate(()=>typeof window.ZXing.MultiFormatReader),'function');
  assert.equal(await camera.locator('.ms-barcode-camera').count(),0);
  await camera.evaluate(()=>window.qaCamera.mode='blank');await cameraButton.click();await camera.getByText('Centrá el código de barras dentro de la guía.').waitFor();
  assert.ok(await camera.locator('.ms-barcode-camera').evaluate(d=>d.getBoundingClientRect().width<=innerWidth));
  await camera.getByRole('button',{name:'Cerrar cámara'}).click();assert.equal(await camera.evaluate(()=>window.qaCamera.tracks[1].readyState),'ended');
  await camera.evaluate(()=>window.qaCamera.mode='pending');await cameraButton.click();await camera.locator('.ms-barcode-camera').waitFor();
  await camera.evaluate(()=>{window.qaScope='shop2';window.dispatchEvent(new CustomEvent('panaderia:branch-changed'));window.qaCamera.resolve();});
  await camera.waitForFunction(()=>window.qaCamera.tracks[2]?.readyState==='ended');assert.equal(await camera.locator('.ms-barcode-camera').count(),0);
  await camera.evaluate(()=>window.qaCamera.mode='denied');await cameraButton.click();await camera.getByText('Permiso de cámara denegado.',{exact:false}).waitFor();
  await camera.locator('#msScanProductCode').fill('5901234123457');await camera.locator('#msScanProductCode').press('Enter');
  assert.equal(await camera.locator('[name=quantity]').inputValue(),'2');
  await camera.evaluate(()=>window.qaSell=false);await cameraButton.click();assert.equal(await camera.evaluate(()=>window.qaCamera.requests.length),4);
  assert.deepEqual(await camera.evaluate(()=>window.cameraCounters()),{calculations:2,submissions:0});
  await camera.evaluate(()=>{window.qaSell=true;window.qaCamera.mode='portrait';});
  await cameraButton.click();
  await camera.waitForFunction(()=>document.querySelector('[name=quantity]').value==='3');
  assert.equal(await camera.evaluate(()=>window.qaCamera.tracks.at(-1).readyState),'ended');
  await camera.evaluate(()=>{cache.sales.products=[];window.qaCamera.mode='portrait';});
  await cameraButton.click();
  await camera.getByText('Código leído: 5901234123457. Producto no registrado.',{exact:false}).waitFor();
  assert.equal(await camera.locator('#msScanProductCode').inputValue(),'5901234123457');
  assert.equal(await camera.locator('[name=quantity]').inputValue(),'3');
  await camera.close();console.log('Cámara: decodificación real desde vídeo sintético, permiso denegado, cierre, cambio de negocio, habilitación y venta sin enviar');

  const print=await browser.newPage({viewport:{width:360,height:800}});
  await print.setContent('<html><head></head><body></body></html>');
  await print.addScriptTag({content:thermal+draw+`\ndrawOrderTicket(document,{businessName:'Negocio de prueba',number:'PED-0001',client:'Cliente privado',fulfillment:'Local',state:'Confirmado',items:[{quantity:2,description:'Pizza',total:'Gs. 10000'}],total:'Gs. 10000',paid:true,method:'Efectivo'},{widthMm:58,marginMm:3,template:'kitchen',destination:'Cocina'});`});
  assert.ok(await print.getByText('Destino: Cocina').isVisible());assert.ok(await print.getByText('2 × Pizza').isVisible());assert.equal(await print.getByText('Gs. 10000').count(),0);assert.equal(await print.getByText('Cliente privado').count(),0);assert.ok(await print.getByText('Comanda de cocina · No es comprobante fiscal').isVisible());await print.close();
  for(const width of [320,390,768]){
   const mobile=await browser.newPage({viewport:{width,height:820},isMobile:true,hasTouch:true,acceptDownloads:true});
   await mobile.setContent('<html><head></head><body></body></html>');
   await mobile.addScriptTag({content:thermal+draw+`\nconst sampleLogo=document.createElement('canvas');sampleLogo.width=80;sampleLogo.height=40;const sampleInk=sampleLogo.getContext('2d');sampleInk.fillStyle='#aa22cc';sampleInk.fillRect(0,0,80,40);drawOrderTicket(document,{kind:'sale',businessName:'Negocio QA',number:'VTA-0001',client:'Consumidor final',state:'Venta registrada',items:[{quantity:2,description:'Hamburguesa con queso y extras',total:'Gs. 25.000'}],total:'Gs. 25.000',paid:true,method:'Efectivo'},{widthMm:80,marginMm:3,template:'standard',destination:'Caja',branding:{name:'Negocio QA',ruc:'1234567-0',footer:'Gracias',logo:sampleLogo.toDataURL('image/png')}},${width===390});`});
   await mobile.waitForFunction(()=>document.querySelector('.ticket-logo').naturalWidth>0);
   assert.equal(await mobile.getByText('RUC: 1234567-0',{exact:true}).count(),1);
   assert.equal(await mobile.locator('.platform-ticket-brand').count(),width===390?0:1);
   const canvasText=await mobile.evaluate(()=>{const captured=[],proto=CanvasRenderingContext2D.prototype,original=proto.fillText;proto.fillText=function(value,...args){captured.push(value);return original.call(this,value,...args)};try{receiptImage(document,document.querySelector('main'),thermalLayout({widthMm:80,marginMm:3,template:'standard',destination:'Caja'},'sale'));}finally{proto.fillText=original;}return captured.join(' ');});
   assert.equal(canvasText.includes('Generado con MATTSYSTEM'),width!==390);assert.ok(canvasText.includes('No es comprobante fiscal'));
   const pixels=await mobile.evaluate(()=>{const {canvas}=receiptImage(document,document.querySelector('main'),thermalLayout({widthMm:80,marginMm:3,template:'standard',destination:'Caja'},'sale'));const ctx=canvas.getContext('2d'),data=ctx.getImageData(0,0,canvas.width,canvas.height).data;let found=0;for(let i=0;i<data.length;i+=4)if(data[i]===170&&data[i+1]===34&&data[i+2]===204&&data[i+3]===255)found++;return found;});assert.ok(pixels>100,'logo must be actually drawn to the PNG/PDF source canvas');
   assert.equal(await mobile.locator('meta[name=viewport]').getAttribute('content'),'width=device-width,initial-scale=1,viewport-fit=cover');
   const geometry=await mobile.evaluate(()=>({viewport:innerWidth,main:document.querySelector('main').getBoundingClientRect().width,font:getComputedStyle(document.body).fontSize,overflow:document.documentElement.scrollWidth-innerWidth}));
   assert.equal(geometry.viewport,width);assert.ok(geometry.main>=Math.min(width-32,448));assert.equal(geometry.font,'16px');assert.ok(geometry.overflow<=1);
   await mobile.emulateMedia({media:'print'});assert.equal(await mobile.locator('.print-tools').isVisible(),false);
   assert.ok(Math.abs(await mobile.locator('body').evaluate(e=>e.getBoundingClientRect().width)-74*96/25.4)<1);
   await mobile.emulateMedia({media:'screen'});
   for(const format of ['PNG','PDF']){
    const waiting=mobile.waitForEvent('download');await mobile.getByRole('button',{name:'Compartir o guardar '+format}).click();
    const download=await waiting,bytes=fs.readFileSync(await download.path());
    assert.equal(download.suggestedFilename(),'MATTSYSTEM-VTA-0001.'+format.toLowerCase());
    if(format==='PNG'){assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');assert.ok(bytes.readUInt32BE(16)>500);assert.ok(bytes.readUInt32BE(20)>200);}
    else{assert.equal(bytes.subarray(0,8).toString(),'%PDF-1.4');assert.ok(bytes.includes(Buffer.from('/MediaBox [0 0 226.772 ')));assert.ok(bytes.includes(Buffer.from('%%EOF')));if(process.env.MS_QA_TICKET_PDF)fs.writeFileSync(process.env.MS_QA_TICKET_PDF,bytes);}
   }
   await mobile.close();
  }
  const share=await browser.newPage({viewport:{width:390,height:800},isMobile:true,hasTouch:true,acceptDownloads:true});
  await secureContent(share,'<html><head></head><body></body></html>');
  await share.evaluate(()=>{
   window.sharedFiles=[];window.cancelShare=false;
   Object.defineProperty(navigator,'canShare',{configurable:true,value:input=>input.files?.length===1});
   Object.defineProperty(navigator,'share',{configurable:true,value:async input=>{
    const f=input.files[0];
    if(window.cancelShare)throw new DOMException('cancel','AbortError');
    window.sharedFiles.push({name:f.name,type:f.type,size:f.size,signature:Array.from(new Uint8Array(await f.slice(0,8).arrayBuffer()))});
   }});
  });
  await share.addScriptTag({content:thermal+draw+`\ndrawOrderTicket(document,{businessName:'Negocio QA',number:'PED-0001',client:'Cliente privado',state:'Confirmado',items:[{quantity:2,description:'Pizza',total:'Gs. 10.000'}],total:'Gs. 10.000'},{widthMm:58,marginMm:3,template:'kitchen',destination:'Cocina'});`});
  for(const [i,format] of ['PNG','PDF'].entries()){
   await share.getByRole('button',{name:'Compartir o guardar '+format}).click();
   await share.waitForFunction(n=>window.sharedFiles.length===n,i+1);
   await share.getByText('Ticket compartido.',{exact:true}).waitFor();
  }
  const shared=await share.evaluate(()=>window.sharedFiles);
  assert.deepEqual(shared.map(f=>[f.name,f.type]),[['MATTSYSTEM-PED-0001.png','image/png'],['MATTSYSTEM-PED-0001.pdf','application/pdf']]);
  assert.deepEqual(shared[0].signature,[137,80,78,71,13,10,26,10]);
  assert.equal(Buffer.from(shared[1].signature).toString(),'%PDF-1.4');
  assert.ok(shared.every(f=>f.size>1000));
  let cancelledDownload=false;share.on('download',()=>cancelledDownload=true);
  await share.evaluate(()=>window.cancelShare=true);await share.getByRole('button',{name:'Compartir o guardar PNG'}).click();
  await share.getByText('Envío cancelado.',{exact:true}).waitFor();assert.equal(cancelledDownload,false);assert.equal(await share.evaluate(()=>window.sharedFiles.length),2);
  await share.close();
  console.log('Impresión: comanda 58 mm sin información financiera, vista móvil a escala legible, 80 mm reales, exportación PNG y PDF');
  for(const width of [360,768,1280]){
   const devices=await browser.newPage({viewport:{width,height:840}});
   await secureContent(devices,'<nav><a data-page-link="dashboard">Inicio</a><a data-page-link="dispositivos" hidden>Dispositivos e impresión</a></nav><section id="page-dispositivos"><div id="msDevicesContent"></div></section>');
   await devices.addStyleTag({content:fs.readFileSync(path.join(root,'workspace-theme.css'),'utf8')});
   await devices.evaluate(()=>{
    window.calls=[];window.activeWhiteLabel=false;window.whiteLabelError=false;window.activeAddons={scanner:true,sale:true,order:true};window.branch='main';
    window.PanaderiaAuth={user:{id:'owner',role:'admin',businessId:'qa',businessName:'Negocio QA',license:{valid:true,code:'QA',modules:['sales','delivery']}},api:async(url,opt)=>{
     window.calls.push({url,method:opt.method,body:opt.body});
     if(url==='/api/business/pos-devices')return window.activeAddons;
     if(url.includes('productOptions'))return {scannerEnabled:true,products:[{id:'1',sku:'0001',name:'Producto QA'},{id:'camera',sku:'5901234123457',name:'Producto cámara QA'},{id:'2',sku:'999',name:'A'},{id:'3',sku:'999',name:'B'}]};
     if(opt.method==='PUT')return {enabled:true,canManage:true,settings:JSON.parse(opt.body)};
     if(window.whiteLabelError)throw Error('network');
     return {enabled:true,canManage:true,whiteLabel:window.activeWhiteLabel,identityDefaults:{name:'Negocio personalizado QA',ruc:'1234567-0',phone:'0981 123 456',address:'Ciudad del Este',email:'qa@example.invalid'},settings:{widthMm:80,marginMm:3,template:'standard',destination:url.includes('order')?'Cocina':'Caja'}};
    }};
    window.PanaderiaAuthReady=Promise.resolve();
    document.querySelector('[data-page-link=dispositivos]').onclick=()=>{document.querySelector('#page-dispositivos').classList.add('active');window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:'dispositivos'}}));};
    document.querySelector('[data-page-link=dashboard]').onclick=()=>{document.querySelector('#page-dispositivos').classList.remove('active');window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:'dashboard'}}));};
   });
   const workspace=erp.slice(erp.indexOf('// DEVICES_WORKSPACE_BEGIN'),erp.indexOf('// DEVICES_WORKSPACE_END'));
   const helper=erp.slice(erp.indexOf('  function thermalLayout('),erp.indexOf('  function thermalPanel('))+erp.slice(erp.indexOf('  function matchScannedProduct('),erp.indexOf('  function scannerPanel('));
   await devices.addScriptTag({content:`const $=(s)=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])),user=()=>window.PanaderiaAuth.user,canModule=key=>user()?.license?.modules?.includes(key)===true,erpScope=()=>JSON.stringify(user()),cache={};let activeBranchId='main',branchChoices=[{id:'main',name:'Principal'}];`+helper+draw+workspace+erp.slice(erp.indexOf('  async function compressCatalogImage('),erp.indexOf('  window.MattsystemCompressCatalogImage='))});
   await devices.locator('[data-page-link=dispositivos]').waitFor({state:'visible'});await devices.locator('[data-page-link=dispositivos]').click();
   const field=devices.locator('#msDeviceScanCode');await field.fill('0001');await field.press('Enter');await devices.getByText('Lectura correcta: Producto QA').waitFor();
   await field.fill('999');await devices.getByRole('button',{name:'Probar lectura'}).click();await devices.getByText('Código duplicado.',{exact:false}).waitFor();
   await field.fill('0002');await field.press('Enter');await devices.getByText('Código no encontrado.',{exact:false}).waitFor();
   if(width===360){
    await installCameraMock(devices);await devices.locator('[data-device-camera]').click();await devices.getByText('Lectura correcta: Producto cámara QA').waitFor();
    assert.equal(await field.inputValue(),'5901234123457');assert.equal(await devices.evaluate(()=>window.qaCamera.tracks[0].readyState),'ended');
    await devices.evaluate(()=>{devicesView.scanner.products=[];window.qaCamera.mode='portrait';});
    await devices.locator('[data-device-camera]').click();await devices.getByText('Código leído: 5901234123457. Producto no registrado.',{exact:false}).waitFor();
    assert.equal(await field.inputValue(),'5901234123457');
    assert.equal(await devices.evaluate(()=>window.calls.some(c=>c.method==='POST'||c.method==='PUT')),false);
    console.log('Dispositivos: prueba con cámara no registra venta ni modifica datos');
   }

   const saleForm=devices.locator('[data-device-print-kind=sale]'),orderForm=devices.locator('[data-device-print-kind=order]');
   await saleForm.locator('[name=widthMm]').fill('58');await saleForm.locator('[name=template]').selectOption('compact');
   await saleForm.locator('.ms-ticket-brand summary').click();await saleForm.getByRole('button',{name:'Usar datos del negocio'}).click();
   assert.equal(await saleForm.locator('[name=brand_ruc]').inputValue(),'1234567-0');
   await saleForm.locator('[name=brand_email]').fill('');await saleForm.locator('[name=brand_footer]').fill('Gracias por tu compra');
   const image64=await devices.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=80;canvas.height=40;const c=canvas.getContext('2d');c.fillStyle='#aa22cc';c.fillRect(0,0,80,40);return canvas.toDataURL('image/png').split(',')[1]});
   await saleForm.locator('[data-ticket-logo-file]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:Buffer.from(image64,'base64')});
   await saleForm.getByText('Logo listo.',{exact:false}).waitFor();const logo=await saleForm.locator('[name=brand_logo]').inputValue();assert.ok(logo.startsWith('data:image/'));
   await saleForm.getByRole('button',{name:'Guardar formato'}).click();await saleForm.getByText('Formato guardado.').waitFor();
   const originalUrl=devices.url(),dialog=devices.locator('#msTicketDialog'),ticketFrame=devices.frameLocator('#msTicketDialog iframe');
   let popups=0;const countPopup=()=>popups++;devices.on('popup',countPopup);
   await saleForm.getByRole('button',{name:'Imprimir prueba'}).click();await dialog.waitFor({state:'visible'});const salePopup=ticketFrame;
   await salePopup.getByText('RUC: 1234567-0',{exact:true}).waitFor();assert.equal(await salePopup.getByText('Negocio personalizado QA',{exact:true}).count(),1);assert.equal(await salePopup.getByText('qa@example.invalid').count(),0);
   await salePopup.getByText('Gracias por tu compra',{exact:true}).waitFor();await salePopup.locator('.ticket-logo').waitFor();await salePopup.locator('.ticket-logo').evaluate(e=>e.decode());assert.equal(await salePopup.locator('.platform-ticket-brand').textContent(),'Generado con MATTSYSTEM');assert.equal(await salePopup.locator('main + .print-tools').count(),1);
   const geometry=await salePopup.locator('body').evaluate(el=>{const r=el.querySelector('main').getBoundingClientRect(),f=el.querySelector('.print-tools').getBoundingClientRect(),win=el.ownerDocument.defaultView;return {receipt:r.top,actions:f.top,bottom:f.bottom,height:win.innerHeight,overflow:el.scrollWidth-win.innerWidth};});
   assert.ok(geometry.actions>geometry.receipt&&geometry.bottom<=geometry.height+1&&geometry.overflow<=1,'Ticket actions sit below receipt without overflow');
   await salePopup.locator('body').evaluate(e=>{const win=e.ownerDocument.defaultView;win.qaPrintCalls=0;win.print=()=>win.qaPrintCalls++;});
   await salePopup.getByRole('button',{name:'Imprimir',exact:true}).click();
   assert.equal(await salePopup.locator('body').evaluate(e=>e.ownerDocument.defaultView.qaPrintCalls),1);
   if(width===360){
    const waiting=devices.waitForEvent('download');await salePopup.getByRole('button',{name:'Compartir o guardar PDF'}).click();const saved=await waiting;
    assert.match(saved.suggestedFilename(),/^MATTSYSTEM-.*\.pdf$/);assert.equal(fs.readFileSync(await saved.path()).subarray(0,8).toString(),'%PDF-1.4');
   }
   await dialog.getByRole('button',{name:'Cerrar'}).click();await dialog.waitFor({state:'detached'});assert.equal(devices.url(),originalUrl);assert.equal(popups,0);
   if(width===360){
    for(const [paid,networkError,expected] of [[true,false,0],[false,false,1],[true,true,1]]){
     await devices.evaluate(([paid,networkError])=>{window.activeWhiteLabel=paid;window.whiteLabelError=networkError},[paid,networkError]);
     await saleForm.getByRole('button',{name:'Imprimir prueba'}).click();const check=ticketFrame;
     await check.getByText('PRUEBA — SIN VALOR COMERCIAL',{exact:true}).waitFor();
     assert.equal(await check.locator('.platform-ticket-brand').count(),expected);
     assert.equal(await check.getByText('Nota interna de venta · No es comprobante fiscal').count(),1);await dialog.getByRole('button',{name:'Cerrar'}).click();await dialog.waitFor({state:'detached'});
    }
    await devices.evaluate(()=>{window.activeWhiteLabel=false;window.whiteLabelError=false});
   }
   assert.equal(await orderForm.locator('[name=widthMm]').inputValue(),'80');
   await orderForm.locator('[name=template]').selectOption('kitchen');
   await orderForm.getByRole('button',{name:'Imprimir prueba'}).click();const popup=ticketFrame;
   await popup.getByText('PRUEBA — SIN VALOR COMERCIAL',{exact:true}).waitFor();
   assert.equal(await popup.getByText('Gs. 1.000',{exact:true}).count(),0);assert.equal(await popup.getByText('1 × Artículo de prueba',{exact:true}).count(),1);await devices.evaluate(()=>window.dispatchEvent(new Event('panaderia:branch-changed')));await dialog.waitFor({state:'detached'});assert.equal(popups,0);assert.equal(devices.url(),originalUrl);devices.off('popup',countPopup);
   const calls=await devices.evaluate(()=>window.calls);assert.equal(calls.filter(c=>c.method==='POST').length,0);assert.deepEqual(calls.filter(c=>c.method==='PUT').map(c=>JSON.parse(c.body)),[{documentKind:'sale',widthMm:58,marginMm:3,template:'compact',destination:'Caja',branding:{showName:true,logo,name:'Negocio personalizado QA',ruc:'1234567-0',phone:'0981 123 456',address:'Ciudad del Este',email:'',footer:'Gracias por tu compra'}}]);
   assert.ok(await devices.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),'devices horizontal overflow at '+width);
   await devices.evaluate(()=>{window.PanaderiaAuth.user.role='employee';window.dispatchEvent(new CustomEvent('panaderia:authenticated'))});
   assert.equal(await devices.locator('[data-page-link=dispositivos]').isVisible(),false);assert.equal(await devices.locator('#msDeviceScanCode').count(),0);
   await devices.evaluate(()=>{window.PanaderiaAuth.user.role='admin';window.activeAddons={scanner:false,sale:false,order:false};window.dispatchEvent(new CustomEvent('panaderia:authenticated'))});
   await devices.waitForFunction(()=>window.calls.filter(c=>c.url==='/api/business/pos-devices').length>=3);assert.equal(await devices.locator('[data-page-link=dispositivos]').isVisible(),false);
   await devices.close();console.log('Dispositivos '+width+'px: propietario, lectura real por teclado, formato independiente, impresión de prueba y aislamiento');
  }
  for(const width of [360,1280]){
   const adminDevices=await browser.newPage({viewport:{width,height:850}});
   const markup=app.match(/<section class="page-view" id="page-admin-precios"[\s\S]*?<\/section>/)[0].replace('class="page-view"','class="page-view active"');
   await secureContent(adminDevices,'<body class="platform-admin">'+markup+'</body>');
   await adminDevices.evaluate(()=>{
    window.availabilityCalls=[];window.confirmStatus=false;window.confirm=()=>window.confirmStatus;
    const modules=[...['branches','receivables','satisfaction_surveys','ticket_white_label','future_addon','matt_ai'].map(key=>({module_key:key,title:key,implemented:true,active:false,commercial_mode:'addon',monthly_price:0,setup_price:0})),{module_key:'not_ready',title:'Not ready',implemented:false,active:false,commercial_mode:'addon',monthly_price:0,setup_price:0},{module_key:'product_scanner',title:'Escáner de productos',implemented:true,active:false,commercial_mode:'addon',monthly_price:0,setup_price:0},{module_key:'thermal_printing',title:'Impresión térmica',implemented:true,active:false,commercial_mode:'addon',monthly_price:0,setup_price:0},{module_key:'sales',title:'Ventas',implemented:true,active:true,commercial_mode:'core',monthly_price:0,setup_price:0}];
    window.PanaderiaAuth={user:{id:'platform-admin',isPlatformAdmin:true},api:async(url,opt={})=>{window.availabilityCalls.push({url,method:opt.method||'GET',body:opt.body});if(opt.method==='PATCH'){const input=JSON.parse(opt.body),m=modules.find(m=>m.module_key===input.moduleKey);if(window.failAvailability)throw Error('La disponibilidad cambió.');m.active=input.active;return {module:{...m}}}return {plans:[],modules,otherConcepts:[]};}};
   });
   await adminDevices.addScriptTag({content:app.split('<script id="mattsystem-central-price-catalog-20261126">')[1].split('</script>')[0]});
   await adminDevices.evaluate(()=>window.loadMattsystemPriceCatalog());
   const panel=adminDevices.locator('#msDeviceAddonAvailability');await panel.waitFor({state:'visible'});assert.equal(await panel.getByRole('button',{name:'Habilitar oferta'}).count(),7);assert.equal(await panel.locator('[data-device-availability=matt_ai],[data-device-availability=not_ready],[data-device-availability=sales]').count(),0);
   assert.equal(await panel.locator('[data-device-availability=ticket_white_label]').count(),1);const scanner=panel.locator('[data-device-availability=product_scanner]'),printer=panel.locator('[data-device-availability=thermal_printing]');
   const price=adminDevices.locator('[data-module-price=product_scanner][data-field=monthly]');await price.fill('42000');
   await scanner.click();assert.equal(await adminDevices.evaluate(()=>window.availabilityCalls.filter(c=>c.method==='PATCH').length),0);
   await adminDevices.evaluate(()=>window.confirmStatus=true);await scanner.click();await adminDevices.waitForFunction(()=>document.querySelector('[data-device-availability-state=product_scanner]')?.textContent==='Disponible para contratar');
   assert.equal(await price.inputValue(),'42000');assert.equal(await printer.textContent(),'Habilitar oferta');
   const sent=await adminDevices.evaluate(()=>window.availabilityCalls.filter(c=>c.method==='PATCH').map(c=>JSON.parse(c.body)));assert.deepEqual(sent,[{moduleKey:'product_scanner',expectedActive:false,active:true,confirmed:true}]);
   await adminDevices.evaluate(()=>window.failAvailability=true);await printer.click();await panel.getByText('La disponibilidad cambió.').waitFor();assert.equal(await printer.textContent(),'Habilitar oferta');
   await adminDevices.evaluate(()=>{window.failAvailability=false});await panel.locator('[data-device-availability=branches]').click();await adminDevices.waitForFunction(()=>document.querySelector('[data-device-availability-state=branches]')?.textContent==='Disponible para contratar');await scanner.click();await adminDevices.waitForFunction(()=>document.querySelector('[data-device-availability-state=product_scanner]')?.textContent==='No comercializado');
   assert.equal(await adminDevices.evaluate(()=>window.availabilityCalls.some(c=>c.method==='PUT'||c.method==='POST')),false);
   await adminDevices.evaluate(()=>{window.PanaderiaAuth.user={id:'owner',isPlatformAdmin:false};window.dispatchEvent(new CustomEvent('panaderia:logout'))});assert.equal(await panel.isVisible(),false);
   await adminDevices.close();console.log('Disponibilidad comercial de todos los complementos '+width+'px: confirmación, separación de precios, error, suspensión y acceso de administrador');
  }
  for(const width of [360,1280]){
   const edit=await browser.newPage({viewport:{width,height:850}});
   await secureContent(edit,'<h2 id="simpleModalTitle"></h2><div id="simpleModalFields"></div>');
   await edit.addScriptTag({path:path.join(root,'addon-recommendations.js')});
   const start="} else if (mode === 'business-config') {",end="} else if (mode === 'module-pricing') {";
   const editSource=app.slice(app.indexOf(start)+start.length,app.indexOf(end,app.indexOf(start)));
   await edit.evaluate(source=>{
    const $=s=>document.querySelector(s),fields=$('#simpleModalFields'),data={businessId:'qa-shop'},simpleModalMode='business-config';
    const setText=(s,v)=>{$(s).textContent=v;},escapeHTML=v=>String(v??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    window.editCalls=[];window.editNotices=[];const notify=v=>window.editNotices.push(v);
    const addons=['product_scanner','thermal_printing','branches','receivables','satisfaction_surveys','ticket_white_label','matt_ai'].map(key=>({module_key:key,title:key,catalog_active:key!=='thermal_printing',status:key==='receivables'?'active':'not_contracted'}));
    window.PanaderiaAuth={api:async(url,opt={})=>{if(opt.method==='PUT'){window.editCalls.push(JSON.parse(opt.body));return {ok:true}}return {config:{industry_key:'despensas_minimercados',config_mode:'hybrid',modules:['dashboard']},modules:[{module_key:'dashboard',title:'Inicio',active:true}],addons}}};
    new Function('$','fields','data','simpleModalMode','setText','escapeHTML','notify',source)($,fields,data,simpleModalMode,setText,escapeHTML,notify);
   },editSource);
   const hint=key=>edit.locator('[data-addon-recommendation="'+key+'"]'),scanner=edit.locator('#edit-addon-product_scanner');
   await hint('product_scanner').waitFor();assert.equal(await hint('product_scanner').textContent(),'Recomendado');
   assert.equal(await edit.locator('#edit-addon-matt_ai').count(),0);assert.equal(await edit.locator('#edit-addon-ticket_white_label').count(),1);
   assert.equal(await edit.locator('#edit-addon-thermal_printing option[value=active]').isDisabled(),true);
   await edit.locator('#editBusinessIndustry').selectOption('barberias_peluquerias');
   assert.equal(await hint('product_scanner').textContent(),'Poco necesario');
   assert.equal(await scanner.inputValue(),'not_contracted');assert.equal(await edit.locator('#edit-addon-receivables').inputValue(),'active');
   await scanner.selectOption('active');await edit.locator('#saveBusinessAddons').click();assert.equal(await edit.evaluate(()=>window.editCalls.length),0);
   await edit.locator('#editAddonContractConfirmed').check();await edit.locator('#saveBusinessAddons').click();
   await edit.waitForFunction(()=>window.editCalls.length===1);
   assert.deepEqual(await edit.evaluate(()=>window.editCalls),[{businessId:'qa-shop',moduleKey:'product_scanner',status:'active',contractConfirmed:true}]);
   await edit.close();console.log('Complementos por rubro '+width+'px: negocio existente, contrato confirmado, estado y recomendaciones independientes');
  }
  for(const width of [360,1280]){
   const automation=await browser.newPage({viewport:{width,height:800}});
   await secureContent(automation,'<section id="page-configuracion" class="active"><article id="msAutomationSettings" hidden></article></section>');
   await automation.evaluate(()=>{window.autoCalls=[];const rules={stock:false,purchases:false,debts:false,appointments:false,expenses:false,weekly:false,monthly:false,cash:false,anomalies:false};window.PanaderiaAuth={user:{id:'owner',role:'admin',businessId:'qa',license:{valid:true,code:'qa'}},api:async(url,opt)=>{window.autoCalls.push([url,opt.method,opt.body]);return {available:{...rules,stock:true,appointments:true,expenses:true,weekly:true},settings:{rules,daysBefore:3,appointmentDays:1,expenseLimit:0}}}};window.PanaderiaAuthReady=Promise.resolve()});
   await automation.addScriptTag({content:app.split('<script id="msBusinessAutomationV1">')[1].split('</script>')[0]});
   await automation.getByLabel('Aviso por stock mínimo',{exact:true}).check();
   assert.equal(await automation.getByLabel('Sugerencias de reposición y compras (módulo no disponible)').isDisabled(),true);
   await automation.getByLabel('Recordatorio de citas próximas',{exact:true}).check();
   await automation.getByLabel('Anticipación de citas (días)',{exact:true}).fill('2');
   await automation.getByLabel('Límite diario de gastos',{exact:true}).check();
   await automation.getByLabel('Límite diario de gastos (Gs.)',{exact:true}).fill('250000');
   await automation.getByRole('button',{name:'Guardar automatizaciones'}).click();
   await automation.getByText('Preferencias guardadas.',{exact:false}).waitFor();
   assert.deepEqual(await automation.evaluate(()=>{const payload=JSON.parse(window.autoCalls.find(x=>x[1]==='PUT')[2]);return [payload.rules.stock,payload.rules.expenses,payload.rules.purchases,payload.expenseLimit,payload.rules.appointments,payload.appointmentDays]}),[true,true,false,250000,true,2]);
   await automation.evaluate(()=>{window.PanaderiaAuth.user.role='employee';window.dispatchEvent(new CustomEvent('panaderia:authenticated'))});
   assert.equal(await automation.locator('#msAutomationSettings').isVisible(),false);
   await automation.close();console.log('Automatizaciones '+width+'px: guardado, módulos y cambio de sesión');
  }
 }finally{await browser.close()}
})().catch(err=>{console.error(err);process.exit(1)});
