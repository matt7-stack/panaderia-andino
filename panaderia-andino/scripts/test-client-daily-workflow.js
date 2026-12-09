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
