-- Public storefront identity and manual payment coordination.
-- Apply after 107 and 108, only as trusted migration owner.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN
  RAISE EXCEPTION 'Catalog migration requires the trusted migration owner';
 END IF;
END $guard$;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_slug text CHECK(catalog_slug IS NULL OR (length(catalog_slug)<=80 AND catalog_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'));
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_whatsapp text NOT NULL DEFAULT '' CHECK(catalog_whatsapp='' OR catalog_whatsapp ~ '^[1-9][0-9]{7,14}$');
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_pickup boolean NOT NULL DEFAULT true;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_delivery boolean NOT NULL DEFAULT true;
ALTER TABLE public.app_delivery_orders ADD COLUMN IF NOT EXISTS catalog_payment_preference text CHECK(catalog_payment_preference IS NULL OR catalog_payment_preference IN ('cash','transfer'));
CREATE UNIQUE INDEX IF NOT EXISTS app_business_config_catalog_slug_unique ON public.app_business_config(catalog_slug) WHERE catalog_slug IS NOT NULL;

CREATE OR REPLACE FUNCTION public.app_catalog_owner(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT public.app_context_is_valid() AND public.app_context_business_id()=bid AND NOT public.app_context_is_platform_admin()
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=bid AND u.active AND u.role='admin' AND NOT u.is_platform_admin)
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_owner(uuid) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes->'whatsapp') IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$'
   OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean'
   OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 result:=public.app_catalog_order_settings(bid,sys,changes);
 IF result ? 'error' THEN RETURN result; END IF;
 IF changes IS NOT NULL THEN
  UPDATE public.app_business_config SET catalog_whatsapp=changes->>'whatsapp',catalog_pickup=(changes->>'pickup')::boolean,catalog_delivery=(changes->>'delivery')::boolean WHERE business_id=bid RETURNING * INTO cfg;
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
 RETURN result||jsonb_build_object('slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_named_settings(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_named_settings(uuid,text,jsonb) TO mattsystem_app;

-- The public lookup is restricted to a single published storefront, not a tenant-wide context.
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
 profile:=jsonb_build_object('id',b.id,'name',left(b.name,140),'address',left(coalesce(b.address,''),200),'phone',left(coalesce(b.phone,''),60),'slug',cfg.catalog_slug,'hasLogo',logo IS NOT NULL,'color',CASE WHEN color IN ('#176b65','#24496b','#633d83','#8b4726','#414b56') THEN color ELSE '#176b65' END,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery);
 IF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description','','price',p.sale_price,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1) ORDER BY p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',true,'products',coalesce(products,'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_public_profile(text,text,text,boolean) TO mattsystem_app;

-- Payment preference is NOT a payment; money, stock and cash are unchanged by intake.
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order_v2(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; preference text; existing boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 preference:=payload->>'paymentPreference';
 IF preference IS NULL OR preference NOT IN ('cash','transfer') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId')) INTO existing;
 IF NOT existing THEN
  IF cfg.catalog_slug IS NULL OR NOT cfg.catalog_orders_enabled THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  IF (payload->>'method'='pickup' AND NOT cfg.catalog_pickup) OR (payload->>'method'='delivery' AND NOT cfg.catalog_delivery) OR (preference='transfer' AND cfg.catalog_whatsapp='') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 END IF;
 result:=public.app_catalog_submit_order(bid,sys,payload);
 IF NOT (result ? 'error') AND result->>'duplicate'='false' THEN
  UPDATE public.app_delivery_orders SET catalog_payment_preference=preference WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
 END IF;
 RETURN result;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_submit_order_v2(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_submit_order_v2(uuid,text,jsonb) TO mattsystem_app;
-- Only the guarded wrapper is callable by the runtime role.
REVOKE EXECUTE ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM mattsystem_app;
REVOKE EXECUTE ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) FROM mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_legacy_allowed(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid
 AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()
 AND EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_business_config c WHERE c.business_id=bid AND (c.catalog_slug IS NOT NULL OR c.catalog_orders_enabled))
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_legacy_allowed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_legacy_allowed(uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('109_catalog_public_identity') ON CONFLICT DO NOTHING;
