(function(root){
'use strict';
const GUIDE=[["db","Base de datos desconectada","No se pudo conectar con el servidor, error de base de datos o HTTP 503.","Crítica",["Ejecutá el diagnóstico de disponibilidad y comprobá Base de datos, Rol de aplicación, Contexto firmado y Migraciones.","Usá Reintentar conexión una vez. Si vuelve a responder, verificá que las operaciones pendientes se hayan guardado antes de repetirlas.","Consultá el estado de Neon. Si el problema persiste, solicitá al responsable revisar el endpoint y la configuración del entorno correcto. No pegues credenciales en solicitudes.","Si se requiere recuperación, prepará un entorno aislado y verificá un respaldo antes de cualquier cambio en producción."],"La disponibilidad y los cuatro controles deben responder correctamente; confirmá una lectura y una operación controlada sin duplicar datos."],["server","Servidor o API no responde","HTTP 500, 502, 503 o solicitudes que vencen.","Alta",["Comprobá la conexión y el estado de Vercel. Identificá si afecta a todos los negocios o a uno solo.","Registrá el apartado, hora y mensaje sin datos privados. Revisá Actividad y alertas y el Panel de salud.","El responsable debe revisar los logs del despliegue activo y reproducir el problema en Preview antes de corregirlo."],"La operación responde sin errores y no crea registros duplicados."],["blank","Pantalla en blanco o botones que no funcionan","El apartado no carga, los botones no responden o aparece un error de JavaScript.","Alta",["Anotá el apartado, dispositivo y versión. No recargues si hay cambios sin guardar.","Cuando no haya operaciones pendientes, probá abrir el sistema en otra pestaña o navegador; compará con Preview.","Consultá Actividad y alertas; reproducí el error, aplicá la corrección en una rama y ejecutá las pruebas de navegador."],"El apartado abre y sus controles responden en PC y móvil, sin errores de JavaScript."],["login","Problemas para iniciar sesión","Sesión vencida, enlace inválido, usuario bloqueado o contraseña olvidada.","Alta",["Comprobá la disponibilidad antes de intentar otro ingreso.","Verificá estado, rol y licencia de la cuenta por los controles autorizados. Si olvidó la contraseña, generá un enlace privado de recuperación; nunca pidas su contraseña.","Si hay bloqueos o actividad sospechosa, revisá Centro de control y revocá sesiones solo si estás autorizado."],"El usuario vuelve a ingresar con sus propios permisos y las sesiones revocadas no funcionan."],["permissions","Permisos o acceso incorrecto","Un integrante no ve su módulo o puede ver información que no corresponde.","Crítica",["Verificá rol, permisos por módulo y negocios asignados; no eleves privilegios solo para sortear un error.","Si aparece información ajena, detené la operación, avisá al propietario y preservá los registros.","El responsable debe reproducir con cuentas de prueba, revisar el control del servidor y la revocación de sesiones."],"La cuenta accede solo a sus negocios y funciones autorizados."],["license","Error de licencia o precios","No se activa una licencia o el importe no coincide con el período.","Alta",["Revisá el catálogo vigente, el plan, el período, complementos y descuentos autorizados.","Comprobá si la activación ya fue registrada antes de reintentar; no dupliques cobros.","Si los datos no coinciden, registrá la incidencia y verificá el flujo de cotización y activación en Preview."],"El importe y el período coinciden con lo acordado y la licencia correcta está activa."],["backup","Respaldo fallido o datos faltantes","No se generó una copia, checksum inválido o información desaparecida.","Crítica",["Suspendé cambios sobre los datos afectados si es necesario y notificá al propietario.","Revisá fecha, alcance e integridad de las últimas copias y conservá los registros del fallo.","El responsable debe probar una restauración en una base aislada, comprobar registros y permisos y preparar un plan de recuperación reversible. Nunca sobrescribas producción desde el diagnóstico."],"La copia se verifica y una restauración de prueba recupera los datos esperados sin afectar otros negocios."],["slow","Sistema lento","Demora excesiva al cargar o guardar.","Media",["Ejecutá el diagnóstico y anotá la latencia observada; esa medida incluye la red del dispositivo.","Consultá el Panel de salud para revisar latencia p95, errores y solicitudes lentas; compará varias mediciones.","El responsable debe revisar consultas y efectuar pruebas de carga con datos sintéticos en Preview."],"El tiempo de respuesta mejora en mediciones repetidas sin aumentar errores."],["ai","MATT AI no responde","No abre el chat, no envía mensajes o aparece suspendido.","Media",["Comprobá disponibilidad, permisos del módulo y estado de suspensión o cuota.","No repitas una acción de escritura si no sabés si se guardó; verificá el registro en el módulo correspondiente.","Revisá consumo y errores con el administrador. No habilites proveedores de pago ni cambies límites sin autorización."],"El asistente responde dentro de los límites y las operaciones guiadas requieren las confirmaciones previstas."],["sync","Sincronización u operaciones pendientes","La aplicación indica pendiente, sin conexión o conflicto.","Alta",["No cierres sesión ni borres caché mientras existan cambios pendientes.","Restablecé la red, revisá el indicador de sincronización y comprobá cada registro antes de repetir una operación.","Si hay conflicto, conservá ambas versiones y pedí intervención autorizada; no fuerces una sobrescritura."],"No quedan cambios pendientes y los registros del servidor coinciden con los verificados."],["release","Problema después de una actualización","La versión publicada presenta errores o funciones ausentes.","Alta",["Identificá la versión y el momento en que empezó el problema. Compará la versión de producción con la de pruebas.","Reproducí el fallo en Preview y revisá cambios de código, esquema y compatibilidad de la PWA.","El propietario debe aprobar una corrección o reversión compatible con la base de datos y verificar el resultado."],"La versión publicada funciona, los datos se conservan y las comprobaciones de navegador y base de datos pasan."],["security","Actividad sospechosa o acceso no autorizado","Inicios de sesión extraños, cambios imprevistos o posible exposición de datos.","Crítica",["Avisá inmediatamente al propietario; preservá alertas, fechas y registros sin divulgar información sensible.","Usá los controles de seguridad autorizados para revisar y revocar sesiones afectadas; no borres el historial.","El responsable debe evaluar el alcance, contener el incidente y rotar secretos directamente en el proveedor si corresponde."],"El acceso no autorizado queda contenido y se verifica el aislamiento antes de cerrar la incidencia."]];
const CHECKS={database:'Base de datos',signedContext:'Contexto firmado',applicationRole:'Rol de aplicación',schema:'Migraciones requeridas'};
function interpret(status,payload){
 const checks=Object.fromEntries(Object.keys(CHECKS).map(k=>[k,typeof payload?.checks?.[k]==='boolean'?payload.checks[k]:null]));
 const state=status===200&&payload?.ok===true&&Object.values(checks).every(v=>v===true)?'ready':status===503||status===200?'not_ready':'unavailable';
 return {state,checks};
}
async function probe(fetcher,signal){
 try{const response=await fetcher('/api/health/ready',{method:'GET',credentials:'omit',cache:'no-store',signal});return interpret(response.status,await response.json());}
 catch(_){return interpret(0,null);}
}
if(typeof module==='object'&&module.exports){module.exports={GUIDE,CHECKS,interpret,probe};return;}
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function installStyle(){
 if(document.getElementById('ms-tech-style'))return;
 const s=el('style');s.id='ms-tech-style';s.textContent=`
 body:not(.platform-admin) #page-admin-tecnico,body.admin-support-mode #page-admin-tecnico{display:none!important}
 .ms-tech{min-width:0;display:grid;gap:14px;color:inherit}
 .ms-tech *{box-sizing:border-box;min-width:0}
 .ms-tech-hero{background:linear-gradient(120deg,#063747,#067b82);color:white;border-radius:13px;padding:20px;display:grid;gap:8px}
 .ms-tech-hero h2,.ms-tech-hero p{margin:0;color:white}
 .ms-tech-hero h2{font-size:clamp(20px,3vw,28px)}
 .ms-tech-box,.ms-tech-case{border:1px solid #8295a755;border-radius:12px;padding:15px;background:var(--bs-body-bg,transparent);min-width:0}
 .ms-tech-box h2{font-size:18px;margin:0 0 9px}
 .ms-tech-checks{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,160px),1fr));gap:9px}
 .ms-tech-check{border:1px solid #8295a755;border-radius:10px;padding:12px;display:grid;gap:7px;overflow-wrap:anywhere}
 .ms-tech-check small{font-size:13px;opacity:.85}
 .ms-tech-check strong[data-state=ok]{color:#168348}
 .ms-tech-check strong[data-state=error]{color:#cb3939}
 .ms-tech-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
 .ms-tech-btn{min-height:44px;padding:8px 12px;max-width:100%;border:1px solid #8295a7;border-radius:8px;background:transparent;color:inherit;font:600 13px/1.4 system-ui;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;text-align:center}
 .ms-tech-btn.primary{background:#076c75;border-color:#076c75;color:white}
 .ms-tech-btn:disabled{opacity:.55;cursor:not-allowed}
 .ms-tech-btn:focus-visible,.ms-tech summary:focus-visible,.ms-tech input:focus-visible{outline:2px solid #0b9caa;outline-offset:2px}
 .ms-tech-cases{display:grid;gap:8px;margin-top:12px}
 .ms-tech-case summary{cursor:pointer;font-weight:700;overflow-wrap:anywhere;line-height:1.4}
 .ms-tech-case p,.ms-tech-case ol{font-size:14px;line-height:1.55;margin:10px 0}
 .ms-tech-case li{margin-bottom:8px}
 .ms-tech-search{width:100%;min-height:44px;border:1px solid #8295a7;border-radius:8px;padding:8px 12px;background:transparent;color:inherit;font-size:16px}
 .ms-tech-status{overflow-wrap:anywhere;line-height:1.5;margin:10px 0}
 .ms-tech-note{font-size:13px;line-height:1.5;opacity:.9}
 @media(max-width:600px){.ms-tech-box,.ms-tech-case{padding:12px}.ms-tech-hero{padding:15px}.ms-tech-actions>*{flex:1 1 135px}.ms-tech-checks{grid-template-columns:repeat(2,minmax(0,1fr))}}
 @media(max-width:350px){.ms-tech-checks{grid-template-columns:minmax(0,1fr)}}
 `;document.head.append(s);
}
function create({owner=false,onRequest=null,publicOnly=false}={}){
 installStyle();const panel=el('div',undefined,'ms-tech');
 const hero=el('div',undefined,'ms-tech-hero');hero.append(el('h2','Diagnóstico y recuperación'),el('p','Comprobá el estado real del servicio, identificá fallos y seguí un procedimiento seguro de resolución.'));panel.append(hero);
 const box=el('section',undefined,'ms-tech-box'),grid=el('div',undefined,'ms-tech-checks'),actions=el('div',undefined,'ms-tech-actions'),cells={};
 box.append(el('h2','Disponibilidad del sistema'));
 for(const [key,label] of Object.entries(CHECKS)){const card=el('div',undefined,'ms-tech-check'),value=el('strong','Sin verificar');card.append(el('small',label),value);cells[key]=value;grid.append(card);}
 const status=el('p','Sin comprobación reciente. Ejecutá el diagnóstico para obtener el estado actual.','ms-tech-status');status.setAttribute('role','status');
 const meta=el('p','Última comprobación: —','ms-tech-note');
 let busy=false,report=null;
 const button=(parent,label,fn,primary=false)=>{const b=el('button',label,'ms-tech-btn'+(primary?' primary':''));b.type='button';b.addEventListener('click',fn);parent.append(b);return b;};
 const link=(parent,label,href)=>{const a=el('a',label,'ms-tech-btn');a.href=href;a.target='_blank';a.rel='noopener noreferrer';parent.append(a);};
 async function attempt(){const c=new AbortController(),timeout=setTimeout(()=>c.abort(),8000);try{return await probe(root.fetch.bind(root),c.signal);}finally{clearTimeout(timeout);}}
 async function run(retry){
  if(busy)return;busy=true;check.disabled=reconnect.disabled=copy.disabled=true;status.textContent=retry?'Reintentando conexión…':'Ejecutando diagnóstico…';
  const start=performance.now();try{
   let result=await attempt();let attempts=1;if(retry&&result.state!=='ready'){await new Promise(resolve=>setTimeout(resolve,700));if(!panel.isConnected)return;result=await attempt();attempts++;}
   if(!panel.isConnected)return;
   const elapsedMs=Math.round(performance.now()-start),checkedAt=new Date().toISOString();
   report={checkedAt,elapsedMs,attempts,...result};
   for(const [key,value] of Object.entries(result.checks)){const cell=cells[key];cell.textContent=value===true?'Correcto':value===false?'Fallo detectado':'Sin verificar';cell.dataset.state=value===true?'ok':value===false?'error':'unknown';}
   status.textContent=result.state==='ready'?'Servicio disponible: los cuatro controles respondieron correctamente.':result.state==='not_ready'?'Servicio no disponible o controles pendientes. Consultá la guía de conexión.':'No se obtuvo una respuesta verificable. Revisá la red y el proveedor.';
   meta.textContent='Última comprobación: '+new Date(checkedAt).toLocaleString('es-PY')+' · '+elapsedMs+' ms de respuesta total · '+attempts+' intento(s)';
  }finally{busy=false;check.disabled=reconnect.disabled=false;copy.disabled=!report;}
 }
 const check=button(actions,'Ejecutar diagnóstico',()=>run(false),true),reconnect=button(actions,'Reintentar conexión',()=>run(true));
 const copy=button(actions,'Copiar informe técnico',async()=>{if(!report)return;try{await navigator.clipboard.writeText(JSON.stringify(report,null,2));status.textContent='Informe copiado sin credenciales ni datos de clientes.';}catch(_){status.textContent='No se pudo copiar automáticamente. Volvé a intentar desde un navegador compatible.';}});copy.disabled=true;
 box.append(grid,status,meta,actions,el('p','Reintentar solicita una nueva conexión a la aplicación; no cambia credenciales, no reinicia servidores y no garantiza reparar una caída del proveedor.','ms-tech-note'));panel.append(box);
 const tools=el('section',undefined,'ms-tech-box'),links=el('div',undefined,'ms-tech-actions');tools.append(el('h2','Herramientas y accesos'));
 link(links,'Estado de Neon','https://neonstatus.com/');link(links,'Estado de Vercel','https://www.vercel-status.com/');
 if(!publicOnly)link(links,'Diagnóstico sin iniciar sesión','/diagnostico.html');
 if(owner){
   for(const [label,page] of [['Panel de salud','salud-sistema'],['Actividad y alertas','actividad'],['Respaldos','admin-backups'],['Seguridad','admin-security-overview'],['Mantenimiento','admin-maintenance'],['Versiones y nube','admin-version-published'],['MATT AI','admin-matt-ai'],['Soporte','admin-support']]){
    const b=button(links,label,()=>{});b.dataset.adminGo=page;
   }
 }else if(typeof onRequest==='function')button(links,'Solicitar intervención',onRequest);
 tools.append(links,el('p','Las operaciones privilegiadas se realizan desde sus controles autorizados. No se ejecuta SQL arbitrario, no se muestran secretos ni se modifica producción desde este diagnóstico.','ms-tech-note'));panel.append(tools);
 const guides=el('section',undefined,'ms-tech-box');guides.append(el('h2','Guía de resolución de incidencias'),el('p','Buscá el caso y seguí los pasos en orden. No marques una incidencia como resuelta sin verificar el resultado.'));
 const search=el('input',undefined,'ms-tech-search');search.type='search';search.placeholder='Buscar: base de datos, licencia, respaldo…';search.setAttribute('aria-label','Buscar en la guía técnica');guides.append(search);
 const count=el('p','','ms-tech-note');count.setAttribute('role','status');guides.append(count);
 const cases=el('div',undefined,'ms-tech-cases');
 const normalize=v=>String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const records=GUIDE.filter(c=>!publicOnly||['db','server','blank','login','sync','slow'].includes(c[0])).map(c=>{
  const d=el('details',undefined,'ms-tech-case');d.append(el('summary',c[1]+' · Prioridad '+c[3].toLowerCase()),el('p',c[2]));
  const list=el('ol');for(const step of c[4])list.append(el('li',step));d.append(list,el('strong','Cómo comprobar que se resolvió'),el('p',c[5]));cases.append(d);return {d,words:normalize(c.join(' '))};
 });
 function filter(){const q=normalize(search.value.trim());let visible=0;for(const r of records){r.d.hidden=!!q&&!r.words.includes(q);if(!r.d.hidden)visible++;}count.textContent=visible+' procedimientos disponibles';}
 search.addEventListener('input',filter);filter();guides.append(cases);panel.append(guides);return panel;
}
root.MattsystemTechnicalCenter=Object.freeze({create});
function sync(){
 const pub=document.querySelector('[data-ms-public-diagnostics]');if(pub&&!pub.children.length)pub.append(create({publicOnly:true}));
 const mount=document.getElementById('msTechnicalMount');if(!mount)return;
 const allowed=root.PanaderiaAuth?.user?.isPlatformAdmin===true&&!document.body.classList.contains('admin-support-mode');
 if(!allowed){mount.replaceChildren();return;}
 if(document.getElementById('page-admin-tecnico')?.classList.contains('active')&&!mount.children.length)mount.append(create({owner:true}));
}
root.addEventListener('panaderia:logout',()=>document.getElementById('msTechnicalMount')?.replaceChildren());
 for(const event of ['panaderia:authenticated','panaderia:pagenavigate'])root.addEventListener(event,sync);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
 Promise.resolve(root.PanaderiaAuthReady).then(sync).catch(()=>{});
})(typeof window==='undefined'?globalThis:window);
