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
 assert(uiStart>0&&js.slice(uiStart-1400,uiStart).includes('if(owner){'));
});

test('attachment has a safe filename, valid PDF and no inline viewer',()=>{
 const report=r.create({type:'integral',outcome:'review',operation:'QA',actor:{name:'Técnico QA'},started:Date.now(),env:{},sections:[r.group('Hallazgo',[r.row('Resultado','Falta confirmar la recuperación')])],nextSteps:['Verificar en QA']});
 const pdf=Buffer.from(ui.operationPdf(report,true));
 assert.equal(pdf.subarray(0,8).toString(),' %PDF-1.4'.trim());
 assert.match(ui.operationFileName(report),/^MATTSYSTEM-integral-\d{4}-\d{2}-\d{2}-[a-f0-9-]{36}\.pdf$/);
 assert.match(ui.operationFileName({type:'../file',id:'../../secret',capturedAt:'bad'}),/^MATTSYSTEM-tecnico-sin-fecha-sin-referencia\.pdf$/);
 const events=[],anchor={click(){events.push(['click',this.download,this.href,this.hidden]);},remove(){events.push(['remove']);}};
 const document={createElement(tag){assert.equal(tag,'a');return anchor;},body:{append(){events.push(['append']);}}};
 const urlApi={createObjectURL(blob){assert.equal(blob.type,'application/octet-stream');assert.equal(blob.size,pdf.length);return 'blob:test';},revokeObjectURL(url){events.push(['revoke',url]);}};
 ui.downloadTechnicalFile(pdf,ui.operationFileName(report),document,urlApi,fn=>fn());
 assert.deepEqual(events,[['append'],['click',ui.operationFileName(report),'blob:test',true],['remove'],['revoke','blob:test']]);
 const api=fs.readFileSync(path.resolve(__dirname,'../api/[...path].js'),'utf8');
 const route=api.slice(api.indexOf("if(path==='/api/admin/technical-reports')"),api.indexOf("if(path==='/api/admin/technical-incidents')"));
 assert(route.includes('authenticated(req,res,true)'));
 assert(route.includes("res.setHeader('Content-Disposition','attachment; filename="));
 assert(route.includes("res.setHeader('Cache-Control','private, no-store, max-age=0')"));
});
test('integral report preserves all thirty signals and explains priorities without inventing causes',async()=>{
 const makeId=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
 const sql=async(strings,...args)=>{
  const q=typeof strings==='string'?strings:strings.join('?');
  if(q.includes('AS period'))return [{period:'current',events:40,errors:2,slow:30,samples:40,average:900,p95:6000},{period:'previous',events:20,errors:0,slow:0,samples:20,average:100,p95:300}];
  if(q.includes("WHERE category='api_slow'")&&q.includes('LIMIT 30'))return Array.from({length:30},(_,i)=>({id:makeId(i+1),created_at:'2026-12-09T12:00:00Z',duration_ms:5000+i,safe_route:'/api/auth/me'}));
  if(q.includes("technical.incident_transition")&&q.includes('LIMIT 30'))return [];
  throw Error('No fixture for this query');
 };
 const report=await t.generate({sql,format:'integral',actor:{name:'QA'},env:{VERCEL_ENV:'preview'},info:null,emailStatus:null});
 assert.equal(report.outcome,'review');
 const signals=report.sections.find(g=>g.title.includes('Solicitudes lentas (24 h'));
 assert.equal(signals.rows.length,30);
 assert(report.sections.some(g=>g.title==='Plan de acción priorizado'&&g.rows.some(f=>f.label.includes('Solicitudes lentas'))));
 assert(report.sections.some(g=>g.rows.some(f=>f.label==='Qué significa p95')));
 assert(report.sections.some(g=>g.title==='Criterios y alcance de las evidencias'));
});

test('API telemetry identifies the real operation without retaining query strings in its route',()=>{
 const h=require('../lib/health-telemetry');
 assert.equal(h.canonicalRoute('api_slow','/app.bundle.html','/api/auth/me tardó 5538 ms'),'/api/auth/me');
 assert.equal(h.canonicalRoute('api_request','/app.bundle.html','/api/admin/overview?view=activity'),'/api/admin/overview');
 assert.equal(h.canonicalRoute('api_slow','/app.bundle.html','/api/auth/me-extra tardó 6000 ms'),'/app.bundle.html');
 assert.equal(h.canonicalRoute('api_error','/app.bundle.html','/api/auth/me/unknown: fallo de red'),'/app.bundle.html');
 assert.equal(h.canonicalRoute('js_error','/app.bundle.html','/api/auth/me tardó 5538 ms'),'/app.bundle.html');
 assert.equal(h.canonicalRoute('api_error','/api/auth/me?private=value','error'),'/api/auth/me');
 assert.equal(h.canonicalRoute('api_request','/app.bundle.html','https://evil.invalid/api/auth/me'),'/app.bundle.html');
 assert.equal(h.canonicalRoute('api_request','/app.bundle.html','/api/auth/me.evil'),'/app.bundle.html');
});
test('session timing includes only coarse duration and never weakens session validation',()=>{
 const h=require('../lib/health-telemetry');
 assert.deepEqual(h.sessionTiming(1000,6500),{duration:5500,header:'auth;dur=5500',slow:true});
 assert.deepEqual(h.sessionTiming(1000,1050),{duration:50,header:'auth;dur=50',slow:false});
 assert.deepEqual(h.sessionTiming(1000,6500,{session:4700,device:500,catalog:300,email:'secret',invalid:7}),{duration:5500,header:'auth;dur=5500',slow:true,phases:{session:4700,device:500,catalog:300}});
 assert.deepEqual(h.sessionTiming(1000,1050,{session:100,device:NaN,catalog:-5}),{duration:50,header:'auth;dur=50',slow:false,phases:{session:50}});
 const api=fs.readFileSync(path.resolve(__dirname,'../api/[...path].js'),'utf8');
 const me=api.slice(api.indexOf("if (path === '/api/auth/me'"),api.indexOf("if (path === '/api/auth/bootstrap'"));
 assert(me.includes('await currentUser(req,phases)'));
 assert(me.includes('send(res,401,{authenticated:false},headers)'));
 assert(me.includes("'Server-Timing':timing.header"));
 assert(!me.includes('cacheUser'));
});
test('historical telemetry can identify legacy route without rewriting old events',async()=>{
 const h=require('../lib/health-telemetry');
 let queried=false;
 await t.telemetry(async(strings,...params)=>{
  const q=strings.join('?');queried=true;
  assert(q.includes("route IN ('/','/app.bundle.html')"));
  assert(q.includes('substring(message FROM'));
  assert(params.includes(h.LEGACY_ROUTE_PATTERN));
  assert(!q.includes('UPDATE'));
  return [{events:1,errors:0,slow:1,samples:1,average_ms:5538,p95_ms:5538}];
 },'/api/auth/me');
 assert(queried);
});

test('incident authorization, priority and closure reject extra keys and false confirmations',()=>{
 for(const action of ['authorize','declare','close']){
  assert.equal(t.parseIncident({action,id,revision:1,confirmed:true}).action,action);
  assert.equal(t.parseIncident({action,id,revision:1,confirmed:false}),null);
  assert.equal(t.parseIncident({action,id,revision:1,confirmed:true,sql:'x'}),null);
 }
 assert.equal(t.parseIncident({action:'priority',id,revision:1,priority:'critical'}).priority,'critical');
 assert.equal(t.parseIncident({action:'priority',id,revision:1,priority:'constructor'}),null);
});
test('incident progression requires authorization and evidence before closure',async()=>{
 let incident={id,revision:1,state:'planned',route:'/api/auth/me',cause:'unknown'};
 const sql=(strings,...vals)=>{const q=strings.join('?');if(q.includes("details->'incident' AS incident"))return Promise.resolve([{incident}]);return {q,vals};};
 sql.transaction=async()=>[[],[{id:1}]];
 const invoke=input=>t.transition({sql,input:{id,revision:incident.revision,...input},actor:{id,name:'QA'},env:{VERCEL_ENV:'preview'}});
 assert.equal((await invoke({action:'declare',confirmed:true})).status,409);
 incident=(await invoke({action:'authorize',confirmed:true})).incident;assert.equal(incident.state,'authorized');
 incident=(await invoke({action:'declare',confirmed:true})).incident;assert.equal(incident.state,'declared');
 assert.equal((await invoke({action:'close',confirmed:true})).status,409);
 incident={...incident,state:'observed',after:{samples:10,slow:0,errors:0,p95:200}};
 incident=(await invoke({action:'close',confirmed:true})).incident;assert.equal(incident.state,'closed');
 assert.equal((await invoke({action:'priority',priority:'high'})).status,409);
});

test('failed repair opens a separate linked incident and requires later archived observation to close',async()=>{
 const repairId='00000000-0000-4000-8000-000000000002',okId='00000000-0000-4000-8000-000000000003',actor={id,name:'QA'};
 let incident=null,recovered=false;
 const sql=(strings,...values)=>{const q=strings.join('?');
  if(q.includes("details->'incident' AS incident"))return Promise.resolve(incident?[{incident}]:[]);
  if(q.includes("details->'repairEvidence' AS evidence")){
   if(q.includes("after'='failed'"))return Promise.resolve([{id:repairId,created_at:'2026-12-09T10:00:00Z',evidence:{requestId:repairId,kind:'connection',before:'failed',after:'failed',attempts:2}}]);
   return Promise.resolve(recovered?[{id:okId,created_at:'2026-12-09T10:03:00Z',evidence:{requestId:okId,kind:'connection',before:'failed',after:'ok',attempts:2}}]:[]);
  }
  return {q,values};};
 sql.transaction=async()=>[[],[{id:1}]];
 const invoke=input=>t.transition({sql,input:{id:repairId,...(incident?{revision:incident.revision}:{}),...input},actor,env:{VERCEL_ENV:'preview'}});
 assert.equal(t.parseIncident({action:'diagnose-repair',id:repairId}).action,'diagnose-repair');
 let response=await invoke({action:'diagnose-repair'});assert.equal(response.incident.source,'repair');assert.equal(response.incident.priority,'high');incident=response.incident;
 incident=(await invoke({action:'plan',cause:'network'})).incident;incident=(await invoke({action:'authorize',confirmed:true})).incident;incident=(await invoke({action:'declare',confirmed:true})).incident;
 incident={...incident,appliedAt:'2026-12-09T10:02:00Z'};
 incident=(await invoke({action:'verify'})).incident;assert.equal(incident.state,'review');assert.equal((await invoke({action:'close',confirmed:true})).status,409);
 recovered=true;incident=(await invoke({action:'verify'})).incident;assert.equal(incident.state,'observed');assert.equal(incident.repairAfter.id,okId);
 response=await invoke({action:'close',confirmed:true});assert.equal(response.incident.state,'closed');assert.equal(response.report.outcome,'completed');
});
