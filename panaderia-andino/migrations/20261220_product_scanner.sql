-- MATTSYSTEM V1: optional product scanner, disabled for sale until administrator sets pricing.
INSERT INTO public.app_module_catalog(module_key,title,description,category,commercial_mode,monthly_price,setup_price,active,implemented,sort_order)
VALUES ('product_scanner','Escáner de productos','Lectura de SKU para agregar productos a la venta con lector en modo teclado.','operacion','addon',0,0,FALSE,TRUE,160)
ON CONFLICT (module_key) DO NOTHING;
INSERT INTO public.schema_migrations(version) VALUES ('20261220_product_scanner') ON CONFLICT(version) DO NOTHING;
