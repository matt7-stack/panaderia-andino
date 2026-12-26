-- Optional paid business entitlement; never activated automatically or included in trials.
-- The platform owner sets the price and confirms the commercial contract.
INSERT INTO public.app_module_catalog(module_key,title,description,category,commercial_mode,monthly_price,setup_price,active,implemented,sort_order)
VALUES ('ticket_white_label','Tickets sin marca MATTSYSTEM','Retira la firma Generado con MATTSYSTEM de los tickets impresos, PNG y PDF. Requiere contratación adicional.','operacion','addon',0,0,FALSE,TRUE,163)
ON CONFLICT(module_key) DO NOTHING;
INSERT INTO public.schema_migrations(version) VALUES ('20261226_ticket_white_label') ON CONFLICT(version) DO NOTHING;
