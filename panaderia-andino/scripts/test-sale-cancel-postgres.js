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
run(`CREATE TABLE app_sales(id uuid PRIMARY KEY,business_id uuid,branch_id uuid,sale_number text,total numeric,payment_method text,status text,order_income_managed boolean);
CREATE TABLE app_sale_items(business_id uuid,sale_id uuid,product_id uuid,quantity numeric,unit_cost numeric,inventory_tracked boolean);
CREATE TABLE app_branch_inventory(business_id uuid,branch_id uuid,product_id uuid,stock numeric,updated_at timestamptz,PRIMARY KEY(business_id,branch_id,product_id));
CREATE TABLE app_cash_sessions(id uuid PRIMARY KEY,business_id uuid,branch_id uuid,status text,opened_at timestamptz);
CREATE TABLE app_cash_timers(session_id uuid,mode text,due_at timestamptz);
CREATE TABLE app_cash_movements(id uuid DEFAULT gen_random_uuid(),business_id uuid,branch_id uuid,cash_session_id uuid,movement_type text,category text,description text,amount numeric CHECK(amount>0),payment_method text,reference text,actor_user_id uuid);
CREATE TABLE app_inventory_movements(id uuid DEFAULT gen_random_uuid(),business_id uuid,branch_id uuid,product_id uuid,movement_type text,quantity numeric,unit_cost numeric,reference text,actor_user_id uuid);
CREATE TABLE app_audit_logs(id uuid DEFAULT gen_random_uuid(),business_id uuid,actor_user_id uuid,action text,entity_type text,entity_id text,details jsonb);`);
function seed({method='Efectivo',receipt=100,open=true,prior=false,timer=false,linked=false,number='VTA-QA',total=100,stock=true,duplicate=false,previousRefund=false}={}){
 run(`TRUNCATE app_sales,app_sale_items,app_branch_inventory,app_cash_sessions,app_cash_timers,app_cash_movements,app_inventory_movements,app_audit_logs;
 INSERT INTO app_sales VALUES(${q(id)},${q(bid)},${q(branch)},${q(number)},${total},${q(method)},'completed',${linked});
 INSERT INTO app_sale_items VALUES(${q(bid)},${q(id)},${q(product)},1,20,true);
 ${stock?`INSERT INTO app_branch_inventory VALUES(${q(bid)},${q(branch)},${q(product)},9,now());`:''}
 INSERT INTO app_branch_inventory VALUES(${q(bid)},${q(other)},${q(product)},99,now());
 INSERT INTO app_cash_sessions VALUES(${q(session)},${q(bid)},${q(branch)},${q(open?'open':'closed')},${prior?"now()-interval '1 day'":"now()"});
 ${timer?`INSERT INTO app_cash_timers VALUES(${q(session)},'auto',now()-interval '1 minute');`:''}
 ${receipt===null?'':`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'income','Ventas',${receipt},'Efectivo',${q(number)});`}
 ${duplicate?`INSERT INTO app_cash_movements SELECT gen_random_uuid(),business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id FROM app_cash_movements;`:''}
 ${previousRefund?`INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,amount,payment_method,reference) VALUES(${q(bid)},${q(branch)},${q(session)},'expense','Anulación de venta',100,'Efectivo',${q(number)});`:''}`);
}
function state(){return JSON.parse(run(`SELECT json_build_object('status',(SELECT status FROM app_sales),'stock',(SELECT stock FROM app_branch_inventory WHERE branch_id=${q(branch)}),'other',(SELECT stock FROM app_branch_inventory WHERE branch_id=${q(other)}),'refund',(SELECT coalesce(sum(amount),0) FROM app_cash_movements WHERE movement_type='expense'),'movements',(SELECT count(*) FROM app_inventory_movements),'audit',(SELECT count(*) FROM app_audit_logs));`));}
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
})().catch(error=>{console.error(error);process.exitCode=1;});
