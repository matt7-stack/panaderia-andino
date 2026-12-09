// MATTSYSTEM: Google Apps Script, MailApp only. Keep project private.
const MS_EVENTS=Object.freeze({"business_created":"Nuevo negocio registrado","business_updated":"Negocio actualizado","business_suspended":"Negocio desactivado","business_reactivated":"Negocio reactivado","business_archived":"Negocio archivado","user_created":"Nuevo usuario registrado","user_suspended":"Usuario desactivado","user_reactivated":"Usuario reactivado","user_archived":"Usuario archivado","user_access_issued":"Enlace de acceso emitido","user_access_revoked":"Enlaces de acceso revocados","sessions_revoked":"Sesiones revocadas","trial_started":"Prueba iniciada","trial_converted":"Prueba convertida","license_created":"Licencia registrada","license_updated":"Licencia modificada","license_deleted":"Licencia eliminada","license_activated":"Licencia activada o renovada","license_status_changed":"Estado de licencia modificado","license_payment":"Pago de licencia registrado","team_invited":"Integrante invitado","team_permissions":"Permisos del equipo modificados","team_suspended":"Integrante suspendido","team_reactivated":"Integrante reactivado","team_deleted":"Integrante eliminado","team_invitation_renewed":"Invitación del equipo renovada","team_authorization":"Decisión de autorización registrada","team_applied":"Solicitud marcada como aplicada","team_request":"Nueva solicitud de autorización","team_operation":"Operación del equipo completada","admin_browser_error":"Error en navegador de administración","database_error":"Error de conexión a base de datos","backup_error":"Fallo o integridad de respaldos","server_error":"Error de servidor","technical_repair_failed":"Reparación técnica sin resolver","connection_test":"Prueba de correo administrativo"});
const MS_CRITICAL=Object.freeze(["admin_browser_error","database_error","backup_error","server_error","technical_repair_failed"]);
const MS_RECIPIENT='mattsystemgestion@gmail.com';
function installRelay(){
 const props=PropertiesService.getScriptProperties();
 if(!props.getProperty('MS_ALERT_HMAC_KEY'))props.setProperty('MS_ALERT_HMAC_KEY',(Utilities.getUuid()+Utilities.getUuid()).replace(/-/g,'').toLowerCase());
 MailApp.getRemainingDailyQuota();
}
function msResult(id,status){return ContentService.createTextOutput(JSON.stringify({id,status})).setMimeType(ContentService.MimeType.JSON);}
function doGet(){return msResult(null,'not_allowed');}
function doPost(e){
 let id=null,lock=null,held=false;
 try{
  const raw=e&&e.postData&&e.postData.contents;
  if(typeof raw!=='string'||raw.length>1800)return msResult(null,'not_allowed');
  const envelope=JSON.parse(raw),payload=envelope.payload,signature=envelope.signature;
  const props=PropertiesService.getScriptProperties(),key=props.getProperty('MS_ALERT_HMAC_KEY');
  if(typeof payload!=='string'||payload.length>600||typeof signature!=='string'||!/^[a-f0-9]{64}$/.test(signature)||!key||!/^[a-f0-9]{64}$/i.test(key))return msResult(null,'not_allowed');
  const expected=Utilities.computeHmacSha256Signature(payload,key,Utilities.Charset.UTF_8).map(b=>('0'+(b&255).toString(16)).slice(-2)).join('');
  let diff=0;for(let i=0;i<64;i++)diff|=expected.charCodeAt(i)^signature.charCodeAt(i);
  if(diff!==0)return msResult(null,'not_allowed');
  const event=JSON.parse(payload),now=Date.now();
  if(event.v!==1||!Object.prototype.hasOwnProperty.call(MS_EVENTS,event.code)||typeof event.id!=='string'||!/^[a-f0-9]{64}$/.test(event.id)||!Number.isSafeInteger(event.ts)||Math.abs(now-event.ts)>300000||Object.keys(event).length!==4)return msResult(null,'not_allowed');
  id=event.id;
  lock=LockService.getScriptLock();held=lock.tryLock(1500);
  if(!held)return msResult(id,'busy');
  const eventKey='ms_receipt_'+id,existing=props.getProperty(eventKey);
  if(existing)return msResult(id,existing.endsWith('|accepted')?'duplicate':'unconfirmed');
  const today=Utilities.formatDate(new Date(now),'America/Asuncion','yyyyMMdd');
  const dayKey='ms_day_'+today,counts=JSON.parse(props.getProperty(dayKey)||'{"normal":0,"critical":0}');
  for(const [k,v] of Object.entries(props.getProperties())){
   if(k.startsWith('ms_receipt_')&&Number(v.split('|')[0])<now-172800000)props.deleteProperty(k);
   if(k.startsWith('ms_day_')&&k!==dayKey)props.deleteProperty(k);
  }
  const critical=MS_CRITICAL.includes(event.code);
  if(counts.normal+counts.critical>=90||(!critical&&counts.normal>=75)||(critical&&counts.critical>=15)||MailApp.getRemainingDailyQuota()<1)return msResult(id,'quota');
  // Reserve before sending; ambiguous outcomes never cause an automatic retry.
  if(critical)counts.critical++;else counts.normal++;
  props.setProperties({[dayKey]:JSON.stringify(counts),[eventKey]:String(now)+'|attempted'});
  const time=Utilities.formatDate(new Date(event.ts),'America/Asuncion','dd/MM/yyyy HH:mm:ss');
  const title=MS_EVENTS[event.code];
  MailApp.sendEmail({to:MS_RECIPIENT,subject:'MATTSYSTEM | '+(critical?'Alerta técnica | ':'Administración | ')+title,body:title+'\nFecha y hora (Paraguay): '+time+'\n\nIngresá a MATTSYSTEM con tu cuenta autorizada para consultar los detalles: https://mattsystem.vercel.app/\n\nEste correo no incluye datos privados de clientes ni credenciales.',name:'MATTSYSTEM'});
  props.setProperty(eventKey,String(now)+'|accepted');
  return msResult(id,'accepted');
 }catch(_){return msResult(id,'unconfirmed');}
 finally{if(held&&lock)lock.releaseLock();}
}
