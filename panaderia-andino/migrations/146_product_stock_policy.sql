-- Additive foundation for product stock policies. Existing products remain tracked.
-- No existing product quantities, prices, licenses or order history are modified.
ALTER TABLE public.app_products
  ADD COLUMN IF NOT EXISTS stock_mode text NOT NULL DEFAULT 'limited' CHECK (stock_mode IN ('limited','unlimited')),
  ADD COLUMN IF NOT EXISTS catalog_available boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS catalog_max_per_order integer CHECK (catalog_max_per_order BETWEEN 1 AND 99);

-- Capture whether stock was actually tracked at sale time. Future reversals must
-- use this snapshot, never the product's current policy.
ALTER TABLE public.app_sale_items
  ADD COLUMN IF NOT EXISTS inventory_tracked boolean NOT NULL DEFAULT true;

-- A pure helper for public availability/quantity checks. 99 is a technical
-- order cap, not a physical stock count. NULL policy or availability fails closed.
CREATE OR REPLACE FUNCTION public.app_product_order_limit(
  stock_policy text, available boolean, physical_qty numeric, max_per_order integer
) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,public AS $f$
 SELECT CASE
  WHEN available IS DISTINCT FROM true OR stock_policy IS NULL OR stock_policy NOT IN ('limited','unlimited')
       OR (max_per_order IS NOT NULL AND max_per_order NOT BETWEEN 1 AND 99) THEN 0
  WHEN stock_policy='unlimited' THEN coalesce(max_per_order,99)
  ELSE least(coalesce(max_per_order,99)::numeric,
      greatest(0::numeric,floor(coalesce(physical_qty,0))))::integer
 END;
$f$;

INSERT INTO public.schema_migrations(version) VALUES('146_product_stock_policy') ON CONFLICT DO NOTHING;
