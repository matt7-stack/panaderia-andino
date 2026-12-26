BEGIN;
-- Replacing operational rows during an authorized restore must retain the
-- original receipt numbers. Evaluate the existing SECURITY INVOKER guard in
-- the trigger WHEN (before entering the SECURITY DEFINER number allocator),
-- not inside the elevated allocator. Normal inserts still allocate numbers;
-- counters remain monotonic and are never rewound by a restore.
CREATE OR REPLACE TRIGGER app_assign_daily_order_number
 BEFORE INSERT ON public.app_delivery_orders FOR EACH ROW
 WHEN (NOT public.app_is_operational_restore(NEW.business_id))
 EXECUTE FUNCTION public.app_assign_daily_order_number();

INSERT INTO public.schema_migrations(version)
VALUES ('20261226_preserve_daily_order_numbers_on_restore') ON CONFLICT DO NOTHING;
COMMIT;
