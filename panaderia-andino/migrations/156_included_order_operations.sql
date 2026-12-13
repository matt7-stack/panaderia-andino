-- Include order operations in the existing three core plans, without changing
-- contract prices, payments, dates, limits, optional modules or historical addons.
-- Keep the existing module key: delivery includes cashier orders, kitchen and dispatch.
-- Activation of the public catalog remains a separate owner decision.
UPDATE public.app_module_catalog
SET commercial_mode='core',monthly_price=0,setup_price=0,
    description='Pedidos online y presenciales, cocina para rubros gastronómicos y entregas con GPS. Incluido desde Básico.',
    updated_at=now()
WHERE module_key='delivery' AND active AND implemented;

UPDATE public.app_license_plan_settings
SET modules=CASE WHEN modules ? 'delivery' THEN modules ELSE modules||'["delivery"]'::jsonb END,
    module_prices=jsonb_set(coalesce(module_prices,'{}'::jsonb),'{delivery}','{"setup":0,"monthly":0}'::jsonb,true),
    updated_at=now()
WHERE plan_key IN ('basic','professional','enterprise')
  AND modules ?& ARRAY['products','sales','inventory','cash'];

-- Grant the included capability to existing valid standard licenses and their
-- matching configured businesses, including existing trials. Leave expired,
-- suspended and pending licenses, commercial records and user permissions intact.
WITH eligible AS (
 SELECT l.id,l.business_id
 FROM public.app_licenses l
 JOIN public.app_business_config c ON c.business_id=l.business_id
 JOIN public.businesses b ON b.id=l.business_id AND b.active
 WHERE l.plan IN ('basic','professional','enterprise') AND l.status='active'
 AND lower(btrim(l.system_name))='mattsystem'
 AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
 AND l.modules ?& ARRAY['products','sales','inventory','cash']
 AND c.modules ?& ARRAY['products','sales','inventory','cash']
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
), upgraded AS (
 UPDATE public.app_licenses l SET modules=l.modules||'["delivery"]'::jsonb,updated_at=now()
 FROM eligible e WHERE l.id=e.id AND NOT(l.modules ? 'delivery')
 RETURNING l.id
)
UPDATE public.app_business_config c
 SET modules=c.modules||'["delivery"]'::jsonb,updated_at=now()
 WHERE NOT(c.modules ? 'delivery') AND EXISTS(SELECT 1 FROM eligible e WHERE e.business_id=c.business_id);

-- The core entitlement is governed by active license, configured modules and
-- branch/maintenance restrictions. Existing user-level permissions still apply.
CREATE OR REPLACE FUNCTION public.app_catalog_intake_entitled(bid uuid, system_name text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
 SELECT EXISTS(
 SELECT 1 FROM public.businesses b
 JOIN public.app_business_config c ON c.business_id=b.id
 JOIN public.app_module_catalog m ON m.module_key='delivery'
 WHERE b.id=bid AND b.active
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 AND c.modules ?& ARRAY['products','delivery','sales','inventory','cash']
 AND m.active AND m.implemented AND m.commercial_mode='core'
 AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim($2)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
   AND l.modules ?& ARRAY['products','delivery','sales','inventory','cash'])
 AND EXISTS(SELECT 1 FROM public.app_branches br WHERE br.business_id=b.id AND br.is_main AND br.active)
 AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 )
$function$;

INSERT INTO public.schema_migrations(version) VALUES('156_included_order_operations') ON CONFLICT DO NOTHING;
