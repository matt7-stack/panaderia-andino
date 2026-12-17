'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
const api=read('api/[...path].js'),ui=read('app.bundle.html');
test('Concurrent payment attempts share a server-enforced history cursor',()=>{
  assert.match(read('migrations/20261217_license_payment_integrity.sql'),/UNIQUE INDEX[^;]+\(license_id,payment_after\)/);
  assert.match(api,/ON CONFLICT \(license_id,payment_after\) DO NOTHING RETURNING/);
  assert.match(api,/WHERE \$\{after\}::uuid=COALESCE/);
  assert.match(ui,/paymentAfter=previous\?\.id/);
});
test('Voids keep the original income, lock repeat attempts and exclude voids from monthly totals',()=>{
  assert.match(api,/UPDATE app_license_payments SET voided_at=now\(\),voided_by=[^\n]+void_reason=[^\n]+\s+WHERE id=[^\n]+AND voided_at IS NULL/);
  assert.match(api,/license\.payment_voided/);
  assert.match(api,/p\.id=f\.id AND p\.voided_at IS NOT NULL/);
  assert.match(api,/p\.id=app_admin_finance_entries\.id/);
  assert.equal(api.match(/date_trunc\('month',paid_at AT TIME ZONE 'America\/Asuncion'\)/g).length,2);
});
test('Administrator sees a void action for payments, deletion only for manual entries and a safe void history',async()=>{
  const nodes={},getElementById=id=>nodes[id]??={};
  const entries=[{id:'a',payment_id:'a'},{id:'b'},{id:'c',payment_id:'c',voided_at:'2026-12-01T13:00:00Z',void_reason:'<prueba>'}].map(e=>({...e,amount:120000,entry_type:'income',entry_date:'2026-12-01',concept:'QA'}));
  const context={document:{getElementById},adminMoney:String,releaseEsc:x=>String(x).replaceAll('<','&lt;'),window:{PanaderiaAuth:{user:{isPlatformAdmin:true},api:async()=>({entries,totals:{income:240000}})}}};
  const code=ui.slice(ui.indexOf('async function loadAdminPrivateFinance()'),ui.indexOf("window.addEventListener('mattsystem:payment-recorded'"));
  await vm.runInNewContext(code+'\nloadAdminPrivateFinance()',context);
  const list=nodes.adminPrivateFinanceList.innerHTML;
  assert.match(list,/data-void-payment="a"/);
  assert.match(list,/data-admin-finance-delete="b"/);
  assert.equal(list.match(/data-admin-finance-delete/g).length,1);
  assert.equal(list.match(/data-void-payment/g).length,1);
  assert.match(list,/Anulado/);
  assert.doesNotMatch(list,/<prueba>/);
  assert.equal(nodes.adminPrivateIncomeTotal.textContent,'240000');
});
