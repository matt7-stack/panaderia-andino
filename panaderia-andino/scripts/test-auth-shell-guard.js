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
