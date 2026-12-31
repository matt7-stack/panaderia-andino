'use strict';
// Behavioral handler contracts. SQL execution/concurrency is covered separately
// by the explicitly guarded test-live-trials.js integration run.
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const test=require('node:test');
const source=fs.readFileSync(path.resolve(__dirname,'../api/[...path].js'),'utf8');
const html=fs.readFileSync(path.resolve(__dirname,'../app.bundle.html'),'utf8');
const USER='00000000-0000-4000-8000-000000000201';
const BUSINESS='00000000-0000-4000-8000-000000000202';
const LICENSE='00000000-0000-4000-8000-000000000203';
const SECRET='synthetic-trial-handler-test-key-000000000';
const modules=['dashboard','products','employees','users'];
function app(options={}){
  const queries=[],transactions=[];
  const trial={id:LICENSE,business_id:BUSINESS,license_code:'TRIAL-SYNTHETIC',system_name:'Mattsystem',plan:'basic',status:'active',is_trial:true,trial_days:15,device_limit:5,user_limit:10,modules,trial_started_at:'2026-01-01T00:00:00Z',created_at:'2026-01-01T00:00:00Z'};
  const commercial={...trial,license_code:'MTS-SYNTHETIC-AABBCC',is_trial:false,user_limit:10,device_limit:3,setup_amount:100,monthly_amount:10};
  const context={id:BUSINESS,active:options.active!==false,available:options.available!==false,has_configuration:options.configured!==false,trial_enabled:options.enabled!==false,trial_days:15,device_limit:5,active_license:options.otherActive===true,previous_trial:options.previousTrial===true,active_staff:options.activeStaff||0,other_active:options.otherActive===true,trial_exists:options.trialExists!==false};
  function execute(query){
    const sql=query.text;queries.push(query);
    if(sql.includes("set_config('app.user_id'"))return [{}];
    if(sql.includes('SELECT u.id')&&sql.includes('FROM app_users u'))return [{id:USER,name:'Synthetic',email:'synthetic@example.invalid',role:'admin',active:true,business_id:options.platform===false?BUSINESS:null,is_platform_admin:options.platform!==false,session_version:0,permissions:{},device_limit:null,license_is_valid:true}];
    if(sql.includes('app_platform_maintenance'))return [{active:false}];
    if(sql.includes('pg_advisory_xact_lock'))return [{}];
    if(sql.includes('WITH trial_context AS MATERIALIZED')){
      const eligible=context.active&&context.available&&context.has_configuration&&context.trial_enabled&&!context.active_license&&!context.previous_trial&&context.active_staff<=10;
      return [{...context,license:eligible?trial:null}];
    }
    if(sql.includes('WITH commercial_context AS MATERIALIZED'))return [{...context,license:context.active&&context.available&&context.has_configuration&&!context.other_active&&context.trial_exists?commercial:null}];
    if(sql.includes('WITH edit_context AS MATERIALIZED'))return [{is_trial:options.isTrial===true,has_configuration:context.has_configuration,business_active:context.active,other_active:context.other_active,expired:options.expired===true,license:options.otherActive||options.expired||!context.active?null:commercial}];
    if(sql.includes('SELECT target.id AS target_id'))return [{target_id:LICENSE,has_configuration:context.has_configuration,business_active:context.active,other_active:context.other_active,expired:options.expired===true,is_trial:options.isTrial===true,license:options.isTrial||!context.active?null:commercial,payment_recorded:0}];
    if(sql.includes('SELECT id,version,delivery_ready,status FROM app_releases'))return [{id:LICENSE,version:'2.0.1',delivery_ready:true,status:'published'}];
    if(sql.includes('WITH created AS (')&&sql.includes('subscription_offer_created AS'))return [{id:BUSINESS,paid_license:options.wizardLegacy?commercial:null,trial_license:null,addons_pending_count:0,addons_activated_count:0}];
    if(sql.includes('FROM app_license_plan_settings'))return options.planMissing?[]:[{modules,setup_amount:100,monthly_amount:10,configuration_amount:0,user_limit:10,device_limit:3,module_prices:{},annual_discount_percent:15,permanent_price:1200}];
    if(sql.includes('FROM app_module_catalog')){
      if(sql.includes("commercial_mode IN ('core','addon')"))return (options.extraCatalog||[]).filter(key=>query.values.some(v=>typeof v==='string'&&v.includes(JSON.stringify(key)))).map(module_key=>({module_key}));
      return modules.map(module_key=>({module_key}));
    }
    if(sql.includes('SELECT trial_enabled,trial_days,device_limit FROM app_license_settings'))return [{trial_enabled:context.trial_enabled,trial_days:15,device_limit:5}];
    if(sql.includes('SELECT id,business_id,license_code,modules,is_trial,billing_cycle FROM app_licenses'))return [{...trial,is_trial:options.isTrial===true}];
    if(sql.includes('SELECT id,business_id FROM app_licenses')||sql.includes('SELECT id,business_id,billing_cycle,billing_term_years,subscription_model FROM app_licenses'))return [{id:LICENSE,business_id:BUSINESS,billing_cycle:null,subscription_model:options.subscriptionModel||null}];
    if(sql.includes('AS legacy_contract'))return [{legacy_contract:options.legacyContract!==false}];
    if(sql.includes('SELECT id,is_trial FROM app_licenses'))return [];
    if(sql.includes('SELECT id FROM businesses WHERE'))return [{id:BUSINESS}];
    if(sql.includes('FROM app_quotations'))return [];
    if(sql.includes('SELECT modules FROM app_business_config'))return [{modules}];
    throw new Error('Unexpected synthetic query: '+sql.replace(/\s+/g,' ').slice(0,100));
  }
  function neon(){
    const raw=(strings,...values)=>{
      const query={text:strings.join('?'),values};query.then=(resolve,reject)=>Promise.resolve().then(()=>execute(query)).then(resolve,reject);return query;
    };
    raw.transaction=async items=>{transactions.push(items.map(item=>item.text));return items.map(execute);};return raw;
  }
  const module={exports:{}};
  vm.runInNewContext(source,{module,exports:module.exports,Buffer,URL,setTimeout,clearTimeout,console:{error(){}},process:{env:{DATABASE_URL_RUNTIME:'postgres://synthetic-only',VERCEL_ENV:'preview',SESSION_SECRET:SECRET,TENANT_CONTEXT_SECRET:'ef'.repeat(32)}},require:name=>name==='@neondatabase/serverless'?{neon}:require(name)});
  const payload=Buffer.from(JSON.stringify({sub:USER,sv:0,exp:Date.now()+60000})).toString('base64url');
  const cookie='pa_session='+payload+'.'+crypto.createHmac('sha256',SECRET).update(payload).digest('base64url');
  return {queries,transactions,async request(route,method,body){const response={headers:{},setHeader(k,v){this.headers[k]=v;},end(value){this.body=JSON.parse(value);}};await module.exports({method,url:route,query:{},body,headers:{host:'qa.example',origin:'https://qa.example',cookie}},response);return response;}};
}
const trialInput={businessId:BUSINESS,plan:'basic',trialOptInConfirmed:true};
const conversion={businessId:BUSINESS,id:LICENSE,action:'convert_trial',conversionConfirmed:true,plan:'basic',durationType:'monthly'};
const edit={id:LICENSE,plan:'basic',status:'active',setupAmount:100,monthlyAmount:10,configurationPlan:null,billingDay:1,userLimit:10,deviceLimit:3,modules};
function write(app,marker){const transaction=app.transactions.find(items=>items.some(sql=>sql.includes(marker)));assert.ok(transaction,'Mutation must be transactional');const lock=transaction.findIndex(sql=>sql.includes("'mattsystem-license:'"));assert.ok(lock>=0&&transaction[lock+1].includes(marker),'Read/write query must run after the shared business lock');return transaction[lock+1];}

test('existing-business trial requires explicit consent and platform administration',async()=>{
  for(const [options,input,status] of [[{}, {...trialInput,trialOptInConfirmed:false},400],[{platform:false},trialInput,403]]){
    const instance=app(options),response=await instance.request('/api/admin/business-trial','POST',input);assert.equal(response.statusCode,status);assert.equal(instance.queries.some(q=>q.text.includes('INSERT INTO app_licenses')),false);
  }
});

test('trial uses global days/devices and saves entitlement plus audit atomically',async()=>{
  const instance=app(),response=await instance.request('/api/admin/business-trial','POST',{...trialInput,trialDays:3650,deviceLimit:99});
  assert.equal(response.statusCode,201);assert.equal(response.body.license.trial_days,15);assert.equal(response.body.license.device_limit,5);assert.equal(response.body.license.user_limit,10);
  const sql=write(instance,'WITH trial_context');assert.match(sql,/SELECT trial_days FROM app_license_settings/);assert.match(sql,/SELECT device_limit FROM app_license_settings/);assert.match(sql,/1,10,device_limit/);assert.match(sql,/active_staff<=10/);
  assert.match(sql,/UPDATE app_business_config/);assert.match(sql,/INSERT INTO app_audit_logs/);assert.match(sql,/license\.trial_started/);
  assert.ok(instance.queries.every(query=>!query.values.includes(3650)&&!query.values.includes(99)),'Client cannot override global trial limits');
});

test('trial rejects inactive businesses, disabled settings, existing license, previous trial and over-quota staff',async()=>{
  for(const [options,code,guard] of [[{active:false},'BUSINESS_INACTIVE',/WHERE active AND available/],[{enabled:false},'TRIAL_DISABLED',/AND trial_enabled/],[{otherActive:true},'ACTIVE_LICENSE_EXISTS',/NOT active_license/],[{previousTrial:true},'TRIAL_ALREADY_USED',/NOT previous_trial/],[{activeStaff:11},'TRIAL_USER_LIMIT',/active_staff<=10/]]){
    const instance=app(options),response=await instance.request('/api/admin/business-trial','POST',trialInput);assert.equal(response.statusCode,409);assert.equal(response.body.code,code);assert.equal(response.body.license,undefined);assert.match(write(instance,'WITH trial_context'),guard);
  }
});

test('trial permits ten staff seats and uses the fifteen-day, five-device defaults',async()=>{
 const instance=app({activeStaff:10}),response=await instance.request('/api/admin/business-trial','POST',trialInput);
 assert.equal(response.statusCode,201);assert.equal(response.body.license.user_limit,10);
 const source=fs.readFileSync(path.resolve(__dirname,'../api/[...path].js'),'utf8');
 assert.match(source,/COALESCE\(\(SELECT trial_days FROM app_license_settings WHERE setting_key='default'\),15\)/);
 assert.match(source,/ELSE 5 END AS device_limit/);
 assert.match(source,/10::int AS user_limit/);
});
test('trial eligibility retains history after conversion or deleting the old license',async()=>{
  const instance=app({previousTrial:true});await instance.request('/api/admin/business-trial','POST',trialInput);
  const sql=write(instance,'WITH trial_context');assert.match(sql,/trial_started_at IS NOT NULL/);assert.match(sql,/a\.action='license\.trial_started'/);assert.match(sql,/a\.action='business\.created'.*trialLicense/s);
});

test('new-business trial also rejects missing consent or disabled global settings before writes',async()=>{
  for(const [options,extra,code] of [[{}, {trialOptInConfirmed:false},'TRIAL_CONSENT_REQUIRED'],[{enabled:false},{trialOptInConfirmed:true},'TRIAL_DISABLED']]){
    const instance=app(options),response=await instance.request('/api/admin/businesses','POST',{name:'Synthetic trial',activateTrial:true,...extra});assert.ok([400,409].includes(response.statusCode));assert.equal(response.body.code,code);assert.equal(instance.queries.some(q=>q.text.includes('INSERT INTO businesses')),false);
  }
});

test('commercial conversion updates the same license, retains trial history and uses plan prices',async()=>{
  const instance=app(),response=await instance.request('/api/admin/licenses','PATCH',{...conversion,setupAmount:0,monthlyAmount:0});
  assert.equal(response.statusCode,200,JSON.stringify(response.body));assert.equal(response.body.convertedTrial,true);assert.equal(response.body.license.id,LICENSE);assert.equal(response.body.license.is_trial,false);assert.equal(response.body.license.trial_started_at,'2026-01-01T00:00:00Z');
  const sql=write(instance,'WITH commercial_context');const update=sql.slice(sql.indexOf('ON CONFLICT(id) DO UPDATE'),sql.indexOf('RETURNING *',sql.indexOf('ON CONFLICT(id) DO UPDATE')));
  assert.match(update,/is_trial=FALSE/);assert.doesNotMatch(update,/trial_started_at\s*=|created_at\s*=/);assert.match(sql,/trial_exists/);assert.match(sql,/NOT other_active/);assert.match(sql,/license\.trial_converted|INSERT INTO app_audit_logs/);
  assert.ok(instance.queries.some(q=>q.text.includes('WITH commercial_context')&&q.values.includes(100)&&q.values.includes(10)));
  for(const operation of ['UPDATE app_business_config','INSERT INTO app_business_addons','INSERT INTO app_notifications'])assert.ok(sql.includes(operation));
  assert.doesNotMatch(sql,/DELETE FROM|UPDATE app_state|UPDATE app_users|UPDATE app_branches/);
});

test('conversion cannot be repeated, bypass a current license, or operate on an inactive business',async()=>{
  for(const [options,code] of [[{trialExists:false},'TRIAL_NOT_FOUND'],[{otherActive:true},'ACTIVE_LICENSE_EXISTS'],[{active:false},'BUSINESS_INACTIVE']]){
    const instance=app(options),response=await instance.request('/api/admin/licenses','PATCH',conversion);assert.equal(response.statusCode,409);assert.equal(response.body.code,code);assert.equal(response.body.license,undefined);
  }
  const instance=app(),response=await instance.request('/api/admin/licenses','PATCH',{...conversion,conversionConfirmed:false});assert.equal(response.statusCode,400);assert.equal(instance.transactions.some(items=>items.some(sql=>sql.includes('INSERT INTO app_licenses'))),false);
});

test('commercial creation uses the same atomic duplicate guard as conversion and activation',async()=>{
  const instance=app({otherActive:true}),response=await instance.request('/api/admin/licenses','POST',{businessId:BUSINESS,plan:'basic',status:'active',durationType:'monthly'});
  assert.equal(response.statusCode,409);assert.equal(response.body.code,'ACTIVE_LICENSE_EXISTS');assert.match(write(instance,'WITH commercial_context'),/NOT other_active/);
});

test('generic activation/renewal and business editing cannot extend or silently convert a trial',async()=>{
  for(const extra of [{action:'renew',durationType:'permanent'},{action:'activate',durationType:'year_5'},{status:'active'}]){
    const instance=app({isTrial:true}),response=await instance.request('/api/admin/licenses','PATCH',{id:LICENSE,...extra});assert.equal(response.statusCode,409);assert.equal(response.body.code,'TRIAL_CONVERSION_REQUIRED');assert.match(write(instance,'WITH target AS'),/NOT t\.is_trial/);
  }
  const instance=app({isTrial:true}),response=await instance.request('/api/admin/business-license','PATCH',{...edit,isTrial:false});assert.equal(response.statusCode,409);assert.equal(response.body.code,'TRIAL_CONVERSION_REQUIRED');assert.equal(instance.queries.some(q=>q.text.includes('UPDATE app_licenses')),false);
});

test('business-license editor cannot bypass active-license, expiration or inactive-business guards',async()=>{
  for(const [options,code] of [[{otherActive:true},'ACTIVE_LICENSE_EXISTS'],[{expired:true},'LICENSE_EXPIRED'],[{active:false},'BUSINESS_INACTIVE']]){
    const instance=app(options),response=await instance.request('/api/admin/business-license','PATCH',edit);assert.equal(response.statusCode,409,JSON.stringify(response.body));assert.equal(response.body.code,code);const sql=write(instance,'WITH edit_context');assert.match(sql,/business_active AND NOT other_active AND NOT expired/);assert.match(sql,/WHERE NOT is_trial/);
  }
});

test('conversion UI changes mode for the selected business and resets consent without losing plan data',()=>{
  const start=html.indexOf(' function updateLicenseCreateMode(){'),end=html.indexOf('\n function prepareTrialConversion(',start);assert.ok(start>=0&&end>start);
  const elements=new Map();const node=id=>{if(!elements.has(id))elements.set(id,{value:'',dataset:{},disabled:false,checked:false});return elements.get(id);};
  node('#licenseBusiness').value=BUSINESS;node('#licenseSystem').value='Mattsystem';node('#licenseStatus').value='pending';node('#licenseCreateForm').dataset.trialId='';
  const context=vm.createContext({$:node,createCatalogState:{businessId:BUSINESS,enabled:true,revision:1},loadCreateCatalogPermission(){},platformLicenseRows:[{id:LICENSE,business_id:BUSINESS,system_name:'Mattsystem',plan:'professional',status:'active',is_trial:true,license_code:'TRIAL-SYNTHETIC'}],licenseContextReady:true,licensePlanSettings:[{plan_key:'basic'},{plan_key:'professional'},{plan_key:'enterprise'}],updateLicensePlanPreview(){}});
  vm.runInContext(html.slice(start,end)+'\nthis.update=updateLicenseCreateMode;',context);context.update();
  assert.equal(node('#licenseCreateForm').dataset.trialId,LICENSE);assert.equal(node('#licenseStatus').value,'active');assert.equal(node('#licenseStatus').disabled,true);assert.equal(node('#licenseConversionConfirmed').required,true);assert.equal(node('#licensePlan').value,'professional');
  node('#licenseConversionConfirmed').checked=true;context.update();assert.equal(node('#licenseConversionConfirmed').checked,true,'A refresh of the same trial must not lose confirmation');
  context.platformLicenseRows=[{id:LICENSE,business_id:BUSINESS,system_name:'Mattsystem',is_trial:false,status:'active'}];context.update();
  assert.equal(node('#licenseCreateForm').dataset.trialId,'');assert.equal(node('#licenseConversionNotice').hidden,true);assert.equal(node('#licenseConversionConfirmed').checked,false);assert.equal(node('#licenseStatus').disabled,false);assert.equal(node('#licenseStatus').value,'pending');
  assert.equal(node('#licenseCreateSubmit').disabled,false,'A loaded plan permits registration');
  context.licensePlanSettings=[];context.update();assert.equal(node('#licenseCreateSubmit').disabled,true,'An unavailable plan must not permit registration');
});

test('existing trial can include extra implemented modules without contracting or charging them',async()=>{
 const instance=app({extraCatalog:['reports','branches']}),response=await instance.request('/api/admin/business-trial','POST',{...trialInput,trialAdditionalModules:['reports','branches','reports']});
 assert.equal(response.statusCode,201,JSON.stringify(response.body));
 const write=instance.queries.find(q=>q.text.includes('WITH trial_context AS MATERIALIZED'));
 assert.ok(write.values.includes(JSON.stringify([...modules,'reports','branches'])));
 assert.match(write.text,/0,0,1,10,device_limit/);
 assert.doesNotMatch(write.text,/INSERT INTO app_business_addons|INSERT INTO app_license_payments/);
});
test('trial extra grant rejects invalid, duplicate plan and unavailable catalog modules before writing',async()=>{
 for(const extra of [['dashboard'],['nonexistent'],['delivery'],['reports','INVALID!'],{bad:true}]){
  const instance=app({extraCatalog:['reports','delivery']}),response=await instance.request('/api/admin/business-trial','POST',{...trialInput,trialAdditionalModules:extra});
  assert.equal(response.statusCode,400,JSON.stringify(response.body));
  assert.equal(instance.queries.some(q=>q.text.includes('WITH trial_context AS MATERIALIZED')),false);
 }
});
test('catalog trial grant migration retains paid addon, active license, module and maintenance checks',()=>{
 const migration=fs.readFileSync(path.resolve(__dirname,'../migrations/115_custom_trial_catalog_entitlement.sql'),'utf8');
 assert.match(migration,/l\.is_trial IS TRUE OR EXISTS/);
 assert.match(migration,/l\.status='active'/);assert.match(migration,/l\.expires_at>=CURRENT_DATE/);
 assert.match(migration,/a\.contracted AND a\.enabled AND a\.status='active'/);
 assert.match(migration,/l\.modules \?& ARRAY\['products','delivery','sales','inventory','cash'\]/);
 assert.match(migration,/app_platform_maintenance/);assert.match(migration,/REVOKE ALL/);
 assert.doesNotMatch(migration,/INSERT INTO|UPDATE public\.app_business_addons/);
});

test('both trial selectors provide bulk selection and do not carry trial extras into commercial activation',()=>{
 for(const id of ['businessTrialSelectAll','businessTrialClearAll','existingTrialSelectAll','existingTrialClearAll'])assert.ok(html.includes('id="'+id+'"'));
 assert.match(html,/mode!==previousActivationMode&&\(trial\|\|previousActivationMode==='trial'\)/);
});
test('a basic plan trial can request every implemented non-plan module, including addons',async()=>{
 const extras=['movements','invoices','sales','inventory','customers','suppliers','purchases','recipes','production','cash','reports','receivables','branches','delivery','matt_ai'];
 const instance=app({extraCatalog:extras});
 const response=await instance.request('/api/admin/business-trial','POST',{...trialInput,trialAdditionalModules:extras});
 assert.equal(response.statusCode,201,JSON.stringify(response.body));
 const write=instance.queries.find(q=>q.text.includes('WITH trial_context AS MATERIALIZED'));
 assert.ok(write.values.includes(JSON.stringify([...modules,...extras])));
 assert.doesNotMatch(write.text,/INSERT INTO app_business_addons|INSERT INTO app_license_payments/);
});

test('a trial without an old commercial contract must use verified subscription activation',async()=>{const instance=app({legacyContract:false});const r=await instance.request('/api/admin/licenses','PATCH',conversion);assert.equal(r.statusCode,409);assert.equal(r.body.code,'VERIFIED_SUBSCRIPTION_REQUIRED');assert.equal(instance.transactions.some(t=>t.some(s=>s.includes('INSERT INTO app_licenses'))),false);});

test('new standard business wizard records confirmed terms without activating or recording a payment',async()=>{for(const duration of ['monthly','year_1']){const instance=app();const r=await instance.request('/api/admin/businesses','POST',{name:'Synthetic contract',activationMode:'commercial',commercialConfirmed:true,commercialDuration:duration,licensePlanKey:'basic',industry:'restaurantes',configMode:'template'});assert.equal(r.statusCode,201,JSON.stringify(r.body));assert.equal(r.body.subscriptionPending,true);assert.equal(r.body.licenseCreated,false);const w=instance.queries.find(q=>q.text.includes('subscription_offer_created AS'));assert.ok(w);assert.match(w.text,/INSERT INTO app_quotations/);assert.match(w.text,/FROM created WHERE \?::boolean AND \?::boolean/);assert.doesNotMatch(w.text,/INSERT INTO app_license_payments/);const snap=w.values.filter(v=>typeof v==='string'&&v.includes('"firstMonthIncluded":true')).map(JSON.parse)[0];assert.equal(snap.initialPayable,duration==='monthly'?100:194);assert.equal(snap.renewalMonthlyAmount,10);}});
