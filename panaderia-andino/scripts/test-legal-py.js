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
