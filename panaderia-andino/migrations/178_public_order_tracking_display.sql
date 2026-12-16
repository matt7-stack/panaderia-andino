BEGIN;
-- Preserve the existing private request-id capability and expose only receipt metadata.
CREATE OR REPLACE FUNCTION public.app_catalog_order_status(bid uuid, request_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE result jsonb;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_public_catalog_business_id()=bid
   AND public.app_context_user_id() IS NULL AND public.app_context_business_id() IS NULL
   AND NOT public.app_context_is_platform_admin()) IS NOT TRUE
 THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT jsonb_build_object(
   'orderNumber',o.order_number,
   'displayOrderNumber',coalesce(o.daily_order_number,o.order_number),
   'orderDate',coalesce(o.order_day,(o.created_at AT TIME ZONE 'America/Asuncion')::date)::text,
   'status',o.status,
   'subtotal',o.subtotal)
 INTO result
 FROM public.app_delivery_orders o
 WHERE o.business_id=bid AND o.idempotency_key='catalog:'||request_id::text
   AND EXISTS(SELECT 1 FROM public.app_delivery_events e
     WHERE e.business_id=bid AND e.order_id=o.id AND e.event_type='catalog_created');
 RETURN coalesce(result,jsonb_build_object('error','not_found'));
END $function$;
REVOKE ALL ON FUNCTION public.app_catalog_order_status(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_order_status(uuid,uuid) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('178_public_order_tracking_display') ON CONFLICT DO NOTHING;
COMMIT;
