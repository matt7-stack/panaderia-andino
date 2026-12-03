-- 026: branch-scoped operational data and per-branch inventory.
-- Additive and reversible in shape: existing transactions are assigned to the main branch.
BEGIN;

CREATE TABLE IF NOT EXISTS app_user_branch_access (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  branch_id UUID NOT NULL,
  can_view BOOLEAN NOT NULL DEFAULT TRUE,
  can_operate BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT app_user_branch_access_business_branch_fk
    FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT,
  CONSTRAINT app_user_branch_access_business_user_branch_key UNIQUE(business_id,user_id,branch_id)
);
CREATE INDEX IF NOT EXISTS app_user_branch_access_user_idx
  ON app_user_branch_access(business_id,user_id,can_view);

CREATE TABLE IF NOT EXISTS app_branch_inventory (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id UUID NOT NULL,
  product_id UUID NOT NULL,
  stock NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK(stock>=0),
  min_stock NUMERIC(14,3) NOT NULL DEFAULT 0 CHECK(min_stock>=0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(business_id,branch_id,product_id),
  CONSTRAINT app_branch_inventory_branch_fk
    FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT,
  CONSTRAINT app_branch_inventory_product_fk
    FOREIGN KEY(business_id,product_id) REFERENCES app_products(business_id,id) ON DELETE RESTRICT
);

ALTER TABLE app_sales ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_purchases ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_inventory_movements ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_cash_sessions ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_cash_movements ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_financial_entries ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE app_production_batches ADD COLUMN IF NOT EXISTS branch_id UUID;

-- Historical activity is retained and assigned to the existing main branch.
UPDATE app_sales s SET branch_id=b.id
FROM app_branches b WHERE b.business_id=s.business_id AND b.is_main=TRUE AND s.branch_id IS NULL;
UPDATE app_purchases p SET branch_id=b.id
FROM app_branches b WHERE b.business_id=p.business_id AND b.is_main=TRUE AND p.branch_id IS NULL;
UPDATE app_inventory_movements m SET branch_id=b.id
FROM app_branches b WHERE b.business_id=m.business_id AND b.is_main=TRUE AND m.branch_id IS NULL;
UPDATE app_cash_sessions c SET branch_id=b.id
FROM app_branches b WHERE b.business_id=c.business_id AND b.is_main=TRUE AND c.branch_id IS NULL;
UPDATE app_cash_movements m SET branch_id=c.branch_id
FROM app_cash_sessions c WHERE c.business_id=m.business_id AND c.id=m.cash_session_id AND m.branch_id IS NULL;
UPDATE app_financial_entries e SET branch_id=b.id
FROM app_branches b WHERE b.business_id=e.business_id AND b.is_main=TRUE AND e.branch_id IS NULL;
UPDATE app_production_batches p SET branch_id=b.id
FROM app_branches b WHERE b.business_id=p.business_id AND b.is_main=TRUE AND p.branch_id IS NULL;

-- Seed branch stock from the legacy business-wide stock only once per product/main branch.
INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock)
SELECT p.business_id,b.id,p.id,GREATEST(COALESCE(p.stock,0),0),GREATEST(COALESCE(p.min_stock,0),0)
FROM app_products p
JOIN app_branches b ON b.business_id=p.business_id AND b.is_main=TRUE
ON CONFLICT(business_id,branch_id,product_id) DO NOTHING;

CREATE INDEX IF NOT EXISTS app_sales_business_branch_created_idx ON app_sales(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_purchases_business_branch_created_idx ON app_purchases(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_inventory_movements_business_branch_created_idx ON app_inventory_movements(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_cash_sessions_business_branch_opened_idx ON app_cash_sessions(business_id,branch_id,opened_at DESC);
CREATE INDEX IF NOT EXISTS app_cash_movements_business_branch_created_idx ON app_cash_movements(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_financial_entries_business_branch_created_idx ON app_financial_entries(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_production_batches_business_branch_created_idx ON app_production_batches(business_id,branch_id,created_at DESC);

ALTER TABLE app_sales ADD CONSTRAINT app_sales_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_purchases ADD CONSTRAINT app_purchases_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_inventory_movements ADD CONSTRAINT app_inventory_movements_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_cash_sessions ADD CONSTRAINT app_cash_sessions_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_cash_movements ADD CONSTRAINT app_cash_movements_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_financial_entries ADD CONSTRAINT app_financial_entries_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;
ALTER TABLE app_production_batches ADD CONSTRAINT app_production_batches_business_branch_fk
  FOREIGN KEY(business_id,branch_id) REFERENCES app_branches(business_id,id) ON DELETE RESTRICT;

-- Backfill a branch access row for existing non-owner users on the main branch.
INSERT INTO app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate)
SELECT u.business_id,u.id,b.id,TRUE,TRUE
FROM app_users u
JOIN app_branches b ON b.business_id=u.business_id AND b.is_main=TRUE AND b.active=TRUE
WHERE u.business_id IS NOT NULL AND u.role<>'admin'
ON CONFLICT(business_id,user_id,branch_id) DO NOTHING;

INSERT INTO schema_migrations(version)
VALUES('026_branch_scoped_operations')
ON CONFLICT(version) DO NOTHING;

COMMIT;
