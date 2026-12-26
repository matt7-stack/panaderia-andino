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
test('internal order intake checks the tenant-scoped entitlement, never the private unscoped helper',()=>{
 const fs=require('node:fs'), path=require('node:path');
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const migration=fs.readFileSync(path.join(__dirname,'../migrations/20261225_internal_catalog_intake_entitlement.sql'),'utf8');
 assert.match(api,/AND public\.app_catalog_internal_intake_entitled\(\$\{businessId\}/);
 assert.doesNotMatch(api,/AND public\.app_catalog_intake_entitled\(\$\{businessId\}/);
 for(const guard of ['app_context_is_valid() IS TRUE','app_context_is_platform_admin() IS FALSE','app_context_business_id()=bid','u.id=public.app_context_user_id()','u.business_id=bid','u.active AND NOT u.is_platform_admin','ELSE FALSE END','REVOKE ALL ON FUNCTION public.app_catalog_internal_intake_entitled(uuid,text) FROM PUBLIC']) assert.ok(migration.includes(guard),guard);
 assert.match(migration,/GRANT EXECUTE ON FUNCTION public\.app_catalog_internal_intake_entitled\(uuid,text\) TO mattsystem_app,panaderia_owner/);
 assert.doesNotMatch(migration,/GRANT EXECUTE ON FUNCTION public\.app_catalog_intake_entitled\(/);
 assert.ok(api.includes("'20261225_internal_catalog_intake_entitlement'"));
 assert.ok(api.includes('row.scoped_order_entitlement === true'));
});
