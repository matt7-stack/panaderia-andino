-- Single-use staff invitations and owner/platform-managed account recovery.
-- No message delivery is performed; only a hash of each secret is stored.
BEGIN;

ALTER TABLE public.app_users
  ADD COLUMN IF NOT EXISTS password_setup_pending boolean NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS public.app_user_access_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
  created_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('invitation','password_reset')),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  session_version integer NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS app_user_access_links_user_created_idx
  ON public.app_user_access_links(user_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS app_user_access_links_one_open_idx
  ON public.app_user_access_links(user_id) WHERE used_at IS NULL AND revoked_at IS NULL;
ALTER TABLE public.app_user_access_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_user_access_links FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS app_user_access_links_manager_read ON public.app_user_access_links;
CREATE POLICY app_user_access_links_manager_read ON public.app_user_access_links
FOR SELECT TO mattsystem_app USING (
  public.app_is_platform_admin()
  OR (public.app_can_manage_employees() AND business_id=public.app_current_business_id())
);
REVOKE ALL ON public.app_user_access_links FROM PUBLIC,mattsystem_app;
GRANT SELECT ON public.app_user_access_links TO mattsystem_app;

-- p_token_hash=NULL revokes links. Issuance and redemption lock the account
-- first, so regeneration, password changes and simultaneous redemption agree.
CREATE OR REPLACE FUNCTION public.app_manage_user_access_link(p_user_id uuid,p_token_hash text)
RETURNS TABLE(kind text,expires_at timestamptz,revoked_count integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $function$
DECLARE
  actor public.app_users%ROWTYPE;
  target public.app_users%ROWTYPE;
  link_kind text;
  link_expiry timestamptz;
  revoked_links integer;
BEGIN
  IF NOT public.app_context_is_valid() THEN RETURN; END IF;
  IF p_token_hash IS NOT NULL AND p_token_hash !~ '^[a-f0-9]{64}$' THEN RETURN; END IF;
  SELECT u.* INTO actor FROM public.app_users u
    WHERE u.id=public.app_context_user_id() AND u.active=TRUE;
  IF NOT FOUND OR actor.role<>'admin' THEN RETURN; END IF;
  SELECT u.* INTO target FROM public.app_users u
    JOIN public.businesses b ON b.id=u.business_id AND b.active=TRUE
    WHERE u.id=p_user_id AND u.active=TRUE AND u.is_platform_admin=FALSE
      AND u.role IN ('admin','supervisor','employee') FOR UPDATE OF u;
  IF NOT FOUND THEN RETURN; END IF;
  IF NOT (
    (actor.is_platform_admin=TRUE AND public.app_is_platform_admin())
    OR (actor.is_platform_admin=FALSE AND actor.business_id=public.app_current_business_id()
      AND target.business_id=actor.business_id AND target.role IN ('employee','supervisor'))
  ) THEN RETURN; END IF;

  UPDATE public.app_user_access_links l SET revoked_at=NOW()
    WHERE l.user_id=target.id AND l.used_at IS NULL AND l.revoked_at IS NULL;
  GET DIAGNOSTICS revoked_links=ROW_COUNT;
  IF p_token_hash IS NOT NULL THEN
    link_kind:=CASE WHEN target.password_setup_pending THEN 'invitation' ELSE 'password_reset' END;
    link_expiry:=NOW()+CASE WHEN target.password_setup_pending THEN INTERVAL '48 hours' ELSE INTERVAL '1 hour' END;
    INSERT INTO public.app_user_access_links(business_id,user_id,created_by,kind,token_hash,session_version,expires_at)
      VALUES(target.business_id,target.id,actor.id,link_kind,p_token_hash,COALESCE(target.session_version,0),link_expiry);
  END IF;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(target.business_id,actor.id,
      CASE WHEN p_token_hash IS NULL THEN 'user.access_links_revoked' ELSE 'user.access_link_created' END,
      'user',target.id::text,jsonb_build_object('kind',link_kind,'expiresAt',link_expiry,'revokedLinks',revoked_links));
  RETURN QUERY SELECT link_kind,link_expiry,revoked_links;
END;
$function$;

-- An anonymous signed bootstrap context can call only this narrow operation.
-- It cannot choose an account, role, business, expiry or session to mint.
CREATE OR REPLACE FUNCTION public.app_redeem_user_access_link(p_token_hash text,p_password_hash text)
RETURNS TABLE(email text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $function$
DECLARE
  target_id uuid;
  target public.app_users%ROWTYPE;
  link public.app_user_access_links%ROWTYPE;
BEGIN
  IF NOT public.app_context_is_valid() OR NOT public.app_is_bootstrap()
    OR p_token_hash IS NULL OR p_token_hash !~ '^[a-f0-9]{64}$'
    OR p_password_hash IS NULL OR p_password_hash !~ '^scrypt[$]32768[$][a-f0-9]{32}[$][a-f0-9]{128}$'
    THEN RETURN; END IF;
  SELECT l.user_id INTO target_id FROM public.app_user_access_links l WHERE l.token_hash=p_token_hash;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT u.* INTO target FROM public.app_users u
    WHERE u.id=target_id AND u.active=TRUE AND u.is_platform_admin=FALSE
      AND u.role IN ('admin','supervisor','employee') FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT l.* INTO link FROM public.app_user_access_links l
    WHERE l.token_hash=p_token_hash AND l.user_id=target.id AND l.business_id=target.business_id
      AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.expires_at>NOW()
      AND l.session_version=COALESCE(target.session_version,0) FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=target.business_id AND b.active=TRUE)
    OR (link.kind='invitation' AND NOT target.password_setup_pending)
    OR (link.kind='password_reset' AND target.password_setup_pending) THEN RETURN; END IF;

  UPDATE public.app_user_access_links l SET used_at=NOW() WHERE l.id=link.id;
  UPDATE public.app_users u SET password_hash=p_password_hash,password_setup_pending=FALSE,
    session_version=COALESCE(u.session_version,0)+1 WHERE u.id=target.id;
  UPDATE public.app_user_access_links l SET revoked_at=NOW()
    WHERE l.user_id=target.id AND l.used_at IS NULL AND l.revoked_at IS NULL;
  DELETE FROM public.app_login_attempts a WHERE lower(a.email)=lower(target.email);
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(target.business_id,target.id,'user.access_link_redeemed','user',target.id::text,
      jsonb_build_object('kind',link.kind,'sessionsRevoked',TRUE));
  RETURN QUERY SELECT target.email;
END;
$function$;

-- Disabling, moving or changing credentials/permissions invalidates any open
-- link, including when those actions originate in older administration paths.
CREATE OR REPLACE FUNCTION public.app_revoke_links_on_user_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog
AS $function$
BEGIN
  IF TG_TABLE_SCHEMA<>'public' OR TG_TABLE_NAME<>'app_users' OR TG_OP<>'UPDATE' OR TG_LEVEL<>'ROW' THEN
    RAISE EXCEPTION 'Invalid access-link revocation trigger';
  END IF;
  IF OLD.password_hash IS DISTINCT FROM NEW.password_hash
    OR OLD.session_version IS DISTINCT FROM NEW.session_version
    OR OLD.active IS DISTINCT FROM NEW.active OR OLD.role IS DISTINCT FROM NEW.role
    OR OLD.business_id IS DISTINCT FROM NEW.business_id OR OLD.is_platform_admin IS DISTINCT FROM NEW.is_platform_admin THEN
    UPDATE public.app_user_access_links l SET revoked_at=NOW()
      WHERE l.user_id=NEW.id AND l.used_at IS NULL AND l.revoked_at IS NULL;
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS app_users_revoke_access_links ON public.app_users;
CREATE TRIGGER app_users_revoke_access_links AFTER UPDATE OF password_hash,session_version,active,role,business_id,is_platform_admin
  ON public.app_users FOR EACH ROW EXECUTE FUNCTION public.app_revoke_links_on_user_change();

REVOKE ALL ON FUNCTION public.app_manage_user_access_link(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_redeem_user_access_link(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.app_revoke_links_on_user_change() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_manage_user_access_link(uuid,text) TO mattsystem_app;
GRANT EXECUTE ON FUNCTION public.app_redeem_user_access_link(text,text) TO mattsystem_app;
DO $guard$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
    WHERE p.oid IN ('public.app_manage_user_access_link(uuid,text)'::regprocedure,
      'public.app_redeem_user_access_link(text,text)'::regprocedure,
      'public.app_revoke_links_on_user_change()'::regprocedure)
      AND NOT (r.rolbypassrls OR r.rolsuper)
  ) THEN RAISE EXCEPTION 'Access-link functions require the migration BYPASSRLS owner'; END IF;
END;
$guard$;
INSERT INTO public.schema_migrations(version) VALUES('066_user_access_links') ON CONFLICT(version) DO NOTHING;
COMMIT;
