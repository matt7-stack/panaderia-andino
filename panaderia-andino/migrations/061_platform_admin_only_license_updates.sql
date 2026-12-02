-- 061: remove the legacy tenant license-update policy.
-- Businesses may read their own license, but only platform admins may write licenses.
BEGIN;

DROP POLICY IF EXISTS mattsystem_license_update ON public.app_licenses;

INSERT INTO public.schema_migrations(version)
VALUES ('061_platform_admin_only_license_updates')
ON CONFLICT (version) DO NOTHING;

COMMIT;
