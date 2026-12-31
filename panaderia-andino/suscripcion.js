'use strict';
const $=id=>document.getElementById(id),status=$('status'),dashboard=$('dashboard'),login=$('login');
const labels={activation:'Activación del plan',renewal:'Renovación',plan_change:'Cambio de plan',addons_change:'Cambio de complementos',cancel:'No renovar',help:'Consulta',basic:'Básico',professional:'Profesional',enterprise:'Empresa',pending:'Pendiente de revisión',approved:'Pago aprobado',rejected:'Rechazada',resolved:'Atendida',withdrawn:'Retirada'};
const fmt=v=>'Gs. '+Number(v||0).toLocaleString('es-PY',{maximumFractionDigits:0});
const el=(tag,txt,cls)=>{const node=document.createElement(tag);if(txt!==undefined)node.textContent=String(txt);if(cls)node.className=cls;return node;};
const translatable=node=>{node.dataset.msI18n='true';return node;};
const show=(id,yes)=>{$(id).hidden=!yes;};
let choice={},quote=null,actor=null,proofAttempt=null,noteAttempt=null,generation=0,loading=false,sending=false;
const msg=text=>status.textContent=text||'';
async function api(path,method='GET',data){const res=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(method==='GET'?{signal:typeof AbortSignal.timeout==='function'?AbortSignal.timeout(10000):undefined}:{}),...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const json=await res.json().catch(()=>({}));if(!res.ok){let e=Error(json.error||'No se pudo completar la solicitud.');e.status=res.status;e.code=json.code;throw e;}return json;}
function drawHistory(items){const root=$('history');root.replaceChildren();if(!items.length){root.append(translatable(el('p','Todavía no hay solicitudes.')));return;}for(const r of items){const item=el('div',undefined,'item'),row=el('div',undefined,'row'),badge=translatable(el('span',labels[r.status]||r.status,'badge'));badge.dataset.status=r.status;row.append(translatable(el('strong',labels[r.kind]||r.kind)),badge);item.append(row,el('p',new Date(r.created_at).toLocaleString('es-PY')));if(r.amount!=null)item.append(el('p',fmt(r.amount)+' · Ref. '+r.reference));if(r.message)item.append(el('p',r.message));if(r.review_note)item.append(el('p','Administrador: '+r.review_note));if(r.status==='approved')item.append(translatable(el('p','El ingreso y la suscripción fueron registrados. Volvé a iniciar sesión si tu acceso estaba vencido.')));if(r.proof_mime){const b=el('button','Ver comprobante','small secondary');b.type='button';b.addEventListener('click',async()=>{try{const p=await api('/api/subscription-proof?id='+encodeURIComponent(r.id));const ext={'image/jpeg':'jpg','image/png':'png','application/pdf':'pdf'}[p.mime];if(!ext)throw Error('Formato no permitido.');const link=el('a'),url=URL.createObjectURL(new Blob([Uint8Array.from(atob(p.base64.replace(/\s/g,'')),c=>c.charCodeAt(0))],{type:p.mime}));link.href=url;link.download='comprobante-'+r.id+'.'+ext;link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);}catch(e){msg(e.message);}});item.append(b);}root.append(item);}}
// A quote is private to the authenticated account and usable only after a fresh
// successful read. Do not leave old bank details visible when loading fails.
function clearQuote(){
 quote=null;
 for(const id of ['quote','noQuote','waiting','transfer','noInstructions','paymentKind'])show(id,false);
 for(const id of ['paymentKind','plan','period','amount','breakdown','expires','instructions','quoteDates','quoteLimits','quoteModules'])$(id).textContent='';
 $('paymentTitle').textContent='Pago de suscripción';
}
function syncControls(){
 $('refresh').disabled=loading||sending;
 for(const id of ['proofForm','requestForm'])for(const b of $(id).querySelectorAll('button'))b.disabled=loading||sending;
}
function resetDashboard(){
 generation++;choice={};show('contractChoice',false);show('licenseSummary',false);actor=null;proofAttempt=null;noteAttempt=null;loading=false;sending=false;clearQuote();
 $('history').replaceChildren();$('paymentHistory')?.replaceChildren();$('business').textContent='Tu negocio';$('identity').textContent='';
 $('proofForm').reset();$('requestForm').reset();changeKind();syncControls();show('dashboard',false);
}
function validQuote(q){
 return !!q&&['activation','renewal'].includes(q.kind)&&typeof q.plan==='string'&&
  /^[a-f0-9]{64}$/.test(q.quoteId||'')&&Number.isSafeInteger(q.amount)&&q.amount>0&&
  Number.isInteger(q.months)&&q.months>=1&&q.months<=60&&
  (q.kind!=='activation'||(Number.isSafeInteger(q.setup)&&q.setup>=0&&Number.isSafeInteger(q.monthly)&&q.monthly>0&&
  (q.model==='first_month_included'?[1,12].includes(q.months)&&Number.isSafeInteger(q.firstRecurring)&&q.firstRecurring>=0&&q.amount===q.setup+q.firstRecurring&&!!q.selection&&!!q.startsAt&&!!q.nextDue:
  q.months===1&&q.amount===q.setup+q.monthly)));
}
function drawChoice(data,pending){
 const isTrial=data.license?.trial===true||data.license?.unlicensed===true,plans=data.plans||[],addons=window.MattsystemAddonRecommendations?.order(data.addons||[],data.industry)||data.addons||[];
 const names=new Map((data.moduleCatalog||[]).map(x=>[x.key,x.name]));
 show('contractChoice',isTrial&&plans.length>0&&!pending);
 show('licenseSummary',!!data.license);
 if(data.license){
  const l=data.license,permanent=l.cycle==='permanent',days=l.trial&&l.expiresAt?Math.max(0,Math.round((Date.parse(l.expiresAt+'T00:00:00Z')-Date.parse(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())+'T00:00:00Z'))/86400000)):0;
  $('licenseModules').textContent=Array.isArray(l.modules)&&!l.trial?'Funciones activas: '+l.modules.map(k=>names.get(k)||k).join(', '):'';
  document.querySelector('h1').textContent=permanent?'Mi licencia':'Mi suscripción';
  $('licenseState').textContent=(labels[l.plan]||l.plan)+' · '+(l.unlicensed?'Sin licencia · Elegí tu plan':l.trial?(l.status==='expired'?'Prueba vencida':'Prueba gratuita'+(Number.isFinite(days)?' · '+(days===0?'Vence hoy':days+' días restantes'):'')):permanent?'Licencia permanente':l.status==='active'?'Activa':'Vencida')+(l.expiresAt?' · Vencimiento: '+l.expiresAt:'')+(permanent&&Number(l.monthly)>0?' · Servicios recurrentes: '+fmt(l.monthly)+'/mes':'')+(l.activatedAt?' · Activación: '+l.activatedAt:'');
 }
 if(!isTrial||!plans.length||pending)return;
 const selected=quote?.selection||choice;
 const p=$('contractPlan');p.replaceChildren();for(const x of plans)p.add(new Option(x.name+' · '+fmt(x.setup),x.key));
 p.value=selected.plan||data.license.plan;p.disabled=quote?.fixedQuote===true;
 $('contractCycle').value=selected.cycle||'monthly';$('contractCycle').disabled=quote?.fixedQuote===true;$('contractTiming').value=selected.timing||'preserve';$('contractTiming').disabled=!!data.license.unlicensed;
 const root=$('contractAddons');root.replaceChildren(el('legend','Complementos'));
 for(const a of addons){const label=el('label',undefined,'checkbox'),input=el('input');input.type='checkbox';input.value=a.key;input.checked=(selected.addons||[]).includes(a.key);input.disabled=quote?.fixedQuote===true;label.append(input,el('span',a.name+(window.MattsystemAddonRecommendations?' · '+window.MattsystemAddonRecommendations.recommendation(data.industry,a.key).label:'')));root.append(label);}
}
function drawPayments(payments){
 const root=$('paymentHistory');if(!root)return;root.replaceChildren();
 if(!payments?.length){root.append(el('p','Todavía no hay cobros registrados.'));return;}
 for(const p of payments){const item=el('div',undefined,'item');item.append(el('strong',fmt(p.amount)+(p.voided_at?' · Anulado':'')),el('p',new Date(p.paid_at).toLocaleDateString('es-PY',{timeZone:'America/Asuncion'})));
 if(p.period_start||p.period_end)item.append(el('p','Período: '+(p.period_start||'—')+' a '+(p.period_end||'—')));
 if(p.reference)item.append(el('p','Ref. '+p.reference));root.append(item);}
}
function render(data){
 if(!data||!Array.isArray(data.requests)||typeof data.instructions!=='string'||(data.quote!=null&&!validQuote(data.quote)))throw Error('No se pudo verificar la cotización. Actualizá antes de transferir.');
 quote=data.quote||null;
 // A previously ambiguous submission may already be in the server history.
 if(proofAttempt&&data.requests.some(r=>r.id===proofAttempt.id)){proofAttempt=null;$('proofForm').reset();}
 if(noteAttempt&&data.requests.some(r=>r.id===noteAttempt.id)){noteAttempt=null;$('requestForm').reset();changeKind();}
 const pending=data.requests.some(r=>r.status==='pending'&&['activation','renewal'].includes(r.kind));
 drawChoice(data,pending);
 show('quote',!!quote);show('noQuote',!quote&&!pending);show('waiting',pending);
 show('transfer',!!quote&&!!data.instructions&&!pending);show('noInstructions',!!quote&&!data.instructions&&!pending);show('paymentKind',!!quote);
 $('paymentTitle').textContent=quote?.kind==='activation'?'Contratar mi plan':quote?'Renovar suscripción':'Pago de suscripción';
 if(quote){
  $('paymentKind').textContent=quote.kind==='activation'?'Primer pago':'Renovación';$('plan').textContent=labels[quote.plan]||quote.plan;
  $('period').textContent=quote.months===1?'Mensual':quote.months===12?'Anual':quote.months+' meses';$('amount').textContent=fmt(quote.amount);
  $('breakdown').textContent=quote.kind==='activation'?(quote.model==='first_month_included'?'Alta (primer mes del plan incluido): '+fmt(quote.setup)+' · '+(quote.months===12?'11 meses restantes y complementos anuales: ':'Complementos del primer mes: ')+fmt(quote.firstRecurring)+' · Próxima cuota: '+fmt(quote.months===12?quote.annual:quote.monthly):'Activación: '+fmt(quote.setup)+' · Primer mes: '+fmt(quote.monthly)):'Cargo por el período contratado.';
  $('expires').textContent=quote.expiresAt?'Vencimiento actual: '+quote.expiresAt:'';
  $('quoteDates').textContent=quote.startsAt?'Período pagado desde '+quote.startsAt+' · Próximo vencimiento '+quote.nextDue+' (fechas previstas al aprobar).':'';
  $('quoteLimits').textContent=quote.userLimit||quote.deviceLimit?'Usuarios: '+(quote.userLimit??'Sin límite')+' · Dispositivos: '+(quote.deviceLimit??'Sin límite'):'';
  $('quoteModules').textContent=Array.isArray(quote.modules)?'Funciones: '+quote.modules.map(k=>(data.moduleCatalog||[]).find(m=>m.key===k)?.name||k.replaceAll('_',' ')).join(', '):'';
 }
 $('instructions').textContent=quote&&!pending?data.instructions:'';drawHistory(data.requests);drawPayments(data.payments);
}
function sessionExpired(){resetDashboard();show('login',true);msg('Ingresá con una cuenta de dueño de negocio.');}
async function refresh(){
 if(!actor)return false;
 const who=actor,seq=++generation;loading=true;clearQuote();syncControls();
 const current=()=>seq===generation&&actor===who;
 try{
  const data=await api('/api/subscription'+(Object.keys(choice).length?'?selection='+encodeURIComponent(JSON.stringify(choice)) : ''));if(!current())return false;render(data);return true;
 }catch(e){
  if(!current())return false;
  if(e.status===401){sessionExpired();return false;}
  clearQuote();throw e;
 }finally{if(current()){loading=false;syncControls();}}
}
async function enter(user){
 resetDashboard();if(!user||user.role!=='admin'||user.isPlatformAdmin||user.is_platform_admin){show('login',true);msg('Ingresá con una cuenta de dueño de negocio.');return;}
 actor=user;show('login',false);show('dashboard',true);$('business').textContent=user.businessName||'Tu negocio';$('identity').textContent=user.name||user.email||'';
 try{if(await refresh()&&actor===user)msg('');}catch(e){if(actor===user)msg(e.message);}
}
async function init(){try{const r=await api('/api/auth/me');if(r.authenticated&&r.user){await enter(r.user);return;}}catch(e){if(e.status!==401){msg(e.message);show('login',true);return;}}show('login',true);msg('');}
const busy=(form,value)=>{for(const b of form.querySelectorAll('button'))b.disabled=value;};
$('loginForm').addEventListener('submit',async e=>{e.preventDefault();const f=e.currentTarget,d=new FormData(f);if(f.querySelector('button').disabled)return;busy(f,true);msg('Ingresando…');try{const r=await api('/api/auth/login','POST',{email:d.get('email'),password:d.get('password')});f.reset();await enter(r.user);}catch(e){msg(e.message);}finally{busy(f,false);}});
$('logout').addEventListener('click',async()=>{const who=actor;if(!who||$('logout').disabled)return;$('logout').disabled=true;try{await api('/api/auth/logout','POST',{});if(actor===who){resetDashboard();show('login',true);msg('Sesión cerrada.');}}catch(e){if(actor===who)msg(e.message);}finally{$('logout').disabled=false;}});
$('refresh').addEventListener('click',async()=>{if(loading||sending||!actor)return;const who=actor;msg('Consultando suscripción…');try{if(await refresh()&&actor===who)msg('Solicitudes actualizadas.');}catch(e){if(actor===who)msg(e.message);}});
function encodeFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=()=>reject(Error('No pudimos leer el archivo.'));reader.readAsDataURL(file);});}
const samePayload=(attempt,payload)=>Object.keys(payload).every(key=>JSON.stringify(attempt[key])===JSON.stringify(payload[key]));
const uncertain='No se pudo confirmar el envío. No vuelvas a transferir. Actualizá el estado o reintentá con los mismos datos.';
const changed='Hay un envío sin confirmar. Actualizá el estado antes de cambiar los datos.';
const definitive=e=>[400,403,409,422].includes(e.status);
$('proofForm').addEventListener('submit',async e=>{
 e.preventDefault();const f=e.currentTarget,who=actor,q=quote,seq=generation,d=new FormData(f),file=d.get('proof');
 if(sending||loading||!who||!q||$('transfer').hidden)return;
 if(!file||file.size>1100000||file.size<8||!['image/jpeg','image/png','application/pdf'].includes(file.type)){msg('Seleccioná una imagen JPEG o PNG o un PDF de hasta 1,1 MB.');return;}
 if(!d.has('confirmed')||!String(d.get('reference')||'').trim())return;
 sending=true;syncControls();msg('Enviando comprobante…');
 try{
  const base64=await encodeFile(file);if(who!==actor||seq!==generation)return;
  const payload={kind:q.kind,quoteId:q.quoteId,reference:d.get('reference'),message:'',mime:file.type,base64,confirmed:true,...(q.selection?{selection:q.selection}:{})};
  if(proofAttempt&&!samePayload(proofAttempt,payload)){msg(changed);return;}
  proofAttempt=proofAttempt||{id:crypto.randomUUID(),...payload};
  const result=await api('/api/subscription','POST',proofAttempt);if(who!==actor)return;
  if(result.id!==proofAttempt.id||!['pending','approved','rejected','withdrawn'].includes(result.status))throw Error(uncertain);
  proofAttempt=null;f.reset();
  if(await refresh()&&actor===who)msg(result.status==='pending'?'Comprobante enviado. Esperá la verificación del administrador.':'Solicitudes actualizadas.');
 }catch(e){
  if(who!==actor)return;
  if(e.status===401){sessionExpired();return;}
  if(definitive(e)){proofAttempt=null;if(e.status===409)try{await refresh();}catch{}}
  if(actor===who)msg(proofAttempt?uncertain:e.message);
 }finally{if(actor===who){sending=false;syncControls();}}
});
$('contractChoice').addEventListener('change',async()=>{if(!actor||loading||sending)return;if(proofAttempt){msg(changed);return;}choice=quote?.fixedQuote?{...quote.selection,timing:$('contractTiming').value}:{plan:$('contractPlan').value,cycle:$('contractCycle').value,timing:$('contractTiming').value,addons:[...$('contractAddons').querySelectorAll('input:checked')].map(x=>x.value)};$('proofForm').reset();try{await refresh();msg('');}catch(e){msg(e.message);}});
const kind=$('kind');function changeKind(){show('cancelNote',kind.value==='cancel');show('planChoice',kind.value==='plan_change');}kind.addEventListener('change',changeKind);changeKind();
$('requestForm').addEventListener('submit',async e=>{
 e.preventDefault();const f=e.currentTarget,d=new FormData(f),who=actor;if(!who||sending||loading)return;
 let message=String(d.get('message')||'').trim();if(d.get('kind')==='plan_change')message='Plan solicitado: '+d.get('requestedPlan')+'\n'+message;
 const payload={kind:d.get('kind'),message};
 if(noteAttempt&&!samePayload(noteAttempt,payload)){msg(changed);return;}
 sending=true;syncControls();msg('Enviando solicitud…');
 try{
  noteAttempt=noteAttempt||{id:crypto.randomUUID(),...payload};
  const result=await api('/api/subscription','POST',noteAttempt);if(who!==actor)return;
  if(result.id!==noteAttempt.id||!['pending','resolved','rejected','withdrawn'].includes(result.status))throw Error(uncertain);
  noteAttempt=null;f.reset();changeKind();if(await refresh()&&who===actor)msg('Solicitud enviada al administrador.');
 }catch(e){
  if(who!==actor)return;
  if(e.status===401){sessionExpired();return;}
  if(definitive(e))noteAttempt=null;
  msg(noteAttempt?uncertain:e.message);
 }finally{if(actor===who){sending=false;syncControls();}}
});
init();
