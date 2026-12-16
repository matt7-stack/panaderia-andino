'use strict';
const version='PY-2026.12.16-D';
const acceptance='Declaro que soy titular mayor de edad de un negocio en Paraguay y acepto los términos y la política de reembolsos de MATTSYSTEM.';
const kinds={refund:'Reembolso',cancel:'Cancelación de licencia',erase:'Eliminación de cuenta y datos'};
function day(s){
 if(typeof s!=='string'||!/^\d{4}-\d\d-\d\d$/.test(s))return NaN;
 const t=Date.parse(s+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===s?t/86400000:NaN;
}
// Inclusive coverage. The cut-off is the first date without access, in Paraguay.
function quote({amount,start,end,unused,setup,custom}){
 const a=day(start),b=day(end),c=day(unused),days=b-a+1;
 if(!Number.isFinite(days)||days<1||!Number.isFinite(c)||!Number.isSafeInteger(amount)||amount<=0||amount>999999999999)return null;
 if(![setup,custom].every(x=>['none','done'].includes(x)))return null;
 const left=Math.max(0,Math.min(days,b-c+1));
 return {days,left,refund:Number((BigInt(amount)*BigInt(left)+BigInt(days))/BigInt(2*days))};
}
async function handle({req,res,user,sql,body,send,notifyPlatformAdmins}){
 const admin=user.is_platform_admin===true;
 if(!admin&&(!user.business_id||user.role!=='admin'))return send(res,403,{error:'Solo el titular del negocio puede acceder.'});
 const fail=(error,status=400)=>send(res,status,{error});
 if(req.method==='GET'){
  const requests=await sql`SELECT t.id,t.subject,t.status,t.created_at,t.message,b.name AS business,u.name AS author,
   a.details->>'kind' AS kind,a.details->>'license' AS license,
   (SELECT d.details FROM app_audit_logs d WHERE d.entity_id=a.entity_id AND d.action='legal.decision' ORDER BY d.created_at DESC LIMIT 1) AS decision
   FROM app_support_tickets t JOIN app_audit_logs a ON a.entity_id=t.id::text AND a.business_id=t.business_id AND a.action='legal.request'
   JOIN businesses b ON b.id=t.business_id JOIN app_users u ON u.id=t.created_by
   WHERE ${admin}::boolean OR (t.business_id=${user.business_id||null}::uuid AND t.created_by=${user.id})
   ORDER BY (t.status IN ('open','in_progress')) DESC,t.created_at DESC LIMIT 200`;
  const consents=admin?await sql`SELECT a.created_at,a.details,u.name AS author,b.name AS business FROM app_audit_logs a
   LEFT JOIN app_users u ON u.id=a.actor_user_id LEFT JOIN businesses b ON b.id=a.business_id
   WHERE a.action='legal.accepted' ORDER BY a.created_at DESC LIMIT 200`:[];
  return send(res,200,{requests,consents});
 }
 if(req.method!=='POST')return fail('Método no permitido.',405);
 const x=body(req);
 if(!admin){
  if(!Object.hasOwn(kinds,x.kind))return fail('Solicitud inválida.');
  const subject='Centro legal · '+kinds[x.kind];
  const message=String(x.message||'').trim().slice(0,500)||kinds[x.kind];
  const rows=await sql`WITH t AS (
   INSERT INTO app_support_tickets(business_id,created_by,subject,message)
   SELECT ${user.business_id},${user.id},${subject},${message}
   WHERE NOT EXISTS(SELECT 1 FROM app_support_tickets WHERE business_id=${user.business_id} AND created_by=${user.id} AND subject=${subject} AND status IN ('open','in_progress'))
   RETURNING id,business_id,created_by)
   INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   SELECT business_id,created_by,'legal.request','ticket',id::text,jsonb_build_object('kind',${x.kind}::text,'version',${version}::text,'license',
    (SELECT l.id FROM app_licenses l WHERE l.business_id=t.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'})) ORDER BY (l.status='active') DESC,l.created_at DESC LIMIT 1))
   FROM t RETURNING entity_id`;
  if(!rows.length)return fail('Ya tenés una solicitud abierta de este tipo.',409);
  await notifyPlatformAdmins(user.business_id,'system_activity',subject,'Revisá la solicitud en Centro legal.').catch(()=>{});
  return send(res,201,{ok:true});
 }
 if(x.action==='quote'){
  const result=quote(x);
  return result?send(res,200,result):fail('Revisá las fechas, el importe o los trabajos pendientes.');
 }
 if(!['approve','deny','paid'].includes(x.action)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(x.id))return fail('Decisión inválida.');
 const reason=String(x.reason||'').trim().slice(0,500);
 if(!reason)return fail('Indicá el motivo o referencia.');
 const [request]=await sql`SELECT a.details,t.status,t.updated_at::text AS revision,
  (SELECT d.details FROM app_audit_logs d WHERE d.entity_id=t.id::text AND d.action='legal.decision' ORDER BY d.created_at DESC LIMIT 1) AS previous
  FROM app_support_tickets t JOIN app_audit_logs a ON a.entity_id=t.id::text AND a.business_id=t.business_id AND a.action='legal.request' WHERE t.id=${x.id}`;
 if(!request)return fail('Solicitud no encontrada.',404);
 const kind=request.details.kind;
 const payment=x.action==='paid';
 if(payment?kind!=='refund'||request.previous?.action!=='approve':!!request.previous)return fail('Esta decisión ya fue registrada.',409);
 const decision={action:x.action,reason,version};
 if(payment)decision.amount=request.previous.amount;
 if(kind==='refund'&&x.action==='approve'){
  if(x.mode==='commercial'){
   const result=quote(x);
   if(!result||!result.refund)return fail('Verificá el período y los importes. Si hay trabajos sin terminar, revisá el caso individualmente.');
   Object.assign(decision,{amount:result.refund,calculation:{...result,base:x.amount,start:x.start,end:x.end,unused:x.unused,setup:x.setup,custom:x.custom}});
  }else if(x.mode==='manual'&&Number.isSafeInteger(x.amount)&&x.amount>0&&x.amount<=999999999999)decision.amount=x.amount;
  else return fail('Indicá el monto y el fundamento de la devolución.');
 }
 const status=x.action==='deny'?'closed':payment?'resolved':'in_progress';
 const reply=({approve:'Aprobada para gestión',deny:'Rechazada',paid:'Reintegro registrado'})[x.action]+(decision.amount?' · Gs. '+decision.amount:'')+' · '+reason;
 const rows=await sql`WITH t AS (UPDATE app_support_tickets SET status=${status},updated_at=clock_timestamp()
  WHERE id=${x.id} AND updated_at::text IS NOT DISTINCT FROM ${request.revision} RETURNING id,business_id),
  reply AS (INSERT INTO app_support_replies(ticket_id,author_user_id,message,is_admin) SELECT id,${user.id},${reply},true FROM t)
  INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
  SELECT business_id,${user.id},'legal.decision','ticket',id::text,${JSON.stringify(decision)}::jsonb FROM t RETURNING entity_id`;
 return rows.length?send(res,200,{ok:true}):fail('La solicitud cambió. Actualizá antes de continuar.',409);
}
module.exports={version,acceptance,quote,handle};
