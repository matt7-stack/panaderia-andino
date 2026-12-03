-- 031: enforce branch membership in PostgreSQL RLS, not only in API filters.
BEGIN;

DROP POLICY IF EXISTS mattsystem_branch_access_tenant_select ON app_user_branch_access;
DROP POLICY IF EXISTS mattsystem_branch_access_tenant_insert ON app_user_branch_access;
DROP POLICY IF EXISTS mattsystem_branch_access_tenant_update ON app_user_branch_access;
DROP POLICY IF EXISTS mattsystem_branch_access_tenant_delete ON app_user_branch_access;
DROP POLICY IF EXISTS mattsystem_branch_inventory_tenant_select ON app_branch_inventory;
DROP POLICY IF EXISTS mattsystem_branch_inventory_tenant_insert ON app_branch_inventory;
DROP POLICY IF EXISTS mattsystem_branch_inventory_tenant_update ON app_branch_inventory;
DROP POLICY IF EXISTS mattsystem_branch_inventory_tenant_delete ON app_branch_inventory;

CREATE POLICY mattsystem_branch_access_select ON app_user_branch_access
  FOR SELECT USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND (
      user_id=app_context_user_id()
      OR EXISTS(SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_user_branch_access.business_id AND u.role='admin')
    ))
  );
CREATE POLICY mattsystem_branch_access_insert ON app_user_branch_access
  FOR INSERT WITH CHECK (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_user_branch_access.business_id AND u.role='admin'
    ))
  );
CREATE POLICY mattsystem_branch_access_update ON app_user_branch_access
  FOR UPDATE USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_user_branch_access.business_id AND u.role='admin'
    ))
  ) WITH CHECK (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_user_branch_access.business_id AND u.role='admin'
    ))
  );
CREATE POLICY mattsystem_branch_access_delete ON app_user_branch_access
  FOR DELETE USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_user_branch_access.business_id AND u.role='admin'
    ))
  );

CREATE POLICY mattsystem_branch_inventory_select ON app_branch_inventory
  FOR SELECT USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND (
      EXISTS(SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_branch_inventory.business_id AND u.role='admin')
      OR EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.business_id=app_branch_inventory.business_id AND a.branch_id=app_branch_inventory.branch_id AND a.user_id=app_context_user_id() AND a.can_view=TRUE)
    ))
  );
CREATE POLICY mattsystem_branch_inventory_insert ON app_branch_inventory
  FOR INSERT WITH CHECK (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND (
      EXISTS(SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_branch_inventory.business_id AND u.role='admin')
      OR EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.business_id=app_branch_inventory.business_id AND a.branch_id=app_branch_inventory.branch_id AND a.user_id=app_context_user_id() AND a.can_operate=TRUE)
    ))
  );
CREATE POLICY mattsystem_branch_inventory_update ON app_branch_inventory
  FOR UPDATE USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND (
      EXISTS(SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_branch_inventory.business_id AND u.role='admin')
      OR EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.business_id=app_branch_inventory.business_id AND a.branch_id=app_branch_inventory.branch_id AND a.user_id=app_context_user_id() AND a.can_operate=TRUE)
    ))
  ) WITH CHECK (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND (
      EXISTS(SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_branch_inventory.business_id AND u.role='admin')
      OR EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.business_id=app_branch_inventory.business_id AND a.branch_id=app_branch_inventory.branch_id AND a.user_id=app_context_user_id() AND a.can_operate=TRUE)
    ))
  );
CREATE POLICY mattsystem_branch_inventory_delete ON app_branch_inventory
  FOR DELETE USING (
    app_is_platform_admin()
    OR (business_id=app_current_business_id() AND EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=app_context_user_id() AND u.business_id=app_branch_inventory.business_id AND u.role='admin'
    ))
  );

INSERT INTO schema_migrations(version)
VALUES('031_branch_membership_rls')
ON CONFLICT(version) DO NOTHING;

COMMIT;
