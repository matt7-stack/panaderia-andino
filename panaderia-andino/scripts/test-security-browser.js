'use strict';
// Chromium exercises the stamped app with synthetic API responses only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
globalThis.crypto??=require('node:crypto').webcrypto;
const backupCrypto=require('../backup-crypto');
const root=path.resolve(__dirname,'..');
const origin='https://mattsystem-browser-qa.invalid';
const roles=['admin','owner','employee'];
const business='10000000-0000-4000-8000-000000000001';
const user=role=>({id:'20000000-0000-4000-8000-00000000000'+(roles.indexOf(role)+1),name:'Synthetic QA '+role,email:role+'@example.invalid',role:role==='employee'?'employee':'admin',isPlatformAdmin:role==='admin',is_platform_admin:role==='admin',businessId:role==='admin'?null:business,business_id:role==='admin'?null:business,active:true,permissions:{},license:{valid:true,status:'active',modules:['cash','employees','users','matt_ai']},businessConfig:{modules:['dashboard','movements','invoices','products','cash','employees','users','matt_ai'],industryKey:'general'}});
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
async function fixture(browser,role){
 const context=await browser.newContext({acceptDownloads:true,serviceWorkers:'block',viewport:{width:390,height:844}});
 const page=await context.newPage();
 page.setDefaultTimeout(15000);
 await page.addInitScript(()=>{
  window.__qaCsp=[];
  document.addEventListener('securitypolicyviolation',e=>{if(e.disposition==='enforce')window.__qaCsp.push({directive:e.effectiveDirective,blocked:e.blockedURI});});
 });
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){
   if(u.protocol==='https:'&&['cdn.jsdelivr.net','cdn.sheetjs.com'].includes(u.hostname))return route.continue();
   return route.abort();
  }
  if(u.pathname.startsWith('/api/')){
   let response={ok:true,businesses:[],users:[],licenses:[],settings:{},branches:[],items:[],modules:[],tickets:[],addons:[],notifications:[],data:{},state:{},enabled:false,active:false},status=200;
   if(u.pathname==='/api/auth/me'){response=role?{authenticated:true,user:user(role)}:{authenticated:false};status=role?200:401;}
   else if(u.pathname==='/api/auth/status')response={adminExists:true};
   else if(u.pathname==='/api/admin/security'){
    if(role!=='admin'){status=403;response={error:'No autorizado'};}
    else response={summary:{active_users:2,successful_24h:5,failed_24h:1,locked_accounts:0},attempts:[],events:[],users:[],signals:{available:true,windowMinutes:60,activeConnectionBlocks:1,repeatedConnections:2,multiAccountConnections:1,recordedFailures:12}};
   }else if(u.pathname==='/api/admin/matt-ai-status')response={enabled:true,freeAvailable:false,freeReady:false,globalConfigured:true,freeEnabled:false};
   else if(u.pathname==='/api/health/ready')response={ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true}};
   else if(u.pathname==='/api/admin/health')response={metrics:{totals:{auditEvents24h:10},checks:{backups:{status:'operational',valid:2,total:2,cronFailures30h:0,businessesMissingBackup:0}}}};
   return route.fulfill({status,contentType:'application/json',body:JSON.stringify(response)});
  }
  const file=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));
  if(!file.startsWith(root+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return route.fulfill({status:404,body:'Not found'});
  return route.fulfill({status:200,contentType:types[path.extname(file)]||'application/octet-stream',body:fs.readFileSync(file)});
 });
 return {context,page};
}
async function main(){
 const executable=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
 const browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--no-sandbox']});
 const pass=s=>console.log('PASS '+s);
 try{
  const guest=await fixture(browser,null);
  try{
   const p=guest.page;
   await p.goto(origin+'/',{waitUntil:'domcontentloaded'});
   await p.waitForURL('**/app.bundle.html');
   await p.locator('#authEmail').waitFor({state:'visible'});
   await p.locator('#authPassword').waitFor({state:'visible'});
   await p.waitForFunction(()=>!!window.MattsystemBackupCrypto);
   assert.deepEqual(await p.evaluate(()=>window.__qaCsp.filter(v=>v.directive.startsWith('script-src')&&v.blocked==='inline')),[]);
   pass('stamped login renders and approved scripts execute');
   await p.evaluate(()=>{
    window.__qaUnauthorized=false;
    const s=document.createElement('script');s.textContent='window.__qaUnauthorized=true';document.body.append(s);
    const b=document.createElement('button');b.setAttribute('onclick','window.__qaUnauthorized=true');document.body.append(b);b.click();b.remove();
   });
   await p.waitForFunction(()=>window.__qaCsp.some(v=>v.directive==='script-src-attr')&&window.__qaCsp.some(v=>v.directive==='script-src-elem'&&v.blocked==='inline'));
   assert.equal(await p.evaluate(()=>window.__qaUnauthorized),false);
   pass('CSP blocks unauthorized scripts and inline event handlers');
  }finally{await guest.context.close();}
  for(const role of roles){
   const {context,page:p}=await fixture(browser,role);
   try{
    await p.goto(origin+'/app.bundle.html',{waitUntil:'domcontentloaded'});
    await p.waitForFunction(role=>window.PanaderiaAuth?.user?.name==='Synthetic QA '+role&&document.getElementById('authGate')?.classList.contains('auth-gate-hidden'),role);
    assert.equal(await p.locator('body').evaluate(e=>e.classList.contains('platform-admin')),role==='admin');
    assert.equal(await p.locator('#adminSecurityNav').evaluate(e=>e.hidden),role!=='admin');
    assert.equal(await p.locator('#adminMattAiNav').evaluate(e=>e.hidden),role!=='admin');
    assert.deepEqual(await p.evaluate(()=>window.__qaCsp.filter(v=>v.directive.startsWith('script-src')&&v.blocked==='inline')),[]);
    pass('synthetic '+role+' session preserves role visibility and CSP');
    await p.waitForFunction(role=>role==='admin'?document.querySelector('.nav-menu')?.dataset.adminGrouped==='true':!!document.querySelector('.client-nav-section'),role);
    assert.equal(await p.locator('#adminSecurityOverviewNav').evaluate(e=>e.hidden),role!=='admin');
    if(role==='admin'){
     await p.locator('#adminSecurityOverviewNav').evaluate(el=>el.click());
     await p.locator('#page-admin-security-overview').waitFor({state:'visible'});
     await p.waitForFunction(()=>document.getElementById('msSec-data-value')?.textContent==='4/4 controles');
     assert.equal(await p.locator('#msSec-backups-value').textContent(),'2/2 válidos');
     // Compare actual computed visual properties, including the legacy security link.
     for(const width of [390,1280]){
      await p.setViewportSize({width,height:844});
      const styles=await p.evaluate(()=>['adminSecurityNav','adminSecurityOverviewNav','adminActivityNav','adminMattAiNav','adminBusinessesNav'].map(id=>{
       const el=document.getElementById(id),s=getComputedStyle(el),i=getComputedStyle(el.querySelector('i'));
       return [s.minHeight,s.fontSize,s.paddingLeft,s.paddingRight,s.borderLeftWidth,s.borderLeftStyle,s.borderRadius,s.gap,i.width,i.fontSize];
      }));
      for(const style of styles)assert.deepEqual(style,styles[0]);
      assert.equal(styles[0][0],width===390?'44px':'35px');
      assert.equal(styles[0][4],'2px');
      const headings=await p.locator('.nav-menu button.admin-nav-group__toggle').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).borderLeftWidth));
      assert(headings.length>0);
      for(const border of headings)assert.equal(border,'0px');
     }
     pass('group headings have no lateral accent; subitem links keep uniform brand accent');
     assert.equal(await p.locator('.ms-easy-help').count(),0);
     pass('administrator security overview and contextual help suppression');
    }else{
     assert(await p.locator('#page-admin-security-overview').isHidden());
     assert(await p.locator('#adminSecurityOverviewNav').isHidden());
     assert.equal(await p.locator('[data-admin-nav-group]').count(),0);
     await p.locator('#adminSecurityOverviewNav').evaluate(el=>{el.hidden=false;el.click();el.hidden=true;});
     assert(await p.locator('#page-admin-security-overview').isHidden());
     pass('client cannot navigate to the platform security overview');
     if(role==='owner'){
      await p.locator('[data-page-link="movimientos"]').evaluate(el=>el.click());
      await p.locator('#page-movimientos > .ms-easy-help').waitFor({state:'visible'});
      pass('client contextual help is preserved');
     }
    }
    for(const width of [390,1280]){
     await p.setViewportSize({width,height:844});
     const actual=await p.locator('#sidebar').evaluate(el=>el.getBoundingClientRect().width);
     assert(actual<=258&&actual>150);
    }
   }finally{await context.close();}
  }
  const recovery=await fixture(browser,null);
  try{
   const p=recovery.page,phrase='Synthetic QA recovery phrase 2026',bytes=new TextEncoder().encode('{"test":true,"amount":12345}');
   const encrypted=await backupCrypto.encrypt(bytes,phrase);
   await p.goto(origin+'/backup-recovery.html',{waitUntil:'domcontentloaded'});
   await p.locator('#encryptedFile').setInputFiles({name:'synthetic.mattbk',mimeType:'application/octet-stream',buffer:Buffer.from(encrypted)});
   await p.locator('#recoveryPhrase').fill('Wrong synthetic recovery phrase');
   await p.locator('#recoverButton').click();
   await p.waitForFunction(()=>document.getElementById('recoveryStatus').textContent.includes('incorrecta'));
   pass('browser recovery rejects wrong password');
   await p.locator('#recoveryPhrase').fill(phrase);
   const pending=p.waitForEvent('download');
   await p.locator('#recoverButton').click();
   const download=await pending;
   assert.deepEqual(fs.readFileSync(await download.path()),Buffer.from(bytes));
   pass('browser recovery downloads original synthetic JSON');
  }finally{await recovery.context.close();}
 }finally{await browser.close();}
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
