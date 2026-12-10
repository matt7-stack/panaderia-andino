-- Correct ambiguous PL/pgSQL identifier and integrate a fixed, optional delivery fee.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Catalog migration requires trusted owner'; END IF;
END $guard$;
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS catalog_delivery_fee numeric(12,0) NOT NULL DEFAULT 0 CHECK(catalog_delivery_fee BETWEEN 0 AND 1000000);
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; old_order public.app_delivery_orders%ROWTYPE; branch uuid; v_order_id uuid:=gen_random_uuid();
 order_no text:='WEB-'||upper(replace(v_order_id::text,'-','')); request_key text; request_hash text;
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
  IF NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=old_order.id AND e.event_type='catalog_created' AND e.details->>'requestHash'=request_hash) THEN RETURN jsonb_build_object('error','conflict'); END IF;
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
 VALUES(v_order_id,bid,branch,order_no,recipient,phone,CASE WHEN method='pickup' THEN 'Retiro en el local' ELSE address END,'pending',subtotal,subtotal,
 left(concat_ws(E'\n','Solicitud web; precio final y disponibilidad por confirmar.',CASE WHEN desired IS NOT NULL THEN 'Fecha solicitada: '||desired::text END,NULLIF(notes,'')),1000),request_key);
 INSERT INTO public.app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
 SELECT bid,v_order_id,x.product_id,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price FROM jsonb_to_recordset(item_rows) x(product_id uuid,description text,quantity numeric,unit_price numeric);
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(bid,v_order_id,'catalog_created',jsonb_build_object('requestHash',request_hash,'method',method,'requestedDate',desired,'source','catalog','ipHash',public.app_context_ip_hash()));
 RETURN jsonb_build_object('orderNumber',order_no,'status','pending','subtotal',subtotal,'duplicate',false);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_named_settings(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; base text; candidate text; n integer; new_slug text;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes->'deliveryFee') IS DISTINCT FROM 'number' OR coalesce(changes->>'deliveryFee','') !~ '^[0-9]{1,7} IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$'
   OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean'
   OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 result:=public.app_catalog_order_settings(bid,sys,changes);
 IF result ? 'error' THEN RETURN result; END IF;
 IF changes IS NOT NULL THEN
  UPDATE public.app_business_config SET catalog_whatsapp=changes->>'whatsapp',catalog_pickup=(changes->>'pickup')::boolean,catalog_delivery=(changes->>'delivery')::boolean,catalog_delivery_fee=(changes->>'deliveryFee')::numeric WHERE business_id=bid RETURNING * INTO cfg;
  IF cfg.catalog_orders_enabled AND cfg.catalog_slug IS NULL THEN
   SELECT trim(both '-' from left(regexp_replace(translate(lower(b.name),'áàäâãéèëêíìïîóòöôõúùüûñç','aaaaaeeeeiiiiooooouuuunc'),'[^a-z0-9]+','-','g'),64)) INTO base FROM public.businesses b WHERE b.id=bid;
   base:=coalesce(nullif(base,''),'negocio');
   FOR n IN 1..100 LOOP
    candidate:=base||CASE WHEN n=1 THEN '' ELSE '-'||n::text END;
    BEGIN
     UPDATE public.app_business_config SET catalog_slug=candidate WHERE business_id=bid AND catalog_slug IS NULL RETURNING catalog_slug INTO new_slug;
     IF new_slug IS NOT NULL THEN EXIT; END IF;
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
   END LOOP;
   IF new_slug IS NULL THEN RAISE EXCEPTION 'No unique catalog slug available'; END IF;
   cfg.catalog_slug:=new_slug;
  END IF;
 END IF;
 RETURN result||jsonb_build_object('slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee);
END $f$; OR (changes->>'deliveryFee')::numeric>1000000 OR jsonb_typeof(changes->'whatsapp') IS DISTINCT FROM 'string' OR coalesce(changes->>'whatsapp','') !~ '^([1-9][0-9]{7,14})?$'
   OR jsonb_typeof(changes->'pickup') IS DISTINCT FROM 'boolean' OR jsonb_typeof(changes->'delivery') IS DISTINCT FROM 'boolean'
   OR NOT ((changes->>'pickup')::boolean OR (changes->>'delivery')::boolean) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 END IF;
 result:=public.app_catalog_order_settings(bid,sys,changes);
 IF result ? 'error' THEN RETURN result; END IF;
 IF changes IS NOT NULL THEN
  UPDATE public.app_business_config SET catalog_whatsapp=changes->>'whatsapp',catalog_pickup=(changes->>'pickup')::boolean,catalog_delivery=(changes->>'delivery')::boolean WHERE business_id=bid RETURNING * INTO cfg;
  IF cfg.catalog_orders_enabled AND cfg.catalog_slug IS NULL THEN
   SELECT trim(both '-' from left(regexp_replace(translate(lower(b.name),'áàäâãéèëêíìïîóòöôõúùüûñç','aaaaaeeeeiiiiooooouuuunc'),'[^a-z0-9]+','-','g'),64)) INTO base FROM public.businesses b WHERE b.id=bid;
   base:=coalesce(nullif(base,''),'negocio');
   FOR n IN 1..100 LOOP
    candidate:=base||CASE WHEN n=1 THEN '' ELSE '-'||n::text END;
    BEGIN
     UPDATE public.app_business_config SET catalog_slug=candidate WHERE business_id=bid AND catalog_slug IS NULL RETURNING catalog_slug INTO new_slug;
     IF new_slug IS NOT NULL THEN EXIT; END IF;
    EXCEPTION WHEN unique_violation THEN NULL;
    END;
   END LOOP;
   IF new_slug IS NULL THEN RAISE EXCEPTION 'No unique catalog slug available'; END IF;
   cfg.catalog_slug:=new_slug;
  END IF;
 END IF;
 RETURN result||jsonb_build_object('slug',cfg.catalog_slug,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_public_profile(key text,sys text,part text,by_id boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; b public.businesses%ROWTYPE; logo text; color text; products jsonb; profile jsonb;
BEGIN
 IF part IS NULL OR part NOT IN ('page','data','logo') OR key IS NULL OR length(key)>80 THEN RETURN NULL; END IF;
 IF by_id IS TRUE THEN
  IF key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE business_id=key::uuid;
 ELSE
  IF key !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM public.app_business_config WHERE catalog_slug=key;
 END IF;
 IF NOT FOUND OR cfg.catalog_slug IS NULL OR NOT cfg.catalog_orders_enabled OR NOT public.app_catalog_intake_entitled(cfg.business_id,sys) OR jsonb_array_length(cfg.catalog_product_ids)=0 THEN RETURN NULL; END IF;
 SELECT * INTO b FROM public.businesses WHERE id=cfg.business_id AND active;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT st.data#>>'{business,logo}',st.data#>>'{business,brandColor}' INTO logo,color FROM public.app_state st WHERE st.business_id=b.id;
 IF logo IS NULL OR length(logo)>1398150 OR logo !~ '^data:image/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$' THEN logo:=NULL; END IF;
 IF part='logo' THEN RETURN jsonb_build_object('logo',logo); END IF;
 profile:=jsonb_build_object('id',b.id,'name',left(b.name,140),'address',left(coalesce(b.address,''),200),'phone',left(coalesce(b.phone,''),60),'slug',cfg.catalog_slug,'hasLogo',logo IS NOT NULL,'color',CASE WHEN color IN ('#176b65','#24496b','#633d83','#8b4726','#414b56') THEN color ELSE '#176b65' END,'whatsapp',cfg.catalog_whatsapp,'pickup',cfg.catalog_pickup,'delivery',cfg.catalog_delivery,'deliveryFee',cfg.catalog_delivery_fee);
 IF part='data' THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',left(p.name,100),'category',left(coalesce(p.category,''),60),'description','','price',p.sale_price,'available',p.sale_price BETWEEN 1 AND 1000000000 AND p.sale_price=trunc(p.sale_price) AND coalesce(i.stock,0)>=1) ORDER BY p.name,p.id),'[]'::jsonb)
  INTO products FROM public.app_products p
  JOIN public.app_branches br ON br.business_id=p.business_id AND br.is_main AND br.active
  LEFT JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=br.id AND i.product_id=p.id
  WHERE p.business_id=b.id AND p.active AND cfg.catalog_product_ids ? p.id::text;
 END IF;
 RETURN jsonb_build_object('business',profile,'acceptingOrders',true,'products',coalesce(products,'[]'::jsonb));
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_submit_order_v2(bid uuid,sys text,payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; result jsonb; preference text; existing boolean; order_row public.app_delivery_orders%ROWTYPE; fee numeric;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 preference:=payload->>'paymentPreference';
 IF preference IS NULL OR preference NOT IN ('cash','transfer') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId')) INTO existing;
 IF NOT existing THEN
  IF cfg.catalog_slug IS NULL OR NOT cfg.catalog_orders_enabled THEN RETURN jsonb_build_object('error','unavailable'); END IF;
  IF (payload->>'method'='pickup' AND NOT cfg.catalog_pickup) OR (payload->>'method'='delivery' AND NOT cfg.catalog_delivery) OR (preference='transfer' AND cfg.catalog_whatsapp='') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 END IF;
 result:=public.app_catalog_submit_order(bid,sys,payload);
 IF result ? 'error' THEN RETURN result; END IF;
 IF result->>'duplicate'='false' THEN
  fee:=CASE WHEN payload->>'method'='delivery' THEN cfg.catalog_delivery_fee ELSE 0 END;
  IF (result->>'subtotal')::numeric+fee>1000000000 THEN RAISE EXCEPTION 'Catalog total exceeds limit'; END IF;
  UPDATE public.app_delivery_orders SET catalog_payment_preference=preference,delivery_fee=fee,total=subtotal+fee WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
 END IF;
 SELECT * INTO order_row FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
 RETURN result||jsonb_build_object('deliveryFee',order_row.delivery_fee,'total',order_row.total);
END $f$;
CREATE OR REPLACE FUNCTION public.app_catalog_complete_sale(bid uuid,sys text,oid uuid,method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE o public.app_delivery_orders%ROWTYPE; uid uuid:=public.app_context_user_id(); sid uuid:=gen_random_uuid(); sn text; existing public.app_sales%ROWTYPE; cash_id uuid; total_amount numeric; item_count integer;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin AND (u.role='admin' OR u.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb)) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND id=oid FOR UPDATE;
 IF o.id IS NULL OR NOT public.app_user_can_operate_branch(bid,o.branch_id) OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_created') THEN RETURN jsonb_build_object('error','not_found'); END IF;
 sn:='WEBVTA-'||upper(replace(oid::text,'-',''));
 SELECT * INTO existing FROM public.app_sales WHERE business_id=bid AND branch_id=o.branch_id AND sale_number=sn;
 IF existing.id IS NOT NULL THEN
  IF existing.status<>'completed' OR existing.payment_method IS DISTINCT FROM method THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('saleId',existing.id,'saleNumber',sn,'total',existing.total,'duplicate',true);
 END IF;
 IF NOT public.app_catalog_intake_entitled(bid,sys) OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=o.branch_id AND b.active) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF o.status NOT IN ('confirmed','preparing','ready','out_for_delivery','delivered') OR o.delivery_fee<0 OR o.discount<>0 OR o.subtotal+o.delivery_fee<>o.total OR o.total<=0 THEN RETURN jsonb_build_object('error','conflict'); END IF;
 SELECT count(*),coalesce(sum(i.quantity*i.unit_price),0) INTO item_count,total_amount FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid;
 IF item_count NOT BETWEEN 1 AND 20 OR total_amount<>o.subtotal OR EXISTS(SELECT 1 FROM public.app_delivery_order_items i LEFT JOIN public.app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.business_id=bid AND i.order_id=oid AND (p.id IS NULL OR NOT p.active OR i.quantity<=0 OR i.unit_price<=0 OR i.line_total<>i.quantity*i.unit_price)) THEN RETURN jsonb_build_object('error','changed'); END IF;
 -- Same inventory-before-cash ordering as the existing sale path.
 PERFORM p.id FROM public.app_products p WHERE p.business_id=bid AND p.id IN (SELECT i.product_id FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid) ORDER BY p.id FOR SHARE;
 PERFORM i.product_id FROM public.app_branch_inventory i WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id IN (SELECT x.product_id FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid) ORDER BY i.product_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM (SELECT x.product_id,sum(x.quantity) qty FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid GROUP BY x.product_id) x LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE i.product_id IS NULL OR i.stock<x.qty) THEN RETURN jsonb_build_object('error','stock'); END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_order_items x JOIN public.app_products p ON p.business_id=x.business_id AND p.id=x.product_id WHERE x.business_id=bid AND x.order_id=oid AND NOT p.active) THEN RETURN jsonb_build_object('error','changed'); END IF;
 IF method='Efectivo' THEN
  SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=o.branch_id AND cs.status='open' ORDER BY cs.opened_at DESC LIMIT 1 FOR UPDATE;
  IF cash_id IS NULL THEN RETURN jsonb_build_object('error','cash_closed'); END IF;
 END IF;
 INSERT INTO public.app_sales(id,business_id,branch_id,customer_id,sale_number,status,subtotal,discount,total,payment_method,notes,actor_user_id) VALUES(sid,bid,o.branch_id,o.customer_id,sn,'completed',o.subtotal+o.delivery_fee,0,o.total,method,'Pedido web '||o.order_number,uid);
 INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total)
 SELECT bid,sid,x.product_id,x.description,x.quantity,x.unit_price,i.average_cost,x.line_total FROM public.app_delivery_order_items x JOIN public.app_branch_inventory i ON i.business_id=x.business_id AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE x.business_id=bid AND x.order_id=oid;
 IF o.delivery_fee>0 THEN
  INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total)
  VALUES(bid,sid,NULL,'Servicio de delivery',1,o.delivery_fee,0,o.delivery_fee);
 END IF;
 INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
 SELECT bid,o.branch_id,x.product_id,'exit',x.quantity,x.unit_cost,sn,uid FROM public.app_sale_items x WHERE x.business_id=bid AND x.sale_id=sid AND x.product_id IS NOT NULL;
 UPDATE public.app_branch_inventory i SET stock=i.stock-x.qty,updated_at=now() FROM (SELECT product_id,sum(quantity) qty FROM public.app_sale_items WHERE business_id=bid AND sale_id=sid AND product_id IS NOT NULL GROUP BY product_id) x WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id;
 IF cash_id IS NOT NULL THEN
  INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
  VALUES(bid,o.branch_id,cash_id,'income','Ventas','Venta '||sn,o.total,method,sn,uid);
 END IF;
 UPDATE public.app_delivery_orders SET payment_method=method,updated_at=now() WHERE business_id=bid AND id=oid;
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,oid,uid,'catalog_sale_created',jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'paymentMethod',method));
 RETURN jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'duplicate',false);
END $f$;
REVOKE EXECUTE ON FUNCTION public.app_catalog_submit_order(uuid,text,jsonb) FROM PUBLIC,mattsystem_app;
REVOKE EXECUTE ON FUNCTION public.app_catalog_order_settings(uuid,text,jsonb) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('110_catalog_integrity') ON CONFLICT DO NOTHING;
