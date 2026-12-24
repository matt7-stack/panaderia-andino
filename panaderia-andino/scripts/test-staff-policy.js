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
