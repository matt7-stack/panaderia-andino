-- Resolve PL/pgSQL ambiguity between the app_private_carta parameter and app_catalog_media.asset_key.
-- This is a narrow read-only catalog fix; it does not change products, images, stock, orders, or publication state.
CREATE OR REPLACE FUNCTION public.app_private_carta(bid uuid, sys text, branch uuid, asset_key text DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 DECLARE
   requested_asset_key text := asset_key;
   uid uuid := public.app_context_user_id();
   actor public.app_users%ROWTYPE;
   branding jsonb;
   product_meta jsonb;
   asset text;
   display_name text;
   brand_color text;
   logo text;
 BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN
   RETURN jsonb_build_object('error','forbidden');
 END IF;
 SELECT * INTO actor FROM public.app_users u
 WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF NOT FOUND OR NOT (
   actor.role='admin'
   OR coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false)
   OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false)
 )
 OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE
 OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=branch AND b.active) THEN
   RETURN jsonb_build_object('error','forbidden');
 END IF;
 IF public.app_catalog_gastronomy_allowed(bid) IS NOT TRUE
 OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN
   RETURN jsonb_build_object('error','unavailable');
 END IF;
 IF requested_asset_key IS NOT NULL THEN
   IF requested_asset_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN
     RETURN jsonb_build_object('error','invalid');
   END IF;
   SELECT m.image INTO asset
   FROM public.app_catalog_media m
   JOIN public.app_products p
     ON p.business_id=m.business_id
    AND p.id::text=m.asset_key
    AND p.active
   WHERE m.business_id=bid
     AND m.asset_key=requested_asset_key;
   RETURN jsonb_build_object('image',asset);
 END IF;
 SELECT
   left(coalesce(nullif(s.data->'business'->>'brandName',''),nullif(b.name,''),'Mi negocio'),140),
   coalesce(nullif(c.catalog_profile->>'color',''),s.data->'business'->>'brandColor','#176b65'),
   CASE WHEN cb.business_id IS NOT NULL THEN cb.image ELSE s.data->'business'->>'logo' END
 INTO display_name,brand_color,logo
 FROM public.businesses b
 JOIN public.app_business_config c ON c.business_id=b.id
 LEFT JOIN public.app_state s ON s.business_id=b.id
 LEFT JOIN public.app_catalog_branding cb ON cb.business_id=b.id
 WHERE b.id=bid;
 IF brand_color IS NULL OR brand_color !~ '^#[0-9A-Fa-f]{6}$' THEN
   brand_color:='#176b65';
 END IF;
 IF logo IS NOT NULL AND (length(logo)>2000000 OR logo !~* '^data:image/(png|jpeg|webp|gif);base64,[a-z0-9+/=]+$') THEN
   logo:=NULL;
 END IF;
 SELECT coalesce(
   jsonb_agg(
     jsonb_build_object(
       'id',q.id,
       'description',coalesce(m.description,''),
       'hasImage',m.image IS NOT NULL,
       'menuSpec',coalesce(d.published_spec,d.spec)
     ) ORDER BY q.name,q.id
   ),
   '[]'::jsonb
 ) INTO product_meta
 FROM (
   SELECT p.id,p.name
   FROM public.app_products p
   WHERE p.business_id=bid AND p.active
   ORDER BY p.category NULLS LAST,p.name
   LIMIT 2000
 ) q
 LEFT JOIN public.app_catalog_media m ON m.business_id=bid AND m.asset_key=q.id::text
 LEFT JOIN public.app_catalog_menu_drafts d ON d.business_id=bid AND d.product_id=q.id;
 RETURN jsonb_build_object(
   'brand',jsonb_build_object('name',display_name,'color',brand_color,'logo',logo),
   'products',product_meta
 );
 END
$function$;

REVOKE ALL ON FUNCTION public.app_private_carta(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_private_carta(uuid,text,uuid,text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version)
VALUES('170_fix_private_carta_asset_key_ambiguity')
ON CONFLICT DO NOTHING;
