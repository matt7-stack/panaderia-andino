-- 033: require branch ownership for operational rows and allow one open cash session per branch.
BEGIN;

ALTER TABLE app_sales ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_purchases ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_inventory_movements ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_cash_sessions ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_cash_movements ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_financial_entries ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE app_production_batches ALTER COLUMN branch_id SET NOT NULL;

DROP INDEX IF EXISTS app_cash_sessions_one_open_per_business;
CREATE UNIQUE INDEX IF NOT EXISTS app_cash_sessions_one_open_per_branch
  ON app_cash_sessions(business_id,branch_id) WHERE status='open';

INSERT INTO schema_migrations(version)
VALUES('033_require_branch_and_cash_per_branch')
ON CONFLICT(version) DO NOTHING;

COMMIT;
