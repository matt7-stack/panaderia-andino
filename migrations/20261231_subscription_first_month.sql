-- Additive versioned commercial model. Existing licenses and pending requests retain their terms.
ALTER TABLE public.app_licenses ADD COLUMN IF NOT EXISTS subscription_model text;
ALTER TABLE public.app_licenses ADD COLUMN IF NOT EXISTS subscription_anchor_day integer;
ALTER TABLE public.app_licenses ADD COLUMN IF NOT EXISTS subscription_paid_from date;
ALTER TABLE public.app_license_payments ADD COLUMN IF NOT EXISTS subscription_model text;
ALTER TABLE public.app_license_payments ADD COLUMN IF NOT EXISTS covered_monthly_amount numeric(16,2);
ALTER TABLE app_private.subscription_requests ADD COLUMN IF NOT EXISTS manual_method text CHECK(manual_method IN ('transferencia','efectivo'));

CREATE OR REPLACE FUNCTION app_private.subscription_due(p_start date,p_months integer,p_anchor integer)
RETURNS date LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog AS $$
  SELECT (target+least(p_anchor,extract(day from target+interval '1 month - 1 day')::integer)-1)::date
  FROM (SELECT (date_trunc('month',p_start::timestamp)+make_interval(months=>p_months))::date AS target) t
$$;
CREATE OR REPLACE FUNCTION app_private.subscription_quote_v2(p_business uuid,p_system text,p_selection jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE l public.app_licenses%ROWTYPE; p public.app_license_plan_settings%ROWTYPE; q jsonb; selected jsonb; extras jsonb;
  setup numeric:=0; monthly numeric:=0; annual numeric:=0; amount numeric; months integer; ul integer; dl integer; kind text; today date:=(now() AT TIME ZONE 'America/Asuncion')::date; starts date; due date; anchor integer; cycle text; timing text; chosen_plan text; first_recurring numeric:=0; extra_monthly numeric:=0; selection jsonb; new_license boolean:=false; proposal public.app_quotations%ROWTYPE; fixed_quote boolean:=false; base_modules jsonb; config_amount numeric:=0;
BEGIN
  SELECT * INTO l FROM public.app_licenses WHERE business_id=p_business AND lower(btrim(system_name))=lower(btrim(p_system))
    ORDER BY (status='active' AND (expires_at IS NULL OR expires_at>=today)) DESC,created_at DESC,id DESC LIMIT 1;
  IF NOT FOUND THEN
    -- A business may be created before it contracts. No fictitious trial or license is persisted.
    new_license:=true;
    SELECT bc.updated_at,COALESCE(bc.modules,'[]') INTO l.updated_at,l.modules FROM public.app_business_config bc WHERE bc.business_id=p_business;
    IF NOT FOUND THEN RETURN NULL; END IF;
    l.id:=md5('mattsystem-subscription:'||p_business::text||':'||lower(btrim(p_system)))::uuid;
    l.business_id:=p_business;l.system_name:=p_system;l.status:='active';l.plan:='basic';l.is_trial:=true;
    IF EXISTS(SELECT 1 FROM public.app_licenses x WHERE x.id=l.id) THEN RETURN NULL; END IF;
  ELSIF l.status NOT IN ('active','expired') THEN RETURN NULL; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.businesses b WHERE b.id=p_business AND b.active AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL))
    OR NOT EXISTS(SELECT 1 FROM public.app_business_config WHERE business_id=p_business)
    OR EXISTS(SELECT 1 FROM public.app_licenses o WHERE o.business_id=p_business AND o.id<>l.id AND lower(btrim(o.system_name))=lower(btrim(l.system_name)) AND o.status='active' AND (o.expires_at IS NULL OR o.expires_at>=today)) THEN RETURN NULL; END IF;
  IF l.is_trial THEN
    -- Legacy quotes retain their negotiated manual flow. New accepted offers are
    -- read from their immutable commercial snapshot, never today's catalog prices.
    IF EXISTS(SELECT 1 FROM public.app_quotations WHERE business_id=p_business AND is_module_expansion=false) THEN
      SELECT * INTO proposal FROM public.app_quotations WHERE business_id=p_business AND is_module_expansion=false ORDER BY created_at DESC,id DESC LIMIT 1;
      IF proposal.status NOT IN ('accepted','converted') OR proposal.price_breakdown->'firstMonthIncluded' IS DISTINCT FROM 'true'::jsonb
        OR proposal.plan_type NOT IN ('monthly','annual') OR jsonb_typeof(proposal.price_breakdown->'includedModules') IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
      fixed_quote:=true;
    END IF;
    chosen_plan:=CASE WHEN fixed_quote THEN proposal.price_breakdown->>'licensePlanKey' ELSE COALESCE(p_selection->>'plan',l.plan) END;
    cycle:=CASE WHEN fixed_quote THEN proposal.plan_type ELSE COALESCE(p_selection->>'cycle','monthly') END;
    timing:=CASE WHEN new_license THEN 'immediate' ELSE COALESCE(p_selection->>'timing','preserve') END;
    IF chosen_plan NOT IN ('basic','professional','enterprise') OR cycle NOT IN ('monthly','annual') OR timing NOT IN ('preserve','immediate')
      OR (fixed_quote AND (COALESCE(p_selection->>'plan',chosen_plan)<>chosen_plan OR COALESCE(p_selection->>'cycle',cycle)<>cycle)) THEN RETURN NULL; END IF;
    SELECT * INTO p FROM public.app_license_plan_settings ps WHERE ps.plan_key=chosen_plan;
    IF NOT FOUND THEN RETURN NULL; END IF;
    base_modules:=CASE WHEN fixed_quote THEN proposal.price_breakdown->'includedModules' ELSE p.modules END;
    IF jsonb_typeof(base_modules)<>'array' OR jsonb_array_length(base_modules)=0 THEN RETURN NULL; END IF;
    IF fixed_quote THEN selection:=proposal.modules;
      IF jsonb_typeof(selection) IS DISTINCT FROM 'array' THEN RETURN NULL; END IF;
    ELSIF p_selection ? 'addons' THEN
      IF jsonb_typeof(p_selection->'addons')<>'array' OR jsonb_array_length(p_selection->'addons')>20 THEN RETURN NULL; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_selection->'addons') a(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.k AND c.active AND c.implemented AND c.commercial_mode='addon')) THEN RETURN NULL; END IF;
      selection:=p_selection->'addons';
    ELSE
      SELECT COALESCE(jsonb_agg(c.module_key ORDER BY c.module_key),'[]'::jsonb) INTO selection
        FROM public.app_module_catalog c WHERE c.commercial_mode='addon' AND COALESCE(l.modules,'[]') ? c.module_key AND c.active AND c.implemented;
    END IF;
    SELECT COALESCE(jsonb_agg(DISTINCT k ORDER BY k),'[]'::jsonb) INTO selected FROM jsonb_array_elements_text(base_modules||selection) a(k);
    SELECT COALESCE(jsonb_agg(k ORDER BY k),'[]'::jsonb) INTO extras FROM jsonb_array_elements_text(selected) a(k) WHERE NOT base_modules ? k;
    IF fixed_quote AND p_selection ? 'addons' AND (SELECT COALESCE(jsonb_agg(DISTINCT k ORDER BY k),'[]') FROM jsonb_array_elements_text(p_selection->'addons') a(k)) IS DISTINCT FROM extras THEN RETURN NULL; END IF;
    IF EXISTS(SELECT 1 FROM jsonb_array_elements_text(base_modules) a(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.k AND c.active AND c.implemented AND c.commercial_mode='core'))
       OR EXISTS(SELECT 1 FROM jsonb_array_elements_text(extras) a(k) WHERE NOT EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.k AND c.active AND c.implemented AND c.commercial_mode IN ('addon','core')))
       OR (selected ? 'delivery' AND NOT selected ?& ARRAY['products','sales','inventory','cash'])
       OR (selected ?| ARRAY['sales','inventory','purchases','recipes','production'] AND NOT selected ? 'products')
       OR (selected ? 'users' AND NOT selected ? 'employees') THEN RETURN NULL; END IF;
    IF EXISTS(SELECT 1 FROM public.app_business_addons a WHERE a.business_id=p_business AND a.contracted AND a.status='active' AND NOT selected ? a.module_key) THEN RETURN NULL; END IF;
    months:=CASE WHEN cycle='annual' THEN 12 ELSE 1 END;
    IF fixed_quote THEN
      setup:=proposal.setup_amount;monthly:=(proposal.price_breakdown->>'renewalMonthlyAmount')::numeric;
      annual:=CASE WHEN cycle='annual' THEN proposal.annual_amount ELSE 0 END;
      amount:=(proposal.price_breakdown->>'initialPayable')::numeric;first_recurring:=amount-setup;
      SELECT COALESCE(sum((item->>'setup')::numeric),0) INTO config_amount FROM jsonb_array_elements(COALESCE(proposal.price_breakdown->'services','[]')) item WHERE item->>'key'='configuration';
      ul:=(proposal.price_breakdown->>'userLimit')::integer;dl:=(proposal.price_breakdown->>'deviceLimit')::integer;
      IF config_amount<0 OR config_amount>setup OR first_recurring<0 OR (cycle='monthly' AND proposal.monthly_amount IS DISTINCT FROM monthly) THEN RETURN NULL; END IF;
    ELSE
      SELECT p.setup_amount+COALESCE(sum(COALESCE((p.module_prices->c.module_key->>'setup')::numeric,c.setup_price)),0),
             p.monthly_amount+COALESCE(sum(COALESCE((p.module_prices->c.module_key->>'monthly')::numeric,c.monthly_price)),0)
        INTO setup,monthly FROM public.app_module_catalog c WHERE extras ? c.module_key;
      extra_monthly:=monthly-p.monthly_amount;
      IF cycle='annual' THEN
        IF p.annual_discount_percent IS NULL OR p.annual_discount_percent NOT BETWEEN 0 AND 100 THEN RETURN NULL; END IF;
        annual:=round(monthly*12*(100-p.annual_discount_percent)/100);
        first_recurring:=round((p.monthly_amount*11+extra_monthly*12)*(100-p.annual_discount_percent)/100);
      ELSE first_recurring:=extra_monthly; END IF;
      amount:=setup+first_recurring;ul:=p.user_limit;dl:=p.device_limit;
    END IF;
    kind:='activation';
    starts:=CASE WHEN timing='preserve' THEN greatest(today,l.expires_at+1) ELSE today END;
    selection:=jsonb_build_object('plan',chosen_plan,'cycle',cycle,'timing',timing,'addons',extras);
    IF (ul IS NOT NULL AND (ul<1 OR ul>500)) OR (dl IS NOT NULL AND (dl<1 OR dl>100)) OR setup<0 OR monthly<0 OR monthly=0 THEN RETURN NULL; END IF;
  ELSE
    IF l.expires_at IS NULL OR (l.billing_cycle IS NULL OR l.billing_cycle NOT IN ('monthly','annual')) THEN RETURN NULL; END IF;
    IF l.subscription_model IS DISTINCT FROM 'first_month_included' THEN RETURN app_private.subscription_quote(p_business,p_system); END IF;
    kind:='renewal'; chosen_plan:=l.plan; cycle:=l.billing_cycle; starts:=greatest(today,l.expires_at);
    selection:='{}'::jsonb; selected:=COALESCE(l.modules,'[]'); extras:='[]';
    ul:=l.user_limit; dl:=l.device_limit;
    IF l.billing_cycle='annual' THEN annual:=l.annual_amount; months:=12*COALESCE(l.billing_term_years,1); amount:=annual*COALESCE(l.billing_term_years,1);
    ELSE monthly:=l.monthly_amount; months:=1; amount:=monthly; END IF;
  END IF;
  IF amount IS NULL OR amount<=0 OR amount>1000000000 OR trunc(amount)<>amount OR months NOT BETWEEN 1 AND 60 OR trunc(setup)<>setup OR trunc(monthly)<>monthly OR trunc(annual)<>annual THEN RETURN NULL; END IF;
  -- An end-of-month start keeps the end-of-month anchor; otherwise retain the original day.
  anchor:=CASE WHEN kind='renewal' AND l.expires_at>=today THEN l.subscription_anchor_day ELSE extract(day from starts)::integer END;
  IF (kind='activation' OR l.expires_at<today) AND starts=(date_trunc('month',starts)+interval '1 month - 1 day')::date THEN anchor:=31; END IF;
  IF anchor IS NULL OR anchor NOT BETWEEN 1 AND 31 THEN RETURN NULL; END IF;
  due:=app_private.subscription_due(starts,months,anchor);
  q:=jsonb_build_object('model','first_month_included','newLicense',new_license,'fixedQuote',fixed_quote,'quotationId',CASE WHEN fixed_quote THEN proposal.id ELSE NULL END,'quotationRevision',CASE WHEN fixed_quote THEN proposal.updated_at::text ELSE NULL END,'configurationAmount',config_amount,'selection',selection,'startsAt',starts,'nextDue',due,'anchor',anchor,
    'firstRecurring',first_recurring,'kind',kind,'licenseId',l.id,'plan',chosen_plan,'amount',amount,'setup',setup,'monthly',monthly,'annual',annual,
    'months',months,'cycle',CASE WHEN months=1 THEN 'monthly' ELSE 'annual' END,'modules',selected,'extras',extras,'userLimit',ul,'deviceLimit',dl,
    'expiresAt',l.expires_at,'revision',l.updated_at::text,
    'lastPayment',COALESCE((SELECT id FROM public.app_license_payments WHERE license_id=l.id ORDER BY paid_at DESC,id DESC LIMIT 1),'00000000-0000-0000-0000-000000000000'::uuid));
  RETURN q||jsonb_build_object('quoteId',encode(public.digest(convert_to(q::text,'UTF8'),'sha256'),'hex'));
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_overview_v2(p_system text,p_admin boolean,p_selection jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; bid uuid; q jsonb; result jsonb; requests jsonb; license jsonb; plans jsonb; addons jsonb; payments jsonb; industry text; catalog_modules jsonb;
BEGIN
  actor:=app_private.subscription_actor(p_admin);
  SELECT business_id INTO bid FROM public.app_users WHERE id=actor;
  result:=public.app_subscription_overview(p_system,p_admin);
  IF NOT p_admin THEN
    q:=app_private.subscription_quote_v2(bid,p_system,p_selection);
    SELECT jsonb_build_object('plan',l.plan,'status',CASE WHEN l.expires_at<(now() AT TIME ZONE 'America/Asuncion')::date AND l.status='active' THEN 'expired' ELSE l.status END,'trial',l.is_trial,'cycle',l.billing_cycle,'expiresAt',l.expires_at,
      'activatedAt',l.sold_at,'paidFrom',l.subscription_paid_from,'monthly',l.monthly_amount,'annual',l.annual_amount,'modules',l.modules)
    INTO license FROM public.app_licenses l WHERE l.business_id=bid AND lower(btrim(l.system_name))=lower(btrim(p_system))
      ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=(now() AT TIME ZONE 'America/Asuncion')::date)) DESC,l.created_at DESC,l.id DESC LIMIT 1;
    IF license IS NULL AND (q->>'newLicense')::boolean THEN
      license:=jsonb_build_object('plan',q->>'plan','status','pending','trial',false,'unlicensed',true,'modules','[]'::jsonb);
    END IF;
    SELECT bc.industry_key INTO industry FROM public.app_business_config bc WHERE bc.business_id=bid;
    SELECT COALESCE(jsonb_agg(to_jsonb(x) ORDER BY x.paid_at DESC),'[]') INTO payments FROM (
      SELECT p.id,p.amount,p.payment_type,p.period_start,p.period_end,p.paid_at,p.reference,p.voided_at,
      p.subscription_model,p.covered_monthly_amount FROM public.app_license_payments p JOIN public.app_licenses l ON l.id=p.license_id WHERE l.business_id=bid ORDER BY p.paid_at DESC LIMIT 100
    ) x;
    SELECT COALESCE(jsonb_agg(jsonb_build_object('key',c.module_key,'name',c.title) ORDER BY c.sort_order),'[]') INTO catalog_modules FROM public.app_module_catalog c WHERE c.active AND c.implemented AND c.commercial_mode IN ('core','addon');
    IF (license->>'trial')::boolean OR (license->>'unlicensed')::boolean THEN
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key',p.plan_key,'name',p.display_name,'setup',p.setup_amount,'monthly',p.monthly_amount,'modules',p.modules,'userLimit',p.user_limit,'deviceLimit',p.device_limit) ORDER BY p.monthly_amount),'[]') INTO plans
        FROM public.app_license_plan_settings p WHERE p.plan_key IN ('basic','professional','enterprise');
      SELECT COALESCE(jsonb_agg(jsonb_build_object('key',c.module_key,'name',c.title) ORDER BY c.sort_order),'[]') INTO addons FROM public.app_module_catalog c WHERE c.active AND c.implemented AND c.commercial_mode='addon';
    END IF;
  END IF;
  SELECT COALESCE(jsonb_agg(to_jsonb(r) ORDER BY (r.status='pending') DESC,r.created_at DESC),'[]') INTO requests FROM (
    SELECT sr.id,sr.kind,sr.status,sr.license_id,sr.amount,sr.reference,sr.message,sr.created_at,sr.reviewed_at,sr.review_note,sr.payment_id,
      sr.proof_mime,sr.quote->>'plan' AS plan,sr.quote->>'months' AS months,sr.quote->>'setup' AS setup,sr.quote->>'monthly' AS monthly,
      sr.quote->>'expiresAt' AS previous_expiry,sr.quote->>'model' AS model,sr.quote->>'cycle' AS cycle,
      sr.quote->>'startsAt' AS starts_at,sr.quote->>'nextDue' AS next_due,b.name AS business_name,
      CASE WHEN p_admin AND sr.status='pending' AND sr.quote->>'model'='first_month_included' THEN app_private.subscription_quote_v2(sr.business_id,p_system,sr.quote->'selection') ELSE NULL END AS review_quote
    FROM app_private.subscription_requests sr JOIN public.businesses b ON b.id=sr.business_id
    WHERE p_admin OR sr.business_id=bid ORDER BY (sr.status='pending') DESC,sr.created_at DESC LIMIT 100
  ) r;
  RETURN result||jsonb_build_object('quote',q,'license',license,'plans',COALESCE(plans,'[]'),'addons',COALESCE(addons,'[]'),'industry',industry,'moduleCatalog',COALESCE(catalog_modules,'[]'),'payments',COALESCE(payments,'[]'),'requests',requests);
END $$;
CREATE OR REPLACE FUNCTION public.app_subscription_submit_v2(p_id uuid,p_system text,p_kind text,p_quote text,p_reference text,p_message text,p_mime text,p_base64 text,p_selection jsonb)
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
    q:=app_private.subscription_quote_v2(bid,p_system,p_selection);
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

CREATE OR REPLACE FUNCTION public.app_subscription_review_v2(p_id uuid,p_system text,p_action text,p_note text,p_confirmed boolean,p_review_quote text)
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
  -- Preserve the exact contract and calculation of requests sent before rollout.
  IF r.quote->>'model' IS DISTINCT FROM 'first_month_included' OR p_action<>'approve' THEN
    RETURN public.app_subscription_review(p_id,p_system,p_action,p_note,p_confirmed);
  END IF;
  IF p_action='approve' THEN
    IF p_confirmed IS DISTINCT FROM true OR r.kind NOT IN ('renewal','activation') THEN RETURN jsonb_build_object('error','invalid'); END IF;
    q:=app_private.subscription_quote_v2(bid,p_system,r.quote->'selection');
    IF q IS NULL OR (q-ARRAY['startsAt','nextDue','anchor','quoteId']) IS DISTINCT FROM (r.quote-ARRAY['startsAt','nextDue','anchor','quoteId'])
      OR q->>'quoteId' IS DISTINCT FROM p_review_quote THEN RETURN jsonb_build_object('error','changed'); END IF;
    IF (q->>'newLicense')::boolean THEN
      IF EXISTS(SELECT 1 FROM public.app_licenses x WHERE x.id=r.license_id OR (x.business_id=bid AND lower(btrim(x.system_name))=lower(btrim(p_system)))) THEN RETURN jsonb_build_object('error','changed'); END IF;
      l.id:=r.license_id;
    ELSE
      SELECT * INTO l FROM public.app_licenses WHERE id=r.license_id FOR UPDATE;
      IF NOT FOUND OR l.updated_at::text IS DISTINCT FROM q->>'revision' THEN RETURN jsonb_build_object('error','changed'); END IF;
    END IF;
    -- Recheck after acquiring the row lock, including any manual payment registered by another session.
    IF app_private.subscription_quote_v2(bid,p_system,r.quote->'selection') IS DISTINCT FROM q THEN RETURN jsonb_build_object('error','changed'); END IF;
    starts:=(q->>'startsAt')::date; ends:=(q->>'nextDue')::date;
    IF r.kind='activation' THEN
      IF (q->>'newLicense')::boolean THEN
        INSERT INTO public.app_licenses(id,business_id,license_code,system_name,plan,status,sold_at,expires_at,setup_amount,monthly_amount,billing_day,user_limit,device_limit,created_by,is_trial,modules)
        VALUES(l.id,bid,'MTS-'||upper(replace(gen_random_uuid()::text,'-','')),p_system,q->>'plan','pending',(now() AT TIME ZONE 'America/Asuncion')::date,ends,
          (q->>'setup')::numeric,(q->>'monthly')::numeric,least(28,(q->>'anchor')::integer),(q->>'userLimit')::integer,(q->>'deviceLimit')::integer,actor,false,q->'modules');
      END IF;
      UPDATE public.app_licenses SET license_code='MTS-'||upper(replace(gen_random_uuid()::text,'-','')),status='active',
        plan=q->>'plan',license_type='subscription',sold_at=(now() AT TIME ZONE 'America/Asuncion')::date,expires_at=ends,
        setup_amount=(q->>'setup')::numeric-COALESCE((q->>'configurationAmount')::numeric,0),monthly_amount=CASE WHEN q->>'cycle'='monthly' THEN (q->>'monthly')::numeric ELSE 0 END,
        annual_amount=(q->>'annual')::numeric,billing_cycle=q->>'cycle',billing_term_years=1,billing_day=least(28,(q->>'anchor')::integer),
        configuration_amount=COALESCE((q->>'configurationAmount')::numeric,0),configuration_plan=NULL,user_limit=(q->>'userLimit')::integer,device_limit=(q->>'deviceLimit')::integer,
        modules=q->'modules',is_trial=false,subscription_model='first_month_included',subscription_anchor_day=(q->>'anchor')::integer,
        subscription_paid_from=starts,updated_at=now() WHERE id=l.id;
      UPDATE public.app_business_config SET modules=q->'modules',updated_by=actor,updated_at=now() WHERE business_id=bid;
      INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status,contracted_at,activated_at,updated_by)
        SELECT bid,k,true,true,'active',now(),now(),actor FROM jsonb_array_elements_text(q->'extras') a(k)
        ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active',contracted_at=COALESCE(app_business_addons.contracted_at,now()),activated_at=now(),deactivated_at=NULL,updated_by=actor,updated_at=now();
      UPDATE public.app_business_addons SET contracted=false,enabled=false,status='cancelled',deactivated_at=now(),updated_by=actor,updated_at=now()
        WHERE business_id=bid AND NOT contracted AND status IN ('pending','not_contracted') AND NOT (q->'extras') ? module_key AND EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=app_business_addons.module_key AND c.commercial_mode='addon');
      IF (q->>'fixedQuote')::boolean THEN
        UPDATE public.app_quotations SET status='converted',updated_at=now() WHERE id=(q->>'quotationId')::uuid AND status='accepted';
      END IF;
      paytype:='setup';
    ELSE
      UPDATE public.app_licenses SET status='active',expires_at=ends,subscription_paid_from=starts,subscription_anchor_day=(q->>'anchor')::integer,updated_at=now() WHERE id=l.id;
      UPDATE public.app_business_config bc SET modules=COALESCE((SELECT jsonb_agg(DISTINCT k ORDER BY k) FROM jsonb_array_elements_text(COALESCE(bc.modules,'[]')||(q->'modules')) a(k)),'[]'),updated_by=actor,updated_at=now() WHERE business_id=bid;
      UPDATE public.app_business_addons a SET contracted=true,enabled=true,status='active',contracted_at=COALESCE(a.contracted_at,now()),activated_at=COALESCE(a.activated_at,now()),deactivated_at=NULL,updated_by=actor,updated_at=now()
        WHERE a.business_id=bid AND (q->'modules') ? a.module_key AND a.status NOT IN ('suspended','cancelled') AND EXISTS(SELECT 1 FROM public.app_module_catalog c WHERE c.module_key=a.module_key AND c.commercial_mode='addon');
      paytype:=CASE WHEN l.billing_cycle='annual' THEN 'extra' ELSE 'monthly' END;
    END IF;
    -- Conflict with a concurrent manual charge rolls back ALL writes, including the new expiration.
    INSERT INTO public.app_license_payments(id,license_id,amount,payment_type,period_start,period_end,reference,notes,created_by,payment_after,subscription_model,covered_monthly_amount)
      VALUES(r.id,l.id,r.amount,paytype,starts,ends,r.reference,CASE WHEN r.manual_method IS NOT NULL THEN 'Cobro manual verificado · solicitud ' ELSE 'Transferencia verificada · solicitud ' END||r.id::text,actor,(q->>'lastPayment')::uuid,'first_month_included',CASE WHEN q->>'cycle'='monthly' THEN (q->>'monthly')::numeric ELSE NULL END) RETURNING id INTO pid;
    INSERT INTO public.app_admin_finance_entries(id,entry_date,entry_type,concept,amount,payment_method,notes,created_by)
      SELECT pid,(now() AT TIME ZONE 'America/Asuncion')::date,'income',left('Cobro de suscripción · '||b.name,240),r.amount,COALESCE(r.manual_method,'transferencia'),'license_payment:'||pid::text,actor FROM public.businesses b WHERE b.id=bid;
    UPDATE app_private.subscription_requests SET status='approved',payment_id=pid,quote=q,review_note=COALESCE(p_note,''),reviewed_by=actor,reviewed_at=now() WHERE id=r.id;
    INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES
      (bid,actor,CASE WHEN r.kind='activation' AND (q->>'newLicense')::boolean THEN 'license.created' WHEN r.kind='activation' THEN 'license.trial_converted' ELSE 'license.renewed' END,'license',l.id::text,jsonb_build_object('source','self_service_transfer','renewalRequestId',r.id,'amount',r.amount,'expiresAt',ends,'previousExpiresAt',l.expires_at)),
      (bid,actor,'subscription.approved','subscription_request',r.id::text,jsonb_build_object('paymentId',pid,'amount',r.amount));
    RETURN jsonb_build_object('id',r.id,'status','approved','paymentId',pid,'expiresAt',ends,'nextDue',ends,'businessId',bid);
  END IF;
  IF p_action='resolve' AND r.kind IN ('activation','renewal') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  UPDATE app_private.subscription_requests SET status=CASE WHEN p_action='reject' THEN 'rejected' ELSE 'resolved' END,review_note=btrim(p_note),reviewed_by=actor,reviewed_at=now() WHERE id=r.id;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(bid,actor,'subscription.'||p_action,'subscription_request',r.id::text,jsonb_build_object('kind',r.kind));
  RETURN jsonb_build_object('id',r.id,'status',CASE WHEN p_action='reject' THEN 'rejected' ELSE 'resolved' END,'businessId',bid);
END $$;

REVOKE ALL ON FUNCTION app_private.subscription_due(date,integer,integer),app_private.subscription_quote_v2(uuid,text,jsonb) FROM PUBLIC,mattsystem_app;
REVOKE ALL ON FUNCTION public.app_subscription_overview_v2(text,boolean,jsonb),public.app_subscription_submit_v2(uuid,text,text,text,text,text,text,text,jsonb),public.app_subscription_review_v2(uuid,text,text,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_subscription_overview_v2(text,boolean,jsonb),public.app_subscription_submit_v2(uuid,text,text,text,text,text,text,text,jsonb),public.app_subscription_review_v2(uuid,text,text,text,boolean,text) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_subscription_owner_proof(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; bid uuid; result jsonb;
BEGIN
  actor:=app_private.subscription_actor(false);
  SELECT business_id INTO bid FROM public.app_users WHERE id=actor;
  SELECT jsonb_build_object('mime',proof_mime,'base64',encode(proof_bytes,'base64')) INTO result
    FROM app_private.subscription_requests WHERE id=p_id AND business_id=bid AND proof_bytes IS NOT NULL;
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.app_subscription_owner_proof(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_subscription_owner_proof(uuid) TO mattsystem_app;

-- Administrative receipt intake uses the same quote, request, lock, audit and
-- atomic financial approval. No artificial bank receipt or revenue is created.
CREATE OR REPLACE FUNCTION public.app_subscription_admin_quote_v2(p_business uuid,p_system text,p_selection jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; offer jsonb;
BEGIN
  actor:=app_private.subscription_actor(true);
  offer:=app_private.subscription_quote_v2(p_business,p_system,p_selection);
  IF offer->>'model' IS DISTINCT FROM 'first_month_included' THEN RETURN NULL; END IF;
  RETURN offer;
END $$;

CREATE OR REPLACE FUNCTION public.app_subscription_manual_v2(p_id uuid,p_business uuid,p_system text,p_selection jsonb,p_quote text,p_reference text,p_mime text,p_base64 text,p_confirmed boolean,p_method text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,app_private AS $$
DECLARE actor uuid; offer jsonb; result jsonb; bytes bytea; h text; old app_private.subscription_requests%ROWTYPE;
BEGIN
  actor:=app_private.subscription_actor(true);
  IF p_method NOT IN ('transferencia','efectivo') OR p_confirmed IS DISTINCT FROM true OR length(btrim(COALESCE(p_reference,''))) NOT BETWEEN 1 AND 120 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mattsystem-license:'||p_business::text,0));
  SELECT * INTO old FROM app_private.subscription_requests WHERE id=p_id AND business_id=p_business;
  IF FOUND THEN RETURN jsonb_build_object('id',old.id,'status',old.status,'paymentId',old.payment_id,'replayed',true); END IF;
  offer:=app_private.subscription_quote_v2(p_business,p_system,p_selection);
  IF offer IS NULL OR offer->>'model' IS DISTINCT FROM 'first_month_included' OR offer->>'quoteId' IS DISTINCT FROM p_quote THEN RETURN jsonb_build_object('error','changed'); END IF;
  IF EXISTS(SELECT 1 FROM app_private.subscription_requests WHERE business_id=p_business AND status='pending' AND kind IN ('activation','renewal')) THEN RETURN jsonb_build_object('error','pending'); END IF;
  IF p_mime NOT IN ('image/jpeg','image/png','application/pdf') OR length(COALESCE(p_base64,'')) NOT BETWEEN 12 AND 1466668 THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN bytes:=decode(p_base64,'base64'); EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('error','invalid'); END;
  IF octet_length(bytes) NOT BETWEEN 8 AND 1100000 OR
      (p_mime='image/jpeg' AND encode(substring(bytes FROM 1 FOR 3),'hex')<>'ffd8ff') OR
      (p_mime='image/png' AND encode(substring(bytes FROM 1 FOR 8),'hex')<>'89504e470d0a1a0a') OR
      (p_mime='application/pdf' AND encode(substring(bytes FROM 1 FOR 5),'hex')<>'255044462d') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  h:=encode(public.digest(bytes,'sha256'),'hex');
  IF EXISTS(SELECT 1 FROM app_private.subscription_requests WHERE business_id=p_business AND status IN ('pending','approved') AND (proof_hash=h OR (license_id=(offer->>'licenseId')::uuid AND lower(btrim(reference))=lower(btrim(p_reference))))) THEN RETURN jsonb_build_object('error','duplicate'); END IF;
  INSERT INTO app_private.subscription_requests(id,business_id,requested_by,kind,license_id,quote,amount,reference,message,proof_mime,proof_bytes,proof_hash,manual_method)
  VALUES(p_id,p_business,actor,offer->>'kind',(offer->>'licenseId')::uuid,offer,(offer->>'amount')::numeric,btrim(p_reference),'Contratación manual · '||p_method,p_mime,bytes,h,p_method);
  result:=public.app_subscription_review_v2(p_id,p_system,'approve','Cobro real verificado por el administrador',true,p_quote);
  IF result ? 'error' THEN
    DELETE FROM app_private.subscription_requests WHERE id=p_id AND status='pending';
    RETURN result;
  END IF;
  INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
  VALUES(p_business,actor,'subscription.manual_payment','subscription_request',p_id::text,jsonb_build_object('method',p_method,'amount',offer->'amount'));
  RETURN result;
END $$;
REVOKE ALL ON FUNCTION public.app_subscription_admin_quote_v2(uuid,text,jsonb),public.app_subscription_manual_v2(uuid,uuid,text,jsonb,text,text,text,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_subscription_admin_quote_v2(uuid,text,jsonb),public.app_subscription_manual_v2(uuid,uuid,text,jsonb,text,text,text,text,boolean,text) TO mattsystem_app;
