-- Publish only the explicitly selected pizza; preserve all unrelated menu drafts.
-- Keep the active-order safeguard for the first change of live menu modality.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Quick catalog publication requires trusted owner'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_quick_publish(bid uuid,sys text,k uuid,menu_spec jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; live jsonb; ids jsonb; changes jsonb; result jsonb; menu jsonb; failure jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_permission_enabled(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=k AND p.active) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 live:=public.app_catalog_named_settings(bid,sys,NULL);
 IF live IS NULL OR live ? 'error' OR live->>'available' IS DISTINCT FROM 'true' THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 -- First publication is explicitly confirmed by the owner. Never reopen a paused existing store.
 IF (cfg.catalog_orders_enabled IS NOT TRUE OR live->>'accepting' IS DISTINCT FROM 'true')
 AND NOT (cfg.catalog_orders_enabled IS NOT TRUE AND cfg.catalog_slug IS NULL AND jsonb_array_length(coalesce(cfg.catalog_product_ids,'[]'::jsonb))=0)
 THEN RETURN jsonb_build_object('error','catalog_inactive'); END IF;
 IF live->>'ordersAvailable' IS DISTINCT FROM 'true' AND coalesce(live#>>'{profile,salesMode}','') NOT IN ('browse','whatsapp') THEN RETURN jsonb_build_object('error','catalog_mode'); END IF;
 IF EXISTS(SELECT 1 FROM public.app_catalog_config_drafts d WHERE d.business_id=bid) THEN RETURN jsonb_build_object('error','draft_pending'); END IF;
 ids:=coalesce(cfg.catalog_product_ids,'[]'::jsonb);
 IF NOT (ids ? k::text) THEN ids:=ids||jsonb_build_array(k::text); END IF;
 IF jsonb_array_length(ids)>500 THEN RETURN jsonb_build_object('error','capacity'); END IF;
 IF menu_spec IS NOT NULL THEN
  IF public.app_catalog_gastronomy_allowed(bid) IS NOT TRUE OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' THEN RETURN jsonb_build_object('error','menu_mode'); END IF;
  IF public.app_catalog_menu_spec_valid(menu_spec) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  menu:=public.app_catalog_menu_draft_owner(bid,sys,NULL,NULL);
  IF menu IS NULL OR menu ? 'error' THEN RETURN coalesce(menu,jsonb_build_object('error','unavailable')); END IF;
  -- A pending switch away from gastronomy must still be explicitly resolved.
  IF menu->>'type'='commercial' AND menu->>'liveType'='gastronomic' THEN RETURN jsonb_build_object('error','menu_pending'); END IF;
  IF menu->>'liveType' IS DISTINCT FROM 'gastronomic' AND EXISTS(SELECT 1 FROM public.app_delivery_orders o WHERE o.business_id=bid AND o.status IN ('pending','confirmed','preparing','ready','out_for_delivery')) THEN RETURN jsonb_build_object('error','active_orders'); END IF;
 END IF;
 changes:=jsonb_build_object('enabled',true,'productIds',ids,'dailyLimit',live->'dailyLimit','whatsapp',live->'whatsapp','pickup',live->'pickup','delivery',live->'delivery','deliveryFee',live->'deliveryFee');
 IF jsonb_typeof(live->'profile')='object' THEN changes:=changes||jsonb_build_object('profile',live->'profile'); END IF;
 -- The nested exception block rolls back the settings and all menu changes on a returned error.
 BEGIN
  result:=public.app_catalog_named_settings(bid,sys,changes);
  IF result IS NULL OR result ? 'error' THEN failure:=coalesce(result,jsonb_build_object('error','unavailable')); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
  IF menu_spec IS NOT NULL THEN
   IF menu->>'type'='commercial' THEN
    result:=public.app_catalog_menu_draft_owner(bid,sys,NULL,jsonb_build_object('action','type','type','gastronomic'));
    IF result IS NULL OR result ? 'error' THEN failure:=coalesce(result,jsonb_build_object('error','unavailable')); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
   END IF;
   result:=public.app_catalog_menu_draft_owner(bid,sys,k::text,jsonb_build_object('action','product','key',k::text,'spec',menu_spec));
   IF result IS NULL OR result ? 'error' THEN failure:=coalesce(result,jsonb_build_object('error','unavailable')); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
   -- Do not invoke the bulk publisher: it would publish every other saved draft.
   SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
   IF NOT FOUND OR cfg.catalog_orders_enabled IS NOT TRUE OR cfg.catalog_slug IS NULL OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' OR NOT (cfg.catalog_product_ids ? k::text) THEN failure:=jsonb_build_object('error','catalog_inactive'); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
   UPDATE public.app_catalog_menu_drafts SET published_spec=spec,updated_at=now() WHERE business_id=bid AND product_id=k AND public.app_catalog_menu_spec_valid(spec) IS TRUE;
   IF NOT FOUND THEN failure:=jsonb_build_object('error','invalid'); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
   UPDATE public.app_catalog_menu_config SET live_type='gastronomic',updated_at=now() WHERE business_id=bid AND menu_type='gastronomic';
   IF NOT FOUND THEN failure:=jsonb_build_object('error','unavailable'); RAISE EXCEPTION USING ERRCODE='PMS01',MESSAGE='quick publication rejected'; END IF;
  END IF;
 EXCEPTION WHEN SQLSTATE 'PMS01' THEN RETURN coalesce(failure,jsonb_build_object('error','unavailable'));
 END;
 RETURN jsonb_build_object('published',true,'key',k);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_quick_publish(uuid,text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_quick_publish(uuid,text,uuid,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('169_catalog_publish_single_pizza') ON CONFLICT DO NOTHING;
