(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money=v=>'Gs. '+Number(v||0).toLocaleString('es-PY',{maximumFractionDigits:0});
let loadVersion=0;
function user(){return window.PanaderiaAuth?.user||null;}
function allowed(key){const u=user();if(!u)return false;if(u.isPlatformAdmin===true||u.role==='admin')return true;return u.permissions?.[key]===true;}
function modules(){return user()?.businessConfig?.modules||[];}
function selectedBranch(){return String($('#erpBranchSelect')?.value||'');}
function contextKey(){return [user()?.id||'',window.PanaderiaAuth?.selectedBusinessId||user()?.businessId||'',selectedBranch()].join('|');}
async function api(module,method='GET',body,branchId=selectedBranch()){
 const opts={method};
 if(body)opts.body=JSON.stringify({...body,module,...(branchId?{branchId}:{})});
 const endpoint='/api/business/erp?module='+encodeURIComponent(module)+(branchId?'&branchId='+encodeURIComponent(branchId):'');
 return window.PanaderiaAuth.api(endpoint,opts);
}
function mount(){
 const page=$('#erpContent')?.parentElement||$('#page-erp');if(!page||!user()||user().isPlatformAdmin===true&&!window.PanaderiaAuth?.selectedBusinessId)return false;
 if($('#businessImprovementPanel')){load();return true;}
 const heading=$('.page-heading',page);if(!heading)return false;
 const panel=document.createElement('section');panel.id='businessImprovementPanel';panel.className='panel settings-card mb-3';
 panel.innerHTML='<div class="d-flex justify-content-between align-items-start flex-wrap gap-2"><div><p class="eyebrow mb-1">CONTROL Y MEJORA</p><h2 class="h5 mb-1">Resumen operativo</h2><p class="text-muted small mb-0">Indicadores disponibles según tu licencia y permisos.</p></div><button type="button" class="btn btn-sm btn-outline-bakery" id="refreshBusinessImprovement">Actualizar</button></div><div id="businessImprovementStatus" class="small text-muted mt-3">Preparando resumen…</div><div id="businessImprovementMetrics" class="row g-2 mt-1"></div><div id="businessImprovementDetails" class="mt-3"></div>';
 heading.insertAdjacentElement('afterend',panel);
 $('#refreshBusinessImprovement',panel).addEventListener('click',load);
 load();return true;
}
function metric(label,value,detail){return '<div class="col-6 col-xl-3"><div class="border rounded-3 p-3 h-100"><small class="text-muted">'+esc(label)+'</small><div class="h5 mt-1 mb-1">'+esc(value)+'</div><small class="text-muted">'+esc(detail||'')+'</small></div></div>';}
async function load(){
 if(!$('#businessImprovementPanel'))return;
 const version=++loadVersion,scope=contextKey(),branchId=selectedBranch(),consolidated=branchId==='all';
 const status=$('#businessImprovementStatus'),metrics=$('#businessImprovementMetrics'),details=$('#businessImprovementDetails');
 if(status)status.textContent='Actualizando información…';
 if(metrics)metrics.innerHTML='';
 if(details)details.innerHTML='';
 try{
  const configured=modules(),jobs=[],requested=[],u=user(),active=$('#erpContent')?.dataset.erpActiveModule||'';
  const entitled=key=>configured.includes(key)&&(u?.isPlatformAdmin===true||(u?.license?.valid!==false&&(!Array.isArray(u?.license?.modules)||u.license.modules.includes(key))));
  const only=key=>!active||active===key;
  const showInventory=only('inventory')&&!consolidated&&entitled('inventory')&&allowed('inventory.view');
  const showCash=only('cash')&&!consolidated&&entitled('cash')&&allowed('cash.view');
  const showReports=only('reports')&&entitled('reports')&&allowed('reports.view');
  const panel=$('#businessImprovementPanel');if(panel)panel.hidden=!(showInventory||showCash||showReports);
  if(!(showInventory||showCash||showReports))return;
  for(const [module,enabled] of [['inventory',showInventory],['cash',showCash],['reports',showReports]]){
   if(enabled){requested.push(module);jobs.push(api(module,'GET',undefined,branchId).then(x=>[module,x]));}
  }
  const results=await Promise.allSettled(jobs),data={};
  if(version!==loadVersion||scope!==contextKey())return;
  results.forEach(r=>{if(r.status==='fulfilled')data[r.value[0]]=r.value[1];});
  const inventory=data.inventory||{},products=inventory.products||[],movements=inventory.movements||[];
  const low=products.filter(p=>Number(p.min_stock)>0&&Number(p.stock)<=Number(p.min_stock));
  const wastes=movements.filter(m=>m.movement_type==='waste');
  const wasteQty=wastes.reduce((a,m)=>a+Number(m.quantity||0),0);
  const sessions=(data.cash?.sessions||[]),open=sessions.find(s=>s.status==='open');
  const months=data.reports?.months||[],month=months[months.length-1]||{};
  const cards=[];
  if(showInventory&&data.inventory)cards.push(metric('Productos bajo mínimo',String(low.length),low.length?'Requieren reposición':'Sin alertas de stock'));
  if(showInventory&&data.inventory)cards.push(metric('Pérdidas registradas',String(wastes.length),wasteQty.toLocaleString('es-PY')+' unidades en el historial'));
  if(showCash&&data.cash)cards.push(metric('Estado de caja',open?'Abierta':'Cerrada',open?'Apertura '+money(open.opening_amount):'No hay sesión abierta'));
  if(showReports&&data.reports)cards.push(metric('Resultado del mes',money(month.net_profit),'Estimación según ventas, costos y gastos registrados'));
  const moduleNames={inventory:'Inventario',cash:'Caja',reports:'Informes'};
  for(const module of requested)if(!data[module])cards.push(metric(moduleNames[module],'No disponible','No se pudo consultar la información.'));
  if(metrics)metrics.innerHTML=cards.join('')||'<div class="col-12"><p class="text-muted small">No hay módulos operativos disponibles para este usuario o licencia.</p></div>';
  let html='';
  if(showInventory&&data.inventory)html+='<div class="border rounded-3 p-3 mb-2"><strong>Alertas de reposición</strong>'+(low.length?'<div class="table-responsive mt-2"><table class="table table-sm mb-0"><thead><tr><th>Producto</th><th>Existencia</th><th>Mínimo</th></tr></thead><tbody>'+low.slice(0,12).map(p=>'<tr><td>'+esc(p.name)+'</td><td>'+esc(p.stock)+' '+esc(p.unit||'')+'</td><td>'+esc(p.min_stock)+'</td></tr>').join('')+'</tbody></table></div>':'<p class="small text-muted mb-0 mt-2">No hay productos por debajo del mínimo configurado.</p>')+'</div>';
  if(showCash&&data.cash)html+='<div class="border rounded-3 p-3 mb-2"><strong>Cierre y arqueo de caja</strong>'+(open?'<p class="small text-muted mt-1 mb-2">Apertura: '+money(open.opening_amount)+' · Iniciada: '+esc(open.opened_at?new Date(open.opened_at).toLocaleString('es-PY'):'')+'</p>'+(allowed('cash.close')?'<form id="businessImprovementCloseCash" class="row g-2 align-items-end" data-context-key="'+esc(scope)+'"><input type="hidden" name="sessionId" value="'+esc(open.id)+'"><input type="hidden" name="branchId" value="'+esc(open.branch_id||branchId)+'"><div class="col-sm-6"><label class="form-label small" for="businessImprovementClosingAmount">Efectivo contado al cierre</label><input class="form-control" id="businessImprovementClosingAmount" name="closingAmount" type="number" min="0" step="1" required></div><div class="col-sm-6"><button class="btn btn-outline-danger" type="submit">Cerrar caja y calcular diferencia</button></div></form>':'<p class="small text-muted mb-0">Tu rol puede consultar caja, pero no tiene permiso para cerrarla.</p>'):'<p class="small text-muted mb-0 mt-2">No hay una caja abierta. Abrila desde el módulo Caja.</p>')+'</div>';
  if(showInventory&&data.inventory)html+='<div class="border rounded-3 p-3 mb-2"><strong>Pérdidas de inventario</strong><p class="small text-muted mb-0 mt-1">Se registraron '+wastes.length+' movimientos de pérdida, con un total de '+wasteQty.toLocaleString('es-PY')+' unidades. El detalle y la carga se realizan desde Inventario.</p></div>';
  if(consolidated)html='<p class="small text-muted">Informe consolidado. Seleccioná una sucursal para consultar inventario o gestionar su caja.</p>'+html;
  if(details)details.innerHTML=html||'<p class="small text-muted">No hay información operativa disponible.</p>';
  const branchName=$('#erpBranchSelect')?.selectedOptions?.[0]?.textContent||'Sucursal predeterminada';
  if(status)status.textContent=branchName+' · Resumen actualizado · '+new Date().toLocaleString('es-PY')+(results.some(r=>r.status==='rejected')?' · Algunas consultas no estuvieron disponibles.':'');
 }catch(e){if(version===loadVersion&&scope===contextKey()&&status)status.textContent=e.message||'No se pudo actualizar el resumen.';}
}
document.addEventListener('submit',async e=>{
 const form=e.target.closest('#businessImprovementCloseCash');if(!form)return;e.preventDefault();
 const button=form.querySelector('button[type="submit"]');button.disabled=true;
 try{
  const closingAmount=Number(form.elements.closingAmount.value),sessionId=form.elements.sessionId.value,branchId=String(form.elements.branchId?.value||'');
  if(form.dataset.contextKey!==contextKey()||!branchId||branchId==='all')throw new Error('La sucursal cambió. Actualizá el resumen antes de cerrar la caja.');
  if(!allowed('cash.close'))throw new Error('Tu usuario no tiene permiso para cerrar caja.');
  if(!Number.isFinite(closingAmount)||closingAmount<0)throw new Error('Ingresá un importe contado válido.');
  const result=await api('cash','POST',{action:'close',sessionId,closingAmount},branchId);
  const expected=Number(result.session?.expected_amount||0),difference=Number(result.session?.difference||0);
  window.alert('Caja cerrada. Esperado: '+money(expected)+'. Diferencia: '+money(difference)+'.');
  await load();
 }catch(err){window.alert(err.message||'No se pudo cerrar la caja.');}
 finally{button.disabled=false;}
});
function init(){if(mount())return;const observer=new MutationObserver(()=>{if(mount())observer.disconnect();});observer.observe(document.body,{childList:true,subtree:true});}
document.addEventListener('DOMContentLoaded',init);
document.addEventListener('change',event=>{if(event.target?.id==='erpBranchSelect')load();});
window.addEventListener('panaderia:branch-changed',load);
window.addEventListener('mattsystem:erp-module-changed',load);
window.addEventListener('panaderia:expenses-saved',event=>{const scope=event.detail||{};if([scope.userId,scope.businessId,scope.branchId].join('|')===contextKey())load();});
window.addEventListener('panaderia:authenticated',()=>{loadVersion++;init();});
window.addEventListener('panaderia:business-addons-ready',load);
window.addEventListener('hashchange',()=>{if(location.hash==='#erp')load();});
})();
