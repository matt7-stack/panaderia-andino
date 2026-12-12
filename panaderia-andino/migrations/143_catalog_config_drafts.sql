-- Private catalog configuration drafts. Published settings are not changed until explicit publication.
CREATE TABLE IF NOT EXISTS public.app_catalog_config_drafts(
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 revision uuid NOT NULL DEFAULT gen_random_uuid(),
 base_state text NOT NULL CHECK(char_length(base_state)=32),
 settings jsonb NOT NULL CHECK(jsonb_typeof(settings)='object' AND octet_length(settings::text)<=180000),
 updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.app_catalog_config_drafts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_catalog_config_drafts FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_config_draft(bid uuid,sys text,action text,expected_revision uuid DEFAULT NULL,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE live jsonb; base text; d public.app_catalog_config_drafts%ROWTYPE; has_draft boolean; outcome jsonb; ids jsonb; result jsonb;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF action IS NULL OR action NOT IN ('get','save','discard','publish') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 -- Reuse the owner, catalog permission and license checks and lock on the live configuration.
 live:=public.app_catalog_named_settings(bid,sys,NULL);
 IF live IS NULL OR live ? 'error' THEN RETURN coalesce(live,jsonb_build_object('error','unavailable')); END IF;
 SELECT coalesce(jsonb_agg(x ORDER BY x),'[]'::jsonb) INTO ids FROM jsonb_array_elements_text(coalesce(live->'productIds','[]'::jsonb)) x;
 base:=md5(jsonb_build_object('enabled',live->'enabled','productIds',ids,'dailyLimit',live->'dailyLimit','whatsapp',live->'whatsapp','pickup',live->'pickup','delivery',live->'delivery','deliveryFee',live->'deliveryFee','profile',live->'profile','ordersAvailable',live->'ordersAvailable')::text);
 SELECT * INTO d FROM public.app_catalog_config_drafts WHERE business_id=bid FOR UPDATE;
 has_draft:=FOUND;
 IF action<>'get' AND (CASE WHEN has_draft THEN d.revision IS DISTINCT FROM expected_revision ELSE expected_revision IS NOT NULL END) THEN RETURN jsonb_build_object('error','conflict'); END IF;
 IF action='discard' THEN
  DELETE FROM public.app_catalog_config_drafts WHERE business_id=bid;
  RETURN jsonb_build_object('draft',NULL);
 ELSIF action='save' THEN
  IF has_draft AND d.base_state<>base THEN RETURN jsonb_build_object('error','conflict'); END IF;
  IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR octet_length(changes::text)>180000 OR (changes-ARRAY['enabled','productIds','dailyLimit','whatsapp','pickup','delivery','deliveryFee','profile'])<>'{}'::jsonb THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF jsonb_typeof(changes->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'productIds') IS DISTINCT FROM 'array' OR jsonb_typeof(changes->'dailyLimit') IS DISTINCT FROM 'number' OR coalesce(changes->>'dailyLimit','') !~ '^[0-9]{1,3}$' OR jsonb_typeof(changes->'deliveryFee') IS DISTINCT FROM 'number' OR coalesce(changes->>'deliveryFee','') !~ '^[0-9]{1,7}$' OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'whatsapp') IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (changes->>'dailyLimit')::int NOT BETWEEN 1 AND 200 OR (changes->>'deliveryFee')::numeric>1000000 OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) OR jsonb_array_length(changes->'productIds')>500 OR ((changes->>'enabled')::boolean AND jsonb_array_length(changes->'productIds')=0) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF public.app_catalog_profile_valid(changes->'profile',changes->>'whatsapp') IS NOT TRUE OR (live->>'ordersAvailable'='false' AND coalesce(changes#>>'{profile,salesMode}','orders') NOT IN ('browse','whatsapp')) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(changes->'productIds') x(value) WHERE jsonb_typeof(x.value) IS DISTINCT FROM 'string' OR NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.active AND p.id::text=x.value#>>'{}')) OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(changes->'productIds'))<>jsonb_array_length(changes->'productIds') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  INSERT INTO public.app_catalog_config_drafts(business_id,base_state,settings) VALUES(bid,base,changes)
   ON CONFLICT(business_id) DO UPDATE SET revision=gen_random_uuid(),base_state=EXCLUDED.base_state,settings=EXCLUDED.settings,updated_at=clock_timestamp()
   RETURNING * INTO d;
  has_draft:=true;
 ELSIF action='publish' THEN
  IF NOT has_draft THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF d.base_state<>base THEN RETURN jsonb_build_object('error','conflict'); END IF;
  -- Revalidate against current products and entitlements, using the existing publication path.
  outcome:=public.app_catalog_named_settings(bid,sys,d.settings);
  IF outcome IS NULL OR outcome ? 'error' THEN RETURN coalesce(outcome,jsonb_build_object('error','unavailable')); END IF;
  DELETE FROM public.app_catalog_config_drafts WHERE business_id=bid;
  RETURN jsonb_build_object('draft',NULL,'published',true,'slug',outcome->'slug');
 END IF;
 IF NOT has_draft THEN RETURN jsonb_build_object('draft',NULL); END IF;
 RETURN jsonb_build_object('draft',jsonb_build_object('revision',d.revision,'settings',d.settings,'updatedAt',d.updated_at,'conflict',d.base_state<>base));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_config_draft(uuid,text,text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_config_draft(uuid,text,text,uuid,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('143_catalog_config_drafts') ON CONFLICT DO NOTHING;
