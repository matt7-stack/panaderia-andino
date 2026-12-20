-- MATTSYSTEM V1: owner-controlled operational notices, no financial mutations.
CREATE TABLE IF NOT EXISTS public.app_business_automation_settings(
 business_id uuid PRIMARY KEY REFERENCES public.businesses(id) ON DELETE CASCADE,
 rules jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(rules)='object' AND octet_length(rules::text)<=512 AND rules - ARRAY['stock','purchases','debts','expenses','weekly','monthly','cash','anomalies'] = '{}'::jsonb AND NOT jsonb_path_exists(rules, '$.* ? (@.type() != "boolean")')),
 days_before smallint NOT NULL DEFAULT 3 CHECK(days_before BETWEEN 0 AND 30),
 expense_limit numeric(15,0) NOT NULL DEFAULT 0 CHECK(expense_limit BETWEEN 0 AND 1000000000000),
 updated_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.app_business_automation_events(
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES public.app_users(id) ON DELETE CASCADE,
 rule_key text NOT NULL CHECK(rule_key IN ('stock','debts','expenses','weekly','monthly','cash','anomalies')),
 period_key date NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(business_id,user_id,rule_key,period_key)
);
ALTER TABLE public.app_business_automation_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_business_automation_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE public.app_business_automation_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_business_automation_events FORCE ROW LEVEL SECURITY;
CREATE POLICY automation_read ON public.app_business_automation_settings FOR SELECT TO mattsystem_app USING(app_ctx_is_platform_admin() OR (business_id=app_ctx_business_id() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin)));
CREATE POLICY automation_insert ON public.app_business_automation_settings FOR INSERT TO mattsystem_app WITH CHECK(business_id=app_ctx_business_id() AND updated_by=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
CREATE POLICY automation_update ON public.app_business_automation_settings FOR UPDATE TO mattsystem_app USING(business_id=app_ctx_business_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin)) WITH CHECK(business_id=app_ctx_business_id() AND updated_by=app_ctx_user_id() AND NOT app_ctx_is_platform_admin() AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=app_ctx_user_id() AND u.business_id=app_ctx_business_id() AND u.role='admin' AND u.active AND NOT u.is_platform_admin));
CREATE POLICY automation_events_admin ON public.app_business_automation_events FOR ALL TO mattsystem_app USING(app_ctx_is_platform_admin()) WITH CHECK(app_ctx_is_platform_admin());
GRANT SELECT,INSERT,UPDATE ON public.app_business_automation_settings TO mattsystem_app;
GRANT SELECT,INSERT ON public.app_business_automation_events TO mattsystem_app;
-- Daily notices use the existing signed service context. Separate sources are never added together.
CREATE OR REPLACE FUNCTION public.app_business_automation_daily(p_system text)
RETURNS jsonb LANGUAGE plpgsql SECURITY INVOKER SET search_path=public,pg_temp AS $$
DECLARE
 d date := (now() AT TIME ZONE 'America/Asuncion')::date;
 w date := date_trunc('week',d::timestamp)::date;
 m date := date_trunc('month',d::timestamp)::date;
 c record; k text; title text; msg text; period date;
 low_count bigint; debt_count bigint; open_count bigint; mismatch_count bigint; total_created bigint:=0; affected bigint; first_day date; last_day date;
 simple_income numeric; simple_expense numeric; erp_income numeric; erp_expense numeric; sale_total numeric;
 stock_ok boolean; purchase_ok boolean; debt_ok boolean; cash_ok boolean; simple_ok boolean; sale_ok boolean;
BEGIN
 IF NOT app_ctx_is_platform_admin() THEN RAISE EXCEPTION 'Forbidden' USING ERRCODE='42501'; END IF;
 FOR c IN
  SELECT s.*,bc.modules configured,l.modules licensed
  FROM app_business_automation_settings s
  JOIN businesses b ON b.id=s.business_id AND b.active
  JOIN app_business_config bc ON bc.business_id=s.business_id
  JOIN LATERAL (SELECT modules FROM app_licenses WHERE business_id=s.business_id AND lower(btrim(system_name))=lower(btrim(p_system)) AND status='active' AND (expires_at IS NULL OR expires_at>=d) ORDER BY created_at DESC,id DESC LIMIT 1) l ON true
  WHERE s.rules <> '{}'::jsonb AND s.rules @? '$.* ? (@ == true)'
  AND NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 LOOP
  stock_ok:=c.configured ? 'inventory' AND c.licensed ? 'inventory';
  purchase_ok:=stock_ok AND c.configured ? 'purchases' AND c.licensed ? 'purchases';
  debt_ok:=c.configured ? 'receivables' AND c.licensed ? 'receivables';
  cash_ok:=c.configured ? 'cash' AND c.licensed ? 'cash';
  simple_ok:=c.configured ? 'movements' AND c.licensed ? 'movements';
  sale_ok:=c.configured ? 'sales' AND c.licensed ? 'sales';
  FOR k IN SELECT unnest(ARRAY['stock','debts','expenses','weekly','monthly','cash','anomalies'])
  LOOP
   title:=NULL; msg:=NULL; period:=d;
   IF k='stock' AND stock_ok AND (c.rules->'stock'='true'::jsonb OR (purchase_ok AND c.rules->'purchases'='true'::jsonb)) THEN
    SELECT count(*) INTO low_count FROM app_branch_inventory i
      JOIN app_products p ON p.id=i.product_id AND p.business_id=i.business_id AND p.active AND p.stock_mode='limited'
      JOIN app_branches br ON br.id=i.branch_id AND br.business_id=i.business_id AND br.active
      WHERE i.business_id=c.business_id AND i.stock<=i.min_stock;
    IF low_count>0 THEN
      title:=CASE WHEN purchase_ok AND c.rules->'purchases'='true'::jsonb THEN 'Revisión de reposición y compras' ELSE 'Stock mínimo' END;
      msg:=low_count||' referencia(s) de producto por sucursal están en el mínimo o por debajo. Revisá Inventario'||CASE WHEN purchase_ok AND c.rules->'purchases'='true'::jsonb THEN ' antes de preparar una compra.' ELSE '.' END;
    END IF;
   ELSIF k='debts' AND debt_ok AND c.rules->k='true'::jsonb THEN
    SELECT count(*) INTO debt_count FROM app_receivable_debts a
    JOIN app_branches br ON br.id=a.branch_id AND br.business_id=a.business_id AND br.active
    WHERE a.business_id=c.business_id AND a.status='open' AND a.due_date<=d+c.days_before AND a.amount>COALESCE((SELECT sum(p.amount) FROM app_receivable_payments p WHERE p.business_id=a.business_id AND p.debt_id=a.id AND p.status='active'),0);
    IF debt_count>0 THEN title:='Cuentas por cobrar';msg:=debt_count||' deuda(s) vencidas o con vencimiento en los próximos '||c.days_before||' días. Revisá los saldos antes de contactar a tus clientes.';END IF;
   ELSIF k='cash' AND cash_ok AND c.rules->k='true'::jsonb THEN
    SELECT count(*) INTO open_count FROM app_cash_sessions s JOIN app_branches br ON br.id=s.branch_id AND br.business_id=s.business_id AND br.active WHERE s.business_id=c.business_id AND s.status='open' AND s.opened_at<(d::timestamp AT TIME ZONE 'America/Asuncion');
    IF open_count>0 THEN title:='Caja pendiente de cierre';msg:=open_count||' caja(s) continúan abiertas desde una fecha anterior. Revisá el arqueo y el cierre.';END IF;
   ELSIF k='anomalies' AND cash_ok AND c.rules->k='true'::jsonb THEN
    SELECT count(*) INTO mismatch_count FROM app_cash_sessions s JOIN app_branches br ON br.id=s.branch_id AND br.business_id=s.business_id AND br.active WHERE s.business_id=c.business_id AND s.status='closed' AND s.difference<>0 AND s.closed_at>=((d-1)::timestamp AT TIME ZONE 'America/Asuncion') AND s.closed_at<(d::timestamp AT TIME ZONE 'America/Asuncion');
    IF mismatch_count>0 THEN title:='Diferencias de caja para revisar';msg:=mismatch_count||' cierre(s) de ayer presentan diferencias. Comprobá el arqueo; esta alerta no modifica registros.';END IF;
   ELSIF k IN ('expenses','weekly','monthly') AND c.rules->k='true'::jsonb AND (simple_ok OR cash_ok OR (k<>'expenses' AND sale_ok)) THEN
    IF k='expenses' THEN
      IF c.expense_limit<=0 THEN CONTINUE; END IF;
      first_day:=d-1;last_day:=d;
    ELSIF k='weekly' THEN first_day:=w-7;last_day:=w;period:=w;
    ELSE first_day:=(m-interval '1 month')::date;last_day:=m;period:=m;
    END IF;
    -- If all active owners already got this period, avoid scanning the operational sources.
    IF NOT EXISTS(SELECT 1 FROM app_users u WHERE u.business_id=c.business_id AND u.role='admin' AND u.active AND NOT u.is_platform_admin AND NOT u.password_setup_pending AND NOT EXISTS(SELECT 1 FROM app_business_automation_events e WHERE e.business_id=c.business_id AND e.user_id=u.id AND e.rule_key=k AND e.period_key=period)) THEN CONTINUE; END IF;
    simple_income:=0;simple_expense:=0;erp_income:=0;erp_expense:=0;sale_total:=0;
    IF simple_ok THEN
      SELECT COALESCE(sum(amount) FILTER(WHERE typ='income'),0),COALESCE(sum(amount) FILTER(WHERE typ='expense'),0)
      INTO simple_income,simple_expense FROM (
       SELECT item->>'type' typ,CASE WHEN item->>'amount' ~ '^[0-9]{1,15}(\.[0-9]{1,4})?$' THEN (item->>'amount')::numeric ELSE 0 END amount
       FROM app_state st CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'movements')='array' THEN st.data->'movements' ELSE '[]'::jsonb END) item
       WHERE st.business_id=c.business_id AND item->>'date'>=first_day::text AND item->>'date'<last_day::text
      ) j;
    END IF;
    IF cash_ok THEN
      SELECT COALESCE(sum(e.amount) FILTER(WHERE e.entry_type='income'),0),COALESCE(sum(e.amount) FILTER(WHERE e.entry_type='expense'),0)
      INTO erp_income,erp_expense FROM app_financial_entries e
      WHERE e.business_id=c.business_id AND COALESCE(e.paid_at,e.created_at)>=(first_day::timestamp AT TIME ZONE 'America/Asuncion') AND COALESCE(e.paid_at,e.created_at)<(last_day::timestamp AT TIME ZONE 'America/Asuncion');
    END IF;
    IF sale_ok AND k<>'expenses' THEN
      SELECT COALESCE(sum(s.total),0) INTO sale_total FROM app_sales s WHERE s.business_id=c.business_id AND s.status='completed' AND s.created_at>=(first_day::timestamp AT TIME ZONE 'America/Asuncion') AND s.created_at<(last_day::timestamp AT TIME ZONE 'America/Asuncion');
    END IF;
    IF k='expenses' THEN
      IF simple_expense>=c.expense_limit OR erp_expense>=c.expense_limit THEN title:='Límite de gastos alcanzado';msg:='Gastos de ayer ('||first_day||'). Límite: Gs. '||c.expense_limit||'. ';END IF;
    ELSE title:=CASE WHEN k='weekly' THEN 'Resumen semanal' ELSE 'Resumen mensual' END;msg:='Desde '||first_day||' hasta '||(last_day-1)||'. ';END IF;
    IF title IS NOT NULL THEN
     IF simple_ok THEN msg:=msg||'Movimientos: ingresos Gs. '||round(simple_income)||', gastos Gs. '||round(simple_expense)||'. ';END IF;
     IF cash_ok THEN msg:=msg||'Registros financieros ERP: ingresos Gs. '||round(erp_income)||', gastos Gs. '||round(erp_expense)||'. ';END IF;
     IF sale_ok AND k<>'expenses' THEN msg:=msg||'Ventas completadas: Gs. '||round(sale_total)||'. ';END IF;
     msg:=msg||'Las fuentes se presentan por separado; no las sumes.';
    END IF;
   END IF;
   IF title IS NOT NULL THEN
     WITH logged AS (
       INSERT INTO app_business_automation_events(business_id,user_id,rule_key,period_key)
       SELECT c.business_id,u.id,k,period FROM app_users u
       WHERE u.business_id=c.business_id AND u.role='admin' AND u.active AND NOT u.is_platform_admin AND NOT u.password_setup_pending
       ON CONFLICT DO NOTHING RETURNING business_id,user_id
     )
     INSERT INTO app_notifications(business_id,user_id,type,title,message)
     SELECT business_id,user_id,'financial',title,msg FROM logged;
     GET DIAGNOSTICS affected=ROW_COUNT;total_created:=total_created+affected;
   END IF;
  END LOOP;
 END LOOP;
 RETURN jsonb_build_object('ok',true,'created',total_created);
END; $$;
REVOKE ALL ON FUNCTION public.app_business_automation_daily(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_business_automation_daily(text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261220_business_automation') ON CONFLICT(version) DO NOTHING;
