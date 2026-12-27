'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),code='VIP-1234567890ABCDEF12345678',token='a'.repeat(64);
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
 const page=await browser.newPage({viewport:{width:360,height:750}}),errors=[],external=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.request().url()==='https://qa-fidelity.invalid/'?r.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:12px;font-family:system-ui}button,input,select{font:inherit;max-width:100%}.form-control,.form-select{width:100%;min-height:44px}.btn{min-height:44px}.d-grid{display:grid}.gap-2{gap:8px}.w-100{width:100%}</style></head><body><a data-page-link="fidelidad" hidden>Fidelidad</a><section class="active" id="page-fidelidad"><div id="msLoyaltyContent"></div></section><form data-erp-form="sales"><div data-loyalty-sale-slot hidden></div></form></body></html>'}):(external.push(r.request().url()),r.abort()));
 await page.goto('https://qa-fidelity.invalid/');
 await page.addScriptTag({content:fs.readFileSync(path.join(root,'zxing-0.21.3.min.js'),'utf8')});
 await page.evaluate(({code,token})=>{
   const settings={enabled:true,name:'Cliente VIP',reward:'Café gratis',target:2,expiryDays:30,palette:'gold'};
   window.fixture={balance:0,issued:false,enabled:true,requests:[],token:null};
   window.PanaderiaAuth={user:{id:'qa-owner',businessId:'qa-a',businessName:'Negocio de prueba',role:'admin',license:{valid:true,code:'QA'}},api:async(url,options)=>{
     const f=window.fixture,body=options.body&&JSON.parse(options.body);f.requests.push({url,body});
     if(url==='/api/business/backups'&&!body)return {backups:[{id:'qa-backup',has_loyalty:true,label:'Copia QA',created_at:'2026-12-27T10:00:00Z'}]};
     if(body?.action==='recover_loyalty'){f.recovery=false;f.paused=true;return {ok:true,paused:true,cards:2,events:5};}
     if(body?.action==='issue'){f.issued=true;return {ok:true,code};}
     if(body?.action==='credit'){f.balance++;return {ok:true};}
     if(body?.action==='redeem'){f.balance=0;return {ok:true};}
     if(body?.action==='share'){f.token=token;return {ok:true,code,publicToken:token};}
     if(body?.action==='revoke_share'){f.token=null;return {ok:true,code,publicToken:null};}
     if(!f.enabled)return {enabled:false};
     const canManage=window.PanaderiaAuth.user.role==='admin';
     return {enabled:true,canManage,canRecover:f.recovery===true,settings:{...settings,enabled:!f.recovery&&!f.paused},...(url.includes('?code=')&&f.issued?{card:{code,display_name:'',program_name:settings.name,reward:settings.reward,target:2,expiry_days:30,palette:'gold',balance:f.balance,cycle:1,active:true,public_token:f.token},events:[]}:null)};
   }};
   window.PanaderiaAuthReady=Promise.resolve();window.MattsystemBarcodeCamera={loadLibrary:()=>Promise.resolve(window.ZXing),open:opts=>opts.onCode(code)};
   window.confirm=()=>true;
 },{code,token});
 await page.addScriptTag({content:fs.readFileSync(path.join(root,'loyalty-delivery.js'),'utf8')});
 await page.addScriptTag({content:fs.readFileSync(path.join(root,'loyalty-workspace.js'),'utf8')});
 await page.locator('#msLoyaltyIssue').waitFor();
 await page.locator('[data-loyalty-sale] summary').click();
 await page.locator('[data-loyalty-sale-camera]').click();
 assert.equal(await page.locator('input[name=loyaltyCode]').inputValue(),code);

 await page.locator('#msLoyaltyIssue button').click();
 await page.locator('#msLoyaltyCard').waitFor();
 await page.locator('#msLoyaltyQR svg').waitFor();
 await page.locator('[data-loyalty-action=share]').click();
 await page.locator('[data-loyalty-action=copy-link]').waitFor();
 assert.equal(await page.evaluate(()=>window.fixture.token),token);
 assert.equal(await page.locator('[data-loyalty-action=whatsapp]').count(),1);
 const downloaded=page.waitForEvent('download');await page.locator('[data-loyalty-action=download]').click();
 const png=await downloaded;assert.equal(png.suggestedFilename(),'tarjeta-fidelidad.png');
 const bytes=fs.readFileSync(await png.path());assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.equal(bytes.readUInt32BE(16),1050);assert.equal(bytes.readUInt32BE(20),662);
 await page.locator('[data-loyalty-action=revoke-share]').click();
 await page.locator('[data-loyalty-action=share]').waitFor();assert.equal(await page.evaluate(()=>window.fixture.token),null);

 await page.locator('#msLoyaltyCredit input[name=reference]').fill('V-1');
 await page.locator('#msLoyaltyCredit button').click();
 await page.waitForFunction(()=>document.querySelectorAll('.ms-loyalty-stamp.filled').length===1);
 await page.locator('#msLoyaltyCredit input[name=reference]').fill('V-2');
 await page.locator('#msLoyaltyCredit button').click();
 await page.waitForFunction(()=>document.querySelectorAll('.ms-loyalty-stamp.filled').length===2);
 await page.locator('[data-loyalty-action=redeem]').click();
 await page.waitForFunction(()=>document.querySelectorAll('.ms-loyalty-stamp.filled').length===0);
 for(const width of [320,360,430,900]){await page.setViewportSize({width,height:750});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'Horizontal overflow '+width);}
 await page.evaluate(()=>{window.fixture.recovery=true;window.dispatchEvent(new Event('panaderia:authenticated'));});
 await page.locator('[data-loyalty-action=recover]').click();
 await page.locator('dialog select[name=backup]').waitFor();
 await page.locator('dialog button[value=recover]').click();assert.equal(await page.locator('dialog[open]').count(),1);
 await page.locator('dialog input[name=confirmed]').check();
 await page.locator('dialog button[value=recover]').click();
 await page.waitForFunction(()=>document.querySelector('#msLoyaltyStatus')?.textContent.includes('Recuperadas 2 tarjetas'));
 assert.equal(await page.locator('#msLoyaltyConfig select[name=enabled]').inputValue(),'false');
 assert.equal(await page.locator('[data-loyalty-action=recover]').count(),0);
 assert.equal(await page.locator('input[name=loyaltyCode]').count(),0);
 assert.ok(await page.evaluate(()=>window.fixture.requests.some(r=>r.body?.action==='recover_loyalty'&&r.body.confirmed===true)));
 await page.evaluate(()=>{window.fixture.paused=false;window.dispatchEvent(new Event('panaderia:authenticated'));});
 await page.evaluate(()=>{window.PanaderiaAuth.user={...window.PanaderiaAuth.user,role:'employee',permissions:{'loyalty.operate':true}};window.dispatchEvent(new Event('panaderia:authenticated'));});
 await page.waitForFunction(()=>!document.querySelector('#msLoyaltyConfig'));
 assert.equal(await page.locator('#msLoyaltyIssue').count(),0);
 await page.evaluate(()=>{window.PanaderiaAuth.user={...window.PanaderiaAuth.user,businessId:'qa-b',permissions:{}};window.dispatchEvent(new Event('panaderia:authenticated'));});
 await page.waitForFunction(()=>document.querySelector('[data-page-link=fidelidad]').hidden);
 assert.equal(await page.locator('#msLoyaltyCard').count(),0);
 assert.equal(await page.locator('input[name=loyaltyCode]').count(),0);
 assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
 console.log('PASS isolated real loyalty workspace: QR, issue, stamps, redeem, mobile, paused recovery confirmation, employee permission, session change');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
