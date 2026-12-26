-- The unscoped catalog entitlement helper is private. Internal orders need a
-- tenant-scoped entry point that works under the restricted application role.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_catalog_internal_intake_entitled(bid uuid, sys text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog','public'
AS $guard$
 SELECT CASE WHEN public.app_context_is_valid() IS TRUE
   AND public.app_context_is_platform_admin() IS FALSE
   AND public.app_context_business_id()=bid
   AND EXISTS(SELECT 1 FROM public.app_users u
     WHERE u.id=public.app_context_user_id() AND u.business_id=bid
     AND u.active AND NOT u.is_platform_admin)
 THEN public.app_catalog_intake_entitled(bid,sys) IS TRUE
 ELSE FALSE END
$guard$;

REVOKE ALL ON FUNCTION public.app_catalog_internal_intake_entitled(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_internal_intake_entitled(uuid,text) TO mattsystem_app,panaderia_owner;

INSERT INTO public.schema_migrations(version) VALUES ('20261225_internal_catalog_intake_entitlement') ON CONFLICT(version) DO NOTHING;
COMMIT;
