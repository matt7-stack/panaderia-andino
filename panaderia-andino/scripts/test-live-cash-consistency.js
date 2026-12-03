#!/usr/bin/env node
'use strict';

// One isolated synthetic branch per run; no existing cash session is modified.
// --plan and --validate never send HTTP. --run does not retry any mutation.
// This file contains no credentials and reuses the private fixture safeguards.
const crypto = require('node:crypto');
const { Client, loadFixture } = require('./test-live-roles');

const QA_ORIGIN = 'http://127.0.0.1:4317';
const ERP = '/api/business/erp';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

class QaFailure extends Error {
  constructor(message, details = {}) { super(message); this.name = 'QaFailure'; this.details = details; }
}
function ensure(value, message, details) { if (!value) throw new QaFailure(message, details); }
function money(value, label) { const result = Number(value); ensure(Number.isFinite(result), label + ' is not numeric.'); return result; }
function equalMoney(actual, expected, label) {
  ensure(Math.abs(money(actual, label) - expected) < 0.005, label, { expected, actual: Number(actual) });
}
function validate(fixture, base) {
  ensure(base.origin === QA_ORIGIN, 'Only the explicitly isolated loopback QA origin is allowed.');
  ensure(fixture.safety?.environment === 'isolated-test' && fixture.safety?.targetOrigin === base.origin && fixture.safety?.allowSyntheticWrites === true,
    'Explicit isolated synthetic-write fixture is required.');
  ensure(UUID.test(fixture.businessId || ''), 'A synthetic business UUID is required.');
  ensure(typeof fixture.users?.owner?.email === 'string' && typeof fixture.users.owner.password === 'string', 'Private synthetic owner credentials are required.');
}
function plan() {
  return {
    origin: QA_ORIGIN,
    usage: 'BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=<private fixture outside repo> node scripts/test-live-cash-consistency.js --run',
    default: 'No network. --validate checks private fixture safeguards without HTTP.',
    fixture: 'The existing test-live-roles fixture; uses only its synthetic owner and businessId.',
    preconditions: 'Independently verify the loopback server uses an isolated DB. The owner must have active branches, cash, products, inventory and sales modules.',
    checks: ['owner identity is pinned to the synthetic tenant', 'exactly one new labelled branch',
      'transfer of 100 does not change expected physical cash; explicit 400 rejection is also accepted',
      'cash income of 100 produces expected=100 and difference=0 when counting 100',
      'one concurrent cash movement/close pair preserves final expected balance',
      'new movement after close is denied',
      'one concurrent sale-create/cancel pair preserves stock and physical cash exactly once'],
    mutations: 'One new branch, one labelled catalog product, stock of 10 only in the new branch, two sales and one cancellation, and up to four new cash sessions. All changed IDs are returned by this run.',
    scope: 'Existing stock, products, sales and cash sessions are never changed. Product creation also initializes zero inventory rows for the new product in the tenant active branches, as specified by the API.',
    noDeletes: true, noCleanup: true, noMutationRetries: true,
    concurrencyLimit: 'One movement/close pair and one sale-create/cancel pair check observed interleavings; this is not proof of absence of every race.'
  };
}

async function run(fixture, base) {
  validate(fixture, base);
  const suffix = Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(3).toString('hex').toUpperCase();
  const runId = 'QA-CASH-' + suffix, code = ('QC-' + suffix).slice(0, 20);
  const requests = [], passed = [], uncertainWrites = [];
  const owner = new Client('synthetic-cash-owner', base, requests);
  const created = { branchId: null, productId: null, saleIds: [], sessionIds: [], movementIds: [], inventorySeeded: false }, evidence = {};
  let concurrencyAttempts = 0;
  let verifiedOwner = false, currentStep = 'initialization', failedStep, failure;
  const record = label => { passed.push(label); process.stdout.write('PASS ' + label + '\n'); };

  function guard(method, endpoint, options = {}) {
    ensure(new URL(endpoint, base).origin === QA_ORIGIN, 'Request cannot leave the isolated origin.');
    ensure(method !== 'DELETE', 'Deletion is not allowed.');
    if (endpoint === '/api/auth/login') {
      ensure(method === 'POST' && options.body?.email === fixture.users.owner.email, 'Login must use the private synthetic owner fixture.'); return;
    }
    if (endpoint === '/api/auth/me' && method === 'GET') return;
    if (endpoint === '/api/auth/logout' && method === 'POST') return;
    ensure(verifiedOwner, 'Owner identity must be verified before operations.');
    ensure(endpoint === ERP, 'Only the ERP endpoint is allowed after authentication.');
    const input = method === 'GET' ? options.query || {} : options.body || {};
    if (input.module === 'branches' && method === 'POST') {
      ensure(created.branchId === null && input.code === code && input.name === runId, 'Only one newly labelled branch may be created.'); return;
    }
    ensure(UUID.test(created.branchId || '') && input.branchId === created.branchId,
      'Operations must use the branch created in this execution.');
    if (method === 'GET') {
      ensure(['cash','inventory','sales'].includes(input.module), 'Only cash, stock and sales reads are allowed.'); return;
    }
    if(input.module==='products'){
      ensure(method==='POST'&&created.productId===null&&input.name===runId+'-product'&&input.sku===runId,
        'Only one newly labelled synthetic product may be created.');return;
    }
    if(input.module==='inventory'){
      ensure(method==='POST'&&UUID.test(created.productId||'')&&input.productId===created.productId&&
        input.movementType==='entry'&&input.quantity===10&&input.reference===runId+'-seed'&&!created.inventorySeeded,
      'Only the initial stock entry for the newly created product is allowed.');return;
    }
    if(input.module==='sales'){
      if(method==='POST'){
        ensure(created.saleIds.length<2&&UUID.test(created.productId||'')&&input.items?.length===1&&
          input.items[0].productId===created.productId&&[1,2].includes(input.items[0].quantity)&&
          input.items[0].unitPrice===100&&input.paymentMethod==='Efectivo'&&input.notes===runId,
        'Only the two synthetic sales of the new product are allowed.');return;
      }
      ensure(method==='PATCH'&&input.action==='cancel'&&UUID.test(input.id||'')&&input.id===created.saleIds[0],
        'Only the first sale created in this run may be cancelled.');return;
    }
    ensure(input.module==='cash','Only explicitly allowed synthetic operations may be written.');
    ensure(method === 'POST' && ['open', 'movement', 'close'].includes(input.action), 'Only explicit cash actions are allowed.');
    if (input.action === 'close') ensure(created.sessionIds.includes(input.sessionId), 'Only a newly opened session may be closed.');
    if (input.action === 'movement') ensure(String(input.reference || '').startsWith(runId), 'Every synthetic movement requires the run reference.');
  }

  async function request(method, endpoint, options, label) {
    currentStep = label; guard(method, endpoint, options);
    let result;
    try { result = await owner.request(method, endpoint, options); }
    catch (_) {
      if (method !== 'GET') uncertainWrites.push({ method, endpoint, label, reason: 'transport-error; no retry' });
      throw new QaFailure(label, { transportError: true });
    }
    if (method !== 'GET' && result.status >= 500) uncertainWrites.push({ method, endpoint, label, status: result.status, reason: 'server error; mutation may have committed; no retry' });
    const input = options?.body || {};
    if (endpoint === ERP && method === 'POST' && input.module === 'branches') {
      const branch = result.data?.branch;
      if (UUID.test(branch?.id || '') && branch.business_id === fixture.businessId && branch.code === code) created.branchId = branch.id;
    }
    if (endpoint === ERP && method === 'POST' && input.module === 'cash') {
      const session = result.data?.session, movement = result.data?.movement;
      if (input.action === 'open' && UUID.test(session?.id || '') && session.business_id === fixture.businessId && session.branch_id === created.branchId && !created.sessionIds.includes(session.id)) created.sessionIds.push(session.id);
      if (UUID.test(movement?.id || '') && movement.business_id === fixture.businessId && movement.branch_id === created.branchId && !created.movementIds.includes(movement.id)) created.movementIds.push(movement.id);
    }
    if(endpoint===ERP&&method==='POST'&&input.module==='products'){
      const product=result.data?.product;
      if(UUID.test(product?.id||'')&&product.business_id===fixture.businessId&&product.sku===runId)created.productId=product.id;
    }
    if(endpoint===ERP&&method==='POST'&&input.module==='inventory'&&result.status===201)created.inventorySeeded=true;
    if(endpoint===ERP&&method==='POST'&&input.module==='sales'&&result.status===201&&UUID.test(result.data?.saleId||'')){
      created.saleIds.push(result.data.saleId);
    }
    return result;
  }
  async function expect(method, endpoint, options, expected, label) {
    const result = await request(method, endpoint, options, label);
    ensure(result.status === expected && result.data && typeof result.data === 'object', label, { expectedStatus: expected, actualStatus: result.status });
    record(label); return result.data;
  }
  const post = (payload, expected, label) => expect('POST', ERP, { body: { module: 'cash', branchId: created.branchId, ...payload } }, expected, label);
  const open = async label => {
    const data = await post({ action: 'open', openingAmount: 0 }, 201, label);
    ensure(created.sessionIds.includes(data.session?.id), 'Opened cash session did not belong to the new QA branch.');
    return data.session.id;
  };
  const movement = (method, reference) => ({ action: 'movement', movementType: 'income', amount: 100, category: 'Prueba aislada', description: runId, paymentMethod: method, reference: runId + reference });
  const readCash = label => expect('GET', ERP, { query: { module: 'cash', branchId: created.branchId } }, 200, label);

  try {
    await expect('POST', '/api/auth/login', { body: fixture.users.owner }, 200, 'synthetic owner login');
    const me = await expect('GET', '/api/auth/me', {}, 200, 'synthetic owner identity');
    ensure(me.authenticated === true && me.user?.role === 'admin' && me.user.isPlatformAdmin === false && me.user.businessId === fixture.businessId && me.user.active === true && me.user.license?.valid === true,
      'Authenticated owner does not match the isolated synthetic tenant.');
    verifiedOwner = true;
    const branch = await expect('POST', ERP, { body: { module: 'branches', code, name: runId, address: 'QA aislada; sin operaciones reales' } }, 201, 'create exactly one isolated cash-test branch');
    ensure(branch.branch?.id === created.branchId && ![fixture.branches.a, fixture.branches.b].includes(created.branchId), 'The test must not reuse a fixture branch.');
    const initial = await readCash('new branch has no cash sessions');
    ensure(Array.isArray(initial.sessions) && initial.sessions.length === 0 && Array.isArray(initial.movements) && initial.movements.length === 0, 'New QA branch was not empty.');

    const transferSession = await open('open transfer-only test session');
    const transfer = await request('POST', ERP, { body: { module: 'cash', branchId: created.branchId, ...movement('Transferencia', '-transfer') } }, 'record a synthetic transfer');
    ensure([201, 400].includes(transfer.status), 'Transfer must be recorded separately from physical cash or explicitly rejected.', { actualStatus: transfer.status });
    const transferClosed = await post({ action: 'close', sessionId: transferSession, closingAmount: 0 }, 200, 'close transfer-only session with zero physical cash');
    evidence.transfer = { status: transfer.status, expected: Number(transferClosed.session?.expected_amount), difference: Number(transferClosed.session?.difference) };
    equalMoney(transferClosed.session?.expected_amount, 0, 'A transfer must not increase expected physical cash.');
    equalMoney(transferClosed.session?.difference, 0, 'Transfer-only session must have no physical cash difference.');
    record('transfer does not create a false physical-cash shortage');

    const cashSession = await open('open cash-income test session');
    await post(movement('Efectivo', '-cash'), 201, 'record physical cash income of 100');
    const cashClosed = await post({ action: 'close', sessionId: cashSession, closingAmount: 100 }, 200, 'close physical cash session with count of 100');
    evidence.cash = { expected: Number(cashClosed.session?.expected_amount), difference: Number(cashClosed.session?.difference) };
    equalMoney(cashClosed.session?.expected_amount, 100, 'Cash income must increase expected cash by 100.');
    equalMoney(cashClosed.session?.difference, 0, 'Matching physical cash count must have zero difference.');
    record('physical cash is included exactly once in the closing balance');

    const raceSession = await open('open a new session for one concurrent movement-close attempt');
    concurrencyAttempts++;
    const concurrent = await Promise.allSettled([
      request('POST', ERP, { body: { module: 'cash', branchId: created.branchId, ...movement('Efectivo', '-concurrent') } }, 'concurrent cash movement'),
      request('POST', ERP, { body: { module: 'cash', branchId: created.branchId, action: 'close', sessionId: raceSession, closingAmount: 0 } }, 'concurrent cash close')
    ]);
    ensure(concurrent.every(result => result.status === 'fulfilled'), 'Concurrent transport failed; no request will be retried.');
    const [racedMovement, racedClose] = concurrent.map(result => result.value);
    ensure(racedClose.status === 200 && [201, 409].includes(racedMovement.status), 'Unexpected concurrent operation result.', { movementStatus: racedMovement.status, closeStatus: racedClose.status });
    const final = await readCash('read final cash balance after concurrent operations');
    ensure(final.sessions.every(row => row.branch_id === created.branchId) && final.movements.every(row => row.branch_id === created.branchId), 'A cash row from another branch leaked.');
    const stored = final.sessions.find(row => row.id === raceSession);
    ensure(stored?.status === 'closed', 'Concurrent close did not leave the new session closed.');
    const rows = final.movements.filter(row => row.cash_session_id === raceSession);
    const cashRows = rows.filter(row => ['efectivo', 'cash'].includes(String(row.payment_method || 'Efectivo').trim().toLowerCase()));
    const net = cashRows.reduce((sum, row) => sum + (row.movement_type === 'income' ? 1 : -1) * money(row.amount, 'Concurrent movement amount'), 0);
    const operationRows = rows.filter(row => row.reference === runId + '-concurrent');
    ensure(operationRows.length === (racedMovement.status === 201 ? 1 : 0), 'Concurrent movement response differs from persisted rows.');
    evidence.concurrent = { movementStatus: racedMovement.status, closeStatus: racedClose.status, persistedCashNet: net, expected: Number(stored.expected_amount), difference: Number(stored.difference) };
    equalMoney(stored.expected_amount, net, 'Closed balance must include every successfully persisted cash movement.');
    equalMoney(stored.difference, -net, 'Concurrent closing difference must match its counted amount and persisted movements.');
    record('observed concurrent movement-close interleaving preserves the closed balance');
    await post(movement('Efectivo', '-after-close-negative'), 409, 'a new movement after closing is rejected');

    const salesSession=await open('open a new session for concurrent sale creation and cancellation');
    await expect('POST',ERP,{body:{module:'products',branchId:created.branchId,name:runId+'-product',sku:runId,salePrice:100,costPrice:25,unit:'unidad'}},201,'create a new synthetic product for the stock and cash race');
    ensure(UUID.test(created.productId||''),'Synthetic product identity was not returned by this execution.');
    await expect('POST',ERP,{body:{module:'inventory',branchId:created.branchId,productId:created.productId,movementType:'entry',quantity:10,unitCost:25,reference:runId+'-seed'}},201,'seed ten units of only the new product in the new branch');
    const salePayload=quantity=>({module:'sales',branchId:created.branchId,paymentMethod:'Efectivo',discount:0,notes:runId,
      items:[{productId:created.productId,description:runId+'-product',quantity,unitPrice:100}]});
    const firstSale=await expect('POST',ERP,{body:salePayload(1)},201,'create the synthetic sale that will be cancelled');
    ensure(firstSale.saleId===created.saleIds[0],'Only the sale created by this run may be cancelled.');
    concurrencyAttempts++;
    const salesRace=await Promise.allSettled([
      request('POST',ERP,{body:salePayload(2)},'concurrent creation of a second synthetic sale'),
      request('PATCH',ERP,{body:{module:'sales',branchId:created.branchId,id:firstSale.saleId,action:'cancel'}},'concurrent cancellation of the first synthetic sale')
    ]);
    ensure(salesRace.every(result=>result.status==='fulfilled'),'Concurrent sale transport failed; no mutation will be retried.');
    const [newSale,cancelledSale]=salesRace.map(result=>result.value);
    ensure(newSale.status===201&&cancelledSale.status===200,'Concurrent sale creation/cancellation must both complete without a deadlock or retry.',{saleStatus:newSale.status,cancelStatus:cancelledSale.status});
    const inventory=await expect('GET',ERP,{query:{module:'inventory',branchId:created.branchId}},200,'read stock after concurrent sale creation and cancellation');
    const product=inventory.products?.find(row=>row.id===created.productId);
    ensure(product&&inventory.movements?.every(row=>row.branch_id===created.branchId),'Concurrent stock verification leaked a branch or lost the product.');
    equalMoney(product.stock,8,'Ten units minus the surviving two-unit sale must leave eight units.');
    const sales=await expect('GET',ERP,{query:{module:'sales',branchId:created.branchId}},200,'read both sale states after concurrent operations');
    ensure(sales.sales?.length===2&&sales.sales.every(row=>row.branch_id===created.branchId&&created.saleIds.includes(row.id)), 'Only the two new sales may exist in the isolated branch.');
    ensure(sales.sales.find(row=>row.id===firstSale.saleId)?.status==='cancelled'&&sales.sales.find(row=>row.id===newSale.data.saleId)?.status==='completed', 'Concurrent sale states are inconsistent.');
    const saleCash=await readCash('read cash movements after concurrent sale creation and cancellation');
    const saleMovements=saleCash.movements.filter(row=>row.cash_session_id===salesSession);
    ensure(saleMovements.length===3&&saleMovements.every(row=>row.branch_id===created.branchId&&[firstSale.saleNumber,newSale.data.saleNumber].includes(row.reference)), 'Each sale and its refund must be recorded exactly once in the new session.');
    const salesNet=saleMovements.reduce((sum,row)=>sum+(row.movement_type==='income'?1:-1)*money(row.amount,'Sale cash amount'),0);
    equalMoney(salesNet,200,'Concurrent sale/refund cash must equal the surviving sale.');
    const salesClosed=await post({action:'close',sessionId:salesSession,closingAmount:200},200,'close the sale-race session with the surviving sale amount');
    equalMoney(salesClosed.session?.expected_amount,200,'The closed balance must include both sales and one refund.');
    equalMoney(salesClosed.session?.difference,0,'Concurrent sales and refunds must not create a false cash difference.');
    evidence.salesConcurrent={saleStatus:newSale.status,cancelStatus:cancelledSale.status,stock:Number(product.stock),cashMovementCount:saleMovements.length,persistedCashNet:salesNet,expected:Number(salesClosed.session.expected_amount),difference:Number(salesClosed.session.difference)};
    record('observed concurrent sale-create/cancel interleaving preserves stock and cash exactly once');
  } catch (error) {
    failure = error; failedStep = currentStep;
  } finally {
    if (owner.cookies.size) {
      try { await expect('POST', '/api/auth/logout', {}, 200, 'synthetic owner logout'); }
      catch (error) { if (!failure) failure = error; }
    }
  }
  const summary = { runId, origin: base.origin, result: failure ? 'failed' : 'passed', passedChecks: passed.length, requestCount: requests.length, syntheticRecords: created, evidence, uncertainWrites, lastRequests: requests.slice(-12), concurrencyAttempts };
  if (failure) { summary.failure = failure.message; summary.failureDetails = failure.details || {}; summary.failedStep = failedStep || currentStep; process.exitCode = 1; }
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  ensure(args.length <= 1 && args.every(value => ['--plan', '--validate', '--run'].includes(value)), 'Use one of --plan, --validate or --run.');
  if (!args.length || args[0] === '--plan') { process.stdout.write(JSON.stringify(plan(), null, 2) + '\n'); return; }
  const { fixture, base } = loadFixture(); validate(fixture, base);
  if (args[0] === '--validate') { process.stdout.write('Private isolated fixture validated. No HTTP requests were sent.\n'); return; }
  await run(fixture, base);
}
if (require.main === module) main().catch(error => { process.stderr.write(error.message + '\n'); process.exitCode = 1; });
module.exports = { plan, validate, run };
