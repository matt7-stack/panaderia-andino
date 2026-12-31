'use strict';
// Loopback-only browser integration: real registration/subscription pages and
// route modules, synthetic in-memory DB, intercepted mail. No provider access.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const http=require('node:http'),crypto=require('node:crypto');
const {chromium}=require('playwright');
const signup=require('../lib/self-signup'),subscriptions=require('../lib/subscriptions');
const {version}=require('../lib/legal-py');
const root=path.resolve(__dirname,'..');
const email='qa-owner@example.invalid',password='QA-local-only-not-a-real-password!';
const bid='10000000-0000-4000-8000-000000000001',uid='10000000-0000-4000-8000-000000000002';
const quote={kind:'activation',quoteId:'a'.repeat(64),plan:'basic',months:1,amount:1200000,setup:1200000,monthly:120000,firstRecurring:0,model:'first_month_included',selection:{plan:'basic',cycle:'monthly',timing:'preserve',addons:[]},startsAt:'2027-01-13',nextDue:'2027-02-13',expiresAt:'2027-01-12'};
const catalog={enabled:true,days:15,plans:[{key:'basic',name:'Básico',monthly:120000,setup:1200000},{key:'professional',name:'Profesional',monthly:200000,setup:1500000}],addons:[{key:'branches',name:'Sucursales',monthly:40000,setup:250000},{key:'scanner',name:'Escáner de productos',monthly:0,setup:0},{key:'surveys',name:'Encuestas de satisfacción',monthly:0,setup:0},{key:'printing',name:'Impresión térmica',monthly:0,setup:0},{key:'white_label',name:'Tickets sin marca MATTSYSTEM',monthly:0,setup:0},{key:'receivables',name:'Cuentas por cobrar',monthly:0,setup:0}]};
const assertChecks=[];const check=(label,condition)=>{assert.ok(condition,label);assertChecks.push(label);};
let pending=null,created=false,mail=[],attempts=0,requests=[],payments=0,notices=0,businessNotice=0,failMail=false,login=false;
const owner={id:uid,business_id:bid,role:'admin',name:'QA Owner',email,businessName:'QA Restaurante',is_platform_admin:false};
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
function sql(parts,...args){
 const query=parts.join('?');
 if(query.includes('app_self_signup_catalog'))return [{catalog}];
 if(query.includes('app_self_signup_start_v2')){
  const [em,ow,business,industry,plan,addons,token,ip,termsVersion]=args;
  assert.equal(termsVersion,version);assert.match(token,/^[a-f0-9]{64}$/);
  assert.match(ip,/^[a-f0-9]{64}$/);
  if(em!==email||!catalog.plans.some(p=>p.key===plan))return [{result:'invalid_plan'}];
  pending={em,ow,business,industry,plan,addons:JSON.parse(addons),token,termsVersion,used:false,expires:Date.now()+1800000};attempts++;
  return [{result:'send'}];
 }
 if(query.includes('app_self_signup_confirm_v2')){
  const [token,hash,system,termsVersion]=args;
  assert.match(hash,/^scrypt\$/);assert.equal(system,'Mattsystem');
  if(!pending||pending.token!==token||pending.used||pending.expires<=Date.now()||pending.termsVersion!==termsVersion)return [{result:null}];
  pending.used=true;created=true;return [{result:{businessId:bid,days:15}}];
 }
 if(query.includes('app_subscription_overview'))return [{data:{quote:payments?null:quote,instructions:'QA — motivo ficticio; no transferir dinero',requests}}];
 if(query.includes('app_subscription_submit')){
  const [id,system,kind,quoteId,reference,message,mime,base64]=args;
  const old=requests.find(r=>r.id===id);if(old)return [{data:{...old,replayed:true}}];
  if(kind==='activation'&&quoteId!==quote.quoteId)return [{data:{error:'changed'}}];
  if(kind==='activation'&&requests.some(r=>r.kind===kind&&r.status==='pending'))return [{data:{error:'pending'}}];
  const r={id,kind,reference,message,mime,base64,amount:kind==='activation'?quote.amount:null,status:'pending',created_at:new Date().toISOString()};requests.push(r);return [{data:r}];
 }
 if(query.includes('app_subscription_review')){
  const [id,system,action,note,confirmed]=args;const r=requests.find(r=>r.id===id);
  if(!r)return [{data:{error:'not_found'}}];
  if(r.status==='approved')return [{data:{...r,replayed:true,paymentId:r.id}}];
  assert.equal(confirmed,true);assert.equal(action,'approve');r.status='approved';r.review_note=note;payments++;return [{data:{...r,paymentId:r.id}}];
 }
 throw Error('Unexpected SQL fixture call: '+query);
}
async function main(){
 // Never inherit a production relay or database; every email is captured.
 Object.assign(process.env,{MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PROVIDER:'resend',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RESEND_API_KEY:'qa-fixture-not-real',MS_SIGNUP_FROM:'qa@example.invalid',LICENSE_SYSTEM_NAME:'Mattsystem'});
 delete process.env.MS_QA_ISOLATED;
 const oldFetch=global.fetch;
 global.fetch=async(url,opts)=>{assert.equal(String(url),'https://api.resend.com/emails');const x=JSON.parse(opts.body);assert.deepEqual(x.to,[email]);if(failMail)return {ok:false};mail.push(x);return {ok:true};};
 let origin,server,browser;
 try {
  server=http.createServer(async(req,res)=>{
   const url=new URL(req.url,origin),p=url.pathname;
   const send=(_res,status,data,headers={})=>{res.writeHead(status,{'Content-Type':'application/json',...headers});res.end(JSON.stringify(data));};
   try {
    if(/^\/(registro|suscripcion)\.(html|js)$/.test(p)||['/public-language.js','/comercial.html','/commercial-portal.js'].includes(p)){
     res.setHeader('Content-Type',p.endsWith('.js')?'application/javascript':'text/html; charset=utf-8');return res.end(fs.readFileSync(path.join(root,p.slice(1))));
    }
    if(p==='/favicon.ico'){res.writeHead(204);return res.end();}
    let input={};if(req.method!=='GET'){let buf='';for await(const chunk of req)buf+=chunk;input=buf?JSON.parse(buf):{};}
    const deps={send,sameOrigin:r=>r.headers.origin===origin||r.method==='GET',db:()=>sql,setRequestContext:c=>assert.equal(c.bootstrapMode,true),body:()=>input,validEmail:s=>/^[^@]+@[^@]+\.[^@]+$/.test(s),validPassword:s=>typeof s==='string'&&s.length>=12&&s.length<=200,hashPassword:async s=>'scrypt$32768$'+'b'.repeat(32)+'$'+digest(s).repeat(2),requestIp:()=> '127.0.0.1',notifyAdminEmail:async(k)=>{if(k==='business_created')businessNotice++;},notifyPlatformAdmins:async()=>{notices++;},url,
      authenticated:async(_req,_res,platform)=>{if(platform&&req.headers['x-qa-admin']==='synthetic-only')return {...owner,is_platform_admin:true};if(!platform&&login)return owner;send(res,401,{error:'Sin sesión'});return null;}};
    if(p.startsWith('/api/auth/signup/'))return await signup.route(p,req,res,deps);
    if(p==='/api/public/commercial-catalog')return send(res,200,{currency:'PYG',updatedAt:new Date().toISOString(),whatsapp:null,plans:[{key:'basic',name:'Básico',setup:1200000,monthly:120000,permanent:4800000,configuration:250000,annualDiscount:15,userLimit:10,deviceLimit:null,included:['dashboard','products','sales','inventory','cash','delivery'],extras:[{key:'users',setup:100000,monthly:15000},{key:'employees',setup:150000,monthly:25000}]}],modules:[{key:'users',name:'Usuarios y permisos'},{key:'employees',name:'Empleados y pagos'}]});
    if(p==='/api/auth/me')return send(res,200,{authenticated:login,user:login?owner:null});
    if(p==='/api/auth/login'){
     if(!created||input.email!==email||input.password!==password)return send(res,401,{error:'Acceso inválido'});
     login=true;return send(res,200,{user:owner});
    }
    if(p==='/api/auth/logout'){login=false;return send(res,200,{ok:true});}
    if(p==='/api/subscription'||p==='/api/admin/subscription-requests')return await subscriptions.route(p,req,res,deps);
    return send(res,404,{error:'QA local route not found'});
   }catch(e){console.error('Fixture request failed:',e.message);if(!res.headersSent)send(res,500,{error:'QA fixture error'});else res.end();}
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));origin='http://127.0.0.1:'+server.address().port;
  const configured=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH||process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;
  const exe=configured||(!fs.existsSync(chromium.executablePath())&&fs.existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined);
  browser=await chromium.launch({headless:true,...(exe?{executablePath:exe}:{}),args:['--no-sandbox']});
  const context=await browser.newContext({viewport:{width:390,height:844},locale:'es-PY'});
  await context.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  const page=await context.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  // Simulate a transient response failure, then retry without reloading the page.
  let catalogFailures=0;
  await page.route('**/api/auth/signup/catalog',route=>{if(catalogFailures++===0)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Catálogo temporalmente indisponible'})});return route.continue();});
  await page.addInitScript(()=>{if(!localStorage.getItem('mattsystem.language'))localStorage.setItem('mattsystem.language','gn')});
  await page.goto(origin+'/registro.html');await page.locator('#retryCatalog').waitFor({state:'visible'});
  check('retired language falls back to Spanish and only three options remain',await page.locator('#msPublicLanguage').inputValue()==='es'&&JSON.stringify(await page.locator('#msPublicLanguage option').evaluateAll(options=>options.map(o=>o.value)))===JSON.stringify(['es','en','pt'])&&await page.evaluate(()=>localStorage.getItem('mattsystem.language'))==='es');
  check('unavailable catalog leaves the signup form hidden',await page.locator('#start').isHidden());
  for(const [code,label] of [['en','Try again'],['pt','Tentar novamente'],['es','Volver a intentar']]){
   await page.locator('#msPublicLanguage').selectOption(code);
   await page.waitForFunction(expected=>document.querySelector('#retryCatalog').textContent===expected,label);
   check('retry action translated '+code,await page.locator('#retryCatalog').textContent()===label);
  }
  await page.locator('#retryCatalog').click();await page.locator('#start').waitFor({state:'visible'});
  check('retry loads exactly one set of options',catalogFailures===2&&await page.locator('#plan option').count()===2&&await page.locator('#addons input').count()===6&&await page.locator('#retryCatalog').isHidden());
  // Every dynamic add-on name must be localized, without changing form state or prices.
  await page.locator('#addons input[value=branches]').check();
  const expectedAddons={
   en:['Branches','Product scanner','Satisfaction surveys','Thermal printing','Tickets without MATTSYSTEM branding','Accounts receivable'],

   pt:['Filiais','Leitor de produtos','Pesquisas de satisfação','Impressão térmica','Comprovantes sem a marca MATTSYSTEM','Contas a receber'],
   es:['Sucursales','Escáner de productos','Encuestas de satisfacción','Impresión térmica','Tickets sin marca MATTSYSTEM','Cuentas por cobrar']
  };
  for(const [code,expected] of Object.entries(expectedAddons)){
   await page.locator('#msPublicLanguage').selectOption(code);
   await page.waitForFunction(names=>JSON.stringify([...document.querySelectorAll('#addons label')].map(el=>el.textContent.trim()))===JSON.stringify(names),expected);
   check('all six registration addons translated '+code,JSON.stringify((await page.locator('#addons label').allTextContents()).map(s=>s.trim()))===JSON.stringify(expected));
   check('translation preserves selected addon and price '+code,await page.locator('#addons input[value=branches]').isChecked()&&await page.locator('#addons input:checked').count()===1&&/1\.490\.000.*160\.000/.test(await page.locator('#price').innerText()));
  }
  await page.locator('#addons input[value=branches]').uncheck();
  for(const theme of ['light','dark']){await page.emulateMedia({colorScheme:theme});await page.setViewportSize({width:320,height:740});check('signup fits 320px '+theme,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
  await page.setViewportSize({width:390,height:844});
  check('current document version shown',(await page.locator('#termsVersion').textContent())===version);
  check('free trial 15 days and no auto-renewal',/15 días.*Sin cobro automático/.test(await page.locator('#price').innerText()));
  await page.locator('[name=owner]').fill('QA Owner');await page.locator('[name=email]').fill(email);await page.locator('[name=business]').fill('QA Restaurante');await page.locator('#industry').selectOption('restaurantes');
  await page.locator('#plan').selectOption('professional');await page.locator('#addons input[value=branches]').check();
  check('plan-specific addon total',/1\.790\.000.*240\.000/.test(await page.locator('#price').innerText()));
  await page.locator('#plan').selectOption('basic');await page.locator('#addons input[value=branches]').uncheck();
  await page.locator('#start button').click();check('empty consent blocks submit',attempts===0&&mail.length===0);
  const start={owner:'QA Owner',email,business:'QA Restaurante',industry:'restaurantes',plan:'basic',addons:[],trialConsent:true};
  const stale=await page.evaluate(async p=>{const r=await fetch('/api/auth/signup/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(p)});return r.status;},{...start,termsVersion:'old'});
  check('old document rejected before DB',stale===409&&attempts===0);
  await page.locator('[name=consent]').check();
  await page.evaluate(()=>{const form=document.querySelector('#start');form.requestSubmit();form.requestSubmit();});

  await page.locator('#start').waitFor({state:'hidden'});
  check('real route captured one confirmation message',mail.length===1&&attempts===1&&pending.termsVersion===version);
  check('token not stored in plaintext',!mail[0].text.includes(pending.token));
  const token=mail[0].text.match(/#verify=([A-Za-z0-9_-]{43})/)[1];
  await page.goto(origin+'/registro.html#verify='+token);await page.locator('#confirm').waitFor({state:'visible'});
  check('verification token removed from address bar',!page.url().includes('#verify='));
  await page.locator('[name=password]').fill(password);await page.locator('[name=repeat]').fill('Different-local-password!');
  await page.locator('#confirm button').click();check('different passwords blocked',/no coinciden/.test(await page.locator('#status').innerText())&&!created);
  await page.locator('[name=repeat]').fill(password);await page.locator('#confirm button').click();await page.locator('#confirm').waitFor({state:'hidden'});
  check('confirmation and trial displayed',created&&businessNotice===1&&/15 días/.test(await page.locator('#status').innerText()));
  await page.goto(origin+'/registro.html#verify='+token);await page.locator('[name=password]').fill(password);await page.locator('[name=repeat]').fill(password);await page.locator('#confirm button').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('ya fue utilizado'));
  check('single-use token rejected on replay',businessNotice===1);
  await page.goto(origin+'/suscripcion.html');await page.locator('#loginForm').waitFor({state:'visible'});
  await page.locator('#loginForm [name=email]').fill(email);await page.locator('#loginForm [name=password]').fill(password);await page.locator('#loginForm button').click();
  await page.locator('#proofForm').waitFor({state:'visible'});
  check('first subscription quote displayed',/1\.200\.000/.test(await page.locator('#amount').innerText()));
  // A failed or malformed refresh must never leave old payment instructions visible.
  let failOverview=true;
  await page.route('**/api/subscription',route=>{
   if(route.request().method()==='GET'&&failOverview){failOverview=false;return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'QA temporalmente indisponible'})});}
   return route.continue();
  });
  await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('QA temporalmente'));
  check('failed refresh clears old quote and bank instructions',await page.locator('#quote').isHidden()&&await page.locator('#transfer').isHidden()&&await page.locator('#amount').textContent()===''&&await page.locator('#instructions').textContent()==='');
  await page.locator('#refresh').click();await page.locator('#proofForm').waitFor({state:'visible'});
  check('fresh response restores quoted payment',/1\.200\.000/.test(await page.locator('#amount').innerText()));
  await page.unroute('**/api/subscription');
  let malformed=true;
  await page.route('**/api/subscription',route=>route.request().method()==='GET'&&malformed?(malformed=false,route.fulfill({status:200,contentType:'application/json',body:JSON.stringify({quote:{...quote,amount:0},instructions:'QA invalid quote',requests:[]})})):route.continue());
  await page.locator('#refresh').click();await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('No se pudo verificar la cotización'));
  check('invalid quote never exposes transfer controls',await page.locator('#transfer').isHidden()&&await page.locator('#quote').isHidden());
  await page.locator('#refresh').click();await page.locator('#proofForm').waitFor({state:'visible'});
  await page.unroute('**/api/subscription');

  await page.locator('[name=reference]').fill('QA-ONLY');await page.locator('[name=proof]').setInputFiles({name:'qa-synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.7 synthetic QA receipt')});
  await page.locator('#proofForm button').click();check('explicit payment declaration required',requests.length===0);
  await page.locator('[name=confirmed]').check();
  const submissions=[];
  await page.route('**/api/subscription',route=>{
   if(route.request().method()!=='POST')return route.continue();
   submissions.push(route.request().postDataJSON());
   if(submissions.length===1)return route.abort('failed');
   return route.continue();
  });
  await page.locator('#proofForm button').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('No se pudo confirmar el envío'));
  check('uncertain transfer warns against duplicate payment',requests.length===0&&submissions.length===1&&/No vuelvas a transferir/.test(await page.locator('#status').innerText()));
  await page.locator('[name=reference]').fill('QA-CHANGED');await page.locator('#proofForm button').click();
  await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('Hay un envío sin confirmar'));
  check('changed proof cannot reuse the previous attempt id',submissions.length===1&&requests.length===0);
  await page.locator('[name=reference]').fill('QA-ONLY');
  await page.evaluate(()=>{const f=document.querySelector('#proofForm');f.requestSubmit();f.requestSubmit();});
  await page.locator('#waiting').waitFor({state:'visible'});
  check('retry uses identical id and payload; double submit coalesced',submissions.length===2&&JSON.stringify(submissions[0])===JSON.stringify(submissions[1]));
  await page.unroute('**/api/subscription');

  await page.locator('#waiting').waitFor({state:'visible'});
  check('receipt pending, no payment recorded',requests.length===1&&requests[0].status==='pending'&&payments===0&&notices===1);
  check('transfer form hidden while pending',!(await page.locator('#transfer').isVisible()));
  const id=requests[0].id;
  const approve=await page.request.patch(origin+'/api/admin/subscription-requests',{headers:{'x-qa-admin':'synthetic-only'},data:{id,action:'approve',note:'QA confirmation simulated',confirmed:true}});
  check('explicit mock administrator approval',approve.ok()&&payments===1);
  const replay=await page.request.patch(origin+'/api/admin/subscription-requests',{headers:{'x-qa-admin':'synthetic-only'},data:{id,action:'approve',note:'QA duplicate',confirmed:true}});
  check('approval replay not duplicated',replay.ok()&&payments===1);
  await page.locator('#refresh').click();await page.locator('#history [data-status=approved]').waitFor({state:'visible'});
  check('approval status shown to owner',/Pago aprobado/.test(await page.locator('#history').innerText()));
  await page.locator('#logout').click();await page.locator('#login').waitFor({state:'visible'});
  check('logout clears private requests, quote and bank details',!await page.locator('#dashboard').isVisible()&&(await page.locator('#history').innerText())===''&&await page.locator('#amount').textContent()===''&&await page.locator('#instructions').textContent()===''&&await page.locator('#quote').isHidden());
  await page.goto(origin+'/comercial.html');await page.locator('#cotizar').waitFor({state:'visible'});
  await page.locator('#mode').selectOption('monthly');
  if(await page.locator('#configuration').isChecked())await page.locator('#configuration').uncheck();
  const users=page.locator('#extras label').filter({hasText:'Usuarios y permisos'}).locator('input'),employees=page.locator('#extras label').filter({hasText:'Empleados y pagos'}).locator('input');
  await users.check();check('public quote blocks incompatible selection without silently adding a paid module',await page.locator('#copy').isDisabled()&&!await employees.isChecked()&&/incluí también: Empleados y pagos/.test(await page.locator('#totals').innerText()));
  await employees.check();check('compatible public quote preserves exact amount',await page.locator('#copy').isEnabled()&&/1[.\s]490[.\s]000/.test(await page.locator('#totals').innerText()));
  await employees.uncheck();check('removing prerequisite blocks the estimate again',await page.locator('#copy').isDisabled());
  // Exercise the real copy button against an isolated clipboard; no messages leave loopback.
  await users.uncheck();
  await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.qaCopiedQuote=text;}}}));
  check('WhatsApp stays unavailable without a configured contact',await page.locator('#contact').isDisabled()&&await page.locator('#copy').isEnabled());
  const fmt=n=>'Gs. '+new Intl.NumberFormat('es-PY',{maximumFractionDigits:0}).format(n);
  const copiedQuote=async(mode,extras,configuration,expected)=>{
   await page.locator('#mode').selectOption(mode);
   await users.setChecked(extras);await employees.setChecked(extras);
   await page.locator('#configuration').setChecked(configuration);
   await page.evaluate(()=>{window.qaCopiedQuote='';});
   await page.locator('#copy').click();
   await page.waitForFunction(()=>!!window.qaCopiedQuote);
   const message=await page.evaluate(()=>window.qaCopiedQuote);
   const rows=await page.locator('#totals .total-row').evaluateAll(nodes=>nodes.map(n=>[n.querySelector('span').textContent,n.querySelector('strong').textContent]));
   check('copied '+mode+' '+(extras?'with extras':'without extras')+' uses the exact displayed breakdown',JSON.stringify(rows.map(([,value])=>value))===JSON.stringify(expected.map(fmt))&&rows.every(([label,value])=>message.split('\n').includes(label+': '+value)));
   if(mode==='annual')check('annual copy distinguishes the reference from payment',message.includes('no se cobra hoy')&&message.includes('11 meses del plan + complementos anuales (15% de descuento)'));
   if(mode==='permanent')check('permanent copy identifies recurring extras only',message.includes('Mensualidad de módulos adicionales'));
  };
  await copiedQuote('monthly',false,false,[1200000,0,120000,1200000]);
  await copiedQuote('annual',false,false,[1200000,1122000,1224000,2322000]);
  await copiedQuote('annual',true,true,[1700000,1530000,1632000,3230000]);
  await copiedQuote('permanent',true,false,[5050000,40000,5090000]);
  // Refresh must not expose a stale quote or transfer paid choices to another plan.
  const original=await (await page.request.get(origin+'/api/public/commercial-catalog')).json();
  const revised={...original,plans:[{...original.plans[0],key:'replacement',name:'Plan QA alternativo'}]};
  await page.locator('#prospect').fill('Negocio QA ficticio');
  let releaseRefresh;
  const blockedRefresh=new Promise(resolve=>releaseRefresh=resolve);
  await page.route('**/api/public/commercial-catalog',async route=>{
   await blockedRefresh;
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(revised)});
  });
  await page.locator('#reload').click();
  const hiddenDuringRefresh=await page.locator('#planCards').isHidden()&&await page.locator('#cotizar').isHidden()&&await page.locator('#copy').isDisabled()&&await page.locator('#contact').isDisabled();
  releaseRefresh();
  check('pending catalog refresh hides stale selectable plans and estimate',hiddenDuringRefresh);
  await page.locator('#cotizar').waitFor({state:'visible'});
  check('replacement plan does not inherit paid selections',await page.locator('#plan').inputValue()==='replacement'&&!await users.isChecked()&&!await employees.isChecked()&&!await page.locator('#configuration').isChecked()&&await page.locator('#mode').inputValue()==='monthly');
  check('prospect text is preserved and changed plan is explained',await page.locator('#prospect').inputValue()==='Negocio QA ficticio'&&/licencia anterior ya no está disponible/i.test(await page.locator('#catalogStatus').innerText()));
  await page.unroute('**/api/public/commercial-catalog');
  // Reloading the same plan preserves the prospect's explicit paid selections.
  await page.locator('#reload').click();await page.locator('#cotizar').waitFor({state:'visible'});
  await users.check();await employees.check();await page.locator('#configuration').check();
  await page.locator('#reload').click();await page.locator('#cotizar').waitFor({state:'visible'});
  check('same plan retains explicit extras and configuration',await users.isChecked()&&await employees.isChecked()&&await page.locator('#configuration').isChecked());
  for(const theme of ['light','dark']){
   await page.emulateMedia({colorScheme:theme});
   for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:840});
    check('commercial quote remains responsive '+theme+' '+width,await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
   }
  }
  check('no browser JS errors',errors.length===0);
  console.log(JSON.stringify({approved:assertChecks.length,checks:assertChecks,realEmails:0,realDatabaseCalls:0,realPayments:0},null,2));
 }finally{global.fetch=oldFetch;if(browser)await browser.close();if(server)await new Promise(r=>server.close(r));}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
