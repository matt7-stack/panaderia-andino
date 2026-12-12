-- Exact multibuy calculations, deliberately not exposed to order intake until the
-- payment, stock and frontend protocol are integrated together.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_multibuy_quote(original numeric,qty integer,kind text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE group_size integer; free_qty integer; paid_qty integer;
BEGIN
 IF original IS NULL OR original NOT BETWEEN 1 AND 1000000000 OR trunc(original)<>original OR qty IS NULL OR qty NOT BETWEEN 1 AND 99 OR kind IS NULL OR kind NOT IN ('2x1','3x2') THEN RETURN NULL; END IF;
 group_size:=CASE kind WHEN '2x1' THEN 2 ELSE 3 END;
 free_qty:=qty/group_size;paid_qty:=qty-free_qty;
 RETURN jsonb_build_object('type',kind,'quantity',qty,'paidQuantity',paid_qty,'freeQuantity',free_qty,'originalPrice',original,'total',paid_qty*original,'discountTotal',free_qty*original);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_multibuy_lines(pid uuid,product_name text,original numeric,qty integer,kind text)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE q jsonb; rows jsonb;
BEGIN
 IF pid IS NULL OR product_name IS NULL OR length(btrim(product_name)) NOT BETWEEN 1 AND 100 OR product_name ~ '[[:cntrl:]]' THEN RETURN NULL; END IF;
 q:=public.app_catalog_multibuy_quote(original,qty,kind);
 IF q IS NULL THEN RETURN NULL; END IF;
 rows:=jsonb_build_array(jsonb_build_object('product_id',pid,'description',product_name,'quantity',(q->>'paidQuantity')::int,'unit_price',original,'line_total',(q->>'total')::numeric));
 IF (q->>'freeQuantity')::int>0 THEN
  rows:=rows||jsonb_build_array(jsonb_build_object('product_id',pid,'description',product_name||' · Bonificación '||kind,'quantity',(q->>'freeQuantity')::int,'unit_price',0,'line_total',0));
 END IF;
 RETURN rows;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_multibuy_quote(numeric,integer,text),public.app_catalog_multibuy_lines(uuid,text,numeric,integer,text) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('131_catalog_multibuy_calculations') ON CONFLICT DO NOTHING;
