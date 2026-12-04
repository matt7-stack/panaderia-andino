-- 069: private commercial contracts, with immutable signed records at API level.
BEGIN;
CREATE TABLE IF NOT EXISTS public.app_admin_contracts (
  id uuid PRIMARY KEY,
  category varchar(24) NOT NULL CHECK(category IN ('monthly','annual','permanent','services','development','maintenance','confidentiality','custom')),
  title varchar(180) NOT NULL CHECK(length(trim(title))>0),
  client_name varchar(200) NOT NULL CHECK(length(trim(client_name))>0),
  document jsonb NOT NULL CHECK(jsonb_typeof(document)='object' AND octet_length(document::text)<=100000),
  status varchar(16) NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','signed','archived')),
  signed_on date,
  revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
  created_by uuid NOT NULL,
  updated_by uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT NOW(),
  updated_at timestamptz NOT NULL DEFAULT NOW(),
  CHECK ((status='signed' AND signed_on IS NOT NULL) OR (status<>'signed' AND signed_on IS NULL))
);
CREATE INDEX IF NOT EXISTS app_admin_contracts_updated_idx ON public.app_admin_contracts(updated_at DESC);
ALTER TABLE public.app_admin_contracts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_admin_contracts FORCE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON public.app_admin_contracts TO mattsystem_app;
DO $policies$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='app_admin_contracts' AND policyname='mattsystem_contracts_select') THEN
  CREATE POLICY mattsystem_contracts_select ON public.app_admin_contracts FOR SELECT TO mattsystem_app USING(public.app_is_platform_admin());
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='app_admin_contracts' AND policyname='mattsystem_contracts_insert') THEN
  CREATE POLICY mattsystem_contracts_insert ON public.app_admin_contracts FOR INSERT TO mattsystem_app WITH CHECK(public.app_is_platform_admin() AND status='draft' AND revision=1);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='app_admin_contracts' AND policyname='mattsystem_contracts_update_draft') THEN
  CREATE POLICY mattsystem_contracts_update_draft ON public.app_admin_contracts FOR UPDATE TO mattsystem_app USING(public.app_is_platform_admin() AND status='draft') WITH CHECK(public.app_is_platform_admin());
 END IF;
END $policies$;
INSERT INTO public.schema_migrations(version) VALUES('069_admin_contracts') ON CONFLICT DO NOTHING;
COMMIT;
