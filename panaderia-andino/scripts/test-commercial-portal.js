'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {publicCatalog}=require('../lib/commercial-portal');
const {calculate,missingPrerequisites,quoteBreakdown}=require('../commercial-portal');
const plans=[{plan_key:'basic',display_name:'Básico',setup_amount:'1200000',monthly_amount:'120000',configuration_amount:'250000',permanent_price:'4800000',annual_discount_percent:'15',user_limit:10,modules:['dashboard'],module_prices:{reports:{monthly:20000,setup:100000},secret:{monthly:1}},private_note:'not public'}];
const modules=[{module_key:'dashboard',title:'Inicio',commercial_mode:'core',active:true,implemented:true,setup_price:0,monthly_price:0},{module_key:'reports',title:'Informes',commercial_mode:'core',active:true,implemented:true,setup_price:150000,monthly_price:25000},{module_key:'delivery',title:'Entregas',commercial_mode:'addon',active:true,implemented:true,setup_price:150000,monthly_price:25000},{module_key:'secret',title:'Inactivo',commercial_mode:'core',active:false,implemented:true,setup_price:1,monthly_price:1}];
test('public projection excludes private and inactive data and applies plan-specific prices',()=>{const c=publicCatalog(plans,modules,{enabled:true,whatsapp_phone:'595981000000',internal:'private'});assert.equal(c.whatsapp,'595981000000');assert.deepEqual(c.plans[0].included,['dashboard']);assert.equal(c.modules.length,3);assert.deepEqual(c.plans[0].extras.find(x=>x.key==='reports'),{key:'reports',setup:100000,monthly:20000});assert(!JSON.stringify(c).includes('private'));assert(!JSON.stringify(c).includes('secret'));});
test('monthly and annual totals, optional configuration, no double charges',()=>{const p=publicCatalog(plans,modules,null).plans[0];assert.deepEqual(calculate(p,['dashboard','reports','reports'],'monthly',true),{initial:1550000,monthly:140000,annual:null,payable:1690000,items:[{key:'reports',setup:100000,monthly:20000}]});const annual=calculate(p,['reports'],'annual',false);assert.equal(annual.annual,1428000);assert.equal(annual.payable,2728000);});
test('permanent license and unavailable prices',()=>{const p=publicCatalog(plans,modules,null).plans[0];assert.equal(calculate({...p,included:[...p.included,'products','sales','inventory','cash']},['delivery'],'permanent',false).payable,4975000);assert.equal(calculate({...p,monthly:null},[],'monthly',false),null);assert.equal(calculate({...p,permanent:0},[],'permanent',false),null);});
test('contact hidden when disabled and invalid',()=>{assert.equal(publicCatalog(plans,modules,{enabled:false,whatsapp_phone:'595981000000'}).whatsapp,null);assert.equal(publicCatalog(plans,modules,{enabled:true,whatsapp_phone:'123'}).whatsapp,null);});

test('invalid or unsafe money never becomes a zero or rounded unsafe quote',()=>{const p=publicCatalog(plans,modules,null).plans[0];assert.equal(calculate({...p,monthly:0.5},[],'monthly',false),null);assert.equal(calculate({...p,monthly:Number.MAX_SAFE_INTEGER},[],'annual',false),null);assert.equal(calculate({...p,setup:Number.MAX_SAFE_INTEGER},[],'monthly',false),null);assert.equal(publicCatalog([{...plans[0],monthly_amount:true}],modules,null).plans[0].monthly,null);assert.equal(publicCatalog([{...plans[0],monthly_amount:'   '}],modules,null).plans[0].monthly,null);});

test('annual discount preserves fractional percentages and rejects invalid pricing',()=>{
 const p=publicCatalog([{...plans[0],annual_discount_percent:'15.25'}],modules,null).plans[0];
 assert.equal(p.annualDiscount,15.25);
 assert.equal(calculate(p,['reports'],'annual',false).annual,1423800);
 for(const discount of [null,true,-1,101,'15',15.255,Infinity]){
   assert.equal(calculate({...p,annualDiscount:discount},[],'annual',false),null);
 }
 assert.equal(publicCatalog([{...plans[0],annual_discount_percent:'101'}],modules,null).plans[0].annualDiscount,null);
 assert.equal(calculate(p,['unknown'],'monthly',false),null);
 assert.equal(calculate(p,'reports','monthly',false),null);
 assert.equal(calculate({...p,extras:[p.extras[0],p.extras[0]]},['reports'],'monthly',false),null);
 assert.equal(calculate(p,['dashboard','reports','reports'],'monthly',false).monthly,140000);
});


test('commercial quotes require licensed prerequisites without adding modules or charges implicitly',()=>{
 const p={name:'Básico',setup:1200000,monthly:120000,permanent:4800000,configuration:250000,annualDiscount:15,included:['dashboard','products','sales','inventory','cash','delivery'],extras:[{key:'users',setup:100000,monthly:15000},{key:'employees',setup:150000,monthly:25000}]};
 assert.deepEqual(missingPrerequisites(p,['users']),['employees']);
 for(const mode of ['monthly','annual','permanent'])assert.equal(calculate(p,['users'],mode,false),null);
 assert.equal(calculate(p,[],'monthly',false).payable,1320000);
 const valid=calculate(p,['users','employees'],'monthly',false);
 assert.equal(valid.payable,1610000);
 assert.deepEqual(valid.items.map(x=>x.key),['users','employees']);
 const broken={...p,included:['dashboard','delivery']};
 assert.deepEqual(missingPrerequisites(broken,[]),['products','sales','inventory','cash']);
 assert.equal(calculate(broken,[],'monthly',false),null);
 const inventory={...p,included:['dashboard','inventory']};
 assert.equal(calculate(inventory,[],'monthly',false),null);
});

test('shared quote breakdown separates amounts due from reference in all modalities',()=>{
 const p=publicCatalog(plans,modules,null).plans[0];
 const scenarios=[
  ['monthly',[],false,[1200000,120000,1320000]],
  ['annual',[],false,[1200000,1224000,120000,2424000]],
  ['annual',['reports'],true,[1550000,1428000,140000,2978000]],
  ['permanent',['reports'],false,[4900000,20000,4920000]],
  ['permanent',[],false,[4800000,0,4800000]],
 ];
 for(const [mode,extras,configuration,expected] of scenarios){
  const q=calculate(p,extras,mode,configuration),rows=quoteBreakdown(p,mode,q);
  assert.deepEqual(rows.map(([,value])=>value),expected);
  assert.equal(rows.at(-1)[0],'Total inicial estimado');
  assert.equal(rows.at(-1)[1],q.payable);
  if(mode==='annual'){
   assert.equal(rows[1][0],'Pago anual (15% de descuento)');
   assert.match(rows[2][0],/solo referencia, no es otro cobro/);
   assert.equal(rows[0][1]+rows[1][1],rows.at(-1)[1]);
  }else {
   assert.match(rows[1][0],mode==='permanent'?/módulos adicionales/:/^Mensualidad$/);
   assert.equal(rows[0][1]+rows[1][1],rows.at(-1)[1]);
  }
 }
});
