-- Append-only history. A change affects only sales made from that point onward.
CREATE TABLE IF NOT EXISTS public.app_product_commission_rates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 product_id uuid NOT NULL,
 rate numeric(5,2) NOT NULL CHECK(rate BETWEEN 0 AND 100),
 changed_by uuid NOT NULL,
 effective_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS product_commission_history ON public.app_product_commission_rates(business_id,product_id,effective_at DESC,id DESC);
ALTER TABLE public.app_product_commission_rates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_product_commission_rates FROM PUBLIC,mattsystem_app;
GRANT SELECT ON public.app_product_commission_rates TO mattsystem_app;
GRANT INSERT(business_id,product_id,rate,changed_by) ON public.app_product_commission_rates TO mattsystem_app;
DROP POLICY IF EXISTS owner_rates ON public.app_product_commission_rates;
CREATE POLICY owner_rates ON public.app_product_commission_rates FOR SELECT TO mattsystem_app
 USING(public.app_context_is_valid() AND business_id=public.app_context_business_id() AND EXISTS(
 SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=app_product_commission_rates.business_id AND u.active AND u.role='admin'));
DROP POLICY IF EXISTS add_owner_rate ON public.app_product_commission_rates;
CREATE POLICY add_owner_rate ON public.app_product_commission_rates FOR INSERT TO mattsystem_app
 WITH CHECK(public.app_context_is_valid() AND business_id=public.app_context_business_id() AND changed_by=public.app_context_user_id()
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=app_product_commission_rates.business_id AND u.active AND u.role='admin')
 AND EXISTS(SELECT 1 FROM public.app_products p WHERE p.business_id=app_product_commission_rates.business_id AND p.id=app_product_commission_rates.product_id AND p.active));
