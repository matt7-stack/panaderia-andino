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
REVOKE ALL ON TABLE app_private.platform_team_owner,app_private.platform_team_members,app_private.platform_team_sessions,app_private.platform_team_requests,app_private.platform_team_audit FROM PUBLIC,mattsystem_app,mattsystem_runtime;
REVOKE ALL ON SEQUENCE app_private.platform_team_audit_id_seq FROM PUBLIC,mattsystem_app,mattsystem_runtime;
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
   'active',m.active,'revision',m.revision,'createdAt',m.created_at,'updatedAt',m.updated_at)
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
     revision=revision+1,updated_at=now() WHERE id=mid RETURNING * INTO m;
   DELETE FROM app_private.platform_team_sessions WHERE member_id=mid;
   UPDATE app_private.platform_team_requests SET status='revoked',decided_at=now(),decided_by=actor,decision_note='Acceso o permisos del integrante modificados'
     WHERE member_id=mid AND status='pending';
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
 ELSE RETURN jsonb_build_object('error','unsupported');
 END IF;
END
$f$;
CREATE OR REPLACE FUNCTION public.app_platform_team_redeem(p_invitation_hash text,p_session_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog
AS $f$
DECLARE m app_private.platform_team_members%ROWTYPE;
BEGIN
 IF NOT public.app_context_bootstrap() OR public.app_context_user_id() IS NOT NULL OR public.app_context_is_platform_admin()
    OR COALESCE(p_invitation_hash,'') !~ '^[a-f0-9]{64}$' OR COALESCE(p_session_hash,'') !~ '^[a-f0-9]{64}$'
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO m FROM app_private.platform_team_members WHERE invitation_hash=p_invitation_hash FOR UPDATE;
 IF NOT FOUND OR NOT m.active OR m.invitation_expires_at IS NULL OR m.invitation_expires_at<=now()
 THEN RETURN jsonb_build_object('error','invalid_link'); END IF;
 UPDATE app_private.platform_team_members SET invitation_hash=NULL,invitation_expires_at=NULL,updated_at=now() WHERE id=m.id RETURNING * INTO m;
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
DECLARE m app_private.platform_team_members%ROWTYPE; s app_private.platform_team_sessions%ROWTYPE; r app_private.platform_team_requests%ROWTYPE; mid uuid; act text; dest text; descr text;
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
REVOKE ALL ON FUNCTION app_private.team_valid_permissions(jsonb),app_private.team_is_owner(),app_private.team_section(text),app_private.team_can_request(jsonb,text),app_private.team_public_member(app_private.platform_team_members) FROM PUBLIC,mattsystem_app,mattsystem_runtime;
REVOKE ALL ON FUNCTION public.app_platform_team_owner_command(text,jsonb),public.app_platform_team_redeem(text,text),public.app_platform_team_member_command(text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_platform_team_owner_command(text,jsonb),public.app_platform_team_redeem(text,text),public.app_platform_team_member_command(text,text,jsonb) TO mattsystem_app,mattsystem_runtime;
DO $guard$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_roles r ON r.oid=p.proowner
   WHERE p.oid IN ('public.app_platform_team_owner_command(text,jsonb)'::regprocedure,'public.app_platform_team_redeem(text,text)'::regprocedure,'public.app_platform_team_member_command(text,text,jsonb)'::regprocedure)
   AND NOT(r.rolbypassrls OR r.rolsuper)) THEN RAISE EXCEPTION 'Team RPCs require migration BYPASSRLS owner'; END IF;
END
$guard$;
INSERT INTO public.schema_migrations(version) VALUES('090_platform_team_approvals') ON CONFLICT(version) DO NOTHING;
COMMIT;
