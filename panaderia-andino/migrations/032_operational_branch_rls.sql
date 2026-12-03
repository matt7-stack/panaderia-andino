-- 032: apply branch membership RLS to every operational transaction and its items.
BEGIN;

CREATE OR REPLACE FUNCTION public.app_user_can_view_branch(p_business_id UUID,p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path TO pg_catalog,public,app_private
AS $function$
  SELECT COALESCE(public.app_is_platform_admin(),FALSE)
    OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=p_business_id AND u.role='admin' AND u.active=TRUE)
    OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=p_business_id AND a.branch_id=p_branch_id AND a.user_id=public.app_context_user_id() AND a.can_view=TRUE)
$function$;

CREATE OR REPLACE FUNCTION public.app_user_can_operate_branch(p_business_id UUID,p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path TO pg_catalog,public,app_private
AS $function$
  SELECT COALESCE(public.app_is_platform_admin(),FALSE)
    OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=p_business_id AND u.role='admin' AND u.active=TRUE)
    OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=p_business_id AND a.branch_id=p_branch_id AND a.user_id=public.app_context_user_id() AND a.can_operate=TRUE)
$function$;

REVOKE ALL ON FUNCTION public.app_user_can_view_branch(UUID,UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_user_can_operate_branch(UUID,UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_user_can_view_branch(UUID,UUID) TO mattsystem_app;
GRANT EXECUTE ON FUNCTION public.app_user_can_operate_branch(UUID,UUID) TO mattsystem_app;

CREATE POLICY mattsystem_branch_scope_select ON app_sales AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_sales AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_sales AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_sales AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_purchases AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_purchases AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_purchases AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_purchases AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_inventory_movements AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_inventory_movements AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_inventory_movements AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_inventory_movements AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_cash_sessions AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_cash_sessions AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_cash_sessions AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_cash_sessions AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_cash_movements AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_cash_movements AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_cash_movements AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_cash_movements AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_financial_entries AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_financial_entries AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_financial_entries AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_financial_entries AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_production_batches AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_production_batches AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_production_batches AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_production_batches AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_delivery_orders AS RESTRICTIVE FOR SELECT USING (public.app_user_can_view_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_delivery_orders AS RESTRICTIVE FOR INSERT WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_update ON app_delivery_orders AS RESTRICTIVE FOR UPDATE USING (public.app_user_can_operate_branch(business_id,branch_id)) WITH CHECK (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_delivery_orders AS RESTRICTIVE FOR DELETE USING (public.app_user_can_operate_branch(business_id,branch_id));
CREATE POLICY mattsystem_branch_scope_select ON app_sale_items AS RESTRICTIVE FOR SELECT USING (EXISTS(SELECT 1 FROM app_sales p WHERE p.business_id=app_sale_items.business_id AND p.id=app_sale_items.sale_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_sale_items AS RESTRICTIVE FOR INSERT WITH CHECK (EXISTS(SELECT 1 FROM app_sales p WHERE p.business_id=app_sale_items.business_id AND p.id=app_sale_items.sale_id));
CREATE POLICY mattsystem_branch_scope_update ON app_sale_items AS RESTRICTIVE FOR UPDATE USING (EXISTS(SELECT 1 FROM app_sales p WHERE p.business_id=app_sale_items.business_id AND p.id=app_sale_items.sale_id)) WITH CHECK (EXISTS(SELECT 1 FROM app_sales p WHERE p.business_id=app_sale_items.business_id AND p.id=app_sale_items.sale_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_sale_items AS RESTRICTIVE FOR DELETE USING (EXISTS(SELECT 1 FROM app_sales p WHERE p.business_id=app_sale_items.business_id AND p.id=app_sale_items.sale_id));
CREATE POLICY mattsystem_branch_scope_select ON app_purchase_items AS RESTRICTIVE FOR SELECT USING (EXISTS(SELECT 1 FROM app_purchases p WHERE p.business_id=app_purchase_items.business_id AND p.id=app_purchase_items.purchase_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_purchase_items AS RESTRICTIVE FOR INSERT WITH CHECK (EXISTS(SELECT 1 FROM app_purchases p WHERE p.business_id=app_purchase_items.business_id AND p.id=app_purchase_items.purchase_id));
CREATE POLICY mattsystem_branch_scope_update ON app_purchase_items AS RESTRICTIVE FOR UPDATE USING (EXISTS(SELECT 1 FROM app_purchases p WHERE p.business_id=app_purchase_items.business_id AND p.id=app_purchase_items.purchase_id)) WITH CHECK (EXISTS(SELECT 1 FROM app_purchases p WHERE p.business_id=app_purchase_items.business_id AND p.id=app_purchase_items.purchase_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_purchase_items AS RESTRICTIVE FOR DELETE USING (EXISTS(SELECT 1 FROM app_purchases p WHERE p.business_id=app_purchase_items.business_id AND p.id=app_purchase_items.purchase_id));
CREATE POLICY mattsystem_branch_scope_select ON app_delivery_order_items AS RESTRICTIVE FOR SELECT USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_order_items.business_id AND p.id=app_delivery_order_items.order_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_delivery_order_items AS RESTRICTIVE FOR INSERT WITH CHECK (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_order_items.business_id AND p.id=app_delivery_order_items.order_id));
CREATE POLICY mattsystem_branch_scope_update ON app_delivery_order_items AS RESTRICTIVE FOR UPDATE USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_order_items.business_id AND p.id=app_delivery_order_items.order_id)) WITH CHECK (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_order_items.business_id AND p.id=app_delivery_order_items.order_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_delivery_order_items AS RESTRICTIVE FOR DELETE USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_order_items.business_id AND p.id=app_delivery_order_items.order_id));
CREATE POLICY mattsystem_branch_scope_select ON app_delivery_events AS RESTRICTIVE FOR SELECT USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_events.business_id AND p.id=app_delivery_events.order_id));
CREATE POLICY mattsystem_branch_scope_insert ON app_delivery_events AS RESTRICTIVE FOR INSERT WITH CHECK (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_events.business_id AND p.id=app_delivery_events.order_id));
CREATE POLICY mattsystem_branch_scope_update ON app_delivery_events AS RESTRICTIVE FOR UPDATE USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_events.business_id AND p.id=app_delivery_events.order_id)) WITH CHECK (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_events.business_id AND p.id=app_delivery_events.order_id));
CREATE POLICY mattsystem_branch_scope_delete ON app_delivery_events AS RESTRICTIVE FOR DELETE USING (EXISTS(SELECT 1 FROM app_delivery_orders p WHERE p.business_id=app_delivery_events.business_id AND p.id=app_delivery_events.order_id));

INSERT INTO schema_migrations(version)
VALUES('032_operational_branch_rls')
ON CONFLICT(version) DO NOTHING;

COMMIT;
