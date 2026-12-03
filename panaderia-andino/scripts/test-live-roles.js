#!/usr/bin/env node
'use strict';

/*
 * Real HTTP checks against an explicitly isolated MATTSYSTEM database.
 * No network is used unless --run is supplied. This file contains no credentials.
 *
 *   node scripts/test-live-roles.js --plan
 *   BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=/private/qa.json \
 *     node scripts/test-live-roles.js --validate
 *   BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=/private/qa.json \
 *     node scripts/test-live-roles.js --run
 *
 * Use a new synthetic business for each run. Writes are intentionally not retried
 * or deleted: a timeout can mean a committed mutation, and retained records help
 * diagnose a failure. Logout is attempted for each session in finally.
 * This checks the real API/session contract, not browser cookie enforcement.
 */

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_MODULES = ['products', 'sales', 'inventory', 'customers', 'suppliers', 'purchases', 'cash', 'reports', 'branches'];
const SUPERVISOR_PERMISSIONS = ['products.view', 'sales.view', 'sales.create', 'sales.cancel', 'inventory.view', 'inventory.manage', 'purchases.view', 'purchases.create', 'cash.view', 'cash.manage', 'cash.open', 'cash.close', 'reports.view', 'branches.view'];
const EMPLOYEE_PERMISSIONS = ['products.view', 'sales.view', 'sales.create', 'inventory.view', 'cash.view', 'branches.view'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ERP = '/api/business/erp';
const REPORT_FIELDS = ['sales', 'cost_of_goods', 'expenses', 'other_income', 'net_profit'];
const repoRoot = path.resolve(__dirname, '..', '..');

function insideRepo(file) {
  const relative = path.relative(repoRoot, file);
  return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative));
}

function fixtureRequirements() {
  return {
    usage: 'BASE_URL=<isolated origin> QA_FIXTURES_FILE=<private JSON outside repo> node scripts/test-live-roles.js --run',
    default: 'No network. --validate validates the private fixture without HTTP.',
    fixture: {
      safety: { environment: 'isolated-test', targetOrigin: 'http://127.0.0.1:4317', allowSyntheticWrites: true },
      businessId: '<synthetic business UUID>',
      branches: { a: '<active branch A UUID>', b: '<active branch B UUID>' },
      users: {
        owner: { email: '<synthetic owner>', password: '<private password>' },
        supervisor: { email: '<synthetic supervisor>', password: '<private password>' },
        employee: { email: '<synthetic employee>', password: '<private password>' }
      },
      foreignScope: { businessId: '<optional second synthetic business UUID>', branchId: '<its active branch UUID>', productId: '<its active product UUID>' },
      inactiveUser: { email: '<optional inactive-license account>', password: '<private password>', businessId: '<separate synthetic business UUID>', branchId: '<its branch UUID>' },
      excludedConfiguredModule: '<optional real module omitted from business config>',
      excludedLicensedModule: '<optional real configured module omitted from license>',
      features: { receivables: false, delivery: false }
    },
    preconditions: {
      file: 'Regular JSON file outside the repository; POSIX mode 0600 (no group/other permissions).',
      roles: 'owner=admin (not platform admin), supervisor=supervisor, employee=employee; all active in businessId.',
      membership: 'Owner can see A+B. Supervisor has can_view/can_operate only A. Employee has can_view/can_operate only B.',
      license: 'Active, unexpired license for Mattsystem; device_limit null or >=3. Both configured and licensed modules contain requiredModules.',
      database: 'Isolated database, active synthetic business, no open cash session in A or B, maintenance disabled.',
      supervisorPermissions: SUPERVISOR_PERMISSIONS,
      employeePermissions: EMPLOYEE_PERMISSIONS,
      forbiddenPermissions: 'Neither staff account has sales.price_override/sales.discount/products.manage/branches.manage; employee also lacks purchases.*,reports.*,cash.manage/open/close,sales.cancel.',
      optionalReceivables: 'features.receivables=true requires the branch-aware receivables migration, active contracted addon, supervisor receivables.view/manage and employee receivables.view without manage.',
      optionalDelivery: 'features.delivery=true requires configured/licensed delivery; owner creates the order, employee has no delivery.manage permission.',
      requiredModules: REQUIRED_MODULES
    },
    checks: ['login/logout and active license', 'role and module permissions', 'two-branch read/write isolation', 'product and branch stock', 'purchase, cash sale, sale cancellation', 'cash open/movement/close', 'report deltas and owner consolidation', 'optional delivery creation, idempotency and status changes', 'optional receivable payments/reversal and cross-branch isolation', 'optional foreign-business and inactive-license scopes'],
    mutations: 'Only synthetic records in the explicitly identified business: one product, stock entries, one purchase, two sales, two cash sessions and movements; one sale cancellation. Optional receivables create one customer, two debts, two payments, a reversal and two additional cash sessions. No cleanup/deletion.',
    noAutomaticRetries: true
  };
}

function loadFixture() {
  assert(process.env.BASE_URL, 'BASE_URL is required.');
  const base = new URL(process.env.BASE_URL);
  assert(!base.username && !base.password && base.pathname === '/' && !base.search && !base.hash, 'BASE_URL must be an origin without credentials, path or query.');
  assert(base.protocol === 'https:' || (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)), 'HTTP is permitted only for a loopback QA server.');
  assert(process.env.QA_FIXTURES_FILE, 'QA_FIXTURES_FILE is required.');
  const fixturePath = fs.realpathSync(process.env.QA_FIXTURES_FILE);
  assert(!insideRepo(fixturePath), 'Credential fixture must remain outside the repository.');
  const stat = fs.statSync(fixturePath);
  assert(stat.isFile(), 'Credential fixture must be a regular file.');
  if (process.platform !== 'win32') assert.equal(stat.mode & 0o077, 0, 'Credential fixture must have no group/other permissions (chmod 600).');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  assert.equal(fixture.safety?.environment, 'isolated-test', 'Fixture must explicitly identify an isolated test environment.');
  assert.equal(fixture.safety?.targetOrigin, base.origin, 'BASE_URL differs from the approved isolated fixture origin.');
  assert.equal(fixture.safety?.allowSyntheticWrites, true, 'Fixture must explicitly permit synthetic writes.');
  for (const id of [fixture.businessId, fixture.branches?.a, fixture.branches?.b]) assert(UUID.test(id || ''), 'Business and branch fixtures require UUIDs.');
  assert.notEqual(fixture.branches.a, fixture.branches.b, 'Two distinct branches are required.');
  for (const role of ['owner', 'supervisor', 'employee']) {
    const user = fixture.users?.[role];
    assert(typeof user?.email === 'string' && user.email.includes('@') && typeof user.password === 'string' && user.password.length > 0, `Missing private credentials for ${role}.`);
  }
  if (fixture.foreignScope) {
    for (const field of ['businessId', 'branchId', 'productId']) assert(UUID.test(fixture.foreignScope[field] || ''), `foreignScope.${field} must be a UUID.`);
    assert.notEqual(fixture.foreignScope.businessId, fixture.businessId, 'foreignScope must refer to a different synthetic business.');
  }
  if (fixture.inactiveUser) {
    for (const field of ['businessId', 'branchId']) assert(UUID.test(fixture.inactiveUser[field] || ''), `inactiveUser.${field} must be a UUID.`);
    assert(fixture.inactiveUser.email && fixture.inactiveUser.password, 'inactiveUser requires private credentials.');
    assert.notEqual(fixture.inactiveUser.businessId, fixture.businessId, 'The inactive license must belong to a separate synthetic business.');
  }
  return { fixture, base };
}

function cookieLines(headers) {
  if (typeof headers.getSetCookie === 'function') return headers.getSetCookie();
  return (headers.get('set-cookie') || '').split(/,(?=\s*[^;,=\s]+=[^;,]*)/).filter(Boolean);
}

class Client {
  constructor(role, base, records) { this.role = role; this.base = base; this.records = records; this.cookies = new Map(); }

  async request(method, endpoint, options = {}) {
    const url = new URL(endpoint, this.base);
    assert.equal(url.origin, this.base.origin, 'A test request attempted to leave the isolated origin.');
    for (const [key, value] of Object.entries(options.query || {})) if (value !== undefined && value !== null) url.searchParams.set(key, String(value));
    const headers = { accept: 'application/json', origin: this.base.origin, referer: this.base.origin + '/app.bundle.html', 'user-agent': 'MATTSYSTEM-isolated-QA/1.0', ...options.headers };
    if (this.cookies.size) headers.cookie = Array.from(this.cookies, ([key, value]) => `${key}=${value}`).join('; ');
    if (options.body !== undefined) headers['content-type'] = 'application/json';
    const started = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(url, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body), redirect: 'manual', signal: controller.signal });
      for (const line of cookieLines(response.headers)) {
        const pair = line.split(';', 1)[0];
        const equals = pair.indexOf('=');
        if (equals < 1) continue;
        const name = pair.slice(0, equals).trim();
        const value = pair.slice(equals + 1);
        if (!value || /;\s*max-age=0(?:;|$)/i.test(line)) this.cookies.delete(name);
        else this.cookies.set(name, value);
      }
      const raw = await response.text();
      let data;
      try { data = raw ? JSON.parse(raw) : null; } catch (_) { data = null; }
      const record = { role: this.role, method, endpoint: url.pathname, module: options.query?.module || options.body?.module || undefined, status: response.status, milliseconds: Date.now() - started };
      if (typeof data?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(data.code)) record.code = data.code;
      this.records.push(record);
      return { status: response.status, data, record };
    } catch (error) {
      this.records.push({ role: this.role, method, endpoint: url.pathname, status: 'transport-error', milliseconds: Date.now() - started });
      throw new Error(`${this.role} ${method} ${url.pathname}: transport failed (${error.name}); no automatic retry. A write may already be committed.`);
    } finally { clearTimeout(timeout); }
  }
}

function number(value, label) {
  const result = Number(value);
  assert(Number.isFinite(result), `${label} is not numeric.`);
  return result;
}

function equalMoney(actual, expected, label) {
  assert(Math.abs(number(actual, label) - expected) < 0.005, `${label}: expected ${expected}, received ${actual}.`);
}

async function run(fixture, base) {
  const requests = [], passed = [], clients = [], created = {};
  const runId = 'QA-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const a = fixture.branches.a, b = fixture.branches.b;
  const client = role => { const value = new Client(role, base, requests); clients.push(value); return value; };
  const anonymous = client('anonymous'), owner = client('owner'), supervisor = client('supervisor'), employee = client('employee');
  const roles = { owner, supervisor, employee };
  const record = label => { passed.push(label); process.stdout.write(`PASS ${label}\n`); };
  const expect = async (who, method, endpoint, status, label, options = {}) => {
    const result = await who.request(method, endpoint, options);
    assert.equal(result.status, status, `${label}: expected HTTP ${status}, received ${result.status}${result.data?.code ? ' (' + result.data.code + ')' : ''}.`);
    assert(result.data && typeof result.data === 'object', `${label}: expected JSON response.`);
    record(label);
    return result.data;
  };
  const get = (who, module, branchId, label, status = 200, extra = {}) => expect(who, 'GET', ERP, status, label, { ...extra, query: { module, branchId, ...extra.query } });
  const post = (who, module, branchId, payload, label, status = 201, extra = {}) => expect(who, 'POST', ERP, status, label, { ...extra, body: { module, branchId, ...payload } });
  const patch = (who, module, branchId, payload, label, status = 200) => expect(who, 'PATCH', ERP, status, label, { body: { module, branchId, ...payload } });
  const stock = async (who, branchId, quantity, label) => {
    const data = await get(who, 'inventory', branchId, label + ' read');
    const product = data.products?.find(row => row.id === created.productId);
    assert(product, label + ': synthetic product is missing.');
    equalMoney(product.stock, quantity, label);
    for (const movement of data.movements || []) assert.equal(movement.branch_id, branchId, label + ': foreign-branch inventory movement leaked.');
    record(label);
  };
  const reports = async (branchId, label) => {
    const data = await get(owner, 'reports', branchId, label);
    assert(Array.isArray(data.months) && data.months.length === 12, label + ': expected 12 monthly totals.');
    return Object.fromEntries(REPORT_FIELDS.map(field => [field, data.months.reduce((sum, row) => sum + number(row[field], field), 0)]));
  };
  const reportDelta = (current, baseline, delta, label) => {
    for (const field of REPORT_FIELDS) equalMoney(current[field] - baseline[field], delta[field], `${label} ${field}`);
    record(label);
  };
  const cashScope = async (who, branchId, sessionId, label) => {
    const data = await get(who, 'cash', branchId, label);
    assert(data.sessions?.some(row => row.id === sessionId), label + ': session not visible.');
    for (const row of [...data.sessions, ...data.movements]) assert.equal(row.branch_id, branchId, label + ': foreign-branch cash row leaked.');
    return data;
  };

  let failure;
  try {
    await expect(anonymous, 'GET', '/api/auth/me', 401, 'anonymous cannot read authenticated identity');
    for (const [role, who] of Object.entries(roles)) {
      const credentials = fixture.users[role];
      await expect(who, 'POST', '/api/auth/login', 200, role + ' login', { body: { email: credentials.email, password: credentials.password } });
      const { authenticated, user } = await expect(who, 'GET', '/api/auth/me', 200, role + ' session');
      assert.equal(authenticated, true);
      assert.equal(user.businessId, fixture.businessId, role + ': fixture account is outside the intended synthetic business.');
      assert.equal(user.isPlatformAdmin, false, role + ': platform administrator credentials are forbidden.');
      assert.equal(user.role, role === 'owner' ? 'admin' : role);
      assert.equal(user.active, true);
      assert.equal(user.license?.valid, true, role + ': active license required.');
      for (const module of [...REQUIRED_MODULES,...(fixture.features?.delivery ? ['delivery'] : [])]) {
        assert(user.businessConfig?.configuredModules?.includes(module), `${role}: ${module} missing from business config.`);
        assert(user.license.modules?.includes(module), `${role}: ${module} missing from license.`);
      }
      if (role !== 'owner') {
        for (const permission of role === 'supervisor' ? SUPERVISOR_PERMISSIONS : EMPLOYEE_PERMISSIONS) assert.equal(user.permissions?.[permission], true, `${role}: fixture missing ${permission}.`);
        for (const permission of ['sales.price_override', 'sales.discount', 'products.manage', 'branches.manage', ...(role === 'employee' ? ['purchases.view', 'purchases.create', 'reports.view', 'reports.export', 'cash.manage', 'cash.open', 'cash.close', 'sales.cancel'] : [])]) assert.notEqual(user.permissions?.[permission], true, `${role}: forbidden fixture permission ${permission}.`);
        if (fixture.features?.receivables) {
          assert.equal(user.permissions?.['receivables.view'], true, role + ': receivables fixture needs read permission.');
          assert.equal(user.permissions?.['receivables.manage'] === true, role === 'supervisor', role + ': incorrect receivables write fixture.');
        }
      }
      record(role + ' identity, license, modules and permission fixture');
      await expect(who, 'GET', '/api/admin/businesses', 403, role + ' cannot access platform businesses');
    }

    const ownerBranches = await get(owner, 'branches', undefined, 'owner branch listing');
    assert.deepEqual(ownerBranches.branches.filter(row => row.active).map(row => row.id).sort(), [a, b].sort(), 'Fixture business must have exactly two active branches.');
    for (const [who, allowed] of [[supervisor, a], [employee, b]]) {
      const data = await get(who, 'branches', undefined, who.role + ' branch listing');
      assert.deepEqual(data.branches.map(row => row.id), [allowed], who.role + ': branch membership leaked.');
    }
    record('branch listings are isolated');
    for (const module of ['products', 'sales', 'inventory', 'purchases', 'cash', 'reports']) {
      await get(supervisor, module, b, 'supervisor denied branch B ' + module, 403);
      await get(employee, module, a, 'employee denied branch A ' + module, 403);
    }
    for (const who of [supervisor, employee]) await get(who, 'reports', 'all', who.role + ' denied all-branch reports', 403);
    await get(employee, 'purchases', b, 'employee denied own-branch purchases', 403);
    await get(employee, 'reports', b, 'employee denied own-branch reports', 403);
    await post(supervisor, 'products', a, { name: runId + '-DENIED', salePrice: 10000, costPrice: 4000 }, 'supervisor cannot create catalog product', 403);
    await post(employee, 'cash', b, { action: 'open', openingAmount: 0 }, 'employee cannot open cash', 403);
    for (const who of [supervisor, employee]) await post(who, 'branches', who === supervisor ? a : b, { name: runId + '-DENIED', code: runId.slice(-8) }, who.role + ' cannot create branch', 403);
    for (const [field, code] of [['excludedConfiguredModule', 'MODULE_NOT_INCLUDED'], ['excludedLicensedModule', 'MODULE_NOT_LICENSED']]) {
      if (!fixture[field]) continue;
      const data = await get(owner, fixture[field], a, field + ' is denied', 403);
      assert.equal(data.code, code, field + ': incorrect denial code.');
    }

    const baseline = { a: await reports(a, 'baseline branch A report'), b: await reports(b, 'baseline branch B report'), all: await reports('all', 'baseline consolidated report') };
    for (const branchId of [a, b]) {
      const data = await get(owner, 'cash', branchId, 'cash fixture preflight ' + (branchId === a ? 'A' : 'B'));
      assert(!data.sessions?.some(row => row.status === 'open'), 'Fixture has an existing open cash session; use a fresh synthetic business.');
    }
    const product = await post(owner, 'products', a, { name: runId, sku: runId, category: 'QA synthetic', unit: 'unidad', salePrice: 10000, costPrice: 4000, minStock: 0 }, 'owner creates synthetic product');
    assert(UUID.test(product.product?.id || ''), 'Product create response is missing UUID.');
    created.productId = product.product.id;
    await stock(owner, a, 0, 'initial stock A');
    await stock(owner, b, 0, 'initial stock B');
    const inventoryEntry = { productId: created.productId, movementType: 'entry', quantity: 10, unitCost: 4000, reference: runId, notes: 'Isolated QA fixture' };
    await post(supervisor, 'inventory', b, inventoryEntry, 'supervisor cannot write stock to B', 403);
    await post(supervisor, 'inventory', b, inventoryEntry, 'body branch cannot be bypassed by allowed query branch', 403, { query: { branchId: a } });
    await post(employee, 'inventory', b, inventoryEntry, 'employee cannot write own-branch stock', 403);
    await post(supervisor, 'inventory', a, inventoryEntry, 'supervisor adds stock A');
    await post(owner, 'inventory', b, { ...inventoryEntry, quantity: 20 }, 'owner adds stock B');
    await stock(supervisor, a, 10, 'stock A isolated');
    await stock(employee, b, 20, 'stock B isolated');

    const cashA = await post(supervisor, 'cash', a, { action: 'open', openingAmount: 100000 }, 'supervisor opens cash A');
    const cashB = await post(owner, 'cash', b, { action: 'open', openingAmount: 200000 }, 'owner opens cash B concurrently');
    assert(UUID.test(cashA.session?.id || '') && UUID.test(cashB.session?.id || ''), 'Cash session UUID missing.');
    created.cashA = cashA.session.id; created.cashB = cashB.session.id;
    await post(supervisor, 'cash', a, { action: 'open', openingAmount: 0 }, 'duplicate cash session blocked per branch', 409);
    await post(supervisor, 'cash', a, { action: 'close', sessionId: created.cashB, closingAmount: 200000 }, 'foreign-branch cash session ID cannot be closed', 404);
    await post(employee, 'cash', b, { action: 'close', sessionId: created.cashB, closingAmount: 200000 }, 'employee cannot close cash B', 403);

    const purchasePayload = { documentNumber: runId + '-PURCHASE', items: [{ productId: created.productId, description: runId, quantity: 3, unitCost: 4000 }], notes: runId };
    await post(employee, 'purchases', b, purchasePayload, 'employee cannot create purchase', 403);
    const purchase = await post(supervisor, 'purchases', a, purchasePayload, 'supervisor purchases stock A');
    assert(UUID.test(purchase.purchaseId || '')); created.purchaseId = purchase.purchaseId;
    equalMoney(purchase.total, 12000, 'purchase total');
    await stock(supervisor, a, 13, 'purchase increases only stock A');
    await stock(employee, b, 20, 'purchase leaves stock B unchanged');
    const salePayload = quantity => ({ items: [{ productId: created.productId, description: runId, quantity, unitPrice: 10000 }], discount: 0, paymentMethod: 'Efectivo', notes: runId });
    await post(employee, 'sales', b, { ...salePayload(1), items: [{ productId: created.productId, description: runId, quantity: 1, unitPrice: 1 }] }, 'employee cannot override catalog price', 403);
    await post(employee, 'sales', b, { ...salePayload(1), discount: 100 }, 'employee cannot apply discount', 403);
    await post(employee, 'sales', b, salePayload(1000), 'insufficient stock blocks sale', 409);
    const saleA = await post(supervisor, 'sales', a, salePayload(2), 'supervisor sells two units A');
    const saleB = await post(employee, 'sales', b, salePayload(3), 'employee sells three units B');
    assert(UUID.test(saleA.saleId || '') && UUID.test(saleB.saleId || ''));
    created.saleA = saleA.saleId; created.saleB = saleB.saleId;
    equalMoney(saleA.total, 20000, 'sale A total'); equalMoney(saleB.total, 30000, 'sale B total');
    await stock(supervisor, a, 11, 'sale decrements stock A');
    await stock(employee, b, 17, 'sale decrements stock B');
    for (const [who, branchId, expectedId, hiddenId] of [[supervisor, a, created.saleA, created.saleB], [employee, b, created.saleB, created.saleA]]) {
      const data = await get(who, 'sales', branchId, who.role + ' sale list');
      assert(data.sales?.some(row => row.id === expectedId), 'Own-branch sale is absent.');
      assert(!data.sales.some(row => row.id === hiddenId), 'Sale from another branch is visible.');
      for (const row of data.sales) assert.equal(row.branch_id, branchId, 'Sale list leaks another branch.');
    }
    const purchasesA = await get(supervisor, 'purchases', a, 'purchase list A');
    assert(purchasesA.purchases?.some(row => row.id === created.purchaseId));
    const purchasesB = await get(owner, 'purchases', b, 'purchase list B');
    assert(!purchasesB.purchases?.some(row => row.id === created.purchaseId));
    record('sale and purchase lists preserve branch boundaries');

    const movementA = await post(supervisor, 'cash', a, { action: 'movement', movementType: 'expense', category: 'QA expense', description: runId, amount: 2500, paymentMethod: 'Efectivo', reference: runId }, 'cash expense A');
    const movementB = await post(owner, 'cash', b, { action: 'movement', movementType: 'income', category: 'QA other income', description: runId, amount: 1500, paymentMethod: 'Efectivo', reference: runId }, 'cash other income B');
    assert.equal(movementA.movement?.branch_id, a); assert.equal(movementB.movement?.branch_id, b);
    const cashRowsA = await cashScope(supervisor, a, created.cashA, 'cash scope A');
    const cashRowsB = await cashScope(employee, b, created.cashB, 'cash scope B');
    assert(cashRowsA.movements.some(row => row.reference === saleA.saleNumber && row.movement_type === 'income' && Number(row.amount) === 20000), 'Cash sale A did not reach cash session A.');
    assert(cashRowsB.movements.some(row => row.reference === saleB.saleNumber && row.movement_type === 'income' && Number(row.amount) === 30000), 'Cash sale B did not reach cash session B.');
    record('sales reach the correct open cash sessions');
    reportDelta(await reports(a, 'updated branch A report'), baseline.a, { sales: 20000, cost_of_goods: 8000, expenses: 2500, other_income: 0, net_profit: 9500 }, 'report A reconciles sales, costs and expense');
    reportDelta(await reports(b, 'updated branch B report'), baseline.b, { sales: 30000, cost_of_goods: 12000, expenses: 0, other_income: 1500, net_profit: 19500 }, 'report B reconciles sales, costs and other income');
    reportDelta(await reports('all', 'updated consolidated report'), baseline.all, { sales: 50000, cost_of_goods: 20000, expenses: 2500, other_income: 1500, net_profit: 29000 }, 'owner consolidated report reconciles both branches');

    await patch(supervisor, 'purchases', a, { id: created.purchaseId, action: 'cancel' }, 'used purchase cannot be cancelled', 409);
    await patch(employee, 'sales', b, { id: created.saleB, action: 'cancel' }, 'employee cannot cancel sale', 403);
    await patch(supervisor, 'sales', a, { id: created.saleB, action: 'cancel' }, 'foreign-branch sale ID cannot be cancelled', 404);
    await patch(supervisor, 'sales', a, { id: created.saleA, action: 'cancel' }, 'supervisor cancels own-branch sale');
    await patch(supervisor, 'sales', a, { id: created.saleA, action: 'cancel' }, 'repeated sale cancellation blocked', 404);
    await stock(supervisor, a, 13, 'sale cancellation restores stock A once');
    await stock(employee, b, 17, 'sale cancellation leaves stock B unchanged');
    const refunded = await cashScope(supervisor, a, created.cashA, 'cash after sale cancellation A');
    assert.equal(refunded.movements.filter(row => row.reference === saleA.saleNumber && row.movement_type === 'expense' && Number(row.amount) === 20000).length, 1, 'Cancellation must create exactly one cash refund.');
    record('sale cancellation creates exactly one refund');
    reportDelta(await reports(a, 'report A after sale cancellation'), baseline.a, { sales: 0, cost_of_goods: 0, expenses: 2500, other_income: 0, net_profit: -2500 }, 'cancelled sale excluded from report A');
    const closedA = await post(supervisor, 'cash', a, { action: 'close', sessionId: created.cashA, closingAmount: 97500 }, 'supervisor closes cash A', 200);
    const closedB = await post(owner, 'cash', b, { action: 'close', sessionId: created.cashB, closingAmount: 231500 }, 'owner closes cash B', 200);
    for (const [data, expected, label] of [[closedA, 97500, 'A'], [closedB, 231500, 'B']]) {
      assert.equal(data.session?.status, 'closed'); equalMoney(data.session.expected_amount, expected, 'cash expected ' + label); equalMoney(data.session.difference, 0, 'cash difference ' + label);
    }
    record('both cash sessions close with zero difference');

    if (fixture.features?.delivery) {
      const orderInput = {recipientName:'Synthetic QA customer',address:'Synthetic QA address',phone:'',items:[{productId:created.productId,description:runId,quantity:2,unitPrice:10000}],deliveryFee:0,discount:0,paymentMethod:'Efectivo',idempotencyKey:runId+'-delivery',notes:runId};
      await post(employee,'delivery',b,orderInput,'employee cannot create delivery without permission',403);
      const saved = await post(owner,'delivery',a,orderInput,'owner creates delivery with items and event');
      created.deliveryId = saved.order.id; assert.equal(saved.order.branch_id,a); assert.equal(saved.order.status,'pending');
      equalMoney(saved.order.total,20000,'delivery total');
      const repeated = await post(owner,'delivery',a,orderInput,'delivery idempotency preserves the original order',200);
      assert.equal(repeated.duplicate,true); assert.equal(repeated.order.id,created.deliveryId);
      const ordersA = await get(owner,'delivery',a,'delivery list A');
      const order = ordersA.orders.find(row=>row.id===created.deliveryId);
      assert.equal(order?.items?.length,1,'Delivery must have its item exactly once.');
      assert.equal(ordersA.events.filter(row=>row.order_id===created.deliveryId&&row.event_type==='created').length,1,'Delivery creation event must exist exactly once.');
      const ordersB = await get(owner,'delivery',b,'delivery list B');
      assert(!ordersB.orders.some(row=>row.id===created.deliveryId)); assert(!ordersB.events.some(row=>row.order_id===created.deliveryId));
      await patch(owner,'delivery',b,{id:created.deliveryId,action:'status',status:'confirmed'},'delivery status cannot be changed through another branch',404);
      await patch(owner,'delivery',a,{id:created.deliveryId,action:'status',status:'delivered'},'delivery cannot skip required states',409);
      const confirmed = await patch(owner,'delivery',a,{id:created.deliveryId,action:'status',status:'confirmed'},'delivery confirmed with audit event');
      assert.equal(confirmed.order.status,'confirmed');
      await stock(owner,a,13,'pending delivery preserves stock until an explicit sale');
      record('delivery items, events, idempotency and branch scope are correct');
    }

    if (fixture.features?.receivables) {
      const endpoint = '/api/business/receivables';
      const debtRead = (who, branchId, label, status = 200) => expect(who, 'GET', endpoint, status, label, { query: { branchId } });
      const debtWrite = (who, method, branchId, body, status, label) => expect(who, method, endpoint, status, label, { body: { ...body, branchId } });
      await debtRead(supervisor, b, 'receivables supervisor denied branch B', 403);
      await debtRead(employee, a, 'receivables employee denied branch A', 403);
      await debtRead(owner, 'all', 'receivables requires one branch', 403);
      const fallback = await debtRead(supervisor, undefined, 'receivables legacy request uses accessible branch');
      assert.equal(fallback.activeBranchId, a);
      const receiptCashA = await post(supervisor, 'cash', a, { action: 'open', openingAmount: 0 }, 'open receipt cash A');
      const receiptCashB = await post(owner, 'cash', b, { action: 'open', openingAmount: 0 }, 'open receipt cash B');
      created.receiptCashA = receiptCashA.session.id; created.receiptCashB = receiptCashB.session.id;
      const customer = await debtWrite(owner, 'POST', a, { action: 'customer', name: runId, lastName: 'Synthetic receivable', notes: 'Isolated QA' }, 201, 'create synthetic receivable customer');
      created.customerId = customer.customer.id;
      const makeDebt = (amount, suffix) => ({ action: 'debt', customerId: created.customerId, description: runId + '-' + suffix, amount, dueDate: null, idempotencyKey: runId + '-debt-' + suffix });
      const debtA = await debtWrite(supervisor, 'POST', a, makeDebt(10000, 'A'), 201, 'create debt A');
      const debtB = await debtWrite(owner, 'POST', b, makeDebt(20000, 'B'), 201, 'create debt B');
      created.debtA = debtA.debt.id; created.debtB = debtB.debt.id;
      assert.equal(debtA.debt.branch_id, a); assert.equal(debtB.debt.branch_id, b);
      const paymentA = { action: 'payment', debtId: created.debtA, amount: 3000, paymentMethod: 'Efectivo', idempotencyKey: runId + '-payment-A' };
      const paymentB = { action: 'payment', debtId: created.debtB, amount: 5000, paymentMethod: 'Efectivo', idempotencyKey: runId + '-payment-B' };
      await debtWrite(employee, 'POST', b, paymentB, 403, 'employee cannot record receivable payment');
      await debtWrite(supervisor, 'POST', a, { ...paymentA, debtId: created.debtB }, 404, 'foreign-branch debt ID cannot receive payment');
      const paidA = await debtWrite(supervisor, 'POST', a, paymentA, 201, 'record payment A');
      const paidB = await debtWrite(owner, 'POST', b, paymentB, 201, 'record payment B');
      created.paymentA = paidA.payment.id; created.paymentB = paidB.payment.id;
      assert.equal(paidA.payment.branch_id, a); assert.equal(paidB.payment.branch_id, b);
      const repeated = await debtWrite(supervisor, 'POST', a, paymentA, 200, 'repeated payment returns original record');
      assert.equal(repeated.duplicate, true); assert.equal(repeated.payment.id, created.paymentA);
      await debtWrite(supervisor, 'POST', a, { ...paymentA, amount: 8000, idempotencyKey: runId + '-overpayment' }, 409, 'overpayment rejected');
      await debtWrite(supervisor, 'PATCH', a, { action: 'debt_cancel', id: created.debtA, reason: runId }, 409, 'debt with active payment cannot be cancelled');
      for (const [who, branchId, debtId, hiddenId] of [[supervisor, a, created.debtA, created.debtB], [employee, b, created.debtB, created.debtA]]) {
        const data = await debtRead(who, branchId, 'receivable list ' + who.role);
        assert(data.debts.some(row => row.id === debtId));
        assert(!data.debts.some(row => row.id === hiddenId));
        for (const row of [...data.debts, ...data.payments]) assert.equal(row.branch_id, branchId, 'Receivable row leaked from another branch.');
        assert(!data.audit.some(row => row.debt_id === hiddenId), 'Receivable audit leaked from another branch.');
      }
      const receiptRowsA = await cashScope(supervisor, a, created.receiptCashA, 'receipt cash A scope');
      const receiptRowsB = await cashScope(employee, b, created.receiptCashB, 'receipt cash B scope');
      assert.equal(receiptRowsA.movements.filter(row => row.receivable_payment_id === created.paymentA && row.receivable_action === 'payment').length, 1, 'Payment A must create exactly one branch A cash entry.');
      assert.equal(receiptRowsB.movements.filter(row => row.receivable_payment_id === created.paymentB && row.receivable_action === 'payment').length, 1, 'Payment B must create exactly one branch B cash entry.');
      assert(!receiptRowsB.movements.some(row => row.receivable_payment_id === created.paymentA), 'Payment A reached branch B cash.');
      await debtWrite(owner, 'PATCH', b, { action: 'reverse_payment', paymentId: created.paymentA, reason: runId }, 409, 'payment cannot be reversed through another branch');
      const reversal = await debtWrite(supervisor, 'PATCH', a, { action: 'reverse_payment', paymentId: created.paymentA, reason: runId }, 200, 'reverse payment A');
      assert.equal(reversal.payment.branch_id, a); assert.equal(reversal.payment.status, 'reversed');
      await debtWrite(supervisor, 'PATCH', a, { action: 'reverse_payment', paymentId: created.paymentA, reason: runId }, 409, 'repeated reversal is rejected');
      const reversedA = await cashScope(supervisor, a, created.receiptCashA, 'receipt cash after reversal A');
      assert.equal(reversedA.movements.filter(row => row.receivable_payment_id === created.paymentA && row.receivable_action === 'reversal').length, 1, 'One reversal cash entry is required.');
      const updatedA = await debtRead(supervisor, a, 'debt balance after reversal A');
      equalMoney(updatedA.debts.find(row => row.id === created.debtA)?.balance, 10000, 'reversed debt balance');
      const receiptClosedA = await post(supervisor, 'cash', a, { action: 'close', sessionId: created.receiptCashA, closingAmount: 0 }, 'close receipt cash A', 200);
      const receiptClosedB = await post(owner, 'cash', b, { action: 'close', sessionId: created.receiptCashB, closingAmount: 5000 }, 'close receipt cash B', 200);
      equalMoney(receiptClosedA.session.difference, 0, 'receipt cash A difference');
      equalMoney(receiptClosedB.session.difference, 0, 'receipt cash B difference');
      record('receivable payment, idempotency and reversal preserve branch cash and balances');
    }

    if (fixture.foreignScope) {
      const foreign = fixture.foreignScope;
      const data = await get(owner, 'products', a, 'business header cannot replace authenticated tenant', 200, { headers: { 'x-business-id': foreign.businessId } });
      assert(data.products?.some(row => row.id === created.productId));
      assert(!data.products.some(row => row.id === foreign.productId), 'Foreign product leaked through tenant header.');
      await get(owner, 'sales', foreign.branchId, 'foreign-business branch denied', 403);
      await post(owner, 'sales', a, { ...salePayload(1), items: [{ productId: foreign.productId, description: runId, quantity: 1, unitPrice: 10000 }] }, 'foreign-business product denied in sale', 400);
      record('foreign-business scope remains isolated');
    }
    if (fixture.inactiveUser) {
      const who = client('inactive-license'), credentials = fixture.inactiveUser;
      const data = await expect(who, 'POST', '/api/auth/login', 200, 'inactive-license account can authenticate', { body: { email: credentials.email, password: credentials.password } });
      assert.equal(data.user?.businessId, credentials.businessId); assert.equal(data.user?.isPlatformAdmin, false); assert.equal(data.user?.license?.valid, false);
      const denied = await get(who, 'products', credentials.branchId, 'inactive license blocks ERP', 403);
      assert.equal(denied.code, 'LICENSE_INACTIVE'); record('inactive license boundary enforced');
    }
  } catch (error) {
    failure = error;
  } finally {
    for (const who of clients.filter(value => value.role !== 'anonymous' && value.cookies.size)) {
      try {
        await expect(who, 'POST', '/api/auth/logout', 200, who.role + ' logout');
        await expect(who, 'GET', '/api/auth/me', 401, who.role + ' session removed after logout');
      } catch (error) { if (!failure) failure = error; }
    }
  }
  // IDs are exclusively the synthetic records created by this run; no account
  // emails, passwords, response bodies or session cookies are included.
  const summary = { runId, origin: base.origin, result: failure ? 'failed' : 'passed', passedChecks: passed.length, requestCount: requests.length, syntheticRecords: created, lastRequests: requests.slice(-10) };
  if (failure) summary.failure = String(failure.message || failure).replace(/[\r\n]+/g, ' ');
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (failure) process.exitCode = 1;
  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  assert(args.every(value => ['--plan', '--validate', '--run'].includes(value)) && args.length <= 1, 'Use one of --plan, --validate or --run.');
  if (!args.length || args[0] === '--plan') { process.stdout.write(JSON.stringify(fixtureRequirements(), null, 2) + '\n'); return; }
  const { fixture, base } = loadFixture();
  if (args[0] === '--validate') { process.stdout.write('Fixture schema and private-file safeguards are valid. No HTTP requests were sent.\n'); return; }
  await run(fixture, base);
}

if (require.main === module) main().catch(error => { process.stderr.write(String(error.message || error) + '\n'); process.exitCode = 1; });
module.exports = { fixtureRequirements, loadFixture, cookieLines, Client, run };
