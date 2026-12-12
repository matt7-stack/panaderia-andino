-- Validate combo definitions and trusted component ownership. Combo checkout is not enabled yet.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_discount_valid(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE d jsonb; x jsonb; start_day date; end_day date; amount numeric;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR (p-ARRAY['name','type','enabled','startsOn','endsOn','days','open','close','productIds','amount','components'])<>'{}'::jsonb THEN RETURN false; END IF;
 IF jsonb_typeof(p->'name') IS DISTINCT FROM 'string' OR length(btrim(p->>'name')) NOT BETWEEN 1 AND 80 OR p->>'name' ~ '[[:cntrl:]]' OR jsonb_typeof(p->'type') IS DISTINCT FROM 'string' OR p->>'type' NOT IN ('percent','fixed','price','2x1','3x2','combo') OR jsonb_typeof(p->'enabled') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 IF jsonb_typeof(p->'startsOn') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'endsOn') IS DISTINCT FROM 'string' OR p->>'startsOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR p->>'endsOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
 start_day:=(p->>'startsOn')::date;end_day:=(p->>'endsOn')::date;
 IF start_day>end_day THEN RETURN false; END IF;
 IF jsonb_typeof(p->'days') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'productIds') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(p->'days') NOT BETWEEN 1 AND 7 OR jsonb_array_length(p->'productIds') NOT BETWEEN 1 AND 500 THEN RETURN false; END IF;
 IF (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'days') v)<>jsonb_array_length(p->'days') OR (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'productIds') v)<>jsonb_array_length(p->'productIds') THEN RETURN false; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(p->'days') LOOP
  IF jsonb_typeof(d) IS DISTINCT FROM 'number' OR d::text !~ '^[1-7]$' THEN RETURN false; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(p->'productIds') LOOP
  IF jsonb_typeof(x) IS DISTINCT FROM 'string' OR x#>>'{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(p->'open') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'close') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
 IF NOT ((p->>'open'='' AND p->>'close'='') OR (p->>'open' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND p->>'close' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND p->>'open'<>p->>'close')) THEN RETURN false; END IF;
 IF p->>'type'<>'combo' AND p ? 'components' THEN RETURN false; END IF;
 IF p->>'type'='combo' THEN
  IF jsonb_typeof(p->'components') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p->'components') NOT BETWEEN 2 AND 20 OR jsonb_array_length(p->'components')<>jsonb_array_length(p->'productIds') THEN RETURN false; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p->'components') LOOP
   IF jsonb_typeof(x) IS DISTINCT FROM 'object' OR (x-ARRAY['productId','quantity'])<>'{}'::jsonb OR jsonb_typeof(x->'productId') IS DISTINCT FROM 'string' OR NOT (p->'productIds' ? (x->>'productId')) OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number' OR coalesce(x->>'quantity','') !~ '^[1-9][0-9]?
 IF jsonb_typeof(p->'amount') IS DISTINCT FROM 'number' OR p->>'amount' !~ '^[0-9]{1,10}$' THEN RETURN false; END IF;
 amount:=(p->>'amount')::numeric;
 RETURN amount BETWEEN 1 AND CASE WHEN p->>'type'='percent' THEN 99 ELSE 1000000000 END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN RETURN false;
END $f$; THEN RETURN false; END IF;
  END LOOP;
  IF (SELECT count(DISTINCT x->>'productId') FROM jsonb_array_elements(p->'components') AS x)<>jsonb_array_length(p->'components') THEN RETURN false; END IF;
 END IF;
 IF p->>'type' IN ('2x1','3x2') THEN RETURN NOT (p ? 'amount'); END IF;
 IF jsonb_typeof(p->'amount') IS DISTINCT FROM 'number' OR p->>'amount' !~ '^[0-9]{1,10}$' THEN RETURN false; END IF;
 amount:=(p->>'amount')::numeric;
 RETURN amount BETWEEN 1 AND CASE WHEN p->>'type'='percent' THEN 99 ELSE 1000000000 END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN RETURN false;
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_combo_parts(bid uuid,branch uuid,definition jsonb,require_published boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $f$
DECLARE items jsonb; live_menu boolean;
BEGIN
 IF public.app_catalog_discount_valid(definition) IS NOT TRUE OR definition->>'type'<>'combo' OR NOT EXISTS(SELECT 1 FROM public.app_branches br WHERE br.id=branch AND br.business_id=bid AND br.active AND br.is_main) THEN RETURN NULL; END IF;
 SELECT public.app_catalog_gastronomy_allowed(bid) IS TRUE AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config mc WHERE mc.business_id=bid AND mc.live_type='gastronomic') INTO live_menu;
 SELECT jsonb_agg(jsonb_build_object('productId',p.id,'name',left(p.name,100),'quantity',(c.value->>'quantity')::int,'price',p.sale_price,'stock',greatest(0,coalesce(i.stock,0))) ORDER BY p.id) INTO items
 FROM jsonb_array_elements(definition->'components') c
 JOIN public.app_products p ON p.business_id=bid AND p.id::text=c.value->>'productId' AND p.active
 JOIN public.app_business_config cfg ON cfg.business_id=bid
 LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=branch AND i.product_id=p.id
 WHERE p.sale_price BETWEEN 1 AND 1000000000 AND trunc(p.sale_price)=p.sale_price AND length(btrim(p.name))>0 AND p.name !~ '[[:cntrl:]]'
 AND (require_published IS FALSE OR cfg.catalog_product_ids ? p.id::text)
 AND NOT (live_menu AND EXISTS(SELECT 1 FROM public.app_catalog_menu_drafts md WHERE md.business_id=bid AND md.product_id=p.id AND md.published_spec IS NOT NULL));
 IF items IS NULL OR jsonb_array_length(items)<>jsonb_array_length(definition->'components') THEN RETURN NULL; END IF;
 RETURN items;
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_promotions_owner(bid uuid,sys text,pid uuid DEFAULT NULL,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE saved uuid; cfg public.app_business_config%ROWTYPE; branch uuid; parts jsonb; normal_total numeric;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR NOT (public.app_availability_media_entitled(bid,sys) IS TRUE OR public.app_catalog_intake_entitled(bid,sys) IS TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF public.app_catalog_discount_valid(changes) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF changes->>'type' IN ('2x1','3x2','combo') AND changes->>'enabled'='true' AND NOT (public.app_catalog_food_promotions_allowed(bid) IS TRUE AND public.app_catalog_intake_entitled(bid,sys) IS TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(changes->'productIds') v WHERE NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id::text=v AND p.active)) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF changes->>'type'='combo' AND changes->>'enabled'='true' THEN
   SELECT br.id INTO branch FROM public.app_branches br WHERE br.business_id=bid AND br.active AND br.is_main ORDER BY br.id LIMIT 1;
   IF branch IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
   parts:=public.app_catalog_combo_parts(bid,branch,changes,false);
   IF parts IS NULL THEN RETURN jsonb_build_object('error','invalid'); END IF;
   SELECT sum((x->>'quantity')::numeric*(x->>'price')::numeric) INTO normal_total FROM jsonb_array_elements(parts) x;
   IF normal_total IS NULL OR (changes->>'amount')::numeric>normal_total THEN RETURN jsonb_build_object('error','invalid'); END IF;
  END IF;
  IF pid IS NULL THEN
   IF (SELECT count(*) FROM public.app_catalog_promotions p WHERE p.business_id=bid)>=100 THEN RETURN jsonb_build_object('error','capacity'); END IF;
   INSERT INTO public.app_catalog_promotions(business_id,definition) VALUES(bid,changes) RETURNING id INTO saved;
  ELSE
   UPDATE public.app_catalog_promotions SET definition=changes,updated_at=now() WHERE business_id=bid AND id=pid RETURNING id INTO saved;
   IF saved IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  END IF;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,public.app_context_user_id(),'catalog.promotion_saved','promotion',saved::text,jsonb_build_object('name',changes->>'name','type',changes->>'type','enabled',changes->'enabled'));
 ELSIF pid IS NOT NULL THEN RETURN jsonb_build_object('error','invalid');
 END IF;
 RETURN jsonb_build_object('promotions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'definition',p.definition,'active',public.app_catalog_promotion_active(p.definition,clock_timestamp()),'updatedAt',p.updated_at) ORDER BY p.updated_at DESC,p.id) FROM public.app_catalog_promotions p WHERE p.business_id=bid),'[]'::jsonb),'savedId',saved,'multibuyAvailable',public.app_catalog_food_promotions_allowed(bid) IS TRUE AND public.app_catalog_intake_entitled(bid,sys) IS TRUE,'comboAvailable',public.app_catalog_food_promotions_allowed(bid) IS TRUE AND public.app_catalog_intake_entitled(bid,sys) IS TRUE);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text,sys text,part text,by_id boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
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
 schedule_status:=public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',quote_at);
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
 IF part='data' AND products IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(CASE WHEN q.offer ? 'promotionId' THEN x.product||q.offer ELSE x.product END || CASE WHEN orders_entitled AND public.app_catalog_food_promotions_allowed(b.id) IS TRUE AND coalesce(profile->>'salesMode','orders')='orders' AND jsonb_typeof(x.product->'price')='number' AND NOT (x.product ? 'menuSpec') THEN jsonb_build_object('multibuy',public.app_catalog_multibuy_offer(b.id,(x.product->>'id')::uuid,(x.product->>'price')::numeric,quote_at)) ELSE '{}'::jsonb END ORDER BY x.ord),'[]'::jsonb) INTO products
  FROM jsonb_array_elements(products) WITH ORDINALITY x(product,ord)
  CROSS JOIN LATERAL (SELECT CASE WHEN jsonb_typeof(x.product->'price')='number' AND NOT (x.product ? 'menuSpec') THEN public.app_catalog_discount_quote(b.id,(x.product->>'id')::uuid,(x.product->>'price')::numeric,quote_at) ELSE '{}'::jsonb END AS offer) q;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
 live_menu boolean:=false; spec jsonb; quoted jsonb; selection_key text; total_qty numeric; menu_snapshot jsonb:='[]'::jsonb; promo_snapshot jsonb:='[]'::jsonb; offer jsonb; quote_at timestamptz; multibuy jsonb; multi_quote jsonb; line_amount numeric; expected_amount numeric; use_multi boolean;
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
 quote_at:=clock_timestamp();
 local_day:=(quote_at AT TIME ZONE 'America/Asuncion')::date;
 IF public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',quote_at)->>'open' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','closed'); END IF;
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
 -- Requests use the explicitly published ERP IDs; stock remains unreserved until sale.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,subtotal,total,notes,idempotency_key)
 VALUES(v_order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,subtotal,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired IS NOT NULL THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT bid,v_order_id,x.product_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(product_id uuid,description text,quantity numeric,unit_price numeric);
 IF jsonb_array_length(promo_snapshot)>0 THEN
  INSERT INTO public.app_catalog_offer_receipts(business_id,order_id,lines,details) VALUES(bid,v_order_id,item_rows,jsonb_build_object('promotions',promo_snapshot));
 END IF;
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,v_order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash())||CASE WHEN jsonb_array_length(menu_snapshot)>0 THEN jsonb_build_object('menuSelections',menu_snapshot) ELSE '{}'::jsonb END||CASE WHEN jsonb_array_length(promo_snapshot)>0 THEN jsonb_build_object('promotionSelections',promo_snapshot) ELSE '{}'::jsonb END);
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_combo_parts(uuid,uuid,jsonb,boolean) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('135_catalog_combo_definitions') ON CONFLICT DO NOTHING;
