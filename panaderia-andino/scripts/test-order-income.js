'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {manualOnly,withCollectedOrders}=require('../lib/order-income');
const manual={id:'user-1',amount:100,type:'income'};
const cash={id:'order-income:sale-1',source:'order_sale',amount:25000,type:'income',payment:'Efectivo'};
const transfer={id:'order-income:sale-2',source:'order_sale',amount:25000,type:'income',payment:'Transferencia'};
test('automatic order income comes only from the canonical completed sales, even if echoed by an older client',async()=>{
 const sql=async()=>[{movements:[cash,transfer]}];
 assert.deepEqual(await withCollectedOrders(sql,'business',[manual,cash,cash,transfer]),[manual,cash,transfer]);
 assert.deepEqual(manualOnly([manual,cash,{...transfer,id:'other'}]),[manual]);
});
test('an annulled sale disappears from the projection; legacy income stays untouched',async()=>{
 const sql=async()=>[{movements:[transfer]}];
 assert.deepEqual(await withCollectedOrders(sql,'business',[manual,cash,transfer]),[manual,transfer]);
});
test('invalid database result fails closed',async()=>{
 await assert.rejects(()=>withCollectedOrders(async()=>[{}],'business',[manual]),/Invalid order income/);
});
