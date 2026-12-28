const test=require('node:test'),assert=require('node:assert/strict');
const {view,route}=require('../lib/employee-interface');
const revision='11111111-2222-3333-4444-555555555555';
test('Staff choices expire on reassignment, lock or business switch',()=>{
 const policy={revision,assigned_version:'intermediate',allow_change:true};
 const prefs={employeeInterfaces:{a:{version:'complete',policyRevision:revision}}};
 assert.equal(view(null,prefs,'a').version,'simple');
 assert.equal(view(policy,prefs,'a').version,'complete');
 assert.equal(view(policy,prefs,'b').version,'intermediate');
 assert.equal(view({...policy,allow_change:false},prefs,'a').version,'intermediate');
 assert.equal(view({...policy,revision:revision.replace('1','2')},prefs,'a').version,'intermediate');
});
test('Employees cannot change owner controls or write grants',async()=>{
 const user={role:'employee',business_id:revision,id:revision};
 const deps={send:(_,code)=>code,body:()=>({version:'complete',allowChange:true})};
 assert.equal(await route('/api/business/employees/interface',{method:'PUT'},null,user,deps),403);
 assert.equal(await route('/api/user/employee-interface',{method:'PUT'},null,user,deps),400);
});

test('employee workspace coalesces refreshes without losing a forced refresh',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 const source=fs.readFileSync(path.join(__dirname,'..','employee-workspace.js'),'utf8');
 const code=source.slice(source.indexOf('  function schedule('),source.indexOf('  window.MattsystemEmployeeWorkspace'));
 const callbacks=[],calls=[];
 const ctx=vm.createContext({queued:false,queuedForce:false,requestAnimationFrame:fn=>callbacks.push(fn),sync:force=>calls.push(force)});
 vm.runInContext(code,ctx);
 ctx.schedule();ctx.schedule(true);ctx.schedule();assert.equal(callbacks.length,1);
 callbacks.shift()();assert.deepEqual(calls,[true]);
 ctx.schedule();callbacks.shift()();assert.deepEqual(calls,[true,false]);
 assert.match(source,/if \(document\.hidden \|\| !navigator\.onLine\) return getState\(\);/);
});
