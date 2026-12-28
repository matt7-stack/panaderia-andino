-- New self-service trials capture the exact document version read by the user.
-- Existing/legacy pending registrations remain NULL; no historical consent is invented.
ALTER TABLE app_private.self_signup ADD COLUMN IF NOT EXISTS terms_version text;

-- Keep the old start signature compatible during rollout, clearing any earlier
-- version when a legacy client replaces the token.
CREATE OR REPLACE FUNCTION public.app_self_signup_start(p_email text,p_owner text,p_business text,p_industry text,p_plan text,p_addons jsonb,p_token text,p_ip text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_email<>lower(p_email) OR length(p_email)>254 OR length(p_owner) NOT BETWEEN 2 AND 120 OR length(p_business) NOT BETWEEN 2 AND 120 OR p_token !~ '^[a-f0-9]{64}$' OR p_ip !~ '^[a-f0-9]{64}$' THEN RETURN 'invalid'; END IF;
  IF p_industry IS NULL OR p_industry NOT IN ('despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','farmacias','distribuidoras') THEN RETURN 'invalid'; END IF;
  IF NOT COALESCE((SELECT trial_enabled FROM public.app_license_settings WHERE setting_key='default'),false) THEN RETURN 'disabled'; END IF;
  IF public.app_self_signup_modules(p_plan,p_addons) IS NULL THEN RETURN 'invalid_plan'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('signup-ip:'||p_ip,0));
  PERFORM pg_advisory_xact_lock(hashtextextended('signup-email:'||p_email,0));
  IF (SELECT count(*) FROM app_private.self_signup_attempt WHERE ip_hash=p_ip AND requested_at>now()-interval '1 hour')>=5 OR
     (SELECT count(*) FROM app_private.self_signup_attempt WHERE email=p_email AND requested_at>now()-interval '1 day')>=5 OR
     EXISTS(SELECT 1 FROM app_private.self_signup_attempt WHERE email=p_email AND requested_at>now()-interval '1 minute') THEN RETURN 'limited'; END IF;
  INSERT INTO app_private.self_signup_attempt(ip_hash,email) VALUES(p_ip,p_email);
  IF EXISTS(SELECT 1 FROM public.app_users WHERE lower(email)=p_email) OR EXISTS(SELECT 1 FROM app_private.self_signup WHERE email=p_email AND consumed_at IS NOT NULL) THEN RETURN 'ignored'; END IF;
  INSERT INTO app_private.self_signup(email,owner_name,business_name,industry,plan_key,addons,token_hash,ip_hash,expires_at)
  VALUES(p_email,p_owner,p_business,p_industry,p_plan,p_addons,p_token,p_ip,now()+interval '30 minutes')
  ON CONFLICT(email) DO UPDATE SET owner_name=EXCLUDED.owner_name,business_name=EXCLUDED.business_name,industry=EXCLUDED.industry,plan_key=EXCLUDED.plan_key,addons=EXCLUDED.addons,token_hash=EXCLUDED.token_hash,ip_hash=EXCLUDED.ip_hash,requested_at=now(),expires_at=EXCLUDED.expires_at,terms_version=NULL WHERE self_signup.consumed_at IS NULL;
  RETURN 'send';
END $$;

CREATE OR REPLACE FUNCTION app_private.signup_terms_version()
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
  SELECT 'PY-2026.12.16-D'::text;
$$;
REVOKE ALL ON FUNCTION app_private.signup_terms_version() FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_self_signup_start_v2(
  p_email text,p_owner text,p_business text,p_industry text,p_plan text,
  p_addons jsonb,p_token text,p_ip text,p_terms_version text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE outcome text;
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_terms_version IS DISTINCT FROM app_private.signup_terms_version() THEN RETURN 'terms_changed'; END IF;
  outcome:=public.app_self_signup_start(p_email,p_owner,p_business,p_industry,p_plan,p_addons,p_token,p_ip);
  IF outcome='send' THEN
    UPDATE app_private.self_signup SET terms_version=p_terms_version
    WHERE email=p_email AND token_hash=p_token AND consumed_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Signup consent was not saved'; END IF;
  END IF;
  RETURN outcome;
END $$;

CREATE OR REPLACE FUNCTION public.app_self_signup_confirm_v2(
  p_token text,p_password_hash text,p_system text,p_terms_version text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE r app_private.self_signup%ROWTYPE; outcome jsonb; bid uuid; uid uuid; lid uuid;
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_terms_version IS DISTINCT FROM app_private.signup_terms_version() THEN RETURN NULL; END IF;
  SELECT * INTO r FROM app_private.self_signup
  WHERE token_hash=p_token AND terms_version=p_terms_version AND consumed_at IS NULL AND expires_at>now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('signup-email:'||r.email,0));
  SELECT * INTO r FROM app_private.self_signup
  WHERE token_hash=p_token AND terms_version=p_terms_version AND consumed_at IS NULL AND expires_at>now() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  outcome:=public.app_self_signup_confirm(p_token,p_password_hash,p_system);
  IF outcome IS NULL THEN RETURN NULL; END IF;
  bid:=(outcome->>'businessId')::uuid;
  SELECT id INTO STRICT uid FROM public.app_users WHERE business_id=bid AND email=r.email AND role='admin';
  SELECT id INTO STRICT lid FROM public.app_licenses WHERE business_id=bid AND is_trial AND created_by=uid;
  INSERT INTO public.app_trial_claims(business_id,license_id,accepted_by,terms_version,accepted_at)
  VALUES(bid,lid,uid,r.terms_version,r.requested_at);
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(bid,uid,'trial.terms_accepted','license',lid::text,
    jsonb_build_object('version',r.terms_version,'acceptedAt',r.requested_at,'source','self_signup','trialConsent',true));
  RETURN outcome;
END $$;

REVOKE ALL ON FUNCTION public.app_self_signup_start_v2(text,text,text,text,text,jsonb,text,text,text),
  public.app_self_signup_confirm_v2(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_self_signup_start_v2(text,text,text,text,text,jsonb,text,text,text),
  public.app_self_signup_confirm_v2(text,text,text,text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261228_versioned_signup_consent') ON CONFLICT(version) DO NOTHING;
