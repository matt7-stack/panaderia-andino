-- Public catalog intake: disabled by default; only narrow signed-context functions.
-- Requires the database owner with BYPASSRLS. Does not change tenant RLS policies.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN
  RAISE EXCEPTION 'Catalog migration requires the trusted migration owner';
 END IF;
END $guard$;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_orders_enabled boolean NOT NULL DEFAULT false;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_daily_limit integer NOT NULL DEFAULT 30 CHECK(catalog_daily_limit BETWEEN 1 AND 200);

CREATE OR REPLACE FUNCTION public.app_catalog_intake_entitled(bid uuid,system_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(
 SELECT 1 FROM public.businesses b
 JOIN public.app_business_config c ON c.business_id=b.id
 JOIN public.app_business_addons a ON a.business_id=b.id AND a.module_key='delivery'
 JOIN public.app_module_catalog m ON m.module_key='delivery'
 WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 AND c.modules ? 'products' AND c.modules ? 'delivery'
 AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'
 AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim($2)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) AND l.modules ? 'products' AND l.modules ? 'delivery')
 AND EXISTS(SELECT 1 FROM public.app_branches br WHERE br.business_id=b.id AND br.is_main AND br.active)
 AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 )
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_intake_entitled(uuid,text) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_order_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE owner_access boolean; public_access boolean; cfg public.app_business_config%ROWTYPE; entitled boolean;
BEGIN
 owner_access:=public.app_context_is_valid() AND public.app_context_business_id()=bid
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=bid AND u.active AND u.role='admin' AND NOT u.is_platform_admin);
 public_access:=public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin();
 IF owner_access IS NOT TRUE AND public_access IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF changes IS NOT NULL AND owner_access IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
 entitled:=public.app_catalog_intake_entitled(bid,sys);
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'dailyLimit') IS DISTINCT FROM 'number' OR coalesce(changes->>'dailyLimit','') !~ '^[0-9]{1,3}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (changes->>'dailyLimit')::int NOT BETWEEN 1 AND 200 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF cfg.business_id IS NULL OR ((changes->>'enabled')::boolean AND NOT entitled) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  UPDATE public.app_business_config SET catalog_orders_enabled=(changes->>'enabled')::boolean,catalog_daily_limit=(changes->>'dailyLimit')::int,updated_at=now(),updated_by=public.app_context_user_id() WHERE business_id=bid RETURNING * INTO cfg;
 END IF;
 IF owner_access IS TRUE THEN RETURN jsonb_build_object('enabled',coalesce(cfg.catalog_orders_enabled,false),'dailyLimit',coalesce(cfg.catalog_daily_limit,30),'available',entitled,'accepting',coalesce(cfg.catalog_orders_enabled,false) AND entitled); END IF;
 RETURN jsonb_build_object('accepting',coalesce(cfg.catalog_orders_enabled,false) AND entitled);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(order_id::text,'-','')); request_key text; request_hash text;
 catalog jsonb; item jsonb; p jsonb; matching integer; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
 product_key text; product_name text; qty integer; price numeric; subtotal numeric:=0; d text; desired date;
 local_day date:=(now() AT TIME ZONE 'America/Asuncion')::date; method text; address text; notes text; recipient text; phone text;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF jsonb_typeof(payload) IS DISTINCT FROM 'object' OR length(payload::text)>20000 OR coalesce(payload->>'businessId','')<>bid::text OR coalesce(payload->>'requestId','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' OR jsonb_typeof(payload->'items') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF jsonb_array_length(payload->'items') NOT BETWEEN 1 AND 20 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 request_key:='catalog:'||(payload->>'requestId');
 request_hash:=encode(public.digest(payload::text,'sha256'),'hex');
 -- The same per-business row lock serializes intake, daily cap and idempotent retries.
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF cfg.business_id IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO old_order FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key=request_key;
 IF old_order.id IS NOT NULL THEN
  IF NOT EXISTS(SELECT 1 FROM public.app_delivery_events WHERE business_id=bid AND order_id=old_order.id AND event_type='catalog_created' AND details->>'requestHash'=request_hash) THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('orderNumber',old_order.order_number,'status',old_order.status,'subtotal',old_order.subtotal,'duplicate',true);
 END IF;
 IF NOT cfg.catalog_orders_enabled OR NOT public.app_catalog_intake_entitled(bid,sys) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF (SELECT count(*) FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key LIKE 'catalog:%' AND created_at >= (local_day::timestamp AT TIME ZONE 'America/Asuncion') AND created_at < ((local_day+1)::timestamp AT TIME ZONE 'America/Asuncion')) >= cfg.catalog_daily_limit THEN RETURN jsonb_build_object('error','capacity'); END IF;
 method:=payload->>'method'; recipient:=btrim(coalesce(payload->>'recipient','')); phone:=btrim(coalesce(payload->>'phone','')); address:=btrim(coalesce(payload->>'address','')); notes:=btrim(coalesce(payload->>'notes','')); d:=coalesce(payload->>'date','');
 IF method IS NULL OR method NOT IN ('pickup','delivery') OR length(recipient) NOT BETWEEN 2 AND 100 OR length(phone) NOT BETWEEN 6 AND 30 OR phone !~ '^\+?[0-9 ()-]+$' OR length(regexp_replace(phone,'[^0-9]','','g')) NOT BETWEEN 6 AND 18 OR length(notes)>300 OR (method='delivery' AND length(address) NOT BETWEEN 3 AND 200) OR concat(recipient,phone,address,notes) ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF d<>'' THEN
  IF d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN desired:=d::date; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN jsonb_build_object('error','invalid'); END;
  IF desired<local_day OR desired>local_day+365 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT data->'products' INTO catalog FROM public.app_state WHERE business_id=bid FOR SHARE;
 IF jsonb_typeof(catalog) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','changed'); END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'items') LOOP
  product_key:=item->>'productId';
  IF product_key IS NULL OR product_key !~ '^[a-zA-Z0-9_-]{1,100}$' OR product_key=ANY(seen) OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(item->'expectedPrice') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedPrice','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  seen:=array_append(seen,product_key);qty:=(item->>'quantity')::int;
  IF qty NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT count(*) INTO matching FROM jsonb_array_elements(catalog) x WHERE x->>'id'=product_key;
  IF matching<>1 THEN RETURN jsonb_build_object('error','changed'); END IF;
  SELECT x INTO p FROM jsonb_array_elements(catalog) x WHERE x->>'id'=product_key;
  product_name:=left(btrim(coalesce(p->>'name','')),100);
  IF product_name='' OR p->>'active'='false' OR (CASE WHEN jsonb_typeof(p->'available')='boolean' THEN p->>'available'='true' WHEN coalesce(p->>'stock','') ~ '^[0-9]{1,12}(\.[0-9]{1,6})?$' THEN (p->>'stock')::numeric>0 ELSE false END) IS NOT TRUE OR coalesce(p->>'price','') !~ '^[0-9]{1,10}(\.0{1,6})?$' THEN RETURN jsonb_build_object('error','changed'); END IF;
  price:=(p->>'price')::numeric;
  IF price NOT BETWEEN 1 AND 1000000000 OR price<>(item->>'expectedPrice')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
  subtotal:=subtotal+qty*price;
  IF subtotal>1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  item_rows:=item_rows||jsonb_build_array(jsonb_build_object('description',product_name,'quantity',qty,'unit_price',price));
 END LOOP;
 SELECT id INTO branch FROM public.app_branches WHERE business_id=bid AND is_main AND active ORDER BY id LIMIT 1 FOR SHARE;
 IF branch IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 -- The simple public catalog has independent identifiers, not ERP inventory IDs.
 -- Free-text order items are deliberate; never fabricate an ERP product association.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,subtotal,total,notes,idempotency_key)
 VALUES(order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,subtotal,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired IS NOT NULL THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,description,quantity,unit_price,line_total)
 SELECT bid,order_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(description text,quantity numeric,unit_price numeric);
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog'));
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_order_status(bid uuid,request_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE result jsonb;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT jsonb_build_object('orderNumber',o.order_number,'status',o.status,'subtotal',o.subtotal)
 INTO result FROM public.app_delivery_orders o WHERE o.business_id=bid AND o.idempotency_key='catalog:'||request_id::text AND EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='catalog_created');
 RETURN coalesce(result,jsonb_build_object('error','not_found'));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_order_status(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_order_status(uuid,uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('107_catalog_public_orders') ON CONFLICT DO NOTHING;
