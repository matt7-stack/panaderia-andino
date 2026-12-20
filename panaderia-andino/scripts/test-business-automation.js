'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const a=require('../lib/business-automation');
const modules=['inventory','purchases','receivables','cash','movements','sales'];
const owner={role:'admin',is_platform_admin:false,business_id:'biz',license_is_valid:true,license_modules:modules,business_modules:modules,business_industry:'barberias_peluquerias'};
const available=a.available(owner),empty=()=>({rules:Object.fromEntries(a.keys.map(k=>[k,false])),daysBefore:3,appointmentDays:1,expenseLimit:0});
test('only active licensed business owners may manage automations',()=>{assert.equal(a.owner(owner),true);for(const change of [{role:'employee'},{role:'supervisor'},{is_platform_admin:true},{business_id:null},{license_is_valid:false}])assert.equal(a.owner({...owner,...change}),false)});
test('rules require both configured and licensed modules',()=>{assert.deepEqual(a.available({...owner,license_modules:['movements']}),{stock:false,purchases:false,debts:false,appointments:false,expenses:true,weekly:true,monthly:true,cash:false,anomalies:false});assert.equal(a.available({...owner,business_modules:['purchases']}).purchases,false);assert.equal(a.available({}).weekly,false)});
test('all rules disabled by default; no automatic opt in',()=>assert.deepEqual(a.fromRow(undefined,available),empty()));
test('valid full configuration accepted; unknown properties and malformed types rejected',()=>{const input=empty();assert.deepEqual(a.parse(input,available),input);assert.equal(a.parse({...input,businessId:'other'},available),null);assert.equal(a.parse({...input,rules:{...input.rules,stock:'true'}},available),null);assert.equal(a.parse({...input,rules:{stock:true}},available),null)});
test('limits are bounded and disabled modules cannot be enabled',()=>{for(const daysBefore of [-1,31,1.1,'3'])assert.equal(a.parse({...empty(),daysBefore},available),null);for(const expenseLimit of [-1,1.1,1000000000001,'100'])assert.equal(a.parse({...empty(),expenseLimit},available),null);const input=empty();input.rules.expenses=true;assert.equal(a.parse(input,available),null);input.expenseLimit=5000;assert.ok(a.parse(input,available));assert.equal(a.parse(input,a.available({...owner,business_modules:[]})),null)});
test('disabled license modules hidden even if saved previously',()=>{assert.equal(a.fromRow({rules:{stock:true},days_before:'4',expense_limit:'50'},a.available({})).rules.stock,false)});
const sql=fs.readFileSync(path.join(__dirname,'../migrations/20261220_business_automation.sql'),'utf8'),api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8'),html=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
test('cron uses protected endpoint, failure isolated from backups, notifications idempotent',()=>{assert.match(sql,/PRIMARY KEY\(business_id,user_id,rule_key,period_key\)/);assert.match(sql,/ON CONFLICT DO NOTHING RETURNING business_id,user_id/);assert.match(sql,/SECURITY INVOKER/);assert.match(sql,/IF NOT app_ctx_is_platform_admin\(\) THEN RAISE EXCEPTION/);assert.match(api,/catch\(error\)\{businessAutomationStatus='failed'/);assert.ok(api.indexOf('app_business_automation_daily')<api.indexOf('businessBackup.createDailyBackups'));assert.match(sql,/NOT u.is_platform_admin AND NOT u.password_setup_pending/);assert.match(sql,/FORCE ROW LEVEL SECURITY/);assert.doesNotMatch(sql,/INSERT INTO app_(sales|cash_sessions|financial_entries|receivable_payments|products|branch_inventory)\s*\(/)});
test('client configuration guarded by account scope and no background polling',()=>{const script=html.split('<script id="msBusinessAutomationV1">')[1].split('</script>')[0];assert.doesNotThrow(()=>new Function(script));assert.match(script,/u\?\.role==='admin'/);assert.match(script,/current\(run,s\)/);assert.doesNotMatch(script,/setInterval|innerHTML/);assert.match(api,/if\(!automation.owner\(user\)\)return send\(res,403/);});
const appointment=fs.readFileSync(path.join(__dirname,'../migrations/20261220_appointment_automation.sql'),'utf8');
const backup=fs.readFileSync(path.join(__dirname,'../migrations/20261220_preferences_backup.sql'),'utf8');
test('appointments require agenda sector and sales entitlement; bounded lead time',()=>{
 assert.equal(available.appointments,true);assert.equal(a.available({...owner,business_industry:'restaurantes'}).appointments,false);
 assert.equal(a.available({...owner,license_modules:['inventory']}).appointments,false);
 const input=empty();input.rules.appointments=true;assert.ok(a.parse(input,available));for(const appointmentDays of [-1,8,1.5,'1',null])assert.equal(a.parse({...input,appointmentDays},available),null);
});
test('cached eight-rule PWA preserves the new appointment settings',()=>{
 const legacy=empty();delete legacy.rules.appointments;delete legacy.appointmentDays;assert.deepEqual(a.parse(legacy,available),legacy);
 assert.equal(a.parse({...legacy,appointmentDays:1},available),null);
 assert.match(api,/rules=app_business_automation_settings.rules\|\|EXCLUDED.rules/);assert.match(api,/appointment_days=COALESCE/);
});
test('appointment worker runs each owner in a scoped context and isolates failure',async()=>{
 const people=[{id:'one',business_id:'a'},{id:'two',business_id:'b'},{id:'three',business_id:'c'}];let scoped=null,visited=[];
 const sql=async(strings,...values)=>{if(strings.join('').includes('FROM app_business_automation_settings'))return people;if(scoped.id==='two')throw Error('test fail');assert.equal(values[0],'Mattsystem');visited.push(scoped.business_id);return [{result:{ok:true,created:1}}]};
 const result=await a.runAppointmentNotices(sql,async(u,fn)=>{scoped=u;try{return await fn()}finally{scoped=null}},'Mattsystem');
 assert.deepEqual(result,{ok:false,created:2,failed:1});assert.deepEqual(visited,['a','c']);assert.equal(scoped,null);
 assert.match(api,/requestContext.run\(\{\.\.\.requestContext.getStore\(\),userId:String\(owner.id\),businessId:String\(owner.business_id\),isPlatformAdmin:false/);
});
test('appointment SQL keeps exact user/tenant role and does not share customer details',()=>{
 assert.match(appointment,/SECURITY INVOKER/);assert.match(appointment,/app_ctx_is_platform_admin\(\) OR bid IS NULL/);assert.match(appointment,/e.business_id=bid AND e.sector=industry AND e.kind='visit'/);assert.match(appointment,/e.status IN \('active','working'\)/);
 assert.match(appointment,/ON CONFLICT DO NOTHING RETURNING business_id,user_id/);assert.doesNotMatch(appointment,/e\.body|e\.staff_id|ALTER TABLE public.app_sector_entries/);
});
test('backup extension captures only safe preferences and preserves v2 table fingerprint',()=>{
 const capture=backup.slice(0,backup.indexOf('CREATE OR REPLACE FUNCTION app_private.business_preferences_backup_valid'));
 assert.match(capture,/app_business_automation_settings/);assert.match(capture,/app_thermal_print_settings/);assert.doesNotMatch(capture,/app_satisfaction_responses|app_business_automation_events|updated_by|app_business_addons|app_users/);
 assert.match(backup,/''version'',2/);assert.match(backup,/IF snapshot \? 'businessPreferences' THEN/);assert.match(backup,/IF preferences_extension IS NOT NULL THEN/);assert.match(backup,/business_preferences_backup_valid\(preferences_extension\)/);
 assert.match(backup,/BACKUP_ORDER_PROOF_CONFLICT/);assert.match(backup,/AND b.business_id=p_business_id/);
 assert.doesNotMatch(backup,/DELETE FROM public.app_business_automation_events|DELETE FROM public.app_business_addons|DELETE FROM public.app_satisfaction_responses/);
});
