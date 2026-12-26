-- Isolated integration drill for migration 063 (and the branch bridge + 064).
-- Creates only fresh synthetic businesses/users inside one transaction.
-- Do not run on production. No rows are committed; sequence gaps are normal.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='90s';
CREATE TEMP TABLE qa_backup_checks(label text NOT NULL) ON COMMIT DROP;
CREATE FUNCTION pg_temp.backup_assert(ok boolean,label text) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF ok IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Backup QA failed: %',label; END IF;
  INSERT INTO qa_backup_checks VALUES(label);
END $f$;
CREATE FUNCTION pg_temp.backup_context(bid uuid,uid uuid,platform boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $f$
DECLARE context_text text; secret_hex text;
BEGIN
  SELECT s.secret_hex INTO secret_hex FROM app_private.tenant_context_secret s WHERE singleton=TRUE;
  IF secret_hex IS NULL THEN RAISE EXCEPTION 'QA needs the installed signed context secret'; END IF;
  PERFORM set_config('app.business_id',COALESCE(bid::text,''),TRUE);
  PERFORM set_config('app.user_id',COALESCE(uid::text,''),TRUE);
  PERFORM set_config('app.is_platform_admin',platform::text,TRUE);
  PERFORM set_config('app.login_email','',TRUE);
  PERFORM set_config('app.ip_hash','',TRUE);
  PERFORM set_config('app.bootstrap_mode','false',TRUE);
  PERFORM set_config('app.public_catalog_business_id','',TRUE);
  context_text:=COALESCE(bid::text,'')||'|'||COALESCE(uid::text,'')||'|'||platform::text||'|||false|';
  PERFORM set_config('app.context_signature',encode(public.hmac(convert_to(context_text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex'),TRUE);
  IF NOT public.app_context_is_valid() THEN RAISE EXCEPTION 'QA context signature is invalid'; END IF;
END $f$;

DO $test$
DECLARE
  bid uuid:=gen_random_uuid(); foreign_bid uuid:=gen_random_uuid();
  owner_id uuid:=gen_random_uuid(); employee_id uuid:=gen_random_uuid(); historical_user uuid:=gen_random_uuid();
  foreign_owner uuid:=gen_random_uuid(); main_branch uuid; branch_b uuid:=gen_random_uuid();
  customer_id uuid:=gen_random_uuid(); supplier_id uuid:=gen_random_uuid(); product_id uuid:=gen_random_uuid();
  recipe_id uuid:=gen_random_uuid(); sale_id uuid:=gen_random_uuid(); purchase_id uuid:=gen_random_uuid();
  cash_id uuid:=gen_random_uuid(); order_id uuid:=gen_random_uuid(); debt_id uuid:=gen_random_uuid();
  debt_reversed uuid:=gen_random_uuid(); payment_id uuid:=gen_random_uuid(); payment_reversed uuid:=gen_random_uuid();
  license_id uuid; backup_id uuid; foreign_backup uuid; bad_backup uuid; legacy_backup uuid;
  snapshot jsonb; before_tables jsonb; after_tables jsonb; expected jsonb; result jsonb; altered jsonb;
  accounts jsonb; memberships jsonb; license_data jsonb; foreign_data jsonb; config_data jsonb;
  table_name text; backup_count integer; check_count integer; guard_value boolean;
  next_order_id uuid:=gen_random_uuid(); original_sequence bigint; counter_before_restore bigint; new_sequence bigint;
  precise timestamptz:='2026-12-03 18:01:02.123456+00'::timestamptz;
BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES
    (bid,'QA backup isolated','qa-backup-'||bid::text),
    (foreign_bid,'QA backup foreign sentinel','qa-backup-'||foreign_bid::text);
  SELECT id INTO main_branch FROM public.app_branches WHERE business_id=bid AND is_main=TRUE;
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,is_platform_admin,permissions) VALUES
    (owner_id,bid,'QA backup owner','qa-'||owner_id::text||'@example.invalid','!qa-original','admin',FALSE,'[]'),
    (foreign_owner,foreign_bid,'QA foreign owner','qa-'||foreign_owner::text||'@example.invalid','!qa-foreign','admin',FALSE,'[]');
  INSERT INTO public.app_licenses(business_id,license_code,system_name,plan,status,created_by,modules,user_limit)
    VALUES(bid,'QA-'||bid::text,'Mattsystem','basic','active',owner_id,'["products","sales","employees"]',10) RETURNING id INTO license_id;
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,is_platform_admin,permissions) VALUES
    (employee_id,bid,'QA backup employee','qa-'||employee_id::text||'@example.invalid','!qa-employee','employee',FALSE,'["sales.view"]'),
    (historical_user,bid,'QA historical author','qa-'||historical_user::text||'@example.invalid','!qa-historical','employee',FALSE,'[]');
  INSERT INTO public.app_branches(id,business_id,code,name,created_by)
    VALUES(branch_b,bid,'QA-B','QA backup secondary',historical_user);
  INSERT INTO public.app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate)
    VALUES(bid,employee_id,branch_b,TRUE,TRUE);
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status)
    VALUES(bid,'receivables',TRUE,TRUE,'active');
  INSERT INTO public.app_business_automation_settings(business_id,rules,days_before,appointment_days,expense_limit,updated_by)
    VALUES(bid,'{"stock":true,"appointments":true}',5,2,0,owner_id);
  INSERT INTO public.app_thermal_print_settings(business_id,document_kind,width_mm,margin_mm,template,destination,updated_by)
    VALUES(bid,'sale',58,2,'compact','QA Caja',owner_id),(bid,'order',80,3,'kitchen','QA Cocina',owner_id);
  INSERT INTO public.app_state(business_id,data,updated_by,updated_at) VALUES
    (bid,'{"paymentMethods":["Efectivo"],"note":"snapshot","users":[{"password":"never-export"}]}'::jsonb,owner_id,precise),
    (foreign_bid,'{"note":"foreign sentinel"}'::jsonb,foreign_owner,precise);
  INSERT INTO public.app_customers(id,business_id,name,last_name) VALUES(customer_id,bid,'QA','Cliente');
  INSERT INTO public.app_suppliers(id,business_id,name) VALUES(supplier_id,bid,'QA proveedor');
  INSERT INTO public.app_products(id,business_id,name,stock,sale_price,cost_price) VALUES(product_id,bid,'QA producto',12,10,4);
  INSERT INTO public.app_branch_inventory(business_id,branch_id,product_id,stock,average_cost)
    VALUES(bid,main_branch,product_id,12,4);
  INSERT INTO public.app_recipes(id,business_id,product_id,name,yield_quantity) VALUES(recipe_id,bid,product_id,'QA receta',1);
  INSERT INTO public.app_recipe_ingredients(business_id,recipe_id,product_id,quantity,unit) VALUES(bid,recipe_id,product_id,1,'unidad');
  INSERT INTO public.app_sales(id,business_id,branch_id,customer_id,sale_number,subtotal,total,payment_method,actor_user_id,created_at)
    VALUES(sale_id,bid,main_branch,customer_id,'QA-VENTA',10,10,'Efectivo',owner_id,precise);
  INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total)
    VALUES(bid,sale_id,product_id,'QA detalle venta',1,10,4,10);
  INSERT INTO public.app_purchases(id,business_id,branch_id,supplier_id,subtotal,total,actor_user_id)
    VALUES(purchase_id,bid,main_branch,supplier_id,4,4,owner_id);
  INSERT INTO public.app_purchase_items(business_id,purchase_id,product_id,description,quantity,unit_cost,line_total)
    VALUES(bid,purchase_id,product_id,'QA detalle compra',1,4,4);
  INSERT INTO public.app_cash_sessions(id,business_id,branch_id,opened_by,opening_amount)
    VALUES(cash_id,bid,main_branch,owner_id,0);
  INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,actor_user_id)
    VALUES(bid,main_branch,cash_id,'income','QA','QA caja',10,owner_id);
  INSERT INTO public.app_production_batches(business_id,branch_id,recipe_id,product_id,planned_quantity,actor_user_id)
    VALUES(bid,main_branch,recipe_id,product_id,1,owner_id);
  INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,actor_user_id)
    VALUES(bid,main_branch,product_id,'entry',12,4,owner_id);
  INSERT INTO public.app_delivery_orders(id,business_id,branch_id,customer_id,order_number,recipient_name,address,idempotency_key,total)
    VALUES(order_id,bid,branch_b,customer_id,'QA-ENTREGA','QA destinatario','QA dirección','qa-'||bid::text,10);
  INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
    VALUES(bid,order_id,product_id,'QA item entrega',1,10,10);
  INSERT INTO public.app_delivery_events(id,business_id,order_id,actor_user_id,event_type,details,created_at)
    VALUES(9007199254740993,bid,order_id,owner_id,'created','{"qa":true}',precise);
  INSERT INTO public.app_receivable_debts(id,business_id,branch_id,customer_id,description,amount,actor_user_id) VALUES
    (debt_id,bid,main_branch,customer_id,'QA pagada',100,owner_id),
    (debt_reversed,bid,main_branch,customer_id,'QA pago anulado',30,owner_id);
  INSERT INTO public.app_receivable_payments(id,business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id) VALUES
    (payment_id,bid,main_branch,debt_id,100,'Efectivo','qa-paid-'||bid::text,owner_id),
    (payment_reversed,bid,main_branch,debt_reversed,30,'Efectivo','qa-reversed-'||bid::text,owner_id);
  UPDATE public.app_receivable_payments SET status='reversed',reversed_by=owner_id,reversed_at=now(),reversal_reason='QA'
    WHERE id=payment_reversed;

  PERFORM pg_temp.backup_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  result:=public.app_create_operational_backup(bid,'QA operativo','manual');
  EXECUTE 'RESET ROLE';
  backup_id:=(result->>'id')::uuid;
  SELECT payload INTO snapshot FROM public.app_business_backups WHERE id=backup_id;
  PERFORM pg_temp.backup_assert(snapshot->>'businessId'=bid::text AND snapshot->'version'='2'::jsonb,'Capture has a versioned tenant envelope');
  FOREACH table_name IN ARRAY app_private.operational_backup_tables() LOOP
    PERFORM pg_temp.backup_assert(jsonb_array_length(snapshot->'tables'->table_name)>0,'Capture includes rows in '||table_name);
  END LOOP;
  PERFORM pg_temp.backup_assert(NOT (snapshot->'tables'->'app_state'->0->'data' ? 'users'),'Account data is stripped from synchronized state');
  PERFORM pg_temp.backup_assert((snapshot->'tables'->'app_delivery_events'->0->>'id')::bigint=9007199254740993,'Bigint above JavaScript safe integer survives capture');
  PERFORM pg_temp.backup_assert((snapshot->'tables'->'app_sales'->0->>'created_at')::timestamptz=precise,'Timestamp microseconds survive capture');

  PERFORM pg_temp.backup_context(foreign_bid,foreign_owner);
  result:=public.app_create_operational_backup(foreign_bid,'QA foreign','manual');
  foreign_backup:=(result->>'id')::uuid;
  foreign_data:=app_private.operational_backup_payload(foreign_bid)->'tables';
  PERFORM pg_temp.backup_context(bid,owner_id);
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    PERFORM public.app_restore_operational_backup(bid,foreign_backup);
    RAISE EXCEPTION 'Foreign backup unexpectedly restored';
  EXCEPTION WHEN raise_exception THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_NOT_FOUND','A backup from another business cannot be selected');
  END;
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    PERFORM public.app_restore_operational_backup(foreign_bid,foreign_backup);
    RAISE EXCEPTION 'Foreign tenant unexpectedly authorized';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.backup_assert(TRUE,'Owner cannot restore another business');
  END;
  PERFORM pg_temp.backup_context(bid,employee_id);
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    PERFORM public.app_create_operational_backup(bid,'QA denied','manual');
    RAISE EXCEPTION 'Employee unexpectedly created a backup';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.backup_assert(TRUE,'Employee cannot create an owner backup');
  END;
  PERFORM pg_temp.backup_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  PERFORM set_config('app.operational_restore_business',bid::text,TRUE);
  guard_value:=public.app_is_operational_restore(bid);
  PERFORM set_config('app.operational_restore_business','',TRUE);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.backup_assert(guard_value=FALSE,'Runtime role cannot spoof the accounting-trigger restore guard');

  -- Live credentials, permissions, memberships, licensing and business profile
  -- intentionally change AFTER capture and must survive the rollback in time.
  UPDATE public.app_users SET password_hash='!qa-rotated',permissions='["sales.view","cash.view"]'::jsonb WHERE id=owner_id;
  UPDATE public.app_licenses SET plan='professional',monthly_amount=12345 WHERE id=license_id;
  UPDATE public.app_business_addons SET enabled=FALSE,status='suspended' WHERE business_id=bid AND module_key='receivables';
  UPDATE public.businesses SET name='QA profile stays current' WHERE id=bid;
  SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id) INTO accounts FROM public.app_users u WHERE business_id=bid;
  SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) INTO memberships FROM public.app_user_branch_access a WHERE business_id=bid;
  SELECT to_jsonb(l) INTO license_data FROM public.app_licenses l WHERE id=license_id;
  SELECT to_jsonb(a) INTO config_data FROM public.app_business_addons a WHERE business_id=bid AND module_key='receivables';
  UPDATE public.app_business_automation_settings SET days_before=1,rules='{}' WHERE business_id=bid;
  UPDATE public.app_thermal_print_settings SET destination='QA cambiado',width_mm=80 WHERE business_id=bid;
  UPDATE public.app_products SET name='QA edited after backup',sale_price=99 WHERE id=product_id;
  UPDATE public.app_branch_inventory SET stock=2 WHERE business_id=bid;
  UPDATE public.app_state SET data='{"note":"after snapshot"}',updated_at=clock_timestamp() WHERE business_id=bid;
  UPDATE public.app_branches SET is_main=FALSE,code=CASE WHEN id=main_branch THEN 'SWAP-A' ELSE 'SWAP-B' END WHERE business_id=bid;
  UPDATE public.app_branches SET code='QA-B' WHERE id=main_branch;
  UPDATE public.app_branches SET code='CENTRAL',is_main=TRUE WHERE id=branch_b;

  SELECT d.daily_order_seq INTO original_sequence FROM public.app_delivery_orders d WHERE d.id=order_id;
  SELECT c.last_number INTO counter_before_restore FROM public.app_daily_order_counters c
    JOIN public.app_delivery_orders d ON d.business_id=c.business_id AND d.order_day=c.order_day WHERE d.id=order_id;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  result:=public.app_restore_operational_backup(bid,backup_id);
  EXECUTE 'RESET ROLE';
  after_tables:=app_private.operational_backup_payload(bid)->'tables';
  FOREACH table_name IN ARRAY app_private.operational_backup_tables() LOOP
    IF table_name='app_state' THEN
      PERFORM pg_temp.backup_assert(after_tables->table_name->0->'data'=snapshot->'tables'->table_name->0->'data','Restore recovers synchronized data without restoring credentials');
    ELSE
      PERFORM pg_temp.backup_assert(after_tables->table_name=snapshot->'tables'->table_name,'Exact operational round trip: '||table_name);
    END IF;
  END LOOP;
  PERFORM pg_temp.backup_assert(app_private.business_preferences_backup_extension(bid)=snapshot->'businessPreferences','Thermal templates and automation settings are restored exactly');
  PERFORM pg_temp.backup_assert((result->'rowsRestored'->>'businessPreferences')::int=1,'Restore reports restored business preferences');
  PERFORM pg_temp.backup_assert((SELECT d.daily_order_seq=original_sequence FROM public.app_delivery_orders d WHERE d.id=order_id),'Restored order retains its original daily number');
  PERFORM pg_temp.backup_assert((SELECT c.last_number=counter_before_restore FROM public.app_daily_order_counters c JOIN public.app_delivery_orders d ON d.business_id=c.business_id AND d.order_day=c.order_day WHERE d.id=order_id),'Restore does not advance or rewind the daily counter');
  PERFORM pg_temp.backup_assert((SELECT jsonb_agg(to_jsonb(u) ORDER BY u.id)=accounts FROM public.app_users u WHERE business_id=bid),'Current users, credential hashes and permissions are preserved');
  PERFORM pg_temp.backup_assert((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id)=memberships FROM public.app_user_branch_access a WHERE business_id=bid),'Live branch memberships are preserved');
  PERFORM pg_temp.backup_assert((SELECT to_jsonb(l)=license_data FROM public.app_licenses l WHERE id=license_id),'Current license and plan are preserved');
  PERFORM pg_temp.backup_assert((SELECT to_jsonb(a)=config_data FROM public.app_business_addons a WHERE business_id=bid AND module_key='receivables'),'Current addon availability is preserved');
  PERFORM pg_temp.backup_assert((SELECT name='QA profile stays current' FROM public.businesses WHERE id=bid),'Business profile is preserved');
  PERFORM pg_temp.backup_assert(app_private.operational_backup_payload(foreign_bid)->'tables'=foreign_data,'Foreign business remains unchanged');
  PERFORM pg_temp.backup_assert((SELECT (result->>'updatedAt')::timestamptz=updated_at AND updated_at<>precise FROM public.app_state WHERE business_id=bid),'Restore returns the exact fresh optimistic-lock token');
  PERFORM pg_temp.backup_assert((SELECT payload->'tables'->'app_products'->0->>'name'='QA edited after backup' FROM public.app_business_backups WHERE id=(result->>'safetyBackupId')::uuid),'Safety backup captures the state immediately before restoration');
  PERFORM pg_temp.backup_assert((SELECT count(*)=3 FROM public.app_financial_entries WHERE business_id=bid),'Accounting triggers do not duplicate payment/reversal entries');
  PERFORM pg_temp.backup_assert((SELECT count(*)=3 FROM public.app_receivable_audit WHERE business_id=bid),'Receivable audit events are restored exactly once');

  INSERT INTO public.app_business_backups(business_id,created_by,payload,checksum,payload_bytes,label)
    SELECT bid,owner_id,payload,'bad-checksum',payload_bytes,'QA invalid' FROM public.app_business_backups WHERE id=backup_id
    RETURNING id INTO bad_backup;
  before_tables:=app_private.operational_backup_payload(bid)->'tables';
  SELECT count(*) INTO backup_count FROM public.app_business_backups WHERE business_id=bid;
  BEGIN
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Bad checksum unexpectedly restored';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_CHECKSUM_MISMATCH','Checksum mismatch is rejected');
  END;
  altered:=jsonb_set(snapshot,ARRAY['tables','app_customers','0','business_id'],to_jsonb(foreign_bid::text));
  UPDATE public.app_business_backups SET payload=altered,checksum=encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),payload_bytes=octet_length(altered::text) WHERE id=bad_backup;
  BEGIN
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Cross-tenant row unexpectedly restored';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_TENANT_MISMATCH','Cross-tenant payload row is rejected before replacement');
  END;
  altered:=jsonb_set(snapshot,ARRAY['schemaFingerprint'],'"incompatible"'::jsonb);
  UPDATE public.app_business_backups SET payload=altered,checksum=encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),payload_bytes=octet_length(altered::text) WHERE id=bad_backup;
  BEGIN
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Bad schema unexpectedly restored';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_SCHEMA_MISMATCH','Incompatible schema is rejected');
  END;
  altered:=jsonb_set(snapshot,ARRAY['tables','app_users'],'[]'::jsonb);
  UPDATE public.app_business_backups SET payload=altered,checksum=encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),payload_bytes=octet_length(altered::text) WHERE id=bad_backup;
  BEGIN
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Auth-table injection unexpectedly restored';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_INVALID_TABLES','Authorization tables cannot be injected into a snapshot');
  END;
  altered:=jsonb_set(snapshot,ARRAY['tables','app_branches'],(SELECT jsonb_agg(b) FROM jsonb_array_elements(snapshot->'tables'->'app_branches') b WHERE b->>'id'=main_branch::text));
  UPDATE public.app_business_backups SET payload=altered,checksum=encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),payload_bytes=octet_length(altered::text) WHERE id=bad_backup;
  BEGIN
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Live membership was unexpectedly deleted';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_BRANCH_ACCESS_CONFLICT','A branch missing from the backup cannot delete live permissions');
  END;
  altered:=jsonb_set(snapshot,ARRAY['tables','app_sale_items','0','product_id'],to_jsonb(gen_random_uuid()::text));
  UPDATE public.app_business_backups SET payload=altered,checksum=encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),payload_bytes=octet_length(altered::text) WHERE id=bad_backup;
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    PERFORM public.app_restore_operational_backup(bid,bad_backup);
    RAISE EXCEPTION 'Missing product unexpectedly satisfied foreign key';
  EXCEPTION WHEN foreign_key_violation THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.backup_assert(TRUE,'FK enforcement aborts a restore after replacement has begun');
  END;
  PERFORM pg_temp.backup_assert(app_private.operational_backup_payload(bid)->'tables'=before_tables,'Every operational deletion/insert rolls back after a late FK error');
  PERFORM pg_temp.backup_assert((SELECT count(*)=backup_count FROM public.app_business_backups WHERE business_id=bid),'Failed restore rolls back its safety backup');
  PERFORM pg_temp.backup_assert(COALESCE(current_setting('app.operational_restore_business',TRUE),'')='','Failed restore does not leave trigger bypass enabled');

  -- Legacy restores only app_state, leaving the relational snapshot unchanged.
  altered:='{"note":"legacy-only","users":[{"password":"never-restore"}]}'::jsonb;
  INSERT INTO public.app_business_backups(business_id,created_by,payload,checksum,payload_bytes,label)
    VALUES(bid,owner_id,altered,encode(public.digest(convert_to(altered::text,'UTF8'),'sha256'),'hex'),octet_length(altered::text),'QA legacy')
    RETURNING id INTO legacy_backup;
  result:=public.app_restore_operational_backup(bid,legacy_backup);
  after_tables:=app_private.operational_backup_payload(bid)->'tables';
  PERFORM pg_temp.backup_assert(result->>'scope'='legacy' AND result->'version'='1'::jsonb,'Legacy result is explicitly labeled as partial');
  PERFORM pg_temp.backup_assert(after_tables - 'app_state'=before_tables - 'app_state','Legacy restore leaves all relational operations unchanged');
  PERFORM pg_temp.backup_assert((SELECT data='{"note":"legacy-only"}'::jsonb FROM public.app_state WHERE business_id=bid),'Legacy restores synchronized data and strips obsolete users');

  -- A missing historical author is nulled, never recreated as a live account.
  DELETE FROM public.app_users WHERE id=historical_user;
  result:=public.app_restore_operational_backup(bid,backup_id);
  PERFORM pg_temp.backup_assert((result->>'missingHistoricalAuthors')::integer=1,'Deleted historical author is reported explicitly');
  PERFORM pg_temp.backup_assert(NOT EXISTS(SELECT 1 FROM public.app_users WHERE id=historical_user) AND
    (SELECT created_by IS NULL FROM public.app_branches WHERE id=branch_b),'Restore does not resurrect a deleted credential');

  SELECT count(*) INTO backup_count FROM public.app_business_backups WHERE business_id=bid;
  BEGIN
    UPDATE public.app_state SET data=jsonb_build_object('tooLarge',repeat('x',26214400)) WHERE business_id=bid;
    PERFORM public.app_create_operational_backup(bid,'QA too large','manual');
    RAISE EXCEPTION 'Oversized backup unexpectedly accepted';
  EXCEPTION WHEN raise_exception THEN
    PERFORM pg_temp.backup_assert(SQLERRM='BACKUP_TOO_LARGE','The 25 MiB limit is enforced in PostgreSQL');
  END;
  PERFORM pg_temp.backup_assert((SELECT count(*)=backup_count FROM public.app_business_backups WHERE business_id=bid),'An oversized capture does not create a partial backup');
  PERFORM pg_temp.backup_assert(app_private.operational_backup_payload(foreign_bid)->'tables'=foreign_data,'Foreign sentinel still matches after all failed and legacy restores');
  PERFORM pg_temp.backup_context(bid,owner_id);
  INSERT INTO public.app_delivery_orders(id,business_id,branch_id,customer_id,order_number,recipient_name,address,idempotency_key,total,order_day,daily_order_seq,daily_order_number)
    VALUES(next_order_id,bid,branch_b,customer_id,'QA-new-after-restore','QA new','QA','qa-next-'||bid::text,10,CURRENT_DATE,999999,'PED-999999')
    RETURNING daily_order_seq INTO new_sequence;
  PERFORM pg_temp.backup_assert(new_sequence>counter_before_restore AND new_sequence<999999,'New orders still receive the next server-allocated number');

END $test$;
SELECT count(*)::integer AS passed_checks,jsonb_agg(label ORDER BY label) AS checks FROM qa_backup_checks;
ROLLBACK;
