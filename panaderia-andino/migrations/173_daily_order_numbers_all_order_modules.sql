BEGIN;
-- Every order created through the shared order table receives a business-wide
-- daily display number in Paraguay time, regardless of the business industry.
-- The internal order_number remains unchanged and globally unique per business.
CREATE OR REPLACE FUNCTION public.app_assign_daily_order_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
 seq bigint;
 day date;
 previous public.app_delivery_orders%ROWTYPE;
 existing_count bigint;
 existing_max bigint;
BEGIN
 NEW.order_day:=NULL;
 NEW.daily_order_seq:=NULL;
 NEW.daily_order_number:=NULL;
 day:=(coalesce(NEW.created_at,now()) AT TIME ZONE 'America/Asuncion')::date;

 -- Serialize number allocation across branches of the same business.
 PERFORM pg_advisory_xact_lock(hashtextextended(NEW.business_id::text,163));

 -- Preserve the exact number on an idempotent retry of an existing order.
 SELECT * INTO previous
 FROM public.app_delivery_orders
 WHERE business_id=NEW.business_id
   AND idempotency_key=NEW.idempotency_key;
 IF FOUND THEN
  NEW.order_day:=previous.order_day;
  NEW.daily_order_seq:=previous.daily_order_seq;
  NEW.daily_order_number:=previous.daily_order_number;
  RETURN NEW;
 END IF;

 -- If numbering is enabled for a business that already had orders today,
 -- continue after them rather than restarting at one.
 SELECT count(*)::bigint,coalesce(max(d.daily_order_seq),0)::bigint
 INTO existing_count,existing_max
 FROM public.app_delivery_orders d
 WHERE d.business_id=NEW.business_id
   AND ((d.created_at AT TIME ZONE 'America/Asuncion')::date=day OR d.order_day=day);

 INSERT INTO public.app_daily_order_counters(business_id,order_day,last_number)
 VALUES(NEW.business_id,day,GREATEST(existing_count,existing_max)+1)
 ON CONFLICT(business_id,order_day) DO UPDATE
 SET last_number=GREATEST(
   public.app_daily_order_counters.last_number,
   existing_count,
   existing_max
 )+1
 RETURNING last_number INTO seq;

 NEW.order_day:=day;
 NEW.daily_order_seq:=seq;
 NEW.daily_order_number:='PED-'||lpad(seq::text,greatest(4,length(seq::text)),'0');
 RETURN NEW;
END
$function$;

INSERT INTO public.schema_migrations(version)
VALUES('173_daily_order_numbers_all_order_modules')
ON CONFLICT DO NOTHING;
COMMIT;
