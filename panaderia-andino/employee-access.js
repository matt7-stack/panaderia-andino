(function () {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[char]));
  const groups = [
    { title: 'Ventas y notas', module: 'sales', items: [['sales.view', 'Ver ventas y notas'], ['sales.create', 'Registrar ventas y notas'], ['sales.cancel', 'Anular ventas']] },
    { title: 'Autorizaciones comerciales', items: [['sales.price_override', 'Modificar precios de venta'], ['sales.discount', 'Aplicar descuentos en ventas'], ['delivery.price_override', 'Modificar precios y envío de pedidos'], ['delivery.discount', 'Aplicar descuentos en pedidos']] },
    { title: 'Productos', module: 'products', items: [['products.view', 'Ver productos'], ['products.manage', 'Administrar productos']] },
    { title: 'Inventario', module: 'inventory', items: [['inventory.view', 'Consultar existencias'], ['inventory.manage', 'Registrar movimientos de stock']] },
    { title: 'Fidelidad', items: [['loyalty.operate','Registrar sellos y canjear premios (complemento activo)']] },
    { title: 'Clientes y proveedores', items: [['customers.view', 'Ver clientes'], ['customers.manage', 'Administrar clientes'], ['suppliers.view', 'Ver proveedores'], ['suppliers.manage', 'Administrar proveedores']] },
    { title: 'Compras', module: 'purchases', items: [['purchases.view', 'Ver compras'], ['purchases.create', 'Registrar compras']] },
    { title: 'Caja y finanzas', module: 'cash', items: [['cash.view', 'Ver movimientos de caja'], ['cash.manage', 'Registrar movimientos de caja'], ['cash.open', 'Abrir caja'], ['cash.close', 'Cerrar caja']] },
    { title: 'Producción', items: [['recipes.view', 'Ver recetas'], ['recipes.manage', 'Administrar recetas'], ['production.view', 'Ver producción'], ['production.manage', 'Registrar producción']] },
    { title: 'Informes', items: [['reports.view', 'Consultar informes'], ['reports.export', 'Exportar informes']] },
    { title: 'Cuentas por cobrar', items: [['receivables.view', 'Consultar cuentas por cobrar'], ['receivables.manage', 'Registrar deudas y pagos']] },
    { title: 'Sucursales', items: [['branches.view', 'Consultar sucursales'], ['branches.manage', 'Administrar sucursales']] },
    { title: 'Pedidos y entregas', module: 'delivery', items: [['delivery.view', 'Consultar pedidos y entregas'], ['delivery.manage', 'Registrar pedidos y actualizar entregas']] },
    { title: 'Cocina (menú gastronómico)', items: [['delivery.kitchen', 'Consultar órdenes, iniciar preparación y marcar como listo (sin importes ni datos de contacto)']] },
    { title: 'Mozo', gastronomic: true, items: [['delivery.waiter','Enviar pedidos de mesa a cocina']] },
    { title: 'Repartidor (menú gastronómico)', gastronomic: true, items: [['delivery.dispatch', 'Consultar únicamente repartos, abrir ubicación GPS y marcar en camino o entregado']] }
  ];
  const allPermissionKeys = groups.flatMap(group => group.items.map(item => item[0]));
  // Presets are permission templates, never new roles or authorization bypasses.
  const workProfiles = Object.freeze({
    "waiter":{"label":"Mozo","description":"Carta y pedidos de mesa, sin cobros.","permissions":["delivery.view","delivery.waiter"]},
    "cashier": {
      "label": "Cajero",
      "description": "Carta, pedidos y cobros de caja según la licencia. Sin descuentos ni cambios de precio por defecto.",
      "permissions": [
        "delivery.view",
        "delivery.manage",
        "cash.view",
        "cash.open",
        "cash.close",
        "sales.view",
        "sales.create"
      ]
    },
    "kitchen": {
      "label": "Cocinero",
      "description": "Órdenes de cocina, iniciar preparación y marcar como listo.",
      "permissions": [
        "delivery.kitchen"
      ]
    },
    "dispatch": {
      "label": "Repartidor",
      "description": "Repartos, ubicación y estados de entrega.",
      "permissions": [
        "delivery.dispatch"
      ]
    }
  });
  function profileEligible() {
    const user=authUser();
    return isOwner() && user?.is_platform_admin!==true && user?.license?.valid===true &&
      ['restaurantes','cafeterias_bares'].includes(user?.businessConfig?.industry) &&
      Array.isArray(user?.license?.modules) && user.license.modules.includes('delivery');
  }
  function installCreateProfiles(target) {
    const role=$('#businessEmployeeRole');
    if(!role||!target)return;
    let wrapper=$('#businessEmployeeWorkProfile');
    if(!wrapper) {
      wrapper=document.createElement('div');
      wrapper.id='businessEmployeeWorkProfile';
      wrapper.className='border rounded-3 p-3 mb-3';
      wrapper.innerHTML='<label class="form-label fw-semibold" for="businessEmployeeWorkProfileSelect">Perfil de trabajo</label>'+
        '<select class="form-select" id="businessEmployeeWorkProfileSelect"><option value="custom">Personalizado · elegir permisos</option>'+
        Object.entries(workProfiles).map(([key,profile])=>'<option value="'+escapeHtml(key)+'">'+escapeHtml(profile.label)+'</option>').join('')+
        '</select><p class="small text-muted mt-2 mb-0" id="businessEmployeeWorkProfileHint" aria-live="polite">Elegí un perfil para limitar el acceso a las tareas de esa persona. Usá Personalizado para elegir otros permisos.</p>';
      target.before(wrapper);
    }
    wrapper.hidden=!profileEligible()||role.value!=='employee';
  }
  function profilePermissions(value) {
    const profile=workProfiles[value];
    if(!profile)return [];
    const owner=authUser(),licensed=owner?.license?.modules||[],configured=owner?.businessConfig?.modules||[];
    return profile.permissions.filter(key=>licensed.includes(key.split('.')[0])&&configured.includes(key.split('.')[0]));
  }
  function matchingProfile(permissions) {
    const keys=Object.keys(permissions||{}).filter(key=>permissions[key]===true);
    return Object.keys(workProfiles).find(key=>{const expected=profilePermissions(key);return expected.length>0&&expected.length===keys.length&&keys.every(k=>expected.includes(k));})||'custom';
  }
  function applyProfileToFields(container,value) {
    const fixed=Object.hasOwn(workProfiles,value),selected=new Set(profilePermissions(value));
    container?.querySelectorAll('[data-permission]').forEach(input=>{
      if(fixed)input.checked=selected.has(input.dataset.permission);
      input.disabled=fixed;
      input.closest('label').hidden=fixed&&!selected.has(input.dataset.permission);
    });
    container?.querySelectorAll('.col-12.col-lg-6').forEach(group=>{group.hidden=fixed&&![...group.querySelectorAll('[data-permission]')].some(input=>input.checked);});
  }
  function applyCreateProfile(value) {
    if(!profileEligible()||$('#businessEmployeeRole')?.value!=='employee')return;
    applyProfileToFields($('#businessEmployeeCreatePermissions'),value);
    const hint=$('#businessEmployeeWorkProfileHint');
    if(hint)hint.textContent=workProfiles[value]?workProfiles[value].description+' Para otros permisos, elegí Personalizado.':'Elegí los permisos específicos de esta cuenta.';
  }
  function editProfileMarkup(employee,canEdit) {
    if(!canEdit||employee.role!=='employee'||!profileEligible())return '';
    const current=matchingProfile(employee.permissions);
    return '<label class="form-label mt-3 mb-1">Perfil de trabajo<select class="form-select form-select-sm" data-edit-work-profile><option value="custom" '+(current==='custom'?'selected':'')+'>Personalizado · elegir permisos</option>'+Object.entries(workProfiles).map(([key,profile])=>'<option value="'+key+'" '+(key===current?'selected':'')+'>'+escapeHtml(profile.label)+'</option>').join('')+'</select></label><p class="small text-muted mb-1" data-edit-profile-hint>'+escapeHtml(workProfiles[current]?.description||'Elegí los permisos de esta cuenta.')+'</p>';
  }
  const interfaceVersions = [['complete','Versión 1 · Completa'],['intermediate','Versión 2 · Operativa'],['simple','Versión 3 · Esencial']];
  const interfaceProfiles = [['auto','Según sus permisos'],['waiter','Mozo'],['cashier','Cajero'],['kitchen','Cocinero'],['dispatch','Repartidor'],['sales','Vendedor'],['inventory','Encargado de inventario'],['services','Barbería o salón']];
  function employeeInterface(value) {
    const data=value&&typeof value==='object'?value:{};
    return {assignedVersion:interfaceVersions.some(([key])=>key===data.assignedVersion)?data.assignedVersion:'simple',allowChange:data.allowChange===true,profile:interfaceProfiles.some(([key])=>key===data.profile)?data.profile:'auto'};
  }
  function interfaceMarkup(employee,canEdit) {
    if(!canEdit||employee.role!=='employee')return '';
    const settings=employeeInterface(employee.employeeInterface);
    const options=(values,current)=>values.map(([value,label])=>'<option value="'+value+'"'+(current===value?' selected':'')+'>'+label+'</option>').join('');
    return '<fieldset class="border rounded-3 p-3 mt-3" data-employee-interface-settings><legend class="float-none w-auto px-2 fs-6 fw-semibold mb-0">Interfaz del empleado</legend>'+
      '<div class="row g-2"><label class="col-12 col-md-6 form-label mb-0"><span class="d-block mb-1">Versión predeterminada</span><select class="form-select form-select-sm" data-employee-interface-version>'+options(interfaceVersions,settings.assignedVersion)+'</select></label>'+
      '<label class="col-12 col-md-6 form-label mb-0"><span class="d-block mb-1">Pantalla de inicio</span><select class="form-select form-select-sm" data-employee-interface-profile>'+options(interfaceProfiles,settings.profile)+'</select></label></div>'+
      '<label class="form-check d-flex gap-2 mt-3 mb-2"><input type="checkbox" class="form-check-input" data-employee-interface-change'+(settings.allowChange?' checked':'')+'><span class="form-check-label">Permitir que cambie su versión</span></label>'+
      '<p class="small text-muted mb-2" data-employee-interface-help>La pantalla muestra únicamente las funciones que ya tiene autorizadas.</p>'+
      '<div class="d-flex justify-content-between align-items-center gap-2 flex-wrap"><p class="small mb-0" data-employee-interface-status role="status" aria-live="polite"></p><button type="button" class="btn btn-sm btn-outline-primary" data-save-employee-interface>Guardar interfaz</button></div></fieldset>';
  }
  function resetCreateProfileHint() {
    const hint=$('#businessEmployeeWorkProfileHint');
    if(hint)hint.textContent='Elegí un perfil para limitar el acceso a las tareas de esa persona. Usá Personalizado para elegir otros permisos.';
  }
  let loading = false, sessionEpoch = 0;
  const sessionCurrent = (epoch,user) => epoch === sessionEpoch && authUser() === user;

  function authUser() { return window.PanaderiaAuth?.user || null; }
  function canManage() {
    const user = authUser();
    return !!user && user.isPlatformAdmin !== true && ['admin','supervisor'].includes(user.role);
  }
  function isOwner() { return authUser()?.role === 'admin' && authUser()?.isPlatformAdmin !== true; }
  async function api(path, options) {
    if (!window.PanaderiaAuth?.api) throw new Error('La sesión todavía no está lista.');
    const epoch=sessionEpoch,user=authUser();
    const result=await window.PanaderiaAuth.api(path, options || {});
    if(!sessionCurrent(epoch,user))throw new Error('Sesión modificada.');
    return result;
  }
  function showAccessLink(link, account = {}) {
    if (!link || !/^\/app\.bundle\.html#acceso=[A-Za-z0-9_-]{43}$/.test(link.path || '')) {
      window.alert('La cuenta quedó registrada. Generá un nuevo enlace desde la lista de usuarios.');
      return;
    }
    const dialog = document.createElement('dialog');
    dialog.dataset.msAccessDialog='1';
    dialog.className = 'border-0 rounded-4 shadow p-4';
    dialog.style.cssText = 'width:min(560px,calc(100vw - 32px));max-height:90vh;overflow:auto';
    dialog.setAttribute('aria-labelledby', 'userAccessLinkTitle');
    dialog.innerHTML = '<h2 class="h4 mb-3" id="userAccessLinkTitle"></h2><p data-access-account></p>' +
      '<p>Copiá el enlace y compartilo directamente con esta persona. Cada usuario elige su propia contraseña; no se envía un correo automáticamente.</p>' +
      '<p class="small text-muted" data-access-expiry></p><label class="form-label" for="userAccessLinkValue">Enlace privado de un solo uso</label>' +
      '<textarea class="form-control mb-2" id="userAccessLinkValue" rows="3" readonly spellcheck="false" autocomplete="off"></textarea>' +
      '<p class="small text-muted">Se muestra solo ahora. Al generar otro, el anterior queda revocado.</p>' +
      '<div class="small mb-3" data-access-copy-status role="status"></div><div class="d-flex justify-content-end gap-2"><button type="button" class="btn btn-outline-secondary" data-access-close>Cerrar</button><button type="button" class="btn btn-bakery" data-access-copy>Copiar enlace</button></div>';
    $('#userAccessLinkTitle', dialog).textContent = link.kind === 'invitation' ? 'Invitación creada' : 'Recuperación de acceso';
    $('[data-access-account]', dialog).textContent = [account.name, account.email].filter(Boolean).join(' · ');
    const expiration = new Date(link.expiresAt);
    $('[data-access-expiry]', dialog).textContent = 'Vence: ' + expiration.toLocaleString('es-PY') +
      (link.kind === 'invitation' ? '. La cuenta pendiente reserva un cupo hasta que el Dueño la dé de baja.' : '. Al guardar la contraseña se cerrarán las sesiones anteriores.');
    const value = $('#userAccessLinkValue', dialog);
    value.value = new URL(link.path, window.location.origin).href;
    $('[data-access-copy]', dialog).addEventListener('click', async () => {
      const status = $('[data-access-copy-status]', dialog);
      try {
        await navigator.clipboard.writeText(value.value);
        status.textContent = 'Enlace copiado. Compartilo únicamente con la persona indicada.';
      } catch (_) {
        value.focus(); value.select();
        status.textContent = 'El navegador no permitió copiarlo automáticamente. Usá Copiar o Ctrl+C sobre el texto seleccionado.';
      }
    });
    $('[data-access-close]', dialog).addEventListener('click', () => dialog.close());
    dialog.addEventListener('close', () => { value.value = ''; dialog.remove(); }, { once: true });
    document.body.appendChild(dialog);
    dialog.showModal();
  }
  window.MattsystemAccessLinks = { show: showAccessLink };
  function permissionMarkup(permissions, prefix, readOnly = false) {
    return groups.filter(group => !group.gastronomic || ['restaurantes','cafeterias_bares'].includes(authUser()?.businessConfig?.industry)).map(group => {
      const items = group.items.map(([key, label]) => {
        const id = prefix + '-' + key.replaceAll('.', '-');
        return '<label class="form-check d-flex align-items-center gap-2 mb-0"><input class="form-check-input mt-0 employee-permission" type="checkbox" data-permission="' +
          escapeHtml(key) + '" id="' + escapeHtml(id) + '"' + (permissions?.[key] === true ? ' checked' : '') + (readOnly ? ' disabled' : '') +
          '><span class="form-check-label">' + escapeHtml(label) + '</span></label>';
      }).join('');
      return '<div class="col-12 col-lg-6"><div class="border rounded-3 p-2 h-100"><strong class="d-block mb-2">' +
        escapeHtml(group.module ? (window.MattsystemIndustryProfiles?.title(authUser(),group.module,group.title)||group.title) : group.title) + '</strong><div class="d-grid gap-2">' + items + '</div></div></div>';
    }).join('');
  }
  function readPermissions(container) {
    const result = {};
    for (const key of allPermissionKeys) {
      const input = container?.querySelector('[data-permission="' + key + '"]');
      result[key] = input?.checked === true;
    }
    return result;
  }
  function renderAccounts(employees, isOwner, events) {
    const latestByEmployee = new Map();
    (Array.isArray(events) ? events : []).forEach(event => {
      if (event.employee_user_id && !latestByEmployee.has(event.employee_user_id)) latestByEmployee.set(event.employee_user_id, event.event_type);
    });
    const list = $('#businessEmployeeAccountsList');
    if (!list) return;
    if (!employees.length) {
      list.innerHTML = '<p class="text-muted mb-0">Todavía no hay cuentas de personal. El Dueño puede crear empleados y supervisores desde el formulario.</p>';
      return;
    }
    list.innerHTML = employees.map(employee => {
      const active = employee.active === true;
      const pending = latestByEmployee.get(employee.id) === 'termination_requested';
      const action = active
        ? (isOwner
          ? (pending
            ? '<button class="btn btn-sm btn-outline-warning" type="button" data-employee-offboarding="terminate">Confirmar baja</button><button class="btn btn-sm btn-outline-secondary" type="button" data-employee-offboarding="reject_request">Rechazar solicitud</button>'
            : '<button class="btn btn-sm btn-outline-warning" type="button" data-employee-offboarding="terminate">Dar de baja</button>')
          : (pending
            ? '<span class="badge bg-warning text-dark">Solicitud pendiente</span>'
            : '<button class="btn btn-sm btn-outline-warning" type="button" data-employee-offboarding="request_termination">Solicitar baja</button>'))
        : (isOwner ? '<button class="btn btn-sm btn-outline-success" type="button" data-employee-offboarding="reactivate">Reactivar</button>' : '');
      const roleLabel = employee.role === 'supervisor' ? 'Supervisor' : (workProfiles[matchingProfile(employee.permissions)]?.label||'Empleado');
      const canEdit = isOwner === true;
      const canOffboard = employee.role === 'employee' || isOwner;
      const setupPending = employee.password_setup_pending === true;
      const linkExpiry = employee.access_link_expires_at ? new Date(employee.access_link_expires_at) : null;
      const linkLive = linkExpiry && linkExpiry.getTime() > Date.now();
      const linkStatus = canEdit && active ? (linkExpiry
        ? '<div class="small text-muted mt-2">' + (linkLive ? 'Enlace vigente hasta ' : 'El enlace venció el ') + escapeHtml(linkExpiry.toLocaleString('es-PY')) + '.</div>'
        : (setupPending ? '<div class="small text-muted mt-2">Sin enlace vigente. Generá una invitación nueva.</div>' : '')) : '';
      const accessActions = canEdit && active
        ? '<button class="btn btn-sm btn-outline-primary" type="button" data-employee-access="issue_access_link">' + (setupPending ? 'Nueva invitación' : 'Recuperar acceso') + '</button>' +
          (linkLive ? '<button class="btn btn-sm btn-outline-secondary" type="button" data-employee-access="revoke_access_links">Revocar enlace</button>' : '') : '';
      return '<article class="border rounded-3 p-3 mb-3" data-business-employee="' + escapeHtml(employee.id) + '">' +
        '<div class="d-flex justify-content-between align-items-start flex-wrap gap-2"><div><strong>' + escapeHtml(employee.name) +
        '</strong><div class="small text-muted">' + escapeHtml(employee.email) + ' · ' + roleLabel + '</div></div><div class="d-flex align-items-center gap-2 flex-wrap">' +
        '<span class="badge ' + (active ? (setupPending ? 'bg-warning text-dark' : 'bg-success') : 'bg-secondary') + '">' + (active ? (setupPending ? 'Invitación pendiente · cupo reservado' : 'Activa') : 'Baja registrada') + '</span>' +
        accessActions + (canOffboard ? action : '') + '</div></div>' + linkStatus + interfaceMarkup(employee,canEdit) + editProfileMarkup(employee,canEdit) + '<div class="row g-2 mt-2" data-employee-permission-fields>' +
        permissionMarkup(employee.permissions || {}, 'employee-' + employee.id, !canEdit) +
        '</div>' + (canEdit ? '<details class="border rounded-3 p-2 mt-3"><summary>Actividad de los últimos 30 días</summary><button class="btn btn-sm btn-outline-bakery mt-2" type="button" data-employee-activity-load>Consultar actividad</button><div class="mt-2 small" role="status" data-employee-activity-results></div></details>' : '') + (canEdit ? '<div class="d-flex justify-content-end mt-3"><button class="btn btn-sm btn-bakery" type="button" data-save-business-employee-permissions>Guardar permisos</button></div>' : '') + '</article>';
    }).join('');
    list.querySelectorAll('[data-edit-work-profile]').forEach(select=>applyProfileToFields(select.closest('[data-business-employee]').querySelector('[data-employee-permission-fields]'),select.value));
  }
  function renderOffboardingEvents(events) {
    const list = $('#businessEmployeeOffboardingHistory');
    if (!list) return;
    if (!events.length) {
      list.innerHTML = '<p class="text-muted mb-0">Todavía no hay bajas ni solicitudes registradas.</p>';
      return;
    }
    const labels = { terminated: 'Baja confirmada', termination_requested: 'Solicitud de baja', termination_rejected: 'Solicitud rechazada', reactivated: 'Reactivación' };
    list.innerHTML = events.map(event => {
      const date = event.created_at ? new Date(event.created_at).toLocaleString('es-PY') : 'Fecha no disponible';
      return '<article class="border-bottom py-2"><div class="d-flex justify-content-between flex-wrap gap-2"><strong>' +
        escapeHtml(event.employee_name || event.employee_email || 'Empleado') + ' · ' + escapeHtml(labels[event.event_type] || 'Movimiento') +
        '</strong><small class="text-muted">' + escapeHtml(date) + '</small></div><div class="small text-muted">Registró: ' +
        escapeHtml(event.actor_name || 'Usuario no disponible') + '</div>' +
        (event.reason ? '<div class="small mt-1">Motivo: ' + escapeHtml(event.reason) + '</div>' : '') +
        (event.notes ? '<div class="small mt-1">Observaciones: ' + escapeHtml(event.notes) + '</div>' : '') + '</article>';
    }).join('');
  }
  async function loadEmployees() {
    const panel = $('#supervisorEmployeeAccounts');
    if (!panel || !canManage() || loading) return;
    const owner = isOwner();
    const createForm = $('#businessEmployeeCreateForm');
    if (createForm) createForm.hidden = !owner;
    loading = true;
    const epoch=sessionEpoch,user=authUser();
    const refresh = $('#refreshBusinessEmployees');
    if (refresh) refresh.disabled = true;
    try {
      const result = await api('/api/business/users');
      if(!sessionCurrent(epoch,user))return;
      const employees = Array.isArray(result.employees) ? result.employees : [];
      const events = Array.isArray(result.events) ? result.events : [];
      const limits = result.limits || {};
      const limitText = limits.employeeLimit == null ? 'sin límite fijo' : String(limits.employeeLimit);
      const active = Number(limits.activeEmployees || 0);
      const remaining = limits.remaining == null ? 'sin límite fijo' : String(limits.remaining);
      const summary = $('#businessEmployeeLimit');
      if (summary) summary.textContent = 'Plan ' + (limits.plan || 'actual') + ' · ' + active + ' cupos ocupados (supervisores y empleados, incluidas invitaciones pendientes) · límite ' + limitText + ' · disponibles ' + remaining + '.';
      renderAccounts(employees, authUser()?.role === 'admin', events);
      renderOffboardingEvents(events);
    } catch (error) {
      if(!sessionCurrent(epoch,user))return;
      const list = $('#businessEmployeeAccountsList');
      if (list) list.innerHTML = '<p class="text-danger mb-0">' + escapeHtml(error.message || 'No se pudieron cargar las cuentas.') + '</p>';
      const summary = $('#businessEmployeeLimit');
      if (summary) summary.textContent = 'No se pudo consultar el límite de usuarios de la licencia.';
    } finally {
      if(sessionCurrent(epoch,user)){
        loading = false;
        if (refresh) refresh.disabled = false;
      }
    }
  }
  function initializeCreatePermissions() {
    const target = $('#businessEmployeeCreatePermissions');
    if (target && !target.dataset.ready) {
      target.innerHTML = permissionMarkup({}, 'new-employee');
      target.dataset.ready = 'true';
    }
    if(target)installCreateProfiles(target);
  }
  async function createEmployee(event) {
    event.preventDefault();
    if (!isOwner()) { window.alert('Solo el Dueño puede crear cuentas.'); return; }
    const epoch=sessionEpoch,user=authUser();
    const form = event.currentTarget;
    const button = $('#businessEmployeeCreateButton');
    if(button?.disabled)return;
    const name = $('#businessEmployeeName')?.value.trim() || '';
    const email = $('#businessEmployeeEmail')?.value.trim() || '';
    const role = $('#businessEmployeeRole')?.value === 'supervisor' ? 'supervisor' : 'employee';
    if (!name || !email || !$('#businessEmployeeEmail')?.checkValidity()) {
      window.alert('Completá nombre y correo de acceso válido.');
      return;
    }
    if (button) button.disabled = true;
    try {
      const chosen=$('#businessEmployeeWorkProfileSelect')?.value;
      const permissions = role==='employee'&&profileEligible()&&Object.hasOwn(workProfiles,chosen)?Object.fromEntries(allPermissionKeys.map(key=>[key,profilePermissions(chosen).includes(key)])):readPermissions($('#businessEmployeeCreatePermissions'));
      const result = await api('/api/business/users', { method: 'POST', body: JSON.stringify({ name, email, delivery: 'link', role, permissions }) });
      form.reset();
      applyProfileToFields($('#businessEmployeeCreatePermissions'),'custom');
      resetCreateProfileHint();
      $('#businessEmployeeCreatePermissions')?.querySelectorAll('input[type="checkbox"]').forEach(input => { input.checked = false; });
      initializeCreatePermissions();
      if(sessionCurrent(epoch,user))showAccessLink(result.accessLink, { name, email });
      await loadEmployees();
    } catch (error) {
      if(sessionCurrent(epoch,user))window.alert(error.message || 'No se pudo crear la cuenta.');
    } finally {
      if (sessionCurrent(epoch,user)&&button) button.disabled = false;
    }
  }
  async function handleAccountAction(event) {
    const card = event.target.closest('[data-business-employee]');
    if (!card || !canManage()) return;
    if (event.target.closest('[data-save-business-employee-permissions],[data-save-employee-interface]') && !isOwner()) return;
    const epoch=sessionEpoch,user=authUser();
    const id = card.dataset.businessEmployee;
    const activity=event.target.closest('[data-employee-activity-load]');
    if(activity){
      if(!isOwner()||activity.disabled)return;
      const target=card.querySelector('[data-employee-activity-results]');
      activity.disabled=true;target.textContent='Consultando…';
      try{
        const data=await api('/api/business/users?activity=1&id='+encodeURIComponent(id));
        if(!sessionCurrent(epoch,user)||!card.isConnected)return;
        const labels={sales:'Ventas directas vigentes',voids:'Anulaciones de venta',orders:'Pedidos registrados',collections:'Cobros de pedidos y cuentas',reversals:'Reversiones de pedidos y cuentas'};
        target.replaceChildren();
        const note=document.createElement('p');note.className='text-muted mb-2';note.textContent='Todas las sucursales · últimos 30 días. Cada categoría muestra hasta 5 movimientos recientes; no sumar categorías como ingresos.';target.append(note);
        for(const key of (data.categories||[]).filter(k=>Object.hasOwn(labels,k))){
          const rows=(data.rows||[]).filter(r=>r.kind===key),section=document.createElement('details'),heading=document.createElement('summary');section.className='border rounded p-2 mb-1';heading.textContent=labels[key]+': '+(rows[0]?.total_count||0);section.append(heading);
          for(const row of rows){const line=document.createElement('div');line.className='text-muted mt-1';line.textContent=[new Date(row.created_at).toLocaleString('es-PY',{timeZone:'America/Asuncion'}),row.reference,row.amount!=null?'Gs. '+Number(row.amount).toLocaleString('es-PY'):null,row.method].filter(Boolean).join(' · ');section.append(line);}
          target.append(section);
        }
        if(!data.categories?.length)target.append('No hay categorías habilitadas para esta consulta.');
      }catch(error){if(sessionCurrent(epoch,user)&&card.isConnected)target.textContent=error.message||'No se pudo consultar la actividad.';}finally{activity.disabled=false;}
      return;
    }
    const offboard = event.target.closest('[data-employee-offboarding]');
    const save = event.target.closest('[data-save-business-employee-permissions]');
    const access = event.target.closest('[data-employee-access]');
    const interfaceSave = event.target.closest('[data-save-employee-interface]');
    const interfaceStatus = card.querySelector('[data-employee-interface-status]');
    const interfaceFields = card.querySelector('[data-employee-interface-settings]');
    if(card.dataset.pendingOperation==='1')return;
    card.dataset.pendingOperation='1';
    try {
      if (interfaceSave) {
        if(!isOwner())return;
        interfaceFields.disabled=true;
        interfaceStatus.classList.remove('text-danger');interfaceStatus.textContent='Guardando interfaz…';
        const input={employeeId:id,version:card.querySelector('[data-employee-interface-version]').value,allowChange:card.querySelector('[data-employee-interface-change]').checked,profile:card.querySelector('[data-employee-interface-profile]').value};
        const response=await api('/api/business/employees/interface',{method:'PUT',body:JSON.stringify(input)});
        if(!sessionCurrent(epoch,user))return;
        const saved=employeeInterface(response.employeeInterface||response);
        card.querySelector('[data-employee-interface-version]').value=saved.assignedVersion;
        card.querySelector('[data-employee-interface-change]').checked=saved.allowChange;
        card.querySelector('[data-employee-interface-profile]').value=saved.profile;
        interfaceStatus.textContent='Interfaz guardada.';
      } else if (access) {
        if (!isOwner()) return;
        const action = access.dataset.employeeAccess;
        if (!window.confirm(action === 'revoke_access_links'
          ? '¿Revocar el enlace pendiente? La cuenta conservará su estado y su cupo.'
          : '¿Generar un enlace privado de acceso? Cualquier enlace anterior de esta cuenta dejará de funcionar.')) return;
        access.disabled = true;
        const result = await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, action }) });
        if (result.accessLink) showAccessLink(result.accessLink, { name: card.querySelector('strong')?.textContent || 'Usuario' });
        else window.alert('Enlace revocado.');
        await loadEmployees();
      } else if (offboard) {
        offboard.disabled = true;
        const action = offboard.dataset.employeeOffboarding;
        if (action === 'reactivate') {
          if (!window.confirm('¿Reactivar esta cuenta? Se restaurará el acceso con sus permisos actuales.')) return;
          const notes = window.prompt('Observaciones de la reactivación (opcional):') || '';
          await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, action: 'reactivate', notes }) });
        } else if (action === 'request_termination') {
          const reason = window.prompt('Motivo de la solicitud de baja (opcional):') || '';
          const notes = window.prompt('Observaciones adicionales (opcional):') || '';
          if (!window.confirm('Enviar solicitud de baja al Dueño?')) return;
          await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, action, reason, notes }) });
          window.alert('Solicitud registrada. El Dueño recibió una notificación para revisarla.');
        } else if (action === 'reject_request') {
          const reason = window.prompt('Motivo del rechazo (opcional):') || '';
          if (!window.confirm('¿Rechazar la solicitud de baja? Se notificará al Supervisor.')) return;
          await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, action, reason }) });
        } else if (action === 'terminate') {
          const reason = window.prompt('Motivo de la baja (opcional):') || '';
          const notes = window.prompt('Observaciones adicionales (opcional):') || '';
          if (!window.confirm('Confirmar baja inmediata y cierre de todas las sesiones?')) return;
          await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, action, reason, notes }) });
        }
        await loadEmployees();
      } else if (save) {
        save.disabled = true;
        const chosen=card.querySelector('[data-edit-work-profile]')?.value;
        const permissions = profileEligible()&&Object.hasOwn(workProfiles,chosen)?Object.fromEntries(allPermissionKeys.map(key=>[key,profilePermissions(chosen).includes(key)])):readPermissions(card);
        await api('/api/business/users', { method: 'PATCH', body: JSON.stringify({ id, permissions }) });
        await loadEmployees();
        if(sessionCurrent(epoch,user))window.alert('Permisos actualizados. Las sesiones anteriores del empleado fueron revocadas.');
      }
    } catch (error) {
      if(sessionCurrent(epoch,user)){
        if(interfaceSave&&interfaceStatus){interfaceStatus.classList.add('text-danger');interfaceStatus.textContent=error.message||'No se pudo guardar la interfaz.';}
        else window.alert(error.message || 'No se pudo actualizar la cuenta.');
      }
    } finally {
      delete card.dataset.pendingOperation;
      if (offboard) offboard.disabled = false;
      if (save) save.disabled = false;
      if (access) access.disabled = false;
      if (interfaceFields) interfaceFields.disabled = false;
    }
  }
  function activate(user) {
    const panel = $('#supervisorEmployeeAccounts');
    if (!panel) return;
    const employeePage=document.querySelector('[data-page="empleados"]');
    const employeeHeading=employeePage?.querySelector('.page-heading');
    if(employeeHeading&&panel.parentElement===employeePage)employeeHeading.after(panel);
    const modules=user?.businessConfig?.modules;
    const moduleAllowed=!Array.isArray(modules)||(modules.includes('users')&&modules.includes('employees'));
    panel.hidden = !user || user.isPlatformAdmin === true || !['admin','supervisor'].includes(user.role) || !moduleAllowed;
    const createForm = $('#businessEmployeeCreateForm');
    if (createForm) createForm.hidden = user?.role !== 'admin' || user?.isPlatformAdmin === true;
    if (!panel.hidden) {
      if (user?.role === 'admin') initializeCreatePermissions();
      loadEmployees();
    }
  }
  document.addEventListener('change', event=>{
    const input=event.target;
    const select=$('#businessEmployeeWorkProfileSelect');
    if(input?.id==='businessEmployeeWorkProfileSelect'){
      applyCreateProfile(input.value);
    }else if(input?.matches?.('[data-edit-work-profile]')&&isOwner()){
      const card=input.closest('[data-business-employee]');
      applyProfileToFields(card.querySelector('[data-employee-permission-fields]'),input.value);
      card.querySelector('[data-edit-profile-hint]').textContent=workProfiles[input.value]?.description||'Elegí los permisos específicos de esta cuenta.';
    }else if(input?.id==='businessEmployeeRole'){
      if(select&&select.value!=='custom'){
        select.value='custom';
        applyProfileToFields($('#businessEmployeeCreatePermissions'),'custom');
        $('#businessEmployeeCreatePermissions')?.querySelectorAll('[data-permission]').forEach(item=>{item.checked=false;});
      }
      resetCreateProfileHint();
      installCreateProfiles($('#businessEmployeeCreatePermissions'));
    }else if(input?.matches?.('#businessEmployeeCreatePermissions [data-permission]')&&select){
      select.value='custom';resetCreateProfileHint();
    }
  });
  document.addEventListener('submit', event => {
    if (event.target?.id === 'businessEmployeeCreateForm') createEmployee(event);
  });
  document.addEventListener('click', event => {
    if (event.target.closest('#refreshBusinessEmployees')) loadEmployees();
    if (event.target.closest('[data-employee-activity-load],[data-employee-offboarding],[data-save-business-employee-permissions],[data-employee-access],[data-save-employee-interface]')) handleAccountAction(event);
  });
  function resetEmployeeSession(){
    sessionEpoch++;loading=false;
    for(const id of ['businessEmployeeAccountsList','businessEmployeeOffboardingHistory','businessEmployeeLimit'])document.getElementById(id)?.replaceChildren();
    const form=$('#businessEmployeeCreateForm');form?.reset();
    $('#businessEmployeeWorkProfile')?.remove();
    const permissions=$('#businessEmployeeCreatePermissions');
    if(permissions){permissions.replaceChildren();delete permissions.dataset.ready;}
    for(const id of ['refreshBusinessEmployees','businessEmployeeCreateButton']){const button=document.getElementById(id);if(button)button.disabled=false;}
    for(const dialog of document.querySelectorAll('dialog[data-ms-access-dialog]')){
      const value=dialog.querySelector('textarea');if(value)value.value='';
      if(dialog.open)dialog.close();dialog.remove();
    }
  }
  window.addEventListener('panaderia:authenticated', event => {resetEmployeeSession();activate(event.detail || authUser());});
  window.addEventListener('panaderia:logout', ()=>{resetEmployeeSession();activate(null);});
  window.addEventListener('panaderia:pagenavigate', event => {
    if (event.detail?.page === 'empleados' && canManage()) loadEmployees();
  });
  Promise.resolve(window.PanaderiaAuthReady).then(activate).catch(() => {});
  // Instalación PWA manual desde Novedades y versiones; no mostrar avisos automáticos.
  (function setupManualPwaInstall() {
    let installPrompt = null;
    const installCopy = /instal[aá].{0,35}mattsystem.{0,70}(dispositivo|celular|computadora|pc)|mattsystem.{0,60}instal.{0,60}(dispositivo|celular|computadora|pc)/i;
    function hideAutomaticInstallMessages(root = document) {
      const automaticBanner = document.getElementById('mattsystemPwaBanner');
      if (automaticBanner) automaticBanner.remove();
      // Algunos navegadores muestran una barra flotante de instalación dentro de la página.
      // Se elimina solo si el botón dice "Instalar" y el contenedor está anclado al borde inferior.
      root.querySelectorAll('button, [role="button"]').forEach(button => {
        const label = (button.textContent || button.getAttribute('aria-label') || '').trim();
        if (!/^instalar(?:\\s+app)?$/i.test(label)) return;
        const wrapper = button.closest('[role="dialog"], [role="status"], .alert, .toast, .install-banner, .pwa-install-prompt')
          || button.parentElement?.parentElement;
        if (!wrapper || wrapper === document.body) return;
        const style = window.getComputedStyle(wrapper);
        const fixedBottom = style.position === 'fixed' && (style.bottom !== 'auto' || Number.parseInt(style.insetBlockEnd, 10) >= 0);
        if (fixedBottom || /install|instal/i.test(String(wrapper.className || ''))) wrapper.remove();
      });
      root.querySelectorAll('body *').forEach(node => {
        if (node.children.length > 0) return;
        const text = (node.textContent || '').trim();
        if (text.length > 15 && text.length < 240 && installCopy.test(text)) {
          const wrapper = node.closest('[role="status"], .alert, .toast, .install-banner, .pwa-install-prompt') || node;
          wrapper.hidden = true;
          wrapper.setAttribute('aria-hidden', 'true');
        }
      });
    }
    function addInstallButton() {
      const refresh = document.getElementById('releaseRefresh');
      if (!refresh || document.getElementById('installAppPwaButton')) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.id = 'installAppPwaButton';
      button.className = 'btn btn-bakery';
      button.innerHTML = '<i class="bi bi-phone"></i> Instalar app (PWA)';
      button.addEventListener('click', async () => {
        if (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true) {
          window.alert('MATTSYSTEM ya está instalado en este dispositivo.');
          return;
        }
        if (installPrompt) {
          const promptEvent = installPrompt;
          installPrompt = null;
          try {
            await promptEvent.prompt();
            const choice = await promptEvent.userChoice;
            if (choice?.outcome === 'accepted') button.textContent = 'Instalación aceptada';
          } catch (_) {
            window.alert('No se pudo abrir la instalación ahora. Volvé a intentarlo desde el menú del navegador.');
          }
          return;
        }
        const isAppleMobile = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
        const message = isAppleMobile
          ? 'Para instalar MATTSYSTEM: tocá el botón Compartir del navegador y elegí “Agregar a pantalla de inicio”.'
          : 'La instalación no está disponible en este momento. Abrí MATTSYSTEM en Chrome o Edge, verificá que estés conectado y volvé a intentarlo. También podés usar el menú del navegador y elegir “Instalar aplicación” o “Agregar a pantalla principal”.';
        window.alert(message);
      });
      refresh.insertAdjacentElement('afterend', button);
      const actions = refresh.parentElement;
      if (actions) {
        actions.style.display = 'flex';
        actions.style.flexWrap = 'wrap';
        actions.style.gap = '8px';
      }
    }
    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      installPrompt = event;
      hideAutomaticInstallMessages();
      addInstallButton();
    });
    window.addEventListener('appinstalled', () => {
      installPrompt = null;
      const button = document.getElementById('installAppPwaButton');
      if (button) button.textContent = 'App instalada';
    });
    let installScanPending=false;
    const observer = new MutationObserver(() => {
      if(installScanPending)return;
      installScanPending=true;
      requestAnimationFrame(()=>{
        installScanPending=false;
        hideAutomaticInstallMessages();
        addInstallButton();
      });
    });
    function start() {
      hideAutomaticInstallMessages();
      addInstallButton();
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
    document.addEventListener('click', event => {
      if (event.target.closest('[data-page-link="novedades"], [data-go-page="novedades"]')) {
        setTimeout(addInstallButton, 60);
      }
    });
  })();

})();
