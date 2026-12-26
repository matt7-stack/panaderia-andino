'use strict';
const crypto=require('node:crypto');
const EVENTS=Object.freeze({"business_created":"Nuevo negocio registrado","business_updated":"Negocio actualizado","business_suspended":"Negocio desactivado","business_reactivated":"Negocio reactivado","business_archived":"Negocio archivado","user_created":"Nuevo usuario registrado","user_suspended":"Usuario desactivado","user_reactivated":"Usuario reactivado","user_archived":"Usuario archivado","user_access_issued":"Enlace de acceso emitido","user_access_revoked":"Enlaces de acceso revocados","sessions_revoked":"Sesiones revocadas","trial_started":"Prueba iniciada","trial_converted":"Prueba convertida","license_created":"Licencia registrada","license_updated":"Licencia modificada","license_deleted":"Licencia eliminada","license_activated":"Licencia activada o renovada","license_status_changed":"Estado de licencia modificado","license_payment":"Pago de licencia registrado","team_invited":"Integrante invitado","team_permissions":"Permisos del equipo modificados","team_suspended":"Integrante suspendido","team_reactivated":"Integrante reactivado","team_deleted":"Integrante eliminado","team_invitation_renewed":"Invitación del equipo renovada","team_authorization":"Decisión de autorización registrada","team_applied":"Solicitud marcada como aplicada","team_request":"Nueva solicitud de autorización","team_operation":"Operación del equipo completada","admin_browser_error":"Error en navegador de administración","database_error":"Error de conexión a base de datos","backup_error":"Fallo o integridad de respaldos","server_error":"Error de servidor","technical_repair_failed":"Reparación técnica sin resolver","connection_test":"Prueba de correo administrativo"});
const CRITICAL=new Set(["admin_browser_error","database_error","backup_error","server_error","technical_repair_failed"]);
const RECIPIENT='mattsystemgestion@gmail.com';
function configured(env=process.env){
 if(env.MS_QA_ISOLATED==='1'||env.VERCEL_ENV!=='production')return null;
 const url=String(env.MS_ALERT_RELAY_URL||'');
 const secret=String(env.MS_ALERT_HMAC_KEY||'');
 if(!/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)||!/^[a-f0-9]{64}$/i.test(secret))return null;
 return {url,secret};
}
function adminEmailStatus(env=process.env){return {configured:!!configured(env),recipient:RECIPIENT,provider:'Google MailApp',deliveryVerified:false};}
function teamOwnerEvent(command,result){
 if(!result||typeof result!=='object'||result.error)return null;
 if(['decide','mark_applied'].includes(command)&&result.request)return command==='decide'?'team_authorization':'team_applied';
 if(!result.member&&result.ok!==true&&result.deleted!==true)return null;
 return ({invite:'team_invited',update:'team_permissions',suspend:'team_suspended',reactivate:'team_reactivated',delete:'team_deleted',reinvite:'team_invitation_renewed'})[command]||null;
}
function teamMemberEvent(command,action,result){
 if(!result||typeof result!=='object'||result.error)return null;
 if(command==='submit'&&result.request)return 'team_request';
 if(command!=='execute'||result.ok!==true)return null;
 return ({'business.create':'business_created','business.rename':'business_updated','user.set_active':'team_operation','license.reference':'license_updated','price.monthly':'team_operation','commercial.stage':'team_operation','commercial.estimate':'team_operation','support.status':'team_operation','technical.draft_title':'team_operation','contract.title':'team_operation','addon.description':'team_operation'})[action]||null;
}
function createNotifier({env=process.env,fetcher=globalThis.fetch,now=Date.now,logger=console}={}){
 const recent=new Map();
 return async function notify(code,resource,sharedDeadline){
  if(!Object.hasOwn(EVENTS,code))return 'ignored';
  if(process.env.MS_QA_ISOLATED==='1'&&fetcher===globalThis.fetch)return 'disabled';
  const config=configured(env);if(!config)return 'disabled';
  try{
   const ts=now(),critical=CRITICAL.has(code),test=code==='connection_test';
   const bucket=critical?Math.floor(ts/900000):test?Math.floor(ts/600000):null;
   const stable=typeof resource==='string'&&/^[a-f0-9-]{36}$/i.test(resource)?resource:crypto.randomUUID();
   const id=crypto.createHash('sha256').update(code+'|'+(bucket===null?stable:String(bucket))).digest('hex');
   if(bucket!==null){
    if(recent.has(id))return recent.get(id).status==='accepted'?'duplicate':'unconfirmed';
    recent.set(id,{ts,status:'unconfirmed'});
    for(const [key,value] of recent)if(ts-value.ts>1800000)recent.delete(key);
   }
   // Never send names, tenant identifiers, emails, credentials or raw error text.
   const payload=JSON.stringify({v:1,code,id,ts});
   const signature=crypto.createHmac('sha256',config.secret).update(payload).digest('hex');
   const signal=sharedDeadline||AbortSignal.timeout(6500);
   let response=await fetcher(config.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({payload,signature}),redirect:'manual',signal});
   if([302,303].includes(response.status)){
    let url;try{url=new URL(response.headers.get('location'));}catch(_){return 'unconfirmed';}
    if(url.protocol!=='https:'||url.hostname!=='script.googleusercontent.com'||url.username||url.password||url.port)return 'unconfirmed';
    response=await fetcher(url.toString(),{method:'GET',redirect:'error',signal});
   }
   if(!response.ok){logger.warn('Administrative email not confirmed',code,'http');return 'unconfirmed';}
   const result=await response.json();
   // Older relays explicitly reject an unknown code before attempting mail.
   // Only then reuse the existing generic admin-browser alert; never retry an ambiguous delivery.
   if(code==='technical_repair_failed'&&result?.id===null&&result.status==='not_allowed'&&!signal.aborted){
    const fallback=await notify('admin_browser_error',undefined,signal);
    const status=fallback==='accepted'?'compat_accepted':fallback==='duplicate'?'compat_duplicate':fallback;
    if(bucket!==null)recent.set(id,{ts,status:['compat_accepted','compat_duplicate'].includes(status)?'accepted':status});
    logger.info('Administrative repair email compatibility result',status);
    return status;
   }
   const status=result?.id===id&&['accepted','duplicate','quota','unconfirmed','busy'].includes(result.status)?result.status:'unconfirmed';
   if(bucket!==null)recent.set(id,{ts,status:status==='duplicate'?'accepted':status});
   logger.info('Administrative email result',code,status);
   return status;
  }catch(_){logger.warn('Administrative email not confirmed',code,'transport');return 'unconfirmed';}
 };
}
const notifyAdminEmail=createNotifier();
module.exports={EVENTS,CRITICAL,configured,adminEmailStatus,teamOwnerEvent,teamMemberEvent,createNotifier,notifyAdminEmail};
