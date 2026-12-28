-- Named local dining accounts. Account identity is the first order UUID; account
-- events use the existing operational backup tables, avoiding a schema fingerprint change.
-- SPLIT
CREATE INDEX IF NOT EXISTS app_gastro_account_round_idx ON public.app_delivery_events(business_id,(details->>'accountId'),order_id) WHERE event_type='gastro_account_round';
CREATE UNIQUE INDEX IF NOT EXISTS app_gastro_account_event_once ON public.app_delivery_events(business_id,order_id,event_type) WHERE event_type IN ('gastro_account_round','gastro_account_closed');
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $f$
BEGIN
 -- App-role sessions must use the scoped routines below. Restore/DB-owner
 -- procedures retain their existing ability to restore historical event rows.
 IF current_user='mattsystem_app' THEN
   IF TG_OP IN ('UPDATE','DELETE') THEN
    IF OLD.event_type IN ('gastro_account_round','gastro_account_closed') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account events are managed by scoped procedures';
    END IF;
   END IF;
   IF TG_OP IN ('INSERT','UPDATE') THEN
    IF NEW.event_type IN ('gastro_account_round','gastro_account_closed') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account events are managed by scoped procedures';
    END IF;
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $f$;
CREATE TRIGGER app_gastro_account_event_guard BEFORE INSERT OR UPDATE OR DELETE ON public.app_delivery_events
FOR EACH ROW EXECUTE FUNCTION public.app_gastro_account_event_guard();
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_allowed(bid uuid,br uuid,sys text,writing boolean,collecting boolean)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT coalesce(public.app_context_is_valid() AND public.app_context_business_id()=bid AND
   NOT public.app_context_is_platform_admin() AND
   CASE WHEN writing THEN public.app_user_can_operate_branch(bid,br) ELSE public.app_user_can_view_branch(bid,br) END AND
   EXISTS(SELECT 1 FROM public.app_business_config c JOIN public.app_branches b ON b.business_id=c.business_id
      WHERE c.business_id=bid AND c.industry_key IN ('restaurantes','cafeterias_bares') AND b.id=br AND b.active) AND
   public.app_catalog_internal_intake_entitled(bid,sys) AND
   EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=bid AND u.active AND NOT u.is_platform_admin
      AND (u.role='admin' OR CASE WHEN collecting THEN u.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb
         ELSE u.permissions @> '{"delivery.manage":true}'::jsonb OR u.permissions @> '{"delivery.view":true,"delivery.waiter":true}'::jsonb END)),false)
$f$;
REVOKE ALL ON FUNCTION public.app_gastro_account_allowed(uuid,uuid,text,boolean,boolean) FROM PUBLIC,mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_link(bid uuid,br uuid,sys text,oid uuid,aid uuid,guest text,fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE o public.app_delivery_orders%ROWTYPE; root public.app_delivery_orders%ROWTYPE; first_event jsonb; round_no int;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,true,false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account access denied'; END IF;
 IF length(btrim(coalesce(guest,''))) NOT BETWEEN 2 AND 90 OR guest ~ '[[:cntrl:]]' OR fingerprint IS NULL OR fingerprint !~ '^[0-9a-f]{64}$' THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Invalid named account';
 END IF;
 SELECT * INTO root FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=aid FOR UPDATE;
 IF root.id IS NULL OR root.address IS DISTINCT FROM 'Consumo en el local' THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account not found'; END IF;
 SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=oid FOR UPDATE;
 IF o.id IS NULL OR o.created_at IS DISTINCT FROM transaction_timestamp() OR o.created_by IS DISTINCT FROM public.app_context_user_id() OR o.address IS DISTINCT FROM 'Consumo en el local'
 OR o.recipient_name IS DISTINCT FROM btrim(guest) OR o.status<>'confirmed' OR o.cashier_collectable IS NOT TRUE OR o.customer_id IS NOT NULL
 OR o.payment_method IS NOT NULL OR o.scheduled_for IS NOT NULL OR o.delivery_fee<>0 OR o.total<=0
 OR NOT EXISTS(SELECT 1 FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid)
 OR EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND
       (e.event_type IN ('catalog_created','catalog_sale_created','gastro_account_round') OR (e.event_type='created' AND e.details->>'roomTable' IS NOT NULL))) THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Only a new unpaid local order may join a named account';
 END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_closed') THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account is closed';
 END IF;
 IF oid<>aid THEN
   SELECT e.details INTO first_event FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text AND e.details->>'round'='1';
   IF first_event IS NULL OR first_event->>'name' IS DISTINCT FROM btrim(guest) THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account changed'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM public.app_delivery_events WHERE business_id=bid AND order_id=aid AND event_type='gastro_account_round') THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account already exists'; END IF;
 END IF;
 SELECT count(*)+1 INTO round_no FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 IF round_no>100 THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account round limit reached'; END IF;
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
 VALUES(bid,oid,public.app_context_user_id(),'gastro_account_round',jsonb_build_object('accountId',aid,'round',round_no,'name',btrim(guest),'fingerprint',fingerprint));
 RETURN jsonb_build_object('accountId',aid,'round',round_no);
END $f$;
REVOKE ALL ON FUNCTION public.app_gastro_account_link(uuid,uuid,text,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_gastro_account_link(uuid,uuid,text,uuid,uuid,text,text) TO mattsystem_app;
-- SPLIT
-- SPLIT
-- Cores are exact copies of the currently deployed payment implementations,
-- with their internal call linked to the private core, not the public wrapper.
CREATE OR REPLACE FUNCTION public.app_gastro_complete_sale_core(bid uuid, sys text, oid uuid, method text)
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
REVOKE ALL ON FUNCTION public.app_gastro_complete_sale_core(uuid,text,uuid,text) FROM PUBLIC,mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_order_payment_core(bid uuid, sys text, branch uuid, entity_id uuid, entity_kind text, op text, parameters jsonb DEFAULT '{}'::jsonb)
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
  receipt:=public.app_gastro_complete_sale_core(bid,sys,oid,method);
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
REVOKE ALL ON FUNCTION public.app_gastro_order_payment_core(uuid,text,uuid,uuid,text,text,jsonb) FROM PUBLIC,mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_catalog_complete_sale(bid uuid,sys text,oid uuid,method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF public.app_context_is_valid() AND public.app_context_business_id()=bid AND NOT public.app_context_is_platform_admin()
 AND EXISTS(SELECT 1 FROM public.app_delivery_events e JOIN public.app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
   WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='gastro_account_round' AND public.app_user_can_view_branch(bid,o.branch_id))
 THEN RETURN '{"error":"account_collect"}'; END IF;
 RETURN public.app_gastro_complete_sale_core(bid,sys,oid,method);
END $f$;
CREATE OR REPLACE FUNCTION public.app_order_payment_action(bid uuid,sys text,branch uuid,entity_id uuid,entity_kind text,op text,parameters jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF entity_kind='order' AND op IN ('choose','attach','collect') AND public.app_context_is_valid() AND public.app_context_business_id()=bid
 AND NOT public.app_context_is_platform_admin() AND public.app_user_can_view_branch(bid,branch)
 AND EXISTS(SELECT 1 FROM public.app_delivery_events e JOIN public.app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
   WHERE e.business_id=bid AND e.order_id=entity_id AND o.branch_id=branch AND e.event_type='gastro_account_round')
 THEN RETURN '{"error":"account_collect"}'; END IF;
 RETURN public.app_gastro_order_payment_core(bid,sys,branch,entity_id,entity_kind,op,parameters);
END $f$;
REVOKE ALL ON FUNCTION public.app_order_payment_action(uuid,text,uuid,uuid,text,text,jsonb),public.app_catalog_complete_sale(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_order_payment_action(uuid,text,uuid,uuid,text,text,jsonb),public.app_catalog_complete_sale(uuid,text,uuid,text) TO mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_read(bid uuid,br uuid,sys text,aid uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE result jsonb; account jsonb; rounds jsonb; cashier boolean;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,false,false) THEN RETURN '{"error":"forbidden"}'; END IF;
 cashier:=public.app_gastro_account_allowed(bid,br,sys,false,true);
 WITH roots AS (
  SELECT o.id,o.created_at,e.details->>'name' AS name,c.details AS closure,c.created_at AS closed_at
  FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='gastro_account_round' AND e.details->>'accountId'=o.id::text AND e.details->>'round'='1'
  LEFT JOIN public.app_delivery_events c ON c.business_id=o.business_id AND c.order_id=o.id AND c.event_type='gastro_account_closed'
  WHERE o.business_id=bid AND o.branch_id=br AND (aid IS NULL OR o.id=aid)
    AND (c.id IS NULL OR cashier)
  ORDER BY (c.id IS NOT NULL),coalesce(c.created_at,o.created_at) DESC
  LIMIT CASE WHEN aid IS NULL THEN 300 ELSE 1 END
 ), summaries AS (
  SELECT r.*,q.total,q.round_count,q.ids
  FROM roots r CROSS JOIN LATERAL (
   SELECT coalesce(sum(o.total) FILTER(WHERE o.status<>'cancelled'),0) AS total,count(*)::int AS round_count,
    coalesce(jsonb_agg(o.id ORDER BY o.id) FILTER(WHERE o.status<>'cancelled'),'[]'::jsonb) AS ids
   FROM public.app_delivery_events e JOIN public.app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
   WHERE e.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=r.id::text
  ) q
 )
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'createdAt',created_at,'closedAt',closed_at,'status',coalesce(closure->>'status','open'),
  'total',coalesce((closure->>'total')::numeric,total),'roundCount',round_count,'ids',ids,'method',closure->>'method') ORDER BY (closed_at IS NOT NULL),coalesce(closed_at,created_at) DESC),'[]'::jsonb)
 INTO result FROM summaries;
 IF aid IS NULL THEN RETURN jsonb_build_object('accounts',result,'canCollect',cashier); END IF;
 account:=result->0;
 IF account IS NULL THEN RETURN '{"error":"not_found"}'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'number',coalesce(o.daily_order_number,o.order_number),'round',(e.details->>'round')::int,
  'status',o.status,'total',o.total,'notes',o.notes,'createdAt',o.created_at,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total,'preparation_area',i.preparation_area) ORDER BY i.created_at,i.id) FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=o.id),'[]'::jsonb)) ORDER BY (e.details->>'round')::int),'[]'::jsonb)
 INTO rounds FROM public.app_delivery_events e JOIN public.app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
 WHERE e.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 RETURN jsonb_build_object('account',account,'rounds',rounds,'canCollect',cashier);
END $f$;
REVOKE ALL ON FUNCTION public.app_gastro_account_read(uuid,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_gastro_account_read(uuid,uuid,text,uuid) TO mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_collect(bid uuid,br uuid,sys text,aid uuid,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE root public.app_delivery_orders%ROWTYPE; closed jsonb; amt numeric; ids jsonb; item record; receipt jsonb; method text:=p->>'method'; disposition text:=p->>'action'; receipts jsonb:='[]'::jsonb;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,true,true) THEN RETURN '{"error":"forbidden"}'; END IF;
 IF disposition NOT IN ('collect','cancel') OR p->'confirmed' IS DISTINCT FROM 'true'::jsonb
 OR jsonb_typeof(p->'total') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'ids') IS DISTINCT FROM 'array'
 OR (disposition='collect' AND (method IS NULL OR method NOT IN ('Efectivo','Transferencia'))) THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT * INTO root FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=aid FOR UPDATE;
 IF root.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text AND e.details->>'round'='1') THEN RETURN '{"error":"not_found"}'; END IF;
 SELECT e.details INTO closed FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_closed';
 IF closed IS NOT NULL THEN
  IF closed->>'status'=(CASE WHEN disposition='collect' THEN 'paid' ELSE 'cancelled' END)
    AND closed->>'method' IS NOT DISTINCT FROM method AND closed->'total'=p->'total'
    AND (closed->'ids') @> (p->'ids') AND (closed->'ids') <@ (p->'ids') AND jsonb_array_length(closed->'ids')=jsonb_array_length(p->'ids')
  THEN RETURN closed||jsonb_build_object('ok',true,'duplicate',true); END IF;
  RETURN '{"error":"changed"}';
 END IF;
 -- An append locks the same root. Lock all rounds, then re-read amounts/status
 -- so cancellation and settlement cannot race against an out-of-date receipt.
 PERFORM o.id FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id
 WHERE o.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text ORDER BY o.id FOR UPDATE OF o;
 SELECT coalesce(sum(o.total) FILTER(WHERE o.status<>'cancelled'),0),coalesce(jsonb_agg(o.id ORDER BY o.id) FILTER(WHERE o.status<>'cancelled'),'[]'::jsonb)
 INTO amt,ids FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id
 WHERE o.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 IF amt IS DISTINCT FROM (p->>'total')::numeric OR NOT (ids @> (p->'ids') AND ids <@ (p->'ids') AND jsonb_array_length(ids)=jsonb_array_length(p->'ids')) THEN RETURN '{"error":"changed"}'; END IF;
 IF (disposition='collect' AND (amt<=0 OR jsonb_array_length(ids)=0)) OR (disposition='cancel' AND (amt<>0 OR jsonb_array_length(ids)<>0 OR method IS NOT NULL)) THEN RETURN '{"error":"invalid"}'; END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_events e JOIN public.app_delivery_events a ON a.business_id=e.business_id AND a.order_id=e.order_id AND a.event_type='gastro_account_round' WHERE e.business_id=bid AND e.event_type IN ('catalog_sale_created','catalog_sale_reversed') AND a.details->>'accountId'=aid::text) THEN RETURN '{"error":"changed"}'; END IF;
 -- Acquire the union of product and stock locks in the same order as a normal
 -- sale before any cash lock. This prevents opposite-round inventory deadlocks.
 PERFORM pr.id FROM public.app_products pr WHERE pr.business_id=bid AND pr.id IN (
   SELECT i.product_id FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id IN (SELECT value::uuid FROM jsonb_array_elements_text(ids))
 ) ORDER BY pr.id FOR SHARE;
 PERFORM bi.product_id FROM public.app_branch_inventory bi WHERE bi.business_id=bid AND bi.branch_id=br AND bi.product_id IN (
   SELECT i.product_id FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id IN (SELECT value::uuid FROM jsonb_array_elements_text(ids))
 ) ORDER BY bi.product_id FOR UPDATE;
 FOR item IN SELECT o.id,o.total FROM public.app_delivery_orders o WHERE o.business_id=bid AND o.branch_id=br AND o.id IN (SELECT value::uuid FROM jsonb_array_elements_text(ids)) ORDER BY o.id LOOP
   receipt:=public.app_gastro_order_payment_core(bid,sys,br,item.id,'order','collect',jsonb_build_object('method',method,'confirmed',true,'total',item.total));
   IF receipt IS NULL OR receipt?'error' OR receipt->>'duplicate' IS DISTINCT FROM 'false' THEN
    RAISE EXCEPTION USING ERRCODE='MSGA2',MESSAGE=coalesce(receipt->>'error','payment');
   END IF;
   receipts:=receipts||jsonb_build_array(jsonb_build_object('orderId',item.id,'saleId',receipt->'saleId','saleNumber',receipt->'saleNumber','total',item.total));
 END LOOP;
 closed:=jsonb_build_object('accountId',aid,'status',CASE WHEN disposition='collect' THEN 'paid' ELSE 'cancelled' END,'method',method,'total',amt,'ids',ids,'receipts',receipts);
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,aid,public.app_context_user_id(),'gastro_account_closed',closed);
 RETURN closed||jsonb_build_object('ok',true,'duplicate',false);
EXCEPTION WHEN SQLSTATE 'MSGA2' THEN
 RETURN jsonb_build_object('error',CASE WHEN SQLERRM IN ('stock','cash_closed','cash_previous_day','changed','conflict','unavailable') THEN SQLERRM ELSE 'payment' END);
END $f$;
REVOKE ALL ON FUNCTION public.app_gastro_account_collect(uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_gastro_account_collect(uuid,uuid,text,uuid,jsonb) TO mattsystem_app;
-- SPLIT
INSERT INTO public.schema_migrations(version) VALUES('20261228_gastro_named_accounts') ON CONFLICT DO NOTHING;

