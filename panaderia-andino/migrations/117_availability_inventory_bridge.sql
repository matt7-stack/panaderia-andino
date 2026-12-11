-- Share Availability product UUIDs with ERP without manufacturing inventory.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_sync_availability_inventory(bid uuid,sys text,items jsonb,previous jsonb DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE item jsonb; prior jsonb; pid uuid; pname text; pcategory text; pprice numeric; added integer:=0; inserted integer;
BEGIN
 IF jsonb_typeof(items) IS DISTINCT FROM 'array' OR NOT EXISTS(
  SELECT 1 FROM public.businesses b JOIN public.app_business_config c ON c.business_id=b.id
  JOIN LATERAL (SELECT l.modules FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim(sys))
    AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) ORDER BY l.created_at DESC,l.id DESC LIMIT 1) lic ON TRUE
  WHERE b.id=bid AND b.active AND c.modules ? 'products' AND lic.modules ? 'products'
  AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 ) THEN RETURN 0; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(items) LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR coalesce(item->>'active','true')='false'
    OR coalesce(item->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
    OR jsonb_typeof(item->'name') IS DISTINCT FROM 'string' OR nullif(btrim(item->>'name'),'') IS NULL THEN CONTINUE; END IF;
  pid:=(item->>'id')::uuid;pname:=left(btrim(item->>'name'),120);pcategory:=nullif(left(btrim(coalesce(item->>'category','')),80),'');
  IF coalesce(item->>'price','0') !~ '^[0-9]{1,12}(\.[0-9]{1,6})?$' THEN CONTINUE; END IF;
  pprice:=coalesce(item->>'price','0')::numeric;
  prior:=NULL;
  IF jsonb_typeof(previous)='array' THEN
   SELECT value INTO prior FROM jsonb_array_elements(previous) WHERE value->>'id'=pid::text LIMIT 1;
  END IF;
  -- Match by UUID only; never overwrite or merge unrelated records by name.
  INSERT INTO public.app_products(id,business_id,name,category,unit,sale_price,cost_price,stock,min_stock)
  VALUES(pid,bid,pname,pcategory,'unidad',pprice,0,0,0) ON CONFLICT(id) DO NOTHING;
  GET DIAGNOSTICS inserted=ROW_COUNT;added:=added+inserted;
  IF inserted=0 AND prior IS NOT NULL AND (prior->>'name' IS DISTINCT FROM item->>'name' OR prior->>'category' IS DISTINCT FROM item->>'category' OR prior->>'price' IS DISTINCT FROM item->>'price') THEN
    UPDATE public.app_products SET
     name=CASE WHEN prior->>'name' IS DISTINCT FROM item->>'name' THEN pname ELSE name END,
     category=CASE WHEN prior->>'category' IS DISTINCT FROM item->>'category' THEN pcategory ELSE category END,
     sale_price=CASE WHEN prior->>'price' IS DISTINCT FROM item->>'price' THEN pprice ELSE sale_price END,updated_at=now()
    WHERE id=pid AND business_id=bid AND active;
  END IF;
 END LOOP;
 RETURN added;
END $f$;
REVOKE ALL ON FUNCTION public.app_sync_availability_inventory(uuid,text,jsonb,jsonb) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_availability_inventory_trigger()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE prior jsonb;
BEGIN
 IF TG_OP='UPDATE' THEN prior:=OLD.data->'products'; END IF;
 IF NEW.data->'products' IS NOT DISTINCT FROM prior THEN RETURN NEW; END IF;
 IF public.app_context_is_valid() IS NOT TRUE OR public.app_context_business_id() IS DISTINCT FROM NEW.business_id OR public.app_context_is_platform_admin() IS TRUE OR NOT EXISTS(
   SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=NEW.business_id AND u.active AND NOT u.is_platform_admin
   AND (u.role='admin' OR u.permissions->'products.manage'='true'::jsonb)
 ) THEN RETURN NEW; END IF;
 PERFORM public.app_sync_availability_inventory(NEW.business_id,'Mattsystem',NEW.data->'products',prior);
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.app_availability_inventory_trigger() FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE TRIGGER app_availability_inventory_bridge_v117 AFTER INSERT OR UPDATE OF data ON public.app_state
 FOR EACH ROW EXECUTE FUNCTION public.app_availability_inventory_trigger();
-- Backfill existing valid product UUIDs without modifying stock or old ERP records.
DO $backfill$ DECLARE s record; BEGIN
 FOR s IN SELECT business_id,data->'products' AS products FROM public.app_state WHERE jsonb_typeof(data->'products')='array' AND jsonb_array_length(data->'products')>0 LOOP
  PERFORM public.app_sync_availability_inventory(s.business_id,'Mattsystem',s.products,NULL);
 END LOOP;
END $backfill$;
INSERT INTO public.schema_migrations(version) VALUES('117_availability_inventory_bridge') ON CONFLICT DO NOTHING;
