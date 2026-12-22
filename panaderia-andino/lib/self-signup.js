'use strict';
const crypto=require('node:crypto');
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function config(env=process.env){
  try{
    const url=new URL(env.MS_SIGNUP_PUBLIC_URL||'');
    if(env.MS_SELF_SIGNUP_ENABLED!=='true'||!env.MS_SIGNUP_RESEND_API_KEY||!env.MS_SIGNUP_FROM||url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/')return null;
    return {url:url.origin,from:env.MS_SIGNUP_FROM,key:env.MS_SIGNUP_RESEND_API_KEY};
  }catch{return null;}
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
    return send(res,200,r[0].catalog);
  }
  if(path==='/api/auth/signup/start'&&req.method==='POST'){
    const x=body(req),email=String(x.email||'').trim().toLowerCase(),owner=String(x.owner||'').trim(),business=String(x.business||'').trim(),industry=String(x.industry||''),plan=String(x.plan||'');
    if(!validEmail(email)||owner.length<2||owner.length>120||business.length<2||business.length>120||x.trialConsent!==true||!Array.isArray(x.addons)||x.addons.length>20||x.addons.some(v=>typeof v!=='string'||!/^[a-z_]{1,60}$/.test(v)))return send(res,400,{error:'Revisá los datos y confirmá la prueba gratuita.'});
    const address=requestIp(req);
    if(!address)return send(res,403,{error:'No pudimos verificar el origen de la solicitud.'});
    const token=crypto.randomBytes(32).toString('base64url'),ip=crypto.createHmac('sha256',cfg.key).update(address).digest('hex');
    const rows=await sql`SELECT public.app_self_signup_start(${email},${owner},${business},${industry},${plan},${JSON.stringify([...new Set(x.addons)])}::jsonb,${hash(token)},${ip}) AS result`;
    const result=rows[0]?.result;
    if(result==='invalid'||result==='invalid_plan')return send(res,400,{error:'El plan, rubro o complementos no son compatibles. Revisá tu selección.'});
    if(result==='disabled')return send(res,409,{error:'Actualmente no hay pruebas gratuitas disponibles.'});
    if(result==='limited')return send(res,429,{error:'Esperá unos minutos antes de solicitar otro enlace.'});
    if(result==='send'){
      const link=cfg.url+'/registro.html#verify='+token;
      try{
        const response=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+cfg.key,'Content-Type':'application/json'},body:JSON.stringify({from:cfg.from,to:[email],subject:'Confirmá tu cuenta MATTSYSTEM',text:'Confirmá tu correo y creá tu contraseña: '+link+'\nEl enlace caduca en 30 minutos. Si no solicitaste este registro, ignorá este mensaje.'}),signal:AbortSignal.timeout(9000)});
        if(!response.ok)throw new Error('mail unavailable');
      }catch{return send(res,503,{error:'No pudimos enviar el correo. Intentá nuevamente más tarde o contactá al administrador.'});}
    }
    return send(res,202,{message:'Si el correo está disponible para registrarse, recibirás un enlace para continuar. Revisá también correo no deseado.'});
  }
  if(path==='/api/auth/signup/confirm'&&req.method==='POST'){
    const x=body(req);
    if(typeof x.token!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(x.token)||!validPassword(x.password))return send(res,400,{error:'Enlace o contraseña no válidos. Usá entre 12 y 200 caracteres.'});
    const passwordHash=await hashPassword(x.password),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').slice(0,100);
    const rows=await sql`SELECT public.app_self_signup_confirm(${hash(x.token)},${passwordHash},${system}) AS result`;
    const result=rows[0]?.result;
    if(!result)return send(res,409,{error:'El enlace venció, ya fue utilizado o el plan dejó de estar disponible. Solicitá otro enlace o contactá al administrador.'});
    try{await notifyAdminEmail('business_created',result.businessId);}catch{}
    return send(res,201,{message:'Negocio creado. Ya podés iniciar sesión.',days:result.days});
  }
  return send(res,405,{error:'Método no permitido.'});
}
module.exports={config,route};
