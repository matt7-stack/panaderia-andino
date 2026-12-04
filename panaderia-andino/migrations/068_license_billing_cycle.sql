-- Preserve legacy contracts; explicit billing cycle for newly contracted licenses.
ALTER TABLE public.app_licenses ADD COLUMN IF NOT EXISTS billing_cycle text CHECK (billing_cycle IN ('monthly','annual','permanent'));
ALTER TABLE public.app_licenses ADD COLUMN IF NOT EXISTS annual_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (annual_amount >= 0);
INSERT INTO public.schema_migrations(version) VALUES('068_license_billing_cycle') ON CONFLICT DO NOTHING;
