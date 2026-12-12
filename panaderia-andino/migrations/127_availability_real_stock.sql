-- Real availability uses the same branch inventory as sales and the public catalog.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.app_availability_stock(bid uuid,sys text,pid uuid DEFAULT NULL,new_qty numeric DEFAULT NULL,expected_qty numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE actor public.app_users%ROWTYPE; br uuid; br_name text; manage boolean; old_qty numeric; avg_cost numeric; product_row public.app_products%ROWTYPE; result jsonb;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND public.app_context_user_id() IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF NOT FOUND OR NOT (actor.role='admin' OR coalesce(actor.permissions @> '{"products.view":true}'::jsonb,false) OR coalesce(actor.permissions @> '{"products.manage":true}'::jsonb,false)) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF NOT EXISTS(SELECT 1 FROM public.businesses b JOIN public.app_business_config c ON c.business_id=b.id
 JOIN LATERAL (SELECT l.modules FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim(sys)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) ORDER BY l.created_at DESC,l.id DESC LIMIT 1) lic ON true
 WHERE b.id=bid AND b.active AND c.modules ? 'products' AND lic.modules ? 'products'
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
 THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF EXISTS(SELECT 1 FROM public.app_platform_maintenance m WHERE m.id=1 AND m.enabled AND (m.starts_at IS NULL OR m.starts_at<=now()) AND (m.ends_at IS NULL OR m.ends_at>now())) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 SELECT b.id,b.name INTO br,br_name FROM public.app_branches b WHERE b.business_id=bid AND b.is_main AND b.active ORDER BY b.id LIMIT 1;
 IF br IS NULL OR public.app_user_can_view_branch(bid,br) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 manage:=(actor.role='admin' OR coalesce(actor.permissions @> '{"products.manage":true}'::jsonb,false)) AND public.app_user_can_operate_branch(bid,br) IS TRUE;
 IF pid IS NULL AND new_qty IS NULL AND expected_qty IS NULL THEN
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'stock',coalesce(i.stock,0)) ORDER BY p.id),'[]'::jsonb) INTO result
  FROM public.app_products p LEFT JOIN public.app_branch_inventory i ON i.business_id=bid AND i.branch_id=br AND i.product_id=p.id WHERE p.business_id=bid AND p.active;
  RETURN jsonb_build_object('products',result,'branchName',br_name,'canManage',manage);
 END IF;
 IF NOT manage THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF pid IS NULL OR new_qty IS NULL OR expected_qty IS NULL OR new_qty NOT BETWEEN 0 AND 99999999.999 OR expected_qty NOT BETWEEN 0 AND 99999999999.999 OR trunc(new_qty,3)<>new_qty OR trunc(expected_qty,3)<>expected_qty THEN RETURN jsonb_build_object('error','invalid'); END IF;
 SELECT * INTO product_row FROM public.app_products p WHERE p.id=pid AND p.business_id=bid AND p.active FOR SHARE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 INSERT INTO public.app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) VALUES(bid,br,pid,0,product_row.min_stock,greatest(coalesce(product_row.cost_price,0),0)) ON CONFLICT(business_id,branch_id,product_id) DO NOTHING;
 SELECT i.stock,i.average_cost INTO old_qty,avg_cost FROM public.app_branch_inventory i WHERE i.business_id=bid AND i.branch_id=br AND i.product_id=pid FOR UPDATE;
 IF old_qty IS DISTINCT FROM expected_qty THEN RETURN jsonb_build_object('error','conflict','stock',old_qty); END IF;
 IF old_qty=new_qty THEN RETURN jsonb_build_object('stock',old_qty,'duplicate',true); END IF;
 UPDATE public.app_branch_inventory i SET stock=new_qty,updated_at=now() WHERE i.business_id=bid AND i.branch_id=br AND i.product_id=pid;
 INSERT INTO public.app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,notes,actor_user_id)
 VALUES(bid,br,pid,'adjustment',abs(new_qty-old_qty),coalesce(avg_cost,0),'Disponibilidad','Ajuste de existencias desde Disponibilidad',actor.id);
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(bid,actor.id,'availability.stock_adjusted','product',pid::text,jsonb_build_object('branchId',br,'before',old_qty,'after',new_qty));
 RETURN jsonb_build_object('stock',new_qty,'duplicate',false);
END $f$;
REVOKE ALL ON FUNCTION public.app_availability_stock(uuid,text,uuid,numeric,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_availability_stock(uuid,text,uuid,numeric,numeric) TO mattsystem_app;
-- Old shared links must also use real stock; no private quantities are exposed.
CREATE OR REPLACE FUNCTION public.app_catalog_legacy_stock(bid uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT CASE WHEN public.app_catalog_legacy_allowed(bid) IS TRUE THEN coalesce((
 SELECT jsonb_agg(p.id::text) FROM public.app_products p JOIN public.app_branches b ON b.business_id=p.business_id AND b.active AND b.is_main
 JOIN public.app_branch_inventory i ON i.business_id=p.business_id AND i.branch_id=b.id AND i.product_id=p.id
 WHERE p.business_id=bid AND p.active AND i.stock>0 AND EXISTS(SELECT 1 FROM public.app_state st CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'products')='array' THEN st.data->'products' ELSE '[]'::jsonb END) v WHERE st.business_id=bid AND v->>'id'=p.id::text AND coalesce(v->>'active','true')<>'false')
 ),'[]'::jsonb) ELSE '[]'::jsonb END
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_legacy_stock(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_legacy_stock(uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('127_availability_real_stock') ON CONFLICT DO NOTHING;
