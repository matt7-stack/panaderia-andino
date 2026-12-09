'use strict';
const reports=require('./technical-reports');
const KINDS=Object.freeze({connection:'Conexión',resources:'Recursos y PWA',session:'Sesión',sync:'Conectividad de sincronización'});
const STATES=Object.freeze({ok:'Correcto',failed:'Fallo observado',unknown:'Sin verificar',blocked:'Bloqueado'});
function parse(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).sort().join(',')!=='after,attempts,before,kind,requestId'||!reports.validId(input.requestId)||!Object.hasOwn(KINDS,input.kind)||!Object.hasOwn(STATES,input.before)||!Object.hasOwn(STATES,input.after)||![1,2].includes(input.attempts))return null;
 if(input.kind==='session'&&input.attempts!==1)return null;
 if(input.attempts===1&&input.before!==input.after&&input.after!=='blocked')return null;
 if(input.before==='ok'&&input.attempts!==1)return null;
 return {requestId:input.requestId,kind:input.kind,before:input.before,after:input.after,attempts:input.attempts};
}
function makeReport(input,actor,env){
 const {row,group}=reports,outcome=input.after==='ok'?'completed':input.after==='failed'?'failed':'review';
 return reports.create({type:'maintenance',outcome,operation:'Reparación · '+KINDS[input.kind],actor,started:Date.now(),env,reference:input.requestId,reason:'Observaciones del navegador remitidas por el administrador autenticado.',scope:'Evidencia local declarada, archivada por el servidor. No constituye prueba funcional ni verificación independiente. No ejecuta cambios de datos, credenciales o despliegue.',sections:[group('Observaciones de la intervención',[row('Operación',KINDS[input.kind]),row('Antes',STATES[input.before]),row('Después',STATES[input.after]),row('Intentos',input.attempts),row('Fuente','Navegador del administrador; no certificada por servidor'),row('Escrituras operativas efectuadas',false),row('Resultado funcional global','No verificado')])],nextSteps:input.after==='ok'?['Comprobar la función afectada y los registros antes de cerrar una incidencia.']:['Revisar manual y controles técnicos; conservar los cambios pendientes.','No reenviar escrituras ni modificar producción sin autorización.']});
}
function needsAlert(report){return report?.outcome==='failed';}
function alertMessage(kind){return 'El navegador del administrador reportó que la comprobación de '+KINDS[kind]+' sigue fallando. Revisá el Centro Técnico. No se confirma una caída global.';}
async function record(sql,input,actor,env){
 const parsed=parse(input);if(!parsed)return {error:'Observación no permitida.',status:400};
 const report=makeReport(parsed,actor,env),details={requestId:parsed.requestId,repairKind:parsed.kind,repairEvidence:parsed,report};
 const [,inserted,found]=await sql.transaction([
 sql`SELECT pg_advisory_xact_lock(hashtextextended('technical-repair:'||${actor.id}::text,0))`,
 sql`INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
 SELECT NULL,${actor.id},'technical.report_recorded','technical_report',${report.id},${JSON.stringify(details)}::jsonb
 WHERE NOT EXISTS(SELECT 1 FROM public.app_audit_logs WHERE business_id IS NULL AND actor_user_id=${actor.id} AND action='technical.report_recorded' AND details->>'requestId'=${parsed.requestId} AND details ? 'repairKind')
 AND (SELECT COUNT(*) FROM public.app_audit_logs WHERE business_id IS NULL AND actor_user_id=${actor.id} AND action='technical.report_recorded' AND details ? 'repairKind' AND created_at>NOW()-INTERVAL '15 minutes')<6 RETURNING id`,
 sql`SELECT details->'report' AS report,details->'repairEvidence' AS evidence FROM public.app_audit_logs WHERE business_id IS NULL AND actor_user_id=${actor.id} AND action='technical.report_recorded' AND details->>'requestId'=${parsed.requestId} AND details ? 'repairKind' ORDER BY id DESC LIMIT 1`
 ]);
 const existing=found?.[0];if(!existing?.report)return {error:'Límite de seis informes por 15 minutos o archivo no confirmado. Conservá la evidencia local.',status:429};
 if(!Object.keys(parsed).every(k=>parsed[k]===existing.evidence?.[k]))return {error:'La referencia ya corresponde a otra evidencia.',status:409};
 return {report:existing.report,duplicate:!inserted?.length};
}

function signal(row,expected){
 const evidence=parse(row?.evidence);
 if(!evidence||!reports.validId(row?.id)||evidence.after!==expected)return null;
 const at=new Date(row.created_at);if(!row.created_at||!Number.isFinite(at.getTime()))return null;
 return {id:row.id,kind:evidence.kind,at:at.toISOString(),before:evidence.before,after:evidence.after,attempts:evidence.attempts};
}
async function failures(sql,id=null){
 if(id!==null&&!reports.validId(id))throw TypeError('Invalid repair reference');
 const rows=await sql`SELECT entity_id AS id,created_at,details->'repairEvidence' AS evidence
 FROM public.app_audit_logs WHERE business_id IS NULL AND action='technical.report_recorded' AND entity_type='technical_report' AND details ? 'repairKind'
 AND details->'repairEvidence'->>'after'='failed' AND created_at>NOW()-INTERVAL '7 days'
 AND (${id}::text IS NULL OR entity_id=${id}::text) ORDER BY created_at DESC,id DESC LIMIT 30`;
 return rows.map(r=>signal(r,'failed')).filter(Boolean);
}
async function recovery(sql,kind,since,actorId){
 if(!Object.hasOwn(KINDS,kind)||typeof since!=='string'||!Number.isFinite(Date.parse(since)))throw TypeError('Invalid repair verification scope');
 const rows=await sql`SELECT entity_id AS id,created_at,details->'repairEvidence' AS evidence
 FROM public.app_audit_logs WHERE business_id IS NULL AND action='technical.report_recorded' AND entity_type='technical_report' AND actor_user_id=${actorId}
 AND details ? 'repairKind' AND details->'repairKind'=${kind} AND details->'repairEvidence'->>'after'='ok' AND created_at>${since}::timestamptz
 ORDER BY created_at DESC,id DESC LIMIT 1`;
 const observed=signal(rows[0],'ok');
 return observed?.kind===kind&&Date.parse(observed.at)>Date.parse(since)?observed:null;
}

module.exports={KINDS,STATES,parse,makeReport,needsAlert,alertMessage,record,failures,recovery};
