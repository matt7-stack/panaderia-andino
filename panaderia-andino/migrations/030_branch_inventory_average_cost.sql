-- 030: preserve branch-specific average cost for accurate profit reporting.
BEGIN;

ALTER TABLE app_branch_inventory
  ADD COLUMN IF NOT EXISTS average_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK(average_cost>=0);

UPDATE app_branch_inventory i
SET average_cost=GREATEST(COALESCE(p.cost_price,0),0)
FROM app_products p
WHERE p.business_id=i.business_id AND p.id=i.product_id AND i.average_cost=0;

INSERT INTO schema_migrations(version)
VALUES('030_branch_inventory_average_cost')
ON CONFLICT(version) DO NOTHING;

COMMIT;
