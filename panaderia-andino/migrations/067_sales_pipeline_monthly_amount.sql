-- 067: monthly recurring estimate for commercial opportunities.
-- Existing opportunities retain their original estimated_value and an unknown monthly amount.
BEGIN;
ALTER TABLE public.app_sales_pipeline
  ADD COLUMN IF NOT EXISTS estimated_monthly_amount numeric(14,0)
    CHECK (estimated_monthly_amount >= 0 AND estimated_monthly_amount <= 1000000000000);
INSERT INTO public.schema_migrations(version)
VALUES ('067_sales_pipeline_monthly_amount') ON CONFLICT (version) DO NOTHING;
COMMIT;
