-- 060: only the business owner (role=admin) can create or modify employee and supervisor accounts.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_can_manage_employees()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, app_private
AS $$
  SELECT app_private.tenant_context_is_valid()
    AND EXISTS (
      SELECT 1
      FROM public.app_users actor
      WHERE actor.id = public.app_context_user_id()
        AND actor.active = TRUE
        AND actor.role = 'admin'
        AND actor.is_platform_admin = FALSE
        AND actor.business_id = public.app_current_business_id()
    )
$$;
GRANT EXECUTE ON FUNCTION public.app_can_manage_employees() TO mattsystem_runtime;

DROP POLICY IF EXISTS mattsystem_users_insert ON public.app_users;
CREATE POLICY mattsystem_users_insert ON public.app_users
FOR INSERT
WITH CHECK (
  public.app_is_platform_admin()
  OR (
    public.app_can_manage_employees()
    AND business_id = public.app_current_business_id()
    AND role IN ('employee','supervisor')
    AND is_platform_admin = FALSE
  )
);

DROP POLICY IF EXISTS mattsystem_users_update ON public.app_users;
CREATE POLICY mattsystem_users_update ON public.app_users
FOR UPDATE
USING (
  public.app_is_platform_admin()
  OR (
    public.app_can_manage_employees()
    AND business_id = public.app_current_business_id()
    AND role IN ('employee','supervisor')
    AND is_platform_admin = FALSE
  )
)
WITH CHECK (
  public.app_is_platform_admin()
  OR (
    public.app_can_manage_employees()
    AND business_id = public.app_current_business_id()
    AND role IN ('employee','supervisor')
    AND is_platform_admin = FALSE
  )
);

INSERT INTO public.schema_migrations(version)
VALUES ('060_owner_only_employee_management')
ON CONFLICT (version) DO NOTHING;

COMMIT;
