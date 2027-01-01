'use strict';

// The real employee workspace, account controls, owner editor and client shell
// run against an in-memory API. No production origin, accounts or writes.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '..');
const html = require('../lib/workspace-theme').applyWorkspaceTheme(fs.readFileSync(path.join(root, 'app.bundle.html'), 'utf8'));
const experienceStart = html.indexOf('  const msExperienceLevels={');
const experienceEnd = html.indexOf('  function msRenderClientDaily(){', experienceStart);
assert(experienceStart >= 0 && experienceEnd > experienceStart, 'Actual account preference implementation is present');
const experience = html.slice(experienceStart, experienceEnd);
const scripts = ['client-shell.js', 'employee-workspace.js', 'employee-access.js'].map(name => fs.readFileSync(path.join(root, name), 'utf8'));
const modules = ['dashboard', 'delivery', 'products', 'sales', 'cash', 'inventory', 'customers', 'employees', 'users', 'sector'];
const waiterPermissions = { 'delivery.view': true, 'delivery.waiter': true };

function employee(overrides = {}) {
  return {
    id: 'employee-a', businessId: 'business-a', name: 'Empleado de prueba', role: 'employee',
    license: { valid: true, plan: 'professional', modules },
    businessConfig: { industry: 'restaurantes', modules },
    permissions: { ...waiterPermissions },
    ...overrides,
  };
}

async function fixture(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => route.abort());
  await page.setContent('<!doctype html><html lang="es" data-ms-authenticated="true"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body data-ms-client-session="true"><div class="app-shell"></div><div id="sidebarBackdrop" class="sidebar-backdrop"></div></body></html>');
  await page.evaluate(({ html, modules }) => {
    const source = new DOMParser().parseFromString(html, 'text/html');
    for (const style of source.querySelectorAll('style')) document.head.append(style.cloneNode(true));
    const shell = document.querySelector('.app-shell');
    shell.append(source.querySelector('#sidebar').cloneNode(true), source.querySelector('.main-content').cloneNode(true));
    for (const script of document.querySelectorAll('script')) script.remove();
    const nav = document.querySelector('#sidebar .nav-menu');
    const routes = ['dashboard', 'empleados', 'productos', 'carta', 'pedidos', 'cocina', 'repartos', 'modulos', 'guia-uso', 'configuracion', 'info', 'notificaciones'];
    for (const route of routes) {
      if (!document.getElementById('page-' + route)) {
        const section = document.createElement('section');
        section.id = 'page-' + route; section.dataset.page = route; section.className = 'page-view';
        document.querySelector('.page-content').append(section);
      }
      if (!nav.querySelector('[data-page-link="' + route + '"]')) {
        const link = document.createElement('button');
        link.className = 'nav-link'; link.dataset.pageLink = route; link.textContent = route;
        nav.append(link);
      }
    }
    // The operational modules normally create these existing navigation targets.
    // Their permissions are still checked by the actual employee workspace code.
    const grid = document.querySelector('#licensedModulesGrid');
    for (const key of ['cash', 'sales', 'inventory', 'customers', 'sector']) {
      const card = document.createElement('button');
      card.className = 'licensed-module-card'; card.dataset.moduleKey = key; card.textContent = key; grid.append(card);
      const link = document.createElement('button');
      link.className = 'nav-link ms-eight-module'; link.dataset.clientModule = key; link.textContent = key; nav.append(link);
    }
    for (const link of nav.querySelectorAll('[data-page-link]')) {
      link.hidden = !routes.includes(link.dataset.pageLink);
      link.setAttribute('aria-hidden', String(link.hidden));
    }
    window.fixtureBranch = 'branch-a';
    window.fixtureCalls = [];
    window.fixturePolicies = {};
    window.fixtureOwnerVersion = 'complete';
    window.fixtureAlerts = [];
    window.fixtureNavigations = [];
    window.alert = text => window.fixtureAlerts.push(String(text));
    window.confirm = () => true;
    window.PanaderiaAuthReady = new Promise(() => {});
    const clone = value => JSON.parse(JSON.stringify(value));
    const scope = user => String(user.businessId) + ':' + String(user.id);
    const defaultPolicy = () => ({ version: 'simple', assignedVersion: 'simple', allowChange: false, profile: 'auto', personalVersion: null, policyRevision: 'initial' });
    const policy = user => clone(window.fixturePolicies[scope(user)] || defaultPolicy());
    window.fixturePolicy = (user, values) => {
      const result = { ...defaultPolicy(), ...values };
      result.version = result.allowChange && result.personalVersion ? result.personalVersion : result.assignedVersion;
      window.fixturePolicies[scope(user)] = result;
      return clone(result);
    };
    window.fixtureStaff = [{ id: 'employee-a', name: 'Empleado de prueba', email: 'employee@example.test', role: 'employee', active: true, permissions: { 'delivery.view': true, 'delivery.waiter': true } }];
    window.PanaderiaAuth = {
      user: null,
      api: async (input, options = {}) => {
        const user = clone(window.PanaderiaAuth.user);
        const method = options.method || 'GET';
        const body = options.body ? JSON.parse(options.body) : null;
        const url = new URL(input, 'https://mattsystem.example.test');
        const call = { path: url.pathname, query: Object.fromEntries(url.searchParams), method, body, userId: user.id, businessId: user.businessId, branch: window.fixtureBranch };
        window.fixtureCalls.push(call);
        if (url.pathname === '/api/user/employee-interface') {
          if (user.role !== 'employee') throw new Error('Employee interface is employee-only');
          if (method === 'GET') {
            const result = policy(user);
            if (window.fixturePauseInterface) {
              window.fixturePauseInterface = false;
              return new Promise(resolve => { window.fixtureReleaseInterface = () => resolve(result); });
            }
            return result;
          }
          const current = policy(user);
          if (!current.allowChange) { const error = new Error('La versión fue definida por el dueño.'); error.status = 403; throw error; }
          if (window.fixturePauseVersionWrite) {
            window.fixturePauseVersionWrite = false;
            return new Promise(resolve => { window.fixtureReleaseVersionWrite = () => resolve(window.fixturePolicy(user, { ...current, personalVersion: body.version })); });
          }
          return window.fixturePolicy(user, { ...current, personalVersion: body.version });
        }
        if (url.pathname === '/api/user/experience') {
          if (user.role === 'employee') throw new Error('Employee must not write owner experience');
          if (method === 'PUT') window.fixtureOwnerVersion = body.level;
          return { level: window.fixtureOwnerVersion };
        }
        if (url.pathname === '/api/business/users') {
          if (method !== 'GET') throw new Error('Browser test must not mutate employee permissions or account access');
          if(url.searchParams.get('activity')==='1'){
            if(user.role!=='admin'||url.searchParams.get('id')!=='employee-a')throw Error('Activity scope mismatch');
            return {categories:['sales','orders','collections','voids','reversals'],rows:[{kind:'orders',total_count:2,reference:'PED-QA',created_at:new Date().toISOString()}],days:30};
          }
          return { employees: window.fixtureStaff.map(item => ({ ...clone(item), employeeInterface: policy({ id: item.id, businessId: user.businessId }) })), events: [], limits: { activeEmployees: 1, employeeLimit: 10, remaining: 9, plan: 'professional' } };
        }
        if (url.pathname === '/api/business/employees/interface') {
          if (user.role !== 'admin' || method !== 'PUT') throw new Error('Only owner may assign employee interface');
          return window.fixturePolicy({ id: body.employeeId, businessId: user.businessId }, { assignedVersion: body.version, allowChange: body.allowChange, profile: body.profile, personalVersion: null, policyRevision: 'owner-' + window.fixtureCalls.length });
        }
        if (url.pathname === '/api/business/erp') {
          const branch = url.searchParams.get('branchId') || window.fixtureBranch;
          const suffix = user.id + '-' + branch;
          const now = new Date().toISOString();
          const order = { id: 'order-' + suffix, daily_order_number: 'PED-' + suffix, order_number: 'PED-' + suffix, status: 'preparing', created_at: now, updated_at: now, room_table: '4', items: [{ description: 'Pedido de prueba', quantity: 1 }] };
          const web = { ...order, id: 'web-' + suffix, daily_order_number: 'WEB-' + suffix, order_number: 'WEB-' + suffix, status: 'pending', catalog_order: true };
          const module = url.searchParams.get('module');
          if (url.searchParams.has('branchContext') || module === 'branches') return { branches: [{ id: 'branch-a', name: 'Casa central', is_main: true }, { id: 'branch-b', name: 'Sucursal de prueba' }], activeBranchId: window.fixtureBranch };
          if (module === 'delivery') {
            if (url.searchParams.get('dispatch') === '1') return { enabled: true, canView: true, canOperate: true, orders: [{ ...order, status: 'out_for_delivery', courier_user_id: user.id, mapsUrl: 'https://www.google.com/maps/search/?api=1&query=-25.51,-54.61' }], truncated: false };
            if (url.searchParams.get('kitchen') === '1') return { enabled: true, canView: true, canOperate: true, orders: [{ id: order.id, orderNumber: order.order_number, status: 'preparing', createdAt: now, items: order.items }], truncated: false };
            if (url.searchParams.get('employeeHome') === '1') return { branchId: branch, orders: [order], tables: [{ table_no: 4, orders: [order], count: 1 }], activity: { total: 62, today: 13, pending: 5, preparing: 4, ready: 7, completed: 39 }, scope: 'own', truncated: true };
            if (user.permissions['delivery.waiter'] && !user.permissions['delivery.manage']) throw new Error('Restricted waiter must use own-order feed');
            return { orders: [order, web], orderCounts: { today: 2, total: 2 }, kitchen: { enabled: true, canView: true }, room: { tickets: [{ table_no: 4 }] } };
          }
          if (module === 'cash') return { sessions: [{ id: 'session-a', status: 'open', opening_amount: 50000 }], movements: [], expenses: [], policy: {} };
          if (module === 'sales' && url.searchParams.get('sector') === '1') return { appointments: [], orders: [], records: [], profile: 'services' };
          if (module === 'sales') return { sales: [{ id: 'sale-a', sale_number: 'VTA-0001', status: 'completed', total: 30000, created_at: now, actor_user_id: user.id }] };
          if (module === 'products') return { products: [{ id: 'product-a', name: 'Producto de prueba', sale_price: 10000, stock: 3, min_stock: 1, active: true }] };
          if (module === 'inventory') return { products: [{ id: 'product-a', name: 'Producto de prueba', stock: 3, min_stock: 1 }], movements: [{ id: 'movement-a', product_name: 'Producto de prueba', quantity: 3, created_at: now }] };
          if (module === 'customers') return { customers: [{ id: 'customer-a', name: 'Cliente de prueba', active: true }] };
          if (module === 'sector') return { appointments: [], orders: [], records: [], profile: 'services' };
          throw new Error('Unspecified operational fixture: ' + input);
        }
        throw new Error('Unexpected API request: ' + method + ' ' + input);
      },
    };
    window.MattsystemHomeBranchKey = () => window.fixtureBranch;
    window.MattsystemClientBranchLabel = () => window.fixtureBranch === 'branch-a' ? 'Casa central' : 'Sucursal de prueba';
    window.MattsystemHomeData = async () => ({ branch: window.fixtureBranch, modules: [], data: {} });
    window.MattsystemClientNavigationGuard = () => true;
    window.fixtureRoute = route => {
      for (const section of document.querySelectorAll('.page-view')) section.classList.toggle('active', section.id === 'page-' + route);
      for (const link of nav.querySelectorAll('[data-page-link]')) link.classList.toggle('active', link.dataset.pageLink === route);
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate', { detail: { page: route } }));
    };
    nav.addEventListener('click', event => {
      const link = event.target.closest('[data-page-link],[data-client-module]');
      if (!link || link.hidden) return;
      event.preventDefault();
      window.fixtureNavigations.push(link.dataset.pageLink || link.dataset.clientModule);
      window.fixtureRoute(link.dataset.pageLink || 'modulos');
    });
    window.fixtureLogin = user => {
      window.PanaderiaAuth.user = clone(user);
      document.body.classList.remove('auth-locked', 'platform-admin', 'admin-support-mode');
      document.documentElement.dataset.msAuthenticated = 'true';
      document.body.dataset.msClientSession = 'true';
      window.fixtureRoute('dashboard');
      window.dispatchEvent(new CustomEvent('panaderia:authenticated', { detail: window.PanaderiaAuth.user }));
    };
    window.fixtureRoute('dashboard');
    document.querySelector('#accountMenuPanel').hidden = true;
  }, { html, modules });
  await page.addScriptTag({ content: `(()=>{const $=s=>document.querySelector(s),setText=(s,v)=>{const e=$(s);if(e)e.textContent=v;},cloudReady=true;const msRenderClientDaily=()=>{};${experience}\nwindow.fixtureExperienceSync=msExperienceSync;})();` });
  const profileScript = html.match(/<script id="ms-industry-profiles">([\s\S]*?)<\/script>/);
  assert(profileScript, 'Actual rubro registry must be available');
  await page.addScriptTag({ content: profileScript[1] });
  for (const content of scripts) await page.addScriptTag({ content });
  return { page, errors };
}

async function login(page, user, policy) {
  await page.evaluate(({ user, policy }) => {
    if (policy) window.fixturePolicy(user, policy);
    window.fixtureLogin(user);
  }, { user, policy });
  if (user.role === 'employee') {
    await page.waitForSelector('#msEmployeeWorkspace', { state: 'visible' });
    await page.waitForFunction(user => {
      const state = window.MattsystemEmployeeWorkspace?.getState();
      return state && !state.loading && !state.saving && !!state.scope && JSON.parse(state.scope)[0] === user.id
        && window.fixtureCalls.some(call => call.userId === user.id && call.businessId === user.businessId && call.path === '/api/user/employee-interface');
    }, user);
  }
}

async function version(page, value) {
  await page.evaluate(value => window.MattsystemEmployeeWorkspace.setVersion(value), value);
  await page.waitForFunction(value => document.querySelector('#msEmployeeWorkspace')?.dataset.version === value, value);
}

async function sectionVisibility(page, name) {
  // Resolve the live DOM and measure in the same browser task. A feed refresh
  // can replace the entire workspace between locator resolution and evaluation.
  return page.evaluate(name => [...document.querySelectorAll('#msEmployeeWorkspace [data-employee-section]')].some(node =>
    node.dataset.employeeSection === name && node.isConnected && !node.hidden &&
    node.getBoundingClientRect().width > 0 && node.getBoundingClientRect().height > 0), name);
}

(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'], ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const { page, errors } = await fixture(browser);
  let checks = 0;
  try {
    const waiter = employee();
    await login(page, waiter);
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.version === 'simple');
    assert.equal(await page.locator('#msEmployeeWorkspace').getAttribute('data-profile'), 'waiter');
    await page.waitForFunction(() => [...document.querySelectorAll('#msV1Dock button')][1]?.dataset.msV1Key === 'pedidos');
    assert.equal(await sectionVisibility(page, 'recent'), true, 'Default V3 shows recent own orders');
    assert.equal(await sectionVisibility(page, 'web'), false, 'Ordinary waiter does not get web review');
    assert.equal(await sectionVisibility(page, 'tables'), false, 'V3 omits tables from Home');
    const initialWrites = await page.evaluate(() => window.fixtureCalls.filter(call => call.method !== 'GET').length);
    await page.evaluate(() => window.MattsystemEmployeeWorkspace.setVersion('complete'));
    assert.equal(await page.locator('#msEmployeeWorkspace').getAttribute('data-version'), 'simple', 'Locked employee retains assigned version');
    assert.equal(await page.evaluate(() => window.fixtureCalls.filter(call => call.method !== 'GET').length), initialWrites, 'Locked controls do not submit a personal override');
    assert.equal(await page.locator('#msExperienceLevel').isDisabled(), true, 'Locked account selector is disabled');
    checks += 7;

    const reviewer = employee({ permissions: { ...waiterPermissions, 'delivery.manage': true } });
    await login(page, reviewer, { allowChange: true, profile: 'waiter' });
    await page.waitForFunction(() => !document.querySelector('#msExperienceLevel').disabled);
    await page.locator('#menuToggle').click();
    await page.locator('#msV1DrawerFooter [data-version-key="complete"]').click();
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.version === 'complete');
    if (await page.locator('#sidebar').evaluate(element => element.classList.contains('open'))) await page.locator('#msV1DrawerHeader button').click();
    checks++;
    for (const level of ['complete', 'intermediate', 'simple']) {
      await version(page, level);
      for (const name of ['recent', 'web', 'preparation']) assert.equal(await sectionVisibility(page, name), true, name + ' remains in ' + level);
      assert.equal(await sectionVisibility(page, 'tables'), level !== 'simple', 'Tables are an operational/full Home section');
      assert.equal(await sectionVisibility(page, 'activity'), level === 'complete', 'Activity summary belongs to V1');
      assert.equal(await sectionVisibility(page, 'history'), level === 'complete', 'Detailed history belongs to V1');
      assert.equal(await page.locator('#msEmployeeWorkspace [data-employee-action="new-order"]').count(), 1, 'New order remains a primary action');
      assert.deepEqual(await page.evaluate(() => window.PanaderiaAuth.user.permissions), reviewer.permissions, 'View changes preserve permissions');
      checks += 8;
    }
    await version(page, 'intermediate');
    await login(page, reviewer);
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.version === 'intermediate');
    assert.equal(await page.evaluate(() => window.fixtureCalls.some(call => call.userId === 'employee-a' && call.path === '/api/user/experience')), false, 'Employee preferences never use the owner endpoint');
    checks += 2;

    // Switching branches while a user-scoped preference is being saved must not
    // strand the selector in a permanent saving state or start another write.
    await page.evaluate(() => {
      window.fixturePauseVersionWrite = true;
      window.fixturePendingVersion = window.MattsystemEmployeeWorkspace.setVersion('complete');
    });
    await page.waitForFunction(() => typeof window.fixtureReleaseVersionWrite === 'function');
    await page.evaluate(() => {
      window.fixtureBranch = 'branch-b';
      window.dispatchEvent(new Event('mattsystem:client-branch-ready'));
    });
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace').textContent.includes('employee-a-branch-b'));
    assert(await page.evaluate(() => window.MattsystemEmployeeWorkspace.getState().saving), 'Branch change waits for the pending version write');
    assert.equal(await page.evaluate(() => window.MattsystemEmployeeWorkspace.setVersion('simple')), false, 'Concurrent version writes are blocked');
    await page.evaluate(() => window.fixtureReleaseVersionWrite());
    assert.equal(await page.evaluate(() => window.fixturePendingVersion), true, 'Same-account write finishes after branch switch');
    await page.waitForFunction(() => !window.MattsystemEmployeeWorkspace.getState().saving && document.querySelector('#msEmployeeWorkspace').dataset.version === 'complete');
    assert.equal(await page.locator('#msExperienceLevel').isDisabled(), false, 'Version selector unlocks after the save');
    await version(page, 'intermediate');
    await page.evaluate(() => {window.fixtureBranch='branch-a';window.dispatchEvent(new Event('mattsystem:client-branch-ready'));});
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace').textContent.includes('employee-a-branch-a') && !window.MattsystemEmployeeWorkspace.getState().loading);
    // Focus churn within the current TTL should not hit the employee preference or ERP endpoints.
    const countReads=()=>page.evaluate(()=>window.fixtureCalls.filter(call=>call.method==='GET'&&['/api/user/employee-interface','/api/business/erp'].includes(call.path)).length);
    const beforeFocus=await countReads();
    await page.evaluate(async()=>{for(let i=0;i<5;i++){window.dispatchEvent(new Event('focus'));await new Promise(r=>requestAnimationFrame(r));await new Promise(r=>requestAnimationFrame(r));}});
    assert.equal(await countReads(),beforeFocus,'Repeated focus respects the existing TTL');
    checks += 5;

    // Owner assignment has a separate save action and must not touch permissions.
    const owner = employee({ id: 'owner-a', role: 'admin', permissions: {} });
    await page.evaluate(() => { window.fixtureOwnerVersion = 'intermediate'; });
    await login(page, owner);
    await page.evaluate(() => window.fixtureRoute('empleados'));
    const card = page.locator('[data-business-employee="employee-a"]');
    await card.locator('[data-employee-interface-version]').waitFor({ state: 'visible' });
    await card.locator('summary').filter({hasText:'Actividad de los últimos 30 días'}).click();
    await card.locator('[data-employee-activity-load]').click();
    await card.locator('[data-employee-activity-results]').getByText('Pedidos registrados: 2').waitFor();
    assert.equal(await page.evaluate(()=>window.fixtureCalls.filter(c=>c.path==='/api/business/users'&&c.query.activity==='1'&&c.method==='GET').length),1);
    await card.locator('[data-employee-interface-version]').selectOption('complete');
    await card.locator('[data-employee-interface-profile]').selectOption('waiter');
    await card.locator('[data-employee-interface-change]').uncheck();
    await card.locator('[data-save-employee-interface]').click();
    await page.waitForFunction(() => window.fixtureCalls.some(call => call.path === '/api/business/employees/interface' && call.method === 'PUT'));
    const ownerSave = await page.evaluate(() => window.fixtureCalls.filter(call => call.path === '/api/business/employees/interface').at(-1));
    assert.deepEqual(ownerSave.body, { employeeId: 'employee-a', version: 'complete', allowChange: false, profile: 'waiter' });
    assert.equal(await page.evaluate(() => window.fixtureOwnerVersion), 'intermediate', 'Employee assignment leaves owner version unchanged');
    assert.equal(await page.evaluate(() => window.fixtureCalls.some(call => call.path === '/api/business/users' && call.method !== 'GET')), false, 'Assignment never rewrites permission grants');
    assert.equal(await page.evaluate(() => window.fixturePolicies['business-a:employee-a'].personalVersion), null, 'New assignment clears prior personal selection');
    await login(page, reviewer);
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.version === 'complete');
    await page.evaluate(() => window.MattsystemEmployeeWorkspace.setVersion('simple'));
    assert.equal(await page.locator('#msEmployeeWorkspace').getAttribute('data-version'), 'complete', 'Owner lock overrides the previous personal selection');
    checks += 5;

    // Loading a different business/user discards any in-flight preference response.
    await page.evaluate(() => { window.fixturePauseInterface = true; window.MattsystemEmployeeWorkspace.sync(true); });
    await page.waitForFunction(() => typeof window.fixtureReleaseInterface === 'function');
    const other = employee({ id: 'employee-b', businessId: 'business-b' });
    await login(page, other);
    await page.evaluate(() => window.fixtureReleaseInterface());
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.version === 'simple');
    assert.equal(await page.locator('#msEmployeeWorkspace').getAttribute('data-version'), 'simple', 'An old user response cannot restore a previous version');
    assert.equal(await sectionVisibility(page, 'web'), false, 'An old reviewer cannot grant web controls to the next user');
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.textContent.includes('employee-b-branch-a'));
    await page.evaluate(() => { window.fixtureBranch = 'branch-b'; window.dispatchEvent(new Event('mattsystem:client-branch-ready')); });
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.textContent.includes('employee-b-branch-b'));
    assert.equal(await page.locator('#msEmployeeWorkspace').textContent().then(text => text.includes('employee-b-branch-a')), false, 'Branch change clears previous operational rows');
    checks += 3;

    const roles = [
      ['kitchen', { 'delivery.kitchen': true }, 'kitchen'],
      ['dispatch', { 'delivery.dispatch': true }, 'deliveries'],
      ['cashier', { 'delivery.view': true, 'delivery.manage': true, 'cash.view': true, 'cash.open': true }, 'cash'],
      ['sales', { 'sales.view': true, 'sales.create': true, 'products.view': true, 'customers.view': true }, 'sales'],
      ['inventory', { 'inventory.view': true, 'products.view': true }, 'inventory'],
      ['services', { 'sales.view': true, 'sales.create': true, 'customers.view': true, 'products.view': true }, 'appointments'],
    ];
    for (const [profile, permissions, section] of roles) {
      const user = employee({ id: profile + '-employee', permissions, ...(profile === 'services' ? { businessConfig: { industry: 'barberias_peluquerias', modules } } : {}) });
      await login(page, user, { profile, allowChange: false });
      await page.waitForFunction(({ profile, id }) => {
        const root = document.querySelector('#msEmployeeWorkspace');
        const state = window.MattsystemEmployeeWorkspace.getState();
        return root?.dataset.profile === profile && state.effectiveProfile === profile &&
          !state.loading && JSON.parse(state.scope || '[]')[0] === id;
      }, { profile, id: user.id });
      // The profile marker is not a layout assertion; wait for the actual rendered
      // section, and keep the existing explicit visibility/permission assertions.
      await page.locator('#msEmployeeWorkspace [data-employee-section="' + section + '"]').waitFor({ state: 'visible' });
      assert.equal(await sectionVisibility(page, section), true, profile + ' has its operational section');
      assert.equal(await page.locator('#msEmployeeWorkspace [data-employee-action="new-order"]').count(), profile === 'cashier' ? 1 : 0, profile + ' does not gain waiter actions from its version');
      assert.equal(await sectionVisibility(page, 'web'), profile === 'cashier', profile + ' respects explicit web-review permission');
      const first = { kitchen:'cocina', dispatch:'repartos', cashier:'cash', sales:'sales', inventory:'inventory', services:'sales' }[profile];
      await page.waitForFunction(first => [...document.querySelectorAll('#msV1Dock button')][1]?.dataset.msV1Key === first, first);
      assert.equal(await page.locator('#msV1Dock button').first().getAttribute('data-ms-v1-key'), 'dashboard');
      if(profile==='sales')assert.equal((await page.locator('#msV1Dock [data-ms-v1-key=productos]').textContent()).trim(),'Platos');
      checks += 5+(profile==='sales'?1:0);
    }

    // Reordering the dock uses only the original authorized destinations. A hidden navigation target
    // cannot reappear through a profile or its still-present licensed module card.
    const crossRole = employee({ id:'cross-role', permissions:{ 'sales.view':true,'sales.create':true,'inventory.view':true,'products.view':true,'cash.view':true } });
    await login(page,crossRole,{profile:'inventory',allowChange:true});
    await page.waitForFunction(() => [...document.querySelectorAll('#msV1Dock button')][1]?.dataset.msV1Key === 'inventory');
    const drawerKeys = () => page.locator('#msV1DrawerNav [data-ms-v1-key]').evaluateAll(nodes=>nodes.map(n=>n.dataset.msV1Key).sort());
    const originalKeys = await drawerKeys();
    await page.evaluate(() => { const link=document.querySelector('#sidebar [data-client-module=inventory]');link.hidden=true;link.setAttribute('aria-hidden','true'); });
    await page.waitForFunction(() => !document.querySelector('#msV1Dock [data-ms-v1-key=inventory]')&&!document.querySelector('#msV1DrawerNav [data-ms-v1-key=inventory]'));
    assert.deepEqual(await drawerKeys(),originalKeys.filter(k=>k!=='inventory'),'Only the original hidden route is absent');
    await page.evaluate(() => { const link=document.querySelector('#sidebar [data-client-module=inventory]');link.hidden=false;link.setAttribute('aria-hidden','false'); });
    await page.waitForFunction(() => [...document.querySelectorAll('#msV1Dock button')][1]?.dataset.msV1Key === 'inventory');
    assert.deepEqual(await drawerKeys(),originalKeys,'Profile ordering preserves the authorized drawer');
    assert.deepEqual(await page.evaluate(()=>window.PanaderiaAuth.user.permissions),crossRole.permissions);
    checks += 4;
    // Use the real registry label instead of an internal identifier for each supported and compatibility rubro.
    const profiles = await page.evaluate(()=>window.MattsystemIndustryProfiles.keys().map(key=>[key,window.MattsystemIndustryProfiles.get(key).label]));
    await page.evaluate(()=>{window.qaOriginalBranchLabel=window.MattsystemClientBranchLabel;window.MattsystemClientBranchLabel=()=>'';});
    for(const [industry,label] of profiles){
      await login(page,employee({id:'rubro-'+industry,role:'admin',businessConfig:{industry,modules},permissions:{}}));
      await page.waitForFunction(label=>document.querySelector('#msV1DrawerHeader .v1-drawer-id small')?.textContent===label+' · Dueño',label);
      checks++;
    }
    await page.evaluate(()=>{window.MattsystemClientBranchLabel=window.qaOriginalBranchLabel;delete window.qaOriginalBranchLabel;});

    // Owner-assigned presentation never grants a missing operational permission.
    const manageOnly = employee({ id: 'manage-only', permissions: { 'delivery.manage': true } });
    await login(page, manageOnly, { profile: 'dispatch' });
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.profile === 'cashier');
    assert.equal(await sectionVisibility(page, 'deliveries'), false, 'Delivery management does not grant the employee dispatch feed');
    assert.equal(await page.evaluate(() => window.fixtureCalls.some(call => call.userId === 'manage-only' && call.query.dispatch === '1')), false);
    const waiterOnly = employee({ id: 'waiter-only', permissions: { 'delivery.waiter': true } });
    await login(page, waiterOnly, { profile: 'waiter' });
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace')?.dataset.profile === 'auto');
    assert.equal(await page.locator('#msEmployeeWorkspace [data-employee-action="new-order"]').count(), 0, 'Waiter without order-read grant cannot open an inaccessible order action');
    assert.equal(await page.evaluate(() => window.fixtureCalls.some(call => call.userId === 'waiter-only' && call.query.employeeHome === '1')), false);
    checks += 4;

    await login(page, reviewer, { profile: 'waiter', assignedVersion: 'complete', allowChange: true });
    await page.waitForFunction(() => document.querySelector('#msEmployeeWorkspace [data-employee-section="activity"]')?.textContent.includes('62'));
    assert.deepEqual(await page.locator('#msEmployeeWorkspace [data-employee-section="activity"] .ew-count strong').allTextContents(), ['62', '13', '39'], 'Activity uses complete server aggregation rather than a capped page');
    assert.deepEqual(await page.locator('#msEmployeeWorkspace [data-employee-section="preparation"] .ew-count strong').allTextContents(), ['5', '4', '7'], 'Preparation counts include all own orders');
    checks += 2;
    for (const theme of ['light', 'dark']) {
      await page.evaluate(theme => { document.documentElement.dataset.mattsystemTheme = theme; }, theme);
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({ width, height: 844 });
        for (const level of ['simple', 'intermediate', 'complete']) {
          await version(page, level);
          const layout = await page.locator('#msEmployeeWorkspace').evaluate(element => {
            const bounds = element.getBoundingClientRect();
            const main = document.querySelector('.page-content').getBoundingClientRect();
            const dock = document.querySelector('#msV1Dock')?.getBoundingClientRect();
            return { left: bounds.left, right: bounds.right, overflow: document.documentElement.scrollWidth - innerWidth, mainBottom: main.bottom, dockTop: dock?.top, buttons: [...element.querySelectorAll('button')].filter(button => button.getBoundingClientRect().width > 0).map(button => button.getBoundingClientRect().height) };
          });
          assert(layout.left >= -1 && layout.right <= width + 1 && layout.overflow <= 1, 'Employee Home fits viewport ' + JSON.stringify({ width, theme, level, layout }));
          assert(layout.buttons.every(height => height >= 40), 'Employee controls remain usable by touch ' + JSON.stringify({ width, theme, level, buttons: layout.buttons }));
          const contrast=await page.locator('#msEmployeeWorkspace .ew-primary').first().evaluate(el=>{
            const rgb=s=>s.match(/[\d.]+/g).slice(0,3).map(Number);
            const luminance=s=>rgb(s).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((n,v,i)=>n+v*[.2126,.7152,.0722][i],0);
            const css=getComputedStyle(el),a=luminance(css.color),b=luminance(css.backgroundColor);
            return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
          });
          assert(contrast>=4.5,'Primary action text contrast insufficient '+JSON.stringify({theme,width,level,contrast}));
          if (layout.dockTop != null) assert(layout.mainBottom <= layout.dockTop + 1, 'Fixed footer does not cover workspace content');
          checks += 4;
        }
      }
    }
    assert.deepEqual(errors, [], 'Real employee UI and shell initialize and update without browser errors');
    console.log('PASS employee interface browser: ' + checks + ' checks; versions, owner assignment, locked changes, role permissions, tenant/branch reset, 320/390/1440px and light/dark; API fixtures only');
  } finally {
    await page.close();
    await browser.close();
  }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
