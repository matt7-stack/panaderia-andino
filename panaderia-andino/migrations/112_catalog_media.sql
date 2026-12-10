-- Public media, separated from private business and inventory data.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Catalog migration requires trusted owner'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_media (
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 asset_key text NOT NULL CHECK(asset_key='cover' OR asset_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
 description text NOT NULL DEFAULT '' CHECK(char_length(description)<=300),
 promotion text NOT NULL DEFAULT '' CHECK(char_length(promotion)<=80),
 featured boolean NOT NULL DEFAULT false CHECK(asset_key<>'cover' OR NOT featured),
 image text CHECK(image IS NULL OR octet_length(image)<=245800),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,asset_key)
);
ALTER TABLE public.app_catalog_media ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_media FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_media FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_image_valid(v text,k text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE bytes bytea; kind text; max_bytes int;
BEGIN
 max_bytes:=CASE WHEN k='cover' THEN 180*1024 ELSE 96*1024 END;
 IF v IS NULL OR octet_length(v)>245800 OR v !~ '^data:image/(jpeg|webp|png);base64,[A-Za-z0-9+/]+={0,2}$' THEN RETURN false; END IF;
 kind:=split_part(split_part(v,';',1),'/',2);
 BEGIN bytes:=decode(split_part(v,',',2),'base64'); EXCEPTION WHEN OTHERS THEN RETURN false; END;
 IF octet_length(bytes)<16 OR octet_length(bytes)>max_bytes THEN RETURN false; END IF;
 IF replace(encode(bytes,'base64'),E'\n','')<>split_part(v,',',2) THEN RETURN false; END IF;
 RETURN CASE kind WHEN 'jpeg' THEN substring(bytes FROM 1 FOR 3)=decode('ffd8ff','hex')
 WHEN 'png' THEN substring(bytes FROM 1 FOR 8)=decode('89504e470d0a1a0a','hex')
 WHEN 'webp' THEN substring(bytes FROM 1 FOR 4)=convert_to('RIFF','UTF8') AND substring(bytes FROM 9 FOR 4)=convert_to('WEBP','UTF8')
 ELSE false END;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_image_valid(text,text) FROM PUBLIC,mattsystem_app;
-- Resolve the effective active license on the server, never a client supplied plan.
CREATE OR REPLACE FUNCTION public.app_catalog_image_limit(bid uuid,sys text)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT coalesce((SELECT CASE l.plan WHEN 'basic' THEN 100 WHEN 'professional' THEN 250 WHEN 'enterprise' THEN 500 ELSE 0 END
 FROM public.app_licenses l WHERE l.business_id=bid AND lower(btrim(l.system_name))=lower(btrim(sys))
 AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
 ORDER BY l.created_at DESC,l.id DESC LIMIT 1),0)
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_image_limit(uuid,text) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_media_owner(bid uuid,sys text,changes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE k text; action text; d text; promo text; f boolean; newimage text; oldimage text; oldrow public.app_catalog_media%ROWTYPE;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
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
REVOKE ALL ON FUNCTION public.app_catalog_media_owner(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_media_owner(uuid,text,jsonb) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_public_asset(slug text,sys text,k text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; asset text;
BEGIN
 IF slug IS NULL OR length(slug)>80 OR slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR k IS NULL OR (k<>'cover' AND k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') THEN RETURN NULL; END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE catalog_slug=slug;
 IF NOT FOUND OR NOT cfg.catalog_orders_enabled OR public.app_catalog_intake_entitled(cfg.business_id,sys) IS NOT TRUE OR jsonb_array_length(cfg.catalog_product_ids)=0 THEN RETURN NULL; END IF;
 IF k<>'cover' THEN
  IF NOT (cfg.catalog_product_ids ? k) OR NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=cfg.business_id AND p.id=k::uuid AND p.active) THEN RETURN NULL; END IF;
 END IF;
 SELECT m.image INTO asset FROM public.app_catalog_media m WHERE m.business_id=cfg.business_id AND m.asset_key=k;
 RETURN asset;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_public_asset(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_public_asset(text,text,text) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF changes ? 'profile' AND public.app_catalog_profile_valid(changes->'profile',changes->>'whatsapp') IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF jsonb_typeof(changes->'deliveryFee') IS DISTINCT FROM 'number' OR coalesce(changes->>'deliveryFee','') !~ '^[0-9]{1,7}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (changes->>'deliveryFee')::numeric>1000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF jsonb_typeof(changes->'whatsapp') IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$'
   OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean'
   OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 result:=public.app_catalog_order_settings(bid,sys,changes);
 IF result ? 'error' THEN RETURN result; END IF;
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
 RETURN result||jsonb_build_object('slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee,'profile',cfg.catalog_profile,'imageLimit',public.app_catalog_image_limit(bid,sys),'imageCount',(SELECT count(*) FROM public.app_catalog_media m WHERE m.business_id=bid AND m.asset_key<>'cover' AND m.image IS NOT NULL),'mediaBytes',(SELECT coalesce(sum(octet_length(m.image)),0) FROM public.app_catalog_media m WHERE m.business_id=bid),'media',coalesce((SELECT jsonb_agg(jsonb_build_object('key',m.asset_key,'description',m.description,'promotion',m.promotion,'featured',m.featured,'hasImage',m.image IS NOT NULL) ORDER BY m.asset_key) FROM public.app_catalog_media m WHERE m.business_id=bid),'[]'::jsonb));
END $f$;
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
  -- Only deliberately published contact information is exposed.
  profile:=profile||jsonb_build_object('address',cfg.catalog_profile->>'address','phone','','city',cfg.catalog_profile->>'city',
   'headline',cfg.catalog_profile->>'headline','description',cfg.catalog_profile->>'description','hours',cfg.catalog_profile->>'hours',
   'deliveryInfo',cfg.catalog_profile->>'deliveryInfo','instagram',cfg.catalog_profile->>'instagram',
   'latitude',cfg.catalog_profile->'latitude','longitude',cfg.catalog_profile->'longitude',
   'color',CASE WHEN cfg.catalog_profile->>'color' IN ('#176b65','#24496b','#633d83','#8b4726','#414b56','#18181b','#9d174d') THEN cfg.catalog_profile->>'color' ELSE profile->>'color' END,
   'contacts',coalesce((SELECT jsonb_agg(jsonb_build_object('label',x.value->>'label','number',x.value->>'number') ORDER BY x.ordinality) FROM jsonb_array_elements(cfg.catalog_profile->'contacts') WITH ORDINALITY x(value,ordinality) WHERE x.value->>'number'<>cfg.catalog_whatsapp),'[]'::jsonb));
 END IF;
 profile:=profile||coalesce((SELECT jsonb_build_object('hasCover',m.image IS NOT NULL,'coverDescription',m.description,'promotion',m.promotion) FROM public.app_catalog_media m WHERE m.business_id=b.id AND m.asset_key='cover'),'{"hasCover":false,"coverDescription":"","promotion":""}'::jsonb);
 IF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description',coalesce(cm.description,''),'featured',coalesce(cm.featured,false),'promotion',coalesce(cm.promotion,''),'hasImage',cm.image IS NOT NULL,'price',p.sale_price,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1) ORDER BY coalesce(cm.featured,false) DESC,p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  LEFT JOIN public.app_catalog_media cm ON cm.business_id=p.business_id AND cm.asset_key=p.id::text
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',true,'products',coalesce(products,'[]'::jsonb));
END $f$;
INSERT INTO public.schema_migrations(version) VALUES('112_catalog_media') ON CONFLICT DO NOTHING;
