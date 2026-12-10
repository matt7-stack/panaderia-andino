-- Expose only a schema fingerprint, not the private schema or any business data.
CREATE OR REPLACE FUNCTION public.app_operational_backup_fingerprint()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, app_private AS $f$
 SELECT encode(public.digest(convert_to(app_private.operational_backup_schema()::text,'UTF8'),'sha256'::text),'hex')
$f$;
REVOKE ALL ON FUNCTION public.app_operational_backup_fingerprint() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_operational_backup_fingerprint() TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('114_backup_schema_preflight') ON CONFLICT DO NOTHING;
