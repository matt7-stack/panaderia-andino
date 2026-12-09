'use strict';
const crypto=require('node:crypto');
const TYPES=Object.freeze({diagnostic:'Diagnóstico',preflight:'Prevalidación',approval:'Autorización',verification:'Verificación posterior',executive:'Informe ejecutivo',integral:'Informe técnico integral',incidents:'Informe de incidencias',maintenance:'Informe de mantenimiento',updates:'Informe de actualizaciones',security:'Informe de seguridad',recovery:'Informe de recuperación',weekly:'Informe semanal'});
const STATES=Object.freeze({completed:'Completado',review:'Requiere revisión',failed:'No completado',authorized:'Autorizado, no ejecutado'});
const KINDS=Object.freeze({update:'Actualización',patch:'Parche preparado',rollback:'Reversión'});
const clean=(v,n=240)=>typeof v==='string'?v.replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,n):null;
const validId=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v);
const commit=v=>typeof v==='string'&&/^[a-f0-9]{40}$/i.test(v)?v.toLowerCase():null;
const deploy=v=>typeof v==='string'&&/^dpl_[A-Za-z0-9]{8,100}$/.test(v)?v:null;
const value=v=>v==null?null:typeof v==='boolean'?v:typeof v==='number'&&Number.isFinite(v)?v:clean(v,350);
const row=(label,v,unit='')=>({label,value:value(v),unit:clean(unit,20)||''});
const group=(title,rows)=>({title,rows});
const version=v=>({commit:commit(v?.commit),id:deploy(v?.id)});
function evidence(results){
 return results.filter(Boolean).flatMap(r=>(Array.isArray(r.groups)?r.groups:[]).slice(0,8).map(g=>group(clean(g.title,120)||'Controles',(Array.isArray(g.rows)?g.rows:[]).slice(0,24).map(f=>row(clean(f.label,140)||'Control',f.value,f.unit))))).slice(0,15);
}
function create({type,outcome,operation,actor,started,env={},sections=[],reference=null,scope,reason,nextSteps}){
 if(!Object.hasOwn(TYPES,type)||!Object.hasOwn(STATES,outcome))throw TypeError('Invalid technical report');
 const ended=Date.now();
 return {id:crypto.randomUUID(),schema:1,type,outcome,operation:clean(operation,120)||TYPES[type],actor:{name:clean(actor?.name,120)||'Administrador principal',role:'Administrador principal'},startedAt:new Date(started).toISOString(),capturedAt:new Date(ended).toISOString(),durationMs:Math.max(0,Math.min(3600000,ended-started)),environment:['production','preview','development','local'].includes(env.VERCEL_ENV)?env.VERCEL_ENV:null,commit:commit(env.VERCEL_GIT_COMMIT_SHA),deploymentId:deploy(env.VERCEL_DEPLOYMENT_ID),reference:validId(reference)?reference:null,reason:clean(reason,500),scope:clean(scope,500),sections:sections.slice(0,24),nextSteps:nextSteps.slice(0,10)};
}
function diagnostic({command,label,result,actor,started,env}){
 const outcome=result?.outcome==='completed'?'completed':result?.outcome==='review'?'review':'failed';
 return create({type:'diagnostic',outcome,operation:label||command,actor,started,env,reason:'Comprobación técnica solicitada por el administrador.',scope:'Consultas de diagnóstico de solo lectura. No se modificaron datos operativos ni se certificó recuperación.',sections:result?evidence([result]):[group('Resultado',[row('Comprobación','No pudo completarse; sin métricas verificadas.')])],nextSteps:outcome==='completed'?['Conservar el resultado y contrastar con otras comprobaciones cuando corresponda.']:['Revisar controles pendientes y Panel de salud. No inferir ausencia de fallos.']});
}
function change({type,kind,plan,diagnostics={},actor,started,env,reference=null,outcome,reason,approved=false}){
 const target=version(plan?.target),active=version(plan?.active);
 const sections=[group('Versiones y alcance',[row('Commit activo antes',active.commit),row('Despliegue activo antes',active.id),row('Commit de destino',target.commit),row('Despliegue de destino',target.id),row('Cambio ejecutado por MATTSYSTEM',false)])];
 if(Array.isArray(plan?.checks))sections.push(group('Controles previos',plan.checks.map(c=>row(c.label,c.ok===true?'Correcto':'Sin confirmar'))));
 sections.push(...evidence([diagnostics.database,diagnostics.backups]),group('Autorización y resultado',[row('Contraseña confirmada',approved?true:null),row('Pruebas en entorno aislado declaradas',approved?true:null),row('Compatibilidad de esquema declarada',approved?true:null),row('Plan de recuperación declarado',approved?true:null),row('Verificación posterior','No realizada en esta operación')]));
 return create({type,outcome,operation:KINDS[kind]||'Cambio técnico',actor,started,env,reference,reason:reason||(type==='preflight'?'Comprobar requisitos antes de autorizar una versión.':'Registrar la autorización del administrador.'),scope:'Prevalidación o autorización. No publica ni revierte. Las confirmaciones manuales son declaraciones del administrador, no pruebas automáticas.',sections,nextSteps:outcome==='authorized'?['Revalidar origen, destino y compatibilidad antes de ejecutar externamente la versión aprobada.','Registrar una verificación posterior en el Centro técnico.']:['Resolver controles pendientes antes de realizar cambios.']});
}
function verification({approval,info,diagnostics,actor,started,env}){
 const active=info?.activeVerified===true?version(info.active):version(null);
 const target=version({id:approval.target_id,commit:approval.target_commit}),base=version({id:approval.base_id,commit:approval.base_commit});
 const runningMatches=!!(active.id&&active.commit&&info?.running?.environment==='production'&&info.running.id===active.id&&info.running.commit?.toLowerCase()===active.commit);
 const observed=!!(active.id&&active.commit&&target.id&&target.commit&&active.id===target.id&&active.commit===target.commit);
 const checks=['database','backups','security'].every(k=>diagnostics?.[k]?.outcome==='completed');
 return create({type:'verification',outcome:observed&&runningMatches&&checks?'completed':'review',operation:KINDS[approval.kind]||'Cambio técnico',actor,started,env,reference:approval.entity_id,reason:'Contrastar el destino autorizado con el dominio oficial y comprobar controles actuales.',scope:'Observación posterior y consultas actuales. No demuestra causalidad, ejecución desde MATTSYSTEM, recuperación ni ausencia total de errores.',sections:[group('Antes, destino y estado posterior',[row('Origen aprobado',base.commit),row('Despliegue de origen',base.id),row('Destino aprobado',target.commit),row('Despliegue de destino',target.id),row('Commit activo observado',active.commit),row('Despliegue activo observado',active.id),row('Destino activo observado',active.id?observed:null),row('Solicitud atendida por despliegue activo',runningMatches),row('Autoría de publicación','No comprobada')]),group('Resultado de controles posteriores',['database','backups','security'].map(k=>row(({database:'Base de datos',backups:'Respaldos',security:'Seguridad'})[k],diagnostics?.[k]?.outcome==='completed'?'Correcto':diagnostics?.[k]?.outcome==='review'?'Requiere revisión':'Sin verificar'))),...evidence([diagnostics?.database,diagnostics?.backups,diagnostics?.security])],nextSteps:observed&&runningMatches&&checks?['Realizar pruebas funcionales autenticadas de los módulos afectados. Conservar la evidencia.']:['Revisar la versión activa y los controles sin confirmar. No declarar el cambio finalizado.']});
}
async function archive(sql,actorId,report){
 const rows=await sql`INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${actorId},'technical.report_recorded','technical_report',${report.id},${JSON.stringify({report})}::jsonb) RETURNING id`;
 return Array.isArray(rows)&&rows.length===1;
}
async function safeArchive(sql,actorId,report){try{return await archive(sql,actorId,report);}catch(_){return false;}}
function dateFilter(v){if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;const d=new Date(v+'T00:00:00Z');return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===v;}
function filters(q){
 const type=q.type||null,outcome=q.outcome||null,date=q.date||null;
 return (type===null||typeof type==='string'&&Object.hasOwn(TYPES,type))&&(outcome===null||typeof outcome==='string'&&Object.hasOwn(STATES,outcome))&&(date===null||dateFilter(date))?{type,outcome,date}:null;
}
async function list(sql,{type=null,outcome=null,date=null}={}){
 const rows=await sql`SELECT details->'report'->>'id' AS id,details->'report'->>'type' AS type,details->'report'->>'outcome' AS outcome,details->'report'->>'operation' AS operation,details->'report'->>'capturedAt' AS captured_at,details->'report'->>'reference' AS reference,details->'report'->'actor'->>'name' AS actor_name,details->'report'->>'commit' AS commit
 FROM public.app_audit_logs WHERE business_id IS NULL AND action IN ('technical.command_executed','technical.change_authorized','technical.report_recorded','technical.incident_transition') AND details->'report'->>'schema'='1'
 AND (${type}::text IS NULL OR details->'report'->>'type'=${type}::text) AND (${outcome}::text IS NULL OR details->'report'->>'outcome'=${outcome}::text)
 AND (${date}::date IS NULL OR (created_at AT TIME ZONE 'America/Asuncion')::date=${date}::date)
 ORDER BY created_at DESC,id DESC LIMIT 51`;
 return {reports:rows.slice(0,50),more:rows.length>50};
}
async function detail(sql,id){
 if(!validId(id))return null;
 const rows=await sql`SELECT details->'report' AS report FROM public.app_audit_logs WHERE business_id IS NULL AND action IN ('technical.command_executed','technical.change_authorized','technical.report_recorded','technical.incident_transition') AND details->'report'->>'schema'='1' AND details->'report'->>'id'=${id} ORDER BY id DESC LIMIT 1`;
 const r=rows[0]?.report;return r?.id===id?r:null;
}
async function approvedChange(sql,reference){
 if(!validId(reference))return null;
 const rows=await sql`SELECT entity_id,details->>'kind' AS kind,details->>'baseId' AS base_id,details->>'baseCommit' AS base_commit,details->>'targetId' AS target_id,details->>'targetCommit' AS target_commit FROM public.app_audit_logs WHERE business_id IS NULL AND action='technical.change_authorized' AND entity_type='technical_change' AND entity_id=${reference} ORDER BY id DESC LIMIT 1`;
 const r=rows[0];return r&&Object.hasOwn(KINDS,r.kind)&&deploy(r.base_id)&&deploy(r.target_id)&&commit(r.base_commit)&&commit(r.target_commit)?r:null;
}
module.exports={TYPES,STATES,validId,diagnostic,change,verification,archive,safeArchive,filters,list,detail,approvedChange,create,evidence,row,group};
