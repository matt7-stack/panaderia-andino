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
test('Tarifas por cliente y rendición sin importes negativos',()=>{
 const account={op:'new',kind:'account',requestId,product:requestId,data:{customer:requestId,price:5000}};
 assert.equal(normalize(account,'comercios_generales').data.minimum,1);
 assert.throws(()=>normalize(account,'farmacias'));
 const report={op:'edit',id:requestId,revision:1,requestId,kind:'route',data:{delivered:3,returned:0,collected:5000}};
 assert.deepEqual(normalize(report,'distribuidoras').data,report.data);
 report.data.collected=-1;assert.throws(()=>normalize(report,'distribuidoras'));
});
