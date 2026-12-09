'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const t=require('../lib/technical-integral'),r=require('../lib/technical-reports'),ui=require('../technical-center');
const id='00000000-0000-4000-8000-000000000001';
test('eight explicit formats; reject arbitrary fields or commands',()=>{
 assert.equal(Object.keys(t.FORMATS).length,8);
 for(const f of Object.keys(t.FORMATS)){assert.equal(t.parseReport({action:'generate',format:f}),f);assert(r.TYPES[f]);}
 assert.equal(t.parseReport({action:'generate',format:'sql'}),null);
 assert.equal(t.parseReport({action:'generate',format:'integral',sql:'SELECT 1'}),null);
 assert.equal(t.parseIncident({action:'plan',id,revision:1,cause:'unknown'}).cause,'unknown');
 assert.equal(t.parseIncident({action:'plan',id,revision:1,cause:'shell'}),null);
 assert.equal(t.parseIncident({action:'declare',id,revision:1,confirmed:false}),null);
 assert.equal(t.parseIncident({action:'verify',id,revision:0}),null);
});
test('verification requires actual samples, no errors and no recurrence',()=>{
 assert.equal(t.verificationState(null),'review');
 for(const x of [{samples:0,errors:0,slow:0,p95:0},{samples:9,errors:0,slow:0,p95:20},{samples:10,errors:1,slow:0,p95:20},{samples:10,errors:0,slow:1,p95:20},{samples:10,errors:0,slow:0,p95:null},{samples:10,errors:0,slow:0,p95:5000}])assert.equal(t.verificationState(x),'review');
 assert.equal(t.verificationState({samples:10,errors:0,slow:0,p95:400}),'observed');
 assert.match(t.interpretation({samples:0}),/Sin muestras/);
});
test('comparison never invents improvement from missing prior data',()=>{
 const c=t.comparisonGroup({current:{samples:15,p95:300},previous:{samples:0,p95:null}},1);
 assert.equal(c.rows.find(x=>x.label==='Cambio p95').value,null);
 assert.equal(t.comparisonGroup({current:{samples:10,p95:300},previous:{samples:10,p95:600}},1).rows.find(x=>x.label==='Cambio p95').value,-300);
});
test('signals redact arbitrary routes and do not expose messages',async()=>{
 const signals=await t.recentSignals(async()=>[{id,created_at:'2026-12-09T12:00:00Z',duration_ms:5001,safe_route:'/secret/private',message:'secret'}]);
 assert.deepEqual(signals,[{id,at:'2026-12-09T12:00:00.000Z',duration:5001,route:null}]);
});
test('missing telemetry remains unverified; integral format produces a PDF',async()=>{
 const x=await t.generate({sql:async()=>{throw Error('credential');},format:'integral',actor:{name:'QA'},env:{VERCEL_ENV:'preview'},info:null,emailStatus:null});
 assert.equal(x.type,'integral');assert.equal(x.outcome,'review');assert(!JSON.stringify(x).includes('credential'));
 const pdf=Buffer.from(ui.makePdf({id:x.id,title:'Informe técnico integral'},ui.operationSections(x,false))).toString('ascii');
 assert(pdf.startsWith('%PDF-1.4'));assert(pdf.endsWith('%%EOF\n'));
});
test('incident transition uses mutex plus revision and atomic report archive',async()=>{
 const queries=[];
 const sql=(strings,...vals)=>{const query=strings.join('?');queries.push(query);if(query.includes("details->'incident' AS incident"))return Promise.resolve([]);if(query.includes('FROM public.app_health_events'))return Promise.resolve([{id,created_at:'2026-12-09T12:00:00Z',duration_ms:5100,safe_route:null}]);return {query,vals};};
 sql.transaction=async steps=>{assert.equal(steps.length,2);assert.match(steps[0].query,/pg_advisory_xact_lock/);assert.match(steps[1].query,/revision/);return [[],[{id:1}]];};
 const x=await t.transition({sql,input:{action:'diagnose',id},actor:{id,name:'QA'},env:{VERCEL_ENV:'preview'}});
 assert.equal(x.reportRecorded,true);assert.equal(x.incident.state,'diagnosed');assert.equal(x.incident.route,null);
 sql.transaction=async()=>[[],[]];
 const y=await t.transition({sql,input:{action:'diagnose',id},actor:{id,name:'QA'},env:{VERCEL_ENV:'preview'}});
 assert.equal(y.status,409);
 assert(!queries.some(q=>q.includes('DELETE FROM')||q.includes('UPDATE public.app_users')));
});
test('new route remains owner-authenticated; new UI is owner guarded',()=>{
 const root=path.resolve(__dirname,'..'),api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8'),js=fs.readFileSync(path.join(root,'technical-center.js'),'utf8');
 const a=api.indexOf("if(path==='/api/admin/technical-incidents')"),b=api.indexOf("if(path==='/api/admin/technical-reports')");
 assert(a>0&&b>0);
 assert(api.slice(a,a+200).includes('const admin=await authenticated(req,res,true)'));
 assert(api.slice(b,b+200).includes('const admin=await authenticated(req,res,true)'));
 const uiStart=js.indexOf("Informes técnicos integrales y resolución de incidencias");
 assert(uiStart>0&&js.slice(uiStart-650,uiStart).includes('if(owner){'));
});
