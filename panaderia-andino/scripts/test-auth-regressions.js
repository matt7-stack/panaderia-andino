'use strict';
// In-memory regression tests for the actual API module. No network or real database.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const nearbyApi = path.resolve(__dirname, '../api/[...path].js');
const sourcePath = process.argv[2] || (fs.existsSync(nearbyApi) ? nearbyApi : path.join(__dirname, 'MATTSYSTEM-actual/panaderia-andino/api/[...path].js'));
const source = fs.readFileSync(sourcePath, 'utf8');
const SESSION_SECRET = 'test-session-key-not-a-real-credential-000000';
const USER_ID = '00000000-0000-4000-8000-000000000001';
const BUSINESS_ID = '00000000-0000-4000-8000-000000000002';
const EMPLOYEE_ID = '00000000-0000-4000-8000-000000000003';
const TEST_PASSWORD = 'synthetic-test-password';
const salt = Buffer.alloc(16, 2);
const passwordHash = 'scrypt$32768$' + salt.toString('hex') + '$' + crypto.scryptSync(TEST_PASSWORD, salt, 64, { N:32768, r:8, p:1, maxmem:64*1024*1024 }).toString('hex');
function sessionCookie() {
  const payload = Buffer.from(JSON.stringify({sub:USER_ID, sv:0, exp:Date.now()+60000})).toString('base64url');
  return 'pa_session=' + payload + '.' + crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}
function load(options = {}) {
  const queries = [], transactions = [];
  const user = {
    id:USER_ID, business_id:BUSINESS_ID, name:'Synthetic owner', email:'owner@example.invalid', role:'admin',
    active:true, is_platform_admin:false, session_version:0, license_is_valid:true, license_status:'active',
    license_modules:['users','employees'], business_modules:['users','employees'], business_industry:'general',
    permissions:{}, password_hash:passwordHash, ...options.user
  };
  const employee = {id:EMPLOYEE_ID, name:'Synthetic employee', email:'employee@example.invalid', role:'employee', active:false, permissions:{}};
  function execute(query) {
    const text = query.text;
    queries.push(text);
    if (options.offline) throw new Error('Synthetic database unavailable');
    if (text.includes("set_config('app.user_id'")) return [{}];
    if (text.includes('app_api_rate_limits')) return [{request_count:1,retry_after:300}];
    if (text.includes('pg_advisory_xact_lock')) return [{}];
    if (text.includes('FROM app_users u') && text.includes('SELECT u.id')) {
      const selected = text.split('FROM app_users u')[0];
      const result = {...user};
      // Match the server's actual projection, so a missing limit is observable.
      if (selected.includes('lic.device_limit')) result.device_limit = options.deviceLimit === undefined ? 2 : options.deviceLimit;
      return [result];
    }
    if (text.includes('app_login_attempts') || text.includes('app_login_ip_attempts')) return [];
    if (text.includes('app_platform_maintenance')) return [{active:false}];
    if (text.includes('AS allowed') && text.includes('app_device_registrations')) {
      // Fixture reflects deployed RLS: a tenant may read, but may not lock a license FOR UPDATE.
      const licenseWritable = !/FROM app_licenses[\s\S]*?LIMIT 1 FOR UPDATE/.test(text);
      return [{allowed:licenseWritable && options.registrationAllowed !== false, active_devices:options.activeDevices || 0,
        device_limit:options.deviceLimit === undefined ? 2 : options.deviceLimit, was_revoked:options.revoked === true}];
    }
    if (text.includes('active_devices') && text.includes('device_rank')) return options.deviceValid ? [{id:'synthetic-device'}] : [];
    if (text.includes('SELECT bc.modules AS configured_modules')) return [{configured_modules:['users','employees'],licensed_modules:['users','employees']}];
    if (text.includes('WITH current_license AS MATERIALIZED') && text.includes('AS license_valid')) {
      const scoped=text.includes('LOWER(BTRIM(system_name))=LOWER(BTRIM(');
      const limit=!scoped&&options.otherSystemLimit!==undefined?options.otherSystemLimit:(options.userLimit===undefined?null:options.userLimit);
      const count=options.employeeCount===undefined?2:options.employeeCount;
      const available=limit===null||count<limit;
      const reactivating=text.includes('SET active=TRUE,session_version');
      return [{license_valid:true,available,employee:available?{...employee,active:true,...(reactivating?{event_id:'event',event_type:'reactivated'}:{})}:null}];
    }
    if (text.includes('SELECT plan,user_limit FROM app_licenses')) {
      const scoped=text.includes('LOWER(BTRIM(system_name))=LOWER(BTRIM(');
      return [{plan:options.plan||'basic',user_limit:!scoped&&options.otherSystemLimit!==undefined?options.otherSystemLimit:(options.userLimit===undefined?null:options.userLimit)}];
    }
    if (text.includes('SELECT COUNT(*)::int AS total FROM app_users')) return [{total:options.employeeCount === undefined ? 2 : options.employeeCount}];
    if (text.includes('SELECT id,name,email,role,active,permissions,created_at FROM app_users')) {
      return text.includes('WHERE id=') ? [{...employee}] : [];
    }
    if (text.includes('FROM app_employee_offboarding_events')) return [];
    if (text.includes('INSERT INTO app_users(id,name,email,password_hash')) return [{...employee,active:true}];
    if (text.includes('WITH changed AS') && text.includes('SET active=TRUE,session_version')) return [{...employee,active:true,event_id:'event',event_type:'reactivated'}];
    if (text.includes('INSERT INTO app_audit_logs')) return [];
    throw new Error('Unexpected mock query: ' + text.replace(/\s+/g,' ').slice(0,180));
  }
  function neon() {
    function raw(strings, ...values) {
      const query = {text:strings.join('?'),values};
      query.then = (resolve,reject) => Promise.resolve().then(()=>execute(query)).then(resolve,reject);
      return query;
    }
    raw.transaction = async items => {
      transactions.push(items.map(item=>item.text));
      const results = [];
      for (const item of items) results.push(execute(item));
      return results;
    };
    return raw;
  }
  const module = {exports:{}};
  const context = {
    module,exports:module.exports,Buffer,URL,console:{error:()=>{}},setTimeout,clearTimeout,
    process:{env:{DATABASE_URL_RUNTIME:'postgres://synthetic-only',VERCEL_ENV:'preview',SESSION_SECRET,TENANT_CONTEXT_SECRET:'ab'.repeat(32)}},
    require:name=>name==='@neondatabase/serverless'?{neon}:require(name)
  };
  vm.runInNewContext(source + '\nmodule.exports.__audit = {currentUser};', context, {filename:sourcePath});
  return {handler:module.exports,queries,transactions};
}
async function request(instance, route, method='GET', input={}, extra={}) {
  const res={headers:{},setHeader(key,value){this.headers[key]=value;},end(text){this.body=JSON.parse(text);}};
  await instance.handler({method,url:route,query:{},body:input,headers:{host:'preview.example',origin:'https://preview.example','x-real-ip':'203.0.113.42',cookie:sessionCookie(),...extra}},res);
  return res;
}
const cases=[];
function test(name,run){cases.push({name,run});}
test('logout clears the cookie while the database is unavailable',async()=>{
  const app=load({offline:true}); const response=await request(app,'/api/auth/logout','POST');
  assert.equal(response.statusCode,200); assert.match(response.headers['Set-Cookie'].join(';'),/Max-Age=0/); assert.equal(app.queries.length,0);
});
test('logout still rejects cross-origin requests before reaching data',async()=>{
  const app=load({offline:true});const response=await request(app,'/api/auth/logout','POST',{}, {origin:'https://untrusted.example'});
  assert.equal(response.statusCode,403);assert.equal(response.headers['Set-Cookie'],undefined);assert.equal(app.queries.length,0);
});
test('a limited-license session without a device cookie is rejected',async()=>{
  const app=load(); const response=await request(app,'/api/auth/me'); assert.equal(response.statusCode,401);
});
test('a revoked device cannot reuse an existing session',async()=>{
  const app=load({deviceValid:false}); const response=await request(app,'/api/auth/me','GET',{}, {cookie:sessionCookie()+'; pa_device='+'d'.repeat(43)});
  assert.equal(response.statusCode,401);assert.ok(app.queries.some(q=>q.includes('device_rank')));
});
test('an authorized device keeps its valid session',async()=>{
  const app=load({deviceValid:true}); const response=await request(app,'/api/auth/me','GET',{}, {cookie:sessionCookie()+'; pa_device='+'d'.repeat(43)});
  assert.equal(response.statusCode,200);assert.equal(response.body.authenticated,true);
});
test('an unlimited-device license does not require a device cookie',async()=>{
  const app=load({deviceLimit:null}); const response=await request(app,'/api/auth/me'); assert.equal(response.statusCode,200);
});
test('tenant login succeeds without requiring license UPDATE permission',async()=>{
  const app=load();const response=await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:TEST_PASSWORD});
  assert.equal(response.statusCode,200); assert.ok(response.headers['Set-Cookie'].some(c=>c.startsWith('pa_device=')));
  const transaction=app.transactions.find(items=>items.some(q=>q.includes('AS allowed')));
  assert.ok(transaction);const lockAt=transaction.findIndex(q=>q.includes('pg_advisory_xact_lock'));const registrationAt=transaction.findIndex(q=>q.includes('AS allowed'));
  assert.ok(lockAt>=0 && registrationAt===lockAt+1,'lock and registration must be consecutive statements in one transaction');
  assert.doesNotMatch(transaction[registrationAt],/FROM app_licenses[\s\S]*?LIMIT 1 FOR UPDATE/);
});
test('full device quota still blocks a new device',async()=>{
  const response=await request(load({registrationAllowed:false,activeDevices:2}),'/api/auth/login','POST',{email:'owner@example.invalid',password:TEST_PASSWORD});
  assert.equal(response.statusCode,403);assert.equal(response.body.code,'DEVICE_LIMIT_REACHED');assert.equal(response.headers['Set-Cookie'],undefined);
});
test('wrong passwords cannot enter the device-registration transaction',async()=>{
  const app=load();const response=await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:'incorrect-test-password'});
  assert.equal(response.statusCode,401);assert.ok(!app.queries.some(q=>q.includes('pg_advisory_xact_lock')));
});
test('NULL user limit remains unlimited when listing employees',async()=>{
  for(const plan of ['basic','professional']) {
    const response=await request(load({deviceLimit:null,plan}),'/api/business/users');
    assert.equal(response.statusCode,200);assert.equal(response.body.limits.employeeLimit,null);assert.equal(response.body.limits.remaining,null);
  }
});
test('NULL user limit permits another employee beyond old default limits',async()=>{
  const response=await request(load({deviceLimit:null,employeeCount:5}),'/api/business/users','POST',{name:'Synthetic employee',email:'employee@example.invalid',password:TEST_PASSWORD});
  assert.equal(response.statusCode,201);
});
test('a numeric user limit still blocks creation at capacity',async()=>{
  const response=await request(load({deviceLimit:null,userLimit:2,employeeCount:2}),'/api/business/users','POST',{name:'Synthetic employee',email:'employee@example.invalid',password:TEST_PASSWORD});
  assert.equal(response.statusCode,409);
});
test('NULL user limit permits reactivation beyond old default limits',async()=>{
  const response=await request(load({deviceLimit:null,employeeCount:5}),'/api/business/users','PATCH',{id:EMPLOYEE_ID,action:'reactivate'});
  assert.equal(response.statusCode,200);assert.equal(response.body.employee.active,true);
});
test('another system license cannot replace the Mattsystem user quota',async()=>{
  const options={deviceLimit:null,userLimit:1,employeeCount:1,otherSystemLimit:null};
  const listed=await request(load(options),'/api/business/users');
  assert.equal(listed.statusCode,200);assert.equal(listed.body.limits.employeeLimit,1);
  const created=await request(load(options),'/api/business/users','POST',{name:'Synthetic employee',email:'employee@example.invalid',password:TEST_PASSWORD});
  assert.equal(created.statusCode,409);
  const reactivated=await request(load(options),'/api/business/users','PATCH',{id:EMPLOYEE_ID,action:'reactivate'});
  assert.equal(reactivated.statusCode,409);
});
test('employee creation and reactivation check capacity after the same business lock',async()=>{
  for (const [method,input] of [
    ['POST',{name:'Synthetic employee',email:'employee@example.invalid',password:TEST_PASSWORD}],
    ['PATCH',{id:EMPLOYEE_ID,action:'reactivate'}]
  ]) {
    const app=load({deviceLimit:null,userLimit:3,employeeCount:2});
    const response=await request(app,'/api/business/users',method,input);
    assert.equal(response.statusCode,method==='POST'?201:200);
    const transaction=app.transactions.find(items=>items.some(q=>q.includes('WITH current_license AS MATERIALIZED')));
    assert.ok(transaction);
    const lockAt=transaction.findIndex(q=>q.includes("'mattsystem-users:'"));
    const mutationAt=transaction.findIndex(q=>q.includes('WITH current_license AS MATERIALIZED'));
    assert.ok(lockAt>=0&&mutationAt===lockAt+1,'quota and mutation must read the post-lock snapshot');
  }
});
(async()=>{
  let failed=0;
  for(const item of cases){try{await item.run();console.log('PASS '+item.name);}catch(error){failed++;console.log('FAIL '+item.name+': '+error.message);}}
  console.log(JSON.stringify({passed:cases.length-failed,failed,total:cases.length}));
  if(failed)process.exitCode=1;
})();
