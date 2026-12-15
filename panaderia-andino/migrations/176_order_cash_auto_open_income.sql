BEGIN;
-- New collected orders are projected from sales; legacy manually entered income is not backfilled.
ALTER TABLE public.app_business_config ADD COLUMN IF NOT EXISTS cash_auto_open boolean NOT NULL DEFAULT true;

ALTER TABLE public.app_cash_sessions ADD COLUMN IF NOT EXISTS opened_automatically boolean NOT NULL DEFAULT false;

ALTER TABLE public.app_sales ADD COLUMN IF NOT EXISTS order_income_managed boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION public.app_catalog_complete_sale(bid uuid, sys text, oid uuid, method text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE o public.app_delivery_orders%ROWTYPE; uid uuid:=public.app_context_user_id(); sid uuid:=gen_random_uuid(); sn text; existing public.app_sales%ROWTYPE; cash_id uuid; auto_enabled boolean; auto_opened boolean:=false; total_amount numeric; item_count integer; offer_lines jsonb; actual_lines jsonb; web_order boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin AND (u.role='admin' OR u.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb)) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND id=oid FOR UPDATE;
 IF o.id IS NULL OR NOT public.app_user_can_operate_branch(bid,o.branch_id) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_created') INTO web_order;
 IF NOT web_order AND o.cashier_collectable IS NOT TRUE THEN RETURN jsonb_build_object('error','not_found'); END IF;
 -- New manual orders must have an explicitly saved payment method, even if the old RPC is called.
 IF NOT web_order AND o.cashier_payment_choice IS DISTINCT FROM method THEN RETURN jsonb_build_object('error','changed'); END IF;
 sn:=(CASE WHEN web_order THEN 'WEBVTA-' ELSE 'PEDVTA-' END)||upper(replace(oid::text,'-',''));
 SELECT * INTO existing FROM public.app_sales WHERE business_id=bid AND branch_id=o.branch_id AND sale_number=sn;
 IF existing.id IS NOT NULL THEN
  IF existing.status<>'completed' OR existing.payment_method IS DISTINCT FROM method THEN RETURN jsonb_build_object('error','conflict'); END IF;
  RETURN jsonb_build_object('saleId',existing.id,'saleNumber',sn,'total',existing.total,'duplicate',true);
 END IF;
 IF NOT public.app_catalog_intake_entitled(bid,sys) OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=o.branch_id AND b.active) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF o.status NOT IN ('confirmed','preparing','ready','out_for_delivery','delivered') OR o.delivery_fee<0 OR o.discount<0 OR (web_order AND o.discount<>0) OR o.subtotal+o.delivery_fee-o.discount<>o.total OR o.total<=0 THEN RETURN jsonb_build_object('error','conflict'); END IF;
 SELECT count(*),coalesce(sum(i.quantity*i.unit_price),0) INTO item_count,total_amount FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid;
 SELECT l.lines INTO offer_lines FROM public.app_catalog_offer_receipts l WHERE l.business_id=bid AND l.order_id=oid;
 IF offer_lines IS NOT NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total)),'[]'::jsonb) INTO actual_lines
  FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid;
  IF public.app_catalog_offer_lines_match(offer_lines,actual_lines,o.subtotal) IS NOT TRUE THEN RETURN jsonb_build_object('error','changed'); END IF;
 END IF;
 IF item_count NOT BETWEEN 1 AND (CASE WHEN web_order AND offer_lines IS NULL THEN 20 ELSE 40 END) OR total_amount<>o.subtotal OR EXISTS(SELECT 1 FROM public.app_delivery_order_items i LEFT JOIN public.app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.business_id=bid AND i.order_id=oid AND ((i.product_id IS NOT NULL AND (p.id IS NULL OR NOT p.active)) OR (web_order AND i.product_id IS NULL) OR i.quantity<=0 OR (i.unit_price<0 OR (web_order AND i.unit_price=0 AND offer_lines IS NULL)) OR i.line_total<>i.quantity*i.unit_price)) THEN RETURN jsonb_build_object('error','changed'); END IF;
 -- Same inventory-before-cash ordering as the existing sale path.
 PERFORM p.id FROM public.app_products p WHERE p.business_id=bid AND p.id IN (SELECT i.product_id FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid) ORDER BY p.id FOR SHARE;
 PERFORM i.product_id FROM public.app_branch_inventory i WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id IN (SELECT x.product_id FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid) ORDER BY i.product_id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM (SELECT x.product_id,sum(x.quantity) qty FROM public.app_delivery_order_items x WHERE x.business_id=bid AND x.order_id=oid GROUP BY x.product_id) x JOIN public.app_products p ON p.business_id=bid AND p.id=x.product_id LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE p.stock_mode='limited' AND (i.product_id IS NULL OR i.stock<x.qty)) THEN RETURN jsonb_build_object('error','stock'); END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_order_items x JOIN public.app_products p ON p.business_id=x.business_id AND p.id=x.product_id WHERE x.business_id=bid AND x.order_id=oid AND NOT p.active) THEN RETURN jsonb_build_object('error','changed'); END IF;
 IF method='Efectivo' THEN
  SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=o.branch_id AND cs.status='open' ORDER BY cs.opened_at DESC LIMIT 1 FOR UPDATE;
  IF cash_id IS NULL THEN
   SELECT cash_auto_open INTO auto_enabled FROM public.app_business_config WHERE business_id=bid FOR SHARE;
   IF auto_enabled IS NOT TRUE THEN RETURN jsonb_build_object('error','cash_closed'); END IF;
   INSERT INTO public.app_cash_sessions(business_id,branch_id,opened_by,opening_amount,status,opened_automatically)
   VALUES(bid,o.branch_id,uid,0,'open',true)
   ON CONFLICT(business_id,branch_id) WHERE status='open' DO NOTHING RETURNING id INTO cash_id;
   auto_opened:=cash_id IS NOT NULL;
   IF auto_opened THEN
    INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(bid,uid,'cash.auto_opened','cash_session',cash_id::text,jsonb_build_object('branchId',o.branch_id,'orderId',oid,'openingAmount',0));
   ELSE
    SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=o.branch_id AND cs.status='open' ORDER BY cs.opened_at DESC LIMIT 1 FOR UPDATE;
   END IF;
   IF cash_id IS NULL THEN RETURN jsonb_build_object('error','cash_closed'); END IF;
  END IF;
 END IF;
 INSERT INTO public.app_sales(id,business_id,branch_id,customer_id,sale_number,status,subtotal,discount,total,payment_method,notes,actor_user_id,order_income_managed) VALUES(sid,bid,o.branch_id,o.customer_id,sn,'completed',o.subtotal+o.delivery_fee,o.discount,o.total,method,(CASE WHEN web_order THEN 'Pedido web ' ELSE 'Pedido del local ' END)||coalesce(o.daily_order_number,o.order_number),uid,true);
 INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total,inventory_tracked)
 SELECT bid,sid,x.product_id,x.description,x.quantity,x.unit_price,coalesce(i.average_cost,p.cost_price,0),x.line_total,coalesce(p.stock_mode='limited',false) FROM public.app_delivery_order_items x LEFT JOIN public.app_products p ON p.business_id=x.business_id AND p.id=x.product_id LEFT JOIN public.app_branch_inventory i ON i.business_id=x.business_id AND i.branch_id=o.branch_id AND i.product_id=x.product_id WHERE x.business_id=bid AND x.order_id=oid;
 IF o.delivery_fee>0 THEN
  INSERT INTO public.app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total,inventory_tracked)
  VALUES(bid,sid,NULL,'Servicio de delivery',1,o.delivery_fee,0,o.delivery_fee,false);
 END IF;
 INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
 SELECT bid,o.branch_id,x.product_id,'exit',x.quantity,x.unit_cost,sn,uid FROM public.app_sale_items x WHERE x.business_id=bid AND x.sale_id=sid AND x.product_id IS NOT NULL AND x.inventory_tracked;
 UPDATE public.app_branch_inventory i SET stock=i.stock-x.qty,updated_at=now() FROM (SELECT product_id,sum(quantity) qty FROM public.app_sale_items WHERE business_id=bid AND sale_id=sid AND product_id IS NOT NULL AND inventory_tracked GROUP BY product_id) x WHERE i.business_id=bid AND i.branch_id=o.branch_id AND i.product_id=x.product_id;
 IF cash_id IS NOT NULL THEN
  INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
  VALUES(bid,o.branch_id,cash_id,'income','Ventas','Venta '||sn,o.total,method,sn,uid);
 END IF;
 UPDATE public.app_delivery_orders SET payment_method=method,updated_at=now() WHERE business_id=bid AND id=oid;
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,oid,uid,'catalog_sale_created',jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'paymentMethod',method));
 RETURN jsonb_build_object('saleId',sid,'saleNumber',sn,'total',o.total,'duplicate',false,'cashAutoOpened',auto_opened);
END $function$
;

CREATE OR REPLACE FUNCTION public.app_order_cash_settings(bid uuid, branch uuid, op text, automatic boolean, session_id uuid, amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $f$
DECLARE uid uuid:=public.app_context_user_id(); cs public.app_cash_sessions%ROWTYPE; old_policy boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND NOT public.app_context_is_platform_admin() AND public.app_user_can_operate_branch(bid,branch)) IS NOT TRUE
 OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin AND u.role='admin') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF op='policy' AND automatic IS NOT NULL THEN
  SELECT cash_auto_open INTO old_policy FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  UPDATE public.app_business_config SET cash_auto_open=automatic,updated_by=uid,updated_at=now() WHERE business_id=bid;
  IF old_policy IS DISTINCT FROM automatic THEN
   INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,uid,'cash.opening_policy_changed','business',bid::text,jsonb_build_object('before',old_policy,'after',automatic));
  END IF;
  RETURN jsonb_build_object('automatic',automatic);
 ELSIF op='adjust' AND amount BETWEEN 0 AND 999999999999 AND amount=trunc(amount) THEN
  SELECT * INTO cs FROM public.app_cash_sessions WHERE business_id=bid AND branch_id=branch AND id=session_id AND status='open' AND opened_automatically FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF cs.opening_amount IS DISTINCT FROM amount THEN
   UPDATE public.app_cash_sessions SET opening_amount=amount WHERE id=cs.id AND business_id=bid;
   INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,uid,'cash.opening_amount_adjusted','cash_session',cs.id::text,jsonb_build_object('branchId',branch,'before',cs.opening_amount,'after',amount));
  END IF;
  RETURN jsonb_build_object('sessionId',cs.id,'openingAmount',amount);
 END IF;
 RETURN jsonb_build_object('error','invalid');
END $f$;

REVOKE ALL ON FUNCTION public.app_order_cash_settings(uuid,uuid,text,boolean,uuid,numeric) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_order_cash_settings(uuid,uuid,text,boolean,uuid,numeric) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_order_income_rows(bid uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'pg_catalog','public' AS $f$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id','order-income:'||s.id::text,'type','income','category','Pedidos','description',coalesce(s.notes,'Pedido cobrado'),'amount',s.total,'date',to_char(s.created_at AT TIME ZONE 'America/Asuncion','YYYY-MM-DD'),'payment',s.payment_method,'note','Cobro registrado desde Pedidos','source','order_sale','saleId',s.id,'branchId',s.branch_id) ORDER BY s.created_at,s.id),'[]'::jsonb)
 FROM public.app_sales s WHERE s.business_id=bid AND s.order_income_managed AND s.status='completed'
 AND (public.app_context_is_platform_admin() OR public.app_user_can_view_branch(bid,s.branch_id))
$f$;

REVOKE ALL ON FUNCTION public.app_order_income_rows(uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_order_income_rows(uuid) TO mattsystem_app;
COMMIT;
