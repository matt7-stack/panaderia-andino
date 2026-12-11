-- Publish saved menu variants atomically; switch modes only with no active orders.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Menu activation requires trusted owner'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_menu_draft_owner(bid uuid,sys text,k text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE kind text; live_kind text; draft jsonb; product_key uuid; action text; cfg public.app_business_config%ROWTYPE; published_count int:=0; draft_count int:=0; changed_count int:=0;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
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
INSERT INTO public.schema_migrations(version) VALUES('124_catalog_menu_activation') ON CONFLICT DO NOTHING;
