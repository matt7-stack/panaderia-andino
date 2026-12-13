-- Gastronomic preparation routing is opt-in and snapshots each new order line.
-- Existing lines stay unclassified; non-food businesses keep the previous workflow.
-- Drinks-only orders require a separate cashier readiness action.

CREATE OR REPLACE FUNCTION public.app_catalog_snapshot_preparation_area()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $area$
DECLARE area text;
BEGIN
 -- A null snapshot denotes an order using the original workflow.
 NEW.preparation_area:=NULL;
 IF EXISTS(SELECT 1 FROM public.app_business_config c WHERE c.business_id=NEW.business_id
   AND c.industry_key IN ('restaurantes','cafeterias_bares') AND c.gastronomic_area_routing_enabled) THEN
  SELECT p.preparation_area INTO area FROM public.app_products p WHERE p.id=NEW.product_id AND p.business_id=NEW.business_id;
  -- Unknown, manual and newly created products are sent to kitchen rather than silently dropped.
  NEW.preparation_area:=CASE WHEN area IN ('bar','dispatch') THEN area ELSE 'kitchen' END;
 END IF;
 RETURN NEW;
END
$area$;

CREATE TRIGGER app_catalog_snapshot_preparation_area BEFORE INSERT ON public.app_delivery_order_items FOR EACH ROW EXECUTE FUNCTION public.app_catalog_snapshot_preparation_area();

CREATE OR REPLACE FUNCTION public.app_catalog_order_requires_kitchen(bid uuid,oid uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'pg_catalog','public'
AS $needs$
 SELECT NOT EXISTS(SELECT 1 FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid)
 OR EXISTS(SELECT 1 FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid
 AND (i.preparation_area IS NULL OR i.preparation_area='kitchen'))
$needs$;

CREATE OR REPLACE FUNCTION public.app_catalog_preparation_owner(bid uuid,sys text,changes jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog','public'
AS $owner$
DECLARE cfg public.app_business_config%ROWTYPE; entry jsonb; pid uuid; area text; n int;
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_catalog_gastronomy_allowed(bid) IS NOT TRUE OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF changes IS NOT NULL THEN
  IF jsonb_typeof(changes) IS DISTINCT FROM 'object' OR (changes-ARRAY['enabled','products'])<>'{}'::jsonb
     OR jsonb_typeof(changes->'enabled') IS DISTINCT FROM 'boolean'
     OR jsonb_typeof(changes->'products') IS DISTINCT FROM 'array'
     OR jsonb_array_length(changes->'products')>500 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  FOR entry IN SELECT value FROM jsonb_array_elements(changes->'products') LOOP
   IF jsonb_typeof(entry) IS DISTINCT FROM 'object' OR (entry-ARRAY['id','area'])<>'{}'::jsonb OR
    coalesce(entry->>'id','') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    OR coalesce(entry->>'area','') NOT IN ('unassigned','kitchen','bar','dispatch') THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF NOT EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=bid AND p.id=(entry->>'id')::uuid AND p.active) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  END LOOP;
  IF (SELECT count(DISTINCT value->>'id') FROM jsonb_array_elements(changes->'products'))<>jsonb_array_length(changes->'products') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  -- Validate all proposed changes before mutating any row. Product IDs are scoped to this business.
  FOR entry IN SELECT value FROM jsonb_array_elements(changes->'products') ORDER BY value->>'id' LOOP
   pid:=(entry->>'id')::uuid; area:=entry->>'area';
   UPDATE public.app_products SET preparation_area=area,updated_at=now() WHERE business_id=bid AND id=pid AND active;
  END LOOP;
  UPDATE public.app_business_config SET gastronomic_area_routing_enabled=(changes->>'enabled')::boolean WHERE business_id=bid RETURNING * INTO cfg;
 END IF;
 RETURN jsonb_build_object('enabled',cfg.gastronomic_area_routing_enabled,'unassigned',(SELECT count(*) FROM public.app_products p WHERE p.business_id=bid AND p.active AND p.preparation_area='unassigned'),
 'products',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'category',p.category,'area',p.preparation_area) ORDER BY p.name,p.id) FROM public.app_products p WHERE p.business_id=bid AND p.active),'[]'::jsonb));
END
$owner$;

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
 SELECT public.app_catalog_gastronomy_allowed(bid) AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config c WHERE c.business_id=bid AND c.live_type='gastronomic') INTO enabled;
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

REVOKE ALL ON FUNCTION public.app_catalog_snapshot_preparation_area() FROM PUBLIC;

REVOKE ALL ON FUNCTION public.app_catalog_order_requires_kitchen(uuid,uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_catalog_order_requires_kitchen(uuid,uuid) TO mattsystem_app,panaderia_owner;

REVOKE ALL ON FUNCTION public.app_catalog_preparation_owner(uuid,text,jsonb) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_catalog_preparation_owner(uuid,text,jsonb) TO mattsystem_app,panaderia_owner;

INSERT INTO public.schema_migrations(version) VALUES('155_catalog_kitchen_routing') ON CONFLICT DO NOTHING;
