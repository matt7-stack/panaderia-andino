'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {test} = require('node:test');
const expenses = require('../lib/business-expenses');
const {isOrderIncome} = require('../lib/order-income');
const BUSINESS='10000000-0000-4000-8000-000000000001',OTHER_BUSINESS='10000000-0000-4000-8000-000000000002';
const BRANCH='20000000-0000-4000-8000-000000000001',OTHER_BRANCH='20000000-0000-4000-8000-000000000002';
const USER='30000000-0000-4000-8000-000000000001',REQUEST='40000000-0000-4000-8000-000000000001';
const root=path.join(__dirname,'..'),apiSource=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const row=(change={})=>({date:'2026-12-03',description:'Harina',category:'Materia prima',amount:100,payment:'Efectivo',cashMode:'current',...change});
const input=(items=[row()])=>({requestId:REQUEST,items});
const prepare=(items,branch=BRANCH,business=BUSINESS)=>expenses.prepareBatch(business,branch,input(items));
function between(source,start,end){const a=source.indexOf(start),b=source.indexOf(end,a+start.length);assert(a>=0&&b>a);return source.slice(a,b);}

test('normalization makes stable receipts and separates tenant identities',()=>{
  const batch=prepare([row({description:' Harina ',payment:'cash'})]);
  assert.deepEqual(batch.records,prepare().records);
  assert.equal(batch.records[0].id,prepare([row({amount:101})]).records[0].id,'The same request slot must collide even when its amount changes.');
  assert.notEqual(batch.reference,prepare([row({amount:101})]).reference);
  assert.equal(batch.records[0].id,prepare(undefined,OTHER_BRANCH).records[0].id,'Changing branch cannot bypass the request identity.');
  assert.notEqual(batch.reference,prepare(undefined,OTHER_BRANCH).reference);
  assert.notEqual(batch.records[0].id,prepare(undefined,BRANCH,OTHER_BUSINESS).records[0].id);
  assert.equal(new Set(prepare([row(),row()]).records.map(item=>item.id)).size,2,'Two intentionally identical rows are separate expenses in one batch.');
});

test('invalid calendar dates, amounts, scope and payment methods fail before SQL',()=>{
  const invalid=[row({date:'2026-02-29'}),row({date:'2026-04-31'}),row({date:'1899-12-31'}),row({amount:0}),row({amount:1.5}),row({amount:1e12}),row({amount:'NaN'}),row({payment:'cheque'}),row({cashMode:undefined}),row({description:' '}),row({category:'x'.repeat(81)}),null];
  for(const value of invalid)assert.throws(()=>prepare([value]),error=>error.code==='EXPENSE_INVALID');
  for(const value of [[],Array(251).fill(row())])assert.throws(()=>prepare(value),error=>error.code==='EXPENSE_INVALID');
  assert.throws(()=>expenses.prepareBatch(BUSINESS,'all',input()),error=>error.code==='EXPENSE_SCOPE_REQUIRED');
  assert.throws(()=>expenses.prepareBatch(BUSINESS,BRANCH,{...input(),requestId:'duplicate'}),error=>error.code==='EXPENSE_SCOPE_REQUIRED');
  assert.doesNotThrow(()=>prepare([row({date:'2024-02-29'})]));
});

test('expense input rejects ambiguous coercions and preserves decimal integer strings',()=>{
  for(const amount of [true,false,[100],{value:100},'0x64','1e2','100.0','',null,undefined]){
    assert.throws(()=>prepare([row({amount})]),error=>error.code==='EXPENSE_INVALID');
  }
  for(const payment of [['Efectivo'],true,{name:'Efectivo'}]){
    assert.throws(()=>prepare([row({payment})]),error=>error.code==='EXPENSE_INVALID');
  }
  for(const value of [[REQUEST],{id:REQUEST}]){
    assert.throws(()=>expenses.prepareBatch(BUSINESS,BRANCH,{...input(),requestId:value}),error=>error.code==='EXPENSE_SCOPE_REQUIRED');
  }
  assert.throws(()=>expenses.prepareBatch([BUSINESS],BRANCH,input()),error=>error.code==='EXPENSE_SCOPE_REQUIRED');
  assert.throws(()=>expenses.prepareBatch(BUSINESS,[BRANCH],input()),error=>error.code==='EXPENSE_SCOPE_REQUIRED');
  assert.equal(prepare([row({amount:' 100 '})]).total,100);
});

test('only current cash rows require physical cash and the day follows Paraguay',()=>{
  const batch=prepare([row(),row({cashMode:'historical'}),row({payment:'Transferencia'}),row({payment:'Tarjeta'}),row({payment:'QR'})]);
  assert.equal(batch.cashCount,1);assert.equal(batch.historicalCount,1);assert.equal(batch.total,500);
  assert.deepEqual(batch.items.slice(2).map(item=>item.cashMode),['none','none','none']);
  assert.equal(expenses.localDate(new Date('2026-01-01T01:59:00Z')),'2025-12-31');
  assert.equal(expenses.localDate(new Date('2026-01-01T03:01:00Z')),'2026-01-01');
});

function sqlReceipt(code='created',error){
  const batch=prepare();let statements=[];
  const sql=(parts,...values)=>({text:parts.map((part,index)=>part+(index<values.length?'$'+(index+1):'')).join(''),values});
  sql.transaction=async queries=>{statements=queries;if(error)throw error;return [[],[{code,entries:code==='created'||code==='replayed'?[{id:batch.records[0].id}]:[],cash_count:1}]];};
  return {sql,batch,get statements(){return statements;}};
}

test('receipt processing uses one transaction, a prior mutex and the locked cash session',async()=>{
  const h=sqlReceipt();const saved=await expenses.saveBatch(h.sql,USER,h.batch,'2026-12-03');
  assert.equal(saved.saved,1);assert.equal(saved.cashMovements,1);assert.equal(saved.replayed,false);
  assert.equal(h.statements.length,2);assert.match(h.statements[0].text,/pg_advisory_xact_lock/);
  assert(h.statements[0].values[0].includes(BUSINESS)&&h.statements[0].values[0].includes(REQUEST));
  assert.match(h.statements[1].text,/public\.app_cash_day_session\(/);
  assert.match(h.statements[1].text,/FROM inserted e JOIN incoming i ON i.id=e.id CROSS JOIN session WHERE i.cash_mode='current'/);
  assert.match(h.statements[1].text,/FROM incoming i,gate WHERE gate.code='created'/);
  assert(h.statements[1].text.indexOf('WHEN state.count > 0')<h.statements[1].text.indexOf("THEN 'cash_date'"),'Confirmed replays are evaluated before date/cash preconditions.');
});

test('the API returns existing receipts and useful errors without disguising DB failures',async()=>{
  const replay=sqlReceipt('replayed');assert.equal((await expenses.saveBatch(replay.sql,USER,replay.batch)).replayed,true);
  for(const [code,expected] of [['conflict','EXPENSE_IDEMPOTENCY_CONFLICT'],['cash_closed','EXPENSE_CASH_CLOSED'],['cash_date','EXPENSE_CASH_DATE'],['future_date','EXPENSE_FUTURE_DATE']]){
    const h=sqlReceipt(code);await assert.rejects(expenses.saveBatch(h.sql,USER,h.batch),error=>error.code===expected);
  }
  const inaccessible=sqlReceipt('',Object.assign(new Error('PK conflict'),{code:'23505'}));
  await assert.rejects(expenses.saveBatch(inaccessible.sql,USER,inaccessible.batch),error=>error.code==='EXPENSE_IDEMPOTENCY_CONFLICT');
  const denied=sqlReceipt('',Object.assign(new Error('RLS denied'),{code:'42501'}));
  await assert.rejects(expenses.saveBatch(denied.sql,USER,denied.batch),error=>error.code==='42501');
});

function routeHarness({role='admin',permissions={},requestedBranch=BRANCH,canOperate=true,licensed=true}={}){
  const route=between(apiSource,"    if (path === '/api/business/erp') {","    if (path === '/api/business/employee-data') {");
  const writes=[];
  const sql=async(parts,...values)=>{
    const query=parts.join('?');
    if(query.startsWith('SELECT id FROM businesses'))return[{id:BUSINESS}];
    if(query.startsWith('SELECT bc.modules'))return[{configured_modules:['cash'],licensed_modules:licensed?['cash']:[]}];
    if(query.startsWith('SELECT id,code,name,is_main')||query.startsWith('SELECT b.id,b.code'))return[{id:BRANCH,name:'QA Principal',code:'MAIN',can_operate:canOperate,is_main:true,address:'Private address'}];
    if(query.startsWith('SELECT cash_auto_open FROM app_business_config'))return[{cash_auto_open:true}];
    if(query.startsWith('SELECT public.app_cash_expire(')){assert.deepEqual(values,[BUSINESS,BRANCH]);return [{app_cash_expire:0}];}
    if(query.startsWith('SELECT s.*,t.mode,t.due_at,t.executed_at,t.counted_at,t.source,u.name AS closed_by_name,c.name AS counted_by_name FROM app_cash_sessions')||query.startsWith('SELECT m.*,s.status')||query.startsWith('SELECT e.*,m.cash_session_id'))return[];
    throw new Error('Unexpected SQL: '+query);
  };
  sql.transaction=queries=>Promise.all(queries);
  const context=vm.createContext({URL,console,process:{env:{}},path:'/api/business/erp',body:req=>req.body,db:()=>sql,authenticated:async()=>({id:USER,business_id:BUSINESS,role,permissions}),
    businessExpenses:{...expenses,saveBatch:async(_sql,actor,batch)=>{writes.push({actor,batch});return{saved:batch.items.length,replayed:false};}},
    send:(res,status,data)=>Object.assign(res,{status,data})});
  const handler=vm.runInContext('(async function(req,res){'+route+'})',context);
  return {writes,run:async({method='POST',module='cash'}={})=>{const res={};await handler({method,url:'/api/business/erp?module='+module+(requestedBranch?'&branchId='+requestedBranch:''),headers:{},body:{module,action:'expenses_batch',branchId:requestedBranch,...input()}},res);return res;}};
}

test('real ERP route enforces module, branch access and explicit cash.manage for staff',async()=>{
  for(const options of [{licensed:false},{requestedBranch:OTHER_BRANCH},{requestedBranch:'all'},{role:'supervisor',permissions:{'cash.open':true}},{role:'employee',permissions:{'cash.manage':true},canOperate:false}]){
    const h=routeHarness(options);assert.equal((await h.run()).status,403);assert.equal(h.writes.length,0);
  }
  const absent=routeHarness({requestedBranch:''});assert.equal((await absent.run()).status,400);assert.equal(absent.writes.length,0);
  for(const role of ['admin','supervisor','employee']){
    const h=routeHarness({role,permissions:{'cash.manage':true}});assert.equal((await h.run()).status,201);
    assert.equal(h.writes.length,1);assert.equal(h.writes[0].batch.businessId,BUSINESS);assert.equal(h.writes[0].batch.branchId,BRANCH);
  }
});

test('cash without branch addon returns only the authorized operational branch context',async()=>{
  const h=routeHarness({requestedBranch:''});
  assert.equal((await h.run({method:'GET',module:'branches'})).status,403,'Cash access must not grant branch administration.');
  const result=await h.run({method:'GET'});assert.equal(result.status,200);assert.equal(result.data.activeBranchId,BRANCH);
  assert.deepEqual(JSON.parse(JSON.stringify(result.data.branches)),[{id:BRANCH,name:'QA Principal',code:'MAIN'}]);
  assert.equal(h.writes.length,0);
});

test('ERP initializes the principal branch from cash when the branch addon is not licensed',async()=>{
  const source=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'),select={value:'',innerHTML:'',hidden:false,replaceChildren(){this.innerHTML='';},closest:selector=>selector==='#licensedModuleContent'?{}:null},requests=[],loaded=[];
  const user={id:USER,businessId:BUSINESS,role:'admin'};
  const clockEvents=[];
  const context=vm.createContext({clearShift:()=>clockEvents.push('clear'),shiftAvailable:()=>true,refreshShift:()=>clockEvents.push(context.activeBranchId),branchChoices:[],activeBranchId:'stale-branch',receivablesEnabled:false,cache:{},currentModule:'cash',
    ensureUi:()=>true,api:async module=>{requests.push(module);throw Object.assign(new Error('Module not licensed'),{status:403});},canModule:module=>module==='cash',manager:()=>true,$:()=>select,esc:String,
    syncNavigation:()=>{},renderTabs:()=>{},syncRequestControls:()=>{},loadModule:module=>loaded.push(module),stopGastroPulse:()=>{},stopWaiterWorkspace:()=>{},gastroSound:false,tvMode:null,deliveryKitchenView:false,directKitchenPage:false,directDispatchPage:false,cartaRevision:0,cartaData:null,cartaDataScope:null,closeCartaPresentation:()=>{},
    CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},window:{dispatchEvent:()=>{},PanaderiaAuth:{user,api:async endpoint=>{requests.push(endpoint);return{activeBranchId:BRANCH,branches:[{id:BRANCH,name:'Principal',code:'MAIN'}]};}}}});
  vm.runInContext(between(source,'  let erpLoadRevision=','  function manager()')+'\n'+between(source,'  async function activate(user){','  async function submitForm(event){')+'\nthis.activateCash=activate;',context);
  await context.activateCash(user);assert.deepEqual(clockEvents,['clear',BRANCH]);assert.equal(select.value,BRANCH);assert.equal(context.activeBranchId,BRANCH);assert.match(select.innerHTML,/Principal/);
  assert(requests.includes('/api/business/erp?module=cash'));assert.deepEqual(loaded,['cash']);assert(!requests.some(value=>String(value).includes('stale-branch')));
});

function handlerHarness({role='admin',permissions={},contextChange={},fail}={}){
  const listeners={},requests=[],events=[],state={movements:[{id:'historical',amount:17}]};
  const user={id:USER,businessId:BUSINESS,role,permissions};
  const context={userId:USER,businessId:BUSINESS,branchId:BRANCH,...contextChange};
  const window={PanaderiaAuth:{user,api:async(endpoint,options)=>{requests.push({endpoint,options});if(fail)throw fail;return{requestId:REQUEST,branchId:BRANCH,saved:1,replayed:false};}},dispatchEvent:event=>events.push(event)};
  const globals=vm.createContext({window,state,Error,CustomEvent:class {constructor(type,options){this.type=type;Object.assign(this,options);}},
    document:{addEventListener:(name,callback)=>listeners[name]=callback},$:()=>({value:BRANCH}),saveState:()=>assert.fail('New expenses must not modify the historical app_state.')});
  vm.runInContext(between(html,"  document.addEventListener('mattsystem:bulk-expenses'","  $('#movementSearch')"),globals);
  return {requests,events,state,run:()=>new Promise((resolve,reject)=>listeners['mattsystem:bulk-expenses']({detail:{items:[row()],requestId:REQUEST,context,resolve,reject}}))};
}

test('bulk bridge pins business and branch and never copies new expenses into legacy movements',async()=>{
  const h=handlerHarness();assert.equal((await h.run()).saved,1);assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].endpoint,'/api/business/erp');assert.equal(h.requests[0].options.headers['x-business-id'],BUSINESS);
  const posted=JSON.parse(h.requests[0].options.body);assert.equal(posted.action,'expenses_batch');assert.equal(posted.branchId,BRANCH);assert.equal(posted.requestId,REQUEST);
  assert.deepEqual(h.state.movements,[{id:'historical',amount:17}]);assert.equal(h.events[0].type,'panaderia:expenses-saved');
});

test('stale forms and unpermitted supervisors cannot dispatch expense writes',async()=>{
  for(const options of [{contextChange:{branchId:OTHER_BRANCH}},{contextChange:{businessId:OTHER_BUSINESS}},{contextChange:{userId:'another-user'}},{role:'supervisor',permissions:{'cash.view':true}}]){
    const h=handlerHarness(options);await assert.rejects(h.run());assert.equal(h.requests.length,0);assert.equal(h.events.length,0);
  }
  const failure=Object.assign(new Error('Caja cerrada'),{status:409,code:'EXPENSE_CASH_CLOSED'}),h=handlerHarness({fail:failure});
  await assert.rejects(h.run(),error=>error===failure,'Preserve HTTP status so a definite rejection unlocks editing.');
  assert.deepEqual(h.state.movements,[{id:'historical',amount:17}]);
});

test('branch expense history labels historical cash and safely escapes concepts',()=>{
  const source=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
  const context=vm.createContext({allowed:()=>false,esc:value=>String(value).replaceAll('<','&lt;'),money:String,table:(headers,rows)=>headers.join('|')+rows.join('')});
  vm.runInContext(between(source,'  function renderCash(data){','  function renderReports(data){')+'\nthis.render=renderCash;',context);
  const output=context.render({expenses:[{description:'<script>',amount:10,payment_method:'Efectivo',cash_mode:'historical',paid_at:'2026-11-30T12:00:00.000Z'}]});
  assert.match(output,/Gastos de esta sucursal/);assert.match(output,/Histórico sin caja/);assert.match(output,/2026-11-30/);assert.match(output,/&lt;script>/);assert.doesNotMatch(output,/<script>/);
});

test('new legacy expense actions open the branch form while historical editing stays intact',()=>{
  const fields={},events=[],pages=[],notices=[];let shown=0,hidden=0;
  for(const key of ['movementId','movementDate','movementPayment','movementType','movementDescription','movementAmount','movementNote','movementCategory'])fields['#'+key]={value:'',innerHTML:''};
  fields['#movementForm']={reset:()=>{Object.values(fields).forEach(field=>{if('value'in field)field.value='';});}};
  const historical={id:'legacy-row',description:'Gasto antiguo',amount:70,date:'2025-05-05',payment:'Efectivo',category:'Varios',type:'expense'};
  const context=vm.createContext({isOrderIncome,window:{PanaderiaAuth:{user:{id:USER,businessId:BUSINESS,role:'admin',businessConfig:{modules:['cash']}}},dispatchEvent:event=>events.push(event)},
    CustomEvent:class{constructor(type,options){this.type=type;Object.assign(this,options);}},$:id=>fields[id],$$:()=>[],state:{movements:[historical],paymentMethods:['Efectivo']},
    notify:message=>notices.push(message),pageNavigate:page=>pages.push(page),parseGsAmount:Number,todayISO:()=> '2026-12-03',paymentOptions:value=>value,categoryOptions:value=>value,setText:()=>{},
    msDailyPrepareIncome:()=>{},movementModal:{show:()=>shown++,hide:()=>hidden++}});
  vm.runInContext(between(html,'  function openBranchExpenseForm(','  function invoiceStatus(')+'\nthis.open=openMovementModal;this.change=setMovementType;',context);
  context.open('expense');assert.deepEqual(pages,['erp']);assert.equal(events.at(-1).type,'panaderia:open-expense-form');assert.equal(shown,0);assert.equal(hidden,1);
  context.open('income','legacy-row');assert.equal(shown,1);assert.equal(fields['#movementId'].value,'legacy-row');assert.equal(fields['#movementDescription'].value,'Gasto antiguo');assert.equal(fields['#movementType'].value,'expense');assert.equal(events.length,2,'Editing a legacy expense must not redirect or duplicate it.');
  context.open('income');fields['#movementDescription'].value='Harina';fields['#movementAmount'].value='100';context.change('expense');
  assert.equal(events.at(-1).detail.item.description,'Harina');assert.equal(events.at(-1).detail.item.amount,100);assert.equal(fields['#movementType'].value,'income','The former general form must not become a second expense writer.');assert.equal(notices.length,0);
});

test('direct submission cannot create an expense in the old general ledger',()=>{
  const fields={movementId:'',movementDescription:'Nuevo gasto',movementAmount:'100',movementDate:'2026-12-03',movementType:'expense',movementCategory:'Otros gastos',movementPayment:'Efectivo',movementNote:''};
  const state={movements:[]},redirects=[];let handler,saves=0;
  const context=vm.createContext({isOrderIncome,window:{},$:id=>id==='#movementForm'?{addEventListener:(_type,callback)=>handler=callback}:{value:fields[id.slice(1)]},state,
    parseGsAmount:Number,openBranchExpenseForm:item=>redirects.push(item),movementExpenseDraft:()=>({description:fields.movementDescription}),
    makeId:()=> 'new-id',saveState:()=>saves++,movementModal:{hide:()=>{}},renderDashboard:()=>{},renderMovements:()=>{},notify:()=>{}});
  vm.runInContext(between(html,"  $('#movementForm')?.addEventListener('submit'","  document.addEventListener('mattsystem:bulk-expenses'"),context);
  handler({preventDefault:()=>{}});assert.equal(redirects.length,1);assert.equal(saves,0);assert.equal(state.movements.length,0);
  state.movements.push({id:'old',description:'Old',amount:10});fields.movementId='old';handler({preventDefault:()=>{}});
  assert.equal(saves,1);assert.equal(state.movements.length,1);assert.equal(state.movements[0].id,'old');assert.equal(state.movements[0].amount,100);
  state.movements.push({id:'order-income:sale',source:'order_sale',amount:25000});fields.movementId='order-income:sale';handler({preventDefault:()=>{}});
  assert.equal(saves,1);assert.equal(state.movements[1].amount,25000,'The generated income remains read-only.');
});
