'use strict';
// This catalog is an allowlist of read-only diagnostic queries, not a shell or SQL interpreter.
const {ROUTES,LEGACY_ROUTE_PATTERN}=require('./health-telemetry');
const CATALOG=Object.freeze([
 {id:'diagnosticar',label:'Diagnóstico general',description:'Conexión, rol, contexto firmado y rendimiento registrado en 24 horas.'},
 {id:'verificar-db',label:'Verificar base de datos',description:'Rol de aplicación, contexto firmado y migraciones registradas.'},
 {id:'diagnosticar-rendimiento',label:'Diagnosticar rendimiento',description:'Eventos, errores, solicitudes de 5 segundos o más, promedio y p95. No modifica índices ni datos.'},
 {id:'verificar-seguridad',label:'Verificar seguridad',description:'Contexto firmado, rol, cuentas bloqueadas y RLS de cuatro tablas. No sustituye una auditoría de seguridad.'},
 {id:'verificar-respaldos',label:'Verificar respaldos',description:'Cobertura, checksum y última ejecución del respaldo diario. No crea ni restaura copias.'},
 {id:'diagnosticar-rutas',label:'Rendimiento por operación',description:'Hasta 12 rutas autorizadas de las últimas 24 horas; latencia, errores y solicitudes lentas.'},
 {id:'diagnosticar-errores',label:'Clasificar errores',description:'Clasificación agregada de errores en 24 horas, sin mensajes privados ni diagnóstico causal automático.'},
 {id:'comparar-rendimiento',label:'Comparar rendimiento',description:'Compara dos ventanas consecutivas de 24 horas; indica si faltan muestras.'},
 {id:'inspeccionar-neon',label:'Inspección de Neon',description:'Estadísticas agregadas de almacenamiento, sesiones visibles, bloqueos e índices; sin SQL privado.'},
 {id:'detectar-riesgos',label:'Señales preventivas',description:'Telemetría y estado del último respaldo programado, sin escanear contenidos de copias.'},
 {id:'consultar-version',label:'Consultar versión',description:'Commit de esta ejecución y última versión publicada registrada en el catálogo local; no consulta GitHub.'}
].map(Object.freeze));
const ids=new Set(CATALOG.map(c=>c.id));
function parseCommand(input){
 return input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===1&&Object.hasOwn(input,'command')&&typeof input.command==='string'&&ids.has(input.command)?input.command:null;
}
const count=v=>v===null||v===undefined||v===''?null:Number.isSafeInteger(Number(v))&&Number(v)>=0?Number(v):null;
const decimal=v=>v===null||v===undefined||v===''?null:Number.isFinite(Number(v))&&Number(v)>=0?Math.round(Number(v)*10)/10:null;
const when=v=>v!=null&&Number.isFinite(Date.parse(String(v)))?new Date(v).toISOString():null;
const flag=v=>typeof v==='boolean'?v:null;
const field=(label,value,unit='')=>({label,value,unit});
const group=(title,rows,review=false)=>({title,rows,review});
const safeVersion=v=>typeof v==='string'&&/^[0-9A-Za-z._+-]{1,60}$/.test(v)?v:null;
function requiredRow(rows){if(!Array.isArray(rows)||!rows[0])throw Error('No verified result');return rows[0];}

async function database(sql){
 const row=requiredRow(await sql`SELECT public.app_context_is_valid() AS signed_context,
    current_user='mattsystem_app' AS application_role,
    (SELECT COUNT(*)::int FROM public.schema_migrations) AS migrations,
    (SELECT MAX(applied_at) FROM public.schema_migrations) AS last_migration`);
 return group('Base de datos',[field('Consulta SQL disponible',true),field('Contexto firmado válido',flag(row.signed_context)),field('Rol de aplicación correcto',flag(row.application_role)),field('Migraciones registradas',count(row.migrations)),field('Última migración (UTC)',when(row.last_migration))],row.signed_context!==true||row.application_role!==true||!(count(row.migrations)>0));
}
async function performance(sql){
 const row=requiredRow(await sql`SELECT COUNT(*)::int AS events,
   COUNT(*) FILTER(WHERE (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors,
   COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,
   COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error'))::int AS samples,
   AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error')) AS average_ms,
   percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error') AND duration_ms IS NOT NULL) AS p95_ms
   FROM public.app_health_events WHERE created_at>NOW()-INTERVAL '24 hours'`);
 return group('Rendimiento · últimas 24 horas',[field('Eventos registrados',count(row.events)),field('Errores registrados',count(row.errors)),field('Solicitudes lentas (≥ 5 s)',count(row.slow)),field('Muestras de latencia',count(row.samples)),field('Latencia promedio',decimal(row.average_ms),'ms'),field('Latencia p95',decimal(row.p95_ms),'ms')],count(row.errors)!==0||count(row.slow)!==0||!(count(row.samples)>0));
}
async function security(sql){
 const row=requiredRow(await sql`SELECT public.app_context_is_valid() AS signed_context,
   current_user='mattsystem_app' AS application_role,
   (SELECT COUNT(*)::int FROM public.app_login_attempts WHERE locked_until>NOW()) AS locked,
   (SELECT COUNT(*)::int FROM public.app_login_attempts WHERE updated_at>NOW()-INTERVAL '24 hours' AND failures>0) AS recent_failures,
   (SELECT COUNT(*)::int FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname='public' AND c.relname IN ('businesses','app_users','app_state','app_business_backups') AND c.relrowsecurity) AS rls_tables`);
 return group('Controles de seguridad',[field('Contexto firmado válido',flag(row.signed_context)),field('Rol de aplicación correcto',flag(row.application_role)),field('Tablas con RLS habilitada (de 4)',count(row.rls_tables)),field('Cuentas bloqueadas',count(row.locked)),field('Cuentas con fallos en 24 h',count(row.recent_failures))],row.signed_context!==true||row.application_role!==true||count(row.rls_tables)!==4||count(row.locked)!==0||count(row.recent_failures)!==0);
}
async function backups(sql){
 const row=requiredRow(await sql`WITH eligible AS (
   SELECT b.id,b.created_at FROM public.businesses b WHERE b.active=TRUE AND NOT EXISTS(
     SELECT 1 FROM public.app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
 ), copies AS MATERIALIZED (
   SELECT business_id,created_at,checksum=encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'::text),'hex') AS valid FROM public.app_business_backups
 ), runs AS (
   SELECT created_at,status='completed' AS completed,CASE WHEN details->>'loggingFailed' ~ '^[0-9]{1,9}$' THEN (details->>'loggingFailed')::int END AS logging_failed
   FROM public.app_backup_log WHERE business_id IS NULL AND details->>'source'='daily_cron'
   UNION ALL
   SELECT captured_at,(metrics->'checks'->'backups'->>'failedToday')='0' AND COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')='0',
     CASE WHEN metrics->'checks'->'backups'->>'loggingFailed' ~ '^[0-9]{1,9}$' THEN (metrics->'checks'->'backups'->>'loggingFailed')::int
      WHEN metrics->'checks'->'backups'->>'createdToday'='0' AND metrics->'checks'->'backups'->>'failedToday'='0' THEN 0 END
   FROM public.app_health_snapshots WHERE metrics->>'source'='daily_backup_cron' AND metrics->'checks'->'backups'->>'failedToday' ~ '^[0-9]+$'
     AND ((metrics->'checks'->'backups'->>'createdToday'='0' AND metrics->'checks'->'backups'->>'failedToday'='0') OR COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')<>'0')
 ), last_cron AS (SELECT * FROM runs ORDER BY created_at DESC LIMIT 1)
 SELECT (SELECT COUNT(*)::int FROM eligible) AS eligible,
   (SELECT COUNT(*)::int FROM copies) AS total,
   (SELECT COUNT(*)::int FROM copies WHERE valid IS TRUE) AS valid,
   (SELECT COUNT(*)::int FROM eligible e WHERE e.created_at<NOW()-INTERVAL '7 days' AND NOT EXISTS(
      SELECT 1 FROM copies c WHERE c.business_id=e.id AND c.valid IS TRUE AND c.created_at>=NOW()-INTERVAL '7 days')) AS missing,
   (SELECT MAX(created_at) FROM copies WHERE valid IS TRUE) AS latest_copy,
   (SELECT created_at FROM last_cron) AS last_cron,
   (SELECT completed FROM last_cron) AS cron_completed,
   (SELECT logging_failed FROM last_cron) AS logging_failed,
   (SELECT COUNT(*)::int FROM public.app_backup_log WHERE business_id IS NULL AND details->>'source'='daily_cron' AND created_at>NOW()-INTERVAL '30 hours' AND status<>'completed') AS failures_30h,
   (SELECT created_at>=NOW()-INTERVAL '30 hours' FROM last_cron) AS cron_recent`);
 const eligible=count(row.eligible),total=count(row.total),valid=count(row.valid),missing=count(row.missing);
 const review=eligible===null||total===null||valid===null||missing===null||total!==valid||missing!==0||row.cron_recent!==true||row.cron_completed!==true||count(row.logging_failed)!==0||count(row.failures_30h)!==0;
 return group('Respaldos internos y tarea programada',[
   field('Negocios activos elegibles',eligible),field('Cobertura individual',eligible===0?'No aplica':eligible===null?null:missing===0?'Sin negocios de más de 7 días sin copia válida':missing===null?null:'Requiere revisión'),
   field('Copias registradas',total),field('Copias con checksum válido',valid),field('Negocios de más de 7 días sin copia válida reciente',missing),
   field('Última copia válida (UTC)',when(row.latest_copy)),field('Última ejecución diaria (UTC)',when(row.last_cron)),field('Última ejecución completada',flag(row.cron_completed)),field('Ejecución dentro de 30 h',flag(row.cron_recent)),field('Fallos de ejecución (30 h)',count(row.failures_30h)),field('Fallos de registro de última ejecución',count(row.logging_failed)),field('Restauración de prueba','No verificada')
 ],review);
}
async function version(sql,env){
 const row=requiredRow(await sql`SELECT
  (SELECT version FROM public.app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) AS latest_version,
  (SELECT published_at FROM public.app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) AS latest_published,
  (SELECT COUNT(*)::int FROM public.app_releases WHERE status='published' AND artifact_content IS NOT NULL AND (artifact_sha256 IS NULL OR encode(public.digest(convert_to(artifact_content,'UTF8'),'sha256'),'hex')<>artifact_sha256)) AS invalid_artifacts`);
 const commit=/^[a-f0-9]{7,64}$/i.test(env.VERCEL_GIT_COMMIT_SHA||'')?env.VERCEL_GIT_COMMIT_SHA:null;
 return group('Versión ejecutada y catálogo local',[field('Entorno',['production','preview','development','local'].includes(env.VERCEL_ENV)?env.VERCEL_ENV:null),field('Commit ejecutado',commit),field('Última versión publicada registrada',safeVersion(row.latest_version)),field('Fecha registrada (UTC)',when(row.latest_published)),field('Paquetes con checksum inválido',count(row.invalid_artifacts)),field('Disponibilidad de parches externos','No consultada')],!commit||!safeVersion(row.latest_version)||count(row.invalid_artifacts)!==0);
}

async function routePerformance(sql){
 const rows=await sql`WITH observed AS (
  SELECT CASE WHEN route IN (SELECT jsonb_array_elements_text(${JSON.stringify(ROUTES)}::jsonb)) THEN route
    WHEN route IN ('/','/app.bundle.html') THEN substring(message FROM ${LEGACY_ROUTE_PATTERN}) ELSE NULL END AS safe_route,category,duration_ms,message
  FROM public.app_health_events WHERE created_at>NOW()-INTERVAL '24 hours' AND category IN ('api_request','api_slow','api_error')
 ), grouped AS (
 SELECT safe_route,COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow'))::int AS samples,
 COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,
 COUNT(*) FILTER(WHERE category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red' AND message NOT LIKE '%signal is aborted without reason%')::int AS errors,
 AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow')) AS average_ms,percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow')) AS p95_ms
 FROM (SELECT CASE WHEN safe_route IN (SELECT jsonb_array_elements_text(${JSON.stringify(ROUTES)}::jsonb)) THEN safe_route ELSE 'Sin atribuir' END AS safe_route,category,duration_ms,message FROM observed) safe GROUP BY safe_route
 ) SELECT * FROM grouped ORDER BY slow DESC,errors DESC,p95_ms DESC NULLS LAST,safe_route LIMIT 12`;
 const safe=rows.filter(r=>ROUTES.includes(r.safe_route)||r.safe_route==='Sin atribuir').slice(0,12);
 const groups=safe.map(r=>group(r.safe_route,[field('Muestras',count(r.samples)),field('Lentas (≥5 s)',count(r.slow)),field('Errores',count(r.errors)),field('Promedio',decimal(r.average_ms),'ms'),field('p95',decimal(r.p95_ms),'ms')],count(r.errors)!==0||count(r.slow)!==0||!(count(r.samples)>0)));
 if(!groups.length)groups.push(group('Rendimiento por operación',[field('Muestras identificadas',null),field('Resultado','Sin rutas verificables; no significa ausencia de fallos')],true));
 return groups;
}
async function neonInspection(sql){
 const r=requiredRow(await sql`SELECT pg_database_size(current_database())::bigint AS bytes,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid()) AS connections,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state='active') AS active,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND state IS NULL) AS hidden_states,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND wait_event_type='Lock') AS lock_waits,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_indexes WHERE schemaname='public') AS indexes,
  (SELECT COUNT(*)::int FROM pg_catalog.pg_index i JOIN pg_catalog.pg_class c ON c.oid=i.indrelid JOIN pg_catalog.pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT i.indisvalid) AS invalid_indexes,
  EXISTS(SELECT 1 FROM pg_catalog.pg_extension WHERE extname='pg_stat_statements') AS statements_installed`);
 const hidden=count(r.hidden_states),partial=hidden===null||hidden>0;
 return group('Neon · estadísticas de PostgreSQL',[field('Almacenamiento de base',count(r.bytes),'bytes'),field('Otras sesiones visibles',count(r.connections)),field('Sesiones activas observables',count(r.active)),field('Sesiones sin estado visible',hidden),field('Esperas de bloqueo observables',count(r.lock_waits)),field('Índices públicos',count(r.indexes)),field('Índices inválidos',count(r.invalid_indexes)),field('pg_stat_statements instalado',flag(r.statements_installed)),field('Alcance','Instantánea según permisos; no mide conexiones máximas, cuota, consultas privadas ni utilidad de índices')],partial||count(r.bytes)===null||count(r.lock_waits)!==0||count(r.invalid_indexes)!==0);
}
async function preventive(sql){
 const perf=await performance(sql);
 const r=requiredRow(await sql`WITH runs AS (
   SELECT created_at,status='completed' AS completed,CASE WHEN details->>'loggingFailed' ~ '^[0-9]{1,9}$' THEN (details->>'loggingFailed')::int END AS logging_failed
   FROM public.app_backup_log WHERE business_id IS NULL AND details->>'source'='daily_cron'
   UNION ALL
   SELECT captured_at,(metrics->'checks'->'backups'->>'failedToday')='0' AND COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')='0',
     CASE WHEN metrics->'checks'->'backups'->>'loggingFailed' ~ '^[0-9]{1,9}$' THEN (metrics->'checks'->'backups'->>'loggingFailed')::int
      WHEN metrics->'checks'->'backups'->>'createdToday'='0' AND metrics->'checks'->'backups'->>'failedToday'='0' THEN 0 END
   FROM public.app_health_snapshots WHERE metrics->>'source'='daily_backup_cron' AND metrics->'checks'->'backups'->>'failedToday' ~ '^[0-9]+$'
     AND ((metrics->'checks'->'backups'->>'createdToday'='0' AND metrics->'checks'->'backups'->>'failedToday'='0') OR COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')<>'0')
 ), last_cron AS (SELECT * FROM runs ORDER BY created_at DESC LIMIT 1)
 SELECT (SELECT completed FROM last_cron) AS completed,
  (SELECT created_at FROM last_cron) AS last_run,
  (SELECT COUNT(*)::int FROM runs WHERE created_at>NOW()-INTERVAL '30 hours' AND completed=FALSE) AS failures,
  EXISTS(SELECT 1 FROM runs WHERE completed=TRUE AND created_at>NOW()-INTERVAL '30 hours') AS recent_success`);
 return [perf,group('Prevención · respaldo programado',[field('Última ejecución',when(r.last_run)),field('Última ejecución completada',flag(r.completed)),field('Éxito en últimas 30 h',flag(r.recent_success)),field('Fallos en 30 h',count(r.failures)),field('Integridad y restauración','No comprobadas en esta consulta rápida')],r.completed!==true||r.recent_success!==true||count(r.failures)!==0)];
}

async function errorBreakdown(sql){
 const r=requiredRow(await sql`WITH classified AS (
 SELECT CASE WHEN message LIKE '%signal is aborted without reason%' THEN 'abort'
 WHEN category='js_error' THEN 'js'
 WHEN category='promise_rejection' THEN 'promise'
 WHEN message ~ 'respondió HTTP 5[0-9]{2}' THEN 'http'
 WHEN message ~* 'fallo de red|failed to fetch|networkerror|load failed' THEN 'network'
 WHEN message LIKE '%respuesta no válida%' THEN 'invalid'
 ELSE 'other' END AS kind
 FROM public.app_health_events WHERE created_at>NOW()-INTERVAL '24 hours' AND category IN ('api_error','js_error','promise_rejection'))
 SELECT COUNT(*) FILTER(WHERE kind<>'abort')::int AS total,
 COUNT(*) FILTER(WHERE kind='http')::int AS http,
 COUNT(*) FILTER(WHERE kind='network')::int AS network,
 COUNT(*) FILTER(WHERE kind='invalid')::int AS invalid,
 COUNT(*) FILTER(WHERE kind='js')::int AS js,
 COUNT(*) FILTER(WHERE kind='promise')::int AS promise,
 COUNT(*) FILTER(WHERE kind='other')::int AS other,
 COUNT(*) FILTER(WHERE kind='abort')::int AS abort FROM classified`);
 return group('Errores registrados · 24 horas',[field('Total (sin abortos conocidos)',count(r.total)),field('HTTP 5xx',count(r.http)),field('Red o conexión',count(r.network)),field('Respuesta no válida',count(r.invalid)),field('JavaScript',count(r.js)),field('Promesas rechazadas',count(r.promise)),field('Sin clasificar',count(r.other)),field('Abortos excluidos',count(r.abort)),field('Alcance','Clasificación del síntoma registrado; no confirma la causa ni modifica datos')],count(r.total)!==0);
}
async function compareWindows(sql){
 const rows=await sql`WITH observations AS (
 SELECT CASE WHEN created_at>NOW()-INTERVAL '24 hours' THEN 0 ELSE 1 END AS window_id,category,duration_ms,message
 FROM public.app_health_events WHERE created_at>NOW()-INTERVAL '48 hours' AND created_at<=NOW()
 ) SELECT window_id,COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow'))::int AS samples,
 AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow')) AS average_ms,
 percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow')) AS p95_ms,
 COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,
 COUNT(*) FILTER(WHERE category IN ('api_error','js_error','promise_rejection') AND message NOT LIKE '%signal is aborted without reason%')::int AS errors
 FROM observations GROUP BY window_id`;
 const current=rows.find(r=>Number(r.window_id)===0)||{},previous=rows.find(r=>Number(r.window_id)===1)||{};
 const complete=count(current.samples)>=10&&count(previous.samples)>=10&&decimal(previous.p95_ms)>0&&decimal(current.p95_ms)!==null;
 const show=(title,r)=>group(title,[field('Muestras de latencia',count(r.samples)??0),field('Promedio',decimal(r.average_ms),'ms'),field('p95',decimal(r.p95_ms),'ms'),field('Solicitudes lentas',count(r.slow)??0),field('Errores registrados',count(r.errors)??0)],!(count(r.samples)>=10));
 return [show('Últimas 24 horas',current),show('24 horas anteriores',previous),group('Comparación observacional',[field('Variación p95',complete?Math.round((decimal(current.p95_ms)/decimal(previous.p95_ms)-1)*1000)/10:null,'%'),field('Interpretación',complete?'Muestras suficientes para comparar; no atribuye el cambio a una actualización':'Muestras insuficientes para comparar (mínimo 10 por ventana y p95 anterior positivo)')],!complete)];
}
async function execute(sql,command,env={}){
 if(!ids.has(command))throw TypeError('Unsupported command');
 let groups;
 switch(command){
  case 'diagnosticar':groups=[await database(sql),await performance(sql)];break;
  case 'verificar-db':groups=[await database(sql)];break;
  case 'diagnosticar-rendimiento':groups=[await performance(sql)];break;
  case 'verificar-seguridad':groups=[await security(sql)];break;
  case 'verificar-respaldos':groups=[await backups(sql)];break;
  case 'diagnosticar-rutas':groups=await routePerformance(sql);break;
  case 'diagnosticar-errores':groups=[await errorBreakdown(sql)];break;
  case 'comparar-rendimiento':groups=await compareWindows(sql);break;
  case 'inspeccionar-neon':groups=[await neonInspection(sql)];break;
  case 'detectar-riesgos':groups=await preventive(sql);break;
  case 'consultar-version':groups=[await version(sql,env)];break;
 }
 return {command,outcome:groups.some(g=>g.review)?'review':'completed',groups,capturedAt:new Date().toISOString(),scope:'Consultas de diagnóstico limitadas; no se modificaron datos operativos ni se certificó la recuperación.'};
}
async function record(sql,actorId,command,outcome,durationMs,report=null){
 if(!ids.has(command)||!['completed','review','failed'].includes(outcome))throw TypeError('Invalid audit entry');
 const details={command,outcome,durationMs:Math.max(0,Math.min(3600000,Math.round(durationMs))),...(report?{report}:{})};
 const rows=await sql`INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   VALUES(NULL,${actorId},'technical.command_executed','technical_command',${command},${JSON.stringify(details)}::jsonb) RETURNING id`;
 return Array.isArray(rows)&&rows.length===1;
}
async function history(sql){
 const rows=await sql`SELECT l.created_at,l.details->>'command' AS command,l.details->>'outcome' AS outcome,l.details->>'durationMs' AS duration_ms
  FROM public.app_audit_logs l WHERE l.action='technical.command_executed' AND l.entity_type='technical_command'
  ORDER BY l.created_at DESC LIMIT 30`;
 return rows.filter(r=>ids.has(r.command)&&['completed','review','failed'].includes(r.outcome)).map(r=>({command:r.command,outcome:r.outcome,durationMs:count(r.duration_ms),createdAt:when(r.created_at)}));
}
module.exports={CATALOG,parseCommand,execute,record,history};
