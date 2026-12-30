const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {normalize}=require('../lib/sector-work'),requestId=require('node:crypto').randomUUID();
test('Turno público descarta datos privados e impide acciones internas',()=>{
 const p={requestId,op:'book',key:'a'.repeat(64),date:'2027-01-22',time:'10:30',data:{guest:'Ana',phone:'0981 111111',offer:requestId,total:1,photo:'private'}};
 assert.deepEqual(normalize(p,null,true).data,{guest:'Ana',phone:'0981111111',offer:requestId});
 for(const mod of [{op:'edit'},{key:'x'},{time:'24:00'}])assert.throws(()=>normalize({...p,...mod},null,true));
});
test('Orden de taller, presupuesto y separación por rubro',()=>{
 const p={op:'new',requestId,kind:'job',data:{phone:'0981123456',guest:'Ana',model:'Auto',cost:0,labor:0}};
 assert.equal(normalize(p,'talleres_mecanicos').data.title,'Auto');
 assert.throws(()=>normalize(p,'farmacias'));
 p.data.cost=-50;assert.throws(()=>normalize(p,'talleres_mecanicos'));
});
test('Catálogo y panel se pueden interpretar',()=>{
 const src=fs.readFileSync(__dirname+'/../catalogo.html','utf8');
 new vm.Script(src.split('<script>')[1].split('</script>')[0]);
 new vm.Script(fs.readFileSync(__dirname+'/../erp-modules.js','utf8'));
});
test('Una venta sin red queda aislada por sucursal y se conserva hasta recibir el mismo identificador', async()=>{
 const source=fs.readFileSync(__dirname+'/../erp-modules.js','utf8');
 const localStorage={};
 Object.defineProperties(localStorage,{setItem:{value(k,v){this[k]=v;}},getItem:{value(k){return this[k];}},removeItem:{value(k){delete this[k];}}});
 const el=()=>({append(){},replaceChildren(){},remove(){},isConnected:true});
 const c={localStorage,window:{confirm:()=>true,alert(){},crypto:require('node:crypto')},crypto:require('node:crypto'),user:()=>({id:'user',businessId:'biz'}),activeBranchId:'A',shiftClock:{scope:'scope',branchId:'A',open:{id:'cash'}},erpScope:()=>'scope',currentModule:'sales',allowed:()=>true,document:{querySelector:el,createElement:el},navigator:{onLine:true},money:String,loadModule:async()=>{}};
 vm.runInNewContext(source.slice(source.indexOf('  function pendingPrefix('),source.indexOf("  window.addEventListener?.('online',()=>pendingSales")),c);
 const sale={items:[{productId:'sku',quantity:1,unitPrice:10,description:'Privado'}],discount:0,paymentMethod:'Efectivo'};
 assert.ok(c.bufferSale(sale));assert.equal(Object.keys(localStorage).length,1);
 assert.ok(!Object.values(localStorage)[0].includes('Privado'));
 let ids=[];c.api=async(m,verb,p)=>{ids.push(p.offline.id);return {saleId:ids.length===1?'wrong':p.offline.id};};
 c.activeBranchId='B';await c.pendingSales(true);assert.equal(ids.length,0);
 c.activeBranchId='A';await c.pendingSales(true);assert.equal(Object.keys(localStorage).length,1);
 await c.pendingSales(true);assert.equal(ids.length,2);assert.equal(ids[0],ids[1]);assert.equal(Object.keys(localStorage).length,0);
 c.shiftClock.open=null;assert.throws(()=>c.bufferSale(sale));
});
function offlineQueueHarness(){
 const source=fs.readFileSync(__dirname+'/../erp-modules.js','utf8'),localStorage={};
 Object.defineProperties(localStorage,{setItem:{value(k,v){this[k]=v;}},getItem:{value(k){return this[k];}},removeItem:{value(k){delete this[k];}}});
 const node=tag=>({tag,children:[],hidden:false,isConnected:true,textContent:'',disabled:false,
  append(...nodes){for(const child of nodes){this.children.push(child);if(typeof child==='object')child.parent=this;}},
  replaceChildren(){this.children=[];this.textContent='';},
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this);}});
 const panel=node('panel'),calls=[],alerts=[];
 const c={localStorage,window:{confirm:()=>true,alert:s=>alerts.push(s),crypto:require('node:crypto')},crypto:require('node:crypto'),user:()=>({id:'qa-user',businessId:'qa-biz'}),activeBranchId:'A',shiftClock:{scope:'scope',branchId:'A',open:{id:'cash'}},erpScope:()=>'scope',currentModule:'sales',allowed:()=>true,document:{querySelector:()=>panel,createElement:node},navigator:{onLine:true},money:String,loadModule:async()=>{},api:async(m,verb,p)=>{calls.push(p.offline.id);throw Error('Sin conexión de prueba');}};
 vm.runInNewContext(source.slice(source.indexOf('  function pendingPrefix('),source.indexOf("  window.addEventListener?.('online',()=>pendingSales")),c);
 function add(price,i){
  const before=new Set(Object.keys(localStorage));
  assert.ok(c.bufferSale({items:[{productId:'qa-sku',quantity:1,unitPrice:price,description:'QA'}],discount:0,paymentMethod:'Efectivo'}));
  const key=Object.keys(localStorage).find(k=>!before.has(k)),p=JSON.parse(localStorage[key]);p.offline.time=1700000000000+i;localStorage[key]=JSON.stringify(p);return {key,id:p.offline.id};
 }
 return {c,panel,localStorage,calls,alerts,add,lines:()=>panel.children.filter(x=>x.tag==='p')};
}
test('offline queue shows all pending receipts even when the first transmission fails',async()=>{
 const h=offlineQueueHarness(),a=h.add(1000,1),b=h.add(2000,2),c=h.add(3000,3);
 const original=JSON.stringify(h.localStorage);await h.c.pendingSales(true);
 assert.deepEqual(h.calls,[a.id]);assert.equal(JSON.stringify(h.localStorage),original);
 assert.equal(h.lines().length,3);assert.match(h.lines()[0].children.join(' '),/Sin conexión de prueba/);
 assert.match(h.lines()[1].textContent,/2000/);assert.match(h.lines()[2].textContent,/3000/);
 h.c.api=async(m,verb,p)=>{h.calls.push(p.offline.id);if(p.offline.id===b.id)throw Error('El turno está cerrado');return {saleId:p.offline.id};};
 await h.c.pendingSales(true);assert.deepEqual(h.calls,[a.id,a.id,b.id]);assert.equal(h.lines().length,2);assert.match(h.lines()[1].textContent,/3000/);assert.equal(Object.keys(h.localStorage).length,2);
 h.c.api=async(m,verb,p)=>{h.calls.push(p.offline.id);return {saleId:p.offline.id};};
 await h.c.pendingSales(true);assert.deepEqual(h.calls,[a.id,a.id,b.id,b.id,c.id]);assert.equal(Object.keys(h.localStorage).length,0);
});
test('confirmed offline sales do not reload an in-progress cart or submitted form', async()=>{
 for(const type of ['items','customer','submitting','empty']){
  const h=offlineQueueHarness();h.add(1000,1);
  let loads=0;
  const form={dataset:{submitting:type==='submitting'?'true':''},querySelectorAll:()=>type==='items'?[{value:'qa-product'}]:[]};
  h.panel.parentElement={querySelector:()=>form};h.c.clientDrafts=new WeakSet();if(type==='customer')h.c.clientDrafts.add(form);
  h.c.api=async(m,verb,p)=>({saleId:p.offline.id});h.c.loadModule=async()=>{loads++;};
  await h.c.pendingSales(true);assert.equal(Object.keys(h.localStorage).length,0);
  assert.equal(loads,type==='empty'?1:0,type+' cart');
  if(type!=='empty')assert.match(h.panel.children.map(x=>x.textContent||'').join(' '),/conserv/i);
 }
});
test('invalid offline record stays untouched, lists readable receipts and blocks automatic synchronization',async()=>{
 const h=offlineQueueHarness();h.add(1000,1);h.add(2000,2);
 h.localStorage[h.c.pendingPrefix()+'malformed-json']='{bad';
 h.localStorage[h.c.pendingPrefix()+'malformed-object']=JSON.stringify({offline:{time:1700000000000},items:null});
 const original=JSON.stringify(h.localStorage);await h.c.pendingSales(true);
 assert.equal(h.panel.hidden,false);assert.equal(h.calls.length,0);assert.equal(JSON.stringify(h.localStorage),original);
 const text=h.panel.children.map(x=>typeof x==='object'?x.textContent:x).join(' ');
 assert.match(text,/4 ventas pendientes/);assert.match(text,/2.*no se pued.*leer/i);
 assert.match(text,/1000/);assert.match(text,/2000/);assert.equal(h.panel.children.some(x=>x.tag==='button'&&!x.disabled),false);
});
test('Tarifas por cliente y rendición sin importes negativos',()=>{
 const account={op:'new',kind:'account',requestId,product:requestId,data:{customer:requestId,price:5000}};
 assert.equal(normalize(account,'comercios_generales').data.minimum,1);
 assert.throws(()=>normalize(account,'farmacias'));
 const report={op:'edit',id:requestId,revision:1,requestId,kind:'route',data:{delivered:3,returned:0,collected:5000}};
 assert.deepEqual(normalize(report,'distribuidoras').data,report.data);
 report.data.collected=-1;assert.throws(()=>normalize(report,'distribuidoras'));
});
