-- Scheduled satisfaction surveys; tenant-scoped and one response per account.
INSERT INTO public.app_module_catalog(module_key,title,description,category,commercial_mode,monthly_price,setup_price,active,implemented,sort_order)
VALUES ('satisfaction_surveys','Encuestas de satisfacción','Encuestas programadas de MATTSYSTEM para cuentas del negocio.','operacion','addon',0,0,FALSE,TRUE,161)
ON CONFLICT(module_key) DO NOTHING;
CREATE TABLE IF NOT EXISTS public.app_satisfaction_campaigns (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 100),
 question text NOT NULL CHECK(length(btrim(question)) BETWEEN 1 AND 240),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at>starts_at),
 cancelled boolean NOT NULL DEFAULT FALSE,
 created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT NOW(),
 UNIQUE(id,business_id),
 UNIQUE(business_id,request_id)
);
CREATE TABLE IF NOT EXISTS public.app_satisfaction_responses (
 campaign_id uuid NOT NULL,
 business_id uuid NOT NULL,
 user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
 rating smallint NOT NULL CHECK(rating BETWEEN 1 AND 5),
 comment text NOT NULL DEFAULT '' CHECK(length(comment)<=500),
 answered_at timestamptz NOT NULL DEFAULT NOW(),
 PRIMARY KEY(campaign_id,user_id),
 FOREIGN KEY(campaign_id,business_id) REFERENCES public.app_satisfaction_campaigns(id,business_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS ms_satisfaction_campaign_business ON public.app_satisfaction_campaigns(business_id,starts_at,ends_at) WHERE cancelled=FALSE;
ALTER TABLE public.app_satisfaction_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_satisfaction_campaigns FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_satisfaction_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_satisfaction_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY ms_satisfaction_campaign_read ON public.app_satisfaction_campaigns FOR SELECT TO mattsystem_app USING (app_ctx_is_platform_admin() OR (business_id=app_ctx_business_id() AND app_ctx_user_id() IS NOT NULL));
CREATE POLICY ms_satisfaction_campaign_create ON public.app_satisfaction_campaigns FOR INSERT TO mattsystem_app WITH CHECK (app_ctx_is_platform_admin());
CREATE POLICY ms_satisfaction_campaign_cancel ON public.app_satisfaction_campaigns FOR UPDATE TO mattsystem_app USING (app_ctx_is_platform_admin()) WITH CHECK (app_ctx_is_platform_admin());
CREATE POLICY ms_satisfaction_response_read ON public.app_satisfaction_responses FOR SELECT TO mattsystem_app USING (app_ctx_is_platform_admin() OR (business_id=app_ctx_business_id() AND user_id=app_ctx_user_id()));
CREATE POLICY ms_satisfaction_response_insert ON public.app_satisfaction_responses FOR INSERT TO mattsystem_app WITH CHECK (business_id=app_ctx_business_id() AND user_id=app_ctx_user_id() AND NOT app_ctx_is_platform_admin());
GRANT SELECT,INSERT,UPDATE ON public.app_satisfaction_campaigns TO mattsystem_app;
GRANT SELECT,INSERT ON public.app_satisfaction_responses TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261220_satisfaction_surveys') ON CONFLICT(version) DO NOTHING;
