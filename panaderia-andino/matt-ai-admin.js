(function(){
'use strict';
const $=id=>document.getElementById(id);
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=String(text);if(cls)n.className=cls;return n;};
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const money=v=>'Gs. '+new Intl.NumberFormat('es-PY',{maximumFractionDigits:0}).format(Number(v)||0);
const usd=(v,d=2)=>'USD '+Number(v||0).toFixed(d);
const admin=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true||window.PanaderiaAuth?.user?.is_platform_admin===true;
const api=(path,method,body)=>window.PanaderiaAuth.api(path,method?{method,body:JSON.stringify(body)}:{});
const ask=body=>api('/api/matt-ai','POST',body);
const dash='/api/admin/matt-ai-dashboard',statusPath='/api/admin/matt-ai-status';
const links={businesses:['Negocios','admin-panaderias'],licenses:['Licencias y ventas','admin-licencias'],prices:['Catálogo','admin-precios'],health:['Panel de salud','salud-sistema'],finance:['Centro de gestión','admin-centro'],commercial:['Seguimiento de ventas','admin-commercial'],quotation:['Cotizador','admin-cotizador'],contract:['Contratos','admin-contracts'],users:['Usuarios y permisos','admin-usuarios'],help:['Guía de uso','guia-uso']};
function navigate(page){if(admin()){window.MattsystemAdminAiChat?.close?.();document.querySelector('.nav-menu a[data-page-link="'+page+'"]')?.click();}}
function wizard(){navigate('admin-panaderias');$('addBusinessButton')?.click();}
function init(){
 if(!$('page-admin-matt-ai'))return;
 const chat=$('maiChat'),actions=$('maiActions'),input=$('maiInput'),mode=$('maiMode'),global=$('maiGlobal'),free=$('maiFreeToggle');
 let data=null,draft=null,history=[],busy=false,loading=false,epoch=0,loadSequence=0,preferFreeOnOpen=false,operation=null;
 const progress=el('p','','small text-muted mb-1');progress.setAttribute('role','status');progress.id='maiOperationStatus';progress.hidden=true;$('maiForm').before(progress);
 function startOperation(message){const token={user:window.PanaderiaAuth.user,epoch,message};operation=token;busy=true;controls();return token;}
 function operationCurrent(token){return operation===token&&token.epoch===epoch&&admin()&&window.PanaderiaAuth.user===token.user;}
 function finishOperation(token){if(!operationCurrent(token))return false;operation=null;busy=false;controls();return true;}
 // Reuse the very same assistant form and handlers in the account dialog.
 // Moving it, rather than cloning it, preserves the conversation and one set of guards.
 const assistant=$('maiAssistantPanel')||chat?.closest('article');
 if(!assistant)return;
 const home=document.createComment('matt-ai-assistant-home');assistant.before(home);
 const form=$('maiForm'),composerHome=document.createComment('matt-ai-composer-home');progress.before(composerHome);
 const dialog=el('dialog');dialog.id='maiAdminChatDialog';dialog.setAttribute('aria-labelledby','maiAdminChatTitle');
 const heading=el('div',undefined,'mai-dialog-heading'),title=el('h2','MATT AI');title.id='maiAdminChatTitle';
 const close=el('button','Cerrar','btn btn-outline-bakery');close.type='button';close.addEventListener('click',()=>closeChat());heading.append(title,close);
 const dialogStatus=el('p','Consultando disponibilidad…','small text-muted');dialogStatus.setAttribute('role','status');dialogStatus.id='maiAdminChatStatus';
 const toolsRow=el('div',undefined,'d-flex flex-wrap gap-2 mb-3');
 const retry=el('button','Actualizar disponibilidad','btn btn-outline-bakery btn-sm');retry.type='button';retry.addEventListener('click',()=>{if(admin()&&!busy)void load();});
 const control=el('button','Centro de control','btn btn-outline-bakery btn-sm');control.type='button';control.addEventListener('click',()=>navigate('admin-matt-ai'));const reactivate=el('button','Reactivar MATT AI','btn btn-bakery btn-sm');reactivate.type='button';reactivate.hidden=true;reactivate.addEventListener('click',()=>toggle(false));toolsRow.append(retry,reactivate,control);
 const dialogBody=el('div',undefined,'mai-dialog-content'),composer=el('div',undefined,'mai-dialog-composer');
 dialogBody.append(dialogStatus,toolsRow,el('small','El modo generativo puede enviar consultas a Vercel AI Gateway y al proveedor del modelo. No ingreses datos personales ni contraseñas. Verificá las respuestas.'));dialog.append(heading,dialogBody,composer);document.body.append(dialog);
 function updateViewport(){
  const viewport=window.visualViewport;
  dialog.style.setProperty('--mai-vv-width',Math.floor(viewport?.width||window.innerWidth)+'px');
  dialog.style.setProperty('--mai-vv-height',Math.floor(viewport?.height||window.innerHeight)+'px');
  dialog.style.setProperty('--mai-vv-left',Math.round(viewport?.offsetLeft||0)+'px');
  dialog.style.setProperty('--mai-vv-top',Math.round(viewport?.offsetTop||0)+'px');
 }
 let viewportListening=false;
 function listenViewport(){
  updateViewport();
  if(viewportListening)return;
  viewportListening=true;window.addEventListener('resize',updateViewport);
  window.visualViewport?.addEventListener('resize',updateViewport);
  window.visualViewport?.addEventListener('scroll',updateViewport);
 }
 function stopViewport(){
  if(!viewportListening)return;
  viewportListening=false;window.removeEventListener('resize',updateViewport);
  window.visualViewport?.removeEventListener('resize',updateViewport);
  window.visualViewport?.removeEventListener('scroll',updateViewport);
 }
 function restoreAssistant(){
  stopViewport();
  if(form.parentElement===composer&&composerHome.parentNode)composerHome.after(progress,form);
  if(assistant.parentElement===dialogBody&&home.parentNode)home.after(assistant);
 }
 function closeChat(){preferFreeOnOpen=false;if(dialog.open)dialog.close();restoreAssistant();}
 dialog.addEventListener('close',()=>{if(!dialog.open){preferFreeOnOpen=false;restoreAssistant();}});
 function openChat(){
  if(!admin())return false;
  if(dialog.open)return true;
  const legacy=$('mattAiDialog');if(legacy?.open)legacy.close();
  const account=$('accountMenuPanel'),toggle=$('accountMenuToggle');if(account)account.hidden=true;if(toggle)toggle.setAttribute('aria-expanded','false');
  preferFreeOnOpen=!busy&&!draft&&!input.value.trim()&&!chat.querySelector('.matt-ai-message.user');
  if(!chat.children.length)reset();
  dialogBody.append(assistant);composer.append(progress,form);
  listenViewport();
  try{dialog.showModal();}catch(error){preferFreeOnOpen=false;restoreAssistant();return false;}
  dialogBody.scrollTop=0;
  dialogStatus.textContent='Consultando disponibilidad y límites…';
  void load();return true;
 }
 window.MattsystemAdminAiChat={open:openChat,close:closeChat};
 function openRequestedChat(){
  if(!admin())return;
  const url=new URL(location.href);
  if(url.pathname!=='/app.bundle.html'||(url.searchParams.get('chat')!=='1'&&!window.__mattAiOpenRequested))return;
  if(openChat()){window.__mattAiOpenRequested=false;url.searchParams.delete('chat');window.history.replaceState(window.history.state,'',url.pathname+url.search+url.hash);}
 }
 function line(role,text){const message=el('div',text,'matt-ai-message '+role);
if(role==='assistant'&&chat.querySelector('.matt-ai-message.user')){
 const copy=el('button','Copiar respuesta','mai-copy');copy.type='button';
 copy.addEventListener('click',async event=>{
  if(!event.isTrusted||!admin())return;
  try{await navigator.clipboard.writeText(String(text));copy.textContent='Respuesta copiada';}
  catch(_){copy.textContent='No se pudo copiar. Seleccioná el texto.';}
  setTimeout(()=>{copy.textContent='Copiar respuesta';},2500);
 });
 message.append(copy);
}
chat.append(message);chat.scrollTop=chat.scrollHeight;if(dialog.open&&dialogBody.contains(chat))dialogBody.scrollTop=dialogBody.scrollHeight;}
 function button(parent,text,fn,primary=false){const b=el('button',text,primary?'btn btn-bakery':'btn btn-outline-bakery');b.type='button';b.addEventListener('click',()=>{if(admin()&&!busy)fn();});parent.append(b);return b;}
 function controls(){
 const allowed=admin()&&data?.enabled===true,available=mode.value==='free'?data?.freeAvailable===true:allowed;
 input.disabled=!admin()||!allowed||!available;
 $('maiSend').disabled=input.disabled||busy||loading;
 input.placeholder=!data?(loading?'Consultando disponibilidad…':'Actualizá la disponibilidad para continuar'):!allowed?'Reactivá MATT AI para escribir':!available?'Elegí el modo Gestión':'Escribí tu consulta';
 mode.disabled=busy||loading||!allowed;retry.disabled=busy||loading||!admin();
 reactivate.hidden=!admin()||!data||allowed;reactivate.disabled=busy||loading||!admin();
 $('maiForm').setAttribute('aria-busy',String(busy||loading));
 progress.hidden=!busy;progress.textContent=busy?(operation?.message||'Procesando…'):'';
 mode.options[1].disabled=!data?.freeAvailable;
 global.disabled=busy||loading||!admin()||!data;
 free.disabled=busy||loading||!admin()||!data||(!data.freeEnabled&&(!data.freeReady||!allowed));
 $('maiNew').disabled=busy||loading||!admin();actions.querySelectorAll('button').forEach(b=>b.disabled=busy||loading||!allowed);$('maiLinks').querySelectorAll('button').forEach(b=>b.disabled=busy||!admin());
 }
 function shortcuts(){
 actions.replaceChildren();if(!data?.enabled||mode.value==='free')return;
 const extra=el('details',undefined,'mai-extra'),groups=el('div',undefined,'mai-prompts');
 extra.open=!chat.querySelector('.matt-ai-message.user');
 extra.append(el('summary','Consultas y acciones rápidas'),groups);
 for(const [title,questions] of [
  ['Seguimiento',['Resumen de negocios','Licencias por vencer','Ingresos y gastos','Estado del sistema']],
  ['Gestión comercial',['Crear negocio','Catálogo de precios','Preparar cotización','Preparar contrato']]
 ]){
  const group=el('div');group.append(el('strong',title));
  for(const q of questions)button(group,q,()=>question(q));
  groups.append(group);
 }
 actions.append(extra);
}
 function reset(){draft=null;history=[];chat.replaceChildren();input.value='';line('assistant',mode.value==='free'?'Conversación del administrador. No envíes contraseñas, documentos privados ni datos de clientes. No puedo ejecutar operaciones directamente.':'Hola. Puedo consultar datos reales, crear negocios con licencia pendiente y abrir las herramientas de administración. ¿Qué necesitás?');shortcuts();controls();}
 function rows(){const tbody=$('maiActivity');tbody.replaceChildren();const q=norm($('maiFilter').value);for(const r of (data?.activity||[]).filter(r=>norm(r.topic+' '+r.scope+' '+r.kind).includes(q))){const tr=el('tr');for(const v of [new Date(r.at).toLocaleString('es-PY',{timeZone:'America/Asuncion'}),r.scope,r.kind,r.topic])tr.append(el('td',v));tbody.append(tr);}if(!tbody.children.length){const tr=el('tr'),td=el('td','No hay registros para mostrar.','text-muted');td.colSpan=4;tr.append(td);tbody.append(tr);}}
 function renderAvailability(){
 if(preferFreeOnOpen){preferFreeOnOpen=false;if(data.freeAvailable===true&&data.enabled===true&&mode.value!=='free'&&!draft&&!chat.querySelector('.matt-ai-message.user')&&!input.value.trim()){mode.options[1].disabled=false;mode.value='free';input.maxLength=1000;reset();}}
 dialogStatus.textContent=!data.enabled?(data.globalConfigured===false?'MATT AI aún no está activado.':'MATT AI está suspendido.')+' Usá Reactivar MATT AI si querés habilitarlo.':data.freeAvailable?'Chat libre disponible · Se mantienen los límites y la confirmación antes de enviar.':!data.freeReady?'Gestión disponible sin IA externa. El chat libre requiere verificar la facturación y los límites.':'Gestión disponible sin IA externa. Chat libre desactivado.';
 $('maiState').textContent=(data.enabled?'Asistente habilitado para cuentas autorizadas':'Suspendido globalmente')+' · '+(data.freeAvailable?'Chat libre disponible':'Chat libre bloqueado');
 global.textContent=data.enabled?'Suspender para todos':'Reactivar asistente';free.textContent=data.freeEnabled?'Desactivar chat libre':'Activar chat libre';
 if(mode.value==='free'&&!data.freeAvailable){const pending=input.value;mode.value='guided';input.maxLength=500;reset();input.value=pending.slice(0,500);line('assistant','Chat libre no disponible. Podés continuar en Gestión sin consumo externo.');}
 $('maiModeNote').textContent=mode.value==='free'?'Las consultas se envían a Vercel con tu confirmación.':'Gestión: consultas internas sin consumo de IA externa.';
 if(!draft)shortcuts();controls();
 }
 function renderMetrics(metrics){
 const c=metrics.counts||{};
 for(const [id,key] of [['maiToday','today'],['maiClients','client_questions'],['maiOps','operations'],['maiAttempts','free_attempts']])$(id).textContent=String(c[key]??0);
 $('maiAdmin').textContent=String(Number(c.admin_questions||0)+Number(c.free_attempts||0));$('maiCost').textContent=usd(c.estimated_usd,6);$('maiTokens').textContent='Tokens: '+Number(c.input_tokens||0)+' entrada / '+Number(c.output_tokens||0)+' salida';$('maiCompleted').textContent='Respuestas con medición: '+Number(c.free_completed||0);
 const v=metrics.provider,bar=$('maiBudget');bar.hidden=!v;$('maiProvider').textContent=v?usd(v.spend)+' / '+usd(v.limit):'Sin lectura';$('maiProviderDate').textContent=v?'Lectura verificada: '+new Date(v.checkedAt).toLocaleString('es-PY',{timeZone:'America/Asuncion'}):'Abrí Vercel para consultar el consumo real.';if(v){bar.max=v.limit;bar.value=Math.min(v.spend,v.limit);}
 const reserved=Number(c.free_attempts||0)*data.reserveUsd,cap=data.monthlyMax*data.reserveUsd;
 $('maiCostNote').textContent='Reserva preventiva del mes: '+usd(reserved)+' / '+usd(cap)+'. Consumo por tokens estimado; para el importe actualizado consultá Vercel.'+(reserved>=cap?' Límite preventivo alcanzado.':reserved>=cap*.75?' Atención: más del 75% de la reserva utilizada.':'');
 const topics=$('maiTopics');topics.replaceChildren();for(const r of metrics.topics||[]){const row=el('div',undefined,'d-flex justify-content-between gap-2 py-2 border-bottom');row.append(el('span',r.topic),el('strong',r.count));topics.append(row);}if(!topics.children.length)topics.append(el('p','Todavía no hay consultas registradas.','text-muted'));rows();
 }
 function unavailableMetrics(){
 for(const id of ['maiToday','maiAdmin','maiClients','maiOps','maiAttempts','maiCost','maiTokens','maiCompleted','maiProvider','maiProviderDate'])$(id).textContent='Sin lectura';
 $('maiBudget').hidden=true;$('maiCostNote').textContent='No se pudieron consultar los indicadores. El chat de Gestión no depende de estos indicadores.';
 $('maiTopics').replaceChildren();$('maiActivity').replaceChildren();
 if(data){data.activity=[];data.topics=[];}
 }
 async function load(){
 if(!admin()||loading)return;
 loading=true;const run=epoch,sequence=++loadSequence,user=window.PanaderiaAuth.user;
 const current=()=>run===epoch&&sequence===loadSequence&&admin()&&window.PanaderiaAuth.user===user;
 $('maiRefresh').disabled=true;controls();
 let legacyMetrics=null;
 try{
  let result;
  try{result=await api(statusPath);}catch(e){if(e.status!==404)throw e;result=legacyMetrics=await api(dash);}
  if(!current())return;
  if(typeof result?.enabled!=='boolean'||typeof result?.freeAvailable!=='boolean')throw Error('El servidor no confirmó el estado de MATT AI.');
  data=result;renderAvailability();
 }catch(e){
  if(current()){data=null;preferFreeOnOpen=false;dialogStatus.textContent='No se pudo comprobar la disponibilidad de MATT AI. '+(e.message||'')+' Usá Actualizar disponibilidad para reintentar.';$('maiState').textContent=dialogStatus.textContent;controls();}
 }finally{
  if(current()){loading=false;$('maiRefresh').disabled=false;controls();}
  
 }
 if(!current()||!data)return;
 // Metrics are secondary: neither their latency nor failure may disable chat.
 if($('page-admin-matt-ai').classList.contains('active'))void(async()=>{
  try{
   const metrics=legacyMetrics||await api(dash);
   if(current()&&data){data={...data,activity:metrics.activity||[],topics:metrics.topics||[]};renderMetrics(metrics);}
  }catch(e){if(current()&&data)unavailableMetrics();}
 })();
 }
 function answer(result){const t=result.topic,r=result.data;
 if(t==='business_create'){draft={step:0,requestId:crypto.randomUUID()};line('assistant','¿Cómo se llama el negocio? Se creará con licencia pendiente, sin cobro ni prueba gratuita.');actions.replaceChildren();button(actions,'Abrir asistente comercial completo',wizard);button(actions,'Cancelar',reset);return;}
 if((t==='businesses'||t==='licenses')&&r)line('assistant','Negocios activos: '+r.businesses+'\nLicencias vigentes: '+r.licenses+'\nVencimientos en 30 días: '+r.expiring+(r.upcoming?.length?'\n'+r.upcoming.map(x=>x.name+' · '+x.plan+' · '+String(x.expires_at).slice(0,10)).join('\n'):''));
 else if(t==='prices')line('assistant',Array.isArray(r)&&r.length?r.map(x=>x.display_name+' — Alta '+money(x.setup_amount)+' · Mensual '+money(x.monthly_amount)+' · Permanente '+money(x.permanent_price)).join('\n'):'No hay precios disponibles.');
 else if(t==='health'&&r)line('assistant','Errores (24 h): '+r.errors+'\nSolicitudes lentas: '+r.slow_requests+'\nRespaldos: '+r.backups+'\nRespaldos fallidos: '+r.failed_backups);
 else if(t==='finance'&&r)line('assistant','Mes actual:\nIngresos por licencias: '+money(r.income)+'\nGastos de plataforma: '+money(r.expenses)+'\nDiferencia: '+money(Number(r.income)-Number(r.expenses))+'\nNo es un estado contable completo.');
 else if(t==='quotation'||t==='commercial')line('assistant','Cotizaciones por estado:\n'+(Array.isArray(r)&&r.length?r.map(x=>x.status+': '+x.total).join('\n'):'Sin cotizaciones registradas.'));
 else if(links[t])line('assistant','Podés continuar en '+links[t][0]+' con los formularios y validaciones actuales.');
 else line('assistant','Probá crear negocio, licencias, precios, salud, ingresos y gastos, cotizaciones o contratos.');
 shortcuts();if(links[t])button(actions,'Abrir '+links[t][0],()=>navigate(links[t][1]),true);
 }
 async function question(q){if(!admin()||busy||loading||!data?.enabled)return;line('user',q);const token=startOperation('Consultando datos de MATTSYSTEM…');try{const result=await ask({action:'question',question:q});if(operationCurrent(token))answer(result);}catch(e){if(operationCurrent(token)){line('assistant',(e.message||'No se pudo consultar.')+' Podés volver a intentarlo.');if(!input.value.trim())input.value=q;}}finally{if(finishOperation(token))void load();}}
 function step(v){const d=draft;if(!d||busy||d.ready)return;line('user',v);
 if(d.step===0){if(v.length>120){line('assistant','Ingresá hasta 120 caracteres.');return;}d.name=v;d.step++;line('assistant','¿Quién es el propietario o responsable?');}
 else if(d.step===1){if(v.length>120){line('assistant','Ingresá hasta 120 caracteres.');return;}d.ownerName=v;d.step++;line('assistant','¿Cuál es el correo del negocio? Escribí omitir si no lo tenés.');}
 else if(d.step===2){if(norm(v)!=='omitir'&&(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)||v.length>254)){line('assistant','Ingresá un correo válido o escribí omitir.');return;}d.email=norm(v)==='omitir'?'':v;d.step++;line('assistant','Elegí el plan de referencia.');actions.replaceChildren();for(const [n,p] of [['Básico','basic'],['Profesional','professional'],['Empresa','enterprise']])button(actions,n,()=>step(p));button(actions,'Cancelar',reset);}
 else if(d.step===3){const p=({basico:'basic',basic:'basic',profesional:'professional',professional:'professional',empresa:'enterprise',empresarial:'enterprise',enterprise:'enterprise'})[norm(v)];if(!p){line('assistant','Elegí uno de los tres planes.');return;}d.plan=p;d.ready=true;line('assistant','Confirmá el registro:\nNegocio: '+d.name+'\nResponsable: '+d.ownerName+'\nCorreo: '+(d.email||'Sin indicar')+'\nPlan: '+({basic:'Básico',professional:'Profesional',enterprise:'Empresa'})[p]+'\nLicencia pendiente. No se activará una licencia ni se cobrará.');actions.replaceChildren();button(actions,'Confirmar creación',save,true);button(actions,'Cancelar',reset);}
 }
 async function save(){if(!admin()||!draft?.ready||busy||!data?.enabled)return;const d=draft,token=startOperation('Guardando negocio confirmado…');try{const r=await ask({action:'business',confirm:true,requestId:d.requestId,name:d.name,ownerName:d.ownerName,email:d.email,plan:d.plan});if(!operationCurrent(token))return;if(!r.business?.id)throw Error('No se confirmó la creación.');line('assistant','Negocio creado. Continuá en Negocios para contratar la licencia y crear el acceso del dueño.');}catch(e){if(operationCurrent(token))line('assistant',(e.message||'No se confirmó la creación')+'. Revisá Negocios antes de repetir.');}finally{if(operationCurrent(token)){draft=null;shortcuts();button(actions,'Abrir Negocios',()=>navigate('admin-panaderias'),true);finishOperation(token);void load();}}}
 async function freeChat(q){if(!admin()||busy||!data?.freeAvailable)return;if(!confirm('¿Enviar esta consulta y el contexto reciente a Vercel AI Gateway? No incluyas datos confidenciales.'))return;input.value='';line('user',q);const token=startOperation('Generando respuesta…');try{const r=await api('/api/admin/matt-ai-free','POST',{question:q,history,externalConsent:true});if(!operationCurrent(token))return;if(typeof r?.answer!=='string'||!r.answer.trim())throw Error('El proveedor no devolvió una respuesta válida.');line('assistant',r.answer);history=[...history,{role:'user',content:q.slice(0,1000)},{role:'assistant',content:r.answer.slice(0,1000)}].slice(-4);}catch(e){if(operationCurrent(token)){line('assistant',(e.message||'No se pudo obtener respuesta.')+' No se reenviará automáticamente.');if(!input.value.trim())input.value=q;}}finally{if(finishOperation(token))void load();}}
 $('maiForm').addEventListener('submit',e=>{e.preventDefault();if(!admin()||busy||loading||!data?.enabled)return;const q=input.value.trim();if(!q)return;if(mode.value==='free'){freeChat(q);return;}input.value='';if(draft){if(norm(q)==='cancelar')reset();else if(draft.ready)line('assistant','Confirmá o cancelá el registro.');else step(q);}else question(q);});
 mode.addEventListener('change',()=>{preferFreeOnOpen=false;input.maxLength=mode.value==='free'?1000:500;reset();if(data)renderAvailability();});
 $('maiNew').addEventListener('click',()=>{if(admin()&&!busy&&!loading)reset();});$('maiRefresh').addEventListener('click',load);$('maiFilter').addEventListener('input',rows);
 async function toggle(isFree){if(!admin()||!data||busy)return;const next=isFree?!data.freeEnabled:!data.enabled;if(!confirm(isFree?(next?'¿Habilitar chat libre solo para el administrador?':'¿Desactivar chat libre?'):(next?'¿Reactivar el asistente?':'¿Suspender MATT AI para todos los negocios y el administrador?')))return;const token=startOperation('Actualizando configuración…');try{await api(isFree?dash:'/api/matt-ai','PUT',isFree?{freeEnabled:next}:{enabled:next});if(!operationCurrent(token))return;await load();if(operationCurrent(token))reset();}catch(e){if(operationCurrent(token))line('assistant',e.message||'No se pudo cambiar el estado.');}finally{finishOperation(token);}}
 global.addEventListener('click',()=>toggle(false));free.addEventListener('click',()=>toggle(true));
 for(const [n,p] of [['Crear negocio con licencia','wizard'],['Contratar / renovar licencia','admin-licencias'],['Crear cotización','admin-cotizador'],['Crear contrato','admin-contracts'],['Usuarios y permisos','admin-usuarios'],['Notificaciones','admin-notificaciones']])button($('maiLinks'),n,()=>p==='wizard'?wizard():navigate(p));
 window.addEventListener('panaderia:pagenavigate',e=>{if(dialog.open&&!admin())closeChat();if(e.detail?.page==='admin-matt-ai'&&admin()){if(!chat.children.length)reset();load();}});
 window.addEventListener('panaderia:authenticated',()=>{closeChat();epoch++;loadSequence++;operation=null;busy=false;loading=false;$('maiRefresh').disabled=false;data=null;draft=null;history=[];mode.value='guided';input.value='';input.maxLength=500;chat.replaceChildren();actions.replaceChildren();$('maiActivity').replaceChildren();$('maiTopics').replaceChildren();dialogStatus.textContent='Consultando disponibilidad…';controls();if(admin())queueMicrotask(()=>{if($('page-admin-matt-ai').classList.contains('active')){if(!chat.children.length)reset();void load();}openRequestedChat();});});
 controls();
 if(admin()&&$('page-admin-matt-ai').classList.contains('active')){reset();void load();}
 Promise.resolve(window.PanaderiaAuthReady).then(openRequestedChat).catch(()=>{});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();