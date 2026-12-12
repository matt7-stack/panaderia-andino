-- Per-business storefront permission, independent from licensed modules and publication.
-- Existing businesses retain access by default. Only a verified platform administrator
-- may change the permission. Never delete catalog data or change pricing.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_permissions (
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 enabled boolean NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 updated_by uuid
);
ALTER TABLE public.app_catalog_permissions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_permissions FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_permission_enabled(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT bid IS NOT NULL AND coalesce((SELECT p.enabled FROM public.app_catalog_permissions p WHERE p.business_id=bid),true)
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_permission_enabled(uuid) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_permission_admin(bid uuid,requested boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_is_platform_admin() AND public.app_context_user_id() IS NOT NULL) IS NOT TRUE THEN
  RETURN jsonb_build_object('error','forbidden');
 END IF;
 PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF requested IS NOT NULL THEN
  INSERT INTO public.app_catalog_permissions(business_id,enabled,updated_by)
  VALUES(bid,requested,public.app_context_user_id())
  ON CONFLICT(business_id) DO UPDATE SET enabled=EXCLUDED.enabled,updated_at=now(),updated_by=EXCLUDED.updated_by;
 END IF;
 RETURN jsonb_build_object('businessId',bid,'enabled',public.app_catalog_permission_enabled(bid));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_permission_admin(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_permission_admin(uuid,boolean) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_permission_current(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT CASE WHEN (public.app_context_is_valid() AND public.app_context_user_id() IS NOT NULL
 AND (public.app_context_business_id()=bid OR public.app_context_is_platform_admin())) IS TRUE
 THEN public.app_catalog_permission_enabled(bid) ELSE false END
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_permission_current(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_permission_current(uuid) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_display_published(cfg public.app_business_config,sys text)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $f$
 SELECT public.app_catalog_permission_enabled(cfg.business_id) AND cfg.catalog_slug IS NOT NULL AND coalesce(cfg.catalog_orders_enabled,false)
 AND jsonb_array_length(coalesce(cfg.catalog_product_ids,'[]'::jsonb))>0
 AND (public.app_catalog_intake_entitled(cfg.business_id,sys) OR
      (cfg.catalog_profile->>'salesMode' IN ('browse','whatsapp') AND public.app_availability_media_entitled(cfg.business_id,sys)))
$f$;

CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text; orders_entitled boolean; display_entitled boolean; ids jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_permission_enabled(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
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

CREATE OR REPLACE FUNCTION public.app_catalog_media_owner(bid uuid,sys text,changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE k text; action text; d text; promo text; f boolean; newimage text; oldimage text; oldrow public.app_catalog_media%ROWTYPE;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_permission_enabled(bid) IS NOT TRUE OR (public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE AND public.app_availability_media_entitled(bid,sys) IS NOT TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR octet_length(changes::text)>248000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 k:=changes->>'key';action:=changes->>'imageAction';d:=changes->>'description';promo:=changes->>'promotion';
 IF k IS NULL OR (k<>'cover' AND k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') OR action IS NULL OR action NOT IN ('keep','remove','replace') OR jsonb_typeof(changes->'description') IS DISTINCT FROM 'string' OR jsonb_typeof(changes->'promotion') IS DISTINCT FROM 'string' OR jsonb_typeof(changes->'featured') IS DISTINCT FROM 'boolean' OR char_length(d)>300 OR char_length(promo)>80 OR d ~ '[[:cntrl:]]' OR promo ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF k<>'cover' THEN
  IF NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=k::uuid AND p.active) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 END IF;
 f:=k<>'cover' AND (changes->>'featured')::boolean;
 SELECT * INTO oldrow FROM public.app_catalog_media WHERE business_id=bid AND asset_key=k;
 oldimage:=oldrow.image;
 IF action='replace' THEN
  newimage:=changes->>'image';
  IF public.app_catalog_image_valid(newimage,k) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF k<>'cover' AND oldimage IS NULL AND (SELECT count(*) FROM public.app_catalog_media WHERE business_id=bid AND asset_key<>'cover' AND image IS NOT NULL)>=public.app_catalog_image_limit(bid,sys) THEN RETURN jsonb_build_object('error','capacity'); END IF;
 ELSIF action='remove' THEN newimage:=NULL;
 ELSE newimage:=oldimage; END IF;
 IF oldrow.business_id IS NULL AND (SELECT count(*) FROM public.app_catalog_media WHERE business_id=bid)>=501 THEN RETURN jsonb_build_object('error','capacity'); END IF;
 INSERT INTO public.app_catalog_media(business_id,asset_key,description,promotion,featured,image)
 VALUES(bid,k,d,promo,f,newimage)
 ON CONFLICT(business_id,asset_key) DO UPDATE SET description=EXCLUDED.description,promotion=EXCLUDED.promotion,featured=EXCLUDED.featured,image=EXCLUDED.image,updated_at=now();
 RETURN jsonb_build_object('key',k,'description',d,'promotion',promo,'featured',f,'hasImage',newimage IS NOT NULL);
END $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_menu_draft_owner(bid uuid,sys text,k text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE kind text; live_kind text; draft jsonb; product_key uuid; action text; cfg public.app_business_config%ROWTYPE; published_count int:=0; draft_count int:=0; changed_count int:=0;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_catalog_permission_enabled(bid) IS NOT TRUE OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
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

CREATE OR REPLACE FUNCTION public.app_catalog_promotions_owner(bid uuid,sys text,pid uuid DEFAULT NULL,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE saved uuid; cfg public.app_business_config%ROWTYPE; branch uuid; parts jsonb; normal_total numeric;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_permission_enabled(bid) IS NOT TRUE OR NOT (public.app_availability_media_entitled(bid,sys) IS TRUE OR public.app_catalog_intake_entitled(bid,sys) IS TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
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

CREATE OR REPLACE FUNCTION public.app_catalog_legacy_allowed(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT public.app_catalog_permission_enabled(bid) AND public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid
 AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()
 AND EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_business_config c WHERE c.business_id=bid AND (c.catalog_slug IS NOT NULL OR c.catalog_orders_enabled))
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
$f$;

CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
 live_menu boolean:=false; spec jsonb; quoted jsonb; selection_key text; total_qty numeric; menu_snapshot jsonb:='[]'::jsonb; promo_snapshot jsonb:='[]'::jsonb; offer jsonb; quote_at timestamptz; multibuy jsonb; multi_quote jsonb; line_amount numeric; expected_amount numeric; use_multi boolean; combo_def jsonb; combo_parts jsonb; combo_quote jsonb; combo_id uuid;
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
 -- All components and individually purchased items share the same physical stock.
 IF jsonb_array_length(item_rows) NOT BETWEEN 1 AND 40 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF EXISTS(SELECT 1 FROM (SELECT (x->>'product_id')::uuid AS pid,sum((x->>'quantity')::numeric) AS required_qty FROM jsonb_array_elements(item_rows) x GROUP BY 1) q
 LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=branch AND i.product_id=q.pid
 LEFT JOIN public.app_products p ON p.business_id=bid AND p.id=q.pid
 WHERE q.required_qty>99 OR i.stock IS NULL OR i.stock<q.required_qty OR p.active IS DISTINCT FROM true) THEN RETURN jsonb_build_object('error','changed'); END IF;
 IF jsonb_array_length(promo_snapshot)>0 AND public.app_catalog_offer_lines_match(item_rows,item_rows,subtotal) IS NOT TRUE THEN RETURN jsonb_build_object('error','changed'); END IF;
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

CREATE OR REPLACE FUNCTION public.app_catalog_profile_valid(p jsonb,primary_phone text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE key text; lim int; item jsonb; seen text[]:=ARRAY[]::text[]; num text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>12000 THEN RETURN false; END IF;
 IF (p-ARRAY['headline','description','hours','address','city','deliveryInfo','instagram','color','latitude','longitude','contacts','mapUrl','sections','template','layout','salesMode','showPrices','showStock','about','branchesInfo','faq','schedule'])<>'{}'::jsonb THEN RETURN false; END IF;
 FOR key,lim IN SELECT * FROM (VALUES ('headline',100),('description',400),('hours',180),('address',200),('city',100),('deliveryInfo',300),('instagram',30),('color',7)) AS limits(k,n) LOOP
  IF jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR char_length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]' THEN RETURN false; END IF;
 END LOOP;
 IF (p->>'instagram') !~ '^([A-Za-z0-9_.]{1,30})?$' OR (p->>'color') !~ '^(#[0-9A-Fa-f]{6})? THEN RETURN false; END IF;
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
END $f$; THEN RETURN false; END IF;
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
   'color',CASE WHEN (cfg.catalog_profile->>'color') ~ '^#[0-9A-Fa-f]{6} THEN cfg.catalog_profile->>'color' ELSE profile->>'color' END,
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
 IF part='data' AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN
  products:=coalesce(products,'[]'::jsonb)||public.app_catalog_public_combos(b.id,quote_at);
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $f$; THEN cfg.catalog_profile->>'color' ELSE profile->>'color' END,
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
 IF part='data' AND orders_entitled AND coalesce(profile->>'salesMode','orders')='orders' THEN
  products:=coalesce(products,'[]'::jsonb)||public.app_catalog_public_combos(b.id,quote_at);
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',orders_entitled AND coalesce(profile->>'salesMode','orders')='orders','products',coalesce(products,'[]'::jsonb),'schedule',schedule_status);
END $f$;

INSERT INTO public.schema_migrations(version) VALUES('137_catalog_permission') ON CONFLICT DO NOTHING;
