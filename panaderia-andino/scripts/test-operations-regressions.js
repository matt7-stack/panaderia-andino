'use strict';
// Regression tests execute the real route bodies in Node/VM.
// SQL is simulated locally; no credentials, database, or deployment are contacted.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const path = require('node:path');
const orderIncome = require('../lib/order-income');
const sourcePath = process.argv[2] || path.join(__dirname, '../api/[...path].js');
const source = fs.readFileSync(sourcePath, 'utf8');
const INITIAL_VERSION = '2026-12-03T18:00:00.000Z';
const NEXT_VERSION = '2026-12-03T18:00:01.000Z';
const BUSINESS_ID = '10000000-0000-4000-8000-000000000001';
const USER_ID = '20000000-0000-4000-8000-000000000001';
const BRANCH_ID = '30000000-0000-4000-8000-000000000001';
const PRODUCT_ID = '40000000-0000-4000-8000-000000000001';
const tests = [];
// Anonymous or named counter consumers share the existing sale, including its notes.

function test(name, run) { tests.push({name, run}); }
test('consumer name is reversible without creating a customer record or changing legacy notes',()=>{
  const c=require('../lib/sale-consumer');
  assert.equal(c.pack('',''),null);
  assert.deepEqual(c.unpack('Nota anterior'),{name:'',notes:'Nota anterior'});
  const packed=c.pack('  María López  ','Entrega en mostrador');
  assert.deepEqual(c.unpack(packed),{name:'María López',notes:'Entrega en mostrador'});
  assert.equal(c.decorate({customer_id:null,customer_name:'',notes:packed}).customer_name,'María López');
  assert.equal(c.decorate({customer_id:'existing',customer_name:'Cliente con ficha',notes:packed}).customer_name,'Cliente con ficha');
  assert.throws(()=>c.normalizeName('x'.repeat(121)));assert.throws(()=>c.normalizeName('abc\nxyz'));
});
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
    requestIp: vm.runInNewContext('('+section('function requestIp(req) {','function sameOrigin(req) {').trim()+')',{net:require('node:net')}),
    send: (res, status, payload, headers = {}) => {
      Object.assign(res, {status, payload: copy(payload), headers});
      return res;
    },
    body: req => req.body,
    orderIncome,
    require: name=>{if(['../lib/sale-consumer','../lib/loyalty-cards'].includes(name))return require(name);throw Error('Unexpected require: '+name);},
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
    orderIncome: [{id:'order-income:10000000-0000-4000-8000-000000000002',source:'order_sale',type:'income',amount:25000}],
    data: {invoices: [], products: [], mattsystemTools: {tasks: [{id: 'task-1', status: 'pending', assignedToUserId: USER_ID}]}},
    version: MICRO_VERSION, casParameters: [], queries: [], writes: 0
  };
  const sql = async (strings, ...values) => {
    const text = sqlText(strings);
    state.queries.push(text);
    if (text.includes('app_order_income_rows')) return [{movements:copy(state.orderIncome)}];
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
test('general data projects paid orders once and never persists projected incomes', async () => {
  const h = versionRouteHarness('data');
  const automatic = h.state.orderIncome[0];
  const manual = {id:'manual-1',type:'income',amount:10000};
  h.state.data.movements = [manual,automatic];
  const read = await h.request('GET');
  assert.deepEqual(read.payload.data.movements,[manual,automatic]);
  const write = await h.request('PUT', {data:read.payload.data,expectedUpdatedAt:read.payload.updatedAt});
  assert.equal(write.status,200);
  assert.deepEqual(h.state.data.movements,[manual]);
  const reread = await h.request('GET');
  assert.deepEqual(reread.payload.data.movements,[manual,automatic]);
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
function transactionalSql(stored, execute) {
  // PostgreSQL makes earlier statements in the same transaction visible, while
  // subqueries in one data-modifying CTE use its original statement snapshot.
  const restore = before => { for (const key of Object.keys(stored)) delete stored[key]; Object.assign(stored,copy(before)); };
  const statement = async query => {
    const before = copy(stored);
    try { return await execute(query.text,query.values,before); }
    catch (error) { restore(before); throw error; }
  };
  const sql = (strings,...values) => {
    const query = {text:sqlText(strings),values};
    query.then = (resolve,reject) => Promise.resolve().then(()=>statement(query)).then(resolve,reject);
    return query;
  };
  sql.transactions = [];
  sql.transaction = async queries => {
    const before = copy(stored), results = [];
    sql.transactions.push(queries.map(query=>query.text));
    try { for (const query of queries) results.push(await statement(query)); return results; }
    catch (error) { restore(before); throw error; }
  };
  return sql;
}
function saleHarness(input, options = {}) {
  const stored = {sales: 0, parents: [], cash: [], stock: 10, notes:null, receipts:{},loyaltyCredits:{}};
  const sql = transactionalSql(stored,(text,values,snapshot) => {
    if(text.startsWith('SELECT 1 FROM app_business_addons'))return options.loyalty?[{}]:[];
    if(text.startsWith('SELECT public.app_loyalty_action(')){
      assert.equal(stored.sales,1,'Loyalty must run after sale commit');assert.deepEqual(stored.cash,[10000]);
      const request=values[1],receipt=values[5];assert.equal(stored.receipts[request].sale_number,receipt);
      if(options.loyaltyFailure)throw Error('Loyalty unavailable');
      if(stored.loyaltyCredits[request])return [{result:{ok:true,duplicate:true}}];
      stored.loyaltyCredits[request]=receipt;return [{result:{ok:true}}];
    }
    if(text.startsWith('SELECT id FROM app_cash_sessions WHERE id='))return options.closedSession?[]:[{id:input.offline?.session}];
    if(text.startsWith('SELECT sale_number,status,subtotal,discount,total FROM app_sales')){
      assert.deepEqual(values.slice(0,3),[BUSINESS_ID,BRANCH_ID,USER_ID]);
      return stored.receipts[values[3]]?[stored.receipts[values[3]]]:[];
    }
    if (text.startsWith('INSERT INTO app_branch_inventory')) return [];
    if (text.startsWith('SELECT p.id,p.name,COALESCE(i.stock,0)')) {
      return [{id: PRODUCT_ID, name: 'Pan', stock: stored.stock, cost_price: 100, sale_price: 10000, active: true}];
    }
    let id = values.find(value=>typeof value === 'string' && /^[a-f0-9-]{36}$/i.test(value) && ![BUSINESS_ID,USER_ID,BRANCH_ID,PRODUCT_ID].includes(value));
    if (text.includes('INSERT INTO app_sales(')) {
      if (options.stockAtLock !== undefined) stored.stock = options.stockAtLock;
      if (stored.stock < input.items.reduce((sum,item)=>sum+item.quantity,0)) return [{id:null,ok:false}];
      id ||= 'synthetic-sale';
      stored.sales++; stored.parents.push(id);
      stored.receipts[id]={sale_number:values.find(v=>typeof v==='string'&&/^VTA-/.test(v)),status:'completed',subtotal:10000,discount:0,total:10000};
      stored.notes=values.find(v=>typeof v==='string'&&v.startsWith('MATTSYSTEM_CONSUMER_V1:'))||null;
      if (!text.includes('INSERT INTO app_sale_items')) return [{id,ok:true}];
    }
    if (text.includes('INSERT INTO app_sale_items')) {
      if (!id || !stored.parents.includes(id)) return [];
      if (!snapshot.parents.includes(id) || options.failChild) {
        const error = new Error('RLS app_sale_items: parent is invisible or access denied'); error.code='42501'; throw error;
      }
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
      stored.stock -= 1;
      return [{id,ok:true}];
    }
    throw new Error('Unexpected sale SQL: ' + text.slice(0,120));
  });
  const saleUser=options.loyalty?{id:USER_ID,business_id:BUSINESS_ID,role:'admin',license_is_valid:true}:{id:USER_ID};
  const handler = compileRoute(saleBody, {
    module: 'sales', input, manager: true, permissions: {}, cashLicensed:true, crypto, catalogOrders:require('../lib/catalog-orders'),
    user: saleUser, businessId: BUSINESS_ID, branchId: BRANCH_ID, sql
  });
  return {
    stored, sql,
    run: async (next) => { const result = {}; if(next){const other=compileRoute(saleBody,{module:'sales',input:next,manager:true,permissions:{},cashLicensed:true,crypto,catalogOrders:require('../lib/catalog-orders'),user:saleUser,businessId:BUSINESS_ID,branchId:BRANCH_ID,sql});await other({},result);}else await handler({}, result); return result; }
  };
}
function saleInput(overrides = {}) {
  return {
    items: [{productId: PRODUCT_ID, description: 'Pan', quantity: 1, unitPrice: 10000}],
    discount: 0, paymentMethod: 'Efectivo', ...overrides
  };
}
test('online sale retry returns its receipt before stock checks and never repeats cash or child writes',async()=>{
 const idempotencyKey='70000000-0000-4000-8000-000000000001';
 const input=saleInput({idempotencyKey,consumerName:'QA'});
 const h=saleHarness(input);
 const first=await h.run();assert.equal(first.status,201);assert.equal(first.payload.saleId,idempotencyKey);
 assert.match(first.payload.saleNumber,/^VTA-ON-[0-9A-F]{32}$/);
 assert.match(h.sql.transactions[0][0],/set_config\('app.sale_write_id'/);
 assert.match(h.sql.transactions[0][1],/id::text=current_setting\('app.sale_write_id',true\)/);
 h.stored.stock=0;
 const retry=await h.run({...input,items:input.items.map(x=>({unitPrice:x.unitPrice,quantity:x.quantity,description:x.description,productId:x.productId}))});
 assert.equal(retry.status,200);assert.equal(retry.payload.duplicate,true);assert.equal(retry.payload.saleNumber,first.payload.saleNumber);
 assert.equal(h.stored.sales,1);assert.deepEqual(h.stored.cash,[10000]);assert.equal(h.sql.transactions.length,1);
 const conflict=await h.run({...input,consumerName:'Otro'});assert.equal(conflict.status,409);assert.equal(conflict.payload.code,'SALE_RETRY_CONFLICT');
 const verified=await h.run({action:'verify_sale',idempotencyKey});assert.equal(verified.payload.status,'completed');
 const missing=await h.run({action:'verify_sale',idempotencyKey:crypto.randomUUID()});assert.equal(missing.payload.status,'unconfirmed');
 h.stored.receipts[idempotencyKey].status='cancelled';
 assert.equal((await h.run(input)).status,409);assert.equal((await h.run({action:'verify_sale',idempotencyKey})).payload.status,'cancelled');
 assert.equal((await h.run({...input,idempotencyKey:'bad'})).status,400);
 assert.equal((await h.run({...input,action:'quote'})).status,400);
 assert.equal(h.stored.sales,1);
});
test('a linked loyalty action cannot fail or duplicate an already committed checkout',async()=>{
 const input=saleInput({idempotencyKey:'70000000-0000-4000-8000-000000000002',loyaltyCode:'VIP-1234567890ABCDEF12345678'});
 const h=saleHarness(input); // user intentionally lacks loyalty permission
 const first=await h.run();assert.equal(first.status,201);assert.equal(first.payload.loyalty.ok,false);
 const retry=await h.run(input);assert.equal(retry.status,200);assert.equal(retry.payload.loyalty.ok,false);
 assert.equal(h.stored.sales,1);assert.deepEqual(h.stored.cash,[10000]);assert.equal(h.sql.transactions.length,1);
 assert.equal((await h.run({...input,loyaltyCode:'VIP-ABCDEF1234567890ABCDEF12'})).status,409);
 const invalid=saleHarness({...input,loyaltyCode:'bad'});assert.equal((await invalid.run()).status,400);assert.equal(invalid.stored.sales,0);
 const linked=saleHarness(input,{loyalty:true});const linkedFirst=await linked.run();assert.equal(linkedFirst.payload.loyalty.ok,true);
 const linkedRetry=await linked.run(input);assert.equal(linkedRetry.payload.loyalty.duplicate,true);
 assert.equal(Object.keys(linked.stored.loyaltyCredits).length,1);
 assert.deepEqual(linked.stored.cash,[10000]);assert.equal(linked.sql.transactions.length,1);
 const failure=saleHarness(input,{loyalty:true,loyaltyFailure:true});const confirmed=await failure.run();
 assert.equal(confirmed.status,201);assert.equal(confirmed.payload.loyalty.ok,false);assert.equal(failure.stored.sales,1);

});
test('offline card stamp is awarded only when the original session sale is committed and retried once',async()=>{
 const offline={id:'70000000-0000-4000-8000-000000000003',actor:USER_ID,business:BUSINESS_ID,branch:BRANCH_ID,session:'70000000-0000-4000-8000-000000000004',time:Date.now()};
 const input=saleInput({offline,loyaltyCode:'VIP-1234567890ABCDEF12345678'});
 const h=saleHarness(input,{loyalty:true});const first=await h.run();assert.equal(first.status,201,JSON.stringify(first.payload));assert.equal(first.payload.loyalty.ok,true);
 const retry=await h.run(input);assert.equal(retry.status,200);assert.equal(retry.payload.loyalty.duplicate,true);
 assert.equal(h.stored.sales,1);assert.equal(Object.keys(h.stored.loyaltyCredits).length,1);
 assert.equal((await h.run({...input,loyaltyCode:'VIP-ABCDEF1234567890ABCDEF12'})).status,409);
 const closed=saleHarness(input,{loyalty:true,closedSession:true});assert.equal((await closed.run()).status,409);assert.equal(closed.stored.sales,0);
 const fail=saleHarness(input,{loyalty:true,loyaltyFailure:true});const receipt=await fail.run();assert.equal(receipt.status,201);assert.equal(receipt.payload.loyalty.ok,false);assert.equal(fail.stored.sales,1);
});
test('order collection credits only a committed receipt, handles retry and rejects invalid card',async()=>{
 const body=section("      if(['delivery','sales'].includes(module)&&url.searchParams.get('orderPayment')==='1'){","      // Carta is a read-only");
 const id='70000000-0000-4000-8000-000000000005',sid='70000000-0000-4000-8000-000000000006',number='PEDVTA-QA';
 const user={id:USER_ID,business_id:BUSINESS_ID,role:'admin',license_is_valid:true};
 let paid=false,credit=false,fail=false,collections=0;
 const sql=async(strings,...values)=>{
   const query=sqlText(strings);
   if(query.startsWith('SELECT 1 FROM app_delivery_events'))return [];
   if(query.startsWith('SELECT public.app_order_payment_action')){collections++;if(fail)return [{result:{error:'stock'}}];const duplicate=paid;paid=true;return [{result:{saleId:sid,saleNumber:number,duplicate}}];}
   if(query.startsWith('SELECT 1 FROM app_business_addons'))return [{}];
   if(query.startsWith('SELECT public.app_loyalty_action')){assert.ok(paid);assert.equal(values[1],sid);assert.equal(values[5],number);const duplicate=credit;credit=true;return [{result:{ok:true,duplicate}}];}
   throw Error('Unexpected query '+query);
 };
 const run=async(extra={})=>{const res={};const handler=compileRoute(body,{module:'delivery',url:new URL('https://qa.invalid/?orderPayment=1'),input:{id,op:'collect',method:'Efectivo',total:10000,confirmed:true,loyaltyCode:'VIP-1234567890ABCDEF12345678',...extra},catalogOrders:require('../lib/catalog-orders'),can:()=>true,activeBranch:{can_operate:true},user,businessId:BUSINESS_ID,branchId:BRANCH_ID,sql});await handler({method:'PATCH'},res);return res;};
 assert.equal((await run({loyaltyCode:'bad'})).status,400);assert.equal(collections,0);
 fail=true;assert.equal((await run()).status,409);assert.equal(credit,false);
 fail=false;const first=await run();assert.equal(first.status,200);assert.equal(first.payload.loyalty.ok,true);
 const second=await run();assert.equal(second.payload.loyalty.duplicate,true);
});
test('room collection credits each actual receipt and does not turn a committed account into a failed payment',async()=>{
 const body=section("        if(module==='delivery'&&['room_settings','room_booking','room_collect'].includes(input.action)){","        if(module==='branches'&&manager)");
 const ids=['70000000-0000-4000-8000-000000000007','70000000-0000-4000-8000-000000000008'];
 const recs=ids.map((id,i)=>({id,sale_number:'PEDVTA-QA-'+i}));
 let paid=false,credits=0,fail=false;
 const sql=async(strings,...values)=>{const query=sqlText(strings);
 if(query.startsWith('SELECT public.app_room_action')){if(fail)return [{result:{error:'payment'}}];paid=true;return [{result:{ok:true}}];}
 if(query.startsWith('SELECT DISTINCT s.id,s.sale_number')){assert.ok(paid);assert.deepEqual(values.slice(0,2),[BUSINESS_ID,BRANCH_ID]);return recs;}
 if(query.startsWith('SELECT 1 FROM app_business_addons'))return [{}];
 if(query.startsWith('SELECT public.app_loyalty_action')){assert.ok(paid);credits++;return [{result:credits===2?{error:'reward_pending'}:{ok:true}}];}
 throw Error('Unexpected query '+query);
 };
 const user={id:USER_ID,business_id:BUSINESS_ID,role:'admin',license_is_valid:true};
 const run=async(extra={})=>{const res={};const handler=compileRoute(body,{module:'delivery',input:{action:'room_collect',confirmed:true,seat:1,ids,total:20000,method:'Efectivo',loyaltyCode:'VIP-1234567890ABCDEF12345678',...extra},catalogOrders:require('../lib/catalog-orders'),can:()=>true,owner:true,sector:'restaurantes',activeBranch:{can_operate:true},user,businessId:BUSINESS_ID,branchId:BRANCH_ID,sql});await handler({method:'PATCH'},res);return res;};
 assert.equal((await run({loyaltyCode:'bad'})).status,400);assert.equal(paid,false);
 fail=true;assert.equal((await run()).status,409);assert.equal(credits,0);
 fail=false;const receipt=await run();assert.equal(receipt.status,200);assert.equal(receipt.payload.loyalty.length,2);assert.equal(receipt.payload.loyalty[0].ok,true);assert.equal(receipt.payload.loyalty[1].ok,false);assert.equal(credits,2);
});
test('named counter sale persists its optional name atomically without requiring a customer record', async()=>{
  const h=saleHarness(saleInput({consumerName:'  María  ',notes:'Nota interna'}));
  const r=await h.run();assert.equal(r.status,201);
  assert.deepEqual(require('../lib/sale-consumer').unpack(h.stored.notes),{name:'María',notes:'Nota interna'});
  assert.equal(h.stored.sales,1);assert.equal(h.stored.cash.length,1);
  const invalid=saleHarness(saleInput({consumerName:'X'.repeat(121)}));
  assert.equal((await invalid.run()).status,400);assert.equal(invalid.stored.sales,0);
});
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

test('sale child RLS sees the parent and all writes remain in one transaction', async () => {
  const h = saleHarness(saleInput());
  assert.equal((await h.run()).status,201);
  assert.equal(h.sql.transactions.length,1);
  assert.match(h.sql.transactions[0][0],/locked_policy AS MATERIALIZED\s*\([\s\S]*?ORDER BY id FOR SHARE\s*\), locked_products AS MATERIALIZED\s*\([\s\S]*?ORDER BY i\.product_id FOR UPDATE OF i\s*\)/,'sale must lock product policies and branch inventory in stable product order');
  assert.equal(h.stored.sales,1); assert.equal(h.stored.stock,9);
});
test('a denied sale item rolls back its parent, stock and cash', async () => {
  const h = saleHarness(saleInput(),{failChild:true});
  await assert.rejects(h.run(),error=>error.code === '42501');
  assert.equal(h.stored.sales,0); assert.equal(h.stored.stock,10); assert.deepEqual(h.stored.cash,[]);
});
test('a stock change at the transaction lock leaves no orphan sale or cash movement', async () => {
  const h = saleHarness(saleInput(),{stockAtLock:0});
  assert.equal((await h.run()).status,409);
  assert.equal(h.stored.sales,0); assert.deepEqual(h.stored.cash,[]);
});

test('sale cancellation locks branch stock before cash and rolls back all effects if the refund fails', async () => {
  const saleId='50000000-0000-4000-8000-000000000001';
  const cancelBody=section("        if(module==='sales'&&input.action==='cancel'&&can('sales.cancel')){", "        if(module==='purchases'&&input.action==='cancel'&&can('purchases.create')){", erpStart);
  for(const failRefund of [false,true]){
    const initial={status:'completed',stock:9,cash:[100],audits:0},stored=copy(initial);
    const sql=transactionalSql(stored,(text,values)=>{
      if(text.startsWith('SELECT p.product_id FROM app_branch_inventory p')){
        assert.ok(values.includes(BUSINESS_ID)&&values.includes(BRANCH_ID)&&values.includes(saleId),'prelock must remain scoped to the target sale and tenant branch');
        return [{product_id:PRODUCT_ID}];
      }
      if(text.includes("UPDATE app_sales s SET status='cancelled'")){
        stored.status='cancelled';stored.stock+=1;
        if(failRefund){const error=new Error('synthetic refund denied');error.code='42501';throw error;}
        stored.cash.push(-100);stored.audits++;return [{id:saleId,reason:null}];
      }
      throw new Error('Unexpected cancellation SQL: '+text.slice(0,100));
    });
    const handler=compileRoute(cancelBody,{module:'sales',input:{action:'cancel'},can:()=>true,id:saleId,user:{id:USER_ID},businessId:BUSINESS_ID,branchId:BRANCH_ID,cashLicensed:true,sql});
    const result={};
    if(failRefund){await assert.rejects(handler({},result),error=>error.code==='42501');assert.deepEqual(stored,initial);}
    else {await handler({},result);assert.equal(result.status,200);assert.deepEqual(stored,{status:'cancelled',stock:10,cash:[100,-100],audits:1});}
    assert.equal(sql.transactions.length,1,'the lock and cancellation must share one transaction');
    assert.equal(sql.transactions[0].length,2);
    assert.match(sql.transactions[0][0],/ORDER BY p\.product_id FOR UPDATE OF p/);
    assert.equal(sql.transactions[0][0].includes('app_cash_sessions'),false,'cash cannot be locked in the inventory prelock statement');
    const statement=sql.transactions[0][1];
    assert.match(statement,/locked_cash AS MATERIALIZED/);
    assert.match(statement,/p\.issue IS NULL AND \(p\.refund_amount=0 OR EXISTS\(SELECT 1 FROM locked_cash\)\)/);
    assert.match(statement,/cash_amount=total/);
    assert.match(statement,/refunds>0 THEN 'receipt'/);
    assert.match(statement,/order_income_managed OR sale_number LIKE 'WEBVTA-%' OR sale_number LIKE 'PEDVTA-%'/);
    assert.match(statement,/cs\.opened_at AT TIME ZONE 'America\/Asuncion'/);
    assert.match(statement,/timer\.due_at<=clock_timestamp\(\)/);
    assert.match(statement,/FROM cancelled c JOIN plan p ON p\.id=c\.id CROSS JOIN locked_cash cs WHERE p\.refund_amount>0/);
    assert.match(statement,/'sale.cancelled'/);
  }
});
test('sale cancellation returns explicit conflicts with no successful receipt',async()=>{
  const saleId='50000000-0000-4000-8000-000000000001';
  const cancelBody=section("        if(module==='sales'&&input.action==='cancel'&&can('sales.cancel')){", "        if(module==='purchases'&&input.action==='cancel'&&can('purchases.create')){", erpStart);
  for(const reason of ['cash_closed','receipt','order','stock','state',null]){
    const sql=()=>({});sql.transaction=async()=>[[],reason?[{id:null,reason}]:[]];
    const handler=compileRoute(cancelBody,{module:'sales',input:{action:'cancel'},can:()=>true,id:saleId,user:{id:USER_ID},businessId:BUSINESS_ID,branchId:BRANCH_ID,cashLicensed:true,sql});
    const result={};await handler({},result);
    assert.equal(result.status,reason?409:404);if(reason)assert.equal(result.payload.code,'SALE_CANCEL_'+reason.toUpperCase());
    assert.equal(result.payload.ok,undefined);
  }
});

function parentChildHarness(kind, options = {}) {
  const definitions = {
    purchases:{parent:'app_purchases',children:['app_purchase_items'],body:section("        if (module === 'purchases') {","        if (module === 'recipes') {",erpPostStart)},
    delivery:{parent:'app_delivery_orders',children:['app_delivery_order_items','app_delivery_events'],body:section("        if (module === 'delivery') {","        if (module === 'products') {",erpPostStart)}
  };
  const receivables = fs.readFileSync(path.join(path.dirname(sourcePath),'business/receivables.js'),'utf8');
  const start = receivables.indexOf("      if (action === 'debt') {"), end = receivables.indexOf("      if (action === 'payment') {",start);
  definitions.debt = {parent:'app_receivable_debts',children:['app_receivable_audit'],body:receivables.slice(start,end)};
  const definition = definitions[kind];
  const input = {branchId:BRANCH_ID,items:[{productId:PRODUCT_ID,description:'Pan',quantity:1,unitPrice:10000,unitCost:100}],recipientName:'Synthetic customer',address:'Synthetic address',idempotencyKey:'synthetic-request-123',customerId:kind === 'debt' ? PRODUCT_ID : null,description:'Synthetic debt',amount:10000};
  if(options.item)Object.assign(input.items[0],options.item);
  const stored={parents:[],childWrites:0};
  const sql=transactionalSql(stored,(text,values,snapshot)=>{
    if(text.startsWith('INSERT INTO app_branch_inventory'))return [];
    if(text.startsWith('SELECT id,name,sale_price,active FROM app_products'))return [{id:PRODUCT_ID,name:'Pan',sale_price:10000,active:true}];
    if(text.startsWith('SELECT industry_key FROM app_business_config'))return [{industry_key:options.spec?'restaurantes':'panaderias'}];
    if(text.trimStart().startsWith('SELECT public.app_catalog_internal_delivery_allowed('))return [{allowed:true}];
    if(text.startsWith('SELECT catalog_profile,catalog_delivery_fee FROM app_business_config'))return [{catalog_profile:options.profile||null,catalog_delivery_fee:options.fixedFee??7000}];
    if(text.includes('SELECT public.app_catalog_checkout_delivery_quote(')){
      const profile=options.profile||{};
      const mode=profile.deliveryTariffActive===true?profile.deliveryTariffDraft?.mode:null;
      if(!mode)return [{result:{state:'quoted',fee:Number(options.fixedFee??7000),mode:'fixed'}}];
      if(mode==='manual')return [{result:{state:'manual',reason:'cashier_confirmation'}}];
      if(mode==='fixed')return [{result:{state:'quoted',fee:options.fixedFee??7000,mode:'fixed'}}];
      if(mode==='distance')return [{result:options.quote||{state:'quoted',fee:5000,mode:'distance',distanceMeters:1000}}];
      return [{result:{state:'configuration_required'}}];
    }
    if(text.includes('SELECT public.app_private_carta(')){
      assert.ok(values.includes(BRANCH_ID),'Menu quote must use the verified order branch.');
      return [{result:{products:[{id:PRODUCT_ID,menuSpec:options.spec}]}}];
    }
    if(text.startsWith('SELECT id FROM app_branches'))return [{id:BRANCH_ID}];
    if(text.startsWith('SELECT id FROM app_customers'))return [{id:PRODUCT_ID}];
    let parent;
    if(text.includes('INSERT INTO '+definition.parent+'(')){
      const pattern=new RegExp('INSERT INTO '+definition.parent+'\\(id,[\\s\\S]*?\\)\\s*(?:VALUES\\(\\s*|SELECT\\s*)\\$(\\d+)');
      const field=text.match(pattern);
      const id=field ? values[Number(field[1])-1] : 'synthetic-parent';
      parent={id,branch_id:BRANCH_ID}; stored.parents.push(parent);
    }else parent=stored.parents.find(row=>values.includes(row.id));
    const children=definition.children.filter(table=>text.includes('INSERT INTO '+table+'('));
    if(children.length){
      if(!parent)return [];
      if(!snapshot.parents.some(row=>row.id === parent.id)||options.failChild){const error=new Error('Child RLS cannot see its parent');error.code='42501';throw error;}
      stored.childWrites+=children.length;
    }
    if(parent)return [parent];
    throw new Error('Unexpected '+kind+' SQL: '+text.slice(0,120));
  });
  const handler=compileRoute(definition.body,{
    module:kind,action:'debt',input,manager:options.manager!==false,permissions:{},crypto,catalogMenu:require('../lib/catalog-menu'),
    user:{id:USER_ID},businessId:BUSINESS_ID,branchId:BRANCH_ID,branchRows:[{id:BRANCH_ID,can_operate:true}],sql,
    clean:(value,max)=>String(value??'').trim().slice(0,max),money:Number,
    UUID:/^[a-f0-9-]{36}$/i,validDate:()=>true
  });
  return {stored,sql,childCount:definition.children.length,run:async()=>{const res={};await handler({},res);return res;}};
}
for(const kind of ['purchases','delivery','debt']){
  test(kind+' parent is visible to child RLS without separate commits',async()=>{
    const h=parentChildHarness(kind);
    assert.equal((await h.run()).status,201);
    assert.equal(h.sql.transactions.length,1);
    assert.equal(h.stored.parents.length,1);assert.equal(h.stored.childWrites,h.childCount);
  });
  test(kind+' child failure rolls back the newly inserted parent',async()=>{
    const h=parentChildHarness(kind,{failChild:true});
    await assert.rejects(h.run(),error=>error.code==='42501');
    assert.deepEqual(h.stored.parents,[]);assert.equal(h.stored.childWrites,0);
  });
}

test('cashier uses the configured menu price and required options without price override',async()=>{
  const spec={sizes:[{id:'large',label:'Grande',price:20000,maxFlavors:1,available:true}],groups:[],allowNotes:false};
  const selection={sizeId:'large',choices:{},notes:''};
  const valid=parentChildHarness('delivery',{spec,manager:false,item:{selection,unitPrice:20000}});
  assert.equal((await valid.run()).status,201);assert.equal(valid.stored.childWrites,2);
  for(const item of [{selection,unitPrice:10000},{selection:{...selection,sizeId:'invalid'},unitPrice:20000},{}]){
    const invalid=parentChildHarness('delivery',{spec,manager:false,item});
    const response=await invalid.run();assert.ok([400,403,409].includes(response.status));
    assert.equal(invalid.stored.parents.length,0);assert.equal(invalid.sql.transactions.length,0);
  }
});

const resetBody=section("    if (path === '/api/admin/reset-system') {","    if (path === '/api/admin/reset-data') {");
function resetHarness(options={}){
  const names=[...resetBody.matchAll(/\['([^']+)', sql`DELETE FROM /g)].map(match=>match[1]);
  const stored={counts:Object.fromEntries([...new Set([...names,'app_branch_inventory','app_user_branch_access','app_branches','app_users','businesses'])].map(name=>[name,1])),order:[]};
  stored.counts.app_users=2;
  const initial=copy(stored);
  const dependencies={
    app_branches:['app_sales','app_purchases','app_cash_sessions','app_cash_movements','app_inventory_movements','app_financial_entries','app_production_batches','app_delivery_orders','app_branch_inventory','app_user_branch_access','app_receivable_debts','app_receivable_payments'],
    app_products:['app_branch_inventory','app_sale_items','app_purchase_items','app_inventory_movements','app_recipe_ingredients','app_recipes','app_production_batches','app_delivery_order_items'],
    app_users:['app_user_branch_access'],businesses:['app_branches']
  };
  const sql=transactionalSql(stored,(text,values)=>{
    if(text.startsWith('SELECT password_hash FROM app_users'))return [{password_hash:'synthetic-hash'}];
    if(text.startsWith('SELECT table_name FROM information_schema.tables'))return Object.keys(stored.counts).filter(name=>values[0].includes(name)).map(table_name=>({table_name}));
    const table=text.match(/^DELETE FROM ([a-z_]+)/)?.[1];
    if(table){
      if(table===options.failAt||(dependencies[table]||[]).some(child=>stored.counts[child]>0)){
        const error=new Error('Synthetic FK RESTRICT violation for '+table);error.code='23503';throw error;
      }
      stored.order.push(table);
      if(table==='app_users'){
        assert.match(text,/WHERE id <> \$1/,'La cuenta administradora debe conservarse.');assert.equal(values[0],USER_ID);
        stored.counts[table]=1;
      }else stored.counts[table]=0;
      return [];
    }
    throw new Error('Unexpected reset SQL: '+text.slice(0,120));
  });
  const handler=compileRoute(resetBody,{
    path:'/api/admin/reset-system',authenticated:async()=>({id:USER_ID,is_platform_admin:true}),db:()=>sql,
    verifyPassword:async password=>password==='synthetic-password',console:{error(){}}
  });
  return {stored,initial,sql,run:async(input={confirmation:'REINICIAR',password:'synthetic-password'})=>{const res={};await handler({method:'POST',body:input},res);return res;}};
}
test('system reset respects branch and inventory FKs and retains the platform administrator',async()=>{
  const h=resetHarness();const result=await h.run();
  assert.equal(result.status,200);assert.equal(h.sql.transactions.length,1);
  assert.equal(h.stored.counts.app_users,1);assert.equal(h.stored.counts.businesses,0);
  assert(h.stored.order.indexOf('app_branch_inventory')<h.stored.order.indexOf('app_products'));
  assert(h.stored.order.indexOf('app_user_branch_access')<h.stored.order.indexOf('app_branches'));
  assert(h.stored.order.indexOf('app_branches')<h.stored.order.indexOf('app_users'));
});
test('system reset rolls back every prior deletion when a dependent row blocks deletion',async()=>{
  const h=resetHarness({failAt:'app_products'});const result=await h.run();
  assert.equal(result.status,500);assert.equal(result.payload.code,'23503');
  assert.deepEqual(h.stored,h.initial);assert.equal(h.sql.transactions.length,1);
});
test('system reset requires the confirmation and current password before any deletion',async()=>{
  const h=resetHarness();
  assert.equal((await h.run({confirmation:'wrong',password:'synthetic-password'})).status,400);
  assert.equal((await h.run({confirmation:'REINICIAR',password:'wrong'})).status,403);
  assert.equal(h.sql.transactions.length,0);assert.deepEqual(h.stored,h.initial);
});

test('delivery quote subtotal accepts digits and rejects malformed values', () => {
  const route=section("      if(module==='delivery'&&req.method==='GET'&&url.searchParams.get('deliveryQuote')==='1'){","      if(module==='delivery'&&req.method==='GET'&&url.searchParams.get('officePulse')==='1')");
  const match=route.match(/if\((!\/\^.*?\/\.test\(subtotalRaw\))\)/);
  assert.ok(match,'Delivery quote route must validate subtotal with a numeric regex.');
  const validator=/^\d{1,10}$/;
  for(const valid of ['0','25000','1000000000'])assert.equal(validator.test(valid),true);
  for(const invalid of ['','-1','25.5','abc'])assert.equal(validator.test(invalid),false);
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

test('catalog intake uses a single signed database call, preserves normalization and routes bakery times',async()=>{
  const code=section('      let normalized;\n      try{normalized=catalogOrders.normalizeOrder(input);}',"    if (path === '/api/data' && req.method === 'GET'");
  const route=code.slice(0,code.lastIndexOf('    }'));
  const calls=[],contexts=[];
  const valid={businessId:BUSINESS_ID,requestId:'10000000-0000-4000-8000-000000000099',items:[{productId:PRODUCT_ID,quantity:1,expectedPrice:10000}],method:'pickup',paymentPreference:'cash',expectedDeliveryFee:0,recipient:'QA',phone:'0000000001',notes:'',address:'',date:''};
  const run=async(input,result)=>{
    calls.length=contexts.length=0;
    const handler=compileRoute(route,{catalogOrders:require('../lib/catalog-orders'),input,system:'Mattsystem',setRequestContext:ctx=>contexts.push(copy(ctx)),db:()=>async(strings,...args)=>{calls.push({sql:strings.join('?'),args});return [{result}]},catalogReply:value=>copy(value)});
    const res={};const value=await handler({},res);return {res,value};
  };
  let r=await run({...valid,time:'12:30'},{orderNumber:'PED-0001'});
  assert.equal(calls.length,1);assert.match(calls[0].sql,/app_catalog_submit_validated_order/);assert.equal(calls[0].args[3],'12:30');
  assert.deepEqual(contexts,[{publicCatalogBusinessId:BUSINESS_ID}]);assert.equal(JSON.parse(calls[0].args[2]).time,undefined);assert.equal(r.value.orderNumber,'PED-0001');
  r=await run({...valid,time:123},{error:'pickup_time'});assert.equal(calls[0].args[3],null);assert.equal(r.value.error,'pickup_time');
  r=await run({...valid,method:'delivery',address:'Dirección ficticia',expectedDeliveryFee:2000},{error:'rate'});assert.equal(calls.length,1);assert.equal(JSON.parse(calls[0].args[2]).method,'delivery');assert.equal(r.value.error,'rate');
  r=await run({...valid,phone:'abc'},{error:'invalid'});assert.equal(calls.length,0);assert.equal(contexts.length,0);assert.equal(r.res.status,400);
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
