'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright'),identity=require('../lib/catalog-identity');
const html=fs.readFileSync(path.join(__dirname,'..','catalogo.html'),'utf8');
const bid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1Z0AAAAASUVORK5CYII=','base64');
const origin='https://catalog.test',slug='qa-tienda';
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}}),errors=[],posts=[];
  page.on('pageerror',e=>errors.push(e.message));
  let business={id:bid,slug,name:'Tienda QA',address:'Ciudad del Este',phone:'',hasLogo:true,hasCover:true,coverDescription:'Portada QA',promotion:'Especial de temporada',color:'#176b65',whatsapp:'595981123456',pickup:true,delivery:true,deliveryFee:5000,headline:'Bienvenidos a nuestra tienda',description:'Tu catálogo profesional',city:'Ciudad del Este, Paraguay',hours:'Lun a sáb, 08:00 a 19:00',deliveryInfo:'Consultar zonas de entrega',instagram:'tienda.qa',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención al cliente',number:'595982123456'},{label:'Sucursal Centro',number:'595983123456'}]},failOnce=true,accepting=true;
  const products=[{id:pid,name:'Torta QA',price:12000,category:'Pastelería',available:true,hasImage:true,featured:true,promotion:'Más vendido'},{id:'33333333-3333-4333-8333-333333333333',name:'Producto agotado',price:8000,category:'Otros',available:false}];
  await page.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin!==origin)return route.abort();
   if(url.pathname==='/catalogo/'+slug)return route.fulfill({contentType:'text/html; charset=utf-8',body:identity.renderPage(html,{business},origin)});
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
  assert.equal(await page.getByRole('button',{name:'Agregar Producto agotado al carrito'}).count(),0);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.getByRole('button',{name:'Agregar una unidad de Torta QA'}).click();
  await page.locator('#recipient').fill('Cliente QA');
  await page.locator('#phone').fill('0981123456');
  await page.locator('#method').selectOption('delivery');
  await page.locator('#address').fill('Calle QA 123');
  await page.locator('#payment').selectOption('transfer');
  assert.match(await page.locator('#cartTotal').textContent(),/29[.\s]?000/);
  business={...business,deliveryFee:6000};
  await page.locator('#prepareOrder').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('confirmá nuevamente'));
  assert.equal(posts.length,0,'Must confirm changed delivery fee');
  assert.match(await page.locator('#cartTotal').textContent(),/30[.\s]?000/);
  await page.locator('#prepareOrder').click();
  await page.waitForFunction(()=>document.querySelector('#cartNotice').textContent.includes('Reintentá el mismo pedido'));
  assert.equal(posts.length,1);
  assert.equal(await page.locator('#recipient').isDisabled(),true);
  await page.locator('#prepareOrder').click();
  await page.locator('#receipt').waitFor({state:'visible'});
  assert.equal(posts.length,2);assert.deepEqual(posts[0],posts[1]);
  assert.equal(posts[1].expectedDeliveryFee,6000);assert.equal(posts[1].paymentPreference,'transfer');
  assert.match(await page.locator('#receipt').textContent(),/WEB-QA-001/);
  const wa=new URL(await page.locator('#whatsappOrder').getAttribute('href'));
  assert.equal(wa.origin,'https://wa.me');assert.equal(wa.pathname,'/595981123456');assert.match(wa.searchParams.get('text'),/WEB-QA-001/);assert.match(wa.searchParams.get('text'),/transferencia/);
  business={...business,whatsapp:'',contacts:[],delivery:false,pickup:true,latitude:null,longitude:null,address:'',city:'',hours:'',instagram:'',deliveryInfo:''};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#payment').options[1].disabled&&document.querySelector('#method').options[1].disabled);
  assert.equal(await page.locator('#payment').inputValue(),'cash');
  assert.equal(await page.locator('#contactCard').isVisible(),false);assert.equal(await page.locator('#locationCard').isVisible(),false);assert.equal(await page.locator('#socialCard').isVisible(),false);
  await page.getByRole('button',{name:'Agregar Torta QA al carrito'}).click();
  await page.locator('#recipient').fill('Retiro QA');await page.locator('#phone').fill('0981123456');
  await page.locator('#prepareOrder').click();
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
  assert.deepEqual(await page.locator('#shopNav a').allTextContents(),['Productos','Ubicación','Preguntas frecuentes','Nosotros']);
  assert.equal(await page.locator('#catalogGrid a.wa').count(),2);
  for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Custom storefront overflow '+width);}
  business={...business,mapUrl:'https://maps.app.goo.gl.evil.test/x'};
  await page.locator('#refreshCatalog').click();
  await page.waitForFunction(()=>document.querySelector('#shopMap').hidden);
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
   "window.qa={calls:[],stored:{},records:[],failPhoto:false,lastNotice:''};const saveState=()=>{pending=true;return true;};const cloudHasPendingWrite=()=>pending;async function flushCloudWrite(){window.qa.records=JSON.parse(JSON.stringify(state.products));window.qa.calls.push('sync');pending=false;}",
   "window.PanaderiaAuth={user:null,api:async(url,options)=>{const q=window.qa;if(options?.method==='POST'){const p=JSON.parse(options.body);if(!q.records.some(r=>r.id===p.key))throw Error('Product not synchronized');q.calls.push(p);if(q.failPhoto){q.failPhoto=false;throw Error('Límite alcanzado');}if(p.imageAction==='remove')delete q.stored[p.key];else q.stored[p.key]=p.image;return {hasImage:!!q.stored[p.key]};}const k=new URL(url,'https://qa.test').searchParams.get('key');return {hasImage:!!q.stored[k],image:q.stored[k],imageCount:Object.keys(q.stored).length,imageLimit:100};}};"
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
  const file=Buffer.from(await photo.evaluate(()=>{const c=document.createElement('canvas');c.width=160;c.height=100;const ctx=c.getContext('2d');ctx.fillStyle='#176b65';ctx.fillRect(0,0,160,100);return c.toDataURL('image/png').split(',')[1];}),'base64');
  const attachment={name:'qa.png',mimeType:'image/png',buffer:file};
  await photo.locator('#productName').fill('Producto con foto');
  await photo.locator('#productPrice').fill('10000');
  await photo.locator('#msAvailabilityPhoto').setInputFiles(attachment);
  assert(await photo.locator('#msAvailabilityPhotoPreview').isVisible());
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto y fotografía guardados.');
  const created=await photo.evaluate(()=>({records:window.qa.records,calls:window.qa.calls}));
  assert.equal(created.records.length,1);assert.equal(created.records[0].id,pid);assert(!('image' in created.records[0]));
  assert.equal(created.calls[0],'sync');assert.equal(created.calls[1].imageAction,'replace');
  assert.match(created.calls[1].image,/^data:image\/(jpeg|webp);base64,/);
  assert(Buffer.from(created.calls[1].image.split(',')[1],'base64').length<=96*1024);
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
  await photo.locator('#msAvailabilityRemovePhoto').check();
  await photo.locator('#saveProductButton').click();
  await photo.waitForFunction(()=>window.qa.lastNotice==='Producto actualizado y fotografía quitada.');
  assert.equal(await photo.evaluate(()=>Object.keys(window.qa.stored).length),0);
  for(const user of [{...owner,role:'employee',permissions:{'products.manage':true}},{...owner,role:'supervisor',permissions:{'products.manage':true}},{...owner,isPlatformAdmin:true},{...owner,license:{...owner.license,valid:false}},{...owner,license:{...owner.license,modules:['dashboard']}}]){
   await photo.evaluate(u=>window.qaUser(u),user);
   assert(!(await photo.locator('#msAvailabilityPhoto').isVisible()),'Unauthorized photo input visible');
  }
  assert.deepEqual(photoErrors,[]);await photo.close();
  console.log('PASS availability photo browser: actual form, six license/trial cases, four viewports, real compression, persistence order, retry without duplicate, replacement, removal, denied roles and legacy public product image.');

  assert.deepEqual(errors,[]);
  console.log('Catalog browser QA passed: 6 viewports, logo, metadata, delivery fee reconfirmation, retry identity, WhatsApp, cash pickup and hidden inactive checkout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
