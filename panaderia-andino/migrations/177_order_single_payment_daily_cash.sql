BEGIN;
-- Single-confirmation payment and daily cash boundaries in Paraguay.
CREATE OR REPLACE FUNCTION public.app_cash_day_session(bid uuid, branch uuid, auto_open boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public' AS $f$
DECLARE uid uuid:=public.app_context_user_id(); cs public.app_cash_sessions%ROWTYPE; automatic boolean; today date:=(now() AT TIME ZONE 'America/Asuncion')::date;
BEGIN
 IF (public.app_context_is_valid() AND (public.app_context_business_id()=bid OR public.app_context_is_platform_admin()) AND public.app_user_can_operate_branch(bid,branch)) IS NOT TRUE OR uid IS NULL
 OR NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=uid AND u.active AND (u.is_platform_admin OR (u.business_id=bid AND (u.role='admin' OR u.permissions @> '{"cash.manage":true}' OR u.permissions @> '{"sales.create":true}' OR u.permissions @> '{"cash.open":true}')))) THEN
  RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Cash operation not authorized';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=branch AND b.active) THEN RAISE EXCEPTION USING ERRCODE='42501', MESSAGE='Branch unavailable'; END IF;
 SELECT * INTO cs FROM public.app_cash_sessions WHERE business_id=bid AND branch_id=branch AND status='open' FOR UPDATE;
 IF cs.id IS NULL AND auto_open THEN
  SELECT cash_auto_open INTO automatic FROM public.app_business_config WHERE business_id=bid FOR SHARE;
  IF automatic IS NOT TRUE THEN RAISE EXCEPTION USING ERRCODE='MSD02',MESSAGE='Cash opening required'; END IF;
  INSERT INTO public.app_cash_sessions(business_id,branch_id,opened_by,opening_amount,status,opened_automatically)
  VALUES(bid,branch,uid,0,'open',true)
  ON CONFLICT(business_id,branch_id) WHERE status='open' DO NOTHING RETURNING * INTO cs;
  IF cs.id IS NOT NULL THEN
   INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(bid,uid,'cash.auto_opened','cash_session',cs.id::text,jsonb_build_object('branchId',branch,'openingAmount',0,'accountingDate',today));
  ELSE
   SELECT * INTO cs FROM public.app_cash_sessions WHERE business_id=bid AND branch_id=branch AND status='open' FOR UPDATE;
  END IF;
 END IF;
 IF cs.id IS NOT NULL AND (cs.opened_at AT TIME ZONE 'America/Asuncion')::date<>today THEN
  RAISE EXCEPTION USING ERRCODE='MSD01',MESSAGE='Previous cash day must be closed';
 END IF;
 IF auto_open AND cs.id IS NULL THEN RAISE EXCEPTION USING ERRCODE='MSD02',MESSAGE='Cash opening required'; END IF;
 RETURN cs.id;
END $f$;

REVOKE ALL ON FUNCTION public.app_cash_day_session(uuid,uuid,boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_cash_day_session(uuid,uuid,boolean) TO mattsystem_app;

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
 -- The previous business day must be closed even if this order is paid by transfer.
 BEGIN
  SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=o.branch_id AND cs.status='open' FOR UPDATE;
  IF method='Efectivo' THEN
   auto_opened:=cash_id IS NULL;
   cash_id:=public.app_cash_day_session(bid,o.branch_id,true);
   IF cash_id IS NULL THEN RETURN jsonb_build_object('error','cash_closed'); END IF;
  ELSE
   PERFORM public.app_cash_day_session(bid,o.branch_id,false);
   cash_id:=NULL;
  END IF;
 EXCEPTION WHEN SQLSTATE 'MSD01' THEN RETURN jsonb_build_object('error','cash_previous_day');
 WHEN SQLSTATE 'MSD02' THEN RETURN jsonb_build_object('error','cash_closed');
 END;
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

CREATE OR REPLACE FUNCTION public.app_order_payment_action(bid uuid, sys text, branch uuid, entity_id uuid, entity_kind text, op text, parameters jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE actor public.app_users%ROWTYPE; o public.app_delivery_orders%ROWTYPE;
 oid uuid; sale public.app_sales%ROWTYPE; uid uuid:=public.app_context_user_id(); method text; paid boolean;
 proof public.app_order_transfer_proofs%ROWTYPE; proof_id uuid; data bytea; mime_type text; name text; digest text;
 can_write boolean; can_read boolean; receipt jsonb;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF actor.id IS NULL OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF entity_kind NOT IN ('order','sale') OR op NOT IN ('choose','list','read','attach','collect') OR jsonb_typeof(parameters) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 can_write:= (actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb,false)) AND public.app_user_can_operate_branch(bid,branch) IS TRUE;
 can_read:= actor.role='admin' OR (entity_kind='order' AND (coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false) OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false))) OR (entity_kind='sale' AND coalesce(actor.permissions @> '{"sales.view":true}'::jsonb,false));
 IF (op IN ('choose','attach','collect') AND NOT can_write) OR (op IN ('list','read') AND NOT can_read AND NOT can_write) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF op IN ('choose','attach','collect') AND public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF entity_kind='sale' THEN
  IF op IN ('choose','collect') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT s.* INTO sale FROM public.app_sales s WHERE s.business_id=bid AND s.branch_id=branch AND s.id=entity_id AND s.payment_method='Transferencia';
  IF sale.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  SELECT e.order_id INTO oid FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=sale.id::text LIMIT 1;
 ELSE oid:=entity_id; END IF;
 IF op IN ('choose','attach','collect') THEN
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid FOR UPDATE;
 ELSE
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid;
 END IF;
 IF o.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_sale_created') INTO paid;
 IF NOT paid AND o.cashier_collectable IS NOT TRUE AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_created') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF op='choose' THEN
  method:=parameters->>'method';
  IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF paid OR o.status='cancelled' THEN RETURN jsonb_build_object('error','conflict'); END IF;
  UPDATE public.app_delivery_orders SET cashier_payment_choice=method,updated_at=now() WHERE business_id=bid AND branch_id=branch AND id=oid;
  RETURN jsonb_build_object('method',method,'paid',false);
 END IF;
 IF op='collect' THEN
  method:=parameters->>'method';
  IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') OR parameters->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(parameters->'total') IS DISTINCT FROM 'number' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF o.total IS DISTINCT FROM (parameters->>'total')::numeric OR (paid AND o.payment_method IS DISTINCT FROM method) THEN RETURN jsonb_build_object('error','changed'); END IF;
  -- The confirmed selection belongs to this same locked order. No preliminary save is required.
  IF NOT paid AND o.status IN ('confirmed','preparing','ready','out_for_delivery','delivered') THEN
   UPDATE public.app_delivery_orders SET cashier_payment_choice=method,updated_at=now() WHERE business_id=bid AND branch_id=branch AND id=oid;
  END IF;
  receipt:=public.app_catalog_complete_sale(bid,sys,oid,method);
  IF receipt?'error' AND NOT paid AND o.status IN ('confirmed','preparing','ready','out_for_delivery','delivered') THEN
   UPDATE public.app_delivery_orders SET cashier_payment_choice=o.cashier_payment_choice,updated_at=o.updated_at WHERE business_id=bid AND branch_id=branch AND id=oid;
  END IF;
  RETURN receipt;
 END IF;
 IF op='attach' THEN
  IF o.status='cancelled' OR (CASE WHEN paid THEN o.payment_method ELSE coalesce(o.cashier_payment_choice,o.payment_method) END) IS DISTINCT FROM 'Transferencia' THEN RETURN jsonb_build_object('error','conflict'); END IF;
  mime_type:=parameters->>'mime'; name:=left(regexp_replace(coalesce(parameters->>'name',''),'[[:cntrl:]/\\]','_','g'),160);
  IF mime_type IS NULL OR mime_type NOT IN ('application/pdf','image/jpeg','image/png','image/webp') OR length(btrim(name))=0 OR length(coalesce(parameters->>'base64','')) NOT BETWEEN 4 AND 1466670 OR (parameters->>'base64') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN data:=decode(parameters->>'base64','base64'); EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('error','invalid'); END;
  IF octet_length(data) NOT BETWEEN 1 AND 1100000 OR NOT (CASE mime_type WHEN 'application/pdf' THEN substring(data from 1 for 5)=decode('255044462d','hex') WHEN 'image/jpeg' THEN substring(data from 1 for 3)=decode('ffd8ff','hex') WHEN 'image/png' THEN substring(data from 1 for 8)=decode('89504e470d0a1a0a','hex') WHEN 'image/webp' THEN substring(data from 1 for 4)=decode('52494646','hex') AND substring(data from 9 for 4)=decode('57454250','hex') ELSE false END) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  digest:=encode(sha256(data),'hex');
  SELECT * INTO proof FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid AND f.sha256_hex=digest;
  IF proof.id IS NOT NULL THEN RETURN jsonb_build_object('id',proof.id,'duplicate',true,'paid',paid); END IF;
  IF (SELECT count(*) FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid)>=5 THEN RETURN jsonb_build_object('error','limit'); END IF;
  INSERT INTO public.app_order_transfer_proofs(business_id,branch_id,order_id,file_name,mime,content,sha256_hex,uploaded_by,uploaded_by_name)
   VALUES(bid,branch,oid,name,mime_type,data,digest,uid,actor.name) RETURNING * INTO proof;
  RETURN jsonb_build_object('id',proof.id,'duplicate',false,'paid',paid);
 END IF;
 IF op='read' THEN
  BEGIN proof_id:=(parameters->>'proofId')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN jsonb_build_object('error','invalid'); END;
  SELECT * INTO proof FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid AND f.id=proof_id;
  IF proof.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  RETURN jsonb_build_object('id',proof.id,'name',proof.file_name,'mime',proof.mime,'base64',replace(encode(proof.content,'base64'),E'\n',''));
 END IF;
 RETURN jsonb_build_object('orderId',oid,'paid',paid,'method',CASE WHEN paid THEN o.payment_method ELSE coalesce(o.cashier_payment_choice,o.payment_method,CASE o.catalog_payment_preference WHEN 'transfer' THEN 'Transferencia' ELSE 'Efectivo' END) END,'proofs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.file_name,'mime',f.mime,'uploadedBy',f.uploaded_by_name,'createdAt',f.created_at) ORDER BY f.created_at DESC) FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid),'[]'::jsonb));
END $function$
;

CREATE OR REPLACE FUNCTION public.app_cash_movement_day_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog','public' AS $f$
DECLARE cs public.app_cash_sessions%ROWTYPE;
BEGIN
 -- Historical imports/restores are not re-dated or changed.
 IF (NEW.created_at AT TIME ZONE 'America/Asuncion')::date=(now() AT TIME ZONE 'America/Asuncion')::date THEN
  SELECT * INTO cs FROM public.app_cash_sessions WHERE id=NEW.cash_session_id AND business_id=NEW.business_id AND branch_id=NEW.branch_id FOR UPDATE;
  IF cs.status='open' AND (cs.opened_at AT TIME ZONE 'America/Asuncion')::date<>(now() AT TIME ZONE 'America/Asuncion')::date THEN RAISE EXCEPTION USING ERRCODE='MSD01',MESSAGE='Previous cash day must be closed'; END IF;
 END IF;
 RETURN NEW;
END $f$;

CREATE TRIGGER app_10_cash_movement_day_guard BEFORE INSERT ON public.app_cash_movements FOR EACH ROW EXECUTE FUNCTION public.app_cash_movement_day_guard();

CREATE OR REPLACE FUNCTION public.app_cash_sale_day_guard() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path TO 'pg_catalog','public' AS $f$
BEGIN
 -- Orders have already acquired the session in their locked collection RPC.
 IF NEW.order_income_managed IS NOT TRUE AND NEW.status='completed' AND NEW.total>0
 AND lower(coalesce(NEW.payment_method,'')) IN ('cash','efectivo')
 AND public.app_context_is_valid() AND (NEW.created_at AT TIME ZONE 'America/Asuncion')::date=(now() AT TIME ZONE 'America/Asuncion')::date
 AND EXISTS(SELECT 1 FROM public.app_business_config cfg WHERE cfg.business_id=NEW.business_id AND cfg.modules ? 'cash')
 THEN PERFORM public.app_cash_day_session(NEW.business_id,NEW.branch_id,true); END IF;
 RETURN NEW;
END $f$;

CREATE TRIGGER app_10_cash_sale_day_guard BEFORE INSERT ON public.app_sales FOR EACH ROW EXECUTE FUNCTION public.app_cash_sale_day_guard();
COMMIT;

