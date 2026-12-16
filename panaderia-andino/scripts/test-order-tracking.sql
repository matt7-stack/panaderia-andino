BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.qa_tracking_context(bid uuid,uid uuid,pub uuid DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE sig text; msg text;
BEGIN
 PERFORM set_config('app.business_id',coalesce(bid::text,''),true);
 PERFORM set_config('app.user_id',coalesce(uid::text,''),true);
 PERFORM set_config('app.is_platform_admin','false',true);
 PERFORM set_config('app.login_email','',true);
 PERFORM set_config('app.ip_hash','',true);
 PERFORM set_config('app.bootstrap_mode','false',true);
 PERFORM set_config('app.public_catalog_business_id',coalesce(pub::text,''),true);
 msg:=coalesce(bid::text,'')||'|'||coalesce(uid::text,'')||'|false|||false|'||coalesce(pub::text,'');
 SELECT encode(public.hmac(convert_to(msg,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO sig FROM app_private.tenant_context_secret WHERE singleton;
 PERFORM set_config('app.context_signature',sig,true);
 IF public.app_context_is_valid() IS NOT TRUE THEN RAISE EXCEPTION 'QA context invalid'; END IF;
END $f$;
DO $qa$
DECLARE b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); br uuid; bid2 uuid;
 oid uuid:=gen_random_uuid(); lid uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); local_req uuid:=gen_random_uuid();
 r jsonb; expected_num text; st text;
BEGIN
 INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA tracking restaurant','qa-tracking-'||b),(c,'QA tracking commerce','qa-tracking-'||c);
 SELECT id INTO br FROM public.app_branches WHERE business_id=b AND is_main AND active;
 SELECT id INTO bid2 FROM public.app_branches WHERE business_id=c AND is_main AND active;
 PERFORM pg_temp.qa_tracking_context(NULL,NULL,b);
 INSERT INTO public.app_delivery_orders(id,business_id,branch_id,order_number,recipient_name,phone,address,status,idempotency_key,subtotal,total,delivery_fee,discount)
 VALUES(oid,b,br,'WEB-QA-'||oid,'QA private name','0981234567','QA private address','pending','catalog:'||req,10000,10000,0,0),
 (lid,b,br,'LOCAL-QA-'||lid,'QA local private','0981234567','QA private address','pending','catalog:'||local_req,10000,10000,0,0);
 INSERT INTO public.app_delivery_events(business_id,order_id,event_type,details) VALUES(b,oid,'catalog_created','{}');
 SELECT daily_order_number INTO expected_num FROM public.app_delivery_orders WHERE id=oid;
 IF expected_num IS NULL THEN RAISE EXCEPTION 'Missing daily number'; END IF;
 FOREACH st IN ARRAY ARRAY['pending','confirmed','preparing','ready','out_for_delivery','delivered','cancelled'] LOOP
  UPDATE public.app_delivery_orders SET status=st WHERE id=oid;
  r:=public.app_catalog_order_status(b,req);
  IF r->>'status' IS DISTINCT FROM st OR r->>'displayOrderNumber' IS DISTINCT FROM expected_num
    OR r->>'orderDate' IS DISTINCT FROM (now() AT TIME ZONE 'America/Asuncion')::date::text THEN RAISE EXCEPTION 'Wrong status or display receipt'; END IF;
  IF (SELECT array_agg(k ORDER BY k) FROM jsonb_object_keys(r) k) IS DISTINCT FROM ARRAY['displayOrderNumber','orderDate','orderNumber','status','subtotal'] THEN RAISE EXCEPTION 'Unexpected private information'; END IF;
 END LOOP;
 IF public.app_catalog_order_status(b,gen_random_uuid())->>'error' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'Random token exposed a receipt'; END IF;
 IF public.app_catalog_order_status(b,local_req)->>'error' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'Non-web order exposed'; END IF;
 IF public.app_catalog_order_status(c,req)->>'error' IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Cross context leak'; END IF;
 PERFORM pg_temp.qa_tracking_context(NULL,NULL,c);
 IF public.app_catalog_order_status(c,req)->>'error' IS DISTINCT FROM 'not_found' THEN RAISE EXCEPTION 'Cross business leak'; END IF;
 PERFORM pg_temp.qa_tracking_context(b,gen_random_uuid(),b);
 IF public.app_catalog_order_status(b,req)->>'error' IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Authenticated context bypass'; END IF;
 IF NOT has_function_privilege('mattsystem_app','public.app_catalog_order_status(uuid,uuid)','EXECUTE') THEN RAISE EXCEPTION 'Missing runtime privilege'; END IF;
 RAISE NOTICE 'PASS private tracking: seven statuses, daily display, no PII, wrong token, local order and cross-business/context denial';
END
$qa$;
ROLLBACK;
