'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
const code=src.slice(src.indexOf('  function shiftMoney('),src.indexOf('  async function refreshShift('));
const run=(extra,scope={})=>vm.runInNewContext(code+'\n'+extra,scope);
test('Caja acepta guaraníes enteros y rechaza campos vacíos o ambiguos',()=>{
 const parse=run('shiftMoney');
 for(const n of ['483.000','483000'])assert.equal(parse(n),483000);
 assert.equal(parse('0'),0);
 for(const n of ['','-1','2e5','23.00','0,1','1.234.56','1.000.000.000.000'])assert(Number.isNaN(parse(n)));
});
test('Cuenta atrás incluye ocho horas, cero y vencimiento',()=>{
 const show=run('shiftTime');assert.equal(show(8*3600),'08:00:00');assert.equal(show(59.4),'00:01:00');assert.equal(show(-1),'00:00:00');
});
test('Se avisa al vencer sin cerrar, el modo automático solicita al servidor una sola vez',()=>{
 const label={},notice={};let calls=0;
 const scope={shiftClock:{scope:'x',branchId:'a',serverNow:2000,at:0,retry:0,open:{opened_at:0,due_at:new Date(1000).toISOString(),mode:'alert'}},activeBranchId:'a',erpScope:()=>'x',performance:{now:()=>1},document:{hidden:false,querySelectorAll:q=>q.includes('notice')?[notice]:[label]},refreshShift:()=>calls++,shiftBusy:false};
 run('tickShift()',scope);assert.match(notice.textContent,/Terminó/);assert.equal(calls,0);
 scope.shiftClock.open.mode='auto';run('tickShift();tickShift()',scope);assert.equal(calls,1);
});
