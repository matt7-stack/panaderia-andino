-- Compare the combined request-scoped identity/device query with the original
-- quota check on the actual signed-context database role. Isolated QA only.
DO $qa$
DECLARE
  bid uuid:=gen_random_uuid(); other_bid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid();
  lid uuid:=gen_random_uuid(); sig text; hash text; got boolean; old_got boolean;
  h1 text:=repeat('a',64); h2 text:=repeat('b',64); h3 text:=repeat('c',64);
  h4 text:=repeat('d',64); h5 text:=repeat('e',64); expiry timestamptz:=date_trunc('milliseconds',now()+interval '1 hour');
  checks int:=0; expect_allowed boolean; st record; tok text;
BEGIN
 BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES(bid,'QA combined auth','qa-auth-'||bid),(other_bid,'QA combined auth foreign','qa-auth-'||other_bid);
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,is_platform_admin)
    VALUES(uid,bid,'QA auth owner','qa-'||uid||'@example.invalid','!qa-non-login','admin',false);
  INSERT INTO public.app_licenses(id,business_id,license_code,system_name,plan,status,expires_at,device_limit,modules)
    VALUES(lid,bid,'QA-'||lid,'Mattsystem','enterprise','active',CURRENT_DATE+15,2,'["dashboard"]');
  INSERT INTO public.app_device_registrations(business_id,device_hash,first_seen_at,last_seen_at,revoked_at) VALUES
    (bid,h1,now()-interval '7 hours',now()-interval '1 minute',NULL),
    (bid,h2,now()-interval '6 hours',now()-interval '2 minutes',NULL),
    (bid,h3,now()-interval '5 hours',now()-interval '3 minutes',NULL),
    (bid,h4,now()-interval '4 hours',now(),now()),
    (other_bid,h5,now()-interval '3 hours',now(),NULL);
  SELECT encode(public.hmac(convert_to('|'||uid::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex')
    INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.business_id','',true);PERFORM set_config('app.user_id',uid::text,true);
  PERFORM set_config('app.is_platform_admin','false',true);PERFORM set_config('app.login_email','',true);
  PERFORM set_config('app.ip_hash','',true);PERFORM set_config('app.bootstrap_mode','false',true);
  PERFORM set_config('app.public_catalog_business_id','',true);PERFORM set_config('app.context_signature',sig,true);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF public.app_current_business_id() IS DISTINCT FROM bid THEN RAISE EXCEPTION 'Signed user-only context missed tenant'; END IF;checks:=checks+1;
  FOR st IN SELECT * FROM (VALUES(h1,true),(h2,true),(h3,false),(h4,false),(h5,false),(NULL::text,false)) x(devicehash,wanted) LOOP
   hash:=st.devicehash;expect_allowed:=st.wanted;tok:=repeat('f',64);
   SELECT CASE WHEN u.is_platform_admin IS NOT TRUE AND lic.is_valid IS TRUE AND lic.device_limit > 0 THEN
      EXISTS(SELECT 1 FROM (
        SELECT dr.device_hash,ROW_NUMBER() OVER(ORDER BY dr.last_seen_at DESC,dr.first_seen_at ASC,dr.id ASC) AS device_rank
        FROM app_device_registrations dr WHERE dr.business_id=u.business_id AND dr.revoked_at IS NULL
      ) active_devices WHERE device_hash=hash AND device_rank<=lic.device_limit)
    ELSE TRUE END
    INTO got
   FROM app_users u LEFT JOIN businesses b ON b.id=u.business_id
   LEFT JOIN app_business_config bc ON bc.business_id=u.business_id
   LEFT JOIN LATERAL (
    SELECT l.device_limit,(l.status='active' AND(l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) AS is_valid
    FROM app_licenses l WHERE l.business_id=u.business_id AND lower(btrim(l.system_name))='mattsystem'
    ORDER BY (l.status='active' AND(l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1
   ) lic ON TRUE WHERE u.id=uid AND (u.is_platform_admin OR b.active)
    AND public.app_personal_session_touch(u.id,tok,0,expiry,'QA Device');
   SELECT EXISTS(SELECT 1 FROM (SELECT dr.device_hash,ROW_NUMBER() OVER(ORDER BY dr.last_seen_at DESC,dr.first_seen_at ASC,dr.id ASC) AS device_rank FROM app_device_registrations dr WHERE dr.business_id=bid AND dr.revoked_at IS NULL) active_devices WHERE device_hash=hash AND device_rank<=2) INTO old_got;
   IF got IS DISTINCT FROM expect_allowed OR got IS DISTINCT FROM old_got THEN RAISE EXCEPTION 'Device eligibility mismatch at assertion %',checks+1; END IF;
   checks:=checks+1;
  END LOOP;
  EXECUTE 'RESET ROLE';
  UPDATE public.app_device_registrations SET revoked_at=NOW() WHERE business_id=bid AND device_hash=h1;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF EXISTS(SELECT 1 FROM (SELECT dr.device_hash,ROW_NUMBER() OVER(ORDER BY dr.last_seen_at DESC,dr.first_seen_at ASC,dr.id ASC) AS device_rank FROM app_device_registrations dr WHERE dr.business_id=bid AND dr.revoked_at IS NULL) d WHERE d.device_hash=h1 AND d.device_rank<=2) THEN RAISE EXCEPTION 'Revoked device still eligible'; END IF;checks:=checks+1;
  IF EXISTS(SELECT 1 FROM public.app_device_registrations WHERE business_id=other_bid) THEN RAISE EXCEPTION 'Foreign device visible'; END IF;checks:=checks+1;
  EXECUTE 'RESET ROLE';
  IF checks<>9 THEN RAISE EXCEPTION 'Expected 9 assertions, got %',checks; END IF;
  RAISE SQLSTATE 'P0002' USING MESSAGE='QA_COMBINED_AUTH_PASSED_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0002' THEN
  IF SQLERRM<>'QA_COMBINED_AUTH_PASSED_ROLLBACK' THEN RAISE;END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.businesses WHERE id IN (bid,other_bid)) THEN RAISE EXCEPTION 'Fixture rollback failed';END IF;
 RAISE NOTICE '9 signed-context device assertions passed; fixture rollback verified';
END
$qa$;
