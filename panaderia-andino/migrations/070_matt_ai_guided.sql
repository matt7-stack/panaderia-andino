-- Local, guided Matt AI. No external model requests, no assignment to existing licences.
BEGIN;
INSERT INTO app_platform_settings(setting_key,enabled,display_name) VALUES('matt_ai',TRUE,'Matt AI') ON CONFLICT(setting_key) DO NOTHING;
INSERT INTO app_module_catalog(module_key,title,description,category,monthly_price,setup_price,active,implemented,commercial_mode,sort_order)
VALUES('matt_ai','Matt AI - Asistente guiado','Ayudante operativo guiado para registrar gastos y crear empleados con confirmación. IA generativa externa todavía no habilitada.','operacion',25000,0,TRUE,TRUE,'addon',195)
ON CONFLICT(module_key) DO NOTHING;
INSERT INTO schema_migrations(version) VALUES('070_matt_ai_guided') ON CONFLICT DO NOTHING;
COMMIT;
