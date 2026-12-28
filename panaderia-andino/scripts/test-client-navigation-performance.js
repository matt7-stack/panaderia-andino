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
 const code=shell.slice(shell.indexOf(' function refreshBoard('),shell.indexOf(" period.addEventListener('change'"));
 let now=100000,calls=0;
 const local=vm.createContext({
  document:{hidden:true},navigator:{onLine:true},Date:{now:()=>now},
  home:{classList:{contains:()=>true},dataset:{msHomeView:'launch'}},
  window:{PanaderiaAuth:{user:{role:'owner'}},MattsystemHomeData:async()=>{calls++;return {data:{}}}},
  enabled:()=>true,actual:()=>[],buildBoard:()=>{},boardAt:0,boardBusy:false,boardEpoch:1,boardKey:'scope',boardData:null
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
