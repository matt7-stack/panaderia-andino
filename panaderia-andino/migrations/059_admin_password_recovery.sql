-- 059: recuperación de contraseña de administrador mediante token de un solo uso.
BEGIN;
CREATE TABLE IF NOT EXISTS public.app_password_resets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS app_password_resets_user_created_idx
  ON public.app_password_resets(user_id, created_at DESC);
ALTER TABLE public.app_password_resets ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_password_resets_recovery ON public.app_password_resets;
CREATE POLICY app_password_resets_recovery ON public.app_password_resets
  FOR ALL TO mattsystem_app
  USING (app_private.tenant_context_is_valid()
    AND current_setting('app.bootstrap_mode', true) = 'true')
  WITH CHECK (app_private.tenant_context_is_valid()
    AND current_setting('app.bootstrap_mode', true) = 'true');
DROP POLICY IF EXISTS app_users_auth_recovery_update ON public.app_users;
CREATE POLICY app_users_auth_recovery_update ON public.app_users
  FOR UPDATE TO mattsystem_app
  USING (
    app_private.tenant_context_is_valid()
    AND current_setting('app.bootstrap_mode', true) = 'true'
    AND current_setting('app.is_platform_admin', true) = 'true'
    AND id = NULLIF(current_setting('app.user_id', true), '')::uuid
    AND is_platform_admin = true AND role = 'admin' AND active = true
  )
  WITH CHECK (
    app_private.tenant_context_is_valid()
    AND current_setting('app.bootstrap_mode', true) = 'true'
    AND current_setting('app.is_platform_admin', true) = 'true'
    AND id = NULLIF(current_setting('app.user_id', true), '')::uuid
    AND is_platform_admin = true AND role = 'admin' AND active = true
  );
GRANT SELECT, INSERT, UPDATE ON public.app_password_resets TO mattsystem_app;
GRANT UPDATE ON public.app_users TO mattsystem_app;
GRANT USAGE ON SCHEMA app_private TO mattsystem_app;
GRANT EXECUTE ON FUNCTION app_private.tenant_context_is_valid() TO mattsystem_app;
INSERT INTO public.schema_migrations(version)
VALUES ('059_admin_password_recovery')
ON CONFLICT (version) DO NOTHING;
COMMIT;
