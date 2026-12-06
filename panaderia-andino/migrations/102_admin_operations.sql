-- 102: additional administration, never grants team members platform-admin privileges.
BEGIN;
CREATE TABLE IF NOT EXISTS app_private.admin_ops_team_scope(
 member_id uuid PRIMARY KEY REFERENCES app_private.platform_team_members(id) ON DELETE CASCADE,
 mode text NOT NULL CHECK(mode IN ('all','assigned')),approval_hours integer NOT NULL DEFAULT 168 CHECK(approval_hours BETWEEN 1 AND 168),updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS app_private.admin_ops_business_scope(
 member_id uuid NOT NULL REFERENCES app_private.platform_team_members(id) ON DELETE CASCADE,
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,PRIMARY KEY(member_id,business_id));
CREATE TABLE IF NOT EXISTS app_private.admin_ops_tasks(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), member_id uuid REFERENCES app_private.platform_team_members(id) ON DELETE SET NULL,
 business_id uuid REFERENCES public.businesses(id) ON DELETE CASCADE,title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 180),
 kind text NOT NULL DEFAULT 'task' CHECK(kind IN ('task','renewal')),priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','in_progress','done','cancelled')),due_date date,revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now(),completed_at timestamptz,
 CHECK(kind<>'renewal' OR (business_id IS NOT NULL AND due_date IS NOT NULL)));
CREATE INDEX IF NOT EXISTS admin_ops_tasks_member_idx ON app_private.admin_ops_tasks(member_id,status,due_date);
CREATE TABLE IF NOT EXISTS app_private.admin_ops_support(
 ticket_id uuid PRIMARY KEY REFERENCES public.app_support_tickets(id) ON DELETE CASCADE,member_id uuid REFERENCES app_private.platform_team_members(id) ON DELETE SET NULL,
 priority text NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),first_resolved_at timestamptz,updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS app_private.admin_ops_templates(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),title text NOT NULL CHECK(length(btrim(title)) BETWEEN 1 AND 100),message text NOT NULL CHECK(length(btrim(message)) BETWEEN 1 AND 1500),created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS app_private.admin_ops_contract_links(
 contract_id uuid PRIMARY KEY REFERENCES public.app_admin_contracts(id) ON DELETE CASCADE,business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,linked_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS app_private.admin_ops_daily_events(kind text NOT NULL,event_date date NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(kind,event_date));
DO $security$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['admin_ops_team_scope','admin_ops_business_scope','admin_ops_tasks','admin_ops_support','admin_ops_templates','admin_ops_contract_links','admin_ops_daily_events'] LOOP
  EXECUTE format('ALTER TABLE app_private.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE app_private.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON TABLE app_private.%I FROM PUBLIC,mattsystem_app',t);
 END LOOP;
END $security$;

CREATE OR REPLACE FUNCTION app_private.admin_ops_business_allowed(p_member uuid,p_business uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 SELECT p_business IS NOT NULL AND EXISTS(SELECT 1 FROM app_private.admin_ops_business_scope s JOIN public.businesses b ON b.id=s.business_id WHERE s.member_id=p_member AND s.business_id=p_business AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
$f$;
CREATE OR REPLACE FUNCTION app_private.admin_ops_target_allowed(p_member uuid,p_action text,p_target text)
 RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 DECLARE rid uuid; bid uuid;
 BEGIN
 IF COALESCE(p_target,'') !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN RETURN FALSE; END IF;
 rid:=p_target::uuid;
 CASE
 WHEN p_action IN ('business.rename','business.update','business.deactivate','business.delete','user.create') THEN bid:=rid;
 WHEN p_action IN ('user.set_active','user.update') THEN SELECT business_id INTO bid FROM public.app_users WHERE id=rid AND NOT is_platform_admin;
 WHEN p_action IN ('license.reference','license.change') THEN SELECT business_id INTO bid FROM public.app_licenses WHERE id=rid;
 WHEN p_action IN ('support.status','support.reply') THEN SELECT business_id INTO bid FROM public.app_support_tickets WHERE id=rid;
 ELSE RETURN FALSE;
 END CASE;
 RETURN app_private.admin_ops_business_allowed(p_member,bid);
 END
$f$;

CREATE OR REPLACE FUNCTION app_private.admin_ops_monthly_report()
 RETURNS TABLE(license_id uuid,business_id uuid,business text,period_start date,due_date date,expected numeric,allocated numeric,unallocated_payments bigint,state text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 WITH clock AS (SELECT (now() AT TIME ZONE 'America/Asuncion')::date AS today),
 months AS (SELECT generate_series(date_trunc('month',today::timestamp)-interval '2 months',date_trunc('month',today::timestamp),interval '1 month')::date AS month,today FROM clock),
 due AS (SELECT l.id,l.business_id,b.name,m.month,m.today,greatest(m.month+(l.billing_day-1),l.sold_at) AS due,l.monthly_amount
 FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id CROSS JOIN months m
 WHERE b.active AND l.status='active' AND l.license_type='subscription' AND l.billing_cycle='monthly' AND NOT l.is_trial AND l.monthly_amount>0 AND l.sold_at IS NOT NULL
 AND l.sold_at<(m.month+interval '1 month')::date AND (l.expires_at IS NULL OR l.expires_at>=greatest(m.month+(l.billing_day-1),l.sold_at))
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)),
 payments AS (SELECT d.*,COALESCE((SELECT sum(p.amount) FROM public.app_license_payments p WHERE p.license_id=d.id AND p.payment_type='monthly' AND p.period_start>=d.month AND p.period_start<(d.month+interval '1 month')::date AND p.period_end IS NOT NULL AND p.period_end>=p.period_start),0) AS paid,
 (SELECT count(*) FROM public.app_license_payments p WHERE p.license_id=d.id AND p.payment_type='monthly' AND (p.period_start IS NULL OR p.period_end IS NULL OR p.period_end<p.period_start)) AS ambiguous FROM due d)
 SELECT id,business_id,name,month,due,monthly_amount,paid,ambiguous,CASE WHEN paid>=monthly_amount THEN 'paid' WHEN ambiguous>0 THEN 'review' WHEN due<today THEN 'overdue' WHEN due=today THEN 'due' ELSE 'upcoming' END FROM payments
$f$;
CREATE OR REPLACE FUNCTION app_private.admin_ops_track_support() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
 BEGIN
 IF NEW.status IN ('resolved','closed') AND OLD.status NOT IN ('resolved','closed') THEN
 INSERT INTO app_private.admin_ops_support(ticket_id,first_resolved_at) VALUES(NEW.id,now()) ON CONFLICT(ticket_id) DO UPDATE SET first_resolved_at=COALESCE(app_private.admin_ops_support.first_resolved_at,EXCLUDED.first_resolved_at),updated_at=now();
 END IF; RETURN NEW;
 END
$f$;
DROP TRIGGER IF EXISTS admin_ops_support_resolution ON public.app_support_tickets;
CREATE TRIGGER admin_ops_support_resolution AFTER UPDATE OF status ON public.app_support_tickets FOR EACH ROW EXECUTE FUNCTION app_private.admin_ops_track_support();
CREATE OR REPLACE FUNCTION app_private.admin_ops_session_notice() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
 BEGIN
 IF EXISTS(SELECT 1 FROM public.app_users WHERE id=NEW.user_id AND is_platform_admin AND active) THEN
 INSERT INTO public.app_notifications(business_id,user_id,type,title,message) VALUES(NULL,NEW.user_id,'system_activity','Nueva sesión registrada','Se registró una sesión de administración en '||NEW.label||'. Si no la reconocés, revisá Mis dispositivos.');
 END IF; RETURN NEW;
 END
$f$;
DROP TRIGGER IF EXISTS admin_ops_session_notice ON app_private.personal_login_sessions;
CREATE TRIGGER admin_ops_session_notice AFTER INSERT ON app_private.personal_login_sessions FOR EACH ROW EXECUTE FUNCTION app_private.admin_ops_session_notice();

CREATE OR REPLACE FUNCTION public.app_admin_ops_daily() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
 DECLARE today date:=(now() AT TIME ZONE 'America/Asuncion')::date; pending int; review int; upcoming int; renewals int; sent int;
 BEGIN
 IF NOT public.app_context_is_valid() OR NOT public.app_context_is_platform_admin() OR public.app_context_user_id() IS NOT NULL THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 INSERT INTO app_private.admin_ops_daily_events(kind,event_date) VALUES('billing_and_renewal',today) ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',TRUE,'duplicate',TRUE,'sent',0); END IF;
 SELECT count(*) FILTER(WHERE state IN ('due','overdue')),count(*) FILTER(WHERE state='review'),count(*) FILTER(WHERE state='upcoming' AND due_date<=today+3) INTO pending,review,upcoming FROM app_private.admin_ops_monthly_report();
 SELECT count(*) INTO renewals FROM app_private.admin_ops_tasks WHERE kind='renewal' AND status IN ('open','in_progress') AND due_date<=today+3;
 IF pending+review+upcoming+renewals=0 THEN RETURN jsonb_build_object('ok',TRUE,'sent',0); END IF;
 INSERT INTO public.app_notifications(business_id,user_id,type,title,message) SELECT NULL,id,'system_activity','Seguimiento de cobros y renovaciones',
 'Pendientes o vencidos: '||pending||'. Revisar pagos sin período: '||review||'. Próximos cobros (3 días): '||upcoming||'. Renovaciones programadas: '||renewals||'. Consultá Licencias.' FROM public.app_users WHERE is_platform_admin AND active;
 GET DIAGNOSTICS sent=ROW_COUNT; RETURN jsonb_build_object('ok',TRUE,'sent',sent);
 END
$f$;

CREATE OR REPLACE FUNCTION public.app_admin_ops(p_command text,p_input jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
 DECLARE actor uuid:=public.app_context_user_id(); mid uuid; bid uuid; rid uuid; scope_mode_value text; hours int; result jsonb; task app_private.admin_ops_tasks%ROWTYPE; ids uuid[]; target_status text; prio text; kind text; due date; query text;
 BEGIN
 IF NOT app_private.team_is_owner() THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_input IS NULL OR jsonb_typeof(p_input)<>'object' OR octet_length(p_input::text)>20000 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF p_command='directory' THEN
 query:=left(btrim(COALESCE(p_input->>'search','')),120);
 RETURN jsonb_build_object('businesses',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT b.id,b.name,b.active FROM public.businesses b WHERE (query='' OR position(lower(query) IN lower(b.name))>0) AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) ORDER BY b.name,b.id LIMIT 500)x),'[]'::jsonb));
 ELSIF p_command='team' THEN
 RETURN jsonb_build_object('members',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM
 (SELECT m.id,m.name,m.active,m.role,COALESCE(s.mode,'all') AS scope_mode,COALESCE(s.approval_hours,168) AS approval_hours,
 COALESCE((SELECT jsonb_agg(b.id) FROM app_private.admin_ops_business_scope a JOIN public.businesses b ON b.id=a.business_id WHERE a.member_id=m.id),'[]'::jsonb) AS business_ids,
 (SELECT count(*) FROM app_private.admin_ops_tasks t WHERE t.member_id=m.id AND t.status IN ('open','in_progress')) AS open_tasks,
 (SELECT count(*) FROM app_private.admin_ops_tasks t WHERE t.member_id=m.id AND t.status='done' AND t.completed_at>=now()-interval '30 days') AS completed_30d,
 (SELECT count(*) FROM app_private.platform_team_audit a WHERE a.actor_kind='member' AND a.actor_id=m.id AND a.action LIKE 'direct.%' AND a.created_at>=now()-interval '30 days') AS direct_30d
 FROM app_private.platform_team_members m LEFT JOIN app_private.admin_ops_team_scope s ON s.member_id=m.id WHERE m.deleted_at IS NULL ORDER BY m.name LIMIT 200)x),'[]'::jsonb),
 'tasks',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT t.*,m.name AS member,b.name AS business FROM app_private.admin_ops_tasks t LEFT JOIN app_private.platform_team_members m ON m.id=t.member_id LEFT JOIN public.businesses b ON b.id=t.business_id ORDER BY t.due_date NULLS LAST,t.created_at DESC LIMIT 250)x),'[]'::jsonb));
 ELSIF p_command='scope_save' THEN
 mid:=(p_input->>'memberId')::uuid; scope_mode_value:=p_input->>'mode'; hours:=(p_input->>'approvalHours')::int;
 IF mid IS NULL OR scope_mode_value IS NULL OR scope_mode_value NOT IN ('all','assigned') OR hours IS NULL OR hours NOT BETWEEN 1 AND 168 OR jsonb_typeof(p_input->'businessIds') IS DISTINCT FROM 'array' OR jsonb_array_length(p_input->'businessIds')>500 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 PERFORM 1 FROM app_private.platform_team_members WHERE id=mid AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT COALESCE(array_agg(DISTINCT value::uuid),'{}'::uuid[]) INTO ids FROM jsonb_array_elements_text(p_input->'businessIds');
 IF scope_mode_value='all' AND cardinality(ids)>0 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF EXISTS(SELECT 1 FROM unnest(ids) i WHERE NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=i AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))) THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 INSERT INTO app_private.admin_ops_team_scope(member_id,mode,approval_hours) VALUES(mid,scope_mode_value,hours) ON CONFLICT(member_id) DO UPDATE SET mode=EXCLUDED.mode,approval_hours=EXCLUDED.approval_hours,updated_at=now();
 DELETE FROM app_private.admin_ops_business_scope WHERE member_id=mid;
 INSERT INTO app_private.admin_ops_business_scope(member_id,business_id) SELECT mid,i FROM unnest(ids)i;
 UPDATE app_private.platform_team_members SET revision=revision+1,updated_at=now() WHERE id=mid;
 DELETE FROM app_private.platform_team_sessions WHERE member_id=mid;
 UPDATE app_private.platform_team_requests SET status='revoked',decided_at=now(),decided_by=actor,decision_note='Alcance o vigencia modificados' WHERE member_id=mid AND (status='pending' OR (status='authorized' AND applied_at IS NULL));
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details) VALUES('owner',actor,'member.scope',mid,jsonb_build_object('mode',scope_mode_value,'business_count',cardinality(ids),'approval_hours',hours));
 RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='task_create' THEN
 mid:=NULLIF(p_input->>'memberId','')::uuid; bid:=NULLIF(p_input->>'businessId','')::uuid; prio:=p_input->>'priority'; kind:=p_input->>'kind'; due:=NULLIF(p_input->>'dueDate','')::date;
 IF length(btrim(COALESCE(p_input->>'title',''))) NOT BETWEEN 1 AND 180 OR prio IS NULL OR prio NOT IN ('low','normal','high','urgent') OR kind IS NULL OR kind NOT IN ('task','renewal') OR (kind='renewal' AND (bid IS NULL OR due IS NULL)) THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF bid IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=bid AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)) THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF mid IS NOT NULL THEN
 PERFORM 1 FROM app_private.platform_team_members WHERE id=mid AND active AND deleted_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF EXISTS(SELECT 1 FROM app_private.admin_ops_team_scope WHERE member_id=mid AND mode='assigned') AND NOT app_private.admin_ops_business_allowed(mid,bid) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 END IF;
 INSERT INTO app_private.admin_ops_tasks(member_id,business_id,title,kind,priority,due_date) VALUES(mid,bid,btrim(p_input->>'title'),kind,prio,due) RETURNING * INTO task;
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details) VALUES('owner',actor,'work.created',task.id,jsonb_build_object('kind',kind,'memberId',mid));
 RETURN jsonb_build_object('ok',TRUE,'id',task.id);
 ELSIF p_command='task_status' THEN
 rid:=(p_input->>'id')::uuid; target_status:=p_input->>'status';
 IF target_status IS NULL OR target_status NOT IN ('open','in_progress','done','cancelled') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 UPDATE app_private.admin_ops_tasks SET status=target_status,revision=revision+1,updated_at=now(),completed_at=CASE WHEN target_status='done' THEN now() ELSE NULL END WHERE id=rid AND revision=(p_input->>'revision')::int AND status IS DISTINCT FROM target_status RETURNING * INTO task;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','conflict'); END IF;
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details) VALUES('owner',actor,'work.status',rid,jsonb_build_object('status',target_status));
 RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='billing' THEN
 RETURN jsonb_build_object('items',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT * FROM app_private.admin_ops_monthly_report() ORDER BY due_date DESC,business LIMIT 1500)x),'[]'::jsonb),
 'totals',(SELECT jsonb_build_object('monthly_projection',COALESCE(sum(expected) FILTER(WHERE period_start=date_trunc('month',now() AT TIME ZONE 'America/Asuncion')::date),0),'allocated_current',COALESCE(sum(LEAST(allocated,expected)) FILTER(WHERE period_start=date_trunc('month',now() AT TIME ZONE 'America/Asuncion')::date),0),'estimated_overdue',COALESCE(sum(GREATEST(expected-allocated,0)) FILTER(WHERE state='overdue'),0),'review_count',count(*) FILTER(WHERE state='review'),'rows',count(*)) FROM app_private.admin_ops_monthly_report()));
 ELSIF p_command='business' THEN
 bid:=(p_input->>'businessId')::uuid;
 SELECT jsonb_build_object('id',b.id,'name',b.name,'active',b.active,'ruc',b.ruc,'email',b.email,'phone',b.phone,'owner_name',b.owner_name,'created_at',b.created_at) INTO result FROM public.businesses b WHERE b.id=bid AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL);
 IF result IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
 RETURN jsonb_build_object('business',result,
 'licenses',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id,plan,status,license_type,billing_cycle,monthly_amount,annual_amount,expires_at,is_trial,contract_reference FROM public.app_licenses WHERE business_id=bid ORDER BY created_at DESC LIMIT 60)x),'[]'::jsonb),
 'users',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id,name,role,active,last_seen_at FROM public.app_users WHERE business_id=bid AND NOT is_platform_admin ORDER BY name LIMIT 200)x),'[]'::jsonb),
 'payments',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT p.amount,p.payment_type,p.paid_at,p.period_start,p.period_end,p.reference FROM public.app_license_payments p JOIN public.app_licenses l ON l.id=p.license_id WHERE l.business_id=bid ORDER BY p.paid_at DESC LIMIT 100)x),'[]'::jsonb),
 'contracts',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT c.id,c.title,c.status,c.signed_on,c.revision FROM app_private.admin_ops_contract_links k JOIN public.app_admin_contracts c ON c.id=k.contract_id WHERE k.business_id=bid ORDER BY c.updated_at DESC LIMIT 100)x),'[]'::jsonb),
 'quotes',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id,prospect_name,status,valid_until,monthly_amount FROM public.app_quotations WHERE business_id=bid ORDER BY created_at DESC LIMIT 100)x),'[]'::jsonb),
 'addons',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT a.module_key,c.title,a.contracted,a.enabled,a.status FROM public.app_business_addons a LEFT JOIN public.app_module_catalog c ON c.module_key=a.module_key WHERE a.business_id=bid)x),'[]'::jsonb),
 'devices',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT d.label,u.name AS user_name,d.first_seen_at,d.last_seen_at,d.revoked_at FROM public.app_device_registrations d LEFT JOIN public.app_users u ON u.id=d.user_id WHERE d.business_id=bid ORDER BY d.last_seen_at DESC LIMIT 100)x),'[]'::jsonb),
 'sessions',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT s.label,u.name AS user_name,s.last_seen_at,s.expires_at FROM app_private.personal_login_sessions s JOIN public.app_users u ON u.id=s.user_id WHERE u.business_id=bid AND u.active AND s.revoked_at IS NULL AND s.expires_at>now() AND s.session_version=u.session_version ORDER BY s.last_seen_at DESC LIMIT 100)x),'[]'::jsonb),
 'tickets',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT t.id,t.subject,t.status,t.created_at,a.priority,m.name AS assigned_to FROM public.app_support_tickets t LEFT JOIN app_private.admin_ops_support a ON a.ticket_id=t.id LEFT JOIN app_private.platform_team_members m ON m.id=a.member_id WHERE t.business_id=bid ORDER BY t.created_at DESC LIMIT 100)x),'[]'::jsonb),
 'history',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT action,entity_type,created_at FROM public.app_audit_logs WHERE business_id=bid ORDER BY id DESC LIMIT 80)x),'[]'::jsonb));
 ELSIF p_command='contracts' THEN
 RETURN jsonb_build_object('contracts',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT c.id,c.title,c.client_name,c.status,k.business_id FROM public.app_admin_contracts c LEFT JOIN app_private.admin_ops_contract_links k ON k.contract_id=c.id ORDER BY c.updated_at DESC LIMIT 300)x),'[]'::jsonb));
 ELSIF p_command='contract_link' THEN
 rid:=(p_input->>'contractId')::uuid; bid:=(p_input->>'businessId')::uuid;
 IF NOT EXISTS(SELECT 1 FROM public.app_admin_contracts WHERE id=rid) OR NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=bid AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)) THEN RETURN jsonb_build_object('error','not_found'); END IF;
 INSERT INTO app_private.admin_ops_contract_links(contract_id,business_id) VALUES(rid,bid) ON CONFLICT(contract_id) DO NOTHING;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','conflict'); END IF;
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id) VALUES(bid,actor,'admin.contract_linked','contract',rid::text);
 RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='support' THEN
 RETURN jsonb_build_object('tickets',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM
 (SELECT t.id,t.subject,t.status,t.created_at,t.updated_at,b.name AS business,COALESCE(a.priority,'normal') AS priority,a.member_id,m.name AS assigned_to,a.first_resolved_at,
 CASE WHEN a.first_resolved_at IS NOT NULL THEN round(extract(epoch FROM (a.first_resolved_at-t.created_at))/3600,2) ELSE NULL END AS resolution_hours
 FROM public.app_support_tickets t LEFT JOIN app_private.admin_ops_support a ON a.ticket_id=t.id LEFT JOIN app_private.platform_team_members m ON m.id=a.member_id LEFT JOIN public.businesses b ON b.id=t.business_id ORDER BY CASE WHEN t.status IN ('open','in_progress') THEN 0 ELSE 1 END,CASE COALESCE(a.priority,'normal') WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,t.created_at DESC LIMIT 300)x),'[]'::jsonb),
 'templates',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT id,title,message FROM app_private.admin_ops_templates ORDER BY title LIMIT 100)x),'[]'::jsonb),
 'metrics',(SELECT jsonb_build_object('resolved_measured',count(*),'average_hours',round(avg(extract(epoch FROM(a.first_resolved_at-t.created_at))/3600),2)) FROM app_private.admin_ops_support a JOIN public.app_support_tickets t ON t.id=a.ticket_id WHERE a.first_resolved_at IS NOT NULL AND a.first_resolved_at>=now()-interval '30 days'));
 ELSIF p_command='support_assign' THEN
 rid:=(p_input->>'ticketId')::uuid;mid:=NULLIF(p_input->>'memberId','')::uuid;prio:=p_input->>'priority';
 IF prio IS NULL OR prio NOT IN ('low','normal','high','urgent') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 SELECT business_id INTO bid FROM public.app_support_tickets WHERE id=rid;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 IF mid IS NOT NULL THEN
 PERFORM 1 FROM app_private.platform_team_members WHERE id=mid AND active AND deleted_at IS NULL AND permissions->>'support' IN ('read','request','direct') FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF EXISTS(SELECT 1 FROM app_private.admin_ops_team_scope WHERE member_id=mid AND mode='assigned') AND NOT app_private.admin_ops_business_allowed(mid,bid) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 END IF;
 INSERT INTO app_private.admin_ops_support(ticket_id,member_id,priority) VALUES(rid,mid,prio) ON CONFLICT(ticket_id) DO UPDATE SET member_id=EXCLUDED.member_id,priority=EXCLUDED.priority,updated_at=now();
 INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,actor,'support.assigned','ticket',rid::text,jsonb_build_object('priority',prio,'memberId',mid));
 RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='template_create' THEN
 IF length(btrim(COALESCE(p_input->>'title',''))) NOT BETWEEN 1 AND 100 OR length(btrim(COALESCE(p_input->>'message',''))) NOT BETWEEN 1 AND 1500 OR (SELECT count(*) FROM app_private.admin_ops_templates)>=100 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 INSERT INTO app_private.admin_ops_templates(title,message) VALUES(btrim(p_input->>'title'),btrim(p_input->>'message')) RETURNING id INTO rid;
 INSERT INTO public.app_audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(actor,'support.template_created','support_template',rid::text);
 RETURN jsonb_build_object('ok',TRUE,'id',rid);
 ELSIF p_command='template_delete' THEN
 rid:=(p_input->>'id')::uuid; DELETE FROM app_private.admin_ops_templates WHERE id=rid;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 INSERT INTO public.app_audit_logs(actor_user_id,action,entity_type,entity_id) VALUES(actor,'support.template_deleted','support_template',rid::text);
 RETURN jsonb_build_object('ok',TRUE);
 ELSIF p_command='security' THEN
 RETURN jsonb_build_object('sessions',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM (SELECT s.label,s.first_seen_at,s.last_seen_at,s.expires_at,s.revoked_at FROM app_private.personal_login_sessions s WHERE s.user_id=actor AND s.first_seen_at>=now()-interval '30 days' ORDER BY s.first_seen_at DESC LIMIT 100)x),'[]'::jsonb),'failed_24h',(SELECT count(*) FROM public.app_audit_logs WHERE action IN ('auth.login_failed','auth.login_blocked') AND created_at>=now()-interval '24 hours'));
 ELSIF p_command='health' THEN
 RETURN jsonb_build_object('backups',COALESCE((SELECT jsonb_agg(to_jsonb(x)) FROM
 (SELECT b.id,b.name,k.created_at AS latest_at,CASE WHEN k.id IS NULL THEN 'missing' WHEN k.checksum IS DISTINCT FROM encode(public.digest(convert_to(k.payload::text,'UTF8'),'sha256'),'hex') THEN 'invalid' WHEN k.created_at<now()-interval '36 hours' THEN 'stale' ELSE 'verified' END AS status
 FROM public.businesses b LEFT JOIN LATERAL (SELECT id,created_at,checksum,payload FROM public.app_business_backups WHERE business_id=b.id ORDER BY created_at DESC,id DESC LIMIT 1) k ON TRUE
 WHERE b.active AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) ORDER BY b.name LIMIT 500)x),'[]'::jsonb),
 'daily_check',(SELECT jsonb_build_object('at',captured_at,'status',overall_status) FROM public.app_health_snapshots ORDER BY captured_at DESC LIMIT 1),
 'errors_24h',(SELECT count(*) FROM public.app_health_events WHERE category IN ('js_error','promise_rejection','api_error') AND created_at>=now()-interval '24 hours'),'backup_check_note','Checksum de la última copia por negocio. No equivale a una restauración real.');
 ELSE RETURN jsonb_build_object('error','unsupported');
 END IF;
 EXCEPTION WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range OR check_violation OR foreign_key_violation THEN RETURN jsonb_build_object('error','invalid_input');
 END
$f$;

CREATE OR REPLACE FUNCTION public.app_platform_team_member_command(p_session_hash text, p_command text, p_input jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE m app_private.platform_team_members%ROWTYPE; s app_private.platform_team_sessions%ROWTYPE; r app_private.platform_team_requests%ROWTYPE; mid uuid; act text; dest text; descr text; section text; records jsonb; scoped boolean; task app_private.admin_ops_tasks%ROWTYPE;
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
   IF section IS NULL OR section NOT IN ('businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai')
      OR NOT COALESCE(m.permissions->>section IN ('read','request','direct'),FALSE)
   THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF scoped AND section NOT IN ('businesses','users','licenses','support') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   -- Fixed projections only: no credentials, license codes, private administrator
   -- notes, tenant transactions, full backups, or arbitrary SQL are exposed.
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
   END CASE;
   RETURN jsonb_build_object('section',section,'rows',records);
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
   IF r.expires_at<=now() THEN UPDATE app_private.platform_team_requests SET status='expired',decided_at=now() WHERE id=rid; RETURN jsonb_build_object('error','expired'); END IF;
   IF NOT m.active OR m.revision<>r.member_revision OR NOT app_private.team_can_request(m.permissions,r.action) THEN RETURN jsonb_build_object('error','revoked'); END IF;
   UPDATE app_private.platform_team_requests SET applied_at=now(),applied_by=actor WHERE id=rid RETURNING * INTO r;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id,details)
    VALUES('owner',actor,'request.marked_manually_applied',rid,jsonb_build_object('action',r.action));
   RETURN jsonb_build_object('request',to_jsonb(r),'executed',FALSE,'manuallyConfirmed',TRUE);
 ELSE RETURN jsonb_build_object('error','unsupported');
 END IF;
END
$function$;

REVOKE ALL ON FUNCTION app_private.admin_ops_business_allowed(uuid,uuid),app_private.admin_ops_target_allowed(uuid,text,text),app_private.admin_ops_monthly_report(),app_private.admin_ops_track_support(),app_private.admin_ops_session_notice() FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_admin_ops(text,jsonb),public.app_admin_ops_daily(),public.app_platform_team_member_command(text,text,jsonb),public.app_platform_team_owner_command(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_admin_ops(text,jsonb),public.app_admin_ops_daily(),public.app_platform_team_member_command(text,text,jsonb),public.app_platform_team_owner_command(text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('102_admin_operations') ON CONFLICT(version) DO NOTHING;
COMMIT;
