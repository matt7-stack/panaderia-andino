-- Only isolated QA. Fixtures and all transactions roll back at completion.
DO $qa$
DECLARE
 b uuid:=gen_random_uuid(); br uuid; p uuid:=gen_random_uuid();
 ownerid uuid:=gen_random_uuid(); waiter uuid:=gen_random_uuid(); cashier uuid:=gen_random_uuid();
 a uuid:=gen_random_uuid(); a2 uuid:=gen_random_uuid(); twin uuid:=gen_random_uuid(); twin2 uuid:=gen_random_uuid(); bad uuid:=gen_random_uuid();
 booking uuid:=gen_random_uuid(); x uuid; guest text; table_number int; account uuid; r jsonb; req jsonb; retry jsonb; checks int:=0;
 owner_sig text; waiter_sig text; cashier_sig text; cash_id uuid; before jsonb; backup_id uuid; commission numeric;
 mods jsonb:='["products","delivery","sales","inventory","cash"]';
BEGIN
 BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA named table reversal','qa-table-'||b);
  SELECT id INTO br FROM public.app_branches WHERE business_id=b AND is_main AND active;
  INSERT INTO public.app_licenses(business_id,license_code,plan,status,expires_at,user_limit,modules,is_trial)
  VALUES(b,'qa-table-'||b,'enterprise','active',current_date+15,100,mods,false);
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status) VALUES(b,'delivery',true,true,'active')
    ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active';
  INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode,preparation_area) VALUES(p,b,'QA burger',10000,'limited','kitchen');
  INSERT INTO public.app_branch_inventory(business_id,branch_id,product_id,stock,average_cost,min_stock) VALUES(b,br,p,20,5000,0)
    ON CONFLICT(business_id,branch_id,product_id) DO UPDATE SET stock=20,average_cost=5000;
  INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_slug,catalog_product_ids,catalog_profile,cash_auto_open)
  VALUES(b,'restaurantes',mods,true,'qa-table-'||b,jsonb_build_array(p),'{"salesMode":"orders"}',true)
  ON CONFLICT(business_id) DO UPDATE SET industry_key=excluded.industry_key,modules=excluded.modules,catalog_orders_enabled=true,catalog_slug=excluded.catalog_slug,catalog_product_ids=excluded.catalog_product_ids,catalog_profile=excluded.catalog_profile,cash_auto_open=true;
  INSERT INTO public.app_room_settings(business_id,branch_id,tables_count,seats,duration) VALUES(b,br,4,4,90)
    ON CONFLICT(business_id,branch_id) DO UPDATE SET tables_count=4,seats=4,duration=90;
  INSERT INTO public.app_room_bookings(id,business_id,branch_id,request_id,table_no,starts_at,ends_at,guest,phone,party,status)
    VALUES(booking,b,br,gen_random_uuid(),1,now()-interval '10 minutes',now()+interval '80 minutes','QA booking','00000000',2,'seated');
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,permissions) VALUES
   (ownerid,b,'QA owner','qa-'||ownerid||'@example.invalid','!disabled','admin','{}'),
   (waiter,b,'QA waiter','qa-'||waiter||'@example.invalid','!disabled','employee','{"delivery.view":true,"delivery.waiter":true}'),
   (cashier,b,'QA cashier','qa-'||cashier||'@example.invalid','!disabled','employee','{"delivery.view":true,"delivery.manage":true,"sales.create":true,"sales.cancel":true,"sales.view":true,"cash.view":true,"cash.open":true}');
  INSERT INTO public.app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate) VALUES(b,waiter,br,true,true),(b,cashier,br,true,true) ON CONFLICT(business_id,user_id,branch_id) DO UPDATE SET can_view=true,can_operate=true;
  INSERT INTO public.app_product_commission_rates(business_id,product_id,rate,changed_by,effective_at) VALUES(b,p,10,ownerid,now()-interval '1 minute');
  PERFORM set_config('app.business_id',b::text,true); PERFORM set_config('app.is_platform_admin','false',true);
  PERFORM set_config('app.login_email','',true); PERFORM set_config('app.ip_hash','',true); PERFORM set_config('app.bootstrap_mode','false',true); PERFORM set_config('app.public_catalog_business_id','',true);
  SELECT encode(public.hmac(convert_to(b::text||'|'||ownerid::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex'),
    encode(public.hmac(convert_to(b::text||'|'||waiter::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex'),
    encode(public.hmac(convert_to(b::text||'|'||cashier::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex')
    INTO owner_sig,waiter_sig,cashier_sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.user_id',waiter::text,true);PERFORM set_config('app.context_signature',waiter_sig,true);EXECUTE 'SET LOCAL ROLE mattsystem_app';
  -- Two independent named tabs; the first uses numbered table 1, the second table 2.
  FOREACH x IN ARRAY ARRAY[a,a2,twin,twin2] LOOP
   account:=CASE WHEN x IN(a,a2) THEN a ELSE twin END;
   table_number:=CASE WHEN x IN(a,a2) THEN 1 ELSE 2 END;
   guest:='Juan';
   r:=public.app_room_action(b,br,'Mattsystem',jsonb_build_object('action','room_check','seat',table_number,'accountId',account));
   IF r->>'ok' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'Room precheck rejected: %',r; END IF;checks:=checks+1;
   INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by)
     VALUES(x,b,br,'QA-TABLE-'||x,guest,'Consumo en el local','confirmed','qa-table-'||x,10000,10000,0,0,true,waiter);
   INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) VALUES(b,x,p,'QA burger',1,10000,10000);
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(b,x,waiter,'created',jsonb_build_object('roomTable',table_number));
   r:=public.app_gastro_account_link(b,br,'Mattsystem',x,account,guest,repeat('a',64));
   IF r->>'round' IS DISTINCT FROM (CASE WHEN x IN(a,twin) THEN '1' ELSE '2' END) THEN RAISE EXCEPTION 'Round failed: %',r; END IF;checks:=checks+1;
  END LOOP;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF r->'account'->>'table' IS DISTINCT FROM '1' OR r->'account'->>'name' IS DISTINCT FROM 'Juan' OR (r->'account'->>'total')::numeric<>20000 OR r->>'canReverse'<>'false' THEN RAISE EXCEPTION 'Table account did not retain identity: %',r; END IF;checks:=checks+1;
  IF public.app_room_action(b,br,'Mattsystem','{"action":"room_check","seat":1}')->>'error'<>'occupied'
    OR public.app_room_action(b,br,'Mattsystem',jsonb_build_object('action','room_check','seat',1,'accountId',bad))->>'error'<>'occupied'
    OR public.app_room_action(b,br,'Mattsystem',jsonb_build_object('action','room_check','seat',1,'accountId',a))->>'ok'<>'true'
  THEN RAISE EXCEPTION 'Legacy or another named account mixed into occupied table'; END IF;checks:=checks+1;
  BEGIN
   INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,address,status,idempotency_key,subtotal,total,delivery_fee,discount,cashier_collectable,created_by) VALUES(bad,b,br,'QA-BAD-'||bad,'Juan','Consumo en el local','confirmed','qa-table-'||bad,10000,10000,0,0,true,waiter);
   INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total) VALUES(b,bad,p,'QA burger',1,10000,10000);
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(b,bad,waiter,'created','{"roomTable":4}');
   PERFORM public.app_gastro_account_link(b,br,'Mattsystem',bad,a,'Juan',repeat('b',64));
   RAISE EXCEPTION 'Changing a table in an append was accepted';
  EXCEPTION WHEN SQLSTATE 'MSGA1' THEN checks:=checks+1;END;
  IF EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE id=bad) THEN RAISE EXCEPTION 'Failed append leaked order'; END IF;checks:=checks+1;
  req:=jsonb_build_object('method','Transferencia','confirmed',true,'total',20000,'ids',jsonb_build_array(a,a2),'restock',true,'reason','QA refund');
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',a,req)->>'error'<>'forbidden' THEN RAISE EXCEPTION 'Waiter has reversal rights'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('app.user_id',cashier::text,true);PERFORM set_config('app.context_signature',cashier_sig,true);EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_room_action(b,br,'Mattsystem',req||'{"action":"room_collect","seat":1}'::jsonb);
  IF r->>'error'<>'changed' THEN RAISE EXCEPTION 'Legacy table collect accepted: %',r; END IF;checks:=checks+1;
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"action":"collect"}'::jsonb);
  IF r->>'ok'<>'true' OR jsonb_array_length(r->'receipts')<>2 THEN RAISE EXCEPTION 'Transfer settlement failed: %',r; END IF; checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT status FROM public.app_room_bookings WHERE id=booking)<>'finished' OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>18 OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b) THEN RAISE EXCEPTION 'Table/stock/transfer reconciliation failed'; END IF; checks:=checks+1;
  -- Compare with the actual commission calculation: sale attribution is the
  -- employee registering the sale (cashier), not the waiter creating the order.
  SELECT sum(earned) INTO commission FROM (
    SELECT s.id,round(sum(i.line_total*s.total/s.subtotal*r.rate/100)) earned
    FROM public.app_sales s JOIN public.app_sale_items i ON i.business_id=s.business_id AND i.sale_id=s.id
    JOIN LATERAL(SELECT rate FROM public.app_product_commission_rates r WHERE r.business_id=i.business_id AND r.product_id=i.product_id AND r.effective_at<=s.created_at ORDER BY r.effective_at DESC,r.id DESC LIMIT 1) r ON r.rate>0
    WHERE s.business_id=b AND s.branch_id=br AND s.status='completed' AND s.actor_user_id=cashier GROUP BY s.id) earned;
  IF commission IS DISTINCT FROM 2000::numeric OR EXISTS(SELECT 1 FROM public.app_sales WHERE business_id=b AND actor_user_id<>cashier) THEN RAISE EXCEPTION 'Commission attribution mismatch: %',commission; END IF;checks:=checks+1;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_room_action(b,br,'Mattsystem','{"action":"room_check","seat":1}')->>'ok'<>'true' THEN RAISE EXCEPTION 'Table not released'; END IF;checks:=checks+1;
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',a,req||'{"total":10000}'::jsonb)->>'error'<>'changed' THEN RAISE EXCEPTION 'Stale reversal accepted'; END IF;checks:=checks+1;
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',a,req||'{"method":"Efectivo"}'::jsonb)->>'error'<>'changed' THEN RAISE EXCEPTION 'Wrong method accepted'; END IF;checks:=checks+1;
  r:=public.app_gastro_account_reverse(b,br,'Mattsystem',a,req);
  IF r->>'ok'<>'true' OR r->>'duplicate'<>'false' OR r->>'status'<>'reversed' THEN RAISE EXCEPTION 'Transfer reversal failed: %',r; END IF;checks:=checks+1;
  r:=public.app_gastro_account_reverse(b,br,'Mattsystem',a,req);
  IF r->>'duplicate'<>'true' THEN RAISE EXCEPTION 'Duplicate reversal not idempotent: %',r; END IF;checks:=checks+1;
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',a,req||'{"restock":false}'::jsonb)->>'error'<>'changed' OR public.app_gastro_account_collect(b,br,'Mattsystem',a,req||'{"action":"collect"}'::jsonb)->>'error'<>'changed' THEN RAISE EXCEPTION 'Reversed account mutated or paid again'; END IF;checks:=checks+1;
  r:=public.app_gastro_account_read(b,br,'Mattsystem',a);
  IF r->'account'->>'status'<>'reversed' OR r->'account'->>'table'<>'1' OR (r->'account'->>'total')::numeric<>20000 OR jsonb_array_length(r->'account'->'ids')<>2 OR jsonb_array_length(r->'rounds')<>2 THEN RAISE EXCEPTION 'Reversed receipt lost: %',r;END IF;checks:=checks+1;
  BEGIN
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(b,twin,cashier,'gastro_account_reversed','{}');
   RAISE EXCEPTION 'Forged reversal accepted';
  EXCEPTION WHEN insufficient_privilege THEN checks:=checks+1;END;
  EXECUTE 'RESET ROLE';
  IF (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>20 OR EXISTS(SELECT 1 FROM public.app_sales WHERE business_id=b AND status='completed') OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b) OR (SELECT count(*) FROM public.app_delivery_events WHERE business_id=b AND event_type='catalog_sale_reversed')<>2 THEN RAISE EXCEPTION 'Transfer restock/reversal mismatch'; END IF;checks:=checks+1;
  IF (SELECT count(*) FROM public.app_sales WHERE business_id=b AND status='completed' AND actor_user_id=cashier)<>0 THEN RAISE EXCEPTION 'Reversed commission still eligible'; END IF;checks:=checks+1;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  req:=jsonb_build_object('method','Efectivo','confirmed',true,'total',20000,'ids',jsonb_build_array(twin,twin2),'restock',false,'reason','QA consumed items');
  r:=public.app_gastro_account_collect(b,br,'Mattsystem',twin,req||'{"action":"collect"}'::jsonb);
  IF r->>'ok'<>'true' THEN RAISE EXCEPTION 'Cash collection failed: %',r; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  SELECT id INTO cash_id FROM public.app_cash_sessions WHERE business_id=b AND branch_id=br AND status='open';
  UPDATE public.app_cash_sessions SET status='closed',closed_at=now() WHERE id=cash_id;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',twin,req)->>'error'<>'cash_closed' THEN RAISE EXCEPTION 'Cash reversal while closed accepted'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_sales WHERE business_id=b AND status='completed')<>2 OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>18 OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b AND movement_type='expense') THEN RAISE EXCEPTION 'Failed reversal changed finance or stock'; END IF;checks:=checks+1;
  UPDATE public.app_cash_sessions SET status='open',closed_at=NULL WHERE id=cash_id;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_gastro_account_reverse(b,br,'Mattsystem',twin,req);
  IF r->>'ok'<>'true' OR (r->>'cashRefund')::numeric<>20000 THEN RAISE EXCEPTION 'Cash group reversal failed: %',r; END IF;checks:=checks+1;
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',twin,req)->>'duplicate'<>'true' THEN RAISE EXCEPTION 'Cash reversal duplicate'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT sum(amount) FROM public.app_cash_movements WHERE business_id=b AND movement_type='income')<>20000 OR (SELECT sum(amount) FROM public.app_cash_movements WHERE business_id=b AND movement_type='expense')<>20000 OR (SELECT count(*) FROM public.app_cash_movements WHERE business_id=b AND movement_type='expense')<>2 OR (SELECT stock FROM public.app_branch_inventory WHERE business_id=b AND branch_id=br AND product_id=p)<>18 THEN RAISE EXCEPTION 'Cash reversal/consumed stock mismatch'; END IF;checks:=checks+1;
  PERFORM set_config('app.user_id',ownerid::text,true);PERFORM set_config('app.context_signature',owner_sig,true);EXECUTE 'SET LOCAL ROLE mattsystem_app';
  before:=public.app_gastro_account_read(b,br,'Mattsystem',twin);r:=public.app_create_operational_backup(b,'QA group reversed','manual');backup_id:=(r->>'id')::uuid;
  IF backup_id IS NULL THEN RAISE EXCEPTION 'Reversed backup failed: %',r; END IF;checks:=checks+1;
  r:=public.app_restore_operational_backup(b,backup_id);
  IF r->>'ok'<>'true' OR public.app_gastro_account_read(b,br,'Mattsystem',twin) IS DISTINCT FROM before THEN RAISE EXCEPTION 'Reversed receipt restore mismatch: %',r;END IF;checks:=checks+1;
  IF public.app_gastro_account_reverse(b,br,'Mattsystem',twin,req)->>'duplicate'<>'true' THEN RAISE EXCEPTION 'Restore lost reversal idempotency'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF checks<>36 THEN RAISE EXCEPTION 'Expected 36 checks, executed %',checks;END IF;
  RAISE SQLSTATE 'P0002' USING MESSAGE='QA_GASTRO_TABLES_PASSED_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0002' THEN IF SQLERRM<>'QA_GASTRO_TABLES_PASSED_ROLLBACK' THEN RAISE;END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.businesses WHERE id=b) THEN RAISE EXCEPTION 'QA fixture persisted'; END IF;
 RAISE NOTICE '% table/reversal checks passed; fixture rollback verified',checks;
END $qa$;
