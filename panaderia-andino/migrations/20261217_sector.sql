SET LOCAL lock_timeout='4s';
ALTER TABLE public.app_business_config DROP CONSTRAINT IF EXISTS app_business_config_industry_key_check, ADD CONSTRAINT app_business_config_industry_key_check CHECK (industry_key IN ('despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'));
ALTER TABLE public.app_industry_templates DROP CONSTRAINT IF EXISTS app_industry_templates_industry_key_check, ADD CONSTRAINT app_industry_templates_industry_key_check CHECK (industry_key IN ('despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'));
ALTER TABLE public.app_quotations DROP CONSTRAINT IF EXISTS app_quotations_industry_key_check, ADD CONSTRAINT app_quotations_industry_key_check CHECK (industry_key IN ('despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'));
-- Additional records use the active branch. Products, sales and their prices stay canonical.
CREATE TABLE IF NOT EXISTS public.app_sector_entries(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 branch_id uuid NOT NULL REFERENCES public.app_branches(id) ON DELETE RESTRICT,
 sector text NOT NULL,kind text NOT NULL CHECK(kind IN ('offer','visit','job','pack','variant','batch','serial','terms','list','route','account')),
 number bigint GENERATED ALWAYS AS IDENTITY, staff_id uuid, product_id uuid,
 starts_at timestamptz,ends_at timestamptz,body jsonb NOT NULL DEFAULT '{}',
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','working','ready','done','cancelled')),
 revision integer NOT NULL DEFAULT 1,actor uuid,created_at timestamptz NOT NULL DEFAULT now(),
 request_id uuid NOT NULL,access_hash text,
 UNIQUE(business_id,request_id),
 CHECK(jsonb_typeof(body)='object' AND octet_length(body::text)<380000),
 CHECK(kind<>'visit' OR (staff_id IS NOT NULL AND starts_at IS NOT NULL AND ends_at>starts_at AND ends_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS sector_workspace ON public.app_sector_entries(business_id,branch_id,sector,kind,starts_at);
CREATE UNIQUE INDEX IF NOT EXISTS sector_serial ON public.app_sector_entries(business_id,lower(btrim(body->>'serial'))) WHERE kind='serial' AND status<>'cancelled';
CREATE UNIQUE INDEX IF NOT EXISTS sector_product ON public.app_sector_entries(business_id,branch_id,kind,product_id) WHERE kind IN ('variant','batch','terms') AND status='active';
CREATE UNIQUE INDEX IF NOT EXISTS sector_customer_price ON public.app_sector_entries(business_id,branch_id,sector,product_id,(body->>'customer')) WHERE kind='account' AND status='active';
CREATE UNIQUE INDEX IF NOT EXISTS sector_offer ON public.app_sector_entries(business_id,branch_id,product_id,staff_id) WHERE kind='offer' AND status='active';
CREATE TABLE IF NOT EXISTS public.app_sector_events(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),business_id uuid NOT NULL,branch_id uuid NOT NULL,
 entry_id uuid NOT NULL REFERENCES public.app_sector_entries(id) ON DELETE CASCADE,actor uuid,
 event text NOT NULL, sale_id uuid, amount numeric, created_at timestamptz NOT NULL DEFAULT now(), request_id uuid NOT NULL,
 UNIQUE(business_id,request_id),UNIQUE(business_id,sale_id)
);
ALTER TABLE public.app_sector_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.app_sector_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_sector_entries,public.app_sector_events FROM PUBLIC,mattsystem_app;
GRANT SELECT ON public.app_sector_entries,public.app_sector_events TO mattsystem_app;
DROP POLICY IF EXISTS sector_read ON public.app_sector_entries;
CREATE POLICY sector_read ON public.app_sector_entries FOR SELECT TO mattsystem_app USING(
 public.app_context_is_valid() AND business_id=public.app_context_business_id() AND public.app_user_can_view_branch(business_id,branch_id)
 AND EXISTS(SELECT 1 FROM public.app_users u WHERE u.business_id=app_sector_entries.business_id AND u.active AND u.id=public.app_context_user_id() AND
 (u.role='admin' OR (kind IN ('variant','batch','terms','account') AND (u.permissions @> '{"products.view":true}' OR u.permissions @> '{"sales.create":true}')) OR
 (u.permissions @> '{"sales.view":true}' AND staff_id=u.id))));
DROP POLICY IF EXISTS sector_event_read ON public.app_sector_events;
CREATE POLICY sector_event_read ON public.app_sector_events FOR SELECT TO mattsystem_app USING(business_id=public.app_context_business_id() AND EXISTS(SELECT 1 FROM public.app_sector_entries e WHERE e.id=entry_id AND e.business_id=app_sector_events.business_id AND e.branch_id=app_sector_events.branch_id));
-- SPLIT
CREATE OR REPLACE FUNCTION public.app_sector_action(bid uuid,br uuid,sys text,p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
DECLARE uid uuid:=public.app_context_user_id(); member public.app_users%ROWTYPE; cfg public.app_business_config%ROWTYPE;
 e public.app_sector_entries%ROWTYPE; offer public.app_sector_entries%ROWTYPE; state text; action text:=p->>'op'; k text:=p->>'kind';
 external_call boolean:=uid IS NULL; owner_mode boolean:=false; service boolean; salon boolean; worker uuid; product uuid; data jsonb:=p->'data';
 start_time timestamptz; end_time timestamptz; duration integer; req uuid; secret text:=p->>'key'; stamp text; result jsonb;
 sale uuid; value numeric; used integer; linked numeric; rate numeric; item_name text; published boolean; bookable boolean;
BEGIN
 IF public.app_context_is_valid() IS NOT TRUE OR public.app_context_is_platform_admin() OR jsonb_typeof(p) IS DISTINCT FROM 'object' THEN RETURN '{"error":"forbidden"}'; END IF;
 SELECT * INTO cfg FROM public.app_business_config WHERE business_id=bid;
 IF NOT FOUND THEN RETURN '{"error":"unavailable"}'; END IF;
 salon:=cfg.industry_key IN ('barberias_peluquerias','centros_estetica');
 service:=salon OR cfg.industry_key='empresas_servicios';
 IF external_call THEN
   IF public.app_context_public_catalog_business_id() IS DISTINCT FROM bid OR public.app_context_business_id() IS NOT NULL OR action IS NULL OR action NOT IN ('public','book','track','move','cancel') THEN RETURN '{"error":"forbidden"}'; END IF;
   published:=public.app_catalog_display_published(cfg,sys);
   bookable:=published AND salon AND public.app_catalog_intake_entitled(bid,sys) AND coalesce(cfg.catalog_profile->>'salesMode','orders')='orders' AND cfg.modules ? 'sales';
   SELECT id INTO br FROM public.app_branches WHERE business_id=bid AND active AND is_main;
   IF action='public' THEN
     IF published IS NOT TRUE OR br IS NULL THEN RETURN '{}'; END IF;
     IF bookable THEN
       SELECT jsonb_agg(jsonb_build_object('id',a.id,'title',pr.name,'professional',a.body->>'alias','duration',a.body->'duration','price',CASE WHEN coalesce(cfg.catalog_profile->>'showPrices','true')<>'false' THEN pr.sale_price END) ORDER BY pr.name,a.number) INTO result
       FROM public.app_sector_entries a JOIN public.app_products pr ON pr.id=a.product_id AND pr.business_id=bid AND pr.active AND pr.catalog_available IS TRUE
       JOIN public.app_users u ON u.id=a.staff_id AND u.business_id=bid AND u.active
       WHERE a.business_id=bid AND a.branch_id=br AND a.sector=cfg.industry_key AND a.kind='offer' AND a.status='active' AND a.body->>'online'='true' AND cfg.catalog_product_ids ? pr.id::text;
       RETURN jsonb_build_object('offers',coalesce(result,'[]'));
     END IF;
     IF cfg.industry_key='tiendas_ropa_calzados' THEN
       SELECT jsonb_object_agg(product_id::text,jsonb_build_object('size',body->>'size','color',body->>'color')) INTO result FROM public.app_sector_entries WHERE business_id=bid AND branch_id=br AND sector=cfg.industry_key AND status='active' AND kind='variant' AND cfg.catalog_product_ids ? product_id::text;
       RETURN jsonb_build_object('variants',coalesce(result,'{}'));
     END IF;
     RETURN '{}';
   END IF;
   IF coalesce(secret,'') !~ '^[a-f0-9]{64}$' THEN RETURN '{"error":"invalid"}'; END IF;
   stamp:=encode(public.digest(secret,'sha256'),'hex');
   IF action='book' THEN
     IF bookable IS NOT TRUE OR br IS NULL THEN RETURN '{"error":"unavailable"}'; END IF;
     k:='visit';
   ELSE
     SELECT * INTO e FROM public.app_sector_entries WHERE id=(p->>'id')::uuid AND business_id=bid AND sector=cfg.industry_key AND access_hash=stamp AND kind IN ('visit','job') AND created_at>now()-interval '1 year';
     IF NOT FOUND THEN RETURN '{"error":"not_found"}'; END IF;
     IF action='track' THEN RETURN jsonb_build_object('number',e.number,'status',e.status,'title',e.body->>'title','start',e.starts_at,'total',e.body->'total','kind',e.kind,'revision',e.revision); END IF;
     IF e.kind<>'visit' OR e.status<>'active' OR e.starts_at<=now() OR (action='move' AND bookable IS NOT TRUE) THEN RETURN '{"error":"changed"}'; END IF;
     br:=e.branch_id;
   END IF;
 ELSE
   IF public.app_context_business_id() IS DISTINCT FROM bid OR public.app_user_can_operate_branch(bid,br) IS NOT TRUE THEN RETURN '{"error":"forbidden"}'; END IF;
   SELECT * INTO member FROM public.app_users WHERE id=uid AND business_id=bid AND active;
   IF NOT FOUND THEN RETURN '{"error":"forbidden"}'; END IF;
   owner_mode:=member.role='admin';
   IF action IS NULL OR action NOT IN ('new','status','move','link','session','share','edit') OR (NOT owner_mode AND (member.permissions @> '{"sales.view":true,"sales.create":true}') IS NOT TRUE) THEN RETURN '{"error":"forbidden"}'; END IF;
   IF secret ~ '^[a-f0-9]{64}$' THEN stamp:=encode(public.digest(secret,'sha256'),'hex'); END IF;
 END IF;
 req:=(p->>'requestId')::uuid;
 IF req IS NULL THEN RETURN '{"error":"invalid"}'; END IF;
 PERFORM 1 FROM public.app_branches WHERE id=br AND business_id=bid AND active FOR UPDATE;
 IF NOT FOUND THEN RETURN '{"error":"unavailable"}'; END IF;
 IF action IN ('new','book') THEN
   SELECT * INTO e FROM public.app_sector_entries WHERE business_id=bid AND request_id=req;
   IF FOUND THEN
     IF e.branch_id<>br OR e.actor IS DISTINCT FROM uid OR e.kind IS DISTINCT FROM k OR (external_call AND stamp IS DISTINCT FROM e.access_hash) THEN RETURN '{"error":"conflict"}'; END IF;
     RETURN jsonb_build_object('id',e.id,'number',e.number,'duplicate',true);
   END IF;
   IF (k='visit' AND service OR k='offer' AND service AND owner_mode OR k='pack' AND cfg.industry_key='centros_estetica' AND owner_mode OR
      k='job' AND cfg.industry_key IN ('reparacion_celulares_computadoras','talleres_mecanicos') OR
      k='variant' AND cfg.industry_key='tiendas_ropa_calzados' AND owner_mode OR
      k='batch' AND cfg.industry_key='farmacias' AND owner_mode OR
      k='terms' AND cfg.industry_key IN ('ferreterias','distribuidoras') AND owner_mode OR
      k='account' AND cfg.industry_key IN ('distribuidoras','comercios_generales','otro_rubro') AND owner_mode OR
      k='list' AND cfg.industry_key='ferreterias' OR k='serial' AND cfg.industry_key='electronica_tecnologia' OR
      k='route' AND cfg.industry_key='distribuidoras') IS NOT TRUE OR jsonb_typeof(data) IS DISTINCT FROM 'object' THEN RETURN '{"error":"invalid"}'; END IF;
   IF k IN ('offer','job','pack','route','list','serial') THEN
     worker:=coalesce((p->>'staff')::uuid,uid);
     IF NOT owner_mode AND worker IS DISTINCT FROM uid THEN RETURN '{"error":"forbidden"}'; END IF;
     IF NOT EXISTS(SELECT 1 FROM public.app_users u WHERE u.id=worker AND u.business_id=bid AND u.active AND (u.role='admin' OR (u.permissions @> '{"sales.view":true}' AND EXISTS(SELECT 1 FROM public.app_user_branch_access a WHERE a.business_id=bid AND a.user_id=u.id AND a.branch_id=br AND a.can_view)))) THEN RETURN '{"error":"invalid"}'; END IF;
   END IF;
   IF k='account' AND NOT EXISTS(SELECT 1 FROM public.app_customers WHERE id=(data->>'customer')::uuid AND business_id=bid AND active) THEN RETURN '{"error":"invalid"}'; END IF;
   IF k IN ('offer','variant','batch','terms','serial','account') THEN
     product:=(p->>'product')::uuid;
     SELECT name,sale_price INTO item_name,rate FROM public.app_products WHERE business_id=bid AND id=product AND active;
     IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
     data:=data||jsonb_build_object('title',item_name);
   END IF;
   IF k='offer' AND ((data->>'duration')::int BETWEEN 5 AND 720 AND length(trim(data->>'alias')) BETWEEN 1 AND 60) IS NOT TRUE THEN RETURN '{"error":"invalid"}'; END IF;
 ELSE
   SELECT * INTO e FROM public.app_sector_entries WHERE business_id=bid AND branch_id=br AND id=(p->>'id')::uuid AND sector=cfg.industry_key FOR UPDATE;
   IF NOT FOUND OR (external_call AND e.access_hash IS DISTINCT FROM stamp) OR (NOT external_call AND NOT owner_mode AND (e.staff_id IS DISTINCT FROM uid OR e.kind NOT IN ('visit','job','serial','list','route'))) THEN RETURN '{"error":"forbidden"}'; END IF;
   IF EXISTS(SELECT 1 FROM public.app_sector_events WHERE business_id=bid AND request_id=req AND entry_id=e.id) THEN RETURN '{"duplicate":true}'; END IF;
   IF e.revision IS DISTINCT FROM (p->>'revision')::int OR e.status IN ('done','cancelled') THEN RETURN '{"error":"changed"}'; END IF;
   k:=e.kind;data:=e.body;worker:=e.staff_id;
   IF action='move' AND (k<>'visit' OR e.status<>'active') THEN RETURN '{"error":"invalid"}'; END IF;
 END IF;
 IF k='visit' AND action IN ('book','new','move') THEN
   SELECT * INTO offer FROM public.app_sector_entries WHERE id=(data->>'offer')::uuid AND business_id=bid AND branch_id=br AND sector=cfg.industry_key AND kind='offer' AND status='active';
   IF NOT FOUND OR (external_call AND offer.body->>'online' IS DISTINCT FROM 'true') OR (NOT external_call AND NOT owner_mode AND offer.staff_id<>uid) THEN RETURN '{"error":"unavailable"}'; END IF;
   worker:=offer.staff_id;duration:=(offer.body->>'duration')::int;
   IF NOT EXISTS(SELECT 1 FROM public.app_users WHERE id=worker AND business_id=bid AND active) THEN RETURN '{"error":"unavailable"}'; END IF;
   SELECT name,sale_price INTO item_name,rate FROM public.app_products WHERE id=offer.product_id AND business_id=bid AND active AND (NOT external_call OR (catalog_available AND cfg.catalog_product_ids ? id::text));
   IF NOT FOUND OR length(trim(coalesce(data->>'guest',''))) NOT BETWEEN 2 AND 90 OR coalesce(data->>'phone','') !~ '^[0-9]{6,18}$' THEN RETURN '{"error":"invalid"}'; END IF;
   IF coalesce(p->>'date','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' OR coalesce(p->>'time','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN RETURN '{"error":"invalid"}'; END IF;
   start_time:=((p->>'date')::date+(p->>'time')::time) AT TIME ZONE 'America/Asuncion';end_time:=start_time+make_interval(mins=>duration);
   IF start_time<=now() OR start_time>now()+interval '180 days' OR (external_call AND EXISTS(SELECT 1 FROM generate_series(start_time,end_time-interval '1 minute',interval '1 minute') t WHERE public.app_catalog_schedule_status(cfg.catalog_profile->'schedule',t)->>'open' IS DISTINCT FROM 'true')) THEN RETURN '{"error":"booking_time"}'; END IF;
    PERFORM pg_advisory_xact_lock(hashtextextended(worker::text,0));
   IF EXISTS(SELECT 1 FROM public.app_sector_entries a WHERE a.business_id=bid AND a.staff_id=worker AND a.kind='visit' AND a.status NOT IN ('done','cancelled') AND a.id IS DISTINCT FROM e.id AND a.starts_at<end_time AND a.ends_at>start_time) THEN RETURN '{"error":"occupied"}'; END IF;
   IF external_call AND action='book' AND (SELECT count(*) FROM public.app_sector_entries a WHERE a.business_id=bid AND a.kind='visit' AND a.status='active' AND a.body->>'phone'=data->>'phone' AND a.starts_at>now())>=3 THEN RETURN '{"error":"capacity"}'; END IF;
   product:=offer.product_id;
   IF action<>'move' THEN data:=jsonb_build_object('guest',trim(data->>'guest'),'phone',data->>'phone','offer',offer.id,'title',item_name,'total',rate,'alias',offer.body->>'alias')||CASE WHEN external_call THEN '{}'::jsonb ELSE data-'title'-'total'-'alias' END; END IF;
 END IF;
 IF action IN ('new','book') THEN
   INSERT INTO public.app_sector_entries(business_id,branch_id,sector,kind,staff_id,product_id,starts_at,ends_at,body,actor,request_id,access_hash)
   VALUES(bid,br,cfg.industry_key,k,worker,product,start_time,end_time,data,uid,req,CASE WHEN k IN ('visit','job') THEN stamp END) RETURNING * INTO e;
 ELSE
   state:=e.status;
   IF action IN ('status','cancel') THEN
     state:=CASE WHEN action='cancel' THEN 'cancelled' ELSE p->>'status' END;
     IF (state='cancelled' OR (k IN ('visit','job','route','list','serial') AND ((e.status='active' AND state='working') OR (e.status='working' AND state='ready') OR (e.status IN ('active','working','ready') AND state='done')))) IS NOT TRUE THEN RETURN '{"error":"invalid"}'; END IF;
   ELSIF action='move' AND k='visit' AND start_time IS NOT NULL THEN NULL;
   ELSIF action='session' AND k='pack' THEN
     SELECT count(*) INTO used FROM public.app_sector_events WHERE entry_id=e.id AND event='session';
     IF used>=(data->>'sessions')::int THEN RETURN '{"error":"capacity"}'; END IF;
   ELSIF action='link' AND k IN ('serial','pack','visit','job') THEN
     sale:=(p->>'sale')::uuid;
     SELECT total INTO value FROM public.app_sales WHERE business_id=bid AND branch_id=br AND id=sale AND status='completed' AND (owner_mode OR actor_user_id=uid) FOR SHARE;
     IF NOT FOUND THEN RETURN '{"error":"invalid"}'; END IF;
     SELECT coalesce(sum(a.total),0) INTO linked FROM public.app_sector_events ev JOIN public.app_sales a ON a.id=ev.sale_id AND a.status='completed' WHERE ev.entry_id=e.id;
     IF linked+value>(data->>'total')::numeric THEN RETURN '{"error":"amount"}'; END IF;
   ELSIF action='share' AND k IN ('visit','job') AND stamp IS NOT NULL THEN
     UPDATE public.app_sector_entries SET access_hash=stamp WHERE id=e.id;
   ELSIF action='edit' AND k='route' THEN
     data:=data||(p->'data');
   ELSIF action='edit' AND k='job' THEN
     data:=data||(p->'data');
     SELECT coalesce(sum(a.total),0) INTO linked FROM public.app_sector_events ev JOIN public.app_sales a ON a.id=ev.sale_id AND a.status='completed' WHERE ev.entry_id=e.id;
     IF linked>(data->>'total')::numeric THEN RETURN '{"error":"amount"}'; END IF;
   ELSE RETURN '{"error":"invalid"}'; END IF;
   UPDATE public.app_sector_entries SET body=data,status=state,revision=revision+1,starts_at=coalesce(start_time,starts_at),ends_at=coalesce(end_time,ends_at) WHERE id=e.id RETURNING * INTO e;
 END IF;
 INSERT INTO public.app_sector_events(business_id,branch_id,entry_id,actor,event,sale_id,amount,request_id) VALUES(bid,br,e.id,uid,CASE WHEN action='status' THEN e.status ELSE action END,sale,value,req);
 RETURN jsonb_build_object('id',e.id,'number',e.number,'revision',e.revision);
EXCEPTION WHEN unique_violation THEN RETURN '{"error":"conflict"}';
 WHEN invalid_text_representation OR datetime_field_overflow OR invalid_datetime_format OR numeric_value_out_of_range THEN RETURN '{"error":"invalid"}';
END $$;
-- SPLIT
REVOKE ALL ON FUNCTION public.app_sector_action(uuid,uuid,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_sector_action(uuid,uuid,text,jsonb) TO mattsystem_app;
