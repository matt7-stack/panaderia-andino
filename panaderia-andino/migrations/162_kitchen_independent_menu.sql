-- Kitchen is an operational board, not a published-menu feature.
-- Keep the existing entitlement, signed context, branch restrictions and minimal projection.
CREATE OR REPLACE FUNCTION public.app_catalog_kitchen_board(bid uuid, sys text, branch uuid, op text, oid uuid DEFAULT NULL::uuid, next_status text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE uid uuid:=public.app_context_user_id(); actor public.app_users%ROWTYPE; o public.app_delivery_orders%ROWTYPE;
 enabled boolean:=false; kitchen boolean:=false; delivery boolean:=false; operate boolean:=false; queue jsonb; truncated boolean:=false;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 kitchen:=actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.kitchen":true}'::jsonb,false);
 delivery:=actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false) OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false);
 IF NOT (kitchen OR delivery) OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=branch AND b.active) OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT public.app_catalog_gastronomy_allowed(bid) INTO enabled;
 IF enabled THEN enabled:=public.app_catalog_intake_entitled(bid,sys) IS TRUE; END IF;
 operate:=kitchen AND public.app_user_can_operate_branch(bid,branch) IS TRUE;
 IF op='info' THEN RETURN jsonb_build_object('enabled',enabled,'canView',enabled AND kitchen,'canOperate',enabled AND operate); END IF;
 IF NOT kitchen THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF NOT enabled THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF op='queue' THEN
  -- Minimal preparation projection: recipient name and order number only; no address, telephone, payment, price or audit payload.
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',q.id,'orderNumber',q.order_number,'recipientName',left(q.recipient_name,120),'fulfillment',CASE q.address WHEN 'Consumo en el local' THEN 'local' WHEN 'Retiro en el local' THEN 'pickup' ELSE 'delivery' END,'status',q.status,
   'createdAt',q.created_at,'updatedAt',q.updated_at,'scheduledFor',q.scheduled_for,'notes',coalesce(q.notes,''),
   'items',coalesce((SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity) ORDER BY i.created_at,i.id)
      FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=q.id AND (i.preparation_area IS NULL OR i.preparation_area='kitchen')),'[]'::jsonb))
   ORDER BY CASE q.status WHEN 'confirmed' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,q.created_at,q.id),'[]'::jsonb)
  INTO queue
  FROM (SELECT d.id,d.order_number,d.recipient_name,d.address,d.status,d.created_at,d.updated_at,d.scheduled_for,d.notes
    FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.status IN ('confirmed','preparing','ready') AND public.app_catalog_order_requires_kitchen(bid,d.id)
    ORDER BY CASE d.status WHEN 'confirmed' THEN 0 WHEN 'preparing' THEN 1 ELSE 2 END,d.created_at,d.id LIMIT 200) q;
  SELECT count(*)>200 INTO truncated FROM (SELECT 1 FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.status IN ('confirmed','preparing','ready') AND public.app_catalog_order_requires_kitchen(bid,d.id) LIMIT 201) a;
  RETURN jsonb_build_object('enabled',true,'canView',true,'canOperate',operate,'orders',queue,'truncated',truncated);
 ELSIF op='status' THEN
  IF NOT operate THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF oid IS NULL OR next_status IS NULL OR next_status NOT IN ('preparing','ready') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid FOR UPDATE;
  IF NOT FOUND OR public.app_catalog_order_requires_kitchen(bid,oid) IS NOT TRUE THEN RETURN jsonb_build_object('error','not_found'); END IF;
  IF o.status=next_status THEN RETURN jsonb_build_object('id',o.id,'status',o.status,'duplicate',true); END IF;
  IF NOT ((o.status='confirmed' AND next_status='preparing') OR (o.status='preparing' AND next_status='ready')) THEN RETURN jsonb_build_object('error','conflict'); END IF;
  UPDATE public.app_delivery_orders d SET status=next_status,updated_at=now() WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid;
  INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
   VALUES(bid,oid,uid,'status_'||next_status,jsonb_build_object('from',o.status,'to',next_status,'source','kitchen'));
  RETURN jsonb_build_object('id',o.id,'status',next_status,'duplicate',false);
 END IF;
 RETURN jsonb_build_object('error','invalid');
END $function$;

REVOKE ALL ON FUNCTION public.app_catalog_kitchen_board(uuid,text,uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_kitchen_board(uuid,text,uuid,text,uuid,text) TO mattsystem_app,panaderia_owner;
INSERT INTO public.schema_migrations(version) VALUES('162_kitchen_independent_menu') ON CONFLICT DO NOTHING;
