DO $qa$
DECLARE a text:='11111111-1111-4111-8111-111111111112'; b text:='11111111-1111-4111-8111-111111111113'; c text:='11111111-1111-4111-8111-111111111114';
 g jsonb; visible jsonb; profile jsonb; result jsonb;
BEGIN
 g:=jsonb_build_array(jsonb_build_object('name','Remeras','items',jsonb_build_array(jsonb_build_object('productId',a,'label','Azul M'),jsonb_build_object('productId',b,'label','Negra L'),jsonb_build_object('productId',c,'label','Privada XL'))));
 visible:=jsonb_build_array(jsonb_build_object('id',a,'category','Ropa','price',35000,'available',true),jsonb_build_object('id',b,'category','Ropa','price',40000,'available',false));
 profile:='{"headline":"","description":"","hours":"","address":"","city":"","deliveryInfo":"","instagram":"","color":"","latitude":null,"longitude":null,"contacts":[]}'::jsonb;
 IF public.app_catalog_profile_valid(profile,'') IS NOT TRUE OR public.app_catalog_profile_valid(profile||jsonb_build_object('variantGroups',g),'') IS NOT TRUE THEN RAISE EXCEPTION 'Valid profile rejected'; END IF;
 result:=public.app_catalog_public_variants(g,visible);
 IF jsonb_array_length(result)<>1 OR jsonb_array_length(result->0->'items')<>2 OR result::text LIKE '%'||c||'%' OR result::text LIKE '%Privada XL%' THEN RAISE EXCEPTION 'Unpublished variant leaked'; END IF;
 IF result#>>'{0,items,1,productId}' IS DISTINCT FROM b OR result::text LIKE '%35000%' OR result::text LIKE '%40000%' THEN RAISE EXCEPTION 'SKU or price projection mismatch'; END IF;
 IF public.app_catalog_public_variants(g,jsonb_build_array(visible->0))<>'[]'::jsonb THEN RAISE EXCEPTION 'Group with only one public item'; END IF;
 IF public.app_catalog_public_variants(g,jsonb_build_array(visible->0,(visible->1)||'{"menuSpec":{}}'::jsonb))<>'[]'::jsonb THEN RAISE EXCEPTION 'Menu product incorrectly grouped'; END IF;
 IF public.app_catalog_public_variants(g,jsonb_build_array(visible->0,(visible->1)||'{"category":"Otra"}'::jsonb))<>'[]'::jsonb THEN RAISE EXCEPTION 'Cross-category group'; END IF;
 IF public.app_catalog_variant_groups_valid(g||g) IS TRUE OR public.app_catalog_variant_groups_valid(jsonb_set(g,'{0,items,1,productId}',to_jsonb(a))) IS TRUE OR public.app_catalog_variant_groups_valid(jsonb_set(g,'{0,items,1,label}',to_jsonb('azul m'::text))) IS TRUE OR public.app_catalog_variant_groups_valid(jsonb_set(g,'{0,items,1,price}','1')) IS TRUE THEN RAISE EXCEPTION 'Invalid group accepted'; END IF;
 RAISE NOTICE 'PASS variants: profile validation, published-only filtering, no private labels, menu isolation, distinct SKUs';
END $qa$;
