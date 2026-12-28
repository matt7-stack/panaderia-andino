-- Named restaurant accounts: optional numbered tables and atomic full reversal.
-- Keep the previous migration immutable; all evidence remains in the existing
-- operational tables so backup/restore retains accounts and reversal history.
CREATE UNIQUE INDEX IF NOT EXISTS app_gastro_account_reversal_once ON public.app_delivery_events(business_id,order_id) WHERE event_type='gastro_account_reversed';
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_event_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public AS $f$
BEGIN
 -- App-role sessions must use the scoped routines below. Restore/DB-owner
 -- procedures retain their existing ability to restore historical event rows.
 IF current_user='mattsystem_app' THEN
   IF TG_OP IN ('UPDATE','DELETE') THEN
    IF OLD.event_type IN ('gastro_account_round','gastro_account_closed','gastro_account_reversed') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account events are managed by scoped procedures';
    END IF;
   END IF;
   IF TG_OP IN ('INSERT','UPDATE') THEN
    IF NEW.event_type IN ('gastro_account_round','gastro_account_closed','gastro_account_reversed') THEN
     RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account events are managed by scoped procedures';
    END IF;
   END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $f$;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_table_available(bid uuid,br uuid,n int,aid uuid,oid uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT NOT EXISTS (
   SELECT 1 FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id
   WHERE o.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=o.id::text AND e.details->>'round'='1'
     AND e.details->>'table'=n::text AND (aid IS NULL OR o.id<>aid)
     AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events c WHERE c.business_id=bid AND c.order_id=o.id AND c.event_type='gastro_account_closed')
 ) AND (aid IS NULL OR NOT EXISTS(
   SELECT 1 FROM public.app_room_open(bid,br) t WHERE t.seat=n AND (oid IS NULL OR t.id<>oid)
     AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=t.id AND e.event_type='gastro_account_round')
 ));
$f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_table_available(uuid,uuid,int,uuid,uuid) FROM PUBLIC,mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_can_reverse(bid uuid,br uuid,sys text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT public.app_gastro_account_allowed(bid,br,sys,true,false) AND EXISTS(
 SELECT 1 FROM public.app_users u WHERE u.business_id=bid AND u.id=public.app_context_user_id() AND u.active AND NOT u.is_platform_admin
 AND (u.role='admin' OR u.permissions @> '{"delivery.manage":true,"sales.cancel":true}'::jsonb));
$f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_can_reverse(uuid,uuid,text) FROM PUBLIC,mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_link(bid uuid,br uuid,sys text,oid uuid,aid uuid,guest text,fingerprint text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE o public.app_delivery_orders%ROWTYPE; root public.app_delivery_orders%ROWTYPE; first_event jsonb; round_no int; account_table int; root_table int; cfg public.app_room_settings%ROWTYPE;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,true,false) THEN RAISE EXCEPTION USING ERRCODE='42501',MESSAGE='Named account access denied'; END IF;
 IF length(btrim(coalesce(guest,''))) NOT BETWEEN 2 AND 90 OR guest ~ '[[:cntrl:]]' OR fingerprint IS NULL OR fingerprint !~ '^[0-9a-f]{64}$' THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Invalid named account';
 END IF;
 -- Table configuration is the serialization root for all numbered-table
 -- operations, including legacy room checks. Lock it before any order.
 SELECT (e.details->>'roomTable')::int INTO account_table FROM public.app_delivery_events e
 WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='created';
 IF account_table IS NOT NULL THEN
   SELECT * INTO cfg FROM public.app_room_settings WHERE business_id=bid AND branch_id=br FOR UPDATE;
   IF NOT FOUND OR account_table NOT BETWEEN 1 AND cfg.tables_count OR NOT public.app_gastro_table_available(bid,br,account_table,aid,oid)
     OR EXISTS(SELECT 1 FROM public.app_room_bookings b WHERE b.business_id=bid AND b.branch_id=br AND b.table_no=account_table AND b.status='confirmed' AND b.starts_at<=now() AND b.ends_at>now())
   THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Table unavailable'; END IF;
 END IF;
 SELECT * INTO root FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=aid FOR UPDATE;
 IF root.id IS NULL OR root.address IS DISTINCT FROM 'Consumo en el local' THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account not found'; END IF;
 SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=oid FOR UPDATE;
 IF o.id IS NULL OR o.created_at IS DISTINCT FROM transaction_timestamp() OR o.created_by IS DISTINCT FROM public.app_context_user_id() OR o.address IS DISTINCT FROM 'Consumo en el local'
 OR o.recipient_name IS DISTINCT FROM btrim(guest) OR o.status<>'confirmed' OR o.cashier_collectable IS NOT TRUE OR o.customer_id IS NOT NULL
 OR o.payment_method IS NOT NULL OR o.scheduled_for IS NOT NULL OR o.delivery_fee<>0 OR o.total<=0
 OR NOT EXISTS(SELECT 1 FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=oid)
 OR EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND
       e.event_type IN ('catalog_created','catalog_sale_created','gastro_account_round')) THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Only a new unpaid local order may join a named account';
 END IF;
 IF EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_closed') THEN
   RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account is closed';
 END IF;
 IF oid<>aid THEN
   SELECT e.details INTO first_event FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text AND e.details->>'round'='1';
   root_table:=(first_event->>'table')::int;
   IF first_event IS NULL OR first_event->>'name' IS DISTINCT FROM btrim(guest) OR root_table IS DISTINCT FROM account_table THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account changed'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM public.app_delivery_events WHERE business_id=bid AND order_id=aid AND event_type='gastro_account_round') THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account already exists'; END IF;
 END IF;
 SELECT count(*)+1 INTO round_no FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 IF round_no>100 THEN RAISE EXCEPTION USING ERRCODE='MSGA1',MESSAGE='Named account round limit reached'; END IF;
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
 VALUES(bid,oid,public.app_context_user_id(),'gastro_account_round',jsonb_build_object('accountId',aid,'round',round_no,'name',btrim(guest),'fingerprint',fingerprint,'table',account_table));
 RETURN jsonb_build_object('accountId',aid,'round',round_no);
END $f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_account_link(uuid,uuid,text,uuid,uuid,text,text) FROM PUBLIC;
-- SPLIT
GRANT EXECUTE ON FUNCTION public.app_gastro_account_link(uuid,uuid,text,uuid,uuid,text,text) TO mattsystem_app;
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
     IF EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat>n) OR EXISTS(SELECT 1 FROM generate_series(n+1,cfg.tables_count) s WHERE NOT public.app_gastro_table_available(bid,br,s,NULL,NULL)) OR EXISTS(SELECT 1 FROM public.app_room_bookings WHERE business_id=bid AND branch_id=br AND status IN ('confirmed','seated') AND ends_at>now() AND (table_no>n OR party>(p->>'seats')::int)) THEN RETURN '{"error":"occupied"}'; END IF;
     UPDATE public.app_room_settings SET tables_count=n,seats=(p->>'seats')::int,duration=(p->>'duration')::int,online=primary_store AND n>0 AND p->'online'='true'::jsonb WHERE business_id=bid AND branch_id=br;
   ELSE RETURN '{"error":"invalid"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF industry='panaderias' THEN RETURN '{"error":"invalid"}'; END IF;
 n:=(p->>'seat')::int;
 IF p->>'action'='room_check' AND n BETWEEN 1 AND cfg.tables_count AND (actor.role='admin' OR actor.permissions @> '{"delivery.manage":true}' OR actor.permissions @> '{"delivery.waiter":true}') THEN
   IF EXISTS(SELECT 1 FROM public.app_room_bookings WHERE business_id=bid AND branch_id=br AND table_no=n AND status='confirmed' AND starts_at<=now() AND ends_at>now()) THEN RETURN '{"error":"reserved"}'; END IF;
   IF p->>'accountId' IS NOT NULL AND coalesce(p->>'accountId','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN RETURN '{"error":"invalid"}'; END IF;
   IF NOT public.app_gastro_table_available(bid,br,n,(p->>'accountId')::uuid,NULL) THEN RETURN '{"error":"occupied"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF (actor.role='admin' OR actor.permissions @> '{"delivery.manage":true}') IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 IF p->>'action'='room_booking' THEN
   UPDATE public.app_room_bookings SET status=p->>'status' WHERE business_id=bid AND branch_id=br AND id=(p->>'id')::uuid AND
   ((status='confirmed' AND (p->>'status'='cancelled' OR (p->>'status'='seated' AND starts_at<=now() AND ends_at>now() AND (NOT EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat=table_no) AND public.app_gastro_table_available(bid,br,table_no,NULL,NULL))))) OR (status='seated' AND p->>'status'='finished' AND (NOT EXISTS(SELECT 1 FROM public.app_room_open(bid,br) WHERE seat=table_no) AND public.app_gastro_table_available(bid,br,table_no,NULL,NULL))));
   IF NOT FOUND THEN RETURN '{"error":"occupied"}'; END IF;
   RETURN '{"ok":true}';
 END IF;
 IF p->>'action'='room_collect' AND n BETWEEN 1 AND cfg.tables_count THEN
   IF NOT public.app_gastro_table_available(bid,br,n,NULL,NULL) THEN RETURN '{"error":"changed"}'; END IF;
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
 AND (start_time>=now()+make_interval(mins=>room.duration) OR (public.app_gastro_table_available(bid,room.branch_id,n,NULL,NULL) AND NOT EXISTS(
 SELECT 1 FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created'
 WHERE o.business_id=bid AND o.branch_id=room.branch_id AND e.details->>'roomTable'=n::text AND o.status<>'cancelled' AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events x WHERE x.business_id=bid AND x.order_id=o.id AND x.event_type='catalog_sale_created'))))
 ORDER BY n LIMIT 1;
 IF chosen IS NULL THEN RETURN '{"error":"no_table"}'; END IF;
 INSERT INTO public.app_room_bookings(business_id,branch_id,request_id,table_no,starts_at,ends_at,guest,phone,party) VALUES(bid,room.branch_id,rid,chosen,start_time,end_time,trim(p->>'guest'),p->>'phone',people);
 RETURN jsonb_build_object('table',chosen);
END $fn$;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_read(bid uuid,br uuid,sys text,aid uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE result jsonb; account jsonb; rounds jsonb; cashier boolean; reverser boolean;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,false,false) THEN RETURN '{"error":"forbidden"}'; END IF;
 cashier:=public.app_gastro_account_allowed(bid,br,sys,false,true);
 reverser:=public.app_gastro_can_reverse(bid,br,sys);
 WITH roots AS (
  SELECT o.id,o.created_at,e.details->>'name' AS name,(e.details->>'table')::int AS table_no,c.details AS closure,c.created_at AS closed_at,rev.details AS reversal
  FROM public.app_delivery_orders o JOIN public.app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='gastro_account_round' AND e.details->>'accountId'=o.id::text AND e.details->>'round'='1'
  LEFT JOIN public.app_delivery_events c ON c.business_id=o.business_id AND c.order_id=o.id AND c.event_type='gastro_account_closed'
  LEFT JOIN public.app_delivery_events rev ON rev.business_id=o.business_id AND rev.order_id=o.id AND rev.event_type='gastro_account_reversed'
  WHERE o.business_id=bid AND o.branch_id=br AND (aid IS NULL OR o.id=aid)
    AND (c.id IS NULL OR cashier OR reverser)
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
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name,'createdAt',created_at,'closedAt',closed_at,'status',CASE WHEN reversal IS NOT NULL THEN 'reversed' ELSE coalesce(closure->>'status','open') END,'table',table_no,'reversal',reversal,
  'total',coalesce((closure->>'total')::numeric,total),'roundCount',round_count,'ids',coalesce(closure->'ids',ids),'method',closure->>'method') ORDER BY (closed_at IS NOT NULL),coalesce(closed_at,created_at) DESC),'[]'::jsonb)
 INTO result FROM summaries;
 IF aid IS NULL THEN RETURN jsonb_build_object('accounts',result,'canCollect',cashier,'canReverse',reverser); END IF;
 account:=result->0;
 IF account IS NULL THEN RETURN '{"error":"not_found"}'; END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'number',coalesce(o.daily_order_number,o.order_number),'round',(e.details->>'round')::int,
  'status',o.status,'total',o.total,'notes',o.notes,'createdAt',o.created_at,'items',coalesce((SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total,'preparation_area',i.preparation_area) ORDER BY i.created_at,i.id) FROM public.app_delivery_order_items i WHERE i.business_id=bid AND i.order_id=o.id),'[]'::jsonb)) ORDER BY (e.details->>'round')::int),'[]'::jsonb)
 INTO rounds FROM public.app_delivery_events e JOIN public.app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
 WHERE e.business_id=bid AND o.branch_id=br AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 RETURN jsonb_build_object('account',account,'rounds',rounds,'canCollect',cashier,'canReverse',reverser);
END $f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_account_read(uuid,uuid,text,uuid) FROM PUBLIC;
-- SPLIT
GRANT EXECUTE ON FUNCTION public.app_gastro_account_read(uuid,uuid,text,uuid) TO mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_collect(bid uuid,br uuid,sys text,aid uuid,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE root public.app_delivery_orders%ROWTYPE; closed jsonb; amt numeric; ids jsonb; item record; receipt jsonb; method text:=p->>'method'; disposition text:=p->>'action'; receipts jsonb:='[]'::jsonb; account_table int;
BEGIN
 IF NOT public.app_gastro_account_allowed(bid,br,sys,true,true) THEN RETURN '{"error":"forbidden"}'; END IF;
 IF disposition NOT IN ('collect','cancel') OR p->'confirmed' IS DISTINCT FROM 'true'::jsonb
 OR jsonb_typeof(p->'total') IS DISTINCT FROM 'number' OR jsonb_typeof(p->'ids') IS DISTINCT FROM 'array'
 OR (disposition='collect' AND (method IS NULL OR method NOT IN ('Efectivo','Transferencia'))) THEN RETURN '{"error":"invalid"}'; END IF;
 SELECT (e.details->>'table')::int INTO account_table FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text;
 IF account_table IS NOT NULL THEN
   PERFORM 1 FROM public.app_room_settings WHERE business_id=bid AND branch_id=br FOR UPDATE;
 END IF;
 SELECT * INTO root FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=aid FOR UPDATE;
 IF root.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text AND e.details->>'round'='1') THEN RETURN '{"error":"not_found"}'; END IF;
 SELECT e.details INTO closed FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_closed';
 IF closed IS NOT NULL THEN
  IF EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_reversed') THEN RETURN '{"error":"changed"}'; END IF;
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
 IF account_table IS NOT NULL THEN UPDATE public.app_room_bookings SET status='finished' WHERE business_id=bid AND branch_id=br AND table_no=account_table AND status='seated'; END IF;
 RETURN closed||jsonb_build_object('ok',true,'duplicate',false);
EXCEPTION WHEN SQLSTATE 'MSGA2' THEN
 RETURN jsonb_build_object('error',CASE WHEN SQLERRM IN ('stock','cash_closed','cash_previous_day','changed','conflict','unavailable') THEN SQLERRM ELSE 'payment' END);
END $f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_account_collect(uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
-- SPLIT
GRANT EXECUTE ON FUNCTION public.app_gastro_account_collect(uuid,uuid,text,uuid,jsonb) TO mattsystem_app;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_gastro_account_reverse(bid uuid,br uuid,sys text,aid uuid,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE
  root public.app_delivery_orders%ROWTYPE; o public.app_delivery_orders%ROWTYPE; s public.app_sales%ROWTYPE;
  closed jsonb; reversed jsonb; rec jsonb; original jsonb; reason text:=btrim(coalesce(p->>'reason',''));
  method text:=p->>'method'; restock boolean; ids jsonb; uid uuid:=public.app_context_user_id();
  cash_id uuid; cash_count int; count_links int; income_count int; refund_count int; cash_amount numeric;
  ledger jsonb; previous_status text; n integer; amt numeric;
BEGIN
 IF NOT public.app_gastro_can_reverse(bid,br,sys) THEN RETURN '{"error":"forbidden"}'; END IF;
 IF p->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(p->'total') IS DISTINCT FROM 'number'
 OR jsonb_typeof(p->'ids') IS DISTINCT FROM 'array' OR jsonb_typeof(p->'restock') IS DISTINCT FROM 'boolean'
 OR jsonb_typeof(p->'reason') IS DISTINCT FROM 'string' OR length(reason) NOT BETWEEN 3 AND 300
 OR method IS NULL OR method NOT IN ('Efectivo','Transferencia') THEN RETURN '{"error":"invalid"}'; END IF;
 IF jsonb_array_length(p->'ids') NOT BETWEEN 1 AND 100 THEN RETURN '{"error":"invalid"}'; END IF;
 restock:=(p->>'restock')::boolean;
 SELECT * INTO root FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=aid FOR UPDATE;
 IF root.id IS NULL OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text AND e.details->>'round'='1')
 THEN RETURN '{"error":"not_found"}'; END IF;
 SELECT e.details INTO closed FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_closed';
 IF closed IS NULL OR closed->>'status' IS DISTINCT FROM 'paid' THEN RETURN '{"error":"conflict"}'; END IF;
 ids:=closed->'ids'; amt:=(closed->>'total')::numeric;
 IF amt<=0 OR amt IS DISTINCT FROM (p->>'total')::numeric OR method IS DISTINCT FROM closed->>'method'
 OR NOT (ids @> (p->'ids') AND ids <@ (p->'ids') AND jsonb_array_length(ids)=jsonb_array_length(p->'ids'))
 THEN RETURN '{"error":"changed"}'; END IF;
 SELECT e.details INTO reversed FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=aid AND e.event_type='gastro_account_reversed';
 IF reversed IS NOT NULL THEN
   IF reversed->>'reason'=reason AND reversed->'restock'=p->'restock' THEN RETURN reversed||jsonb_build_object('ok',true,'duplicate',true); END IF;
   RETURN '{"error":"changed"}';
 END IF;
 IF jsonb_typeof(closed->'receipts') IS DISTINCT FROM 'array' OR jsonb_array_length(closed->'receipts') IS DISTINCT FROM jsonb_array_length(ids)
 OR (SELECT count(DISTINCT x->>'saleId') FROM jsonb_array_elements(closed->'receipts') x)<>jsonb_array_length(ids)
 OR (SELECT count(DISTINCT x->>'orderId') FROM jsonb_array_elements(closed->'receipts') x)<>jsonb_array_length(ids)
 OR NOT (closed->'ids' @> (SELECT jsonb_agg(x->'orderId') FROM jsonb_array_elements(closed->'receipts') x))
 THEN RETURN '{"error":"link"}'; END IF;
 -- All named-account operations lock the immutable root first. Follow the
 -- collection lock order: orders -> products -> inventory -> sales -> cash.
 PERFORM d.id FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=br AND d.id IN (SELECT value::uuid FROM jsonb_array_elements_text(ids)) ORDER BY d.id FOR UPDATE;
 PERFORM pr.id FROM public.app_products pr WHERE pr.business_id=bid AND pr.id IN (
   SELECT i.product_id FROM public.app_sale_items i WHERE i.business_id=bid AND i.sale_id IN (SELECT (x->>'saleId')::uuid FROM jsonb_array_elements(closed->'receipts') x)
 ) ORDER BY pr.id FOR SHARE;
 PERFORM bi.product_id FROM public.app_branch_inventory bi WHERE bi.business_id=bid AND bi.branch_id=br AND bi.product_id IN (
   SELECT i.product_id FROM public.app_sale_items i WHERE i.business_id=bid AND i.inventory_tracked AND i.sale_id IN (SELECT (x->>'saleId')::uuid FROM jsonb_array_elements(closed->'receipts') x)
 ) ORDER BY bi.product_id FOR UPDATE;
 PERFORM v.id FROM public.app_sales v WHERE v.business_id=bid AND v.branch_id=br AND v.id IN (SELECT (x->>'saleId')::uuid FROM jsonb_array_elements(closed->'receipts') x) ORDER BY v.id FOR UPDATE;
 -- Validate every original payment and inventory movement before any mutation.
 FOR rec IN SELECT x FROM jsonb_array_elements(closed->'receipts') x ORDER BY x->>'orderId' LOOP
   SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=(rec->>'orderId')::uuid;
   SELECT * INTO s FROM public.app_sales WHERE business_id=bid AND branch_id=br AND id=(rec->>'saleId')::uuid;
   IF o.id IS NULL OR s.id IS NULL OR s.sale_number IS DISTINCT FROM 'PEDVTA-'||upper(replace(o.id::text,'-',''))
     OR s.sale_number IS DISTINCT FROM rec->>'saleNumber' OR s.total IS DISTINCT FROM (rec->>'total')::numeric
     OR o.total IS DISTINCT FROM s.total OR s.payment_method IS DISTINCT FROM method OR o.payment_method IS DISTINCT FROM method
     OR s.status IS DISTINCT FROM 'completed' OR s.order_income_managed IS NOT TRUE OR o.status NOT IN ('confirmed','preparing','ready','out_for_delivery','delivered')
     OR NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='gastro_account_round' AND e.details->>'accountId'=aid::text)
   THEN RETURN '{"error":"link"}'; END IF;
   SELECT count(*), (jsonb_agg(e.details)->0) INTO count_links,original FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='catalog_sale_created';
   IF count_links<>1 OR original->>'saleId' IS DISTINCT FROM s.id::text OR original->>'saleNumber' IS DISTINCT FROM s.sale_number OR original->'total' IS DISTINCT FROM to_jsonb(s.total) OR original->>'paymentMethod' IS DISTINCT FROM method
    OR EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='catalog_sale_reversed')
   THEN RETURN '{"error":"link"}'; END IF;
   SELECT count(*) FILTER(WHERE movement_type='income'),coalesce(sum(amount) FILTER(WHERE movement_type='income' AND category='Ventas' AND lower(btrim(coalesce(payment_method,''))) IN ('efectivo','cash')),0),count(*) FILTER(WHERE movement_type='expense')
   INTO income_count,cash_amount,refund_count FROM public.app_cash_movements WHERE business_id=bid AND branch_id=br AND reference=s.sale_number;
   IF refund_count>0 OR (method='Efectivo' AND (income_count<>1 OR cash_amount<>s.total)) OR (method='Transferencia' AND income_count<>0) THEN RETURN '{"error":"receipt"}'; END IF;
   IF EXISTS(
     WITH tracked AS (SELECT i.product_id,sum(i.quantity) qty,sum(i.quantity*i.unit_cost) cost FROM public.app_sale_items i WHERE i.business_id=bid AND i.sale_id=s.id AND i.inventory_tracked AND i.product_id IS NOT NULL GROUP BY i.product_id),
     exits AS (SELECT m.product_id,sum(m.quantity) qty,sum(m.quantity*m.unit_cost) cost FROM public.app_inventory_movements m WHERE m.business_id=bid AND m.branch_id=br AND m.reference=s.sale_number AND m.movement_type='exit' GROUP BY m.product_id)
     SELECT 1 FROM tracked t FULL JOIN exits x USING(product_id) WHERE t.qty IS DISTINCT FROM x.qty OR t.cost IS DISTINCT FROM x.cost)
     OR EXISTS(SELECT 1 FROM public.app_inventory_movements m WHERE m.business_id=bid AND m.branch_id=br AND m.reference IN ('Reversión de pedido '||s.id,'Anulación de venta '||s.id))
     OR (restock AND EXISTS(SELECT 1 FROM public.app_sale_items i LEFT JOIN public.app_branch_inventory bi ON bi.business_id=bid AND bi.branch_id=br AND bi.product_id=i.product_id WHERE i.business_id=bid AND i.sale_id=s.id AND i.inventory_tracked AND i.product_id IS NOT NULL AND bi.product_id IS NULL))
   THEN RETURN '{"error":"stock"}'; END IF;
 END LOOP;
 IF (SELECT sum((x->>'total')::numeric) FROM jsonb_array_elements(closed->'receipts') x) IS DISTINCT FROM amt THEN RETURN '{"error":"link"}'; END IF;
 IF method='Efectivo' THEN
   SELECT cs.id INTO cash_id FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=br AND cs.status='open'
   AND (cs.opened_at AT TIME ZONE 'America/Asuncion')::date=(now() AT TIME ZONE 'America/Asuncion')::date
   AND NOT EXISTS(SELECT 1 FROM public.app_cash_timers t WHERE t.session_id=cs.id AND t.mode='auto' AND t.due_at<=clock_timestamp())
   FOR UPDATE OF cs;
   IF cash_id IS NULL THEN RETURN '{"error":"cash_closed"}'; END IF;
   SELECT count(*) INTO cash_count FROM public.app_cash_sessions cs WHERE cs.business_id=bid AND cs.branch_id=br AND cs.status='open';
   IF cash_count<>1 THEN RETURN '{"error":"cash_closed"}'; END IF;
 END IF;
 FOR rec IN SELECT x FROM jsonb_array_elements(closed->'receipts') x ORDER BY x->>'orderId' LOOP
   SELECT * INTO o FROM public.app_delivery_orders WHERE business_id=bid AND branch_id=br AND id=(rec->>'orderId')::uuid;
   SELECT * INTO s FROM public.app_sales WHERE business_id=bid AND branch_id=br AND id=(rec->>'saleId')::uuid;
   previous_status:=o.status;
   UPDATE public.app_delivery_orders SET status='cancelled',updated_at=now() WHERE business_id=bid AND branch_id=br AND id=o.id AND status=previous_status;
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='MSGA3',MESSAGE='state'; END IF;
   UPDATE public.app_sales SET status='cancelled' WHERE business_id=bid AND branch_id=br AND id=s.id AND status='completed';
   IF NOT FOUND THEN RAISE EXCEPTION USING ERRCODE='MSGA3',MESSAGE='state'; END IF;
   IF restock THEN
     WITH tracked AS (SELECT i.product_id,sum(i.quantity) qty,sum(i.quantity*i.unit_cost) cost FROM public.app_sale_items i WHERE i.business_id=bid AND i.sale_id=s.id AND i.inventory_tracked AND i.product_id IS NOT NULL GROUP BY i.product_id),
     returned AS (UPDATE public.app_branch_inventory bi SET stock=bi.stock+t.qty,average_cost=(bi.stock*bi.average_cost+t.cost)/(bi.stock+t.qty),updated_at=now() FROM tracked t WHERE bi.business_id=bid AND bi.branch_id=br AND bi.product_id=t.product_id RETURNING bi.product_id),
     logged AS (INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
     SELECT bid,br,t.product_id,'entry',t.qty,t.cost/t.qty,'Reversión de pedido '||s.id,uid FROM tracked t JOIN returned r USING(product_id) RETURNING id)
     SELECT (SELECT count(*) FROM tracked)-(SELECT count(*) FROM logged) INTO n;
     IF n<>0 THEN RAISE EXCEPTION USING ERRCODE='MSGA3',MESSAGE='stock'; END IF;
   END IF;
   IF method='Efectivo' THEN
     INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
     VALUES(bid,br,cash_id,'expense','Anulación de venta','Devolución de pedido '||s.sale_number,s.total,'Efectivo',s.sale_number,uid);
   END IF;
   ledger:=jsonb_build_object('saleId',s.id,'saleNumber',s.sale_number,'total',s.total,'paymentMethod',method,'reason',reason,'restock',restock,'previousStatus',previous_status,'cashRefund',CASE WHEN method='Efectivo' THEN s.total ELSE 0 END,'accountId',aid);
   INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,o.id,uid,'catalog_sale_reversed',ledger);
   INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,uid,'order.sale_reversed','sale',s.id::text,ledger||jsonb_build_object('branchId',br,'orderId',o.id));
 END LOOP;
 reversed:=jsonb_build_object('accountId',aid,'status','reversed','method',method,'total',amt,'ids',ids,'reason',reason,'restock',restock,'cashRefund',CASE WHEN method='Efectivo' THEN amt ELSE 0 END,'reversedAt',now());
 INSERT INTO public.app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(bid,aid,uid,'gastro_account_reversed',reversed);
 RETURN reversed||jsonb_build_object('ok',true,'duplicate',false);
EXCEPTION WHEN SQLSTATE 'MSGA3' THEN RETURN jsonb_build_object('error',SQLERRM);
END $f$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_gastro_account_reverse(uuid,uuid,text,uuid,jsonb) FROM PUBLIC;
-- SPLIT
GRANT EXECUTE ON FUNCTION public.app_gastro_account_reverse(uuid,uuid,text,uuid,jsonb) TO mattsystem_app;
-- SPLIT
INSERT INTO public.schema_migrations(version) VALUES('20261228_gastro_account_tables_reversal') ON CONFLICT DO NOTHING;
