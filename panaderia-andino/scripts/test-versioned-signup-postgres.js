'use strict';
// Real PostgreSQL integration, strictly in a fresh database inside the existing
// GitHub Actions disposable service. No external DB URL, real key or mail.
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const container=process.env.PG_CONTAINER||'';
if(process.env.MS_QA_ISOLATED!=='1'||!/^[a-f0-9]{12,64}$/.test(container))throw Error('Disposable CI service required');
const db='mattsystem_signup_qa';
function run(sql,{database=db,fail=false}={}){
 const p=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],{input:sql,encoding:'utf8'});
 if(fail){assert.notEqual(p.status,0,'request unexpectedly succeeded');return p.stderr;}
 assert.equal(p.status,0,p.stderr||p.error?.message);return p.stdout.trim();
}
assert.equal(run('SELECT current_database()',{database:'mattsystem_sale_cancel_qa'}),'mattsystem_sale_cancel_qa');
run('CREATE DATABASE mattsystem_signup_qa',{database:'mattsystem_sale_cancel_qa'});
assert.equal(run('SELECT current_database()'),db);
const read=f=>fs.readFileSync(path.join(__dirname,'../migrations',f),'utf8');
run(`
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='mattsystem_app') THEN CREATE ROLE mattsystem_app NOLOGIN; END IF; END $$;
CREATE TABLE public.schema_migrations(version text PRIMARY KEY);
CREATE TABLE public.businesses(id uuid PRIMARY KEY,name text,slug text UNIQUE,active boolean,address text,phone text,email text,ruc text,owner_name text);
CREATE TABLE public.app_users(id uuid PRIMARY KEY,name text,email text UNIQUE,password_hash text,role text,active boolean,business_id uuid REFERENCES businesses(id),is_platform_admin boolean,password_setup_pending boolean);
CREATE TABLE public.app_state(data jsonb,business_id uuid PRIMARY KEY REFERENCES businesses(id));
CREATE TABLE public.app_business_config(business_id uuid PRIMARY KEY REFERENCES businesses(id),industry_key text,config_mode text,modules jsonb,created_by uuid,updated_by uuid);
CREATE TABLE public.app_releases(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),version text,status text);
CREATE TABLE public.app_business_versions(business_id uuid PRIMARY KEY REFERENCES businesses(id),installed_release_id uuid,target_release_id uuid,updated_by uuid);
CREATE TABLE public.app_licenses(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid REFERENCES businesses(id),license_code text UNIQUE,system_name text,plan text,status text,sold_at date,expires_at date,setup_amount numeric,monthly_amount numeric,billing_day smallint,user_limit integer,device_limit integer,created_by uuid REFERENCES app_users(id),is_trial boolean,trial_started_at timestamptz,trial_days integer,modules jsonb);
CREATE TABLE public.app_audit_logs(id bigserial PRIMARY KEY,business_id uuid,actor_user_id uuid,action text NOT NULL,entity_type text NOT NULL,entity_id text,details jsonb NOT NULL);
CREATE TABLE public.app_trial_claims(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid NOT NULL UNIQUE REFERENCES businesses(id),license_id uuid NOT NULL UNIQUE REFERENCES app_licenses(id),accepted_by uuid NOT NULL REFERENCES app_users(id),terms_version text NOT NULL CHECK(length(terms_version) BETWEEN 1 AND 80),accepted_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.app_license_settings(setting_key text PRIMARY KEY,trial_enabled boolean,trial_days integer,device_limit integer);
CREATE TABLE public.app_license_plan_settings(plan_key text PRIMARY KEY,display_name text,monthly_amount numeric,setup_amount numeric,modules jsonb,module_prices jsonb);
CREATE TABLE public.app_module_catalog(module_key text PRIMARY KEY,title text,monthly_price numeric,setup_price numeric,sort_order integer,active boolean,implemented boolean,commercial_mode text);
INSERT INTO public.app_license_settings VALUES('default',true,15,5);
INSERT INTO public.app_license_plan_settings VALUES('basic','Básico',120000,1200000,'["products","sales","inventory","cash"]','{}');
INSERT INTO public.app_module_catalog VALUES('products','Productos',0,0,1,true,true,'core'),('sales','Ventas',0,0,2,true,true,'core'),('inventory','Inventario',0,0,3,true,true,'core'),('cash','Caja',0,0,4,true,true,'core'),('branches','Sucursales',40000,250000,5,true,true,'addon');
INSERT INTO public.app_releases(version,status) VALUES('2.0.1','published');
`);
// Use the actual signed-context definitions, excluding unrelated RLS policies
// for tables not present in this deliberately minimal test schema.
const signed=read('034_signed_tenant_context.sql');
const cut=signed.indexOf('-- Las políticas que antes leían GUC');
assert.ok(cut>0);
run(signed.slice(0,cut)+'\nCOMMIT;');
const key=crypto.randomBytes(32);
run(`INSERT INTO app_private.tenant_context_secret(secret_hex) VALUES('${key.toString('hex')}');`);
run(read('20261221_self_service_subscriptions.sql'));
const migration=read('20261228_versioned_signup_consent.sql');
const version=require('../lib/legal-py').version;
const token=ch=>ch.repeat(64),password='scrypt$32768$'+'b'.repeat(32)+'$'+'c'.repeat(128);
const sig=crypto.createHmac('sha256',key).update('||false|||true|').digest('hex');
const context=(valid=true)=>`SET ROLE mattsystem_app;
SELECT set_config('app.business_id','',false);
SELECT set_config('app.user_id','',false);
SELECT set_config('app.is_platform_admin','false',false);
SELECT set_config('app.login_email','',false);
SELECT set_config('app.ip_hash','',false);
SELECT set_config('app.bootstrap_mode','true',false);
SELECT set_config('app.public_catalog_business_id','',false);
SELECT set_config('app.context_signature','${valid?sig:'0'.repeat(64)}',false);`;
const q=s=>"'"+String(s).replaceAll("'","''")+"'";
const start=(email,t,ver=version,ip='f')=>`SELECT public.app_self_signup_start_v2(${q(email)},'QA Owner','QA Business','restaurantes','basic','[]',${q(token(t))},${q(token(ip))},${q(ver)});`;
const oldStart=(email,t,ip)=>`SELECT public.app_self_signup_start(${q(email)},'QA Owner','QA Legacy','restaurantes','basic','[]',${q(token(t))},${q(token(ip))});`;
const confirm=(t,ver=version)=>`SELECT COALESCE(public.app_self_signup_confirm_v2(${q(token(t))},${q(password)},'Mattsystem',${q(ver)})::text,'NULL');`;
const call=(sql,valid=true)=>run(context(valid)+'\n'+sql).split('\n').at(-1);
const checks=[];
function check(label,actual,expected){assert.deepEqual(actual,expected,label);checks.push(label);}
check('legacy pending request exists',call(oldStart('legacy@example.invalid','a','1')),'send');
run('BEGIN;\n'+migration+'\nCOMMIT;');
run('BEGIN;\n'+migration+'\nCOMMIT;');
check('migration is idempotent',run("SELECT count(*) FROM schema_migrations WHERE version='20261228_versioned_signup_consent'"),'1');
check('existing pending consent not invented',run("SELECT terms_version IS NULL FROM app_private.self_signup WHERE email='legacy@example.invalid'"),'t');
check('legacy link requires re-request',call(confirm('a')),'NULL');
assert.match(run(context(false)+'\n'+start('bad@example.invalid','b'),{fail:true}),/Forbidden/);checks.push('invalid signed context rejected');
assert.match(run("SET ROLE mattsystem_app; SELECT count(*) FROM app_private.self_signup;",{fail:true}),/permission denied/);checks.push('private signup table denied');
check('stale terms rejected',call(start('qa@example.invalid','c','old')),'terms_changed');
check('stale terms do not create attempts',run("SELECT count(*) FROM app_private.self_signup_attempt WHERE email='qa@example.invalid'"),'0');
check('current terms accepted',call(start('qa@example.invalid','c')),'send');
check('stored exact terms and hash',run("SELECT terms_version||':'||(length(token_hash)=64)::text FROM app_private.self_signup WHERE email='qa@example.invalid'"),version+':true');
check('wrong version cannot confirm',call(confirm('c','old')),'NULL');
const created=JSON.parse(call(confirm('c')));check('trial length',created.days,15);
check('license and owner created with consent',run(`SELECT count(*) FROM app_trial_claims c JOIN app_licenses l ON l.id=c.license_id JOIN app_users u ON u.id=c.accepted_by JOIN app_private.self_signup s ON s.business_id=c.business_id WHERE c.business_id=${q(created.businessId)}::uuid AND c.terms_version=${q(version)} AND c.accepted_at=s.requested_at AND l.is_trial AND l.trial_days=15 AND l.expires_at=CURRENT_DATE+15 AND l.device_limit=5 AND l.setup_amount=0 AND l.monthly_amount=0 AND u.email='qa@example.invalid' AND s.consumed_at IS NOT NULL`),'1');
check('audit stores same version',run(`SELECT count(*) FROM app_audit_logs WHERE business_id=${q(created.businessId)}::uuid AND action='trial.terms_accepted' AND details->>'version'=${q(version)} AND details->>'source'='self_signup'`),'1');
check('token replay rejected',call(confirm('c')),'NULL');
check('no duplicate business, license or consent',run("SELECT (SELECT count(*) FROM businesses)||':'||(SELECT count(*) FROM app_licenses)||':'||(SELECT count(*) FROM app_trial_claims)"),'1:1:1');
check('another pending request',call(start('expiry@example.invalid','d',version,'2')),'send');
run("UPDATE app_private.self_signup SET expires_at=now()-interval '1 minute' WHERE email='expiry@example.invalid'");
check('expired token rejected',call(confirm('d')),'NULL');
check('legacy retry clears version',call(start('replace@example.invalid','e',version,'3')),'send');
run("UPDATE app_private.self_signup_attempt SET requested_at=now()-interval '2 minutes' WHERE email='replace@example.invalid'");
check('old start remains rollback compatible',call(oldStart('replace@example.invalid','f','3')),'send');
check('old client does not silently retain consent',run("SELECT terms_version IS NULL FROM app_private.self_signup WHERE email='replace@example.invalid'"),'t');
check('replacement token without version blocked in v2',call(confirm('f')),'NULL');
// Exercise the deployed subscription SQL in the same disposable database.
// Extend only the synthetic schema required by the actual migration functions.
run(`
ALTER TABLE app_licenses ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),ADD COLUMN annual_amount numeric DEFAULT 0,
 ADD COLUMN billing_cycle text,ADD COLUMN billing_term_years integer DEFAULT 1,
 ADD COLUMN configuration_amount numeric DEFAULT 0,ADD COLUMN configuration_plan text;
ALTER TABLE app_business_config ADD COLUMN updated_at timestamptz DEFAULT now();
ALTER TABLE app_license_plan_settings ADD COLUMN user_limit integer,ADD COLUMN device_limit integer;
UPDATE app_license_plan_settings SET user_limit=10,device_limit=5;
CREATE TABLE app_trash(entity_type text,entity_id text,restored_at timestamptz);
CREATE TABLE app_quotations(business_id uuid REFERENCES businesses(id),is_module_expansion boolean DEFAULT false);
CREATE TABLE app_business_addons(business_id uuid REFERENCES businesses(id),module_key text REFERENCES app_module_catalog(module_key),contracted boolean NOT NULL,enabled boolean NOT NULL,status text NOT NULL,contracted_at timestamptz,activated_at timestamptz,deactivated_at timestamptz,updated_by uuid REFERENCES app_users(id),updated_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(business_id,module_key));
CREATE TABLE app_license_payments(id uuid PRIMARY KEY,license_id uuid NOT NULL REFERENCES app_licenses(id),amount numeric NOT NULL CHECK(amount>0),payment_type text NOT NULL CHECK(payment_type IN ('setup','monthly','extra')),period_start date,period_end date,reference text,notes text,created_by uuid REFERENCES app_users(id),paid_at timestamptz DEFAULT now());
`);
run(read('027_admin_private_finance_notes.sql'));
run(read('058_pending_business_module_selections.sql'));
run(read('20261217_license_payment_integrity.sql'));
run(read('20261221_subscription_transfer_requests.sql'));
const beforeBilling=checks.length;
const billingEmail='billing@example.invalid';
const billingStart=start(billingEmail,'7',version,'4').replace("'[]'","'[\"branches\"]'");
check('subscription fixture registers with a real addon',call(billingStart),'send');
const billing=JSON.parse(call(confirm('7'))),b=billing.businessId;
const owner=run(`SELECT id FROM app_users WHERE business_id=${q(b)} AND email=${q(billingEmail)}`);
const otherOwner=run(`SELECT id FROM app_users WHERE business_id=${q(created.businessId)}`);
const admin='90000000-0000-4000-8000-000000000001',employee='90000000-0000-4000-8000-000000000002';
run(`INSERT INTO app_users(id,name,email,password_hash,role,active,business_id,is_platform_admin,password_setup_pending) VALUES
(${q(admin)},'QA Platform','platform@example.invalid','synthetic','admin',true,NULL,true,false),
(${q(employee)},'QA Employee','employee@example.invalid','synthetic','employee',true,${q(b)},false,false);`);
function actorContext(uid,bid='',platform=false){
 const parts=[bid,uid,String(platform),'','','false',''];
 const signature=crypto.createHmac('sha256',key).update(parts.join('|')).digest('hex');
 return `SET ROLE mattsystem_app;
`+['business_id','user_id','is_platform_admin','login_email','ip_hash','bootstrap_mode','public_catalog_business_id','context_signature'].map((name,i)=>`SELECT set_config('app.${name}',${q([...parts,signature][i])},false);`).join('\n');
}
const ownerCtx=actorContext(owner,b),otherCtx=actorContext(otherOwner,created.businessId),adminCtx=actorContext(admin,'',true),employeeCtx=actorContext(employee,b);
const invoke=(ctx,statement)=>run(ctx+'\n'+statement).split('\n').at(-1);
const overview=ctx=>JSON.parse(invoke(ctx,`SELECT app_subscription_overview('Mattsystem',${ctx===adminCtx});`));
const reqId=n=>'91000000-0000-4000-8000-'+String(n).padStart(12,'0');
const proof=Buffer.from('%PDF-1.7 synthetic receipt, no transfer').toString('base64');
const submit=(id,quote,ref='QA-REF',base64=proof)=>`SELECT app_subscription_submit(${q(id)}::uuid,'Mattsystem',${q(quote.kind)},${q(quote.quoteId)},${q(ref)},'','application/pdf',${q(base64)});`;
const review=(id,action='approve',confirmed=true)=>`SELECT app_subscription_review(${q(id)}::uuid,'Mattsystem',${q(action)},'QA fictitious approval',${confirmed});`;
const submitAs=(ctx,...args)=>JSON.parse(invoke(ctx,submit(...args)));
const reviewAs=(ctx,...args)=>JSON.parse(invoke(ctx,review(...args)));
const paymentState=()=>JSON.parse(run(`SELECT json_build_object('payments',(SELECT count(*) FROM app_license_payments),'income',(SELECT count(*) FROM app_admin_finance_entries),'total',(SELECT COALESCE(sum(amount),0) FROM app_admin_finance_entries));`));
let offer=overview(ownerCtx).quote;
check('trial conversion quote calculates addon and first month', [offer.kind,offer.setup,offer.monthly,offer.amount,offer.extras],['activation',1450000,160000,1610000,['branches']]);
check('bank instructions are disabled initially',overview(ownerCtx).instructions,'');
check('no transfer instructions prevents request',submitAs(ownerCtx,reqId(1),offer).error,'no_instructions');
assert.match(run(ownerCtx+"\nSELECT app_subscription_set_instructions('QA');",{fail:true}),/Subscription access denied/);checks.push('owner cannot change bank instructions');
check('administrator activates synthetic instructions',invoke(adminCtx,"SELECT app_subscription_set_instructions('QA ONLY - do not transfer');"),'t');
assert.match(run(employeeCtx+"\nSELECT app_subscription_overview('Mattsystem',false);",{fail:true}),/Subscription access denied/);checks.push('employee subscription access denied');
assert.match(run(actorContext(owner,created.businessId)+"\nSELECT app_subscription_overview('Mattsystem',false);",{fail:true}),/Subscription access denied/);checks.push('signed mismatched tenant rejected');
check('request pending with exact amount',submitAs(ownerCtx,reqId(1),offer).status,'pending');
check('same request replay is idempotent',submitAs(ownerCtx,reqId(1),offer).replayed,true);
check('second payment is blocked while pending',submitAs(ownerCtx,reqId(2),offer).error,'pending');
check('pending receipt creates no income or payment',paymentState(),{payments:0,income:0,total:0});
check('another owner cannot see private request',overview(otherCtx).requests.length,0);
assert.match(run(ownerCtx+`\nSELECT app_subscription_proof(${q(reqId(1))}::uuid);`,{fail:true}),/Subscription access denied/);checks.push('owner cannot download private administrative proof');
check('administrator can verify file contents',JSON.parse(invoke(adminCtx,`SELECT app_subscription_proof(${q(reqId(1))}::uuid);`)).base64.replace(/\s/g,''),proof);
check('approval without bank confirmation rejected',reviewAs(adminCtx,reqId(1),'approve',false).error,'invalid');
assert.match(run(ownerCtx+'\n'+review(reqId(1)),{fail:true}),/Subscription access denied/);checks.push('owner cannot approve own payment');
check('explicit approval returns payment id',reviewAs(adminCtx,reqId(1)).paymentId,reqId(1));
check('one payment and one matching income',paymentState(),{payments:1,income:1,total:1610000});
check('same approval cannot duplicate payment',reviewAs(adminCtx,reqId(1)).replayed,true);
check('replay still has exactly one income',paymentState(),{payments:1,income:1,total:1610000});
check('trial history and addon survive conversion',run(`SELECT count(*) FROM app_trial_claims c JOIN app_licenses l ON c.license_id=l.id JOIN app_business_addons a ON a.business_id=l.business_id JOIN app_business_config bc ON bc.business_id=l.business_id WHERE l.business_id=${q(b)}::uuid AND NOT l.is_trial AND l.status='active' AND l.setup_amount=1450000 AND l.monthly_amount=160000 AND l.expires_at=(CURRENT_DATE+interval '1 month')::date AND a.module_key='branches' AND a.status='active' AND a.contracted AND a.enabled AND bc.modules ? 'branches';`),'1');
offer=overview(ownerCtx).quote;
check('subsequent renewal charges only contracted monthly amount',[offer.kind,offer.amount,offer.months],['renewal',160000,1]);
check('reused approved proof rejected',submitAs(ownerCtx,reqId(2),offer,'QA-DUP').error,'duplicate');
const proof2=Buffer.from('%PDF-1.7 synthetic renewal only').toString('base64');
check('renewal submission pending',submitAs(ownerCtx,reqId(2),offer,'QA-RENEW',proof2).status,'pending');
run(`UPDATE app_licenses SET updated_at=updated_at+interval '1 second' WHERE business_id=${q(b)}::uuid;`);
check('stale offer cannot be approved',reviewAs(adminCtx,reqId(2)).error,'changed');
check('stale approval creates no additional income',paymentState(),{payments:1,income:1,total:1610000});
check('admin can reject stale receipt',reviewAs(adminCtx,reqId(2),'reject').status,'rejected');
offer=overview(ownerCtx).quote;
check('new renewal requested with fresh quote',submitAs(ownerCtx,reqId(3),offer,'QA-RENEW',proof2).status,'pending');
check('renewal approval records distinct payment',reviewAs(adminCtx,reqId(3)).paymentId,reqId(3));
check('renewal has a distinct income without duplicating setup',paymentState(),{payments:2,income:2,total:1770000});
check('renewal extends original expiration',run(`SELECT expires_at=((CURRENT_DATE+interval '1 month')::date+interval '1 month')::date FROM app_licenses WHERE business_id=${q(b)}::uuid;`),'t');
check('payment links original successor and matching finance entry',run(`SELECT count(*) FROM app_license_payments p JOIN app_admin_finance_entries f ON p.id=f.id WHERE p.id=${q(reqId(3))}::uuid AND p.payment_after=${q(reqId(1))}::uuid AND p.amount=f.amount AND f.entry_type='income' AND f.payment_method='transferencia';`),'1');
run(`UPDATE app_licenses SET billing_cycle='annual',billing_term_years=1,annual_amount=1632000,updated_at=now() WHERE business_id=${q(b)}::uuid;`);
offer=overview(ownerCtx).quote;
check('annual renewal respects contracted annual amount',[offer.kind,offer.amount,offer.months],['renewal',1632000,12]);
run(`UPDATE app_licenses SET expires_at=NULL,billing_cycle='permanent',updated_at=now() WHERE business_id=${q(b)}::uuid;`);
check('permanent license requires manual commercial handling',overview(ownerCtx).quote,null);
// Versioned offer: existing contracts and earlier approvals above remain unchanged.
run(`ALTER TABLE app_licenses ADD COLUMN license_type text DEFAULT 'subscription';
 ALTER TABLE app_quotations ADD COLUMN id uuid DEFAULT gen_random_uuid(), ADD COLUMN status text, ADD COLUMN created_at timestamptz DEFAULT now(), ADD COLUMN updated_at timestamptz DEFAULT now(), ADD COLUMN price_breakdown jsonb, ADD COLUMN plan_type text, ADD COLUMN modules jsonb, ADD COLUMN setup_amount numeric, ADD COLUMN monthly_amount numeric, ADD COLUMN annual_amount numeric;
 ALTER TABLE app_license_plan_settings ADD COLUMN annual_discount_percent numeric DEFAULT 15;
 INSERT INTO app_license_plan_settings(plan_key,display_name,monthly_amount,setup_amount,modules,module_prices,user_limit,device_limit,annual_discount_percent)
 SELECT 'professional','Profesional',200000,1500000,modules,module_prices,20,8,15 FROM app_license_plan_settings WHERE plan_key='basic';
 INSERT INTO app_license_plan_settings(plan_key,display_name,monthly_amount,setup_amount,modules,module_prices,user_limit,device_limit,annual_discount_percent)
 SELECT 'enterprise','Empresa',320000,2000000,modules,module_prices,50,15,15 FROM app_license_plan_settings WHERE plan_key='basic';`);
run(read('20261231_subscription_first_month.sql'));
run(read('20261231_subscription_reporting.sql'));
run(read('20261231_subscription_first_month.sql')); // reapply harmlessly
check('31 January to leap February',run("SELECT app_private.subscription_due('2028-01-31',1,31)"),'2028-02-29');
check('31 January to nonleap February',run("SELECT app_private.subscription_due('2027-01-31',1,31)"),'2027-02-28');
check('February to March retains original anchor',run("SELECT app_private.subscription_due('2027-02-28',1,31)"),'2027-03-31');
check('annual leap year boundary',run("SELECT app_private.subscription_due('2028-02-29',12,31)"),'2029-02-28');
const v2=(ctx,choice={})=>JSON.parse(invoke(ctx,`SELECT app_subscription_overview_v2('Mattsystem',${ctx===adminCtx},${q(JSON.stringify(choice))}::jsonb)`));
check('legacy permanent still does not offer base subscription',v2(ownerCtx).quote,null);
// The fixture's other owner has a fresh trial.
for(const [plan,base,month,annualFirst,annualRenewal] of [['basic',1200000,120000,2322000,1224000],['professional',1500000,200000,3370000,2040000],['enterprise',2000000,320000,4992000,3264000]]){
 const mon=v2(otherCtx,{plan,cycle:'monthly',timing:'preserve',addons:[]}).quote;
 check(plan+' no extra first month',[mon.amount,mon.monthly,mon.firstRecurring],[base,month,0]);
 const yr=v2(otherCtx,{plan,cycle:'annual',timing:'preserve',addons:[]}).quote;
 check(plan+' approved annual initial/renewal',[yr.amount,yr.annual],[annualFirst,annualRenewal]);
}
const choice={plan:'basic',cycle:'monthly',timing:'preserve',addons:[]};
const fresh=v2(otherCtx,choice).quote;
const immediate=v2(otherCtx,{...choice,timing:'immediate'}).quote;
check('preservation starts after free period',run(`SELECT (${q(fresh.startsAt)}::date=${q(fresh.expiresAt)}::date+1)`),'t');
check('immediate starts on Paraguay date',run(`SELECT ${q(immediate.startsAt)}::date=(now() AT TIME ZONE 'America/Asuncion')::date`),'t');
const proof3=Buffer.from('%PDF-1.7 QA first month').toString('base64');
const submitV2=(id,offer,reference='QA-V2',file=proof3)=>JSON.parse(invoke(otherCtx,`SELECT app_subscription_submit_v2(${q(id)}::uuid,'Mattsystem',${q(offer.kind)},${q(offer.quoteId)},${q(reference)},'','application/pdf',${q(file)},${q(JSON.stringify(offer.selection))}::jsonb)`));
const reviewV2=(id,offer,action='approve')=>JSON.parse(invoke(adminCtx,`SELECT app_subscription_review_v2(${q(id)}::uuid,'Mattsystem',${q(action)},'QA fictitious',true,${q(offer.quoteId)})`));
const initialState=paymentState();
check('v2 submitted without recording income',submitV2(reqId(4),fresh).status,'pending');
check('v2 pending duplicate blocked',submitV2(reqId(5),fresh).error,'pending');
check('v2 pending has unchanged cash',paymentState(),initialState);
check('v2 mismatched review token rejected',reviewV2(reqId(4),{quoteId:'x'.repeat(64)}).error,'changed');
check('v2 rejected receipt records no cash',reviewV2(reqId(4),fresh,'reject').status,'rejected');
check('v2 resubmission after rejection',submitV2(reqId(5),fresh).status,'pending');
check('v2 admin sees current reviewed dates',v2(adminCtx).requests.find(r=>r.id===reqId(5)).review_quote.nextDue,fresh.nextDue);
check('v2 approval one actual income',reviewV2(reqId(5),fresh).status,'approved');
check('v2 exactly one total',[paymentState().payments-initialState.payments,paymentState().income-initialState.income,paymentState().total-initialState.total],[1,1,1200000]);
check('v2 approval replay',reviewV2(reqId(5),fresh).replayed,true);
check('v2 first included month allocated not charged',JSON.parse(run(`SELECT json_build_array(amount,covered_monthly_amount) FROM app_license_payments WHERE id=${q(reqId(5))}::uuid`)),[1200000,120000]);
check('v2 customer can retrieve own proof',JSON.parse(invoke(otherCtx,`SELECT app_subscription_owner_proof(${q(reqId(5))}::uuid)`)).base64.replace(/\s/g,''),proof3);
check('v2 other tenant cannot retrieve proof',invoke(ownerCtx,`SELECT COALESCE(app_subscription_owner_proof(${q(reqId(5))}::uuid)::text,'NULL')`),'NULL');
const next=v2(otherCtx).quote;
check('v2 early renewal only recurring and contiguous',[next.kind,next.amount,next.startsAt],['renewal',120000,fresh.nextDue]);
const proof4=Buffer.from('%PDF-1.7 QA recurring').toString('base64');
check('v2 early renewal pending',submitV2(reqId(6),next,'QA-V2-RENEW',proof4).status,'pending');
check('v2 early renewal approved',reviewV2(reqId(6),next).nextDue??v2(otherCtx).quote.expiresAt,next.nextDue);
check('v2 total no duplicated setup',paymentState().total-initialState.total,1320000);
const manualOffer=v2(otherCtx).quote;
const manualProof=Buffer.from('%PDF-1.7 QA real-looking but fictional cash receipt').toString('base64');
const manualSql=(id,confirmed=true)=>`SELECT app_subscription_manual_v2(${q(id)}::uuid,${q(created.businessId)}::uuid,'Mattsystem','{}',${q(manualOffer.quoteId)},'QA-CASH','application/pdf',${q(manualProof)},${confirmed},'efectivo')`;
check('manual verified cash quote explicitly requires confirmation',JSON.parse(invoke(adminCtx,manualSql(reqId(7),false))).error,'invalid');
check('manual verified cash approved once',JSON.parse(invoke(adminCtx,manualSql(reqId(7)))).paymentId,reqId(7));
check('manual receipt replay no extra income',JSON.parse(invoke(adminCtx,manualSql(reqId(7)))).replayed,true);
check('manual records correct payment method',run(`SELECT payment_method FROM app_admin_finance_entries WHERE id=${q(reqId(7))}::uuid`),'efectivo');
check('manual charge only renewal',paymentState().total-initialState.total,1440000);
// Annual payment using a second synthetic signup, not a reused live contract.
check('annual fixture registration starts',call(start('annual-qa@example.invalid','8',version,'9')),'send');
const annualCreated=JSON.parse(call(confirm('8')));
const annualOwner=run(`SELECT id FROM app_users WHERE business_id=${q(annualCreated.businessId)} AND role='admin'`);
const annualCtx=actorContext(annualOwner,annualCreated.businessId);
const annualOffer=v2(annualCtx,{plan:'professional',cycle:'annual',timing:'immediate',addons:[]}).quote;
check('annual professional confirmed price',[annualOffer.amount,annualOffer.annual,annualOffer.months],[3370000,2040000,12]);
const annualFile=Buffer.from('%PDF-1.7 QA annual plan').toString('base64');
check('annual customer submits',JSON.parse(invoke(annualCtx,`SELECT app_subscription_submit_v2(${q(reqId(8))}::uuid,'Mattsystem','activation',${q(annualOffer.quoteId)},'QA-ANNUAL','','application/pdf',${q(annualFile)},${q(JSON.stringify(annualOffer.selection))}::jsonb)`)).status,'pending');
const beforeAnnual=paymentState();
check('annual approval single charge',reviewV2(reqId(8),annualOffer).status,'approved');
check('annual income not setup plus 12 installments',paymentState().total-beforeAnnual.total,3370000);
check('annual renewal uses twelve discounted months',v2(annualCtx).quote.amount,2040000);
check('no false overdue balance for included month',run(`SELECT count(*) FROM app_private.admin_ops_monthly_report() WHERE business_id=${q(created.businessId)}::uuid AND state='overdue'`),'0');
run(`UPDATE app_licenses SET expires_at=((now() AT TIME ZONE 'America/Asuncion')::date-3),status='expired',updated_at=now() WHERE business_id=${q(created.businessId)}::uuid`);
const overdue=v2(otherCtx).quote;
check('overdue renewal restarts on today in Paraguay',run(`SELECT ${q(overdue.startsAt)}::date=(now() AT TIME ZONE 'America/Asuncion')::date`),'t');
check('overdue amount contains no setup',overdue.amount,120000);
// Manual direct contracting without imposing a fictitious trial on a newly created business.
const directBid='98000000-0000-4000-8000-000000000001';
run(`INSERT INTO businesses(id,name,slug,active) VALUES('${directBid}','QA direct business','qa-direct-no-trial',true);
 INSERT INTO app_business_config(business_id,industry_key,config_mode,modules) VALUES('${directBid}','comercios_generales','template','["products","sales","inventory","cash"]')`);
const directChoice={plan:'enterprise',cycle:'monthly',timing:'immediate',addons:[]};
const directOffer=JSON.parse(invoke(adminCtx,`SELECT app_subscription_admin_quote_v2('${directBid}'::uuid,'Mattsystem',${q(JSON.stringify(directChoice))}::jsonb)`));
check('direct admin quote creates no license before paid',[directOffer.newLicense,directOffer.amount,run(`SELECT count(*) FROM app_licenses WHERE business_id='${directBid}'`)],[true,2000000,'0']);
const directProof=Buffer.from('%PDF-1.7 QA direct enterprise receipt').toString('base64');
const directManual=`SELECT app_subscription_manual_v2('${reqId(9)}'::uuid,'${directBid}'::uuid,'Mattsystem',${q(JSON.stringify(directOffer.selection))}::jsonb,${q(directOffer.quoteId)},'QA-DIRECT','application/pdf',${q(directProof)},true,'transferencia')`;
const directState=paymentState();
check('direct admin activation creates real license and exactly one fictitious payment',JSON.parse(invoke(adminCtx,directManual)).status,'approved');
check('direct first charge exactly enterprise setup',paymentState().total-directState.total,2000000);
check('direct activation creates no free trial claim',run(`SELECT count(*) FROM app_trial_claims WHERE business_id='${directBid}'`),'0');
check('direct license active and renewal contracted',run(`SELECT count(*) FROM app_licenses WHERE business_id='${directBid}' AND status='active' AND monthly_amount=320000 AND NOT is_trial`),'1');
// A newly accepted quotation is an immutable price snapshot, not a live catalog estimate.
const quotedBid='98000000-0000-4000-8000-000000000002';
run(`INSERT INTO businesses(id,name,slug,active) VALUES('${quotedBid}','QA quoted business','qa-quoted-no-trial',true);
 INSERT INTO app_business_config(business_id,industry_key,config_mode,modules) VALUES('${quotedBid}','comercios_generales','template','["products","sales","inventory","cash"]');
 INSERT INTO app_quotations(business_id,status,plan_type,modules,setup_amount,monthly_amount,annual_amount,price_breakdown)
 VALUES('${quotedBid}','accepted','monthly','[]',1400000,120000,0,'{"firstMonthIncluded":true,"licensePlanKey":"basic","includedModules":["products","sales","inventory","cash"],"renewalMonthlyAmount":120000,"initialPayable":1400000,"userLimit":10,"deviceLimit":5,"services":[{"key":"configuration","setup":200000,"monthly":0}]}')`);
const custom=JSON.parse(invoke(adminCtx,`SELECT app_subscription_admin_quote_v2('${quotedBid}'::uuid,'Mattsystem','{}')`));
check('accepted custom quote keeps exact snapshot amount and included month',[custom.fixedQuote,custom.amount,custom.monthly,custom.configurationAmount],[true,1400000,120000,200000]);
const customFile=Buffer.from('%PDF-1.7 QA custom accepted').toString('base64');
const quotedBefore=paymentState();
check('accepted quote activated once',JSON.parse(invoke(adminCtx,`SELECT app_subscription_manual_v2('${reqId(10)}'::uuid,'${quotedBid}'::uuid,'Mattsystem',${q(JSON.stringify(custom.selection))}::jsonb,${q(custom.quoteId)},'QA-CUSTOM','application/pdf',${q(customFile)},true,'transferencia')`)).status,'approved');
check('accepted quote single cash amount',paymentState().total-quotedBefore.total,1400000);
check('accepted quote converted after receipt verification',run(`SELECT status FROM app_quotations WHERE business_id='${quotedBid}'`),'converted');
check('configuration is not counted twice',JSON.parse(run(`SELECT json_build_array(setup_amount,configuration_amount) FROM app_licenses WHERE business_id='${quotedBid}'`)),[1200000,200000]);
console.log(JSON.stringify({approved:checks.length,subscriptionPostgresChecks:checks.length-beforeBilling,checks,disposableDatabase:db,externalDatabaseCalls:0,realEmails:0,realPayments:0},null,2));
