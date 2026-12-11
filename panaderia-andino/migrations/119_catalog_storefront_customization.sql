-- Storefront presentation preferences and safe Google Maps links. No data rewrite.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Catalog migration requires trusted owner'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_profile_valid(p jsonb,primary_phone text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE key text; lim int; item jsonb; seen text[]:=ARRAY[]::text[]; num text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>12000 THEN RETURN false; END IF;
 IF (p-ARRAY['headline','description','hours','address','city','deliveryInfo','instagram','color','latitude','longitude','contacts','mapUrl','sections','template','layout','salesMode','showPrices','showStock','about','branchesInfo','faq'])<>'{}'::jsonb THEN RETURN false; END IF;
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
 RETURN true;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_profile_valid(jsonb,text) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text,sys text,part text,by_id boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; b public.businesses%ROWTYPE; logo text; color text; products jsonb; profile jsonb;
BEGIN
 IF part IS NULL OR part NOT IN ('page','data','logo') OR key IS NULL OR length(key)>80 THEN RETURN NULL; END IF;
 IF by_id IS TRUE THEN
  IF key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE business_id=key::uuid;
 ELSE
  IF key !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE catalog_slug=key;
 END IF;
 IF NOT FOUND OR cfg.catalog_slug IS NULL OR NOT cfg.catalog_orders_enabled OR NOT public.app_catalog_intake_entitled(cfg.business_id,sys) OR jsonb_array_length(cfg.catalog_product_ids)=0 THEN RETURN NULL; END IF;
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
 IF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description',coalesce(cm.description,''),'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,'price',CASE WHEN profile->>'showPrices'='false' AND coalesce(profile->>'salesMode','orders')<>'orders' THEN NULL ELSE p.sale_price END,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1) ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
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
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'items') LOOP
  product_key:=item->>'productId';
  IF product_key IS NULL OR product_key !~ '^[a-zA-Z0-9_-]{1,100}$' OR product_key=ANY(seen) OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(item->'expectedPrice') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedPrice','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  seen:=array_append(seen,product_key);qty:=(item->>'quantity')::int;
  IF qty NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF NOT cfg.catalog_product_ids ? product_key THEN RETURN jsonb_build_object('error','changed'); END IF;
  SELECT ep.id,ep.name,ep.sale_price,coalesce(i.stock,0) AS stock INTO p
  FROM public.app_products ep LEFT JOIN public.app_branch_inventory i ON i.business_id=ep.business_id AND i.branch_id=branch AND i.product_id=ep.id
  WHERE ep.business_id=bid AND ep.id::text=product_key AND ep.active FOR SHARE OF ep;
  IF NOT FOUND OR p.stock<qty THEN RETURN jsonb_build_object('error','changed'); END IF;
  product_name:=left(p.name,100);price:=p.sale_price;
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
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,v_order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash()));
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM PUBLIC;
INSERT INTO public.schema_migrations(version) VALUES('119_catalog_storefront_customization') ON CONFLICT DO NOTHING;
