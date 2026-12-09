'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
const slice=(a,b)=>{const i=html.indexOf(a),j=html.indexOf(b,i+a.length);assert(i>=0&&j>i,a);return html.slice(i+a.length,j);};
const helpers=slice('// BEGIN COMMERCIAL_CLIENT_HELPERS','// END COMMERCIAL_CLIENT_HELPERS'),ui=slice('// BEGIN COMMERCIAL_CLIENT_UI','// END COMMERCIAL_CLIENT_UI'),submit=slice('// BEGIN COMMERCIAL_TICKET_SUBMIT','// END COMMERCIAL_TICKET_SUBMIT');
const markup=html.slice(html.indexOf('<section class="page-view active" id="page-dashboard"'),html.indexOf('<!-- MOVIMIENTOS -->'));
const support=html.match(/<form id="clientSupportTicketForm"[\s\S]*?<\/form>/)[0];
const styles=Array.from(html.slice(0,html.indexOf('</head>')).matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi),m=>m[0]).join('\n');
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844}});await page.route('**/*',r=>r.abort());const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'</head><body><main class="page-content">'+markup+support+'</main></body></html>');
  const shim=`
 const $=s=>document.querySelector(s),setText=(s,v)=>{if($(s))$(s).textContent=v;};
 const money=n=>'Gs. '+String(n),msEasyParaguayDate=()=> '2026-12-09',licensedModuleKeys=u=>u?.license?.modules||[];
 const readinessBrand=b=>({name:b.name}),escapeHTML=v=>String(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 let cloudReady=true,cloudConflict=false,cloudSaving=false,cloudSaveTimer=null,msDailyLoadedUser=null,msDailyLoadedBusiness='',cloudHasPendingWrite=()=>false;
 let state={business:{name:'Negocio QA <prueba>'},movements:[{date:'2026-12-09',amount:500000,type:'income',payment:'Efectivo'},{date:'2026-12-09',amount:200000,type:'expense',payment:'Transferencia',category:'Insumos'},{date:'2026-12-01',amount:100000,type:'income'}],invoices:[{direction:'issued',status:'partial',amount:100000,paidAmount:30000}],products:[{active:true,available:false}]};
 window.PanaderiaAuth={user:null};window.qa={calls:[],prints:[],nav:[],resolve:null,refreshes:0};
 const notify=m=>window.qa.notice=m,pageNavigate=p=>window.qa.nav.push(p),openLicensedModule=p=>window.qa.nav.push(p);
 window.open=()=>({opener:null,document:{write:s=>window.qa.prints.push(s),close(){},readyState:'complete'},print(){}});
 const api=async(url,options)=>{window.qa.calls.push({url,options});return new Promise(resolve=>window.qa.resolve=resolve);};
 window.loadClientTickets=async()=>{window.qa.refreshes++;};
 `;
  await page.addScriptTag({content:shim+helpers+ui+submit+`
 window.qaSession=(role,plan,modules,permissions={},valid=true,hydrated=true)=>{const u={id:'u-'+role,role,businessId:'qa',license:{valid,plan,modules},permissions};if(role==='platform'){u.role='admin';u.isPlatformAdmin=true;}window.PanaderiaAuth.user=u;msDailyLoadedUser=hydrated?u:null;msDailyLoadedBusiness=hydrated?'qa':'';document.body.dataset.msClientPlan=plan;$('#msEasyToday').hidden=false;$('#msSmartSummary').hidden=false;msCommercialRender();};
 window.qaReset=()=>{commercialTicketPending=null;window.PanaderiaAuth.user=null;$('#clientSupportTicketForm').reset();$('#clientSupportTicketForm button[type="submit"]').disabled=false;$('#msCommercialTicketStatus').textContent='';msCommercialClear();};
 window.qaSubmit=()=>submitCommercialTicket($('#clientSupportTicketForm'));
 `});
  for(const [plan,modules] of [['basic',['movements']],['professional',['movements','invoices','products']],['enterprise',['movements','invoices','products','cash']]]){
   await page.evaluate(({plan,modules})=>window.qaSession('admin',plan,modules),{plan,modules});
   assert.equal(await page.locator('#msCommercialToday').isVisible(),plan!=='basic');
   await page.locator('#msCommercialClose summary').click();await page.waitForFunction(()=>document.querySelector('#msCommercialMethods').textContent.includes('500000'));
   assert.equal(await page.locator('#msCommercialCash').isVisible(),plan==='enterprise');
   if(plan==='enterprise'){await page.locator('#msCommercialCash').click();assert.deepEqual(await page.evaluate(()=>window.qa.nav),['modulos','cash']);}
   await page.locator('#msCommercialReport summary').click();await page.waitForFunction(()=>document.querySelector('#msCommercialReportRows').textContent.includes('300000'));
   await page.locator('#msCommercialPrintReport').click();const printed=await page.evaluate(()=>window.qa.prints.at(-1));assert.match(printed,/Negocio QA &lt;prueba&gt;/);assert.match(printed,/no certifica caja/);assert.match(printed,/300000/);
   for(const theme of ['light','dark']){await page.evaluate(t=>document.documentElement.dataset.mattsystemTheme=t,theme);
    for(const width of [320,390,768,1440]){await page.setViewportSize({width,height:900});const m=await page.evaluate(()=>({w:document.documentElement.scrollWidth,v:innerWidth}));assert(m.w<=m.v+2,JSON.stringify({plan,theme,width,m}));}}
   await page.locator('#msCommercialReport summary').click();await page.locator('#msCommercialClose summary').click();
  }
  await page.evaluate(()=>window.qaSession('supervisor','enterprise',['movements','invoices','products','cash'],{'cash.view':true}));assert.equal(await page.locator('#msCommercialToday').isVisible(),false);
  for(const role of ['employee','platform']){await page.evaluate(role=>window.qaSession(role,'enterprise',['movements','cash']),role);assert.equal(await page.locator('#msCommercialReport').isVisible(),false);assert.equal(await page.locator('#msCommercialReportRows').textContent(),'');}
  await page.evaluate(()=>window.qaSession('admin','basic',['movements'],{},false));assert.equal(await page.locator('#msCommercialClose').isVisible(),false);
  await page.evaluate(()=>window.qaSession('admin','basic',['movements'],{},true,false));assert.equal(await page.locator('#msCommercialClose').isVisible(),false);
  await page.evaluate(()=>window.qaSession('admin','professional',['movements']));
  await page.locator('#supportTicketSubject').fill('Consulta QA');await page.locator('#supportTicketMessage').fill('Mensaje sintético');
  await page.evaluate(()=>{void window.qaSubmit();void window.qaSubmit();});
  assert.equal(await page.evaluate(()=>window.qa.calls.length),1);assert.equal(await page.locator('#clientSupportTicketForm button[type=submit]').isDisabled(),true);
  await page.evaluate(()=>window.qa.resolve({ticket:{id:'qa'}}));await page.waitForFunction(()=>window.qa.refreshes===1);assert.equal(await page.locator('#supportTicketSubject').inputValue(),'');
  await page.locator('#supportTicketSubject').fill('Otra consulta');await page.locator('#supportTicketMessage').fill('Otra prueba');await page.evaluate(()=>void window.qaSubmit());
  await page.evaluate(()=>{window.qaReset();window.qaSession('admin','basic',['movements']);window.qa.resolve({ticket:{id:'old'}});});assert.equal(await page.locator('#msCommercialTicketStatus').textContent(),'');assert.equal(await page.evaluate(()=>window.qa.refreshes),1);
  assert.deepEqual(errors,[]);console.log('PASS commercial client: three plans, roles, expiry, hydration, mobile, print scope, duplicate support and late response');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
