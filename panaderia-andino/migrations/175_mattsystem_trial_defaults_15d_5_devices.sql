-- MATTSYSTEM free-trial defaults. Preserve any explicitly configured global settings.
BEGIN;
INSERT INTO public.app_license_settings(setting_key,currency_mode,billing_mode,trial_enabled,trial_days,activation_mode,device_limit)
VALUES('default','both','both',TRUE,15,'manual',5)
ON CONFLICT(setting_key) DO NOTHING;
INSERT INTO public.schema_migrations(version)
VALUES('175_mattsystem_trial_defaults_15d_5_devices')
ON CONFLICT(version) DO NOTHING;
COMMIT;
