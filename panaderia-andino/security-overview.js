'use strict';
(()=>{
 const $=id=>document.getElementById(id),root=$('page-admin-security-overview'),button=$('msSecurityRefresh');
 if(!root||!button)return;
 const ids=['protection','activity','sessions','data','backups','ai','audit'];
 const admin=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true;
 const active=()=>admin()&&root.classList.contains('active');
 const num=v=>Number.isSafeInteger(v)&&v>=0;
 const put=(id,v)=>{$(id).textContent=String(v);};
 let seq=0,busy=false;
 function card(id,tone,state,value,detail){
  const badge=$('msSec-'+id+'-state');badge.dataset.tone=tone;badge.textContent=state;
  put('msSec-'+id+'-value',value);put('msSec-'+id+'-detail',detail);
 }
 function reset(){
  ids.forEach(id=>card(id,'unknown','Sin verificar','—','Pendiente de consulta.'));
  put('msSecurityOverall','Sin verificar');put('msSecuritySummary','Consultá los indicadores de protección.');put('msSecurityChecked','Última consulta: —');
 }
 function cancel(){++seq;busy=false;button.disabled=false;reset();}
 async function load(){
  if(!active()||busy)return;
  const auth=window.PanaderiaAuth,user=auth.user,token=++seq;
  const current=()=>token===seq&&active()&&window.PanaderiaAuth===auth&&auth.user===user;
  busy=true;button.disabled=true;reset();put('msSecurityOverall','Verificando…');
  try{
   const rs=await Promise.allSettled(['/api/health/ready','/api/admin/security','/api/admin/health','/api/admin/matt-ai-status'].map(url=>Promise.resolve().then(()=>auth.api(url))));
   if(!current())return;
   const get=i=>rs[i].status==='fulfilled'?rs[i].value:null;
   const ready=get(0),security=get(1),health=get(2)?.metrics,ai=get(3);
   const csp=document.querySelector('meta[data-mattsystem-csp="1"]')?.content||'';
   const policy=csp.includes("script-src-attr 'none'")&&csp.includes("script-src 'self'")&&!csp.includes("'unsafe-inline'")&&!csp.includes("'unsafe-eval'");
   card('protection',policy?'ok':'unknown',policy?'CSP presente':'Sin verificar',policy?'Política de scripts':'—','Protección SQL en el código publicado. El firewall se verifica en Vercel.');
   const s=security?.signals;
   if(s?.available===true&&['activeConnectionBlocks','repeatedConnections','multiAccountConnections','recordedFailures'].every(k=>num(s[k]))){
    const warn=s.activeConnectionBlocks+s.repeatedConnections+s.multiAccountConnections>0;
    card('activity',warn?'warning':'ok',warn?'Revisar':'Sin patrones',s.repeatedConnections+' conexiones',s.activeConnectionBlocks+' bloqueadas · '+s.multiAccountConnections+' contra varias cuentas · 1 h.');
   }
   const a=security?.summary;
   if(num(a?.active_users)&&num(a?.locked_accounts))card('sessions',a.locked_accounts?'warning':'ok',a.locked_accounts?'Revisar':'Consultado',a.active_users+' usuarios activos',a.locked_accounts+' cuentas bloqueadas. Gestioná las sesiones en el Centro de seguridad.');
   const c=ready?.checks,db=ready?.ok===true&&c?.database===true&&c?.signedContext===true&&c?.applicationRole===true&&c?.schema===true;
   if(ready)card('data',db?'ok':'critical',db?'Verificado':'Revisar',db?'4/4 controles':'Sin confirmar',db?'Base, contexto firmado, rol y esquema correctos.':'No se confirmaron todos los controles.');
   const b=health?.checks?.backups;
   if(num(b?.valid)&&num(b?.total)&&b.valid<=b.total&&num(b.cronFailures7d)&&num(b.businessesMissingBackup)){
    const bad=b.valid<b.total||b.cronFailures7d>0,warn=b.businessesMissingBackup>0||b.status!=='operational'||!b.total;
    card('backups',bad?'critical':warn?'warning':'ok',bad?'Revisar ahora':warn?'Revisar':'Íntegros',b.valid+'/'+b.total+' válidos',b.cronFailures7d+' fallos recientes · '+b.businessesMissingBackup+' negocios sin copia reciente. Descarga cifrada disponible.');
   }
   if(typeof ai?.enabled==='boolean'&&typeof ai?.freeEnabled==='boolean')card('ai','ok',ai.enabled?'Habilitado':'Suspendido',ai.freeEnabled?'Chat libre habilitado':'Chat libre desactivado','Límites y permisos desde el control de Matt AI.');
   const build=document.querySelector('meta[name="mattsystem-build"]')?.content||'sin identificar';
   if(num(health?.totals?.auditEvents24h))card('audit','ok','Consultado',health.totals.auditEvents24h+' eventos · 24 h','Versión: '+build+'. Auditoría npm en compilación.');
   const tones=ids.map(id=>$('msSec-'+id+'-state').dataset.tone),issues=tones.filter(t=>t==='critical'||t==='warning').length,unknown=tones.filter(t=>t==='unknown').length;
   put('msSecurityOverall',issues?'Hay controles para revisar':unknown?'Verificación parcial':'Controles consultados');
   put('msSecuritySummary',issues+' con avisos · '+unknown+' sin verificar. No equivale a una certificación.');
   put('msSecurityChecked','Última consulta: '+new Date().toLocaleString('es-PY',{timeZone:'America/Asuncion'}));
  }catch(_){if(current())put('msSecurityOverall','No se pudo verificar');}
  finally{if(token===seq){busy=false;button.disabled=false;}}
 }
 button.addEventListener('click',()=>void load());
 window.addEventListener('panaderia:pagenavigate',e=>{if(e.detail?.page==='admin-security-overview'&&active())void load();else cancel();});
 window.addEventListener('panaderia:authenticated',()=>{if(!admin())cancel();else if(active())void load();});
 Promise.resolve(window.PanaderiaAuthReady).then(()=>{if(active())void load();}).catch(()=>{});
})();

/* Control Center: read-only dashboard using existing owner-authorized endpoints. */
(()=>{
 const root=document.getElementById('page-admin-control'),refresh=document.getElementById('cc-refresh');
 if(!root||!refresh)return;
 const el=id=>document.getElementById('cc-'+id);
 const owner=()=>window.PanaderiaAuth?.user?.isPlatformAdmin===true&&!window.PanaderiaAuth?.selectedBusinessId;
 const active=()=>owner()&&root.classList.contains('active');
 const num=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
 const put=(id,v,tone)=>{const n=el(id);if(!n)return;n.textContent=v==null?'—':String(v);if(tone)n.dataset.ccTone=tone;else delete n.dataset.ccTone;};
 const date=v=>{if(!v)return '—';const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString('es-PY',{timeZone:'America/Asuncion',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}):'—';};
 const label=s=>({operational:'Operativo',healthy:'Estable',warning:'Revisar',critical:'Crítico',unknown:'Sin verificar',not_applicable:'No aplica',not_verified:'Sin verificar'}[s]||'Sin verificar');
 const tone=s=>['operational','healthy'].includes(s)?'ok':s==='critical'?'error':s==='warning'?'warn':undefined;
 const text=(tag,value)=>{const n=document.createElement(tag);n.textContent=String(value??'—');return n;};
 let seq=0,busy=false;
 function reset(){el('recovery')?.remove();root.querySelectorAll('[data-cc-value]').forEach(n=>{n.textContent='—';delete n.dataset.ccTone;});root.querySelectorAll('[data-cc-list]').forEach(n=>n.replaceChildren(text('p','Sin consultar')));el('chart-line')?.removeAttribute('points');el('chart-area')?.removeAttribute('d');el('ring')?.style.removeProperty('--cc-progress');put('online','Sistema: sin consultar');put('update','Última consulta: —');}
 function list(id,rows,empty){const n=el(id);n.replaceChildren();if(!rows.length){n.append(text('p',empty));return;}for(const row of rows){const line=document.createElement('div');line.append(text('strong',row[0]),text('time',row[1]));n.append(line);}}
 function timeline(rows){const n=el('timeline');n.replaceChildren();if(!rows.length){n.append(text('p','Sin actividad registrada'));return;}for(const r of rows.slice(0,5)){const item=document.createElement('article');item.className='cc-timeline-event';const mark=document.createElement('span');mark.className='cc-event-icon';const icon=document.createElement('i');icon.className='bi bi-clock-history';mark.append(icon);const copy=document.createElement('div');copy.append(text('strong',r.action||'Actividad registrada'),text('p',[r.actor_name||'Sistema',r.business_name].filter(Boolean).join(' · ')),text('time',date(r.created_at)));item.append(mark,copy);n.append(item);}}
 function chart(events){const bins=Array(12).fill(0);const now=Date.now();for(const e of events){const age=now-new Date(e.created_at).getTime();if(e.action==='auth.login_success'&&age>=0&&age<86400000)bins[11-Math.floor(age/7200000)]++;}const max=Math.max(1,...bins);const points=bins.map((v,i)=>[i*260/11,68-v/max*62]);el('chart-line').setAttribute('points',points.map(p=>p.join(',')).join(' '));el('chart-area').setAttribute('d','M0 68 L'+points.map(p=>p.join(' ')).join(' L')+' L260 68 Z');put('chart-note','Muestra de hasta 100 eventos de acceso');}
 function status(id,value,kind,checked){put(id+'-status',value,kind);put(id+'-checked',checked);}
 let savingBackup=false;
 function renderRecovery(checks,ready,current,auth){
  const host=el('ring')?.closest('.cc-health-detail');if(!host)return;
  const box=document.createElement('section');box.id='cc-recovery';
  box.style.cssText='margin-top:10px;padding:12px;border:1px solid var(--m8-line,#8987ac55);border-radius:10px;display:grid;gap:8px;font-size:13px;line-height:1.45;overflow-wrap:anywhere';
  host.after(box);
  const add=(tag,message)=>{const n=text(tag,message);box.append(n);return n;};
  function action(title,fn){
   const b=add('button',title);b.type='button';b.className='cc-btn';
   b.style.cssText='white-space:normal;height:auto;min-height:38px;justify-content:center;background:#4937ab;color:white;border-radius:8px';
   b.addEventListener('click',()=>{if(current())fn(b);});return b;
  }
  const env=ready?.environment==='preview'?'Pruebas':ready?.environment==='production'?'Producción':'Entorno sin verificar';
  add('strong',env+' · '+(ready?.ok===true?'Conexión verificada':'Revisá la conexión'));
  if(checks.backups) add('small',ready?.environment==='production'?'Respaldo semanal automático · Se comprueba cada madrugada de Paraguay.':'Respaldo semanal · La ejecución automática corresponde a producción. En pruebas podés crear una copia manual.');
  const names={database:'Base de datos',application:'Aplicación',security:'Seguridad',backups:'Respaldos',modules:'Módulos'};
  for(const [key,name] of Object.entries(names)){
   const item=checks[key]||{};
   if(['healthy','operational','not_applicable'].includes(item.status))continue;
   add('strong',name+' · '+label(item.status));
   if(key==='backups'){
    if(num(item.valid)&&num(item.total))add('div',item.valid+' de '+item.total+' copias válidas. Última copia: '+date(item.latestAt)+'.');
    if(item.businessesMissingBackup>0||item.ageHours>168||item.total===0){
     add('div','Cada negocio activo necesita una copia válida cada 7 días. '+(item.businessesMissingBackup>0?'Negocios sin respaldo reciente: '+item.businessesMissingBackup+'.':''));
     if(ready?.ok===true&&['preview','production'].includes(ready.environment)){
      const note=add('div','');note.setAttribute('role','status');
      action('Crear respaldo en el servidor',async b=>{
       if(savingBackup||busy)return;
       const userForBackup=auth.user;savingBackup=true;b.disabled=true;let saved=false;
       try{
        note.textContent='Buscando negocios activos…';
        const result=await auth.api('/api/admin/businesses');
        if(!current())return;
        const list=(result.businesses||result.items||[]).filter(x=>x.active===true);
        if(list.length!==1||!list[0].id){note.textContent='Elegí el negocio en Gestionar respaldos.';return;}
        const business=list[0];
        if(!window.confirm(env+' · ¿Guardar una copia operativa de '+business.name+' en el servidor? No se restauran ni se eliminan datos.')){note.textContent='';return;}
        if(!current())return;
        note.textContent='Guardando copia…';
        const reply=await auth.api('/api/business/backups',{method:'POST',headers:{'x-business-id':business.id},body:JSON.stringify({action:'create',label:'Respaldo manual desde el Panel de salud'})});
        saved=reply?.ok===true&&!!reply.backup?.id;
        if(!saved)throw Error('unconfirmed');
       }catch(_){if(current())note.textContent='No se confirmó la copia. Revisá el historial antes de volver a intentarlo.';}
       finally{savingBackup=false;b.disabled=false;}
       if(saved&&active()&&auth.user===userForBackup)await load();
      });
     }
    }
    if(item.cronFailures7d>0)add('div','Fallos pendientes en 7 días: '+item.cronFailures7d+'. Una copia manual no corrige la programación.');
    if(item.valid<item.total)add('div','Hay copias con errores de integridad. Revisalas antes de restaurar.');
    action('Gestionar respaldos',()=>{}).dataset.adminGo='admin-backups';
   }else if(key==='application'&&num(item.errors24h)){
    add('div',item.errors24h+' errores y '+item.slowApi24h+' solicitudes lentas en las últimas 24 h. El aviso se retira al quedar sin errores, con menos de 3 demoras y ninguna de más de 10 segundos en esa ventana.');
    action('Abrir Centro técnico',()=>{}).dataset.adminGo='admin-tecnico';
   }else if(key==='security'&&item.lockedAccounts>0)add('div','Cuentas con bloqueo activo: '+item.lockedAccounts+'.');
   else if(key==='modules'&&item.activeUnimplemented>0)add('div','Módulos activos sin implementar: '+item.activeUnimplemented+'.');
  }
  add('small','El porcentaje indica controles operativos entre los evaluados. Los avisos históricos se conservan.');
  action('Volver a comprobar',()=>{if(!savingBackup)void load();});
 }
 async function load(){if(!active()||busy)return;const auth=window.PanaderiaAuth,user=auth.user,token=++seq;const current=()=>active()&&window.PanaderiaAuth===auth&&auth.user===user&&token===seq;busy=true;refresh.disabled=true;reset();put('online','Consultando…');try{
 const res=await Promise.allSettled(['/api/health/ready','/api/admin/security','/api/admin/health','/api/admin/activity','/api/admin/maintenance'].map(p=>Promise.resolve().then(()=>auth.api(p))));
 if(!current())return;
 const get=i=>res[i].status==='fulfilled'?res[i].value:null;
 const ready=get(0),security=get(1),health=get(2),activity=get(3),maintenance=get(4)?.settings;
 const checks=health?.metrics?.checks||{},app=checks.application,backup=checks.backups,summary=security?.summary,stamp=date(new Date()),metrics=health?.metrics;
 const healthAlerts=Array.isArray(metrics?.alerts)?metrics.alerts.filter(a=>a.level!=='info'):null;
 const notifications=Array.isArray(activity?.notifications)?activity.notifications.filter(n=>!n.read_at):null;
 if(health){put('general',label(health.overall));put('general-note',healthAlerts?healthAlerts.length+' avisos del diagnóstico':'Diagnóstico consultado');}
 if(ready)put('online',ready.ok===true?'Sistema: En línea':'Sistema: Revisar',ready.ok===true?'ok':'warn');else put('online','Sistema: Sin verificar');
 if(notifications&&healthAlerts){put('alerts',notifications.length+healthAlerts.length);put('alerts-note',notifications.length+' avisos · '+healthAlerts.length+' diagnóstico');}
 if(summary){put('users',num(summary.active_users)?summary.active_users:null);put('sessions-note','Sin conteo de sesiones simultáneas');put('sessions','—');put('sessions-card','—');status('access','Consultado','ok',stamp);}
 if(Array.isArray(security?.events))chart(security.events);
 if(ready?.checks){const keys=['database','signedContext','applicationRole','schema'];const verified=keys.filter(k=>ready.checks[k]===true).length;put('protection',verified+'/'+keys.length);put('checks',verified+'/'+keys.length);put('data-check',ready.checks.database===true?'Conectada':'Sin confirmar',ready.checks.database===true?'ok':'warn');put('system-check',ready.checks.schema===true?'Verificado':'Sin confirmar',ready.checks.schema===true?'ok':'warn');status('security',verified===keys.length?'Verificado':'Revisar',verified===keys.length?'ok':'warn',stamp);}
 if(summary)put('auth-check',num(summary.locked_accounts)?summary.locked_accounts+' bloqueadas':'Sin verificar',summary.locked_accounts===0?'ok':'warn');
 if(notifications){put('alerts-card',notifications.length);status('activity',notifications.length?'Requiere atención':'Sin avisos',notifications.length?'warn':'ok',stamp);}
 if(num(metrics?.totals?.auditEvents24h))put('events',metrics.totals.auditEvents24h);
 if(Array.isArray(activity?.activities)){const rows=activity.activities;timeline(rows);list('events-list',rows.slice(0,3).map(r=>[r.action||'Actividad',date(r.created_at)]),'Sin eventos registrados');}
 if(app){put('usage',num(app.events24h)?app.events24h:null);put('usage-note','Eventos registrados en 24 h');put('latency',num(app.p95ApiMs)?app.p95ApiMs+' ms':null);put('errors',num(app.errors24h)?app.errors24h:null);put('app-status',label(app.status),tone(app.status));}
 if(checks.database)put('database-status',label(checks.database.status),tone(checks.database.status));
 if(health){const services=['database','application','security','backups','modules'].map(k=>checks[k]?.status).filter(Boolean);const tested=services.filter(s=>['operational','healthy','warning','critical'].includes(s));const ok=tested.filter(s=>['operational','healthy'].includes(s)).length;put('services',tested.length?ok+'/'+tested.length:'—');put('service-status',tested.length?ok+'/'+tested.length:'—');if(tested.length){const pct=Math.round(ok/tested.length*100);put('health-percent',pct+'%');el('ring').style.setProperty('--cc-progress',pct+'%');}status('health',label(health.overall),tone(health.overall),stamp);renderRecovery(checks,ready,current,auth);}
 if(maintenance){const scheduled=maintenance.enabled===true&&maintenance.startsAt&&new Date(maintenance.startsAt).getTime()>Date.now();put('maintenance',maintenance.active?'Activado':'Desactivado');put('window',scheduled?date(maintenance.startsAt):'Sin programar');put('maintenance-start',date(maintenance.startsAt));put('maintenance-end',date(maintenance.endsAt));put('maintenance-updated',date(maintenance.updatedAt));status('maintenance',maintenance.active?'Activo':scheduled?'Programado':'Inactivo',maintenance.active?'warn':scheduled?'ok':undefined,stamp);}
 if(backup){put('backup',date(backup.latestAt));put('backup-card',date(backup.latestAt));put('backup-note',label(backup.status));const pct=num(backup.valid)&&num(backup.total)&&backup.total>0?Math.round(100*backup.valid/backup.total)+'%':'—';put('integrity',pct);put('integrity-card',pct);put('integrity-note',num(backup.total)?backup.valid+'/'+backup.total+' copias válidas':'Sin verificar');status('backups',label(backup.status),tone(backup.status),stamp);const rows=Array.isArray(health.history)?health.history.filter(r=>r.metrics?.checks?.backups).slice(0,5):[];list('backup-list',rows.map(r=>[date(r.captured_at),r.metrics.checks.backups.valid+'/'+r.metrics.checks.backups.total+' válidos']),'Sin historial de verificaciones');}
 put('update','Última consulta: '+stamp+(res.some(x=>x.status==='rejected')?' · Consulta parcial':''));
 }catch(_){if(current())put('update','No se pudo actualizar');}finally{if(token===seq){busy=false;refresh.disabled=false;}}}
 function sync(){if(active())void load();else{seq++;busy=false;refresh.disabled=false;reset();}}
 refresh.addEventListener('click',()=>void load());
 window.addEventListener('panaderia:pagenavigate',sync);window.addEventListener('panaderia:authenticated',sync);window.addEventListener('panaderia:logout',()=>{seq++;busy=false;refresh.disabled=false;reset();});Promise.resolve(window.PanaderiaAuthReady).then(sync).catch(()=>{});
})();
