-- Ticket-specific public business identity, isolated by the existing thermal settings RLS.
-- Old settings and old operational backups remain supported.
CREATE OR REPLACE FUNCTION public.app_thermal_branding_valid(branding jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $$
DECLARE k text; value text; max_len integer; image bytea;
BEGIN
 IF jsonb_typeof(branding) IS DISTINCT FROM 'object' OR branding-ARRAY['showName','name','ruc','phone','address','email','footer','logo']<>'{}'::jsonb THEN RETURN false; END IF;
 IF branding ? 'showName' AND jsonb_typeof(branding->'showName') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['name','ruc','phone','address','email','footer','logo'] LOOP
  IF NOT (branding ? k) THEN CONTINUE; END IF;
  IF jsonb_typeof(branding->k) IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  value:=branding->>k;
  max_len:=CASE k WHEN 'name' THEN 120 WHEN 'ruc' THEN 40 WHEN 'phone' THEN 50 WHEN 'address' THEN 180 WHEN 'email' THEN 120 WHEN 'footer' THEN 180 ELSE 131100 END;
  IF length(value)>max_len OR value ~ '[[:cntrl:]]' THEN RETURN false; END IF;
  IF k='logo' AND value<>'' THEN
   IF value !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN RETURN false; END IF;
   image:=decode(split_part(value,',',2),'base64');
   IF octet_length(image)>98304 OR replace(encode(image,'base64'),E'\n','')<>split_part(value,',',2) THEN RETURN false; END IF;
   IF NOT (CASE split_part(value,';',1) WHEN 'data:image/png' THEN substring(image from 1 for 8)=decode('89504e470d0a1a0a','hex')
     WHEN 'data:image/jpeg' THEN substring(image from 1 for 3)=decode('ffd8ff','hex')
     WHEN 'data:image/webp' THEN substring(image from 1 for 4)=convert_to('RIFF','UTF8') AND substring(image from 9 for 4)=convert_to('WEBP','UTF8')
     ELSE false END) THEN RETURN false; END IF;
  END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN data_exception THEN RETURN false;
END; $$;
REVOKE ALL ON FUNCTION public.app_thermal_branding_valid(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_thermal_branding_valid(jsonb) TO mattsystem_app;
ALTER TABLE public.app_thermal_print_settings ADD COLUMN IF NOT EXISTS branding jsonb NOT NULL DEFAULT '{}'::jsonb;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.app_thermal_print_settings'::regclass AND conname='thermal_print_branding_valid') THEN
  ALTER TABLE public.app_thermal_print_settings ADD CONSTRAINT thermal_print_branding_valid CHECK(public.app_thermal_branding_valid(branding));
 END IF;
END $$;

-- Add an optional, versioned settings extension to v2 operational backups.
-- Keep the existing fingerprint/table list intact for prior backups; exclude
-- survey replies, notice ledgers, user identifiers and addon entitlements.
CREATE OR REPLACE FUNCTION app_private.business_preferences_backup_extension(bid uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public,app_private AS $$
 SELECT jsonb_build_object('version',1,
  'automation',(SELECT jsonb_build_object('rules',s.rules,'daysBefore',s.days_before,'appointmentDays',s.appointment_days,'expenseLimit',s.expense_limit) FROM public.app_business_automation_settings s WHERE s.business_id=bid),
  'thermal',COALESCE((SELECT jsonb_agg(jsonb_build_object('documentKind',t.document_kind,'widthMm',t.width_mm,'marginMm',t.margin_mm,'template',t.template,'destination',t.destination,'branding',t.branding) ORDER BY t.document_kind) FROM public.app_thermal_print_settings t WHERE t.business_id=bid),'[]'::jsonb))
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
  IF jsonb_typeof(t) IS DISTINCT FROM 'object' OR NOT(t ?& ARRAY['documentKind','widthMm','marginMm','template','destination']) OR t-ARRAY['documentKind','widthMm','marginMm','template','destination','branding']<>'{}'::jsonb THEN RETURN false; END IF;
  IF jsonb_typeof(t->'documentKind') IS DISTINCT FROM 'string' OR t->>'documentKind' NOT IN ('sale','order') OR jsonb_typeof(t->'template') IS DISTINCT FROM 'string' OR t->>'template' NOT IN ('standard','compact','kitchen') OR (t->>'documentKind'='sale' AND t->>'template'='kitchen') THEN RETURN false; END IF;
  IF jsonb_typeof(t->'destination') IS DISTINCT FROM 'string' OR length(t->>'destination')>60 OR t->>'destination' ~ '[[:cntrl:]]' THEN RETURN false; END IF;
  IF t ? 'branding' AND public.app_thermal_branding_valid(t->'branding') IS NOT TRUE THEN RETURN false; END IF;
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
  INSERT INTO public.app_thermal_print_settings(business_id,document_kind,width_mm,margin_mm,template,destination,branding,updated_by)
  VALUES(bid,t->>'documentKind',(t->>'widthMm')::smallint,(t->>'marginMm')::smallint,t->>'template',t->>'destination',COALESCE(t->'branding','{}'::jsonb),actor);
 END LOOP;
END; $$;
REVOKE ALL ON FUNCTION app_private.restore_business_preferences_extension(uuid,jsonb,uuid) FROM PUBLIC,mattsystem_app;


INSERT INTO public.schema_migrations(version) VALUES ('20261226_thermal_ticket_branding') ON CONFLICT(version) DO NOTHING;
