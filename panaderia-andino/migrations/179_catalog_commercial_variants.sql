-- Commercial families group published inventory IDs; no price or stock changes.
CREATE OR REPLACE FUNCTION public.app_catalog_variant_groups_valid(groups jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE g jsonb; v jsonb; names text[]:=ARRAY[]::text[]; labels text[]; ids text[]:=ARRAY[]::text[]; name text; label text; id text;
BEGIN
 IF jsonb_typeof(groups) IS DISTINCT FROM 'array' OR octet_length(groups::text)>90000 THEN RETURN false; END IF;
 IF jsonb_array_length(groups)>30 THEN RETURN false; END IF;
 FOR g IN SELECT value FROM jsonb_array_elements(groups) LOOP
  IF jsonb_typeof(g) IS DISTINCT FROM 'object' OR (g-ARRAY['name','items'])<>'{}'::jsonb OR jsonb_typeof(g->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(g->'items') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  name:=g->>'name';
  IF name<>btrim(name) OR char_length(name) NOT BETWEEN 1 AND 80 OR name ~ '[[:cntrl:]]' OR lower(name)=ANY(names) OR jsonb_array_length(g->'items') NOT BETWEEN 2 AND 20 THEN RETURN false; END IF;
  names:=array_append(names,lower(name));labels:=ARRAY[]::text[];
  FOR v IN SELECT value FROM jsonb_array_elements(g->'items') LOOP
   IF jsonb_typeof(v) IS DISTINCT FROM 'object' OR (v-ARRAY['productId','label'])<>'{}'::jsonb OR jsonb_typeof(v->'productId') IS DISTINCT FROM 'string' OR jsonb_typeof(v->'label') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
   id:=v->>'productId';label:=v->>'label';
   IF id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR label<>btrim(label) OR char_length(label) NOT BETWEEN 1 AND 80 OR label ~ '[[:cntrl:]]' OR id=ANY(ids) OR lower(label)=ANY(labels) THEN RETURN false; END IF;
   ids:=array_append(ids,id);labels:=array_append(labels,lower(label));
  END LOOP;
  IF cardinality(ids)>500 THEN RETURN false; END IF;
 END LOOP;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.app_catalog_public_variants(groups jsonb, visible jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'pg_catalog','public'
AS $function$
DECLARE g jsonb; v jsonb; p jsonb; items jsonb; result jsonb:='[]'::jsonb; category text; consistent boolean;
BEGIN
 IF public.app_catalog_variant_groups_valid(groups) IS NOT TRUE OR jsonb_typeof(visible) IS DISTINCT FROM 'array' THEN RETURN result; END IF;
 FOR g IN SELECT value FROM jsonb_array_elements(groups) LOOP
  items:='[]'::jsonb;category:=NULL;consistent:=true;
  FOR v IN SELECT value FROM jsonb_array_elements(g->'items') LOOP
   SELECT x.value INTO p FROM jsonb_array_elements(visible) x WHERE x.value->>'id'=v->>'productId' AND NOT (x.value ? 'menuSpec') AND NOT (x.value ? 'comboComponents') LIMIT 1;
   IF NOT FOUND THEN CONTINUE; END IF;
   IF category IS NULL THEN category:=coalesce(p->>'category',''); ELSIF category<>coalesce(p->>'category','') THEN consistent:=false; END IF;
   items:=items||jsonb_build_array(jsonb_build_object('productId',v->>'productId','label',v->>'label'));
  END LOOP;
  IF consistent AND jsonb_array_length(items)>=2 THEN result:=result||jsonb_build_array(jsonb_build_object('name',g->>'name','items',items)); END IF;
 END LOOP;
 RETURN result;
END $function$;

CREATE OR REPLACE FUNCTION public.app_catalog_profile_valid(p jsonb, primary_phone text)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE key text; lim int; item jsonb; seen text[]:=ARRAY[]::text[]; num text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>160000 OR octet_length((p-'ordering'-'variantGroups')::text)>12000 THEN RETURN false; END IF;
 IF (p-ARRAY['headline','description','hours','address','city','deliveryInfo','instagram','color','latitude','longitude','contacts','mapUrl','sections','template','layout','salesMode','showPrices','showStock','about','branchesInfo','faq','schedule','appearance','ordering','deliveryTariffDraft','deliveryTariffActive','variantGroups'])<>'{}'::jsonb THEN RETURN false; END IF;
 FOR key,lim IN SELECT * FROM (VALUES ('headline',100),('description',400),('hours',180),('address',200),('city',100),('deliveryInfo',300),('instagram',30),('color',7)) AS limits(k,n) LOOP
  IF jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR char_length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]' THEN RETURN false; END IF;
 END LOOP;
 IF (p->>'instagram') !~ '^([A-Za-z0-9_.]{1,30})?$' OR (p->>'color') !~ '^(#[0-9A-Fa-f]{6})?$' THEN RETURN false; END IF;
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
 IF p ? 'template' AND (jsonb_typeof(p->'template') IS DISTINCT FROM 'string' OR p->>'template' NOT IN ('general','restaurant','cafe','bakery','market','fashion','hardware','technology','butcher','fresh','pharmacy','distribution','workshop','salon','aesthetics','repair','services','custom','minimarket','grocery','retail')) THEN RETURN false; END IF;
 IF p ? 'layout' AND (jsonb_typeof(p->'layout') IS DISTINCT FROM 'string' OR p->>'layout' NOT IN ('grid','list')) THEN RETURN false; END IF;
 IF p ? 'salesMode' AND (jsonb_typeof(p->'salesMode') IS DISTINCT FROM 'string' OR p->>'salesMode' NOT IN ('orders','whatsapp','browse') OR (p->>'salesMode'='whatsapp' AND coalesce(primary_phone,'')='')) THEN RETURN false; END IF;
 FOR key IN SELECT unnest(ARRAY['showPrices','showStock']) LOOP
  IF p ? key AND jsonb_typeof(p->key) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 END LOOP;
 FOR key,lim IN SELECT * FROM (VALUES ('about',600),('branchesInfo',600),('faq',800)) AS limits(k,n) LOOP
  IF p ? key AND (jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]') THEN RETURN false; END IF;
 END LOOP;
 IF p ? 'appearance' THEN
  item:=p->'appearance';
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['style','font','buttons','photos','density','background'])<>'{}'::jsonb THEN RETURN false; END IF;
  IF item ? 'style' AND (jsonb_typeof(item->'style') IS DISTINCT FROM 'string' OR item->>'style' NOT IN ('classic','minimal','elegant','modern','commercial')) THEN RETURN false; END IF;
  IF item ? 'font' AND (jsonb_typeof(item->'font') IS DISTINCT FROM 'string' OR item->>'font' NOT IN ('system','serif','rounded')) THEN RETURN false; END IF;
  IF item ? 'buttons' AND (jsonb_typeof(item->'buttons') IS DISTINCT FROM 'string' OR item->>'buttons' NOT IN ('default','square','pill')) THEN RETURN false; END IF;
  IF item ? 'photos' AND (jsonb_typeof(item->'photos') IS DISTINCT FROM 'string' OR item->>'photos' NOT IN ('default','square','wide','portrait')) THEN RETURN false; END IF;
  IF item ? 'density' AND (jsonb_typeof(item->'density') IS DISTINCT FROM 'string' OR item->>'density' NOT IN ('default','compact','comfortable')) THEN RETURN false; END IF;
  IF item ? 'background' AND (jsonb_typeof(item->'background') IS DISTINCT FROM 'string' OR item->>'background' !~ '^(#[0-9A-Fa-f]{6})?$') THEN RETURN false; END IF;
 END IF;
 IF p ? 'variantGroups' AND public.app_catalog_variant_groups_valid(p->'variantGroups') IS NOT TRUE THEN RETURN false; END IF;
 IF p ? 'ordering' THEN
  item:=p->'ordering';
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['mode','featuredFirst','products','categories'])<>'{}'::jsonb THEN RETURN false; END IF;
  IF jsonb_typeof(item->'mode') IS DISTINCT FROM 'string' OR item->>'mode' NOT IN ('default','custom') OR jsonb_typeof(item->'featuredFirst') IS DISTINCT FROM 'boolean' OR jsonb_typeof(item->'products') IS DISTINCT FROM 'array' OR jsonb_typeof(item->'categories') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(item->'products')>500 OR jsonb_array_length(item->'categories')>500 THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(item->'products') AS x(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR value#>>'{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(item->'categories') AS x(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR length(value#>>'{}')>60 OR value#>>'{}'<>btrim(value#>>'{}') OR value#>>'{}' ~ '[[:cntrl:]]') THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT value) FROM jsonb_array_elements(item->'products') AS x(value))<>jsonb_array_length(item->'products') OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(item->'categories') AS x(value))<>jsonb_array_length(item->'categories') THEN RETURN false; END IF;
 END IF;
 IF p ? 'deliveryTariffDraft' AND public.app_catalog_delivery_policy_valid(p->'deliveryTariffDraft') IS NOT TRUE THEN RETURN false; END IF;
 IF p ? 'deliveryTariffActive' AND jsonb_typeof(p->'deliveryTariffActive') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 IF p->>'deliveryTariffActive'='true' THEN
  IF public.app_catalog_delivery_policy_valid(p->'deliveryTariffDraft') IS NOT TRUE OR p#>>'{deliveryTariffDraft,mode}' NOT IN ('fixed','distance') THEN RETURN false; END IF;
  IF p#>>'{deliveryTariffDraft,mode}'='distance' AND (jsonb_typeof(p->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'longitude') IS DISTINCT FROM 'number' OR (p ? 'sections' AND NOT (p->'sections' ? 'location'))) THEN RETURN false; END IF;
 END IF;
 IF p ? 'schedule' AND public.app_catalog_schedule_valid(p->'schedule') IS NOT TRUE THEN RETURN false; END IF;
 RETURN true;
END $function$;

CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid, sys text, changes jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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

  IF jsonb_typeof(changes->'profile')='object' AND NOT (changes->'profile' ? 'variantGroups') AND cfg.catalog_profile ? 'variantGroups' THEN changes:=jsonb_set(changes,'{profile,variantGroups}',cfg.catalog_profile->'variantGroups'); END IF;

  -- An older installed client must not erase private tariff preferences.
  IF jsonb_typeof(changes->'profile')='object' AND NOT (changes->'profile' ? 'deliveryTariffDraft') AND cfg.catalog_profile ? 'deliveryTariffDraft' THEN changes:=jsonb_set(changes,'{profile,deliveryTariffDraft}',cfg.catalog_profile->'deliveryTariffDraft'); END IF;

  -- Old clients cannot silently turn an explicitly activated tariff off.
  IF jsonb_typeof(changes->'profile')='object' AND NOT (changes->'profile' ? 'deliveryTariffActive') AND cfg.catalog_profile ? 'deliveryTariffActive' THEN changes:=jsonb_set(changes,'{profile,deliveryTariffActive}',cfg.catalog_profile->'deliveryTariffActive'); END IF;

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
 RETURN result||jsonb_build_object('deliveryTariffDraftAvailable',true,'deliveryTariffCheckoutAvailable',true,'ordersAvailable',orders_entitled,'available',orders_entitled OR display_entitled,'accepting',public.app_catalog_display_published(cfg,sys) IS TRUE,'slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee,'profile',cfg.catalog_profile,'scheduleOpen',(public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',clock_timestamp())->>'open')::boolean,'imageLimit',public.app_catalog_image_limit(bid,sys),'imageCount',(SELECT count(*) FROM public.app_catalog_media m WHERE m.business_id=bid AND m.asset_key<>'cover' AND m.image IS NOT NULL),'mediaBytes',(SELECT coalesce(sum(octet_length(m.image)),0) FROM public.app_catalog_media m WHERE m.business_id=bid),'media',coalesce((SELECT jsonb_agg(jsonb_build_object('key',m.asset_key,'description',m.description,'promotion',m.promotion,'featured',m.featured,'hasImage',m.image IS NOT NULL) ORDER BY m.asset_key) FROM public.app_catalog_media m WHERE m.business_id=bid),'[]'::jsonb));
END $function$;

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
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $function$;

REVOKE ALL ON FUNCTION public.app_catalog_variant_groups_valid(jsonb), public.app_catalog_public_variants(jsonb,jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_catalog_variant_groups_valid(jsonb), public.app_catalog_public_variants(jsonb,jsonb) TO mattsystem_app;

INSERT INTO public.schema_migrations(version) VALUES('179_catalog_commercial_variants') ON CONFLICT DO NOTHING;
