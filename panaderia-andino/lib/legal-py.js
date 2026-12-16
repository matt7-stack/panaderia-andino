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
const docs={terms:'Términos y condiciones',privacy:'Privacidad',refund:'Reembolsos',cookies:'Cookies'};
async function schedule(sql){
 return sql`SELECT DISTINCT ON (entity_id) entity_id AS document,details->>'due' AS due,
  (details->>'due')::date <= (NOW() AT TIME ZONE 'America/Asuncion')::date AS overdue
  FROM app_audit_logs WHERE action='legal.review' AND business_id IS NULL
  ORDER BY entity_id,created_at DESC,id DESC`;
}
async function retention(sql){
 // Never purge. Count from the last period of coverage or confirmed cancellation.
 return sql`WITH coverage AS (
 SELECT l.business_id,l.id,l.status,l.expires_at,
  CASE WHEN l.status='cancelled' THEN COALESCE(
   (SELECT (a.created_at AT TIME ZONE 'America/Asuncion')::date FROM app_audit_logs a
    WHERE a.action='legal.cancelled' AND a.entity_id=l.id::text ORDER BY a.created_at DESC LIMIT 1),
   (l.updated_at AT TIME ZONE 'America/Asuncion')::date)
  ELSE l.expires_at END AS cutoff
 FROM app_licenses l WHERE LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'}))
 ), due AS (
 SELECT business_id,MAX(cutoff)+90 AS review FROM coverage
 GROUP BY business_id HAVING BOOL_AND(status IN ('cancelled','expired') OR
  (status='active' AND expires_at IS NOT NULL AND expires_at<(NOW() AT TIME ZONE 'America/Asuncion')::date))
  AND BOOL_AND(cutoff IS NOT NULL))
 SELECT b.name AS business,d.review::text AS due FROM due d JOIN businesses b ON b.id=d.business_id
 WHERE d.review<=(NOW() AT TIME ZONE 'America/Asuncion')::date ORDER BY d.review LIMIT 200`;
}
async function reminders(sql){
 const scheduled=await schedule(sql),late=scheduled.filter(r=>r.overdue&&Object.hasOwn(docs,r.document));
 const due=await retention(sql),alerts=[];
 if(late.length)alerts.push({title:'Centro legal · Documentos por revisar',message:late.map(r=>docs[r.document]).join(', ')+'. Actualizá la fecha al completar la revisión.'});
 if(due.length)alerts.push({title:'Centro legal · Conservación de datos',message:'Hay negocios que alcanzaron los 90 días. Revisá la conservación antes de tomar medidas.'});
 return alerts;
}
async function handle({req,res,user,sql,body,send,notifyPlatformAdmins}){
 const admin=user.is_platform_admin===true;
 if(!admin&&(!user.business_id||user.role!=='admin'))return send(res,403,{error:'Solo el titular del negocio puede acceder.'});
 const fail=(error,status=400)=>send(res,status,{error});
 if(req.method==='GET'){
  const requests=await sql`SELECT t.id,t.subject,t.status,t.created_at,t.message,b.name AS business,u.name AS author,
   a.details->>'kind' AS kind,a.details->>'license' AS license,l.plan,l.status AS license_status,l.expires_at::text AS expires,
   l.updated_at::text AS license_revision,
   (SELECT d.details FROM app_audit_logs d WHERE d.entity_id=a.entity_id AND d.action='legal.decision' ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS decision
   FROM app_support_tickets t JOIN app_audit_logs a ON a.entity_id=t.id::text AND a.business_id=t.business_id AND a.action='legal.request'
   JOIN businesses b ON b.id=t.business_id JOIN app_users u ON u.id=t.created_by
   LEFT JOIN app_licenses l ON l.business_id=t.business_id AND l.id::text=a.details->>'license'
   WHERE ${admin}::boolean OR (t.business_id=${user.business_id||null}::uuid AND t.created_by=${user.id})
   ORDER BY (t.status IN ('open','in_progress')) DESC,t.created_at DESC LIMIT 200`;
  const consents=admin?await sql`SELECT a.created_at,a.details,u.name AS author,b.name AS business FROM app_audit_logs a
   LEFT JOIN app_users u ON u.id=a.actor_user_id LEFT JOIN businesses b ON b.id=a.business_id
   WHERE a.action='legal.accepted' ORDER BY a.created_at DESC LIMIT 200`:[];
  const reviews=admin?await schedule(sql):[],due=admin?await retention(sql):[];
  const current=admin?[]:await sql`SELECT l.id,l.plan,l.expires_at::text AS expires,
    EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.action='legal.accepted' AND a.entity_id=l.id::text
    AND a.business_id=l.business_id AND a.actor_user_id=${user.id} AND a.details->>'version'=${version}) AS accepted
    FROM app_licenses l WHERE l.business_id=${user.business_id} AND l.status='active' AND NOT l.is_trial
    AND (l.expires_at IS NULL OR l.expires_at>=(NOW() AT TIME ZONE 'America/Asuncion')::date)
    AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'}))
    ORDER BY l.created_at DESC LIMIT 1`;
  return send(res,200,{requests,consents,reviews,due,current:current[0]||null,acceptance,version});
 }
 if(req.method!=='POST')return fail('Método no permitido.',405);
 const x=body(req);
 if(!x||typeof x!=='object'||Array.isArray(x))return fail('Solicitud inválida.');
 if(!admin){
  if(x.action==='accept'){
   if(x.accepted!==true||x.version!==version||typeof x.license!=='string')return fail('Revisá el documento vigente antes de aceptar.');
   const accepted=await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
    SELECT l.business_id,${user.id},'legal.accepted','license',l.id::text,${JSON.stringify({version,acceptance,step:'Confirmación del titular de licencia activa'})}::jsonb
    FROM app_licenses l WHERE l.business_id=${user.business_id} AND l.id::text=${x.license} AND l.status='active'
    AND NOT l.is_trial AND (l.expires_at IS NULL OR l.expires_at>=(NOW() AT TIME ZONE 'America/Asuncion')::date)
    AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'}))
    AND NOT EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.action='legal.accepted' AND a.entity_id=l.id::text AND a.actor_user_id=${user.id} AND a.details->>'version'=${version}) RETURNING id`;
   return accepted.length?send(res,201,{ok:true}):fail('La licencia o la aceptación cambió. Actualizá para verificar.',409);
  }
  if(typeof x.kind!=='string'||!Object.hasOwn(kinds,x.kind))return fail('Solicitud inválida.');
  const subject='Centro legal · '+kinds[x.kind];
  const message=String(x.message||'').trim().slice(0,500)||kinds[x.kind];
  const rows=await sql`WITH t AS (
   INSERT INTO app_support_tickets(business_id,created_by,subject,message)
   SELECT ${user.business_id},${user.id},${subject},${message}
   WHERE NOT EXISTS(SELECT 1 FROM app_support_tickets WHERE business_id=${user.business_id} AND created_by=${user.id} AND subject=${subject} AND status IN ('open','in_progress'))
   RETURNING id,business_id,created_by)
   INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   SELECT business_id,created_by,'legal.request','ticket',id::text,jsonb_build_object('kind',${x.kind}::text,'version',${version}::text,'license',
    (SELECT l.id FROM app_licenses l WHERE l.business_id=t.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=(NOW() AT TIME ZONE 'America/Asuncion')::date)) DESC,l.created_at DESC LIMIT 1))
   FROM t RETURNING entity_id`;
  if(!rows.length)return fail('Ya tenés una solicitud abierta de este tipo.',409);
  await notifyPlatformAdmins(user.business_id,'system_activity',subject,'Revisá la solicitud en Centro legal.').catch(()=>{});
  return send(res,201,{ok:true});
 }
 if(x.action==='review'){
  if(typeof x.document!=='string'||!Object.hasOwn(docs,x.document)||!Number.isFinite(day(x.due)))return fail('Documento o fecha no válidos.');
  const rows=await sql`INSERT INTO app_audit_logs(actor_user_id,action,entity_type,entity_id,details)
   SELECT ${user.id},'legal.review','document',${x.document},${JSON.stringify({due:x.due,version})}::jsonb
   WHERE ${x.due}::date>=(NOW() AT TIME ZONE 'America/Asuncion')::date RETURNING id`;
  return rows.length?send(res,200,{ok:true}):fail('Elegí hoy o una fecha futura.');
 }
 if(x.action==='quote'){
  const result=quote(x);
  return result?send(res,200,result):fail('Revisá las fechas, el importe o los trabajos pendientes.');
 }
 if(typeof x.id!=='string'||!['approve','deny','paid','cancel','completed'].includes(x.action)||!/^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.test(x.id))return fail('Decisión inválida.');
 const reason=typeof x.reason==='string'?x.reason.trim().slice(0,500):'';
 if(!reason)return fail('Indicá el motivo o referencia.');
 const [request]=await sql`SELECT a.details,t.status,t.updated_at::text AS revision,
  (SELECT d.details FROM app_audit_logs d WHERE d.entity_id=t.id::text AND d.action='legal.decision' ORDER BY d.created_at DESC,d.id DESC LIMIT 1) AS previous
  FROM app_support_tickets t JOIN app_audit_logs a ON a.entity_id=t.id::text AND a.business_id=t.business_id AND a.action='legal.request' WHERE t.id=${x.id}`;
 if(!request)return fail('Solicitud no encontrada.',404);
 const kind=request.details.kind;
 const payment=x.action==='paid',cancel=x.action==='cancel',completed=x.action==='completed';
 if(cancel||completed){
  if(request.previous?.action!=='approve'||request.status!=='in_progress'||x.confirm!==true)return fail('Primero aprobá la solicitud y confirmá la acción.',409);
  if(cancel&&(typeof x.revision!=='string'||kind!=='cancel'||!request.details.license||x.license!==request.details.license||!x.revision))return fail('Verificá la licencia asociada.',409);
  if(completed&&!['erase','cancel'].includes(kind))return fail('Este trámite no se puede cerrar manualmente.');
 }else if(payment?kind!=='refund'||request.previous?.action!=='approve':!!request.previous)return fail('Esta decisión ya fue registrada.',409);
 const decision={action:x.action,reason,version};
 if(payment)Object.assign(decision,{amount:request.previous.amount,calculation:request.previous.calculation});
 if(kind==='refund'&&x.action==='approve'){
  if(x.mode==='commercial'){
   const result=quote(x);
   if(!result||!result.refund)return fail('Verificá el período y los importes. Si hay trabajos sin terminar, revisá el caso individualmente.');
   Object.assign(decision,{amount:result.refund,calculation:{...result,base:x.amount,start:x.start,end:x.end,unused:x.unused,setup:x.setup,custom:x.custom}});
  }else if(x.mode==='manual'&&Number.isSafeInteger(x.amount)&&x.amount>0&&x.amount<=999999999999)decision.amount=x.amount;
  else return fail('Indicá el monto y el fundamento de la devolución.');
 }
 const status=x.action==='deny'?'closed':payment||cancel||completed?'resolved':'in_progress';
 const label=({approve:'Aprobada para gestión',deny:'Rechazada',paid:'Reintegro registrado',cancel:'Licencia cancelada',completed:'Gestión manual finalizada'})[x.action];
 const reply=label+(decision.amount?' · Gs. '+decision.amount:'')+' · '+reason;
 const rows=await sql`WITH target AS (
  SELECT id,business_id,created_by FROM app_support_tickets WHERE id=${x.id}
  AND updated_at::text IS NOT DISTINCT FROM ${request.revision} FOR UPDATE
 ), cancelled AS (
  UPDATE app_licenses l SET status='cancelled',updated_at=clock_timestamp() FROM target t
  WHERE ${cancel}::boolean AND l.id::text=${request.details.license||null} AND l.business_id=t.business_id
  AND l.updated_at::text=${cancel?x.revision:null} AND l.status IN ('active','suspended','pending')
  AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${process.env.LICENSE_SYSTEM_NAME||'Mattsystem'}))
  RETURNING l.id,l.business_id
 ), history AS (
  INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
  SELECT business_id,${user.id},'legal.cancelled','license',id::text,${JSON.stringify({ticket:x.id,version})}::jsonb FROM cancelled
 ), t AS (
  UPDATE app_support_tickets s SET status=${status},updated_at=clock_timestamp() FROM target
  WHERE s.id=target.id AND (NOT ${cancel}::boolean OR EXISTS(SELECT 1 FROM cancelled))
  RETURNING s.id,s.business_id,s.created_by
 ), notice AS (
  INSERT INTO app_notifications(business_id,user_id,type,title,message)
  SELECT business_id,created_by,'license_update','Centro legal · Solicitud actualizada',${label+'. Consultá el detalle en Mi cuenta.'} FROM t
 ),
  reply AS (INSERT INTO app_support_replies(ticket_id,author_user_id,message,is_admin) SELECT id,${user.id},${reply},true FROM t)
  INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
  SELECT business_id,${user.id},'legal.decision','ticket',id::text,${JSON.stringify(decision)}::jsonb FROM t RETURNING entity_id`;
 return rows.length?send(res,200,{ok:true}):fail('La solicitud cambió. Actualizá antes de continuar.',409);
}
module.exports={version,acceptance,quote,handle,reminders};
