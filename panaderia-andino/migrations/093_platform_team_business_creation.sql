-- Scoped creation of a business awaiting a license. No administrator impersonation.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.team_create_pending_business(p_member uuid,p_slug text,p_value text,p_expected text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $f$
DECLARE
 m app_private.platform_team_members%ROWTYPE;
 payload jsonb;
 name_value text;
 owner_value text;
 email_value text;
 phone_value text;
 address_value text;
 ruc_value text;
 modules_value jsonb;
 release_id uuid;
 new_id uuid;
BEGIN
 SELECT * INTO m FROM app_private.platform_team_members WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT m.active OR m.permissions->>'businesses' IS DISTINCT FROM 'direct' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_value IS NULL OR length(p_value)>1500 OR p_expected IS DISTINCT FROM '' OR COALESCE(p_slug,'') !~ '^[a-z0-9]+(-[a-z0-9]+)*$' OR length(p_slug)>80 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 BEGIN payload:=p_value::jsonb; EXCEPTION WHEN invalid_text_representation THEN RETURN jsonb_build_object('error','invalid_input'); END;
 IF jsonb_typeof(payload) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_each(payload) j WHERE j.key NOT IN ('name','ownerName','email','phone','address','ruc') OR jsonb_typeof(j.value)<>'string') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 name_value:=btrim(COALESCE(payload->>'name',''));owner_value:=btrim(COALESCE(payload->>'ownerName',''));email_value:=btrim(COALESCE(payload->>'email',''));phone_value:=btrim(COALESCE(payload->>'phone',''));address_value:=btrim(COALESCE(payload->>'address',''));ruc_value:=btrim(COALESCE(payload->>'ruc',''));
 IF length(name_value) NOT BETWEEN 1 AND 120 OR length(owner_value)>120 OR length(email_value)>254 OR length(phone_value)>60 OR length(address_value)>250 OR length(ruc_value)>40 OR (email_value<>'' AND email_value !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(lower(name_value),0));
 IF EXISTS(SELECT 1 FROM public.businesses WHERE slug=p_slug OR lower(btrim(name))=lower(name_value)) THEN RETURN jsonb_build_object('error','conflict'); END IF;
 SELECT modules INTO modules_value FROM public.app_license_plan_settings WHERE plan_key='basic' FOR SHARE;
 IF NOT FOUND OR jsonb_typeof(modules_value) IS DISTINCT FROM 'array' OR jsonb_array_length(modules_value)=0 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(modules_value) x(key) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=x.key AND c.active AND c.implemented AND c.commercial_mode='core')) THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF (modules_value ?| ARRAY['sales','inventory','purchases','recipes','production']) AND NOT (modules_value ? 'products') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF (modules_value ? 'users') AND NOT (modules_value ? 'employees') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 SELECT id INTO release_id FROM public.app_releases WHERE version='2.0.1' AND status='published' LIMIT 1;
 IF release_id IS NULL THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 INSERT INTO public.businesses(id,name,slug,active,address,phone,email,ruc,owner_name)
 VALUES(gen_random_uuid(),name_value,p_slug,TRUE,address_value,phone_value,email_value,ruc_value,owner_value)
 ON CONFLICT(slug) DO NOTHING RETURNING id INTO new_id;
 IF new_id IS NULL THEN RETURN jsonb_build_object('error','conflict'); END IF;
 INSERT INTO public.app_state(data,business_id) VALUES('{}'::jsonb,new_id) ON CONFLICT(business_id) DO NOTHING;
 INSERT INTO public.app_business_config(business_id,industry_key,config_mode,modules) VALUES(new_id,'comercios_generales','template',modules_value);
 INSERT INTO public.app_business_versions(business_id,installed_release_id,target_release_id) VALUES(new_id,release_id,release_id);
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
 VALUES(new_id,NULL,'business.created','business',new_id::text,jsonb_build_object('source','platform_team','teamMemberId',m.id,'activationMode','pending','name',name_value,'slug',p_slug,'licensePlanKey','basic'));
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
 VALUES('member',m.id,'direct.business.create',new_id,jsonb_build_object('section','businesses','activationMode','pending'));
 RETURN jsonb_build_object('ok',TRUE,'businessId',new_id,'activationMode','pending');
END
$f$;
REVOKE ALL ON FUNCTION app_private.team_create_pending_business(uuid,text,text,text) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION app_private.team_execute_direct(p_member uuid,p_action text,p_target text,p_value text,p_expected text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SET search_path=pg_catalog AS $f$
DECLARE
 m app_private.platform_team_members%ROWTYPE;
 sec text;
 n integer;
 rid uuid;
 plan public.app_license_plan_settings%ROWTYPE;
 old_plan jsonb;
 new_plan jsonb;
BEGIN
 SELECT * INTO m FROM app_private.platform_team_members WHERE id=p_member FOR UPDATE;
 IF NOT FOUND OR NOT m.active THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
 sec:=CASE p_action
  WHEN 'business.create' THEN 'businesses'
  WHEN 'business.rename' THEN 'businesses'
  WHEN 'user.set_active' THEN 'users'
  WHEN 'license.reference' THEN 'licenses'
  WHEN 'price.monthly' THEN 'prices'
  WHEN 'commercial.stage' THEN 'commercial'
  WHEN 'support.status' THEN 'support'
  WHEN 'technical.draft_title' THEN 'technical'
  ELSE NULL END;
 IF sec IS NULL OR m.permissions->>sec IS DISTINCT FROM 'direct' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action='business.create' THEN RETURN app_private.team_create_pending_business(m.id,p_target,p_value,p_expected); END IF;
 IF p_value IS NULL OR p_expected IS NULL OR length(p_value)>500 OR length(p_expected)>500 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF sec<>'prices' THEN
  IF COALESCE(p_target,'') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  rid:=p_target::uuid;
 END IF;
 CASE p_action
 WHEN 'business.rename' THEN
  IF length(btrim(p_value)) NOT BETWEEN 1 AND 120 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.businesses b SET name=btrim(p_value),updated_at=now()
   WHERE b.id=rid AND b.name=p_expected AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL);
 WHEN 'user.set_active' THEN
  IF p_value NOT IN ('true','false') OR p_expected NOT IN ('true','false') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_users u SET active=p_value::boolean,session_version=session_version+1
   WHERE u.id=rid AND NOT u.is_platform_admin AND u.business_id IS NOT NULL AND u.active=p_expected::boolean
   AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.restored_at IS NULL AND ((t.entity_type='user' AND t.entity_id=u.id::text) OR (t.entity_type='business' AND t.entity_id=u.business_id::text)))
   AND (p_value='false' OR EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=u.business_id AND b.active));
 WHEN 'license.reference' THEN
  IF length(btrim(p_value))>180 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_licenses l SET contract_reference=NULLIF(btrim(p_value),''),updated_at=now()
   WHERE l.id=rid AND COALESCE(l.contract_reference,'')=p_expected AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=l.business_id::text AND t.restored_at IS NULL);
 WHEN 'price.monthly' THEN
  IF COALESCE(p_target,'') NOT IN ('basic','professional','enterprise') OR p_value !~ '^[0-9]{1,12}$' OR p_expected !~ '^[0-9]{1,12}([.][0-9]{1,6})?$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  SELECT * INTO plan FROM public.app_license_plan_settings WHERE plan_key=p_target FOR UPDATE;
  IF NOT FOUND OR plan.monthly_amount IS DISTINCT FROM p_expected::numeric THEN RETURN jsonb_build_object('error','conflict'); END IF;
  old_plan:=to_jsonb(plan)-ARRAY['plan_key','display_name','updated_by','updated_at'];
  UPDATE public.app_license_plan_settings SET monthly_amount=p_value::numeric,updated_at=now(),updated_by=NULL WHERE plan_key=p_target RETURNING * INTO plan;
  new_plan:=to_jsonb(plan)-ARRAY['plan_key','display_name','updated_by','updated_at'];
  INSERT INTO public.app_commercial_price_history(entity_type,entity_key,display_name,previous_values,new_values,actor_user_id)
   VALUES('license_plan',p_target,plan.display_name,old_plan,new_plan,NULL);
  INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,details) VALUES('member',m.id,'direct.'||p_action,jsonb_build_object('target',p_target,'before',p_expected,'after',p_value));
  RETURN jsonb_build_object('ok',TRUE);
 WHEN 'commercial.stage' THEN
  IF p_value NOT IN ('new','contacted','meeting','proposal','negotiation','won','lost') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_sales_pipeline SET stage=p_value,updated_at=now() WHERE id=rid AND stage=p_expected;
 WHEN 'support.status' THEN
  IF p_value NOT IN ('open','in_progress','resolved','closed') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_support_tickets SET status=p_value,updated_at=now() WHERE id=rid AND status=p_expected;
 WHEN 'technical.draft_title' THEN
  IF length(btrim(p_value)) NOT BETWEEN 1 AND 160 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_releases SET title=btrim(p_value),updated_at=now() WHERE id=rid AND status='draft' AND title=p_expected;
 ELSE RETURN jsonb_build_object('error','forbidden');
 END CASE;
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>1 THEN RETURN jsonb_build_object('error','conflict'); END IF;
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
  VALUES('member',m.id,'direct.'||p_action,rid,jsonb_build_object('section',sec));
 RETURN jsonb_build_object('ok',TRUE);
END
$f$;
REVOKE ALL ON FUNCTION app_private.team_execute_direct(uuid,text,text,text,text) FROM PUBLIC,mattsystem_app;

-- A direct business creation must not be presented as an approval request.
CREATE OR REPLACE FUNCTION app_private.team_can_request(p_permissions jsonb,p_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $f$
 SELECT COALESCE(p_permissions->>app_private.team_section(p_action) IN ('request','direct'),FALSE)
 AND NOT COALESCE(p_action='business.create' AND p_permissions->>'businesses'='direct',FALSE)
$f$;
REVOKE ALL ON FUNCTION app_private.team_can_request(jsonb,text) FROM PUBLIC,mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('093_platform_team_business_creation') ON CONFLICT(version) DO NOTHING;
COMMIT;
