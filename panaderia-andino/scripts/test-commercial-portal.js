'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {publicCatalog}=require('../lib/commercial-portal');
const {calculate,missingPrerequisites,quoteBreakdown,reconcileSelection}=require('../commercial-portal');
const plans=[{plan_key:'basic',display_name:'Básico',setup_amount:'1200000',monthly_amount:'120000',configuration_amount:'250000',permanent_price:'4800000',annual_discount_percent:'15',user_limit:10,modules:['dashboard'],module_prices:{reports:{monthly:20000,setup:100000},secret:{monthly:1}},private_note:'not public'}];
const modules=[{module_key:'dashboard',title:'Inicio',commercial_mode:'core',active:true,implemented:true,setup_price:0,monthly_price:0},{module_key:'reports',title:'Informes',commercial_mode:'core',active:true,implemented:true,setup_price:150000,monthly_price:25000},{module_key:'delivery',title:'Entregas',commercial_mode:'addon',active:true,implemented:true,setup_price:150000,monthly_price:25000},{module_key:'secret',title:'Inactivo',commercial_mode:'core',active:false,implemented:true,setup_price:1,monthly_price:1}];
test('public projection excludes private and inactive data and applies plan-specific prices',()=>{const c=publicCatalog(plans,modules,{enabled:true,whatsapp_phone:'595981000000',internal:'private'});assert.equal(c.whatsapp,'595981000000');assert.deepEqual(c.plans[0].included,['dashboard']);assert.equal(c.modules.length,3);assert.deepEqual(c.plans[0].extras.find(x=>x.key==='reports'),{key:'reports',setup:100000,monthly:20000});assert(!JSON.stringify(c).includes('private'));assert(!JSON.stringify(c).includes('secret'));});
test('monthly and annual totals, optional configuration, no double charges',()=>{const p=publicCatalog(plans,modules,null).plans[0];assert.deepEqual(calculate(p,['dashboard','reports','reports'],'monthly',true),{initial:1550000,monthly:140000,annual:null,firstRecurring:20000,payable:1570000,items:[{key:'reports',setup:100000,monthly:20000}]});const annual=calculate(p,['reports'],'annual',false);assert.equal(annual.annual,1428000);assert.equal(annual.payable,2626000);});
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
 assert.equal(calculate(p,[],'monthly',false).payable,1200000);
 const valid=calculate(p,['users','employees'],'monthly',false);
 assert.equal(valid.payable,1490000);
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
  ['monthly',[],false,[1200000,0,120000,1200000]],
  ['annual',[],false,[1200000,1122000,1224000,2322000]],
  ['annual',['reports'],true,[1550000,1326000,1428000,2876000]],
  ['permanent',['reports'],false,[4900000,20000,4920000]],
  ['permanent',[],false,[4800000,0,4800000]],
 ];
 for(const [mode,extras,configuration,expected] of scenarios){
  const q=calculate(p,extras,mode,configuration),rows=quoteBreakdown(p,mode,q);
  assert.deepEqual(rows.map(([,value])=>value),expected);
  assert.equal(rows.at(-1)[0],'Total inicial estimado');
  assert.equal(rows.at(-1)[1],q.payable);
  if(mode==='annual'){
   assert.match(rows[1][0],/11 meses del plan/);
   assert.match(rows[2][0],/no se cobra hoy/);
   assert.equal(rows[0][1]+rows[1][1],rows.at(-1)[1]);
  }else {
   assert.match(rows[1][0],mode==='permanent'?/módulos adicionales/:/Complementos recurrentes/);
   assert.equal(rows[0][1]+rows[1][1],rows.at(-1)[1]);
  }
 }
});


test('catalog refresh only preserves explicitly selected, still available extras on the same plan',()=>{
 const basic=publicCatalog(plans,modules,null).plans[0],other={...basic,key:'professional'};
 const initial=['reports','delivery','reports','unknown'];
 assert.deepEqual(reconcileSelection([basic,other],basic.key,['reports']),{plan:basic,selected:['reports'],replaced:false,removed:false});
 assert.deepEqual(reconcileSelection([other,basic],basic.key,initial),{plan:basic,selected:['reports','delivery'],replaced:false,removed:true});
 assert.deepEqual(reconcileSelection([other],basic.key,initial),{plan:other,selected:[],replaced:true,removed:false});
 assert.deepEqual(reconcileSelection([basic],'',[]),{plan:basic,selected:[],replaced:false,removed:false});
 const modified={...basic,included:[...basic.included,'delivery'],extras:[{key:'reports',setup:null,monthly:20000},{key:'delivery',setup:1,monthly:1}]};
 assert.deepEqual(reconcileSelection([modified],basic.key,['reports','delivery']),{plan:modified,selected:[],replaced:false,removed:true});
});

test('actual quote UI hides old estimates during refresh and recovers without inheriting extra charges',async()=>{
 const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
 class MockElement{
  constructor(tag){this.tagName=tag;this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.children=[];this.listeners={};this.style={};this._text='';}
  set textContent(v){this._text=String(v);this.children=[];}
  get textContent(){return this._text+this.children.map(n=>n.textContent).join('');}
  append(...nodes){this.children.push(...nodes);}
  replaceChildren(...nodes){this._text='';this.children=nodes;if(this.tagName==='plan')this.value=nodes[0]?.value||'';}
  addEventListener(event,fn){this.listeners[event]=fn;}
  click(){return this.listeners.click?.();}
  change(){return this.listeners.change?.();}
  scrollIntoView(){}
 }
 const ids=['plan','configurationPrice','planCards','extras','totals','mode','configuration','contact','copy','copyStatus','catalogStatus','reload','cotizar','prospect'];
 const dom=Object.fromEntries(ids.map(k=>[k,new MockElement(k)]));
 dom.mode.value='monthly';dom.cotizar.hidden=true;
 const requests=[];
 const context=vm.createContext({document:{getElementById:id=>dom[id],createElement:tag=>new MockElement(tag)},fetch:()=>new Promise(resolve=>requests.push(resolve)),AbortSignal,Intl,Date,window:{}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../commercial-portal.js'),'utf8'),context);
 const tick=()=>new Promise(resolve=>setImmediate(resolve));
 const send=async(payload,ok=true)=>{assert.equal(requests.length,1);requests.shift()({ok,json:async()=>payload});await tick();};
 const initial=publicCatalog(plans,modules,{enabled:true,whatsapp_phone:'595981000000'});
 const basic=initial.plans[0];
 assert.equal(dom.cotizar.hidden,true);assert.equal(dom.copy.disabled,true);
 await send(initial);assert.equal(dom.plan.value,basic.key);assert.equal(dom.cotizar.hidden,false);assert.equal(dom.copy.disabled,false);
 const extra=()=>dom.extras.children.find(n=>n.textContent.includes('Informes')).children[0];
 extra().checked=true;extra().change();dom.configuration.checked=true;dom.configuration.change();dom.mode.value='annual';dom.mode.change();dom.prospect.value='QA ficticio';
 const refresh=dom.reload.click();
 assert.equal(dom.cotizar.hidden,true);assert.equal(dom.planCards.hidden,true);assert.equal(dom.copy.disabled,true);assert.equal(dom.contact.disabled,true);
 await send(initial);await refresh;
 assert.equal(extra().checked,true);assert.equal(dom.configuration.checked,true);assert.equal(dom.mode.value,'annual');
 const replacement={...basic,key:'replacement',name:'Plan QA de reemplazo'};
 const broken=dom.reload.click();await send(null,false);await broken;
 assert.equal(dom.cotizar.hidden,true);assert.equal(dom.totals.textContent,'');assert.equal(dom.copy.disabled,true);
 const recovery=dom.reload.click();await send({...initial,plans:[replacement]});await recovery;
 assert.equal(dom.plan.value,'replacement');assert.equal(extra().checked,false);assert.equal(dom.configuration.checked,false);assert.equal(dom.mode.value,'monthly');
 assert.equal(dom.prospect.value,'QA ficticio');assert.match(dom.catalogStatus.textContent,/licencia anterior ya no está disponible/);
 assert.equal(dom.cotizar.hidden,false);assert.equal(dom.planCards.hidden,false);assert.equal(dom.reload.disabled,false);
});

test('approved first-month model: initial and renewal prices for all three plans',()=>{
 for(const [setup,monthly,annualInitial,annualRenewal] of [[1200000,120000,2322000,1224000],[1500000,200000,3370000,2040000],[2000000,320000,4992000,3264000]]){
  const p={...publicCatalog(plans,modules,null).plans[0],setup,monthly};
  const m=calculate(p,[],'monthly',false),a=calculate(p,[],'annual',false);
  assert.equal(m.payable,setup);assert.equal(m.monthly,monthly);
  assert.equal(a.payable,annualInitial);assert.equal(a.annual,annualRenewal);
 }
});
