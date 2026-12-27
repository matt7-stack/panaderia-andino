-- Add loyalty to the existing operational backup payload, without changing the
-- operational table list, schema fingerprint, or ordinary restore semantics.
-- Sharing credentials are never written to a backup.
CREATE OR REPLACE FUNCTION app_private.loyalty_backup_snapshot(bid uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $fn$
 SELECT CASE WHEN p.business_id IS NULL THEN NULL ELSE jsonb_build_object(
  'version',1,'program',to_jsonb(p),
  'cards',coalesce((SELECT jsonb_agg(to_jsonb(c)-'public_token' ORDER BY c.id) FROM public.app_loyalty_cards c WHERE c.business_id=bid),'[]'::jsonb),
  'events',coalesce((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.created_at,e.id) FROM public.app_loyalty_events e WHERE e.business_id=bid),'[]'::jsonb)
 ) END FROM (SELECT bid AS id) b LEFT JOIN public.app_loyalty_programs p ON p.business_id=b.id
$fn$;
REVOKE ALL ON FUNCTION app_private.loyalty_backup_snapshot(uuid) FROM PUBLIC,mattsystem_app;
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
    '''tables'',jsonb_build_object(' || array_to_string(parts,',') || '),''catalogMenu'',app_private.catalog_menu_backup_extension($1),''catalogBranding'',app_private.catalog_branding_backup_extension($1),''businessPreferences'',app_private.business_preferences_backup_extension($1),''loyaltySnapshot'',app_private.loyalty_backup_snapshot($1))'
    INTO result USING p_business_id;
  RETURN result;
END
$function$;
REVOKE ALL ON FUNCTION app_private.operational_backup_payload(uuid) FROM PUBLIC,mattsystem_app;

-- Recovery is deliberately separate: a normal business restore must never
-- replace a live ledger, resurrect a token, or rewind a redemption. An empty
-- tenant may restore a verified snapshot, with its program paused for review.
CREATE OR REPLACE FUNCTION public.app_recover_loyalty_backup(bid uuid,backup_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private SET lock_timeout='5s' AS $fn$
DECLARE actor uuid; saved public.app_business_backups%ROWTYPE; snap jsonb;
 program public.app_loyalty_programs%ROWTYPE; cards_count int; events_count int;
BEGIN
 actor:=app_private.authorize_operational_backup(bid,FALSE);
 PERFORM pg_advisory_xact_lock(hashtextextended('business-backup:'||bid::text,0));
 IF EXISTS(SELECT 1 FROM public.app_loyalty_programs WHERE business_id=bid)
 OR EXISTS(SELECT 1 FROM public.app_loyalty_cards WHERE business_id=bid)
 OR EXISTS(SELECT 1 FROM public.app_loyalty_events WHERE business_id=bid) THEN
  RAISE EXCEPTION 'BACKUP_LOYALTY_EXISTS' USING ERRCODE='P0001';
 END IF;
 SELECT * INTO saved FROM public.app_business_backups WHERE id=backup_id AND business_id=bid FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'BACKUP_NOT_FOUND' USING ERRCODE='P0001'; END IF;
 IF saved.checksum IS DISTINCT FROM encode(public.digest(convert_to(saved.payload::text,'UTF8'),'sha256'::text),'hex')
 OR saved.payload_bytes IS DISTINCT FROM octet_length(saved.payload::text) THEN
  RAISE EXCEPTION 'BACKUP_CHECKSUM_MISMATCH' USING ERRCODE='P0001';
 END IF;
 IF saved.payload->>'format' IS DISTINCT FROM 'mattsystem-business-operational' OR saved.payload->'version' IS DISTINCT FROM '2'::jsonb
 OR saved.payload->>'scope' IS DISTINCT FROM 'operational' OR saved.payload->>'businessId' IS DISTINCT FROM bid::text
 OR octet_length(saved.payload::text)>26214400 THEN RAISE EXCEPTION 'BACKUP_INVALID_FORMAT' USING ERRCODE='P0001'; END IF;
 snap:=saved.payload->'loyaltySnapshot';
 IF jsonb_typeof(snap) IS DISTINCT FROM 'object' OR snap->'version' IS DISTINCT FROM '1'::jsonb
 OR jsonb_typeof(snap->'program') IS DISTINCT FROM 'object' OR jsonb_typeof(snap->'cards') IS DISTINCT FROM 'array'
 OR jsonb_typeof(snap->'events') IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'BACKUP_LOYALTY_MISSING' USING ERRCODE='P0001'; END IF;
 SELECT * INTO program FROM jsonb_populate_record(NULL::public.app_loyalty_programs,snap->'program');
 IF program.business_id IS DISTINCT FROM bid OR EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'cards') c WHERE c->>'business_id' IS DISTINCT FROM bid::text OR c?'public_token')
 OR EXISTS(SELECT 1 FROM jsonb_array_elements(snap->'events') e WHERE e->>'business_id' IS DISTINCT FROM bid::text)
 THEN RAISE EXCEPTION 'BACKUP_TENANT_MISMATCH' USING ERRCODE='P0001'; END IF;
 -- Insert the unique program row first; concurrent program creation aborts
 -- this whole transaction. No ON CONFLICT overwrite or merge is permitted.
 INSERT INTO public.app_loyalty_programs SELECT program.business_id,FALSE,program.name,program.reward,program.target,program.expiry_days,program.palette,actor,now();
 INSERT INTO public.app_loyalty_cards SELECT * FROM jsonb_populate_recordset(NULL::public.app_loyalty_cards,snap->'cards');
 GET DIAGNOSTICS cards_count=ROW_COUNT;
 INSERT INTO public.app_loyalty_events SELECT * FROM jsonb_populate_recordset(NULL::public.app_loyalty_events,snap->'events');
 GET DIAGNOSTICS events_count=ROW_COUNT;
 IF EXISTS(SELECT 1 FROM public.app_loyalty_cards c WHERE c.business_id=bid AND
  (c.public_token IS NOT NULL OR c.balance IS DISTINCT FROM coalesce((SELECT sum(e.delta)::int FROM public.app_loyalty_events e WHERE e.business_id=bid AND e.card_id=c.id),0)))
 OR EXISTS(SELECT 1 FROM public.app_loyalty_events e WHERE e.business_id=bid AND e.reversed_event_id IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM public.app_loyalty_events orig WHERE orig.business_id=bid AND orig.card_id=e.card_id AND orig.id=e.reversed_event_id AND orig.event_type='credit'))
 THEN RAISE EXCEPTION 'BACKUP_LOYALTY_INVALID' USING ERRCODE='P0001'; END IF;
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(bid,actor,'loyalty.backup_recovered','business_backup',backup_id::text,jsonb_build_object('cards',cards_count,'events',events_count,'paused',true));
 RETURN jsonb_build_object('ok',true,'backupId',backup_id,'cards',cards_count,'events',events_count,'paused',true);
END $fn$;
REVOKE ALL ON FUNCTION public.app_recover_loyalty_backup(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_recover_loyalty_backup(uuid,uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261227_loyalty_recovery') ON CONFLICT(version) DO NOTHING;
