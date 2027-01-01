(function(){
'use strict';
const allowedBusiness=new Set(['dashboard','modulos','movimientos','notas','notificaciones','info','productos','empleados','configuracion','guia-uso','contacto-soporte','erp']);
const allowedAdmin=new Set(['admin-inicio','admin-security-overview','administracion','admin-licencias','admin-cotizador','admin-precios','admin-commercial','admin-contracts','admin-matt-ai','admin-panaderias','admin-usuarios','admin-equipo','admin-equipo-integrantes','admin-equipo-autorizaciones','admin-equipo-historial','admin-equipo-permisos','admin-version-published','admin-notificaciones','admin-support','admin-centro','admin-maintenance','novedades','guia-uso','accesos-rapidos','actividad','seguridad','salud-sistema','reportes-globales']);
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const visible=el=>{for(let n=el;n&&n!==document.body;n=n.parentElement){if(n!==el&&n.classList.contains('admin-nav-group__items'))continue;if(n.hidden||n.getAttribute('aria-hidden')==='true'||n.classList.contains('d-none')||getComputedStyle(n).display==='none'||getComputedStyle(n).visibility==='hidden')return false;}return true;};
const getUser=()=>window.PanaderiaAuth?.user;
const aliases={'admin-inicio':'inicio resumen plataforma bienvenida', 'admin-notificaciones':'avisos campana dispositivo mensajes alertas push comunicados', 'admin-panaderias':'negocios empresas comercios clientes registro', 'admin-usuarios':'usuarios cuentas personas', 'admin-licencias':'licencia vencimiento renovar plan prueba', 'seguridad':'mattsystem security seguridad riesgos proteccion actividad alertas sesiones accesos intentos fallidos panel salud errores lentitud diagnostico rendimiento mantenimiento respaldo respaldos copia copias backup', 'admin-centro':'gestion herramientas administracion nube', 'admin-support':'soporte tickets asistencia',dashboard:'inicio resumen balance resultados',movimientos:'registrar dinero ingreso ingresos gasto gastos pagos cobros caja finanzas',notas:'comprobantes emitir venta recibo cliente',productos:'mercadería catálogo disponibilidad stock',modulos:'registrar venta ventas inventario compras proveedores clientes sucursales pedidos fiado deuda informes caja producción gasto gastos',empleados:'personal sueldo salario pagos',configuracion:'perfil negocio datos logo contacto preferencias',info:'licencia plan suscripción vencimiento',notificaciones:'avisos mensajes novedades', 'contacto-soporte':'ayuda asistencia problema contacto', 'guia-uso':'tutorial aprender pasos ayuda', 'admin-equipo':'invitar crear integrante', 'admin-equipo-integrantes':'equipo personal administrador miembro', 'admin-equipo-autorizaciones':'solicitudes aprobar rechazar', 'admin-equipo-historial':'actividad registro acciones', 'admin-equipo-permisos':'roles acceso permisos'};
function matchesSearch(label,page,query){const haystack=norm(label+' '+page+' '+(aliases[page]||''));return norm(query).trim().split(/\s+/).filter(Boolean).every(word=>haystack.includes(word));}
function links(){const user=getUser();if(!user)return [];const keys=user.isPlatformAdmin===true?allowedAdmin:allowedBusiness;
 return [...document.querySelectorAll('.nav-menu a[data-page-link]')].filter(a=>keys.has(a.dataset.pageLink)&&visible(a)).filter((a,i,arr)=>arr.findIndex(x=>x.dataset.pageLink===a.dataset.pageLink)===i);}
const key=()=>{const u=getUser();const id=u?.id||u?.userId||u?.user_id,business=u?.businessId||u?.business_id||u?.business?.id||'';return id?'mattsystem_welcome_v1:'+id+':'+business:null;};
const read=()=>{try{const k=key();return k?JSON.parse(localStorage.getItem(k)||'[]'):[];}catch(_){return [];}};
const mark=page=>{try{const k=key();if(k)localStorage.setItem(k,JSON.stringify([...new Set([...read(),page])]));}catch(_){}};
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
function init(){const trigger=document.getElementById('mattsystemGuideButton');if(!trigger||document.getElementById('mattsystemGuideDialog'))return;
 const dialog=make('dialog');dialog.id='mattsystemGuideDialog';dialog.setAttribute('aria-labelledby','mattsystemGuideTitle');
 const heading=make('div',undefined,'guide-heading'),title=make('h2','Accesos y bienvenida');title.id='mattsystemGuideTitle';title.style.fontSize='18px';const close=make('button','Cerrar','btn btn-outline-bakery');close.type='button';close.addEventListener('click',()=>dialog.close());heading.append(title,close);const description=make('p','Buscá un apartado disponible para tu cuenta.','text-muted');const input=make('input',undefined,'form-control');input.type='search';input.placeholder='Ej.: registrar gasto, fiado, empleados';input.setAttribute('aria-label','Buscar apartados');const results=make('div',undefined,'guide-actions');const notice=make('p',undefined,'text-muted small');dialog.append(heading,description,input,results,notice);document.body.append(dialog);
 const draw=()=>{results.replaceChildren();const user=getUser();if(!user){notice.textContent='Iniciá sesión para ver tus accesos.';return;}const visited=read(),query=norm(input.value).trim(),all=links();const filtered=all.filter(a=>matchesSearch(a.textContent,a.dataset.pageLink,query));for(const a of filtered){const page=a.dataset.pageLink;const label=a.querySelector('span')?.textContent?.trim()||a.textContent.trim();const button=make('button',(visited.includes(page)?'✓ ':'')+label,'btn btn-outline-bakery');button.type='button';button.addEventListener('click',()=>{dialog.close();mark(page);a.click();});results.append(button);}notice.textContent=filtered.length?visited.filter(k=>all.some(a=>a.dataset.pageLink===k)).length+' apartados visitados desde esta guía.':'No encontramos apartados habilitados. Probá otra palabra o consultá a soporte.';};
 trigger.addEventListener('click',()=>{if(!getUser())return;const panel=document.getElementById('accountMenuPanel'),toggle=document.getElementById('accountMenuToggle');if(panel&&!panel.hidden)toggle?.click();input.value='';draw();dialog.showModal();input.focus();});input.addEventListener('input',draw);
 window.addEventListener('panaderia:authenticated',()=>{if(dialog.open)dialog.close();});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
// Official illustrated PDF guides. Visibility follows the verified platform role;
// actual access is checked again by the API on every view or download.
(function(){
'use strict';
const copies={
 es:{nav:'Guía de uso',admin:'Manual del administrador',client:'Manual de clientes',infoAdmin:'PDF · 16 páginas · Español',infoClient:'PDF · 24 páginas · Español',view:'Consultar guía',download:'Descargar PDF'},
 en:{nav:'User guide',admin:'Administrator manual',client:'Customer manual',infoAdmin:'PDF · 16 pages · Spanish',infoClient:'PDF · 24 pages · Spanish',view:'View guide',download:'Download PDF'},
 pt:{nav:'Guia de uso',admin:'Manual do administrador',client:'Manual de clientes',infoAdmin:'PDF · 16 páginas · Espanhol',infoClient:'PDF · 24 páginas · Espanhol',view:'Consultar guia',download:'Baixar PDF'}
};
const node=(tag,copy,cl)=>{const n=document.createElement(tag);if(copy)n.textContent=copy;if(cl)n.className=cl;return n;};
let queued=false;
function sync(){
 const user=window.PanaderiaAuth?.user,body=document.body;
 const guide=document.getElementById('page-guia-uso'),nav=document.querySelector('#sidebar .nav-menu')||document.querySelector('.nav-menu');
 const admin=!!(user?.isPlatformAdmin===true&&!body.classList.contains('admin-support-mode'));
 const lang=(document.documentElement.lang||'es').split('-')[0],copy=copies[lang]||copies.es;
 let card=document.getElementById('msOfficialManual'),link=document.getElementById('msAdminManualNav');
 if(!admin){link?.remove();link=null;}
 if(!user||!guide){card?.remove();return;}
 // The original admin shell hides business links. Provide a dedicated link
 // in the platform menu while reusing the canonical guide navigation handler.
 if(admin&&nav){
  if(!link){
   link=node('a',null,'nav-link');link.id='msAdminManualNav';link.href='#guia-uso';
   const icon=node('i',null,'bi bi-book-half');icon.setAttribute('aria-hidden','true');
   link.append(icon,node('span',copy.nav));
   link.addEventListener('click',event=>{
    const u=window.PanaderiaAuth?.user;
    if(u?.isPlatformAdmin!==true||document.body.classList.contains('admin-support-mode')){event.preventDefault();return;}
    const original=document.querySelector('.nav-menu a[data-page-link="guia-uso"]');
    if(original){
     event.preventDefault();
     // The canonical delegated handler ignores hidden links. Enable this
     // route only during its synchronous click, then restore the shell.
     const wasHidden=original.hidden;original.hidden=false;
     try{original.click();}finally{original.hidden=wasHidden;}
    }
   });
   const legal=nav.querySelector('#msLegalNav');if(legal)legal.before(link);else nav.append(link);
  }
  const label=link.querySelector('span');if(label.textContent!==copy.nav)label.textContent=copy.nav;
  const active=guide.classList.contains('active');link.classList.toggle('active',active);
  if(active){if(link.getAttribute('aria-current')!=='page')link.setAttribute('aria-current','page');}
  else link.removeAttribute('aria-current');
 }
 const kind=admin?'administrator':'client',key=kind+':'+lang;
 if(card?.dataset.manualKey===key&&card.parentElement===guide)return;
 card?.remove();
 card=node('article',null,'panel settings-card mb-3');card.id='msOfficialManual';card.dataset.manualKey=key;
 const heading=node('div',null,'panel-heading'),column=node('div');
 const h=node('h3',admin?copy.admin:copy.client),info=node('p',admin?copy.infoAdmin:copy.infoClient,'text-muted mb-0');
 column.append(h,info);heading.append(column);
 const actions=node('div',null,'d-flex flex-wrap gap-2');actions.style.marginTop='10px';
 const url='/api/manuals/'+kind;
 const view=node('a',null,'btn btn-bakery'),down=node('a',null,'btn btn-outline-bakery');
 function addAction(a,icon,label,href){
  const i=node('i',null,'bi '+icon+' me-1');i.setAttribute('aria-hidden','true');
  a.append(i,node('span',label));a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.style.minHeight='44px';
 }
 addAction(view,'bi-book',copy.view,url);addAction(down,'bi-download',copy.download,url+'?download=1');
 actions.append(view,down);card.append(heading,actions);
 const title=guide.querySelector(':scope > .page-heading');if(title)title.after(card);else guide.prepend(card);
}
function schedule(){if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;sync();});}}
function init(){
 for(const event of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','mattsystem:localized','pageshow'])window.addEventListener(event,schedule);
 new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class']});
 new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 schedule();
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
