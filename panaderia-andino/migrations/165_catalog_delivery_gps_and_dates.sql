BEGIN;
-- Order GPS is available for entitled published catalogs, independent of gastronomic variants.
-- A saved but inactive tariff must not silently fall back to free delivery.
CREATE OR REPLACE FUNCTION public.app_catalog_checkout_delivery_quote(profile jsonb, fixed_fee numeric, method text, point jsonb, verified_subtotal numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog, public
AS $fn$
DECLARE rules jsonb; meters integer; result jsonb;
BEGIN
 IF method='pickup' THEN RETURN jsonb_build_object('state','quoted','fee',0,'total',verified_subtotal); END IF;
 IF method IS DISTINCT FROM 'delivery' THEN RETURN jsonb_build_object('state','invalid'); END IF;
 IF profile->>'deliveryTariffActive' IS DISTINCT FROM 'true' THEN
  IF profile#>>'{deliveryTariffDraft,mode}' IN ('fixed','distance','manual') THEN RETURN jsonb_build_object('state','configuration_required'); END IF;
  RETURN public.app_catalog_delivery_tariff_quote(NULL,fixed_fee,verified_subtotal,NULL);
 END IF;
 rules:=profile->'deliveryTariffDraft';
 IF public.app_catalog_delivery_policy_valid(rules) IS NOT TRUE OR rules->>'mode' NOT IN ('fixed','distance') THEN RETURN jsonb_build_object('state','invalid'); END IF;
 IF rules->>'mode'='distance' THEN
  IF public.app_catalog_delivery_location_valid(method,point) IS NOT TRUE THEN RETURN jsonb_build_object('state','location_required'); END IF;
  IF jsonb_typeof(profile->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(profile->'longitude') IS DISTINCT FROM 'number' OR (profile ? 'sections' AND NOT (profile->'sections' ? 'location')) THEN RETURN jsonb_build_object('state','configuration_required'); END IF;
  meters:=public.app_catalog_delivery_distance_m((profile->>'latitude')::numeric,(profile->>'longitude')::numeric,(point->>'latitude')::numeric,(point->>'longitude')::numeric);
 END IF;
 result:=public.app_catalog_delivery_tariff_quote(rules,fixed_fee,verified_subtotal,meters);
 -- A quote requiring manual coordination is not an accepted online order.
 -- It must not be stored as zero or sent into the kitchen.
 RETURN result;
END $fn$;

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
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $function$;

CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid, sys text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
 live_menu boolean:=false; spec jsonb; quoted jsonb; selection_key text; total_qty numeric; menu_snapshot jsonb:='[]'::jsonb; promo_snapshot jsonb:='[]'::jsonb; offer jsonb; quote_at timestamptz; multibuy jsonb; multi_quote jsonb; line_amount numeric; expected_amount numeric; use_multi boolean; combo_def jsonb; combo_parts jsonb; combo_quote jsonb; combo_id uuid;
 local_day date:=(now() AT TIME ZONE 'America/Asuncion')::date; method text; address text; notes text; recipient text; phone text; delivery_lat numeric; delivery_lon numeric; tariff_quote jsonb; quoted_delivery_fee numeric:=0;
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
 quote_at:=clock_timestamp();
 local_day:=(quote_at AT TIME ZONE 'America/Asuncion')::date;
 IF public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',quote_at)->>'open' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','closed'); END IF;
 IF public.app_catalog_permission_enabled(bid) IS NOT TRUE OR NOT cfg.catalog_orders_enabled OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' OR NOT public.app_catalog_intake_entitled(bid,sys) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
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
 -- Only the gastronomic delivery flow receives a new GPS point. Old orders
 -- and identical idempotent retries have already been handled above.
 IF payload ? 'location' THEN
  IF NOT cfg.catalog_delivery OR public.app_catalog_delivery_location_valid(method,payload->'location') IS NOT TRUE OR address IN ('Retiro en el local','Consumo en el local') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  delivery_lat:=(payload->'location'->>'latitude')::numeric;
  delivery_lon:=(payload->'location'->>'longitude')::numeric;
 END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'items') LOOP
  product_key:=item->>'productId';
  IF product_key IS NULL OR product_key !~ '^[a-zA-Z0-9_-]{1,100}$' OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(item->'expectedPrice') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedPrice','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  selection_key:=product_key||'|'||coalesce((item->'selection')::text,'');
  IF selection_key=ANY(seen) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  seen:=array_append(seen,selection_key);qty:=(item->>'quantity')::int;
  IF product_key LIKE 'combo_%' THEN
   IF product_key !~ '^combo_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR item ? 'selection' OR qty NOT BETWEEN 1 AND 99 OR public.app_catalog_food_promotions_allowed(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','changed'); END IF;
   combo_id:=substring(product_key FROM 7)::uuid;
   SELECT pr.definition INTO combo_def FROM public.app_catalog_promotions pr WHERE pr.business_id=bid AND pr.id=combo_id AND pr.definition->>'type'='combo' AND public.app_catalog_promotion_active(pr.definition,quote_at);
   IF NOT FOUND THEN RETURN jsonb_build_object('error','changed'); END IF;
   combo_parts:=public.app_catalog_combo_parts(bid,branch,combo_def,true);
   combo_quote:=public.app_catalog_combo_quote(combo_parts,combo_def->>'name',(combo_def->>'amount')::numeric,qty);
   IF combo_quote IS NULL OR (combo_quote->>'unitPrice')::numeric<>(item->>'expectedPrice')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
   IF item ? 'expectedLineTotal' THEN
    IF jsonb_typeof(item->'expectedLineTotal') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedLineTotal','') !~ '^[0-9]{1,10}$' OR (item->>'expectedLineTotal')::numeric<>(combo_quote->>'total')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
   END IF;
   subtotal:=subtotal+(combo_quote->>'total')::numeric;
   IF subtotal>1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
   item_rows:=item_rows||(combo_quote->'lines');
   promo_snapshot:=promo_snapshot||jsonb_build_array((combo_quote-'lines')||jsonb_build_object('type','combo','promotionId',combo_id,'components',combo_def->'components'));
   CONTINUE;
  END IF;
  SELECT coalesce(sum((v->>'quantity')::numeric),0)+qty INTO total_qty FROM jsonb_array_elements(item_rows) v WHERE v->>'product_id'=product_key;
  IF total_qty>99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF qty NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF NOT cfg.catalog_product_ids ? product_key THEN RETURN jsonb_build_object('error','changed'); END IF;
  SELECT ep.id,ep.name,ep.sale_price,public.app_product_order_limit(ep.stock_mode,ep.catalog_available,i.stock,ep.catalog_max_per_order) AS order_cap INTO p
  FROM public.app_products ep LEFT JOIN public.app_branch_inventory i ON i.business_id=ep.business_id AND i.branch_id=branch AND i.product_id=ep.id
  WHERE ep.business_id=bid AND ep.id::text=product_key AND ep.active FOR SHARE OF ep;
  IF NOT FOUND OR p.order_cap<total_qty THEN RETURN jsonb_build_object('error','changed'); END IF;
  product_name:=left(p.name,100);price:=p.sale_price;spec:=NULL;offer:=NULL;multi_quote:=NULL;use_multi:=false;
  IF live_menu THEN SELECT md.published_spec INTO spec FROM public.app_catalog_menu_drafts md WHERE md.business_id=bid AND md.product_id=p.id; END IF;
  IF spec IS NOT NULL THEN
   IF NOT (item ? 'selection') THEN RETURN jsonb_build_object('error','changed'); END IF;
   quoted:=public.app_catalog_menu_quote(spec,item->'selection',p.sale_price);
   IF quoted IS NULL THEN RETURN jsonb_build_object('error','changed'); END IF;
   price:=(quoted->>'unitPrice')::numeric;
   IF quoted->>'description'<>'' THEN product_name:=product_name||' · '||(quoted->>'description'); END IF;
   menu_snapshot:=menu_snapshot||jsonb_build_array(jsonb_build_object('line',jsonb_array_length(item_rows)+1,'productId',p.id,'quantity',qty,'name',left(p.name,100),'selection',item->'selection','quote',quoted));
  ELSIF item ? 'selection' THEN RETURN jsonb_build_object('error','changed');
  ELSE
   offer:=public.app_catalog_discount_quote(bid,p.id,p.sale_price,quote_at);
   price:=(offer->>'price')::numeric;
   IF public.app_catalog_food_promotions_allowed(bid) IS TRUE THEN
    multibuy:=public.app_catalog_multibuy_offer(bid,p.id,p.sale_price,quote_at);
    IF jsonb_typeof(multibuy)='object' THEN multi_quote:=public.app_catalog_multibuy_quote(p.sale_price,qty,multibuy->>'type'); END IF;
   END IF;
  END IF;
  IF price NOT BETWEEN 1 AND 1000000000 OR price<>(item->>'expectedPrice')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
  line_amount:=qty*price;
  IF multi_quote IS NOT NULL AND (multi_quote->>'total')::numeric<line_amount THEN use_multi:=true;line_amount:=(multi_quote->>'total')::numeric; END IF;
  IF item ? 'expectedLineTotal' THEN
   IF jsonb_typeof(item->'expectedLineTotal') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedLineTotal','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
   expected_amount:=(item->>'expectedLineTotal')::numeric;
  ELSE expected_amount:=qty*(item->>'expectedPrice')::numeric; END IF;
  IF expected_amount<>line_amount THEN RETURN jsonb_build_object('error','changed'); END IF;
  subtotal:=subtotal+line_amount;
  IF subtotal>1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF use_multi THEN
   quoted:=public.app_catalog_multibuy_lines(p.id,product_name,p.sale_price,qty,multibuy->>'type');
   IF quoted IS NULL THEN RETURN jsonb_build_object('error','changed'); END IF;
   item_rows:=item_rows||quoted;
   promo_snapshot:=promo_snapshot||jsonb_build_array(multibuy||multi_quote||jsonb_build_object('productId',p.id));
  ELSE
   IF offer ? 'promotionId' THEN
    promo_snapshot:=promo_snapshot||jsonb_build_array(offer||jsonb_build_object('productId',p.id,'quantity',qty,'discountTotal',(p.sale_price-price)*qty));
    product_name:=product_name||' · Oferta: '||left(offer->>'promotionName',80);
   END IF;
   item_rows:=item_rows||jsonb_build_array(jsonb_build_object('product_id',p.id,'description',product_name,'quantity',qty,'unit_price',price,'line_total',qty*price));
  END IF;
 END LOOP;
 -- All variants, combos and individually purchased items share the same effective per-product order cap.
 PERFORM ep.id FROM public.app_products ep WHERE ep.business_id=bid AND ep.id IN (SELECT (x->>'product_id')::uuid FROM jsonb_array_elements(item_rows) x) ORDER BY ep.id FOR SHARE;
 IF jsonb_array_length(item_rows) NOT BETWEEN 1 AND 40 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM (SELECT (x->>'product_id')::uuid AS pid,sum((x->>'quantity')::numeric) AS required_qty FROM jsonb_array_elements(item_rows) x GROUP BY 1) q
 LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=branch AND i.product_id=q.pid
 LEFT JOIN public.app_products stock_product ON stock_product.business_id=bid AND stock_product.id=q.pid
 WHERE q.required_qty>99 OR stock_product.active IS DISTINCT FROM true OR public.app_product_order_limit(stock_product.stock_mode,stock_product.catalog_available,i.stock,stock_product.catalog_max_per_order)<q.required_qty) THEN RETURN jsonb_build_object('error','changed'); END IF;
 IF jsonb_array_length(promo_snapshot)>0 AND public.app_catalog_offer_lines_match(item_rows,item_rows,subtotal) IS NOT TRUE THEN RETURN jsonb_build_object('error','changed'); END IF;
 -- The authoritative subtotal has already been calculated from actual products,
 -- menu selections and promotions. Validate the complete price before any insert.
 IF method='delivery' THEN
  IF cfg.catalog_profile->>'deliveryTariffActive' IS DISTINCT FROM 'true' AND cfg.catalog_profile#>>'{deliveryTariffDraft,mode}' IN ('fixed','distance','manual') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 END IF;
 IF cfg.catalog_profile->>'deliveryTariffActive'='true' AND method='delivery' THEN
  tariff_quote:=public.app_catalog_checkout_delivery_quote(cfg.catalog_profile,cfg.catalog_delivery_fee,method,payload->'location',subtotal);
  IF tariff_quote->>'state' IS DISTINCT FROM 'quoted' THEN RETURN jsonb_build_object('error',CASE WHEN tariff_quote->>'state'='location_required' THEN 'location_required' WHEN tariff_quote->>'state'='below_minimum' THEN 'below_minimum' WHEN tariff_quote->>'state' IN ('unavailable','manual') THEN 'outside_coverage' ELSE 'invalid' END); END IF;
  IF jsonb_typeof(payload->'expectedDeliveryFee') IS DISTINCT FROM 'number' OR (payload->>'expectedDeliveryFee')::numeric IS DISTINCT FROM (tariff_quote->>'fee')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
  quoted_delivery_fee:=(tariff_quote->>'fee')::numeric;
 END IF;
 -- Requests use the explicitly published ERP IDs; stock remains unreserved until sale.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,subtotal,delivery_fee,total,notes,idempotency_key,delivery_latitude,delivery_longitude,scheduled_for)
 VALUES(v_order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,quoted_delivery_fee,subtotal+quoted_delivery_fee,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired>local_day THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key,delivery_lat,delivery_lon,CASE WHEN desired>local_day THEN desired::timestamp AT TIME ZONE 'America/Asuncion' ELSE NULL END);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT bid,v_order_id,x.product_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(product_id uuid,description text,quantity numeric,unit_price numeric);
 IF jsonb_array_length(promo_snapshot)>0 THEN
  INSERT INTO public.app_catalog_offer_receipts(business_id,order_id,lines,details) VALUES(bid,v_order_id,item_rows,jsonb_build_object('promotions',promo_snapshot));
 END IF;
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,v_order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash())||CASE WHEN jsonb_array_length(menu_snapshot)>0 THEN jsonb_build_object('menuSelections',menu_snapshot) ELSE '{}'::jsonb END||CASE WHEN jsonb_array_length(promo_snapshot)>0 THEN jsonb_build_object('promotionSelections',promo_snapshot) ELSE '{}'::jsonb END);
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $function$;

INSERT INTO public.schema_migrations(version) VALUES('165_catalog_delivery_gps_and_dates') ON CONFLICT DO NOTHING;
COMMIT;
