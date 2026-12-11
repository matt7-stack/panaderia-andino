-- Availability-only product photos reuse the existing catalog media quota.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_availability_media_entitled(bid uuid,sys text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(
  SELECT 1 FROM public.businesses b JOIN public.app_business_config c ON c.business_id=b.id
  WHERE b.id=bid AND b.active AND c.modules ? 'products'
  AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
  AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=bid AND lower(btrim(l.system_name))=lower(btrim(sys))
    AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) AND l.modules ? 'products')
  AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 ) AND public.app_catalog_image_limit(bid,sys)>0
$f$;
REVOKE ALL ON FUNCTION public.app_availability_media_entitled(uuid,text) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_availability_product_exists(bid uuid,k text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM public.app_state s
 CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'products')='array' THEN s.data->'products' ELSE '[]'::jsonb END) p
 WHERE s.business_id=bid AND p->>'id'=k AND coalesce(p->>'active','true')<>'false' AND nullif(btrim(p->>'name'),'') IS NOT NULL)
$f$;
REVOKE ALL ON FUNCTION public.app_availability_product_exists(uuid,text) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_availability_media_owner(bid uuid,sys text,k text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE image_value text; old_image text; action text; lim integer; used_count integer;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_availability_media_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF k IS NULL OR k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF changes IS NOT NULL THEN
  PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
  IF NOT FOUND OR public.app_availability_media_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  PERFORM 1 FROM public.app_state WHERE business_id=bid FOR SHARE;
 END IF;
 IF public.app_availability_product_exists(bid,k) IS NOT TRUE THEN RETURN jsonb_build_object('error','not_found'); END IF;
 lim:=public.app_catalog_image_limit(bid,sys);
 SELECT image INTO old_image FROM public.app_catalog_media WHERE business_id=bid AND asset_key=k;
 SELECT count(*) INTO used_count FROM public.app_catalog_media WHERE business_id=bid AND asset_key<>'cover' AND image IS NOT NULL;
 IF changes IS NULL THEN RETURN jsonb_build_object('key',k,'image',old_image,'hasImage',old_image IS NOT NULL,'imageCount',used_count,'imageLimit',lim); END IF;
 IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR octet_length(changes::text)>140000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 action:=changes->>'imageAction';
 IF action='replace' THEN
  image_value:=changes->>'image';
  IF public.app_catalog_image_valid(image_value,k) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF old_image IS NULL AND used_count>=lim THEN RETURN jsonb_build_object('error','capacity'); END IF;
  IF old_image IS NULL AND NOT EXISTS(SELECT 1 FROM public.app_catalog_media WHERE business_id=bid AND asset_key=k)
   AND (SELECT count(*) FROM public.app_catalog_media WHERE business_id=bid)>=501 THEN RETURN jsonb_build_object('error','capacity'); END IF;
  INSERT INTO public.app_catalog_media(business_id,asset_key,image) VALUES(bid,k,image_value)
   ON CONFLICT(business_id,asset_key) DO UPDATE SET image=EXCLUDED.image,updated_at=now();
  IF old_image IS NULL THEN used_count:=used_count+1; END IF;
 ELSIF action='remove' THEN
  UPDATE public.app_catalog_media SET image=NULL,updated_at=now() WHERE business_id=bid AND asset_key=k AND image IS NOT NULL;
  image_value:=NULL;
  IF old_image IS NOT NULL THEN used_count:=used_count-1; END IF;
 ELSE RETURN jsonb_build_object('error','invalid'); END IF;
 RETURN jsonb_build_object('key',k,'hasImage',image_value IS NOT NULL,'imageCount',used_count,'imageLimit',lim);
END $f$;
REVOKE ALL ON FUNCTION public.app_availability_media_owner(uuid,text,text,jsonb) FROM PUBLIC,mattsystem_app;
GRANT EXECUTE ON FUNCTION public.app_availability_media_owner(uuid,text,text,jsonb) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_availability_media_public(bid uuid,sys text,k text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE result jsonb;
BEGIN
 IF public.app_catalog_legacy_allowed(bid) IS NOT TRUE OR public.app_availability_media_entitled(bid,sys) IS NOT TRUE THEN RETURN NULL; END IF;
 IF k IS NULL THEN
  SELECT coalesce(jsonb_agg(m.asset_key),'[]'::jsonb) INTO result
  FROM public.app_state s
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'products')='array' THEN s.data->'products' ELSE '[]'::jsonb END) p
  JOIN public.app_catalog_media m ON m.business_id=s.business_id AND m.asset_key=p->>'id' AND m.asset_key<>'cover' AND m.image IS NOT NULL
  WHERE s.business_id=bid AND coalesce(p->>'active','true')<>'false' AND nullif(btrim(p->>'name'),'') IS NOT NULL;
  RETURN jsonb_build_object('keys',result);
 END IF;
 IF k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR public.app_availability_product_exists(bid,k) IS NOT TRUE THEN RETURN NULL; END IF;
 SELECT jsonb_build_object('image',image) INTO result FROM public.app_catalog_media WHERE business_id=bid AND asset_key=k AND image IS NOT NULL;
 RETURN result;
END $f$;
REVOKE ALL ON FUNCTION public.app_availability_media_public(uuid,text,text) FROM PUBLIC,mattsystem_app;
GRANT EXECUTE ON FUNCTION public.app_availability_media_public(uuid,text,text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('116_availability_product_photos') ON CONFLICT DO NOTHING;
