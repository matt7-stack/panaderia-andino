(function(){
'use strict';
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const money=v=>'Gs. '+new Intl.NumberFormat('es-PY').format(v);
const date=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const request=(method,body)=>window.PanaderiaAuth.api('/api/matt-ai',method?{method,body:JSON.stringify(body)}:{});
const normalize=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
function init(){
 const trigger=document.getElementById('mattAiButton'),adminTrigger=document.getElementById('mattAiAdminOpen');if(!trigger||document.getElementById('mattAiDialog'))return;
 const dialog=el('dialog');dialog.id='mattAiDialog';dialog.setAttribute('aria-labelledby','mattAiTitle');
 const header=el('div',undefined,'matt-ai-header'),title=el('h2','MATT AI');title.id='mattAiTitle';const close=el('button','Cerrar','btn btn-outline-bakery');close.type='button';close.addEventListener('click',()=>{if(!busy)dialog.close();});header.append(title,close);
 const info=el('p','Asistente guiado · sin consumo de IA externa.','text-muted small'),log=el('div',undefined,'matt-ai-log');log.setAttribute('aria-live','polite');const actions=el('div',undefined,'matt-ai-actions');
 const form=el('form',undefined,'matt-ai-form'),input=el('input',undefined,'form-control');input.setAttribute('aria-label','Tu respuesta');input.placeholder='Escribí una consulta o respuesta';input.maxLength=240;const submit=el('button','Enviar','btn btn-bakery');submit.type='submit';form.append(input,submit);
 dialog.append(header,info,log,actions,form);document.body.append(dialog);
 let state=null,config=null,busy=false,generation=0;
 function line(role,text){const item=el('div',text,'matt-ai-message '+role);log.append(item);log.scrollTop=log.scrollHeight;}
 function button(text,fn){const b=el('button',text,'btn btn-outline-bakery');b.type='button';b.addEventListener('click',()=>{if(!busy)fn();});actions.append(b);return b;}
 function lock(value){busy=value;close.disabled=value;input.disabled=value||!config?.available;submit.disabled=input.disabled;actions.querySelectorAll('button').forEach(b=>b.disabled=value);}
 function navigation(page){const link=[...document.querySelectorAll('a[data-page-link]')].find(n=>n.dataset.pageLink===page&&!n.hidden&&getComputedStyle(n).display!=='none');if(link){dialog.close();link.click();}else line('assistant','Este apartado no está disponible para tu cuenta.');}
 function home(){state=null;actions.replaceChildren();input.placeholder='Ej.: registrar un gasto';if(!config?.available){if(config?.admin)button('Reactivar MATT AI',()=>toggle(true));else line('assistant','El asistente no está contratado o se encuentra suspendido.');return;}
  if(config.expense&&config.branches?.length)button('Registrar un gasto',()=>start('expense'));if(config.employee)button('Crear empleado',()=>start('employee'));
  if(config.admin){button('Resumen de la plataforma',summary);button('Licencias y renovaciones',()=>navigation('admin-licencias'));button('Gastos de MATTSYSTEM',()=>navigation('admin-centro'));button('Catálogo de precios',()=>navigation('admin-precios'));button('Panel de salud',()=>navigation('salud-sistema'));button('Suspender MATT AI para todos',()=>toggle(false));}
  button('Guía de uso',()=>navigation('guia-uso'));
 }
 function summary(){const s=config.summary;if(!s){line('assistant','No hay resumen disponible.');return;}line('assistant','Negocios activos: '+s.businesses+'\nLicencias vigentes: '+s.licenses+'\nLicencias que vencen en 30 días: '+s.expiring+'\nRespaldos registrados: '+s.backups+'\nNegocios con el módulo activo: '+s.assistant_businesses);}
 async function toggle(enabled){if(!config?.admin||!confirm(enabled?'¿Reactivar el asistente guiado?':'¿Suspender MATT AI para todos los negocios y licencias?'))return;lock(true);try{await request('PUT',{enabled});await load(false);}catch(e){line('assistant',e.message||'No se pudo cambiar el estado.');}finally{lock(false);}}
 function ask(){actions.replaceChildren();if(!state)return;const {kind,step}=state;const prompts=kind==='expense'?['¿En qué sucursal?','¿Cuál es el importe en guaraníes? (Solo números)','¿Cuál es el concepto del gasto?','¿Cuál es la categoría?','¿Qué fecha tiene el gasto? (AAAA-MM-DD o hoy)','¿Cómo pagaste?','¿El efectivo corresponde a la caja abierta de hoy o a un gasto histórico?']:['¿Cuál es el nombre del empleado?','¿Cuál es su correo?','¿Será empleado o supervisor?'];
  if(step>=prompts.length){review();return;}
  line('assistant',prompts[step]);input.placeholder='Escribí tu respuesta';
  if(kind==='expense'&&step===0)config.branches.forEach((b,i)=>button(b.name,()=>answer(String(i+1))));
  if(kind==='expense'&&step===4)button('Hoy',()=>answer('hoy'));
  if(kind==='expense'&&step===5)['Efectivo','Transferencia','Tarjeta','QR'].forEach(v=>button(v,()=>answer(v)));
  if(kind==='expense'&&step===6){button('Caja abierta de hoy',()=>answer('current'));button('Gasto histórico',()=>answer('historical'));}
  if(kind==='employee'&&step===2){button('Empleado',()=>answer('employee'));button('Supervisor',()=>answer('supervisor'));}
  button('Cancelar',()=>{line('assistant','Operación cancelada. No guardé datos.');home();});
 }
 function recordTopic(question){request('POST',{action:'question',question}).catch(()=>{});}
 function start(kind){if(kind==='expense'&&(!config?.expense||!config.branches?.length)||kind==='employee'&&!config?.employee){line('assistant','No tenés permiso o no hay una sucursal disponible.');return;}recordTopic(kind==='expense'?'Registrar gasto':'Crear empleado');state={kind,step:0,requestId:crypto.randomUUID(),item:{}};ask();}
 function answer(text){const v=String(text).trim();if(!v||!state||busy)return;line('user',v);const s=state,n=normalize(v);let valid=true;
  if(s.kind==='expense'){switch(s.step){
    case 0:{const branch=config.branches.find((b,i)=>v===String(i+1)||normalize(b.name)===n);if(branch){s.branchId=branch.id;s.branchName=branch.name;}else valid=false;break;}
    case 1:{const value=Number(v.replace(/[.\s]/g,''));if(!/^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(v)||!Number.isSafeInteger(value)||value<1||value>999999999999)valid=false;else s.item.amount=value;break;}
    case 2:if(v.length>100)valid=false;else s.item.description=v;break;
    case 3:if(v.length>80)valid=false;else s.item.category=v;break;
    case 4:{const d=n==='hoy'?date():v;const t=new Date(d+'T12:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(+t)||t.toISOString().slice(0,10)!==d||d>date())valid=false;else s.item.date=d;break;}
    case 5:{const p=['Efectivo','Transferencia','Tarjeta','QR'].find(p=>normalize(p)===n);if(!p)valid=false;else{s.item.payment=p;if(p!=='Efectivo'){s.item.cashMode='none';s.step++;}}break;}
    case 6:if(!['current','historical'].includes(n)||n==='current'&&s.item.date!==date())valid=false;else s.item.cashMode=n;break;
    default:return;
  }}else{switch(s.step){case 0:if(v.length>70)valid=false;else s.name=v;break;case 1:if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v))valid=false;else s.email=v;break;case 2:if(!['employee','empleado','supervisor'].includes(n))valid=false;else s.role=n==='supervisor'?'supervisor':'employee';break;default:return;}}
  if(!valid){line('assistant','Revisá el dato e intentá de nuevo.');return;}s.step++;ask();
 }
 function review(){actions.replaceChildren();const s=state;s.ready=true;input.placeholder='Usá Confirmar o Cancelar';line('assistant',s.kind==='expense'?'Revisá el gasto:\nSucursal: '+s.branchName+'\nImporte: '+money(s.item.amount)+'\nConcepto: '+s.item.description+'\nCategoría: '+s.item.category+'\nFecha: '+s.item.date+'\nPago: '+s.item.payment+(s.item.payment==='Efectivo'?'\nCaja: '+(s.item.cashMode==='current'?'Caja abierta':'Histórico'):''):'Revisá la cuenta:\nNombre: '+s.name+'\nCorreo: '+s.email+'\nRol: '+(s.role==='employee'?'Empleado':'Supervisor')+'\nAcceso mediante enlace; sin permisos adicionales hasta que el dueño los configure.');button('Confirmar y guardar',save);button('Cancelar',()=>{line('assistant','Cancelado. No guardé datos.');home();});}
 async function save(){if(!state?.ready||busy)return;const s=state,run=generation;lock(true);try{const result=await request('POST',{action:s.kind,confirm:true,requestId:s.requestId,branchId:s.branchId,item:s.item,name:s.name,email:s.email,role:s.role});if(run!==generation)return;if(s.kind==='expense'){line('assistant',result.replayed?'El gasto ya estaba registrado. No se duplicó.':'Gasto registrado correctamente.');window.dispatchEvent(new CustomEvent('panaderia:expenses-saved',{detail:{branchId:s.branchId,requestId:s.requestId}}));}else{line('assistant','Empleado creado. Configurá sus permisos desde Empleados.');const path=result.accessLink?.path;const url=typeof path==='string'&&path.startsWith('/app.bundle.html#acceso=')?new URL(path,location.origin).href:'';if(url){const link=el('input',undefined,'form-control');link.value=url;link.readOnly=true;link.setAttribute('aria-label','Enlace privado de acceso');log.append(link);line('assistant','Copiá el enlace y compartilo únicamente con la persona autorizada.');}else line('assistant','Gestioná su enlace de acceso en Empleados.');}home();}catch(e){if(run!==generation)return;line('assistant','No pude confirmar la operación: '+(e.message||'Error de conexión')+(s.kind==='expense'?'. Podés reintentar con el mismo identificador.':'. Verificá la lista de empleados antes de repetir.'));if(s.kind==='employee')home();}finally{if(run===generation)lock(false);}}
 async function load(clear=true){const run=++generation;if(clear)log.replaceChildren();actions.replaceChildren();config=null;lock(true);try{const result=await request();if(run!==generation)return;if(result.admin===true){if(dialog.open)dialog.close();if(isPlatformAdmin())openAdmin();else window.alert('Esta sesión requiere el centro de control de administración. Actualizá MATTSYSTEM.');return;}config=result;info.textContent='Asistente guiado · IA externa desactivada · '+(config.globalEnabled?'servicio habilitado':'servicio suspendido');line('assistant',config.admin?'Panel de administración de MATT AI. El uso generativo de Vercel permanece desactivado. Presupuesto externo configurado: USD 4/mes; consultá el consumo real en Vercel.':config.available?'Hola. Puedo ayudarte con operaciones habilitadas en tu licencia.':'MATT AI no está disponible para tu cuenta.');home();}catch(e){if(run===generation){line('assistant',e.message||'No se pudo consultar el estado.');button('Reintentar conexión',()=>load(false));}}finally{if(run===generation)lock(false);}}
 form.addEventListener('submit',e=>{e.preventDefault();const v=input.value.trim();if(!v||busy||!config?.available)return;input.value='';if(state){if(state.ready){if(normalize(v)==='cancelar'){line('assistant','Cancelado.');home();}else line('assistant','Usá el botón Confirmar y guardar o Cancelar.');}else answer(v);return;}line('user',v);const n=normalize(v);if(n.includes('gasto')&&!config.admin)start('expense');else if(n.includes('empleado')&&!config.admin)start('employee');else if(config.admin&&/resumen|negocios|licencias|respaldo/.test(n))summary();else {recordTopic(v);line('assistant','Elegí una de las acciones disponibles. Esta versión guiada no interpreta consultas abiertas.');}});
 // Never open the client assistant for a platform administrator, even on an old commercial HTML package.
 const isPlatformAdmin=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true||window.PanaderiaAuth?.user?.is_platform_admin===true;
 const openAdmin=()=>{
  if(!isPlatformAdmin())return;
  if(dialog.open)dialog.close();
  const nav=document.getElementById('adminMattAiNav'),page=document.getElementById('page-admin-matt-ai');
  const panel=document.getElementById('accountMenuPanel'),toggle=document.getElementById('accountMenuToggle');if(panel)panel.hidden=true;if(toggle)toggle.setAttribute('aria-expanded','false');
  if(nav&&page&&document.getElementById('maiGlobal')&&document.getElementById('maiFreeToggle')&&location.pathname==='/app.bundle.html'){nav.click();return;}
  const destination='/app.bundle.html?mattai=66#admin-matt-ai';
  if(location.pathname+location.search+location.hash!==destination)location.replace(destination);
  else window.alert('Actualizá MATTSYSTEM para abrir el centro de control de MATT AI.');
 };
 const open=()=>{if(!window.PanaderiaAuth?.user)return;if(isPlatformAdmin()){if(window.MattsystemAdminAiChat?.open?.()===true)return;const destination='/app.bundle.html?mattai=66&chat=1#administracion';if(location.pathname+location.search+location.hash!==destination)location.replace(destination);else window.alert('No se pudo abrir el chat. Actualizá MATTSYSTEM.');return;}const panel=document.getElementById('accountMenuPanel');if(panel&&!panel.hidden)document.getElementById('accountMenuToggle')?.click();if(!dialog.open)dialog.showModal();load();};
 trigger.addEventListener('click',open);adminTrigger?.addEventListener('click',openAdmin);
 dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault();});
 dialog.addEventListener('close',()=>{generation++;state=null;config=null;log.replaceChildren();actions.replaceChildren();input.value='';});
 const clearSession=()=>{generation++;state=null;config=null;log.replaceChildren();actions.replaceChildren();input.value='';lock(false);if(dialog.open)dialog.close();};
 window.addEventListener('panaderia:authenticated',clearSession);
 window.addEventListener('panaderia:logout',clearSession);
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();