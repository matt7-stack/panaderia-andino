BEGIN;
-- A cashier's selection is a draft, not a payment. Existing completed sales remain unchanged.
ALTER TABLE public.app_delivery_orders ADD COLUMN IF NOT EXISTS cashier_payment_choice text CHECK(cashier_payment_choice IN ('Efectivo','Transferencia'));
CREATE TABLE IF NOT EXISTS public.app_order_transfer_proofs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 business_id uuid NOT NULL,
 branch_id uuid NOT NULL,
 order_id uuid NOT NULL,
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 160),
 mime text NOT NULL CHECK(mime IN ('application/pdf','image/jpeg','image/png','image/webp')),
 content bytea NOT NULL CHECK(octet_length(content) BETWEEN 1 AND 1100000),
 sha256_hex text NOT NULL,
 uploaded_by uuid REFERENCES public.app_users(id) ON DELETE SET NULL,
 uploaded_by_name text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 FOREIGN KEY(business_id,order_id) REFERENCES public.app_delivery_orders(business_id,id) ON DELETE RESTRICT,
 FOREIGN KEY(business_id,branch_id) REFERENCES public.app_branches(business_id,id) ON DELETE RESTRICT,
 UNIQUE(business_id,branch_id,order_id,sha256_hex)
);
ALTER TABLE public.app_order_transfer_proofs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_order_transfer_proofs FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_order_payment_action(bid uuid, sys text, branch uuid, entity_id uuid, entity_kind text, op text, parameters jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO pg_catalog,public
AS $fn$
DECLARE actor public.app_users%ROWTYPE; o public.app_delivery_orders%ROWTYPE;
 oid uuid; sale public.app_sales%ROWTYPE; uid uuid:=public.app_context_user_id(); method text; paid boolean;
 proof public.app_order_transfer_proofs%ROWTYPE; proof_id uuid; data bytea; mime_type text; name text; digest text;
 can_write boolean; can_read boolean;
BEGIN
 IF (public.app_context_is_valid() AND public.app_context_business_id()=bid AND uid IS NOT NULL AND NOT public.app_context_is_platform_admin()) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 SELECT * INTO actor FROM public.app_users u WHERE u.id=uid AND u.business_id=bid AND u.active AND NOT u.is_platform_admin;
 IF actor.id IS NULL OR public.app_user_can_view_branch(bid,branch) IS NOT TRUE THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF entity_kind NOT IN ('order','sale') OR op NOT IN ('choose','list','read','attach','collect') OR jsonb_typeof(parameters) IS DISTINCT FROM 'object' THEN RETURN jsonb_build_object('error','invalid'); END IF;
 can_write:= (actor.role='admin' OR coalesce(actor.permissions @> '{"delivery.manage":true,"sales.create":true}'::jsonb,false)) AND public.app_user_can_operate_branch(bid,branch) IS TRUE;
 can_read:= actor.role='admin' OR (entity_kind='order' AND (coalesce(actor.permissions @> '{"delivery.view":true}'::jsonb,false) OR coalesce(actor.permissions @> '{"delivery.manage":true}'::jsonb,false))) OR (entity_kind='sale' AND coalesce(actor.permissions @> '{"sales.view":true}'::jsonb,false));
 IF (op IN ('choose','attach','collect') AND NOT can_write) OR (op IN ('list','read') AND NOT can_read AND NOT can_write) THEN RETURN jsonb_build_object('error','forbidden'); END IF;
 IF op IN ('choose','attach','collect') AND public.app_catalog_intake_entitled(bid,sys) IS NOT TRUE THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF entity_kind='sale' THEN
  IF op IN ('choose','collect') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  SELECT s.* INTO sale FROM public.app_sales s WHERE s.business_id=bid AND s.branch_id=branch AND s.id=entity_id AND s.payment_method='Transferencia';
  IF sale.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  SELECT e.order_id INTO oid FROM public.app_delivery_events e WHERE e.business_id=bid AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=sale.id::text LIMIT 1;
 ELSE oid:=entity_id; END IF;
 IF op IN ('choose','attach','collect') THEN
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid FOR UPDATE;
 ELSE
  SELECT * INTO o FROM public.app_delivery_orders d WHERE d.business_id=bid AND d.branch_id=branch AND d.id=oid;
 END IF;
 IF o.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
 SELECT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_sale_created') INTO paid;
 IF op IN ('choose','collect') AND NOT EXISTS(SELECT 1 FROM public.app_delivery_events e WHERE e.business_id=bid AND e.order_id=oid AND e.event_type='catalog_created') THEN RETURN jsonb_build_object('error','unavailable'); END IF;
 IF op='choose' THEN
  method:=parameters->>'method';
  IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF paid OR o.status='cancelled' THEN RETURN jsonb_build_object('error','conflict'); END IF;
  UPDATE public.app_delivery_orders SET cashier_payment_choice=method,updated_at=now() WHERE business_id=bid AND branch_id=branch AND id=oid;
  RETURN jsonb_build_object('method',method,'paid',false);
 END IF;
 IF op='collect' THEN
  method:=parameters->>'method';
  IF method IS NULL OR method NOT IN ('Efectivo','Transferencia') OR parameters->'confirmed' IS DISTINCT FROM 'true'::jsonb OR jsonb_typeof(parameters->'total') IS DISTINCT FROM 'number' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  IF o.total IS DISTINCT FROM (parameters->>'total')::numeric OR (CASE WHEN paid THEN o.payment_method ELSE o.cashier_payment_choice END) IS DISTINCT FROM method THEN RETURN jsonb_build_object('error','changed'); END IF;
  -- Existing sale function locks the same order, enforces inventory and records cash only for Efectivo.
  -- No proof is required for a transfer, and retrying returns the existing sale.
  RETURN public.app_catalog_complete_sale(bid,sys,oid,method);
 END IF;
 IF op='attach' THEN
  IF o.status='cancelled' OR (CASE WHEN paid THEN o.payment_method ELSE coalesce(o.cashier_payment_choice,o.payment_method) END) IS DISTINCT FROM 'Transferencia' THEN RETURN jsonb_build_object('error','conflict'); END IF;
  mime_type:=parameters->>'mime'; name:=left(regexp_replace(coalesce(parameters->>'name',''),'[[:cntrl:]/\\]','_','g'),160);
  IF mime_type IS NULL OR mime_type NOT IN ('application/pdf','image/jpeg','image/png','image/webp') OR length(btrim(name))=0 OR length(coalesce(parameters->>'base64','')) NOT BETWEEN 4 AND 1466670 OR (parameters->>'base64') !~ '^[A-Za-z0-9+/]+={0,2}$' THEN RETURN jsonb_build_object('error','invalid'); END IF;
  BEGIN data:=decode(parameters->>'base64','base64'); EXCEPTION WHEN OTHERS THEN RETURN jsonb_build_object('error','invalid'); END;
  IF octet_length(data) NOT BETWEEN 1 AND 1100000 OR NOT (CASE mime_type WHEN 'application/pdf' THEN substring(data from 1 for 5)=decode('255044462d','hex') WHEN 'image/jpeg' THEN substring(data from 1 for 3)=decode('ffd8ff','hex') WHEN 'image/png' THEN substring(data from 1 for 8)=decode('89504e470d0a1a0a','hex') WHEN 'image/webp' THEN substring(data from 1 for 4)=decode('52494646','hex') AND substring(data from 9 for 4)=decode('57454250','hex') ELSE false END) THEN RETURN jsonb_build_object('error','invalid'); END IF;
  digest:=encode(sha256(data),'hex');
  SELECT * INTO proof FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid AND f.sha256_hex=digest;
  IF proof.id IS NOT NULL THEN RETURN jsonb_build_object('id',proof.id,'duplicate',true,'paid',paid); END IF;
  IF (SELECT count(*) FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid)>=5 THEN RETURN jsonb_build_object('error','limit'); END IF;
  INSERT INTO public.app_order_transfer_proofs(business_id,branch_id,order_id,file_name,mime,content,sha256_hex,uploaded_by,uploaded_by_name)
   VALUES(bid,branch,oid,name,mime_type,data,digest,uid,actor.name) RETURNING * INTO proof;
  RETURN jsonb_build_object('id',proof.id,'duplicate',false,'paid',paid);
 END IF;
 IF op='read' THEN
  BEGIN proof_id:=(parameters->>'proofId')::uuid; EXCEPTION WHEN invalid_text_representation THEN RETURN jsonb_build_object('error','invalid'); END;
  SELECT * INTO proof FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid AND f.id=proof_id;
  IF proof.id IS NULL THEN RETURN jsonb_build_object('error','not_found'); END IF;
  RETURN jsonb_build_object('id',proof.id,'name',proof.file_name,'mime',proof.mime,'base64',replace(encode(proof.content,'base64'),E'\n',''));
 END IF;
 RETURN jsonb_build_object('orderId',oid,'paid',paid,'method',CASE WHEN paid THEN o.payment_method ELSE coalesce(o.cashier_payment_choice,o.payment_method,CASE o.catalog_payment_preference WHEN 'transfer' THEN 'Transferencia' ELSE 'Efectivo' END) END,'proofs',coalesce((SELECT jsonb_agg(jsonb_build_object('id',f.id,'name',f.file_name,'mime',f.mime,'uploadedBy',f.uploaded_by_name,'createdAt',f.created_at) ORDER BY f.created_at DESC) FROM public.app_order_transfer_proofs f WHERE f.business_id=bid AND f.branch_id=branch AND f.order_id=oid),'[]'::jsonb));
END $fn$;
REVOKE ALL ON FUNCTION public.app_order_payment_action(uuid,text,uuid,uuid,text,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_order_payment_action(uuid,text,uuid,uuid,text,text,jsonb) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES('166_order_payment_choice_private_proofs') ON CONFLICT DO NOTHING;
COMMIT;
