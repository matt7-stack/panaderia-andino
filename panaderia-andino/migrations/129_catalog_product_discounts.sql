-- Scheduled individual product discounts. No base-price mutation, no cron.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_promotions(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object' AND octet_length(definition::text)<=24000),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_catalog_promotions_business_idx ON public.app_catalog_promotions(business_id);
ALTER TABLE public.app_catalog_promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_promotions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_promotions FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_discount_valid(p jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE d jsonb; x jsonb; start_day date; end_day date; amount numeric;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR (p-ARRAY['name','type','enabled','startsOn','endsOn','days','open','close','productIds','amount'])<>'{}'::jsonb THEN RETURN false; END IF;
 IF jsonb_typeof(p->'name') IS DISTINCT FROM 'string' OR length(btrim(p->>'name')) NOT BETWEEN 1 AND 80 OR p->>'name' ~ '[[:cntrl:]]' OR jsonb_typeof(p->'type') IS DISTINCT FROM 'string' OR p->>'type' NOT IN ('percent','fixed','price') OR jsonb_typeof(p->'enabled') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 IF jsonb_typeof(p->'startsOn') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'endsOn') IS DISTINCT FROM 'string' OR p->>'startsOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR p->>'endsOn' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN false; END IF;
 start_day:=(p->>'startsOn')::date;end_day:=(p->>'endsOn')::date;
 IF start_day>end_day THEN RETURN false; END IF;
 IF jsonb_typeof(p->'days') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'productIds') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(p->'days') NOT BETWEEN 1 AND 7 OR jsonb_array_length(p->'productIds') NOT BETWEEN 1 AND 500 THEN RETURN false; END IF;
 IF (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'days') v)<>jsonb_array_length(p->'days') OR (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'productIds') v)<>jsonb_array_length(p->'productIds') THEN RETURN false; END IF;
 FOR d IN SELECT value FROM jsonb_array_elements(p->'days') LOOP
  IF jsonb_typeof(d) IS DISTINCT FROM 'number' OR d::text !~ '^[1-7]$' THEN RETURN false; END IF;
 END LOOP;
 FOR x IN SELECT value FROM jsonb_array_elements(p->'productIds') LOOP
  IF jsonb_typeof(x) IS DISTINCT FROM 'string' OR x#>>'{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN false; END IF;
 END LOOP;
 IF jsonb_typeof(p->'open') IS DISTINCT FROM 'string' OR jsonb_typeof(p->'close') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
 IF NOT ((p->>'open'='' AND p->>'close'='') OR (p->>'open' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND p->>'close' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND p->>'open'<>p->>'close')) THEN RETURN false; END IF;
 IF jsonb_typeof(p->'amount') IS DISTINCT FROM 'number' OR p->>'amount' !~ '^[0-9]{1,10}$' THEN RETURN false; END IF;
 amount:=(p->>'amount')::numeric;
 RETURN amount BETWEEN 1 AND CASE WHEN p->>'type'='percent' THEN 99 ELSE 1000000000 END;
EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow OR invalid_text_representation THEN RETURN false;
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_promotion_active(p jsonb,at_time timestamptz)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=pg_catalog,public AS $f$
DECLARE lt timestamp:=at_time AT TIME ZONE 'America/Asuncion'; day date; t time; a time; b time;
BEGIN
 IF public.app_catalog_discount_valid(p) IS NOT TRUE OR p->>'enabled'<>'true' THEN RETURN false; END IF;
 day:=lt::date;t:=lt::time;
 IF p->>'open'<>'' THEN
  a:=(p->>'open')::time;b:=(p->>'close')::time;
  IF a<b THEN IF NOT (t>=a AND t<b) THEN RETURN false; END IF;
  ELSE
   IF t<b THEN day:=day-1; ELSIF t<a THEN RETURN false; END IF;
  END IF;
 END IF;
 RETURN day BETWEEN (p->>'startsOn')::date AND (p->>'endsOn')::date AND (p->'days') @> jsonb_build_array(extract(isodow from day)::int);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_discount_value(original numeric,p jsonb)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $f$
 SELECT CASE WHEN original IS NULL OR original<1 OR original>1000000000 OR trunc(original)<>original THEN original ELSE
 greatest(1,least(original,CASE p->>'type' WHEN 'percent' THEN floor(original*(100-(p->>'amount')::numeric)/100) WHEN 'fixed' THEN original-(p->>'amount')::numeric WHEN 'price' THEN (p->>'amount')::numeric ELSE original END)) END
$f$;
CREATE OR REPLACE FUNCTION public.app_catalog_discount_quote(bid uuid,pid uuid,original numeric,at_time timestamptz)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $f$
 SELECT coalesce((SELECT jsonb_build_object('price',q.price,'originalPrice',original,'promotionId',q.id,'promotionName',q.definition->>'name')
 FROM (SELECT p.id,p.definition,public.app_catalog_discount_value(original,p.definition) price FROM public.app_catalog_promotions p WHERE p.business_id=bid AND p.definition->'productIds' ? pid::text AND public.app_catalog_promotion_active(p.definition,at_time)) q
 WHERE q.price<original ORDER BY q.price,q.id LIMIT 1),jsonb_build_object('price',original))
$f$;
CREATE OR REPLACE FUNCTION public.app_catalog_promotions_owner(bid uuid,sys text,pid uuid DEFAULT NULL,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE saved uuid; cfg public.app_business_config%ROWTYPE;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR NOT (public.app_availability_media_entitled(bid,sys) IS TRUE OR public.app_catalog_intake_entitled(bid,sys) IS TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF public.app_catalog_discount_valid(changes) IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(changes->'productIds') v WHERE NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id::text=v AND p.active)) THEN RETURN jsonb_build_object('error','invalid'); END IF;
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
 RETURN jsonb_build_object('promotions',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'definition',p.definition,'active',public.app_catalog_promotion_active(p.definition,clock_timestamp()),'updatedAt',p.updated_at) ORDER BY p.updated_at DESC,p.id) FROM public.app_catalog_promotions p WHERE p.business_id=bid),'[]'::jsonb),'savedId',saved);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_discount_valid(jsonb),public.app_catalog_promotion_active(jsonb,timestamptz),public.app_catalog_discount_value(numeric,jsonb),public.app_catalog_discount_quote(uuid,uuid,numeric,timestamptz),public.app_catalog_promotions_owner(uuid,text,uuid,jsonb) FROM PUBLIC,mattsystem_app;
GRANT EXECUTE ON FUNCTION public.app_catalog_promotions_owner(uuid,text,uuid,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('129_catalog_product_discounts') ON CONFLICT DO NOTHING;
