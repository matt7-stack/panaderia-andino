-- Trial-only catalog access. No paid addon records, billing or automatic contracts are created.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN
  RAISE EXCEPTION 'Catalog trial migration requires the trusted migration owner';
 END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_catalog_intake_entitled(bid uuid,system_name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT EXISTS(
 SELECT 1 FROM public.businesses b
 JOIN public.app_business_config c ON c.business_id=b.id
 JOIN public.app_module_catalog m ON m.module_key='delivery'
 WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 AND c.modules ?& ARRAY['products','delivery','sales','inventory','cash']
 AND m.active AND m.implemented AND m.commercial_mode='addon'
 AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim($2)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
   AND l.modules ?& ARRAY['products','delivery','sales','inventory','cash']
   AND (l.is_trial IS TRUE OR EXISTS(SELECT 1 FROM public.app_business_addons a WHERE a.business_id=b.id AND a.module_key='delivery' AND a.contracted AND a.enabled AND a.status='active')))
 AND EXISTS(SELECT 1 FROM public.app_branches br WHERE br.business_id=b.id AND br.is_main AND br.active)
 AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 )
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_intake_entitled(uuid,text) FROM PUBLIC,mattsystem_app;
