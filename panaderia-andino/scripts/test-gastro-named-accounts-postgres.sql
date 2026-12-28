-- Run only in isolated PostgreSQL QA. All created records are rolled back.
DO $qa$
DECLARE
 b uuid:=gen_random_uuid(); other uuid:=gen_random_uuid(); br uuid; br2 uuid; obr uuid;
 p uuid:=gen_random_uuid(); ownerid uuid:=gen_random_uuid(); waiter uuid:=gen_random_uuid(); cook uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); a2 uuid:=gen_random_uuid(); cancelled uuid:=gen_random_uuid();
 twin uuid:=gen_random_uuid(); insufficient uuid:=gen_random_uuid(); insufficient2 uuid:=gen_random_uuid(); late uuid:=gen_random_uuid();
 standalone uuid:=gen_random_uuid(); x uuid; r jsonb; req jsonb; sig text; owner_sig text; waiter_sig text; cook_sig text;
 backupid uuid; before_open jsonb; before_paid jsonb; checks int:=0; mods jsonb:='["products","delivery","sales","inventory","cash"]';
BEGIN
 BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA named account','qa-tab-'||b),(other,'QA foreign account','qa-tab-'||other);
  SELECT id INTO br FROM public.app_branches WHERE business_id=b AND is_main AND active;
  SELECT id INTO obr FROM public.app_branches WHERE business_id=other AND is_main AND active;
  br2:=gen_random_uuid(); INSERT INTO public.app_branches(id,business_id,code,name) VALUES(br2,b,'QA-TAB-2','Other QA branch');
  INSERT INTO public.app_licenses(business_id,license_code,plan,status,expires_at,user_limit,modules,is_trial)
  SELECT t.id,'qa-tab-'||t.id,'enterprise','active',current_date+15,100,mods,false FROM unnest(ARRAY[b,other]) AS t(id);
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status) SELECT t.id,'delivery',true,true,'active' FROM unnest(ARRAY[b,other]) AS t(id)
  ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active';
  INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode,preparation_area) VALUES(p,b,'QA burger',10000,'limited','kitchen');
  INSERT INTO public.app_branch_inventory(business_id,branch_id,product_id,stock,average_cost,min_stock) VALUES(b,br,p,9,5000,0)
   ON CONFLICT(business_id,branch_id,product_id) DO UPDATE SET stock=9,average_cost=5000;
  INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_slug,catalog_product_ids,catalog_profile,cash_auto_open)
   VALUES(b,'restaurantes',mods,true,'qa-tab-'||b,jsonb_build_array(p),'{"salesMode":"orders"}',false),(other,'restaurantes',mods,true,'qa-tab-'||other,'[]','{"salesMode":"orders"}',false)
   ON CONFLICT(business_id) DO UPDATE SET industry_key=excluded.industry_key,modules=excluded.modules,catalog_orders_enabled=true,catalog_slug=excluded.catalog_slug,catalog_product_ids=excluded.catalog_product_ids,catalog_profile=excluded.catalog_profile,cash_auto_open=false;
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,permissions) VALUES
  (ownerid,b,'QA owner','qa-'||ownerid||'@example.invalid','!disabled','admin','{}'),
  (waiter,b,'QA waiter','qa-'||waiter||'@example.invalid','!disabled','employee','{"delivery.view":true,"delivery.waiter":true}'),
  (cook,b,'QA cook','qa-'||cook||'@example.invalid','!disabled','employee','{"delivery.kitchen":true}');
  INSERT INTO public.app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate) VALUES(b,waiter,br,true,true),(b,cook,br,true,true) ON CONFLICT(business_id,user_id,branch_id) DO UPDATE SET can_view=true,can_operate=true;
  PERFORM set_config('app.business_id',b::text,true); PERFORM set_config('app.is_platform_admin','false',true);
  PERFORM set_config('app.login_email','',true); PERFORM set_config('app.ip_hash','',true); PERFORM set_config('app.bootstrap_mode','false',true); PERFORM set_config('app.public_catalog_business_id','',true);
  SELECT encode(public.hmac(convert_to(b::text||'|'||ownerid::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex'),
    encode(public.hmac(convert_to(b::text||'|'||waiter::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex'),
    encode(public.hmac(convert_to(b::text||'|'||cook::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex')
    INTO owner_sig,waiter_sig,cook_sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.user_id',waiter::text,true); PERFORM set_config('app.context_signature',waiter_sig,true); EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_context_is_valid() IS NOT TRUE THEN RAISE EXCEPTION 'Invalid signed waiter context'; END IF;checks:=checks+1;
  -- Insert separate local orders exactly as the API transaction does.
  FOREACH x IN ARRAY ARRAY[a,a2,cancelled,twin,insufficient,insufficient2] LOOP
   INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by)
    VALUES(x,b,br,'QA-'||x,'Juan','Consumo en el local','confirmed','qa-tab-'||x,CASE WHEN x IN (insufficient,insufficient2) THEN 40000 ELSE 10000 END,CASE WHEN x IN (insufficient,insufficient2) THEN 40000 ELSE 10000 END,0,0,true,waiter);
   INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
    VALUES(b,x,p,'QA burger',CASE WHEN x IN (insufficient,insufficient2) THEN 4 ELSE 1 END,10000,CASE WHEN x IN (insufficient,insufficient2) THEN 40000 ELSE 10000 END);
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(b,x,waiter,'created','{}');
   r:=public.app_gastro_account_link(b,br,'Mattsystem',x,CASE WHEN x IN(a2,cancelled) THEN a WHEN x=insufficient2 THEN insufficient ELSE x END,'Juan',repeat('a',64));
   IF r->>'round' IS DISTINCT FROM (CASE WHEN x=a2 OR x=insufficient2 THEN '2' WHEN x=cancelled THEN '3' ELSE '1' END) THEN RAISE EXCEPTION 'Round mismatch: %',r;END IF;checks:=checks+1;
  END LOOP;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF (r->'account'->>'total')::numeric<>30000 OR jsonb_array_length(r->'rounds')<>3 OR r->>'canCollect'<>'false' THEN RAISE EXCEPTION 'Waiter account mismatch: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',NULL);
  IF jsonb_array_length(r->'accounts')<>3 THEN RAISE EXCEPTION 'Same-name accounts merged or missing: %',r;END IF;checks:=checks+1;
  IF public.app_gastro_account_read(b,br2,'Mattsystem',a)->>'error'<>'forbidden' OR public.app_gastro_account_read(other,obr,'Mattsystem',a)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'Branch or tenant scope leaked';END IF;checks:=checks+1;
  req:=jsonb_build_object('action','collect','confirmed',true,'method','Efectivo','total',20000,'ids',jsonb_build_array(a,a2));
  IF public.app_gastro_account_collect(b,br,'Mattsystem',a,req)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'Waiter allowed to collect';END IF;checks:=checks+1;
  IF has_function_privilege(current_user,'public.app_gastro_order_payment_core(uuid,text,uuid,uuid,text,text,jsonb)','EXECUTE') OR has_function_privilege(current_user,'public.app_gastro_complete_sale_core(uuid,text,uuid,text)','EXECUTE') THEN RAISE EXCEPTION 'Private core exposed';END IF;checks:=checks+1;
  BEGIN
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(b,a,waiter,'gastro_account_closed','{}');
   RAISE EXCEPTION 'Forged closure accepted';
  EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1;END;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT 1 FROM public.app_sales WHERE business_id=b) OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b) OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>9 THEN RAISE EXCEPTION 'Unpaid rounds affected finance/inventory';END IF;checks:=checks+1;
  UPDATE public.app_delivery_orders SET status='cancelled' WHERE business_id=b AND id=cancelled;
  PERFORM set_config('app.user_id',cook::text,true); PERFORM set_config('app.context_signature',cook_sig,true); EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_gastro_account_read(b,br,'Mattsystem',a)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'Kitchen sees account charges'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('app.user_id',ownerid::text,true); PERFORM set_config('app.context_signature',owner_sig,true); EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF (r->'account'->>'total')::numeric<>20000 OR jsonb_array_length(r->'account'->'ids')<>2 OR r->>'canCollect'<>'true' THEN RAISE EXCEPTION 'Cancelled round not excluded: %',r;END IF;checks:=checks+1;
  IF public.app_order_payment_action(b,'Mattsystem',br,a,'order','collect','{"method":"Efectivo","confirmed":true,"total":10000}')->>'error'<>'account_collect' THEN RAISE EXCEPTION 'Individual collection allowed';END IF;checks:=checks+1;
  IF public.app_catalog_complete_sale(b,'Mattsystem',a,'Efectivo')->>'error'<>'account_collect' THEN RAISE EXCEPTION 'Legacy sale RPC bypass';END IF;checks:=checks+1;
  IF public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"total":10000}'::jsonb)->>'error'<>'changed' THEN RAISE EXCEPTION 'Outdated total accepted';END IF;checks:=checks+1;
  IF public.app_gastro_account_collect(b,br,'Mattsystem',a,req||jsonb_build_object('ids',jsonb_build_array(a,a)))->>'error'<>'changed' THEN RAISE EXCEPTION 'Duplicate round IDs accepted';END IF;checks:=checks+1;
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',a,req);
  IF r->>'error'<>'cash_closed' THEN RAISE EXCEPTION 'Manual cash policy failed: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"method":"Transferencia"}'::jsonb);
  IF r->>'ok'<>'true' OR r->>'duplicate'<>'false' OR jsonb_array_length(r->'receipts')<>2 THEN RAISE EXCEPTION 'Group transfer failed: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"method":"Transferencia"}'::jsonb);
  IF r->>'duplicate'<>'true' OR jsonb_array_length(r->'receipts')<>2 THEN RAISE EXCEPTION 'Retry not idempotent: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF r->'account'->>'status'<>'paid' OR (r->'account'->>'total')::numeric<>20000 THEN RAISE EXCEPTION 'History receipt not retained: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_sales WHERE business_id=b)<>2 OR (SELECT sum(total) FROM public.app_sales WHERE business_id=b)<>20000 OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b) OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>7 THEN RAISE EXCEPTION 'Transfer/inventory mismatch';END IF;checks:=checks+1;
  -- Rollback the whole group if the second round has insufficient stock.
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',insufficient,jsonb_build_object('action','collect','confirmed',true,'method','Transferencia','total',80000,'ids',jsonb_build_array(insufficient,insufficient2)));
  IF r->>'error'<>'stock' THEN RAISE EXCEPTION 'Insufficient aggregate stock: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_sales WHERE business_id=b)<>2 OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>7 THEN RAISE EXCEPTION 'Partial settlement persisted';END IF;checks:=checks+1;
  UPDATE public.app_business_config SET cash_auto_open=true WHERE business_id=b;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',twin,jsonb_build_object('action','collect','confirmed',true,'method','Efectivo','total',10000,'ids',jsonb_build_array(twin)));
  IF r->>'ok'<>'true' THEN RAISE EXCEPTION 'Cash group failed: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_sales WHERE business_id=b)<>3 OR (SELECT sum(amount) FROM public.app_cash_movements WHERE business_id=b)<>10000 OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>6 THEN RAISE EXCEPTION 'Cash group finance mismatch';END IF;checks:=checks+1;
  -- Attempt to append after close; entire attempted order transaction must fail.
  PERFORM set_config('app.user_id',waiter::text,true); PERFORM set_config('app.context_signature',waiter_sig,true); EXECUTE 'SET LOCAL ROLE mattsystem_app';
  BEGIN
   INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by)
    VALUES(late,b,br,'QA-'||late,'Juan','Consumo en el local','confirmed','qa-tab-'||late,10000,10000,0,0,true,waiter);
   INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) VALUES(b,late,p,'QA burger',1,10000,10000);
   PERFORM public.app_gastro_account_link(b,br,'Mattsystem',late,a,'Juan',repeat('b',64)); RAISE EXCEPTION 'Closed account accepted append';
  EXCEPTION WHEN SQLSTATE 'MSGA1' THEN checks:=checks+1;END;
  IF EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE business_id=b AND id=late) THEN RAISE EXCEPTION 'Rejected append leaked order';END IF;checks:=checks+1;
  IF public.app_gastro_account_read(b,br,'Mattsystem',a)->>'error'<>'not_found' THEN RAISE EXCEPTION 'Waiter reads closed account';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  -- Unlinked order still uses the existing, unchanged payment workflow.
  INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by)
   VALUES(standalone,b,br,'QA-'||standalone,'Other','Consumo en el local','confirmed','qa-tab-'||standalone,10000,10000,0,0,true,ownerid);
  INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) VALUES(b,standalone,p,'QA burger',1,10000,10000);
  PERFORM set_config('app.user_id',ownerid::text,true); PERFORM set_config('app.context_signature',owner_sig,true); EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_order_payment_action(b,'Mattsystem',br,standalone,'order','collect','{"method":"Transferencia","confirmed":true,"total":10000}');
  IF r?'error' OR r->>'duplicate'<>'false' THEN RAISE EXCEPTION 'Standalone regression: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';

  -- Capture both open and paid named accounts through the real backup RPC.
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  before_open:=public.app_gastro_account_read(b,br,'Mattsystem',insufficient);
  before_paid:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  r:=public.app_create_operational_backup(b,'QA named accounts','manual');
  backupid:=(r->>'id')::uuid;
  IF backupid IS NULL THEN RAISE EXCEPTION 'Backup creation failed: %',r; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_business_backups WHERE business_id=b AND id=backupid
    AND jsonb_array_length(payload->'tables'->'app_delivery_events')>0)<>1 THEN RAISE EXCEPTION 'Account events missing from backup';END IF;checks:=checks+1;
  -- Change an open account after capture. This later consumption must disappear
  -- from the restored synthetic snapshot, not from another tenant.
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by)
    VALUES(late,b,br,'QA-RESTORE-'||late,'Juan','Consumo en el local','confirmed','qa-tab-restore-'||late,10000,10000,0,0,true,ownerid);
  INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) VALUES(b,late,p,'QA burger',1,10000,10000);
  PERFORM public.app_gastro_account_link(b,br,'Mattsystem',late,insufficient,'Juan',repeat('c',64));
  r:=public.app_gastro_account_read(b,br,'Mattsystem',insufficient);
  IF (r->'account'->>'total')::numeric<>90000 OR jsonb_array_length(r->'rounds')<>3 THEN RAISE EXCEPTION 'Post-backup test change missing: %',r;END IF;checks:=checks+1;
  r:=public.app_restore_operational_backup(b,backupid);
  IF r->>'restored'<>'true' OR r->>'ok'<>'true' THEN RAISE EXCEPTION 'Restore failed: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',insufficient);
  IF r IS DISTINCT FROM before_open THEN RAISE EXCEPTION 'Restored open account differs: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF r IS DISTINCT FROM before_paid THEN RAISE EXCEPTION 'Restored paid account differs: %',r;END IF;checks:=checks+1;
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"method":"Transferencia"}'::jsonb);
  IF r->>'duplicate'<>'true' OR jsonb_array_length(r->'receipts')<>2 THEN RAISE EXCEPTION 'Restored payment lost idempotency: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE id=late) OR (SELECT count(*) FROM public.app_sales WHERE business_id=b)<>4 OR (SELECT sum(total) FROM public.app_sales WHERE business_id=b)<>40000 OR (SELECT sum(amount) FROM public.app_cash_movements WHERE business_id=b)<>10000 OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>5 OR NOT EXISTS(SELECT 1 FROM public.businesses WHERE id=other) THEN RAISE EXCEPTION 'Restored finance/stock/tenant mismatch';END IF;checks:=checks+1;
  IF checks<>41 THEN RAISE EXCEPTION 'Expected 41 checks, got %',checks;END IF;
  RAISE SQLSTATE 'P0002' USING MESSAGE='QA_NAMED_ACCOUNTS_PASSED_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0002' THEN IF SQLERRM<>'QA_NAMED_ACCOUNTS_PASSED_ROLLBACK' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.businesses WHERE id IN(b,other)) THEN RAISE EXCEPTION 'QA fixtures persisted'; END IF;
 RAISE NOTICE '% named-account checks passed; fixture rollback verified',checks;
END $qa$;
