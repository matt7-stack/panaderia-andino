(function () {
  'use strict';
  const $ = (selector, root = document) => root.querySelector(selector);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const labels = {
    products:{title:'Productos y costos',read:['products.view','products.manage'],write:'products.manage'},
    sales:{title:'Ventas',read:['sales.view'],write:'sales.create'},
    inventory:{title:'Inventario',read:['inventory.view','inventory.manage'],write:'inventory.manage'},
    customers:{title:'Clientes',read:['customers.view','customers.manage'],write:'customers.manage'},
    suppliers:{title:'Proveedores',read:['suppliers.view','suppliers.manage'],write:'suppliers.manage'},
    purchases:{title:'Compras',read:['purchases.view','purchases.create'],write:'purchases.create'},
    recipes:{title:'Recetas',read:['recipes.view','recipes.manage'],write:'recipes.manage'},
    production:{title:'Producción',read:['production.view','production.manage'],write:'production.manage'},
    cash:{title:'Caja',read:['cash.view','cash.manage','cash.open','cash.close'],write:'cash.manage'},
    reports:{title:'Informes',read:['reports.view','reports.export'],write:'reports.export'},
    receivables:{title:'Cuentas por cobrar',read:['receivables.view','receivables.manage'],write:'receivables.manage'},
    branches:{title:'Sucursales',read:['branches.view','branches.manage'],write:'branches.manage'},
    delivery:{title:'Pedidos y entregas',read:['delivery.view','delivery.manage','delivery.kitchen','delivery.dispatch'],write:'delivery.manage'}
  };
  let currentModule = 'products';
  let deliveryKitchenView=false,directOrdersPage=false,directKitchenPage=false,directDispatchPage=false;
  function gastroBusiness(){return ['restaurantes','cafeterias_bares'].includes(user()?.businessConfig?.industry);}
  let gastroPulseTimer=null,gastroPulseEpoch=0,gastroPulseBusy=false,gastroAudio=null,gastroSound=false,gastroKnown=null;
  let cache = {};
  let catalogPageData=null,catalogPageRevision=0,catalogPageScope=null,catalogWorkspaceStep='overview',catalogDraft=null,catalogDraftReady=false,catalogDraftBusy=false;
  let loading = false;
  let receivablesEnabled = false;
  let activeBranchId = '';
  let branchChoices = [];
  let erpLoadRevision=0,erpActivationRevision=0,erpSessionScope=null;
  function erpScope(){const u=user();return u?JSON.stringify([String(u.id||''),String(u.businessId||u.business_id||''),String(window.PanaderiaAuth?.selectedBusinessId||''),u.role||'',u.license?.code||'',u.license?.valid===true,u.license?.isTrial===true,u.license?.modules||[]]):null;}
  function user(){return window.PanaderiaAuth?.user||null;}
  // PRODUCT_PHOTO_CAMERA_BEGIN
  // The native capture picker returns a local File. The existing image field
  // remains the sole source of form validation, compression, and persistence.
  const productPhotoSelector='#msAvailabilityPhoto,#catalogMediaImage,input[type="file"][name="quickImage"]';
  function photoDraftKey(input){
    const form=input.form||input.closest('form');
    const field=name=>form?.querySelector(name)?.value||'';
    return JSON.stringify([erpScope(),activeBranchId,form?.dataset.erpForm||'',field('#productId'),field('#catalogMediaKey'),field('[name="quickExisting"]'),field('[name="quickType"]'),field('#productName'),field('[name="quickName"]')]);
  }
  function installProductPhotoCamera(input){
    if(!input?.matches?.(productPhotoSelector)||input.dataset.msCameraInstalled)return;
    input.dataset.msCameraInstalled='true';
    const holder=document.createElement('div');holder.className='ms-product-photo-camera';
    const button=document.createElement('button');button.type='button';button.className='btn btn-sm btn-outline-bakery';button.setAttribute('data-ms-photo-camera','');
    button.innerHTML='<i class="bi bi-camera" aria-hidden="true"></i> Tomar foto';
    const capture=document.createElement('input');capture.type='file';capture.accept=input.accept||'image/jpeg,image/png,image/webp';capture.setAttribute('capture','environment');capture.hidden=true;capture.tabIndex=-1;capture.setAttribute('data-ms-photo-capture','');capture.setAttribute('aria-label','Tomar fotografía del producto');
    const status=document.createElement('span');status.className='small text-muted';status.setAttribute('role','status');
    holder.append(button,capture,status);(input.closest('label')||input).after(holder);
    let pending=null;
    const available=()=>input.isConnected&&!input.disabled&&!!erpScope()&&input.getClientRects().length>0&&!input.closest('[hidden]');
    const sync=()=>{button.disabled=input.disabled;};
    button.addEventListener('click',()=>{
      if(!available())return;
      pending={key:photoDraftKey(input),form:input.form};status.textContent='';capture.value='';
      capture.click();
    });
    capture.addEventListener('cancel',()=>{pending=null;capture.value='';});
    capture.addEventListener('change',()=>{
      const selection=pending;pending=null;const file=capture.files?.[0];
      if(!file){capture.value='';return;}
      if(!selection||!available()||selection.form!==input.form||selection.key!==photoDraftKey(input)){capture.value='';status.textContent='La ficha cambió. Volvé a tomar la foto.';return;}
      if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024){capture.value='';status.textContent='Usá JPG, PNG o WebP de hasta 15 MB.';return;}
      try{
        if(typeof DataTransfer==='function'){const transfer=new DataTransfer();transfer.items.add(file);input.files=transfer.files;}else input.files=capture.files;
        if(!input.files?.length)throw Error('file');
        input.dispatchEvent(new Event('change',{bubbles:true}));
        status.textContent=input.files?.length?'Foto capturada. Guardá el producto para confirmar.':'Revisá el formato de la foto.';
      }catch{status.textContent='El navegador no pudo transferir la captura. Elegí la foto desde archivos.';}
      finally{capture.value='';}
    });
    sync();
    new MutationObserver(sync).observe(input,{attributes:true,attributeFilter:['disabled']});
  }
  function mountProductPhotoCameras(root=document){
    if(root.matches?.(productPhotoSelector))installProductPhotoCamera(root);
    root.querySelectorAll?.(productPhotoSelector).forEach(installProductPhotoCamera);
  }
  function startProductPhotoCameras(){
    mountProductPhotoCameras();
    // Only inspect inserted subtrees, not the full page on every ERP update.
    new MutationObserver(records=>{for(const record of records)for(const added of record.addedNodes)if(added.nodeType===1)mountProductPhotoCameras(added);}).observe(document.body,{childList:true,subtree:true});
  }
  if(typeof document!=='undefined'&&typeof MutationObserver!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',startProductPhotoCameras,{once:true});else startProductPhotoCameras();}
  // PRODUCT_PHOTO_CAMERA_END
  // Display names come from the current tenant profile; requests still use stable keys.
  function moduleTitle(key,fallback=labels[key]?.title||'Gestión operativa'){return window.MattsystemIndustryProfiles?.title(user(),key,fallback)||fallback;}
  function catalogPageTitle(){return window.MattsystemIndustryProfiles?.pageTitle(user(),'catalogo','Mi catálogo online')||'Mi catálogo online';}
  function manager(){const u=user();return !!u&&(u.isPlatformAdmin===true||u.role==='admin');}
  function catalogOwner(){const u=user();return !!u&&u.role==='admin'&&u.isPlatformAdmin!==true&&u.is_platform_admin!==true;}
  function catalogWhatsapp(value){const n=String(value||'').trim();if(!n)return '';if(!/^\+?[0-9 ()-]+$/.test(n))return null;let digits=n.replace(/\D/g,'');if(/^09[0-9]{8}$/.test(digits))digits='595'+digits.slice(1);return /^[1-9][0-9]{7,14}$/.test(digits)?digits:null;}
  function catalogLink(path){const origin=['https://mattsystem.vercel.app','https://mattsystem-gestion.com','https://mattsystem.bbroot.com'].includes(location.origin)?'https://mattsystem.bbroot.com':location.origin;return typeof path==='string'&&/^\/catalogo\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(path)?origin+path:'';}
  // El Supervisor solo ve y utiliza permisos marcados por el Dueño.
  function allowed(key){const u=user();if(!u)return false;if(manager())return true;return u.permissions?.[key]===true;}
  function canModule(key){const m=labels[key],u=user(),configured=u?.businessConfig?.modules;if(!m||!u)return false;if(u.license?.isTrial===true&&(!Array.isArray(u.license.modules)||!u.license.modules.includes(key)))return false;if(key==='receivables')return receivablesEnabled&&(manager()||m.read.some(allowed)||allowed(m.write));return Array.isArray(configured)&&configured.includes(key)&&(manager()||m.read.some(allowed)||allowed(m.write));}
  function canDeliveryOffice(){return manager()||allowed('delivery.view')||allowed('delivery.manage');}
  function dispatchOnly(){return gastroBusiness()&&allowed('delivery.dispatch')&&!canDeliveryOffice();}
  function kitchenOnly(){return gastroBusiness()&&allowed('delivery.kitchen')&&!canDeliveryOffice();}
  function canRead(key){const m=labels[key];return !!m&&(manager()||m.read.some(allowed));}
  function canLoadProducts(){return manager()||['products.view','products.manage','sales.create','purchases.create','inventory.manage','recipes.manage','production.manage'].some(allowed);}
  function markActiveModule(module){const content=$('#erpContent');if(content&&content.dataset.erpActiveModule!==module){content.dataset.erpActiveModule=module;window.dispatchEvent(new CustomEvent('mattsystem:erp-module-changed',{detail:{module}}));}}
  function selectModule(module){
    currentModule=module;
    if(activeBranchId==='all'&&module!=='reports'){
      activeBranchId=String(branchChoices[0]?.id||'');cache={};
      const select=$('#erpBranchSelect');if(select)select.value=activeBranchId;
      window.dispatchEvent(new CustomEvent('panaderia:branch-changed',{detail:{branchId:activeBranchId}}));
    }
    markActiveModule(module);
  }
  async function api(module,method,body,query=''){
    const options={method:method||'GET'};
    if(body!==undefined)options.body=JSON.stringify({...body,module,...(module==='branches'?{}:{branchId:activeBranchId||undefined})});
    let endpoint=module==='receivables'?'/api/business/receivables':'/api/business/erp?module='+encodeURIComponent(module);
    if(module!=='branches'&&activeBranchId)endpoint+=(endpoint.includes('?')?'&':'?')+'branchId='+encodeURIComponent(activeBranchId);
    if(query)endpoint+=(endpoint.includes('?')?'&':'?')+query;
    // Some cash/order/sale actions (including offline sync and status changes)
    // bypass the generic form handler. Invalidate Home only after a successful write.
    const affectsHome=options.method!=='GET'&&['sales','cash','delivery'].includes(module);
    const scope=affectsHome?erpScope():null,branch=activeBranchId;
    const result=await window.PanaderiaAuth.api(endpoint,options);
    if(affectsHome&&scope&&scope===erpScope()&&branch===activeBranchId&&result?.ok!==false&&typeof CustomEvent==='function')
      window.dispatchEvent?.(new CustomEvent('mattsystem:home-data-changed'));
    return result;
  }
  function ensureUi(){
    const nav=$('.nav-menu'),main=$('.main-content'),pageContent=main?.querySelector('.page-content');
    if(!nav||!main||!pageContent)return false;
    if(!nav.querySelector('[data-page-link="erp"]')){
      const link=document.createElement('a');
      link.href='#erp';link.className='nav-link';link.dataset.pageLink='erp';
      link.innerHTML='<i class="bi bi-grid-1x2"></i><span>Gestión operativa</span>';
      nav.appendChild(link);
    }
    if(!$('#page-erp')){
      const page=document.createElement('section');
      page.className='page-view';page.id='page-erp';page.dataset.page='erp';
      page.innerHTML='<div class="page-heading"><div><p class="eyebrow">CONTROL DE GASTOS</p><h1><i class="bi bi-grid-1x2 heading-page-icon"></i> Gastos</h1><p class="page-subtitle">Registrá, clasificá y controlá los gastos de tu empresa.</p></div><div><button type="button" class="btn btn-outline-bakery btn-sm" id="erpRequestModuleButton">Solicitar módulo adicional</button></div></div><div id="erpRequestPanel" class="panel settings-card mb-3" hidden><div class="row g-2 align-items-end"><div class="col-md-7"><label class="form-label" for="erpRequestModuleSelect">Módulo que necesitás</label><select class="form-select" id="erpRequestModuleSelect"></select></div><div class="col-md-5"><button type="button" class="btn btn-bakery" id="erpSendModuleRequest">Enviar solicitud</button></div></div><small class="text-muted d-block mt-2">El administrador revisará la solicitud y podrá enviarte una cotización de ampliación.</small><div id="erpModuleRequestHistory" class="mt-3"></div></div><div class="d-flex flex-wrap align-items-center gap-2 mb-2" id="erpBranchBar"><label class="form-label mb-0" for="erpBranchSelect">Sucursal activa</label><select class="form-select form-select-sm" id="erpBranchSelect" style="max-width:280px"></select></div><div class="erp-tabs" id="erpTabs" role="tablist"></div><div id="erpContent" class="mt-3"><p class="text-muted">Seleccioná un módulo.</p></div>';
      const footer=pageContent.querySelector('.page-footer');
      if(footer)pageContent.insertBefore(page,footer);else pageContent.appendChild(page);
    }
    if(!$('#erpModuleStyles')){
      const style=document.createElement('style');style.id='erpModuleStyles';
      style.textContent='#page-erp,#page-erp .page-heading,#page-erp .page-heading>div,#page-erp .page-heading .eyebrow,#page-erp .page-heading h1,#page-erp .page-heading .page-subtitle,#page-erp .panel,#page-erp .panel h3,#page-erp .panel p,#page-erp label,#page-erp small,#page-erp .text-muted,#page-erp th,#page-erp td{text-align:left}#page-erp .page-heading{align-items:flex-start;justify-content:flex-start}#page-erp .page-heading>div{margin:0}#erpTabs{display:flex;flex-wrap:wrap;gap:.5rem}#erpTabs .btn{min-height:38px;white-space:nowrap}.erp-line-item .btn{min-height:38px}@media(max-width:768px){#erpTabs{flex-wrap:nowrap;overflow-x:auto;padding-bottom:.5rem}#erpTabs .btn{flex:0 0 auto}#page-erp .settings-card{padding:1rem}#page-erp .table-responsive{font-size:.86rem}}@media print{body *{visibility:hidden!important}#page-erp,#page-erp *{visibility:visible!important}#page-erp{position:absolute;inset:0;width:100%}#page-erp button,#erpTabs{display:none!important}}';
      style.textContent+=' .ms-pos-primary{list-style:none;display:flex;align-items:center;gap:12px;min-height:60px;padding:12px 16px;border:1px solid #16746e;border-radius:12px;background:#12766d;color:#fff;cursor:pointer;box-shadow:0 3px 9px #126b6b22}.ms-pos-primary::-webkit-details-marker,.ms-order-history-row>summary::-webkit-details-marker,.ms-history-heading::-webkit-details-marker{display:none}.ms-pos-primary strong,.ms-pos-primary small{display:block;color:#fff!important}.ms-pos-primary strong{font-size:1.06rem}.ms-pos-primary small{font-size:.78rem;opacity:.92}.ms-pos-primary-icon{display:grid;place-items:center;background:#ffffff24;width:38px;height:38px;border-radius:10px;font-size:1.25rem;flex:none}.ms-pos-chevron{margin-left:auto}.ms-pos-panel details[open]>.ms-pos-primary .ms-pos-chevron,.ms-order-history-row[open] .ms-history-chevron{transform:rotate(180deg)}.ms-pos-panel details[open] form{border:1px solid var(--line,#dce5e5);border-radius:12px;padding:14px}.ms-history-heading{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:pointer;font-weight:700;list-style:none;min-height:36px}.ms-history-list{margin-top:10px}.ms-order-history-row{border-top:1px solid var(--line,#dce5e5)}.ms-order-history-row>summary{list-style:none;display:grid;grid-template-columns:minmax(105px,1fr) minmax(100px,1.25fr) minmax(105px,1fr) max-content 16px;gap:12px;align-items:center;cursor:pointer;padding:10px 4px;font-size:.86rem}.ms-order-history-row>summary small{display:block;font-size:.72rem;line-height:1.35;color:var(--muted,#60707a)}.ms-history-ident,.ms-history-client,.ms-history-state{min-width:0;overflow-wrap:anywhere}.ms-history-total{white-space:nowrap;text-align:right}.ms-history-detail{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:16px;padding:12px;border-radius:10px;background:var(--ms-accent-soft,#f2f8f7);font-size:.85rem;margin-bottom:9px}.ms-history-items{list-style:none;padding:0;margin:6px 0}.ms-history-items li{display:flex;justify-content:space-between;gap:8px;padding:4px 0;border-bottom:1px solid var(--line,#dce5e5)}.ms-history-items li strong{white-space:nowrap}.ms-history-action{display:flex;align-items:center;flex-wrap:wrap;gap:6px}.ms-history-action select{max-width:175px}.ms-history-action .btn{white-space:nowrap}@media(max-width:640px){.ms-order-history-row>summary{grid-template-columns:minmax(0,1fr) minmax(0,1fr) 16px;gap:6px 10px;padding:10px 2px}.ms-history-ident{grid-column:1;grid-row:1}.ms-history-client{grid-column:1;grid-row:2}.ms-history-state{grid-column:2;grid-row:2}.ms-history-total{grid-column:2;grid-row:1}.ms-history-chevron{grid-column:3;grid-row:1/3}.ms-history-detail{grid-template-columns:1fr}.ms-pos-primary{padding:10px 12px}}@media screen and (max-height:440px){.print-tools{position:static}}';document.head.appendChild(style);
    }
    return true;
  }
  function syncNavigation(){
    const link=$('[data-page-link="erp"]'),u=user();
    if(!link)return;
    // Client navigation is centralized in the licensed tools page. Keep the legacy route for existing links.
    link.hidden=!u||u.isPlatformAdmin!==true||!window.PanaderiaAuth?.selectedBusinessId;
    link.setAttribute('aria-hidden',String(link.hidden));
  }
  const requestableModules=[
    ['dashboard','Panel principal'],['movements','Ingresos y gastos'],['invoices','Notas y cobros'],
    ['products','Productos y costos'],['sales','Ventas'],['inventory','Inventario'],
    ['customers','Clientes'],['suppliers','Proveedores'],['purchases','Compras'],
    ['recipes','Recetas'],['production','Producción'],['cash','Caja'],
    ['reports','Informes avanzados'],['employees','Empleados y pagos'],
    ['users','Usuarios y permisos']
  ];
  async function loadModuleRequestHistory(){
    const target=$('#erpModuleRequestHistory');if(!target)return;
    target.innerHTML='<small class="text-muted">Cargando solicitudes…</small>';
    try{
      const result=await window.PanaderiaAuth.api('/api/business/module-requests');
      const rows=result.requests||[];
      target.innerHTML=rows.length?'<div class="border-top mt-3 pt-3"><strong class="small">Mis solicitudes</strong>'+rows.map(r=>{
        const status=r.status==='approved'?'Módulo habilitado':r.status==='rejected'?'Solicitud rechazada':r.status==='quoted'?(r.quotation_status==='sent'?'Cotización enviada':r.quotation_status==='accepted'?'Cotización aceptada':'Cotización en preparación'):'Pendiente de revisión';
        const money=value=>'Gs. '+Number(value||0).toLocaleString('es-PY',{maximumFractionDigits:0});
        const quote=['sent','accepted'].includes(r.quotation_status)?'<div class="small mt-1">Alta: '+money(r.quotation_setup_amount)+' · Mensual: '+money(r.quotation_monthly_amount)+' · Anual: '+money(r.quotation_annual_amount)+'</div>':'';
        const actions=r.status==='quoted'&&r.quotation_status==='sent'&&['admin','supervisor'].includes(user()?.role)?'<div class="d-flex gap-2 mt-2"><button type="button" class="btn btn-sm btn-success" data-module-quote-response="accept" data-id="'+esc(r.id)+'">Aceptar cotización</button><button type="button" class="btn btn-sm btn-outline-secondary" data-module-quote-response="reject" data-id="'+esc(r.id)+'">Rechazar</button></div>':'';
        return '<div class="py-2 border-bottom"><div class="d-flex justify-content-between gap-2"><span>'+esc(moduleTitle(r.module_key,r.module_title||r.module_key))+'</span><small class="text-muted">'+esc(status)+'</small></div>'+quote+actions+'</div>';
      }).join('')+'</div>':'<small class="text-muted d-block mt-3">Todavía no tenés solicitudes de módulos.</small>';
    }catch(error){target.innerHTML='<small class="text-danger">'+esc(error.message||'No se pudieron cargar las solicitudes.')+'</small>';}
  }
  async function refreshRequestableOptions(){
    const select=$('#erpRequestModuleSelect'),panel=$('#erpRequestPanel'),button=$('#erpSendModuleRequest');
    if(!select||!panel)return;
    try{
      const [catalog,history]=await Promise.all([window.PanaderiaAuth.api('/api/business/module-catalog'),window.PanaderiaAuth.api('/api/business/module-requests')]);
      const enabled=Array.isArray(user()?.businessConfig?.modules)?user().businessConfig.modules:[];
      const pending=new Set((history.requests||[]).filter(r=>['requested','quoted'].includes(r.status)).map(r=>r.module_key));
      const dependentOnProducts=['sales','inventory','purchases','recipes','production'];
      const available=(catalog.modules||[]).filter(m=>!enabled.includes(m.module_key)&&!pending.has(m.module_key)&&(!dependentOnProducts.includes(m.module_key)||enabled.includes('products'))&&(m.module_key!=='users'||enabled.includes('employees')));
      select.innerHTML=available.map(m=>'<option value="'+esc(m.module_key)+'">'+esc(moduleTitle(m.module_key,m.title))+'</option>').join('');
      select.disabled=!available.length;if(button)button.disabled=!available.length;
      if(!available.length)select.innerHTML='<option value="">No hay módulos adicionales disponibles para solicitar</option>';
    }catch(error){
      select.innerHTML='<option value="">No se pudo cargar el catálogo</option>';select.disabled=true;if(button)button.disabled=true;
    }
  }
  function syncRequestControls(){
    const panel=$('#erpRequestPanel'),select=$('#erpRequestModuleSelect'),trigger=$('#erpRequestModuleButton'),u=user();
    if(!panel||!select)return;
    const allowed=!!u&&u.isPlatformAdmin!==true&&u.license?.isTrial!==true&&['admin','supervisor'].includes(u.role)&&!!u.businessConfig;
    if(trigger)trigger.hidden=!allowed;
    // No calcular disponibilidad con una lista local desactualizable: el catálogo del
    // servidor es la fuente de verdad y refreshRequestableOptions decide si hay opciones.
    if(!allowed)panel.hidden=true;
    else if(select.options.length===0)panel.hidden=true;
  }
  function renderTabs(){
    const tabs=$('#erpTabs');if(!tabs)return;
    tabs.hidden=directOrdersPage;tabs.style.display=directOrdersPage?'none':'';
    const available=Object.keys(labels).filter(canModule);
    if(!available.includes(currentModule))currentModule=available[0]||'';
    markActiveModule(currentModule);
    const heading=tabs.parentElement?.querySelector('.page-heading');
    const title=heading?.querySelector('h1'),subtitle=heading?.querySelector('.page-subtitle'),eyebrow=heading?.querySelector('.eyebrow');
    if(title)title.textContent=directKitchenPage?'Cocina':directDispatchPage?'Repartos':directOrdersPage?(gastroBusiness()?'Caja de pedidos':moduleTitle('delivery','Pedidos')):moduleTitle(currentModule);
    if(eyebrow)eyebrow.textContent='HERRAMIENTAS DE TU NEGOCIO';
    if(subtitle)subtitle.textContent=directKitchenPage?'Prepará los pedidos confirmados y marcalos como listos.':directDispatchPage?'Consultá los pedidos listos para reparto y registrá las entregas.':directOrdersPage&&gastroBusiness()?'Recibí pedidos, coordiná cocina y registrá cobros.':'Consultá y registrá las operaciones autorizadas de este módulo.';
    const requestButton=$('#erpRequestModuleButton');if(requestButton&&(directKitchenPage||directDispatchPage||user()?.role==='employee'))requestButton.hidden=true;
    if(directKitchenPage||directDispatchPage){const requestPanel=$('#erpRequestPanel');if(requestPanel)requestPanel.hidden=true;}
    const branchBar=$('#erpBranchBar');if(branchBar)branchBar.hidden=!canModule('branches')&&branchChoices.length<2;
    tabs.innerHTML=available.map(key=>'<button type="button" class="btn btn-sm '+(key===currentModule?'btn-bakery':'btn-outline-bakery')+'" data-erp-tab="'+key+'">'+esc(moduleTitle(key))+'</button>').join('');
    if(!available.length){
      const content=$('#erpContent');
      if(content)content.innerHTML='<div class="alert alert-info">Tu negocio todavía no tiene módulos operativos habilitados para esta cuenta. Si necesitás ampliar el servicio, solicitá los módulos al administrador.</div>';
    }
  }
  // THERMAL_PRINT_BEGIN
  function thermalLayout(settings,kind){
    const width=Number(settings?.widthMm),margin=Number(settings?.marginMm),template=settings?.template,destination=String(settings?.destination||'');
    if(!Number.isInteger(width)||width<48||width>120||!Number.isInteger(margin)||margin<0||margin>10||2*margin>=width||!['standard','compact','kitchen'].includes(template)||template==='kitchen'&&kind!=='order'||destination.length>60||/[\x00-\x1F\x7F]/.test(destination))return null;
    return {width,margin,template,destination,branding:thermalBranding(settings?.branding)};
  }
  function thermalLogo(value){return typeof value==='string'&&value.length<=131100&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:'';}
  function thermalBranding(value){
    const b=value&&typeof value==='object'?value:{},out={showName:b.showName!==false,logo:thermalLogo(b.logo)};
    for(const [key,max] of Object.entries({name:120,ruc:40,phone:50,address:180,email:120,footer:180}))out[key]=typeof b[key]==='string'&&!/[\x00-\x1f\x7f]/.test(b[key])?b[key].trim().slice(0,max):'';
    return out;
  }
  function thermalBrandingFields(branding,identity){
    const b=thermalBranding(branding),label=(key,title,max,placeholder='')=>'<label>'+title+'<input class="form-control" name="brand_'+key+'" maxlength="'+max+'" value="'+esc(b[key])+'" placeholder="'+esc(placeholder)+'"></label>';
    return '<details class="ms-ticket-brand"><summary><i class="bi bi-palette"></i> Identidad del ticket</summary><div class="ms-ticket-brand-body">'+
      '<p class="small text-muted">Los campos vacíos se ocultan. El nombre usa el del negocio si no escribís otro.</p>'+
      '<label class="ms-ticket-brand-check"><input name="brand_showName" type="checkbox" '+(b.showName?'checked':'')+'> Mostrar nombre de la empresa</label>'+
      (identity?'<button type="button" class="btn btn-sm btn-outline-bakery" data-ticket-use-identity>Usar datos del negocio</button>':'')+
      '<div class="ms-device-fields">'+label('name','Nombre comercial',120,identity?.name||'Nombre del negocio')+label('ruc','RUC',40)+label('phone','Teléfono / WhatsApp',50)+label('email','Correo',120)+label('address','Dirección',180)+label('footer','Mensaje al pie',180,'¡Gracias por tu compra!')+'</div>'+
      '<div class="ms-ticket-logo-control"><img data-ticket-logo-preview '+(b.logo?'src="'+esc(b.logo)+'"':'hidden')+' alt="Logo del ticket"><div><label>Logo (opcional)<input class="form-control" type="file" data-ticket-logo-file accept="image/png,image/jpeg,image/webp"></label><input type="hidden" name="brand_logo" value="'+esc(b.logo)+'"><button type="button" class="btn btn-sm btn-outline-bakery" data-ticket-clear-logo>Quitar logo</button></div></div></div></details>';
  }
  function readThermalBranding(form){
    if(!form.elements.brand_showName)return undefined;
    const raw={showName:form.elements.brand_showName.checked,logo:form.elements.brand_logo.value};
    for(const key of ['name','ruc','phone','address','email','footer'])raw[key]=form.elements['brand_'+key].value;
    return thermalBranding(raw);
  }
  function setThermalLogo(form,value){
    form.elements.brand_logo.value=thermalLogo(value);
    const image=form.querySelector('[data-ticket-logo-preview]');
    if(form.elements.brand_logo.value){image.src=form.elements.brand_logo.value;image.hidden=false;}
    else{image.removeAttribute('src');image.hidden=true;}
  }
  function thermalPanel(data,module){
    const config=data?.thermalPrinting;if(config?.enabled!==true||config.canManage!==true||user()?.role!=='admin'||user()?.isPlatformAdmin===true)return '';
    const kind=module==='sales'?'sale':'order',s=thermalLayout(config.settings,kind);if(!s)return '';
    return '<details class="panel settings-card mb-3 ms-thermal-panel"><summary><span><i class="bi bi-printer" aria-hidden="true"></i> Impresión térmica</span><span class="ms-thermal-size">'+s.width+' mm <i class="bi bi-chevron-down" aria-hidden="true"></i></span></summary><form class="ms-thermal-format" data-ms-thermal-settings="'+kind+'"><div class="ms-thermal-fields"><label>Ancho del papel (mm)<input class="form-control" name="widthMm" type="number" min="48" max="120" step="1" value="'+s.width+'" required></label><label>Margen (mm)<input class="form-control" name="marginMm" type="number" min="0" max="10" step="1" value="'+s.margin+'" required></label><label>Plantilla<select class="form-select" name="template">'+[['standard','Detallada'],['compact','Compacta'],...(kind==='order'?[['kitchen','Comanda de cocina (sin importes)']]:[])].map(([key,label])=>'<option value="'+key+'" '+(s.template===key?'selected':'')+'>'+esc(label)+'</option>').join('')+'</select></label><label>Destino<input class="form-control" name="destination" maxlength="60" value="'+esc(s.destination)+'" placeholder="Caja / Cocina"></label></div><div class="ms-ticket-preview-region"><div class="ms-ticket-preview-head"><strong>Vista previa</strong><small>Ejemplo · sin valor comercial</small></div><div class="ms-ticket-preview-stage" data-ms-ticket-preview></div></div><p class="ms-thermal-hint">Seleccioná la impresora y el papel al imprimir.</p><div class="ms-thermal-actions"><button type="submit" class="btn btn-bakery"><i class="bi bi-check2" aria-hidden="true"></i> Guardar formato</button><button type="button" class="btn btn-outline-bakery" data-ms-thermal-test><i class="bi bi-printer" aria-hidden="true"></i> Imprimir prueba</button></div><p class="small mb-0" role="status" data-ms-thermal-status></p></form></details>';
  }
  function thermalPreviewSettings(form){
    const kind=form.dataset.msThermalSettings,module=kind==='sale'?'sales':'delivery',config=cache[module]?.thermalPrinting;
    if(!['sale','order'].includes(kind)||config?.enabled!==true||config.canManage!==true||currentModule!==module||!canModule(module)||user()?.role!=='admin'||user()?.isPlatformAdmin===true)return null;
    if(!form.checkValidity())return null;
    const settings={...config.settings,documentKind:kind,widthMm:Number(form.elements.widthMm.value),marginMm:Number(form.elements.marginMm.value),template:form.elements.template.value,destination:form.elements.destination.value};
    return thermalLayout(settings,kind)?{settings,config,kind}:null;
  }
  function thermalSampleTicket(kind){
    return {kind,businessName:String(user()?.businessName||user()?.business_name||user()?.business?.name||user()?.businessConfig?.name||'Mi negocio'),number:kind==='sale'?'VENTA DE PRUEBA':'PEDIDO DE PRUEBA',date:'',client:'Consumidor final',fulfillment:kind==='sale'?'':'En el local',state:'Vista de prueba',items:[{quantity:2,description:'Producto de ejemplo',total:'Gs. 12.000'},{quantity:1,description:'Otro producto',total:'Gs. 5.000'}],total:'Gs. 17.000',paid:false,method:'',test:true};
  }
  function refreshThermalPreview(form){
    const root=form?.querySelector('[data-ms-ticket-preview]');if(!root)return;
    const value=thermalPreviewSettings(form);root.replaceChildren();
    if(!value){root.textContent='Revisá las medidas y la plantilla.';return;}
    const {settings,kind,config}=value,layout=thermalLayout(settings,kind);
    // Generate precisely the same receipt content as the print/export path in a detached document.
    const doc=document.implementation.createHTMLDocument('Vista previa');
    drawOrderTicket(doc,thermalSampleTicket(kind),settings,config.whiteLabel===true);
    const main=document.importNode(doc.querySelector('main'),true);main.className='ms-ticket-paper'+(layout.template!=='standard'?' is-compact':'')+(layout.template==='kitchen'?' is-kitchen':'');
    main.style.setProperty('--ms-paper-width',layout.width+'mm');main.style.setProperty('--ms-paper-margin',layout.margin+'mm');
    root.append(main);
    const size=form.closest('.ms-thermal-panel')?.querySelector('.ms-thermal-size');if(size)size.firstChild.textContent=layout.width+' mm ';
  }
  document.addEventListener('toggle', event=>{
    const panel=event.target;if(panel?.matches?.('.ms-thermal-panel')&&panel.open)refreshThermalPreview(panel.querySelector('[data-ms-thermal-settings]'));
  },true);
  document.addEventListener('input', event=>{const form=event.target.closest?.('[data-ms-thermal-settings]');if(form)refreshThermalPreview(form);});
  document.addEventListener('change', event=>{const form=event.target.closest?.('[data-ms-thermal-settings]');if(form)refreshThermalPreview(form);});
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ms-thermal-test]');if(!button)return;
    const form=button.closest('[data-ms-thermal-settings]'),value=thermalPreviewSettings(form);if(!value){form.reportValidity();return;}
    void showTicketWithEntitlement(thermalSampleTicket(value.kind),value.settings,true);
  });
  document.addEventListener('submit',async event=>{
    const form=event.target.closest?.('[data-ms-thermal-settings]');if(!form)return;event.preventDefault();event.stopPropagation();
    const kind=form.dataset.msThermalSettings,module=kind==='sale'?'sales':'delivery',scope=erpScope(),branch=activeBranchId,button=form.querySelector('button[type=submit]'),status=form.querySelector('[data-ms-thermal-status]');
    if(!button||button.disabled||currentModule!==module||!canModule(module)||cache[module]?.thermalPrinting?.canManage!==true||user()?.role!=='admin'||user()?.isPlatformAdmin===true)return;
    button.disabled=true;
    try{
      const body={documentKind:kind,widthMm:Number(form.elements.widthMm.value),marginMm:Number(form.elements.marginMm.value),template:form.elements.template.value,destination:form.elements.destination.value};
      if(!thermalLayout(body,kind))throw Error('Revisá las medidas y la plantilla.');
      const result=await window.PanaderiaAuth.api('/api/business/thermal-print',{method:'PUT',body:JSON.stringify(body)});
      if(scope!==erpScope()||branch!==activeBranchId||currentModule!==module||!form.isConnected)return;
      if(result?.enabled!==true||!thermalLayout(result.settings,kind))throw Error('No se pudo confirmar el formato guardado.');
      cache[module].thermalPrinting=result;refreshThermalPreview(form);status.textContent='Formato guardado.';status.className='small mt-2 text-success';
    }catch(error){if(form.isConnected&&scope===erpScope()){status.textContent=error.message||'No se pudo guardar.';status.className='small mt-2 text-danger'}}
    finally{button.disabled=false}
  });
  function saleTicketData(sale,businessName){
    const date=new Date(sale.created_at);
    return {kind:'sale',businessName:String(businessName||'MATTSYSTEM'),branch:String(sale.branch_name||''),number:String(sale.sale_number||'Venta'),date:Number.isNaN(date.getTime())?'':date.toLocaleString('es-PY',{timeZone:'America/Asuncion'}),client:String(sale.customer_name||'Consumidor final'),fulfillment:'',state:'Venta registrada',paid:true,method:String(sale.payment_method||''),items:(Array.isArray(sale.items)?sale.items:[]).map(item=>({description:String(item.description||''),quantity:Number(item.quantity)||0,total:money(item.line_total??Number(item.quantity)*Number(item.unit_price))})),total:money(sale.total)};
  }
  function openSaleThermalTicket(id){
    if(currentModule!=='sales'||!canModule('sales')||!canRead('sales')||user()?.isPlatformAdmin===true||cache.sales?.thermalPrinting?.enabled!==true)return;
    const sale=(cache.sales.sales||[]).find(s=>String(s.id)===String(id)&&s.status==='completed');
    if(!sale){window.alert('La venta ya no está disponible. Actualizá el historial.');return;}
    const settings=cache.sales.thermalPrinting.settings;if(!thermalLayout(settings,'sale'))return;
    const u=user();
    void showTicketWithEntitlement(saleTicketData(sale,u?.businessName||u?.business_name||u?.business?.name||u?.businessConfig?.name),settings);
  }
  // THERMAL_PRINT_END
  // PRODUCT_SCANNER_BEGIN: use the same branch-scoped options and submit pipeline as manual sales.
  function matchScannedProduct(products,value){
    const code=typeof value==='string'?value.trim():'';
    if(!code||code.length>60||/[\x00-\x1F\x7F]/.test(code))return {error:'Ingresá un código válido.'};
    const matches=(Array.isArray(products)?products:[]).filter(p=>p&&p.active!==false&&typeof p.sku==='string'&&p.sku.trim()===code);
    if(!matches.length)return {error:'Código no encontrado. Revisá el SKU del producto.',notFound:true};
    if(matches.length!==1)return {error:'Código duplicado. Corregí los SKU antes de escanear.'};
    return {product:matches[0]};
  }
  // Optical UPC-A and zero-prefixed EAN-13 are the same symbol. Never guess between two stored products.
  function matchCameraProduct(products,code,format){
    const alternate=format==='UPC_A'&&/^\d{12}$/.test(code)?'0'+code:format==='EAN_13'&&/^0\d{12}$/.test(code)?code.slice(1):null;
    if(alternate===null)return matchScannedProduct(products,code);
    const matches=(Array.isArray(products)?products:[]).filter(p=>p&&p.active!==false&&typeof p.sku==='string'&&[code,alternate].includes(p.sku.trim()));
    if(matches.length>1)return {error:'Código duplicado o equivalente. Revisá los SKU antes de escanear.'};
    return matches.length===1?{product:matches[0]}:matchScannedProduct(products,code);
  }
  function cameraFeedback(result,code){
    if(result.notFound)return 'Código leído: '+code+'. Producto no registrado. Guardá este número en Código de barras / SKU.';
    if(result.error)return 'Código leído: '+code+'. '+result.error;
    return 'Lectura correcta: '+result.product?.name;
  }
  function scannerPreferenceKey(){
    const u=user(),business=u?.businessId||u?.business_id;
    return u?.id&&business?'ms-scanner-open:'+encodeURIComponent(String(u.id))+':'+encodeURIComponent(String(business)):'';
  }
  function scannerOpenAttribute(){
    try{const key=scannerPreferenceKey();if(key&&localStorage.getItem(key)==='false')return '';}catch{}
    return ' open';
  }
  document.addEventListener('toggle',event=>{
    const panel=event.target;
    if(!panel?.isConnected||!panel.matches?.('details.ms-compact-scanner'))return;
    try{const key=scannerPreferenceKey();if(key)localStorage.setItem(key,String(panel.open));}catch{}
  },true);
  function scannerPanel(data){
    if(data?.scannerEnabled!==true||!allowed('sales.create')||user()?.isPlatformAdmin===true)return '';
    return '<details class="col-12 ms-compact-scanner"'+scannerOpenAttribute()+'><summary><span><i class="bi bi-upc-scan" aria-hidden="true"></i> Escáner de productos</span><i class="bi bi-chevron-down ms-sale-scan-chevron" aria-hidden="true"></i></summary><label class="visually-hidden" for="msScanProductCode">Código de barras</label><div class="ms-scan-controls"><input id="msScanProductCode" class="form-control" type="text" maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="Escanear o ingresar"><button class="btn btn-outline-bakery" type="button" data-ms-scan-product aria-label="Agregar por código" title="Agregar por código"><i class="bi bi-plus-lg" aria-hidden="true"></i></button><button class="btn btn-outline-bakery" type="button" data-ms-scan-camera aria-label="Escanear con cámara" title="Escanear con cámara"><i class="bi bi-camera" aria-hidden="true"></i></button></div><p class="small mb-0" data-ms-scan-status role="status" aria-live="polite"></p></details>';
  }
  function appendSaleProduct(form,product){
    const container=form?.querySelector('#erpSaleItems');
    if(!container||!form.isConnected||form.dataset.submitting==='true'||form.dataset.quoteId||currentModule!=='sales'||!canModule('sales')||!allowed('sales.create')||user()?.isPlatformAdmin===true||user()?.is_platform_admin===true||!product||product.active===false)return 'Producto no disponible.';
    const rows=Array.from(container.querySelectorAll('.erp-sale-item'));
    let row=rows.find(r=>r.querySelector('[name="productId"]')?.value===String(product.id));
    if(row){
      const qty=row.querySelector('[name="quantity"]'),n=Number(qty.value);
      if(qty.validity?.valid===false||!Number.isFinite(n)||n<0.01||n+1>1000000){return 'Revisá la cantidad de este artículo.';}
      qty.value=String(Math.round((n+1)*100)/100);qty.dispatchEvent(new Event('input',{bubbles:true}));
    }else{
      row=rows.find(r=>!r.querySelector('[name="productId"]')?.value);
      if(!row){container.insertAdjacentHTML('beforeend',saleItemRow());row=container.lastElementChild;}
      const select=row.querySelector('[name="productId"]');select.value=String(product.id);
      if(select.value!==String(product.id)){return 'El producto ya no está disponible.';}
      row.querySelector('[name="quantity"]').value='1';
      select.dispatchEvent(new Event('change',{bubbles:true}));
    }
    saleBreakdown(form);return '';
  }
  function addScannedProduct(form,{focus=true}={}){
    const input=form?.querySelector('#msScanProductCode'),status=form?.querySelector('[data-ms-scan-status]'),container=form?.querySelector('#erpSaleItems');
    if(!input||!status||!container||!form.isConnected||form.dataset.submitting==='true'||currentModule!=='sales'||!canModule('sales')||!allowed('sales.create')||cache.sales?.scannerEnabled!==true||user()?.isPlatformAdmin===true)return;
    const result=matchScannedProduct(cache.sales.products,input.value);
    if(result.error){status.textContent=result.error;status.className='small mb-0 mt-2 text-danger';if(focus)input.select();return;}
    const product=result.product,error=appendSaleProduct(form,product);
    if(error){status.textContent=error;status.className='small text-danger';return;}
    status.textContent=product.name+' agregado a la venta.';
    status.className='small mb-0 mt-2 text-success';input.value='';
    if(typeof clearManualSaleSearch==='function')clearManualSaleSearch(form);
    if(typeof setTimeout==='function'){
      const notice=status.textContent;
      if(typeof clearTimeout==='function')clearTimeout(status.msSaleNoticeTimer);
      status.msSaleNoticeTimer=setTimeout(()=>{if(status.textContent===notice&&status.className.includes('text-success'))status.textContent='';},5000);
    }
    if(focus)input.focus();
  }
  document.addEventListener('keydown',event=>{
    const input=event.target.closest?.('#msScanProductCode');if(!input||event.key!=='Enter')return;
    event.preventDefault();event.stopPropagation();if(!event.repeat&&!event.isComposing)addScannedProduct(input.closest('form[data-erp-form="sales"]'));
  });
  document.addEventListener('click',event=>{
    const camera=event.target.closest?.('[data-ms-scan-camera]');
    if(camera){
      event.preventDefault();
      const form=camera.closest('form[data-erp-form="sales"]'),scope=erpScope(),branch=activeBranchId;
      const valid=()=>!!form?.isConnected&&camera.getClientRects().length>0&&scope===erpScope()&&branch===activeBranchId&&form.dataset.submitting!=='true'&&currentModule==='sales'&&canModule('sales')&&allowed('sales.create')&&cache.sales?.scannerEnabled===true&&user()?.isPlatformAdmin!==true;
      if(!valid())return;
      const input=form.querySelector('#msScanProductCode'),status=form.querySelector('[data-ms-scan-status]');
      const onError=message=>{if(valid()&&status){status.textContent=message;status.className='small mb-0 mt-2 text-danger';}};
      if(!input||!window.MattsystemBarcodeCamera){onError('Cámara no disponible. Ingresá el código manualmente.');return;}
      window.MattsystemBarcodeCamera.open({isCurrent:valid,onError,onCode:(code,format)=>{if(valid()){input.value=code;const result=matchCameraProduct(cache.sales.products,code,format);if(result.error){onError(cameraFeedback(result,code));return;}input.value=result.product.sku.trim();addScannedProduct(form,{focus:false});}}});return;
    }
    const button=event.target.closest?.('[data-ms-scan-product]');if(button){event.preventDefault();addScannedProduct(button.closest('form[data-erp-form="sales"]'));}
  });
  // ORDER_SCANNER_BEGIN: scan into the existing order draft, never submit or collect payment.
  function orderScannerAllowed(data){return data?.scannerEnabled===true&&(allowed('delivery.manage')||allowed('delivery.waiter'))&&user()?.isPlatformAdmin!==true&&user()?.is_platform_admin!==true;}
  function orderScannerPanel(data){
    if(!orderScannerAllowed(data))return '';
    return '<details class="ms-compact-scanner"'+scannerOpenAttribute()+'><summary><i class="bi bi-upc-scan" aria-hidden="true"></i> Escáner de productos</summary><label class="visually-hidden" for="msOrderScanCode">Código de barras</label><div class="ms-scan-controls"><input class="form-control" id="msOrderScanCode" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="60" placeholder="Escanear o ingresar"><button type="button" class="btn btn-outline-bakery" data-ms-order-scan aria-label="Agregar por código" title="Agregar por código"><i class="bi bi-plus-lg" aria-hidden="true"></i></button><button type="button" class="btn btn-outline-bakery" data-ms-order-camera aria-label="Escanear con cámara" title="Escanear con cámara"><i class="bi bi-camera" aria-hidden="true"></i></button></div><p class="small mb-0" data-ms-order-scan-status role="status"></p><section class="ms-order-scan-sheet" data-ms-order-sheet hidden aria-label="Planilla del pedido"><div class="ms-order-sheet-scroll" tabindex="0" role="region" aria-label="Artículos del pedido"><table><thead><tr><th scope="col">Cant.</th><th scope="col">Descripción</th><th scope="col">Precio</th><th scope="col">Total</th></tr></thead><tbody data-ms-order-sheet-body></tbody></table></div><div class="ms-order-sheet-foot"><span>Subtotal de artículos</span><strong data-ms-order-sheet-total aria-live="polite">Gs. 0</strong></div></section></details>';
  }
  function orderDraftSheetRows(form){
    return [...form.querySelectorAll('.erp-delivery-item')].map(row=>{
      const description=String(row.querySelector('[name="description"]')?.value||'').trim();
      const product=row.querySelector('[name="productId"]');
      if(!description&&!product?.value)return null;
      const name=description||product.selectedOptions?.[0]?.textContent||'Producto';
      const quantityField=row.querySelector('[name="quantity"]');
      const quantity=String(quantityField?.value??'').trim();
      const price=String(row.querySelector('[name="unitPrice"]')?.value??'').trim();
      const q=Number(quantity),p=Number(price);
      const validQuantity=quantity!==''&&quantityField?.validity?.valid!==false&&Number.isFinite(q)&&q>=0.01&&q<=1000000;
      const validPrice=price!==''&&Number.isSafeInteger(p)&&p>=0&&p<=1000000000;
      return {name,quantity:validQuantity?q:null,price:validPrice?p:null,total:validQuantity&&validPrice&&Number.isFinite(q*p)?q*p:null};
    }).filter(Boolean);
  }
  function refreshOrderScanSheet(form){
    if(!form?.isConnected)return;
    const sheet=form.querySelector('[data-ms-order-sheet]');if(!sheet)return;
    if(currentModule!=='delivery'||!canModule('delivery')||!orderScannerAllowed(cache.delivery)){sheet.hidden=true;return;}
    const rows=orderDraftSheetRows(form),body=sheet.querySelector('[data-ms-order-sheet-body]');
    const fragment=document.createDocumentFragment();
    for(const item of rows){
      const tr=document.createElement('tr');
      for(const value of [item.quantity===null?'—':item.quantity.toLocaleString('es-PY',{maximumFractionDigits:2}),item.name,item.price===null?'—':money(item.price),item.total===null?'—':money(item.total)]){
        const td=document.createElement('td');td.textContent=value;tr.append(td);
      }
      fragment.append(tr);
    }
    body.replaceChildren(fragment);sheet.hidden=!rows.length;
    const total=rows.reduce((sum,row)=>sum+(row.total??0),0),node=sheet.querySelector('[data-ms-order-sheet-total]');
    const label=rows.some(row=>row.total===null)?'Revisá los artículos':money(total);
    if(node.textContent!==label)node.textContent=label;
  }
  function scheduleOrderScanSheet(event){
    const form=event.target.closest?.('form[data-erp-form="delivery"]');
    if(!form)return;
    if(event.type==='reset'){setTimeout(()=>refreshOrderScanSheet(form),0);return;}
    if(event.target.closest?.('.erp-delivery-item'))refreshOrderScanSheet(form);
  }
  function orderScannerCurrent(form){return !!form?.isConnected&&form.dataset.submitting!=='true'&&currentModule==='delivery'&&canModule('delivery')&&orderScannerAllowed(cache.delivery)&&!form.querySelector('[data-pos-menu]')?.hidden;}
  for(const type of ['input','change','reset'])document.addEventListener(type,scheduleOrderScanSheet);
  function addScannedOrderProduct(form,{code,format,focus=true}={}){
    if(!orderScannerCurrent(form))return;
    const input=form.querySelector('#msOrderScanCode'),status=form.querySelector('[data-ms-order-scan-status]');if(!input||!status)return;
    const feedback=(message,ok=false)=>{status.textContent=message;status.className='small mt-1 mb-0 '+(ok?'text-success':'text-danger');};
    if(form.elements.branchId&&String(form.elements.branchId.value)!==String(activeBranchId)){feedback('Seleccioná la sucursal activa para escanear.');return;}
    const result=format?matchCameraProduct(cache.delivery.products,code,format):matchScannedProduct(cache.delivery.products,code??input.value);
    if(result.error){feedback(format?cameraFeedback(result,code):result.error);if(focus)input.select();return;}
    const p=result.product;
    if(form.hasAttribute('data-pos-form')){
      if(cache.delivery.posMenuReady!==true||!cache.delivery.posMenuDetails?.some(detail=>String(detail.id)===String(p.id))){feedback('El producto no está en la carta. Actualizá la lista.');return;}
      const card=[...form.querySelectorAll('[data-pos-product]')].find(btn=>btn.dataset.posProduct===String(p.id));
      if(!card||card.disabled||posProductRows(form,p.id).reduce((n,row)=>n+posRowQuantity(row),0)>=posStockLimit(p)){feedback('No hay más stock disponible de este producto.');return;}
      const spec=posMenuSpec(cache.delivery,p.id);
      if(posHasOptions(spec)){openPosOptions(form,p,spec);input.value='';feedback('Elegí las opciones de '+p.name+'.',true);return;}
      if(!addPosLine(form,p,null,{description:String(p.name),unitPrice:Number(p.sale_price||0)})){feedback('Revisá las existencias de este producto.');return;}
    }else{
      const container=form.querySelector('#erpDeliveryItems');if(!container)return;
      const rows=[...container.querySelectorAll('.erp-delivery-item')],same=rows.filter(row=>row.querySelector('[name="productId"]')?.value===String(p.id));
      const quantities=same.map(row=>row.querySelector('[name="quantity"]'));
      if(quantities.some(q=>!q||q.validity?.valid===false||!Number.isFinite(Number(q.value))||Number(q.value)<0.01||Number(q.value)>1000000)){feedback('Revisá la cantidad de este artículo.');return;}
      const used=quantities.reduce((sum,q)=>sum+Number(q.value),0);
      if(p.stock_mode!=='unlimited'&&(!Number.isFinite(used)||used+1>Number(p.stock||0))){feedback('No hay más stock disponible de este producto.');return;}
      const existing=same.find(row=>Number(row.querySelector('[name="unitPrice"]').value)===Number(p.sale_price||0)&&row.querySelector('[name="description"]').value===String(p.name||''));
      if(existing){const qty=existing.querySelector('[name="quantity"]'),n=Number(qty.value);if(n+1>1000000){feedback('Revisá la cantidad.');return;}qty.value=String(Math.round((n+1)*100)/100);qty.dispatchEvent(new Event('input',{bubbles:true}));}
      else{
        let row=rows.find(r=>!r.querySelector('[name="productId"]')?.value&&!r.querySelector('[name="description"]')?.value);
        if(!row){if(rows.length>=40){feedback('El pedido admite hasta 40 líneas.');return;}container.insertAdjacentHTML('beforeend',deliveryItemRow());row=container.lastElementChild;}
        const select=row.querySelector('[name="productId"]');select.value=String(p.id);if(select.value!==String(p.id)){feedback('Producto no disponible.');return;}
        row.querySelector('[name="quantity"]').value='1';select.dispatchEvent(new Event('change',{bubbles:true}));
      }
    }
    refreshOrderScanSheet(form);feedback(p.name+' agregado al pedido.',true);input.value='';if(focus)input.focus();
  }
  document.addEventListener('keydown',event=>{
    const field=event.target.closest?.('#msOrderScanCode');if(!field||event.key!=='Enter')return;
    event.preventDefault();event.stopPropagation();if(!event.repeat&&!event.isComposing)addScannedOrderProduct(field.closest('form[data-erp-form="delivery"]'));
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ms-order-camera],[data-ms-order-scan]');if(!button)return;
    event.preventDefault();const form=button.closest('form[data-erp-form="delivery"]');
    if(!button.hasAttribute('data-ms-order-camera')){addScannedOrderProduct(form);return;}
    const scope=erpScope(),branch=activeBranchId;
    const valid=()=>orderScannerCurrent(form)&&scope===erpScope()&&branch===activeBranchId&&button.getClientRects().length>0;
    if(!valid())return;
    const status=form.querySelector('[data-ms-order-scan-status]'),onError=message=>{if(valid()&&status){status.textContent=message;status.className='small mt-1 mb-0 text-danger';}};
    if(!window.MattsystemBarcodeCamera){onError('Cámara no disponible. Ingresá el código manualmente.');return;}
    window.MattsystemBarcodeCamera.open({isCurrent:valid,onError,onCode:(code,format)=>{if(valid()){form.querySelector('#msOrderScanCode').value=code;addScannedOrderProduct(form,{code,format,focus:false});}}});
  });
  // ORDER_SCANNER_END
  // PRODUCT_SCANNER_END
  // DEVICES_WORKSPACE_BEGIN
  let devicesEntitlements=null,devicesEntitlementScope=null,devicesEntitlementRun=0,devicesViewRun=0,devicesView=null;
  function devicesOwner(u=user()){return !!u&&u.role==='admin'&&u.isPlatformAdmin!==true&&u.is_platform_admin!==true&&u.license?.valid===true&&!!u.businessId;}
  function devicesAccess(u=user()){return devicesOwner(u)&&devicesEntitlementScope===erpScope()&&!!devicesEntitlements&&['scanner','sale','order'].some(key=>devicesEntitlements[key]===true);}
  function devicesActive(){return devicesAccess()&&$('#page-dispositivos')?.classList.contains('active')&&!document.body.dataset.msOwnerWorkMode;}
  function devicesClear(){devicesViewRun++;devicesView=null;$('#msDevicesContent')?.replaceChildren();}
  function devicesNavigation(){
    const link=$('[data-page-link="dispositivos"]');if(link){link.hidden=!devicesAccess();link.setAttribute('aria-hidden',String(link.hidden));}
    window.MattsystemRefreshLicensedModules?.();
    if(!devicesAccess()&&$('#page-dispositivos')?.classList.contains('active')){devicesClear();$('[data-page-link="dashboard"]')?.click();}
  }
  async function devicesRefresh(){
    const scope=erpScope(),run=++devicesEntitlementRun;
    if(!devicesOwner()||scope!==devicesEntitlementScope){devicesEntitlements=null;devicesEntitlementScope=scope;devicesClear();devicesNavigation();}
    if(!devicesOwner())return;
    try{
      const result=await window.PanaderiaAuth.api('/api/business/pos-devices',{method:'GET'});
      if(run!==devicesEntitlementRun||scope!==erpScope()||!devicesOwner())return;
      devicesEntitlementScope=scope;devicesEntitlements={scanner:result?.scanner===true,sale:result?.sale===true,order:result?.order===true};
    }catch(_){if(run!==devicesEntitlementRun||scope!==erpScope())return;devicesEntitlements=null;}
    devicesNavigation();
    if(devicesActive())void devicesLoad();
  }
  function devicesForm(kind,config){
    const s=thermalLayout(config?.settings,kind);if(config?.enabled!==true||config?.canManage!==true||!s)return '<p class="text-muted small">Formato no disponible.</p>';
    const title=kind==='sale'?'Ticket de venta':'Comanda de pedidos';
    return '<form class="ms-device-format" data-device-print-kind="'+kind+'"><h3>'+title+'</h3><div class="ms-device-fields"><label>Ancho del papel (mm)<input class="form-control" name="widthMm" type="number" min="48" max="120" step="1" required value="'+s.width+'"></label><label>Margen (mm)<input class="form-control" name="marginMm" type="number" min="0" max="10" step="1" required value="'+s.margin+'"></label><label>Plantilla<select class="form-select" name="template">'+[['standard','Detallada'],['compact','Compacta'],...(kind==='order'?[['kitchen','Comanda de cocina (sin importes)']]:[])].map(([key,label])=>'<option value="'+key+'" '+(s.template===key?'selected':'')+'>'+label+'</option>').join('')+'</select></label><label>Destino de impresión<input class="form-control" name="destination" maxlength="60" value="'+esc(s.destination)+'" placeholder="Caja / Cocina"></label></div>'+thermalBrandingFields(s.branding,config.identityDefaults)+'<p class="small text-muted mb-2" data-ticket-platform-brand>'+ (config.whiteLabel===true?'Firma MATTSYSTEM: retirada por complemento activo.':'Firma MATTSYSTEM: incluida. La marca se puede retirar contratando Tickets sin marca MATTSYSTEM.') +'</p><div class="ms-device-actions"><button type="submit" class="btn btn-bakery btn-sm"><i class="bi bi-check2"></i> Guardar formato</button><button type="button" class="btn btn-outline-bakery btn-sm" data-device-print-test><i class="bi bi-printer"></i> Imprimir prueba</button></div><p class="small mb-0" role="status" data-device-status></p></form>';
  }
  function devicesStatus(el,message,ok){if(el){el.textContent=message;el.className='small mb-0 '+(ok?'text-success':'text-danger');}}
  function devicesBranch(){return activeBranchId==='all'?String(branchChoices[0]?.id||''):activeBranchId;}
  async function devicesLoad(){
    const root=$('#msDevicesContent');if(!root||!devicesActive())return;
    const scope=erpScope(),branch=devicesBranch(),run=++devicesViewRun,entitlements=devicesEntitlements;
    devicesView=null;root.innerHTML='<p class="text-muted" role="status">Cargando dispositivos…</p>';
    const fresh=()=>run===devicesViewRun&&scope===erpScope()&&branch===devicesBranch()&&devicesActive()&&entitlements===devicesEntitlements;
    const request=(url)=>window.PanaderiaAuth.api(url,{method:'GET'}).catch(()=>null);
    const [scanner,sale,order]=await Promise.all([
      entitlements.scanner?request(canModule('sales')?'/api/business/erp?module=sales&productOptions=1'+(branch?'&branchId='+encodeURIComponent(branch):''):canModule('delivery')?'/api/business/erp?module=delivery&productOptions=1'+(branch?'&branchId='+encodeURIComponent(branch):''):'/api/business/availability-stock'):null,
      entitlements.sale?request('/api/business/thermal-print?kind=sale'):null,
      entitlements.order?request('/api/business/thermal-print?kind=order'):null
    ]);
    if(!fresh())return;
    devicesView={scope,branch,run,scanner,sale,order};
    const scanEnabled=scanner?.scannerEnabled===true,hasPrint=[sale,order].some(c=>c?.enabled===true&&c.canManage===true);
    const branchName=branchChoices.find(b=>String(b.id)===branch)?.name;
    root.innerHTML='<div class="ms-device-grid"><article class="panel settings-card ms-device-card"><header><i class="bi bi-upc-scan"></i><h2>Escáner de productos</h2><span class="ms-device-badge '+(scanEnabled?'is-active':'')+'">'+(scanEnabled?'Habilitado':entitlements.scanner?'No disponible':'No habilitado')+'</span></header>'+
      (scanEnabled?'<p class="small text-muted">Leé el código con la cámara o un lector USB/Bluetooth. Para identificar el producto, guardá su código de barras / SKU.</p>'+(branchName?'<p class="small text-muted">Sucursal: '+esc(branchName)+'</p>':'')+'<form data-device-scan><label for="msDeviceScanCode">Código de barras / SKU</label><div class="ms-device-scan"><input id="msDeviceScanCode" class="form-control" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="120" placeholder="Escaneá o ingresá el SKU" required><button class="btn btn-bakery" type="submit">Probar lectura</button><button class="btn btn-outline-bakery" type="button" data-device-camera><i class="bi bi-camera" aria-hidden="true"></i> Cámara</button></div><p class="small mb-0" role="status" data-device-status></p></form><small class="text-muted">No agrega productos ni registra ventas.</small>':'<p class="small text-muted">'+(entitlements.scanner?'No pudimos cargar el escáner. Volvé a intentar.':'Complemento no habilitado para este negocio.')+'</p>')+
      '</article><article class="panel settings-card ms-device-card"><header><i class="bi bi-printer"></i><h2>Impresión térmica</h2><span class="ms-device-badge '+(hasPrint?'is-active':'')+'">'+(hasPrint?'Habilitado':entitlements.sale||entitlements.order?'No disponible':'No habilitado')+'</span></header>'+
      (entitlements.sale||entitlements.order?'<p class="small text-muted">Seleccioná la impresora física y el papel al imprimir. El destino es una etiqueta.</p>'+(entitlements.sale?devicesForm('sale',sale):'')+(entitlements.order?devicesForm('order',order):''):'<p class="small text-muted">Complemento no habilitado para este negocio.</p>')+
      '</article></div><button type="button" class="btn btn-sm btn-outline-bakery" data-device-reload><i class="bi bi-arrow-clockwise"></i> Actualizar dispositivos</button>';
  }
  function devicesFresh(form){const v=devicesView;return !!v&&form?.isConnected&&devicesActive()&&v.scope===erpScope()&&v.branch===devicesBranch()&&v.run===devicesViewRun&&!!form.closest('#msDevicesContent');}
  function devicesReadFormat(form){const kind=form.dataset.devicePrintKind,body={documentKind:kind,widthMm:Number(form.elements.widthMm.value),marginMm:Number(form.elements.marginMm.value),template:form.elements.template.value,destination:form.elements.destination.value};const branding=readThermalBranding(form);if(branding!==undefined)body.branding=branding;return !form.dataset.brandUpload&&form.checkValidity()&&thermalLayout(body,kind)?body:null;}
  document.addEventListener('submit',async event=>{
    const form=event.target.closest?.('[data-device-scan],[data-device-print-kind]');if(!form)return;
    event.preventDefault();event.stopPropagation();
    if(!devicesFresh(form))return;
    const status=form.querySelector('[data-device-status]');
    if(form.hasAttribute('data-device-scan')){
      if(devicesView.scanner?.scannerEnabled!==true)return;
      const input=form.querySelector('#msDeviceScanCode'),result=matchScannedProduct(devicesView.scanner.products,input.value);
      devicesStatus(status,result.error||('Lectura correcta: '+result.product?.name),!result.error);input.select();return;
    }
    const kind=form.dataset.devicePrintKind,config=devicesView[kind],button=form.querySelector('button[type=submit]');
    if(config?.enabled!==true||config.canManage!==true||button.disabled||!['sale','order'].includes(kind))return;
    const body=devicesReadFormat(form);if(!body){devicesStatus(status,'Revisá las medidas y la plantilla.',false);return;}
    button.disabled=true;
    try{
      const result=await window.PanaderiaAuth.api('/api/business/thermal-print',{method:'PUT',body:JSON.stringify(body)});
      if(!devicesFresh(form))return;
      if(result?.enabled!==true||result.canManage!==true||!thermalLayout(result.settings,kind))throw Error('No se pudo confirmar el formato guardado.');
      const mark=form.querySelector('[data-ticket-platform-brand]');if(mark)mark.textContent=result.whiteLabel===true?'Firma MATTSYSTEM: retirada por complemento activo.':'Firma MATTSYSTEM: incluida. La marca se puede retirar contratando Tickets sin marca MATTSYSTEM.';
      devicesView[kind]={...result,identityDefaults:config.identityDefaults};const module=kind==='sale'?'sales':'delivery';if(cache[module]?.thermalPrinting?.enabled===true)cache[module].thermalPrinting=result;
      devicesStatus(status,'Formato guardado.',true);
    }catch(error){if(devicesFresh(form))devicesStatus(status,error.message||'No se pudo guardar.',false);}
    finally{if(form.isConnected)button.disabled=false;}
  });
  let ticketLogoRequest=0;
  document.addEventListener('change',async event=>{
    const field=event.target.closest?.('[data-ticket-logo-file]');if(!field)return;
    const form=field.closest('[data-device-print-kind]');if(!devicesFresh(form)||devicesView[form.dataset.devicePrintKind]?.canManage!==true||!field.files?.[0])return;
    const status=form.querySelector('[data-device-status]'),revision=String(++ticketLogoRequest);form.dataset.brandUpload=revision;
    devicesStatus(status,'Preparando logo…',true);
    try{
      const file=field.files[0];field.value='';
      const image=await compressCatalogImage(file,'logo');
      if(devicesFresh(form)&&form.dataset.brandUpload===revision){setThermalLogo(form,image);devicesStatus(status,'Logo listo. Guardá el formato para conservarlo.',true);}
    }catch(error){if(devicesFresh(form)&&form.dataset.brandUpload===revision)devicesStatus(status,error.message||'No se pudo cargar el logo.',false);}
    finally{if(form.dataset.brandUpload===revision)delete form.dataset.brandUpload;}
  });
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ticket-use-identity],[data-ticket-clear-logo]');if(!button)return;
    const form=button.closest('[data-device-print-kind]');if(!devicesFresh(form)||devicesView[form.dataset.devicePrintKind]?.canManage!==true)return;
    delete form.dataset.brandUpload;
    const status=form.querySelector('[data-device-status]');
    if(button.hasAttribute('data-ticket-clear-logo')){setThermalLogo(form,'');devicesStatus(status,'Logo quitado. Guardá el formato.',true);return;}
    const identity=devicesView[form.dataset.devicePrintKind]?.identityDefaults;if(!identity)return;
    for(const key of ['name','ruc','phone','address','email'])form.elements['brand_'+key].value=String(identity[key]||'');
    form.elements.brand_showName.checked=true;
    if(thermalLogo(identity.logo))setThermalLogo(form,identity.logo);
    devicesStatus(status,'Datos cargados. Borrá los campos que no quieras imprimir y guardá el formato.',true);
  });
  document.addEventListener('click',event=>{
    const camera=event.target.closest?.('[data-device-camera]');
    if(camera){
      event.preventDefault();const form=camera.closest('[data-device-scan]'),view=devicesView;
      const valid=()=>devicesFresh(form)&&view===devicesView&&view?.scanner?.scannerEnabled===true&&camera.getClientRects().length>0;
      if(!valid())return;
      const input=form.querySelector('#msDeviceScanCode'),status=form.querySelector('[data-device-status]');
      const onError=message=>{if(valid())devicesStatus(status,message,false);};
      if(!input||!window.MattsystemBarcodeCamera){onError('Cámara no disponible. Ingresá el código manualmente.');return;}
      window.MattsystemBarcodeCamera.open({isCurrent:valid,onError,onCode:(code,format)=>{if(valid()){
        input.value=code;const result=matchCameraProduct(view.scanner.products,code,format);devicesStatus(status,cameraFeedback(result,code),!result.error);
      }}});return;
    }
    const reload=event.target.closest?.('[data-device-reload]');if(reload&&devicesFresh(reload)){void devicesRefresh();return;}
    const test=event.target.closest?.('[data-device-print-test]');if(!test)return;
    const form=test.closest('[data-device-print-kind]');if(!devicesFresh(form))return;
    const kind=form.dataset.devicePrintKind,config=devicesView[kind],status=form.querySelector('[data-device-status]');
    if(!['sale','order'].includes(kind)||config?.enabled!==true||config.canManage!==true)return;
    const settings=devicesReadFormat(form);if(!settings){devicesStatus(status,'Revisá las medidas y la plantilla.',false);form.reportValidity();return;}
    void showTicketWithEntitlement({kind,businessName:String(user()?.businessName||user()?.business_name||user()?.business?.name||user()?.businessConfig?.name||'MATTSYSTEM'),number:'PRUEBA — SIN VALOR COMERCIAL',date:'',client:'',fulfillment:'',state:'Prueba de impresión · No registra una operación',items:[{quantity:1,description:'Artículo de prueba',total:'Gs. 1.000'}],total:'Gs. 1.000',paid:false,method:'',test:true},settings,true);
    devicesStatus(status,'Vista de prueba abierta. Usá Imprimir para seleccionar la impresora.',true);
  });
  window.MattsystemDevices={canAccess:devicesAccess};
  window.addEventListener('panaderia:authenticated',()=>void devicesRefresh());
  window.addEventListener('panaderia:logout',()=>{devicesEntitlementRun++;devicesEntitlements=null;devicesEntitlementScope=null;devicesClear();devicesNavigation();});
  window.addEventListener('panaderia:pagenavigate',event=>{devicesClear();if(event.detail?.page==='dispositivos'&&devicesAccess())void devicesRefresh();});
  for(const event of ['panaderia:branch-changed','mattsystem:client-branch-ready'])window.addEventListener(event,()=>{if(devicesActive())void devicesLoad();});
  Promise.resolve(window.PanaderiaAuthReady).then(()=>devicesRefresh()).catch(()=>{});
  // DEVICES_WORKSPACE_END
  function operationalProducts(){return cache[currentModule]?.products||cache.products?.products||[];}

  function productOptions(selected,products=operationalProducts()){
    return '<option value="">Seleccionar producto</option>'+products.filter(p=>p.active!==false).map(p=>'<option value="'+esc(p.id)+'" '+(String(p.id)===String(selected||'')?'selected':'')+'>'+esc(p.name)+' · Stock '+Number(p.stock||0)+'</option>').join('');
  }
  function manualSaleProducts(query=''){
    const q=String(query).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
    if(!q)return '';
    const products=operationalProducts().filter(p=>p.active!==false&&String(p.name+' '+(p.category||'')).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(q));
    return products.slice(0,30).map(p=>'<button type="button" class="ms-sale-pick" data-ms-sale-pick="'+esc(p.id)+'" aria-label="'+esc('Agregar '+p.name+' · '+money(p.sale_price||0))+'"><span>'+esc(p.name)+'</span><strong>'+money(p.sale_price||0)+'</strong><span class="ms-sale-pick-plus" aria-hidden="true">+</span></button>').join('')+(products.length>30?'<p class="small text-muted mb-0">Buscá para ver más productos.</p>':!products.length?'<p class="small text-muted mb-0">No se encontraron productos.</p>':'');
  }
  function manualSalePicker(){
    return '<section class="col-12 ms-sale-picker" data-ms-sale-picker><label class="visually-hidden" for="msSaleSearch">Buscar producto</label><div class="ms-sale-search"><i class="bi bi-search" aria-hidden="true"></i><input id="msSaleSearch" type="search" class="form-control" placeholder="Buscar producto" autocomplete="off" data-ms-sale-search aria-controls="msSaleResults"></div><div class="ms-sale-pick-list" id="msSaleResults" data-ms-sale-pick-list aria-label="Resultados de búsqueda" hidden></div><p class="small text-danger mb-0" data-ms-sale-pick-status role="status"></p></section>';
  }
  function updateManualSaleSearch(form){
    const field=form?.querySelector('[data-ms-sale-search]'),list=form?.querySelector('[data-ms-sale-pick-list]');
    if(!field||!list)return;
    const q=field.value.trim();list.innerHTML=manualSaleProducts(q);list.hidden=!q;
  }
  function clearManualSaleSearch(form){
    const field=form?.querySelector('[data-ms-sale-search]'),list=form?.querySelector('[data-ms-sale-pick-list]');
    if(!field||!list)return;
    field.value='';list.replaceChildren();list.hidden=true;
  }
  // Compact sale rows reuse the existing product, quantity and unit-price fields.
  // The product list never exposes inventory quantities in the sales workspace.
  function saleItemRow(){
    const products=operationalProducts().filter(p=>p.active!==false),canOverride=allowed('sales.price_override');
    const options='<option value="">Elegí un producto</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
    return '<div class="erp-line-item erp-sale-item ms-sale-line" data-ms-sale-line><div class="ms-sale-line-main"><strong class="ms-sale-product-name" data-ms-sale-name></strong><select class="form-select ms-sale-product" name="productId" aria-label="Producto" hidden tabindex="-1">'+options+'</select></div><div class="ms-sale-price">'+(canOverride?'<button type="button" class="ms-sale-price-toggle" data-ms-sale-price-toggle aria-label="Editar precio unitario" aria-expanded="false"><strong data-ms-sale-price>—</strong><i class="bi bi-pencil" aria-hidden="true"></i></button><input class="form-control" name="unitPrice" aria-label="Precio unitario en guaraníes" type="number" value="0" min="0" step="1" inputmode="numeric" data-ms-sale-price-input hidden required>':'<strong data-ms-sale-price>—</strong><input name="unitPrice" type="hidden" value="0" readonly>')+'</div><strong class="ms-sale-line-total" data-ms-sale-line-total>—</strong><div class="ms-sale-quantity" role="group" aria-label="Cantidad"><button class="btn btn-outline-secondary" type="button" data-ms-sale-adjust="-1" aria-label="Restar o quitar producto" disabled>−</button><input class="form-control" name="quantity" aria-label="Cantidad" type="number" inputmode="decimal" value="1" min="0.01" max="1000000" step="0.01" required><button class="btn btn-bakery" type="button" data-ms-sale-adjust="1" aria-label="Agregar una unidad" disabled>+</button></div></div>';
  }
  function adjustSaleQuantity(form,row,delta){
    if(!form?.isConnected||form.dataset.submitting==='true'||form.dataset.quoteId||currentModule!=='sales'||!canModule('sales')||!allowed('sales.create')||!row||![1,-1].includes(delta))return false;
    const select=row.querySelector('[name="productId"]'),qty=row.querySelector('[name="quantity"]'),price=row.querySelector('[name="unitPrice"]');
    if(!select?.value||!qty||!price)return false;
    const current=Number(qty.value);
    if(qty.validity?.valid===false||!Number.isFinite(current)||current<0.01||current>1000000){qty.focus();qty.reportValidity?.();return false;}
    const next=Math.round((current+delta)*100)/100;
    if(next>1000000)return false;
    if(next<=0){
      if(form.querySelectorAll('.erp-sale-item').length>1){row.remove();form.dispatchEvent(new Event('input',{bubbles:true}));}
      else{select.value='';qty.value='1';price.value='0';select.dispatchEvent(new Event('change',{bubbles:true}));}
    }else{qty.value=String(next);qty.dispatchEvent(new Event('input',{bubbles:true}));}
    saleBreakdown(form);return true;
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ms-sale-adjust]');
    if(!button||button.disabled)return;
    event.preventDefault();adjustSaleQuantity(button.closest('form[data-erp-form="sales"]'),button.closest('.erp-sale-item'),Number(button.dataset.msSaleAdjust));
  });
  document.addEventListener('input',event=>{
    const field=event.target.closest?.('[data-ms-sale-search]');if(!field)return;
    const form=field.closest('form[data-erp-form="sales"]');
    if(form?.isConnected&&currentModule==='sales'&&canModule('sales')&&allowed('sales.create'))updateManualSaleSearch(form);
  });
  document.addEventListener('keydown',event=>{
    const field=event.target.closest?.('[data-ms-sale-search]'),pick=event.target.closest?.('[data-ms-sale-pick]');
    if((!field&&!pick)||event.isComposing)return;
    const form=(field||pick).closest('form[data-erp-form="sales"]');
    if(!form?.isConnected||currentModule!=='sales'||!canModule('sales')||!allowed('sales.create'))return;
    const search=form.querySelector('[data-ms-sale-search]'),list=form.querySelector('[data-ms-sale-pick-list]');
    if(event.key==='Escape'){
      // Consume this before the shared Escape handler can close the licensed module.
      if(!pick&&!search?.value&&(!list||list.hidden))return;
      event.preventDefault();event.stopImmediatePropagation();clearManualSaleSearch(form);search?.focus();return;
    }
    const results=list&&!list.hidden?[...list.querySelectorAll('[data-ms-sale-pick]')]:[];
    if((event.key==='ArrowDown'||event.key==='ArrowUp')&&results.length){
      event.preventDefault();const index=results.indexOf(pick);
      if(index===-1){results[event.key==='ArrowDown'?0:results.length-1].focus();return;}
      const next=index+(event.key==='ArrowDown'?1:-1);
      if(next<0||next>=results.length)search?.focus();else results[next].focus();
      return;
    }
    if(event.key==='Enter'){
      event.preventDefault();event.stopImmediatePropagation();
      if(!event.repeat){const target=pick&&results.includes(pick)?pick:field&&results.length===1?results[0]:null;if(target){target.click();search?.focus({preventScroll:true});}}
    }
  },true);
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ms-sale-pick]');if(!button)return;
    event.preventDefault();
    const form=button.closest('form[data-erp-form="sales"]'),status=form?.querySelector('[data-ms-sale-pick-status]');
    if(!status)return;
    const product=operationalProducts().find(p=>String(p.id)===button.dataset.msSalePick);
    const error=appendSaleProduct(form,product);
    status.textContent=error;
    if(!error){clearManualSaleSearch(form);form.querySelector('[data-ms-sale-search]')?.blur();}
  });
  function closeSalePriceEditor(input,{cancel=false,focus=false}={}){
    const row=input?.closest('.erp-sale-item'),form=input?.closest('form[data-erp-form="sales"]'),button=row?.querySelector('[data-ms-sale-price-toggle]');
    if(!button||!form)return false;
    if(cancel){input.value=input.dataset.originalPrice||'0';input.dispatchEvent(new Event('input',{bubbles:true}));}
    if(!input.checkValidity())return false;
    input.hidden=true;button.hidden=false;button.setAttribute('aria-expanded','false');delete input.dataset.originalPrice;
    saleBreakdown(form);if(focus)button.focus();return true;
  }
  document.addEventListener('click',event=>{
    const button=event.target.closest?.('[data-ms-sale-price-toggle]');if(!button)return;
    const row=button.closest('.erp-sale-item'),form=button.closest('form[data-erp-form="sales"]'),input=row?.querySelector('[data-ms-sale-price-input]');
    if(!input||!form?.isConnected||form.dataset.submitting==='true'||currentModule!=='sales'||!canModule('sales')||!allowed('sales.create')||!allowed('sales.price_override'))return;
    event.preventDefault();input.dataset.originalPrice=input.value;button.setAttribute('aria-expanded','true');button.hidden=true;input.hidden=false;input.focus();input.select();
  });
  document.addEventListener('keydown',event=>{
    const input=event.target.closest?.('[data-ms-sale-price-input]');if(!input||!['Enter','Escape'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    if(!closeSalePriceEditor(input,{cancel:event.key==='Escape',focus:true}))input.reportValidity();
  });
  document.addEventListener('focusout',event=>{
    const input=event.target.closest?.('[data-ms-sale-price-input]');
    if(input&&!input.hidden)closeSalePriceEditor(input);
  });
  document.addEventListener('reset',event=>{
    const form=event.target;
    if(!form.matches?.('form[data-erp-form="sales"]'))return;
    queueMicrotask(()=>{if(form.isConnected){clearManualSaleSearch(form);form.querySelectorAll('[data-ms-sale-price-input]').forEach(input=>closeSalePriceEditor(input));}});
  });
  function syncSaleConsumer(form){
    const field=form?.elements?.consumerName,select=form?.elements?.customerId;
    if(field&&select){field.disabled=!!select.value;if(select.value){field.value='';field.placeholder='Cliente con ficha seleccionado';}else field.placeholder='Consumidor final';}
  }
  document.addEventListener('change', event=>{if(event.target.name==='customerId'){const form=event.target.closest('form[data-erp-form="sales"]');if(form)syncSaleConsumer(form);}});
  document.addEventListener('reset',event=>{if(event.target.matches?.('form[data-erp-form="sales"]'))queueMicrotask(()=>syncSaleConsumer(event.target));});
  function purchaseItemRow(){
    const first=operationalProducts().find(p=>p.active!==false);
    return '<div class="row g-2 erp-line-item erp-purchase-item align-items-end mb-2"><div class="col-md-5"><label class="form-label">Producto</label><select class="form-select" name="productId" required>'+productOptions()+'</select></div><div class="col-md-3"><label class="form-label">Cantidad</label><input class="form-control" name="quantity" type="number" value="1" min="0.01" step="0.01" required></div><div class="col-md-3"><label class="form-label">Costo unitario (Gs.)</label><input class="form-control" name="unitCost" type="number" value="'+esc(first?.cost_price||0)+'" min="0" step="1" required></div><div class="col-md-1"><button class="btn btn-outline-danger" type="button" data-erp-remove-row aria-label="Quitar artículo">×</button></div></div>';
  }
  function deliveryItemRow(){
    const products=cache.delivery?.products||[];
    const first=orderScannerAllowed(cache.delivery)?null:products.find(p=>p.active!==false);
    const canOverride=allowed('delivery.price_override');
    return '<div class="row g-2 erp-line-item erp-delivery-item align-items-end mb-2"><div class="col-md-5"><label class="form-label">Producto</label><select class="form-select" name="productId"><option value="">Artículo libre / descripción manual</option>'+products.map((p,i)=>'<option value="'+esc(p.id)+'" '+(first&&String(first.id)===String(p.id)?'selected':'')+'>'+esc(p.name)+' · '+money(p.sale_price||0)+'</option>').join('')+'</select></div><div class="col-md-3"><label class="form-label">Descripción</label><input class="form-control" name="description" maxlength="160" value="'+esc(first?.name||'')+'" required></div><div class="col-md-2"><label class="form-label">Cantidad</label><input class="form-control" name="quantity" type="number" min="0.01" step="0.01" value="1" required></div><div class="col-md-2"><label class="form-label">Precio (Gs.)</label><input class="form-control" name="unitPrice" type="number" min="0" step="1" value="'+esc(first?.sale_price||0)+'" '+(canOverride?'':'readonly')+' required></div><div class="col-12 text-end"><button class="btn btn-sm btn-outline-danger" type="button" data-erp-remove-row>Quitar artículo</button></div></div>';
  }
  function recipeIngredientRow(){
    return '<div class="row g-2 erp-line-item erp-recipe-ingredient align-items-end mb-2"><div class="col-md-6"><label class="form-label">Ingrediente</label><select class="form-select" name="ingredientId" required>'+productOptions()+'</select></div><div class="col-md-3"><label class="form-label">Cantidad</label><input class="form-control" name="ingredientQuantity" type="number" value="1" min="0.01" step="0.01" required></div><div class="col-md-2"><label class="form-label">Unidad</label><input class="form-control" name="ingredientUnit" value="kg" maxlength="24"></div><div class="col-md-1"><button class="btn btn-outline-danger" type="button" data-erp-remove-row aria-label="Quitar ingrediente">×</button></div></div>';
  }
  function customerOptions(selected){
    const rows=cache.customers?.customers||[];
    return '<option value="">Consumidor final / sin ficha</option>'+rows.filter(x=>x.active!==false).map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected||'')?'selected':'')+'>'+esc(x.name)+'</option>').join('');
  }
  function supplierOptions(selected){
    const rows=cache.suppliers?.suppliers||[];
    return '<option value="">Sin proveedor asociado</option>'+rows.filter(x=>x.active!==false).map(x=>'<option value="'+esc(x.id)+'" '+(String(x.id)===String(selected||'')?'selected':'')+'>'+esc(x.name)+'</option>').join('');
  }
  function money(value){return 'Gs. '+Number(value||0).toLocaleString('es-PY',{maximumFractionDigits:0});}
  function parseGsAmount(value){
    let raw=String(value??'').trim().replace(/\s/g,'');
    if(!raw)return NaN;
    if(raw.includes(','))raw=raw.replace(/\./g,'').replace(',','.');
    else if(/^\d{1,3}(?:\.\d{3})+$/.test(raw))raw=raw.replace(/\./g,'');
    const amount=Number(raw);
    return Number.isFinite(amount)?amount:NaN;
  }
  function table(headers,rows,empty,layout){
    return '<div class="table-responsive"><table class="table data-table align-middle"'+(layout?' data-ms-records="'+esc(layout)+'"':'')+'><thead><tr>'+headers.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+ (rows||[]).join('')+'</tbody></table></div>' + ((!rows||!rows.length)?'<p class="text-muted py-2">'+(empty||'No hay registros todavía.')+'</p>':'');
  }
  function formField(label,name,type,value,extra){
    return '<div class="col-md-4"><label class="form-label" for="erp-'+name+'">'+label+'</label><input class="form-control" id="erp-'+name+'" name="'+name+'" type="'+(type||'text')+'" value="'+esc(value??'')+'" '+(extra||'')+'></div>';
  }
  function renderProducts(data){
    const canManage=allowed('products.manage');
    const rows=(data.products||[]).map(p=>'<tr><td>'+esc(p.sku||'—')+'</td><td><strong>'+esc(p.name)+'</strong><small class="d-block text-muted">'+esc(p.category||'')+'</small></td><td>'+esc(p.unit)+'</td><td>'+money(p.sale_price)+'</td><td>'+money(p.cost_price)+'</td><td>'+Number(p.stock||0)+'</td><td>'+Number(p.min_stock||0)+'</td><td>'+(p.active&&p.commissionRate!=null&&manager()?'<details class="mb-2"><summary style="cursor:pointer">Comisión · '+esc(p.commissionRate)+'%</summary><form class="mt-2" data-erp-form="commission-rate" data-product="'+esc(p.id)+'"><label>Porcentaje para ventas nuevas<input class="form-control" style="min-width:90px" name="rate" required type="number" min="0" max="100" step="0.01" value="'+esc(p.commissionRate)+'"></label><button type="submit" class="btn btn-sm btn-bakery mt-1">Guardar porcentaje</button></form></details>':'')+(canManage?'<button class="btn btn-sm btn-outline-danger" data-erp-delete="products" data-id="'+esc(p.id)+'">Desactivar</button>':'—')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Nuevo producto</h3><form data-erp-form="products" class="row g-3">'+formField('Nombre *','name','text','','required maxlength="120"')+formField('Código de barras / SKU','sku','text','','maxlength="60" autocomplete="off" autocapitalize="off" spellcheck="false"')+formField('Categoría','category')+formField('Unidad','unit','text','unidad')+formField('Precio de venta','salePrice','number','0','min="0" step="1"')+formField('Costo unitario','costPrice','number','0','min="0" step="1"')+formField('Stock mínimo','minStock','number','0','min="0" step="0.01"')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Guardar producto</button></div></form></article>':'';
    return form+'<article class="panel settings-card mt-3"><h3>Catálogo e inventario de productos</h3>'+table(['SKU','PRODUCTO','UNIDAD','VENTA','COSTO','STOCK','MÍNIMO','ACCIÓN'],rows)+'</article>';
  }
  function salePaymentFields(){
    const split=user()?.businessConfig?.modules?.includes('cash')&&user()?.license?.modules?.includes('cash');
    return '<div class="col-12 col-md-5"><label class="form-label d-block">Método de pago<select class="form-select" name="paymentMethod"><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option><option value="Tarjeta">Tarjeta</option>'+(split?'<option value="Mixto">Efectivo + transferencia</option>':'')+'<option value="Otro">Otro</option></select></label></div>'+
      '<div class="col-12 col-md-5" hidden data-other-method><label class="form-label d-block">Otro medio<input class="form-control" maxlength="40" name="customPayment"></label></div>'+
      '<div class="col-12" hidden data-split><div class="row g-2"><label class="col-sm-6">Efectivo (Gs.)<input class="form-control" inputmode="numeric" name="cashPart" placeholder="40.000"></label><label class="col-sm-6">Transferencia (Gs.)<input class="form-control" name="bankPart" readonly></label></div></div>'+
      '<strong class="col-12" data-sale-total role="status"></strong>';
  }
  function saleBreakdown(form){
    const field=k=>form.elements.namedItem(k);
    let total=Number(form.dataset.quoteTotal);
    if(!form.dataset.quoteId){
      total=-Number(field('discount')?.value||0);
      for(const row of form.querySelectorAll('.erp-sale-item')){
        const selected=!!row.querySelector('[name=productId]').value,price=Number(row.querySelector('[name=unitPrice]').value);
        if(selected)total+=Number(row.querySelector('[name=quantity]').value)*price;
        const name=row.querySelector('[data-ms-sale-name]'),select=row.querySelector('[name=productId]');
        if(name){name.textContent=selected?select.selectedOptions?.[0]?.textContent||'':'';name.title=name.textContent;}
        const lineTotal=row.querySelector('[data-ms-sale-line-total]');if(lineTotal)lineTotal.textContent=selected?money(Number(row.querySelector('[name=quantity]').value)*price):'—';
        if(form.querySelector('[data-ms-sale-picker]'))row.hidden=!selected;
        const editor=row.querySelector('[data-ms-sale-price-input]'),priceButton=row.querySelector('[data-ms-sale-price-toggle]');
        if(!selected&&editor&&priceButton){editor.hidden=true;priceButton.hidden=false;priceButton.setAttribute('aria-expanded','false');delete editor.dataset.originalPrice;}
        const display=row.querySelector('[data-ms-sale-price]');if(display)display.textContent=selected?money(price):'—';if(priceButton)priceButton.disabled=!selected||form.dataset.submitting==='true';
        if(row.querySelectorAll)row.querySelectorAll('[data-ms-sale-adjust]').forEach(button=>{button.disabled=!selected||form.dataset.submitting==='true';});
      }
    }
    const counter=form.querySelector('[data-ms-sale-item-count]');
    if(counter&&!form.dataset.quoteId){const count=[...form.querySelectorAll('.erp-sale-item')].filter(row=>row.querySelector('[name=productId]').value).length;counter.textContent=count?count+' '+(count===1?'producto':'productos'):'';const empty=form.querySelector('[data-ms-sale-empty]');if(empty)empty.hidden=count>0;const sheetHead=form.querySelector('[data-ms-sale-sheet-head]');if(sheetHead)sheetHead.hidden=!count;const sheet=form.querySelector('.ms-sale-sheet');if(sheet)sheet.hidden=!count;form.querySelectorAll('.ms-sale-submit,.ms-sale-quote').forEach(button=>{button.disabled=!count||form.dataset.submitting==='true';});}
    const method=field('paymentMethod').value,mixed=method==='Mixto',other=method==='Otro';
    form.querySelector('[data-split]').hidden=!mixed;
    form.querySelector('[data-other-method]').hidden=!other;
    const raw=field('cashPart').value.trim(),cash=/^(?:[0-9]+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(raw)?Number(raw.replace(/\./g,'')):0;
    const ok=Number.isSafeInteger(total)&&Number.isSafeInteger(cash)&&cash>0&&cash<total;
    field('bankPart').value=ok?(total-cash).toLocaleString('es-PY'):'';
    form.querySelector('[data-sale-total]').textContent='Total · '+money(total)+(mixed&&!ok?' · Ingresá un efectivo mayor que cero y menor al total.':'');
    if(mixed&&!ok)return null;
    if(other&&(!field('customPayment').value.trim()||field('customPayment').value.trim().toLowerCase()==='mixto'))return null;
    return mixed?{paymentMethod:method,cashAmount:cash,transferAmount:total-cash}:{paymentMethod:other?field('customPayment').value.trim():method};
  }
  function refreshSale(e){
    const form=e.target.closest?.('form[data-erp-form="sales"]');
    if(form)queueMicrotask(()=>{if(form.isConnected)saleBreakdown(form);});
  }
  function quoteCards(sales){
    const quotes=sales.filter(s=>s.status==='draft'&&s.sale_number.startsWith('PRE-'));
    if(!quotes.length)return '';
    return '<article class="panel settings-card mt-3"><h3>Presupuestos pendientes</h3><p data-ms-erp-label>Sin cobro ni reserva de stock. Confirmá la aprobación del cliente antes de vender.</p>'+quotes.map(q=>
      '<details class="border rounded p-3 mt-2"><summary style="overflow-wrap:anywhere;cursor:pointer">'+esc(q.sale_number)+' · '+esc(q.customer_name||'Consumidor final')+' · '+money(q.total)+'</summary>'+
      '<ul class="mt-2">'+(q.items||[]).map(i=>'<li>'+esc(i.description)+' × '+esc(i.quantity)+' · '+money(i.line_total)+'</li>').join('')+'</ul>'+
      (Number(q.discount)>0?'<p>Descuento · '+money(q.discount)+'</p>':'')+
      (allowed('sales.create')?'<form data-erp-form="sales" class="row g-2" data-quote-id="'+esc(q.id)+'" data-quote-total="'+esc(q.total)+'">'+salePaymentFields()+'<div class="col-12"><button class="btn btn-bakery" type="submit">Convertir en venta</button></div></form>':'')+'</details>').join('')+'</article>';
  }
  function commissionPanel(){
    if(user()?.role!=='admin'||user()?.isPlatformAdmin)return '';
    const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit'}).format(new Date());
    return '<details class="panel settings-card mt-3"><summary style="cursor:pointer">Comisiones por vendedor</summary><p class="small mt-2" data-ms-erp-label>Ventas de esta sucursal después de descuentos. El porcentaje se configura en Productos. Este informe no registra pagos.</p><form class="d-flex flex-wrap align-items-end gap-2" data-erp-form="commission-report"><label>Mes<input type="month" required class="form-control" name="period" value="'+month+'"></label><button type="submit" class="btn btn-bakery">Consultar</button></form><div class="mt-2" data-commission-result role="status"></div></details>';
  }
  function saleHistoryCard(s,thermalEnabled=false){
    const date=new Date(s.created_at),stamp=Number.isFinite(date.getTime())?new Intl.DateTimeFormat('es-PY',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'short'}).format(date):'—';
    const number=String(s.sale_number||'—'),source=number.startsWith('WEBVTA-')?'Venta web':number.startsWith('PEDVTA-')?'Pedido':'Venta';
    const state={completed:'Registrada',cancelled:'Anulada'}[s.status]||'Pendiente',tone=s.status==='completed'?'good':s.status==='cancelled'?'bad':'neutral';
    const customer=String(s.customer_name||'').trim()||'Consumidor final';
    const payment=s.cash_amount!=null?'Mixto':String(s.payment_method||'—');
    const orderSale=s.order_income_managed===true||/^(?:WEBVTA|PEDVTA)-/.test(number);
    const canReverse=s.status==='completed'&&orderSale&&s.order_reversible===true&&allowed('sales.cancel')&&allowed('delivery.manage')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin;
    const actions=(canReverse?'<button type="button" class="btn btn-sm btn-outline-danger" data-reverse-paid-order="'+esc(s.id)+'" data-reverse-module="sales" data-reverse-total="'+esc(s.total)+'" data-reverse-method="'+esc(s.payment_method)+'">Revertir pedido</button>':'')+(s.status==='completed'&&allowed('sales.cancel')&&!orderSale?'<button type="button" class="btn btn-sm btn-outline-danger" data-erp-cancel-sale="'+esc(s.id)+'">Anular</button>':'')+(s.status==='completed'&&thermalEnabled?'<button type="button" class="btn btn-sm btn-outline-bakery" data-ms-print-sale="'+esc(s.id)+'"><i class="bi bi-printer" aria-hidden="true"></i> Imprimir</button>':'')+(s.payment_method==='Transferencia'&&/^(?:WEBVTA|PEDVTA)-/.test(number)?'<button type="button" class="btn btn-sm btn-outline-primary" data-order-proof="'+esc(s.id)+'" data-proof-module="sales">Comprobantes</button>':'');
    const items=(Array.isArray(s.items)?s.items:[]).map(i=>'<li><span>'+esc(i.quantity)+' × '+esc(i.description)+'</span><strong>'+money(i.line_total??Number(i.quantity)*Number(i.unit_price))+'</strong></li>').join('');
    return '<details class="ms-sale-history-card" data-sale-history-card><summary><div class="ms-history-identity"><strong>'+esc(customer)+'</strong><small>'+esc(stamp)+' · '+esc(source)+'</small><span class="ms-history-payment">'+esc(payment)+'</span></div><div class="ms-history-total"><strong>'+money(s.total)+'</strong><span class="ms-history-state is-'+tone+'">'+state+'</span></div><i class="bi bi-chevron-down ms-history-chevron" aria-hidden="true"></i></summary><div class="ms-sale-history-body"><small class="ms-history-reference">N.º '+esc(number)+'</small>'+(items?'<ul class="ms-history-items">'+items+'</ul>':'')+(Number(s.discount)>0?'<p>Descuento: '+money(s.discount)+'</p>':'')+(s.cash_amount!=null?'<p>Efectivo '+money(s.cash_amount)+' · Transferencia '+money(Number(s.total)-Number(s.cash_amount))+'</p>':'')+(s.status==='completed'&&orderSale&&allowed('sales.cancel')&&!canReverse?'<p class="small text-muted mb-2">Pedido cobrado · requiere reversión del pedido.</p>':'')+(actions?'<div class="ms-history-actions">'+actions+'</div>':'')+'</div></details>';
  }
  function renderSales(data){
    const rows=(data.sales||[]).filter(s=>s.status!=='draft').map(s=>saleHistoryCard(s,data.thermalPrinting?.enabled===true)).join('');
    const canSell=allowed('sales.create');
    const customer='<div class="ms-sale-consumer col-12"><label class="form-label" for="msSaleConsumer">Cliente (opcional)</label><input id="msSaleConsumer" class="form-control" type="text" name="consumerName" maxlength="120" autocomplete="off" placeholder="Consumidor final"></div>';
    const options='<details class="ms-sale-options col-12"><summary><i class="bi bi-sliders" aria-hidden="true"></i> Más opciones</summary><div class="row g-2 mt-2"><div class="col-12 col-md-6"><label class="form-label">Cliente con ficha</label><select class="form-select" name="customerId">'+customerOptions()+'</select></div>'+(allowed('sales.discount')?formField('Descuento total (Gs.)','discount','number','0','min="0" step="1"'):'')+'</div></details>';
    return (canSell?'<article class="panel settings-card ms-sales-panel"><h3 class="ms-sales-title"><i class="bi bi-cart-check" aria-hidden="true"></i> Nueva venta</h3><div class="alert alert-warning" data-pending-sales hidden role="status"></div><div class="alert alert-warning" data-online-sale-pending hidden role="status"></div><form data-erp-form="sales" class="ms-sale-form row g-2">'+manualSalePicker()+scannerPanel(data)+'<div class="col-12 ms-sale-items"><div class="ms-sale-items-heading"><strong>Venta actual</strong><span data-ms-sale-item-count aria-live="polite"></span></div><div class="ms-sale-sheet" role="region" aria-label="Planilla de venta" hidden><div class="ms-sale-sheet-head" data-ms-sale-sheet-head hidden><span>Cant.</span><span>Descripción</span><span>Precio</span><span>Total</span></div><div id="erpSaleItems">'+saleItemRow()+'</div></div><p class="small text-muted mb-0" data-ms-sale-empty>Sin productos agregados.</p></div>'+customer+'<div class="col-12" data-loyalty-sale-slot '+(window.MattsystemLoyalty?.canLinkSale?.()?'':'hidden')+'>'+(window.MattsystemLoyalty?.saleField?.()||'')+'</div>'+options+'<div class="col-12 ms-sale-payment"><div class="row g-2">'+salePaymentFields()+'</div><button class="btn btn-bakery ms-sale-submit" type="submit"><i class="bi bi-check-circle" aria-hidden="true"></i> Registrar venta</button>'+(canRead('sales')?'<button class="btn btn-link ms-sale-quote" type="submit" data-save-quote>Guardar presupuesto</button>':'')+'</div></form></article>':'')+(canRead('sales')?quoteCards(data.sales||[])+commissionPanel()+'<article class="panel settings-card mt-3 ms-sales-history"><h3>Historial de ventas</h3>'+'<div class="ms-history-list">'+(rows||'<p class="small text-muted mb-0">Todavía no hay ventas registradas.</p>')+'</div>'+'</article>':'<p class="text-muted" data-ms-erp-label>Tu cuenta puede registrar ventas, pero no tiene permiso para consultar el historial.</p>');

  }
  function renderInventory(data){
    const canManage=allowed('inventory.manage');
    const products=(Array.isArray(data.products)?data.products:[]).filter(p=>p.active!==false);
    const stockState=p=>p.stock_mode==='unlimited'?'unlimited':Number(p.stock||0)<=0?'out':Number(p.min_stock||0)>0&&Number(p.stock)<=Number(p.min_stock)?'low':'ok';
    const priority={out:0,low:1,ok:2,unlimited:3};products.sort((a,b)=>priority[stockState(a)]-priority[stockState(b)]||String(a.name).localeCompare(String(b.name),'es'));
    const low=products.filter(p=>stockState(p)==='low').length,out=products.filter(p=>stockState(p)==='out').length;
    const quantity=n=>Number(n||0).toLocaleString('es-PY',{maximumFractionDigits:4});
    const list=products.map(p=>'<div class="ms-inventory-item" data-stock-state="'+stockState(p)+'" data-stock-product="'+esc(p.id)+'"><div><strong>'+esc(p.name)+'</strong><small class="text-muted">'+esc(p.sku||'')+(p.sku?' · ':'')+esc(p.unit||'unidad')+(p.stock_mode!=='unlimited'&&Number(p.min_stock)>0?' · Mínimo '+quantity(p.min_stock):'')+'</small></div><div class="ms-stock-value">'+(stockState(p)==='unlimited'?'—':quantity(p.stock))+'<span class="ms-stock-badge">'+(stockState(p)==='unlimited'?'Sin límite':stockState(p)==='out'?'Sin stock':stockState(p)==='low'?'Stock bajo':'En stock')+'</span></div></div>').join('');
    const summary='<article class="panel settings-card mb-3" id="msInventoryProducts"><div class="d-flex flex-wrap align-items-center justify-content-between gap-2"><h3 class="mb-0">Existencias por sucursal</h3><button class="btn btn-outline-bakery btn-sm" type="button" data-erp-refresh-inventory>Actualizar</button></div><p class="text-muted small mb-2">Cantidades reales según los movimientos registrados. Disponibilidad comercial no equivale a existencias.</p><div class="ms-inventory-summary"><div><small>Productos</small><strong>'+products.length+'</strong></div><div><small>Sin stock</small><strong>'+out+'</strong></div><div><small>Stock bajo</small><strong>'+low+'</strong></div></div>'+(products.length?'<label class="form-label" for="msInventorySearch">Buscar producto</label><input class="form-control" type="search" id="msInventorySearch" placeholder="Nombre o código"><label class="form-label mt-2" for="msInventoryStockFilter">Estado de stock</label><select class="form-select mb-2" id="msInventoryStockFilter"><option value="all">Todos</option><option value="attention">Sin stock o bajo</option><option value="out">Sin stock</option><option value="low">Stock bajo</option><option value="unlimited">Sin límite</option></select><div class="ms-inventory-list">'+list+'</div><p id="msInventoryNoMatches" class="text-muted small mt-2" hidden>No se encontraron productos.</p>':'<p class="text-muted">Todavía no hay productos registrados en inventario.</p>')+(canModule('products')&&allowed('products.manage')&&user()?.isPlatformAdmin!==true?'<button class="btn btn-outline-bakery btn-sm mt-3" type="button" data-erp-open-availability><i class="bi bi-plus-circle"></i> Agregar producto en Disponibilidad</button>':'')+'</article>';
    const rows=(data.movements||[]).map(m=>'<tr><td>'+new Date(m.created_at).toLocaleString('es-PY')+'</td><td>' +esc(m.product_name)+'</td><td>'+esc(({entry:'Entrada',exit:'Salida',waste:'Pérdida de inventario',adjustment:'Ajuste',sale:'Venta',purchase:'Compra',production:'Producción',transfer:'Transferencia'})[m.movement_type]||m.movement_type)+'</td><td>'+Number(m.quantity)+'</td><td>'+money(m.unit_cost)+'</td><td>'+esc(m.reference||'—')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Registrar movimiento de stock</h3><form data-erp-form="inventory" class="row g-3"><div class="col-md-4"><label class="form-label">Producto</label><select class="form-select" name="productId" required '+(!products.length?'disabled':'')+'>'+productOptions('',products)+'</select></div><div class="col-md-4"><label class="form-label">Tipo</label><select class="form-select" name="movementType"><option value="entry">Entrada</option><option value="exit">Salida</option><option value="waste">Pérdida de inventario</option><option value="adjustment">Ajuste (nuevo stock)</option></select></div>'+formField('Cantidad','quantity','number','1','min="0.01" step="0.01" required')+formField('Costo unitario','unitCost','number','0','min="0" step="1"')+formField('Referencia','reference')+'<div class="col-12"><button class="btn btn-bakery" type="submit" '+(!products.length?'disabled':'')+'>Guardar movimiento</button></div></form></article>':'';
    return summary+form+'<article class="panel settings-card mt-3"><h3>Historial de inventario</h3>'+table(['FECHA','PRODUCTO','TIPO','CANTIDAD','COSTO','REFERENCIA'],rows,null,'inventory')+'</article>';
  }
  function renderContacts(module,data){
    const isCustomer=module==='customers',title=isCustomer?'cliente':'proveedor',manageKey=isCustomer?'customers.manage':'suppliers.manage',canManage=allowed(manageKey);
    const rows=(data[isCustomer?'customers':'suppliers']||[]).map(x=>'<tr><td>'+esc(isCustomer?[x.name,x.last_name].filter(Boolean).join(' '):x.name)+'</td><td>'+esc(x.document||x.ruc||'—')+'</td><td>'+esc(x.phone||'—')+'</td><td>'+esc(x.email||'—')+'</td><td>'+esc(x.active?'Activo':'Inactivo')+'</td><td>'+(canManage?'<button class="btn btn-sm btn-outline-danger" data-erp-delete="'+module+'" data-id="'+esc(x.id)+'">Desactivar</button>':'—')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Registrar '+title+'</h3><form data-erp-form="'+module+'" class="row g-3">'+formField('Nombre *','name','text','','required maxlength="120"')+(isCustomer?formField('Apellido','lastName','text','','maxlength="100"'):'')+formField(isCustomer?'Documento':'RUC',isCustomer?'document':'ruc')+formField('Teléfono','phone')+formField('Correo','email','email')+formField('Dirección','address')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Guardar '+title+'</button></div></form></article>':'';
    return form+'<article class="panel settings-card mt-3"><h3>Listado de '+(isCustomer?'clientes':'proveedores')+'</h3>'+table(['NOMBRE',isCustomer?'DOCUMENTO':'RUC','TELÉFONO','CORREO','ESTADO','ACCIÓN'],rows,null,'contacts')+'</article>';
  }
  function renderPurchases(data){
    const canManage=allowed('purchases.create');
    const rows=(data.purchases||[]).map(p=>'<tr><td>'+esc(p.document_number||p.id)+'</td><td>'+new Date(p.created_at).toLocaleDateString('es-PY')+'</td><td>'+esc(p.supplier_name||'—')+'</td><td>'+money(p.total)+'</td><td>'+esc(p.status)+'</td><td>'+(p.status==='received'&&canManage?'<button class="btn btn-sm btn-outline-danger" data-erp-cancel-purchase="'+esc(p.id)+'">Anular</button>':'—')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Registrar compra recibida</h3><form data-erp-form="purchases" class="row g-3"><div class="col-md-4"><label class="form-label">Proveedor</label><select class="form-select" name="supplierId">'+supplierOptions()+'</select></div><div class="col-12"><div id="erpPurchaseItems">'+purchaseItemRow()+'</div><button class="btn btn-sm btn-outline-bakery" type="button" data-erp-add-row="purchase"><i class="bi bi-plus-circle"></i> Agregar otro producto</button></div>'+formField('N.º documento','documentNumber')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Registrar compra y sumar stock</button></div></form></article>':'';
    return form+'<article class="panel settings-card mt-3"><h3>Historial de compras</h3>'+table(['DOCUMENTO','FECHA','PROVEEDOR','TOTAL','ESTADO','ACCIÓN'],rows,null,'purchases')+'</article>';
  }
  function renderRecipes(data){
    const canManage=allowed('recipes.manage');
    const rows=(data.recipes||[]).map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.product_name||'—')+'</td><td>'+Number(r.yield_quantity)+'</td><td>'+((r.ingredients||[]).map(i=>esc(i.product_name)+' × '+Number(i.quantity)+' '+esc(i.unit)).join('<br>'))+'</td><td>'+esc(r.active?'Activa':'Inactiva')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Crear receta</h3><form data-erp-form="recipes" class="row g-3">'+formField('Nombre *','name','text','','required maxlength="120"')+'<div class="col-md-4"><label class="form-label">Producto elaborado</label><select class="form-select" name="productId">'+productOptions()+'</select></div>'+formField('Rendimiento por receta','yieldQuantity','number','1','min="0.01" step="0.01" required')+'<div class="col-12"><strong>Ingredientes</strong><div id="erpRecipeIngredients">'+recipeIngredientRow()+'</div><button class="btn btn-sm btn-outline-bakery" type="button" data-erp-add-row="recipe"><i class="bi bi-plus-circle"></i> Agregar ingrediente</button></div>'+formField('Instrucciones','instructions','text','','maxlength="3000"')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Guardar receta</button></div></form></article>':'';
    return form+'<article class="panel settings-card mt-3"><h3>Recetas registradas</h3>'+table(['RECETA','PRODUCTO','RENDIMIENTO','INGREDIENTES','ESTADO'],rows)+'</article>';
  }
  function renderProduction(data){
    const canManage=allowed('production.manage');
    const bakery=user()?.businessConfig?.industry==='panaderias';
    const plan=b=>bakery&&/^\[Turno (\d{4}-\d\d-\d\d) (Mañana|Tarde|Noche)\]/.exec(b.notes||'');
    const batches=[...(data.batches||[])];
    if(bakery)batches.sort((a,b)=>{
      const key=x=>(plan(x)?.[1]||'z')+['Mañana','Tarde','Noche'].indexOf(plan(x)?.[2]);
      return key(a).localeCompare(key(b));
    });
    const shiftFields=bakery?'<label class="col-md-4">Día de producción<input type="date" class="form-control" name="planDate" required></label><label class="col-md-4">Turno<select class="form-select" name="shift"><option>Mañana</option><option>Tarde</option><option>Noche</option></select></label>':'';
    const rows=batches.map(b=>'<tr><td>'+(plan(b)?plan(b)[1].split('-').reverse().join('/')+' · '+plan(b)[2]:new Date(b.created_at).toLocaleDateString('es-PY'))+'</td><td>'+esc(b.recipe_name||b.product_name||'Producción')+'</td><td>'+Number(b.planned_quantity)+'</td><td>'+esc(b.status)+'</td><td>'+(canManage?(b.status==='planned'?'<button class="btn btn-sm btn-outline-primary" data-erp-production="'+esc(b.id)+'" data-status="in_progress">Iniciar</button> <button class="btn btn-sm btn-outline-danger" data-erp-production="'+esc(b.id)+'" data-status="cancelled">Cancelar</button>':(b.status==='in_progress'?'<button class="btn btn-sm btn-outline-success" data-erp-production="'+esc(b.id)+'" data-action="complete">Completar</button> <button class="btn btn-sm btn-outline-danger" data-erp-production="'+esc(b.id)+'" data-status="cancelled">Cancelar</button>':'—')):'—')+'</td></tr>');
    const form=canManage?'<article class="panel settings-card"><h3>Planificar producción</h3><form data-erp-form="production" class="row g-3">'+shiftFields+' <div class="col-md-4"><label class="form-label">Receta</label><select class="form-select" name="recipeId"><option value="">Sin receta</option>'+(data.recipes||[]).map(r=>'<option value="'+esc(r.id)+'">'+esc(r.name)+'</option>').join('')+'</select></div><div class="col-md-4"><label class="form-label">Producto de salida</label><select class="form-select" name="productId">'+productOptions()+'</select></div>'+formField('Cantidad planificada','plannedQuantity','number','1','min="0.01" step="0.01" required')+formField('Observación','notes')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Crear lote</button></div></form><small class="text-muted">Al completar un lote se descuentan los ingredientes, se suma el producto elaborado y se actualiza su costo promedio.</small></article>':'';
    return form+'<article class="panel settings-card mt-3"><h3>Lotes de producción</h3>'+table(['FECHA','RECETA / PRODUCTO','PLANIFICADO','ESTADO','ACCIÓN'],rows)+'</article>';
  }
  // One branch-scoped clock for Inicio, Ventas, Pedidos and Caja.
  let shiftClock=null,shiftRev=0,shiftTick,shiftDialog,shiftBusy=false;
  function shiftMoney(raw){
    const s=String(raw??'').trim();
    if(!/^(?:[0-9]{1,12}|[1-9][0-9]{0,2}(?:\.[0-9]{3}){1,3})$/.test(s))return NaN;
    return Number(s.replace(/\./g,''));
  }
  function shiftTime(seconds){
    const n=Math.max(0,Math.ceil(seconds));
    return [Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
  }
  function shiftDay(dt){
    return new Date(dt).toLocaleDateString('es-PY',{timeZone:'America/Asuncion'});
  }
  function shiftAvailable(){
    return !!user()&&!user().isPlatformAdmin&&!user().is_platform_admin&&activeBranchId&&activeBranchId!=='all'&&canModule('cash')&&(allowed('cash.open')||allowed('cash.close'));
  }
  function clearShift(){
    shiftRev++;shiftClock=null;clearInterval(shiftTick);shiftDialog?.close();
    document.querySelectorAll('[data-shift-bar]').forEach(x=>x.remove());
  }
  function showShift(){
    const state=shiftClock;
    if(!state||state.scope!==erpScope()||state.branchId!==activeBranchId||!shiftAvailable())return;
    const home=$('#page-dashboard>.page-heading'),erp=$('#erpContent');
    if(home&&!$('#page-dashboard [data-shift-bar]'))home.insertAdjacentHTML('afterend','<div data-shift-bar></div>');
    if(erp&&['cash','sales','delivery'].includes(currentModule)&&!directKitchenPage&&!directDispatchPage&&!erp.querySelector('[data-shift-bar]'))erp.insertAdjacentHTML('afterbegin','<div data-shift-bar></div>');
    const open=state.open;
    const btn=(key,title,style)=>'<button type="button" data-shift-action="'+key+'" class="btn '+style+'" style="min-height:44px;flex:1 1 auto">'+title+'</button>';
    const actions=!state.canOperate?'':open?(allowed('cash.close')?btn('timer','Temporizador','btn-outline-bakery')+btn('close','Cerrar caja','btn-danger'):''):allowed('cash.open')?btn('open','Abrir caja','btn-bakery'):'';
    const pending=state.pending.map(s=>'<div class="d-flex gap-2 flex-wrap align-items-center w-100 small mt-2"><span class="me-auto">Arqueo pendiente · '+esc(shiftDay(s.opened_at))+'</span>'+(state.canOperate&&allowed('cash.close')?btn('count','Contar efectivo','btn-outline-bakery').replace('data-shift-action','data-session="'+esc(s.id)+'" data-shift-action'):'')+'</div>').join('');
    const markup='<section class="panel settings-card my-3 d-flex flex-wrap gap-2 align-items-center" style="padding:14px;min-width:0;overflow-wrap:anywhere"><div class="me-auto" style="min-width:0;flex:1 1 175px"><small class="d-block text-muted">'+esc(state.branchName)+'</small><strong><i class="bi bi-cash-stack" aria-hidden="true"></i> '+(open?'Caja abierta':'Caja cerrada')+'</strong><div class="small" data-shift-time style="font-variant-numeric:tabular-nums"></div><div data-shift-notice role="status" class="small fw-bold"></div></div><div class="d-flex gap-2 flex-wrap" style="max-width:100%">'+actions+'</div>'+pending+'</section>';
    document.querySelectorAll('[data-shift-bar]').forEach(el=>el.innerHTML=markup);
    tickShift();
  }
  function tickShift(){
    const state=shiftClock;if(!state?.open||document.hidden)return;
    if(state.scope!==erpScope()||state.branchId!==activeBranchId){clearShift();return;}
    const now=state.serverNow+(performance.now()-state.at),open=state.open;
    const left=open.due_at?(Date.parse(open.due_at)-now)/1000:null;
    const auto=open.mode==='auto',elapsed=(now-Date.parse(open.opened_at))/1000;
    const label=left===null?'Tiempo abierto · '+shiftTime(elapsed):(auto?'Cierre en ':'Aviso en ')+shiftTime(left);
    const notice=left!==null&&left<=0?(auto?'Verificando cierre…':'Terminó el turno. Cerrá la caja.'):(shiftDay(open.opened_at)!==shiftDay(now)?'Jornada anterior pendiente':left!==null&&left<=600?'Quedan 10 minutos o menos.':'');
    document.querySelectorAll('[data-shift-time]').forEach(el=>el.textContent=label);
    document.querySelectorAll('[data-shift-notice]').forEach(el=>{if(el.textContent!==notice)el.textContent=notice;});
    if(left!==null&&left<=0&&auto&&!shiftBusy&&performance.now()>=state.retry){
      state.retry=performance.now()+15000;
      void refreshShift();
    }
  }
  async function refreshShift(data){
    if(!shiftAvailable()){clearShift();return;}
    const scope=erpScope(),branch=activeBranchId,rev=++shiftRev;
    try{
      const result=data||await api('cash','GET',undefined,'clock=1');
      if(scope!==erpScope()||rev!==shiftRev||branch!==activeBranchId||result?.branchId!==branch||!Array.isArray(result.sessions))return;
      const previous=shiftClock?.open;
      shiftClock={...result,scope,at:performance.now(),retry:performance.now()+3000,open:result.sessions.find(s=>s.status==='open'),pending:result.sessions.filter(s=>s.status==='closed'&&s.executed_at&&!s.counted_at)};
      clearInterval(shiftTick);showShift();
      if(shiftClock.open)shiftTick=setInterval(tickShift,1000);
      if(!data&&previous&&previous.id!==shiftClock.open?.id&&currentModule==='cash'&&$('#erpContent')?.closest('.page-view.active')&&$('#erpContent [data-shift-bar]')&&!shiftBusy){delete cache.cash;void loadModule('cash');}
    }catch{
      if(rev===shiftRev)document.querySelectorAll('[data-shift-notice]').forEach(el=>el.textContent='No se pudo verificar la caja. Revisá la conexión.');
    }
  }
  function editShift(button){
    const state=shiftClock,action=button.dataset.shiftAction;
    if(!state||!state.canOperate||state.scope!==erpScope()||state.branchId!==activeBranchId||shiftBusy)return;
    const sid=button.dataset.session||state.open?.id;
    const timer=action==='timer'||action==='open',title={open:'Abrir caja',timer:'Programar turno',close:'Cerrar caja',count:'Registrar arqueo'}[action];
    const d=document.createElement('dialog');shiftDialog?.close();shiftDialog=d;
    d.className='panel settings-card';d.style.cssText='width:min(92vw,420px);max-height:88dvh;overflow:auto;margin:auto;padding:20px;border-radius:18px;color:inherit;position:fixed;';
    d.innerHTML='<form class="d-grid gap-3"><div><small>'+esc(state.branchName)+'</small><h3 class="mb-0">'+title+'</h3></div>'+
      (action==='timer'?'':'<label>'+(action==='open'?'Fondo inicial':'Efectivo contado')+' (Gs.)<input name="amount" class="form-control" inputmode="numeric" autocomplete="off" placeholder="Ej. 120.000" required maxlength="15"></label>')+
      (timer?'<label>Al finalizar el turno<select name="mode" class="form-select"><option value="manual">Solo cierre manual</option><option value="alert">Avisarme y cerrar manualmente</option>'+(allowed('cash.close')?'<option value="auto">Cerrar automáticamente</option>':'')+'</select></label><div data-duration><div class="row g-2"><label class="col-6">Horas<input name="hours" type="number" class="form-control" min="0" max="24" value="8" required></label><label class="col-6">Minutos<input name="minutes" type="number" class="form-control" min="0" max="59" value="0" required></label></div><small data-hint></small></div>':'<small>Ingresá el efectivo real, sin transferencias. Una vez guardado no se puede modificar desde este formulario.</small>')+
      '<div role="alert" class="text-danger small"></div><div class="d-flex gap-2 flex-wrap"><button type="button" class="btn btn-outline-secondary" data-cancel>Cancelar</button><button type="submit" class="btn btn-bakery flex-grow-1">'+(action==='timer'?'Guardar turno':title)+'</button></div></form>';
    document.body.append(d);const form=d.querySelector('form'),f=form.elements,submit=form.querySelector('[type=submit]');
    if(timer){
      f.mode.value=action==='timer'?(state.open?.mode==='manual'||!state.open?.mode?'alert':state.open.mode):'manual';
      const sync=()=>{
        const manual=f.mode.value==='manual';
        form.querySelector('[data-duration]').hidden=manual;f.hours.disabled=f.minutes.disabled=manual;
        form.querySelector('[data-hint]').textContent='Desde ahora. '+(f.mode.value==='auto'?'Se cerrará con el saldo esperado y quedará pendiente contar el efectivo. Podés cerrar antes.':'Aviso en pantalla al vencer. La caja seguirá abierta.');
      };
      f.mode.onchange=sync;sync();
    }
    d.onclose=()=>{d.remove();if(shiftDialog===d)shiftDialog=null;};
    d.querySelector('[data-cancel]').onclick=()=>d.close();
    form.onsubmit=async event=>{
      event.preventDefault();if(shiftBusy)return;
      const err=form.querySelector('[role=alert]'),amount=f.amount?shiftMoney(f.amount.value):0,mode=f.mode?.value||'manual',minutes=mode==='manual'?0:Number(f.hours.value)*60+Number(f.minutes.value);
      if(!Number.isSafeInteger(amount)){err.textContent='Ingresá un importe en guaraníes sin decimales.';return;}
      if(mode!=='manual'&&(!Number.isInteger(minutes)||minutes<1||minutes>1440)){err.textContent='Elegí entre 1 minuto y 24 horas.';return;}
      if(state.scope!==erpScope()||state.branchId!==activeBranchId||(action!=='count'&&sid!==shiftClock?.open?.id)){d.close();void refreshShift();return;}
      shiftBusy=true;submit.disabled=true;
      try{
        const result=await api('cash','POST',{action,sessionId:sid,mode,minutes,openingAmount:amount,closingAmount:amount});
        d.close();delete cache.cash;
        if(state.scope!==erpScope()||state.branchId!==activeBranchId)return;
        if(currentModule==='cash'&&$('#erpContent')?.closest('.page-view.active'))await loadModule('cash');else await refreshShift();
        if(!timer&&result.session)window.alert('Efectivo contado '+money(amount)+' · Diferencia '+money(result.session.difference));
      }catch(e){err.textContent=e.message||'Verificá la caja antes de volver a intentar.';}
      finally{submit.disabled=false;shiftBusy=false;}
    };
    d.showModal();
  }
  document.addEventListener('click',e=>{const button=e.target.closest?.('[data-shift-action]');if(button)editShift(button);});
  window.addEventListener('panaderia:logout',clearShift);
  window.addEventListener('panaderia:branch-changed',()=>{clearShift();void refreshShift();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&shiftAvailable())void refreshShift();});
  function renderCash(data){
    const open=(data.sessions||[]).find(s=>s.status==='open');
    const openingDay=open?.opened_at?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(open.opened_at)):'';
    const stale=!!open&&!!data.accountingDate&&openingDay!==data.accountingDate;
    const reviewed=(data.sessions||[]).filter(s=>s.status==='closed'),differences=reviewed.filter(s=>s.difference!=null&&Number(s.difference)!==0).length,pending=reviewed.filter(s=>s.closing_amount==null&&s.executed_at).length;
    const sessions=(data.sessions||[]).map(s=>'<tr><td>'+new Date(s.opened_at).toLocaleString('es-PY',{timeZone:'America/Asuncion'})+'</td><td>'+money(s.opening_amount)+'</td><td>'+esc(s.status==='open'?'Abierta':s.executed_at&&s.closing_amount==null?'Arqueo pendiente':s.source==='timer'?'Automática':'Cerrada')+'</td><td>'+(s.expected_amount==null?'—':money(s.expected_amount))+'</td><td>'+(s.closing_amount==null?'—':money(s.closing_amount))+'</td><td>'+(s.difference==null?'—':Number(s.difference)===0?money(s.difference):'<strong class="text-danger">'+money(s.difference)+'</strong>')+'</td><td>'+(s.status==='closed'?esc(s.counted_by_name||s.closed_by_name||'Sin responsable registrado')+'<br><small>'+esc(s.closed_at?new Date(s.closed_at).toLocaleString('es-PY',{timeZone:'America/Asuncion'}):'—')+'</small>':'—')+'</td></tr>');
    const movements=(data.movements||[]).map(m=>'<tr><td>'+new Date(m.created_at).toLocaleString('es-PY')+'</td><td>'+esc(m.movement_type)+'</td><td>'+esc(m.description)+'</td><td>'+esc(m.category)+'</td><td>'+money(m.amount)+'</td></tr>');
    const expenses=(data.expenses||[]).map(e=>'<tr><td>'+esc(String(e.paid_at||e.created_at||'').slice(0,10))+'</td><td>'+esc(e.description)+'</td><td>'+esc(e.category)+'</td><td>'+esc(e.payment_method||'—')+'</td><td>'+esc(e.cash_mode==='current'?'Caja del registro':e.cash_mode==='historical'?'Histórico sin caja':e.cash_mode==='none'?'Sin salida de efectivo':'Registro anterior')+'</td><td>'+money(e.amount)+'</td></tr>');
    const expenseHistory='<article class="panel settings-card mt-3"><h3>Gastos de esta sucursal</h3><p class="small text-muted">Incluye todos los medios de pago. Informes usa la fecha contable; el efectivo histórico no modifica ninguna caja. Se muestran los últimos 1.000 gastos registrados.</p>'+table(['FECHA CONTABLE','CONCEPTO','CATEGORÍA','PAGO','EFECTIVO','IMPORTE'],expenses,null,'expenses')+'</article>';
    const policy=data.canConfigureOpening?'<article class="panel settings-card"><h3>Apertura de caja para pedidos</h3><form data-erp-form="cash-opening-policy" class="row g-3"><div class="col-md-8"><label class="form-label">Modo de apertura</label><select class="form-select" name="automatic"><option value="true" '+(data.cashAutoOpen?'selected':'')+'>Automática al primer movimiento de efectivo</option><option value="false" '+(!data.cashAutoOpen?'selected':'')+'>Manual obligatoria</option></select><p class="small text-muted">Los pedidos y las transferencias no abren caja de efectivo. Una caja pendiente de un día anterior debe cerrarse antes de nuevos cobros.</p></div><div class="col-12"><button class="btn btn-bakery" type="submit">Guardar configuración</button></div></form></article>':'';
    const adjust=open?.opened_automatically&&data.canConfigureOpening?'<article class="panel settings-card mt-3"><h3>Caja abierta automáticamente</h3><form data-erp-form="cash-opening-adjust" data-session-id="'+esc(open.id)+'" class="row g-3">'+formField('Fondo inicial real','openingAmount','number',String(open.opening_amount),'min="0" step="1" required')+'<div class="col-12"><button class="btn btn-outline-bakery" type="submit">Corregir fondo inicial</button><p class="small text-muted">El ajuste queda auditado y no se cuenta como ingreso.</p></div></form></article>':'';
    return policy+adjust+(open&&!stale&&allowed('cash.manage')?'<article class="panel settings-card"><h3>Registrar movimiento de caja</h3><p class="text-muted">Caja abierta · fondo inicial '+money(open.opening_amount)+'</p><form data-erp-form="cash" class="row g-3"><div class="col-md-4"><label class="form-label">Tipo</label><select class="form-select" name="movementType"><option value="income">Ingreso</option><option value="expense">Egreso</option></select></div>'+formField('Categoría','category','text','Varios','required')+formField('Descripción','description','text','','required')+formField('Importe','amount','number','0','min="0.01" step="1" required')+formField('Método de pago','paymentMethod','text','Efectivo')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Registrar movimiento</button></div></form></article>':'')+expenseHistory+'<article class="panel settings-card mt-3"><h3>Sesiones de caja</h3><div class="d-flex flex-wrap gap-2 mb-2"><span class="badge '+(differences?'bg-warning text-dark':'bg-secondary')+'">Cierres con diferencia: '+differences+'</span><span class="badge '+(pending?'bg-warning text-dark':'bg-secondary')+'">Arqueos pendientes: '+pending+'</span></div><small class="text-muted">Últimas 200 sesiones consultadas</small>'+table(['APERTURA','FONDO INICIAL','ESTADO','SALDO ESPERADO','CONTADO','DIFERENCIA','CIERRE / RESPONSABLE'],sessions)+'</article><article class="panel settings-card mt-3"><h3>Movimientos recientes</h3>'+table(['FECHA','TIPO','DESCRIPCIÓN','CATEGORÍA','IMPORTE'],movements,null,'cash-movements')+'</article>';
  }
  function renderReports(data){
    const canExport=allowed('reports.export');
    const rows=(data.months||[]).map(m=>'<tr><td>'+esc(m.month)+'</td><td>'+money(m.sales)+'</td><td>'+money(m.other_income)+'</td><td>'+money(m.cost_of_goods)+'</td><td>'+money(m.expenses)+'</td><td>'+money(m.net_profit)+'</td></tr>');
    const actions=canExport?'<div class="d-flex gap-2"><button class="btn btn-outline-bakery btn-sm" id="erpExportCsv">Descargar CSV para Excel</button><button class="btn btn-outline-bakery btn-sm" id="erpPrintReport">Imprimir / guardar PDF</button></div>':'';
    return '<article class="panel settings-card"><div class="d-flex flex-wrap justify-content-between gap-2"><div><h3>Resultado mensual</h3><p class="text-muted">Ventas + otros ingresos − costo histórico de productos vendidos − gastos registrados.</p></div>'+actions+'</div>'+table(['MES','VENTAS','OTROS INGRESOS','COSTO DE VENTAS','GASTOS','RESULTADO NETO'],rows,null,'reports')+'</article>';
  }
  function newIdempotencyKey(){return window.crypto&&typeof window.crypto.randomUUID==='function'?window.crypto.randomUUID():'rcv-'+Date.now()+'-'+Math.random().toString(36).slice(2,14);}
  function renderReceivables(data){
    const customers=data.customers||[],debts=data.debts||[],payments=data.payments||[],methods=(data.paymentMethods||['Efectivo','Transferencia','Tarjeta','QR']).map(String);
    const fullName=(row)=>[row.name,row.last_name].filter(Boolean).join(' ');
    const options='<option value="">Seleccionar cliente</option>'+customers.map(c=>'<option value="'+esc(c.id)+'">'+esc(fullName(c))+'</option>').join('');
    const canManage=allowed('receivables.manage');
    const summary=data.summary||{};
    const debtRows=debts.map(d=>{
      const balance=Number(d.balance||0),due=String(d.due_date||'').slice(0,10),today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date()),overdue=d.status==='open'&&due&&due<today;
      const status=d.status==='paid'?'Pagada':d.status==='cancelled'?'Anulada':overdue?'Atrasada':'Pendiente';
      const actions=canManage&&d.status==='open'?'<div class="d-flex flex-wrap gap-1"><button type="button" class="btn btn-sm btn-outline-primary" data-erp-edit-debt="'+esc(d.id)+'" data-description="'+esc(d.description)+'" data-amount="'+esc(d.amount)+'" data-due="'+esc(due)+'">Modificar</button><button type="button" class="btn btn-sm btn-outline-danger" data-erp-cancel-debt="'+esc(d.id)+'">Anular</button></div>':'';
      const paymentForm=canManage&&d.status==='open'&&balance>0?'<form data-erp-form="receivables-payment" data-debt-id="'+esc(d.id)+'" class="d-flex flex-wrap gap-1 mt-2"><input type="hidden" name="idempotencyKey" value="'+newIdempotencyKey()+'"><input class="form-control form-control-sm" style="max-width:130px" name="amount" type="text" inputmode="decimal" autocomplete="off" placeholder="Ej. 200.000" required><select class="form-select form-select-sm" style="max-width:150px" name="paymentMethod">'+methods.map(m=>'<option value="'+esc(m)+'">'+esc(m)+'</option>').join('')+'</select><button class="btn btn-sm btn-bakery" type="submit">Registrar pago</button></form>':'';
      return '<tr><td><strong>'+esc(fullName({name:d.customer_name,last_name:d.customer_last_name}))+'</strong><small class="d-block text-muted">'+esc(d.description)+'</small></td><td>'+new Date(d.created_at).toLocaleDateString('es-PY')+'</td><td>'+money(d.amount)+'</td><td>'+money(d.paid_total)+'</td><td><strong>'+money(balance)+'</strong></td><td>'+esc(due||'—')+'<small class="d-block '+(overdue?'text-danger':'text-muted')+'">'+status+'</small></td><td>'+actions+paymentForm+'</td></tr>';
    });
    const paymentRows=payments.map(p=>'<tr><td>'+new Date(p.paid_at).toLocaleString('es-PY')+'</td><td>'+esc(fullName({name:p.customer_name,last_name:p.customer_last_name}))+'</td><td>'+esc(p.debt_description)+'</td><td>'+esc(p.payment_method)+'</td><td>'+money(p.amount)+'</td><td>'+esc(p.status==='reversed'?'Anulado':'Registrado')+(p.status==='reversed'?'<small class="d-block text-muted">'+esc(p.reversal_reason||'')+'</small>':'')+'</td><td>'+(canManage&&p.status==='active'?'<button type="button" class="btn btn-sm btn-outline-danger" data-erp-reverse-payment="'+esc(p.id)+'">Anular pago</button>':'—')+'</td></tr>');
    const auditRows=(data.audit||[]).map(a=>'<tr><td>'+new Date(a.created_at).toLocaleString('es-PY')+'</td><td>'+esc(fullName({name:a.customer_name,last_name:a.customer_last_name}))+'</td><td>'+esc(a.event_type)+'</td><td>'+esc(a.actor_name||'Sistema')+'</td><td><small>'+esc(JSON.stringify(a.details||{}))+'</small></td></tr>');
    const topBalances=debts.filter(d=>d.status==='open'&&Number(d.balance)>0).sort((a,b)=>Number(b.balance)-Number(a.balance)).slice(0,5);
    const customerForm=canManage?'<article class="panel settings-card"><h3>Registrar cliente</h3><form data-erp-form="receivables-customer" class="row g-3">'+formField('Nombre *','name','text','','required maxlength="100"')+formField('Apellido','lastName','text','','maxlength="100"')+formField('Teléfono','phone','text','','maxlength="60"')+formField('Dirección','address','text','','maxlength="250"')+'<div class="col-12"><label class="form-label">Observaciones</label><textarea class="form-control" name="notes" maxlength="1000" rows="2"></textarea></div><div class="col-12"><button class="btn btn-bakery" type="submit">Guardar cliente</button></div></form></article>':'';
    const debtForm=canManage?'<article class="panel settings-card mt-3"><h3>Registrar compra fiada / deuda</h3>'+(customers.length?'<form data-erp-form="receivables-debt" class="row g-3"><input type="hidden" name="idempotencyKey" value="'+newIdempotencyKey()+'"><div class="col-md-4"><label class="form-label">Cliente *</label><select class="form-select" name="customerId" required>'+options+'</select></div>'+formField('Concepto / compra *','description','text','','required maxlength="240"')+formField('Importe (Gs.) *','amount','text','','inputmode="decimal" autocomplete="off" placeholder="Ej. 200.000" required')+formField('Vencimiento','dueDate','date','','')+'<div class="col-12"><button class="btn btn-bakery" type="submit">Registrar deuda</button></div></form>':'<p class="text-muted mb-0">Primero registrá un cliente para poder cargar una deuda.</p>')+'</article>':'';
    const topBalancesHtml='<article class="panel settings-card mt-3"><h3>Mayores saldos pendientes</h3>'+(topBalances.length?'<ol class="mb-0">'+topBalances.map(d=>'<li class="py-1">'+esc(fullName({name:d.customer_name,last_name:d.customer_last_name}))+' — <strong>'+money(d.balance)+'</strong></li>').join('')+'</ol>':'<p class="text-muted mb-0">No hay saldos pendientes.</p>')+'</article>';
    return '<div class="row g-3 mb-3"><div class="col-6 col-xl-3"><article class="panel settings-card h-100"><small class="text-muted">Saldo pendiente</small><h3 class="mb-0">'+money(summary.pendingTotal)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card h-100"><small class="text-muted">Clientes con deuda</small><h3 class="mb-0">'+Number(summary.indebtedCustomers||0)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card h-100"><small class="text-muted">Deudas atrasadas</small><h3 class="mb-0">'+Number(summary.overdueDebts||0)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card h-100"><small class="text-muted">Pagos recientes</small><h3 class="mb-0">'+Number((summary.recentPayments||[]).length)+'</h3></article></div></div>'+customerForm+debtForm+'<article class="panel settings-card mt-3"><div class="d-flex justify-content-between flex-wrap gap-2"><h3>Historial de deudas</h3><input id="receivablesSearch" class="form-control form-control-sm" style="max-width:240px" type="search" placeholder="Buscar cliente o concepto"></div>'+table(['CLIENTE / CONCEPTO','FECHA','DEUDA','PAGADO','SALDO','VENCIMIENTO / ESTADO','ACCIONES'],debtRows,'Todavía no hay deudas registradas.')+'</article><article class="panel settings-card mt-3"><h3>Historial de pagos</h3>'+table(['FECHA','CLIENTE','CONCEPTO','MÉTODO','IMPORTE','ESTADO','ACCIÓN'],paymentRows,'Todavía no hay pagos registrados.')+'</article>'+topBalancesHtml+'<article class="panel settings-card mt-3"><h3>Auditoría de cuentas por cobrar</h3>'+table(['FECHA','CLIENTE','EVENTO','USUARIO','DETALLE'],auditRows,'Todavía no hay eventos registrados.')+'</article>';
  }
  function renderBranches(data){
    const branches=data.branches||[],canManage=manager();
    const rows=branches.map(branch=>'<tr><td><strong>'+esc(branch.name)+'</strong>'+(branch.is_main?'<span class="badge bg-primary ms-2">Principal</span>':'')+'<small class="d-block text-muted">'+esc(branch.code)+'</small></td><td>'+esc(branch.address||'—')+'</td><td>'+esc(branch.phone||'—')+'</td><td>'+esc(branch.manager_name||'—')+'</td><td><span class="badge '+(branch.active?'bg-success':'bg-secondary')+'">'+(branch.active?'Activa':'Inactiva')+'</span></td><td>'+(canManage?'<div class="d-flex gap-1"><button class="btn btn-sm btn-outline-info" type="button" data-branch-assign="'+esc(branch.id)+'">Asignar usuario</button><button class="btn btn-sm btn-outline-secondary" type="button" data-branch-unassign="'+esc(branch.id)+'">Quitar usuario</button><button class="btn btn-sm btn-outline-primary" type="button" data-branch-edit="'+esc(branch.id)+'" data-name="'+esc(branch.name)+'" data-address="'+esc(branch.address||'')+'" data-phone="'+esc(branch.phone||'')+'" data-manager="'+esc(branch.manager_name||'')+'">Editar</button>'+(branch.is_main?'':'<button class="btn btn-sm btn-outline-'+(branch.active?'danger':'success')+'" type="button" data-branch-toggle="'+esc(branch.id)+'" data-active="'+String(branch.active)+'">'+(branch.active?'Desactivar':'Activar')+'</button>')+'</div>':'—')+'</td></tr>').join('');
    const form=canManage?'<article class="panel settings-card mb-3"><h3>Registrar sucursal</h3><p class="text-muted small">Creá una sede adicional para organizar puntos de atención y asignar pedidos.</p><form data-erp-form="branches" class="row g-3"><div class="col-md-3"><label class="form-label">Código *</label><input class="form-control" name="code" maxlength="20" pattern="[A-Za-z0-9-]+" placeholder="SUC-02" required></div><div class="col-md-5"><label class="form-label">Nombre de la sucursal *</label><input class="form-control" name="name" maxlength="120" placeholder="Sucursal San Lorenzo" required></div><div class="col-md-4"><label class="form-label">Responsable</label><input class="form-control" name="managerName" maxlength="120" placeholder="Nombre del encargado"></div><div class="col-md-6"><label class="form-label">Dirección</label><input class="form-control" name="address" maxlength="250" placeholder="Dirección de la sucursal"></div><div class="col-md-3"><label class="form-label">Teléfono</label><input class="form-control" name="phone" maxlength="60" placeholder="Contacto"></div><div class="col-12"><button class="btn btn-bakery" type="submit">Guardar sucursal</button></div></form></article>':'';
    return '<div class="row g-3 mb-3" data-ms-branch-summary><div class="col-md-4"><article class="panel settings-card"><small class="text-muted">Sucursales registradas</small><h3 class="mb-0">'+branches.length+'</h3></article></div><div class="col-md-4"><article class="panel settings-card"><small class="text-muted">Activas</small><h3 class="mb-0">'+branches.filter(x=>x.active).length+'</h3></article></div><div class="col-md-4"><article class="panel settings-card"><small class="text-muted">Principal</small><h3 class="mb-0">'+esc(branches.find(x=>x.is_main)?.name||'Sin configurar')+'</h3></article></div></div>'+form+'<article class="panel settings-card"><div class="panel-heading"><div><h3>Directorio de sucursales</h3><p>La sucursal principal no se puede desactivar.</p></div></div><div class="table-responsive"><table class="table data-table align-middle" data-ms-records="branches"><thead><tr><th>SUCURSAL</th><th>DIRECCIÓN</th><th>TELÉFONO</th><th>RESPONSABLE</th><th>ESTADO</th><th>ACCIONES</th></tr></thead><tbody>'+(rows||'')+'</tbody></table></div>'+(branches.length?'':'<p class="text-muted small mb-0">No hay sucursales registradas.</p>')+'</article>';
  }

  const catalogSections=[['home','Inicio'],['products','Productos y categorías'],['offers','Ofertas y promociones'],['about','Sobre nosotros'],['hours','Horarios de atención'],['location','Ubicación y Google Maps'],['branches','Sucursales'],['contact','Contactos y WhatsApp'],['payment','Métodos de pago'],['delivery','Entregas y retiros'],['social','Redes sociales'],['faq','Condiciones y preguntas']];
  const catalogTemplates=[["general","Comercio general","#176b65"],["restaurant","Restaurante / pizzería","#8b4726"],["cafe","Cafetería / bar","#815331"],["bakery","Panadería / confitería","#8b4726"],["market","Despensa / supermercado","#176b65"],["fashion","Ropa y calzados","#9d174d"],["hardware","Ferretería","#414b56"],["technology","Electrónica y tecnología","#24496b"],["butcher","Carnicería / pollería","#8f3434"],["fresh","Frutería / verdulería","#34744c"],["pharmacy","Farmacia","#24706e"],["distribution","Distribuidora","#24496b"],["workshop","Taller mecánico","#414b56"],["salon","Barbería / peluquería","#57413a"],["aesthetics","Centro de estética","#82586e"],["repair","Reparación de equipos","#24496b"],["services","Empresas de servicios","#633d83"],["custom","Otro rubro","#176b65"],["minimarket","Minimercado","#176b65"],["grocery","Despensa","#426a4b"],["retail","Tienda","#633d83"]];
  const catalogStorefrontFormats={"general":{"kicker":"Tienda online","headline":"Encontrá tus productos favoritos","description":"Explorá el catálogo y prepará tu pedido online.","heading":"Nuestros productos","search":"Buscar productos","cta":"Explorar productos","section":"CATÁLOGO","nav":"Productos","ratio":"4/3","radius":"12px","width":"200px","fit":"cover","gap":"12px"},"restaurant":{"kicker":"Carta digital","headline":"Elegí algo rico","description":"Explorá nuestra carta y elegí tus platos favoritos.","heading":"Nuestra carta","search":"Buscar un plato","cta":"Ver el menú","section":"MENÚ","nav":"Carta","ratio":"4/3","radius":"12px","width":"200px","fit":"cover","gap":"12px"},"cafe":{"kicker":"Carta de cafetería y bar","headline":"Un momento para disfrutar","description":"Descubrí nuestras bebidas, alimentos y especialidades.","heading":"Bebidas y especialidades","search":"Buscar bebidas o alimentos","cta":"Ver la carta","section":"CARTA","nav":"Carta","ratio":"1/1","radius":"20px","width":"200px","fit":"cover","gap":"14px"},"bakery":{"kicker":"Vitrina de panadería","headline":"Recién hecho, para vos","description":"Explorá nuestras elaboraciones y productos disponibles.","heading":"Panadería y confitería","search":"Buscar panes, tortas o productos","cta":"Ver elaboraciones","section":"VITRINA","nav":"Elaboraciones","ratio":"4/3","radius":"20px","width":"210px","fit":"cover","gap":"14px"},"market":{"kicker":"Supermercado online","headline":"Tu compra, en un solo lugar","description":"Encontrá artículos y ofertas por categoría.","heading":"Productos del supermercado","search":"Buscar artículos","cta":"Ver productos","section":"SUPERMERCADO","nav":"Productos","ratio":"1/1","radius":"10px","width":"160px","fit":"contain","gap":"9px"},"fashion":{"kicker":"Colecciones y moda","headline":"Encontrá tu próximo estilo","description":"Explorá prendas, calzados y accesorios de nuestra tienda.","heading":"Nuestras colecciones","search":"Buscar prendas y calzados","cta":"Ver colecciones","section":"COLECCIONES","nav":"Colecciones","ratio":"3/4","radius":"6px","width":"210px","fit":"cover","gap":"18px"},"hardware":{"kicker":"Catálogo de ferretería","headline":"Materiales para tus proyectos","description":"Consultá herramientas, materiales y sus características.","heading":"Materiales y herramientas","search":"Buscar materiales o herramientas","cta":"Ver catálogo","section":"FERRETERÍA","nav":"Materiales","ratio":"4/3","radius":"8px","width":"190px","fit":"contain","gap":"14px"},"technology":{"kicker":"Catálogo tecnológico","headline":"Tecnología a tu alcance","description":"Explorá equipos, accesorios y sus características.","heading":"Equipos y accesorios","search":"Buscar equipos o accesorios","cta":"Ver equipos","section":"TECNOLOGÍA","nav":"Equipos","ratio":"1/1","radius":"10px","width":"210px","fit":"contain","gap":"14px"},"butcher":{"kicker":"Carnicería y pollería","headline":"Elegí tus cortes favoritos","description":"Consultá cortes, productos y disponibilidad actual.","heading":"Cortes y productos","search":"Buscar cortes o productos","cta":"Ver cortes","section":"CORTES","nav":"Cortes","ratio":"4/3","radius":"12px","width":"200px","fit":"cover","gap":"14px"},"fresh":{"kicker":"Productos frescos","headline":"Frescura para todos los días","description":"Explorá frutas, verduras y productos disponibles.","heading":"Frutas y verduras","search":"Buscar frutas o verduras","cta":"Ver productos frescos","section":"FRESCOS","nav":"Productos frescos","ratio":"1/1","radius":"20px","width":"180px","fit":"cover","gap":"14px"},"pharmacy":{"kicker":"Catálogo comercial","headline":"Consultá nuestros productos","description":"Explorá información de los productos publicados por el comercio.","heading":"Productos publicados","search":"Buscar productos","cta":"Ver catálogo","section":"PRODUCTOS","nav":"Productos","ratio":"1/1","radius":"8px","width":"185px","fit":"contain","gap":"14px"},"distribution":{"kicker":"Catálogo mayorista","headline":"Abastecé tu negocio","description":"Consultá mercadería y condiciones comerciales de entrega.","heading":"Mercadería y suministros","search":"Buscar mercadería","cta":"Ver mercadería","section":"MAYORISTA","nav":"Mercadería","ratio":"4/3","radius":"8px","width":"220px","fit":"contain","gap":"9px"},"workshop":{"kicker":"Servicios de taller","headline":"Cuidamos tu vehículo","description":"Conocé los servicios y repuestos publicados por el taller.","heading":"Servicios y repuestos","search":"Buscar servicios o repuestos","cta":"Ver servicios","section":"TALLER","nav":"Servicios","ratio":"16/9","radius":"10px","width":"260px","fit":"cover","gap":"14px"},"salon":{"kicker":"Carta de servicios","headline":"Tu próximo cambio de estilo","description":"Conocé nuestros servicios y consultá por disponibilidad.","heading":"Servicios de belleza","search":"Buscar servicios","cta":"Ver servicios","section":"SALÓN","nav":"Servicios","ratio":"3/4","radius":"22px","width":"240px","fit":"cover","gap":"18px"},"aesthetics":{"kicker":"Centro de estética","headline":"Conocé nuestros tratamientos","description":"Explorá los servicios y productos publicados; consultá sus condiciones.","heading":"Tratamientos y servicios","search":"Buscar tratamientos o servicios","cta":"Ver tratamientos","section":"ESTÉTICA","nav":"Tratamientos","ratio":"4/3","radius":"22px","width":"260px","fit":"cover","gap":"18px"},"repair":{"kicker":"Servicio técnico","headline":"Soluciones para tus equipos","description":"Consultá reparaciones, repuestos y servicios disponibles.","heading":"Reparaciones y repuestos","search":"Buscar reparaciones","cta":"Ver reparaciones","section":"SERVICIO TÉCNICO","nav":"Reparaciones","ratio":"16/9","radius":"9px","width":"240px","fit":"contain","gap":"14px"},"services":{"kicker":"Presentación de servicios","headline":"Soluciones para tu negocio","description":"Conocé nuestras prestaciones y canales de atención.","heading":"Nuestros servicios","search":"Buscar servicios","cta":"Ver servicios","section":"SERVICIOS","nav":"Servicios","ratio":"16/9","radius":"12px","width":"270px","fit":"cover","gap":"14px"},"custom":{"kicker":"Catálogo personalizado","headline":"Conocé lo que ofrecemos","description":"Explorá nuestros productos y servicios disponibles.","heading":"Productos y servicios","search":"Buscar productos o servicios","cta":"Ver catálogo","section":"CATÁLOGO","nav":"Catálogo","ratio":"4/3","radius":"14px","width":"220px","fit":"cover","gap":"14px"},"minimarket":{"kicker":"Minimercado online","headline":"Comprá lo que necesitás","description":"Encontrá artículos de uso diario y promociones vigentes.","heading":"Compra rápida","search":"Buscar un artículo","cta":"Ver artículos","section":"MINIMERCADO","nav":"Artículos","ratio":"1/1","radius":"10px","width":"160px","fit":"contain","gap":"9px"},"grocery":{"kicker":"Despensa online","headline":"Todo para tu día a día","description":"Consultá los artículos disponibles en nuestra despensa.","heading":"Artículos de despensa","search":"Buscar artículos","cta":"Ver artículos","section":"DESPENSA","nav":"Artículos","ratio":"1/1","radius":"14px","width":"175px","fit":"contain","gap":"9px"},"retail":{"kicker":"Vitrina comercial","headline":"Descubrí nuestras novedades","description":"Explorá los artículos y colecciones disponibles.","heading":"Nuestros artículos","search":"Buscar artículos","cta":"Ver vitrina","section":"TIENDA","nav":"Artículos","ratio":"4/3","radius":"16px","width":"225px","fit":"cover","gap":"14px"}};
  const catalogIndustryTemplates={"comercios_generales":"general","restaurantes":"restaurant","cafeterias_bares":"cafe","panaderias":"bakery","despensas_minimercados":"market","tiendas_ropa_calzados":"fashion","ferreterias":"hardware","electronica_tecnologia":"technology","carnicerias_pollerias":"butcher","fruterias_verdulerias":"fresh","farmacias":"pharmacy","distribuidoras":"distribution","talleres_mecanicos":"workshop","barberias_peluquerias":"salon","centros_estetica":"aesthetics","reparacion_celulares_computadoras":"repair","empresas_servicios":"services","otro_rubro":"custom","minimercados":"minimarket","despensas":"grocery","tiendas":"retail"};
  function catalogRecommendedTemplate(industry){return Object.hasOwn(catalogIndustryTemplates,industry)?catalogIndustryTemplates[industry]:'general';}
  const validCatalogMap=v=>typeof v==='string'&&v.length<=1500&&(!v||(/^https:\/\/(?:(?:www\.)?google\.com(?:\.py)?\/maps(?:[\/?#]|$)|maps\.google\.com(?:\.py)?(?:\/maps(?:[\/?#]|$)|\/?[?#]|\/?$)|maps\.app\.goo\.gl\/[A-Za-z0-9_-]+(?:[?#]|$)|goo\.gl\/maps\/[A-Za-z0-9_-]+(?:[?#]|$))/i.test(v)&&!/[\s\\\u0000-\u001f\u007f-\u009f]/.test(v)));
  // Import only explicit coordinates. A map viewport (@lat,lng) is not the location of a business.
  function catalogMapCoordinates(raw){
    if(typeof raw!=='string'||raw.length>1500)return null;
    const pair=value=>{
      const m=String(value||'').trim().match(/^(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)$/);
      if(!m)return null;
      const latitude=Number(m[1]),longitude=Number(m[2]);
      if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)return null;
      return {latitude,longitude};
    };
    const value=raw.trim(),direct=pair(value);if(direct)return direct;
    if(!validCatalogMap(value)||!value)return null;
    try{
      const url=new URL(value);
      if(!['google.com','www.google.com','google.com.py','www.google.com.py','maps.google.com','maps.google.com.py'].includes(url.hostname.toLowerCase()))return null;
      const params=[...url.searchParams.getAll('query'),...url.searchParams.getAll('q')];
      // A search URL with a single explicit coordinate pair represents an intentional pin.
      if(params.length!==1||url.pathname.includes('/dir/'))return null;
      return pair(params[0]);
    }catch(_){return null;}
  }
  const catalogLogoData=value=>typeof value==='string'&&value.length<=131100&&/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)?value:'';
  function catalogBrandingFields(){
    return '<section data-catalog-branding class="ms-catalog-branding border rounded p-2 mt-3"><h5 class="h6 mb-2">Logo del catálogo</h5><div class="d-flex flex-wrap align-items-center gap-2"><div style="width:56px;height:56px;flex:0 0 56px;display:grid;place-items:center;border:1px solid #cbd5e1;border-radius:9px;overflow:hidden"><img data-catalog-brand-image alt="Logo del catálogo" hidden style="width:100%;height:100%;object-fit:contain"><i data-catalog-brand-placeholder class="bi bi-shop" aria-hidden="true"></i></div><div style="flex:1 1 180px;min-width:0"><small data-catalog-brand-mode class="d-block text-muted mb-1">Consultando logo…</small><div class="d-flex flex-wrap gap-1"><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-brand-action="replace" disabled>Cargar logo</button><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-brand-action="inherit" disabled>Usar logo original</button><button type="button" class="btn btn-sm btn-outline-danger" data-catalog-brand-action="hide" disabled>Quitar</button><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-brand-action="retry" hidden>Reintentar</button></div></div></div><input type="file" accept="image/jpeg,image/png,image/webp" data-catalog-logo-file aria-label="Seleccionar logo" hidden><small class="text-muted d-block mt-2">JPG, PNG o WebP · Compresión automática. No cambia los documentos del negocio.</small><small data-catalog-brand-status class="d-block text-muted" role="status"></small></section>';
  }
  function applyCatalogBranding(panel,result){
    if(!['inherit','hidden','custom'].includes(result?.mode))throw Error('No se pudo confirmar el logo.');
    const image=catalogLogoData(result.image);
    if(result.mode==='custom'&&!image)throw Error('El logo guardado no es válido.');
    panel.msBrandMode=result.mode;
    const img=panel.querySelector('[data-catalog-brand-image]'),placeholder=panel.querySelector('[data-catalog-brand-placeholder]');
    if(image)img.src=image;else img.removeAttribute('src');
    img.hidden=!image;placeholder.hidden=!!image;
    panel.querySelector('[data-catalog-brand-mode]').textContent=({inherit:'Logo del negocio (si está configurado)',hidden:'Sin logo',custom:'Logo personalizado'})[result.mode];
    refreshCatalogDesignPreview(panel.closest('form'));
  }
  async function loadCatalogBranding(panel){
    if(!panel||panel.msBrandBusy||panel.msBrandMode||!canConfigureCatalog()||!catalogPageActive())return;
    const scope=erpScope(),valid=()=>panel.isConnected&&scope===erpScope()&&canConfigureCatalog()&&catalogPageActive();
    panel.msBrandBusy=true;
    const status=panel.querySelector('[data-catalog-brand-status]'),retry=panel.querySelector('[data-catalog-brand-action="retry"]');
    status.textContent='Consultando logo…';retry.hidden=true;
    try{
      const result=await window.PanaderiaAuth.api('/api/business/catalog-branding',{method:'GET'});
      if(!valid())return;
      applyCatalogBranding(panel,result);status.textContent='';
    }catch(error){if(valid()){status.textContent=error.message||'No se pudo consultar el logo.';retry.hidden=false;}}
    finally{panel.msBrandBusy=false;if(valid())for(const button of panel.querySelectorAll('[data-catalog-brand-action]:not([data-catalog-brand-action="retry"])'))button.disabled=!panel.msBrandMode;}
  }
  async function saveCatalogBranding(panel,action,file){
    if(!panel||panel.msBrandBusy||!panel.msBrandMode||!canConfigureCatalog()||!catalogPageActive())return;
    const scope=erpScope(),valid=()=>panel.isConnected&&scope===erpScope()&&canConfigureCatalog()&&catalogPageActive();
    const status=panel.querySelector('[data-catalog-brand-status]'),input=panel.querySelector('[data-catalog-logo-file]');
    panel.msBrandBusy=true;for(const button of panel.querySelectorAll('[data-catalog-brand-action]'))button.disabled=true;
    status.textContent=action==='replace'?'Preparando imagen…':'Guardando logo…';
    try{
      const payload={action};if(action==='replace')payload.image=await compressCatalogImage(file,'logo');
      if(!valid())return;
      status.textContent='Guardando logo…';
      const result=await window.PanaderiaAuth.api('/api/business/catalog-branding',{method:'POST',body:JSON.stringify(payload)});
      if(!valid())return;applyCatalogBranding(panel,result);status.textContent='Logo guardado.';
    }catch(error){if(valid())status.textContent=error.message||'No se pudo guardar el logo.';}
    finally{panel.msBrandBusy=false;input.value='';if(valid())for(const button of panel.querySelectorAll('[data-catalog-brand-action]'))button.disabled=false;}
  }
  const catalogAppearanceChoices={
    style:[['classic','Clásico'],['minimal','Minimalista'],['elegant','Elegante'],['modern','Moderno'],['commercial','Comercial']],
    font:[['system','Moderna'],['serif','Clásica'],['rounded','Redondeada']],
    buttons:[['default','Predeterminados'],['square','Cuadrados'],['pill','Redondeados']],
    photos:[['default','Originales'],['square','Cuadradas'],['wide','Panorámicas'],['portrait','Verticales']],
    density:[['default','Normal'],['compact','Compacta'],['comfortable','Espaciosa']]
  };
  function catalogAppearanceValues(form){
    const out={};for(const [key,choices] of Object.entries(catalogAppearanceChoices)){
      const value=form.elements.namedItem('appearance_'+key)?.value;
      if(choices.some(([v])=>v===value))out[key]=value;
    }
    const background=String(form.elements.namedItem('appearance_background')?.value||'').trim();
    if(!/^(?:#[0-9a-f]{6})?$/i.test(background))throw Error('Elegí un color de fondo válido.');
    out.background=background.toLowerCase();return out;
  }
  function catalogAppearanceFields(pf){
    const a=pf.appearance||{},labels={style:'Estilo visual',font:'Tipografía',buttons:'Botones',photos:'Formato de fotografías',density:'Espaciado'};
    return '<section class="border rounded p-3" aria-label="Apariencia avanzada"><h5 class="h6">Apariencia avanzada</h5><p class="small text-muted">Personalizá el diseño sin alterar tus productos ni precios.</p><div class="row g-2">'+Object.entries(catalogAppearanceChoices).map(([key,options])=>'<div class="col-12 col-md-6"><label class="form-label" for="catalogAppearance_'+key+'">'+labels[key]+'</label><select class="form-select" id="catalogAppearance_'+key+'" name="appearance_'+key+'">'+options.map(([v,l])=>'<option value="'+v+'" '+((a[key]||options[0][0])===v?'selected':'')+'>'+l+'</option>').join('')+'</select></div>').join('')+'<div class="col-12 col-md-6"><label class="form-label" for="catalogAppearance_background">Color de fondo</label><div class="input-group"><input class="form-control" name="appearance_background" id="catalogAppearance_background" maxlength="7" pattern="#[0-9A-Fa-f]{6}" value="'+esc(/^#[0-9a-f]{6}$/i.test(a.background||'')?a.background:'')+'" placeholder="Automático"><input type="color" class="form-control form-control-color" data-catalog-background-picker aria-label="Elegir fondo" value="'+esc(/^#[0-9a-f]{6}$/i.test(a.background||'')?a.background:'#f7f8fa')+'"></div><small class="text-muted">Dejá el campo vacío para usar el fondo del estilo.</small></div></div></section>';
  }
  const catalogDesignFields=(pf,field,ordersAvailable=true)=>{
    const chosen=Array.isArray(pf.sections)?pf.sections:catalogSections.map(x=>x[0]),keys=[...new Set([...chosen,...catalogSections.map(x=>x[0])])].filter(k=>catalogSections.some(x=>x[0]===k));
    const opts=(values,current)=>values.map(([key,label])=>'<option value="'+esc(key)+'" '+(key===current?'selected':'')+'>'+esc(label)+'</option>').join('');
    const rows=keys.map(key=>'<div class="border rounded p-2 d-flex flex-wrap align-items-center gap-2 mb-2" data-catalog-section="'+key+'"><label class="form-check-label flex-grow-1"><input class="form-check-input me-2" type="checkbox" '+(key==='products'||chosen.includes(key)?'checked ':'')+(key==='products'?'disabled ':'')+'data-catalog-section-visible>'+esc(catalogSections.find(x=>x[0]===key)[1])+(key==='products'?' (obligatorio)':'')+'</label><button class="btn btn-sm btn-outline-secondary" type="button" data-catalog-move="up" aria-label="Subir '+esc(key)+'">↑</button><button class="btn btn-sm btn-outline-secondary" type="button" data-catalog-move="down" aria-label="Bajar '+esc(key)+'">↓</button></div>').join('');
    return '<div class="row g-3"><div class="col-12 col-md-6"><label class="form-label" for="catalogTemplate">Plantilla comercial</label><select id="catalogTemplate" class="form-select" name="profile_template">'+opts(catalogTemplates,catalogTemplates.some(t=>t[0]===pf.template)?pf.template:catalogRecommendedTemplate(user()?.businessConfig?.industry))+'</select><small class="text-muted d-block mt-1">Recomendada según tu rubro: '+esc(catalogTemplates.find(t=>t[0]===catalogRecommendedTemplate(user()?.businessConfig?.industry))?.[1]||'General')+'. Podés cambiarla sin modificar tu licencia.</small><button type="button" class="btn btn-sm btn-outline-secondary mt-2" data-catalog-recommended-template>Usar plantilla recomendada</button></div><div class="col-12 col-md-6"><label class="form-label" for="catalogLayout">Presentación de productos</label><select id="catalogLayout" class="form-select" name="profile_layout">'+opts([['grid','Cuadrícula'],['list','Lista']],pf.layout||'grid')+'</select></div><div class="col-12">'+catalogAppearanceFields(pf)+'</div><div class="col-12"><label class="form-label" for="catalogSalesMode">Cómo atender a tus clientes</label><select id="catalogSalesMode" class="form-select" name="profile_salesMode">'+opts([...(ordersAvailable?[['orders','Carrito y pedidos online']]:[]),['whatsapp','Consultas por WhatsApp'],['browse','Solo mostrar catálogo']],ordersAvailable?(pf.salesMode||'orders'):pf.salesMode==='whatsapp'?'whatsapp':'browse')+'</select><small class="text-muted">Elegí Carrito y pedidos online para habilitar el carrito público. El modo consultas necesita WhatsApp principal. Los pedidos existentes se conservan.</small></div><div class="col-12 d-flex flex-wrap gap-3"><label><input type="checkbox" class="form-check-input me-1" name="profile_showPrices" '+(pf.showPrices!==false?'checked':'')+'> Mostrar precios en productos</label><label><input type="checkbox" class="form-check-input me-1" name="profile_showStock" '+(pf.showStock!==false?'checked':'')+'> Mostrar disponibilidad</label><small class="text-muted w-100">En pedidos online el cliente siempre podrá comprobar el total antes de enviar.</small></div><div class="col-12 col-xl-6"><h5 class="h6">Menú de la página pública</h5><p class="small text-muted">Elegí las secciones y su orden en el menú. Productos permanece disponible; las secciones sin contenido no aparecen.</p><div id="catalogSectionOrder">'+rows+'</div></div><div class="col-12 col-xl-6"><h5 class="h6">Contenido adicional</h5>'+field('about','Sobre nosotros',600,'Historia y servicios de tu negocio')+field('branchesInfo','Sucursales públicas',600,'Nombres y direcciones que querés compartir')+field('faq','Condiciones de venta y preguntas frecuentes',800,'Indicá vendedor, entrega, cancelaciones, cambios y devoluciones. Activá esta sección para publicarla.')+''+catalogBrandingFields()+'</div><div class="col-12"><section data-catalog-preview-studio class="border rounded-3" style="min-width:0;overflow:hidden"><div class="p-3 border-bottom"><div class="d-flex flex-wrap align-items-start justify-content-between gap-3"><div style="min-width:0;flex:1 1 210px"><span class="small text-muted text-uppercase fw-semibold" style="letter-spacing:.08em">Diseño de tu tienda</span><h5 class="h6 mb-1 mt-1">Vista previa de tu tienda online</h5><p class="small text-muted mb-0">Revisá cómo se verá tu catálogo antes de publicarlo.</p></div><div class="btn-group" role="group" aria-label="Dispositivo de vista previa"><button class="btn btn-sm btn-outline-secondary" type="button" data-catalog-preview="mobile" aria-pressed="false"><i class="bi bi-phone me-1" aria-hidden="true"></i>Celular</button><button class="btn btn-sm btn-outline-secondary active" type="button" data-catalog-preview="desktop" aria-pressed="true"><i class="bi bi-display me-1" aria-hidden="true"></i>PC</button></div></div><div class="d-flex flex-wrap align-items-center gap-2 mt-3"><span class="badge text-bg-secondary" data-preview-template-label></span><span class="small text-muted" data-preview-product-count></span><span class="small text-muted ms-md-auto" data-preview-mode></span></div></div><div style="padding:clamp(8px,2vw,24px);background:repeating-linear-gradient(0deg,transparent,transparent 19px,#64748b0d 19px,#64748b0d 20px)"><div data-catalog-preview-frame style="max-width:100%;margin-inline:auto;border:1px solid #cbd5e1;border-radius:16px;overflow:hidden;box-shadow:0 8px 24px #0f172a17;background:#fff"><div data-preview-device-bar style="background:#f1f5f9;color:#475569;display:flex;gap:8px;align-items:center;padding:10px 12px;border-bottom:1px solid #dbe2e8;min-width:0"><span aria-hidden="true" style="display:flex;gap:4px"><span style="width:7px;height:7px;border-radius:50%;background:#94a3b8"></span><span style="width:7px;height:7px;border-radius:50%;background:#94a3b8"></span><span style="width:7px;height:7px;border-radius:50%;background:#94a3b8"></span></span><span data-preview-device-label style="flex:1;text-align:center;font-size:11px;font-weight:600">Vista de escritorio</span></div><div id="catalogDesignPreview" data-size="desktop" style="max-width:100%;margin-inline:auto;overflow:hidden;overflow-wrap:anywhere;padding:0!important" aria-label="Vista previa no interactiva del catálogo"></div></div></div><div class="border-top p-3"><p class="small text-muted mb-0"><i class="bi bi-info-circle me-1" aria-hidden="true"></i>Vista de diseño, no interactiva. Solo muestra productos seleccionados. Las fotos privadas pendientes de publicación se identifican sin mostrarlas. No publica cambios.</p></div></section></div></div>';
  };
  function catalogChosenSections(form){return [...form.querySelectorAll('[data-catalog-section]')].filter(row=>row.querySelector('[data-catalog-section-visible]')?.checked).map(row=>row.dataset.catalogSection);}
  function refreshCatalogDesignPreview(form){
    const preview=form?.querySelector('#catalogDesignPreview');if(!preview)return;
    const val=name=>form.elements.namedItem(name)?.value||'',selected=catalogChosenSections(form);
    const mode=val('profile_salesMode'),layout=val('profile_layout'),color=(/^#[0-9a-f]{6}$/i.test(val('profile_color'))?val('profile_color'):'')||catalogTemplates.find(x=>x[0]===val('profile_template'))?.[2]||'#176b65';
    let appearance={};try{appearance=catalogAppearanceValues(form);}catch(_){}
    const bg=appearance.background||({minimal:'#ffffff',elegant:'#f5f1e9',modern:'#eef3f9',commercial:'#fff5e8'})[appearance.style]||'#f7f8fa';
    const luminance=hex=>{const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2];};
    const ink=luminance(color)>.179?'#111827':'#ffffff',bgInk=luminance(bg)>.179?'#20252c':'#fff';
    let accent=color;if(luminance(accent)>.175){const rgb=color.slice(1).match(/../g).map(v=>parseInt(v,16));for(let i=1;i<25&&luminance(accent)>.175;i++)accent='#'+rgb.map(v=>Math.floor(v*.9**i).toString(16).padStart(2,'0')).join('');}
    preview.style.backgroundColor=bg;preview.style.color=bgInk;
    preview.style.fontFamily=({serif:'Georgia,serif',rounded:'ui-rounded,system-ui,sans-serif'})[appearance.font]||'system-ui,sans-serif';
    const templateId=val('profile_template'),format=Object.hasOwn(catalogStorefrontFormats,templateId)?catalogStorefrontFormats[templateId]:catalogStorefrontFormats.general;
    const corner=({square:'3px',pill:'28px'})[appearance.buttons]||'9px',spacing=({compact:'8px',comfortable:'16px'})[appearance.density]||'12px',ratio=({square:'1/1',wide:'16/9',portrait:'3/4'})[appearance.photos]||format.ratio,radius=({minimal:'4px',elegant:'8px',modern:'16px',commercial:'12px'})[appearance.style]||format.radius;
    const mobile=preview.dataset.size==='mobile',restaurant=templateId==='restaurant';preview.style.maxWidth=mobile?'360px':'100%';preview.dataset.template=templateId;
    const studio=preview.closest('[data-catalog-preview-studio]'),frame=studio?.querySelector('[data-catalog-preview-frame]');if(frame){frame.style.maxWidth=mobile?'360px':'100%';frame.style.borderRadius=mobile?'24px':'16px';studio.querySelector('[data-preview-device-label]').textContent=mobile?'Vista de celular':'Vista de escritorio';studio.querySelector('[data-preview-template-label]').textContent=catalogTemplates.find(t=>t[0]===templateId)?.[1]||'General';studio.querySelector('[data-preview-mode]').textContent=({orders:'Pedidos online',whatsapp:'Consultas por WhatsApp',browse:'Solo catálogo'})[mode]||'Solo catálogo';}
    if(!appearance.font||appearance.font==='system')preview.style.fontFamily=['fashion','salon','aesthetics'].includes(templateId)?'Georgia,serif':'system-ui,sans-serif';
    for(const b of form.querySelectorAll('[data-catalog-preview]')){const active=b.dataset.catalogPreview===(mobile?'mobile':'desktop');b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));}
    const labels={home:'Inicio',products:format.nav,offers:'Ofertas',about:'Nosotros',hours:'Horarios',location:'Ubicación',branches:'Sucursales',contact:'Contacto',payment:'Pagos',delivery:'Entregas',social:'Redes',faq:'Condiciones y preguntas'};
    const topKeys=['home','products','offers'],lowerKeys=selected.filter(k=>!topKeys.includes(k));
    const nav=selected.filter(k=>topKeys.includes(k)).map(k=>'<span style="font-size:11px;font-weight:650;white-space:normal;overflow-wrap:anywhere;padding:5px 0">'+esc(labels[k]||'')+'</span>').join('')+(lowerKeys.length?'<span style="font-size:11px;font-weight:650;padding:5px 0">Información</span>':'');
    const rows=[...form.querySelectorAll('[data-catalog-product]')].filter(row=>row.querySelector('[name="productIds"]')?.checked).sort((a,b)=>Number(a.dataset.productIndex)-Number(b.dataset.productIndex));
    if(studio)studio.querySelector('[data-preview-product-count]').textContent=rows.length+' '+(rows.length===1?'producto seleccionado':'productos seleccionados');
    const byOrder=new Map();try{const o=JSON.parse(val('ordering_products')||'[]');if(Array.isArray(o))o.forEach((id,i)=>byOrder.set(id,i));}catch(_){}
    if(val('ordering_mode')==='custom')rows.sort((a,b)=>(byOrder.get(a.querySelector('[name="productIds"]').value)??9999)-(byOrder.get(b.querySelector('[name="productIds"]').value)??9999));
    const restaurantCategories=[...new Set(rows.map(r=>r.dataset.productCategory).filter(Boolean))];
    const restaurantCategoryBar=restaurantCategories.length?'<div data-preview-food-categories style="display:flex;gap:7px;overflow-x:auto;padding:3px 0 12px;scrollbar-width:thin">'+['Todos',...restaurantCategories].map((label,i)=>'<span style="flex:none;max-width:190px;white-space:normal;padding:6px 12px;border-radius:20px;font-size:11px;font-weight:700;border:1px solid #d7dce1;background:'+(i?'white':color)+';color:'+(i?'#475569':ink)+'">'+esc(label)+'</span>').join('')+'</div>':'';
    const restaurantMethods=restaurant&&mode==='orders'&&selected.includes('delivery')?['delivery','pickup'].filter(k=>form.elements.namedItem(k)?.checked).map(k=>'<span style="flex:1;min-width:0;text-align:center;padding:9px 7px;background:white;color:'+accent+';font-size:12px;font-weight:700;border-radius:8px">'+(k==='delivery'?'Delivery':'Retiro en el local')+'</span>').join(''):'';
    const restaurantDelivery=restaurantMethods?'<div data-preview-food-methods style="display:flex;gap:6px;padding:5px;border:1px solid currentColor;border-radius:12px;margin-top:14px">'+restaurantMethods+'</div>':'';
    const photo=(src,ratio,label,fit='cover')=>'<div style="position:relative;display:grid;place-items:center;aspect-ratio:'+ratio+';min-width:0;background:#f0f2f5;color:#5f6876;border-radius:8px;overflow:hidden;text-align:center"><span style="padding:6px;font-size:11px"><i class="bi bi-image d-block mb-1" aria-hidden="true" style="font-size:22px"></i>'+esc(src==='pending'?'Foto pendiente de publicación':label)+'</span>'+(/^\/api\/catalog\/asset\?slug=[a-z0-9-]+&key=[a-zA-Z0-9-]+$/.test(src)?'<img data-preview-src="'+esc(src)+'" alt="" loading="lazy" decoding="async" style="position:absolute;inset:0;width:100%;height:100%;object-fit:'+fit+'">':'')+'</div>';
    const cards=rows.slice(0,6).map(row=>{
      const d=row.dataset,available=d.productAvailable==='true',price=Number(d.productPrice),featured=d.productFeatured==='true'&&selected.includes('offers');
      return '<article style="min-width:0;display:flex;flex-direction:column;gap:7px;padding:'+spacing+';border-radius:'+radius+';background:white;color:#22252b;border:1px solid #e0e5e9;box-shadow:'+(appearance.style==='minimal'?'none':'0 4px 14px #14252e0a')+'">'+photo(d.previewPhoto||'',ratio,'Sin fotografía',format.fit)+(featured?'<span style="color:#74500e;font-size:11px;font-weight:700">Destacado</span>':'')+(d.productCategory?'<small style="color:#64748b;font-size:10px;letter-spacing:.08em;text-transform:uppercase">'+esc(d.productCategory)+'</small>':'')+'<strong style="font-size:14px;line-height:1.35;overflow-wrap:anywhere">'+esc(d.productName)+'</strong>'+(form.elements.profile_showPrices.checked?'<b style="font-size:16px;color:'+accent+'">'+esc(price>0?money(price):'Consultar precio')+'</b>':'')+(form.elements.profile_showStock.checked?'<span style="align-self:flex-start;background:'+(available?'#edf7ef;color:#225f39':'#eef0f2;color:#5a626b')+';border-radius:20px;padding:3px 8px;font-size:11px;font-weight:650">'+(available?'En stock':'Sin stock')+'</span>':'')+((mode==='orders'&&available&&price>0)||mode==='whatsapp'?'<span style="margin-top:auto;font-size:12px;font-weight:700;color:'+ink+';background:'+color+';border-radius:'+corner+';padding:9px 6px;text-align:center">'+(mode==='orders'?(restaurant?'Agregar plato':'Agregar al carrito'):'Consultar por WhatsApp')+'</span>':'')+'</article>';
    }).join('');
    const logo=catalogLogoData(form.querySelector('[data-catalog-brand-image]')?.getAttribute('src')),u=user()||{},name=String(u.businessName||u.business?.name||'Tu comercio'),headline=val('profile_headline')||format.headline,description=val('profile_description')||format.description;
    const cover=form.dataset.previewCover||'';
    const emptyIcon='<span aria-hidden="true" style="display:grid;place-items:center;margin:0 auto 12px;width:48px;height:48px;border-radius:14px;background:#f1f5f9;color:#64748b;font-size:22px"><i class="bi bi-bag"></i></span>';
    const previewGradient=luminance(color)>.179?color:'linear-gradient(125deg,'+color+',#202c34)';
    const html='<div style="background:'+previewGradient+';color:'+ink+';padding:'+(mobile?'15px':'clamp(16px,3vw,28px)')+'"><div style="display:flex;align-items:center;gap:10px;min-width:0">'+(logo?'<img src="'+esc(logo)+'" alt="Logo del catálogo" style="width:48px;height:48px;object-fit:contain;background:#fff;border-radius:10px;flex:none">':'')+'<div style="min-width:0"><small style="display:block;font-size:10px;letter-spacing:.13em;text-transform:uppercase">'+esc(format.kicker)+'</small><strong style="font-size:17px;overflow-wrap:anywhere">'+esc(name)+'</strong></div></div><div style="display:flex;flex-wrap:wrap;gap:5px 13px;margin-top:14px;border-top:1px solid #ffffff40;padding-top:8px">'+nav+'</div>'+(selected.includes('home')?'<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,200px),1fr));align-items:center;gap:16px;padding:24px 0 8px"><div><small style="letter-spacing:.12em;font-size:10px;text-transform:uppercase">'+esc(format.kicker)+'</small><h3 style="font-size:clamp(23px,3vw,34px);line-height:1.12;letter-spacing:-.025em;margin:10px 0;color:inherit">'+esc(headline)+'</h3><p style="font-size:13px;line-height:1.6;margin:0 0 16px">'+esc(description)+'</p><span style="display:inline-block;background:white;color:'+accent+';font-size:12px;font-weight:700;border-radius:'+corner+';padding:10px 14px">'+esc(format.cta)+' →</span>'+restaurantDelivery+'</div>'+(cover?photo(cover,'16/9','Portada no disponible'):'')+'</div>':'')+'</div><div style="padding:clamp(12px,2.5vw,24px)"><div style="display:flex;align-items:end;justify-content:space-between;flex-wrap:wrap;gap:6px"><div><small style="letter-spacing:.1em;font-size:10px;font-weight:700">'+esc(format.section)+'</small><h3 style="font-size:21px;line-height:1.2;margin:4px 0 6px;color:inherit;letter-spacing:-.02em">'+esc(format.heading)+'</h3></div><small style="font-size:11px">'+rows.length+' seleccionados</small></div><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:8px;padding:8px;background:white;border:1px solid #e0e5e9;border-radius:10px;margin:8px 0 14px;color:#475569;font-size:12px"><span style="padding:9px;border:1px solid #d7dce1;border-radius:7px"><i class="bi bi-search me-2" aria-hidden="true"></i>'+esc(format.search)+'</span><span style="padding:9px;border:1px solid #d7dce1;border-radius:7px">Todas las categorías</span></div>'+restaurantCategoryBar+'<div style="display:grid;gap:'+spacing+';grid-template-columns:'+(layout==='list'?'minmax(0,1fr)':'repeat(auto-fit,minmax(min(100%,'+(mobile?'138px':format.width)+'),1fr))')+'">'+(cards||'<div style="padding:30px 16px;text-align:center;color:#475569;background:white;border:1px dashed #cbd5e1;border-radius:14px;grid-column:1/-1">'+emptyIcon+'<strong>Tu catálogo empieza aquí</strong><p class="small mb-0 mt-2">Seleccioná productos en la sección Productos para verlos en esta vista previa.</p></div>')+'</div>'+(rows.length>6?'<p style="margin:12px 0 0;font-size:11px">Mostrando 6 de '+rows.length+' productos seleccionados.</p>':'')+'</div>'+(lowerKeys.length?'<div style="padding:16px;color:#253344;background:#fff;border-top:1px solid #e2e8f0"><strong style="font-size:13px">Información del comercio</strong>'+lowerKeys.map(k=>'<div style="display:flex;justify-content:space-between;gap:8px;font-size:12px;padding:10px 0;border-bottom:1px solid #e2e8f0"><span>'+esc(labels[k])+'</span><span aria-hidden="true">+</span></div>').join('')+'</div>':'')+'<div style="padding:14px 12px;background:#fff;color:#64748b;border-top:1px solid #e2e8f0;text-align:center;font-size:11px">'+esc(name)+' · MATTSYSTEM</div>';
    if(preview.msPreviewMarkup===html)return;preview.msPreviewMarkup=html;
    const oldImages=new Map([...preview.querySelectorAll('[data-preview-src]')].map(img=>[img.dataset.previewSrc,img]));
    const template=document.createElement('template');template.innerHTML=html;
    for(const img of template.content.querySelectorAll('[data-preview-src]')){
      const url=img.dataset.previewSrc,old=oldImages.get(url);if(old){old.style.cssText=img.style.cssText;img.replaceWith(old);continue;}
      img.addEventListener('error',()=>{img.hidden=true;},{once:true});img.src=url;
    }
    preview.replaceChildren(template.content);
  }
  // Private, on-demand gastronomic editor. Drafts never alter public prices or live orders.
  function menuDraftAccess(){return gastroBusiness()&&catalogOwner()&&canModule('delivery');}
  function renderMenuDraft(c){
    if(!menuDraftAccess()||!c?.available)return '';
    const products=Array.isArray(c.products)?c.products:[];
    const options=products.map(p=>'<option value="'+esc(p.id)+'" data-price="'+esc(p.price??'')+'">'+esc(p.name)+(p.category?' · '+esc(p.category):'')+'</option>').join('');
    return '<article class="panel settings-card mb-3" data-menu-draft><div class="d-flex flex-wrap justify-content-between align-items-start gap-2"><div><small class="text-muted">MODALIDAD DEL CATÁLOGO</small><h3>Menú gastronómico</h3><p class="small text-muted mb-2">Elegí catálogo comercial o prepará un menú con variantes por plato.</p></div><span class="badge bg-secondary" data-menu-live>Modalidad sin consultar</span></div><button type="button" class="btn btn-outline-bakery btn-sm" data-menu-action="open">Configurar modalidad y platos</button><div data-menu-body hidden><fieldset data-menu-fields class="border-0 p-0 m-0" style="min-width:0"><div class="border rounded p-3 mb-3"><label class="form-label" for="msMenuType">Tipo de catálogo</label><select class="form-select" id="msMenuType"><option value="commercial">Catálogo comercial</option><option value="gastronomic">Menú gastronómico</option></select><button type="button" class="btn btn-bakery btn-sm mt-2" data-menu-action="type">Guardar modalidad</button><p class="small text-muted mt-2 mb-0">Cambiar el borrador conserva tus productos y configuraciones. Solo se publica cuando confirmás la activación.</p><p class="small mt-2" data-menu-publish-summary></p><button type="button" class="btn btn-outline-success btn-sm" data-menu-action="publish">Publicar modalidad y platos guardados</button><p class="small text-muted mt-2 mb-0">La publicación usa los platos seleccionados en Mi catálogo online. El stock se controla por producto base del inventario, no por ingrediente individual.</p></div><div data-menu-gastro hidden><div class="row g-2 align-items-end mb-3"><div class="col-12 col-md-8"><label class="form-label" for="msMenuProduct">Plato o producto del inventario</label><select class="form-select" id="msMenuProduct"><option value="">Seleccionar plato</option>'+options+'</select></div><div class="col-12 col-md-4"><button type="button" class="btn btn-outline-bakery w-100" data-menu-action="load">Cargar plato</button></div></div><section data-menu-product hidden><div class="border rounded p-3 mb-3"><h4 class="h6 mb-1" data-menu-product-name></h4><p class="small text-muted mb-0">Personalización de este plato. El precio base del inventario no se modifica. Las presentaciones comparten el stock del producto base; para stock independiente, registrá cada producto por separado.</p></div><div class="border rounded p-3 mb-3"><h4 class="h6 mb-1">Elegí cómo ofrecer este plato</h4><p class="small text-muted mb-2" data-menu-format-summary role="status"></p><div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-outline-bakery" data-menu-action="start-variants"><i class="bi bi-layers me-1" aria-hidden="true"></i> Crear presentaciones</button><button type="button" class="btn btn-sm btn-outline-bakery" data-menu-action="start-extras"><i class="bi bi-sliders me-1" aria-hidden="true"></i> Agregar adicionales</button><button type="button" class="btn btn-sm btn-outline-bakery" data-menu-action="pizza-template"><i class="bi bi-pie-chart me-1" aria-hidden="true"></i> Plantilla para pizzas</button></div><div class="row g-2 mt-2" aria-label="Plantillas de personalización"><div class="col-12 col-md-4"><button type="button" class="btn btn-outline-bakery w-100 text-start h-100" data-menu-action="drink-template"><i class="bi bi-cup-hot me-1" aria-hidden="true"></i> <strong>Bebidas</strong><small class="d-block mt-1">Tamaños y adicionales</small></button></div><div class="col-12 col-md-4"><button type="button" class="btn btn-outline-bakery w-100 text-start h-100" data-menu-action="dessert-template"><i class="bi bi-star me-1" aria-hidden="true"></i> <strong>Postres</strong><small class="d-block mt-1">Presentaciones, sabores y coberturas</small></button></div><div class="col-12 col-md-4"><button type="button" class="btn btn-outline-bakery w-100 text-start h-100" data-menu-action="meal-template"><i class="bi bi-list-check me-1" aria-hidden="true"></i> <strong>Plato a elección</strong><small class="d-block mt-1">Opciones obligatorias y extras</small></button></div></div><small class="d-block text-muted mt-2">Las plantillas preparan campos editables, sin asignar precios automáticamente. Disponibles solo para productos sin variantes ni opciones previas. Las opciones comparten el stock del producto base.</small></div><div class="border rounded p-3 mb-3"><div class="d-flex flex-wrap align-items-center justify-content-between gap-2"><h4 class="h6 mb-0">Presentaciones, tamaños y precios</h4><button class="btn btn-sm btn-outline-bakery" type="button" data-menu-action="add-size">+ Variante</button></div><p class="small text-muted mt-2">Asigná el precio completo de cada presentación, por ejemplo clásica, especial o doble. Si no agregás variantes, se utiliza el precio base del producto.</p><div data-menu-sizes></div></div><div class="border rounded p-3 mb-3"><h4 class="h6">Sabores, ingredientes y adicionales</h4><p class="small text-muted">Definí cuántas opciones puede elegir el cliente y cómo se suman los recargos. También sirve para combos, guarniciones y bebidas.</p><div class="d-flex flex-wrap gap-2 mb-2"><button class="btn btn-sm btn-outline-bakery" type="button" data-menu-action="add-flavors">+ Grupo de sabores</button><button class="btn btn-sm btn-outline-bakery" type="button" data-menu-action="add-group">+ Grupo de opciones</button></div><div data-menu-groups></div></div><label class="form-check-label d-block mb-3"><input type="checkbox" class="form-check-input me-2" data-menu-notes> Permitir indicaciones especiales</label><button type="button" class="btn btn-bakery w-100" data-menu-action="save">Guardar borrador del plato</button></section></div></fieldset></div><p class="small text-muted mt-2 mb-0" data-menu-status role="status">La configuración no se publica todavía.</p></article>';
  }
  function preparationCashierAccess(){
    return menuDraftAccess()&&user()?.license?.valid===true&&canModule('products');
  }
  function preparationPanelAccess(panel){
    if(!panel||!menuDraftAccess())return false;
    if(panel.dataset.preparationPanel==='cashier'){
      return preparationCashierAccess()&&directOrdersPage&&!directKitchenPage&&!directDispatchPage&&currentModule==='delivery'&&$('#page-erp')?.classList.contains('active')===true&&!!panel.closest('#erpContent');
    }
    return canConfigureCatalog()&&catalogPageActive();
  }
  function renderPreparationSettings(c,location='catalog'){
    if(!menuDraftAccess()||!c?.available||(location==='cashier'&&!preparationCashierAccess()))return '';
    return '<article class="panel settings-card mb-3" data-preparation-panel="'+(location==='cashier'?'cashier':'catalog')+'"><div class="d-flex flex-wrap justify-content-between gap-2 align-items-start"><div><small class="text-muted">ORGANIZACIÓN DE PEDIDOS</small><h3 class="mb-1">Áreas de preparación</h3><p class="small text-muted mb-2">Separá los alimentos, las bebidas y los artículos de entrega directa. Solo cocina recibe los platos que debe preparar.</p></div><button type="button" class="btn btn-sm btn-outline-bakery" data-preparation-action="load">Configurar áreas</button></div><div data-preparation-status role="status" class="small text-muted mt-2"></div><div data-preparation-body hidden></div></article>';
  }
  function renderPreparationProducts(panel,data){
    const body=$('[data-preparation-body]',panel),products=Array.isArray(data.products)?data.products:[];
    const areas=[['unassigned','Sin asignar (cocina)'],['kitchen','Cocina / alimentos'],['bar','Barra / bebidas preparadas'],['dispatch','Sin preparación / entrega directa']];
    panel.msPreparationData=data;
    body.innerHTML='<div class="border rounded p-3 mt-2"><label class="form-check-label"><input type="checkbox" class="form-check-input me-2" data-preparation-enabled '+(data.enabled===true?'checked':'')+'> Separar las áreas de preparación</label><p class="small text-muted mt-2">Solo afecta pedidos nuevos. Los artículos sin clasificar se envían a cocina para evitar omisiones. Caja prepara bebidas y entrega directa.</p><label class="form-label small w-100">Buscar producto<input type="search" class="form-control form-control-sm" data-preparation-search placeholder="Nombre o categoría"></label><div style="max-height:340px;overflow:auto">'+products.map(p=>'<div class="d-flex flex-wrap align-items-center justify-content-between gap-2 border-bottom py-2" data-preparation-row><div style="min-width:0;flex:1 1 150px;overflow-wrap:anywhere"><strong>'+esc(p.name)+'</strong><small class="d-block text-muted">'+esc(p.category||'Sin categoría')+'</small></div><select class="form-select form-select-sm" style="width:min(100%,200px)" aria-label="Área de '+esc(p.name)+'" data-preparation-product="'+esc(p.id)+'" data-original-area="'+esc(p.area)+'">'+areas.map(([value,label])=>'<option value="'+value+'" '+(p.area===value?'selected':'')+'>'+label+'</option>').join('')+'</select></div>').join('')+(products.length?'':'<p class="small text-muted">No hay productos activos.</p>')+'</div><button type="button" class="btn btn-bakery btn-sm mt-3" data-preparation-action="save">Guardar áreas</button></div>';
    body.hidden=false;
  }
  async function handlePreparationClick(button){
    const panel=button.closest('[data-preparation-panel]');
    if(!preparationPanelAccess(panel)||panel.msPreparationBusy)return;
    const scope=erpScope(),status=$('[data-preparation-status]',panel),body=$('[data-preparation-body]',panel),action=button.dataset.preparationAction;
    if(!['load','save'].includes(action))return;
    if(action==='save'&&!panel.msPreparationData)return;
    const changes=action==='save'?{enabled:$('[data-preparation-enabled]',panel).checked,products:[...panel.querySelectorAll('[data-preparation-product]')].filter(select=>select.value!==select.dataset.originalArea).map(select=>({id:select.dataset.preparationProduct,area:select.value}))}:null;
    if(changes&&changes.products.length>500){status.textContent='Guardá hasta 500 cambios a la vez.';return;}
    panel.msPreparationBusy=true;button.disabled=true;status.textContent=action==='save'?'Guardando…':'Cargando productos…';
    const controls=[...body.querySelectorAll('input,select,button')];controls.forEach(el=>el.disabled=true);
    try{
      const result=await window.PanaderiaAuth.api('/api/business/catalog-preparation',changes?{method:'POST',body:JSON.stringify(changes)}:{method:'GET'});
      if(scope!==erpScope()||!panel.isConnected||!preparationPanelAccess(panel))return;
      renderPreparationProducts(panel,result);status.textContent=(action==='save'?'Áreas guardadas. ':'')+Number(result.unassigned||0)+' productos sin asignar.';
      if(panel.dataset.preparationPanel==='cashier'&&cache.delivery&&Array.isArray(result.products)){
        const byId=new Map(result.products.map(p=>[String(p.id),p.area]));
        cache.delivery.products=(cache.delivery.products||[]).map(p=>{const area=byId.get(String(p.id));return {...p,preparation_area:area||p.preparation_area,requires_kitchen:result.enabled!==true||!['bar','dispatch'].includes(area)};});
        const form=$('[data-pos-form]');if(form&&form.isConnected)updateQuickOrder(form);
      }
    }catch(error){if(scope===erpScope()&&panel.isConnected)status.textContent=error.message||'No se pudieron cargar o guardar las áreas.';}
    finally{panel.msPreparationBusy=false;button.disabled=false;controls.forEach(el=>el.disabled=false);}
  }
  const menuNewId=()=>Array.from(crypto.getRandomValues(new Uint32Array(3)),n=>n.toString(16).padStart(8,'0')).join('');
  function menuInput(key,label,value,max,type='text',min=0){
    return '<label class="form-label w-100 mb-0 small">'+esc(label)+'<input class="form-control form-control-sm" data-menu-value="'+key+'" type="'+type+'" '+(type==='number'?'min="'+min+'" max="'+max+'" step="1" inputmode="numeric"':'maxlength="'+max+'"')+' value="'+esc(value??'')+'"></label>';
  }
  function menuSelect(key,label,value,choices){
    return '<label class="form-label w-100 mb-0 small">'+esc(label)+'<select class="form-select form-select-sm" data-menu-value="'+key+'">'+choices.map(([v,n])=>'<option value="'+v+'" '+(v===value?'selected':'')+'>'+esc(n)+'</option>').join('')+'</select></label>';
  }
  function menuAvailable(value){return '<label class="form-check-label small"><input type="checkbox" class="form-check-input me-1" data-menu-value="available" '+(value===true?'checked':'')+'> Disponible</label>';}
  const pizzaBorderGroupId='ms-pizza-border-paid-v2';
  function renderMenuSpec(panel,spec){
    const col=(body,classes='col-12 col-md-6')=>'<div class="'+classes+'">'+body+'</div>';
    const remove=(action,label)=>'<button type="button" class="btn btn-sm btn-outline-danger" data-menu-action="'+action+'">'+esc(label)+'</button>';
    const sizes=spec.sizes||[],groups=spec.groups||[];
    $('[data-menu-sizes]',panel).innerHTML=sizes.map(s=>'<div data-menu-size="'+esc(s.id)+'" class="border rounded p-2 mb-2"><div class="row g-2">'+col(menuInput('label','Nombre de la presentación',s.label,60))+col(menuInput('price','Precio de la presentación (Gs.)',s.price,1000000000,'number',1))+col(menuInput('maxFlavors','Máximo de sabores',s.maxFlavors,4,'number',1))+col('<div class="d-flex flex-wrap gap-2 align-items-center justify-content-between pt-1">'+menuAvailable(s.available)+remove('remove-size','Quitar tamaño')+'</div>')+'</div></div>').join('')||'<p class="small text-muted mb-0">Sin tamaños adicionales.</p>';
    $('[data-menu-groups]',panel).innerHTML=groups.map(g=>{
      if(g.id===pizzaBorderGroupId||g.id==='ms-pizza-border-free-v1'){
        const hidden=(key,value)=>'<input type="hidden" data-menu-value="'+key+'" value="'+esc(value)+'">';
        const legacy=g.id==='ms-pizza-border-free-v1',withBorder=g.options.find(o=>o.id==='with-border')||{extra:0,bySize:{}};
        return '<div data-menu-group="'+esc(g.id)+'" class="border rounded p-3 mb-3"><h4 class="h6 mb-1">Borde de la pizza</h4><p class="small text-muted mb-2">'+(legacy?'La configuración anterior conserva el borde gratuito hasta que decidas cambiarla.':'Sin borde no tiene costo. Configurá el recargo de borde por tamaño.')+'</p>'+hidden('label','Borde')+hidden('kind','options')+hidden('min',1)+hidden('max',1)+hidden('pricing','sum')+'<div data-menu-option="with-border" class="border rounded p-2 mb-2">'+hidden('label','Con borde')+'<input type="checkbox" hidden checked data-menu-value="available">'+(legacy?hidden('extra',0)+'<button type="button" class="btn btn-sm btn-outline-bakery" data-menu-action="pizza-paid-border">Configurar borde con costo</button>':menuInput('extra','Recargo general (Gs.)',withBorder.extra,1000000000,'number',0)+'<div class="row g-2 mt-2">'+sizes.map((s,i)=>col('<label class="form-label w-100 small mb-0">'+esc(s.label||'Tamaño '+(i+1))+'<input type="number" min="0" max="1000000000" step="1" inputmode="numeric" data-menu-size-ref="'+esc(s.id)+'" class="form-control form-control-sm" placeholder="Recargo general" value="'+esc(withBorder.bySize?.[s.id]??'')+'"></label>')).join('')+'</div>')+'</div><div data-menu-option="without-border" class="d-flex justify-content-between border-top py-2"><strong class="small">Sin borde</strong><span class="small text-muted">Gs. 0</span>'+hidden('label','Sin borde')+hidden('extra',0)+'<input type="checkbox" hidden checked data-menu-value="available"></div></div>';
      }
      const options=(g.options||[]).map(o=>'<div data-menu-option="'+esc(o.id)+'" class="border rounded p-2 mt-2"><div class="row g-2">'+col(menuInput('label','Nombre de la opción',o.label,80))+col(menuInput('extra','Recargo general (Gs.)',o.extra,1000000000,'number'))+'</div><div class="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2">'+menuAvailable(o.available)+remove('remove-option','Quitar opción')+'</div>'+(sizes.length?'<details class="mt-2"><summary class="small">Recargos por tamaño (opcional)</summary><div class="row g-2 mt-1">'+sizes.map((s,i)=>col('<label class="form-label w-100 small mb-0">'+esc(s.label||'Tamaño '+(i+1))+'<input type="number" min="0" max="1000000000" step="1" inputmode="numeric" data-menu-size-ref="'+esc(s.id)+'" class="form-control form-control-sm" placeholder="Recargo general" value="'+esc(o.bySize?.[s.id]??'')+'"></label>')).join('')+'</div></details>':'')+'</div>').join('');
      return '<div data-menu-group="'+esc(g.id)+'" class="border rounded p-3 mb-3"><div class="row g-2">'+col(menuInput('label','Nombre del grupo',g.label,80))+col(menuSelect('kind','Tipo de selección',g.kind,[['flavors','Sabores combinables'],['options','Opciones y adicionales']]))+col(menuInput('min','Mínimo de opciones',g.min,20,'number'))+col(menuInput('max','Máximo de opciones',g.max,20,'number',1))+col(menuSelect('pricing','Cómo calcular los recargos',g.pricing,[['sum','Sumar recargos'],['max','Cobrar solo el mayor recargo']]),'col-12')+'</div><div class="d-flex justify-content-between align-items-center flex-wrap gap-2 mt-3"><strong class="small">Opciones del grupo</strong>'+remove('remove-group','Quitar grupo')+'</div><div data-menu-options>'+options+'</div><button type="button" class="btn btn-sm btn-outline-bakery mt-2" data-menu-action="add-option">+ Opción</button></div>';
    }).join('')||'<p class="small text-muted mb-0">Sin grupos de personalización.</p>';
    $('[data-menu-notes]',panel).checked=spec.allowNotes===true;
    for(const templateButton of panel.querySelectorAll('[data-menu-action$="-template"]'))templateButton.disabled=!!(sizes.length||groups.length);
    const summary=$('[data-menu-format-summary]',panel);if(summary)summary.textContent=sizes.length||groups.length?(sizes.length?sizes.length+' presentaciones':'Precio único')+' · '+(groups.length?groups.length+' grupos de opciones':'Sin adicionales'):'Precio único del inventario · sin variantes ni adicionales.';
  }
  function readMenuSpec(panel,strict=false){
    const val=(row,key)=>$('[data-menu-value="'+key+'"]',row)?.value??'';
    const checked=(row,key)=>$('[data-menu-value="'+key+'"]',row)?.checked===true;
    const num=(v,label)=>{if(!strict)return v;if(!/^[0-9]+$/.test(v)||!Number.isSafeInteger(Number(v)))throw Error('Ingresá un número entero válido en '+label+'.');return Number(v);};
    const sizes=[...panel.querySelectorAll('[data-menu-size]')].map(row=>({id:row.dataset.menuSize,label:val(row,'label').trim(),price:num(val(row,'price'),'precio del tamaño'),maxFlavors:num(val(row,'maxFlavors'),'máximo de sabores'),available:checked(row,'available')}));
    const groups=[...panel.querySelectorAll('[data-menu-group]')].map(row=>({id:row.dataset.menuGroup,label:val(row,'label').trim(),kind:val(row,'kind'),min:num(val(row,'min'),'mínimo'),max:num(val(row,'max'),'máximo'),pricing:val(row,'pricing'),options:[...row.querySelectorAll('[data-menu-option]')].map(o=>({id:o.dataset.menuOption,label:val(o,'label').trim(),extra:num(val(o,'extra'),'recargo general'),available:checked(o,'available'),bySize:Object.fromEntries([...o.querySelectorAll('[data-menu-size-ref]')].filter(i=>i.value!=='').map(i=>[i.dataset.menuSizeRef,num(i.value,'recargo por tamaño')]))}))}));
    return {sizes,groups,allowNotes:$('[data-menu-notes]',panel).checked};
  }
  function menuReusableTemplate(action,newId){
    const size=(label,maxFlavors='1')=>({id:newId(),label,price:'',maxFlavors,available:true});
    const option=()=>({id:newId(),label:'',extra:'0',bySize:{},available:true});
    const group=(label,kind,min,max,count)=>({id:newId(),label,kind,min:String(min),max:String(max),pricing:'sum',options:Array.from({length:count},option)});
    if(action==='drink-template')return {sizes:['Chica','Mediana','Grande'].map(label=>size(label)),groups:[group('Adicionales','options',0,2,2)],allowNotes:true};
    if(action==='dessert-template')return {sizes:[size('Individual'),size('Para compartir','2')],groups:[group('Sabores','flavors',1,2,2),group('Coberturas','options',0,2,2)],allowNotes:true};
    if(action==='meal-template')return {sizes:[],groups:[group('Elección principal','options',1,1,2),group('Acompañamiento','options',1,1,2),group('Adicionales','options',0,2,2)],allowNotes:true};
    return null;
  }
  function editMenuStructure(panel,button,action){
    const spec=readMenuSpec(panel),sizeId=button.closest('[data-menu-size]')?.dataset.menuSize,groupId=button.closest('[data-menu-group]')?.dataset.menuGroup,optionId=button.closest('[data-menu-option]')?.dataset.menuOption;
    const group=spec.groups.find(g=>g.id===groupId),newOption=()=>({id:menuNewId(),label:'',extra:'0',bySize:{},available:true});
    if(action==='pizza-template'){
      if(spec.sizes.length||spec.groups.length)throw Error('La plantilla requiere un plato sin configuraciones previas.');
      spec.sizes=[['Personal · 4 porciones','1'],['Mediana · 6 porciones','2'],['Grande · 8 porciones','2'],['Familiar · 12 porciones','2']].map(([label,maxFlavors])=>({id:menuNewId(),label,price:'',maxFlavors,available:true}));
      spec.groups=[{id:pizzaBorderGroupId,label:'Borde',kind:'options',min:'1',max:'1',pricing:'sum',options:[{id:'with-border',label:'Con borde',extra:'0',bySize:{},available:true},{id:'without-border',label:'Sin borde',extra:'0',bySize:{},available:true}]},{id:menuNewId(),label:'Sabores',kind:'flavors',min:'1',max:'2',pricing:'max',options:Array.from({length:4},newOption)}];spec.allowNotes=true;
    }
    else if(['drink-template','dessert-template','meal-template'].includes(action)){
      if(spec.sizes.length||spec.groups.length)throw Error('La plantilla requiere un producto sin configuraciones previas.');
      Object.assign(spec,menuReusableTemplate(action,menuNewId));
    }
    else if(action==='pizza-paid-border'&&group?.id==='ms-pizza-border-free-v1'){group.id=pizzaBorderGroupId;const o=group.options.find(x=>x.id==='with-border');o.extra='0';o.bySize={};}
    else if(action==='start-variants'){if(spec.sizes.length>=8)throw Error('Podés guardar hasta 8 presentaciones por plato.');const count=spec.sizes.length?1:2;for(let i=0;i<count;i++)spec.sizes.push({id:menuNewId(),label:'',price:panel.dataset.basePrice||'',maxFlavors:'1',available:true});}
    else if(action==='start-extras'){if(spec.groups.length>=6)throw Error('Podés guardar hasta 6 grupos.');spec.groups.push({id:menuNewId(),label:'Adicionales',kind:'options',min:'0',max:'1',pricing:'sum',options:[newOption()]});}
    else if(action==='add-size'){if(spec.sizes.length>=8)throw Error('Podés guardar hasta 8 tamaños por plato.');spec.sizes.push({id:menuNewId(),label:'',price:panel.dataset.basePrice||'',maxFlavors:'1',available:true});}
    else if(action==='remove-size'){spec.sizes=spec.sizes.filter(s=>s.id!==sizeId);for(const g of spec.groups)for(const o of g.options)delete o.bySize[sizeId];}
    else if(action==='add-flavors'||action==='add-group'){if(spec.groups.length>=6)throw Error('Podés guardar hasta 6 grupos.');const flavors=action==='add-flavors';if(flavors&&spec.groups.some(g=>g.kind==='flavors'))throw Error('Ya existe un grupo de sabores.');spec.groups.push({id:menuNewId(),label:flavors?'Sabores':'',kind:flavors?'flavors':'options',min:flavors?'1':'0',max:'1',pricing:flavors?'max':'sum',options:[newOption()]});}
    else if(action==='remove-group')spec.groups=spec.groups.filter(g=>g.id!==groupId);
    else if(action==='add-option'&&group){if(group.options.length>=20)throw Error('Podés guardar hasta 20 opciones por grupo.');group.options.push(newOption());}
    else if(action==='remove-option'&&group){group.options=group.options.filter(o=>o.id!==optionId);}
    else return;
    renderMenuSpec(panel,spec);panel.dataset.dirty='true';$('[data-menu-status]',panel).textContent='Cambios sin guardar.';
    if(action==='pizza-template'){ $('[data-menu-status]',panel).textContent='Plantilla preparada. Completá los cuatro precios y nombres de los sabores antes de guardar.';panel.querySelector('[data-menu-size] [data-menu-value="price"]')?.focus();}
    if(['drink-template','dessert-template','meal-template'].includes(action)){
      $('[data-menu-status]',panel).textContent='Plantilla preparada. Completá los nombres de las opciones, precios y recargos reales antes de guardar el borrador.';
      (panel.querySelector('[data-menu-size] [data-menu-value="price"]')||panel.querySelector('[data-menu-option] [data-menu-value="label"]'))?.focus();
    }
    if(action==='start-variants')panel.querySelector('[data-menu-sizes] [data-menu-size]:last-child [data-menu-value="label"]')?.focus();
    if(action==='start-extras')panel.querySelector('[data-menu-groups] [data-menu-group]:last-child [data-menu-option] [data-menu-value="label"]')?.focus();
  }
  async function handleMenuDraftClick(event){
    const button=event.target.closest('[data-menu-action]'),panel=button?.closest('[data-menu-draft]');
    if(!panel||!menuDraftAccess()||panel.dataset.busy==='true')return;
    const action=button.dataset.menuAction,status=$('[data-menu-status]',panel),scope=erpScope();
    const valid=()=>panel.isConnected&&scope===erpScope()&&menuDraftAccess();
    const mode=$('#msMenuType',panel),product=$('#msMenuProduct',panel),editor=$('[data-menu-product]',panel),fields=$('[data-menu-fields]',panel);
    if(!['open','type','load','save','publish'].includes(action)){
      if(!editor.hidden)try{editMenuStructure(panel,button,action);}catch(error){status.textContent=error.message;}
      return;
    }
    if(action==='load'&&!product.value){status.textContent='Seleccioná un plato.';return;}
    if(action==='save'&&(editor.hidden||!panel.dataset.loadedKey||mode.value!=='gastronomic'))return;
    if((action==='load'||action==='type'&&mode.value==='commercial')&&panel.dataset.dirty==='true'&&!window.confirm('Hay cambios sin guardar. ¿Descartarlos?'))return;
    if(action==='publish'){
      if(panel.dataset.dirty==='true'){status.textContent='Guardá primero los cambios del plato.';return;}
      if(mode.value!==panel.dataset.savedType){status.textContent='Guardá primero la modalidad elegida.';return;}
      if(!window.confirm('¿Publicar la modalidad y los platos guardados en el catálogo? Los pedidos anteriores conservarán sus detalles e importes.'))return;
    }
    panel.dataset.busy='true';fields.disabled=true;button.disabled=true;status.textContent='Consultando menú…';
    try{
      const endpoint='/api/business/catalog-menu-draft';
      let result;
      if(action==='open')result=await window.PanaderiaAuth.api(endpoint,{method:'GET'});
      if(action==='type')result=await window.PanaderiaAuth.api(endpoint,{method:'POST',body:JSON.stringify({action:'type',type:mode.value})});
      if(action==='publish')result=await window.PanaderiaAuth.api(endpoint,{method:'POST',body:JSON.stringify({action:'publish',confirmed:true})});
      if(action==='load'){if(mode.value!=='gastronomic')throw Error('Guardá primero la modalidad gastronómica.');const key=product.value;result=await window.PanaderiaAuth.api(endpoint+'?key='+encodeURIComponent(key),{method:'GET'});if(result?.key!==key)throw Error('No se pudo identificar el plato.');}
      if(action==='save'){const key=panel.dataset.loadedKey,spec=readMenuSpec(panel,true);result=await window.PanaderiaAuth.api(endpoint,{method:'POST',body:JSON.stringify({action:'product',key,spec})});if(result?.key!==key)throw Error('No se pudo verificar el plato guardado.');}
      if(!valid())return;
      if(!result||!['commercial','gastronomic'].includes(result.type)||result.draftOnly!==true)throw Error('No se pudo verificar el borrador.');
      panel.dataset.savedType=result.type;mode.value=result.type;$('[data-menu-gastro]',panel).hidden=result.type!=='gastronomic';
      const live=result.liveType==='gastronomic'?'gastronomic':'commercial',liveLabel=$('[data-menu-live]',panel);
      liveLabel.textContent=live==='gastronomic'?'Menú gastronómico activo':'Catálogo comercial activo';liveLabel.className='badge '+(live==='gastronomic'?'bg-success':'bg-secondary');
      $('[data-menu-publish-summary]',panel).textContent=Number(result.draftCount||0)+' platos guardados · '+Number(result.publishedCount||0)+' con variantes publicadas.';
      if(action==='publish'){status.textContent='Modalidad publicada correctamente. Actualizá Pedidos y entregas para ver la central y cocina.';}
      if(action==='open'){$('[data-menu-body]',panel).hidden=false;button.hidden=true;status.textContent='Modalidad actual cargada.';}
      if(action==='type'){if(result.type==='commercial'){editor.hidden=true;delete panel.dataset.loadedKey;delete panel.dataset.dirty;}status.textContent='Modalidad guardada como borrador privado.';}
      if(action==='load'){if(result.type!=='gastronomic')throw Error('Elegí la modalidad gastronómica.');panel.dataset.loadedKey=result.key;panel.dataset.basePrice=product.selectedOptions[0]?.dataset.price||'';$('[data-menu-product-name]',panel).textContent=product.selectedOptions[0]?.textContent||'Plato';renderMenuSpec(panel,result.spec||{sizes:[],groups:[],allowNotes:true});editor.hidden=false;delete panel.dataset.dirty;status.textContent=result.spec?'Borrador guardado cargado.':'Nuevo borrador del plato.';}
      if(action==='save'){renderMenuSpec(panel,result.spec);delete panel.dataset.dirty;status.textContent='Borrador del plato guardado. Publicá los cambios cuando estén listos.';}
    }catch(error){if(valid())status.textContent=error.message||'No se pudo guardar la configuración.';}
    finally{fields.disabled=false;button.disabled=false;delete panel.dataset.busy;}
  }
  function markMenuDraftDirty(event){
    const editor=event.target.closest('[data-menu-product]'),panel=editor?.closest('[data-menu-draft]');
    if(panel&&menuDraftAccess()&&!editor.hidden){panel.dataset.dirty='true';$('[data-menu-status]',panel).textContent='Cambios sin guardar.';}
  }
  function canConfigureCatalog(){return catalogOwner()&&user()?.businessConfig?.catalogEnabled===true&&user()?.license?.valid===true&&canModule('products')&&Array.isArray(user()?.license?.modules)&&user().license.modules.includes('products');}
  function catalogPageActive(){return $('#page-catalogo')?.classList.contains('active')===true;}
  let cartaRevision=0,cartaData=null,cartaDataScope=null,cartaOrderShortcut=null;
  function cartaAllowed(){const u=user();return gastroBusiness()&&canModule('delivery')&&canDeliveryOffice()&&!u?.isPlatformAdmin&&!u?.is_platform_admin;}
  function cartaActive(){return $('#page-carta')?.classList.contains('active')===true;}
  function safeCartaImage(value){return typeof value==='string'&&value.length<=2000000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(value)?value:'';}
  function cartaCanOrder(){return activeBranchId!=='all'&&(allowed('delivery.manage')||allowed('delivery.waiter'));}
  function installCartaLayout(){
    if($('#msCartaLayout'))return;
    const style=document.createElement('style');style.id='msCartaLayout';
    style.textContent=`
      #cartaPageContent .ms-carta-view,#msCartaCustomerDialog .ms-carta-view{max-width:1100px;margin:0 auto;padding:12px;min-width:0}
      #cartaPageContent .ms-carta-hero,#msCartaCustomerDialog .ms-carta-hero{display:flex;gap:12px;align-items:center;padding:12px 0;margin:0 0 12px}
      #cartaPageContent .ms-carta-logo,#cartaPageContent .ms-carta-initials{width:52px;height:52px;flex:0 0 52px;object-fit:contain;border-radius:10px}
      #cartaPageContent .ms-carta-hero h1,#msCartaCustomerDialog .ms-carta-hero h1{font-size:clamp(20px,4vw,30px);margin:0;overflow-wrap:anywhere}
      #cartaPageContent .ms-carta-filters,#msCartaCustomerDialog .ms-carta-filters{display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr);gap:8px;margin-bottom:12px}
      #cartaPageContent .ms-carta-filters>* ,#msCartaCustomerDialog .ms-carta-filters>*{min-width:0;width:100%}
      #cartaPageContent .ms-carta-grid,#msCartaCustomerDialog .ms-carta-grid{display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;gap:10px!important}
      #cartaPageContent .ms-carta-card,#msCartaCustomerDialog .ms-carta-card{position:relative;display:flex!important;flex-direction:column;gap:6px!important;min-width:0;padding:10px!important;border:1px solid rgba(128,128,128,.25);border-radius:12px!important}
      #cartaPageContent .ms-carta-card[hidden],#msCartaCustomerDialog .ms-carta-card[hidden],#cartaPageContent .ms-carta-group[hidden],#msCartaCustomerDialog .ms-carta-group[hidden]{display:none!important}
      .ms-carta-photo{display:block;position:relative;aspect-ratio:4/3;flex:none;width:100%;overflow:hidden;border-radius:8px;background:rgba(128,128,128,.13)}
      #cartaPageContent .ms-carta-photo img,#msCartaCustomerDialog .ms-carta-photo img{position:absolute;inset:0;width:100%!important;height:100%!important;max-height:none!important;object-fit:cover;margin:0!important}
      .ms-carta-photo img[hidden]{display:none!important}
      #cartaPageContent .ms-carta-card h3,#msCartaCustomerDialog .ms-carta-card h3{font-size:16px!important;margin:0!important;overflow-wrap:anywhere}
      .ms-carta-description{font-size:12px;line-height:1.4;opacity:.85;margin:0!important;overflow-wrap:anywhere}
      .ms-carta-price{font-weight:800!important;text-align:left!important;font-size:15px!important}
      .ms-carta-actions{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-top:auto}
      .ms-carta-actions button{min-height:36px;white-space:normal}
      #msCartaCustomerDialog{overflow:auto;overscroll-behavior:contain;touch-action:pan-y;max-height:100dvh;scrollbar-gutter:stable}
      #msCartaCustomerDialog .ms-carta-view{background:#fffcf4;color:#28251f;border-radius:12px}
      #msCartaCustomerDialog .ms-carta-price{color:var(--carta-accent)}
      #msCartaCustomerDialog .ms-carta-group-title{color:var(--carta-accent);font-size:20px;margin:18px 0 8px}
      @media(min-width:780px){#cartaPageContent .ms-carta-grid,#msCartaCustomerDialog .ms-carta-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}}
      @media(max-width:340px){#cartaPageContent .ms-carta-grid,#msCartaCustomerDialog .ms-carta-grid{grid-template-columns:minmax(0,1fr)!important}}
    `;document.head.append(style);
  }
  function cartaProductCards(data,displayOnly=false){
    const products=Array.isArray(data.products)?data.products:[],published=new Map((data.published?.products||[]).map(p=>[String(p.id),p])),details=new Map((data.details||[]).map(p=>[String(p.id),p]));
    return products.map(p=>{
      const d=details.get(String(p.id)),live=published.get(String(p.id)),category=String(p.category||'Sin categoría'),spec=d?.menuSpec||live?.menuSpec;
      const sizes=Array.isArray(spec?.sizes)?spec.sizes.filter(s=>s.available===true&&Number.isFinite(Number(s.price))):[];
      const available=(p.stock_mode==='unlimited'||Number(p.stock)>0)&&p.catalog_available!==false&&(!spec?.sizes?.length||sizes.length>0);
      const options=!!(sizes.length||spec?.groups?.some(g=>g.options?.some(o=>o.available===true))||spec?.allowNotes);
      const price=sizes.length?'Desde '+money(Math.min(...sizes.map(s=>Number(s.price)))):money(p.sale_price??live?.price??0);
      const description=d?.description||live?.description||'';
      const choices=(spec?.groups||[]).filter(g=>g.options?.some(o=>o.available===true)).map(g=>'<p class="small mb-1"><strong>'+esc(g.label)+':</strong> '+g.options.filter(o=>o.available===true).map(o=>esc(o.label)+(Object.keys(o.bySize||{}).length?' (según tamaño)':Number(o.extra)>0?' (+'+money(o.extra)+')':'')).join(' · ')+'</p>').join('');
      const variants=sizes.map(v=>'<p class="small mb-1">'+esc(v.label)+' · '+money(v.price)+'</p>').join('');
      const detail=variants||choices?'<details class="small"><summary>Opciones disponibles</summary>'+variants+choices+'</details>':'';

      return '<article class="ms-carta-card" data-carta-product data-name="'+esc(p.name+' '+description)+'" data-category="'+esc(category)+'">'+(d?.hasImage?'<div class="ms-carta-photo"><img data-carta-asset="'+esc(p.id)+'" width="480" height="360" alt="'+esc(p.name)+'" decoding="async" hidden></div>':'')+'<h3>'+esc(p.name)+'</h3>'+(description?'<p class="ms-carta-description">'+esc(description)+'</p>':'')+(displayOnly?(variants?'<div class="ms-tv-variants">'+variants+'</div>':''):detail)+'<div class="ms-carta-actions"><strong class="ms-carta-price">'+price+'</strong>'+(!displayOnly&&cartaCanOrder()&&available?'<button class="btn btn-sm btn-bakery" type="button" data-carta-order-product="'+esc(p.id)+'">'+(options?'Elegir':'Agregar')+'</button>':!available?'<small class="text-muted">Sin stock</small>':'')+'</div></article>';
    }).join('');
  }
  function cartaPresentationHTML(data,customer=false){
    const brand=data.brand||{},name=String(brand.name||'Mi negocio'),logo=safeCartaImage(brand.logo);
    const categories=[...new Set((data.products||[]).map(p=>String(p.category||'Sin categoría')))];
    return '<div class="ms-carta-view"><header class="ms-carta-hero">'+(logo?'<img class="ms-carta-logo" src="'+esc(logo)+'" alt="Logo de '+esc(name)+'">':'<span class="ms-carta-initials" aria-hidden="true">'+esc(name.split(/\s+/).slice(0,2).map(s=>s[0]||'').join('').toUpperCase())+'</span>')+'<h1'+(customer?' id="msCartaTitle"':'')+'>'+esc(name)+'</h1></header><div class="ms-carta-filters"><input class="form-control" type="search" data-carta-search placeholder="Buscar en la carta" aria-label="Buscar en la carta"><select class="form-select" data-carta-category aria-label="Categoría"><option value="">Todas</option>'+categories.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('')+'</select></div>'+categories.map(c=>'<section class="ms-carta-group" data-carta-group><h2 class="ms-carta-group-title">'+esc(c)+'</h2><div class="ms-carta-grid">'+cartaProductCards({...data,products:(data.products||[]).filter(p=>String(p.category||'Sin categoría')===c)})+'</div></section>').join('')+'<p data-carta-empty '+((data.products||[]).length?'hidden':'')+'>No hay productos para mostrar.</p></div>';
  }
  let cartaPageObserver=null;
  function loadCartaImages(panel,valid,root=null,imageCache=null){
    const images=[...panel.querySelectorAll('[data-carta-asset]')];let pending=[],running=0;const requested=new Set();
    const apply=(image,src)=>{if(!valid()||!src)return;image.onload=()=>{if(valid())image.hidden=false;};image.src=src;if(image.complete&&image.naturalWidth>0&&valid())image.hidden=false;};
    const remember=(key,src)=>{if(!imageCache||!src)return;imageCache.delete(key);imageCache.set(key,{src,at:Date.now()});let size=[...imageCache.values()].reduce((n,e)=>n+e.src.length,0);while(imageCache.size>40||size>8000000){const key=imageCache.keys().next().value,entry=imageCache.get(key);size-=entry.src.length;imageCache.delete(key);}};
    const pump=()=>{while(valid()&&running<3&&pending.length){const image=pending.shift(),key=image.dataset.cartaAsset,cached=imageCache?.get(key);if(cached&&Date.now()-cached.at<300000){apply(image,cached.src);continue;}running++;api('delivery','GET',undefined,'cartaAsset='+encodeURIComponent(key)).then(result=>{const src=safeCartaImage(result?.image);if(valid()&&src){remember(key,src);apply(image,src);}}).catch(()=>{}).finally(()=>{running--;pump();});}};
    const request=image=>{if(requested.has(image))return;requested.add(image);pending.push(image);pump();};
    if(typeof IntersectionObserver==='function'){
      const observer=new IntersectionObserver(entries=>{for(const entry of entries)if(entry.isIntersecting){observer.unobserve(entry.target);const image=entry.target.querySelector('[data-carta-asset]');if(image)request(image);}},{root,rootMargin:'200px'});
      images.forEach(img=>observer.observe(img.parentElement));return observer;
    }
    images.forEach(request);return null;
  }
  function closeCartaPresentation(){
    const dialog=$('#msCartaCustomerDialog');if(!dialog)return;
    if(dialog.open)dialog.close();
    dialog.remove();
  }
  function openCartaPresentation(){
    if(!cartaAllowed()||!cartaActive()||!cartaData||cartaDataScope!==erpScope())return;
    closeCartaPresentation();
    const data=cartaData,scope=erpScope(),revision=cartaRevision,dialog=document.createElement('dialog');
    dialog.id='msCartaCustomerDialog';dialog.className='ms-carta-customer';dialog.setAttribute('aria-labelledby','msCartaTitle');
    const color=/^#[0-9a-f]{6}$/i.test(data.brand?.color||'')?data.brand.color:'#176b65';
    dialog.style.setProperty('--carta-accent',color);
    installCartaLayout();
    dialog.innerHTML='<div class="ms-carta-top"><span>Carta</span><div class="d-flex flex-wrap gap-2">'+(cartaCanOrder()?'<button type="button" data-carta-create-order aria-label="Crear pedido">Nuevo pedido</button>':'')+'<button type="button" data-carta-close aria-label="Cerrar carta">Cerrar ×</button></div></div>'+cartaPresentationHTML(data,true);
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.appendChild(dialog);
    if(typeof dialog.showModal!=='function'){dialog.remove();window.alert('Este navegador no admite la vista independiente de la carta.');return;}
    dialog.showModal();
    const valid=()=>dialog.isConnected&&dialog.open&&scope===erpScope()&&revision===cartaRevision&&cartaAllowed()&&cartaActive();
    const observer=loadCartaImages(dialog,valid,dialog);
    dialog.addEventListener('close',()=>observer?.disconnect(),{once:true});
  }
  async function loadCartaPage(){
    const content=$('#cartaPageContent');if(!content)return;
    const revision=++cartaRevision,scope=erpScope(),branch=activeBranchId;
    closeCartaPresentation();cartaPageObserver?.disconnect();cartaPageObserver=null;cartaData=null;cartaDataScope=null;
    if(!cartaAllowed()||!cartaActive()){content.replaceChildren();return;}
    const valid=()=>revision===cartaRevision&&scope===erpScope()&&branch===activeBranchId&&cartaAllowed()&&cartaActive();
    content.innerHTML='<p class="text-muted">Cargando carta…</p>';
    try{
      const data=await api('delivery','GET',undefined,'carta=1');if(!valid())return;
      cartaData=data;cartaDataScope=scope;
      const products=Array.isArray(data.products)?data.products:[],link=data.published?.slug?catalogLink('/catalogo/'+data.published.slug):'';
      installCartaLayout();
      content.innerHTML='<div class="d-flex flex-wrap align-items-center gap-2 mb-2">'+(cartaCanOrder()?'<button class="btn btn-bakery" type="button" data-carta-create-order><i class="bi bi-plus-lg"></i> Nuevo pedido</button>':'')+'<button class="btn btn-outline-bakery" type="button" data-carta-open>Vista cliente</button><button type="button" class="btn btn-outline-bakery" data-carta-tv><i class="bi bi-tv" aria-hidden="true"></i> Modo TV</button><button type="button" class="btn btn-outline-secondary btn-sm" data-carta-refresh aria-label="Actualizar carta"><i class="bi bi-arrow-clockwise"></i></button>'+(link?'<a class="btn btn-outline-bakery btn-sm" href="'+esc(link+'#productos')+'" target="_blank" rel="noopener noreferrer">Catálogo online</a>':catalogOwner()?'<button class="btn btn-outline-bakery btn-sm" type="button" data-carta-publish>Configurar catálogo</button>':'')+'</div>'+cartaPresentationHTML(data);
      cartaPageObserver=loadCartaImages(content,valid);

    }catch(error){if(valid())content.innerHTML='<p class="alert alert-warning">'+esc(error.message||'No se pudo cargar la carta.')+'</p><button class="btn btn-outline-bakery" type="button" data-carta-refresh>Reintentar</button>';}
  }
  function cartaClick(event){
    const control=event.target.closest('[data-carta-open],[data-carta-close],[data-carta-publish],[data-carta-refresh],[data-carta-create-order],[data-carta-order-product]');if(!control)return;
    if(control.hasAttribute('data-carta-close')){closeCartaPresentation();return;}
    if(!cartaAllowed()||!cartaActive())return;
    if(control.hasAttribute('data-carta-create-order')||control.hasAttribute('data-carta-order-product')){if(!cartaCanOrder()||cartaDataScope!==erpScope())return;const link=$('[data-page-link="pedidos"]');if(!link||link.hidden)return;cartaOrderShortcut={scope:erpScope(),branch:activeBranchId,product:control.dataset.cartaOrderProduct||null};closeCartaPresentation();link.click();return;}
    if(control.hasAttribute('data-carta-open')){openCartaPresentation();return;}
    if(control.hasAttribute('data-carta-refresh')){void loadCartaPage();return;}
    if(control.hasAttribute('data-carta-publish'))$('[data-page-link="catalogo"]')?.click();
  }
  document.addEventListener('click',cartaClick);
  function filterCarta(panel){
    if(!panel)return;
    const query=String(panel.querySelector('[data-carta-search]')?.value||'').toLocaleLowerCase('es').trim(),category=panel.querySelector('[data-carta-category]')?.value||'';
    let visible=0;panel.querySelectorAll('[data-carta-product]').forEach(card=>{card.hidden=!!(category&&card.dataset.category!==category||query&&!((card.dataset.name+' '+card.dataset.category).toLocaleLowerCase('es').includes(query)));if(!card.hidden)visible++;});
    panel.querySelectorAll('[data-carta-group]').forEach(group=>{group.hidden=!group.querySelector('[data-carta-product]:not([hidden])');});
    const empty=panel.querySelector('[data-carta-empty]');if(empty)empty.hidden=visible>0;
  }
  function cartaSearchChanged(event){if(event.target.matches?.('[data-carta-search],[data-carta-category]'))filterCarta(event.target.closest('#msCartaCustomerDialog,#cartaPageContent'));}
  document.addEventListener('input',cartaSearchChanged);
  document.addEventListener('change',cartaSearchChanged);
  // TV is an ephemeral presentation of the current tenant/branch, never a new login or public endpoint.
  let tvMode=null;
  const tvKitchenAllowed=()=>user()?.license?.valid===true&&gastroBusiness()&&canModule('delivery')&&allowed('delivery.kitchen')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin&&!!activeBranchId&&activeBranchId!=='all'&&currentModule==='delivery'&&(directKitchenPage||deliveryKitchenView||kitchenOnly());
  function tvValid(state=tvMode){return !!state&&state===tvMode&&state.scope===erpScope()&&state.branch===activeBranchId&&!!activeBranchId&&activeBranchId!=='all'&&user()?.license?.valid===true&&(state.kind==='kitchen'?tvKitchenAllowed():cartaAllowed()&&cartaActive());}
  function tvVisible(){return document.visibilityState==='visible'&&navigator.onLine!==false;}
  function installTvLayout(){
    if($('#msTvLayout'))return;
    const style=document.createElement('style');style.id='msTvLayout';style.textContent=`
      html.ms-tv-active,html.ms-tv-active body{overflow:hidden!important;scrollbar-gutter:auto!important;scrollbar-width:none!important}
      #msTvDialog[open]{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;height:100dvh!important;max-width:none!important;max-height:none!important;max-inline-size:none!important;max-block-size:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;box-sizing:border-box;display:grid!important;grid-template-rows:auto minmax(0,1fr) auto;overflow:hidden!important;scrollbar-gutter:auto!important;scrollbar-width:none!important;z-index:2147483000;background:#101825!important;color:#f5f7fc!important;font-family:inherit;overscroll-behavior:contain;--tv-accent:#d6ad69;--tv-panel:#202d3d;--tv-line:#3a485b;color-scheme:dark}
      #msTvDialog::backdrop{background:#101825}
      #msTvDialog .ms-tv-top,#msTvDialog .ms-tv-footer{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:10px;padding:clamp(8px,1.2vw,18px) clamp(12px,2.2vw,36px);background:#151f2d;border-bottom:1px solid var(--tv-line)}
      #msTvDialog .ms-tv-footer{border-top:1px solid var(--tv-line);border-bottom:0;font-size:clamp(12px,1.2vw,18px);color:#c6d2e3}
      #msTvDialog .ms-tv-identity{display:flex;align-items:center;gap:12px;min-width:0;flex:1 1 230px}
      #msTvDialog .ms-tv-logo{flex:none;width:clamp(34px,3.4vw,62px);height:clamp(34px,3.4vw,62px);object-fit:contain;border-radius:10px;background:#fff}
      #msTvDialog .ms-tv-title{margin:0;font-size:clamp(21px,2.5vw,42px)!important;line-height:1.1;font-weight:750;color:#f5f7fc!important;overflow-wrap:anywhere}
      #msTvDialog .ms-tv-subtitle{font-size:clamp(12px,1.25vw,19px);color:#c6d2e3;display:block;overflow-wrap:anywhere}
      #msTvDialog .ms-tv-controls{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
      #msTvDialog button{font:inherit;cursor:pointer}
      #msTvDialog .ms-tv-button{border:1px solid #60738c;border-radius:10px;background:#25354a;color:#fff;min-height:44px;min-width:44px;padding:8px 14px;font-size:clamp(12px,1.2vw,18px);font-weight:650;white-space:nowrap}
      #msTvDialog .ms-tv-button:focus-visible,#msTvDialog button:focus-visible{outline:3px solid #f4c875!important;outline-offset:3px}
      #msTvDialog .ms-tv-button:disabled{opacity:.55;cursor:default}
      #msTvDialog .ms-tv-exit{background:#f1e9d7;color:#202532;border-color:#f1e9d7}
      #msTvDialog .ms-tv-content{min-width:0;min-height:0;overflow:auto;padding:clamp(10px,1.8vw,28px);overscroll-behavior:contain;scrollbar-color:#556b86 #101825}
      #msTvDialog [data-tv-status]{font-weight:600;color:#c6d2e3}
      #msTvDialog [data-tv-status][data-warning]{color:#ffd494}
      #msTvDialog [data-kitchen-board]{padding:0!important;margin:0!important;background:transparent!important;color:#f5f7fc!important;border:0!important;box-shadow:none!important}
      #msTvDialog #erpContent{margin:0!important;padding:0!important;max-width:none!important;color:#f5f7fc!important}
      #msTvDialog [data-kitchen-board]>div:first-child{margin-bottom:12px!important;justify-content:flex-end!important}
      #msTvDialog [data-kitchen-board]>div:first-child>div:first-child,#msTvDialog [data-kitchen-tv],#msTvDialog [data-kitchen-return],#msTvDialog [data-kitchen-refresh]{display:none!important}
      #msTvDialog [data-kitchen-board]>.row{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr));gap:clamp(10px,1.4vw,24px)!important;margin:0!important}
      #msTvDialog [data-kitchen-board]>.row>section{width:auto!important;max-width:none!important;min-width:0!important;padding:0!important}
      #msTvDialog [data-kitchen-board]>.row>section>.border{background:#152131!important;border:1px solid var(--tv-line)!important;border-radius:16px!important;padding:clamp(8px,1vw,18px)!important}
      #msTvDialog [data-kitchen-board]>.row>section>.border>div:first-child{border-inline-start:5px solid #8097bc;padding-inline-start:9px;min-height:38px}
      #msTvDialog [data-kitchen-board]>.row>section:nth-child(2)>.border>div:first-child{border-color:#f3c66d}
      #msTvDialog [data-kitchen-board]>.row>section:nth-child(3)>.border>div:first-child{border-color:#70d9a4}
      #msTvDialog [data-kitchen-board] h4{font-size:clamp(17px,1.8vw,30px)!important;color:#f5f7fc!important;font-weight:750}
      #msTvDialog [data-kitchen-board] .badge{font-size:clamp(14px,1.3vw,21px)!important;padding:.35em .65em}
      #msTvDialog .ms-kitchen-order{min-height:0!important;background:var(--tv-panel)!important;color:#f5f7fc!important;border:1px solid var(--tv-line)!important;border-radius:12px!important;box-shadow:none!important;padding:clamp(10px,1vw,18px)!important;margin:10px 0!important;overflow-wrap:anywhere;font-size:clamp(16px,1.6vw,27px)!important}
      #msTvDialog .ms-kitchen-order>div:first-child>strong{font-size:clamp(19px,2.05vw,34px)!important;line-height:1.15;color:white!important}
      #msTvDialog [data-kitchen-board] .text-muted,#msTvDialog #erpContent .text-muted{color:#c6d2e3!important;font-size:clamp(13px,1.1vw,19px)!important}
      #msTvDialog .ms-kitchen-order li{font-size:clamp(17px,1.65vw,27px)!important;line-height:1.35;border-color:var(--tv-line)!important}
      #msTvDialog .ms-kitchen-order .btn,#msTvDialog [data-gastro-sound]{font-size:clamp(14px,1.2vw,21px)!important;min-height:48px;border-color:#7892b0;color:#fff;background:#385373}
      #msTvDialog .ms-kitchen-order .btn-success{background:#237449!important;border-color:#7ce1ad!important}
      #msTvDialog .ms-tv-menu-heading{display:flex;align-items:baseline;justify-content:space-between;gap:14px;margin:0 0 clamp(12px,1.5vw,24px)}
      #msTvDialog .ms-tv-menu-heading h2{font-size:clamp(23px,3vw,52px)!important;color:#f5f7fc!important;margin:0;overflow-wrap:anywhere;font-weight:800}
      #msTvDialog .ms-tv-menu-heading span{font-size:clamp(13px,1.25vw,20px);color:#c6d2e3;flex:none}
      #msTvDialog .ms-tv-menu-grid{display:grid;grid-template-columns:repeat(var(--tv-columns,3),minmax(0,1fr));gap:clamp(10px,1.5vw,24px)}
      #msTvDialog .ms-carta-card{display:flex;flex-direction:column;min-width:0;gap:clamp(6px,.7vw,12px);background:var(--tv-panel)!important;color:#fff!important;padding:clamp(12px,1.4vw,24px)!important;border:1px solid var(--tv-line)!important;border-radius:16px;overflow:hidden;overflow-wrap:anywhere;min-height:0}
      #msTvDialog .ms-carta-photo{height:clamp(86px,16vh,220px);aspect-ratio:auto;border-radius:10px;background:#303d4d}
      #msTvDialog .ms-carta-photo img{width:100%;height:100%;object-fit:cover;display:block}
      #msTvDialog .ms-carta-photo img[hidden]{display:none!important}
      #msTvDialog .ms-carta-card h3{font-size:clamp(19px,2vw,34px)!important;margin:0!important;color:#fff!important;line-height:1.18}
      #msTvDialog .ms-carta-description{font-size:clamp(13px,1.15vw,19px)!important;color:#d5dfeb!important;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
      #msTvDialog .ms-tv-variants{color:#d5dfeb;font-size:clamp(12px,1.1vw,18px);line-height:1.35}
      #msTvDialog .ms-tv-variants p{margin:0!important;font-size:inherit!important}
      #msTvDialog .ms-carta-actions{margin-top:auto;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      #msTvDialog .ms-carta-actions small{color:#ffcf9d!important;font-size:clamp(13px,1.2vw,20px)}
      #msTvDialog .ms-carta-price{color:var(--tv-accent)!important;font-size:clamp(23px,2.5vw,42px)!important;font-weight:850!important;line-height:1.1}
      @media(max-width:899px){#msTvDialog [data-kitchen-board]>.row{grid-template-columns:1fr}#msTvDialog .ms-tv-identity{flex-basis:100%}}
      @media(max-width:480px){#msTvDialog .ms-tv-button{padding:7px 10px}#msTvDialog .ms-tv-top{gap:8px}#msTvDialog .ms-tv-footer{padding-block:9px}}
    `;document.head.appendChild(style);
  }
  function tvStatus(state,label,warning=false){if(!tvValid(state))return;const status=state.dialog.querySelector('[data-tv-status]');if(status){status.textContent=label;status.toggleAttribute('data-warning',warning);}}
  function tvUpdated(state){if(!tvValid(state))return;state.lastUpdate=Date.now();tvStatus(state,'Actualizado '+new Date().toLocaleTimeString('es-PY',{hour:'2-digit',minute:'2-digit'}));}
  function tvKitchenUpdate(error){const s=tvMode;if(s?.kind!=='kitchen')return;if(!tvValid(s)||[401,403].includes(Number(error?.status))){closeTvMode();return;}if(error)tvStatus(s,'Sin actualización · reintentando',true);else tvUpdated(s);}
  function restoreTvFocus(state){if(state.trigger?.isConnected)state.trigger.focus({preventScroll:true});else if(state.kind==='kitchen')$('#erpContent [data-kitchen-tv]')?.focus({preventScroll:true});else $('#cartaPageContent [data-carta-tv]')?.focus({preventScroll:true});}
  function closeTvMode(){
    const s=tvMode;if(!s)return;tvMode=null;clearInterval(s.guardTimer);clearInterval(s.slideTimer);clearInterval(s.refreshTimer);s.observer?.disconnect();s.imageCache?.clear();
    if(s.wakeLock)Promise.resolve(s.wakeLock.release()).catch(()=>{});
    if(s.content){if(s.marker?.isConnected)s.marker.replaceWith(s.content);else{const home=s.home?.isConnected?s.home:$('#page-erp');if(home)home.appendChild(s.content);else s.content.remove();}if(s.scope!==erpScope()||s.branch!==activeBranchId||!tvKitchenAllowed())s.content.replaceChildren();}
    if(s.dialog.open&&typeof s.dialog.close==='function')s.dialog.close();s.dialog.remove();document.documentElement.classList.remove('ms-tv-active');for(const el of s.inert||[])el.removeAttribute('inert');
    if(s.ownsFullscreen&&document.fullscreenElement===document.documentElement&&typeof document.exitFullscreen==='function')Promise.resolve(document.exitFullscreen()).catch(()=>{});
    restoreTvFocus(s);
  }
  function requestTvWake(state){
    if(!tvValid(state)||!tvVisible()||state.wakePending||state.wakeLock&&!state.wakeLock.released||!navigator.wakeLock?.request)return;
    state.wakePending=true;Promise.resolve(navigator.wakeLock.request('screen')).then(lock=>{if(!tvValid(state)||!tvVisible())return lock.release();state.wakeLock=lock;}).catch(()=>{}).finally(()=>{state.wakePending=false;});
  }
  function requestTvFullscreen(state){
    if(document.fullscreenElement||typeof document.documentElement.requestFullscreen!=='function')return;
    try{Promise.resolve(document.documentElement.requestFullscreen()).then(()=>{if(document.fullscreenElement!==document.documentElement)return;if(tvValid(state))state.ownsFullscreen=true;else if(!tvMode&&typeof document.exitFullscreen==='function')return document.exitFullscreen();}).catch(()=>{});}catch(_){}
  }
  function tvMenuPageSize(){const w=innerWidth,h=innerHeight;return w>=1500&&h>=850?{cols:3,count:6}:w>=900?{cols:3,count:3}:w>=560?{cols:2,count:2}:{cols:1,count:1};}
  function tvMenuSlides(data){const spec=tvMenuPageSize(),groups=new Map();for(const p of Array.isArray(data?.products)?data.products:[]){const category=String(p.category||'Sin categoría');if(!groups.has(category))groups.set(category,[]);groups.get(category).push(p);}const pages=[];for(const [category,products] of groups)for(let i=0;i<products.length;i+=spec.count)pages.push({category,products:products.slice(i,i+spec.count)});return {pages,cols:spec.cols};}
  function renderTvMenu(state){
    if(!tvValid(state))return;const {pages,cols}=tvMenuSlides(state.data),area=state.dialog.querySelector('[data-tv-content]'),count=pages.length;state.index=count?((state.index%count)+count)%count:0;state.pageCount=count;state.observer?.disconnect();const revision=++state.renderRevision;
    const current=pages[state.index],brand=state.data?.brand||{},name=String(brand.name||user()?.businessName||'Mi negocio'),logo=safeCartaImage(brand.logo);state.dialog.querySelector('.ms-tv-title').textContent=name;const image=state.dialog.querySelector('.ms-tv-logo');if(logo){if(image.getAttribute('src')!==logo)image.src=logo;image.hidden=false;}else{image.hidden=true;image.removeAttribute('src');}
    area.style.setProperty('--tv-columns',String(cols));area.innerHTML=current?'<div class="ms-tv-menu-heading"><h2>'+esc(current.category)+'</h2><span>'+String(state.index+1)+' / '+count+'</span></div><div class="ms-tv-menu-grid">'+cartaProductCards({...state.data,products:current.products},true)+'</div>':'<p class="ms-tv-title">No hay productos para mostrar.</p>';
    area.scrollTop=0;state.observer=loadCartaImages(area,()=>tvValid(state)&&revision===state.renderRevision,area,state.imageCache);
    for(const b of state.dialog.querySelectorAll('[data-tv-slide]'))b.disabled=count<2;
  }
  function tvNext(state,step){if(tvValid(state)&&state.kind==='carta'&&state.pageCount>1){state.index+=step;renderTvMenu(state);}}
  function tvTogglePause(state){if(!tvValid(state)||state.kind!=='carta')return;state.paused=!state.paused;const b=state.dialog.querySelector('[data-tv-pause]');b.textContent=state.paused?'Reanudar':'Pausar';b.setAttribute('aria-pressed',String(state.paused));}
  async function refreshTvCarta(state){
    if(!tvValid(state)||state.kind!=='carta'||state.refreshBusy||!tvVisible())return;state.refreshBusy=true;const b=state.dialog.querySelector('[data-tv-refresh]');if(b)b.disabled=true;
    try{const data=await api('delivery','GET',undefined,'carta=1');if(!tvValid(state))return;if(!Array.isArray(data?.products))throw Error('Carta no disponible');const signature=JSON.stringify(data);if(signature!==state.signature){state.signature=signature;state.data=data;state.imageCache.clear();renderTvMenu(state);}tvUpdated(state);}
    catch(error){if(!tvValid(state))return;if([401,403].includes(Number(error?.status))){closeTvMode();return;}tvStatus(state,'Carta sin actualizar · reintentando',true);}
    finally{state.refreshBusy=false;if(b)b.disabled=false;}
  }
  function openTvMode(kind,trigger){
    if(tvMode||!['kitchen','carta'].includes(kind))return;
    const kitchen=kind==='kitchen',content=kitchen?$('#erpContent'):null;
    if(kitchen?(!tvKitchenAllowed()||!content?.querySelector('[data-kitchen-board]')):(!cartaAllowed()||!cartaActive()||!activeBranchId||activeBranchId==='all'||user()?.license?.valid!==true||!cartaData||cartaDataScope!==erpScope()))return;
    closeCartaPresentation();installCartaLayout();installTvLayout();
    const dialog=document.createElement('dialog');dialog.id='msTvDialog';
    // The shared dialog shell reserves 16px for conventional dialogs. TV alone fills the viewport.
    dialog.style.setProperty('max-height','none','important');dialog.style.setProperty('max-block-size','none','important');dialog.dataset.tvMode=kind;dialog.setAttribute('aria-labelledby','msTvTitle');dialog.setAttribute('aria-modal','true');
    const branch=branchChoices.find(b=>String(b.id)===activeBranchId)?.name||'Sucursal activa';
    const btn=(action,label,extra='')=>'<button type="button" class="ms-tv-button'+(action==='exit'?' ms-tv-exit':'')+'" data-tv-'+action+extra+'>'+label+'</button>';
    dialog.innerHTML='<header class="ms-tv-top"><div class="ms-tv-identity"><img class="ms-tv-logo" alt="" hidden><div><h1 class="ms-tv-title" id="msTvTitle">'+(kitchen?'Cocina':'Carta')+'</h1><span class="ms-tv-subtitle">'+(kitchen?esc(branch):'Carta · modo TV')+'</span></div></div><div class="ms-tv-controls">'+(kitchen?'':btn('slide','‹ Anterior','="-1" aria-label="Página anterior"')+btn('pause','Pausar',' aria-pressed="false"')+btn('slide','Siguiente ›','="1" aria-label="Página siguiente"'))+btn('refresh','Actualizar')+btn('exit','Salir ×',' aria-label="Salir del modo TV"')+'</div></header><main class="ms-tv-content" data-tv-content></main><footer class="ms-tv-footer"><span data-tv-status role="status"></span><span>'+ (kitchen?'Actualización automática':'Rotación automática · 12 s') +'</span></footer>';
    const state={kind,scope:erpScope(),branch:activeBranchId,dialog,trigger,content,index:0,pageCount:0,paused:false,renderRevision:0,data:kitchen?null:cartaData,signature:kitchen?'':JSON.stringify(cartaData),imageCache:new Map(),lastUpdate:Date.now()};tvMode=state;
    if(content){state.home=content.parentNode;state.marker=document.createComment('MATTSYSTEM TV kitchen return');content.before(state.marker);dialog.querySelector('[data-tv-content]').appendChild(content);}
    document.documentElement.classList.add('ms-tv-active');document.body.appendChild(dialog);
    try{if(typeof dialog.showModal==='function')dialog.showModal();else{state.inert=[...document.body.children].filter(el=>el!==dialog&&!el.hasAttribute('inert'));state.inert.forEach(el=>el.setAttribute('inert',''));dialog.setAttribute('open','');}}catch(_){closeTvMode();return;}
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeTvMode();});dialog.addEventListener('close',()=>{if(tvMode===state)closeTvMode();});
    dialog.addEventListener('click',event=>{const control=event.target.closest('button');if(!control||!tvValid(state)||control.disabled)return;if(control.hasAttribute('data-tv-exit'))closeTvMode();else if(control.hasAttribute('data-tv-refresh')){if(kitchen)void loadModule('delivery');else void refreshTvCarta(state);}else if(control.hasAttribute('data-tv-slide'))tvNext(state,Number(control.dataset.tvSlide));else if(control.hasAttribute('data-tv-pause'))tvTogglePause(state);});
    if(!kitchen){renderTvMenu(state);state.slideTimer=setInterval(()=>{if(!state.paused&&tvVisible())tvNext(state,1);},12000);state.refreshTimer=setInterval(()=>{void refreshTvCarta(state);},120000);}
    if(!tvVisible())tvStatus(state,'Sin conexión · datos de la última actualización',true);else if(kitchen)tvStatus(state,'Cocina · en actualización automática');else{tvStatus(state,'Actualizando carta…');void refreshTvCarta(state);}
    state.guardTimer=setInterval(()=>{if(!tvValid(state)||!dialog.isConnected)closeTvMode();},1000);dialog.querySelector('[data-tv-exit]')?.focus({preventScroll:true});requestTvFullscreen(state);requestTvWake(state);
  }
  document.addEventListener('click',event=>{const b=event.target.closest('[data-kitchen-tv],[data-carta-tv]');if(b){event.preventDefault();openTvMode(b.hasAttribute('data-kitchen-tv')?'kitchen':'carta',b);}});
  document.addEventListener('keydown',event=>{const s=tvMode;if(!s)return;if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeTvMode();return;}if(s.kind==='carta'&&['ArrowLeft','ArrowRight'].includes(event.key)){event.preventDefault();event.stopImmediatePropagation();tvNext(s,event.key==='ArrowLeft'?-1:1);}},true);
  document.addEventListener('fullscreenchange',()=>{if(tvMode?.ownsFullscreen&&!document.fullscreenElement)closeTvMode();});
  document.addEventListener('visibilitychange',()=>{const s=tvMode;if(!tvValid(s)){if(s)closeTvMode();return;}if(tvVisible()){requestTvWake(s);if(s.kind==='carta'&&Date.now()-s.lastUpdate>=120000)void refreshTvCarta(s);}});
  window.addEventListener('resize',()=>{const s=tvMode;if(s?.kind==='carta'&&tvValid(s))renderTvMenu(s);});
  window.addEventListener('offline',()=>{const s=tvMode;if(tvValid(s))tvStatus(s,'Sin conexión · datos de la última actualización',true);});
  window.addEventListener('online',()=>{const s=tvMode;if(!tvValid(s))return;if(s.kind==='carta')void refreshTvCarta(s);else void loadModule('delivery');});
  for(const event of ['panaderia:logout','panaderia:pagenavigate','panaderia:branch-changed'])window.addEventListener(event,closeTvMode);
  for(const event of ['panaderia:authenticated','mattsystem:erp-module-changed'])window.addEventListener(event,()=>{if(tvMode&&!tvValid())closeTvMode();});

  function syncCatalogNavigation(){
    const permitted=canConfigureCatalog();
    for(const el of document.querySelectorAll('[data-catalog-navigation]')){el.hidden=!permitted;el.setAttribute('aria-hidden',String(!permitted));}
    const scope=erpScope();if(scope!==catalogPageScope||!permitted){catalogPageScope=scope;catalogPageData=null;catalogDraft=null;catalogDraftReady=false;catalogDraftBusy=false;catalogWorkspaceStep='overview';catalogPageRevision++;$('#catalogPageContent')?.replaceChildren();}
  }
  async function loadCatalogPage(){
    const content=$('#catalogPageContent');if(!content||!catalogPageActive()||!canConfigureCatalog())return;
    const revision=++catalogPageRevision,scope=erpScope(),valid=()=>revision===catalogPageRevision&&scope===erpScope()&&canConfigureCatalog()&&catalogPageActive();
    content.innerHTML='<p class="text-muted" role="status">Cargando tu catálogo…</p>';
    try{
      const [data,draftResult]=await Promise.all([window.PanaderiaAuth.api('/api/business/catalog-settings',{method:'GET'}),window.PanaderiaAuth.api('/api/business/catalog-draft',{method:'GET'}).catch(()=>null)]);
      if(!valid())return;catalogPageData=data;catalogDraftReady=!!draftResult&&Object.hasOwn(draftResult,'draft');catalogDraft=catalogDraftReady?draftResult.draft:null;
      content.innerHTML=renderCatalogSettings({catalogSettings:data,catalogDraft:catalogDraft,draftReady:catalogDraftReady});organizeCatalogWorkspace(content,data);applyExperience(content);
      refreshCatalogDesignPreview(content.querySelector('[data-erp-form="catalog-settings"]'));
      void loadCatalogPromotions();
    }catch(_){if(valid()){catalogPageData=null;content.innerHTML=renderCatalogSettings({catalogSettings:{error:true}});}}
  }
  // Promotion management is separate from the catalog configuration form.
  function promotionToday(){const ps=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=k=>ps.find(p=>p.type===k).value;return v('year')+'-'+v('month')+'-'+v('day');}
  function promotionCurrent(panel,scope){return !!panel&&panel.isConnected&&panel===$('#catalogPromotionsPanel')&&catalogPageActive()&&canConfigureCatalog()&&scope===erpScope();}
  function renderPromotionPanel(panel,rows,id='',message=''){
    panel.msPromotions=rows;
    const selected=rows.find(r=>r.id===id),today=promotionToday(),d=selected?.definition||{name:'',type:'percent',amount:10,enabled:true,startsOn:today,endsOn:today,days:[1,2,3,4,5,6,7],open:'',close:'',productIds:[]};
    const products=catalogPageData?.products||[],ids=new Set(d.productIds),dayNames=['Lun','Mar','Mié','Jue','Vie','Sáb','Dom'];
    const state=r=>!r.definition.enabled?'Pausada':r.active?'Activa':r.definition.endsOn<today?'Finalizada':r.definition.startsOn>today?'Programada':'Fuera de horario';
    const types=[['percent','Porcentaje'],['fixed','Descuento en Gs.'],['price','Precio especial']];
    if(panel.msMultibuy===true||['2x1','3x2'].includes(d.type))types.push(['2x1','2×1 · llevá 2, pagá 1'],['3x2','3×2 · llevá 3, pagá 2']);
    if(panel.msCombo===true||d.type==='combo')types.push(['combo','Combo personalizado']);
    const components=new Map((d.components||[]).map(x=>[String(x.productId),x.quantity]));
    const field=(key,label,type,attrs='')=>'<div class="col-12 col-md-6"><label class="form-label" for="promo_'+key+'">'+label+'</label><input class="form-control" id="promo_'+key+'" name="'+key+'" type="'+type+'" value="'+esc(d[key]??'')+'" '+attrs+'></div>';
    panel.innerHTML='<h3>Promociones y descuentos</h3><p class="small text-muted">Se conserva el precio original. No se acumulan ofertas: se aplica la mejor vigente.</p><label class="form-label" for="catalogPromotionSelect">Administrar promoción</label><select class="form-select mb-3" id="catalogPromotionSelect"><option value="">Nueva promoción</option>'+rows.map(r=>'<option value="'+esc(r.id)+'" '+(r.id===id?'selected':'')+'>'+esc(r.definition.name)+' · '+state(r)+'</option>').join('')+'</select><form id="catalogPromotionForm" class="row g-3"><input type="hidden" name="id" value="'+esc(id)+'">'+field('name','Nombre de la oferta','text','required maxlength="80"')+'<div class="col-12 col-md-6"><label class="form-label" for="promo_type">Tipo</label><select class="form-select" name="type" id="promo_type">'+types.map(([v,n])=>'<option value="'+v+'" '+(v===d.type?'selected':'')+'>'+n+'</option>').join('')+'</select></div>'+field('amount','Porcentaje o importe','number','required min="1" step="1" max="1000000000"')+field('startsOn','Fecha inicial','date','required')+field('endsOn','Fecha final (inclusive)','date','required')+'<div class="col-12"><label class="form-label">Días de aplicación</label><div class="d-flex flex-wrap gap-3">'+dayNames.map((n,i)=>'<label class="form-check"><input class="form-check-input" type="checkbox" name="days" value="'+(i+1)+'" '+(d.days.includes(i+1)?'checked':'')+'> '+n+'</label>').join('')+'</div></div>'+field('open','Hora de inicio','time')+field('close','Hora de finalización','time')+'<div class="col-12"><small class="text-muted">Hora de Paraguay. Horas vacías = todo el día. El turno nocturno pertenece al día en que empieza.</small></div><div class="col-12"><div class="d-flex justify-content-between flex-wrap gap-2"><label class="form-label" for="promoProductSearch">Productos seleccionados</label><button type="button" class="btn btn-sm btn-outline-bakery" data-promotion-all>Seleccionar / quitar todos</button></div><input class="form-control mb-2" id="promoProductSearch" type="search" placeholder="Buscar productos"><div style="max-height:260px;overflow:auto">'+products.map((p,i)=>'<div class="border-bottom py-2" data-promotion-product data-product-price="'+esc(p.price)+'"><div class="d-flex align-items-center gap-2 flex-wrap"><label class="flex-grow-1 mb-0" style="min-width:0;overflow-wrap:anywhere"><input class="form-check-input me-2" type="checkbox" name="productIds" value="'+esc(p.id)+'" '+(ids.has(String(p.id))?'checked':'')+'>'+esc(p.name)+' · '+money(p.price)+'</label><div data-combo-quantity hidden style="max-width:110px"><label class="small" for="combo_qty_'+i+'">Cantidad</label><input class="form-control form-control-sm" id="combo_qty_'+i+'" type="number" min="1" max="99" step="1" value="'+esc(components.get(String(p.id))||1)+'" data-component-qty disabled></div></div></div>').join('')+'</div><small class="text-muted">Solo productos sin variantes gastronómicas; los componentes del combo deben estar publicados para venderse.</small><div id="comboPricePreview" class="border rounded p-2 mt-2 small" role="status" hidden></div></div><div class="col-12"><label class="form-check"><input class="form-check-input" type="checkbox" name="enabled" '+(d.enabled?'checked':'')+'> Habilitada (desmarcá para pausar)</label></div><div class="col-12 d-flex gap-2 flex-wrap align-items-center"><button class="btn btn-bakery" type="submit">Guardar promoción</button><button class="btn btn-outline-bakery" type="button" data-promotion-reload>Actualizar</button><small class="text-muted" id="catalogPromotionStatus" role="status">'+esc(message)+'</small></div></form>';
    promotionAmount(panel);catalogWorkspaceMarkClean(panel.querySelector('form'));
  }
  function comboPreview(panel){
    const combo=panel.querySelector('#promo_type')?.value==='combo',preview=panel.querySelector('#comboPricePreview');if(!preview)return;
    let total=0,count=0,valid=true;for(const row of panel.querySelectorAll('[data-promotion-product]')){const selected=row.querySelector('[name="productIds"]')?.checked===true,qty=row.querySelector('[data-component-qty]');row.querySelector('[data-combo-quantity]').hidden=!combo;qty.disabled=!combo||!selected;qty.required=combo&&selected;if(combo&&selected){count++;const n=Number(qty.value),price=Number(row.dataset.productPrice);if(!Number.isSafeInteger(n)||n<1||n>99||!Number.isSafeInteger(price)||price<1)valid=false;else total+=n*price;}}
    preview.hidden=!combo;if(!combo)return;const amount=Number(panel.querySelector('#promo_amount')?.value||0);preview.textContent=valid?'Productos: '+count+' · Precio normal: '+money(total)+' · Precio combo: '+money(amount)+' · Ahorro: '+money(Math.max(0,total-amount)):'Revisá cantidades y precios de los componentes.';
    const all=panel.querySelector('[data-promotion-all]');if(all)all.hidden=true;
  }
  function promotionAmount(panel){const input=panel.querySelector('#promo_amount'),type=panel.querySelector('#promo_type')?.value;if(!input)return;const multi=['2x1','3x2'].includes(type);input.disabled=multi;input.required=!multi;input.parentElement.hidden=multi;input.max=type==='percent'?'99':'1000000000';panel.querySelector('label[for="promo_amount"]').textContent=type==='percent'?'Porcentaje (%)':type==='fixed'?'Descuento (Gs.)':type==='combo'?'Precio total del combo (Gs.)':'Precio especial (Gs.)';const all=panel.querySelector('[data-promotion-all]');if(all)all.hidden=type==='combo';comboPreview(panel);}
  async function loadCatalogPromotions(){
    const panel=$('#catalogPromotionsPanel'),scope=erpScope();if(!promotionCurrent(panel,scope)||panel.msBusy)return;
    panel.innerHTML='<h3>Promociones y descuentos</h3><p class="text-muted" role="status">Consultando ofertas…</p>';
    try{const r=await window.PanaderiaAuth.api('/api/business/catalog-promotions',{method:'GET'});if(promotionCurrent(panel,scope)){if(!Array.isArray(r?.promotions))throw Error('Respuesta inválida.');panel.msMultibuy=r.multibuyAvailable===true;panel.msCombo=r.comboAvailable===true;renderPromotionPanel(panel,r.promotions);}}
    catch(_){if(promotionCurrent(panel,scope))panel.innerHTML='<h3>Promociones y descuentos</h3><p class="text-muted">No se pudieron consultar las ofertas.</p><button type="button" class="btn btn-outline-bakery" data-promotion-reload>Reintentar</button>';}
  }
  document.addEventListener('change',e=>{const p=e.target.closest('#catalogPromotionsPanel');if(!promotionCurrent(p,erpScope())||p.msBusy)return;if(e.target.id==='catalogPromotionSelect')renderPromotionPanel(p,p.msPromotions,e.target.value);if(e.target.id==='promo_type')promotionAmount(p);else if(e.target.name==='productIds'||e.target.hasAttribute('data-component-qty'))comboPreview(p);});
  document.addEventListener('input',e=>{if(e.target.id==='promo_amount'||e.target.hasAttribute?.('data-component-qty')){const p=e.target.closest('#catalogPromotionsPanel');if(promotionCurrent(p,erpScope())&&!p.msBusy)comboPreview(p);return;}if(e.target.id!=='promoProductSearch')return;const p=e.target.closest('#catalogPromotionsPanel');if(!promotionCurrent(p,erpScope()))return;const q=e.target.value.trim().toLowerCase();p.querySelectorAll('[data-promotion-product]').forEach(row=>row.hidden=!!q&&!row.textContent.toLowerCase().includes(q));});
  document.addEventListener('click',e=>{const p=e.target.closest('#catalogPromotionsPanel');if(!promotionCurrent(p,erpScope())||p.msBusy)return;if(e.target.closest('[data-promotion-reload]'))void loadCatalogPromotions();if(e.target.closest('[data-promotion-all]')){const boxes=[...p.querySelectorAll('[name="productIds"]')];const check=!boxes.every(b=>b.checked);boxes.forEach(b=>b.checked=check);comboPreview(p);}});
  document.addEventListener('submit',async e=>{
    const form=e.target.closest('#catalogPromotionForm');if(!form)return;e.preventDefault();
    const p=form.closest('#catalogPromotionsPanel'),scope=erpScope();if(!promotionCurrent(p,scope)||p.msBusy)return;
    const fd=new FormData(form),v=k=>String(fd.get(k)||'').trim(),status=form.querySelector('#catalogPromotionStatus');
    const definition={name:v('name'),type:v('type'),amount:Number(v('amount')),enabled:fd.has('enabled'),startsOn:v('startsOn'),endsOn:v('endsOn'),days:fd.getAll('days').map(Number),open:v('open'),close:v('close'),productIds:fd.getAll('productIds').map(String)};
    if(['2x1','3x2'].includes(definition.type)){delete definition.amount;if(definition.enabled&&p.msMultibuy!==true){status.textContent='Las promociones por cantidad requieren un rubro gastronómico y pedidos habilitados.';return;}}
    if(definition.type==='combo'){
      if(definition.enabled&&p.msCombo!==true){status.textContent='Los combos requieren un rubro alimentario con pedidos habilitados.';return;}
      definition.components=[...form.querySelectorAll('[data-promotion-product]')].filter(row=>row.querySelector('[name="productIds"]').checked).map(row=>({productId:row.querySelector('[name="productIds"]').value,quantity:Number(row.querySelector('[data-component-qty]').value)}));
      const normal=definition.components.reduce((sum,c)=>sum+c.quantity*Number((catalogPageData?.products||[]).find(x=>String(x.id)===c.productId)?.price),0);
      if(definition.components.length<2||definition.components.length>20||definition.components.some(c=>!Number.isSafeInteger(c.quantity)||c.quantity<1||c.quantity>99)||!Number.isSafeInteger(normal)||!Number.isSafeInteger(definition.amount)||definition.amount<1||definition.amount>normal){status.textContent='Elegí entre 2 y 20 productos, cantidades válidas y un precio que no supere el normal.';return;}
    }
    if(!definition.days.length||!definition.productIds.length||definition.startsOn>definition.endsOn||!!definition.open!==!!definition.close||(definition.open&&definition.open===definition.close)){status.textContent='Revisá productos, días, fechas y horas.';return;}
    p.msBusy=true;const controls=[...p.querySelectorAll('button,input,select')];controls.forEach(c=>c.disabled=true);status.textContent='Guardando…';
    try{const r=await window.PanaderiaAuth.api('/api/business/catalog-promotions',{method:'POST',body:JSON.stringify({id:v('id')||null,definition})});if(promotionCurrent(p,scope)){if(!Array.isArray(r?.promotions))throw Error('No se confirmó el guardado.');p.msMultibuy=r.multibuyAvailable===true;p.msCombo=r.comboAvailable===true;renderPromotionPanel(p,r.promotions,r.savedId||v('id'),'Promoción guardada.');}}
    catch(error){if(promotionCurrent(p,scope))status.textContent=error.message||'No se pudo guardar.';}
    finally{p.msBusy=false;controls.forEach(c=>c.disabled=false);promotionAmount(p);}
  });
  function catalogScheduleFields(pf){
    const schedule=pf.schedule||{enabled:false,days:[]},names=['Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo'];
    const turn=(d,i)=>{const x=schedule.days?.[d]?.[i]||{};return '<div class="row g-2"><div class="col-6"><label class="form-label small" for="scheduleOpen'+d+'_'+i+'">Apertura</label><input type="time" class="form-control" id="scheduleOpen'+d+'_'+i+'" name="scheduleOpen'+d+'_'+i+'" value="'+esc(x.open||'')+'"></div><div class="col-6"><label class="form-label small" for="scheduleClose'+d+'_'+i+'">Cierre</label><input type="time" class="form-control" id="scheduleClose'+d+'_'+i+'" name="scheduleClose'+d+'_'+i+'" value="'+esc(x.close||'')+'"></div></div>';};
    return '<div class="border rounded p-3"><h4 class="h6">Horarios de funcionamiento</h4><label class="form-check form-switch mb-3"><input type="checkbox" class="form-check-input" name="scheduleEnabled" '+(schedule.enabled?'checked':'')+'> Abrir y cerrar automáticamente</label><p class="small text-muted">Hora de Paraguay. Dejá ambos campos vacíos si el día no abre. Si el cierre es anterior a la apertura, termina al día siguiente.</p><div class="d-flex gap-2 flex-wrap"><button class="btn btn-outline-bakery btn-sm" type="button" data-catalog-hours-copy="weekdays">Copiar lunes a días hábiles</button><button class="btn btn-outline-bakery btn-sm" type="button" data-catalog-hours-copy="all">Copiar lunes a toda la semana</button></div><div class="ms-catalog-days">'+names.map((name,d)=>'<div class="ms-catalog-day"><strong>'+name+'</strong>'+turn(d,0)+'<details class="ms-catalog-optional" '+(schedule.days?.[d]?.[1]?.open||schedule.days?.[d]?.[1]?.close?'open':'')+'><summary>Segundo turno (opcional)</summary><div class="mt-2">'+turn(d,1)+'</div></details></div>').join('')+'</div><small class="text-muted">Al desactivar el horario semanal, el catálogo permanece publicado todo el día, salvo fechas especiales y vacaciones. Los pedidos existentes se conservan.</small></div>'+catalogCalendarFields(schedule);
  }
  function catalogCalendarRow(entry={}){
    const slots=Array.isArray(entry.slots)?entry.slots:[],mode=slots.length?'special':'closed';
    const fields=[0,1].map(i=>'<div class="row g-2 mt-1"><div class="col-6"><label class="form-label small">Apertura '+(i+1)+'<input type="time" class="form-control" data-calendar-open="'+i+'" value="'+esc(slots[i]?.open||'')+'"></label></div><div class="col-6"><label class="form-label small">Cierre '+(i+1)+'<input type="time" class="form-control" data-calendar-close="'+i+'" value="'+esc(slots[i]?.close||'')+'"></label></div></div>').join('');
    return '<div class="border rounded p-2 mb-2" data-catalog-calendar-row><div class="d-flex flex-wrap justify-content-between align-items-center gap-2"><strong class="small">Fecha especial</strong><button type="button" class="btn btn-sm btn-outline-danger" data-catalog-calendar-remove aria-label="Quitar fecha especial">Quitar</button></div><div class="row g-2 mt-1"><div class="col-12 col-md-6"><label class="form-label small">Fecha<input class="form-control" type="date" min="2000-01-01" max="2099-12-31" required data-calendar-date value="'+esc(entry.date||'')+'"></label></div><div class="col-12 col-md-6"><label class="form-label small">Atención<select class="form-select" data-calendar-mode><option value="closed" '+(mode==='closed'?'selected':'')+'>Cerrado todo el día</option><option value="special" '+(mode==='special'?'selected':'')+'>Horario especial</option></select></label></div></div><div data-calendar-turns '+(mode==='closed'?'hidden':'')+'>'+fields+'<small class="text-muted">Segundo turno opcional. Usá 00:00 para cerrar a medianoche. No se admiten turnos que continúen al día siguiente en fechas especiales.</small></div></div>';
  }
  function catalogCalendarFields(schedule){
    const exceptions=Array.isArray(schedule?.exceptions)?schedule.exceptions:[],vacation=schedule?.vacation||{};
    return '<div class="border rounded p-3 mt-3" data-catalog-calendar><h4 class="h6">Feriados y fechas especiales</h4><p class="small text-muted">Configurá hasta 24 días con un horario distinto o cierre completo, aunque el horario semanal esté desactivado.</p><div data-catalog-calendar-list>'+exceptions.map(catalogCalendarRow).join('')+'</div><div class="d-flex flex-wrap align-items-center gap-2"><button class="btn btn-sm btn-outline-bakery" type="button" data-catalog-calendar-add>+ Agregar fecha</button><small class="text-muted" data-catalog-calendar-count role="status">'+exceptions.length+'/24 fechas</small></div><div class="border-top mt-3 pt-3"><h4 class="h6">Modo vacaciones</h4><p class="small text-muted">Cierra el catálogo durante todo el período, incluyendo el último día. Al terminar, retoma el horario habitual o especial que corresponda.</p><div class="row g-2"><div class="col-12 col-md-6"><label class="form-label small">Desde<input type="date" class="form-control" min="2000-01-01" max="2099-12-31" name="vacationFrom" value="'+esc(vacation.from||'')+'"></label></div><div class="col-12 col-md-6"><label class="form-label small">Hasta (inclusive)<input type="date" class="form-control" min="2000-01-01" max="2099-12-31" name="vacationTo" value="'+esc(vacation.to||'')+'"></label></div></div><button type="button" class="btn btn-sm btn-outline-secondary mt-2" data-catalog-vacation-clear>Quitar vacaciones</button><small class="text-muted d-block mt-2">Los cierres no eliminan pedidos ni cambian el stock. Guardá la configuración para aplicar los cambios.</small></div></div>';
  }
  function catalogCalendarValues(form){
    const time=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/,date=v=>/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(v)&&Number.isFinite(Date.parse(v+'T00:00:00Z'))&&new Date(v+'T00:00:00Z').toISOString().slice(0,10)===v;
    const rows=[...form.querySelectorAll('[data-catalog-calendar-row]')],seen=new Set();
    if(rows.length>24)throw Error('Podés configurar hasta 24 fechas especiales.');
    const exceptions=rows.map(row=>{
      const d=row.querySelector('[data-calendar-date]').value,mode=row.querySelector('[data-calendar-mode]').value;
      if(!date(d)||seen.has(d))throw Error('Completá una fecha válida y no repitas fechas especiales.');seen.add(d);
      if(mode==='closed')return {date:d,slots:[]};
      const slots=[0,1].flatMap(i=>{const open=row.querySelector('[data-calendar-open="'+i+'"]').value,close=row.querySelector('[data-calendar-close="'+i+'"]').value;if(!open&&!close)return [];if(!time.test(open)||!time.test(close)||(close!=='00:00'&&close<=open))throw Error('Revisá los turnos de la fecha '+d+'. El cierre debe ser posterior a la apertura.');return [{open,close}];}).sort((a,b)=>a.open.localeCompare(b.open));
      if(!slots.length||(slots.length===2&&(slots[0].close==='00:00'||slots[1].open<slots[0].close)))throw Error('Completá los horarios especiales sin turnos superpuestos para '+d+'.');
      return {date:d,slots};
    }).sort((a,b)=>a.date.localeCompare(b.date));
    const from=form.elements.namedItem('vacationFrom')?.value||'',to=form.elements.namedItem('vacationTo')?.value||'';
    if((from||to)&&(!date(from)||!date(to)||from>to||Date.parse(to)-Date.parse(from)>365*86400000))throw Error('Revisá las fechas de vacaciones. El período debe ser de hasta 366 días inclusive.');
    return {exceptions,vacation:from&&to?{from,to}:null};
  }
  function refreshCatalogCalendar(form){
    const box=form?.querySelector('[data-catalog-calendar]');if(!box)return;
    const rows=[...box.querySelectorAll('[data-catalog-calendar-row]')];
    for(const row of rows){const turns=row.querySelector('[data-calendar-turns]'),closed=row.querySelector('[data-calendar-mode]').value==='closed';turns.hidden=closed;for(const field of turns.querySelectorAll('input'))field.disabled=closed;}
    const add=box.querySelector('[data-catalog-calendar-add]');add.disabled=rows.length>=24;box.querySelector('[data-catalog-calendar-count]').textContent=rows.length+'/24 fechas';
  }
  function catalogOverview(c,products,selected,link,state){
    const listed=products.filter(p=>selected.has(String(p.id))),available=listed.filter(p=>!!p.available).length;
    const imageCount=Number(c.imageCount)||0,imageLimit=Number(c.imageLimit)||0;
    const metrics=[['box-seam',listed.length,'Seleccionados'],['check-circle',available,'Disponibles'],['dash-circle',listed.length-available,'No disponibles'],['image',imageCount+' / '+imageLimit,'Fotografías']];
    const tips=[];
    if(!c.available)tips.push(['general','Revisá la disponibilidad del catálogo con tu licencia.']);
    else{
      if(!listed.length)tips.push(['products','Seleccioná productos o servicios para mostrar.']);
      if(!c.profile?.headline&&!c.profile?.description)tips.push(['general','Agregá una frase o presentación de tu negocio.']);
      if(!c.whatsapp&&(c.profile?.salesMode==='whatsapp'||(c.ordersAvailable!==false&&(!c.profile?.salesMode||c.profile.salesMode==='orders'))))tips.push(['contacts','Configurá un WhatsApp para facilitar las consultas.']);
      if(!c.enabled)tips.push(['general','Publicá el catálogo cuando termines de configurarlo.']);
    }
    return '<section data-catalog-pane="overview" class="ms-catalog-overview" aria-label="Resumen del catálogo"><div class="ms-catalog-summary"><div><h4 class="h6 mb-1">Tu tienda online</h4><p class="small text-muted mb-0">'+esc(state)+'</p></div><div class="ms-catalog-overview-actions">'+(link?'<a class="btn btn-sm btn-outline-bakery" href="'+esc(link)+'" target="_blank" rel="noopener noreferrer"><i class="bi bi-eye me-1" aria-hidden="true"></i> Ver catálogo</a><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-copy>Copiar enlace</button><button type="button" class="btn btn-sm btn-outline-success" data-catalog-share>Compartir</button>':'<button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="general">Configurar publicación</button>')+'</div>'+(link?'<small class="ms-catalog-public-link" title="'+esc(link)+'">'+esc(link)+'</small><small data-catalog-share-status role="status" class="text-muted"></small>':'')+'</div><div class="ms-catalog-metrics" aria-label="Resumen de la configuración guardada">'+metrics.map(([icon,value,label])=>'<div class="ms-catalog-metric"><i class="bi bi-'+icon+'" aria-hidden="true"></i><div><strong data-catalog-metric="'+esc(icon)+'">'+esc(value)+'</strong><small>'+esc(label)+'</small></div></div>').join('')+'</div><div class="ms-catalog-checklist"><h4 class="h6 mb-2">'+(tips.length?'Sugerencias de configuración':'Configuración revisada')+'</h4>'+(tips.length?tips.map(([key,label])=>'<button type="button" class="ms-catalog-tip" data-catalog-jump="'+esc(key)+'"><i class="bi bi-arrow-right-circle" aria-hidden="true"></i><span>'+esc(label)+'</span><i class="bi bi-chevron-right" aria-hidden="true"></i></button>').join(''):'<p class="small text-muted mb-0">Tu catálogo tiene los datos básicos configurados.</p>')+'<small class="text-muted d-block mt-2">El resumen refleja los últimos datos guardados.</small></div></section>';
  }
  function catalogDraftBanner(draft,ready,live,products){
    if(ready===undefined)return '';
    if(!ready)return '<div class="border rounded p-3 mb-3"><strong>Borradores temporalmente no disponibles</strong><p class="small text-muted mb-2">No se publicarán cambios sin confirmación. Volvé a cargar la configuración.</p><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-reload>Reintentar</button></div>';
    if(!draft)return '<div class="border rounded p-3 mb-3" data-catalog-draft-banner><strong>Sin borrador guardado</strong><p class="small text-muted mb-0">Guardá los cambios antes de publicar.</p></div>';
    const s=draft.settings||{},p=s.profile||{},selected=new Set(s.productIds||[]),active=products.filter(x=>selected.has(String(x.id))),missing=selected.size-active.length;
    const date=new Date(draft.updatedAt),stamp=Number.isFinite(date.getTime())?date.toLocaleString('es-PY',{timeZone:'America/Asuncion'}):'';
    const review=[['Publicación',s.enabled?'Visible al público':'Pausado'],['Productos seleccionados',String(selected.size)],['Disponibles actualmente',String(active.filter(x=>x.available).length)],['Modalidad',({orders:'Pedidos online',browse:'Solo catálogo',whatsapp:'Consultas por WhatsApp'})[p.salesMode]||'Pedidos online'],['Frase',p.headline||'Sin frase'],['Contacto principal',s.whatsapp||'Sin WhatsApp'],['Horarios especiales',String(p.schedule?.exceptions?.length||0)],['Vacaciones',p.schedule?.vacation?p.schedule.vacation.from+' a '+p.schedule.vacation.to:'Sin vacaciones']];
    return '<div class="border rounded p-3 mb-3" data-catalog-draft-banner><strong>Borrador privado guardado</strong><p class="small text-muted mb-2">'+esc(stamp)+' · Los compradores siguen viendo la versión publicada.</p>'+(draft.conflict?'<p class="text-danger small">La configuración publicada cambió desde que se guardó el borrador. Revisá los datos publicados y descartá este borrador antes de crear uno nuevo.</p>':'')+(missing?'<p class="text-danger small">Hay '+missing+' productos que ya no están disponibles para publicación.</p>':'')+'<details class="ms-catalog-optional"><summary>Revisar borrador</summary><div class="mt-2">'+review.map(([k,v])=>'<div class="d-flex flex-wrap justify-content-between gap-2 border-bottom py-1 small"><span>'+esc(k)+'</span><strong style="overflow-wrap:anywhere;min-width:0">'+esc(v)+'</strong></div>').join('')+'<small class="text-muted d-block mt-2">Revisá también el diseño y los contactos en sus secciones. Los precios y stock son los del inventario vigente.</small></div></details><div class="d-flex gap-2 flex-wrap mt-3"><button type="button" class="btn btn-bakery btn-sm" data-catalog-draft-action="publish" '+(draft.conflict||missing?'disabled':'')+'>Publicar borrador</button><button type="button" class="btn btn-outline-danger btn-sm" data-catalog-draft-action="discard">Descartar borrador</button></div><small class="text-muted d-block mt-2" data-catalog-draft-status role="status"></small></div>';
  }
  // The tariff becomes public only after explicit owner opt-in and publication.
  function deliveryTariffBandRow(band={}){
    return '<div class="row g-2 border rounded p-2 mt-2 align-items-end" data-delivery-band><div class="col-12 col-sm-5"><label class="form-label small">Hasta (km)<input class="form-control" type="number" min="0.001" max="20000" step="0.001" data-band-km aria-label="Distancia máxima en kilómetros" value="'+esc(Number.isSafeInteger(band.maxMeters)?band.maxMeters/1000:'')+'"></label></div><div class="col-12 col-sm-5"><label class="form-label small">Costo (Gs.)<input class="form-control" type="number" min="0" max="1000000" step="1" data-band-fee aria-label="Costo del rango en guaraníes" value="'+esc(band.fee??'')+'"></label></div><div class="col-12 col-sm-2"><button type="button" class="btn btn-sm btn-outline-danger" data-delivery-band-remove>Quitar</button></div></div>';
  }
  function deliveryTariffDraftFields(c){
    if(c.deliveryTariffDraftAvailable!==true)return '';
    const rule=c.profile?.deliveryTariffDraft||{mode:'fixed'},mode=rule.mode||'fixed',bands=Array.isArray(rule.bands)?rule.bands.slice(0,20):[];
    const options=[['fixed','Precio fijo'],['distance','Por distancia GPS'],['manual','Confirmado por caja']];
    return '<section class="border rounded p-3 mt-3" data-delivery-tariff-editor><h5 class="h6">Tarifas personalizadas</h5><p class="small text-muted">Guardá y publicá la configuración. Con la tarifa automática activa, el comprador verá el delivery en el total y confirmará su pedido una sola vez.</p>'+(mode==='distance'&&c.profile?.deliveryTariffActive!==true?'<p class="alert alert-warning small">La tarifa por distancia está guardada, pero todavía no está activa. Cargá el GPS exacto del local y activá la tarifa al publicar.</p>':'')+'<label class="form-label" for="deliveryTariffMode">Modalidad de cobro</label><select id="deliveryTariffMode" class="form-select" name="deliveryTariffMode">'+options.map(([v,label])=>'<option value="'+v+'" '+(mode===v?'selected':'')+'>'+label+'</option>').join('')+'</select><div data-delivery-distance-fields '+(mode==='distance'?'':'hidden')+'><p class="small text-muted mt-2 mb-0">Definí límites acumulados, de menor a mayor. El último rango determina la cobertura. Las distancias se medirán en línea recta desde el local.</p><div data-delivery-bands>'+bands.map(deliveryTariffBandRow).join('')+'</div><button type="button" class="btn btn-sm btn-outline-bakery mt-2" data-delivery-band-add '+(bands.length>=20?'disabled':'')+'>Agregar rango</button><label class="form-label mt-3" for="deliveryTariffOutside">Fuera de cobertura</label><select class="form-select" id="deliveryTariffOutside" name="deliveryTariffOutside"><option value="manual" '+(rule.outside!=='unavailable'?'selected':'')+'>Consultar con el cajero</option><option value="unavailable" '+(rule.outside==='unavailable'?'selected':'')+'>No aceptar delivery</option></select><small class="text-muted">Configurá también la ubicación GPS del local en Contacto y ubicación.</small></div><div class="row g-2 mt-2"><div class="col-12 col-md-6"><label class="form-label" for="deliveryTariffMinimum">Pedido mínimo (Gs., opcional)</label><input class="form-control" type="number" id="deliveryTariffMinimum" name="deliveryTariffMinimum" min="0" max="1000000000" step="1" value="'+esc(rule.minimumSubtotal??'')+'"></div><div class="col-12 col-md-6"><label class="form-label" for="deliveryTariffFree">Envío gratis desde (Gs., opcional)</label><input class="form-control" type="number" id="deliveryTariffFree" name="deliveryTariffFree" min="0" max="1000000000" step="1" value="'+esc(rule.freeFrom??'')+'"></div></div><small class="text-muted">El envío gratuito se aplica dentro de cobertura. La modalidad manual se conserva como borrador; fuera de cobertura se debe consultar al negocio antes de pedir.</small>'+(c.deliveryTariffCheckoutAvailable===true?'<div class="form-check form-switch mt-3"><input class="form-check-input" type="checkbox" id="deliveryTariffActive" name="deliveryTariffActive" '+(c.profile?.deliveryTariffActive===true?'checked':'')+'><label class="form-check-label" for="deliveryTariffActive">Activar tarifa automática al publicar</label></div>':'')+'</section>';
  }
  function deliveryTariffDraftValues(form){
    const editor=form.querySelector('[data-delivery-tariff-editor]');if(!editor)return undefined;
    const mode=form.elements.deliveryTariffMode.value,rule={mode};
    if(!['fixed','distance','manual'].includes(mode))throw Error('Elegí una modalidad de delivery válida.');
    for(const [name,key] of [['deliveryTariffMinimum','minimumSubtotal'],['deliveryTariffFree','freeFrom']]){
      const field=form.elements[name];if(field.value==='')continue;const value=Number(field.value);
      if(!Number.isSafeInteger(value)||value<0||value>1000000000)throw Error('Ingresá importes válidos en guaraníes.');
      rule[key]=value;
    }
    if(rule.freeFrom!==undefined&&rule.freeFrom<(rule.minimumSubtotal??0))throw Error('El envío gratuito no puede comenzar por debajo del pedido mínimo.');
    if(mode==='distance'){
      rule.outside=form.elements.deliveryTariffOutside.value;let previous=0;
      rule.bands=[...editor.querySelectorAll('[data-delivery-band]')].map(row=>{
        const km=row.querySelector('[data-band-km]').value,rawFee=row.querySelector('[data-band-fee]').value;
        const maxMeters=Math.round(Number(km)*1000),fee=Number(rawFee);
        if(!/^\d+(?:\.\d{1,3})?$/.test(km)||!rawFee||!Number.isSafeInteger(maxMeters)||maxMeters<=previous||maxMeters>20000000||!Number.isSafeInteger(fee)||fee<0||fee>1000000)throw Error('Completá rangos crecientes sin repetir distancias, con costos válidos.');
        previous=maxMeters;return {maxMeters,fee};
      });
      if(!rule.bands.length||rule.bands.length>20)throw Error('Agregá entre 1 y 20 rangos de distancia.');
    }
    return rule;
  }
  function syncDeliveryTariffEditor(form){
    const editor=form?.querySelector('[data-delivery-tariff-editor]');if(!editor)return;
    const distance=editor.querySelector('[data-delivery-distance-fields]');distance.hidden=form.elements.deliveryTariffMode.value!=='distance';
    // Hidden range inputs should not block validation of fixed/manual drafts.
    distance.querySelectorAll('input').forEach(input=>input.disabled=distance.hidden);
    editor.querySelector('[data-delivery-band-add]').disabled=editor.querySelectorAll('[data-delivery-band]').length>=20;
  }
  function renderCatalogSettings(data){
    if(!catalogOwner())return '';
    const live=data.catalogSettings,draft=data.catalogDraft,c=draft?.settings?{...live,...draft.settings}:live;
    if(!live||live.error)return '<article class="panel settings-card mb-3"><h3>Mi catálogo online</h3><p class="text-muted">No se pudo consultar la configuración. Los pedidos existentes siguen disponibles.</p><button type="button" class="btn btn-outline-bakery btn-sm" data-catalog-reload>Reintentar</button></article>';
    const products=Array.isArray(c.products)?c.products:[],selected=new Set(c.productIds||[]),link=live.accepting?catalogLink(live.path):'';
    const state=live.accepting?(live.scheduleOpen===false?'Cerrado por horario':'Publicado'):live.available?'Pausado':'No disponible con esta licencia';
    const pf=c.profile&&typeof c.profile==='object'?c.profile:{},contacts=Array.isArray(pf.contacts)?pf.contacts.slice(0,4):[];
    const imageLimit=Number(c.imageLimit)||0,imageCount=Number(c.imageCount)||0,media=Array.isArray(c.media)?c.media:[];
    const mediaOptions='<option value="cover">Portada del catálogo</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+(selected.has(String(p.id))?'':' (no publicado)')+'</option>').join('');
    const mediaEditor=c.available?'<article class="panel settings-card mb-3"><h3>Presentación de productos y portada</h3><p class="text-muted small">Fotografías: <strong id="catalogMediaUsage">'+imageCount+' de '+imageLimit+'</strong> según tu licencia. La portada se cuenta por separado. Se conserva el precio real del inventario.</p><form data-erp-form="catalog-media" class="row g-3"><div class="col-12"><label class="form-label" for="catalogMediaKey">Editar</label><select class="form-select" id="catalogMediaKey" name="key">'+mediaOptions+'</select></div><div class="col-12"><label class="form-label" for="catalogMediaDescription">Descripción comercial</label><textarea class="form-control" id="catalogMediaDescription" name="description" maxlength="300" rows="2">'+esc(media.find(x=>x.key==='cover')?.description||'')+'</textarea></div><div class="col-12 col-md-6"><label class="form-label" for="catalogMediaPromotion">Etiqueta o mensaje promocional</label><input class="form-control" id="catalogMediaPromotion" name="promotion" maxlength="80" value="'+esc(media.find(x=>x.key==='cover')?.promotion||'')+'"><small class="text-muted">No modifica ni descuenta el precio.</small></div><div class="col-12 col-md-6"><label class="form-label" for="catalogMediaImage">Fotografía (opcional)</label><input class="form-control" type="file" accept="image/jpeg,image/png,image/webp" id="catalogMediaImage" name="image"><small class="text-muted" id="catalogMediaImageState">'+(media.find(x=>x.key==='cover')?.hasImage?'Imagen guardada':'Sin imagen')+' · Compresión automática</small></div><div class="col-12 d-flex flex-wrap gap-3"><label class="form-check-label"><input class="form-check-input me-1" type="checkbox" name="featured" id="catalogMediaFeatured" disabled> Destacar producto</label><label class="form-check-label"><input class="form-check-input me-1" type="checkbox" name="removeImage" id="catalogMediaRemove"> Quitar imagen actual</label></div><div class="col-12"><button class="btn btn-bakery" type="submit">Guardar presentación</button><small class="text-muted ms-2" id="catalogMediaStatus" role="status"></small></div></form></article>':'';
    const field=(key,label,max,placeholder='')=>'<label class="form-label mt-2" for="catalogProfile_'+key+'">'+esc(label)+'</label><input class="form-control" id="catalogProfile_'+key+'" name="profile_'+key+'" maxlength="'+max+'" placeholder="'+esc(placeholder)+'" value="'+esc(pf[key]??'')+'">';
    const contactRows=Array.from({length:4},(_,i)=>{const x=contacts[i]||{};return '<div class="border rounded p-2 mt-2"><small class="text-muted">Contacto adicional '+(i+1)+'</small><div class="row g-2 mt-1"><div class="col-12 col-sm-5"><label class="form-label" for="catalogContactLabel'+i+'">Área o sucursal</label><input class="form-control" id="catalogContactLabel'+i+'" name="contactLabel'+i+'" maxlength="40" placeholder="Atención al cliente" value="'+esc(x.label||'')+'"></div><div class="col-12 col-sm-7"><label class="form-label" for="catalogContactNumber'+i+'">WhatsApp</label><div class="input-group"><input class="form-control" type="tel" id="catalogContactNumber'+i+'" name="contactNumber'+i+'" maxlength="30" placeholder="+595..." value="'+esc(x.number?'+'+x.number:'')+'"><button type="button" class="btn btn-outline-success" data-catalog-test-wa="'+i+'">Probar</button></div></div></div></div>';}).join('');
    const colors=[['','Color de mi negocio'],['#176b65','Verde petróleo'],['#24496b','Azul corporativo'],['#633d83','Violeta'],['#8b4726','Terracota'],['#414b56','Gris grafito'],['#18181b','Negro'],['#9d174d','Borgoña']];
    const colorOptions=colors.map(([v,label])=>'<option value="'+esc(v)+'" '+((pf.color||'')===v?'selected':'')+'>'+esc(label)+'</option>').join('');
    const identityFields='<div class="row g-3"><div class="col-12 col-xl-6">'+field('headline','Frase principal o eslogan',100,'Tu tienda, más cerca de vos')+field('description','Mensaje de bienvenida o descripción',400,'Contá qué ofrece tu comercio')+'</div><div class="col-12 col-xl-6"><label class="form-label mt-2" for="catalogProfile_color">Color del catálogo</label><div class="input-group"><input id="catalogProfile_color" name="profile_color" class="form-control" maxlength="7" pattern="#[0-9A-Fa-f]{6}" placeholder="#176b65" value="'+esc(pf.color||'')+'" aria-label="Color hexadecimal"><input type="color" class="form-control form-control-color" data-catalog-color-picker aria-label="Elegir color" value="'+esc(/^#[0-9a-f]{6}$/i.test(pf.color||'')?pf.color:'#176b65')+'"></div><small class="text-muted">Elegí cualquier color o dejá vacío para usar el de tu negocio.</small><small class="text-muted">El logo se personaliza desde Diseño. El color puede ser diferente al de tu negocio.</small></div></div>';
    const locationFields='<div class="row g-2"><div class="col-12 col-md-6">'+field('address','Dirección pública',200,'Calle y número del local')+'</div><div class="col-12 col-md-6">'+field('city','Ciudad y país',100,'Ciudad del Este, Paraguay')+'</div><div class="col-12 col-md-6"><label class="form-label mt-2" for="catalogLat">Latitud (opcional)</label><input class="form-control" type="number" id="catalogLat" name="profile_latitude" min="-90" max="90" step="any" value="'+esc(pf.latitude??'')+'"></div><div class="col-12 col-md-6"><label class="form-label mt-2" for="catalogLon">Longitud (opcional)</label><input class="form-control" type="number" id="catalogLon" name="profile_longitude" min="-180" max="180" step="any" value="'+esc(pf.longitude??'')+'"></div></div><small class="d-block text-muted mt-2">Copiá las coordenadas de tu local desde Google Maps si querés una ubicación exacta. Si las dejás vacías, se usa la dirección pública. Para la tarifa por distancia se necesitan las coordenadas exactas del local. Podés usar tu ubicación actual estando en el negocio.</small>'+field('hours','Horarios de atención',180,'Lun a sáb, 08:00 a 19:00')+field('instagram','Usuario de Instagram (sin @)',30,'nombre_del_negocio')+field('deliveryInfo','Zonas y condiciones de entrega',300,'Entrega en zonas habilitadas, consultar disponibilidad');
    const mapFields=field('mapUrl','Enlace de Google Maps (opcional)',1500,'https://maps.app.goo.gl/...')+'<div class="d-flex flex-wrap gap-2 mt-2"><button type="button" class="btn btn-outline-primary btn-sm" data-catalog-map="gps">Usar ubicación actual del local</button><button type="button" class="btn btn-outline-primary btn-sm" data-catalog-map="coordinates">Pegar coordenadas de Google Maps</button><button type="button" class="btn btn-outline-primary btn-sm" data-catalog-map="search">Buscar en Google Maps</button><button type="button" class="btn btn-outline-secondary btn-sm" data-catalog-map="view">Ver ubicación</button><button type="button" class="btn btn-outline-danger btn-sm" data-catalog-map="clear">Eliminar ubicación</button></div><small class="text-muted d-block mt-2">Buscá tu comercio y copiá su enlace. Para calcular el delivery, usá el GPS estando en el local o copiá las coordenadas exactas del pin y pegá ambas juntas. Un enlace corto por sí solo no indica las coordenadas. El enlace tiene prioridad para mostrar la ubicación pública. No se utiliza una API de pago.</small>';
    const featuredIds=new Set(media.filter(m=>m.featured===true).map(m=>String(m.key)));
    const categories=[...new Set(products.map(p=>String(p.category||'').trim()))].sort((a,b)=>a.localeCompare(b,'es'));
    const filters='<div class="row g-2 mb-2"><div class="col-12"><label class="form-label small" for="catalogProductSearch">Buscar productos</label><input class="form-control form-control-sm" type="search" id="catalogProductSearch" data-catalog-product-filter placeholder="Nombre o categoría"></div><div class="col-12 col-md-6"><label class="form-label small" for="catalogProductCategory">Categoría</label><select class="form-select form-select-sm" id="catalogProductCategory" data-catalog-product-filter><option value="all">Todas las categorías</option>'+categories.map(category=>'<option value="'+esc('category:'+category)+'">'+esc(category||'Sin categoría')+'</option>').join('')+'</select></div><div class="col-12 col-md-6"><label class="form-label small" for="catalogProductStatus">Disponibilidad</label><select class="form-select form-select-sm" id="catalogProductStatus" data-catalog-product-filter><option value="all">Todas</option><option value="available">En stock</option><option value="unavailable">No disponible</option></select></div><div class="col-12 col-md-6"><label class="form-label small" for="catalogProductSelection">Publicación</label><select class="form-select form-select-sm" id="catalogProductSelection" data-catalog-product-filter><option value="all">Todos</option><option value="selected">Seleccionados</option><option value="unselected">Sin seleccionar</option><option value="featured">Destacados</option></select></div><div class="col-12 col-md-6"><label class="form-label small" for="catalogProductSort">Orden de esta lista</label><select class="form-select form-select-sm" id="catalogProductSort" data-catalog-product-filter><option value="original">Original</option><option value="name">Nombre A–Z</option><option value="category">Categoría y nombre</option><option value="price-asc">Menor precio</option><option value="price-desc">Mayor precio</option></select></div></div>';
    const previewSlug=live.accepting&&typeof live.slug==='string'&&/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(live.slug)?live.slug:'',publishedIds=new Set(live.productIds||[]),previewMedia=new Map(media.map(m=>[m.key,m]));
    const row=(p,index)=>'<label class="d-flex align-items-start gap-2 border-bottom py-2" data-catalog-product data-preview-photo="'+esc(previewMedia.get(p.id)?.hasImage?(previewSlug&&publishedIds.has(p.id)?'/api/catalog/asset?slug='+encodeURIComponent(previewSlug)+'&key='+encodeURIComponent(p.id):'pending'):'')+'" data-product-index="'+index+'" data-product-name="'+esc(p.name||'')+'" data-product-category="'+esc(String(p.category||'').trim())+'" data-product-price="'+esc(Number.isFinite(Number(p.price))?Number(p.price):0)+'" data-product-available="'+String(!!p.available)+'" data-product-featured="'+String(featuredIds.has(String(p.id)))+'"><input type="checkbox" class="form-check-input mt-1" name="productIds" value="'+esc(p.id)+'" '+(selected.has(String(p.id))?'checked':'')+'><span class="flex-grow-1" style="min-width:0;overflow-wrap:anywhere"><strong>'+esc(p.name)+'</strong><small class="d-block text-muted">'+esc(p.category||'Sin categoría')+' · '+money(p.price)+'</small>'+(featuredIds.has(String(p.id))?'<small class="d-block text-muted"><i class="bi bi-star-fill me-1" aria-hidden="true"></i>Destacado</small>':'')+'</span><small class="'+(p.available?'text-success':'text-muted')+'">'+(p.available?'En stock':'No disponible')+'</small></label>';
    return (c.ordersAvailable!==false?renderMenuDraft(c)+renderPreparationSettings(c):'')+'<article class="panel settings-card mb-3"><div class="d-flex justify-content-between flex-wrap align-items-center gap-2 mb-3"><div><h3 class="mb-0">Configuración de tu catálogo</h3></div><span data-catalog-live-state class="badge '+(live.accepting&&live.scheduleOpen!==false?'bg-success':'bg-secondary')+'">'+esc(state)+'</span></div>'
      +catalogDraftBanner(draft,data.draftReady,live,products)+catalogOverview(live,products,new Set(live.productIds||[]),link,state)
      +'<form data-erp-form="catalog-settings" class="row g-3" data-preview-cover="'+esc(previewMedia.get('cover')?.hasImage?(previewSlug?'/api/catalog/asset?slug='+encodeURIComponent(previewSlug)+'&key=cover':'pending'):'')+'"><div class="col-12" data-catalog-pane="general"><div class="border rounded p-3"><h4 class="h6">Identidad y publicación</h4><p class="small text-muted">El nombre corresponde a tu negocio. Personalizá el logo desde Diseño y elegí cómo atender a tus clientes.</p>'+identityFields+'<div class="form-check mt-3"><input class="form-check-input" type="checkbox" id="catalogEnabled" name="enabled" '+(c.enabled&&c.available?'checked':'')+' '+(!c.available?'disabled':'')+'><label class="form-check-label" for="catalogEnabled">Catálogo visible al aplicar los cambios</label></div>'
      +(!c.available?'<p class="small text-muted mt-2">Se requiere una licencia activa con Disponibilidad.</p>':c.ordersAvailable===false?'<p class="small text-muted mt-2">Podés publicar productos y servicios o recibir consultas por WhatsApp. El carrito de pedidos y cocina requieren los módulos correspondientes.</p>':'')
      +(link?'<div class="mt-2"><button class="btn btn-sm btn-outline-bakery" type="button" data-catalog-jump="overview">Ver enlace y compartir</button></div>':'<p class="small text-muted mt-2 mb-0">Tu enlace exclusivo se generará al guardar la primera publicación.</p>')+'</div></div>'
      +'<div class="col-12" data-catalog-pane="contacts"><div class="border rounded p-3"><h4 class="h6">Contactos comerciales</h4><label for="catalogWhatsapp" class="form-label">WhatsApp principal · Pedidos y pagos</label><div class="input-group"><input class="form-control" id="catalogWhatsapp" name="whatsapp" type="tel" autocomplete="off" maxlength="30" placeholder="+595 9XX XXX XXX" value="'+esc(c.whatsapp?('+'+c.whatsapp):'')+'"><button class="btn btn-outline-success" type="button" data-catalog-test-wa>Probar</button></div><small class="d-block text-muted mt-2">Dejá todos los números vacíos para desactivar WhatsApp. Los contactos adicionales son para consultas; la transferencia se coordina únicamente con el número principal. Todos los números guardados serán públicos.</small><details class="ms-catalog-optional" '+(contacts.length?'open':'')+'><summary>Contactos adicionales ('+contacts.length+'/4)</summary>'+contactRows+'</details></div></div>'
      +'<div class="col-12" data-catalog-pane="orders" '+(c.ordersAvailable===false?'hidden':'')+'><div class="border rounded p-3"><h4 class="h6">Recepción de pedidos</h4><div class="form-check"><input class="form-check-input" type="checkbox" id="catalogPickup" name="pickup" '+(c.pickup!==false?'checked':'')+'><label class="form-check-label" for="catalogPickup">Retiro en el local</label></div><div class="form-check form-switch mt-2"><input class="form-check-input" type="checkbox" role="switch" id="catalogDelivery" name="delivery" '+(c.delivery!==false?'checked':'')+'><label class="form-check-label fw-semibold" for="catalogDelivery">Servicio de delivery</label></div><p class="small text-muted mb-2">Al desactivarlo y publicar los cambios, no se aceptarán nuevos envíos. Los repartos pendientes podrán finalizar normalmente.</p><div data-catalog-delivery-fee '+(c.delivery===false?'hidden':'')+'><label class="form-label mt-2" for="catalogDeliveryFee">Costo fijo de delivery (Gs.)</label><input class="form-control" type="number" id="catalogDeliveryFee" name="deliveryFee" min="0" max="1000000" step="1" required value="'+esc(c.deliveryFee??0)+'"><small class="text-muted">0 = envío gratuito. El importe se agrega al total.</small>'+deliveryTariffDraftFields(c)+'</div><label class="form-label mt-2" for="catalogLimit">Límite diario de pedidos</label><input class="form-control" type="number" id="catalogLimit" name="dailyLimit" min="1" max="200" required value="'+esc(c.dailyLimit||30)+'"><small class="text-muted">Efectivo al retirar/recibir. Transferencia solo con WhatsApp configurado.</small></div></div>'
      +'<div class="col-12" data-catalog-pane="contacts"><div class="border rounded p-3"><h4 class="h6">Ubicación y redes</h4>'+locationFields+mapFields+'</div></div><div class="col-12" data-catalog-pane="hours">'+catalogScheduleFields(pf)+'</div>'
      +'<div class="col-12" data-catalog-pane="design"><div class="border rounded p-3"><h4 class="h6">Diseño y presentación</h4>'+catalogDesignFields(pf,field,c.ordersAvailable!==false)+'</div></div>'
      +'<div class="col-12" data-catalog-pane="products"><div class="border rounded p-3"><div class="d-flex justify-content-between flex-wrap gap-2"><h4 class="h6" data-catalog-products-heading>Productos publicados</h4><small class="text-muted" id="catalogSelectedCount">'+selected.size+' seleccionados</small></div>'+filters+'<div class="ms-catalog-product-actions"><button type="button" class="btn btn-outline-bakery btn-sm" data-catalog-products-bulk="select">Seleccionar visibles</button><button type="button" class="btn btn-outline-secondary btn-sm" data-catalog-products-bulk="clear">Quitar visibles</button><button type="button" class="btn btn-outline-secondary btn-sm" data-catalog-products-reset>Limpiar filtros</button></div><small class="text-muted d-block mb-2" data-catalog-visible-count role="status"></small><div data-catalog-product-list style="max-height:420px;overflow-y:auto">'+products.map(row).join('')+'</div><p data-catalog-no-products class="small text-muted mt-2" hidden>No hay productos que coincidan con los filtros.</p><small class="text-muted d-block mt-2">Seleccioná hasta 500 productos. Los precios corresponden a tus productos. En modo pedidos, el stock se descuenta al registrar la venta.</small>'+catalogOrderingFields(pf)+'</div></div>'
      +'<div class="col-12" data-catalog-pane="orders" '+(c.ordersAvailable===false?'hidden':'')+'><div class="border rounded p-3"><h4 class="h6">Integración comercial</h4><p class="mb-0 small text-muted">Pedidos y entregas → confirmación del comercio → registro del cobro → ventas, inventario y caja. Nunca se considera una transferencia pagada solo por abrir WhatsApp.</p></div></div>'
      +'<div class="col-12 ms-catalog-savebar"><button class="btn btn-bakery" type="submit"><i class="bi bi-check2-circle me-1" aria-hidden="true"></i> '+(data.draftReady===undefined?'Guardar configuración':'Guardar borrador')+'</button>'+(data.draftReady===true?'<button class="btn btn-outline-success ms-2" type="submit" data-catalog-save-publish="true">Guardar y publicar</button>':'')+'<small role="status" id="catalogSettingsStatus" class="text-muted"></small></div></form></article>'+(c.available&&catalogPageActive()?'<article class="panel settings-card mb-3" id="catalogPromotionsPanel"></article>':'')+mediaEditor;
  }
  // BEGIN MS_CATALOG_WORKSPACE
  const catalogIndustryGuidance={
    comercios_generales:['Comercio general','Productos','Organizá categorías, precios y disponibilidad.'],
    restaurantes:['Restaurante / pizzería','Productos y platos','Mostrá platos y, con pedidos habilitados, tamaños, sabores y extras.'],
    cafeterias_bares:['Cafetería / bar','Productos y bebidas','Mostrá bebidas y alimentos; configurá el menú si corresponde.'],
    panaderias:['Panadería / confitería','Productos','Publicá productos de elaboración diaria y disponibilidad real.'],
    despensas_minimercados:['Despensa / supermercado','Productos','Seleccioná artículos, categorías y precios vigentes.'],
    tiendas_ropa_calzados:['Ropa y calzados','Productos y colecciones','Destacá colecciones, fotografías y promociones.'],
    ferreterias:['Ferretería','Productos','Mostrá materiales, referencias y existencias.'],
    electronica_tecnologia:['Electrónica y tecnología','Productos','Destacá equipos, accesorios y características.'],
    carnicerias_pollerias:['Carnicería / pollería','Productos','Publicá cortes y productos con sus precios y unidades.'],
    fruterias_verdulerias:['Frutería / verdulería','Productos','Mostrá productos frescos y disponibilidad actual.'],
    farmacias:['Farmacia','Productos','Mostrá productos permitidos y sus condiciones de disponibilidad.'],
    distribuidoras:['Distribuidora','Productos','Presentá categorías y condiciones comerciales de entrega.'],
    talleres_mecanicos:['Taller mecánico','Productos y servicios','Describí trabajos, repuestos y formas de consulta.'],
    barberias_peluquerias:['Barbería / peluquería','Servicios y productos','Presentá servicios, precios y formas de consulta.'],
    centros_estetica:['Centro de estética','Servicios y productos','Describí tratamientos y productos con sus condiciones.'],
    reparacion_celulares_computadoras:['Reparación de equipos','Servicios y productos','Presentá reparaciones, repuestos y canales de consulta.'],
    empresas_servicios:['Servicios','Servicios y productos','Describí prestaciones, precios y formas de contacto.'],
    otro_rubro:['Otro rubro','Productos y servicios','Personalizá la presentación según tu actividad.'],
    minimercados:['Minimercado','Productos','Seleccioná artículos, categorías y precios vigentes.'],
    despensas:['Despensa','Productos','Seleccioná artículos, categorías y precios vigentes.'],
    tiendas:['Tienda','Productos','Presentá artículos, fotografías y promociones.']
  };
  function catalogWorkspaceGuide(industry){return Object.prototype.hasOwnProperty.call(catalogIndustryGuidance,industry)?catalogIndustryGuidance[industry]:catalogIndustryGuidance.otro_rubro;}
  function catalogOrderingFields(pf){
    const o=pf.ordering||{};
    return '<div class="border rounded p-3 mt-3" data-catalog-ordering><h5 class="h6">Orden de la tienda pública</h5><p class="small text-muted">Organizá los productos seleccionados. No modifica el inventario ni los precios.</p><label class="form-label" for="catalogPublicOrderMode">Orden de publicación</label><select class="form-select" id="catalogPublicOrderMode" name="ordering_mode"><option value="default" '+(o.mode!=='custom'?'selected':'')+'>Automático</option><option value="custom" '+(o.mode==='custom'?'selected':'')+'>Personalizado</option></select><label class="form-check mt-2"><input type="checkbox" name="ordering_featured" class="form-check-input" '+(o.featuredFirst!==false?'checked':'')+'> Mostrar destacados primero</label><input type="hidden" name="ordering_products" value="'+esc(JSON.stringify(Array.isArray(o.products)?o.products:[]))+'"><input type="hidden" name="ordering_categories" value="'+esc(JSON.stringify(Array.isArray(o.categories)?o.categories:[]))+'"><div data-catalog-order-editor hidden><p class="small text-muted mt-2">Usá las flechas para cambiar el orden. Las categorías agrupan los productos; los destacados tienen prioridad si activás esa opción.</p><details class="ms-catalog-optional"><summary>Categorías</summary><div data-catalog-order-list="categories" class="mt-2"></div></details><details class="ms-catalog-optional"><summary>Productos</summary><div data-catalog-order-list="products" class="mt-2" style="max-height:380px;overflow-y:auto"></div></details></div><small class="text-muted d-block mt-2">Los cambios se aplican al guardar la configuración.</small></div>';
  }
  function catalogOrderingValues(form){
    const read=key=>{try{const a=JSON.parse(form.elements.namedItem('ordering_'+key)?.value||'[]');return Array.isArray(a)?a:[];}catch(_){return [];}};
    const mode=form.elements.namedItem('ordering_mode')?.value==='custom'?'custom':'default';
    const rows=[...form.querySelectorAll('[data-catalog-product]')].filter(row=>row.querySelector('[name="productIds"]')?.checked);
    const ids=new Set(rows.map(row=>row.querySelector('[name="productIds"]').value)),categories=new Set(rows.map(row=>row.dataset.productCategory.slice(0,60)));
    return {mode,featuredFirst:form.elements.namedItem('ordering_featured')?.checked!==false,products:read('products').filter(v=>ids.has(v)),categories:read('categories').filter(v=>categories.has(v))};
  }
  function refreshCatalogOrdering(form){
    const editor=form?.querySelector('[data-catalog-order-editor]');if(!editor)return;
    const o=catalogOrderingValues(form),rows=[...form.querySelectorAll('[data-catalog-product]')].filter(row=>row.querySelector('[name="productIds"]')?.checked).sort((a,b)=>Number(a.dataset.productIndex)-Number(b.dataset.productIndex));
    editor.hidden=o.mode!=='custom';
    if(editor.hidden)return;
    const names=new Map(rows.map(row=>[row.querySelector('[name="productIds"]').value,row.dataset.productName]));
    const cats=[...new Set(rows.map(row=>row.dataset.productCategory.slice(0,60)))].sort((a,b)=>a.localeCompare(b,'es'));
    for(const [key,values,labels] of [['categories',cats,new Map(cats.map(v=>[v,v||'Sin categoría']))],['products',[...names.keys()],names]]){
      const order=[...new Set([...o[key],...values])].slice(0,500),input=form.elements.namedItem('ordering_'+key),list=editor.querySelector('[data-catalog-order-list="'+key+'"]');
      input.value=JSON.stringify(order);
      list.innerHTML=order.length?order.map((v,i)=>'<div class="d-flex align-items-center gap-2 border-bottom py-2" data-catalog-order-row><span class="flex-grow-1" style="min-width:0;overflow-wrap:anywhere">'+esc(labels.get(v))+'</span><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-order-move="'+key+':'+i+':-1" aria-label="Subir '+esc(labels.get(v))+'" '+(i===0?'disabled':'')+'>↑</button><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-order-move="'+key+':'+i+':1" aria-label="Bajar '+esc(labels.get(v))+'" '+(i===order.length-1?'disabled':'')+'>↓</button></div>').join(''):'<p class="small text-muted">Seleccioná productos primero.</p>';
    }
  }
  function refreshCatalogProductFilters(form){
    if(!form)return;
    const rows=[...form.querySelectorAll('[data-catalog-product]')],list=form.querySelector('[data-catalog-product-list]');if(!list)return;
    const val=id=>form.querySelector('#'+id)?.value||'all',fold=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es');
    const search=fold(form.querySelector('#catalogProductSearch')?.value.trim()),category=val('catalogProductCategory'),status=val('catalogProductStatus'),selection=val('catalogProductSelection'),sort=val('catalogProductSort');
    const compareName=(a,b)=>a.dataset.productName.localeCompare(b.dataset.productName,'es',{sensitivity:'base'}),original=(a,b)=>Number(a.dataset.productIndex)-Number(b.dataset.productIndex);
    rows.sort((a,b)=>(sort==='name'?compareName(a,b):sort==='category'?a.dataset.productCategory.localeCompare(b.dataset.productCategory,'es',{sensitivity:'base'})||compareName(a,b):sort==='price-asc'?Number(a.dataset.productPrice)-Number(b.dataset.productPrice):sort==='price-desc'?Number(b.dataset.productPrice)-Number(a.dataset.productPrice):original(a,b))||original(a,b));
    let visible=0,selected=0;
    for(const row of rows){
      const checked=row.querySelector('[name="productIds"]')?.checked===true,available=row.dataset.productAvailable==='true';
      if(checked)selected++;
      const matches=(!search||fold(row.dataset.productName+' '+row.dataset.productCategory).includes(search))&&(category==='all'||category==='category:'+row.dataset.productCategory)&&(status==='all'||(status==='available'?available:!available))&&(selection==='all'||(selection==='selected'?checked:selection==='unselected'?!checked:row.dataset.productFeatured==='true'));
      row.classList.toggle('d-none',!matches);row.hidden=!matches;if(matches)visible++;
    }
    // Reorder only when the sort actually changes; keep focus on the active control.
    if(rows.some((row,index)=>list.children[index]!==row)){const fragment=document.createDocumentFragment();rows.forEach(row=>fragment.appendChild(row));list.appendChild(fragment);}
    const count=form.querySelector('#catalogSelectedCount');if(count)count.textContent=selected+' seleccionados';
    const summary=form.querySelector('[data-catalog-visible-count]');if(summary)summary.textContent=visible+' de '+rows.length+' productos · '+selected+' seleccionados';
    const empty=form.querySelector('[data-catalog-no-products]');if(empty)empty.hidden=visible>0;
    form.querySelectorAll('[data-catalog-products-bulk]').forEach(button=>{button.disabled=visible===0;});refreshCatalogOrdering(form);
  }
  function catalogWorkspaceSnapshot(form){
    if(!form)return '';
    return JSON.stringify([...form.elements].filter(el=>['INPUT','SELECT','TEXTAREA'].includes(el.tagName)&&!el.hasAttribute('data-catalog-logo-file')&&!el.hasAttribute('data-catalog-product-filter')&&el.name!=='productIds').map(el=>[el.name||el.id||(el.hasAttribute('data-band-km')?'delivery-band-km':el.hasAttribute('data-band-fee')?'delivery-band-fee':''),el.type,el.type==='checkbox'||el.type==='radio'?el.checked:el.type==='file'?[...el.files].map(f=>[f.name,f.size,f.lastModified]):el.value]))+(form.dataset.erpForm==='catalog-settings'?JSON.stringify([catalogChosenSections(form),[...form.querySelectorAll('[name="productIds"]:checked')].map(el=>el.value).sort()]):'');
  }
  function catalogWorkspaceMarkClean(form){if(form)form.msCatalogBaseline=catalogWorkspaceSnapshot(form);}
  function catalogWorkspaceDirty(form){return !!form&&typeof form.msCatalogBaseline==='string'&&form.msCatalogBaseline!==catalogWorkspaceSnapshot(form);}
  // Private V1 forms: track actual edits (including line additions), never persist business data here.
  const clientDrafts=new WeakSet();
  const clientV1=()=>document.body.hasAttribute('data-ms-v1-shell')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin;
  function clientDraftForm(target){
    if(!clientV1())return null;
    const form=target?.closest?.('form[data-erp-form],form[data-task]');
    if(!form||form.matches('[data-pos-form], [data-erp-form^="catalog-"], [data-erp-form="commission-report"]')||!form.closest('.page-view.active'))return null;
    return form;
  }
  for(const eventName of ['input','change'])document.addEventListener(eventName,event=>{
    if(!event.target?.matches?.('input:not([type=search]):not([type=hidden]):not([readonly]),select,textarea:not([readonly])'))return;
    const form=clientDraftForm(event.target);if(form)clientDrafts.add(form);
  },true);
  document.addEventListener('click',event=>{
    const row=event.target?.closest?.('[data-erp-add-row],[data-erp-remove-row]');
    if(!row)return;
    if(row.hasAttribute('data-erp-remove-row')&&row.closest('.erp-line-item')?.parentElement?.querySelectorAll('.erp-line-item').length<=1)return;
    const form=clientDraftForm(row);if(form)clientDrafts.add(form);
  },true);
  document.addEventListener('reset',event=>clientDrafts.delete(event.target),true);
  // Read-only client shell adapters: reuse the POS/catalog draft markers, never change branch or data.
  window.MattsystemHomeData=async()=>{
    const scope=erpScope(),branch=activeBranchId,u=user();
    if(!scope||!branch||branch==='all'||u?.isPlatformAdmin||u?.is_platform_admin||u?.license?.valid!==true)return null;
    const modules=['sales','cash','delivery','inventory'].filter(key=>canModule(key)&&canRead(key));
    const data=Object.fromEntries(await Promise.all(modules.map(async key=>{
      try{const result=await api(key,'GET',undefined,'dashboard=1');return [key,String(result?.branchId)===String(branch)&&Array.isArray(result.days)&&Array.isArray(result.recent)?result:null];}catch{return [key,null];}
    })));
    if(scope!==erpScope()||branch!==activeBranchId)return null;
    return {branch,modules,data};
  };
  window.MattsystemHomeBranchKey=()=>String(activeBranchId||'');
  window.MattsystemClientBranchLabel=()=>activeBranchId==='all'?'Todas las sucursales':String(branchChoices.find(b=>String(b.id)===String(activeBranchId))?.name||'');
  window.MattsystemClientNavigationGuard=()=>{
    const view=$('.page-view.active');if(!view)return true;
    const pos=view.querySelector('[data-pos-form][data-pos-dirty="true"]');
    if(view.querySelector('[data-submitting="true"]')){window.alert('Esperá a que termine el registro antes de salir.');return false;}
    const catalog=view.querySelector('.ms-catalog-workspace');
    const dirty=!!pos||clientV1()&&[...view.querySelectorAll('form[data-erp-form],form[data-task]')].some(form=>clientDrafts.has(form))||!!catalog&&([...catalog.querySelectorAll('form')].some(catalogWorkspaceDirty)||!!catalog.querySelector('[data-menu-draft][data-dirty="true"]'));
    return !dirty||window.confirm('Hay cambios sin guardar. ¿Descartarlos?');
  };
  function catalogWorkspaceOtherDraft(form){const workspace=form.closest('.ms-catalog-workspace');return !!workspace&&([...workspace.querySelectorAll('form')].some(other=>other!==form&&catalogWorkspaceDirty(other))||!!workspace.querySelector('[data-menu-draft][data-dirty="true"]'));}
  function catalogWorkspaceRefreshState(content){
    const status=content.querySelector('[data-catalog-dirty]');
    if(status)status.textContent=catalogWorkspaceDirty(content.querySelector('[data-erp-form="catalog-settings"]'))?'Cambios de configuración sin guardar':content.querySelector('[data-catalog-draft-action="publish"]')?'Borrador guardado · no publicado':'Configuración guardada';
    const controls=content.querySelector('[data-catalog-publish-controls]'),form=content.querySelector('[data-erp-form="catalog-settings"]');if(controls&&form){const enabled=form.querySelector('#catalogEnabled'),active=enabled?.checked===true,count=form.querySelectorAll('[name="productIds"]:checked').length,button=controls.querySelector('[data-catalog-enable-quick]');const total=form.querySelectorAll('[name="productIds"]').length,food=controls.dataset.food==='true',orders=controls.dataset.orders==='true';button.hidden=false;button.textContent=(food?'Publicar carta'+(orders?' y pedidos':''):'Publicar catálogo')+' ('+(count||total)+')';controls.querySelector('[data-catalog-publish-hint]').textContent=count?'Publicá los '+count+' productos seleccionados con una sola confirmación.':total&&total<=500?'Si no elegiste productos, este botón propone publicar los '+total+' productos del inventario.':'Elegí los productos que querés publicar.';}
  }
  function catalogAnalyticsDate(offset=0){
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const get=k=>parts.find(p=>p.type===k).value;
    const d=new Date(get('year')+'-'+get('month')+'-'+get('day')+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);
  }
  function catalogAnalyticsPane(settings){
    const pane=document.createElement('article');pane.className='panel settings-card mb-3';pane.dataset.catalogPane='analytics';pane.msAnalyticsProducts=Array.isArray(settings?.products)?settings.products:[];
    pane.innerHTML='<h4 class="h6 mb-1">Estadísticas comerciales</h4><p class="small text-muted">Conocé el rendimiento de tu catálogo publicado.</p><div class="d-flex flex-wrap gap-2 mb-3">'+[[1,'Hoy'],[7,'7 días'],[30,'30 días']].map(([n,label])=>'<button type="button" class="btn btn-sm btn-outline-bakery" data-analytics-period="'+n+'">'+label+'</button>').join('')+'</div><div class="row g-2 align-items-end"><div class="col-12 col-sm-5"><label class="form-label small" for="catalogAnalyticsFrom">Desde</label><input class="form-control form-control-sm" type="date" id="catalogAnalyticsFrom" max="'+catalogAnalyticsDate()+'" value="'+catalogAnalyticsDate(-6)+'"></div><div class="col-12 col-sm-5"><label class="form-label small" for="catalogAnalyticsTo">Hasta</label><input class="form-control form-control-sm" type="date" id="catalogAnalyticsTo" max="'+catalogAnalyticsDate()+'" value="'+catalogAnalyticsDate()+'"></div><div class="col-12 col-sm-2"><button type="button" class="btn btn-sm btn-bakery w-100" data-analytics-load>Ver</button></div></div><p class="small text-muted mt-3" role="status" data-analytics-status></p><div data-analytics-results></div>';
    pane.addEventListener('click',event=>{const period=event.target.closest('[data-analytics-period]');if(period){pane.querySelector('#catalogAnalyticsFrom').value=catalogAnalyticsDate(1-Number(period.dataset.analyticsPeriod));pane.querySelector('#catalogAnalyticsTo').value=catalogAnalyticsDate();}if(period||event.target.closest('[data-analytics-load]'))void loadCatalogAnalytics(pane);});
    return pane;
  }
  async function loadCatalogAnalytics(pane){
    if(!pane||!pane.isConnected||pane.hidden||!canConfigureCatalog()||!catalogPageActive())return;
    const scope=erpScope(),seq=(pane.msAnalyticsSeq||0)+1;pane.msAnalyticsSeq=seq;pane.msAnalyticsLoaded=true;
    const status=pane.querySelector('[data-analytics-status]'),results=pane.querySelector('[data-analytics-results]'),start=pane.querySelector('#catalogAnalyticsFrom').value,end=pane.querySelector('#catalogAnalyticsTo').value;
    const valid=()=>pane.isConnected&&pane.msAnalyticsSeq===seq&&scope===erpScope()&&canConfigureCatalog()&&catalogPageActive();
    results.replaceChildren();
    if(!start||!end||end<start||end>catalogAnalyticsDate()||(Date.parse(end)-Date.parse(start))/86400000>90){status.textContent='Elegí un período válido de hasta 91 días.';return;}
    status.textContent='Cargando estadísticas…';
    try{
      const data=await window.PanaderiaAuth.api('/api/business/catalog-analytics?'+new URLSearchParams({start,end}),{method:'GET'});
      if(!valid())return;
      if(!data||data.error||!Array.isArray(data.daily)||!Array.isArray(data.products))throw Error('invalid report');
      const num=v=>Math.max(0,Number(v)||0),fmt=v=>num(v).toLocaleString('es-PY'),sum=k=>data.daily.filter(x=>x.event_type===k).reduce((a,x)=>a+num(x.total),0);
      const metrics=[['Visitas',fmt(sum('visit'))],['Consultas de productos',fmt(sum('product_view'))],['Agregados al carrito',fmt(sum('cart_add'))],['Clics en WhatsApp',fmt(sum('whatsapp_click'))],['Pedidos recibidos',fmt(data.orders?.received)],['Ventas completadas',fmt(data.sales?.completed)],['Importe de ventas',money(num(data.sales?.total))],['Pedidos con ofertas',fmt(data.orders?.withPromotion)]];
      const visits=new Map();for(const x of data.daily)if(x.event_type==='visit')visits.set(x.day,num(x.total));
      const max=Math.max(1,...visits.values()),names=new Map((pane.msAnalyticsProducts||[]).map(p=>[String(p.id),p.name]));
      const bars=[...visits].sort(([a],[b])=>a.localeCompare(b)).map(([d,v])=>'<div class="d-flex align-items-center gap-2 mb-2"><small style="min-width:80px">'+esc(d.slice(8)+'/'+d.slice(5,7))+'</small><div class="progress flex-grow-1" style="height:8px"><div class="progress-bar bg-success" style="width:'+Math.min(100,100*v/max)+'%"></div></div><small>'+esc(fmt(v))+'</small></div>').join('');
      const products=data.products.map(p=>'<div class="border-bottom py-2 d-flex flex-wrap justify-content-between gap-2"><strong class="small" style="overflow-wrap:anywhere;min-width:0">'+esc(names.get(p.product_key)||'Producto no disponible')+'</strong><small>'+esc(fmt(p.views))+' consultas · '+esc(fmt(p.cart_adds))+' agregados</small></div>').join('');
      results.innerHTML='<div class="ms-catalog-metrics">'+metrics.map(([label,value])=>'<div class="ms-catalog-metric"><div style="min-width:0;overflow-wrap:anywhere"><strong>'+esc(value)+'</strong><small>'+esc(label)+'</small></div></div>').join('')+'</div><div class="border rounded p-3 mt-3"><h5 class="h6">Visitas por día</h5>'+(bars||'<p class="small text-muted mb-0">Todavía no hay visitas registradas.</p>')+'</div><div class="border rounded p-3 mt-3"><h5 class="h6">Productos más consultados</h5>'+(products||'<p class="small text-muted mb-0">Todavía no hay consultas registradas.</p>')+'</div><p class="small text-muted mt-3">Las interacciones son estimaciones anónimas desde la activación del registro. Un clic en WhatsApp no equivale a un mensaje ni a una venta. Los pedidos se cuentan por recepción y las ventas por su registro de cobro.</p>';
      status.textContent='Período consultado: '+start+' a '+end;
    }catch(_){if(valid()){status.textContent='No se pudieron consultar las estadísticas. Intentá nuevamente.';pane.msAnalyticsLoaded=false;}}
  }
  function setCatalogWorkspaceStep(content,key){
    const buttons=[...content.querySelectorAll('[data-catalog-step]')];if(!buttons.length)return;
    if(!buttons.some(b=>b.dataset.catalogStep===key))key=buttons[0].dataset.catalogStep;
    catalogWorkspaceStep=key;
    for(const button of buttons)button.setAttribute('aria-pressed',String(button.dataset.catalogStep===key));
    const form=content.querySelector('[data-erp-form="catalog-settings"]');
    for(const pane of content.querySelectorAll('[data-catalog-pane]'))pane.hidden=pane.dataset.catalogAllowed!=='true'||pane.dataset.catalogPane!==key;
    if(form)form.hidden=!form.querySelector('[data-catalog-pane]:not([hidden])');
    const desc=content.querySelector('[data-catalog-step-description]'),current=buttons.find(b=>b.dataset.catalogStep===key);
    if(desc&&current)desc.textContent=current.dataset.description;
    if(key==='design'){refreshCatalogDesignPreview(form);void loadCatalogBranding(content.querySelector('[data-catalog-branding]'));}
    if(key==='analytics'){const pane=content.querySelector('[data-catalog-pane="analytics"]');if(pane&&!pane.msAnalyticsLoaded)void loadCatalogAnalytics(pane);}
    catalogWorkspaceRefreshState(content);
  }
  // Quick product creation: use the existing authorized ERP and media APIs.
  // A product is created privately, never with invented stock; publication is explicit.
  function quickPizzaSizes(){return [['Personal · 4 porciones',1],['Mediana · 6 porciones',2],['Grande · 8 porciones',2],['Familiar · 12 porciones',2]];}
  function buildQuickPizzaSpec(rawPrices,rawFlavors,rawBorders=['0','0','0','0'],previous=null,rawModes=quickPizzaSizes().map(([,max])=>String(max))){
    const flavors=String(rawFlavors).split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
    if(flavors.length<1||flavors.length>20||flavors.some(s=>s.length>80||/[\u0000-\u001f\u007f-\u009f]/.test(s))||new Set(flavors.map(s=>s.toLocaleLowerCase('es'))).size!==flavors.length)throw Error('Ingresá de 1 a 20 sabores diferentes, uno por línea.');
    const names=quickPizzaSizes(),active=names.map((_,i)=>rawPrices[i]!=='');
    if(rawPrices.length!==4||!active.some(Boolean)||rawPrices.some((p,i)=>active[i]&&(!/^[0-9]+$/.test(p)||!Number.isSafeInteger(Number(p))||Number(p)<1||Number(p)>1000000000)))throw Error('Completá al menos un precio de pizza válido en guaraníes. Dejá vacíos los tamaños que no ofrecés.');
    if(rawBorders.length!==4||rawBorders.some((p,i)=>active[i]&&(!/^[0-9]+$/.test(p)||!Number.isSafeInteger(Number(p))||Number(p)<0||Number(p)>1000000000)))throw Error('Ingresá un recargo válido (Gs. 0 o más) para cada tamaño activo.');
    if(!Array.isArray(rawModes)||rawModes.length!==4||rawModes.some((mode,i)=>active[i]&&!['1','2'].includes(String(mode))))throw Error('Elegí uno o dos sabores para cada tamaño activo.');
    const oldFlavors=previous?.groups?.find(g=>g.kind==='flavors');
    const sizes=names.map(([label],i)=>active[i]?{id:previous?.sizes?.find(s=>s.label===label)?.id||menuNewId(),label,price:Number(rawPrices[i]),maxFlavors:Math.min(Number(rawModes[i]),flavors.length),available:true}:null).filter(Boolean);
    const borderBySize=Object.fromEntries(sizes.map(s=>[s.id,Number(rawBorders[names.findIndex(([label])=>label===s.label)])]));
    return {sizes,groups:[{id:pizzaBorderGroupId,label:'Borde',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'with-border',label:'Con borde',extra:0,bySize:borderBySize,available:true},{id:'without-border',label:'Sin borde',extra:0,bySize:{},available:true}]},{id:oldFlavors?.id||menuNewId(),label:'Sabores',kind:'flavors',min:1,max:Math.min(2,flavors.length),pricing:'max',options:flavors.map(label=>({id:oldFlavors?.options?.find(o=>o.label===label)?.id||menuNewId(),label,extra:0,bySize:{},available:true}))}],allowNotes:true};
  }
  function quickPizzaDraftFields(spec){
    if(!spec||(!spec.sizes?.length&&!spec.groups?.length))return {prices:['','','',''],borders:['0','0','0','0'],modes:quickPizzaSizes().map(([,max])=>String(max)),flavors:'',extras:[]};
    const names=quickPizzaSizes(),g=spec.groups?.find(x=>x.kind==='flavors'),border=spec.groups?.find(x=>x.id===pizzaBorderGroupId||x.id==='ms-pizza-border-free-v1'),withBorder=border?.options?.find(x=>x.id==='with-border'),withoutBorder=border?.options?.find(x=>x.id==='without-border');
    const extras=spec.groups?.find(x=>x.id===quickExtrasId);
    // An optional flat-price extras group belongs to the quick editor. Any other
    // advanced group stays editable only in Menú gastronómico, never flattened.
    if(extras&&!quickExtrasEditable(extras))return null;
    if(!spec.sizes?.length||spec.groups?.length!==(extras?3:2)||!g||!border||!withBorder||!withoutBorder||border.label!=='Borde'||border.min!==1||border.max!==1||border.pricing!=='sum'||border.options.length!==2||withBorder.label!=='Con borde'||withoutBorder.label!=='Sin borde'||!withBorder.available||!withoutBorder.available||withBorder.extra<0||withoutBorder.extra!==0||Object.keys(withoutBorder.bySize||{}).length||Object.values(withBorder.bySize||{}).some(x=>x<0)||g.label!=='Sabores'||g.min!==1||g.max!==Math.min(2,g.options.length)||g.pricing!=='max'||g.options.some(o=>!o.available||o.extra!==0||Object.keys(o.bySize||{}).length)||spec.sizes.some(s=>!s.available||!names.some(([label])=>s.label===label&&[1,2].includes(s.maxFlavors)&&s.maxFlavors<=g.options.length)))return null;
    return {prices:names.map(([label])=>String(spec.sizes.find(s=>s.label===label)?.price??'')),borders:names.map(([label])=>{const size=spec.sizes.find(s=>s.label===label);return String(size?(withBorder.bySize?.[size.id]??withBorder.extra):0);}),modes:names.map(([label,max])=>String(spec.sizes.find(s=>s.label===label)?.maxFlavors??max)),flavors:g.options.map(o=>o.label).join('\n'),extras:extras?.options||[]};
  }
  // A separate optional group: never flatten existing sizes, flavors or advanced options.
  const quickExtrasId='ms-product-extras-v1';
  function quickExtrasEditable(group){
    return group.kind==='options'&&group.label==='Extras'&&group.min===0&&group.max===group.options.length&&group.pricing==='sum'&&group.options.every(o=>!Object.keys(o.bySize||{}).length);
  }
  function stableMenuJSON(v){return JSON.stringify(v,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(k=>[k,value[k]])):value);}
  function quickExtrasSpec(base,options,allowNotes=base?.allowNotes??true){
    const spec=base||{sizes:[],groups:[],allowNotes:true};
    const groups=spec.groups.filter(g=>g.id!==quickExtrasId);
    if(options.length){
      if(groups.length>=6)throw Error('Este producto ya tiene seis grupos de opciones. Editalo desde Menú gastronómico.');
      groups.push({id:quickExtrasId,label:'Extras',kind:'options',min:0,max:options.length,pricing:'sum',options});
    }
    return {...spec,groups,allowNotes:allowNotes===true};
  }
  function quickExtrasFields(host,options=[],allowNotes=true){
    host.innerHTML='<div class="d-flex align-items-center justify-content-between gap-2"><strong>Extras y personalización</strong><button type="button" class="btn btn-sm btn-outline-bakery" data-extra-add>+ Extra</button></div><p class="small text-muted my-2">Agregá cada opción con su precio en Gs. (0 si es gratis).</p><p data-extra-pizza-hint hidden class="small text-muted mb-0">El recargo se aplica a cada pizza completa, incluso si tiene dos mitades.</p><div data-extra-rows></div><label class="d-flex align-items-center gap-2 mt-3 mb-1"><input type="checkbox" name="extraNotes" data-extra-notes '+(allowNotes?'checked':'')+'> Permitir indicaciones del cliente</label><small class="text-muted">Ej.: sin cebolla. Las indicaciones no modifican el precio.</small>';
    const rows=$('[data-extra-rows]',host),add=$('[data-extra-add]',host);
    const append=o=>{
      if(rows.children.length>=20)return;
      const row=document.createElement('div');row.className='d-flex flex-wrap gap-2 align-items-center mt-2';row.dataset.extraRow=o?.id||menuNewId();
      row.innerHTML='<input class="form-control form-control-sm" style="flex:2 1 120px;min-width:0" name="extraName" data-extra-name maxlength="80" aria-label="Nombre del extra" placeholder="Ej. Queso extra" value="'+esc(o?.label||'')+'"><input class="form-control form-control-sm" style="flex:1 1 90px;min-width:0" inputmode="numeric" name="extraPrice" data-extra-price aria-label="Costo del extra en guaraníes" placeholder="Gs." value="'+esc(o?.extra??'')+'"><label class="small mb-0"><input type="checkbox" name="extraAvailable" data-extra-available '+(o?.available!==false?'checked':'')+'> Disponible</label><button type="button" class="btn btn-sm btn-outline-secondary" data-extra-remove aria-label="Quitar extra">×</button>';
      rows.append(row);add.disabled=rows.children.length>=20;
      $('[data-extra-remove]',row).onclick=()=>{row.remove();add.disabled=false;host.dispatchEvent(new Event('change',{bubbles:true}));};
    };
    options.forEach(append);add.onclick=()=>{append();rows.lastElementChild?.querySelector('input')?.focus();host.dispatchEvent(new Event('change',{bubbles:true}));};
  }
  function readQuickExtras(host){
    if(!host||host.hidden)return [];
    const result=[...host.querySelectorAll('[data-extra-row]')].map(row=>{
      const label=$('[data-extra-name]',row).value.trim(),raw=$('[data-extra-price]',row).value.trim();
      if(!label||label.length>80||/[\u0000-\u001f\u007f-\u009f]/.test(label)||!/^\d+$/.test(raw)||!Number.isSafeInteger(Number(raw))||Number(raw)>1000000000)throw Error('Completá el nombre y costo de cada extra (Gs. 0 si es gratis).');
      return {id:row.dataset.extraRow,label,extra:Number(raw),bySize:{},available:$('[data-extra-available]',row).checked};
    });
    if(new Set(result.map(o=>o.label.toLocaleLowerCase('es'))).size!==result.length)throw Error('Los extras deben tener nombres diferentes.');
    return result;
  }
  function catalogExtrasPane(content,settings){
    if(!menuDraftAccess()||!canConfigureCatalog()||settings?.ordersAvailable!==true||!allowed('products.manage'))return null;
    const products=(settings.products||[]).filter(p=>/^[0-9a-f-]{36}$/i.test(String(p.id||'')));
    if(!products.length)return null;
    const panel=document.createElement('section');panel.className='border rounded p-3 mb-3';panel.dataset.catalogPane='products';panel.dataset.catalogAllowed='true';
    panel.innerHTML='<h4 class="h6 mb-2">Extras e indicaciones de productos</h4><form data-quick-extras-form><label class="form-label w-100">Producto<select class="form-select" name="extraProduct"><option value="">Elegí un producto</option>'+products.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('')+'</select></label><div data-extra-editor hidden></div><div class="d-flex flex-wrap gap-2 mt-2"><button type="button" class="btn btn-sm btn-outline-secondary" data-extra-media disabled>Ingredientes y foto</button><button type="submit" class="btn btn-sm btn-outline-bakery" data-extras-save disabled>Guardar borrador</button><button type="submit" class="btn btn-sm btn-bakery" data-extras-publish disabled>Publicar opciones</button></div><p class="small text-muted mb-0 mt-2" data-extras-status role="status"></p></form>';
    const form=$('form',panel),select=form.elements.extraProduct,host=$('[data-extra-editor]',form),status=$('[data-extras-status]',form),buttons=[...form.querySelectorAll('button[type="submit"]')],media=$('[data-extra-media]',form);
    let revision=0,base=null,ready=false,selectedProduct='';
    const call=(path,payload)=>window.PanaderiaAuth.api(path,payload===undefined?{method:'GET'}:{method:'POST',body:JSON.stringify(payload)});
    select.onchange=async()=>{
      const id=select.value;select.value=selectedProduct;if(ready&&catalogWorkspaceDirty(form)&&!window.confirm('¿Cambiar de producto sin guardar los extras?'))return;select.value=id;selectedProduct=id;
      const seq=++revision,scope=erpScope();ready=false;base=null;host.hidden=true;host.replaceChildren();media.disabled=!id;buttons.forEach(b=>b.disabled=true);status.textContent=id?'Cargando opciones…':'';
      if(!id)return;
      try{const result=await call('/api/business/catalog-menu-draft?key='+encodeURIComponent(id));
        if(seq!==revision||scope!==erpScope()||!form.isConnected||select.value!==id)return;
        if(result?.key!==id)throw Error('No se pudo verificar el producto.');
        base=result.spec||null;const group=base?.groups?.find(g=>g.id===quickExtrasId);
        if(group&&!quickExtrasEditable(group))throw Error('Este grupo tiene configuración avanzada. Usá Menú gastronómico.');
        quickExtrasFields(host,group?.options||[],base?.allowNotes??true);host.hidden=false;ready=true;buttons.forEach(b=>b.disabled=false);status.textContent=group?.options?.length?'Editá las opciones y guardá para que el cliente pueda elegirlas.':'Sin extras configurados. Agregá opciones o habilitá solo indicaciones. Los productos personalizados usan el precio configurado, sin promociones automáticas.';
        catalogWorkspaceMarkClean(form);
      }catch(error){if(seq===revision&&scope===erpScope()&&form.isConnected)status.textContent=error.message||'No se pudieron cargar las opciones.';}
    };
    media.onclick=()=>{if(!select.value)return;if(catalogWorkspaceDirty(form)){if(!window.confirm('¿Descartar los cambios de extras e ir a ingredientes y foto?'))return;quickExtrasFields(host,base?.groups?.find(g=>g.id===quickExtrasId)?.options||[],base?.allowNotes??true);catalogWorkspaceMarkClean(form);}const key=select.value;setCatalogWorkspaceStep(content,'photos');const field=$('#catalogMediaKey');if(field&&[...field.options].some(o=>o.value===key)){field.value=key;refreshCatalogMediaEditor(field);field.focus();}};
    form.onsubmit=async event=>{
      event.preventDefault();if(!ready||catalogDraftBusy||!select.value||!canConfigureCatalog()||!menuDraftAccess()||!catalogPageActive())return;
      const key=select.value,scope=erpScope(),publish=event.submitter?.hasAttribute('data-extras-publish'),valid=()=>scope===erpScope()&&form.isConnected&&catalogPageActive()&&menuDraftAccess()&&select.value===key;
      let busy=false;
      try{
        if(catalogWorkspaceOtherDraft(form))throw Error('Guardá primero los cambios de las otras secciones.');
        if(publish&&(!catalogDraftReady||catalogDraft||catalogPageData?.accepting!==true))throw Error('Publicá o descartá el borrador general y activá la tienda antes.');
        const options=readQuickExtras(host),spec=quickExtrasSpec(base,options,$('[data-extra-notes]',host).checked);
        if(publish&&!window.confirm('¿Publicar las opciones e indicaciones de este producto? Los demás productos no se modificarán.'))return;
        busy=true;catalogDraftBusy=true;select.disabled=true;host.inert=true;media.disabled=true;buttons.forEach(b=>b.disabled=true);status.textContent='Guardando…';
        const current=await call('/api/business/catalog-menu-draft?key='+encodeURIComponent(key));
        if(!valid())return;
        if(current?.key!==key||stableMenuJSON(current.spec||null)!==stableMenuJSON(base))throw Error('Las opciones cambiaron desde otro dispositivo. Seleccioná el producto nuevamente.');
        if(publish){const result=await call('/api/business/catalog-quick-publish',{key,spec,confirmed:true});if(result?.published!==true||result?.key!==key)throw Error('No se pudo verificar la publicación.');}
        else{const menu=await call('/api/business/catalog-menu-draft');if(!valid())return;if(menu?.type==='commercial'&&menu?.liveType==='commercial')await call('/api/business/catalog-menu-draft',{action:'type',type:'gastronomic'});else if(menu?.type!=='gastronomic')throw Error('Revisá el cambio de modalidad pendiente en Menú gastronómico.');if(!valid())return;const saved=await call('/api/business/catalog-menu-draft',{action:'product',key,spec});if(saved?.draftOnly!==true||saved?.key!==key)throw Error('No se pudo verificar el borrador.');}
        if(!valid())return;base=spec;cache={};catalogWorkspaceMarkClean(form);if(publish){catalogWorkspaceStep='products';await loadCatalogPage();if(scope===erpScope()&&catalogPageActive()){const next=content.querySelector('[data-extras-status]');if(next)next.textContent='Opciones e indicaciones publicadas.';}}else status.textContent='Opciones guardadas en borrador.';
      }catch(error){if(valid())status.textContent=error.message||'No se pudieron guardar los extras.';}
      finally{if(busy&&scope===erpScope()){catalogDraftBusy=false;if(form.isConnected){select.disabled=false;host.inert=false;media.disabled=!select.value;buttons.forEach(b=>b.disabled=!ready);}}}
    };
    return panel;
  }
  function catalogQuickProductPane(content,settings){
    if(!settings?.available||!canConfigureCatalog()||!allowed('products.manage'))return null;
    const panel=document.createElement('section');panel.className='border rounded p-3 mb-3';panel.dataset.catalogPane='products';panel.dataset.catalogAllowed='true';
    const types=gastroBusiness()?[['food','Comida / plato'],...(menuDraftAccess()&&settings.ordersAvailable===true?[['pizza','Pizza']]:[]),['hamburger','Hamburguesa'],['drink','Bebida'],['coffee','Café / bebida caliente'],['product','Otro producto']]:[['product','Producto o servicio']];
    const pizzaEnabled=types.some(([value])=>value==='pizza'),existingProducts=(Array.isArray(settings.products)?settings.products:[]).filter(p=>/^[0-9a-f-]{36}$/i.test(String(p.id||'')));
    panel.innerHTML='<div class="d-flex flex-wrap align-items-center justify-content-between gap-2"><div><h4 class="h6 mb-1">Agregar producto</h4><small class="text-muted">Elegí el tipo, escribí el nombre y el precio. Después podés publicarlo.</small></div><button class="btn btn-outline-bakery btn-sm" type="button" data-quick-toggle aria-expanded="true">Cerrar formulario</button></div>'+(pizzaEnabled?'<div class="d-flex flex-wrap gap-2 mt-3"><button type="button" class="btn btn-bakery" data-quick-new-pizza><i class="bi bi-pie-chart me-1" aria-hidden="true"></i> Nueva pizza</button><button type="button" class="btn btn-outline-bakery" data-quick-existing-pizza>Configurar pizza existente</button></div>':'')+'<form data-catalog-quick-form class="mt-3"><fieldset class="border-0 p-0 m-0" style="min-width:0"><div class="row g-2"><div class="col-12 col-md-6"><label class="form-label w-100">Tipo de producto<select name="quickType" class="form-select">'+types.map(([value,label])=>'<option value="'+value+'">'+esc(label)+'</option>').join('')+'</select></label></div><div class="col-12 col-md-6"><label class="form-label w-100">Nombre del producto<input name="quickName" class="form-control" maxlength="100" required placeholder="Ej. Pizza mozzarella"></label></div><div class="col-12 col-md-6" data-quick-single><label class="form-label w-100">Precio (Gs.)<input name="quickPrice" class="form-control" type="number" inputmode="numeric" min="1" max="1000000000" step="1" required></label></div></div><section data-quick-pizza hidden class="border rounded p-3 my-2"><h5 class="h6">Configurador de pizza para tus clientes</h5><p class="small text-muted">El cliente toca la pizza en el catálogo y elige tamaño, sabores, borde y extras. No necesitás duplicar productos por tamaño.</p><label class="form-label w-100">¿Qué pizza querés configurar?<select name="quickExisting" class="form-select" disabled><option value="">Crear una pizza nueva</option>'+existingProducts.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+(p.category?' · '+esc(p.category):'')+'</option>').join('')+'</select></label><p class="small text-muted" data-quick-existing-note role="status"></p><h6 class="h6 mt-3">1. Tamaños y precios</h6><p class="small text-muted">Completá solo los tamaños que vendés. Dejá vacíos los demás. Elegí si cada tamaño admite un sabor entero o dos mitades. El recargo de borde es opcional.</p><div class="row g-2">'+[['Personal · 4 porciones',0],['Mediana · 6 porciones',1],['Grande · 8 porciones',2],['Familiar · 12 porciones',3]].map(([label,i])=>'<div class="col-12 col-sm-6"><label class="form-label w-100 small">'+label+' (Gs.)<input class="form-control" type="number" inputmode="numeric" name="quickSize'+i+'" min="1" max="1000000000" step="1" placeholder="No ofrecido" disabled></label><label class="form-label w-100 small">Sabores permitidos<select class="form-select" name="quickMode'+i+'" disabled><option value="1" '+(i===0?'selected':'')+'>Un sabor entero</option><option value="2" '+(i!==0?'selected':'')+'>Entera o dos mitades</option></select></label><label class="form-label w-100 small">Recargo de borde para este tamaño (Gs.)<input class="form-control" type="number" inputmode="numeric" name="quickBorder'+i+'" min="0" max="1000000000" step="1" value="0" placeholder="0 = sin recargo" required disabled></label></div>').join('')+'</div><button type="button" class="btn btn-outline-bakery btn-sm mt-2" data-quick-copy-border>Aplicar el recargo del primer tamaño a todos</button><h6 class="h6 mt-3">2. Sabores</h6><div class="d-flex flex-wrap gap-1 mb-2">'+['Mozzarella','Pepperoni','Jamón y queso','Napolitana','Catupiry','Cuatro quesos'].map(label=>'<button type="button" class="btn btn-outline-bakery btn-sm" data-quick-add-flavor="'+esc(label)+'">+ '+esc(label)+'</button>').join('')+'</div><label class="form-label w-100 mt-2">Sabores (uno por línea)<textarea name="quickFlavors" class="form-control" rows="4" maxlength="1620" placeholder="Mozzarella&#10;Pepperoni&#10;Napolitana" required disabled></textarea></label><small class="text-muted">Sin borde: Gs. 0. Con borde: recargo configurable por tamaño (puede ser Gs. 0). Los tamaños comparten el stock de la pizza base. Podés escribir tus propios sabores o agregarlos con los botones.</small></section><p class="small text-muted my-2" data-quick-routing></p><details class="border rounded p-2 my-2" data-quick-media><summary>Opcionales: categoría, descripción y foto</summary><div class="row g-2 mt-1"><div class="col-12"><label class="form-label w-100">Categoría<input name="quickCategory" class="form-control" maxlength="60" placeholder="Automática según el tipo"></label></div><div class="col-12 col-md-6"><label class="form-label w-100">Descripción (opcional)<textarea name="quickDescription" class="form-control" rows="2" maxlength="300"></textarea></label></div><div class="col-12 col-md-6"><label class="form-label w-100">Fotografía (opcional)<input name="quickImage" class="form-control" type="file" accept="image/jpeg,image/png,image/webp"></label></div></div></details><div class="border rounded p-2 my-2"><strong class="small">Vista previa</strong><div data-quick-preview-name class="fw-semibold"></div><div data-quick-preview-price class="small text-muted"></div><small class="text-muted" data-quick-stock-note>Stock inicial: 0. Ajustá las existencias reales en Disponibilidad. El configurador podrá verse sin stock, pero no se podrá comprar.</small></div><div class="d-flex flex-wrap gap-2"><button class="btn btn-bakery" type="submit" data-quick-intent="publish">Guardar y publicar</button><button class="btn btn-outline-bakery" type="submit" data-quick-intent="draft">Guardar sin publicar</button></div></fieldset><p class="small mt-2 mb-0" role="status" aria-live="polite" data-quick-status></p></form><p class="small text-muted mt-2 mb-0" data-quick-note></p>';
    const form=$('[data-catalog-quick-form]',panel),toggle=$('[data-quick-toggle]',panel),fields=form.querySelector('fieldset'),el=name=>form.elements.namedItem(name);
    const extrasHost=document.createElement('div');extrasHost.className='border rounded p-2 my-2';extrasHost.dataset.quickExtras='';extrasHost.hidden=true;
    if(menuDraftAccess()&&settings.ordersAvailable===true){$('[data-quick-media]',form).after(extrasHost);quickExtrasFields(extrasHost);}
    let existingRevision=0;
    const resetPizzaFields=()=>{for(let i=0;i<4;i++){el('quickSize'+i).value='';el('quickBorder'+i).value='0';el('quickMode'+i).value=String(quickPizzaSizes()[i][1]);}el('quickFlavors').value='';form.msQuickSpec=null;form.msQuickSpecInput=null;};
    const update=()=>{
      const type=el('quickType').value,pizza=type==='pizza',existing=pizza&&!!el('quickExisting').value;
      $('[data-quick-routing]',form).textContent=gastroBusiness()&&settings.ordersAvailable===true?(type==='drink'||type==='coffee'?'Las bebidas se asignan a caja, no a cocina.':type==='product'?'Los productos sin clasificar se revisan en cocina.':'Este producto se asigna a cocina.'):'';
      $('[data-quick-pizza]',form).hidden=!pizza;$('[data-quick-single]',form).hidden=pizza;el('quickPrice').disabled=pizza;
      for(const field of $('[data-quick-pizza]',form).querySelectorAll('input,textarea,select,button'))field.disabled=!pizza;
      for(let i=0;i<4;i++){const size=el('quickSize'+i),border=el('quickBorder'+i),mode=el('quickMode'+i);border.disabled=!pizza||size.value==='';mode.disabled=border.disabled;border.required=pizza&&size.value!=='';}
      extrasHost.hidden=!extrasHost.isConnected;
      extrasHost.inert=existing&&form.msExistingReady!==true;
      const extrasHint=$('[data-extra-pizza-hint]',extrasHost);
      if(extrasHint)extrasHint.hidden=!pizza;
      el('quickName').readOnly=existing;el('quickCategory').readOnly=existing;
      $('[data-quick-media]',form).hidden=existing;
      el('quickExisting').disabled=!pizza||!!form.msProductKey;
      for(const button of form.querySelectorAll('button[type="submit"]'))button.disabled=!!form.msCreateUncertain||(existing&&form.msExistingReady!==true);
      $('[data-quick-stock-note]',form).textContent=existing?'Se conserva el stock, el precio base y las fotografías del producto existente. Ajustá la disponibilidad real en Disponibilidad.':'Stock inicial: 0. El configurador podrá verse sin stock, pero no se podrá comprar. Ajustá las existencias reales en Disponibilidad.';
      $('[data-quick-preview-name]',form).textContent=el('quickName').value.trim()||'Tu producto';
      const prices=pizza?[0,1,2,3].map(i=>el('quickSize'+i).value).filter(v=>v!==''&&Number(v)>0):[el('quickPrice').value].filter(v=>v!==''&&Number(v)>0);
      $('[data-quick-preview-price]',form).textContent=prices.length?(pizza?'Desde ':'')+money(Math.min(...prices.map(Number)))+(pizza?' · Personalizable':''):'Ingresá el precio.';
    };
    const chooseExisting=async()=>{
      const revision=++existingRevision,id=el('quickExisting').value,note=$('[data-quick-existing-note]',form),p=existingProducts.find(x=>String(x.id)===id),scope=erpScope();
      form.msExistingReady=!id;form.msExistingSpec=null;resetPizzaFields();if(extrasHost.isConnected)quickExtrasFields(extrasHost);el('quickName').value=p?.name||'';el('quickCategory').value=p?.category||'';
      note.textContent=p?'Precio base actual: '+money(p.price)+' · '+(p.available?'Disponible':'Sin stock o no disponible')+'. Consultando configuración…':'Completá el nombre, los precios y los sabores de tu nueva pizza.';
      update();if(!id||!p)return;
      try{
        const result=await window.PanaderiaAuth.api('/api/business/catalog-menu-draft?key='+encodeURIComponent(id),{method:'GET'});
        if(revision!==existingRevision||scope!==erpScope()||!form.isConnected||el('quickExisting').value!==id)return;
        if(result?.key!==id)throw Error('No se pudo identificar el producto.');
        const values=quickPizzaDraftFields(result.spec);
        if(!values){note.textContent='Esta pizza tiene una configuración avanzada. Editala en Menú gastronómico para no perder sus opciones.';return;}
        form.msExistingSpec=result.spec||null;for(let i=0;i<4;i++){el('quickSize'+i).value=values.prices[i];el('quickBorder'+i).value=values.borders[i];el('quickMode'+i).value=values.modes[i];}el('quickFlavors').value=values.flavors;if(extrasHost.isConnected)quickExtrasFields(extrasHost,values.extras,result.spec?.allowNotes??true);
        form.msExistingReady=true;note.textContent='Se utilizará este producto sin duplicarlo. '+(result.spec?'Configuración guardada cargada. ':'Completá los tamaños y sabores. ')+'Sus existencias y fotos no se modifican.';
      }catch(error){if(revision===existingRevision&&scope===erpScope()&&form.isConnected)note.textContent=error.message||'No se pudo consultar la pizza. Seleccioná de nuevo el producto.';}
      finally{if(revision===existingRevision&&scope===erpScope()&&form.isConnected)update();}
    };
    const openPizza=existing=>{
      if(form.msQuickBusy||form.msProductKey)return;form.hidden=false;toggle.setAttribute('aria-expanded','true');toggle.textContent='Cerrar formulario';
      if(el('quickType').value!=='pizza'){el('quickType').value='pizza';update();}
      if(existing){el('quickExisting').focus();}else{if(el('quickExisting').value){el('quickExisting').value='';void chooseExisting();}el('quickName').focus();}
    };
    $('[data-quick-new-pizza]',panel)?.addEventListener('click',()=>openPizza(false));
    $('[data-quick-existing-pizza]',panel)?.addEventListener('click',()=>openPizza(true));
    el('quickExisting').addEventListener('change',()=>void chooseExisting());
    $('[data-quick-copy-border]',form).addEventListener('click',()=>{const first=[0,1,2,3].find(i=>el('quickSize'+i).value!=='')??0;for(let i=0;i<4;i++)el('quickBorder'+i).value=el('quickBorder'+first).value||'0';update();});
    for(const button of form.querySelectorAll('[data-quick-add-flavor]'))button.addEventListener('click',()=>{const list=el('quickFlavors').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean),label=button.dataset.quickAddFlavor;if(list.length<20&&!list.some(s=>s.toLocaleLowerCase('es')===label.toLocaleLowerCase('es')))el('quickFlavors').value=[...list,label].join('\n');update();});
    toggle.addEventListener('click',()=>{form.hidden=!form.hidden;toggle.setAttribute('aria-expanded',String(!form.hidden));toggle.textContent=form.hidden?'+ Nuevo producto':'Cerrar formulario';if(!form.hidden)el('quickType').focus();});
    form.addEventListener('input',update);form.addEventListener('change',update);update();
    form.addEventListener('submit',event=>{event.preventDefault();void saveQuickCatalogProduct(form,event.submitter?.dataset.quickIntent==='publish',content,fields);});
    return panel;
  }
  async function saveQuickCatalogProduct(form,publish,content,fields){
    if(!canConfigureCatalog()||!catalogPageActive()||!allowed('products.manage')||!form.isConnected||form.msQuickBusy||catalogDraftBusy)return;
    const scope=erpScope(),status=$('[data-quick-status]',form),valid=()=>scope===erpScope()&&canConfigureCatalog()&&catalogPageActive()&&form.isConnected;
    const el=name=>form.elements.namedItem(name),call=async(endpoint,payload)=>{if(!valid())throw Error('La sesión o el negocio cambió.');const result=await window.PanaderiaAuth.api(endpoint,payload===undefined?{method:'GET'}:{method:'POST',body:JSON.stringify(payload)});if(!valid())throw Error('La sesión o el negocio cambió.');return result;};
    const existingId=el('quickType').value==='pizza'?el('quickExisting').value:'',existing=!!existingId;
    let key=form.msProductKey||existingId||null;
    try{
      if(form.msCreateUncertain)throw Error('Verificá la lista de productos antes de volver a crear este artículo.');
      if(catalogWorkspaceOtherDraft(form))throw Error('Guardá primero los cambios de las otras secciones para no perderlos.');
      if(publish&&(!catalogDraftReady||catalogDraft))throw Error('Publicá o descartá primero el borrador general del catálogo.');
      const firstPublication=catalogPageData?.enabled!==true&&!catalogPageData?.slug&&!(catalogPageData?.productIds||[]).length;
      if(publish&&catalogPageData?.accepting!==true&&!firstPublication)throw Error('Tu tienda está pausada. Activala desde General antes de publicar este producto.');
      if(publish&&firstPublication&&catalogPageData?.ordersAvailable!==true&&!catalogPageData?.profile?.salesMode)throw Error('Elegí primero la modalidad de tu tienda en General.');
      const type=el('quickType').value,name=el('quickName').value.trim(),category=el('quickCategory').value.trim()||({pizza:'Pizzas',hamburger:'Hamburguesas',food:'Comidas',drink:'Bebidas',coffee:'Cafetería'}[type]||'');
      if(!name||name.length>100||category.length>60)throw Error('Ingresá un nombre y una categoría válidos.');
      if(type==='pizza'&&!menuDraftAccess())throw Error('El configurador requiere el menú gastronómico.');
      if(existing&&(form.msExistingReady!==true||form.msProductKey))throw Error('Seleccioná y cargá primero la pizza existente.');
      const signature=JSON.stringify([type,name,category,el('quickPrice').value,...[0,1,2,3].map(i=>el('quickSize'+i).value)]);
      if(key&&!existing&&form.msProductSignature!==signature)throw Error('El producto base ya está guardado. Conservá su nombre, tipo y precios para reintentar o editalo en Disponibilidad.');
      const borderPrices=[0,1,2,3].map(i=>el('quickBorder'+i).value),modes=[0,1,2,3].map(i=>el('quickMode'+i).value),specInput=JSON.stringify([existingId,signature,el('quickFlavors').value,borderPrices,modes]);
      let spec=type==='pizza'?(form.msQuickSpec&&form.msQuickSpecInput===specInput?form.msQuickSpec:buildQuickPizzaSpec([0,1,2,3].map(i=>el('quickSize'+i).value),el('quickFlavors').value,borderPrices,form.msExistingSpec,modes)):null;
      const extras=readQuickExtras($('[data-quick-extras]',form));
      // Merge into the pizza spec, not a replacement: keep sizes, flavors and
      // border. An empty list removes only the optional quick extras group.
      const notesAllowed=!!$('[data-extra-notes]',form)?.checked;
      if(spec||extras.length||notesAllowed)spec=quickExtrasSpec(spec,extras,notesAllowed);
      const price=spec?.sizes?.length?Math.min(...spec.sizes.map(s=>s.price)):Number(el('quickPrice').value);
      if(!Number.isSafeInteger(price)||price<1||price>1000000000)throw Error('Ingresá un precio válido en guaraníes.');
      if(publish&&!window.confirm('¿Guardar y publicar '+name+' en tu catálogo online?'+(type==='pizza'?' El cliente podrá elegir tamaños, sabores, borde y extras configurados. Se publicará solo este configurador.':'')+(firstPublication?' Se activará la tienda con sus ajustes actuales.':'')))return;
      const description=existing?'':el('quickDescription').value.trim(),file=existing?null:el('quickImage').files?.[0];
      form.msQuickBusy=true;catalogDraftBusy=true;fields.disabled=true;status.textContent='Guardando producto…';
      const image=file?await compressCatalogImage(file,'product'):null;
      if(!valid())return;
      if(existing){
        const current=await call('/api/business/catalog-menu-draft?key='+encodeURIComponent(existingId));
        if(current?.key!==existingId||JSON.stringify(current.spec||null)!==JSON.stringify(form.msExistingSpec||null))throw Error('La configuración cambió en otro dispositivo. Volvé a seleccionar la pizza.');
      }
      if(!key){
        form.msCreateUncertain=true;
        const created=await call('/api/business/erp?module=products',{module:'products',name,category,unit:'unidad',salePrice:price,costPrice:0,minStock:0});
        key=String(created?.product?.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(key))throw Error('No se pudo verificar el producto creado. Actualizá la lista antes de reintentar.');
        form.msProductKey=key;form.msProductSignature=signature;form.msCreateUncertain=false;
      }
      form.msQuickSpec=spec;form.msQuickSpecInput=specInput;
      // Explicit type selection classifies new food and beverages with the existing owner-only API.
      // Do not infer the preparation area of existing or unclassified products.
      const area=({food:'kitchen',pizza:'kitchen',hamburger:'kitchen',drink:'bar',coffee:'bar'})[type];
      if(area&&!existing&&menuDraftAccess()&&catalogPageData?.ordersAvailable===true){
        status.textContent='Asignando área de preparación…';
        const classified=await call('/api/business/catalog-preparation',{enabled:true,products:[{id:key,area}]});
        if(classified?.enabled!==true||!classified.products?.some(p=>p.id===key&&p.area===area))throw Error('No se pudo comprobar el área de preparación. Reintentá el guardado de este producto.');
      }
      if(description||image){status.textContent='Guardando presentación…';await call('/api/business/catalog-media',{key,description,promotion:'',featured:false,imageAction:image?'replace':'keep',...(image?{image}:{})});}
      if(publish){
        status.textContent='Publicando producto…';
        const result=await call('/api/business/catalog-quick-publish',{key,spec,confirmed:true});
        if(result?.published!==true||result?.key!==key)throw Error('No se pudo verificar la publicación. Actualizá antes de reintentar.');
      }else if(spec){
        status.textContent='Guardando opciones del producto…';
        const menu=await call('/api/business/catalog-menu-draft');
        if(menu?.type==='commercial'&&menu?.liveType==='commercial')await call('/api/business/catalog-menu-draft',{action:'type',type:'gastronomic'});
        else if(menu?.type!=='gastronomic')throw Error('Revisá primero el cambio de modalidad pendiente en Menú gastronómico.');
        const saved=await call('/api/business/catalog-menu-draft',{action:'product',key,spec});
        if(saved?.key!==key||saved?.draftOnly!==true)throw Error('No se pudo verificar el configurador guardado.');
      }
      cache={};catalogWorkspaceStep='products';await loadCatalogPage();
      if(scope===erpScope()&&catalogPageActive()){
        const note=content.querySelector('[data-quick-note]');
        if(note){note.textContent=publish?'Producto publicado. '+(spec?'El cliente ya puede elegir sus opciones en el catálogo. ':'')+'Si figura sin stock, ajustá su cantidad en Disponibilidad.':'Producto guardado sin publicar.'+(spec?' Opciones guardadas: seleccioná el producto existente para publicarlas.':' Seleccionalo en la lista para publicarlo.');if(publish&&catalogPageData?.accepting&&catalogPageData.path){const link=document.createElement('a');link.href=location.origin+catalogPageData.path;link.target='_blank';link.rel='noopener noreferrer';link.className='btn btn-sm btn-outline-bakery ms-2';link.textContent='Abrir catálogo online';note.append(link);}}
      }
    }catch(error){
      if(valid())status.textContent=(key?'Producto registrado. ':'')+(error.message||'No se pudo completar la operación.')+(key?' Podés reintentar sin duplicarlo.':form.msCreateUncertain?' Actualizá la lista antes de volver a crear.':'');
    }finally{if(scope===erpScope())catalogDraftBusy=false;form.msQuickBusy=false;fields.disabled=false;if(form.isConnected)form.dispatchEvent(new Event('change'));if(form.msCreateUncertain)for(const button of form.querySelectorAll('button[type="submit"]'))button.disabled=true;}
  }
  function organizeCatalogWorkspace(content,settings=null){
    const form=content.querySelector('[data-erp-form="catalog-settings"]');if(!form)return;
    const guide=catalogWorkspaceGuide(user()?.businessConfig?.industry),card=form.parentElement,menu=content.querySelector('[data-menu-draft]'),media=content.querySelector('[data-erp-form="catalog-media"]')?.closest('article'),promotions=content.querySelector('#catalogPromotionsPanel');
    const sections=[['overview','house','Inicio','Resumen y accesos rápidos'],['general','shop-window','General','Identidad, publicación y enlace'],['products','box-seam',guide[1],guide[2]],['design','palette','Diseño','Plantilla, colores y vista previa'],['contacts','geo-alt','Contacto y ubicación','WhatsApp, dirección y redes'],['hours','clock','Horarios','Apertura y cierre automático'],['orders','bag-check','Pedidos y entregas','Delivery, retiro y cobros'],['photos','image','Fotos y portada','Presentación comercial'],['promotions','tags','Promociones','Descuentos y ofertas'],['menu','journal-text','Menú gastronómico','Platos, tamaños y sabores'],['analytics','bar-chart','Estadísticas','Visitas, pedidos y ventas']];
    const workspace=document.createElement('div');workspace.className='ms-catalog-workspace';content.prepend(workspace);workspace.appendChild(card);
    const preparation=content.querySelector('[data-preparation-panel]');
    let menuPane=menu;
    if(menu&&preparation){menuPane=document.createElement('div');menuPane.append(menu,preparation);}
    for(const [node,key] of [[media,'photos'],[promotions,'promotions'],[menuPane,'menu']])if(node){node.dataset.catalogPane=key;workspace.appendChild(node);}
    if(settings?.available)workspace.appendChild(catalogAnalyticsPane(settings));
    for(const pane of workspace.querySelectorAll('[data-catalog-pane]'))pane.dataset.catalogAllowed=String(!pane.hidden);
    const header=card.firstElementChild;header.classList.add('ms-catalog-head');
    const label=document.createElement('p');label.className='ms-catalog-industry';label.textContent=guide[0]+' · '+guide[2];header.firstElementChild.appendChild(label);
    const nav=document.createElement('nav');nav.className='ms-catalog-nav';nav.setAttribute('aria-label','Secciones de '+catalogPageTitle());
    for(const [key,icon,title,description] of sections){
      if(!workspace.querySelector('[data-catalog-pane="'+key+'"][data-catalog-allowed="true"]'))continue;
      const button=document.createElement('button');button.type='button';button.className='ms-catalog-tab';button.dataset.catalogStep=key;button.dataset.description=description;button.setAttribute('aria-pressed','false');
      button.innerHTML='<i class="bi bi-'+icon+'" aria-hidden="true"></i><span><strong>'+esc(title)+'</strong><small>'+esc(key==='products'?'Elegí qué publicar':description)+'</small></span>';nav.appendChild(button);
    }
    const subtitle=document.createElement('p');subtitle.className='ms-catalog-subtitle';subtitle.dataset.catalogStepDescription='';
    const dirty=document.createElement('small');dirty.className='text-muted';dirty.dataset.catalogDirty='';dirty.setAttribute('role','status');header.appendChild(dirty);
    const firstPane=card.querySelector('[data-catalog-pane="overview"]')||form;card.insertBefore(nav,firstPane);card.insertBefore(subtitle,firstPane);
    const quickProduct=catalogQuickProductPane(content,settings);if(quickProduct)card.insertBefore(quickProduct,form);
    const extras=catalogExtrasPane(content,settings);if(extras)card.insertBefore(extras,form);
    const heading=form.querySelector('[data-catalog-products-heading]');if(heading)heading.textContent=guide[1]+' publicados';
    if(gastroBusiness()&&heading){const formats=document.createElement('div');formats.className='border rounded p-3 mb-3';formats.dataset.catalogProductFormats='';formats.innerHTML='<h4 class="h6 mb-2">Cómo organizar tu carta</h4><div class="row g-2"><div class="col-12 col-md-6"><div class="border rounded p-2 h-100"><strong>Producto individual</strong><p class="small text-muted mb-0">Seleccioná productos independientes del inventario: cada uno con su precio, foto y stock.</p></div></div>'+[['Producto con variantes','Una misma hamburguesa con presentaciones y precios diferentes.','menu'],['Producto personalizable','Sabores, ingredientes, adicionales e indicaciones especiales.','menu'],['Combo','Combiná productos compatibles y fijá un precio especial y su vigencia.','promotions']].map(([title,desc,key])=>'<div class="col-12 col-md-6"><div class="border rounded p-2 h-100"><strong>'+title+'</strong><p class="small text-muted mb-2">'+desc+'</p>'+(key==='menu'&&!menu?'<small class="text-muted">Requiere Pedidos y entregas.</small>':key==='promotions'&&!promotions?'<small class="text-muted">Disponible según los permisos y modalidad del catálogo.</small>':'<button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="'+key+'">'+(key==='menu'?'Configurar plato':'Ver promociones y combos')+'</button>')+'</div></div>').join('')+'</div>';heading.insertAdjacentElement('afterend',formats);}
    const general=form.querySelector('[data-catalog-pane="general"]>.border');
    const enabled=form.querySelector('#catalogEnabled');
    if(settings?.available&&enabled&&!enabled.disabled){const actions=document.createElement('div');actions.className='border rounded p-3 mb-3';actions.dataset.catalogPublishControls='';actions.dataset.food=String(gastroBusiness());actions.dataset.orders=String(settings.ordersAvailable===true);actions.innerHTML='<div class="d-flex flex-wrap align-items-center justify-content-between gap-2"><div><strong>Publicación y enlace</strong><p class="small text-muted mb-0" data-catalog-publish-hint></p></div><div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-bakery" data-catalog-enable-quick>Publicar catálogo</button><button type="button" class="btn btn-sm btn-outline-secondary" data-catalog-jump="overview">Ver enlace y compartir</button></div></div>';card.insertBefore(actions,nav);}
    if(general){const quick=document.createElement('div');quick.className='ms-catalog-quick';quick.innerHTML='<p class="small mb-2"><strong>Configurá tu catálogo en 4 pasos</strong></p><div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="products">1. Elegir qué mostrar</button><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="design">2. Personalizar diseño</button><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="contacts">3. Configurar atención</button><button type="button" class="btn btn-sm btn-outline-bakery" data-catalog-jump="general">4. Revisar y publicar</button></div>';general.prepend(quick);}
    refreshCatalogProductFilters(form);refreshCatalogCalendar(form);
    for(const f of workspace.querySelectorAll('form'))catalogWorkspaceMarkClean(f);
    let pendingInvalid=false;
    workspace.addEventListener('invalid',event=>{
      const pane=event.target.closest('[data-catalog-pane]');if(!pane||pane.dataset.catalogAllowed!=='true'||pendingInvalid)return;
      pendingInvalid=true;queueMicrotask(()=>{pendingInvalid=false;});setCatalogWorkspaceStep(content,pane.dataset.catalogPane);
      for(let parent=event.target.parentElement;parent&&parent!==pane;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
    },true);
    workspace.addEventListener('click',event=>{
      const activate=event.target.closest('[data-catalog-enable-quick]');if(activate){
        if(!enabled||enabled.disabled||catalogDraftBusy)return;
        const submit=form.querySelector('[data-catalog-save-publish="true"]');
        if(!submit||!catalogDraftReady){window.alert('No se pudo verificar la configuración. Actualizá antes de publicar.');return;}
        const inputs=[...form.querySelectorAll('[name="productIds"]')];
        if(!inputs.some(el=>el.checked)){
          if(!inputs.length||inputs.length>500){setCatalogWorkspaceStep(content,'products');window.alert(inputs.length?'Seleccioná hasta 500 productos.':'Agregá primero un producto.');return;}
          inputs.forEach(el=>{el.checked=true;});
        }
        enabled.checked=true;
        if(gastroBusiness()){
          const template=form.elements.namedItem('profile_template'),mode=form.elements.namedItem('profile_salesMode'),foodTemplate=user()?.businessConfig?.industry==='cafeterias_bares'?'cafe':'restaurant';
          if(template&&(!template.value||template.value==='general')&&[...template.options].some(o=>o.value===foodTemplate))template.value=foodTemplate;
          if(settings.ordersAvailable===true&&mode&&[...mode.options].some(o=>o.value==='orders'))mode.value='orders';
        }
        refreshCatalogProductFilters(form);catalogWorkspaceRefreshState(content);form.requestSubmit(submit);
        return;
      }
      const step=event.target.closest('[data-catalog-step],[data-catalog-jump]');if(step){setCatalogWorkspaceStep(content,step.dataset.catalogStep||step.dataset.catalogJump);return;}
      const bulk=event.target.closest('[data-catalog-products-bulk]');
      if(bulk){
        const inputs=[...form.querySelectorAll('[data-catalog-product]')].filter(row=>!row.hidden&&!row.classList.contains('d-none')).map(row=>row.querySelector('[name="productIds"]')).filter(Boolean),check=bulk.dataset.catalogProductsBulk==='select';
        if(check&&form.querySelectorAll('[name="productIds"]:checked').length+inputs.filter(el=>!el.checked).length>500){window.alert('Podés publicar hasta 500 productos. Refiná la búsqueda.');return;}
        inputs.forEach(el=>{el.checked=check;});refreshCatalogProductFilters(form);
      }
      if(event.target.closest('[data-catalog-products-reset]')){for(const control of form.querySelectorAll('[data-catalog-product-filter]')){if(control.tagName==='SELECT')control.selectedIndex=0;else control.value='';}refreshCatalogProductFilters(form);}
      const move=event.target.closest('[data-catalog-order-move]');
      if(move&&!move.disabled){
        const [key,i,d]=move.dataset.catalogOrderMove.split(':'),index=Number(i),next=index+Number(d);
        if(['products','categories'].includes(key)){
          const input=form.elements.namedItem('ordering_'+key),order=JSON.parse(input.value);
          if(index>=0&&index<order.length&&next>=0&&next<order.length){[order[index],order[next]]=[order[next],order[index]];input.value=JSON.stringify(order);refreshCatalogOrdering(form);form.querySelector('[data-catalog-order-move="'+key+':'+next+':'+d+'"]')?.focus();}
        }
      }
      const calendarAdd=event.target.closest('[data-catalog-calendar-add]'),calendarRemove=event.target.closest('[data-catalog-calendar-remove]');
      if(calendarAdd&&!calendarAdd.disabled){const list=form.querySelector('[data-catalog-calendar-list]');list.insertAdjacentHTML('beforeend',catalogCalendarRow());refreshCatalogCalendar(form);list.lastElementChild.querySelector('[data-calendar-date]').focus();}
      if(calendarRemove){calendarRemove.closest('[data-catalog-calendar-row]')?.remove();refreshCatalogCalendar(form);}
      if(event.target.closest('[data-catalog-vacation-clear]')){form.elements.namedItem('vacationFrom').value='';form.elements.namedItem('vacationTo').value='';}
      const copy=event.target.closest('[data-catalog-hours-copy]');
      if(copy){
        const fields=d=>['scheduleOpen'+d+'_0','scheduleClose'+d+'_0','scheduleOpen'+d+'_1','scheduleClose'+d+'_1'].map(name=>form.elements.namedItem(name)),source=fields(0).map(el=>el.value),last=copy.dataset.catalogHoursCopy==='weekdays'?4:6;
        if(!source[0]||!source[1]||source[0]===source[1]||!!source[2]!==!!source[3]||(source[2]&&source[2]===source[3])){window.alert('Completá primero los horarios del lunes.');return;}
        if(!window.confirm('¿Copiar los horarios del lunes a '+(last===4?'martes a viernes':'todos los demás días')+'? Se reemplazarán los horarios de esos días.'))return;
        for(let day=1;day<=last;day++)fields(day).forEach((el,i)=>{el.value=source[i];const detail=el.closest('details');if(detail&&(source[2]||source[3]))detail.open=true;});
      }
      queueMicrotask(()=>catalogWorkspaceRefreshState(content));
    });
    for(const event of ['input','change'])workspace.addEventListener(event,e=>{
      if(e.target?.matches?.('[data-catalog-product-filter],[name="productIds"]')){
        if(e.target.name==='productIds'&&e.target.checked&&form.querySelectorAll('[name="productIds"]:checked').length>500){e.target.checked=false;window.alert('Podés publicar hasta 500 productos.');}
        refreshCatalogProductFilters(form);
      }
      if(e.target?.matches?.('[name="ordering_mode"],[name="ordering_featured"]'))refreshCatalogOrdering(form);
      if(e.target?.matches?.('[data-calendar-mode]'))refreshCatalogCalendar(form);
      queueMicrotask(()=>catalogWorkspaceRefreshState(content));
    });
    // For a new or empty catalog the first task is adding a product, not navigating settings.
    if(catalogWorkspaceStep==='overview'&&settings?.available&&!(settings.productIds||[]).length&&quickProduct)catalogWorkspaceStep='products';
    setCatalogWorkspaceStep(content,catalogWorkspaceStep);
  }
  // END MS_CATALOG_WORKSPACE

  function stopGastroPulse(){
    if(gastroPulseTimer!==null)clearTimeout(gastroPulseTimer);
    gastroPulseTimer=null;gastroPulseEpoch++;gastroPulseBusy=false;gastroKnown=null;
  }
  function gastroVisible(panel){
    return !!panel&&panel.isConnected&&currentModule==='delivery'&&canModule('delivery')&&document.visibilityState==='visible'&&navigator.onLine!==false&&panel.getClientRects().length>0;
  }
  function gastroPulseOrders(data,kitchen){return (data.orders||[]).filter(o=>kitchen||['pending','confirmed','preparing','ready'].includes(o.status)).map(o=>kitchen?o:{id:o.id,order_number:o.order_number,daily_order_number:o.daily_order_number,recipient_name:o.recipient_name,phone:o.phone,address:o.address,subtotal:o.subtotal,delivery_fee:o.delivery_fee,discount:o.discount,total:o.total,status:o.status,updated_at:o.updated_at,payment_method:o.payment_method,cashier_payment_choice:o.cashier_payment_choice,cashier_collectable:o.cashier_collectable,room_table:o.room_table,catalog_payment_preference:o.catalog_payment_preference,catalog_order:o.catalog_order,catalog_paid:o.catalog_paid,requires_kitchen:o.requires_kitchen,delivery_latitude:o.delivery_latitude,delivery_longitude:o.delivery_longitude,notes:o.notes,items:o.items});}
  function gastroSnapshot(data,kitchen){
    return new Map(gastroPulseOrders(data,kitchen).map(o=>[String(o.id),String(o.status)]));
  }
  function gastroChanges(previous,current,kitchen){
    if(!previous)return [];
    return [...current].filter(([id,state])=>kitchen?state==='confirmed'&&!previous.has(id):((state==='pending'&&!previous.has(id))||(state==='ready'&&previous.get(id)!=='ready'))).map(([id,state])=>({id,state}));
  }
  function gastroSoundButton(){return '<button type="button" class="btn btn-sm btn-outline-secondary" data-gastro-sound aria-pressed="'+(gastroSound?'true':'false')+'">'+(gastroSound?'Sonido activado':'Activar sonido')+'</button>';}
  async function enableGastroSound(button){
    try{
      if(gastroSound){gastroSound=false;button.textContent='Activar sonido';button.setAttribute('aria-pressed','false');return;}
      const Audio=window.AudioContext||window.webkitAudioContext;if(!Audio)throw Error('El navegador no admite alertas sonoras.');
      if(!gastroAudio)gastroAudio=new Audio();
      await gastroAudio.resume();gastroSound=gastroAudio.state==='running';
      button.textContent=gastroSound?'Sonido activado':'Activar sonido';button.setAttribute('aria-pressed',String(gastroSound));
    }catch(e){window.alert(e.message||'No se pudo activar el sonido.');}
  }
  function playGastroSound(){
    if(!gastroSound||gastroAudio?.state!=='running')return;
    try{const t=gastroAudio.currentTime,osc=gastroAudio.createOscillator(),gain=gastroAudio.createGain();osc.type='sine';osc.frequency.setValueAtTime(660,t);osc.frequency.setValueAtTime(880,t+.16);gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(.12,t+.02);gain.gain.exponentialRampToValueAtTime(.001,t+.35);osc.connect(gain);gain.connect(gastroAudio.destination);osc.start(t);osc.stop(t+.36);}catch(_){}
  }
  function startGastroPulse(initial,kitchen){
    stopGastroPulse();
    const selector=kitchen?'[data-kitchen-board]':'[data-gastro-cashier]',panel=$('#erpContent')?.querySelector(selector);
    if(!panel)return;
    gastroKnown=gastroSnapshot(initial,kitchen);
    let lastOrders=JSON.stringify([gastroPulseOrders(initial,kitchen),initial.orderCounts||null]);
    const epoch=gastroPulseEpoch,scope=erpScope(),branch=activeBranchId;
    const valid=()=>epoch===gastroPulseEpoch&&scope===erpScope()&&branch===activeBranchId;
    const schedule=delay=>{if(valid())gastroPulseTimer=setTimeout(tick,delay);};
    async function tick(){
      gastroPulseTimer=null;if(!valid())return;
      const before=$('#erpContent')?.querySelector(selector);
      if(!before||!before.isConnected||currentModule!=='delivery')return;
      if(!gastroVisible(before)||gastroPulseBusy||orderPaymentBusy.size||$('#msOrderProofDialog')||before.querySelector('[data-pos-panel][open]')||before.querySelector('button:disabled:not([data-pos-product]):not([data-pos-submit]):not([data-pos-review-open])')||before.contains(document.activeElement)&&document.activeElement?.matches('input,select,textarea')){schedule(30000);return;}
      gastroPulseBusy=true;let delay=30000;
      try{
        const data=await api('delivery','GET',undefined,kitchen?'kitchen=1':'officePulse=1');
        if(!valid()||orderPaymentBusy.size||$('#msOrderProofDialog')||!gastroVisible(before)||before.querySelector('[data-pos-panel][open]')||$('#erpContent')?.querySelector(selector)!==before)return;
        if(kitchen?data.enabled!==true:data.kitchen?.enabled!==true){if(kitchen&&tvMode?.kind==='kitchen')closeTvMode();stopGastroPulse();await loadModule('delivery');return;}
        if(kitchen)tvKitchenUpdate();
        const current=gastroSnapshot(data,kitchen),changes=gastroChanges(gastroKnown,current,kitchen);
        const nextOrders=JSON.stringify([gastroPulseOrders(data,kitchen),data.orderCounts||null]),changed=nextOrders!==lastOrders||JSON.stringify([...current])!==JSON.stringify([...gastroKnown]);
        lastOrders=nextOrders;
        gastroKnown=current;
        if(changed){
          const wrapper=document.createElement('div');wrapper.innerHTML=kitchen?renderKitchenBoard(data):renderGastroCashier(data);
          const next=wrapper.firstElementChild;
          if(next){if(!kitchen)preserveCashierView(before,next);before.replaceWith(next);if(changes.length){const notice=next.querySelector('[data-kitchen-notice],[data-gastro-notice]');if(notice)notice.textContent=changes.length+' '+(kitchen?'orden(es) nueva(s) para preparar.':'pedido(s) nuevo(s) o listo(s).');playGastroSound();}}
        }
      }catch(error){delay=60000;if(kitchen&&valid())tvKitchenUpdate(error);const notice=before.querySelector('[data-kitchen-notice],[data-gastro-notice]');if(valid()&&notice)notice.textContent='No se pudo actualizar. Reintentando al recuperar la conexión.';}
      finally{if(valid()){gastroPulseBusy=false;schedule(delay);}}
    }
    schedule(30000);
  }
  function localFulfillment(address){return ['Retiro en el local','Consumo en el local'].includes(address);}
  function fulfillmentLabel(address){return address==='Consumo en el local'?'Consumo en el local':address==='Retiro en el local'?'Retiro en el local':'Delivery';}
  function renderKitchenBoard(data){
    const orders=Array.isArray(data?.orders)?data.orders:[];
    const states=[['confirmed','Por preparar','bg-primary'],['preparing','En preparación','bg-warning text-dark'],['ready','Listos','bg-success']];
    const date=value=>value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString('es-PY'):'';
    const cards=states.map(([state,title,klass])=>{
      const rows=orders.filter(o=>o.status===state);
      return '<section class="col-12 col-lg-4"><div class="border rounded p-2 h-100"><div class="d-flex align-items-center justify-content-between gap-2 mb-2"><h4 class="h6 mb-0">'+title+'</h4><span class="badge '+klass+'">'+rows.length+'</span></div>'+rows.map(o=>{
        const items=Array.isArray(o.items)?o.items:[];
        const next=state==='confirmed'?'preparing':state==='preparing'?'ready':'';
        return '<article class="panel settings-card mb-2 ms-kitchen-order"><div class="d-flex flex-wrap justify-content-between align-items-start gap-2"><strong style="font-size:1rem">#'+esc(String(o.orderNumber||''))+'</strong><small class="text-muted">'+esc(date(o.createdAt))+'</small></div>'+(o.recipientName?'<div class="mt-2"><small class="text-muted d-block">Nombre</small><strong>'+esc(o.recipientName)+'</strong></div>':'')+(o.fulfillment?'<small class="d-block text-muted">'+esc(({local:'Consumo en el local',pickup:'Retiro en el local',delivery:'Delivery'})[o.fulfillment]||'')+'</small>':'')+(o.scheduledFor?'<p class="small text-muted mt-1 mb-0">Programado: '+esc(date(o.scheduledFor))+'</p>':'')+'<small class="text-muted d-block mt-2">Preparar</small><ul class="list-unstyled mt-1 mb-2">'+items.map(i=>'<li class="border-bottom py-2" style="white-space:pre-line"><strong>'+esc(i.quantity)+' × </strong>'+esc(i.description)+'</li>').join('')+'</ul>'+(o.notes?'<p class="small text-muted border rounded p-2 mb-2" style="white-space:pre-line"><strong>Indicaciones:</strong> '+esc(o.notes)+'</p>':'')+(next&&data.canOperate?'<button type="button" class="btn '+(next==='ready'?'btn-success':'btn-bakery')+' w-100" data-kitchen-order="'+esc(o.id)+'" data-kitchen-status="'+next+'">'+(next==='ready'?'Listo':'Iniciar preparación')+'</button>':'')+'</article>';
      }).join('')+(rows.length?'':'<p class="small text-muted mb-1">Sin órdenes.</p>')+'</div></section>';
    }).join('');
    return '<article class="panel settings-card mb-3" data-kitchen-board><div class="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-3"><div><small class="text-muted">MATTSYSTEM · GASTRONOMÍA</small><h3 class="mb-1">Pedidos para preparar</h3><p class="small text-muted mb-0">Solo los alimentos e indicaciones de los pedidos confirmados de esta sucursal.</p></div><div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-sm btn-outline-bakery" data-kitchen-refresh>Actualizar</button>'+(data.enabled===true&&tvKitchenAllowed()?'<button type="button" class="btn btn-sm btn-outline-bakery" data-kitchen-tv><i class="bi bi-tv" aria-hidden="true"></i> Modo TV</button>':'')+gastroSoundButton()+(canDeliveryOffice()?'<button type="button" class="btn btn-sm btn-outline-secondary" data-kitchen-return>Volver a pedidos</button>':'')+'</div></div>'+(!data.canOperate?'<p class="alert alert-info py-2">Acceso de consulta.</p>':'')+(data.truncated?'<p class="alert alert-warning py-2">Se muestran las primeras 200 órdenes activas. Priorizá las pendientes de preparación.</p>':'')+'<div class="row g-2">'+cards+'</div><p class="small text-muted mt-2 mb-0" data-kitchen-notice role="status"></p></article>';
  }

  // Order payment selection is server-side. Busy state prevents a polling response from resetting an in-flight choice.
  const orderPaymentBusy=new Set();
  const orderPaymentDraft=new Map();
  const orderPaymentKey=id=>JSON.stringify([erpScope(),activeBranchId,id]);
  const canOrderCollect=()=>allowed('delivery.manage')&&allowed('sales.create')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin;
  const orderPaymentMethod=o=>o.catalog_paid===true?o.payment_method:(o.cashier_payment_choice||(['Efectivo','Transferencia','Tarjeta','QR'].includes(o.payment_method)?o.payment_method:(o.catalog_payment_preference==='transfer'?'Transferencia':o.catalog_payment_preference==='cash'?'Efectivo':'')));
  const orderCanBeCollected=o=>!o.room_table&&!o.gastro_account_id&&(o.catalog_order===true||o.cashier_collectable===true);
  function orderPaymentControls(o,canWrite){
    if(o.catalog_reversed===true)return '<p class="small text-muted mb-1 mt-2">Cobro revertido</p>';
    if(o.gastro_account_id)return '<small class="d-block text-muted mt-2">Cuenta abierta · cobro agrupado</small>';
    if(!orderCanBeCollected(o))return '';
    const reverse=o.catalog_paid===true&&['confirmed','preparing','ready','out_for_delivery','delivered'].includes(o.status)&&canWrite&&allowed('sales.cancel')&&allowed('delivery.manage')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin
      ?'<button type="button" class="btn btn-sm btn-outline-danger mt-2" data-reverse-paid-order="'+esc(o.id)+'" data-reverse-module="delivery" data-reverse-total="'+esc(o.total)+'" data-reverse-method="'+esc(o.payment_method)+'">Revertir pedido</button>':'';
    const paid=o.catalog_paid===true,method=paid?orderPaymentMethod(o):(orderPaymentDraft.get(orderPaymentKey(o.id))||orderPaymentMethod(o)),id=esc(o.id),enabled=canWrite&&canOrderCollect()&&!paid&&o.status!=='cancelled';
    const supported=['Efectivo','Transferencia'].includes(method),eligible=enabled&&['confirmed','preparing','ready','out_for_delivery','delivered'].includes(o.status);
    const showProof=method==='Transferencia'&&o.status!=='cancelled'&&(paid||enabled);
    if(!enabled&&!showProof)return reverse;
    const unsupportedLabel=method==='Tarjeta'?'Tarjeta (integración pendiente)':method==='QR'?'QR (integración pendiente)':'A definir';
    const choice= supported?'<option value="Efectivo" '+(method==='Efectivo'?'selected':'')+'>Efectivo</option><option value="Transferencia" '+(method==='Transferencia'?'selected':'')+'>Transferencia</option>':'<option value="" disabled selected>'+unsupportedLabel+'</option><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option>';
    const notice=paid?'Cobro registrado':o.cashier_payment_choice?'Medio de cobro guardado':!supported?'Este medio no está integrado. Elegí Efectivo o Transferencia para registrar un cobro.':'';
    return '<div class="border rounded p-2 mt-2" data-order-payment-box data-order-id="'+id+'" data-order-total="'+esc(o.total)+'" data-saved-method="'+esc(o.cashier_payment_choice||'')+'">'+
      (enabled?'<label class="form-label small mb-1">Medio de cobro<select class="form-select form-select-sm" data-catalog-payment aria-label="Medio de cobro">'+choice+'</select></label>':'')+
      ((showProof||enabled)?'<div data-order-proof-panel '+(showProof?'':'hidden')+'><button type="button" class="btn btn-sm btn-outline-primary mt-1" data-order-proof="'+id+'" data-proof-module="delivery">Comprobantes / Adjuntar</button><small class="d-block text-muted">Opcional. Adjuntar no registra un cobro.</small></div>':'')+
      (eligible?orderLoyaltySlot()+'<button type="button" class="btn btn-outline-success w-100 mt-2" data-catalog-collect="'+id+'" '+(supported?'':'disabled')+'>Registrar cobro '+(method==='Transferencia'?'por transferencia':method==='Efectivo'?'en efectivo':'')+'</button>':'')+
      '<small data-order-payment-status class="d-block text-muted" role="status">'+notice+'</small></div>'+reverse;
  }
  function orderLoyaltySlot(){const loyalty=typeof window!=='undefined'?window.MattsystemLoyalty:null;return '<div class="mt-2" data-loyalty-sale-slot '+(loyalty?.canLinkSale?.()?'':'hidden')+'>'+(loyalty?.saleField?.()||'')+'</div>';}
  function orderLoyaltyCode(container){
    const code=String(container?.querySelector('[name="loyaltyCode"]')?.value||'').trim().toUpperCase();
    if(code&&(!window.MattsystemLoyalty?.canLinkSale?.()||!/^VIP-[A-F0-9]{24}$/.test(code)))throw Error('Revisá el código de la tarjeta de fidelidad.');
    return code?{loyaltyCode:code}:{};
  }
  function openPaidOrderReversal(button){
    const module=button.dataset.reverseModule,id=button.dataset.reversePaidOrder,method=button.dataset.reverseMethod,total=Number(button.dataset.reverseTotal);
    if(!['sales','delivery'].includes(module)||!['Efectivo','Transferencia'].includes(method)||!Number.isFinite(total)||total<=0||!allowed('sales.cancel')||!allowed('delivery.manage')||user()?.isPlatformAdmin||user()?.is_platform_admin||currentModule!==module)return;
    if(document.getElementById('msPaidOrderReversal'))return;
    const scope=erpScope(),branch=activeBranchId,dialog=document.createElement('dialog');
    dialog.id='msPaidOrderReversal';dialog.style.cssText='width:min(470px,calc(100% - 24px));max-height:88vh;overflow:auto;background:var(--ms-surface,#fff);color:var(--ms-text,#23243c);border:1px solid var(--line,#d1d5db);border-radius:16px;padding:20px';
    dialog.innerHTML='<form><h3 class="h5 mb-2">Revertir pedido cobrado</h3><div class="d-flex justify-content-between gap-2 border-bottom pb-2 mb-3"><span>'+esc(method)+'</span><strong>'+money(total)+'</strong></div><label class="form-label w-100">Motivo de devolución<textarea class="form-control" name="reason" rows="2" minlength="3" maxlength="300" required></textarea></label><fieldset class="mt-2 mb-3"><legend class="h6 mb-2">Inventario</legend><label class="d-block mb-2"><input type="radio" name="stock" value="none" required> No reingresar los productos</label><label class="d-block"><input type="radio" name="stock" value="all" required> Todos vuelven al stock en condiciones de venta</label><small class="text-muted">Si solo vuelve una parte, ajustá esas unidades en Inventario.</small></fieldset><label class="d-block mb-2"><input type="checkbox" name="confirmed" required> Confirmo la devolución al cliente.</label><p class="small text-muted">'+(method==='Transferencia'?'Realizá y verificá el reintegro bancario por separado. MATTSYSTEM no mueve dinero.':'La devolución quedará registrada como salida de la caja abierta.')+'</p><p role="status" class="small text-danger" data-reversal-status></p><div class="d-flex flex-wrap gap-2"><button type="button" class="btn btn-outline-bakery" data-reversal-close>Volver</button><button type="submit" class="btn btn-danger">Confirmar reversión</button></div></form>';
    document.body.appendChild(dialog);dialog.showModal();
    const form=dialog.querySelector('form'),out=dialog.querySelector('[data-reversal-status]'),close=dialog.querySelector('[data-reversal-close]'),submit=form.querySelector('[type=submit]');
    let busy=false;
    const valid=()=>dialog.isConnected&&scope===erpScope()&&branch===activeBranchId&&currentModule===module&&allowed('sales.cancel')&&allowed('delivery.manage');
    close.onclick=()=>{if(!busy)dialog.close();};dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    form.addEventListener('submit',async e=>{
      e.preventDefault();if(busy||!valid())return;
      const data=new FormData(form),reason=String(data.get('reason')||'').trim();
      if(reason.length<3||!['all','none'].includes(data.get('stock'))||!data.has('confirmed'))return;
      busy=true;submit.disabled=true;close.disabled=true;out.textContent='Registrando…';
      try{
        const result=await api(module,'PATCH',{action:'reverse_paid_order',id,total,method,reason,restock:data.get('stock')==='all',confirmed:true});
        if(result?.ok!==true)throw Error('No se pudo confirmar la reversión.');
        if(!valid())return;
        dialog.close();cache={};window.dispatchEvent(new CustomEvent('mattsystem:order-income-changed'));await loadModule(module);
        window.alert('Pedido y venta revertidos. No se registrará otro cobro.');
      }catch(error){if(valid())out.textContent=error.message||'No se pudo confirmar. Revisá el historial antes de repetir una devolución.';}
      finally{busy=false;submit.disabled=false;close.disabled=false;}
    });
  }
  async function saveOrderPaymentChoice(box,method){
    const id=box.dataset.orderId,key=orderPaymentKey(id),scope=erpScope(),branch=activeBranchId,select=box.querySelector('[data-catalog-payment]');
    if(!canOrderCollect()||!['Efectivo','Transferencia'].includes(method)||orderPaymentBusy.has(key))return false;
    orderPaymentBusy.add(key);const controls=[...box.querySelectorAll('button,select')];controls.forEach(c=>c.disabled=true);
    const notice=box.querySelector('[data-order-payment-status]');notice.textContent='Guardando medio de cobro…';
    try{
      await api('delivery','PATCH',{op:'choose',id,method},'orderPayment=1');
      if(scope!==erpScope()||branch!==activeBranchId)return false;
      box.dataset.savedMethod=method;notice.textContent='Medio de cobro guardado';
      cache={};return true;
    }catch(error){if(scope===erpScope()&&branch===activeBranchId){if(select)select.value=box.dataset.savedMethod||'';notice.textContent=error.message||'No se pudo guardar el medio de cobro.';}return false;}
    finally{orderPaymentBusy.delete(key);controls.forEach(c=>c.disabled=false);}
  }
  async function openOrderProof(button){
    const module=button.dataset.proofModule,id=button.dataset.orderProof,scope=erpScope(),branch=activeBranchId;
    if(button.disabled||!['delivery','sales'].includes(module))return;
    const box=button.closest('[data-order-payment-box]'),select=box?.querySelector('[data-catalog-payment]');
    if(select&&box.dataset.savedMethod!=='Transferencia'){if(select.value!=='Transferencia'||!await saveOrderPaymentChoice(box,'Transferencia'))return;}
    if(scope!==erpScope()||branch!==activeBranchId)return;
    const old=$('#msOrderProofDialog');if(old){old.close();old.remove();}
    const dialog=document.createElement('dialog');dialog.id='msOrderProofDialog';dialog.style.cssText='width:min(560px,calc(100% - 24px));max-height:85vh;overflow:auto;border:1px solid #d1d5db;border-radius:14px;padding:20px';
    dialog.innerHTML='<div class="d-flex justify-content-between gap-2"><h3 class="h5">Comprobantes de transferencia</h3><button type="button" class="btn btn-sm btn-outline-secondary" data-proof-close>Cerrar</button></div><p class="small">Adjuntar es opcional y no registra una venta.</p><div data-proof-list></div><p class="small text-muted" role="status" data-proof-notice></p>';
    document.body.appendChild(dialog);dialog.showModal();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    const valid=()=>dialog.isConnected&&scope===erpScope()&&branch===activeBranchId;
    const notice=dialog.querySelector('[data-proof-notice]'),list=dialog.querySelector('[data-proof-list]');
    const query='orderPayment=1&op=list&id='+encodeURIComponent(id);
    const refresh=async()=>{const data=await api(module,'GET',undefined,query);if(!valid())return;
      list.innerHTML='<p class="small fw-semibold">'+(data.reversed?'Cobro revertido · comprobantes originales':data.paid?'Cobro registrado':data.proofs?.length?'Comprobante adjunto · pendiente de verificar':'Sin comprobante adjunto · cobro pendiente')+'</p>'+
        (data.proofs||[]).map(p=>'<div class="border rounded p-2 mb-2"><strong class="d-block text-break">'+esc(p.name)+'</strong><small class="d-block text-muted">'+esc(p.uploadedBy)+' · '+esc(new Date(p.createdAt).toLocaleString('es-PY'))+'</small><button type="button" class="btn btn-sm btn-outline-primary mt-1" data-proof-download="'+esc(p.id)+'">Abrir / descargar</button></div>').join('')+
        (!data.reversed&&canOrderCollect()&&data.method==='Transferencia'&&(data.proofs||[]).length<5?'<label class="form-label mt-2">Adjuntar comprobante (opcional)<input type="file" class="form-control" data-proof-file accept="application/pdf,image/jpeg,image/png,image/webp"></label><small class="text-muted">PDF o imagen, hasta 1,1 MB por archivo.</small>':'');
    };
    dialog.addEventListener('click',async e=>{
      if(e.target.closest('[data-proof-close]')){dialog.close();return;}
      const b=e.target.closest('[data-proof-download]');if(!b||b.disabled||!valid())return;b.disabled=true;
      try{const file=await api(module,'GET',undefined,'orderPayment=1&op=read&id='+encodeURIComponent(id)+'&proofId='+encodeURIComponent(b.dataset.proofDownload));if(!valid())return;
        if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.mime)||typeof file.base64!=='string')throw Error('Archivo inválido.');
        const blob=new Blob([Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0))],{type:file.mime}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=String(file.name||'comprobante').replace(/[\\/]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }catch(error){if(valid())notice.textContent=error.message||'No se pudo abrir el comprobante.';}finally{b.disabled=false;}
    });
    dialog.addEventListener('change',async e=>{const field=e.target.closest('[data-proof-file]'),file=field?.files?.[0];if(!file||!valid()||field.disabled)return;
      if(!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type)||file.size<1||file.size>1100000){notice.textContent='Seleccioná un PDF o imagen de hasta 1,1 MB.';field.value='';return;}
      field.disabled=true;notice.textContent='Adjuntando…';
      try{const base64=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result).split(',')[1]);reader.onerror=reject;reader.readAsDataURL(file);});if(!valid())return;
        await api(module,'PATCH',{op:'attach',id,name:file.name,mime:file.type,base64},'orderPayment=1');if(valid()){notice.textContent='Comprobante adjunto. No se registró ningún cobro.';await refresh();}
      }catch(error){if(valid())notice.textContent=error.message||'No se pudo adjuntar el comprobante.';}finally{field.disabled=false;field.value='';}
    });
    try{await refresh();}catch(error){if(valid())notice.textContent=error.message||'No se pudieron consultar los comprobantes.';}
  }
  function orderNeedsAttention(o,now=Date.now()){const created=Date.parse(o.created_at),scheduled=Date.parse(o.scheduled_for);return ['pending','confirmed','preparing','ready','out_for_delivery'].includes(o.status)&&Number.isFinite(created)&&now-created>=86400000&&(!Number.isFinite(scheduled)||scheduled<=now);}
  function renderGastroCashier(data){
    const quickOrder=arguments[1]||'';
    if(!gastroBusiness()||data.kitchen?.enabled!==true||!canDeliveryOffice())return '';
    const all=Array.isArray(data.orders)?data.orders:[];
    const states=[['pending','Nuevos','bg-primary'],['confirmed','Confirmados','bg-secondary'],['preparing','En preparación','bg-warning text-dark'],['ready','Listos','bg-success']];
    const active=all.filter(o=>states.some(([state])=>state===o.status)).sort((a,b)=>states.findIndex(s=>s[0]===a.status)-states.findIndex(s=>s[0]===b.status));
    const now=Date.now(),delayed=o=>orderNeedsAttention(o,now);
    const canManage=allowed('delivery.manage'),canCollect=canManage&&allowed('sales.create')&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin;
    const cards=active.map(o=>{
      const items=Array.isArray(o.items)?o.items:[],web=o.catalog_order===true,paid=o.catalog_paid===true,local=localFulfillment(o.address),needs=o.requires_kitchen!==false;
      const state=states.find(s=>s[0]===o.status);
      const payment=orderCanBeCollected(o)?orderPaymentMethod(o):(o.payment_method||'A definir');
      const lat=Number(o.delivery_latitude),lon=Number(o.delivery_longitude);
      const gps=!local&&o.delivery_latitude!=null&&o.delivery_longitude!=null&&Number.isFinite(lat)&&Number.isFinite(lon)&&Math.abs(lat)<=90&&Math.abs(lon)<=180;
      const map=gps?'https://www.google.com/maps?q='+encodeURIComponent(lat+','+lon):'';
      const bar=items.filter(i=>i.preparation_area==='bar');
      const pending=o.status==='pending',ready=o.status==='ready';
      const action=(status,label,klass)=>'<button type="button" class="btn '+klass+'" data-cashier-order="'+esc(o.id)+'" data-cashier-status="'+status+'">'+label+'</button>';
      const actions=!canManage?'':pending?action('confirmed',needs?'Confirmar y enviar a cocina':'Confirmar pedido','btn-bakery')+action('cancelled','Rechazar pedido','btn-outline-danger'):o.status==='confirmed'&&!needs?action('ready','Marcar listo en caja','btn-success'):ready?action(local?'delivered':'out_for_delivery',local?'Marcar entregado':'Enviar a reparto','btn-bakery'):'';
      const collect=orderPaymentControls(o,canCollect);
      const detail='<details class="ms-cashier-detail" data-cashier-detail '+(pending?'open':'')+'><summary><span>Detalle del pedido</span><span class="ms-cashier-detail-count">'+items.length+'</span><i class="bi bi-chevron-down" aria-hidden="true"></i></summary><div class="ms-cashier-detail-body">'+(!local&&o.address?'<p class="ms-cashier-address">'+esc(o.address)+'</p>':'')+(map?'<a class="btn btn-sm btn-outline-primary" href="'+map+'" target="_blank" rel="noopener noreferrer">Ver ubicación del cliente</a>':'')+(o.phone?'<details class="ms-cashier-phone"><summary>Ver teléfono del cliente</summary><span>'+esc(o.phone)+'</span></details>':'')+'<ul class="ms-cashier-items">'+items.map(i=>'<li><span>'+esc(i.quantity)+' × '+esc(i.description)+'</span><strong>'+money(i.line_total??Number(i.quantity)*Number(i.unit_price))+'</strong></li>').join('')+'</ul>'+(o.notes?'<p class="ms-cashier-address">'+esc(o.notes)+'</p>':'')+(!pending&&bar.length?'<div class="ms-cashier-bar"><strong>Bebidas a cargo de caja</strong><ul>'+bar.map(i=>'<li>'+esc(i.quantity)+' × '+esc(i.description)+'</li>').join('')+'</ul></div>':'')+'<div class="ms-cashier-cost"><span>Subtotal</span><strong>'+money(o.subtotal??o.total)+'</strong>'+(!local?'<span>Delivery calculado</span><strong>'+money(o.delivery_fee||0)+'</strong>':'')+(Number(o.discount)>0?'<span>Descuento</span><strong>− '+money(o.discount)+'</strong>':'')+'</div></div></details>';
      const paymentState=orderCanBeCollected(o)?(o.catalog_reversed===true?'Cobro revertido':paid?'Cobrado':'Pendiente de cobro'):o.gastro_account_id?'Cuenta abierta · cobro agrupado':'';
      return '<article class="ms-cashier-card" data-cashier-card="'+esc(o.id)+'" data-cashier-state="'+state[0]+'" data-cashier-delayed="'+delayed(o)+'"><header class="ms-cashier-card-head"><div><strong>Pedido '+esc(o.daily_order_number||o.order_number)+'</strong><small>'+(web?'Pedido web':'Pedido del local')+'</small>'+(delayed(o)?'<small class="text-warning">Más de 24 h · Revisar</small>':'')+'</div><span class="badge '+state[2]+'">'+state[1]+'</span></header><div class="ms-cashier-customer"><strong>'+esc(o.recipient_name||'Cliente ocasional')+'</strong><span>'+esc(fulfillmentLabel(o.address))+'</span></div><div class="ms-cashier-total"><span>Total</span><strong>'+money(o.total)+'</strong></div><div class="ms-cashier-payment-meta"><span>'+esc(payment)+'</span>'+(paymentState?'<strong class="'+(paid&&!o.catalog_reversed?'text-success':'')+'">'+paymentState+'</strong>':'')+'</div>'+detail+(!pending&&needs?'<p class="ms-cashier-kitchen-state">'+(ready?'Cocina marcó los alimentos como listos.':o.status==='preparing'?'Cocina preparando alimentos.':'Pedido confirmado; pendiente de preparación en cocina.')+'</p>':'')+(collect?'<section class="ms-cashier-payments">'+collect+'</section>':'')+(actions?'<div class="ms-cashier-actions">'+actions+'</div>':'')+'<div class="ms-cashier-actions">'+orderTicketButton(o.id)+(o.gastro_account_id?'<button type="button" class="btn btn-outline-bakery" data-gastro-detail="'+esc(o.gastro_account_id)+'">Ver cuenta</button>':'')+'</div></article>';
    });
    const count=(state)=>all.filter(o=>o.status===state).length;
    const metric=(label,value,icon)=>'<div class="ms-cashier-metric"><i class="bi bi-'+icon+'" aria-hidden="true"></i><div><span>'+label+'</span><strong>'+value+'</strong></div></div>';
    return '<article class="panel settings-card ms-cashier-board" data-gastro-cashier data-cashier-active-filter="all"><section data-cashier-pos-slot>'+quickOrder+'</section><nav class="ms-cashier-toolbar" aria-label="Caja de pedidos"><button type="button" class="btn btn-outline-bakery" data-kitchen-office-refresh><i class="bi bi-arrow-clockwise" aria-hidden="true"></i> <span>Actualizar pedidos</span></button>'+gastroSoundButton()+(data.kitchen.canView&&allowed('delivery.kitchen')?'<button type="button" class="btn btn-outline-bakery" data-kitchen-open><i class="bi bi-fire" aria-hidden="true"></i> <span>Abrir cocina</span></button>':'')+'</nav><div class="ms-cashier-metrics">'+metric('Pedidos de hoy',Number(data.orderCounts?.today??0),'calendar-check')+metric('Pedidos históricos',Number(data.orderCounts?.total??0),'clock-history')+'</div><section class="ms-cashier-orders"><header class="ms-cashier-list-head"><h3>Pedidos activos</h3><button class="btn btn-outline-bakery" type="button" data-cashier-filter="all" aria-pressed="true"><span>Todos</span> <strong>'+active.length+'</strong></button></header><div class="ms-cashier-filters">'+states.map(([state,label])=>'<button type="button" class="ms-cashier-filter" data-cashier-filter="'+state+'" aria-pressed="false"><span>'+label+'</span><strong>'+count(state)+'</strong></button>').join('')+'</div><button class="btn btn-outline-warning w-100 mb-2" type="button" data-cashier-filter="delayed" aria-pressed="false">Más de 24 h · '+active.filter(delayed).length+'</button><div class="ms-cashier-list">'+cards.join('')+'</div><p class="ms-cashier-empty" data-cashier-empty '+(cards.length?'hidden':'')+'>No hay pedidos activos.</p><p class="ms-cashier-empty" data-cashier-filter-empty hidden>Sin pedidos en este estado.</p></section><p class="ms-cashier-notice" data-gastro-notice role="status"></p></article>';
  }
  function applyCashierFilter(board,filter){
    if(!board||!['all','pending','confirmed','preparing','ready','delayed'].includes(filter))return;
    board.dataset.cashierActiveFilter=filter;
    for(const button of board.querySelectorAll('[data-cashier-filter]'))button.setAttribute('aria-pressed',String(button.dataset.cashierFilter===filter));
    const cards=[...board.querySelectorAll('[data-cashier-card]')];let visible=0;
    for(const card of cards){card.hidden=filter!=='all'&&(filter==='delayed'?card.dataset.cashierDelayed!=='true':card.dataset.cashierState!==filter);if(!card.hidden)visible++;}
    board.querySelector('[data-cashier-empty]').hidden=cards.length!==0||filter!=='all';
    board.querySelector('[data-cashier-filter-empty]').hidden=filter==='all'||visible!==0;
  }
  function preserveCashierView(before,next){
    const pos=before.querySelector('.ms-pos-panel,.ms-pos-unavailable');if(pos)next.querySelector('[data-cashier-pos-slot]')?.append(pos);
    const details=new Map([...before.querySelectorAll('[data-cashier-card]')].map(card=>[card.dataset.cashierCard,card.querySelector('[data-cashier-detail]')?.open]));
    for(const card of next.querySelectorAll('[data-cashier-card]'))if(details.has(card.dataset.cashierCard))card.querySelector('[data-cashier-detail]').open=details.get(card.dataset.cashierCard)===true;
    applyCashierFilter(next,before.dataset.cashierActiveFilter||'all');
  }
  function renderDeliveryDispatch(data){
    if(!gastroBusiness()||(!canDeliveryOffice()&&!allowed('delivery.dispatch')))return '';
    const board=data.dispatchBoard;
    if(!board?.enabled)return (dispatchOnly()||directDispatchPage)?'<div class="alert alert-info">'+(board?.serviceEnabled===false?'El servicio de delivery está desactivado y no quedan repartos pendientes.':'El panel de repartos no está habilitado para esta sucursal.')+' <button type="button" class="btn btn-sm btn-outline-bakery ms-1" data-dispatch-refresh>Actualizar</button></div>':'';
    const orders=Array.isArray(board.orders)?board.orders:[];
    const canManage=board.canManage===true&&(allowed('delivery.manage')||allowed('delivery.dispatch'));
    const rows=orders.map(order=>{
      const items=(order.items||[]).map(item=>esc(item.description)+' × '+Number(item.quantity)).join(', ');
      const orderNumber=order.orderNumber||order.dailyOrderNumber||order.daily_order_number||order.order_number||'Sin número asignado',phone=String(order.phone||''),tel=phone.replace(/[^0-9+]/g,'');
      const phoneLabel=/^\+?[0-9]{6,18}$/.test(tel)?'<a href="tel:'+esc(tel)+'">'+esc(phone)+'</a>':esc(phone||'Sin teléfono');
      const maps=typeof order.mapsUrl==='string'&&/^https:\/\/www\.google\.com\/maps\//.test(order.mapsUrl)?order.mapsUrl:'';
      const next=order.status==='ready'?'out_for_delivery':order.status==='out_for_delivery'?'delivered':'';
      const action=canManage&&next?'<button type="button" class="btn btn-sm '+(next==='delivered'?'btn-success':'btn-primary')+'" data-dispatch-order="'+esc(order.id)+'" data-dispatch-status="'+next+'">'+(next==='delivered'?'Marcar entregado':'Tomar pedido y salir')+'</button>':'<span class="badge '+(order.status==='out_for_delivery'?'bg-primary':'bg-info text-dark')+'">'+(order.status==='out_for_delivery'?'En camino':'Listo para reparto')+'</span>';
      return '<article class="border rounded-3 p-3 mb-2" data-dispatch-card="'+esc(order.id)+'"><div class="d-flex justify-content-between align-items-start gap-2 flex-wrap"><div><strong class="d-block text-break">Pedido '+esc(orderNumber)+'</strong><span class="small text-muted">'+esc(order.recipientName)+'</span></div>'+action+'</div><div class="small mt-2"><div><i class="bi bi-telephone me-1"></i><strong>Teléfono:</strong> '+phoneLabel+'</div><div class="mt-1"><i class="bi bi-geo-alt me-1"></i>'+esc(order.address||'Sin dirección')+'</div><div class="mt-1"><i class="bi bi-bag me-1"></i>'+esc(items||'Sin detalle de artículos')+'</div></div>'+(maps?'<a class="btn btn-sm btn-outline-primary mt-2" href="'+esc(maps)+'" target="_blank" rel="noopener noreferrer"><i class="bi bi-geo-alt-fill me-1"></i>Abrir ubicación exacta en Google Maps</a>':'<p class="small text-warning mt-2 mb-0">Este pedido no tiene coordenadas GPS. Coordiná la dirección con el cliente antes de salir.</p>')+'</article>';
    }).join('');
    return '<article class="panel settings-card mb-3" id="deliveryDispatchBoard"><div class="panel-heading"><div><h3><i class="bi bi-bicycle me-1"></i> Panel de repartos</h3><p>Pedidos gastronómicos listos para salir y entregas en camino. Las coordenadas exactas solo se muestran aquí.</p></div><button type="button" class="btn btn-sm btn-outline-bakery" data-dispatch-refresh>Actualizar</button></div>'+(board.serviceEnabled===false?'<div class="alert alert-info small">Delivery desactivado. Solo se completarán las entregas que ya estaban pendientes.</div>':'')+(orders.length?rows:'<p class="text-muted small mb-0">No hay pedidos listos para reparto en esta sucursal.</p>')+(board.truncated?'<p class="small text-muted mb-0">Se muestran los primeros 200 pedidos.</p>':'')+'</article>';
  }
  // POS customization uses the same canonical option IDs and price rules as Carta.
  function posHasOptions(spec){return !!(spec&&(spec.sizes?.length||spec.groups?.length||spec.allowNotes===true));}
  function posMenuSpec(data,id){return (data?.posMenuDetails||[]).find(row=>String(row.id)===String(id))?.menuSpec||null;}
  function posSelectionQuote(product,spec,selection){
    const fail=message=>{throw new Error(message);};
    const sizes=Array.isArray(spec.sizes)?spec.sizes:[],groups=Array.isArray(spec.groups)?spec.groups:[];
    const size=sizes.length?sizes.find(row=>row.id===selection.sizeId&&row.available===true):null;
    if(sizes.length&&!size||!sizes.length&&selection.sizeId!==null)fail('Elegí un tamaño disponible.');
    let price=Number(size?size.price:product.sale_price);
    if(!Number.isSafeInteger(price)||price<1||price>1000000000)fail('El precio del plato no es válido.');
    const parts=[product.name,size?.label].filter(Boolean);
    for(const group of groups){
      const ids=selection.choices[group.id]||[],max=group.kind==='flavors'&&size?Math.min(group.max,size.maxFlavors):group.max;
      if(ids.length<group.min||ids.length>max||new Set(ids).size!==ids.length)fail(group.label+': elegí entre '+group.min+' y '+max+' opciones.');
      const picked=ids.map(id=>group.options.find(option=>option.id===id&&option.available===true));
      if(picked.some(option=>!option))fail('Una opción de '+group.label+' ya no está disponible.');
      const extras=picked.map(option=>Number(size&&Object.hasOwn(option.bySize||{},size.id)?option.bySize[size.id]:option.extra));
      if(extras.some(n=>!Number.isSafeInteger(n)||n<0))fail('Un adicional tiene un precio inválido.');
      price+=group.pricing==='max'?Math.max(0,...extras):extras.reduce((sum,n)=>sum+n,0);
      if(!Number.isSafeInteger(price)||price>1000000000)fail('El precio del plato no es válido.');
      if(picked.length)parts.push(group.label+': '+picked.map(option=>option.label).join(' + '));
    }
    const notes=String(selection.notes||'').trim();
    if(notes&&!spec.allowNotes||notes.length>300||/[\u0000-\u001f\u007f-\u009f]/.test(notes))fail('Revisá las indicaciones de preparación.');
    if(notes)parts.push('Indicaciones: '+notes);
    const description=parts.join(' · ');
    if(description.length>160)fail('Acortá las indicaciones: el detalle completo admite 160 caracteres.');
    return {unitPrice:price,description};
  }
  function closePosOptions(){const dialog=$('#msPosOptionsDialog');if(dialog){if(dialog.open)dialog.close();dialog.remove();}}
  function posStockLimit(product){return product?.stock_mode==='unlimited'?999:Math.min(999,Math.max(0,Math.floor(Number(product?.stock)||0)));}
  function posProductRows(form,id){return [...form.querySelectorAll('.erp-delivery-item')].filter(row=>row.dataset.productId===String(id));}
  function posRowQuantity(row){return Number(row.querySelector('[name="quantity"]')?.value)||0;}
  function syncPosStock(form){
    const rows=[...form.querySelectorAll('.erp-delivery-item')];let valid=true;
    for(const row of rows){
      const product=(cache.delivery?.products||[]).find(p=>String(p.id)===row.dataset.productId),input=row.querySelector('[name="quantity"]');
      const remaining=posStockLimit(product)-posProductRows(form,row.dataset.productId).filter(other=>other!==row).reduce((sum,other)=>sum+posRowQuantity(other),0);
      input.max=String(Math.max(0,remaining));
      const n=Number(input.value);if(!Number.isSafeInteger(n)||n<1||n>remaining)valid=false;
    }
    return valid;
  }
  function addPosLine(form,p,selection,quote,quantity=1){
    form.dataset.posDirty='true';
    const rows=[...form.querySelectorAll('.erp-delivery-item')],key=selection?JSON.stringify(selection):'';
    const same=posProductRows(form,p.id),used=same.reduce((sum,row)=>sum+posRowQuantity(row),0),limit=posStockLimit(p);
    if(!Number.isSafeInteger(quantity)||quantity<1||used+quantity>limit){window.alert('No hay más stock disponible de este producto.');return false;}
    const existing=same.find(row=>(row.dataset.posSelection||'')===key&&Number(row.querySelector('[name="unitPrice"]').value)===quote.unitPrice);
    if(existing)existing.querySelector('[name="quantity"]').value=String(posRowQuantity(existing)+quantity);
    else {
      if(rows.length>=40){window.alert('El pedido admite hasta 40 líneas de productos.');return false;}
      const card=[...form.querySelectorAll('[data-pos-product]')].find(btn=>btn.dataset.posProduct===String(p.id));
      const src=safeCartaImage(card?.querySelector('[data-carta-asset]:not([hidden])')?.getAttribute('src'));
      const subtitle=selection?quote.description.slice(String(p.name).length).replace(/^ · /,''):'';
      form.querySelector('[data-pos-cart]').insertAdjacentHTML('beforeend','<div class="erp-delivery-item ms-pos-line border-bottom py-2" data-product-id="'+esc(p.id)+'" data-pos-selection="'+esc(key)+'"><div class="ms-pos-line-summary">'+(src?'<img class="ms-pos-thumb" src="'+esc(src)+'" alt="" width="50" height="50">':'')+'<div><strong class="d-block">'+esc(p.name)+'</strong>'+(subtitle?'<span class="ms-pos-line-detail">'+esc(subtitle)+'</span>':'')+'<strong class="d-block small" data-pos-line-total>'+money(quote.unitPrice*quantity)+'</strong><input type="hidden" name="productId" value="'+esc(p.id)+'"><input type="hidden" name="description" value="'+esc(quote.description)+'"><input type="hidden" name="unitPrice" value="'+esc(quote.unitPrice)+'"></div></div><div class="ms-pos-quantity d-flex align-items-center gap-1"><button class="btn btn-sm btn-outline-secondary ms-pos-step" type="button" data-pos-adjust="-1" aria-label="Reducir cantidad">−</button><input class="form-control form-control-sm" name="quantity" type="number" min="1" max="'+(limit-used)+'" step="1" value="'+quantity+'" aria-label="Cantidad" required><button class="btn btn-sm btn-outline-secondary ms-pos-step" type="button" data-pos-adjust="1" aria-label="Aumentar cantidad">+</button><button type="button" class="btn btn-sm btn-outline-danger ms-pos-step" data-pos-remove aria-label="Quitar producto">×</button></div></div>');
    }
    updateQuickOrder(form);
    if(form.elements.fulfillment.value==='delivery')schedulePosDeliveryQuote(form);
    return true;
  }
  function openPosOptions(form,p,spec){
    form.dataset.posDirty='true';
    closePosOptions();installQuickOrderStyles();
    const scope=erpScope(),branch=activeBranchId,actor=user(),dialog=document.createElement('dialog');
    dialog.id='msPosOptionsDialog';dialog.className='panel settings-card rounded-3 shadow';
    dialog.style.cssText='width:min(780px,calc(100vw - 24px));max-height:calc(100dvh - 24px);overflow:hidden;padding:0;box-sizing:border-box;margin:auto';
    dialog.setAttribute('aria-labelledby','msPosOptionsTitle');
    const sizes=Array.isArray(spec.sizes)?spec.sizes:[],groups=Array.isArray(spec.groups)?spec.groups:[];
    const detail=cache.delivery?.posMenuDetails?.find(d=>String(d.id)===String(p.id)),card=[...form.querySelectorAll('[data-pos-product]')].find(btn=>btn.dataset.posProduct===String(p.id));
    const cachedPhoto=safeCartaImage(card?.querySelector('[data-carta-asset]:not([hidden])')?.getAttribute('src'));
    const available=Math.max(0,posStockLimit(p)-posProductRows(form,p.id).reduce((n,row)=>n+posRowQuantity(row),0));
    let quantity=1;
    const photo=detail?.hasImage?'<span class="ms-pos-photo">'+(cachedPhoto?'<img src="'+esc(cachedPhoto)+'" alt="" width="480" height="270">':'<img data-carta-asset="'+esc(p.id)+'" width="480" height="270" alt="" hidden><i class="bi bi-image" aria-hidden="true"></i>')+'</span>':'';
    const description=String(detail?.description||'').trim(),preview=photo||description?'<aside class="ms-pos-options-preview">'+photo+(description?'<p>'+esc(description)+'</p>':'')+'</aside>':'';
    dialog.innerHTML='<header class="ms-pos-options-heading"><div><small>Personalizá tu pedido</small><h3 id="msPosOptionsTitle">'+esc(p.name)+'</h3></div><button type="button" class="btn btn-outline-secondary" data-pos-option-cancel aria-label="Cerrar opciones">×</button></header><div class="ms-pos-options-body"'+(preview?' data-has-preview':'')+'>'+preview+'<div class="ms-pos-options-fields">'+
      (sizes.length?'<label class="ms-pos-size-label">Tamaño<select class="form-select" data-pos-size>'+sizes.map(size=>'<option value="'+esc(size.id)+'" '+(size.available!==true?'disabled':'')+'>'+esc(size.label)+' · '+money(size.price)+(size.available!==true?' (No disponible)':'')+'</option>').join('')+'</select></label>':'')+
      groups.map(group=>'<fieldset class="ms-pos-option-group"><legend>'+esc(group.label)+'</legend><div data-pos-group="'+esc(group.id)+'"><small data-pos-group-hint></small><div class="ms-pos-option-list">'+group.options.map(option=>'<label class="ms-pos-option-row"><input class="form-check-input flex-shrink-0" type="'+(group.kind!=='flavors'&&group.min===1&&group.max===1?'radio':'checkbox')+'" '+(group.kind!=='flavors'&&group.min===1&&group.max===1?'name="pos-option-'+esc(group.id)+'" ':'')+'data-pos-option="'+esc(option.id)+'" '+(option.available!==true?'disabled':'')+'><span>'+esc(option.label)+'</span><span data-pos-extra></span></label>').join('')+'</div></div></fieldset>').join('')+
      (spec.allowNotes?'<label class="ms-pos-notes-label">Indicaciones (opcional)<textarea class="form-control" rows="2" maxlength="160" data-pos-notes placeholder="Ej. sin cebolla"></textarea></label>':'')+
      '</div></div><footer class="ms-pos-options-footer"><div class="ms-pos-options-total"><small>Total</small><strong data-pos-option-price aria-live="polite">—</strong></div><div class="ms-pos-options-qty"><span>Cantidad</span><div class="d-flex gap-1 align-items-center"><button class="btn btn-outline-secondary" type="button" data-pos-option-adjust="-1" aria-label="Reducir cantidad">−</button><output data-pos-option-qty>1</output><button class="btn btn-outline-secondary" type="button" data-pos-option-adjust="1" aria-label="Aumentar cantidad">+</button></div></div><p class="small text-muted mb-0" role="status" data-pos-option-status></p><button type="button" class="btn btn-bakery" data-pos-option-add disabled>Agregar al pedido</button></footer>';
    const select=dialog.querySelector('[data-pos-size]');if(select)select.value=sizes.find(size=>size.available===true)?.id||'';
    const current=()=>scope===erpScope()&&branch===activeBranchId&&actor===user()&&form.isConnected&&(allowed('delivery.manage')||allowed('delivery.waiter'))&&form.dataset.submitting!=='true';
    function selection(){
      const choices=Object.fromEntries([...dialog.querySelectorAll('[data-pos-group]')].map(group=>[group.dataset.posGroup,[...group.querySelectorAll('[data-pos-option]:checked')].map(input=>input.dataset.posOption).sort()]).filter(([,ids])=>ids.length).sort(([a],[b])=>a<b?-1:a>b?1:0));
      return {sizeId:select?select.value:null,choices,notes:dialog.querySelector('[data-pos-notes]')?.value.trim()||''};
    }
    function refresh(){
      const chosen=selection(),size=sizes.find(row=>row.id===chosen.sizeId);
      for(const groupEl of dialog.querySelectorAll('[data-pos-group]')){
        const group=groups.find(row=>row.id===groupEl.dataset.posGroup),max=group.kind==='flavors'&&size?Math.min(group.max,size.maxFlavors):group.max;
        const count=(chosen.choices[group.id]||[]).length;
        const range=group.min===0?'Opcional · hasta '+max:group.min===max?'Elegí '+max:'Elegí '+group.min+' a '+max;
        groupEl.querySelector('[data-pos-group-hint]').textContent=range+' · '+count+'/'+max;
        groupEl.dataset.invalid=String(count<group.min||count>max);
        for(const input of groupEl.querySelectorAll('[data-pos-option]')){
          const option=group.options.find(row=>row.id===input.dataset.posOption),extra=Number(size&&Object.hasOwn(option.bySize||{},size.id)?option.bySize[size.id]:option.extra);
          input.closest('label').querySelector('[data-pos-extra]').textContent=option.available!==true?'No disponible':extra>0?'+'+money(extra):'Incluido';
        }
      }
      const status=dialog.querySelector('[data-pos-option-status]'),price=dialog.querySelector('[data-pos-option-price]'),button=dialog.querySelector('[data-pos-option-add]');
      dialog.querySelector('[data-pos-option-qty]').textContent=String(quantity);
      dialog.querySelector('[data-pos-option-adjust="-1"]').disabled=quantity<=1;
      dialog.querySelector('[data-pos-option-adjust="1"]').disabled=quantity>=available;
      try{const quote=posSelectionQuote(p,spec,chosen);price.textContent=money(quote.unitPrice*quantity);status.textContent=available<1?'Sin stock disponible':'';button.disabled=!current()||quantity>available;}
      catch(error){price.textContent='—';status.textContent=error.message;button.disabled=true;}
    }
    dialog.addEventListener('input',refresh);dialog.addEventListener('change',event=>{
      if(event.target.matches('[data-pos-option]')&&event.target.checked){
        const groupEl=event.target.closest('[data-pos-group]'),group=groups.find(row=>row.id===groupEl.dataset.posGroup),size=sizes.find(row=>row.id===select?.value);
        const max=group.kind==='flavors'&&size?Math.min(group.max,size.maxFlavors):group.max;
        if(max===1)for(const input of groupEl.querySelectorAll('[data-pos-option]:checked'))if(input!==event.target)input.checked=false;
      }
      refresh();
    });
    dialog.querySelector('[data-pos-option-cancel]').addEventListener('click',closePosOptions);
    dialog.querySelectorAll('[data-pos-option-adjust]').forEach(btn=>btn.addEventListener('click',()=>{quantity=Math.max(1,Math.min(available,quantity+Number(btn.dataset.posOptionAdjust)));refresh();}));
    dialog.querySelector('[data-pos-option-add]').addEventListener('click',()=>{if(!current()){closePosOptions();return;}try{const chosen=selection(),quote=posSelectionQuote(p,spec,chosen);if(addPosLine(form,p,chosen,quote,quantity))closePosOptions();}catch(error){dialog.querySelector('[data-pos-option-status]').textContent=error.message;}});
    dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    document.body.appendChild(dialog);dialog.showModal();const observer=loadCartaImages(dialog,()=>current()&&dialog.open&&dialog.isConnected,dialog);dialog.addEventListener('close',()=>observer?.disconnect(),{once:true});refresh();
  }
  window.addEventListener('panaderia:logout',closePosOptions);
  window.addEventListener('panaderia:authenticated',closePosOptions);
  window.addEventListener('panaderia:pagenavigate',closePosOptions);
  window.addEventListener('panaderia:branch-changed',closePosOptions);
  function installQuickOrderStyles(){
    if($('#msQuickOrderStyles'))return;
    const style=document.createElement('style');style.id='msQuickOrderStyles';style.textContent=`
      [data-pos-form]{--pos-bg:var(--v1-bg,var(--bs-body-bg,#fff));--pos-ink:var(--v1-ink,var(--bs-body-color,#17203b));--pos-line:var(--v1-line,var(--bs-border-color,#d8d9e3));--pos-soft:var(--v1-soft,var(--bs-tertiary-bg,#f0edf8));--pos-accent:#5942af;color:var(--pos-ink);min-width:0}
      [data-pos-form] [hidden],#msPosOptionsDialog [hidden]{display:none!important}
      [data-pos-form] [data-pos-menu],[data-pos-form] [data-pos-review]{min-width:0;max-width:100%}
      [data-pos-form] .ms-pos-modes{display:flex;gap:6px;margin-bottom:10px}
      [data-pos-form] .ms-pos-modes button{flex:1;min-width:0;min-height:44px;padding:7px 3px;border-radius:9px!important;white-space:normal;font-size:13px}
      [data-pos-form] [data-pos-menu-customer]{margin:0 0 4px;min-width:0}
      [data-pos-form] [data-pos-menu-customer] label{display:block;margin:0}
      [data-pos-form] [data-pos-menu-customer] input{min-height:44px;font-size:16px;width:100%}
      [data-pos-form] [data-pos-account-hint]{display:block;margin:0 0 12px;line-height:1.4}
      [data-pos-form] .ms-pos-seat{display:flex;gap:7px;align-items:center;width:fit-content;max-width:100%;margin-bottom:10px;color:var(--pos-ink)}
      [data-pos-form] .ms-pos-seat select{min-height:42px;width:auto;max-width:100%;font-weight:650}
      [data-pos-form] .ms-pos-search{display:flex;align-items:center;gap:8px;margin-bottom:10px}
      [data-pos-form] .ms-pos-search input{min-width:0;min-height:44px;flex:1}
      body [data-pos-form][data-pos-step] .ms-pos-chips{display:flex!important;flex-wrap:nowrap!important;align-items:center;gap:6px;overflow-x:auto!important;overscroll-behavior-x:contain;scrollbar-width:thin;margin:0 0 10px;padding:2px 0 6px;width:100%;max-width:100%;min-width:0}
      body [data-pos-form][data-pos-step] .ms-pos-chips button{border:1px solid var(--pos-line);color:var(--pos-ink);background:var(--pos-soft);border-radius:999px!important;min-height:40px!important;padding:7px 12px!important;white-space:nowrap!important;overflow-wrap:normal!important;word-break:normal!important;flex:0 0 auto!important;width:max-content!important;min-width:max-content!important;max-width:none!important;font:inherit;font-size:13px;font-weight:650}
      body [data-pos-form][data-pos-step] .ms-pos-chips button[aria-pressed="true"]{background:var(--pos-accent);color:#fff;border-color:var(--pos-accent)}
      body [data-pos-form][data-pos-step] .ms-pos-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,145px),1fr))!important;gap:8px;max-height:none!important;overflow:visible!important}
      body [data-pos-form][data-pos-step] .ms-pos-grid .ms-pos-product{border:1px solid var(--pos-line)!important;background:var(--pos-bg)!important;color:var(--pos-ink)!important;border-radius:11px!important;padding:8px!important;min-height:95px!important;gap:4px;display:flex;flex-direction:column;align-items:stretch;white-space:normal;text-align:left;overflow:hidden;min-width:0}
      body [data-pos-form][data-pos-step] .ms-pos-grid .ms-pos-product:disabled{opacity:.55;filter:grayscale(1)}
      [data-pos-form] .ms-pos-photo,#msPosOptionsDialog .ms-pos-photo{position:relative;display:block;aspect-ratio:16/10;overflow:hidden;border-radius:7px;background:rgba(128,128,128,.12);width:100%;flex:none}
      [data-pos-form] .ms-pos-photo img,#msPosOptionsDialog .ms-pos-photo img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
      .ms-pos-photo>i{position:absolute;inset:0;display:grid;place-items:center;opacity:.35;font-size:22px;pointer-events:none}.ms-pos-photo:has(img:not([hidden]))>i{display:none}
      [data-pos-form] .ms-pos-product-name{font-weight:750;font-size:14px;line-height:1.25;overflow-wrap:anywhere}
      [data-pos-form] .ms-pos-description{font-size:11px;line-height:1.35;opacity:.8;display:-webkit-box!important;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;overflow-wrap:anywhere}
      [data-pos-form] .ms-pos-product-bottom{display:flex!important;align-items:center;justify-content:space-between;gap:4px;margin-top:auto;padding-top:3px}
      [data-pos-form] .ms-pos-product-bottom strong{font-size:13px;text-align:left;overflow-wrap:anywhere}
      [data-pos-form] .ms-pos-plus{display:grid;place-items:center;background:var(--pos-accent);color:white;border-radius:50%;width:28px;height:28px;flex:none;font-size:13px}
      [data-pos-form] .ms-pos-footer{position:sticky;bottom:0;z-index:4;padding:10px 0 max(4px,env(safe-area-inset-bottom));margin-top:10px;background:var(--pos-bg);border-top:1px solid var(--pos-line)}
      [data-pos-form] .ms-pos-main-action{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:49px!important;border-radius:10px!important;font-weight:750;background:var(--pos-accent);color:white;border-color:var(--pos-accent);white-space:normal}
      [data-pos-form] [data-pos-review-open]{justify-content:space-between}
      [data-pos-form] .ms-pos-review-heading{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px}
      [data-pos-form] .ms-pos-review-heading h4{font-weight:750;font-size:18px;margin:0;flex:1}
      [data-pos-form] .ms-pos-review-heading button{min-width:42px;min-height:42px}
      [data-pos-form] .ms-pos-mode-chip{font-size:12px;font-weight:700;padding:6px 10px;border-radius:999px;background:var(--pos-soft);color:var(--pos-ink)}
      [data-pos-form] [data-pos-cart-panel]{padding:0!important;border:0!important}
      body [data-pos-form][data-pos-step] .ms-pos-line{display:grid!important;grid-template-columns:minmax(0,1fr) auto!important;gap:8px;align-items:center}
      [data-pos-form] .ms-pos-line-summary{display:flex;align-items:center;gap:8px;min-width:0}
      [data-pos-form] .ms-pos-thumb{width:50px;height:50px;flex:none;border-radius:8px;object-fit:cover;background:var(--pos-soft)}
      [data-pos-form] .ms-pos-line-summary>div{min-width:0;overflow-wrap:anywhere}
      [data-pos-form] .ms-pos-line-detail{font-size:11px;opacity:.85;display:block}
      body [data-pos-form][data-pos-step] .ms-pos-line .ms-pos-quantity{display:grid!important;grid-template-columns:32px 42px 32px 32px!important;gap:2px;align-items:center}
      body [data-pos-form][data-pos-step] .ms-pos-step{min-width:32px!important;width:32px!important;min-height:42px!important;padding:4px!important;border-radius:6px!important}
      [data-pos-form] .ms-pos-line input[name=quantity]{min-height:42px;text-align:center;width:42px!important;padding:3px!important}
      [data-pos-form] .ms-pos-more-products{margin-top:12px;min-height:44px;background:var(--pos-soft);color:var(--pos-ink);font-weight:700;border-radius:9px!important}
      [data-pos-form] .ms-pos-more{padding:10px;border:1px solid var(--pos-line);border-radius:9px}
      [data-pos-form] .ms-pos-more summary{cursor:pointer;font-weight:650;min-height:28px}
      [data-pos-form] .ms-pos-grand-total,[data-pos-form] .ms-pos-subtotal{display:flex;justify-content:space-between;align-items:center;gap:8px}
      [data-pos-form] .ms-pos-grand-total{font-size:18px;font-weight:750;background:var(--pos-soft);border-radius:9px;padding:10px;margin-bottom:8px}
      [data-pos-form] .ms-pos-grand-total small{font-weight:500;font-size:12px}
      [data-pos-form] .ms-pos-subtotal{font-size:12px;padding:4px 2px}
      #msPosOptionsDialog{--po-bg:var(--v1-bg,var(--bs-body-bg,#fff));--po-ink:var(--v1-ink,var(--bs-body-color,#17203b));--po-line:var(--v1-line,var(--bs-border-color,#d8d9e3));--po-soft:var(--v1-soft,var(--bs-tertiary-bg,#f0edf8));background:var(--po-bg);color:var(--po-ink);border:1px solid var(--po-line);border-radius:15px!important;overscroll-behavior:contain}
      #msPosOptionsDialog[open]{display:flex;flex-direction:column;min-width:0}
      #msPosOptionsDialog::backdrop{background:rgba(12,14,31,.62)}
      #msPosOptionsDialog .ms-pos-options-heading{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 18px;border-bottom:1px solid var(--po-line)}
      #msPosOptionsDialog .ms-pos-options-heading>div{min-width:0}
      #msPosOptionsDialog .ms-pos-options-heading small{font-size:11px;color:var(--po-ink);opacity:.75}
      #msPosOptionsDialog .ms-pos-options-heading h3{font-size:clamp(18px,3.3vw,24px);line-height:1.25;margin:2px 0 0;overflow-wrap:anywhere}
      #msPosOptionsDialog .ms-pos-options-heading button{flex:none!important;width:42px;height:42px;min-width:42px;min-height:42px;padding:0;font-size:26px;line-height:1}
      #msPosOptionsDialog .ms-pos-options-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:14px 18px;display:grid;gap:14px;align-content:start}
      #msPosOptionsDialog .ms-pos-options-preview{min-width:0;display:grid;gap:8px;align-content:start}
      #msPosOptionsDialog .ms-pos-options-preview p{font-size:13px;line-height:1.4;margin:0;overflow-wrap:anywhere}
      #msPosOptionsDialog .ms-pos-photo{aspect-ratio:4/3;border-radius:12px;margin:0}
      #msPosOptionsDialog .ms-pos-options-fields{min-width:0;display:grid;gap:14px;align-content:start}
      #msPosOptionsDialog :is(.ms-pos-size-label,.ms-pos-notes-label){display:grid;gap:6px;font-size:13px;font-weight:650}
      #msPosOptionsDialog .ms-pos-size-label select{min-height:44px;border-radius:9px;font-size:14px}
      #msPosOptionsDialog .ms-pos-notes-label textarea{min-height:56px;resize:vertical;font-size:14px}
      #msPosOptionsDialog .ms-pos-option-group{min-width:0;width:100%;padding:0 0 12px;border:0;border-bottom:1px solid var(--po-line);margin:0}
      #msPosOptionsDialog .ms-pos-option-group legend{font-size:15px;font-weight:700;width:auto;margin:0 0 4px;line-height:1.3;float:none;padding:0}
      #msPosOptionsDialog [data-pos-group-hint]{display:block;font-size:11px;color:var(--po-ink);opacity:.75;margin:0 0 5px}
      #msPosOptionsDialog .ms-pos-option-list{display:grid;gap:5px}
      #msPosOptionsDialog [data-pos-option-status]:empty{display:none!important}
      #msPosOptionsDialog .ms-pos-option-row{display:flex;align-items:center;gap:7px;padding:8px 9px;min-height:44px;border:1px solid var(--po-line);border-radius:9px;cursor:pointer;font-size:13px;line-height:1.35;min-width:0}
      #msPosOptionsDialog .ms-pos-option-row:has(input:checked){background:var(--po-soft);border-color:#8068d6;box-shadow:inset 0 0 0 1px #8068d6}
      #msPosOptionsDialog .ms-pos-option-row:has(input:disabled){opacity:.55;cursor:not-allowed}
      #msPosOptionsDialog .ms-pos-option-row:focus-within{outline:2px solid #8068d6;outline-offset:1px}
      #msPosOptionsDialog .ms-pos-option-row>span{min-width:0;overflow-wrap:anywhere}
      #msPosOptionsDialog .ms-pos-option-row [data-pos-extra]{margin-left:auto;text-align:right;font-size:11px;font-weight:650;flex-shrink:0}
      #msPosOptionsDialog .ms-pos-option-row input{width:19px;height:19px;accent-color:#5942af;flex:none;margin:0}
      #msPosOptionsDialog .ms-pos-options-footer{flex:none;background:var(--po-bg);border-top:1px solid var(--po-line);display:grid;grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"total qty" "status status" "add add";align-items:center;gap:7px 10px;padding:10px 18px max(10px,env(safe-area-inset-bottom))}
      #msPosOptionsDialog .ms-pos-options-total{grid-area:total;min-width:0;display:grid;gap:2px}
      #msPosOptionsDialog .ms-pos-options-total small{font-size:11px}
      #msPosOptionsDialog [data-pos-option-price]{font-size:clamp(19px,4vw,24px);font-weight:750;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
      #msPosOptionsDialog .ms-pos-options-qty{grid-area:qty;display:flex;align-items:center;gap:6px}
      #msPosOptionsDialog .ms-pos-options-qty>span{font-size:11px}
      #msPosOptionsDialog .ms-pos-options-qty button{flex:none!important;width:40px;height:42px;min-height:42px;min-width:40px;padding:0}
      #msPosOptionsDialog .ms-pos-options-qty output{min-width:22px;text-align:center;font-weight:700}
      #msPosOptionsDialog [data-pos-option-status]{grid-area:status;font-size:11px;line-height:1.35;color:var(--po-ink)!important}
      #msPosOptionsDialog [data-pos-option-add]{grid-area:add;background:#5942af;color:#fff;border-color:#5942af;min-height:46px;border-radius:9px;font-weight:750;width:100%}
      #msPosOptionsDialog [data-pos-option-add]:disabled{opacity:.6}
      @media(min-width:761px){#msPosOptionsDialog .ms-pos-options-body[data-has-preview]{grid-template-columns:minmax(180px,.36fr) minmax(0,.64fr);gap:20px}#msPosOptionsDialog .ms-pos-options-preview{position:sticky;top:0}#msPosOptionsDialog .ms-pos-options-footer{grid-template-columns:minmax(140px,1fr) auto minmax(160px,.75fr);grid-template-areas:"total qty add" "status status add"}}
      @media(max-width:600px){body [data-pos-form][data-pos-step] .ms-pos-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}body [data-pos-form][data-pos-step] .ms-pos-line{grid-template-columns:minmax(0,1fr)!important}.ms-pos-line .ms-pos-quantity{justify-content:start!important}#msPosOptionsDialog[open]{width:100vw!important;max-width:100vw!important;height:100dvh!important;max-height:100dvh!important;margin:0!important;border:0!important;border-radius:0!important}#msPosOptionsDialog .ms-pos-options-heading{padding:10px 13px}#msPosOptionsDialog .ms-pos-options-body{padding:10px 13px;gap:10px}#msPosOptionsDialog .ms-pos-options-preview:has(.ms-pos-photo){grid-template-columns:88px minmax(0,1fr);align-items:center}#msPosOptionsDialog .ms-pos-photo{aspect-ratio:1}#msPosOptionsDialog .ms-pos-options-footer{padding:10px 13px max(10px,env(safe-area-inset-bottom))}#msPosOptionsDialog .ms-pos-options-qty>span{display:none}}
    `;document.head.appendChild(style);
  }
  function syncNamedAccount(form){
    const field=form.elements.gastroAccountId;if(!field)return;
    const local=form.elements.fulfillment.value==='local',name=form.elements.recipientName,table=form.elements.roomTable,method=form.elements.paymentMethod;
    if(!local)field.value='';
    field.disabled=!local;form.querySelector('[data-gastro-selector]').hidden=!local;
    const selected=local&&!!field.value,existing=selected&&field.value!=='new';
    if(table){
      const previous=form.dataset.gastroSelected||'';
      if(existing)table.value=field.selectedOptions[0]?.dataset.table||'';
      else if(previous&&previous!=='new'&&previous!==field.value)table.value='';
      table.disabled=!local||existing;table.required=local&&!selected&&form.dataset.gastroWaiter==='true';
      form.querySelector('[data-seat-label]').hidden=!local;
    }
    if(method){method.disabled=selected||form.dataset.gastroWaiter==='true';if(selected)method.value='';method.closest('label').hidden=method.disabled;}
    const previous=form.dataset.gastroSelected||'';
    if(existing)name.value=field.selectedOptions[0]?.dataset.name||'';
    else if(previous&&previous!=='new'&&previous!==field.value)name.value='';
    name.readOnly=existing;name.required=selected||!local;name.maxLength=selected?90:120;
    const menu=form.querySelector('[data-pos-menu-customer]'),review=form.querySelector('[data-pos-review-customer]'),customer=form.querySelector('[data-pos-customer-field]'),early=selected&&form.dataset.posStep==='menu';
    // One input, moved between steps: preserve its value, validity and focus.
    if(menu&&review&&customer){
      const destination=early?menu:review;
      if(customer.parentElement!==destination)destination.appendChild(customer);
      menu.hidden=!early;
    }
    const hint=form.querySelector('[data-pos-account-hint]');if(hint)hint.hidden=!early||existing;
    name.placeholder=selected?'Nombre del cliente':'Consumidor final';
    form.querySelector('[data-pos-customer-label]').textContent=selected&&!existing?'Nombre de la cuenta':name.required?'Nombre del cliente':'Nombre (opcional)';
    form.dataset.gastroSelected=field.value;
  }
  function showPosStep(form,step){
    if(!form||!['menu','review'].includes(step)||form.dataset.submitting==='true')return;
    syncNamedAccount(form);
    const table=form.elements.roomTable;
    if(step==='review'&&(!form.querySelector('.erp-delivery-item')||table&&!table.disabled&&!table.reportValidity()))return;
    const review=step==='review',mode=form.elements.fulfillment.value;
    if(form.dataset.posStep===step)return;
    const label=form.elements.gastroAccountId?.value?'Cuenta abierta'+(table?.value?' · Mesa '+table.value:''):mode==='local'&&table?.value?'Mesa '+String(table.value).padStart(2,'0'):({local:'En el local',pickup:'Retiro',delivery:'Delivery'}[mode]||'Pedido');
    form.dataset.posStep=step;
    form.querySelector('[data-pos-menu]').hidden=review;form.querySelector('[data-pos-menu-footer]').hidden=review;
    form.querySelector('[data-pos-review]').hidden=!review;form.querySelector('[data-pos-review-footer]').hidden=!review;
    form.querySelector('[data-pos-order-mode]').textContent=label;
    if(form.elements.recipientName){form.elements.recipientName.required=mode!=='local'||!!form.elements.gastroAccountId?.value;form.querySelector('[data-pos-customer-label]').textContent=form.elements.recipientName.required?'Nombre del cliente':'Nombre (opcional)';}
    updateQuickOrder(form);
    form.scrollIntoView?.({block:'start',behavior:'auto'});
  }
  // Gastronomic POS: the same validated delivery payload is assembled from a short, touch-friendly cart.
  function renderQuickOrder(data){
    const waiterWorkspace=arguments[1]===true,room=data.room,waiter=!!room?.waiter;
    const accountField=room?.gastroAccountsEnabled===true?'<label class="form-label w-100 mt-2" data-gastro-selector>Cuenta<select name="gastroAccountId" class="form-select"><option value="">'+(waiter?'Elegí mesa o cuenta':'Pedido normal')+'</option><option value="new">Abrir cuenta a nombre</option>'+((room.gastroAccounts||[]).filter(a=>a.status==='open').map(a=>'<option value="'+esc(a.id)+'" data-name="'+esc(a.name)+'" data-table="'+esc(a.table??'')+'">'+esc(a.name)+(a.table?' · Mesa '+esc(a.table):'')+' · '+esc(String(a.id).slice(0,8))+' · '+money(a.total)+'</option>').join(''))+'</select></label>':'';
    const tableField=room?.tables_count?'<label class="ms-pos-seat" data-seat-label><i class="bi bi-grid" aria-hidden="true"></i><select class="form-select" aria-label="Mesa" name="roomTable" '+(waiter?'required':'')+'><option value="">'+(waiter?'Elegí una mesa':'Sin mesa')+'</option>'+Array.from({length:room.tables_count},(_,i)=>'<option value="'+(i+1)+'">Mesa '+String(i+1).padStart(2,'0')+'</option>').join('')+'</select></label>':'';
    if(data.posMenuReady!==true)return '<article class="panel settings-card mb-3 ms-pos-unavailable"><h3>Nuevo pedido manual</h3><p class="alert alert-warning mb-0" role="status">'+esc(data.posMenuNotice||'No se pudo verificar la carta. Actualizá la pantalla para registrar pedidos.')+'</p></article>';
    const products=(data.products||[]).filter(p=>p.active!==false),deliveryOff=data.deliveryEnabled===false;
    const categories=[...new Set(products.map(p=>String(p.category||'Sin categoría')))].sort((a,b)=>a.localeCompare(b,'es'));
    const modes=waiter?[['local','En el local','grid']]:[['local',room?.tables_count?'Mesa':'En el local','grid'],['pickup','Retiro','bag'],...(!deliveryOff?[['delivery','Delivery','bicycle']]:[])];
    const categoryButtons=[['','Todos'],...categories.map(c=>[c,c])].map(([value,label])=>'<button type="button" data-pos-category-chip="'+esc(value)+'" aria-pressed="'+String(!value)+'">'+esc(label)+'</button>').join('');
    const cards=products.map(p=>{
      const stock=Number(p.stock||0),spec=posMenuSpec(data,p.id),sizes=(spec?.sizes||[]).filter(size=>size.available===true),available=(p.stock_mode==='unlimited'||stock>0)&&(!spec?.sizes?.length||sizes.length>0);
      const price=sizes.length?'Desde '+money(Math.min(...sizes.map(size=>Number(size.price)))):money(p.sale_price||0);
      const detail=data.posMenuDetails?.find(d=>String(d.id)===String(p.id)),options=posHasOptions(spec);
      return '<button type="button" class="ms-pos-product btn btn-outline-secondary" data-pos-product="'+esc(p.id)+'" data-name="'+esc(p.name)+'" data-category="'+esc(p.category||'Sin categoría')+'" aria-label="'+esc(p.name+' · '+price+' · '+(!available?'No disponible':options?'Elegir opciones':'Agregar'))+'" '+(!available?'disabled':'')+'>'+(detail?.hasImage?'<span class="ms-pos-photo"><img data-carta-asset="'+esc(p.id)+'" width="480" height="360" alt="" decoding="async" hidden><i class="bi bi-image" aria-hidden="true"></i></span>':'')+'<span class="ms-pos-product-name">'+esc(p.name)+'</span>'+'<span class="ms-pos-product-bottom"><strong>'+price+'</strong>'+(!available?'<small>No disponible</small>':'<span class="ms-pos-plus" aria-hidden="true"><i class="bi bi-'+(options?'sliders':'plus-lg')+'"></i></span>')+'</span></button>';
    }).join('');
    const customer='<label class="form-label w-100" data-pos-customer-field><span data-pos-customer-label>Nombre (opcional)</span><input class="form-control" name="recipientName" minlength="2" maxlength="120" placeholder="Consumidor final" autocomplete="off"></label>';
    const delivery='<div data-pos-delivery-fields hidden><label class="form-label w-100">Teléfono<input class="form-control" name="phone" type="tel" maxlength="60" disabled></label><label class="form-label w-100">Dirección de entrega<input class="form-control" name="address" maxlength="250" disabled></label><details class="ms-pos-more mb-2"><summary>Ubicación GPS</summary><div class="row g-2 mt-1"><div class="col-6"><label class="form-label w-100">Latitud<input class="form-control" type="number" step="any" name="deliveryLatitude" disabled></label></div><div class="col-6"><label class="form-label w-100">Longitud<input class="form-control" type="number" step="any" name="deliveryLongitude" disabled></label></div></div></details><label class="form-label w-100">Costo de delivery (Gs.)<input class="form-control" type="number" name="deliveryFee" min="0" step="1" value="0" disabled readonly></label><small class="text-muted" data-pos-delivery-quote role="status">Agregá productos para calcular el envío.</small>'+(allowed('delivery.price_override')&&!waiter?'<label class="d-flex gap-2 align-items-center mt-2"><input class="form-check-input" type="checkbox" name="deliveryFeeOverride" value="true" disabled>Ajustar costo manualmente</label>':'')+'</div>';
    const extras='<details class="ms-pos-more mt-3"><summary><i class="bi bi-chat-left-text" aria-hidden="true"></i> '+(waiter?'Observaciones':'Pago y observaciones')+'</summary><div class="mt-2"><label '+(waiter?'hidden':'')+' class="form-label w-100">Método de pago<select class="form-select" name="paymentMethod" '+(waiter?'disabled':'')+'><option value="">A definir</option><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option><option value="Tarjeta">Tarjeta</option><option value="QR">QR</option></select></label><label class="form-label w-100">Observaciones<input class="form-control" name="notes" maxlength="1000" placeholder="Ej. Sin cebolla"></label>'+(allowed('delivery.discount')&&!waiter?'<label class="form-label w-100">Descuento (Gs.)<input class="form-control" type="number" min="0" step="1" name="discount" value="0"></label>':'')+'</div></details>';
    return '<article class="ms-pos-panel mb-3"><details data-pos-panel '+(waiterWorkspace?'open':'')+'><summary class="ms-pos-primary"><span class="ms-pos-primary-icon"><i class="bi bi-plus-lg" aria-hidden="true"></i></span><span><strong>Nuevo pedido</strong></span><i class="bi bi-chevron-down ms-pos-chevron" aria-hidden="true"></i></summary><form data-erp-form="delivery" data-pos-form data-gastro-waiter="'+String(waiter)+'" data-pos-step="menu" class="mt-3"><input type="hidden" name="idempotencyKey" value="'+newIdempotencyKey()+'"><input type="hidden" name="branchId" value="'+esc(activeBranchId)+'"><input type="hidden" name="customerId" value=""><input type="hidden" name="fulfillment" value="local"><fieldset data-pos-fields class="border-0 p-0 m-0" style="min-width:0"><section data-pos-menu><div class="ms-pos-modes" role="group" aria-label="Modalidad del pedido">'+modes.map(([key,label,icon])=>'<button type="button" class="btn '+(key==='local'?'btn-bakery':'btn-outline-secondary')+'" data-pos-mode="'+key+'" aria-pressed="'+String(key==='local')+'"><i class="bi bi-'+icon+'" aria-hidden="true"></i> '+label+'</button>').join('')+'</div>'+accountField+'<div data-pos-menu-customer hidden></div><small class="text-muted" data-pos-account-hint hidden>La cuenta se crea al guardar el primer pedido.</small>'+tableField+orderScannerPanel(data)+'<div class="ms-pos-search"><i class="bi bi-search" aria-hidden="true"></i><input class="form-control" type="search" data-pos-search placeholder="Buscar producto" aria-label="Buscar productos"></div><select class="form-select" data-pos-category aria-label="Categoría" hidden><option value="">Todos</option>'+categories.map(c=>'<option value="'+esc(c)+'">'+esc(c)+'</option>').join('')+'</select><div class="ms-pos-chips" role="group" aria-label="Categorías">'+categoryButtons+'</div><div class="ms-pos-grid" data-pos-products>'+cards+'</div><p class="small text-muted mt-2" data-pos-empty '+(products.length?'hidden':'')+'>No hay productos que coincidan.</p></section><section data-pos-review hidden><div class="ms-pos-review-heading"><button type="button" class="btn btn-outline-secondary" data-pos-back aria-label="Volver a los productos"><i class="bi bi-arrow-left" aria-hidden="true"></i></button><h4>Revisar pedido</h4><span data-pos-order-mode class="ms-pos-mode-chip"></span></div><section data-pos-cart-panel><p class="small text-muted" data-pos-cart-empty>Agregá productos.</p><div data-pos-cart></div><button type="button" class="btn ms-pos-more-products w-100" data-pos-back><i class="bi bi-plus-lg" aria-hidden="true"></i> Agregar producto</button><div class="mt-3"><div data-pos-review-customer>'+customer+'</div>'+delivery+'</div>'+extras+'</section></section><div data-pos-menu-footer class="ms-pos-footer"><button type="button" class="btn btn-bakery ms-pos-main-action" data-pos-review-open disabled><span><i class="bi bi-bag" aria-hidden="true"></i> <span data-pos-show-cart-label>Ver pedido</span> · <span data-waiter-cart-count>0</span></span><strong data-waiter-cart-total>Gs. 0</strong></button></div><div data-pos-review-footer class="ms-pos-footer" hidden><div class="ms-pos-subtotal" data-pos-breakdown hidden><span>Subtotal</span><strong data-pos-subtotal>Gs. 0</strong></div><div class="ms-pos-subtotal" data-pos-fee-row hidden><span>Delivery</span><strong data-pos-fee-total>Gs. 0</strong></div><div class="ms-pos-subtotal" data-pos-discount-row hidden><span>Descuento</span><strong data-pos-discount-total>Gs. 0</strong></div><div class="ms-pos-grand-total"><span>Total <small data-pos-count>· 0</small></span><strong data-pos-total>Gs. 0</strong></div><p class="ms-pos-route" data-pos-route hidden></p><button class="btn btn-bakery ms-pos-main-action" type="submit" data-pos-submit disabled><i class="bi bi-send" aria-hidden="true"></i> <span data-pos-submit-label>'+(data.kitchen?.enabled===true||waiter?'Enviar a cocina':'Registrar pedido')+'</span></button></div></fieldset></form></details></article>';
  }
  function filterQuickOrder(form){
    const q=String(form.querySelector('[data-pos-search]')?.value||'').toLocaleLowerCase('es').trim(),category=form.querySelector('[data-pos-category]')?.value||'';
    let n=0;form.querySelectorAll('[data-pos-product]').forEach(el=>{el.hidden=!!(category&&el.dataset.category!==category||q&&!(el.dataset.name+' '+el.dataset.category).toLocaleLowerCase('es').includes(q));if(!el.hidden)n++;});
    form.querySelector('[data-pos-empty]').hidden=n>0;
    form.querySelectorAll('[data-pos-category-chip]').forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.posCategoryChip===category)));
  }
  function updateQuickOrder(form){
    syncNamedAccount(form);
    const lines=[...form.querySelectorAll('.erp-delivery-item')];
    const quantity=lines.reduce((n,row)=>n+(Number(row.querySelector('[name="quantity"]').value)||0),0);
    const subtotal=lines.reduce((n,row)=>n+(Number(row.querySelector('[name="quantity"]').value)||0)*(Number(row.querySelector('[name="unitPrice"]').value)||0),0);
    const fee=Number(form.elements.deliveryFee.disabled?0:form.elements.deliveryFee.value)||0,discount=Number(form.elements.discount?.value)||0;
    const delivery=form.elements.fulfillment.value==='delivery';
    const override=form.querySelector('[name="deliveryFeeOverride"]');
    const manualReady=override?.checked===true&&form.dataset.deliveryQuoteState==='manual'&&Number.isSafeInteger(Number(form.elements.deliveryFee.value))&&Number(form.elements.deliveryFee.value)>=0;
    const quoteReady=!delivery||form.dataset.deliveryQuoteState==='quoted'||manualReady;
    form.querySelector('[data-pos-count]').textContent='· '+quantity;
    form.querySelector('[data-pos-subtotal]').textContent=money(subtotal);
    form.querySelector('[data-pos-total]').textContent=money(Math.max(0,subtotal+fee-discount));
    form.querySelector('[data-pos-cart-empty]').hidden=lines.length>0;
    const cartCount=form.querySelector('[data-waiter-cart-count]'),cartTotal=form.querySelector('[data-waiter-cart-total]');if(cartCount)cartCount.textContent=String(quantity);if(cartTotal)cartTotal.textContent=money(Math.max(0,subtotal+fee-discount));
    const table=form.elements.roomTable,account=form.elements.gastroAccountId?.value,tableReady=!!account||(!table||table.disabled||!table.required||!!table.value)&&!(form.dataset.gastroWaiter==='true'&&!table);
    form.querySelector('[data-pos-submit]').disabled=!lines.length||!syncPosStock(form)||!Number.isFinite(discount)||discount<0||discount>subtotal+fee||!quoteReady||!tableReady||!!account&&(subtotal-discount<=0||form.elements.recipientName.value.trim().length<2);
    form.querySelector('[data-pos-review-open]').disabled=!lines.length;
    form.querySelector('[data-pos-breakdown]').hidden=!delivery&&!discount;
    form.querySelector('[data-pos-fee-row]').hidden=!delivery;form.querySelector('[data-pos-fee-total]').textContent=money(fee);
    form.querySelector('[data-pos-discount-row]').hidden=!(discount>0);form.querySelector('[data-pos-discount-total]').textContent='− '+money(discount);
    const products=cache.delivery?.products||[],needsKitchen=lines.some(row=>products.find(p=>String(p.id)===String(row.dataset.productId))?.requires_kitchen!==false);
    const kitchen=(cache.delivery?.kitchen?.enabled===true||cache.delivery?.room?.waiter===true)&&needsKitchen;
    form.querySelector('[data-pos-submit-label]').textContent=!delivery&&kitchen?'Enviar a cocina':'Registrar pedido';
    const icon=form.querySelector('[data-pos-submit] i');if(icon)icon.className='bi bi-'+(!delivery&&kitchen?'send':'check2-circle');
    const route=form.querySelector('[data-pos-route]');if(route){route.hidden=!lines.length;route.textContent=delivery?'':kitchen?'Preparación en cocina':'Sin envío a cocina';route.hidden=delivery||!lines.length;}

    for(const row of lines){row.querySelector('[data-pos-line-total]').textContent=money(Number(row.querySelector('[name="quantity"]').value)*Number(row.querySelector('[name="unitPrice"]').value));}
    refreshOrderScanSheet(form);
  }
  function quickOrderAction(event){
    const control=event.target.closest('[data-pos-mode],[data-pos-product],[data-pos-adjust],[data-pos-remove],[data-pos-review-open],[data-pos-back],[data-pos-category-chip]'),form=control?.closest('[data-pos-form]');
    if(!form||(!allowed('delivery.manage')&&!allowed('delivery.waiter'))||control.disabled||form.dataset.submitting==='true')return;
    if(control.hasAttribute('data-pos-review-open')){showPosStep(form,'review');return;}
    if(control.hasAttribute('data-pos-back')){showPosStep(form,'menu');return;}
    if(control.hasAttribute('data-pos-category-chip')){form.querySelector('[data-pos-category]').value=control.dataset.posCategoryChip;filterQuickOrder(form);return;}
    form.dataset.posDirty='true';
    if(control.hasAttribute('data-pos-mode')){
      const mode=control.dataset.posMode;if(form.elements.fulfillment.value===mode)return;form.elements.fulfillment.value=mode;delete form.dataset.deliveryQuoteSignature;
      if(form.elements.roomTable){
        form.elements.roomTable.disabled=mode!=='local';
        form.querySelector('[data-seat-label]').hidden=mode!=='local';
        form.elements.recipientName.required=mode!=='local';
      }
      form.querySelectorAll('[data-pos-mode]').forEach(el=>{const on=el===control;el.classList.toggle('btn-bakery',on);el.classList.toggle('btn-outline-secondary',!on);el.setAttribute('aria-pressed',String(on));});
      form.elements.recipientName.required=mode!=='local';
      form.querySelector('[data-pos-customer-label]').textContent=mode==='local'?'Nombre (opcional)':'Nombre del cliente';
      const delivery=mode==='delivery';form.querySelector('[data-pos-delivery-fields]').hidden=!delivery;
      form.dataset.deliveryQuoteRequest=String((Number(form.dataset.deliveryQuoteRequest)||0)+1);
      for(const name of ['phone','address','deliveryFee','deliveryLatitude','deliveryLongitude'])form.elements[name].disabled=!delivery;
      const override=form.querySelector('[name="deliveryFeeOverride"]');if(override){override.disabled=!delivery;override.checked=false;}
      form.elements.address.required=delivery;if(!delivery){form.elements.address.value='';form.elements.phone.value='';form.elements.deliveryFee.value='0';form.elements.deliveryLatitude.value='';form.elements.deliveryLongitude.value='';}
      form.dataset.deliveryQuoteState=delivery?'pending':'pickup';if(delivery)schedulePosDeliveryQuote(form);
    }else if(control.hasAttribute('data-pos-product')){
      const p=(cache.delivery?.products||[]).find(x=>String(x.id)===control.dataset.posProduct);if(!p)return;
      if(cache.delivery?.posMenuReady!==true||!cache.delivery.posMenuDetails.some(detail=>String(detail.id)===String(p.id))){window.alert('Actualizá la carta antes de agregar este producto.');return;}
      const spec=posMenuSpec(cache.delivery,p.id);
      if(posHasOptions(spec)){openPosOptions(form,p,spec);return;}
      addPosLine(form,p,null,{description:String(p.name),unitPrice:Number(p.sale_price||0)});return;
    }else{
      const row=control.closest('.erp-delivery-item');if(!row)return;
      if(control.hasAttribute('data-pos-remove'))row.remove();
      else{const input=row.querySelector('[name="quantity"]'),n=Number(input.value)+Number(control.dataset.posAdjust);if(n<=0)row.remove();else input.value=Math.min(Number(input.max),n);}
    }
    updateQuickOrder(form);
    if(form.elements.fulfillment.value==='delivery')schedulePosDeliveryQuote(form);
  }
  async function refreshPosDeliveryQuote(form){
    if(form.elements.fulfillment.value!=='delivery')return;
    const requestId=(Number(form.dataset.deliveryQuoteRequest)||0)+1;
    form.dataset.deliveryQuoteRequest=String(requestId);
    const isCurrent=()=>form.isConnected&&form.elements.fulfillment.value==='delivery'&&Number(form.dataset.deliveryQuoteRequest)===requestId;
    const status=form.querySelector('[data-pos-delivery-quote]'),fee=form.elements.deliveryFee;
    const lines=[...form.querySelectorAll('.erp-delivery-item')],subtotal=lines.reduce((n,row)=>n+(Number(row.querySelector('[name="quantity"]').value)||0)*(Number(row.querySelector('[name="unitPrice"]').value)||0),0);
    const lat=form.elements.deliveryLatitude.value.trim(),lon=form.elements.deliveryLongitude.value.trim();
    form.dataset.deliveryQuoteState='pending';fee.readOnly=true;
    if(form.querySelector('[name="deliveryFeeOverride"]')?.checked){fee.readOnly=false;form.dataset.deliveryQuoteState='manual';status.textContent='Ajuste manual autorizado; se registrará en el historial.';updateQuickOrder(form);return;}
    fee.value='0';
    if(!lines.length){status.textContent='Agregá productos para calcular el envío.';updateQuickOrder(form);return;}
    if((lat&&!lon)||(!lat&&lon)){status.textContent='Ingresá latitud y longitud completas.';updateQuickOrder(form);return;}
    const query=new URLSearchParams({module:'delivery',deliveryQuote:'1',fulfillment:'delivery',subtotal:String(Math.round(subtotal))});
    if(lat&&lon){query.set('latitude',lat);query.set('longitude',lon);}
    status.textContent='Calculando envío…';
    try{
      const result=await window.PanaderiaAuth.api('/api/business/erp?'+query.toString(),{method:'GET'});
      if(!isCurrent())return;
      const quote=result.quote||{};
      if(quote.state==='quoted'){fee.value=String(quote.fee);form.dataset.deliveryQuoteState='quoted';status.textContent='Envío automático: '+money(quote.fee);}
      else{form.dataset.deliveryQuoteState=quote.state||'invalid';status.textContent=result.message||'No se pudo calcular el envío.';}
    }catch(error){if(!isCurrent())return;form.dataset.deliveryQuoteState='error';status.textContent=error.message||'No se pudo calcular el envío.';}
    updateQuickOrder(form);
  }
  function schedulePosDeliveryQuote(form){
    if(form.elements.fulfillment.value!=='delivery')return;
    const subtotal=[...form.querySelectorAll('.erp-delivery-item')].reduce((n,row)=>n+(Number(row.querySelector('[name="quantity"]').value)||0)*(Number(row.querySelector('[name="unitPrice"]').value)||0),0);
    const override=form.querySelector('[name="deliveryFeeOverride"]')?.checked===true;
    const signature=JSON.stringify([subtotal,form.elements.deliveryLatitude.value.trim(),form.elements.deliveryLongitude.value.trim(),override]);
    // Native number inputs emit input while typing and change again on blur.
    // An unchanged quote must not disable the submit button under the user's click.
    if(form.dataset.deliveryQuoteSignature===signature&&['pending','quoted','manual'].includes(form.dataset.deliveryQuoteState))return;
    form.dataset.deliveryQuoteSignature=signature;
    if(form.msQuoteTimer)clearTimeout(form.msQuoteTimer);
    form.dataset.deliveryQuoteRequest=String((Number(form.dataset.deliveryQuoteRequest)||0)+1);
    form.dataset.deliveryQuoteState='pending';
    if(!override)form.elements.deliveryFee.value='0';
    form.elements.deliveryFee.readOnly=true;
    updateQuickOrder(form);
    form.msQuoteTimer=setTimeout(()=>void refreshPosDeliveryQuote(form),250);
  }
  function quickOrderInput(event){
    const form=event.target.closest?.('[data-pos-form]');if(!form||form.dataset.submitting==='true')return;
    if(event.target.matches('[data-pos-search],[data-pos-category]')){filterQuickOrder(form);return;}
    form.dataset.posDirty='true';
    if(event.target.name==='gastroAccountId'){syncNamedAccount(form);updateQuickOrder(form);return;}
    if(event.target.name==='roomTable'){
      form.elements.recipientName.required=form.elements.fulfillment.value!=='local'||!!form.elements.gastroAccountId?.value;
      form.querySelector('[data-pos-customer-label]').textContent=form.elements.recipientName.required?'Nombre del cliente':'Nombre (opcional)';
      updateQuickOrder(form);return;
    }
    if(event.target.matches('[name="quantity"],[name="deliveryFee"],[name="discount"],[name="address"],[name="deliveryLatitude"],[name="deliveryLongitude"],[name="deliveryFeeOverride"],[name="recipientName"],[name="phone"],[name="notes"],[name="paymentMethod"]')){
      updateQuickOrder(form);
      if(form.elements.fulfillment.value==='delivery'&&['quantity','deliveryLatitude','deliveryLongitude','deliveryFeeOverride'].includes(event.target.name))schedulePosDeliveryQuote(form);
    }
  }
  document.addEventListener('click',quickOrderAction);
  document.addEventListener('input',quickOrderInput);
  document.addEventListener('change',quickOrderInput);
  document.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target.matches?.('[data-pos-form] [data-pos-search]'))event.preventDefault();});
  function orderTicketButton(id){
    return '<button type="button" class="btn btn-sm btn-outline-bakery mt-2" data-print-order="'+esc(id)+'"><i class="bi bi-printer" aria-hidden="true"></i> Imprimir pedido</button>';
  }
  function orderTicketData(order,businessName){
    const stateLabels={pending:'Pendiente',confirmed:'Confirmado',preparing:'En preparación',ready:'Listo',out_for_delivery:'En camino',delivered:'Entregado',cancelled:'Cancelado'};
    const date=new Date(order.created_at);
    const collected=order.catalog_paid===true&&order.catalog_reversed!==true;
    return {businessName:String(businessName||'MATTSYSTEM'),branch:String(order.branch_name||''),number:String(order.daily_order_number||order.order_number||'Pedido'),date:Number.isNaN(date.getTime())?'':date.toLocaleString('es-PY',{timeZone:'America/Asuncion'}),client:String(order.recipient_name||'Cliente ocasional'),fulfillment:fulfillmentLabel(order.address),state:stateLabels[order.status]||String(order.status||''),paid:collected,reversed:order.catalog_reversed===true,method:collected?String(orderPaymentMethod(order)||''):'',items:(Array.isArray(order.items)?order.items:[]).map(item=>({description:String(item.description||''),quantity:Number(item.quantity)||0,total:money(item.line_total??Number(item.quantity)*Number(item.unit_price))})),total:money(order.total)};
  }

  function drawOrderTicket(doc,ticket,settings,whiteLabel=false,onPrint){
    const create=(tag,content,parent)=>{const n=doc.createElement(tag);if(content!==undefined)n.textContent=String(content);parent.appendChild(n);return n;};
    const kind=ticket.kind==='sale'?'sale':'order',baseLayout=settings?thermalLayout(settings,kind):null;
    const layout=baseLayout&&ticket.namedAccount?{...baseLayout,template:ticket.forceKitchen?'kitchen':baseLayout.template==='kitchen'?'standard':baseLayout.template,destination:ticket.forceKitchen?'Cocina':''}:baseLayout;
    const kitchen=ticket.forceKitchen===true||(!ticket.namedAccount&&layout?.template==='kitchen');
    doc.title=(kind==='sale'?'Venta ':'Pedido ')+ticket.number;
    const viewport=create('meta',undefined,doc.head);viewport.name='viewport';viewport.content='width=device-width,initial-scale=1,viewport-fit=cover';
    const compact=layout?.template!=='standard'&&!!layout,paperWidth=layout?layout.width-2*layout.margin:80,margin=layout?layout.margin:8;
    // Screen scale follows the phone viewport; only print uses physical millimetres.
    const style=create('style','@page{margin:'+margin+'mm}*{box-sizing:border-box}html{background:#f2f3f7;color:#111}body{font:16px/1.45 system-ui,sans-serif;margin:0 auto;padding:16px;width:100%;max-width:480px}main{background:#fff;padding:18px 14px;overflow-wrap:anywhere}.ticket-logo{display:block;max-width:70%;max-height:104px;width:auto;height:auto;object-fit:contain;margin:0 auto 8px}.ticket-identity,.ticket-message{text-align:center}.ticket-message{margin-top:12px;font-weight:600}h1{font-size:22px;margin:0 0 6px;text-align:center}h2{font-size:19px;margin:8px 0}p{margin:4px 0;overflow-wrap:anywhere}ul{list-style:none;padding:0;margin:12px 0;border-top:1px dashed #333;border-bottom:1px dashed #333}li{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:8px 0;overflow-wrap:anywhere}li strong{white-space:nowrap}.total{display:flex;justify-content:space-between;gap:8px;font-size:20px;font-weight:800;flex-wrap:wrap}.foot{font-size:12px;text-align:center;margin:12px 0 4px}.platform-ticket-brand{font-size:11px;text-align:center;margin:6px 0 0;color:#444}.print-tools{margin:0 0 12px}.print-tools button{padding:12px 14px;width:100%;min-height:44px;background:#35266e;color:white;border:0;border-radius:8px;font:600 16px system-ui,sans-serif}.print-tools .ticket-export-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}.ticket-export-actions button{background:white;color:#35266e;border:1px solid #35266e}.print-tools p{font-size:13px;margin:8px 0;text-align:center;color:#555}@media print{html{background:#fff}body{width:'+paperWidth+'mm;max-width:100%;margin:0 auto;padding:0;font-size:'+(compact?12:14)+'px;line-height:1.4}main{padding:0}.ticket-logo{max-height:24mm;max-width:70%;margin-bottom:2mm}h1{font-size:'+(compact?15:19)+'px}h2{font-size:'+(compact?14:17)+'px}li{padding:'+(compact?3:8)+'px 0}.total{font-size:'+(compact?15:18)+'px}.foot{font-size:11px}.platform-ticket-brand{font-size:10px;color:#222}.print-tools{display:none!important}}'+(kitchen?'li{display:block}':'')+'main{padding:12px 10px}h1{margin:0 0 3px}h2{margin:4px 0;text-align:left}p{margin:2px 0}ul{margin:7px 0}li{padding:4px 0;gap:5px}.ticket-message{margin-top:5px}.foot{margin:6px 0 1px}.platform-ticket-brand{margin:2px 0 0}.ticket-logo{max-height:68px;margin-bottom:3px}@media print{body{line-height:1.2;font-size:'+(compact?11:12)+'px}main{padding:0}h1{font-size:'+(compact?14:16)+'px}h2{font-size:'+(compact?13:14)+'px;margin:3px 0}p{margin:1px 0}ul{margin:5px 0}li{padding:2px 0}.total{font-size:15px}.ticket-logo{max-height:16mm;margin-bottom:1mm}.foot{font-size:10px}.platform-ticket-brand{font-size:9px}}',doc.head);
    style.id='ms-order-ticket-style';
    style.textContent+='@media screen{html{background:#f1f3f6}body{display:flex;flex-direction:column;min-height:100vh;padding:12px 16px 8px;gap:14px}main{border:1px solid #e1e5eb;border-radius:10px;box-shadow:0 2px 8px #17203312;padding:16px 14px}h1{font-size:20px;letter-spacing:.02em}h2{font-size:16px;line-height:1.25}li{padding:6px 0}.total{font-size:18px;padding-top:3px}.print-tools{position:sticky;bottom:0;margin:auto -8px 0;padding:10px 8px 4px;background:#f1f3f6;box-shadow:0 -5px 15px #f1f3f6;z-index:2}.print-tools p{font-size:12px;margin:4px 0;color:#4f5360}.print-tools .ticket-export-actions{margin-top:6px}.print-tools button{min-height:44px;font-size:14px;padding:10px 12px}}';
    const main=create('main',undefined,doc.body);
    const tools=create('div',undefined,doc.body);tools.className='print-tools';
    const printButton=create('button','Imprimir',tools);printButton.type='button';printButton.addEventListener('click',()=>{
      try{if(onPrint)onPrint(main,layout,kitchen,exportStatus);else if(typeof doc.defaultView?.print==='function')doc.defaultView.print();else exportStatus.textContent='La impresión no está disponible. Guardá el PDF o PNG.';}
      catch(_){exportStatus.textContent='No se pudo abrir la impresión. Guardá el PDF o PNG.';}
    });
    create('p',layout?'Papel '+layout.width+' mm · Escala 100% al imprimir':'Seleccioná el tamaño de papel al imprimir',tools);
    const actions=create('div',undefined,tools);actions.className='ticket-export-actions';
    const exportStatus=create('p',onPrint?'Si tu teléfono no abre la impresión, guardá o compartí el PDF o PNG.':'Compartí o guardá el ticket en PNG o PDF.',tools);exportStatus.setAttribute?.('role','status');
    for(const format of ['PNG','PDF']){
      const button=create('button',format,actions);button.type='button';button.setAttribute?.('aria-label','Compartir o guardar '+format);
      button.addEventListener('click',()=>exportTicket(doc,main,ticket,layout,format,exportStatus,button));
    }
    const brand=layout?.branding||thermalBranding({});
    if(brand.logo){
      const logo=create('img',undefined,main);logo.alt='Logo del negocio';logo.className='ticket-logo';
      const buttons=[printButton,...Array.from(actions.children)];buttons.forEach(button=>button.disabled=true);
      logo.addEventListener('load',()=>buttons.forEach(button=>button.disabled=false),{once:true});
      logo.addEventListener('error',()=>{logo.remove();buttons.forEach(button=>button.disabled=false);exportStatus.textContent='No se pudo cargar el logo. Se omitirá en el ticket.';},{once:true});
      logo.src=brand.logo;
    }
    if(brand.showName)create('h1',brand.name||ticket.businessName,main);
    for(const [key,prefix] of [['ruc','RUC: '],['address',''],['phone','Tel.: '],['email','']]){
      if(brand[key]){const line=create('p',prefix+brand[key],main);line.className='ticket-identity';}
    }
    if(layout?.destination)create('p','Destino: '+layout.destination,main);
    create('h2',ticket.number,main);
    if(ticket.date||ticket.branch)create('p',[ticket.date,ticket.branch].filter(Boolean).join(' · '),main);
    if(!kitchen&&ticket.client)create('p',ticket.client,main);if(ticket.fulfillment||ticket.state)create('p',[ticket.fulfillment,ticket.state].filter(Boolean).join(' · '),main);
    const items=create('ul',undefined,main);
    for(const item of ticket.items){const line=create('li',undefined,items);create('span',item.quantity+' × '+item.description,line);if(!kitchen)create('strong',item.total,line);}
    if(ticket.observations)create('p','Observaciones: '+ticket.observations,main);
    if(!kitchen){const total=create('p',undefined,main);total.className='total';create('span',ticket.namedAccount?'Total de la cuenta':kind==='sale'?'Total de venta':'Total del pedido',total);create('strong',ticket.total,total);
    if(!ticket.test)create('p',ticket.reversed?'Cobro revertido':ticket.paid?'Cobro registrado'+(ticket.method?' · '+ticket.method:''):'Sin cobro registrado',main);}
    if(brand.footer){const message=create('p',brand.footer,main);message.className='ticket-message';}
    const foot=create('p',(kind==='sale'?'Nota interna de venta':kitchen?'Comanda de cocina':ticket.namedAccount?'Cuenta de consumo':'Comanda del pedido')+' · No es comprobante fiscal',main);foot.className='foot';
    if(whiteLabel!==true){const signature=create('p','Generado con MATTSYSTEM',main);signature.className='platform-ticket-brand';}
  }
  function printOrderFromDialog(main,layout,kitchen,status){
    const top=main.ownerDocument.defaultView?.parent;
    if(!top||typeof top.print!=='function'){
      status.textContent='La impresión no está disponible. Guardá el PDF o PNG.';
      return ()=>{};
    }
    const root=top.document,host=root.createElement('section'),style=root.createElement('style');
    host.id='msOrderPrintHost';host.setAttribute('aria-hidden','true');
    host.append(root.importNode(main,true));
    const width=layout?layout.width-2*layout.margin:80,margin=layout?layout.margin:8,compact=!!layout&&layout.template!=='standard';
    // Print only the actual receipt, not the app or the dialog controls.
    style.textContent='#msOrderPrintHost{display:none!important} @media print{ @page{margin:'+margin+'mm} html:has(#msOrderPrintHost),body:has(>#msOrderPrintHost){display:block!important;position:static!important;overflow:visible!important;min-height:0!important;height:auto!important;width:100%!important;max-width:none!important;margin:0!important;padding:0!important;background:#fff!important;color:#111!important;transform:none!important} body:has(>#msOrderPrintHost)>:not(#msOrderPrintHost){display:none!important} body:has(>#msOrderPrintHost) dialog::backdrop{display:none!important} body>#msOrderPrintHost{display:block!important;position:static!important;width:'+width+'mm!important;max-width:100%!important;margin:0 auto!important;padding:0!important;background:#fff!important;color:#111!important;font:'+(compact?11:12)+'px/1.2 system-ui,sans-serif!important;box-shadow:none!important} #msOrderPrintHost *{box-sizing:border-box!important;color:#111!important;background:transparent!important;box-shadow:none!important;overflow-wrap:anywhere!important} #msOrderPrintHost main{display:block!important;position:static!important;width:100%!important;margin:0!important;padding:0!important} #msOrderPrintHost h1{font-size:'+(compact?14:16)+'px!important;text-align:center;margin:0 0 3px!important} #msOrderPrintHost h2{font-size:'+(compact?13:14)+'px!important;margin:3px 0!important} #msOrderPrintHost p{margin:1px 0!important} #msOrderPrintHost ul{list-style:none!important;padding:0!important;margin:5px 0!important;border-top:1px dashed #333;border-bottom:1px dashed #333} #msOrderPrintHost li{display:'+(kitchen?'block':'grid')+'!important;grid-template-columns:minmax(0,1fr) auto;gap:5px;padding:2px 0!important;break-inside:avoid} #msOrderPrintHost .total{display:flex!important;justify-content:space-between;gap:5px;flex-wrap:wrap;font-size:15px!important;font-weight:800} #msOrderPrintHost .ticket-logo{display:block!important;max-height:16mm;max-width:70%;width:auto;height:auto;object-fit:contain;margin:0 auto 1mm!important} #msOrderPrintHost .ticket-identity,#msOrderPrintHost .ticket-message,#msOrderPrintHost .foot,#msOrderPrintHost .platform-ticket-brand{text-align:center} #msOrderPrintHost .foot{font-size:10px!important}#msOrderPrintHost .platform-ticket-brand{font-size:9px!important}}';
    const cleanup=()=>{host.remove();style.remove();top.removeEventListener('afterprint',cleanup);};
    root.head.append(style);root.body.append(host);top.addEventListener('afterprint',cleanup,{once:true});
    try{top.print();status.textContent='Si no se abrió la impresión, guardá o compartí el PDF o PNG.';}
    catch(_){cleanup();status.textContent='No se pudo abrir la impresión. Guardá el PDF o PNG.';}
    return cleanup;
  }
  // Recheck the commercial entitlement at every open. A stale cache or a
  // network error must never grant a paid feature; keep the standard signature.
  function showTicketWithEntitlement(ticket,settings,preview=false){
    const previous=document.getElementById('msTicketDialog');if(previous){previous.close();previous.remove();}
    const kind=ticket.kind==='sale'?'sale':'order',scope=typeof erpScope==='function'?erpScope():null;
    const trigger=document.activeElement,dialog=document.createElement('dialog'),heading=document.createElement('h2'),close=document.createElement('button'),header=document.createElement('div'),frame=document.createElement('iframe');
    dialog.id='msTicketDialog';dialog.setAttribute('aria-labelledby','msTicketDialogTitle');
    dialog.style.cssText='width:min(520px,calc(100% - 20px));height:min(720px,calc(100dvh - 28px));max-height:calc(100vh - 24px);max-width:calc(100% - 20px);padding:0;border:1px solid var(--line,#cbd5e1);border-radius:16px;overflow:hidden;background:var(--ms-surface,#fff);color:var(--ms-text,#202039);box-shadow:0 16px 52px #0005';
    header.style.cssText='display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;border-bottom:1px solid var(--line,#d1d5db);height:58px;box-sizing:border-box';
    heading.id='msTicketDialogTitle';heading.textContent='Vista previa del ticket';heading.style.cssText='font-size:16px;font-weight:700;margin:0;color:inherit';
    close.type='button';close.className='btn btn-sm btn-outline-secondary';close.style.cssText='min-height:36px;min-width:64px';close.textContent='Cerrar';close.addEventListener('click',()=>dialog.close());
    header.append(heading,close);frame.title='Ticket para imprimir o guardar';frame.style.cssText='display:block;border:0;width:100%;height:calc(100% - 58px);background:#f1f3f6';
    dialog.append(header,frame);document.body.append(dialog);
    const events=['panaderia:logout','panaderia:authenticated','panaderia:branch-changed','panaderia:pagenavigate','mattsystem:erp-module-changed'];
    let printCleanup=()=>{};const dismiss=()=>{printCleanup();if(dialog.open)dialog.close();dialog.remove();};
    const cleanup=()=>{printCleanup();events.forEach(event=>window.removeEventListener(event,dismiss));dialog.remove();if(trigger?.isConnected)trigger.focus?.({preventScroll:true});};
    dialog.addEventListener('close',cleanup,{once:true});
    if(typeof dialog.showModal!=='function'){dialog.remove();window.alert('Este navegador no permite abrir la vista previa interna. Actualizá el navegador.');return;}
    dialog.showModal();
    events.forEach(event=>window.addEventListener(event,dismiss));
    const doc=frame.contentDocument;
    if(!doc){dismiss();return;}
    const loading=doc.createElement('p');loading.textContent='Preparando ticket…';loading.style.cssText='font:15px system-ui;padding:18px;color:#444';doc.body.append(loading);
    const fresh=()=>dialog.isConnected&&dialog.open&&(scope===null||scope===erpScope());
    const render=result=>{
      if(!fresh()){dismiss();return;}
      loading.remove();
      const current=preview?settings:result?.enabled===true&&thermalLayout(result.settings,kind)?result.settings:result?.enabled===false?null:settings;
      drawOrderTicket(doc,ticket,current,result?.whiteLabel===true,kind==='order'?(main,layout,kitchen,status)=>{
        printCleanup();
        if(!fresh())return;
        printCleanup=printOrderFromDialog(main,layout,kitchen,status);
      }:undefined);
      doc.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();dialog.close();}});
    };
    const api=window.PanaderiaAuth?.api;
    if(typeof api!=='function'){render(null);return;}
    return Promise.resolve().then(()=>window.PanaderiaAuth.api('/api/business/thermal-print?kind='+kind,{method:'GET'})).then(render,()=>render(null));
  }
  // Digital exports render only the actual printable receipt, never the
  // controls or hidden customer/price data of a kitchen comanda.
  function receiptImage(doc,main,layout){
    const canvas=doc.createElement('canvas'),ctx=canvas.getContext('2d');
    if(!ctx)throw Error('No se pudo generar el ticket.');
    const paper=layout?.width||80,width=Math.round(paper*96/25.4),pad=Math.max(6,Math.round((layout?.margin??3)*96/25.4));
    const inner=width-2*pad,compact=!!layout&&layout.template!=='standard',fontSize=compact?11:12;
    const ops=[];let y=pad;
    const font=(size,bold)=> (bold?'700 ':'400 ')+size+'px Arial, sans-serif';
    function wrap(value,size,bold,max){
      ctx.font=font(size,bold);const result=[];
      for(const paragraph of String(value??'').split('\n')){
        let line='';
        for(const word of paragraph.split(/\s+/)){
          if(!word)continue;
          if(line&&ctx.measureText(line+' '+word).width>max){result.push(line);line='';}
          if(ctx.measureText(word).width>max){
            if(line){result.push(line);line='';}
            for(const character of word){
              if(line&&ctx.measureText(line+character).width>max){result.push(line);line='';}
              line+=character;
            }
          }else line+=(line?' ':'')+word;
        }
        result.push(line);
      }
      return result;
    }
    function text(value,{size=fontSize,bold=false,align='left',x=pad,max=inner,top=y}={}){
      const lines=wrap(value,size,bold,max),lineHeight=Math.ceil(size*1.25);
      lines.forEach((line,i)=>ops.push({type:'text',line,x,y:top+i*lineHeight,size,bold,align}));
      return top+lines.length*lineHeight;
    }
    function rule(){y+=3;ops.push({type:'rule',y});y+=4;}
    function pair(left,right,bold=false){
      const size=bold?fontSize+2:fontSize;
      if(!right){y=text(left,{size,bold});return;}
      ctx.font=font(size,bold);
      const rightWidth=Math.ceil(ctx.measureText(right).width);
      if(rightWidth>inner*.5){y=text(left,{size,bold});y=text(right,{size,bold,x:width-pad,align:'right'});}
      else{
        const leftEnd=text(left,{size,bold,max:inner-rightWidth-10});
        const rightEnd=text(right,{size,bold,x:width-pad,align:'right',max:rightWidth+1});
        y=Math.max(leftEnd,rightEnd);
      }
    }
    for(const node of main.children){
      if(node.tagName==='IMG'){
        if(node.complete&&node.naturalWidth&&node.naturalHeight){
          const ratio=Math.min(inner*.7/node.naturalWidth,(16*96/25.4)/node.naturalHeight),w=node.naturalWidth*ratio,h=node.naturalHeight*ratio;
          ops.push({type:'image',node,x:(width-w)/2,y,w,h});y+=h+5;
        }
      }else if(node.tagName==='UL'){
        rule();for(const row of node.children){pair(row.children[0].textContent,row.children[1]?.textContent);y+=2;}rule();
      }else if(node.classList.contains('total')){pair(node.children[0].textContent,node.children[1].textContent,true);y+=4;}
      else if(node.tagName==='H1'){y=text(node.textContent,{size:fontSize+5,bold:true,align:'center',x:width/2})+5;}
      else if(node.tagName==='H2'){y=text(node.textContent,{size:fontSize+2,bold:true})+4;}
      else if(node.classList.contains('ticket-identity')||node.classList.contains('ticket-message')){y=text(node.textContent,{align:'center',x:width/2,bold:node.classList.contains('ticket-message')})+2;}
      else if(node.classList.contains('foot')){y+=6;y=text(node.textContent,{size:11,align:'center',x:width/2});}
      else if(node.classList.contains('platform-ticket-brand')){y+=3;y=text(node.textContent,{size:10,align:'center',x:width/2});}
      else y=text(node.textContent)+2;
    }
    const height=Math.ceil(y+pad);
    const scale=Math.min(2.5,15000/height,Math.sqrt(12000000/(width*height)));
    if(scale<.75)throw Error('El ticket es demasiado largo para una imagen. Usá Imprimir → Guardar como PDF.');
    canvas.width=Math.ceil(width*scale);canvas.height=Math.ceil(height*scale);
    ctx.scale(canvas.width/width,canvas.height/height);ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);ctx.fillStyle='#111';ctx.strokeStyle='#444';ctx.textBaseline='top';
    for(const op of ops){
      if(op.type==='rule'){ctx.beginPath();ctx.setLineDash([3,3]);ctx.moveTo(pad,op.y);ctx.lineTo(width-pad,op.y);ctx.stroke();}
      else if(op.type==='image')ctx.drawImage(op.node,op.x,op.y,op.w,op.h);
      else{ctx.font=font(op.size,op.bold);ctx.textAlign=op.align;ctx.fillText(op.line,op.x,op.y);}
    }
    return {canvas,paper};
  }
  function ticketDataBytes(dataUrl){
    const comma=dataUrl.indexOf(',');
    if(comma<0)throw Error('No se pudo generar el archivo.');
    return Uint8Array.from(atob(dataUrl.slice(comma+1)),c=>c.charCodeAt(0));
  }
  function receiptPdf(canvas,paper){
    // A self-contained single-page PDF containing the high-resolution receipt.
    // Its page width is the chosen thermal roll width, not A4.
    const jpeg=ticketDataBytes(canvas.toDataURL('image/jpeg',.95));
    let width=paper*72/25.4,height=width*canvas.height/canvas.width;
    if(height>14400){width*=14400/height;height=14400;}
    const w=width.toFixed(3),h=height.toFixed(3),stream='q\n'+w+' 0 0 '+h+' 0 0 cm\n/Receipt Do\nQ\n';
    const encoder=new TextEncoder(),parts=[],offsets=[0];let length=0;
    const push=value=>{const bytes=typeof value==='string'?encoder.encode(value):value;parts.push(bytes);length+=bytes.length;};
    const object=(id,value)=>{offsets[id]=length;push(id+' 0 obj\n'+value+'\nendobj\n');};
    push('%PDF-1.4\n');
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,'<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    object(3,'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+w+' '+h+'] /Resources << /XObject << /Receipt 4 0 R >> >> /Contents 5 0 R >>');
    offsets[4]=length;push('4 0 obj\n<< /Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+jpeg.length+' >>\nstream\n');push(jpeg);push('\nendstream\nendobj\n');
    object(5,'<< /Length '+encoder.encode(stream).length+' >>\nstream\n'+stream+'endstream');
    const xref=length;push('xref\n0 6\n0000000000 65535 f \n');
    for(let i=1;i<=5;i++)push(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
    push('trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }
  async function exportTicket(doc,main,ticket,layout,format,status,button){
    if(button.disabled)return;button.disabled=true;status.textContent='Preparando '+format+'…';
    const win=doc.defaultView;
    try{
      const {canvas,paper}=receiptImage(doc,main,layout);
      const type=format==='PDF'?'application/pdf':'image/png',extension=format.toLowerCase();
      const blob=format==='PDF'?receiptPdf(canvas,paper):new Blob([ticketDataBytes(canvas.toDataURL('image/png'))],{type});
      const basename=String(ticket.number||'ticket').replace(/[^a-z0-9_-]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,72)||'ticket';
      const file=new win.File([blob],'MATTSYSTEM-'+basename+'.'+extension,{type});
      let canShare=false;try{canShare=!!win.navigator.share&&win.navigator.canShare?.({files:[file]})===true;}catch(_){}
      if(canShare){
        try{await win.navigator.share({files:[file],title:'Ticket MATTSYSTEM'});status.textContent='Ticket compartido.';return;}
        catch(error){if(error?.name==='AbortError'){status.textContent='Envío cancelado.';return;}}
      }
      const url=win.URL.createObjectURL(file),link=doc.createElement('a');link.href=url;link.download=file.name;doc.body.appendChild(link);link.click();link.remove();win.setTimeout(()=>win.URL.revokeObjectURL(url),30000);
      status.textContent='Archivo '+format+' listo para guardar o enviar.';
    }catch(error){status.textContent=error?.message||'No se pudo exportar el ticket.';}
    finally{button.disabled=false;}
  }
  async function openOrderTicket(id,button){
    if(currentModule!=='delivery'||!canModule('delivery')||!canDeliveryOffice()||button?.disabled)return;
    const scope=erpScope(),branch=activeBranchId;
    const fresh=()=>scope===erpScope()&&branch===activeBranchId&&currentModule==='delivery'&&canModule('delivery')&&canDeliveryOffice();
    if(button){button.disabled=true;button.setAttribute('aria-busy','true');}
    try{
      // The cashier pulse contains a compact snapshot. Read the full scoped
      // order before printing, including its latest payment and reversal state.
      const data=await api('delivery','GET');
      if(!fresh())return;
      const order=(data?.orders||[]).find(o=>String(o.id)===String(id));
      if(!order){window.alert('El pedido no está disponible en esta sucursal. Actualizá los pedidos.');return;}
      const u=user(),business=String(u?.businessName||u?.business?.name||u?.business_name||u?.businessConfig?.name||'MATTSYSTEM');
      await showTicketWithEntitlement(orderTicketData(order,business),data.thermalPrinting?.enabled===true?data.thermalPrinting.settings:null);
    }catch(error){if(fresh())window.alert('No se pudo preparar el ticket. Verificá la conexión y volvé a intentar.');}
    finally{if(button?.isConnected){button.disabled=false;button.removeAttribute('aria-busy');}}
  }
  function renderCompactOrderHistory(orders,canManage,statusLabels,statusOptions){
    const date=value=>{const d=new Date(value);return Number.isNaN(d.getTime())?'—':d.toLocaleString('es-PY',{timeZone:'America/Asuncion',day:'2-digit',month:'2-digit',year:'2-digit',hour:'2-digit',minute:'2-digit'});};
    const now=Date.now(),rows=[...orders].sort((a,b)=>Number(orderNeedsAttention(b,now))-Number(orderNeedsAttention(a,now))).map(order=>{
      const web=order.catalog_order===true,paid=order.catalog_paid===true,items=Array.isArray(order.items)?order.items:[],id=esc(order.id);
      const collectible=orderCanBeCollected(order),state=esc(statusLabels[order.status]||order.status),finished=['delivered','cancelled'].includes(order.status);
      const actions=canManage&&!finished?'<div class="ms-history-action"><label class="small" for="history-status-'+id+'">Estado</label><select id="history-status-'+id+'" class="form-select form-select-sm" data-delivery-status="'+id+'">'+statusOptions(order)+(order.status==='ready'&&localFulfillment(order.address)?'<option value="delivered">Entregado</option>':'')+'</select><button class="btn btn-sm btn-outline-primary" type="button" data-delivery-update="'+id+'">Actualizar estado</button></div>':'';
      const details=items.map(item=>'<li><span>'+esc(item.quantity)+' × '+esc(item.description)+'</span><strong>'+money(item.line_total??Number(item.quantity)*Number(item.unit_price))+'</strong></li>').join('');
      const gps=order.delivery_latitude!=null&&order.delivery_longitude!=null&&Number.isFinite(Number(order.delivery_latitude))&&Number.isFinite(Number(order.delivery_longitude));
      return '<details class="ms-order-history-row" data-order-origin="'+(web?'web':'internal')+'"><summary><span class="ms-history-ident"><strong>'+esc(order.daily_order_number||order.order_number)+'</strong><small>'+esc(date(order.created_at))+' · '+(web?'Web':'Local')+'</small>'+(orderNeedsAttention(order,now)?'<small class="text-warning">Más de 24 h · Revisar</small>':'')+'</span><span class="ms-history-client"><strong>'+esc(order.recipient_name||'Cliente ocasional')+'</strong><small>'+esc(fulfillmentLabel(order.address))+'</small></span><span class="ms-history-state"><span class="badge '+(finished?'bg-secondary':order.status==='ready'?'bg-success':'bg-primary')+'">'+state+'</span>'+(collectible?'<small class="'+(paid&&!order.catalog_reversed?'text-success':'text-muted')+'">'+(order.catalog_reversed?'Cobro revertido':paid?'Cobrado':'Pendiente de cobro')+'</small>':'')+'</span><strong class="ms-history-total">'+money(order.total)+'</strong><i class="bi bi-chevron-down ms-history-chevron" aria-hidden="true"></i></summary><div class="ms-history-detail"><div><strong>Artículos ('+items.length+')</strong><ul class="ms-history-items">'+details+'</ul>'+(order.notes?'<p class="small mb-1">'+esc(order.notes)+'</p>':'')+'<p class="small text-muted mb-0">'+esc(order.branch_name||'')+(order.phone?' · '+esc(order.phone):'')+(order.address&&!localFulfillment(order.address)?' · '+esc(order.address):'')+(gps?' · <a href="https://www.google.com/maps?q='+encodeURIComponent(Number(order.delivery_latitude)+','+Number(order.delivery_longitude))+'" target="_blank" rel="noopener noreferrer">Ver ubicación</a>':'')+'</p></div><div>'+actions+orderPaymentControls(order,canManage)+orderTicketButton(order.id)+'</div></div></details>';
    }).join('');
    return '<details class="panel settings-card mb-3 ms-history-panel"><summary class="ms-history-heading"><span><i class="bi bi-clock-history me-2" aria-hidden="true"></i> Historial de pedidos</span><span class="badge bg-secondary">'+orders.length+'</span></summary><div class="ms-history-list">'+(rows||'<p class="text-muted small mb-0">Todavía no hay pedidos registrados.</p>')+'</div></details>';
  }
  function renderNamedAccounts(room){
    if(room?.gastroAccountsEnabled!==true)return '';
    const open=(room.gastroAccounts||[]).filter(a=>a.status==='open'),closed=(room.gastroAccounts||[]).filter(a=>a.status!=='open');
    const card=(a,active)=>'<div class="border rounded-3 p-2 mb-2"><div class="d-flex justify-content-between gap-2"><strong>'+esc(a.name)+(a.table?' · Mesa '+esc(a.table):'')+'</strong><strong>'+money(a.total)+'</strong></div><small class="text-muted">'+esc(String(a.id).slice(0,8))+' · '+Number(a.roundCount)+' comanda(s)'+(active?'':' · '+(a.status==='paid'?'Cobrada':a.status==='reversed'?'Anulada':'Cancelada'))+'</small><div class="d-flex flex-wrap gap-2 mt-2">'+(active?'<button type="button" class="btn btn-sm btn-bakery" data-gastro-add="'+esc(a.id)+'">Agregar consumo</button>':'')+'<button type="button" class="btn btn-sm btn-outline-bakery" data-gastro-detail="'+esc(a.id)+'">Ver cuenta</button></div></div>';
    return '<article class="panel settings-card mb-3" data-gastro-board><div class="d-flex justify-content-between align-items-center gap-2 mb-2"><h3 class="h5 mb-0">Cuentas abiertas</h3><div class="d-flex gap-1 flex-wrap"><button type="button" class="btn btn-sm btn-outline-secondary" data-gastro-refresh aria-label="Actualizar cuentas"><i class="bi bi-arrow-clockwise"></i></button><button type="button" class="btn btn-sm btn-outline-bakery" data-gastro-add="new">+ Nueva cuenta</button></div></div>'+(open.length?open.map(a=>card(a,true)).join(''):'<p class="text-muted small mb-2">No hay cuentas abiertas.</p>')+(closed.length?'<details><summary>Historial de cuentas</summary>'+closed.map(a=>card(a,false)).join('')+'</details>':'')+'</article>';
  }
  function printNamedAccount(detail,round){
    const a=detail.account,u=user(),business=String(u?.businessName||u?.business?.name||u?.business_name||u?.businessConfig?.name||'MATTSYSTEM');
    const rounds=round?[round]:detail.rounds.filter(r=>a.status==='reversed'?a.ids.includes(r.id):r.status!=='cancelled'),items=[];
    for(const r of rounds){
      for(const i of r.items||[]){if(round&&['bar','dispatch'].includes(i.preparation_area)&&cache.delivery?.products?.some(p=>p.requires_kitchen===false))continue;items.push({description:String(i.description||'Producto'),quantity:Number(i.quantity),total:money(i.line_total)});}
      if(!round){const delta=Number(r.total)-(r.items||[]).reduce((n,i)=>n+Number(i.line_total),0);if(delta!==0)items.push({description:'Ajuste de comanda '+r.round,quantity:1,total:money(delta)});}
    }
    if(round&&!items.length){window.alert('Esta comanda no contiene productos de cocina.');return;}
    const date=new Date(round?.createdAt||a.closedAt||a.createdAt);
    const ticket={namedAccount:true,forceKitchen:!!round,businessName:business,number:round?'Comanda '+round.round+' · '+round.number:'Cuenta '+String(a.id).slice(0,8),date:Number.isNaN(date.getTime())?'':date.toLocaleString('es-PY',{timeZone:'America/Asuncion'}),client:a.name,fulfillment:(round?'En el local · '+a.name:'Consumo en el local')+(a.table?' · Mesa '+a.table:''),state:round?(round.status==='cancelled'?'Cancelada':'Preparación'):a.status==='paid'?'Cuenta cerrada':a.status==='cancelled'?'Cuenta cancelada':a.status==='reversed'?'Cuenta anulada':'Cuenta abierta',reversed:!round&&a.status==='reversed',paid:!round&&a.status==='paid',method:a.method||'',observations:round?.notes||'',items,total:money(a.total)};
    void showTicketWithEntitlement(ticket,cache.delivery?.thermalPrinting?.enabled===true?cache.delivery.thermalPrinting.settings:null);
  }
  async function openNamedAccount(id){
    if(currentModule!=='delivery'||!canModule('delivery')||!canDeliveryOffice()||!cache.delivery?.room?.gastroAccountsEnabled||$('#msNamedAccountDialog'))return;
    const scope=erpScope(),branch=activeBranchId,dialog=document.createElement('dialog');
    dialog.id='msNamedAccountDialog';dialog.style.cssText='width:min(520px,calc(100% - 24px));max-height:88vh;overflow:auto;background:var(--ms-surface,#fff);color:var(--ms-text,#23243c);border:1px solid var(--line,#d1d5db);border-radius:14px;padding:18px';
    dialog.innerHTML='<div class="d-flex justify-content-between gap-2"><h3 class="h5">Cuenta del cliente</h3><button type="button" class="btn btn-sm btn-outline-secondary" data-gastro-close>Cerrar</button></div><div data-gastro-body></div><p data-gastro-status role="status" class="small text-muted">Cargando cuenta…</p>';
    document.body.appendChild(dialog);dialog.showModal();dialog.addEventListener('close',()=>dialog.remove(),{once:true});
    const valid=()=>dialog.isConnected&&scope===erpScope()&&branch===activeBranchId&&currentModule==='delivery';
    const body=dialog.querySelector('[data-gastro-body]'),notice=dialog.querySelector('[data-gastro-status]');let detail,busy=false;
    const paint=()=>{
      const a=detail.account,canCollect=detail.canCollect===true&&canOrderCollect()&&cache.delivery?.room?.gastroCanCollect===true,canReverse=detail.canReverse===true&&allowed('sales.cancel')&&allowed('delivery.manage')&&a.status==='paid',open=a.status==='open',empty=a.ids.length===0;
      body.innerHTML='<h4 class="h5">'+esc(a.name)+(a.table?' · Mesa '+esc(a.table):'')+'</h4><small class="text-muted">'+esc(String(a.id).slice(0,8))+' · '+(open?'Abierta':a.status==='paid'?'Cobrada':a.status==='reversed'?'Anulada':'Cancelada')+'</small>'+detail.rounds.map(r=>'<div class="border rounded p-2 mt-2"><div class="d-flex justify-content-between gap-2"><strong>Comanda '+Number(r.round)+'</strong>'+waiterStatusBadge(r.status)+'</div><small>'+esc(r.number)+'</small><ul class="mb-1">'+(r.items||[]).map(i=>'<li>'+esc(i.quantity)+' × '+esc(i.description)+'</li>').join('')+'</ul>'+(r.notes?'<small>'+esc(r.notes)+'</small>':'')+'<div class="d-flex justify-content-between align-items-center"><strong>'+money(r.total)+'</strong>'+(r.status!=='cancelled'?'<button type="button" class="btn btn-sm btn-outline-secondary" data-gastro-print-round="'+esc(r.id)+'">Imprimir comanda</button>':'')+'</div></div>').join('')+'<div class="d-flex justify-content-between mt-3"><strong>Total de la cuenta</strong><strong>'+money(a.total)+'</strong></div><button type="button" class="btn btn-outline-bakery w-100 mt-2" data-gastro-print>Imprimir cuenta</button>'+(open&&canCollect?'<form data-gastro-collect class="mt-3">'+(!empty?'<label class="form-label w-100">Medio de pago<select class="form-select" name="method"><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option></select></label>':'')+'<button class="btn btn-bakery w-100" type="submit">'+(empty?'Cerrar cuenta sin consumo':'Cobrar y cerrar cuenta')+'</button></form>':'')+(canReverse?'<details class="mt-3"><summary class="text-danger">Anular cobro completo</summary><form data-gastro-reverse class="mt-2"><p class="small">Anula todas las ventas de la cuenta. '+(a.method==='Transferencia'?'La devolución bancaria se realiza fuera de MATTSYSTEM.':'Registra la devolución en efectivo en la caja vigente.')+'</p><label class="form-label w-100">Motivo<textarea class="form-control" name="reason" required minlength="3" maxlength="300" rows="2"></textarea></label><label class="form-label w-100">Inventario<select class="form-select" name="restock" required><option value="">Elegí una opción</option><option value="false">No devolver al stock (ya consumido)</option><option value="true">Devolver productos al stock</option></select></label><button type="submit" class="btn btn-outline-danger w-100">Confirmar anulación</button></form></details>':'')+(a.status==='reversed'?'<p class="text-danger small mt-2 mb-0">Cuenta anulada · '+esc(a.reversal?.reason||'')+'</p>':'');
    };
    const refresh=async()=>{const d=await api('delivery','GET',undefined,'gastroAccounts=1&id='+encodeURIComponent(id));if(!valid())return;if(d.account?.id!==id||!Array.isArray(d.rounds)||!Array.isArray(d.account.ids))throw Error('Cuenta no disponible.');detail=d;paint();notice.textContent='';};
    dialog.addEventListener('click',e=>{
      if(e.target.closest('[data-gastro-close]')){if(!busy)dialog.close();return;}
      if(!valid()||!detail||busy)return;
      const round=e.target.closest('[data-gastro-print-round]');if(round){const row=detail.rounds.find(r=>r.id===round.dataset.gastroPrintRound);if(row&&row.status!=='cancelled')printNamedAccount(detail,row);return;}
      if(e.target.closest('[data-gastro-print]'))printNamedAccount(detail,null);
    });
    dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
    dialog.addEventListener('submit',async e=>{
      const form=e.target.closest('[data-gastro-collect],[data-gastro-reverse]');if(!form)return;e.preventDefault();if(!valid()||busy||!detail)return;
      const a=detail.account,reverse=form.hasAttribute('data-gastro-reverse'),action=reverse?'reverse':a.ids.length?'collect':'cancel',method=reverse?a.method:form.elements.method?.value||null;
      if(reverse?detail.canReverse!==true||!allowed('sales.cancel')||!allowed('delivery.manage')||a.status!=='paid':!canOrderCollect()||a.status!=='open')return;
      const extra=reverse?{reason:form.elements.reason.value.trim(),restock:form.elements.restock.value==='true'}:{};
      if(reverse&&(!['true','false'].includes(form.elements.restock.value)||extra.reason.length<3||extra.reason.length>300))return;
      if(!window.confirm(reverse?'¿Anular el cobro completo de '+money(a.total)+' por '+method+'?':action==='collect'?'¿Confirmás cobrar '+money(a.total)+' por '+method+' y cerrar la cuenta de '+a.name+'?':'¿Cerrar esta cuenta sin consumo?')||!valid())return;
      busy=true;form.querySelector('button').disabled=true;notice.textContent='Procesando…';
      try{const result=await api('delivery','PATCH',{id,action,method,total:Number(a.total),ids:a.ids,confirmed:true,...extra},'gastroAccounts=1');if(!valid())return;if(result.ok!==true)throw Error('Sin confirmación del servidor.');await refresh();if(valid())notice.textContent=reverse?'Cuenta anulada correctamente.':'Cuenta cerrada correctamente. Podés imprimirla.';}
      catch(error){if(valid()){notice.textContent=error.message||'No se pudo confirmar. Reintentá sin volver a cobrar.';if(form.isConnected)form.querySelector('button').disabled=false;}}
      finally{busy=false;}
    });
    dialog.addEventListener('close',()=>{if(scope===erpScope()&&branch===activeBranchId&&detail&&detail.account.status!=='open'){cache={};void loadModule(currentModule);}}, {once:true});
    try{await refresh();}catch(error){if(valid())notice.textContent=error.message||'No se pudo abrir la cuenta.';}
  }
  document.addEventListener('click',event=>{
    if(event.target.closest('[data-gastro-refresh]')){
      if($('#erpContent')?.querySelector('[data-pos-form] .erp-delivery-item')){window.alert('Guardá o vaciá la comanda actual antes de actualizar.');return;}
      cache={};void loadModule(currentModule);return;
    }
    const add=event.target.closest('[data-gastro-add]'),detail=event.target.closest('[data-gastro-detail]');
    if(detail){void openNamedAccount(detail.dataset.gastroDetail);return;}
    if(!add||currentModule!=='delivery'||!cache.delivery?.room?.gastroAccountsEnabled)return;
    const form=$('#erpContent')?.querySelector('[data-pos-form]'),field=form?.elements.gastroAccountId;if(!field||form.dataset.submitting==='true'||![...field.options].some(o=>o.value===add.dataset.gastroAdd))return;
    if(form.querySelector('.erp-delivery-item')&&field.value!==add.dataset.gastroAdd){window.alert('Guardá o vaciá la comanda actual antes de cambiar de cuenta.');return;}
    const waiter=form.closest('[data-waiter-workspace]');if(waiter)selectWaiterTab(waiter,'new');
    if(form.elements.fulfillment.value!=='local')form.querySelector('[data-pos-mode="local"]')?.click();
    form.closest('[data-pos-panel]').open=true;field.value=add.dataset.gastroAdd;field.dispatchEvent(new Event('change',{bubbles:true}));showPosStep(form,'menu');form.scrollIntoView?.({block:'start'});(field.value==='new'?form.elements.recipientName:form.querySelector('[data-pos-search]'))?.focus({preventScroll:true});
  });
  window.addEventListener('panaderia:branch-changed',()=>$('#msNamedAccountDialog')?.close());
  window.addEventListener('panaderia:authenticated',()=>$('#msNamedAccountDialog')?.close());
  function renderRoom(room){
    if(!room||(room.bakery&&(!room.main||!room.owner)))return '';
    const number=(name,label,value,min,max)=>`<label class="col-sm-6">${label}<input class="form-control" type="number" required name="${name}" min="${min}" max="${max}" value="${Number(value)}"></label>`;
    const options=room.bakery?number('lead','Anticipación mínima en minutos',room.lead_minutes||0,0,43200):
      number('count','Cantidad de mesas',room.tables_count||0,0,100)+number('seats','Personas por mesa',room.seats||4,1,40)+number('duration','Minutos por reserva',room.duration||90,15,360)+
      (room.main?'<label><input type="checkbox" name="online" '+(room.online?'checked':'')+'> Aceptar reservas automáticas en el catálogo</label>':'');
    const settings=room.owner?`<details class="mb-2"><summary>Configurar ${room.bakery?'retiros':'salón'}</summary><form data-erp-form="room_settings" class="row g-2 mt-1">${options}<div><button class="btn btn-bakery" type="submit">Guardar</button></div></form></details>`:'';
    const bookings=(room.bookings||[]).map(b=>`<form class="border rounded p-2 mb-2 d-flex flex-wrap gap-2 align-items-center" data-erp-form="room_booking" data-id="${esc(b.id)}">
      <div class="me-auto"><strong>Mesa ${Number(b.table_no)} · ${esc(b.guest)} · ${Number(b.party)} pers.</strong><br>${new Date(b.starts_at).toLocaleString('es-PY',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'short'})} · ${esc(b.phone)}</div>
      ${b.status==='confirmed'?'<button type="submit" class="btn btn-sm btn-outline-primary" value="seated">Llegó</button><button type="submit" class="btn btn-sm btn-outline-danger" value="cancelled">Cancelar</button>':'<button type="submit" class="btn btn-sm btn-outline-secondary" value="finished">Liberar</button>'}</form>`).join('');
    const cards=Array.from({length:room.bakery?0:room.tables_count||0},(_,i)=>{
      const seat=i+1,tickets=(room.tickets||[]).filter(t=>Number(t.seat)===seat),amount=tickets.reduce((v,t)=>v+Number(t.total),0),account=(room.gastroAccounts||[]).find(a=>a.status==='open'&&Number(a.table)===seat);
      if(account)return '<div class="border rounded-3 p-2"><strong>Mesa '+seat+' · '+esc(account.name)+'</strong><div>'+money(account.total)+'</div><button type="button" class="btn btn-sm btn-outline-bakery w-100 mt-2" data-gastro-detail="'+esc(account.id)+'">Ver cuenta</button></div>';
      const collect=tickets.length&&canOrderCollect()?`<form data-erp-form="room_collect" data-seat="${seat}" data-total="${amount}" data-ids="${esc(JSON.stringify(tickets.map(t=>t.id)))}"><select aria-label="Medio de pago" class="form-select form-select-sm my-2" name="method"><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option></select>${orderLoyaltySlot()}<button type="submit" class="btn btn-sm btn-bakery w-100">Cobrar cuenta</button></form>`:'';
      return `<div class="border rounded-3 p-2" style="min-width:0;overflow-wrap:anywhere"><strong>Mesa ${seat}</strong><div>${tickets.length?money(amount):'Sin consumos'}</div><small>${tickets.map(t=>esc(t.ticket)).join(' · ')}</small>${collect}</div>`;
    }).join('');
    return `<article class="panel settings-card mb-3" data-ms-room><h3>${room.bakery?'Encargos de panadería':'Mesas y cuentas'}</h3>${settings}${bookings}<div data-ms-room-tables style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr));gap:10px">${cards}</div></article>`;
  }
  function waiterWorkspaceAllowed(data){
    if(!canModule('delivery')||!allowed('delivery.waiter')||!canDeliveryOffice()||user()?.isPlatformAdmin||user()?.is_platform_admin)return false;
    if(data.room?.waiter===true)return true;
    const profile=window.MattsystemEmployeeWorkspace?.getState?.()?.effectiveProfile;
    return user()?.role==='employee'&&gastroBusiness()&&(!profile||profile==='waiter');
  }
  function waiterReviewAllowed(){return allowed('delivery.manage')&&canModule('delivery');}
  const waiterStatus={pending:['Pendiente','secondary'],confirmed:['Por preparar','primary'],preparing:['En preparación','warning'],ready:['Listo','success'],out_for_delivery:['En reparto','info'],delivered:['Entregado','secondary'],cancelled:['Cancelado','secondary']};
  function waiterStatusBadge(status){const [label,color]=waiterStatus[status]||['Sin estado','secondary'];return '<span class="badge bg-'+color+(color==='warning'?' text-dark':'')+'">'+label+'</span>';}
  function waiterTime(value){const date=new Date(value);return Number.isFinite(date.getTime())?date.toLocaleString('es-PY',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'short'}):'';}
  function waiterOrderCards(orders,web=false,empty=''){
    if(!Array.isArray(orders)||!orders.length)return '<p class="text-muted small mb-0">'+(empty|| (web?'No hay pedidos web por revisar.':'No hay pedidos recientes.'))+'</p>';
    return orders.map(o=>{
      const number=o.daily_order_number||o.order_number||'Pedido',table=/^(?:[1-9][0-9]?|100)$/.test(String(o.room_table||''))?'Mesa '+o.room_table:'';
      const items=(Array.isArray(o.items)?o.items:[]).map(item=>'<li><strong>'+esc(item.quantity)+' ×</strong> '+esc(item.description||'Producto')+'</li>').join('');
      const action=web&&waiterReviewAllowed()&&o.catalog_order===true&&o.status==='pending'?'<div class="ms-waiter-review"><button type="button" class="btn btn-sm btn-bakery" data-waiter-review="'+esc(o.id)+'" data-waiter-status="confirmed">Confirmar</button><button type="button" class="btn btn-sm btn-outline-danger" data-waiter-review="'+esc(o.id)+'" data-waiter-status="cancelled">Rechazar</button></div>':'';
      return '<article class="ms-waiter-order" data-waiter-order-status="'+esc(o.status)+'"><div class="ms-waiter-order-heading"><div><strong>'+esc(number)+'</strong><small>'+esc(web?[o.recipient_name||'Cliente',fulfillmentLabel(o.address)].filter(Boolean).join(' · '):[table,waiterTime(o.created_at)].filter(Boolean).join(' · '))+'</small></div>'+waiterStatusBadge(o.status)+'</div><ul>'+items+'</ul>'+(web&&o.notes?'<small class="text-muted">'+esc(o.notes)+'</small>':'')+(web?'<strong class="ms-waiter-amount">'+money(o.total)+'</strong>':'')+action+'</article>';
    }).join('');
  }
  function waiterTabs(data){
    const web=waiterReviewAllowed(),tables=Number(data.room?.tables_count)||0;
    const tabs=[['new','plus-circle','Nuevo pedido'],['mine','receipt','Mis pedidos'],['tables','grid','Mesas'],...(web?[['web','globe','Pedidos web']]:[])];
    const nav=tabs.map(([id,icon,label])=>'<button type="button" class="btn" data-waiter-tab="'+id+'" aria-pressed="'+String(id==='new')+'"><i class="bi bi-'+icon+'" aria-hidden="true"></i><span>'+label+'</span>'+(id==='web'?'<span class="badge bg-secondary" data-waiter-web-count>—</span>':'')+'</button>').join('');
    const orderForm=data.room?.waiter&&!tables&&!data.room?.gastroAccountsEnabled?'<p class="alert alert-warning mb-0">El dueño debe configurar las mesas antes de tomar pedidos.</p>':renderQuickOrder(data,true);
    return '<div data-waiter-workspace class="ms-waiter-workspace"><div class="ms-waiter-header"><h3>Panel del mozo</h3><button type="button" class="btn btn-sm btn-outline-secondary" data-waiter-refresh aria-label="Actualizar pedidos"><i class="bi bi-arrow-clockwise" aria-hidden="true"></i></button></div><nav class="ms-waiter-tabs" aria-label="Pedidos del mozo">'+nav+'</nav><div data-waiter-section="new">'+renderNamedAccounts(data.room)+orderForm+'</div><section data-waiter-section="mine" hidden><div data-waiter-counts class="ms-waiter-counts"></div><div class="ms-waiter-filters" aria-label="Estado de mis pedidos"><button type="button" class="btn btn-sm btn-outline-secondary" data-waiter-filter="all" aria-pressed="true">Todos</button><button type="button" class="btn btn-sm btn-outline-secondary" data-waiter-filter="preparing" aria-pressed="false">Preparando</button><button type="button" class="btn btn-sm btn-outline-secondary" data-waiter-filter="ready" aria-pressed="false">Listos</button></div><div class="ms-waiter-cards" data-waiter-mine><p role="status" class="small text-muted">Cargando pedidos…</p></div></section><section data-waiter-section="tables" hidden><div class="ms-waiter-tables" data-waiter-tables>'+Array.from({length:tables},(_,i)=>'<button class="btn btn-outline-secondary" type="button" data-waiter-table="'+(i+1)+'"><i class="bi bi-grid" aria-hidden="true"></i><strong>Mesa '+(i+1)+'</strong><small data-waiter-table-count>—</small></button>').join('')+'</div>'+(tables?'':'<p class="small text-muted">No hay mesas configuradas.</p>')+'</section>'+(web?'<section data-waiter-section="web" hidden><h4 class="h6 mb-2">Por revisar</h4><div class="ms-waiter-cards" data-waiter-web>'+waiterOrderCards((data.orders||[]).filter(o=>o.catalog_order===true&&o.status==='pending'),true)+'</div><h4 class="h6 mb-2">En curso</h4><div class="ms-waiter-cards" data-waiter-web-active>'+waiterOrderCards((data.orders||[]).filter(o=>o.catalog_order===true&&['confirmed','preparing','ready'].includes(o.status)),true,'No hay pedidos web en curso.')+'</div></section>':'')+'<p class="small text-muted mb-0" role="status" data-waiter-notice></p></div>';
  }
  function selectWaiterTab(root,key){
    if(!root||!['new','mine','tables','web'].includes(key)||!root.querySelector('[data-waiter-tab="'+key+'"]'))return;
    for(const tab of root.querySelectorAll('[data-waiter-tab]'))tab.setAttribute('aria-pressed',String(tab.dataset.waiterTab===key));
    for(const pane of root.querySelectorAll('[data-waiter-section]'))pane.hidden=pane.dataset.waiterSection!==key;
  }
  function filterWaiterOrders(root,key){
    for(const btn of root.querySelectorAll('[data-waiter-filter]'))btn.setAttribute('aria-pressed',String(btn.dataset.waiterFilter===key));
    for(const card of root.querySelectorAll('[data-waiter-mine] [data-waiter-order-status]'))card.hidden=key!=='all'&&(key==='preparing'?!['pending','confirmed','preparing'].includes(card.dataset.waiterOrderStatus):card.dataset.waiterOrderStatus!==key);
  }
  function paintWaiterOrders(root,own,webOrders){
    const mine=root.querySelector('[data-waiter-mine]'),counts=root.querySelector('[data-waiter-counts]');
    if(own){
      const current=root.querySelector('[data-waiter-filter][aria-pressed="true"]')?.dataset.waiterFilter||'all';
      mine.innerHTML=waiterOrderCards(own.orders);filterWaiterOrders(root,current);
      const a=own.activity||{};counts.innerHTML=[['Por preparar',a.pending],['Preparando',a.preparing],['Listos',a.ready]].map(([label,n])=>'<div><strong>'+Number(n||0)+'</strong><small>'+label+'</small></div>').join('');
      for(const button of root.querySelectorAll('[data-waiter-table]')){const assigned=(own.tables||[]).find(t=>Number(t.table_no)===Number(button.dataset.waiterTable));button.querySelector('[data-waiter-table-count]').textContent=assigned?Number(assigned.count)+' pedido(s) mío(s)':'Tomar pedido';button.classList.toggle('ms-waiter-table-active',!!assigned);}
    }
    if(webOrders&&waiterReviewAllowed()&&root.querySelector('[data-waiter-web]')){
      const pending=webOrders.filter(o=>o.catalog_order===true&&o.status==='pending');
      root.querySelector('[data-waiter-web]').innerHTML=waiterOrderCards(pending,true);root.querySelector('[data-waiter-web-count]').textContent=String(pending.length);
      root.querySelector('[data-waiter-web-active]').innerHTML=waiterOrderCards(webOrders.filter(o=>o.catalog_order===true&&['confirmed','preparing','ready'].includes(o.status)),true,'No hay pedidos web en curso.');
    }
  }
  function installWaiterStyles(){
    if($('#msWaiterStyles'))return;
    const style=document.createElement('style');style.id='msWaiterStyles';style.textContent=`
      [data-waiter-workspace]{min-width:0;color:var(--bs-body-color)}
      [data-waiter-workspace] [hidden]{display:none!important}
      .ms-waiter-header{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 12px}
      .ms-waiter-header h3{font-size:18px;margin:0;font-weight:750}
      .ms-waiter-tabs{display:grid;grid-template-columns:repeat(auto-fit,minmax(95px,1fr));gap:6px;padding:5px;border:1px solid var(--bs-border-color);border-radius:13px;margin:0 0 14px;background:var(--bs-body-bg)}
      [data-waiter-workspace] .ms-waiter-tabs button{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:5px;min-height:46px;padding:7px 5px;border-radius:9px;font-size:12px!important;color:var(--bs-body-color);font-weight:700}
      [data-waiter-workspace] .ms-waiter-tabs button[aria-pressed="true"]{background:#5b468e;color:#fff;border-color:#5b468e}
      .ms-waiter-tabs i{font-size:17px}
      [data-waiter-workspace] [data-pos-panel]>summary{display:none!important}
      [data-waiter-workspace] .ms-pos-panel form{margin-top:0!important}
      .ms-waiter-counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-bottom:12px}
      .ms-waiter-counts div,.ms-waiter-order{padding:12px;border:1px solid var(--bs-border-color);background:var(--bs-body-bg);border-radius:12px;min-width:0}
      .ms-waiter-counts strong{display:block;font-size:20px}.ms-waiter-counts small{font-size:11px}
      .ms-waiter-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:8px;margin-bottom:12px}
      .ms-waiter-filters{display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px}
      .ms-waiter-filters button[aria-pressed="true"]{background:#5b468e;color:#fff}
      .ms-waiter-order-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
      .ms-waiter-order-heading small{display:block;font-size:11px;opacity:.8;overflow-wrap:anywhere}
      .ms-waiter-order ul{padding:0;list-style:none;margin:10px 0;font-size:13px;overflow-wrap:anywhere}
      .ms-waiter-order li{padding:4px 0;border-bottom:1px solid var(--bs-border-color)}
      .ms-waiter-amount{display:block;margin:8px 0}
      .ms-waiter-review{display:flex;gap:8px;flex-wrap:wrap}
      .ms-waiter-review button{flex:1;min-height:40px}
      .ms-waiter-tables{display:grid;grid-template-columns:repeat(auto-fit,minmax(105px,1fr));gap:9px}
      .ms-waiter-tables button{padding:14px 6px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;border-radius:12px;min-height:90px}
      .ms-waiter-tables i{font-size:19px}.ms-waiter-tables small{font-size:11px}
      .ms-waiter-table-active{border-color:#5b468e!important}
      @media(max-width:360px){.ms-waiter-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}.ms-waiter-order-heading{flex-wrap:wrap}}
    `;document.head.append(style);
  }
  let waiterPollTimer=null,waiterImageObserver=null,waiterEpoch=0;
  function stopWaiterWorkspace(){waiterEpoch++;if(waiterPollTimer!==null)clearTimeout(waiterPollTimer);waiterPollTimer=null;waiterImageObserver?.disconnect();waiterImageObserver=null;}
  function startWaiterWorkspace(root,data){
    if(!root)return;stopWaiterWorkspace();installWaiterStyles();installQuickOrderStyles();
    const branch=activeBranchId,scope=erpScope(),epoch=waiterEpoch,valid=()=>epoch===waiterEpoch&&root.isConnected&&scope===erpScope()&&branch===activeBranchId&&waiterWorkspaceAllowed(data)&&currentModule==='delivery';
    const state={own:null,office:waiterReviewAllowed()?(data.orders||[]):null,refreshing:false,writing:false};root.msWaiterState=state;
    const notice=root.querySelector('[data-waiter-notice]');
    paintWaiterOrders(root,null,state.office);
    waiterImageObserver=loadCartaImages(root,valid);
    async function refresh(){
      if(!valid()||state.refreshing||state.writing)return;
      state.refreshing=true;const button=root.querySelector('[data-waiter-refresh]');button.disabled=true;
      try{
        const results=await Promise.allSettled([api('delivery','GET',undefined,'employeeHome=1'),...(waiterReviewAllowed()?[api('delivery','GET',undefined,data.kitchen?.enabled===true?'officePulse=1':'')]:[])]);
        if(!valid()||state.writing)return;
        let failed=false;
        if(results[0]?.status==='fulfilled'&&results[0].value?.scope==='own'&&String(results[0].value.branchId)===String(branch)&&Array.isArray(results[0].value.orders))state.own=results[0].value;else failed=true;
        if(waiterReviewAllowed()){if(results[1]?.status==='fulfilled'&&Array.isArray(results[1].value?.orders))state.office=results[1].value.orders;else failed=true;}
        if(!state.own)root.querySelector('[data-waiter-mine]').innerHTML='<p class="small text-muted">No se pudieron consultar tus pedidos.</p>';
        paintWaiterOrders(root,state.own,state.office);
        notice.textContent=failed?'No se pudieron actualizar todos los pedidos. Reintentá.':'';
      }catch(error){if(valid())notice.textContent='No se pudieron actualizar los pedidos.';}
      finally{state.refreshing=false;if(valid())button.disabled=false;}
    }
    root.msWaiterRefresh=refresh;
    root.addEventListener('click',async event=>{
      const button=event.target.closest('button');if(!button||button.disabled||!valid())return;
      if(button.hasAttribute('data-waiter-tab')){selectWaiterTab(root,button.dataset.waiterTab);return;}
      if(button.hasAttribute('data-waiter-filter')){filterWaiterOrders(root,button.dataset.waiterFilter);return;}
      if(button.hasAttribute('data-waiter-refresh')){await refresh();return;}
      if(button.hasAttribute('data-waiter-table')){
        const form=root.querySelector('[data-pos-form]'),field=form?.elements.roomTable;
        if(!field||![...field.options].some(o=>o.value===button.dataset.waiterTable))return;
        if(form.elements.fulfillment.value!=='local')form.querySelector('[data-pos-mode="local"]')?.click();
        if(form.elements.gastroAccountId){
          const accountField=form.elements.gastroAccountId,linked=[...accountField.options].find(o=>o.dataset.table===button.dataset.waiterTable);
          if(form.querySelector('.erp-delivery-item')&&accountField.value!==(linked?.value||'')){window.alert('Guardá o vaciá la comanda actual antes de cambiar de cuenta.');return;}
          accountField.value=linked?.value||'';syncNamedAccount(form);
        }
        field.value=button.dataset.waiterTable;field.dispatchEvent(new Event('change',{bubbles:true}));selectWaiterTab(root,'new');showPosStep(form,'menu');form.scrollIntoView?.({block:'start'});form.querySelector('[data-pos-search]')?.focus({preventScroll:true});return;
      }
      if(!button.hasAttribute('data-waiter-review')||!waiterReviewAllowed()||state.writing||state.refreshing)return;
      const id=button.dataset.waiterReview,status=button.dataset.waiterStatus;
      if(!['confirmed','cancelled'].includes(status)||!state.office?.some(o=>String(o.id)===id&&o.catalog_order===true&&o.status==='pending'))return;
      if(status==='cancelled'&&!window.confirm('¿Rechazar este pedido web?'))return;
      if(!valid()||!waiterReviewAllowed())return;
      state.writing=true;const controls=[...root.querySelectorAll('[data-waiter-review],[data-waiter-refresh]')];controls.forEach(c=>c.disabled=true);
      try{await api('delivery','PATCH',{action:'status',id,status});if(valid()){state.office=state.office.map(o=>String(o.id)===id?{...o,status}:o);paintWaiterOrders(root,state.own,state.office);notice.textContent=status==='confirmed'?'Pedido confirmado.':'Pedido rechazado.';}}
      catch(error){if(valid())notice.textContent=error.message||'No se pudo actualizar el pedido.';}
      finally{state.writing=false;if(valid()){controls.forEach(c=>c.disabled=false);await refresh();}}
    });
    async function tick(){if(!valid())return;if(!document.hidden&&gastroVisible(root)&&!state.writing&&!root.querySelector('[data-waiter-web]')?.contains(document.activeElement))await refresh();if(valid())waiterPollTimer=setTimeout(tick,30000);}
    // Initial requests are scoped to this employee and branch, never the general dashboard.
    void refresh();waiterPollTimer=setTimeout(tick,30000);
  }
  function renderDelivery(data){
    if(waiterWorkspaceAllowed(data))return waiterTabs(data);
    const salon=data.room?renderNamedAccounts(data.room)+renderRoom(data.room):'';
    const deliveryOff=gastroBusiness()&&data.deliveryEnabled===false;
    const orders=data.orders||[],customers=data.customers||[],products=data.products||[],branches=data.branches||[],summary=data.summary||{},canManage=allowed('delivery.manage');
    const customerOptions='<option value="">Cliente ocasional</option>'+customers.map(c=>'<option value="'+esc(c.id)+'">'+esc([c.name,c.last_name].filter(Boolean).join(' '))+'</option>').join('');
    const branchOptions=branches.map(b=>'<option value="'+esc(b.id)+'" '+(String(b.id)===String(activeBranchId)?'selected':'')+'>'+esc(b.name)+'</option>').join('');
    const statusLabels={pending:'Pendiente',confirmed:'Confirmado',preparing:'En preparación',ready:'Listo para despacho',out_for_delivery:'En camino',delivered:'Entregado',cancelled:'Cancelado'};
    const transitions={pending:['confirmed','cancelled'],confirmed:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['out_for_delivery','cancelled'],out_for_delivery:['delivered'],delivered:[],cancelled:[]};
    const statusOptions=order=>{
      const status=order.status,active=data.kitchen?.enabled===true&&gastroBusiness(),needs=order.requires_kitchen!==false;
      let options=[...(transitions[status]||[])];
      if(order.catalog_paid===true)options=options.filter(key=>key!=='cancelled');
      if(active&&status==='confirmed'&&!needs)options=options.filter(key=>key!=='preparing').concat('ready');
      if(active&&needs&&!allowed('delivery.kitchen'))options=options.filter(key=>!['preparing','ready'].includes(key));
      if(status==='ready'&&localFulfillment(order.address))options=options.filter(key=>key!=='out_for_delivery');
      return [status,...options].map(key=>'<option value="'+key+'" '+(status===key?'selected':'')+'>'+statusLabels[key]+'</option>').join('');
    };
    const orderAlertNow=Date.now(),delayedOrders=orders.filter(o=>orderNeedsAttention(o,orderAlertNow));
    const itemRows=[...orders].sort((a,b)=>Number(orderNeedsAttention(b,orderAlertNow))-Number(orderNeedsAttention(a,orderAlertNow))).map(order=>{
      const items=Array.isArray(order.items)?order.items:[];
      const summaryItems=items.map(item=>esc(item.description)+' × '+Number(item.quantity)).join(', ');
      const web=order.catalog_order===true,paid=order.catalog_paid===true;
      const payment='<small class="d-block text-muted">'+(web?'Pedido web':'Pedido interno')+(orderCanBeCollected(order)?' · '+esc(orderPaymentMethod(order)):'')+'</small>'+(orderCanBeCollected(order)?'<span class="badge '+(paid&&!order.catalog_reversed?'bg-success':'bg-secondary')+'">'+(order.catalog_reversed?'Cobro revertido':paid?'Cobrado':'Sin cobro registrado')+'</span>':'');
      const mapLink=order.delivery_latitude!==null&&order.delivery_latitude!==undefined&&order.delivery_longitude!==null&&order.delivery_longitude!==undefined?'https://www.google.com/maps?q='+encodeURIComponent(Number(order.delivery_latitude)+','+Number(order.delivery_longitude)):'';
      const collect=orderPaymentControls(order,canManage);
      return '<tr data-order-origin="'+(web?'web':'internal')+'"><td><strong>'+esc(order.daily_order_number||order.order_number)+'</strong>'+payment+(orderNeedsAttention(order,orderAlertNow)?'<small class="d-block text-warning">Más de 24 h · Revisar</small>':'')+(order.scheduled_for?'<strong class="d-block">Programado · '+new Date(order.scheduled_for).toLocaleString('es-PY',{timeZone:'America/Asuncion'})+'</strong>':'')+'<small class="d-block text-muted">'+new Date(order.created_at).toLocaleString('es-PY')+'</small></td><td>'+esc(order.recipient_name)+'<small class="d-block text-muted">'+esc(order.phone||'')+'</small></td><td>'+esc(order.address)+'<small class="d-block text-muted">'+esc(order.branch_name||'')+'</small>'+(mapLink?'<a class="d-inline-block small mt-1" href="'+mapLink+'" target="_blank" rel="noopener noreferrer">Abrir ubicación GPS ↗</a>':'')+'</td><td>'+esc(summaryItems)+'</td><td><strong>'+money(order.total)+'</strong></td><td>'+(canManage?'<select class="form-select form-select-sm mb-1" data-delivery-status="'+esc(order.id)+'">'+statusOptions(order)+(order.status==='ready'&&localFulfillment(order.address)?'<option value="delivered">Entregado</option>':'')+'</select><button class="btn btn-sm btn-outline-primary" type="button" data-delivery-update="'+esc(order.id)+'">Actualizar estado</button>':'<span class="badge bg-secondary">'+esc(statusLabels[order.status]||order.status)+'</span>')+collect+orderTicketButton(order.id)+'</td></tr>';
    }).join('');
    const form=canManage&&gastroBusiness()?renderQuickOrder(data):canManage?'<article class="panel settings-card mb-3"><h3>'+(gastroBusiness()?'Registrar pedido en caja':'Crear pedido de entrega')+'</h3><p class="text-muted small">Registrá el nombre del cliente, la sucursal y los artículos. El pedido comienza en estado Pendiente; todavía no descuenta existencias ni registra una venta.</p><form data-erp-form="delivery" class="row g-3"><input type="hidden" name="idempotencyKey" value="'+newIdempotencyKey()+'"><div class="col-md-4"><label class="form-label">Cliente</label><select class="form-select" name="customerId">'+customerOptions+'</select></div><div class="col-md-4"><label class="form-label">Nombre del cliente *</label><input class="form-control" name="recipientName" minlength="2" maxlength="120" required></div><div class="col-md-4"><label class="form-label">Teléfono (opcional)</label><input class="form-control" name="phone" type="tel" maxlength="60"></div>'+(gastroBusiness()?'<div class="col-md-6"><label class="form-label">Modalidad</label><select class="form-select" name="fulfillment">'+(deliveryOff?'':'<option value="delivery">Delivery</option>')+'<option value="local">Consumo en el local</option><option value="pickup">Retiro en el local</option></select>'+(deliveryOff?'<small class="text-muted">Servicio de delivery desactivado.</small>':'')+'</div>':'')+'<div class="col-md-6" data-order-address '+(deliveryOff?'hidden':'')+'><label class="form-label">Dirección de entrega *</label><input class="form-control" name="address" maxlength="250" '+(deliveryOff?'disabled':'required')+'></div><div class="col-md-3"><label class="form-label">Sucursal que prepara</label><select class="form-select" name="branchId" required>'+branchOptions+'</select></div><div class="col-md-3"><label class="form-label">Fecha programada</label><input class="form-control" name="scheduledFor" type="datetime-local"></div><div class="col-12"><div class="d-flex justify-content-between align-items-center mb-2"><strong>Artículos del pedido</strong><button type="button" class="btn btn-sm btn-outline-bakery" data-erp-add-row="delivery">Agregar artículo</button></div>'+orderScannerPanel(data)+'<div id="erpDeliveryItems">'+deliveryItemRow()+'</div></div><div class="col-md-3" data-order-delivery-fee '+(deliveryOff?'hidden':'')+'><label class="form-label">Costo de envío (Gs.)</label><input class="form-control" name="deliveryFee" type="number" min="0" step="1" value="0" '+(deliveryOff?'disabled':'')+'></div>'+(allowed('delivery.discount')?'<div class="col-md-3"><label class="form-label">Descuento (Gs.)</label><input class="form-control" name="discount" type="number" min="0" step="1" value="0"></div>':'')+'<div class="col-md-3"><label class="form-label">Método de pago</label><select class="form-select" name="paymentMethod"><option value="">A definir</option><option value="Efectivo">Efectivo</option><option value="Transferencia">Transferencia</option><option value="Tarjeta">Tarjeta</option><option value="QR">QR</option></select></div><div class="col-md-3"><label class="form-label">Observaciones</label><input class="form-control" name="notes" maxlength="1000"></div><div class="col-12"><button class="btn btn-bakery" type="submit">Registrar pedido</button></div></form></article>':'';
    const events=(data.events||[]).slice(0,30).map(event=>'<tr><td>'+new Date(event.created_at).toLocaleString('es-PY')+'</td><td>'+esc(event.order_number||'Pedido')+'</td><td>'+esc(event.event_type)+'</td><td>'+esc(event.actor_name||'Sistema')+'</td><td><small>'+esc(JSON.stringify(event.details||{}))+'</small></td></tr>').join('');
    const dispatchPanel=directOrdersPage&&gastroBusiness()?'':renderDeliveryDispatch(data)+(data.dispatchNotice?'<div class="alert alert-warning small" role="status">'+esc(data.dispatchNotice)+'</div>':'');
    if(gastroBusiness()&&directOrdersPage)return (data.kitchen?.enabled===true?renderGastroCashier(data,form):form+(delayedOrders.length?'<div class="alert alert-warning py-2" role="status">Pedidos con más de 24 h: '+delayedOrders.length+'</div>':''))+salon+renderCompactOrderHistory(orders,canManage,statusLabels,statusOptions)+renderPreparationSettings({available:data.kitchen?.enabled===true},'cashier');
    return salon+renderGastroCashier(data)+(delayedOrders.length?'<div class="alert alert-warning py-2" role="status">Pedidos con más de 24 h: '+delayedOrders.length+'</div>':'')+(catalogOwner()?'<div class="mb-3"><button type="button" class="btn btn-outline-bakery" data-open-catalog><i class="bi bi-shop"></i> Configurar mi catálogo</button></div>':'')+'<div class="row g-3 mb-3"><div class="col-6 col-xl-3"><article class="panel settings-card"><small class="text-muted">Pendientes</small><h3 class="mb-0">'+Number(summary.pending||0)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card"><small class="text-muted">En preparación</small><h3 class="mb-0">'+Number(summary.inPreparation||0)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card"><small class="text-muted">En camino</small><h3 class="mb-0">'+Number(summary.inRoute||0)+'</h3></article></div><div class="col-6 col-xl-3"><article class="panel settings-card"><small class="text-muted">Entregados</small><h3 class="mb-0">'+Number(summary.delivered||0)+'</h3></article></div></div>'+form+dispatchPanel+'<article class="panel settings-card"><div class="panel-heading"><div><h3>Seguimiento de pedidos</h3><p>Pedidos de la web y los registrados en el sistema, en un solo lugar.</p></div><label class="small">Origen <select class="form-select form-select-sm" data-delivery-origin-filter><option value="all">Todos</option><option value="web">Web</option><option value="internal">Sistema</option></select></label></div><div class="table-responsive"><table class="table data-table align-middle"><thead><tr><th>PEDIDO</th><th>DESTINATARIO</th><th>DIRECCIÓN / SUCURSAL</th><th>ARTÍCULOS</th><th>TOTAL</th><th>ESTADO / ACCIÓN</th></tr></thead><tbody>'+itemRows+'</tbody></table></div>'+(orders.length?'':'<p class="text-muted small mb-0">Todavía no hay pedidos registrados.</p>')+'</article><article class="panel settings-card mt-3"><h3>Historial de movimientos de entrega</h3><div class="table-responsive"><table class="table data-table align-middle"><thead><tr><th>FECHA</th><th>PEDIDO</th><th>EVENTO</th><th>USUARIO</th><th>DETALLE</th></tr></thead><tbody>'+events+'</tbody></table></div>'+(events?'':'<p class="text-muted small mb-0">Todavía no hay eventos de entrega.</p>')+'</article>';
  }
  const workKinds={barberias_peluquerias:'offer visit',centros_estetica:'offer visit pack',empresas_servicios:'offer visit',talleres_mecanicos:'job',reparacion_celulares_computadoras:'job',tiendas_ropa_calzados:'variant',farmacias:'batch',electronica_tecnologia:'serial',ferreterias:'terms list',distribuidoras:'terms account route',comercios_generales:'account',otro_rubro:'account'};
  const workLabels={account:'Precio por cliente',customer:'Cliente',delivered:'Entregas',returned:'Devoluciones',collected:'Cobros rendidos en Gs.',offer:'Servicio',visit:'Turno',pack:'Paquete',job:'Orden de trabajo',variant:'Variante',batch:'Lote',serial:'Equipo',terms:'Precio mayorista',list:'Lista de materiales',route:'Ruta de reparto',alias:'Nombre público del profesional',duration:'Minutos',online:'Ofrecer en el catálogo',guest:'Nombre',phone:'Teléfono',model:'Modelo',diagnosis:'Diagnóstico',parts:'Repuestos',cost:'Costo de repuestos',labor:'Mano de obra',warranty:'Garantía',photo:'Foto privada',title:'Nombre',total:'Total en Gs.',sessions:'Sesiones',detail:'Detalle',address:'Dirección o zona',recurrence:'Frecuencia acordada',color:'Color',size:'Talle',lot:'Número de lote',presentation:'Presentación',laboratory:'Laboratorio',prescription:'Requiere receta',minimum:'Desde cuántas unidades',price:'Precio por unidad',installments:'Cuotas',date:'Fecha',time:'Hora de Paraguay',active:'Activo',working:'En curso',ready:'Listo',done:'Finalizado',cancelled:'Cancelado',session:'Sesión',share:'Enlace privado',new:'Alta',book:'Reserva',link:'Venta vinculada',edit:'Presupuesto',move:'Reprogramación',cancel:'Cancelación'};
  async function workPhoto(file){
    const img=await createImageBitmap(file),c=document.createElement('canvas'),ratio=Math.min(1,850/Math.max(img.width,img.height));
    c.width=Math.round(img.width*ratio);c.height=Math.round(img.height*ratio);
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);img.close();
    const photo=c.toDataURL('image/jpeg',.65);
    if(photo.length>320000)throw Error('Elegí una foto más pequeña.');
    return photo;
  }
  async function workPanel(content,industry){
    if(!workKinds[industry])return;
    const scope=erpScope(),branch=activeBranchId,root=document.createElement('article');
    const valid=()=>root.isConnected&&scope===erpScope()&&branch===activeBranchId;
    root.className='panel settings-card mb-3';content.prepend(root);
    root.style.cssText='min-width:0;overflow-wrap:anywhere;display:block';
    const heading=!user()?.isPlatformAdmin&&!user()?.is_platform_admin?({barberias_peluquerias:'Agenda de turnos',centros_estetica:'Agenda y tratamientos',empresas_servicios:'Agenda de servicios',talleres_mecanicos:'Órdenes de trabajo',reparacion_celulares_computadoras:'Órdenes de trabajo'}[industry]||'Operación del negocio'):'Operación del negocio';
    root.innerHTML='<h3>'+esc(heading)+'</h3><div role="status">Cargando…</div><div class="work-body"></div>';
    const out=root.querySelector('[role=status]'),body=root.lastElementChild;
    let board,busy=false;
    const btn=(op,label)=>`<button class="btn btn-outline-primary btn-sm" type="button" data-work="${op}">${label}</button>`;
    const select=(key,label,items)=>`<label class="d-block my-2">${label}<select class="form-select" name="${key}" required><option value="">Elegí una opción</option>${items.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select></label>`;
    const numeric='duration total sessions cost labor installments minimum price delivered returned collected'.split(' ');
    function fields(keys,d={}){
      return keys.split(' ').filter(Boolean).map(k=>{
        const t=numeric.includes(k)?'number':['date','time'].includes(k)?k:k==='photo'?'file':['online','prescription'].includes(k)?'checkbox':k==='phone'?'tel':'text';
        if(t==='checkbox')return `<label class="d-block my-2"><input type="checkbox" name="${k}"> ${workLabels[k]}</label>`;
        return `<label class="d-block my-2">${workLabels[k]}<input class="form-control" type="${t}" name="${k}" value="${esc(d[k]??(['cost','labor','delivered','returned','collected'].includes(k)?0:''))}" ${t==='file'?'accept="image/*"':''} ${t==='number'?'min="'+(k==='duration'?5:['cost','labor','delivered','returned','collected'].includes(k)?0:1)+'"':''} ${['photo','detail','diagnosis','parts','warranty','address','recurrence'].includes(k)?'':'required'}></label>`;
      }).join('');
    }
    const form=(op,k,html,label)=>`<details class="my-2"><summary class="fw-semibold py-2">${label}</summary><form data-task="${op}" data-kind="${k}">${html}<button class="btn btn-primary" type="submit">Guardar</button></form></details>`;
    function create(k){
      const {owner,staff,entries,products,principal,sector}=board;
      if(!board.canWrite||(!owner&&['account','offer','terms','batch','variant','pack'].includes(k)))return '';
      let html=['variant','batch'].includes(k)?'<p>Usá un producto distinto por cada variante o lote para mantener las existencias separadas.</p>':'';
      if(['account','offer','terms','variant','batch','serial'].includes(k))html+=select('product','Producto o servicio',products.map(p=>[p.id,p.name+' · '+money(p.sale_price)]));
      if(owner&&['offer','job','pack','serial','route','list'].includes(k))html+=select('staff','Responsable',staff.map(p=>[p.id,p.name]));
      if(k==='visit')html+=select('offer','Servicio y profesional',entries.filter(e=>e.kind==='offer'&&e.status==='active').map(e=>[e.id,e.data.title+' · '+e.data.alias]));
      if(k==='account')html+=select('customer','Cliente',(cache.customers?.customers||[]).filter(x=>x.active!==false).map(x=>[x.id,x.name]));
      const keys={account:'price',offer:'alias duration'+(principal&&sector!=='empresas_servicios'?' online':''),visit:'guest phone date time'+(sector==='empresas_servicios'?' address recurrence detail photo':''),job:'guest model phone',pack:'title guest phone total sessions detail',serial:'guest phone serial warranty total installments detail',terms:'minimum price',batch:'lot presentation laboratory prescription',variant:'size color',route:'title address detail',list:'title detail'};
      return form('new',k,html+fields(keys[k]),'+ '+workLabels[k]);
    }
    const when=v=>new Date(v).toLocaleString('es-PY',{timeZone:'America/Asuncion',dateStyle:'short',timeStyle:'short'});
    function card(e){
      const k=e.kind,d=e.data,p=board.products.find(x=>x.id===e.product_id),paid=e.history.reduce((n,h)=>n+Number(h.amount||0),0);
      const heading=[workLabels[k]+' #'+e.number,d.guest,d.title,d.alias,d.color,d.size,d.lot,e.starts_at&&when(e.starts_at),workLabels[e.status]].filter(Boolean).join(' · ');
      let html=Object.entries(d).filter(([key,v])=>v&&key!=='offer'&&key!=='title').map(([key,v])=>'<div>'+workLabels[key]+' · '+esc(key==='customer'?(cache.customers?.customers||[]).find(x=>x.id===v)?.name||'Ficha privada':v===true?'Sí':numeric.includes(key)&&['cost','labor','total','price'].includes(key)?money(v):v)+'</div>').join('');
      if(p)html+='Stock · '+esc(p.stock)+' '+esc(p.unit||'');
      if(d.address)html+='<p><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(d.address)+'">Abrir en Maps</a></p>';
      if(d.total)html+='<p>Ventas vinculadas '+money(paid)+' · Resta vincular '+money(d.total-paid)+'</p>';
      if(k==='pack')html+='<p>Sesiones usadas · '+e.history.filter(h=>h.event==='session').length+' de '+d.sessions+'</p>';
      if(e.photo)html+=btn('photo','Ver foto');
      if(board.canWrite&&!['done','cancelled'].includes(e.status)&&(board.owner||!['account','terms','batch','variant','offer','pack'].includes(k))){
        if(k==='route')html+=form('edit',k,fields('delivered returned collected',d),'Rendición de recorrido · Sin movimiento de caja');
        if(k==='job')html+=form('edit',k,fields('diagnosis parts cost labor warranty photo',d),'Diagnóstico y presupuesto');
        if(k==='visit'&&e.status==='active')html+=form('move',k,fields('date time'),'Reprogramar');
        if(d.total>paid&&board.sales.length)html+=form('link',k,select('sale','Venta ya registrada',board.sales.map(s=>[s.id,s.sale_number+' · '+money(s.total)])),'Vincular venta sin duplicar ingreso');
        html+='<div class="d-flex flex-wrap gap-2 my-2">';
        if(['visit','job'].includes(k))html+=btn('share','Generar enlace privado');
        if(k==='pack')html+=btn('session','Registrar sesión');
        if(['visit','job','serial','route','list'].includes(k)){
          if(e.status==='active')html+=btn('working','Iniciar');
          if(e.status==='working')html+=btn('ready','Listo');
          html+=btn('done','Finalizar');
        }
        html+=btn('cancelled','Cancelar registro')+'</div>';
      }
      return `<details data-entry="${e.id}" class="border-top py-2"><summary>${esc(heading)}</summary>${html}<small>${e.history.map(h=>esc(when(h.at)+' · '+(workLabels[h.event]||h.event)+(h.ticket?' '+h.ticket+' '+(h.amount?money(h.amount):'anulada'):''))).join('<br>')}</small></details>`;
    }
    async function refresh(){
      const next=await api('sales','GET',undefined,'sector=1');
      if(!valid()||next.sector!==industry)return;
      board=next;
      body.innerHTML=workKinds[industry].split(' ').map(create).join('')+'<input type="search" class="form-control my-2" placeholder="Buscar por cliente, fecha o número" aria-label="Buscar registros"><div></div>';
      const search=body.querySelector('input[type=search]');
      const draw=()=>{body.lastElementChild.innerHTML=board.entries.filter(e=>(JSON.stringify(e.data)+' '+e.number+' '+(e.starts_at?when(e.starts_at):'')).toLowerCase().includes(search.value.toLowerCase())).map(card).join('')||'<small>Sin registros</small>';};
      search.oninput=draw;draw();
    }
    async function save(el){
      if(!valid()||busy||!board)return;
      busy=true;if(clientV1())root.dataset.submitting='true';out.textContent='Procesando…';
      try{
        const entry=board.entries.find(e=>e.id===el.closest('[data-entry]')?.dataset.entry);
        const action=el.dataset.task||el.dataset.work,k=entry?.kind||el.dataset.kind;
        if(action==='photo'){
          const r=await api('sales','GET',undefined,'sector=1&photo='+entry.id);
          if(valid()){const img=document.createElement('img');img.src=r.photo;img.style.maxWidth='100%';el.replaceWith(img);out.textContent='';}return;
        }
        if(['share','done','cancelled','session','link'].includes(action)&&!confirm(action==='share'?'El enlace anterior dejará de funcionar. ¿Continuar?':'¿Confirmás esta acción?')){out.textContent='';return;}
        const status=['working','ready','done','cancelled'].includes(action)?action:undefined;
        const payload={kind:k,id:entry?.id,revision:entry?.revision,op:status?'status':action,status,requestId:el.dataset.req||=crypto.randomUUID(),data:{}};
        if(el.tagName==='FORM'){
          for(let [key,value] of new FormData(el)){
            if(key==='photo'){if(value.size)payload.data.photo=await workPhoto(value);continue;}
            if(['sale','date','time','product','staff'].includes(key))payload[key]=value;
            else payload.data[key]=numeric.includes(key)?Number(value):['online','prescription'].includes(key)?true:value;
          }
          if(k==='job'&&action==='new')Object.assign(payload.data,{cost:0,labor:0});
        }
        if(action==='share')payload.key=el.dataset.privateKey||=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');
        if(!valid())return;
        await api('sales','POST',payload,'sector=1');
        clientDrafts.delete(el);if(!valid())return;
        out.textContent='Guardado.';
        if(action==='share'){
          const url=location.origin+'/catalogo.html?businessId='+encodeURIComponent(user().businessId||user().business_id)+'#seguimiento='+entry.id+'.'+payload.key;
          const d=entry.data,phone=d.phone.replace(/^0/,'595');
          const msg=[d.title,d.diagnosis,d.parts,d.total?money(d.total):'',url].filter(Boolean).join('\n');
          out.innerHTML=`<input readonly class="form-control" value="${esc(url)}"><a target="_blank" rel="noopener noreferrer" href="https://wa.me/${phone}?text=${encodeURIComponent(msg)}">Compartir por WhatsApp</a>`;
        }
        await refresh();
      }catch(err){out.textContent=err.message||'Revisá los datos.';}
      finally{busy=false;delete root.dataset.submitting;out.scrollIntoView({block:'nearest'});}
    }
    root.onsubmit=e=>{e.preventDefault();e.stopPropagation();void save(e.target);};
    root.onclick=e=>{const button=e.target.closest('[data-work]');if(button)void save(button);};
    try{await refresh();out.textContent='';}catch(err){out.textContent=err.message;return;}
    if(!valid()||!board||!/(terms|account)/.test(workKinds[industry]))return;
    for(const form of content.querySelectorAll('form[data-erp-form="sales"]')){
      const price=row=>{
        if(!valid()||form.dataset.quoteId||!row)return;
        const id=row.querySelector('[name=productId]').value;
        const customer=form.elements.customerId.value;
        const rules=board.entries.filter(e=>e.product_id===id&&e.status==='active');
        const rule=(rules.find(e=>e.kind==='account'&&e.data.customer===customer)||rules.find(e=>e.kind==='terms'))?.data;
        if(!rule&&!row.dataset.customerPricing)return;
        row.dataset.customerPricing=rule?'yes':'';
        row.querySelector('[name=unitPrice]').value=rule&&Number(row.querySelector('[name=quantity]').value)>=rule.minimum?rule.price:board.products.find(p=>p.id===id)?.sale_price;
        saleBreakdown(form);
      };
      for(const ev of ['input','change'])form.addEventListener(ev,e=>{if(e.target.name==='customerId')form.querySelectorAll('.erp-sale-item').forEach(price);if(['productId','quantity'].includes(e.target.name))queueMicrotask(()=>price(e.target.closest('.erp-sale-item')));});
      form.querySelectorAll('.erp-sale-item').forEach(price);
    }
  }
  function renderModule(module,data){
    if(module==='products')return renderProducts(data);
    if(module==='sales')return thermalPanel(data,module)+renderSales(data);
    if(module==='inventory')return renderInventory(data);
    if(module==='customers'||module==='suppliers')return renderContacts(module,data);
    if(module==='purchases')return renderPurchases(data);
    if(module==='recipes')return renderRecipes(data);
    if(module==='production')return renderProduction(data);
    if(module==='cash')return renderCash(data);
    if(module==='reports')return renderReports(data);
    if(module==='receivables')return renderReceivables(data);
    if(module==='branches')return renderBranches(data);
    if(module==='delivery')return (waiterWorkspaceAllowed(data)?'':thermalPanel(data,module))+renderDelivery(data);
    return '<p class="text-muted">Módulo no disponible.</p>';
  }
  function applyExperience(content=$('#erpContent')){
    if(!content)return;
    const u=user(),level=u?.isPlatformAdmin||u?.is_platform_admin?'complete':document.body.dataset.msExperience||'complete';
    const secondary=new Map([['Historial de pagos','simple'],['Mayores saldos pendientes','intermediate'],['Auditoría de cuentas por cobrar','intermediate'],['Historial de movimientos de entrega','simple'],['Sesiones de caja','simple'],['Registrar sucursal','simple']]);
    // Private client panels only: preserve their actual forms, permissions and data.
    const clientView=u&&!u.isPlatformAdmin&&!u.is_platform_admin&&document.body.hasAttribute('data-ms-client-session')&&!document.body.classList.contains('admin-support-mode');
    if(clientView){
      for(const name of ['Historial de ventas','Historial de compras','Historial de inventario','Historial de deudas','Movimientos recientes'])secondary.set(name,'simple');
      for(const name of ['Presupuestos pendientes','Gastos de esta sucursal'])secondary.set(name,'intermediate');
      for(const detail of content.querySelectorAll('details.panel')){
        const summary=detail.querySelector(':scope > summary');if(!summary)continue;
        const label=summary.dataset.msCanonicalHeading||summary.textContent.trim();summary.dataset.msCanonicalHeading=label;
        if(label!=='Comisiones por vendedor')continue;
        if(detail.dataset.experienceLevel!==level){detail.dataset.experienceLevel=level;detail.open=level==='complete';}
      }
    }
    const targets=Array.from(content.querySelectorAll('article > h3')).map(heading=>({target:heading.parentElement,label:heading.dataset.msCanonicalHeading||heading.textContent.trim(),threshold:secondary.get(heading.dataset.msCanonicalHeading||heading.textContent.trim())})).filter(entry=>entry.threshold);
    const exports=content.querySelector('#erpExportCsv')?.parentElement;if(exports)targets.push({target:exports,label:'Exportar informe',threshold:'intermediate'});
    for(const {target,label,threshold} of targets){
      const heading=target.querySelector(':scope > h3');if(heading)heading.dataset.msCanonicalHeading=label;
      let wrap=target.parentElement;
      if(!wrap.classList.contains('ms-experience-details')){
        wrap=document.createElement('details');wrap.className='ms-experience-details';
        const summary=document.createElement('summary');summary.textContent=label;wrap.appendChild(summary);target.before(wrap);wrap.appendChild(target);
      }
      const collapsed=level==='simple'||(level==='intermediate'&&threshold==='intermediate');
      if(wrap.dataset.level!==level){wrap.open=!collapsed;wrap.dataset.level=level;}
      wrap.classList.toggle('ms-experience-expanded',!collapsed);
    }
  }
  window.addEventListener('mattsystem:experience-changed',()=>applyExperience());
  async function loadModule(module){
    if(tvMode?.kind==='kitchen'&&(module!=='delivery'||!tvValid()))closeTvMode();
    const activePos=$('#erpContent [data-pos-form]');
    if(module==='delivery'&&activePos?.isConnected&&activePos.dataset.posDirty==='true'&&activePos.dataset.submitting!=='true'&&String(activePos.elements?.branchId?.value||'')===String(activeBranchId))return;
    window.MattsystemBarcodeCamera?.close();closePosOptions();stopGastroPulse();stopWaiterWorkspace();
    if(!canModule(module))return;
    const content=$('#erpContent');if(!content)return;
    markActiveModule(module);
    const scope=erpScope(),branch=activeBranchId,revision=++erpLoadRevision;
    const fresh=()=>revision===erpLoadRevision&&scope===erpScope()&&branch===activeBranchId;
    const next={...cache},jobs=[];
    content.innerHTML='<p class="text-muted">Cargando '+esc(moduleTitle(module).toLowerCase())+'…</p>';
    try{
      if(module==='delivery'&&(directDispatchPage||dispatchOnly())&&!deliveryKitchenView){
        const board=await api('delivery','GET',undefined,'dispatch=1');if(!fresh()||!canModule('delivery'))return;
        content.innerHTML=renderDeliveryDispatch({dispatchBoard:board});return;
      }
      if(module==='delivery'&&(kitchenOnly()||deliveryKitchenView)){
        const data=await api('delivery','GET',undefined,'kitchen=1');if(!fresh()||!canModule('delivery'))return;
        if(tvMode?.kind==='kitchen'&&data.enabled!==true)closeTvMode();
        content.innerHTML=renderKitchenBoard(data);if(data.enabled===true)tvKitchenUpdate();startGastroPulse(data,true);return;
      }
      const fetchModule=key=>jobs.push(api(key).then(result=>{next[key]={...(next[key]||{}),...result};}));
      if(canRead(module)&&!(module==='receivables'&&next.receivables))fetchModule(module);
      // Inventory and recipes use the product list in their own branch-scoped response.
      if(['sales','purchases','production'].includes(module)&&canLoadProducts())jobs.push(api(module,'GET',undefined,'productOptions=1').then(result=>{next[module]={...(next[module]||{}),products:result.products||[],scannerEnabled:result.scannerEnabled===true};}));
      if(['sales','purchases'].includes(module)&&canModule('customers')&&!next.customers)fetchModule('customers');
      if(module==='purchases'&&canModule('suppliers')&&!next.suppliers)fetchModule('suppliers');
      if(['sales','delivery'].includes(module)&&user()?.isPlatformAdmin!==true&&user()?.is_platform_admin!==true)jobs.push(window.PanaderiaAuth.api('/api/business/thermal-print?kind='+(module==='sales'?'sale':'order'),{method:'GET'}).then(result=>{next[module]={...(next[module]||{}),thermalPrinting:result};}).catch(()=>{next[module]={...(next[module]||{}),thermalPrinting:{enabled:false}};}));
      await Promise.all(jobs);
      if(!fresh()||!canModule(module))return;
      if(module==='delivery'&&gastroBusiness()&&(allowed('delivery.manage')||allowed('delivery.waiter'))&&!user()?.isPlatformAdmin&&!user()?.is_platform_admin){
        try{
          const carta=await api('delivery','GET',undefined,'carta=1');
          if(!fresh())return;
          if(!Array.isArray(carta?.details))throw new Error('No se pudo verificar la carta.');
          next.delivery={...(next.delivery||{}),posMenuDetails:carta.details,posMenuReady:true,posMenuNotice:''};
        }catch(error){
          if(!fresh())return;
          next.delivery={...(next.delivery||{}),posMenuDetails:[],posMenuReady:false,posMenuNotice:error.message||'No se pudo verificar la carta. Actualizá la pantalla.'};
        }
      }
      if(module==='delivery'&&gastroBusiness()&&canDeliveryOffice()&&!directOrdersPage&&!next.delivery?.room?.waiter){
        try{const board=await api('delivery','GET',undefined,'dispatch=1');next.delivery={...(next.delivery||{}),dispatchBoard:board,dispatchNotice:''};}
        catch(error){next.delivery={...(next.delivery||{}),dispatchBoard:null,dispatchNotice:error.message||'No se pudo cargar el panel de repartos.'};}
      }else if(module==='delivery'&&next.delivery){next.delivery={...next.delivery,dispatchBoard:null,dispatchNotice:''};}
      if(!fresh()||!canModule(module))return;
      cache=next;content.innerHTML=renderModule(module,module==='delivery'?{...(cache[module]||{}),catalogSettings:catalogOwner()?next.catalogSettings:null}:cache[module]||{});applyExperience(content);
      if(module==='delivery'&&content.querySelector('[data-pos-form]'))installQuickOrderStyles();
      if(module==='delivery'&&content.querySelector('[data-waiter-workspace]'))startWaiterWorkspace(content.querySelector('[data-waiter-workspace]'),cache.delivery);
      else if(module==='delivery'&&content.querySelector('[data-pos-form]'))loadCartaImages(content.querySelector('[data-pos-form]'),()=>fresh()&&content.querySelector('[data-pos-form]')?.isConnected&&currentModule==='delivery');
      if(module==='sales'&&typeof pendingSales==='function'){renderOnlineSalePending();void pendingSales(true);}
      if(module==='sales'&&typeof workPanel==='function')void workPanel(content,user()?.businessConfig?.industry);
      if(module==='cash'&&cache.cash?.branchId===branch&&Array.isArray(cache.cash.sessions))void refreshShift(cache.cash);
      else if(['sales','delivery'].includes(module)&&shiftAvailable()){showShift();void refreshShift();}
      if(module==='sales'){
        for(const form of content.querySelectorAll('form[data-erp-form="sales"]')){
          saleBreakdown(form);
          for(const ev of ['input','change','click'])form.addEventListener(ev,refreshSale);
        }
      }
      if(module==='delivery'){if(cartaOrderShortcut){const shortcut=cartaOrderShortcut;cartaOrderShortcut=null;if(shortcut.scope===erpScope()&&shortcut.branch===activeBranchId&&directOrdersPage&&!directKitchenPage&&!directDispatchPage&&cartaCanOrder()){const panel=content.querySelector('[data-pos-panel]');if(panel){selectWaiterTab(content.querySelector('[data-waiter-workspace]'),'new');panel.open=true;const form=panel.querySelector('[data-pos-form]');if(form)showPosStep(form,'menu');panel.scrollIntoView?.({block:'start'});if(shortcut.product){const product=[...panel.querySelectorAll('[data-pos-product]')].find(btn=>btn.dataset.posProduct===shortcut.product);if(product&&!product.disabled)product.click();else window.alert('El producto ya no está disponible.');}else panel.querySelector('[name="recipientName"]')?.focus({preventScroll:true});}}}refreshCatalogDesignPreview(content.querySelector('[data-erp-form="catalog-settings"]'));if(next.delivery?.kitchen?.enabled&&!content.querySelector('[data-waiter-workspace]'))startGastroPulse(next.delivery,false);}
    }catch(error){if(fresh()&&tvMode?.kind==='kitchen')tvKitchenUpdate(error);if(fresh())content.innerHTML='<div class="alert alert-danger">'+esc(error.message||'No se pudo cargar el módulo.')+'</div>'+(module==='delivery'&&deliveryKitchenView&&canDeliveryOffice()?'<button type="button" class="btn btn-outline-bakery" data-kitchen-return>Volver a pedidos</button>':'');}
  }
  async function activate(user){
    if(!ensureUi())return;
    const scope=erpScope(),activation=++erpActivationRevision;
    const fresh=()=>activation===erpActivationRevision&&scope===erpScope();
    if(scope!==erpSessionScope){if(tvMode&&!tvValid())closeTvMode();stopWaiterWorkspace();clearShift();cartaRevision++;cartaData=null;cartaDataScope=null;closeCartaPresentation();$('#cartaPageContent')?.replaceChildren();stopGastroPulse();gastroSound=false;deliveryKitchenView=directKitchenPage;erpSessionScope=scope;erpLoadRevision++;cache={};activeBranchId='';branchChoices=[];const content=$('#erpContent');if(content)content.replaceChildren();const select=$('#erpBranchSelect');if(select)select.replaceChildren();}
    receivablesEnabled=false;
    if(user){
      try{
        let result;
        try{result=await api('branches');}
        catch(error){
          // Single-branch cash operation does not require contracting branch
          // administration. Cash exposes only the already-authorized context.
          if(canModule('cash'))result=await window.PanaderiaAuth.api('/api/business/erp?module=cash');
          else{const authorized=Object.keys(labels).find(key=>!['branches','receivables'].includes(key)&&canModule(key));if(!authorized)throw error;result=await window.PanaderiaAuth.api('/api/business/erp?module='+encodeURIComponent(authorized)+'&branchContext=1');}
        }
        if(!fresh())return;
        branchChoices=result.branches||[];
        if(!branchChoices.some(b=>String(b.id)===String(activeBranchId)))activeBranchId=String(result.activeBranchId||branchChoices[0]?.id||'');
        const select=$('#erpBranchSelect');
        if(select){select.innerHTML=branchChoices.map(b=>'<option value="'+esc(b.id)+'">'+esc(b.name)+(b.is_main?' · Principal':'')+'</option>').join('')+(manager()?'<option value="all">Todas las sucursales · Consolidado</option>':'');select.value=activeBranchId;select.hidden=branchChoices.length<2&&!manager();}
      }catch(error){if(!fresh())return;branchChoices=[];activeBranchId='';}
      if(typeof CustomEvent==='function'&&typeof window.dispatchEvent==='function')window.dispatchEvent(new CustomEvent('mattsystem:client-branch-ready'));
    }
    syncNavigation();
    if(user&&user.isPlatformAdmin!==true&&user.businessId&&(user.license?.isTrial!==true||user.license.modules?.includes('receivables'))){
      try{const result=await api('receivables');if(!fresh())return;cache.receivables=result;receivablesEnabled=true;}
      catch(error){if(!fresh())return;delete cache.receivables;receivablesEnabled=false;}
    }
    if(!fresh())return;
    syncNavigation();renderTabs();syncRequestControls();
    if(shiftAvailable())void refreshShift();else clearShift();
    window.dispatchEvent(new CustomEvent('panaderia:business-addons-ready',{detail:{modules:receivablesEnabled?['receivables']:[],userId:user?.id||'',businessId:user?.businessId||'',licenseCode:user?.license?.code||''}}));
    if(user&&canModule(currentModule)&&($('#erpContent')?.closest('#licensedModuleContent')||$('#page-erp')?.classList.contains('active')))loadModule(currentModule);
  }
  async function compressCatalogImage(file,key){
    if(!file||!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>15*1024*1024)throw Error('Elegí una imagen JPG, PNG o WebP de hasta 15 MB.');
    const url=URL.createObjectURL(file);let img;
    try{
      img=await new Promise((resolve,reject)=>{const x=new Image();x.onload=()=>resolve(x);x.onerror=()=>reject(Error('La imagen no se pudo abrir.'));x.src=url;});
      const maxEdge=key==='cover'?1400:key==='logo'?480:720,maxBytes=(key==='cover'?180:96)*1024;
      if(!img.naturalWidth||!img.naturalHeight||img.naturalWidth*img.naturalHeight>60000000)throw Error('La resolución de la imagen es demasiado grande.');
      const ratio=Math.min(1,maxEdge/Math.max(img.naturalWidth,img.naturalHeight));
      const canvas=document.createElement('canvas');
      for(const scale of [1,.8,.6,.45]){
        canvas.width=Math.max(1,Math.round(img.naturalWidth*ratio*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*ratio*scale));
        const context=canvas.getContext('2d');if(key!=='logo'){context.fillStyle='#ffffff';context.fillRect(0,0,canvas.width,canvas.height);}context.drawImage(img,0,0,canvas.width,canvas.height);
        for(const quality of [.82,.66,.5,.35]){
          let data=canvas.toDataURL('image/webp',quality);if(!data.startsWith('data:image/webp;'))data=key==='logo'?canvas.toDataURL('image/png'):canvas.toDataURL('image/jpeg',quality);
          const base=data.split(',')[1]||'',size=Math.floor(base.length*3/4)-(base.endsWith('==')?2:base.endsWith('=')?1:0);
          if(size>=16&&size<=maxBytes)return data;
        }
      }
      throw Error('No se pudo reducir la imagen al tamaño permitido. Elegí otra fotografía.');
    }finally{URL.revokeObjectURL(url);}
  }
  window.MattsystemCompressCatalogImage=compressCatalogImage;
  function refreshCatalogMediaEditor(select){
    const form=select.closest('[data-erp-form="catalog-media"]');if(!form||!catalogOwner())return;
    const row=(Array.isArray(catalogPageData?.media)?catalogPageData.media:[]).find(x=>x.key===select.value)||{};
    form.elements.description.value=row.description||'';form.elements.promotion.value=row.promotion||'';
    form.elements.featured.checked=row.featured===true;form.elements.featured.disabled=select.value==='cover';
    form.elements.image.value='';form.elements.removeImage.checked=false;
    if($('#catalogMediaImageState'))$('#catalogMediaImageState').textContent=(row.hasImage?'Imagen guardada':'Sin imagen')+' · Compresión automática';catalogWorkspaceMarkClean(form);
  }
  function pendingPrefix(){
    const u=user(),bid=u?.businessId||u?.business_id;
    return u?.id&&bid&&activeBranchId&&activeBranchId!=='all'?'matt.pending.sale.v1:'+bid+':'+u.id+':'+activeBranchId+':':'';
  }
  // Keep only a fingerprint and UUID in this tab, never the customer's
  // name or the sale contents. A response lost after commit keeps the same ID.
  function onlineSaleScope(){const prefix=pendingPrefix();return prefix?'matt.online.attempt.v1:'+prefix:'';}
  function onlineSaleAttempts(key=onlineSaleScope()){
    if(!key)return [];
    const data=JSON.parse(sessionStorage.getItem(key)||'[]');
    if(!Array.isArray(data)||data.some(x=>!x||!(/^[0-9a-f-]{36}$/i.test(x.id))||!(/^[0-9a-f]{64}$/.test(x.fingerprint))))throw Error('No se pudo leer la comprobación de ventas de este dispositivo.');
    return data;
  }
  function saveOnlineSaleAttempts(key,records){
    if(records.length)sessionStorage.setItem(key,JSON.stringify(records));else sessionStorage.removeItem(key);
  }
  async function startOnlineSale(payload,form){
    const key=onlineSaleScope();
    if(!key||!window.crypto?.randomUUID||!window.crypto?.subtle)throw Error('Abrí el sistema con una conexión segura para registrar la venta.');
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(payload)));
    const fingerprint=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    if(key!==onlineSaleScope()||!form.isConnected||currentModule!=='sales')throw Error('Cambió la cuenta o sucursal.');
    const records=onlineSaleAttempts(key),previous=records.find(x=>x.fingerprint===fingerprint);
    if(previous)return {key,id:previous.id,retry:true};
    if(records.length&&!window.confirm('Hay una venta anterior sin confirmar. ¿Esta es una venta diferente? El intento anterior seguirá pendiente de verificación.'))return null;
    const id=crypto.randomUUID();
    saveOnlineSaleAttempts(key,[...records,{id,fingerprint}]);
    return {key,id,retry:false};
  }
  function forgetOnlineSale(attempt){
    if(attempt)saveOnlineSaleAttempts(attempt.key,onlineSaleAttempts(attempt.key).filter(x=>x.id!==attempt.id));
  }
  function renderOnlineSalePending(){
    const panel=document.querySelector('[data-online-sale-pending]'),key=onlineSaleScope();
    if(!panel||!key||currentModule!=='sales')return;
    panel.replaceChildren();
    let records;
    try{records=onlineSaleAttempts(key);}catch(error){panel.hidden=false;panel.textContent='No se pudo comprobar el estado de las ventas anteriores.';return;}
    panel.hidden=!records.length;if(!records.length)return;
    const label=document.createElement('span'),verify=document.createElement('button');
    label.textContent=records.length===1?'Una venta sin confirmar. ':'Ventas sin confirmar: '+records.length+'. ';
    verify.type='button';verify.className='btn btn-outline-primary btn-sm';verify.textContent='Verificar';
    panel.append(label,verify);
    verify.onclick=async()=>{
      const form=panel.parentElement?.querySelector('form[data-erp-form="sales"]');
      if(!form||form.dataset.submitting==='true'||key!==onlineSaleScope()||!panel.isConnected)return;
      if(!navigator.onLine){window.alert('Recuperá la conexión para comprobar la venta.');return;}
      if([...form.querySelectorAll('[name=productId]')].some(x=>x.value)&&!window.confirm('Si se confirma una venta anterior, se actualizará esta pantalla y se vaciará el pedido actual. ¿Continuar?'))return;
      verify.disabled=true;form.dataset.submitting='true';
      let confirmed=0,cancelled=0;const verified=[];
      try{
        for(const record of onlineSaleAttempts(key)){
          if(key!==onlineSaleScope()||!panel.isConnected||currentModule!=='sales')return;
          const result=await api('sales','POST',{action:'verify_sale',idempotencyKey:record.id});
          if(result?.saleId!==record.id)throw Error('No se pudo comprobar la venta.');
          if(result.status==='completed'||result.status==='cancelled'){
            verified.push(record.id);
            if(result.status==='completed')confirmed++;else cancelled++;
          }
        }
        if(key!==onlineSaleScope()||!panel.isConnected)return;
        if(confirmed||cancelled){
          form.reset();form.querySelectorAll('.erp-sale-item').forEach((row,index)=>{if(index>0)row.remove();});saleBreakdown(form);
          saveOnlineSaleAttempts(key,onlineSaleAttempts(key).filter(x=>!verified.includes(x.id)));
          cache={};await loadModule('sales');
          window.alert(confirmed+' venta(s) confirmada(s), '+cancelled+' anulada(s). No se registraron cobros nuevos.'+(onlineSaleAttempts(key).length?' Todavía hay intentos pendientes.':''));
        }else window.alert('Todavía no hay confirmación. Reintentá la misma venta cuando tengas conexión, sin volver a cobrar al cliente.');
      }catch(error){window.alert(error.message||'No se pudo verificar la venta.');}
      finally{delete form.dataset.submitting;renderOnlineSalePending();}
    };
  }
  function bufferSale(payload){
    const prefix=pendingPrefix(),u=user();
    if(!prefix||!window.crypto?.randomUUID||payload.action||payload.items.some(i=>!i.productId)||!payload.items.length)throw Error('Para esta operación necesitás conexión.');
    const session=shiftClock?.scope===erpScope()&&shiftClock?.branchId===activeBranchId&&shiftClock?.open;
    if(!session||session.due_at&&Date.parse(session.due_at)<=Date.now())throw Error('Para guardar sin conexión necesitás un turno de caja abierto y verificado.');
    if(!window.confirm('¿Guardar en este dispositivo hasta recuperar la conexión? La venta se registrará al sincronizar con el mismo turno abierto.'))return;
    const id=crypto.randomUUID(),key=prefix+id;
    const data={...payload,items:payload.items.map(({productId,quantity,unitPrice})=>({productId,description:'Producto',quantity,unitPrice})),offline:{id,actor:u.id,business:u.businessId||u.business_id,branch:activeBranchId,session:session.id,time:Date.now()}};
    const raw=JSON.stringify(data);
    localStorage.setItem(key,raw);
    if(localStorage.getItem(key)!==raw)throw Error('No se pudo guardar en este dispositivo.');
    return true;
  }
  let syncingSales=false;
  async function pendingSales(auto=false){
    const prefix=pendingPrefix(),panel=document.querySelector('[data-pending-sales]');
    if(!prefix||syncingSales||!panel||currentModule!=='sales'||!allowed('sales.create'))return;
    const valid=()=>panel.isConnected&&prefix===pendingPrefix()&&currentModule==='sales'&&allowed('sales.create');
    syncingSales=true;
    let saved=0,unreadable=0,retry=null;const loyaltyPending=[];
    try{
      const records=[];
      for(const key of Object.keys(localStorage).filter(k=>k.startsWith(prefix))){
        try{
          const raw=localStorage.getItem(key);if(raw==null)continue;
          const p=JSON.parse(raw);
          if(!p?.offline||prefix+p.offline.id!==key||!Number.isSafeInteger(p.offline.time)||!Array.isArray(p.items)||!p.items.length||typeof p.paymentMethod!=='string'||!p.items.every(i=>i&&Number.isFinite(Number(i.quantity))&&Number(i.quantity)>0&&Number.isFinite(Number(i.unitPrice))&&Number(i.unitPrice)>=0))throw Error('Registro local inválido.');
          const total=p.items.reduce((n,i)=>n+Number(i.unitPrice)*Number(i.quantity),-Number(p.discount??0));
          if(!Number.isFinite(total))throw Error('Importe local inválido.');
          records.push({key,p,total});
        }catch{unreadable++;}
      }
      records.sort((a,b)=>a.p.offline.time-b.p.offline.time);
      const count=records.length+unreadable;
      panel.replaceChildren();panel.hidden=!count;
      if(!count)return;
      const label=document.createElement('strong');retry=document.createElement('button');
      label.textContent=count+(count===1?' venta pendiente':' ventas pendientes')+' en este dispositivo · ';
      retry.type='button';retry.className='btn btn-outline-primary btn-sm';retry.textContent='Sincronizar';retry.disabled=unreadable>0;retry.onclick=()=>pendingSales(true);
      panel.append(label,retry);
      // Render the complete queue before attempting any request. A failure must
      // stop transmission in chronological order, not hide later receipts.
      for(const record of records){
        const line=document.createElement('p'),p=record.p;
        line.textContent=new Date(p.offline.time).toLocaleString('es-PY')+' · '+money(record.total)+' · '+p.paymentMethod;
        panel.append(line);record.line=line;
      }
      if(unreadable){
        const warning=document.createElement('p');
        warning.textContent=unreadable+(unreadable===1?' venta no se puede leer.':' ventas no se pueden leer.')+' No se modificó ningún comprobante. Contactá a soporte antes de sincronizar o borrar el almacenamiento.';
        panel.append(warning);return;
      }
      if(!auto||!navigator.onLine)return;
      retry.disabled=true;
      for(const {key,p,line} of records){
        if(!valid()||!navigator.onLine)break;
        try{
          const r=await api('sales','POST',p);
          if(r?.saleId!==p.offline.id)throw Error('Sin confirmación del servidor.');
          localStorage.removeItem(key);line.remove();saved++;
          if(p.loyaltyCode&&r.loyalty?.ok!==true)loyaltyPending.push((r.saleNumber||'Comprobante no disponible')+': '+(r.loyalty?.error||'No se confirmó el sello.'));
        }catch(err){line.append(' · '+(err.message||'Reintentá con conexión.'));break;}
      }
      if(saved&&valid()){
        label.textContent=saved+' sincronizadas · '+(records.length-saved)+' pendientes. ';
        if(loyaltyPending.length)window.alert('Ventas confirmadas. Sellos pendientes (no repitas los cobros):\n'+loyaltyPending.join('\n'));
        if(records.length===saved){
          retry.remove();
          const forms=panel.closest?.('#erpContent')?.querySelectorAll('form[data-erp-form="sales"]')||[panel.parentElement?.querySelector('form[data-erp-form="sales"]')].filter(Boolean);
          const dirty=[...forms].some(form=>form.dataset.submitting==='true'||clientDrafts.has(form)||[...form.querySelectorAll('[name="productId"]')].some(field=>field.value));
          if(dirty){label.textContent+='Se conservó la venta en curso. El historial y el stock se actualizarán al volver a abrir Ventas.';}
          else{if(!loyaltyPending.length)window.alert('Ventas sincronizadas.');await loadModule('sales');}
        }
      }
    }catch(err){if(valid()){panel.hidden=false;panel.textContent='No se pudo leer el almacenamiento del dispositivo.';}}
    finally{if(retry&&!unreadable&&valid())retry.disabled=false;syncingSales=false;}
  }
  window.addEventListener?.('online',()=>pendingSales(true));
  async function submitForm(event){
    const form=event.target.closest('[data-erp-form]');if(!form)return;
    event.preventDefault();
    if(form.dataset.posStep&&form.dataset.posStep!=='review'){showPosStep(form,'review');return;}
    const module=form.dataset.erpForm,fd=new FormData(form),value=name=>String(fd.get(name)||'').trim();
    let onlineAttempt=null,onlineReceiptConfirmed=false;
    const button=event.submitter||form.querySelector('button[type="submit"]');if(form.dataset.submitting==='true')return;if(button)button.disabled=true;const posFields=form.querySelector('[data-pos-fields]');let posOrderSaved=false;if(posFields){if(!form.querySelector('.erp-delivery-item')){if(button)button.disabled=false;return;}form.dataset.submitting='true';posFields.disabled=true;}
    if(clientV1())form.dataset.submitting='true';
    try{
      if(module.startsWith('room_')){
        const body={action:module};
        if(module==='room_settings')Object.assign(body,{count:Number(value('count')),duration:Number(value('duration')),seats:Number(value('seats')),online:fd.has('online'),lead:Number(value('lead'))});
        if(module==='room_booking'){
          Object.assign(body,{id:form.dataset.id,status:button.value});
          if(body.status==='cancelled'&&!window.confirm('¿Cancelar la reserva?'))return;
        }
        if(module==='room_collect'){
          Object.assign(body,{seat:Number(form.dataset.seat),ids:JSON.parse(form.dataset.ids),total:Number(form.dataset.total),method:value('method'),confirmed:true},orderLoyaltyCode(form));
          if(!window.confirm('¿Cobrar la mesa '+body.seat+' por '+money(body.total)+' · '+body.method+'?'))return;
        }
        const result=await api('delivery','PATCH',body);
        if(form.isConnected){
          if(body.loyaltyCode){const failed=(result.loyalty||[]).filter(x=>!x.ok);window.alert(failed.length?'Cuenta cobrada; sellos pendientes: '+failed.map(x=>(x.saleNumber||'')+' '+x.error).join(' · '):'Cuenta cobrada. Sellos acreditados por comprobante.');}
          cache={};await loadModule('delivery');}return;
      }
      if(module==='commission-rate'){
        await api('products','PATCH',{action:'commission',id:form.dataset.product,rate:value('rate')});
        if(form.isConnected){cache={};await loadModule('products');}return;
      }
      if(module==='commission-report'){
        const out=form.parentElement.querySelector('[data-commission-result]');
        out.textContent='Calculando…';
        try{
          const report=await api('sales','GET',undefined,'commissions=1&period='+encodeURIComponent(value('period')));
          if(form.isConnected)out.innerHTML=report.entries.length?table(['USUARIO','VENTAS','COMISIÓN'],report.entries.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.sales)+'</td><td>'+money(r.commission)+'</td></tr>')):'Sin comisiones en este mes.';
        }catch(error){out.textContent='No se pudo consultar el informe.';throw error;}
        return;
      }
      if(module==='catalog-media'){
        if(!catalogOwner())throw Error('Solo el dueño puede editar la presentación.');
        if(catalogWorkspaceOtherDraft(form)&&!window.confirm('Hay cambios sin guardar en otras secciones. ¿Descartarlos y guardar solo la presentación?'))return;
        const scope=erpScope(),key=value('key'),file=form.elements.image.files?.[0],remove=fd.has('removeImage');
        if(file&&remove)throw Error('Elegí reemplazar la imagen o quitarla, no ambas opciones.');
        const payload={key,description:value('description'),promotion:value('promotion'),featured:key!=='cover'&&fd.has('featured'),imageAction:file?'replace':remove?'remove':'keep'};
        if(file)payload.image=await compressCatalogImage(file,key);
        if(scope!==erpScope()||!catalogOwner()||!form.isConnected)return;
        await window.PanaderiaAuth.api('/api/business/catalog-media',{method:'POST',body:JSON.stringify(payload)});
        if(scope!==erpScope()||!catalogOwner())return;
        if(catalogPageActive()){await loadCatalogPage();const select=$('#catalogMediaKey');if(select&&scope===erpScope()){if([...select.options].some(o=>o.value===key)){select.value=key;refreshCatalogMediaEditor(select);}if($('#catalogMediaStatus'))$('#catalogMediaStatus').textContent='Presentación guardada.';}}
        return;
      }
      if(module==='catalog-settings'){
        if(!catalogOwner())throw Error('Solo el dueño puede configurar el catálogo.');
        if(catalogPageActive()&&!catalogDraftReady)throw Error('No se pudo verificar el borrador. Volvé a cargar antes de guardar.');
        const publishNow=event.submitter?.dataset.catalogSavePublish==='true'&&catalogPageActive();
        if(catalogWorkspaceOtherDraft(form)){if(publishNow)throw Error('Guardá primero los cambios de otras secciones.');if(!window.confirm('Hay cambios sin guardar en fotos, promociones o platos. ¿Descartarlos y guardar solo la configuración?'))return;}
        const scope=erpScope(),whatsapp=catalogWhatsapp(value('whatsapp')),productIds=fd.getAll('productIds').map(String),enabled=fd.has('enabled'),pickup=fd.has('pickup'),delivery=fd.has('delivery');
        if(whatsapp===null)throw Error('Ingresá un número válido con código de país o un celular paraguayo.');
        if(!pickup&&!delivery)throw Error('Seleccioná al menos una modalidad de entrega.');
        if(productIds.length>500||(enabled&&!productIds.length))throw Error('Seleccioná entre 1 y 500 productos para publicar.');
        const profile={};
        for(const key of ['headline','description','hours','address','city','deliveryInfo','instagram','color'])profile[key]=String(value('profile_'+key)||'').trim();
        profile.instagram=profile.instagram.replace(/^@/,'');
        profile.schedule={...catalogCalendarValues(form),enabled:fd.has('scheduleEnabled'),days:Array.from({length:7},(_,d)=>[0,1].flatMap(i=>{const open=String(value('scheduleOpen'+d+'_'+i)||''),close=String(value('scheduleClose'+d+'_'+i)||'');if(!open&&!close)return [];if(!open||!close||open===close)throw Error('Completá una apertura y un cierre diferentes para cada turno.');return [{open,close}];}))};
        if(form.querySelector('#catalogSectionOrder')){
          profile.mapUrl=String(value('profile_mapUrl')||'').trim();if(!validCatalogMap(profile.mapUrl))throw Error('Pegá un enlace HTTPS válido de Google Maps.');
          profile.sections=catalogChosenSections(form);
          profile.template=value('profile_template');profile.layout=value('profile_layout');profile.salesMode=value('profile_salesMode');if(form.elements.namedItem('appearance_style'))profile.appearance=catalogAppearanceValues(form);if(form.elements.namedItem('ordering_mode'))profile.ordering=catalogOrderingValues(form);
          profile.showPrices=fd.has('profile_showPrices');profile.showStock=fd.has('profile_showStock');
          for(const key of ['about','branchesInfo','faq'])profile[key]=String(value('profile_'+key)||'').trim();
          if(profile.salesMode==='whatsapp'&&!whatsapp)throw Error('Configurá WhatsApp principal para recibir consultas.');
        }
        const lat=value('profile_latitude'),lon=value('profile_longitude');
        profile.latitude=lat===''||lat==null?null:Number(lat);profile.longitude=lon===''||lon==null?null:Number(lon);
        if(!(profile.latitude===null&&profile.longitude===null)&&!(Number.isFinite(profile.latitude)&&Number.isFinite(profile.longitude)&&Math.abs(profile.latitude)<=90&&Math.abs(profile.longitude)<=180))throw Error('Ingresá ambas coordenadas válidas o dejalas vacías.');
        const tariffDraft=deliveryTariffDraftValues(form);if(tariffDraft)profile.deliveryTariffDraft=tariffDraft;
        if(form.elements.deliveryTariffActive){
          profile.deliveryTariffActive=form.elements.deliveryTariffActive.checked;
          if(profile.deliveryTariffActive&&(!tariffDraft||tariffDraft.mode==='manual'))throw Error('Elegí tarifa fija o por distancia para activar el total automático.');
          if(profile.deliveryTariffActive&&tariffDraft.mode==='distance'&&(profile.latitude===null||profile.longitude===null||(Array.isArray(profile.sections)&&!profile.sections.includes('location'))))throw Error('Configurá y mostrá la ubicación del local para calcular el delivery por GPS.');
        }
        profile.contacts=[];const seen=new Set([whatsapp]);
        for(let i=0;i<4;i++){
          const label=String(value('contactLabel'+i)||'').trim(),raw=String(value('contactNumber'+i)||'').trim(),number=catalogWhatsapp(raw);
          if(!label&&!raw)continue;
          if(!label||!number||seen.has(number))throw Error('Completá el área y un número válido y distinto para cada contacto adicional.');
          if(!whatsapp)throw Error('Configurá primero el WhatsApp principal para pedidos y pagos.');
          seen.add(number);profile.contacts.push({label,number});
        }
        const settings={enabled,whatsapp,productIds,pickup,delivery,deliveryFee:Number(value('deliveryFee')),dailyLimit:Number(value('dailyLimit')),profile};
        if(catalogPageActive()){
          if(catalogDraftBusy)return;
          if(publishNow&&!window.confirm(enabled?'¿Publicar '+productIds.length+' productos'+(profile.salesMode==='orders'?' con pedidos online':'')+'? Se mostrarán públicamente los datos comerciales configurados.':'¿Guardar y pausar el catálogo público?'))return;
          catalogDraftBusy=true;let savedDraft=false;
          try{
            const result=await window.PanaderiaAuth.api('/api/business/catalog-draft',{method:'POST',body:JSON.stringify({action:'save',revision:catalogDraft?.revision||null,settings})});
            if(scope!==erpScope()||!catalogOwner()||!catalogPageActive())return;
            if(!result?.draft?.revision)throw Error('No se pudo verificar el borrador guardado.');
            catalogDraft=result.draft;savedDraft=true;
            if(publishNow){
              const published=await window.PanaderiaAuth.api('/api/business/catalog-draft',{method:'POST',body:JSON.stringify({action:'publish',revision:result.draft.revision})});
              if(published?.published!==true)throw Error('No se pudo verificar la publicación.');
            }
            if(scope!==erpScope()||!catalogOwner()||!catalogPageActive())return;
            await loadCatalogPage();if(scope===erpScope()&&$('#catalogSettingsStatus'))$('#catalogSettingsStatus').textContent=publishNow?'Configuración publicada.':'Borrador privado guardado. Revisalo antes de publicar.';
          }catch(error){
            if(savedDraft&&scope===erpScope()&&catalogPageActive()){await loadCatalogPage();const status=$('#catalogSettingsStatus');if(status)status.textContent='Revisá el estado del borrador. '+(error.message||'No se pudo publicar.');}
            else throw error;
          }finally{if(scope===erpScope())catalogDraftBusy=false;}
        }else{
          if(enabled&&!window.confirm('El catálogo mostrará públicamente los datos comerciales que acabás de configurar. ¿Guardar?'))return;
          await window.PanaderiaAuth.api('/api/business/catalog-settings',{method:'POST',body:JSON.stringify(settings)});
        }
        return;
      }
      let payload={};
      if(module==='products')payload={name:value('name'),sku:value('sku'),category:value('category'),unit:value('unit')||'unidad',salePrice:Number(value('salePrice')),costPrice:Number(value('costPrice')),minStock:Number(value('minStock'))};
      if(module==='customers')payload={name:value('name'),document:value('document'),phone:value('phone'),email:value('email'),address:value('address')};
      if(module==='suppliers')payload={name:value('name'),ruc:value('ruc'),phone:value('phone'),email:value('email'),address:value('address')};
      if(module==='inventory')payload={productId:value('productId'),movementType:value('movementType'),quantity:Number(value('quantity')),unitCost:Number(value('unitCost')),reference:value('reference')};
      if(module==='sales'){
        const product=operationalProducts().find(p=>String(p.id)===value('productId'));
        payload={customerId:value('customerId'),consumerName:value('customerId')?'':value('consumerName'),discount:Number(value('discount')),paymentMethod:value('paymentMethod'),items:[...form.querySelectorAll('.erp-sale-item')].filter(row=>row.querySelector('[name="productId"]')?.value).map(row=>{const product=operationalProducts().find(p=>String(p.id)===row.querySelector('[name="productId"]')?.value);return {productId:row.querySelector('[name="productId"]')?.value,description:product?.name||'',quantity:Number(row.querySelector('[name="quantity"]')?.value),unitPrice:Number(row.querySelector('[name="unitPrice"]')?.value)};})};
        if(!form.dataset.quoteId&&!payload.items.length)throw Error('Agregá al menos un producto.');
        const saveQuote=event.submitter?.hasAttribute('data-save-quote');
        if(saveQuote)payload.action='quote';
        else{
          const payment=saleBreakdown(form);
          if(!payment)throw Error('Revisá los importes y el medio de pago.');
          if(form.dataset.quoteId){
            if(!window.confirm('¿El cliente aprobó el presupuesto? Se registrará la venta por '+money(form.dataset.quoteTotal)+' y se descontará el stock.'))return;
            payload={action:'convert_quote',quoteId:form.dataset.quoteId};
          }
          Object.assign(payload,payment);
        }
        const loyaltyCode=String(value('loyaltyCode')||'').trim().toUpperCase();
        if(loyaltyCode&&!saveQuote){
          if(payload.action)throw Error('Registrá el sello con el número de comprobante al finalizar esta operación.');
          if(!window.MattsystemLoyalty?.canLinkSale?.()||!/^VIP-[A-F0-9]{24}$/.test(loyaltyCode))throw Error('Revisá el código de la tarjeta de fidelidad.');
          payload.loyaltyCode=loyaltyCode;
        }
        if(navigator.onLine===false){
          if(onlineSaleAttempts().length)throw Error('Hay ventas sin confirmar. Recuperá la conexión y verificalas antes de guardar otra sin conexión.');
          if(bufferSale(payload)){form.reset();form.querySelectorAll('.erp-sale-item').forEach((row,index)=>{if(index>0)row.remove();});saleBreakdown(form);void pendingSales(false);window.alert('Guardada en este dispositivo. Volvé a Ventas con conexión antes de cerrar el turno.');}
          return;
        }
        form.dataset.submitting='true';
        if(!payload.action){onlineAttempt=await startOnlineSale(payload,form);if(!onlineAttempt)return;payload.idempotencyKey=onlineAttempt.id;}
      }
      if(module==='purchases'){
        const product=operationalProducts().find(p=>String(p.id)===value('productId'));
        payload={supplierId:value('supplierId'),documentNumber:value('documentNumber'),items:[...form.querySelectorAll('.erp-purchase-item')].map(row=>{const product=operationalProducts().find(p=>String(p.id)===row.querySelector('[name="productId"]')?.value);return {productId:row.querySelector('[name="productId"]')?.value,description:product?.name||'',quantity:Number(row.querySelector('[name="quantity"]')?.value),unitCost:Number(row.querySelector('[name="unitCost"]')?.value)};})};
      }
      if(module==='recipes')payload={name:value('name'),productId:value('productId'),yieldQuantity:Number(value('yieldQuantity')),instructions:value('instructions'),ingredients:[...form.querySelectorAll('.erp-recipe-ingredient')].map(row=>({productId:row.querySelector('[name="ingredientId"]')?.value,quantity:Number(row.querySelector('[name="ingredientQuantity"]')?.value),unit:row.querySelector('[name="ingredientUnit"]')?.value||'unidad'}))};
      if(module==='production')payload={recipeId:value('recipeId'),productId:value('productId'),plannedQuantity:Number(value('plannedQuantity')),planDate:value('planDate'),shift:value('shift'),notes:value('notes')};
      
      if(module==='cash-opening-policy')payload={module:'cash',action:'opening_policy',automatic:value('automatic')==='true'};
      if(module==='cash-opening-adjust')payload={module:'cash',action:'opening_adjust',sessionId:form.dataset.sessionId,openingAmount:Number(value('openingAmount'))};
      if(module==='cash')payload={module:'cash',action:'movement',movementType:value('movementType'),category:value('category'),description:value('description'),amount:parseGsAmount(value('amount')),paymentMethod:value('paymentMethod')};
      if(module==='branches')payload={code:value('code'),name:value('name'),address:value('address'),phone:value('phone'),managerName:value('managerName')};
      if(module==='delivery')payload={
        ...(value('gastroAccountId')?{gastroAccountId:value('gastroAccountId')}:{}),roomTable:(form.elements.gastroAccountId?.value&&form.elements.gastroAccountId.value!=='new'?Number(form.elements.gastroAccountId.selectedOptions[0]?.dataset.table)||null:value('roomTable')?Number(value('roomTable')):null),customerId:value('customerId')||null,recipientName:value('recipientName'),phone:value('phone'),address:value('address'),...(form.elements.namedItem('fulfillment')?{fulfillment:value('fulfillment')}:{}),
        branchId:value('branchId'),scheduledFor:value('scheduledFor')?new Date(value('scheduledFor')).toISOString():null,
        deliveryFee:posFields&&value('fulfillment')==='delivery'&&fd.get('deliveryFeeOverride')!=='true'?0:Number(value('deliveryFee')||0),deliveryFeeOverride:fd.get('deliveryFeeOverride')==='true',deliveryLocation:value('deliveryLatitude')!==''&&value('deliveryLongitude')!==''?{latitude:Number(value('deliveryLatitude')),longitude:Number(value('deliveryLongitude'))}:undefined,discount:Number(value('discount')||0),paymentMethod:value('paymentMethod'),
        notes:value('notes'),idempotencyKey:value('idempotencyKey'),
        items:[...form.querySelectorAll('.erp-delivery-item')].map(row=>({
          productId:row.querySelector('[name="productId"]')?.value||null,
          description:row.querySelector('[name="description"]')?.value||'',
          quantity:Number(row.querySelector('[name="quantity"]')?.value),
          unitPrice:Number(row.querySelector('[name="unitPrice"]')?.value),
          ...(row.dataset.posSelection?{selection:JSON.parse(row.dataset.posSelection)}:{})
        }))
      };
      if(module==='receivables-customer')payload={action:'customer',name:value('name'),lastName:value('lastName'),phone:value('phone'),address:value('address'),notes:value('notes')};
      if(module==='receivables-debt')payload={action:'debt',customerId:value('customerId'),description:value('description'),amount:parseGsAmount(value('amount')),dueDate:value('dueDate')||null,idempotencyKey:value('idempotencyKey')};
      if(module==='receivables-payment')payload={action:'payment',debtId:form.dataset.debtId,amount:parseGsAmount(value('amount')),paymentMethod:value('paymentMethod'),idempotencyKey:value('idempotencyKey')};
      const endpoint=module.startsWith('cash-open')?'cash':module.startsWith('receivables-')?'receivables':module;
      const result=await api(endpoint,'POST',payload);
      if(onlineAttempt){
        if(result?.saleId!==onlineAttempt.id||typeof result.saleNumber!=='string'||!result.saleNumber)throw Error('Sin confirmación del servidor. Reintentá la misma venta, sin volver a cobrar.');
        onlineReceiptConfirmed=true;
        if(onlineAttempt.key===onlineSaleScope()&&form.isConnected){form.reset();form.querySelectorAll('.erp-sale-item').forEach((row,index)=>{if(index>0)row.remove();});saleBreakdown(form);}
        forgetOnlineSale(onlineAttempt);
        if(onlineAttempt.key!==onlineSaleScope()||!form.isConnected)return;
      }
      if(posFields){posOrderSaved=true;form.dataset.posDirty='false';}
      form.reset();cache={};if(typeof CustomEvent==='function')window.dispatchEvent?.(new CustomEvent('mattsystem:operation-recorded'));await loadModule(currentModule);
      const orderNumber=result?.order?.daily_order_number||result?.order?.order_number;
      const orderMessage=result?.accountId?'Comanda '+result.round+' guardada en la cuenta. Podés imprimirla desde Cuentas abiertas.':module==='delivery'&&result?.order?'Pedido '+orderNumber+(result.order.status==='confirmed'?' confirmado correctamente.':' registrado correctamente.'):'Operación registrada correctamente.';
      const loyaltyMessage=module==='sales'&&result?.loyalty?(result.loyalty.ok?' Sello de fidelidad acreditado.':' Venta confirmada; sello pendiente. '+(result.loyalty.error||'Revisá la tarjeta.')+' Comprobante: '+result.saleNumber+'.'):'';
      window.alert(result?.quoteNumber?'Presupuesto '+result.quoteNumber+' guardado. No se descontó stock ni se registró un cobro.':orderMessage+loyaltyMessage);
    }catch(error){
      if(onlineAttempt&&!onlineReceiptConfirmed){
        // An initial explicit validation failure is definitive. A transport
        // failure or a previously ambiguous attempt must keep its original ID.
        if(!onlineAttempt.retry&&[400,401,403,404,409,422].includes(error.status)&&error.code!=='SALE_RETRY_CONFLICT')forgetOnlineSale(onlineAttempt);
        else{renderOnlineSalePending();window.alert((error.message||'Sin confirmación del servidor.')+' Verificá o reintentá esta misma venta sin volver a cobrar al cliente.');return;}
      }
      window.alert(onlineReceiptConfirmed?'La venta quedó confirmada. Actualizá la pantalla antes de registrar otra.':error.message||'No se pudo guardar el registro.');
    }
    finally{delete form.dataset.submitting;if(posFields){posFields.disabled=false;delete form.dataset.submitting;if(form.isConnected)form.dataset.posDirty=posOrderSaved?'false':'true';}if(button)button.disabled=false;if(module==='sales'&&form.isConnected)saleBreakdown(form);}
  }
  document.addEventListener('change',event=>{
    if(event.target?.name==='fulfillment'&&event.target.closest('[data-erp-form="delivery"]')){const form=event.target.form,delivery=event.target.value==='delivery',address=form.elements.namedItem('address'),fee=form.elements.namedItem('deliveryFee');address.required=delivery;address.disabled=!delivery;form.querySelector('[data-order-address]').hidden=!delivery;fee.disabled=!delivery;form.querySelector('[data-order-delivery-fee]').hidden=!delivery;if(!delivery){address.value='';fee.value='0';}return;}
    if(event.target?.matches?.('[data-catalog-logo-file]')){const file=event.target.files?.[0],panel=event.target.closest('[data-catalog-branding]');if(file)void saveCatalogBranding(panel,'replace',file);return;}
    const catalogForm=event.target?.closest('[data-erp-form="catalog-settings"]');if(catalogForm&&catalogOwner()){
      if(event.target.id==='catalogDelivery'){const fee=catalogForm.querySelector('[data-catalog-delivery-fee]');if(fee)fee.hidden=!event.target.checked;}
      if(event.target.id==='deliveryTariffMode')syncDeliveryTariffEditor(catalogForm);
      if(event.target.id==='catalogTemplate'){const template=catalogTemplates.find(x=>x[0]===event.target.value);if(template&&catalogForm.elements.profile_color&&!catalogForm.elements.profile_color.value)catalogForm.elements.profile_color.value=template[2];}
      refreshCatalogDesignPreview(catalogForm);
    }
    if(event.target?.closest('[data-erp-form="inventory"]')&&event.target.name==='movementType'){const qty=event.target.form?.elements.quantity;if(qty){qty.min=event.target.value==='adjustment'?'0':'0.01';if(event.target.value!=='adjustment'&&Number(qty.value)<=0)qty.value='1';}return;}
    if(event.target?.id==='catalogMediaKey'){refreshCatalogMediaEditor(event.target);return;}
    if(event.target?.id==='erpBranchSelect'){
      const next=String(event.target.value||'');
      if(clientV1()&&next===String(activeBranchId))return;
      if(clientV1()&&window.MattsystemClientNavigationGuard?.()===false){event.target.value=activeBranchId;return;}
      if(next==='all'&&(currentModule!=='reports'||!manager())){
        window.alert('El consolidado de todas las sucursales está disponible solo para el dueño en Informes.');
        event.target.value=activeBranchId;return;
      }
      closeTvMode();activeBranchId=next;cache={};clearShift();if(shiftAvailable())void refreshShift();
      if(activeBranchId){if($('#page-carta')?.classList.contains('active'))void loadCartaPage();else loadModule(currentModule);}
      return;
    }
    const select=event.target.closest('.erp-line-item select[name="productId"]');
    if(!select)return;
    const product=operationalProducts().find(p=>String(p.id)===select.value);
    const row=select.closest('.erp-line-item');
    if(!row)return;
    const price=row.querySelector('[name="unitPrice"]'),cost=row.querySelector('[name="unitCost"]');
    if(!product){if(row.classList.contains('erp-sale-item')&&price)price.value='0';return;}
    if(price)price.value=Number(product.sale_price)||0;
    if(cost)cost.value=product.cost_price||0;
    const description=row.querySelector('[name="description"]');if(description&&row.classList.contains('erp-delivery-item')){description.value=product.name||description.value;refreshOrderScanSheet(row.closest('form[data-erp-form="delivery"]'));}
  });
  document.addEventListener('change',async event=>{
    const paymentSelect=event.target?.closest?.('[data-catalog-payment]');
    if(!paymentSelect)return;
    const box=paymentSelect.closest('[data-order-payment-box]'),method=paymentSelect.value;
    if(!box||!['Efectivo','Transferencia'].includes(method))return;
    orderPaymentDraft.set(orderPaymentKey(box.dataset.orderId),method);
    const collect=box.querySelector('[data-catalog-collect]'),proof=box.querySelector('[data-order-proof-panel]'),notice=box.querySelector('[data-order-payment-status]');
    if(collect){collect.disabled=false;collect.textContent='Registrar cobro '+(method==='Transferencia'?'por transferencia':'en efectivo');}
    if(proof)proof.hidden=method!=='Transferencia';
    if(notice)notice.textContent='';
  });
  document.addEventListener('change',event=>{const filter=event.target.closest('[data-delivery-origin-filter]');if(!filter)return;const panel=filter.closest('article');panel?.querySelectorAll('[data-order-origin]').forEach(row=>{row.hidden=filter.value!=='all'&&filter.value!==row.dataset.orderOrigin;});});
  document.addEventListener('input',event=>{if(event.target?.matches('[data-catalog-background-picker]')){const form=event.target.closest('form');if(form?.elements.appearance_background)form.elements.appearance_background.value=event.target.value;}if(event.target?.matches('[data-catalog-color-picker]')){const form=event.target.closest('form');if(form?.elements.profile_color)form.elements.profile_color.value=event.target.value;}markMenuDraftDirty(event);const form=event.target?.closest('[data-erp-form="catalog-settings"]');if(form&&catalogOwner())refreshCatalogDesignPreview(form);});
  async function clickAction(event){
    const saleThermal=event.target.closest('[data-ms-print-sale]');if(saleThermal){openSaleThermalTicket(saleThermal.dataset.msPrintSale);return;}
    const ticket=event.target.closest('[data-print-order]');if(ticket){void openOrderTicket(ticket.dataset.printOrder,ticket);return;}
    const preparationControl=event.target.closest('[data-preparation-action]');
    if(preparationControl){await handlePreparationClick(preparationControl);return;}
    const soundControl=event.target.closest('[data-gastro-sound]');if(soundControl){await enableGastroSound(soundControl);return;}
    const dispatchControl=event.target.closest('[data-dispatch-order],[data-dispatch-refresh]');
    if(dispatchControl){
      if(currentModule!=='delivery'||(!canDeliveryOffice()&&!dispatchOnly())||dispatchControl.disabled)return;
      if(dispatchControl.hasAttribute('data-dispatch-refresh')){await loadModule('delivery');return;}
      if(!allowed('delivery.manage')&&!allowed('delivery.dispatch'))return;
      const scope=erpScope(),branch=activeBranchId;
      dispatchControl.disabled=true;
      try{
        await api('delivery','PATCH',{action:'dispatch_status',id:dispatchControl.dataset.dispatchOrder,status:dispatchControl.dataset.dispatchStatus},'dispatch=1');
        if(scope===erpScope()&&branch===activeBranchId&&currentModule==='delivery'){cache={};await loadModule('delivery');}
      }catch(error){if(scope===erpScope()&&branch===activeBranchId)window.alert(error.message||'No se pudo actualizar el reparto.');}
      finally{dispatchControl.disabled=false;}
      return;
    }
    const cashierFilter=event.target.closest('[data-cashier-filter]');
    if(cashierFilter){applyCashierFilter(cashierFilter.closest('[data-gastro-cashier]'),cashierFilter.dataset.cashierFilter);return;}
    const kitchenControl=event.target.closest('[data-kitchen-open],[data-kitchen-return],[data-kitchen-refresh],[data-kitchen-office-refresh],[data-kitchen-order],[data-cashier-order]');
    if(kitchenControl){
      if(currentModule!=='delivery'||!canModule('delivery')||kitchenControl.disabled)return;
      const scope=erpScope(),branch=activeBranchId;
      if(kitchenControl.hasAttribute('data-kitchen-open')){if(!allowed('delivery.kitchen'))return;if(directOrdersPage){$('[data-page-link="cocina"]')?.click();return;}deliveryKitchenView=true;await loadModule('delivery');return;}
      if(kitchenControl.hasAttribute('data-kitchen-return')){if(!canDeliveryOffice())return;if(directKitchenPage){$('[data-page-link="pedidos"]')?.click();return;}deliveryKitchenView=false;await loadModule('delivery');return;}
      if(kitchenControl.hasAttribute('data-kitchen-refresh')||kitchenControl.hasAttribute('data-kitchen-office-refresh')){await loadModule('delivery');return;}
      kitchenControl.disabled=true;
      try{
        if(kitchenControl.dataset.kitchenOrder){if(!allowed('delivery.kitchen'))return;await api('delivery','PATCH',{action:'kitchen_status',id:kitchenControl.dataset.kitchenOrder,status:kitchenControl.dataset.kitchenStatus},'kitchen=1');}
        else if(kitchenControl.dataset.cashierOrder){if(!allowed('delivery.manage'))return;if(kitchenControl.dataset.cashierStatus==='cancelled'&&!window.confirm('¿Rechazar este pedido?'))return;await api('delivery','PATCH',{action:'status',id:kitchenControl.dataset.cashierOrder,status:kitchenControl.dataset.cashierStatus});}
        if(scope===erpScope()&&branch===activeBranchId&&currentModule==='delivery'){cache={};await loadModule('delivery');}
      }catch(error){if(scope===erpScope()&&branch===activeBranchId)window.alert(error.message||'No se pudo actualizar el pedido.');}
      finally{kitchenControl.disabled=false;}
      return;
    }

    if(event.target.closest('[data-menu-action]')){await handleMenuDraftClick(event);return;}
    if(event.target.closest('[data-erp-refresh-inventory]')){if(currentModule==='inventory'&&canModule('inventory'))await loadModule('inventory');return;}
    if(event.target.closest('[data-erp-open-availability]')){if(canModule('products')&&allowed('products.manage'))window.MattsystemOpenLicensedModule?.('products');return;}
    const branding=event.target.closest('[data-catalog-brand-action]');
    if(branding){const panel=branding.closest('[data-catalog-branding]'),action=branding.dataset.catalogBrandAction;if(!canConfigureCatalog()||!panel||branding.disabled||panel.msBrandBusy)return;
      if(action==='retry')await loadCatalogBranding(panel);
      else if(action==='replace')panel.querySelector('[data-catalog-logo-file]').click();
      else if(action==='inherit'||action==='hide'){if(action==='hide'&&!window.confirm('¿Quitar el logo del catálogo?'))return;await saveCatalogBranding(panel,action);}
      return;
    }
    if(event.target.closest('[data-catalog-reload]')){if(canConfigureCatalog())await loadCatalogPage();return;}
    if(event.target.closest('[data-open-catalog]')){if(canConfigureCatalog())$('[data-page-link="catalogo"]')?.click();return;}
    const catalogControl=event.target.closest('[data-catalog-map],[data-catalog-move],[data-catalog-preview],[data-catalog-recommended-template]');
    if(catalogControl){
      if(!catalogOwner())return;
      const form=catalogControl.closest('form');if(!form)return;
      if(catalogControl.dataset.catalogMove){const row=catalogControl.closest('[data-catalog-section]'),sibling=catalogControl.dataset.catalogMove==='up'?row.previousElementSibling:row.nextElementSibling;if(sibling){if(catalogControl.dataset.catalogMove==='up')sibling.before(row);else sibling.after(row);}refreshCatalogDesignPreview(form);return;}
      if(catalogControl.hasAttribute('data-catalog-recommended-template')){const select=form.elements.namedItem('profile_template');if(select){select.value=catalogRecommendedTemplate(user()?.businessConfig?.industry);select.dispatchEvent(new Event('change',{bubbles:true}));refreshCatalogDesignPreview(form);}return;}
      if(catalogControl.dataset.catalogPreview){const preview=form.querySelector('#catalogDesignPreview');preview.dataset.size=catalogControl.dataset.catalogPreview;preview.style.maxWidth=preview.dataset.size==='mobile'?'360px':'100%';refreshCatalogDesignPreview(form);return;}
      const map=form.elements.profile_mapUrl,lat=form.elements.profile_latitude,lon=form.elements.profile_longitude,address=form.elements.profile_address,city=form.elements.profile_city;
      if(catalogControl.dataset.catalogMap==='coordinates'){
        const existing=catalogMapCoordinates(map.value);
        const raw=window.prompt('Pegá las coordenadas exactas del local (latitud, longitud) o un enlace de Google Maps con un punto explícito. No uses el centro del mapa.',existing?existing.latitude+','+existing.longitude:'');
        if(raw===null)return;
        const point=catalogMapCoordinates(raw);
        if(!point){window.alert('No se identificó un punto exacto. En Google Maps, mantené presionado el lugar del negocio y copiá las dos coordenadas. Los enlaces acortados no contienen el punto.');return;}
        lat.value=String(point.latitude);lon.value=String(point.longitude);
        for(const field of [lat,lon])field.dispatchEvent(new Event('change',{bubbles:true}));
        refreshCatalogDesignPreview(form);
        window.alert('Coordenadas cargadas. Verificá el punto y activá la tarifa automática en Pedidos y entregas. Guardá y publicá para aplicar los cambios.');
        return;
      }
      if(catalogControl.dataset.catalogMap==='gps'){
         if(!navigator.geolocation){window.alert('Este navegador no permite usar GPS. Copiá las coordenadas exactas desde Google Maps.');return;}
         catalogControl.disabled=true;const label=catalogControl.textContent;catalogControl.textContent='Obteniendo ubicación…';
         navigator.geolocation.getCurrentPosition(position=>{catalogControl.disabled=false;catalogControl.textContent=label;if(!form.isConnected||!catalogOwner())return;lat.value=String(Math.round(position.coords.latitude*1e6)/1e6);lon.value=String(Math.round(position.coords.longitude*1e6)/1e6);const active=form.elements.deliveryTariffActive;if(active&&form.elements.deliveryTariffMode?.value==='distance')active.checked=true;for(const field of [lat,lon,...(active?[active]:[])])field.dispatchEvent(new Event('change',{bubbles:true}));refreshCatalogDesignPreview(form);window.alert('Coordenadas del local cargadas. Guardá y publicá los cambios para aplicar la tarifa automática.');},()=>{catalogControl.disabled=false;catalogControl.textContent=label;window.alert('No se pudo obtener la ubicación. Habilitá GPS o copiá las coordenadas desde Google Maps.');},{enableHighAccuracy:true,timeout:12000,maximumAge:0});return;
       }
       if(catalogControl.dataset.catalogMap==='clear'){if(window.confirm('¿Quitar la ubicación pública?')){for(const input of [map,lat,lon,address,city])input.value='';refreshCatalogDesignPreview(form);}return;}
      const link=map.value.trim(),query=[address.value.trim(),city.value.trim()].filter(Boolean).join(', '),coords=lat.value!==''&&lon.value!==''?lat.value+','+lon.value:'';
      if(catalogControl.dataset.catalogMap==='view'&&link){if(!validCatalogMap(link)){window.alert('Revisá el enlace de Google Maps.');return;}window.open(link,'_blank','noopener,noreferrer');return;}
      const term=catalogControl.dataset.catalogMap==='search'?query:coords||query;if(!term){window.open('https://www.google.com/maps','_blank','noopener,noreferrer');return;}
      window.open('https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(term),'_blank','noopener,noreferrer');return;
    }
    if(event.target.closest('[data-catalog-test-wa]')){
      if(!catalogOwner())return;
      const test=event.target.closest('[data-catalog-test-wa]'),index=test.getAttribute('data-catalog-test-wa');
      const n=catalogWhatsapp((/^[0-3]$/.test(index)?$('#catalogContactNumber'+index):$('#catalogWhatsapp'))?.value);
      if(!n){window.alert('Ingresá un número válido para probar WhatsApp.');return;}
      window.open('https://wa.me/'+n+'?text='+encodeURIComponent('Hola, estoy probando el contacto de mi catálogo.'),'_blank','noopener,noreferrer');return;
    }
    if(event.target.closest('[data-catalog-copy],[data-catalog-share]')){
      const c=catalogPageData,link=canConfigureCatalog()&&c?.accepting?catalogLink(c.path):'';
      if(!link)return;
      if(event.target.closest('[data-catalog-share]'))window.open('https://wa.me/?text='+encodeURIComponent('Conocé nuestro catálogo y realizá tu pedido: '+link),'_blank','noopener,noreferrer');
      else try{await navigator.clipboard.writeText(link);if($('#catalogSettingsStatus'))$('#catalogSettingsStatus').textContent='Enlace copiado.';const shareStatus=$('[data-catalog-share-status]');if(shareStatus)shareStatus.textContent='Enlace copiado.';}catch(_){window.prompt('Copiá tu enlace:',link);}
      return;
    }
    const branchUnassign=event.target.closest('[data-branch-unassign]');
    if(branchUnassign){
      const email=window.prompt('Correo del usuario al que se le quitará el acceso a esta sucursal:');
      if(!email)return;
      if(!window.confirm('¿Revocar el acceso de este usuario a la sucursal?'))return;
      try{await api('branches','PATCH',{action:'unassign_user',branchId:branchUnassign.dataset.branchUnassign,email});window.alert('Acceso revocado.');}
      catch(error){window.alert(error.message||'No se pudo revocar el acceso.');}
      return;
    }
    const branchAssign=event.target.closest('[data-branch-assign]');
    if(branchAssign){
      const email=window.prompt('Correo del usuario que tendrá acceso a esta sucursal:');
      if(!email)return;
      try{await api('branches','PATCH',{action:'assign_user',branchId:branchAssign.dataset.branchAssign,email});window.alert('Usuario asignado. Al volver a iniciar sesión verá las sucursales permitidas.');}
      catch(error){window.alert(error.message||'No se pudo asignar el usuario.');}
      return;
    }
    const branchEdit=event.target.closest('[data-branch-edit]');
    if(branchEdit){
      const id=branchEdit.dataset.branchEdit;
      const name=window.prompt('Nombre de la sucursal:',branchEdit.dataset.name||'');if(name===null)return;
      const address=window.prompt('Dirección:',branchEdit.dataset.address||'');if(address===null)return;
      const phone=window.prompt('Teléfono:',branchEdit.dataset.phone||'');if(phone===null)return;
      const managerName=window.prompt('Responsable:',branchEdit.dataset.manager||'');if(managerName===null)return;
      try{await api('branches','PATCH',{id,name,address,phone,managerName});cache={};await loadModule('branches');}
      catch(error){window.alert(error.message||'No se pudo actualizar la sucursal.');}
      return;
    }
    const branchToggle=event.target.closest('[data-branch-toggle]');
    if(branchToggle){
      const active=branchToggle.dataset.active==='true';
      if(active&&!window.confirm('¿Desactivar esta sucursal? Los pedidos históricos se conservarán.'))return;
      try{await api('branches','PATCH',{id:branchToggle.dataset.branchToggle,active:!active});cache={};await loadModule('branches');}
      catch(error){window.alert(error.message||'No se pudo cambiar el estado de la sucursal.');}
      return;
    }
    const proofButton=event.target.closest('[data-order-proof]');
    if(proofButton){await openOrderProof(proofButton);return;}
    const collect=event.target.closest('[data-catalog-collect]');
    if(collect){
      const box=collect.closest('[data-order-payment-box]'),method=box?.querySelector('[data-catalog-payment]')?.value,id=collect.dataset.catalogCollect,total=Number(box?.dataset.orderTotal),key=orderPaymentKey(id);
      if(collect.disabled||!box||!canOrderCollect()||!['Efectivo','Transferencia'].includes(method)||!Number.isFinite(total)||total<=0||orderPaymentBusy.has(key))return;
      let loyalty;try{loyalty=orderLoyaltyCode(box);}catch(error){window.alert(error.message);return;}
      const scope=erpScope(),branch=activeBranchId;
      if(!window.confirm('¿Confirmás el cobro de '+money(total)+' por '+method+'?'))return;
      if(scope!==erpScope()||branch!==activeBranchId||orderPaymentBusy.has(key))return;
      orderPaymentBusy.add(key);
      const controls=[...box.querySelectorAll('button,select')],notice=box.querySelector('[data-order-payment-status]');controls.forEach(c=>c.disabled=true);
      if(notice)notice.textContent='Registrando cobro…';
      try{const result=await api('delivery','PATCH',{id,op:'collect',method,total,confirmed:true,...loyalty},'orderPayment=1');if(scope===erpScope()&&branch===activeBranchId){orderPaymentDraft.delete(key);cache={};if(notice)notice.textContent='Cobro registrado';if(loyalty.loyaltyCode)window.alert(result.loyalty?.ok?'Cobro confirmado. Sello acreditado.':'Cobro confirmado, sello pendiente: '+(result.loyalty?.error||'No se confirmó el sello.')+' · '+(result.saleNumber||''));window.dispatchEvent(new CustomEvent('mattsystem:order-income-changed'));if(currentModule==='delivery')await loadModule('delivery');}}
      catch(error){if(scope===erpScope()&&branch===activeBranchId&&notice){notice.textContent=error.message||'No se pudo registrar el cobro. Revisá el pedido antes de reintentar.';notice.classList.add('text-danger');}}
      finally{orderPaymentBusy.delete(key);controls.forEach(c=>c.disabled=false);}
      return;
    }
    const deliveryUpdate=event.target.closest('[data-delivery-update]');
    if(deliveryUpdate){
      const row=deliveryUpdate.closest('tr'),status=row?.querySelector('[data-delivery-status]')?.value;
      if(!status)return;
      deliveryUpdate.disabled=true;
      try{await api('delivery','PATCH',{id:deliveryUpdate.dataset.deliveryUpdate,action:'status',status});cache={};await loadModule('delivery');}
      catch(error){window.alert(error.message||'No se pudo actualizar el estado del pedido.');}
      finally{deliveryUpdate.disabled=false;}
      return;
    }
    if(event.target.closest('#erpRequestModuleButton')){
      const panel=$('#erpRequestPanel');if(!panel)return;
      const opening=panel.hidden;
      syncRequestControls();
      if(opening){
        panel.hidden=false;
        await refreshRequestableOptions();
        await loadModuleRequestHistory();
        if($('#erpRequestModuleSelect')?.disabled)panel.hidden=false;
      }else panel.hidden=true;
      return;
    }
    const quoteResponse=event.target.closest('[data-module-quote-response]');
    if(quoteResponse){
      const action=quoteResponse.dataset.moduleQuoteResponse;
      if(action==='accept'&&!window.confirm('¿Confirmás que aceptás esta cotización? La ampliación se habilitará después de la validación del administrador.'))return;
      quoteResponse.disabled=true;
      try{await window.PanaderiaAuth.api('/api/business/module-requests',{method:'PATCH',body:JSON.stringify({id:quoteResponse.dataset.id,action})});await loadModuleRequestHistory();window.alert(action==='accept'?'Cotización aceptada. El administrador revisará la habilitación.':'Cotización rechazada.');}
      catch(error){window.alert(error.message||'No se pudo responder la cotización.');}
      finally{quoteResponse.disabled=false;}
      return;
    }
    if(event.target.closest('#erpSendModuleRequest')){
      const button=$('#erpSendModuleRequest'),key=$('#erpRequestModuleSelect')?.value;
      if(!key)return;
      button.disabled=true;
      try{await window.PanaderiaAuth.api('/api/business/module-requests',{method:'POST',body:JSON.stringify({moduleKey:key})});window.alert('Solicitud enviada. El administrador revisará la ampliación.');syncRequestControls();await refreshRequestableOptions();await loadModuleRequestHistory();}
      catch(error){window.alert(error.message||'No se pudo enviar la solicitud.');}
      finally{button.disabled=false;}
      return;
    }
    const add=event.target.closest('[data-erp-add-row]');
    if(add){const kind=add.dataset.erpAddRow,container=$(kind==='sale'?'#erpSaleItems':kind==='purchase'?'#erpPurchaseItems':kind==='delivery'?'#erpDeliveryItems':'#erpRecipeIngredients');if(container){container.insertAdjacentHTML('beforeend',kind==='sale'?saleItemRow():kind==='purchase'?purchaseItemRow():kind==='delivery'?deliveryItemRow():recipeIngredientRow());if(kind==='delivery')refreshOrderScanSheet(container.closest('form[data-erp-form="delivery"]'));}return;}
    const removeRow=event.target.closest('[data-erp-remove-row]');
    if(removeRow){const row=removeRow.closest('.erp-line-item'),parent=row?.parentElement;if(parent?.querySelectorAll('.erp-line-item').length>1){const form=row.closest('form[data-erp-form="delivery"]');row.remove();refreshOrderScanSheet(form);}return;}
    const tab=event.target.closest('[data-erp-tab]');
    if(tab){
      if(clientV1()&&(tab.dataset.erpTab===currentModule||window.MattsystemClientNavigationGuard?.()===false))return;
      selectModule(tab.dataset.erpTab);
      renderTabs();loadModule(currentModule);return;
    }
    const reverseOrder=event.target.closest('[data-reverse-paid-order]');
    if(reverseOrder){openPaidOrderReversal(reverseOrder);return;}
    const cancelSale=event.target.closest('[data-erp-cancel-sale]');
    const cancelPurchase=event.target.closest('[data-erp-cancel-purchase]');
    const remove=event.target.closest('[data-erp-delete]');
    const production=event.target.closest('[data-erp-production]');

    const editDebt=event.target.closest('[data-erp-edit-debt]');
    const cancelDebt=event.target.closest('[data-erp-cancel-debt]');
    const reversePayment=event.target.closest('[data-erp-reverse-payment]');
    try{
      if(editDebt){
        const description=window.prompt('Concepto de la deuda:',editDebt.dataset.description||'');if(description===null)return;
        const amount=window.prompt('Importe total de la deuda (Gs.):',editDebt.dataset.amount||'');if(amount===null)return;
        const dueDate=window.prompt('Vencimiento (AAAA-MM-DD, vacío si no corresponde):',editDebt.dataset.due||'');if(dueDate===null)return;
        await api('receivables','PATCH',{action:'debt_update',id:editDebt.dataset.erpEditDebt,description,amount:parseGsAmount(amount),dueDate:dueDate||null});
      }
      else if(cancelDebt){
        if(!window.confirm('¿Anular esta deuda? Solo se permite si no tiene pagos activos.'))return;
        const reason=window.prompt('Motivo de anulación:');if(!reason)return;
        await api('receivables','PATCH',{action:'debt_cancel',id:cancelDebt.dataset.erpCancelDebt,reason});
      }
      else if(reversePayment){
        if(!window.confirm('¿Anular este pago? Se registrará el movimiento de reversión en finanzas.'))return;
        const reason=window.prompt('Motivo de anulación:');if(!reason)return;
        await api('receivables','PATCH',{action:'reverse_payment',paymentId:reversePayment.dataset.erpReversePayment,reason});
      }
      else if(cancelSale){if(!window.confirm('¿Anular la venta completa y devolver los productos al inventario? Si se pagó en efectivo, se registrará la devolución en la caja abierta. Los reintegros bancarios o de tarjeta se realizan por separado.'))return;await api('sales','PATCH',{id:cancelSale.dataset.erpCancelSale,action:'cancel'});window.dispatchEvent(new CustomEvent('mattsystem:order-income-changed'));}
      else if(cancelPurchase){if(!window.confirm('¿Anular esta compra y descontar el stock ingresado?'))return;await api('purchases','PATCH',{id:cancelPurchase.dataset.erpCancelPurchase,action:'cancel'});}
      else if(remove){if(!window.confirm('¿Desactivar este registro? Los datos históricos se conservarán.'))return;await api(remove.dataset.erpDelete,'DELETE',{id:remove.dataset.id});}
      else if(production){if(production.dataset.action==='complete'){const produced=window.prompt('Cantidad realmente producida:','1');if(produced===null)return;const waste=window.prompt('Cantidad perdida en producción:','0');if(waste===null)return;await api('production','PATCH',{id:production.dataset.erpProduction,action:'complete',producedQuantity:Number(produced),wasteQuantity:Number(waste)});}else{await api('production','PATCH',{id:production.dataset.erpProduction,status:production.dataset.status});}}
      else if(event.target.closest('#erpExportCsv')){exportCsv();return;}
      else if(event.target.closest('#erpPrintReport')){window.print();return;}
      else return;
      cache={};await loadModule(currentModule);
    }catch(error){window.alert(error.message||'No se pudo completar la acción.');}
  }
  function exportCsv(){
    const rows=cache.reports?.months||[];
    const csv=[['Mes','Ventas','Otros ingresos','Costo de ventas','Gastos','Resultado neto'],...rows.map(r=>[r.month,r.sales,r.other_income,r.cost_of_goods,r.expenses,r.net_profit])]
      .map(row=>row.map(value=>'"'+String(value??'').replace(/"/g,'""')+'"').join(';')).join('\r\n');
    const blob=new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8;'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='informe-mensual-gestion-negocio.csv';a.click();URL.revokeObjectURL(url);
  }
  document.addEventListener('input',event=>{
    if(event.target?.matches('[data-preparation-search]')){const query=event.target.value.trim().toLocaleLowerCase('es');event.target.closest('[data-preparation-panel]')?.querySelectorAll('[data-preparation-row]').forEach(row=>{row.hidden=!!query&&!row.querySelector('div').textContent.toLocaleLowerCase('es').includes(query);});return;}
    if(['msInventorySearch','msInventoryStockFilter'].includes(event.target?.id)){const query=($('#msInventorySearch')?.value||'').trim().toLocaleLowerCase('es'),filter=$('#msInventoryStockFilter')?.value||'all';let visible=0;document.querySelectorAll('#msInventoryProducts [data-stock-product]').forEach(row=>{const state=row.dataset.stockState;row.hidden=(!!query&&!row.textContent.toLocaleLowerCase('es').includes(query))||(filter!=='all'&&(filter==='attention'?!['out','low'].includes(state):state!==filter));if(!row.hidden)visible++;});const empty=$('#msInventoryNoMatches');if(empty)empty.hidden=visible>0;return;}
    if(event.target?.matches?.('[data-catalog-product-filter],[name="productIds"]')&&event.target.closest('[data-erp-form="catalog-settings"]')){
      if(!event.target.closest('.ms-catalog-workspace'))refreshCatalogProductFilters(event.target.closest('form'));
      return;
    }
    if(event.target?.id!=='receivablesSearch')return;
    const query=event.target.value.trim().toLowerCase();
    const table=event.target.closest('.panel')?.querySelector('tbody');
    table?.querySelectorAll('tr').forEach(row=>{row.hidden=query!==''&&!row.textContent.toLowerCase().includes(query);});
  });
  document.addEventListener('click',async event=>{
    const button=event.target.closest('[data-catalog-draft-action]');if(!button||!canConfigureCatalog()||!catalogPageActive()||!catalogDraftReady||!catalogDraft||catalogDraftBusy||button.disabled)return;
    event.preventDefault();const action=button.dataset.catalogDraftAction,scope=erpScope(),content=$('#catalogPageContent'),form=content?.querySelector('[data-erp-form="catalog-settings"]');
    if(!['publish','discard'].includes(action)||!form)return;
    if(action==='publish'&&catalogWorkspaceDirty(form)){window.alert('Guardá primero los cambios del formulario en el borrador.');return;}
    if(catalogWorkspaceOtherDraft(form)&&!window.confirm('Hay cambios sin guardar en otras secciones. ¿Continuar y descartarlos?'))return;
    if(!window.confirm(action==='publish'?'¿Publicar el borrador guardado? Los compradores verán la configuración aplicada.':'¿Descartar el borrador privado y sus cambios sin guardar? La configuración publicada no se modificará.'))return;
    catalogDraftBusy=true;button.disabled=true;
    const status=content.querySelector('[data-catalog-draft-status]');
    try{
      await window.PanaderiaAuth.api('/api/business/catalog-draft',{method:'POST',body:JSON.stringify({action,revision:catalogDraft.revision})});
      if(scope!==erpScope()||!canConfigureCatalog()||!catalogPageActive())return;
      await loadCatalogPage();
      if(scope===erpScope()){const banner=$('[data-catalog-draft-banner]');if(banner){const message=document.createElement('p');message.className='small text-success mb-0 mt-2';message.setAttribute('role','status');message.textContent=action==='publish'?'Configuración publicada.':'Borrador descartado.';banner.appendChild(message);}}
    }catch(error){if(scope===erpScope()&&status)status.textContent=error.message||'No se pudo completar la operación.';}
    finally{if(scope===erpScope())catalogDraftBusy=false;button.disabled=false;}
  });
  document.addEventListener('click',event=>{
    const control=event.target.closest('[data-delivery-band-add],[data-delivery-band-remove]');if(!control||!catalogOwner())return;
    const form=control.closest('[data-erp-form="catalog-settings"]'),editor=form?.querySelector('[data-delivery-tariff-editor]');if(!editor)return;
    if(control.hasAttribute('data-delivery-band-add')&&editor.querySelectorAll('[data-delivery-band]').length<20)editor.querySelector('[data-delivery-bands]').insertAdjacentHTML('beforeend',deliveryTariffBandRow());
    else if(control.hasAttribute('data-delivery-band-remove'))control.closest('[data-delivery-band]')?.remove();
    syncDeliveryTariffEditor(form);refreshCatalogDesignPreview(form);
  });
  document.addEventListener('submit',submitForm);
  // Prefer the professional link from the existing availability page as well.
  document.addEventListener('click',async event=>{
    const copy=event.target.closest('#copyCatalogLink');
    if(!copy||!canConfigureCatalog())return;
    event.preventDefault();event.stopImmediatePropagation();
    if(copy.disabled)return;copy.disabled=true;const scope=erpScope();
    try{
      const c=await window.PanaderiaAuth.api('/api/business/catalog-settings',{method:'GET'});
      if(scope!==erpScope())return;
      const link=c?.accepting?catalogLink(c.path):'';
      if(link){try{await navigator.clipboard.writeText(link);window.alert('Enlace personalizado copiado.');}catch(_){window.prompt('Copiá el enlace de tu catálogo:',link);}return;}
      window.alert('Configurá y publicá tu catálogo desde Mi catálogo online.');
      $('[data-page-link="catalogo"]')?.click();
    }catch(error){if(scope===erpScope())window.alert(error.message||'No se pudo consultar tu catálogo.');}
    finally{copy.disabled=false;}
  },true);
  document.addEventListener('click',clickAction);
  window.addEventListener('panaderia:authenticated',event=>{syncCatalogNavigation();if(catalogPageActive())loadCatalogPage();activate(event.detail||user());});
  window.addEventListener('panaderia:expenses-saved',event=>{
    const scope=event.detail||{},businessId=String(window.PanaderiaAuth?.selectedBusinessId||user()?.businessId||'');
    if(scope.userId!==String(user()?.id||'')||scope.businessId!==businessId||scope.branchId!==activeBranchId)return;
    delete cache.cash;delete cache.reports;
    if(['cash','reports'].includes(currentModule))loadModule(currentModule);
  });
  window.addEventListener('panaderia:open-erp-module',event=>{
    const module=String(event.detail?.module||'');
    if(!labels[module]||!canModule(module))return;
    selectModule(module);syncNavigation();renderTabs();loadModule(module);
  });
  window.addEventListener('panaderia:pagenavigate',event=>{
    if(event.detail?.page==='dashboard'&&shiftAvailable())void refreshShift();
    if(event.detail?.page!=='pedidos')stopWaiterWorkspace();
    if(event.detail?.page!=='pedidos')cartaOrderShortcut=null;
    directKitchenPage=event.detail?.page==='cocina';
    directDispatchPage=event.detail?.page==='repartos';
    directOrdersPage=directKitchenPage||directDispatchPage||event.detail?.page==='pedidos';
    deliveryKitchenView=directKitchenPage;
    syncNavigation();syncCatalogNavigation();
    cartaRevision++;cartaData=null;cartaDataScope=null;closeCartaPresentation();cartaPageObserver?.disconnect();cartaPageObserver=null;$('#cartaPageContent')?.replaceChildren();
    if(event.detail?.page==='carta'){stopGastroPulse();void loadCartaPage();return;}
    if(event.detail?.page==='catalogo'){loadCatalogPage();return;}
    catalogPageRevision++;catalogPageData=null;catalogWorkspaceStep='overview';$('#catalogPageContent')?.replaceChildren();
    if(directOrdersPage){if(!ensureUi()||!canModule('delivery')||(directKitchenPage&&(!gastroBusiness()||!allowed('delivery.kitchen')||user()?.isPlatformAdmin===true))||(directDispatchPage&&(!gastroBusiness()||(!allowed('delivery.dispatch')&&!allowed('delivery.manage'))||user()?.isPlatformAdmin===true)))return;$('#page-erp')?.classList.add('active');selectModule('delivery');renderTabs();loadModule('delivery');return;}
    renderTabs();
    if(event.detail?.page==='erp'&&!$('#erpContent')?.closest('#licensedModuleContent'))loadModule(currentModule);
  });
  Promise.resolve(window.PanaderiaAuthReady).then(u=>{syncCatalogNavigation();return activate(u);}).catch(()=>{});
})();

