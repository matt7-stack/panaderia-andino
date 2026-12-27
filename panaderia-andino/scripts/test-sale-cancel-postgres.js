'use strict';
// Real SQL regression in a disposable PostgreSQL CI service. Never use an
// external connection string or credentials; fixtures are wholly synthetic.
const assert=require('node:assert/strict');
const {spawnSync,spawn}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const container=process.env.PG_CONTAINER||'';
if(process.env.MS_QA_ISOLATED!=='1'||!/^[a-f0-9]{12,64}$/.test(container))throw Error('Disposable QA container required');
const args=['exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','mattsystem_sale_cancel_qa'];
function run(sql,fail=false){
 const p=spawnSync('docker',args,{input:sql,encoding:'utf8'});
 if(fail){assert.notEqual(p.status,0);return p.stderr;}
 assert.equal(p.status,0,p.stderr||p.error?.message);return p.stdout.trim();
}
assert.equal(run('SELECT current_database();'),'mattsystem_sale_cancel_qa');
const bid='10000000-0000-4000-8000-000000000001',branch='20000000-0000-4000-8000-000000000001',uid='30000000-0000-4000-8000-000000000001',id='40000000-0000-4000-8000-000000000001',product='50000000-0000-4000-8000-000000000001',session='60000000-0000-4000-8000-000000000001',other='20000000-0000-4000-8000-000000000002';
const q=v=>v===null?'NULL':typeof v==='boolean'?String(v):typeof v==='number'?String(v):"'"+String(v).replaceAll("'","''")+"'";
const sql=(parts,...values)=>parts.map((p,i)=>p+(i<values.length?q(values[i]):'')).join('');
const source=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
const a=source.indexOf("        if(module==='sales'&&input.action==='cancel'&&can('sales.cancel')){");
const b=source.indexOf("        if(module==='purchases'&&input.action==='cancel'",a);
assert.ok(a>0&&b>a);
async function statements(cashLicensed=true,requestedBranch=branch){
 let captured;
 const tag=Object.assign(sql,{transaction:async list=>{captured=list;return [[],[{id}]];}});
 const context={module:'sales',input:{action:'cancel'},can:()=>true,id,user:{id:uid},businessId:bid,branchId:requestedBranch,cashLicensed,sql:tag,send:()=>{}};
 await vm.runInNewContext('(async function(req,res){'+source.slice(a,b)+'})',context)({},{});
 assert.equal(captured.length,2);return 'BEGIN;\n'+captured.join(';\n')+';\nCOMMIT;';
}
run(`CREATE TABLE app_sales(id uuid PRIMARY KEY,business_id uuid,branch_id uuid,sale_number text,total numeric,payment_method text,status text,order_income_managed boolean,subtotal numeric,actor_user_id uuid,created_at timestamptz);
CREATE TABLE app_sale_items(business_id uuid,sale_id uuid,product_id uuid,quantity numeric,unit_cost numeric,inventory_tracked boolean,line_total numeric);
CREATE TABLE app_branch_inventory(business_id uuid,branch_id uuid,product_id uuid,stock numeric,updated_at timestamptz,PRIMARY KEY(business_id,branch_id,product_id));
CREATE TABLE app_cash_sessions(id uuid PRIMARY KEY,business_id uuid,branch_id uuid,status text,opened_at timestamptz,opening_amount numeric,closed_by uuid,closed_at timestamptz,closing_amount numeric,expected_amount numeric,difference numeric);
CREATE TABLE app_cash_timers(session_id uuid,mode text,due_at timestamptz);
CREATE TABLE app_cash_movements(id uuid DEFAULT gen_random_uuid(),business_id uuid,branch_id uuid,cash_session_id uuid,movement_type text,category text,description text,amount numeric CHECK(amount>0),payment_method text,reference text,actor_user_id uuid);
CREATE TABLE app_inventory_movements(id uuid DEFAULT gen_random_uuid(),business_id uuid,branch_id uuid,product_id uuid,movement_type text,quantity numeric,unit_cost numeric,reference text,actor_user_id uuid);
CREATE TABLE app_audit_logs(id uuid DEFAULT gen_random_uuid(),business_id uuid,actor_user_id uuid,action text,entity_type text,entity_id text,details jsonb);
CREATE TABLE app_users(id uuid,business_id uuid,name text);
CREATE TABLE app_product_commission_rates(id uuid DEFAULT gen_random_uuid(),business_id uuid,product_id uuid,rate numeric,effective_at timestamptz);`);
function seed({method='Efectivo',receipt=100,open=true,prior=false,timer=false,linked=false,number='VTA-QA',total=100,stock=true,duplicate=false,previousRefund=false}={}){
 run(`TRUNCATE app_sales,app_sale_items,app_branch_inventory,app_cash_sessions,app_cash_timers,app_cash_movements,app_inventory_movements,app_audit_logs;
 INSERT INTO app_sales VALUES(${q(id)},${q(bid)},${q(branch)},${q(number)},${total},${q(method)},'completed',${linked},${total},${q(uid)},now());
 INSERT INTO app_sale_items VALUES(${q(bid)},${q(id)},${q(product)},1,20,true,${total});
 ${stock?`INSERT INTO app_branch_inventory VALUES(${q(bid)},${q(branch)},${q(product)},9,now());`:''}
 INSERT INTO app_branch_inventory VALUES(${q(bid)},${q(other)},${q(product)},99,now());
 INSERT INTO app_cash_sessions(id,business_id,branch_id,status,opened_at,opening_amount) VALUES(${q(session)},${q(bid)},${q(branch)},${q(open?'open':'closed')},${prior?"now()-interval '1 day'":"now()"},0);
 ${timer?`INSERT INTO app_cash_timers VALUES(${q(session)},'auto',now()-interval '1 minute');`:''}
 ${receipt===null?'':`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'income','Ventas',${receipt},'Efectivo',${q(number)});`}
 ${duplicate?`INSERT INTO app_cash_movements SELECT gen_random_uuid(),business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id FROM app_cash_movements;`:''}
 ${previousRefund?`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'expense','Anulación de venta',100,'Efectivo',${q(number)});`:''}`);
}
function state(){return JSON.parse(run(`SELECT json_build_object('status',(SELECT status FROM app_sales),'stock',(SELECT stock FROM app_branch_inventory WHERE branch_id=${q(branch)}),'other',(SELECT stock FROM app_branch_inventory WHERE branch_id=${q(other)}),'refund',(SELECT coalesce(sum(amount),0) FROM app_cash_movements WHERE movement_type='expense'),'movements',(SELECT count(*) FROM app_inventory_movements),'audit',(SELECT count(*) FROM app_audit_logs));`));}
// Reuse the actual cash close and commission statements, not copied formulas.
async function closeQuery(){
 const start=source.indexOf("          if(action==='close'){",source.indexOf("        if (module === 'cash') {",source.indexOf('if (module === \'purchases\') {',source.indexOf('const cashMethod=mixed?'))));
 const end=source.indexOf("          return send(res,400,{error:'Acción de caja no válida.'});",start);
 assert.ok(start>0&&end>start);
 let captured;const tag=Object.assign(sql,{transaction:async list=>{captured=list;return [[],[{id:session}]];}});
 await vm.runInNewContext('(async function(req,res){'+source.slice(start,end)+'})',{action:'close',input:{sessionId:session,closingAmount:100},can:()=>true,catalogOrders:{UUID:/^[a-f0-9-]{36}$/},user:{id:uid},businessId:bid,branchId:branch,sql:tag,send:()=>{}})({},{});
 assert.equal(captured.length,2);return 'BEGIN;\n'+captured.join(';\n')+';\nCOMMIT;';
}
async function commissionQuery(){
 const start=source.indexOf('const entries=await sql`WITH sales AS'),end=source.indexOf('return send(res,200,{period,entries}',start);
 assert.ok(start>0&&end>start);let captured;
 await vm.runInNewContext('(async function(){'+source.slice(start,end)+'})',{period:'2026-12',businessId:bid,branchId:branch,sql:(parts,...values)=>{captured=sql(parts,...values);return [];}})();
 return captured+';';
}
function commissionFixture(){
 const seller2='30000000-0000-4000-8000-000000000002',foreign='10000000-0000-4000-8000-000000000002';
 run(`TRUNCATE app_sales,app_sale_items,app_users,app_product_commission_rates;
 INSERT INTO app_users VALUES(${q(uid)},${q(bid)},'QA vendedor 1'),(${q(seller2)},${q(bid)},'QA vendedor 2');
 INSERT INTO app_product_commission_rates(business_id,product_id,rate,effective_at) VALUES(${q(bid)},${q(product)},5,'2026-12-01T12:00:00Z'),(${q(bid)},${q(product)},10,'2026-12-15T12:00:00Z'),(${q(foreign)},${q(product)},99,'2026-12-01T12:00:00Z');
 INSERT INTO app_sales SELECT gen_random_uuid(),b,br,number,10000,'Transferencia',status,false,12000,actor,stamp::timestamptz FROM (VALUES
 (${q(bid)}::uuid,${q(branch)}::uuid,'QA-OLD','completed',${q(uid)}::uuid,'2026-12-10T12:00:00Z'),
 (${q(bid)}::uuid,${q(branch)}::uuid,'QA-NEW','completed',${q(seller2)}::uuid,'2026-12-20T12:00:00Z'),
 (${q(bid)}::uuid,${q(branch)}::uuid,'QA-CANCELLED','cancelled',${q(uid)}::uuid,'2026-12-20T12:00:00Z'),
 (${q(bid)}::uuid,${q(other)}::uuid,'QA-OTHER','completed',${q(uid)}::uuid,'2026-12-20T12:00:00Z'),
 (${q(foreign)}::uuid,${q(branch)}::uuid,'QA-FOREIGN','completed',${q(uid)}::uuid,'2026-12-20T12:00:00Z')) f(b,br,number,status,actor,stamp);
 INSERT INTO app_sale_items SELECT business_id,id,${q(product)},1,20,true,12000 FROM app_sales;`);
}
// Extract the production sale-creation transaction, including its stock locks
// and transaction-local parent guard. Use synthetic product / cash fixtures.
async function createStatements(operationId,method='Efectivo'){
 const start=source.indexOf("        if (module === 'sales') {",source.indexOf("const name=String(input.name||'').trim().slice(0,120),sku=String(input.sku||'')"));
 const end=source.indexOf("        if (module === 'purchases') {",start);
 assert.ok(start>0&&end>start);
 const input={idempotencyKey:operationId,items:[{productId:product,description:'QA',quantity:1,unitPrice:100}],discount:0,paymentMethod:method,...(method==='Mixto'?{cashAmount:40,transferAmount:60}:{})};
 let captured;const tag=Object.assign((parts,...values)=>{
   const query=sql(parts,...values);
   if(query.startsWith('SELECT sale_number,status,subtotal,discount,total'))return [];
   if(query.startsWith('INSERT INTO app_branch_inventory'))return [];
   if(query.startsWith('SELECT p.id,p.name,COALESCE(i.stock,0)'))return [{id:product,name:'QA',stock:20,stock_mode:'limited',active:true,cost_price:20,sale_price:100}];
   return query;
 },{transaction:async list=>{captured=list;return [[{id:operationId}],[]];}});
 await vm.runInNewContext('(async function(req,res){'+source.slice(start,end)+'})',{module:'sales',input,manager:true,permissions:{},cashLicensed:true,sector:'restaurantes',catalogOrders:require('../lib/catalog-orders'),crypto:require('node:crypto'),require:name=>require(name==='../lib/sale-consumer'?'../lib/sale-consumer':name),user:{id:uid},businessId:bid,branchId:branch,sql:tag,send:()=>{}})({},{});
 assert.equal(captured.length,2);return 'BEGIN;\n'+captured.join(';\n')+';\nCOMMIT;';
}
function saleCreationSchema(){
 run(`ALTER TABLE app_sales ADD COLUMN customer_id uuid, ADD COLUMN discount numeric, ADD COLUMN notes text, ADD UNIQUE(business_id,sale_number);
 ALTER TABLE app_sale_items ADD COLUMN description text, ADD COLUMN unit_price numeric;
 CREATE TABLE app_products(id uuid PRIMARY KEY,business_id uuid,name text,stock_mode text,active boolean,cost_price numeric,sale_price numeric);
 CREATE FUNCTION public.app_cash_day_session(bid uuid,br uuid,ensure_open boolean) RETURNS uuid LANGUAGE SQL AS $$ SELECT id FROM app_cash_sessions WHERE business_id=bid AND branch_id=br AND status='open' LIMIT 1 $$;`);
}
function creationSeed(stock){
 run(`TRUNCATE app_sales,app_sale_items,app_branch_inventory,app_cash_sessions,app_cash_timers,app_cash_movements,app_inventory_movements,app_products;
 INSERT INTO app_products VALUES(${q(product)},${q(bid)},'QA','limited',true,20,100);
 INSERT INTO app_branch_inventory VALUES(${q(bid)},${q(branch)},${q(product)},${stock},now());
 INSERT INTO app_cash_sessions(id,business_id,branch_id,status,opened_at,opening_amount) VALUES(${q(session)},${q(bid)},${q(branch)},'open',now(),0);`);
}
function creationState(){
 return JSON.parse(run(`SELECT json_build_object('sales',(SELECT count(*) FROM app_sales),'items',(SELECT count(*) FROM app_sale_items),'stock',(SELECT stock FROM app_branch_inventory),'cash',(SELECT coalesce(sum(amount),0) FROM app_cash_movements),'cashRows',(SELECT count(*) FROM app_cash_movements),'stockRows',(SELECT count(*) FROM app_inventory_movements));`));
}
const orderId='80000000-0000-4000-8000-000000000001';
const orderNumber='PEDVTA-'+orderId.replaceAll('-','').toUpperCase();
const reversal=require('../lib/paid-order-reversal').reversePaidOrder;
function reversalSchema(){
 run(`ALTER TABLE app_branch_inventory ADD COLUMN average_cost numeric DEFAULT 30;
 CREATE TABLE app_delivery_orders(id uuid PRIMARY KEY,business_id uuid,branch_id uuid,status text,payment_method text,total numeric,updated_at timestamptz,delivered_at timestamptz);
 CREATE TABLE app_delivery_events(id uuid DEFAULT gen_random_uuid(),business_id uuid,order_id uuid,actor_user_id uuid,event_type text,details jsonb);
 CREATE TABLE app_financial_entries(business_id uuid,branch_id uuid,entry_type text,category text,amount numeric,paid_at timestamptz,created_at timestamptz);`);
}
function reversalSeed({method='Efectivo',receipt=100,open=true,prior=false,timer=false,room=false,status='delivered',link=true,stock=true,exit=1,dupe=false,previous=false}={}){
 run(`TRUNCATE app_delivery_orders,app_delivery_events,app_sales,app_sale_items,app_branch_inventory,app_cash_sessions,app_cash_timers,app_cash_movements,app_inventory_movements,app_audit_logs;
 INSERT INTO app_delivery_orders VALUES(${q(orderId)},${q(bid)},${q(branch)},${q(status)},${q(method)},100,now(),now());
 INSERT INTO app_sales(id,business_id,branch_id,sale_number,total,payment_method,status,order_income_managed,subtotal,actor_user_id,created_at) VALUES(${q(id)},${q(bid)},${q(branch)},${q(orderNumber)},100,${q(method)},'completed',true,100,${q(uid)},now());
 INSERT INTO app_sale_items(business_id,sale_id,product_id,quantity,unit_cost,inventory_tracked,line_total) VALUES(${q(bid)},${q(id)},${q(product)},1,20,true,100);
 ${stock?`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,average_cost,updated_at) VALUES(${q(bid)},${q(branch)},${q(product)},9,30,now());`:''}
 INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id) VALUES(${q(bid)},${q(branch)},${q(product)},'exit',${exit},20,${q(orderNumber)},${q(uid)});
 INSERT INTO app_cash_sessions(id,business_id,branch_id,status,opened_at,opening_amount) VALUES(${q(session)},${q(bid)},${q(branch)},${q(open?'open':'closed')},${prior?"now()-interval '1 day'":"now()"},0);
 ${timer?`INSERT INTO app_cash_timers VALUES(${q(session)},'auto',now()-interval '1 minute');`:''}
 ${receipt===null?'':`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'income','Ventas',${receipt},'Efectivo',${q(orderNumber)});`}
 ${link?`INSERT INTO app_delivery_events(business_id,order_id,actor_user_id,event_type,details) VALUES(${q(bid)},${q(orderId)},${q(uid)},'catalog_sale_created',jsonb_build_object('saleId',${q(id)}::text,'saleNumber',${q(orderNumber)}::text,'total',100,'paymentMethod',${q(method)}::text));`:''}
 ${dupe?`INSERT INTO app_delivery_events SELECT gen_random_uuid(),business_id,order_id,actor_user_id,event_type,details FROM app_delivery_events WHERE event_type='catalog_sale_created';`:''}
 ${previous?`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'expense','Anulación de venta',100,'Efectivo',${q(orderNumber)});`:''}
 ${room?`INSERT INTO app_delivery_events(business_id,order_id,event_type,details) VALUES(${q(bid)},${q(orderId)},'created','{"roomTable":1}');`:''}`);
}
const reversalInput=(overrides={})=>({id:orderId,reason:'QA devolución',restock:true,confirmed:true,method:'Efectivo',total:100,...overrides});
async function reversalStatements(input=reversalInput(),kind='order',requestedBranch=branch){
 let captured;
 const tag=Object.assign(sql,{transaction:async list=>{captured=list;return [[],[],[{order_id:orderId,sale_id:id,integrity:1}]];}});
 const result=await reversal({sql:tag,businessId:bid,branchId:requestedBranch,actorId:uid,kind,input});assert.equal(result.status,200);
 assert.equal(captured.length,3);return 'BEGIN;\n'+captured.join(';\n')+';\nCOMMIT;';
}
async function monthlyReport(){
 const start=source.indexOf("          const rows=await sql`SELECT to_char(months.month,'YYYY-MM') AS month,");
 const end=source.indexOf('          return send(res,200,{months:rows,calculation:',start);
 assert.ok(start>0&&end>start);let query;
 await vm.runInNewContext('(async function(){'+source.slice(start,end)+'})',{businessId:bid,branchId:branch,allBranches:false,sql:(parts,...values)=>{query=sql(parts,...values);return [];}})();
 return JSON.parse(run('SELECT row_to_json(m) FROM ('+query+') m ORDER BY m.month DESC LIMIT 1;'));
}
function reversalState(){
 return JSON.parse(run(`SELECT json_build_object('order',(SELECT status FROM app_delivery_orders),'sale',(SELECT status FROM app_sales),'delivered',(SELECT delivered_at IS NOT NULL FROM app_delivery_orders),'stock',(SELECT stock FROM app_branch_inventory),'average',(SELECT average_cost FROM app_branch_inventory),'cash',(SELECT coalesce(sum(amount),0) FROM app_cash_movements WHERE movement_type='expense'),'original',(SELECT count(*) FROM app_delivery_events WHERE event_type='catalog_sale_created'),'reversal',(SELECT count(*) FROM app_delivery_events WHERE event_type='catalog_sale_reversed'),'entries',(SELECT count(*) FROM app_inventory_movements WHERE movement_type='entry'),'audit',(SELECT count(*) FROM app_audit_logs));`));
}
const outcome=output=>output.split('\n').at(-1);
function success(amount){assert.deepEqual(state(),{status:'cancelled',stock:10,other:99,refund:amount,movements:1,audit:1});}
function parallel(query){return new Promise((resolve,reject)=>{const p=spawn('docker',args,{stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);p.on('error',reject);p.on('close',code=>code===0?resolve(out.trim()):reject(Error(err)));p.stdin.end(query);});}
(async()=>{
 const normal=await statements();
 for(const [options,reason] of [[{open:false},'cash_closed'],[{prior:true},'cash_closed'],[{timer:true},'cash_closed'],[{receipt:null},'receipt'],[{receipt:90},'receipt'],[{duplicate:true},'receipt'],[{previousRefund:true},'receipt'],[{linked:true},'order'],[{number:'PEDVTA-QA'},'order'],[{number:'WEBVTA-QA'},'order'],[{stock:false},'stock']]){
  seed(options);const before=state();assert.equal(outcome(run(normal)),'|'+reason);assert.deepEqual(state(),before,JSON.stringify(options));
 }
 seed();assert.equal(outcome(run(normal)),id+'|');success(100);assert.equal(outcome(run(normal)),'|state');success(100);
 seed({method:'Mixto',receipt:40});assert.equal(outcome(run(normal)),id+'|');success(40);
 seed({method:'Transferencia',receipt:null,open:false});assert.equal(outcome(run(normal)),id+'|');success(0);
 seed({method:'Efectivo',receipt:null,open:false});assert.equal(outcome(run(await statements(false))),id+'|');success(0);
 seed();const before=state();assert.equal(run(await statements(true,other)),'');assert.deepEqual(state(),before);
 // Force an actual refund insert failure; all other writes must roll back.
 run("ALTER TABLE app_cash_movements ADD CONSTRAINT qa_deny_refund CHECK (movement_type='income');");
 assert.match(run(normal,true),/qa_deny_refund/);assert.deepEqual(state(),before);
 run('ALTER TABLE app_cash_movements DROP CONSTRAINT qa_deny_refund;');
 // Two employees retrying the same sale cannot create two reimbursements.
 seed();const results=(await Promise.all([parallel(normal),parallel(normal)])).map(outcome).sort();assert.deepEqual(results,[id+'|','|state'].sort());success(100);
 console.log('PASS sale cancellation: 11 rejected scenarios, cash/mixed/transfer/unlicensed, branch isolation, transactional rollback, simultaneous duplicate requests. Disposable PostgreSQL only.');
 // A simultaneous close either includes the refund or blocks it, never omits
 // a committed refund from the expected amount. Exercise both lock winners.
 const close=await closeQuery();
 for(const closeFirst of [true,false]){
  seed();const first=closeFirst?close:normal,second=closeFirst?normal:close;
  // Keep the first transaction's locks briefly so the second connection waits.
  const firstWithPause=first.replace(/COMMIT;$/,"SELECT pg_sleep(0.4);\nCOMMIT;");
  const firstPromise=parallel(firstWithPause);await new Promise(resolve=>setTimeout(resolve,120));
  await Promise.all([firstPromise,parallel(second)]);
  const result=state();const reconciliation=JSON.parse(run(`SELECT json_build_object('status',status,'expected',expected_amount,'counted',closing_amount,'difference',difference) FROM app_cash_sessions;`));
  assert.equal(reconciliation.status,'closed');assert.equal(reconciliation.expected,100-result.refund);assert.equal(reconciliation.difference,reconciliation.counted-reconciliation.expected);
  assert.equal(result.refund,result.status==='cancelled'?100:0);
 }
 console.log('PASS manual cash close racing with refund: expected amount, counted amount and difference remain consistent.');
 commissionFixture();const figures=run(await commissionQuery()).split('\n');
 assert.equal(figures.length,2);assert.equal(figures[0].split('|').slice(1).join('|'),'QA vendedor 2|1|1000');assert.equal(figures[1].split('|').slice(1).join('|'),'QA vendedor 1|1|500');
 console.log('PASS seller commissions: historical rates, net discounts, cancellations, branch and tenant separation.');
 saleCreationSchema();
 const operationId='70000000-0000-4000-8000-000000000001';
 const create=await createStatements(operationId);
 creationSeed(1);run(create);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:0,cash:100,cashRows:1,stockRows:1});
 // A retry with no stock remaining skips the parent insert. The second SQL
 // statement must not write items/cash even though the old sale exists.
 run(create);assert.deepEqual(creationState(),{sales:1,items:1,stock:0,cash:100,cashRows:1,stockRows:1});
 creationSeed(10);run(create);assert.match(run(create,true),/duplicate key/);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:9,cash:100,cashRows:1,stockRows:1});
 // Two simultaneous requests for the last item both finish safely.
 creationSeed(1);await Promise.all([parallel(create),parallel(create)]);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:0,cash:100,cashRows:1,stockRows:1});
 // With sufficient stock the duplicate key aborts exactly one transaction.
 creationSeed(10);const concurrent=await Promise.allSettled([parallel(create),parallel(create)]);
 assert.equal(concurrent.filter(x=>x.status==='fulfilled').length,1);
 assert.match(concurrent.find(x=>x.status==='rejected').reason.message,/duplicate key/);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:9,cash:100,cashRows:1,stockRows:1});
 // A distinct operation with identical products is a separate intended sale.
 run(await createStatements('70000000-0000-4000-8000-000000000002'));
 assert.deepEqual(creationState(),{sales:2,items:2,stock:8,cash:200,cashRows:2,stockRows:2});
 creationSeed(1);const mixed=await createStatements(operationId,'Mixto');run(mixed);run(mixed);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:0,cash:40,cashRows:1,stockRows:1});
 creationSeed(1);const transfer=await createStatements(operationId,'Transferencia');run(transfer);run(transfer);
 assert.deepEqual(creationState(),{sales:1,items:1,stock:0,cash:0,cashRows:0,stockRows:1});
 console.log('PASS online sale retry: duplicate IDs, last-item concurrency, separate intended sales, exact mixed cash portion, transfer, no duplicate stock/items/cash.');
 reversalSchema();
 const reverse=await reversalStatements();
 for(const [options,why] of [[{room:true},'room'],[{link:false},'link'],[{dupe:true},'link'],[{receipt:null},'receipt'],[{receipt:90},'receipt'],[{previous:true},'receipt'],[{stock:false},'stock'],[{exit:2},'stock'],[{open:false},'cash_closed'],[{prior:true},'cash_closed'],[{timer:true},'cash_closed'],[{status:'cancelled'},'state']]){
  reversalSeed(options);const before=reversalState();
  assert.equal(outcome(run(reverse)),orderId+'||'+why+'|1');assert.deepEqual(reversalState(),before,JSON.stringify(options));
 }
 reversalSeed();let reversalBefore=reversalState();
 assert.equal(outcome(run(await reversalStatements(reversalInput({total:90})))),orderId+'||changed|1');assert.deepEqual(reversalState(),reversalBefore);
 assert.equal(run(await reversalStatements(reversalInput(),'order',other)),'');assert.deepEqual(reversalState(),reversalBefore);
 // Full reversal from Sales and Orders shares the same original link.
 assert.equal(outcome(run(await reversalStatements(reversalInput({id}),'sale'))),orderId+'|'+id+'||1');
 const cashReversed={order:'cancelled',sale:'cancelled',delivered:true,stock:10,average:29,cash:100,original:1,reversal:1,entries:1,audit:1};
 assert.deepEqual(reversalState(),cashReversed);
 let figuresAfterReversal=await monthlyReport();assert.equal(figuresAfterReversal.sales,0);assert.equal(figuresAfterReversal.cost_of_goods,0);assert.equal(figuresAfterReversal.net_profit,0);
 assert.equal(outcome(run(reverse)),orderId+'||state|1');assert.deepEqual(reversalState(),cashReversed);
 reversalSeed({method:'Transferencia',receipt:null,open:false});
 const transferReverse=await reversalStatements(reversalInput({method:'Transferencia',restock:false}));
 assert.equal(outcome(run(transferReverse)),orderId+'|'+id+'||1');
 assert.deepEqual(reversalState(),{...cashReversed,stock:9,average:30,cash:0,entries:0});
 assert.equal(run("SELECT details->>'restock' FROM app_delivery_events WHERE event_type='catalog_sale_reversed';"),'false');
 figuresAfterReversal=await monthlyReport();assert.equal(figuresAfterReversal.sales,0);assert.equal(figuresAfterReversal.cost_of_goods,20);assert.equal(figuresAfterReversal.net_profit,-20);
 // An error on the audit or a silently suppressed sale update must roll back
 // the whole reversal, including its order status and stock/cash changes.
 reversalSeed();reversalBefore=reversalState();
 run("ALTER TABLE app_audit_logs ADD CONSTRAINT qa_deny_order_reversal CHECK(action<>'order.sale_reversed');");
 assert.match(run(reverse,true),/qa_deny_order_reversal/);assert.deepEqual(reversalState(),reversalBefore);
 run("ALTER TABLE app_audit_logs DROP CONSTRAINT qa_deny_order_reversal; CREATE FUNCTION qa_suppress_sale() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$; CREATE TRIGGER qa_suppress_sale BEFORE UPDATE ON app_sales FOR EACH ROW EXECUTE FUNCTION qa_suppress_sale();");
 assert.match(run(reverse,true),/division by zero/);assert.deepEqual(reversalState(),reversalBefore);
 run('DROP TRIGGER qa_suppress_sale ON app_sales; DROP FUNCTION qa_suppress_sale();');
 const racing=(await Promise.all([parallel(reverse),parallel(reverse)])).map(outcome);
 assert.deepEqual(racing.sort(),[orderId+'|'+id+'||1',orderId+'||state|1'].sort());assert.deepEqual(reversalState(),cashReversed);
 // Malformed requests do not even reach SQL.
 assert.equal((await reversal({sql:()=>{throw Error('unexpected query')},businessId:bid,branchId:branch,actorId:uid,kind:'order',input:reversalInput({confirmed:false})})).status,400);
 console.log('PASS paid order reversal: linked order and sale, original receipt, restock choice, transfer without cash, branch isolation, audit, rollback, concurrent refund.');
 const loyalty=spawnSync(process.execPath,[path.join(__dirname,'test-loyalty-postgres.js')],{stdio:'inherit',env:process.env});assert.equal(loyalty.status,0,'Loyalty PostgreSQL regressions');


})().catch(error=>{console.error(error);process.exitCode=1;});
