-- 060: cargos adicionales asociados a negocios MATTSYSTEM.
-- Safe to re-run. Charges are visible and writable only by the platform administrator.
BEGIN;
CREATE TABLE IF NOT EXISTS public.app_business_additional_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  concept_key text,
  title varchar(120) NOT NULL,
  amount numeric(14,0) NOT NULL CHECK (amount > 0 AND amount <= 1000000000),
  billing_mode text NOT NULL CHECK (billing_mode IN ('one_time','monthly')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  due_date date,
  paid_at timestamptz,
  created_by uuid NOT NULL,
  paid_by uuid,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_business_additional_charges_business_idx
  ON public.app_business_additional_charges (business_id, created_at DESC);
ALTER TABLE public.app_business_additional_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_business_additional_charges FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mattsystem_business_additional_charges_admin_all
  ON public.app_business_additional_charges;
CREATE POLICY mattsystem_business_additional_charges_admin_all
  ON public.app_business_additional_charges FOR ALL TO PUBLIC
  USING (public.app_is_platform_admin())
  WITH CHECK (public.app_is_platform_admin());
INSERT INTO public.schema_migrations(version)
VALUES ('060_business_additional_charges')
ON CONFLICT (version) DO NOTHING;
COMMIT;
