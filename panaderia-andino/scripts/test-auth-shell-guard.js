'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
test('private panel is locked before scripts run',()=>{
 assert.match(html,/<html lang="es-PY" class="auth-locked">/);
 assert.match(html,/<body class="auth-locked">/);
 assert.match(html,/<div class="app-shell" hidden inert aria-hidden="true">/);
 assert.match(html,/html:not\(\[data-ms-authenticated="true"\]\) body \.app-shell/);
});
test('invalid, missing, revoked and mismatched sessions cannot reveal private shell',()=>{
 const el=()=>{const a=new Map(),c=new Set();return {hidden:false,inert:false,a,c,setAttribute:(k,v)=>a.set(k,v),removeAttribute:k=>a.delete(k),classList:{add:k=>c.add(k),remove:k=>c.delete(k)}}};
 const root=el(),body=el(),shell=el(),gate=el(),window={PanaderiaAuth:{user:null}},document={documentElement:root,body,querySelector:()=>shell};
 const source=html.split('// BEGIN MS_AUTH_SHELL_GUARD')[1].split('// END MS_AUTH_SHELL_GUARD')[0];
 const g=vm.runInNewContext(source+'\n({lockPrivateShell,unlockPrivateShell,verifiedUserCanEnter})',{document,window,gate});
 g.lockPrivateShell();assert.equal(shell.hidden,true);
 for(const user of [null,{}, {id:'a',license:{valid:false}},{id:'a',role:'admin'},{id:'a',active:false,license:{valid:true}}]){
  window.PanaderiaAuth.user=user;assert.throws(()=>g.unlockPrivateShell(user));assert.equal(shell.hidden,true);assert.equal(shell.inert,true);
 }
 const valid={id:'a',license:{valid:true}};window.PanaderiaAuth.user=valid;g.unlockPrivateShell(valid);assert.equal(shell.hidden,false);assert.equal(root.a.get('data-ms-authenticated'),'true');
 g.lockPrivateShell();assert.equal(shell.hidden,true);assert.equal(root.a.has('data-ms-authenticated'),false);
 const admin={id:'p',isPlatformAdmin:true};window.PanaderiaAuth.user=admin;g.unlockPrivateShell(admin);assert.equal(shell.inert,false);
 assert.throws(()=>g.unlockPrivateShell({...admin}));assert.equal(shell.hidden,true);
});
test('logout and back-forward cache restore explicitly lock the shell',()=>{
 assert.match(html,/this\.user = null;\s*lockPrivateShell\(\);/);
 assert.match(html,/pagehide',event=>\{if\(event\.persisted\)lockPrivateShell\(\);/);
 assert.match(html,/pageshow',event=>\{if\(event\.persisted\)\{lockPrivateShell\(\);location\.reload\(\);/);
});

test('V1 login uses approved business showcase and preserves private access controls',()=>{
 const gate=html.slice(html.indexOf("gate.innerHTML = '<aside"),html.indexOf("document.body.appendChild(gate)"));
 assert.match(gate,/Catálogo online/);
 assert.match(gate,/Recibí tu acceso/);
 assert.doesNotMatch(gate,/Facturación|Google|[a-z0-9]@gmail\.com/i);
 assert.match(html,/id="authEmail" name="email" type="email"/);
 assert.match(html,/id="authPassword" name="password" type="password"/);
 assert.match(html,/id="loginForgotAccess"/);
 assert.match(html,/id="loginActivateLicense"/);
 assert.match(html,/id="ms-v1-auth-layout"/);
});
test('V1 client AI route requires platform administrator, and team calls use scoped RPC',()=>{
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 assert.match(api,/if\(path==='\/api\/matt-ai'\)\{\s*const user=await authenticated\(req,res,true\)/);
 assert.match(api,/if\(cmd==='ai_ask'\)\{[\s\S]*?app_platform_team_member_command[\s\S]*?'read'/);
 assert.match(html,/id="mattAiButton" hidden/);
});

test('branded startup matches the root redirect, installed PWA and secure first paint',()=>{
 const index=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
 const manifest=JSON.parse(fs.readFileSync(path.join(__dirname,'../manifest.webmanifest'),'utf8'));
 const startupCss=source=>source.split('/* MATTSYSTEM_STARTUP_BEGIN */')[1].split('/* MATTSYSTEM_STARTUP_END */')[0];
 assert.equal(startupCss(index),startupCss(html));
 for(const source of [html,index]){
  assert.match(source,/class="ms-boot-logo" src="\/icons\/icon\.svg\?v=4"/);
  assert.match(source,/class="ms-boot-message" role="status">Preparando tu espacio de trabajo…/);
  assert.match(startupCss(source),/@media\(prefers-reduced-motion:reduce\)/);
  assert.match(startupCss(source),/#msAuthBoot\[hidden\]/);
 }
 assert.ok(html.indexOf('id="msAuthBoot"')<html.indexOf('<div class="app-shell"'));
 assert.match(html,/window\.PanaderiaAuthReady\.then\(\(\)=>window\.MattsystemStartup\?\.authReady\(\)/);
 assert.match(html,/html\[data-ms-startup-pending\]:not\(\[data-ms-startup-pending="leaving"\]\) :is\(#authGate,\.app-shell\)\{visibility:hidden!important/);
 assert.match(index, /const destination = '\/app.bundle.html' \+ window.location.search \+ window.location.hash;/);
 assert.match(index,/window.location.replace\(destination\);/);
 assert.match(index,/id="continueLink" href="\/app.bundle.html"/);
 assert.equal(manifest.background_color,'#101829');
 assert.equal(manifest.start_url,'/app.bundle.html');
});

test('startup only releases prepared access or the verified role-specific workspace',()=>{
 const source=html.split('<script id="ms-auth-boot-watchdog">')[1].split('</script>')[0];
 function fixture(reducedMotion=true){
  const attrs=new Set(),values=new Map(),frames=[],events={},timers=new Map();let seq=0,reload=0,skip=0,dispatches=0;
  const button=()=>({hidden:true,addEventListener(type,fn){assert.equal(type,'click');this.click=fn;}});
  const boot={hidden:false,isConnected:true,dataset:{},addEventListener(type,fn){events[type]=fn;}},message={textContent:''},retry=button(),access=button();
  const root={dataset:{},setAttribute:(k,v)=>{attrs.add(k);values.set(k,v);},removeAttribute:k=>{attrs.delete(k);values.delete(k);}},body={hasAttribute:k=>attrs.has(k)};
  const elements={msAuthBoot:boot,msAuthBootMessage:message,msAuthBootRetry:retry,msAuthBootAccess:access,authGate:{isConnected:true,classList:{contains:()=>false},dataset:{}},loginForm:{dataset:{}}};
  const page={id:'page-dashboard'},window={PanaderiaAuth:{user:null},addEventListener:(name,fn)=>events[name]=fn,dispatchEvent(){dispatches++;},matchMedia:()=>({matches:reducedMotion})};
  const document={documentElement:root,body,getElementById:id=>elements[id],querySelector:selector=>selector==='.page-view.active'?page:null,addEventListener:(name,fn)=>events[name]=fn};
  vm.runInNewContext(source,{document,window,Event:class{},location:{reload(){reload++;}},setTimeout(fn,ms){assert.ok([12000,320,240].includes(ms));timers.set(++seq,fn);return seq;},clearTimeout(id){timers.delete(id);},requestAnimationFrame(fn){frames.push(fn);return frames.length;}});
  const startup=window.MattsystemStartup;
  const frame=()=>{while(frames.length)frames.shift()()};
  const polish=()=>{elements.authGate.dataset.msLoginLayout='v1';elements['ms-v1-login-reference']={};elements.loginForm.dataset.msLoginPolished='true';elements.msLoginLanguage={};startup.check();};
  const ready=()=>events.DOMContentLoaded();
  const time=()=>{const pending=[...timers.entries()];for(const [id,t] of pending){if(timers.delete(id))t();}frame();};
  const animate=name=>{events.animationend({animationName:name,target:name==='msBootExit'?boot:{classList:{contains:x=>x==='ms-boot-progress'}},pseudoElement:name==='msBootFinish'?'::before':''});frame();};
  const client=role=>{const u={id:'qa',role};window.PanaderiaAuth.user=u;startup.beginWorkspace(u);root.dataset.msAuthenticated='true';return u};
  startup.setAccessFallback(()=>{skip++});
  return {boot,message,retry,access,attrs,values,elements,page,window,startup,frame,polish,ready,time,animate,client,state:()=>({reload,skip,dispatches,timers:timers.size})};
 }
 const guest=fixture();guest.ready();guest.startup.authReady();guest.frame();assert.equal(guest.boot.hidden,false,'legacy login must stay covered');
 guest.polish();guest.frame();assert.equal(guest.boot.hidden,true);assert.equal(guest.attrs.has('data-ms-startup-pending'),false);assert.equal(guest.state().timers,0);
 const slow=fixture();slow.ready();slow.polish();slow.frame();assert.equal(slow.boot.hidden,false,'valid auto-session must not flash login');
 slow.time();assert.equal(slow.retry.hidden,false);assert.equal(slow.access.hidden,false);assert.match(slow.message.textContent,/reintentar/);
 slow.access.click();slow.frame();assert.equal(slow.boot.hidden,true);assert.equal(slow.state().skip,1);assert.equal(slow.state().reload,0);
 const restored=fixture();restored.ready();restored.polish();const u=restored.client('admin');restored.startup.authReady();restored.frame();
 restored.attrs.add('data-ms-v1-shell');restored.startup.check();restored.frame();assert.equal(restored.boot.hidden,false,'wait for selected route');
 restored.startup.routeReady(u);restored.frame();assert.equal(restored.boot.hidden,true);
 const employee=fixture();employee.ready();employee.polish();employee.startup.authReady();employee.frame();
 employee.client('employee');employee.attrs.add('data-ms-v1-shell');employee.startup.check();employee.frame();assert.equal(employee.boot.hidden,false,'manual login must cover legacy dashboard');
 employee.elements.msEmployeeWorkspace={hidden:false,dataset:{profile:'cashier'}};employee.window.MattsystemEmployeeWorkspace={getState:()=>({loading:true})};employee.startup.check();employee.frame();assert.equal(employee.boot.hidden,false);
 employee.window.MattsystemEmployeeWorkspace.getState=()=>({loading:false});employee.startup.check();employee.frame();assert.equal(employee.boot.hidden,true);
 const animated=fixture(false);animated.ready();animated.polish();animated.startup.authReady();animated.frame();
 assert.equal(animated.boot.dataset.msBootState,'completing');assert.equal(animated.boot.hidden,false);assert.equal(animated.values.get('data-ms-startup-pending'),'');assert.equal(animated.state().dispatches,0);
 animated.startup.check();animated.frame();assert.equal(animated.boot.dataset.msBootState,'completing');
 animated.animate('msBootExit');assert.equal(animated.boot.dataset.msBootState,'completing','wrong animation event cannot reveal the screen');
 animated.animate('msBootFinish');assert.equal(animated.boot.dataset.msBootState,'leaving');assert.equal(animated.values.get('data-ms-startup-pending'),'leaving');assert.equal(animated.boot.hidden,false);assert.equal(animated.state().dispatches,0);
 animated.animate('msBootExit');assert.equal(animated.boot.hidden,true);assert.equal(animated.attrs.has('data-ms-startup-pending'),false);assert.equal(animated.state().dispatches,1);assert.equal(animated.state().timers,0);
 const fallback=fixture(false);fallback.ready();fallback.polish();fallback.startup.authReady();fallback.frame();fallback.time();assert.equal(fallback.boot.dataset.msBootState,'leaving');fallback.time();assert.equal(fallback.boot.hidden,true);
 const interrupted=fixture(false);interrupted.ready();interrupted.polish();interrupted.startup.authReady();interrupted.frame();interrupted.startup.accessError();interrupted.animate('msBootFinish');assert.equal(interrupted.boot.dataset.msBootState,'error');assert.equal(interrupted.boot.hidden,false);assert.equal(interrupted.values.get('data-ms-startup-pending'),'');assert.equal(interrupted.state().dispatches,0);
 const broken=fixture();broken.time();assert.equal(broken.retry.hidden,false);assert.equal(broken.access.hidden,true);broken.retry.click();assert.equal(broken.state().reload,1);
 assert.match(html,/window\.MattsystemStartup\?\.beginWorkspace\(user\);\s*shell.hidden=false/);
 assert.match(html,/window\.MattsystemStartup\?\.accessError\(\)/);
});
