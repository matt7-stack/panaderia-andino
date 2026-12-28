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
console.log(JSON.stringify({approved:checks.length,checks,disposableDatabase:db,externalDatabaseCalls:0,realEmails:0,realPayments:0},null,2));
