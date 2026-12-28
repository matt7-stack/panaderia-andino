-- Trial receivables entitlement: preserve paid add-on access and allow only the
-- selected, active, unexpired MATTSYSTEM trial with the module in both configs.
-- Invoker rights: tenant RLS remains in force; no commercial records are written.
BEGIN;
CREATE OR REPLACE FUNCTION public.app_receivables_entitled(bid uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path=pg_catalog,public
AS $entitlement$
 SELECT EXISTS (
  SELECT 1 FROM public.app_module_catalog m
  WHERE m.module_key='receivables' AND m.active AND m.implemented AND m.commercial_mode='addon'
  AND (
   EXISTS (SELECT 1 FROM public.app_business_addons a WHERE a.business_id=bid AND a.module_key=m.module_key
    AND a.contracted AND a.enabled AND a.status='active')
   OR EXISTS (
    SELECT 1 FROM public.businesses b
    JOIN public.app_business_config c ON c.business_id=b.id
    JOIN LATERAL (
     SELECT l.is_trial,l.status,l.expires_at,l.modules
     FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))='mattsystem'
     ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC
     LIMIT 1
    ) lic ON TRUE
    WHERE b.id=bid AND b.active AND lic.is_trial IS TRUE AND lic.status='active'
      AND lic.expires_at IS NOT NULL AND lic.expires_at>=CURRENT_DATE
      AND jsonb_typeof(c.modules)='array' AND c.modules ? 'receivables'
      AND jsonb_typeof(lic.modules)='array' AND lic.modules ? 'receivables'
   )
  )
 )
$entitlement$;
REVOKE ALL ON FUNCTION public.app_receivables_entitled(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_receivables_entitled(uuid) TO mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_receivables_guard_debt_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE paid_total NUMERIC(14,2);
BEGIN
  IF TG_OP='INSERT' THEN
    IF NOT public.app_receivables_entitled(NEW.business_id) THEN
      RAISE EXCEPTION 'El complemento de cuentas por cobrar no está habilitado.' USING ERRCODE='42501';
    END IF;
    IF NEW.actor_user_id IS NULL OR NOT EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=NEW.actor_user_id AND u.business_id=NEW.business_id
        AND u.is_platform_admin=FALSE AND u.active=TRUE
    ) THEN
      RAISE EXCEPTION 'El usuario que registra la deuda no pertenece al negocio o está inactivo.' USING ERRCODE='42501';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.business_id<>NEW.business_id OR OLD.customer_id<>NEW.customer_id OR
     OLD.actor_user_id IS DISTINCT FROM NEW.actor_user_id THEN
    RAISE EXCEPTION 'No se puede trasladar una deuda a otro negocio o cliente ni cambiar su autor.' USING ERRCODE='23514';
  END IF;
  IF NOT public.app_receivables_entitled(NEW.business_id) THEN
    RAISE EXCEPTION 'El complemento de cuentas por cobrar no está habilitado.' USING ERRCODE='42501';
  END IF;
  IF NEW.actor_user_id IS NULL OR NOT EXISTS(
    SELECT 1 FROM app_users u WHERE u.id=NEW.actor_user_id AND u.business_id=NEW.business_id
      AND u.is_platform_admin=FALSE AND u.active=TRUE
  ) THEN
    RAISE EXCEPTION 'El usuario que modifica la deuda no pertenece al negocio o está inactivo.' USING ERRCODE='42501';
  END IF;
  SELECT COALESCE(SUM(amount),0) INTO paid_total FROM app_receivable_payments
    WHERE business_id=OLD.business_id AND debt_id=OLD.id AND status='active';
  IF NEW.amount<paid_total THEN
    RAISE EXCEPTION 'El importe no puede ser inferior a los pagos ya recibidos.' USING ERRCODE='23514';
  END IF;
  IF OLD.status='cancelled' AND NEW.status<>'cancelled' THEN
    RAISE EXCEPTION 'Una deuda anulada no se puede reactivar.' USING ERRCODE='23514';
  END IF;
  IF NEW.status='cancelled' AND paid_total>0 THEN
    RAISE EXCEPTION 'No se puede anular una deuda con pagos activos.' USING ERRCODE='23514';
  END IF;
  IF NEW.status='paid' AND paid_total<NEW.amount THEN
    RAISE EXCEPTION 'La deuda no puede marcarse pagada si conserva saldo.' USING ERRCODE='23514';
  END IF;
  IF NEW.status='open' AND paid_total>=NEW.amount THEN
    RAISE EXCEPTION 'La deuda debe figurar pagada cuando no conserva saldo.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$function$;

CREATE OR REPLACE FUNCTION public.app_receivables_guard_payment()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
DECLARE
  debt_row app_receivable_debts%ROWTYPE;
  paid_total NUMERIC(14,2);
BEGIN
  IF TG_OP='INSERT' AND NEW.idempotency_key IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.business_id::text || ':' || NEW.idempotency_key,0));
    IF EXISTS (
      SELECT 1 FROM app_receivable_payments
      WHERE business_id=NEW.business_id AND idempotency_key=NEW.idempotency_key
    ) THEN
      RETURN NULL;
    END IF;
  END IF;

  SELECT * INTO debt_row FROM app_receivable_debts
   WHERE business_id=NEW.business_id AND id=NEW.debt_id FOR UPDATE;
  IF NOT FOUND OR debt_row.status='cancelled' THEN
    RAISE EXCEPTION 'La deuda no existe o está anulada.' USING ERRCODE='23514';
  END IF;
  IF TG_OP='INSERT' AND NOT public.app_receivables_entitled(NEW.business_id) THEN
    RAISE EXCEPTION 'El complemento de cuentas por cobrar no está habilitado.' USING ERRCODE='42501';
  END IF;
  IF TG_OP='INSERT' THEN
    IF NEW.actor_user_id IS NULL OR NOT EXISTS(
      SELECT 1 FROM app_users u WHERE u.id=NEW.actor_user_id AND u.business_id=NEW.business_id
        AND u.is_platform_admin=FALSE AND u.active=TRUE
    ) THEN
      RAISE EXCEPTION 'El usuario que registra el pago no pertenece al negocio o está inactivo.' USING ERRCODE='42501';
    END IF;
    IF NOT (
      COALESCE((SELECT CASE WHEN jsonb_typeof(st.data->'paymentMethods')='array'
        THEN st.data->'paymentMethods' ELSE '["Efectivo","Transferencia","Tarjeta","QR"]'::jsonb END
        FROM app_state st WHERE st.business_id=NEW.business_id LIMIT 1),
        '["Efectivo","Transferencia","Tarjeta","QR"]'::jsonb)
      @> jsonb_build_array(NEW.payment_method)
    ) THEN
      RAISE EXCEPTION 'El método de pago no está habilitado para este negocio.' USING ERRCODE='23514';
    END IF;
    SELECT COALESCE(SUM(amount),0) INTO paid_total
      FROM app_receivable_payments
      WHERE business_id=NEW.business_id AND debt_id=NEW.debt_id AND status='active';
    IF NEW.amount > debt_row.amount-paid_total THEN
      RAISE EXCEPTION 'El pago supera el saldo pendiente.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;

  IF OLD.business_id<>NEW.business_id OR OLD.debt_id<>NEW.debt_id OR
     OLD.amount<>NEW.amount OR OLD.payment_method<>NEW.payment_method OR
     OLD.paid_at<>NEW.paid_at OR OLD.idempotency_key<>NEW.idempotency_key OR
     OLD.actor_user_id IS DISTINCT FROM NEW.actor_user_id THEN
    RAISE EXCEPTION 'Los datos de un pago son inmutables; registrá una anulación auditada.' USING ERRCODE='23514';
  END IF;
  IF OLD.status='reversed' OR NEW.status<>'reversed' OR NEW.reversed_at IS NULL OR NEW.reversed_by IS NULL OR
     NOT EXISTS(SELECT 1 FROM app_users u WHERE u.id=NEW.reversed_by AND u.business_id=NEW.business_id
       AND u.is_platform_admin=FALSE AND u.active=TRUE) THEN
    RAISE EXCEPTION 'Transición de pago o usuario anulador no permitido.' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END
$function$;

INSERT INTO public.schema_migrations(version) VALUES('20261228_trial_receivables_entitlement') ON CONFLICT(version) DO NOTHING;
COMMIT;
