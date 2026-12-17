-- MATTSYSTEM: control de cobros manuales y anulaciones.
ALTER TABLE public.app_license_payments
  ADD COLUMN IF NOT EXISTS payment_after uuid,
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid,
  ADD COLUMN IF NOT EXISTS void_reason text;
-- Un solo cobro manual puede partir de la misma versión del historial.
CREATE UNIQUE INDEX IF NOT EXISTS app_license_payment_after_uq
  ON public.app_license_payments (license_id,payment_after);
CREATE INDEX IF NOT EXISTS app_license_payment_recent_idx
  ON public.app_license_payments (license_id,paid_at DESC,id DESC);
