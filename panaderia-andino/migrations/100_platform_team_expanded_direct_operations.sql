-- 100: expanded platform team; only explicitly delegated writes are enabled.
-- The ten read/approval areas are preserved. No production data is modified by this migration.
BEGIN;

CREATE OR REPLACE FUNCTION app_private.team_valid_permissions(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p)='object' THEN
   NOT EXISTS(SELECT 1 FROM jsonb_each(p) x WHERE x.key NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai') OR (x.key IN ('quotes','finance','notifications','analytics','backups','cloud','health','ai') AND x.value#>>'{}'='direct')
      OR jsonb_typeof(x.value)<>'string' OR x.value#>>'{}' NOT IN ('none','read','request','direct'))
   ELSE FALSE END
$function$;

CREATE OR REPLACE FUNCTION app_private.team_section(p_action text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE
  WHEN p_action IN ('business.create','business.update','business.deactivate','business.delete') THEN 'businesses'
  WHEN p_action IN ('user.create','user.update') THEN 'users'
  WHEN p_action='license.change' THEN 'licenses'
  WHEN p_action='price.change' THEN 'prices'
  WHEN p_action='quote.create' THEN 'quotes'
  WHEN p_action IN ('contract.create','contract.title') THEN 'contracts'
  WHEN p_action='commercial.estimate' THEN 'commercial'
  WHEN p_action='support.reply' THEN 'support'
  WHEN p_action IN ('release.propose','release.publish') THEN 'technical'
  WHEN p_action='finance.entry' THEN 'finance'
  WHEN p_action='notification.send' THEN 'notifications'
  WHEN p_action='analytics.report' THEN 'analytics'
  WHEN p_action='backup.review' THEN 'backups'
  WHEN p_action='backup.restore' THEN 'backups'
  WHEN p_action='cloud.review' THEN 'cloud'
  WHEN p_action='health.review' THEN 'health'
  WHEN p_action IN ('addon.change','addon.description') THEN 'addons'
  WHEN p_action='ai.review' THEN 'ai'
  ELSE NULL END
$function$;

CREATE OR REPLACE FUNCTION app_private.team_can_request(p_permissions jsonb, p_action text)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT COALESCE(p_permissions->>app_private.team_section(p_action) IN ('request','direct'),FALSE)
 AND NOT COALESCE(p_action IN ('business.create','commercial.estimate','contract.title','addon.description') AND p_permissions->>app_private.team_section(p_action)='direct',FALSE)
$function$;

CREATE OR REPLACE FUNCTION app_private.team_execute_direct(p_member uuid, p_action text, p_target text, p_value text, p_expected text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO 'pg_catalog'
AS $function$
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
  WHEN 'commercial.estimate' THEN 'commercial'
  WHEN 'contract.title' THEN 'contracts'
  WHEN 'addon.description' THEN 'addons'
  WHEN 'support.status' THEN 'support'
  WHEN 'technical.draft_title' THEN 'technical'
  ELSE NULL END;
 IF sec IS NULL OR m.permissions->>sec IS DISTINCT FROM 'direct' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_action='business.create' THEN RETURN app_private.team_create_pending_business(m.id,p_target,p_value,p_expected); END IF;
 IF p_value IS NULL OR p_expected IS NULL OR length(p_value)>500 OR length(p_expected)>500 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF sec NOT IN ('prices','addons') THEN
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
 WHEN 'commercial.estimate' THEN
  IF p_value !~ '^[0-9]{1,13}$' OR p_expected !~ '^[0-9]{1,14}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  IF p_value::numeric>1000000000000 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_sales_pipeline SET estimated_value=p_value::numeric,updated_at=now(),updated_by=m.id
   WHERE id=rid AND estimated_value=p_expected::numeric AND estimated_value IS DISTINCT FROM p_value::numeric;
 WHEN 'contract.title' THEN
  IF length(btrim(p_value)) NOT BETWEEN 1 AND 180 OR p_expected !~ '^[0-9]{1,10}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  IF p_expected::numeric NOT BETWEEN 1 AND 2147483646 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_admin_contracts SET title=btrim(p_value),revision=revision+1,updated_at=now(),updated_by=m.id
   WHERE id=rid AND status='draft' AND revision=p_expected::integer AND title IS DISTINCT FROM btrim(p_value);
 WHEN 'addon.description' THEN
  IF COALESCE(p_target,'') !~ '^[a-z0-9_]{1,80}$' OR length(btrim(p_value)) NOT BETWEEN 1 AND 500 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
  UPDATE public.app_module_catalog SET description=btrim(p_value),updated_at=now(),updated_by=NULL
   WHERE module_key=p_target AND commercial_mode='addon' AND description=p_expected AND description IS DISTINCT FROM btrim(p_value);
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
  VALUES('member',m.id,'direct.'||p_action,rid,
   jsonb_build_object('section',sec,'target',p_target) ||
   CASE WHEN p_action='commercial.estimate' THEN jsonb_build_object('before',p_expected,'after',p_value)
        WHEN p_action='contract.title' THEN jsonb_build_object('previous_revision',p_expected::integer,'revision',p_expected::integer+1)
        ELSE '{}'::jsonb END);
 RETURN jsonb_build_object('ok',TRUE);
END
$function$;

CREATE OR REPLACE FUNCTION public.app_platform_team_member_command(p_session_hash text, p_command text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE m app_private.platform_team_members%ROWTYPE; s app_private.platform_team_sessions%ROWTYPE; r app_private.platform_team_requests%ROWTYPE; mid uuid; act text; dest text; descr text; section text; records jsonb;
BEGIN
 IF NOT public.app_context_bootstrap() OR public.app_context_user_id() IS NOT NULL OR public.app_context_is_platform_admin()
   OR COALESCE(p_session_hash,'') !~ '^[a-f0-9]{64}$'
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT member_id INTO mid FROM app_private.platform_team_sessions WHERE session_hash=p_session_hash;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
 SELECT * INTO m FROM app_private.platform_team_members WHERE id=mid FOR UPDATE;
 IF NOT FOUND OR NOT m.active THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
 SELECT * INTO s FROM app_private.platform_team_sessions WHERE session_hash=p_session_hash AND member_id=mid;
 IF NOT FOUND OR s.member_revision<>m.revision OR s.expires_at<=now() THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
 IF p_command='list' THEN
   RETURN jsonb_build_object('member',app_private.team_public_member(m),'requests',COALESCE(
    (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC) FROM (SELECT * FROM app_private.platform_team_requests WHERE member_id=mid ORDER BY created_at DESC LIMIT 200) q),'[]'::jsonb));
 ELSIF p_command='read' THEN
   section:=p_input->>'section';
   IF section IS NULL OR section NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai')
      OR NOT COALESCE(m.permissions->>section IN ('read','request','direct'),FALSE)
   THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   -- Fixed projections only: no credentials, license codes, private administrator
   -- notes, tenant transactions, full backups, or arbitrary SQL are exposed.
   CASE section
     WHEN 'businesses' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT b.id,b.name,b.active,b.updated_at FROM public.businesses b
        WHERE NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
        ORDER BY b.name LIMIT 300) x;
     WHEN 'users' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT u.id,u.name,u.role,u.active,b.name AS business FROM public.app_users u JOIN public.businesses b ON b.id=u.business_id
        WHERE u.is_platform_admin=FALSE AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='user' AND t.entity_id=u.id::text AND t.restored_at IS NULL)
        ORDER BY b.name,u.name LIMIT 300) x;
     WHEN 'licenses' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT l.id,b.name AS business,l.plan,l.status,l.expires_at,l.is_trial,l.contract_reference FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id
        WHERE NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
        ORDER BY l.created_at DESC LIMIT 300) x;
     WHEN 'prices' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT plan_key,display_name,monthly_amount,setup_amount,permanent_price FROM public.app_license_plan_settings ORDER BY monthly_amount LIMIT 30) x;
     WHEN 'commercial' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT id,business_name,stage,estimated_value,next_follow_up_at FROM public.app_sales_pipeline ORDER BY updated_at DESC LIMIT 200) x;
     WHEN 'support' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT t.id,b.name AS business,t.subject,t.status,t.created_at FROM public.app_support_tickets t LEFT JOIN public.businesses b ON b.id=t.business_id
        ORDER BY t.created_at DESC LIMIT 200) x;
     WHEN 'technical' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT id,version,title,status,published_at FROM public.app_releases ORDER BY created_at DESC LIMIT 30) x;
     WHEN 'quotes' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT stage,count(*)::int AS records_count,COALESCE(sum(estimated_value),0) AS estimated_value FROM public.app_sales_pipeline GROUP BY stage ORDER BY stage) x;
     WHEN 'contracts' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT id,title,status,signed_on,revision,created_at FROM public.app_admin_contracts ORDER BY created_at DESC LIMIT 100) x;
     WHEN 'finance' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT to_char(entry_date,'YYYY-MM') AS period,entry_type,COALESCE(sum(amount),0) AS total_amount,count(*)::int AS records_count FROM public.app_admin_finance_entries WHERE entry_date>=date_trunc('month',current_date)-interval '11 months' GROUP BY 1,2 ORDER BY 1 DESC,2 LIMIT 36) x;
     WHEN 'notifications' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT type,count(*)::int AS records_count,count(*) FILTER (WHERE read_at IS NOT NULL)::int AS read_count,max(created_at) AS updated_at FROM public.app_notifications WHERE created_at>=now()-interval '30 days' GROUP BY type ORDER BY type LIMIT 100) x;
     WHEN 'analytics' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT (SELECT count(*)::int FROM public.businesses WHERE active) AS active_businesses,(SELECT count(*)::int FROM public.app_licenses WHERE status='active') AS active_licenses,(SELECT count(*)::int FROM public.app_users WHERE active AND NOT is_platform_admin) AS active_users) x;
     WHEN 'backups' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT count(*)::int AS records_count,max(created_at) AS latest_backup_at,count(*) FILTER (WHERE restored_at IS NOT NULL)::int AS restored_count FROM public.app_business_backups) x;
     WHEN 'cloud' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT captured_at,overall_status FROM public.app_health_snapshots ORDER BY captured_at DESC LIMIT 1) x;
     WHEN 'health' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT category,count(*)::int AS records_count,round(avg(duration_ms)::numeric,0) AS avg_duration_ms,max(created_at) AS updated_at FROM public.app_health_events WHERE created_at>=now()-interval '24 hours' GROUP BY category ORDER BY category LIMIT 50) x;
     WHEN 'addons' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT module_key,title,description,category,monthly_price,setup_price,active,implemented FROM public.app_module_catalog WHERE commercial_mode='addon' ORDER BY sort_order,title LIMIT 100) x;
     WHEN 'ai' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT setting_key,enabled,updated_at FROM public.app_platform_settings WHERE setting_key IN ('matt_ai','matt_ai_free') ORDER BY setting_key) x;
   END CASE;
   RETURN jsonb_build_object('section',section,'rows',records);
 ELSIF p_command='execute' THEN
   RETURN app_private.team_execute_direct(mid,p_input->>'action',p_input->>'target',p_input->>'value',p_input->>'expected');
 ELSIF p_command='submit' THEN
   act:=p_input->>'action';dest:=btrim(COALESCE(p_input->>'target',''));descr:=btrim(COALESCE(p_input->>'description',''));
   IF NOT app_private.team_can_request(m.permissions,act) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF length(dest) NOT BETWEEN 1 AND 180 OR length(descr) NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF (SELECT count(*) FROM app_private.platform_team_requests WHERE member_id=mid AND status='pending' AND expires_at>now())>=30
   THEN RETURN jsonb_build_object('error','too_many_pending'); END IF;
   INSERT INTO app_private.platform_team_requests(member_id,member_revision,action,target,description)
     VALUES(mid,m.revision,act,dest,descr) RETURNING * INTO r;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
     VALUES('member',mid,'request.submitted',r.id,jsonb_build_object('action',act));
   RETURN jsonb_build_object('request',to_jsonb(r));
 ELSIF p_command='logout' THEN
   DELETE FROM app_private.platform_team_sessions WHERE session_hash=p_session_hash;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id) VALUES('member',mid,'session.ended',mid);
   RETURN jsonb_build_object('ok',TRUE);
 ELSE RETURN jsonb_build_object('error','unsupported');
 END IF;
END
$function$;

REVOKE ALL ON FUNCTION app_private.team_valid_permissions(jsonb), app_private.team_section(text), app_private.team_can_request(jsonb,text), app_private.team_execute_direct(uuid,text,text,text,text) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_platform_team_member_command(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_platform_team_member_command(text,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('100_platform_team_expanded_direct_operations') ON CONFLICT(version) DO NOTHING;
COMMIT;
