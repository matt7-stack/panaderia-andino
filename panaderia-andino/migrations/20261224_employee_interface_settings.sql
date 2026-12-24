-- Employee presentation policy. This table never grants or changes operational permissions.
-- Apply before publishing the employee interface controls; existing users default to version 3.
BEGIN;

CREATE TABLE IF NOT EXISTS public.app_employee_interface_settings (
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  employee_user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  assigned_version text NOT NULL DEFAULT 'simple' CHECK (assigned_version IN ('simple','intermediate','complete')),
  allow_change boolean NOT NULL DEFAULT false,
  profile text NOT NULL DEFAULT 'auto' CHECK (profile IN ('auto','waiter','cashier','kitchen','dispatch','sales','inventory','services')),
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  updated_by uuid NOT NULL REFERENCES public.app_users(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id,employee_user_id)
);

ALTER TABLE public.app_employee_interface_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_employee_interface_settings FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_employee_interface_settings FROM PUBLIC,mattsystem_app;
GRANT SELECT,INSERT,UPDATE ON public.app_employee_interface_settings TO mattsystem_app;

DROP POLICY IF EXISTS employee_interface_read ON public.app_employee_interface_settings;
CREATE POLICY employee_interface_read ON public.app_employee_interface_settings
FOR SELECT TO mattsystem_app USING (
  business_id=public.app_ctx_business_id() AND NOT public.app_ctx_is_platform_admin()
  AND EXISTS (
    SELECT 1 FROM public.app_users actor
    WHERE actor.id=public.app_ctx_user_id() AND actor.business_id=app_employee_interface_settings.business_id
      AND actor.active AND NOT actor.is_platform_admin
      AND (actor.role='admin' OR (actor.role='employee' AND actor.id=app_employee_interface_settings.employee_user_id))
  )
);

DROP POLICY IF EXISTS employee_interface_insert ON public.app_employee_interface_settings;
CREATE POLICY employee_interface_insert ON public.app_employee_interface_settings
FOR INSERT TO mattsystem_app WITH CHECK (
  business_id=public.app_ctx_business_id() AND updated_by=public.app_ctx_user_id() AND NOT public.app_ctx_is_platform_admin()
  AND EXISTS (
    SELECT 1 FROM public.app_users actor
    WHERE actor.id=public.app_ctx_user_id() AND actor.business_id=app_employee_interface_settings.business_id
      AND actor.role='admin' AND actor.active AND NOT actor.is_platform_admin
  )
  AND EXISTS (
    SELECT 1 FROM public.app_users employee
    WHERE employee.id=app_employee_interface_settings.employee_user_id AND employee.business_id=app_employee_interface_settings.business_id
      AND employee.role='employee' AND NOT employee.is_platform_admin
  )
);

DROP POLICY IF EXISTS employee_interface_update ON public.app_employee_interface_settings;
CREATE POLICY employee_interface_update ON public.app_employee_interface_settings
FOR UPDATE TO mattsystem_app USING (
  business_id=public.app_ctx_business_id() AND NOT public.app_ctx_is_platform_admin()
  AND EXISTS (
    SELECT 1 FROM public.app_users actor
    WHERE actor.id=public.app_ctx_user_id() AND actor.business_id=app_employee_interface_settings.business_id
      AND actor.role='admin' AND actor.active AND NOT actor.is_platform_admin
  )
) WITH CHECK (
  business_id=public.app_ctx_business_id() AND updated_by=public.app_ctx_user_id() AND NOT public.app_ctx_is_platform_admin()
  AND EXISTS (
    SELECT 1 FROM public.app_users actor
    WHERE actor.id=public.app_ctx_user_id() AND actor.business_id=app_employee_interface_settings.business_id
      AND actor.role='admin' AND actor.active AND NOT actor.is_platform_admin
  )
  AND EXISTS (
    SELECT 1 FROM public.app_users employee
    WHERE employee.id=app_employee_interface_settings.employee_user_id AND employee.business_id=app_employee_interface_settings.business_id
      AND employee.role='employee' AND NOT employee.is_platform_admin
  )
);

INSERT INTO public.schema_migrations(version) VALUES ('20261224_employee_interface_settings') ON CONFLICT(version) DO NOTHING;
COMMIT;
