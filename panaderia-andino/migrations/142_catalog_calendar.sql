-- Calendar overrides in Paraguay local time; vacations take precedence. No rows rewritten.
CREATE OR REPLACE FUNCTION public.app_catalog_schedule_valid(s jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE d jsonb; slot jsonb; i int:=0; a int; b int; spans int4range[]:=ARRAY[]::int4range[]; r int4range; existing int4range; n int:=0; ex jsonb; ex_day date; seen_dates date[]:=ARRAY[]::date[]; vacation jsonb; vacation_from date; vacation_to date;
BEGIN
 IF jsonb_typeof(s) IS DISTINCT FROM 'object' OR (s-ARRAY['enabled','days','exceptions','vacation'])<>'{}'::jsonb OR jsonb_typeof(s->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(s->'days') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(s->'days')<>7 THEN RETURN false; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(s->'days') LOOP
  IF jsonb_typeof(d) IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(d)>2 THEN RETURN false; END IF;
  FOR slot IN SELECT value FROM jsonb_array_elements(d) LOOP
   IF jsonb_typeof(slot) IS DISTINCT FROM 'object' OR (slot-ARRAY['open','close'])<>'{}'::jsonb OR jsonb_typeof(slot->'open') IS DISTINCT FROM 'string' OR jsonb_typeof(slot->'close') IS DISTINCT FROM 'string' OR slot->>'open' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR slot->>'close' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR slot->>'open'=slot->>'close' THEN RETURN false; END IF;
   a:=i*1440+extract(hour from (slot->>'open')::time)::int*60+extract(minute from (slot->>'open')::time)::int;
   b:=i*1440+extract(hour from (slot->>'close')::time)::int*60+extract(minute from (slot->>'close')::time)::int;
   IF b<a THEN b:=b+1440; END IF;
   r:=int4range(a,least(b,10080),'[)');
   FOREACH existing IN ARRAY spans LOOP IF existing && r THEN RETURN false; END IF; END LOOP;
   spans:=array_append(spans,r);
   IF b>10080 THEN
    r:=int4range(0,b-10080,'[)');
    FOREACH existing IN ARRAY spans LOOP IF existing && r THEN RETURN false; END IF; END LOOP;
    spans:=array_append(spans,r);
   END IF;
   n:=n+1;
  END LOOP;
  i:=i+1;
 END LOOP;
 IF s->>'enabled'='true' AND n=0 THEN RETURN false; END IF;
 IF s ? 'exceptions' THEN
  IF jsonb_typeof(s->'exceptions') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(s->'exceptions')>24 THEN RETURN false; END IF;
  FOR ex IN SELECT value FROM jsonb_array_elements(s->'exceptions') LOOP
   IF jsonb_typeof(ex) IS DISTINCT FROM 'object' OR (ex-ARRAY['date','slots'])<>'{}'::jsonb OR jsonb_typeof(ex->'date') IS DISTINCT FROM 'string' OR ex->>'date' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' OR jsonb_typeof(ex->'slots') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
   ex_day:=(ex->>'date')::date;
   IF ex_day=ANY(seen_dates) OR jsonb_array_length(ex->'slots')>2 THEN RETURN false; END IF;
   seen_dates:=array_append(seen_dates,ex_day);spans:=ARRAY[]::int4range[];
   FOR slot IN SELECT value FROM jsonb_array_elements(ex->'slots') LOOP
    IF jsonb_typeof(slot) IS DISTINCT FROM 'object' OR (slot-ARRAY['open','close'])<>'{}'::jsonb OR jsonb_typeof(slot->'open') IS DISTINCT FROM 'string' OR jsonb_typeof(slot->'close') IS DISTINCT FROM 'string' OR slot->>'open' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR slot->>'close' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN false; END IF;
    a:=extract(hour from (slot->>'open')::time)::int*60+extract(minute from (slot->>'open')::time)::int;
    b:=CASE WHEN slot->>'close'='00:00' THEN 1440 ELSE extract(hour from (slot->>'close')::time)::int*60+extract(minute from (slot->>'close')::time)::int END;
    IF b<=a THEN RETURN false; END IF;
    r:=int4range(a,b,'[)');
    FOREACH existing IN ARRAY spans LOOP IF existing && r THEN RETURN false; END IF; END LOOP;
    spans:=array_append(spans,r);
   END LOOP;
  END LOOP;
 END IF;
 IF s ? 'vacation' AND s->'vacation'<>'null'::jsonb THEN
  vacation:=s->'vacation';
  IF jsonb_typeof(vacation) IS DISTINCT FROM 'object' OR (vacation-ARRAY['from','to'])<>'{}'::jsonb OR jsonb_typeof(vacation->'from') IS DISTINCT FROM 'string' OR jsonb_typeof(vacation->'to') IS DISTINCT FROM 'string' OR vacation->>'from' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' OR vacation->>'to' !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
  vacation_from:=(vacation->>'from')::date;vacation_to:=(vacation->>'to')::date;
  IF vacation_to-vacation_from NOT BETWEEN 0 AND 365 THEN RETURN false; END IF;
 END IF;
 RETURN true;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN false;
END $function$;
REVOKE ALL ON FUNCTION public.app_catalog_schedule_valid(jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_catalog_schedule_day_spans(s jsonb,d date)
RETURNS tsmultirange LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE result tsmultirange:='{}'::tsmultirange; slots jsonb; slot jsonb; special boolean; starts timestamp; ends timestamp; vf date:=(s#>>'{vacation,from}')::date; vt date:=(s#>>'{vacation,to}')::date;
BEGIN
 IF d BETWEEN vf AND vt THEN RETURN result; END IF;
 SELECT e.value->'slots' INTO slots FROM jsonb_array_elements(coalesce(s->'exceptions','[]'::jsonb)) e(value) WHERE e.value->>'date'=to_char(d,'YYYY-MM-DD');
 special:=FOUND;
 IF NOT special AND s->>'enabled'='false' THEN RETURN tsmultirange(tsrange(d::timestamp,(d+1)::timestamp,'[)')); END IF;
 IF NOT special THEN
  slots:=s->'days'->(extract(isodow from d)::int-1);
  -- Carry an overnight weekly shift only if neither day has a calendar override.
  IF NOT coalesce((d-1) BETWEEN vf AND vt,false) AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(s->'exceptions','[]'::jsonb)) e(value) WHERE e.value->>'date'=to_char(d-1,'YYYY-MM-DD')) THEN
   FOR slot IN SELECT value FROM jsonb_array_elements(s->'days'->(extract(isodow from d-1)::int-1)) LOOP
    IF (slot->>'close')::time<(slot->>'open')::time AND slot->>'close'<>'00:00' THEN result:=result+tsmultirange(tsrange(d::timestamp,d+(slot->>'close')::time,'[)')); END IF;
   END LOOP;
  END IF;
 END IF;
 FOR slot IN SELECT value FROM jsonb_array_elements(slots) LOOP
  starts:=d+(slot->>'open')::time;ends:=d+(slot->>'close')::time;
  IF ends<=starts OR slot->>'close'='00:00' THEN ends:=(d+1)::timestamp; END IF;
  IF ends>starts THEN result:=result+tsmultirange(tsrange(starts,ends,'[)')); END IF;
 END LOOP;
 RETURN result;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_schedule_day_spans(jsonb,date) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_catalog_schedule_status(s jsonb, at_time timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE local_ts timestamp:=at_time AT TIME ZONE 'America/Asuncion'; local_day date; day_slots jsonb; slot jsonb; offset_day int; starts timestamp; ends timestamp; open_now boolean:=false; next_open timestamp; next_close timestamp; transition timestamp; spans_today tsmultirange; span_today tsrange; scan_day date; vf date; vt date; upcoming date; weekly_always boolean; minutes_open numeric; i int; cursor_ts timestamp;
BEGIN
 IF s IS NULL THEN RETURN jsonb_build_object('enabled',false,'open',true); END IF;
 IF public.app_catalog_schedule_valid(s) IS NOT TRUE THEN RETURN jsonb_build_object('enabled',true,'open',false); END IF;
 -- Keep the established weekly behavior for clients without calendar overrides.
 IF jsonb_array_length(coalesce(s->'exceptions','[]'::jsonb))>0 OR (s ? 'vacation' AND s->'vacation'<>'null'::jsonb) THEN
  vf:=(s#>>'{vacation,from}')::date;vt:=(s#>>'{vacation,to}')::date;
  SELECT coalesce(sum(CASE WHEN (x.value->>'close')::time>(x.value->>'open')::time THEN extract(epoch from ((x.value->>'close')::time-(x.value->>'open')::time))/60 ELSE 1440+extract(epoch from ((x.value->>'close')::time-(x.value->>'open')::time))/60 END),0)
    INTO minutes_open FROM jsonb_array_elements(s->'days') d(value) CROSS JOIN LATERAL jsonb_array_elements(d.value) x(value);
  weekly_always:=s->>'enabled'='false' OR minutes_open=10080;
  scan_day:=local_ts::date;spans_today:=public.app_catalog_schedule_day_spans(s,scan_day);
  open_now:=spans_today @> local_ts;cursor_ts:=local_ts;
  IF open_now THEN
   SELECT upper(r) INTO transition FROM unnest(spans_today) r WHERE r @> local_ts;
   IF transition<(scan_day+1)::timestamp THEN
    RETURN jsonb_build_object('enabled',true,'open',true,'nextChangeAt',transition AT TIME ZONE 'America/Asuncion','nextOpenAt',NULL,'serverTime',at_time);
   END IF;
   scan_day:=scan_day+1;cursor_ts:=scan_day::timestamp;
  END IF;
  FOR i IN 1..420 LOOP
   IF NOT open_now AND scan_day BETWEEN vf AND vt THEN scan_day:=vt+1;cursor_ts:=scan_day::timestamp;END IF;
   -- All-day weekly operation has no transition until the next special date.
   IF weekly_always AND open_now AND scan_day::timestamp=cursor_ts AND NOT coalesce(scan_day BETWEEN vf AND vt,false) THEN
    SELECT min(candidate) INTO upcoming FROM (
     SELECT (e.value->>'date')::date AS candidate FROM jsonb_array_elements(coalesce(s->'exceptions','[]'::jsonb)) e(value) WHERE (e.value->>'date')::date>=scan_day
     UNION ALL SELECT vf WHERE vf>=scan_day
     UNION ALL SELECT vt+1 WHERE vt>=scan_day-1
    ) q;
    IF upcoming IS NULL THEN RETURN jsonb_build_object('enabled',false,'open',true); END IF;
    scan_day:=upcoming;cursor_ts:=scan_day::timestamp;transition:=cursor_ts;
   END IF;
   spans_today:=public.app_catalog_schedule_day_spans(s,scan_day);
   IF open_now THEN
    SELECT upper(r) INTO next_close FROM unnest(spans_today) r WHERE r @> cursor_ts;
    IF next_close IS NULL THEN EXIT; END IF;
    transition:=next_close;
    IF transition<(scan_day+1)::timestamp THEN EXIT; END IF;
   ELSE
    SELECT min(lower(r)) INTO next_open FROM unnest(spans_today) r WHERE lower(r)>cursor_ts OR r @> cursor_ts;
    IF next_open IS NOT NULL THEN transition:=greatest(next_open,cursor_ts);next_open:=transition;EXIT; END IF;
   END IF;
   scan_day:=scan_day+1;cursor_ts:=scan_day::timestamp;
  END LOOP;
  RETURN jsonb_build_object('enabled',true,'open',open_now,'nextChangeAt',transition AT TIME ZONE 'America/Asuncion','nextOpenAt',next_open AT TIME ZONE 'America/Asuncion','serverTime',at_time);
 END IF;
 IF s->>'enabled'='false' THEN RETURN jsonb_build_object('enabled',false,'open',true); END IF;
 FOR offset_day IN -1..7 LOOP
  local_day:=local_ts::date+offset_day;
  day_slots:=s->'days'->(extract(isodow from local_day)::int-1);
  FOR slot IN SELECT value FROM jsonb_array_elements(day_slots) LOOP
   starts:=local_day+(slot->>'open')::time;ends:=local_day+(slot->>'close')::time;
   IF ends<starts THEN ends:=ends+interval '1 day'; END IF;
   IF starts<=local_ts AND local_ts<ends THEN open_now:=true;next_close:=least(next_close,ends); END IF;
   IF starts>local_ts THEN next_open:=least(next_open,starts); END IF;
  END LOOP;
 END LOOP;
 transition:=CASE WHEN open_now THEN next_close ELSE next_open END;
 RETURN jsonb_build_object('enabled',true,'open',open_now,'nextChangeAt',transition AT TIME ZONE 'America/Asuncion','nextOpenAt',next_open AT TIME ZONE 'America/Asuncion','serverTime',at_time);
END $function$;
REVOKE ALL ON FUNCTION public.app_catalog_schedule_status(jsonb,timestamptz) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text; orders_entitled boolean; display_entitled boolean; ids jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_permission_enabled(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF changes ? 'profile' AND NOT (changes->'profile' ? 'schedule') AND cfg.catalog_profile ? 'schedule' THEN changes:=jsonb_set(changes,'{profile,schedule}',cfg.catalog_profile->'schedule'); END IF;
  -- Keep appearance when a previously installed client saves the existing form.
  IF jsonb_typeof(changes->'profile')='object' AND NOT (changes->'profile' ? 'appearance') AND cfg.catalog_profile ? 'appearance' THEN changes:=jsonb_set(changes,'{profile,appearance}',cfg.catalog_profile->'appearance'); END IF;
  -- Preserve preferences on older clients and validate before accessing any arrays.
  IF jsonb_typeof(changes->'profile')='object' AND NOT (changes->'profile' ? 'ordering') AND cfg.catalog_profile ? 'ordering' THEN changes:=jsonb_set(changes,'{profile,ordering}',cfg.catalog_profile->'ordering'); END IF;
  -- Older installed clients must not erase exceptional dates when changing the weekly schedule.
  IF jsonb_typeof(changes#>'{profile,schedule}')='object' THEN
   IF NOT (changes#>'{profile,schedule}' ? 'exceptions') AND cfg.catalog_profile#>'{schedule,exceptions}' IS NOT NULL THEN changes:=jsonb_set(changes,'{profile,schedule,exceptions}',cfg.catalog_profile#>'{schedule,exceptions}'); END IF;
   IF NOT (changes#>'{profile,schedule}' ? 'vacation') AND cfg.catalog_profile#>'{schedule,vacation}' IS NOT NULL THEN changes:=jsonb_set(changes,'{profile,schedule,vacation}',cfg.catalog_profile#>'{schedule,vacation}'); END IF;
  END IF;
  IF changes ? 'profile' AND public.app_catalog_profile_valid(changes->'profile',changes->>'whatsapp') IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF jsonb_typeof(changes->'deliveryFee') IS DISTINCT FROM 'number' OR coalesce(changes->>'deliveryFee','') !~ '^[0-9]{1,7}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (changes->>'deliveryFee')::numeric>1000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF jsonb_typeof(changes->'whatsapp') IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$'
   OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean'
   OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 orders_entitled:=public.app_catalog_intake_entitled(bid,sys) IS TRUE;
 display_entitled:=public.app_availability_media_entitled(bid,sys) IS TRUE;
 IF orders_entitled THEN
  result:=public.app_catalog_order_settings(bid,sys,changes);
  IF result ? 'error' THEN RETURN result; END IF;
 ELSE
  IF NOT display_entitled THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  IF changes IS NOT NULL THEN
   IF changes#>>'{profile,salesMode}' IS NULL OR changes#>>'{profile,salesMode}' NOT IN ('browse','whatsapp') OR jsonb_typeof(changes->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'dailyLimit') IS DISTINCT FROM 'number' OR coalesce(changes->>'dailyLimit','') !~ '^[0-9]{1,3}$' OR jsonb_typeof(changes->'productIds') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF (changes->>'dailyLimit')::int NOT BETWEEN 1 AND 200 OR jsonb_array_length(changes->'productIds')>500 THEN RETURN jsonb_build_object('error','invalid'); END IF;
   SELECT coalesce(jsonb_agg(DISTINCT x),'[]'::jsonb) INTO ids FROM jsonb_array_elements_text(changes->'productIds') x;
   IF jsonb_array_length(ids)<>jsonb_array_length(changes->'productIds') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(ids) x WHERE NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id::text=x AND p.active)) THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF (changes->>'enabled')::boolean AND jsonb_array_length(ids)=0 THEN RETURN jsonb_build_object('error','invalid'); END IF;
   UPDATE public.app_business_config SET catalog_orders_enabled=(changes->>'enabled')::boolean,catalog_daily_limit=(changes->>'dailyLimit')::int,catalog_product_ids=ids,updated_at=now(),updated_by=public.app_context_user_id() WHERE business_id=bid RETURNING * INTO cfg;
  END IF;
  result:=jsonb_build_object('enabled',coalesce(cfg.catalog_orders_enabled,false) AND coalesce((coalesce(changes->'profile',cfg.catalog_profile)->>'salesMode') IN ('browse','whatsapp'),false),
   'dailyLimit',coalesce(cfg.catalog_daily_limit,30),'available',true,'accepting',false,'productIds',coalesce(cfg.catalog_product_ids,'[]'::jsonb),
   'products',public.app_catalog_display_products(bid,NULL,false));
 END IF;
 IF changes IS NOT NULL THEN
  UPDATE public.app_business_config SET catalog_whatsapp=changes->>'whatsapp',catalog_pickup=(changes->>'pickup')::boolean,catalog_delivery=(changes->>'delivery')::boolean,catalog_delivery_fee=(changes->>'deliveryFee')::numeric,catalog_profile=CASE WHEN changes ? 'profile' THEN changes->'profile' ELSE catalog_profile END WHERE business_id=bid RETURNING * INTO cfg;
  IF cfg.catalog_orders_enabled AND cfg.catalog_slug IS NULL THEN
   SELECT trim(both '-' from left(regexp_replace(translate(lower(b.name),'áàäâãéèëêíìïîóòöôõúùüûñç','aaaaaeeeeiiiiooooouuuunc'),'[^a-z0-9]+','-','g'),64)) INTO base FROM public.businesses b WHERE b.id=bid;
   base:=coalesce(nullif(base,''),'negocio');
   FOR n IN 1..100 LOOP
    candidate:=base||CASE WHEN n=1 THEN '' ELSE '-'||n::text END;
    BEGIN
     UPDATE public.app_business_config SET catalog_slug=candidate WHERE business_id=bid AND catalog_slug IS NULL RETURNING catalog_slug INTO new_slug;
     IF new_slug IS NOT NULL THEN EXIT; END IF;
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
   END LOOP;
   IF new_slug IS NULL THEN RAISE EXCEPTION 'No unique catalog slug available'; END IF;
   cfg.catalog_slug:=new_slug;
  END IF;
 END IF;
 RETURN result||jsonb_build_object('ordersAvailable',orders_entitled,'available',orders_entitled OR display_entitled,'accepting',public.app_catalog_display_published(cfg,sys) IS TRUE,'slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee,'profile',cfg.catalog_profile,'scheduleOpen',(public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',clock_timestamp())->>'open')::boolean,'imageLimit',public.app_catalog_image_limit(bid,sys),'imageCount',(SELECT count(*) FROM public.app_catalog_media m WHERE m.business_id=bid AND m.asset_key<>'cover' AND m.image IS NOT NULL),'mediaBytes',(SELECT coalesce(sum(octet_length(m.image)),0) FROM public.app_catalog_media m WHERE m.business_id=bid),'media',coalesce((SELECT jsonb_agg(jsonb_build_object('key',m.asset_key,'description',m.description,'promotion',m.promotion,'featured',m.featured,'hasImage',m.image IS NOT NULL) ORDER BY m.asset_key) FROM public.app_catalog_media m WHERE m.business_id=bid),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_named_settings(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_named_settings(uuid,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('142_catalog_calendar') ON CONFLICT DO NOTHING;
