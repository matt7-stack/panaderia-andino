-- Daily customer-facing numbers for gastronomy. The immutable legacy order_number and UUID remain the integration identifiers.
-- Allocate once per business/day (America/Asuncion), sharing web and local orders; keep existing identifiers and idempotency.
-- Dispatch is an operational board, independent of publishing a storefront.
ALTER TABLE public.app_delivery_orders ADD COLUMN IF NOT EXISTS order_day date, ADD COLUMN IF NOT EXISTS daily_order_seq bigint, ADD COLUMN IF NOT EXISTS daily_order_number text;

CREATE TABLE IF NOT EXISTS public.app_daily_order_counters (business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE, order_day date NOT NULL, last_number bigint NOT NULL CHECK(last_number>0), PRIMARY KEY(business_id,order_day));

ALTER TABLE public.app_daily_order_counters ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.app_daily_order_counters FROM PUBLIC,mattsystem_app;

WITH ranked AS (SELECT d.id,(d.created_at AT TIME ZONE 'America/Asuncion')::date AS day,row_number() OVER(PARTITION BY d.business_id,(d.created_at AT TIME ZONE 'America/Asuncion')::date ORDER BY d.created_at,d.id) AS seq FROM public.app_delivery_orders d JOIN public.app_business_config c ON c.business_id=d.business_id WHERE c.industry_key IN ('restaurantes','cafeterias_bares')) UPDATE public.app_delivery_orders d SET order_day=r.day,daily_order_seq=r.seq,daily_order_number='PED-'||lpad(r.seq::text,greatest(4,length(r.seq::text)),'0') FROM ranked r WHERE d.id=r.id AND d.daily_order_seq IS NULL;

INSERT INTO public.app_daily_order_counters(business_id,order_day,last_number) SELECT business_id,order_day,max(daily_order_seq) FROM public.app_delivery_orders WHERE daily_order_seq IS NOT NULL GROUP BY business_id,order_day ON CONFLICT(business_id,order_day) DO UPDATE SET last_number=greatest(app_daily_order_counters.last_number,excluded.last_number);

CREATE UNIQUE INDEX IF NOT EXISTS app_delivery_orders_daily_sequence_uidx ON public.app_delivery_orders(business_id,order_day,daily_order_seq) WHERE daily_order_seq IS NOT NULL;

CREATE INDEX IF NOT EXISTS app_delivery_orders_branch_created_idx ON public.app_delivery_orders(business_id,branch_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.app_assign_daily_order_number() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public AS $daily$
DECLARE seq bigint; day date; previous public.app_delivery_orders%ROWTYPE;
BEGIN
 NEW.order_day:=NULL; NEW.daily_order_seq:=NULL; NEW.daily_order_number:=NULL;
 IF NOT public.app_catalog_gastronomy_allowed(NEW.business_id) THEN RETURN NEW; END IF;
 day:=(coalesce(NEW.created_at,now()) AT TIME ZONE 'America/Asuncion')::date;
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.business_id::text,163));
 SELECT * INTO previous FROM public.app_delivery_orders WHERE business_id=NEW.business_id AND idempotency_key=NEW.idempotency_key;
 IF FOUND THEN NEW.order_day:=previous.order_day; NEW.daily_order_seq:=previous.daily_order_seq; NEW.daily_order_number:=previous.daily_order_number; RETURN NEW; END IF;
 INSERT INTO public.app_daily_order_counters(business_id,order_day,last_number) VALUES(NEW.business_id,day,1)
 ON CONFLICT(business_id,order_day) DO UPDATE SET last_number=app_daily_order_counters.last_number+1 RETURNING last_number INTO seq;
 NEW.order_day:=day; NEW.daily_order_seq:=seq; NEW.daily_order_number:='PED-'||lpad(seq::text,greatest(4,length(seq::text)),'0');
 RETURN NEW;
END $daily$;

REVOKE ALL ON FUNCTION public.app_assign_daily_order_number() FROM PUBLIC;

CREATE OR REPLACE TRIGGER app_assign_daily_order_number BEFORE INSERT ON public.app_delivery_orders FOR EACH ROW EXECUTE FUNCTION public.app_assign_daily_order_number();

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
  FROM (SELECT d.id,coalesce(d.daily_order_number,d.order_number) AS order_number,d.recipient_name,d.address,d.status,d.created_at,d.updated_at,d.scheduled_for,d.notes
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

CREATE OR REPLACE FUNCTION public.app_catalog_delivery_board(bid uuid, sys text, branch uuid, op text, oid uuid DEFAULT NULL::uuid, next_status text DEFAULT NULL::text)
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
   SELECT d.id,coalesce(d.daily_order_number,d.order_number) AS order_number,d.recipient_name,d.phone,d.address,d.status,d.created_at,d.updated_at,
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

CREATE OR REPLACE FUNCTION public.app_catalog_submit_order_v2(bid uuid, sys text, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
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
  fee:=CASE WHEN payload->>'method'='delivery' THEN cfg.catalog_delivery_fee ELSE 0 END;
  IF jsonb_typeof(payload->'expectedDeliveryFee') IS DISTINCT FROM 'number' OR coalesce(payload->>'expectedDeliveryFee','') !~ '^[0-9]{1,7}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF (payload->>'method'='pickup' OR cfg.catalog_profile->>'deliveryTariffActive' IS DISTINCT FROM 'true') AND (payload->>'expectedDeliveryFee')::numeric<>fee THEN RETURN jsonb_build_object('error','changed'); END IF;
  IF (payload->>'method'='pickup' AND NOT cfg.catalog_pickup) OR (payload->>'method'='delivery' AND NOT cfg.catalog_delivery) OR (preference='transfer' AND cfg.catalog_whatsapp='') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 END IF;
 result:=public.app_catalog_submit_order(bid,sys,payload);
 IF result ? 'error' THEN RETURN result; END IF;
 IF result->>'duplicate'='false' THEN
  fee:=CASE WHEN payload->>'method'='delivery' THEN cfg.catalog_delivery_fee ELSE 0 END;
  IF payload->>'method'='delivery' AND cfg.catalog_profile->>'deliveryTariffActive'='true' THEN
   SELECT delivery_fee INTO fee FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
  END IF;
  IF (result->>'subtotal')::numeric+fee>1000000000 THEN RAISE EXCEPTION 'Catalog total exceeds limit'; END IF;
  UPDATE public.app_delivery_orders SET catalog_payment_preference=preference,delivery_fee=fee,total=subtotal+fee WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
 END IF;
 SELECT * INTO order_row FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||(payload->>'requestId');
 RETURN result||jsonb_build_object('deliveryFee',order_row.delivery_fee,'total',order_row.total,'displayOrderNumber',coalesce(order_row.daily_order_number,order_row.order_number));
END $function$;

INSERT INTO public.schema_migrations(version) VALUES('163_daily_order_numbers_dispatch') ON CONFLICT DO NOTHING;
