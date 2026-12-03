-- 029: initialize zero stock for every existing branch/product pair.
-- Legacy business stock is carried only by the main branch; secondary branches start at zero.
BEGIN;

INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock)
SELECT p.business_id,b.id,p.id,
       CASE WHEN b.is_main THEN GREATEST(COALESCE(p.stock,0),0) ELSE 0 END,
       GREATEST(COALESCE(p.min_stock,0),0)
FROM app_products p
JOIN app_branches b ON b.business_id=p.business_id AND b.active=TRUE
ON CONFLICT(business_id,branch_id,product_id) DO NOTHING;

INSERT INTO schema_migrations(version)
VALUES('029_seed_branch_product_inventory')
ON CONFLICT(version) DO NOTHING;

COMMIT;
