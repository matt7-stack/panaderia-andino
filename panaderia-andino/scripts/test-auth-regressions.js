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
const OTHER_BUSINESS = '00000000-0000-4000-8000-000000000004';
const BACKUP_ID = '00000000-0000-4000-8000-000000000005';
const TEST_PASSWORD = 'synthetic-test-password';
const salt = Buffer.alloc(16, 2);
const passwordHash = 'scrypt$32768$' + salt.toString('hex') + '$' + crypto.scryptSync(TEST_PASSWORD, salt, 64, { N:32768, r:8, p:1, maxmem:64*1024*1024 }).toString('hex');
function sessionCookie() {
  const payload = Buffer.from(JSON.stringify({sub:USER_ID, sv:0, exp:Date.now()+60000})).toString('base64url');
  return 'pa_session=' + payload + '.' + crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
}
function load(options = {}) {
  const queries = [], transactions = [], queryValues = [];
  let passwordChecks = 0;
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
    queryValues.push(query.values);
    if (options.offline) throw new Error('Synthetic database unavailable');
    if (text.includes("set_config('app.user_id'")) return [{}];
    if (text.includes('app_api_rate_limits')) return [{request_count:1,retry_after:300}];
    if(text.includes('public.app_catalog_permission_current(')){assert.equal(query.values[0],BUSINESS_ID);return [{enabled:options.catalogEnabled!==false}];}
    if(text.includes('public.app_personal_session_touch(')&&text.includes(' AS allowed'))return [{allowed:true}];
    if(text.includes('public.app_personal_session_list('))return [{sessions:[{id:EMPLOYEE_ID,label:'Synthetic other session',is_current:false},{id:USER_ID,label:'Synthetic current session',is_current:true}]}];
    if(text.includes('public.app_personal_session_revoke(')){assert.equal(query.values[0],EMPLOYEE_ID);assert.match(query.values[1],/^[a-f0-9]{64}$/);return [{revoked:!options.sessionTargetMissing}];}
    if(text.includes('public.app_personal_session_end('))return [{revoked:true}];
    if(text.includes('SELECT public.app_admin_ops(')){assert.equal(query.values[0],options.opsCommand||'directory');assert(!Object.hasOwn(JSON.parse(query.values[1]),'currentPassword'));return [{result:options.opsResult||{businesses:[]}}];}
    if(text.includes('SELECT current_database() AS database, current_user AS database_role'))return [{database:'synthetic',database_role:'mattsystem_app'}];
    if (text.includes('pg_advisory_xact_lock')) return [{}];
    if (text.includes('FROM app_users u') && text.includes('SELECT u.id')) {
      const selected = text.split('FROM app_users u')[0];
      const result = {...user};
      // Match the server's actual projection, so a missing limit is observable.
      if (selected.includes('lic.device_limit')) result.device_limit = options.deviceLimit === undefined ? 2 : options.deviceLimit;
      if (text.includes('AS device_allowed')) {
        assert.match(text,/dr\.business_id=u\.business_id AND dr\.revoked_at IS NULL/);
        assert.match(text,/device_rank<=lic\.device_limit/);
        assert.match(text,/ORDER BY dr\.last_seen_at DESC,dr\.first_seen_at ASC,dr\.id ASC/);
        result.device_allowed=options.deviceDecisionMissing?undefined:(options.deviceValid===true && typeof query.values[0]==='string' && /^[a-f0-9]{64}$/.test(query.values[0]));
      }
      return options.accountMissing||options.sessionRevoked&&text.includes('app_personal_session_touch') ? [] : [result];
    }
    if (text.includes('WITH recent_failed_sources AS')) {
      assert.match(text,/action='auth.login_failed'/);
      assert.match(text,/INTERVAL '1 hour'/);
      assert.match(text,/COUNT\(DISTINCT NULLIF\(LOWER\(BTRIM\(details->>'email'\)\)/);
      if(options.signalsUnavailable)throw new Error('Synthetic security aggregate unavailable');
      return [{active_ip_blocks:2,active_account_blocks:3,repeated_sources:4,multi_account_sources:1,recorded_failed_1h:30,ip_address:'must-not-expose',email:'must-not-expose'}];
    }
    if(text.includes('AS total_users')&&text.includes('FROM app_users'))return [{total_users:1,active_users:1,inactive_users:0}];
    if(text.includes('AS successful_24h')&&text.includes('FROM app_audit_logs'))return [{successful_24h:8,failed_24h:30}];
    if(text.includes('FROM app_audit_logs l LEFT JOIN'))return [];
    if(text.includes('SELECT u.id,u.name,u.email,u.role,u.active,b.name AS business_name'))return [];
    if(text.includes('SELECT failures,locked_until FROM app_login_ip_attempts'))return options.ipBlocked?[{failures:12,locked_until:'2099-01-01T00:00:00Z'}]:[];
    if(text.includes('SELECT failures,locked_until FROM app_login_attempts'))return options.accountBlocked?[{failures:6,locked_until:'2099-01-01T00:00:00Z'}]:[];
    if (text.includes('app_login_attempts') || text.includes('app_login_ip_attempts')) return [];
    if (text.includes('SELECT password_hash FROM app_users')) return [{password_hash:passwordHash}];
    if (text.includes('UPDATE app_users SET password_hash') && text.includes('WHERE id=')) {
      const comparesSnapshot=text.includes('AND password_hash=')&&text.includes('AND COALESCE(session_version,0)=');
      return options.passwordChanged&&comparesSnapshot?[]:[{...user,session_version:1}];
    }
    if (text.includes('auth.other_sessions_revoked') && text.includes('UPDATE app_users SET session_version')) {
      assert.match(text,/WHERE id=\? AND active=TRUE AND password_setup_pending=FALSE/);
      assert.match(text,/AND password_hash=\? AND COALESCE\(session_version,0\)=\?/);
      assert.equal(query.values[0],USER_ID);
      assert.equal(query.values[2],0);
      return options.passwordChanged?[]:[{id:USER_ID,session_version:1}];
    }
    if (text.includes('app_platform_maintenance')) return [options.maintenance || {active:false}];
    if (text.includes('public.app_catalog_public_profile(')) {
      if(options.catalogLegacySchema&&text.includes('public.app_catalog_redirect_slug(')){const error=Error('Synthetic missing alias migration');error.code='42883';throw error;}
      if(options.catalogResult===null)return [{result:null}];
      return [{result:options.catalogResult||{acceptingOrders:false,synthetic:true}}];
    }
    if (text.includes('AS allowed') && text.includes('app_device_registrations')) {
      // Fixture reflects deployed RLS: a tenant may read, but may not lock a license FOR UPDATE.
      const licenseWritable = !/FROM app_licenses[\s\S]*?LIMIT 1 FOR UPDATE/.test(text);
      return [{allowed:licenseWritable && options.registrationAllowed !== false, active_devices:options.activeDevices || 0,
        device_limit:options.deviceLimit === undefined ? 2 : options.deviceLimit, was_revoked:options.revoked === true}];
    }
    if(text.includes('FROM app_device_registrations')&&text.includes('AS is_current')){
      assert.match(text,/WHERE business_id=\? AND user_id=\?/);
      assert.equal(query.values[1],BUSINESS_ID);assert.equal(query.values[2],USER_ID);
      return [{id:'synthetic-device',label:'Synthetic device',active:true,is_current:true,first_seen_at:'2026-12-01T10:00:00Z',last_seen_at:'2026-12-04T10:00:00Z',revoked_at:null,device_hash:'should-not-leak',user_id:USER_ID}];
    }
    if (text.includes('SELECT bc.modules AS configured_modules')) return [{configured_modules:options.modules||['users','employees'],licensed_modules:options.modules||['users','employees']}];
    if(text.includes('WITH operations AS (')){
      assert(text.includes('s.business_id=')&&text.includes('a.business_id=')&&text.includes('o.business_id=')&&text.includes('e.business_id='));
      assert(text.includes("e.event_type='gastro_account_closed'")&&text.includes("r.event_type='gastro_account_round'")&&text.includes('rank<=5'));
      assert(query.values.includes(BUSINESS_ID)&&query.values.includes(EMPLOYEE_ID));
      return [{kind:'sales',reference:'V-QA',total_count:1,created_at:'2026-12-31T13:00:00Z',amount:'10000'}];
    }
    if (text.includes('WITH current_license AS MATERIALIZED') && text.includes('AS license_valid')) {
      const scoped=text.includes('LOWER(BTRIM(system_name))=LOWER(BTRIM(');
      const limit=!scoped&&options.otherSystemLimit!==undefined?options.otherSystemLimit:(options.userLimit===undefined?null:options.userLimit);
      const count=options.employeeCount===undefined?2:options.employeeCount;
      const available=limit===null||count<limit;
      const reactivating=text.includes('SET active=TRUE,session_version');
      return [{license_valid:true,available,employee:available?{...employee,active:true,password_setup_pending:!reactivating&&query.values.includes(true),...(reactivating?{event_id:'event',event_type:'reactivated'}:{})}:null}];
    }
    if (text.includes('SELECT plan,user_limit FROM app_licenses')) {
      const scoped=text.includes('LOWER(BTRIM(system_name))=LOWER(BTRIM(');
      return [{plan:options.plan||'basic',user_limit:!scoped&&options.otherSystemLimit!==undefined?options.otherSystemLimit:(options.userLimit===undefined?null:options.userLimit)}];
    }
    if (text.includes('SELECT COUNT(*)::int AS total FROM app_users')) return [{total:options.employeeCount === undefined ? 2 : options.employeeCount}];
    if (text.includes('SELECT id,name,email,role,active,permissions,created_at')) {
      return text.includes('WHERE id=') ? (options.targetMissing?[]:[{...employee,...options.target}]) : [];
    }
    if (text.includes('app_platform_team_owner_command')) {
      const [command,payload]=query.values;
      if(options.teamForbidden)return [{result:{error:'forbidden'}}];
      if(options.teamMissing)return [{result:{error:'not_found'}}];
      assert.ok(['delete','reinvite'].includes(command));
      const input=JSON.parse(payload);
      assert.equal(input.memberId,EMPLOYEE_ID);
      if(command==='reinvite')assert.match(input.invitationHash,/^[a-f0-9]{64}$/);
      else assert.deepEqual(Object.keys(input),['memberId']);
      return [{result:{member:{id:EMPLOYEE_ID,active:command!=='delete',passwordReady:false}}}];
    }
    if (text.includes('app_manage_user_access_link')) return options.linkDenied?[]:[{kind:options.linkKind||'invitation',expires_at:'2030-01-02T00:00:00.000Z',revoked_count:1}];
    if (text.includes('app_redeem_user_access_link')) return options.linkDenied?[]:[{email:'employee@example.invalid'}];
    if (text.includes('FROM app_business_backups WHERE id=')) {
      assert.match(text,/WHERE id=\?::uuid AND business_id=\?::uuid/);
      assert.equal(query.values[2],BACKUP_ID);
      assert.equal(query.values[3],BUSINESS_ID);
      return []; // The fixture contains no copy belonging to this tenant.
    }
    if (text.includes('public.app_restore_operational_backup(')) {
      assert.equal(query.values[0],BUSINESS_ID);
      assert.equal(query.values[1],BACKUP_ID);
      throw new Error('BACKUP_NOT_FOUND');
    }
    if (text.includes('FROM app_business_backups WHERE business_id=')) {
      assert.equal(query.values[0],BUSINESS_ID);
      return [];
    }
    if (text.includes('SELECT id FROM businesses')) return [{id:BUSINESS_ID}];
    if (text.includes('FROM app_employee_interface_settings')) return [];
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
  const env={DATABASE_URL_RUNTIME:'postgres://synthetic-only',VERCEL_ENV:options.production?'production':'preview',SESSION_SECRET,TENANT_CONTEXT_SECRET:'ab'.repeat(32)};
  if(options.qa)Object.assign(env,{VERCEL_GIT_COMMIT_REF:'qa/estabilidad-respaldos-2612',MS_QA_RUNTIME_GUARD:'1',MS_QA_ISOLATED:'1',MS_QA_CREDENTIALS_READY:'1',DATABASE_URL_RUNTIME_SET_ROLE:'true',MS_QA_DATABASE_HOST:'synthetic.invalid',MS_QA_DATABASE_NAME:'qa',DATABASE_URL_RUNTIME:'postgres://synthetic:synthetic@synthetic.invalid/qa'});
  const guard=require('../lib/qa-preview-guard');
  const context = {
    module,exports:module.exports,Buffer,URL,console:{error:()=>{},warn:()=>{}},setTimeout,clearTimeout,
    process:{env},
    require:name=>name==='@neondatabase/serverless'?{neon}:name==='../lib/qa-preview-guard'?{...guard,ready:()=>guard.ready(env),assertReady:()=>guard.assertReady(env)}:name==='node:crypto'?{...crypto,scrypt:(...args)=>{passwordChecks++;return crypto.scrypt(...args);}}:require(name)
  };
  vm.runInNewContext(source + '\nmodule.exports.__audit = {currentUser};', context, {filename:sourcePath});
  return {handler:module.exports,queries,transactions,queryValues,passwordChecks:()=>passwordChecks};
}
async function request(instance, route, method='GET', input={}, extra={}) {
  const res={headers:{},setHeader(key,value){this.headers[key]=value;},end(text){this.body=text===undefined?undefined:JSON.parse(text);}};
  await instance.handler({method,url:route,query:{},body:input,headers:{host:'preview.example',origin:'https://preview.example','x-real-ip':'203.0.113.42',cookie:sessionCookie(),...extra}},res);
  return res;
}
const cases=[];
function test(name,run){cases.push({name,run});}
test('authenticated production and QA requests batch session and maintenance in one database transaction',async()=>{
  for(const env of [{production:true},{qa:true}]){
    const app=load({...env,deviceLimit:null});
    const res=await request(app,'/api/auth/sessions');
    assert.equal(res.statusCode,200);
    const sessionQueries=app.queries.filter(q=>q.includes('FROM app_users u')&&q.includes('app_personal_session_touch'));
    assert.equal(sessionQueries.length,1,'one validation per request');
    const batch=app.transactions.find(items=>items.includes(sessionQueries[0]));
    assert.ok(batch?.some(q=>q.includes('FROM app_platform_maintenance')));
    assert.equal(app.transactions.length,3,'one rate limit, one auth/maintenance, one operation');
    assert(!JSON.stringify(res.body).includes('requestMaintenance'));
    const again=await request(app,'/api/auth/sessions','GET',{}, {cookie:'invalid'});
    assert.equal(again.statusCode,401,'no authentication reuse between requests');
    assert.equal(app.queries.filter(q=>q.includes('app_personal_session_list')).length,1);
  }
});
test('batched authorization keeps maintenance, revocation, device, license and admin restrictions',async()=>{
  for(const env of [{production:true},{qa:true}]){
    const maintenance={active:true,message:'Synthetic maintenance',reason:'Test'};
    for(const [options,route,status,code] of [
      [{maintenance,deviceLimit:null},'/api/auth/devices',503,'PLATFORM_MAINTENANCE'],
      [{sessionRevoked:true,deviceLimit:null},'/api/auth/devices',401],
      [{deviceValid:false},'/api/auth/devices',401],
      [{deviceLimit:null,user:{license_is_valid:false,license_status:'suspended'}},'/api/auth/devices',403,'LICENSE_INACTIVE'],
      [{deviceLimit:null,user:{role:'employee'}},'/api/admin/operations',403]
    ]){
      const app=load({...env,...options});
      const res=await request(app,route,route.includes('/admin/')?'POST':'GET');
      assert.equal(res.statusCode,status);
      if(code)assert.equal(res.body.code,code);
      assert(!app.queries.some(q=>q.includes('AS is_current')||q.includes('public.app_admin_ops(')));
    }
    const admin=load({...env,maintenance,user:{is_platform_admin:true,business_id:null}});
    assert.equal((await request(admin,'/api/auth/devices')).statusCode,200);
  }
});
test('QA public catalog keeps signed context unprivileged even for a platform administrator',async()=>{
  const app=load({qa:true,user:{is_platform_admin:true,business_id:null}});
  const res=await request(app,'/api/catalog/public?slug=synthetic');
  assert.equal(res.statusCode,200);
  const index=app.queries.findIndex(q=>q.includes('public.app_catalog_public_profile('));
  assert.ok(index>0);
  assert.match(app.queries[index-1],/set_config\('app.user_id'/);
  assert.deepEqual(app.queryValues[index-1].slice(0,3),['','','false']);
  assert.equal((await request(app,'/api/catalog/public?slug=synthetic','GET',{}, {cookie:''})).statusCode,401);
  assert.equal(app.queries.filter(q=>q.includes('public.app_catalog_public_profile(')).length,1);
});
test('renamed catalog redirects old page path only to validated same-site canonical path',async()=>{
  const app=load({production:true,catalogResult:{business:{slug:'hamburgueseria-na-juana'},acceptingOrders:false}});
  const response=await request(app,'/catalogo/barberia-benitez','GET',{}, {cookie:''});
  assert.equal(response.statusCode,307);
  assert.equal(response.headers.Location,'/catalogo/hamburgueseria-na-juana');
  assert.match(response.headers['Cache-Control'],/no-store/);
  assert(app.queries.some(q=>q.includes('public.app_catalog_redirect_slug(')&&q.includes('public.app_catalog_public_profile(')));
  const head=await request(app,'/catalogo/barberia-benitez','HEAD',{}, {cookie:''});
  assert.equal(head.statusCode,307);assert.equal(head.headers.Location,response.headers.Location);
  const data=await request(app,'/api/catalog/public?slug=barberia-benitez','GET',{}, {cookie:''});
  assert.equal(data.statusCode,200);assert.equal(data.body.business.slug,'hamburgueseria-na-juana');
  const paused=load({production:true,catalogResult:null});
  assert.equal((await request(paused,'/catalogo/barberia-benitez','GET',{}, {cookie:''})).statusCode,404);
  const legacy=load({production:true,catalogLegacySchema:true});
  const fallback=await request(legacy,'/api/catalog/public?slug=barberia-benitez','GET',{}, {cookie:''});
  assert.equal(fallback.statusCode,200);assert(legacy.queries.some(q=>q.includes('public.app_catalog_public_profile(')&&!q.includes('public.app_catalog_redirect_slug(')));
});
test('closing other sessions requires current credentials and rotates only the authenticated account',async()=>{
  for(const user of [{role:'admin'},{role:'supervisor'},{role:'employee'},{role:'admin',is_platform_admin:true,business_id:null}]){
    const app=load({deviceLimit:null,user});
    const res=await request(app,'/api/auth/revoke-other-sessions','POST',{currentPassword:TEST_PASSWORD,userId:EMPLOYEE_ID});
    assert.equal(res.statusCode,200);assert.equal(res.body.ok,true);
    const cookie=String(res.headers['Set-Cookie']).match(/pa_session=([^;]+)/)[1];
    const claims=JSON.parse(Buffer.from(decodeURIComponent(cookie).split('.')[0],'base64url').toString('utf8'));
    assert.equal(claims.sub,USER_ID);assert.equal(claims.sv,1);
    assert(app.queries.some(q=>q.includes('auth.other_sessions_revoked')));
  }
});
test('closing other sessions rejects cross-origin requests, missing sessions and wrong passwords',async()=>{
  for(const [method,input,headers,status] of [
    ['GET',{}, {},405],
    ['POST',{currentPassword:TEST_PASSWORD},{origin:'https://untrusted.example'},403],
    ['POST',{currentPassword:TEST_PASSWORD},{cookie:''},401],
    ['POST',{}, {},400],
    ['POST',{currentPassword:'wrong-password'}, {},403]
  ]){
    const app=load({deviceLimit:null});const response=await request(app,'/api/auth/revoke-other-sessions',method,input,headers);
    assert.equal(response.statusCode,status);
    assert(!app.queries.some(q=>q.includes('auth.other_sessions_revoked')));
  }
});
test('session revocation refuses a concurrently changed account and does not issue a new cookie',async()=>{
  const app=load({deviceLimit:null,passwordChanged:true});
  const response=await request(app,'/api/auth/revoke-other-sessions','POST',{currentPassword:TEST_PASSWORD});
  assert.equal(response.statusCode,409);assert.equal(response.headers['Set-Cookie'],undefined);
});
test('team offboarding requires an authenticated platform owner and a valid member ID',async()=>{
  const route='/api/platform-team/owner';
  const input={command:'delete',memberId:EMPLOYEE_ID};
  for(const [options,body,headers,status] of [
    [{deviceLimit:null},input,{},403],
    [{user:{is_platform_admin:true,business_id:null}},input,{cookie:''},401],
    [{user:{is_platform_admin:true,business_id:null}},input,{origin:'https://untrusted.example'},403],
    [{user:{is_platform_admin:true,business_id:null}},{command:'delete',memberId:'invalid'}, {},400]
  ]){
    const app=load(options);const result=await request(app,route,'POST',body,headers);
    assert.equal(result.statusCode,status);
    assert(!app.queries.some(q=>q.includes('app_platform_team_owner_command')));
  }
  const owner={is_platform_admin:true,business_id:null};
  for(const [options,status] of [[{},200],[{teamForbidden:true},403],[{teamMissing:true},404]]){
    const app=load({user:owner,...options});
    const result=await request(app,route,'POST',input);
    assert.equal(result.statusCode,status);
    assert(app.queries.some(q=>q.includes('app_platform_team_owner_command')));
  }
  const member=load();
  const denied=await request(member,'/api/platform-team/member','POST',input);
  assert.equal(denied.statusCode,400);
  assert(!member.queries.some(q=>q.includes('app_platform_team_owner_command')));
});
test('team recovery returns a private invitation without exposing stored credentials',async()=>{
  const app=load({user:{is_platform_admin:true,business_id:null}});
  const result=await request(app,'/api/platform-team/owner','POST',{command:'reinvite',memberId:EMPLOYEE_ID});
  assert.equal(result.statusCode,200);
  assert.match(result.body.invitationPath,/^\/equipo\.html#invite=[A-Za-z0-9_-]{43}$/);
  const token=result.body.invitationPath.split('=')[1];
  const i=app.queries.findIndex(q=>q.includes('app_platform_team_owner_command'));
  assert.equal(JSON.parse(app.queryValues[i][1]).invitationHash,crypto.createHash('sha256').update(token).digest('hex'));
  assert(!JSON.stringify(result.body).includes('passwordHash'));
});
test('logout clears the cookie while the database is unavailable',async()=>{
  const app=load({offline:true}); const response=await request(app,'/api/auth/logout','POST');
  assert.equal(response.statusCode,200); assert.match(response.headers['Set-Cookie'].join(';'),/Max-Age=0/); assert.equal(response.body.serverRevoked,false);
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
test('device hash is bound in the same identity lookup, with no second device request',async()=>{
  const app=load({deviceValid:true});
  const response=await request(app,'/api/auth/me','GET',{}, {cookie:sessionCookie()+'; pa_device='+'d'.repeat(43)});
  assert.equal(response.statusCode,200);
  const indices=app.queries.map((q,i)=>q.includes('device_rank')?i:-1).filter(i=>i>=0);
  assert.equal(indices.length,1);
  assert.match(app.queries[indices[0]],/app_personal_session_touch/);
  assert.equal(app.queryValues[indices[0]][0],crypto.createHash('sha256').update('d'.repeat(43)).digest('hex'));
});
test('limited-license sessions fail closed with malformed device cookie or missing decision',async()=>{
  for(const [token,options] of [['short',{deviceValid:true}],['d'.repeat(43),{deviceValid:true,deviceDecisionMissing:true}]]){
    const response=await request(load(options),'/api/auth/me','GET',{}, {cookie:sessionCookie()+'; pa_device='+token});
    assert.equal(response.statusCode,401);
  }
});
test('disabled catalog remains hidden without invalidating the client session',async()=>{
  const app=load({deviceLimit:null,catalogEnabled:false});
  const response=await request(app,'/api/auth/me');
  assert.equal(response.statusCode,200);
  assert.equal(response.body.authenticated,true);
  assert.equal(response.body.user.businessConfig.catalogEnabled,false);
});
test('an unlimited-device license does not require a device cookie',async()=>{
  const app=load({deviceLimit:null}); const response=await request(app,'/api/auth/me'); assert.equal(response.statusCode,200);
});
test('login batches both scoped lockout checks and preserves IP priority',async()=>{
  for(const options of [{ipBlocked:true,accountBlocked:true},{accountBlocked:true}]){
    const app=load(options);
    const response=await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:TEST_PASSWORD});
    assert.equal(response.statusCode,429);
    assert.match(response.body.error,options.ipBlocked?/esta conexión/:/Demasiados intentos/);
    assert.equal(app.passwordChecks(),0);
    assert.ok(!app.queries.some(q=>q.includes('u.password_hash')));
    const batch=app.transactions.find(items=>items.some(q=>q.includes('SELECT failures,locked_until FROM app_login_ip_attempts')));
    assert.ok(batch?.some(q=>q.includes('SELECT failures,locked_until FROM app_login_attempts')));
  }
});
test('session response exposes only total timing, not phase or identity details',async()=>{
  const app=load({deviceValid:true});
  const response=await request(app,'/api/auth/me','GET',{}, {cookie:sessionCookie()+'; pa_device='+'d'.repeat(43)});
  assert.equal(response.statusCode,200);
  assert.match(response.headers['Server-Timing'],/^auth;dur=\d+$/);
  assert.ok(app.queries.some(q=>q.includes('device_rank')));
  assert.ok(app.queries.some(q=>q.includes('app_catalog_permission_current')));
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
test('employee activity is a tenant-scoped, owner-only read and validates employee identity',async()=>{
  const endpoint='/api/business/users?activity=1&id='+EMPLOYEE_ID,modules=['users','employees','sales','delivery'];
  const app=load({modules,deviceLimit:null});const result=await request(app,endpoint);
  assert.equal(result.statusCode,200);assert.deepEqual(result.body.categories,['sales','voids','orders','collections','reversals']);assert.equal(result.body.rows[0].total_count,1);
  assert.equal(result.headers['Cache-Control'],'private, no-store');
  for(const [opts,status,path] of [[{user:{role:'supervisor'}},403,endpoint],[{targetMissing:true},404,endpoint],[{},400,'/api/business/users?activity=1&id=invalid']]){
    const forbidden=load({modules,deviceLimit:null,...opts});assert.equal((await request(forbidden,path)).statusCode,status);assert(!forbidden.queries.some(q=>q.includes('WITH operations AS (')));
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
test('staff invitations use a secret fragment and send only its hash to the database',async()=>{
  const app=load({deviceLimit:null,userLimit:3,employeeCount:1});
  const response=await request(app,'/api/business/users','POST',{name:'Invited person',email:'invite@example.invalid',delivery:'link'});
  assert.equal(response.statusCode,201);assert.equal(response.body.employee.password_setup_pending,true);
  assert.equal(response.body.accessLink.delivery,'manual');
  const link=new URL(response.body.accessLink.path,'https://preview.example');
  assert.equal(link.pathname,'/app.bundle.html');assert.equal(link.search,'');
  const token=new URLSearchParams(link.hash.slice(1)).get('acceso');
  assert.match(token,/^[A-Za-z0-9_-]{43}$/);
  const digest=crypto.createHash('sha256').update(token).digest('hex');
  assert(app.queryValues.flat().includes(digest));assert(!app.queryValues.flat().includes(token));
  const transaction=app.transactions.find(items=>items.some(q=>q.includes('app_manage_user_access_link')));
  assert(transaction.some(q=>q.includes('INSERT INTO app_users')),'account and invitation are written in the same transaction');
  assert.equal(response.body.employee.password_hash,undefined);
});
test('explicit-password creation remains compatible and does not generate a link',async()=>{
  const app=load({deviceLimit:null});
  const response=await request(app,'/api/business/users','POST',{name:'Existing integration',email:'integration@example.invalid',password:TEST_PASSWORD});
  assert.equal(response.statusCode,201);assert.equal(response.body.accessLink,undefined);
  assert(!app.queries.some(q=>q.includes('app_manage_user_access_link')));
});
test('only the owner can generate or revoke staff recovery links',async()=>{
  for(const action of ['issue_access_link','revoke_access_links']){
    const denied=load({deviceLimit:null,user:{role:'supervisor'},target:{active:true}});
    assert.equal((await request(denied,'/api/business/users','PATCH',{id:EMPLOYEE_ID,action})).statusCode,403);
    assert(!denied.queries.some(q=>q.includes('app_manage_user_access_link')));
    const owner=load({deviceLimit:null,target:{active:true},linkKind:'password_reset'});
    const response=await request(owner,'/api/business/users','PATCH',{id:EMPLOYEE_ID,action});
    assert.equal(response.statusCode,200);
    if(action==='issue_access_link')assert.equal(response.body.accessLink.kind,'password_reset');
    else {assert.equal(response.body.revoked,1);assert.equal(response.body.accessLink,undefined);}
  }
});
test('inactive or foreign staff accounts never reach the recovery function',async()=>{
  for(const [options,status] of [[{target:{active:false}},409],[{targetMissing:true},404]]){
    const app=load({deviceLimit:null,...options});
    assert.equal((await request(app,'/api/business/users','PATCH',{id:EMPLOYEE_ID,action:'issue_access_link'})).statusCode,status);
    assert(!app.queries.some(q=>q.includes('app_manage_user_access_link')));
  }
});
test('platform recovery requires a platform session and an eligible business account',async()=>{
  const tenant=load({deviceLimit:null});
  assert.equal((await request(tenant,'/api/admin/users','PATCH',{id:EMPLOYEE_ID,action:'issue_access_link'})).statusCode,403);
  const admin=load({user:{is_platform_admin:true,business_id:null},linkKind:'password_reset'});
  assert.equal((await request(admin,'/api/admin/users','PATCH',{id:EMPLOYEE_ID,action:'issue_access_link'})).statusCode,200);
  const refused=load({user:{is_platform_admin:true,business_id:null},linkDenied:true});
  assert.equal((await request(refused,'/api/admin/users','PATCH',{id:USER_ID,action:'issue_access_link'})).statusCode,404);
});
test('access-link redemption validates origin, token and password before consuming it',async()=>{
  for(const [input,headers,status] of [
    [{token:'x'.repeat(43),password:TEST_PASSWORD},{origin:'https://untrusted.example'},403],
    [{token:'short',password:TEST_PASSWORD},{},400],
    [{token:'x'.repeat(44),password:TEST_PASSWORD},{},400],
    [{token:'x'.repeat(43),password:'short'},{},400]
  ]){
    const app=load();const response=await request(app,'/api/auth/access-link','POST',input,headers);
    assert.equal(response.statusCode,status);assert(!app.queries.some(q=>q.includes('app_redeem_user_access_link')));
  }
});
test('redemption uses the narrow bootstrap function and requires normal login afterwards',async()=>{
  const token='x'.repeat(43),app=load();
  const response=await request(app,'/api/auth/access-link','POST',{token,password:TEST_PASSWORD});
  assert.equal(response.statusCode,200);assert.equal(response.body.email,'employee@example.invalid');
  assert.equal(response.body.user,undefined);assert.match(response.headers['Set-Cookie'],/Max-Age=0/);
  const i=app.queries.findIndex(q=>q.includes('app_redeem_user_access_link'));
  assert.equal(app.queryValues[i][0],crypto.createHash('sha256').update(token).digest('hex'));
  assert.match(app.queryValues[i][1],/^scrypt\$32768\$[a-f0-9]{32}\$[a-f0-9]{128}$/);
  const context=app.queryValues[i-1];
  assert.equal(context[0],'');assert.equal(context[1],'');assert.equal(context[2],'false');assert.equal(context[5],'true');
  assert(!app.queries.some(q=>q.includes('app_device_registrations')||q.startsWith('UPDATE app_users')));
});
test('expired, revoked and already-used links return the same error without a session',async()=>{
  const response=await request(load({linkDenied:true}),'/api/auth/access-link','POST',{token:'x'.repeat(43),password:TEST_PASSWORD});
  assert.equal(response.statusCode,403);assert.equal(response.body.code,'ACCESS_LINK_INVALID');
  assert.equal(response.body.email,undefined);assert.equal(response.headers['Set-Cookie'],undefined);
});
test('pending invitations cannot log in or reuse a session even with a matching password',async()=>{
  const app=load({deviceLimit:null,user:{password_setup_pending:true}});
  assert.equal((await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:TEST_PASSWORD})).statusCode,401);
  assert.equal((await request(app,'/api/auth/me')).statusCode,401);
  assert(!app.queries.some(q=>q.includes('AS allowed')));
});
test('personal devices are isolated to the authenticated account in each business role',async()=>{
  for(const role of ['admin','supervisor','employee']){
    const app=load({deviceValid:true,user:{role}});
    const result=await request(app,'/api/auth/devices','GET',{}, {cookie:sessionCookie()+'; pa_device='+'d'.repeat(43)});
    assert.equal(result.statusCode,200);assert.equal(result.body.tracking,'limited');assert.equal(result.body.limit,2);
    assert.equal(result.body.devices.length,1);assert.equal(result.body.devices[0].is_current,true);
    assert.equal(result.body.devices[0].device_hash,undefined);assert.equal(result.body.devices[0].user_id,undefined);
    assert.equal(app.queries.some(q=>q.includes('UPDATE app_device_registrations')),false);
  }
});
test('personal devices do not enumerate businesses for platform admin and unlimited licenses are explicit',async()=>{
  const platform=load({deviceLimit:null,user:{is_platform_admin:true,business_id:null}});
  const p=await request(platform,'/api/auth/devices');assert.equal(p.statusCode,200);assert.equal(p.body.tracking,'platform');
  assert.equal(p.body.devices.length,0);
  assert.equal(platform.queries.some(q=>q.includes('FROM app_device_registrations')&&!q.includes('AS device_allowed')),false);
  assert.match(platform.queries.find(q=>q.includes('AS device_allowed')),/CASE WHEN u\.is_platform_admin IS NOT TRUE AND lic\.is_valid IS TRUE AND lic\.device_limit > 0 THEN/);
  const unlimited=await request(load({deviceLimit:null}),'/api/auth/devices');assert.equal(unlimited.statusCode,200);assert.equal(unlimited.body.tracking,'unlimited');assert.equal(unlimited.body.limit,null);
});
test('personal devices reject unauthenticated and mutation requests',async()=>{
  const app=load({deviceLimit:null});
  assert.equal((await request(app,'/api/auth/devices','GET',{}, {cookie:''})).statusCode,401);
  assert.equal((await request(app,'/api/auth/devices','POST',{deviceId:'synthetic-device'})).statusCode,405);
});
test('personal sessions are listed and individually revoked without rotating other sessions',async()=>{
 const app=load({deviceLimit:null,user:{is_platform_admin:true,business_id:null}});
 const list=await request(app,'/api/auth/sessions','GET');
 assert.equal(list.statusCode,200);assert.equal(list.body.sessions.length,2);
 const revoked=await request(app,'/api/auth/revoke-session','POST',{sessionId:EMPLOYEE_ID,currentPassword:TEST_PASSWORD});
 assert.equal(revoked.statusCode,200);assert.equal(revoked.body.ok,true);assert.equal(revoked.headers['Set-Cookie'],undefined);
 assert(app.queries.some(q=>q.includes('app_personal_session_revoke')));
 assert(!app.queries.some(q=>q.includes('auth.other_sessions_revoked')));
});
test('individual revocation rejects wrong password, missing session and revoked cookie',async()=>{
 const app=load({deviceLimit:null});
 assert.equal((await request(app,'/api/auth/revoke-session','POST',{sessionId:EMPLOYEE_ID,currentPassword:'wrong-password'})).statusCode,403);
 assert(!app.queries.some(q=>q.includes('app_personal_session_revoke')));
 assert.equal((await request(load({deviceLimit:null,sessionTargetMissing:true}),'/api/auth/revoke-session','POST',{sessionId:EMPLOYEE_ID,currentPassword:TEST_PASSWORD})).statusCode,409);
 assert.equal((await request(load({deviceLimit:null,sessionRevoked:true}),'/api/auth/me','GET')).statusCode,401);
});
test('database diagnostics enforce the same individual revocation and platform-owner permission',async()=>{
 const owner={is_platform_admin:true,business_id:null};
 const app=load({deviceLimit:null,user:owner});
 assert.equal((await request(app,'/api/admin/database-info')).statusCode,200);
 assert(app.queries.some(q=>q.includes('app_personal_session_touch')));
 assert.equal((await request(load({deviceLimit:null,user:owner,sessionRevoked:true}),'/api/admin/database-info')).statusCode,401);
 assert.equal((await request(load({deviceLimit:null}),'/api/admin/database-info')).statusCode,403);
});
test('additional administrator operations authenticate owner and confirm critical changes',async()=>{
 const owner={is_platform_admin:true,business_id:null};
 assert.equal((await request(load({deviceLimit:null}),'/api/admin/operations','POST',{command:'directory'})).statusCode,403);
 const app=load({deviceLimit:null,user:owner});
 assert.equal((await request(app,'/api/admin/operations','POST',{command:'directory'})).statusCode,200);
 assert.equal((await request(app,'/api/admin/operations','POST',{command:'unknown'})).statusCode,400);
 assert.equal((await request(app,'/api/admin/operations','POST',{command:'scope_save',currentPassword:'wrong-password'})).statusCode,403);
 const allowed=load({deviceLimit:null,user:owner,opsCommand:'scope_save',opsResult:{ok:true}});
 assert.equal((await request(allowed,'/api/admin/operations','POST',{command:'scope_save',currentPassword:TEST_PASSWORD,memberId:EMPLOYEE_ID,mode:'assigned',businessIds:[],approvalHours:24})).statusCode,200);
});
test('password change rejects incorrect credentials without changing the session',async()=>{
  for(const user of [{},{role:'supervisor'},{role:'employee'},{is_platform_admin:true,business_id:null}]){
    const app=load({deviceLimit:null,user});
    const response=await request(app,'/api/auth/change-password','POST',{currentPassword:'incorrect-test-password',newPassword:'another-synthetic-password'});
    assert.equal(response.statusCode,401);assert.equal(response.body.code,'CURRENT_PASSWORD_INCORRECT');
    assert.equal(response.headers['Set-Cookie'],undefined);
    assert.equal(app.queries.some(q=>q.includes('UPDATE app_users SET password_hash')),false);
  }
});
test('password change rejects missing, oversized and identical current passwords',async()=>{
  for(const currentPassword of ['', 'x'.repeat(201), TEST_PASSWORD]){
    const app=load({deviceLimit:null});
    const response=await request(app,'/api/auth/change-password','POST',{currentPassword,newPassword:TEST_PASSWORD});
    assert.equal(response.statusCode,400);
    assert.equal(response.headers['Set-Cookie'],undefined);
    assert.equal(app.queries.some(q=>q.includes('UPDATE app_users SET password_hash')),false);
  }
});
test('a stale password-change request cannot overwrite a concurrent recovery',async()=>{
  const app=load({deviceLimit:null,passwordChanged:true});
  const response=await request(app,'/api/auth/change-password','POST',{currentPassword:TEST_PASSWORD,newPassword:'another-synthetic-password'});
  assert.equal(response.statusCode,409);assert.equal(response.body.code,'ACCOUNT_ACCESS_CHANGED');
  assert.equal(response.headers['Set-Cookie'],undefined);
});
test('an unchanged credential snapshot can still change its password normally',async()=>{
  const response=await request(load({deviceLimit:null}),'/api/auth/change-password','POST',{currentPassword:TEST_PASSWORD,newPassword:'another-synthetic-password'});
  assert.equal(response.statusCode,200);assert.match(response.headers['Set-Cookie'],/pa_session=/);
});
test('all login failures use a password check and the same generic response',async()=>{
  for(const opts of [{accountMissing:true},{user:{active:false}},{user:{password_setup_pending:true}},{user:{password_hash:'malformed'}},{}]){
    const app=load(opts);
    const result=await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:'wrong-synthetic-password'});
    assert.equal(result.statusCode,401);
    assert.equal(result.body.error,'Correo o contraseña incorrectos.');
    assert.equal(app.passwordChecks(),1);
    assert.equal(result.headers['Set-Cookie'],undefined);
  }
});
test('new platform sessions expire after 12 hours without shortening client sessions',async()=>{
  for(const privileged of [true,false]){
    const app=load({deviceLimit:null,user:{is_platform_admin:privileged,business_id:privileged?null:BUSINESS_ID}});
    for(const [route,input] of [['/api/auth/login',{email:'owner@example.invalid',password:TEST_PASSWORD}],['/api/auth/revoke-other-sessions',{currentPassword:TEST_PASSWORD}],['/api/auth/change-password',{currentPassword:TEST_PASSWORD,newPassword:'synthetic-new-password-2026'}]]){
      const before=Date.now();
      const res=await request(app,route,'POST',input);
      assert.equal(res.statusCode,200);
      const seconds=privileged?43200:2592000, cookie=String(res.headers['Set-Cookie']);
      assert.match(cookie,new RegExp('Max-Age='+seconds+'(?:;|$)'));
      const token=cookie.match(/pa_session=([^;]+)/)[1];
      const claims=JSON.parse(Buffer.from(decodeURIComponent(token).split('.')[0],'base64url').toString('utf8'));
      assert(claims.exp>=before+seconds*1000&&claims.exp<=Date.now()+seconds*1000);
    }
  }
});
test('cross-origin and sibling-site requests are rejected, with isolated JSON responses',async()=>{
  for(const headers of [{'sec-fetch-site':'same-site'},{'sec-fetch-site':'cross-site'},{origin:'https://other.example'},{origin:'https://preview.example/path'}]){
    const app=load({deviceLimit:null});
    const res=await request(app,'/api/auth/me','GET',{},headers);
    assert.equal(res.statusCode,403);
    assert.equal(res.headers['Cross-Origin-Resource-Policy'],'same-origin');
    assert.match(res.headers['Content-Security-Policy'],/default-src 'none'/);
    assert.match(res.headers['X-Robots-Tag'],/noindex/);
  }
  const app=load({deviceLimit:null});
  const res=await request(app,'/api/auth/me','GET',{}, {'sec-fetch-site':'same-origin'});
  assert.equal(res.statusCode,200);
});
test('malformed and oversized session cookies cannot reach user authentication',async()=>{
  for(const cookie of ['pa_session=abc.invalid','pa_session='+ 'a'.repeat(401)+'.'+'b'.repeat(43),'pa_session=%FF','pa_session='+sessionCookie().slice('pa_session='.length)+'.extra']){
    const app=load({deviceLimit:null});
    const res=await request(app,'/api/auth/me','GET',{}, {cookie});
    assert.equal(res.statusCode,401);
    assert(!app.queries.some(q=>q.includes('FROM app_users u')));
  }
});
test('login audit uses verified edge IP instead of caller-supplied forwarded addresses',async()=>{
  const app=load({deviceLimit:null});
  const res=await request(app,'/api/auth/login','POST',{email:'owner@example.invalid',password:'wrong-synthetic-password'},{'x-forwarded-for':'198.51.100.15'});
  assert.equal(res.statusCode,401);
  const i=app.queries.findIndex(q=>q.includes('auth.login_failed'));
  assert(i>=0);
  assert(app.queryValues[i].includes('203.0.113.42'));
  assert(!app.queryValues[i].includes('198.51.100.15'));
});
test('SQL wrapper rejects ordinary strings and fabricated mutable templates',async()=>{
  const app=load({deviceLimit:null});
  const sql=app.handler._internal.db();
  assert.throws(()=>sql('SELECT 1'),/tagged SQL template/);
  assert.throws(()=>sql(['SELECT 1']),/tagged SQL template/);
  const fabricated=['SELECT ',''];
  fabricated.raw=['SELECT ',''];
  assert.throws(()=>sql(fabricated,1),/tagged SQL template/);
  assert.equal(app.queries.length,0);
  const result=await request(app,'/api/auth/me','GET',{});
  assert.equal(result.statusCode,200);
});
test('backup list ignores an attempted tenant override from a client owner',async()=>{
  const app=load({deviceLimit:null});
  const result=await request(app,'/api/business/backups','GET',{}, {'x-business-id':OTHER_BUSINESS});
  assert.equal(result.statusCode,200);
  assert.deepEqual(result.body.backups,[]);
  const i=app.queries.findIndex(q=>q.includes('FROM app_business_backups WHERE business_id='));
  assert(i>=0);
  assert.equal(app.queryValues[i][0],BUSINESS_ID);
});
test('backup download and restore cannot switch the authenticated business using request headers',async()=>{
  for(const [route,method,input] of [
    ['/api/business/backups?download='+BACKUP_ID,'GET',{}],
    ['/api/business/backups','POST',{action:'restore',backupId:BACKUP_ID,businessId:OTHER_BUSINESS}]
  ]){
    const app=load({deviceLimit:null});
    const result=await request(app,route,method,input,{'x-business-id':OTHER_BUSINESS});
    assert.equal(result.statusCode,404);
    assert.equal(result.body.code,'BACKUP_NOT_FOUND');
  }
});
test('backup endpoints reject unauthenticated accounts and restricted client roles',async()=>{
  for(const role of ['supervisor','employee']){
    const app=load({deviceLimit:null,user:{role}});
    const result=await request(app,'/api/business/backups','GET',{}, {'x-business-id':OTHER_BUSINESS});
    assert.equal(result.statusCode,403);
    assert(!app.queries.some(q=>q.includes('app_business_backups')));
  }
  const app=load({deviceLimit:null});
  const result=await request(app,'/api/business/backups','GET',{}, {cookie:''});
  assert.equal(result.statusCode,401);
  assert(!app.queries.some(q=>q.includes('app_business_backups')));
});
test('suspicious access aggregates are restricted to the platform administrator',async()=>{
  for(const user of [{role:'admin'},{role:'supervisor'},{role:'employee'}]){
    const app=load({deviceLimit:null,user});
    const res=await request(app,'/api/admin/security');
    assert.equal(res.statusCode,403);
    assert(!app.queries.some(q=>q.includes('recent_failed_sources')));
  }
  const guest=load({deviceLimit:null});
  assert.equal((await request(guest,'/api/admin/security','GET',{}, {cookie:''})).statusCode,401);
  assert(!guest.queries.some(q=>q.includes('recent_failed_sources')));
});
test('security indicators return only numeric aggregates and show unavailable on query failure',async()=>{
  for(const unavailable of [false,true]){
    const app=load({deviceLimit:null,user:{is_platform_admin:true,business_id:null},signalsUnavailable:unavailable});
    const res=await request(app,'/api/admin/security');
    assert.equal(res.statusCode,200);
    assert.equal(res.body.signals.available,!unavailable);
    if(!unavailable){
      assert.equal(res.body.signals.activeConnectionBlocks,2);
      assert.equal(res.body.signals.multiAccountConnections,1);
      assert.equal(res.body.signals.repeatedConnections,4);
      assert.equal(res.body.signals.recordedFailures,30);
      assert.equal(res.body.summary.locked_accounts,3);
    }
    assert(!JSON.stringify(res.body.signals).includes('must-not-expose'));
    assert(!JSON.stringify(res.body.signals).includes('Synthetic security aggregate unavailable'));
  }
});
test('manual PDFs require a fresh authenticated role and fail closed without the protected key',async()=>{
  for(const environment of [{production:true},{qa:true}]){
    for(const role of ['admin','supervisor','employee']){
      const app=load({...environment,deviceLimit:null,user:{role,is_platform_admin:false}});
      const denied=await request(app,'/api/manuals/administrator');
      assert.equal(denied.statusCode,403,role);
      assert.notEqual(denied.headers['Content-Type'],'application/pdf');
      const client=await request(app,'/api/manuals/client');
      assert.equal(client.statusCode,503,'client guide is unavailable without the key');
    }
    const admin=load({...environment,deviceLimit:null,user:{is_platform_admin:true}});
    assert.equal((await request(admin,'/api/manuals/administrator')).statusCode,503);
    assert.equal((await request(admin,'/api/manuals/administrator','GET',{}, {cookie:'invalid'})).statusCode,401);
    assert.equal((await request(admin,'/api/manuals/administrator','POST',{})).statusCode,405);
  }
});
(async()=>{
  let failed=0;
  for(const item of cases){try{await item.run();console.log('PASS '+item.name);}catch(error){failed++;console.log('FAIL '+item.name+': '+error.message);}}
  console.log(JSON.stringify({passed:cases.length-failed,failed,total:cases.length}));
  if(failed)process.exitCode=1;
})();
