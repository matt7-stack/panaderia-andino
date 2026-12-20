'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{allowed,operation,teamQuestion}=require('../lib/matt-ai');
const owner={role:'admin',is_platform_admin:false,license_is_valid:true,business_modules:['matt_ai','cash','users','employees'],license_modules:['matt_ai','cash','users','employees']};
const admin={is_platform_admin:true};
const id='ab7ef837-0783-4b28-882d-d59ac2ec0132';
test('global suspension overrides administrator access',()=>{assert.equal(allowed(admin,false,true).available,false);assert.equal(allowed(admin,true,false).available,true);});
test('business owner, supervisor and employees are denied even with old AI addon',()=>{for(const role of ['admin','supervisor','employee']){const u={...owner,role};assert.deepEqual(allowed(u,true,true),{available:false,expense:false,employee:false,admin:false});assert.equal(operation(u,{available:true,admin:true},{action:'business',confirm:true,requestId:id,name:'Empresa',ownerName:'QA',email:'qa@example.invalid',plan:'basic'}),null);}});
test('only confirmed admin pending business creation remains, no client mutation',()=>{let b={action:'business',confirm:true,requestId:id,name:'Empresa QA',ownerName:'Usuario QA',email:'qa@example.invalid',plan:'basic'};let c=allowed(admin,true,false);assert.equal(operation(admin,c,{...b,confirm:false}),null);assert.equal(operation(admin,c,{...b,action:'employee'}),null);assert.equal(operation(admin,c,{...b,action:'expense'}),null);assert.equal(operation(admin,c,{...b,plan:'wrong'}),null);const op=operation(admin,c,b);assert.equal(op.path,'/api/admin/businesses');assert.equal(op.body.activationMode,'pending');assert.equal(op.body.activateTrial,false);});
test('team assistant requires AI permission and global enablement first',async()=>{const calls=[];const read=async s=>{calls.push(s);return {error:'forbidden'}};assert.deepEqual(await teamQuestion(read,'Licencias'),{error:'forbidden'});assert.deepEqual(calls,['ai']);assert.match((await teamQuestion(async()=>({rows:[{setting_key:'matt_ai',enabled:false}]}),'Licencias')).answer,/suspendido/);});
test('team question respects the requested section, returns only bounded count and no private records',async()=>{let calls=[];const read=async s=>{calls.push(s);return s==='ai'?{rows:[{setting_key:'matt_ai',enabled:true}]}:{rows:[{private:'SECRET'}]}};let r=await teamQuestion(read,'Licencias');assert.deepEqual(calls,['ai','licenses']);assert.match(r.answer,/1 registros/);assert.doesNotMatch(JSON.stringify(r),/SECRET/);assert.deepEqual(await teamQuestion(async s=>s==='ai'?{rows:[{setting_key:'matt_ai',enabled:true}]}:{error:'forbidden'},'Licencias'),{error:'forbidden'});calls=[];assert.match((await teamQuestion(read,'Crear nuevo negocio')).answer,/No realizo cambios/);assert.deepEqual(calls,['ai']);});
test('team query validates input before reading',async()=>{for(const q of [{},'', 'a'.repeat(501)])assert.deepEqual(await teamQuestion(()=>{throw Error('must not read')},q),{error:'invalid_input'});});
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
 const user={...admin,id};
 assert.equal(await reserveCreation(sql,user,id,'business_create'),true);
 assert.equal(await reserveCreation(sql,user,id,'business_create'),false);
 assert.equal(await reserveCreation(sql,user,'not-an-id','business_create'),false);
 assert.equal(calls.length,2);
});
