-- Platform team is isolated from app_users and all tenant/platform-admin routes.
-- Apply in QA first; the owner is pinned only when exactly one active platform
-- administrator exists. If that condition is not met, the migration fails closed.
BEGIN;
CREATE SCHEMA IF NOT EXISTS app_private;
REVOKE ALL ON SCHEMA app_private FROM PUBLIC;
CREATE TABLE IF NOT EXISTS app_private.platform_team_owner (
  singleton boolean PRIMARY KEY DEFAULT TRUE CHECK(singleton),
  owner_id uuid NOT NULL UNIQUE REFERENCES public.app_users(id) ON DELETE RESTRICT
);
DO $owner$
DECLARE n integer;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM app_private.platform_team_owner) THEN
    SELECT count(*) INTO n FROM public.app_users WHERE active AND is_platform_admin AND role='admin' AND business_id IS NULL;
    IF n<>1 THEN RAISE EXCEPTION 'Platform team requires exactly one verified platform owner'; END IF;
    INSERT INTO app_private.platform_team_owner(owner_id)
      SELECT id FROM public.app_users WHERE active AND is_platform_admin AND role='admin' AND business_id IS NULL;
  END IF;
END
$owner$;
CREATE OR REPLACE FUNCTION app_private.team_valid_permissions(p jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog
AS $f$
 SELECT CASE WHEN jsonb_typeof(p)='object' THEN
   NOT EXISTS(SELECT 1 FROM jsonb_each(p) x WHERE x.key NOT IN ('businesses','users','licenses','prices','commercial','support','technical')
      OR jsonb_typeof(x.value)<>'string' OR x.value#>>'{}' NOT IN ('none','read','request','direct'))
   ELSE FALSE END
$f$;
CREATE TABLE IF NOT EXISTS app_private.platform_team_members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 100),
 email text NOT NULL CHECK(length(email)<=254 AND email=lower(btrim(email)) AND email ~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$'),
 role text NOT NULL CHECK(role IN ('administrator','commercial','support','technical')),
 permissions jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(app_private.team_valid_permissions(permissions)),
 active boolean NOT NULL DEFAULT TRUE,
 revision integer NOT NULL DEFAULT 1 CHECK(revision>0),
 invitation_hash text UNIQUE CHECK(invitation_hash IS NULL OR invitation_hash ~ '^[a-f0-9]{64}$'),
 invitation_expires_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(email)
);
ALTER TABLE app_private.platform_team_members ADD COLUMN IF NOT EXISTS password_hash text CHECK(password_hash IS NULL OR password_hash ~ '^scrypt[$]32768[$][a-f0-9]{32}[$][a-f0-9]{128}$');
CREATE TABLE IF NOT EXISTS app_private.platform_team_login_attempts (
 email text PRIMARY KEY CHECK(length(email)<=254),
 failures integer NOT NULL DEFAULT 0,
 window_start timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON app_private.platform_team_login_attempts FROM PUBLIC,mattsystem_app;
CREATE TABLE IF NOT EXISTS app_private.platform_team_sessions (
 session_hash text PRIMARY KEY CHECK(session_hash ~ '^[a-f0-9]{64}$'),
 member_id uuid NOT NULL REFERENCES app_private.platform_team_members(id) ON DELETE CASCADE,
 member_revision integer NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_sessions_member_idx ON app_private.platform_team_sessions(member_id);
CREATE TABLE IF NOT EXISTS app_private.platform_team_requests (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 member_id uuid NOT NULL REFERENCES app_private.platform_team_members(id) ON DELETE RESTRICT,
 member_revision integer NOT NULL,
 action text NOT NULL,
 target text NOT NULL CHECK(length(btrim(target)) BETWEEN 1 AND 180),
 description text NOT NULL CHECK(length(btrim(description)) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','authorized','rejected','revoked','expired')),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL DEFAULT(now()+interval '7 days'),
 decided_at timestamptz,
 decided_by uuid REFERENCES public.app_users(id) ON DELETE RESTRICT,
 decision_note text CHECK(length(decision_note)<=1000)
);
ALTER TABLE app_private.platform_team_requests ADD COLUMN IF NOT EXISTS applied_at timestamptz;
ALTER TABLE app_private.platform_team_requests ADD COLUMN IF NOT EXISTS applied_by uuid REFERENCES public.app_users(id) ON DELETE RESTRICT;
CREATE INDEX IF NOT EXISTS team_requests_member_idx ON app_private.platform_team_requests(member_id,created_at DESC);
CREATE INDEX IF NOT EXISTS team_requests_pending_idx ON app_private.platform_team_requests(created_at DESC) WHERE status='pending';
CREATE TABLE IF NOT EXISTS app_private.platform_team_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 actor_kind text NOT NULL CHECK(actor_kind IN ('owner','member')),
 actor_id uuid NOT NULL,
 action text NOT NULL,
 entity_id uuid,
 details jsonb NOT NULL DEFAULT '{}'::jsonb,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- A staff session never creates an app_users row or an app-level admin session.
-- No runtime role has direct access to these private tables.
REVOKE ALL ON TABLE app_private.platform_team_owner,app_private.platform_team_members,app_private.platform_team_sessions,app_private.platform_team_requests,app_private.platform_team_audit FROM PUBLIC,mattsystem_app;
REVOKE ALL ON SEQUENCE app_private.platform_team_audit_id_seq FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION app_private.team_is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
 SELECT public.app_context_is_valid() AND public.app_context_is_platform_admin() AND EXISTS(
   SELECT 1 FROM app_private.platform_team_owner o JOIN public.app_users u ON u.id=o.owner_id
   WHERE o.owner_id=public.app_context_user_id() AND u.active AND u.is_platform_admin AND u.role='admin' AND u.business_id IS NULL)
$f$;
CREATE OR REPLACE FUNCTION app_private.team_section(p_action text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $f$
 SELECT CASE
  WHEN p_action IN ('business.create','business.update','business.deactivate','business.delete') THEN 'businesses'
  WHEN p_action IN ('user.create','user.update') THEN 'users'
  WHEN p_action='license.change' THEN 'licenses'
  WHEN p_action='price.change' THEN 'prices'
  WHEN p_action IN ('quote.create','contract.create') THEN 'commercial'
  WHEN p_action='support.reply' THEN 'support'
  WHEN p_action IN ('release.propose','backup.restore','release.publish') THEN 'technical'
  ELSE NULL END
$f$;
CREATE OR REPLACE FUNCTION app_private.team_can_request(p_permissions jsonb,p_action text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $f$
 SELECT COALESCE(p_permissions->>app_private.team_section(p_action) IN ('request','direct'),FALSE)
$f$;
CREATE OR REPLACE FUNCTION app_private.team_public_member(m app_private.platform_team_members)
RETURNS jsonb LANGUAGE sql STABLE SET search_path=pg_catalog AS $f$
 SELECT jsonb_build_object('id',m.id,'name',m.name,'email',m.email,'role',m.role,'permissions',m.permissions,
   'active',m.active,'revision',m.revision,'passwordReady',m.password_hash IS NOT NULL,'invitationExpiresAt',m.invitation_expires_at,'createdAt',m.created_at,'updatedAt',m.updated_at)
$f$;
CREATE OR REPLACE FUNCTION public.app_platform_team_owner_command(p_command text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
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
    'members',COALESCE((SELECT jsonb_agg(app_private.team_public_member(x) ORDER BY x.created_at DESC) FROM app_private.platform_team_members x),'[]'::jsonb),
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
    VALUES(btrim(p_input->>'name'),lower(btrim(p_input->>'email')),p_input->>'role',p_input->'permissions',token_hash,now()+interval '48 hours')
    ON CONFLICT(email) DO NOTHING RETURNING * INTO m;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','email_in_use'); END IF;
   INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id) VALUES('owner',actor,'member.invited',m.id);
   RETURN jsonb_build_object('member',app_private.team_public_member(m),'expiresAt',m.invitation_expires_at);
 ELSIF p_command IN ('update','reinvite','suspend','reactivate') THEN
   IF COALESCE(p_input->>'memberId','') !~ '^[0-9a-fA-F-]{36}$' THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   mid:=(p_input->>'memberId')::uuid;
   SELECT * INTO m FROM app_private.platform_team_members WHERE id=mid FOR UPDATE;
   IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
   IF p_command='update' AND (NOT COALESCE(app_private.team_valid_permissions(p_input->'permissions'),FALSE)
      OR COALESCE(p_input->>'role','') NOT IN ('administrator','commercial','support','technical'))
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   IF p_command='reinvite' AND (NOT m.active OR COALESCE(p_input->>'invitationHash','') !~ '^[a-f0-9]{64}$')
   THEN RETURN jsonb_build_object('error','invalid_input'); END IF;
   UPDATE app_private.platform_team_members SET
     role=CASE WHEN p_command='update' THEN p_input->>'role' ELSE role END,
     permissions=CASE WHEN p_command='update' THEN p_input->'permissions' ELSE permissions END,
     active=CASE WHEN p_command='suspend' THEN FALSE WHEN p_command='reactivate' THEN TRUE ELSE active END,
     invitation_hash=CASE WHEN p_command='reinvite' THEN p_input->>'invitationHash' ELSE NULL END,
     invitation_expires_at=CASE WHEN p_command='reinvite' THEN now()+interval '48 hours' ELSE NULL END,
     password_hash=CASE WHEN p_command='reinvite' THEN NULL ELSE password_hash END,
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
$f$;
-- Legacy activation without password is disabled, including in upgraded QA.
CREATE OR REPLACE FUNCTION public.app_platform_team_redeem(p_invitation_hash text,p_session_hash text)
RETURNS jsonb LANGUAGE sql VOLATILE SET search_path=pg_catalog
AS $legacy$ SELECT jsonb_build_object('error','password_required') $legacy$;
REVOKE ALL ON FUNCTION public.app_platform_team_redeem(text,text) FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_platform_team_activate(p_invitation_hash text,p_session_hash text,p_password_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
DECLARE m app_private.platform_team_members%ROWTYPE;
BEGIN
 IF NOT public.app_context_bootstrap() OR public.app_context_user_id() IS NOT NULL OR public.app_context_is_platform_admin()
    OR COALESCE(p_invitation_hash,'') !~ '^[a-f0-9]{64}$' OR COALESCE(p_session_hash,'') !~ '^[a-f0-9]{64}$'
    OR COALESCE(p_password_hash,'') !~ '^scrypt[$]32768[$][a-f0-9]{32}[$][a-f0-9]{128}$'
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO m FROM app_private.platform_team_members WHERE invitation_hash=p_invitation_hash FOR UPDATE;
 IF NOT FOUND OR NOT m.active OR m.invitation_expires_at IS NULL OR m.invitation_expires_at<=now()
 THEN RETURN jsonb_build_object('error','invalid_link'); END IF;
 UPDATE app_private.platform_team_members SET password_hash=p_password_hash,invitation_hash=NULL,invitation_expires_at=NULL,updated_at=now() WHERE id=m.id RETURNING * INTO m;
 DELETE FROM app_private.platform_team_sessions WHERE member_id=m.id;
 INSERT INTO app_private.platform_team_sessions(session_hash,member_id,member_revision,expires_at)
   VALUES(p_session_hash,m.id,m.revision,now()+interval '12 hours');
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id) VALUES('member',m.id,'session.started',m.id);
 RETURN jsonb_build_object('member',app_private.team_public_member(m));
END
$f$;
-- Password checking uses the application's existing scrypt verifier. The
-- candidate is available only to the signed server login context; never sent
-- back to the browser. Reserve an attempt before expensive password verification.
CREATE OR REPLACE FUNCTION public.app_platform_team_login_candidate(p_email text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
DECLARE attempts integer; m app_private.platform_team_members%ROWTYPE;
BEGIN
 IF NOT public.app_context_bootstrap() OR public.app_context_user_id() IS NOT NULL OR public.app_context_is_platform_admin()
    OR COALESCE(public.app_context_login_email(),'')<>p_email OR p_email IS NULL OR length(p_email)>254
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 INSERT INTO app_private.platform_team_login_attempts(email,failures,window_start) VALUES(p_email,1,now())
 ON CONFLICT(email) DO UPDATE SET failures=CASE WHEN platform_team_login_attempts.window_start<now()-interval '15 minutes' THEN 1 ELSE LEAST(platform_team_login_attempts.failures+1,1000) END,
 window_start=CASE WHEN platform_team_login_attempts.window_start<now()-interval '15 minutes' THEN now() ELSE platform_team_login_attempts.window_start END
 RETURNING failures INTO attempts;
 IF attempts>6 THEN RETURN jsonb_build_object('error','rate_limited'); END IF;
 SELECT * INTO m FROM app_private.platform_team_members WHERE email=p_email AND active AND password_hash IS NOT NULL;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','invalid_credentials'); END IF;
 RETURN jsonb_build_object('passwordHash',m.password_hash,'revision',m.revision);
END
$f$;
CREATE OR REPLACE FUNCTION public.app_platform_team_login_finish(p_email text,p_revision integer,p_verified_hash text,p_session_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
DECLARE m app_private.platform_team_members%ROWTYPE;
BEGIN
 IF NOT public.app_context_bootstrap() OR public.app_context_user_id() IS NOT NULL OR public.app_context_is_platform_admin()
    OR COALESCE(public.app_context_login_email(),'')<>p_email OR p_email IS NULL
    OR COALESCE(p_session_hash,'') !~ '^[a-f0-9]{64}$' OR p_verified_hash IS NULL
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO m FROM app_private.platform_team_members WHERE email=p_email FOR UPDATE;
 IF NOT FOUND OR NOT m.active OR m.password_hash IS NULL OR m.password_hash<>p_verified_hash OR m.revision<>p_revision
 THEN RETURN jsonb_build_object('error','invalid_credentials'); END IF;
 DELETE FROM app_private.platform_team_login_attempts WHERE email=p_email;
 DELETE FROM app_private.platform_team_sessions WHERE member_id=m.id;
 INSERT INTO app_private.platform_team_sessions(session_hash,member_id,member_revision,expires_at)
   VALUES(p_session_hash,m.id,m.revision,now()+interval '12 hours');
 INSERT INTO app_private.platform_team_audit(actor_kind,actor_id,action,entity_id) VALUES('member',m.id,'session.started',m.id);
 RETURN jsonb_build_object('member',app_private.team_public_member(m));
END
$f$;
CREATE OR REPLACE FUNCTION public.app_platform_team_member_command(p_session_hash text,p_command text,p_input jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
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
   IF section IS NULL OR section NOT IN ('businesses','users','licenses','prices','commercial','support','technical')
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
       (SELECT b.name AS business,l.plan,l.status,l.expires_at,l.is_trial FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id
        WHERE NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
        ORDER BY l.created_at DESC LIMIT 300) x;
     WHEN 'prices' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT display_name,monthly_amount,setup_amount,permanent_price FROM public.app_license_plan_settings ORDER BY monthly_amount LIMIT 30) x;
     WHEN 'commercial' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT id,business_name,stage,estimated_value,next_follow_up_at FROM public.app_sales_pipeline ORDER BY updated_at DESC LIMIT 200) x;
     WHEN 'support' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT t.id,b.name AS business,t.subject,t.status,t.created_at FROM public.app_support_tickets t LEFT JOIN public.businesses b ON b.id=t.business_id
        ORDER BY t.created_at DESC LIMIT 200) x;
     WHEN 'technical' THEN SELECT COALESCE(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO records FROM
       (SELECT version,status,published_at FROM public.app_releases ORDER BY created_at DESC LIMIT 30) x;
   END CASE;
   RETURN jsonb_build_object('section',section,'rows',records);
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
$f$;
REVOKE ALL ON FUNCTION app_private.team_valid_permissions(jsonb),app_private.team_is_owner(),app_private.team_section(text),app_private.team_can_request(jsonb,text),app_private.team_public_member(app_private.platform_team_members) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_platform_team_owner_command(text,jsonb),public.app_platform_team_activate(text,text,text),public.app_platform_team_login_candidate(text),public.app_platform_team_login_finish(text,integer,text,text),public.app_platform_team_member_command(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_platform_team_owner_command(text,jsonb),public.app_platform_team_activate(text,text,text),public.app_platform_team_login_candidate(text),public.app_platform_team_login_finish(text,integer,text,text),public.app_platform_team_member_command(text,text,jsonb) TO mattsystem_app;
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
   WHERE p.oid IN ('public.app_platform_team_owner_command(text,jsonb)'::regprocedure,'public.app_platform_team_activate(text,text,text)'::regprocedure,'public.app_platform_team_login_candidate(text)'::regprocedure,'public.app_platform_team_login_finish(text,integer,text,text)'::regprocedure,'public.app_platform_team_member_command(text,text,jsonb)'::regprocedure)
   AND NOT(r.rolbypassrls OR r.rolsuper)) THEN RAISE EXCEPTION 'Team RPCs require migration BYPASSRLS owner'; END IF;
END
$guard$;
INSERT INTO public.schema_migrations(version) VALUES('090_platform_team_approvals') ON CONFLICT(version) DO NOTHING;
COMMIT;
