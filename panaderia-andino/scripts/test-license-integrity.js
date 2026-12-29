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

test('License form and server agree on whole guaranies and reject malformed grouping',()=>{
  for(const source of [ui,api]){
    const parse=vm.runInNewContext('('+source.match(/function licenseGuaraniAmount\(value\)\{[\s\S]*?\n \}/)[0]+')');
    for(const raw of [120000,'120000','120.000',' 120.000 '])assert.equal(parse(raw),120000);
    assert.equal(parse('1.200.000'),1200000);
    for(const raw of ['120.00','1.20.000','1,20','1e5','-1','',null,true,'1.000.000.000.000'])assert.ok(Number.isNaN(parse(raw)));
  }
  assert.match(ui,/const amount=licenseGuaraniAmount\(raw\)/);
  assert.match(api,/amount=licenseGuaraniAmount\(input.amount\)/);
});
test('Mobile license workbook separates recurring extras from permanent license price',()=>{
  const nav=read('admin-nav.js');
  const amounts=vm.runInNewContext(nav.slice(nav.indexOf('function licenseExportAmounts'),nav.indexOf('function licenseXlsx'))+';licenseExportAmounts');
  assert.deepEqual([...amounts({licensePrice:'1200000',licenseAddon:'35000',licensePaid:'120000'},false)],[1200000,35000,120000]);
  assert.deepEqual([...amounts({},true)],['','','']);
  assert.match(nav,/Complemento mensual \(Gs\.\)/);
  assert.match(nav,/autoFilter ref="A1:I/);
  assert.match(ui,/data-license-addon=/);
});

test('License PDF wraps at words and preserves complete guarani amounts, even for large values',()=>{
  const nav=read('admin-nav.js');
  const code=nav.slice(nav.indexOf('function licensePdfWrap'),nav.indexOf('// Store the small workbook'));
  const {wrap,pdf}=vm.runInNewContext(code+';({wrap:licensePdfWrap,pdf:licensePdf})',{TextEncoder});
  const price='Gs. 1.200.000 · pago único + Gs. 35.000 / mes';
  const result=wrap(price,94);
  assert.ok(result.lines.some(line=>line.includes('Gs. 1.200.000')));
  assert.ok(result.lines.some(line=>line.includes('Gs. 35.000')));
  assert.equal(result.lines.join(' '),price);
  const max='Gs. 999.999.999.999';
  const large=wrap(max,94);
  assert.deepEqual([...large.lines],[max]);
  assert.ok(large.size<=10&&large.size>=8);
  assert.equal(wrap('W'.repeat(120),194).lines.join(''),'W'.repeat(120));
  assert.ok(wrap('W'.repeat(120),194).lines.length>1);
  const bytes=Buffer.from(pdf([['Negocio','Plan y modalidad','Estado','Vencimiento','Precio','Pagado'],['QA','Empresa','Activa','2027-01-12',price,max]],'2026-12-29'));
  const lines=Array.from(bytes.toString('ascii').matchAll(/<([0-9a-f]+)> Tj ET/g),m=>Buffer.from(m[1],'hex').toString('latin1'));
  assert.ok(lines.some(line=>line.includes('Gs. 1.200.000')));
  assert.ok(lines.some(line=>line.includes('Gs. 35.000')));
  assert.ok(lines.includes(max));
});
