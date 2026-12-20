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
