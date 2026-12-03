-- Run as the migration owner on isolated QA after 066. All fixtures roll back.
-- No token secrets, passwords or signed context keys are printed.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
CREATE TEMP TABLE qa_access_checks(label text NOT NULL) ON COMMIT DROP;
CREATE FUNCTION pg_temp.access_assert(ok boolean,label text) RETURNS void
LANGUAGE plpgsql AS $function$
BEGIN
  IF ok IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Access link QA failed: %',label; END IF;
  INSERT INTO qa_access_checks VALUES(label);
END;
$function$;
CREATE FUNCTION pg_temp.access_context(bid uuid,uid uuid,platform boolean DEFAULT false,bootstrap boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql AS $function$
DECLARE context_text text; context_secret text;
BEGIN
  SELECT s.secret_hex INTO context_secret FROM app_private.tenant_context_secret s WHERE s.singleton=TRUE;
  IF context_secret IS NULL THEN RAISE EXCEPTION 'QA requires the installed signed context key'; END IF;
  PERFORM set_config('app.business_id',COALESCE(bid::text,''),TRUE);
  PERFORM set_config('app.user_id',COALESCE(uid::text,''),TRUE);
  PERFORM set_config('app.is_platform_admin',platform::text,TRUE);
  PERFORM set_config('app.login_email','',TRUE);
  PERFORM set_config('app.ip_hash','',TRUE);
  PERFORM set_config('app.bootstrap_mode',bootstrap::text,TRUE);
  PERFORM set_config('app.public_catalog_business_id','',TRUE);
  context_text:=COALESCE(bid::text,'')||'|'||COALESCE(uid::text,'')||'|'||platform::text||'|||'||bootstrap::text||'|';
  PERFORM set_config('app.context_signature',encode(public.hmac(convert_to(context_text,'UTF8'),decode(context_secret,'hex'),'sha256'),'hex'),TRUE);
  IF NOT public.app_context_is_valid() THEN RAISE EXCEPTION 'Invalid QA context'; END IF;
END;
$function$;
DO $test$
DECLARE
  bid uuid:=gen_random_uuid();
  foreign_bid uuid:=gen_random_uuid();
  owner_id uuid:=gen_random_uuid();
  foreign_owner uuid:=gen_random_uuid();
  platform_id uuid:=gen_random_uuid();
  supervisor_id uuid:=gen_random_uuid();
  employee_id uuid:=gen_random_uuid();
  foreign_employee uuid:=gen_random_uuid();
  candidate uuid;
  invitation_hash text:=repeat('a',64);
  reset_hash text:=repeat('b',64);
  replacement_hash text:=repeat('c',64);
  new_password_hash text:='scrypt$32768$'||repeat('d',32)||'$'||repeat('e',128);
  result record;
  affected integer;
  visible integer;
  blocked boolean;
  before_version integer;
BEGIN
  PERFORM pg_temp.access_assert((SELECT bool_and(p.prosecdef AND p.proconfig @> ARRAY['search_path=pg_catalog'] AND (r.rolbypassrls OR r.rolsuper))
    FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid IN ('public.app_manage_user_access_link(uuid,text)'::regprocedure,'public.app_redeem_user_access_link(text,text)'::regprocedure,'public.app_revoke_links_on_user_change()'::regprocedure)),
    'Definer functions use a fixed catalog path and a migration owner');
  PERFORM pg_temp.access_assert(NOT EXISTS(SELECT 1 FROM pg_catalog.pg_proc p,
    LATERAL aclexplode(COALESCE(p.proacl,acldefault('f',p.proowner))) a
    WHERE p.oid IN ('public.app_manage_user_access_link(uuid,text)'::regprocedure,'public.app_redeem_user_access_link(text,text)'::regprocedure,'public.app_revoke_links_on_user_change()'::regprocedure)
      AND a.grantee=0 AND a.privilege_type='EXECUTE'),'PUBLIC cannot execute privileged link functions');
  PERFORM pg_temp.access_assert(has_function_privilege('mattsystem_app','public.app_manage_user_access_link(uuid,text)','EXECUTE')
    AND has_function_privilege('mattsystem_app','public.app_redeem_user_access_link(text,text)','EXECUTE'),'Runtime can execute only the intended link entry points');
  PERFORM pg_temp.access_assert(has_table_privilege('mattsystem_app','public.app_user_access_links','SELECT')
    AND NOT has_table_privilege('mattsystem_app','public.app_user_access_links','INSERT,UPDATE,DELETE'),
    'Runtime cannot insert, update or delete access-link rows directly');
  PERFORM pg_temp.access_assert((SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.app_user_access_links'::regclass),
    'Access-link metadata is protected by forced RLS');

  INSERT INTO public.businesses(id,name,slug) VALUES
    (bid,'QA access link primary','qa-access-'||bid::text),(foreign_bid,'QA access link foreign','qa-access-'||foreign_bid::text);
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin) VALUES
    (owner_id,bid,'QA owner','qa-'||owner_id||'@example.invalid','!qa-disabled-login','admin',TRUE,FALSE),
    (foreign_owner,foreign_bid,'QA foreign owner','qa-'||foreign_owner||'@example.invalid','!qa-disabled-login','admin',TRUE,FALSE),
    (platform_id,NULL,'QA platform','qa-'||platform_id||'@example.invalid','!qa-disabled-login','admin',TRUE,TRUE);
  INSERT INTO public.app_licenses(business_id,license_code,system_name,plan,status,created_by,modules,user_limit) VALUES
    (bid,'QA-'||bid,'Mattsystem','professional','active',owner_id,'["users","employees"]',2),
    (foreign_bid,'QA-'||foreign_bid,'Mattsystem','basic','active',foreign_owner,'["users","employees"]',1);
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin,password_setup_pending) VALUES
    (employee_id,bid,'QA invited employee','qa-'||employee_id||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE,TRUE),
    (supervisor_id,bid,'QA supervisor','qa-'||supervisor_id||'@example.invalid','!qa-disabled-login','supervisor',TRUE,FALSE,FALSE),
    (foreign_employee,foreign_bid,'QA foreign employee','qa-'||foreign_employee||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE,FALSE);
  PERFORM pg_temp.access_assert((SELECT COUNT(*)=2 FROM public.app_users WHERE business_id=bid AND active AND role IN ('employee','supervisor')),
    'Pending invitation reserves one of the two staff slots');
  candidate:=gen_random_uuid();
  BEGIN
    INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,active,is_platform_admin)
      VALUES(candidate,bid,'QA over quota','qa-'||candidate||'@example.invalid','!qa-disabled-login','employee',TRUE,FALSE);
    RAISE EXCEPTION 'Pending invite did not reserve its quota';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.access_assert(TRUE,'Existing quota trigger still blocks creation at capacity');
  END;

  PERFORM pg_temp.access_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT * INTO result FROM public.app_manage_user_access_link(employee_id,invitation_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(result.kind='invitation' AND result.expires_at=NOW()+INTERVAL '48 hours',
    'Owner issues a 48-hour invitation');
  PERFORM pg_temp.access_assert((SELECT token_hash=invitation_hash AND user_id=employee_id AND business_id=bid AND created_by=owner_id AND session_version=0
    FROM public.app_user_access_links WHERE token_hash=invitation_hash),'Invitation binds hash, target, business, issuer and session version');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO visible FROM public.app_user_access_links;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(visible=1,'Owner sees only its authorized link metadata');
  BEGIN
    EXECUTE 'SET LOCAL ROLE mattsystem_app';
    UPDATE public.app_user_access_links SET expires_at=NOW()+INTERVAL '1 year' WHERE token_hash=invitation_hash;
    EXECUTE 'RESET ROLE';
    RAISE EXCEPTION 'Runtime unexpectedly updated token expiry';
  EXCEPTION WHEN insufficient_privilege THEN
    EXECUTE 'RESET ROLE';
    PERFORM pg_temp.access_assert(TRUE,'Direct expiry extension is denied even to an owner context');
  END;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(foreign_employee,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Owner cannot issue recovery for another business');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(owner_id,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Business owner recovery requires the platform administrator');

  PERFORM pg_temp.access_context(bid,supervisor_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(employee_id,reset_hash);
  SELECT COUNT(*) INTO visible FROM public.app_user_access_links;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0 AND visible=0,'Supervisor cannot issue links or read their metadata');
  PERFORM pg_temp.access_context(bid,employee_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(employee_id,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Employee cannot create its own recovery link');
  PERFORM pg_temp.access_context(bid,owner_id,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(foreign_owner,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'A signed platform flag cannot turn an actual tenant owner into a platform administrator');
  PERFORM pg_temp.access_context(bid,owner_id);
  PERFORM set_config('app.user_id',platform_id::text,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(foreign_owner,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Tampered context signatures cannot issue access links');

  PERFORM pg_temp.access_context(NULL,NULL);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(invitation_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Redemption requires a signed bootstrap context');
  PERFORM pg_temp.access_context(NULL,NULL,FALSE,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(repeat('f',64),new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Unknown link hashes reveal no account');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(invitation_hash,'plaintext-not-allowed');
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0 AND (SELECT used_at IS NULL FROM public.app_user_access_links WHERE token_hash=invitation_hash),
    'Invalid password hashes cannot consume an invitation');
  UPDATE public.app_user_access_links SET expires_at=NOW()-INTERVAL '1 second' WHERE token_hash=invitation_hash;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(invitation_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0 AND (SELECT password_setup_pending FROM public.app_users WHERE id=employee_id),
    'Expired invitation cannot change a password or activate access');
  UPDATE public.app_user_access_links SET expires_at=NOW()+INTERVAL '1 hour' WHERE token_hash=invitation_hash;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT * INTO result FROM public.app_redeem_user_access_link(invitation_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(result.email='qa-'||employee_id||'@example.invalid','Single-use redemption returns only the target login email');
  PERFORM pg_temp.access_assert((SELECT password_hash=new_password_hash AND NOT password_setup_pending AND session_version=1 AND active AND role='employee' AND business_id=bid
    FROM public.app_users WHERE id=employee_id),'Redemption sets the password and revokes sessions without changing account scope');
  PERFORM pg_temp.access_assert((SELECT used_at IS NOT NULL AND revoked_at IS NULL FROM public.app_user_access_links WHERE token_hash=invitation_hash),
    'Successful invitation is consumed exactly once');
  PERFORM pg_temp.access_assert((SELECT active_employee_count=1 FROM public.businesses WHERE id=bid),
    'Password setup preserves the existing employee counter and quota trigger');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(invitation_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'A consumed invitation cannot be replayed');

  PERFORM pg_temp.access_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT * INTO result FROM public.app_manage_user_access_link(employee_id,reset_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(result.kind='password_reset' AND result.expires_at=NOW()+INTERVAL '1 hour',
    'An established account receives a one-hour recovery link');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  PERFORM public.app_manage_user_access_link(employee_id,replacement_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert((SELECT revoked_at IS NOT NULL FROM public.app_user_access_links WHERE token_hash=reset_hash),
    'Regeneration revokes the previous link');
  PERFORM pg_temp.access_context(NULL,NULL,FALSE,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(reset_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Regenerated recovery links cannot be replayed');
  PERFORM pg_temp.access_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT * INTO result FROM public.app_manage_user_access_link(employee_id,NULL);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(result.revoked_count=1 AND result.expires_at IS NULL,
    'Explicit revocation closes the outstanding link without creating another');
  PERFORM pg_temp.access_context(NULL,NULL,FALSE,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(replacement_hash,new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Explicitly revoked links cannot be redeemed');

  PERFORM pg_temp.access_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  PERFORM public.app_manage_user_access_link(employee_id,repeat('1',64));
  UPDATE public.app_users SET session_version=session_version+1 WHERE id=employee_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert((SELECT revoked_at IS NOT NULL FROM public.app_user_access_links WHERE token_hash=repeat('1',64)),
    'Session-version changes revoke outstanding recovery links');
  -- Even stale rows cannot bypass the version check if a future caller misses revocation.
  UPDATE public.app_user_access_links SET revoked_at=NULL WHERE token_hash=repeat('1',64);
  PERFORM pg_temp.access_context(NULL,NULL,FALSE,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(repeat('1',64),new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'A stale session-version snapshot independently prevents redemption');
  PERFORM pg_temp.access_context(bid,owner_id);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  PERFORM public.app_manage_user_access_link(employee_id,repeat('2',64));
  UPDATE public.app_users SET active=FALSE,session_version=session_version+1 WHERE id=employee_id;
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert((SELECT revoked_at IS NOT NULL FROM public.app_user_access_links WHERE token_hash=repeat('2',64))
    AND (SELECT active_employee_count=0 FROM public.businesses WHERE id=bid),'Account deactivation revokes access links and releases the existing quota');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(employee_id,repeat('3',64));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Inactive accounts cannot receive recovery links');

  PERFORM pg_temp.access_context(NULL,platform_id,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT * INTO result FROM public.app_manage_user_access_link(owner_id,repeat('4',64));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(result.kind='password_reset','A real platform administrator can recover a business owner');
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_manage_user_access_link(platform_id,repeat('5',64));
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0,'Business recovery cannot reset a platform account');
  SELECT session_version INTO before_version FROM public.app_users WHERE id=owner_id;
  UPDATE public.businesses SET active=FALSE WHERE id=bid;
  PERFORM pg_temp.access_context(NULL,NULL,FALSE,TRUE);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(repeat('4',64),new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=0 AND (SELECT session_version=before_version FROM public.app_users WHERE id=owner_id),
    'Disabled businesses cannot redeem account recovery links');
  UPDATE public.businesses SET active=TRUE WHERE id=bid;
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  SELECT COUNT(*) INTO affected FROM public.app_redeem_user_access_link(repeat('4',64),new_password_hash);
  EXECUTE 'RESET ROLE';
  PERFORM pg_temp.access_assert(affected=1 AND (SELECT session_version=before_version+1 FROM public.app_users WHERE id=owner_id),
    'Owner recovery uses the same narrow path and revokes its old sessions');
END;
$test$;
SELECT COUNT(*)::int AS passed_checks,json_agg(label) AS checks FROM qa_access_checks;
ROLLBACK;
