/* Employee presentation is independent from permissions and the owner's interface. */
(function () {
  'use strict';
  if (window.MattsystemEmployeeWorkspace) return;

  const $ = (selector, root = document) => root.querySelector(selector);
  const levels = ['complete', 'intermediate', 'simple'];
  const profiles = ['auto', 'waiter', 'cashier', 'kitchen', 'dispatch', 'sales', 'inventory', 'services'];
  const serviceIndustries = ['barberias_peluquerias', 'centros_estetica', 'empresas_servicios'];
  const defaults = () => ({ version: 'simple', assignedVersion: 'simple', allowChange: false, profile: 'auto', personalVersion: null });
  const words = {
    work: ['Mi trabajo', 'My work', 'Che rembiapo', 'Meu trabalho'],
    waiter: ['Mozo', 'Waiter', 'Mesa ñangarekoha', 'Garçom'],
    cashier: ['Cajero', 'Cashier', 'Káha rehegua', 'Caixa'],
    kitchen: ['Cocinero', 'Kitchen', 'Kosiná', 'Cozinha'],
    dispatch: ['Repartidor', 'Courier', 'Ñeme’ẽha', 'Entregador'],
    sales: ['Vendedor', 'Salesperson', 'Ñemuhára', 'Vendedor'],
    inventory: ['Inventario', 'Inventory', 'Inventario', 'Estoque'],
    services: ['Profesional', 'Professional', 'Mba’apohára', 'Profissional'],
    auto: ['Empleado', 'Employee', 'Mba’apohára', 'Funcionário'],
    complete: ['Versión 1 · Completa', 'Version 1 · Complete', 'Versión 1 · Opaite', 'Versão 1 · Completa'],
    intermediate: ['Versión 2 · Operativa', 'Version 2 · Operational', 'Versión 2 · Tembiapo', 'Versão 2 · Operacional'],
    simple: ['Versión 3 · Esencial', 'Version 3 · Essential', 'Versión 3 · Tekotevẽva', 'Versão 3 · Essencial'],
    refresh: ['Actualizar', 'Refresh', 'Embopyahu', 'Atualizar'],
    loading: ['Cargando…', 'Loading…', 'Oñemyenyhẽ…', 'Carregando…'],
    failed: ['No se pudo actualizar.', 'Could not refresh.', 'Ndaikatúi oñembopyahu.', 'Não foi possível atualizar.'],
    retry: ['Reintentar', 'Retry', 'Eñeha’ã jey', 'Tentar novamente'],
    offline: ['Sin conexión · datos no actualizados', 'Offline · data not updated', 'Conexión’ỹre · dato noñembopyahúi', 'Sem conexão · dados desatualizados'],
    branch: ['Seleccioná una sucursal para ver tus tareas.', 'Select a branch to see your tasks.', 'Eiporavo sucursal rehecha hag̃ua ne rembiapo.', 'Selecione uma filial para ver suas tarefas.'],
    empty: ['No hay tareas pendientes.', 'No pending tasks.', 'Ndaipóri tembiapo pendiente.', 'Nenhuma tarefa pendente.'],
    noAccess: ['El dueño puede asignarte las tareas desde Equipo de trabajo.', 'The owner can assign your tasks in Team.', 'Jára ikatu ome’ẽ ne rembiapo Equipo de trabajo-pe.', 'O proprietário pode atribuir suas tarefas em Equipe.'],
    restricted: ['Versión definida por el dueño.', 'Version set by the owner.', 'Jára oiporavo ko versión.', 'Versão definida pelo proprietário.'],
    saveFailed: ['No se pudo guardar la versión. Reintentá cuando tengas conexión.', 'Could not save this version. Retry when connected.', 'Ndaikatúi oñeñongatu. Eñeha’ã jey conexión reheve.', 'Não foi possível salvar a versão. Tente novamente quando estiver conectado.'],
    preferenceFailed: ['No se pudo comprobar tu versión. Reintentá para cambiarla.', 'Could not check your version. Retry before changing it.', 'Ndaikatúi ojehecha ne versión. Eñeha’ã jey.', 'Não foi possível verificar sua versão. Tente novamente para alterá-la.'],
    newOrder: ['Nuevo pedido', 'New order', 'Pedido pyahu', 'Novo pedido'],
    menu: ['Carta', 'Menu', 'Carta', 'Cardápio'],
    orders: ['Pedidos', 'Orders', 'Pedido', 'Pedidos'],
    recent: ['Pedidos recientes', 'Recent orders', 'Pedido ipyahúva', 'Pedidos recentes'],
    ownOrders: ['Tus pedidos', 'Your orders', 'Ne pedidokuéra', 'Seus pedidos'],
    noOrders: ['Todavía no hay pedidos.', 'No orders yet.', 'Ndaipóri gueteri pedido.', 'Ainda não há pedidos.'],
    web: ['Pedidos web por revisar', 'Web orders to review', 'Pedido web ojehecha hag̃ua', 'Pedidos web para revisar'],
    noWeb: ['No hay pedidos web por revisar.', 'No web orders to review.', 'Ndaipóri pedido web ojehecha hag̃ua.', 'Nenhum pedido web para revisar.'],
    review: ['Revisar pedidos', 'Review orders', 'Ehecha pedidokuéra', 'Revisar pedidos'],
    preparation: ['Estado de preparación', 'Preparation status', 'Ñembosako’i rehegua', 'Estado de preparo'],
    tables: ['Tus mesas con pedidos', 'Your tables with orders', 'Ne mesakuéra pedido reheve', 'Suas mesas com pedidos'],
    noTables: ['No tenés mesas con pedidos abiertos.', 'You have no tables with open orders.', 'Ndererekói mesa pedido reheve.', 'Você não tem mesas com pedidos abertos.'],
    table: ['Mesa', 'Table', 'Mesa', 'Mesa'],
    activity: ['Resumen de actividad', 'Activity summary', 'Tembiapo rehegua mbyky', 'Resumo de atividade'],
    history: ['Historial detallado', 'Detailed history', 'Tembiapo yma rehegua', 'Histórico detalhado'],
    viewHistory: ['Ver historial', 'View history', 'Ehecha tembiapo yma', 'Ver histórico'],
    seeAll: ['Ver todos', 'View all', 'Ehecha opaite', 'Ver todos'],
    recorded: ['Registros disponibles', 'Available records', 'Registro oĩva', 'Registros disponíveis'],
    completed: ['Completados', 'Completed', 'Oñemohu’ãva', 'Concluídos'],
    pending: ['Pendiente', 'Pending', 'Oha’arõva', 'Pendente'],
    confirmed: ['Confirmado', 'Confirmed', 'Oñemoneĩva', 'Confirmado'],
    preparing: ['En preparación', 'Preparing', 'Oñembosako’i', 'Em preparo'],
    ready: ['Listo', 'Ready', 'Oĩma', 'Pronto'],
    out_for_delivery: ['En camino', 'On the way', 'Tapére', 'A caminho'],
    delivered: ['Entregado', 'Delivered', 'Oñeme’ẽma', 'Entregue'],
    cancelled: ['Cancelado', 'Cancelled', 'Oñemboyke', 'Cancelado'],
    active: ['Pendiente', 'Pending', 'Oha’arõva', 'Pendente'],
    working: ['En atención', 'In progress', 'Oñemba’apo', 'Em atendimento'],
    done: ['Finalizado', 'Finished', 'Opa', 'Finalizado'],
    cash: ['Caja', 'Cash register', 'Káha', 'Caixa'],
    cashOpen: ['Caja abierta', 'Cash register open', 'Káha ojepe’áva', 'Caixa aberto'],
    cashClosed: ['Caja cerrada', 'Cash register closed', 'Káha oñembotýva', 'Caixa fechado'],
    openCash: ['Abrir caja', 'Open cash register', 'Eipe’a káha', 'Abrir caixa'],
    viewCash: ['Ver caja', 'View cash register', 'Ehecha káha', 'Ver caixa'],
    collections: ['Cobros y pedidos pendientes', 'Payments and pending orders', 'Ñembohepy ha pedido pendiente', 'Recebimentos e pedidos pendentes'],
    charge: ['Ver cobros', 'View payments', 'Ehecha ñembohepy', 'Ver recebimentos'],
    kitchenQueue: ['Órdenes de cocina', 'Kitchen orders', 'Kosiná pedido', 'Pedidos da cozinha'],
    toPrepare: ['Por preparar', 'To prepare', 'Oñembosako’i hag̃ua', 'Para preparar'],
    openKitchen: ['Abrir cocina', 'Open kitchen', 'Eipe’a kosiná', 'Abrir cozinha'],
    deliveries: ['Mis entregas en curso', 'My active deliveries', 'Che ñeme’ẽ oikóva', 'Minhas entregas em andamento'],
    openDeliveries: ['Abrir repartos', 'Open deliveries', 'Eipe’a ñeme’ẽ', 'Abrir entregas'],
    noDeliveries: ['Todavía no tomaste una entrega.', 'You have not taken a delivery yet.', 'Nderejagarrái gueteri ñeme’ẽ.', 'Você ainda não assumiu uma entrega.'],
    availableDeliveries: ['Ver entregas disponibles', 'View available deliveries', 'Ehecha ñeme’ẽ oĩva', 'Ver entregas disponíveis'],
    map: ['Abrir ubicación', 'Open location', 'Eipe’a tenda', 'Abrir localização'],
    products: ['Productos', 'Products', 'Producto', 'Produtos'],
    stock: ['Stock disponible', 'Available stock', 'Producto oĩva', 'Estoque disponível'],
    noStock: ['Sin stock', 'Out of stock', 'Ndaipóri stock', 'Sem estoque'],
    lowStock: ['Stock bajo', 'Low stock', 'Stock sa’i', 'Estoque baixo'],
    unlimited: ['Sin límite', 'Unlimited', 'Límite’ỹre', 'Sem limite'],
    moves: ['Movimientos de productos', 'Product movements', 'Producto ñemongu’e', 'Movimentações de produtos'],
    availability: ['Ver disponibilidad', 'View availability', 'Ehecha oĩva', 'Ver disponibilidade'],
    openStock: ['Abrir inventario', 'Open inventory', 'Eipe’a inventario', 'Abrir estoque'],
    saleList: ['Ventas recientes', 'Recent sales', 'Ñemu ipyahúva', 'Vendas recentes'],
    newSale: ['Nueva venta', 'New sale', 'Ñemu pyahu', 'Nova venda'],
    noSales: ['Todavía no hay ventas.', 'No sales yet.', 'Ndaipóri gueteri ñemu.', 'Ainda não há vendas.'],
    noProducts: ['No hay productos disponibles.', 'No products available.', 'Ndaipóri producto.', 'Nenhum produto disponível.'],
    customers: ['Clientes', 'Customers', 'Cliente', 'Clientes'],
    ownCustomers: ['Clientes de tus citas', 'Clients from your appointments', 'Ne cita cliente', 'Clientes dos seus agendamentos'],
    noCustomers: ['Todavía no hay clientes.', 'No clients yet.', 'Ndaipóri gueteri cliente.', 'Ainda não há clientes.'],
    appointments: ['Tus citas', 'Your appointments', 'Ne citakuéra', 'Seus agendamentos'],
    ownServices: ['Servicios asignados', 'Assigned services', 'Tembiapo oñeme’ẽva', 'Serviços atribuídos'],
    agenda: ['Abrir agenda', 'Open appointments', 'Eipe’a agenda', 'Abrir agenda'],
    noAppointments: ['No tenés citas pendientes.', 'You have no pending appointments.', 'Ndererekói cita pendiente.', 'Você não tem agendamentos pendentes.'],
    noServices: ['No hay servicios asignados.', 'No assigned services.', 'Ndaipóri tembiapo oñeme’ẽva.', 'Nenhum serviço atribuído.'],
    shortcuts: ['Accesos de trabajo', 'Work shortcuts', 'Tembiapo jeike', 'Atalhos de trabalho'],
    more: ['Más registros en el apartado.', 'More records in the module.', 'Hetave registro pe apartádope.', 'Mais registros na seção.'],
    today: ['Hoy', 'Today', 'Ko árape', 'Hoje']
  };
  const langIndex = () => ({ es: 0, en: 1, gn: 2, pt: 3 }[document.documentElement.lang.split('-')[0]] || 0);
  const t = key => words[key]?.[langIndex()] || key;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const user = () => window.PanaderiaAuth?.user;
  function isEmployee() {
    const u = user();
    return !!(u && u.role === 'employee' && !u.isPlatformAdmin && !u.is_platform_admin && u.license?.valid === true &&
      (u.businessId || u.business_id) && !document.body.classList.contains('auth-locked') && !document.body.classList.contains('admin-support-mode'));
  }
  function scope() {
    const u = user();
    return isEmployee() ? JSON.stringify([u.id, u.businessId || u.business_id, u.permissions, u.license?.modules, u.businessConfig?.modules, u.businessConfig?.industry]) : '';
  }
  const branch = () => String(window.MattsystemHomeBranchKey?.() || '');
  const permission = key => isEmployee() && user()?.permissions?.[key] === true;
  function hasModule(module, permissions) {
    const u = user();
    return isEmployee() && Array.isArray(u?.license?.modules) && u.license.modules.includes(module) &&
      Array.isArray(u?.businessConfig?.modules) && u.businessConfig.modules.includes(module) && permissions.some(permission);
  }
  function capabilities() {
    const gastro = ['restaurantes', 'cafeterias_bares'].includes(user()?.businessConfig?.industry);
    const delivery = keys => hasModule('delivery', keys);
    const orders = delivery(['delivery.view', 'delivery.manage']);
    const waiter = gastro && orders && delivery(['delivery.waiter']);
    return {
      waiter,
      orders,
      office: orders && !(permission('delivery.waiter') && !permission('delivery.manage')),
      createOrder: delivery(['delivery.manage']) || waiter,
      web: gastro && delivery(['delivery.manage']),
      menu: gastro && delivery(['delivery.view', 'delivery.manage']),
      kitchen: gastro && delivery(['delivery.kitchen']),
      dispatch: gastro && delivery(['delivery.dispatch']),
      cash: hasModule('cash', ['cash.view', 'cash.manage', 'cash.open', 'cash.close']),
      sales: hasModule('sales', ['sales.view']),
      createSale: hasModule('sales', ['sales.create']),
      products: hasModule('products', ['products.view', 'products.manage']),
      customers: hasModule('customers', ['customers.view', 'customers.manage']),
      inventory: hasModule('inventory', ['inventory.view', 'inventory.manage']),
      services: serviceIndustries.includes(user()?.businessConfig?.industry) && hasModule('sales', ['sales.view'])
    };
  }

  let policy = defaults(), currentScope = '', currentBranch = '', revision = 0, scopeRevision = 0, preferenceAt = 0, dataAt = 0;
  let preferenceBusy = false, saving = false, preferenceError = '', sources = {}, sourceBusy = false, sourceRequest = 0;
  let root = null, queued = false, queuedForce = false, renderSignature = '', stateSignature = '', lastProfile = '', pendingNavigation = null;
  function effectiveProfile() {
    const c = capabilities();
    const available = { waiter: c.waiter, cashier: c.cash || c.office, kitchen: c.kitchen, dispatch: c.dispatch,
      sales: c.sales || c.createSale, inventory: c.inventory, services: c.services };
    if (policy.profile !== 'auto' && available[policy.profile]) return policy.profile;
    if (c.waiter) return 'waiter';
    if (c.services) return 'services';
    if (c.cash) return 'cashier';
    if (c.kitchen && !c.office) return 'kitchen';
    if (c.dispatch && !c.office) return 'dispatch';
    if (c.office) return 'cashier';
    if (c.inventory && !c.createSale) return 'inventory';
    if (c.sales || c.createSale) return 'sales';
    if (c.kitchen) return 'kitchen';
    if (c.dispatch) return 'dispatch';
    if (c.inventory) return 'inventory';
    return 'auto';
  }
  function getState() {
    return { ...policy, allowChange: policy.allowChange && !preferenceError, loading: preferenceBusy, saving,
      error: preferenceError, profile: policy.profile, effectiveProfile: effectiveProfile(), scope: currentScope };
  }
  function emitState() {
    const state = getState(), next = JSON.stringify(state);
    if (next === stateSignature) return;
    stateSignature = next;
    window.dispatchEvent(new CustomEvent('ms:employee-interface-changed', { detail: state }));
  }
  function normalizePolicy(value) {
    const assignedVersion = levels.includes(value?.assignedVersion) ? value.assignedVersion : 'simple';
    const allowChange = value?.allowChange === true;
    return {
      version: allowChange && levels.includes(value?.version) ? value.version : assignedVersion,
      assignedVersion, allowChange, profile: profiles.includes(value?.profile) ? value.profile : 'auto',
      personalVersion: levels.includes(value?.personalVersion) ? value.personalVersion : null
    };
  }
  function clear() {
    revision++; scopeRevision++;
    currentScope = scope(); currentBranch = branch(); policy = defaults(); preferenceAt = 0; dataAt = 0;
    preferenceBusy = false; saving = false; preferenceError = ''; sources = {}; sourceBusy = false; lastProfile = '';
    renderSignature = ''; pendingNavigation?.(); pendingNavigation = null;
    if (root) { root.replaceChildren(); delete root.dataset.profile; delete root.dataset.version; root.hidden = true; }
    if (!isEmployee()) { delete document.body.dataset.msEmployeeHome; delete document.body.dataset.msEmployeeWorkspace; }
    emitState();
  }
  function ensureScope() {
    if (scope() !== currentScope) clear();
    if (branch() !== currentBranch) {
      revision++; currentBranch = branch(); sources = {}; sourceBusy = false; dataAt = 0; renderSignature = '';
      // A branch change invalidates outstanding reads, including a preference request sharing this revision.
      preferenceBusy = false; preferenceAt = 0;
    }
  }
  function install() {
    if (!root || !root.isConnected) {
      const home = $('#page-dashboard');
      if (!home) return false;
      renderSignature = '';
      root = document.createElement('section'); root.id = 'msEmployeeWorkspace'; root.className = 'ms-employee-workspace';
      root.setAttribute('aria-labelledby', 'msEmployeeWorkspaceTitle'); home.appendChild(root);
      root.addEventListener('click', event => {
        const action = event.target.closest('[data-employee-action]');
        if (action && !action.disabled) activate(action.dataset.employeeAction);
        if (event.target.closest('[data-employee-refresh]')) { dataAt = 0; void sync(true); }
      });
    }
    if (!$('#msEmployeeWorkspaceStyles')) {
      const style = document.createElement('style'); style.id = 'msEmployeeWorkspaceStyles';
      style.textContent = `
        body[data-ms-employee-home] #page-dashboard#page-dashboard > :not(#msEmployeeWorkspace):not(#readinessBusinessIdentity){display:none!important}
        body[data-ms-employee-home] #page-dashboard#page-dashboard > #readinessBusinessIdentity:not([hidden]){display:block!important;order:-90!important;margin:0 0 10px!important}
        body[data-ms-employee-home] #page-dashboard#page-dashboard > #msEmployeeWorkspace:not([hidden]){display:block!important;order:-80!important;width:100%;min-width:0;margin:0!important}
        #msEmployeeWorkspace[hidden],#msEmployeeWorkspace [hidden]{display:none!important}
        #msEmployeeWorkspace{--ew-paper:var(--ms-ui-surface,var(--v1-paper,#fff));--ew-bg:var(--ms-ui-bg,var(--v1-bg,#f6f5fa));--ew-ink:var(--ms-ui-ink,var(--v1-ink,#242039));--ew-muted:var(--ms-ui-muted,var(--v1-muted,#656176));--ew-line:var(--ms-ui-border,var(--v1-line,#dedbe8));--ew-purple:var(--ms-ui-accent,var(--v1-purple,#6342ad));--ew-action:var(--ms-brand-button,#6342ad);--ew-action-ink:var(--ms-brand-button-ink,#fff);color:var(--ew-ink);font:500 14px/1.4 system-ui;overflow-wrap:anywhere}
        #msEmployeeWorkspace *,#msEmployeeWorkspace *::before,#msEmployeeWorkspace *::after{box-sizing:border-box;min-width:0}
        #msEmployeeWorkspace .ew-header{display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:12px}
        #msEmployeeWorkspace h2,#msEmployeeWorkspace h3,#msEmployeeWorkspace p{margin:0!important;text-align:start!important}
        #msEmployeeWorkspace h2{font:800 clamp(18px,4.5vw,24px)/1.2 system-ui!important;color:var(--ew-ink)!important}
        #msEmployeeWorkspace .ew-person{color:var(--ew-muted);font-size:12px;margin-top:3px!important}
        #msEmployeeWorkspace .ew-version{display:inline-block;font-size:11px;color:var(--ew-purple);font-weight:750;margin-top:5px}
        #msEmployeeWorkspace button,#msEmployeeWorkspace a.ew-button{font:700 12px/1.25 system-ui;min-height:44px!important;min-width:44px;border:1px solid var(--ew-line);border-radius:9px;background:var(--ew-paper);color:var(--ew-ink);padding:8px 11px;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;white-space:normal;text-align:center}
        #msEmployeeWorkspace button:disabled{opacity:.6;cursor:wait}
        #msEmployeeWorkspace button:focus-visible,#msEmployeeWorkspace a:focus-visible{outline:3px solid var(--ew-purple);outline-offset:3px}
        #msEmployeeWorkspace .ew-primary{background:var(--ew-action);border-color:var(--ew-action);color:var(--ew-action-ink);font-size:15px;min-height:49px!important;justify-content:flex-start;padding:11px 14px}
        #msEmployeeWorkspace .ew-primary i{font-size:20px}
        #msEmployeeWorkspace .ew-actions{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px}
        #msEmployeeWorkspace .ew-actions>.ew-primary{flex:1 1 210px}
        #msEmployeeWorkspace .ew-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:11px}
        #msEmployeeWorkspace .ew-section{padding:13px;border:1px solid var(--ew-line);border-radius:12px;background:var(--ew-paper);overflow:hidden}
        #msEmployeeWorkspace .ew-section.ew-wide{grid-column:1/-1}
        #msEmployeeWorkspace .ew-section-head{display:flex;gap:7px;align-items:center;justify-content:space-between;margin-bottom:10px}
        #msEmployeeWorkspace h3{font:750 15px/1.25 system-ui!important;color:var(--ew-ink)!important}
        #msEmployeeWorkspace .ew-section-head button{font-size:11px;padding:5px 8px;flex-shrink:0}
        #msEmployeeWorkspace .ew-row{display:flex;align-items:flex-start;gap:8px;padding:9px 0;border-top:1px solid var(--ew-line)}
        #msEmployeeWorkspace .ew-row:first-child{border-top:0;padding-top:0}
        #msEmployeeWorkspace .ew-row:last-child{padding-bottom:0}
        #msEmployeeWorkspace .ew-row-main{flex:1}
        #msEmployeeWorkspace .ew-row strong{font-size:13px;font-weight:750;display:block;color:var(--ew-ink)}
        #msEmployeeWorkspace .ew-row small{font-size:11px;color:var(--ew-muted);display:block;margin-top:3px}
        #msEmployeeWorkspace .ew-items{font-size:12px;color:var(--ew-ink);margin-top:4px!important}
        #msEmployeeWorkspace .ew-badge{display:inline-flex;align-items:center;flex-shrink:0;font-size:10px;font-weight:750;border:1px solid var(--ew-line);border-radius:14px;padding:3px 7px;color:var(--ew-ink);background:var(--ew-bg);max-width:42%;text-align:center}
        #msEmployeeWorkspace .ew-badge[data-status=ready],#msEmployeeWorkspace .ew-badge[data-status=delivered],#msEmployeeWorkspace .ew-badge[data-status=completed]{color:#147452;background:#e6f7ef;border-color:#b6dfce}
        #msEmployeeWorkspace .ew-counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px}
        #msEmployeeWorkspace .ew-count{padding:9px 7px;border-radius:9px;background:var(--ew-bg);color:var(--ew-ink)}
        #msEmployeeWorkspace .ew-count strong{display:block;font-size:21px;line-height:1.1;font-variant-numeric:tabular-nums}
        #msEmployeeWorkspace .ew-count span{display:block;font-size:10px;margin-top:4px;color:var(--ew-muted)}
        #msEmployeeWorkspace .ew-empty,#msEmployeeWorkspace .ew-notice{font-size:12px;color:var(--ew-muted);line-height:1.45;margin:7px 0!important}
        #msEmployeeWorkspace .ew-notice{padding:9px 11px;border:1px solid var(--ew-line);border-radius:9px;background:var(--ew-bg)}
        #msEmployeeWorkspace .ew-error{display:flex;align-items:center;justify-content:space-between;gap:8px}
        #msEmployeeWorkspace .ew-cash-state{display:flex;align-items:center;justify-content:space-between;gap:8px}
        #msEmployeeWorkspace .ew-inline-actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px}
        #msEmployeeWorkspace .ew-table-list{display:flex;flex-wrap:wrap;gap:7px}
        #msEmployeeWorkspace .ew-table-list>span{border:1px solid var(--ew-line);border-radius:9px;padding:8px 10px;background:var(--ew-bg);font-weight:700;font-size:12px}
        #msEmployeeWorkspace[data-version=simple] .ew-grid{grid-template-columns:minmax(0,1fr)}
        #msEmployeeWorkspace[data-version=simple] .ew-section{padding:11px}
        #msEmployeeWorkspace[data-version=complete] .ew-section{border-top:3px solid var(--ew-purple)}
        @media(max-width:640px){#msEmployeeWorkspace .ew-grid{grid-template-columns:minmax(0,1fr)}#msEmployeeWorkspace .ew-section.ew-wide{grid-column:auto}#msEmployeeWorkspace .ew-header>button{padding:7px 9px}#msEmployeeWorkspace .ew-header>button span{display:none}#msEmployeeWorkspace .ew-actions{gap:7px}}

        #msEmployeeWorkspace .ew-header{background:#302952;border:1px solid #51456f;border-inline-start:3px solid #e9c16a;border-radius:10px;padding:11px 12px;margin-bottom:10px}
        #msEmployeeWorkspace .ew-header h2{color:#fff!important}
        #msEmployeeWorkspace .ew-header :is(.ew-person,.ew-version){color:#f0ebff!important}
        #msEmployeeWorkspace .ew-header>button{background:#ffffff16;border-color:#ffffff66;color:#fff}
        #msEmployeeWorkspace .ew-section{border-radius:10px;box-shadow:none;padding:11px}
        #msEmployeeWorkspace .ew-section-head{margin-bottom:8px}
        #msEmployeeWorkspace .ew-count{border-radius:8px;border:1px solid var(--ew-line)}
        #msEmployeeWorkspace .ew-count strong,#msEmployeeWorkspace .ew-row strong{font-variant-numeric:tabular-nums}
        #msEmployeeWorkspace .ew-row{padding-block:9px}
        #msEmployeeWorkspace .ew-primary{border-radius:8px;box-shadow:none;font-weight:750}
        #msEmployeeWorkspace .ew-badge{border-radius:7px;white-space:normal;overflow-wrap:anywhere}
        #msEmployeeWorkspace[data-version=simple] .ew-section{border-radius:8px;padding:10px}
        @media(prefers-reduced-motion:reduce){#msEmployeeWorkspace :is(button,a.ew-button){transition:none!important}}
      `;
      document.head.appendChild(style);
    }
    return true;
  }

  function plan() {
    const c = capabilities(), p = effectiveProfile(), full = policy.version === 'complete';
    const result = [];
    const add = (key, module, query = '') => result.push({ key, module, query });
    if (p === 'waiter' && c.waiter) add('own', 'delivery', 'employeeHome=1');
    if (['waiter', 'cashier'].includes(p) && c.office) add('office', 'delivery', full ? '' : 'officePulse=1');
    if (p === 'cashier' && c.cash) add('cash', 'cash', 'clock=1');
    if (p === 'kitchen' && c.kitchen) add('kitchen', 'delivery', 'kitchen=1');
    if (p === 'dispatch' && c.dispatch) add('dispatch', 'delivery', 'dispatch=1&employeeHome=1');
    if (p === 'sales' && c.sales) add('sales', 'sales');
    if (p === 'sales' && policy.version !== 'simple') {
      if (c.products) add('products', 'products');
      if (c.customers) add('customers', 'customers');
    }
    if (p === 'inventory' && c.inventory) add('inventory', 'inventory');
    if (p === 'services' && c.services) add('services', 'sales', 'sector=1');
    return result;
  }
  function current(token, key, selectedBranch) { return token === revision && key === scope() && selectedBranch === branch() && isEmployee(); }
  async function loadData(force = false) {
    const home = $('#page-dashboard');
    if (!isEmployee() || !home?.classList.contains('active') || document.hidden || !currentBranch || currentBranch === 'all' || !window.PanaderiaAuth?.api) return;
    const profileKey = JSON.stringify([effectiveProfile(), policy.version, plan()]);
    if (profileKey !== lastProfile) { sources = {}; sourceBusy = false; sourceRequest++; dataAt = 0; lastProfile = profileKey; }
    if (sourceBusy || !navigator.onLine || (!force && Date.now() - dataAt < 30000)) return;
    const token = revision, key = currentScope, selectedBranch = currentBranch, requests = plan(), request = ++sourceRequest;
    sourceBusy = true; dataAt = Date.now();
    for (const item of requests) sources[item.key] = { ...sources[item.key], loading: true, error: false };
    render();
    const results = await Promise.allSettled(requests.map(async item => {
      const url = '/api/business/erp?module=' + encodeURIComponent(item.module) + '&branchId=' + encodeURIComponent(selectedBranch) + (item.query ? '&' + item.query : '');
      const data = await window.PanaderiaAuth.api(url);
      if (!data || typeof data !== 'object' || data.error || (data.branchId && String(data.branchId) !== selectedBranch)) throw new Error('Invalid workspace response');
      return data;
    }));
    if (!current(token, key, selectedBranch) || lastProfile !== profileKey || sourceRequest !== request) return;
    results.forEach((result, index) => {
      sources[requests[index].key] = result.status === 'fulfilled' ? { data: result.value, loading: false, error: false } : { loading: false, error: true };
    });
    sourceBusy = false; render();
  }
  async function sync(force = false) {
    ensureScope();
    if (!isEmployee()) { if (root) root.hidden = true; return getState(); }
    if (!install()) return getState();
    root.hidden = false; document.body.dataset.msEmployeeHome = 'true';
    render();
    if (document.hidden || !navigator.onLine) return getState();
    if (!preferenceBusy && !saving && (force || !preferenceAt || Date.now() - preferenceAt >= 30000) && window.PanaderiaAuth?.api) {
      const token = revision, key = currentScope, selectedBranch = currentBranch;
      preferenceBusy = true; preferenceError = ''; emitState(); render();
      try {
        const response = await window.PanaderiaAuth.api('/api/user/employee-interface');
        if (!current(token, key, selectedBranch)) return getState();
        const next = normalizePolicy(response), changed = next.version !== policy.version || next.profile !== policy.profile;
        policy = next; preferenceAt = Date.now();
        if (changed) { sources = {}; dataAt = 0; lastProfile = ''; }
      } catch (_) {
        if (current(token, key, selectedBranch)) { preferenceError = t('preferenceFailed'); preferenceAt = Date.now(); }
      } finally {
        if (current(token, key, selectedBranch)) { preferenceBusy = false; emitState(); render(); }
      }
    }
    await loadData(force); return getState();
  }
  async function setVersion(version) {
    ensureScope();
    if (!isEmployee() || !levels.includes(version) || preferenceBusy || saving || preferenceError || !policy.allowChange) return false;
    if (version === policy.version) return true;
    // A version belongs to this employee and business, independent of the selected branch.
    // A branch change must not leave saving locked, nor allow a previous user response to win.
    const token = scopeRevision, key = currentScope;
    const currentPreference = () => token === scopeRevision && key === scope() && isEmployee();
    saving = true; preferenceError = ''; emitState(); render();
    let saved = false;
    try {
      const response = await window.PanaderiaAuth.api('/api/user/employee-interface', { method: 'PUT', body: JSON.stringify({ version }) });
      if (!currentPreference()) return false;
      policy = normalizePolicy(response); preferenceAt = Date.now(); dataAt = 0; sources = {}; lastProfile = ''; saved = true;
    } catch (_) {
      if (currentPreference()) { preferenceError = t('saveFailed'); preferenceAt = 0; }
    } finally {
      if (currentPreference()) { saving = false; emitState(); render(); }
    }
    if (saved) await loadData(true);
    else if (currentPreference() && navigator.onLine) await sync(true);
    return saved;
  }

  const array = value => Array.isArray(value) ? value : [];
  const timeValue = item => item?.updatedAt || item?.updated_at || item?.createdAt || item?.created_at || item?.starts_at;
  function time(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat(['es-PY', 'en-US', 'gn-PY', 'pt-BR'][langIndex()], { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Asuncion' }).format(date) : '';
  }
  function dateDay(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date) : '';
  }
  const orderNumber = row => row.daily_order_number || row.dailyOrderNumber || row.orderNumber || row.order_number || row.number || '—';
  const newest = rows => rows.slice().sort((a, b) => (new Date(timeValue(b)).getTime() || 0) - (new Date(timeValue(a)).getTime() || 0));
  const activeOrders = rows => rows.filter(row => !['delivered', 'cancelled', 'completed', 'done'].includes(row.status));
  function button(action, label, primary = false, icon = '') {
    return '<button type="button" data-employee-action="' + action + '" class="' + (primary ? 'ew-primary' : '') + '">' +
      (icon ? '<i class="bi ' + icon + '" aria-hidden="true"></i>' : '') + '<span>' + esc(t(label)) + '</span></button>';
  }
  function section(key, title, content, action = '', actionText = 'seeAll', wide = false) {
    return '<section class="ew-section' + (wide ? ' ew-wide' : '') + '" data-employee-section="' + key + '"><div class="ew-section-head"><h3>' + esc(t(title)) + '</h3>' +
      (action ? button(action, actionText) : '') + '</div>' + content + '</section>';
  }
  const empty = key => '<p class="ew-empty">' + esc(t(key)) + '</p>';
  function sourceContent(key, builder) {
    const source = sources[key];
    if (source?.error) return '<div class="ew-error"><p class="ew-empty">' + esc(t('failed')) + '</p><button type="button" data-employee-refresh>' + esc(t('retry')) + '</button></div>';
    if (!source?.data) return empty(source?.loading || sourceBusy || preferenceBusy ? 'loading' : !currentBranch || currentBranch === 'all' ? 'branch' : 'empty');
    return builder(source.data);
  }
  function rowsMarkup(rows, emptyKey = 'noOrders', options = {}) {
    if (!rows.length) return empty(emptyKey);
    return rows.map(row => {
      const title = options.title ? options.title(row) : orderNumber(row);
      const sub = options.subtitle ? options.subtitle(row) : [row.room_table ? t('table') + ' ' + row.room_table : '', time(timeValue(row))].filter(Boolean).join(' · ');
      const state = words[row.status] ? t(row.status) : '';
      const items = !options.hideItems && array(row.items).slice(0, policy.version === 'simple' ? 2 : 5).map(i => String(i.quantity) + ' × ' + String(i.description || '')).join(' · ');
      const action = options.map && row.status === 'out_for_delivery' && safeMap(row.mapsUrl) ? '<div class="ew-inline-actions"><a class="ew-button" href="' + esc(row.mapsUrl) + '" target="_blank" rel="noopener noreferrer">' + esc(t('map')) + '</a></div>' : '';
      return '<div class="ew-row"><div class="ew-row-main"><strong>' + esc(title) + '</strong>' + (sub ? '<small>' + esc(sub) + '</small>' : '') +
        (items ? '<p class="ew-items">' + esc(items) + '</p>' : '') + action + '</div>' +
        (state ? '<span class="ew-badge" data-status="' + esc(row.status) + '">' + esc(state) + '</span>' : '') + '</div>';
    }).join('');
  }
  function safeMap(value) {
    if (typeof value !== 'string') return false;
    try { const url = new URL(value); return url.protocol === 'https:' && url.hostname === 'www.google.com' && url.pathname.startsWith('/maps/'); } catch (_) { return false; }
  }
  function counts(entries) {
    return '<div class="ew-counts">' + entries.map(([label, value]) => '<div class="ew-count"><strong>' + esc(value) + '</strong><span>' + esc(t(label)) + '</span></div>').join('') + '</div>';
  }
  // Own-order feeds are capped for performance; their server aggregates cover every order.
  const aggregate = (activity, key, fallback) => typeof activity?.[key] === 'number' && Number.isFinite(activity[key]) && activity[key] >= 0 ? activity[key] : fallback;
  function summary(rows, activity) {
    return counts([['recorded', aggregate(activity, 'total', rows.length)], ['today', aggregate(activity, 'today', rows.filter(r => dateDay(r.createdAt || r.created_at || r.starts_at) === dateDay(new Date())).length)], ['completed', aggregate(activity, 'completed', rows.filter(r => ['delivered', 'completed', 'done'].includes(r.status)).length)]]);
  }
  function preparation(rows, activity) {
    return counts([['toPrepare', aggregate(activity, 'pending', rows.filter(r => ['pending', 'confirmed'].includes(r.status)).length)], ['preparing', aggregate(activity, 'preparing', rows.filter(r => r.status === 'preparing').length)], ['ready', aggregate(activity, 'ready', rows.filter(r => r.status === 'ready').length)]]);
  }
  function productsMarkup(products) {
    const rows = products.filter(p => p.active !== false).slice(0, policy.version === 'complete' ? 8 : 4);
    if (!rows.length) return empty('noProducts');
    return rows.map(p => {
      const stock = Number(p.stock), unlimited = p.stock_mode === 'unlimited';
      const label = unlimited ? t('unlimited') : !Number.isFinite(stock) ? '—' : stock <= 0 ? t('noStock') : String(stock) + (p.unit ? ' ' + p.unit : '');
      return '<div class="ew-row"><div class="ew-row-main"><strong>' + esc(p.name || '—') + '</strong>' + (p.sku ? '<small>' + esc(p.sku) + '</small>' : '') + '</div><span class="ew-badge">' + esc(label) + '</span></div>';
    }).join('');
  }
  function render() {
    // Offline/language events may render directly, before the scheduled session refresh.
    ensureScope();
    if (!isEmployee()) { if (root) root.hidden = true; return; }
    if (!install()) return;
    const c = capabilities(), p = effectiveProfile(), version = policy.version, full = version === 'complete', simple = version === 'simple';
    const key = JSON.stringify([currentScope, currentBranch, p, version, preferenceBusy, saving, preferenceError, sources, navigator.onLine, langIndex(), user()?.name, window.MattsystemClientBranchLabel?.()]);
    if (key === renderSignature) { root.hidden = false; return; }
    // Publish the role/version marker only after its matching operational markup.
    // If rendering fails or a new root was installed, do not cache a partial render.
    const max = simple ? 4 : full ? 8 : 6;
    const actions = [], sections = [];
    const addAction = (id, label, primary = false, icon = '') => actions.push(button(id, label, primary, icon));
    const add = (...args) => sections.push(section(...args));
    const orderSource = p === 'waiter' ? 'own' : 'office';
    if (['waiter', 'cashier'].includes(p)) {
      if (c.createOrder) addAction('new-order', 'newOrder', true, 'bi-plus-lg');
      else if (c.orders) addAction('orders', 'orders', true, 'bi-bag-check');
      if (!simple && c.menu) addAction('menu', 'menu');
      if (p === 'cashier' && c.cash) {
        if (!actions.length) addAction('cash', 'viewCash', true, 'bi-cash-stack');
        add('cash', 'cash', sourceContent('cash', data => {
          const open = array(data.sessions).some(s => s.status === 'open');
          return '<div class="ew-cash-state"><strong>' + esc(t(open ? 'cashOpen' : 'cashClosed')) + '</strong>' + button('cash', !open && permission('cash.open') ? 'openCash' : 'viewCash') + '</div>';
        }));
      }
      if (c.web) add('web', 'web', sourceContent('office', data => rowsMarkup(array(data.orders).filter(o => o.catalog_order === true && o.status === 'pending').slice(0, max), 'noWeb')), 'web', 'review', true);
      if (p === 'waiter' && c.waiter || p === 'cashier' && c.office) {
        add('recent', 'recent', sourceContent(orderSource, data => rowsMarkup(newest(array(data.orders)).slice(0, max))), 'orders', 'seeAll', true);
        add('preparation', 'preparation', sourceContent(orderSource, data => preparation(array(data.orders), p === 'waiter' ? data.activity : null)));
        if (p === 'cashier' && c.web && permission('sales.create')) add('collections', 'collections', sourceContent('office', data => rowsMarkup(array(data.orders).filter(o => ['confirmed', 'preparing', 'ready'].includes(o.status) && o.catalog_paid !== true && o.cashier_collectable === true).slice(0, max), 'empty')), 'orders', 'charge');
        if (!simple && p === 'waiter') add('tables', 'tables', sourceContent('own', data => {
          const tables = array(data.tables);
          return tables.length ? '<div class="ew-table-list">' + tables.map(table => '<span>' + esc(t('table') + ' ' + table.table_no) + '</span>').join('') + '</div>' : empty('noTables');
        }), 'tables');
        if (full) {
          add('activity', 'activity', sourceContent(orderSource, data => summary(array(data.orders), p === 'waiter' ? data.activity : null)));
          add('history', 'history', sourceContent(orderSource, data => rowsMarkup(newest(array(data.orders)).slice(0, 10))), 'history', 'viewHistory', true);
        }
      }
    } else if (p === 'kitchen') {
      addAction('kitchen', 'openKitchen', true, 'bi-fire');
      add('preparation', 'preparation', sourceContent('kitchen', data => data.enabled === false ? empty('empty') : preparation(array(data.orders))), '', 'seeAll', true);
      add('kitchen', 'kitchenQueue', sourceContent('kitchen', data => {
        const orders = array(data.orders);
        if (!orders.length) return empty('empty');
        const ordered = orders.slice().sort((a, b) => ['confirmed', 'preparing', 'ready'].indexOf(a.status) - ['confirmed', 'preparing', 'ready'].indexOf(b.status));
        return rowsMarkup(ordered.slice(0, simple ? 6 : full ? 18 : 10), 'empty', { subtitle: r => [r.recipientName || '', time(timeValue(r))].filter(Boolean).join(' · ') });
      }), 'kitchen', 'openKitchen', true);
      if (!simple) add('shortcuts', 'shortcuts', button('kitchen', 'toPrepare') + ' ' + button('kitchen', 'ready'));
      if (full) add('activity', 'activity', sourceContent('kitchen', data => summary(array(data.orders))));
    } else if (p === 'dispatch') {
      addAction('dispatch', 'openDeliveries', true, 'bi-bicycle');
      add('deliveries', 'deliveries', sourceContent('dispatch', data => rowsMarkup(array(data.orders).filter(o => o.status === 'out_for_delivery').slice(0, max), 'noDeliveries', { map: true, subtitle: r => [r.recipientName || r.recipient_name || '', r.address || ''].filter(Boolean).join(' · ') })), '', 'seeAll', true);
      if (!simple) add('shortcuts', 'shortcuts', button('dispatch', 'availableDeliveries'));
      if (full) {
        add('activity', 'activity', sourceContent('dispatch', data => summary(array(data.orders))));
        add('history', 'history', sourceContent('dispatch', data => rowsMarkup(array(data.orders).filter(o => o.status === 'delivered').slice(0, 10), 'empty')), '', 'viewHistory', true);
      }
    } else if (p === 'sales') {
      if (c.createSale) addAction('new-sale', 'newSale', true, 'bi-plus-lg');
      else if (c.sales) addAction('sales', 'saleList', true, 'bi-receipt');
      if (c.sales) add('sales', 'saleList', sourceContent('sales', data => rowsMarkup(newest(array(data.sales)).slice(0, max), 'noSales', { title: r => r.sale_number || '—', subtitle: r => [r.customer_name || '', time(r.created_at)].filter(Boolean).join(' · '), hideItems: simple })), 'sales', 'seeAll', true);
      if (!simple && c.products) add('products', 'products', sourceContent('products', data => productsMarkup(array(data.products))), 'products');
      if (!simple && c.customers) add('customers', 'customers', sourceContent('customers', data => rowsMarkup(array(data.customers).filter(r => r.active !== false).slice(0, max), 'noCustomers', { title: r => [r.name, r.last_name].filter(Boolean).join(' '), subtitle: () => '', hideItems: true })), 'customers');
      if (full && c.sales) {
        add('activity', 'activity', sourceContent('sales', data => summary(array(data.sales))));
        add('history', 'history', button('sales', 'viewHistory'));
      }
    } else if (p === 'inventory') {
      addAction('inventory', 'openStock', true, 'bi-box-seam');
      add('inventory', 'stock', sourceContent('inventory', data => {
        const products = array(data.products).filter(r => r.stock_mode !== 'unlimited');
        return counts([['products', array(data.products).length], ['noStock', products.filter(r => Number(r.stock) <= 0).length], ['lowStock', products.filter(r => Number(r.stock) > 0 && Number(r.stock) <= Number(r.min_stock)).length]]) + productsMarkup(array(data.products).sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0)));
      }), 'inventory', 'seeAll', true);
      if (!simple) add('products', 'moves', sourceContent('inventory', data => rowsMarkup(newest(array(data.movements)).slice(0, max), 'empty', { title: r => r.product_name || '—', subtitle: r => String(r.quantity ?? '—') + ' · ' + time(r.created_at), hideItems: true })), 'inventory', 'seeAll', true);
      if (full) {
        add('activity', 'activity', sourceContent('inventory', data => summary(array(data.movements))));
        add('history', 'history', button('inventory', 'viewHistory'));
      }
    } else if (p === 'services') {
      addAction('agenda', 'agenda', true, 'bi-calendar-check');
      const own = data => array(data.entries).filter(r => String(r.staff_id) === String(user()?.id));
      const visits = data => own(data).filter(r => r.kind === 'visit');
      const serviceName = (row, data) => {
        const offer = own(data).find(r => r.id === row.data?.offer), product = array(data.products).find(pr => pr.id === (row.product_id || offer?.product_id));
        return offer?.data?.alias || product?.name || '';
      };
      add('appointments', 'appointments', sourceContent('services', data => rowsMarkup(visits(data).filter(r => !['done', 'cancelled'].includes(r.status)).sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at)).slice(0, max), 'noAppointments', { title: r => r.data?.guest || '—', subtitle: r => [serviceName(r, data), time(r.starts_at)].filter(Boolean).join(' · '), hideItems: true })), 'agenda', 'seeAll', true);
      if (!simple) {
        add('services', 'ownServices', sourceContent('services', data => rowsMarkup(own(data).filter(r => r.kind === 'offer' && r.status === 'active').slice(0, max), 'noServices', { title: r => r.data?.alias || array(data.products).find(pr => pr.id === r.product_id)?.name || '—', subtitle: () => '', hideItems: true })), 'agenda');
        add('customers', 'ownCustomers', sourceContent('services', data => {
          const unique = [...new Map(visits(data).map(row => [row.data?.guest, row])).values()].filter(row => row.data?.guest);
          return rowsMarkup(unique.slice(0, max), 'noCustomers', { title: r => r.data.guest, subtitle: () => '', hideItems: true });
        }), 'agenda');
      }
      if (full) {
        add('activity', 'activity', sourceContent('services', data => summary(visits(data))));
        add('history', 'history', sourceContent('services', data => rowsMarkup(visits(data).filter(r => ['done', 'cancelled'].includes(r.status)).slice(0, 10), 'empty', { title: r => r.data?.guest || '—', subtitle: r => time(r.starts_at), hideItems: true })), 'agenda', 'viewHistory', true);
      }
    }
    if (!actions.length && !sections.length) {
      const available = [['products', 'products', c.products], ['customers', 'customers', c.customers], ['menu', 'menu', c.menu]];
      for (const [action, label, allowed] of available) if (allowed) addAction(action, label, !actions.length);
      if (!actions.length) add('shortcuts', 'work', empty('noAccess'), '', 'seeAll', true);
    }
    const person = [user()?.name || '', window.MattsystemClientBranchLabel?.() || ''].filter(Boolean).join(' · ');
    root.innerHTML = '<header class="ew-header"><div><h2 id="msEmployeeWorkspaceTitle">' + esc(t('work')) + ' · ' + esc(t(p)) + '</h2><p class="ew-person">' + esc(person) + '</p><span class="ew-version">' + esc(t(version)) + '</span></div><button type="button" data-employee-refresh aria-label="' + esc(t('refresh')) + '"' + (preferenceBusy || sourceBusy ? ' disabled' : '') + '><i class="bi bi-arrow-clockwise" aria-hidden="true"></i><span>' + esc(t('refresh')) + '</span></button></header>' +
      (!navigator.onLine ? '<p class="ew-notice" role="status">' + esc(t('offline')) + '</p>' : '') +
      (preferenceError ? '<p class="ew-notice" role="status">' + esc(preferenceError) + '</p>' : '') +
      (actions.length ? '<div class="ew-actions">' + actions.join('') + '</div>' : '') +
      '<div class="ew-grid">' + sections.join('') + '</div>';
    document.body.dataset.msEmployeeWorkspace = p;
    root.dataset.profile = p; root.dataset.version = version;
    root.hidden = false; renderSignature = key;
    window.MattsystemStartup?.check();
  }

  function targetFor(action) {
    const c = capabilities();
    const map = {
      'new-order': [c.createOrder && c.orders, 'pedidos', '[data-waiter-tab="new"],[data-pos-panel]'], orders: [c.orders, 'pedidos', c.waiter?'[data-waiter-tab="mine"]':null],
      web: [c.web, 'pedidos', '[data-waiter-tab="web"],[data-gastro-cashier]'], tables: [c.waiter && c.orders, 'pedidos', '[data-waiter-tab="tables"],[data-ms-room]'],
      history: [c.orders, 'pedidos', '[data-waiter-tab="mine"],.ms-history-panel'], menu: [c.menu, 'carta'],
      kitchen: [c.kitchen, 'cocina'], dispatch: [c.dispatch, 'repartos'], cash: [c.cash, 'cash'],
      sales: [c.sales, 'sales'], 'new-sale': [c.createSale, 'sales', '[data-erp-form="sales"]'],
      products: [c.products, 'products'], customers: [c.customers, 'customers'], inventory: [c.inventory, 'inventory'],
      agenda: [c.services, 'sales']
    };
    return map[action]?.[0] ? map[action] : null;
  }
  function activate(action) {
    ensureScope();
    const target = targetFor(action);
    if (!target || window.MattsystemClientNavigationGuard?.() === false) return;
    const [, route, focusSelector] = target, nativeRoutes = ['pedidos', 'carta', 'cocina', 'repartos'];
    const key = currentScope;
    pendingNavigation?.(); pendingNavigation = null;
    const permitted = node => node && !node.hidden && node.getAttribute('aria-hidden') !== 'true' && node.getAttribute('aria-disabled') !== 'true' && !node.disabled;
    let link = nativeRoutes.includes(route) ? $('.nav-menu [data-page-link="' + route + '"]') : $('.nav-menu [data-client-module="' + route + '"]');
    if (permitted(link)) link.click();
    else if (!nativeRoutes.includes(route)) {
      link = $('.nav-menu [data-page-link="modulos"]');
      if (!permitted(link)) return;
      link.click();
      if (!$('#page-modulos')?.classList.contains('active')) return;
      window.MattsystemOpenLicensedModule?.(route);
    } else return;
    if (!focusSelector) return;
    let observer, timer;
    const stop = () => { observer?.disconnect(); clearTimeout(timer); if (pendingNavigation === stop) pendingNavigation = null; };
    const focusTarget = () => {
      if (scope() !== key || !isEmployee()) { stop(); return; }
      const visible = $('.page-view.active'), element = visible?.querySelector(focusSelector) || $('#licensedModulePanel:not([hidden])')?.querySelector(focusSelector);
      if (!element) return;
      if (element.tagName === 'DETAILS') element.open = true;
      if (element.matches('[data-waiter-tab]')) { element.click(); element.focus({ preventScroll: true }); stop(); return; }
      element.scrollIntoView({ block: 'nearest', behavior: 'auto' });
      element.querySelector('input:not([type=hidden]),button,select')?.focus({ preventScroll: true }); stop();
    };
    observer = new MutationObserver(focusTarget); observer.observe(document.body, { childList: true, subtree: true });
    timer = setTimeout(stop, 12000); pendingNavigation = stop; focusTarget();
  }
  function schedule(force = false) {
    queuedForce = queuedForce || force;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; const forceNext = queuedForce; queuedForce = false; void sync(forceNext); });
  }
  window.MattsystemEmployeeWorkspace = Object.freeze({ getState, sync, setVersion, isEmployee });
  for (const event of ['panaderia:authenticated', 'panaderia:logout', 'panaderia:branch-changed', 'mattsystem:client-branch-ready', 'panaderia:business-addons-ready']) window.addEventListener(event, () => { ensureScope(); schedule(true); });
  window.addEventListener('panaderia:pagenavigate', () => schedule());
  window.addEventListener('online', () => schedule(true));
  window.addEventListener('offline', render);
  window.addEventListener('focus', () => schedule());
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });
  new MutationObserver(() => schedule()).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-ms-client-session'] });
  new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
  setInterval(() => { if (isEmployee() && !document.hidden && $('#page-dashboard')?.classList.contains('active')) schedule(); }, 30000);
  Promise.resolve(window.PanaderiaAuthReady).then(() => schedule(), () => schedule());
  schedule();
})();
