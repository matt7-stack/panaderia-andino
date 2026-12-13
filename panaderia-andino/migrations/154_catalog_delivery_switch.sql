-- Reuse the existing delivery flag without deleting orders, history, or licenses.
-- Finish outstanding deliveries after disabling new delivery orders.

CREATE OR REPLACE FUNCTION public.app_catalog_delivery_board(
 bid uuid,
 sys text,
 branch uuid,
 op text,
 oid uuid DEFAULT NULL,
 next_status text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
 uid uuid := public.app_context_user_id();
 actor public.app_users%ROWTYPE;
 o public.app_delivery_orders%ROWTYPE;
 enabled boolean := false;
 service_enabled boolean := false;
 outstanding boolean := false;
 can_view boolean := false;
 can_manage boolean := false;
 queue jsonb := '[]'::jsonb;
 truncated boolean := false;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid
     AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN
  RETURN jsonb_build_object('error','forbidden');
 END IF;

 SELECT * INTO actor FROM public.app_users u
  WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;

 can_view := actor.role='admin'
  OR coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false)
  OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false)
  OR coalesce(actor.permissions @> '{"delivery.dispatch":true}'::jsonb,false);
 can_manage := actor.role='admin'
  OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false)
  OR coalesce(actor.permissions @> '{"delivery.dispatch":true}'::jsonb,false);

 IF NOT can_view
    OR NOT EXISTS(SELECT 1 FROM public.app_branches b WHERE b.business_id=bid AND b.id=branch AND b.active)
    OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE THEN
  RETURN jsonb_build_object('error','forbidden');
 END IF;

 enabled := public.app_catalog_gastronomy_allowed(bid)
  AND EXISTS(SELECT 1 FROM public.app_catalog_menu_config c
    WHERE c.business_id=bid AND c.live_type='gastronomic')
  AND public.app_catalog_intake_entitled(bid,sys) IS TRUE;

 can_manage := can_manage AND public.app_user_can_operate_branch(bid,branch) IS TRUE;

 IF NOT enabled THEN RETURN jsonb_build_object('error','unavailable'); END IF;

 SELECT COALESCE(c.catalog_delivery,false) INTO service_enabled FROM public.app_business_config c WHERE c.business_id=bid;
 service_enabled:=COALESCE(service_enabled,false);
 -- Turning off new deliveries never strands an existing order, even in preparation.
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_orders d
  WHERE d.business_id=bid AND d.branch_id=branch
   AND d.status IN ('pending','confirmed','preparing','ready','out_for_delivery')
   AND d.address NOT IN ('Retiro en el local','Consumo en el local')) INTO outstanding;
 IF op='info' THEN
  RETURN jsonb_build_object('enabled',service_enabled OR outstanding,'serviceEnabled',service_enabled,
   'hasOutstanding',outstanding,'canView',service_enabled OR outstanding,
   'canManage',can_manage AND (service_enabled OR outstanding));
 END IF;
 -- Status requests (including an identical retry of the last delivery) remain valid.
 IF op='queue' AND NOT service_enabled AND NOT outstanding THEN
  RETURN jsonb_build_object('enabled',false,'serviceEnabled',false,'hasOutstanding',false,'canView',false,'canManage',false,'orders','[]'::jsonb,'truncated',false);
 END IF;

 IF op='queue' THEN
  -- Only the dispatch board receives address, phone and exact coordinates.
  -- The kitchen board intentionally keeps its separate minimal projection.
  SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',q.id,
   'orderNumber',q.order_number,
   'recipientName',left(q.recipient_name,120),
   'phone',q.phone,
   'address',q.address,
   'status',q.status,
   'createdAt',q.created_at,
   'updatedAt',q.updated_at,
   'notes',coalesce(q.notes,''),
   'latitude',q.delivery_latitude,
   'longitude',q.delivery_longitude,
   'mapsUrl',CASE WHEN q.delivery_latitude IS NOT NULL AND q.delivery_longitude IS NOT NULL
    THEN 'https://www.google.com/maps/search/?api=1&query='||q.delivery_latitude::text||','||q.delivery_longitude::text
    ELSE NULL END,
   'items',coalesce((
    SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity)
     ORDER BY i.created_at,i.id)
    FROM public.app_delivery_order_items i
    WHERE i.business_id=bid AND i.order_id=q.id
   ),'[]'::jsonb)
  ) ORDER BY CASE q.status WHEN 'out_for_delivery' THEN 0 ELSE 1 END,q.created_at,q.id),'[]'::jsonb)
  INTO queue
  FROM (
   SELECT d.id,d.order_number,d.recipient_name,d.phone,d.address,d.status,d.created_at,d.updated_at,
    d.notes,d.delivery_latitude,d.delivery_longitude
   FROM public.app_delivery_orders d
   WHERE d.business_id=bid AND d.branch_id=branch
    AND d.status IN ('ready','out_for_delivery')
    AND d.address NOT IN ('Retiro en el local','Consumo en el local')
   ORDER BY CASE d.status WHEN 'out_for_delivery' THEN 0 ELSE 1 END,d.created_at,d.id
   LIMIT 200
  ) q;

  SELECT count(*)>200 INTO truncated FROM (
   SELECT 1 FROM public.app_delivery_orders d
   WHERE d.business_id=bid AND d.branch_id=branch
    AND d.status IN ('ready','out_for_delivery')
    AND d.address NOT IN ('Retiro en el local','Consumo en el local')
   LIMIT 201
  ) x;

  RETURN jsonb_build_object('enabled',true,'serviceEnabled',service_enabled,'hasOutstanding',outstanding,'canView',true,'canManage',can_manage,
   'orders',queue,'truncated',truncated);

 ELSIF op='status' THEN
  IF NOT can_manage THEN RETURN jsonb_build_object('error','forbidden'); END IF;
  IF oid IS NULL OR next_status IS NULL OR next_status NOT IN ('out_for_delivery','delivered') THEN
   RETURN jsonb_build_object('error','invalid');
  END IF;

  SELECT * INTO o FROM public.app_delivery_orders d
   WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid
    AND d.address NOT IN ('Retiro en el local','Consumo en el local')
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;

  IF o.status=next_status THEN
   RETURN jsonb_build_object('id',o.id,'status',o.status,'duplicate',true);
  END IF;
  IF NOT ((o.status='ready' AND next_status='out_for_delivery')
    OR (o.status='out_for_delivery' AND next_status='delivered')) THEN
   RETURN jsonb_build_object('error','conflict');
  END IF;

  UPDATE public.app_delivery_orders d
   SET status=next_status,
    delivered_at=CASE WHEN next_status='delivered' THEN now() ELSE d.delivered_at END,
    updated_at=now()
   WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid;

  INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
   VALUES(bid,oid,uid,'status_'||next_status,
    jsonb_build_object('from',o.status,'to',next_status,'source','delivery'));

  RETURN jsonb_build_object('id',o.id,'status',next_status,'duplicate',false);
 END IF;

 RETURN jsonb_build_object('error','invalid');
END
$function$;

CREATE OR REPLACE FUNCTION public.app_catalog_internal_delivery_allowed(bid uuid, fulfillment text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $guard$
DECLARE cfg public.app_business_config%ROWTYPE;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_user_id() IS NOT NULL
   AND (public.app_context_business_id()=bid OR public.app_context_is_platform_admin())) IS NOT TRUE THEN RETURN false; END IF;
 IF fulfillment IN ('local','pickup') THEN RETURN true; END IF;
 IF fulfillment IS DISTINCT FROM 'delivery' THEN RETURN false; END IF;
 -- Serialize with the catalog settings update; preserve conventional orders for other industries.
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid FOR SHARE;
 IF NOT FOUND OR cfg.industry_key NOT IN ('restaurantes','cafeterias_bares') THEN RETURN true; END IF;
 RETURN cfg.catalog_delivery IS TRUE;
END
$guard$;

REVOKE ALL ON FUNCTION public.app_catalog_internal_delivery_allowed(uuid,text) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION public.app_catalog_internal_delivery_allowed(uuid,text) TO mattsystem_app, panaderia_owner;

INSERT INTO public.schema_migrations(version,applied_at) VALUES('154_catalog_delivery_switch',now()) ON CONFLICT(version) DO NOTHING;
