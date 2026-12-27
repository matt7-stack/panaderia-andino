-- Optional loyalty program. No changes to existing licenses, cash, sales or customers.
INSERT INTO public.app_module_catalog(module_key,title,description,category,commercial_mode,monthly_price,setup_price,active,implemented,sort_order)
VALUES ('loyalty_cards','Tarjetas de fidelidad','Tarjetas de visitas y compras, premios e historial por negocio.','operacion','addon',0,0,FALSE,TRUE,165)
ON CONFLICT(module_key) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.app_loyalty_programs (
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 1 AND 40),
 reward text NOT NULL CHECK(length(btrim(reward)) BETWEEN 1 AND 100),
 target smallint NOT NULL CHECK(target BETWEEN 2 AND 20),
 expiry_days smallint NOT NULL CHECK(expiry_days BETWEEN 0 AND 365),
 palette text NOT NULL CHECK(palette IN ('gold','purple','teal')),
 updated_by uuid NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.app_loyalty_cards (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 request_id uuid NOT NULL,
 code text NOT NULL CHECK(code ~ '^VIP-[A-F0-9]{24}$'),
 display_name text NOT NULL DEFAULT '' CHECK(length(display_name)<=80),
 program_name text NOT NULL CHECK(length(btrim(program_name)) BETWEEN 1 AND 40),
 reward text NOT NULL CHECK(length(btrim(reward)) BETWEEN 1 AND 100),
 target smallint NOT NULL CHECK(target BETWEEN 2 AND 20),
 expiry_days smallint NOT NULL CHECK(expiry_days BETWEEN 0 AND 365),
 palette text NOT NULL CHECK(palette IN ('gold','purple','teal')),
 balance integer NOT NULL DEFAULT 0 CHECK(balance BETWEEN -10000 AND 20 AND balance<=target),
 cycle integer NOT NULL DEFAULT 1 CHECK(cycle>0),
 last_visit timestamptz,
 active boolean NOT NULL DEFAULT true,
 issued_by uuid NOT NULL,
 issued_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(business_id,code), UNIQUE(business_id,request_id), UNIQUE(business_id,id)
);
CREATE TABLE IF NOT EXISTS public.app_loyalty_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL,
 card_id uuid NOT NULL,
 request_id uuid NOT NULL,
 event_type text NOT NULL CHECK(event_type IN ('credit','redeem','expire','void')),
 cycle integer NOT NULL CHECK(cycle>0),
 delta integer NOT NULL CHECK(delta BETWEEN -20 AND 20),
 source_kind text CHECK(source_kind IN ('sale','visit')),
 reference text CHECK(length(reference)<=100),
 reversed_event_id uuid,
 reward text,
 actor_user_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(business_id,card_id) REFERENCES public.app_loyalty_cards(business_id,id) ON DELETE CASCADE,
 UNIQUE(business_id,request_id), UNIQUE(business_id,reversed_event_id)
);
-- A receipt or visit can never be credited twice, even to different cards.
CREATE UNIQUE INDEX IF NOT EXISTS app_loyalty_unique_credit ON public.app_loyalty_events(business_id,source_kind,reference) WHERE event_type='credit';
CREATE INDEX IF NOT EXISTS app_loyalty_card_history ON public.app_loyalty_events(business_id,card_id,created_at DESC);

CREATE OR REPLACE FUNCTION public.app_loyalty_allowed(bid uuid, owner_only boolean DEFAULT false)
RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog,public AS $$
 SELECT bid=public.app_ctx_business_id() AND NOT public.app_ctx_is_platform_admin()
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_ctx_user_id() AND u.business_id=bid AND u.active AND NOT u.is_platform_admin
    AND (u.role='admin' OR (NOT owner_only AND u.permissions->'loyalty.operate'='true'::jsonb)))
 AND EXISTS(SELECT 1 FROM public.app_business_addons a JOIN public.app_module_catalog m ON m.module_key=a.module_key
    WHERE a.business_id=bid AND a.module_key='loyalty_cards' AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon')
$$;
REVOKE ALL ON FUNCTION public.app_loyalty_allowed(uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_loyalty_allowed(uuid,boolean) TO mattsystem_app;
ALTER TABLE public.app_loyalty_programs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_loyalty_programs FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_loyalty_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_loyalty_cards FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_loyalty_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_loyalty_events FORCE ROW LEVEL SECURITY;
CREATE POLICY loyalty_program_read ON public.app_loyalty_programs FOR SELECT TO mattsystem_app USING(public.app_loyalty_allowed(business_id,false));
CREATE POLICY loyalty_program_write ON public.app_loyalty_programs FOR ALL TO mattsystem_app USING(public.app_loyalty_allowed(business_id,true)) WITH CHECK(public.app_loyalty_allowed(business_id,true) AND updated_by=public.app_ctx_user_id());
CREATE POLICY loyalty_card_read ON public.app_loyalty_cards FOR SELECT TO mattsystem_app USING(public.app_loyalty_allowed(business_id,false));
CREATE POLICY loyalty_card_issue ON public.app_loyalty_cards FOR INSERT TO mattsystem_app WITH CHECK(public.app_loyalty_allowed(business_id,true) AND issued_by=public.app_ctx_user_id());
CREATE POLICY loyalty_card_update ON public.app_loyalty_cards FOR UPDATE TO mattsystem_app USING(public.app_loyalty_allowed(business_id,false)) WITH CHECK(public.app_loyalty_allowed(business_id,false));
CREATE POLICY loyalty_event_read ON public.app_loyalty_events FOR SELECT TO mattsystem_app USING(public.app_loyalty_allowed(business_id,false));
CREATE POLICY loyalty_event_insert ON public.app_loyalty_events FOR INSERT TO mattsystem_app WITH CHECK(public.app_loyalty_allowed(business_id,event_type='void') AND actor_user_id=public.app_ctx_user_id());
GRANT SELECT,INSERT,UPDATE ON public.app_loyalty_programs,public.app_loyalty_cards TO mattsystem_app;
GRANT SELECT,INSERT ON public.app_loyalty_events TO mattsystem_app;

-- A single transaction locks each card; request IDs survive retries.
-- Independent of operational backup restore: no FK to sales/customers, no cash or stock writes.
CREATE OR REPLACE FUNCTION public.app_loyalty_action(bid uuid, rid uuid, action text, card_code text, source text, ref text, event_to_void uuid)
RETURNS jsonb LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
DECLARE c public.app_loyalty_cards%ROWTYPE; p public.app_loyalty_programs%ROWTYPE; e public.app_loyalty_events%ROWTYPE; previous public.app_loyalty_events%ROWTYPE; actor uuid:=public.app_ctx_user_id(); change integer; normalized text;
BEGIN
 IF public.app_loyalty_allowed(bid,action='void') IS NOT TRUE OR action IS NULL OR action NOT IN ('credit','redeem','void') OR rid IS NULL THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO p FROM public.app_loyalty_programs WHERE business_id=bid;
 IF NOT FOUND OR NOT p.enabled THEN RETURN jsonb_build_object('error','paused'); END IF;
 SELECT * INTO c FROM public.app_loyalty_cards WHERE business_id=bid AND code=card_code AND active FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT * INTO previous FROM public.app_loyalty_events WHERE business_id=bid AND request_id=rid;
 IF FOUND THEN
   IF previous.card_id=c.id AND previous.event_type=action AND (action<>'credit' OR (previous.source_kind=source AND previous.reference=upper(btrim(ref)))) AND (action<>'void' OR previous.reversed_event_id=event_to_void) THEN
     RETURN jsonb_build_object('ok',true,'duplicate',true);
   END IF;
   RETURN jsonb_build_object('error','request_conflict');
 END IF;
 IF action='credit' THEN
   normalized:=upper(btrim(ref));
   IF source IS NULL OR source NOT IN ('sale','visit') OR normalized IS NULL OR length(normalized) NOT BETWEEN 1 AND 100 OR normalized ~ '[[:cntrl:]]' THEN RETURN jsonb_build_object('error','reference'); END IF;
   IF source='sale' AND NOT EXISTS(SELECT 1 FROM public.app_sales s WHERE s.business_id=bid AND s.sale_number=normalized AND s.status='completed' AND s.total>0 AND public.app_user_can_operate_branch(bid,s.branch_id)) THEN RETURN jsonb_build_object('error','sale_invalid'); END IF;
   IF EXISTS(SELECT 1 FROM public.app_loyalty_events WHERE business_id=bid AND event_type='credit' AND source_kind=source AND reference=normalized) THEN RETURN jsonb_build_object('error','duplicate_credit'); END IF;
   IF c.balance>=c.target THEN RETURN jsonb_build_object('error','reward_pending'); END IF;
   IF c.balance>0 AND c.expiry_days>0 AND c.last_visit<=now()-make_interval(days=>c.expiry_days) THEN
     INSERT INTO public.app_loyalty_events(business_id,card_id,request_id,event_type,cycle,delta,actor_user_id) VALUES(bid,c.id,gen_random_uuid(),'expire',c.cycle,-c.balance,actor);
     UPDATE public.app_loyalty_cards SET balance=0,cycle=cycle+1,program_name=p.name,reward=p.reward,target=p.target,expiry_days=p.expiry_days,palette=p.palette WHERE id=c.id RETURNING * INTO c;
   END IF;
   INSERT INTO public.app_loyalty_events(business_id,card_id,request_id,event_type,cycle,delta,source_kind,reference,actor_user_id) VALUES(bid,c.id,rid,'credit',c.cycle,1,source,normalized,actor);
   UPDATE public.app_loyalty_cards SET balance=balance+1,last_visit=now() WHERE id=c.id;
 ELSIF action='redeem' THEN
   IF c.balance<c.target THEN RETURN jsonb_build_object('error','not_ready'); END IF;
   -- An annulled or missing sale must be corrected before redeeming the current cycle.
   IF EXISTS(SELECT 1 FROM public.app_loyalty_events ev WHERE ev.business_id=bid AND ev.card_id=c.id AND ev.cycle=c.cycle AND ev.event_type='credit' AND ev.source_kind='sale'
     AND NOT EXISTS(SELECT 1 FROM public.app_loyalty_events v WHERE v.business_id=bid AND v.reversed_event_id=ev.id)
     AND NOT EXISTS(SELECT 1 FROM public.app_sales s WHERE s.business_id=bid AND s.sale_number=ev.reference AND s.status='completed' AND s.total>0)) THEN RETURN jsonb_build_object('error','sale_reversed'); END IF;
   INSERT INTO public.app_loyalty_events(business_id,card_id,request_id,event_type,cycle,delta,reward,actor_user_id) VALUES(bid,c.id,rid,'redeem',c.cycle,-c.target,c.reward,actor);
   UPDATE public.app_loyalty_cards SET balance=0,cycle=cycle+1,last_visit=NULL,program_name=p.name,reward=p.reward,target=p.target,expiry_days=p.expiry_days,palette=p.palette WHERE id=c.id;
 ELSE
   SELECT * INTO e FROM public.app_loyalty_events WHERE business_id=bid AND card_id=c.id AND id=event_to_void AND event_type='credit';
   IF NOT FOUND OR EXISTS(SELECT 1 FROM public.app_loyalty_events WHERE business_id=bid AND reversed_event_id=event_to_void) THEN RETURN jsonb_build_object('error','invalid_correction'); END IF;
   -- Expired credit already had no value. A redeemed credit is deducted from the next cycle.
   change:=CASE WHEN EXISTS(SELECT 1 FROM public.app_loyalty_events WHERE business_id=bid AND card_id=c.id AND cycle=e.cycle AND event_type='expire') THEN 0 ELSE -1 END;
   IF c.balance+change < -10000 THEN RETURN jsonb_build_object('error','invalid_correction'); END IF;
   INSERT INTO public.app_loyalty_events(business_id,card_id,request_id,event_type,cycle,delta,reversed_event_id,reference,actor_user_id) VALUES(bid,c.id,rid,'void',c.cycle,change,e.id,e.reference,actor);
   UPDATE public.app_loyalty_cards SET balance=balance+change WHERE id=c.id;
 END IF;
 RETURN jsonb_build_object('ok',true);
EXCEPTION WHEN unique_violation THEN RETURN jsonb_build_object('error','duplicate_credit');
END; $$;
REVOKE ALL ON FUNCTION public.app_loyalty_action(uuid,uuid,text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_loyalty_action(uuid,uuid,text,text,text,text,uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261227_loyalty_cards') ON CONFLICT(version) DO NOTHING;
