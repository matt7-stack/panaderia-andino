-- 034 bridge: install after 026 and BEFORE 032/033 when upgrading an older app.
-- Also safe on branches that already have 032/033. No tenant data is deleted.
BEGIN;
SET LOCAL lock_timeout='5s';

-- Fail before any backfill if a business cannot resolve its historical branch.
DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.businesses b
    WHERE NOT EXISTS (
      SELECT 1 FROM public.app_branches br
      WHERE br.business_id=b.id AND br.is_main=TRUE
    )
  ) THEN
    RAISE EXCEPTION 'Cada negocio debe tener una sucursal principal antes de migrar.';
  END IF;
END
$migration$;

-- Keep the backfill and the new BEFORE INSERT triggers atomic with respect to
-- old app requests, including rows inserted since migration 026 was installed.
LOCK TABLE public.app_sales,public.app_purchases,public.app_inventory_movements,
  public.app_cash_sessions,public.app_cash_movements,public.app_financial_entries,
  public.app_production_batches IN SHARE ROW EXCLUSIVE MODE;

UPDATE public.app_sales t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;
UPDATE public.app_purchases t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;
UPDATE public.app_inventory_movements t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;
UPDATE public.app_cash_sessions t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;
UPDATE public.app_cash_movements t SET branch_id=c.branch_id
FROM public.app_cash_sessions c WHERE c.business_id=t.business_id AND c.id=t.cash_session_id AND t.branch_id IS NULL;
UPDATE public.app_financial_entries t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;
UPDATE public.app_production_batches t SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=t.business_id AND b.is_main=TRUE AND t.branch_id IS NULL;

CREATE OR REPLACE FUNCTION public.app_assign_legacy_operation_branch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog,public
AS $function$
DECLARE session_branch UUID;
BEGIN
  -- A cash movement follows its cash session, including legacy clients which
  -- omit branch_id. Never silently move a cash movement to the main branch.
  IF TG_TABLE_NAME='app_cash_movements' THEN
    SELECT c.branch_id INTO session_branch FROM public.app_cash_sessions c
    WHERE c.business_id=NEW.business_id AND c.id=NEW.cash_session_id;
    IF session_branch IS NULL THEN
      RAISE EXCEPTION 'La caja no existe o no pertenece a una sucursal accesible.' USING ERRCODE='23514';
    END IF;
    IF NEW.branch_id IS NOT NULL AND NEW.branch_id<>session_branch THEN
      RAISE EXCEPTION 'El movimiento y su caja deben pertenecer a la misma sucursal.' USING ERRCODE='23514';
    END IF;
    NEW.branch_id:=session_branch;
  ELSIF NEW.branch_id IS NULL THEN
    SELECT b.id INTO NEW.branch_id FROM public.app_branches b
    WHERE b.business_id=NEW.business_id AND b.is_main=TRUE;
  END IF;
  IF NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'El negocio no tiene una sucursal principal.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.app_assign_legacy_operation_branch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_assign_legacy_operation_branch() TO mattsystem_app;

DO $migration$
DECLARE table_name TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'app_sales','app_purchases','app_inventory_movements','app_cash_sessions',
    'app_cash_movements','app_financial_entries','app_production_batches'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS app_00_assign_legacy_branch ON public.%I',table_name);
    EXECUTE format('CREATE TRIGGER app_00_assign_legacy_branch BEFORE INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.app_assign_legacy_operation_branch()',table_name);
  END LOOP;
END
$migration$;

ALTER TABLE public.app_receivable_debts ADD COLUMN IF NOT EXISTS branch_id UUID;
ALTER TABLE public.app_receivable_payments ADD COLUMN IF NOT EXISTS branch_id UUID;

-- Existing payment UPDATE triggers only accept an audited reversal and create
-- its ledger entries. Suppress those named triggers ONLY for this metadata
-- backfill inside the same transaction/table lock, then restore them. No other
-- user trigger or FK is disabled, and failure rolls the whole migration back.
ALTER TABLE public.app_receivable_debts DISABLE TRIGGER app_receivable_debts_guard_insert_update;
ALTER TABLE public.app_receivable_payments DISABLE TRIGGER app_receivable_payments_guard_insert_update;
ALTER TABLE public.app_receivable_payments DISABLE TRIGGER app_receivable_payments_sync_finance_update;

UPDATE public.app_receivable_debts d SET branch_id=b.id
FROM public.app_branches b WHERE b.business_id=d.business_id AND b.is_main=TRUE AND d.branch_id IS NULL;
UPDATE public.app_receivable_payments p SET branch_id=d.branch_id
FROM public.app_receivable_debts d WHERE d.business_id=p.business_id AND d.id=p.debt_id AND p.branch_id IS NULL;

ALTER TABLE public.app_receivable_debts ENABLE TRIGGER app_receivable_debts_guard_insert_update;
ALTER TABLE public.app_receivable_payments ENABLE TRIGGER app_receivable_payments_guard_insert_update;
ALTER TABLE public.app_receivable_payments ENABLE TRIGGER app_receivable_payments_sync_finance_update;

ALTER TABLE public.app_receivable_debts ALTER COLUMN branch_id SET NOT NULL;
ALTER TABLE public.app_receivable_payments ALTER COLUMN branch_id SET NOT NULL;

DO $migration$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.app_receivable_debts'::regclass AND conname='app_receivable_debts_business_branch_fk') THEN
    ALTER TABLE public.app_receivable_debts ADD CONSTRAINT app_receivable_debts_business_branch_fk
      FOREIGN KEY(business_id,branch_id) REFERENCES public.app_branches(business_id,id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.app_receivable_debts'::regclass AND conname='app_receivable_debts_business_branch_id_key') THEN
    ALTER TABLE public.app_receivable_debts ADD CONSTRAINT app_receivable_debts_business_branch_id_key UNIQUE(business_id,branch_id,id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.app_receivable_payments'::regclass AND conname='app_receivable_payments_business_branch_fk') THEN
    ALTER TABLE public.app_receivable_payments ADD CONSTRAINT app_receivable_payments_business_branch_fk
      FOREIGN KEY(business_id,branch_id) REFERENCES public.app_branches(business_id,id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.app_receivable_payments'::regclass AND conname='app_receivable_payments_branch_debt_fk') THEN
    ALTER TABLE public.app_receivable_payments ADD CONSTRAINT app_receivable_payments_branch_debt_fk
      FOREIGN KEY(business_id,branch_id,debt_id) REFERENCES public.app_receivable_debts(business_id,branch_id,id) ON DELETE RESTRICT;
  END IF;
END
$migration$;
CREATE INDEX IF NOT EXISTS app_receivable_debts_business_branch_created_idx ON public.app_receivable_debts(business_id,branch_id,created_at DESC);
CREATE INDEX IF NOT EXISTS app_receivable_payments_business_branch_paid_idx ON public.app_receivable_payments(business_id,branch_id,paid_at DESC);

CREATE OR REPLACE FUNCTION public.app_assign_receivable_branch()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog,public
AS $function$
DECLARE debt_branch UUID;
BEGIN
  IF TG_OP='UPDATE' AND (
    NEW.business_id IS DISTINCT FROM OLD.business_id OR NEW.branch_id IS DISTINCT FROM OLD.branch_id
  ) THEN
    RAISE EXCEPTION 'No se puede trasladar una deuda o un pago a otro negocio o sucursal.' USING ERRCODE='23514';
  END IF;
  IF TG_TABLE_NAME='app_receivable_payments' THEN
    SELECT d.branch_id INTO debt_branch FROM public.app_receivable_debts d
    WHERE d.business_id=NEW.business_id AND d.id=NEW.debt_id;
    IF debt_branch IS NULL THEN
      RAISE EXCEPTION 'La deuda no existe o no pertenece a una sucursal accesible.' USING ERRCODE='23514';
    END IF;
    IF NEW.branch_id IS NOT NULL AND NEW.branch_id<>debt_branch THEN
      RAISE EXCEPTION 'El pago y su deuda deben pertenecer a la misma sucursal.' USING ERRCODE='23514';
    END IF;
    NEW.branch_id:=debt_branch;
  ELSIF NEW.branch_id IS NULL THEN
    SELECT b.id INTO NEW.branch_id FROM public.app_branches b
    WHERE b.business_id=NEW.business_id AND b.is_main=TRUE;
  END IF;
  IF NEW.branch_id IS NULL THEN
    RAISE EXCEPTION 'El negocio no tiene una sucursal principal.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$function$;
REVOKE ALL ON FUNCTION public.app_assign_receivable_branch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_assign_receivable_branch() TO mattsystem_app;

DROP TRIGGER IF EXISTS app_receivable_debts_00_assign_branch ON public.app_receivable_debts;
CREATE TRIGGER app_receivable_debts_00_assign_branch BEFORE INSERT OR UPDATE ON public.app_receivable_debts
FOR EACH ROW EXECUTE FUNCTION public.app_assign_receivable_branch();
DROP TRIGGER IF EXISTS app_receivable_payments_00_assign_branch ON public.app_receivable_payments;
CREATE TRIGGER app_receivable_payments_00_assign_branch BEFORE INSERT OR UPDATE ON public.app_receivable_payments
FOR EACH ROW EXECUTE FUNCTION public.app_assign_receivable_branch();

-- Keep all payment validation, idempotency and debt status semantics from 015
-- and 016. Only the originating branch and the cash-session lookup change.
CREATE OR REPLACE FUNCTION public.app_receivables_sync_payment_finance()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO pg_catalog,public
AS $function$
DECLARE
  debt_description TEXT;
  cash_session UUID;
  entry_kind TEXT;
  action_kind TEXT;
  amount_value NUMERIC(14,2);
  description_value TEXT;
BEGIN
  SELECT description INTO debt_description FROM public.app_receivable_debts
   WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND id=NEW.debt_id;
  IF TG_OP='INSERT' THEN
    entry_kind:='income'; action_kind:='payment'; amount_value:=NEW.amount;
    description_value:='Cobro de cuenta por cobrar: '||COALESCE(debt_description,'Deuda');
  ELSE
    entry_kind:='expense'; action_kind:='reversal'; amount_value:=NEW.amount;
    description_value:='Anulación de cobro de cuenta por cobrar: '||COALESCE(debt_description,'Deuda');
  END IF;

  INSERT INTO public.app_financial_entries(
    business_id,branch_id,entry_type,category,description,amount,payment_method,reference,paid_at,actor_user_id,
    receivable_debt_id,receivable_payment_id,receivable_action
  ) VALUES (
    NEW.business_id,NEW.branch_id,entry_kind,'Cuentas por cobrar',description_value,amount_value,
    NEW.payment_method,'CC-'||NEW.id::text,CASE WHEN action_kind='payment' THEN NEW.paid_at ELSE NEW.reversed_at END,
    CASE WHEN action_kind='payment' THEN NEW.actor_user_id ELSE NEW.reversed_by END,
    NEW.debt_id,NEW.id,action_kind
  );

  IF lower(btrim(NEW.payment_method)) IN ('efectivo','cash') THEN
    SELECT id INTO cash_session FROM public.app_cash_sessions
      WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND status='open'
      ORDER BY opened_at DESC LIMIT 1 FOR UPDATE;
    IF cash_session IS NOT NULL THEN
      INSERT INTO public.app_cash_movements(
        business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id,
        receivable_debt_id,receivable_payment_id,receivable_action
      ) VALUES (
        NEW.business_id,NEW.branch_id,cash_session,entry_kind,'Cuentas por cobrar',description_value,amount_value,
        NEW.payment_method,'CC-'||NEW.id::text,
        CASE WHEN action_kind='payment' THEN NEW.actor_user_id ELSE NEW.reversed_by END,
        NEW.debt_id,NEW.id,action_kind
      );
    END IF;
  END IF;

  IF TG_OP='INSERT' THEN
    UPDATE public.app_receivable_debts SET
      status=CASE WHEN (SELECT COALESCE(SUM(amount),0) FROM public.app_receivable_payments
        WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND debt_id=NEW.debt_id AND status='active')>=amount
        THEN 'paid' ELSE 'open' END,
      updated_at=NOW()
    WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND id=NEW.debt_id;
    INSERT INTO public.app_receivable_audit(business_id,debt_id,payment_id,actor_user_id,event_type,details)
    VALUES(NEW.business_id,NEW.debt_id,NEW.id,NEW.actor_user_id,'payment_recorded',
      jsonb_build_object('amount',NEW.amount,'payment_method',NEW.payment_method,'paid_at',NEW.paid_at,'branch_id',NEW.branch_id));
  ELSE
    UPDATE public.app_receivable_debts SET status='open',updated_at=NOW()
      WHERE business_id=NEW.business_id AND branch_id=NEW.branch_id AND id=NEW.debt_id AND status='paid';
    INSERT INTO public.app_receivable_audit(business_id,debt_id,payment_id,actor_user_id,event_type,details)
    VALUES(NEW.business_id,NEW.debt_id,NEW.id,NEW.reversed_by,'payment_reversed',
      jsonb_build_object('amount',NEW.amount,'reason',NEW.reversal_reason,'reversed_at',NEW.reversed_at,'branch_id',NEW.branch_id));
  END IF;
  RETURN NEW;
END
$function$;

-- Restrictive policies preserve the existing tenant policies. The expressions
-- deliberately do not depend on helpers from 032: this bridge runs before it.
DO $migration$
DECLARE
  table_name TEXT;
  view_expression TEXT;
  operate_expression TEXT;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['app_receivable_debts','app_receivable_payments'] LOOP
    view_expression:=format(
      '(public.app_is_platform_admin() OR (business_id=public.app_current_business_id() AND (EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=%1$I.business_id AND u.role=''admin'' AND u.active=TRUE) OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=%1$I.business_id AND a.branch_id=%1$I.branch_id AND a.user_id=public.app_context_user_id() AND a.can_view=TRUE))))',table_name);
    operate_expression:=replace(view_expression,'a.can_view=TRUE','a.can_operate=TRUE');
    EXECUTE format('DROP POLICY IF EXISTS mattsystem_branch_scope_select ON public.%I',table_name);
    EXECUTE format('DROP POLICY IF EXISTS mattsystem_branch_scope_insert ON public.%I',table_name);
    EXECUTE format('DROP POLICY IF EXISTS mattsystem_branch_scope_update ON public.%I',table_name);
    EXECUTE format('DROP POLICY IF EXISTS mattsystem_branch_scope_delete ON public.%I',table_name);
    EXECUTE format('CREATE POLICY mattsystem_branch_scope_select ON public.%I AS RESTRICTIVE FOR SELECT USING (%s)',table_name,view_expression);
    EXECUTE format('CREATE POLICY mattsystem_branch_scope_insert ON public.%I AS RESTRICTIVE FOR INSERT WITH CHECK (%s)',table_name,operate_expression);
    EXECUTE format('CREATE POLICY mattsystem_branch_scope_update ON public.%I AS RESTRICTIVE FOR UPDATE USING (%s) WITH CHECK (%s)',table_name,operate_expression,operate_expression);
    EXECUTE format('CREATE POLICY mattsystem_branch_scope_delete ON public.%I AS RESTRICTIVE FOR DELETE USING (%s)',table_name,operate_expression);
  END LOOP;
END
$migration$;

DROP POLICY IF EXISTS mattsystem_branch_scope_select ON public.app_receivable_audit;
CREATE POLICY mattsystem_branch_scope_select ON public.app_receivable_audit AS RESTRICTIVE FOR SELECT
USING (EXISTS(SELECT 1 FROM public.app_receivable_debts d WHERE d.business_id=app_receivable_audit.business_id AND d.id=app_receivable_audit.debt_id));
DROP POLICY IF EXISTS mattsystem_branch_scope_insert ON public.app_receivable_audit;
CREATE POLICY mattsystem_branch_scope_insert ON public.app_receivable_audit AS RESTRICTIVE FOR INSERT
WITH CHECK (EXISTS(SELECT 1 FROM public.app_receivable_debts d WHERE d.business_id=app_receivable_audit.business_id AND d.id=app_receivable_audit.debt_id AND (
  public.app_is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=d.business_id AND u.role='admin' AND u.active=TRUE)
  OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=d.business_id AND a.branch_id=d.branch_id AND a.user_id=public.app_context_user_id() AND a.can_operate=TRUE)
)));
DROP POLICY IF EXISTS mattsystem_branch_scope_update ON public.app_receivable_audit;
CREATE POLICY mattsystem_branch_scope_update ON public.app_receivable_audit AS RESTRICTIVE FOR UPDATE
USING (EXISTS(SELECT 1 FROM public.app_receivable_debts d WHERE d.business_id=app_receivable_audit.business_id AND d.id=app_receivable_audit.debt_id AND (
  public.app_is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=d.business_id AND u.role='admin' AND u.active=TRUE)
  OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=d.business_id AND a.branch_id=d.branch_id AND a.user_id=public.app_context_user_id() AND a.can_operate=TRUE)
)))
WITH CHECK (EXISTS(SELECT 1 FROM public.app_receivable_debts d WHERE d.business_id=app_receivable_audit.business_id AND d.id=app_receivable_audit.debt_id AND (
  public.app_is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=d.business_id AND u.role='admin' AND u.active=TRUE)
  OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=d.business_id AND a.branch_id=d.branch_id AND a.user_id=public.app_context_user_id() AND a.can_operate=TRUE)
)));
DROP POLICY IF EXISTS mattsystem_branch_scope_delete ON public.app_receivable_audit;
CREATE POLICY mattsystem_branch_scope_delete ON public.app_receivable_audit AS RESTRICTIVE FOR DELETE
USING (EXISTS(SELECT 1 FROM public.app_receivable_debts d WHERE d.business_id=app_receivable_audit.business_id AND d.id=app_receivable_audit.debt_id AND (
  public.app_is_platform_admin()
  OR EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=public.app_context_user_id() AND u.business_id=d.business_id AND u.role='admin' AND u.active=TRUE)
  OR EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=d.business_id AND a.branch_id=d.branch_id AND a.user_id=public.app_context_user_id() AND a.can_operate=TRUE)
)));

INSERT INTO public.schema_migrations(version)
VALUES('034_branch_compatibility_and_receivable_finance')
ON CONFLICT(version) DO NOTHING;
COMMIT;
