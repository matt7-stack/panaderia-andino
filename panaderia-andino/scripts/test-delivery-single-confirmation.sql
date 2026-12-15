-- Isolated QA: checkout quote uses only the server's verified subtotal.
WITH policies AS (
 SELECT '{"deliveryTariffActive":true,"deliveryTariffDraft":{"mode":"distance","bands":[{"maxMeters":1000,"fee":5000},{"maxMeters":3000,"fee":8000}],"minimumSubtotal":10000,"freeFrom":100000,"outside":"manual"},"latitude":0,"longitude":0,"sections":["products","location"]}'::jsonb AS p
), examples AS (
 SELECT name,public.app_catalog_checkout_delivery_quote(profile,5000,method,point,subtotal) AS actual,expected FROM policies CROSS JOIN LATERAL (VALUES
 ('distance',p,'delivery','{"latitude":0,"longitude":0.01}'::jsonb,60000::numeric,'{"state":"quoted","fee":8000,"total":68000}'::jsonb),
 ('zero_distance',p,'delivery','{"latitude":0,"longitude":0}'::jsonb,60000,'{"state":"quoted","fee":5000,"total":65000}'),
 ('pickup',p,'pickup',NULL,60000,'{"state":"quoted","fee":0,"total":60000}'),
 ('no_gps',p,'delivery',NULL,60000,'{"state":"location_required"}'),
 ('outside',p,'delivery','{"latitude":0,"longitude":0.1}',60000,'{"state":"manual","reason":"outside_coverage"}'),
 ('free',p,'delivery','{"latitude":0,"longitude":0.01}',100000,'{"state":"quoted","fee":0,"total":100000}'),
 ('minimum',p,'delivery','{"latitude":0,"longitude":0.01}',5000,'{"state":"below_minimum"}'),
 ('legacy',p-'deliveryTariffActive','delivery',NULL,60000,'{"state":"configuration_required"}'),
 ('private_origin',jsonb_set(p,'{sections}','["products"]'),'delivery','{"latitude":0,"longitude":0.01}',60000,'{"state":"configuration_required"}'),
 ('manual_review',jsonb_set(p,'{deliveryTariffDraft}','{"mode":"manual"}'),'delivery',NULL,60000,'{"state":"manual","reason":"cashier_confirmation"}'),
 ('invalid_gps',p,'delivery','{"latitude":91,"longitude":0}',60000,'{"state":"location_required"}')
 ) x(name,profile,method,point,subtotal,expected)
)
SELECT count(*)::int AS total,count(*) FILTER(WHERE actual @> expected)::int AS passed,coalesce(jsonb_agg(name) FILTER(WHERE (actual @> expected) IS DISTINCT FROM true),'[]'::jsonb) AS failures FROM examples;
