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
