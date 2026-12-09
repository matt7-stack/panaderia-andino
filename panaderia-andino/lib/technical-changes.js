
'use strict';
const crypto=require('node:crypto');
const KINDS=Object.freeze({update:'Actualización',patch:'Parche preparado',rollback:'Reversión'});
const validId=v=>typeof v==='string'&&/^dpl_[A-Za-z0-9]{8,100}$/.test(v);
const validCommit=v=>typeof v==='string'&&/^[a-f0-9]{40}$/i.test(v);
const cleanDate=v=>v&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():null;
function cleanDeployment(d){
 if(!d||!validId(d.id)||!validCommit(d.commit)||d.readyState!=='READY')return null;
 return {id:d.id,commit:d.commit.toLowerCase(),createdAt:cleanDate(d.createdAt),isRollbackCandidate:d.isRollbackCandidate===true};
}
function candidates(info){
 const active=info?.activeVerified===true?cleanDeployment(info.active):null;
 const running=info?.running||{};
 const match=!!(active&&running.environment==='production'&&running.id===active.id&&String(running.commit||'').toLowerCase()===active.commit);
 const history=info?.historyAvailable===true&&Array.isArray(info.history)?info.history.map(cleanDeployment).filter(Boolean):[];
 const list=active&&match&&active.createdAt?history.filter(d=>d.id!==active.id&&d.commit!==active.commit&&d.createdAt).flatMap(d=>{
  const later=Date.parse(d.createdAt)>Date.parse(active.createdAt);
  const earlier=Date.parse(d.createdAt)<Date.parse(active.createdAt);
  const kinds=later?['update','patch']:earlier&&d.isRollbackCandidate?['rollback']:[];
  return kinds.length?[{...d,kinds}]:[];
 }):[];
 return {configured:info?.configured===true,active,activeVerified:!!active,environmentMatches:match,historyAvailable:info?.historyAvailable===true,candidates:list.slice(0,20)};
}
function parse(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.kind!=='string'||!Object.hasOwn(KINDS,input.kind)||!validId(input.targetId))return null;
 const keys=Object.keys(input),allowed=input.action==='simulate'?['action','kind','targetId']:input.action==='approve'?['action','kind','targetId','ticket','currentPassword','checks']:null;
 if(!allowed||keys.length!==allowed.length||keys.some(k=>!allowed.includes(k)))return null;
 if(input.action==='approve'){
  if(typeof input.ticket!=='string'||input.ticket.length>2048||typeof input.currentPassword!=='string'||!input.currentPassword||input.currentPassword.length>200)return null;
  const c=input.checks,required=['previewTested','schemaCompatible','recoveryPlan','manualExecution'];
  if(!c||typeof c!=='object'||Array.isArray(c)||Object.keys(c).length!==required.length||required.some(k=>!Object.hasOwn(c,k)||c[k]!==true))return null;
 }
 return input;
}
function preflight(info,kind,targetId,diagnostics){
 const available=candidates(info),target=available.candidates.find(d=>d.id===targetId&&d.kinds.includes(kind))||null;
 const checks=[
  {label:'Dominio oficial y versión activa verificados',ok:available.activeVerified},
  {label:'Esta sesión corresponde al despliegue de producción activo',ok:available.environmentMatches},
  {label:'Historial de producción accesible',ok:available.historyAvailable},
  {label:'Candidato READY compatible con el tipo de operación',ok:!!target},
  {label:'Contexto firmado, rol y migraciones registradas',ok:diagnostics?.database?.outcome==='completed'},
  {label:'Cobertura y ejecución de respaldos verificadas',ok:diagnostics?.backups?.outcome==='completed'}
 ];
 return {kind,active:available.active,target,checks,ready:checks.every(c=>c.ok),capturedAt:new Date().toISOString(),
  scope:'Prevalidación de metadatos y controles de producción. No ejecuta el parche, no prueba compatibilidad de esquema ni ensaya una restauración.'};
}
function issue(plan,actor,secret,now=Date.now()){
 if(plan.ready!==true||!plan.active||!plan.target||!validCommit(plan.active.commit)||!validCommit(plan.target.commit)||!validId(plan.active.id)||!validId(plan.target.id)||typeof actor.technicalSession!=='string'||!/^[a-f0-9]{64}$/.test(actor.technicalSession))throw Error('Preflight not ready');
 const payload={v:1,nonce:crypto.randomUUID(),actor:String(actor.id),sv:Number(actor.session_version||0),session:actor.technicalSession,kind:plan.kind,baseId:plan.active.id,baseCommit:plan.active.commit,targetId:plan.target.id,targetCommit:plan.target.commit,exp:now+10*60*1000};
 const encoded=Buffer.from(JSON.stringify(payload)).toString('base64url');
 const sig=crypto.createHmac('sha256',secret).update('technical-change:v1:'+encoded).digest('base64url');
 return encoded+'.'+sig;
}
function verify(ticket,actor,secret,now=Date.now()){
 if(typeof ticket!=='string'||ticket.length>2048)return null;
 const parts=ticket.split('.');if(parts.length!==2||parts.some(s=>!s||!/^[A-Za-z0-9_-]+$/.test(s)))return null;
 const [encoded,sig]=parts;
 const expected=crypto.createHmac('sha256',secret).update('technical-change:v1:'+encoded).digest('base64url');
 const a=Buffer.from(sig),b=Buffer.from(expected);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;
 try{
  const v=JSON.parse(Buffer.from(encoded,'base64url').toString('utf8'));
  if(v.v!==1||v.actor!==String(actor.id)||v.sv!==Number(actor.session_version||0)||typeof actor.technicalSession!=='string'||!/^[a-f0-9]{64}$/.test(actor.technicalSession)||v.session!==actor.technicalSession||!Number.isSafeInteger(v.exp)||v.exp<=now||v.exp>now+600000||typeof v.kind!=='string'||!Object.hasOwn(KINDS,v.kind)||!validId(v.baseId)||!validId(v.targetId)||!validCommit(v.baseCommit)||!validCommit(v.targetCommit)||typeof v.nonce!=='string'||!/^[a-f0-9-]{36}$/i.test(v.nonce))return null;
  return v;
 }catch(_){return null;}
}
function samePlan(plan,ticket){
 return plan.ready===true&&plan.kind===ticket.kind&&plan.active?.id===ticket.baseId&&plan.active?.commit===ticket.baseCommit&&plan.target?.id===ticket.targetId&&plan.target?.commit===ticket.targetCommit;
}
// An approval is a bounded audit record, never an execution capability.
async function record(sql,actorId,ticket,report=null){
 const details={kind:ticket.kind,baseId:ticket.baseId,baseCommit:ticket.baseCommit,targetId:ticket.targetId,targetCommit:ticket.targetCommit,status:'authorized_manual',checks:['previewTested','schemaCompatible','recoveryPlan','manualExecution'],...(report?{report}:{})};
 // Serialize replay of the same nonce in a transaction. READ COMMITTED takes
 // a fresh snapshot for the insert after the advisory lock is acquired.
 const result=await sql.transaction([
  sql`SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(${ticket.nonce}::text,0::bigint))`,
  sql`INSERT INTO public.app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   SELECT NULL,${actorId},'technical.change_authorized','technical_change',${ticket.nonce},${JSON.stringify(details)}::jsonb
   WHERE clock_timestamp()<to_timestamp(${ticket.exp}::double precision/1000)
   AND NOT EXISTS(SELECT 1 FROM public.app_audit_logs WHERE action='technical.change_authorized' AND entity_type='technical_change' AND entity_id=${ticket.nonce})
   RETURNING id`
 ]);
 return Array.isArray(result?.[1])&&result[1].length===1;
}
function observedStatus(item,info){
 const active=info?.activeVerified===true?cleanDeployment(info.active):null;
 if(!active||!validId(item.baseId)||!validId(item.targetId))return 'unverified';
 if(active.id===item.targetId&&active.commit===item.targetCommit)return 'target_active';
 if(active.id===item.baseId&&active.commit===item.baseCommit)return 'base_active';
 return 'different_active';
}
async function history(sql,info){
 const rows=await sql`SELECT entity_id,created_at,details->>'kind' AS kind,details->>'baseId' AS base_id,details->>'targetId' AS target_id,details->>'baseCommit' AS base_commit,details->>'targetCommit' AS target_commit
 FROM public.app_audit_logs WHERE action='technical.change_authorized' AND entity_type='technical_change'
 ORDER BY created_at DESC,id DESC LIMIT 30`;
 return rows.filter(r=>typeof r.kind==='string'&&Object.hasOwn(KINDS,r.kind)&&validCommit(r.base_commit)&&validCommit(r.target_commit)).map(r=>{
  const item={id:r.entity_id,createdAt:cleanDate(r.created_at),kind:r.kind,baseId:validId(r.base_id)?r.base_id:null,targetId:validId(r.target_id)?r.target_id:null,baseCommit:r.base_commit.toLowerCase(),targetCommit:r.target_commit.toLowerCase(),status:'authorized_manual'};
  return {...item,observed:observedStatus(item,info)};
 });
}
module.exports={KINDS,candidates,parse,preflight,issue,verify,samePlan,record,history,observedStatus};
