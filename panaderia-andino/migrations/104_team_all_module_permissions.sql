-- 104: expand the permission matrix. No existing member grants are changed.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.team_valid_permissions(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p)='object' THEN
   NOT EXISTS(SELECT 1 FROM jsonb_each(p) x WHERE x.key NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai','security','team')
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
  WHEN p_action='security.review' THEN 'security'
  WHEN p_action='team.review' THEN 'team'
  WHEN p_action='technical.reconnect' THEN 'health'
  ELSE NULL END
$function$;

CREATE OR REPLACE FUNCTION app_private.team_valid_module_views(p_views jsonb,p_permissions jsonb)
 RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $f$
 BEGIN
 IF p_views IS NULL OR jsonb_typeof(p_views)<>'object' OR jsonb_typeof(p_permissions) IS DISTINCT FROM 'object' THEN RETURN FALSE; END IF;
 RETURN NOT EXISTS(SELECT 1 FROM jsonb_each(p_views) v WHERE v.key NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','security','team') OR v.value IS DISTINCT FROM '"full"'::jsonb OR COALESCE(p_permissions->>v.key,'none') NOT IN ('read','request','direct'));
 END
$f$;
CREATE OR REPLACE FUNCTION app_private.team_filter_module_views(p_views jsonb,p_permissions jsonb)
 RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $f$
 SELECT COALESCE(jsonb_object_agg(key,value),'{}'::jsonb) FROM jsonb_each(p_views) WHERE COALESCE(p_permissions->>key,'none') IN ('read','request','direct') AND key<>'ai' AND value='"full"'::jsonb
$f$;
CREATE OR REPLACE FUNCTION public.app_platform_team_member_command(p_session_hash text, p_command text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE m app_private.platform_team_members%ROWTYPE; s app_private.platform_team_sessions%ROWTYPE; r app_private.platform_team_requests%ROWTYPE; mid uuid; act text; dest text; descr text; section text; records jsonb; scoped boolean; task app_private.admin_ops_tasks%ROWTYPE; verification jsonb;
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
 SELECT COALESCE((SELECT mode='assigned' FROM app_private.admin_ops_team_scope WHERE member_id=mid),FALSE) INTO scoped;
 IF p_command='work_list' THEN
   RETURN jsonb_build_object('tasks',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.due_date NULLS LAST,x.created_at DESC) FROM
    (SELECT t.id,t.title,t.kind,t.priority,t.status,t.due_date,t.revision,t.created_at,t.completed_at,b.name AS business FROM app_private.admin_ops_tasks t LEFT JOIN public.businesses b ON b.id=t.business_id
     WHERE t.member_id=mid AND (NOT scoped OR app_private.admin_ops_business_allowed(mid,t.business_id)) ORDER BY t.due_date NULLS LAST,t.created_at DESC LIMIT 200)x),'[]'::jsonb),
    'tickets',CASE WHEN m.permissions->>'support' IN ('read','request','direct') THEN COALESCE(
    (SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT t.id,t.subject,t.status,b.name AS business,a.priority,t.created_at,a.first_resolved_at FROM app_private.admin_ops_support a JOIN public.app_support_tickets t ON t.id=a.ticket_id LEFT JOIN public.businesses b ON b.id=t.business_id
    WHERE a.member_id=mid AND (NOT scoped OR app_private.admin_ops_business_allowed(mid,t.business_id)) ORDER BY t.updated_at DESC LIMIT 100)x),'[]'::jsonb) ELSE '[]'::jsonb END);
 ELSIF p_command='work_update' THEN
   IF COALESCE(p_input->>'id','') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' OR COALESCE(p_input->>'revision','') !~ '^[0-9]{1,9}$' OR COALESCE(p_input->>'status','') NOT IN ('open','in_progress','done') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   UPDATE app_private.admin_ops_tasks t SET status=p_input->>'status',revision=revision+1,updated_at=now(),completed_at=CASE WHEN p_input->>'status'='done' THEN now() ELSE NULL END
   WHERE id=(p_input->>'id')::uuid AND member_id=mid AND revision=(p_input->>'revision')::int AND status<>'cancelled' AND status IS DISTINCT FROM p_input->>'status' AND (NOT scoped OR app_private.admin_ops_business_allowed(mid,t.business_id)) RETURNING * INTO task;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','conflict'); END IF;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details) VALUES('member',mid,'work.status',task.id,jsonb_build_object('status',task.status));
   RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='list' THEN
   RETURN jsonb_build_object('member',app_private.team_public_member(m),'scopeMode',CASE WHEN scoped THEN 'assigned' ELSE 'all' END,'requests',COALESCE(
    (SELECT jsonb_agg(to_jsonb(q) ORDER BY q.created_at DESC) FROM (SELECT * FROM app_private.platform_team_requests WHERE member_id=mid AND (NOT scoped OR member_revision=m.revision) ORDER BY created_at DESC LIMIT 200) q),'[]'::jsonb));
 ELSIF p_command='read' THEN
   section:=p_input->>'section';
   IF section IS NULL OR section NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai','security','team')
      OR NOT COALESCE(m.permissions->>section IN ('read','request','direct'),FALSE)
   THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF scoped AND section NOT IN ('businesses','users','licenses','support') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   -- Fixed projections only: no credentials, license codes, private administrator
   -- notes, tenant transactions, full backups, or arbitrary SQL are exposed.
   IF section='businesses' AND m.module_views->>'businesses'='full' THEN
     SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
      (SELECT b.id,b.name,b.active,b.updated_at,b.created_at,b.ruc,b.email,b.phone,b.owner_name,b.address,
       CASE WHEN m.permissions->>'users' IN ('read','request','direct') THEN
         (SELECT count(*)::int FROM public.app_users u WHERE u.business_id=b.id AND NOT u.is_platform_admin AND u.active AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='user' AND t.entity_id=u.id::text AND t.restored_at IS NULL)) END AS active_users,
       CASE WHEN m.permissions->>'licenses' IN ('read','request','direct') THEN
         (SELECT CASE WHEN l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=(now() AT TIME ZONE 'America/Asuncion')::date) THEN CASE WHEN l.expires_at<=(now() AT TIME ZONE 'America/Asuncion')::date+7 THEN 'expiring' ELSE 'active' END ELSE 'pending' END FROM public.app_licenses l WHERE l.business_id=b.id ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=(now() AT TIME ZONE 'America/Asuncion')::date)) DESC,l.created_at DESC,l.id DESC LIMIT 1) END AS license_state,
       CASE WHEN m.permissions->>'support' IN ('read','request','direct') THEN
         (SELECT count(*)::int FROM public.app_support_tickets t WHERE t.business_id=b.id AND t.status IN ('open','in_progress')) END AS open_tickets
       FROM public.businesses b WHERE (NOT scoped OR app_private.admin_ops_business_allowed(mid,b.id))
        AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
       ORDER BY b.name,b.id LIMIT 300)x;
     RETURN jsonb_build_object('section',section,'rows',records,'view','full','licenseVisible',COALESCE(m.permissions->>'licenses' IN ('read','request','direct'),FALSE),'usersVisible',COALESCE(m.permissions->>'users' IN ('read','request','direct'),FALSE),'supportVisible',COALESCE(m.permissions->>'support' IN ('read','request','direct'),FALSE));
   END IF;
   CASE section
     WHEN 'businesses' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT b.id,b.name,b.active,b.updated_at FROM public.businesses b
        WHERE (NOT scoped OR app_private.admin_ops_business_allowed(mid,b.id)) AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
        ORDER BY b.name LIMIT 300) x;
     WHEN 'users' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT u.id,u.name,u.role,u.active,b.name AS business FROM public.app_users u JOIN public.businesses b ON b.id=u.business_id
        WHERE (NOT scoped OR app_private.admin_ops_business_allowed(mid,u.business_id)) AND u.is_platform_admin=FALSE AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='user' AND t.entity_id=u.id::text AND t.restored_at IS NULL)
        ORDER BY b.name,u.name LIMIT 300) x;
     WHEN 'licenses' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT l.id,b.name AS business,l.plan,l.status,l.expires_at,l.is_trial,l.contract_reference FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id
        WHERE (NOT scoped OR app_private.admin_ops_business_allowed(mid,b.id)) AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
        ORDER BY l.created_at DESC LIMIT 300) x;
     WHEN 'prices' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT plan_key,display_name,monthly_amount,setup_amount,permanent_price FROM public.app_license_plan_settings ORDER BY monthly_amount LIMIT 30) x;
     WHEN 'commercial' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT id,business_name,stage,estimated_value,next_follow_up_at FROM public.app_sales_pipeline ORDER BY updated_at DESC LIMIT 200) x;
     WHEN 'support' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT t.id,b.name AS business,t.subject,t.status,t.created_at FROM public.app_support_tickets t LEFT JOIN public.businesses b ON b.id=t.business_id
        WHERE (NOT scoped OR app_private.admin_ops_business_allowed(mid,t.business_id)) ORDER BY t.created_at DESC LIMIT 200) x;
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
     WHEN 'security' THEN SELECT jsonb_build_array(jsonb_build_object('locked_accounts',(SELECT count(*)::int FROM public.app_login_attempts WHERE locked_until>now()),'security_events',(SELECT count(*)::int FROM public.app_health_events WHERE category='security' AND created_at>now()-interval '24 hours'),'active_platform_users',(SELECT count(*)::int FROM public.app_users WHERE active AND is_platform_admin))) INTO records;
     WHEN 'team' THEN SELECT jsonb_build_array(jsonb_build_object('active_members',(SELECT count(*)::int FROM app_private.platform_team_members WHERE active AND deleted_at IS NULL),'pending_members',(SELECT count(*)::int FROM app_private.platform_team_members WHERE active AND deleted_at IS NULL AND password_hash IS NULL),'pending_requests',(SELECT count(*)::int FROM app_private.platform_team_requests WHERE status='pending' AND expires_at>now()),'open_tasks',(SELECT count(*)::int FROM app_private.admin_ops_tasks WHERE status IN ('open','in_progress')))) INTO records;
   END CASE;
   IF section='backups' AND m.permissions->>'backups'='direct' THEN
     SELECT jsonb_build_object('valid_backups',count(*) FILTER(WHERE k.id IS NOT NULL AND k.checksum=encode(public.digest(convert_to(k.payload::text,'UTF8'),'sha256'),'hex')),'invalid_backups',count(*) FILTER(WHERE k.id IS NOT NULL AND k.checksum IS DISTINCT FROM encode(public.digest(convert_to(k.payload::text,'UTF8'),'sha256'),'hex')),'missing_backups',count(*) FILTER(WHERE k.id IS NULL)) INTO verification
     FROM public.businesses b LEFT JOIN LATERAL (SELECT id,checksum,payload FROM public.app_business_backups WHERE business_id=b.id ORDER BY created_at DESC,id DESC LIMIT 1) k ON TRUE WHERE b.active;
   END IF;
   RETURN jsonb_build_object('section',section,'rows',records,'verification',verification);
 ELSIF p_command='execute' THEN
   IF scoped AND NOT app_private.admin_ops_target_allowed(mid,p_input->>'action',p_input->>'target') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   RETURN app_private.team_execute_direct(mid,p_input->>'action',p_input->>'target',p_input->>'value',p_input->>'expected');
 ELSIF p_command='submit' THEN
   act:=p_input->>'action';dest:=btrim(COALESCE(p_input->>'target',''));descr:=btrim(COALESCE(p_input->>'description',''));
   IF NOT app_private.team_can_request(m.permissions,act) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF scoped AND NOT app_private.admin_ops_target_allowed(mid,act,dest) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF length(dest) NOT BETWEEN 1 AND 180 OR length(descr) NOT BETWEEN 1 AND 2000 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF (SELECT count(*) FROM app_private.platform_team_requests WHERE member_id=mid AND status='pending' AND expires_at>now())>=30
   THEN RETURN jsonb_build_object('error','too_many_pending'); END IF;
   INSERT INTO app_private.platform_team_requests(member_id,member_revision,action,target,description,expires_at)
     VALUES(mid,m.revision,act,dest,descr,now()+make_interval(hours=>COALESCE((SELECT approval_hours FROM app_private.admin_ops_team_scope WHERE member_id=mid),168))) RETURNING * INTO r;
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


REVOKE ALL ON FUNCTION app_private.team_valid_permissions(jsonb),app_private.team_section(text),app_private.team_valid_module_views(jsonb,jsonb),app_private.team_filter_module_views(jsonb,jsonb) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_platform_team_member_command(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_platform_team_member_command(text,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('104_team_all_module_permissions') ON CONFLICT(version) DO NOTHING;
COMMIT;
