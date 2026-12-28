-- Isolated Neon QA only. All fixtures roll back, including successful orders.
DO $qa$
DECLARE
 b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid(); bakery uuid:=gen_random_uuid();
 p uuid:=gen_random_uuid(); cp uuid:=gen_random_uuid(); bp uuid:=gen_random_uuid();
 mods jsonb:='["products","delivery","sales","inventory","cash"]';
 ip text:=repeat('a',64); sig text; req jsonb; first_req jsonb; r jsonb;
 checks integer:=0; i integer; first_number text; date_future date:=(now() AT TIME ZONE 'America/Asuncion')::date+1;
BEGIN
 BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES(b,'QA shared network','qa-net-'||b),(c,'QA network other','qa-net-'||c),(bakery,'QA bakery','qa-net-'||bakery);
  INSERT INTO public.app_licenses(business_id,license_code,plan,status,expires_at,user_limit,modules,is_trial)
    SELECT x,'qa-net-'||x,'enterprise','active',current_date+15,100,mods,false FROM unnest(ARRAY[b,c,bakery]) x;
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status)
    SELECT x,'delivery',true,true,'active' FROM unnest(ARRAY[b,c,bakery]) x
    ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active';
  INSERT INTO public.app_products(id,business_id,name,sale_price,stock_mode)
    VALUES(p,b,'QA dish',10000,'unlimited'),(cp,c,'QA product',10000,'unlimited'),(bp,bakery,'QA bread',10000,'unlimited');
  INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_slug,catalog_product_ids,catalog_profile,catalog_daily_limit,catalog_pickup)
    VALUES(b,'restaurantes',mods,true,'qa-net-'||b,jsonb_build_array(p),'{"salesMode":"orders"}',100,true),
          (c,'comercios_generales',mods,true,'qa-net-'||c,jsonb_build_array(cp),'{"salesMode":"orders"}',100,true),
          (bakery,'panaderias',mods,true,'qa-net-'||bakery,jsonb_build_array(bp),'{"salesMode":"orders"}',100,true)
    ON CONFLICT(business_id) DO UPDATE SET industry_key=excluded.industry_key,modules=excluded.modules,catalog_orders_enabled=true,catalog_slug=excluded.catalog_slug,catalog_product_ids=excluded.catalog_product_ids,catalog_profile=excluded.catalog_profile,catalog_daily_limit=100,catalog_pickup=true;
  PERFORM set_config('app.business_id','',true);PERFORM set_config('app.user_id','',true);
  PERFORM set_config('app.is_platform_admin','false',true);PERFORM set_config('app.login_email','',true);
  PERFORM set_config('app.ip_hash',ip,true);PERFORM set_config('app.bootstrap_mode','false',true);
  PERFORM set_config('app.public_catalog_business_id',b::text,true);
  SELECT encode(public.hmac(convert_to('||false||'||ip||'|false|'||b::text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.context_signature',sig,true);
  req:=jsonb_build_object('businessId',b,'requestId',gen_random_uuid(),'method','pickup','recipient','QA virtual','phone','0000000001','address','','notes','QA only','date','','paymentPreference','cash','expectedDeliveryFee',0,'items',jsonb_build_array(jsonb_build_object('productId',p,'quantity',1,'expectedPrice',10000)));
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_context_is_valid() IS NOT TRUE THEN RAISE EXCEPTION 'Signed QA context invalid'; END IF;
  -- Ten submissions with the same declared contact (format variants included).
  FOR i IN 1..10 LOOP
   req:=req||jsonb_build_object('requestId',gen_random_uuid(),'phone',CASE WHEN i%2=0 THEN '(000) 000-0001' ELSE '0000000001' END);
   r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req,NULL);
   IF r?'error' OR r->>'duplicate' IS DISTINCT FROM 'false' OR (r->>'total')::numeric<>10000 THEN RAISE EXCEPTION 'Valid phone order % failed: %',i,r;END IF;
   IF i=1 THEN first_req:=req;first_number:=r->>'orderNumber';END IF;
   checks:=checks+1;
  END LOOP;
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','000 000 0001'),NULL);
  IF r->>'error' IS DISTINCT FROM 'rate' THEN RAISE EXCEPTION 'Phone ceiling missing: %',r;END IF; checks:=checks+1;
  -- Fifty distinct fictitious contacts sharing exactly the same signed network.
  FOR i IN 2..51 LOOP
   r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone',lpad(i::text,10,'0')),NULL);
   IF r?'error' OR r->>'duplicate' IS DISTINCT FROM 'false' THEN RAISE EXCEPTION 'Shared network order % failed: %',i,r;END IF;
   checks:=checks+1;
  END LOOP;
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','0000000052'),NULL);
  IF r->>'error' IS DISTINCT FROM 'rate' THEN RAISE EXCEPTION 'Network ceiling missing: %',r;END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',first_req,NULL);
  IF r->>'duplicate' IS DISTINCT FROM 'true' OR r->>'orderNumber' IS DISTINCT FROM first_number THEN RAISE EXCEPTION 'At-limit retry changed: %',r;END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',first_req||'{"notes":"different"}',NULL);
  IF r->>'error' IS DISTINCT FROM 'conflict' THEN RAISE EXCEPTION 'Different payload retry accepted';END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(c,'Mattsystem',req||jsonb_build_object('businessId',c),NULL);
  IF r->>'error' IS DISTINCT FROM 'forbidden' THEN RAISE EXCEPTION 'Foreign scope accepted';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF (SELECT count(*) FROM public.app_delivery_orders WHERE business_id=b)<>60 OR
     (SELECT count(*) FROM public.app_delivery_events WHERE business_id=b AND event_type='catalog_created')<>60 OR
     EXISTS(SELECT 1 FROM public.app_sales WHERE business_id=b) OR EXISTS(SELECT 1 FROM public.app_cash_movements WHERE business_id=b) THEN RAISE EXCEPTION 'Rate or financial integrity mismatch';END IF;checks:=checks+1;
  -- New signed context for fixture-only other network; phone cap is per business.
  ip:=repeat('b',64);
  PERFORM set_config('app.ip_hash',ip,true);
  SELECT encode(public.hmac(convert_to('||false||'||ip||'|false|'||b::text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.context_signature',sig,true);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','0000000001'),NULL);
  IF r->>'error' IS DISTINCT FROM 'rate' THEN RAISE EXCEPTION 'Same phone across networks not capped';END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(b,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','0000000052','items',jsonb_build_array(jsonb_build_object('productId',p,'quantity',1,'expectedPrice',1))),NULL);
  IF r->>'error' IS DISTINCT FROM 'changed' THEN RAISE EXCEPTION 'Client price trusted';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  -- Missing edge IP: bounded fallback, not unlimited anonymous orders.
  PERFORM set_config('app.ip_hash','',true);PERFORM set_config('app.public_catalog_business_id',c::text,true);
  SELECT encode(public.hmac(convert_to('||false|||false|'||c::text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.context_signature',sig,true);
  req:=req||jsonb_build_object('businessId',c,'items',jsonb_build_array(jsonb_build_object('productId',cp,'quantity',1,'expectedPrice',10000)));
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  FOR i IN 1..15 LOOP
   r:=public.app_catalog_submit_validated_order(c,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone',lpad(i::text,10,'0')),NULL);
   IF r?'error' THEN RAISE EXCEPTION 'Other tenant or fallback denied early: %',r;END IF;checks:=checks+1;
  END LOOP;
  r:=public.app_catalog_submit_validated_order(c,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','0000000016'),NULL);
  IF r->>'error' IS DISTINCT FROM 'rate' THEN RAISE EXCEPTION 'Fallback missing';END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  UPDATE public.app_business_config SET catalog_daily_limit=15 WHERE business_id=c;
  PERFORM set_config('app.ip_hash',ip,true);
  SELECT encode(public.hmac(convert_to('||false||'||ip||'|false|'||c::text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.context_signature',sig,true);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_catalog_submit_validated_order(c,'Mattsystem',req||jsonb_build_object('requestId',gen_random_uuid(),'phone','0000000016'),NULL);
  IF r->>'error' IS DISTINCT FROM 'capacity' THEN RAISE EXCEPTION 'Daily cap changed: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  -- Bakery pickup keeps time validation and scheduled pickup path.
  PERFORM set_config('app.public_catalog_business_id',bakery::text,true);
  SELECT encode(public.hmac(convert_to('||false||'||ip||'|false|'||bakery::text,'UTF8'),decode(secret_hex,'hex'),'sha256'),'hex') INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.context_signature',sig,true);
  req:=req||jsonb_build_object('businessId',bakery,'requestId',gen_random_uuid(),'phone','0000000088','date',date_future,'items',jsonb_build_array(jsonb_build_object('productId',bp,'quantity',1,'expectedPrice',10000)));
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  r:=public.app_catalog_submit_validated_order(bakery,'Mattsystem',req,NULL);
  IF r->>'error' IS DISTINCT FROM 'pickup_time' THEN RAISE EXCEPTION 'Bakery missing time accepted: %',r;END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(bakery,'Mattsystem',req,'25:99');
  IF r->>'error' IS DISTINCT FROM 'invalid' THEN RAISE EXCEPTION 'Bakery malformed time accepted: %',r;END IF;checks:=checks+1;
  r:=public.app_catalog_submit_validated_order(bakery,'Mattsystem',req,'12:00');
  IF r?'error' OR r->>'scheduledFor' IS NULL THEN RAISE EXCEPTION 'Bakery pickup changed: %',r;END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF checks<>88 THEN RAISE EXCEPTION 'Expected 88 assertions; got %',checks;END IF;
  RAISE SQLSTATE 'P0002' USING MESSAGE='QA_CATALOG_NETWORK_PASSED_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0002' THEN
  IF SQLERRM<>'QA_CATALOG_NETWORK_PASSED_ROLLBACK' THEN RAISE;END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.businesses WHERE id IN(b,c,bakery)) THEN RAISE EXCEPTION 'QA fixtures not rolled back';END IF;
 RAISE NOTICE '% assertions passed; rollback verified',checks;
END
$qa$;
