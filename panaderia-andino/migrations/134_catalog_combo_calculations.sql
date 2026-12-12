-- Exact combo price allocation for real inventory components.
-- Not exposed to the public checkout until component validation and UI are integrated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_food_promotions_allowed(bid uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(SELECT 1 FROM public.app_business_config c WHERE c.business_id=bid AND c.industry_key IN ('restaurantes','cafeterias_bares','panaderias','carnicerias_pollerias','fruterias_verdulerias'))
$f$;
CREATE OR REPLACE FUNCTION public.app_catalog_combo_quote(parts jsonb,combo_name text,combo_price numeric,combo_qty integer)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE x jsonb; pid text; pname text; ids text[]:=ARRAY[]::text[]; qty integer; stock numeric; price numeric; limit_qty integer:=99; original numeric:=0; combined numeric; total numeric; cumulative numeric:=0; allocated numeric:=0; amount numeric; base_price numeric; extra integer; line_rows jsonb:='[]'::jsonb; description text;
BEGIN
 IF jsonb_typeof(parts) IS DISTINCT FROM 'array' OR combo_name IS NULL OR length(btrim(combo_name)) NOT BETWEEN 1 AND 80 OR combo_name ~ '[[:cntrl:]]' OR combo_price IS NULL OR combo_price NOT BETWEEN 1 AND 1000000000 OR trunc(combo_price)<>combo_price OR combo_qty IS NULL OR combo_qty NOT BETWEEN 1 AND 99 THEN RETURN NULL; END IF;
 IF jsonb_array_length(parts) NOT BETWEEN 2 AND 20 THEN RETURN NULL; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(parts) LOOP
  IF jsonb_typeof(x) IS DISTINCT FROM 'object' OR jsonb_typeof(x->'productId') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'name') IS DISTINCT FROM 'string' OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number' OR coalesce(x->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(x->'price') IS DISTINCT FROM 'number' OR jsonb_typeof(x->'stock') IS DISTINCT FROM 'number' THEN RETURN NULL; END IF;
  pid:=x->>'productId';pname:=x->>'name';qty:=(x->>'quantity')::int;price:=(x->>'price')::numeric;stock:=(x->>'stock')::numeric;
  IF pid !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR pid=ANY(ids) OR length(btrim(pname)) NOT BETWEEN 1 AND 100 OR pname ~ '[[:cntrl:]]' OR qty NOT BETWEEN 1 AND 99 OR price NOT BETWEEN 1 AND 1000000000 OR trunc(price)<>price OR stock<0 THEN RETURN NULL; END IF;
  ids:=array_append(ids,pid);
  original:=original+qty*price;
  limit_qty:=least(limit_qty,least(99,floor(stock/qty))::int,99/qty);
 END LOOP;
 IF combo_price>original OR combo_qty>limit_qty THEN RETURN NULL; END IF;
 total:=combo_qty*combo_price;combined:=combo_qty*original;
 IF total>1000000000 THEN RETURN NULL; END IF;
 -- Cumulative proportional allocation ensures the exact combo price is retained.
 -- At most two price lines per component distribute integer rounding remainders.
 FOR x IN SELECT value FROM jsonb_array_elements(parts) ORDER BY value->>'productId' LOOP
  pid:=x->>'productId';pname:=x->>'name';qty:=(x->>'quantity')::int*combo_qty;price:=(x->>'price')::numeric;
  description:=pname||' · Combo: '||combo_name;
  cumulative:=cumulative+qty*price;
  amount:=floor(total*cumulative/combined)-allocated;
  allocated:=allocated+amount;
  base_price:=floor(amount/qty);extra:=(amount-base_price*qty)::int;
  IF qty>extra THEN line_rows:=line_rows||jsonb_build_array(jsonb_build_object('product_id',pid,'description',description,'quantity',qty-extra,'unit_price',base_price,'line_total',(qty-extra)*base_price)); END IF;
  IF extra>0 THEN line_rows:=line_rows||jsonb_build_array(jsonb_build_object('product_id',pid,'description',description,'quantity',extra,'unit_price',base_price+1,'line_total',extra*(base_price+1))); END IF;
 END LOOP;
 IF allocated<>total OR public.app_catalog_offer_lines_match(line_rows,line_rows,total) IS NOT TRUE THEN RETURN NULL; END IF;
 RETURN jsonb_build_object('name',combo_name,'quantity',combo_qty,'unitPrice',combo_price,'originalPrice',original,'total',total,'discountTotal',combined-total,'orderLimit',limit_qty,'lines',line_rows);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_food_promotions_allowed(uuid),public.app_catalog_combo_quote(jsonb,text,numeric,integer) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('134_catalog_combo_calculations') ON CONFLICT DO NOTHING;
