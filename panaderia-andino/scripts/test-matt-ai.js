'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{allowed,operation}=require('../lib/matt-ai');
const owner={role:'admin',is_platform_admin:false,license_is_valid:true,business_modules:['matt_ai','cash','users','employees'],license_modules:['matt_ai','cash','users','employees']};
const id='ab7ef837-0783-4b28-882d-d59ac2ec0132';
test('global suspension overrides every license and admin actions',()=>{assert.equal(allowed(owner,false,true).available,false);assert.equal(allowed({is_platform_admin:true},false,false).available,false);});
test('addon and both license and business config required',()=>{assert.equal(allowed(owner,true,false).available,false);assert.equal(allowed({...owner,license_is_valid:false},true,true).available,false);assert.equal(allowed({...owner,license_modules:['cash']},true,true).available,false);assert.equal(allowed(owner,true,true).available,true);});
test('employee creation is owner-only, cash permission explicit',()=>{const supervisor={...owner,role:'supervisor',permissions:{'cash.manage':true}};const c=allowed(supervisor,true,true);assert.equal(c.employee,false);assert.equal(c.expense,true);assert.equal(allowed({...supervisor,permissions:{}},true,true).expense,false);});
test('no arbitrary routing; confirmation required; ignore user-supplied tenant, role escalation and permissions',()=>{const c=allowed(owner,true,true),input={action:'employee',name:'Test',email:'test@example.invalid',role:'employee',businessId:'other',permissions:{admin:true},requestId:id};assert.equal(operation(owner,c,input),null);assert.equal(operation(owner,c,{...input,confirm:true,role:'admin'}),null);assert.deepEqual(operation(owner,c,{...input,confirm:true}),{path:'/api/business/users',body:{name:'Test',email:'test@example.invalid',role:'employee',delivery:'link',permissions:{}}});assert.equal(operation(owner,c,{...input,action:'delete',confirm:true}),null);});
test('expenses retain same idempotency key and explicit branch; raw payload fields not passed',()=>{const c=allowed(owner,true,true),input={action:'expense',confirm:true,requestId:id,branchId:id,item:{amount:1000,date:'2026-12-04',category:'Insumos',description:'Harina',payment:'Efectivo',cashMode:'current',businessId:'other'}};const op=operation(owner,c,input);assert.equal(op.path,'/api/business/erp');assert.equal(op.body.requestId,id);assert.equal(op.body.action,'expenses_batch');assert.equal(op.body.items[0].businessId,undefined);assert.equal(operation(owner,c,{...input,branchId:'all'}),null);});

test('guided operations reject malformed types, invalid amounts, dates and permissions',()=>{
 const c=allowed(owner,true,true);
 const expense={action:'expense',confirm:true,requestId:id,branchId:id,item:{amount:1000,date:'2026-12-04',category:'Insumos',description:'Harina',payment:'Efectivo',cashMode:'current'}};
 for(const item of [{amount:'1000'},{amount:0},{amount:Infinity},{date:'2026-02-30'},{description:{text:'bad'}},{category:'\u0000'},{payment:'unsupported'},{cashMode:'none'}])assert.equal(operation(owner,c,{...expense,item:{...expense.item,...item}}),null);
 assert.equal(operation({...owner,role:'employee'},c,expense),null);
 assert.equal(operation(owner,c,{...expense,requestId:[id]}),null);
 assert.equal(operation(owner,c,{action:'employee',confirm:true,requestId:id,name:['Name'],email:'test@example.invalid',role:'employee'}),null);
 assert.equal(operation(owner,c,{action:'employee',confirm:true,requestId:id,name:'Name',email:'invalid',role:'employee'}),null);
});
test('non-idempotent creation reserves each actor and request once under a transaction lock',async()=>{
 const {reserveCreation}=require('../lib/matt-ai');
 const seen=new Set(),calls=[];
 const sql=(strings,...values)=>({text:strings.join('?'),values});
 sql.transaction=async items=>{
  calls.push(items);assert.match(items[0].text,/pg_advisory_xact_lock/);
  assert.match(items[1].text,/NOT EXISTS\(SELECT 1 FROM app_audit_logs/);
  assert.match(items[1].text,/business_id IS NOT DISTINCT FROM/);
  assert.match(items[1].text,/setting_key='matt_ai' AND enabled/);
  const key=JSON.stringify(items[1].values.slice(0,3));
  if(seen.has(key))return [[],[]];seen.add(key);return [[],[{id:1}]];
 };
 const user={...owner,id,business_id:'dc3c872a-0783-4b28-882d-d59ac2ec0132'};
 assert.equal(await reserveCreation(sql,user,id,'employee'),true);
 assert.equal(await reserveCreation(sql,user,id,'employee'),false);
 assert.equal(await reserveCreation(sql,user,'not-an-id','employee'),false);
 assert.equal(calls.length,2);
});
