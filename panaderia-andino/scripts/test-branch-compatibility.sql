-- Run AFTER 026..033 + 034_branch_compatibility_and_receivable_finance on the
-- isolated QA database using its migration owner. This file never commits.
-- Real-role RLS is tested separately by scripts/test-live-roles.js.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='30s';
CREATE TEMP TABLE qa_branch_checks(label TEXT NOT NULL) ON COMMIT DROP;
CREATE FUNCTION pg_temp.qa_assert(ok BOOLEAN,label TEXT) RETURNS VOID
LANGUAGE plpgsql AS $function$
BEGIN
  IF ok IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'QA failed: %',label; END IF;
  INSERT INTO qa_branch_checks VALUES(label);
END
$function$;

DO $test$
DECLARE
  biz UUID:=gen_random_uuid();
  owner_id UUID:=gen_random_uuid();
  branch_a UUID;
  branch_b UUID:=gen_random_uuid();
  customer_id UUID:=gen_random_uuid();
  product_id UUID:=gen_random_uuid();
  cash_a UUID:=gen_random_uuid();
  cash_b UUID:=gen_random_uuid();
  cash_b_replacement UUID:=gen_random_uuid();
  debt_a UUID:=gen_random_uuid();
  debt_b UUID:=gen_random_uuid();
  payment_b UUID:=gen_random_uuid();
  payment_without_cash UUID:=gen_random_uuid();
  result_branch UUID;
  affected INTEGER;
BEGIN
  INSERT INTO public.businesses(id,name,slug)
  VALUES(biz,'QA transaccional 034','qa-034-'||biz::text);
  SELECT id INTO branch_a FROM public.app_branches WHERE business_id=biz AND is_main=TRUE;
  PERFORM pg_temp.qa_assert(branch_a IS NOT NULL,'Fixture creates its own main branch');
  INSERT INTO public.app_branches(id,business_id,code,name)
  VALUES(branch_b,biz,'QA-B','QA secundaria');
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,is_platform_admin)
  VALUES(owner_id,biz,'QA owner','qa-034-'||owner_id::text||'@example.invalid','!qa-disabled-login','admin',FALSE);
  INSERT INTO public.app_products(id,business_id,name) VALUES(product_id,biz,'QA producto');
  INSERT INTO public.app_customers(id,business_id,name,last_name) VALUES(customer_id,biz,'QA','Cliente');
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status)
  VALUES(biz,'receivables',TRUE,TRUE,'active');

  -- Every insert below deliberately uses the old API shape without branch_id.
  INSERT INTO public.app_sales(business_id,sale_number) VALUES(biz,'QA034-LEGACY') RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy sales default to main');
  INSERT INTO public.app_purchases(business_id) VALUES(biz) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy purchases default to main');
  INSERT INTO public.app_inventory_movements(business_id,product_id,movement_type,quantity)
  VALUES(biz,product_id,'entry',1) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy inventory movements default to main');
  INSERT INTO public.app_cash_sessions(id,business_id,opened_by,opened_at)
  VALUES(cash_a,biz,owner_id,NOW()+INTERVAL '1 hour') RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy cash session defaults to main');
  INSERT INTO public.app_cash_movements(business_id,cash_session_id,movement_type,category,description,amount)
  VALUES(biz,cash_a,'income','QA','QA legacy',1) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy cash movement inherits its cash session');
  INSERT INTO public.app_financial_entries(business_id,entry_type,category,description,amount)
  VALUES(biz,'income','QA','QA legacy',1) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy financial entry defaults to main');
  INSERT INTO public.app_production_batches(business_id,planned_quantity)
  VALUES(biz,1) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy production batch defaults to main');

  INSERT INTO public.app_purchases(business_id,branch_id) VALUES(biz,branch_b) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_b,'Explicit operational branch is preserved');
  INSERT INTO public.app_cash_sessions(id,business_id,branch_id,opened_by,opened_at)
  VALUES(cash_b,biz,branch_b,owner_id,NOW()) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_b,'Two branches can each open a cash session');
  INSERT INTO public.app_cash_movements(business_id,cash_session_id,movement_type,category,description,amount)
  VALUES(biz,cash_b,'income','QA','QA inherited secondary',1) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_b,'Legacy cash movement inherits a secondary cash session');
  BEGIN
    INSERT INTO public.app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount)
    VALUES(biz,branch_a,cash_b,'income','QA','QA invalid branch',1);
    RAISE EXCEPTION 'Cash branch mismatch unexpectedly allowed';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.qa_assert(TRUE,'Cash movement rejects a different session branch');
  END;

  INSERT INTO public.app_receivable_debts(id,business_id,customer_id,description,amount,actor_user_id)
  VALUES(debt_a,biz,customer_id,'QA legacy debt',100,owner_id) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_a,'Legacy receivable debt defaults to main');
  INSERT INTO public.app_receivable_debts(id,business_id,branch_id,customer_id,description,amount,actor_user_id)
  VALUES(debt_b,biz,branch_b,customer_id,'QA branch B debt',60,owner_id) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_b,'Explicit receivable branch is preserved');
  BEGIN
    INSERT INTO public.app_receivable_payments(business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
    VALUES(biz,branch_a,debt_b,1,'Efectivo','qa-mismatch-'||biz::text,owner_id);
    RAISE EXCEPTION 'Payment/debt branch mismatch unexpectedly allowed';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.qa_assert(TRUE,'Payment rejects a different debt branch');
  END;

  -- The newer main cash session must not attract this secondary-branch payment.
  INSERT INTO public.app_receivable_payments(id,business_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
  VALUES(payment_b,biz,debt_b,60,'Efectivo','qa-payment-'||biz::text,owner_id) RETURNING branch_id INTO result_branch;
  PERFORM pg_temp.qa_assert(result_branch=branch_b,'Legacy payment inherits the debt branch');
  PERFORM pg_temp.qa_assert((SELECT status='paid' FROM public.app_receivable_debts WHERE id=debt_b),'Full payment marks its debt paid');
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=1 AND bool_and(branch_id=branch_b AND entry_type='income' AND amount=60) FROM public.app_financial_entries WHERE receivable_payment_id=payment_b),'Payment ledger keeps original branch and amount');
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=1 AND bool_and(branch_id=branch_b AND cash_session_id=cash_b AND movement_type='income' AND amount=60) FROM public.app_cash_movements WHERE receivable_payment_id=payment_b),'Cash payment uses its branch even when another cash session is newer');

  INSERT INTO public.app_receivable_payments(business_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
  VALUES(biz,debt_b,60,'Efectivo','qa-payment-'||biz::text,owner_id);
  GET DIAGNOSTICS affected=ROW_COUNT;
  PERFORM pg_temp.qa_assert(affected=0 AND (SELECT COUNT(*)=1 FROM public.app_financial_entries WHERE receivable_payment_id=payment_b),'Duplicate payment remains idempotent without duplicate ledger');
  BEGIN
    INSERT INTO public.app_receivable_payments(business_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
    VALUES(biz,debt_b,1,'Efectivo','qa-overpayment-'||biz::text,owner_id);
    RAISE EXCEPTION 'Overpayment unexpectedly allowed';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.qa_assert(TRUE,'Overpayment guard remains active');
  END;
  BEGIN
    UPDATE public.app_receivable_debts SET branch_id=branch_a WHERE id=debt_b;
    RAISE EXCEPTION 'Debt branch change unexpectedly allowed';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.qa_assert(TRUE,'Existing debt cannot change branch');
  END;
  BEGIN
    UPDATE public.app_receivable_payments
    SET branch_id=branch_a,status='reversed',reversed_by=owner_id,reversed_at=NOW(),reversal_reason='QA invalid branch'
    WHERE id=payment_b;
    RAISE EXCEPTION 'Payment branch change unexpectedly allowed';
  EXCEPTION WHEN check_violation THEN
    PERFORM pg_temp.qa_assert(TRUE,'Reversal cannot change original payment branch');
  END;

  UPDATE public.app_cash_sessions SET status='closed',closed_by=owner_id,closed_at=NOW() WHERE id=cash_b;
  INSERT INTO public.app_cash_sessions(id,business_id,branch_id,opened_by,opened_at)
  VALUES(cash_b_replacement,biz,branch_b,owner_id,NOW()+INTERVAL '1 minute');
  UPDATE public.app_receivable_payments
  SET status='reversed',reversed_by=owner_id,reversed_at=NOW(),reversal_reason='QA audited reversal'
  WHERE id=payment_b;
  PERFORM pg_temp.qa_assert((SELECT status='open' FROM public.app_receivable_debts WHERE id=debt_b),'Reversal reopens the paid debt');
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=2 AND bool_and(branch_id=branch_b) AND SUM(CASE WHEN entry_type='income' THEN amount ELSE -amount END)=0 FROM public.app_financial_entries WHERE receivable_payment_id=payment_b),'Payment and reversal balance within the original branch');
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=1 AND bool_and(branch_id=branch_b AND cash_session_id=cash_b_replacement AND movement_type='expense' AND amount=60) FROM public.app_cash_movements WHERE receivable_payment_id=payment_b AND receivable_action='reversal'),'Reversal uses the current cash session in the original branch');
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=2 FROM public.app_receivable_audit WHERE payment_id=payment_b),'Payment and reversal each retain an audit event');

  UPDATE public.app_cash_sessions SET status='closed',closed_by=owner_id,closed_at=NOW() WHERE id=cash_b_replacement;
  INSERT INTO public.app_receivable_payments(id,business_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
  VALUES(payment_without_cash,biz,debt_b,10,'Efectivo','qa-no-cash-'||biz::text,owner_id);
  PERFORM pg_temp.qa_assert((SELECT COUNT(*)=1 AND bool_and(branch_id=branch_b) FROM public.app_financial_entries WHERE receivable_payment_id=payment_without_cash),'Payment without same-branch cash still produces its financial entry');
  PERFORM pg_temp.qa_assert(NOT EXISTS(SELECT 1 FROM public.app_cash_movements WHERE receivable_payment_id=payment_without_cash),'Payment never falls back to another branch cash session');
END
$test$;

SELECT COUNT(*) AS passed_checks,array_agg(label) AS checks FROM qa_branch_checks;
ROLLBACK;
