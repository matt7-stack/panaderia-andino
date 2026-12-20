-- Add an optional, versioned settings extension to v2 operational backups.
-- Keep the existing fingerprint/table list intact for prior backups; exclude
-- survey replies, notice ledgers, user identifiers and addon entitlements.
CREATE OR REPLACE FUNCTION app_private.business_preferences_backup_extension(bid uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,app_private AS $$
 SELECT jsonb_build_object('version',1,
  'automation',(SELECT jsonb_build_object('rules',s.rules,'daysBefore',s.days_before,'appointmentDays',s.appointment_days,'expenseLimit',s.expense_limit) FROM public.app_business_automation_settings s WHERE s.business_id=bid),
  'thermal',COALESCE((SELECT jsonb_agg(jsonb_build_object('documentKind',t.document_kind,'widthMm',t.width_mm,'marginMm',t.margin_mm,'template',t.template,'destination',t.destination) ORDER BY t.document_kind) FROM public.app_thermal_print_settings t WHERE t.business_id=bid),'[]'::jsonb))
$$;
REVOKE ALL ON FUNCTION app_private.business_preferences_backup_extension(uuid) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION app_private.business_preferences_backup_valid(extension jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public,app_private AS $$
DECLARE a jsonb;t jsonb;n text;v numeric;width numeric;margin numeric;
BEGIN
 IF jsonb_typeof(extension) IS DISTINCT FROM 'object' OR NOT(extension ?& ARRAY['version','automation','thermal']) OR extension-ARRAY['version','automation','thermal']<>'{}'::jsonb OR extension->'version'<>'1'::jsonb THEN RETURN false; END IF;
 a:=extension->'automation';
 IF a<>'null'::jsonb THEN
  IF jsonb_typeof(a) IS DISTINCT FROM 'object' OR NOT(a ?& ARRAY['rules','daysBefore','appointmentDays','expenseLimit']) OR a-ARRAY['rules','daysBefore','appointmentDays','expenseLimit']<>'{}'::jsonb THEN RETURN false; END IF;
  IF jsonb_typeof(a->'rules') IS DISTINCT FROM 'object' OR octet_length((a->'rules')::text)>512 OR (a->'rules')-ARRAY['stock','purchases','debts','appointments','expenses','weekly','monthly','cash','anomalies']<>'{}'::jsonb OR jsonb_path_exists(a->'rules','$.* ? (@.type() != "boolean")') THEN RETURN false; END IF;
  FOREACH n IN ARRAY ARRAY['daysBefore','appointmentDays','expenseLimit'] LOOP
   IF jsonb_typeof(a->n) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
   v:=(a->>n)::numeric;
   IF v<>trunc(v) OR v<0 OR v>(CASE n WHEN 'daysBefore' THEN 30 WHEN 'appointmentDays' THEN 7 ELSE 1000000000000 END) THEN RETURN false; END IF;
  END LOOP;
  IF a->'rules'->'expenses'='true'::jsonb AND (a->>'expenseLimit')::numeric=0 THEN RETURN false; END IF;
 END IF;
 IF jsonb_typeof(extension->'thermal') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(extension->'thermal')>2 THEN RETURN false; END IF;
 FOR t IN SELECT value FROM jsonb_array_elements(extension->'thermal') LOOP
  IF jsonb_typeof(t) IS DISTINCT FROM 'object' OR NOT(t ?& ARRAY['documentKind','widthMm','marginMm','template','destination']) OR t-ARRAY['documentKind','widthMm','marginMm','template','destination']<>'{}'::jsonb THEN RETURN false; END IF;
  IF jsonb_typeof(t->'documentKind') IS DISTINCT FROM 'string' OR t->>'documentKind' NOT IN ('sale','order') OR jsonb_typeof(t->'template') IS DISTINCT FROM 'string' OR t->>'template' NOT IN ('standard','compact','kitchen') OR (t->>'documentKind'='sale' AND t->>'template'='kitchen') THEN RETURN false; END IF;
  IF jsonb_typeof(t->'destination') IS DISTINCT FROM 'string' OR length(t->>'destination')>60 OR t->>'destination' ~ '[[:cntrl:]]' THEN RETURN false; END IF;
  IF jsonb_typeof(t->'widthMm') IS DISTINCT FROM 'number' OR jsonb_typeof(t->'marginMm') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  width:=(t->>'widthMm')::numeric;margin:=(t->>'marginMm')::numeric;
  IF width<>trunc(width) OR margin<>trunc(margin) OR width NOT BETWEEN 48 AND 120 OR margin NOT BETWEEN 0 AND 10 OR margin*2>=width THEN RETURN false; END IF;
 END LOOP;
 IF (SELECT count(DISTINCT row_data.item->>'documentKind') FROM jsonb_array_elements(extension->'thermal') AS row_data(item))<>jsonb_array_length(extension->'thermal') THEN RETURN false; END IF;
 RETURN true;
END; $$;
REVOKE ALL ON FUNCTION app_private.business_preferences_backup_valid(jsonb) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION app_private.restore_business_preferences_extension(bid uuid,extension jsonb,actor uuid)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public,app_private AS $$
DECLARE a jsonb;t jsonb;
BEGIN
 IF app_private.business_preferences_backup_valid(extension) IS NOT TRUE THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='businessPreferences'; END IF;
 a:=extension->'automation';
 DELETE FROM public.app_business_automation_settings WHERE business_id=bid;
 IF a<>'null'::jsonb THEN
  INSERT INTO public.app_business_automation_settings(business_id,rules,days_before,appointment_days,expense_limit,updated_by)
  VALUES(bid,a->'rules',(a->>'daysBefore')::smallint,(a->>'appointmentDays')::smallint,(a->>'expenseLimit')::numeric,actor);
 END IF;
 DELETE FROM public.app_thermal_print_settings WHERE business_id=bid;
 FOR t IN SELECT value FROM jsonb_array_elements(extension->'thermal') LOOP
  INSERT INTO public.app_thermal_print_settings(business_id,document_kind,width_mm,margin_mm,template,destination,updated_by)
  VALUES(bid,t->>'documentKind',(t->>'widthMm')::smallint,(t->>'marginMm')::smallint,t->>'template',t->>'destination',actor);
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION app_private.restore_business_preferences_extension(uuid,jsonb,uuid) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION app_private.operational_backup_payload(p_business_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public, app_private
AS $function$
DECLARE table_name text; parts text[] := ARRAY[]::text[]; result jsonb; row_expression text;
BEGIN
  FOREACH table_name IN ARRAY app_private.operational_backup_tables() LOOP
    row_expression := CASE WHEN table_name='app_state'
      THEN 'to_jsonb(t) || jsonb_build_object(''data'',t.data - ''users'')'
      ELSE 'to_jsonb(t)' END;
    parts := array_append(parts,format(
      '%L,(SELECT COALESCE(jsonb_agg(%s ORDER BY to_jsonb(t)::text),''[]''::jsonb) FROM public.%I t WHERE t.business_id=$1)',
      table_name,row_expression,table_name));
  END LOOP;
  EXECUTE 'SELECT jsonb_build_object(''format'',''mattsystem-business-operational'',''version'',2,' ||
    '''businessId'',$1::text,''capturedAt'',statement_timestamp()::text,''scope'',''operational'',' ||
    '''schemaFingerprint'',encode(public.digest(convert_to(app_private.operational_backup_schema()::text,''UTF8''),''sha256''::text),''hex''),' ||
    '''tables'',jsonb_build_object(' || array_to_string(parts,',') || '),''catalogMenu'',app_private.catalog_menu_backup_extension($1),''catalogBranding'',app_private.catalog_branding_backup_extension($1),''businessPreferences'',app_private.business_preferences_backup_extension($1))'
    INTO result USING p_business_id;
  RETURN result;
END
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_payload(uuid) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_restore_operational_backup(p_business_id uuid, p_backup_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'app_private'
 SET lock_timeout TO '5s'
AS $function$
DECLARE
  actor uuid; saved public.app_business_backups%ROWTYPE; snapshot jsonb; tables_data jsonb;
  table_names text[] := app_private.operational_backup_tables(); table_name text;
  expected_columns text[]; row_columns text[]; column_list text; update_list text;
  item jsonb; normalized jsonb; ref record; lost_count integer; missing_actors integer := 0;
  safety jsonb; safety_id uuid; scope_name text; state_data jsonb; updated_at_text text;
  restore_rows jsonb := '{}'::jsonb; previous_guard text; branch_prefix text; table_index integer;
  menu_extension jsonb; branding_extension jsonb; preferences_extension jsonb;
BEGIN
  actor := app_private.authorize_operational_backup(p_business_id,FALSE);
  PERFORM pg_advisory_xact_lock(hashtextextended('business-backup:'||p_business_id::text,0));
  SELECT * INTO saved FROM public.app_business_backups b
    WHERE b.id=p_backup_id AND b.business_id=p_business_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BACKUP_NOT_FOUND' USING ERRCODE='P0001'; END IF;
  IF saved.checksum IS DISTINCT FROM encode(public.digest(convert_to(saved.payload::text,'UTF8'),'sha256'::text),'hex') THEN
    RAISE EXCEPTION 'BACKUP_CHECKSUM_MISMATCH' USING ERRCODE='P0001';
  END IF;
  snapshot := saved.payload;
  IF jsonb_typeof(snapshot) IS DISTINCT FROM 'object' OR octet_length(snapshot::text)>26214400 THEN
    RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001';
  END IF;

  IF snapshot ? 'format' THEN
    IF snapshot->>'format' IS DISTINCT FROM 'mattsystem-business-operational'
      OR snapshot->'version' IS DISTINCT FROM '2'::jsonb OR snapshot->>'scope' IS DISTINCT FROM 'operational' THEN
      RAISE EXCEPTION 'BACKUP_UNSUPPORTED_VERSION' USING ERRCODE='P0001';
    END IF;
    IF snapshot->>'businessId' IS DISTINCT FROM p_business_id::text THEN
      RAISE EXCEPTION 'BACKUP_TENANT_MISMATCH' USING ERRCODE='P0001';
    END IF;
    IF snapshot->>'schemaFingerprint' IS DISTINCT FROM encode(public.digest(
      convert_to(app_private.operational_backup_schema()::text,'UTF8'),'sha256'::text),'hex') THEN
      RAISE EXCEPTION 'BACKUP_SCHEMA_MISMATCH' USING ERRCODE='P0001';
    END IF;
    tables_data := snapshot->'tables';
    IF jsonb_typeof(tables_data) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001';
    END IF;
    IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(tables_data) k)
       IS DISTINCT FROM (SELECT array_agg(n ORDER BY n) FROM unnest(table_names) n) THEN
      RAISE EXCEPTION 'BACKUP_INVALID_TABLES' USING ERRCODE='P0001';
    END IF;
    FOREACH table_name IN ARRAY table_names LOOP
      IF jsonb_typeof(tables_data->table_name) IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL=table_name;
      END IF;
      SELECT array_agg(a.attname::text ORDER BY a.attname) INTO expected_columns FROM pg_attribute a
        WHERE a.attrelid=to_regclass('public.'||table_name) AND a.attnum>0 AND NOT a.attisdropped;
      FOR item IN SELECT value FROM jsonb_array_elements(tables_data->table_name) LOOP
        IF jsonb_typeof(item) IS DISTINCT FROM 'object' THEN
          RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL=table_name;
        END IF;
        IF item->>'business_id' IS DISTINCT FROM p_business_id::text THEN
          RAISE EXCEPTION 'BACKUP_TENANT_MISMATCH' USING ERRCODE='P0001',DETAIL=table_name;
        END IF;
        SELECT array_agg(k ORDER BY k) INTO row_columns FROM jsonb_object_keys(item) k;
        IF row_columns IS DISTINCT FROM expected_columns THEN
          RAISE EXCEPTION 'BACKUP_INVALID_COLUMNS' USING ERRCODE='P0001',DETAIL=table_name;
        END IF;
      END LOOP;
      restore_rows := restore_rows || jsonb_build_object(table_name,jsonb_array_length(tables_data->table_name));
    END LOOP;
    IF jsonb_array_length(tables_data->'app_state')>1
      OR (jsonb_array_length(tables_data->'app_state')=1
        AND jsonb_typeof(tables_data->'app_state'->0->'data') IS DISTINCT FROM 'object') THEN
      RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='app_state';
    END IF;
    IF (SELECT count(*) FROM jsonb_array_elements(tables_data->'app_branches') b
      WHERE b->>'is_main'='true' AND b->>'active'='true')<>1 THEN
      RAISE EXCEPTION 'BACKUP_INVALID_MAIN_BRANCH' USING ERRCODE='P0001';
    END IF;
    IF snapshot ? 'catalogMenu' THEN
      menu_extension:=snapshot->'catalogMenu';
      IF app_private.catalog_menu_backup_valid(menu_extension) IS NOT TRUE THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='catalogMenu'; END IF;
    END IF;
    IF snapshot ? 'catalogBranding' THEN
      branding_extension:=snapshot->'catalogBranding';
      IF app_private.catalog_branding_backup_valid(branding_extension) IS NOT TRUE THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='catalogBranding'; END IF;
    END IF;
    IF snapshot ? 'businessPreferences' THEN
      preferences_extension:=snapshot->'businessPreferences';
      IF app_private.business_preferences_backup_valid(preferences_extension) IS NOT TRUE THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='businessPreferences'; END IF;
    END IF;
    scope_name := 'operational';
  ELSE
    -- Existing backups contain only the app_state object. Do not present or
    -- apply one as a relational ERP snapshot. Account data is never restored.
    scope_name := 'legacy';
    state_data := snapshot - 'users';
    restore_rows := jsonb_build_object('app_state',1);
  END IF;

  -- A brief write barrier covers writers that predate this backup feature.
  -- Reads remain available. Acquire in a fixed order; a busy database fails
  -- safely after lock_timeout instead of creating a mixed snapshot/restore.
  -- Catalog writes use this same per-business lock, before product/order locks.
  PERFORM 1 FROM public.app_business_config WHERE business_id=p_business_id FOR UPDATE;
  LOCK TABLE public.app_branches,public.app_customers,public.app_suppliers,public.app_products,
    public.app_recipes,public.app_recipe_ingredients,public.app_branch_inventory,
    public.app_sales,public.app_sale_items,public.app_purchases,public.app_purchase_items,
    public.app_cash_sessions,public.app_production_batches,public.app_inventory_movements,
    public.app_delivery_orders,public.app_delivery_order_items,public.app_delivery_events,
    public.app_order_transfer_proofs,
    public.app_receivable_debts,public.app_receivable_payments,public.app_financial_entries,
    public.app_cash_movements,public.app_receivable_audit,public.app_state,
    public.app_user_branch_access,public.app_business_automation_settings,public.app_thermal_print_settings IN SHARE ROW EXCLUSIVE MODE;

  IF scope_name='operational' THEN
    -- Memberships are live authorization, not backup data. Never delete or
    -- silently move them when an older backup predates an assigned branch.
    IF EXISTS (SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=p_business_id
      AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->'app_branches') b
        WHERE (b->>'id')::uuid=a.branch_id)) THEN
      RAISE EXCEPTION 'BACKUP_BRANCH_ACCESS_CONFLICT' USING ERRCODE='P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM public.app_branches current_branch
      JOIN jsonb_array_elements(tables_data->'app_branches') b ON (b->>'id')::uuid=current_branch.id
      WHERE current_branch.business_id<>p_business_id) THEN
      RAISE EXCEPTION 'BACKUP_TENANT_MISMATCH' USING ERRCODE='P0001';
    END IF;

    -- A deleted historical author is represented by NULL, matching the live
    -- FK's ON DELETE SET NULL behavior. Never recreate credentials or users.
    FOREACH table_name IN ARRAY table_names LOOP
      IF table_name='app_state' THEN CONTINUE; END IF;
      FOR ref IN SELECT a.attname::text AS name,a.attnotnull FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
        WHERE c.contype='f' AND c.conrelid=to_regclass('public.'||table_name)
          AND c.confrelid='public.app_users'::regclass AND cardinality(c.conkey)=1 LOOP
        IF EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->table_name) r
          JOIN public.app_users u ON u.id=(r->>ref.name)::uuid
          WHERE u.business_id IS DISTINCT FROM p_business_id AND u.is_platform_admin IS NOT TRUE) THEN
          RAISE EXCEPTION 'BACKUP_TENANT_MISMATCH' USING ERRCODE='P0001',DETAIL=table_name||'.'||ref.name;
        END IF;
        SELECT count(*) INTO lost_count FROM jsonb_array_elements(tables_data->table_name) r
          WHERE r->>ref.name IS NOT NULL AND NOT EXISTS
            (SELECT 1 FROM public.app_users u WHERE u.id=(r->>ref.name)::uuid);
        IF lost_count>0 THEN
          IF ref.attnotnull THEN RAISE EXCEPTION 'BACKUP_MISSING_USER' USING ERRCODE='P0001'; END IF;
          SELECT COALESCE(jsonb_agg(CASE WHEN r->>ref.name IS NOT NULL AND NOT EXISTS
            (SELECT 1 FROM public.app_users u WHERE u.id=(r->>ref.name)::uuid)
              THEN jsonb_set(r,ARRAY[ref.name],'null'::jsonb) ELSE r END ORDER BY ord),'[]'::jsonb)
            INTO normalized FROM jsonb_array_elements(tables_data->table_name) WITH ORDINALITY e(r,ord);
          tables_data := jsonb_set(tables_data,ARRAY[table_name],normalized);
          missing_actors := missing_actors + lost_count;
        END IF;
      END LOOP;
    END LOOP;

    -- The four receivable business triggers are skipped only for this
    -- authorized restore. Check their persisted balance invariant explicitly.
    IF EXISTS (SELECT 1 FROM jsonb_to_recordset(tables_data->'app_receivable_debts') AS d(id uuid,amount numeric,status text)
      LEFT JOIN (SELECT p.debt_id,sum(p.amount) AS paid FROM jsonb_to_recordset(tables_data->'app_receivable_payments')
        AS p(debt_id uuid,amount numeric,status text) WHERE p.status='active' GROUP BY p.debt_id) p ON p.debt_id=d.id
      WHERE COALESCE(p.paid,0)>d.amount OR (d.status='paid' AND COALESCE(p.paid,0)<>d.amount)
        OR (d.status='open' AND COALESCE(p.paid,0)>=d.amount) OR (d.status='cancelled' AND COALESCE(p.paid,0)<>0)) THEN
      RAISE EXCEPTION 'BACKUP_RECEIVABLE_BALANCE_INVALID' USING ERRCODE='P0001';
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->'app_receivable_payments') p
      WHERE p->>'status'='reversed' AND p->>'reversed_at' IS NULL) THEN
      RAISE EXCEPTION 'BACKUP_RECEIVABLE_BALANCE_INVALID' USING ERRCODE='P0001';
    END IF;
  END IF;

  -- Proof files are private retained records, not part of the exportable operational payload.
  -- A compatible restore may replace and recreate their parent order, but cannot orphan
  -- a proof, move it to a different branch, or roll back its already-linked payment.
  IF scope_name='operational' AND EXISTS (
    SELECT 1 FROM public.app_order_transfer_proofs f
    WHERE f.business_id=p_business_id AND (
      NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(tables_data->'app_delivery_orders') o
        WHERE o->>'id'=f.order_id::text AND o->>'branch_id'=f.branch_id::text
      ) OR EXISTS (
        SELECT 1 FROM public.app_delivery_events e
        JOIN public.app_sales s ON s.business_id=e.business_id AND s.branch_id=f.branch_id AND s.id::text=e.details->>'saleId'
        WHERE e.business_id=f.business_id AND e.order_id=f.order_id AND e.event_type='catalog_sale_created'
          AND NOT (
            EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->'app_delivery_events') restored_event
              WHERE restored_event->>'order_id'=f.order_id::text AND restored_event->>'event_type'='catalog_sale_created'
                AND restored_event->'details'->>'saleId'=s.id::text)
            AND EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->'app_sales') restored_sale
              WHERE restored_sale->>'id'=s.id::text AND restored_sale->>'branch_id'=f.branch_id::text
                AND restored_sale->>'payment_method' IS NOT DISTINCT FROM s.payment_method
                AND (restored_sale->>'total')::numeric=s.total)
          )
      )
    )
  ) THEN RAISE EXCEPTION 'BACKUP_ORDER_PROOF_CONFLICT' USING ERRCODE='P0001'; END IF;

  -- Saved in the same transaction, before replacing anything. A failed restore
  -- rolls this insert and every replacement back. Do not prune its source here.
  safety := app_private.operational_backup_payload(p_business_id);
  IF octet_length(safety::text)>26214400 THEN
    RAISE EXCEPTION 'BACKUP_TOO_LARGE' USING ERRCODE='P0001';
  END IF;
  INSERT INTO public.app_business_backups(business_id,created_by,payload,checksum,payload_bytes,label)
    VALUES(p_business_id,actor,safety,encode(public.digest(convert_to(safety::text,'UTF8'),'sha256'::text),'hex'),
      octet_length(safety::text),'Antes de restaurar '||p_backup_id::text) RETURNING id INTO safety_id;

  IF scope_name='operational' THEN
    previous_guard := current_setting('app.operational_restore_business',TRUE);
    PERFORM set_config('app.operational_restore_business',p_business_id::text,TRUE);
    SET CONSTRAINTS public.app_order_transfer_proofs_business_id_order_id_fkey, public.app_order_transfer_proofs_business_id_branch_id_fkey DEFERRED;
    -- Delete dependents first. Foreign keys and CHECK constraints remain ON;
    -- any bad row aborts the complete statement, including these deletions.
    FOR table_index IN REVERSE cardinality(table_names)..1 LOOP
      table_name := table_names[table_index];
      IF table_name IN ('app_branches','app_state') THEN CONTINUE; END IF;
      EXECUTE format('DELETE FROM public.%I WHERE business_id=$1',table_name) USING p_business_id;
    END LOOP;
    DELETE FROM public.app_branches b WHERE b.business_id=p_business_id AND NOT EXISTS
      (SELECT 1 FROM jsonb_array_elements(tables_data->'app_branches') r WHERE (r->>'id')::uuid=b.id);

    -- Preserve branch IDs referenced by live access grants, while allowing
    -- codes or the principal branch to have changed since the snapshot.
    LOOP
      branch_prefix := 'R'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))||'-';
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.app_branches b WHERE b.business_id=p_business_id AND b.code LIKE branch_prefix||'%')
        AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(tables_data->'app_branches') b WHERE b->>'code' LIKE branch_prefix||'%');
    END LOOP;
    UPDATE public.app_branches b SET code=branch_prefix||lpad(n.ordinal::text,7,'0'),is_main=FALSE
      FROM (SELECT id,row_number() OVER(ORDER BY id) AS ordinal FROM public.app_branches WHERE business_id=p_business_id) n
      WHERE b.id=n.id AND b.business_id=p_business_id;

    FOREACH table_name IN ARRAY table_names LOOP
      IF table_name='app_state' THEN CONTINUE; END IF;
      SELECT string_agg(quote_ident(a.attname),',' ORDER BY a.attnum),
        string_agg(format('%I=EXCLUDED.%I',a.attname,a.attname),',' ORDER BY a.attnum)
          FILTER(WHERE a.attname NOT IN ('id','business_id'))
        INTO column_list,update_list FROM pg_attribute a
        WHERE a.attrelid=to_regclass('public.'||table_name) AND a.attnum>0 AND NOT a.attisdropped
          AND a.attgenerated='';
      EXECUTE format('INSERT INTO public.%I(%s) SELECT %s FROM jsonb_populate_recordset(NULL::public.%I,$1)%s',
        table_name,column_list,column_list,table_name,
        CASE WHEN table_name='app_branches' THEN ' ON CONFLICT(id) DO UPDATE SET '||update_list||
          ' WHERE app_branches.business_id=EXCLUDED.business_id' ELSE '' END)
        USING tables_data->table_name;
    END LOOP;
    SET CONSTRAINTS public.app_order_transfer_proofs_business_id_order_id_fkey, public.app_order_transfer_proofs_business_id_branch_id_fkey IMMEDIATE;
    -- Backups from before this optional extension retain current menu settings.
    -- New backups restore the private and public versions in the same transaction.
    IF menu_extension IS NOT NULL THEN
      PERFORM app_private.restore_catalog_menu_extension(p_business_id,menu_extension);
      restore_rows:=restore_rows||jsonb_build_object('catalogMenuDrafts',jsonb_array_length(menu_extension->'drafts'));
    END IF;
    IF branding_extension IS NOT NULL THEN
      PERFORM app_private.restore_catalog_branding_extension(p_business_id,branding_extension);
      restore_rows:=restore_rows||jsonb_build_object('catalogBranding',1);
    END IF;
    IF preferences_extension IS NOT NULL THEN
      PERFORM app_private.restore_business_preferences_extension(p_business_id,preferences_extension,actor);
      restore_rows:=restore_rows||jsonb_build_object('businessPreferences',1);
    END IF;
    PERFORM set_config('app.operational_restore_business',COALESCE(previous_guard,''),TRUE);
    IF jsonb_array_length(tables_data->'app_state')=1 THEN
      state_data := (tables_data->'app_state'->0->'data') - 'users';
    ELSE
      DELETE FROM public.app_state WHERE business_id=p_business_id;
      state_data := NULL;
    END IF;
  END IF;
  IF state_data IS NOT NULL THEN
    UPDATE public.app_state SET data=state_data,updated_by=actor,updated_at=clock_timestamp()
      WHERE business_id=p_business_id RETURNING updated_at::text INTO updated_at_text;
    IF NOT FOUND THEN
      INSERT INTO public.app_state(data,updated_by,business_id,updated_at)
        VALUES(state_data,actor,p_business_id,clock_timestamp())
        RETURNING updated_at::text INTO updated_at_text;
    END IF;
  END IF;
  UPDATE public.app_business_backups SET restored_at=clock_timestamp(),restored_by=actor
    WHERE id=p_backup_id AND business_id=p_business_id;
  INSERT INTO public.app_backup_log(business_id,status,storage_reference,details)
    VALUES(p_business_id,'completed',p_backup_id::text,jsonb_build_object('source','manual_restore',
      'backupId',p_backup_id,'scope',scope_name,'safetyBackupId',safety_id,'rows',restore_rows,'missingHistoricalAuthors',missing_actors));
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(p_business_id,actor,'business.backup_restored','business_backup',p_backup_id::text,
      jsonb_build_object('backupId',p_backup_id,'scope',scope_name,'safetyBackupId',safety_id,
        'rows',restore_rows,'missingHistoricalAuthors',missing_actors));
  RETURN jsonb_build_object('ok',TRUE,'restored',TRUE,'backupId',p_backup_id,'scope',scope_name,
    'version',CASE WHEN scope_name='operational' THEN 2 ELSE 1 END,'safetyBackupId',safety_id,
    'rowsRestored',restore_rows,'missingHistoricalAuthors',missing_actors,'updatedAt',updated_at_text);
END
$function$;
REVOKE ALL ON FUNCTION public.app_restore_operational_backup(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_restore_operational_backup(uuid,uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('20261220_preferences_backup') ON CONFLICT DO NOTHING;
