'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const erp=read('erp-modules.js'),catalog=read('catalogo.html');
const extract=(s,start,end)=>s.slice(s.indexOf(start),s.indexOf(end,s.indexOf(start)));
function render(room,cashier=false){
  return vm.runInNewContext(extract(erp,'function renderRoom(','function renderDelivery(data)')+';renderRoom(room)',{room,esc:v=>String(v).replace(/</g,'&lt;').replace(/"/g,'&quot;'),money:v=>'Gs. '+v,canOrderCollect:()=>cashier});
}
test('Una cuenta por mesa, dos comandas, sin cobro para mozo',()=>{
  const room={tables_count:2,tickets:[{seat:1,id:'a',ticket:'PED-1',total:'10000'},{seat:1,id:'b',ticket:'PED-2',total:5000}]};
  assert.match(render(room),/Gs. 15000/);
  assert.doesNotMatch(render(room),/Cobrar cuenta|Configurar/);
  assert.equal(render(room,true).split('Cobrar cuenta').length,2);
  assert.doesNotMatch(render(room,true),/Aceptar reservas/);
  assert.match(render({...room,owner:true,main:true}),/Aceptar reservas/);
});
test('Reserva muestra nombre como texto y permite gestionar llegada',()=>{
  const html=render({bookings:[{id:'abc',guest:'<img>',status:'confirmed',table_no:1,party:2,starts_at:'2026-12-21T17:00:00Z'}]});
  assert.doesNotMatch(html,/<img>/);assert.match(html,/Llegó/);assert.match(html,/Cancelar/);
});
test('Anticipación configurable solo en panadería principal por el dueño',()=>{
  const room={bakery:true,owner:true,main:true,lead_minutes:180};
  assert.match(render(room),/value="180"/);assert.doesNotMatch(render(room),/Cantidad de mesas/);
  assert.equal(render({...room,owner:false}),'');assert.equal(render({...room,main:false}),'');
});
test('Retiro exige hora solo en panaderías y conserva fecha elegida',()=>{
  const dom={date:{value:'2026-12-27'},pickupSlot:{},pickupTime:{},pickupHint:{},method:{value:'pickup'},orderDateLabel:{}};
  const scope={$:k=>dom[k],today:()=> '2026-12-17',business:{hospitality:{bakery:true,lead:120}}};
  const sync=vm.runInNewContext(extract(catalog,'function syncOrderDate(){','\n syncOrderDate();')+';syncOrderDate',scope);
  sync();assert.equal(dom.pickupTime.required,true);assert.match(dom.pickupHint.textContent,/120/);assert.equal(dom.date.value,'2026-12-27');
  dom.method.value='delivery';sync();assert.equal(dom.pickupTime.required,false);
  scope.business={};dom.method.value='pickup';sync();assert.equal(dom.pickupSlot.hidden,true);
});
test('Producción ordenada por fecha y turno, también con lotes antiguos',()=>{
  const batches=['Noche','Mañana','Tarde',''].map(t=>({notes:t?'[Turno 2026-12-25 '+t+'] pan':'',product_name:'Pan',planned_quantity:20,status:'planned'}));
  const fn=vm.runInNewContext(extract(erp,'function renderProduction(data){','\n  }')+'\n};renderProduction',{allowed:()=>false,user:()=>({businessConfig:{industry:'panaderias'}}),table:(_,r)=>r.join(''),esc:String});
  const html=fn({batches});assert.match(html,/Mañana.*Tarde.*Noche/);assert.equal(html.split('Pan').length,5);
});
