'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {GUIDE,interpret,probe,safeHealth,safeTeamHealth,reportSections,makePdf}=require('../technical-center');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
test('technical guide covers twelve incidents with actions and verification',()=>{assert.equal(GUIDE.length,12);assert.equal(new Set(GUIDE.map(x=>x[0])).size,12);for(const c of GUIDE){assert(c[4].length>=3);assert(c[5].length>25);}});
test('readiness never reports success for partial or malformed checks',()=>{assert.equal(interpret(200,{ok:true,checks:{database:true}}).state,'not_ready');assert.equal(interpret(503,{ok:false,checks:{database:false}}).checks.database,false);assert.equal(interpret(200,{ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true}}).state,'ready');assert.equal(interpret(401,{}).state,'unavailable');});
test('diagnostic only requests public readiness, excludes secrets, fails closed',async()=>{const r=await probe(async(url,opts)=>{assert.equal(url,'/api/health/ready');assert.equal(opts.credentials,'omit');assert.equal(opts.cache,'no-store');return {status:503,json:async()=>({checks:{database:false},password:'secret'})};});assert.equal(r.state,'not_ready');assert(!JSON.stringify(r).includes('secret'));assert.equal((await probe(async()=>{throw Error('private database URL');})).state,'unavailable');});
test('owner technical route is independent and ordered after control; member route requires existing permission',()=>{const app=read('app.bundle.html'),nav=read('admin-nav.js'),team=read('equipo.html'),js=read('technical-center.js');assert(app.includes('data-page-link="admin-tecnico"'));assert(app.includes('data-page="admin-tecnico"'));assert(app.includes("['admin-control','admin-tecnico','admin-inicio'"));assert(app.includes("currentUser?.isPlatformAdmin!==true&&(page.startsWith('admin-')"));assert(nav.indexOf("pages: ['admin-tecnico']")>nav.indexOf("pages: ['admin-control']"));assert(nav.includes("'Control y seguridad','Centro técnico','Soporte y comunicación'"));assert(team.includes("const result=await api('read',{section});if(seq!==navSequence)return;content.replaceChildren();\n  if(section==='health'"));assert(js.includes("root.PanaderiaAuth?.user?.isPlatformAdmin===true"));assert(js.includes("body:not(.platform-admin) #page-admin-tecnico"));assert(read('diagnostico.html').includes('data-ms-public-diagnostics'));assert(read('sw.js').includes("'/technical-center.js?v=1'"));});

test('HTTP failures preserve the actual response status and do not invent a commit or flags',async()=>{const r=await probe(async()=>({status:500,json:async()=>{throw Error('not JSON');}}));assert.equal(r.httpStatus,500);assert.equal(r.state,'unavailable');assert.equal(r.commit,null);assert.equal(r.checks.database,null);assert.equal(interpret(200,{commit:'not a commit',environment:'secret'}).environment,null);});
test('health report projects only explicitly allowed metrics and preserves unknown and zero',()=>{const health=safeHealth({capturedAt:'2026-12-08T23:40:00Z',overall:'warning',metrics:{checks:{application:{errors24h:0,avgApiMs:0,p95ApiMs:842,secret:'private'},backups:{total:3,valid:2,restoreDrill:'not_verified'},database:{pingMs:200},platform:{deployment:{status:'unknown',token:'secret'}}}}});const text=JSON.stringify(health);assert(text.includes('"Errores de aplicación (24 h)","0"'));assert(text.includes('"Latencia promedio (24 h)","Sin verificar"'));assert(text.includes('"Copias con checksum inválido","1"'));assert(!text.includes('private'));assert(!text.includes('token'));assert(health.findings.some(x=>x.includes('checksum inválido')));assert.equal(safeHealth({}),null);});
test('delegated report cannot invent permission-dependent metrics',()=>{const r=safeTeamHealth({health:{rows:[{category:'api_error',records_count:0,avg_duration_ms:null,updated_at:null,secret:'do not export'}]}});assert.equal(r.groups.length,1);assert(!JSON.stringify(r).includes('secret'));assert(!JSON.stringify(r).includes('Respaldos'));});
test('PDF has correct ASCII byte offsets, valid multipage structure and escaped Spanish text',()=>{const report={id:'MS-TEC-20261208',generatedAt:'2026-12-08T23:40:00Z',actor:{name:'María (Técnica) \\ prueba',role:'Técnico'},scope:'Prueba sintética',origin:'https://example.invalid',elapsedMs:543,samples:[{...interpret(200,{ok:true,checks:{database:true,signedContext:true,applicationRole:true,schema:true},environment:'preview',commit:'abcdef1234'}),checkedAt:'2026-12-08T23:39:58Z',elapsedMs:432}],details:safeHealth({capturedAt:'2026-12-08T23:40:00Z',overall:'healthy',metrics:{checks:{application:{errors24h:0},backups:{total:2,valid:2}}}}),history:[{at:'2026-12-08T23:39:58Z',action:'Diagnóstico',result:'Correcto'}]};const sections=reportSections(report);assert.equal(sections[0].rows.find(x=>x[0]==='Responsable')[1],report.actor.name);const pdf=Buffer.from(makePdf(report)).toString('ascii');assert(pdf.startsWith('%PDF-1.4'));assert(pdf.endsWith('%%EOF\n'));const xref=Number(pdf.match(/startxref\n(\d+)/)[1]);assert.equal(pdf.slice(xref,xref+4),'xref');const entries=pdf.slice(xref).split('\n');const count=Number(entries[1].split(' ')[1]);for(let i=1;i<count;i++){const offset=Number(entries[i+2].slice(0,10));assert(pdf.slice(offset).startsWith(i+' 0 obj'));}assert(Number(pdf.match(/\/Type \/Pages \/Count (\d+)/)[1])>1);assert(pdf.includes('4d6172ed61'));assert(!pdf.includes(report.actor.name));});

test('report distinguishes unavailable and unrequested additional checks and summarizes responding attempts',()=>{const report={id:'MS-TEC-QA',mode:'latency',generatedAt:'2026-12-08T23:40:00Z',scope:'QA',samples:[{state:'ready',httpStatus:200,elapsedMs:200},{state:'unavailable',httpStatus:0,elapsedMs:8000},{state:'not_ready',httpStatus:503,elapsedMs:400}]};const rows=reportSections(report).flatMap(g=>g.rows);assert.equal(rows.find(x=>x[0]==='Intentos con respuesta HTTP')[1],'2');assert.equal(rows.find(x=>x[0]==='Duración media con respuesta HTTP')[1],'300 ms');assert.equal(rows.find(x=>x[0]==='Origen de métricas')[1],'Consulta detallada no solicitada');assert.equal(reportSections({...report,mode:'full'}).flatMap(g=>g.rows).find(x=>x[0]==='Origen de métricas')[1],'Consulta detallada no disponible');});

test('technical archive accepts only bounded observations, never raw report data',()=>{const {observation}=require('../lib/technical-history'),sample={httpStatus:200,elapsedMs:250,state:'ready',checks:{database:true,signedContext:true,applicationRole:true,schema:true,secret:'no'},secret:'never'};const input={requestId:'aa49d293-0585-43f8-9a69-8d690763f0b8',mode:'full',samples:[sample],actor:'forged',details:{secret:'no'}};const safe=observation(input);assert.equal(safe.samples[0].state,'ready');assert(!JSON.stringify(safe).includes('secret'));assert(!JSON.stringify(safe).includes('forged'));assert.equal(observation({...input,samples:[{...sample,elapsedMs:-1}]}),null);assert.equal(observation({...input,samples:[{...sample,checks:{database:true}}]}),null);assert.equal(observation({...input,samples:Array(4).fill(sample)}),null);assert.equal(observation({...input,samples:[{...sample,httpStatus:503}]}).samples[0].state,'not_ready');});
test('archived PDF differentiates browser observations and server evidence',()=>{const {archivedReport}=require('../technical-center');const r=archivedReport({id:'qa',actor_kind:'member',actor_role:'technical',actor_name:'Técnico QA',captured_at:'2026-12-08T23:40:00Z',environment:'preview',commit_sha:'abcdef0',mode:'full',observations:[{state:'ready',httpStatus:200,elapsedMs:100}],metrics:{database:{available:true,signedContext:true},application:{errors24h:0}}});assert.equal(r.actor.name,'Técnico QA');assert.equal(r.elapsedMs,null);assert.equal(r.samples[0].checkedAt,null);assert.equal(r.details.groups.length,1);assert(r.details.findings.some(x=>x.includes('navegador')));assert(Buffer.from(makePdf(r)).toString('ascii').startsWith('%PDF-1.4'));});
test('history RPC is restricted, idempotent, and no raw private tables are exposed',()=>{const s=read('migrations/105_technical_history.sql');assert(s.includes('NOT public.app_context_is_valid()'));assert(s.includes('s.member_revision<>m.revision'));assert(s.includes("m.permissions->>'health'<>'direct'"));assert(s.includes("actor_kind='member' AND actor_id=aid"));assert(s.includes('UNIQUE(actor_kind,actor_id,request_id)'));assert(s.includes('REVOKE ALL ON app_private.technical_history FROM PUBLIC,mattsystem_app'));assert(s.includes("mode='assigned'"));});

test('archive request id uses browser cryptography and has UUID v4 format',()=>{const {newArchiveId}=require('../technical-center');assert.match(newArchiveId({getRandomValues:array=>array.fill(0)}),/^00000000-0000-4000-8000-000000000000$/);});
test('sharing invokes only the native chooser and distinguishes cancel and unsupported',async()=>{const {shareTechnicalPdf}=require('../technical-center'),file={name:'test.pdf'};let calls=0;assert.equal(await shareTechnicalPdf({},file),'unsupported');assert.equal(await shareTechnicalPdf({canShare:()=>true,share:async p=>{calls++;assert.deepEqual(p.files,[file]);}},file),'shared');assert.equal(calls,1);assert.equal(await shareTechnicalPdf({canShare:()=>true,share:async()=>{throw Object.assign(Error('cancel'),{name:'AbortError'});}},file),'cancelled');});
test('daily technical notification opens only the owner technical route',()=>{const api=read('api/[...path].js'),html=read('app.bundle.html');assert(api.includes("const technical=options.admin===true&&options.technical===true"));assert(api.includes("/app.bundle.html?msNotice=1#admin-tecnico"));assert(html.includes("['admin-notificaciones','admin-tecnico'].includes(hashPage)"));});

test('weekly technical report is an independent owner-only persisted preference',()=>{
 const api=read('api/[...path].js'),ui=read('technical-center.js');
 const begin=api.indexOf("if(path==='/api/admin/weekly-technical-report')"),end=api.indexOf("if(path==='/api/admin/email-alerts')",begin),route=api.slice(begin,end);
 assert(begin>=0&&end>begin);
 assert(route.includes('authenticated(req,res,true)'));
 assert(route.includes("typeof input.enabled!=='boolean'"));
 assert(route.includes("setting_key='weekly_technical_report'"));
 assert(route.includes("ON CONFLICT(setting_key) DO UPDATE SET enabled=EXCLUDED.enabled"));
 assert(route.includes("technical.weekly_report_status"));
 assert(!route.includes('notifyAdminEmail('));
 assert(!route.includes('app_backup_log'));
 assert(ui.includes("if(owner){\n   const weekly="));
 assert(ui.includes("root.PanaderiaAuth.api('/api/admin/weekly-technical-report',options)"));
 assert(ui.includes("result.enabled!==next"));
 assert(ui.includes("toggleWeekly.disabled=weeklyBusy||weeklyEnabled===null"));
 assert(ui.includes('La tarea externa permanece programada'));
});

test('technical command catalog rejects arbitrary text, arguments, prototypes and unknown commands',()=>{
 const {CATALOG,parseCommand}=require('../lib/technical-commands');
 assert.equal(CATALOG.length,11);
 for(const c of CATALOG)assert.equal(parseCommand({command:c.id}),c.id);
 for(const bad of [null,[],{},'diagnosticar',{command:'SELECT * FROM app_users'},{command:'rm -rf /'},{command:'constructor'},{command:'__proto__'},{command:'aplicar-parche'},{command:'verificar-db',sql:'SELECT 1'}])assert.equal(parseCommand(bad),null);
});
test('technical command database and performance results preserve unknown and zero without exposing raw records',async()=>{
 const {execute}=require('../lib/technical-commands');let calls=0;
 const sql=async()=>{calls++;return calls===1?[{signed_context:true,application_role:true,migrations:12,last_migration:null,password:'private'}]:[{events:0,errors:0,slow:0,samples:0,average_ms:null,p95_ms:null,secret:'private'}];};
 const r=await execute(sql,'diagnosticar');assert.equal(calls,2);assert.equal(r.outcome,'review');assert.equal(r.groups[1].rows[0].value,0);assert.equal(r.groups[1].rows[4].value,null);assert(!JSON.stringify(r).includes('private'));
 await assert.rejects(()=>execute(sql,'arbitrary sql'));assert.equal(calls,2);
});
test('empty backup population is not applicable but failed cron is still flagged',async()=>{
 const {execute}=require('../lib/technical-commands');
 const row={eligible:0,total:0,valid:0,missing:0,cron_recent:true,cron_completed:true,logging_failed:0,failures_30h:0};
 let r=await execute(async()=>[row],'verificar-respaldos');assert.equal(r.groups[0].rows[1].value,'No aplica');assert.equal(r.outcome,'completed');
 r=await execute(async()=>[{...row,cron_completed:false}],'verificar-respaldos');assert.equal(r.outcome,'review');
});
test('technical command route is owner-only, fixed and audit-backed; UI uses safe text nodes',()=>{
 const api=read('api/[...path].js'),ui=read('technical-center.js'),lib=read('lib/technical-commands.js');
 const route=api.slice(api.indexOf("if(path==='/api/admin/technical-commands')"),api.indexOf("if(path==='/api/admin/weekly-technical-report')"));
 assert(route.includes('authenticated(req,res,true)'));assert(route.includes('commands.parseCommand(body(req))'));assert(route.includes('commands.record(sql,admin.id'));assert(!route.includes('notifyAdminEmail('));
 assert(lib.includes("technical.command_executed"));assert(lib.includes("LIMIT 30"));assert(!lib.includes('child_process'));assert(!lib.includes('eval('));
 assert(ui.includes("if(owner){\n  const ops="));assert(ui.includes("body:JSON.stringify({command})"));assert(ui.includes("No se confirmó el registro de auditoría."));
});

test('technical change planning only allows verified production candidates and refuses stale targets',()=>{
 const {candidates,preflight,samePlan}=require('../lib/technical-changes');
 const a={id:'dpl_active123456',commit:'a'.repeat(40),readyState:'READY',createdAt:'2026-12-09T10:00:00Z'},b={id:'dpl_target123456',commit:'b'.repeat(40),readyState:'READY',createdAt:'2026-12-09T11:00:00Z'},c={id:'dpl_old12345678',commit:'c'.repeat(40),readyState:'READY',createdAt:'2026-12-08T11:00:00Z',isRollbackCandidate:true};
 const info={configured:true,activeVerified:true,historyAvailable:true,active:a,running:{environment:'production',id:a.id,commit:a.commit},history:[a,b,c]};
 const d={database:{outcome:'completed'},backups:{outcome:'completed'}};
 assert.equal(candidates(info).candidates.length,2);assert.equal(preflight(info,'patch',b.id,d).ready,true);assert.equal(preflight(info,'rollback',c.id,d).ready,true);assert.equal(preflight(info,'rollback',b.id,d).ready,false);
 assert.equal(preflight({...info,running:{...info.running,environment:'preview'}},'patch',b.id,d).ready,false);
 assert.equal(preflight(info,'patch',b.id,{...d,backups:{outcome:'review'}}).ready,false);
 assert.equal(samePlan(preflight(info,'patch',b.id,d),{kind:'patch',baseId:a.id,baseCommit:a.commit,targetId:b.id,targetCommit:'d'.repeat(40)}),false);
});
test('technical change authorization token binds the actor, session revision, exact commits and expiry',()=>{
 const {issue,verify,parse}=require('../lib/technical-changes'),actor={id:'owner',session_version:3,technicalSession:'f'.repeat(64)},now=1796810000000,key='synthetic-test-key';
 const plan={ready:true,kind:'patch',active:{id:'dpl_active123456',commit:'a'.repeat(40)},target:{id:'dpl_target123456',commit:'b'.repeat(40)}};
 const token=issue(plan,actor,key,now);assert.equal(verify(token,actor,key,now+1).targetCommit,plan.target.commit);
 assert.equal(verify(token,{...actor,session_version:4},key,now+1),null);assert.equal(verify(token,{...actor,id:'other'},key,now+1),null);assert.equal(verify(token,{...actor,technicalSession:'e'.repeat(64)},key,now+1),null);assert.equal(verify(token,actor,key,now+600000),null);assert.equal(verify(token+'x',actor,key,now+1),null);
 assert.equal(parse({action:'simulate',kind:'patch',targetId:plan.target.id}).kind,'patch');assert.equal(parse({action:'simulate',kind:'constructor',targetId:plan.target.id}),null);
 assert.equal(parse({action:'approve',kind:'patch',targetId:plan.target.id,ticket:token,currentPassword:'x',checks:{previewTested:true}}),null);
});
test('technical change approval is password confirmed, rate limited, audited and never executes a provider write',()=>{
 const api=read('api/[...path].js'),ui=read('technical-center.js'),lib=read('lib/technical-changes.js');
 const route=api.slice(api.indexOf("if(path==='/api/admin/technical-changes')"),api.indexOf("if(path==='/api/admin/technical-commands')"));
 assert(route.includes('authenticated(req,res,true)'));assert(route.includes('verifyPassword(input.currentPassword'));assert(route.includes("INTERVAL '15 minutes'"));assert(route.includes('changes.samePlan(plan,ticket)'));assert(route.includes('executed:false'));assert(!route.includes('api.vercel.com'));assert(!lib.includes('child_process'));assert(!lib.includes('fetch('));assert(ui.includes('Preparar actualizaciones y parches'));
});

test('technical authorization serializes duplicate nonces and checks expiry inside the insert',async()=>{
 const {record}=require('../lib/technical-changes'),calls=[];
 const sql=(strings,...values)=>({text:strings.join('?'),values});
 sql.transaction=async statements=>{calls.push(statements);return [[{}],[{id:1}]];};
 const ticket={kind:'patch',baseId:'dpl_active123456',baseCommit:'a'.repeat(40),targetId:'dpl_target123456',targetCommit:'b'.repeat(40),nonce:'a'.repeat(36),exp:Date.now()+60000};
 assert.equal(await record(sql,'owner',ticket),true);assert.equal(calls.length,1);assert.equal(calls[0].length,2);
 assert(calls[0][0].text.includes('pg_advisory_xact_lock'));assert(calls[0][1].text.includes('clock_timestamp()'));assert(calls[0][1].text.includes('NOT EXISTS'));
 assert(calls[0][1].values.includes(ticket.exp));sql.transaction=async()=>[[{}],[]];assert.equal(await record(sql,'owner',ticket),false);
});
test('authorization history distinguishes observed active deployment from an execution claim',()=>{
 const {observedStatus}=require('../lib/technical-changes');
 const base={id:'dpl_active123456',commit:'a'.repeat(40),readyState:'READY'},target={id:'dpl_target123456',commit:'b'.repeat(40),readyState:'READY'};
 const item={baseId:base.id,baseCommit:base.commit,targetId:target.id,targetCommit:target.commit};
 assert.equal(observedStatus(item,{activeVerified:true,active:target}),'target_active');
 assert.equal(observedStatus(item,{activeVerified:true,active:base}),'base_active');
 assert.equal(observedStatus(item,{activeVerified:false,active:target}),'unverified');
 assert.equal(observedStatus(item,{activeVerified:true,active:{...target,id:'dpl_another123456'}}),'different_active');
});

test('operation reports and PDF distinguish authorized from executed and preserve missing metrics',()=>{
 const {operationSections,makePdf}=require('../technical-center.js'),r=require('../lib/technical-reports');
 const started=Date.now()-10,actor={name:'Administrador',password_hash:'PRIVATE'},env={VERCEL_ENV:'production',VERCEL_GIT_COMMIT_SHA:'a'.repeat(40),SESSION_SECRET:'PRIVATE'};
 const report=r.diagnostic({command:'verificar-db',label:'Base',result:{outcome:'review',groups:[{title:'DB',rows:[{label:'Contexto',value:null},{label:'Contador',value:0}],secret:'PRIVATE'}]},actor,started,env});
 assert.equal(report.sections[0].rows[0].value,null);assert.equal(report.sections[0].rows[1].value,0);assert(!JSON.stringify(report).includes('PRIVATE'));assert(r.validId(report.id));
 const approval=r.change({type:'approval',kind:'patch',outcome:'authorized',approved:true,actor,started,env});assert(approval.sections[0].rows.some(f=>f.label==='Cambio ejecutado por MATTSYSTEM'&&f.value===false));
 const sections=operationSections(approval,true);assert.equal(sections[0].rows.find(r=>r[0]==='Resultado')[1],'Autorizado, no ejecutado');
 const pdf=Buffer.from(makePdf({id:'MS-OP-'+approval.id},sections)).toString('ascii');assert(pdf.startsWith('%PDF-1.4'));assert(pdf.includes('%%EOF'));
 assert.equal(r.filters({date:'2026-02-30'}),null);assert.equal(r.filters({type:'constructor'}),null);assert.equal(r.filters({date:'2026-12-09',type:'diagnostic'}).date,'2026-12-09');
});
test('post-change reports require observed destination and current checks',()=>{
 const {verification}=require('../lib/technical-reports'),a={entity_id:'12345678-1234-1234-1234-123456789abc',kind:'patch',base_id:'dpl_active123456',base_commit:'a'.repeat(40),target_id:'dpl_target123456',target_commit:'b'.repeat(40)};
 const info={activeVerified:true,active:{id:a.target_id,commit:a.target_commit},running:{environment:'production',id:a.target_id,commit:a.target_commit}};
 const diagnostics={database:{outcome:'completed'},backups:{outcome:'completed'},security:{outcome:'completed'}},actor={name:'Administrador'},started=Date.now();
 assert.equal(verification({approval:a,info,diagnostics,actor,started}).outcome,'completed');assert.equal(verification({approval:a,info,diagnostics:{},actor,started}).outcome,'review');assert.equal(verification({approval:a,info:{...info,activeVerified:false},diagnostics,actor,started}).outcome,'review');
});
test('technical report API is owner-only; archive is server generated and approval stores evidence atomically',()=>{
 const api=read('api/[...path].js'),ui=read('technical-center.js'),route=api.slice(api.indexOf("if(path==='/api/admin/technical-reports')"),api.indexOf("if(path==='/api/admin/technical-changes')"));
 assert(route.includes('authenticated(req,res,true)'));assert(route.includes("input.action!=='verify'"));assert(route.includes('reports.safeArchive(sql,admin.id,report)'));assert(api.includes('changes.record(sql,admin.id,ticket,report)'));assert(ui.includes('Informes de operaciones técnicas'));
});

test('owner receives the twelve approved internal views; member gets no privileged tabs',()=>{
 const {technicalDestinations}=require('../technical-center');
 assert.deepEqual(technicalDestinations(true,false).map(x=>x[0]),['status','incidents','repair','performance','database','infrastructure','tests','recovery','team','reports','history','manual']);
 assert.deepEqual(technicalDestinations(false,false).map(x=>x[0]),['status','incidents','tools']);
});
test('advanced route inspection filters unknown routes and never returns raw messages',async()=>{
 const {execute}=require('../lib/technical-commands');
 const result=await execute(async()=>[{safe_route:'/api/auth/me',samples:20,slow:2,errors:0,average_ms:300,p95_ms:6200,message:'PRIVATE'},{safe_route:'/private',samples:99,message:'PRIVATE'}],'diagnosticar-rutas');
 assert.equal(result.groups.length,1);assert.equal(result.groups[0].title,'/api/auth/me');assert.equal(result.outcome,'review');assert(!JSON.stringify(result).includes('PRIVATE'));
});
test('Neon inspection uses aggregates, marks partial visibility and excludes secrets',async()=>{
 const {execute}=require('../lib/technical-commands');
 const result=await execute(async()=>[{bytes:1024,connections:2,active:1,hidden_states:1,lock_waits:0,indexes:12,invalid_indexes:0,statements_installed:false,secret:'PRIVATE'}],'inspeccionar-neon');
 assert.equal(result.outcome,'review');assert.equal(result.groups[0].rows[0].value,1024);assert(!JSON.stringify(result).includes('PRIVATE'));
});
test('prevention does not inspect backup payloads and flags missing evidence',async()=>{
 const {execute}=require('../lib/technical-commands'),queries=[];
 const result=await execute(async(strings)=>{queries.push(strings.join('?'));return queries.length===1?[{events:4,errors:0,slow:0,samples:4,average_ms:100,p95_ms:150}]:[{completed:null,failures:0,recent_success:false}];},'detectar-riesgos');
 assert.equal(result.outcome,'review');assert.equal(queries.length,2);assert(!queries.some(x=>x.includes('payload')));
});

test('safe repair retries at most once and never reauthenticates or replays writes',async()=>{
 const {runSafeRepair}=require('../technical-center');let calls=0;
 const env={current:()=>true,online:()=>true,readiness:async()=>++calls===1?'failed':'ok',pause:async()=>{},session:async()=> 'blocked',resources:async()=> 'ok',update:async()=>{throw Error('unexpected');}};
 assert.deepEqual(await runSafeRepair('connection',env),{before:'failed',after:'ok',attempts:2});
 assert.deepEqual(await runSafeRepair('session',env),{before:'blocked',after:'blocked',attempts:1});
 assert.deepEqual(await runSafeRepair('sync',{...env,online:()=>false}),{before:'failed',after:'failed',attempts:1});
 assert.deepEqual(await runSafeRepair('resources',env),{before:'ok',after:'ok',attempts:1});
 await assert.rejects(()=>runSafeRepair('constructor',env));
});
test('resource repair verifies again after an update and stops on session change',async()=>{
 const {runSafeRepair}=require('../technical-center');let checked=0,updates=0;
 const env={current:()=>true,resources:async()=>++checked===1?'failed':'ok',update:async()=>{updates++;return 'ok';}};
 assert.deepEqual(await runSafeRepair('resources',env),{before:'failed',after:'ok',attempts:2});assert.equal(updates,1);
 checked=0;assert.deepEqual(await runSafeRepair('resources',{...env,current:()=>checked===0}),{before:'failed',after:'blocked',attempts:1});assert.equal(updates,1);
});
test('repair report is bounded, rejects forged fields and distinguishes local evidence',async()=>{
 const r=require('../lib/technical-repair'),id='00000000-0000-4000-8000-000000000001',input={requestId:id,kind:'connection',before:'failed',after:'failed',attempts:2};
 assert.deepEqual(r.parse(input),input);
 for(const bad of [{...input,sql:'SELECT 1'},{...input,kind:'constructor'},{...input,after:'secret'},{...input,attempts:9},{...input,kind:'session'}])assert.equal(r.parse(bad),null);
 const report=r.makeReport(input,{name:'QA',password:'PRIVATE'},{VERCEL_ENV:'preview'});assert.equal(report.reference,id);assert.equal(r.needsAlert(report),true);assert(!JSON.stringify(report).includes('PRIVATE'));assert.match(report.scope,/no|No/);
 assert.equal(r.needsAlert(r.makeReport({...input,after:'ok'},{name:'QA'},{})),false);
});
test('repair archival is serialized, idempotent and limited; existing evidence is not replaced',async()=>{
 const r=require('../lib/technical-repair'),input={requestId:'00000000-0000-4000-8000-000000000001',kind:'resources',before:'failed',after:'ok',attempts:2};
 const actor={id:'owner',name:'QA'},report=r.makeReport(input,actor,{});
 const sql=(strings,...values)=>({q:strings.join('?'),values});
 sql.transaction=async statements=>{assert.match(statements[0].q,/pg_advisory_xact_lock/);assert.match(statements[1].q,/15 minutes/);assert.match(statements[1].q,/NOT EXISTS/);return [[],[],[{report,evidence:input}]];};
 assert.equal((await r.record(sql,input,actor,{})).duplicate,true);
 assert.equal((await r.record(sql,{...input,after:'failed'},actor,{})).status,409);
 sql.transaction=async()=>[[],[],[]];assert.equal((await r.record(sql,input,actor,{})).status,429);
});
test('repair route enforces owner and same origin, sends only fixed deduplicated internal alerts',()=>{
 const api=read('api/[...path].js'),start=api.indexOf("if(path==='/api/admin/technical-repair')"),route=api.slice(start,api.indexOf("if(path==='/api/admin/technical-changes')",start));
 assert(route.includes('authenticated(req,res,true)'));assert(route.includes('sameOrigin(req)'));assert(route.includes('repair.parse(body(req))'));assert(route.includes("repair.alertMessage(input.kind),30"));assert(route.includes("result.duplicate?'not_repeated':await notifyAdminEmail('technical_repair_failed')"));
 const ui=read('technical-center.js');assert(ui.includes("Reintentar solo archivo y alerta"));assert(ui.includes("No se pudo enviar alerta")||ui.includes("no se pudo enviar alerta"));assert(!ui.includes("localStorage.clear("));
});

test('repair recovery accepts only the same kind and an observation after the applied date',async()=>{
 const r=require('../lib/technical-repair'),id='00000000-0000-4000-8000-000000000001',kind='connection',since='2026-12-09T10:00:00Z';
 const row={id,created_at:'2026-12-09T10:01:00Z',evidence:{requestId:id,kind,before:'failed',after:'ok',attempts:2}};
 const sql=async(strings,...params)=>{assert(strings.join('?').includes('actor_user_id='));assert(params.includes('owner'));return [row];};
 assert.equal((await r.recovery(sql,kind,since,'owner')).id,id);
 assert.equal(await r.recovery(async()=>[{...row,created_at:since}],kind,since,'owner'),null);
 assert.equal(await r.recovery(async()=>[{...row,evidence:{...row.evidence,kind:'sync'}}],kind,since,'owner'),null);
 assert.deepEqual(await r.failures(async()=>[{...row,evidence:{...row.evidence,after:'failed'},secret:'private'}]),[{id,kind,at:'2026-12-09T10:01:00.000Z',before:'failed',after:'failed',attempts:2}]);
});


// Deterministic clock: verify background pacing without requests or private data.
function perfHarness(){
 const user={id:'qa'},env={PanaderiaAuth:{user,selectedBusinessId:'qa-business'},document:{hidden:false},navigator:{onLine:true}};
 let time=0;const {createReadPacer}=require('../technical-center');
 return {user,env,pacer:createReadPacer(()=>time,env),advance:ms=>{time+=ms;}};
}
test('V1 rendimiento: serializa datos y avisos aunque el intervalo vuelva a ejecutarse',async()=>{
 const h=perfHarness(),calls=[];let release;
 const held=h.pacer.tick(h.user,'qa-business',null,()=>{calls.push('notices');return new Promise(r=>release=r);});
 h.pacer.tick(h.user,'qa-business',()=>calls.push('data'),()=>calls.push('duplicate'));
 assert.deepEqual(calls,['notices']);assert.equal(h.pacer.status().pending,1);assert.equal(h.pacer.status().skippedBusy,1);
 release();await held;await h.pacer.tick(h.user,'qa-business',async()=>calls.push('data'),()=>calls.push('notices2'));
 assert.deepEqual(calls,['notices','data','notices2']);assert.equal(h.pacer.status().pending,0);
});
test('V1 rendimiento: demoras consecutivas espacian los reintentos y una lectura rápida reinicia la espera',async()=>{
 const h=perfHarness();let reads=0;
 const slow=async()=>{reads++;h.advance(5100);};
 await h.pacer.tick(h.user,'qa-business',null,slow);
 assert.equal(h.pacer.status().noticesWaitMs,30000);
 h.advance(29000);await h.pacer.tick(h.user,'qa-business',null,slow);
 assert.equal(reads,1);assert.equal(h.pacer.status().skippedCooldown,1);
 h.advance(1000);await h.pacer.tick(h.user,'qa-business',null,slow);
 assert.equal(h.pacer.status().noticesWaitMs,60000);
 h.advance(60000);await h.pacer.tick(h.user,'qa-business',null,slow);
 assert.equal(h.pacer.status().noticesWaitMs,120000);
 h.advance(120000);await h.pacer.tick(h.user,'qa-business',null,async()=>{reads++;});
 assert.equal(h.pacer.status().noticesWaitMs,0);
 await h.pacer.tick(h.user,'qa-business',null,slow);
 assert.equal(h.pacer.status().noticesWaitMs,30000);assert.equal(h.pacer.status().slow,4);
});
test('V1 rendimiento: fallos asíncronos y síncronos no producen rechazos sin manejar ni bloquean la recuperación',async()=>{
 const h=perfHarness();
 await h.pacer.tick(h.user,'qa-business',null,async()=>{throw Error('network');});
 assert.equal(h.pacer.status().failed,1);assert.equal(h.pacer.status().noticesWaitMs,30000);
 h.advance(30000);await h.pacer.tick(h.user,'qa-business',null,()=>{throw Error('network');});
 assert.equal(h.pacer.status().pending,0);assert.equal(h.pacer.status().failed,2);assert.equal(h.pacer.status().noticesWaitMs,60000);
 h.advance(60000);await h.pacer.tick(h.user,'qa-business',null,()=>true);
 assert.equal(h.pacer.status().noticesWaitMs,0);
});
test('V1 rendimiento: nunca continúa una lectura automática tras cambiar sesión, ocultar la página o perder conexión',async()=>{
 const h=perfHarness();let release,notices=0;
 const held=h.pacer.tick(h.user,'qa-business',()=>new Promise(r=>release=r),()=>notices++);
 h.env.PanaderiaAuth={user:h.user,selectedBusinessId:'qa-business'};release();await held;assert.equal(notices,0);
 h.env.document.hidden=true;h.pacer.tick(h.user,'qa-business',null,()=>notices++);assert.equal(notices,0);
 h.env.document.hidden=false;h.env.navigator.onLine=false;h.pacer.tick(h.user,'qa-business',null,()=>notices++);assert.equal(notices,0);
 h.env.navigator.onLine=true;h.pacer.tick(h.user,'qa-business',null,()=>notices++);assert.equal(notices,1);
});
test('V1 rendimiento: reducción manual limita datos y avisos y restablece ambas frecuencias',async()=>{
 const h=perfHarness(),calls=[];
 h.pacer.limit();assert.equal(h.pacer.remaining(),1800000);
 h.pacer.tick(h.user,'qa-business',()=>calls.push('data'),()=>calls.push('notices'));
 assert.deepEqual(calls,[]);assert.equal(h.pacer.status().dataWaitMs,90000);
 h.advance(90000);await h.pacer.tick(h.user,'qa-business',()=>calls.push('data'),()=>calls.push('notices'));
 assert.deepEqual(calls,['data','notices']);assert.equal(h.pacer.status().noticesWaitMs,90000);
 h.pacer.reset();assert.equal(h.pacer.remaining(),0);await h.pacer.tick(h.user,'qa-business',()=>calls.push('data2'),()=>calls.push('notices2'));
 assert.deepEqual(calls,['data','notices','data2','notices2']);
});

test('error diagnostics never return original messages and classify only aggregates',async()=>{
 const {execute}=require('../lib/technical-commands');
 const r=await execute(async()=>[{total:5,http:2,network:1,invalid:1,js:0,promise:0,other:1,abort:2,message:'PRIVATE'}],'diagnosticar-errores');
 assert.equal(r.outcome,'review');assert.equal(r.groups[0].rows[0].value,5);assert(!JSON.stringify(r).includes('PRIVATE'));
});
test('comparison handles missing observations and reports observed change, not cause',async()=>{
 const {execute}=require('../lib/technical-commands');
 const r=await execute(async()=>[{window_id:0,samples:20,p95_ms:300,average_ms:150,slow:0,errors:0},{window_id:1,samples:22,p95_ms:600,average_ms:300,slow:0,errors:1}],'comparar-rendimiento');
 assert.equal(r.groups[2].rows[0].value,-50);assert.match(r.groups[2].rows[1].value,/no atribuye/);
 const empty=await execute(async()=>[],'comparar-rendimiento');assert.equal(empty.outcome,'review');assert.equal(empty.groups[2].rows[0].value,null);
});
test('normal telemetry batching retains samples, avoids session leakage and sends five in one request',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 const source=html.slice(html.indexOf('  function createHealthSampleQueue'),html.indexOf('  function sendHealthPayload'));
 const factory=new Function(source+';return createHealthSampleQueue')();
 let user={},business='first',timer=null;const sent=[];
 const q=factory({scope:()=>({user,business}),send:x=>sent.push(x),schedule:fn=>(timer=fn,1),cancel:()=>{timer=null;}});
 for(let i=0;i<5;i++) q.push({durationMs:i});
 assert.equal(sent.length,1);assert.deepEqual(sent[0].events.map(e=>e.durationMs),[0,1,2,3,4]);
 q.push({durationMs:9});timer();assert.equal(sent.length,2);
 q.push({durationMs:10});business='second';q.flush();assert.equal(sent.length,2);
 q.push({durationMs:11});user={};q.push({durationMs:12});q.flush();assert.deepEqual(sent[2].events,[{durationMs:12}]);
 q.push({durationMs:13});user=null;q.flush();assert.equal(sent.length,3);
});
test('server validates bounded sampled telemetry and strips private route parameters',()=>{
 const {parseNormalBatch,normalizeEvent}=require('../lib/health-telemetry');
 const event={category:'api_request',route:'/api/business/automation?private=123',message:'SECRET',durationMs:200};
 const batch=parseNormalBatch({events:Array(5).fill(event)});
 assert.equal(batch.length,5);assert.equal(batch[0].route,'/api/business/automation');assert(!JSON.stringify(batch).includes('SECRET'));assert(!JSON.stringify(batch).includes('private'));
 assert.equal(parseNormalBatch({events:[{...event,route:'/private/user/123'}]})[0].route,'Sin atribuir');
 for(const v of [null,undefined,-1,5000,'10',NaN]) assert.equal(parseNormalBatch({events:[{...event,durationMs:v}]}),null);
 assert.equal(parseNormalBatch({events:Array(13).fill(event)}),null);
 assert.equal(parseNormalBatch({events:[{...event,category:'api_slow'}]}),null);
 assert.equal(normalizeEvent({category:'js_error'}).duration,null);
});

test('backup age follows the weekly compatible-copy policy and leaves missing dates unknown',()=>{
 const make=latestCompatibleAt=>safeHealth({capturedAt:'2026-12-31T12:00:00Z',overall:'healthy',metrics:{checks:{backups:{latestCompatibleAt,total:1,valid:1}}}});
 assert(make('2026-12-24T12:00:00Z').findings.some(x=>x.includes('7 días o más')));
 assert(!make('2026-12-24T12:01:00Z').findings.some(x=>x.includes('7 días o más')));
 assert(!make(null).findings.some(x=>x.includes('7 días o más')));
});
