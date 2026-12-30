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
 const teamMembers=[{id:'30000000-0000-4000-8000-000000000001',name:'QA Activo',email:'active@example.invalid',role:'administrator',active:true,passwordReady:true,permissions:{users:'read'}},{id:'30000000-0000-4000-8000-000000000002',name:'QA Pendiente',email:'pending@example.invalid',role:'support',active:true,passwordReady:false,permissions:{}},{id:'30000000-0000-4000-8000-000000000003',name:'QA Desactivado',email:'inactive@example.invalid',role:'technical',active:false,passwordReady:true,permissions:{}}];
 page.setDefaultTimeout(15000);
 await page.addInitScript(()=>{
  window.__qaCsp=[];
  // This is an isolated security fixture, not a CDN-availability test.
  // Only the unused Bootstrap modal/toast transport is emulated; the actual
  // application scripts and CSP still execute from the stamped HTML.
  const instance=()=>({show(){},hide(){},dispose(){}});
  window.bootstrap={Modal:{getOrCreateInstance:instance},Toast:{getOrCreateInstance:instance}};
  document.addEventListener('securitypolicyviolation',e=>{if(e.disposition==='enforce')window.__qaCsp.push({directive:e.effectiveDirective,blocked:e.blockedURI});});
 });
 await context.route('**/*',async route=>{
  const u=new URL(route.request().url());
  if(u.origin!==origin){
   return route.abort();
  }
  if(u.pathname.startsWith('/api/')){
   let response={ok:true,businesses:[],users:[],licenses:[],settings:{},branches:[],items:[],modules:[],tickets:[],addons:[],notifications:[],data:{},state:{},enabled:false,active:false},status=200;
   if(u.pathname==='/api/auth/me'){response=role?{authenticated:true,user:user(role)}:{authenticated:false};status=role?200:401;}
   else if(u.pathname==='/api/auth/status')response={adminExists:true};
   else if(u.pathname==='/api/platform-team/owner'){
    if(role!=='admin'){status=403;response={error:'No autorizado'};}
    else if(route.request().method()==='GET')response={members:teamMembers,requests:[],history:[]};
    else {const body=route.request().postDataJSON(),m=teamMembers.find(x=>x.id===body.memberId);
     if(!m){status=404;response={error:'Integrante no encontrado'};}
     else if(body.command==='suspend')m.active=false;
     else if(body.command==='reactivate')m.active=true;
     else if(body.command==='reinvite'){m.passwordReady=false;response={ok:true,invitationPath:'/equipo.html#invite='+'A'.repeat(43)};}
     else if(body.command==='delete')teamMembers.splice(teamMembers.indexOf(m),1);
    }
   }
   else if(u.pathname==='/api/admin/security'){
    if(role!=='admin'){status=403;response={error:'No autorizado'};}
    else response={summary:{active_users:2,successful_24h:5,failed_24h:1,locked_accounts:0},attempts:[],events:[],users:[],signals:{available:true,windowMinutes:60,activeConnectionBlocks:1,repeatedConnections:2,multiAccountConnections:1,recordedFailures:12}};
   }else if(u.pathname==='/api/admin/matt-ai-status')response={enabled:true,freeAvailable:false,freeReady:false,globalConfigured:true,freeEnabled:false};
   else if(u.pathname==='/api/health/ready')response={ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true}};
   else if(u.pathname==='/api/admin/health')response={metrics:{totals:{auditEvents24h:10},checks:{backups:{status:'operational',valid:2,total:2,cronFailures7d:0,businessesMissingBackup:0}}}};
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
  // Pause an optional CDN script before the actual auth gate is constructed.
  // The shipped boot layer must be visible without waiting for that dependency.
  const startup=await fixture(browser,null);
  let unblockStartup,unblockLayout;
  try{
   const p=startup.page;
   const pause=new Promise(resolve=>{unblockStartup=resolve;});
   await p.route('https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js',async route=>{await pause;await route.abort();});
   const layoutPause=new Promise(resolve=>{unblockLayout=resolve;});
   await p.route('**/client-shell.js*',async route=>{await layoutPause;await route.fallback();});
   await p.goto(origin+'/app.bundle.html',{waitUntil:'commit'});
   const boot=p.locator('#msAuthBoot');
   await boot.waitFor({state:'visible'});
   await p.waitForFunction(()=>{const img=document.querySelector('#msAuthBoot .ms-boot-logo');return img?.complete&&img.naturalWidth>0;});
   assert.equal(await p.locator('.app-shell').isVisible(),false);
   assert.match(await boot.innerText(),/Preparando tu espacio de trabajo/);
   assert.equal(await boot.locator('#msAuthBootRetry').isVisible(),false);
   const visual=()=>boot.evaluate(el=>{
    const r=el.getBoundingClientRect(),style=getComputedStyle(el);
    return {fits:r.x===0&&r.y===0&&r.width===innerWidth&&r.height===innerHeight,background:style.backgroundImage,animation:getComputedStyle(el.querySelector('.ms-boot-progress'),'::after').animationName};
   });
   assert.equal((await visual()).fits,true);
   assert.match((await visual()).background,/linear-gradient/);
   assert.equal((await visual()).animation,'msBootSweep');
   await p.emulateMedia({reducedMotion:'reduce'});
   assert.equal((await visual()).animation,'none');
   await p.setViewportSize({width:1366,height:768});
   assert.equal((await visual()).fits,true);
   unblockStartup();
   await p.locator('#authEmail').waitFor({state:'attached'});
   assert.equal(await p.locator('#authEmail').isVisible(),false,'old access markup must not paint while the design is delayed');
   assert.equal(await boot.isVisible(),true);
   unblockLayout();
   await p.locator('#authEmail').waitFor({state:'visible'});
   assert.equal(await p.locator('#authGate').getAttribute('data-ms-login-layout'),'v1');
   assert.equal(await p.locator('#loginForm').getAttribute('data-ms-login-polished'),'true');
   assert.equal(await p.locator('#msLoginLanguage').isVisible(),true);
   assert.equal(await boot.isVisible(),false);
   assert.equal(await p.locator('.app-shell').isVisible(),false);
   assert.deepEqual(await p.evaluate(()=>window.__qaCsp.filter(v=>v.directive.startsWith('script-src')&&v.blocked==='inline')),[]);
   pass('branded startup respects reduced motion and never exposes unpolished login while the design is delayed');
  }finally{unblockStartup?.();unblockLayout?.();await startup.context.close();}
  // A restored session must not flash any login screen while awaiting its actual decision.
  const restored=await fixture(browser,'owner');let unblockSession;
  try{
   const p=restored.page,paused=new Promise(resolve=>{unblockSession=resolve;});
   await p.route(origin+'/api/auth/me',async route=>{await paused;await route.fallback();});
   await p.route(origin+'/api/user/experience',route=>route.fulfill({json:{level:'complete'}}));
   const actor=user('owner');await p.addInitScript(key=>{localStorage.setItem(key,'done');},'mattsystem_tour_v1:'+encodeURIComponent(actor.businessId+':'+actor.id));
   await p.goto(origin+'/app.bundle.html',{waitUntil:'domcontentloaded'});
   await p.locator('#loginForm[data-ms-login-polished=true]').waitFor({state:'attached'});
   assert.equal(await p.locator('#authEmail').isVisible(),false);
   assert.equal(await p.locator('#msAuthBoot').isVisible(),true);
   assert.equal(await p.locator('.app-shell').isVisible(),false);
   await p.emulateMedia({reducedMotion:'no-preference'});
   await p.evaluate(()=>{
    window.__qaBootTransitions=[];
    document.addEventListener('animationend',event=>{
     if(!['msBootFinish','msBootExit'].includes(event.animationName))return;
     const boot=document.getElementById('msAuthBoot');
     window.__qaBootTransitions.push({name:event.animationName,pending:document.documentElement.getAttribute('data-ms-startup-pending'),hidden:boot.hidden,shellVisibility:getComputedStyle(document.querySelector('.app-shell')).visibility,fill:getComputedStyle(boot.querySelector('.ms-boot-progress'),'::before').transform});
    },true);
   });
   unblockSession();
   await p.locator('#msAuthBoot').waitFor({state:'hidden'});
   const transition=await p.evaluate(()=>window.__qaBootTransitions);
   assert.deepEqual(transition.map(event=>event.name),['msBootFinish','msBootExit']);
   assert.equal(transition[0].pending,'');
   assert.equal(transition[0].shellVisibility,'hidden');
   assert.equal(transition[0].fill,'matrix(1, 0, 0, 1, 0, 0)');
   assert.equal(transition[0].hidden,false);
   assert.equal(transition[1].pending,'leaving');
   assert.equal(transition[1].shellVisibility,'visible');
   assert.equal(transition[1].hidden,false);
   pass('normal-motion startup finishes its progress bar before the prepared dashboard fades in');
   assert.equal(await p.locator('#authEmail').isVisible(),false);
   assert.equal(await p.locator('.app-shell').isVisible(),true);
   assert.equal(await p.locator('body').getAttribute('data-ms-v1-shell'),'');
   pass('restored owner session transitions straight from splash to the current dashboard, without flashing login');
   await p.locator('#accountMenuToggle').click();await p.locator('#accountMenuPanel').waitFor({state:'visible'});
   assert.equal(await p.locator('#msAccountSettings').getAttribute('open'),null);
   assert.equal(await p.locator('#msAccountLanguage').isVisible(),false);
   await p.locator('#msAccountSettings>summary').click();
   assert.equal(await p.locator('#msAccountSettingsBody #msAccountLanguage').isVisible(),true);
   assert.equal(await p.locator('#msAccountSettingsBody [data-mattsystem-appearance]').isVisible(),true);
   await p.locator('#msAccountSettingsBody [data-mattsystem-appearance]').selectOption('dark');await p.waitForFunction(()=>document.documentElement.dataset.mattsystemTheme==='dark');
   await p.locator('#msAccountSettingsBody #msAccountLanguage').selectOption('pt');await p.waitForFunction(()=>document.documentElement.lang==='pt');
   await p.locator('#msAccountSettingsBody #msAccountLanguage').selectOption('es');await p.waitForFunction(()=>document.documentElement.lang==='es-PY');
   await p.locator('#msAccountSettingsBody [data-mattsystem-appearance]').selectOption('auto');
   await p.locator('#msAccountSecurity>summary').click();assert.equal(await p.locator('#msAccountSettings').getAttribute('open'),null);
   assert.equal(await p.locator('#accountPasswordButton').isVisible(),true);
   await p.keyboard.press('Escape');assert.equal(await p.locator('#accountMenuPanel').isVisible(),false);
   await p.locator('#accountMenuToggle').click();assert.equal(await p.locator('#msAccountSecurity').getAttribute('open'),null);
   await p.keyboard.press('Escape');
   pass('compact authenticated account preserves settings, security, keyboard dismissal and reset');

  }finally{unblockSession?.();await restored.context.close();}
  // Manual employee login: hold the role's interface preference after credentials are accepted.
  const manual=await fixture(browser,null);let unblockPreference;
  try{
   const p=manual.page,paused=new Promise(resolve=>{unblockPreference=resolve;});
   await p.route(origin+'/api/auth/login',route=>route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({user:user('employee')})}));
   await p.route(origin+'/api/user/employee-interface',async route=>{await paused;await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({assignedVersion:'complete',version:'complete',allowChange:false,profile:'auto'})});});
   await p.goto(origin+'/app.bundle.html',{waitUntil:'domcontentloaded'});
   await p.locator('#authEmail').fill('employee@example.invalid');await p.locator('#authPassword').fill('synthetic-password');
   await p.locator('#authLoginButton').click();
   await p.waitForFunction(()=>document.documentElement.dataset.msAuthenticated==='true'&&!!document.querySelector('#msEmployeeWorkspace[data-profile]'));
   assert.equal(await p.locator('#msAuthBoot').isVisible(),true);
   assert.equal(await p.locator('.app-shell').isVisible(),false,'legacy dashboard must stay covered while employee layout preference is pending');
   unblockPreference();
   await p.locator('#msAuthBoot').waitFor({state:'hidden'});
   assert.equal(await p.locator('.app-shell').isVisible(),true);
   assert.equal(await p.locator('#msEmployeeWorkspace').getAttribute('data-version'),'complete');
   pass('manual employee login reveals only the role-specific assigned-version dashboard');
  }finally{unblockPreference?.();await manual.context.close();}
  const guest=await fixture(browser,null);
  try{
   const p=guest.page;
   // Observe the redirect before loading the stubbed root. Waiting for the
   // whole load event can stall on nonessential resources in the runner;
   // the following form, crypto and CSP assertions prove scripts actually ran.
   await Promise.all([
    p.waitForURL(url=>url.origin===origin&&url.pathname==='/app.bundle.html',{waitUntil:'domcontentloaded',timeout:30000}),
    p.goto(origin+'/',{waitUntil:'domcontentloaded'})
   ]);
   await p.locator('#authEmail').waitFor({state:'visible'});
   await p.locator('#authPassword').waitFor({state:'visible'});
   await p.waitForFunction(()=>!!window.MattsystemBackupCrypto);
   assert.deepEqual(await p.evaluate(()=>window.__qaCsp.filter(v=>v.directive.startsWith('script-src')&&v.blocked==='inline')),[]);
   pass('stamped login renders and approved scripts execute');
   for(const theme of ['light','dark']){
    const gate=p.locator('#authGate');
    if(await gate.getAttribute('data-ms-login-palette')!==theme)await p.locator('[data-ms-login-appearance]').click();
    await p.waitForFunction(t=>document.getElementById('authGate')?.dataset.msLoginPalette===t,theme);
    const visual=await p.locator('.auth-card').evaluate(card=>({background:getComputedStyle(card).backgroundColor,logo:card.querySelector('.auth-brand-icon img').getAttribute('src'),loaded:card.querySelector('.auth-brand-icon img').complete&&card.querySelector('.auth-brand-icon img').naturalWidth>0}));
    assert.equal(visual.background,theme==='dark'?'rgb(12, 18, 48)':'rgb(245, 247, 253)');
    assert.equal(visual.logo,'/icons/icon.svg?v=4');
    assert.equal(visual.loaded,true);
   }
   pass('current login palette and versioned logo');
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
    // The overview is a detail of Centro de control, not an independent menu item.
    assert.equal(await p.locator('#adminSecurityOverviewNav').evaluate(e=>e.hidden),true);
    if(role==='admin'){
     await p.locator('#page-admin-control [data-admin-go="admin-security-overview"]').first().evaluate(el=>el.click());
     await p.locator('#page-admin-security-overview').waitFor({state:'visible'});
     assert.equal((await p.locator('#page-admin-security-overview h1').textContent()).trim(),'Centro de control');
     assert.equal((await p.locator('#adminMattAiNav span').textContent()).trim(),'MATT AI');
     assert.equal((await p.locator('#msBackupBrand').textContent()).trim(),'Respaldos');
     await p.waitForFunction(()=>document.getElementById('msSec-data-value')?.textContent==='4/4 controles');
     assert.equal(await p.locator('#msSec-backups-value').textContent(),'2/2 válidos');
     assert.equal(await p.locator('.ms-easy-help').count(),0);
     pass('administrator security overview and contextual help suppression');
     await p.setViewportSize({width:390,height:844});
     await p.locator('[data-page-link="admin-equipo-integrantes"]').evaluate(el=>el.click());
     const cards=p.locator('#msTeam-content .ms-member-card');
     await cards.first().waitFor({state:'visible'});assert.equal(await cards.count(),3);
     await p.locator('#msTeam-memberSearch').fill('pending@example.invalid');assert.equal(await cards.count(),1);
     await p.locator('#msTeam-memberSearch').fill('');
     await p.locator('#msTeam-memberFilter').selectOption('inactive');assert.equal(await cards.count(),1);
     await p.locator('#msTeam-memberFilter').selectOption('all');
     const activeCard=p.locator('[data-member-id="30000000-0000-4000-8000-000000000001"]');
     p.on('dialog',d=>d.accept());
     if(!await activeCard.locator('[data-team-action="suspend"]').isVisible()&&await activeCard.getByRole('button',{name:'Más',exact:true}).count())await activeCard.getByRole('button',{name:'Más',exact:true}).click();
     await activeCard.locator('[data-team-action="suspend"]').click();
     await activeCard.locator('[data-state="inactive"]').waitFor({state:'visible'});
     if(!await activeCard.locator('[data-team-action="reactivate"]').isVisible()&&await activeCard.getByRole('button',{name:'Más',exact:true}).count())await activeCard.getByRole('button',{name:'Más',exact:true}).click();
     await activeCard.locator('[data-team-action="reactivate"]').click();
     await activeCard.locator('[data-state="active"]').waitFor({state:'visible'});
     if(!await activeCard.locator('[data-team-action="reinvite"]').isVisible()&&await activeCard.getByRole('button',{name:'Más',exact:true}).count())await activeCard.getByRole('button',{name:'Más',exact:true}).click();
     await activeCard.locator('[data-team-action="reinvite"]').click();
     await activeCard.locator('[data-state="pending"]').waitFor({state:'visible'});
     await p.locator('#msTeam-linkPanel').waitFor({state:'visible'});
     assert.match(await p.locator('#msTeam-invitationLink').inputValue(),/equipo\.html#invite=/);
     await p.locator('#msTeam-closeLink').click();
     await p.locator('#msTeam-linkPanel').waitFor({state:'hidden'});
     if(!await activeCard.locator('[data-team-action="delete"]').isVisible()&&await activeCard.getByRole('button',{name:'Más',exact:true}).count())await activeCard.getByRole('button',{name:'Más',exact:true}).click();
     await activeCard.locator('[data-team-action="delete"]').click();
     await activeCard.waitFor({state:'detached'});assert.equal(await cards.count(),2);
     pass('team member search, status filters, suspend, reactivate, recovery and delete use owner commands');
    }else{
     assert(await p.locator('#page-admin-security-overview').isHidden());
     assert(await p.locator('#adminSecurityOverviewNav').isHidden());
     assert.equal(await p.locator('[data-admin-nav-group]').count(),0);
     await p.locator('#page-admin-control [data-admin-go="admin-security-overview"]').first().evaluate(el=>el.click());
     assert(await p.locator('#page-admin-security-overview').isHidden());
     pass('client cannot navigate to the platform security overview');
    }
   }finally{await context.close();}
  }
  // Independent pages must share the brand without changing their access or recovery behavior.
  const standalone=await fixture(browser,null);
  try{
   const p=standalone.page;
   const contrast=(a,b)=>{
    const lum=value=>{const c=value.match(/[0-9.]+/g).slice(0,3).map(n=>Number(n)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return .2126*c[0]+.7152*c[1]+.0722*c[2];};
    const x=lum(a),y=lum(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);
   };
   for(const [url,control,logo] of [
    ['/comercial.html','.hero .button:not(.secondary)','.brand img'],
    ['/equipo.html','#loginSubmit','header .brand-mark img'],
    ['/backup-recovery.html','#recoverButton',null]
   ]){
    await p.goto(origin+url,{waitUntil:'domcontentloaded'});
    await p.locator(control).waitFor({state:'visible'});
    if(logo){await p.locator(logo).waitFor({state:'visible'});await p.waitForFunction(selector=>{const i=document.querySelector(selector);return i?.complete&&i.naturalWidth>0;},logo);assert.equal(await p.locator(logo).getAttribute('src'),'/icons/icon.svg?v=4');}
    for(const theme of ['light','dark']){
     await p.emulateMedia({colorScheme:theme});
     for(const width of [320,390,768,1280]){
      await p.setViewportSize({width,height:850});
      const style=await p.locator(control).evaluate(el=>{const s=getComputedStyle(el);return {fg:s.color,bg:s.backgroundColor,height:el.getBoundingClientRect().height,overflow:document.documentElement.scrollWidth-innerWidth,bodyBg:getComputedStyle(document.body).backgroundColor};});
      assert(contrast(style.fg,style.bg)>=4.5,url+' '+theme+' '+width+' contrast: '+JSON.stringify(style));
      assert(style.overflow<=2,url+' '+theme+' '+width+' page overflow: '+JSON.stringify(style));
      if(width<=390)assert(style.height>=44,url+' '+theme+' '+width+' touch target: '+JSON.stringify(style));
      assert.equal(style.bodyBg,theme==='dark'?'rgb(11, 18, 32)':'rgb(248, 250, 252)');
     }
    }
    pass('premium standalone '+url+' in light/dark at four widths');
   }
  }finally{await standalone.context.close();}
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
main().catch(e=>{console.error(e.stack||e.message);process.exitCode=1;});
