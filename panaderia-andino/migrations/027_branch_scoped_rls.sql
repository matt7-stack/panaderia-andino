-- 027: enforce tenant RLS on new branch-scoped tables.
BEGIN;

ALTER TABLE app_user_branch_access ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_user_branch_access FORCE ROW LEVEL SECURITY;
ALTER TABLE app_branch_inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_branch_inventory FORCE ROW LEVEL SECURITY;

CREATE POLICY mattsystem_branch_access_tenant_select ON app_user_branch_access
  FOR SELECT USING (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_access_tenant_insert ON app_user_branch_access
  FOR INSERT WITH CHECK (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_access_tenant_update ON app_user_branch_access
  FOR UPDATE USING (app_is_platform_admin() OR business_id=app_current_business_id())
  WITH CHECK (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_access_tenant_delete ON app_user_branch_access
  FOR DELETE USING (app_is_platform_admin() OR business_id=app_current_business_id());

CREATE POLICY mattsystem_branch_inventory_tenant_select ON app_branch_inventory
  FOR SELECT USING (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_inventory_tenant_insert ON app_branch_inventory
  FOR INSERT WITH CHECK (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_inventory_tenant_update ON app_branch_inventory
  FOR UPDATE USING (app_is_platform_admin() OR business_id=app_current_business_id())
  WITH CHECK (app_is_platform_admin() OR business_id=app_current_business_id());
CREATE POLICY mattsystem_branch_inventory_tenant_delete ON app_branch_inventory
  FOR DELETE USING (app_is_platform_admin() OR business_id=app_current_business_id());

INSERT INTO schema_migrations(version)
VALUES('027_branch_scoped_rls')
ON CONFLICT(version) DO NOTHING;

COMMIT;
