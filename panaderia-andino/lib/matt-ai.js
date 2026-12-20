'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validId=x=>typeof x==='string'&&UUID.test(x);
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(x)?x.trim():null;
const emailOk=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
function allowed(user,enabled,addon){
 const admin=user?.is_platform_admin===true;
 return {available:enabled===true&&admin,expense:false,employee:false,admin};
}
function operation(user,capability,input){
 if(!plain(input)||!plain(capability)||capability.available!==true||input.confirm!==true||!validId(input.requestId))return null;
 // Recheck the signed-in role and entitlement before routing. The target
 // handler independently validates the business, branch, permissions and quotas.
 const verified=allowed(user,true,true);
 if(!verified.available)return null;
 if(input.action==='business'&&capability.admin===true&&verified.admin){
  const name=text(input.name,120),ownerName=text(input.ownerName,120),email=input.email===undefined?'':typeof input.email==='string'?input.email.trim():null,plan=input.plan;
  if(!name||!ownerName||email===null||(email&&!emailOk(email))||!['basic','professional','enterprise'].includes(plan))return null;
  return {path:'/api/admin/businesses',body:{name,ownerName,email,licensePlanKey:plan,activationMode:'pending',configMode:'template',activateTrial:false,commercialConfirmed:false,includeConfiguration:false,additionalCoreModules:[],additionalModules:[]}};
 }

 return null;
}
// Reserve before a non-idempotent creation. Concurrent requests for the same
// actor serialize. A failed or uncertain request cannot be silently retried
// with the same ID: the user reviews the original list before starting again.
async function reserveCreation(sql,user,requestId,topic){
 if(!validId(user?.id)||!validId(requestId)||topic!=='business_create'||user.is_platform_admin!==true)return false;
 const businessId=user.is_platform_admin===true?null:user.business_id;
 if(businessId!==null&&!validId(businessId))return false;
 const [,reserved]=await sql.transaction([
  sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-ai-create:' || ${user.id}::text,0))`,
  sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   SELECT ${businessId}::uuid,${user.id}::uuid,'assistant.operation_requested','assistant',${requestId}::text,jsonb_build_object('topic',${topic}::text)
   WHERE EXISTS(SELECT 1 FROM app_platform_settings WHERE setting_key='matt_ai' AND enabled)
   AND NOT EXISTS(SELECT 1 FROM app_audit_logs WHERE action='assistant.operation_requested' AND actor_user_id=${user.id}::uuid AND business_id IS NOT DISTINCT FROM ${businessId}::uuid AND entity_id::text=${requestId}::text)
   RETURNING id`
 ]);
 return Array.isArray(reserved)&&reserved.length===1;
}

// The separate platform-team session never becomes a platform-admin session.
// Each answer crosses the existing SQL permission gate twice: first AI,
// then the requested module. No unrestricted SQL, external model or actions.
async function teamQuestion(read,question){
 if(typeof question!=='string'||!question.trim()||question.length>500)return {error:'invalid_input'};
 const ai=await read('ai');
 if(!ai||ai.error)return {error:ai?.error||'forbidden'};
 if(!Array.isArray(ai.rows)||!ai.rows.some(row=>row.setting_key==='matt_ai'&&row.enabled===true))return {answer:'MATT AI está suspendido por el administrador.'};
 const key=require('./matt-ai-admin').topic(question);
 const sections={businesses:'businesses',licenses:'licenses',prices:'prices',health:'health',finance:'finance',quotation:'quotes',contract:'contracts',users:'users',commercial:'commercial'};
 if(!Object.hasOwn(sections,key))return {answer:'Puedo orientarte sobre negocios, licencias, precios, salud, finanzas, cotizaciones, contratos, usuarios y ventas, según tus permisos. No realizo cambios desde este chat.'};
 const section=sections[key],data=await read(section);
 if(!data||data.error)return {error:data?.error||'forbidden'};
 if(!Array.isArray(data.rows))return {error:'forbidden'};
 return {section,answer:require('./matt-ai-admin').label(key)+': '+data.rows.length+' registros accesibles en la consulta actual. Abrí el módulo correspondiente para ver los detalles autorizados. Este resultado no representa necesariamente el total.'};
}
module.exports={allowed,operation,reserveCreation,teamQuestion};
