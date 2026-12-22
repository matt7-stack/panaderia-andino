-- Self-service registration. Existing manual license flows remain unchanged.
CREATE TABLE IF NOT EXISTS app_private.self_signup (
  email text PRIMARY KEY, owner_name text NOT NULL, business_name text NOT NULL,
  industry text NOT NULL, plan_key text NOT NULL, addons jsonb NOT NULL DEFAULT '[]',
  token_hash text UNIQUE NOT NULL, ip_hash text NOT NULL, requested_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL, consumed_at timestamptz, business_id uuid
);
CREATE TABLE IF NOT EXISTS app_private.self_signup_attempt (
  ip_hash text NOT NULL, email text NOT NULL, requested_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS self_signup_attempt_ip ON app_private.self_signup_attempt(ip_hash,requested_at);
CREATE INDEX IF NOT EXISTS self_signup_attempt_email ON app_private.self_signup_attempt(email,requested_at);
REVOKE ALL ON app_private.self_signup,app_private.self_signup_attempt FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_self_signup_catalog()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  RETURN jsonb_build_object('enabled',COALESCE((SELECT trial_enabled FROM public.app_license_settings WHERE setting_key='default'),false),
    'days',COALESCE((SELECT trial_days FROM public.app_license_settings WHERE setting_key='default'),15),
    'plans',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',plan_key,'name',display_name,'monthly',monthly_amount,'setup',setup_amount,'modules',modules,'prices',module_prices) ORDER BY monthly_amount) FROM public.app_license_plan_settings WHERE plan_key IN ('basic','professional','enterprise')),'[]'::jsonb),
    'addons',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',module_key,'name',title,'monthly',monthly_price,'setup',setup_price) ORDER BY sort_order) FROM public.app_module_catalog WHERE active AND implemented AND commercial_mode='addon'),'[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.app_self_signup_modules(p_plan text,p_addons jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE m jsonb; result jsonb;
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_plan NOT IN ('basic','professional','enterprise') OR jsonb_typeof(p_addons)<>'array' OR jsonb_array_length(p_addons)>20 THEN RETURN NULL; END IF;
  SELECT modules INTO m FROM public.app_license_plan_settings WHERE plan_key=p_plan;
  IF m IS NULL OR jsonb_array_length(m)=0 OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(m) x(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=x.k AND c.active AND c.implemented AND c.commercial_mode='core')) THEN RETURN NULL; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_addons) x(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=x.k AND c.active AND c.implemented AND c.commercial_mode='addon')) THEN RETURN NULL; END IF;
  SELECT jsonb_agg(DISTINCT k) INTO result FROM jsonb_array_elements_text(m||p_addons) x(k);
  IF (result ? 'delivery' AND NOT result ?& ARRAY['products','sales','inventory','cash']) OR (result ?| ARRAY['sales','inventory','purchases','recipes','production'] AND NOT result ? 'products') OR (result ? 'users' AND NOT result ? 'employees') THEN RETURN NULL; END IF;
  RETURN result;
END $$;

CREATE OR REPLACE FUNCTION public.app_self_signup_start(p_email text,p_owner text,p_business text,p_industry text,p_plan text,p_addons jsonb,p_token text,p_ip text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_email<>lower(p_email) OR length(p_email)>254 OR length(p_owner) NOT BETWEEN 2 AND 120 OR length(p_business) NOT BETWEEN 2 AND 120 OR p_token !~ '^[a-f0-9]{64}$' OR p_ip !~ '^[a-f0-9]{64}$' THEN RETURN 'invalid'; END IF;
  IF p_industry NOT IN ('despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','fruterias_verdulerias','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','farmacias','distribuidoras') THEN RETURN 'invalid'; END IF;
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
  ON CONFLICT(email) DO UPDATE SET owner_name=EXCLUDED.owner_name,business_name=EXCLUDED.business_name,industry=EXCLUDED.industry,plan_key=EXCLUDED.plan_key,addons=EXCLUDED.addons,token_hash=EXCLUDED.token_hash,ip_hash=EXCLUDED.ip_hash,requested_at=now(),expires_at=EXCLUDED.expires_at WHERE self_signup.consumed_at IS NULL;
  RETURN 'send';
END $$;

CREATE OR REPLACE FUNCTION public.app_self_signup_confirm(p_token text,p_password_hash text,p_system text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE r app_private.self_signup%ROWTYPE; bid uuid:=gen_random_uuid(); uid uuid:=gen_random_uuid(); lid uuid; rid uuid; m jsonb; days integer; devices integer;
BEGIN
  IF NOT public.app_context_bootstrap() THEN RAISE EXCEPTION 'Forbidden'; END IF;
  IF p_token !~ '^[a-f0-9]{64}$' OR p_password_hash !~ '^scrypt\$32768\$[a-f0-9]{32}\$[a-f0-9]{128}$' THEN RETURN NULL; END IF;
  SELECT * INTO r FROM app_private.self_signup WHERE token_hash=p_token AND consumed_at IS NULL AND expires_at>now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('signup-email:'||r.email,0));
  SELECT * INTO r FROM app_private.self_signup WHERE token_hash=p_token AND consumed_at IS NULL AND expires_at>now() FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF EXISTS(SELECT 1 FROM public.app_users WHERE lower(email)=r.email) THEN RETURN NULL; END IF;
  SELECT trial_days,device_limit INTO days,devices FROM public.app_license_settings WHERE setting_key='default' AND trial_enabled;
  IF days IS NULL OR days<1 THEN RETURN NULL; END IF;
  m:=public.app_self_signup_modules(r.plan_key,r.addons);
  SELECT id INTO rid FROM public.app_releases WHERE version='2.0.1' AND status='published' LIMIT 1;
  IF m IS NULL OR rid IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.businesses(id,name,slug,active,address,phone,email,ruc,owner_name)
  VALUES(bid,r.business_name,'negocio-'||replace(bid::text,'-',''),true,'','',r.email,'',r.owner_name);
  INSERT INTO public.app_users(id,name,email,password_hash,role,active,business_id,is_platform_admin,password_setup_pending)
  VALUES(uid,r.owner_name,r.email,p_password_hash,'admin',true,bid,false,false);
  INSERT INTO public.app_state(data,business_id) VALUES('{}',bid) ON CONFLICT(business_id) DO NOTHING;
  INSERT INTO public.app_business_config(business_id,industry_key,config_mode,modules,created_by,updated_by)
  VALUES(bid,r.industry,'template',m,uid,uid);
  INSERT INTO public.app_business_versions(business_id,installed_release_id,target_release_id,updated_by) VALUES(bid,rid,rid,uid);
  INSERT INTO public.app_licenses(business_id,license_code,system_name,plan,status,sold_at,expires_at,setup_amount,monthly_amount,billing_day,user_limit,device_limit,created_by,is_trial,trial_started_at,trial_days,modules)
  VALUES(bid,'TRIAL-'||upper(left(replace(bid::text,'-',''),16)),p_system,r.plan_key,'active',CURRENT_DATE,CURRENT_DATE+days,0,0,1,10,devices,uid,true,now(),days,m) RETURNING id INTO lid;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES
  (bid,uid,'business.created','business',bid::text,jsonb_build_object('source','self_signup','industry',r.industry)),
  (bid,uid,'license.trial_started','license',lid::text,jsonb_build_object('source','self_signup','plan',r.plan_key,'consent',true,'days',days));
  UPDATE app_private.self_signup SET consumed_at=now(),business_id=bid WHERE email=r.email;
  RETURN jsonb_build_object('businessId',bid,'days',days);
END $$;

REVOKE ALL ON FUNCTION public.app_self_signup_catalog(),public.app_self_signup_modules(text,jsonb),public.app_self_signup_start(text,text,text,text,text,jsonb,text,text),public.app_self_signup_confirm(text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_self_signup_catalog(),public.app_self_signup_start(text,text,text,text,text,jsonb,text,text),public.app_self_signup_confirm(text,text,text) TO mattsystem_app;
