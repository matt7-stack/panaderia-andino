-- Execute only on an isolated test database with migration 158 applied.
WITH samples(name,policy,fee,subtotal,meters,expected) AS (VALUES
 ('legacy_fixed',NULL::jsonb,5000::numeric,60000::numeric,NULL::int,'{"state":"quoted","fee":5000,"total":65000}'::jsonb),
 ('manual','{"mode":"manual"}',0,60000,1000,'{"state":"manual"}'),
 ('custom_first','{"mode":"distance","bands":[{"maxMeters":1000,"fee":5000},{"maxMeters":3000,"fee":8000}]}',0,60000,0,'{"state":"quoted","fee":5000,"distanceMeters":0}'),
 ('inclusive_edge','{"mode":"distance","bands":[{"maxMeters":1000,"fee":5000},{"maxMeters":3000,"fee":8000}]}',0,60000,1000,'{"state":"quoted","fee":5000}'),
 ('next_band','{"mode":"distance","bands":[{"maxMeters":1000,"fee":5000},{"maxMeters":3000,"fee":8000}]}',0,60000,1001,'{"state":"quoted","fee":8000}'),
 ('decimal_km','{"mode":"distance","bands":[{"maxMeters":1250,"fee":6500}]}',0,60000,1250,'{"state":"quoted","fee":6500}'),
 ('outside_manual','{"mode":"distance","bands":[{"maxMeters":3000,"fee":8000}]}',0,60000,3001,'{"state":"manual","reason":"outside_coverage"}'),
 ('outside_reject','{"mode":"distance","outside":"unavailable","bands":[{"maxMeters":3000,"fee":8000}]}',0,60000,3001,'{"state":"unavailable"}'),
 ('free_within','{"mode":"distance","freeFrom":60000,"bands":[{"maxMeters":3000,"fee":8000}]}',0,60000,3000,'{"state":"quoted","fee":0,"total":60000}'),
 ('free_does_not_extend_coverage','{"mode":"distance","freeFrom":60000,"bands":[{"maxMeters":3000,"fee":8000}]}',0,60000,3001,'{"state":"manual","reason":"outside_coverage"}'),
 ('minimum','{"mode":"distance","minimumSubtotal":50000,"bands":[{"maxMeters":3000,"fee":8000}]}',0,49999,1000,'{"state":"below_minimum","minimumSubtotal":50000}'),
 ('missing_location','{"mode":"distance","bands":[{"maxMeters":3000,"fee":8000}]}',0,60000,NULL,'{"state":"location_required"}'),
 ('duplicate_boundary','{"mode":"distance","bands":[{"maxMeters":1000,"fee":5000},{"maxMeters":1000,"fee":8000}]}',0,60000,1000,'{"state":"invalid"}'),
 ('descending_boundaries','{"mode":"distance","bands":[{"maxMeters":3000,"fee":5000},{"maxMeters":1000,"fee":8000}]}',0,60000,1000,'{"state":"invalid"}'),
 ('negative_fee','{"mode":"distance","bands":[{"maxMeters":1000,"fee":-1}]}',0,60000,1000,'{"state":"invalid"}'),
 ('string_fee','{"mode":"distance","bands":[{"maxMeters":1000,"fee":"5000"}]}',0,60000,1000,'{"state":"invalid"}'),
 ('fractional_fee','{"mode":"distance","bands":[{"maxMeters":1000,"fee":10.5}]}',0,60000,1000,'{"state":"invalid"}'),
 ('zero_distance_band','{"mode":"distance","bands":[{"maxMeters":0,"fee":5000}]}',0,60000,0,'{"state":"invalid"}'),
 ('empty_bands','{"mode":"distance","bands":[]}',0,60000,1000,'{"state":"invalid"}'),
 ('null_mode','{"mode":null}',0,60000,1000,'{"state":"invalid"}'),
 ('bad_policy','{"mode":"distance","bands":"bad"}',0,60000,1000,'{"state":"invalid"}'),
 ('unknown_key','{"mode":"fixed","arbitrary":true}',0,60000,1000,'{"state":"invalid"}'),
 ('negative_legacy',NULL,-1,60000,1000,'{"state":"invalid"}'),
 ('total_overflow',NULL,1000000,1000000000,NULL,'{"state":"invalid"}')
), results AS (
 SELECT name,public.app_catalog_delivery_tariff_quote(policy,fee,subtotal,meters) AS actual,expected FROM samples
), checks AS (
 SELECT name,actual @> expected AS passed FROM results
 UNION ALL SELECT 'same_location',public.app_catalog_delivery_distance_m(-25.5,-54.6,-25.5,-54.6)=0
 UNION ALL SELECT 'one_degree',public.app_catalog_delivery_distance_m(0,0,0,1) BETWEEN 111190 AND 111200
 UNION ALL SELECT 'invalid_latitude',public.app_catalog_delivery_distance_m(91,0,0,0) IS NULL
 UNION ALL SELECT 'missing_coordinates',public.app_catalog_delivery_distance_m(NULL,0,0,0) IS NULL
 UNION ALL SELECT 'dateline',public.app_catalog_delivery_distance_m(0,179.99,0,-179.99) BETWEEN 2220 AND 2230
)
SELECT count(*)::int AS total,count(*) FILTER (WHERE passed IS TRUE)::int AS passed,coalesce(jsonb_agg(name) FILTER(WHERE passed IS DISTINCT FROM true),'[]'::jsonb) AS failures FROM checks;
