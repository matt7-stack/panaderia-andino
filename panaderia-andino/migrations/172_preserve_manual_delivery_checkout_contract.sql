-- Keep public checkout semantics stable: an active manual-only tariff is invalid online.
-- Internal cashier overrides remain possible only when the tariff is inactive/draft
-- and the authenticated caller has delivery.price_override permission.
CREATE OR REPLACE FUNCTION public.app_catalog_checkout_delivery_quote(profile jsonb, fixed_fee numeric, method text, point jsonb, verified_subtotal numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog, public
AS $fn$
DECLARE rules jsonb; meters integer; result jsonb;
BEGIN
 IF method='pickup' THEN
  RETURN jsonb_build_object('state','quoted','fee',0,'total',verified_subtotal);
 END IF;
 IF method IS DISTINCT FROM 'delivery' THEN
  RETURN jsonb_build_object('state','invalid');
 END IF;
 IF profile->>'deliveryTariffActive' IS DISTINCT FROM 'true' THEN
  IF profile#>>'{deliveryTariffDraft,mode}' IN ('fixed','distance','manual') THEN
   RETURN jsonb_build_object('state','configuration_required');
  END IF;
  RETURN public.app_catalog_delivery_tariff_quote(NULL,fixed_fee,verified_subtotal,NULL);
 END IF;
 rules:=profile->'deliveryTariffDraft';
 IF public.app_catalog_delivery_policy_valid(rules) IS NOT TRUE THEN
  RETURN jsonb_build_object('state','invalid');
 END IF;
 IF rules->>'mode'='manual' THEN
  RETURN jsonb_build_object('state','manual','reason','cashier_confirmation');
 END IF;
 IF rules->>'mode' NOT IN ('fixed','distance') THEN
  RETURN jsonb_build_object('state','invalid');
 END IF;
 IF rules->>'mode'='distance' THEN
  IF public.app_catalog_delivery_location_valid(method,point) IS NOT TRUE THEN
   RETURN jsonb_build_object('state','location_required');
  END IF;
  IF jsonb_typeof(profile->'latitude') IS DISTINCT FROM 'number'
     OR jsonb_typeof(profile->'longitude') IS DISTINCT FROM 'number'
     OR (profile ? 'sections' AND NOT (profile->'sections' ? 'location')) THEN
   RETURN jsonb_build_object('state','configuration_required');
  END IF;
  meters:=public.app_catalog_delivery_distance_m(
   (profile->>'latitude')::numeric,(profile->>'longitude')::numeric,
   (point->>'latitude')::numeric,(point->>'longitude')::numeric
  );
 END IF;
 result:=public.app_catalog_delivery_tariff_quote(rules,fixed_fee,verified_subtotal,meters);
 RETURN result;
END
$fn$;

REVOKE ALL ON FUNCTION public.app_catalog_checkout_delivery_quote(jsonb,numeric,text,jsonb,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_checkout_delivery_quote(jsonb,numeric,text,jsonb,numeric) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('172_preserve_manual_delivery_checkout_contract') ON CONFLICT DO NOTHING;
