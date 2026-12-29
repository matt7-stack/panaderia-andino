'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','app.bundle.html'),'utf8');
const source=html.split('// BEGIN CLIENT_SCOPED_FLIGHT')[1].split('// END CLIENT_SCOPED_FLIGHT')[0];
const ctx=vm.createContext({});vm.runInContext(source,ctx);
test('concurrent client reads share one operation; different sessions or variants remain independent',async()=>{
 const run=ctx.msCreateClientFlight(),auth={},user={},scope={auth,user,business:'one',variant:'version'};
 let calls=0,finish;
 const first=run(scope,()=>{calls++;return new Promise(r=>finish=r);});
 assert.equal(run({...scope},()=>{throw Error('duplicate');}),first);
 await Promise.resolve();assert.equal(calls,1);
 const second=run({...scope,user:{}},()=>{calls++;return 'other';});
 assert.notEqual(second,first);assert.equal(await second,'other');
 finish('first');assert.equal(await first,'first');
 assert.equal(await run(scope,()=>{calls++;return 'fresh';}),'fresh');assert.equal(calls,3);
});
test('failed operation can be retried; an old completion cannot clear a newer in-flight read',async()=>{
 const run=ctx.msCreateClientFlight(),scope={auth:{},user:{},business:'one',variant:'hydrate'};
 await assert.rejects(run(scope,()=>{throw Error('network');}),/network/);
 let finishOld,finishNew;
 const old=run(scope,()=>new Promise(r=>finishOld=r));
 const next={...scope,business:'two'},newer=run(next,()=>new Promise(r=>finishNew=r));
 await Promise.resolve();finishOld(1);await old;
 assert.equal(run(next,()=>{throw Error('duplicate');}),newer);
 finishNew(2);assert.equal(await newer,2);
});
test('category options stay intact during repeated searches and rebuild when available categories change',()=>{
 const select={value:'Ventas',options:[{value:'all'},{value:'Ventas'},{value:'Otros'}]};
 let writes=0;
 Object.defineProperty(select,'innerHTML',{set(value){writes++;this.options=[...value.matchAll(/value="([^"]+)"/g)].map(m=>({value:m[1]}));}});
 const type={value:'income'},state={categories:{income:['Ventas','Otros'],expense:['Alquiler']}};
 const code=html.slice(html.indexOf('  function refreshMovementFilters() {'),html.indexOf('  function renderMovements() {'));
 const local=vm.createContext({$:id=>id==='#movementCategoryFilter'?select:type,state,escapeHTML:String});
 vm.runInContext(code,local);
 for(let i=0;i<100;i++)local.refreshMovementFilters();
 assert.equal(writes,0);assert.equal(select.value,'Ventas');
 type.value='expense';local.refreshMovementFilters();assert.equal(writes,1);assert.equal(select.value,'all');
 type.value='all';local.refreshMovementFilters();assert.equal(writes,2);
});
test('runtime redirects verify the current session and digest; hydration and version have separate flights',()=>{
 assert.match(html,/const msHydrateFlight=msCreateClientFlight\(\)/);
 assert.match(html,/const msVersionFlight=msCreateClientFlight\(\)/);
 const code=html.slice(html.indexOf('  const ensureBusinessRuntimeVersion='),html.indexOf('  const applyInitialRoute ='));
 assert.match(code,/const result=await auth\.api\(/);
 assert.match(code,/if\(!current\(\)\)return false;\s*destination\.search/);
 assert.match(code,/actual!==String\(result\.sha256\)/);
 assert.match(code,/destination\.origin!==window\.location\.origin/);
});

test('owner home skips network reads while hidden and resumes with the existing TTL and single-flight',async()=>{
 const shell=fs.readFileSync(require('node:path').join(__dirname,'..','client-shell.js'),'utf8');
 const code=shell.slice(shell.indexOf(' function queueBoardRefresh('),shell.indexOf(" period.addEventListener('change'"));
 let now=100000,calls=0;
 const local=vm.createContext({
  document:{hidden:true},navigator:{onLine:true},Date:{now:()=>now},
  home:{classList:{contains:()=>true},dataset:{msHomeView:'launch'}},
  window:{PanaderiaAuth:{user:{role:'owner'}},MattsystemHomeData:async()=>{calls++;return {data:{}}}},
  enabled:()=>true,actual:()=>[],buildBoard:()=>{},boardAt:0,boardBusy:false,boardEpoch:1,boardRevision:0,boardQueued:false,boardKey:'scope',boardData:null,requestAnimationFrame:fn=>fn()
 });
 vm.runInContext(code,local);
 local.refreshBoard(true);assert.equal(calls,0,'Hidden tab must not fetch even when forced');
 local.document.hidden=false;local.refreshBoard();local.refreshBoard();assert.equal(calls,1);
 await new Promise(resolve=>setImmediate(resolve));assert.equal(local.boardBusy,false);
 local.refreshBoard();assert.equal(calls,1,'Repeated visible refresh uses TTL');
 now+=45001;local.refreshBoard();assert.equal(calls,2);
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(shell,/document\.addEventListener\('visibilitychange',\(\)=>\{if\(!document\.hidden\)refreshBoard\(\);\}\)/);
});


test('home navigation reuses the scoped TTL; mutation bursts and in-flight changes refresh exactly once',async()=>{
 const shell=fs.readFileSync(require('node:path').join(__dirname,'..','client-shell.js'),'utf8');
 const code=shell.slice(shell.indexOf(' function queueBoardRefresh('),shell.indexOf(' setInterval(()=>refreshBoard(),45000);'));
 let now=100000,calls=0,active=true,value=100,hold=false,resolve;
 const frames=[],events={};
 const local=vm.createContext({
  document:{hidden:false,addEventListener(){}},navigator:{onLine:true},Date:{now:()=>now},
  home:{classList:{contains:()=>active},dataset:{msHomeView:'launch'}},
  window:{PanaderiaAuth:{user:{role:'owner'}},addEventListener:(name,fn)=>events[name]=fn,MattsystemHomeData:()=>{calls++;const snapshot={amount:value};return hold?new Promise(r=>resolve=()=>r(snapshot)):Promise.resolve(snapshot);}},
  period:{addEventListener(){}},chartSource:{addEventListener(){}},activityButton:{addEventListener(){}},
  enabled:()=>true,actual:()=>[],buildBoard:()=>{},boardAt:0,boardBusy:false,boardEpoch:1,boardRevision:0,boardQueued:false,boardKey:'scope',boardData:null,
  requestAnimationFrame:fn=>frames.push(fn)
 });
 const settle=()=>new Promise(r=>setImmediate(r));
 const tick=async()=>{for(const fn of frames.splice(0))fn();await settle();};
 vm.runInContext(code,local);
 local.refreshBoard();await settle();assert.equal(calls,1);
 for(let i=0;i<10;i++){
  active=false;events['panaderia:pagenavigate']();await tick();
  active=true;events['panaderia:pagenavigate']();await tick();
 }
 assert.equal(calls,1,'Ten returns to Home in 45 seconds must reuse the first read');
 value=200;events['mattsystem:home-data-changed']();events['mattsystem:operation-recorded']();events['mattsystem:sale-changed']();
 assert.equal(frames.length,1);await tick();assert.equal(calls,2);assert.equal(local.boardData.amount,200);
 hold=true;value=300;events['mattsystem:home-data-changed']();await tick();assert.equal(calls,3);
 value=400;events['mattsystem:home-data-changed']();await tick();assert.equal(calls,3,'never overlap reads in one scope');
 hold=false;resolve();await settle();assert.equal(local.boardData.amount,200,'a stale in-flight snapshot must not overwrite the previous confirmed data');
 await tick();assert.equal(calls,4);assert.equal(local.boardData.amount,400);
 active=false;value=500;events['panaderia:expenses-saved']();await tick();assert.equal(calls,4);
 active=true;events['panaderia:pagenavigate']();await tick();assert.equal(calls,5);assert.equal(local.boardData.amount,500);
 local.navigator.onLine=false;events['mattsystem:home-data-changed']();await tick();assert.equal(calls,5);
 local.navigator.onLine=true;events.online();await tick();assert.equal(calls,6);
 now+=45001;events['panaderia:pagenavigate']();await tick();assert.equal(calls,7,'other-device changes still refresh after the TTL');
});
test('cash, sales and order writes invalidate Home only after success in the same ERP scope',async()=>{
 const erp=fs.readFileSync(require('node:path').join(__dirname,'..','erp-modules.js'),'utf8');
 const code=erp.slice(erp.indexOf('  async function api(module,method,body,query='),erp.indexOf('  function ensureUi()'));
 let scope='tenant-one',fail=false,result={ok:true},hold=false,resolve;
 const events=[],ctx=vm.createContext({
  activeBranchId:'branch-one',erpScope:()=>scope,CustomEvent:function(type){this.type=type;},
  window:{dispatchEvent:e=>events.push(e.type),PanaderiaAuth:{api:async()=>{if(fail)throw Error('network');return hold?new Promise(r=>resolve=r):result;}}}
 });
 vm.runInContext(code,ctx);
 for(const module of ['sales','cash','delivery'])await ctx.api(module,'GET');assert.equal(events.length,0);
 for(const [module,method] of [['sales','POST'],['sales','PATCH'],['cash','POST'],['delivery','PATCH']])await ctx.api(module,method,{});
 assert.equal(events.length,4);assert(events.every(x=>x==='mattsystem:home-data-changed'));
 fail=true;await assert.rejects(ctx.api('sales','POST',{}),/network/);assert.equal(events.length,4);fail=false;
 result={ok:false};await ctx.api('cash','POST',{});assert.equal(events.length,4);result={ok:true};
 hold=true;const pending=ctx.api('delivery','PATCH',{});scope='other-tenant';resolve(result);await pending;assert.equal(events.length,4);
 const pendingBranch=ctx.api('cash','POST',{});ctx.activeBranchId='other-branch';resolve(result);await pendingBranch;assert.equal(events.length,4);
 hold=false;await ctx.api('inventory','POST',{});assert.equal(events.length,4);
});
