-- 058: allow pending module selections during business onboarding.
-- Pending modules are not contracted or enabled until a license is issued.
BEGIN;

ALTER TABLE public.app_business_addons
  DROP CONSTRAINT IF EXISTS app_business_addons_check;
ALTER TABLE public.app_business_addons
  ADD CONSTRAINT app_business_addons_check
  CHECK (
    (status='active' AND contracted=TRUE AND enabled=TRUE)
    OR (status='suspended' AND contracted=TRUE AND enabled=FALSE)
    OR (status='pending' AND contracted=FALSE AND enabled=FALSE)
    OR (status IN ('not_contracted','cancelled') AND contracted=FALSE AND enabled=FALSE)
  );

ALTER TABLE public.app_business_addons
  DROP CONSTRAINT IF EXISTS app_business_addons_status_check;
ALTER TABLE public.app_business_addons
  ADD CONSTRAINT app_business_addons_status_check
  CHECK (status IN ('pending','not_contracted','active','suspended','cancelled'));

INSERT INTO public.schema_migrations(version)
VALUES ('058_pending_business_module_selections')
ON CONFLICT (version) DO NOTHING;

COMMIT;
