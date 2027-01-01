'use strict';
// Handler contract tests with a synthetic database adapter. Real PostgreSQL
// entitlement changes are also exercised by test-live-admin.js when configured.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const test = require('node:test');

const sourcePath = process.argv[2] || path.resolve(__dirname, '../api/[...path].js');
const source = fs.readFileSync(sourcePath, 'utf8');
const addonSourcePath = path.resolve(__dirname, '../api/admin/business-addons.js');
const addonSource = fs.readFileSync(addonSourcePath, 'utf8');
const USER_ID = '00000000-0000-4000-8000-000000000101';
const BUSINESS_ID = '00000000-0000-4000-8000-000000000102';
const LICENSE_ID = '00000000-0000-4000-8000-000000000103';
const SESSION_SECRET = 'synthetic-admin-license-session-key-000000000';
const PASSWORD = 'synthetic-password-for-tests';
const salt = Buffer.alloc(16, 4);
const passwordHash = 'scrypt$32768$' + salt.toString('hex') + '$' +
  crypto.scryptSync(PASSWORD, salt, 64, {N:32768,r:8,p:1,maxmem:64*1024*1024}).toString('hex');

function load(options = {}) {
  const queries = [], transactions = [], addonWrites=[];
  let addonState = options.existingAddon ? {...options.existingAddon} : null;
  const user = {
    id:USER_ID,name:'Synthetic administrator',email:'qa@example.invalid',role:options.role||'admin',
    active:true,business_id:BUSINESS_ID,is_platform_admin:options.platformAdmin !== false,
    session_version:0,permissions:options.permissions||{},password_hash:passwordHash,device_limit:null,
    license_is_valid:true,license_status:'active',license_modules:['dashboard','products'],
    business_modules:['dashboard'],business_industry:'comercios_generales'
  };
  const license = {id:LICENSE_ID,business_id:BUSINESS_ID,status:'active',plan:'enterprise',modules:options.licenseModules||['dashboard','products','sales'],expires_at:'2030-01-01'};
  const activation = {
    target_id:LICENSE_ID,has_configuration:options.hasConfiguration !== false,
    other_active:options.otherActive === true,expired:options.expired === true,
    license,payment_recorded:options.paymentRecorded ? 1 : 0,renewal_replayed:options.renewalReplayed===true,renewal_cycle_valid:options.renewalCycleValid!==false
  };
  if (!activation.has_configuration || activation.other_active || options.blockExpired) activation.license = null;
  function execute(query) {
    const text = query.text;
    queries.push(query);
    if (text.includes("set_config('app.user_id'")) return [{}];
    if (text.includes('FROM app_users u') && text.includes('SELECT u.id')) {
      const result = {...user};
      if (text.includes('AS business_active')) result.business_active = options.businessActive !== false;
      return [result];
    }
    if(text.includes('public.app_catalog_permission_current(')){assert.equal(query.values[0],BUSINESS_ID);return [{enabled:options.catalogEnabled!==false}];}
    if(text.includes('public.app_personal_session_touch(')&&text.includes(' AS allowed'))return [{allowed:true}];
    if (text.includes('app_login_attempts') || text.includes('app_login_ip_attempts')) return [];
    if (text.includes('app_platform_maintenance')) return [{active:false}];
    // Model the real Neon DATE parser: a raw date is a UTC Date, while
    // to_char returns the calendar date. Assert the actual read projection.
    if (text.includes('AS renewal_revision')&&text.includes('FROM app_licenses l JOIN businesses b')) {
      assert.ok(text.includes("to_char(l.expires_at,'YYYY-MM-DD') AS expiry_calendar"));
      const day=options.expiryCalendar===undefined?'2027-12-11':options.expiryCalendar;
      return [{...license,expires_at:day===null?null:new Date(day+'T00:00:00.000Z'),expiry_calendar:day,effective_status:'active'}];
    }
    if (text.includes('SELECT id,business_id,license_code,system_name,plan,status,')&&text.includes('FROM app_licenses WHERE business_id=')) {
      assert.ok(text.includes("to_char(expires_at,'YYYY-MM-DD') AS expires_at"));
      return [{...license,expires_at:options.expiryCalendar===undefined?'2027-12-11':options.expiryCalendar}];
    }
    if (text.includes('AS license_expires_at')&&text.includes('license_info ON TRUE')&&text.includes('FROM businesses b LEFT JOIN app_business_config bc')) {
      assert.ok(text.includes("to_char(license_info.expires_at,'YYYY-MM-DD') AS license_expires_at"));
      return [{id:BUSINESS_ID,name:'Synthetic business',license_expires_at:options.expiryCalendar===undefined?'2027-12-11':options.expiryCalendar}];
    }
    if (text.includes('SELECT setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,module_prices,annual_discount_percent,permanent_price FROM app_license_plan_settings')) {
      return [{setup_amount:100,configuration_amount:0,monthly_amount:10,user_limit:null,device_limit:null,modules:['dashboard','products'],module_prices:{},annual_discount_percent:15,permanent_price:options.permanentPrice??1200}];
    }
    if (text.includes('SELECT module_key,monthly_price,setup_price,commercial_mode FROM app_module_catalog')) {
      return [{module_key:'branches',monthly_price:5,setup_price:10,commercial_mode:'addon'}];
    }
    if (text.includes('SELECT module_key,title FROM app_module_catalog')) return [{module_key:'branches',title:'Sucursales'}];
    if (/SELECT id,name(?:,active)? FROM businesses/.test(text)) {
      if(options.businessMissing||(options.businessActive===false&&text.includes('AND active=TRUE')))return [];
      return [{id:BUSINESS_ID,name:'Synthetic business',active:options.businessActive!==false}];
    }
    if (text.includes('SELECT status,modules,industry_key,config_mode,price_breakdown FROM app_quotations')) return [];
    if (text.includes('AS legacy_contract')) return [{legacy_contract:options.legacyContract!==false}];
    if (text.includes('SELECT id,is_trial FROM app_licenses')) return [];
    if (text.includes('SELECT id FROM businesses WHERE')) return options.businessMissing||options.businessActive===false?[]:[{id:BUSINESS_ID}];
    if (text.includes('SELECT bc.modules AS configured_modules')) {
      const modules=options.modules||['dashboard','products'];
      return options.hasConfiguration===false?[]:[{configured_modules:modules,licensed_modules:options.erpLicensedModules||modules}];
    }
    if (text.includes("SELECT commercial_mode FROM app_module_catalog WHERE module_key='delivery'")) return options.deliveryMode==='inactive'?[]:[{commercial_mode:options.deliveryMode||'addon'}];
    if (text.includes('SELECT 1 FROM app_business_addons')) return options.addonActive === false ? [] : [{enabled:1}];
    if (text.includes('FROM app_branches')) return options.branchAccess===false?[]:[{id:'00000000-0000-4000-8000-000000000104',code:'MAIN',name:'Synthetic main',is_main:true,active:true,can_operate:true}];
    if (/FROM app_delivery_orders|FROM app_delivery_events|FROM app_customers|FROM app_products/.test(text)) return [];
    if (text.includes('pg_advisory_xact_lock')) return [{}];
    if (/^\s*SELECT id,business_id(?:,billing_cycle,billing_term_years(?:,subscription_model)?)? FROM app_licenses\b/.test(text)) return options.missingLicense ? [] : [{id:LICENSE_ID,business_id:BUSINESS_ID,billing_cycle:options.billingCycle??null,billing_term_years:options.billingTermYears??1,subscription_model:options.subscriptionModel??null}];
    if (text.includes('SELECT target.id AS target_id')) {
      if(activation.license&&addonState&&license.modules.includes(addonState.module_key||'branches')){
        const guard=query.sql.match(/AND\s*\(\$(\d+)::boolean\s+OR\s+a\.status NOT IN \('suspended','cancelled'\)\)/i);
        const activate=!guard||query.values[Number(guard[1])-1]===true||!['suspended','cancelled'].includes(addonState.status);
        if(activate){
          addonState={...addonState,contracted:true,enabled:true,status:'active',deactivated_at:null};
          addonWrites.push({...addonState});
        }
      }
      return options.missingLicense ? [] : [activation];
    }
    if(text.includes('WITH selected_license AS MATERIALIZED')&&text.includes('INSERT INTO app_business_addons')){
      const fields=query.sql.match(/SELECT \$(\d+),\$(\d+),\$(\d+),\$(\d+),\$(\d+),\s*CASE WHEN/);
      assert.ok(fields,'addon handler must emit the contracted, enabled and status values');
      const value=index=>query.values[Number(fields[index])-1];
      addonState={...addonState,business_id:value(1),module_key:value(2),contracted:value(3),enabled:value(4),status:value(5)};
      addonWrites.push({...addonState});
      return [{...addonState}];
    }
    if (text.includes('license_created AS (')) {
      const fields=query.sql.match(/SELECT license_created\.business_id,addon\.module_key,\s*(TRUE|FALSE|\$\d+(?:::boolean)?),\s*(TRUE|FALSE|\$\d+(?:::boolean)?),CASE WHEN\s*(TRUE|FALSE|\$\d+(?:::boolean)?)/i);
      assert.ok(fields,'synthetic SQL adapter must observe the actual addon values');
      const boolean=expression=>/^true$/i.test(expression)?true:/^false$/i.test(expression)?false:query.values[Number(expression.match(/\$(\d+)/)[1])-1];
      const addon={contracted:boolean(fields[1]),enabled:boolean(fields[2]),status:boolean(fields[3])?'active':'pending'};
      // Exact state combinations from migration 058 / app_business_addons_check.
      const valid=(addon.status==='active'&&addon.contracted===true&&addon.enabled===true)||
        (addon.status==='suspended'&&addon.contracted===true&&addon.enabled===false)||
        (['pending','not_contracted','cancelled'].includes(addon.status)&&addon.contracted===false&&addon.enabled===false);
      if(!valid){const error=new Error('app_business_addons_check');error.code='23514';throw error;}
      const conflictWhere=query.sql.match(/ON CONFLICT \(business_id,module_key\) DO UPDATE SET[\s\S]*?\bWHERE\s+([\s\S]*?)\s+RETURNING module_key/i)?.[1];
      let updateExisting=true;
      if(conflictWhere){
        // Evaluate the state guard emitted by the handler; an unguarded UPSERT
        // follows PostgreSQL's overwrite behavior and must fail the regression.
        assert.match(conflictWhere,/^EXCLUDED\.status\s*=\s*'active'\s+OR\s+app_business_addons\.status\s+IN\s*\('pending','not_contracted'\)$/i);
        updateExisting=addon.status==='active'||['pending','not_contracted'].includes(addonState?.status);
      }
      if(!addonState||updateExisting){
        addonState={...addonState,...addon};
        addonWrites.push(addon);
      }
      const billing=query.sql.match(/END,(\$\d+),\$\d+,\$\d+,(\$\d+),(\$\d+),(\$\d+),\$\d+,\$\d+,\$\d+,\$\d+,\$\d+,\$\d+,\$\d+::jsonb,(\$\d+)\s+FROM commercial_context/);
      assert.ok(billing,'license must persist monthly, annual and cycle columns');
      const amountAt=i=>query.values[Number(billing[i].slice(1))-1];
      const saved={...license,status:addon.status==='active'?'active':'pending',modules:['dashboard','products','branches'],setup_amount:amountAt(1),monthly_amount:amountAt(2),annual_amount:amountAt(3),billing_cycle:amountAt(4),billing_term_years:amountAt(5)};
      return text.includes('WITH commercial_context AS')?[{active:true,available:true,has_configuration:true,other_active:false,trial_exists:false,license:saved}]:[saved];
    }
    // Historical handler fixture: it changed the license before checking configuration.
    if (text.includes('WITH renewed AS')) return [{...license,payment_recorded:activation.payment_recorded}];
    if (text.includes('SELECT expires_at<CURRENT_DATE AS expired')) return [{expired:activation.expired}];
    if (text.includes('UPDATE app_licenses SET status=')) return [license];
    if (text.includes('SELECT modules FROM app_business_config')) return activation.has_configuration ? [{modules:['dashboard']}] : [];
    if (text.includes('UPDATE app_business_config') || text.includes('UPDATE app_business_addons')) return [];
    if (text.includes('INSERT INTO app_audit_logs')) return [];
    throw new Error('Unhandled synthetic query: ' + text.replace(/\s+/g, ' ').slice(0, 150));
  }
  function neon() {
    const raw = (strings, ...values) => {
      const query = {text:strings.join('?'),sql:strings.map((part,index)=>part+(index<values.length?'$'+(index+1):'')).join(''),values};
      query.then = (resolve,reject) => Promise.resolve().then(()=>execute(query)).then(resolve,reject);
      return query;
    };
    raw.transaction = async items => {
      transactions.push(items.map(item=>item.text));
      return items.map(execute);
    };
    return raw;
  }
  const module = {exports:{}};
  vm.runInNewContext(source, {
    module,exports:module.exports,Buffer,URL,setTimeout,clearTimeout,console:{error:()=>{}},
    process:{env:{DATABASE_URL_RUNTIME:'postgres://synthetic-only',VERCEL_ENV:'preview',SESSION_SECRET,TENANT_CONTEXT_SECRET:'cd'.repeat(32)}},
    require:name=>name==='@neondatabase/serverless'?{neon}:require(name)
  }, {filename:sourcePath});
  const addonModule={exports:{}};
  vm.runInNewContext(addonSource,{
    module:addonModule,exports:addonModule.exports,URL,console:{error:()=>{}},process:{env:{}},
    require:name=>name==='../[...path].js'?module.exports:require(name)
  },{filename:addonSourcePath});
  const payload = Buffer.from(JSON.stringify({sub:USER_ID,sv:0,exp:Date.now()+60000})).toString('base64url');
  const session = 'pa_session=' + payload + '.' + crypto.createHmac('sha256',SESSION_SECRET).update(payload).digest('base64url');
  async function request(route, method, input, query={}) {
    const response = {headers:{},setHeader(key,value){this.headers[key]=value;},end(text){this.body=JSON.parse(text);}};
    const handler=route==='/api/admin/business-addons'?addonModule.exports:module.exports;
    await handler({method,url:route,query,body:input,headers:{host:'qa.example',origin:'https://qa.example',cookie:session,...(route.startsWith('/api/business/erp')&&user.is_platform_admin?{'x-business-id':BUSINESS_ID}:{})}},response);
    return response;
  }
  return {request,queries,transactions,addonWrites,get addonState(){return addonState;}};
}

test('activating a pending license commits configuration, addons and audit in the same transaction', async () => {
  const app = load();
  const response = await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'activate',durationType:'custom_days',durationDays:30});
  assert.equal(response.statusCode,200);
  assert.equal(response.body.license.id,LICENSE_ID);
  const transaction = app.transactions.find(items=>items.some(sql=>sql.includes('UPDATE app_licenses')));
  assert.ok(transaction,'activation must execute inside a transaction');
  const lockIndex = transaction.findIndex(sql=>sql.includes('pg_advisory_xact_lock'));
  const writeIndex = transaction.findIndex(sql=>sql.includes('UPDATE app_licenses'));
  assert.ok(lockIndex>=0 && writeIndex===lockIndex+1,'read/write statement must follow the business lock');
  for (const operation of ['UPDATE app_business_config','UPDATE app_business_addons','INSERT INTO app_audit_logs']) {
    assert.ok(transaction.some(sql=>sql.includes(operation)),operation+' must be committed together with activation');
  }
});

test('renewal returns the payment outcome from the same entitlement transaction', async () => {
  const app = load({paymentRecorded:true});
  const response = await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:'monthly',amount:1000});
  assert.equal(response.statusCode,200);
  assert.equal(response.body.paymentRecorded,true);
  const transaction = app.transactions.find(items=>items.some(sql=>sql.includes('UPDATE app_licenses')));
  assert.ok(transaction.some(sql=>sql.includes('INSERT INTO app_license_payments')));
  assert.ok(transaction.some(sql=>sql.includes('UPDATE app_business_config')));
});

test('renewal rejects malformed amounts, identifiers and durations before any license mutation', async () => {
  const valid={id:LICENSE_ID,action:'renew',durationType:'monthly'};
  const invalid=[
    ...[true,false,[100],{},'0x64','1e2','100.5','',-1,0.5,Number.MAX_SAFE_INTEGER+1,Infinity].map(amount=>({...valid,amount})),
    {...valid,id:[LICENSE_ID]},
    {...valid,id:'------------------------------------'},
    {...valid,durationType:'custom_days',durationDays:true},
    {...valid,durationType:'custom_days',durationDays:[30]},
    {...valid,durationType:'custom_days',durationDays:'1e2'},
    {...valid,durationType:'legacy',durationMonths:true},
    {...valid,durationType:'legacy',durationMonths:[1]}
  ];
  for (const input of invalid) {
    const app=load();
    const response=await app.request('/api/admin/licenses','PATCH',input);
    assert.equal(response.statusCode,400,JSON.stringify(input));
    assert.equal(app.queries.some(q=>q.text.includes('UPDATE app_licenses')||q.text.includes('INSERT INTO app_license_payments')),false);
  }
  for (const amount of [0,1000,'1000',undefined]){
    const response=await load().request('/api/admin/licenses','PATCH',{...valid,amount});
    assert.equal(response.statusCode,200,JSON.stringify(response.body));
  }
  const custom=await load().request('/api/admin/licenses','PATCH',{...valid,durationType:'custom_days',durationDays:'30',amount:0});
  assert.equal(custom.statusCode,200);
  assert.equal(custom.body.durationDays,30);
});

test('missing business configuration rejects activation without claiming a license was activated', async () => {
  const app = load({hasConfiguration:false});
  const response = await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'activate',durationType:'monthly'});
  assert.equal(response.statusCode,409);
  assert.equal(response.body.license,undefined);
  assert.match(response.body.error,/configuración/);
});

test('another active license blocks both activation and renewal', async () => {
  for (const action of ['activate','renew']) {
    const response = await load({otherActive:true}).request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action,durationType:'monthly'});
    assert.equal(response.statusCode,409);
    assert.equal(response.body.code,'ACTIVE_LICENSE_EXISTS');
  }
});

test('setting status active cannot bypass expiry or active-license checks', async () => {
  const expired = await load({expired:true,blockExpired:true}).request('/api/admin/licenses','PATCH',{id:LICENSE_ID,status:'active'});
  assert.equal(expired.statusCode,409);
  assert.match(expired.body.error,/Renovar/);
  const duplicate = await load({otherActive:true}).request('/api/admin/licenses','PATCH',{id:LICENSE_ID,status:'active'});
  assert.equal(duplicate.statusCode,409);
  assert.equal(duplicate.body.code,'ACTIVE_LICENSE_EXISTS');
});

test('invalid activation duration is rejected before license writes', async () => {
  const app = load();
  const response = await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'activate',durationType:'custom_days',durationDays:0});
  assert.equal(response.statusCode,400);
  assert.equal(app.queries.some(query=>query.text.includes('UPDATE app_licenses')),false);
});

test('business users cannot activate platform licenses', async () => {
  const app = load({platformAdmin:false});
  const response = await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'activate',durationType:'monthly'});
  assert.equal(response.statusCode,403);
  assert.equal(app.queries.some(query=>query.text.includes('UPDATE app_licenses')),false);
});

test('inactive business login rejects valid credentials without issuing a session', async () => {
  const app = load({platformAdmin:false,businessActive:false});
  const response = await app.request('/api/auth/login','POST',{email:'qa@example.invalid',password:PASSWORD});
  assert.equal(response.statusCode,403);
  assert.equal(response.body.code,'BUSINESS_INACTIVE');
  assert.equal(response.headers['Set-Cookie'],undefined);
  assert.equal(app.queries.some(query=>query.text.includes('app_device_registrations')),false);
});

test('inactive-business status is not revealed for an incorrect password', async () => {
  const response = await load({platformAdmin:false,businessActive:false}).request('/api/auth/login','POST',{email:'qa@example.invalid',password:'incorrect-synthetic-password'});
  assert.equal(response.statusCode,401);
  assert.equal(response.body.code,undefined);
  assert.equal(response.headers['Set-Cookie'],undefined);
});

test('active business owners and platform administrators can still log in', async () => {
  for (const options of [{platformAdmin:false,businessActive:true},{platformAdmin:true,businessActive:false}]) {
    const response = await load(options).request('/api/auth/login','POST',{email:'qa@example.invalid',password:PASSWORD});
    assert.equal(response.statusCode,200);
    assert.ok(response.headers['Set-Cookie']);
  }
});

test('ERP context GET groups active tenant, license and authorized branches in one signed transaction',async()=>{
  const url='/api/business/erp?module=products&branchContext=1';
  for(const [opts,status,code] of [
    [{},200], [{businessMissing:true},404], [{modules:['cash']},403,'MODULE_NOT_INCLUDED'],
    [{erpLicensedModules:['cash']},403,'MODULE_NOT_LICENSED'], [{branchAccess:false},403],
    [{role:'employee',permissions:{}},403],
    [{role:'employee',permissions:{'products.view':true}},200],
  ]){
    const app=load({platformAdmin:false,...opts});
    const response=await app.request(url,'GET',{});
    assert.equal(response.statusCode,status,JSON.stringify(response.body));
    if(code)assert.equal(response.body.code,code);
    const batches=app.transactions.filter(items=>items.some(q=>q.includes('SELECT id FROM businesses WHERE')));
    assert.equal(batches.length,1);
    assert.equal(batches[0].length,4,'signed context + three reads');
    assert.match(batches[0][0],/set_config\('app.user_id'/);
    assert.match(batches[0][2],/app_business_config/);
    assert.match(batches[0][3],/FROM app_branches/);
    if(opts.role==='employee')assert.match(batches[0][3],/app_user_branch_access[\s\S]*a.can_view=TRUE/);
    if(status===403||status===404)assert.equal(response.body.branches,undefined);
  }
  const staff=load({platformAdmin:false,role:'employee',permissions:{'products.view':true}});
  assert.equal((await staff.request(url+'&branchId=unauthorized','GET',{})).statusCode,403);
  assert.equal((await staff.request(url+'&branchId=all','GET',{})).statusCode,403);
  const platform=load();
  assert.equal((await platform.request(url,'GET',{})).statusCode,200);
  assert.equal(platform.transactions.find(t=>t.some(q=>q.includes('SELECT id FROM businesses WHERE'))).length,3);
});

test('ERP write checks remain sequential and suspended addon reads do not resolve branches',async()=>{
  const app=load({platformAdmin:false,modules:['products'],erpLicensedModules:['cash']});
  const denied=await app.request('/api/business/erp','POST',{module:'products'});
  assert.equal(denied.statusCode,403);
  assert.equal(denied.body.code,'MODULE_NOT_LICENSED');
  assert.equal(app.queries.some(q=>q.text.includes('FROM app_branches')),false);
  const batch=app.transactions.find(t=>t.some(q=>q.includes('SELECT id FROM businesses WHERE')));
  assert.equal(batch.length,2);
});

test('suspended branch and delivery addons deny ERP even while their modules remain licensed', async () => {
  for (const module of ['branches','delivery']) {
    const app=load({platformAdmin:false,modules:['branches','delivery'],addonActive:false});
    const response=await app.request('/api/business/erp?module='+module,'GET',{});
    assert.equal(response.statusCode,403);
    assert.equal(response.body.code,'ADDON_INACTIVE');
    assert.equal(app.queries.some(query=>query.text.includes('FROM app_branches')),false);
  }
});

test('included order operations use the actual license, not a legacy addon record', async () => {
  const allowed=load({platformAdmin:false,modules:['products','sales','inventory','cash','delivery'],deliveryMode:'core',addonActive:false});
  const ok=await allowed.request('/api/business/erp?module=delivery&branchContext=1','GET',{});
  assert.equal(ok.statusCode,200);
  assert.equal(ok.body.branches.length,1);
  assert.equal(allowed.queries.some(q=>q.text.includes('SELECT 1 FROM app_business_addons')),false);
  const unlicensed=load({platformAdmin:false,modules:['cash','products','sales','inventory'],deliveryMode:'core',addonActive:true});
  const denied=await unlicensed.request('/api/business/erp?module=delivery&branchContext=1','GET',{});
  assert.equal(denied.statusCode,403);
  assert.equal(denied.body.code,'MODULE_NOT_INCLUDED');
  const inactive=load({platformAdmin:false,modules:['delivery'],deliveryMode:'inactive',addonActive:true});
  const unavailable=await inactive.request('/api/business/erp?module=delivery&branchContext=1','GET',{});
  assert.equal(unavailable.statusCode,403);
  assert.equal(unavailable.body.code,'MODULE_NOT_INCLUDED');
});

test('an active branches addon still permits the owner to read the branch selector', async () => {
  const response=await load({platformAdmin:false,modules:['branches'],addonActive:true}).request('/api/business/erp?module=branches','GET',{});
  assert.equal(response.statusCode,200);
  assert.equal(response.body.branches.length,1);
});

test('issuing licenses with addons satisfies the deployed pending and active state constraint', async () => {
  for (const status of ['pending','active','suspended']) {
    const app=load();
    const response=await app.request('/api/admin/licenses','POST',{
      businessId:BUSINESS_ID,plan:'enterprise',status,durationType:'monthly',additionalModules:['branches']
    });
    assert.equal(response.statusCode,201,JSON.stringify(response.body));
    assert.deepEqual(app.addonWrites,[{status:status==='active'?'active':'pending',contracted:status==='active',enabled:status==='active'}]);
  }
});

test('a future pending license preserves existing active, suspended and cancelled addon contracts', async () => {
  for(const status of ['active','suspended','cancelled']){
    const existingAddon={status,contracted:status!=='cancelled',enabled:status==='active',contracted_at:'2026-01-01',updated_at:'2026-02-01'};
    const app=load({existingAddon});
    const response=await app.request('/api/admin/licenses','POST',{
      businessId:BUSINESS_ID,plan:'enterprise',status:'pending',durationType:'monthly',additionalModules:['branches']
    });
    assert.equal(response.statusCode,201,JSON.stringify(response.body));
    assert.deepEqual(app.addonState,existingAddon,'a pending license must not change the '+status+' addon');
    assert.equal(app.addonWrites.length,0,'existing contract metadata must also remain untouched');
  }
});

test('renewing the base license preserves suspended and cancelled addon contracts', async () => {
  for(const status of ['suspended','cancelled']){
    const existingAddon={module_key:'branches',status,contracted:status==='suspended',enabled:false,deactivated_at:'2026-02-01'};
    const app=load({existingAddon,licenseModules:['dashboard','branches']});
    const response=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:'monthly'});
    assert.equal(response.statusCode,200);
    assert.deepEqual(app.addonState,existingAddon,'renewal must preserve the '+status+' addon contract');
    assert.equal(app.addonWrites.length,0);
  }
});

test('explicit license activation can still restore licensed addons', async () => {
  for(const input of [{action:'activate',durationType:'monthly'},{status:'active'}]){
    for(const status of ['suspended','cancelled']){
      const app=load({existingAddon:{module_key:'branches',status,contracted:status==='suspended',enabled:false},licenseModules:['dashboard','branches']});
      const response=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,...input});
      assert.equal(response.statusCode,200);
      assert.equal(app.addonState.status,'active');
      assert.equal(app.addonState.contracted,true);
      assert.equal(app.addonState.enabled,true);
    }
  }
});

test('addons can be suspended or cancelled while the business remains inactive', async () => {
  for(const status of ['suspended','cancelled']){
    const app=load({businessActive:false,existingAddon:{module_key:'branches',status:'active',contracted:true,enabled:true}});
    const response=await app.request('/api/admin/business-addons','PUT',{businessId:BUSINESS_ID,moduleKey:'branches',status});
    assert.equal(response.statusCode,200,JSON.stringify(response.body));
    assert.equal(app.addonState.status,status);
    assert.equal(app.addonState.enabled,false);
    assert.equal(app.queries.some(query=>query.text.includes('UPDATE businesses')),false);
  }
});

test('activating an addon for an inactive business returns an explicit conflict without writes', async () => {
  const app=load({businessActive:false});
  const response=await app.request('/api/admin/business-addons','PUT',{businessId:BUSINESS_ID,moduleKey:'branches',status:'active',contractConfirmed:true});
  assert.equal(response.statusCode,409);
  assert.equal(response.body.code,'BUSINESS_INACTIVE');
  assert.match(response.body.error,/reactiv|desactiv/i);
  assert.equal(app.addonWrites.length,0);
});

test('explicit commercial billing cycle rejects incompatible renewal before writes', async () => {
  for (const [billingCycle,wrongTerm,correctTerm] of [['monthly','year_1','monthly'],['annual','monthly','year_1'],['permanent','monthly','permanent']]) {
    const app=load({billingCycle});
    const bad=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:wrongTerm,amount:0});
    assert.equal(bad.statusCode,409);
    assert.equal(app.queries.some(q=>q.text.includes('UPDATE app_licenses')||q.text.includes('INSERT INTO app_license_payments')),false);
    const good=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:correctTerm,amount:0});
    assert.equal(good.statusCode,200);
  }
});

test('renewals preserve the remaining term and guard request replay in the locked transaction',async()=>{
 const key='12345678-1234-4123-8123-123456789abc';
 const input={id:LICENSE_ID,action:'renew',durationType:'monthly',amount:1000,renewalRequestId:key};
 const app=load(),response=await app.request('/api/admin/licenses','PATCH',input);
 assert.equal(response.statusCode,200);
 const q=app.queries.find(q=>q.text.includes('SELECT target.id AS target_id'));
 assert.match(q.text,/GREATEST\(CURRENT_DATE,l\.expires_at\)/);
 assert.match(q.text,/t\.renewal_base \+/);
 assert.match(q.text,/AND NOT t\.renewal_replayed AND t\.renewal_cycle_valid/);
 assert.ok(q.values.includes(key));
 const replay=await load({renewalReplayed:true}).request('/api/admin/licenses','PATCH',input);
 assert.equal(replay.statusCode,409);assert.equal(replay.body.code,'RENEWAL_ALREADY_RECORDED');
 const changed=await load({renewalCycleValid:false}).request('/api/admin/licenses','PATCH',input);
 assert.equal(changed.statusCode,409);assert.equal(changed.body.code,'RENEWAL_CYCLE_CHANGED');
 const invalid=load();assert.equal((await invalid.request('/api/admin/licenses','PATCH',{...input,renewalRequestId:'bad'})).statusCode,400);
 assert.equal(invalid.queries.some(q=>q.text.includes('UPDATE app_licenses')),false);
});

test('safe renewal interface pins request and revision and prevents uncertain payment retries',async()=>{
 const html=fs.readFileSync(path.resolve(__dirname,'../app.bundle.html'),'utf8');
 const helper=html.split('// BEGIN SAFE_LICENSE_RENEWAL')[1].split('// END SAFE_LICENSE_RENEWAL')[0];
 const user={isPlatformAdmin:true},license={id:LICENSE_ID,status:'active',billing_cycle:'monthly',renewal_revision:'2026-12-09 10:00:00.123456+00',business_name:'QA'};
 const calls=[],alerts=[];let failure=true,refresh=0;
 const context=vm.createContext({window:{PanaderiaAuth:{user},confirm:()=>true},crypto:{randomUUID:()=> '12345678-1234-4123-8123-123456789abc'},licenseContextReady:true,licensePresentationUser:user,platformLicenseRows:[license],prompt:()=> '1000',alert:m=>alerts.push(m),licenseTermLabel:()=> 'mensual',chooseLicenseTerm:()=>{throw Error('fixed billing cycle must be respected');},loadLicenses:async()=>{refresh++;return true;},api:async(_path,options)=>{calls.push(JSON.parse(options.body));if(failure)throw Error('network');return {license:{id:LICENSE_ID,status:'active'},paymentRecorded:true};}});
 vm.runInContext(helper,context);
 const button={dataset:{id:LICENSE_ID},disabled:false};
 await context.submitSafeLicenseRenewal(button);
 assert.equal(calls.length,1);assert.equal(button.disabled,false);assert.match(alerts.at(-1),/No registres otro pago/);
 failure=false;
 await context.submitSafeLicenseRenewal(button);
 assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].renewalRevision,license.renewal_revision);assert.equal(refresh,1);
 assert.match(alerts.at(-1),/correctamente/);
});


test('annual issuance includes addons and applies catalog discount without monthly billing',async()=>{
  const app=load();const response=await app.request('/api/admin/licenses','POST',{businessId:BUSINESS_ID,plan:'enterprise',status:'active',durationType:'year_1',additionalModules:['branches']});
  assert.equal(response.statusCode,201,JSON.stringify(response.body));
  assert.equal(response.body.license.billing_cycle,'annual');assert.equal(response.body.license.monthly_amount,0);assert.equal(response.body.license.annual_amount,153);assert.equal(response.body.license.billing_term_years,1);
});


test('prepaid terms from two to five years keep the discounted annual rate and exact contract duration',async()=>{
  for(let years=2;years<=5;years++){
    const app=load(),response=await app.request('/api/admin/licenses','POST',{businessId:BUSINESS_ID,plan:'enterprise',status:'active',durationType:'year_'+years,additionalModules:['branches']});
    assert.equal(response.statusCode,201,JSON.stringify(response.body));
    const l=response.body.license;
    assert.equal(l.billing_cycle,'annual');assert.equal(l.billing_term_years,years);
    assert.equal(l.monthly_amount,0);assert.equal(l.annual_amount,153);
    assert.equal(l.annual_amount*l.billing_term_years,153*years);
    const q=app.queries.find(q=>q.text.includes('license_created AS ('));
    assert.ok(q.values.includes(years*12));assert.match(q.text,/INTERVAL '1 month'/);
    assert.match(q.text,/billing_term_years=EXCLUDED.billing_term_years/);
  }
});

test('permanent issuance uses the permanent catalog price and only addon recurring charges',async()=>{
  const payload={businessId:BUSINESS_ID,plan:'enterprise',status:'active',durationType:'permanent',additionalModules:['branches']};
  const app=load(),response=await app.request('/api/admin/licenses','POST',payload);
  assert.equal(response.statusCode,201,JSON.stringify(response.body));
  const l=response.body.license;assert.equal(l.billing_cycle,'permanent');assert.equal(l.setup_amount,1210);assert.equal(l.monthly_amount,5);assert.equal(l.annual_amount,0);
  assert.match(app.queries.find(q=>q.text.includes('license_created AS (')).text,/='permanent' THEN NULL/);
  const invalid=load({permanentPrice:0});
  assert.equal((await invalid.request('/api/admin/licenses','POST',payload)).statusCode,409);
  assert.equal(invalid.queries.some(q=>q.text.includes('license_created AS (')),false);
});

test('multi-year renewal refuses a shorter term and accepts the same contracted term',async()=>{
  for(let years=2;years<=5;years++){
    const app=load({billingCycle:'annual',billingTermYears:years});
    const wrong=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:'year_1',amount:0});
    assert.equal(wrong.statusCode,409);
    assert.equal(app.queries.some(q=>q.text.includes('UPDATE app_licenses')),false);
    const ok=await app.request('/api/admin/licenses','PATCH',{id:LICENSE_ID,action:'renew',durationType:'year_'+years,amount:0});
    assert.equal(ok.statusCode,200,JSON.stringify(ok.body));
    const q=app.queries.find(q=>q.text.includes('SELECT target.id AS target_id'));
    assert.ok(q.values.includes(years*12));assert.match(q.text,/COALESCE\(l\.billing_term_years,1\)/);
  }
});

test('license table formats full period and permanent amount without false base monthly charge',()=>{
  const html=fs.readFileSync(path.resolve(__dirname,'../app.bundle.html'),'utf8');
  const helper=html.split('\n').find(l=>l.includes("const amount=x=>x.billing_cycle==='annual'"));
  assert.ok(helper);
  const amount=vm.runInNewContext(helper+'\namount',{licenseUiMoney:x=>String(x)});
  assert.equal(amount({billing_cycle:'annual',annual_amount:153,billing_term_years:3,monthly_amount:0}),'459 / 3 años');
  assert.equal(amount({billing_cycle:'annual',annual_amount:153,monthly_amount:0}),'153 / año');
  assert.equal(amount({billing_cycle:'permanent',setup_amount:1200,monthly_amount:0}),'1200 · pago único');
  assert.equal(amount({billing_cycle:'permanent',setup_amount:1210,monthly_amount:5}),'1210 · pago único + 5 / mes en complementos');
  assert.equal(amount({billing_cycle:'monthly',monthly_amount:15}),'15 / mes');
});

test('a fresh standard subscription cannot bypass the verified initial payment flow',async()=>{for(const status of ['active','pending','suspended']){const app=load({legacyContract:false});const r=await app.request('/api/admin/licenses','POST',{businessId:BUSINESS_ID,plan:'enterprise',status,durationType:'monthly'});assert.equal(r.statusCode,409);assert.equal(r.body.code,'VERIFIED_SUBSCRIPTION_REQUIRED');assert.equal(app.transactions.some(t=>t.some(s=>s.includes('INSERT INTO app_licenses'))),false);}});

// Same date-only value on the list, business profile and edit view; null stays null.
test('administrative license reads preserve calendar days, leap days and permanent expiry', async () => {
  for (const day of ['2027-12-11','2028-02-29',null]) {
    const app=load({expiryCalendar:day});
    const list=await app.request('/api/admin/licenses','GET');
    assert.equal(list.statusCode,200);
    assert.equal(list.body.licenses[0].expires_at,day);
    assert.equal(Object.hasOwn(list.body.licenses[0],'expiry_calendar'),false);
    const profile=await app.request('/api/admin/businesses','GET');
    assert.equal(profile.statusCode,200);
    assert.equal(profile.body.businesses[0].license_expires_at,day);
    const edit=await app.request('/api/admin/business-license','GET',undefined,{businessId:BUSINESS_ID});
    assert.equal(edit.statusCode,200);
    assert.equal(edit.body.license.expires_at,day);
    assert.equal(app.queries.some(q=>/\b(?:UPDATE|INSERT INTO|DELETE FROM)\s+(?:public\.)?app_licenses\b/i.test(q.text)),false);
  }
});

test('license date display keeps the calendar day in Paraguay and other device time zones',()=>{
  const html=fs.readFileSync(path.resolve(__dirname,'../app.bundle.html'),'utf8');
  const operations=fs.readFileSync(path.resolve(__dirname,'../admin-operations.js'),'utf8');
  const formatter=html.slice(html.indexOf(' function licenseUiDate('),html.indexOf(' function licenseUiStatusSelect('));
  const profile=operations.split('\n').find(line=>line.startsWith('function date(v)'));
  assert.ok(formatter.includes('function licenseUiDate'));assert.ok(profile);
  const original=process.env.TZ;
  try {
    for(const zone of ['America/Asuncion','UTC','Pacific/Auckland','America/Los_Angeles']){
      process.env.TZ=zone;
      const tableDate=vm.runInNewContext(formatter+'\nlicenseUiDate');
      const profileDate=vm.runInNewContext(profile+'\ndate');
      for(const [day,expected] of [['2027-12-11',/^11\/12\/(?:27|2027)$/],['2028-02-29',/^29\/2\/(?:28|2028)$/]]){
        assert.match(tableDate(day).replace('/02/','/2/'),expected,zone);
        assert.equal(profileDate(day),day.split('-').reverse().join('/'),zone);
      }
      assert.equal(tableDate(null),'—');assert.equal(profileDate(null),'—');
    }
  } finally {if(original===undefined)delete process.env.TZ;else process.env.TZ=original;}
});
