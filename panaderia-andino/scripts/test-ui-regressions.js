'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');

const root = path.resolve(process.env.MATTSYSTEM_UI_TEST_ROOT || path.join(__dirname, '..'));
const html = fs.readFileSync(path.join(root, 'app.bundle.html'), 'utf8');

function sourceBetween(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, 'No se encontró el código de producción que se prueba.');
  return source.slice(first, last);
}

test('el wrapper publicado conserva los conflictos y protege los cambios locales', async () => {
  const apiSource = sourceBetween(html, '  async function api(path, options = {}) {', '\n  function showMessage');
  const conflictSource = sourceBetween(html, "  window.addEventListener('mattsystem:data-conflict'", '\n  const cloudPayload');
  const listeners = new Map();
  const storage = new Map();
  const notices = [];
  const localData = { movements: [{ id: 'local-pending', amount: 15000 }] };
  const serverUpdatedAt = '2026-12-03T18:00:00.000Z';
  const context = vm.createContext({
    selectedBusinessId: '', healthRequestSample: 0,
    cloudConflict: false, state: localData, STORAGE_KEY: 'regression-data',
    performance: { now: () => 0 }, AbortController, setTimeout, clearTimeout,
    console, reportHealthEvent() {}, notify: message => notices.push(message),
    localStorage: { setItem: (key, value) => storage.set(key, value) },
    fetch: async () => ({
      ok: false, status: 409,
      json: async () => ({ error: 'Otro usuario guardó primero.', code: 'DATA_VERSION_CONFLICT', serverUpdatedAt })
    }),
    window: {
      PanaderiaAuth: { user: { id: 'test-user' } },
      addEventListener: (type, listener) => listeners.set(type, listener),
      dispatchEvent: event => listeners.get(event.type)?.(event)
    },
    CustomEvent: class {
      constructor(type, options) { this.type = type; this.detail = options?.detail; }
    }
  });
  vm.runInContext(apiSource + '\n' + conflictSource + '\nthis.testApi = api;', context);
  await assert.rejects(context.testApi('/api/data', { method: 'PUT', body: '{}' }), error => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'DATA_VERSION_CONFLICT');
    assert.equal(error.serverUpdatedAt, serverUpdatedAt);
    return true;
  });
  assert.equal(context.cloudConflict, true, 'La sincronización debe pausarse ante el conflicto.');
  const backup = JSON.parse(storage.get('regression-data_conflict_backup'));
  assert.deepEqual(backup.data, localData);
  assert.equal(backup.serverUpdatedAt, serverUpdatedAt);
  assert.equal(notices.length, 1);
});

// DOM mínimo: ejecuta admin-nav.js sin dependencias ni acceso al navegador o a la red.
class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.hidden = false;
    this.attributes = new Map();
    this.listeners = new Map();
  }
  appendChild(child) {
    if (child.parentElement) {
      child.parentElement.children = child.parentElement.children.filter(item => item !== child);
    }
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children) {
    this.children.forEach(child => { child.parentElement = null; });
    this.children = [];
    this.append(...children);
  }
  querySelectorAll(selector) {
    assert.equal(selector, ':scope > a[data-page-link]');
    return this.children.filter(child => child.tagName === 'a' && child.dataset.pageLink);
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
}

test('el menú mantiene Pipeline comercial y los enlaces aún no agrupados', async () => {
  const nav = new Element('nav');
  const dashboard = new Element('a'); dashboard.dataset.pageLink = 'dashboard';
  const pipeline = new Element('a'); pipeline.dataset.pageLink = 'admin-commercial';
  const future = new Element('a'); future.dataset.pageLink = 'future-module'; future.hidden = true;
  const onFutureClick = () => {};
  future.addEventListener('click', onFutureClick);
  nav.append(dashboard, pipeline, future);
  const context = vm.createContext({
    document: {
      querySelector: selector => selector === '.nav-menu' ? nav : null,
      getElementById: () => null,
      createElement: tag => new Element(tag),
      head: new Element('head'), body: new Element('body')
    },
    window: {
      PanaderiaAuthReady: Promise.resolve(),
      PanaderiaAuth: { user: { isPlatformAdmin: true } },
      addEventListener() {}
    },
    MutationObserver: class { observe() {} }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'admin-nav.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const commercial = nav.children.find(child => child.dataset.adminNavGroup === 'Comercial');
  assert.ok(commercial, 'Debe existir el grupo Comercial.');
  assert.equal(pipeline.parentElement?.parentElement, commercial, 'Pipeline comercial debe seguir en el menú.');
  assert.equal(future.parentElement, nav, 'Un enlace nuevo no debe desaparecer al agrupar.');
  assert.equal(future.hidden, true, 'Debe conservarse la visibilidad original.');
  assert.equal(future.listeners.get('click'), onFutureClick, 'Debe conservarse el enlace original y sus listeners.');
});

test('el catálogo conserva los límites de dispositivos y permite editarlos sin afectar otros planes', async () => {
  const selector = { value: 'basic' };
  const submitButton = {};
  const requests = [];
  const notices = [];
  let inputs = [];
  let rendered = '';
  const matches = (input, query) => {
    const attribute = query.match(/\[([^\]=]+)(?:="([^"]*)")?\]/);
    return !!attribute && Object.hasOwn(input.attributes, attribute[1]) &&
      (attribute[2] === undefined || input.attributes[attribute[1]] === attribute[2]) &&
      (!query.includes(':checked') || input.checked);
  };
  const editor = {
    get innerHTML() { return rendered; },
    set innerHTML(value) {
      rendered = value;
      inputs = [...value.matchAll(/<input\b([^>]*)>/g)].map(match => {
        const attributes = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
        return { attributes, value: attributes.value || '', checked: /\bchecked\b/.test(match[1]), dataset: { commercialModule: attributes['data-commercial-module'] } };
      });
    },
    querySelector: query => inputs.find(input => matches(input, query)) || null,
    querySelectorAll: query => inputs.filter(input => matches(input, query))
  };
  const query = selectorText => {
    if (selectorText === '#commercialPlanSelector') return selector;
    if (selectorText === '#commercialPlanEditor') return editor;
    if (selectorText === '#simpleForm') return { querySelector: () => submitButton };
    return editor.querySelector(selectorText);
  };
  const modules = [{ module_key: 'dashboard', title: 'Panel', implemented: true, monthly_price: 0, setup_price: 0 }];
  const context = vm.createContext({
    result: { plans: ['basic', 'professional', 'enterprise'].map((plan_key, index) => ({
      plan_key, device_limit: [2, 8, null][index], user_limit: 5,
      setup_amount: 100, configuration_amount: 0, monthly_amount: 200,
      annual_discount_percent: 15, permanent_price: 0, full_sale_price: 0,
      modules: ['dashboard'], module_prices: {}
    })) },
    commercialPlansCache: [], commercialModuleCatalog: modules, activeCommercialPlanKey: 'basic',
    simpleModalMode: 'module-pricing', simpleModal: { hide() {} },
    escapeHTML: value => String(value), $: query,
    document: { querySelectorAll: selectorText => editor.querySelectorAll(selectorText) },
    notify: message => notices.push(message),
    window: {
      commercialModuleCatalog: modules,
      PanaderiaAuth: { api: async (url, options) => { requests.push({ url, ...JSON.parse(options.body) }); return { ok: true }; } }
    }
  });
  const loadSource = sourceBetween(html, '        const defaults={basic:', '        const plansByKey=');
  const editorSource = sourceBetween(html, '      const captureCommercialPlan=()=>{', "      Promise.all([window.PanaderiaAuth.api('/api/admin/license-plan-settings')])");
  const saveSource = sourceBetween(html, "    if (simpleModalMode === 'module-pricing') {", "    if (simpleModalMode === 'employee') {");
  vm.runInContext(loadSource + '\n' + editorSource + '\nthis.capturePlan=captureCommercialPlan;this.renderPlan=renderCommercialPlan;\nthis.savePlan=async()=>{' + saveSource + '};', context);
  context.window.commercialPlansCache = context.commercialPlansCache;
  context.renderPlan();
  await context.savePlan();
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].plans.map(plan => plan.deviceLimit), [2, 8, null], 'Guardar precios debe conservar todos los límites existentes.');
  assert.ok(editor.querySelector('[data-commercial-field="devices"]'), 'El límite debe poder editarse explícitamente.');

  editor.querySelector('[data-commercial-field="devices"]').value = '4';
  context.capturePlan();
  selector.value = 'professional';
  context.renderPlan();
  assert.equal(editor.querySelector('[data-commercial-field="devices"]').value, '8');
  editor.querySelector('[data-commercial-field="devices"]').value = '';
  await context.savePlan();
  assert.deepEqual(requests[1].plans.map(plan => plan.deviceLimit), [4, null, null], 'Cambiar de plan debe conservar las ediciones y respetar ilimitado.');

  editor.querySelector('[data-commercial-field="devices"]').value = '101';
  await context.savePlan();
  assert.equal(requests.length, 2, 'Un límite fuera de rango no debe enviarse al servidor.');
  assert.match(notices.at(-1), /dispositivos/);
});
