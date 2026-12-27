-- Share only cards explicitly enabled for delivery; no existing links are activated.
DO $guard$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname=current_user AND (rolbypassrls OR rolsuper)) THEN
  RAISE EXCEPTION 'Loyalty delivery migration requires the trusted migration owner';
 END IF;
END $guard$;
ALTER TABLE public.app_loyalty_cards ADD COLUMN IF NOT EXISTS public_token text CHECK(public_token IS NULL OR public_token ~ '^[0-9a-f]{64}$');
CREATE UNIQUE INDEX IF NOT EXISTS app_loyalty_cards_public_token_unique ON public.app_loyalty_cards(public_token) WHERE public_token IS NOT NULL;
-- One unguessable capability, read-only projection. The receipt, user, business
-- ID, ledger, contact details and token itself are never returned.
CREATE OR REPLACE FUNCTION public.app_loyalty_public_card(token text,sys text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $fn$
 SELECT jsonb_build_object(
  'businessName',left(b.name,140),'name',c.display_name,'programName',c.program_name,
  'reward',c.reward,'target',c.target,'palette',c.palette,'code',c.code,
  'balance',CASE WHEN c.balance<0 OR (c.balance<c.target AND c.expiry_days>0 AND c.last_visit<=now()-make_interval(days=>c.expiry_days)) THEN 0 ELSE c.balance END,
  'expired',c.balance>0 AND c.balance<c.target AND c.expiry_days>0 AND c.last_visit<=now()-make_interval(days=>c.expiry_days),
  'logo', (SELECT CASE WHEN length(s.data#>>'{business,logo}')<=140000 AND s.data#>>'{business,logo}' ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN s.data#>>'{business,logo}' ELSE NULL END FROM public.app_state s WHERE s.business_id=b.id LIMIT 1)
 )
 FROM public.app_loyalty_cards c
 JOIN public.app_loyalty_programs p ON p.business_id=c.business_id AND p.enabled
 JOIN public.businesses b ON b.id=c.business_id AND b.active
 JOIN public.app_business_addons a ON a.business_id=b.id AND a.module_key='loyalty_cards' AND a.contracted AND a.enabled AND a.status='active'
 JOIN public.app_module_catalog m ON m.module_key=a.module_key AND m.active AND m.implemented AND m.commercial_mode='addon'
 WHERE token ~ '^[0-9a-f]{64}$' AND c.public_token=token AND c.active
 AND EXISTS(SELECT 1 FROM public.app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim(sys)) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE))
 AND NOT EXISTS(SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 AND NOT EXISTS(SELECT 1 FROM public.app_platform_maintenance p WHERE p.id=1 AND p.enabled AND (p.starts_at IS NULL OR p.starts_at<=now()) AND (p.ends_at IS NULL OR p.ends_at>now()))
 LIMIT 1
$fn$;
REVOKE ALL ON FUNCTION public.app_loyalty_public_card(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_loyalty_public_card(text,text) TO mattsystem_app;
INSERT INTO public.schema_migrations(version) VALUES ('20261227_loyalty_delivery') ON CONFLICT(version) DO NOTHING;
