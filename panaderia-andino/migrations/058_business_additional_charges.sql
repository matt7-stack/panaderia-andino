-- 058: per-business additional commercial charges, separate from licenses and add-ons.
-- Safe to re-run. Does not alter existing license terms or enable modules.
BEGIN;

CREATE TABLE IF NOT EXISTS public.app_business_charges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  concept_key text,
  title varchar(120) NOT NULL,
  description varchar(300) NOT NULL DEFAULT '',
  billing_mode text NOT NULL DEFAULT 'one_time'
    CHECK (billing_mode IN ('one_time','monthly','quote')),
  amount numeric(14,0) NOT NULL DEFAULT 0 CHECK (amount >= 0 AND amount <= 1000000000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','paid','cancelled')),
  due_date date,
  paid_at timestamptz,
  reference varchar(120) NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CONSTRAINT app_business_charges_quote_amount CHECK (billing_mode <> 'quote' OR amount = 0),
  CONSTRAINT app_business_charges_pending_due_date CHECK (status <> 'pending' OR due_date IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS app_business_charges_business_due_idx
  ON public.app_business_charges (business_id, due_date, created_at DESC);
CREATE INDEX IF NOT EXISTS app_business_charges_status_idx
  ON public.app_business_charges (status, due_date)
  WHERE status = 'pending';

ALTER TABLE public.app_business_charges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_business_charges FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mattsystem_business_charges_platform_admin_all
  ON public.app_business_charges;
CREATE POLICY mattsystem_business_charges_platform_admin_all
  ON public.app_business_charges FOR ALL TO PUBLIC
  USING (public.app_is_platform_admin())
  WITH CHECK (public.app_is_platform_admin());

INSERT INTO public.schema_migrations(version)
VALUES ('058_business_additional_charges')
ON CONFLICT (version) DO NOTHING;

COMMIT;
