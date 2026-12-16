BEGIN;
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
DECLARE b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); cp uuid:=gen_random_uuid(); ownerid uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid(); driver uuid:=gen_random_uuid(); viewer uuid:=gen_random_uuid(); cook uuid:=gen_random_uuid(); readcook uuid:=gen_random_uuid(); supervisorid uuid:=gen_random_uuid(); denied uuid:=gen_random_uuid(); br uuid; br2 uuid:=gen_random_uuid(); cb uuid; oid uuid; pickup uuid; localoid uuid:=gen_random_uuid(); req jsonb; r jsonb; checks jsonb:='{}'; mods jsonb:='["products","delivery","sales","inventory","cash"]'; err text; transferid uuid:=gen_random_uuid(); secondid uuid:=gen_random_uuid(); cancelledid uuid:=gen_random_uuid(); sess uuid; sale_id uuid; orderid uuid; method text; 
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

 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 -- All local orders are created before opening the till, including a cancelled order.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,cashier_payment_choice)
 SELECT x.id,b,br,'QA-'||x.id,'QA local','Consumo en el local',x.status,'qa-local-'||x.id,25000,25000,0,0,true,x.method
 FROM (VALUES(localoid,'confirmed','Efectivo'),(transferid,'confirmed','Transferencia'),(secondid,'confirmed','Efectivo'),(cancelledid,'cancelled','Efectivo')) x(id,status,method);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT b,x,p,'QA burger',1,25000,25000 FROM unnest(ARRAY[localoid,transferid,secondid,cancelledid]) x;
 IF (SELECT count(*) FROM public.app_cash_sessions WHERE business_id=b)<>0 OR jsonb_array_length(public.app_order_income_rows(b))<>0 THEN RAISE EXCEPTION 'Unpaid order affected income/cash'; END IF;
 r:=public.app_order_cash_settings(b,br,'policy',false,NULL,NULL);
 IF r->>'automatic' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Policy setting: %',r; END IF;
 UPDATE public.app_delivery_orders SET cashier_payment_choice=NULL WHERE business_id=b AND id IN (localoid,transferid);
 PERFORM pg_temp.qa_dispatch_context(b,cashier);
 r:=public.app_order_payment_action(b,'Mattsystem',br,localoid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'error' IS DISTINCT FROM 'cash_closed' THEN RAISE EXCEPTION 'Manual policy did not block: %',r; END IF;
 r:=public.app_order_payment_action(b,'Mattsystem',br,transferid,'order','collect','{"method":"Transferencia","total":25000,"confirmed":true}');
 IF r?'error' OR r->>'duplicate' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Transfer: %',r; END IF;
 IF (SELECT count(*) FROM public.app_cash_sessions WHERE business_id=b)<>0 OR (SELECT count(*) FROM public.app_cash_movements WHERE business_id=b)<>0 THEN RAISE EXCEPTION 'Transfer opened/changed cash'; END IF;
 sale_id:=(r->>'saleId')::uuid;
 r:=public.app_order_payment_action(b,'Mattsystem',br,transferid,'order','collect','{"method":"Transferencia","total":25000,"confirmed":true}');
 IF r->>'duplicate' IS DISTINCT FROM 'true' OR r->>'saleId' IS DISTINCT FROM sale_id::text THEN RAISE EXCEPTION 'Transfer retry: %',r; END IF;
 r:=public.app_order_cash_settings(b,br,'policy',true,NULL,NULL);
 IF r->>'error' IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Cashier altered policy: %',r; END IF;
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 r:=public.app_order_cash_settings(b,br,'policy',true,NULL,NULL);
 IF r->>'automatic' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Enable automatic: %',r; END IF;
 PERFORM pg_temp.qa_dispatch_context(b,cashier);
 r:=public.app_order_payment_action(b,'Mattsystem',br,localoid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'cashAutoOpened' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'First cash auto open: %',r; END IF;
 sale_id:=(r->>'saleId')::uuid;
 r:=public.app_order_payment_action(b,'Mattsystem',br,localoid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'duplicate' IS DISTINCT FROM 'true' OR r->>'saleId' IS DISTINCT FROM sale_id::text THEN RAISE EXCEPTION 'Cash retry: %',r; END IF;
 r:=public.app_order_payment_action(b,'Mattsystem',br,secondid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'cashAutoOpened' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Second cash did not reuse session: %',r; END IF;
 r:=public.app_order_payment_action(b,'Mattsystem',br,cancelledid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF NOT r?'error' THEN RAISE EXCEPTION 'Cancelled order charged: %',r; END IF;
 IF (SELECT count(*) FROM public.app_sales WHERE business_id=b)<>3 OR (SELECT count(*) FROM public.app_cash_sessions WHERE business_id=b AND opened_automatically AND opening_amount=0)<>1 OR (SELECT count(*) FROM public.app_cash_movements WHERE business_id=b)<>2 OR (SELECT sum(amount) FROM public.app_cash_movements WHERE business_id=b)<>50000 THEN RAISE EXCEPTION 'Duplicate or incorrect financial ledger'; END IF;
 IF jsonb_array_length(public.app_order_income_rows(b))<>3 OR (SELECT sum((x->>'amount')::numeric) FROM jsonb_array_elements(public.app_order_income_rows(b)) x)<>75000 THEN RAISE EXCEPTION 'Incorrect income projection: %',public.app_order_income_rows(b); END IF;
 IF (SELECT count(*) FROM public.app_audit_logs WHERE business_id=b AND action='cash.auto_opened')<>1 THEN RAISE EXCEPTION 'Missing auto open audit'; END IF;
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 SELECT id INTO sess FROM public.app_cash_sessions WHERE business_id=b AND status='open';
 r:=public.app_order_cash_settings(b,br,'adjust',NULL,sess,5000);
 IF r->>'openingAmount' IS DISTINCT FROM '5000' OR (SELECT opening_amount FROM public.app_cash_sessions WHERE id=sess)<>5000 OR jsonb_array_length(public.app_order_income_rows(b))<>3 OR (SELECT count(*) FROM public.app_audit_logs WHERE business_id=b AND action='cash.opening_amount_adjusted')<>1 THEN RAISE EXCEPTION 'Incorrect opening adjustment: %',r; END IF;
 UPDATE public.app_sales SET status='cancelled' WHERE id=sale_id;
 IF jsonb_array_length(public.app_order_income_rows(b))<>2 THEN RAISE EXCEPTION 'Cancelled sale still counted'; END IF;
 PERFORM pg_temp.qa_dispatch_context(NULL,NULL,b);
 req:=jsonb_build_object('businessId',b,'requestId',gen_random_uuid(),'method','pickup','recipient','Cliente QA','phone','0981000000','address','','notes','','date','','paymentPreference','cash','expectedDeliveryFee',0,'items',jsonb_build_array(jsonb_build_object('productId',p,'quantity',1,'expectedPrice',25000)));
 r:=public.app_catalog_submit_order_v2(b,'Mattsystem',req);
 IF r?'error' THEN RAISE EXCEPTION 'Web order: %',r; END IF;
 SELECT id INTO oid FROM public.app_delivery_orders WHERE business_id=b AND idempotency_key='catalog:'||(req->>'requestId');
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 UPDATE public.app_delivery_orders SET status='confirmed' WHERE id=oid AND business_id=b;
 IF jsonb_array_length(public.app_order_income_rows(b))<>2 THEN RAISE EXCEPTION 'Pending web order counted'; END IF;
 UPDATE public.app_cash_sessions SET opened_at=now()-interval '1 day' WHERE id=sess;
 PERFORM pg_temp.qa_dispatch_context(b,cashier);
 r:=public.app_order_payment_action(b,'Mattsystem',br,oid,'order','collect','{"method":"Transferencia","total":25000,"confirmed":true}');
 IF r->>'error' IS DISTINCT FROM 'cash_previous_day' THEN RAISE EXCEPTION 'Stale transfer not blocked: %',r; END IF;
 r:=public.app_order_payment_action(b,'Mattsystem',br,oid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'error' IS DISTINCT FROM 'cash_previous_day' THEN RAISE EXCEPTION 'Stale cash not blocked: %',r; END IF;
 IF jsonb_array_length(public.app_order_income_rows(b))<>2 THEN RAISE EXCEPTION 'Rejected collection counted'; END IF;
 PERFORM pg_temp.qa_dispatch_context(b,ownerid);
 BEGIN
  PERFORM public.app_cash_day_session(b,br,true);
  RAISE EXCEPTION 'Stale session not blocked';
 EXCEPTION WHEN SQLSTATE 'MSD01' THEN NULL; END;
 UPDATE public.app_cash_sessions SET status='closed',closed_by=ownerid,closed_at=now(),closing_amount=55000,expected_amount=55000,difference=0 WHERE id=sess;
 PERFORM pg_temp.qa_dispatch_context(b,cashier);
 r:=public.app_order_payment_action(b,'Mattsystem',br,oid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r?'error' OR r->>'cashAutoOpened' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Web collect without preliminary save: %',r; END IF;
 IF (SELECT count(*) FROM public.app_cash_sessions WHERE business_id=b AND status='open' AND id<>sess)<>1 THEN RAISE EXCEPTION 'New cash day not isolated'; END IF;
 r:=public.app_order_payment_action(b,'Mattsystem',br,oid,'order','collect','{"method":"Efectivo","total":25000,"confirmed":true}');
 IF r->>'duplicate' IS DISTINCT FROM 'true' OR jsonb_array_length(public.app_order_income_rows(b))<>3 THEN RAISE EXCEPTION 'Web retry duplicated or missing income'; END IF;
 PERFORM pg_temp.qa_dispatch_context(c,NULL);
 IF jsonb_array_length(public.app_order_income_rows(b))<>0 THEN RAISE EXCEPTION 'Cross tenant data leak'; END IF;
 RAISE EXCEPTION USING ERRCODE='PQA01',MESSAGE='Rollback synthetic fixtures';
 EXCEPTION WHEN SQLSTATE 'PQA01' THEN RAISE NOTICE 'QA: single confirmation, both payment methods, stale session blocked, closure and new session, duplicate retries and tenant isolation passed; fixtures rolled back';
 END;
END $qa$;
ROLLBACK;
