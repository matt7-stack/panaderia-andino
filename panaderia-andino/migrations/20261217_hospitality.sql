-- Branch configuration is opt-in. Existing orders and production batches keep their original schema.
CREATE TABLE IF NOT EXISTS public.app_room_settings(
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 branch_id uuid NOT NULL REFERENCES public.app_branches(id) ON DELETE CASCADE,
 tables_count integer NOT NULL DEFAULT 0 CHECK(tables_count BETWEEN 0 AND 100),
 seats integer NOT NULL DEFAULT 4 CHECK(seats BETWEEN 1 AND 40),
 duration integer NOT NULL DEFAULT 90 CHECK(duration BETWEEN 15 AND 360),
 online boolean NOT NULL DEFAULT false,
 lead_minutes integer NOT NULL DEFAULT 0 CHECK(lead_minutes BETWEEN 0 AND 43200),
 PRIMARY KEY(business_id,branch_id)
);
CREATE TABLE IF NOT EXISTS public.app_room_bookings(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid NOT NULL,branch_id uuid NOT NULL,
 request_id uuid NOT NULL,table_no integer NOT NULL CHECK(table_no BETWEEN 1 AND 100),
 starts_at timestamptz NOT NULL,ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 guest text NOT NULL,phone text NOT NULL,party integer NOT NULL CHECK(party BETWEEN 1 AND 40),
 status text NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed','seated','cancelled','finished')),
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(business_id,branch_id) REFERENCES public.app_room_settings(business_id,branch_id) ON DELETE CASCADE,
 UNIQUE(business_id,request_id)
);
CREATE INDEX IF NOT EXISTS room_booking_window ON public.app_room_bookings(business_id,branch_id,table_no,ends_at);
ALTER TABLE public.app_room_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_room_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_room_settings,public.app_room_bookings FROM PUBLIC,mattsystem_app;
GRANT SELECT,INSERT,UPDATE ON public.app_room_settings TO mattsystem_app;
GRANT SELECT,UPDATE(status) ON public.app_room_bookings TO mattsystem_app;
DROP POLICY IF EXISTS room_read ON public.app_room_settings;
CREATE POLICY room_read ON public.app_room_settings FOR SELECT TO mattsystem_app USING(business_id=public.app_context_business_id() AND public.app_user_can_view_branch(business_id,branch_id));
DROP POLICY IF EXISTS room_write ON public.app_room_settings;
CREATE POLICY room_write ON public.app_room_settings FOR ALL TO mattsystem_app USING(business_id=public.app_context_business_id() AND public.app_user_can_operate_branch(business_id,branch_id) AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=app_room_settings.business_id AND u.active AND u.role='admin'));
DROP POLICY IF EXISTS room_staff ON public.app_room_bookings;
CREATE POLICY room_staff ON public.app_room_bookings FOR ALL TO mattsystem_app USING(business_id=public.app_context_business_id() AND public.app_user_can_operate_branch(business_id,branch_id) AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=app_room_bookings.business_id AND u.active AND (u.role='admin' OR u.permissions @> '{"delivery.manage":true}'::jsonb)));
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_room_public(bid uuid,sys text,op text,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
DECLARE cfg public.app_business_config%ROWTYPE; room public.app_room_settings%ROWTYPE;
 prev public.app_room_bookings%ROWTYPE; start_time timestamptz; end_time timestamptz;
 people integer; chosen integer; rid uuid; answer jsonb; old_time timestamptz; is_food boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
 is_food:=cfg.industry_key IN ('restaurantes','cafeterias_bares');
 IF NOT FOUND OR cfg.catalog_orders_enabled IS NOT TRUE OR cfg.catalog_slug IS NULL OR public.app_catalog_display_published(cfg,sys) IS NOT TRUE OR public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE OR coalesce(cfg.catalog_profile->>'salesMode','orders')<>'orders' THEN RETURN '{"error":"unavailable"}'; END IF;
 SELECT r.* INTO room FROM public.app_room_settings r JOIN public.app_branches b ON b.business_id=r.business_id AND b.id=r.branch_id WHERE r.business_id=bid AND b.active AND b.is_main;
 IF op='info' THEN
   IF is_food AND room.online AND room.tables_count>0 THEN RETURN jsonb_build_object('reservations',true,'seats',room.seats,'duration',room.duration); END IF;
   IF cfg.industry_key='panaderias' AND cfg.catalog_pickup THEN RETURN jsonb_build_object('bakery',true,'lead',coalesce(room.lead_minutes,0)); END IF;
   RETURN '{}';
 END IF;
 IF room.branch_id IS NOT NULL THEN
   SELECT * INTO room FROM public.app_room_settings WHERE business_id=bid AND branch_id=room.branch_id FOR UPDATE;
 END IF;
 IF op IS NULL OR op NOT IN ('reserve','pickup') OR jsonb_typeof(p)<>'object' OR coalesce(p->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' OR coalesce(p->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN '{"error":"invalid"}'; END IF;
 BEGIN
  start_time:=((p->>'date')::date+(p->>'time')::time) AT TIME ZONE 'America/Asuncion';
  rid:=(p->>'requestId')::uuid;
 EXCEPTION WHEN invalid_text_representation OR datetime_field_overflow OR invalid_datetime_format THEN RETURN '{"error":"invalid"}'; END;
 IF rid IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 IF op='pickup' THEN
   IF cfg.industry_key IS DISTINCT FROM 'panaderias' OR cfg.catalog_pickup IS NOT TRUE OR p->>'method' IS DISTINCT FROM 'pickup' OR p->>'businessId' IS DISTINCT FROM bid::text THEN RETURN '{"error":"invalid"}'; END IF;
   PERFORM 1 FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
   SELECT scheduled_for INTO old_time FROM public.app_delivery_orders WHERE business_id=bid AND idempotency_key='catalog:'||rid::text;
   IF FOUND THEN
     IF old_time IS DISTINCT FROM start_time THEN RETURN '{"error":"changed"}'; END IF;
     RETURN public.app_catalog_submit_order_v2(bid,sys,p-'time');
   END IF;
   IF start_time<=now()+make_interval(mins=>coalesce(room.lead_minutes,0)) OR start_time>now()+interval '365 days' OR public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',start_time)->>'open' IS DISTINCT FROM 'true' THEN RETURN '{"error":"pickup_time"}'; END IF;
   answer:=public.app_catalog_submit_order_v2(bid,sys,p-'time');
   IF answer IS NULL OR answer?'error' THEN RETURN answer; END IF;
   UPDATE public.app_delivery_orders SET scheduled_for=start_time WHERE business_id=bid AND idempotency_key='catalog:'||rid::text;
   IF NOT FOUND THEN RAISE EXCEPTION 'Pickup was not saved'; END IF;
   RETURN answer||jsonb_build_object('scheduledFor',start_time);
 END IF;
 IF is_food IS NOT TRUE OR room.online IS NOT TRUE OR room.tables_count<1 OR coalesce(p->>'party','') !~ '^[1-9][0-9]?$' OR length(trim(coalesce(p->>'guest',''))) NOT BETWEEN 2 AND 90 OR coalesce(p->>'phone','') !~ '^[0-9]{6,18}$' THEN RETURN '{"error":"invalid"}'; END IF;
 people:=(p->>'party')::integer;
 SELECT * INTO prev FROM public.app_room_bookings WHERE business_id=bid AND request_id=rid;
 IF FOUND THEN
   IF prev.starts_at<>start_time OR prev.phone<>p->>'phone' OR prev.party<>people OR prev.guest<>trim(p->>'guest') OR prev.status<>'confirmed' THEN RETURN '{"error":"changed"}'; END IF;
   RETURN jsonb_build_object('table',prev.table_no,'duplicate',true);
 END IF;
 end_time:=start_time+make_interval(mins=>room.duration);
 IF people>room.seats OR start_time<=now() OR start_time>now()+interval '90 days' OR public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',now())->>'open' IS DISTINCT FROM 'true' OR EXISTS(SELECT 1 FROM generate_series(start_time,end_time-interval '1 minute',interval '1 minute') t WHERE public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',t)->>'open' IS DISTINCT FROM 'true') THEN RETURN '{"error":"booking_time"}'; END IF;
 IF (SELECT count(*) FROM public.app_room_bookings WHERE business_id=bid AND phone=p->>'phone' AND status='confirmed' AND ends_at>now())>=3 THEN RETURN '{"error":"capacity"}'; END IF;
 SELECT n INTO chosen FROM generate_series(1,room.tables_count) n WHERE NOT EXISTS(
 SELECT 1 FROM public.app_room_bookings b WHERE b.business_id=bid AND b.branch_id=room.branch_id AND b.table_no=n AND b.status IN ('confirmed','seated') AND b.starts_at<end_time AND b.ends_at>start_time)
 AND (start_time>=now()+make_interval(mins=>room.duration) OR NOT EXISTS(
 SELECT 1 FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created'
 WHERE o.business_id=bid AND o.branch_id=room.branch_id AND e.details->>'roomTable'=n::text AND o.status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events x WHERE x.business_id=bid AND x.order_id=o.id AND x.event_type='catalog_sale_created')))
 ORDER BY n LIMIT 1;
 IF chosen IS NULL THEN RETURN '{"error":"no_table"}'; END IF;
 INSERT INTO public.app_room_bookings(business_id,branch_id,request_id,table_no,starts_at,ends_at,guest,phone,party) VALUES(bid,room.branch_id,rid,chosen,start_time,end_time,trim(p->>'guest'),p->>'phone',people);
 RETURN jsonb_build_object('table',chosen);
END $fn$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_room_public(uuid,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_room_public(uuid,text,text,jsonb) TO mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_room_open(bid uuid,br uuid)
RETURNS TABLE(id uuid,seat int,total numeric,ticket text) LANGUAGE sql SECURITY INVOKER SET search_path=pg_catalog,public AS $$
 SELECT o.id,(e.details->>'roomTable')::int,o.total::numeric,coalesce(o.daily_order_number,o.order_number)::text
 FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created'
 WHERE o.business_id=bid AND o.branch_id=br AND e.details->>'roomTable' IS NOT NULL AND o.status<>'cancelled'
 AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events x WHERE x.business_id=bid AND x.order_id=o.id AND x.event_type='catalog_sale_created')
$$;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_room_action(bid uuid,br uuid,sys text,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE cfg public.app_room_settings%ROWTYPE; actor public.app_users%ROWTYPE; n int; amt numeric; ids jsonb; item record; result jsonb; industry text; primary_store boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND public.app_user_can_operate_branch(bid,br) AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO actor FROM public.app_users WHERE id=public.app_context_user_id() AND business_id=bid AND active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT c.industry_key,b.is_main INTO industry,primary_store FROM public.app_business_config c JOIN public.app_branches b ON b.business_id=c.business_id WHERE c.business_id=bid AND b.id=br AND b.active;
 IF NOT FOUND OR industry IS NULL OR industry NOT IN ('panaderias','restaurantes','cafeterias_bares') THEN RETURN '{"error":"invalid"}'; END IF;
 IF p->>'action'='room_settings' AND actor.role='admin' THEN
   INSERT INTO public.app_room_settings(business_id,branch_id) VALUES(bid,br) ON CONFLICT DO NOTHING;
 END IF;
 SELECT * INTO cfg FROM public.app_room_settings WHERE business_id=bid AND branch_id=br FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
 IF p->>'action'='room_settings' AND actor.role='admin' THEN
   IF industry='panaderias' AND primary_store THEN
     UPDATE public.app_room_settings SET lead_minutes=(p->>'lead')::int WHERE business_id=bid AND branch_id=br;
   ELSIF industry<>'panaderias' THEN
     n:=(p->>'count')::int;
     IF EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat>n) OR EXISTS(SELECT 1 FROM public.app_room_bookings WHERE business_id=bid AND branch_id=br AND status IN ('confirmed','seated') AND ends_at>now() AND (table_no>n OR party>(p->>'seats')::int)) THEN RETURN '{"error":"occupied"}'; END IF;
     UPDATE public.app_room_settings SET tables_count=n,seats=(p->>'seats')::int,duration=(p->>'duration')::int,online=primary_store AND n>0 AND p->'online'='true'::jsonb WHERE business_id=bid AND branch_id=br;
   ELSE RETURN '{"error":"invalid"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF industry='panaderias' THEN RETURN '{"error":"invalid"}'; END IF;
 n:=(p->>'seat')::int;
 IF p->>'action'='room_check' AND n BETWEEN 1 AND cfg.tables_count AND (actor.role='admin' OR actor.permissions @> '{"delivery.manage":true}' OR actor.permissions @> '{"delivery.waiter":true}') THEN
   IF EXISTS(SELECT 1 FROM public.app_room_bookings WHERE business_id=bid AND branch_id=br AND table_no=n AND status='confirmed' AND starts_at<=now() AND ends_at>now()) THEN RETURN '{"error":"reserved"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF (actor.role='admin' OR actor.permissions @> '{"delivery.manage":true}') IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 IF p->>'action'='room_booking' THEN
   UPDATE public.app_room_bookings SET status=p->>'status' WHERE business_id=bid AND branch_id=br AND id=(p->>'id')::uuid AND
   ((status='confirmed' AND (p->>'status'='cancelled' OR (p->>'status'='seated' AND starts_at<=now() AND ends_at>now() AND NOT EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat=table_no)))) OR (status='seated' AND p->>'status'='finished' AND NOT EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat=table_no)));
   IF NOT FOUND THEN RETURN '{"error":"occupied"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF p->>'action'='room_collect' AND n BETWEEN 1 AND cfg.tables_count THEN
   PERFORM 1 FROM public.app_delivery_orders o JOIN public.app_room_open(bid,br) v ON v.id=o.id WHERE v.seat=n ORDER BY o.id FOR UPDATE OF o;
   SELECT sum(total),jsonb_agg(id) INTO amt,ids FROM public.app_room_open(bid,br) WHERE seat=n;
   IF (amt=(p->>'total')::numeric AND ids @> (p->'ids') AND ids <@ (p->'ids')) IS NOT TRUE THEN RETURN '{"error":"changed"}'; END IF;
   FOR item IN SELECT * FROM public.app_room_open(bid,br) WHERE seat=n ORDER BY id LOOP
     result:=public.app_order_payment_action(bid,sys,br,item.id,'order','collect',jsonb_build_object('method',p->>'method','confirmed',true,'total',item.total));
     IF result IS NULL OR result?'error' THEN RAISE EXCEPTION 'Payment rejected' USING ERRCODE='MSR01'; END IF;
   END LOOP;
   UPDATE public.app_room_bookings SET status='finished' WHERE business_id=bid AND branch_id=br AND table_no=n AND status='seated';
   RETURN '{"ok":true}';
 END IF;
 RETURN '{"error":"invalid"}';
EXCEPTION WHEN SQLSTATE 'MSR01' THEN RETURN '{"error":"payment"}';
END $$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_room_open(uuid,uuid),public.app_room_action(uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_room_open(uuid,uuid),public.app_room_action(uuid,uuid,text,jsonb) TO mattsystem_app;
REVOKE INSERT,UPDATE ON public.app_room_settings FROM mattsystem_app;
REVOKE UPDATE(status) ON public.app_room_bookings FROM mattsystem_app;
