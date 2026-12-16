'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),{quote,handle}=require('../lib/legal-py');
const x={amount:120000,start:'2026-11-01',end:'2026-11-30',unused:'2026-11-21',setup:'done',custom:'done'};
test('solo saldo pagado, por día calendario',()=>{
 assert.deepEqual(quote(x),{days:30,left:10,refund:20000});
 assert.equal(quote({...x,unused:'2026-10-30'}).refund,60000);
 assert.equal(quote({...x,unused:'2026-12-01'}).refund,0);
 assert.equal(quote({...x,unused:x.end}).refund,2000);
 assert.equal(quote({...x,start:'2024-01-01',end:'2024-12-31',unused:'2024-07-02',amount:1224000}).refund,306000);
 assert.equal(quote({...x,amount:3,unused:x.start}).refund,2);
});
test('sin prorrateo automático si faltan datos o hay trabajos sin terminar',()=>{
 for(const v of [{start:null},{end:'2026-11-31'},{amount:-1},{amount:0},{custom:'pending'},{setup:'pending'},{unused:''},{end:'2026-10-10'}])assert.equal(quote({...x,...v}),null);
});
const run=(user,input,sql=()=>{throw Error('Unexpected query')})=>handle({req:{method:'POST'},user,sql,body:()=>input,send:(_,code,payload)=>({code,payload})});
test('permisos de titulares y administración',async()=>{
 assert.equal((await run({role:'employee',business_id:'b'},x)).code,403);
 assert.equal((await run({role:'admin',business_id:'b'},{action:'approve'})).code,400);
 const res=await run({is_platform_admin:true},{...x,action:'quote'});
 assert.equal(res.payload.refund,20000);
});
test('no se registra un pago sin aprobación, ni se duplica una decisión',async()=>{
 const i={id:'00000000-1111-2222-3333-444444444444',reason:'prueba'};
 for(const [action,previous] of [['paid',null],['paid',{action:'paid'}],['approve',{action:'approve'}]]){
 const res=await run({is_platform_admin:true},{...i,action},()=>[{details:{kind:'refund'},previous}]);assert.equal(res.code,409);
 }
});
const admin={id:'10000000-0000-4000-8000-000000000001',is_platform_admin:true};
const owner={id:'10000000-0000-4000-8000-000000000002',role:'admin',business_id:'10000000-0000-4000-8000-000000000003'};
const ticket={id:'10000000-0000-4000-8000-000000000004',license:'10000000-0000-4000-8000-000000000005',reason:'Caso de prueba',revision:'rev',action:'cancel',confirm:true};
const pending={status:'in_progress',details:{kind:'cancel',license:ticket.license},previous:{action:'approve'},revision:'rev'};
test('una baja exige aprobación, confirmación expresa y la licencia vinculada',async()=>{
 for(const input of [{confirm:false},{license:owner.id},{revision:null},{}]){
  let count=0;
  const res=await run(admin,{...ticket,...input},()=>{count++;return [Object.keys(input).length?pending:{...pending,previous:null}];});
  assert.equal(res.code,409);assert.equal(count,1);
 }
 assert.equal((await run(owner,ticket)).code,400);
});
test('un cambio concurrente no confirma una baja',async()=>{
 let calls=0;
 const r=await run(admin,ticket,parts=>{if(++calls===1)return [pending];const query=parts.join('?');assert.match(query,/l.updated_at::text=/);assert.match(query,/l.business_id=t.business_id/);return [];});
 assert.equal(r.code,409);assert.equal(calls,2);
});
test('no se acepta por defecto ni con una versión anterior',async()=>{
 const {version}=require('../lib/legal-py');
 for(const [accepted,v] of [[false,version],[true,'anterior'],['true',version]]){
  assert.equal((await run(owner,{action:'accept',accepted,version:v,license:ticket.license})).code,400);
 }
});
test('un recordatorio indica qué revisar, sin borrar datos',async()=>{
 const {reminders}=require('../lib/legal-py');let calls=0;
 const alerts=await reminders(async parts=>{assert.doesNotMatch(parts.join('?'),/\b(delete|update|insert)\b/i);return ++calls===1?[{document:'terms',overdue:true},{document:'privacy',overdue:false}]:[{business:'Ficticio'}];});
 assert.equal(alerts.length,2);assert.match(alerts[0].message,/Términos/);assert.doesNotMatch(alerts[0].message,/Privacidad/);
});
test('solo administración programa revisiones y no admite fechas inexistentes',async()=>{
 const q={action:'review',document:'terms',due:'2030-02-30'};
 assert.equal((await run(admin,q)).code,400);
 assert.equal((await run(owner,{...q,due:'2030-01-01'})).code,400);
});
