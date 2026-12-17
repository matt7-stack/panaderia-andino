-- Additional metadata leaves the existing session and backup columns intact.
CREATE TABLE IF NOT EXISTS public.app_cash_timers(
 session_id uuid PRIMARY KEY REFERENCES public.app_cash_sessions(id) ON DELETE CASCADE,
 business_id uuid NOT NULL,branch_id uuid NOT NULL,
 mode text NOT NULL CHECK(mode IN ('alert','auto','manual')),
 due_at timestamptz, scheduled_by uuid, scheduled_at timestamptz NOT NULL DEFAULT now(),
 executed_at timestamptz, source text, counted_at timestamptz, counted_by uuid
);
CREATE INDEX IF NOT EXISTS cash_due_idx ON public.app_cash_timers(business_id,branch_id,due_at) WHERE mode='auto' AND executed_at IS NULL;
ALTER TABLE public.app_cash_timers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_cash_timers FROM PUBLIC,mattsystem_app;
GRANT SELECT ON public.app_cash_timers TO mattsystem_app;
DROP POLICY IF EXISTS cash_timer_read ON public.app_cash_timers;
CREATE POLICY cash_timer_read ON public.app_cash_timers FOR SELECT TO mattsystem_app USING(public.app_context_is_valid() AND business_id=public.app_context_business_id() AND public.app_user_can_view_branch(business_id,branch_id));
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_cash_expire(bid uuid,br uuid) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE n integer:=0; item record; expected numeric; global_run boolean;
BEGIN
 global_run:=bid IS NULL AND br IS NULL AND public.app_context_is_platform_admin();
 IF (public.app_context_is_valid() AND (global_run OR (bid=public.app_context_business_id() AND public.app_user_can_view_branch(bid,br)))) IS NOT TRUE THEN RETURN 0; END IF;
 FOR item IN SELECT s.id,s.opening_amount,s.business_id,s.branch_id,t.due_at FROM public.app_cash_timers t
 JOIN public.app_cash_sessions s ON s.id=t.session_id AND s.business_id=t.business_id AND s.branch_id=t.branch_id
 WHERE (global_run OR (t.business_id=bid AND t.branch_id=br)) AND t.mode='auto' AND t.executed_at IS NULL AND t.due_at<=clock_timestamp() AND s.status='open'
 ORDER BY s.id FOR UPDATE OF s,t
 LOOP
   SELECT item.opening_amount+coalesce(sum(CASE WHEN movement_type='income' THEN amount ELSE -amount END),0) INTO expected
   FROM public.app_cash_movements WHERE business_id=item.business_id AND branch_id=item.branch_id AND cash_session_id=item.id
   AND lower(coalesce(nullif(btrim(payment_method),''),'Efectivo')) IN ('efectivo','cash');
   UPDATE public.app_cash_sessions SET status='closed',closed_at=item.due_at,closed_by=NULL,expected_amount=expected,closing_amount=NULL,difference=NULL WHERE id=item.id AND status='open';
   IF FOUND THEN
     UPDATE public.app_cash_timers SET executed_at=clock_timestamp(),source='timer' WHERE session_id=item.id;
     n:=n+1;
   END IF;
 END LOOP;
 RETURN n;
END $$;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_cash_shift(bid uuid,br uuid,op text,sid uuid,kind text,minutes integer,amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE actor public.app_users%ROWTYPE; s public.app_cash_sessions%ROWTYPE; deadline timestamptz; can_close boolean;
BEGIN
 IF (public.app_context_is_valid() AND bid=public.app_context_business_id() AND NOT public.app_context_is_platform_admin() AND public.app_user_can_operate_branch(bid,br)) IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO actor FROM public.app_users WHERE business_id=bid AND id=public.app_context_user_id() AND active;
 IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
 can_close:=actor.role='admin' OR coalesce(actor.permissions @> '{"cash.close":true}',false);
 IF op='open' THEN
   IF (actor.role='admin' OR actor.permissions @> '{"cash.open":true}') IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
 ELSIF op IS NULL OR op NOT IN ('timer','count') OR NOT can_close THEN RETURN '{"error":"forbidden"}'; END IF;
 IF op IN ('open','count') AND (amount BETWEEN 0 AND 999999999999 AND amount=trunc(amount)) IS NOT TRUE THEN RETURN '{"error":"amount"}'; END IF;
 IF op='count' THEN
   UPDATE public.app_cash_sessions cs SET closing_amount=amount,difference=amount-cs.expected_amount
   WHERE cs.id=sid AND cs.business_id=bid AND cs.branch_id=br AND cs.status='closed' AND cs.closing_amount IS NULL AND cs.expected_amount IS NOT NULL
   AND EXISTS(SELECT 1 FROM public.app_cash_timers t WHERE t.session_id=sid AND t.executed_at IS NOT NULL AND t.counted_at IS NULL)
   RETURNING * INTO s;
   IF NOT FOUND THEN RETURN '{"error":"changed"}'; END IF;
   UPDATE public.app_cash_timers SET counted_at=clock_timestamp(),counted_by=actor.id WHERE session_id=sid;
   RETURN jsonb_build_object('session',to_jsonb(s));
 END IF;
 IF kind IS NULL OR kind NOT IN ('manual','auto','alert') OR (kind='auto' AND NOT can_close) OR (kind<>'manual' AND (minutes BETWEEN 1 AND 1440) IS NOT TRUE) THEN RETURN '{"error":"timer"}'; END IF;
 IF op='open' THEN
   INSERT INTO public.app_cash_sessions(business_id,branch_id,opened_by,opening_amount,status) VALUES(bid,br,actor.id,amount,'open')
   ON CONFLICT(business_id,branch_id) WHERE status='open' DO NOTHING RETURNING * INTO s;
 ELSE
   SELECT * INTO s FROM public.app_cash_sessions WHERE business_id=bid AND branch_id=br AND id=sid AND status='open' FOR UPDATE;
 END IF;
 IF s.id IS NULL OR EXISTS(SELECT 1 FROM public.app_cash_timers WHERE session_id=s.id AND mode='auto' AND due_at<=clock_timestamp()) THEN RETURN '{"error":"changed"}'; END IF;
 IF kind<>'manual' THEN deadline:=clock_timestamp()+make_interval(mins=>minutes); END IF;
 INSERT INTO public.app_cash_timers(session_id,business_id,branch_id,mode,due_at,scheduled_by)
 VALUES(s.id,bid,br,kind,deadline,actor.id)
 ON CONFLICT(session_id) DO UPDATE SET mode=excluded.mode,due_at=excluded.due_at,scheduled_by=excluded.scheduled_by,scheduled_at=clock_timestamp();
 RETURN jsonb_build_object('session',to_jsonb(s),'dueAt',deadline);
END $$;
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_cash_timer_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
 IF TG_TABLE_NAME='app_cash_sessions' THEN
   IF NEW.opened_automatically AND EXISTS(SELECT 1 FROM public.app_cash_timers t JOIN public.app_cash_sessions s ON s.id=t.session_id WHERE t.business_id=NEW.business_id AND t.branch_id=NEW.branch_id AND t.executed_at IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.app_cash_sessions z WHERE z.business_id=t.business_id AND z.branch_id=t.branch_id AND z.opened_at>s.opened_at)) THEN RAISE EXCEPTION 'Manual opening required' USING ERRCODE='MST01'; END IF;
 ELSE
   IF EXISTS(SELECT 1 FROM public.app_cash_timers WHERE session_id=NEW.cash_session_id AND mode='auto' AND due_at<=clock_timestamp()) THEN RAISE EXCEPTION 'Shift ended' USING ERRCODE='MST01'; END IF;
 END IF;
 RETURN NEW;
END $$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_cash_timer_guard(),public.app_cash_expire(uuid,uuid),public.app_cash_shift(uuid,uuid,text,uuid,text,integer,numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_cash_expire(uuid,uuid),public.app_cash_shift(uuid,uuid,text,uuid,text,integer,numeric) TO mattsystem_app;
DROP TRIGGER IF EXISTS app_timer_deadline ON public.app_cash_movements;
CREATE TRIGGER app_timer_deadline BEFORE INSERT ON public.app_cash_movements FOR EACH ROW EXECUTE FUNCTION public.app_cash_timer_guard();
DROP TRIGGER IF EXISTS app_timer_reopen ON public.app_cash_sessions;
CREATE TRIGGER app_timer_reopen BEFORE INSERT ON public.app_cash_sessions FOR EACH ROW EXECUTE FUNCTION public.app_cash_timer_guard();
