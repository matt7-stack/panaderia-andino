(function operationsToolsModule() {
  'use strict';
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const uid = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : 'op_'+Date.now()+'_'+Math.random().toString(36).slice(2));
  const styles = `
  #businessToolsModal{position:fixed;inset:0;z-index:12000;display:none;align-items:center;justify-content:center;padding:18px;background:rgba(7,20,34,.62)}
  #businessToolsModal.open{display:flex}
  #businessToolsModal .bt-shell{width:min(980px,100%);max-height:min(90vh,900px);overflow:auto;border:1px solid #dce6ed;border-radius:18px;background:#f7f9fc;box-shadow:0 24px 80px #07142255}
  #businessToolsModal .bt-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px;background:#fff;border-bottom:1px solid #e4ebf1}
  #businessToolsModal .bt-head h2{margin:0;color:#193653;font-size:20px;font-weight:800}
  #businessToolsModal .bt-body{padding:20px}
  #businessToolsModal .bt-tabs{display:flex;gap:7px;flex-wrap:wrap;margin-bottom:17px}
  #businessToolsModal .bt-tab{border:1px solid #d9e3eb;border-radius:9px;padding:9px 13px;background:#fff;color:#31506c;font-size:12px;font-weight:700}
  #businessToolsModal .bt-tab.active{background:#233f68;color:#fff;border-color:#233f68}
  #businessToolsModal .bt-card{padding:16px;border:1px solid #e0e8ef;border-radius:13px;background:#fff;margin-bottom:13px}
  #businessToolsModal .bt-card h3{font-size:14px;font-weight:800;color:#193653;margin:0 0 12px}
  #businessToolsModal label{display:block;margin:0 0 5px;color:#536b80;font-size:11px;font-weight:700}
  #businessToolsModal input,#businessToolsModal select,#businessToolsModal textarea{width:100%;min-height:39px;padding:8px 10px;border:1px solid #d6e1e9;border-radius:8px;background:#fff;color:#193653;font-size:12px}
  #businessToolsModal textarea{min-height:75px;resize:vertical}
  #businessToolsModal .bt-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}
  #businessToolsModal .bt-btn{border:0;border-radius:8px;padding:9px 13px;background:#294d78;color:#fff;font-size:12px;font-weight:750}
  #businessToolsModal .bt-btn:disabled{opacity:.5;cursor:not-allowed}
  #businessToolsModal .bt-muted{color:#718396;font-size:11px}
  #businessToolsModal .bt-row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:11px 0;border-bottom:1px solid #edf1f4}
  #businessToolsModal .bt-row:last-child{border-bottom:0}
  #businessToolsModal .bt-status{display:inline-block;padding:4px 7px;border-radius:6px;background:#eef3f7;color:#34516b;font-size:10px;font-weight:700}
  #businessToolsModal .bt-status.pending{background:#fff4df;color:#8a6224}
  #businessToolsModal .bt-status.completed{background:#e6f5ec;color:#28734a}
  #businessToolsModal .bt-notice{padding:10px 12px;border-radius:9px;background:#edf5fb;color:#355773;font-size:11px;margin-bottom:12px}
  #businessToolsModal .bt-notice.warn{background:#fff4e4;color:#875e20}
  #businessToolsModal .bt-hidden{display:none!important}
  @media(max-width:650px){#businessToolsModal{padding:0}#businessToolsModal .bt-shell{height:100%;max-height:100%;border-radius:0}#businessToolsModal .bt-body{padding:13px}#businessToolsModal .bt-grid{grid-template-columns:1fr}}
  `;
  const directoryStyles = `
  #businessToolsModal{--bt-surface:#fff;--bt-canvas:#f5f8fb;--bt-line:#dce5ed;--bt-ink:#193653;--bt-sub:#516c82;--bt-accent:#176b78;--bt-icon:#e5f2f3;overscroll-behavior:contain}
  html[data-mattsystem-theme="dark"] #businessToolsModal{--bt-surface:#192635;--bt-canvas:#111d29;--bt-line:#3d5065;--bt-ink:#e2ebf3;--bt-sub:#b6c7d7;--bt-accent:#8ee0d7;--bt-icon:#223246}
  #businessToolsModal .bt-shell{width:min(760px,100%);max-height:min(92dvh,850px);background:var(--bt-canvas);border-color:var(--bt-line);border-radius:18px;overscroll-behavior:contain}
  #businessToolsModal .bt-head{padding:17px 22px;background:var(--bt-surface);border-color:var(--bt-line)}
  #businessToolsModal .bt-head h2{font-size:21px;color:var(--bt-ink);line-height:1.2}
  #businessToolsModal .bt-kicker{display:block;margin-bottom:4px;color:var(--bt-sub);font-size:10px;font-weight:750;letter-spacing:.07em;text-transform:uppercase}
  #businessToolsModal .bt-head .btn-close{flex:0 0 auto;min-width:30px;min-height:30px}
  html[data-mattsystem-theme="dark"] #businessToolsModal .bt-head .btn-close{filter:invert(1)}
  #businessToolsModal .bt-body{padding:18px 22px 22px}
  #businessToolsModal .bt-home-title{margin:0 0 5px;color:var(--bt-ink);font-size:17px;font-weight:800}
  #businessToolsModal .bt-home-copy{margin:0 0 16px;color:var(--bt-sub);font-size:13px;line-height:1.45}
  #businessToolsModal .bt-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin:0 0 14px}
  #businessToolsModal .bt-tab{display:flex;align-items:center;gap:10px;min-width:0;min-height:83px;text-align:left;padding:13px;background:var(--bt-surface);border:1px solid var(--bt-line);border-radius:12px;color:var(--bt-ink);box-shadow:none}
  #businessToolsModal .bt-tab:hover,#businessToolsModal .bt-tab:focus-visible,#businessToolsModal .bt-back:focus-visible{outline:2px solid var(--bt-accent);outline-offset:2px}
  #businessToolsModal .bt-tab-icon{display:grid;place-items:center;width:40px;height:40px;flex:0 0 40px;border-radius:10px;background:var(--bt-icon);color:var(--bt-accent);font-size:18px}
  #businessToolsModal .bt-tab-copy{flex:1;min-width:0}
  #businessToolsModal .bt-tab-copy strong{display:block;font-size:14px;line-height:1.3;overflow-wrap:anywhere}
  #businessToolsModal .bt-tab-copy small{display:block;margin-top:4px;font-size:12px;line-height:1.4;color:var(--bt-sub);font-weight:400}
  #businessToolsModal .bt-tab-chevron{flex:0 0 auto;color:var(--bt-accent)}
  #businessToolsModal .bt-module-link,#businessToolsModal .bt-back{display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:9px 12px;background:var(--bt-surface);border:1px solid var(--bt-line);border-radius:9px;color:var(--bt-accent);font-size:13px;font-weight:750;text-decoration:none;text-align:left}
  #businessToolsModal .bt-view-nav{display:flex;align-items:center;flex-wrap:wrap;gap:12px;margin-bottom:14px}
  #businessToolsModal .bt-view-nav h3{margin:0;font-size:16px;font-weight:800;color:var(--bt-ink)}
  #businessToolsModal .bt-card{background:var(--bt-surface);border-color:var(--bt-line);border-radius:12px}
  #businessToolsModal .bt-card h3{font-size:15px;color:var(--bt-ink)}
  #businessToolsModal .bt-card label{font-size:12px;color:var(--bt-sub)}
  #businessToolsModal .bt-card input,#businessToolsModal .bt-card select,#businessToolsModal .bt-card textarea{min-height:44px;font-size:14px;border-color:var(--bt-line);background:var(--bt-surface);color:var(--bt-ink)}
  #businessToolsModal .bt-btn{min-height:42px}
  #businessToolsModal .bt-row{flex-wrap:wrap;overflow-wrap:anywhere}
  #businessToolsModal .bt-row>div{min-width:0}
  #businessToolsModal .bt-row>div:last-child{max-width:100%}
  @media(max-width:650px){#businessToolsModal{padding:8px}#businessToolsModal .bt-shell{width:100%;height:auto;max-height:calc(100dvh - 16px);border-radius:14px}#businessToolsModal .bt-head{padding:13px 15px}#businessToolsModal .bt-head h2{font-size:18px}#businessToolsModal .bt-body{padding:13px}#businessToolsModal .bt-tabs{grid-template-columns:minmax(0,1fr);gap:8px}#businessToolsModal .bt-tab{min-height:72px;padding:11px}#businessToolsModal .bt-card{padding:12px}#businessToolsModal .bt-card input,#businessToolsModal .bt-card select,#businessToolsModal .bt-card textarea{font-size:16px}#businessToolsModal .bt-module-link{width:100%;justify-content:space-between}}
  @media(prefers-reduced-motion:reduce){#businessToolsModal *{scroll-behavior:auto}}
  `;
  const addStyles = () => { if (document.getElementById('businessToolsStyles')) return; const s=document.createElement('style');s.id='businessToolsStyles';s.textContent=styles+directoryStyles;document.head.appendChild(s); };
  const idb = {
    open() { return new Promise((resolve,reject)=>{const r=indexedDB.open('mattsystem-offline-tools',1);r.onupgradeneeded=()=>r.result.createObjectStore('queue',{keyPath:'operationId'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}); },
    async transaction(mode,run){const db=await this.open();return new Promise((resolve,reject)=>{
      let result;
      const tx=db.transaction('queue',mode);
      tx.oncomplete=()=>{db.close();resolve(result);};
      tx.onabort=tx.onerror=()=>{db.close();reject(tx.error||new Error('No se pudo confirmar el guardado local.'));};
      try{const request=run(tx.objectStore('queue'));request.onsuccess=()=>{result=request.result;};}catch(error){try{tx.abort();}catch(_){}db.close();reject(error);}
    });},
    async all(scope){return ((await this.transaction('readonly',store=>store.getAll()))||[]).filter(item=>item.scopeKey===scope);},
    async put(item){await this.transaction('readwrite',store=>store.put(item));},
    async remove(id){await this.transaction('readwrite',store=>store.delete(id));}
  };
  const emptyCache=()=>({tasks:[],attachments:[],team:[],movements:[],importLogs:[]});
  let root, currentTab='home', cache=emptyCache(), currentUser=null, syncing=false, importRows=[], activeScope='';
  const scopeForUser=(user)=>{
    const resolved=user===undefined?(window.PanaderiaAuth?window.PanaderiaAuth.user:currentUser):user;
    const userId=String(resolved?.id||resolved?.userId||resolved?.user_id||'');
    const businessId=String(resolved?.businessId||resolved?.business_id||'');
    return userId&&businessId?businessId+':'+userId:'';
  };
  const applyScope=()=>{
    const next=scopeForUser();
    if(next!==activeScope){activeScope=next;cache=emptyCache();importRows=[];currentTab='home';if(root)close();}
    return activeScope;
  };
  const cacheStorageKey=scope=>'mattsystem_tools_cache_v2:'+encodeURIComponent(scope);
  const api = (path,options={}) => window.PanaderiaAuth.api(path,options);
  const isManager = () => ['admin','supervisor'].includes(String(currentUser?.role||'').toLowerCase());
  const notify = message => { const toast=document.getElementById('toastMessage'); if(toast)toast.textContent=message; const el=document.getElementById('appToast'); if(el&&window.bootstrap)bootstrap.Toast.getOrCreateInstance(el,{delay:3500}).show(); else alert(message); };
  // Re-check the exact authenticated session after each asynchronous boundary.
  const sessionFor=scope=>{const auth=window.PanaderiaAuth,user=auth?.user,business=auth?.selectedBusinessId||'';return {auth,user,business,scope};};
  const sessionCurrent=session=>!!session.user&&window.PanaderiaAuth===session.auth&&session.auth.user===session.user&&(session.auth.selectedBusinessId||'')===session.business&&scopeForUser()===session.scope;
  const setStatus = async () => {
    const scope=applyScope(),session=sessionFor(scope),count=scope?(await idb.all(scope).catch(()=>[])).length:0, node=document.getElementById('btOfflineStatus');
    if(node&&sessionCurrent(session))node.innerHTML=navigator.onLine?`<span class="bt-status completed">Con conexión</span> · ${count} operación(es) pendientes`:`<span class="bt-status pending">Sin conexión</span> · ${count} operación(es) guardadas localmente`;
  };
  const queueOrSend = async payload => {
    const scope=applyScope(),session=sessionFor(scope);if(!scope||!sessionCurrent(session))throw new Error('Iniciá sesión en un negocio para guardar esta operación.');
    if(!payload.operationId)payload.operationId=uid();
    let result;
    try {
      if(!navigator.onLine)throw new Error('offline');
      result=await api('/api/business/tools',{method:'POST',body:JSON.stringify(payload)});
    } catch(error) {
      if(!sessionCurrent(session))throw new Error('La sesión cambió. Volvé a abrir la herramienta.');
      if(!navigator.onLine||/no se pudo conectar|conectar|conexión|network|failed to fetch|load failed|tardó demasiado|timed out|timeout/i.test(String(error.message||''))){
        await idb.put({operationId:payload.operationId,scopeKey:scope,payload,queuedAt:new Date().toISOString()});
        if(sessionCurrent(session))await setStatus();
        return {queued:true};
      }
      throw error;
    }
    // A confirmed server write must not enter the offline queue merely because a follow-up read fails.
    if(sessionCurrent(session))await refresh().catch(()=>{});
    return {queued:false,result};
  };
  const syncQueue = async () => {
    const scope=applyScope(),session=sessionFor(scope);if(syncing||!navigator.onLine||!scope||!sessionCurrent(session))return;
    syncing=true;
    try{
      const items=(await idb.all(scope)).sort((a,b)=>String(a.queuedAt).localeCompare(String(b.queuedAt)));
      for(const item of items){
        if(!navigator.onLine||!sessionCurrent(session))break;
        try{
          await api('/api/business/tools',{method:'POST',body:JSON.stringify(item.payload)});
          // Server acknowledged this operation in the captured session. Never send the next
          // operation under a different business, and leave unconfirmed items for retry.
          await idb.remove(item.operationId);
        }catch(error){console.warn('Sincronización pendiente:',error);break;}
      }
      if(sessionCurrent(session)){await setStatus();await refresh().catch(()=>{});}
    }finally{syncing=false;}
  };
  const close = () => {root?.classList.remove('open');root?.setAttribute('aria-hidden','true');};
  const refresh = async () => {
    const scope=applyScope(),session=sessionFor(scope);if(!scope||!sessionCurrent(session))return;
    const key=cacheStorageKey(scope);
    try{
      const fresh=await api('/api/business/tools');
      if(!sessionCurrent(session))return;
      if(!fresh||typeof fresh!=='object'||!Array.isArray(fresh.tasks)||!Array.isArray(fresh.attachments))throw new Error('El servidor devolvió datos incompletos.');
      cache={...emptyCache(),...fresh};
      try{localStorage.setItem(key,JSON.stringify(cache));}catch(_){}
    }catch(error){
      if(!sessionCurrent(session))return;
      const networkFailure=!navigator.onLine||/no se pudo conectar|revisá tu conexión|network|failed to fetch|load failed|tardó demasiado|timed out|timeout/i.test(String(error?.message||''));
      if(!networkFailure){cache=emptyCache();throw error;}
      try{
        const saved=localStorage.getItem(key),parsed=saved?JSON.parse(saved):null;
        if(!parsed||!Array.isArray(parsed.tasks)||!Array.isArray(parsed.attachments)){cache=emptyCache();throw error;}
        cache={...emptyCache(),...parsed};
      }catch(_){cache=emptyCache();throw error;}
    }
    if(sessionCurrent(session)){await setStatus();return cache;}
  };
  const enabledModules=()=>Array.isArray(currentUser?.businessConfig?.modules)?currentUser.businessConfig.modules:[];
  const canViewAttachments=()=>cache.canViewAttachments===true||(enabledModules().includes('movements')&&(isManager()||currentUser?.permissions?.['cash.view']===true||currentUser?.permissions?.['cash.manage']===true));
  const canAddAttachment=()=>cache.canAddAttachment===true||(enabledModules().includes('movements')&&(isManager()||currentUser?.permissions?.['cash.manage']===true));
  const importTargets=()=>{const targets=Array.isArray(cache.importTargets)?cache.importTargets:(isManager()?['movements','products','invoices','customers','suppliers'].filter(key=>enabledModules().includes(key)):[]);return currentUser?.license?.isTrial===true?targets.filter(key=>enabledModules().includes(key)):targets;};
  const importTargetLabels={movements:'Ingresos y gastos',products:'Disponibilidad / productos',invoices:'Ventas y cuentas de clientes',customers:'Clientes',suppliers:'Proveedores'};
  const tabs = () => [...(currentUser?.license?.isTrial!==true||enabledModules().includes('employees')?[['tasks','Agenda de tareas']]:[]),...(canViewAttachments()&&(currentUser?.license?.isTrial!==true||enabledModules().includes('movements'))?[['attachments','Comprobantes']]:[]),...(isManager()&&importTargets().length?[['import','Importar datos']]:[]),['offline','Modo sin conexión']];
  const tabDetails={
    tasks:{icon:'calendar-check',description:'Asigná y seguí las tareas del equipo.'},
    attachments:{icon:'file-earmark-text',description:'Consultá y adjuntá comprobantes.'},
    import:{icon:'file-earmark-arrow-up',description:'Cargá registros desde CSV o Excel.'},
    offline:{icon:'cloud-check',description:'Revisá la conexión y las operaciones pendientes.'}
  };
  const render = () => {
    importRevision++;importRows=[];
    const available=tabs();
    if(currentTab!=='home'&&!available.some(([key])=>key===currentTab))currentTab='home';
    const home=currentTab==='home';
    root.querySelector('.bt-home').classList.toggle('bt-hidden',!home);
    root.querySelector('.bt-view-nav').classList.toggle('bt-hidden',home);
    root.querySelector('#btViewTitle').textContent=available.find(([key])=>key===currentTab)?.[1]||'';
    root.querySelector('.bt-tabs').innerHTML=available.map(([key,label])=>{const meta=tabDetails[key];return '<button type="button" class="bt-tab" data-bt-tab="'+key+'"><span class="bt-tab-icon" aria-hidden="true"><i class="bi bi-'+meta.icon+'"></i></span><span class="bt-tab-copy"><strong>'+label+'</strong><small>'+meta.description+'</small></span><i class="bi bi-chevron-right bt-tab-chevron" aria-hidden="true"></i></button>';}).join('');
    root.querySelectorAll('[data-bt-panel]').forEach(p=>p.classList.toggle('bt-hidden',home||p.dataset.btPanel!==currentTab));
    root.querySelector('[data-bt-panel="tasks"]').innerHTML=`
      ${isManager()?`<div class="bt-card"><h3>Asignar nueva tarea</h3><form id="btTaskForm"><div class="bt-grid"><div><label for="btTaskTitle">Tarea</label><input id="btTaskTitle" maxlength="120" required placeholder="Ej. Revisar cierre de caja"></div><div><label for="btTaskAssignee">Responsable</label><select id="btTaskAssignee" required>${(cache.team||[]).map(u=>`<option value="${esc(u.id)}">${esc(u.name)} · ${esc(u.role)}</option>`).join('')}</select></div><div><label for="btTaskDue">Fecha límite</label><input id="btTaskDue" type="date"></div><div><label for="btTaskDescription">Detalles</label><input id="btTaskDescription" maxlength="1000" placeholder="Instrucciones (opcional)"></div></div><button class="bt-btn mt-3" type="submit">Asignar tarea</button></form></div>`:''}
      <div class="bt-card"><h3>${isManager()?'Tareas del equipo':'Mis tareas asignadas'}</h3><div id="btTaskList">${(cache.tasks||[]).length?(cache.tasks||[]).map(t=>`<div class="bt-row"><div><strong>${esc(t.title)}</strong><div class="bt-muted">${esc(t.assignedToName||'')} ${t.dueDate?'· Vence '+esc(t.dueDate):''}</div>${t.description?`<div class="bt-muted">${esc(t.description)}</div>`:''}</div><div class="text-end"><span class="bt-status ${t.status==='completed'?'completed':t.status==='pending'?'pending':''}">${t.status==='completed'?'Completada':t.status==='in_progress'?'En curso':'Pendiente'}</span><div class="mt-2"><select data-bt-task-status="${esc(t.id)}" aria-label="Estado de ${esc(t.title)}"><option value="pending" ${t.status==='pending'?'selected':''}>Pendiente</option><option value="in_progress" ${t.status==='in_progress'?'selected':''}>En curso</option><option value="completed" ${t.status==='completed'?'selected':''}>Completada</option></select></div></div></div>`).join(''):'<p class="bt-muted mb-0">Todavía no hay tareas asignadas.</p>'}</div></div>`;
    root.querySelector('[data-bt-panel="attachments"]').innerHTML=`
      ${canAddAttachment()?'<div class="bt-card"><h3>Adjuntar comprobante a un movimiento</h3><form id="btAttachmentForm"><div class="bt-grid"><div><label for="btMovement">Movimiento</label><select id="btMovement" required><option value="">Seleccionar movimiento</option>'+((cache.movements||[]).slice().reverse().map(m=>'<option value="'+esc(m.id)+'">'+esc(m.date)+' · '+esc(m.description)+' · Gs. '+Number(m.amount||0).toLocaleString('es-PY')+'</option>').join(''))+'</select></div><div><label for="btFile">Archivo (PDF, JPG, PNG o WEBP; máximo 1,1 MB)</label><input id="btFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" required></div></div><button class="bt-btn mt-3" type="submit">Guardar comprobante</button></form></div>':'<div class="bt-notice">Tenés acceso de solo lectura a los comprobantes de este negocio.</div>'}
      <div class="bt-card"><h3>Comprobantes guardados</h3>${(cache.attachments||[]).length?(cache.attachments||[]).map(a=>`<div class="bt-row"><div><strong>${esc(a.name)}</strong><div class="bt-muted">${esc(a.movementDescription||('Movimiento '+a.movementId))} · ${esc(a.uploadedByName||'')} · ${new Date(a.createdAt).toLocaleDateString('es-PY')}</div></div><button class="bt-btn" type="button" data-bt-download="${esc(a.id)}">Abrir</button></div>`).join(''):'<p class="bt-muted mb-0">No hay comprobantes adjuntos.</p>'}</div>`;
    const imp=root.querySelector('[data-bt-panel="import"]');
    if(imp)imp.innerHTML=`
      <div class="bt-notice">Importación disponible para el dueño y Supervisor. Se agregan registros nuevos sin borrar la información actual. Revisá el archivo antes de importar.</div>
      <div class="bt-card"><h3>Importar desde CSV o Excel</h3><form id="btImportForm"><div class="bt-grid"><div><label for="btImportTarget">Tipo de datos</label><select id="btImportTarget">${importTargets().map(key=>'<option value="'+esc(key)+'">'+esc(importTargetLabels[key]||key)+'</option>').join('')}</select></div><div><label for="btImportFile">Archivo CSV o Excel (.xlsx, .xls)</label><input id="btImportFile" type="file" accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel" required></div></div><div id="btImportPreview" class="bt-muted mt-3">Seleccioná un archivo para ver una vista previa.</div><button class="bt-btn mt-3" type="submit" disabled id="btImportSubmit">Importar registros</button></form></div>
      <div class="bt-card"><h3>Últimas importaciones</h3>${(cache.importLogs||[]).slice().reverse().slice(0,10).map(x=>`<div class="bt-row"><div><strong>${esc(x.target)}</strong><div class="bt-muted">${Number(x.rowsAdded||0)} filas · ${esc(x.createdBy||'')} · ${new Date(x.createdAt).toLocaleString('es-PY')}</div></div></div>`).join('')||'<p class="bt-muted mb-0">No hay importaciones registradas.</p>'}</div>`;
    if(imp){
      const help=document.createElement('p');
      help.id='btProductGuide';help.className='bt-muted mt-2';
      help.textContent='Columnas obligatorias de la primera hoja o CSV • Nombre y Precio (Gs.). Opcionales • Categoría y Disponibilidad (Disponible o Sin stock). Hasta 1.000 productos. Solo se agregan registros nuevos.';
      help.hidden=imp.querySelector('#btImportTarget')?.value!=='products';
      imp.querySelector('#btImportPreview')?.before(help);
    }
    root.querySelector('[data-bt-panel="offline"]').innerHTML=`
      <div class="bt-card"><h3>Sincronización segura</h3><div id="btOfflineStatus" class="mb-3"></div><p class="bt-muted">Si se corta Internet, las tareas, comprobantes e importaciones realizadas desde esta sección se guardan temporalmente en este dispositivo. Al recuperar la conexión, MATTSYSTEM las envía al servidor y evita repetir operaciones ya sincronizadas.</p><p class="bt-muted">Mantené esta pestaña abierta y no recargues la página mientras estés sin conexión. No cierres sesión ni borres los datos del navegador hasta que la cola quede vacía. Los archivos Excel requieren que el lector se haya cargado previamente con Internet; CSV también funciona sin conexión. La edición general de movimientos y otros módulos todavía requiere conexión.</p><button type="button" class="bt-btn" id="btSyncNow">Sincronizar ahora</button></div>
      <div class="bt-card"><h3>Alcance actual del modo sin conexión</h3><ul class="bt-muted mb-0"><li>Cola local de operaciones pendientes aislada por navegador/dispositivo.</li><li>Reintento automático al recuperar conexión.</li><li>Identificador único por operación para evitar duplicados.</li><li>La primera sincronización requiere haber iniciado sesión y tener acceso al negocio.</li></ul></div>`;
    setStatus();
  };
  const parseCSV = text => {
    const firstLine=String(text).split(/\r?\n/,1)[0]||'';
    const counts={',':0,';':0,'\t':0};let inQuotes=false;
    for(let i=0;i<firstLine.length;i++){const c=firstLine[i];if(c==='"'&&inQuotes&&firstLine[i+1]==='"'){i++;continue;}if(c==='"'){inQuotes=!inQuotes;continue;}if(!inQuotes&&Object.prototype.hasOwnProperty.call(counts,c))counts[c]++;}
    const delimiter=Object.entries(counts).sort((a,b)=>b[1]-a[1])[0][0];
    const rows=[];let row=[],field='',quoted=false;
    for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'&&quoted&&text[i+1]==='"'){field+='"';i++;}else if(c==='"'){quoted=!quoted;}else if(c===delimiter&&!quoted){row.push(field);field='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(field);if(row.some(v=>String(v).trim()))rows.push(row);row=[];field='';}else field+=c;}
    row.push(field);if(row.some(v=>String(v).trim()))rows.push(row);if(rows.length<2)return [];
    const headers=rows.shift().map(h=>String(h).trim().replace(/^\uFEFF/,'').toLowerCase());
    if((quoted||new Set(headers.filter(Boolean)).size!==headers.filter(Boolean).length||rows.some(values=>values.length>headers.length)))throw new Error('Revisá las columnas y separadores del CSV. Cada encabezado debe ser único.');
    return rows.map(values=>Object.fromEntries(headers.map((h,i)=>[h,String(values[i]??'').trim()])));
  };
  let xlsxLoadPromise=null;
  const loadXLSX = () => {
    if(window.XLSX)return Promise.resolve();
    if(xlsxLoadPromise)return xlsxLoadPromise;
    xlsxLoadPromise=new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src='https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
      script.onload=()=>window.XLSX?resolve():reject(new Error('No se pudo inicializar el lector de Excel.'));
      script.onerror=()=>{xlsxLoadPromise=null;reject(new Error('No se pudo cargar el lector de Excel. Conectate a Internet o guardá la hoja como CSV.'));};
      document.head.appendChild(script);
    });
    return xlsxLoadPromise;
  };
  function productRows(rows){
    const names=new Map([['name','name'],['nombre','name'],['producto','name'],['precio','price'],['precio gs','price'],['price','price'],['categoria','category'],['category','category'],['available','available'],['disponibilidad','available']]);
    const yes=['true','si','1','disponible','en stock','con stock',''],no=['false','no','0','sin stock','agotado','no disponible'];
    const clean=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[().]/g,'').replace(/\s+/g,' ').trim();
    return rows.map((row,index)=>{
      const fields={};
      const reject=reason=>{throw new Error('Registro '+(index+1)+' · '+reason);};
      for(const [header,value] of Object.entries(row)){
        if(/_\d+$/.test(header)&&names.has(clean(header.replace(/_\d+$/,''))))reject('Hay columnas repetidas.');
        const key=names.get(clean(header));
        if(!key)continue;
        if(Object.hasOwn(fields,key))reject('Hay dos columnas para el mismo dato.');
        fields[key]=value;
      }
      const name=String(fields.name??'').trim(),category=String(fields.category??'').trim();
      if(!name||name.length>100)reject('Revisá la columna Nombre (1 a 100 caracteres).');
      if(category.length>60)reject('La categoría supera los 60 caracteres.');
      const raw=String(fields.price??'').trim().replace(/^(?:gs\.?|₲)\s*/i,'');
      if(!/^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(raw))reject('Revisá Precio. Usá 120000 o 120.000. Si es gratuito, escribí 0.');
      const price=Number(raw.replace(/\./g,''));
      if(!Number.isSafeInteger(price))reject('El precio excede el máximo admitido.');
      const state=clean(fields.available);
      if(!yes.includes(state)&&!no.includes(state))reject('Usá Disponible o Sin stock en Disponibilidad.');
      return {name,category,price,available:yes.includes(state)};
    });
  }
  function productPreview(rows){
    return '<strong>'+rows.length+' productos · Vista previa de los primeros 5</strong><ul style="padding:0;list-style:none;overflow-wrap:anywhere">'+rows.slice(0,5).map(p=>'<li style="padding:10px 0;border-bottom:1px solid #8885"><strong>'+esc(p.name)+'</strong> · Gs. '+p.price.toLocaleString('es-PY')+'<br>'+esc(p.category||'Sin categoría')+' · '+(p.available?'Disponible':'Sin stock')+'</li>').join('')+'</ul>';
  }
  let importRevision=0;
  const prepareImport = async file => {
    const revision=++importRevision,scope=activeScope,target=root.querySelector('#btImportTarget')?.value;
    const current=()=>revision===importRevision&&scope===activeScope&&target===root.querySelector('#btImportTarget')?.value;
    const products=target==='products';
    importRows=[];const preview=root.querySelector('#btImportPreview'),submit=root.querySelector('#btImportSubmit');if(submit)submit.disabled=true;if(!file){if(preview)preview.textContent='Seleccioná un archivo para ver una vista previa.';return;}
    if(file.size>5*1024*1024){if(preview)preview.textContent='El archivo supera el límite de 5 MB. Dividilo antes de importarlo.';return;}
    try{let rows;if(/\.csv$/i.test(file.name)||file.type==='text/csv')rows=parseCSV(await file.text());else{await loadXLSX();const book=XLSX.read(await file.arrayBuffer(),{type:'array',cellDates:false}),sheet=book.Sheets[book.SheetNames[0]];rows=XLSX.utils.sheet_to_json(sheet,{defval:'',raw:products});}
      if(!current())return;
      if(!rows.length)throw new Error('El archivo no contiene registros.');
      if(rows.length>1000)throw new Error('El archivo contiene '+rows.length+' filas. El máximo permitido es 1.000; dividilo en archivos más pequeños.');
      if(products){
        const normalized=productRows(rows);
        if(preview)preview.innerHTML=productPreview(normalized);
        importRows=normalized;if(submit)submit.disabled=false;return;
      }
      importRows=rows;if(preview)preview.innerHTML=`<strong>${importRows.length} filas detectadas</strong><div class="bt-muted">Vista previa (primeras 5 filas):</div><pre style="white-space:pre-wrap;max-height:150px;overflow:auto;font-size:10px">${esc(JSON.stringify(importRows.slice(0,5),null,2))}</pre>`;if(submit)submit.disabled=!importRows.length;
    }catch(error){if(current()&&preview)preview.textContent=error.message||'No se pudo leer el archivo.';}
  };
  const bindEvents = () => {
    root.addEventListener('click',async e=>{
      const tab=e.target.closest('[data-bt-tab]');if(tab){const key=tab.dataset.btTab;if(!tabs().some(([allowed])=>allowed===key))return;currentTab=key;render();root.querySelector('[data-bt-back]')?.focus();return;}
      if(e.target.closest('[data-bt-back]')){const previous=currentTab;currentTab='home';render();root.querySelector('[data-bt-tab="'+previous+'"]')?.focus();return;}
      if(e.target.closest('[data-bt-close]')){close();return;}
      const download=e.target.closest('[data-bt-download]');if(download){try{const r=await api('/api/business/tools?attachmentId='+encodeURIComponent(download.dataset.btDownload));const blob=await(await fetch(r.dataUrl)).blob();const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=r.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){notify(error.message||'No se pudo abrir el comprobante.');}}
      if(e.target.id==='btSyncNow')syncQueue();
    });
    root.addEventListener('change',async e=>{
      const status=e.target.closest('[data-bt-task-status]');if(status){try{const result=await queueOrSend({operationId:uid(),action:'task_status',taskId:status.dataset.btTaskStatus,status:status.value});notify(result.queued?'Cambio guardado en el dispositivo; se sincronizará al recuperar Internet.':'Estado de tarea actualizado.');}catch(error){notify(error.message||'No se pudo actualizar la tarea.');}}
      if(e.target.id==='btImportTarget'){
        root.querySelector('#btProductGuide').hidden=e.target.value!=='products';
        root.querySelector('#btImportFile').value='';
        await prepareImport(null);
      }
      if(e.target.id==='btImportFile')await prepareImport(e.target.files?.[0]);
    });
    root.addEventListener('submit',async e=>{
      if(e.target.id==='btTaskForm'){e.preventDefault();const button=e.target.querySelector('button[type="submit"]');button.disabled=true;try{const result=await queueOrSend({operationId:uid(),action:'task_create',title:root.querySelector('#btTaskTitle').value,description:root.querySelector('#btTaskDescription').value,assignedToUserId:root.querySelector('#btTaskAssignee').value,dueDate:root.querySelector('#btTaskDue').value||null});notify(result.queued?'Tarea guardada localmente; pendiente de sincronización.':'Tarea asignada correctamente.');await refresh();render();}catch(error){notify(error.message||'No se pudo asignar la tarea.');}finally{button.disabled=false;}}
      if(e.target.id==='btAttachmentForm'){e.preventDefault();const button=e.target.querySelector('button[type="submit"]'),file=root.querySelector('#btFile').files?.[0];if(!file)return;if(file.size>1100000){notify('El archivo supera el límite de 1,1 MB.');return;}button.disabled=true;try{const dataUrl=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('No se pudo leer el archivo.'));reader.readAsDataURL(file);});const result=await queueOrSend({operationId:uid(),action:'attachment_add',movementId:root.querySelector('#btMovement').value,name:file.name,mime:file.type,dataUrl});notify(result.queued?'Comprobante guardado en el dispositivo; se enviará al recuperar Internet.':'Comprobante adjuntado al movimiento.');await refresh();render();}catch(error){notify(error.message||'No se pudo adjuntar el comprobante.');}finally{button.disabled=false;}}
      if(e.target.id==='btImportForm'){e.preventDefault();if(root.querySelector('#btImportSubmit')?.disabled)return;if(!importRows.length){notify('No hay filas válidas para importar.');return;}const button=root.querySelector('#btImportSubmit');button.disabled=true;try{const result=await queueOrSend({operationId:uid(),action:'import_rows',target:root.querySelector('#btImportTarget').value,rows:importRows});notify(result.queued?'Importación guardada localmente; se enviará al recuperar Internet.':result.result?.alreadyApplied?'Esta importación ya estaba sincronizada; no se duplicaron registros.':`Importación completada: ${result.result?.rowsAdded||0} registros.`);importRows=[];await refresh();render();}catch(error){notify(error.message||'No se pudo importar el archivo.');}finally{button.disabled=false;}}
    });
  };
  const init = async () => {
    await Promise.resolve(window.PanaderiaAuthReady).catch(()=>null);currentUser=window.PanaderiaAuth?.user||null;
    const nav=document.getElementById('businessUtilityButton');
    const hasBusiness=!!(currentUser?.businessId||currentUser?.business_id);
    if(nav)nav.hidden=!currentUser||currentUser.isPlatformAdmin===true||!hasBusiness||currentUser.license?.valid!==true||!enabledModules().length;
    applyScope();
    if(!currentUser||currentUser.isPlatformAdmin===true||!hasBusiness||currentUser.license?.valid!==true){close();return;}
    if(root){syncQueue();return;}
    addStyles();if(!nav)return;
    root=document.createElement('div');root.id='businessToolsModal';root.setAttribute('aria-hidden','true');
    root.innerHTML=`<section class="bt-shell" role="dialog" aria-modal="true" aria-labelledby="btTitle"><header class="bt-head"><div><span class="bt-kicker">Herramientas del negocio</span><h2 id="btTitle">Gestión operativa</h2></div><button type="button" class="btn-close" aria-label="Cerrar" data-bt-close></button></header><div class="bt-body"><div class="bt-home"><h3 class="bt-home-title">¿Qué necesitás hacer?</h3><p class="bt-home-copy">Elegí una herramienta para trabajar en un solo apartado a la vez.</p><div class="bt-tabs"></div><button type="button" class="bt-module-link" data-page-link="modulos" data-bt-close><i class="bi bi-grid-3x3-gap" aria-hidden="true"></i> Ver módulos de mi licencia <i class="bi bi-chevron-right" aria-hidden="true"></i></button></div><div class="bt-view-nav bt-hidden"><button type="button" class="bt-back" data-bt-back><i class="bi bi-arrow-left" aria-hidden="true"></i> Herramientas</button><h3 id="btViewTitle"></h3></div><section data-bt-panel="tasks" class="bt-hidden"></section><section data-bt-panel="attachments" class="bt-hidden"></section><section data-bt-panel="import" class="bt-hidden"></section><section data-bt-panel="offline" class="bt-hidden"></section></div></section>`;
    document.body.appendChild(root);
    nav.addEventListener('click',e=>{e.preventDefault();currentTab='home';root.classList.add('open');root.setAttribute('aria-hidden','false');root.querySelector('.bt-tabs').innerHTML='<p class="bt-muted" role="status">Cargando herramientas…</p>';root.querySelector('.bt-home').classList.remove('bt-hidden');root.querySelector('.bt-view-nav').classList.add('bt-hidden');root.querySelectorAll('[data-bt-panel]').forEach(p=>p.classList.add('bt-hidden'));root.querySelector('[data-bt-close]')?.focus();refresh().then(()=>{if(root.classList.contains('open'))render();}).catch(error=>{if(!root.classList.contains('open'))return;render();notify(navigator.onLine?(error.message||'No se pudieron cargar las herramientas.'):'Sin conexión: se muestran los últimos datos guardados en este dispositivo.');});});
    root.addEventListener('click',e=>{if(e.target===root)close();});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&root.classList.contains('open'))close();});
    bindEvents();window.addEventListener('online',syncQueue);window.addEventListener('offline',setStatus);window.addEventListener('focus',syncQueue);await syncQueue();
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
  window.addEventListener('panaderia:authenticated',event=>{currentUser=event.detail||window.PanaderiaAuth?.user||null;applyScope();init();});
})();