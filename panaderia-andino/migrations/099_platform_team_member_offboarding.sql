-- Eliminar acceso sin borrar el historial. Solo el propietario autenticado puede ejecutar la baja.
ALTER TABLE app_private.platform_team_members ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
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
