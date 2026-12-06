-- Migracion fase 1: 17 areas. Aplicar primero en QA y verificar permisos.
-- Mantiene la validacion de sesion y las funciones SECURITY DEFINER existentes.
BEGIN;
CREATE OR REPLACE FUNCTION app_private.team_valid_permissions(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog'
AS $function$
 SELECT CASE WHEN jsonb_typeof(p)='object' THEN
   NOT EXISTS(SELECT 1 FROM jsonb_each(p) x WHERE x.key NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai') OR (x.key IN ('quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai') AND x.value#>>'{}'='direct')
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
  WHEN p_action='contract.create' THEN 'contracts'
  WHEN p_action='support.reply' THEN 'support'
  WHEN p_action IN ('release.propose','release.publish') THEN 'technical'
  WHEN p_action='finance.entry' THEN 'finance'
  WHEN p_action='notification.send' THEN 'notifications'
  WHEN p_action='analytics.report' THEN 'analytics'
  WHEN p_action='backup.review' THEN 'backups'
  WHEN p_action='backup.restore' THEN 'backups'
  WHEN p_action='cloud.review' THEN 'cloud'
  WHEN p_action='health.review' THEN 'health'
  WHEN p_action='addon.change' THEN 'addons'
  WHEN p_action='ai.review' THEN 'ai'
  ELSE NULL END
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
     WHEN 'contracts' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT title,status,signed_on,revision,created_at FROM public.app_admin_contracts ORDER BY created_at DESC LIMIT 100) x;
     WHEN 'finance' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT to_char(entry_date,'YYYY-MM') AS period,entry_type,COALESCE(sum(amount),0) AS total_amount,count(*)::int AS records_count FROM public.app_admin_finance_entries WHERE entry_date>=date_trunc('month',current_date)-interval '11 months' GROUP BY 1,2 ORDER BY 1 DESC,2 LIMIT 36) x;
     WHEN 'notifications' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT type,count(*)::int AS records_count,count(*) FILTER (WHERE read_at IS NOT NULL)::int AS read_count,max(created_at) AS updated_at FROM public.app_notifications WHERE created_at>=now()-interval '30 days' GROUP BY type ORDER BY type LIMIT 100) x;
     WHEN 'analytics' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT (SELECT count(*)::int FROM public.businesses WHERE active) AS active_businesses,(SELECT count(*)::int FROM public.app_licenses WHERE status='active') AS active_licenses,(SELECT count(*)::int FROM public.app_users WHERE active AND NOT is_platform_admin) AS active_users) x;
     WHEN 'backups' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT count(*)::int AS records_count,max(created_at) AS latest_backup_at,count(*) FILTER (WHERE restored_at IS NOT NULL)::int AS restored_count FROM public.app_business_backups) x;
     WHEN 'cloud' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT captured_at,overall_status FROM public.app_health_snapshots ORDER BY captured_at DESC LIMIT 1) x;
     WHEN 'health' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT category,count(*)::int AS records_count,round(avg(duration_ms)::numeric,0) AS avg_duration_ms,max(created_at) AS updated_at FROM public.app_health_events WHERE created_at>=now()-interval '24 hours' GROUP BY category ORDER BY category LIMIT 50) x;
     WHEN 'addons' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM (SELECT title,category,monthly_price,setup_price,active,implemented FROM public.app_module_catalog WHERE commercial_mode='addon' ORDER BY sort_order,title LIMIT 100) x;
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

CREATE OR REPLACE FUNCTION public.app_platform_team_owner_command(p_command text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
 m app_private.platform_team_members%ROWTYPE;
 r app_private.platform_team_requests%ROWTYPE;
 actor uuid;
 mid uuid;
 rid uuid;
 token_hash text;
 decision text;
 note text;
BEGIN
 IF NOT app_private.team_is_owner() THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 actor:=public.app_context_user_id();
 IF p_command='list' THEN
   RETURN jsonb_build_object(
    'areasVersion',2,
    'members',COALESCE((SELECT jsonb_agg(app_private.team_public_member(x) ORDER BY x.created_at DESC) FROM app_private.platform_team_members x WHERE x.deleted_at IS NULL),'[]'::jsonb),
    'requests',COALESCE((SELECT jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC) FROM (SELECT q.*,t.name AS requester_name FROM app_private.platform_team_requests q JOIN app_private.platform_team_members t ON t.id=q.member_id ORDER BY q.created_at DESC LIMIT 300) x),'[]'::jsonb),
    'history',COALESCE((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id DESC) FROM (SELECT * FROM app_private.platform_team_audit ORDER BY id DESC LIMIT 200) a),'[]'::jsonb));
 ELSIF p_command='invite' THEN
   token_hash:=p_input->>'invitationHash';
   IF token_hash IS NULL OR token_hash !~ '^[a-f0-9]{64}$' OR NOT COALESCE(app_private.team_valid_permissions(p_input->'permissions'),FALSE)
      OR COALESCE(p_input->>'role','') NOT IN ('administrator','commercial','support','technical')
      OR length(btrim(COALESCE(p_input->>'name',''))) NOT BETWEEN 1 AND 100
      OR length(COALESCE(p_input->>'email',''))>254 OR lower(btrim(COALESCE(p_input->>'email',''))) !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF EXISTS(SELECT 1 FROM public.app_users u WHERE lower(u.email)=lower(btrim(p_input->>'email')))
   THEN RETURN jsonb_build_object('error','email_in_use'); END IF;
   INSERT INTO app_private.platform_team_members(name,email,role,permissions,invitation_hash,invitation_expires_at)
    VALUES(btrim(p_input->>'name'),lower(btrim(p_input->>'email')),p_input->>'role',p_input->'permissions',token_hash,now()+interval '24 hours')
    ON CONFLICT(email) DO UPDATE SET name=EXCLUDED.name,role=EXCLUDED.role,permissions=EXCLUDED.permissions,active=TRUE,invitation_hash=EXCLUDED.invitation_hash,invitation_expires_at=EXCLUDED.invitation_expires_at,password_hash=NULL,deleted_at=NULL,revision=app_private.platform_team_members.revision+1,updated_at=now() WHERE app_private.platform_team_members.deleted_at IS NOT NULL RETURNING * INTO m;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','email_in_use'); END IF;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id) VALUES('owner',actor,'member.invited',m.id);
   RETURN jsonb_build_object('member',app_private.team_public_member(m),'expiresAt',m.invitation_expires_at);
 ELSIF p_command IN ('update','reinvite','suspend','reactivate','delete') THEN
   IF COALESCE(p_input->>'memberId','') !~ '^[0-9a-fA-F-]{36}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   mid:=(p_input->>'memberId')::uuid;
   SELECT * INTO m FROM app_private.platform_team_members WHERE id=mid AND deleted_at IS NULL FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
   IF p_command='update' AND (NOT COALESCE(app_private.team_valid_permissions(p_input->'permissions'),FALSE)
      OR COALESCE(p_input->>'role','') NOT IN ('administrator','commercial','support','technical'))
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF p_command='reinvite' AND (NOT m.active OR COALESCE(p_input->>'invitationHash','') !~ '^[a-f0-9]{64}$')
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   UPDATE app_private.platform_team_members SET
     role=CASE WHEN p_command='update' THEN p_input->>'role' ELSE role END,
     permissions=CASE WHEN p_command='update' THEN p_input->'permissions' ELSE permissions END,
     active=CASE WHEN p_command IN ('suspend','delete') THEN FALSE WHEN p_command='reactivate' THEN TRUE ELSE active END,
     invitation_hash=CASE WHEN p_command='reinvite' THEN p_input->>'invitationHash' ELSE NULL END,
     invitation_expires_at=CASE WHEN p_command='reinvite' THEN now()+interval '24 hours' ELSE NULL END,
     password_hash=CASE WHEN p_command IN ('reinvite','delete') THEN NULL ELSE password_hash END,
     deleted_at=CASE WHEN p_command='delete' THEN now() ELSE deleted_at END,
     revision=revision+1,updated_at=now() WHERE id=mid RETURNING * INTO m;
   DELETE FROM app_private.platform_team_sessions WHERE member_id=mid;
   UPDATE app_private.platform_team_requests SET status='revoked',decided_at=now(),decided_by=actor,decision_note='Acceso o permisos del integrante modificados'
     WHERE member_id=mid AND (status='pending' OR (status='authorized' AND applied_at IS NULL));
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
     VALUES('owner',actor,'member.'||p_command,mid,jsonb_build_object('revision',m.revision));
   RETURN jsonb_build_object('member',app_private.team_public_member(m),'expiresAt',m.invitation_expires_at);
 ELSIF p_command='decide' THEN
   IF COALESCE(p_input->>'requestId','') !~ '^[0-9a-fA-F-]{36}$' OR COALESCE(p_input->>'decision','') NOT IN ('authorized','rejected')
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   rid:=(p_input->>'requestId')::uuid;decision:=p_input->>'decision';note:=left(btrim(COALESCE(p_input->>'note','')),1000);
   SELECT member_id INTO mid FROM app_private.platform_team_requests WHERE id=rid;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
   -- All write paths lock member first, then request, to serialize revocation/approval.
   SELECT * INTO m FROM app_private.platform_team_members WHERE id=mid FOR UPDATE;
   SELECT * INTO r FROM app_private.platform_team_requests WHERE id=rid FOR UPDATE;
   IF NOT FOUND OR r.status<>'pending' THEN RETURN jsonb_build_object('error','conflict'); END IF;
   IF r.expires_at<=now() THEN
     UPDATE app_private.platform_team_requests SET status='expired',decided_at=now() WHERE id=rid;
     RETURN jsonb_build_object('error','expired');
   END IF;
   IF NOT m.active OR m.revision<>r.member_revision OR NOT app_private.team_can_request(m.permissions,r.action)
   THEN RETURN jsonb_build_object('error','revoked'); END IF;
   UPDATE app_private.platform_team_requests SET status=decision,decided_at=now(),decided_by=actor,decision_note=note WHERE id=rid RETURNING * INTO r;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
     VALUES('owner',actor,'request.'||decision,r.id,jsonb_build_object('action',r.action,'memberId',mid));
   -- Authorization is a recorded decision, NOT execution of a business mutation.
   RETURN jsonb_build_object('request',to_jsonb(r),'executed',FALSE);
 ELSIF p_command='mark_applied' THEN
   IF COALESCE(p_input->>'requestId','') !~ '^[0-9a-fA-F-]{36}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   rid:=(p_input->>'requestId')::uuid;
   SELECT member_id INTO mid FROM app_private.platform_team_requests WHERE id=rid;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
   SELECT * INTO m FROM app_private.platform_team_members WHERE id=mid FOR UPDATE;
   SELECT * INTO r FROM app_private.platform_team_requests WHERE id=rid FOR UPDATE;
   IF NOT FOUND OR r.status<>'authorized' OR r.applied_at IS NOT NULL THEN RETURN jsonb_build_object('error','conflict'); END IF;
   IF NOT m.active OR m.revision<>r.member_revision OR NOT app_private.team_can_request(m.permissions,r.action) THEN RETURN jsonb_build_object('error','revoked'); END IF;
   UPDATE app_private.platform_team_requests SET applied_at=now(),applied_by=actor WHERE id=rid RETURNING * INTO r;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
    VALUES('owner',actor,'request.marked_manually_applied',rid,jsonb_build_object('action',r.action));
   RETURN jsonb_build_object('request',to_jsonb(r),'executed',FALSE,'manuallyConfirmed',TRUE);
 ELSE RETURN jsonb_build_object('error','unsupported');
 END IF;
END
$function$;
COMMIT;
