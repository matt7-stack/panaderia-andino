-- V1: AI is now an internal platform capability, not a customer addon.
-- Keep the catalog record and historical contracts intact; no licence or amount is changed.
BEGIN;
UPDATE public.app_module_catalog SET active=FALSE,implemented=FALSE WHERE module_key='matt_ai';
INSERT INTO public.schema_migrations(version) VALUES('20261220_internal_ai_only') ON CONFLICT(version) DO NOTHING;
COMMIT;
