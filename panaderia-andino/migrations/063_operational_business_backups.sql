-- 063: versioned, atomic operational backups for one business.
-- Includes ERP data and app_state; never restores accounts, access grants,
-- licenses, commercial configuration, platform audit history or other tenants.
BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE public.app_business_backups
  DROP CONSTRAINT IF EXISTS app_business_backups_payload_bytes_check;
ALTER TABLE public.app_business_backups
  ADD CONSTRAINT app_business_backups_payload_bytes_check
    CHECK (payload_bytes >= 0 AND payload_bytes <= 26214400);

CREATE OR REPLACE FUNCTION app_private.operational_backup_tables()
RETURNS text[] LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $function$
  SELECT ARRAY[
    'app_branches','app_customers','app_suppliers','app_products',
    'app_recipes','app_recipe_ingredients','app_branch_inventory',
    'app_sales','app_sale_items','app_purchases','app_purchase_items',
    'app_cash_sessions','app_production_batches','app_inventory_movements',
    'app_delivery_orders','app_delivery_order_items','app_delivery_events',
    'app_receivable_debts','app_receivable_payments','app_financial_entries',
    'app_cash_movements','app_receivable_audit','app_state'
  ]::text[]
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_tables() FROM PUBLIC;

-- Fingerprint only the backed-up schema. Changed columns/constraints require an
-- explicit format adapter; a restore never guesses how to convert old ERP data.
CREATE OR REPLACE FUNCTION app_private.operational_backup_schema()
RETURNS jsonb LANGUAGE sql STABLE
SET search_path = pg_catalog, public, app_private
AS $function$
  SELECT jsonb_object_agg(t.name, jsonb_build_object(
    'columns', (SELECT jsonb_agg(jsonb_build_object(
      'name',a.attname,'type',format_type(a.atttypid,a.atttypmod),
      'notNull',a.attnotnull,'generated',a.attgenerated,'identity',a.attidentity
    ) ORDER BY a.attnum) FROM pg_attribute a
      WHERE a.attrelid=to_regclass('public.'||t.name) AND a.attnum>0 AND NOT a.attisdropped),
    'constraints', (SELECT COALESCE(jsonb_agg(pg_get_constraintdef(c.oid,true)
      ORDER BY c.conname),'[]'::jsonb) FROM pg_constraint c
      WHERE c.conrelid=to_regclass('public.'||t.name)),
    'uniqueIndexes', (SELECT COALESCE(jsonb_agg(pg_get_indexdef(i.indexrelid)
      ORDER BY i.indexrelid::regclass::text),'[]'::jsonb) FROM pg_index i
      WHERE i.indrelid=to_regclass('public.'||t.name) AND i.indisunique)
  )) FROM unnest(app_private.operational_backup_tables()) AS t(name)
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_schema() FROM PUBLIC;

-- All table subqueries execute in ONE SELECT and therefore share one MVCC
-- snapshot, including when the caller uses READ COMMITTED / Neon HTTP.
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
    '''tables'',jsonb_build_object(' || array_to_string(parts,',') || '))'
    INTO result USING p_business_id;
  RETURN result;
END
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_payload(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION app_private.authorize_operational_backup(p_business_id uuid, p_allow_cron boolean)
RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = pg_catalog, public, app_private
AS $function$
DECLARE actor uuid;
BEGIN
  IF NOT public.app_context_is_valid() THEN
    RAISE EXCEPTION 'BACKUP_FORBIDDEN' USING ERRCODE='42501';
  END IF;
  actor := public.app_context_user_id();
  IF actor IS NULL THEN
    IF NOT p_allow_cron OR NOT public.app_context_is_platform_admin() THEN
      RAISE EXCEPTION 'BACKUP_FORBIDDEN' USING ERRCODE='42501';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.app_users u WHERE u.id=actor AND u.active=TRUE
    AND (u.is_platform_admin=TRUE OR (u.business_id=p_business_id AND u.role='admin'))) THEN
    RAISE EXCEPTION 'BACKUP_FORBIDDEN' USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.businesses b WHERE b.id=p_business_id AND b.active=TRUE
    AND NOT EXISTS (SELECT 1 FROM public.app_trash t WHERE t.entity_type='business'
      AND t.entity_id=b.id::text AND t.restored_at IS NULL)) THEN
    RAISE EXCEPTION 'BACKUP_BUSINESS_NOT_FOUND' USING ERRCODE='P0001';
  END IF;
  RETURN actor;
END
$function$;
REVOKE ALL ON FUNCTION app_private.authorize_operational_backup(uuid,boolean) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_create_operational_backup(
  p_business_id uuid, p_label text DEFAULT 'Respaldo manual', p_source text DEFAULT 'manual'
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, app_private
SET lock_timeout = '5s'
AS $function$
DECLARE actor uuid; snapshot jsonb; saved public.app_business_backups%ROWTYPE;
BEGIN
  IF p_source NOT IN ('manual','daily_cron') OR p_source IS NULL THEN
    RAISE EXCEPTION 'BACKUP_INVALID_SOURCE' USING ERRCODE='P0001';
  END IF;
  actor := app_private.authorize_operational_backup(p_business_id,p_source='daily_cron');
  PERFORM pg_advisory_xact_lock(hashtextextended('business-backup:'||p_business_id::text,0));
  snapshot := app_private.operational_backup_payload(p_business_id);
  IF octet_length(snapshot::text)>26214400 THEN
    RAISE EXCEPTION 'BACKUP_TOO_LARGE' USING ERRCODE='P0001';
  END IF;
  INSERT INTO public.app_business_backups(business_id,created_by,payload,checksum,payload_bytes,label)
    VALUES(p_business_id,actor,snapshot,
      encode(public.digest(convert_to(snapshot::text,'UTF8'),'sha256'::text),'hex'),
      octet_length(snapshot::text),left(COALESCE(NULLIF(btrim(p_label),''),'Respaldo operativo'),120))
    RETURNING * INTO saved;
  INSERT INTO public.app_backup_log(business_id,status,storage_reference,details)
    VALUES(p_business_id,'completed',saved.id::text,
      jsonb_build_object('source',p_source,'backupId',saved.id,'checksum',saved.checksum,'scope','operational','version',2));
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(p_business_id,actor,'business.backup_created','business_backup',saved.id::text,
      jsonb_build_object('source',p_source,'scope','operational','version',2));
  DELETE FROM public.app_business_backups old WHERE old.business_id=p_business_id
    AND old.id IN (SELECT b.id FROM public.app_business_backups b WHERE b.business_id=p_business_id
      ORDER BY b.created_at DESC,b.id DESC OFFSET 14);
  RETURN jsonb_build_object('id',saved.id,'label',saved.label,'checksum',saved.checksum,
    'payloadBytes',saved.payload_bytes,'createdAt',saved.created_at::text,'scope','operational','version',2,
    'tableCount',cardinality(app_private.operational_backup_tables()));
END
$function$;
REVOKE ALL ON FUNCTION public.app_create_operational_backup(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_create_operational_backup(uuid,text,text) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_restore_operational_backup(p_business_id uuid,p_backup_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, app_private
SET lock_timeout = '5s'
AS $function$
DECLARE
  actor uuid; saved public.app_business_backups%ROWTYPE; snapshot jsonb; tables_data jsonb;
  table_names text[] := app_private.operational_backup_tables(); table_name text;
  expected_columns text[]; row_columns text[]; column_list text; update_list text;
  item jsonb; normalized jsonb; ref record; lost_count integer; missing_actors integer := 0;
  safety jsonb; safety_id uuid; scope_name text; state_data jsonb; updated_at_text text;
  restore_rows jsonb := '{}'::jsonb; previous_guard text; branch_prefix text; table_index integer;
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
  LOCK TABLE public.app_branches,public.app_customers,public.app_suppliers,public.app_products,
    public.app_recipes,public.app_recipe_ingredients,public.app_branch_inventory,
    public.app_sales,public.app_sale_items,public.app_purchases,public.app_purchase_items,
    public.app_cash_sessions,public.app_production_batches,public.app_inventory_movements,
    public.app_delivery_orders,public.app_delivery_order_items,public.app_delivery_events,
    public.app_receivable_debts,public.app_receivable_payments,public.app_financial_entries,
    public.app_cash_movements,public.app_receivable_audit,public.app_state,
    public.app_user_branch_access IN SHARE ROW EXCLUSIVE MODE;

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

-- SECURITY INVOKER is intentional. A tenant cannot spoof the transaction GUC
-- to disable accounting triggers: current_user must be the restore's owner.
CREATE OR REPLACE FUNCTION public.app_is_operational_restore(p_business_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = pg_catalog, public
AS $function$
  SELECT COALESCE(current_setting('app.operational_restore_business',TRUE),'')=p_business_id::text
    AND current_user=pg_get_userbyid((SELECT p.proowner FROM pg_proc p
      WHERE p.oid='public.app_restore_operational_backup(uuid,uuid)'::regprocedure))
$function$;
REVOKE ALL ON FUNCTION public.app_is_operational_restore(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_is_operational_restore(uuid) TO mattsystem_app;

DROP TRIGGER IF EXISTS app_receivable_debts_guard_insert_update ON public.app_receivable_debts;
CREATE TRIGGER app_receivable_debts_guard_insert_update
  BEFORE INSERT OR UPDATE ON public.app_receivable_debts FOR EACH ROW
  WHEN (NOT public.app_is_operational_restore(NEW.business_id))
  EXECUTE FUNCTION public.app_receivables_guard_debt_update();
DROP TRIGGER IF EXISTS app_receivable_payments_guard_insert_update ON public.app_receivable_payments;
CREATE TRIGGER app_receivable_payments_guard_insert_update
  BEFORE INSERT OR UPDATE ON public.app_receivable_payments FOR EACH ROW
  WHEN (NOT public.app_is_operational_restore(NEW.business_id))
  EXECUTE FUNCTION public.app_receivables_guard_payment();
DROP TRIGGER IF EXISTS app_receivable_payments_sync_finance_insert ON public.app_receivable_payments;
CREATE TRIGGER app_receivable_payments_sync_finance_insert
  AFTER INSERT ON public.app_receivable_payments FOR EACH ROW
  WHEN (NOT public.app_is_operational_restore(NEW.business_id))
  EXECUTE FUNCTION public.app_receivables_sync_payment_finance();
DROP TRIGGER IF EXISTS app_receivable_payments_sync_finance_update ON public.app_receivable_payments;
CREATE TRIGGER app_receivable_payments_sync_finance_update
  AFTER UPDATE ON public.app_receivable_payments FOR EACH ROW
  WHEN (NOT public.app_is_operational_restore(NEW.business_id))
  EXECUTE FUNCTION public.app_receivables_sync_payment_finance();

INSERT INTO public.schema_migrations(version) VALUES('063_operational_business_backups')
  ON CONFLICT(version) DO NOTHING;
COMMIT;
