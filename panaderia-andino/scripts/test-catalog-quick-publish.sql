-- Isolated QA only; synthetic fixtures roll back.
BEGIN;
SET LOCAL statement_timeout='40s';
CREATE OR REPLACE FUNCTION pg_temp.qa_dispatch_context(bid uuid,uid uuid,pub uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE sig text; msg text;
BEGIN
 PERFORM set_config('app.business_id',coalesce(bid::text,''),true);
 PERFORM set_config('app.user_id',coalesce(uid::text,''),true);
 PERFORM set_config('app.is_platform_admin','false',true);
 PERFORM set_config('app.login_email','',true);
 PERFORM set_config('app.ip_hash','',true);
 PERFORM set_config('app.bootstrap_mode','false',true);
 PERFORM set_config('app.public_catalog_business_id',coalesce(pub::text,''),true);
 msg:=coalesce(bid::text,'')||'|'||coalesce(uid::text,'')||'|false|||false|'||coalesce(pub::text,'');
 SELECT encode(public.hmac(convert_to(msg,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO sig FROM app_private.tenant_context_secret WHERE singleton;
 PERFORM set_config('app.context_signature',sig,true);
 IF public.app_context_is_valid() IS NOT TRUE THEN RAISE EXCEPTION 'QA context invalid'; END IF;
END $f$;
DO $qa$
DECLARE b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); u uuid:=gen_random_uuid(); e uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); z uuid:=gen_random_uuid(); o uuid:=gen_random_uuid(); foreign_p uuid:=gen_random_uuid(); br uuid; r jsonb; slug text; checks jsonb:='{}'; mods jsonb:='["dashboard","products","delivery","sales","inventory","cash"]'; spec jsonb:='{"sizes":[{"id":"personal","label":"personal","price":25000,"maxFlavors":1,"available":true},{"id":"mediana","label":"mediana","price":40000,"maxFlavors":2,"available":true},{"id":"grande","label":"grande","price":55000,"maxFlavors":2,"available":true},{"id":"familiar","label":"familiar","price":80000,"maxFlavors":2,"available":true}],"groups":[{"id":"ms-pizza-border-free-v1","label":"Borde","kind":"options","min":1,"max":1,"pricing":"sum","options":[{"id":"with-border","label":"Con borde","extra":0,"bySize":{},"available":true},{"id":"without-border","label":"Sin borde","extra":0,"bySize":{},"available":true}]},{"id":"sabores","label":"Sabores","kind":"flavors","min":1,"max":2,"pricing":"max","options":[{"id":"mozzarella","label":"mozzarella","extra":0,"bySize":{},"available":true},{"id":"pepperoni","label":"pepperoni","extra":0,"bySize":{},"available":true}]}],"allowNotes":true}';
BEGIN
 BEGIN
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA quick restaurant','qa-quick-'||b),(c,'QA foreign','qa-quick-'||c);
 SELECT id INTO br FROM public.app_branches WHERE business_id=b AND is_main AND active;
 INSERT INTO public.app_licenses(business_id,license_code,system_name,plan,status,expires_at,user_limit,modules,is_trial) VALUES(b,'QA-'||b,'Mattsystem','basic','active',current_date+15,10,mods,false);
 INSERT INTO public.app_catalog_permissions(business_id,enabled) VALUES(b,true) ON CONFLICT(business_id) DO UPDATE SET enabled=true;
 INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_product_ids,catalog_profile) VALUES(b,'restaurantes',mods,false,'[]',NULL) ON CONFLICT(business_id) DO UPDATE SET industry_key='restaurantes',modules=excluded.modules,catalog_orders_enabled=false,catalog_slug=NULL,catalog_product_ids='[]',catalog_profile=NULL;
 INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,permissions) VALUES(u,b,'QA owner','qa-'||u||'@example.invalid','!disabled','admin','{}'),(e,b,'QA employee','qa-'||e||'@example.invalid','!disabled','employee','{"products.manage":true}');
 INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode) VALUES(p,b,'QA normal',10000,'limited'),(z,b,'QA pizza',25000,'limited'),(o,b,'QA other',12000,'limited'),(foreign_p,c,'QA foreign',10000,'limited');
 INSERT INTO public.app_branch_inventory(business_id,branch_id,product_id,stock,average_cost) VALUES(b,br,p,0,0),(b,br,z,5,0) ON CONFLICT(business_id,branch_id,product_id) DO UPDATE SET stock=EXCLUDED.stock;
 PERFORM pg_temp.qa_dispatch_context(b,e);r:=public.app_catalog_quick_publish(b,'Mattsystem',p,NULL);checks:=checks||jsonb_build_object('employee_denied',r->>'error'='forbidden');
 PERFORM pg_temp.qa_dispatch_context(b,u);r:=public.app_catalog_quick_publish(b,'Mattsystem',foreign_p,NULL);checks:=checks||jsonb_build_object('cross_tenant_denied',r->>'error'='not_found');
 r:=public.app_catalog_quick_publish(b,'Mattsystem',p,NULL);IF r->>'published' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'first publication: %',r; END IF;
 SELECT catalog_slug INTO slug FROM public.app_business_config WHERE business_id=b;checks:=checks||jsonb_build_object('first_publication',slug IS NOT NULL);
 r:=public.app_catalog_public_profile(slug,'Mattsystem','data',false);checks:=checks||jsonb_build_object('zero_stock_not_buyable',EXISTS(SELECT 1 FROM jsonb_array_elements(r->'products') x WHERE x->>'id'=p::text AND x->>'available'='false'));
 r:=public.app_catalog_quick_publish(b,'Mattsystem',z,spec);IF r->>'published' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'pizza publication: %',r; END IF;
 r:=public.app_catalog_public_profile(slug,'Mattsystem','data',false);checks:=checks||jsonb_build_object('pizza_public_spec',EXISTS(SELECT 1 FROM jsonb_array_elements(r->'products') x WHERE x->>'id'=z::text AND x->'menuSpec'=spec AND x->>'available'='true'),'unchanged_stock',(SELECT stock=5 FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=z));
 r:=public.app_catalog_quick_publish(b,'Mattsystem',z,spec);checks:=checks||jsonb_build_object('retry_no_duplicate',r->>'published'='true' AND (SELECT jsonb_array_length(catalog_product_ids)=2 FROM public.app_business_config WHERE business_id=b));
 r:=public.app_catalog_quick_publish(b,'Mattsystem',o,'{"sizes":[],"groups":[],"allowNotes":"bad"}');checks:=checks||jsonb_build_object('invalid_spec_rejected',r->>'error'='invalid' AND NOT (SELECT catalog_product_ids ? o::text FROM public.app_business_config WHERE business_id=b));
 UPDATE public.app_business_config SET catalog_orders_enabled=false WHERE business_id=b;r:=public.app_catalog_quick_publish(b,'Mattsystem',o,NULL);checks:=checks||jsonb_build_object('paused_not_reopened',r->>'error'='catalog_inactive' AND NOT (SELECT catalog_orders_enabled FROM public.app_business_config WHERE business_id=b));
 RAISE EXCEPTION USING ERRCODE='PQA01',MESSAGE='Rollback synthetic QA fixtures';
 EXCEPTION WHEN SQLSTATE 'PQA01' THEN NULL; END;
 PERFORM set_config('qa.quick_checks',checks::text,true);
END $qa$;
SELECT current_setting('qa.quick_checks')::jsonb AS checks;
ROLLBACK;
