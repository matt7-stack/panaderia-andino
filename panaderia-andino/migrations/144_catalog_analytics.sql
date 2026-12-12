-- Anonymous aggregate counters; no customer identifiers.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND rolbypassrls) THEN RAISE EXCEPTION 'Trusted migration owner required'; END IF;
END $guard$;
CREATE TABLE IF NOT EXISTS public.app_catalog_analytics_daily (
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 day date NOT NULL,
 event_type text NOT NULL CHECK(event_type IN ('visit','product_view','cart_add','whatsapp_click')),
 product_key text NOT NULL DEFAULT '' CHECK(char_length(product_key)<=36),
 total bigint NOT NULL DEFAULT 0 CHECK(total>=0),
 PRIMARY KEY(business_id,day,event_type,product_key)
);
ALTER TABLE public.app_catalog_analytics_daily ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_catalog_analytics_daily FROM PUBLIC,mattsystem_app;
CREATE OR REPLACE FUNCTION public.app_catalog_analytics_owner(bid uuid,sys text,start_day date,end_day date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF public.app_catalog_owner(bid) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF public.app_catalog_permission_enabled(bid) IS NOT TRUE OR (public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE AND public.app_availability_media_entitled(bid,sys) IS NOT TRUE) THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF start_day IS NULL OR end_day IS NULL OR end_day<start_day OR end_day-start_day>90 OR end_day>(clock_timestamp() AT TIME ZONE 'America/Asuncion')::date THEN RETURN jsonb_build_object('error','invalid'); END IF;
 RETURN jsonb_build_object('start',start_day,'end',end_day,
 'orders',(SELECT jsonb_build_object('received',count(*),'withPromotion',count(*) FILTER(WHERE EXISTS(SELECT 1 FROM public.app_catalog_offer_receipts pr WHERE pr.business_id=bid AND pr.order_id=o.id))) FROM public.app_delivery_orders o WHERE o.business_id=bid AND o.created_at>=start_day::timestamp AT TIME ZONE 'America/Asuncion' AND o.created_at<(end_day+1)::timestamp AT TIME ZONE 'America/Asuncion' AND EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='catalog_created')),
 'sales',(SELECT jsonb_build_object('completed',count(*),'total',coalesce(sum(s.total),0)) FROM public.app_sales s WHERE s.business_id=bid AND s.status='completed' AND EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=s.id::text AND e.created_at>=start_day::timestamp AT TIME ZONE 'America/Asuncion' AND e.created_at<(end_day+1)::timestamp AT TIME ZONE 'America/Asuncion')),
 'daily',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.day,a.event_type) FROM (SELECT day,event_type,sum(total) AS total FROM public.app_catalog_analytics_daily WHERE business_id=bid AND day BETWEEN start_day AND end_day GROUP BY day,event_type) a),'[]'::jsonb),
 'products',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.views DESC,a.product_key) FROM (SELECT product_key,coalesce(sum(total) FILTER(WHERE event_type='product_view'),0) AS views,coalesce(sum(total) FILTER(WHERE event_type='cart_add'),0) AS cart_adds FROM public.app_catalog_analytics_daily WHERE business_id=bid AND day BETWEEN start_day AND end_day AND product_key<>'' GROUP BY product_key ORDER BY views DESC,product_key LIMIT 20) a),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_analytics_owner(uuid,text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_analytics_owner(uuid,text,date,date) TO mattsystem_app;
-- Public ingestion requires signed catalog context; HTTP layer must rate-limit requests.
CREATE OR REPLACE FUNCTION public.app_catalog_analytics_record(bid uuid,sys text,events jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE cfg public.app_business_config%ROWTYPE; e jsonb; k text; p text; d date:=(clock_timestamp() AT TIME ZONE 'America/Asuncion')::date;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
 IF NOT FOUND OR public.app_catalog_display_published(cfg,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF jsonb_typeof(events) IS DISTINCT FROM 'array' OR octet_length(events::text)>4096 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 IF jsonb_array_length(events) NOT BETWEEN 1 AND 20 THEN RETURN jsonb_build_object('error','invalid'); END IF;
 FOR e IN SELECT value FROM jsonb_array_elements(events) LOOP
  k:=e->>'type';p:=coalesce(e->>'productId','');
  IF jsonb_typeof(e) IS DISTINCT FROM 'object' OR k IS NULL OR k NOT IN ('visit','product_view','cart_add','whatsapp_click') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF k IN ('product_view','cart_add') THEN
   IF NOT EXISTS(SELECT 1 FROM public.app_products a WHERE a.business_id=bid AND a.active AND a.id::text=p AND cfg.catalog_product_ids ? p) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  ELSIF p<>'' THEN RETURN jsonb_build_object('error','invalid');
  END IF;
 END LOOP;
 INSERT INTO public.app_catalog_analytics_daily(business_id,day,event_type,product_key,total)
 SELECT bid,d,value->>'type',coalesce(value->>'productId',''),count(*) FROM jsonb_array_elements(events) GROUP BY 3,4 ORDER BY 3,4
 ON CONFLICT(business_id,day,event_type,product_key) DO UPDATE SET total=app_catalog_analytics_daily.total+EXCLUDED.total;
 RETURN jsonb_build_object('accepted',true);
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_analytics_record(uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_analytics_record(uuid,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('144_catalog_analytics') ON CONFLICT DO NOTHING;
