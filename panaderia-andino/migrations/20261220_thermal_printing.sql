-- Thermal print layout preferences, disabled commercially until administrator sets the price.
INSERT INTO public.app_module_catalog(module_key,title,description,category,commercial_mode,monthly_price,setup_price,active,implemented,sort_order)
VALUES ('thermal_printing','Impresión térmica','Plantillas y formatos de comprobantes internos de venta y pedido.','operacion','addon',0,0,FALSE,TRUE,162)
ON CONFLICT(module_key) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.app_thermal_print_settings(
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 document_kind text NOT NULL CHECK(document_kind IN ('sale','order')),
 width_mm smallint NOT NULL CHECK(width_mm BETWEEN 48 AND 120),
 margin_mm smallint NOT NULL CHECK(margin_mm BETWEEN 0 AND 10 AND margin_mm*2<width_mm),
 template text NOT NULL CHECK(template IN ('standard','compact','kitchen') AND (document_kind='order' OR template<>'kitchen')),
 destination text NOT NULL DEFAULT '' CHECK(length(destination)<=60),
 updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT NOW(),
 PRIMARY KEY(business_id,document_kind)
);
ALTER TABLE public.app_thermal_print_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_thermal_print_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY ms_thermal_select ON public.app_thermal_print_settings FOR SELECT TO mattsystem_app USING(app_ctx_is_platform_admin() OR (business_id=app_ctx_business_id() AND app_ctx_user_id() IS NOT NULL));
CREATE POLICY ms_thermal_insert ON public.app_thermal_print_settings FOR INSERT TO mattsystem_app WITH CHECK(business_id=app_ctx_business_id() AND updated_by=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
CREATE POLICY ms_thermal_update ON public.app_thermal_print_settings FOR UPDATE TO mattsystem_app USING(business_id=app_ctx_business_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin)) WITH CHECK(business_id=app_ctx_business_id() AND updated_by=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
GRANT SELECT,INSERT,UPDATE ON public.app_thermal_print_settings TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261220_thermal_printing') ON CONFLICT(version) DO NOTHING;
