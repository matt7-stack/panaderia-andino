'use strict';
// Regression tests execute the real route bodies in Node/VM.
// SQL is simulated locally; no credentials, database, or deployment are contacted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');
const sourcePath = process.argv[2] || path.join(__dirname, '../api/[...path].js');
const source = fs.readFileSync(sourcePath, 'utf8');
const INITIAL_VERSION = '2026-12-03T18:00:00.000Z';
const NEXT_VERSION = '2026-12-03T18:00:01.000Z';
const BUSINESS_ID = '10000000-0000-4000-8000-000000000001';
const USER_ID = '20000000-0000-4000-8000-000000000001';
const BRANCH_ID = '30000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '40000000-0000-4000-8000-000000000001';
const tests = [];
function test(name, run) { tests.push({name, run}); }
function section(start, end, offset = 0) {
  const begin = source.indexOf(start, offset);
  assert.ok(begin >= 0, 'Route start not found: ' + start);
  const finish = source.indexOf(end, begin + start.length);
  assert.ok(finish > begin, 'Route end not found: ' + end);
  return source.slice(begin, finish);
}
function compileRoute(body, globals) {
  const context = vm.createContext({
    Buffer, Date, console, process: {env: {}},
    send: (res, status, payload, headers = {}) => {
      Object.assign(res, {status, payload: copy(payload), headers});
      return res;
    },
    body: req => req.body,
    ...globals
  });
  return new vm.Script('(async function(req,res) {\n' + body + '\n})', {
    filename: sourcePath
  }).runInContext(context);
}
function sqlText(strings) {
  return strings.map((part, index) => part + (index < strings.length - 1 ? '$' + (index + 1) : '')).join('');
}
function copy(value) { return value === undefined ? undefined : JSON.parse(JSON.stringify(value)); }
function micros(value) {
  if (Object.prototype.toString.call(value) === '[object Date]') return BigInt(value.valueOf()) * 1000n;
  const fraction = String(value).match(/[T ]\d{2}:\d{2}:\d{2}\.(\d+)/)?.[1] || '';
  return BigInt(Date.parse(value)) * 1000n + BigInt(fraction.padEnd(6, '0').slice(3, 6) || '0');
}
function sameVersion(actual, expected) {
  if (actual === null || expected === null) return actual === expected;
  return micros(actual) === micros(expected);
}
function parsedVersion(sql, value) {
  // Match the actual Neon parser behavior: timestamptz becomes Date, text stays exact.
  return /updated_at::text AS updated_at/.test(sql) ? value : new Date(value);
}
const employeeBody = section(
  "    if (path === '/api/business/employee-data') {",
  "    if (path === '/api/data' && req.method === 'GET'"
);
function employeeHarness(options = {}) {
  const state = {
    data: copy(options.data === undefined ? {invoices: [], preferences: {currency: 'PYG'}} : options.data),
    version: options.version === undefined ? INITIAL_VERSION : options.version,
    writes: 0, audits: 0, stateReads: 0, casParameters: []
  };
  let releaseReads;
  const readBarrier = new Promise(resolve => { releaseReads = resolve; });
  const sql = async (strings, ...values) => {
    const text = sqlText(strings);
    if (text.includes('SELECT bc.modules AS configured_modules')) {
      return [{configured_modules: ['sales'], licensed_modules: ['sales']}];
    }
    if (text.startsWith('SELECT st.data,st.updated_at')) {
      return [{data: copy(state.data), updated_at: parsedVersion(text,state.version), business_id: BUSINESS_ID, business_name: 'Test'}];
    }
    if (text.startsWith('SELECT data FROM app_state')) {
      state.stateReads++;
      const snapshot = state.data === null ? [] : [{data: copy(state.data)}];
      if (options.concurrentReads) {
        if (state.stateReads === options.concurrentReads) releaseReads();
        await readBarrier;
      }
      return snapshot;
    }
    if (text.startsWith('INSERT INTO app_state')) {
      const cas = text.match(/WHERE app_state\.updated_at IS NOT DISTINCT FROM \$(\d+)/);
      if (options.beforeWrite && state.writes === 0) options.beforeWrite(state);
      if (cas) state.casParameters.push(values[Number(cas[1]) - 1]);
      if (state.data !== null && cas && !sameVersion(state.version, values[Number(cas[1]) - 1])) return [];
      state.data = JSON.parse(values[0]);
      state.version = options.nextVersion || NEXT_VERSION;
      state.writes++;
      return [{updated_at: parsedVersion(text,state.version)}];
    }
    if (text.startsWith('SELECT updated_at')) {
      return state.data === null ? [] : [{updated_at: parsedVersion(text,state.version)}];
    }
    if (text.startsWith('INSERT INTO app_audit_logs')) {
      state.audits++;
      return [];
    }
    throw new Error('Unexpected employee SQL: ' + text.slice(0,120));
  };
  const handler = compileRoute(employeeBody, {
    path: '/api/business/employee-data',
    authenticated: async () => ({
      id: USER_ID, role: 'employee', is_platform_admin: false,
      business_id: BUSINESS_ID, permissions: {'sales.create': true}
    }),
    db: () => sql
  });
  const request = async (input, method = 'PUT') => {
    const response = {};
    await handler({method, body: input, headers: {}}, response);
    return response;
  };
  return {state, request};
}
test('employee save rejects a missing or invalid version before reading state', async () => {
  for (const input of [
    {data: {invoices: [{id: 'new'}]}},
    {data: {invoices: [{id: 'new'}]}, expectedUpdatedAt: 'invalid'},
    {data: {invoices: [{id: 'new'}]}, expectedUpdatedAt: 123}
  ]) {
    const h = employeeHarness();
    const result = await h.request(input);
    assert.equal(result.status, 428);
    assert.equal(result.payload.code, 'EXPECTED_VERSION_REQUIRED');
    assert.equal(h.state.stateReads, 0);
    assert.equal(h.state.writes, 0);
    assert.equal(h.state.audits, 0);
  }
});
test('employee save with a current version preserves unrelated data and audits once', async () => {
  const h = employeeHarness();
  const result = await h.request({data: {invoices: [{id: 'A'}]}, expectedUpdatedAt: INITIAL_VERSION});
  assert.equal(result.status, 200);
  assert.equal(result.payload.updatedAt, NEXT_VERSION);
  assert.deepEqual(h.state.data.invoices, [{id: 'A'}]);
  assert.deepEqual(h.state.data.preferences, {currency: 'PYG'});
  assert.equal(h.state.audits, 1);
});
test('employee stale save returns the conflict contract and leaves all stored data intact', async () => {
  const h = employeeHarness({data: {invoices: [{id: 'previous'}]}, version: NEXT_VERSION});
  const result = await h.request({data: {invoices: [{id: 'A'}]}, expectedUpdatedAt: INITIAL_VERSION});
  assert.equal(result.status, 409);
  assert.equal(result.payload.code, 'DATA_VERSION_CONFLICT');
  assert.equal(result.payload.serverUpdatedAt, NEXT_VERSION);
  assert.deepEqual(h.state.data.invoices, [{id: 'previous'}]);
  assert.equal(h.state.writes, 0);
  assert.equal(h.state.audits, 0);
});
test('two simultaneous employee saves cannot overwrite the first accepted save', async () => {
  const h = employeeHarness({concurrentReads: 2});
  const results = await Promise.all([
    h.request({data: {invoices: [{id: 'A'}]}, expectedUpdatedAt: INITIAL_VERSION}),
    h.request({data: {invoices: [{id: 'B'}]}, expectedUpdatedAt: INITIAL_VERSION})
  ]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  assert.equal(h.state.data.invoices.length, 1);
  assert.equal(h.state.writes, 1);
  assert.equal(h.state.audits, 1);
  assert.equal(results.find(r => r.status === 409).payload.code, 'DATA_VERSION_CONFLICT');
});
test('an owner update arriving after the employee read is not overwritten', async () => {
  const h = employeeHarness({
    beforeWrite: state => {
      state.data = {invoices: [{id: 'owner-change'}]};
      state.version = NEXT_VERSION;
    }
  });
  const result = await h.request({data: {invoices: [{id: 'employee-change'}]}, expectedUpdatedAt: INITIAL_VERSION});
  assert.equal(result.status, 409);
  assert.deepEqual(h.state.data.invoices, [{id: 'owner-change'}]);
  assert.equal(h.state.writes, 0);
  assert.equal(h.state.audits, 0);
});
test('initial employee state can be created with a null version', async () => {
  const h = employeeHarness({data: null, version: null});
  const result = await h.request({data: {invoices: [{id: 'first'}]}, expectedUpdatedAt: null});
  assert.equal(result.status, 200);
  assert.deepEqual(h.state.data.invoices, [{id: 'first'}]);
});
const MICRO_VERSION = '2026-12-03 18:01:02.123456+00';
const MICRO_NEXT = '2026-12-03 18:01:03.654321+00';
test('employee GET and PUT preserve all six PostgreSQL fractional digits end to end', async () => {
  const h = employeeHarness({version: MICRO_VERSION, nextVersion: MICRO_NEXT});
  const read = await h.request({}, 'GET');
  assert.equal(read.payload.updatedAt, MICRO_VERSION);
  const result = await h.request({data: {invoices: [{id: 'micro'}]}, expectedUpdatedAt: read.payload.updatedAt});
  assert.equal(result.status, 200);
  assert.equal(h.state.casParameters[0], MICRO_VERSION);
  assert.equal(typeof h.state.casParameters[0], 'string');
  assert.equal(result.payload.updatedAt, MICRO_NEXT);
});
test('employee CAS still rejects a version that differs by only one microsecond', async () => {
  const actual = '2026-12-03 18:01:02.123457+00';
  const h = employeeHarness({version: actual});
  const result = await h.request({data: {invoices: [{id: 'micro'}]}, expectedUpdatedAt: MICRO_VERSION});
  assert.equal(result.status, 409);
  assert.equal(result.payload.serverUpdatedAt, actual);
  assert.equal(h.state.casParameters[0], MICRO_VERSION);
  assert.equal(h.state.writes, 0);
});

const dataBody = section("    if (path === '/api/data') {", "    if (path === '/api/business/tools') {");
const toolsBody = section("    if (path === '/api/business/tools') {", "    return send(res,404,{error:'Ruta no encontrada.'});");
function versionRouteHarness(kind) {
  const state = {
    data: {invoices: [], products: [], mattsystemTools: {tasks: [{id: 'task-1', status: 'pending', assignedToUserId: USER_ID}]}},
    version: MICRO_VERSION, casParameters: [], queries: [], writes: 0
  };
  const sql = async (strings, ...values) => {
    const text = sqlText(strings);
    state.queries.push(text);
    if (text.startsWith('SELECT id FROM businesses')) return [{id: BUSINESS_ID}];
    if (text.startsWith('SELECT bc.modules AS configured_modules')) {
      return [{configured_modules: ['products','invoices','sales'], licensed_modules: ['products','invoices','sales']}];
    }
    if (text.startsWith('SELECT st.data,st.updated_at')) {
      return [{data: copy(state.data), updated_at: parsedVersion(text,state.version), business_id: BUSINESS_ID, business_name: 'Test'}];
    }
    if (text.startsWith('SELECT data,updated_at')) {
      return [{data: copy(state.data), updated_at: parsedVersion(text,state.version)}];
    }
    if (text.includes('INSERT INTO app_state')) {
      const cas = text.match(/WHERE app_state\.updated_at IS NOT DISTINCT FROM \$(\d+)/);
      assert.ok(cas, 'Versioned writes require compare-and-set');
      const expected = values[Number(cas[1]) - 1];
      state.casParameters.push(expected);
      if (!sameVersion(state.version, expected)) return [];
      assert.match(text, new RegExp('\\$' + cas[1] + '::timestamptz'));
      state.data = JSON.parse(values[0]);
      state.version = MICRO_NEXT;
      state.writes++;
      return [{updated_at: parsedVersion(text,state.version)}];
    }
    if (text.startsWith('SELECT updated_at')) return [{updated_at: parsedVersion(text,state.version)}];
    throw new Error('Unexpected version-route SQL: ' + text.slice(0,120));
  };
  const handler = compileRoute(kind === 'data' ? dataBody : toolsBody, {
    path: kind === 'data' ? '/api/data' : '/api/business/tools',
    authenticated: async () => ({
      id: USER_ID, name: 'Test', email: 'test@example.invalid', role: 'admin',
      is_platform_admin: kind === 'data', business_id: BUSINESS_ID, permissions: {}
    }),
    db: () => sql, crypto, parseMoney: Number,
    validISODate: value => /^\d{4}-\d{2}-\d{2}$/.test(String(value))
  });
  return {
    state,
    request: async (method, input = {}) => {
      const response = {};
      await handler({method, body: input, headers: {'x-business-id': BUSINESS_ID}}, response);
      return response;
    }
  };
}
test('general data GET and PUT preserve the exact timestamp token and return the next exact token', async () => {
  const h = versionRouteHarness('data');
  const read = await h.request('GET');
  assert.equal(read.payload.updatedAt, MICRO_VERSION);
  const write = await h.request('PUT', {data: {invoices: [{id: 'general'}]}, expectedUpdatedAt: read.payload.updatedAt});
  assert.equal(write.status, 200);
  assert.equal(write.payload.updatedAt, MICRO_NEXT);
  assert.equal(h.state.casParameters[0], MICRO_VERSION);
});
test('tools task updates retain the full server-read timestamp in the compare-and-set parameter', async () => {
  const h = versionRouteHarness('tools');
  const result = await h.request('POST', {operationId: 'audit_task_01', action: 'task_status', taskId: 'task-1', status: 'completed'});
  assert.equal(result.status, 200);
  assert.equal(result.payload.updatedAt, MICRO_NEXT);
  assert.equal(h.state.casParameters[0], MICRO_VERSION);
  assert.equal(h.state.data.mattsystemTools.tasks[0].status, 'completed');
});
test('tools imports preserve microseconds in their separate save branch', async () => {
  const h = versionRouteHarness('tools');
  const result = await h.request('POST', {operationId: 'audit_import_01', action: 'import_rows', target: 'products', rows: [{name: 'Pan', price: 10000}]});
  assert.equal(result.status, 200);
  assert.equal(result.payload.updatedAt, MICRO_NEXT);
  assert.equal(h.state.casParameters[0], MICRO_VERSION);
  assert.equal(h.state.data.products.length, 1);
});

const erpStart = source.indexOf("    if (path === '/api/business/erp') {");
const erpPostStart = source.indexOf("      if (req.method === 'POST') {", erpStart);
const saleBody = section("        if (module === 'sales') {", "        if (module === 'purchases') {", erpPostStart);
function saleHarness(input) {
  const stored = {sales: 0, cash: [], stock: 10};
  const sql = async (strings, ...values) => {
    const text = sqlText(strings);
    if (text.startsWith('INSERT INTO app_branch_inventory')) return [];
    if (text.startsWith('SELECT p.id,p.name,COALESCE(i.stock,0)')) {
      return [{id: PRODUCT_ID, name: 'Pan', stock: stored.stock, cost_price: 100, sale_price: 10000, active: true}];
    }
    if (text.includes('WITH locked_products AS MATERIALIZED')) {
      const cash = text.slice(text.indexOf('), cash AS ('));
      const fields = cash.match(/'Venta '\|\|\$(\d+),\$(\d+),\$(\d+),\$(\d+),\$(\d+)/);
      assert.ok(fields, 'Could not identify the actual cash amount parameter');
      const amount = Number(values[Number(fields[2]) - 1]);
      const payment = String(values[Number(fields[3]) - 1] || '').toLowerCase();
      const guard = cash.match(/AND \$(\d+)::numeric\s*>\s*0/);
      const eligible = ['efectivo','cash'].includes(payment) && (!guard || Number(values[Number(guard[1]) - 1]) > 0);
      if (eligible && amount <= 0) {
        const error = new Error('app_cash_movements.amount CHECK(amount > 0)');
        error.code = '23514';
        throw error;
      }
      if (eligible) stored.cash.push(amount);
      stored.sales++;
      stored.stock -= 1;
      return [{id: 'sale-1', ok: true}];
    }
    throw new Error('Unexpected sale SQL: ' + text.slice(0,120));
  };
  const handler = compileRoute(saleBody, {
    module: 'sales', input, manager: true, permissions: {}, crypto,
    user: {id: USER_ID}, businessId: BUSINESS_ID, branchId: BRANCH_ID, sql
  });
  return {
    stored,
    run: async () => { const result = {}; await handler({}, result); return result; }
  };
}
function saleInput(overrides = {}) {
  return {
    items: [{productId: PRODUCT_ID, description: 'Pan', quantity: 1, unitPrice: 10000}],
    discount: 0, paymentMethod: 'Efectivo', ...overrides
  };
}
test('a 100 percent discount saves the sale and stock without a zero cash entry', async () => {
  const h = saleHarness(saleInput({discount: 10000}));
  const result = await h.run();
  assert.equal(result.status, 201);
  assert.equal(result.payload.total, 0);
  assert.equal(h.stored.sales, 1);
  assert.equal(h.stored.stock, 9);
  assert.deepEqual(h.stored.cash, []);
});
test('a free product does not create a forbidden zero cash entry', async () => {
  const h = saleHarness(saleInput({items: [{productId: PRODUCT_ID, description: 'Pan', quantity: 1, unitPrice: 0}]}));
  assert.equal((await h.run()).status, 201);
  assert.deepEqual(h.stored.cash, []);
});
test('a positive cash sale still records the correct amount once', async () => {
  const h = saleHarness(saleInput({discount: 500}));
  const result = await h.run();
  assert.equal(result.status, 201);
  assert.equal(result.payload.total, 9500);
  assert.deepEqual(h.stored.cash, [9500]);
});
test('a noncash sale does not create a cash movement', async () => {
  const h = saleHarness(saleInput({paymentMethod: 'Tarjeta'}));
  assert.equal((await h.run()).status, 201);
  assert.deepEqual(h.stored.cash, []);
});

test('all interpolated jsonb_build_object arguments have explicit PostgreSQL types', () => {
  const missing = [];
  const pattern = /jsonb?_build_(?:object|array)\(/g;
  for (const match of source.matchAll(pattern)) {
    let depth = 1, quoted = false;
    for (let i = match.index + match[0].length; i < source.length && depth; i++) {
      if (quoted) {
        if (source[i] === "'" && source[i+1] === "'") i++;
        else if (source[i] === "'") quoted = false;
        continue;
      }
      if (source[i] === "'") { quoted = true; continue; }
      if (source[i] === '$' && source[i+1] === '{') {
        const end = source.indexOf('}', i + 2);
        assert.ok(end > i, 'Unterminated interpolation');
        if (!/^::(?:text|uuid|boolean|jsonb|numeric)\b/.test(source.slice(end + 1))) {
          missing.push({line: source.slice(0, i).split('\n').length, expression: source.slice(i, end+1)});
        }
        i = end;
        continue;
      }
      if (source[i] === '(') depth++;
      if (source[i] === ')') depth--;
    }
  }
  assert.deepEqual(missing, [], 'Uninferred PostgreSQL JSON parameter types: ' + JSON.stringify(missing));
});

(async () => {
  let failures = 0;
  for (const item of tests) {
    try { await item.run(); console.log('PASS ' + item.name); }
    catch (error) { failures++; console.error('FAIL ' + item.name + ': ' + error.message); }
  }
  console.log((tests.length - failures) + '/' + tests.length + ' passed; source=' + sourcePath);
  if (failures) process.exitCode = 1;
})();
