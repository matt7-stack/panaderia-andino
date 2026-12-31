CREATE OR REPLACE FUNCTION app_private.admin_ops_monthly_report()
 RETURNS TABLE(license_id uuid,business_id uuid,business text,period_start date,due_date date,expected numeric,allocated numeric,unallocated_payments bigint,state text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $f$
 WITH clock AS (SELECT (now() AT TIME ZONE 'America/Asuncion')::date AS today),
 months AS (SELECT generate_series(date_trunc('month',today::timestamp)-interval '2 months',date_trunc('month',today::timestamp),interval '1 month')::date AS month,today FROM clock),
 due AS (SELECT l.id,l.business_id,b.name,m.month,m.today,greatest(m.month+(l.billing_day-1),l.sold_at) AS due,l.monthly_amount
 FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id CROSS JOIN months m
 WHERE b.active AND l.status='active' AND l.license_type='subscription' AND l.billing_cycle='monthly' AND NOT l.is_trial AND l.monthly_amount>0 AND l.sold_at IS NOT NULL
 AND l.subscription_model IS DISTINCT FROM 'first_month_included'
 AND l.sold_at<(m.month+interval '1 month')::date AND (l.expires_at IS NULL OR l.expires_at>=greatest(m.month+(l.billing_day-1),l.sold_at))
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)),
 payments AS (SELECT d.*,COALESCE((SELECT sum(p.amount) FROM public.app_license_payments p WHERE p.license_id=d.id AND p.payment_type='monthly' AND p.period_start>=d.month AND p.period_start<(d.month+interval '1 month')::date AND p.period_end IS NOT NULL AND p.period_end>=p.period_start),0) AS paid,
 (SELECT count(*) FROM public.app_license_payments p WHERE p.license_id=d.id AND p.payment_type='monthly' AND (p.period_start IS NULL OR p.period_end IS NULL OR p.period_end<p.period_start)) AS ambiguous FROM due d)
 SELECT id,business_id,name,month,due,monthly_amount,paid,ambiguous,CASE WHEN paid>=monthly_amount THEN 'paid' WHEN ambiguous>0 THEN 'review' WHEN due<today THEN 'overdue' WHEN due=today THEN 'due' ELSE 'upcoming' END FROM payments
 UNION ALL
 -- The initial transfer is one real income; its covered monthly allocation
 -- is a projection, not an extra payment or a second charge.
 SELECT l.id,l.business_id,b.name,date_trunc('month',p.period_start)::date,p.period_start,
   p.covered_monthly_amount,p.covered_monthly_amount,0::bigint,'paid'::text
 FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id
 JOIN public.app_license_payments p ON p.license_id=l.id
 CROSS JOIN clock
 WHERE l.subscription_model='first_month_included' AND l.billing_cycle='monthly' AND NOT l.is_trial AND b.active
   AND p.subscription_model='first_month_included' AND p.voided_at IS NULL AND p.covered_monthly_amount>0
   AND p.period_start>=date_trunc('month',today)-interval '2 months' AND p.period_start<date_trunc('month',today)+interval '1 month'
   AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 UNION ALL
 SELECT l.id,l.business_id,b.name,date_trunc('month',l.expires_at)::date,l.expires_at,l.monthly_amount,0::numeric,0::bigint,
   CASE WHEN l.expires_at<today THEN 'overdue' WHEN l.expires_at=today THEN 'due' ELSE 'upcoming' END
 FROM public.app_licenses l JOIN public.businesses b ON b.id=l.business_id CROSS JOIN clock
 WHERE l.subscription_model='first_month_included' AND l.billing_cycle='monthly' AND l.status IN ('active','expired')
   AND NOT l.is_trial AND b.active AND l.monthly_amount>0 AND l.expires_at IS NOT NULL
   AND l.expires_at<date_trunc('month',today)+interval '1 month'
   AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
$f$;
