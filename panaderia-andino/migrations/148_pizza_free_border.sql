-- Match the reserved pizza template's server validation. The stored quote already calls this validator.
-- Do not change old menus or product prices.
CREATE OR REPLACE FUNCTION public.app_catalog_menu_spec_valid(spec jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  -- The reserved pizza template always requires exactly one free border choice.
  -- Keep existing non-template options (including priced extras) unchanged.
  IF gid='ms-pizza-border-free-v1' THEN
   IF g->>'label' IS DISTINCT FROM 'Borde' OR g->>'kind' IS DISTINCT FROM 'options'
      OR nmin<>1 OR nmax<>1 OR g->>'pricing' IS DISTINCT FROM 'sum'
      OR jsonb_array_length(g->'options')<>2
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(g->'options') x
        WHERE x->>'id' NOT IN ('with-border','without-border')
          OR x->>'label' IS DISTINCT FROM (CASE x->>'id' WHEN 'with-border' THEN 'Con borde' ELSE 'Sin borde' END)
          OR (x->>'extra')::numeric<>0 OR x->'bySize' IS DISTINCT FROM '{}'::jsonb
          OR x->'available' IS DISTINCT FROM 'true'::jsonb)
   THEN RETURN false; END IF;
  END IF;
 END LOOP;
 RETURN true;
EXCEPTION WHEN OTHERS THEN RETURN false;
END $function$;

INSERT INTO public.schema_migrations(version) VALUES('148_pizza_free_border') ON CONFLICT DO NOTHING;
