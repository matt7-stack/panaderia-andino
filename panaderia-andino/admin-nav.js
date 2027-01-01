'use strict';
(() => {
 function init() {
  if(window.PanaderiaAuth?.user?.isPlatformAdmin!==true)return;
  const nav = document.querySelector('.nav-menu');
  if (!nav || nav.dataset.adminGrouped === 'true') return;
  const groups = [
    { title: 'Inicio', icon: 'bi-house-door', pages: ['admin-inicio'], direct: true },
    { title: 'Principal', icon: 'bi-house-door', pages: ['dashboard','movimientos','notas','notificaciones','info','productos','empleados','modulos','erp'], open: true },
    { title: 'Administración', icon: 'bi-shield-lock', pages: ['administracion','admin-centro'], flat: true },
    { title: 'Negocios', icon: 'bi-shop-window', pages: ['admin-panaderias'], direct: true },
    { title: 'Usuarios', icon: 'bi-people', pages: ['admin-usuarios'], direct: true },
    { title: 'Equipo de trabajo', icon: 'bi-person-gear', pages: ['admin-equipo','admin-equipo-integrantes','admin-equipo-autorizaciones','admin-equipo-historial','admin-equipo-permisos'], direct: true },
    { title: 'Comercial', icon: 'bi-briefcase', pages: ['admin-licencias','admin-cotizador','admin-commercial','admin-contracts'], flat: true },
    { title: 'Catálogo de precios', icon: 'bi-tags', pages: ['admin-precios'], direct: true },
    { title: 'Estadísticas', icon: 'bi-bar-chart-line', pages: ['reportes-globales'], direct: true },
    { title: 'MATT AI', icon: 'bi-stars', pages: ['admin-matt-ai'], direct: true },
    { title: 'Control y seguridad', icon: 'bi-shield-check', pages: ['admin-control'], direct: true },
    { title: 'Centro técnico', icon: 'bi-tools', pages: ['admin-tecnico'], direct: true },
    { title: 'Soporte y comunicación', icon: 'bi-headset', pages: ['admin-notificaciones','admin-support'], flat: true },
    { title: 'Preferencias y ayuda', icon: 'bi-sliders', pages: ['configuracion','guia-uso','contacto-soporte','novedades'], open: false },
    { title: 'Nube', icon: 'bi-cloud-check', pages: ['admin-version-published'], direct: true }
  ];
  const platformSections = [
    {title:'Gestión de plataforma',groups:['Inicio','Administración','Negocios','Usuarios','Equipo de trabajo']},
    {title:'Comercial',groups:['Comercial','Catálogo de precios']},
    {title:'Análisis y control',groups:['Estadísticas','MATT AI','Control y seguridad','Centro técnico']},
    {title:'Soporte y comunicación',groups:['Soporte y comunicación','Nube']}
  ];
  const links = [...nav.querySelectorAll(':scope > a[data-page-link]')];
  const byPage = new Map(links.map(link => [link.dataset.pageLink, link]));
  const style = document.createElement('style');
  style.textContent = `
    .nav-menu{gap:4px!important}
    body.platform-admin:not(.admin-support-mode) #sidebar .nav-menu [data-admin-nav-group="Preferencias y ayuda"]{display:none!important}
    #adminQuickActionsMount .quick-actions-section{margin:0 0 18px}
    #adminQuickActionsMount .quick-actions-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
    @media(max-width:680px){#adminQuickActionsMount .quick-actions-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}#adminQuickActionsMount .quick-action{padding:9px 8px;gap:7px}#adminQuickActionsMount .quick-action-icon{width:30px;height:30px;flex:0 0 30px}#adminQuickActionsMount .quick-action>i{display:none}}
    .admin-nav-section-heading{display:none}
    body.platform-admin:not(.admin-support-mode) .nav-menu .admin-nav-section-heading:not([hidden]){display:block}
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
    .nav-menu a[data-page-link^="admin-equipo-"]{display:none!important}
    .nav-menu [data-admin-nav-group="Equipo de trabajo"]:has(a.active[data-page-link^="admin-equipo-"]) a[data-page-link="admin-equipo"]{background:linear-gradient(120deg,#393374,#4b38ac);color:white}
  `;
  document.head.appendChild(style);
  const shortcutSection = document.querySelector('.quick-actions-section');
  const shortcutMount = document.getElementById('adminQuickActionsMount');
  if (shortcutSection && shortcutMount) { shortcutSection.querySelector('.section-title h3').textContent = 'Accesos rápidos'; shortcutSection.querySelector('.section-title .eyebrow').textContent = 'HERRAMIENTAS'; shortcutMount.appendChild(shortcutSection); }
  const fragments = [];
  const groupNodes = [];
  const headingNodes = new Map();
  for (const definition of groups) {
    const items = definition.pages.map(page => byPage.get(page)).filter(Boolean);
    if (!items.length) continue;
    const category=platformSections.find(category=>category.groups.includes(definition.title));
    if(category&&!headingNodes.has(category)){
      const heading=document.createElement('h2');
      heading.className='admin-nav-section-heading';
      heading.textContent=category.title;
      heading.hidden=true;
      headingNodes.set(category,heading);
      fragments.push(heading);
    }
    const section = document.createElement('section');
    section.className = 'admin-nav-group';
    section.dataset.adminNavGroup = definition.title;
    if (definition.direct) {
      section.className += ' admin-nav-group--direct';
      for (const link of items) section.appendChild(link);
      fragments.push(section);
      groupNodes.push({section,items});
      continue;
    }
    if(definition.flat){
      const content=document.createElement('div');
      content.className='admin-nav-group__items';
      content.hidden=false;
      for(const link of items)content.appendChild(link);
      section.append(content);
      fragments.push(section);
      groupNodes.push({section,content,items});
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
  const legal=document.createElement('a');
  legal.href='#centro-legal';legal.id='msLegalNav';legal.className='nav-link';
  legal.innerHTML='<i class="bi bi-shield-check"></i><span>Centro legal</span>';
  nav.append(legal);
  nav.dataset.adminGrouped = 'true';
  function syncVisibility() {
    const platformAdmin=window.PanaderiaAuth?.user?.isPlatformAdmin===true;
    const platformGroups=new Set(['Inicio','Administración','Negocios','Usuarios','Equipo de trabajo','Comercial','Catálogo de precios','Estadísticas','MATT AI','Control y seguridad','Centro técnico','Soporte y comunicación','Nube']);
    for (const group of groupNodes) {
      const visible = (!platformGroups.has(group.section.dataset.adminNavGroup)||platformAdmin) && group.items.some(link => !link.hidden&&!link.classList?.contains('d-none')&&link.getAttribute?.('aria-hidden')!=='true');
      if (group.section.hidden !== !visible) group.section.hidden = !visible;
    }
    for(const [category,heading] of headingNodes){
      const visible=platformAdmin&&!document.body.classList?.contains('admin-support-mode')&&groupNodes.some(group=>category.groups.includes(group.section.dataset.adminNavGroup)&&!group.section.hidden);
      if(heading.hidden!==!visible)heading.hidden=!visible;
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
  new MutationObserver(()=>{syncVisibility();syncQuickActionsVisibility();}).observe(document.body,{attributes:true,attributeFilter:['class']});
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
  new MutationObserver(syncVisibility).observe(nav,{subtree:true,attributes:true,attributeFilter:['hidden','class','aria-hidden']});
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
 const homeOptions=[
  ['Indicadores',[['businesses','Negocios registrados'],['users','Usuarios totales'],['licenses','Licencias activas'],['modules','Módulos contratados'],['comparison','Comparación mensual']]],
  ['Accesos rápidos',[['quick:adminMattAiNav','MATT AI'],['quick:adminBusinessesNav','Negocios'],['quick:adminLicensesNav','Suscripciones'],['quick:msPlatformTeamNav','Equipo'],['quick:adminQuoteNav','Cotizador'],['quick:adminSupportSettingsNav','Soporte']]],
  ['Paneles adicionales',[['activity','Actividad reciente'],['backups','Copias de seguridad'],['version','Versión publicada']]],
  ['Densidad de la vista',[['compact','Vista compacta']]]
 ];
 const homePrefOn=(p,k)=>k==='compact'?p.compact===true:p[k]!==false;
 const sectionKeys=['metrics','shortcuts','activity','backups','version'];
 const sectionLabels={metrics:'Indicadores',shortcuts:'Accesos rápidos',activity:'Actividad reciente',backups:'Copias de seguridad',version:'Versión publicada'};
 const sectionOptions={metrics:homeOptions[0][1].map(x=>x[0]),shortcuts:homeOptions[1][1].map(x=>x[0]),activity:['activity'],backups:['backups'],version:['version']};
 const orderOf=p=>[...new Set([...(Array.isArray(p.homeOrder)?p.homeOrder:[]).filter(k=>sectionKeys.includes(k)),...sectionKeys])];
 const defaultPrefs=()=>Object.fromEntries(homeOptions.flatMap(([,options])=>options.map(([k])=>[k,k!=='compact'])));
 const presetPrefs=kind=>({...defaultPrefs(),homeOrder:[...sectionKeys],homePreset:kind,...(kind==='compact'?{compact:true,comparison:false,backups:false,version:false}:{})});
 let draft=null,draftScope=null,orderList=null,rows=new Map(),presets=[],orderedMount=null;
 function draftAllowed(){return !!draft&&!!draftScope&&draftScope===key()&&!!owner();}
 function syncHomeInputs(){
   if(!draftAllowed())return;
   for(const box of customDialog.querySelectorAll('input[data-home-panel]'))box.checked=homePrefOn(draft,box.dataset.homePanel);
   for(const box of customDialog.querySelectorAll('input[data-home-section]')){
     const keys=sectionOptions[box.dataset.homeSection],active=keys.filter(k=>homePrefOn(draft,k)).length;box.checked=active===keys.length;box.indeterminate=active>0&&active<keys.length;
   }
   const order=orderOf(draft),focused=document.activeElement;
   if([...orderList.children].map(el=>el.dataset.homeOrderRow).join(',')!==order.join(','))for(const k of order)orderList.append(rows.get(k));
   order.forEach((k,i)=>{const row=rows.get(k);row.querySelector('[data-move="-1"]').disabled=i===0;row.querySelector('[data-move="1"]').disabled=i===order.length-1;});
   if(focused&&customDialog.contains(focused)&&!focused.disabled&&document.activeElement!==focused)focused.focus({preventScroll:true});
   for(const b of presets)b.setAttribute('aria-pressed',String(b.dataset.homePreset===(draft.homePreset||'custom')));
 }
 function changeDraft(patch){if(!draftAllowed())return;Object.assign(draft,patch,{homePreset:'custom'});syncHomeInputs();}
 function moveSection(k,step){if(!draftAllowed())return;const order=orderOf(draft),i=order.indexOf(k),j=i+step;if(j<0||j>=order.length)return;[order[i],order[j]]=[order[j],order[i]];changeDraft({homeOrder:order});}
 function arrangeHome(p=read()){
   const home=$('page-admin-inicio');if(!home||!owner())return;
   const panels=home.querySelector('.ms-home-panels'),right=home.querySelector('.ms-home-right'),metricGrid=home.querySelector('.ms-home-kpis'),quick=$('msEightQuick'),activity=home.querySelector('.ms-home-activity'),backups=home.querySelector('.ms-home-backup-grid')?.closest('.ms-home-panel'),version=home.querySelector('.ms-home-release'),health=home.querySelector('.ms-home-health'),syncLabel=home.querySelector('.ms-home-sync');
   if(!panels||!right||!metricGrid||!quick||!activity||!backups||!version||!health||!syncLabel)return;
   const order=orderOf(p),custom=order.join(',')!==sectionKeys.join(',');
   if(custom){
     if(!orderedMount){orderedMount=node('div',undefined,'ms-owner-ordered-sections');orderedMount.id='msOwnerOrderedSections';panels.before(orderedMount);}
     const sections={metrics:metricGrid,shortcuts:quick,activity,backups,version};
     const ordered=[...order.map(k=>sections[k]),health];
     if(ordered.some((el,i)=>orderedMount.children[i]!==el))orderedMount.append(...ordered);
     panels.hidden=true;orderedMount.hidden=false;
   }else if(orderedMount){
     if(metricGrid.parentElement===orderedMount){syncLabel.before(metricGrid);panels.before(quick);panels.prepend(activity,health);right.append(backups,version);}
     panels.hidden=false;orderedMount.hidden=true;
   }
 }
 function personalize(){
   if(!owner())return;const p=read();const folded=p.folded===true;
   document.body.classList.toggle('ms-owner-sidebar-folded',folded);
   const fold=$('msOwnerSidebar');if(fold){fold.setAttribute('aria-expanded',String(!folded));fold.setAttribute('aria-label',folded?'Expandir menú':'Plegar menú');fold.title=folded?'Expandir menú':'Plegar menú';}
   const home=$('page-admin-inicio');if(!home)return;
   const panels={activity:home.querySelector('.ms-home-activity'),backups:home.querySelector('.ms-home-backup-grid')?.closest('.ms-home-panel'),version:home.querySelector('.ms-home-release')};
   for(const [k,el]of Object.entries(panels))if(el)el.hidden=p[k]===false;
   const right=home.querySelector('.ms-home-right');if(right)right.hidden=p.backups===false&&p.version===false;
   const metrics={businesses:'msHomeBusinesses',users:'msHomeUsers',licenses:'msHomeLicenses',modules:'msHomeModules'};
   for(const [k,id] of Object.entries(metrics)){const card=$(id)?.closest('.ms-home-kpi');if(card)card.hidden=p[k]===false;}
   const metricGrid=home.querySelector('.ms-home-kpis');if(metricGrid)metricGrid.hidden=Object.keys(metrics).every(k=>p[k]===false);
   for(const e of home.querySelectorAll('.ms-owner-comparison'))e.hidden=p.comparison===false;
   home.classList.toggle('ms-owner-compact',p.compact===true);
   home.classList.toggle('ms-owner-custom-layout',Object.keys(panels).some(k=>p[k]===false));
   window.dispatchEvent(new Event('mattsystem:admin-home-preferences'));
   arrangeHome(p);
 }
 function openCustomize(){
   if(!owner()||!customDialog)return;
   const p=read();draft={...defaultPrefs(),...p,homeOrder:orderOf(p),homePreset:p.homePreset||(!Object.keys(p).some(k=>k!=='folded')?'complete':'custom')};draftScope=key();
   syncHomeInputs();customDialog.showModal();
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
   if(scope!==user){if(customDialog?.open&&draftScope!==key())customDialog.close();scope=user;noticeSnapshot=null;noticeSignature=null;deviceSequence++;busyState.pending=false;busyState.enabled=false;busyState.available=true;const list=$('msOwnerInboxList');if(list)list.replaceChildren(node('p','Consultando avisos…','text-muted'));bellList?.replaceChildren();if(bellStatus)bellStatus.textContent='Consultando avisos…';personalize();setUnread(0);}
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
   customDialog=createDialog('msOwnerCustomizeDialog','Personalizar Inicio');customDialog.append(node('p','Preferencias de esta cuenta en este dispositivo. El estado del sistema siempre permanece visible.','ms-owner-pref-note'));
   const selector=node('div',undefined,'ms-owner-presets');selector.setAttribute('role','group');selector.setAttribute('aria-label','Diseño del panel');
   for(const [kind,label] of [['complete','Completo'],['compact','Compacto'],['custom','Personalizado']]){
     const b=btn(label,()=>{if(!draftAllowed())return;if(kind==='custom')draft.homePreset=kind;else Object.assign(draft,presetPrefs(kind));syncHomeInputs();});b.dataset.homePreset=kind;presets.push(b);selector.append(b);
   }
   customDialog.append(selector,node('h3','Secciones del Inicio','ms-owner-section-heading'));
   orderList=node('div',undefined,'ms-owner-pref-groups');orderList.id='msOwnerOrderList';
   function checkbox(key,label,group=false){
     const wrapper=node('label',undefined,'ms-owner-preference'),box=node('input');box.type='checkbox';box.dataset[group?'homeSection':'homePanel']=key;
     box.addEventListener('change',()=>{if(group)changeDraft(Object.fromEntries(sectionOptions[key].map(k=>[k,box.checked])));else changeDraft({[key]:box.checked});});
     wrapper.append(node('span',label),box);return wrapper;
   }
   for(const k of sectionKeys){
     const row=node('section',undefined,'ms-owner-order-row');row.dataset.homeOrderRow=k;rows.set(k,row);
     const isGroup=sectionOptions[k].length>1;
     row.append(checkbox(k,sectionLabels[k],isGroup));
     const actions=node('div',undefined,'ms-owner-order-actions');
     for(const [step,label,icon] of [[-1,'Subir','bi-chevron-up'],[1,'Bajar','bi-chevron-down']]){
       const b=btn('',()=>moveSection(k,step));b.dataset.move=String(step);b.setAttribute('aria-label',label+' '+sectionLabels[k]);b.title=label+' '+sectionLabels[k];const i=node('i',undefined,'bi '+icon);i.setAttribute('aria-hidden','true');b.append(i);actions.append(b);
     }
     if(isGroup){
       const details=node('details',undefined,'ms-owner-pref-details'),summary=node('summary','Configurar');details.append(summary);
       const options=homeOptions[k==='metrics'?0:1][1];for(const [key,label] of options)details.append(checkbox(key,label));row.append(actions,details);
     }else row.append(actions);
     orderList.append(row);
   }
   const health=node('div',undefined,'ms-owner-health-fixed');health.append(node('i',undefined,'bi bi-lock'),node('strong','Estado del sistema'),node('span','Fijo'));customDialog.append(orderList,health,checkbox('compact','Vista compacta'));
   const footer=node('div',undefined,'ms-owner-pref-footer');
   const reset=btn('Restablecer vista',()=>{if(!draftAllowed())return;Object.assign(draft,presetPrefs('complete'),{folded:false});syncHomeInputs();});
   const apply=btn('Aplicar',()=>{if(!draftAllowed())return;const options=Object.fromEntries(homeOptions.flatMap(([,items])=>items.map(([k])=>[k,homePrefOn(draft,k)])));save({...options,homeOrder:orderOf(draft),homePreset:draft.homePreset,folded:draft.folded===true});personalize();customDialog.close();});apply.classList.add('ms-owner-apply');footer.append(reset,apply);customDialog.append(footer);
   customDialog.addEventListener('close',()=>{if(!customDialog.open){draft=null;draftScope=null;}});
   const customStyle=node('style');customStyle.textContent=`
    #msOwnerCustomizeDialog{border:1px solid #d9d8e9;background:#f6f5fc;color:#231f3e;padding:14px;border-radius:16px}
    html[data-mattsystem-theme=dark] #msOwnerCustomizeDialog{color:#f5f3ff;background:#191d34;border-color:#3b3d59;color-scheme:dark}
    #msOwnerCustomizeDialog .ms-owner-dialog-head{position:sticky;top:-14px;background:inherit;padding:10px 0;z-index:2;margin:0 0 4px}
    #msOwnerCustomizeDialog .ms-owner-pref-note{font-size:12px;line-height:1.4;margin:0 0 12px;color:inherit}
    #msOwnerCustomizeDialog .ms-owner-presets{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:0 0 14px}
    #msOwnerCustomizeDialog .ms-owner-presets button{padding:5px 3px;font-size:11px;overflow-wrap:anywhere;background:transparent;color:inherit;border-color:#9690b4}
    #msOwnerCustomizeDialog .ms-owner-presets button[aria-pressed=true]{background:#eac575;color:#211a37;border-color:#eac575;font-weight:750}
    #msOwnerCustomizeDialog .ms-owner-section-heading{font-size:15px;margin:0 0 8px;font-weight:750}
    #msOwnerCustomizeDialog .ms-owner-pref-groups{display:grid;gap:8px;grid-template-columns:minmax(0,1fr);margin-bottom:10px}
    #msOwnerCustomizeDialog .ms-owner-order-row,#msOwnerCustomizeDialog .ms-owner-health-fixed{border:1px solid #dcd9ed;border-radius:10px;padding:4px 10px 7px;min-width:0;margin:0;background:#fff}
    html[data-mattsystem-theme=dark] #msOwnerCustomizeDialog :is(.ms-owner-order-row,.ms-owner-health-fixed){background:#232641;border-color:#3b3d59}
    #msOwnerCustomizeDialog .ms-owner-preference{display:flex;justify-content:space-between;gap:8px;min-height:44px;padding:6px 0;font-size:13px;line-height:1.3;margin:0;cursor:pointer}
    #msOwnerCustomizeDialog .ms-owner-order-row>.ms-owner-preference{font-weight:700}
    #msOwnerCustomizeDialog input{flex:0 0 20px;width:20px;height:20px;accent-color:#7054c5}
    #msOwnerCustomizeDialog .ms-owner-order-actions{display:flex;gap:6px;margin:0;justify-content:flex-start}
    #msOwnerCustomizeDialog .ms-owner-order-actions button{min-width:44px!important;padding:4px!important;background:transparent;color:inherit;border-color:#9690b4}
    #msOwnerCustomizeDialog .ms-owner-order-actions button:disabled{opacity:.35}
    #msOwnerCustomizeDialog .ms-owner-pref-details{margin-top:5px;border-top:1px solid #8882aa33}
    #msOwnerCustomizeDialog .ms-owner-pref-details summary{cursor:pointer;min-height:44px;display:flex;align-items:center;justify-content:space-between;font-size:12px;font-weight:700;list-style:none}
    #msOwnerCustomizeDialog .ms-owner-pref-details summary:after{content:'+';font-size:18px}
    #msOwnerCustomizeDialog .ms-owner-pref-details[open] summary:after{content:'−'}
    #msOwnerCustomizeDialog .ms-owner-pref-details .ms-owner-preference{border-top:1px solid #8882aa22}
    #msOwnerCustomizeDialog .ms-owner-health-fixed{display:flex;align-items:center;gap:8px;min-height:44px;font-size:13px}
    #msOwnerCustomizeDialog .ms-owner-health-fixed span{margin-inline-start:auto;font-size:11px}
    #msOwnerCustomizeDialog .ms-owner-pref-footer{position:sticky;bottom:-14px;background:inherit;padding:8px 0 10px;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;z-index:2}
    html body #msOwnerCustomizeDialog button{height:auto!important;min-height:44px!important;max-width:100%;padding:8px 12px;background:#5942af;color:#fff;border-color:#5942af}
    #msOwnerCustomizeDialog .ms-owner-apply{background:#eac575;color:#211a37;border-color:#eac575;font-weight:800}
    html body.platform-admin:not(.admin-support-mode) #page-admin-inicio #msOwnerOrderedSections:not([hidden]){display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;min-width:0}
    html body.platform-admin #page-admin-inicio :is(#msOwnerOrderedSections,.ms-home-panels)[hidden],html body.platform-admin #page-admin-inicio #msOwnerOrderedSections>#msEightQuick:empty{display:none!important}
    html body.platform-admin #page-admin-inicio #msOwnerOrderedSections>:is(.ms-home-kpis,#msEightQuick,.ms-home-health){grid-column:1/-1;margin:0!important}
    @media(max-width:767px){html body.platform-admin:not(.admin-support-mode) #page-admin-inicio #msOwnerOrderedSections:not([hidden]){grid-template-columns:minmax(0,1fr)}}
    #msOwnerCustomizeDialog button:focus-visible,#msOwnerCustomizeDialog input:focus-visible{outline:2px solid #a38bee;outline-offset:2px}
   `;document.head.append(customStyle);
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
   window.MattsystemAdminExperience={disableForLogout,receiveNotices,noticeError,homePreferences:()=>owner()?read():{},arrangeHome:()=>arrangeHome()};
   Promise.resolve(window.PanaderiaAuthReady).then(sync,sync);sync();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();



/* Administrative inbox: bounded server-side pages, no mutation of client notifications. */
(()=>{
 'use strict';
 const $=id=>document.getElementById(id),owner=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true&&document.body?.classList?.contains('platform-admin')===true&&!document.body.classList.contains('admin-support-mode')?window.PanaderiaAuth.user:null;
 const active=()=>!!document.querySelector('#page-admin-notificaciones.active');
 const node=(tag,text,cls)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;};
 const button=(label,fn)=>{const b=node('button',label,'btn btn-outline-bakery btn-sm');b.type='button';b.addEventListener('click',fn);return b;};
 let scope=null,seq=0,page=1,mount=null,controls=null,loading=false,timer=null,signature='',lastLoad=0;
 function reset(){seq++;scope=null;page=1;lastLoad=0;signature='';loading=false;if(mount)mount.replaceChildren();if(controls){controls.search.value='';controls.state.value='all';controls.type.value='all';controls.days.value='0';controls.count.textContent='';controls.status.textContent='';controls.readAll.disabled=true;}}
 function select(label,values,change){const wrap=node('label',undefined,'ms-inbox-filter');wrap.append(node('span',label,'small text-muted'));const el=node('select',undefined,'form-select form-select-sm');for(const [v,t] of values){const o=node('option',t);o.value=v;el.append(o);}el.addEventListener('change',change);wrap.append(el);return {wrap,el};}
 function init(){
  const section=$('page-admin-notificaciones'),inbox=$('msOwnerInbox'),old=$('msOwnerInboxList'),form=$('adminNotificationForm');if(!section||!inbox||!old||!form||mount)return;
  const composer=form.closest('article'),sent=$('adminSentNotifications')?.closest('article'),push=$('msOwnerPushCard');
  if(composer&&section.contains(composer)){composer.classList.add('ms-inbox-compose');section.insertBefore(composer,inbox);}
  if(push&&section.contains(push))section.append(push);
  if(sent)sent.classList.add('ms-inbox-sent');
  inbox.classList.add('ms-inbox-card');old.hidden=true;old.setAttribute('aria-hidden','true');old.style.display='none';
  const style=node('style');style.textContent='#page-admin-notificaciones .ms-inbox-compose{grid-column:1/-1!important;min-width:0}#page-admin-notificaciones .ms-inbox-card{grid-column:1/-1!important;min-width:0}#page-admin-notificaciones .ms-inbox-sent{grid-column:1/-1!important;min-width:0}#page-admin-notificaciones #msOwnerPushCard{grid-column:1/-1!important}#page-admin-notificaciones #adminSentNotifications{max-height:420px;overflow:auto;overscroll-behavior:contain}#page-admin-notificaciones .ms-inbox-tools{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:12px 0}#page-admin-notificaciones .ms-inbox-filter{min-width:0;display:grid;gap:4px}#page-admin-notificaciones .ms-inbox-count{display:flex;gap:8px;flex-wrap:wrap;margin:10px 0}#page-admin-notificaciones .ms-inbox-count span{padding:8px 12px;border:1px solid var(--ms-adm-line,#d9e5ed);border-radius:9px;background:var(--ms-adm-subtle,#f0f6fa)}#page-admin-notificaciones .ms-inbox-row{display:flex;justify-content:space-between;gap:12px;border:1px solid var(--ms-adm-line,#d9e5ed);border-radius:9px;padding:12px;min-width:0}#page-admin-notificaciones .ms-inbox-row[data-unread=true]{border-inline-start:4px solid #0d8e94}#page-admin-notificaciones .ms-inbox-copy{flex:1;min-width:0;overflow-wrap:anywhere}#page-admin-notificaciones .ms-inbox-copy p{white-space:pre-wrap;margin:5px 0;font-size:13px}#page-admin-notificaciones .ms-inbox-actions{display:flex;align-items:flex-start;flex-wrap:wrap;gap:6px}#page-admin-notificaciones .ms-inbox-pages{display:flex;justify-content:center;align-items:center;gap:12px;margin-top:12px}@media(max-width:720px){#page-admin-notificaciones .ms-inbox-tools{grid-template-columns:repeat(2,minmax(0,1fr))}#page-admin-notificaciones .ms-inbox-row{flex-direction:column}}';
  document.head.append(style);
  const count=node('div',undefined,'ms-inbox-count'),tools=node('div',undefined,'ms-inbox-tools'),actions=node('div',undefined,'d-flex flex-wrap gap-2 align-items-center mb-2');
  const change=()=>{page=1;load(true);};
  const state=select('Estado',[['all','Recibidas'],['unread','Sin leer'],['read','Leídas'],['archived','Archivadas']],change);
  const type=select('Tipo',[['all','Todos'],['technical','Técnicas'],['important','Importantes'],['commercial','Comerciales'],['other','Otros']],change);
  const days=select('Fecha',[['0','Todas'],['7','Últimos 7 días'],['30','Últimos 30 días'],['90','Últimos 90 días']],change);
  const sw=node('label',undefined,'ms-inbox-filter');sw.append(node('span','Buscar','small text-muted'));const search=node('input',undefined,'form-control form-control-sm');search.type='search';search.placeholder='Título o mensaje';search.maxLength=100;search.addEventListener('input',()=>{clearTimeout(timer);timer=setTimeout(change,350);});sw.append(search);
  tools.append(sw,state.wrap,type.wrap,days.wrap);
  const status=node('span','','small text-muted');status.setAttribute('role','status');
  const readAll=button('Marcar todas como leídas',()=>{if(confirm('¿Marcar como leídas todas tus notificaciones recibidas no archivadas?'))mutate('read_all');});readAll.disabled=true;
  actions.append(readAll,status);
  mount=node('div',undefined,'d-grid gap-2');mount.id='msPagedInboxList';mount.setAttribute('aria-live','polite');inbox.append(count,tools,actions,mount);
  controls={count,state:state.el,type:type.el,days:days.el,search,status,readAll};
  $('msOwnerInboxRefresh')?.addEventListener('click',()=>load(true));
 }
 async function mutate(action,id){
  const u=owner();if(!u||loading)return;
  loading=true;controls.readAll.disabled=true;controls.status.textContent='Guardando…';
  try{await window.PanaderiaAuth.api('/api/admin/notification-inbox',{method:'PATCH',body:JSON.stringify({action,id})});if(owner()!==u)return;loading=false;await load(true);if(owner()===u)Promise.resolve(window.refreshNotifications?.(true)).catch(()=>{});}
  catch(e){if(owner()===u){controls.status.textContent=e.message||'No se pudo guardar.';controls.readAll.disabled=false;}}
  finally{if(owner()===u)loading=false;}
 }
 function render(r,u){
  if(owner()!==u||!mount)return;
  controls.count.replaceChildren(...[['Recibidas',r.counts?.active],['Sin leer',r.counts?.unread],['Importantes',r.counts?.important],['Archivadas',r.counts?.archived]].map(([k,v])=>node('span',k+': '+(Number(v)||0))));
  controls.readAll.disabled=!(Number(r.counts?.unread)>0);page=Number(r.page)||1;
  const frag=document.createDocumentFragment();
  for(const n of r.notifications||[]){
   const row=node('article',undefined,'ms-inbox-row');row.dataset.unread=String(!n.read_at&&!n.archived_at);
   const copy=node('div',undefined,'ms-inbox-copy');copy.append(node('strong',n.title||'Aviso'),node('p',n.message||''));
   const date=new Date(n.created_at),details=[Number.isFinite(date.getTime())?date.toLocaleString('es-PY',{timeZone:'America/Asuncion'}):'',n.technical?'Técnica':null,n.important?'Importante':null,n.repetitions>1?n.repetitions+' avisos similares':null,n.archived_at?'Archivada':n.read_at?'Leída':'Sin leer'].filter(Boolean);
   copy.append(node('small',details.join(' · '),'text-muted'));row.append(copy);
   const actions=node('div',undefined,'ms-inbox-actions');
   if(n.archived_at)actions.append(button('Restaurar',()=>mutate('restore',n.id)));
   else if(n.read_at)actions.append(button('Archivar',()=>mutate('archive',n.id)));
   else actions.append(button('Marcar leída',()=>mutate('read',n.id)));
   row.append(actions);frag.append(row);
  }
  if(!r.notifications?.length)frag.append(node('p','No hay avisos para estos filtros.','text-muted'));
  const pages=Math.max(1,Math.ceil(Number(r.total||0)/Number(r.pageSize||10))),p=node('div',undefined,'ms-inbox-pages'),prev=button('Anterior',()=>{if(page>1){page--;load(true);}}),next=button('Siguiente',()=>{if(page<pages){page++;load(true);}});
  prev.disabled=page<=1;next.disabled=page>=pages;p.append(prev,node('span','Página '+page+' de '+pages,'small text-muted'),next);frag.append(p);
  mount.replaceChildren(frag);controls.status.textContent=Number(r.total||0)+' aviso(s) en esta vista';
 }
 async function load(force=false){
  const u=owner();if(!u||!active()||!controls||loading)return;
  if(scope!==u){reset();scope=u;}
  const q=new URLSearchParams({page:String(page),state:controls.state.value,type:controls.type.value,days:controls.days.value,q:controls.search.value.trim()});
  const key=q.toString();if(!force&&signature===key&&Date.now()-lastLoad<30000)return;
  const id=++seq;controls.status.textContent='Consultando…';controls.readAll.disabled=true;
  try{const r=await window.PanaderiaAuth.api('/api/admin/notification-inbox?'+key);if(owner()!==u||scope!==u||seq!==id||!active())return;signature=key;lastLoad=Date.now();render(r,u);}
  catch(e){if(owner()===u&&seq===id)controls.status.textContent=e.message||'No se pudo consultar. Usá Actualizar.';}
 }
 function sync(){const u=owner();if(!u){reset();return;}init();if(scope!==u){reset();scope=u;}if(active())load();}
 window.addEventListener('panaderia:authenticated',sync);window.addEventListener('panaderia:logout',sync);window.addEventListener('panaderia:pagenavigate',sync);
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',sync,{once:true});else sync();
 Promise.resolve(window.PanaderiaAuthReady).then(sync,sync);
})();

/* MATTSYSTEM: nine approved owner reference workspaces, isolated presentation layer.
   Existing forms, navigation, event handlers, IDs and APIs remain authoritative. */
(() => {
 'use strict';
 const $=id=>document.getElementById(id);
 const owner=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true &&
   document.body?.classList?.contains('platform-admin') === true &&
   !document.body.classList.contains('admin-support-mode');
 const specs={
  'admin-matt-ai':{
   title:'MATT AI',kicker:'INTELIGENCIA ARTIFICIAL DE MATTSYSTEM',icon:'bi-stars',
   text:'Asistente inteligente para consultar información, analizar datos y obtener ayuda de la plataforma.',
   checks:['Consultas en lenguaje natural','Análisis y reportes','Operaciones con autorización','Soporte y ayuda contextual'],
   actions:[['Nueva consulta','maiNew','bi-chat-dots','click'],['Consultar información','maiInput','bi-search'],['Revisar consumo','maiCost','bi-bar-chart'],['Configuración de IA','maiGlobal','bi-gear'],['Ver actividad','maiFilter','bi-clock-history']]},
  'reportes-globales':{
   title:'Estadísticas',kicker:'ANÁLISIS GENERAL DE MATTSYSTEM',icon:'bi-bar-chart-line',
   text:'Visualizá y analizá el rendimiento, los movimientos financieros y la actividad de los negocios registrados.',
   checks:['Totales registrados','Comparación por negocio','Indicadores operativos','Exportación de informes'],
   actions:[['Actualizar estadísticas','refreshGlobalReports','bi-arrow-repeat','click'],['Rendimiento por negocio','globalReportsTable','bi-bar-chart'],['Clientes registrados','globalClientsTable','bi-people'],['Exportar negocios','@globalReportsTable','bi-download','click'],['Exportar clientes','@globalClientsTable','bi-file-earmark-spreadsheet','click']]},
  'admin-equipo':{
   title:'Equipo de trabajo',kicker:'GESTIÓN COLABORATIVA DE MATTSYSTEM',icon:'bi-people',
   text:'Administrá integrantes, roles, permisos, autorizaciones y actividad colaborativa.',
   checks:['Permisos por módulo','Autorizaciones por acción','Control de accesos','Historial del equipo'],
   actions:[['Agregar integrante','admin-equipo','bi-person-plus','route'],['Integrantes','admin-equipo-integrantes','bi-people','route'],['Revisar permisos','admin-equipo-permisos','bi-shield-check','route'],['Aprobar solicitudes','admin-equipo-autorizaciones','bi-check2-circle','route'],['Ver historial','admin-equipo-historial','bi-clock-history','route']]},
  'admin-commercial':{
   title:'Seguimiento de ventas',kicker:'PIPELINE COMERCIAL DE MATTSYSTEM',icon:'bi-bullseye',
   text:'Gestioná prospectos, oportunidades, propuestas, negociaciones y cierres, con seguimiento comercial.',
   checks:['Embudo visual','Seguimiento de clientes','Próximos seguimientos','Proyección de ingresos'],
   actions:[['Nuevo prospecto','pipelineProspectName','bi-person-plus'],['Registrar seguimiento','salesPipelineList','bi-calendar-event'],['Generar cotización','admin-cotizador','bi-file-earmark-text','route'],['Crear contrato','admin-contracts','bi-pencil-square','route'],['Actualizar pipeline','reloadSalesPipeline','bi-arrow-repeat','click']]},
  'admin-cotizador':{
   title:'Cotizador comercial',kicker:'COTIZACIÓN Y LICENCIAS',icon:'bi-calculator',
   text:'Creá propuestas de planes, módulos y licencias con cálculo automático y resumen comercial.',
   checks:['Planes flexibles','Módulos adicionales','Cálculo automático','Resumen comercial'],
   actions:[['Datos del cliente','quoteCustomer','bi-shop'],['Seleccionar plan','quoteLicensePlan','bi-layers'],['Agregar módulos','quoteModulesList','bi-puzzle'],['Condiciones y descuentos','quoteConditions','bi-tag'],['Generar cotización','quoteCreateButton','bi-file-earmark-pdf']]},
  'admin-support':{
   title:'Soporte',kicker:'ATENCIÓN Y ASISTENCIA',icon:'bi-headset',
   text:'Gestioná las solicitudes de ayuda y brindá asistencia a los usuarios de MATTSYSTEM.',
   checks:['Bandeja centralizada','Estados de solicitudes','Seguimiento de casos','Canal de atención'],
   actions:[['Bandeja de solicitudes','adminSupportTickets','bi-inbox'],['Responder solicitud','adminSupportTickets','bi-chat-dots'],['Actualizar solicitudes','refreshSupportTickets','bi-arrow-repeat','click'],['Canal de contacto','supportWhatsappPhone','bi-whatsapp'],['Papelera','adminTrashList','bi-trash']]},
  'admin-version-published':{
   title:'Nube',kicker:'CLOUD Y VERSIONES',icon:'bi-cloud',
   text:'Consultá versiones, publicaciones y sincronización de la plataforma con Vercel.',
   checks:['Versionado controlado','Publicaciones verificables','Sincronización de estado','Historial técnico'],
   actions:[['Nueva versión comercial','releaseNewVersion','bi-rocket-takeoff'],['Comprobación previa','readinessReleaseCheck','bi-check2-circle'],['Actualizar estado de nube','refreshVersionCenter','bi-arrow-repeat','click'],['Ver historial','versionDeploymentHistory','bi-clock-history'],['Copias de seguridad','admin-backups','bi-database','route']]},
  'admin-contracts':{
   title:'Contratos',kicker:'GESTIÓN DOCUMENTAL COMERCIAL',icon:'bi-file-earmark-text',
   text:'Creá y gestioná contratos comerciales, condiciones, plantillas y registros de firma.',
   checks:['Modelos editables','Estados contractuales','Registro de firmas','Documentación organizada'],
   actions:[['Crear contrato','contractNew','bi-plus-circle','click'],['Elegir plantilla','contract-category','bi-layers'],['Generar PDF','contractPrint','bi-file-earmark-pdf'],['Buscar contrato','contractSearch','bi-search'],['Actualizar historial','contractRefresh','bi-clock-history','click']]},
  'admin-precios':{
   title:'Catálogo de precios',kicker:'PLANES Y PRECIOS',icon:'bi-tags',
   text:'Administrá los planes, módulos, servicios y condiciones comerciales de MATTSYSTEM.',
   checks:['Planes actualizables','Módulos opcionales','Servicios adicionales','Control comercial'],
   actions:[['Editar precios','priceCatalogPlans','bi-pencil'],['Configurar módulos','priceCatalogModules','bi-box'],['Otros conceptos','priceCatalogOther','bi-gear'],['Ver historial','commercialPriceHistoryList','bi-clock-history'],['Recargar catálogo','reloadPriceCatalog','bi-arrow-repeat','click']]}
 };
 const node=(tag,cl,txt)=>{const n=document.createElement(tag);if(cl)n.className=cl;if(txt!==undefined)n.textContent=txt;return n;};
 const icon=name=>{const n=node('i','bi '+name);n.setAttribute('aria-hidden','true');return n;};
 const clean=n=>n?.textContent?.trim()||'—';
 const money=n=>'Gs. '+Math.round(n).toLocaleString('es-PY');
 const normalize=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 const field=(tag,cls,label)=>{const n=node(tag,cls);n.setAttribute('aria-label',label);return n;};
 function filters(title,options,placeholder){
   const bar=node('div','nine-filterbar'),search=field('input','form-control nine-search',title),select=field('select','form-select nine-filter',title+' por estado'),status=node('small','nine-filter-status');
   search.type='search';search.placeholder=placeholder;status.setAttribute('role','status');
   for(const [value,label] of options){const opt=node('option','',label);opt.value=value;select.append(opt);}
   bar.append(search,select,status);return {bar,search,select,status};
 }
 function filterListen(f,render){f.search.addEventListener('input',render);f.select.addEventListener('change',render);}

 const ownPage=id=>$('page-'+id);
 const containerOf=id=>$(id)?.closest('article.panel');
 function go(id){
   if(!owner())return;
   const target=[...document.querySelectorAll('[data-admin-go],[data-page-link]')].find(n=>n.dataset.adminGo===id||n.dataset.pageLink===id);
   if(target){target.click();return;}
 }
 function reveal(n){
   if(!n)return;
   if(n.tagName==='DETAILS')n.open=true;
   for(let p=n.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
   n.scrollIntoView({block:'nearest',behavior:'auto'});
   if(n.matches('input,button,select,textarea,a[href]')&&!n.disabled)n.focus({preventScroll:true});
 }
 function action(spec){
   const [label,id,ico,mode]=spec,b=node('button','nine-action');
   b.type='button';b.append(icon(ico),node('span','',label),icon('bi-arrow-right'));
   b.addEventListener('click',()=>{
    if(!owner())return;
    if(mode==='route'){go(id);return;}
    const target=id.startsWith('@')?document.querySelector('[data-export-table="'+id.slice(1)+'"]'):$(id);
    if(mode==='click'&&target&&!target.disabled){target.click();return;}
    reveal(target);
   });return b;
 }
 function panel(title,ico){
   const p=node('article','nine-panel'),h=node('h3','nine-panel-title');
   h.append(icon(ico),node('span','',title));p.append(h);return p;
 }
 function hero(s){
   const banner=node('div','nine-hero'),left=node('div','nine-hero-copy'),heading=node('div','nine-hero-heading');
   left.append(node('div','nine-hero-kicker',s.kicker));
   heading.append(icon(s.icon),node('strong','',s.title));
   left.append(heading,node('p','',s.text));
   const art=node('div','nine-hero-art');art.setAttribute('aria-hidden','true');
   art.append(node('div','nine-orbit'),node('div','nine-glass nine-glass-back'),node('div','nine-glass nine-glass-front'));
   art.querySelector('.nine-glass-front').append(icon(s.icon));
   art.querySelector('.nine-glass-back').append(icon('bi-check2-square'));
   const checks=node('div','nine-hero-checks');
   for(const c of s.checks){const r=node('div');r.append(icon('bi-check-circle'),node('span','',c));checks.append(r);}
   banner.append(left,art,checks);return banner;
 }
 function mountGrid(page){
   const grid=node('div','nine-workspace'),left=node('aside','nine-rail'),main=node('div','nine-main'),right=node('aside','nine-rail');
   grid.append(left,main,right);page.append(grid);return {grid,left,main,right};
 }
 function move(dst,...nodes){for(const n of nodes)if(n)dst.append(n);}
 function watch(targets,fn){
   const observer=new MutationObserver(()=>{if(owner())fn();});
   for(const t of targets.filter(Boolean))observer.observe(t,{childList:true,subtree:true,characterData:true});
   if(owner())fn();return observer;
 }
 function metricBox(page,defs,sources){
   const grid=node('div','nine-metrics'),values=[];
   for(const [label,ico,read] of defs){
    const c=node('div','nine-metric'),d=node('div'),v=node('strong','','—');
    c.append(icon(ico),d);d.append(node('span','',label),v);grid.append(c);values.push([v,read]);
   }
   page.querySelector('.nine-hero').after(grid);
   const refresh=()=>{for(const [v,read] of values){const next=String(read()??'—');if(v.textContent!==next)v.textContent=next;}};
   watch(sources,refresh);
   page.addEventListener('input',refresh);page.addEventListener('change',refresh);
   return grid;
 }
 function sectionSummary(title,items){
   const p=panel(title,'bi-layers');for(const [k,v] of items){const r=node('div','nine-summary-line');r.append(node('span','',k),node('strong','',v));p.append(r);}return p;
 }
 function linkedSummary(title,items,sources){
   const p=panel(title,'bi-bar-chart-line'),vals=[];
   for(const [label,read] of items){const r=node('div','nine-summary-line'),v=node('strong','','—');r.append(node('span','',label),v);p.append(r);vals.push([v,read]);}
   watch(sources,()=>{for(const [v,read] of vals){const next=String(read()??'—');if(v.textContent!==next)v.textContent=next;}});return p;
 }
 const src=id=>()=>clean($(id));
 function ai(page,L){
   const ctrl=containerOf('maiToday'),budget=containerOf('maiCost'),recommend=$('readinessAiPanel'),chat=$('maiAssistantPanel'),topics=containerOf('maiTopics'),history=containerOf('maiActivity');
   const oldCols=page.querySelector(':scope > .mai-columns'),kpis=ctrl?.querySelector('.mai-kpis');
   // Reuse the live indicators rather than duplicating their values in another grid.
   if(kpis){
    kpis.classList.add('mai-top-metrics');
    const icons=['bi-chat-dots','bi-person-check','bi-people','bi-lightning-charge'];
    for(const [i,kpi] of [...kpis.children].entries()){
     const ico=icon(icons[i]||'bi-bar-chart');ico.setAttribute('aria-hidden','true');
     const content=node('div','mai-kpi-copy');while(kpi.firstChild)content.append(kpi.firstChild);
     kpi.append(ico,content);
    }
    page.querySelector('.nine-hero').after(kpis);
    kpis.classList.add('nine-native-metrics');
   }
   L.grid.classList.add('mai-refined-workspace');
   L.left.classList.add('mai-quick-rail');L.main.classList.add('mai-chat-column');L.right.classList.add('mai-control-column');
   ctrl?.classList.add('mai-control-card');budget?.classList.add('mai-budget-card');topics?.classList.add('mai-topics-card');history?.classList.add('mai-history-card');
   // Move the entire assistant column. Its comment anchors restore the chat after the account dialog closes.
   if(!oldCols||!ctrl||!budget||!topics||!history||!recommend){
     move(L.main,oldCols||chat,recommend);move(L.right,ctrl,budget,topics);move(L.grid,history);return;
   }
   simplify(page,L,'Consultá datos de tu plataforma o iniciá una conversación privada.');
   const assistant=node('div','mai-area mai-live'),settings=node('div','mai-area mai-settings');
   const suggestions=node('div','mai-area'),log=node('div','mai-area');
   move(assistant,oldCols,topics);
   move(settings,kpis,ctrl,budget);move(suggestions,recommend);move(log,history);
   move(L.main,assistant,suggestions,settings,log);
   const choose=sections(page,L.grid,[
     ['Asistente','bi-stars',assistant],['Recomendaciones','bi-lightbulb',suggestions],
     ['Control y consumo','bi-sliders',settings],['Actividad','bi-clock-history',log]
   ]);
   const trigger=node('button','mai-status-link');trigger.type='button';
   trigger.title='Ver control y consumo de MATT AI';
   trigger.append(icon('bi-sliders'),node('span','','Control y consumo'));
   trigger.addEventListener('click',()=>choose(2));
   const note=$('maiState');
   if(note){
    const text=trigger.querySelector('span');
    watch([note],()=>{text.textContent=note.textContent.trim()||'Control y consumo';});
    page.querySelector('.nine-hero-copy')?.append(trigger);
   }
   const resetView=()=>{if(owner())choose(0)};
   window.addEventListener('panaderia:authenticated',resetView);
   window.addEventListener('panaderia:pagenavigate',event=>{
    if(event.detail?.page==='admin-matt-ai')resetView();
   });

 }
 function stats(page,L,original){
   const summary=page.querySelector(':scope > .summary-grid'),reports=containerOf('globalReportsTable'),clients=containerOf('globalClientsTable');
   if(summary){summary.classList.add('nine-native-metrics');page.querySelector('.nine-hero').after(summary);}
   const chart=panel('Ingresos y gastos registrados','bi-bar-chart-line'),bars=node('div','nine-bars');chart.append(bars);
   const amount=id=>{const v=clean($(id));return /^Gs\./i.test(v)?Number(v.replace(/[^\d-]/g,'')):null;};
   function render(){
    const a=amount('globalIncomeTotal'),b=amount('globalExpenseTotal');
    const rows=$('globalReportsTable')?.querySelectorAll('tr')||[];
    const verified=[...rows].some(r=>r.cells.length>=11)||[...rows].some(r=>r.textContent.includes('No hay negocios registrados'));
    if(!verified||a===null||b===null){bars.replaceChildren(node('p','small text-muted','Sin datos verificados todavía.'));return;}
    bars.replaceChildren();
    for(const [name,val,cl] of [['Ingresos',a,'income'],['Gastos',b,'expense']]){
      const row=node('div','nine-bar-row'),t=node('div','nine-summary-line'),track=node('div','nine-bar-track'),fill=node('div','nine-bar-fill '+cl);
      t.append(node('span','',name),node('strong','',money(val)));fill.style.width=(100*Math.max(0,val)/Math.max(1,a,b))+'%';track.append(fill);row.append(t,track);bars.append(row);
    }
   }
   watch(['globalIncomeTotal','globalExpenseTotal','globalReportsTable'].map($),render);

   if(!reports||!clients||!summary)return;
   const heading=page.querySelector('.nine-hero'),tools=page.querySelector('.nine-heading-actions');
   heading.querySelector('.nine-hero-copy p').textContent='Histórico de todos los negocios · Importes en guaraníes';
   heading.querySelector('.nine-hero-art')?.remove();
   heading.querySelector('.nine-hero-checks')?.remove();
   if(tools)heading.append(tools);
   const labels=['Ingresos','Gastos','Resultado','Negocios activos'];
   summary.querySelectorAll('.summary-label').forEach((n,i)=>{if(labels[i])n.textContent=labels[i]});
   const nav=field('nav','stats-nav','Vistas de estadísticas');
   L.grid.before(nav);
   const overview=node('div','stats-overview'),activity=panel('Actividad de los negocios','bi-activity');
   const info=node('div','stats-info');activity.append(info);overview.append(chart,activity);
   const views=[overview,reports,clients],buttons=[];
   function selectView(index){
    views.forEach((v,i)=>{v.hidden=i!==index;buttons[i].setAttribute('aria-pressed',String(i===index));});
   }
   for(const [i,[title,mark]] of [['Resumen','bi-bar-chart-line'],['Negocios','bi-shop-window'],['Clientes','bi-people']].entries()){
    const b=node('button');b.type='button';b.append(icon(mark),node('span','',title));b.addEventListener('click',()=>selectView(i));
    nav.append(b);buttons.push(b);
   }
   function setTable(box,key,businesses){
    const body=$(key),table=body.closest('table'),scroll=table.parentElement;
    const headers=Array.from(table.querySelectorAll('thead th'),h=>clean(h).replace('*',''));
    const exportBtn=page.querySelector('[data-export-table="'+key+'"]');
    const controls=node('div','stats-controls'),search=field('input','form-control',businesses?'Buscar negocio':'Buscar cliente o negocio');
    search.type='search';search.placeholder=search.getAttribute('aria-label');
    const status=node('small','stats-count');status.setAttribute('role','status');
    const state=field('select','form-select','Estado del negocio');
    controls.append(search);
    if(businesses){
     for(const [value,label] of [['','Todos los estados'],['Activa','Activos'],['Inactiva','Inactivos']]){
      const opt=node('option','',label);opt.value=value;state.append(opt);
     }
     controls.append(state);
    }
    if(exportBtn){
     controls.append(exportBtn);
     exportBtn.title='Exportar todos los registros, incluidos los que no coinciden con la búsqueda';
    }
    scroll.before(controls,status);
    const update=()=>{
     const rows=Array.from(body.rows).filter(r=>r.cells.length===headers.length);
     const term=normalize(search.value);
     let count=0;
     for(const row of rows){
      const values=Array.from(row.cells,clean);
      const match=normalize(values.slice(0,businesses?1:2).join(' ')).includes(term)&&(!state.value||values[1]===state.value);
      row.hidden=!match;if(match)count++;
      Array.from(row.cells).forEach((c,i)=>{c.dataset.statLabel=headers[i]});
     }
     status.textContent=rows.length?(count?count+' de '+rows.length+' registros':'Sin coincidencias')+((term||state.value)?' · La exportación incluye todos los registros.':''):'';
     if(businesses){
      info.replaceChildren();
      if(!rows.length){info.append(node('p','small text-muted',body.textContent.trim()));return;}
      for(const [title,index] of [['Notas emitidas',6],['Productos',7],['Compras',8],['Usuarios activos',9]]){
       const item=node('div','nine-summary-line'),total=rows.reduce((sum,r)=>sum+Number(clean(r.cells[index])),0);
       item.append(node('span','',title),node('strong','',Number.isFinite(total)?total.toLocaleString('es-PY'):'—'));info.append(item);
      }
     }
    };
    search.addEventListener('input',update);state.addEventListener('change',update);
    watch([body],update);
   }
   setTable(reports,'globalReportsTable',true);setTable(clients,'globalClientsTable',false);
   L.left.remove();L.right.remove();move(L.main,overview,reports,clients);
   selectView(0);

 }
 function team(page,L){
   const routes=page.querySelector('.ms-ref-team-routes'),native=$('msTeamNative');
   move(L.main,routes,native);
   simplify(page,L,'Administrá integrantes, permisos, tareas y autorizaciones.');
   const content=$('msTeam-content');if(!content)return;
   const invite=node('details','team-fold team-invite'),links=node('details','team-fold');
   invite.append(node('summary','','Crear integrante'));
   links.append(node('summary','','Accesos rápidos y solicitudes pendientes'));
   function arrange(){
    const layout=content.querySelector('.tw-main'),tabs=layout?.querySelector('.tw-tabs');
    const form=layout?.querySelector(':scope > .tw-create'),bottom=content.querySelector(':scope > .tw-bottom');
    if(!tabs||!form||!bottom)return;
    if(!invite.contains(form))invite.open=false;
    invite.replaceChildren(invite.firstChild,form);
    tabs.after(invite);
    bottom.before(links);links.replaceChildren(links.firstChild,bottom);
    const empty=content.querySelector('.tw-stats strong')?.textContent.trim()==='0';
    const reveal=()=>{invite.open=true;};
    if(empty){
     layout.querySelector('.tw-empty button')?.addEventListener('click',reveal,true);
     bottom.firstElementChild?.addEventListener('click',event=>{if(event.target.closest('button'))reveal();},true);
    }
   }
   new MutationObserver(arrange).observe(content,{childList:true});arrange();
 }
 function sales(page,L){
   const summary=$('salesPipelineSummary'),form=containerOf('salesPipelineForm'),list=containerOf('salesPipelineList'),source=$('salesPipelineList');
   if(summary){summary.classList.add('nine-native-metrics');page.querySelector('.nine-hero').after(summary);}
   const board=panel('Pipeline comercial','bi-kanban'),cols=node('div','nine-kanban');
   const f=filters('Buscar oportunidades',[['','Todas las etapas'],['new','Prospecto'],['contacted','Contactado'],['meeting','Reunión'],['proposal','Propuesta enviada'],['negotiation','Negociación'],['won','Ganado'],['lost','Perdido']],'Buscar contacto o negocio');
   board.append(f.bar,cols);
   const overview=panel('Resumen del pipeline','bi-pie-chart'),distribution=node('div','nine-stage-distribution');overview.append(distribution);
   const funnel=panel('Distribución por etapa','bi-funnel'),funnelRows=node('div','nine-funnel');funnel.append(funnelRows);
   const stageGroups=[['Prospecto',['new']],['Contactado',['contacted','meeting']],['Propuesta enviada',['proposal']],['Negociación',['negotiation']],['Cerrado',['won','lost']]];
   const render=()=>{
     if(!source)return;
     const all=[...source.querySelectorAll('[data-pipeline-row]')];
     const stageOf=r=>r.querySelector('[data-field="stage"]')?.value;
     const verified=all.length>0||/no hay prospectos/i.test(clean(source));
     const query=normalize(f.search.value),stage=f.select.value;
     const rows=all.filter(r=>(!stage||stageOf(r)===stage)&&(!query||normalize([clean(r.querySelector('td')),r.dataset.businessName,r.dataset.email,r.dataset.phone].join(' ')).includes(query)));
     f.status.textContent=verified?rows.length+' de '+all.length+' oportunidades':'Sin datos confirmados';
     distribution.replaceChildren();funnelRows.replaceChildren();
     if(verified){
       const result=sectionSummary('Oportunidades cargadas',[['Total',String(all.length)],['Ganadas',String(all.filter(r=>stageOf(r)==='won').length)],['Perdidas',String(all.filter(r=>stageOf(r)==='lost').length)]]);distribution.append(...result.children);
       for(const [idx,[label,stages]] of stageGroups.entries()){
         const count=all.filter(r=>stages.includes(stageOf(r))).length,percentage=all.length?count/all.length*100:0;
         const row=node('div','nine-funnel-row'),caption=node('div','nine-summary-line'),track=node('div','nine-bar-track'),fill=node('div','nine-stage-fill stage-'+idx);
         caption.append(node('span','',label),node('strong','',count+' · '+percentage.toFixed(1).replace('.',',')+'%'));
         fill.style.width=percentage+'%';track.append(fill);row.append(caption,track);funnelRows.append(row);
       }
     }else{distribution.append(node('p','small text-muted','Datos no disponibles.'));funnelRows.append(node('p','small text-muted','Datos no disponibles.'));}
     if(!rows.length){
      cols.replaceChildren(node('p','small text-muted',all.length?'No hay coincidencias para los filtros.':clean(source)));return;
     }
     const fragment=document.createDocumentFragment();
     for(const [idx,[label,stages]] of stageGroups.entries()){
      const col=node('div','nine-kanban-col stage-'+idx),group=rows.filter(r=>stages.includes(r.querySelector('[data-field="stage"]')?.value));
      const head=node('div','nine-kanban-head'),title=node('div','nine-summary-line');
      title.append(node('strong','',label),node('span','nine-count',String(group.length)));
      const total=group.reduce((v,r)=>v+(Number(r.querySelector('[data-field="estimatedValue"]')?.value)||0),0);
      head.append(title,node('small','',money(total)));col.append(head);
      for(const r of group){
       const b=node('button','nine-kanban-card');b.type='button';
       const stage=r.querySelector('[data-field="stage"]');
       b.append(node('strong','',clean(r.querySelector('td strong'))),node('small','',r.dataset.businessName||''),node('b','',money(Number(r.querySelector('[data-field="estimatedValue"]')?.value)||0)),node('small','',stage?.selectedOptions[0]?.textContent||''),node('small','',clean(r.querySelector('td:nth-child(5) span'))));
       b.addEventListener('click',()=>reveal(r.querySelector('[data-field="stage"]')));col.append(b);
      }
      if(!group.length)col.append(node('small','nine-empty','Sin oportunidades'));
      fragment.append(col);
     }cols.replaceChildren(fragment);
   };
   watch([source],render);source?.addEventListener('input',render);source?.addEventListener('change',render);filterListen(f,render);
   move(L.left,funnel);move(L.main,board,list,form);move(L.right,overview);
   const p=panel('Próximos seguimientos','bi-calendar-event'),items=node('div');p.append(items);
   watch([source],()=>{
    items.replaceChildren();
    const rows=[...(source?.querySelectorAll('[data-pipeline-row]')||[])].filter(r=>r.querySelector('[data-field="nextFollowUpAt"]')?.value).sort((a,b)=>a.querySelector('[data-field="nextFollowUpAt"]').value.localeCompare(b.querySelector('[data-field="nextFollowUpAt"]').value)).slice(0,8);
    for(const r of rows){const b=node('button','nine-action');b.type='button';b.append(icon('bi-calendar'),node('span','',clean(r.querySelector('td strong'))+' · '+clean(r.querySelector('td:nth-child(5) span'))));b.addEventListener('click',()=>reveal(r.querySelector('[data-field="nextFollowUpAt"]')));items.append(b);}
    if(!rows.length)items.append(node('p','small text-muted','No hay próximos seguimientos en los datos cargados.'));
   });
   move(L.right,p);
 }
 function quote(page,L,original){
   const row=original.find(n=>n.classList.contains('row')),left=row?.querySelector(':scope > .col-xl-8'),right=row?.querySelector(':scope > .col-xl-4');
   if(left){while(left.firstChild)L.main.append(left.firstChild);}
   if(right){while(right.firstChild)L.right.append(right.firstChild);}
   if(row)row.remove();
   const select=$('quoteLicensePlan'),pricing=$('quotePlanPricing');
   if(select&&pricing){
    const cards=node('div','nine-plan-cards'),wrap=select.closest('.row');
    wrap.after(cards);
    const render=()=>{
      const fragment=document.createDocumentFragment();
      for(const [i,opt] of [...select.options].entries()){
       if(!opt.value)continue;
       const active=select.value===opt.value,b=node('button','nine-plan-card'+(active?' selected':''));
       b.type='button';b.setAttribute('aria-pressed',String(active));
       const known=active?pricing.querySelector('[data-quote-license="monthly"]')?.value:opt.dataset.monthly;
       const discount=active?pricing.querySelector('[data-quote-license="annual"]')?.value:opt.dataset.annualDiscount;
       const valid=known!==undefined&&known!==null&&known!==''&&Number.isFinite(Number(known))&&Number(known)>=0;
       b.append(icon(['bi-box-seam','bi-layers','bi-buildings'][i]||'bi-box'),node('strong','',opt.textContent.trim()),node('b','',valid?money(Number(known))+' / mes':'Consultar precio'));
       if(valid&&discount!==undefined&&discount!==''&&Number(discount)>=0&&Number(discount)<=100)b.append(node('small','nine-annual',money(Number(known)*12*(1-Number(discount)/100))+' / año'));
       if(opt.dataset.userLimit)b.append(node('small','nine-plan-detail','Usuarios: '+opt.dataset.userLimit));
       if(opt.dataset.moduleCount!==undefined)b.append(node('small','nine-plan-detail',opt.dataset.moduleCount+' módulos incluidos'));
       b.append(node('span','nine-plan-select',active?'Seleccionado':'Seleccionar plan'));
       b.addEventListener('click',()=>{if(!owner())return;select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));render();});fragment.append(b);
      }
      cards.replaceChildren(fragment);
    };
    watch([select,pricing],render);select.addEventListener('change',render);pricing.addEventListener('input',render);
   }
   move(L.left,sectionSummary('Planes disponibles',[['Básico','Según catálogo'],['Profesional','Según catálogo'],['Empresa','Según catálogo']]));
 }
 // Owner workspaces use the original forms and event handlers.
 function sections(page,before,items){
   const nav=field('nav','ms-area-nav','Secciones de '+page.querySelector('h1').textContent.trim());
   page.classList.add('ms-area');
   const buttons=[];
   function choose(index){
     if(!owner())return;
     items.forEach(([, ,box],i)=>{
       box.classList.toggle('ms-area-away',i!==index);
       buttons[i].setAttribute('aria-pressed',String(i===index));
     });
     const box=items[index][2];
     if(box.tagName==='DETAILS')box.open=true;
     const details=box.querySelector('details[data-admin-ops="support"]');
     if(details&&!details.hidden)details.open=true;
   }
   items.forEach(([label,ico,box],i)=>{
     const button=node('button');button.type='button';button.append(icon(ico),node('span','',label));
     if(box.id)button.setAttribute('aria-controls',box.id);
     button.addEventListener('click',()=>choose(i));buttons.push(button);nav.append(button);
   });
   if(items.length===3)nav.classList.add('ms-three');
   before.before(nav);choose(0);
   return choose;
 }
 function simplify(page,L,description){
   const banner=page.querySelector('.nine-hero');
   banner.querySelector('.nine-hero-copy p').textContent=description;
   banner.querySelector('.nine-hero-checks')?.remove();banner.querySelector('.nine-hero-art')?.remove();
   const tools=page.querySelector('.nine-heading-actions');if(tools)banner.append(tools);
   L.left.remove();L.right.remove();
 }
 function support(page,L){
   const wrap=page.querySelector(':scope > .admin-support-queues'),contact=containerOf('adminSupportSettingsForm'),tickets=containerOf('adminSupportTickets'),trash=containerOf('adminTrashList'),source=$('adminSupportTickets');
   if(!tickets||!contact||!trash)return;
   simplify(page,L,'Respondé solicitudes, asigná responsables y configurá el contacto por WhatsApp.');
   const team=node('div','ms-team-tools');
   move(L.main,tickets,team,contact,trash);
   if(wrap&&!wrap.children.length)wrap.remove();
   const attach=()=>{
    const details=page.querySelector('[data-admin-ops="support"]');
    if(!details)return false;
    team.append(details);return true;
   };
   if(!attach()){
    const observer=new MutationObserver(()=>{if(attach())observer.disconnect()});
    observer.observe(page,{childList:true});
   }
   sections(page,L.grid,[['Solicitudes','bi-inbox',tickets],['Asignación y plantillas','bi-person-check',team],['WhatsApp','bi-whatsapp',contact],['Papelera','bi-trash',trash]]);
   const states=[['','Todas'],['open','Abiertas'],['in_progress','En proceso'],['resolved','Resueltas'],['closed','Cerradas']];
   const names={open:'Abierta',in_progress:'En proceso',resolved:'Resuelta',closed:'Cerrada'};
   const filtersBar=field('div','ms-ticket-states','Filtrar por estado');filtersBar.setAttribute('role','group');
   const query=field('input','form-control','Buscar solicitudes');query.type='search';query.placeholder='Buscar por negocio, asunto o mensaje';
   const result=node('small','ms-area-count');result.setAttribute('role','status');
   let selected='';
   const counters=states.map(([key,label])=>{
    const button=node('button'),count=node('strong');button.type='button';button.append(node('span','',label),count);
    button.addEventListener('click',()=>{selected=key;render()});filtersBar.append(button);return {button,count,key};
   });
   source.before(filtersBar,query,result);
   function render(){
    const rows=Array.from(source.querySelectorAll('.support-ticket[data-ticket]')),term=normalize(query.value);
    const totals=new Map();let visible=0;
    for(const row of rows){
     const badge=row.querySelector('.badge');
     const state=badge?.dataset.originalStatus||clean(badge);
     if(badge&&Object.hasOwn(names,state)&&!badge.dataset.originalStatus){
       badge.dataset.originalStatus=state;badge.textContent=names[state];
     }
     const text=Array.from(row.querySelectorAll('strong,p,small'),clean).join(' ');
     const match=(!selected||selected===state)&&(!term||normalize(text+' '+row.dataset.ticket).includes(term));
     row.classList.toggle('ms-area-away',!match);
     if(match)visible++;
     totals.set(state,(totals.get(state)||0)+1);
    }
    const loaded=rows.length||/no hay solicitudes|sin solicitudes/i.test(clean(source));
    counters.forEach(({button,count,key})=>{
      count.textContent=loaded?String(key?(totals.get(key)||0):rows.length):'—';
      button.setAttribute('aria-pressed',String(selected===key));
    });
    result.textContent=rows.length?(visible?visible+' de '+rows.length+' solicitudes':'No hay coincidencias. Cambiá el estado o la búsqueda.'):'';
   }
   query.addEventListener('input',render);watch([source],render);
 }
 let openCloudNotes=null;
 function cloud(page,L){
   const root=$('adminVersionCenter'),live=$('versionLiveDeployments'),form=$('releaseCreateForm'),commercial=$('versionCommercialDetails'),technical=$('versionTechnicalDetails');
   if(!root||!live||!form||!commercial||!technical)return;
   simplify(page,L,'Consultá la versión activa y gestioná los paquetes que reciben los negocios.');
   move(L.main,root);
   const news=$('releaseNotesNav'),cloudLink=$('adminVersionPublishedNav');
   const original=$('page-novedades'),refresh=$('releaseRefresh'),composer=$('releaseAdminComposer'),list=$('releaseNotesList');
   const items=[['Estado','bi-cloud-check',live],['Nueva versión','bi-plus-circle',form],['Historial y negocios','bi-building',commercial],['Despliegues','bi-hdd-network',technical]];
   const section=node('section','ms-cloud-news');section.id='msCloudNews';
   const controls=refresh?.parentElement,notice=$('releasePushStatus');
   const integrated=news&&cloudLink&&original&&controls&&composer&&list&&notice;
   if(integrated){
    const heading=node('div','ms-news-heading');
    heading.append(node('h2','','Novedades y versiones'));
    const compose=node('details','ms-news-editor');
    compose.append(node('summary','','Redactar una novedad'));
    section.append(heading,compose,node('h3','','Historial de novedades'));
    root.append(section);items.push(['Novedades y versiones','bi-megaphone',section]);
   }
   const choose=sections(page,root,items);
   if(integrated){
    const tab=page.querySelector('[aria-controls="msCloudNews"]');
    const nav=tab.parentElement;
    nav.classList.add('ms-cloud-tabs');
    const slots=[controls,notice,composer,list].map(element=>{
     const anchor=document.createComment('release-note-slot');element.before(anchor);return {element,anchor};
    });
    const allowed=()=>owner()&&!news.hidden&&news.getAttribute('aria-hidden')!=='true'&&!cloudLink.hidden;
    function restore(){
     for(const {element,anchor} of slots)if(section.contains(element))anchor.after(element);
     section.querySelector('details').open=false;
     if(owner())choose(0);
    }
    function openNews(loaded=false){
     if(!allowed())return;
     section.querySelector('.ms-news-heading').append(controls);
     section.querySelector('.ms-news-heading').after(notice);
     section.querySelector('details').append(composer);
     section.append(list);
     choose(4);
     if(!loaded)refresh.click();
    }
    function visibility(){
     const visible=allowed();
     tab.classList.toggle('ms-area-away',!visible);
     nav.classList.toggle('ms-with-news',visible);
     if(!visible&&section.contains(list))restore();
    }
    tab.addEventListener('click',()=>openNews());
    const observer=new MutationObserver(visibility);
    for(const link of [news,cloudLink])observer.observe(link,{attributes:true,attributeFilter:['hidden','aria-hidden']});
    window.addEventListener('panaderia:authenticated',()=>{restore();visibility()});
    window.addEventListener('panaderia:logout',restore);
    window.addEventListener('panaderia:pagenavigate',e=>{
     if(e.detail?.page!=='admin-version-published')restore();
     visibility();
    });
    visibility();
    openCloudNotes=openNews;
   }
   const links=node('div','ms-cloud-links');
   const check=node('button','nine-action');check.type='button';
   check.append(icon('bi-check2-circle'),node('span','','Comprobación previa'),icon('bi-arrow-right'));
   check.addEventListener('click',()=>{choose(3);reveal($('readinessReleaseCheck'));});
   links.append(check,action(['Copias de seguridad','admin-backups','bi-database','route']));
   live.append(links);
   commercial.querySelector('summary').textContent='Versiones comerciales, asignaciones y mejoras de licencias';
   technical.querySelector('summary').textContent='Entorno, comprobación previa e historial de despliegues';
 }
 function organizeNotices(){
   const page=$('page-admin-notificaciones'),inbox=$('msOwnerInbox'),push=$('msOwnerPushCard'),form=$('adminNotificationForm'),sent=$('adminSentNotifications');
   const composer=form?.closest('article'),history=sent?.closest('article');
   if(!page||!inbox||!composer||!history||!push||!$('msPagedInboxList')||page.dataset.msSorted)return;
   page.dataset.msSorted='1';
   const choose=sections(page,composer,[['Recibidas','bi-inbox',inbox],['Enviar','bi-send',composer],['Enviadas','bi-clock-history',history],['Dispositivo','bi-phone',push]]);
   const description=composer.querySelector('.panel-heading p');
   if(description)description.textContent='Elegí un negocio o enviá el aviso a todos los negocios.';
   const target=$('adminNotificationTarget'),title=$('adminNotificationTitle'),message=$('adminNotificationMessage');
   const preview=node('div','ms-send-preview'),audience=node('small'),subject=node('strong'),body=node('p');
   preview.append(audience,subject,body);
   const send=form.querySelector('button[type="submit"]');
   if(send)send.parentElement.before(preview);else form.append(preview);
   const update=()=>{
     const option=target.selectedOptions[0];
     if(option?.value==='all'&&option.textContent.startsWith('Todas los'))option.textContent='Todos los negocios y sus usuarios';
     audience.textContent='Vista previa · '+(option?.textContent||'Seleccioná un destinatario');
     subject.textContent=title.value.trim()||'Título del aviso';
     body.textContent=message.value.trim()||'El mensaje aparecerá aquí.';
   };
   form.addEventListener('input',update);target.addEventListener('change',update);
   watch([target,sent],update);form.addEventListener('submit',()=>setTimeout(update,0));
   const search=field('input','form-control','Buscar comunicados enviados');search.type='search';search.placeholder='Buscar por título, mensaje o negocio';
   const result=node('small','ms-area-count');result.setAttribute('role','status');sent.before(search,result);
   function filter(){
    const term=normalize(search.value),rows=[...sent.querySelectorAll(':scope > article')];let count=0;
    for(const card of rows){
     const show=normalize(Array.from(card.querySelectorAll('strong,p,small'),clean).join(' ')).includes(term);
     card.classList.toggle('ms-area-away',!show);if(show)count++;
    }
    result.textContent=rows.length?(count?count+' de '+rows.length+' comunicados':'Sin coincidencias'):'';
   }
   search.addEventListener('input',filter);watch([sent],filter);
   window.addEventListener('panaderia:pagenavigate',e=>{if(e.detail?.page==='admin-notificaciones'&&owner())choose(0);});
   window.addEventListener('panaderia:logout',()=>{audience.textContent=subject.textContent=body.textContent=search.value='';});
   page.querySelector('.ms-area-nav').addEventListener('click',update);
 }
 function contracts(page,L){
   const history=containerOf('contractList'),editor=containerOf('contractForm'),notice=page.querySelector(':scope > .contract-notice');
   move(L.main,history,notice,editor);
   const types=panel('Tipos de contrato','bi-layers');
   const select=$('contract-category');
   if(select)for(const opt of [...select.options]){
     const b=node('button','nine-action');b.type='button';b.append(icon('bi-file-earmark-text'),node('span','',opt.textContent),icon('bi-chevron-right'));
     b.addEventListener('click',()=>{if(!owner()||select.disabled)return;select.value=opt.value;select.dispatchEvent(new Event('change',{bubbles:true}));reveal(select);});types.append(b);
   }move(L.left,types);
   move(L.right,linkedSummary('Documento seleccionado',[['Estado del documento',src('contractMeta')],['Editor',src('contractEditorTitle')]],['contractMeta','contractEditorTitle'].map($)));
 }
 function prices(page,L){
   const form=$('priceCatalogForm'),history=containerOf('commercialPriceHistoryList'),status=$('priceCatalogStatus'),plans=$('priceCatalogPlans'),modules=$('priceCatalogModules'),other=$('priceCatalogOther');
   const rows=()=>[...(plans?.querySelectorAll('tr')||[])].filter(r=>r.querySelector('[data-plan-price]'));
   const count=el=>()=>{const r=[...(el?.querySelectorAll('tr')||[])].filter(x=>x.querySelector('input,select'));return r.length||'—';};
   metricBox(page,[['Planes configurados','bi-layers',()=>rows().length||'—'],['Módulos configurados','bi-box',count(modules)],['Otros conceptos','bi-gear',count(other)]],[plans,modules,other]);
   const cards=node('div','nine-plan-cards');
   const render=()=>{
    cards.replaceChildren();
    for(const [i,row] of rows().entries()){
     const input=row.querySelector('[data-field="monthly"]'),annual=row.querySelector('[data-plan-annual]');
     if(!input)continue;
     const b=node('button','nine-plan-card');b.type='button';b.append(icon(['bi-box-seam','bi-layers','bi-buildings'][i]||'bi-box'),node('strong','',clean(row.querySelector('td'))),node('b','',money(Number(input.value)||0)+' / mes'),node('small','',clean(annual)+' / año'),node('span','nine-plan-select','Editar plan'));b.addEventListener('click',()=>reveal(input));cards.append(b);
    }
   };
   const labelRows=()=>{for(const body of [plans,modules,other].filter(Boolean)){const headers=[...body.closest('table').querySelectorAll('thead th')].map(th=>th.textContent.trim());for(const row of body.rows){if(row.cells.length!==headers.length)continue;[...row.cells].forEach((cell,i)=>{cell.dataset.priceLabel=headers[i];});}}};
   watch([plans,modules,other],labelRows);watch([plans],render);plans?.addEventListener('input',render);
   move(L.main,status,$('msDeviceAddonAvailability'),cards,form);move(L.right,history);
   move(L.left,sectionSummary('Condiciones comerciales',[['Moneda','Guaraníes'],['Configuración','Opcional'],['Anualidad','Según descuento configurado']]));
 }
 const layouts={'admin-matt-ai':ai,'reportes-globales':stats,'admin-equipo':team,'admin-commercial':sales,'admin-cotizador':quote,'admin-support':support,'admin-version-published':cloud,'admin-contracts':contracts,'admin-precios':prices};
 function mount(id){
   if(!owner())return;
   const page=ownPage(id),s=specs[id];if(!page||!s||page.dataset.nineMounted==='1')return;
   const heading=page.querySelector(':scope > .page-heading');if(!heading)return;
   const original=[...page.children].filter(n=>n!==heading);
   // Mark before moving; navigation can emit repeated events.
   page.dataset.nineMounted='1';page.classList.add('nine-reference');
   const banner=hero(s);heading.after(banner);
   const actionsBar=node('div','nine-heading-actions');
   for(const n of [...heading.children]){if(n.matches('button,a,input,select,form')||(!n.querySelector('h1')&&n.querySelector('button,a,input,select,form')))actionsBar.append(n);}
   if(actionsBar.childElementCount)banner.after(actionsBar);
   heading.style.setProperty('display','none','important');heading.setAttribute('aria-hidden','true');
   const L=mountGrid(page),quick=panel('Acciones rápidas','bi-lightning-charge');
   for(const a of s.actions)quick.append(action(a));
   L.left.append(quick);
   layouts[id](page,L,original);
   // Preserve all remaining original elements, even when a future release adds a control.
   for(const n of original)if(n.parentElement===page&&!n.classList.contains('nine-native-metrics'))L.main.append(n);
 }
 const css=String.raw`
 body.platform-admin .page-view.ms-area{container-type:inline-size;--area-ink:#171537;--area-line:#dadbee;--area-fill:#f6f6fc;--area-muted:#565677;--area-active:#3d357f;--area-card:white}
 html[data-mattsystem-theme=dark] body.platform-admin .page-view.ms-area{--area-ink:#f3f2ff;--area-line:#424762;--area-fill:#1d2941;--area-muted:#c3c7dd;--area-active:#54459d;--area-card:#152239}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(#page-admin-support,#page-admin-version-published,#page-admin-notificaciones,#page-admin-matt-ai).ms-area .ms-area-away{display:none!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-notificaciones.ms-area.active[data-admin-reference]{grid-template-columns:minmax(0,1fr)!important;gap:12px!important}
 #page-admin-notificaciones.ms-area>.panel{grid-column:1/-1!important;min-width:0}
 .ms-area.nine-reference .nine-workspace{display:block!important;margin:0!important;min-width:0}
 .ms-area.nine-reference .nine-main{display:block!important;min-width:0}
 .ms-area.nine-reference .nine-main>.panel{margin:0!important;min-width:0;max-width:none!important;width:100%!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(#page-admin-support,#page-admin-version-published).ms-area>.nine-hero,
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-notificaciones.ms-area[data-admin-reference]>.page-heading{display:flex!important;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;min-height:0!important;position:relative;background:linear-gradient(115deg,#191738,#49468e)!important;color:white!important;border-radius:12px!important;padding:17px 20px 17px 28px!important;margin:0!important;border:0!important}
 .ms-area.nine-reference .nine-hero:before,#page-admin-notificaciones.ms-area>.page-heading:before{content:'';position:absolute;left:12px;top:16px;bottom:16px;width:4px;border-radius:6px;background:#ffcd43!important;box-shadow:none}
 .ms-area.nine-reference .nine-hero .nine-hero-kicker,html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-notificaciones.ms-area[data-admin-reference]>.page-heading .eyebrow{color:#ffda52!important;font-weight:700;font-size:11px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-notificaciones.ms-area[data-admin-reference]>.page-heading :is(h1,.page-subtitle,i){color:white!important}
 #page-admin-version-published.ms-area #refreshVersionCenter{color:white!important;background:#ffffff15!important;border:1px solid #ffffff70!important;margin:0}
 @media(max-width:768px){
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference:is(#page-admin-matt-ai,#page-admin-support,#page-admin-version-published,#page-reportes-globales,#page-admin-equipo) :is(.ms-area-nav,.stats-nav,.tw-tabs,.ms-ticket-states) button{min-height:48px!important;min-block-size:48px!important;box-sizing:border-box!important;overflow-wrap:anywhere}
 }
 .ms-area .ms-area-nav,.ms-area .ms-ticket-states{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-column:1/-1;gap:5px;padding:5px;background:var(--area-fill);border:1px solid var(--area-line);border-radius:12px;margin:12px 0}
 #page-admin-notificaciones.ms-area .ms-area-nav{margin:0}
 .ms-area :is(.ms-area-nav,.ms-ticket-states) button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;min-width:0;padding:7px;border-radius:8px;border:0;font:inherit;font-size:13px;font-weight:650;color:var(--area-ink);background:transparent;line-height:1.25}
 .ms-area :is(.ms-area-nav,.ms-ticket-states) button:is(:hover,:focus-visible){background:#786ad628}
 .ms-area :is(.ms-area-nav,.ms-ticket-states) button:focus-visible{outline:3px solid #9481ec}
 .ms-area :is(.ms-area-nav,.ms-ticket-states) button[aria-pressed=true]{color:white;background:var(--area-active);box-shadow:inset 0 -3px #ffcd43}
 .ms-area .ms-area-nav button i{font-size:16px;color:inherit!important}
 .ms-area .ms-ticket-states{grid-template-columns:repeat(5,minmax(0,1fr));background:none;border:0;padding:0}
 .ms-area .ms-ticket-states button{background:var(--area-fill);flex-direction:column;gap:3px;min-height:60px}
 .ms-area .ms-ticket-states strong{font-size:18px;color:inherit}
 .ms-area .ms-area-count{display:block;color:var(--area-muted);margin:8px 0;font-size:13px}
 .ms-area .ms-cloud-links{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px;margin-top:15px}
 .ms-area .ms-cloud-links button{width:100%}
 #page-admin-version-published.ms-area #adminVersionCenter>:is(details,form,section){border:0!important;margin:0!important;padding:3px!important;overflow-wrap:anywhere}
 #page-admin-version-published.ms-area #adminVersionCenter summary{color:var(--area-ink);font-size:15px}
 #page-admin-version-published.ms-area #versionLiveDeployments .row>div{overflow-wrap:anywhere;min-width:0}
 .ms-area .ms-send-preview{display:grid;gap:7px;margin:12px 0;padding:14px 16px;background:var(--area-fill);border:1px solid var(--area-line);border-left:4px solid #8271d6;border-radius:10px;overflow-wrap:anywhere;color:var(--area-ink)}
 .ms-area .ms-send-preview small{font-weight:600;color:var(--area-muted)}
 .ms-area .ms-send-preview p{white-space:pre-wrap;margin:0}
 #page-admin-support.ms-area #adminSupportTickets .support-ticket :is(p,.ticket-reply,.ticket-status,button){font-size:14px!important;line-height:1.45}
 #page-admin-support.ms-area #adminSupportTickets .support-ticket small{font-size:12px}
 #page-admin-support.ms-area .ms-team-tools details{margin:0!important}
 #page-admin-notificaciones.ms-area #adminSentNotifications{max-height:none;overflow:visible}
 .ms-area :is(.table-responsive,.ms-inbox-copy,.panel-heading){min-width:0;max-width:100%;overflow-wrap:anywhere}
 @container(max-width:740px){
  .ms-area .ms-area-nav{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ms-area .ms-area-nav button{font-size:12px;gap:6px}
  .ms-area .ms-ticket-states{grid-template-columns:repeat(3,minmax(0,1fr))}
  .ms-area .ms-ticket-states button{font-size:12px;min-height:48px}
  #page-admin-notificaciones.ms-area .ms-inbox-tools{grid-template-columns:repeat(2,minmax(0,1fr))}
  .ms-area .panel-heading{flex-wrap:wrap;gap:8px}
  .ms-area :is(input[type=search],select,textarea){font-size:16px!important;min-height:42px}
  .ms-area .ms-cloud-links{grid-template-columns:1fr}
 }

 #page-reportes-globales.nine-reference>.nine-hero{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;min-height:0;padding:17px 22px 17px 28px;background:linear-gradient(115deg,#191738,#49468e)!important;border-radius:12px}
 #page-reportes-globales .nine-hero .nine-hero-kicker{color:#ffda52}
 #page-reportes-globales .nine-hero .nine-heading-actions{margin:0}
 #page-reportes-globales #refreshGlobalReports{background:#ffffff14!important;border:1px solid #ffffff70!important;color:white!important}
 #page-reportes-globales .nine-workspace{display:block!important;min-width:0;margin:0}
 #page-reportes-globales .nine-main>[hidden],#page-reportes-globales .nine-main tbody tr[hidden]{display:none!important}
 #page-reportes-globales .nine-native-metrics{grid-template-columns:repeat(4,minmax(0,1fr))!important;margin:12px 0!important}
 #page-reportes-globales .nine-native-metrics .summary-card h2{font-size:clamp(15px,1.8cqi,24px)!important;overflow-wrap:anywhere}
 #page-reportes-globales .stats-nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:12px 0;padding:5px;border-radius:11px;background:var(--nine-surface);border:1px solid var(--nine-line)}
 #page-reportes-globales .stats-nav button{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;font-size:14px;font-weight:650;color:var(--nine-text);background:transparent;border:0;border-radius:8px}
 #page-reportes-globales .stats-nav button:hover{background:#8d78ed22}
 #page-reportes-globales .stats-nav button[aria-pressed=true]{background:#393374;color:white;box-shadow:inset 0 -3px #ffcd43}
 #page-reportes-globales .stats-overview{display:grid;grid-template-columns:1.2fr 1fr;gap:12px}
 #page-reportes-globales .stats-overview>*{min-width:0}
 #page-reportes-globales .stats-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:12px 0 5px}
 #page-reportes-globales .stats-controls input{flex:1 1 230px}
 #page-reportes-globales .stats-controls select{flex:0 1 190px}
 #page-reportes-globales .stats-controls>*{min-height:42px}
 #page-reportes-globales .stats-count{display:block;margin:8px 0;color:var(--nine-muted)}
 #page-reportes-globales .nine-main>article.panel{margin:0!important}
 #page-reportes-globales .table-responsive{overflow-x:auto}
 #page-reportes-globales .data-table td{white-space:nowrap}
 @container(max-width:770px){
 #page-reportes-globales .stats-overview{grid-template-columns:minmax(0,1fr)}
 #page-reportes-globales .nine-native-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 #page-reportes-globales .stats-nav button{font-size:12px;gap:4px;padding:5px 1px;flex-direction:column}
 #page-reportes-globales .stats-controls input{flex-basis:100%;font-size:16px}
 #page-reportes-globales .stats-controls :is(button,select){flex:1 1 130px}
 #page-reportes-globales .nine-main .table-responsive :is(table,tbody){display:block!important;min-width:0!important;width:100%!important}
 #page-reportes-globales .nine-main thead{position:absolute;clip-path:inset(50%);width:1px;height:1px;overflow:hidden}
 #page-reportes-globales .nine-main tbody tr:not([hidden]){display:block!important;border:1px solid var(--nine-line);border-radius:10px;margin:8px 0;padding:8px}
 #page-reportes-globales .nine-main tbody tr td{display:flex!important;align-items:center;justify-content:space-between;gap:8px;padding:7px 4px!important;white-space:normal!important;overflow-wrap:anywhere;text-align:right!important;font-size:13px!important}
 #page-reportes-globales .nine-main tbody td[data-stat-label]:not(:first-child):before{content:attr(data-stat-label);font-size:10px;letter-spacing:.03em;color:var(--nine-muted);font-weight:650;flex-shrink:0}
 #page-reportes-globales .nine-main tbody td:first-child{font-weight:700;text-align:left!important}
 }

 #page-reportes-globales.nine-reference .nine-hero:before{background:#ffcd43;box-shadow:none}
 #page-reportes-globales .stats-controls :is(input,select){border-radius:8px;border:1px solid var(--nine-line);padding-block:8px}
 #page-reportes-globales .stats-controls input{padding-inline:12px}
 #page-reportes-globales .stats-nav button:focus-visible{outline:3px solid #9080ed;outline-offset:1px}
 @media print{#page-reportes-globales .stats-nav,#page-reportes-globales .stats-controls{display:none!important}}

 body.platform-admin:not(.admin-support-mode) .page-view.nine-reference{--nine-line:#ccdbea;--nine-text:#10243c;--nine-muted:#53667c;--nine-surface:#f5f9fd;--nine-accent:#00878e;--nine-blue:#008cff;min-width:0;container-type:inline-size}
 html[data-mattsystem-theme="dark"] body.platform-admin:not(.admin-support-mode) .page-view.nine-reference{--nine-line:#294456;--nine-text:#e9f5fb;--nine-muted:#a4b9c9;--nine-surface:#10293c;--nine-accent:#18c6ca;--nine-blue:#32a9ff}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference>.page-heading{background:transparent!important;border:0!important;box-shadow:none!important;min-height:0!important;padding:0 2px 8px!important;margin:0 0 6px!important;overflow:visible!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference>.page-heading h1{color:var(--nine-text)!important;font-size:clamp(22px,2.3vw,30px)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference>.page-heading .page-subtitle{color:var(--nine-muted)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference>.page-heading .eyebrow{display:none!important}
 .nine-reference .nine-hero{min-height:116px;display:grid;grid-template-columns:minmax(0,1.7fr) minmax(130px,.9fr) minmax(150px,.73fr);gap:14px;align-items:center;position:relative;isolation:isolate;overflow:hidden;border:1px solid #0a7990;border-radius:12px;padding:13px 16px 13px 24px;margin:0 0 12px;color:#f6fcff;background:radial-gradient(ellipse at 55% 5%,#167f99 0%,transparent 55%),linear-gradient(105deg,#008b94 0%,#07516c 34%,#052a42 68%,#003e50 100%);box-shadow:inset 0 1px 12px #3cf9f330}
 .nine-reference .nine-hero:before{content:"";position:absolute;top:13px;bottom:13px;left:11px;width:5px;border-radius:9px;background:#16e9ef;box-shadow:0 0 14px #13eff2}
 .nine-reference .nine-hero-kicker{font-weight:800;font-size:11px;letter-spacing:.06em}
 .nine-reference .nine-hero-heading{display:flex;align-items:center;gap:10px;margin:3px 0;color:#fff}
 .nine-reference .nine-hero-heading i{font-size:27px;color:#31f4f2}
 .nine-reference .nine-hero-heading strong{font-size:clamp(22px,2.6vw,34px);letter-spacing:-.035em;line-height:1.08}
 .nine-reference .nine-hero-copy p{font-size:12px;line-height:1.45;margin:4px 0 0;color:#eefaff}
 .nine-reference .nine-hero-checks{border-left:1px solid #17d0d4;padding-left:14px;display:grid;gap:5px;font-size:12px;line-height:1.35}
 .nine-reference .nine-hero-checks>div{display:flex;align-items:center;gap:7px}
 .nine-reference .nine-hero-checks i{color:#19e8e2}
 .nine-reference .nine-hero-art{height:95px;position:relative;display:grid;place-items:center;perspective:180px}
 .nine-reference .nine-orbit{position:absolute;left:5%;right:5%;height:36px;bottom:3px;border:2px solid #27edee;border-radius:50%;box-shadow:0 0 18px #04e6f0a0}
 .nine-reference .nine-glass{display:grid;place-items:center;position:absolute;width:72%;height:74px;bottom:15px;border-radius:10px;border:2px solid #4ae9f2;background:linear-gradient(145deg,#22ebf0b5,#056e9b88 65%,#073f6288);color:#b7ffff;box-shadow:inset 0 0 12px #0decf390,0 0 15px #04d1e588}
 .nine-reference .nine-glass i{font-size:44px;text-shadow:0 0 14px #06e2ed}
 .nine-reference .nine-glass-front{transform:rotateY(-13deg) rotateZ(-5deg);z-index:1;left:5%}
 .nine-reference .nine-glass-back{width:40%;height:58px;right:4%;bottom:12px;transform:rotateY(-12deg) rotateZ(7deg)}
 .nine-reference .nine-glass-back i{font-size:27px}
 .nine-reference .nine-metrics,.nine-reference .nine-native-metrics{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(140px,1fr))!important;gap:10px!important;margin:0 0 12px!important}
 .nine-reference .nine-metric,.nine-reference .nine-native-metrics>.summary-card{min-width:0;min-height:74px;padding:10px!important;border:1px solid var(--nine-line)!important;border-left:3px solid var(--nine-blue)!important;border-radius:11px!important;background:var(--nine-surface)!important;color:var(--nine-text)!important;box-shadow:0 2px 5px #274b6912!important}
 .nine-reference .nine-metric{display:flex;align-items:flex-start;gap:10px}
 .nine-reference .nine-metric:nth-child(2),.nine-reference .nine-native-metrics>.summary-card:nth-child(2){border-left-color:#ff9a0d!important}
 .nine-reference .nine-metric:nth-child(4),.nine-reference .nine-native-metrics>.summary-card:nth-child(4){border-left-color:#8457ff!important}
 .nine-reference .nine-metric:nth-child(5),.nine-reference .nine-native-metrics>.summary-card:nth-child(5){border-left-color:#11bd7b!important}
 .nine-reference .nine-metric i{font-size:23px;color:var(--nine-blue);flex:none}
 .nine-reference .nine-metric div{display:grid;gap:4px;min-width:0}
 .nine-reference .nine-metric span,.nine-reference .nine-native-metrics .summary-label{color:var(--nine-muted)!important;font-size:11px!important;line-height:1.4;font-weight:700}
 .nine-reference .nine-metric strong,.nine-reference .nine-native-metrics h2{color:var(--nine-text)!important;font-size:clamp(16px,1.6vw,23px)!important;line-height:1.15;overflow-wrap:anywhere}
 .nine-reference .nine-workspace{display:grid;grid-template-columns:minmax(145px,1fr) minmax(0,3.2fr) minmax(190px,1.35fr);align-items:start;gap:10px}
 .nine-reference :is(.nine-rail,.nine-main){display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:10px;min-width:0}
 .nine-reference .nine-rail>* ,.nine-reference .nine-main>*{min-width:0;margin:0!important;max-width:100%}
 .nine-reference .nine-panel{padding:12px;border:1px solid var(--nine-line);border-radius:12px;background:var(--nine-surface);color:var(--nine-text);box-shadow:0 2px 5px #294f6814;overflow:hidden}
 .nine-reference .nine-panel-title{font-size:14px!important;font-weight:800!important;display:flex;align-items:center;gap:7px;line-height:1.35;margin:0 0 10px!important;color:var(--nine-text)!important}
 .nine-reference .nine-panel-title i{font-size:19px;color:var(--nine-blue)}
 .nine-reference .nine-action{width:100%;display:flex;align-items:center;gap:8px;padding:9px 8px;margin:0 0 6px;min-height:39px;border:1px solid var(--nine-line);border-radius:8px;color:var(--nine-text);background:transparent;text-align:left;font-weight:650;font-size:11px;line-height:1.35}
 .nine-reference .nine-action i{font-size:16px;color:var(--nine-blue);flex:none}
 .nine-reference .nine-action span{flex:1;min-width:0;overflow-wrap:anywhere}
 .nine-reference .nine-action:hover,.nine-reference .nine-action:focus-visible{outline:2px solid var(--nine-accent);outline-offset:0}
 .nine-reference .nine-summary-line{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8px 0;border-bottom:1px solid var(--nine-line);font-size:11px;color:var(--nine-text)}
 .nine-reference .nine-summary-line:last-child{border-bottom:0}
 .nine-reference .nine-summary-line strong{text-align:right;overflow-wrap:anywhere;min-width:0}
 .nine-reference .nine-bars{display:grid;gap:14px;padding:6px 0}
 .nine-reference .nine-bar-track{height:17px;border-radius:6px;background:#a0b5c42c;overflow:hidden}
 .nine-reference .nine-bar-fill{height:100%;border-radius:6px;background:linear-gradient(90deg,#01a9d4,#0bceb7)}
 .nine-reference .nine-bar-fill.expense{background:linear-gradient(90deg,#4a74ed,#9957ee)}
 .nine-reference .nine-kanban{display:grid;grid-template-columns:repeat(5,minmax(108px,1fr));gap:6px;overflow-x:auto;align-items:start;padding-bottom:4px}
 .nine-reference .nine-kanban-col{min-width:0;border:1px solid #bdd7e5;border-radius:9px;padding:6px;background:#e8f2fb;color:#10243c}
 .nine-reference .nine-kanban-col.stage-1{background:#e2f5f5;border-color:#a7dfe1}
 .nine-reference .nine-kanban-col.stage-2{background:#eee9fb;border-color:#d4c7fb}
 .nine-reference .nine-kanban-col.stage-3{background:#fff4dd;border-color:#eed4a0}
 .nine-reference .nine-kanban-col.stage-4{background:#e1f5ea;border-color:#b2dec6}
 .nine-reference .nine-kanban-head{padding:2px 1px 6px;font-size:10px}
 .nine-reference .nine-kanban-head .nine-summary-line{color:#10243c;align-items:center;gap:4px;padding:2px 0;font-size:10px;border:0}
 .nine-reference .nine-count{padding:2px 5px;border-radius:20px;background:#fff;font-weight:700}
 .nine-reference .nine-kanban-card{display:grid;gap:5px;text-align:left;width:100%;padding:8px 6px;margin:0 0 5px;border-radius:8px;background:#f9fcff;border:1px solid #cddce9;color:#10243c;overflow-wrap:anywhere;font-size:10px;line-height:1.3}
 .nine-reference .nine-kanban-card small{font-size:10px;color:#465d76}
 .nine-reference .nine-kanban-card:hover,.nine-reference .nine-kanban-card:focus-visible{outline:2px solid #008e98}
 .nine-reference .nine-empty{display:block;padding:6px;color:#526780}
 .nine-reference .nine-plan-cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:10px 0}
 .nine-reference .nine-plan-card{display:grid;align-content:start;gap:7px;min-width:0;min-height:145px;padding:12px 8px;border-radius:11px;border:1px solid var(--nine-line);background:var(--nine-surface);color:var(--nine-text);text-align:left;overflow-wrap:anywhere;box-shadow:0 2px 4px #31546e12}
 .nine-reference .nine-plan-card.selected{border:2px solid #10baa5;background:linear-gradient(145deg,#11c5b31c,var(--nine-surface))}
 .nine-reference .nine-plan-card i{font-size:25px;color:var(--nine-blue)}
 .nine-reference .nine-plan-card strong{font-size:15px}
 .nine-reference .nine-plan-card b{font-size:clamp(12px,1.3vw,18px)}
 .nine-reference .nine-plan-select{display:block;border-radius:6px;padding:7px 5px;font-size:10px;font-weight:700;color:white;background:linear-gradient(120deg,#079b9b,#07576b);text-align:center}
 .nine-reference .nine-plan-card:focus-visible{outline:2px solid var(--nine-accent)}
 .nine-reference .nine-filterbar{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,.65fr);gap:7px;align-items:center;margin:0 0 10px}
 .nine-reference .nine-filterbar .nine-filter-status{grid-column:1/-1;color:var(--nine-muted);font-size:12px}
 .nine-reference .nine-filtered-out{display:none!important}
 .nine-reference .nine-stage-fill{height:100%;border-radius:6px;background:#098cf0}
 .nine-reference .nine-stage-fill.stage-1{background:#0da8a8}
 .nine-reference .nine-stage-fill.stage-2{background:#8456e6}
 .nine-reference .nine-stage-fill.stage-3{background:#f4ae28}
 .nine-reference .nine-stage-fill.stage-4{background:#10a86c}
 .nine-reference .nine-funnel{display:grid;gap:7px}
 .nine-reference .nine-funnel .nine-summary-line{border:0;padding:3px 0}
 .nine-reference .nine-funnel .nine-bar-track{height:9px}
 .nine-reference .nine-annual{font-weight:700;color:var(--nine-text);background:#169ade14;padding:5px 7px;border-radius:6px}
 .nine-reference .nine-plan-detail{font-size:11px;color:var(--nine-muted)}
 .nine-reference .nine-plan-cards,.nine-reference .nine-plan-card>*{min-width:0;max-width:100%;overflow-wrap:anywhere}
 .nine-reference #quotePlanPricing input,.nine-reference #quotePlanPricing select{min-width:0;max-width:100%;width:100%;box-sizing:border-box}
 .nine-reference #quotePlanPricing>[class*="col-"],.nine-reference #quoteModulesList>[class*="col-"],.nine-reference #quoteServicesList>[class*="col-"]{min-width:0;max-width:100%}
 .nine-reference #quoteLiveSummary strong{min-width:0;overflow-wrap:anywhere;text-align:right}
 html body.platform-admin:not(.admin-support-mode) #page-admin-cotizador.nine-reference .nine-workspace{width:100%;max-width:100%;box-sizing:border-box}
 html body.platform-admin:not(.admin-support-mode) #page-admin-cotizador.nine-reference .nine-workspace .row{min-width:0;max-width:100%;width:100%;margin-inline:0!important;box-sizing:border-box}
 html body.platform-admin:not(.admin-support-mode) #page-admin-cotizador.nine-reference .nine-workspace .row>*{min-width:0;max-width:100%;box-sizing:border-box}
 html body.platform-admin:not(.admin-support-mode) #page-admin-cotizador.nine-reference .nine-workspace .btn{white-space:normal;max-width:100%;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) #page-admin-cotizador.nine-reference .nine-workspace :is(label,small,p){overflow-wrap:anywhere;min-width:0}
 @container(max-width:690px){#page-admin-cotizador.nine-reference .nine-workspace :is(.row,.contract-grid){--bs-gutter-x:0!important}#page-admin-cotizador.nine-reference .nine-workspace .row>[class*="col-"]{width:100%!important;flex-basis:100%!important;padding-inline:0!important}}

 .nine-reference .nine-plan-select{margin-top:auto}
 .nine-reference .nine-plan-card{grid-template-rows:auto auto auto auto auto auto 1fr;align-content:stretch}
 @container(max-width:690px){.nine-reference .nine-filterbar{grid-template-columns:minmax(0,1fr)}.nine-reference .nine-action{min-height:44px;font-size:13px}.nine-reference .nine-panel-title{font-size:15px!important}.nine-reference .nine-plan-card{grid-template-rows:none}.nine-reference .nine-kanban-card{min-height:44px;font-size:12px}.nine-reference .nine-summary-line{font-size:12px}}

 .nine-reference .mai-columns{display:grid!important;grid-template-columns:minmax(0,1fr)!important;min-width:0}
 .nine-reference #maiAssistantPanel{display:flex;flex-direction:column;min-height:450px}
 .nine-reference #maiChat{flex:1;min-height:230px;max-height:60vh;overflow-y:auto}
 .nine-reference #maiForm{flex-wrap:wrap}
 .nine-reference #maiInput{min-width:0;flex:1 1 140px}
 .nine-reference .nine-rail .mai-kpis{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 .nine-reference #msTeamNative{min-width:0}
 .nine-reference .ms-team-workspace{min-width:0}
 .nine-reference .nine-workspace .table-responsive{max-width:100%;overflow-x:auto}
 .nine-reference .nine-workspace article.panel{border-radius:12px!important;min-width:0}
 .nine-reference .nine-workspace article.panel .panel-heading h3{font-size:14px!important}
 .nine-reference .nine-workspace .panel-heading{flex-wrap:wrap}
 .nine-reference .nine-workspace .form-control,.nine-reference .nine-workspace .form-select{max-width:100%;min-width:0}
 @container(max-width:1080px){.nine-reference .nine-workspace{grid-template-columns:minmax(0,1fr) minmax(180px,.36fr)}.nine-reference .nine-workspace>.nine-rail:first-child{grid-column:1/-1;grid-template-columns:repeat(auto-fit,minmax(200px,1fr))}.nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child{display:flex;flex-wrap:wrap;align-items:center;gap:6px}.nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child h3{width:100%;margin-bottom:3px!important}.nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child .nine-action{flex:1 1 110px;margin:0}.nine-reference .nine-hero-checks{font-size:11px}}
 @container(max-width:690px){.nine-reference .nine-workspace{grid-template-columns:minmax(0,1fr)}.nine-reference .nine-workspace>.nine-rail:first-child{grid-template-columns:minmax(0,1fr)}.nine-reference .nine-hero{grid-template-columns:minmax(0,1fr) 100px;min-height:106px;padding:12px 8px 12px 21px;gap:7px}.nine-reference .nine-hero-checks{display:none}.nine-reference .nine-hero-art{height:70px}.nine-reference .nine-glass-front{height:53px}.nine-reference .nine-glass-back{height:42px}.nine-reference .nine-glass i{font-size:27px}.nine-reference .nine-hero-copy p{font-size:11px}.nine-reference .nine-hero-heading strong{font-size:22px}.nine-reference .nine-metrics,.nine-reference .nine-native-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:6px!important}.nine-reference .nine-plan-cards{grid-template-columns:minmax(0,1fr)}.nine-reference #maiAssistantPanel{min-height:350px}.nine-reference .nine-kanban{grid-template-columns:repeat(5,minmax(135px,1fr))}}
 /* Mobile-only refinement of the approved administrator screens. */
 @container(max-width:690px){
 .nine-reference .nine-hero{grid-template-columns:minmax(0,1fr) 72px;gap:9px;padding:14px 10px 14px 20px;min-height:112px;border-radius:13px}
 .nine-reference .nine-hero-kicker{font-size:10px;line-height:1.3;letter-spacing:.035em;overflow-wrap:anywhere}
 .nine-reference .nine-hero-heading{gap:6px;align-items:center}
 .nine-reference .nine-hero-heading strong{font-size:clamp(19px,5.4vw,25px);overflow-wrap:anywhere}
 .nine-reference .nine-hero-heading i{font-size:21px;flex:none}
 .nine-reference .nine-hero-copy{min-width:0}
 .nine-reference .nine-hero-copy p{font-size:12px;line-height:1.45;overflow-wrap:anywhere}
 .nine-reference .nine-hero-art{height:64px;min-width:0}
 .nine-reference .nine-hero-art .nine-glass-front{width:76%;height:46px}
 .nine-reference .nine-hero-art .nine-glass-back{width:43%;height:36px}
 .nine-reference .nine-hero-art .nine-glass i{font-size:22px}
 .nine-reference .nine-metrics,.nine-reference .nine-native-metrics{gap:8px!important}
 .nine-reference .nine-metric,.nine-reference .nine-native-metrics>.summary-card{padding:9px!important;min-height:84px;box-sizing:border-box}
 .nine-reference .nine-metric{gap:7px}
 .nine-reference .nine-metric i{font-size:19px}
 .nine-reference .nine-metric span,.nine-reference .nine-native-metrics .summary-label{font-size:11px!important;overflow-wrap:anywhere}
 .nine-reference .nine-metric strong,.nine-reference .nine-native-metrics h2{font-size:19px!important;font-variant-numeric:tabular-nums}
 .nine-reference .nine-workspace{gap:12px;align-items:start}
 .nine-reference :is(.nine-rail,.nine-main){gap:12px}
 .nine-reference .nine-workspace>.nine-rail:first-child{grid-column:1;grid-template-columns:minmax(0,1fr)}
 .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
 .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child h3{grid-column:1/-1}
 .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child .nine-action{min-height:48px;width:100%;padding:7px;font-size:12px;gap:5px}
 .nine-reference .nine-action span{line-height:1.35}
 .nine-reference .nine-action i{font-size:15px}
 .nine-reference .nine-panel,.nine-reference .nine-workspace article.panel{border-radius:13px!important}
 .nine-reference .nine-workspace article.panel .panel-heading h3{font-size:16px!important;line-height:1.35}
 .nine-reference .nine-workspace .panel-heading p{font-size:12px!important;line-height:1.45}
 .nine-reference .nine-workspace .panel-heading{gap:8px;align-items:flex-start}
 .nine-reference .nine-workspace :is(input.form-control,select.form-select,textarea.form-control){font-size:16px!important;min-height:44px;box-sizing:border-box}
 .nine-reference .nine-workspace :is(button.btn,a.btn){min-height:44px;white-space:normal;max-width:100%;overflow-wrap:anywhere}
 .nine-reference .nine-workspace .table-responsive{overscroll-behavior-x:contain;scrollbar-width:thin}
 .nine-reference .nine-kanban{grid-template-columns:repeat(5,minmax(155px,1fr));scroll-snap-type:x proximity;overscroll-behavior-x:contain}
 .nine-reference .nine-kanban-col{scroll-snap-align:start}
 .nine-reference .nine-kanban-card{padding:10px 8px}
 .nine-reference .nine-plan-card{display:grid;grid-template-columns:30px minmax(0,1fr);gap:5px 9px;min-height:0;padding:12px;align-items:center}
 .nine-reference .nine-plan-card>i{grid-row:1/3;align-self:start;font-size:24px}
 .nine-reference .nine-plan-card>strong,.nine-reference .nine-plan-card>b{grid-column:2}
 .nine-reference .nine-plan-card>b{font-size:19px}
 .nine-reference .nine-plan-card>small,.nine-reference .nine-plan-card>.nine-plan-select{grid-column:1/-1}
 .nine-reference .nine-plan-select{min-height:40px;display:grid;place-items:center;font-size:13px}
 .nine-reference .nine-filterbar{gap:8px}
 .nine-reference #maiAssistantPanel{min-height:340px}
 .nine-reference #maiChat{min-height:200px;max-height:50dvh;overscroll-behavior-y:contain}
 .nine-reference #maiForm{display:grid!important;grid-template-columns:minmax(0,1fr) auto;gap:6px;align-items:stretch}
 .nine-reference #maiInput{width:100%;min-width:0}
 .nine-reference #maiSend{min-width:62px;padding-inline:10px}
 .nine-reference .nine-rail .mai-kpis{gap:7px}
 .nine-reference .nine-summary-line{gap:8px;line-height:1.4}
 .nine-reference .support-ticket{padding:10px;overflow-wrap:anywhere}
 }
 @container(max-width:340px){
 .nine-reference .nine-hero{grid-template-columns:minmax(0,1fr) 58px;padding-right:7px}
 .nine-reference .nine-hero-heading strong{font-size:19px}
 .nine-reference .nine-hero-heading i{font-size:18px}
 .nine-reference .nine-metric strong,.nine-reference .nine-native-metrics h2{font-size:17px!important}
 .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child .nine-action{font-size:11px;padding:6px}
 }

 /* Viewport fallback also applies inside older mobile browsers. */
 @media(max-width:767.98px){
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-action{
 min-height:48px!important;height:auto!important;box-sizing:border-box!important;flex-shrink:0!important;align-self:stretch;white-space:normal
 }
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child{
 display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;grid-auto-rows:minmax(48px,auto);align-items:stretch!important;gap:7px
 }
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-workspace>.nine-rail:first-child .nine-panel:first-child h3{grid-column:1/-1;min-height:0}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference #maiForm{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:6px!important;align-items:stretch!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference #maiInput{width:100%!important;min-width:0!important;min-height:44px!important;box-sizing:border-box!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference #maiSend{min-width:62px!important;min-height:44px!important;white-space:nowrap}
 }

 /* Stable plan cards: never distribute individual words across implicit grid columns. */
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-cards{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr))!important;gap:10px!important;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-card{display:flex!important;flex-direction:column!important;align-items:stretch!important;justify-content:flex-start!important;gap:7px!important;min-width:0!important;width:100%!important;min-height:0!important;padding:13px!important;text-align:left!important;white-space:normal!important;word-break:normal!important;overflow-wrap:normal!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-card>*{display:block;min-width:0!important;max-width:100%!important;width:auto!important;white-space:normal!important;word-break:normal!important;overflow-wrap:normal!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-card>b{font-size:clamp(16px,1.5vw,21px)!important;line-height:1.3}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-card>.nine-plan-select{display:block!important;width:100%!important;margin-top:auto!important;text-align:center!important;min-height:44px;padding:10px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-contracts.nine-reference .nine-rail .nine-panel{display:grid!important;grid-template-columns:minmax(0,1fr);gap:7px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-contracts.nine-reference .nine-rail .nine-action{display:grid!important;grid-template-columns:20px minmax(0,1fr) 16px;width:100%!important;text-align:left!important;min-height:45px!important;margin:0!important;align-items:center;gap:8px}
 @container(max-width:760px){html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-cards{grid-template-columns:minmax(0,1fr)!important}}
 @media(max-width:767.98px){html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-cards{grid-template-columns:minmax(0,1fr)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .nine-reference .nine-plan-card>b{font-size:20px!important}}
  /* MATT AI: one live summary and a balanced chat-first layout. */
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.nine-reference>.nine-hero{min-height:100px!important;border-radius:14px!important;padding:16px 20px!important;background:radial-gradient(ellipse at 92% 130%,#00b8bc 0%,transparent 56%),linear-gradient(112deg,#053543,#035563 76%,#00878e)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics{display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:10px!important;margin:0 0 12px!important;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div{display:grid!important;grid-template-columns:36px minmax(0,1fr);align-items:center;gap:10px;min-height:76px;padding:12px!important;border:1px solid var(--nine-line)!important;border-radius:12px!important;background:var(--nine-surface)!important;min-width:0;box-sizing:border-box}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div>i{display:grid;place-items:center;width:36px;height:36px;border-radius:10px;background:#d9f3f5;color:#087e86;font-size:20px;flex:none}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div:nth-child(2)>i{background:#e6edff;color:#345bb1}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div:nth-child(3)>i{background:#d9f4e7;color:#087e50}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div:nth-child(4)>i{background:#eee3fb;color:#7941b4}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-kpi-copy{display:grid;gap:4px;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-kpi-copy small{font-size:11px!important;line-height:1.35!important;font-weight:650;overflow-wrap:normal!important;color:var(--nine-muted)}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-kpi-copy strong{font-size:23px!important;line-height:1.15!important;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace{display:grid!important;grid-template-columns:minmax(0,1.55fr) minmax(270px,1fr)!important;gap:14px!important;align-items:start;min-width:0;width:100%}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail{grid-column:1/-1!important;min-width:0;grid-template-columns:minmax(0,1fr)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail>.nine-panel:first-child{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,135px),1fr))!important;gap:7px!important;padding:11px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail>.nine-panel:first-child>h3{grid-column:1/-1!important;font-size:14px!important;margin:0 0 2px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail .nine-action{display:flex!important;align-items:center;min-height:46px!important;width:100%!important;min-width:0!important;box-sizing:border-box;font-size:12px!important;margin:0!important;gap:6px;padding:8px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail .nine-action span{overflow-wrap:normal!important;word-break:normal!important;white-space:normal}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai :is(.mai-chat-column,.mai-control-column){grid-column:auto!important;gap:14px!important;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-history-card{grid-column:1/-1!important;min-width:0;margin:0!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace article.panel{margin:0!important;padding:15px!important;border:1px solid var(--nine-line)!important;border-radius:13px!important;box-shadow:0 2px 6px #183b5010!important;min-width:0;box-sizing:border-box}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace article.panel h3{font-size:16px!important;font-weight:750!important;line-height:1.35}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace .panel-heading{display:flex!important;justify-content:space-between;align-items:flex-start;gap:8px;flex-wrap:wrap;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace .panel-heading>div{flex:1 1 150px;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card .mai-kpis{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:8px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card .mai-kpis>div{min-width:0;min-height:92px;display:grid;align-content:start;gap:5px;padding:10px!important;border-radius:10px;background:var(--nine-surface)!important;border:1px solid var(--nine-line)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card .mai-kpis small{font-size:11px!important;line-height:1.35;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card .mai-kpis strong{font-size:15px!important;line-height:1.3;overflow-wrap:anywhere;word-break:normal}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card>.d-flex{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:8px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiAssistantPanel{display:flex!important;flex-direction:column;min-height:460px!important;border-color:var(--nine-line)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiChat{flex:1;min-height:260px;max-height:52dvh;overflow-y:auto;overflow-x:hidden;border-radius:12px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiForm{grid-template-columns:minmax(0,1fr) auto!important;gap:8px!important;width:100%;margin-top:auto}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiSend{padding-inline:16px!important;min-height:46px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiInput{min-height:46px!important;font-size:16px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiActions{min-width:0;max-width:100%;gap:6px!important}
 @container(max-width:760px){
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace{grid-template-columns:minmax(0,1fr)!important;gap:10px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 }
 @media(max-width:767.98px){
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.nine-reference>.nine-hero{min-height:84px!important;padding:12px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:7px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div{grid-template-columns:28px minmax(0,1fr);padding:8px!important;min-height:70px;gap:7px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-top-metrics>div>i{width:28px;height:28px;font-size:16px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-kpi-copy strong{font-size:20px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace{grid-template-columns:minmax(0,1fr)!important;gap:10px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-quick-rail>.nine-panel:first-child{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-refined-workspace article.panel{padding:12px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiAssistantPanel{min-height:340px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai #maiChat{min-height:180px;max-height:40dvh}
 }
  /* Final owner-only layout: preserve the unique business heading, remove only replaced headers. */
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading{display:flex!important;position:relative!important;isolation:isolate;align-items:center!important;min-height:102px!important;padding:18px 24px!important;margin:0 0 14px!important;border:0!important;border-radius:13px!important;background:radial-gradient(ellipse at 95% 145%,#00aeb6 0%,transparent 56%),linear-gradient(112deg,#043342,#03505b 75%,#008b8e)!important;color:#fff!important;overflow:hidden}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading:after{content:"";position:absolute;z-index:-1;top:-120%;right:-10%;width:50%;height:260%;border-radius:50%;transform:rotate(-20deg);background:linear-gradient(150deg,#008e9250,#00c7caa0 65%,#06526290);pointer-events:none}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading h1{color:#fff!important;font-size:clamp(24px,2.5vw,32px)!important;line-height:1.2!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading :is(.eyebrow,.page-subtitle){color:#e4f7fa!important;margin:4px 0!important;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading .heading-page-icon{color:#57e4df!important}
 .nine-heading-actions{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:0 0 12px;min-width:0}
 .nine-heading-actions>*{min-width:0;max-width:100%}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference>.nine-workspace{display:block!important;min-width:0;width:100%}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference .nine-workspace>.nine-rail{display:none!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference .nine-main{display:block!important;min-width:0;width:100%}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference>.nine-hero{display:flex!important;align-items:center;min-height:100px;padding:18px 24px!important;background:radial-gradient(ellipse at 89% 140%,#00bfc4 0%,transparent 57%),linear-gradient(110deg,#043342,#003e4b 66%,#00898c)!important;border:0;overflow:hidden}
 #page-admin-equipo.nine-reference .nine-hero:after{content:"";position:absolute;z-index:-1;right:-10%;top:-108%;width:49%;height:250%;border-radius:50%;transform:rotate(-19deg);background:linear-gradient(150deg,#008e9250,#00c7caa0 65%,#06526290);pointer-events:none}
 #page-admin-equipo.nine-reference .nine-hero-copy{display:grid;grid-template-columns:minmax(0,1fr);width:100%;min-width:0}
 #page-admin-equipo.nine-reference .nine-hero-heading{margin:0;gap:12px}
 #page-admin-equipo.nine-reference .nine-hero-copy p{font-size:13px;line-height:1.4}
 #page-admin-equipo.nine-reference .nine-hero-heading i{padding:10px;font-size:27px}
 #page-admin-equipo.nine-reference #msTeamNative,#page-admin-equipo.nine-reference #msTeam-content,#page-admin-equipo.nine-reference .tw-left,#page-admin-equipo.nine-reference .tw-main,#page-admin-equipo.nine-reference .tw-bottom{min-width:0;max-width:100%;width:100%;box-sizing:border-box}
 #page-admin-equipo.nine-reference #msTeamNative .tw-main{grid-template-columns:minmax(0,2.8fr) minmax(240px,1fr)!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-table-head,#page-admin-equipo.nine-reference #msTeamNative .ms-member-card{grid-template-columns:minmax(0,1.35fr) minmax(0,1.5fr) minmax(0,1.1fr) minmax(0,.8fr) minmax(0,.5fr) minmax(0,.85fr) minmax(0,1fr)!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-table-head>*,#page-admin-equipo.nine-reference #msTeamNative .ms-member-card>*{min-width:0;max-width:100%;overflow-wrap:anywhere}
 #page-admin-equipo.nine-reference #msTeamNative .tw-stat>div{min-width:0}
 #page-admin-equipo.nine-reference #msTeamNative .tw-stat small{white-space:normal;line-height:1.25}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));overflow:visible}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button{min-width:0;white-space:normal;overflow-wrap:anywhere;line-height:1.25;padding:8px 4px}
 #page-admin-equipo.nine-reference #msTeamNative .tw-create>h2{margin:-14px -14px 12px!important;padding:12px 14px!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-create form>*{min-width:0;max-width:100%}
 #page-admin-equipo.nine-reference #msTeamNative .tw-protection{margin:0!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-stat i{flex:none}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-precios.nine-reference .nine-workspace{grid-template-columns:minmax(0,1fr)!important;gap:12px;width:100%;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-precios.nine-reference .nine-workspace>.nine-rail{grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr))!important;grid-column:1/-1}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-precios.nine-reference #priceCatalogForm{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:12px;width:100%;min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-precios.nine-reference #priceCatalogForm>.panel{min-width:0;max-width:100%;grid-column:1/-1;margin:0!important}
 #page-admin-precios.nine-reference #priceCatalogForm .table-responsive{width:100%;max-width:100%;overflow-x:auto;min-width:0}
 #page-admin-precios.nine-reference #priceCatalogForm table{width:100%;min-width:0}
 #page-admin-precios.nine-reference #priceCatalogForm td{vertical-align:middle;overflow-wrap:anywhere}
 #page-admin-precios.nine-reference #priceCatalogForm :is(input,select){width:100%;box-sizing:border-box;max-width:100%}
 @container(max-width:1040px){#page-admin-equipo.nine-reference #msTeamNative .tw-main{grid-template-columns:minmax(0,1fr)!important}}
 @container(max-width:760px){
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button:last-child{grid-column:1/-1}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button{min-height:44px}
 #page-admin-equipo.nine-reference #msTeamNative .ms-member-card{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-table-head{display:none!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-create>h2{margin:-11px -11px 12px!important}
 #page-admin-equipo.nine-reference #msTeamNative .ms-team-filters{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 #page-admin-equipo.nine-reference #msTeamNative .ms-team-filters>input,#page-admin-equipo.nine-reference #msTeamNative .ms-team-filters>button{grid-column:1/-1}
 #page-admin-equipo.nine-reference #msTeamNative .tw-stat i{font-size:20px;padding:6px}
 #page-admin-equipo.nine-reference #msTeamNative .tw-stat{min-height:80px}
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]){display:block!important}
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]) thead{display:none!important}
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]) tbody{display:grid!important;grid-template-columns:minmax(0,1fr);gap:10px;width:100%}
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]) tr{display:grid!important;grid-template-columns:minmax(0,1fr);gap:5px;border:1px solid var(--nine-line);border-radius:9px;padding:8px;min-width:0}
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]) td{display:grid!important;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px;align-items:center;width:100%;min-width:0;box-sizing:border-box;padding:6px!important;white-space:normal!important}
 #page-admin-precios.nine-reference #priceCatalogForm td[data-price-label]:before{content:attr(data-price-label);font-size:12px;font-weight:700;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-precios.nine-reference #priceCatalogForm table :is(input,select){min-width:0!important;min-height:44px;font-size:16px!important}
 }
 @container(max-width:420px){
 #page-admin-precios.nine-reference #priceCatalogForm table:has(td[data-price-label]) td{grid-template-columns:minmax(0,1fr)!important;gap:4px}
 #page-admin-equipo.nine-reference #msTeamNative .ms-member-card{grid-template-columns:minmax(0,1fr)!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button{overflow-wrap:normal;hyphens:auto}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai .mai-budget-card .mai-kpis{grid-template-columns:minmax(0,1fr)!important}
 }
 @media(max-width:767px){
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-panaderias>.page-heading{padding:14px!important;min-height:90px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference>.nine-hero{padding:14px!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-main,#page-admin-equipo.nine-reference #msTeamNative .tw-bottom{grid-template-columns:minmax(0,1fr)!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}
 #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button:last-child{grid-column:1/-1}
 #page-admin-equipo.nine-reference #msTeamNative .ms-member-card{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 #page-admin-equipo.nine-reference #msTeamNative .tw-table-head{display:none!important}
 }
 @container(max-width:420px){
 #page-admin-equipo.nine-reference #msTeamNative .ms-member-card{grid-template-columns:minmax(0,1fr)!important}
 }


 html body.platform-admin:not(.admin-support-mode) #sidebar .nav-menu #releaseNotesNav{display:none!important}
 #page-admin-version-published .ms-cloud-tabs.ms-with-news{grid-template-columns:repeat(5,minmax(0,1fr))}
 #msCloudNews .ms-news-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
 #msCloudNews .ms-news-heading h2{font-size:19px;font-weight:750;margin:0}
 #msCloudNews>h3{font-size:16px;margin:17px 0 10px}
 #msCloudNews .ms-news-editor{border:1px solid var(--m8-line);border-radius:10px;background:var(--m8-card)}
 #msCloudNews .ms-news-editor>summary{padding:12px 14px;cursor:pointer;background:var(--m8-soft);border-radius:10px;min-height:44px}
 #msCloudNews #releaseAdminComposer{margin:0!important;border:0!important;box-shadow:none!important}
 #msCloudNews #releaseNotesList{overflow-wrap:anywhere}
 @container(max-width:850px){
  #page-admin-version-published .ms-cloud-tabs.ms-with-news{grid-template-columns:repeat(2,minmax(0,1fr))}
  #page-admin-version-published .ms-cloud-tabs.ms-with-news [aria-controls="msCloudNews"]{grid-column:1/-1}
  #msCloudNews .ms-news-heading .btn{min-height:42px;white-space:normal}
  #msCloudNews #releaseNoteForm :is(input:not([type=checkbox]),select,textarea){font-size:16px}
 }
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative{--tw-surface:var(--m8-card);--tw-line:var(--m8-line);--tw-text:var(--m8-ink);--tw-accent:var(--m8-accent);--team-soft:var(--m8-soft)}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative #msTeam-title{display:none!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-main{display:block!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .team-fold{margin:10px 0;border-radius:12px;border:1px solid var(--m8-line);background:var(--m8-card);min-width:0}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .team-fold>summary{padding:12px 15px;cursor:pointer;font-weight:700;color:var(--m8-accent);border-radius:11px;background:var(--m8-soft)}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .team-fold>.tw-bottom{padding:10px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .team-invite>summary,html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative button.primary:not(:disabled),html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-avatar{background:var(--m8-primary)!important;color:white!important;border-color:var(--m8-primary)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-tabs button.primary:not(:disabled){box-shadow:inset 0 -3px var(--m8-gold)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-create>h2{display:none!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-stat.cyan,html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference #msTeamNative .tw-stat.cyan i{background:var(--m8-soft)!important;color:var(--m8-accent)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference .nine-hero-heading i{background:#ffffff18!important;color:var(--m8-gold)!important}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiActions .mai-prompts{width:100%;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:8px}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiActions .mai-prompts>div{border:1px solid var(--m8-line,#8883b955);border-radius:11px;padding:8px;display:grid;gap:5px;align-content:start}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiActions .mai-prompts strong{font-size:13px;padding:3px 6px;color:var(--m8-accent,inherit)}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiActions .mai-prompts button{background:var(--m8-soft,#8875ec1c)!important;color:var(--m8-accent,inherit)!important;border:0!important;white-space:normal;text-align:left;padding:8px 10px!important}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiActions .mai-prompts button:hover{background:#4937ab!important;color:white!important}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiSend,html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiChat .matt-ai-message.user{background:#4937ab!important;color:white!important;border-color:#4937ab!important}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) #maiChat .matt-ai-message.assistant{border-inline-start:3px solid #9986ec!important;background:var(--m8-soft,#8875ec1c)!important;color:var(--m8-ink,inherit)!important}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) .mai-extra{width:100%;padding:6px 0}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) .mai-extra summary{cursor:pointer;font-weight:600;padding:7px}
 html body.platform-admin:not(.admin-support-mode) :is(#page-admin-matt-ai.ms-area,#maiAdminChatDialog) .mai-copy{display:block;font-size:12px;margin-top:7px;border:1px solid currentColor;border-radius:8px;padding:5px 9px;background:transparent;color:inherit}
 /* Propuesta 8. Scope the palette to platform management, leaving business support and client pages alone. */
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],.page-view[id^="page-admin-"],#page-admin-tecnico){
  --m8-banner:linear-gradient(115deg,#191738,#49468e);--m8-gold:#ffcf49;--m8-primary:#4b38ac;--m8-accent:#5135bd;--m8-soft:#f2efff;--m8-line:#dbdced;--m8-card:#fff;--m8-ink:#181638;--m8-muted:#54546f;
  --ms-adm-teal:var(--m8-accent);--ms-adm-accent:var(--m8-accent);--ms-adm-line:var(--m8-line);--ms-adm-subtle:var(--m8-soft);--ms-adm-surface:var(--m8-card);--ms-adm-ink:var(--m8-ink);--ms-adm-muted:var(--m8-muted);
  --nine-accent:var(--m8-accent);--nine-blue:var(--m8-accent);--nine-line:var(--m8-line);--nine-text:var(--m8-ink);--nine-muted:var(--m8-muted);--nine-surface:var(--m8-card);
  --ms-ui-accent-soft:var(--m8-soft);--ms-ui-accent-ink:var(--m8-accent);--ms-ui-accent:var(--m8-primary);
 }
 html[data-mattsystem-theme=dark] body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],.page-view[id^="page-admin-"],#page-admin-tecnico){
  --m8-accent:#c6b9ff;--m8-soft:#292745;--m8-card:#161e33;--m8-line:#414461;--m8-ink:#f6f5ff;--m8-muted:#c4c4da
 }
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],.page-view[id^="page-admin-"],#page-admin-tecnico).page-view>:is(.nine-hero,.admin-welcome,.page-heading,.ms-home-hero),
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-control .cc-shell>.cc-heading{
  background:var(--m8-banner)!important;color:white!important;border:0!important;border-radius:12px!important;position:relative;box-shadow:none!important;padding:17px 20px 17px 29px!important
 }
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view>:is(.nine-hero,.admin-welcome,.page-heading,.ms-home-hero):before,
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-control .cc-shell>.cc-heading:before{
  content:'';position:absolute;left:12px!important;top:16px!important;bottom:16px!important;height:auto!important;width:4px!important;border-radius:4px;background:var(--m8-gold)!important;box-shadow:none!important;transform:none!important;pointer-events:none
 }
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view>:is(.nine-hero,.admin-welcome,.page-heading) :is(h1,.nine-hero-heading,strong,.page-subtitle,.nine-hero-copy p){color:white!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view>:is(.nine-hero,.admin-welcome,.page-heading) :is(.eyebrow,.admin-welcome-kicker,.nine-hero-kicker,.heading-page-icon,.nine-hero-heading i,.nine-hero-checks i){color:var(--m8-gold)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference .nine-hero-checks{border-color:#ffffff55}
 html body.platform-admin:not(.admin-support-mode) .page-content .page-view.nine-reference .nine-hero-art{filter:hue-rotate(77deg)}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-equipo.nine-reference .nine-hero:after{background:linear-gradient(130deg,#ffffff02,#b4a0ff36)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view :is(.btn-bakery,.cc-primary){background:var(--m8-primary)!important;color:#fff!important;border-color:var(--m8-primary)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view :is(.btn-outline-bakery,.nine-action){background:var(--m8-card)!important;color:var(--m8-accent)!important;border-color:var(--m8-line)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view :is(.btn-outline-bakery,.nine-action):hover{background:var(--m8-soft)!important;border-color:var(--m8-accent)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view :is(.nine-action,.nine-panel-title) i{color:var(--m8-accent)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content :is(.page-view[data-admin-reference],#page-admin-panaderias,.page-view[id^="page-admin-"]).page-view>:is(.nine-hero,.admin-welcome,.page-heading,.ms-home-hero) :is(.btn-outline-bakery,.btn-bakery,.mai-status-link){background:#ffffff16!important;border:1px solid #ffffff65!important;color:white!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-control{--cc-teal:var(--m8-accent);--cc-line:var(--m8-line);--cc-card:var(--m8-card);--cc-soft:var(--m8-soft);--cc-ink:var(--m8-ink);--cc-muted:var(--m8-muted);--cc-bg:transparent}
 /* The second banner contains only a repetition of the title, illustration and descriptive list. */
 body.platform-admin:not(.admin-support-mode) #page-admin-control .cc-shell>.cc-hero{display:none!important}
 body.platform-admin:not(.admin-support-mode) #page-admin-control .cc-shell{padding:0}
 body.platform-admin:not(.admin-support-mode) #page-admin-control .cc-heading :is(h1,p){color:#fff!important}
 body.platform-admin:not(.admin-support-mode) #page-admin-control #cc-refresh{background:#ffffff16;border:1px solid #ffffff65;color:white;min-height:42px}
 body.platform-admin:not(.admin-support-mode) #page-admin-control #cc-online:not([data-cc-tone]){background:var(--m8-card);color:var(--m8-ink)}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area>.nine-hero{display:flex!important;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;min-height:0!important}
 #page-admin-matt-ai.ms-area .nine-hero-copy{flex:1 1 250px}
 #page-admin-matt-ai.ms-area .mai-status-link{width:100%;display:flex;align-items:center;text-align:left;gap:9px;border-radius:8px;padding:8px 10px;font-size:13px;line-height:1.4;min-height:40px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area .mai-refined-workspace,
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area .mai-live>.mai-columns{display:block!important;min-width:0;width:100%}
 #page-admin-matt-ai.ms-area .mai-area:not(.ms-area-away){display:grid;gap:12px;align-items:start;grid-template-columns:minmax(0,1fr)}
 #page-admin-matt-ai.ms-area .mai-live:not(.ms-area-away){grid-template-columns:minmax(0,1.8fr) minmax(235px,1fr)}
 #page-admin-matt-ai.ms-area .mai-settings .mai-kpis{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))!important;gap:10px}
 #page-admin-matt-ai.ms-area #maiBudget{accent-color:var(--m8-primary)}
 #page-admin-matt-ai.ms-area #maiChat{background:var(--m8-soft)!important;border:1px solid var(--m8-line);padding:12px;overflow-wrap:anywhere}
 html body.platform-admin:not(.admin-support-mode) #page-admin-matt-ai.ms-area #maiChat .matt-ai-message.user{background:var(--m8-primary)!important;color:white!important}
 #page-admin-matt-ai.ms-area #maiInput{min-width:0!important;width:100%}
 #page-admin-matt-ai.ms-area #maiLinks{display:grid!important;grid-template-columns:minmax(0,1fr);gap:6px}
 #page-admin-matt-ai.ms-area #maiLinks button{text-align:left;white-space:normal}
 #page-admin-matt-ai.ms-area .mai-top-metrics>div>i{color:var(--m8-accent)!important;background:var(--m8-soft)!important}
 @container(max-width:760px){
  #page-admin-matt-ai.ms-area .mai-live:not(.ms-area-away){grid-template-columns:minmax(0,1fr)}
  #page-admin-matt-ai.ms-area .mai-area .panel-heading{flex-wrap:wrap}
  #page-admin-matt-ai.ms-area :is(#maiMode,#maiFilter){font-size:16px!important;min-width:0}
  #page-admin-matt-ai.ms-area #maiAssistantPanel #maiForm{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important}
  #page-admin-matt-ai.ms-area #maiAssistantPanel #maiSend{width:auto!important}
  #page-admin-matt-ai.ms-area #maiAssistantPanel #maiChat{max-height:42dvh;min-height:170px}
  #page-admin-control .cc-heading #cc-online{flex:1 1 130px;overflow-wrap:anywhere}
 }

 html body.platform-admin:not(.admin-support-mode) .page-content .page-view[data-admin-reference]:is(.active,.nine-reference)>:is(.page-heading,.admin-welcome,.nine-hero):after{background:linear-gradient(135deg,#8776da00,#b2a5ff36)!important;pointer-events:none}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias.page-view[data-admin-reference].active>.page-heading{background:var(--m8-banner)!important;padding:17px 20px 17px 29px!important;border-radius:12px!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias.page-view[data-admin-reference].active>.page-heading:before{display:block!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias.page-view[data-admin-reference].active>.page-heading :is(h1,.page-subtitle){color:white!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias[data-admin-reference] #licenseCreateSubmit{background:var(--m8-primary)!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area .mai-top-metrics>div{border-color:var(--m8-line)!important;background:var(--m8-card)!important}
 #page-admin-matt-ai.ms-area .mai-settings .mai-top-metrics{margin:0!important}
 #page-admin-matt-ai.ms-area .nine-hero .mai-status-link{width:auto;min-height:36px;margin-top:7px;font-size:12px;padding:6px 10px}
 #page-admin-matt-ai.ms-area .nine-hero .nine-heading-actions{margin:0}
 @container(max-width:600px){
  html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area>.nine-hero{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:6px!important;padding:13px 12px 13px 24px!important}
  #page-admin-matt-ai.ms-area .nine-hero-copy{display:contents}
  #page-admin-matt-ai.ms-area .nine-hero .nine-hero-copy :is(p,.nine-hero-kicker){display:none!important}
  #page-admin-matt-ai.ms-area .nine-hero .mai-status-link{grid-column:1/-1;grid-row:2}
  #page-admin-matt-ai.ms-area .nine-heading-actions{grid-row:1;grid-column:2}
  html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-matt-ai.ms-area .mai-settings .mai-top-metrics{grid-template-columns:repeat(2,minmax(0,1fr))!important}
 }
 `;
 function init(){
   if(!$('ms-nine-approved-layout')){const s=node('style');s.id='ms-nine-approved-layout';s.textContent=css;document.head.append(s);}
   function sync(ev){
    if(!owner())return;
    const id=ev?.detail?.page||window.location?.hash?.slice(1);
    // Preserve bookmarks and notification links without fetching the list twice.
    if(id==='novedades'&&ownPage('novedades')?.classList.contains('active')){
     const cloudLink=$('adminVersionPublishedNav'),news=$('releaseNotesNav');
     if(cloudLink&&!cloudLink.hidden&&news&&!news.hidden&&news.getAttribute('aria-hidden')!=='true'){
      mount('admin-version-published');
      if(openCloudNotes)queueMicrotask(()=>{
       if(!owner()||!ownPage('novedades')?.classList.contains('active'))return;
       cloudLink.click();
       if(ownPage('admin-version-published')?.classList.contains('active'))openCloudNotes(true);
      });
     }
    }
    if(id==='admin-notificaciones'||ownPage('admin-notificaciones')?.classList.contains('active'))organizeNotices();
    if(specs[id])mount(id);
    const active=document.querySelector('.page-view.active[data-page]');
    if(active&&specs[active.dataset.page])mount(active.dataset.page);
   }
   window.addEventListener('panaderia:authenticated',sync);
   window.addEventListener('panaderia:pagenavigate',sync);
   window.addEventListener('hashchange',sync);
   Promise.resolve(window.PanaderiaAuthReady).then(()=>sync()).catch(()=>{});
   sync();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

/* License configuration: keep the optional service and its price inside the responsive grid. */
(()=>{
 'use strict';
 const id='ms-license-configuration-layout';
 if(document.getElementById(id))return;
 const style=document.createElement('style');
 style.id=id;
 style.textContent=`
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields>div:has(>#licenseConfigurationPrice){grid-column:1/-1!important;min-width:0!important;max-width:100%!important;width:100%!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields>#licenseConfigurationTierWrap{grid-column:1/-1!important;min-width:0!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields>#licenseConfigurationTierWrap[hidden]{display:none!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option:has(#licenseIncludeConfiguration){display:grid!important;grid-template-columns:22px minmax(0,1fr);align-items:center!important;gap:12px!important;min-height:56px!important;height:auto!important;width:100%!important;max-width:100%!important;padding:12px!important;margin:0!important;cursor:pointer;overflow:visible!important}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option #licenseIncludeConfiguration{position:static!important;float:none!important;width:20px!important;height:20px!important;min-width:20px!important;margin:0!important;border:1px solid #8799a9;border-radius:5px;cursor:pointer}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option #licenseIncludeConfiguration:checked{background-color:#285274;border-color:#285274}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option:focus-within{outline:2px solid #39708f;outline-offset:2px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option>span{min-width:0!important;overflow-wrap:break-word}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option strong{font-size:13px!important;line-height:1.4}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields .license-configuration-option small{display:block!important;font-size:12px!important;line-height:1.4;margin-top:3px}
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields #licenseConfigurationPrice{display:block!important;margin:6px 0 0!important;min-height:0!important;font-size:12px!important;line-height:1.4;overflow-wrap:anywhere}
 @container(min-width:830px){
 html body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias #licenseCreateForm .ms-lic-primary-fields>div:has(>#licenseConfigurationPrice){grid-column:span 2!important}
 }
 `;
 document.head.append(style);
})();

/* Propuesta 8. Reuse the authenticated shell and the existing permission-filtered controls. */
(()=>{
 const id=x=>document.getElementById(x);
 const home=id('page-admin-inicio'),panel=id('accountMenuPanel'),nav=document.querySelector('.nav-menu');
 if(!home||!panel||!nav||!id('msOwnerToolbar'))return;
 const css=document.createElement('style');
 css.textContent=`
 html body.platform-admin:not(.admin-support-mode) #sidebar.sidebar{background:linear-gradient(150deg,#141339,#0e0d2c)!important}
 body.platform-admin:not(.admin-support-mode) #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle,.nav-link i,.admin-nav-group__toggle i){color:#eeeefe!important}
 body.platform-admin:not(.admin-support-mode) #sidebar .nav-menu .nav-link:is(.active,:hover,:focus-visible){background:#48447d!important;box-shadow:inset 4px 0 #ffcd43!important;color:white!important}
 body.platform-admin:not(.admin-support-mode) #sidebar .admin-nav-group__toggle{color:#d3caff!important;letter-spacing:.09em}
 body.platform-admin:not(.admin-support-mode) #sidebar .nav-link{font-size:13px!important;border-radius:7px!important}
 html:not([data-mattsystem-theme="dark"]) body.platform-admin:not(.admin-support-mode) .main-content{background:#f6f7fb!important}
 html:not([data-mattsystem-theme="dark"]) body.platform-admin:not(.admin-support-mode) #page-admin-inicio{--home-ink:#141333;--home-panel:#fff;--home-muted:#60617a;--home-line:#dcdded;--home-accent:#5134cf;--home-row:#f5f4ff;--home-shadow:0 3px 9px #14104408}
 body.platform-admin #page-admin-inicio .ms-home-hero{background:linear-gradient(112deg,#191738,#49468e)!important;border:0!important;border-radius:12px}
 body.platform-admin #page-admin-inicio .ms-home-hero:before{background:#ffcd43!important}
 body.platform-admin #page-admin-inicio .ms-home-hero:after{content:"M";background:none!important;transform:none;top:-25px;right:3%;width:auto;height:auto;font:bold 156px Arial;color:#ffffff14}
 body.platform-admin #page-admin-inicio .ms-home-kicker{color:#ffda52!important}
 body.platform-admin #page-admin-inicio .ms-home-hero-side .btn{color:white!important;background:#ffffff15!important;border-color:#ffffff70!important}
 body.platform-admin #page-admin-inicio .ms-home-hero-side .btn:hover{background:#ffffff32!important}
 body.platform-admin #page-admin-inicio .ms-home-kpi{background:var(--home-panel)!important;border-color:var(--home-line)!important;min-height:0;padding:14px;gap:10px}
 html:not([data-mattsystem-theme="dark"]) body.platform-admin #page-admin-inicio .ms-home-kpi:is(:first-child,:last-child){--kpi:#5134cf;--kpi-bg:#efebff}
 body.platform-admin #page-admin-inicio .ms-home-panel{border-radius:12px!important;border-color:var(--home-line)!important}
 #msEightQuick:not(:empty){display:grid;grid-template-columns:repeat(6,minmax(0,1fr));margin:0 0 14px;gap:6px;background:var(--home-panel);border:1px solid var(--home-line);padding:10px;border-radius:12px;box-shadow:var(--home-shadow)}
 #msEightQuick button{display:grid;justify-items:center;gap:5px;padding:9px 2px;border:0;border-radius:8px;background:transparent;font:inherit;font-size:13px;font-weight:650;color:var(--home-ink);min-width:0}
 #msEightQuick i{font-size:21px;color:var(--home-accent)}
 #msEightQuick button:is(:hover,:focus-visible){background:var(--home-row)}
 @media(max-width:760px){#msEightQuick:not(:empty){grid-template-columns:repeat(3,minmax(0,1fr));padding:6px}#msEightQuick button{font-size:12px}body.platform-admin #page-admin-inicio .ms-home-kpi{padding:10px;gap:6px;flex-wrap:wrap}}
 body:not(.platform-admin) .ms-eight-owner,body.admin-support-mode .ms-eight-owner{display:none!important}
 body.platform-admin:not(.admin-support-mode) #accountMenuToggle .avatar{background:#332968!important;color:white!important;border:1px solid #ffcd43}
@media(max-width:800px){
 #page-admin-usuarios #platformUsersPanel :is(.table-responsive,table,#usersTableBody){display:block!important;width:100%!important;min-width:0!important;max-width:100%!important;overflow:visible!important;border:0!important}
 #page-admin-usuarios #platformUsersPanel table thead{position:absolute!important;width:1px!important;height:1px!important;clip-path:inset(50%);overflow:hidden!important}
 #page-admin-usuarios #platformUsersPanel #usersTableBody tr{display:grid!important;grid-template-columns:minmax(0,1fr) auto;gap:5px 8px;align-items:center;padding:13px;margin:10px 0;border:1px solid #9287bb52;border-radius:12px}
 #page-admin-usuarios #platformUsersPanel #usersTableBody tr td{grid-column:1/-1;display:block!important;width:auto!important;min-width:0!important;max-width:100%!important;padding:0!important;border:0!important;white-space:normal!important;overflow-wrap:anywhere;background:transparent!important;box-shadow:none!important}
 #page-admin-usuarios #platformUsersPanel #usersTableBody td:nth-child(3){grid-column:1;line-height:1.4;font-weight:600}
 #page-admin-usuarios #platformUsersPanel #usersTableBody td:nth-child(4){grid-column:2}
 #page-admin-usuarios #usersTableBody td .status-pill{max-width:none!important;width:auto!important;white-space:nowrap!important;word-break:normal!important;overflow-wrap:normal!important}
 #page-admin-usuarios #platformUsersPanel #usersTableBody .table-actions{display:flex!important;flex-wrap:wrap!important;justify-content:flex-start!important;gap:6px!important;width:100%!important;margin-top:5px}
 #page-admin-usuarios #platformUsersPanel #usersTableBody .table-actions button{min-height:42px;min-width:42px;max-width:100%!important;width:auto!important;white-space:normal!important;overflow-wrap:normal!important;word-break:normal!important}
 #page-admin-usuarios #platformUsersPanel #usersTableBody button[data-user-access]{flex:1 0 100%;color:inherit;border:1px solid #8879ce;border-radius:8px}
}
@media(max-width:400px){#page-admin-usuarios #platformUsersPanel #usersTableBody tr{grid-template-columns:minmax(0,1fr)}#page-admin-usuarios #platformUsersPanel #usersTableBody td:nth-child(4){grid-column:1}}
 body[data-c8-owner] #sidebar .nav-menu.client-fold-mode{align-content:start!important;grid-template-columns:minmax(0,1fr)!important}
 body[data-c8-owner] #sidebar .nav-menu.client-fold-mode>.client-nav-section{order:-1;margin:0!important;padding:0!important;gap:0!important}
 body[data-c8-owner] #sidebar .nav-menu.client-fold-mode .client-nav-heading,body[data-c8-owner] #sidebar .client-fold-mode #businessToolsNav.ms-eight-direct,body[data-c8-owner] #sidebar .client-fold-mode .client-folds [hidden]{display:none!important}
 body[data-c8-owner] #sidebar .client-fold-mode>.client-nav-section:not(:has([data-page-link="dashboard"],#businessToolsNav:not(.ms-eight-direct):not([hidden]))){display:none!important}
 body[data-c8-owner] #sidebar .client-folds{display:grid;grid-template-columns:minmax(0,1fr);gap:5px;min-width:0;margin:4px 0 12px}
 body[data-c8-owner] #sidebar .client-direct-links{display:grid;grid-template-columns:minmax(0,1fr);gap:4px;padding-bottom:9px;border-bottom:1px solid #ffffff2b}
 body[data-c8-owner] #sidebar .client-folds section{min-width:0}
 body[data-c8-owner] #sidebar .client-fold-toggle{background:transparent;color:#f0efff;display:grid;grid-template-columns:20px minmax(0,1fr) 13px;align-items:center;min-height:46px;border:0;border-radius:10px;gap:9px;padding:10px;width:100%;font:inherit;font-size:13px;font-weight:650;line-height:1.35;text-align:left;cursor:pointer}
 body[data-c8-owner] #sidebar .client-fold-toggle i{font-size:17px;color:#c0b6ff;text-align:center}
 body[data-c8-owner] #sidebar .client-fold-toggle i:last-child{font-size:12px}
 body[data-c8-owner] #sidebar .client-fold-toggle:is(:hover,:focus-visible,.has-selection,[aria-expanded=true]){background:#393166;color:white}
 body[data-c8-owner] #sidebar .client-fold-toggle:focus-visible{outline:2px solid #ffce53;outline-offset:1px}
 body[data-c8-owner] #sidebar .client-fold-toggle[aria-expanded=true] i:last-child{transform:rotate(180deg)}
 body[data-c8-owner] #sidebar .client-fold-toggle:is(.has-selection,[aria-expanded=true]) i:first-child{color:#ffce53}
 body[data-c8-owner] #sidebar .client-fold-list{display:grid;gap:2px;margin:5px 0 5px 9px;padding-left:5px;border-left:1px solid #5c5488;min-width:0;grid-template-columns:minmax(0,1fr)}
 html body[data-c8-owner][data-ms-client-session]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .client-fold-list .nav-link:not([hidden]){padding:9px 7px!important;font-size:12px!important;min-height:44px!important;gap:7px!important;overflow-wrap:anywhere;white-space:normal!important}
 html body[data-c8-owner] #sidebar .client-fold-list .nav-link span:not(.nav-count){min-width:0;overflow-wrap:anywhere}
 #businessToolsNav.ms-eight-direct:not([hidden]){display:none!important}
 .ms-eight-settings{width:min(92vw,370px);padding:22px;border:1px solid #aaa9cc;border-radius:15px;color:var(--bs-body-color);background:var(--bs-body-bg)}
 .ms-eight-settings::backdrop{background:#10103566}.ms-eight-settings select{margin:8px 0 20px}
 .ms-eight-settings h2{font-size:20px;margin-bottom:18px}
 body #sidebar .nav-menu button.ms-eight-module{display:flex;align-items:center;gap:9px;padding:8px 9px;width:100%;text-align:left;border:0;background:transparent;white-space:normal;font-size:12px;font-weight:600;color:inherit}
 body #sidebar .nav-menu button.ms-eight-module:hover{background:#8882ba33}
 `;
 document.head.append(css);
 const owner=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true&&!document.body.classList.contains('admin-support-mode');
 const button=(label,icon,cls,run)=>{
  const b=document.createElement('button'),i=document.createElement('i'),s=document.createElement('span');
  b.type='button';b.className=cls;i.className='bi '+icon;i.setAttribute('aria-hidden','true');s.textContent=label;b.append(i,s);b.addEventListener('click',run);return b;
 };
 const quick=document.createElement('div');quick.id='msEightQuick';quick.setAttribute('role','group');quick.setAttribute('aria-label','Accesos rápidos');
 home.querySelector('.ms-home-panels')?.before(quick);
 const shortcuts=[['adminMattAiNav','MATT AI','bi-stars'],['adminBusinessesNav','Negocios','bi-shop-window'],['adminLicensesNav','Suscripciones','bi-credit-card'],['msPlatformTeamNav','Equipo','bi-people'],['adminQuoteNav','Cotizador','bi-calculator'],['adminSupportSettingsNav','Soporte','bi-headset']];
 const available=a=>a&&!a.hidden&&a.getAttribute('aria-disabled')!=='true'&&a.getAttribute('aria-hidden')!=='true';
 const custom=button('Personalizar interfaz','bi-sliders','account-action ms-eight-owner',()=>{
   if(!owner())return;
   if(!panel.hidden)id('accountMenuToggle').click();
   id('msOwnerCustomize')?.click();
 });
 const accountSettings=id('msAccountSettingsBody');
 if(accountSettings)accountSettings.append(custom);else id('accountDevicesButton')?.after(custom);
 const prefs=button('Configuración','bi-gear','account-action ms-eight-owner',()=>{
   if(!owner())return;
   const field=panel.querySelector('[data-mattsystem-appearance]');
   if(!field)return;
   const dialog=document.createElement('dialog'),title=document.createElement('h2'),appearance=field.cloneNode(true);
   dialog.className='ms-eight-settings';dialog.setAttribute('aria-label','Configuración');
   title.textContent='Configuración';appearance.value=field.value;appearance.className='form-select';
   dialog.append(title,document.createTextNode('Apariencia del sistema'),appearance,
     button('Listo','bi-check2','btn btn-primary',()=>dialog.close()));
   dialog.addEventListener('close',()=>dialog.remove(),{once:true});
   if(!panel.hidden)id('accountMenuToggle').click();
   document.body.append(dialog);dialog.showModal();
 });
 if(!accountSettings)id('accountProfileButton')?.after(prefs);
 const labels=[['accountPasswordButton','Seguridad y contraseña'],['accountDevicesButton','Dispositivos y sesiones']].map(([k,v])=>{const el=id(k)?.querySelector('span');return [el,v,el?.textContent]});
 const fold=id('msOwnerSidebar')?.querySelector('i');if(fold)fold.className='bi bi-list';
 function refresh(){
  const admin=owner();if(!admin)document.querySelector('dialog.ms-eight-settings[open]')?.close();
  for(const [el,v,original] of labels)if(el&&el.textContent!==(admin?v:original))el.textContent=admin?v:original;
  custom.hidden=prefs.hidden=!admin;
  const homePrefs=window.MattsystemAdminExperience?.homePreferences?.()||{};
  const list=admin?shortcuts.filter(([key])=>available(id(key))&&homePrefs['quick:'+key]!==false):[];
  const signature=list.map(x=>x[0]).join(',');
  if(quick.dataset.links!==signature){
    quick.dataset.links=signature;
    quick.replaceChildren(...list.map(([key,label,icon])=>{
      const control=button(label,icon,'',()=>{if(owner()&&available(id(key)))id(key).click()});
      control.dataset.msOwnerShortcut=key;
      return control;
    }));
  }
 }
 const grid=id('licensedModulesGrid'),entry=id('businessToolsNav');
 if(grid&&entry){
  const cards=()=>Array.from(grid.querySelectorAll('button.licensed-module-card[data-module-key]:not(:disabled)'));
  const permitted=()=>window.PanaderiaAuth?.user&&!owner()&&available(entry);
  const specs=[
   ['', '', ['pedidos','carta','cocina','repartos','movimientos','movements','productos','products','catalogo']],
   ['Ventas y clientes','bi-bag-check',['sales','delivery','customers']],
   ['Finanzas e informes','bi-wallet2',['cash','notas','invoices','receivables','reports']],
   ['Inventario y compras','bi-box-seam',['inventory','suppliers','purchases','recipes','production']],
   ['Equipo y sucursales','bi-people',['empleados','employees','users','branches']],
   ['Configuración y ayuda','bi-person-circle',['notificaciones','info','configuracion','guia-uso','contacto-soporte','novedades']]
  ];
  const bank=new Map(),origins=new Map(),folds=[],wrap=document.createElement('div');
  wrap.className='client-folds';
  let expanded=-1,lastActive='',chosen='',actor=null;
  const grouped=()=>document.body.hasAttribute('data-c8-owner')&&!document.body.hasAttribute('data-ms-owner-work-mode')&&window.PanaderiaAuth?.user?.role==='admin'&&!owner();
  function expand(next){
   expanded=next;
   folds.forEach(({head,list},i)=>{
    if(!head)return;
    const open=i===next;
    head.setAttribute('aria-expanded',String(open));
    list.hidden=!open;
   });
  }
  specs.forEach(([title,symbol],i)=>{
   const group=document.createElement('section'),list=document.createElement('div');
   if(!title){
    list.className='client-direct-links';group.append(list);wrap.append(group);
    folds.push({group,head:null,list});return;
   }
   const head=button(title,symbol,'client-fold-toggle',()=>expand(expanded===i?-1:i));
   const arrow=document.createElement('i');arrow.className='bi bi-chevron-down';arrow.setAttribute('aria-hidden','true');
   list.id='msClientLinks'+i;list.className='client-fold-list';list.hidden=true;
   head.append(arrow);head.setAttribute('aria-controls',list.id);head.setAttribute('aria-expanded','false');
   group.append(head,list);wrap.append(group);folds.push({group,head,list});
  });
  function resetFolds(){
   for(const [link,marker] of origins){
    if(marker.parentNode)marker.replaceWith(link);
   }
   origins.clear();wrap.remove();nav.classList.remove('client-fold-mode');
   expand(-1);lastActive='';chosen='';
  }
  function arrangeFolds(){
   if(!grouped()){
    if(wrap.isConnected){resetFolds();entry.after(...bank.values());}
    return;
   }
   if(!wrap.isConnected){nav.append(wrap);nav.classList.add('client-fold-mode');}
   const pageLinks=new Map(Array.from(nav.querySelectorAll('a[data-page-link]'),link=>[link.dataset.pageLink,link]));
   const current=grid.querySelector('button.is-current[data-module-key]');
   if(current)chosen=current.dataset.moduleKey;
   if(id('licensedModulePanel')?.hidden)chosen='';
   let active='',parent=-1;
   specs.forEach(([, ,keys],i)=>{
    const {group,list}=folds[i];
    let count=0,position=0;
    for(const key of keys){
     const link=bank.get(key)||pageLinks.get(key);if(!link)continue;
     if(!bank.has(key)&&!origins.has(link)){
      const marker=document.createComment('client-nav-'+key);link.before(marker);origins.set(link,marker);
     }
     if(list.children[position]!==link)list.insertBefore(link,list.children[position]||null);
     position++;
     if(!available(link)||link.classList.contains('d-none'))continue;
     count++;
     if(bank.has(key))link.classList.toggle('active',chosen===key);
     if(link.classList.contains('active')){active=key;parent=i||-1;}
    }
    if(group.hidden!==(count===0))group.hidden=count===0;
   });
   folds.forEach(({head},i)=>head?.classList.toggle('has-selection',parent===i));
   if(active!==lastActive){lastActive=active;expand(parent);}
   if(folds[expanded]?.group.hidden)expand(-1);
  }
  function openModule(key){
   if(!permitted()||!cards().some(c=>c.dataset.moduleKey===key))return;
   entry.click();
   if(!permitted()||!id('page-modulos')?.classList.contains('active'))return;
   const card=cards().find(c=>c.dataset.moduleKey===key);
   if(!card)return;
   chosen=key;
   if(typeof window.MattsystemOpenLicensedModule==='function')window.MattsystemOpenLicensedModule(key);
   else card.click();
   arrangeFolds();
  }
  function modules(){
   const user=window.PanaderiaAuth?.user;
   const identity=user?JSON.stringify([user.id,user.businessId,user.role]):null;
   if(identity!==actor){resetFolds();actor=identity;}
   const native={movements:'movimientos',invoices:'notas',products:'productos',employees:'empleados'};
   const items=permitted()?cards().filter(c=>!native[c.dataset.moduleKey]||!available(nav.querySelector('[data-page-link="'+native[c.dataset.moduleKey]+'"]'))):[];
   const keys=new Set(items.map(c=>c.dataset.moduleKey));
   for(const [key,node] of bank)if(!keys.has(key)){node.remove();bank.delete(key);}
   for(const card of items){
    const key=card.dataset.moduleKey;
    const icon=Array.from(card.querySelector('i')?.classList||[]).find(c=>c.startsWith('bi-'))||'bi-grid';
    const name=card.querySelector('strong')?.textContent||key;
    let link=bank.get(key);
    if(!link){link=button(name,icon,'nav-link ms-eight-module',()=>openModule(key));link.dataset.clientModule=key;bank.set(key,link);}
    if(link.lastElementChild.textContent!==name)link.lastElementChild.textContent=name;
    link.firstElementChild.className='bi '+icon;
   }
   if(!grouped())entry.after(...bank.values());
   else for(const [key,node] of bank)if(!specs.some(s=>s[2].includes(key)))entry.after(node);
   entry.classList.toggle('ms-eight-direct',bank.size>0||(grouped()&&permitted()&&cards().length>0));
   arrangeFolds();
  }
  const observer=new MutationObserver(modules);
  observer.observe(grid,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
  observer.observe(entry,{attributes:true,attributeFilter:['hidden','aria-hidden']});
  observer.observe(document.body,{attributes:true,attributeFilter:['data-c8-owner','data-ms-owner-work-mode']});
  const visibility=new MutationObserver(arrangeFolds);
  for(const link of nav.querySelectorAll('a[data-page-link]'))visibility.observe(link,{attributes:true,attributeFilter:['hidden','aria-hidden','aria-disabled','class']});
  const dialog=id('licensedModulePanel');if(dialog)visibility.observe(dialog,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('panaderia:authenticated',modules);
  window.addEventListener('panaderia:logout',()=>{
   resetFolds();actor=null;for(const node of bank.values())node.remove();bank.clear();entry.classList.remove('ms-eight-direct');
  });
  modules();
 }
 const watch=new MutationObserver(refresh);
 for(const [key] of shortcuts)if(id(key))watch.observe(id(key),{attributes:true,attributeFilter:['hidden','aria-hidden']});
 watch.observe(document.body,{attributes:true,attributeFilter:['class']});
 for(const event of ['panaderia:authenticated','panaderia:logout','panaderia:pagenavigate','mattsystem:admin-home-preferences'])window.addEventListener(event,refresh);
 refresh();
 window.MattsystemAdminExperience?.arrangeHome?.();
})();

// Client dashboard and navigation. The existing links and permission guards remain authoritative.
(()=>{
 const byId=id=>document.getElementById(id);
 const body=document.body,home=byId('page-dashboard'),toggle=byId('menuToggle'),account=byId('accountMenu');
 const side=byId('sidebar'),notice=side?.querySelector('[data-page-link="notificaciones"]');
 if(!home||!toggle||!account||!side||!notice||byId('c8Bell'))return;
 const style=document.createElement('style');style.id='ms-client-owner-eight';
 style.textContent=`body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]){--c8-bg:#f5f6fc;--c8-paper:#fff;--c8-fg:#1b193b;--c8-muted:#5b5b76;--c8-border:#e2e2f0;--c8-accent:#5137b1;--c8-soft:#f0edff;--c8-gold:#ffce53}
html[data-mattsystem-theme=dark] body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]){--c8-bg:#11142a;--c8-paper:#1b203a;--c8-fg:#f8f7ff;--c8-muted:#c4c6de;--c8-border:#353955;--c8-accent:#c6bbff;--c8-soft:#302c55}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar.sidebar{background:linear-gradient(165deg,#191939,#191634 63%,#262050)!important;border:0!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar :is(.sidebar-label,.client-nav-heading){color:#b6b2d7!important;font-size:10px!important;letter-spacing:.095em;padding:13px 12px 5px}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .client-nav-section:first-of-type .client-nav-heading{display:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-link:not([hidden]){color:#edeaff!important;min-height:42px!important;padding:9px 12px!important;border-radius:9px!important;font-size:13px!important;gap:11px!important;line-height:1.3!important;box-shadow:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-link i{color:#c4bcff!important;font-size:17px!important;width:21px;text-align:center}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-link:is(:focus-visible,:hover){background:#343060!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-link:is(.active,[aria-current=page]){color:white!important;background:#493c88!important;box-shadow:inset 3px 0 var(--c8-gold)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-link:is(.active,[aria-current=page]) i{color:var(--c8-gold)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-menu .nav-count:not(.d-none){background:#ffce53!important;color:#211b46!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar{background:var(--c8-paper)!important;color:var(--c8-fg)!important;border-bottom:1px solid var(--c8-border)!important;gap:10px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar :is(#breadcrumbCurrent,#accountMenuToggle){color:var(--c8-fg)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #topbarCurrentDate{color:var(--c8-muted)!important;background:var(--c8-bg)!important;border-color:var(--c8-border)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #accountMenuToggle{background:var(--c8-paper)!important;border:1px solid var(--c8-border)!important;border-radius:12px!important;min-height:42px}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #accountMenuToggle .avatar{width:30px!important;height:30px!important;background:#352c73!important;color:#fff!important;box-shadow:0 0 0 2px #ffd469}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar :is(#menuToggle,#c8Bell):not([hidden]){display:inline-grid!important;place-items:center;width:42px!important;height:42px!important;min-width:42px!important;padding:0!important;background:var(--c8-soft)!important;color:var(--c8-accent)!important;border:none!important;border-radius:11px!important;font-size:20px!important;position:relative;cursor:pointer}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #c8Bell span:not([hidden]){position:absolute;top:-4px;right:-3px;font:700 10px/17px system-ui;background:var(--c8-gold);color:#1b193b;border-radius:12px;min-width:18px;padding:0 3px}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #accountMenuPanel{background:var(--c8-paper)!important;border:1px solid var(--c8-border)!important;color:var(--c8-fg)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #accountMenuPanel :is(.account-action i,.account-group-label){color:var(--c8-accent)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #accountMenuPanel .account-action:hover{background:var(--c8-soft)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .main-content:has(#page-dashboard.active){background:var(--c8-bg)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active{--ms-accent-text:var(--c8-accent);--ms-accent-soft:var(--c8-soft);--ms-text:var(--c8-fg);--ms-muted:var(--c8-muted);--ms-ui-surface:var(--c8-paper);--ms-ui-border:var(--c8-border);--ms-ui-accent:var(--c8-accent);color:var(--c8-fg);container-type:inline-size}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading{position:relative;background:radial-gradient(circle at 89% 130%,#8172d84d 0 15%,transparent 15.2% 21%,#a093ea21 21.2% 28%,transparent 28.2%),linear-gradient(112deg,#191738,#49468e)!important;border:0!important;border-radius:16px!important;color:white!important;padding:20px 22px 20px 30px!important;gap:14px!important;box-shadow:0 5px 16px #25204c12!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading:before{content:'';position:absolute;inset:20px auto 20px 14px!important;height:auto!important;width:4px!important;border-radius:5px;background:var(--c8-gold)!important;transform:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading:after{display:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading .eyebrow{display:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading h1{color:white!important;font-size:clamp(23px,3cqi,31px)!important;letter-spacing:-.025em;margin:6px 0!important;overflow-wrap:anywhere}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading #dashboardGreetingIcon{display:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading .page-subtitle{color:#e5e2ff!important;margin:0!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading :is(#msClientPlanLabel,#msDashboardExperienceLabel):not([hidden]){color:#ffdb7d!important;background:transparent!important;border:0!important;padding:0!important;font-size:12px!important;font-weight:650!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading #msDashboardExperienceLabel:not([hidden]){color:#e4dfff!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading .btn.btn-bakery:not([hidden]):not(:disabled){background:var(--c8-gold)!important;color:#221a42!important;border:0!important;border-radius:10px!important;font-weight:700!important;min-height:44px!important;box-shadow:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading .btn.btn-bakery:not([hidden]):hover{background:#ffda7c!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active :is(.panel,.summary-card){border:1px solid var(--c8-border)!important;background:var(--c8-paper)!important;border-radius:14px!important;box-shadow:0 3px 10px #29225406!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active :is(.panel-heading,.ms-daily-head) h3{color:var(--c8-fg)!important;font-size:17px!important;letter-spacing:-.02em}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #readinessBusinessIdentity{padding:12px 16px!important;border-inline-start:4px solid var(--c8-accent)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-grid{gap:9px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action:not([hidden]){background:var(--c8-bg)!important;border:1px solid var(--c8-border)!important;gap:10px!important;border-radius:11px!important;padding:10px 12px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action:not([hidden]):is(:hover,:focus-visible){border-color:var(--c8-accent)!important;background:var(--c8-soft)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action>i{background:var(--c8-soft)!important;color:var(--c8-accent)!important;border-radius:10px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action>i.bi-plus-circle,body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .income-card .summary-icon{background:#def6ed!important;color:#106048!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action>i.bi-dash-circle,body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .expense-card .summary-icon{background:#ffebef!important;color:#ac304c!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .profit-card .summary-icon{background:var(--c8-soft)!important;color:var(--c8-accent)!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .pending-card .summary-icon{background:#fff1cc!important;color:#835308!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active :is(.btn-outline-bakery,#msClientDailyHelp,#msClientPeriodFilter summary){color:var(--c8-accent)!important;border-color:var(--c8-border)!important;background:var(--c8-soft)!important;border-radius:9px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientPeriodFilter summary{padding:10px 13px;cursor:pointer}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .ms-easy-metric{background:var(--c8-bg)!important;border:1px solid var(--c8-border)!important;color:var(--c8-fg)!important;border-radius:10px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-grid{gap:12px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card{min-width:0!important;padding:15px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card h2{font-size:clamp(18px,2.1cqi,25px)!important;line-height:1.25!important;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card .summary-tag{display:none!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card .summary-label{font-weight:650!important;margin-bottom:5px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card .summary-icon{width:36px!important;height:36px!important;border-radius:10px!important}
body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active :is(button,summary):focus-visible,body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) #sidebar .nav-link:focus-visible{outline:3px solid #b199ff!important;outline-offset:2px}
@media(min-width:768px){
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]).c8-folded #sidebar.sidebar{display:none!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]).c8-folded .main-content{margin-left:0!important;width:100%!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar .topbar-actions{display:flex!important;gap:10px!important;align-items:center}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar .breadcrumb-label{flex:1;min-width:0}
}
@media(max-width:767.98px){
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar{grid-template-columns:42px minmax(0,1fr) auto auto auto!important;gap:6px!important;padding-inline:10px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #accountMenu{grid-column:5!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #c8Bell{grid-column:4;grid-row:1}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #accountMenuToggle .account-trigger-label{display:none!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .topbar.account-topbar #topbarCurrentDate{white-space:nowrap!important;font-size:10px!important}
}
@container(max-width:860px){
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:9px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}
}
@container(max-width:560px){
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading{padding:15px 15px 15px 23px!important;gap:9px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading:before{left:10px!important;top:15px!important;bottom:15px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.page-heading .btn.btn-bakery:not([hidden]){width:100%!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card{padding:12px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .summary-card .summary-foot{flex-wrap:wrap;gap:4px}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action:not([hidden]){flex-direction:column!important;align-items:flex-start!important;padding:10px!important;gap:6px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action>span{flex:auto!important;width:100%;overflow-wrap:anywhere}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-action strong{font-size:13px!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .ms-easy-grid{grid-template-columns:1fr!important}
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active .ms-easy-metric{display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:5px;padding:10px!important}
}
@container(max-width:320px){
 body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active #msClientDaily .ms-daily-grid,body[data-ms-client-session][data-c8-owner]:not(.platform-admin):not(.auth-locked):not([data-ms-owner-work-mode]) .page-content #page-dashboard.active>.summary-grid{grid-template-columns:minmax(0,1fr)!important}
}`;
 document.head.append(style);
 const wide=window.matchMedia('(min-width:768px)');
 const bell=document.createElement('button'),icon=document.createElement('i'),badge=document.createElement('span');
 bell.id='c8Bell';bell.type='button';bell.hidden=true;bell.title='Notificaciones';
 icon.className='bi bi-bell';icon.setAttribute('aria-hidden','true');badge.hidden=true;badge.setAttribute('aria-hidden','true');
 bell.append(icon,badge);account.before(bell);
 const greeting=byId('dashboardGreeting'),subtitle=home.querySelector('.page-heading .page-subtitle');
 const originalSubtitle=subtitle?.textContent,navName=side.querySelector('[data-page-link="dashboard"] > span'),originalName=navName?.textContent;
 const crumb=byId('breadcrumbCurrent');
 const enabled=()=>{
  const u=window.PanaderiaAuth?.user;
  return u?.role==='admin'&&!u.isPlatformAdmin&&!u.is_platform_admin&&u.license?.valid===true&&body.hasAttribute('data-ms-client-session')&&!body.hasAttribute('data-ms-owner-work-mode')&&!body.classList.contains('auth-locked')&&!body.classList.contains('platform-admin');
 };
 const allowed=()=>enabled()&&!notice.hidden&&!notice.classList.contains('d-none')&&notice.getAttribute('aria-disabled')!=='true'&&notice.getAttribute('aria-hidden')!=='true';
 function updateBell(){
  bell.hidden=!allowed();
  const counter=byId('notificationNavCount');
  const count=!bell.hidden&&counter&&!counter.hidden&&!counter.classList.contains('d-none')?Number(counter.textContent):0;
  badge.hidden=!(count>0);badge.textContent=count>99?'99+':count>0?String(count):'';
  bell.setAttribute('aria-label',count>0?'Notificaciones sin leer: '+count:'Notificaciones');
 }
 bell.addEventListener('click',()=>{if(allowed())notice.click();});
 function syncToggle(){
  if(!enabled())return;
  const open=wide.matches?!body.classList.contains('c8-folded'):side.classList.contains('open');
  toggle.setAttribute('aria-expanded',String(open));toggle.setAttribute('aria-label',open?'Cerrar menú':'Abrir menú');
 }
 toggle.addEventListener('click',event=>{
  if(!enabled()||!wide.matches)return;
  event.preventDefault();event.stopImmediatePropagation();
  body.classList.toggle('c8-folded');syncToggle();
 },true);
 function personalize(){
  if(!greeting||!enabled())return;
  const first=String(window.PanaderiaAuth.user.name||'').trim().split(/\s+/)[0].slice(0,35);
  const hour=Number(new Intl.DateTimeFormat('es-PY',{timeZone:'America/Asuncion',hour:'2-digit',hourCycle:'h23'}).format(new Date()));
  const message='¡'+(hour>=5&&hour<12?'Buenos días':hour>=12&&hour<19?'Buenas tardes':'Buenas noches')+(first?', '+first:'')+'!';
  if(greeting.textContent!==message)greeting.textContent=message;
 }
 function clear(){
  bell.hidden=true;badge.hidden=true;badge.textContent='';bell.setAttribute('aria-label','Notificaciones');
  if(!body.hasAttribute('data-c8-owner'))return;
  body.removeAttribute('data-c8-owner');body.classList.remove('c8-folded');
  if(navName)navName.textContent=originalName;
  if(subtitle)subtitle.textContent=originalSubtitle;
  if(greeting)greeting.textContent=greeting.textContent.replace(/, .*?!$/,'!');
  if(crumb?.textContent==='Inicio'&&home.classList.contains('active'))crumb.textContent=originalName||'Dashboard';
  toggle.setAttribute('aria-expanded',String(side.classList.contains('open')));toggle.setAttribute('aria-label','Abrir menú');
 }
 function sync(){
  if(!enabled()){clear();return;}
  if(!body.hasAttribute('data-c8-owner'))body.setAttribute('data-c8-owner','');
  if(navName&&navName.textContent!=='Inicio')navName.textContent='Inicio';
  if(crumb&&home.classList.contains('active')&&crumb.textContent==='Dashboard')crumb.textContent='Inicio';
  if(subtitle&&subtitle.textContent===originalSubtitle)subtitle.textContent='Movimientos generales. Consultá ventas y gastos por sucursal en sus módulos.';
  personalize();updateBell();syncToggle();
 }
 new MutationObserver(sync).observe(body,{attributes:true,attributeFilter:['class','data-ms-owner-work-mode','data-ms-client-session']});
 new MutationObserver(syncToggle).observe(side,{attributes:true,attributeFilter:['class']});
 new MutationObserver(updateBell).observe(notice,{attributes:true,attributeFilter:['class','hidden','aria-hidden','aria-disabled'],childList:true,subtree:true,characterData:true});
 if(greeting)new MutationObserver(personalize).observe(greeting,{childList:true});
 wide.addEventListener('change',()=>{if(enabled()){byId('sidebarBackdrop')?.click();syncToggle();}});
 for(const event of ['panaderia:authenticated','panaderia:pagenavigate'])window.addEventListener(event,sync);
 window.addEventListener('panaderia:logout',clear);
 Promise.resolve(window.PanaderiaAuthReady).then(sync,clear);
})();

/* Mobile shortcuts use the same session, permissions and handlers as the sidebar. */
(()=>{
 const side=document.getElementById('sidebar'),body=document.body;
 if(!side||document.getElementById('msMobileShortcuts'))return;
 const media=matchMedia('(max-width:991px)');
 const admin=[['admin-inicio','Inicio','house-door'],['admin-panaderias','Negocios','shop'],['admin-usuarios','Usuarios','people'],['admin-equipo','Equipo','person-badge'],['admin-agenda','Agenda','calendar3']];
 const client=[['dashboard','Inicio','house-door'],['pedidos','Pedidos','bag-check'],['movimientos','Movimientos','arrow-left-right'],['productos','Disponibilidad','box-seam'],['catalogo','Catálogo','shop']];
 const bar=document.createElement('nav'),style=document.createElement('style');
 bar.id='msMobileShortcuts';bar.hidden=true;bar.setAttribute('aria-label','Accesos rápidos del menú');
 style.textContent=`
 #msMobileShortcuts{display:none!important}
 @media(max-width:991px){
 body[data-ms-shortcuts]:not(.auth-locked):not(.modal-open):not(:has(#sidebar.open,#accountMenuPanel:not([hidden]),dialog[open],input:focus,textarea:focus,[contenteditable=true]:focus)) #msMobileShortcuts:not([hidden]){
 display:flex!important;position:fixed;bottom:0;left:0;right:0;z-index:1000;background:#141339;border-top:1px solid #554e85;box-shadow:0 -3px 14px #0e0d2c22;padding:4px max(4px,env(safe-area-inset-right)) calc(4px + env(safe-area-inset-bottom)) max(4px,env(safe-area-inset-left));gap:2px}
 #msMobileShortcuts button{appearance:none;display:grid;flex:1 1 0;min-width:0;min-height:54px;align-content:center;justify-items:center;gap:4px;background:none;border:0;color:#f5f3ff;font:600 11px/1.15 system-ui;padding:4px 0;border-radius:10px;cursor:pointer}
 #msMobileShortcuts button i{font-size:19px;line-height:1}
 #msMobileShortcuts button[aria-current=page]{background:#5137ac}
 #msMobileShortcuts button[aria-current=page] i{color:#ffcf57}
 #msMobileShortcuts button:focus-visible{outline:2px solid #ffcf57}
 }
 `;
 document.head.append(style);body.append(bar);

 // Agenda comercial. Consultar solo al abrir, sin cambiar la página de fondo.
 const agenda=document.createElement('dialog');
 agenda.id='msSalesAgenda';agenda.setAttribute('aria-labelledby','msSalesAgendaTitle');body.append(agenda);
 style.textContent+=`
 #msSalesAgenda{box-sizing:border-box;width:min(100%,560px);max-width:100%;max-height:92dvh;margin:auto auto 0;padding:0;border:0;border-radius:20px 20px 0 0;background:#f5f5fb;color:#201e39;overflow:auto;overscroll-behavior:contain}
 #msSalesAgenda::backdrop{background:#090825a6}
 #msSalesAgenda header{display:flex;align-items:center;justify-content:space-between;gap:8px;background:#171537;color:white;padding:14px 16px;border-bottom:3px solid #efbf50}
 #msSalesAgenda h2{font-size:18px;margin:0;color:white}
 #msSalesAgenda .ag-content{display:grid;gap:12px;grid-template-columns:minmax(0,1fr);padding:14px 14px calc(18px + env(safe-area-inset-bottom))}
 #msSalesAgenda button,#msSalesAgenda input,#msSalesAgenda select{font:600 13px system-ui;min-height:44px;min-width:0;border:1px solid #dcd9ea;border-radius:10px;padding:8px;background:white;color:#393358}
 #msSalesAgenda button{cursor:pointer}
 #msSalesAgenda button:disabled{opacity:.55}
 #msSalesAgenda button.primary{background:#5536ad;color:white;border:0}
 #msSalesAgenda header button{min-width:44px;background:#ffffff18;color:white;font-size:19px;border:0}
 #msSalesAgenda .ag-row{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}
 #msSalesAgenda .ag-list,#msSalesAgenda form{display:grid;gap:9px;grid-template-columns:minmax(0,1fr)}
 #msSalesAgenda article,#msSalesAgenda details{background:white;border:1px solid #e4e1f2;border-radius:13px;padding:12px;overflow-wrap:anywhere}
 #msSalesAgenda summary{cursor:pointer;font-size:14px;font-weight:650;color:#5035a3;line-height:32px}
 #msSalesAgenda strong,#msSalesAgenda small{display:block}
 #msSalesAgenda small{font-size:12px;color:#635d79;margin:3px 0}
 #msSalesAgenda article strong{font-size:15px;margin:5px 0}
 #msSalesAgenda article button{width:100%;margin-top:6px;background:#f4f1ff;color:#5033a2}
 #msSalesAgenda .late{color:#ae342c}#msSalesAgenda .today{color:#6441b6}
 #msSalesAgenda [role=status]:empty{display:none}

 #msSalesAgenda{height:94dvh;max-height:94dvh;background:#f5f5fc;border-radius:22px 22px 0 0;font-family:inherit}
 #msSalesAgenda header{position:sticky;top:0;z-index:3;background:linear-gradient(110deg,#101332,#39306c);border-bottom:2px solid #f3c55b;padding:16px;gap:8px}
 #msSalesAgenda header h2{flex:1;font-weight:750;font-size:19px;line-height:1.2}
 #msSalesAgenda header small{color:#ffda82;font-size:12px;font-weight:600;margin:5px 0 0;text-transform:capitalize}
 #msSalesAgenda header button{padding:5px;width:44px}
 #msSalesAgenda .ag-content{gap:10px;padding:12px 12px calc(24px + env(safe-area-inset-bottom))}
 #msSalesAgenda .ag-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}
 #msSalesAgenda .ag-summary button{display:grid;gap:3px;overflow-wrap:anywhere;text-align:left;padding:10px 8px;border-radius:14px;font-size:11px;line-height:1.15;color:#514c6b}
 #msSalesAgenda .ag-summary strong{font-size:21px;color:#362a78}
 #msSalesAgenda .ag-summary button:first-child strong{color:#bf394b}
 #msSalesAgenda .ag-summary button[aria-pressed=true]{background:#ede8ff;border-color:#7455cd}
 #msSalesAgenda .ag-calendar{padding:8px;background:white;border:1px solid #e3dff1;border-radius:15px}
 #msSalesAgenda .ag-month{display:flex;align-items:center;justify-content:space-between}
 #msSalesAgenda .ag-month button{font-size:22px;border:0;min-width:44px;min-height:44px;color:#5735ab;padding:0}
 #msSalesAgenda .ag-month strong{font-size:13px;text-transform:capitalize}
 #msSalesAgenda .ag-week{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:2px}
 #msSalesAgenda .ag-week button{display:grid;justify-items:center;gap:4px;padding:6px 0;border-color:transparent;font-size:11px;color:#645e7a}
 #msSalesAgenda .ag-week strong{font-size:15px}
 #msSalesAgenda .ag-week button:after{content:'';height:5px;width:5px;border-radius:50%}
 #msSalesAgenda .ag-week button.has-items:after{background:#cb9017}
 #msSalesAgenda .ag-week button.today{background:#eeeaff;color:#4f319e}
 #msSalesAgenda .ag-week button[aria-pressed=true]{background:#5333b4;color:white}
 #msSalesAgenda .ag-week button[aria-pressed=true]:after{border-color:white}
 #msSalesAgenda .ag-search{width:100%;box-sizing:border-box;padding-inline:13px;font-size:16px;font-weight:400}
 #msSalesAgenda .ag-row select{width:100%;font-size:12px}
 #msSalesAgenda details{padding:6px 12px}
 #msSalesAgenda summary{list-style:none;min-height:44px;line-height:1.35;display:flex;align-items:center;overflow-wrap:anywhere}
 #msSalesAgenda summary::-webkit-details-marker{display:none}
 #msSalesAgenda input[type=date]{box-sizing:border-box;width:100%}
 #msSalesAgenda .ag-list article{position:relative;border-left:4px solid var(--ag-accent,#6843c7);box-shadow:0 3px 9px #29235b08;padding:13px}
 #msSalesAgenda .ag-list article[data-kind=Cobros]{--ag-accent:#078467}
 #msSalesAgenda .ag-list article[data-kind=Pruebas]{--ag-accent:#91600e}
 #msSalesAgenda .ag-list article[data-kind=Seguimientos]{--ag-accent:#2c60b6}
 #msSalesAgenda .ag-list article[data-kind=Recordatorios]{--ag-accent:#aa4783}
 #msSalesAgenda .ag-list article strong{font-size:16px}
 #msSalesAgenda .ag-label{display:flex;justify-content:space-between;align-items:center;gap:5px;font-size:12px}
 #msSalesAgenda .ag-label span:first-child{color:var(--ag-accent,#6843c7);font-weight:700}
 #msSalesAgenda .ag-list article button.ag-open{background:transparent;border:0;text-align:left;min-height:44px;padding:0;margin:0;color:#201e39;overflow-wrap:anywhere}
 #msSalesAgenda .ag-open:after{content:'›';float:right;font-size:22px;color:#6b4bc2}
 #msSalesAgenda .ag-list article .ag-note{font-weight:400;color:#575373;font-size:13px}
 #msSalesAgenda button:focus-visible{outline:2px solid #976bea;outline-offset:1px}
 #msSalesAgenda .ag-empty{text-align:center;background:#fff;padding:18px;border-radius:12px;font-size:14px}
 #msSalesAgenda .ag-empty button{display:block;margin:12px auto 0}
 #msSalesAgenda .ag-label{flex-wrap:wrap}
 #msSalesAgenda .ag-month strong{text-align:center;overflow-wrap:anywhere}
 html[data-mattsystem-theme=dark] #msSalesAgenda{background:#191d34;color:#f5f3ff;color-scheme:dark}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(article,details,.ag-calendar,.ag-empty){background:#232641;border-color:#3b3d59;color:#f5f3ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(button,input,select){background:#2f304c;color:#f5f3ff;border-color:#494762}
 html[data-mattsystem-theme=dark] #msSalesAgenda input::placeholder{color:#c3c2d9}
 html[data-mattsystem-theme=dark] #msSalesAgenda header button{background:#ffffff18;color:white}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(small,.ag-note){color:#c3c2d9}
 html[data-mattsystem-theme=dark] #msSalesAgenda header small{color:#ffda82}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(summary,.ag-month button,.ag-summary strong,.today){color:#d0c3ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(.late,.ag-summary button:first-child strong){color:#ffb4bf}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-week button{border-color:transparent}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-week button.today{background:#383052;color:#e5d9ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda :is(button.primary,button[aria-pressed=true]){background:#6042b6;color:white;border-color:#ae97f6}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-summary button[aria-pressed=true] strong{color:white}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article{--ag-accent:#c4a8ff;border-left-color:var(--ag-accent);box-shadow:none}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article[data-kind=Cobros]{--ag-accent:#70e1c1}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article[data-kind=Pruebas]{--ag-accent:#ffd184}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article[data-kind=Seguimientos]{--ag-accent:#9cc4ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article[data-kind=Recordatorios]{--ag-accent:#ffb5e1}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article button.ag-open{background:transparent;color:#f5f3ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-open:after{color:#d0c3ff}
 html[data-mattsystem-theme=dark] #msSalesAgenda .ag-list article .ag-note{color:#c3c2d9}
 `;
 const agWords={
  "Agenda comercial":["Sales agenda","Agenda comercial","Agenda comercial"],
  "Cerrar agenda":["Close agenda","Emboty agenda","Fechar agenda"],
  "Tipo de actividad":["Activity type","Tembiapo rehegua","Tipo de atividade"],
  "Período":["Period","Aravo","Período"],
  "Todo":["All","Opavave","Tudo"],
  "Cobros":["Collections","Kobro","Cobranças"],
  "Licencias":["Licenses","Lisénsia","Licenças"],
  "Pruebas":["Trials","Prueba","Testes"],
  "Seguimientos":["Follow-ups","Seguimiento","Acompanhamentos"],
  "Recordatorios":["Reminders","Mandu’arã","Lembretes"],
  "Todas las fechas":["All dates","Ára opavave","Todas as datas"],
  "Atrasadas":["Overdue","Ára ohasáva","Atrasadas"],
  "Hoy":["Today","Ko árape","Hoje"],
  "Mañana":["Tomorrow","Ko’ẽrõ","Amanhã"],
  "Próximos 7 días":["Next 7 days","7 ára oútava","Próximos 7 dias"],
  "Próximos 30 días":["Next 30 days","30 ára oútava","Próximos 30 dias"],
  "Próx. 7 días":["Next 7 days","7 ára oútava","Próx. 7 dias"],
  "Actualizar":["Refresh","Embohekopyahu","Atualizar"],
  "Actualizar agenda":["Refresh agenda","Embohekopyahu agenda","Atualizar agenda"],
  "Buscar negocio, tarea o plan":["Search business, task or plan","Eheka negocio, tembiapo térã plan","Buscar negócio, tarefa ou plano"],
  "Semana visible":["Displayed week","Arapokõindy ojehecháva","Semana exibida"],
  "Día elegido":["Selected day","Ára ojeporavóva","Dia escolhido"],
  "Semana anterior":["Previous week","Arapokõindy ohasáva","Semana anterior"],
  "Semana siguiente":["Next week","Arapokõindy oútava","Próxima semana"],
  "Guardar recordatorio":["Save reminder","Eñongatu mandu’arã","Salvar lembrete"],
  "Ej. Llamar a Comercial López":["E.g. Call López Store","Techapyrã: Ehenói Comercial López","Ex.: Ligar para Comercial López"],
  "Recordatorio":["Reminder","Mandu’arã","Lembrete"],
  "Fecha del recordatorio":["Reminder date","Mandu’arã ára","Data do lembrete"],
  "Prioridad":["Priority","Prioridad","Prioridade"],
  "Prioridad normal":["Normal priority","Prioridad normal","Prioridade normal"],
  "Prioridad alta":["High priority","Prioridad yvate","Prioridade alta"],
  "Urgente":["Urgent","Pya’e","Urgente"],
  "Prioridad baja":["Low priority","Prioridad michĩ","Prioridade baixa"],
  "＋ Nuevo recordatorio":["＋ New reminder","＋ Mandu’arã pyahu","＋ Novo lembrete"],
  "Se guarda como tarea sin asignar en Equipo.":["Saved as an unassigned task in Team.","Oñeñongatu tembiapo oñeme’ẽ’ỹva ramo Equipo-pe.","Salvo como tarefa sem atribuição na Equipe."],
  "Suscripciones":["Subscriptions","Suscripción","Assinaturas"],
  "Suscripciones y licencias":["Subscriptions and licenses","Suscripción ha lisénsia","Assinaturas e licenças"],
  "Seguimiento":["Follow-up","Seguimiento","Acompanhamento"],
  "actividad":["activity","tembiapo","atividade"],
  "actividades":["activities","tembiapo","atividades"],
  "Sin actividades para esta selección.":["No activities match this selection.","Ndaipóri tembiapo ko jeporavópe.","Sem atividades para esta seleção."],
  "No se pudo consultar toda la agenda. Actualizá para reintentar.":["Some agenda data could not be loaded. Refresh to retry.","Ndaikatúi ojehecha agenda kompleto. Embohekopyahu jey.","Não foi possível consultar toda a agenda. Atualize para tentar novamente."],
  "Ver todo":["View all","Ehecha opavave","Ver tudo"],
  "Ver seguimiento":["View follow-up","Ehecha seguimiento","Ver acompanhamento"],
  "Ver licencias":["View licenses","Ehecha lisénsia","Ver licenças"],
  "Marcar como hecha":["Mark as done","Emarka ojejapómava","Marcar como concluída"],
  "No se pudo confirmar. Actualizá la agenda.":["Could not confirm. Refresh the agenda.","Ndaikatúi oñemoañete. Embohekopyahu agenda.","Não foi possível confirmar. Atualize a agenda."],
  "Mostrar más":["Show more","Ehecha hetave","Mostrar mais"],
  "Actualizando agenda…":["Refreshing agenda…","Oñembohekopyahu agenda…","Atualizando agenda…"],
  "No se pudo actualizar:":["Could not refresh:","Ndaikatúi oñembohekopyahu:","Não foi possível atualizar:"],
  "Se muestran los últimos datos disponibles.":["Showing the last available data.","Ojehechauka umi dato ojeguerekóva.","Exibindo os últimos dados disponíveis."],
  "Guardando…":["Saving…","Oñeñongatu…","Salvando…"],
  "Recordatorio guardado en Equipo.":["Reminder saved in Team.","Mandu’arã oñeñongatu Equipo-pe.","Lembrete salvo na Equipe."],
  "No se confirmó el guardado. Actualizá antes de repetir.":["Save not confirmed. Refresh before retrying.","Ñeñongatu noñemoañetéi. Embohekopyahu rejapo jey mboyve.","O salvamento não foi confirmado. Atualize antes de repetir."],
  "Sin nombre":["Unnamed","Héra’ỹva","Sem nome"],
  "Fin de prueba":["Trial ends","Prueba paha","Fim do teste"],
  "Vencimiento":["Expiration","Ára paha","Vencimento"],
  "Empresa":["Enterprise","Empresa","Empresa"],
  "Profesional":["Professional","Profesional","Profissional"],
  "Básico":["Basic","Básico","Básico"],
  "Sin plan":["No plan","Plan’ỹva","Sem plano"],
  "Revisar pagos":["Review payments","Ehecha umi pago","Revisar pagamentos"],
  "Saldo estimado":["Estimated balance","Saldo estimado","Saldo estimado"],
  "Contactar prospecto":["Contact prospect","Ehenói prospecto","Contatar prospecto"],
  "Cierre previsto":["Expected close","Cierre previsto","Fechamento previsto"],
  "Tarea del equipo":["Team task","Equipo rembiapo","Tarefa da equipe"],
 };
 const agLang=()=>document.documentElement.lang.split('-')[0];
 const agT=text=>agWords[text]?.[['en','gn','pt'].indexOf(agLang())]??text;
 const agEl=(tag,text,cls='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text||'';return n;};
 const agButton=(text,fn,cls)=>{const b=agEl('button',agT(text),cls);b.type='button';b.addEventListener('click',fn);return b;};
 const agDate=value=>{
  if(!value)return '';
  if(/^\d{4}-\d\d-\d\d$/.test(value))return value;
  const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleDateString('sv-SE',{timeZone:'America/Asuncion'}):'';
 };
 const agLink=key=>{const link=side.querySelector('a[data-page-link="'+key+'"]:not([hidden]):not(.disabled):not(.d-none):not([aria-disabled=true]):not([aria-hidden=true])');return link&&!link.closest('.admin-nav-group[hidden]')?link:null;};
 const agAllowed=()=>media.matches&&window.PanaderiaAuth?.user?.isPlatformAdmin===true&&body.classList.contains('platform-admin')&&!body.matches('.auth-locked,.admin-support-mode')&&!!agLink('admin-licencias');
 function agRows(licenses,billing,sales,team){
  const result=[];
  const add=(kind,title,date,note,route,task)=>{const day=agDate(date);if(day)result.push({kind,title:title||agT('Sin nombre'),day,note,route,task});};
  for(const x of licenses?.licenses||[]){
   const state=x.effective_status||x.status;
   if(['active','expired'].includes(state))add(x.is_trial?'Pruebas':'Licencias',x.business_name,x.expires_at,agT(x.is_trial?'Fin de prueba':'Vencimiento')+' · '+({enterprise:agT('Empresa'),professional:agT('Profesional'),pro:agT('Profesional'),basic:agT('Básico'),premium:'Premium'}[x.plan]||x.plan||agT('Sin plan')),'admin-licencias');
  }
  for(const x of billing?.items||[]){
   if(!['overdue','due','upcoming','review'].includes(x.state))continue;
   const balance=Number(x.expected)-Number(x.allocated||0);
   if(x.state!=='review'&&balance<=0)continue;
   add('Cobros',x.business,x.due_date,x.state==='review'||!Number.isFinite(balance)?agT('Revisar pagos'):agT('Saldo estimado')+' · Gs. '+Math.round(balance).toLocaleString('es-PY'),'admin-licencias');
  }
  for(const x of sales?.items||[])if(!['won','lost','cancelled'].includes(x.stage))add('Seguimientos',x.business_name||x.prospect_name,x.next_follow_up_at||x.expected_close_date,agT(x.next_follow_up_at?'Contactar prospecto':'Cierre previsto'),'admin-commercial');
  for(const x of team?.tasks||[])if(['open','in_progress'].includes(x.status))add('Recordatorios',x.title,x.due_date,[x.business,x.member].filter(Boolean).join(' · ')||agT('Tarea del equipo'),'admin-equipo',x);
  return result.sort((a,b)=>a.day.localeCompare(b.day));
 }
 let agSession=null;
 function closeAgenda(){agSession=null;agenda.close();agenda.replaceChildren();}
 agenda.addEventListener('cancel',e=>{e.preventDefault();closeAgenda();});
 function openAgenda(){
  if(!agAllowed()||agenda.open)return;
  const auth=window.PanaderiaAuth,user=auth.user,token=agSession={actor:user};
  const current=()=>agSession===token&&agenda.open&&auth.user===user&&window.PanaderiaAuth===auth&&agAllowed();
  const op=(command,data={})=>auth.api('/api/admin/operations',{method:'POST',body:JSON.stringify({command,...data})});
  const head=agEl('header'),title=agEl('h2',agT('Agenda comercial')),close=agButton('×',closeAgenda);
  title.id='msSalesAgendaTitle';close.setAttribute('aria-label',agT('Cerrar agenda'));head.append(title,close);
  const content=agEl('div','','ag-content'),controls=agEl('div','','ag-row'),tools=agEl('div','','ag-row'),list=agEl('div','','ag-list'),msg=agEl('small'),count=agEl('strong');
  msg.setAttribute('role','status');
  const filter=agEl('select'),period=agEl('select');
  filter.setAttribute('aria-label',agT('Tipo de actividad'));period.setAttribute('aria-label',agT('Período'));
  for(const label of ['Todo','Cobros','Licencias','Pruebas','Seguimientos','Recordatorios'])filter.append(new Option(agT(label),label));
  for(const [key,label] of [['all','Todas las fechas'],['late','Atrasadas'],['today','Hoy'],['week','Próximos 7 días'],['month','Próximos 30 días']])period.append(new Option(agT(label),key));
  const refresh=agButton('Actualizar',loadAgenda),go=key=>{if(!current())return;const link=agLink(key);if(link){closeAgenda();link.click();}};

  function iconBtn(text,icon,fn){
   const b=agButton('',fn);b.setAttribute('aria-label',agT(text));b.title=agT(text);b.append(agEl('i','','bi bi-'+icon));return b;
  }
  const today=agDate(new Date());
  const shift=(date,n)=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
  const pretty=(date,opts)=>new Date(date+'T12:00:00Z').toLocaleDateString(({en:'en-US',pt:'pt-BR'}[agLang()]||'es-PY'),{...opts,timeZone:'UTC'});
  title.append(agEl('small',pretty(today,{weekday:'long',day:'numeric',month:'long'})));
  refresh.textContent='';refresh.setAttribute('aria-label',agT('Actualizar agenda'));refresh.append(agEl('i','','bi bi-arrow-clockwise'));
  head.replaceChildren(title,refresh,close);
  const summary=agEl('div','','ag-summary'),calendar=agEl('div','','ag-calendar'),month=agEl('div','','ag-month'),week=agEl('div','','ag-week'),range=agEl('strong');
  let start=shift(today,-((new Date(today).getUTCDay()+6)%7)),chosen='',rows=[],limit=30,serial=0,failed=[];
  const snapshots=[null,null,null,null];
  const search=agEl('input','','ag-search');search.type='search';search.placeholder=agT('Buscar negocio, tarea o plan');search.setAttribute('aria-label',search.placeholder);search.value='';
  const clear=()=>{chosen='';period.value='all';filter.value='Todo';search.value='';limit=30;draw();};
  const navigate=n=>{start=shift(start,n);chosen='';period.value='range';limit=30;draw();};
  period.append(new Option(agT('Semana visible'),'range'),new Option(agT('Día elegido'),'day'));
  month.append(iconBtn('Semana anterior','chevron-left',()=>navigate(-7)),range,iconBtn('Semana siguiente','chevron-right',()=>navigate(7)));
  calendar.append(month,week);
  const details=agEl('details'),form=agEl('form'),name=agEl('input'),due=agEl('input'),save=agEl('button',agT('Guardar recordatorio'),'primary'),notice=agEl('small');
  name.required=true;name.maxLength=180;name.placeholder=agT('Ej. Llamar a Comercial López');name.setAttribute('aria-label',agT('Recordatorio'));due.type='date';due.required=true;due.value=today;due.setAttribute('aria-label',agT('Fecha del recordatorio'));
  const priority=agEl('select');priority.setAttribute('aria-label',agT('Prioridad'));
  for(const [value,label] of [['normal','Prioridad normal'],['high','Prioridad alta'],['urgent','Urgente'],['low','Prioridad baja']])priority.append(new Option(agT(label),value));
  form.append(name,due,priority,save);details.append(agEl('summary',agT('＋ Nuevo recordatorio')),form,agEl('small',agT('Se guarda como tarea sin asignar en Equipo.')),notice);
  details.addEventListener('toggle',()=>{if(details.open&&chosen&&!name.value)due.value=chosen;});
  controls.append(filter,period);
  tools.append(agButton('Suscripciones',()=>go('admin-licencias'),'primary'));
  if(agLink('admin-commercial'))tools.append(agButton('Seguimiento',()=>go('admin-commercial')));
  content.append(summary,calendar,tools);
  if(agLink('admin-equipo'))content.append(details);
  content.append(search,controls,msg,count,list);agenda.replaceChildren(head,content);agenda.showModal();agenda.scrollTop=0;
  const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  function draw(){
   const until=shift(today,7);
   const term=norm(search.value);
   const matches=rows.filter(r=>(filter.value==='Todo'||filter.value===r.kind)&&norm(r.title+' '+r.note+' '+r.kind+' '+agT(r.kind)).includes(term));
   const untilMonth=shift(today,30),endWeek=shift(start,7);
   const within=(d,key)=>({all:true,late:d<today,today:d===today,week:d>=today&&d<until,month:d>=today&&d<untilMonth,day:d===chosen,range:d>=start&&d<endWeek})[key];
   summary.replaceChildren();
   for(const [key,label] of [['late','Atrasadas'],['today','Hoy'],['week','Próx. 7 días']]){
    const b=agButton('',()=>{start=shift(today,-((new Date(today).getUTCDay()+6)%7));chosen='';period.value=period.value===key?'all':key;limit=30;draw();});
    b.append(agEl('strong',String(matches.filter(r=>within(r.day,key)).length)),agEl('span',agT(label)));b.setAttribute('aria-pressed',String(period.value===key));summary.append(b);
   }
   range.textContent=pretty(start,{day:'numeric',month:'short'})+' – '+pretty(shift(start,6),{day:'numeric',month:'short',year:'numeric'});
   week.replaceChildren();
   for(let i=0;i<7;i++){
    const day=shift(start,i),n=matches.filter(r=>r.day===day).length;
    const b=agButton(agLang()==='en'?['M','T','W','T','F','S','S'][i]:agLang()==='pt'?['S','T','Q','Q','S','S','D'][i]:['L','M','X','J','V','S','D'][i],()=>{chosen=chosen===day?'':day;period.value=chosen?'day':'all';limit=30;draw();},(n?'has-items ':'')+(day===today?'today':''));
    b.append(agEl('strong',String(Number(day.slice(-2)))));b.setAttribute('aria-label',pretty(day,{dateStyle:'full'})+' · '+n+' '+agT(n===1?'actividad':'actividades'));b.setAttribute('aria-pressed',String(chosen===day));week.append(b);
   }
   const filtered=matches.filter(r=>within(r.day,period.value));
   if(period.value==='all')filtered.sort((a,b)=>(a.day<today)-(b.day<today)||(a.day<today?b.day.localeCompare(a.day):a.day.localeCompare(b.day)));
   count.textContent=filtered.length?filtered.length+' '+agT(filtered.length===1?'actividad':'actividades'):'Agenda';
   list.replaceChildren();
   if(!filtered.length){
    const empty=agEl('div',agT(failed.length?'No se pudo consultar toda la agenda. Actualizá para reintentar.':'Sin actividades para esta selección.'),'ag-empty');
    if(failed.length)empty.append(agButton('Actualizar',loadAgenda));
    if(chosen||term||period.value!=='all'||filter.value!=='Todo')empty.append(agButton('Ver todo',clear));
    list.append(empty);
   }
   for(const r of filtered.slice(0,limit)){
    const card=agEl('article'),when=r.day===today?agT('Hoy'):r.day===shift(today,1)?agT('Mañana'):pretty(r.day,{day:'numeric',month:'short',year:'numeric'});
    card.dataset.kind=r.kind;
    const top=agEl('div','','ag-label');top.append(agEl('span',agT(r.kind)),agEl('span',when,r.day<today?'late':r.day===today?'today':''));
    const contentBox=r.task?agEl('div'):agButton('',()=>go(r.route),'ag-open');
    if(!r.task)contentBox.setAttribute('aria-label',r.title+' · '+agT(r.route==='admin-commercial'?'Ver seguimiento':'Ver licencias'));
    contentBox.append(agEl('strong',r.title),agEl('span',r.note,'ag-note'));card.append(top,contentBox);
    if(r.task){
     if(['high','urgent'].includes(r.task.priority))card.append(agEl('small',agT(r.task.priority==='urgent'?'Urgente':'Prioridad alta'),'late'));
     const done=agButton('Marcar como hecha',async()=>{
      if(!current()||done.disabled)return;
      done.disabled=true;
      try{await op('task_status',{id:r.task.id,revision:r.task.revision,status:'done'});if(current())loadAgenda();}
      catch{if(current()){done.disabled=false;card.append(agEl('small',agT('No se pudo confirmar. Actualizá la agenda.')));}}
     });card.append(done);
    }
    list.append(card);
   }
   if(filtered.length>limit)list.append(agButton('Mostrar más',()=>{limit+=30;draw();}));
  }
  search.addEventListener('input',()=>{limit=30;draw();});
  filter.addEventListener('change',()=>{limit=30;draw();});
  period.addEventListener('change',()=>{chosen=period.value==='day'?start:'';limit=30;draw();});
  async function loadAgenda(){
   if(!current())return;
   const call=++serial;refresh.disabled=true;msg.textContent=agT('Actualizando agenda…');
   const sources=[['Licencias',()=>auth.api('/api/admin/licenses')],['Cobros',()=>op('billing')],['Seguimientos',agLink('admin-commercial')&&(()=>auth.api('/api/admin/sales-pipeline'))],['Recordatorios',agLink('admin-equipo')&&(()=>op('team'))]];
   const data=await Promise.allSettled(sources.map(async ([,fn])=>fn?fn():null));
   if(!current()||call!==serial)return;
   refresh.disabled=false;
   failed=sources.filter((s,i)=>data[i].status==='rejected').map(s=>agT(s[0]));
   data.forEach((x,i)=>{if(x.status==='fulfilled')snapshots[i]=x.value;});
   msg.textContent=failed.length?agT('No se pudo actualizar:')+' '+failed.join(', ')+'. '+agT('Se muestran los últimos datos disponibles.'):'';
   rows=agRows(...snapshots);draw();
  }
  form.addEventListener('submit',async e=>{
   e.preventDefault();if(!current()||save.disabled||!name.value.trim())return;
   save.disabled=true;notice.textContent=agT('Guardando…');
   try{
    await op('task_create',{title:name.value.trim(),kind:'task',memberId:'',businessId:'',priority:priority.value,dueDate:due.value});
    if(!current())return;
    name.value='';priority.value='normal';search.value='';chosen=due.value;start=shift(chosen,-((new Date(chosen).getUTCDay()+6)%7));filter.value='Recordatorios';period.value='day';notice.textContent=agT('Recordatorio guardado en Equipo.');loadAgenda();
   }catch{if(current())notice.textContent=agT('No se confirmó el guardado. Actualizá antes de repetir.');}
   finally{save.disabled=false;}
  });
  loadAgenda();
 }
 // Both administrator shortcut bars open the same permission-checked agenda.
 window.addEventListener('panaderia:open-admin-agenda',openAgenda);
 window.addEventListener('panaderia:logout',closeAgenda);
 window.addEventListener('panaderia:pagenavigate',()=>{if(agenda.open)closeAgenda();});
 function links(){
  const u=window.PanaderiaAuth?.user;
  if(!media.matches||!u||body.matches('.auth-locked,.admin-support-mode,[data-ms-owner-work-mode]'))return [];
  const items=u.isPlatformAdmin===true&&body.classList.contains('platform-admin')?admin:
    body.hasAttribute('data-c8-owner')&&u.license?.valid===true&&u.role==='admin'&&!u.isPlatformAdmin?client:[];
  return items.map(([key,label,icon])=>({key,label,icon,link:key==='admin-agenda'?agLink('admin-licencias'):side.querySelector('a[data-page-link="'+key+'"]')}))
   .filter(({link})=>link&&!link.matches('[hidden],.d-none,.disabled,[aria-hidden=true],[aria-disabled=true]')&&!link.closest('.admin-nav-group[hidden]'));
 }
 let signature='';
 function update(){
  if(agenda.open&&(!agAllowed()||agSession?.actor!==window.PanaderiaAuth.user))closeAgenda();
  const items=links(),next=items.map(x=>x.key).join(',');
  if(next!==signature){
   signature=next;
   bar.replaceChildren(...items.map(({key,label,icon})=>{
    const btn=document.createElement('button'),i=document.createElement('i'),span=document.createElement('span');
    btn.type='button';i.className='bi bi-'+icon;i.setAttribute('aria-hidden','true');
    span.textContent=({administracion:'Gestión',movimientos:'Movim.',productos:'Stock'})[key]||label;
    btn.setAttribute('aria-label',label);btn.append(i,span);
    btn.addEventListener('click',()=>key==='admin-agenda'?openAgenda():links().find(x=>x.key===key)?.link.click());
    return btn;
   }));
  }
  bar.hidden=!items.length;body.toggleAttribute('data-ms-shortcuts',!!items.length);
  items.forEach(({link,key},i)=>{const btn=bar.children[i];if(key==='admin-agenda')return;if(link.classList.contains('active')||document.getElementById('page-'+link.dataset.pageLink)?.classList.contains('active'))btn.setAttribute('aria-current','page');else btn.removeAttribute('aria-current');});
 }
 const watch=new MutationObserver(update);
 watch.observe(side,{subtree:true,childList:true,attributes:true,attributeFilter:['class','hidden','aria-disabled','aria-hidden']});
 watch.observe(body,{attributes:true,attributeFilter:['class','data-c8-owner','data-ms-owner-work-mode']});
 media.addEventListener('change',update);
 for(const event of ['panaderia:authenticated','panaderia:pagenavigate','panaderia:logout'])window.addEventListener(event,update);
 update();
})();

/* One mobile list backed by the two original license tables. */
(()=>{
 const root=document.querySelector('#page-admin-licencias .ms-lic-lists');
 if(!root)return;
 const q=s=>root.querySelector(s),paid=q('#licensesTableBody'),trial=q('#trialAccessTableBody'),filters=q('.ms-lic-filters');
 if(!paid||!trial||!filters)return;
 const media=matchMedia('(max-width:800px)');
 const node=(tag,cls,value)=>{const el=document.createElement(tag);el.className=cls;if(value!=null)el.textContent=value;return el;};
 const button=(title,run)=>{const b=node('button','lm-btn',title);b.type='button';b.addEventListener('click',run);return b;};
 const tabs=node('div','lm-tabs'),list=node('div','lm-list'),sheet=node('dialog','lm-sheet'),style=node('style','');
 const heading=node('h3','lm-title','Suscripciones y licencias');
 const caption=node('small','lm-count');caption.setAttribute('aria-live','polite');
 const title=node('h3','','');title.id='lmSheetTitle';sheet.setAttribute('aria-labelledby',title.id);
 let mode=0;
 const names=['Todas','Licencias','Pruebas'];
 names.forEach((name,i)=>tabs.append(button(name,()=>{mode=i;render();})));
 for(const b of root.querySelectorAll('.ms-lic-table-tools button')){const text=b.id==='msLicenseExport'?'Exportar licencias comerciales':b.textContent.trim();b.setAttribute('aria-label',text);b.title=text;}
 q('.ms-lic-commercial>.panel-heading').prepend(heading);filters.before(tabs);
 // Wrap at word boundaries and keep a guarani amount (including its currency) together.
 function licensePdfWrap(value,width){
  const measure=text=>Array.from(text).reduce((sum,c)=>sum+(/[MW@%]/.test(c)?10:/[A-ZÁÉÍÓÚÑ]/.test(c)?8:/[ .,:il]/.test(c)?3:6),0);
  const words=String(value).normalize('NFC').trim().match(/Gs\.[\t \u00a0]*\d+(?:[.,]\d+)*|\S+/gi)||[];
  const isMoney=word=>/^Gs\.[\t \u00a0]*\d+(?:[.,]\d+)*$/i.test(word);
  const widest=Math.max(1,...words.filter(isMoney).map(measure));
  const size=Math.min(10,Math.max(8,Math.floor(width*10/widest)));
  const limit=width*10/size,lines=[];
  let line='';
  const flush=()=>{if(line){lines.push(line);line='';}};
  for(const word of words){
   if(measure(line+(line?' ':'')+word)<=limit){line+=(line?' ':'')+word;continue;}
   flush();
   if(measure(word)<=limit||isMoney(word)){line=word;continue;}
   // An uninterrupted long business name still needs a bounded line.
   for(const c of word){if(measure(line+c)>limit)flush();line+=c;}
  }
  flush();
  return {lines:lines.length?lines:[''],size};
 }
 function licensePdf(rows,date){
  const pages=[],xs=[32,234,389,499,598,700],widths=[194,148,100,91,94,115];
  const hex=v=>Array.from(String(v).normalize('NFC'),c=>(c==='—'?151:c.charCodeAt(0)>255?63:c.charCodeAt(0)).toString(16).padStart(2,'0')).join('');
  let page='',y;
  function line(x,at,s,size=10,font=1,color='0.11 0.11 0.24'){
   page+=color+' rg BT /F'+font+' '+size+' Tf '+x+' '+at+' Td <'+hex(s)+'> Tj ET\n';
  }
  function start(){
   page='0.08 0.07 0.22 rg 0 526 842 69 re f\n0.98 0.77 0.26 rg 26 543 3 34 re f\n0.92 0.91 0.99 rg 26 486 790 27 re f\n';
   line(40,560,'MATTSYSTEM',16,2,'1 1 1');line(40,540,'Licencias y pruebas  ·  '+date,11,1,'1 1 1');
   line(685,552,(rows.length-1)+' registros',11,2,'1 1 1');
   rows[0].forEach((s,i)=>line(xs[i],496,s,10,2));y=466;
  }
  function end(){line(32,20,'MATTSYSTEM   /   Administración',9);line(743,20,'Pág. '+(pages.length+1),9);pages.push(page);}
  start();
  rows.slice(1).forEach((row,index)=>{
   const cells=row.map((s,i)=>licensePdfWrap(s,widths[i]));
   const h=14+Math.max(...cells.map(cell=>cell.lines.length))*13;
   if(y-h<26){end();start();}
   if(index%2)page+='0.97 0.97 0.99 rg 26 '+(y-h+15)+' 790 '+h+' re f\n';
   cells.forEach((cell,i)=>cell.lines.forEach((s,j)=>line(xs[i],y-j*13,s,cell.size,i?1:2)));y-=h;
  });
  end();
 const objects=[null,'<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
 const kids=[];for(const stream of pages){const id=objects.length;kids.push(id+' 0 R');objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(id+1)+' 0 R >>','<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream');}
 objects[2]='<< /Type /Pages /Count '+pages.length+' /Kids ['+kids.join(' ')+'] >>';
 let pdf='%PDF-1.4\n',offsets=[0];for(let i=1;i<objects.length;i++){offsets.push(pdf.length);pdf+=i+' 0 obj\n'+objects[i]+'\nendobj\n';}
 const xref=pdf.length;pdf+='xref\n0 '+objects.length+'\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+objects.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
 return new TextEncoder().encode(pdf);
}

 // Store the small workbook as an uncompressed ZIP, without a remote script.
 function licenseExportAmounts(data,isTrial){
  if(isTrial)return ['','',''];
  return [data.licensePrice,data.licenseAddon,data.licensePaid].map(value=>{
   const n=Number(value);
   return value!==''&&Number.isFinite(n)&&n>=0?n:'';
  });
 }
 function licenseXlsx(rows){
  const esc=s=>String(s).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  const ns='http://schemas.openxmlformats.org/',main=ns+'spreadsheetml/2006/main',rel=ns+'officeDocument/2006/relationships';
  const relations=(kind,target)=>'<Relationships xmlns="'+ns+'package/2006/relationships"><Relationship Id="rId1" Type="'+rel+'/'+kind+'" Target="'+target+'"/></Relationships>';
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
   const ref=String.fromCharCode(65+j)+(i+1);
   return typeof v==='number'?'<c r="'+ref+'"><v>'+v+'</v></c>':'<c r="'+ref+'" t="inlineStr"><is><t>'+esc(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  const cols=[42,30,20,20,54,22,24,33,20].map((w,i)=>'<col min="'+(i+1)+'" max="'+(i+1)+'" width="'+w+'" customWidth="1"/>').join('');
  const files={
   '[Content_Types].xml':'<Types xmlns="'+ns+'package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
   '_rels/.rels':relations('officeDocument','xl/workbook.xml'),
   'xl/workbook.xml':'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Licencias y pruebas" sheetId="1" r:id="rId1"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':relations('worksheet','worksheets/sheet1.xml'),
   'xl/worksheets/sheet1.xml':'<worksheet xmlns="'+main+'"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>'+cols+'</cols><sheetData>'+data+'</sheetData><autoFilter ref="A1:I'+rows.length+'"/></worksheet>'
  };
  const encoder=new TextEncoder(),parts=[],directory=[];
  let offset=0,centralSize=0;
  const u16=n=>[n&255,n>>>8&255],u32=n=>[...u16(n),...u16(n>>>16)];
  for(const [path,xml] of Object.entries(files)){
   const name=encoder.encode(path),bytes=encoder.encode(xml);let crc=-1;
   for(const b of bytes){crc^=b;for(let i=0;i<8;i++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}
   const meta=[20,0,0,0,0,0,0,0,33,0,...u32(~crc),...u32(bytes.length),...u32(bytes.length),...u16(name.length),0,0];
   const header=new Uint8Array([80,75,3,4,...meta,...name]);
   const entry=new Uint8Array([80,75,1,2,20,0,...meta,...Array(10).fill(0),...u32(offset),...name]);
   parts.push(header,bytes);directory.push(entry);centralSize+=entry.length;offset+=header.length+bytes.length;
  }
  return new Blob([...parts,...directory,new Uint8Array([80,75,5,6,0,0,0,0,...u16(directory.length),...u16(directory.length),...u32(centralSize),...u32(offset),0,0])],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
 }

 const exportRows=[];
 const download=button('',()=>{
  if(!exportRows.length||!media.matches||!window.PanaderiaAuth?.user?.isPlatformAdmin)return;
  const close=button('×',()=>sheet.close());close.setAttribute('aria-label','Cerrar');
  const header=node('header','');title.textContent='Descargar listado';header.append(title,close);
  sheet.replaceChildren(header,node('span','',names[mode]+' · '+caption.textContent));
  for(const ext of ['pdf','xlsx'])sheet.append(button(ext==='pdf'?'Descargar PDF':'Descargar Excel (.xlsx)',()=>{
   const date=new Date().toLocaleDateString('sv-SE',{timeZone:'America/Asuncion'});
   const rows=[['Negocio','Plan y modalidad','Estado','Vencimiento','Precio','Pagado'],...exportRows.map(x=>x.slice(0,6))];
   const blob=ext==='pdf'?new Blob([licensePdf(rows,date)],{type:'application/pdf'}):licenseXlsx([[...rows[0],'Precio (Gs.)','Complemento mensual (Gs.)','Pagado (Gs.)'],...exportRows]);
   const a=node('a','');a.href=URL.createObjectURL(blob);a.download='MATTSYSTEM-licencias-'+date+'.'+ext;
   document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);sheet.close();
  }));
  const csv=q('#msLicenseExport');
  if(mode!==2&&!csv.disabled)sheet.append(button('CSV de licencias comerciales',()=>{sheet.close();csv.click();}));
  sheet.showModal();
 });
 download.classList.add('lm-download');download.setAttribute('aria-label','Descargar PDF o Excel');download.append(node('i','bi bi-download'));
 q('#msLicenseExport').before(download);
filters.after(list,caption);root.append(sheet);
 style.textContent=`
 #page-admin-licencias .ms-lic-lists .lm-download{display:none!important}
 #page-admin-licencias .ms-lic-lists :is(.lm-title,.lm-list,.lm-tabs,.lm-count){display:none}
 @media(max-width:800px){
 html body.platform-admin #page-admin-licencias[data-admin-reference] .ms-lic-lists.lm-ready :is(.ms-lic-trials,.ms-lic-commercial>.table-responsive,#msLicenseFilterCount,.ms-lic-commercial>.panel-heading>div:first-of-type){display:none!important}
 html body.platform-admin #page-admin-licencias[data-admin-reference] .ms-lic-lists.lm-ready .ms-lic-commercial{display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:10px}
 html body.platform-admin #page-admin-licencias[data-admin-reference] .lm-ready .ms-lic-commercial>.panel-heading{order:-1!important;padding:0!important;margin:0!important;border:none!important;display:flex!important;justify-content:space-between!important;align-items:center!important;flex-direction:row!important;flex-wrap:nowrap!important;gap:5px!important}
 #page-admin-licencias .lm-ready .ms-lic-table-tools{flex:0 0 auto!important;width:auto!important;flex-wrap:nowrap!important}
 html body.platform-admin #page-admin-licencias[data-admin-reference] .lm-ready .ms-lic-table-tools button{font-size:0!important;gap:0!important;padding:0!important;min-height:42px!important;width:42px!important;min-width:42px!important}
 #page-admin-licencias .lm-ready .ms-lic-table-tools button i{font-size:17px!important}
 #page-admin-licencias .lm-ready .lm-title{display:block;order:-2;margin:0!important;font-size:clamp(14px,4vw,17px)!important;line-height:1.22;min-width:0}
 #page-admin-licencias .lm-ready #msLicenseExport{display:none!important}
 #page-admin-licencias .lm-ready .ms-lic-table-tools .lm-download{display:grid!important;place-items:center;color:#fff!important;background:#5735b4!important}
 #page-admin-licencias .lm-ready .lm-download:disabled{opacity:.5}
 #page-admin-licencias .lm-ready .lm-card{border-left:3px solid #7653d3!important;background:#8b76cc08}
 #page-admin-licencias .lm-ready .lm-card .lm-btn{background:#8b76cc16;color:inherit}
 #page-admin-licencias .lm-ready .lm-card small{opacity:.86}
 #page-admin-licencias .lm-ready .lm-count{margin-top:-4px}
 
 #page-admin-licencias .lm-ready .lm-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3px;background:#8c79cd20;padding:3px;border-radius:12px}
 #page-admin-licencias .lm-ready .lm-list{display:grid;gap:8px;grid-template-columns:minmax(0,1fr)}
 #page-admin-licencias .lm-ready .lm-count{display:block;font-size:12px}
 #page-admin-licencias .lm-ready .lm-btn{color:inherit;border:0;background:transparent;border-radius:9px;font-size:12px;min-height:42px;min-width:0;font-weight:650;padding:4px}
 #page-admin-licencias .lm-ready .lm-btn[aria-pressed=true]{background:#5636b3;color:white}
 #page-admin-licencias .lm-ready .lm-card{display:grid;grid-template-columns:minmax(0,1fr) auto 42px;gap:4px;align-items:center;padding:11px 2px 11px 10px;border:1px solid #958bb84d;border-radius:13px}
 #page-admin-licencias .lm-card strong{font-size:14px;overflow-wrap:anywhere;display:block}
 #page-admin-licencias .lm-card small{display:block;font-size:12px;margin-top:4px;overflow-wrap:anywhere}
 #page-admin-licencias .lm-card .lm-dates{text-align:right;font-variant-numeric:tabular-nums}
 #page-admin-licencias .lm-card .lm-pill{display:inline-block;font:650 11px/1.3 system-ui;padding:4px 7px;border-radius:20px;background:#eeeaf9;color:#4f3887}
 #page-admin-licencias .lm-card .lm-active{background:#d7f7e8;color:#0d6445}
 #page-admin-licencias .lm-card .lm-due{background:#fff0c7;color:#805010}
 #page-admin-licencias .lm-card :is(.lm-expired,.lm-suspended,.lm-cancelled){background:#ffe4e7;color:#912342}
 #page-admin-licencias .lm-card .lm-btn{font-size:24px}
 #page-admin-licencias .lm-ready .lm-btn:focus-visible{outline:2px solid #ab83ff}
 }
 #page-admin-licencias dialog.lm-sheet{position:fixed;inset:auto 0 0;margin:0 auto;box-sizing:border-box;width:min(100%,520px);max-width:100%;max-height:85dvh;overflow:auto;padding:18px 18px calc(18px + env(safe-area-inset-bottom));border:0;border-radius:20px 20px 0 0;background:var(--ms-ui-surface,#fff);color:inherit;overflow-wrap:anywhere}
 #page-admin-licencias dialog.lm-sheet::backdrop{background:#10112f80}
 #page-admin-licencias .lm-sheet[open]{display:grid;gap:10px}
 #page-admin-licencias .lm-sheet header{display:flex;align-items:center;justify-content:space-between;gap:8px}
 #page-admin-licencias .lm-sheet h3{font-size:17px;margin:0}
 #page-admin-licencias .lm-sheet :is(.lm-btn,select){padding:9px 12px;min-height:44px;border:1px solid #988ec557;border-radius:10px;background:#9182d715;color:inherit;font-weight:600;font-size:14px}
 #page-admin-licencias .lm-sheet select{width:100%;color-scheme:light dark}
 #page-admin-licencias .lm-sheet .lm-danger{background:#ffe5e7;color:#9b2138}
 `;
 document.head.append(style);
 const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
 function open(row,sel,business,plan,isTrial){
  if(!row.isConnected||!media.matches)return;
  const header=node('header','');title.textContent=business;
  const close=button('×',()=>sheet.close());close.setAttribute('aria-label','Cerrar');header.append(title,close);
  sheet.replaceChildren(header,node('strong','',plan),node('span','','Vencimiento · '+row.cells[3].textContent));
  sheet.append(node('span','',(isTrial?'Tiempo restante · ':'Precio · ')+row.cells[4].textContent));
  for(const detail of row.cells[0].querySelectorAll('small,code'))sheet.append(node('small','',detail.textContent));
  const state=sel.cloneNode(true);state.className='';state.removeAttribute('data-id');state.value=sel.value;
  const label=node('label','','Cambiar estado');label.append(state);sheet.append(label);
  state.addEventListener('change',()=>{
   sheet.close();if(!row.isConnected||sel.disabled)return;
   sel.value=state.value;sel.dispatchEvent(new Event('change',{bubbles:true}));
  });
  for(const action of row.querySelectorAll('button')){
   const b=button(action.textContent.trim(),()=>{sheet.close();if(action.isConnected&&!action.disabled)action.click();});
   b.disabled=action.disabled;
   if(action.matches('.license-delete'))b.classList.add('lm-danger');
   sheet.append(b);
  }
  sheet.showModal();
 }
 function render(){
  if(sheet.open)sheet.close();
  list.replaceChildren();exportRows.length=0;
  const mobile=media.matches&&window.PanaderiaAuth?.user?.isPlatformAdmin===true;
  root.classList.toggle('lm-ready',mobile);
  if(!mobile)return;
  Array.from(tabs.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(mode===i)));
  const term=norm(q('#msLicenseFilter').value),filter=q('#msLicenseStatusFilter').value;
  let count=0;
  for(const table of [paid,trial]){
   const isTrial=table===trial;
   if(mode===(isTrial?1:2))continue;
   for(const row of table.rows){
    const sel=row.querySelector('.license-status');
    if(!sel){
     if(row.querySelector('.text-danger')||/Cargando/.test(row.textContent))list.append(node('small','',row.textContent));
     continue;
    }
    const business=row.querySelector('.ms-lic-business strong').textContent;
    const plan=[row.cells[1].firstChild.textContent,isTrial?'Prueba gratuita':row.cells[1].querySelector('small')?.textContent].filter(Boolean).join(' · ');
    if(isTrial&&((filter&&sel.value!==filter)||(term&&!norm(business+' '+plan).includes(term))))continue;
    const card=node('article','lm-card'),info=node('div',''),dates=node('div','lm-dates');
    info.append(node('strong','',business),node('small','',plan));
    const due=row.querySelector('.ms-lic-due'),state=sel.dataset.state||sel.value;
    const label=due?'Por vencer':isTrial&&state==='active'?'En prueba':sel.selectedOptions[0]?.textContent||state;
    dates.append(node('span','lm-pill lm-'+(due?'due':isTrial&&state==='active'?'trial':state),label),node('small','',row.cells[3].textContent));
    if(isTrial&&state==='active')dates.append(node('small','',row.cells[4].textContent));
    const more=button('⋮',()=>open(row,sel,business,plan,isTrial));more.setAttribute('aria-label','Detalles y acciones de '+business);
    const price=isTrial?'Gratuita':row.cells[4].textContent;
    const collected=row.querySelector('.ms-lic-row-details small:last-child')?.textContent.replace(/^Pagado: */,'')||'';
    const values=licenseExportAmounts(row.dataset,isTrial);
    exportRows.push([business,plan,label,row.cells[3].textContent,price,collected,...values]);
    card.append(info,dates,more);list.append(card);count++;
   }
  }
  if(!list.childElementCount)list.append(node('small','','Sin resultados para esta selección.'));
  download.disabled=!count;
  caption.textContent=count+' '+(count===1?'registro':'registros');
 }
 const observer=new MutationObserver(render);
 for(const table of [paid,trial])observer.observe(table,{childList:true});
 media.addEventListener('change',render);
 window.addEventListener('panaderia:logout',()=>{mode=0;exportRows.length=0;sheet.close();sheet.replaceChildren();list.replaceChildren();});
 window.addEventListener('panaderia:pagenavigate',()=>{if(sheet.open)sheet.close();});
 render();
})();

// Keep the scrollable area aligned with visible controls, including wrapped labels.
(()=>{
 const root=document.documentElement,header=document.querySelector('.account-topbar');
 const shortcuts=document.getElementById('msMobileShortcuts');
 if(!root||(!header&&!shortcuts))return;
 function measure(){
  const set=(name,el)=>{
   const px=Math.ceil(el?.getBoundingClientRect().height||0)+'px';
   if(root.style.getPropertyValue(name)!==px)root.style.setProperty(name,px);
  };
  set('--ms-bar',shortcuts);set('--ms-head',header);
 }
 if(window.ResizeObserver){
  const observer=new ResizeObserver(measure);
  for(const el of [header,shortcuts])if(el)observer.observe(el);
 }else{
  for(const event of ['focusin','focusout','panaderia:pagenavigate','panaderia:authenticated'])
   window.addEventListener(event,()=>requestAnimationFrame(measure));
 }
 window.addEventListener('resize',measure,{passive:true});
 window.addEventListener('pageshow',measure);
 measure();
})();
// Manual fullscreen stays accessible in the account menu even on older PWA installs.
(()=>{
 const panel=document.getElementById('accountMenuPanel');
 const anchor=document.getElementById('accountProfileButton');
 if(!panel||!anchor||document.getElementById('msFullscreenToggle'))return;
 const root=document.documentElement;
 const button=document.createElement('button'),icon=document.createElement('i'),label=document.createElement('span');
 const hint=document.createElement('p');
 button.id='msFullscreenToggle';button.type='button';button.className='account-action';
 icon.setAttribute('aria-hidden','true');button.append(icon,label);
 hint.id='msScreenMessage';hint.hidden=true;hint.setAttribute('role','status');
 hint.style.cssText='font-size:13px;line-height:1.4;margin:0 8px 8px;overflow-wrap:anywhere';
 const settings=document.getElementById('msAccountSettingsBody');
 if(settings)settings.append(button,hint);else anchor.after(button,hint);
 const native=()=>document.fullscreenElement||document.webkitFullscreenElement;
 const installed=window.matchMedia?.('(display-mode: fullscreen)');
 let timer;
 function explain(message){
  clearTimeout(timer);hint.textContent=message;hint.hidden=!message;
  if(message)timer=setTimeout(()=>{hint.hidden=true;hint.textContent=''},5000);
 }
 function sync(){
  const active=!!native();
  icon.className=active?'bi bi-fullscreen-exit':'bi bi-fullscreen';
  label.textContent=active?'Salir de pantalla completa':'Pantalla completa';
  button.setAttribute('aria-pressed',String(active));
 }
 for(const event of ['fullscreenchange','webkitfullscreenchange'])document.addEventListener(event,sync);
 window.addEventListener('pageshow',sync);
 button.addEventListener('click',async()=>{
  explain('');
  const exit=native();
  const method=exit?(document.exitFullscreen||document.webkitExitFullscreen):(root.requestFullscreen||root.webkitRequestFullscreen);
  if(!exit&&installed?.matches){
   explain('El celular abrió la app en pantalla completa. Para ver la barra, abrí MATTSYSTEM en Chrome mientras se actualiza la instalación.');
   return;
  }
  if(!method){explain('Este navegador no permite cambiar la pantalla completa.');return}
  try{
   if(exit)await method.call(document);
   else await method.call(root);
   sync();
   if(!panel.hidden)document.getElementById('accountMenuToggle')?.click();
  }catch(_){
   sync();explain('El navegador no permitió cambiar la pantalla. Probá desde una pestaña de Chrome.');
  }
 });
 sync();
})();

/* MATTSYSTEM V1 — administrator shell. Presentation only; original links and account actions remain authoritative. */
(()=>{
 'use strict';
 const q=(s,r=document)=>r.querySelector(s);
 const body=document.body,side=q('#sidebar'),nav=side?.querySelector('.nav-menu'),main=q('.main-content'),header=main?.querySelector('.topbar.account-topbar'),content=main?.querySelector('.page-content'),toggle=q('#menuToggle'),backdrop=q('#sidebarBackdrop');
 if(!side||!nav||!main||!header||!content||!toggle||!backdrop||q('#msAdminV1Dock'))return;
 const authorized=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true&&body.classList.contains('platform-admin')&&!body.classList.contains('admin-support-mode')&&!body.classList.contains('auth-locked');
 const mobile=window.matchMedia('(max-width:767.98px)');
 const scope='html body.platform-admin[data-ms-admin-v1][data-ms-admin-v1]:not(.admin-support-mode):not(.auth-locked)';
 const css=document.createElement('style');css.id='ms-admin-v1-shell';
 css.textContent=[
 scope+'{--av1-paper:#fff;--av1-ink:#23223e;--av1-muted:#66677e;--av1-line:#e3e4ed;--av1-purple:#5942af;--av1-soft:#efebff;--av1-bg:#f4f5fa;--av1-gold:#e9c16a}',
 scope.replace('html','html[data-mattsystem-theme="dark"]')+'{--av1-paper:#232641;--av1-ink:#f5f3ff;--av1-muted:#c3c2d9;--av1-line:#3b3d59;--av1-purple:#d0c3ff;--av1-soft:#383052;--av1-bg:#14162b}',
 '#msAdminV1Dock,#msAdminV1Close,#msAdminV1SidebarLabel,#msAdminV1Home{display:none}',
 scope+' .topbar.account-topbar .breadcrumb-label{display:flex!important;align-items:center!important;gap:8px!important;flex:1 1 auto!important;min-width:0!important;overflow:visible!important}',
 scope+' .topbar.account-topbar #breadcrumbCurrent{position:absolute!important;width:1px!important;height:1px!important;clip-path:inset(50%)!important;overflow:hidden!important;white-space:nowrap!important}',
 scope+' #msAdminV1Home{display:flex;align-items:center;gap:7px;min-height:44px;min-width:0;max-width:100%;padding:0 2px;border:0;background:transparent;color:#fff;font:750 14px/1.15 system-ui;letter-spacing:.015em;cursor:pointer;white-space:nowrap}',
 scope+' #msAdminV1Home img{display:block;width:33px;height:33px;border-radius:8px;flex:none}',
 scope+' #msAdminV1Home span{display:inline-block!important;color:#fff!important;min-width:0;white-space:nowrap}',
 scope+' #msAdminV1Home:disabled{opacity:.65;cursor:default}',
 scope+' #msAdminV1Home:focus-visible{outline:2px solid var(--av1-gold);outline-offset:2px;border-radius:8px}',
 scope+' .app-shell>.main-content{background:var(--av1-bg)!important;color:var(--av1-ink);padding-top:var(--av1-header-height,72px)!important}',
 scope+' .app-shell>.main-content>.topbar.account-topbar{position:fixed!important;inset:0 var(--av1-main-right,0px) auto var(--av1-main-left,0px)!important;width:auto!important;box-sizing:border-box!important;margin:0!important;z-index:1010!important;background:linear-gradient(110deg,#191b3a,#393478 65%,#5942af)!important;border-bottom:2px solid var(--av1-gold)!important;color:#fff!important;box-shadow:0 3px 10px #181a3830!important}',
 scope+' .topbar.account-topbar :is(#breadcrumbCurrent,#topbarCurrentDate){color:#fff!important}',
 scope+' .topbar.account-topbar #topbarCurrentDate{background:transparent!important;border-color:#ffffff30!important}',
 scope+' .topbar.account-topbar #globalMonthPicker{display:none!important}',
 '@media(min-width:768px){'+
 scope+' .topbar.account-topbar{display:flex!important;flex-wrap:nowrap!important;gap:8px!important;padding-inline:12px!important}'+
 scope+' .topbar.account-topbar .breadcrumb-label{flex:1 1 auto!important;min-width:max-content!important;margin:0!important}'+
 scope+' .topbar.account-topbar .topbar-actions{display:flex!important;flex:0 0 auto!important;flex-wrap:nowrap!important;gap:6px!important;margin-left:auto!important}'+
 scope+' #msAdminV1Home{flex:0 0 auto;max-width:none}'+
 scope+' #msAdminV1Home span{flex:none}'+
 '}',
 '@media(min-width:768px) and (max-width:1199px){'+
 scope+' .topbar.account-topbar #topbarCurrentDate{display:none!important}'+
 scope+' .topbar.account-topbar #accountMenuToggle :is(.account-trigger-label,.user-chevron){display:none!important}'+
 scope+' .topbar.account-topbar #accountMenuToggle{width:44px!important;min-width:44px!important;padding:0!important;justify-content:center!important}'+
 '}',

 scope+' .topbar.account-topbar :is(#menuToggle,#msOwnerSearch,#msOwnerSidebar,#msOwnerBell,#accountMenuToggle){color:white!important;background:#ffffff13!important;border:1px solid #ffffff40!important;border-radius:9px!important}',
 scope+' .topbar.account-topbar #accountMenuToggle .avatar{background:#5b49a9!important;border:1px solid var(--av1-gold)!important;color:white!important}',
 scope+' #accountMenuPanel{background:var(--av1-paper)!important;color:var(--av1-ink)!important;border:1px solid var(--av1-line)!important;border-radius:12px!important;max-height:calc(100dvh - 76px)!important;overflow-y:auto!important}',
 scope+' #accountMenuPanel :is(.account-action,.account-menu-identity){color:var(--av1-ink)!important;background:var(--av1-paper)!important;border-radius:8px!important;min-height:42px}',
 scope+' #accountMenuPanel :is(.account-menu-heading,.account-group-label,.account-identity-copy small){color:var(--av1-muted)!important}',
 scope+' #accountMenuPanel .account-action:hover{background:var(--av1-soft)!important}',
 scope+' .app-shell #sidebar.sidebar{background:var(--av1-paper)!important;color:var(--av1-ink)!important;border-right:1px solid var(--av1-line)!important;box-shadow:4px 0 18px #191b3a12!important;padding:10px 8px max(8px,env(safe-area-inset-bottom))!important;overflow:hidden!important}',
 scope+' #sidebar .brand{display:flex!important;flex-direction:row!important;align-items:center!important;flex:0 0 auto!important;min-width:0!important;margin:0 0 8px!important;padding:4px!important;justify-content:flex-start!important;gap:8px!important;min-height:47px!important}',
 scope+' #sidebar .brand::before,'+scope+' #sidebar .brand::after{content:none!important;display:none!important}',
 scope+' #sidebar .brand-mark{width:34px!important;height:34px!important;min-width:34px!important;flex:0 0 34px!important}',
 scope+' #sidebar .brand-mark img{width:34px!important;height:34px!important;border-radius:9px!important}',
 scope+' #sidebar #msAdminV1SidebarLabel{display:block!important;flex:0 0 auto!important;font-size:14px!important;font-weight:800;color:var(--av1-ink)!important;min-width:0;white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important}',
 scope+' #sidebar .sidebar-label{display:none!important}',
 scope+' #sidebar .nav-menu{display:flex!important;flex-direction:column!important;flex:1 1 auto!important;max-height:none!important;min-height:0!important;gap:1px!important;padding:0!important;overflow-y:auto!important;overflow-x:hidden!important;scrollbar-width:thin!important}',
 scope+' #sidebar .admin-nav-section-heading:not([hidden]){display:block!important;flex:0 0 auto!important;min-width:0!important;color:var(--av1-muted)!important;font:750 10.5px/1.4 system-ui!important;text-transform:uppercase;letter-spacing:.055em;margin:9px 0 2px!important;padding:9px 8px 3px!important;border-top:1px solid var(--av1-line)!important;overflow-wrap:break-word}', 
 scope+' #sidebar .admin-nav-section-heading:first-child{border-top:0!important;margin-top:0!important;padding-top:3px!important}',
 scope+' #sidebar .admin-nav-group{gap:1px!important;min-width:0!important;flex:0 0 auto!important}',
 scope+' #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle):not([hidden]){align-items:center!important;min-height:38px!important;height:auto!important;gap:8px!important;padding:6px 8px!important;line-height:1.22!important;font-size:13px!important;font-weight:620!important;letter-spacing:0!important;text-transform:none!important;color:var(--av1-ink)!important;background:transparent!important;border:0!important;border-radius:7px!important;white-space:normal!important;text-align:left!important;min-width:0!important;box-shadow:none!important}',
 scope+' #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle) i{color:var(--av1-purple)!important;width:17px!important;flex:0 0 17px!important;font-size:16px!important;text-align:center}',
 scope+' #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle) span:not(.nav-count){min-width:0!important;overflow-wrap:break-word!important;word-break:normal!important}',
 scope+' #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle):is(.active,[aria-current="page"],:hover,:focus-visible){background:var(--av1-soft)!important;color:var(--av1-purple)!important;box-shadow:none!important}',
 scope+' #sidebar .admin-nav-group__items{gap:1px!important;margin:0!important;padding:0!important;border:0!important}',
 scope+' #sidebar .admin-nav-group__items[hidden],'+scope+' #sidebar .nav-menu [hidden],'+scope+' #sidebar .nav-menu a[data-page-link^="admin-equipo-"],'+scope+' #sidebar .nav-menu [data-admin-nav-group="Preferencias y ayuda"]{display:none!important}',
 scope+' #sidebar .sidebar-help{display:none!important}',
 scope+' #sidebar .sidebar-bottom{border-top:1px solid var(--av1-line);padding:6px 2px 0!important;min-height:0!important}',
 scope+' .page-content{padding-top:14px!important}',
 scope+' .page-content .page-view>.page-heading{border-radius:12px!important;box-shadow:0 2px 9px #191b3a0a!important;margin-bottom:12px!important}',
 scope+' .page-content .page-view>.page-heading h1{font-size:clamp(20px,2.3vw,28px)!important;line-height:1.2!important}',
 scope+' .page-content .page-view :is(.panel,.summary-card,.content-panel,.stat-card){border-radius:12px!important}',
 scope+' :is(#msAdminV1Dock,#msAdminV1Close,#sidebar) button:focus-visible{outline:2px solid var(--av1-gold)!important;outline-offset:-2px!important}',
 '@media(max-width:767.98px){'+
 scope+' .topbar.account-topbar{gap:5px!important;padding-inline:8px!important}'+
 scope+' .topbar.account-topbar .breadcrumb-label{gap:0!important}'+
 scope+' .topbar.account-topbar #topbarCurrentDate{display:none!important}'+
 scope+' #msAdminV1Home{gap:5px;font-size:clamp(10px,3vw,14px);padding:0}'+
 scope+' #msAdminV1Home img{width:clamp(26px,8vw,33px);height:clamp(26px,8vw,33px)}'+
 scope+' .app-shell #sidebar.sidebar{width:min(74vw,300px)!important;height:100dvh!important;max-width:74vw!important;transform:translateX(-105%)!important;z-index:1040!important}'+
 scope+' .app-shell #sidebar.sidebar.open{transform:translateX(0)!important}'+
 scope+' #sidebar .brand{padding-right:40px!important}'+
 scope+' #sidebar #msAdminV1SidebarLabel{font-size:clamp(12px,3.4vw,14px)!important}'+
 scope+' #msAdminV1Close{display:grid;place-items:center;position:absolute;top:10px;right:8px;border:1px solid var(--av1-line);background:var(--av1-soft);color:var(--av1-ink);width:36px;height:36px;border-radius:8px;font-size:20px}'+
 scope+' #sidebar .nav-menu :is(.nav-link,.admin-nav-group__toggle):not([hidden]){font-size:13px!important;min-height:40px!important;padding:6px 8px!important;gap:8px!important}'+
 scope+' #sidebar .nav-menu .admin-nav-group__chevron{width:11px!important;flex-basis:11px!important;font-size:11px!important}'+
 scope+' .page-content{padding:12px 10px calc(76px + env(safe-area-inset-bottom))!important}'+
 scope+' #msMobileShortcuts#msMobileShortcuts#msMobileShortcuts{display:none!important}'+
 scope+' #msAdminV1Dock:not([hidden]){display:flex;position:fixed;inset:auto 0 0;z-index:1005;align-items:stretch;justify-content:space-around;gap:2px;background:#191b3a;border-top:2px solid var(--av1-gold);padding:4px 5px calc(4px + env(safe-area-inset-bottom));min-height:58px;box-shadow:0 -3px 15px #191b3a25}'+
 scope+' #msAdminV1Dock button{display:flex;flex:1;min-width:0;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:46px;border:0;border-radius:8px;background:transparent;color:#f0edff;font:650 10px/1.2 system-ui;text-align:center;padding:3px 1px}'+
 scope+' #msAdminV1Dock button i{font-size:19px;line-height:1.1}'+
 scope+' #msAdminV1Dock button[aria-current="page"]{background:#4b3c88;color:#f4d287}'+
 scope+' #msAdminV1Dock button span{max-width:100%;overflow-wrap:anywhere}'+
 '}'
 ].join('\n');
 document.head.append(css);
 const make=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el;};
 const brand=q('.brand',side);
 const headerBrand=make('button');headerBrand.id='msAdminV1Home';headerBrand.type='button';headerBrand.hidden=true;
 const headerLogo=make('img');headerLogo.src='/icons/icon.svg?v=4';headerLogo.alt='';headerBrand.append(headerLogo,make('span',null,'MATTSYSTEM'));
 header.querySelector('.breadcrumb-label')?.prepend(headerBrand);
 if(brand){const label=make('span',null,'MATTSYSTEM');label.id='msAdminV1SidebarLabel';brand.append(label);}
 const close=make('button',null,'×');close.id='msAdminV1Close';close.type='button';close.setAttribute('aria-label','Cerrar menú');side.prepend(close);
 const dock=make('nav');dock.id='msAdminV1Dock';dock.hidden=true;dock.setAttribute('aria-label','Accesos de administración');main.append(dock);
 const shortcuts=[['admin-inicio','Inicio','bi-house-door'],['admin-panaderias','Negocios','bi-shop-window'],['admin-licencias','Suscripciones','bi-file-earmark-lock'],['admin-usuarios','Usuarios','bi-people'],['admin-agenda','Agenda','bi-calendar3']];
 function linkFor(key){
  // Agenda is a dialog rather than a route; its existing license guard is authoritative.
  if(key==='admin-agenda'&&!q('#msSalesAgenda'))return null;
  const link=q('[data-page-link="'+(key==='admin-agenda'?'admin-licencias':key)+'"]',nav);
  return link&&!link.matches('[hidden],.d-none,.disabled,[aria-hidden=true],[aria-disabled=true]')&&!link.closest('.admin-nav-group[hidden]')?link:null;
 }
 function go(key){if(!authorized())return;const link=linkFor(key);if(!link)return;if(key==='admin-agenda'){if(mobile.matches)window.dispatchEvent(new Event('panaderia:open-admin-agenda'));return;}link.click();}
 function changeDrawer(open){if(!authorized()||!mobile.matches)return;if(side.classList.contains('open')!==open)toggle.click();}
 close.addEventListener('click',()=>{changeDrawer(false);toggle.focus({preventScroll:true});});
 brand?.addEventListener('click',e=>{if(!authorized())return;e.preventDefault();e.stopImmediatePropagation();go('admin-inicio');},true);
 headerBrand.addEventListener('click',()=>go('admin-inicio'));
 // Sticky is unreliable inside the shared overflow-constrained shell. Keep
 // the platform header viewport-fixed and reserve its *actual* responsive
 // height in the workspace, including safe areas and wrapped labels.
 function measureHeader(){
  if(!authorized()||!body.hasAttribute('data-ms-admin-v1'))return;
  const rect=main.getBoundingClientRect(),vw=document.documentElement.clientWidth;
  const values={'--av1-main-left':Math.max(0,rect.left),'--av1-main-right':Math.max(0,vw-rect.right),'--av1-header-height':Math.ceil(header.getBoundingClientRect().height)};
  for(const [key,value] of Object.entries(values)){
   const px=value+'px';
   if(main.style.getPropertyValue(key)!==px)main.style.setProperty(key,px);
  }
 }
 if(window.ResizeObserver){
  const observer=new ResizeObserver(measureHeader);observer.observe(header);observer.observe(main);
 }
 window.addEventListener('resize',measureHeader,{passive:true});
 let signature='',scheduled=false;
 function sync(){
  scheduled=false;const active=authorized();
  if(active)body.dataset.msAdminV1='true';else delete body.dataset.msAdminV1;
  headerBrand.hidden=!active;headerBrand.disabled=!active||!linkFor('admin-inicio');
  const homeLabel=({en:'MATTSYSTEM — Back to Home',pt:'MATTSYSTEM — Voltar ao início',gn:'MATTSYSTEM — Ejevy ñepyrũme'})[document.documentElement.lang.split('-')[0]]||'MATTSYSTEM — Volver a Inicio';
  headerBrand.setAttribute('aria-label',homeLabel);headerBrand.title=homeLabel;
  if(!active){dock.hidden=true;signature='';dock.replaceChildren();for(const key of ['--av1-main-left','--av1-main-right','--av1-header-height'])main.style.removeProperty(key);return;}
  measureHeader();
  const links=shortcuts.map(([key,label,icon])=>[key,label,icon,linkFor(key)]).filter(x=>x[3]);
  const isCurrent=(key,link)=>key!=='admin-agenda'&&(link.classList.contains('active')||link.getAttribute('aria-current')==='page');
  const next=JSON.stringify(links.map(([key,label,icon,link])=>[key,isCurrent(key,link)]));
  if(next!==signature){signature=next;dock.replaceChildren(...links.map(([key,label,icon,link])=>{const b=make('button');b.type='button';b.dataset.msAdminV1Key=key;const i=make('i','bi '+icon);i.setAttribute('aria-hidden','true');b.append(i,make('span',null,label));if(key==='admin-agenda'){b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-controls','msSalesAgenda');}else if(isCurrent(key,link))b.setAttribute('aria-current','page');b.addEventListener('click',()=>go(key));return b;}));}
  dock.hidden=!links.length;
 }
 function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(sync);}}
 new MutationObserver(schedule).observe(body,{attributes:true,attributeFilter:['class']});
 new MutationObserver(schedule).observe(nav,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','class','aria-hidden','aria-current','aria-disabled']});
 new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
 for(const event of ['panaderia:authenticated','panaderia:pagenavigate','hashchange','pageshow'])window.addEventListener(event,schedule);
 Promise.resolve(window.PanaderiaAuthReady).then(schedule).catch(()=>{});
 let start=null,ignoredClickUntil=0,ignoredTarget=null;
 const blocked=()=>!!q('.modal.show,dialog[open],#accountMenuPanel:not([hidden])');
 const editable=()=>document.activeElement?.matches('input:not([type=button]):not([type=checkbox]):not([type=radio]),textarea,[contenteditable=true]');
 const horizontal=el=>{for(let n=el;n&&n!==content&&n!==side;n=n.parentElement){if(n.scrollWidth>n.clientWidth+5&&/(auto|scroll)/.test(getComputedStyle(n).overflowX))return true;}return false;};
 document.addEventListener('touchstart',e=>{start=null;if(!authorized()||!mobile.matches||e.touches.length!==1||blocked()||editable()||!(e.target instanceof Element)||horizontal(e.target)||e.target.closest('input,textarea,select,[contenteditable],.table-responsive,.carousel,[data-no-swipe],dialog,.modal')||(window.visualViewport&&window.visualViewport.scale!==1))return;const t=e.touches[0],open=side.classList.contains('open');if(open?!side.contains(e.target):(!content.contains(e.target)||t.clientX<18||t.clientX>Math.min(240,innerWidth*.55)))return;start={id:t.identifier,x:t.clientX,y:t.clientY,open,locked:false,target:e.target.closest('button,a,[role=button]')};},{capture:true,passive:true});
 document.addEventListener('touchmove',e=>{const s=start;if(!s)return;if(!authorized()||!mobile.matches||blocked()||e.touches.length!==1||s.open!==side.classList.contains('open')){start=null;return;}const t=e.touches[0];if(t.identifier!==s.id){start=null;return;}const dx=t.clientX-s.x,dy=t.clientY-s.y,directed=s.open?-dx:dx;if(!s.locked){if((Math.abs(dy)>15&&Math.abs(dy)>=Math.abs(dx)*.8)||directed < -14){start=null;return;}if(directed>=18&&directed>=Math.abs(dy)*1.55)s.locked=true;}if(s.locked&&e.cancelable)e.preventDefault();},{capture:true,passive:false});
 document.addEventListener('touchend',e=>{const s=start;start=null;if(!s||!authorized()||blocked()||!mobile.matches||s.open!==side.classList.contains('open'))return;const t=Array.from(e.changedTouches).find(t=>t.identifier===s.id);if(!t)return;const dx=t.clientX-s.x,dy=t.clientY-s.y,directed=s.open?-dx:dx;if(directed<55||directed<Math.abs(dy)*1.6)return;ignoredClickUntil=performance.now()+400;ignoredTarget=s.target;changeDrawer(!s.open);},{capture:true,passive:true});
 document.addEventListener('touchcancel',()=>{start=null;},{capture:true,passive:true});
 document.addEventListener('click',e=>{if(!authorized()||performance.now()>=ignoredClickUntil||!ignoredTarget||!(e.target instanceof Element))return;if(e.target.closest('button,a,[role=button]')===ignoredTarget){e.preventDefault();e.stopImmediatePropagation();}},{capture:true});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&authorized()&&mobile.matches&&side.classList.contains('open'))changeDrawer(false);});
 sync();
})();

/* MATTSYSTEM V1 — uniform administrator workspaces. Only the authenticated platform shell is affected. */
(()=>{
 'use strict';
 if(document.getElementById('ms-admin-v1-workspaces'))return;
 const root='html body.platform-admin[data-ms-admin-v1][data-ms-admin-v1]:not(.admin-support-mode):not(.auth-locked)';
 const page=root+' .page-content .page-view:is([id^="page-admin-"],#page-administracion,#page-reportes-globales,#page-salud-sistema,#page-actividad,#page-seguridad,#page-accesos-rapidos,#page-novedades)';
 const heading=':is(.page-heading,.nine-hero,.admin-welcome,.ms-home-hero)';
 const home=page+'#page-admin-inicio';
 const css=document.createElement('style');css.id='ms-admin-v1-workspaces';
 const rules=[
  [page,'--m8-banner:linear-gradient(120deg,#302952,#39315b);--m8-gold:var(--av1-gold);--m8-primary:#5942af;--m8-accent:var(--av1-purple);--m8-soft:var(--av1-soft);--m8-line:var(--av1-line);--m8-card:var(--av1-paper);--m8-ink:var(--av1-ink);--m8-muted:var(--av1-muted);--nine-surface:var(--av1-paper);--nine-text:var(--av1-ink);--nine-line:var(--av1-line);--nine-muted:var(--av1-muted);--nine-accent:var(--av1-purple);--nine-blue:var(--av1-purple);--cc-card:var(--av1-paper);--cc-line:var(--av1-line);--cc-ink:var(--av1-ink);--cc-muted:var(--av1-muted);--cc-soft:var(--av1-soft);color:var(--av1-ink);min-width:0;max-width:100%'],
  [page+'>'+heading+', '+page+' .cc-shell>.cc-heading','background:var(--m8-banner)!important;border:0!important;border-radius:12px!important;color:#fff!important;position:relative;min-height:0!important;padding:13px 15px 13px 25px!important;margin:0 0 12px!important;gap:10px!important;box-shadow:none!important'],
  [page+'>'+heading+'::before, '+page+' .cc-shell>.cc-heading::before','content:"";position:absolute;left:10px!important;top:12px!important;bottom:12px!important;width:3px!important;height:auto!important;transform:none!important;border-radius:3px;background:var(--av1-gold)!important;pointer-events:none'],
  [page+'>'+heading+'::after','content:none!important'],
  [page+'>'+heading+' :is(h1,.nine-hero-heading strong), '+page+' .cc-heading h1','font-size:clamp(21px,2.2vw,27px)!important;line-height:1.18!important;letter-spacing:-.015em!important;font-weight:750!important;color:white!important;margin:0!important;overflow-wrap:anywhere'],
  [page+'>'+heading+' :is(.eyebrow,.nine-hero-kicker,.admin-welcome-kicker,.ms-home-kicker)','font-size:10px!important;font-weight:750!important;line-height:1.3!important;letter-spacing:.045em!important;color:var(--av1-gold)!important;margin:0 0 4px!important'],
  [page+'>'+heading+' :is(.page-subtitle,.nine-hero-copy p,.ms-home-hero small), '+page+' .cc-heading p','font-size:13px!important;line-height:1.4!important;color:#eeeaff!important;margin:5px 0 0!important;max-width:72ch'],
  [page+'>'+heading+' :is(.heading-page-icon,.nine-hero-heading i), '+page+' .ms-home-hero h1 span','color:var(--av1-gold)!important'],
  [page+'>'+heading+' :is(.btn,.mai-status-link):not(.btn-danger)','border:1px solid #ffffff70!important;color:#fff!important;background:#ffffff16!important;min-height:40px!important;border-radius:8px!important'],
  [page+' > .nine-hero .nine-hero-art, '+page+' > .nine-hero .nine-hero-checks','display:none!important'],
  [page+' > .nine-hero','grid-template-columns:minmax(0,1fr)!important;align-items:center!important'],
  [page+' > .nine-hero .nine-hero-copy','min-width:0!important;max-width:100%!important'],
  [page+' :is(.panel,.settings-card,.nine-panel,.ms-home-panel,.cc-card,.ms-sec-card,.health-deploy-card)','border-radius:10px!important;border-color:var(--av1-line)!important;box-shadow:none!important;min-width:0!important;max-width:100%'],
  [page+' :is(.panel,.settings-card,.nine-panel,.ms-home-panel,.cc-card,.ms-sec-card,.health-deploy-card):not(.income-card,.expense-card,.profit-card,.pending-card)','background-color:var(--av1-paper)!important;color:var(--av1-ink)'],
  [page+' :is(.summary-card,.ms-home-kpi,.nine-metric,.cc-kpi)','border-radius:10px!important;border-color:var(--av1-line)!important;min-width:0!important;box-shadow:none!important;font-variant-numeric:tabular-nums'],
  [page+' :is(.ms-home-kpi,.nine-metric,.cc-kpi)','background-color:var(--av1-paper)!important;color:var(--av1-ink)'],
  [page+' :is(.summary-grid,.nine-metrics,.ms-home-kpis,.cc-kpis,.nine-workspace,.ms-home-panels)','gap:10px!important;min-width:0!important'],
  [page+' :is(.panel-heading,.section-title,.nine-panel-title,.ac-directory-heading,.ac-overview-heading,.admin-overview-heading)','gap:8px!important;min-width:0!important;margin-bottom:10px!important'],
  [page+' :is(.panel-heading,.section-title,.ac-directory-heading,.ac-overview-heading,.admin-overview-heading) :is(h2,h3), '+page+' .nine-panel-title','color:var(--av1-ink)!important;font-size:16px!important;font-weight:750!important;line-height:1.3!important;overflow-wrap:anywhere'],
  [page+' :is(.panel-heading,.section-title,.ac-directory-heading,.ac-overview-heading,.admin-overview-heading) p','color:var(--av1-muted)!important;font-size:13px!important;line-height:1.4!important'],
  [page+' :is(.nine-action,.nine-panel-title) i','color:var(--av1-purple)!important'],
  [page+' :is(.form-control,.form-select):not([type="checkbox"],[type="radio"],[type="range"],[type="color"])','color:var(--av1-ink)!important;background-color:var(--av1-paper)!important;border:1px solid var(--av1-line)!important;border-radius:8px!important;max-width:100%;min-width:0;min-height:42px;font-size:14px!important;box-shadow:none!important'],
  [page+' :is(.form-control,.form-select):not([type="checkbox"],[type="radio"],[type="range"],[type="color"]):focus','border-color:var(--av1-purple)!important;outline:2px solid var(--av1-purple)!important;outline-offset:0!important'],
  [page+' :is(.form-control,.form-select)::placeholder','color:var(--av1-muted)!important;opacity:1'],
  [page+' :is(.form-control,.form-select):is(:disabled,[readonly])','background-color:var(--av1-bg)!important'],
  [page+' :is(.form-control,.form-select):is(.is-invalid,[aria-invalid="true"])','border-color:#c43c57!important'],
  [page+' :is(.btn-bakery,.cc-primary):not(:disabled,.btn-danger,.btn-outline-danger)','background-color:#5942af!important;color:#fff!important;border-color:#5942af!important;border-radius:8px!important'],
  [page+' :is(.btn-outline-bakery,.nine-action):not(:disabled,.btn-danger,.btn-outline-danger)','border-color:var(--av1-line)!important;border-radius:8px!important'],
  [page+' :is(.btn-bakery,.cc-primary,.btn-outline-bakery,.nine-action):not(:disabled):focus-visible','outline:2px solid var(--av1-purple)!important;outline-offset:2px!important'],
  [page+' :is(.table-responsive,.nine-table-wrap)','max-width:100%!important;min-width:0;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin'],
  [page+' :is(table.table,table.data-table) thead th','background-color:var(--av1-soft)!important;color:var(--av1-ink)!important;border-color:var(--av1-line)!important;font-size:12px!important;line-height:1.4!important'],
  [page+' :is(table.table,table.data-table) tbody td','border-color:var(--av1-line)!important'],
  [page+' :is(input,select,textarea,button,a[href],summary,[id])','scroll-margin-block:76px'],
  [page+' :is(.form-actions,.heading-actions,.filter-bar,.nine-filterbar)','min-width:0;gap:8px!important;flex-wrap:wrap'],
  // Keep the administrator dashboard in the same palette as the rest of the
  // authenticated owner shell. These rules do not affect client businesses.
  [home,'--home-panel:var(--av1-paper);--home-ink:var(--av1-ink);--home-muted:var(--av1-muted);--home-line:var(--av1-line);--home-row:var(--av1-soft);--home-accent:var(--av1-purple);--home-shadow:0 2px 8px #191b3a08'],
  [home+' .ms-home-hero>div:first-child>small','display:none!important'],
  [home+' .ms-home-hero-side','display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr));align-items:stretch!important;justify-items:stretch!important;min-width:0;max-width:100%;gap:7px!important'],
  [home+' .ms-home-version','grid-column:1/-1;justify-self:start;display:inline-flex!important;background:#ffffff12!important;border:1px solid #ffffff30!important;color:#fff!important;border-radius:8px!important;padding:4px 9px!important;min-height:28px;font-size:11px!important;white-space:nowrap!important;gap:6px!important'],
  [home+' .ms-home-version img','width:19px!important;height:19px!important;border-radius:5px'],
  [home+' .ms-home-hero-side :is(#msHomeRefresh,#msOwnerCustomize)','display:flex!important;align-items:center!important;justify-content:center!important;gap:6px!important;min-width:0!important;min-height:44px!important;height:auto!important;padding:8px 10px!important;white-space:normal!important;overflow-wrap:anywhere!important;font-size:12px!important;font-weight:700!important;color:#fff!important;border:1px solid #ffffff55!important;border-radius:9px!important;background:#ffffff12!important'],
  [home+' .ms-home-hero-side #msOwnerCustomize','background:#ffffff25!important'],
  [home+' .ms-home-hero-side :is(#msHomeRefresh,#msOwnerCustomize):focus-visible','outline:2px solid var(--av1-gold)!important;outline-offset:2px!important'],
  [home+' :is(.ms-home-kpis,.ms-home-kpi,.ms-owner-comparison,.ms-home-panel,.ms-home-right)[hidden]','display:none!important'],
  [home+'.ms-owner-compact .ms-home-kpi','padding:9px!important;gap:6px!important'],
  [home+'.ms-owner-compact .ms-home-kpi small:not(.ms-owner-comparison)','display:none!important'],
  [home+'.ms-owner-compact .ms-home-panel','padding:10px!important;gap:8px!important'],
  [home+'.ms-owner-compact #msEightQuick button','padding-block:8px!important;min-height:44px!important'],
  [home+' .ms-home-kpi','display:grid!important;grid-template-columns:38px minmax(0,1fr);align-items:start!important;gap:10px!important;min-height:0!important;padding:13px!important;background:var(--av1-paper)!important;color:var(--av1-ink)!important'],
  [home+' .ms-home-kpi-icon','display:grid!important;place-items:center;width:38px;height:38px;border-radius:10px;background:var(--av1-soft);color:var(--av1-purple)!important;font-size:22px!important'],
  [home+' .ms-home-kpi-copy','display:grid;gap:4px!important;min-width:0;overflow-wrap:anywhere'],
  [home+' .ms-home-kpi h2','font-size:13px!important;line-height:1.3!important;color:var(--av1-ink)!important;font-weight:650!important;overflow-wrap:anywhere'],
  [home+' .ms-home-kpi strong','font-size:clamp(23px,2.4vw,31px)!important;line-height:1.1!important;font-weight:800!important;color:var(--av1-ink)!important'],
  [home+' .ms-home-kpi small','font-size:11px!important;line-height:1.3!important;color:var(--av1-muted)!important'],
  [home+' .ms-home-panel','background:var(--av1-paper)!important;padding:14px!important;gap:10px!important'],
  [home+' .ms-home-panel header','flex-wrap:wrap!important;align-items:center!important;gap:8px!important'],
  [home+' .ms-home-panel header>i','font-size:22px!important;color:var(--av1-purple)!important'],
  [home+' .ms-home-panel header>div','flex:1 1 120px!important;min-width:0'],
  [home+' .ms-home-panel h2','font-size:15px!important;color:var(--av1-ink)!important;font-weight:750!important'],
  [home+' .ms-home-panel :is(header p,.ms-home-panel-note,.ms-home-empty)','font-size:12px!important;line-height:1.4!important;color:var(--av1-muted)!important'],
  [home+' .ms-home-state','max-width:52%!important;font-size:11px!important;line-height:1.3!important;padding:5px 8px!important;white-space:normal!important;overflow-wrap:anywhere'],
  [home+' .ms-home-state:not([data-state="ok"],[data-state="warning"])','background:var(--av1-soft)!important;color:var(--av1-ink)!important;border-color:var(--av1-line)!important'],
  [home+' .ms-home-link','min-height:44px!important;max-width:100%;font-size:12px!important;font-weight:650!important;border-color:var(--av1-line)!important;color:var(--av1-ink)!important;background:var(--av1-soft)!important;padding:7px 10px!important'],
  [home+' #msHomeRefresh','min-height:44px!important'],
  [home+' :is(.ms-home-link,#msHomeRefresh):focus-visible','outline:2px solid var(--av1-purple)!important;outline-offset:2px!important'],
  [home+' .ms-home-event strong','font-size:13px!important;line-height:1.3!important'],
  [home+' .ms-home-event :is(small,time)','font-size:11px!important;line-height:1.35!important'],
  [home+' .ms-home-health-list>div','font-size:13px!important;min-height:44px!important;overflow-wrap:anywhere'],
  [home+' .ms-home-sync','font-size:12px!important;color:var(--av1-muted)!important;line-height:1.45!important;margin:10px 0!important']
 ];
 const mobile=[
  [page+'>'+heading+', '+page+' .cc-shell>.cc-heading','padding:11px 10px 11px 21px!important;gap:8px!important;margin-bottom:10px!important'],
  [page+'>'+heading+'::before, '+page+' .cc-shell>.cc-heading::before','left:8px!important;top:10px!important;bottom:10px!important'],
  [page+'>'+heading+' :is(h1,.nine-hero-heading strong), '+page+' .cc-heading h1','font-size:21px!important;line-height:1.2!important'],
  [page+'>'+heading+' :is(.page-subtitle,.nine-hero-copy p), '+page+' .cc-heading p','font-size:12px!important;line-height:1.35!important'],
  [page+' :is(.summary-grid,.nine-metrics,.ms-home-kpis,.cc-kpis,.nine-workspace,.ms-home-panels)','gap:8px!important'],
  [page+' :is(.form-control,.form-select):not([type="checkbox"],[type="radio"],[type="range"],[type="color"])','min-height:44px!important;font-size:16px!important'],
  [page+' :is(.form-actions,.heading-actions,.nine-filterbar) :is(.btn,.nine-action)','min-height:44px!important;max-width:100%;white-space:normal;overflow-wrap:anywhere'],
  [home+' .ms-home-kpis','grid-template-columns:repeat(2,minmax(0,1fr))!important'],
  [home+' .ms-home-kpi','grid-template-columns:30px minmax(0,1fr);gap:7px!important;padding:10px!important'],
  [home+' .ms-home-kpi-icon','width:30px;height:30px;border-radius:8px;font-size:18px!important'],
  [home+' .ms-home-kpi h2','font-size:12px!important'],
  [home+' .ms-home-kpi strong','font-size:24px!important'],
  [home+' .ms-home-hero-side','width:100%;grid-template-columns:repeat(2,minmax(0,1fr))!important'],
  [home+' :is(.ms-home-link,#msHomeRefresh)','min-height:44px!important'],
  [home+' .ms-home-panel','padding:11px!important'],
  [home+' .ms-home-event','grid-template-columns:32px minmax(0,1fr) minmax(0,66px)!important;gap:7px!important;min-height:54px!important'],
  [home+' .ms-home-event-icon','width:32px;height:32px'],
  [home+' .ms-home-event time','max-width:66px!important;white-space:normal;overflow-wrap:anywhere']
 ];
 const serialize=items=>items.map(([s,v])=>s+'{'+v+'}').join('\n');
 const narrow=[
  [home+' .ms-home-kpi','grid-template-columns:minmax(0,1fr);gap:6px!important'],
  [home+' .ms-home-kpi-copy','width:100%'],
  [home+' .ms-home-kpi strong','font-size:23px!important'],
  [home+' .ms-home-panel header .ms-home-link','width:100%']
 ];
 css.textContent=serialize(rules)+'\n@media(max-width:767.98px){'+serialize(mobile)+'}\n@media(max-width:359.98px){'+serialize(narrow)+'}';
 document.head.append(css);
})();

/* MATTSYSTEM subscription requests and bank instructions — restricted to primary administration. */
(()=>{
 'use strict';
 const page=document.getElementById('page-admin-licencias');if(!page||document.getElementById('msSubscriptionRequests'))return;
 const n=(tag,text,cls)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=String(text);if(cls)el.className=cls;return el;};
 const btn=(text,cls,fn)=>{const b=n('button',text,'btn btn-sm '+cls);b.type='button';b.addEventListener('click',fn);return b;};
 const labels={activation:'Activación',renewal:'Renovación',plan_change:'Cambio de plan',addons_change:'Cambio de complementos',cancel:'No renovar al vencimiento',help:'Consulta',basic:'Básico',professional:'Profesional',enterprise:'Empresa',pending:'Pendiente',approved:'Aprobada',rejected:'Rechazada',resolved:'Atendida',withdrawn:'Retirada'};
 const money=v=>'Gs. '+Number(v||0).toLocaleString('es-PY',{maximumFractionDigits:0});
 const allowed=()=>{const u=window.PanaderiaAuth?.user;return !!u&&(u.isPlatformAdmin===true||u.is_platform_admin===true)&&!document.body.classList.contains('admin-support-mode')&&!document.body.classList.contains('auth-locked');};
 const actor=()=>allowed()?window.PanaderiaAuth?.user?.id:null;
 const panel=n('article',undefined,'panel settings-card mb-3');panel.id='msSubscriptionRequests';panel.hidden=true;
 const heading=n('div',undefined,'d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2'),title=n('h3','Suscripciones y licencias','mb-0'),count=n('span','—','badge bg-secondary');
 const overview=n('div',undefined,'row g-2 mb-2');const status=n('p','','small mb-2');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const details=n('details');const summary=n('summary','Datos de transferencia');summary.style.cursor='pointer';details.append(summary);
 const form=n('form',undefined,'mt-2');const lab=n('label','Datos bancarios que verán los dueños','form-label');lab.htmlFor='msSubscriptionInstructions';
 const field=n('textarea',undefined,'form-control');field.id='msSubscriptionInstructions';field.maxLength=1500;field.rows=3;field.placeholder='Banco, titular, cuenta o alias, instrucciones…';const hint=n('p','Si dejás vacío este campo, no se podrán enviar nuevos comprobantes. Nunca ingreses contraseñas ni códigos bancarios.','small text-muted mb-1');
 const save=n('button','Guardar datos de transferencia','btn btn-bakery btn-sm');save.type='submit';form.append(lab,field,hint,save);details.append(form);
 const manual=n('details',undefined,'mt-2');manual.append(n('summary','Contratar o renovar manualmente'));
 const mf=n('form',undefined,'row g-2 mt-1'),mb=n('select',undefined,'form-select'),mp=n('select',undefined,'form-select'),mc=n('select',undefined,'form-select'),mt=n('select',undefined,'form-select'),mm=n('select',undefined,'form-select'),mr=n('input',undefined,'form-control'),mfFile=n('input',undefined,'form-control'),mout=n('p','','small mb-0'),mverify=n('input'),mconfirm=n('label',undefined,'d-flex gap-2 align-items-center small');
 const cell=(name,control)=>{const c=n('div',undefined,'col-12 col-sm-6');const l=n('label',name,'form-label');l.append(control);c.append(l);return c;};
 for(const [v,t] of [['','Plan actual'],['basic','Básico'],['professional','Profesional'],['enterprise','Empresa']])mp.add(new Option(t,v));
 for(const [v,t] of [['','Según plan o cotización'],['monthly','Mensual'],['annual','Anual']])mc.add(new Option(t,v));
 for(const [v,t] of [['preserve','Conservar prueba restante'],['immediate','Inicio inmediato']])mt.add(new Option(t,v));
 for(const [v,t] of [['transferencia','Transferencia'],['efectivo','Efectivo']])mm.add(new Option(t,v));
 mr.required=true;mr.maxLength=120;mfFile.type='file';mfFile.accept='image/jpeg,image/png,application/pdf';mfFile.required=true;mverify.type='checkbox';mverify.required=true;mconfirm.append(mverify,n('span','Confirmo el cobro real por el importe y fechas indicados.'));
 const msubmit=n('button','Registrar cobro y activar','btn btn-sm btn-bakery');msubmit.type='submit';msubmit.disabled=true;
 const selectQuote=btn('Consultar importe','btn-outline-bakery',()=>quoteManual());
 const mextras=n('fieldset',undefined,'col-12');mextras.hidden=true;mextras.append(n('legend','Complementos disponibles','form-label small'));const mextraList=n('div',undefined,'d-flex flex-wrap gap-2');mextras.append(mextraList);
 let mextraCatalog=[],mextraChanged=false;
 mf.append(cell('Negocio',mb),cell('Plan',mp),cell('Modalidad',mc),cell('Inicio del período',mt),mextras,selectQuote,mout,cell('Medio de pago',mm),cell('Referencia o recibo',mr),cell('Comprobante',mfFile),mconfirm,msubmit);manual.append(mf);
 let manualQuote=null,manualAttempt=null,manualBusy=false;
 const resetManual=()=>{manualQuote=null;mverify.checked=false;msubmit.disabled=true;mout.textContent='Consultá el importe y las fechas antes de registrar.';};
 async function refreshManualBusinesses(){const who=actor();if(!who)return;try{const [d,biz,catalog]=await Promise.all([api('/api/admin/licenses'),api('/api/admin/businesses'),api('/api/admin/price-catalog')]);if(!allowed()||actor()!==who)return;mextraCatalog=(catalog.modules||[]).filter(c=>c.active&&c.implemented&&c.commercial_mode==='addon');mb.replaceChildren(new Option('Elegir negocio',''));const seen=new Set();for(const l of d.licenses||[]){if(!(l.is_trial||l.subscription_model==='first_month_included')||seen.has(l.business_id))continue;seen.add(l.business_id);mb.add(new Option(l.business_name||l.business_id,l.business_id));}const licensed=new Set((d.licenses||[]).map(l=>l.business_id));for(const b of biz.businesses||[]){if(b.active&&!licensed.has(b.id)&&!seen.has(b.id))mb.add(new Option(b.name+' · Sin licencia',b.id));}}catch(e){mout.textContent=e.message;}}
 async function quoteManual(){const who=actor();if(!who||!mb.value||manualBusy||manualAttempt)return;resetManual();manualBusy=true;selectQuote.disabled=true;const bid=mb.value;try{const c={...(mp.value?{plan:mp.value}:{}),...(mc.value?{cycle:mc.value}:{}),timing:mt.value,...(mextraChanged?{addons:[...mextraList.querySelectorAll('input:checked')].map(x=>x.value)}:{})};const d=await api('/api/admin/subscription-manual?businessId='+encodeURIComponent(bid)+'&selection='+encodeURIComponent(JSON.stringify(c)));if(actor()!==who||mb.value!==bid)return;manualQuote=d.quote;const q=manualQuote;mp.value=q.plan;mc.value=q.cycle;mt.value=q.selection?.timing||mt.value;mp.disabled=mc.disabled=q.fixedQuote===true||q.kind==='renewal';mextras.hidden=q.kind!=='activation';mextraList.replaceChildren();if(q.kind==='activation'){for(const a of mextraCatalog){const l=n('label',undefined,'small d-flex align-items-center gap-1');const cb=n('input');cb.type='checkbox';cb.value=a.module_key;cb.checked=(q.selection?.addons||[]).includes(a.module_key);cb.disabled=q.fixedQuote===true;cb.addEventListener('change',()=>{mextraChanged=true;resetManual();});l.append(cb,n('span',a.title));mextraList.append(l);}}mextraChanged=false;mout.textContent=(labels[manualQuote.plan]||manualQuote.plan)+' · '+money(manualQuote.amount)+' · '+manualQuote.startsAt+' a '+manualQuote.nextDue+' · '+(manualQuote.kind==='activation'?'Alta y primer mes incluido':'Renovación');msubmit.disabled=false;}catch(e){mout.textContent=e.message;}finally{manualBusy=false;selectQuote.disabled=false;}}
 for(const x of [mb,mp,mc,mt])x.addEventListener('change',()=>{if(manualAttempt){mout.textContent='Hay un envío sin confirmar. Reintentá con los mismos datos o revisá el historial.';return;}if(x===mb){mp.disabled=mc.disabled=false;mp.value=mc.value='';mextraChanged=false;mextras.hidden=true;mextraList.replaceChildren();}resetManual();});
 manual.addEventListener('toggle',()=>{if(manual.open&&!manualAttempt)refreshManualBusinesses();});
 mf.addEventListener('submit',async e=>{e.preventDefault();const who=actor(),q=manualQuote,file=mfFile.files?.[0];if(!who||!q||manualBusy||!mverify.checked||!file||file.size>1100000||file.size<8)return;
  manualBusy=true;msubmit.disabled=true;
  try{const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});
   const payload={businessId:mb.value,selection:q.selection,quoteId:q.quoteId,reference:mr.value,method:mm.value,mime:file.type,base64,confirmed:true};
   if(manualAttempt&&Object.keys(payload).some(k=>JSON.stringify(payload[k])!==JSON.stringify(manualAttempt[k]))){mout.textContent='Revisá el historial antes de cambiar un envío sin confirmar.';return;}
   manualAttempt=manualAttempt||{id:crypto.randomUUID(),...payload};const r=await api('/api/admin/subscription-manual','POST',manualAttempt);if(actor()!==who)return;
   if(r.status!=='approved')throw Error('No se confirmó el cobro. Revisá el historial.');
   manualAttempt=null;mf.reset();mp.disabled=mc.disabled=false;mextraChanged=false;mextras.hidden=true;mextraList.replaceChildren();resetManual();mout.textContent='Cobro y suscripción registrados. No volver a cobrar.';await load(false);document.getElementById('refreshLicenses')?.click();
  }catch(e){if(actor()===who){if([400,403,409,422].includes(e.status)){manualAttempt=null;resetManual();}mout.textContent=e.message+' · Verificá el historial antes de repetir.';}}
  finally{manualBusy=false;msubmit.disabled=!manualQuote;}
 });
 const list=n('div',undefined,'mt-3');list.style.display='grid';list.style.gap='8px';
 const refreshButton=btn('Actualizar','btn-outline-bakery',()=>load(true));heading.append(title,n('div',undefined,'d-flex align-items-center gap-2'));heading.lastChild.append(count,refreshButton);panel.append(heading,overview,status,details,manual,n('h4','Solicitudes y comprobantes','h6 mt-3 mb-1'),list);
 const pageHeading=page.querySelector('.page-heading');if(pageHeading)pageHeading.after(panel);else page.prepend(panel);
 let seq=0,lastActor=null,loaded=false,dirty=false,loading=false,viewAll=false;
 async function api(path,method='GET',data){const res=await fetch(path,{method,credentials:'same-origin',cache:'no-store',...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});const result=await res.json().catch(()=>({}));if(!res.ok){const err=Error(result.error||'No se pudo completar la solicitud.');err.status=res.status;throw err;}return result;}
 function clear(){seq++;lastActor=null;loaded=false;dirty=false;loading=false;viewAll=false;panel.hidden=true;field.value='';list.replaceChildren();overview.replaceChildren();status.textContent='';count.textContent='—';details.open=false;manual.open=false;mf.reset();mb.replaceChildren();manualAttempt=null;mp.disabled=mc.disabled=false;mextraChanged=false;mextras.hidden=true;mextraList.replaceChildren();resetManual();}
 const current=(who,token)=>allowed()&&actor()===who&&seq===token;
 field.addEventListener('input',()=>{dirty=true;});
 function drawSummary(licenses,requests){
  const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()), nowDay=Date.parse(today+'T00:00:00Z');
  const due=licenses.filter(l=>l.billing_cycle!=='permanent'&&l.effective_status==='active'&&l.expires_at&&Date.parse(String(l.expires_at).slice(0,10)+'T00:00:00Z')-nowDay>=0&&Date.parse(String(l.expires_at).slice(0,10)+'T00:00:00Z')-nowDay<=7*86400000).sort((a,b)=>String(a.expires_at).localeCompare(String(b.expires_at)));
  const items=[['Comprobantes por verificar',requests.filter(r=>r.status==='pending'&&r.proof_mime).length],['Activas',licenses.filter(l=>!l.is_trial&&l.effective_status==='active'&&l.billing_cycle!=='permanent').length],['En prueba',licenses.filter(l=>l.is_trial&&l.effective_status==='active').length],['Solicitudes',requests.filter(r=>r.status==='pending').length],['Próximas a vencer',licenses.filter(l=>l.effective_status==='active'&&l.expires_at&&Date.parse(String(l.expires_at).slice(0,10)+'T00:00:00Z')-nowDay>=0&&Date.parse(String(l.expires_at).slice(0,10)+'T00:00:00Z')-nowDay<=7*86400000).length],['Vencidas',licenses.filter(l=>l.effective_status==='expired').length],['Permanentes',licenses.filter(l=>l.billing_cycle==='permanent'&&l.effective_status==='active').length]];
  overview.replaceChildren();for(const [label,value] of items){const c=n('div',undefined,'col-6 col-md-4'),box=n('div',undefined,'rounded border px-2 py-2 h-100');box.append(n('small',label,'text-muted d-block'),n('strong',value,'fs-5'));c.append(box);overview.append(c);}
  if(due.length){const col=n('div',undefined,'col-12');col.append(n('strong','Vencimientos en los próximos 7 días','small'));for(const l of due.slice(0,5))col.append(n('div',(l.business_name||'Negocio')+' · '+String(l.expires_at).slice(0,10),'small text-muted'));if(due.length>5)col.append(n('small','+'+(due.length-5)+' vencimientos en el listado','text-muted'));overview.append(col);}
 }
 function draw(data){const all=Array.isArray(data.requests)?data.requests:[],pending=all.filter(r=>r.status==='pending').sort((a,b)=>Number(!!b.proof_mime)-Number(!!a.proof_mime)||Date.parse(a.created_at)-Date.parse(b.created_at));count.textContent=pending.length+' pendiente'+(pending.length===1?'':'s');count.className='badge '+(pending.length?'bg-warning text-dark':'bg-secondary');list.replaceChildren();
 if(!pending.length)list.append(n('p','No hay solicitudes pendientes.','small text-muted mb-0'));
 for(const r of (viewAll?[...pending,...all.filter(r=>r.status!=='pending')]:pending)){
   const item=n('div',undefined,'border rounded-3 p-2');const row=n('div',undefined,'d-flex flex-wrap justify-content-between gap-1 align-items-start');const left=n('div');left.append(n('strong',r.business_name||'Negocio'),n('p',(labels[r.kind]||r.kind)+(r.plan?' · '+(labels[r.plan]||r.plan):''),'small text-muted mb-1'));const badge=n('span',labels[r.status]||r.status,'badge '+(r.status==='approved'?'bg-success':r.status==='pending'?'bg-warning text-dark':r.status==='rejected'?'bg-danger':'bg-secondary'));row.append(left,badge);item.append(row,n('p',new Date(r.created_at).toLocaleString('es-PY'),'small text-muted mb-1'));
   if(r.status==='pending'&&r.proof_mime)item.append(n('span','Comprobante pendiente de verificar','badge bg-warning text-dark mb-2'));
   if(r.amount!=null){item.append(n('strong',money(r.amount)),n('p','Referencia: '+r.reference,'small mb-1'));if(r.kind==='activation')item.append(n('p',r.model==='first_month_included'?'Alta con primer mes del plan incluido: '+money(r.setup)+' · Modalidad: '+(r.cycle==='annual'?'Anual':'Mensual'):'Alta: '+money(r.setup)+' · Primer mes: '+money(r.monthly),'small text-muted mb-1'));if(r.model==='first_month_included'){const q=r.review_quote;item.append(n('p',q?'Inicio pagado: '+q.startsAt+' · Próximo vencimiento: '+q.nextDue:'Período: '+(r.starts_at||'—')+' · Vencimiento: '+(r.next_due||'—'),'small text-muted mb-1'));}if(r.previous_expiry)item.append(n('p','Vencimiento al solicitar: '+r.previous_expiry,'small text-muted mb-1'));}
   if(r.message){const p=n('p',r.message,'small mb-1');p.style.whiteSpace='pre-wrap';p.style.overflowWrap='anywhere';item.append(p);}
   if(r.review_note){const p=n('p','Respuesta: '+r.review_note,'small mb-1');p.style.overflowWrap='anywhere';item.append(p);}
   const controls=n('div',undefined,'d-flex gap-2 flex-wrap mt-2');let downloaded=false;
   if(r.proof_mime){controls.append(btn('Descargar comprobante','btn-outline-bakery',async()=>{const who=actor(),token=seq;try{const p=await api('/api/admin/subscription-proof?id='+encodeURIComponent(r.id));if(!current(who,token))return;const types={'image/png':'png','image/jpeg':'jpg','application/pdf':'pdf'},ext=types[p.mime];if(!ext)throw Error('Formato no permitido.');const bytes=Uint8Array.from(atob(String(p.base64).replace(/\s/g,'')),c=>c.charCodeAt(0)),url=URL.createObjectURL(new Blob([bytes],{type:p.mime}));const a=document.createElement('a');a.href=url;a.download='comprobante-'+r.id+'.'+ext;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);downloaded=true;status.textContent='Comprobante descargado. Verificá la operación en tu cuenta bancaria antes de aprobar.';}catch(e){if(current(who,token))status.textContent=e.message;}}));}
   if(r.status==='pending'){
     const review=async action=>{if(!allowed())return;const who=actor(),token=seq;let note='';
       if(action==='approve'){if(r.model==='first_month_included'&&(!r.review_quote||Number(r.review_quote.amount)!==Number(r.amount))){status.textContent='La cotización cambió. Revisá el caso antes de aprobar.';return;}if(!downloaded){status.textContent='Primero descargá el comprobante y verificá la transferencia.';return;}if(!window.confirm('¿Confirmás que verificaste en tu cuenta bancaria el importe '+money(r.amount)+' para '+(r.business_name||'Negocio')+' · '+(labels[r.plan]||r.plan||'')+(r.review_quote?' · '+r.review_quote.startsAt+' a '+r.review_quote.nextDue:'')+' y que no registraste este pago manualmente? Esto activará o renovará la suscripción y registrará el ingreso.'))return;}
       else{note=window.prompt(action==='reject'?'Motivo de rechazo (visible para el cliente)':'Respuesta para el cliente. Confirmá solo después de gestionar el cambio correspondiente.','');if(!note||note.trim().length<3)return;if(note.length>1500){status.textContent='Máximo 1500 caracteres.';return;}}
       for(const b of controls.querySelectorAll('button'))b.disabled=true;try{const result=await api('/api/admin/subscription-requests','PATCH',{id:r.id,action,note:note.trim(),confirmed:action==='approve',reviewQuote:r.review_quote?.quoteId});if(!current(who,token))return;status.textContent=result.replayed?'La solicitud ya se había gestionado.':result.status==='approved'?'Pago aprobado. Se registró el ingreso y la suscripción.':'Respuesta guardada.';await load(false);if(result.status==='approved')document.getElementById('refreshLicenses')?.click();}catch(e){if(current(who,token))status.textContent=e.message;}finally{for(const b of controls.querySelectorAll('button'))b.disabled=false;}};
     if(r.proof_mime)controls.append(btn('Aprobar pago','btn-bakery',()=>review('approve')));else controls.append(btn('Marcar atendida','btn-bakery',()=>review('resolve')));
     controls.append(btn('Rechazar','btn-outline-danger',()=>review('reject')));
   }
   if(controls.childElementCount)item.append(controls);list.append(item);
 }
 if(all.some(r=>r.status!=='pending'))list.append(btn(viewAll?'Solo pendientes':'Ver historial','btn-outline-bakery',()=>{viewAll=!viewAll;draw(data);}));
 }
 async function load(showLoading){const who=actor();if(!who||loading)return;const token=++seq;loading=true;panel.hidden=false;refreshButton.disabled=true;if(showLoading)status.textContent='Consultando solicitudes…';try{const [data,licenses]=await Promise.all([api('/api/admin/subscription-requests'),api('/api/admin/licenses').catch(()=>null)]);if(!current(who,token))return;if(licenses?.licenses)drawSummary(licenses.licenses,data.requests||[]);else overview.replaceChildren();if(!dirty)field.value=data.instructions||'';draw(data);loaded=true;if(showLoading)status.textContent='';}catch(e){if(current(who,token))status.textContent=e.message;}finally{if(seq===token){loading=false;refreshButton.disabled=false;}}}
 form.addEventListener('submit',async e=>{e.preventDefault();const who=actor(),token=seq;if(!who)return;save.disabled=true;try{await api('/api/admin/subscription-instructions','PUT',{instructions:field.value});if(!current(who,token))return;dirty=false;status.textContent='Datos de transferencia guardados.';}catch(e){if(current(who,token))status.textContent=e.message;}finally{save.disabled=false;}});
 function sync(){const who=actor();if(!who){if(lastActor||!panel.hidden)clear();return;}if(lastActor!==who){clear();lastActor=who;}panel.hidden=false;if(page.classList.contains('active')&&!loaded&&!loading)load(true);}
 for(const ev of ['panaderia:authenticated','panaderia:logout'])window.addEventListener(ev,()=>{clear();sync();});window.addEventListener('panaderia:pagenavigate',()=>{sync();if(page.classList.contains('active')&&loaded&&!loading)load(false);});new MutationObserver(sync).observe(page,{attributes:true,attributeFilter:['class']});new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});Promise.resolve(window.PanaderiaAuthReady).then(sync);sync();
})();