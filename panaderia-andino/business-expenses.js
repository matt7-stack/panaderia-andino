'use strict';
(() => {
  const categories = [
    'Insumos y mercadería','Materia prima','Envases y embalajes','Servicios básicos','Agua','Electricidad',
    'Internet y telefonía','Alquiler','Salarios','Cargas sociales','Honorarios profesionales','Impuestos y tasas',
    'Contabilidad','Transporte y flete','Combustible','Mantenimiento','Reparaciones','Limpieza','Seguridad','Seguros',
    'Publicidad y marketing','Comisiones bancarias','Intereses y préstamos','Software y suscripciones',
    'Equipos y herramientas','Capacitación','Viáticos','Otros gastos'
  ];
  const payments = ['Efectivo','Transferencia','Tarjeta','QR'];
  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const today = () => {
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    return ['year','month','day'].map(key=>parts.find(part=>part.type===key).value).join('-');
  };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const drafts=new Map();
  let formScope='',busy=false;
  function context(){const user=window.PanaderiaAuth?.user;return {userId:String(user?.id||''),businessId:String(window.PanaderiaAuth?.selectedBusinessId||user?.businessId||''),branchId:String($('#erpBranchSelect')?.value||'')};}
  function scopeKey(scope=context()){return [scope.userId,scope.businessId,scope.branchId].join('|');}
  function storageKey(scope){return 'mattsystem-expense-pending-v1:'+scope;}
  function readRows(){return $$('.bulk-expense-row').map(row=>({date:row.querySelector('[data-expense-date]').value,description:row.querySelector('[data-expense-description]').value.trim(),category:row.querySelector('[data-expense-category]').value,amount:Number(row.querySelector('[data-expense-amount]').value),payment:row.querySelector('[data-expense-payment]').value,cashMode:row.querySelector('[data-expense-cash-mode]').value}));}
  function resultMessage(message,kind='danger'){
    const panel=$('#bulkExpensePanel');if(!panel)return;
    panel.querySelector('.bulk-expense-result')?.remove();
    const status=document.createElement('div');status.className='alert alert-'+kind+' mt-3 mb-0 bulk-expense-result';status.setAttribute('role',kind==='danger'?'alert':'status');status.textContent=message;panel.appendChild(status);
  }
  function clearPending(key){try{sessionStorage.removeItem(storageKey(key));}catch(_){}const draft=drafts.get(key);if(draft)delete draft.pending;}
  function rememberDraft(){if(formScope&&!drafts.get(formScope)?.pending)drafts.set(formScope,{items:readRows()});}
  function syncControls(){
    const form=$('#bulkExpenseForm'),button=$('#saveBulkExpenses');if(!form||!button)return;
    const scope=context(),user=window.PanaderiaAuth?.user,pending=drafts.get(formScope)?.pending;
    const erp=$('#erpContent'),activeModule=erp?.dataset.erpActiveModule;
    const cashWorkspace=!erp||activeModule==='cash';
    const licensed=user?.isPlatformAdmin===true||(user?.license?.valid!==false&&(!Array.isArray(user?.license?.modules)||user.license.modules.includes('cash')));
    const allowed=!!user&&cashWorkspace&&licensed&&(user.isPlatformAdmin===true||(user.businessConfig?.modules||[]).includes('cash'))&&(user.isPlatformAdmin===true||user.role==='admin'||user.permissions?.['cash.manage']===true);
    $('#bulkExpensePanel').hidden=!allowed;
    const protocolReady=window.PanaderiaExpenseProtocol===1;
    const valid=protocolReady&&!!scope.businessId&&!!scope.branchId&&scope.branchId!=='all'&&scopeKey(scope)===formScope;
    form.querySelectorAll('input,select,[data-remove-expense-row]').forEach(input=>{input.disabled=busy||!!pending||!valid;});
    $('#addBulkExpenseRow').disabled=busy||!!pending||!valid||$$('.bulk-expense-row').length>=250;
    $$('.bulk-expense-row').forEach(row=>{const mode=row.querySelector('[data-expense-cash-mode]');if(mode)mode.disabled=busy||!!pending||!valid||row.querySelector('[data-expense-payment]').value!=='Efectivo';});
    button.disabled=busy||!valid||!allowed;button.innerHTML=busy?'<i class="bi bi-hourglass-split"></i> Guardando…':pending?'Comprobar y reintentar la misma carga':'Guardar gastos';
    const branch=$('#erpBranchSelect'),label=branch?.selectedOptions?.[0]?.textContent||'';
    $('#bulkExpenseScope').textContent=!protocolReady?'Recargá el sistema para actualizar el registro de gastos.':valid?'Destino: '+label:'Seleccioná una sucursal concreta para registrar gastos.';
    $('#discardBulkExpensePending').hidden=!pending||busy;
  }
  function syncContext(){
    if(!$('#bulkExpenseForm'))return;
    const next=scopeKey();
    if(next!==formScope){
      rememberDraft();formScope=next;
      let draft=drafts.get(next);
      if(!draft){try{const pending=JSON.parse(sessionStorage.getItem(storageKey(next))||'null');if(pending&&scopeKey(pending.context)===next&&Array.isArray(pending.items)&&pending.requestId)draft={items:pending.items,pending};}catch(_){}drafts.set(next,draft||{items:[]});}
      $('#bulkExpenseRows').innerHTML='';(draft?.items?.length?draft.items:[{}]).forEach(addRow);
      $('#bulkExpensePanel').querySelector('.bulk-expense-result')?.remove();
      if(draft?.pending)resultMessage('Hay una carga pendiente de confirmación. Usá Comprobar y reintentar para recuperar el resultado sin duplicar gastos.','warning');
    }
    syncControls();
  }
  function addRow(values = {}) {
    const body = $('#bulkExpenseRows'); if (!body) return;
    const row = document.createElement('tr'); row.className = 'bulk-expense-row';
    row.innerHTML = `<td><input class="form-control form-control-sm" type="date" data-expense-date required max="${today()}" aria-label="Fecha contable" value="${esc(values.date || today())}"></td>
      <td><input class="form-control form-control-sm" type="text" data-expense-description maxlength="100" placeholder="Concepto del gasto" required value="${esc(values.description || '')}"></td>
      <td><select class="form-select form-select-sm" data-expense-category>${[...categories,...(values.category&&!categories.includes(values.category)?[values.category]:[])].map(x=>`<option value="${esc(x)}" ${x===(values.category||'Insumos y mercadería')?'selected':''}>${esc(x)}</option>`).join('')}</select></td>
      <td><input class="form-control form-control-sm" type="number" data-expense-amount min="1" max="999999999999" step="1" inputmode="numeric" placeholder="0" required value="${esc(values.amount || '')}"></td>
      <td><select class="form-select form-select-sm" data-expense-payment required>${values.payment&&!payments.includes(values.payment)?'<option value="" selected>Seleccioná un medio de pago</option>':''}${payments.map(x=>`<option value="${esc(x)}" ${x===(values.payment||'Efectivo')?'selected':''}>${esc(x)}</option>`).join('')}</select></td>
      <td><select class="form-select form-select-sm" data-expense-cash-mode aria-label="Tratamiento del efectivo"><option value="current" ${values.cashMode!=='historical'?'selected':''}>Caja actual</option><option value="historical" ${values.cashMode==='historical'?'selected':''}>Histórico sin caja</option></select></td>
      <td><button class="btn btn-outline-danger btn-sm" type="button" data-remove-expense-row aria-label="Quitar gasto"><i class="bi bi-trash"></i></button></td>`;
    ['Fecha contable','Concepto','Categoría','Importe (Gs.)','Pago','Efectivo','Quitar'].forEach((label,i)=>{if(row.cells[i])row.cells[i].dataset.label=label;});
    body.appendChild(row); updateCount();
  }
  function updateCount() { const count=$$('.bulk-expense-row').length; const el=$('#bulkExpenseCount'); if(el)el.textContent=`${count} ${count===1?'gasto cargado':'gastos cargados'}`; }
  function mountPanel() {
    const page=$('#erpContent')?.parentElement||$('#page-erp');if(!page)return false;
    let panel=$('#bulkExpensePanel');
    if(!panel){
      panel=document.createElement('article');panel.id='bulkExpensePanel';panel.className='panel settings-card mb-3';panel.hidden=true;
      panel.innerHTML='<h2 class="h5">Gastos por sucursal</h2><p id="bulkExpenseScope" class="small fw-semibold"></p><p class="text-muted small">Cada gasto se guarda una sola vez en el historial de Caja y en Informes. Transferencia, tarjeta y QR no descuentan efectivo. Caja actual exige fecha de hoy en Paraguay y una caja abierta. Para gastos anteriores, elegí Histórico sin caja: conserva la fecha contable y no modifica cajas actuales ni cerradas.</p><form id="bulkExpenseForm"><div class="table-responsive"><table class="table table-sm align-middle"><thead><tr><th>FECHA CONTABLE</th><th>CONCEPTO</th><th>CATEGORÍA</th><th>IMPORTE Gs.</th><th>PAGO</th><th>EFECTIVO</th><th></th></tr></thead><tbody id="bulkExpenseRows"></tbody></table></div><div class="d-flex flex-wrap align-items-center gap-2"><button id="addBulkExpenseRow" class="btn btn-outline-bakery btn-sm" type="button">Agregar gasto</button><span id="bulkExpenseCount" class="small text-muted"></span><button id="saveBulkExpenses" class="btn btn-bakery ms-auto" type="submit">Guardar gastos</button></div></form><div class="d-flex flex-wrap gap-2 mt-3"><button id="viewBulkExpenseHistory" class="btn btn-outline-bakery btn-sm" type="button">Ver gastos de esta sucursal</button><button id="discardBulkExpensePending" class="btn btn-outline-secondary btn-sm" type="button" hidden>Descartar comprobación pendiente</button></div><p class="small text-muted mt-3 mb-0">Los movimientos anteriores sin sucursal siguen disponibles en <a href="#movimientos">Movimientos</a>. No se incorporan automáticamente a los informes por sucursal.</p>';
    }
    const heading=page.querySelector('.page-heading');
    if(heading&&panel.parentElement!==page)heading.insertAdjacentElement('afterend',panel);
    return page.contains(panel);
  }
  function initialize() {
    if(!mountPanel()){
      if(!window.__bulkExpenseMountObserver){
        const observer=new MutationObserver(()=>{
          if(mountPanel()){observer.disconnect();window.__bulkExpenseMountObserver=null;initialize();}
        });
        window.__bulkExpenseMountObserver=observer;
        observer.observe(document.body,{childList:true,subtree:true});
      }
    }
    const form=$('#bulkExpenseForm'); if(!form||form.dataset.ready==='true')return;
    form.dataset.ready='true';
    $('#addBulkExpenseRow')?.addEventListener('click',()=>{if($$('.bulk-expense-row').length>=250)return;addRow();rememberDraft();syncControls();});
    $('#bulkExpenseRows')?.addEventListener('click',event=>{
      const remove=event.target.closest('[data-remove-expense-row]'); if(!remove)return;
      const rows=$$('.bulk-expense-row',form);
      if(rows.length<=1){rows[0].querySelectorAll('input').forEach(input=>{input.value=input.type==='date'?today():'';});rememberDraft();return;}
      remove.closest('tr').remove(); updateCount();rememberDraft();syncControls();
    });
    form.addEventListener('input',rememberDraft);
    form.addEventListener('change',()=>{rememberDraft();syncControls();});
    $('#viewBulkExpenseHistory').addEventListener('click',()=>window.dispatchEvent(new CustomEvent('panaderia:open-erp-module',{detail:{module:'cash'}})));
    $('#discardBulkExpensePending').addEventListener('click',()=>{
      if(!confirm('La carga pendiente podría estar registrada. Revisá el historial de esta sucursal antes de descartarla. ¿Querés descartar su comprobación y preparar otros gastos?'))return;
      clearPending(formScope);drafts.set(formScope,{items:[]});$('#bulkExpenseRows').innerHTML='';addRow();syncControls();
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      const scope=context(),key=scopeKey(scope),existing=drafts.get(key)?.pending;
      if(window.PanaderiaExpenseProtocol!==1){resultMessage('Recargá el sistema para actualizar el registro de gastos.');return;}
      if(busy||formScope!==key||!scope.businessId||!scope.branchId||scope.branchId==='all'){resultMessage('Seleccioná y revisá una sucursal antes de guardar.');return;}
      const rows=existing?.items||readRows();
      if(!rows.length||rows.length>250||rows.some(x=>!/^\d{4}-\d{2}-\d{2}$/.test(x.date)||!x.description||x.description.length>100||!Number.isSafeInteger(x.amount)||x.amount<=0||x.amount>999999999999)){
        alert('Completá la fecha, el concepto y un importe entero mayor que cero en cada gasto.'); return;
      }
      const user=window.PanaderiaAuth?.user;
      if(!user|| (user.isPlatformAdmin===true&&!window.PanaderiaAuth?.selectedBusinessId)){
        alert('Para registrar gastos, primero abrí un negocio desde Administración. La cuenta principal no tiene movimientos propios.');return;
      }
      const button=$('#saveBulkExpenses'); if(!button||button.disabled)return;
      const pending=existing||{context:scope,requestId:crypto.randomUUID(),items:rows};
      try{sessionStorage.setItem(storageKey(key),JSON.stringify(pending));}catch(_){resultMessage('No se pudo preparar la carga en este navegador. Habilitá el almacenamiento de la sesión y reintentá.');return;}
      drafts.set(key,{items:rows,pending});busy=true;syncControls();
      try{
        const result=await new Promise((resolve,reject)=>{
          document.dispatchEvent(new CustomEvent('mattsystem:bulk-expenses',{detail:{...pending,resolve,reject}}));
        });
        clearPending(key);drafts.set(key,{items:[]});
        if(scopeKey()!==key)return;
        $('#bulkExpenseRows').innerHTML=''; addRow();
        resultMessage(`${result.replayed?'Carga ya confirmada':'Carga registrada'}: ${result.saved} gastos; ${result.cashMovements} salidas de la caja actual y ${result.historicalCashExpenses} gastos históricos en efectivo sin afectar caja.`,'success');
      }catch(error){
        const definitive=error?.status>=400&&error.status<500&&error.code!=='EXPENSE_IDEMPOTENCY_CONFLICT';
        if(definitive)clearPending(key);
        if(scopeKey()===key)resultMessage((error?.message||'No se pudo confirmar el resultado.')+(definitive?'':' Conservamos la carga: reintentá sin cambiar los datos para comprobarla sin duplicados.'));
      }finally{busy=false;syncControls();}
    });
    syncContext();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initialize,{once:true});else initialize();
  window.addEventListener('panaderia:authenticated',()=>{initialize();syncContext();});
  window.addEventListener('panaderia:business-addons-ready',()=>{initialize();syncContext();});
  window.addEventListener('panaderia:branch-changed',syncContext);
  window.addEventListener('mattsystem:erp-module-changed',syncContext);
  window.addEventListener('panaderia:open-erp-module',syncContext);
  window.addEventListener('panaderia:open-expense-form',event=>{
    initialize();syncContext();
    const panel=$('#bulkExpensePanel');if(!panel||panel.hidden)return;
    const pending=drafts.get(formScope)?.pending,item=event.detail?.item;
    if(item&&(item.description||Number(item.amount)>0)&&!pending&&!busy){
      const rows=readRows();if(rows.length===1&&!rows[0].description&&!rows[0].amount)$('#bulkExpenseRows').innerHTML='';
      if($$('.bulk-expense-row').length<250){addRow(item);rememberDraft();syncControls();}
    }
    panel.scrollIntoView({behavior:'smooth',block:'start'});
    (pending?$('#saveBulkExpenses'):$$('[data-expense-description]').find(input=>!input.disabled))?.focus();
  });
  document.addEventListener('change',event=>{if(event.target?.id==='erpBranchSelect')syncContext();});
})();
