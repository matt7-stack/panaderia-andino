'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const has=(u,k)=>Array.isArray(u.business_modules)&&u.business_modules.includes(k)&&Array.isArray(u.license_modules)&&u.license_modules.includes(k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const validId=x=>typeof x==='string'&&UUID.test(x);
const text=(x,max)=>typeof x==='string'&&x.trim().length>0&&x.trim().length<=max&&!/[\x00-\x1f\x7f]/.test(x)?x.trim():null;
const emailOk=x=>typeof x==='string'&&x.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x);
function validDate(x){
 if(typeof x!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(x))return false;
 const d=new Date(x+'T12:00:00Z');
 return Number.isFinite(+d)&&d.toISOString().slice(0,10)===x;
}
function allowed(user,enabled,addon){
 const admin=user.is_platform_admin===true;
 const available=enabled===true&&(admin||(user.license_is_valid===true&&has(user,'matt_ai')&&addon===true));
 const owner=!admin&&user.role==='admin';
 const canCash=available&&!admin&&has(user,'cash')&&(owner||user.permissions?.['cash.manage']===true);
 return {available,expense:canCash,employee:available&&owner&&has(user,'employees')&&has(user,'users'),admin};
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
 if(input.action==='expense'&&capability.expense===true&&verified.expense){
  const x=input.item;if(!plain(x)||!validId(input.branchId))return null;
  const description=text(x.description,100),category=text(x.category,80),amount=x.amount,payment=x.payment;
  if(!description||!category||!Number.isSafeInteger(amount)||amount<1||amount>999999999999||!validDate(x.date)||!['Efectivo','Transferencia','Tarjeta','QR'].includes(payment))return null;
  if(payment==='Efectivo'?!['current','historical'].includes(x.cashMode):x.cashMode!=='none')return null;
  return {path:'/api/business/erp',body:{module:'cash',action:'expenses_batch',branchId:input.branchId,requestId:input.requestId,items:[{date:x.date,description,category,amount,payment,cashMode:x.cashMode}]}};
 }
 if(input.action==='employee'&&capability.employee===true&&verified.employee){
  const name=text(input.name,70),email=typeof input.email==='string'?input.email.trim():'';
  if(!name||!emailOk(email)||!['employee','supervisor'].includes(input.role))return null;
  return {path:'/api/business/users',body:{name,email,role:input.role,delivery:'link',permissions:{}}};
 }
 return null;
}
// Reserve before a non-idempotent creation. Concurrent requests for the same
// actor serialize. A failed or uncertain request cannot be silently retried
// with the same ID: the user reviews the original list before starting again.
async function reserveCreation(sql,user,requestId,topic){
 if(!validId(user?.id)||!validId(requestId)||!['business_create','employee'].includes(topic))return false;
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
module.exports={allowed,operation,reserveCreation};
