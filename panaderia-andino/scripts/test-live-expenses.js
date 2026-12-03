#!/usr/bin/env node
'use strict';

// HTTP writes are restricted to two newly-created branches of an explicitly
// isolated synthetic fixture. Replays are deliberate idempotency assertions.
// No existing branch, expense, cash session or legacy app_state is changed.
const crypto=require('node:crypto');
const {Client,loadFixture}=require('./test-live-roles');
const {localDate}=require('../lib/business-expenses');
const ORIGIN='http://127.0.0.1:4317',ERP='/api/business/erp';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
class QaFailure extends Error{constructor(message,details={}){super(message);this.details=details;}}
function ensure(value,message,details){if(!value)throw new QaFailure(message,details);}
function equal(actual,expected,message){ensure(Number(actual)===expected,message,{actual:Number(actual),expected});}
function validate(fixture,base){
  ensure(base.origin===ORIGIN,'Only the isolated loopback QA origin is allowed.');
  ensure(fixture.safety?.environment==='isolated-test'&&fixture.safety.targetOrigin===base.origin&&fixture.safety.allowSyntheticWrites===true,'Explicit isolated synthetic-write fixture is required.');
  ensure(UUID.test(fixture.businessId||'')&&typeof fixture.users?.owner?.email==='string'&&typeof fixture.users.owner.password==='string','Synthetic business and private owner fixture are required.');
}
function plan(){return {origin:ORIGIN,usage:'BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=<private fixture> node scripts/test-live-expenses.js --run',default:'No network; --validate only checks fixture safeguards.',
  preconditions:'Independently verify isolated DB and owner branches/cash/reports modules before --run.',
  checks:['all-or-nothing mixed payment batch without open cash','historical cash affects accounting month but no cash session','future/current-cash dates validated','noncash expenses without open cash','cash-only physical outflow','identical/concurrent replay exactly once','same key with altered payload/branch rejected','branch-scoped details and reports','replay after cash close','cash-close race uses fresh balance','legacy app_state remains unchanged'],
  mutations:'Exactly two labelled synthetic branches, up to two new cash sessions, and synthetic expense batches only in branch A; no deletions. Intentional replays use the exact same request UUID.',noExistingRecordWrites:true,noAutomaticRetries:true};}

async function run(fixture,base){
  validate(fixture,base);
  const runId='QA-EXP-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(3).toString('hex').toUpperCase();
  const requests=[],passed=[],uncertainWrites=[],created={branches:[],sessionIds:[],requestIds:[]};
  const owner=new Client('synthetic-expense-owner',base,requests),today=localDate(),currentMonth=today.slice(0,7);
  const previous=new Date(today+'T12:00:00Z');previous.setUTCMonth(previous.getUTCMonth()-1,1);
  const historical=previous.toISOString().slice(0,10),priorMonth=historical.slice(0,7);
  const future=new Date(today+'T12:00:00Z');future.setUTCDate(future.getUTCDate()+2);
  let verified=false,step='initialization',failedStep,failure;
  const record=label=>{passed.push(label);process.stdout.write('PASS '+label+'\n');};
  function guard(method,endpoint,options={}){
    ensure(new URL(endpoint,base).origin===ORIGIN,'Request cannot leave the isolated origin.');
    ensure(method!=='DELETE','Deletion is not allowed.');
    if(endpoint==='/api/auth/login'){ensure(method==='POST'&&options.body?.email===fixture.users.owner.email,'Only synthetic owner login is allowed.');return;}
    if(endpoint==='/api/auth/me'&&method==='GET'||endpoint==='/api/auth/logout'&&method==='POST')return;
    ensure(verified,'Owner identity must be pinned before operations.');
    if(endpoint==='/api/data'){ensure(method==='GET','Legacy app_state is read-only.');return;}
    ensure(endpoint===ERP,'Only ERP requests are allowed.');
    const input=method==='GET'?options.query||{}:options.body||{};
    if(input.module==='branches'&&method==='POST'){
      ensure(created.branches.length<2&&input.name===runId+'-'+(created.branches.length?'B':'A')&&String(input.code).startsWith('QE-'),'Only the two newly labelled branches may be created.');return;
    }
    ensure(created.branches.includes(input.branchId),'Requests must use a branch created by this execution.');
    if(method==='GET'){ensure(['cash','reports'].includes(input.module),'Only cash and reports may be read.');return;}
    ensure(method==='POST'&&input.module==='cash'&&['open','close','expenses_batch'].includes(input.action),'Only explicit cash actions may be written.');
    if(input.action==='open')ensure(input.branchId===created.branches[0]&&created.sessionIds.length<2,'Only new branch A cash sessions may be opened.');
    if(input.action==='close')ensure(input.branchId===created.branches[0]&&created.sessionIds.includes(input.sessionId),'Only a newly created cash session may be closed.');
    if(input.action==='expenses_batch')ensure(created.requestIds.includes(input.requestId)&&input.items.every(item=>item.description.startsWith(runId)),'Every expense must use a request and label created by this execution.');
  }
  async function request(method,endpoint,options,label){
    step=label;guard(method,endpoint,options);let result;
    try{result=await owner.request(method,endpoint,options);}catch(_){if(method!=='GET')uncertainWrites.push({label,reason:'transport-error; stopped without retry'});throw new QaFailure(label,{transportError:true});}
    if(method!=='GET'&&result.status>=500)uncertainWrites.push({label,status:result.status,reason:'server error; stopped without retry'});
    const input=options?.body||{};
    if(endpoint===ERP&&method==='POST'&&input.module==='branches'&&result.status===201){const branch=result.data?.branch;ensure(UUID.test(branch?.id||'')&&branch.business_id===fixture.businessId,'Created branch belongs to the wrong tenant.');created.branches.push(branch.id);}
    if(endpoint===ERP&&method==='POST'&&input.action==='open'&&result.status===201){const session=result.data?.session;ensure(UUID.test(session?.id||'')&&session.business_id===fixture.businessId&&session.branch_id===created.branches[0],'Created cash session is out of scope.');created.sessionIds.push(session.id);}
    return result;
  }
  async function expect(method,endpoint,options,status,label){const result=await request(method,endpoint,options,label);ensure(result.status===status,label,{expectedStatus:status,actualStatus:result.status,code:result.data?.code});record(label);return result.data;}
  function batch(items){const requestId=crypto.randomUUID();created.requestIds.push(requestId);return{module:'cash',action:'expenses_batch',branchId:created.branches[0],requestId,items};}
  function item(label,amount,payment='Efectivo',cashMode='current',date=today){return{description:runId+' '+label,category:'QA Gastos',amount,payment,cashMode,date};}
  const cash=label=>expect('GET',ERP,{query:{module:'cash',branchId:created.branches[0]}},200,label);
  const reports=label=>expect('GET',ERP,{query:{module:'reports',branchId:created.branches[0]}},200,label);
  const post=(payload,status,label)=>expect('POST',ERP,{body:payload},status,label);
  const reportAmount=(data,month)=>Number(data.months?.find(row=>row.month===month)?.expenses||0);
  try{
    await expect('POST','/api/auth/login',{body:{email:fixture.users.owner.email,password:fixture.users.owner.password}},200,'synthetic owner login');
    const me=await expect('GET','/api/auth/me',{},200,'read authenticated synthetic owner');
    const identity=me.user||me;ensure(identity.businessId===fixture.businessId&&identity.role==='admin'&&identity.email.toLowerCase()===fixture.users.owner.email.toLowerCase()&&!identity.isPlatformAdmin,'Unexpected authenticated owner identity.');verified=true;record('owner identity pinned to isolated tenant');
    const before=await expect('GET','/api/data',{},200,'read legacy app_state before expense tests');
    const legacyDigest=crypto.createHash('sha256').update(JSON.stringify(before.data)).digest('hex');
    for(const suffix of ['A','B'])await post({module:'branches',name:runId+'-'+suffix,code:'QE-'+crypto.createHash('sha256').update(runId).digest('hex').slice(0,12)+'-'+suffix},201,'create new isolated branch '+suffix);
    const rejected=batch([item('no-cash-transfer',10,'Transferencia'),item('no-cash-cash',100)]);
    const closed=await post(rejected,409,'closed cash rejects the entire mixed batch');ensure(closed.code==='EXPENSE_CASH_CLOSED','Closed cash returned the wrong error.');
    let state=await cash('read state after rejected mixed batch');ensure(state.expenses.length===0&&state.movements.length===0,'A failed mixed batch must not leave partial expenses.');record('no financial or cash row from rejected batch');
    await post(batch([item('wrong-cash-date',15,'Efectivo','current',historical)]),400,'current cash rejects a historical date');
    await post(batch([item('future-date',15,'Transferencia','none',future.toISOString().slice(0,10))]),400,'paid expense rejects a future date');
    await post(batch([item('historical',30,'Efectivo','historical',historical)]),201,'explicit historical cash saves without open cash');
    await post(batch([item('noncash',200,'Transferencia')]),201,'transfer expense saves without open cash');
    state=await cash('read noncash and historical ledger');ensure(state.movements.length===0&&state.expenses.length===2&&state.expenses.some(e=>e.cash_mode==='historical'),'Historical/noncash expenses must not make physical cash movements.');record('historical and transfer entries stay out of physical cash');
    let report=await reports('read historical accounting months');equal(reportAmount(report,priorMonth),30,'Historical amount belongs to its selected accounting month.');equal(reportAmount(report,currentMonth),200,'Current transfer belongs to current month.');record('reports honor each expense accounting date');
    const first=await post({module:'cash',action:'open',branchId:created.branches[0],openingAmount:1000},201,'open new cash with 1000');
    const mixed=batch([item('mixed-cash',100),item('mixed-transfer',50,'Transferencia'),item('mixed-card',30,'Tarjeta'),item('mixed-qr',20,'QR')]);
    const saved=await post(mixed,201,'save four-method expense batch');equal(saved.saved,4,'All four expense entries must be saved.');equal(saved.cashMovements,1,'Only cash creates a physical movement.');record('four payments create exactly one physical outflow');
    const replay=await post(mixed,200,'replay confirmed batch without adding entries');ensure(replay.replayed&&JSON.stringify(replay.entries.map(e=>e.id).sort())===JSON.stringify(saved.entries.map(e=>e.id).sort()),'Replay must return the same entry IDs.');record('replay returns the original receipt');
    await post({...mixed,items:[{...mixed.items[0],amount:101},...mixed.items.slice(1)]},409,'changed payload cannot reuse the same request UUID');
    await post({...mixed,branchId:created.branches[1]},409,'same request cannot move to another branch');
    const concurrent=batch([item('concurrent-replay',40)]);
    const pair=await Promise.all([request('POST',ERP,{body:concurrent},'concurrent expense original'),request('POST',ERP,{body:concurrent},'concurrent expense replay')]);
    ensure(pair.map(r=>r.status).sort().join(',')==='200,201'&&pair[0].data.entries[0].id===pair[1].data.entries[0].id,'Concurrent equal requests must commit once and return identical IDs.');record('concurrent matching requests record one expense');
    state=await cash('read expenses after all idempotency cases');equal(state.expenses.length,7,'Exactly seven financial expenses must exist.');equal(state.movements.length,2,'Exactly two current cash expenses must exist.');ensure(state.expenses.every(e=>e.business_id===fixture.businessId&&e.branch_id===created.branches[0]),'Expense read leaked scope.');record('ledger totals and branch identities remain exact');
    const other=await expect('GET',ERP,{query:{module:'cash',branchId:created.branches[1]}},200,'read branch B after blocked cross-branch reuse');ensure(other.expenses.length===0&&other.movements.length===0,'Branch B must stay empty.');record('other branch has no copied financial or cash rows');
    report=await reports('read current expense report');equal(reportAmount(report,currentMonth),440,'Current report counts each payment exactly once.');equal(report.months.find(row=>row.month===currentMonth).net_profit,-440,'New branch net result subtracts all current expenses once.');record('report totals include noncash and exclude duplicate retries');
    const close=await post({module:'cash',action:'close',branchId:created.branches[0],sessionId:first.session.id,closingAmount:860},200,'close cash after current cash expenses');equal(close.session.expected_amount,860,'Only 100 and 40 may reduce the opening 1000.');equal(close.session.difference,0,'Counted cash and expected cash must agree.');record('closing balance excludes transfer, card, QR and historical cash');
    await post(mixed,200,'confirmed request can be replayed after closing cash');
    await post(batch([item('historical-after-close',55,'Efectivo','historical',historical)]),201,'new historical expense after close leaves closed cash unchanged');
    state=await cash('read closed cash after historical entry');equal(state.sessions.find(s=>s.id===first.session.id).expected_amount,860,'Historical registration must not change a closed balance.');equal(state.movements.length,2,'Historical registration must not add physical movements.');record('historical entry never reopens or rewrites closed cash');
    const second=await post({module:'cash',action:'open',branchId:created.branches[0],openingAmount:500},201,'open second new cash for race test');
    const raceBatch=batch([item('close-race',25)]);
    const race=await Promise.all([request('POST',ERP,{body:raceBatch},'concurrent expense vs close'),request('POST',ERP,{body:{module:'cash',action:'close',branchId:created.branches[0],sessionId:second.session.id,closingAmount:500}},'concurrent close vs expense')]);
    ensure([201,409].includes(race[0].status)&&race[1].status===200,'Cash-close race failed unexpectedly.',{expenseStatus:race[0].status,closeStatus:race[1].status});
    state=await cash('read final state after cash-close race');const raceSaved=race[0].status===201,raceSession=state.sessions.find(s=>s.id===second.session.id);
    equal(raceSession.expected_amount,raceSaved?475:500,'Closing snapshot must include the expense if it committed.');equal(state.expenses.filter(e=>e.description===raceBatch.items[0].description).length,raceSaved?1:0,'Rejected expense race must not leave a financial row.');record('observed expense-close interleaving remains atomic and balanced');
    report=await reports('read final report totals');equal(reportAmount(report,currentMonth),raceSaved?465:440,'Final current-month report matches actual committed expenses.');equal(reportAmount(report,priorMonth),85,'Both historical expenses appear only in their accounting month.');record('final reports match observed atomic commits');
    const after=await expect('GET','/api/data',{},200,'read legacy app_state after expense tests');ensure(crypto.createHash('sha256').update(JSON.stringify(after.data)).digest('hex')===legacyDigest,'New expenses must not duplicate into or alter legacy app_state.');record('legacy data remains unchanged');
  }catch(error){failure=error;failedStep=step;}
  finally{if(owner.cookies.size){try{await expect('POST','/api/auth/logout',{},200,'synthetic owner logout');}catch(error){if(!failure)failure=error;}}}
  const summary={runId,origin:base.origin,result:failure?'failed':'passed',passedChecks:passed.length,requestCount:requests.length,syntheticRecords:created,uncertainWrites,lastRequests:requests.slice(-10)};
  if(failure){summary.failure=failure.message;summary.failureDetails=failure.details||{};summary.failedStep=failedStep||step;process.exitCode=1;}
  process.stdout.write(JSON.stringify(summary,null,2)+'\n');return summary;
}
async function main(){const args=process.argv.slice(2);ensure(args.length<=1&&args.every(arg=>['--plan','--validate','--run'].includes(arg)),'Use --plan, --validate or --run.');if(!args.length||args[0]==='--plan'){process.stdout.write(JSON.stringify(plan(),null,2)+'\n');return;}const {fixture,base}=loadFixture();validate(fixture,base);if(args[0]==='--validate'){process.stdout.write('Private isolated fixture validated. No HTTP requests sent.\n');return;}await run(fixture,base);}
if(require.main===module)main().catch(error=>{process.stderr.write(error.message+'\n');process.exitCode=1;});
module.exports={plan,validate,run};
