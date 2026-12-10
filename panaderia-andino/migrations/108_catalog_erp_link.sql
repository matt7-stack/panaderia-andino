-- Select explicit ERP products; order requests do not reserve stock or record payment.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN
  RAISE EXCEPTION 'Catalog migration requires the trusted migration owner';
 END IF;
END $guard$;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_product_ids jsonb NOT NULL DEFAULT '[]'::jsonb CHECK(jsonb_typeof(catalog_product_ids)='array' AND jsonb_array_length(catalog_product_ids)<=500);

CREATE OR REPLACE FUNCTION public.app_catalog_intake_entitled(bid uuid,system_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(
 SELECT 1 FROM public.businesses b
 JOIN public.app_business_config c ON c.business_id=b.id
 JOIN public.app_business_addons a ON a.business_id=b.id AND a.module_key='delivery'
 JOIN public.app_module_catalog m ON m.module_key='delivery'
 WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 AND c.modules ?& ARRAY['products','delivery','sales','inventory','cash']
 AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'
 AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim($2)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) AND l.modules ?& ARRAY['products','delivery','sales','inventory','cash'])
 AND EXISTS(SELECT 1 FROM public.app_branches br WHERE br.business_id=b.id AND br.is_main AND br.active)
 AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 )
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_intake_entitled(uuid,text) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_order_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE owner_access boolean; public_access boolean; cfg public.app_business_config%ROWTYPE; entitled boolean; available_products jsonb; ids jsonb; accepted boolean;
BEGIN
 owner_access:=public.app_context_is_valid() AND public.app_context_business_id()=bid
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=bid AND u.active AND u.role='admin' AND NOT u.is_platform_admin);
 public_access:=public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin();
 IF owner_access IS NOT TRUE AND public_access IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF changes IS NOT NULL AND owner_access IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
 entitled:=public.app_catalog_intake_entitled(bid,sys);
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes->'enabled') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'dailyLimit') IS DISTINCT FROM 'number' OR coalesce(changes->>'dailyLimit','') !~ '^[0-9]{1,3}$' OR jsonb_typeof(changes->'productIds') IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (changes->>'dailyLimit')::int NOT BETWEEN 1 AND 200 OR jsonb_array_length(changes->'productIds')>500 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT coalesce(jsonb_agg(DISTINCT x),'[]'::jsonb) INTO ids FROM jsonb_array_elements_text(changes->'productIds') x;
  IF jsonb_array_length(ids)<>jsonb_array_length(changes->'productIds') OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(ids) x WHERE NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id::text=x AND p.active)) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF cfg.business_id IS NULL OR ((changes->>'enabled')::boolean AND (NOT entitled OR jsonb_array_length(ids)=0)) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  UPDATE public.app_business_config SET catalog_orders_enabled=(changes->>'enabled')::boolean,catalog_daily_limit=(changes->>'dailyLimit')::int,catalog_product_ids=ids,updated_at=now(),updated_by=public.app_context_user_id() WHERE business_id=bid RETURNING * INTO cfg;
 END IF;
 accepted:=coalesce(cfg.catalog_orders_enabled,false) AND entitled AND jsonb_array_length(coalesce(cfg.catalog_product_ids,'[]'::jsonb))>0;
 IF owner_access IS TRUE OR accepted THEN
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description','','price',p.sale_price,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1,'selected',coalesce(cfg.catalog_product_ids ? p.id::text,false)) ORDER BY p.name,p.id),'[]'::jsonb)
 INTO available_products
 FROM public.app_products p
 LEFT JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
 LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
 WHERE p.business_id=bid AND p.active AND (owner_access IS TRUE OR cfg.catalog_product_ids ? p.id::text);
 END IF;
 IF owner_access IS TRUE THEN RETURN jsonb_build_object('enabled',coalesce(cfg.catalog_orders_enabled,false),'dailyLimit',coalesce(cfg.catalog_daily_limit,30),'available',entitled,'accepting',accepted,'productIds',coalesce(cfg.catalog_product_ids,'[]'::jsonb),'products',coalesce(available_products,'[]'::jsonb)); END IF;
 RETURN jsonb_build_object('accepting',accepted,'products',coalesce(available_products,'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) TO mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(order_id::text,'-','')); request_key text; request_hash text;
 item jsonb; p record; item_rows jsonb:='[]'::jsonb; seen text[]:=ARRAY[]::text[];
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
 IF public.app_context_ip_hash() IS NOT NULL AND (SELECT count(*) FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='catalog_created' AND e.details->>'ipHash'=public.app_context_ip_hash() AND e.created_at>=now()-interval '1 hour')>=15 THEN RETURN jsonb_build_object('error','rate'); END IF;
 IF (SELECT count(*) FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key LIKE 'catalog:%' AND created_at >= (local_day::timestamp AT TIME ZONE 'America/Asuncion') AND created_at < ((local_day+1)::timestamp AT TIME ZONE 'America/Asuncion')) >= cfg.catalog_daily_limit THEN RETURN jsonb_build_object('error','capacity'); END IF;
 method:=payload->>'method'; recipient:=btrim(coalesce(payload->>'recipient','')); phone:=btrim(coalesce(payload->>'phone','')); address:=btrim(coalesce(payload->>'address','')); notes:=btrim(coalesce(payload->>'notes','')); d:=coalesce(payload->>'date','');
 IF method IS NULL OR method NOT IN ('pickup','delivery') OR length(recipient) NOT BETWEEN 2 AND 100 OR length(phone) NOT BETWEEN 6 AND 30 OR phone !~ '^\+?[0-9 ()-]+$' OR length(regexp_replace(phone,'[^0-9]','','g')) NOT BETWEEN 6 AND 18 OR length(notes)>300 OR (method='delivery' AND length(address) NOT BETWEEN 3 AND 200) OR concat(recipient,phone,address,notes) ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF d<>'' THEN
  IF d !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN desired:=d::date; EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN RETURN jsonb_build_object('error','invalid'); END;
  IF desired<local_day OR desired>local_day+365 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 SELECT id INTO branch FROM public.app_branches WHERE business_id=bid AND is_main AND active ORDER BY id LIMIT 1 FOR SHARE;
 IF branch IS NULL THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(payload->'items') LOOP
  product_key:=item->>'productId';
  IF product_key IS NULL OR product_key !~ '^[a-zA-Z0-9_-]{1,100}$' OR product_key=ANY(seen) OR jsonb_typeof(item->'quantity') IS DISTINCT FROM 'number' OR coalesce(item->>'quantity','') !~ '^[0-9]{1,2}$' OR jsonb_typeof(item->'expectedPrice') IS DISTINCT FROM 'number' OR coalesce(item->>'expectedPrice','') !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  seen:=array_append(seen,product_key);qty:=(item->>'quantity')::int;
  IF qty NOT BETWEEN 1 AND 99 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF NOT cfg.catalog_product_ids ? product_key THEN RETURN jsonb_build_object('error','changed'); END IF;
  SELECT ep.id,ep.name,ep.sale_price,coalesce(i.stock,0) AS stock INTO p
  FROM public.app_products ep LEFT JOIN public.app_branch_inventory i ON i.business_id=ep.business_id AND i.branch_id=branch AND i.product_id=ep.id
  WHERE ep.business_id=bid AND ep.id::text=product_key AND ep.active FOR SHARE OF ep;
  IF NOT FOUND OR p.stock<qty THEN RETURN jsonb_build_object('error','changed'); END IF;
  product_name:=left(p.name,100);price:=p.sale_price;
  IF price NOT BETWEEN 1 AND 1000000000 OR price<>(item->>'expectedPrice')::numeric THEN RETURN jsonb_build_object('error','changed'); END IF;
  subtotal:=subtotal+qty*price;
  IF subtotal>1000000000 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  item_rows:=item_rows||jsonb_build_array(jsonb_build_object('product_id',p.id,'description',product_name,'quantity',qty,'unit_price',price));
 END LOOP;
 -- Requests use the explicitly published ERP IDs; stock remains unreserved until sale.
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,subtotal,total,notes,idempotency_key)
 VALUES(order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,subtotal,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired IS NOT NULL THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT bid,order_id,x.product_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(product_id uuid,description text,quantity numeric,unit_price numeric);
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash()));
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_complete_sale(bid uuid,sys text,oid uuid,method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE o public.app_delivery_orders%ROWTYPE; uid uuid:=public.app_context_user_id(); sid uuid:=gen_random_uuid(); sn text; existing public.app_sales%ROWTYPE; cash_id uuid; total_amount numeric; item_count integer;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin AND (u.role='admin' OR u.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb)) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF method IS NULL OR method NOT IN ('Efectivo','Transferencia','Tarjeta','QR') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND id=oid FOR UPDATE;
 IF o.id IS NULL OR NOT public.app_user_can_operate_branch(bid,o.branch_id) OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_created') THEN RETURN jsonb_build_object('error','not_found'); END IF;
 sn:='WEBVTA-'||upper(replace(oid::text,'-',''));
 SELECT * INTO existing FROM public.app_sales WHERE business_id=bid AND branch_id=o.branch_id AND sale_number=sn;
 IF existing.id IS NOT NULL THEN
  IF existing.status<>'completed' OR existing.payment_method IS DISTINCT FROM method THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('saleId',existing.id,'saleNumber',sn,'total',existing.total,'duplicate',true);
 END IF;
 IF NOT public.app_catalog_intake_entitled(bid,sys) OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=o.branch_id AND b.active) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF o.status NOT IN ('confirmed','preparing','ready','out_for_delivery','delivered') OR o.delivery_fee<>0 OR o.discount<>0 OR o.subtotal<>o.total OR o.total<=0 THEN RETURN jsonb_build_object('error','conflict'); END IF;
 SELECT count(*),coalesce(sum(i.quantity*i.unit_price),0) INTO item_count,total_amount FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid;
 IF item_count NOT BETWEEN 1 AND 20 OR total_amount<>o.total OR EXISTS(SELECT 1 FROM public.app_delivery_order_items i LEFT JOIN public.app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.business_id=bid AND i.order_id=oid AND (p.id IS NULL OR NOT p.active OR i.quantity<=0 OR i.unit_price<=0 OR i.line_total<>i.quantity*i.unit_price)) THEN RETURN jsonb_build_object('error','changed'); END IF;
 -- Same inventory-before-cash ordering as the existing sale path.
 PERFORM p.id FROM public.app_products p WHERE p.business_id=bid AND p.id IN (SELECT i.product_id FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid) ORDER BY p.id FOR SHARE;
 PERFORM i.product_id FROM public.app_branch_inventory i WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id IN (SELECT x.product_id FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid) ORDER BY i.product_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM (SELECT x.product_id,sum(x.quantity) qty FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid GROUP BY x.product_id) x LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE i.product_id IS NULL OR i.stock<x.qty) THEN RETURN jsonb_build_object('error','stock'); END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_order_items x JOIN public.app_products p ON p.business_id=x.business_id AND p.id=x.product_id WHERE x.business_id=bid AND x.order_id=oid AND NOT p.active) THEN RETURN jsonb_build_object('error','changed'); END IF;
 IF method='Efectivo' THEN
  SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=o.branch_id AND cs.status='open' ORDER BY cs.opened_at DESC LIMIT 1 FOR UPDATE;
  IF cash_id IS NULL THEN RETURN jsonb_build_object('error','cash_closed'); END IF;
 END IF;
 INSERT INTO public.app_sales(id,business_id,branch_id,customer_id,sale_number,status,subtotal,discount,total,payment_method,notes,actor_user_id) VALUES(sid,bid,o.branch_id,o.customer_id,sn,'completed',o.subtotal,0,o.total,method,'Pedido web '||o.order_number,uid);
 INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total)
 SELECT bid,sid,x.product_id,x.description,x.quantity,x.unit_price,i.average_cost,x.line_total FROM public.app_delivery_order_items x JOIN public.app_branch_inventory i ON i.business_id=x.business_id AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE x.business_id=bid AND x.order_id=oid;
 INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
 SELECT bid,o.branch_id,x.product_id,'exit',x.quantity,x.unit_cost,sn,uid FROM public.app_sale_items x WHERE x.business_id=bid AND x.sale_id=sid;
 UPDATE public.app_branch_inventory i SET stock=i.stock-x.qty,updated_at=now() FROM (SELECT product_id,sum(quantity) qty FROM public.app_sale_items WHERE business_id=bid AND sale_id=sid GROUP BY product_id) x WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id;
 IF cash_id IS NOT NULL THEN
  INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
  VALUES(bid,o.branch_id,cash_id,'income','Ventas','Venta '||sn,o.total,method,sn,uid);
 END IF;
 UPDATE public.app_delivery_orders SET payment_method=method,updated_at=now() WHERE business_id=bid AND id=oid;
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,oid,uid,'catalog_sale_created',jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'paymentMethod',method));
 RETURN jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_complete_sale(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_complete_sale(uuid,text,uuid,text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('108_catalog_erp_link') ON CONFLICT DO NOTHING;
