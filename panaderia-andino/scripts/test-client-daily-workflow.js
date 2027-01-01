'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'..','app.bundle.html'),'utf8');
const ctx=vm.createContext({});
vm.runInContext(html.split('// BEGIN DAILY_SIMPLIFY_HELPERS')[1].split('// END DAILY_SIMPLIFY_HELPERS')[0],ctx);
test('accent-insensitive, multiword search matches across fields',()=>{
 assert.equal(ctx.msDailyMatches('cafe   MERCADO','Café con leche','Mercado'),true);
 assert.equal(ctx.msDailyMatches('cafe queso','Café','Pan'),false);
 assert.equal(ctx.msDailyMatches('',null,undefined),true);
 assert.equal(ctx.msDailyMatches('transferencia','Venta','Transferencia'),true);
});
test('saved preference excludes searches, absolute dates and private data',()=>{
 assert.equal(JSON.stringify(ctx.msDailyPreferences({type:'income',period:'week',search:'private',amount:500})),JSON.stringify({type:'income',period:'week'}));
 for(const value of [null,{type:'__proto__',period:'month'},{type:'all',period:'custom'}])assert.equal(ctx.msDailyPreferences(value),null);
});
test('latest record selection is stable and skips nonmatching rows',()=>{
 const rows=[{date:'2026-11-01',type:'income',id:1},{date:'2026-12-09',type:'expense',id:2},{date:'2026-12-01',type:'income',id:3},{date:'2026-12-01',type:'income',id:4},{date:'invalid',type:'income',id:5},null];
 assert.equal(ctx.msDailyLatest(rows,r=>r.type==='income').id,4);
 assert.equal(ctx.msDailyLatest(rows,r=>r.type==='other'),null);
});
test('scope is restricted to authenticated tenant, current hydration, module and permissions',()=>{
 const u={id:'user',businessId:'business',role:'employee',license:{valid:true},permissions:{'cash.view':true}};
 const access=(user=u,hydrated=u,bid='business',ready=true,module='movements',write=false,modules=['movements'],selected='')=>ctx.msDailyAccess(user,hydrated,bid,ready,module,write,modules,selected);
 assert.equal(access(),'mattsystem_daily_filters_v1:business%3Auser');
 assert.equal(access(u,u,'other'),null);assert.equal(access(u,{},'business'),null);
 assert.equal(access(u,u,'business',false),null);assert.equal(access(u,u,'business',true,'movements',true),null);
 assert.equal(access(u,u,'business',true,'movements',false,[]),null);
 assert.equal(access(u,u,'business',true,'movements',false,['movements'],'other'),null);
 u.permissions['cash.manage']=true;assert.ok(access(u,u,'business',true,'movements',true));
 assert.equal(access(u,u,'business',true,'invoices',true,['invoices']),null);
 u.permissions['sales.create']=true;assert.ok(access(u,u,'business',true,'invoices',true,['invoices']));
 u.isPlatformAdmin=true;assert.equal(access(),null);u.isPlatformAdmin=false;u.license.valid=false;assert.equal(access(),null);
});
test('same predicate used in export and screen; repeat actions do not save or copy amounts',()=>{
 assert.equal((html.match(/msDailyMatches\(search,item\.description,item\.category,item\.note,item\.payment\)/g)||[]).length,2);
 assert.match(html,/statusFilter==='all'\|\|invoiceStatus\(invoice\)===statusFilter/);
 for(const id of ['msRepeatIncome','msRepeatNote','msDailySaveFilter','msDailyForgetFilter','msInvoiceClearFilters'])assert.match(html,new RegExp('<button type="button"[^>]*id="'+id+'"'));
 const ui=html.split('// BEGIN DAILY_SIMPLIFY_UI')[1].split('// END DAILY_SIMPLIFY_UI')[0];
 assert.doesNotMatch(ui,/saveState\(|\.api\(|\.submit\(|requestSubmit\(/);
 assert.doesNotMatch(ui,/\$\('#movementAmount'\)\.value\s*=|\$\('#invoiceAmount'\)\.value\s*=|\$\('#invoiceNumber'\)\.value\s*=/);
});

const commercial=vm.createContext({});vm.runInContext(html.split('// BEGIN COMMERCIAL_CLIENT_HELPERS')[1].split('// END COMMERCIAL_CLIENT_HELPERS')[0],commercial);
test('commercial scope excludes platform, employees, other tenants and unlicensed modules',()=>{
 const user={id:'u',role:'supervisor',businessId:'b',license:{valid:true},permissions:{'cash.view':true}};
 const access=(u=user,h=user,b='b',ready=true,modules=['movements','invoices','products','cash'],selected='')=>commercial.msCommercialScope(u,h,b,ready,modules,selected);
 assert.equal(access().finance,true);assert.equal(access().notes,false);assert.equal(access().products,false);assert.equal(access().cash,true);
 assert.equal(access(user,{},'b'),null);assert.equal(access(user,user,'other'),null);assert.equal(access(user,user,'b',false),null);assert.equal(access(user,user,'b',true,[]).finance,false);assert.equal(access(user,user,'b',true,['movements'],'other'),null);
 user.isPlatformAdmin=true;assert.equal(access(),null);user.isPlatformAdmin=false;user.role='employee';assert.equal(access(),null);user.role='admin';assert.equal(access().notes,true);user.license.valid=false;assert.equal(access(),null);
});
test('commercial reports compare equal elapsed periods, reject invalid dates and amounts',()=>{
 const range=commercial.msCommercialRange('2026-12-09','month');assert.equal(JSON.stringify(range),JSON.stringify({from:'2026-12-01',to:'2026-12-09',previousFrom:'2026-11-22',previousTo:'2026-11-30'}));assert.equal(commercial.msCommercialRange('2026-02-30','week'),null);
 const rows=[{date:'2026-12-09',type:'income',amount:'500000',payment:'Efectivo'},{date:'2026-12-09',type:'expense',amount:200000,payment:'Transferencia',category:'Insumos'},{date:'2026-12-09',type:'expense',amount:true},{date:'2026-12-08',type:'income',amount:99}];
 const r=commercial.msCommercialTotals(rows,'2026-12-09','2026-12-09');assert.equal(r.balance,300000);assert.equal(r.count,2);assert.equal(r.invalid,1);assert.equal(r.methods.length,2);assert.equal(r.top[0],'Insumos');
 assert.equal(commercial.msCommercialTotals([{date:'2026-12-09',type:'income',amount:Number.MAX_SAFE_INTEGER},{date:'2026-12-09',type:'income',amount:1}],'2026-12-09','2026-12-09').valid,false);
});
test('pending notes and unavailable products use only permitted data',()=>{
 const state={invoices:[{direction:'issued',status:'partial',amount:100,paidAmount:20},{direction:'received',status:'pending',amount:999}],products:[{active:true,available:false},{active:false,available:false},{available:true}]};
 assert.equal(commercial.msCommercialPending(state,{notes:true,products:true}).pending,80);
 assert.equal(commercial.msCommercialPending(state,{notes:true,products:true}).unavailable,1);
 assert.equal(commercial.msCommercialPending(state,{notes:false,products:false}).pending,null);
 assert.equal(commercial.msCommercialPending(state,{notes:false,products:false}).unavailable,null);
});
test('commercial dashboard adds no polling, requests or automatic writes',()=>{
 const ui=html.split('// BEGIN COMMERCIAL_CLIENT_UI')[1].split('// END COMMERCIAL_CLIENT_UI')[0];
 assert.doesNotMatch(ui,/fetch\(|\.api\(|setInterval\(|saveState\(|requestSubmit\(/);
 assert.match(ui,/msCommercialCurrent\(\)\?\.cash/);assert.match(ui,/no certifica caja/);assert.match(html,/clientTicketSequence/);assert.match(html,/clientLicenseSequence/);
});

test('commercial amounts reject coercion of non-monetary values',()=>{
 for(const value of [[],[100],{},true,false,null,'', '1.200', ' 200',-1,1.2,Infinity])assert.equal(commercial.msCommercialMoney(value),null);
 assert.equal(commercial.msCommercialMoney('0'),0);assert.equal(commercial.msCommercialMoney(200000),200000);
});
test('commercial account resets local forms and computes detailed reports only on demand',()=>{
 const ui=html.split('// BEGIN COMMERCIAL_CLIENT_UI')[1].split('// END COMMERCIAL_CLIENT_UI')[0];
 assert.match(ui,/if\(close\.open\)/);assert.match(ui,/if\(!report\.open\)/);
 const submit=html.split('// BEGIN COMMERCIAL_TICKET_SUBMIT')[1].split('// END COMMERCIAL_TICKET_SUBMIT')[0];assert.match(submit,/commercialTicketPending\?\.user===u/);assert.match(submit,/!result\?\.ticket\?\.id/);assert.match(submit,/Actualizá el seguimiento antes/);
 assert.match(html,/commercialTicketPending=null;\$\('#clientSupportTickets'\)/);
});

test('order alerts use the same threshold in all views, exclude future bookings and completed orders',()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'..','erp-modules.js'),'utf8');
 const helper=source.match(/  function orderNeedsAttention\(o,now=Date.now\(\)\)\{[^\n]+\}/)[0];
 const check=vm.runInNewContext(helper+'; orderNeedsAttention');
 const now=Date.parse('2027-01-01T12:00:00Z'),old='2026-12-31T12:00:00Z';
 for(const status of ['pending','confirmed','preparing','ready','out_for_delivery'])assert.equal(check({status,created_at:old},now),true);
 for(const status of ['delivered','cancelled'])assert.equal(check({status,created_at:old},now),false);
 assert.equal(check({status:'pending',created_at:old,scheduled_for:'2027-01-01T13:00:00Z'},now),false);
 assert.equal(check({status:'pending',created_at:'2026-12-31T12:00:01Z'},now),false);
 assert.equal(check({status:'pending',created_at:'invalid'},now),false);
 assert.ok(source.includes('const orderAlertNow=Date.now(),delayedOrders=orders.filter'));
});
