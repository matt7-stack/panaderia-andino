-- Isolated integration checks after 065. Run as the migration owner only on QA.
-- All businesses/accounts below are new synthetic fixtures; nothing commits.
-- Role changes are intentional: the API uses SET ROLE mattsystem_app even when
-- the underlying connection belongs to the privileged migration owner.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';

CREATE TEMP TABLE qa_employee_quota_checks(label text NOT NULL) ON COMMIT DROP;
CREATE FUNCTION pg_temp.quota_assert(ok boolean,label text) RETURNS void
LANGUAGE plpgsql AS $function$
BEGIN
  IF ok IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Staff quota QA failed: %',label; END IF;
  INSERT INTO qa_employee_quota_checks VALUES(label);
END;
$function$;

CREATE FUNCTION pg_temp.quota_context(bid uuid,uid uuid,platform boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $function$
DECLARE context_text text; context_secret text;
BEGIN
  SELECT s.secret_hex INTO context_secret
    FROM app_private.tenant_context_secret s WHERE s.singleton=TRUE;
  IF context_secret IS NULL THEN RAISE EXCEPTION 'QA needs the installed signed context secret'; END IF;
  PERFORM set_config('app.business_id',COALESCE(bid::text,''),TRUE);
  PERFORM set_config('app.user_id',COALESCE(uid::text,''),TRUE);
  PERFORM set_config('app.is_platform_admin',platform::text,TRUE);
  PERFORM set_config('app.login_email','',TRUE);
  PERFORM set_config('app.ip_hash','',TRUE);
  PERFORM set_config('app.bootstrap_mode','false',TRUE);
  PERFORM set_config('app.public_catalog_business_id','',TRUE);
  context_text:=COALESCE(bid::text,'')||'|'||COALESCE(uid::text,'')||'|'||platform::text||'|||false|';
  PERFORM set_config('app.context_signature',encode(public.hmac(convert_to(context_text,'UTF8'),decode(context_secret,'hex'),'sha256'),'hex'),TRUE);
  IF NOT public.app_context_is_valid() THEN RAISE EXCEPTION 'QA context signature is invalid'; END IF;
END;
$function$;

-- The definer function must never become a general privileged trigger helper.
CREATE TEMP TABLE qa_employee_quota_wrong_table(id uuid) ON COMMIT DROP;
CREATE TRIGGER qa_employee_quota_wrong_trigger
AFTER INSERT ON qa_employee_quota_wrong_table
FOR EACH ROW EXECUTE FUNCTION public.maintain_business_employee_license_limit();

DO $test$
DECLARE
  bid uuid:=gen_random_uuid();
  foreign_bid uuid:=gen_random_uuid();
  unlimited_bid uuid:=gen_random_uuid();
  owner_id uuid:=gen_random_uuid();
  foreign_owner uuid:=gen_random_uuid();
  unlimited_owner uuid:=gen_random_uuid();
  platform_id uuid:=gen_random_uuid();
  supervisor_id uuid:=gen_random_uuid();
  employee_id uuid:=gen_random_uuid();
  replacement_id uuid:=gen_random_uuid();
  foreign_employee uuid:=gen_random_uuid();
  candidate_id uuid;
  candidate_role text;
  affected integer;
  blocked boolean;
  constraint_name text;
BEGIN
  PERFORM pg_temp.quota_assert(EXISTS(
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid='public.maintain_business_employee_license_limit()'::regprocedure
      AND p.prosecdef AND (r.rolbypassrls OR r.rolsuper)
      AND p.proconfig @> ARRAY['search_path=pg_catalog']
  ),'Quota function has its fixed path and existing privileged definer');

  BEGIN
    INSERT INTO qa_employee_quota_wrong_table VALUES(gen_random_uuid());
    RAISE EXCEPTION 'Quota function unexpectedly accepted a different trigger table';
  EXCEPTION WHEN insufficient_privilege THEN
    PERFORM pg_temp.quota_assert(SQLERRM='employee_license_limit_invalid_trigger','Definer rejects a trigger outside public.app_users');
  END;

  INSERT INTO public.businesses(id,name,slug) VALUES
    (bid,'QA staff quota limited','qa-quota-'||bid::text),
    (foreign_bid,'QA staff quota foreign','qa-quota-'||foreign_bid::text),
    (unlimited_bid,'QA staff quota unlimited','qa-quota-'||unlimited_bid::text);
  -- Creating owners/platform administrators before a user context is available
  -- must remain possible for a privileged bootstrap/migration connection.
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin) VALUES
    (owner_id,bid,'QA owner','qa-'||owner_id::text||'@example.invalid','!qa-disabled-login','admin',TRUE,FALSE),
    (foreign_owner,foreign_bid,'QA foreign owner','qa-'||foreign_owner::text||'@example.invalid','!qa-disabled-login','admin',TRUE,FALSE),
    (unlimited_owner,unlimited_bid,'QA unlimited owner','qa-'||unlimited_owner::text||'@example.invalid','!qa-disabled-login','admin',TRUE,FALSE),
    (platform_id,NULL,'QA platform','qa-'||platform_id::text||'@example.invalid','!qa-disabled-login','admin',TRUE,TRUE);
  PERFORM pg_temp.quota_assert((SELECT bool_and(active_employee_count=0) FROM public.businesses WHERE id IN (bid,foreign_bid,unlimited_bid)),'Owner/platform bootstrap does not consume employee seats');

  INSERT INTO public.app_licenses(business_id,license_code,system_name,plan,status,created_by,modules,user_limit) VALUES
    (bid,'QA-'||bid::text,'Mattsystem','basic','active',owner_id,'["users","employees"]',2),
    (foreign_bid,'QA-'||foreign_bid::text,'QA Other System','enterprise','active',foreign_owner,'["users","employees"]',NULL),
    (unlimited_bid,'QA-'||unlimited_bid::text,'Mattsystem','basic','active',unlimited_owner,'["users","employees"]',NULL);

  -- A direct migration owner can still maintain synthetic data without a
  -- signed context. This must not exempt the later SET ROLE application calls.
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
    VALUES(foreign_employee,foreign_bid,'QA foreign employee','qa-'||foreign_employee::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=foreign_bid),'Privileged maintenance without user context updates the affected counter');

  PERFORM pg_temp.quota_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
    VALUES(supervisor_id,bid,'QA supervisor','qa-'||supervisor_id::text||'@example.invalid','!qa-disabled-login','supervisor',TRUE,FALSE);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=0 FROM public.businesses WHERE id=bid),'Supervisor consumes a staff seat without inflating the employee counter');
  PERFORM pg_temp.quota_assert((SELECT COUNT(*)=1 FROM public.app_users WHERE business_id=bid AND role IN ('employee','supervisor') AND active=TRUE),'Owner creates a supervisor under the actual application role');

  -- There is still one free seat, so this must fail for authorization, not quota.
  PERFORM pg_temp.quota_context(bid,supervisor_id);
  candidate_id:=gen_random_uuid();
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
      VALUES(candidate_id,bid,'QA denied staff','qa-'||candidate_id::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'Supervisor unexpectedly created an employee';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.quota_assert(TRUE,'SET ROLE cannot inherit the connection owner bypass: supervisor creation is denied');
  END;
  blocked:=FALSE;
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    UPDATE public.app_users SET active=FALSE WHERE id=supervisor_id;
    GET DIAGNOSTICS affected=ROW_COUNT;
    EXECUTE 'RESET ROLE';
    blocked:=affected=0;
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    blocked:=TRUE;
  END;
  PERFORM pg_temp.quota_assert(blocked AND (SELECT active FROM public.app_users WHERE id=supervisor_id),'Supervisor cannot bypass owner-only account deactivation');

  -- Exact regression: owner + supervisor, limit 2, and zero counted employees.
  PERFORM pg_temp.quota_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
    VALUES(employee_id,bid,'QA employee','qa-'||employee_id::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),'Owner creates the first employee without tenant UPDATE on businesses');
  PERFORM pg_temp.quota_assert((SELECT COUNT(*)=2 FROM public.app_users WHERE business_id=bid AND role IN ('employee','supervisor') AND active=TRUE),'Supervisor and employee share the same two-seat quota');

  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  UPDATE public.businesses SET active_employee_count=999,name='QA unauthorized change' WHERE id=bid;
  GET DIAGNOSTICS affected=ROW_COUNT;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert(affected=0 AND (SELECT active_employee_count=1 AND name='QA staff quota limited' FROM public.businesses WHERE id=bid),'Counter maintenance does not grant tenants direct business updates');

  FOREACH candidate_role IN ARRAY ARRAY['employee','supervisor'] LOOP
    candidate_id:=gen_random_uuid();
    BEGIN
      EXECUTE 'SET LOCAL ROLE mattsystem_app';
      INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
        VALUES(candidate_id,bid,'QA over quota','qa-'||candidate_id::text||'@example.invalid','!qa-disabled-login',candidate_role,TRUE,FALSE);
      EXECUTE 'RESET ROLE';
      RAISE EXCEPTION 'Full staff quota unexpectedly allowed %',candidate_role;
    EXCEPTION WHEN check_violation THEN
      GET STACKED DIAGNOSTICS constraint_name=CONSTRAINT_NAME;
      EXECUTE 'RESET ROLE';
      PERFORM pg_temp.quota_assert(constraint_name='app_users_employee_license_limit','Full staff quota rejects an extra '||candidate_role);
    END;
    PERFORM pg_temp.quota_assert(NOT EXISTS(SELECT 1 FROM public.app_users WHERE id=candidate_id),'Rejected '||candidate_role||' insert rolls back completely');
  END LOOP;
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),'Rejected over-quota inserts leave the employee counter unchanged');

  candidate_id:=gen_random_uuid();
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
      VALUES(candidate_id,foreign_bid,'QA cross tenant','qa-'||candidate_id::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'Owner unexpectedly created staff in a different business';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.quota_assert(TRUE,'Owner cannot create an account in another business');
  END;
  blocked:=FALSE;
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    UPDATE public.app_users SET active=FALSE WHERE id=foreign_employee;
    GET DIAGNOSTICS affected=ROW_COUNT;
    EXECUTE 'RESET ROLE';
    blocked:=affected=0;
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    blocked:=TRUE;
  END;
  PERFORM pg_temp.quota_assert(blocked AND (SELECT active FROM public.app_users WHERE id=foreign_employee),'Owner cannot deactivate an account in another business');
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=foreign_bid),'Cross-business attempts preserve the other counter');

  -- Changing the tenant GUC without resigning must not authorize the definer.
  PERFORM set_config('app.business_id',foreign_bid::text,TRUE);
  candidate_id:=gen_random_uuid();
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
      VALUES(candidate_id,foreign_bid,'QA unsigned tenant','qa-'||candidate_id::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'Tampered tenant signature unexpectedly accepted';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.quota_assert(TRUE,'Tampered signed context cannot invoke privileged counter maintenance');
  END;

  PERFORM pg_temp.quota_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  UPDATE public.app_users SET active=FALSE WHERE id=employee_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=0 FROM public.businesses WHERE id=bid),'Owner termination releases the employee seat and decrements the counter');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
    VALUES(replacement_id,bid,'QA replacement','qa-'||replacement_id::text||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
  EXECUTE 'RESET ROLE';
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    UPDATE public.app_users SET active=TRUE WHERE id=employee_id;
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'Reactivation unexpectedly exceeded the staff quota';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS constraint_name=CONSTRAINT_NAME;
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.quota_assert(constraint_name='app_users_employee_license_limit','Reactivation uses the same full staff quota as creation');
  END;
  PERFORM pg_temp.quota_assert((SELECT NOT active FROM public.app_users WHERE id=employee_id) AND (SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),'Failed reactivation preserves both the inactive account and counter');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  UPDATE public.app_users SET active=FALSE WHERE id=replacement_id;
  UPDATE public.app_users SET active=TRUE WHERE id=employee_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active FROM public.app_users WHERE id=employee_id) AND (SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),'Reactivation succeeds once a staff seat is released');

  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  UPDATE public.app_users SET role='employee' WHERE id=supervisor_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=2 FROM public.businesses WHERE id=bid),'Supervisor-to-employee conversion updates the counter without consuming another seat');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  UPDATE public.app_users SET role='supervisor' WHERE id=supervisor_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),'Employee-to-supervisor conversion preserves staff occupancy and corrects the counter');

  -- A NULL quota must stay unlimited even when the plan label is Basic.
  PERFORM pg_temp.quota_context(unlimited_bid,unlimited_owner);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
    SELECT id,unlimited_bid,'QA unlimited','qa-'||id::text||'@example.invalid','!qa-disabled-login',role,TRUE,FALSE
    FROM (VALUES(gen_random_uuid(),'employee'),(gen_random_uuid(),'supervisor'),(gen_random_uuid(),'employee')) AS fixture(id,role);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert((SELECT COUNT(*)=3 FROM public.app_users WHERE business_id=unlimited_bid AND role IN ('employee','supervisor') AND active=TRUE),'Explicit NULL quota permits more staff than the Basic default');
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=2 FROM public.businesses WHERE id=unlimited_bid),'Multirow staff creation leaves an exact employee-only counter');

  -- The only license in this other business belongs to a different system.
  -- Preserve the old no-Mattsystem-license fallback of one, not its NULL quota.
  PERFORM pg_temp.quota_context(foreign_bid,foreign_owner);
  candidate_id:=gen_random_uuid();
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
      VALUES(candidate_id,foreign_bid,'QA wrong system','qa-'||candidate_id::text||'@example.invalid','!qa-disabled-login','supervisor',TRUE,FALSE);
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'A different system license unexpectedly provided staff seats';
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS constraint_name=CONSTRAINT_NAME;
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.quota_assert(constraint_name='app_users_employee_license_limit','A different system license cannot supply Mattsystem quota');
  END;

  -- Platform requests can administer tenants without selecting one as context.
  PERFORM pg_temp.quota_context(NULL,platform_id,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  DELETE FROM public.app_users WHERE id=employee_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.quota_assert(NOT EXISTS(SELECT 1 FROM public.app_users WHERE id=employee_id) AND (SELECT active_employee_count=0 FROM public.businesses WHERE id=bid),'Signed platform deletion maintains the counter without tenant context');
  PERFORM pg_temp.quota_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=foreign_bid) AND (SELECT active_employee_count=2 FROM public.businesses WHERE id=unlimited_bid),'Maintenance remains limited to the affected business');
END;
$test$;

SELECT COUNT(*) AS passed_checks,array_agg(label) AS checks FROM qa_employee_quota_checks;
ROLLBACK;
