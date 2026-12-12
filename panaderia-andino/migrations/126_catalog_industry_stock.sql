-- Catalog industry and real stock projections. License entitlements remain unchanged.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_gastronomy_allowed(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM public.app_business_config c WHERE c.business_id=bid AND c.industry_key IN ('restaurantes','cafeterias_bares'))
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_gastronomy_allowed(uuid) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_display_products(bid uuid,ids jsonb,hide_prices boolean)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $f$
 WITH availability AS (
  SELECT DISTINCT ON (v->>'id') v->>'id' AS key,v AS item
  FROM public.app_state st CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'products')='array' THEN st.data->'products' ELSE '[]'::jsonb END) v
  WHERE st.business_id=bid AND jsonb_typeof(v)='object' AND v->>'id' IS NOT NULL
  ORDER BY v->>'id',v->>'name'
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),
 'description',coalesce(nullif(cm.description,''),left(a.item->>'description',300),''),
 'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,
 'price',CASE WHEN hide_prices THEN NULL ELSE p.sale_price END,
 'available',coalesce(i.stock,0)>0,'orderLimit',least(99,greatest(0,floor(coalesce(i.stock,0))))::int)
 ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
 FROM public.app_products p
 LEFT JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
 LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
 LEFT JOIN availability a ON a.key=p.id::text
 LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
 WHERE p.business_id=bid AND p.active AND (a.item IS NULL OR coalesce(a.item->>'active','true')<>'false') AND (ids IS NULL OR ids ? p.id::text)
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_display_products(uuid,jsonb,boolean) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text,sys text,part text,by_id boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; b public.businesses%ROWTYPE; logo text; color text; products jsonb; profile jsonb; live_menu boolean:=false; orders_entitled boolean:=false;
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
 SELECT public.app_catalog_gastronomy_allowed(b.id) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config mc WHERE mc.business_id=b.id AND mc.live_type='gastronomic') INTO live_menu;
 IF live_menu AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN profile:=profile||jsonb_build_object('menuType','gastronomic'); END IF;
 IF part='data' AND NOT orders_entitled THEN
  products:=public.app_catalog_display_products(b.id,cfg.catalog_product_ids,profile->>'showPrices'='false');
 ELSIF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description',coalesce(cm.description,''),'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,'price',CASE WHEN profile->>'showPrices'='false' AND coalesce(profile->>'salesMode','orders')<>'orders' THEN NULL ELSE p.sale_price END,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1,'orderLimit',least(99,greatest(0,floor(coalesce(i.stock,0))))::int)||CASE WHEN live_menu AND coalesce(profile->>'salesMode','orders')='orders' AND md.published_spec IS NOT NULL THEN jsonb_build_object('menuSpec',md.published_spec) ELSE '{}'::jsonb END ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
  LEFT JOIN public.app_catalog_menu_drafts md ON live_menu AND md.business_id=p.business_id AND md.product_id=p.id
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_menu_draft_owner(bid uuid,sys text,k text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE kind text; live_kind text; draft jsonb; product_key uuid; action text; cfg public.app_business_config%ROWTYPE; published_count int:=0; draft_count int:=0; changed_count int:=0;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_catalog_gastronomy_allowed(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF k IS NOT NULL THEN
  IF k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  product_key:=k::uuid;
  IF NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=product_key AND p.active) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 END IF;
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR octet_length(changes::text)>23000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  -- Serialize edits for this business with catalog configuration changes.
  SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  action:=changes->>'action';
  IF action='type' THEN
   IF (changes-ARRAY['action','type'])<>'{}'::jsonb OR jsonb_typeof(changes->'type') IS DISTINCT FROM 'string' OR changes->>'type' NOT IN ('commercial','gastronomic') THEN RETURN jsonb_build_object('error','invalid'); END IF;
   INSERT INTO public.app_catalog_menu_config(business_id,menu_type) VALUES(bid,changes->>'type')
   ON CONFLICT(business_id) DO UPDATE SET menu_type=EXCLUDED.menu_type,updated_at=now();
  ELSIF action='product' THEN
   IF product_key IS NULL OR changes->>'key' IS DISTINCT FROM k OR (changes-ARRAY['action','key','spec'])<>'{}'::jsonb OR public.app_catalog_menu_spec_valid(changes->'spec') IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF NOT EXISTS(SELECT 1 FROM public.app_catalog_menu_config WHERE business_id=bid AND menu_type='gastronomic') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
   IF NOT EXISTS(SELECT 1 FROM public.app_catalog_menu_drafts WHERE business_id=bid AND product_id=product_key) AND (SELECT count(*) FROM public.app_catalog_menu_drafts WHERE business_id=bid)>=500 THEN RETURN jsonb_build_object('error','capacity'); END IF;
   INSERT INTO public.app_catalog_menu_drafts(business_id,product_id,spec) VALUES(bid,product_key,changes->'spec')
   ON CONFLICT(business_id,product_id) DO UPDATE SET spec=EXCLUDED.spec,updated_at=now();
  ELSIF action='publish' THEN
   IF k IS NOT NULL OR (changes-ARRAY['action','confirmed'])<>'{}'::jsonb OR changes->'confirmed' IS DISTINCT FROM 'true'::jsonb THEN RETURN jsonb_build_object('error','invalid'); END IF;
   SELECT menu_type,live_type INTO kind,live_kind FROM public.app_catalog_menu_config WHERE business_id=bid;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
   IF kind<>live_kind AND EXISTS(SELECT 1 FROM public.app_delivery_orders o WHERE o.business_id=bid AND o.status IN ('pending','confirmed','preparing','ready','out_for_delivery')) THEN RETURN jsonb_build_object('error','active_orders'); END IF;
   IF kind='gastronomic' THEN
    IF NOT cfg.catalog_orders_enabled OR cfg.catalog_slug IS NULL OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' OR jsonb_array_length(cfg.catalog_product_ids)=0 THEN RETURN jsonb_build_object('error','catalog_inactive'); END IF;
    IF NOT EXISTS(SELECT 1 FROM public.app_catalog_menu_drafts d JOIN public.app_products p ON p.business_id=d.business_id AND p.id=d.product_id AND p.active WHERE d.business_id=bid AND cfg.catalog_product_ids ? d.product_id::text) THEN RETURN jsonb_build_object('error','no_drafts'); END IF;
    IF EXISTS(SELECT 1 FROM public.app_catalog_menu_drafts d JOIN public.app_products p ON p.business_id=d.business_id AND p.id=d.product_id AND p.active WHERE d.business_id=bid AND cfg.catalog_product_ids ? d.product_id::text AND public.app_catalog_menu_spec_valid(d.spec) IS NOT TRUE) THEN RETURN jsonb_build_object('error','invalid'); END IF;
    UPDATE public.app_catalog_menu_drafts d SET published_spec=CASE WHEN cfg.catalog_product_ids ? d.product_id::text AND EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=d.product_id AND p.active) THEN d.spec ELSE NULL END WHERE d.business_id=bid;
   ELSE
    UPDATE public.app_catalog_menu_drafts SET published_spec=NULL WHERE business_id=bid;
   END IF;
   UPDATE public.app_catalog_menu_config SET live_type=kind,updated_at=now() WHERE business_id=bid;
  ELSE RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT menu_type,live_type INTO kind,live_kind FROM public.app_catalog_menu_config WHERE business_id=bid;
 SELECT count(*)::int,count(*) FILTER(WHERE published_spec IS NOT NULL)::int,count(*) FILTER(WHERE spec IS DISTINCT FROM published_spec)::int INTO draft_count,published_count,changed_count FROM public.app_catalog_menu_drafts WHERE business_id=bid;
 IF product_key IS NOT NULL THEN SELECT spec INTO draft FROM public.app_catalog_menu_drafts WHERE business_id=bid AND product_id=product_key; END IF;
 RETURN jsonb_build_object('type',coalesce(kind,'commercial'),'key',k,'spec',draft,'draftOnly',true,'liveType',coalesce(live_kind,'commercial'),'draftCount',draft_count,'publishedCount',published_count,'changedCount',changed_count);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_menu_draft_owner(uuid,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_menu_draft_owner(uuid,text,text,jsonb) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_kitchen_board(bid uuid,sys text,branch uuid,op text,oid uuid DEFAULT NULL,next_status text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE uid uuid:=public.app_context_user_id(); actor public.app_users%ROWTYPE; o public.app_delivery_orders%ROWTYPE;
 enabled boolean:=false; kitchen boolean:=false; delivery boolean:=false; operate boolean:=false; queue jsonb; truncated boolean:=false;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 kitchen:=actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.kitchen":true}'::jsonb,false);
 delivery:=actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false) OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false);
 IF NOT (kitchen OR delivery) OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=branch AND b.active) OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT public.app_catalog_gastronomy_allowed(bid) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config c WHERE c.business_id=bid AND c.live_type='gastronomic') INTO enabled;
 IF enabled THEN enabled:=public.app_catalog_intake_entitled(bid,sys) IS TRUE; END IF;
 operate:=kitchen AND public.app_user_can_operate_branch(bid,branch) IS TRUE;
 IF op='info' THEN RETURN jsonb_build_object('enabled',enabled,'canView',enabled AND kitchen,'canOperate',enabled AND operate); END IF;
 IF NOT kitchen THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF NOT enabled THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF op='queue' THEN
  -- Only the minimum kitchen projection; no customer, address, telephone, payment, price or audit payload.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'orderNumber',q.order_number,'status',q.status,
   'createdAt',q.created_at,'updatedAt',q.updated_at,'scheduledFor',q.scheduled_for,'notes',coalesce(q.notes,''),
   'items',coalesce((SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity) ORDER BY i.created_at,i.id)
      FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=q.id),'[]'::jsonb))
   ORDER BY CASE q.status WHEN 'confirmed' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,q.created_at,q.id),'[]'::jsonb)
  INTO queue
  FROM (SELECT d.id,d.order_number,d.status,d.created_at,d.updated_at,d.scheduled_for,d.notes
    FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.status IN ('confirmed','preparing','ready')
    ORDER BY CASE d.status WHEN 'confirmed' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,d.created_at,d.id LIMIT 200) q;
  SELECT count(*)>200 INTO truncated FROM (SELECT 1 FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.status IN ('confirmed','preparing','ready') LIMIT 201) a;
  RETURN jsonb_build_object('enabled',true,'canView',true,'canOperate',operate,'orders',queue,'truncated',truncated);
 ELSIF op='status' THEN
  IF NOT operate THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF oid IS NULL OR next_status IS NULL OR next_status NOT IN ('preparing','ready') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF o.status=next_status THEN RETURN jsonb_build_object('id',o.id,'status',o.status,'duplicate',true); END IF;
  IF NOT ((o.status='confirmed' AND next_status='preparing') OR (o.status='preparing' AND next_status='ready')) THEN RETURN jsonb_build_object('error','conflict'); END IF;
  UPDATE public.app_delivery_orders d SET status=next_status,updated_at=now() WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid;
  INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
   VALUES(bid,oid,uid,'status_'||next_status,jsonb_build_object('from',o.status,'to',next_status,'source','kitchen'));
  RETURN jsonb_build_object('id',o.id,'status',next_status,'duplicate',false);
 END IF;
 RETURN jsonb_build_object('error','invalid');
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_kitchen_board(uuid,text,uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_kitchen_board(uuid,text,uuid,text,uuid,text) TO mattsystem_app;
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
REVOKE ALL ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('126_catalog_industry_stock') ON CONFLICT DO NOTHING;
