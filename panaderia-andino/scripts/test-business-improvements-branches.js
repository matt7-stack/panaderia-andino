'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const source = fs.readFileSync(path.join(__dirname, '..', 'business-improvements.js'), 'utf8');
const erpSource = fs.readFileSync(path.join(__dirname, '..', 'erp-modules.js'), 'utf8');
const mainBranch = '00000000-0000-4000-8000-000000000001';
const secondaryBranch = '00000000-0000-4000-8000-000000000002';
const settle = () => new Promise(resolve => setImmediate(resolve));

function between(text, start, end) {
  const first = text.indexOf(start), last = text.indexOf(end, first);
  assert(first >= 0 && last > first, 'No se encontró el listener de ERP que se prueba.');
  return text.slice(first, last);
}

function harness({ branchId = secondaryBranch, role = 'admin', permissions = {}, respond, erpModule } = {}) {
  const documentListeners = new Map(), windowListeners = new Map(), requests = [], alerts = [];
  const addListener = (map, type, callback) => {
    if (!map.has(type)) map.set(type, []);
    map.get(type).push(callback);
  };
  const status = { textContent: '' }, metrics = { innerHTML: '' };
  const details = {
    html: '', form: null,
    get innerHTML() { return this.html; },
    set innerHTML(value) {
      this.html = value;
      const match = value.match(/<form\b([^>]*)id="businessImprovementCloseCash"([^>]*)>([\s\S]*?)<\/form>/);
      if (!match) { this.form = null; return; }
      const attributes = match[1] + match[2];
      const elements = {};
      for (const input of match[3].matchAll(/<input\b([^>]*)>/g)) {
        const attrs = Object.fromEntries([...input[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
        if (attrs.name) elements[attrs.name] = { value: attrs.value || '' };
      }
      const dataset = Object.fromEntries([...attributes.matchAll(/data-([\w-]+)="([^"]*)"/g)].map(item => [item[1].replace(/-([a-z])/g, (_, c) => c.toUpperCase()), item[2]]));
      const button = { disabled: false };
      this.form = { elements, dataset, querySelector: () => button };
    }
  };
  const branchSelect = { id: 'erpBranchSelect', closest:()=>null, value: branchId, get selectedOptions() { return [{ textContent: this.value === mainBranch ? 'Principal' : this.value === 'all' ? 'Todas las sucursales' : 'Secundaria' }]; } };
  let panel;
  const refresh = { addEventListener(type, callback) { this[type] = callback; } };
  const page = { querySelector(selector) { return selector === '#businessImprovementPanel' ? panel : selector === '.page-heading' ? heading : null; } };
  const heading = { insertAdjacentElement(_position, element) { panel = element; } };
  const elements = new Map([
    ['#page-erp', page], ['#erpBranchSelect', branchSelect], ['#businessImprovementStatus', status],
    ['#businessImprovementMetrics', metrics], ['#businessImprovementDetails', details], ['#refreshBusinessImprovement', refresh]
  ]);
  if(erpModule)elements.set('#erpContent',{dataset:{erpActiveModule:erpModule}});
  function query(selector) { return selector === '#businessImprovementPanel' ? panel : elements.get(selector) || null; }
  const document = {
    querySelector: query,
    createElement: () => ({ innerHTML: '', addEventListener() {}, querySelector: query }),
    addEventListener: (type, callback) => addListener(documentListeners, type, callback),
    body: {}
  };
  const dataFor = request => {
    const selected = request.branchId || mainBranch;
    if (request.method === 'POST') return { session: { expected_amount: 100, difference: 0 } };
    if (request.module === 'inventory') return { products: [{ name: selected, stock: 1, min_stock: 2 }], movements: [] };
    if (request.module === 'cash') return { sessions: [{ id: 'cash-' + selected, branch_id: selected, status: 'open', opening_amount: 100 }], movements: [] };
    return { months: [{ net_profit: selected === secondaryBranch ? 222 : 111 }] };
  };
  const window = {
    PanaderiaAuth: {
      user: { id: 'synthetic-user', businessId: 'synthetic-business', role, permissions, businessConfig: { modules: ['inventory', 'cash', 'reports'] } },
      selectedBusinessId: 'synthetic-business',
      api: async (endpoint, options = {}) => {
        const url = new URL(endpoint, 'https://qa.example.invalid');
        const request = { module: url.searchParams.get('module'), branchId: url.searchParams.get('branchId'), method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : null };
        requests.push(request);
        return respond ? respond(request, dataFor) : dataFor(request);
      }
    },
    alert: value => alerts.push(value),
    addEventListener: (type, callback) => addListener(windowListeners, type, callback),
    dispatchEvent: event => { for (const callback of windowListeners.get(event.type) || []) callback(event); }
  };
  const context = vm.createContext({ document, window, location: { hash: '#erp' }, MutationObserver: class { observe() {} disconnect() {} }, CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options?.detail; } } });
  const moduleLoads = [];
  if (erpModule) {
    context.testBranch = branchId; context.testModule = erpModule; context.testMainBranch = mainBranch;
    context.moduleLoads = moduleLoads;
    const helper = erpSource.includes('  function selectModule(') ? between(erpSource, '  function markActiveModule(', '\n  async function api(') : '';
    vm.runInContext(`
      const $=selector=>document.querySelector(selector);
      let activeBranchId=testBranch,currentModule=testModule,branchChoices=[{id:testMainBranch}],cache={};
      const labels={reports:{},inventory:{},sales:{}};
      const manager=()=>window.PanaderiaAuth.user.role==='admin';
      const canModule=()=>true,renderTabs=()=>{},syncNavigation=()=>{},closeTvMode=()=>{};
      const clientV1=()=>true;
      const loadModule=module=>moduleLoads.push({module,branchId:activeBranchId});
    ` + helper + '\n' +
      between(erpSource, "  document.addEventListener('change',event=>{", '\n  async function clickAction(') + '\n' +
      between(erpSource, '  async function clickAction(event){', '\n  function exportCsv(') + '\n' +
      "document.addEventListener('click',clickAction);\n" +
      between(erpSource, "  window.addEventListener('panaderia:open-erp-module'", "  window.addEventListener('panaderia:pagenavigate'"), context);
  }
  vm.runInContext(source, context);
  const dispatch = async (listeners, type, event = {}) => {
    await Promise.all((listeners.get(type) || []).map(callback => callback(event)));
    await settle();
  };
  return {
    requests, alerts, status, metrics, details, branchSelect, moduleLoads,
    setGuard: callback=>{window.MattsystemClientNavigationGuard=callback;},
    start: () => dispatch(documentListeners, 'DOMContentLoaded'),
    refresh: async () => { await refresh.click(); await settle(); },
    change: async id => { branchSelect.value = id; await dispatch(documentListeners, 'change', { target: branchSelect }); },
    tab: module => dispatch(documentListeners, 'click', { target: { closest: selector => selector === '[data-erp-tab]' ? { dataset: { erpTab: module } } : null } }),
    shortcut: module => dispatch(windowListeners, 'panaderia:open-erp-module', { detail: { module } }),
    submit: async form => { form.elements.closingAmount.value = '100'; await dispatch(documentListeners, 'submit', { target: { closest: () => form }, preventDefault() {} }); }
  };
}

test('el resumen consulta inventario, caja e informes de la sucursal seleccionada', async () => {
  const ui = harness();
  await ui.start();
  assert.deepEqual(ui.requests.map(request => request.module).sort(), ['cash', 'inventory', 'reports']);
  assert(ui.requests.every(request => request.branchId === secondaryBranch), 'Todas las consultas deben conservar la sucursal seleccionada.');
  assert.match(ui.details.innerHTML, new RegExp('cash-' + secondaryBranch));
  assert.match(ui.metrics.innerHTML, /222/);
});

test('cerrar la caja envía la sucursal de la sesión mostrada', async () => {
  const ui = harness();
  await ui.start();
  await ui.submit(ui.details.form);
  const write = ui.requests.find(request => request.method === 'POST');
  assert.equal(write?.body.branchId, secondaryBranch);
  assert.equal(write?.body.sessionId, 'cash-' + secondaryBranch);
  assert.equal(write?.branchId, secondaryBranch);
});

test('un formulario de caja anterior queda invalidado al cambiar de sucursal', async () => {
  const ui = harness({ branchId: mainBranch });
  await ui.start();
  const staleForm = ui.details.form;
  await ui.change(secondaryBranch);
  await ui.submit(staleForm);
  assert.equal(ui.requests.filter(request => request.method === 'POST').length, 0);
  assert.match(ui.alerts.at(-1), /sucursal|actualiz/i);
  assert.match(ui.details.innerHTML, new RegExp('cash-' + secondaryBranch));
});

test('una respuesta anterior no sustituye el resumen de la nueva sucursal', async () => {
  const pending = [];
  const ui = harness({ branchId: mainBranch, respond: (request, dataFor) => request.branchId === mainBranch ? new Promise(resolve => pending.push(() => resolve(dataFor(request)))) : dataFor(request) });
  await ui.start();
  await ui.change(secondaryBranch);
  pending.forEach(resolve => resolve());
  await settle();
  assert.match(ui.metrics.innerHTML, /222/);
  assert.doesNotMatch(ui.details.innerHTML, new RegExp('cash-' + mainBranch));
});

test('el consolidado consulta informes y no ofrece caja ni inventario de una sucursal', async () => {
  const ui = harness({ branchId: 'all' });
  await ui.start();
  assert.deepEqual(ui.requests.map(request => request.module), ['reports']);
  assert.equal(ui.requests[0].branchId, 'all');
  assert.equal(ui.details.form, null);
  assert.doesNotMatch(ui.metrics.innerHTML, /Estado de caja|Productos bajo mínimo/);
});

test('el supervisor no recibe accesos implícitos que el dueño no asignó', async () => {
  const ui = harness({ role: 'supervisor', permissions: {} });
  await ui.start();
  assert.equal(ui.requests.length, 0);
  assert.equal(ui.details.form, null);
  assert.doesNotMatch(ui.metrics.innerHTML, /Estado de caja|Resultado del mes/);
});

test('una consulta fallida no se presenta como stock sano o caja cerrada', async () => {
  const ui = harness({ respond: (request, dataFor) => request.module === 'reports' ? dataFor(request) : Promise.reject(new Error('Sin conexión de prueba')) });
  await ui.start();
  assert.doesNotMatch(ui.metrics.innerHTML, /Sin alertas de stock|No hay sesión abierta/);
  assert.doesNotMatch(ui.details.innerHTML, /No hay productos por debajo|No hay una caja abierta/);
  assert.match(ui.status.textContent + ui.metrics.innerHTML + ui.details.innerHTML, /no disponible|No se pudo|no estuvieron disponibles/i);
});

test('salir del consolidado por una pestaña muestra solo inventario de la nueva sucursal', async () => {
  const ui = harness({ branchId: 'all', erpModule: 'reports' });
  await ui.start();
  assert.equal(ui.details.form, null);
  await ui.tab('inventory');
  assert.equal(ui.branchSelect.value, mainBranch);
  assert.equal(ui.moduleLoads.at(-1).branchId, mainBranch);
  assert.equal(ui.details.form,null);
  assert.match(ui.details.innerHTML,new RegExp(mainBranch));
  assert.doesNotMatch(ui.details.innerHTML,/Cierre y arqueo de caja/);
  assert.equal(ui.requests.at(-1).module,'inventory');assert.equal(ui.requests.at(-1).branchId,mainBranch);
});

test('abrir un módulo por el menú sale del consolidado antes de consultar datos', async () => {
  const ui = harness({ branchId: 'all', erpModule: 'reports' });
  await ui.start();
  await ui.shortcut('sales');
  assert.equal(ui.branchSelect.value, mainBranch);
  assert.deepEqual(JSON.parse(JSON.stringify(ui.moduleLoads.at(-1))), { module: 'sales', branchId: mainBranch });
  assert.equal(ui.details.form,null);assert.equal(ui.metrics.innerHTML,'');assert.equal(ui.details.innerHTML,'');
});

test('el rechazo del consolidado fuera de Informes conserva la sucursal y su resumen', async () => {
  const ui = harness({ branchId: secondaryBranch, erpModule: 'inventory' });
  await ui.start();
  await ui.change('all');
  assert.equal(ui.branchSelect.value, secondaryBranch);
  assert(ui.requests.every(request => request.branchId === secondaryBranch));
  assert(ui.requests.every(request => request.module === 'inventory'));
  assert.match(ui.details.innerHTML,new RegExp(secondaryBranch));assert.equal(ui.details.form,null);
  assert.match(ui.alerts.at(-1), /solo.*Informes/);
});

test('Caja conserva el arqueo pero no consulta Inventario ni Informes',async()=>{const ui=harness({erpModule:'cash'});await ui.start();assert.deepEqual(ui.requests.map(r=>r.module),['cash']);assert.match(ui.details.innerHTML,new RegExp('cash-'+secondaryBranch));assert.doesNotMatch(ui.metrics.innerHTML,/Productos bajo mínimo|Resultado del mes/);});


test('un borrador bloquea el cambio de sucursal y pestaña sin consultar la sucursal nueva', async () => {
  const ui=harness({branchId:secondaryBranch,erpModule:'inventory'});await ui.start();
  ui.setGuard(()=>false);const before=ui.moduleLoads.length;
  await ui.change(mainBranch);assert.equal(ui.branchSelect.value,secondaryBranch);
  await ui.tab('sales');assert.equal(ui.moduleLoads.length,before);
  assert(ui.requests.every(request=>request.branchId===secondaryBranch));
});
