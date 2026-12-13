'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'acceso.html'),'utf8'),js=fs.readFileSync(path.join(root,'acceso.js'),'utf8');
const origin='https://mattsystem-qa.invalid',id='11111111-1111-4111-8111-111111111111',account='qa@example.invalid';
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  for(const [scenario,width] of [['valid-admin',390],['valid-client',320],['wrong-password',390],['no-cookie',390],['other-user',390],['invalid-license',1440],['interrupted',390]]){
   const context=await browser.newContext({viewport:{width,height:844},serviceWorkers:'block'}),page=await context.newPage();
   let posts=0,reads=0;const errors=[];page.on('pageerror',e=>errors.push(e.message));
   const user={id,email:account,active:true,isPlatformAdmin:scenario!=='valid-client'&&scenario!=='invalid-license',license:{valid:scenario!=='invalid-license'}};
   await page.route('**/*',async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/acceso.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
    if(url.pathname==='/acceso.js')return route.fulfill({contentType:'application/javascript; charset=utf-8',body:js});
    if(url.pathname==='/app.bundle.html')return route.fulfill({contentType:'text/html',body:'<h1>QA panel only</h1>'});
    if(url.pathname==='/api/auth/login'){
     posts++;assert.equal(request.method(),'POST');assert.deepEqual(request.postDataJSON(),{email:account,password:'synthetic-test-password'});
     if(scenario==='wrong-password')return route.fulfill({status:401,json:{error:'Correo o contraseña incorrectos.'}});
     if(scenario==='interrupted')return route.abort('failed');
     return route.fulfill({status:200,json:{user}});
    }
    if(url.pathname==='/api/auth/me'){
     reads++;assert.equal(request.method(),'GET');
     return scenario==='no-cookie'?route.fulfill({status:401,json:{authenticated:false}}):route.fulfill({status:200,json:{authenticated:true,user:scenario==='other-user'?{...user,email:'different@example.invalid'}:user}});
    }
    return route.fulfill({status:404,body:''});
   });
   await page.goto(origin+'/acceso.html');
   await page.locator('#accessEmail').fill(account);await page.locator('#accessPassword').fill('synthetic-test-password');
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'overflow at '+width);
   await page.locator('#accessSubmit').click();
   if(scenario.startsWith('valid-')){
    await page.waitForURL('**/app.bundle.html?ms-access=*');assert.equal(posts,1);assert.equal(reads,1);
   }else{
    await page.waitForFunction(()=>document.querySelector('#accessMessage')?.dataset.state==='error');
    assert.equal(posts,1);assert.ok(page.url().includes('/acceso.html'));
    if(scenario==='no-cookie'||scenario==='interrupted'){
     await page.locator('#accessCheck').click();
     if(scenario==='interrupted')await page.waitForURL('**/app.bundle.html?ms-access=*');
     else await page.waitForFunction(()=>document.querySelector('#accessMessage')?.dataset.state==='error');
     assert.equal(posts,1,'session check cannot replay password');
    }else assert.equal(await page.locator('#accessContinue').isVisible(),false);
   }
   assert.deepEqual(errors,[]);
   await context.close();console.log('PASS direct login '+scenario+' ('+width+' px)');
  }
 }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
