-- Weekly opening hours. No scheduled compute required.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_schedule_valid(s jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE d jsonb; slot jsonb; i int:=0; a int; b int; spans int4range[]:=ARRAY[]::int4range[]; r int4range; existing int4range; n int:=0;
BEGIN
 IF jsonb_typeof(s) IS DISTINCT FROM 'object' OR (s-ARRAY['enabled','days'])<>'{}'::jsonb OR jsonb_typeof(s->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(s->'days') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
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
 RETURN NOT (s->>'enabled'='true' AND n=0);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_schedule_status(s jsonb,at_time timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $f$
DECLARE local_ts timestamp:=at_time AT TIME ZONE 'America/Asuncion'; local_day date; day_slots jsonb; slot jsonb; offset_day int; starts timestamp; ends timestamp; open_now boolean:=false; next_open timestamp; next_close timestamp; transition timestamp;
BEGIN
 IF s IS NULL THEN RETURN jsonb_build_object('enabled',false,'open',true); END IF;
 IF public.app_catalog_schedule_valid(s) IS NOT TRUE THEN RETURN jsonb_build_object('enabled',true,'open',false); END IF;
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
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_schedule_valid(jsonb),public.app_catalog_schedule_status(jsonb,timestamptz) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_profile_valid(p jsonb,primary_phone text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE key text; lim int; item jsonb; seen text[]:=ARRAY[]::text[]; num text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>12000 THEN RETURN false; END IF;
 IF (p-ARRAY['headline','description','hours','address','city','deliveryInfo','instagram','color','latitude','longitude','contacts','mapUrl','sections','template','layout','salesMode','showPrices','showStock','about','branchesInfo','faq','schedule'])<>'{}'::jsonb THEN RETURN false; END IF;
 FOR key,lim IN SELECT * FROM (VALUES ('headline',100),('description',400),('hours',180),('address',200),('city',100),('deliveryInfo',300),('instagram',30),('color',7)) AS limits(k,n) LOOP
  IF jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR char_length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]' THEN RETURN false; END IF;
 END LOOP;
 IF (p->>'instagram') !~ '^([A-Za-z0-9_.]{1,30})?$' OR (p->>'color') NOT IN ('','#176b65','#24496b','#633d83','#8b4726','#414b56','#18181b','#9d174d') THEN RETURN false; END IF;
 IF (p->'latitude')='null'::jsonb AND (p->'longitude')='null'::jsonb THEN NULL;
 ELSIF jsonb_typeof(p->'latitude')='number' AND jsonb_typeof(p->'longitude')='number' THEN
  IF (p->>'latitude')::numeric NOT BETWEEN -90 AND 90 OR (p->>'longitude')::numeric NOT BETWEEN -180 AND 180 THEN RETURN false; END IF;
 ELSE RETURN false; END IF;
 IF jsonb_typeof(p->'contacts') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(p->'contacts')>4 OR (jsonb_array_length(p->'contacts')>0 AND coalesce(primary_phone,'')='') THEN RETURN false; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p->'contacts') LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['label','number'])<>'{}'::jsonb OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'number') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  num:=item->>'number';
  IF char_length(btrim(item->>'label')) NOT BETWEEN 1 AND 40 OR (item->>'label') ~ '[[:cntrl:]]' OR num !~ '^[1-9][0-9]{7,14}$' OR num=primary_phone OR num=ANY(seen) THEN RETURN false; END IF;
  seen:=array_append(seen,num);
 END LOOP;
 IF p ? 'mapUrl' THEN
  IF jsonb_typeof(p->'mapUrl') IS DISTINCT FROM 'string' OR length(p->>'mapUrl')>1500 OR (p->>'mapUrl') ~ '[[:space:][:cntrl:]]' OR position(chr(92) in p->>'mapUrl')>0 THEN RETURN false; END IF;
  IF p->>'mapUrl'<>'' AND (p->>'mapUrl') !~* $map$^https://(?:(?:www\.)?google\.com(?:\.py)?/maps(?:[/?#]|$)|maps\.google\.com(?:\.py)?(?:/maps(?:[/?#]|$)|/?[?#]|/?$)|maps\.app\.goo\.gl/[A-Za-z0-9_-]+(?:[?#]|$)|goo\.gl/maps/[A-Za-z0-9_-]+(?:[?#]|$))$map$ THEN RETURN false; END IF;
 END IF;
 IF p ? 'sections' THEN
  IF jsonb_typeof(p->'sections') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p->'sections')>12 OR NOT (p->'sections' ? 'products') THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p->'sections') v WHERE jsonb_typeof(v) IS DISTINCT FROM 'string' OR v#>>'{}' NOT IN ('home','products','offers','about','hours','location','branches','contact','payment','delivery','social','faq')) THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'sections') v)<>jsonb_array_length(p->'sections') THEN RETURN false; END IF;
 END IF;
 IF p ? 'template' AND (jsonb_typeof(p->'template') IS DISTINCT FROM 'string' OR p->>'template' NOT IN ('general','restaurant','bakery','fashion','market','distribution','services')) THEN RETURN false; END IF;
 IF p ? 'layout' AND (jsonb_typeof(p->'layout') IS DISTINCT FROM 'string' OR p->>'layout' NOT IN ('grid','list')) THEN RETURN false; END IF;
 IF p ? 'salesMode' AND (jsonb_typeof(p->'salesMode') IS DISTINCT FROM 'string' OR p->>'salesMode' NOT IN ('orders','whatsapp','browse') OR (p->>'salesMode'='whatsapp' AND coalesce(primary_phone,'')='')) THEN RETURN false; END IF;
 FOR key IN SELECT unnest(ARRAY['showPrices','showStock']) LOOP
  IF p ? key AND jsonb_typeof(p->key) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 END LOOP;
 FOR key,lim IN SELECT * FROM (VALUES ('about',600),('branchesInfo',600),('faq',800)) AS limits(k,n) LOOP
  IF p ? key AND (jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]') THEN RETURN false; END IF;
 END LOOP;
 IF p ? 'schedule' AND public.app_catalog_schedule_valid(p->'schedule') IS NOT TRUE THEN RETURN false; END IF;
 RETURN true;
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text; orders_entitled boolean; display_entitled boolean; ids jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF changes ? 'profile' AND NOT (changes->'profile' ? 'schedule') AND cfg.catalog_profile ? 'schedule' THEN changes:=jsonb_set(changes,'{profile,schedule}',cfg.catalog_profile->'schedule'); END IF;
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
CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text,sys text,part text,by_id boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; b public.businesses%ROWTYPE; logo text; color text; products jsonb; profile jsonb; live_menu boolean:=false; orders_entitled boolean:=false; schedule_status jsonb;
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
 IF part='logo' THEN RETURN jsonb_build_object('logo',logo); END IF;
 profile:=jsonb_build_object('id',b.id,'name',left(b.name,140),'address',left(coalesce(b.address,''),200),'phone',left(coalesce(b.phone,''),60),'slug',cfg.catalog_slug,'hasLogo',logo IS NOT NULL,'color',CASE WHEN color IN ('#176b65','#24496b','#633d83','#8b4726','#414b56') THEN color ELSE '#176b65' END,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee);
 IF cfg.catalog_profile IS NOT NULL THEN
  -- Optional storefront fields are backward compatible and only explicitly published.
  profile:=profile||jsonb_strip_nulls(jsonb_build_object('mapUrl',cfg.catalog_profile->'mapUrl','sections',cfg.catalog_profile->'sections','template',cfg.catalog_profile->'template','layout',cfg.catalog_profile->'layout','salesMode',cfg.catalog_profile->'salesMode','showPrices',cfg.catalog_profile->'showPrices','showStock',cfg.catalog_profile->'showStock','about',cfg.catalog_profile->'about','branchesInfo',cfg.catalog_profile->'branchesInfo','faq',cfg.catalog_profile->'faq'));
  profile:=profile||jsonb_build_object('address',cfg.catalog_profile->>'address','phone','','city',cfg.catalog_profile->>'city',
   'headline',cfg.catalog_profile->>'headline','description',cfg.catalog_profile->>'description','hours',cfg.catalog_profile->>'hours',
   'deliveryInfo',cfg.catalog_profile->>'deliveryInfo','instagram',cfg.catalog_profile->>'instagram',
   'latitude',cfg.catalog_profile->'latitude','longitude',cfg.catalog_profile->'longitude',
   'color',CASE WHEN cfg.catalog_profile->>'color' IN ('#176b65','#24496b','#633d83','#8b4726','#414b56','#18181b','#9d174d') THEN cfg.catalog_profile->>'color' ELSE profile->>'color' END,
   'contacts',coalesce((SELECT jsonb_agg(jsonb_build_object('label',x.value->>'label','number',x.value->>'number') ORDER BY x.ordinality) FROM jsonb_array_elements(cfg.catalog_profile->'contacts') WITH ORDINALITY x(value,ordinality) WHERE x.value->>'number'<>cfg.catalog_whatsapp),'[]'::jsonb));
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
 schedule_status:=public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',clock_timestamp());
 IF schedule_status->>'open'='false' THEN RETURN jsonb_build_object('business',jsonb_build_object('id',b.id,'name',left(b.name,140),'slug',cfg.catalog_slug,'color',profile->>'color','hasLogo',logo IS NOT NULL),'acceptingOrders',false,'schedule',schedule_status,'products','[]'::jsonb); END IF;
 SELECT public.app_catalog_gastronomy_allowed(b.id) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config mc WHERE mc.business_id=b.id AND mc.live_type='gastronomic') INTO live_menu;
 IF live_menu AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN profile:=profile||jsonb_build_object('menuType','gastronomic'); END IF;
 IF part='data' AND NOT orders_entitled THEN
  products:=public.app_catalog_display_products(b.id,cfg.catalog_product_ids,profile->>'showPrices'='false');
 ELSIF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description',coalesce(cm.description,''),'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,'price',CASE WHEN profile->>'showPrices'='false' AND coalesce(profile->>'salesMode','orders')<>'orders' THEN NULL ELSE p.sale_price END,'available',coalesce(i.stock,0)>0,'orderLimit',least(99,greatest(0,floor(coalesce(i.stock,0))))::int)||CASE WHEN live_menu AND coalesce(profile->>'salesMode','orders')='orders' AND md.published_spec IS NOT NULL THEN jsonb_build_object('menuSpec',md.published_spec) ELSE '{}'::jsonb END ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
  LEFT JOIN public.app_catalog_menu_drafts md ON live_menu AND md.business_id=p.business_id AND md.product_id=p.id
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
 live_menu boolean:=false; spec jsonb; quoted jsonb; selection_key text; total_qty numeric; menu_snapshot jsonb:='[]'::jsonb;
 local_day date:=(now() AT TIME ZONE 'America/Asuncion')::date; method text; address text; notes text; recipient text; phone text;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF jsonb_typeof(payload) IS DISTINCT FROM 'object' OR length(payload::text)>20000 OR coalesce(payload->>'businessId','')<>bid::text OR coalesce(payload->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR jsonb_typeof(payload->'items') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF jsonb_array_length(payload->'items') NOT BETWEEN 1 AND 20 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 request_key:='catalog:'||(payload->>'requestId');
 request_hash:=encode(public.digest(payload::text,'sha256'),'hex');
 -- The same per-business row lock serializes intake, daily cap and idempotent retries.
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF cfg.business_id IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO old_order FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key=request_key;
 IF old_order.id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=old_order.id AND e.event_type='catalog_created' AND e.details->>'requestHash'=request_hash) THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('orderNumber',old_order.order_number,'status',old_order.status,'subtotal',old_order.subtotal,'duplicate',true);
 END IF;
 IF public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',clock_timestamp())->>'open' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','closed'); END IF;
 IF NOT cfg.catalog_orders_enabled OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' OR NOT public.app_catalog_intake_entitled(bid,sys) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF public.app_context_ip_hash() IS NOT NULL AND (SELECT count(*) FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='catalog_created' AND e.details->>'ipHash'=public.app_context_ip_hash() AND e.created_at>=now()-interval '1 hour')>=15 THEN RETURN jsonb_build_object('error','rate'); END IF;
 IF (SELECT count(*) FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key LIKE 'catalog:%' AND created_at >= (local_day::timestamp AT TIME ZONE 'America/Asuncion') AND created_at < ((local_day+1)::timestamp AT TIME ZONE 'America/Asuncion')) >= cfg.catalog_daily_limit THEN RETURN jsonb_build_object('error','capacity'); END IF;
 method:=payload->>'method'; recipient:=btrim(coalesce(payload->>'recipient','')); phone:=btrim(coalesce(payload->>'phone','')); address:=btrim(coalesce(payload->>'address','')); notes:=btrim(coalesce(payload->>'notes','')); d:=coalesce(payload->>'date','');
 IF method IS NULL OR method NOT IN ('pickup','delivery') OR length(recipient) NOT BETWEEN 2 AND 100 OR length(phone) NOT BETWEEN 6 AND 30 OR phone !~ '^\+?[0-9 ()-]+$' OR length(regexp_replace(phone,'[^0-9]','','g')) NOT BETWEEN 6 AND 18 OR length(notes)>300 OR (method='delivery' AND length(address) NOT BETWEEN 3 AND 200) OR concat(recipient,phone,address,notes) ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF d<>'' THEN
  IF d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN desired:=d::date; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN jsonb_build_object('error','invalid'); END;
  IF desired<local_day OR desired>local_day+365 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT id INTO branch FROM public.app_branches WHERE business_id=bid AND is_main AND active ORDER BY id LIMIT 1 FOR SHARE;
 IF branch IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT public.app_catalog_gastronomy_allowed(bid) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config mc WHERE mc.business_id=bid AND mc.live_type='gastronomic') INTO live_menu;
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'items') LOOP
  product_key:=item->>'productId';
  IF product_key IS NULL OR product_key !~ '^[a-zA-Z0-9_-]{1,100}$' OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(item->'expectedPrice') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedPrice','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  selection_key:=product_key||'|'||coalesce((item->'selection')::text,'');
  IF selection_key=ANY(seen) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  seen:=array_append(seen,selection_key);qty:=(item->>'quantity')::int;
  SELECT coalesce(sum((v->>'quantity')::numeric),0)+qty INTO total_qty FROM jsonb_array_elements(item_rows) v WHERE v->>'product_id'=product_key;
  IF total_qty>99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF qty NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF NOT cfg.catalog_product_ids ? product_key THEN RETURN jsonb_build_object('error','changed'); END IF;
  SELECT ep.id,ep.name,ep.sale_price,coalesce(i.stock,0) AS stock INTO p
  FROM public.app_products ep LEFT JOIN public.app_branch_inventory i ON i.business_id=ep.business_id AND i.branch_id=branch AND i.product_id=ep.id
  WHERE ep.business_id=bid AND ep.id::text=product_key AND ep.active FOR SHARE OF ep;
  IF NOT FOUND OR p.stock<total_qty THEN RETURN jsonb_build_object('error','changed'); END IF;
  product_name:=left(p.name,100);price:=p.sale_price;spec:=NULL;
  IF live_menu THEN SELECT md.published_spec INTO spec FROM public.app_catalog_menu_drafts md WHERE md.business_id=bid AND md.product_id=p.id; END IF;
  IF spec IS NOT NULL THEN
   IF NOT (item ? 'selection') THEN RETURN jsonb_build_object('error','changed'); END IF;
   quoted:=public.app_catalog_menu_quote(spec,item->'selection',p.sale_price);
   IF quoted IS NULL THEN RETURN jsonb_build_object('error','changed'); END IF;
   price:=(quoted->>'unitPrice')::numeric;
   IF quoted->>'description'<>'' THEN product_name:=product_name||' · '||(quoted->>'description'); END IF;
   menu_snapshot:=menu_snapshot||jsonb_build_array(jsonb_build_object('line',jsonb_array_length(item_rows)+1,'productId',p.id,'quantity',qty,'name',left(p.name,100),'selection',item->'selection','quote',quoted));
  ELSIF item ? 'selection' THEN RETURN jsonb_build_object('error','changed');
  END IF;
  IF price NOT BETWEEN 1 AND 1000000000 OR price<>(item->>'expectedPrice')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
  subtotal:=subtotal+qty*price;
  IF subtotal>1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  item_rows:=item_rows||jsonb_build_array(jsonb_build_object('product_id',p.id,'description',product_name,'quantity',qty,'unit_price',price));
 END LOOP;
 -- Requests use the explicitly published ERP IDs; stock remains unreserved until sale.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,subtotal,total,notes,idempotency_key)
 VALUES(v_order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,subtotal,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired IS NOT NULL THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT bid,v_order_id,x.product_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(product_id uuid,description text,quantity numeric,unit_price numeric);
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,v_order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash())||CASE WHEN jsonb_array_length(menu_snapshot)>0 THEN jsonb_build_object('menuSelections',menu_snapshot) ELSE '{}'::jsonb END);
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
INSERT INTO public.schema_migrations(version) VALUES('128_catalog_opening_hours') ON CONFLICT DO NOTHING;
