'use strict';
const {ROUTES,LEGACY_ROUTE_PATTERN}=require('./health-telemetry');
function shouldAlert(slow,critical){return Number(slow)>=3||Number(critical)>=1;}
function backupApplies(active){return Number(active)>0;}
function backupCoverageStatus({active,total,valid,compatible,missing,failures,cronOverdue}){
 if(!backupApplies(active))return 'not_applicable';
 if(Number(failures)>0||Number(valid)<Number(total))return 'critical';
 if(Number(total||0)===0)return 'unknown';
 if(Number(compatible||0)===0||Number(missing)>0||cronOverdue===true)return 'warning';
 return 'operational';
}
function level(ms){const n=Number(ms);if(ms===null||!Number.isFinite(n)||n<0)return 'Sin medición';return n<=500?'Excelente':n<=1500?'Normal':n<=3000?'Lenta':n<=10000?'Muy lenta':'Crítica';}
function recommendation(route){if(route==='Sin atribuir')return 'Reproducir la operación y comprobar su ruta y conexión; no hay causa confirmada.';if(route==='/api/auth/me'||route==='/api/auth/login')return 'Revisar tiempos de sesión y conexión a Neon antes de cambiar autenticación.';if(route.includes('/health')||route.includes('/technical'))return 'Comparar consultas del diagnóstico, evitar recargas simultáneas y revisar tiempos de Neon.';if(route.includes('/notification'))return 'Revisar paginación, índices y frecuencia de actualización de avisos.';return 'Comparar varias mediciones, conexión del dispositivo y consulta del servidor antes de corregir.';}
async function routeSummary(sql){
 const allow=JSON.stringify(ROUTES);
 const rows=await sql`WITH samples AS (SELECT duration_ms,category,
 CASE WHEN route IN (SELECT jsonb_array_elements_text(${allow}::jsonb)) THEN route WHEN route IN ('/','/app.bundle.html') AND substring(message FROM ${LEGACY_ROUTE_PATTERN}) IN (SELECT jsonb_array_elements_text(${allow}::jsonb)) THEN substring(message FROM ${LEGACY_ROUTE_PATTERN}) ELSE 'Sin atribuir' END AS safe_route
 FROM app_health_events WHERE created_at>now()-interval '24 hours' AND category IN ('api_request','api_slow') AND duration_ms IS NOT NULL)
 SELECT safe_route AS route,count(*)::int AS samples,count(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,count(*) FILTER(WHERE category='api_slow' AND duration_ms>10000)::int AS critical,round(avg(duration_ms))::int AS average,round((percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms))::numeric)::int AS p95,max(duration_ms)::int AS maximum
 FROM samples GROUP BY safe_route ORDER BY critical DESC,slow DESC,p95 DESC LIMIT 8`;
 return rows.map(r=>({...r,level:level(r.p95),recommendation:recommendation(r.route)}));
}
module.exports={shouldAlert,backupApplies,backupCoverageStatus,level,recommendation,routeSummary};
