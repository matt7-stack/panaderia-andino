'use strict';
(() => {
 function init() {
  if(window.PanaderiaAuth?.user?.isPlatformAdmin!==true)return;
  const nav = document.querySelector('.nav-menu');
  if (!nav || nav.dataset.adminGrouped === 'true') return;
  const groups = [
    { title: 'Inicio', icon: 'bi-house-door', pages: ['admin-inicio'], direct: true },
    { title: 'Principal', icon: 'bi-house-door', pages: ['dashboard','movimientos','notas','notificaciones','info','productos','empleados','modulos','erp'], open: true },
    { title: 'Administración', icon: 'bi-shield-lock', pages: ['administracion','admin-centro','admin-maintenance'], open: false },
    { title: 'Negocios', icon: 'bi-shop-window', pages: ['admin-panaderias'], direct: true },
    { title: 'Usuarios', icon: 'bi-people', pages: ['admin-usuarios'], direct: true },
    { title: 'Equipo de trabajo', icon: 'bi-person-gear', pages: ['admin-equipo','admin-equipo-integrantes','admin-equipo-autorizaciones','admin-equipo-historial','admin-equipo-permisos'], open: false },
    { title: 'Comercial', icon: 'bi-briefcase', pages: ['admin-licencias','admin-cotizador','admin-commercial','admin-contracts'], open: false },
    { title: 'Precios', icon: 'bi-tags', pages: ['admin-precios'], open: false },
    { title: 'Operaciones', icon: 'bi-diagram-3', pages: ['reportes-globales'], open: false },
    { title: 'MATT AI', icon: 'bi-stars', pages: ['admin-matt-ai'], direct: true },
    { title: 'Control y seguridad', icon: 'bi-shield-check', pages: ['actividad','seguridad','admin-security-overview','salud-sistema'], open: false },
    { title: 'Soporte y comunicación', icon: 'bi-headset', pages: ['admin-notificaciones','admin-support'], open: false },
    { title: 'Preferencias y ayuda', icon: 'bi-sliders', pages: ['configuracion','guia-uso','contacto-soporte','novedades','admin-version-published'], open: false }
  ];
  const links = [...nav.querySelectorAll(':scope > a[data-page-link]')];
  const byPage = new Map(links.map(link => [link.dataset.pageLink, link]));
  const style = document.createElement('style');
  style.textContent = `
    .nav-menu{gap:4px!important}
    #adminQuickActionsMount .quick-actions-section{margin:0 0 18px}
    #adminQuickActionsMount .quick-actions-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    @media(max-width:680px){#adminQuickActionsMount .quick-actions-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#adminQuickActionsMount .quick-action{padding:9px 8px;gap:7px}#adminQuickActionsMount .quick-action-icon{width:30px;height:30px;flex:0 0 30px}#adminQuickActionsMount .quick-action>i{display:none}}
    .admin-nav-group{display:grid;gap:5px;min-width:0}
    .admin-nav-group[hidden]{display:none!important}
    .admin-nav-group__toggle{width:100%;display:flex;align-items:center;gap:9px;padding:8px 12px;border:0;border-radius:8px;color:#cdb59f;background:transparent;text-align:left;font:700 9px/1.2 'DM Sans',sans-serif;letter-spacing:1.1px;text-transform:uppercase}
    .admin-nav-group__toggle:hover,.admin-nav-group__toggle:focus-visible{color:#fff;background:rgba(255,255,255,.07);outline:none}
    .admin-nav-group__toggle i:first-child{font-size:13px;color:#e3bd95}
    .admin-nav-group__chevron{margin-left:auto;font-size:10px;transition:transform .18s}
    .admin-nav-group__toggle[aria-expanded="true"] .admin-nav-group__chevron{transform:rotate(90deg)}
    .admin-nav-group__items{display:grid;gap:5px;min-width:0}
    .admin-nav-group__items[hidden]{display:none!important}
    .admin-nav-group .nav-link{min-height:41px;font-size:11px}
  `;
  document.head.appendChild(style);
  const shortcutSection = document.querySelector('.quick-actions-section');
  const shortcutMount = document.getElementById('adminQuickActionsMount');
  if (shortcutSection && shortcutMount) { shortcutSection.querySelector('.section-title h3').textContent = 'Accesos rápidos'; shortcutSection.querySelector('.section-title .eyebrow').textContent = 'HERRAMIENTAS'; shortcutMount.appendChild(shortcutSection); }
  const fragments = [];
  const groupNodes = [];
  for (const definition of groups) {
    const items = definition.pages.map(page => byPage.get(page)).filter(Boolean);
    if (!items.length) continue;
    const section = document.createElement('section');
    section.className = 'admin-nav-group';
    section.dataset.adminNavGroup = definition.title;
    if (definition.direct) {
      section.classList.add('admin-nav-group--direct');
      for (const link of items) section.appendChild(link);
      fragments.push(section);
      groupNodes.push({section,items});
      continue;
    }
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'admin-nav-group__toggle';
    toggle.setAttribute('aria-expanded', definition.open ? 'true' : 'false');
    toggle.innerHTML = '<i class="bi ' + definition.icon + '" aria-hidden="true"></i><span>' + definition.title + '</span><i class="bi bi-chevron-right admin-nav-group__chevron" aria-hidden="true"></i>';
    const content = document.createElement('div');
    content.className = 'admin-nav-group__items';
    content.hidden = !definition.open;
    for (const link of items) content.appendChild(link);
    toggle.addEventListener('click', () => {
      content.hidden = !content.hidden;
      toggle.setAttribute('aria-expanded', content.hidden ? 'false' : 'true');
    });
    section.append(toggle, content);
    fragments.push(section);
    groupNodes.push({section,content,toggle,items});
  }
  // Los enlaces nuevos conservan su visibilidad y sus listeners aunque todavía
  // no tengan un grupo asignado.
  const ungroupedLinks = links.filter(link => link.parentElement === nav);
  nav.replaceChildren(...fragments, ...ungroupedLinks);
  nav.dataset.adminGrouped = 'true';
  function syncVisibility() {
    const platformAdmin=window.PanaderiaAuth?.user?.isPlatformAdmin===true;
    const platformGroups=new Set(['Inicio','Administración','Negocios','Usuarios','Equipo de trabajo','Comercial','Precios','Operaciones','MATT AI','Control y seguridad','Soporte y comunicación']);
    for (const group of groupNodes) {
      const visible = (!platformGroups.has(group.section.dataset.adminNavGroup)||platformAdmin) && group.items.some(link => !link.hidden);
      if (group.section.hidden !== !visible) group.section.hidden = !visible;
    }
  }
  nav.addEventListener('click', event => {
    const link = event.target.closest('[data-page-link]');
    if (!link) return;
    const group = link.closest('.admin-nav-group');
    if (group) {
      const content = group.querySelector('.admin-nav-group__items');
      const toggle = group.querySelector('.admin-nav-group__toggle');
      if (content && toggle) { content.hidden = false; toggle.setAttribute('aria-expanded','true'); }
    }
  });
  function syncQuickActionsVisibility() {
    const section = document.querySelector('#adminQuickActionsMount .quick-actions-section');
    if (!section) return;
    const user = window.PanaderiaAuth?.user;
    const isPlatformAdmin = user?.isPlatformAdmin === true;
    const inBusinessSupport = document.body.classList.contains('admin-support-mode') &&
      Boolean(window.PanaderiaAuth?.selectedBusinessId);
    section.hidden = isPlatformAdmin && !inBusinessSupport;
    const heading = section.querySelector('.section-title h3');
    const eyebrow = section.querySelector('.section-title .eyebrow');
    if (heading) heading.textContent = inBusinessSupport ? 'Accesos rápidos del negocio' : 'Accesos rápidos';
    if (eyebrow) eyebrow.textContent = inBusinessSupport ? 'ASISTENCIA AL NEGOCIO' : 'HERRAMIENTAS';
  }
  window.addEventListener('panaderia:authenticated', () => { syncVisibility(); syncQuickActionsVisibility(); });
  new MutationObserver(syncQuickActionsVisibility).observe(document.body,{attributes:true,attributeFilter:['class']});
  window.addEventListener('panaderia:pagenavigate', () => {
    syncQuickActionsVisibility();
    const activeLink = nav.querySelector('.nav-link.active[data-page-link]');
    const activeGroup = activeLink?.closest('.admin-nav-group');
    if (activeGroup) {
      const content = activeGroup.querySelector('.admin-nav-group__items');
      const toggle = activeGroup.querySelector('.admin-nav-group__toggle');
      if (content && toggle) { content.hidden = false; toggle.setAttribute('aria-expanded','true'); }
    }
  });
  new MutationObserver(syncVisibility).observe(nav,{subtree:true,attributes:true,attributeFilter:['hidden','class']});
  syncVisibility();
  syncQuickActionsVisibility();
 }
 window.addEventListener('panaderia:authenticated',init);
 Promise.resolve(window.PanaderiaAuthReady).then(init,init);
})();


/* Owner-only experience: uses existing authorized endpoints and navigation. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const auth=()=>window.PanaderiaAuth;
 const owner=()=>auth()?.user?.isPlatformAdmin===true&&!document.body.classList.contains('admin-support-mode')?auth().user:null;
 const same=user=>owner()===user;
 const api=(path,opts)=>auth().api(path,opts);
 const json=(method,body)=>({method,body:JSON.stringify(body)});
 const node=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 const btn=(text,fn)=>{const el=node('button',text,'btn btn-outline-bakery btn-sm');el.type='button';el.addEventListener('click',fn);return el;};
 const currentId=()=>{const u=owner();return u&&(u.id||u.userId||u.user_id);};
 const key=()=>currentId()?'mattsystem.owner.experience.v1:'+currentId():null;
 const read=()=>{try{const k=key();return k?JSON.parse(localStorage.getItem(k)||'{}')||{}:{};}catch(_){return {};}};
 const save=patch=>{try{const k=key();if(k)localStorage.setItem(k,JSON.stringify({...read(),...patch}));}catch(_){}};
 const go=page=>{if(!owner())return;const link=[...document.querySelectorAll('.nav-menu [data-page-link]')].find(el=>el.dataset.pageLink===page&&!el.hidden);link?.click();};
 const busyState={pending:false,enabled:false,available:true};
 let scope=null,noticeDialog=null,customDialog=null,bellList=null,bellStatus=null,noticeSnapshot=null,noticeSignature=null,deviceSequence=0;
 function setUnread(count){
   const badge=$('msOwnerUnread'),bell=$('msOwnerBell');if(!badge||!bell)return;
   const n=Number(count)||0;badge.textContent=n>99?'99+':String(n);badge.hidden=n<=0;bell.setAttribute('aria-label','Mis notificaciones'+(n?' ('+n+' sin leer)':''));
 }
 function syncBadge(){setUnread(owner()?Number($('notificationNavCount')?.textContent)||0:0);}
 const noticeDate=value=>{const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('es-PY',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'short'}):'';};
 function renderNotices(container,items,user){
   if(!container||!same(user))return;
   const fragment=document.createDocumentFragment();
   for(const notice of items){
     const row=node('article',undefined,'ms-owner-notice');row.dataset.unread=String(!notice.read_at);
     const copy=node('div',undefined,'ms-owner-notice-copy');copy.append(node('strong',String(notice.title||'Aviso')),node('p',String(notice.message||'')),node('small',[notice.business_name,noticeDate(notice.created_at)].filter(Boolean).join(' · ')));
     row.append(copy);
     if(!notice.read_at){
       const readButton=btn('Marcar leída',async()=>{
         if(!same(user))return;readButton.disabled=true;
         try{await api('/api/notifications',json('PATCH',{id:notice.id}));if(!same(user))return;await loadNotices(true);}
         catch(error){if(same(user)){readButton.disabled=false;readButton.textContent='Reintentar';}}
       });
       row.append(readButton);
     }else row.append(node('small','Leída','text-muted'));
     fragment.append(row);
   }
   if(!items.length)fragment.append(node('p','Todavía no tenés avisos.','text-muted'));
   container.replaceChildren(fragment);
 }
 function receiveNotices(items,user){
   if(!same(user)||!Array.isArray(items))return;
   const signature=JSON.stringify(items.map(n=>[n.id,n.title,n.message,n.read_at,n.created_at,n.business_name]));
   const previous=noticeSnapshot;
   noticeSnapshot={user,items,at:Date.now()};
   setUnread(items.filter(n=>!n.read_at).length);
   if(previous?.user!==user||noticeSignature!==signature){
     renderNotices($('msOwnerInboxList'),items,user);
     renderNotices(bellList,items.slice(0,8),user);
     noticeSignature=signature;
   }
   if(bellStatus)bellStatus.textContent='Última consulta: '+noticeDate(Date.now());
 }
 function noticeError(user){
   if(!same(user))return;
   if(bellStatus)bellStatus.textContent='No se pudieron actualizar los avisos. Reintentá.';
   const list=$('msOwnerInboxList');if(list&&!noticeSnapshot)list.replaceChildren(node('p','No se pudieron cargar los avisos. Usá Actualizar.','text-muted'));
 }
 function loadNotices(force=false){
   const user=owner();if(!user)return Promise.resolve();
   if(!force&&noticeSnapshot?.user===user&&Date.now()-noticeSnapshot.at<15000)return Promise.resolve();
   return Promise.resolve(window.refreshNotifications?.(force));
 }
 const deadline=(promise,ms=4500)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('No se pudo comprobar el servicio de notificaciones.')),ms);Promise.resolve(promise).then(v=>{clearTimeout(timer);resolve(v);},e=>{clearTimeout(timer);reject(e);});});
 const supports=()=>('serviceWorker'in navigator)&&('PushManager'in window)&&('Notification'in window);
 async function getRegistration(){if(!supports())throw Error('Este navegador no admite notificaciones push.');return deadline(navigator.serviceWorker.ready);}
 function updatePush(text,enabled=false,available=true){
   const status=$('msOwnerPushStatus'),toggle=$('msOwnerPushToggle'),test=$('msOwnerPushTest');
   busyState.enabled=enabled;busyState.available=available;if(status)status.textContent=text;
   if(toggle){toggle.textContent=enabled?'Desactivar en este dispositivo':'Activar en este dispositivo';toggle.disabled=!available||busyState.pending;}
   if(test)test.disabled=!enabled||busyState.pending;
 }
 function setPushBusy(value){busyState.pending=value;const toggle=$('msOwnerPushToggle'),test=$('msOwnerPushTest');if(toggle)toggle.disabled=value||!busyState.available;if(test)test.disabled=value||!busyState.enabled;}
 async function pushStatus(){
   const user=owner();if(!user||busyState.pending)return;
   const seq=++deviceSequence;
   if(!supports()){updatePush('Este navegador o dispositivo no admite Web Push. En iPhone/iPad abrí la app instalada en la pantalla de inicio.',false,false);return;}
   if(Notification.permission==='denied'){updatePush('Permiso bloqueado: habilitá las notificaciones desde los ajustes del dispositivo.',false,false);return;}
   setPushBusy(true);updatePush('Comprobando este dispositivo…');
   let state;
   try{
     const reg=await getRegistration(),sub=await reg.pushManager.getSubscription();
     if(!same(user)||seq!==deviceSequence)return;
     if(!sub){state=['Todavía no activaste las notificaciones para esta cuenta en este dispositivo.',false,true];}
     else{
       const result=await api('/api/push/admin-device',json('POST',{action:'status',endpoint:sub.endpoint}));
       if(!same(user)||seq!==deviceSequence)return;
       state=result.registered&&result.configured&&Notification.permission==='granted'?['Activadas para tu cuenta en este dispositivo.',true,true]:result.configured?['Este dispositivo no está registrado para tu cuenta. Activá las notificaciones.',false,true]:['El servidor de notificaciones no está configurado.',false,false];
     }
   }catch(error){state=[error.message||'No se pudo comprobar este dispositivo.',false,true];}
   finally{if(same(user)&&seq===deviceSequence){setPushBusy(false);if(state)updatePush(...state);}}
 }
 function bytes(key){const padded=key+'='.repeat((4-key.length%4)%4);return Uint8Array.from(atob(padded.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));}
 async function togglePush(){
   const user=owner();if(!user||busyState.pending||!supports())return;
   const wasEnabled=busyState.enabled;setPushBusy(true);
   let newSub=null;
   try{
     if(!wasEnabled){
       const permission=Notification.permission==='granted'?'granted':await Notification.requestPermission();
       if(permission!=='granted')throw Error('No se concedió permiso para las notificaciones.');
     }
     const reg=await getRegistration(),current=await reg.pushManager.getSubscription();
     if(!same(user))return;
     if(wasEnabled&&current){
       await api('/api/push/subscriptions',json('DELETE',{endpoint:current.endpoint}));
       await current.unsubscribe();
     }else if(!wasEnabled){
       const key=await api('/api/push/public-key');if(!key.configured||!key.publicKey)throw Error('El servidor no tiene configurado Web Push.');
       // A subscription owned by a different login is never reused.
       if(current)await current.unsubscribe();
       const sub=(newSub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes(key.publicKey)}));
       if(!same(user)){if(newSub)await newSub.unsubscribe();return;}
       await api('/api/push/subscriptions',json('POST',{subscription:sub.toJSON()}));
     }
     if(same(user)){setPushBusy(false);await pushStatus();}
   }catch(error){
     if(newSub)try{await newSub.unsubscribe();}catch(_){}
     if(same(user)){setPushBusy(false);updatePush(error.message||'No se pudo cambiar la configuración.',wasEnabled,true);}
   }finally{if(same(user))setPushBusy(false);}
 }
 async function testPush(){
   const user=owner();if(!user||busyState.pending||!busyState.enabled)return;
   setPushBusy(true);
   try{
     const reg=await getRegistration(),sub=await reg.pushManager.getSubscription();if(!sub)throw Error('El dispositivo ya no está suscrito.');
     const result=await api('/api/push/admin-device',json('POST',{action:'test',endpoint:sub.endpoint}));
     if(!same(user))return;
     updatePush(result.accepted?'El servicio push aceptó la prueba. Verificá que aparezca en las notificaciones del dispositivo.':'La prueba quedó en el sistema, pero el servicio push no confirmó el envío. Revisá la configuración.',busyState.enabled,true);
     await loadNotices(true);
   }catch(error){if(same(user))updatePush(error.message||'No se pudo enviar la prueba.',busyState.enabled,true);}
   finally{if(same(user))setPushBusy(false);}
 }
 async function disableForLogout(){
   const user=auth()?.user;if(user?.isPlatformAdmin!==true||!supports())return;
   try{await deadline((async()=>{
     const reg=await navigator.serviceWorker.getRegistration(),sub=await reg?.pushManager.getSubscription();if(!sub)return;
     const check=await api('/api/push/admin-device',json('POST',{action:'status',endpoint:sub.endpoint}));
     if(!check.registered)return;
     await sub.unsubscribe();
     await api('/api/push/subscriptions',json('DELETE',{endpoint:sub.endpoint}));
   })(),3000);}catch(_){}
 }
 function createDialog(id,title){
   const d=node('dialog',undefined,'ms-owner-dialog');d.id=id;const head=node('div',undefined,'ms-owner-dialog-head');
   const h=node('h2',title);h.id=id+'Title';d.setAttribute('aria-labelledby',h.id);head.append(h,btn('Cerrar',()=>d.close()));d.append(head);document.body.append(d);return d;
 }
 function openNotices(){
   if(!owner()||!noticeDialog)return;noticeDialog.showModal();loadNotices(true);
 }
 function personalize(){
   if(!owner())return;const p=read();const folded=p.folded===true;
   document.body.classList.toggle('ms-owner-sidebar-folded',folded);
   const fold=$('msOwnerSidebar');if(fold){fold.setAttribute('aria-expanded',String(!folded));fold.setAttribute('aria-label',folded?'Expandir menú':'Plegar menú');fold.title=folded?'Expandir menú':'Plegar menú';}
   const home=$('page-admin-inicio');if(!home)return;
   const selectors={activity:'.ms-home-activity',backups:'.ms-home-right>.ms-home-panel:first-child',version:'.ms-home-release'};
   for(const [k,selector]of Object.entries(selectors)){const el=home.querySelector(selector);if(el)el.hidden=p[k]===false;}
   const right=home.querySelector('.ms-home-right');if(right)right.hidden=p.backups===false&&p.version===false;
   home.classList.toggle('ms-owner-custom-layout',Object.keys(selectors).some(k=>p[k]===false));
 }
 function openCustomize(){
   if(!owner()||!customDialog)return;
   const p=read();for(const box of customDialog.querySelectorAll('input[data-home-panel]'))box.checked=p[box.dataset.homePanel]!==false;
   customDialog.showModal();
 }
 function sync(){
   const user=owner();const toolbar=$('msOwnerToolbar'),account=$('msOwnerAccountNotifications');
   if(toolbar)toolbar.hidden=!user;if(account)account.hidden=!user;
   if(!user){
     scope=null;noticeSnapshot=null;noticeSignature=null;deviceSequence++;busyState.pending=false;busyState.enabled=false;busyState.available=true;setUnread(0);
     document.body.classList.remove('ms-owner-sidebar-folded');if(noticeDialog?.open)noticeDialog.close();if(customDialog?.open)customDialog.close();
     const list=$('msOwnerInboxList');if(list)list.replaceChildren(node('p','Consultando avisos…','text-muted'));bellList?.replaceChildren();
     return;
   }
   if(scope!==user){scope=user;noticeSnapshot=null;noticeSignature=null;deviceSequence++;busyState.pending=false;busyState.enabled=false;busyState.available=true;const list=$('msOwnerInboxList');if(list)list.replaceChildren(node('p','Consultando avisos…','text-muted'));bellList?.replaceChildren();if(bellStatus)bellStatus.textContent='Consultando avisos…';personalize();setUnread(0);}
   if(location.hash==='#admin-notificaciones'&&document.querySelector('#page-admin-notificaciones.active')){loadNotices();pushStatus();}
 }
 function init(){
   if(!$('msOwnerToolbar')||noticeDialog)return;
   const style=node('style');style.textContent=
     '.ms-owner-toolbar{display:flex;gap:5px;align-items:center;flex-shrink:0}.ms-owner-toolbar[hidden],#msOwnerAccountNotifications[hidden]{display:none!important}.ms-owner-toolbar .btn{min-width:34px;min-height:34px;padding:5px 7px!important}.ms-owner-bell{position:relative}.ms-owner-bell span{position:absolute;right:-5px;top:-7px;border-radius:12px;background:#b91c1c;color:white;font-size:10px;padding:1px 4px;min-width:15px;text-align:center}.ms-owner-dialog{width:min(94vw,520px);max-height:85dvh;overflow:auto;border:1px solid var(--ms-line,#b8cbd7);border-radius:14px;padding:16px;background:var(--ms-panel,#fff);color:var(--ms-text,#173249);box-shadow:0 20px 70px #0005}.ms-owner-dialog::backdrop{background:#06152299}.ms-owner-dialog-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:12px}.ms-owner-dialog-head h2{font-size:18px;margin:0}.ms-owner-notice-list{display:grid;gap:8px}.ms-owner-notice{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:12px;border:1px solid var(--ms-line,#c7dbe7);border-radius:9px;min-width:0}.ms-owner-notice[data-unread="true"]{border-left:4px solid #1497a8}.ms-owner-notice-copy{min-width:0;flex:1;overflow-wrap:anywhere}.ms-owner-notice-copy p{white-space:pre-wrap;font-size:13px;margin:4px 0}.ms-owner-notice-copy small{font-size:11px}.ms-owner-notice button{flex-shrink:0}.ms-owner-activity-link{width:100%;color:inherit;border:0;background:transparent;text-align:left;cursor:pointer}.ms-owner-activity-link:hover,.ms-owner-activity-link:focus-visible{background:var(--home-row);outline-color:var(--home-accent)}.ms-owner-comparison{font-weight:650!important}.ms-owner-customize{color:#fff!important;border-color:#72a0b1!important}.ms-owner-custom-layout .ms-home-panels{grid-template-columns:repeat(auto-fit,minmax(min(100%,260px),1fr))!important}.ms-owner-custom-layout [hidden]{display:none!important}.ms-owner-custom-layout .ms-home-right{grid-template-rows:auto!important}html[data-mattsystem-theme="dark"] .ms-owner-dialog{background:#092034;color:#f0f7fc}.ms-owner-preference{display:flex;gap:10px;align-items:center;padding:9px 0}.ms-owner-preference input{width:18px;height:18px}@media(min-width:1025px){body.platform-admin.ms-owner-sidebar-folded:not(.admin-support-mode) .sidebar{transform:translateX(-110%)!important}body.platform-admin.ms-owner-sidebar-folded:not(.admin-support-mode) .main-content{margin-left:0!important}}@media(max-width:1024px){.ms-owner-fold{display:none!important}}@media(max-width:480px){.ms-owner-toolbar{gap:3px}.ms-owner-toolbar .btn{min-width:29px;min-height:30px;padding:4px!important}.ms-owner-notice{flex-direction:column}}';
   document.head.append(style);
   noticeDialog=createDialog('msOwnerNoticeDialog','Mis notificaciones');
   const tools=node('div',undefined,'d-flex flex-wrap gap-2 mb-3');
   tools.append(btn('Actualizar',()=>loadNotices(true)),btn('Ver todos y configurar dispositivo',()=>{noticeDialog.close();go('admin-notificaciones');}));
   bellStatus=node('p','Consultando avisos…','text-muted small');bellStatus.setAttribute('role','status');
   bellList=node('div',undefined,'ms-owner-notice-list');noticeDialog.append(tools,bellStatus,bellList);
   customDialog=createDialog('msOwnerCustomizeDialog','Personalizar Inicio');customDialog.append(node('p','Elegí qué bloques opcionales querés mostrar. El estado del sistema siempre permanece visible.','small text-muted'));
   for(const [key,label]of [['activity','Actividad reciente'],['backups','Copias de seguridad'],['version','Versión publicada']]){
     const wrapper=node('label',undefined,'ms-owner-preference'),box=node('input');box.type='checkbox';box.dataset.homePanel=key;box.addEventListener('change',()=>{if(!owner())return;save({[key]:box.checked});personalize();});wrapper.append(box,node('span',label));customDialog.append(wrapper);
   }
   customDialog.append(btn('Restablecer vista',()=>{if(!owner())return;save({activity:true,backups:true,version:true,folded:false});personalize();for(const b of customDialog.querySelectorAll('input'))b.checked=true;}));
   $('msOwnerSearch')?.addEventListener('click',()=>{if(owner())$('mattsystemGuideButton')?.click();});
   $('msOwnerBell')?.addEventListener('click',openNotices);
   $('msOwnerAccountNotifications')?.addEventListener('click',()=>{if(!owner())return;if(!$('accountMenuPanel')?.hidden)$('accountMenuToggle')?.click();go('admin-notificaciones');});
   $('msOwnerSidebar')?.addEventListener('click',()=>{if(!owner())return;save({folded:read().folded!==true});personalize();});
   $('msOwnerCustomize')?.addEventListener('click',openCustomize);
   $('msOwnerPushToggle')?.addEventListener('click',togglePush);
   $('msOwnerPushTest')?.addEventListener('click',testPush);
   $('msOwnerInboxRefresh')?.addEventListener('click',()=>{loadNotices(true);pushStatus();});
   const badge=$('notificationNavCount');if(badge)new MutationObserver(syncBadge).observe(badge,{childList:true,subtree:true,characterData:true});
   window.addEventListener('panaderia:authenticated',sync);window.addEventListener('panaderia:logout',sync);window.addEventListener('panaderia:pagenavigate',sync);
   new MutationObserver(()=>{const user=owner();if(user!==scope)sync();}).observe(document.body,{attributes:true,attributeFilter:['class']});
   document.addEventListener('visibilitychange',()=>{if(!document.hidden&&owner()&&(noticeDialog.open||document.querySelector('#page-admin-notificaciones.active'))){loadNotices();pushStatus();}});
   window.MattsystemAdminExperience={disableForLogout,receiveNotices,noticeError};
   Promise.resolve(window.PanaderiaAuthReady).then(sync,sync);sync();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();
