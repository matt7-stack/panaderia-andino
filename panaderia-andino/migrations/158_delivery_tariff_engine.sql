-- Pure, tenant-independent delivery tariff helpers. Does not enable a mode,
-- modify existing fees, accept an order or change existing commercial records.
-- A future owner-only settings route must validate the policy; order submission
-- must calculate its own subtotal and distance and enforce customer approval.
CREATE OR REPLACE FUNCTION public.app_catalog_delivery_policy_valid(policy jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog, public
AS $fn$
DECLARE mode text; band jsonb; previous_m numeric:=0; next_m numeric; fee numeric; k text; amount jsonb;
BEGIN
 IF jsonb_typeof(policy) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(policy) AS key WHERE key NOT IN ('mode','bands','outside','minimumSubtotal','freeFrom')) THEN RETURN false; END IF;
 mode:=policy->>'mode';
 IF mode IS NULL OR mode NOT IN ('fixed','distance','manual') THEN RETURN false; END IF;
 IF policy ? 'outside' AND (policy->>'outside' IS NULL OR policy->>'outside' NOT IN ('manual','unavailable')) THEN RETURN false; END IF;
 FOREACH k IN ARRAY ARRAY['minimumSubtotal','freeFrom'] LOOP
  IF policy ? k THEN
   amount:=policy->k;
   IF jsonb_typeof(amount) IS DISTINCT FROM 'number' THEN RETURN false; END IF;
   IF amount::text !~ '^[0-9]{1,10}$' OR (amount::text)::numeric>1000000000 THEN RETURN false; END IF;
  END IF;
 END LOOP;
 IF policy ? 'freeFrom' AND (policy->>'freeFrom')::numeric<coalesce((policy->>'minimumSubtotal')::numeric,0) THEN RETURN false; END IF;
 IF mode<>'distance' THEN RETURN NOT (policy ? 'bands'); END IF;
 IF jsonb_typeof(policy->'bands') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(policy->'bands') NOT BETWEEN 1 AND 20 THEN RETURN false; END IF;
 FOR band IN SELECT value FROM jsonb_array_elements(policy->'bands') LOOP
  IF jsonb_typeof(band) IS DISTINCT FROM 'object' THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_object_keys(band) AS key WHERE key NOT IN ('maxMeters','fee')) THEN RETURN false; END IF;
  IF jsonb_typeof(band->'maxMeters') IS DISTINCT FROM 'number' OR jsonb_typeof(band->'fee') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  IF band->>'maxMeters' !~ '^[0-9]{1,8}$' OR band->>'fee' !~ '^[0-9]{1,7}$' THEN RETURN false; END IF;
  next_m:=(band->>'maxMeters')::numeric; fee:=(band->>'fee')::numeric;
  IF next_m<=previous_m OR next_m>20000000 OR fee>1000000 THEN RETURN false; END IF;
  previous_m:=next_m;
 END LOOP;
 RETURN true;
END $fn$;

CREATE OR REPLACE FUNCTION public.app_catalog_delivery_distance_m(origin_lat numeric,origin_lon numeric,dest_lat numeric,dest_lon numeric)
RETURNS integer LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog, public
AS $fn$
DECLARE a double precision;
BEGIN
 IF origin_lat IS NULL OR origin_lon IS NULL OR dest_lat IS NULL OR dest_lon IS NULL OR
 origin_lat NOT BETWEEN -90 AND 90 OR dest_lat NOT BETWEEN -90 AND 90 OR origin_lon NOT BETWEEN -180 AND 180 OR dest_lon NOT BETWEEN -180 AND 180 THEN RETURN NULL; END IF;
 a:=power(sin(radians((dest_lat-origin_lat)::double precision)/2),2)+cos(radians(origin_lat::double precision))*cos(radians(dest_lat::double precision))*power(sin(radians((dest_lon-origin_lon)::double precision)/2),2);
 -- Round up to the meter; inclusive upper bounds, no gaps or overlaps.
 RETURN ceil(6371008.8*2*asin(sqrt(greatest(0::double precision,least(1::double precision,a))))::numeric)::integer;
END $fn$;

CREATE OR REPLACE FUNCTION public.app_catalog_delivery_tariff_quote(policy jsonb,legacy_fee numeric,subtotal numeric,distance_m integer)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO pg_catalog, public
AS $fn$
DECLARE rules jsonb:=coalesce(policy,'{"mode":"fixed"}'::jsonb); mode text; band jsonb; fee numeric; threshold numeric; minimum_amount numeric;
BEGIN
 IF NOT public.app_catalog_delivery_policy_valid(rules) OR subtotal IS NULL OR subtotal NOT BETWEEN 0 AND 1000000000 OR trunc(subtotal)<>subtotal THEN RETURN jsonb_build_object('state','invalid'); END IF;
 mode:=rules->>'mode'; minimum_amount:=coalesce((rules->>'minimumSubtotal')::numeric,0);
 IF subtotal<minimum_amount THEN RETURN jsonb_build_object('state','below_minimum','minimumSubtotal',minimum_amount); END IF;
 IF mode='manual' THEN RETURN jsonb_build_object('state','manual','reason','cashier_confirmation'); END IF;
 IF mode='distance' THEN
  IF distance_m IS NULL OR distance_m NOT BETWEEN 0 AND 20020000 THEN RETURN jsonb_build_object('state','location_required'); END IF;
  FOR band IN SELECT value FROM jsonb_array_elements(rules->'bands') LOOP
   IF distance_m<=(band->>'maxMeters')::integer THEN fee:=(band->>'fee')::numeric; EXIT; END IF;
  END LOOP;
  IF fee IS NULL THEN RETURN jsonb_build_object('state',coalesce(rules->>'outside','manual'),'reason','outside_coverage','distanceMeters',distance_m); END IF;
 ELSE
  IF legacy_fee IS NULL OR legacy_fee NOT BETWEEN 0 AND 1000000 OR trunc(legacy_fee)<>legacy_fee THEN RETURN jsonb_build_object('state','invalid'); END IF;
  fee:=legacy_fee;
 END IF;
 threshold:=(rules->>'freeFrom')::numeric;
 IF threshold IS NOT NULL AND subtotal>=threshold THEN fee:=0; END IF;
 IF subtotal+fee>1000000000 THEN RETURN jsonb_build_object('state','invalid'); END IF;
 RETURN jsonb_strip_nulls(jsonb_build_object('state','quoted','fee',fee,'total',subtotal+fee,'distanceMeters',CASE WHEN mode='distance' THEN distance_m ELSE NULL END,'mode',mode));
END $fn$;
INSERT INTO public.schema_migrations(version) VALUES('158_delivery_tariff_engine') ON CONFLICT DO NOTHING;
