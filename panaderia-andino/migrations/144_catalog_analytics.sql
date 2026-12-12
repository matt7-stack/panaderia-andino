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
 'daily',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.day,a.event_type) FROM (SELECT day,event_type,sum(total) AS total FROM public.app_catalog_analytics_daily WHERE business_id=bid AND day BETWEEN start_day AND end_day GROUP BY day,event_type) a),'[]'::jsonb),
 'products',coalesce((SELECT jsonb_agg(to_jsonb(a) ORDER BY a.views DESC,a.product_key) FROM (SELECT product_key,coalesce(sum(total) FILTER(WHERE event_type='product_view'),0) AS views,coalesce(sum(total) FILTER(WHERE event_type='cart_add'),0) AS cart_adds FROM public.app_catalog_analytics_daily WHERE business_id=bid AND day BETWEEN start_day AND end_day AND product_key<>'' GROUP BY product_key ORDER BY views DESC,product_key LIMIT 20) a),'[]'::jsonb));
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_analytics_owner(uuid,text,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_analytics_owner(uuid,text,date,date) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('144_catalog_analytics') ON CONFLICT DO NOTHING;
