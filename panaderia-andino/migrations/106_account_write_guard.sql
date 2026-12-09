-- 106: four restrictive policies and identity-update guard, exported from the validated QA branch.
-- Additive. No business or account rows are changed.
-- Keep existing permissive policies and trusted SECURITY DEFINER workflows.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='45s';
SET LOCAL search_path TO pg_catalog,public;
CREATE POLICY ms_user_delete_guard_v106 ON public.app_users AS RESTRICTIVE FOR DELETE TO PUBLIC USING (app_context_is_valid() AND app_is_platform_admin());

CREATE POLICY ms_user_insert_guard_v106 ON public.app_users AS RESTRICTIVE FOR INSERT TO PUBLIC WITH CHECK (app_context_is_valid() AND (app_is_platform_admin() OR (app_is_bootstrap() AND is_platform_admin AND (role = 'admin'::text) AND (business_id IS NULL) AND (app_context_user_id() IS NULL)) OR (app_can_manage_employees() AND (business_id = app_current_business_id()) AND (role = ANY (ARRAY['employee'::text, 'supervisor'::text])) AND (NOT is_platform_admin))));

CREATE POLICY ms_user_select_guard_v106 ON public.app_users AS RESTRICTIVE FOR SELECT TO PUBLIC USING (app_context_is_valid() AND (app_context_is_platform_admin() OR (id = app_context_user_id()) OR ((app_context_user_id() IS NOT NULL) AND (business_id = app_context_business_id())) OR ((app_context_user_id() IS NULL) AND (app_context_business_id() IS NULL) AND (lower(email) = lower(app_context_login_email()))) OR (app_is_bootstrap() AND is_platform_admin AND (app_context_login_email() IS NULL))));

CREATE POLICY ms_user_update_guard_v106 ON public.app_users AS RESTRICTIVE FOR UPDATE TO PUBLIC USING (app_context_is_valid() AND (app_is_platform_admin() OR ((id = app_context_user_id()) AND (business_id = app_current_business_id()) AND active AND (NOT is_platform_admin)) OR (app_can_manage_employees() AND (business_id = app_current_business_id()) AND (role = ANY (ARRAY['employee'::text, 'supervisor'::text])) AND (NOT is_platform_admin)))) WITH CHECK (app_context_is_valid() AND (app_is_platform_admin() OR ((id = app_context_user_id()) AND (business_id = app_current_business_id()) AND active AND (NOT is_platform_admin)) OR (app_can_manage_employees() AND (business_id = app_current_business_id()) AND (role = ANY (ARRAY['employee'::text, 'supervisor'::text])) AND (NOT is_platform_admin))));

CREATE FUNCTION public.ms_guard_user_update_v106()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
BEGIN
 IF TG_RELID <> 'public.app_users'::regclass OR TG_OP <> 'UPDATE' OR TG_WHEN <> 'BEFORE' OR TG_LEVEL <> 'ROW' THEN
  RAISE EXCEPTION 'invalid account guard context' USING ERRCODE='42501';
 END IF;
 IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname=current_user AND (rolsuper OR rolbypassrls)) THEN RETURN NEW; END IF;
 IF public.app_context_is_valid() IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'account write requires valid context' USING ERRCODE='42501'; END IF;
 IF public.app_is_platform_admin() THEN RETURN NEW; END IF;
 IF OLD.id=public.app_context_user_id() AND OLD.business_id=public.app_current_business_id() AND OLD.active AND NOT OLD.is_platform_admin THEN
  IF (to_jsonb(NEW)-ARRAY['password_hash','session_version','verified_license_id','last_seen_at']::text[])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['password_hash','session_version','verified_license_id','last_seen_at']::text[]) THEN
   RAISE EXCEPTION 'self-service cannot change identity or permissions' USING ERRCODE='42501';
  END IF;
  IF NEW.session_version<OLD.session_version OR NEW.session_version::bigint>OLD.session_version::bigint+1
    OR (NEW.password_hash IS DISTINCT FROM OLD.password_hash AND NEW.session_version::bigint<>OLD.session_version::bigint+1) THEN
   RAISE EXCEPTION 'invalid self-service session revision' USING ERRCODE='42501';
  END IF;
  IF NEW.verified_license_id IS DISTINCT FROM OLD.verified_license_id AND NEW.verified_license_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.app_licenses l WHERE l.id=NEW.verified_license_id AND l.business_id=OLD.business_id
        AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) THEN
   RAISE EXCEPTION 'verified license must belong to the account business' USING ERRCODE='42501';
  END IF;
  RETURN NEW;
 END IF;
 IF public.app_can_manage_employees() AND OLD.business_id=public.app_current_business_id()
    AND NEW.business_id=OLD.business_id AND OLD.role IN ('employee','supervisor') AND NEW.role IN ('employee','supervisor')
    AND NOT OLD.is_platform_admin AND NOT NEW.is_platform_admin AND NEW.id=OLD.id AND NEW.created_at=OLD.created_at THEN
  RETURN NEW;
 END IF;
 RAISE EXCEPTION 'account update not permitted' USING ERRCODE='42501';
END
$function$;

REVOKE ALL ON FUNCTION public.ms_guard_user_update_v106() FROM PUBLIC;

CREATE TRIGGER ms_user_update_guard_v106 BEFORE UPDATE ON public.app_users FOR EACH ROW EXECUTE FUNCTION public.ms_guard_user_update_v106();

INSERT INTO public.schema_migrations(version) VALUES('106_account_write_guard') ON CONFLICT(version) DO NOTHING;
COMMIT;
