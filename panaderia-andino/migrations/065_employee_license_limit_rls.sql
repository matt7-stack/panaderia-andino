-- 065: keep the staff quota trigger compatible with tenant RLS.
-- The trigger may maintain the derived business counter, but the caller does
-- not receive UPDATE on businesses. No existing account or counter is reset.
BEGIN;
SET LOCAL lock_timeout='5s';

CREATE OR REPLACE FUNCTION public.maintain_business_employee_license_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $function$
DECLARE
  old_staff boolean := FALSE;
  new_staff boolean := FALSE;
  old_employee boolean := FALSE;
  new_employee boolean := FALSE;
  old_staff_record boolean := FALSE;
  new_staff_record boolean := FALSE;
  old_business_id uuid;
  new_business_id uuid;
  target_business_id uuid;
  context_business_id uuid;
  caller_role text;
  trusted_database_role boolean := FALSE;
  staff_count integer;
  employee_count integer;
  staff_limit integer;
BEGIN
  IF TG_RELID <> 'public.app_users'::regclass
     OR TG_TABLE_SCHEMA <> 'public' OR TG_TABLE_NAME <> 'app_users'
     OR TG_WHEN <> 'AFTER' OR TG_LEVEL <> 'ROW'
     OR TG_OP NOT IN ('INSERT','UPDATE','DELETE') THEN
    RAISE EXCEPTION 'employee_license_limit_invalid_trigger'
      USING ERRCODE='42501';
  END IF;

  IF TG_OP IN ('UPDATE','DELETE') THEN
    old_staff_record := OLD.business_id IS NOT NULL
      AND OLD.role IN ('employee','supervisor') AND OLD.is_platform_admin=FALSE;
    old_staff := old_staff_record AND OLD.active=TRUE;
    old_employee := old_staff AND OLD.role='employee';
    IF old_staff THEN old_business_id := OLD.business_id; END IF;
  END IF;
  IF TG_OP <> 'DELETE' THEN
    new_staff_record := NEW.business_id IS NOT NULL
      AND NEW.role IN ('employee','supervisor') AND NEW.is_platform_admin=FALSE;
    new_staff := new_staff_record AND NEW.active=TRUE;
    new_employee := new_staff AND NEW.role='employee';
    IF new_staff THEN new_business_id := NEW.business_id; END IF;
  END IF;

  -- Owner/platform bootstrap rows do not consume staff seats. In particular,
  -- a migration owner can create them before any signed user context exists.
  IF NOT old_staff_record AND NOT new_staff_record THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  -- SECURITY DEFINER changes current_user. Inspect the outer SET ROLE instead:
  -- API connections can be owned by panaderia_owner but run as mattsystem_app.
  caller_role := NULLIF(NULLIF(current_setting('role',TRUE),'none'),'');
  IF caller_role IS NULL THEN caller_role := session_user; END IF;
  SELECT r.rolsuper OR r.rolbypassrls INTO trusted_database_role
  FROM pg_catalog.pg_roles r WHERE r.rolname=caller_role;

  IF NOT COALESCE(trusted_database_role,FALSE) THEN
    IF public.app_context_is_valid() IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'employee_license_limit_invalid_context'
        USING ERRCODE='42501';
    END IF;
    IF public.app_is_platform_admin() IS DISTINCT FROM TRUE THEN
      context_business_id := public.app_current_business_id();
      IF public.app_can_manage_employees() IS DISTINCT FROM TRUE
         OR context_business_id IS NULL
         OR (TG_OP IN ('UPDATE','DELETE') AND OLD.business_id IS DISTINCT FROM context_business_id)
         OR (TG_OP <> 'DELETE' AND NEW.business_id IS DISTINCT FROM context_business_id)
         OR (TG_OP <> 'DELETE' AND NOT new_staff_record) THEN
        RAISE EXCEPTION 'employee_license_limit_owner_required'
          USING ERRCODE='42501';
      END IF;
    END IF;
  END IF;

  -- No counter or quota change for an unchanged seat in the same business.
  -- Changing employee <-> supervisor still refreshes the employee-only counter.
  IF (NOT old_staff AND NOT new_staff)
     OR (TG_OP='UPDATE' AND old_staff=new_staff AND old_employee=new_employee
         AND OLD.business_id IS NOT DISTINCT FROM NEW.business_id) THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  -- Match the API's create/reactivate mutex. Sorting also makes a privileged
  -- move between businesses take its locks in a deterministic order.
  FOR target_business_id IN
    SELECT DISTINCT ids.id
    FROM unnest(ARRAY[old_business_id,new_business_id]) AS ids(id)
    WHERE ids.id IS NOT NULL ORDER BY ids.id
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('mattsystem-users:'||target_business_id::text,0));
    -- A foreign-key insert holds KEY SHARE on businesses. NO KEY UPDATE keeps
    -- that compatible while serializing maintenance of this derived counter.
    PERFORM b.id FROM public.businesses b
      WHERE b.id=target_business_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN
      -- The parent row is already gone during an ON DELETE CASCADE.
      IF new_staff AND target_business_id=new_business_id THEN
        RAISE EXCEPTION 'employee_license_limit_business_not_found'
          USING ERRCODE='23503';
      END IF;
      CONTINUE;
    END IF;

    -- This is an AFTER trigger: the current row is already included/excluded.
    -- Separate commands after the lock see the committed preceding writer.
    SELECT COUNT(*)::integer,
           COUNT(*) FILTER (WHERE u.role='employee')::integer
      INTO staff_count,employee_count
    FROM public.app_users u
    WHERE u.business_id=target_business_id AND u.active=TRUE
      AND u.is_platform_admin=FALSE AND u.role IN ('employee','supervisor');

    IF new_staff AND target_business_id=new_business_id
       AND (NOT old_staff OR old_business_id IS DISTINCT FROM new_business_id) THEN
      SELECT l.user_limit INTO staff_limit
      FROM public.app_licenses l
      WHERE l.business_id=target_business_id
        AND lower(btrim(l.system_name))=lower('Mattsystem')
        AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
      ORDER BY l.created_at DESC LIMIT 1;
      -- Preserve the legacy one-seat fallback when no active system license
      -- exists. An explicitly NULL limit on an existing license is unlimited.
      IF NOT FOUND THEN staff_limit := 1; END IF;
      IF staff_limit IS NOT NULL AND staff_count>staff_limit THEN
        RAISE EXCEPTION 'employee_license_limit_reached'
          USING ERRCODE='23514', CONSTRAINT='app_users_employee_license_limit';
      END IF;
    END IF;

    UPDATE public.businesses
      SET active_employee_count=employee_count,updated_at=NOW()
      WHERE id=target_business_id;
  END LOOP;

  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$function$;

-- CREATE OR REPLACE preserves the existing owner. FORCE RLS on businesses
-- requires that owner to retain BYPASSRLS (panaderia_owner on existing installs).
DO $guard$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid='public.maintain_business_employee_license_limit()'::regprocedure
      AND (r.rolbypassrls OR r.rolsuper)
  ) THEN
    RAISE EXCEPTION 'The staff quota trigger requires its existing BYPASSRLS owner';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger t
    WHERE t.tgrelid='public.app_users'::regclass
      AND t.tgfoid='public.maintain_business_employee_license_limit()'::regprocedure
      AND t.tgname='app_users_employee_license_limit' AND NOT t.tgisinternal
  ) THEN
    RAISE EXCEPTION 'The existing app_users staff quota trigger is required';
  END IF;
END;
$guard$;

-- Existing triggers do not need a caller EXECUTE grant at runtime.
REVOKE ALL ON FUNCTION public.maintain_business_employee_license_limit() FROM PUBLIC;

INSERT INTO public.schema_migrations(version)
VALUES('065_employee_license_limit_rls')
ON CONFLICT(version) DO NOTHING;
COMMIT;
