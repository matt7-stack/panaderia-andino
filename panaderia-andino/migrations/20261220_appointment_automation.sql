-- Optional daily reminders of upcoming appointments, retaining individual owner/branch RLS.
ALTER TABLE public.app_business_automation_settings ADD COLUMN IF NOT EXISTS appointment_days smallint NOT NULL DEFAULT 1 CHECK(appointment_days BETWEEN 0 AND 7);
ALTER TABLE public.app_business_automation_settings DROP CONSTRAINT app_business_automation_settings_rules_check;
ALTER TABLE public.app_business_automation_settings ADD CONSTRAINT app_business_automation_settings_rules_check CHECK(jsonb_typeof(rules)='object' AND octet_length(rules::text)<=512 AND rules - ARRAY['stock','purchases','debts','appointments','expenses','weekly','monthly','cash','anomalies']='{}'::jsonb AND NOT jsonb_path_exists(rules,'$.* ? (@.type() != "boolean")'));
ALTER TABLE public.app_business_automation_events DROP CONSTRAINT app_business_automation_events_rule_key_check;
ALTER TABLE public.app_business_automation_events ADD CONSTRAINT app_business_automation_events_rule_key_check CHECK(rule_key IN ('stock','debts','appointments','expenses','weekly','monthly','cash','anomalies'));
-- Owners may only access their own appointment-notice deduplication keys. Other
-- automation events remain service-only. The existing agenda RLS is unchanged.
CREATE POLICY automation_appointment_event_select ON public.app_business_automation_events FOR SELECT TO mattsystem_app USING(rule_key='appointments' AND business_id=app_ctx_business_id() AND user_id=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
CREATE POLICY automation_appointment_event_insert ON public.app_business_automation_events FOR INSERT TO mattsystem_app WITH CHECK(rule_key='appointments' AND business_id=app_ctx_business_id() AND user_id=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
CREATE OR REPLACE FUNCTION public.app_business_appointment_daily(p_system text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE
 bid uuid:=app_ctx_business_id(); uid uuid:=app_ctx_user_id(); d date:=(now() AT TIME ZONE 'America/Asuncion')::date;
 days_ahead integer; industry text; upcoming bigint; created integer;
BEGIN
 IF NOT app_context_is_valid() OR app_ctx_is_platform_admin() OR bid IS NULL OR uid IS NULL OR NOT EXISTS(
   SELECT 1 FROM app_users u JOIN businesses b ON b.id=u.business_id AND b.active
   WHERE u.id=uid AND u.business_id=bid AND u.active AND u.role='admin' AND NOT u.is_platform_admin AND NOT u.password_setup_pending
   AND NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=bid::text AND t.restored_at IS NULL)
 ) THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 SELECT s.appointment_days,bc.industry_key INTO days_ahead,industry
 FROM app_business_automation_settings s JOIN app_business_config bc ON bc.business_id=s.business_id
 JOIN LATERAL (SELECT modules FROM app_licenses l WHERE l.business_id=bid AND lower(btrim(l.system_name))=lower(btrim(p_system)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=d) ORDER BY l.created_at DESC,l.id DESC LIMIT 1) lic ON true
 WHERE s.business_id=bid AND s.rules->'appointments'='true'::jsonb AND bc.modules ? 'sales' AND lic.modules ? 'sales'
 AND bc.industry_key IN ('barberias_peluquerias','centros_estetica','empresas_servicios');
 IF NOT FOUND THEN RETURN jsonb_build_object('ok',true,'created',0); END IF;
 IF EXISTS(SELECT 1 FROM app_business_automation_events e WHERE e.business_id=bid AND e.user_id=uid AND e.rule_key='appointments' AND e.period_key=d) THEN RETURN jsonb_build_object('ok',true,'created',0); END IF;
 SELECT count(*) INTO upcoming FROM app_sector_entries e JOIN app_branches br ON br.id=e.branch_id AND br.business_id=e.business_id AND br.active
 WHERE e.business_id=bid AND e.sector=industry AND e.kind='visit' AND e.status IN ('active','working') AND e.starts_at>=now()
 AND e.starts_at<((d+days_ahead+1)::timestamp AT TIME ZONE 'America/Asuncion');
 IF upcoming=0 THEN RETURN jsonb_build_object('ok',true,'created',0); END IF;
 WITH logged AS(
   INSERT INTO app_business_automation_events(business_id,user_id,rule_key,period_key)
   VALUES(bid,uid,'appointments',d) ON CONFLICT DO NOTHING RETURNING business_id,user_id
 ) INSERT INTO app_notifications(business_id,user_id,type,title,message)
 SELECT business_id,user_id,'financial','Agenda: próximas citas',upcoming||' cita(s) pendientes desde ahora hasta el '||(d+days_ahead)||'. Revisá tu agenda comercial.' FROM logged;
 GET DIAGNOSTICS created=ROW_COUNT;
 RETURN jsonb_build_object('ok',true,'created',created);
END; $$;
REVOKE ALL ON FUNCTION public.app_business_appointment_daily(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_business_appointment_daily(text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('20261220_appointment_automation') ON CONFLICT DO NOTHING;
