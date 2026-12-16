-- Service requests are not sales, stock movements, or financial records.
CREATE TABLE IF NOT EXISTS public.app_catalog_service_settings(
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 appointments boolean NOT NULL DEFAULT false,
 quotes boolean NOT NULL DEFAULT false,
 duration_minutes integer NOT NULL DEFAULT 30 CHECK(duration_minutes BETWEEN 15 AND 240 AND duration_minutes%15=0),
 days integer[] NOT NULL DEFAULT ARRAY[1,2,3,4,5,6],
 opens time NOT NULL DEFAULT '08:00',
 closes time NOT NULL DEFAULT '18:00',
 CHECK(closes>opens)
);
CREATE TABLE IF NOT EXISTS public.app_catalog_service_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('appointment','quote')),
 product_id uuid NOT NULL,
 product_name text NOT NULL,
 customer_name text NOT NULL,
 phone text NOT NULL,
 detail text NOT NULL DEFAULT '',
 desired_at timestamptz,
 duration_minutes integer,
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','quoted','rejected','cancelled','completed')),
 amount integer CHECK(amount BETWEEN 1 AND 1000000000),
 staff_note text NOT NULL DEFAULT '',
 payload_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(business_id,request_id),
 CHECK((kind='appointment' AND desired_at IS NOT NULL AND duration_minutes BETWEEN 15 AND 240 AND amount IS NULL AND status<>'quoted') OR (kind='quote' AND desired_at IS NULL AND duration_minutes IS NULL AND status<>'confirmed'))
);
CREATE INDEX IF NOT EXISTS app_catalog_service_requests_recent ON public.app_catalog_service_requests(business_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_catalog_service_requests_appointments ON public.app_catalog_service_requests(business_id,desired_at) WHERE kind='appointment' AND status='confirmed';
ALTER TABLE public.app_catalog_service_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_service_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_service_settings,public.app_catalog_service_requests FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_service_industry(i text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','public'
AS $f$ SELECT coalesce(i IN ('barberias_peluquerias','centros_estetica','talleres_mecanicos','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','comercios_generales'),false) $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_service_settings_json(s public.app_catalog_service_settings) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path TO 'pg_catalog','public'
AS $f$ SELECT jsonb_build_object('appointments',coalesce(s.appointments,false),'quotes',coalesce(s.quotes,false),'durationMinutes',coalesce(s.duration_minutes,30),'days',coalesce(s.days,ARRAY[1,2,3,4,5,6]),'opens',left(coalesce(s.opens,'08:00'::time)::text,5),'closes',left(coalesce(s.closes,'18:00'::time)::text,5)) $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_service_slot_valid(s public.app_catalog_service_settings, profile jsonb, at_time timestamptz) RETURNS boolean
LANGUAGE plpgsql STABLE SET search_path TO 'pg_catalog','public'
AS $f$
DECLARE local_time timestamp; finish_at timestamptz; offset_minutes numeric;
BEGIN
 IF s.appointments IS NOT TRUE OR at_time IS NULL OR at_time<=now() OR at_time>now()+interval '90 days' THEN RETURN false; END IF;
 local_time:=at_time AT TIME ZONE 'America/Asuncion';finish_at:=at_time+make_interval(mins=>s.duration_minutes);
 IF NOT extract(isodow from local_time)::integer=ANY(s.days) OR local_time::time<s.opens OR (finish_at AT TIME ZONE 'America/Asuncion')::date<>local_time::date OR (finish_at AT TIME ZONE 'America/Asuncion')::time>s.closes THEN RETURN false; END IF;
 offset_minutes:=extract(epoch FROM (local_time::time-s.opens))/60;
 IF mod(offset_minutes,s.duration_minutes)<>0 THEN RETURN false; END IF;
 IF public.app_catalog_schedule_status(profile->'schedule',at_time)->>'open' IS DISTINCT FROM 'true' OR public.app_catalog_schedule_status(profile->'schedule',finish_at-interval '1 minute')->>'open' IS DISTINCT FROM 'true' THEN RETURN false; END IF;
 RETURN true;
END $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_service_submit(bid uuid, sys text, input jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; s public.app_catalog_service_settings%ROWTYPE; prior public.app_catalog_service_requests%ROWTYPE;
 rid uuid; pid uuid; k text; n text; ph text; info text; pname text; dt timestamptz; reqhash text;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF jsonb_typeof(input) IS DISTINCT FROM 'object' OR octet_length(input::text)>6000 OR (input-ARRAY['businessId','requestId','productId','kind','name','phone','detail','date','time'])<>'{}'::jsonb OR input->>'businessId' IS DISTINCT FROM bid::text THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM unnest(ARRAY['businessId','requestId','productId','kind','name','phone','detail']) AS fields(field_name) WHERE jsonb_typeof(input->fields.field_name) IS DISTINCT FROM 'string') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF coalesce(input->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR coalesce(input->>'productId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 rid:=(input->>'requestId')::uuid;pid:=(input->>'productId')::uuid;k:=input->>'kind';n:=btrim(input->>'name');ph:=input->>'phone';info:=btrim(input->>'detail');
 IF k IS NULL OR k NOT IN ('appointment','quote') OR n IS NULL OR length(n) NOT BETWEEN 2 AND 100 OR ph IS NULL OR ph !~ '^\+?[0-9]{8,15}$' OR info IS NULL OR length(info)>500 OR n ~ '[[:cntrl:]]' OR info ~ '[[:cntrl:]]' OR (k='quote' AND (length(info)<5 OR input ? 'date' OR input ? 'time')) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 reqhash:=md5(input::text);
 -- Serialize submissions and confirmations for the business. Retries return the original request.
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO prior FROM public.app_catalog_service_requests WHERE business_id=bid AND request_id=rid;
 IF FOUND THEN
  IF prior.payload_hash<>reqhash THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('ok',true,'duplicate',true,'requestId',rid,'status',prior.status);
 END IF;
 SELECT * INTO s FROM public.app_catalog_service_settings WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_service_industry(cfg.industry_key) IS NOT TRUE OR public.app_catalog_display_published(cfg,sys) IS NOT TRUE OR (k='appointment' AND NOT s.appointments) OR (k='quote' AND NOT s.quotes) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',now())->>'open' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','closed'); END IF;
 IF NOT (coalesce(cfg.catalog_product_ids,'[]'::jsonb) ? pid::text) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT left(name,100) INTO pname FROM public.app_products WHERE business_id=bid AND id=pid AND active;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF (SELECT count(*) FROM public.app_catalog_service_requests WHERE business_id=bid AND created_at>now()-interval '1 day')>=200 OR (SELECT count(*) FROM public.app_catalog_service_requests WHERE business_id=bid AND phone=ph AND created_at>now()-interval '1 day')>=8 THEN RETURN jsonb_build_object('error','rate_limited'); END IF;
 IF k='appointment' THEN
  IF jsonb_typeof(input->'date') IS DISTINCT FROM 'string' OR jsonb_typeof(input->'time') IS DISTINCT FROM 'string' OR coalesce(input->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce(input->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  dt:=((input->>'date')::date+(input->>'time')::time) AT TIME ZONE 'America/Asuncion';
  IF public.app_catalog_service_slot_valid(s,cfg.catalog_profile,dt) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid_slot'); END IF;
  IF EXISTS(SELECT 1 FROM public.app_catalog_service_requests x WHERE x.business_id=bid AND x.kind='appointment' AND x.status='confirmed' AND x.desired_at < dt+make_interval(mins=>s.duration_minutes) AND x.desired_at+make_interval(mins=>x.duration_minutes)>dt) THEN RETURN jsonb_build_object('error','slot_taken'); END IF;
 END IF;
 INSERT INTO public.app_catalog_service_requests(business_id,request_id,kind,product_id,product_name,customer_name,phone,detail,desired_at,duration_minutes,payload_hash)
 VALUES(bid,rid,k,pid,pname,n,ph,info,dt,CASE WHEN k='appointment' THEN s.duration_minutes ELSE NULL END,reqhash);
 RETURN jsonb_build_object('ok',true,'duplicate',false,'requestId',rid,'status','pending');
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN jsonb_build_object('error','invalid');
END $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_service_owner(bid uuid, sys text, input jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; s public.app_catalog_service_settings%ROWTYPE; r public.app_catalog_service_requests%ROWTYPE; live jsonb;
 action text; v jsonb; target text; note text; a integer; d integer[]; op time; cl time; dur integer; rows jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 live:=public.app_catalog_named_settings(bid,sys,NULL);
 IF live IS NULL OR live ? 'error' OR live->>'available' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_service_industry(cfg.industry_key) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO s FROM public.app_catalog_service_settings WHERE business_id=bid FOR UPDATE;
 IF input IS NOT NULL THEN
  IF jsonb_typeof(input) IS DISTINCT FROM 'object' OR octet_length(input::text)>10000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  action:=input->>'action';
  IF action='settings' THEN
   v:=input->'settings';
   IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR (v-ARRAY['appointments','quotes','durationMinutes','days','opens','closes'])<>'{}'::jsonb OR jsonb_typeof(v->'appointments') IS DISTINCT FROM 'boolean' OR jsonb_typeof(v->'quotes') IS DISTINCT FROM 'boolean' OR jsonb_typeof(v->'days') IS DISTINCT FROM 'array' OR coalesce(v->>'durationMinutes','') !~ '^[0-9]{2,3}$' OR coalesce(v->>'opens','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR coalesce(v->>'closes','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF jsonb_array_length(v->'days')>7 OR EXISTS(SELECT 1 FROM jsonb_array_elements(v->'days') x WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'number' OR x.value#>>'{}' !~ '^[1-7]$') THEN RETURN jsonb_build_object('error','invalid'); END IF;
   SELECT coalesce(array_agg(DISTINCT value::integer ORDER BY value::integer),ARRAY[]::integer[]) INTO d FROM jsonb_array_elements_text(v->'days');
   dur:=(v->>'durationMinutes')::integer;op:=(v->>'opens')::time;cl:=(v->>'closes')::time;
   IF cardinality(d)<>jsonb_array_length(v->'days') OR (v->>'appointments')::boolean AND cardinality(d)=0 OR dur NOT BETWEEN 15 AND 240 OR dur%15<>0 OR extract(epoch FROM (cl-op))/60<dur THEN RETURN jsonb_build_object('error','invalid'); END IF;
   INSERT INTO public.app_catalog_service_settings(business_id,appointments,quotes,duration_minutes,days,opens,closes)
   VALUES(bid,(v->>'appointments')::boolean,(v->>'quotes')::boolean,dur,d,op,cl)
   ON CONFLICT(business_id) DO UPDATE SET appointments=excluded.appointments,quotes=excluded.quotes,duration_minutes=excluded.duration_minutes,days=excluded.days,opens=excluded.opens,closes=excluded.closes RETURNING * INTO s;
  ELSIF action='update' THEN
   IF coalesce(input->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
   SELECT * INTO r FROM public.app_catalog_service_requests WHERE business_id=bid AND id=(input->>'id')::uuid FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
   target:=input->>'status';note:=coalesce(input->>'note','');a:=NULL;
   IF length(note)>500 OR note ~ '[[:cntrl:]]' OR target IS NULL THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF target=r.status THEN RETURN jsonb_build_object('ok',true,'unchanged',true); END IF;
   IF NOT ((r.status='pending' AND target IN ('rejected','cancelled')) OR (r.kind='appointment' AND r.status='pending' AND target='confirmed') OR (r.kind='quote' AND r.status='pending' AND target='quoted') OR (r.status IN ('confirmed','quoted') AND target IN ('completed','cancelled'))) THEN RETURN jsonb_build_object('error','conflict'); END IF;
   IF target='confirmed' THEN
    IF r.desired_at<=now() OR EXISTS(SELECT 1 FROM public.app_catalog_service_requests x WHERE x.business_id=bid AND x.id<>r.id AND x.kind='appointment' AND x.status='confirmed' AND x.desired_at<r.desired_at+make_interval(mins=>r.duration_minutes) AND x.desired_at+make_interval(mins=>x.duration_minutes)>r.desired_at) THEN RETURN jsonb_build_object('error','slot_taken'); END IF;
   END IF;
   IF target='quoted' THEN
    IF coalesce(input->>'amount','') !~ '^[0-9]{1,10}$' OR (input->>'amount')::numeric NOT BETWEEN 1 AND 1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;a:=(input->>'amount')::integer;
   END IF;
   UPDATE public.app_catalog_service_requests SET status=target,staff_note=note,amount=coalesce(a,amount),updated_at=now() WHERE business_id=bid AND id=r.id;
  ELSE RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC),'[]'::jsonb) INTO rows FROM (SELECT id,kind,product_name,customer_name,phone,detail,desired_at,duration_minutes,status,amount,staff_note,created_at,updated_at FROM public.app_catalog_service_requests WHERE business_id=bid ORDER BY created_at DESC LIMIT 100) x;
 RETURN jsonb_build_object('settings',public.app_catalog_service_settings_json(s),'requests',rows);
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation OR numeric_value_out_of_range THEN RETURN jsonb_build_object('error','invalid');
END $f$;

REVOKE ALL ON FUNCTION public.app_catalog_service_industry(text),public.app_catalog_service_settings_json(public.app_catalog_service_settings),public.app_catalog_service_slot_valid(public.app_catalog_service_settings,jsonb,timestamptz),public.app_catalog_service_submit(uuid,text,jsonb),public.app_catalog_service_owner(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_service_submit(uuid,text,jsonb),public.app_catalog_service_owner(uuid,text,jsonb) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text, sys text, part text, by_id boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE cfg public.app_business_config%ROWTYPE; b public.businesses%ROWTYPE; logo text; color text; products jsonb; profile jsonb; live_menu boolean:=false; orders_entitled boolean:=false; schedule_status jsonb; quote_at timestamptz:=clock_timestamp();
BEGIN
 IF part IS NULL OR part NOT IN ('page','data','logo') OR key IS NULL OR length(key)>80 THEN RETURN NULL; END IF;
 IF by_id IS TRUE THEN
  IF key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE business_id=key::uuid;
 ELSE
  IF key !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE catalog_slug=key;
 END IF;
 IF NOT FOUND OR public.app_catalog_display_published(cfg,sys) IS NOT TRUE THEN RETURN NULL; END IF;
 orders_entitled:=public.app_catalog_intake_entitled(cfg.business_id,sys) IS TRUE;
 SELECT * INTO b FROM public.businesses WHERE id=cfg.business_id AND active;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT st.data#>>'{business,logo}',st.data#>>'{business,brandColor}' INTO logo,color FROM public.app_state st WHERE st.business_id=b.id;
 IF logo IS NULL OR length(logo)>1398150 OR logo !~ '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$' THEN logo:=NULL; END IF;
 -- A per-storefront override does not alter the business identity or documents.
 IF EXISTS(SELECT 1 FROM public.app_catalog_branding cb WHERE cb.business_id=b.id) THEN
  SELECT cb.image INTO logo FROM public.app_catalog_branding cb WHERE cb.business_id=b.id;
 END IF;
 IF part='logo' THEN RETURN jsonb_build_object('logo',logo); END IF;
 profile:=jsonb_build_object('id',b.id,'name',left(b.name,140),'address',left(coalesce(b.address,''),200),'phone',left(coalesce(b.phone,''),60),'slug',cfg.catalog_slug,'hasLogo',logo IS NOT NULL,'color',CASE WHEN color IN ('#176b65','#24496b','#633d83','#8b4726','#414b56') THEN color ELSE '#176b65' END,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee);
 IF cfg.catalog_profile IS NOT NULL THEN
  -- Optional storefront fields are backward compatible and only explicitly published.
  profile:=profile||jsonb_strip_nulls(jsonb_build_object('mapUrl',cfg.catalog_profile->'mapUrl','sections',cfg.catalog_profile->'sections','template',cfg.catalog_profile->'template','layout',cfg.catalog_profile->'layout','salesMode',cfg.catalog_profile->'salesMode','showPrices',cfg.catalog_profile->'showPrices','showStock',cfg.catalog_profile->'showStock','about',cfg.catalog_profile->'about','branchesInfo',cfg.catalog_profile->'branchesInfo','faq',cfg.catalog_profile->'faq','appearance',cfg.catalog_profile->'appearance'));
  profile:=profile||jsonb_build_object('address',cfg.catalog_profile->>'address','phone','','city',cfg.catalog_profile->>'city',
   'headline',cfg.catalog_profile->>'headline','description',cfg.catalog_profile->>'description','hours',cfg.catalog_profile->>'hours',
   'deliveryInfo',cfg.catalog_profile->>'deliveryInfo','instagram',cfg.catalog_profile->>'instagram',
   'latitude',cfg.catalog_profile->'latitude','longitude',cfg.catalog_profile->'longitude',
   'color',CASE WHEN (cfg.catalog_profile->>'color') ~ '^#[0-9A-Fa-f]{6}$' THEN cfg.catalog_profile->>'color' ELSE profile->>'color' END,
   'contacts',coalesce((SELECT jsonb_agg(jsonb_build_object('label',x.value->>'label','number',x.value->>'number') ORDER BY x.ordinality) FROM jsonb_array_elements(cfg.catalog_profile->'contacts') WITH ORDINALITY x(value,ordinality) WHERE x.value->>'number'<>cfg.catalog_whatsapp),'[]'::jsonb));
 END IF;
 -- A previously selected template always wins. New/legacy food catalogs
 -- without a selection receive their corresponding ready-to-use food design.
 IF (profile->>'template') IS NULL AND cfg.industry_key IN ('restaurantes','cafeterias_bares','panaderias','carnicerias_pollerias','fruterias_verdulerias') THEN
  profile:=profile||jsonb_build_object('template',CASE cfg.industry_key WHEN 'restaurantes' THEN 'restaurant' WHEN 'cafeterias_bares' THEN 'cafe' WHEN 'panaderias' THEN 'bakery' WHEN 'carnicerias_pollerias' THEN 'butcher' WHEN 'fruterias_verdulerias' THEN 'fresh' END);
 END IF;
 profile:=profile||coalesce((SELECT jsonb_build_object('hasCover',m.image IS NOT NULL,'coverDescription',m.description,'promotion',m.promotion) FROM public.app_catalog_media m WHERE m.business_id=b.id AND m.asset_key='cover'),'{"hasCover":false,"coverDescription":"","promotion":""}'::jsonb);
 IF jsonb_typeof(profile->'sections')='array' THEN
  IF NOT (profile->'sections' ? 'location') THEN profile:=profile-ARRAY['address','city','latitude','longitude','mapUrl']; END IF;
  IF NOT (profile->'sections' ? 'hours') THEN profile:=profile-'hours'; END IF;
  IF NOT (profile->'sections' ? 'about') THEN profile:=profile-'about'; END IF;
  IF NOT (profile->'sections' ? 'branches') THEN profile:=profile-'branchesInfo'; END IF;
  IF NOT (profile->'sections' ? 'faq') THEN profile:=profile-'faq'; END IF;
  IF NOT (profile->'sections' ? 'social') THEN profile:=profile-'instagram'; END IF;
  IF NOT (profile->'sections' ? 'delivery') THEN profile:=profile-'deliveryInfo'; END IF;
  IF NOT (profile->'sections' ? 'contact') THEN profile:=profile-'contacts'; END IF;
 END IF;
 schedule_status:=public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',quote_at);
 IF schedule_status->>'open'='false' THEN RETURN jsonb_build_object('business',jsonb_build_object('id',b.id,'name',left(b.name,140),'slug',cfg.catalog_slug,'color',profile->>'color','hasLogo',logo IS NOT NULL)||jsonb_strip_nulls(jsonb_build_object('appearance',profile->'appearance')),'acceptingOrders',false,'schedule',schedule_status,'products','[]'::jsonb); END IF;
 SELECT public.app_catalog_gastronomy_allowed(b.id) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config mc WHERE mc.business_id=b.id AND mc.live_type='gastronomic') INTO live_menu;
 IF live_menu AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN profile:=profile||jsonb_build_object('menuType','gastronomic'); END IF;
 -- GPS is permitted only in the public ordering flow; inactive draft prices remain private.
 IF cfg.catalog_delivery AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN
  profile:=profile||jsonb_build_object('gpsDelivery',true);
  IF cfg.catalog_profile->>'deliveryTariffActive' IS DISTINCT FROM 'true' AND cfg.catalog_profile#>>'{deliveryTariffDraft,mode}' IN ('fixed','distance','manual') THEN
   profile:=profile||jsonb_build_object('deliveryPricingPending',true);
  END IF;
  IF jsonb_typeof(cfg.catalog_profile->'latitude')='number' AND jsonb_typeof(cfg.catalog_profile->'longitude')='number' AND (NOT (cfg.catalog_profile ? 'sections') OR cfg.catalog_profile->'sections' ? 'location') THEN
   profile:=profile||jsonb_build_object('deliveryOrigin',jsonb_build_object('latitude',cfg.catalog_profile->'latitude','longitude',cfg.catalog_profile->'longitude'));
  END IF;
 END IF;
 -- Published tariffs are public price rules. Never project private drafts.
 IF cfg.catalog_delivery AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' AND cfg.catalog_profile->>'deliveryTariffActive'='true' THEN
  profile:=profile||jsonb_build_object('deliveryTariff',cfg.catalog_profile->'deliveryTariffDraft');
  -- Distance mode is only allowed with an explicitly visible public store location.
  IF cfg.catalog_profile#>>'{deliveryTariffDraft,mode}'='distance' AND (NOT (cfg.catalog_profile ? 'sections') OR cfg.catalog_profile->'sections' ? 'location') THEN
   profile:=profile||jsonb_build_object('deliveryOrigin',jsonb_build_object('latitude',cfg.catalog_profile->'latitude','longitude',cfg.catalog_profile->'longitude'));
  END IF;
 END IF;
 IF part='data' AND NOT orders_entitled THEN
  products:=public.app_catalog_display_products(b.id,cfg.catalog_product_ids,profile->>'showPrices'='false');
 ELSIF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description',coalesce(cm.description,''),'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,'price',CASE WHEN profile->>'showPrices'='false' AND coalesce(profile->>'salesMode','orders')<>'orders' THEN NULL ELSE p.sale_price END,'available',p.catalog_available AND (p.stock_mode='unlimited' OR coalesce(i.stock,0)>0),'orderLimit',public.app_product_order_limit(p.stock_mode,p.catalog_available,i.stock,p.catalog_max_per_order),'stockMode',p.stock_mode)||CASE WHEN live_menu AND coalesce(profile->>'salesMode','orders')='orders' AND md.published_spec IS NOT NULL THEN jsonb_build_object('menuSpec',md.published_spec) ELSE '{}'::jsonb END ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
  LEFT JOIN public.app_catalog_menu_drafts md ON live_menu AND md.business_id=p.business_id AND md.product_id=p.id
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 IF part='data' AND products IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(CASE WHEN q.offer ? 'promotionId' THEN x.product||q.offer ELSE x.product END || CASE WHEN orders_entitled AND public.app_catalog_food_promotions_allowed(b.id) IS TRUE AND coalesce(profile->>'salesMode','orders')='orders' AND jsonb_typeof(x.product->'price')='number' AND NOT (x.product ? 'menuSpec') THEN jsonb_build_object('multibuy',public.app_catalog_multibuy_offer(b.id,(x.product->>'id')::uuid,(x.product->>'price')::numeric,quote_at)) ELSE '{}'::jsonb END ORDER BY x.ord),'[]'::jsonb) INTO products
  FROM jsonb_array_elements(products) WITH ORDINALITY x(product,ord)
  CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(x.product->'price')='number' AND NOT (x.product ? 'menuSpec') THEN public.app_catalog_discount_quote(b.id,(x.product->>'id')::uuid,(x.product->>'price')::numeric,quote_at) ELSE '{}'::jsonb END AS offer) q;
 END IF;
 IF part='data' AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN
  products:=coalesce(products,'[]'::jsonb)||public.app_catalog_public_combos(b.id,quote_at);
 END IF;
 -- Expose ordering only for products/categories already included in the public result.
 -- Do not project unpublished IDs, categories, or any other private settings.
 IF part='data' AND jsonb_typeof(cfg.catalog_profile->'ordering')='object' THEN
  profile:=profile||jsonb_build_object('ordering',jsonb_build_object(
   'mode',cfg.catalog_profile#>>'{ordering,mode}',
   'featuredFirst',cfg.catalog_profile#>'{ordering,featuredFirst}',
   'products',coalesce((SELECT jsonb_agg(x.value ORDER BY x.ord) FROM jsonb_array_elements_text(cfg.catalog_profile#>'{ordering,products}') WITH ORDINALITY AS x(value,ord) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(products,'[]'::jsonb)) AS y(product) WHERE y.product->>'id'=x.value)),'[]'::jsonb),
   'categories',coalesce((SELECT jsonb_agg(x.value ORDER BY x.ord) FROM jsonb_array_elements_text(cfg.catalog_profile#>'{ordering,categories}') WITH ORDINALITY AS x(value,ord) WHERE EXISTS(SELECT 1 FROM jsonb_array_elements(coalesce(products,'[]'::jsonb)) AS y(product) WHERE btrim(coalesce(y.product->>'category',''))=x.value)),'[]'::jsonb)));
 END IF;
 IF cfg.catalog_profile ? 'variantGroups' THEN profile:=profile||jsonb_build_object('variantGroups',public.app_catalog_public_variants(cfg.catalog_profile->'variantGroups',coalesce(products,'[]'::jsonb))); END IF;
 IF public.app_catalog_service_industry(cfg.industry_key) IS TRUE THEN
  profile:=profile||coalesce((SELECT jsonb_build_object('serviceIntake',public.app_catalog_service_settings_json(s)) FROM public.app_catalog_service_settings s WHERE s.business_id=cfg.business_id AND (s.appointments OR s.quotes)),'{}'::jsonb);
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $function$;

INSERT INTO public.schema_migrations(version) VALUES('180_catalog_services_intake') ON CONFLICT DO NOTHING;
