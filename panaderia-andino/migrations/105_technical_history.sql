-- 105: durable technical evidence; no modification to existing member grants.
BEGIN;
CREATE TABLE IF NOT EXISTS app_private.technical_history(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_kind text NOT NULL CHECK(actor_kind IN ('owner','member')),
 actor_id uuid NOT NULL,
 actor_name text NOT NULL CHECK(length(actor_name)<=120),
 actor_role text NOT NULL CHECK(length(actor_role)<=40),
 request_id uuid NOT NULL,
 captured_at timestamptz NOT NULL DEFAULT now(),
 environment text NOT NULL CHECK(environment IN ('production','preview','development','local','unknown')),
 commit_sha text CHECK(commit_sha IS NULL OR commit_sha ~ '^[a-f0-9]{7,64}$'),
 mode text NOT NULL CHECK(mode IN ('quick','full','retry','latency')),
 observations jsonb NOT NULL CHECK(jsonb_typeof(observations)='array' AND jsonb_array_length(observations) BETWEEN 1 AND 3 AND octet_length(observations::text)<=4000),
 metrics jsonb NOT NULL CHECK(jsonb_typeof(metrics)='object'),
 UNIQUE(actor_kind,actor_id,request_id)
);
CREATE INDEX IF NOT EXISTS technical_history_actor_at ON app_private.technical_history(actor_kind,actor_id,captured_at DESC);
CREATE INDEX IF NOT EXISTS technical_history_at ON app_private.technical_history(captured_at DESC);
REVOKE ALL ON app_private.technical_history FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_technical_history(p_session_hash text,p_command text,p_input jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $f$
DECLARE aid uuid; aname text; arole text; akind text; m app_private.platform_team_members%ROWTYPE; s app_private.platform_team_sessions%ROWTYPE; result jsonb; measurements jsonb; sample jsonb; k text; cnt int; data_metrics jsonb; snapshot app_private.technical_history%ROWTYPE; has_backups boolean:=false; has_security boolean:=false; has_licenses boolean:=false; h text;
BEGIN
 IF NOT public.app_context_is_valid() THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_context_is_platform_admin() AND public.app_context_user_id() IS NOT NULL AND NOT public.app_context_bootstrap() AND p_session_hash IS NULL THEN
   SELECT id,left(name,120) INTO aid,aname FROM public.app_users WHERE id=public.app_context_user_id() AND active AND is_platform_admin;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   akind:='owner';arole:='administrator';has_backups:=true;has_security:=true;has_licenses:=true;
 ELSIF public.app_context_bootstrap() AND public.app_context_user_id() IS NULL AND NOT public.app_context_is_platform_admin() AND COALESCE(p_session_hash,'') ~ '^[a-f0-9]{64}$' THEN
   SELECT member_id INTO aid FROM app_private.platform_team_sessions WHERE session_hash=p_session_hash;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
   SELECT * INTO m FROM app_private.platform_team_members WHERE id=aid FOR UPDATE;
   IF NOT FOUND OR NOT m.active OR m.deleted_at IS NOT NULL THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
   SELECT * INTO s FROM app_private.platform_team_sessions WHERE session_hash=p_session_hash AND member_id=aid;
   IF NOT FOUND OR s.member_revision<>m.revision OR s.expires_at<=now() THEN RETURN jsonb_build_object('error','unauthenticated'); END IF;
   IF COALESCE(m.permissions->>'health','none') NOT IN ('read','request','direct') OR EXISTS(SELECT 1 FROM app_private.admin_ops_team_scope WHERE member_id=aid AND mode='assigned') THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   IF p_command='save' AND m.permissions->>'health'<>'direct' THEN RETURN jsonb_build_object('error','forbidden'); END IF;
   akind:='member';aname:=left(m.name,120);arole:=m.role;
   has_backups:=COALESCE(m.permissions->>'backups','none')='direct';
   has_security:=COALESCE(m.permissions->>'security','none') IN ('read','request','direct');
   has_licenses:=COALESCE(m.permissions->>'licenses','none') IN ('read','request','direct');
 ELSE RETURN jsonb_build_object('error','forbidden'); END IF;
 IF p_command='list' THEN
   -- Never return a former grant's private metrics to a member. The owner can review all.
   SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.captured_at DESC,x.id DESC),'[]'::jsonb) INTO result FROM
    (SELECT id,actor_kind,actor_name,actor_role,captured_at,environment,commit_sha,mode,observations,
      CASE WHEN akind='owner' THEN metrics ELSE
        metrics - CASE WHEN has_backups THEN 'unused_backup' ELSE 'backups' END
                - CASE WHEN has_security THEN 'unused_security' ELSE 'security' END
                - CASE WHEN has_licenses THEN 'unused_license' ELSE 'licenses' END END AS metrics
     FROM app_private.technical_history
     WHERE akind='owner' OR (actor_kind='member' AND actor_id=aid)
     ORDER BY captured_at DESC,id DESC LIMIT 100) x;
   RETURN jsonb_build_object('items',result);
 END IF;
 IF p_command<>'save' OR jsonb_typeof(p_input) IS DISTINCT FROM 'object'
   OR COALESCE(p_input->>'requestId','') !~ '^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
   OR COALESCE(p_input->>'mode','') NOT IN ('quick','full','retry','latency')
   OR COALESCE(p_input->>'environment','') NOT IN ('production','preview','development','local','unknown')
   OR (p_input->>'commitSha' IS NOT NULL AND p_input->>'commitSha' !~ '^[a-f0-9]{7,64}$')
   OR jsonb_typeof(p_input->'samples') IS DISTINCT FROM 'array'
 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 IF jsonb_array_length(p_input->'samples') NOT BETWEEN 1 AND 3 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
 measurements:='[]'::jsonb;
 FOR sample IN SELECT value FROM jsonb_array_elements(p_input->'samples') LOOP
   IF jsonb_typeof(sample) IS DISTINCT FROM 'object' OR COALESCE(sample->>'httpStatus','') !~ '^[0-9]{1,3}$' OR COALESCE(sample->>'elapsedMs','') !~ '^[0-9]{1,5}$' OR jsonb_typeof(sample->'checks') IS DISTINCT FROM 'object'
     OR COALESCE(sample->>'state','') NOT IN ('ready','not_ready','unavailable') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF (sample->>'httpStatus')::int NOT BETWEEN 100 AND 599 AND (sample->>'httpStatus')::int<>0 OR (sample->>'elapsedMs')::int>60000 THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   FOREACH k IN ARRAY ARRAY['database','signedContext','applicationRole','schema'] LOOP
     IF COALESCE(jsonb_typeof(sample->'checks'->k),'missing') NOT IN ('boolean','null') THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   END LOOP;
   h:=CASE WHEN (sample->>'httpStatus')::int=200 AND sample->>'state'='ready' AND sample->'checks' @> '{"database":true,"signedContext":true,"applicationRole":true,"schema":true}'::jsonb THEN 'ready' WHEN (sample->>'httpStatus')::int IN (200,503) THEN 'not_ready' ELSE 'unavailable' END;
   measurements:=measurements||jsonb_build_array(jsonb_build_object('httpStatus',(sample->>'httpStatus')::int,'elapsedMs',(sample->>'elapsedMs')::int,'state',h,'checks',jsonb_build_object('database',sample->'checks'->'database','signedContext',sample->'checks'->'signedContext','applicationRole',sample->'checks'->'applicationRole','schema',sample->'checks'->'schema')));
 END LOOP;
 -- Serialize retries for this actor, bound writes, and return the original report ID.
 PERFORM pg_advisory_xact_lock(hashtextextended('technical-history:'||akind||':'||aid::text,0));
 SELECT * INTO snapshot FROM app_private.technical_history WHERE actor_kind=akind AND actor_id=aid AND request_id=(p_input->>'requestId')::uuid;
 IF FOUND THEN RETURN jsonb_build_object('ok',true,'id',snapshot.id,'duplicate',true); END IF;
 SELECT count(*) INTO cnt FROM app_private.technical_history WHERE actor_kind=akind AND actor_id=aid AND captured_at>now()-interval '1 day';
 IF cnt>=30 THEN RETURN jsonb_build_object('error','rate_limited'); END IF;
 SELECT jsonb_build_object('database',jsonb_build_object('available',true,'signedContext',public.app_context_is_valid()),
 'application',jsonb_build_object('events24h',count(*)::int,'errors24h',count(*) FILTER(WHERE (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int,
 'slowApi24h',count(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int,'p95ApiMs',(percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error')))::int))
 INTO data_metrics FROM public.app_health_events WHERE created_at>now()-interval '24 hours';
 IF has_backups THEN
   SELECT data_metrics||jsonb_build_object('backups',jsonb_build_object('total',count(*)::int,'valid',count(*) FILTER(WHERE checksum=encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'),'hex'))::int,'latestAt',max(created_at),'cronFailures30h',(SELECT count(*)::int FROM public.app_backup_log WHERE business_id IS NULL AND details->>'source'='daily_cron' AND status<>'completed' AND created_at>now()-interval '30 hours'))) INTO data_metrics FROM public.app_business_backups;
 END IF;
 IF has_security THEN
   SELECT data_metrics||jsonb_build_object('security',jsonb_build_object('lockedAccounts',count(*) FILTER(WHERE locked_until>now())::int,'accountsWithFailures',count(*) FILTER(WHERE updated_at>now()-interval '24 hours' AND failures>0)::int)) INTO data_metrics FROM public.app_login_attempts;
 END IF;
 IF has_licenses THEN
   SELECT data_metrics||jsonb_build_object('licenses',jsonb_build_object('expiring7d',count(*) FILTER(WHERE status='active' AND expires_at BETWEEN (now() AT TIME ZONE 'America/Asuncion')::date AND (now() AT TIME ZONE 'America/Asuncion')::date+7)::int)) INTO data_metrics FROM public.app_licenses;
 END IF;
 INSERT INTO app_private.technical_history(actor_kind,actor_id,actor_name,actor_role,request_id,environment,commit_sha,mode,observations,metrics)
 VALUES(akind,aid,aname,arole,(p_input->>'requestId')::uuid,p_input->>'environment',p_input->>'commitSha',p_input->>'mode',measurements,data_metrics) RETURNING * INTO snapshot;
 RETURN jsonb_build_object('ok',true,'id',snapshot.id,'duplicate',false);
END
$f$;
REVOKE ALL ON FUNCTION public.app_technical_history(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_technical_history(text,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('105_technical_history') ON CONFLICT(version) DO NOTHING;
COMMIT;
