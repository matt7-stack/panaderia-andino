#!/usr/bin/env node
'use strict';

// Real, isolated HTTP coverage for catalogs, recipes and production. No retries
// or deletions. All modifications refer to records created in this execution.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Client, loadFixture } = require('./test-live-roles');
const ORIGIN = 'http://127.0.0.1:4317';
const ERP = '/api/business/erp';

async function run() {
  const { fixture, base } = loadFixture();
  assert.equal(base.origin, ORIGIN);
  assert.equal(fixture.features?.production, true, 'The private fixture must explicitly enable production.');
  const runId = 'QA-PRODUCTION-' + Date.now().toString(36) + '-' + crypto.randomBytes(3).toString('hex');
  const requests = [], passed = [], created = {}, uncertainWrites = [];
  const owner = new Client('synthetic-production-owner', base, requests);
  const a = fixture.branches.a, b = fixture.branches.b;
  let verified = false, currentStep = '', failure;
  const check = (ok, label) => { assert(ok, label); passed.push(label); console.log('PASS ' + label); };
  async function request(method, endpoint, options, expected, label) {
    currentStep = label;
    assert.equal(new URL(endpoint, base).origin, ORIGIN);
    assert(['GET', 'POST', 'PATCH'].includes(method));
    if (endpoint === ERP) {
      assert(verified, 'Pin the synthetic owner before ERP requests.');
      const input = method === 'GET' ? options.query : options.body;
      assert(['products','inventory','customers','suppliers','recipes','production'].includes(input.module));
      assert([a,b].includes(input.branchId));
      if (method === 'PATCH') assert(Object.values(created).includes(input.id), 'Only newly returned IDs may be modified.');
    } else assert(['/api/auth/login','/api/auth/me','/api/auth/logout'].includes(endpoint));
    let response;
    try { response = await owner.request(method, endpoint, options); }
    catch (_) { if (method !== 'GET') uncertainWrites.push({ method, label, reason: 'transport; no retry' }); throw new Error(label + ': transport failed'); }
    if (response.status >= 500 && method !== 'GET') uncertainWrites.push({ method, label, status: response.status, reason: 'server error; no retry' });
    check(response.status === expected, label + ' (HTTP ' + response.status + ', expected ' + expected + ')');
    return response.data;
  }
  const get = (module, branchId = a, label = module + ' read') => request('GET', ERP, {query:{module,branchId}}, 200, label);
  const post = (module, body, label, expected = 201) => request('POST', ERP, {body:{module,branchId:a,...body}}, expected, label);
  const patch = (module, body, label, expected = 200) => request('PATCH', ERP, {body:{module,branchId:a,...body}}, expected, label);
  const stock = async (branch, ingredient, output, label) => {
    const data = await get('inventory', branch, label + ' read');
    check(Number(data.products.find(p=>p.id===created.ingredient)?.stock) === ingredient && Number(data.products.find(p=>p.id===created.output)?.stock) === output, label);
  };
  try {
    await request('POST', '/api/auth/login', {body:fixture.users.owner}, 200, 'owner login');
    const me = await request('GET', '/api/auth/me', {}, 200, 'owner identity');
    check(me.authenticated === true && me.user?.businessId === fixture.businessId && me.user.role === 'admin' && me.user.isPlatformAdmin === false && me.user.license?.valid === true, 'owner belongs to the isolated fixture');
    verified = true;
    for (const [module, key] of [['customers','customer'],['suppliers','supplier']]) {
      const item = (await post(module,{name:runId+' '+key},'create synthetic '+key))[key];
      assert.equal(item.business_id, fixture.businessId); created[key] = item.id;
      await patch(module,{id:item.id,name:runId+' edited '+key,phone:'QA-only'},'edit synthetic '+key);
      const data = await get(module);
      check(data[module].some(row=>row.id===item.id && row.name===runId+' edited '+key && row.phone==='QA-only'),key+' edit persisted');
    }
    for (const [key, cost] of [['ingredient',2],['output',0]]) {
      const data = await post('products',{name:runId+' '+key,sku:runId+'-'+key,costPrice:cost,salePrice:10},'create '+key+' product');
      assert.equal(data.product.business_id, fixture.businessId); created[key] = data.product.id;
    }
    await post('inventory',{productId:created.ingredient,movementType:'entry',quantity:20,unitCost:2,reference:runId},'stock synthetic ingredients');
    const recipe = await post('recipes',{name:runId,productId:created.output,yieldQuantity:2,ingredients:[{productId:created.ingredient,quantity:4,unit:'unidad'}]},'create recipe and ingredient atomically');
    assert(recipe.recipeId); created.recipe = recipe.recipeId;
    const recipes = await get('recipes');
    check(recipes.recipes.some(row=>row.id===created.recipe && row.ingredients.length===1 && row.ingredients[0].product_id===created.ingredient),'recipe contains its ingredient');
    await patch('recipes',{id:created.recipe,instructions:'QA-only instructions'},'edit synthetic recipe');
    const batch = (await post('production',{recipeId:created.recipe,plannedQuantity:4,notes:runId},'plan production batch')).batch;
    assert.equal(batch.business_id, fixture.businessId); assert.equal(batch.branch_id,a); created.batch = batch.id;
    const other = await get('production',b,'other branch production');
    check(!other.batches.some(row=>row.id===created.batch),'production batch stays in its branch');
    await patch('production',{id:created.batch,branchId:b,action:'complete',producedQuantity:3,wasteQuantity:1},'other branch cannot complete batch',404);
    await patch('production',{id:created.batch,status:'in_progress'},'start production batch');
    await patch('production',{id:created.batch,action:'complete',producedQuantity:3,wasteQuantity:1},'complete production with waste');
    await stock(a,12,3,'production consumes eight ingredients and yields three units');
    await stock(b,0,0,'production leaves other branch stock unchanged');
    const products = await get('products');
    check(Math.abs(Number(products.products.find(p=>p.id===created.output)?.cost_price)-16/3)<0.01,'produced unit cost includes wasted ingredients');
    await patch('production',{id:created.batch,action:'complete',producedQuantity:3,wasteQuantity:1},'repeat completion is rejected',404);
    await stock(a,12,3,'repeat completion cannot duplicate inventory');
    const insufficient = (await post('production',{recipeId:created.recipe,plannedQuantity:100,notes:runId},'plan insufficient-stock batch')).batch;
    created.insufficientBatch = insufficient.id;
    await patch('production',{id:created.insufficientBatch,action:'complete',producedQuantity:100,wasteQuantity:0},'insufficient ingredients reject completion',409);
    await stock(a,12,3,'rejected completion preserves inventory');
    await patch('production',{id:created.insufficientBatch,status:'cancelled'},'cancel only the new planned batch');
    const final = await get('production');
    check(final.batches.some(row=>row.id===created.batch && row.status==='completed') && final.batches.some(row=>row.id===created.insufficientBatch && row.status==='cancelled'),'production statuses persisted');
  } catch (error) { failure = {step:currentStep,message:error.message}; }
  finally {
    if(owner.cookies.size) { try { await request('POST','/api/auth/logout',{},200,'owner logout'); } catch(error){ if(!failure)failure={step:'logout',message:error.message}; } }
  }
  console.log(JSON.stringify({runId,origin:base.origin,result:failure?'failed':'passed',passedChecks:passed.length,requestCount:requests.length,syntheticRecords:created,uncertainWrites,failure,lastRequests:requests.slice(-8)},null,2));
  if(failure)process.exitCode=1;
}
if(process.argv[2] === '--run') run().catch(error=>{console.error(error.message);process.exitCode=1;});
else console.log('No network. Use --run with the guarded private fixture, production feature enabled, and loopback isolated QA server. Creates only synthetic catalogs, products, recipe and two production batches. No deletions or write retries.');
