'use strict';
const crypto=require('node:crypto');
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const clean=(v,max,optional=false)=>typeof v==='string'&&v.trim().length<=max&&(optional||v.trim())&&!/[\x00-\x1f\x7f-\x9f]/.test(v)?v.trim():null;
function eligible(u){return !!u?.business_id&&u.is_platform_admin!==true&&u.license_is_valid===true&&(u.role==='admin'||u.permissions?.['loyalty.operate']===true);}
function defaults(){return {enabled:false,name:'Cliente VIP',reward:'',target:5,expiryDays:0,palette:'gold'};}
function settings(row){return row?{enabled:row.enabled===true,name:row.name,reward:row.reward,target:Number(row.target),expiryDays:Number(row.expiry_days),palette:row.palette}:defaults();}
function parseSettings(o){
 if(!o||typeof o.enabled!=='boolean'||!Number.isInteger(o.target)||o.target<2||o.target>20||!Number.isInteger(o.expiryDays)||o.expiryDays<0||o.expiryDays>365||!['gold','purple','teal'].includes(o.palette))return null;
 const name=clean(o.name,40),reward=clean(o.reward,100);return name&&reward?{enabled:o.enabled,name,reward,target:o.target,expiryDays:o.expiryDays,palette:o.palette}:null;
}
function code(v){return typeof v==='string'&&/^VIP-[A-F0-9]{24}$/i.test(v.trim())?v.trim().toUpperCase():null;}
function requestInput(o){
 if(!o||!uuid(o.requestId))return null;
 if(o.action==='issue'){const name=clean(o.name??'',80,true);return name===null?null:{action:o.action,requestId:o.requestId,name};}
 const c=code(o.code);if(!c)return null;
 if(['share','revoke_share'].includes(o.action))return {action:o.action,requestId:o.requestId,code:c};
 if(o.action==='redeem')return {action:o.action,requestId:o.requestId,code:c};
 if(o.action==='void'&&uuid(o.eventId))return {action:o.action,requestId:o.requestId,code:c,eventId:o.eventId};
 if(o.action==='credit'&&['sale','visit'].includes(o.source)){const reference=clean(o.reference,100);return reference?{action:o.action,requestId:o.requestId,code:c,source:o.source,reference:reference.toUpperCase()}:null;}
 return null;
}
const messages={forbidden:'No tenés permiso para esta operación.',paused:'El programa de fidelidad está pausado.',not_found:'Tarjeta no encontrada.',request_conflict:'La solicitud ya corresponde a otra operación.',reference:'Ingresá una referencia válida.',sale_invalid:'No se encontró una venta cobrada válida en una sucursal autorizada.',duplicate_credit:'Esta compra o visita ya fue acreditada.',reward_pending:'Canjeá el premio antes de acumular otro sello.',not_ready:'La tarjeta todavía no alcanzó el premio.',sale_reversed:'Hay una venta anulada o no disponible. El dueño debe revisar y corregir sus sellos.',invalid_correction:'El sello no existe o ya fue corregido.'};
async function handle({sql,user,method,url,input}){
 const response=(status,data)=>({status,data});
 if(!eligible(user))return response(403,{error:'No tenés permiso para operar fidelidad.'});
 if(!['GET','PUT','POST'].includes(method))return response(405,{error:'Método no permitido.'});
 const bid=user.business_id,owner=user.role==='admin';
 const ent=await sql`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${bid} AND a.module_key='loyalty_cards' AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon' LIMIT 1`;
 if(!ent.length)return method==='GET'?response(200,{enabled:false}):response(403,{error:'El complemento no está habilitado.'});
 if(method==='GET'){
   const [program]=await sql`SELECT enabled,name,reward,target,expiry_days,palette FROM app_loyalty_programs WHERE business_id=${bid}`;
   const config=settings(program),requested=url.searchParams.get('code');
   if(!requested)return response(200,{enabled:true,canManage:owner,settings:config,canRecover:owner&&!program});
   const c=code(requested);if(!c)return response(400,{error:'Código de tarjeta inválido.'});
   if(!config.enabled&&!owner)return response(403,{error:'El programa está pausado.'});
   const [card]=await sql`SELECT id,code,display_name,program_name,reward,target,expiry_days,palette,balance,cycle,last_visit,active,public_token,
     (SELECT b.name FROM businesses b WHERE b.id=app_loyalty_cards.business_id) AS business_name,
     (SELECT CASE WHEN length(s.data#>>'{business,logo}')<=140000 AND s.data#>>'{business,logo}' ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN s.data#>>'{business,logo}' ELSE NULL END FROM app_state s WHERE s.business_id=app_loyalty_cards.business_id LIMIT 1) AS business_logo,
     (balance>0 AND balance<target AND expiry_days>0 AND last_visit<=now()-make_interval(days=>expiry_days)) AS expired
     FROM app_loyalty_cards WHERE business_id=${bid} AND code=${c} AND active`;
   if(!card)return response(404,{error:'Tarjeta no encontrada.'});
   const events=owner?await sql`SELECT e.id,e.event_type,e.delta,e.source_kind,e.reference,e.reward,e.cycle,e.created_at,
     (e.event_type='credit' AND NOT EXISTS(SELECT 1 FROM app_loyalty_events v WHERE v.business_id=e.business_id AND v.reversed_event_id=e.id)) AS can_void
     FROM app_loyalty_events e WHERE e.business_id=${bid} AND e.card_id=${card.id} ORDER BY e.created_at DESC,e.id DESC LIMIT 40`:[];
   return response(200,{enabled:true,canManage:owner,settings:config,card,events});
 }
 if(method==='PUT'){
   if(!owner)return response(403,{error:'Solo el dueño configura el programa.'});
   const v=parseSettings(input);if(!v)return response(400,{error:'Revisá las reglas del programa.'});
   const [saved]=await sql`INSERT INTO app_loyalty_programs(business_id,enabled,name,reward,target,expiry_days,palette,updated_by)
    VALUES(${bid},${v.enabled},${v.name},${v.reward},${v.target},${v.expiryDays},${v.palette},${user.id})
    ON CONFLICT(business_id) DO UPDATE SET enabled=EXCLUDED.enabled,name=EXCLUDED.name,reward=EXCLUDED.reward,target=EXCLUDED.target,expiry_days=EXCLUDED.expiry_days,palette=EXCLUDED.palette,updated_by=EXCLUDED.updated_by,updated_at=now()
    RETURNING enabled,name,reward,target,expiry_days,palette`;
   return response(200,{enabled:true,canManage:true,settings:settings(saved)});
 }
 const v=requestInput(input);if(!v)return response(400,{error:'Solicitud de fidelidad inválida.'});
 if(v.action==='issue'){
   if(!owner)return response(403,{error:'Solo el dueño puede emitir tarjetas.'});
   const newCode='VIP-'+crypto.randomBytes(12).toString('hex').toUpperCase();
   const [card]=await sql`INSERT INTO app_loyalty_cards(business_id,request_id,code,display_name,program_name,reward,target,expiry_days,palette,issued_by)
    SELECT ${bid},${v.requestId},${newCode},${v.name},name,reward,target,expiry_days,palette,${user.id} FROM app_loyalty_programs WHERE business_id=${bid} AND enabled
    ON CONFLICT(business_id,request_id) DO UPDATE SET request_id=EXCLUDED.request_id
    WHERE app_loyalty_cards.display_name=EXCLUDED.display_name RETURNING code`;
   if(!card)return response(409,{error:'Activá el programa o revisá la solicitud anterior.'});
   return response(200,{ok:true,code:card.code});
 }
 if(['share','revoke_share'].includes(v.action)){
   if(!owner)return response(403,{error:'Solo el dueño puede habilitar o quitar un enlace.'});
   const token=v.action==='share'?crypto.randomBytes(32).toString('hex'):null;
   const [card]=await sql`UPDATE app_loyalty_cards c SET public_token=CASE WHEN ${v.action}='share' THEN COALESCE(c.public_token,${token}) ELSE NULL END
    WHERE c.business_id=${bid} AND c.code=${v.code} AND c.active
    AND (${v.action}='revoke_share' OR EXISTS(SELECT 1 FROM app_loyalty_programs p WHERE p.business_id=c.business_id AND p.enabled))
    RETURNING public_token`;
   return card?response(200,{ok:true,code:v.code,publicToken:card.public_token}):response(409,{error:'Tarjeta no disponible o programa pausado.'});
 }
 if(v.action==='void'&&!owner)return response(403,{error:'Solo el dueño puede corregir sellos.'});
 const [row]=await sql`SELECT public.app_loyalty_action(${bid}::uuid,${v.requestId}::uuid,${v.action},${v.code},${v.source??null},${v.reference??null},${v.eventId??null}::uuid) AS result`;
 const result=row?.result;if(result?.ok)return response(200,result);
 return response(result?.error==='forbidden'?403:result?.error==='not_found'?404:409,{error:messages[result?.error]||'No se pudo completar la operación.'});
}
async function publicCard({sql,method,input,systemName}){
 if(method!=='POST')return {status:405,data:{error:'Método no permitido.'}};
 const token=input?.token;
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return {status:404,data:{error:'Tarjeta no disponible.'}};
 const [row]=await sql`SELECT public.app_loyalty_public_card(${token},${systemName}) AS card`;
 return row?.card?{status:200,data:{card:row.card}}:{status:404,data:{error:'Tarjeta no disponible.'}};
}
// Called only after a completed receipt has been committed or verified as a retry.
// A loyalty failure must never change a successful sale into a failed sale.
async function creditCompletedSale({sql,user,saleId,saleNumber,cardCode}){
 if(!cardCode)return null;
 try{
   if(!uuid(saleId)||!code(cardCode)||!saleNumber)return {ok:false,error:'Tarjeta o comprobante inválido.'};
   const result=await handle({sql,user,method:'POST',input:{action:'credit',requestId:saleId,code:cardCode,source:'sale',reference:saleNumber}});
   return result.status===200&&result.data?.ok===true?{ok:true,duplicate:result.data.duplicate===true}:{ok:false,error:result.data?.error||'No se acreditó el sello.'};
 }catch(_){return {ok:false,error:'No se pudo confirmar el sello. Podés acreditarlo con el comprobante.'};}
}
module.exports={creditCompletedSale,publicCard,eligible,defaults,settings,parseSettings,code,requestInput,handle};
