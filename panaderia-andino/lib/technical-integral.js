'use strict';
const reports=require('./technical-reports'),commands=require('./technical-commands'),repairs=require('./technical-repair');
const FORMATS=Object.freeze({executive:'Ejecutivo',integral:'Técnico integral',incidents:'Incidencias',maintenance:'Mantenimiento',updates:'Actualizaciones',security:'Seguridad',recovery:'Recuperación',weekly:'Semanal'});
const {ROUTES,LEGACY_ROUTE_PATTERN}=require('./health-telemetry');
const ACTIONS=Object.freeze({
 database:{label:'Conexión o consulta de base de datos',steps:'Comprobar conexión, rol y contexto. Revisar la consulta en QA y probar la optimización sin tocar datos reales.'},
 payload:{label:'Carga excesiva de información',steps:'Medir tamaño de respuesta y tiempo. Probar paginación, filtros y carga por demanda en QA.'},
 duplicate:{label:'Peticiones duplicadas',steps:'Reproducir la navegación y contar peticiones. Probar deduplicación sin repetir escrituras.'},
 provider:{label:'Infraestructura o despliegue',steps:'Consultar estado y logs del proveedor. Identificar versión activa y preparar una versión probada si corresponde.'},
 cache:{label:'Caché o recursos del navegador',steps:'Sin cambios pendientes, comparar versión y recursos en otra sesión. Probar actualización de caché en QA.'},
 network:{label:'Conexión del dispositivo',steps:'Comparar conexión, navegador y dispositivo autorizado; distinguir latencia local y del servidor.'},
 unknown:{label:'Origen no determinado',steps:'Identificar operación y reproducir en QA. No atribuir la causa sin evidencia.'}
});
const STATES=Object.freeze({diagnosed:'Diagnosticada',planned:'Solución propuesta',authorized:'Propuesta autorizada',closed:'Cerrada con verificación declarada',declared:'Aplicación declarada',review:'Evidencia insuficiente',observed:'Sin recurrencia en la muestra'});
const PRIORITIES=Object.freeze({low:'Baja',medium:'Media',high:'Alta',critical:'Crítica'});
const {row,group}=reports;
const n=v=>v==null||v===''?null:Number.isFinite(Number(v))&&Number(v)>=0?Number(v):null;
const round=v=>v==null?null:Math.round(v*10)/10;
const safeRoute=v=>ROUTES.includes(v)?v:null;
const date=v=>v!=null&&Number.isFinite(Date.parse(String(v)))?new Date(v).toISOString():null;
const valid=v=>reports.validId(v);
function parseReport(input){return input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===2&&input.action==='generate'&&Object.hasOwn(FORMATS,input.format)?input.format:null;}
function parseIncident(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!valid(input.id))return null;
 const keys=Object.keys(input).sort().join(',');
 if(['diagnose','diagnose-repair'].includes(input.action)&&keys==='action,id')return {action:input.action,id:input.id};
 const revision=input.revision;
 if(!Number.isSafeInteger(revision)||revision<1||revision>10000)return null;
 if(input.action==='plan'&&keys==='action,cause,id,revision'&&Object.hasOwn(ACTIONS,input.cause))return {action:'plan',id:input.id,revision,cause:input.cause};
 if(input.action==='priority'&&keys==='action,id,priority,revision'&&Object.hasOwn(PRIORITIES,input.priority))return {action:'priority',id:input.id,revision,priority:input.priority};
 if(['authorize','declare','close'].includes(input.action)&&keys==='action,confirmed,id,revision'&&input.confirmed===true)return {action:input.action,id:input.id,revision};
 if(input.action==='verify'&&keys==='action,id,revision')return {action:'verify',id:input.id,revision};
 return null;
}
const metrics=r=>({events:n(r?.events),errors:n(r?.errors),slow:n(r?.slow),samples:n(r?.samples),average:n(r?.average_ms),p95:n(r?.p95_ms)});
async function telemetry(sql,route=null,since=null){
 if(route!==null&&!safeRoute(route)||since!==null&&!date(since))throw TypeError('Invalid telemetry scope');
 const rows=await sql`SELECT COUNT(*)::int AS events,
 COUNT(*) FILTER(WHERE (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors,
 COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,
 COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error'))::int AS samples,
 AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error')) AS average_ms,
 percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error') AND duration_ms IS NOT NULL) AS p95_ms
 FROM public.app_health_events WHERE created_at>GREATEST(COALESCE(${since}::timestamptz,NOW()-INTERVAL '24 hours'),NOW()-INTERVAL '24 hours')
 AND (${route}::text IS NULL OR route=${route}::text OR (route IN ('/','/app.bundle.html') AND category IN ('api_request','api_slow','api_error') AND substring(message FROM ${LEGACY_ROUTE_PATTERN})=${route}::text))`;
 if(!rows[0])throw Error('Telemetry unavailable');return metrics(rows[0]);
}
async function comparison(sql,days){
 if(![1,7].includes(days))throw TypeError('Invalid comparison window');
 const rows=await sql`SELECT CASE WHEN created_at>NOW()-make_interval(days=>${days}::int) THEN 'current' ELSE 'previous' END AS period,
 COUNT(*)::int AS events,
 COUNT(*) FILTER(WHERE (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors,
 COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow,
 COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error'))::int AS samples,
 AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error')) AS average_ms,
 percentile_cont(0.95) WITHIN GROUP(ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error') AND duration_ms IS NOT NULL) AS p95_ms
 FROM public.app_health_events WHERE created_at>NOW()-make_interval(days=>${days*2}::int) GROUP BY 1`;
 const empty={events:0,errors:0,slow:0,samples:0,average:null,p95:null};
 return {current:rows.some(x=>x.period==='current')?metrics(rows.find(x=>x.period==='current')):empty,previous:rows.some(x=>x.period==='previous')?metrics(rows.find(x=>x.period==='previous')):empty};
}
function metricRows(m){return [row('Eventos registrados',m?.events),row('Errores registrados',m?.errors),row('Solicitudes lentas de 5 s o más',m?.slow),row('Muestras de latencia',m?.samples),row('Latencia media',round(m?.average),'ms'),row('Latencia p95',round(m?.p95),'ms')];}
function interpretation(m){
 if(!m||!m.samples)return 'Sin muestras suficientes para interpretar el rendimiento.';
 if(m.errors>0||m.slow>0)return 'Se observaron señales de demora o error. La telemetría del navegador no identifica por sí sola la causa.';
 return 'Sin errores o lentitud registrados en las muestras consultadas. No demuestra disponibilidad universal.';
}
function comparisonGroup(c,days){
 const enough=c?.current?.samples>=10&&c?.previous?.samples>=10&&c.current.p95!=null&&c.previous.p95!=null;
 return group('Comparación de ventanas iguales ('+days+' días)',[
 ...metricRows(c?.previous).map(x=>({...x,label:'Anterior · '+x.label})),...metricRows(c?.current).map(x=>({...x,label:'Actual · '+x.label})),
 row('Cambio p95',enough?round(c.current.p95-c.previous.p95):null,'ms'),
 row('Interpretación',enough?'Comparación descriptiva de ventanas no superpuestas.':'Sin comparación robusta: se requieren 10 muestras por ventana.'),
 row('Qué significa p95','El 95 % de las latencias registradas es igual o inferior a ese valor. Las muestras incluyen la red del usuario.'),row('Umbral de seguimiento','Solicitudes registradas de 5.000 ms o más. Una demora aislada no identifica por sí sola una falla.'),row('Fuente','Telemetría de navegador registrada en Neon; no es un monitor externo.')]);
}
async function recentSignals(sql,id=null){
 const rows=await sql`SELECT id,created_at,duration_ms,CASE WHEN route IN (SELECT jsonb_array_elements_text(${JSON.stringify(ROUTES)}::jsonb)) THEN route WHEN route IN ('/','/app.bundle.html') AND substring(message FROM ${LEGACY_ROUTE_PATTERN}) IN (SELECT jsonb_array_elements_text(${JSON.stringify(ROUTES)}::jsonb)) THEN substring(message FROM ${LEGACY_ROUTE_PATTERN}) ELSE NULL END AS safe_route
 FROM public.app_health_events WHERE category='api_slow' AND duration_ms>=5000 AND created_at>NOW()-INTERVAL '24 hours'
 AND (${id}::uuid IS NULL OR id=${id}::uuid) ORDER BY created_at DESC,id DESC LIMIT 30`;
 return rows.filter(r=>valid(r.id)).map(r=>({id:r.id,at:date(r.created_at),duration:n(r.duration_ms),route:safeRoute(r.safe_route)}));
}
async function latestIncidents(sql){
 const rows=await sql`SELECT incident FROM (SELECT DISTINCT ON(entity_id) entity_id,id,details->'incident' AS incident FROM public.app_audit_logs
 WHERE business_id IS NULL AND action='technical.incident_transition' AND entity_type='technical_incident' ORDER BY entity_id,id DESC) q ORDER BY id DESC LIMIT 30`;
 return rows.map(x=>x.incident).filter(x=>x&&valid(x.id)&&Object.hasOwn(STATES,x.state)&&Number.isSafeInteger(x.revision));
}

async function observations(sql){
 const rows=await sql`SELECT NOW() AS observed,kind,COUNT(*)::int AS total,MAX(created_at) AS last_seen,MAX(duration_ms) AS ms
 FROM (SELECT created_at,duration_ms,CASE
 WHEN category='js_error' THEN 'JavaScript'
 WHEN category='promise_rejection' THEN 'Operación interrumpida'
 WHEN category='api_error' THEN 'Error de API o red'
 WHEN route='/api/notifications' OR message LIKE '/api/notifications %' THEN 'Demora en notificaciones'
 WHEN route='/api/data' OR message LIKE '/api/data %' THEN 'Demora en datos del negocio'
 ELSE 'Otras solicitudes lentas' END AS kind
 FROM public.app_health_events WHERE created_at>NOW()-INTERVAL '24 hours'
 AND ((category='api_slow' AND duration_ms>=5000) OR ((category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%'))) AS recent
 GROUP BY kind ORDER BY last_seen DESC`;
 return {at:date(rows[0]?.observed||new Date()),items:rows.map(r=>({label:r.kind,count:Number(r.total),last:date(r.last_seen),ms:Number(r.ms)||0}))};
}
async function list(sql){return {observations:await observations(sql),signals:await recentSignals(sql),incidents:await latestIncidents(sql),repairSignals:await repairs.failures(sql),actions:Object.entries(ACTIONS).map(([id,a])=>({id,label:a.label,steps:a.steps})),formats:FORMATS,states:STATES};}
async function currentIncident(sql,id){
 const rows=await sql`SELECT details->'incident' AS incident FROM public.app_audit_logs WHERE business_id IS NULL AND action='technical.incident_transition' AND entity_type='technical_incident' AND entity_id=${id} ORDER BY id DESC LIMIT 1`;
 const i=rows[0]?.incident;return i?.id===id&&Number.isSafeInteger(i.revision)?i:null;
}
async function snapshot(sql,email){
 const rows=await sql`SELECT pg_database_size(current_database())::bigint AS bytes,
 (SELECT COUNT(*)::int FROM public.businesses WHERE active=TRUE) AS active_businesses,
 (SELECT COUNT(*)::int FROM public.app_licenses WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) AND plan='basic') AS basic,
 (SELECT COUNT(*)::int FROM public.app_licenses WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) AND plan='professional') AS professional,
 (SELECT COUNT(*)::int FROM public.app_licenses WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) AND plan='enterprise') AS enterprise,
 (SELECT COUNT(*)::int FROM public.app_licenses WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+7) AS expiring,
 (SELECT COUNT(*)::int FROM public.app_module_catalog WHERE active=TRUE AND implemented=TRUE) AS modules,
 (SELECT enabled FROM public.app_platform_settings WHERE setting_key='matt_ai') AS ai_enabled,
 (SELECT COUNT(*)::int FROM public.app_audit_logs WHERE action='assistant.question' AND created_at>=date_trunc('month',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS ai_questions,
 EXISTS(SELECT 1 FROM public.schema_migrations WHERE version='106_account_write_guard') AS account_migration,
 (SELECT COUNT(*)::int FROM pg_catalog.pg_policies WHERE schemaname='public' AND tablename='app_users' AND policyname LIKE 'ms_user_%_guard_v106' AND permissive='RESTRICTIVE') AS account_policies`;
 const r=rows[0];if(!r)throw Error('Snapshot unavailable');
 return [group('Infraestructura y recursos',[row('Almacenamiento de la base',n(r.bytes),'bytes'),row('Cuotas de Neon y Vercel','No consultadas al proveedor')]),
 group('Clientes y licencias',[row('Negocios activos',n(r.active_businesses)),row('Licencias activas Básico',n(r.basic)),row('Licencias activas Profesional',n(r.professional)),row('Licencias activas Empresa',n(r.enterprise)),row('Vencimientos en 7 días',n(r.expiring)),row('Módulos activos implementados',n(r.modules)),row('Pruebas funcionales autenticadas','No ejecutadas por este informe')]),
 group('MATT AI y alertas',[row('Asistente habilitado',typeof r.ai_enabled==='boolean'?r.ai_enabled:null),row('Preguntas registradas en el mes UTC',n(r.ai_questions)),row('Consumo monetario y tokens','No verificados con proveedor'),row('Correo administrativo configurado',typeof email?.configured==='boolean'?email.configured:null),row('Entrega de correo y monitor externo','No verificados')]),
 group('Protección de cuentas',[row('Migración 106 registrada',r.account_migration===true),row('Políticas restrictivas 106 (de 4)',n(r.account_policies)),row('Certificación de seguridad','No realizada')])];
}
function deployment(info){
 return group('Despliegue e infraestructura',[row('Dominio oficial','mattsystem.bbroot.com'),row('Despliegue activo comprobado',info?.activeVerified===true?true:null),row('Commit activo',/^[a-f0-9]{40}$/i.test(info?.active?.commit||'')?info.active.commit:null),row('Commit de ejecución',/^[a-f0-9]{40}$/i.test(info?.running?.commit||'')?info.running.commit:null),row('Historial de despliegues disponible',info?.historyAvailable===true?true:null),row('Logs externos y disponibilidad continua','No consultados')]);
}
async function generate({sql,format,actor,env,info,emailStatus,started=Date.now()}){
 if(!Object.hasOwn(FORMATS,format))throw TypeError('Unsupported format');
 const days=format==='weekly'?7:1;
 let c=null,signals=null,tracked=null,extras=null;
 const diagnostics={},needs={executive:['diagnosticar','verificar-respaldos','verificar-seguridad'],integral:['diagnosticar','verificar-seguridad','verificar-respaldos','consultar-version'],incidents:['diagnosticar-rendimiento'],maintenance:['diagnosticar','verificar-seguridad','verificar-respaldos'],updates:['consultar-version','verificar-db'],security:['verificar-seguridad'],recovery:['verificar-respaldos','verificar-db'],weekly:['diagnosticar','verificar-seguridad','verificar-respaldos','consultar-version']}[format];
 const hasIncidents=['executive','integral','incidents','maintenance','weekly'].includes(format),hasExtras=['executive','integral','updates','security','weekly'].includes(format),hasDeployment=['executive','integral','updates','weekly'].includes(format);
 try{c=await comparison(sql,days);}catch(_){}
 if(hasIncidents){try{signals=await recentSignals(sql);tracked=await latestIncidents(sql);}catch(_){}}
 if(hasExtras){try{extras=await snapshot(sql,emailStatus);}catch(_){}}
 for(const cmd of needs){try{diagnostics[cmd]=await commands.execute(sql,cmd,env);}catch(_){diagnostics[cmd]=null;}}
 const verified=needs.filter(k=>diagnostics[k]?.outcome==='completed').length;
 const incomplete=!c||!c.current.samples||verified!==needs.length||hasDeployment&&info?.activeVerified!==true||hasExtras&&!extras||hasIncidents&&(signals===null||tracked===null)||c.current.errors!==0||c.current.slow!==0;
 const sections=[group('Resumen ejecutivo',[row('Resultado',incomplete?'Requiere revisión o faltan evidencias':'Sin incidencias en controles realizados'),row('Controles sin advertencias',verified),row('Controles con advertencias',needs.filter(k=>diagnostics[k]?.outcome==='review').length),row('Controles no verificados',needs.filter(k=>!diagnostics[k]||!['completed','review'].includes(diagnostics[k].outcome)).length),row('Controles solicitados',needs.length),row('Lectura sencilla',interpretation(c?.current)),row('Alcance','Captura puntual. No certifica seguridad ni recuperación.')]),comparisonGroup(c,days),group('Comprobaciones por área',needs.map(k=>row(commands.CATALOG.find(x=>x.id===k)?.label||k,diagnostics[k]?.outcome==='completed'?'Correcta':diagnostics[k]?.outcome==='review'?'Requiere revisión':'No verificada')))];
 if(hasExtras)sections.push(...(extras||[group('Datos complementarios',[row('Recursos, licencias, AI y correo','No verificados')])]));
 if(hasDeployment)sections.push(deployment(info));
 sections.push(...reports.evidence(Object.values(diagnostics)));
 if(hasIncidents){
 sections.push(group('Solicitudes lentas (24 h, hasta 30 eventos)',signals===null?[row('Muestra','No verificada')]:signals.length?signals.slice(0,30).map(s=>row(s.route||'Operación no identificada',(s.at||'Fecha sin verificar')+' · '+s.duration+' ms · '+s.id)):[row('Muestra','Ningún evento registrado')]));
 sections.push(group('Seguimiento de incidencias',tracked===null?[row('Expedientes','No verificados')]:tracked.length?tracked.slice(0,30).map(i=>row(i.route||'Operación no identificada',(STATES[i.state]||'Sin verificar')+' · '+i.id+' · '+(ACTIONS[i.cause]?.label||'Origen no determinado')+' · Actualizado: '+(date(i.updatedAt)||'Sin verificar'))):[row('Expedientes','Ninguno registrado en la muestra')]));
 }
 const plan=[];
 const add=(priority,area,evidence,action,check)=>plan.push(row(priority+' · '+area,evidence+' Acción: '+action+' Verificación: '+check));
 if(c?.current?.errors>0)add('Alta','Errores de aplicación',c.current.errors+' errores registrados en la ventana.','Revisar la operación, reproducir en QA y corregir la causa.','Repetir el flujo sin error y contrastar los registros.');
 if(c?.current?.slow>0)add('Media','Solicitudes lentas',c.current.slow+' solicitudes de 5 s o más.','Identificar la ruta, separar red y servidor, revisar consultas y peticiones repetidas.','Comparar p95 y al menos 10 muestras posteriores; confirmar la función.');
 if(!c?.current?.samples)add('Media','Falta de telemetría','No hay muestras suficientes.','Comprobar el registro de eventos y ejecutar una prueba autorizada.','Obtener muestras y repetir el informe.');
 for(const k of needs){if(diagnostics[k]?.outcome==='completed')continue;
 const instructions={
 'diagnosticar':['Comprobar conexión, disponibilidad y rendimiento.','Confirmar los controles y revisar eventos recientes.'],
 'verificar-db':['Verificar conexión, rol, contexto firmado y migraciones. No cambiar credenciales.','Ejecutar la comprobación de base y una lectura controlada.'],
 'diagnosticar-rendimiento':['Consultar incidencias, identificar ruta y reproducir en QA.','Comparar latencias y verificar la operación.'],
 'verificar-seguridad':['Revisar las reglas de aislamiento y accesos con advertencias.','Comprobar permisos permitidos y denegados en QA.'],
 'verificar-respaldos':['Revisar cobertura, checksum, última ejecución y antigüedad. No restaurar producción.','Probar recuperación aislada y confirmar datos.'],
 'consultar-version':['Contrastar commit ejecutado, catálogo y despliegue activo.','Confirmar la versión exacta y revisar pruebas de la actualización.']
 }[k];
 add(k==='verificar-seguridad'||k==='verificar-respaldos'?'Alta':'Media',commands.CATALOG.find(x=>x.id===k)?.label||k,diagnostics[k]?.outcome==='review'?'Se registraron advertencias.':'Comprobación no disponible.',instructions[0],instructions[1]);}
 if(hasDeployment&&info?.activeVerified!==true)add('Media','Infraestructura','No se confirmó el despliegue activo.','Consultar el estado oficial y revisar la conexión con Vercel.','Contrastar commit y dominio sin exponer credenciales.');
 if(!plan.length)plan.push(row('Seguimiento','No surgieron acciones correctivas de los controles realizados. Mantener observación; no implica ausencia de fallas.'));
 sections.push(group('Plan de acción priorizado',plan),group('Criterios y alcance de las evidencias',[
 row('Comprobación correcta','La consulta autorizada devolvió el resultado esperado, dentro de su alcance.'),
 row('Requiere revisión','Hay una advertencia registrada o información que debe confirmarse.'),
 row('No verificada','No se obtuvo evidencia suficiente. No equivale a cero ni a un resultado aprobado.'),
 row('Verificación funcional','Las operaciones autenticadas de clientes, restauración integral y entrega de correo requieren pruebas independientes.'),
 row('Fuentes','Consultas autorizadas a Neon, contexto de la aplicación, eventos registrados y metadatos disponibles de Vercel.'),
 row('Responsabilidad','Diagnóstico y propuesta: técnico autorizado; intervención: responsable autorizado; verificación: técnico o administrador. No ejecutar cambios de producción desde este informe.')
 ]));
 return reports.create({type:format,outcome:incomplete?'review':'completed',operation:FORMATS[format],actor,started,env,sections,reason:'Informe técnico solicitado por el administrador.',scope:'Datos agregados, ventanas comparables y diagnósticos de solo lectura. No incluye datos personales de clientes ni certificación.',nextSteps:['Revisar controles sin confirmar e incidencias de mayor duración.','Comparar mediciones tras cualquier corrección; identificar causa antes de cambiar producción.','El técnico prepara y prueba cambios; publicación y restauración requieren autorización y procedimientos separados.','Confirmar pruebas funcionales, entrega de correo y recuperación por separado.']});
}
function verificationState(a){return a&&a.samples>=10&&a.errors===0&&a.slow===0&&a.p95!=null&&a.p95<5000?'observed':'review';}
function incidentReport(incident,actor,env,started){
 if(incident.source==='repair'){
  const verified=incident.repairAfter?.after==='ok'&&valid(incident.repairAfter.id);
  return reports.create({type:'incidents',outcome:incident.state==='closed'?'completed':'review',operation:'Seguimiento de reparación · '+(repairs.KINDS[incident.repairKind]||'Sin verificar'),actor,started,env,reference:incident.id,scope:'Evidencia local archivada y declaraciones del administrador. La comprobación posterior no certifica una reparación funcional, una caída global ni el mismo dispositivo.',reason:'Seguimiento de una reparación fallida archivada.',sections:[group('Expediente',[row('Referencia del informe original',incident.id),row('Estado',STATES[incident.state]),row('Prioridad',PRIORITIES[incident.priority]),row('Operación',repairs.KINDS[incident.repairKind]),row('Fecha de fallo',incident.eventAt),row('Hipótesis',ACTIONS[incident.cause]?.label),row('Autorización',incident.authorizedAt),row('Aplicación declarada',incident.appliedAt),row('Cierre declarado',incident.closedAt)]),group('Evidencia local posterior',[row('Referencia del informe posterior',incident.repairAfter?.id),row('Fecha de comprobación',incident.repairAfter?.at),row('Comprobación correcta',verified?true:null),row('Prueba funcional declarada',incident.state==='closed'?true:null),row('Resultado','Una comprobación correcta no confirma por sí sola que todos los módulos o registros funcionan.')])],nextSteps:incident.state==='closed'?['Conservar evidencia y observar recurrencias.']:['Ejecutar nuevamente la misma comprobación en Reparación tras aplicar una corrección autorizada.','Verificar la función afectada sin repetir escrituras.','Conservar la evidencia y cerrar solo tras la comprobación funcional.']});
 }
 return reports.create({type:'incidents',outcome:['observed','closed'].includes(incident.state)?'completed':'review',operation:'Seguimiento de solicitud lenta',actor,started,env,reference:incident.id,scope:'Diagnóstico y declaraciones del administrador. No ejecuta reparaciones. No prueba causalidad.',reason:'Seguimiento de solicitud lenta registrada.',sections:[group('Incidencia',[row('Referencia',incident.id),row('Estado',STATES[incident.state]),row('Prioridad',PRIORITIES[incident.priority]),row('Autorización de propuesta',incident.authorizedAt),row('Cierre declarado',incident.closedAt),row('Ruta observada',incident.route),row('Fecha del evento',incident.eventAt),row('Demora original',incident.duration,'ms'),row('Hipótesis de causa',ACTIONS[incident.cause]?.label),row('Aplicación declarada',incident.appliedAt),row('Procedimiento',ACTIONS[incident.cause]?.steps)]),group('Antes · últimas 24 horas al diagnóstico',metricRows(incident.baseline)),group('Después · desde aplicación declarada, máximo 24 h',metricRows(incident.after)),group('Verificación',[row('Criterio','Ruta identificada, 10 muestras posteriores como mínimo, cero errores y lentitud registrados y p95 inferior a 5 s.'),row('Interpretación',incident.state==='closed'?'Sin recurrencia en la muestra y comprobación funcional declarada por el administrador.':incident.state==='observed'?'Sin recurrencia en la muestra. Confirmar prueba funcional.':'Resolución no comprobada con evidencia suficiente.')])],nextSteps:[incident.state==='closed'?'Conservar evidencia y observar recurrencias.':incident.state==='observed'?'Realizar prueba funcional autenticada y mantener observación.':ACTIONS[incident.cause]?.steps||ACTIONS.unknown.steps,'No repetir escrituras cuyo resultado sea incierto.','Solicitar autorización antes de modificar producción.']});
}
async function transition({sql,input,actor,env,started=Date.now()}){
 const request=parseIncident(input);if(!request)return {error:'Operación inválida.',status:400};
 const prev=await currentIncident(sql,request.id);let incident;
 if(request.action==='diagnose'){
  if(prev)return {error:'La incidencia ya está registrada. Actualizá la lista.',status:409};
  const event=(await recentSignals(sql,request.id))[0];if(!event)return {error:'Evento no encontrado o fuera de las últimas 24 horas.',status:404};
  incident={id:request.id,revision:1,state:'diagnosed',route:event.route,eventAt:event.at,duration:event.duration,cause:'unknown',priority:event.duration>=10000?'high':'medium',authorizedAt:null,closedAt:null,baseline:event.route?await telemetry(sql,event.route):null,after:null,appliedAt:null,updatedAt:new Date().toISOString()};
 }else if(request.action==='diagnose-repair'){
  if(prev)return {error:'La incidencia ya está registrada. Actualizá la lista.',status:409};
  const event=(await repairs.failures(sql,request.id))[0];if(!event||event.id!==request.id)return {error:'Informe de reparación fallida no encontrado en los últimos 7 días.',status:404};
  incident={id:request.id,source:'repair',repairKind:event.kind,repairBefore:event,repairAfter:null,revision:1,state:'diagnosed',route:null,eventAt:event.at,duration:null,cause:'unknown',priority:'high',authorizedAt:null,closedAt:null,baseline:null,after:null,appliedAt:null,updatedAt:new Date().toISOString()};
 }else{
  if(!prev||prev.revision!==request.revision)return {error:'El expediente cambió. Actualizá antes de continuar.',status:409};
  incident={...prev,revision:prev.revision+1,updatedAt:new Date().toISOString()};
  if(request.action==='priority'&&prev.state!=='closed'){incident.priority=request.priority;}
  else if(request.action==='plan'&&['diagnosed','planned','authorized','review'].includes(prev.state)){incident.state='planned';incident.cause=request.cause;incident.appliedAt=null;incident.after=null;incident.authorizedAt=null;if(prev.source==='repair')incident.repairAfter=null;}
  else if(request.action==='authorize'&&prev.state==='planned'){incident.state='authorized';incident.authorizedAt=new Date().toISOString();}
  else if(request.action==='declare'&&prev.state==='authorized'&&date(prev.authorizedAt)){incident.state='declared';incident.appliedAt=new Date().toISOString();incident.after=null;if(prev.source==='repair')incident.repairAfter=null;}
  else if(request.action==='verify'&&['declared','review','observed'].includes(prev.state)&&date(prev.appliedAt)){if(prev.source==='repair'){incident.repairAfter=await repairs.recovery(sql,prev.repairKind,prev.appliedAt,actor.id);incident.state=incident.repairAfter?'observed':'review';}else{incident.after=prev.route?await telemetry(sql,prev.route,prev.appliedAt):null;incident.state=verificationState(incident.after);}}
  else if(request.action==='close'&&prev.state==='observed'&&(prev.source==='repair'?prev.repairAfter?.after==='ok'&&prev.repairAfter.kind===prev.repairKind&&valid(prev.repairAfter.id)&&Date.parse(prev.repairAfter.at)>Date.parse(prev.appliedAt):verificationState(prev.after)==='observed')){incident.state='closed';incident.closedAt=new Date().toISOString();}
  else return {error:'Transición no permitida.',status:409};
 }
 const report=incidentReport(incident,actor,env,started),expected=prev?prev.revision:0;
 const [,rows]=await sql.transaction([
 sql`SELECT pg_advisory_xact_lock(hashtextextended('technical-incident:'||${incident.id}::text,0))`,
 sql`INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
 SELECT NULL,${actor.id},'technical.incident_transition','technical_incident',${incident.id},${JSON.stringify({incident,report})}::jsonb
 WHERE COALESCE((SELECT (details->'incident'->>'revision')::int FROM public.app_audit_logs WHERE business_id IS NULL AND action='technical.incident_transition' AND entity_type='technical_incident' AND entity_id=${incident.id} ORDER BY id DESC LIMIT 1),0)=${expected} RETURNING id`
 ]);
 return rows?.length===1?{incident,report,reportRecorded:true}:{error:'El expediente cambió. Volvé a consultar.',status:409};
}
module.exports={FORMATS,ACTIONS,STATES,ROUTES,parseReport,parseIncident,interpretation,comparisonGroup,verificationState,telemetry,comparison,recentSignals,list,generate,transition};
