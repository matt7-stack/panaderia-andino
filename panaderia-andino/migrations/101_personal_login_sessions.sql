-- 101: personal login sessions, independent of business license device quotas.
-- Persist only a digest of the signed cookie, not the token, raw UA, or IP.
BEGIN;
CREATE TABLE IF NOT EXISTS app_private.personal_login_sessions (
 id uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[a-f0-9]{64}$'),
 user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
 session_version integer NOT NULL CHECK(session_version>=0),
 label text NOT NULL CHECK(length(label) BETWEEN 1 AND 120),
 first_seen_at timestamptz NOT NULL DEFAULT now(),
 last_seen_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 CHECK(expires_at>first_seen_at)
);
CREATE INDEX IF NOT EXISTS personal_login_sessions_active_idx ON app_private.personal_login_sessions(user_id,session_version,last_seen_at DESC) WHERE revoked_at IS NULL;
ALTER TABLE app_private.personal_login_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE app_private.personal_login_sessions FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE app_private.personal_login_sessions FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION app_private.personal_session_user(p_version integer)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT u.id FROM public.app_users u WHERE public.app_context_is_valid()
 AND u.id=public.app_context_user_id() AND u.active AND u.password_setup_pending IS NOT TRUE
 AND COALESCE(u.session_version,0)=p_version
$f$;

CREATE OR REPLACE FUNCTION public.app_personal_session_touch(p_user uuid,p_hash text,p_version integer,p_expires timestamptz,p_label text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE s app_private.personal_login_sessions%ROWTYPE;
BEGIN
 IF p_user IS NULL OR app_private.personal_session_user(p_version) IS DISTINCT FROM p_user
 OR COALESCE(p_hash,'') !~ '^[a-f0-9]{64}$' OR p_expires IS NULL
 OR p_expires<=now() OR p_expires>now()+interval '30 days 2 minutes'
 OR p_label IS NULL OR length(p_label) NOT BETWEEN 1 AND 120 THEN RETURN FALSE; END IF;
 SELECT * INTO s FROM app_private.personal_login_sessions WHERE token_hash=p_hash;
 IF NOT FOUND THEN
  INSERT INTO app_private.personal_login_sessions(token_hash,user_id,session_version,label,expires_at)
   VALUES(p_hash,p_user,p_version,p_label,p_expires) ON CONFLICT(token_hash) DO NOTHING;
  SELECT * INTO s FROM app_private.personal_login_sessions WHERE token_hash=p_hash;
 END IF;
 IF NOT FOUND OR s.user_id IS DISTINCT FROM p_user OR s.session_version IS DISTINCT FROM p_version
 OR s.expires_at IS DISTINCT FROM p_expires OR s.revoked_at IS NOT NULL OR s.expires_at<=now() THEN RETURN FALSE; END IF;
 IF s.last_seen_at<now()-interval '5 minutes' THEN
  UPDATE app_private.personal_login_sessions SET last_seen_at=now() WHERE token_hash=p_hash AND revoked_at IS NULL;
  IF NOT FOUND THEN RETURN FALSE; END IF;
 END IF;
 RETURN TRUE;
END
$f$;

CREATE OR REPLACE FUNCTION public.app_personal_session_list(p_current_hash text,p_version integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE uid uuid:=app_private.personal_session_user(p_version); result jsonb;
BEGIN
 IF uid IS NULL OR NOT EXISTS(SELECT 1 FROM app_private.personal_login_sessions WHERE user_id=uid AND token_hash=p_current_hash AND session_version=p_version AND revoked_at IS NULL AND expires_at>now()) THEN RETURN NULL; END IF;
 SELECT COALESCE(jsonb_agg(jsonb_build_object('id',id,'label',label,'first_seen_at',first_seen_at,'last_seen_at',last_seen_at,'expires_at',expires_at,'is_current',token_hash=p_current_hash) ORDER BY (token_hash=p_current_hash) DESC,last_seen_at DESC,id),'[]'::jsonb)
 INTO result FROM app_private.personal_login_sessions WHERE user_id=uid AND session_version=p_version AND revoked_at IS NULL AND expires_at>now();
 RETURN result;
END
$f$;

CREATE OR REPLACE FUNCTION public.app_personal_session_revoke(p_session_id uuid,p_current_hash text,p_version integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE uid uuid:=app_private.personal_session_user(p_version); bid uuid;
BEGIN
 IF uid IS NULL OR p_session_id IS NULL THEN RETURN FALSE; END IF;
 SELECT business_id INTO bid FROM public.app_users WHERE id=uid AND active AND password_setup_pending IS NOT TRUE AND COALESCE(session_version,0)=p_version FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM app_private.personal_login_sessions WHERE user_id=uid AND token_hash=p_current_hash AND session_version=p_version AND revoked_at IS NULL AND expires_at>now()) THEN RETURN FALSE; END IF;
 UPDATE app_private.personal_login_sessions SET revoked_at=now() WHERE id=p_session_id AND user_id=uid AND session_version=p_version AND token_hash<>p_current_hash AND revoked_at IS NULL AND expires_at>now();
 IF NOT FOUND THEN RETURN FALSE; END IF;
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,uid,'auth.session_revoked','session',p_session_id::text,'{}'::jsonb);
 RETURN TRUE;
END
$f$;

CREATE OR REPLACE FUNCTION public.app_personal_session_end(p_current_hash text,p_version integer)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE uid uuid:=app_private.personal_session_user(p_version);
BEGIN
 IF uid IS NULL THEN RETURN FALSE; END IF;
 UPDATE app_private.personal_login_sessions SET revoked_at=now() WHERE user_id=uid AND token_hash=p_current_hash AND session_version=p_version AND revoked_at IS NULL;
 RETURN FOUND;
END
$f$;
REVOKE ALL ON FUNCTION app_private.personal_session_user(integer) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_personal_session_touch(uuid,text,integer,timestamptz,text), public.app_personal_session_list(text,integer), public.app_personal_session_revoke(uuid,text,integer), public.app_personal_session_end(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_personal_session_touch(uuid,text,integer,timestamptz,text), public.app_personal_session_list(text,integer), public.app_personal_session_revoke(uuid,text,integer), public.app_personal_session_end(text,integer) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('101_personal_login_sessions') ON CONFLICT(version) DO NOTHING;
COMMIT;
