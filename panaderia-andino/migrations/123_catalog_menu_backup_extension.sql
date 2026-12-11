-- Optional v2 backup extension. Existing table whitelist and schema fingerprint remain unchanged.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Menu backup migration requires trusted owner'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION app_private.catalog_menu_backup_extension(bid uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,app_private AS $f$
 SELECT jsonb_build_object('version',1,
   'config',(SELECT jsonb_build_object('draftType',c.menu_type,'liveType',c.live_type)
       FROM public.app_catalog_menu_config c WHERE c.business_id=bid),
   'drafts',coalesce((SELECT jsonb_agg(jsonb_build_object('productId',d.product_id,'spec',d.spec,'publishedSpec',d.published_spec) ORDER BY d.product_id)
       FROM public.app_catalog_menu_drafts d WHERE d.business_id=bid),'[]'::jsonb))
$f$;
REVOKE ALL ON FUNCTION app_private.catalog_menu_backup_extension(uuid) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION app_private.catalog_menu_backup_valid(extension jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public,app_private AS $f$
DECLARE cfg jsonb; d jsonb; key text; seen text[]:=ARRAY[]::text[];
BEGIN
 IF jsonb_typeof(extension) IS DISTINCT FROM 'object' OR (extension-ARRAY['version','config','drafts'])<>'{}'::jsonb
 OR extension->'version' IS DISTINCT FROM '1'::jsonb OR NOT (extension ?& ARRAY['config','drafts'])
 OR jsonb_typeof(extension->'drafts') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 cfg:=extension->'config';
 IF cfg='null'::jsonb THEN
  RETURN jsonb_array_length(extension->'drafts')=0;
 END IF;
 IF jsonb_typeof(cfg) IS DISTINCT FROM 'object' OR (cfg-ARRAY['draftType','liveType'])<>'{}'::jsonb
 OR jsonb_typeof(cfg->'draftType') IS DISTINCT FROM 'string' OR cfg->>'draftType' NOT IN ('commercial','gastronomic')
 OR jsonb_typeof(cfg->'liveType') IS DISTINCT FROM 'string' OR cfg->>'liveType' NOT IN ('commercial','gastronomic')
 OR jsonb_array_length(extension->'drafts')>500 THEN RETURN false; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(extension->'drafts') LOOP
  IF jsonb_typeof(d) IS DISTINCT FROM 'object' OR (d-ARRAY['productId','spec','publishedSpec'])<>'{}'::jsonb OR NOT (d ?& ARRAY['productId','spec','publishedSpec']) THEN RETURN false; END IF;
  key:=d->>'productId';
  IF jsonb_typeof(d->'productId') IS DISTINCT FROM 'string' OR key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR key=ANY(seen) THEN RETURN false; END IF;
  seen:=array_append(seen,key);
  IF public.app_catalog_menu_spec_valid(d->'spec') IS NOT TRUE THEN RETURN false; END IF;
  IF d->'publishedSpec' IS DISTINCT FROM 'null'::jsonb AND public.app_catalog_menu_spec_valid(d->'publishedSpec') IS NOT TRUE THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $f$;
REVOKE ALL ON FUNCTION app_private.catalog_menu_backup_valid(jsonb) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION app_private.restore_catalog_menu_extension(bid uuid,extension jsonb)
RETURNS void LANGUAGE plpgsql SET search_path=pg_catalog,public,app_private AS $f$
BEGIN
 IF app_private.catalog_menu_backup_valid(extension) IS NOT TRUE THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001',DETAIL='catalogMenu'; END IF;
 -- Called only by the authorized transactional backup restore, after the safety snapshot.
 DELETE FROM public.app_catalog_menu_drafts WHERE business_id=bid;
 DELETE FROM public.app_catalog_menu_config WHERE business_id=bid;
 IF extension->'config'='null'::jsonb THEN RETURN; END IF;
 INSERT INTO public.app_catalog_menu_config(business_id,menu_type,live_type)
 VALUES(bid,extension#>>'{config,draftType}',extension#>>'{config,liveType}');
 INSERT INTO public.app_catalog_menu_drafts(business_id,product_id,spec,published_spec)
 SELECT bid,(d->>'productId')::uuid,d->'spec',NULLIF(d->'publishedSpec','null'::jsonb)
 FROM jsonb_array_elements(extension->'drafts') d;
END $f$;
REVOKE ALL ON FUNCTION app_private.restore_catalog_menu_extension(uuid,jsonb) FROM PUBLIC,mattsystem_app;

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
    '''tables'',jsonb_build_object(' || array_to_string(parts,',') || '),''catalogMenu'',app_private.catalog_menu_backup_extension($1))'
    INTO result USING p_business_id;
  RETURN result;
END
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_payload(uuid) FROM PUBLIC,mattsystem_app;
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
  menu_extension jsonb;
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
    -- Backups from before this optional extension retain current menu settings.
    -- New backups restore the private and public versions in the same transaction.
    IF menu_extension IS NOT NULL THEN
      PERFORM app_private.restore_catalog_menu_extension(p_business_id,menu_extension);
      restore_rows:=restore_rows||jsonb_build_object('catalogMenuDrafts',jsonb_array_length(menu_extension->'drafts'));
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
INSERT INTO public.schema_migrations(version) VALUES('123_catalog_menu_backup_extension') ON CONFLICT DO NOTHING;
