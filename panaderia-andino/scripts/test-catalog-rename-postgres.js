'use strict';
// Real PostgreSQL in a new disposable database, no production URLs or credentials.
const assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path');
const container=process.env.PG_CONTAINER||'';
if(process.env.MS_QA_ISOLATED!=='1'||!/^[a-f0-9]{12,64}$/.test(container))throw Error('Disposable CI service required');
const db='mattsystem_catalog_rename_qa';
function run(sql,{database=db,fail=false}={}){
 const p=spawnSync('docker',['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d',database],{input:sql,encoding:'utf8'});
 if(fail){assert.notEqual(p.status,0,'unexpected success');return p.stderr;}
 assert.equal(p.status,0,p.stderr||p.error?.message);return p.stdout.trim();
}
assert.equal(run('SELECT current_database()',{database:'mattsystem_sale_cancel_qa'}),'mattsystem_sale_cancel_qa');
run('CREATE DATABASE '+db,{database:'mattsystem_sale_cancel_qa'});
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',c='00000000-0000-4000-8000-000000000003',d='00000000-0000-4000-8000-000000000004';
const q=x=>"'"+String(x).replaceAll("'","''")+"'";
run(`DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='mattsystem_app') THEN CREATE ROLE mattsystem_app NOLOGIN; END IF; END $$;
CREATE TABLE public.businesses(id uuid PRIMARY KEY,name text NOT NULL,active boolean NOT NULL DEFAULT true);
CREATE TABLE public.app_business_config(business_id uuid PRIMARY KEY REFERENCES businesses(id),industry_key text,catalog_slug text UNIQUE,enabled boolean NOT NULL DEFAULT true,product_ids jsonb NOT NULL DEFAULT '["synthetic-product"]');
CREATE TABLE public.schema_migrations(version text PRIMARY KEY);
CREATE TABLE public.catalog_order_fixture(business_id uuid REFERENCES businesses(id),amount int);
-- Only the publication predicate is a fixture. The real migration's registry,
-- triggers, transaction, uniqueness and alias access are exercised unchanged.
CREATE FUNCTION public.app_catalog_display_published(c public.app_business_config,sys text) RETURNS boolean LANGUAGE sql STABLE AS $$SELECT c.enabled AND sys='Mattsystem'$$;
INSERT INTO businesses(id,name) VALUES(${q(a)},'Hamburguesería Ña Juana'),(${q(b)},'Hamburguesería Ña Juana'),(${q(c)},'Sin publicar'),(${q(d)},'Otra tienda');
INSERT INTO app_business_config(business_id,industry_key,catalog_slug) VALUES(${q(a)},'restaurantes','barberia-benitez'),(${q(b)},'restaurantes','hamburgueseria-na-juana'),(${q(c)},'comercios_generales',NULL),(${q(d)},'comercios_generales','otra-tienda');
INSERT INTO catalog_order_fixture VALUES(${q(a)},25000);
`);
const migration=fs.readFileSync(path.join(__dirname,'../migrations/20261231_catalog_rename_links.sql'),'utf8');
run('BEGIN;\n'+migration+'\nCOMMIT;');
const checks=[];function check(name,actual,expected){assert.equal(actual,expected,name);checks.push(name);}
const slug=id=>run(`SELECT catalog_slug FROM app_business_config WHERE business_id=${q(id)}`);
const alias=x=>run(`SET ROLE mattsystem_app; SELECT public.app_catalog_redirect_slug(${q(x)},'Mattsystem'); RESET ROLE;`);
check('old name corrected with distinct suffix',slug(a),'hamburgueseria-na-juana-2');
check('existing canonical owner preserved',slug(b),'hamburgueseria-na-juana');
check('old link goes to original tenant',alias('barberia-benitez'),'hamburgueseria-na-juana-2');
check('direct canonical is not a redirect',alias('hamburgueseria-na-juana-2'),'');
check('unknown link has no redirect',alias('unregistered-link'),'');
check('unpublished draft does not get an invented link',slug(c),'');
check('order and stock selection not changed',run(`SELECT amount||':'||product_ids::text FROM catalog_order_fixture JOIN app_business_config USING(business_id) WHERE business_id=${q(a)}`),'25000:["synthetic-product"]');
run(`UPDATE businesses SET name='Pizzería del Este' WHERE id=${q(a)};`);
check('official name triggers catalog rename',slug(a),'pizzeria-del-este');
check('initial alias goes directly to current name',alias('barberia-benitez'),'pizzeria-del-este');
check('intermediate alias goes directly to current name',alias('hamburgueseria-na-juana-2'),'pizzeria-del-este');
run(`UPDATE businesses SET name='Barbería Benítez' WHERE id=${q(d)};`);
check('another business cannot claim historic URL',slug(d),'barberia-benitez-2');
check('original tenant still owns historical URL',alias('barberia-benitez'),'pizzeria-del-este');
assert.match(run(`UPDATE app_business_config SET catalog_slug='barberia-benitez' WHERE business_id=${q(d)};`,{fail:true}),/reservado/);checks.push('direct slug writes cannot bypass registry');
run(`UPDATE businesses SET name='PIZZERÍA DEL ESTE' WHERE id=${q(a)}; UPDATE app_business_config SET industry_key='panaderias' WHERE business_id=${q(a)};`);
check('case or industry update keeps correct existing address',slug(a),'pizzeria-del-este');
run(`UPDATE app_business_config SET enabled=false WHERE business_id=${q(a)};`);
check('paused storefront cannot resolve historical link',alias('barberia-benitez'),'');
run(`UPDATE app_business_config SET enabled=true WHERE business_id=${q(a)}; UPDATE businesses SET active=false WHERE id=${q(a)};`);
check('inactive business cannot resolve historical link',alias('barberia-benitez'),'');
run(`UPDATE businesses SET active=true WHERE id=${q(a)};`);
check('reactivation keeps historical link',alias('barberia-benitez'),'pizzeria-del-este');
check('wrong system cannot resolve link',run("SET ROLE mattsystem_app; SELECT public.app_catalog_redirect_slug('barberia-benitez','other');"),'');
run(`UPDATE businesses SET name='Barbería Benítez' WHERE id=${q(a)};`);
check('owner may reclaim own previous URL',slug(a),'barberia-benitez');
check('former canonical becomes alias',alias('pizzeria-del-este'),'barberia-benitez');
check('alias registry table inaccessible to application role',run("SELECT has_table_privilege('mattsystem_app','public.app_catalog_slug_registry','SELECT')"),'f');
check('rename helper inaccessible to application role',run("SELECT has_function_privilege('mattsystem_app','public.app_catalog_reconcile_slug(uuid)','EXECUTE')"),'f');
check('private registry RLS enabled',run("SELECT relrowsecurity FROM pg_class WHERE oid='public.app_catalog_slug_registry'::regclass"),'t');
run('BEGIN;\n'+migration+'\nCOMMIT;');
check('migration rerun preserves known links',alias('pizzeria-del-este'),'barberia-benitez');
check('migration ledger idempotent',run("SELECT count(*) FROM schema_migrations WHERE version='20261231_catalog_rename_links'"),'1');
console.log(JSON.stringify({approved:checks.length,checks,disposableDatabase:db,externalDatabaseCalls:0},null,2));
