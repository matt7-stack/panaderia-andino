const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const survey=require('../lib/satisfaction-surveys'),thermal=require('../lib/thermal-print');
const root=path.join(__dirname,'..'),api=fs.readFileSync(path.join(root,'api','[...path].js'),'utf8'),erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'),html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const sm=fs.readFileSync(path.join(root,'migrations','20261220_satisfaction_surveys.sql'),'utf8'),tm=fs.readFileSync(path.join(root,'migrations','20261220_thermal_printing.sql'),'utf8');
const id='12345678-1234-4234-8234-123456789012',requestId='00000000-0000-4000-8000-123456789012',now=Date.parse('2026-12-20T12:00:00Z'),start='2026-12-20T12:05:00.000Z',end='2026-12-27T12:05:00.000Z';
const sample={businessId:id,requestId,title:' Consulta ',question:'¿Cómo fue?',startsAt:start,endsAt:end};
test('scheduled campaign normalizes title and exact UTC dates',()=>{assert.deepEqual(survey.campaignInput(sample,now),{...sample,title:'Consulta'});});
test('campaign rejects invalid tenant, request ID, reversed/expired period or >90 days',()=>{for(const changes of [{businessId:'other'},{requestId:''},{endsAt:start},{startsAt:'2026-12-19T00:00:00Z'},{endsAt:'2026-12-20T11:59:59Z'},{endsAt:'2027-04-01T00:00:00Z'},{question:' '.repeat(3)},{title:'x'.repeat(101)}])assert.equal(survey.campaignInput({...sample,...changes},now),null);});
test('response accepts integer ratings and bounded comments only',()=>{assert.deepEqual(survey.responseInput({campaignId:id,rating:5,comment:' bien '}),{campaignId:id,rating:5,comment:'bien'});for(const changes of [{rating:'5'},{rating:0},{rating:6},{rating:4.5},{comment:'x'.repeat(501)},{campaignId:'other'}])assert.equal(survey.responseInput({campaignId:id,rating:3,...changes}),null);});
test('survey endpoints authorize administrator, tenant and active window',()=>{const start=api.indexOf("if(path==='/api/admin/satisfaction')"),end=api.indexOf("if(path==='/api/business/thermal-print')",start);const s=api.slice(start,end);for(const term of ["authenticated(req,res,true)","authenticated(req,res,false)","businessId=user.business_id","c.business_id=${businessId}","c.starts_at<=NOW()","c.ends_at>NOW()","a.status='active'","m.commercial_mode='addon'","NOT EXISTS(SELECT 1 FROM app_satisfaction_responses","r.user_id=${user.id}","ON CONFLICT(campaign_id,user_id) DO NOTHING","ON CONFLICT(business_id,request_id) DO NOTHING"]) assert.ok(s.includes(term),term);});
test('survey migrations constrain campaign uniqueness and response isolation',()=>{for(const text of ['UNIQUE(business_id,request_id)','PRIMARY KEY(campaign_id,user_id)','FOREIGN KEY(campaign_id,business_id)','rating BETWEEN 1 AND 5','FORCE ROW LEVEL SECURITY','business_id=app_ctx_business_id() AND user_id=app_ctx_user_id()','GRANT SELECT,INSERT ON public.app_satisfaction_responses'])assert.ok(sm.includes(text),text);assert.doesNotMatch(sm,/GRANT SELECT,INSERT,UPDATE ON public.app_satisfaction_responses/);});
test('client survey uses safe text content and removes answered campaign; admin scope required',()=>{let s=html.slice(html.indexOf("const $=s=>document.querySelector(s),adminRoot=$('#msSatisfactionAdmin')"));assert.match(s,/el\.textContent=text/);assert.match(s,/activeCampaign=null;clientRoot\.replaceChildren/);assert.match(s,/!fresh\(run,s\)\|\|!platform\(\)\)return/);assert.match(s,/scope\(\)===s/);assert.match(s,/noCampaignUntil=Date.now\(\)\+300000/);});
test('thermal widths, margins, labels and templates are bounded',()=>{const def=thermal.defaults('sale');assert.deepEqual(thermal.validate(def),def);for(const x of [{widthMm:47},{widthMm:121},{widthMm:58.5},{marginMm:-1},{marginMm:11},{template:'kitchen'},{template:'bad'},{destination:'x'.repeat(61)},{destination:'a\nb'}]){assert.equal(thermal.validate({...def,...x}),null)}assert.equal(thermal.validate({...def,widthMm:58,template:'compact'}).widthMm,58);assert.equal(thermal.validate({...thermal.defaults('order'),template:'kitchen'}).template,'kitchen');});
test('malformed stored setting falls back to safe default',()=>{assert.deepEqual(thermal.fromRow({width_mm:'4000',margin_mm:3,template:'standard',destination:'Caja'},'sale'),thermal.defaults('sale'));});
test('thermal API restricts setting changes to entitled owner and current operational license',()=>{const s=api.slice(api.indexOf("if(path==='/api/business/thermal-print')"),api.indexOf("if (path === '/api/business/erp')"));for(const text of ["user.role==='admin'","req.method==='PUT'&&!owner","user.license_modules.includes(requiredModule)","user.business_modules.includes(requiredModule)","a.business_id=${businessId}","a.contracted AND a.enabled AND a.status='active'","m.active AND m.implemented","ON CONFLICT(business_id,document_kind)"])assert.ok(s.includes(text),text);assert.match(tm,/u.role='admin'/);assert.match(tm,/FORCE ROW LEVEL SECURITY/);});
function ticketHarness(){
 const fake=(tag)=>({tag,children:[],textContent:'',appendChild(n){this.children.push(n);return n},addEventListener(){}});
 const doc={head:fake('head'),body:fake('body'),createElement:fake,defaultView:{print(){}}};
 const block=erp.slice(erp.indexOf('  function thermalLayout('),erp.indexOf('  function thermalPanel('))+erp.slice(erp.indexOf('  function drawOrderTicket('),erp.indexOf('  async function openOrderTicket('));
 const ctx=vm.createContext({});vm.runInContext(block+';this.draw=drawOrderTicket;this.layout=thermalLayout;',ctx);
 function flatten(node){return [node,...node.children.flatMap(flatten)]}
 return {ctx,doc,flatten,body:()=>flatten(doc.body).map(x=>x.textContent).join('|'),style:()=>flatten(doc.head).map(x=>x.textContent).join('|')};
}
const ticket={businessName:'Negocio',number:'PED-1',date:'hoy',client:'Cliente privado',fulfillment:'Local',state:'Confirmado',items:[{quantity:2,description:'Hamburguesa',total:'Gs. 100'}],total:'Gs. 100',paid:true,method:'Efectivo'};
test('existing order ticket still displays total and no fiscal claim',()=>{const h=ticketHarness();h.ctx.draw(h.doc,ticket);assert.match(h.body(),/Total del pedido/);assert.match(h.body(),/Gs\. 100/);assert.match(h.body(),/No es comprobante fiscal/);assert.match(h.style(),/body\{width:80mm/);});
test('kitchen template hides financial values and customer name, preserves item and destination',()=>{const h=ticketHarness();h.ctx.draw(h.doc,ticket,{...thermal.defaults('order'),widthMm:58,marginMm:3,template:'kitchen',destination:'Cocina'});assert.match(h.body(),/2 × Hamburguesa/);assert.match(h.body(),/Destino: Cocina/);assert.doesNotMatch(h.body(),/Gs\. 100|Efectivo|Cliente privado/);assert.match(h.style(),/body\{width:52mm/);assert.match(h.style(),/@page\{margin:3mm\}/);assert.match(h.style(),/\.print-tools\{display:none!important\}/);assert.equal(h.doc.head.children.find(n=>n.tag==='meta').content,'width=device-width,initial-scale=1,viewport-fit=cover');});
test('sale ticket displays correct label, total, and internal-only footer',()=>{const h=ticketHarness();h.ctx.draw(h.doc,{...ticket,kind:'sale',number:'VTA-1'},thermal.defaults('sale'));assert.match(h.body(),/Total de venta/);assert.match(h.body(),/Nota interna de venta · No es comprobante fiscal/);assert.equal(h.doc.title,'Venta VTA-1');});
test('print configuration fails closed for invalid widths and kitchen sale',()=>{const h=ticketHarness();assert.equal(h.ctx.layout({...thermal.defaults('sale'),widthMm:5000},'sale'),null);assert.equal(h.ctx.layout({...thermal.defaults('sale'),template:'kitchen'},'sale'),null);});

test('devices navigation entitlement is owner-only, tenant-scoped, and requires active addon plus licensed module',async()=>{
 const block=api.slice(api.indexOf("    if(path==='/api/business/pos-devices')"),api.indexOf("    if(path==='/api/business/thermal-print')"));
 const eligible={role:'admin',business_id:id,license_modules:['sales','delivery'],business_modules:['sales','delivery']};
 async function run(user,method='GET',addons=['product_scanner','thermal_printing']){
  let query=0;const ctx=vm.createContext({authenticated:async()=>user,path:'/api/business/pos-devices',req:{method},res:{},send:(_,status,body)=>({status,body}),db:()=>async(parts,...args)=>{query++;assert.ok(parts.join(' ').includes("a.contracted AND a.enabled AND a.status='active'"));assert.ok(parts.join(' ').includes("m.active AND m.implemented AND m.commercial_mode='addon'"));assert.deepEqual(args,[id]);return addons.map(module_key=>({module_key}));}});
  const result=await vm.runInContext('(async()=>{'+block+'})()',ctx);return {status:result.status,body:JSON.parse(JSON.stringify(result.body)),query};
 }
 assert.deepEqual(await run(eligible),{status:200,body:{scanner:true,sale:true,order:true},query:1});
 assert.deepEqual(await run({...eligible,license_modules:['sales']}),{status:200,body:{scanner:true,sale:true,order:false},query:1});
 assert.deepEqual(await run({...eligible,business_modules:['delivery']}),{status:200,body:{scanner:true,sale:false,order:true},query:1});
 assert.deepEqual(await run({...eligible,license_modules:['products'],business_modules:['products']}),{status:200,body:{scanner:true,sale:false,order:false},query:1});
 assert.deepEqual(await run(eligible,'GET',[]),{status:200,body:{scanner:false,sale:false,order:false},query:1});
 for(const user of [{...eligible,role:'employee'},{...eligible,role:'supervisor'},{...eligible,is_platform_admin:true},{...eligible,business_id:null}]){const r=await run(user);assert.equal(r.status,403);assert.equal(r.query,0);}
 const write=await run(eligible,'PUT');assert.equal(write.status,405);assert.equal(write.query,0);
});
test('devices route uses owner entitlement and is positioned directly after home',()=>{
 const shell=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
 assert.match(shell,/\['Principal',\['dashboard','dispositivos','notificaciones'\]\]/);
 assert.match(html,/data-page-link="dashboard"[^\n]+\n\s*<a[^\n]+data-page-link="dispositivos" hidden aria-hidden="true"/);
 assert.match(html,/page==='dispositivos'\)return window\.MattsystemDevices\?\.canAccess\(user\)===true/);
 assert.match(html,/id="page-dispositivos" data-page="dispositivos"/);
 assert.match(erp,/devicesEntitlementScope===erpScope\(\)/);
 assert.match(erp,/v\.scope===erpScope\(\)&&v\.branch===devicesBranch\(\)/);
});
test('sample thermal print explicitly has no operation, payment or fiscal representation',()=>{
 const h=ticketHarness();h.ctx.draw(h.doc,{...ticket,kind:'sale',number:'PRUEBA — SIN VALOR COMERCIAL',state:'Prueba de impresión · No registra una operación',test:true},thermal.defaults('sale'));
 assert.match(h.body(),/PRUEBA — SIN VALOR COMERCIAL/);assert.match(h.body(),/No registra una operación/);assert.doesNotMatch(h.body(),/Cobro registrado|Sin cobro registrado/);assert.match(h.body(),/No es comprobante fiscal/);
});

test('platform complement availability changes only explicit offer state, rejects stale requests and unrelated modules',async()=>{
 const source=api.slice(api.indexOf("    if (path === '/api/admin/module-catalog')"),api.indexOf("    if (path === '/api/admin/commercial-settings')"));
 const input={moduleKey:'product_scanner',active:true,expectedActive:false,confirmed:true};
 async function run(payload,{authorized=true,stale=false,implemented=true,commercialMode='addon'}={}){
  const calls=[];const ctx=vm.createContext({path:'/api/admin/module-catalog',req:{method:'PATCH'},res:{},authenticated:async(req,res,adminOnly)=>{assert.equal(adminOnly,true);return authorized?{id:id}:null;},body:()=>payload,send:(_,status,body)=>({status,body}),db:()=>async(parts,...args)=>{calls.push({sql:parts.join('?'),args});return stale||!implemented||commercialMode!=='addon'?[]:[{module_key:payload.moduleKey,active:payload.active,commercial_mode:'addon',implemented:true}]}});
  const result=await vm.runInContext('(async()=>{'+source+'})()',ctx);return {result,calls};
 }
 const ok=await run(input);assert.equal(ok.result.status,200);assert.equal(ok.calls.length,1);
 const sql=ok.calls[0].sql;assert.match(sql,/UPDATE app_module_catalog SET active=\?/);assert.match(sql,/commercial_mode='addon' AND implemented=TRUE AND active=\?/);assert.match(sql,/commercial.addon_availability_updated/);assert.doesNotMatch(sql,/app_business_addons|app_licenses|monthly_price|setup_price|app_business_config/);
 assert.equal((await run({...input,moduleKey:'thermal_printing',active:false,expectedActive:true})).result.status,200);
 for(const changes of [{confirmed:false},{moduleKey:'matt_ai'},{moduleKey:'__proto__'},{moduleKey:'invalid;key'},{active:'true'},{expectedActive:true},{expectedActive:null}]){const r=await run({...input,...changes});assert.equal(r.result.status,400);assert.equal(r.calls.length,0);}
 for(const moduleKey of ['branches','receivables','satisfaction_surveys','delivery','future_addon'])assert.equal((await run({...input,moduleKey})).result.status,200);
 assert.equal((await run({...input,moduleKey:'sales'},{commercialMode:'core'})).result.status,409);
 assert.equal((await run({...input,moduleKey:'not_ready'},{implemented:false})).result.status,409);
 const stale=await run(input,{stale:true});assert.equal(stale.result.status,409);
 const forbidden=await run(input,{authorized:false});assert.equal(forbidden.result,undefined);assert.equal(forbidden.calls.length,0);
 assert.match(api,/m\.active AS catalog_active,COALESCE\(a\.contracted/);
 assert.match(html,/a\.catalog_active===false\?'disabled'/);
 assert.match(html,/select\.dataset\.catalogActive==='false'/);
 assert.match(fs.readFileSync(path.join(root,'admin-nav.js'),'utf8'),/move\(L\.main,status,\$\('msDeviceAddonAvailability'\),cards,form\)/);
});


test('recommendations cover every supported industry, remain advisory, and work for future complements',()=>{
 const recommendation=require('../addon-recommendations');
 const profiles=['despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','carnicerias_pollerias','fruterias_verdulerias','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'];
 assert.deepEqual(recommendation.industries().sort(),profiles.sort());
 for(const industry of profiles){
  for(const key of recommendation.keys())assert.ok(['recommended','conditional','optional','low'].includes(recommendation.recommendation(industry,key).level));
  assert.equal(recommendation.recommendation(industry,'branches').level,'conditional');
  assert.equal(recommendation.recommendation(industry,'matt_ai').level,'restricted');
  assert.equal(recommendation.recommendation(industry,'unknown_addon').level,'optional');
 }
 assert.equal(recommendation.recommendation('despensas_minimercados','product_scanner').level,'recommended');
 assert.equal(recommendation.recommendation('restaurantes','thermal_printing').level,'recommended');
 assert.equal(recommendation.recommendation('restaurantes','product_scanner').level,'optional');
 assert.equal(recommendation.recommendation('barberias_peluquerias','product_scanner').level,'low');
 assert.equal(recommendation.recommendation('unknown_rubro','product_scanner').level,'optional');
 const data=[{module_key:'branches',checked:true,price:40000},{module_key:'product_scanner',checked:false,price:0},{module_key:'thermal_printing',checked:true,price:20000}];
 const original=JSON.stringify(data),ordered=recommendation.order(data,'restaurantes');
 assert.deepEqual(ordered.map(m=>m.module_key),['thermal_printing','branches','product_scanner']);
 assert.equal(JSON.stringify(data),original);assert.equal(ordered[0],data[2]);
 assert.match(html,/src="\/addon-recommendations.js"/);
 assert.match(html,/MattsystemAddonRecommendations\?\.refresh\(addonHost,industrySelect.value\)/);
 assert.match(html,/MattsystemAddonRecommendations\?\.refresh\(fields.querySelector\('#editBusinessAddons'\)/);
 assert.match(fs.readFileSync(path.join(root,'sw.js'),'utf8'),/addon-recommendations.js/);
});

const brandLogo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+nmZkAAAAASUVORK5CYII=';
test('ticket branding is optional, bounded, safe and backward compatible',()=>{
 const branded={showName:true,name:' Mi negocio ',ruc:'1234567-0',phone:'0981 123 456',email:'ventas@example.invalid',address:'Ciudad del Este',footer:'Gracias',logo:brandLogo};
 assert.deepEqual(thermal.validateBranding(branded),{...branded,name:'Mi negocio'});
 for(const bad of [{showName:'yes'},{name:'x'.repeat(121)},{ruc:7},{footer:'a\nb'},{logo:'https://external.example/logo.png'},{logo:'data:image/svg+xml;base64,PHN2Zz4='},{logo:'data:image/png;base64,SGVsbG8='},{logo:'x'.repeat(131101)},{external:'no'}])assert.equal(thermal.validateBranding(bad),null);
 const old={...thermal.defaults('sale')};delete old.branding;
 assert.deepEqual(thermal.validate(old),old);
 assert.deepEqual(thermal.fromRow({width_mm:58,margin_mm:3,template:'standard',destination:'Caja'},'sale').branding,thermal.defaultBranding());
 assert.equal(thermal.identityDefaults({name:'Negocio\nQA',logo:brandLogo}).name,'Negocio QA');
 assert.equal(thermal.identityDefaults({logo:'https://other/'}).logo,'');
});
test('printed ticket uses custom identity, omits empty fields, includes logo, preserves non-fiscal notice',()=>{
 const h=ticketHarness();h.ctx.draw(h.doc,{...ticket,kind:'sale'},{...thermal.defaults('sale'),branding:{name:'Nombre personalizado',ruc:'1234567-0',address:'Ciudad del Este',phone:'0981 000 000',email:'contacto@example.invalid',logo:brandLogo,footer:'¡Gracias!'}});
 assert.match(h.body(),/Nombre personalizado/);for(const x of ['RUC: 1234567-0','Ciudad del Este','Tel.: 0981 000 000','contacto@example.invalid','¡Gracias!','No es comprobante fiscal'])assert.ok(h.body().includes(x),x);
 assert.equal(h.flatten(h.doc.body).find(n=>n.tag==='img').src,brandLogo);
 const hidden=ticketHarness();hidden.ctx.draw(hidden.doc,ticket,{...thermal.defaults('order'),template:'kitchen',branding:{showName:false,ruc:'123-4'}});
 assert.doesNotMatch(hidden.body(),/Negocio|Cliente privado|Gs\. 100/);assert.match(hidden.body(),/RUC: 123-4/);assert.equal(hidden.flatten(hidden.doc.body).filter(n=>n.tag==='img').length,0);
});
test('ticket identity is owner editable and private by tenant; legacy layout-only writes preserve branding',async()=>{
 const block=api.slice(api.indexOf("    if(path==='/api/business/thermal-print')"),api.indexOf("    if (path === '/api/business/erp')"));
 const base={business_id:id,id:requestId,role:'admin',license_modules:['sales'],business_modules:['sales']},stored={width_mm:80,margin_mm:3,template:'standard',destination:'Caja',branding:{name:'Visible',ruc:'123-4'}};
 async function run(user,method='GET',payload={},addons=['thermal_printing']){
  const calls=[];const ctx=vm.createContext({path:'/api/business/thermal-print',authenticated:async()=>user,req:{method,url:'/api/business/thermal-print?kind=sale',headers:{}},res:{},URL,body:()=>payload,send:(_,status,body)=>({status,body}),require:()=>thermal,db:()=>async(parts,...args)=>{const q=parts.join('?');calls.push({q,args});if(q.startsWith('SELECT a.module_key'))return addons.map(module_key=>({module_key}));if(q.startsWith('SELECT b.name'))return [{name:'Identidad privada',ruc:'999-0'}];return [stored];}});
  const result=await vm.runInContext('(async()=>{'+block+'})()',ctx);return {result,calls};
 }
 const owner=await run(base);assert.equal(owner.result.body.whiteLabel,false);assert.equal(owner.result.body.identityDefaults.name,'Identidad privada');assert.equal(owner.result.body.settings.branding.name,'Visible');assert.equal(owner.calls.length,3);assert.ok(owner.calls.every(c=>c.args.includes(id)));
 const employee={...base,role:'employee',permissions:{'sales.create':true}};
 const read=await run(employee);assert.equal(read.result.status,200);assert.equal(read.result.body.identityDefaults,undefined);assert.equal(read.result.body.settings.branding.name,'Visible');assert.equal(read.calls.length,2);
 const old={...thermal.defaults('sale')};delete old.branding;
 const denied=await run(employee,'PUT',old);assert.equal(denied.result.status,403);assert.equal(denied.calls.length,0);
 const legacy=await run(base,'PUT',old);assert.equal(legacy.result.status,200);assert.match(legacy.calls[1].q,/branding=COALESCE\(\?::jsonb,app_thermal_print_settings.branding\)/);assert.equal(legacy.calls[1].args.filter(x=>x===null).length,2);
 const update=await run(base,'PUT',{...old,branding:{name:'Nuevo',logo:brandLogo}});assert.equal(update.result.status,200);assert.equal(update.calls[1].args.filter(x=>typeof x==='string'&&x.includes('"name":"Nuevo"')).length,2);
 const invalid=await run(base,'PUT',{...old,branding:{logo:'https://example.invalid'}});assert.equal(invalid.result.status,400);assert.equal(invalid.calls.length,0);
 const paid=['thermal_printing','ticket_white_label'];
 assert.equal((await run(base,'GET',{},paid)).result.body.whiteLabel,true);
 assert.equal((await run(employee,'GET',{},paid)).result.body.whiteLabel,true);
 assert.equal((await run({...base,license_is_trial:true},'GET',{},paid)).result.body.whiteLabel,false);
 assert.equal((await run(base,'GET',{},['ticket_white_label'])).result.body.whiteLabel,true);
 assert.equal((await run(base,'GET',{},[])).result.body.whiteLabel,false);
 assert.equal((await run(base,'PUT',{...old,whiteLabel:true})).result.body.whiteLabel,false);
 assert.equal((await run(base,'PUT',{...old,branding:{whiteLabel:true}})).result.status,400);
 assert.match(owner.calls[0].q,/a\.business_id=\?.*a\.contracted AND a\.enabled AND a\.status='active'/s);
 assert.match(owner.calls[0].q,/m\.active AND m\.implemented AND m\.commercial_mode='addon'/);
 assert.match(owner.calls[0].q,/m\.monthly_price>0 OR m\.setup_price>0/);
});

test('MATTSYSTEM signature is the last line by default, not removable through a ticket template, but independent of the fiscal notice',()=>{
 for(const kind of ['sale','order'])for(const whiteLabel of [undefined,false,true,'true']){
  const h=ticketHarness();h.ctx.draw(h.doc,{...ticket,kind},kind==='sale'?{...thermal.defaults(kind),branding:{name:'Negocio',footer:'Gracias',whiteLabel:true}}:null,whiteLabel);
  assert.match(h.body(),/No es comprobante fiscal/);
  if(whiteLabel===true)assert.doesNotMatch(h.body(),/Generado con MATTSYSTEM/);else assert.match(h.flatten(h.doc.body.children.find(n=>n.tag==='main')).map(n=>n.textContent).join('|'),/Generado con MATTSYSTEM$/);
  assert.deepEqual(h.doc.body.children.map(n=>n.tag),['main','div']);
 }
});
test('white-label catalog starts inactive and with no invented price; only platform administrator can contract it',()=>{
 const migration=fs.readFileSync(path.join(root,'migrations','20261226_ticket_white_label.sql'),'utf8');
 assert.match(migration,/'ticket_white_label','Tickets sin marca MATTSYSTEM'.*'addon',0,0,FALSE,TRUE/s);
 assert.doesNotMatch(migration,/INSERT INTO (public\.)?app_business_addons/);
 const handler=fs.readFileSync(path.join(root,'api','admin','business-addons.js'),'utf8');
 assert.match(handler,/authenticated\(req,res,true\)/);assert.match(handler,/input\.contractConfirmed !== true/);assert.match(handler,/module_key<>'ticket_white_label' OR monthly_price>0 OR setup_price>0/);
});

test('release health refuses ready before the ticket and recovery migrations and actual branding schema exist',()=>{
 const r=api.slice(api.indexOf("if (path === '/api/health/ready'"),api.indexOf("if (path === '/api/internal/backup'"));
 for(const migr of ['20261226_preserve_daily_order_numbers_on_restore','20261226_thermal_ticket_branding','20261226_ticket_white_label'])assert.ok(r.includes("'"+migr+"'"));
 assert.match(r,/attname='branding'.*atttypid='jsonb'/);assert.match(r,/app_thermal_branding_valid/);assert.match(r,/module_key='ticket_white_label'/);assert.match(r,/row\.missing_migrations === 0.*row\.ticket_schema === true/);
});

test('compact printed ticket retains date, branch, customer, items, payment and legal disclaimer',()=>{const h=ticketHarness();h.ctx.draw(h.doc,{...ticket,branch:'Casa central',observations:'Sin cebolla'},thermal.defaults('order'));assert.match(h.body(),/hoy · Casa central/);assert.match(h.body(),/Local · Confirmado/);assert.match(h.body(),/Cliente privado/);assert.match(h.body(),/2 × Hamburguesa/);assert.match(h.body(),/Cobro registrado · Efectivo/);assert.match(h.body(),/Sin cebolla/);assert.match(h.body(),/No es comprobante fiscal/);assert.match(h.style(),/li\{padding:2px 0\}/);assert.match(h.style(),/max-height:16mm/);});
