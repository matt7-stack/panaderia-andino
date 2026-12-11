-- Private, tenant-scoped drafts for menu variants. Does not enable ordering or modify existing catalog prices.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Menu draft migration requires trusted owner'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_menu_config(
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 menu_type text NOT NULL DEFAULT 'commercial' CHECK(menu_type IN ('commercial','gastronomic')),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.app_catalog_menu_drafts(
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 product_id uuid NOT NULL,
 spec jsonb NOT NULL CHECK(jsonb_typeof(spec)='object' AND octet_length(spec::text)<=22000),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,product_id)
);
ALTER TABLE public.app_catalog_menu_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_menu_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_menu_drafts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_menu_drafts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_menu_config,public.app_catalog_menu_drafts FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_menu_spec_valid(spec jsonb)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE s jsonb; g jsonb; o jsonb; pair record; sid text; gid text; oid text; sizes text[]:=ARRAY[]::text[]; groups text[]:=ARRAY[]::text[]; opts text[]; nmin int; nmax int; flavors int:=0;
BEGIN
 IF jsonb_typeof(spec) IS DISTINCT FROM 'object' OR octet_length(spec::text)>22000 OR (spec-ARRAY['sizes','groups','allowNotes'])<>'{}'::jsonb THEN RETURN false; END IF;
 IF jsonb_typeof(spec->'sizes') IS DISTINCT FROM 'array' OR jsonb_typeof(spec->'groups') IS DISTINCT FROM 'array' OR jsonb_typeof(spec->'allowNotes') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 IF jsonb_array_length(spec->'sizes')>8 OR jsonb_array_length(spec->'groups')>6 THEN RETURN false; END IF;
 FOR s IN SELECT value FROM jsonb_array_elements(spec->'sizes') LOOP
  IF jsonb_typeof(s) IS DISTINCT FROM 'object' OR (s-ARRAY['id','label','price','maxFlavors','available'])<>'{}'::jsonb THEN RETURN false; END IF;
  sid:=s->>'id';
  IF jsonb_typeof(s->'id') IS DISTINCT FROM 'string' OR sid !~ '^[a-z0-9][a-z0-9_-]{0,39}$' OR sid=ANY(sizes) THEN RETURN false; END IF;
  IF jsonb_typeof(s->'label') IS DISTINCT FROM 'string' OR length(s->>'label')>60 OR length(btrim(s->>'label'))<1 OR s->>'label' ~ '[[:cntrl:]]' THEN RETURN false; END IF;
  IF jsonb_typeof(s->'price') IS DISTINCT FROM 'number' OR s->>'price' !~ '^[1-9][0-9]{0,9}$' OR (s->>'price')::numeric>1000000000 THEN RETURN false; END IF;
  IF jsonb_typeof(s->'maxFlavors') IS DISTINCT FROM 'number' OR s->>'maxFlavors' !~ '^[1-4]$' OR jsonb_typeof(s->'available') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
  sizes:=array_append(sizes,sid);
 END LOOP;
 FOR g IN SELECT value FROM jsonb_array_elements(spec->'groups') LOOP
  IF jsonb_typeof(g) IS DISTINCT FROM 'object' OR (g-ARRAY['id','label','kind','min','max','pricing','options'])<>'{}'::jsonb THEN RETURN false; END IF;
  gid:=g->>'id';
  IF jsonb_typeof(g->'id') IS DISTINCT FROM 'string' OR gid !~ '^[a-z0-9][a-z0-9_-]{0,39}$' OR gid=ANY(groups) THEN RETURN false; END IF;
  groups:=array_append(groups,gid);
  IF jsonb_typeof(g->'label') IS DISTINCT FROM 'string' OR length(g->>'label')>80 OR length(btrim(g->>'label'))<1 OR g->>'label' ~ '[[:cntrl:]]' THEN RETURN false; END IF;
  IF jsonb_typeof(g->'kind') IS DISTINCT FROM 'string' OR g->>'kind' NOT IN ('flavors','options') OR jsonb_typeof(g->'pricing') IS DISTINCT FROM 'string' OR g->>'pricing' NOT IN ('sum','max') THEN RETURN false; END IF;
  IF jsonb_typeof(g->'min') IS DISTINCT FROM 'number' OR g->>'min' !~ '^[0-9]{1,2}$' OR jsonb_typeof(g->'max') IS DISTINCT FROM 'number' OR g->>'max' !~ '^[1-9][0-9]?$' THEN RETURN false; END IF;
  IF jsonb_typeof(g->'options') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  nmin:=(g->>'min')::int;nmax:=(g->>'max')::int;
  IF jsonb_array_length(g->'options') NOT BETWEEN 1 AND 20 OR nmin>nmax OR nmax>jsonb_array_length(g->'options') THEN RETURN false; END IF;
  IF g->>'kind'='flavors' THEN
   flavors:=flavors+1;
   IF flavors>1 OR nmax>4 OR EXISTS(SELECT 1 FROM jsonb_array_elements(spec->'sizes') a WHERE (a->>'maxFlavors')::int<nmin) THEN RETURN false; END IF;
  END IF;
  opts:=ARRAY[]::text[];
  FOR o IN SELECT value FROM jsonb_array_elements(g->'options') LOOP
   IF jsonb_typeof(o) IS DISTINCT FROM 'object' OR (o-ARRAY['id','label','extra','bySize','available'])<>'{}'::jsonb THEN RETURN false; END IF;
   oid:=o->>'id';
   IF jsonb_typeof(o->'id') IS DISTINCT FROM 'string' OR oid !~ '^[a-z0-9][a-z0-9_-]{0,39}$' OR oid=ANY(opts) THEN RETURN false; END IF;
   opts:=array_append(opts,oid);
   IF jsonb_typeof(o->'label') IS DISTINCT FROM 'string' OR length(o->>'label')>80 OR length(btrim(o->>'label'))<1 OR o->>'label' ~ '[[:cntrl:]]' THEN RETURN false; END IF;
   IF jsonb_typeof(o->'extra') IS DISTINCT FROM 'number' OR o->>'extra' !~ '^[0-9]{1,10}$' OR (o->>'extra')::numeric>1000000000 OR jsonb_typeof(o->'available') IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
   IF jsonb_typeof(o->'bySize') IS DISTINCT FROM 'object' THEN RETURN false; END IF;
   FOR pair IN SELECT key,value FROM jsonb_each(o->'bySize') LOOP
    IF NOT (pair.key=ANY(sizes)) OR jsonb_typeof(pair.value) IS DISTINCT FROM 'number' OR pair.value#>>'{}' !~ '^[0-9]{1,10}$' OR (pair.value#>>'{}')::numeric>1000000000 THEN RETURN false; END IF;
   END LOOP;
  END LOOP;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_menu_spec_valid(jsonb) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_menu_draft_owner(bid uuid,sys text,k text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE kind text; draft jsonb; product_key uuid; action text;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF k IS NOT NULL THEN
  IF k !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  product_key:=k::uuid;
  IF NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=product_key AND p.active) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 END IF;
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR octet_length(changes::text)>23000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  -- Serialize edits for this business with catalog configuration changes.
  PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  action:=changes->>'action';
  IF action='type' THEN
   IF (changes-ARRAY['action','type'])<>'{}'::jsonb OR jsonb_typeof(changes->'type') IS DISTINCT FROM 'string' OR changes->>'type' NOT IN ('commercial','gastronomic') THEN RETURN jsonb_build_object('error','invalid'); END IF;
   INSERT INTO public.app_catalog_menu_config(business_id,menu_type) VALUES(bid,changes->>'type')
   ON CONFLICT(business_id) DO UPDATE SET menu_type=EXCLUDED.menu_type,updated_at=now();
  ELSIF action='product' THEN
   IF product_key IS NULL OR changes->>'key' IS DISTINCT FROM k OR (changes-ARRAY['action','key','spec'])<>'{}'::jsonb OR public.app_catalog_menu_spec_valid(changes->'spec') IS NOT TRUE THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF NOT EXISTS(SELECT 1 FROM public.app_catalog_menu_config WHERE business_id=bid AND menu_type='gastronomic') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
   IF NOT EXISTS(SELECT 1 FROM public.app_catalog_menu_drafts WHERE business_id=bid AND product_id=product_key) AND (SELECT count(*) FROM public.app_catalog_menu_drafts WHERE business_id=bid)>=500 THEN RETURN jsonb_build_object('error','capacity'); END IF;
   INSERT INTO public.app_catalog_menu_drafts(business_id,product_id,spec) VALUES(bid,product_key,changes->'spec')
   ON CONFLICT(business_id,product_id) DO UPDATE SET spec=EXCLUDED.spec,updated_at=now();
  ELSE RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT menu_type INTO kind FROM public.app_catalog_menu_config WHERE business_id=bid;
 IF product_key IS NOT NULL THEN SELECT spec INTO draft FROM public.app_catalog_menu_drafts WHERE business_id=bid AND product_id=product_key; END IF;
 RETURN jsonb_build_object('type',coalesce(kind,'commercial'),'key',k,'spec',draft,'draftOnly',true);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_menu_draft_owner(uuid,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_menu_draft_owner(uuid,text,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('120_catalog_gastronomic_drafts') ON CONFLICT DO NOTHING;
