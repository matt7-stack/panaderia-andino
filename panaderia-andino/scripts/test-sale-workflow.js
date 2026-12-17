'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const {test}=require('node:test'),assert=require('node:assert/strict');
const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
function section(src,a,b){
 const i=src.indexOf(a),j=src.indexOf(b,i);
 assert.ok(i>=0&&j>i);return src.slice(i,j);
}
function split(cash,quote=false){
 const fields={cashPart:{value:cash},paymentMethod:{value:'Mixto'},discount:{value:'30000'},bankPart:{}};
 const form={dataset:quote?{quoteTotal:'120000',quoteId:'abc'}:{},elements:{namedItem:k=>fields[k]},querySelector:()=>({}),querySelectorAll:()=>[{querySelector:k=>({value:k.includes('quantity')?'2':k.includes('unitPrice')?'75000':'p'})}]};
 return vm.runInNewContext(section(ui,'  function saleBreakdown(form)','  function refreshSale(')+'saleBreakdown(form)',{form,money:String});
}
test('ordinary and quoted sales split net price without duplicate rounding',()=>{
 for(const isQuote of [true,false]){
  const result=split('40.000',isQuote);
  assert.equal(result.cashAmount,40000);assert.equal(result.transferAmount,80000);
 }
});
test('mixed payment requires two positive whole amounts',()=>{
 for(const amount of ['0','40.00','-2','120000','150000','abc'])assert.equal(split(amount),null);
});
const check=section(api,'          const paymentMethod=String(input.paymentMethod||\'Efectivo\').trim().slice(0,40);','          const saleNumber=(draft?');
function validate(cash,bank,cashLicensed=true){
 return vm.runInNewContext('(()=>{'+check+'return 200})()',{input:{paymentMethod:'Mixto',cashAmount:cash,transferAmount:bank},total:120000,cashLicensed,draft:false,send:(_,code)=>code,res:{}});
}
test('server checks total, license and exact integer amounts independently',()=>{
 assert.equal(validate(40000,80000),200);
 assert.equal(validate(40000,80000,false),403);
 for(const amounts of [[40000,80001],[0,120000],[1.5,119998.5],['40000',80000],[-1,120001]])assert.equal(validate(...amounts),400);
});
test('quotes are not cash or inventory operations and caller items do not replace the quoted selection',()=>{
 const quote=section(api,'          if(draft){\n            await sql.transaction([','          const cashMethod=mixed?');
 assert.match(quote,/INSERT INTO app_sale_items/);
 assert.doesNotMatch(quote,/app_cash_movements|app_inventory_movements|app_branch_inventory/);
 assert.match(api,/const source=quote\|\|input/);
 assert.match(api,/AND status='draft' AND sale_number=\$\{quote\?\.sale_number/);
});
test('commissions follow seller, completed sales and historical product rate',()=>{
 const report=section(api,'const entries=await sql`WITH sales AS','return send(res,200,{period,entries}');
 assert.match(report,/s.status='completed'/);assert.match(report,/r.effective_at<=s.created_at/);
 assert.match(report,/GROUP BY a.actor_user_id/);assert.match(report,/r.product_id=i.product_id/);
});
