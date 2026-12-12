-- Extend only the template allowlist; preserve all other profile validation and existing catalog settings.
CREATE OR REPLACE FUNCTION public.app_catalog_profile_valid(p jsonb,primary_phone text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog,public AS $f$
DECLARE key text; lim int; item jsonb; seen text[]:=ARRAY[]::text[]; num text;
BEGIN
 IF jsonb_typeof(p) IS DISTINCT FROM 'object' OR octet_length(p::text)>160000 OR octet_length((p-'ordering')::text)>12000 THEN RETURN false; END IF;
 IF (p-ARRAY['headline','description','hours','address','city','deliveryInfo','instagram','color','latitude','longitude','contacts','mapUrl','sections','template','layout','salesMode','showPrices','showStock','about','branchesInfo','faq','schedule','appearance','ordering'])<>'{}'::jsonb THEN RETURN false; END IF;
 FOR key,lim IN SELECT * FROM (VALUES ('headline',100),('description',400),('hours',180),('address',200),('city',100),('deliveryInfo',300),('instagram',30),('color',7)) AS limits(k,n) LOOP
  IF jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR char_length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]' THEN RETURN false; END IF;
 END LOOP;
 IF (p->>'instagram') !~ '^([A-Za-z0-9_.]{1,30})?$' OR (p->>'color') !~ '^(#[0-9A-Fa-f]{6})?$' THEN RETURN false; END IF;
 IF (p->'latitude')='null'::jsonb AND (p->'longitude')='null'::jsonb THEN NULL;
 ELSIF jsonb_typeof(p->'latitude')='number' AND jsonb_typeof(p->'longitude')='number' THEN
  IF (p->>'latitude')::numeric NOT BETWEEN -90 AND 90 OR (p->>'longitude')::numeric NOT BETWEEN -180 AND 180 THEN RETURN false; END IF;
 ELSE RETURN false; END IF;
 IF jsonb_typeof(p->'contacts') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
 IF jsonb_array_length(p->'contacts')>4 OR (jsonb_array_length(p->'contacts')>0 AND coalesce(primary_phone,'')='') THEN RETURN false; END IF;
 FOR item IN SELECT value FROM jsonb_array_elements(p->'contacts') LOOP
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['label','number'])<>'{}'::jsonb OR jsonb_typeof(item->'label') IS DISTINCT FROM 'string' OR jsonb_typeof(item->'number') IS DISTINCT FROM 'string' THEN RETURN false; END IF;
  num:=item->>'number';
  IF char_length(btrim(item->>'label')) NOT BETWEEN 1 AND 40 OR (item->>'label') ~ '[[:cntrl:]]' OR num !~ '^[1-9][0-9]{7,14}$' OR num=primary_phone OR num=ANY(seen) THEN RETURN false; END IF;
  seen:=array_append(seen,num);
 END LOOP;
 IF p ? 'mapUrl' THEN
  IF jsonb_typeof(p->'mapUrl') IS DISTINCT FROM 'string' OR length(p->>'mapUrl')>1500 OR (p->>'mapUrl') ~ '[[:space:][:cntrl:]]' OR position(chr(92) in p->>'mapUrl')>0 THEN RETURN false; END IF;
  IF p->>'mapUrl'<>'' AND (p->>'mapUrl') !~* $map$^https://(?:(?:www\.)?google\.com(?:\.py)?/maps(?:[/?#]|$)|maps\.google\.com(?:\.py)?(?:/maps(?:[/?#]|$)|/?[?#]|/?$)|maps\.app\.goo\.gl/[A-Za-z0-9_-]+(?:[?#]|$)|goo\.gl/maps/[A-Za-z0-9_-]+(?:[?#]|$))$map$ THEN RETURN false; END IF;
 END IF;
 IF p ? 'sections' THEN
  IF jsonb_typeof(p->'sections') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(p->'sections')>12 OR NOT (p->'sections' ? 'products') THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(p->'sections') v WHERE jsonb_typeof(v) IS DISTINCT FROM 'string' OR v#>>'{}' NOT IN ('home','products','offers','about','hours','location','branches','contact','payment','delivery','social','faq')) THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT v) FROM jsonb_array_elements(p->'sections') v)<>jsonb_array_length(p->'sections') THEN RETURN false; END IF;
 END IF;
 IF p ? 'template' AND (jsonb_typeof(p->'template') IS DISTINCT FROM 'string' OR p->>'template' NOT IN ('general','restaurant','cafe','bakery','market','fashion','hardware','technology','butcher','fresh','pharmacy','distribution','workshop','salon','aesthetics','repair','services','custom','minimarket','grocery','retail')) THEN RETURN false; END IF;
 IF p ? 'layout' AND (jsonb_typeof(p->'layout') IS DISTINCT FROM 'string' OR p->>'layout' NOT IN ('grid','list')) THEN RETURN false; END IF;
 IF p ? 'salesMode' AND (jsonb_typeof(p->'salesMode') IS DISTINCT FROM 'string' OR p->>'salesMode' NOT IN ('orders','whatsapp','browse') OR (p->>'salesMode'='whatsapp' AND coalesce(primary_phone,'')='')) THEN RETURN false; END IF;
 FOR key IN SELECT unnest(ARRAY['showPrices','showStock']) LOOP
  IF p ? key AND jsonb_typeof(p->key) IS DISTINCT FROM 'boolean' THEN RETURN false; END IF;
 END LOOP;
 FOR key,lim IN SELECT * FROM (VALUES ('about',600),('branchesInfo',600),('faq',800)) AS limits(k,n) LOOP
  IF p ? key AND (jsonb_typeof(p->key) IS DISTINCT FROM 'string' OR length(p->>key)>lim OR (p->>key) ~ '[[:cntrl:]]') THEN RETURN false; END IF;
 END LOOP;
 IF p ? 'appearance' THEN
  item:=p->'appearance';
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['style','font','buttons','photos','density','background'])<>'{}'::jsonb THEN RETURN false; END IF;
  IF item ? 'style' AND (jsonb_typeof(item->'style') IS DISTINCT FROM 'string' OR item->>'style' NOT IN ('classic','minimal','elegant','modern','commercial')) THEN RETURN false; END IF;
  IF item ? 'font' AND (jsonb_typeof(item->'font') IS DISTINCT FROM 'string' OR item->>'font' NOT IN ('system','serif','rounded')) THEN RETURN false; END IF;
  IF item ? 'buttons' AND (jsonb_typeof(item->'buttons') IS DISTINCT FROM 'string' OR item->>'buttons' NOT IN ('default','square','pill')) THEN RETURN false; END IF;
  IF item ? 'photos' AND (jsonb_typeof(item->'photos') IS DISTINCT FROM 'string' OR item->>'photos' NOT IN ('default','square','wide','portrait')) THEN RETURN false; END IF;
  IF item ? 'density' AND (jsonb_typeof(item->'density') IS DISTINCT FROM 'string' OR item->>'density' NOT IN ('default','compact','comfortable')) THEN RETURN false; END IF;
  IF item ? 'background' AND (jsonb_typeof(item->'background') IS DISTINCT FROM 'string' OR item->>'background' !~ '^(#[0-9A-Fa-f]{6})?$') THEN RETURN false; END IF;
 END IF;
 IF p ? 'ordering' THEN
  item:=p->'ordering';
  IF jsonb_typeof(item) IS DISTINCT FROM 'object' OR (item-ARRAY['mode','featuredFirst','products','categories'])<>'{}'::jsonb THEN RETURN false; END IF;
  IF jsonb_typeof(item->'mode') IS DISTINCT FROM 'string' OR item->>'mode' NOT IN ('default','custom') OR jsonb_typeof(item->'featuredFirst') IS DISTINCT FROM 'boolean' OR jsonb_typeof(item->'products') IS DISTINCT FROM 'array' OR jsonb_typeof(item->'categories') IS DISTINCT FROM 'array' THEN RETURN false; END IF;
  IF jsonb_array_length(item->'products')>500 OR jsonb_array_length(item->'categories')>500 THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(item->'products') AS x(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR value#>>'{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$') THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(item->'categories') AS x(value) WHERE jsonb_typeof(value) IS DISTINCT FROM 'string' OR length(value#>>'{}')>60 OR value#>>'{}'<>btrim(value#>>'{}') OR value#>>'{}' ~ '[[:cntrl:]]') THEN RETURN false; END IF;
  IF (SELECT count(DISTINCT value) FROM jsonb_array_elements(item->'products') AS x(value))<>jsonb_array_length(item->'products') OR (SELECT count(DISTINCT value) FROM jsonb_array_elements(item->'categories') AS x(value))<>jsonb_array_length(item->'categories') THEN RETURN false; END IF;
 END IF;
 IF p ? 'schedule' AND public.app_catalog_schedule_valid(p->'schedule') IS NOT TRUE THEN RETURN false; END IF;
 RETURN true;
END $f$;
INSERT INTO public.schema_migrations(version) VALUES('145_catalog_industry_templates') ON CONFLICT DO NOTHING;
