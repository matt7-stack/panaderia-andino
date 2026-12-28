'use strict';
const crypto=require('node:crypto');
const {version:termsVersion}=require('./legal-py');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const signupIndustries=new Set(['despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','farmacias','distribuidoras']);
function config(env=process.env){
  if(env.MS_QA_ISOLATED==='1')return null;
  try{
    const url=new URL(env.MS_SIGNUP_PUBLIC_URL||'');
    if(env.MS_SELF_SIGNUP_ENABLED!=='true'||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')return null;
    const provider=env.MS_SIGNUP_PROVIDER||'resend';
    if(provider==='resend'&&env.MS_SIGNUP_RESEND_API_KEY&&env.MS_SIGNUP_FROM)return {provider,url:url.origin,from:env.MS_SIGNUP_FROM,key:env.MS_SIGNUP_RESEND_API_KEY};
    if(provider==='google-relay'){
      const relay=new URL(env.MS_SIGNUP_RELAY_URL||''),key=env.MS_SIGNUP_RELAY_SECRET||'';
      if(relay.origin!=='https://script.google.com'||!/^\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(relay.pathname)||relay.username||relay.password||relay.search||relay.hash||! /^[a-f0-9]{64}$/.test(key))return null;
      return {provider,url:url.origin,relay:relay.href,key};
    }
    return null;
  }catch{return null;}
}

// The relay receives only a signed fixed-purpose request, never a generic message or sender.
function relayPayload(cfg,email,token,now=Date.now()){
  const timestamp=String(Math.floor(now/1000)),message=['mattsystem-signup-v1',timestamp,email,token,cfg.url].join('\n');
  return {timestamp,email,token,origin:cfg.url,signature:crypto.createHmac('sha256',cfg.key).update(message).digest('hex')};
}
async function sendVerification(cfg,email,token,fetcher=fetch){
  if(process.env.MS_QA_ISOLATED==='1'&&fetcher===globalThis.fetch)throw new Error('mail disabled in QA');
  if(cfg.provider==='google-relay'){
    const response=await fetcher(cfg.relay,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(relayPayload(cfg,email,token)),signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error('mail unavailable');
    const result=await response.json();
    if(result?.ok!==true)throw new Error('mail unavailable');
    return;
  }
  const link=cfg.url+'/registro.html#verify='+token;
  const response=await fetcher('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json'},body:JSON.stringify({from:cfg.from,to:[email],subject:'Confirmá tu cuenta MATTSYSTEM',text:'Confirmá tu correo y creá tu contraseña: '+link+'\nEl enlace caduca en 30 minutos. Si no solicitaste este registro, ignorá este mensaje.'}),signal:AbortSignal.timeout(9000)});
  if(!response.ok)throw new Error('mail unavailable');
}
async function route(path,req,res,d){
  const {send,sameOrigin,db,setRequestContext,body,validEmail,validPassword,hashPassword,requestIp,notifyAdminEmail}=d;
  if(!sameOrigin(req))return send(res,403,{error:'Solicitud no permitida.'});
  const cfg=config();
  if(!cfg)return send(res,503,{error:'El registro en línea aún no está habilitado. Contactá al administrador para crear tu negocio.'});
  setRequestContext({bootstrapMode:true});
  const sql=db();
  if(path==='/api/auth/signup/catalog'&&req.method==='GET'){
    const r=await sql`SELECT public.app_self_signup_catalog() AS catalog`;
    return send(res,200,{...r[0].catalog,termsVersion});
  }
  if(path==='/api/auth/signup/start'&&req.method==='POST'){
    const x=body(req),email=String(x.email||'').trim().toLowerCase(),owner=String(x.owner||'').trim(),business=String(x.business||'').trim(),industry=String(x.industry||''),plan=String(x.plan||'');
    if(!signupIndustries.has(industry))return send(res,400,{error:'Seleccioná uno de los rubros disponibles.'});
    if(!validEmail(email)||owner.length<2||owner.length>120||business.length<2||business.length>120||x.trialConsent!==true||!Array.isArray(x.addons)||x.addons.length>20||x.addons.some(v=>typeof v!=='string'||!/^[a-z_]{1,60}$/.test(v)))return send(res,400,{error:'Revisá los datos y confirmá la prueba gratuita.'});
    if(x.termsVersion!==termsVersion)return send(res,409,{error:'Las condiciones cambiaron. Actualizá la página y revisá la versión vigente antes de iniciar la prueba.'});
    const address=requestIp(req);
    if(!address)return send(res,403,{error:'No pudimos verificar el origen de la solicitud.'});
    const token=crypto.randomBytes(32).toString('base64url'),ip=crypto.createHmac('sha256',cfg.key).update(address).digest('hex');
    const rows=await sql`SELECT public.app_self_signup_start_v2(${email},${owner},${business},${industry},${plan},${JSON.stringify([...new Set(x.addons)])}::jsonb,${hash(token)},${ip},${termsVersion}) AS result`;
    const result=rows[0]?.result;
    if(result==='invalid'||result==='invalid_plan')return send(res,400,{error:'El plan, rubro o complementos no son compatibles. Revisá tu selección.'});
    if(result==='terms_changed')return send(res,409,{error:'Las condiciones cambiaron. Actualizá la página antes de continuar.'});
    if(result==='disabled')return send(res,409,{error:'Actualmente no hay pruebas gratuitas disponibles.'});
    if(result==='limited')return send(res,429,{error:'Esperá unos minutos antes de solicitar otro enlace.'});
    if(result==='send'){
      try{await sendVerification(cfg,email,token);
      }catch{return send(res,503,{error:'No pudimos enviar el correo. Intentá nuevamente más tarde o contactá al administrador.'});}
    }
    return send(res,202,{message:'Si el correo está disponible para registrarse, recibirás un enlace para continuar. Revisá también correo no deseado.'});
  }
  if(path==='/api/auth/signup/confirm'&&req.method==='POST'){
    const x=body(req);
    if(typeof x.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.token)||!validPassword(x.password))return send(res,400,{error:'Enlace o contraseña no válidos. Usá entre 12 y 200 caracteres.'});
    const passwordHash=await hashPassword(x.password),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').slice(0,100);
    const rows=await sql`SELECT public.app_self_signup_confirm_v2(${hash(x.token)},${passwordHash},${system},${termsVersion}) AS result`;
    const result=rows[0]?.result;
    if(!result)return send(res,409,{error:'El enlace venció, ya fue utilizado o cambiaron las condiciones o el plan. Solicitá otro enlace o contactá al administrador.'});
    try{await notifyAdminEmail('business_created',result.businessId);}catch{}
    return send(res,201,{message:'Negocio creado. Ya podés iniciar sesión.',days:result.days});
  }
  return send(res,405,{error:'Método no permitido.'});
}
module.exports={config,route,relayPayload,sendVerification};
