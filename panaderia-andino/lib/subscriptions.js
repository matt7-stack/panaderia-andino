'use strict';
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const KINDS=new Set(['activation','renewal','plan_change','addons_change','cancel','help']);
const PAYMENT=new Set(['activation','renewal']);
const MAX=1100000;
const MAGIC={'image/jpeg':'ffd8ff','image/png':'89504e470d0a1a0a','application/pdf':'255044462d'};
function validateProof(mime,base64){
  if(!Object.hasOwn(MAGIC,mime)||typeof base64!=='string'||base64.length>Math.ceil(MAX/3)*4||base64.length<12||!/^[A-Za-z0-9+/]+={0,2}$/.test(base64))return false;
  const bytes=Buffer.from(base64,'base64');
  return bytes.length>=8&&bytes.length<=MAX&&bytes.toString('base64')===base64&&bytes.subarray(0,MAGIC[mime].length/2).toString('hex')===MAGIC[mime];
}
function selection(input){
 if(input===undefined||input===null)return {};
 if(typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['plan','cycle','timing','addons'].includes(k)))return null;
 if(input.plan!==undefined&&!['basic','professional','enterprise'].includes(input.plan))return null;
 if(input.cycle!==undefined&&!['monthly','annual'].includes(input.cycle))return null;
 if(input.timing!==undefined&&!['preserve','immediate'].includes(input.timing))return null;
 if(input.addons!==undefined&&(!Array.isArray(input.addons)||input.addons.length>20||input.addons.some(k=>typeof k!=='string'||!/^[a-z][a-z0-9_]{0,40}$/.test(k))))return null;
 return input;
}
const errors={
 invalid:[400,'Revisá los datos y el archivo. Se aceptan JPEG, PNG y PDF de hasta 1,1 MB.'],
 no_instructions:[409,'El administrador todavía no configuró los datos de transferencia.'],
 changed:[409,'Cambió la suscripción, el precio o el historial de pagos. Actualizá y revisá con el administrador antes de continuar.'],
 pending:[409,'Ya existe una solicitud pendiente. Esperá la respuesta del administrador.'],
 duplicate:[409,'Este comprobante o referencia ya figura en una solicitud activa o aprobada.'],
 not_found:[404,'No se encontró la solicitud.']
};
async function route(path,req,res,d){
 const {send,authenticated,db,body,notifyPlatformAdmins,notifyAdminEmail,url}=d;
 const platform=path.startsWith('/api/admin/');
 const actor=await authenticated(req,res,platform,true);
 if(!actor)return;
 if(!platform&&(actor.is_platform_admin===true||actor.role!=='admin'||!actor.business_id))return send(res,403,{error:'Solo el dueño del negocio puede gestionar su suscripción.'});
 const sql=db(),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
 const errorResult=r=>{const [status,error]=errors[r?.error]||[503,'No se pudo completar la solicitud.'];return send(res,status,{error,code:r?.error||'unavailable'});};
 try{
  if((path==='/api/subscription'&&!platform||path==='/api/admin/subscription-requests')&&req.method==='GET'){
   let choice;try{choice=selection(JSON.parse(url?.searchParams.get('selection')||'{}'));}catch{return errorResult({error:'invalid'});}
   if(!choice)return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_overview_v2(${system},${platform},${JSON.stringify(choice)}::jsonb) AS data`;
   return send(res,200,rows[0].data);
  }
  if(path==='/api/admin/subscription-manual'&&req.method==='GET'){
   const bid=url.searchParams.get('businessId');let choice;try{choice=selection(JSON.parse(url.searchParams.get('selection')||'{}'));}catch{return errorResult({error:'invalid'});}
   if(!UUID.test(bid||'')||!choice)return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_admin_quote_v2(${bid}::uuid,${system},${JSON.stringify(choice)}::jsonb) AS data`;
   return rows[0]?.data?send(res,200,{quote:rows[0].data}):errorResult({error:'changed'});
  }
  if(path==='/api/admin/subscription-manual'&&req.method==='POST'){
   const x=body(req)||{},choice=selection(x.selection);
   if(!UUID.test(x.id||'')||!UUID.test(x.businessId||'')||!choice||!['transferencia','efectivo'].includes(x.method)||x.confirmed!==true||!/^[a-f0-9]{64}$/.test(x.quoteId||'')||typeof x.reference!=='string'||!x.reference.trim()||x.reference.length>120||!validateProof(x.mime,x.base64))return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_manual_v2(${x.id}::uuid,${x.businessId}::uuid,${system},${JSON.stringify(choice)}::jsonb,${x.quoteId},${x.reference},${x.mime},${x.base64},true,${x.method}) AS data`;
   const r=rows[0]?.data;if(!r||r.error)return errorResult(r);
   if(r.paymentId&&!r.replayed){try{await notifyAdminEmail('license_payment',r.paymentId);}catch{}}
   return send(res,r.replayed?200:201,r);
  }
  if(path==='/api/subscription'&&req.method==='POST'){
   const x=body(req)||{},kind=x.kind,choice=selection(x.selection);
   if(!choice)return errorResult({error:'invalid'});
   if(!UUID.test(x.id||'')||!KINDS.has(kind)||typeof x.message!=='string'||x.message.length>1500)return errorResult({error:'invalid'});
   if(PAYMENT.has(kind)&&(!/^[a-f0-9]{64}$/.test(x.quoteId||'')||typeof x.reference!=='string'||!x.reference.trim()||x.reference.length>120||x.confirmed!==true||!validateProof(x.mime,x.base64)))return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_submit_v2(${x.id}::uuid,${system},${kind},${PAYMENT.has(kind)?x.quoteId:null},${PAYMENT.has(kind)?x.reference:null},${x.message},${PAYMENT.has(kind)?x.mime:null},${PAYMENT.has(kind)?x.base64:null},${JSON.stringify(choice)}::jsonb) AS data`;
   const r=rows[0]?.data;if(!r||r.error)return errorResult(r);
   if(!r.replayed){try{await notifyPlatformAdmins(actor.business_id,'system_activity','Solicitud de suscripción','Un negocio envió una solicitud de suscripción. Revisá el apartado Suscripciones.');}catch{}}
   return send(res,r.replayed?200:201,r);
  }
  if(path==='/api/admin/subscription-requests'&&req.method==='PATCH'){
   const x=body(req)||{};
   if(!UUID.test(x.id||'')||!['approve','reject','resolve'].includes(x.action)||typeof x.note!=='string'||x.note.length>1500||
     (x.action==='approve'&&x.confirmed!==true)||(x.action!=='approve'&&x.note.trim().length<3))return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_review_v2(${x.id}::uuid,${system},${x.action},${x.note},${x.confirmed===true},${/^[a-f0-9]{64}$/.test(x.reviewQuote||'')?x.reviewQuote:null}) AS data`;
   const r=rows[0]?.data;if(!r||r.error)return errorResult(r);
   if(r.paymentId&&!r.replayed){try{await notifyAdminEmail('license_payment',r.paymentId);}catch{}}
   return send(res,200,r);
  }
  if(path==='/api/admin/subscription-instructions'&&req.method==='PUT'){
   const x=body(req)||{};if(typeof x.instructions!=='string'||x.instructions.length>1500)return errorResult({error:'invalid'});
   const rows=await sql`SELECT public.app_subscription_set_instructions(${x.instructions}) AS ok`;
   return rows[0]?.ok===true?send(res,200,{ok:true}):errorResult({error:'invalid'});
  }
  if(['/api/admin/subscription-proof','/api/subscription-proof'].includes(path)&&req.method==='GET'){
   const id=url.searchParams.get('id');if(!UUID.test(id||''))return errorResult({error:'invalid'});
   const rows=platform?await sql`SELECT public.app_subscription_proof(${id}::uuid) AS data`:await sql`SELECT public.app_subscription_owner_proof(${id}::uuid) AS data`;
   return rows[0]?.data?send(res,200,rows[0].data,{'Cache-Control':'private, no-store, max-age=0'}):errorResult({error:'not_found'});
  }
  return send(res,405,{error:'Método no permitido.'});
 }catch(e){
  if(e.code==='42883'||e.code==='42P01')return send(res,503,{error:'La gestión de suscripciones todavía no está habilitada en este entorno.'});
  if(e.code==='42501')return send(res,403,{error:'No tenés permiso para esta operación.'});
  if(e.code==='23505'||e.code==='40001')return errorResult({error:'changed'});
  throw e;
 }
}
module.exports={route,validateProof};
