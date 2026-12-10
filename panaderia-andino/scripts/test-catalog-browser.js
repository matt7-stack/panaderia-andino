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
  assert.deepEqual(errors,[]);
  console.log('Catalog browser QA passed: 6 viewports, logo, metadata, delivery fee reconfirmation, retry identity, WhatsApp, cash pickup and hidden inactive checkout.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
