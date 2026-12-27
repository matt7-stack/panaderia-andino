'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),token='a'.repeat(64),code='VIP-1234567890ABCDEF12345678';
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 const page=await browser.newPage({viewport:{width:360,height:750}}),errors=[],requests=[];let revoked=false;
 page.on('pageerror',e=>errors.push(e.message));
 const origin='https://qa-card.invalid';
 const files={'/fidelidad.html':'text/html','/loyalty-public.css':'text/css','/loyalty-public.js':'application/javascript','/loyalty-delivery.js':'application/javascript','/zxing-0.21.3.min.js':'application/javascript'};
 await page.route('**/*',async route=>{
 const url=new URL(route.request().url());
 if(url.origin!==origin)throw Error('External request');
 if(url.pathname==='/api/loyalty/card'){
  requests.push({method:route.request().method(),body:route.request().postDataJSON(),url:route.request().url()});
  if(revoked||route.request().postDataJSON().token!==token)return route.fulfill({status:404,contentType:'application/json',body:'{"error":"Tarjeta no disponible."}'});
  return route.fulfill({contentType:'application/json',body:JSON.stringify({card:{businessName:'Negocio QA',programName:'Cliente VIP',name:'Titular de prueba',target:5,balance:3,reward:'Café gratis',palette:'gold',code}})});
 }
 if(files[url.pathname])return route.fulfill({contentType:files[url.pathname],body:fs.readFileSync(path.join(root,url.pathname.slice(1)))});
 return route.abort();
 });
 await page.goto(origin+'/fidelidad.html#'+token);
 await page.locator('#card').waitFor();
 assert.equal(await page.locator('.stamp.filled').count(),3);
 assert.equal(await page.locator('#reward').textContent(),'Café gratis');
 await page.locator('#showQr').click();await page.locator('#qrPanel').waitFor();
 assert.equal(await page.locator('#code').textContent(),code);
 assert.equal(await page.evaluate(()=>document.querySelector('#qr').toDataURL().startsWith('data:image/png')),true);
 for(const width of [320,360,430,900]){await page.setViewportSize({width,height:750});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow '+width);}
 const dl=page.waitForEvent('download');await page.locator('#download').click();const file=await dl;
 const bytes=fs.readFileSync(await file.path());assert.equal(bytes.readUInt32BE(16),1050);assert.equal(bytes.readUInt32BE(20),662);
 // Check the actual print helper without sending to a physical printer.
 const sizes=await page.evaluate(async()=>{const D=window.MattsystemLoyaltyDelivery,cv=await D.artwork(D.cardModel({code:document.querySelector('#code').textContent}),window.ZXing);const w=window.open('','_blank');w.print=()=>{};D.printCard(w,cv);const text=w.document.querySelector('style').textContent;const img=w.document.querySelector('img').src;w.close();return {text,image:img.startsWith('data:image/png')};});
 assert.match(sizes.text,/width:85\.6mm;height:54mm/);assert.ok(sizes.image);
 assert.deepEqual(requests[0],{method:'POST',body:{token},url:origin+'/api/loyalty/card'});
 revoked=true;await page.locator('#refresh').click();await page.locator('#card').waitFor({state:'hidden'});
 assert.match(await page.locator('#status').textContent(),/no disponible/);
 assert.deepEqual(errors,[]);
 console.log('PASS public loyalty link, mobile card, live QR, PNG, exact-size print and revoked link');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
