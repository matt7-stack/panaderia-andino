-- Execute only on an isolated QA branch as migration owner.
-- The inner exception block deliberately rolls back every fixture on success.
DO $qa$
DECLARE
  bid uuid:=gen_random_uuid(); other_bid uuid:=gen_random_uuid();
  owner_id uuid:=gen_random_uuid(); other_owner uuid:=gen_random_uuid();
  branch_id_qa uuid; other_branch uuid; customer_id_qa uuid:=gen_random_uuid();
  debt_id_qa uuid:=gen_random_uuid(); pay_id uuid:=gen_random_uuid(); pay2 uuid:=gen_random_uuid();
  lid uuid:=gen_random_uuid(); cash_qa uuid:=gen_random_uuid();
  rev text:='QA-'||gen_random_uuid()::text;
  sig text; checks integer:=0; num integer; rejected boolean;
BEGIN
 BEGIN
  INSERT INTO public.businesses(id,name,slug) VALUES
    (bid,'QA trial receivables','qa-trial-receivables-'||bid),
    (other_bid,'QA foreign receivables','qa-trial-receivables-'||other_bid);
  SELECT id INTO STRICT branch_id_qa FROM public.app_branches WHERE business_id=bid AND is_main;
  SELECT id INTO STRICT other_branch FROM public.app_branches WHERE business_id=other_bid AND is_main;
  INSERT INTO public.app_users(id,business_id,name,email,password_hash,role,is_platform_admin)
  VALUES (owner_id,bid,'QA owner','qa-'||owner_id||'@example.invalid','!qa-non-login','admin',false),
         (other_owner,other_bid,'QA other owner','qa-'||other_owner||'@example.invalid','!qa-non-login','admin',false);
  INSERT INTO public.app_business_config(business_id,modules) VALUES (bid,'["dashboard","receivables"]'),(other_bid,'["dashboard","receivables"]')
  ON CONFLICT(business_id) DO UPDATE SET modules=EXCLUDED.modules;
  INSERT INTO public.app_licenses(id,business_id,license_code,system_name,plan,status,is_trial,expires_at,trial_started_at,trial_days,modules,created_by)
  VALUES(lid,bid,rev,'Mattsystem','enterprise','active',true,CURRENT_DATE+15,NOW(),15,'["dashboard","receivables"]',owner_id);
  INSERT INTO public.app_customers(id,business_id,name) VALUES(customer_id_qa,bid,'QA client');
  INSERT INTO public.app_cash_sessions(id,business_id,branch_id,opened_by,opening_amount) VALUES(cash_qa,bid,branch_id_qa,owner_id,100000);
  -- Owned signed context; no secret or signature is returned outside the database.
  SELECT encode(public.hmac(convert_to(bid::text||'|'||owner_id::text||'|false|||false|','UTF8'),decode(secret_hex,'hex'),'sha256'),'hex')
    INTO STRICT sig FROM app_private.tenant_context_secret WHERE singleton;
  PERFORM set_config('app.business_id',bid::text,true); PERFORM set_config('app.user_id',owner_id::text,true);
  PERFORM set_config('app.is_platform_admin','false',true); PERFORM set_config('app.login_email','',true);
  PERFORM set_config('app.ip_hash','',true); PERFORM set_config('app.bootstrap_mode','false',true);
  PERFORM set_config('app.public_catalog_business_id','',true); PERFORM set_config('app.context_signature',sig,true);
  EXECUTE 'SET LOCAL ROLE mattsystem_app';
  IF NOT public.app_context_is_valid() THEN RAISE EXCEPTION 'QA context invalid'; END IF; checks:=checks+1;
  IF NOT public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Valid trial denied'; END IF; checks:=checks+1;
  IF public.app_receivables_entitled(other_bid) THEN RAISE EXCEPTION 'Foreign business entitlement leaked'; END IF; checks:=checks+1;
  IF EXISTS(SELECT 1 FROM public.app_business_addons WHERE business_id=bid AND module_key='receivables' AND contracted) THEN RAISE EXCEPTION 'Unexpected contracted addon'; END IF; checks:=checks+1;
  INSERT INTO public.app_receivable_debts(id,business_id,branch_id,customer_id,description,amount,actor_user_id,idempotency_key)
    VALUES(debt_id_qa,bid,branch_id_qa,customer_id_qa,'QA debt',10000,owner_id,rev||'-debt');
  IF NOT EXISTS(SELECT 1 FROM public.app_receivable_debts WHERE id=debt_id_qa AND status='open') THEN RAISE EXCEPTION 'Debt absent'; END IF; checks:=checks+1;
  INSERT INTO public.app_receivable_payments(id,business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
    VALUES(pay_id,bid,branch_id_qa,debt_id_qa,3000,'Efectivo',rev||'-pay',owner_id);
  IF (SELECT count(*) FROM public.app_financial_entries WHERE receivable_payment_id=pay_id AND entry_type='income' AND amount=3000)<>1 THEN RAISE EXCEPTION 'Financial income mismatch'; END IF; checks:=checks+1;
  IF (SELECT count(*) FROM public.app_cash_movements WHERE receivable_payment_id=pay_id AND cash_session_id=cash_qa AND amount=3000)<>1 THEN RAISE EXCEPTION 'Cash income mismatch'; END IF; checks:=checks+1;
  INSERT INTO public.app_receivable_payments(business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
    VALUES(bid,branch_id_qa,debt_id_qa,3000,'Efectivo',rev||'-pay',owner_id) ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS num=ROW_COUNT;
  IF num<>0 OR (SELECT count(*) FROM public.app_receivable_payments WHERE debt_id=debt_id_qa)<>1 OR
    (SELECT count(*) FROM public.app_financial_entries WHERE receivable_payment_id=pay_id)<>1 THEN RAISE EXCEPTION 'Duplicate charged'; END IF; checks:=checks+1;
  rejected:=false;
  BEGIN
   INSERT INTO public.app_receivable_payments(business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
   VALUES(bid,branch_id_qa,debt_id_qa,7001,'Efectivo',rev||'-over',owner_id);
  EXCEPTION WHEN check_violation THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'Overpayment accepted'; END IF; checks:=checks+1;
  INSERT INTO public.app_receivable_payments(id,business_id,branch_id,debt_id,amount,payment_method,idempotency_key,actor_user_id)
    VALUES(pay2,bid,branch_id_qa,debt_id_qa,7000,'Transferencia',rev||'-pay-full',owner_id);
  IF (SELECT status FROM public.app_receivable_debts WHERE id=debt_id_qa)<>'paid' THEN RAISE EXCEPTION 'Debt not paid'; END IF; checks:=checks+1;
  IF EXISTS(SELECT 1 FROM public.app_cash_movements WHERE receivable_payment_id=pay2) THEN RAISE EXCEPTION 'Transfer affected cash'; END IF; checks:=checks+1;
  UPDATE public.app_receivable_payments SET status='reversed',reversed_at=NOW(),reversed_by=owner_id,reversal_reason='QA reversal' WHERE id=pay2;
  IF (SELECT status FROM public.app_receivable_debts WHERE id=debt_id_qa)<>'open' OR
    NOT EXISTS(SELECT 1 FROM public.app_financial_entries WHERE receivable_payment_id=pay2 AND receivable_action='reversal' AND entry_type='expense' AND amount=7000) THEN RAISE EXCEPTION 'Reversal invalid'; END IF; checks:=checks+1;
  rejected:=false;
  BEGIN
    INSERT INTO public.app_receivable_debts(business_id,branch_id,customer_id,description,amount,actor_user_id)
      VALUES(bid,other_branch,customer_id_qa,'QA foreign branch',10000,owner_id);
  EXCEPTION WHEN insufficient_privilege OR foreign_key_violation OR check_violation THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'Foreign branch accepted'; END IF; checks:=checks+1;
  rejected:=false;
  BEGIN
    INSERT INTO public.app_receivable_debts(business_id,branch_id,customer_id,description,amount,actor_user_id)
      VALUES(bid,branch_id_qa,customer_id_qa,'QA foreign actor',10000,other_owner);
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'Foreign actor accepted'; END IF; checks:=checks+1;
  EXECUTE 'RESET ROLE';
  UPDATE public.app_licenses SET expires_at=CURRENT_DATE-1 WHERE id=lid;
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Expired trial accepted'; END IF; checks:=checks+1;
  rejected:=false;
  BEGIN
    INSERT INTO public.app_receivable_debts(business_id,branch_id,customer_id,description,amount,actor_user_id)
      VALUES(bid,branch_id_qa,customer_id_qa,'QA expired',10000,owner_id);
  EXCEPTION WHEN insufficient_privilege THEN rejected:=true; END;
  IF NOT rejected THEN RAISE EXCEPTION 'Expired trial wrote debt'; END IF; checks:=checks+1;
  UPDATE public.app_licenses SET expires_at=CURRENT_DATE+15,modules='["dashboard"]' WHERE id=lid;
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Unlicensed module accepted'; END IF; checks:=checks+1;
  UPDATE public.app_licenses SET modules='["dashboard","receivables"]' WHERE id=lid;
  UPDATE public.app_business_config SET modules='["dashboard"]' WHERE business_id=bid;
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Unconfigured module accepted'; END IF; checks:=checks+1;
  UPDATE public.app_business_config SET modules='["dashboard","receivables"]' WHERE business_id=bid;
  UPDATE public.businesses SET active=false WHERE id=bid;
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Inactive business accepted'; END IF; checks:=checks+1;
  UPDATE public.businesses SET active=true WHERE id=bid;
  UPDATE public.app_licenses SET is_trial=false WHERE id=lid;
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Uncontracted commercial module accepted'; END IF; checks:=checks+1;
  INSERT INTO public.app_business_addons(business_id,module_key,contracted,enabled,status)
  VALUES(bid,'receivables',true,true,'active') ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=true,enabled=true,status='active';
  IF NOT public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Contracted paid module denied'; END IF; checks:=checks+1;
  UPDATE public.app_business_addons SET enabled=false,status='suspended' WHERE business_id=bid AND module_key='receivables';
  IF public.app_receivables_entitled(bid) THEN RAISE EXCEPTION 'Disabled paid addon accepted'; END IF; checks:=checks+1;
  IF checks<>22 THEN RAISE EXCEPTION 'Expected 22 checks, got %',checks; END IF;
  RAISE SQLSTATE 'P0002' USING MESSAGE='QA_RECEIVABLES_PASSED_ROLLBACK';
 EXCEPTION WHEN SQLSTATE 'P0002' THEN
   IF SQLERRM<>'QA_RECEIVABLES_PASSED_ROLLBACK' THEN RAISE; END IF;
 END;
 IF EXISTS(SELECT 1 FROM public.businesses WHERE id IN (bid,other_bid)) THEN RAISE EXCEPTION 'Fixtures were not rolled back'; END IF;
 RAISE NOTICE '22 assertions passed; fixture rollback verified';
END
$qa$;
