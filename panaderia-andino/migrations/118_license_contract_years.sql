-- Preserve existing annual contracts as one-year terms; do not infer prepayment from expiry dates.
ALTER TABLE public.app_licenses
  ADD COLUMN IF NOT EXISTS billing_term_years smallint NOT NULL DEFAULT 1
    CHECK (billing_term_years BETWEEN 1 AND 5 AND (billing_term_years=1 OR billing_cycle IS NOT DISTINCT FROM 'annual'));
COMMENT ON COLUMN public.app_licenses.billing_term_years IS
  'Number of years in the prepaid annual-rate contract. annual_amount remains the discounted rate per year; multiply by billing_term_years for the contracted period.';
INSERT INTO public.schema_migrations(version) VALUES('118_license_contract_years') ON CONFLICT DO NOTHING;
