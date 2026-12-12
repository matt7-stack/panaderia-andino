-- Server-only immutable offer snapshots. No new public promotion intake is enabled here.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_offer_receipts(
 business_id uuid NOT NULL,
 order_id uuid NOT NULL,
 lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array' AND octet_length(lines::text)<=100000),
 details jsonb NOT NULL CHECK(jsonb_typeof(details)='object' AND octet_length(details::text)<=50000),
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(business_id,order_id),
 FOREIGN KEY(business_id,order_id) REFERENCES public.app_delivery_orders(business_id,id) ON DELETE CASCADE
);
ALTER TABLE public.app_catalog_offer_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_catalog_offer_receipts FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_offer_receipts FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_offer_lines_match(expected jsonb,actual jsonb,subtotal numeric)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE x jsonb; qty numeric; price numeric; line_amount numeric; amount numeric:=0;
BEGIN
 IF jsonb_typeof(expected) IS DISTINCT FROM 'array' OR jsonb_typeof(actual) IS DISTINCT FROM 'array' OR subtotal IS NULL OR subtotal<=0 THEN RETURN false; END IF;
 IF jsonb_array_length(expected) NOT BETWEEN 1 AND 40 OR jsonb_array_length(actual)<>jsonb_array_length(expected) THEN RETURN false; END IF;
 FOR x IN SELECT value FROM jsonb_array_elements(expected) LOOP
  IF jsonb_typeof(x) IS DISTINCT FROM 'object' OR (x-ARRAY['product_id','description','quantity','unit_price','line_total'])<>'{}'::jsonb OR jsonb_typeof(x->'product_id') IS DISTINCT FROM 'string' OR coalesce(x->>'product_id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' OR jsonb_typeof(x->'description') IS DISTINCT FROM 'string' OR length(x->>'description') NOT BETWEEN 1 AND 2000 OR jsonb_typeof(x->'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(x->'unit_price') IS DISTINCT FROM 'number' OR jsonb_typeof(x->'line_total') IS DISTINCT FROM 'number' THEN RETURN false; END IF;
  qty:=(x->>'quantity')::numeric;price:=(x->>'unit_price')::numeric;line_amount:=(x->>'line_total')::numeric;
  IF qty NOT BETWEEN 1 AND 99 OR trunc(qty)<>qty OR price NOT BETWEEN 0 AND 1000000000 OR round(price,2)<>price OR line_amount<>qty*price THEN RETURN false; END IF;
  amount:=amount+line_amount;
 END LOOP;
 IF amount<>subtotal THEN RETURN false; END IF;
 RETURN NOT EXISTS(SELECT value FROM jsonb_array_elements(expected) EXCEPT ALL SELECT value FROM jsonb_array_elements(actual));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_offer_lines_match(jsonb,jsonb,numeric) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_complete_sale(bid uuid, sys text, oid uuid, method text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $f$
DECLARE o public.app_delivery_orders%ROWTYPE; uid uuid:=public.app_context_user_id(); sid uuid:=gen_random_uuid(); sn text; existing public.app_sales%ROWTYPE; cash_id uuid; total_amount numeric; item_count integer; offer_lines jsonb; actual_lines jsonb;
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
 SELECT l.lines INTO offer_lines FROM public.app_catalog_offer_receipts l WHERE l.business_id=bid AND l.order_id=oid;
 IF offer_lines IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total)),'[]'::jsonb) INTO actual_lines
  FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid;
  IF public.app_catalog_offer_lines_match(offer_lines,actual_lines,o.subtotal) IS NOT TRUE THEN RETURN jsonb_build_object('error','changed'); END IF;
 END IF;
 IF item_count NOT BETWEEN 1 AND (CASE WHEN offer_lines IS NULL THEN 20 ELSE 40 END) OR total_amount<>o.subtotal OR EXISTS(SELECT 1 FROM public.app_delivery_order_items i LEFT JOIN public.app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.business_id=bid AND i.order_id=oid AND (p.id IS NULL OR NOT p.active OR i.quantity<=0 OR (i.unit_price<0 OR (i.unit_price=0 AND offer_lines IS NULL)) OR i.line_total<>i.quantity*i.unit_price)) THEN RETURN jsonb_build_object('error','changed'); END IF;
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
INSERT INTO public.schema_migrations(version) VALUES('132_catalog_offer_sale_guard') ON CONFLICT DO NOTHING;
