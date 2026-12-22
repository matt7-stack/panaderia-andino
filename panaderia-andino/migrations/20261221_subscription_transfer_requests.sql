-- Subscription transfer requests. Private storage; checked, signed owner/admin functions only.
CREATE TABLE IF NOT EXISTS app_private.subscription_payment_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),
  instructions text NOT NULL DEFAULT '' CHECK(length(instructions)<=1500),
  updated_by uuid, updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS app_private.subscription_requests (
  id uuid PRIMARY KEY, business_id uuid NOT NULL, requested_by uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('activation','renewal','plan_change','addons_change','cancel','help')),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','resolved','withdrawn')),
  license_id uuid, quote jsonb, amount numeric(16,2),
  reference text NOT NULL DEFAULT '' CHECK(length(reference)<=120),
  message text NOT NULL DEFAULT '' CHECK(length(message)<=1500),
  proof_mime text CHECK(proof_mime IN ('image/jpeg','image/png','application/pdf')),
  proof_bytes bytea CHECK(octet_length(proof_bytes) BETWEEN 8 AND 1100000),
  proof_hash text, payment_id uuid UNIQUE, review_note text NOT NULL DEFAULT '',
  reviewed_by uuid, reviewed_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind IN ('activation','renewal') AND license_id IS NOT NULL AND quote IS NOT NULL AND amount>0 AND proof_mime IS NOT NULL AND proof_bytes IS NOT NULL AND proof_hash IS NOT NULL AND length(reference)>0)
    OR (kind NOT IN ('activation','renewal') AND amount IS NULL AND proof_bytes IS NULL AND proof_mime IS NULL AND quote IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS subscription_one_pending_payment ON app_private.subscription_requests(business_id) WHERE status='pending' AND kind IN ('activation','renewal');
CREATE UNIQUE INDEX IF NOT EXISTS subscription_one_pending_request ON app_private.subscription_requests(business_id,kind) WHERE status='pending' AND kind NOT IN ('activation','renewal');
CREATE UNIQUE INDEX IF NOT EXISTS subscription_proof_once ON app_private.subscription_requests(business_id,proof_hash) WHERE status IN ('pending','approved') AND proof_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS subscription_requests_business ON app_private.subscription_requests(business_id,created_at DESC);
CREATE INDEX IF NOT EXISTS subscription_requests_status ON app_private.subscription_requests(status,created_at DESC);
REVOKE ALL ON app_private.subscription_payment_settings,app_private.subscription_requests FROM PUBLIC,mattsystem_app;

-- Verify the signed actor against the actual account; neither a supplied business id nor a role claim grants access.
CREATE OR REPLACE FUNCTION app_private.subscription_actor(p_admin boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE u public.app_users%ROWTYPE;
BEGIN
  SELECT * INTO u FROM public.app_users WHERE id=public.app_context_user_id() AND active AND NOT password_setup_pending;
  IF NOT FOUND THEN RAISE EXCEPTION 'Subscription access denied' USING ERRCODE='42501'; END IF;
  IF p_admin THEN
    IF NOT u.is_platform_admin OR NOT public.app_context_is_platform_admin() THEN RAISE EXCEPTION 'Subscription access denied' USING ERRCODE='42501'; END IF;
  ELSE
    IF u.is_platform_admin OR u.role<>'admin' OR u.business_id IS NULL OR u.business_id IS DISTINCT FROM public.app_context_business_id()
      OR NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=u.business_id AND b.active AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
    THEN RAISE EXCEPTION 'Subscription access denied' USING ERRCODE='42501'; END IF;
  END IF;
  RETURN u.id;
END $$;

-- Current official offer: existing signed subscription terms, or a monthly conversion of the trial.
-- A price snapshot includes license revision and most recent payment so stale approvals cannot double charge.
CREATE OR REPLACE FUNCTION app_private.subscription_quote(p_business uuid,p_system text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE l public.app_licenses%ROWTYPE; p public.app_license_plan_settings%ROWTYPE; q jsonb; selected jsonb; extras jsonb;
  setup numeric:=0; monthly numeric:=0; annual numeric:=0; amount numeric; months integer; ul integer; dl integer; kind text;
BEGIN
  SELECT * INTO l FROM public.app_licenses WHERE business_id=p_business AND lower(btrim(system_name))=lower(btrim(p_system))
    ORDER BY (status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) DESC,created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND OR l.status NOT IN ('active','expired') THEN RETURN NULL; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=p_business AND b.active AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
    OR NOT EXISTS(SELECT 1 FROM public.app_business_config WHERE business_id=p_business)
    OR EXISTS(SELECT 1 FROM public.app_licenses o WHERE o.business_id=p_business AND o.id<>l.id AND lower(btrim(o.system_name))=lower(btrim(l.system_name)) AND o.status='active' AND (o.expires_at IS NULL OR o.expires_at>=CURRENT_DATE)) THEN RETURN NULL; END IF;
  IF l.is_trial THEN
    -- Existing custom quotes remain in the administrator's manual flow.
    IF EXISTS(SELECT 1 FROM public.app_quotations WHERE business_id=p_business AND is_module_expansion=false) THEN RETURN NULL; END IF;
    SELECT * INTO p FROM public.app_license_plan_settings WHERE plan_key=l.plan;
    IF NOT FOUND OR jsonb_typeof(p.modules)<>'array' OR jsonb_array_length(p.modules)=0 THEN RETURN NULL; END IF;
    SELECT COALESCE(jsonb_agg(DISTINCT k ORDER BY k),'[]'::jsonb) INTO selected FROM jsonb_array_elements_text(p.modules||COALESCE(l.modules,'[]')) a(k);
    SELECT COALESCE(jsonb_agg(k ORDER BY k),'[]'::jsonb) INTO extras FROM jsonb_array_elements_text(selected) a(k) WHERE NOT p.modules ? k;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p.modules) a(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.k AND c.active AND c.implemented AND c.commercial_mode='core'))
       OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(extras) a(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.k AND c.active AND c.implemented AND c.commercial_mode IN ('addon','core')))
       OR (selected ? 'delivery' AND NOT selected ?& ARRAY['products','sales','inventory','cash'])
       OR (selected ?| ARRAY['sales','inventory','purchases','recipes','production'] AND NOT selected ? 'products')
       OR (selected ? 'users' AND NOT selected ? 'employees') THEN RETURN NULL; END IF;
    SELECT p.setup_amount+COALESCE(sum(COALESCE((p.module_prices->c.module_key->>'setup')::numeric,c.setup_price)),0),
           p.monthly_amount+COALESCE(sum(COALESCE((p.module_prices->c.module_key->>'monthly')::numeric,c.monthly_price)),0)
      INTO setup,monthly FROM public.app_module_catalog c WHERE extras ? c.module_key;
    amount:=setup+monthly; months:=1; kind:='activation'; ul:=p.user_limit; dl:=p.device_limit;
    IF (ul IS NOT NULL AND (ul<1 OR ul>500)) OR (dl IS NOT NULL AND (dl<1 OR dl>100)) OR setup<0 OR monthly<0 OR monthly=0 THEN RETURN NULL; END IF;
  ELSE
    IF l.expires_at IS NULL OR (l.billing_cycle IS NULL OR l.billing_cycle NOT IN ('monthly','annual')) THEN RETURN NULL; END IF;
    kind:='renewal'; selected:=COALESCE(l.modules,'[]'); extras:='[]';
    ul:=l.user_limit; dl:=l.device_limit;
    IF l.billing_cycle='annual' THEN annual:=l.annual_amount; months:=12*COALESCE(l.billing_term_years,1); amount:=annual*COALESCE(l.billing_term_years,1);
    ELSE monthly:=l.monthly_amount; months:=1; amount:=monthly; END IF;
  END IF;
  IF amount IS NULL OR amount<=0 OR amount>1000000000 OR trunc(amount)<>amount OR months NOT BETWEEN 1 AND 60 OR trunc(setup)<>setup OR trunc(monthly)<>monthly OR trunc(annual)<>annual THEN RETURN NULL; END IF;
  q:=jsonb_build_object('kind',kind,'licenseId',l.id,'plan',l.plan,'amount',amount,'setup',setup,'monthly',monthly,'annual',annual,
    'months',months,'cycle',CASE WHEN months=1 THEN 'monthly' ELSE 'annual' END,'modules',selected,'extras',extras,'userLimit',ul,'deviceLimit',dl,
    'expiresAt',l.expires_at,'revision',l.updated_at::text,
    'lastPayment',COALESCE((SELECT id FROM public.app_license_payments WHERE license_id=l.id ORDER BY paid_at DESC,id DESC LIMIT 1),'00000000-0000-0000-0000-000000000000'::uuid));
  RETURN q||jsonb_build_object('quoteId',encode(public.digest(convert_to(q::text,'UTF8'),'sha256'),'hex'));
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_overview(p_system text,p_admin boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; bid uuid; q jsonb; requests jsonb; instructions text;
BEGIN
  actor:=app_private.subscription_actor(p_admin);
  SELECT business_id INTO bid FROM public.app_users WHERE id=actor;
  SELECT s.instructions INTO instructions FROM app_private.subscription_payment_settings s WHERE singleton;
  IF NOT p_admin THEN q:=app_private.subscription_quote(bid,p_system); END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY (r.status='pending') DESC,r.created_at DESC),'[]') INTO requests
    FROM (SELECT sr.id,sr.kind,sr.status,sr.license_id,sr.amount,sr.reference,sr.message,sr.created_at,sr.reviewed_at,sr.review_note,sr.payment_id,
      sr.proof_mime,sr.quote->>'plan' AS plan,sr.quote->>'months' AS months,sr.quote->>'setup' AS setup,sr.quote->>'monthly' AS monthly,sr.quote->>'expiresAt' AS previous_expiry,
      b.name AS business_name
    FROM app_private.subscription_requests sr JOIN public.businesses b ON b.id=sr.business_id
    WHERE p_admin OR sr.business_id=bid ORDER BY (sr.status='pending') DESC,sr.created_at DESC LIMIT 100) r;
  RETURN jsonb_build_object('quote',q,'instructions',COALESCE(instructions,''),'requests',requests);
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_set_instructions(p_text text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid;
BEGIN
  actor:=app_private.subscription_actor(true);
  IF p_text IS NULL OR length(p_text)>1500 THEN RETURN false; END IF;
  INSERT INTO app_private.subscription_payment_settings(singleton,instructions,updated_by) VALUES(true,btrim(p_text),actor)
    ON CONFLICT(singleton) DO UPDATE SET instructions=EXCLUDED.instructions,updated_by=actor,updated_at=now();
  INSERT INTO public.app_audit_logs(actor_user_id,action,entity_type,details) VALUES(actor,'subscription.instructions_updated','subscription',jsonb_build_object('enabled',length(btrim(p_text))>0));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_submit(p_id uuid,p_system text,p_kind text,p_quote text,p_reference text,p_message text,p_mime text,p_base64 text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; bid uuid; q jsonb; bytes bytea; h text; old app_private.subscription_requests%ROWTYPE;
BEGIN
  actor:=app_private.subscription_actor(false);
  SELECT business_id INTO bid FROM public.app_users WHERE id=actor;
  PERFORM pg_advisory_xact_lock(hashtextextended('mattsystem-license:'||bid::text,0));
  SELECT * INTO old FROM app_private.subscription_requests WHERE id=p_id AND business_id=bid;
  IF FOUND THEN RETURN jsonb_build_object('id',old.id,'status',old.status,'replayed',true); END IF;
  IF p_kind NOT IN ('activation','renewal','plan_change','addons_change','cancel','help') OR length(COALESCE(p_reference,''))>120 OR length(COALESCE(p_message,''))>1500 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF p_kind IN ('activation','renewal') THEN
    IF NOT EXISTS(SELECT 1 FROM app_private.subscription_payment_settings WHERE singleton AND length(btrim(instructions))>0) THEN RETURN jsonb_build_object('error','no_instructions'); END IF;
    q:=app_private.subscription_quote(bid,p_system);
    IF q IS NULL OR q->>'kind'<>p_kind OR q->>'quoteId' IS DISTINCT FROM p_quote THEN RETURN jsonb_build_object('error','changed'); END IF;
    IF EXISTS(SELECT 1 FROM app_private.subscription_requests WHERE business_id=bid AND status='pending' AND kind IN ('activation','renewal')) THEN RETURN jsonb_build_object('error','pending'); END IF;
    IF p_mime NOT IN ('image/jpeg','image/png','application/pdf') OR length(COALESCE(p_base64,'')) NOT BETWEEN 12 AND 1466668 OR length(btrim(COALESCE(p_reference,'')))=0 THEN RETURN jsonb_build_object('error','invalid'); END IF;
    BEGIN bytes:=decode(p_base64,'base64'); EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('error','invalid'); END;
    IF octet_length(bytes) NOT BETWEEN 8 AND 1100000 OR
      (p_mime='image/jpeg' AND encode(substring(bytes FROM 1 FOR 3),'hex')<>'ffd8ff') OR
      (p_mime='image/png' AND encode(substring(bytes FROM 1 FOR 8),'hex')<>'89504e470d0a1a0a') OR
      (p_mime='application/pdf' AND encode(substring(bytes FROM 1 FOR 5),'hex')<>'255044462d') THEN RETURN jsonb_build_object('error','invalid'); END IF;
    h:=encode(public.digest(bytes,'sha256'),'hex');
    IF EXISTS(SELECT 1 FROM app_private.subscription_requests WHERE business_id=bid AND status IN ('pending','approved') AND (proof_hash=h OR (license_id=(q->>'licenseId')::uuid AND lower(btrim(reference))=lower(btrim(p_reference))))) THEN RETURN jsonb_build_object('error','duplicate'); END IF;
    INSERT INTO app_private.subscription_requests(id,business_id,requested_by,kind,license_id,quote,amount,reference,message,proof_mime,proof_bytes,proof_hash)
      VALUES(p_id,bid,actor,p_kind,(q->>'licenseId')::uuid,q,(q->>'amount')::numeric,btrim(p_reference),COALESCE(p_message,''),p_mime,bytes,h);
  ELSE
    IF length(btrim(COALESCE(p_message,'')))<3 THEN RETURN jsonb_build_object('error','invalid'); END IF;
    IF EXISTS(SELECT 1 FROM app_private.subscription_requests WHERE business_id=bid AND status='pending' AND kind=p_kind) THEN RETURN jsonb_build_object('error','pending'); END IF;
    INSERT INTO app_private.subscription_requests(id,business_id,requested_by,kind,message) VALUES(p_id,bid,actor,p_kind,btrim(p_message));
  END IF;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    VALUES(bid,actor,'subscription.requested','subscription_request',p_id::text,jsonb_build_object('kind',p_kind,'amount',q->'amount'));
  RETURN jsonb_build_object('id',p_id,'status','pending','businessId',bid);
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_proof(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; result jsonb;
BEGIN
  actor:=app_private.subscription_actor(true);
  SELECT jsonb_build_object('mime',proof_mime,'base64',encode(proof_bytes,'base64')) INTO result FROM app_private.subscription_requests WHERE id=p_id AND proof_bytes IS NOT NULL;
  RETURN result;
END $$;

-- Atomic approval uses the same business lock and payment successor key as the manual license workflow.
CREATE OR REPLACE FUNCTION public.app_subscription_review(p_id uuid,p_system text,p_action text,p_note text,p_confirmed boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; bid uuid; r app_private.subscription_requests%ROWTYPE; l public.app_licenses%ROWTYPE; q jsonb; base date; ends date; starts date; pid uuid; paytype text;
BEGIN
  actor:=app_private.subscription_actor(true);
  IF p_action NOT IN ('approve','reject','resolve') OR length(COALESCE(p_note,''))>1500 OR (p_action IN ('reject','resolve') AND length(btrim(COALESCE(p_note,'')))<3) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT business_id INTO bid FROM app_private.subscription_requests WHERE id=p_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mattsystem-license:'||bid::text,0));
  SELECT * INTO r FROM app_private.subscription_requests WHERE id=p_id FOR UPDATE;
  IF r.status<>'pending' THEN RETURN jsonb_build_object('id',r.id,'status',r.status,'paymentId',r.payment_id,'replayed',true); END IF;
  IF p_action='approve' THEN
    IF p_confirmed IS DISTINCT FROM true OR r.kind NOT IN ('renewal','activation') THEN RETURN jsonb_build_object('error','invalid'); END IF;
    q:=app_private.subscription_quote(bid,p_system);
    IF q IS NULL OR q IS DISTINCT FROM r.quote THEN RETURN jsonb_build_object('error','changed'); END IF;
    SELECT * INTO l FROM public.app_licenses WHERE id=r.license_id FOR UPDATE;
    IF NOT FOUND OR l.updated_at::text IS DISTINCT FROM q->>'revision' THEN RETURN jsonb_build_object('error','changed'); END IF;
    -- Recheck after acquiring the row lock, including any manual payment registered by another session.
    IF app_private.subscription_quote(bid,p_system) IS DISTINCT FROM q THEN RETURN jsonb_build_object('error','changed'); END IF;
    base:=CASE WHEN r.kind='activation' THEN CURRENT_DATE ELSE greatest(CURRENT_DATE,l.expires_at) END;
    starts:=CASE WHEN r.kind='renewal' AND l.expires_at>=CURRENT_DATE THEN l.expires_at+1 ELSE CURRENT_DATE END;
    ends:=(base+make_interval(months=>(q->>'months')::integer))::date;
    IF r.kind='activation' THEN
      UPDATE public.app_licenses SET license_code='MTS-'||upper(replace(gen_random_uuid()::text,'-','')),status='active',sold_at=CURRENT_DATE,expires_at=ends,
        setup_amount=(q->>'setup')::numeric,monthly_amount=(q->>'monthly')::numeric,annual_amount=0,billing_cycle='monthly',billing_term_years=1,billing_day=1,
        configuration_amount=0,configuration_plan=NULL,user_limit=(q->>'userLimit')::integer,device_limit=(q->>'deviceLimit')::integer,modules=q->'modules',is_trial=false,updated_at=now()
        WHERE id=l.id;
      UPDATE public.app_business_config SET modules=q->'modules',updated_by=actor,updated_at=now() WHERE business_id=bid;
      INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status,contracted_at,activated_at,updated_by)
        SELECT bid,k,true,true,'active',now(),now(),actor FROM jsonb_array_elements_text(q->'extras') a(k)
        ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active',contracted_at=COALESCE(app_business_addons.contracted_at,now()),activated_at=now(),deactivated_at=NULL,updated_by=actor,updated_at=now();
      paytype:='setup';
    ELSE
      UPDATE public.app_licenses SET status='active',expires_at=ends,updated_at=now() WHERE id=l.id;
      UPDATE public.app_business_config bc SET modules=COALESCE((SELECT jsonb_agg(DISTINCT k ORDER BY k) FROM jsonb_array_elements_text(COALESCE(bc.modules,'[]')||(q->'modules')) a(k)),'[]'),updated_by=actor,updated_at=now() WHERE business_id=bid;
      UPDATE public.app_business_addons a SET contracted=true,enabled=true,status='active',contracted_at=COALESCE(a.contracted_at,now()),activated_at=COALESCE(a.activated_at,now()),deactivated_at=NULL,updated_by=actor,updated_at=now()
        WHERE a.business_id=bid AND (q->'modules') ? a.module_key AND a.status NOT IN ('suspended','cancelled') AND EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.module_key AND c.commercial_mode='addon');
      paytype:=CASE WHEN l.billing_cycle='annual' THEN 'extra' ELSE 'monthly' END;
    END IF;
    -- Conflict with a concurrent manual charge rolls back ALL writes, including the new expiration.
    INSERT INTO public.app_license_payments(id,license_id,amount,payment_type,period_start,period_end,reference,notes,created_by,payment_after)
      VALUES(r.id,l.id,r.amount,paytype,starts,ends,r.reference,'Transferencia verificada · solicitud '||r.id::text,actor,(q->>'lastPayment')::uuid) RETURNING id INTO pid;
    INSERT INTO public.app_admin_finance_entries(id,entry_date,entry_type,concept,amount,payment_method,notes,created_by)
      SELECT pid,(now() AT TIME ZONE 'America/Asuncion')::date,'income',left('Cobro de suscripción · '||b.name,240),r.amount,'transferencia','license_payment:'||pid::text,actor FROM public.businesses b WHERE b.id=bid;
    UPDATE app_private.subscription_requests SET status='approved',payment_id=pid,review_note=COALESCE(p_note,''),reviewed_by=actor,reviewed_at=now() WHERE id=r.id;
    INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES
      (bid,actor,CASE WHEN r.kind='activation' THEN 'license.trial_converted' ELSE 'license.renewed' END,'license',l.id::text,jsonb_build_object('source','self_service_transfer','renewalRequestId',r.id,'amount',r.amount,'expiresAt',ends,'previousExpiresAt',l.expires_at)),
      (bid,actor,'subscription.approved','subscription_request',r.id::text,jsonb_build_object('paymentId',pid,'amount',r.amount));
    RETURN jsonb_build_object('id',r.id,'status','approved','paymentId',pid,'expiresAt',ends,'businessId',bid);
  END IF;
  IF p_action='resolve' AND r.kind IN ('activation','renewal') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  UPDATE app_private.subscription_requests SET status=CASE WHEN p_action='reject' THEN 'rejected' ELSE 'resolved' END,review_note=btrim(p_note),reviewed_by=actor,reviewed_at=now() WHERE id=r.id;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,actor,'subscription.'||p_action,'subscription_request',r.id::text,jsonb_build_object('kind',r.kind));
  RETURN jsonb_build_object('id',r.id,'status',CASE WHEN p_action='reject' THEN 'rejected' ELSE 'resolved' END,'businessId',bid);
END $$;

REVOKE ALL ON FUNCTION app_private.subscription_actor(boolean),app_private.subscription_quote(uuid,text) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_subscription_overview(text,boolean),public.app_subscription_set_instructions(text),public.app_subscription_submit(uuid,text,text,text,text,text,text,text),public.app_subscription_proof(uuid),public.app_subscription_review(uuid,text,text,text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_subscription_overview(text,boolean),public.app_subscription_set_instructions(text),public.app_subscription_submit(uuid,text,text,text,text,text,text,text),public.app_subscription_proof(uuid),public.app_subscription_review(uuid,text,text,text,boolean) TO mattsystem_app;
