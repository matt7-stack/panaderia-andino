-- Voluntary MFA for platform administrators. No existing account is enrolled.
CREATE TABLE IF NOT EXISTS app_private.platform_mfa (
 user_id uuid PRIMARY KEY REFERENCES public.app_users(id) ON DELETE CASCADE,
 cipher text NOT NULL,
 last_step bigint NOT NULL,
 recovery_hashes jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app_private.platform_mfa FROM PUBLIC, mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_platform_mfa(p_action text,p_version integer,p_cipher text,p_step bigint,p_recovery text,p_codes jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'pg_catalog' AS $function$
DECLARE uid uuid; u public.app_users%ROWTYPE; m app_private.platform_mfa%ROWTYPE; sv integer; step_now bigint; accepted boolean;
BEGIN
 IF NOT public.app_context_is_valid() OR NOT public.app_context_is_platform_admin() THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 uid:=public.app_context_user_id();
 SELECT * INTO u FROM public.app_users WHERE id=uid AND active AND is_platform_admin AND role='admin' AND business_id IS NULL AND NOT password_setup_pending FOR UPDATE;
 IF NOT FOUND OR p_version IS NULL OR COALESCE(u.session_version,0)<>p_version THEN RETURN jsonb_build_object('error','changed'); END IF;
 SELECT * INTO m FROM app_private.platform_mfa WHERE user_id=uid FOR UPDATE;
 IF p_action='status' THEN RETURN jsonb_build_object('enabled',FOUND,'recoveryRemaining',COALESCE(jsonb_array_length(m.recovery_hashes),0)); END IF;
 IF p_action='get' THEN RETURN jsonb_build_object('enabled',FOUND,'cipher',m.cipher); END IF;
 step_now:=floor(extract(epoch from clock_timestamp())/30)::bigint;
 IF p_action='enable' THEN
   IF m.user_id IS NOT NULL THEN RETURN jsonb_build_object('error','already_enabled'); END IF;
   IF p_cipher IS NULL OR length(p_cipher) NOT BETWEEN 29 AND 2048 OR p_step IS NULL OR abs(p_step-step_now)>1 OR jsonb_typeof(p_codes) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('error','invalid'); END IF;
   IF jsonb_array_length(p_codes)<>8 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_codes) AS x(v) WHERE v !~ '^[a-f0-9]{64}$') THEN RETURN jsonb_build_object('error','invalid'); END IF;
   INSERT INTO app_private.platform_mfa(user_id,cipher,last_step,recovery_hashes) VALUES(uid,p_cipher,p_step,p_codes);
   UPDATE public.app_users SET session_version=COALESCE(session_version,0)+1 WHERE id=uid RETURNING session_version INTO sv;
   INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,uid,'auth.mfa_enabled','user',uid::text,'{}'::jsonb);
   RETURN jsonb_build_object('ok',true,'sessionVersion',sv);
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('consume','disable') OR m.user_id IS NULL OR m.cipher IS DISTINCT FROM p_cipher THEN RETURN jsonb_build_object('error','changed'); END IF;
 accepted:=CASE WHEN p_recovery IS NOT NULL THEN (m.recovery_hashes ? p_recovery) ELSE (p_step IS NOT NULL AND p_step>m.last_step AND abs(p_step-step_now)<=1) END;
 IF NOT COALESCE(accepted,false) THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF p_action='consume' THEN
   UPDATE app_private.platform_mfa SET last_step=CASE WHEN p_recovery IS NULL THEN p_step ELSE last_step END,recovery_hashes=CASE WHEN p_recovery IS NULL THEN recovery_hashes ELSE recovery_hashes-p_recovery END WHERE user_id=uid;
   RETURN jsonb_build_object('ok',true);
 END IF;
 DELETE FROM app_private.platform_mfa WHERE user_id=uid;
 UPDATE public.app_users SET session_version=COALESCE(session_version,0)+1 WHERE id=uid RETURNING session_version INTO sv;
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,uid,'auth.mfa_disabled','user',uid::text,'{}'::jsonb);
 RETURN jsonb_build_object('ok',true,'sessionVersion',sv);
END;
$function$;
REVOKE ALL ON FUNCTION public.app_platform_mfa(text,integer,text,bigint,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_platform_mfa(text,integer,text,bigint,text,jsonb) TO mattsystem_app;
