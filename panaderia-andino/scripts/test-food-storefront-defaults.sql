-- Isolated QA only. All synthetic records are rolled back.
DO $qa$
DECLARE bid uuid:=gen_random_uuid(); pid uuid:=gen_random_uuid(); mods jsonb:='["dashboard","products","delivery","sales","inventory","cash"]'; industry text; expected text; result jsonb; checks int:=0;
BEGIN
 BEGIN
 INSERT INTO public.businesses(id,name,slug) VALUES(bid,'QA automatic food storefront','qa-food-'||bid);
 INSERT INTO public.app_licenses(business_id,license_code,plan,status,expires_at,user_limit,modules,is_trial) VALUES(bid,'qa-food-'||bid,'basic','active',CURRENT_DATE+15,10,mods,false);
 INSERT INTO public.app_products(id,business_id,name,category,sale_price,stock_mode) VALUES(pid,bid,'QA food','Café',10000,'unlimited');
 INSERT INTO public.app_catalog_permissions(business_id,enabled) VALUES(bid,true) ON CONFLICT(business_id) DO UPDATE SET enabled=true;
 INSERT INTO public.app_business_config(business_id,industry_key,modules,catalog_orders_enabled,catalog_slug,catalog_product_ids,catalog_profile)
 VALUES(bid,'restaurantes',mods,true,'qa-food-'||bid,jsonb_build_array(pid),'{"salesMode":"orders"}')
 ON CONFLICT(business_id) DO UPDATE SET industry_key=excluded.industry_key,modules=excluded.modules,catalog_orders_enabled=true,catalog_slug=excluded.catalog_slug,catalog_product_ids=excluded.catalog_product_ids,catalog_profile=excluded.catalog_profile;
 FOR industry,expected IN SELECT * FROM (VALUES('restaurantes','restaurant'),('cafeterias_bares','cafe'),('panaderias','bakery')) AS pairs(i,t) LOOP
  UPDATE public.app_business_config SET industry_key=industry WHERE business_id=bid;
  result:=public.app_catalog_public_profile('qa-food-'||bid,'Mattsystem','data',false);
  IF result#>>'{business,template}' IS DISTINCT FROM expected OR result->>'acceptingOrders' IS DISTINCT FROM 'true' OR jsonb_array_length(result->'products')<>1 THEN RAISE EXCEPTION 'Food storefront mismatch: %',industry; END IF;
  checks:=checks+1;
 END LOOP;
 -- The new-business selector and schema intentionally retired these two keys.
 FOR industry IN SELECT * FROM (VALUES('carnicerias_pollerias'),('fruterias_verdulerias')) AS excluded(i) LOOP
  BEGIN
   UPDATE public.app_business_config SET industry_key=industry WHERE business_id=bid;
   RAISE EXCEPTION 'Retired industry was unexpectedly accepted: %',industry;
  EXCEPTION WHEN check_violation THEN checks:=checks+1; END;
 END LOOP;
 UPDATE public.app_business_config SET catalog_profile='{"salesMode":"orders","template":"general"}' WHERE business_id=bid;
 result:=public.app_catalog_public_profile('qa-food-'||bid,'Mattsystem','data',false);
 IF result#>>'{business,template}' IS DISTINCT FROM 'general' THEN RAISE EXCEPTION 'Saved template overwritten'; END IF; checks:=checks+1;
 UPDATE public.app_catalog_permissions SET enabled=false WHERE business_id=bid;
 IF public.app_catalog_public_profile('qa-food-'||bid,'Mattsystem','data',false) IS NOT NULL THEN RAISE EXCEPTION 'Disabled storefront visible'; END IF; checks:=checks+1;
 RAISE EXCEPTION USING ERRCODE='PQA01',MESSAGE='Rollback synthetic fixtures';
 EXCEPTION WHEN SQLSTATE 'PQA01' THEN NULL;
 END;
 IF checks<>7 THEN RAISE EXCEPTION 'Expected seven checks'; END IF;
 PERFORM set_config('qa.food_design_checks',checks::text,true);
END $qa$;
SELECT current_setting('qa.food_design_checks')::int AS passed,(SELECT count(*) FROM public.businesses WHERE slug LIKE 'qa-food-%') AS remaining;
