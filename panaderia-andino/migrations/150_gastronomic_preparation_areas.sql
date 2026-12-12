-- Staged schema for gastronomic preparation routing. This migration alone
-- must not change the existing kitchen queue or activate a new license module.
-- A business explicitly configures products before enabling area routing.
ALTER TABLE public.app_products
 ADD COLUMN IF NOT EXISTS preparation_area text NOT NULL DEFAULT 'unassigned'
 CHECK (preparation_area IN ('unassigned','kitchen','bar','dispatch'));

ALTER TABLE public.app_delivery_order_items
 ADD COLUMN IF NOT EXISTS preparation_area text
 CHECK (preparation_area IN ('kitchen','bar','dispatch'));

ALTER TABLE public.app_business_config
 ADD COLUMN IF NOT EXISTS gastronomic_area_routing_enabled boolean NOT NULL DEFAULT false;

-- Existing orders are deliberately left unclassified; never infer an area
-- from a description/category, nor rewrite previously placed orders.
-- New order snapshots are to be written by the authenticated order workflow
-- from the corresponding product configuration, not from public inputs.
INSERT INTO public.schema_migrations(version)
 VALUES('150_gastronomic_preparation_areas') ON CONFLICT DO NOTHING;
