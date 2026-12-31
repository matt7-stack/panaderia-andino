-- Rename public links from the official business name without reassigning old URLs.
-- Existing tenant IDs, catalog publication flags, products, inventory and orders remain unchanged.
-- Hold existing catalog writers until the registry and triggers are installed.
LOCK TABLE public.businesses,public.app_business_config IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE IF NOT EXISTS public.app_catalog_slug_registry(
 slug text PRIMARY KEY CHECK(length(slug)<=80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
 business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
ALTER TABLE public.app_catalog_slug_registry ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_catalog_slug_registry FROM PUBLIC,mattsystem_app;
-- Seed canonical names before assigning any historical name to a new business.
INSERT INTO public.app_catalog_slug_registry(slug,business_id)
 SELECT catalog_slug,business_id FROM public.app_business_config WHERE catalog_slug IS NOT NULL
 ON CONFLICT(slug) DO NOTHING;
DO $f$ BEGIN
 IF EXISTS(SELECT 1 FROM public.app_business_config c JOIN public.app_catalog_slug_registry r ON r.slug=c.catalog_slug WHERE r.business_id<>c.business_id) THEN
  RAISE EXCEPTION 'Conflicting catalog slug registry';
 END IF;
END $f$;

CREATE OR REPLACE FUNCTION public.app_catalog_reserve_slug()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NEW.catalog_slug IS NULL THEN RETURN NEW; END IF;
 INSERT INTO public.app_catalog_slug_registry(slug,business_id) VALUES(NEW.catalog_slug,NEW.business_id) ON CONFLICT(slug) DO NOTHING;
 IF NOT EXISTS(SELECT 1 FROM public.app_catalog_slug_registry r WHERE r.slug=NEW.catalog_slug AND r.business_id=NEW.business_id) THEN
  RAISE unique_violation USING MESSAGE='Este enlace de catálogo está reservado para otro negocio.';
 END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_reserve_slug() FROM PUBLIC,mattsystem_app;
DROP TRIGGER IF EXISTS app_catalog_reserve_slug ON public.app_business_config;
CREATE TRIGGER app_catalog_reserve_slug BEFORE INSERT OR UPDATE OF catalog_slug ON public.app_business_config FOR EACH ROW EXECUTE FUNCTION public.app_catalog_reserve_slug();

-- Not executable by the app role. Only a trusted trigger (already authorized by
-- the existing business/config mutation) and the migration invoke this helper.
CREATE OR REPLACE FUNCTION public.app_catalog_reconcile_slug(bid uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
DECLARE previous text; base text; candidate text; new_slug text; n int;
BEGIN
 SELECT catalog_slug INTO previous FROM public.app_business_config WHERE business_id=bid FOR UPDATE;
 IF NOT FOUND OR previous IS NULL THEN RETURN previous; END IF;
 SELECT trim(both '-' from left(regexp_replace(translate(lower(b.name),'áàäâãéèëêíìïîóòöôõúùüûñç','aaaaaeeeeiiiiooooouuuunc'),'[^a-z0-9]+','-','g'),64)) INTO base FROM public.businesses b WHERE b.id=bid;
 IF NOT FOUND THEN RETURN previous; END IF;
 base:=coalesce(nullif(base,''),'negocio');
 -- Keep an already suitable URL, including a collision suffix. Do not change
 -- URLs merely because someone else releases a name or changes spelling/case.
 IF previous=base OR (left(previous,length(base)+1)=base||'-' AND substring(previous from length(base)+2) ~ '^[0-9]+$') OR previous=trim(trailing '-' from left(base,47))||'-'||replace(bid::text,'-','') THEN RETURN previous; END IF;
 FOR n IN 1..101 LOOP
  candidate:=CASE WHEN n=101 THEN trim(trailing '-' from left(base,47))||'-'||replace(bid::text,'-','') WHEN n=1 THEN base ELSE base||'-'||n::text END;
  BEGIN
   UPDATE public.app_business_config SET catalog_slug=candidate WHERE business_id=bid AND catalog_slug=previous RETURNING catalog_slug INTO new_slug;
   IF new_slug IS NOT NULL THEN RETURN new_slug; END IF;
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
 END LOOP;
 -- A malicious or highly unusual name collision must not redirect to a
 -- different tenant. Keep the last valid URL instead of blocking name edits.
 RETURN previous;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_reconcile_slug(uuid) FROM PUBLIC,mattsystem_app;

CREATE OR REPLACE FUNCTION public.app_catalog_business_renamed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NEW.name IS DISTINCT FROM OLD.name THEN PERFORM public.app_catalog_reconcile_slug(NEW.id); END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_business_renamed() FROM PUBLIC,mattsystem_app;
DROP TRIGGER IF EXISTS app_catalog_business_renamed ON public.businesses;
CREATE TRIGGER app_catalog_business_renamed AFTER UPDATE OF name ON public.businesses FOR EACH ROW EXECUTE FUNCTION public.app_catalog_business_renamed();

CREATE OR REPLACE FUNCTION public.app_catalog_industry_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
BEGIN
 IF NEW.industry_key IS DISTINCT FROM OLD.industry_key THEN PERFORM public.app_catalog_reconcile_slug(NEW.business_id); END IF;
 RETURN NEW;
END $f$;
REVOKE ALL ON FUNCTION public.app_catalog_industry_changed() FROM PUBLIC,mattsystem_app;
DROP TRIGGER IF EXISTS app_catalog_industry_changed ON public.app_business_config;
CREATE TRIGGER app_catalog_industry_changed AFTER UPDATE OF industry_key ON public.app_business_config FOR EACH ROW EXECUTE FUNCTION public.app_catalog_industry_changed();

-- Public projection: only an active, currently published storefront can resolve.
-- No tenant ID, private settings or list of old links is returned.
CREATE OR REPLACE FUNCTION public.app_catalog_redirect_slug(key text,sys text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $f$
 SELECT c.catalog_slug FROM public.app_catalog_slug_registry r
 JOIN public.app_business_config c ON c.business_id=r.business_id
 JOIN public.businesses b ON b.id=c.business_id AND b.active
 WHERE key IS NOT NULL AND length(key)<=80 AND key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
   AND r.slug=key AND c.catalog_slug IS DISTINCT FROM key
   AND public.app_catalog_display_published(c,sys) IS TRUE
$f$;
REVOKE ALL ON FUNCTION public.app_catalog_redirect_slug(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.app_catalog_redirect_slug(text,text) TO mattsystem_app;

-- Correct already-renamed businesses. Old slugs stay reserved and resolve to the
-- current canonical link; no catalog is enabled, published or otherwise changed.
DO $f$ DECLARE bid uuid; BEGIN
 FOR bid IN SELECT business_id FROM public.app_business_config WHERE catalog_slug IS NOT NULL ORDER BY business_id LOOP
  PERFORM public.app_catalog_reconcile_slug(bid);
 END LOOP;
END $f$;
INSERT INTO public.schema_migrations(version) VALUES('20261231_catalog_rename_links') ON CONFLICT(version) DO NOTHING;
