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
   if(num(b?.valid)&&num(b?.total)&&b.valid<=b.total&&num(b.cronFailures30h)&&num(b.businessesMissingBackup)){
    const bad=b.valid<b.total||b.cronFailures30h>0,warn=b.businessesMissingBackup>0||b.status!=='operational'||!b.total;
    card('backups',bad?'critical':warn?'warning':'ok',bad?'Revisar ahora':warn?'Revisar':'Íntegros',b.valid+'/'+b.total+' válidos',b.cronFailures30h+' fallos recientes · '+b.businessesMissingBackup+' negocios sin copia reciente. Descarga cifrada disponible.');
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
