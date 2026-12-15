-- Run only on the isolated QA branch with the migration owner. Synthetic business fixtures always roll back.
BEGIN;
SET LOCAL statement_timeout='30s';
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
DECLARE b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); cp uuid:=gen_random_uuid(); ownerid uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); cook uuid:=gen_random_uuid(); readcook uuid:=gen_random_uuid(); supervisorid uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid(); br uuid; br2 uuid:=gen_random_uuid(); cb uuid; oid uuid; pickup uuid; localoid uuid:=gen_random_uuid(); req jsonb; r jsonb; checks jsonb:='{}'; mods jsonb:='["products","delivery","sales","inventory","cash"]'; err text;
BEGIN
 BEGIN
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA restaurant','qa-dispatch-'||b),(c,'QA general store','qa-dispatch-'||c);
 SELECT id INTO br FROM public.app_branches WHERE business_id=b AND is_main AND active;
 SELECT id INTO cb FROM public.app_branches WHERE business_id=c AND is_main AND active;
 INSERT INTO public.app_branches(id,business_id,code,name) VALUES(br2,b,'QA-SECOND','QA second branch');
 INSERT INTO public.app_licenses(business_id,license_code,plan,status,expires_at,user_limit,modules,is_trial) VALUES(b,'qa-dispatch-'||b,'enterprise','active',current_date+15,100,mods,false),(c,'qa-dispatch-'||c,'enterprise','active',current_date+15,100,mods,false);
 INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status) VALUES(b,'delivery',true,true,'active'),(c,'delivery',true,true,'active') ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active';
 INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode,preparation_area) VALUES(p,b,'QA burger',25000,'unlimited','kitchen'),(cp,c,'QA product',25000,'unlimited','unassigned');
 INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_slug,catalog_product_ids,catalog_profile,catalog_delivery_fee) VALUES(b,'restaurantes',mods,true,'qa-dispatch-'||b,jsonb_build_array(p),'{"salesMode":"orders"}',5000),(c,'comercios_generales',mods,true,'qa-dispatch-'||c,jsonb_build_array(cp),'{"salesMode":"orders"}',5000)
 ON CONFLICT(business_id) DO UPDATE SET industry_key=excluded.industry_key,modules=excluded.modules,catalog_orders_enabled=true,catalog_slug=excluded.catalog_slug,catalog_product_ids=excluded.catalog_product_ids,catalog_profile=excluded.catalog_profile,catalog_delivery_fee=excluded.catalog_delivery_fee;
 INSERT INTO public.app_catalog_menu_config(business_id,menu_type,live_type) VALUES(b,'gastronomic','gastronomic') ON CONFLICT(business_id) DO UPDATE SET menu_type='gastronomic',live_type='gastronomic';
 INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,permissions) VALUES(ownerid,b,'QA owner','qa-'||ownerid||'@example.invalid','!disabled','admin','{}'),(cashier,b,'QA cashier','qa-'||cashier||'@example.invalid','!disabled','employee','{"delivery.view":true,"delivery.manage":true,"sales.create":true}'),(driver,b,'QA driver','qa-'||driver||'@example.invalid','!disabled','employee','{"delivery.dispatch":true}'),(viewer,b,'QA read-only','qa-'||viewer||'@example.invalid','!disabled','employee','{"delivery.dispatch":true}');
 INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,permissions) VALUES
 (cook,b,'QA cook','qa-'||cook||'@example.invalid','!disabled','employee','{"delivery.kitchen":true}'),
 (readcook,b,'QA kitchen read-only','qa-'||readcook||'@example.invalid','!disabled','employee','{"delivery.kitchen":true}'),
 (supervisorid,b,'QA supervisor','qa-'||supervisorid||'@example.invalid','!disabled','supervisor','{"delivery.kitchen":true,"delivery.dispatch":true}'),
 (denied,b,'QA no permissions','qa-'||denied||'@example.invalid','!disabled','employee','{}');
 INSERT INTO public.app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate) SELECT b,u,br,true,u NOT IN(viewer,readcook) FROM unnest(ARRAY[cashier,driver,viewer,cook,readcook,supervisorid,denied]) u ON CONFLICT(business_id,user_id,branch_id) DO UPDATE SET can_view=true,can_operate=excluded.can_operate;
 PERFORM pg_temp.qa_dispatch_context(NULL,NULL,b);
 req:=jsonb_build_object('businessId',b,'requestId',gen_random_uuid(),'method','delivery','recipient','Cliente QA','phone','0981000000','address','Ubicación GPS','notes','','date','','paymentPreference','cash','expectedDeliveryFee',5000,'items',jsonb_build_array(jsonb_build_object('productId',p,'quantity',1,'expectedPrice',25000)));
 r:=public.app_catalog_submit_order_v2(b,'Mattsystem',req||'{"location":{"latitude":-25.5167,"longitude":-54.6167}}'::jsonb);
 IF r?'error' THEN RAISE EXCEPTION 'GPS order: %',r->>'error'; END IF;
 SELECT id INTO oid FROM public.app_delivery_orders WHERE business_id=b AND idempotency_key='catalog:'||(req->>'requestId');
 checks:=checks||jsonb_build_object('daily_number_first',r->>'orderNumber'='PED-0001' AND EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE id=oid AND business_id=b AND daily_order_number='PED-0001' AND order_number LIKE 'WEB-%'),'delivery_total',(r->>'total')::numeric=30000);
 r:=public.app_catalog_submit_order_v2(b,'Mattsystem',req||'{"location":{"latitude":-25.5167,"longitude":-54.6167}}'::jsonb);
 checks:=checks||jsonb_build_object('retry_same_daily_number',r->>'duplicate'='true' AND r->>'orderNumber'='PED-0001' AND (SELECT count(*)=1 FROM public.app_delivery_orders WHERE business_id=b AND idempotency_key='catalog:'||(req->>'requestId')));
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 UPDATE public.app_business_config SET gastronomic_area_routing_enabled=true WHERE business_id=b;
 UPDATE public.app_catalog_menu_config SET live_type='commercial' WHERE business_id=b;
 UPDATE public.app_delivery_orders SET status='confirmed' WHERE business_id=b AND id=oid;
 INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode,preparation_area) VALUES(gen_random_uuid(),b,'QA drink',5000,'unlimited','bar');
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) SELECT b,oid,id,'QA drink',2,5000,10000 FROM public.app_products WHERE business_id=b AND name='QA drink';
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('kitchen_without_published_gastronomic_menu',r->>'enabled'='true' AND r->'orders' @> jsonb_build_array(jsonb_build_object('id',oid)),
 'kitchen_food_only',r->'orders' @> jsonb_build_array(jsonb_build_object('id',oid,'items',jsonb_build_array(jsonb_build_object('description','QA burger')))) AND NOT (r->'orders' @> jsonb_build_array(jsonb_build_object('id',oid,'items',jsonb_build_array(jsonb_build_object('description','QA drink'))))),
 'kitchen_no_contact_or_prices',EXISTS(SELECT 1 FROM jsonb_array_elements(r->'orders') q WHERE q->>'id'=oid::text AND NOT (q ?| ARRAY['address','phone','total','delivery_latitude','delivery_longitude','payment_method'])));
 PERFORM pg_temp.qa_dispatch_context(b,readcook);
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('cook_readonly_can_view',r->>'canView'='true' AND r->>'canOperate'='false');
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'status',oid,'preparing');
 checks:=checks||jsonb_build_object('cook_readonly_cannot_operate',r->>'error'='forbidden');
 PERFORM pg_temp.qa_dispatch_context(b,denied);
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('no_permission_no_kitchen',r->>'error'='forbidden');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('no_permission_no_dispatch',r->>'error'='forbidden');
 PERFORM pg_temp.qa_dispatch_context(b,cook);
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('cook_sees_food',r->>'canOperate'='true' AND r->'orders' @> jsonb_build_array(jsonb_build_object('id',oid)));
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br2,'queue');
 checks:=checks||jsonb_build_object('cook_branch_isolation',r->>'error'='forbidden');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('cook_no_dispatch',r->>'error'='forbidden');
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'status',oid,'preparing');
 checks:=checks||jsonb_build_object('kitchen_start',r->>'status'='preparing');
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'status',oid,'ready');
 checks:=checks||jsonb_build_object('kitchen_ready',r->>'status'='ready');
 PERFORM pg_temp.qa_dispatch_context(b,supervisorid);
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'info');
 checks:=checks||jsonb_build_object('supervisor_explicit_kitchen',r->>'canOperate'='true');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'info');
 checks:=checks||jsonb_build_object('supervisor_explicit_dispatch',r->>'canManage'='true');
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 UPDATE public.app_catalog_menu_config SET live_type='gastronomic' WHERE business_id=b;
 PERFORM pg_temp.qa_dispatch_context(NULL,NULL,b);

 r:=public.app_catalog_submit_order_v2(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'method','pickup','expectedDeliveryFee',0,'location','{"latitude":0,"longitude":0}'::jsonb));
 checks:=checks||jsonb_build_object('pickup_rejects_gps',r->>'error'='invalid');
 r:=public.app_catalog_submit_order_v2(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'method','pickup','expectedDeliveryFee',0,'address',''));
 checks:=checks||jsonb_build_object('pickup_without_gps',r->>'duplicate'='false');
 SELECT id INTO pickup FROM public.app_delivery_orders WHERE business_id=b AND daily_order_number=r->>'orderNumber' AND order_day=(now() AT TIME ZONE 'America/Asuncion')::date;
 checks:=checks||jsonb_build_object('daily_number_second',r->>'orderNumber'='PED-0002' AND pickup IS NOT NULL);
 checks:=checks||jsonb_build_object('pickup_no_coordinates',EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE id=pickup AND delivery_latitude IS NULL AND delivery_longitude IS NULL));
 PERFORM pg_temp.qa_dispatch_context(NULL,NULL,c);
 r:=public.app_catalog_submit_order_v2(c,'Mattsystem',req||jsonb_build_object('businessId',c,'requestId',gen_random_uuid(),'address','Calle QA 123','items',jsonb_build_array(jsonb_build_object('productId',cp,'quantity',1,'expectedPrice',25000))));
 checks:=checks||jsonb_build_object('commercial_address_delivery',r->>'duplicate'='false');
 r:=public.app_catalog_submit_order_v2(c,'Mattsystem',req||jsonb_build_object('businessId',c,'requestId',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('productId',cp,'quantity',1,'expectedPrice',25000)),'location','{"latitude":0,"longitude":0}'::jsonb));
 -- Migration 165 permits GPS in entitled public catalogs, independently of cuisine.
 checks:=checks||jsonb_build_object('commercial_accepts_gps',r->>'duplicate'='false' AND EXISTS(SELECT 1 FROM public.app_delivery_orders d WHERE d.business_id=c AND d.daily_order_number=r->>'orderNumber' AND d.delivery_latitude=0 AND d.delivery_longitude=0),'commercial_receipt_private',NOT (r ?| ARRAY['location','latitude','longitude','delivery_latitude','delivery_longitude','address','phone']));
 r:=public.app_catalog_submit_order_v2(c,'Mattsystem',req||jsonb_build_object('businessId',c,'requestId',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('productId',cp,'quantity',1,'expectedPrice',25000)),'location','{"latitude":91,"longitude":0}'::jsonb));
 checks:=checks||jsonb_build_object('commercial_invalid_gps_rejected',r->>'error'='invalid');
 UPDATE public.app_business_config SET catalog_delivery=false WHERE business_id=c;
 r:=public.app_catalog_submit_order_v2(c,'Mattsystem',req||jsonb_build_object('businessId',c,'requestId',gen_random_uuid(),'items',jsonb_build_array(jsonb_build_object('productId',cp,'quantity',1,'expectedPrice',25000)),'location','{"latitude":0,"longitude":0}'::jsonb));
 checks:=checks||jsonb_build_object('commercial_disabled_delivery_rejected',r->>'error' IN ('invalid','unavailable'));
 -- Fixture status changes: API/cashier browser integration is tested separately.
 UPDATE public.app_delivery_orders SET status='ready' WHERE id IN(oid,pickup);
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key) VALUES(localoid,b,br,'QA-LOCAL','QA local','Consumo en el local','ready','qa-local-'||localoid);
 PERFORM pg_temp.qa_dispatch_context(b,driver);
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'queue');
 checks:=checks||jsonb_build_object('excludes_local_and_pickup',jsonb_array_length(coalesce(r->'orders','[]'))=1 AND r->'orders' @> jsonb_build_array(jsonb_build_object('id',oid)));
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br2,'queue');checks:=checks||jsonb_build_object('branch_isolation',r->>'error'='forbidden');
 r:=public.app_catalog_delivery_board(c,'Mattsystem',cb,'queue');checks:=checks||jsonb_build_object('tenant_isolation',r->>'error'='forbidden');
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');checks:=checks||jsonb_build_object('driver_no_kitchen',r->>'error'='forbidden');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'delivered');checks:=checks||jsonb_build_object('no_skip_to_delivered',r->>'error'='conflict');
 PERFORM pg_temp.qa_dispatch_context(b,viewer);
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'queue');checks:=checks||jsonb_build_object('readonly_can_view',r->>'canView'='true' AND r->>'canManage'='false');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'out_for_delivery');checks:=checks||jsonb_build_object('readonly_cannot_operate',r->>'error'='forbidden');
 PERFORM pg_temp.qa_dispatch_context(b,driver);
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'out_for_delivery');checks:=checks||jsonb_build_object('start_dispatch',r->>'status'='out_for_delivery');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'out_for_delivery');checks:=checks||jsonb_build_object('idempotent_start',r->>'duplicate'='true');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'delivered');checks:=checks||jsonb_build_object('finish_dispatch',r->>'status'='delivered');
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'status',oid,'delivered');checks:=checks||jsonb_build_object('idempotent_finish',r->>'duplicate'='true','exactly_two_events',(SELECT count(*)=2 FROM public.app_delivery_events WHERE order_id=oid AND event_type IN ('status_out_for_delivery','status_delivered')));
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 r:=public.app_catalog_delivery_board(b,'Mattsystem',br,'info');checks:=checks||jsonb_build_object('owner_dispatch',r->>'canManage'='true');
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'info');checks:=checks||jsonb_build_object('owner_kitchen',r->>'canOperate'='true');
 PERFORM pg_temp.qa_dispatch_context(b,cashier);
 r:=public.app_catalog_kitchen_board(b,'Mattsystem',br,'queue');checks:=checks||jsonb_build_object('cashier_no_kitchen',r->>'error'='forbidden');
 RAISE EXCEPTION USING ERRCODE='PQA01',MESSAGE='Rollback synthetic fixtures';
 EXCEPTION WHEN SQLSTATE 'PQA01' THEN NULL;
 WHEN OTHERS THEN GET STACKED DIAGNOSTICS err=MESSAGE_TEXT;checks:=checks||jsonb_build_object('test_error',err,'sqlstate',SQLSTATE);
 END;
 PERFORM set_config('qa.dispatch_results',checks::text,true);
END $qa$;
SELECT current_setting('qa.dispatch_results')::jsonb AS checks,(SELECT count(*) FROM public.businesses WHERE slug LIKE 'qa-dispatch-%') AS remaining;
DO $assert$ BEGIN IF EXISTS(SELECT 1 FROM jsonb_each(current_setting('qa.dispatch_results')::jsonb) WHERE value IS DISTINCT FROM 'true'::jsonb) OR (SELECT count(*) FROM jsonb_each(current_setting('qa.dispatch_results')::jsonb))<>41 THEN RAISE EXCEPTION 'Dispatch integration failed'; END IF; END $assert$;
ROLLBACK;
