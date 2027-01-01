'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const identity=require('../lib/catalog-identity'),orders=require('../lib/catalog-orders');
const bid='11111111-1111-4111-8111-111111111111',pid='22222222-2222-4222-8222-222222222222';
const req={businessId:bid,requestId:'33333333-3333-4333-8333-333333333333',items:[{productId:pid,quantity:2,expectedPrice:12000}],method:'pickup',paymentPreference:'cash',expectedDeliveryFee:0,recipient:'Ana',phone:'0981123456',date:'',notes:''};
const settings={enabled:true,productIds:[pid],dailyLimit:30,whatsapp:'595981123456',pickup:true,delivery:true,deliveryFee:5000};
test('catalog slugs do not accept arbitrary paths',()=>{assert.equal(identity.catalogPath('en-lo-de-feli'),'/catalogo/en-lo-de-feli');for(const x of ['../admin','x/y','x?foo','a--b','-a','A','a'.repeat(81)])assert.throws(()=>identity.catalogPath(x));});
test('public share metadata encodes untrusted business name',()=>{const template='<title>Catálogo del negocio</title><h1 id="businessName">Cargando…</h1>';const html=identity.renderPage(template,{business:{slug:'feli',name:'"><script>alert(1)</script>',hasLogo:true}},'https://example.com');assert.match(html,/og:image/);assert.match(html,/https:\/\/example\.com\/catalogo\/feli\/logo/);assert.ok(!html.includes('<script>alert(1)'));});
test('logo decoder blocks non-image payload and oversized data',()=>{assert.equal(identity.decodeLogo('data:image/svg+xml;base64,PHN2Zz4='),null);assert.equal(identity.decodeLogo('data:image/png;base64,YWJj'),null);assert.equal(identity.decodeLogo('data:image/png;base64,'+'A'.repeat(1500000)),null);assert.equal(identity.decodeLogo('data:image/png;base64,iVBORw0KGgo=').type,'image/png');});
test('checkout preference is explicit; no trusted payment claim',()=>{assert.deepEqual(orders.normalizeOrder({...req,paid:true}).paymentPreference,'cash');assert.ok(!('paid' in orders.normalizeOrder({...req,paid:true})));assert.equal(orders.normalizeOrder({...req,method:'delivery',address:'Calle 123',paymentPreference:'transfer',expectedDeliveryFee:5000}).address,'Calle 123');assert.throws(()=>orders.normalizeOrder({...req,paymentPreference:'paid'}));assert.throws(()=>orders.normalizeOrder({...req,method:'delivery',address:''}));});
test('owner settings enforce real selection and optional WhatsApp',()=>{assert.deepEqual(orders.normalizeSettings(settings),settings);assert.equal(orders.normalizeSettings({...settings,whatsapp:''}).whatsapp,'');for(const invalid of [{productIds:[]},{productIds:[pid,pid]},{whatsapp:'https://wa.me/1'},{pickup:false,delivery:false},{dailyLimit:201}])assert.throws(()=>orders.normalizeSettings({...settings,...invalid}));});
test('catalog scripts compile and metadata anchor matches actual page',()=>{const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'catalogo.html'),'utf8');const script=html.match(/<script>([\s\S]*?)<\/script>/);assert.ok(script);new vm.Script(script[1]);const rendered=identity.renderPage(html,{business:{name:'En lo de Feli',slug:'en-lo-de-feli',hasLogo:true}},'https://mattsystem.vercel.app');assert.match(rendered,/<title>En lo de Feli \| Catálogo online<\/title>/);assert.match(rendered,/og:image/);new vm.Script(fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'));});

test('catalog response CSP permits only pinned map resources and its hashed inline script',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8'),policy=identity.pageCsp(html);
 const directives=Object.fromEntries(policy.split('; ').map(entry=>{const [name,...values]=entry.split(' ');return [name,values]}));
 const base='https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/';
 assert.deepEqual(directives['script-src'],["'sha256-"+require('node:crypto').createHash('sha256').update(html.match(/<script>([\s\S]*?)<\/script>/)[1]).digest('base64')+"'",base+'leaflet.js']);
 assert.deepEqual(directives['style-src'],["'unsafe-inline'",base+'leaflet.css']);
 assert.deepEqual(directives['img-src'],["'self'",'https://tile.openstreetmap.org',base+'images/']);
 for(const name of ['default-src','base-uri','frame-ancestors'])assert.deepEqual(directives[name],["'none'"]);
 assert.deepEqual(directives['connect-src'],["'self'"]);assert.deepEqual(directives['form-action'],["'self'"]);
 assert.match(html,/leaflet\.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2\/Z9VM\+kNiyxNV1lvTlZBo="/);
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 assert.match(api,/setHeader\('Content-Security-Policy',catalogIdentity.pageCsp\(html\)\)/);
 assert.match(api,/setHeader\('Referrer-Policy','strict-origin'\)/);
});
test('delivery fee is nonnegative, bounded and cannot be added to pickup',()=>{assert.equal(orders.normalizeOrder({...req,method:'delivery',address:'Calle 123',expectedDeliveryFee:5000}).expectedDeliveryFee,5000);assert.throws(()=>orders.normalizeOrder({...req,expectedDeliveryFee:5000}));for(const deliveryFee of [-1,1.2,1000001,'5000'])assert.throws(()=>orders.normalizeSettings({...settings,deliveryFee}));});

const {normalizeProfile}=require('../lib/catalog-profile');
const pro={headline:'Bienvenidos',description:'Catálogo profesional',hours:'Lun a sáb 08:00–19:00',address:'Calle 123',city:'Ciudad del Este',deliveryInfo:'Consultar zonas',instagram:'tienda.qa',color:'#24496b',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención',number:'595982123456'}]};
test('professional profile stores only allowed explicit public fields',()=>{assert.deepEqual(normalizeProfile({...pro,privateToken:'not public'},settings.whatsapp),pro);assert.deepEqual(orders.normalizeSettings({...settings,profile:pro}).profile,pro);});
test('reject duplicate contacts, malicious handles and invalid map positions',()=>{for(const invalid of [{contacts:[{label:'Duplicado',number:settings.whatsapp}]},{contacts:[pro.contacts[0],pro.contacts[0]]},{contacts:Array(5).fill(pro.contacts[0])},{instagram:'https://evil.test/'},{latitude:91},{longitude:null},{color:'red'},{color:'#fff'},{color:'#123456;'},{headline:'invalid\ntext'}])assert.throws(()=>normalizeProfile({...pro,...invalid},settings.whatsapp));assert.throws(()=>normalizeProfile(pro,''));});
test('custom share description escapes HTML and keeps literal replacement characters',()=>{const html='<title>Catálogo del negocio</title><meta name="description" content="Consultá los productos y su disponibilidad.">';const out=identity.renderPage(html,{business:{slug:'tienda',name:'Tienda',description:'$& " <script>'}},'https://example.com');assert.match(out,/og:description/);assert.ok(out.includes('$&amp; &quot; &lt;script&gt;'));assert.ok(!out.includes('<script>'));});

const media=require('../lib/catalog-media');
const image64='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X1Z0AAAAASUVORK5CYII=';
test('catalog image updates allow safe bounded raster files and discard untrusted fields',()=>{const x={key:pid,description:'Producto',promotion:'Oferta',featured:true,imageAction:'replace',image:image64,price:1};assert.equal(media.normalizeMedia(x).image,image64);assert.ok(!('price' in media.normalizeMedia(x)));assert.equal(media.normalizeMedia({...x,key:'cover'}).featured,false);for(const invalid of [{image:'data:image/svg+xml;base64,PHN2Zz4='},{image:'data:image/png;base64,YWJj'},{key:'../admin'},{promotion:'x'.repeat(81)}])assert.throws(()=>media.normalizeMedia({...x,...invalid}));assert.ok(!('image' in media.normalizeMedia({...x,imageAction:'remove'})));});
test('professional catalog cover metadata uses same-origin public asset',()=>{const out=identity.renderPage('<title>Catálogo del negocio</title>',{business:{slug:'tienda',name:'Tienda',hasCover:true,hasLogo:true}},'https://example.com');assert.ok(out.includes('https://example.com/api/catalog/asset?slug=tienda&amp;key=cover'));});

test('production catalog metadata uses the public domain; previews stay isolated',()=>{assert.equal(identity.origin({VERCEL_ENV:'production',VERCEL_PROJECT_PRODUCTION_URL:'mattsystem.vercel.app'}),'https://mattsystem.bbroot.com');assert.equal(identity.origin({VERCEL_ENV:'preview',VERCEL_URL:'preview-example.vercel.app'}),'https://preview-example.vercel.app');const src=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');const line=src.split('\n').find(s=>s.includes('function catalogLink(path)'));assert.ok(line);for(const [origin,expected] of [['https://mattsystem.vercel.app','https://mattsystem.bbroot.com'],['https://mattsystem.bbroot.com','https://mattsystem.bbroot.com'],['https://preview-example.vercel.app','https://preview-example.vercel.app']]){const ctx=vm.createContext({location:{origin}});const link=new vm.Script(line+'\n catalogLink').runInContext(ctx);assert.equal(link('/catalogo/tienda'),expected+'/catalogo/tienda');assert.equal(link('//evil.test'), '');}});

test('public portal links use the new official domain without redirecting previews or sessions',async()=>{
 const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
 const inline=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.startsWith('document.getElementById("copyCommercialPortal")'));
 assert.ok(inline);
 for(const [origin,expected] of [['https://mattsystem.vercel.app','https://mattsystem.bbroot.com'],['https://mattsystem.bbroot.com','https://mattsystem.bbroot.com'],['https://mattsystem-gestion.com','https://mattsystem.bbroot.com'],['https://preview-example.vercel.app','https://preview-example.vercel.app']]){
  let callback,copied;const status={};const ctx=vm.createContext({URL,location:{origin},document:{getElementById:id=>id==='copyCommercialPortal'?{addEventListener:(event,fn)=>{callback=fn;}}:status},navigator:{clipboard:{writeText:async text=>{copied=text;}}}});
  new vm.Script(inline).runInContext(ctx);await callback();assert.equal(copied,expected+'/comercial.html');assert.equal(status.textContent,'Enlace copiado.');
 }
 assert.ok(html.includes('href="https://mattsystem.bbroot.com"'));
 assert.ok(html.includes('destination.origin!==window.location.origin'));
 const api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
 assert.ok(api.includes("const domain='mattsystem.bbroot.com';"));
 assert.ok(api.includes("fetchSite === 'cross-site' || fetchSite === 'same-site'"));
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
 assert.equal(manifest.start_url,'/app.bundle.html');assert.equal(manifest.scope,'/');
});

test('availability photos preserve tenant scope, shared quota, and separate image storage',()=>{
 const root=path.join(__dirname,'..'),sql=fs.readFileSync(path.join(root,'migrations/116_availability_product_photos.sql'),'utf8'),api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8'),app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),catalog=fs.readFileSync(path.join(root,'catalogo.html'),'utf8');
 assert.match(sql,/app_catalog_owner\(bid\) IS NOT TRUE/);
 assert.match(sql,/l\.modules \? 'products'/);
 assert.match(sql,/app_catalog_image_limit\(bid,sys\)/);
 assert.match(sql,/app_catalog_image_valid\(image_value,k\)/);
 assert.match(sql,/app_catalog_legacy_allowed\(bid\) IS NOT TRUE/);
 assert.match(sql,/ON CONFLICT\(business_id,asset_key\) DO UPDATE SET image=EXCLUDED.image,updated_at=now\(\)/);
 assert.match(sql,/app_availability_product_exists\(bid,k\)/);
 assert.match(api,/if\(path==='\/api\/business\/availability-photo'\)/);
 assert.match(api,/hasImage:photoKeys\.has/);
 assert.match(catalog,/'businessId='\+encodeURIComponent\(business\.id\)/);
 assert.match(app,/id="msAvailabilityPhoto" accept="image\/jpeg,image\/png,image\/webp"/);
 assert.match(app,/await flushCloudWrite\(\)/);
 assert.match(app,/msAvailabilityPhotoCurrent\(ctx,revision\)/);
 assert.match(app,/MattsystemCompressCatalogImage\(file,record\.id\)/);
 assert.doesNotMatch(app,/record\.image\s*=|record\.photo\s*=/);
});

test('storefront options preserve explicit section order, legacy profile, map safety and mode constraints',()=>{
 const extra={mapUrl:'https://maps.app.goo.gl/AbC123',sections:['products','location','about'],template:'restaurant',layout:'list',salesMode:'whatsapp',showPrices:false,showStock:false,about:'Nuestra historia',branchesInfo:'Centro',faq:'Consultar horarios'};
 assert.deepEqual(normalizeProfile({...pro,...extra},settings.whatsapp),{...pro,...extra});
 for(const mapUrl of ['http://www.google.com/maps/place/x','https://www.google.com.evil.test/maps','https://www.google.com@evil.test/maps','https://www.google.com/url?q=evil','https://maps.app.goo.gl.evil.test/x','javascript:alert(1)','https://www.google.com/maps\\evil','https://www.google.com/maps\n'])assert.throws(()=>normalizeProfile({...pro,mapUrl},settings.whatsapp));
 for(const x of [{sections:['about']},{sections:['products','products']},{sections:['products','unknown']},{template:'invalid'},{layout:'invalid'},{salesMode:'invalid'},{showPrices:'false'},{faq:'a'.repeat(801)}])assert.throws(()=>normalizeProfile({...pro,...x},settings.whatsapp));
 assert.throws(()=>normalizeProfile({...pro,contacts:[],salesMode:'whatsapp'},''));
 for(const mapUrl of ['https://www.google.com/maps/place/Local','https://maps.google.com/?q=local','https://goo.gl/maps/ABC123','https://www.google.com.py/maps/search/?api=1&query=Local'])assert.equal(normalizeProfile({...pro,mapUrl},settings.whatsapp).mapUrl,mapUrl);
});

const {normalizeSpec,normalizeDraft,quoteMenuSelection}=require('../lib/catalog-menu');
const pizza={sizes:[{id:'mediana',label:'Mediana',price:45000,maxFlavors:2,available:true},{id:'familiar',label:'Familiar',price:80000,maxFlavors:4,available:true}],groups:[
 {id:'sabores',label:'Sabores',kind:'flavors',min:1,max:3,pricing:'max',options:[
  {id:'muzzarella',label:'Muzzarella',extra:0,bySize:{},available:true},{id:'pepperoni',label:'Pepperoni',extra:7000,bySize:{familiar:9000},available:true},{id:'catupiry',label:'Catupiry',extra:10000,bySize:{familiar:12000},available:true}]},
 {id:'borde',label:'Tipo de borde',kind:'options',min:0,max:1,pricing:'sum',options:[{id:'queso',label:'Queso',extra:10000,bySize:{},available:true}]},
 {id:'extras',label:'Adicionales',kind:'options',min:0,max:2,pricing:'sum',options:[{id:'bacon',label:'Bacon',extra:8000,bySize:{},available:true},{id:'aceitunas',label:'Aceitunas',extra:5000,bySize:{},available:true}]}
],allowNotes:true};
test('gastronomic menu drafts are canonical, bounded and mode-specific',()=>{
 assert.deepEqual(normalizeSpec(pizza),pizza);
 assert.deepEqual(normalizeDraft({action:'type',type:'gastronomic'}),{action:'type',type:'gastronomic'});
 assert.deepEqual(normalizeDraft({action:'product',key:pid,spec:pizza}),{action:'product',key:pid,spec:pizza});
 assert.throws(()=>normalizeDraft({action:'type',type:'unknown'}));
 assert.throws(()=>normalizeDraft({action:'product',key:'foreign',spec:pizza}));
 const variants=[
  x=>x.sizes.push(x.sizes[0]),x=>x.sizes[0].price=-1,x=>x.sizes[0].maxFlavors=5,
  x=>x.groups[0].options[0].bySize={unknown:400},x=>x.groups[0].options[0].extra=0.5,
  x=>x.groups[0].min=3,x=>x.groups[1].max=2,x=>x.groups[1].kind='flavors',
  x=>x.groups[0].options[0].label='bad\ntext',x=>x.allowNotes='true',x=>x.groups[0].options.push(x.groups[0].options[0])
 ];
 for(const edit of variants){const x=structuredClone(pizza);edit(x);assert.throws(()=>normalizeSpec(x));}
});
test('variant quotation uses the highest flavor surcharge, actual size price and selected extras',()=>{
 const choice={sizeId:'familiar',choices:{sabores:['muzzarella','pepperoni','catupiry'],borde:['queso'],extras:['bacon','aceitunas']},notes:'Sin cebolla'};
 const quote=quoteMenuSelection(pizza,choice,10000);
 assert.equal(quote.unitPrice,115000);assert.equal(quote.size,'Familiar');assert.equal(quote.notes,'Sin cebolla');
 assert.deepEqual(quote.groups[0].options,['Muzzarella','Pepperoni','Catupiry']);
 assert.throws(()=>quoteMenuSelection(pizza,{...choice,sizeId:'mediana'},45000));
 assert.throws(()=>quoteMenuSelection(pizza,{...choice,choices:{sabores:['pepperoni','pepperoni']}},45000));
 assert.throws(()=>quoteMenuSelection(pizza,{...choice,choices:{sabores:['catupiry'],extraInventado:['gratis']}},45000));
 assert.throws(()=>quoteMenuSelection(pizza,{...choice,choices:{sabores:[]}},45000));
 assert.throws(()=>quoteMenuSelection(pizza,{...choice,expectedPrice:1},45000));
 const unavailable=structuredClone(pizza);unavailable.groups[0].options[1].available=false;
 assert.throws(()=>quoteMenuSelection(unavailable,choice,45000));
 assert.equal(quoteMenuSelection({sizes:[],groups:[],allowNotes:false},{sizeId:null,choices:{},notes:''},25000).unitPrice,25000);
 assert.throws(()=>quoteMenuSelection({sizes:[],groups:[],allowNotes:false},{sizeId:null,choices:{},notes:'sin sal'},25000));
});

test('public intake accepts different configurations of a dish without accepting customer prices',()=>{
 const a={sizeId:'familiar',choices:{sabores:['pepperoni','muzzarella'],extras:[]},notes:'Sin cebolla'};
 const b={sizeId:'mediana',choices:{sabores:['catupiry']},notes:''};
 const items=[{productId:pid,quantity:1,expectedPrice:89000,selection:a},{productId:pid,quantity:2,expectedPrice:55000,selection:b}];
 const result=orders.normalizeOrder({...req,items});
 assert.equal(result.items.length,2);
 assert.deepEqual(result.items.find(x=>x.selection.sizeId==='familiar').selection.choices,{sabores:['muzzarella','pepperoni']});
 assert.deepEqual(orders.normalizeOrder({...req,items:[...items].reverse()}),result);
 for(const selection of [{...a,choices:{sabores:['pepperoni','pepperoni']}},{...a,sizeId:'<script>'},{...a,notes:'a'.repeat(301)},{...a,price:1}])assert.throws(()=>orders.normalizeOrder({...req,items:[{...items[0],selection}]}));
 assert.throws(()=>orders.normalizeOrder({...req,items:[items[0],{...items[0],selection:{...a,choices:{sabores:['muzzarella','pepperoni']}}}]}));
 assert.throws(()=>orders.normalizeOrder({...req,items:[{...items[0],quantity:80},{...items[1],quantity:20}]}));
 assert.deepEqual(orders.normalizeOrder(req).items,req.items);
});
test('published variants stay independent from editable drafts; intake computes snapshots before insertion',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/121_catalog_gastronomic_quote.sql'),'utf8');
 assert.match(sql,/live_type text NOT NULL DEFAULT 'commercial'/);
 assert.match(sql,/published_spec jsonb/);
 assert.match(sql,/app_catalog_menu_quote\(spec,item->'selection',p\.sale_price\)/);
 assert.match(sql,/p\.stock<total_qty/);
 assert.match(sql,/price<>\(item->>'expectedPrice'\)::numeric/);
 assert.match(sql,/'menuSelections',menu_snapshot/);
 assert.match(sql,/REVOKE ALL ON FUNCTION public\.app_catalog_submit_order\(uuid,text,jsonb\) FROM PUBLIC,mattsystem_app/);
});

test('kitchen has an independent permission and a restricted database projection',()=>{
 const root=path.join(__dirname,'..');
 const sql=fs.readFileSync(path.join(root,'migrations/122_catalog_kitchen_board.sql'),'utf8');
 const api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
 const ui=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const employee=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
 assert.match(sql,/app_context_business_id\(\)=bid/);
 assert.match(sql,/app_user_can_view_branch\(bid,branch\)/);
 assert.match(sql,/app_user_can_operate_branch\(bid,branch\)/);
 assert.match(sql,/app_catalog_intake_entitled\(bid,sys\)/);
 assert.match(sql,/live_type='gastronomic'/);
 assert.match(sql,/\{"delivery\.kitchen":true\}/);
 const projection=sql.slice(sql.indexOf("IF op='queue'"),sql.indexOf("ELSIF op='status'")).replace(/--[^\n]*/g,'');
 for(const field of ['recipient_name','phone','address','unit_price','line_total','payment_method','subtotal','total_amount'])assert.ok(!projection.includes(field.replace('_','_')),'Kitchen projection exposes '+field);
 assert.match(sql,/o\.status='confirmed' AND next_status='preparing'/);
 assert.match(sql,/o\.status='preparing' AND next_status='ready'/);
 assert.match(sql,/FOR UPDATE/);
 assert.match(sql,/'duplicate',true/);
 assert.match(api,/url\.searchParams\.get\('kitchen'\)==='1'/);
 assert.match(api,/delivery:\['delivery\.view','delivery\.manage'\]/);
 assert.match(ui,/kitchenOnly\(\)\|\|deliveryKitchenView/);
 assert.match(employee,/'delivery\.kitchen'/);
 const start=ui.indexOf('  function renderKitchenBoard(data){'),end=ui.indexOf('  function renderGastroCashier(data){',start);
 const source=ui.slice(start,end);
 const context=vm.createContext({esc:v=>String(v??'').replace(/</g,'&lt;'),canDeliveryOffice:()=>false,money:v=>'Gs. '+v,allowed:()=>false,gastroSoundButton:()=>''});
 vm.runInContext(source+'\nthis.render=renderKitchenBoard;',context);
 const output=context.render({canOperate:true,orders:[{id:pid,orderNumber:'WEB-QA',status:'confirmed',recipient_name:'SECRET_CLIENT',phone:'SECRET_PHONE',total:123456789,items:[{description:'Pizza <script>',quantity:2,unit_price:123456789}]}]});
 assert.match(output,/Iniciar preparación/);assert.match(output,/Pizza &lt;script>/);assert.ok(!output.includes('SECRET_CLIENT'));assert.ok(!output.includes('SECRET_PHONE'));assert.ok(!output.includes('123456789'));
 assert.ok(!context.render({canOperate:false,orders:[{id:pid,orderNumber:'QA',status:'confirmed',items:[]}]}).includes('data-kitchen-order'));
});

test('gastronomic alerts notify only new orders and ready transitions',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const begin=ui.indexOf('  function gastroPulseOrders('),end=ui.indexOf('  function gastroSoundButton(',begin);
 const context=vm.createContext({});
 vm.runInContext(ui.slice(begin,end)+'\nthis.changes=gastroChanges;this.snapshot=gastroSnapshot;',context);
 const before=context.snapshot({orders:[{id:'a',status:'confirmed'},{id:'b',status:'preparing'}]},false);
 const after=context.snapshot({orders:[{id:'a',status:'confirmed'},{id:'b',status:'ready'},{id:'c',status:'pending'},{id:'d',status:'confirmed'}]},false);
 const plain=v=>JSON.parse(JSON.stringify(v));
 assert.deepEqual(plain(context.changes(null,after,false)),[]);
 assert.deepEqual(plain(context.changes(before,after,false)),[{id:'b',state:'ready'},{id:'c',state:'pending'}]);
 assert.deepEqual(plain(context.changes(before,after,true)),[{id:'d',state:'confirmed'}]);
 assert.deepEqual(plain(context.changes(after,after,true)),[]);
 assert.match(ui,/schedule\(30000\)/);assert.match(ui,/document\.visibilityState==='visible'/);
 assert.match(ui,/navigator\.onLine!==false/);assert.match(ui,/officePulse=1/);
});

test('menu activation is explicit, authorized and keeps saved drafts separate',()=>{
 const lib=require('../lib/catalog-menu');
 assert.deepEqual(lib.normalizeDraft({action:'publish',confirmed:true}),{action:'publish',confirmed:true});
 for(const bad of [{action:'publish'},{action:'publish',confirmed:false},{action:'publish',confirmed:true,type:'gastronomic'}])assert.throws(()=>lib.normalizeDraft(bad));
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/124_catalog_menu_activation.sql'),'utf8');
 assert.match(sql,/app_catalog_owner\(bid\) IS NOT TRUE/);
 assert.match(sql,/app_catalog_intake_entitled\(bid,sys\)/);
 assert.match(sql,/FOR UPDATE/);
 assert.match(sql,/active_orders/);
 assert.match(sql,/cfg\.catalog_product_ids \? d\.product_id::text/);
 assert.match(sql,/published_spec=CASE/);
 assert.match(sql,/live_type=kind/);
 assert.match(sql,/changes->'confirmed' IS DISTINCT FROM 'true'::jsonb/);
});

test('independent catalog is a licensed products workspace and does not grant delivery intake',()=>{
 const root=path.join(__dirname,'..');
 const sql=fs.readFileSync(path.join(root,'migrations/125_catalog_independent_display.sql'),'utf8');
 const app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
 const ui=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 assert.match(app,/data-page-link="catalogo" data-catalog-navigation hidden/);
 assert.match(app,/data-open-catalog data-catalog-navigation hidden/);
 assert.match(app,/page==='catalogo'\)return user\?\.role==='admin'&&user\.businessConfig\?\.catalogEnabled===true&&clientModuleAvailable\(user,'products'\)/);
 assert.match(ui,/function canConfigureCatalog\(\)\{return catalogOwner\(\)&&user\(\)\?\.businessConfig\?\.catalogEnabled===true&&user\(\)\?\.license\?\.valid===true&&canModule\('products'\)/);
 assert.match(sql,/app_availability_media_entitled/);
 assert.match(sql,/app_catalog_owner\(bid\) IS NOT TRUE/);
 assert.match(sql,/changes#>>'\{profile,salesMode\}' NOT IN \('browse','whatsapp'\)/);
 assert.match(sql,/'acceptingOrders',orders_entitled AND/);
 assert.ok(!sql.includes('CREATE OR REPLACE FUNCTION public.app_catalog_submit_order'));
 assert.match(sql,/p\.business_id=bid AND p\.active/);
});

test('custom storefront colors and personal phrases are preserved safely',()=>{for(const color of ['#ffffff','#123abc','#000000',''])assert.equal(normalizeProfile({...pro,color},settings.whatsapp).color,color);assert.equal(normalizeProfile({...pro,color:'#ABCDEF'},settings.whatsapp).color,'#abcdef');const headline='Tu estilo, tus reglas',description='Gracias por elegirnos';const p=normalizeProfile({...pro,headline,description},settings.whatsapp);assert.equal(p.headline,headline);assert.equal(p.description,description);});

test('independent catalog permission guards storefront without rewriting licenses or catalog content',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/137_catalog_permission.sql'),'utf8');
 const fn=name=>{const body=sql.match(new RegExp('CREATE OR REPLACE FUNCTION public\\.'+name+'\\([^]*?\\$f\\$;'));assert.ok(body,name);return body[0];};
 const admin=fn('app_catalog_permission_admin');
 assert.match(admin,/app_context_is_valid\(\).*app_context_is_platform_admin\(\)/);
 assert.match(admin,/FOR UPDATE/);
 assert.match(admin,/ON CONFLICT\(business_id\) DO UPDATE SET enabled=EXCLUDED.enabled/);
 assert.match(sql,/REVOKE ALL ON public\.app_catalog_permissions FROM PUBLIC,mattsystem_app/);
 assert.match(fn('app_catalog_permission_enabled'),/coalesce\(\(SELECT p.enabled[^]*?,true\)/);
 for(const name of ['app_catalog_display_published','app_catalog_named_settings','app_catalog_media_owner','app_catalog_menu_draft_owner','app_catalog_promotions_owner','app_catalog_legacy_allowed','app_catalog_submit_order'])assert.match(fn(name),/app_catalog_permission_enabled\(/,name);
 assert.match(fn('app_catalog_public_profile'),/app_catalog_display_published\(cfg,sys\)/);
 assert.doesNotMatch(admin,/\b(?:DELETE FROM|UPDATE public\.app_licenses|UPDATE public\.app_business_config)\b/i);
 assert.match(fn('app_catalog_profile_valid'),/\[0-9A-Fa-f\]\{6\}/);
 assert.match(fn('app_catalog_public_profile'),/\[0-9A-Fa-f\]\{6\}/);
});

test('license editor exposes a separate permission save without changing commercial terms',()=>{const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');assert.match(app,/id="editLicenseCatalogEnabled"/);assert.match(app,/id="saveCatalogPermission"/);assert.match(app,/JSON\.stringify\(\{businessId:business\.id,enabled\}\)/);});

test('owner can retain editable private delivery bands without changing fixed checkout',()=>{
 const policy={mode:'distance',bands:[{maxMeters:1250,fee:5000},{maxMeters:3100,fee:8000}],outside:'manual',minimumSubtotal:30000,freeFrom:100000};
 const normalized=orders.normalizeSettings({...settings,profile:{...pro,deliveryTariffDraft:policy}});
 assert.deepEqual(normalized.profile.deliveryTariffDraft,policy);
 assert.equal(normalized.deliveryFee,settings.deliveryFee);
 assert.equal(Object.hasOwn(orders.normalizeSettings({...settings,profile:pro}).profile,'deliveryTariffDraft'),false);
 for(const deliveryTariffDraft of [
  {mode:'distance',bands:[]},{mode:'distance',bands:[{maxMeters:1000,fee:-1}]},
  {mode:'distance',bands:[{maxMeters:1000,fee:5},{maxMeters:1000,fee:8}]},
  {mode:'distance',bands:[{maxMeters:1000,fee:'5000'}]},
  {mode:'manual',bands:[]},{mode:'fixed',minimumSubtotal:4000,freeFrom:1000},
  {mode:'distance',bands:Array.from({length:21},(_,i)=>({maxMeters:i+1,fee:0}))},
  {mode:'manual',active:true},{mode:'fixed',outside:'unexpected'},null
 ])assert.throws(()=>orders.normalizeSettings({...settings,profile:{...pro,deliveryTariffDraft}}));
});

test('automatic delivery uses custom GPS bands, pickup, minimum and free delivery',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8');
 const a=html.indexOf(' function publicDeliveryQuote('),b=html.indexOf(' function needsDeliveryGps(',a);assert(a>=0&&b>a);
 const quote=new Function(html.slice(a,b)+';return publicDeliveryQuote;')();
 const store={delivery:true,deliveryFee:5000,deliveryOrigin:{latitude:0,longitude:0},deliveryTariff:{mode:'distance',bands:[{maxMeters:1000,fee:5000},{maxMeters:3000,fee:8000}],minimumSubtotal:10000,freeFrom:100000,outside:'manual'}};
 const gps={latitude:0,longitude:0.01};
 assert.equal(quote(store,'delivery',gps,60000).total,68000);
 assert.equal(quote(store,'delivery',gps,100000).fee,0);
 assert.equal(quote(store,'pickup',null,60000).total,60000);
 assert.equal(quote(store,'delivery',null,60000).state,'location_required');
 assert.equal(quote(store,'delivery',{latitude:0,longitude:1},60000).state,'manual');
 assert.equal(quote(store,'delivery',gps,9000).state,'below_minimum');
 assert.equal(quote({delivery:true,deliveryFee:5000},'delivery',null,60000).total,65000);
 assert.equal(quote(store,'delivery',{latitude:0,longitude:0},60000).fee,5000);
 assert.equal(quote({...store,delivery:false},'delivery',gps,60000).state,'unavailable');
});
test('activation requires explicit policy and public location',()=>{
 const policy={mode:'distance',bands:[{maxMeters:1500,fee:7000}]};
 assert.equal(normalizeProfile({...pro,deliveryTariffDraft:policy,deliveryTariffActive:true},settings.whatsapp).deliveryTariffActive,true);
 assert.throws(()=>normalizeProfile({...pro,deliveryTariffDraft:policy,deliveryTariffActive:true,latitude:null,longitude:null},settings.whatsapp));
 assert.throws(()=>normalizeProfile({...pro,deliveryTariffDraft:policy,deliveryTariffActive:true,sections:['products']},settings.whatsapp));
 assert.throws(()=>normalizeProfile({...pro,deliveryTariffDraft:{mode:'manual'},deliveryTariffActive:true},settings.whatsapp));
});

test('quick pizza form builds valid four sizes, bounded flavors and priced border',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=source.indexOf('  function quickPizzaSizes('),end=source.indexOf('  function catalogQuickProductPane(',start);
 assert.ok(start>=0&&end>start);
 let n=0;const make=vm.runInNewContext(source.slice(start,end)+'\nbuildQuickPizzaSpec',{menuNewId:()=>('quick'+(++n)),pizzaBorderGroupId:'ms-pizza-border-paid-v2'});
 const {normalizeSpec,quoteMenuSelection}=require('../lib/catalog-menu');
 const spec=normalizeSpec(JSON.parse(JSON.stringify(make(['25000','40000','55000','80000'],'Mozzarella\nPepperoni'))));
 assert.deepEqual(spec.sizes.map(s=>s.price),[25000,40000,55000,80000]);
 assert.deepEqual(spec.sizes.map(s=>s.maxFlavors),[1,2,2,2]);
 assert.equal(spec.groups[0].options.find(o=>o.id==='with-border').extra,0);
 assert.equal(spec.groups[0].options.find(o=>o.id==='without-border').extra,0);
 assert.ok(Object.values(spec.groups[0].options.find(o=>o.id==='with-border').bySize).every(v=>v===0));
 const size=spec.sizes[2],flavors=spec.groups[1];
 assert.equal(quoteMenuSelection(spec,{sizeId:size.id,choices:{[spec.groups[0].id]:['with-border'],[flavors.id]:flavors.options.map(o=>o.id)},notes:''},25000).unitPrice,55000);
 for(const bad of ['', 'Mozzarella\nmozzarella',Array(21).fill(0).map((_,i)=>'s'+i).join('\n')])assert.throws(()=>make(['1','2','3','4'],bad));
 assert.equal(make(['','2','',''],'Mozzarella').sizes.length,1);
 assert.throws(()=>make(['','','',''],'Mozzarella'));
 assert.throws(()=>make(['','0','',''],'Mozzarella'));
 const custom=normalizeSpec(JSON.parse(JSON.stringify(make(['25000','40000','55000','80000'],'Mozzarella\nPepperoni',['5000','6000','7000','8000']))));
 assert.deepEqual(custom.sizes.map(s=>custom.groups[0].options[0].bySize[s.id]),[5000,6000,7000,8000]);
 const restricted=normalizeSpec(JSON.parse(JSON.stringify(make(['25000','40000','55000','80000'],'Mozzarella\nPepperoni',['0','0','0','0'],null,['2','1','2','1']))));
 assert.deepEqual(restricted.sizes.map(s=>s.maxFlavors),[2,1,2,1]);
 const group=restricted.groups[1],selection={sizeId:restricted.sizes[1].id,choices:{[restricted.groups[0].id]:['with-border'],[group.id]:group.options.map(o=>o.id)},notes:''};
 assert.throws(()=>quoteMenuSelection(restricted,selection,25000));
 selection.choices[group.id]=[group.options[0].id];
 assert.equal(quoteMenuSelection(restricted,selection,25000).unitPrice,40000);
 assert.throws(()=>make(['1','2','3','4'],'Mozzarella',undefined,null,['1','3','2','1']));
 assert.doesNotThrow(()=>make(['25000','40000','55000','80000'],'Mozzarella',['0','4999','5000','5000']));
 assert.throws(()=>make(['25000','40000','55000','80000'],'Mozzarella',['0','-1','5000','5000']));
});
test('quick pizza reopens optional extras without losing sizes, flavors or border; protects advanced extras',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=source.indexOf('  function quickPizzaSizes('),end=source.indexOf('  function catalogQuickProductPane(',start);
 let n=0;const {buildQuickPizzaSpec,quickPizzaDraftFields,quickExtrasSpec}=vm.runInNewContext(source.slice(start,end)+'\n({buildQuickPizzaSpec,quickPizzaDraftFields,quickExtrasSpec})',{menuNewId:()=>('q'+(++n)),pizzaBorderGroupId:'ms-pizza-border-paid-v2'});
 const {normalizeSpec,quoteMenuSelection}=require('../lib/catalog-menu');
 const base=buildQuickPizzaSpec(['25000','','55000',''],'Mozzarella\nPepperoni',['0','0','7000','0']);
 const extras=[{id:'extra-queso',label:'Queso extra',extra:5000,bySize:{},available:true}];
 const spec=normalizeSpec(quickExtrasSpec(base,extras)),fields=quickPizzaDraftFields(spec);
 assert.ok(fields);assert.equal(fields.extras[0].id,'extra-queso');assert.equal(fields.extras[0].extra,5000);
 const reopened=normalizeSpec(quickExtrasSpec(buildQuickPizzaSpec(fields.prices,fields.flavors,fields.borders,spec,fields.modes),[{...fields.extras[0],extra:6000}]));
 assert.deepEqual(reopened.sizes,spec.sizes);
 assert.deepEqual(reopened.groups.slice(0,2),spec.groups.slice(0,2));
 const choices={[spec.groups[0].id]:['with-border'],[spec.groups[1].id]:spec.groups[1].options.map(o=>o.id)};
 assert.equal(quoteMenuSelection(reopened,{sizeId:spec.sizes[1].id,choices,notes:''},25000).unitPrice,62000);
 assert.equal(quoteMenuSelection(reopened,{sizeId:spec.sizes[1].id,choices:{...choices,'ms-product-extras-v1':['extra-queso']},notes:''},25000).unitPrice,68000);
 assert.deepEqual(normalizeSpec(quickExtrasSpec(reopened,[])).groups,spec.groups.slice(0,2));
 const advanced=structuredClone(spec);advanced.groups[2].options[0].bySize[spec.sizes[1].id]=7500;
 assert.equal(quickPizzaDraftFields(advanced),null);
});
test('single pizza publication preserves unrelated drafts and active orders',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/169_catalog_publish_single_pizza.sql'),'utf8');
 assert.match(sql,/app_catalog_owner\(bid\)/);
 assert.match(sql,/FOR UPDATE/);
 assert.match(sql,/app_catalog_config_drafts/);
 assert.match(sql,/o\.status IN \('pending','confirmed','preparing','ready','out_for_delivery'\)/);
 assert.match(sql,/UPDATE public\.app_catalog_menu_drafts SET published_spec=spec,updated_at=now\(\) WHERE business_id=bid AND product_id=k/);
 assert.doesNotMatch(sql,/jsonb_build_object\('action','publish'/);
 assert.match(sql,/EXCEPTION WHEN SQLSTATE 'PMS01'/);
});
test('quick publication protects tenant, pending drafts and atomic pizza activation',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/161_catalog_quick_publish.sql'),'utf8');
 assert.match(sql,/app_catalog_owner\(bid\)/);
 assert.match(sql,/business_id=bid AND p.id=k AND p.active/);
 assert.match(sql,/FOR UPDATE/);
 assert.match(sql,/app_catalog_config_drafts/);
 assert.match(sql,/d.product_id<>k AND d.spec IS DISTINCT FROM d.published_spec/);
 assert.match(sql,/EXCEPTION WHEN SQLSTATE 'PMS01'/);
 assert.match(sql,/REVOKE ALL ON FUNCTION/);
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 assert.match(api,/input.confirmed!==true/);
 assert.match(api,/catalogMenu.normalizeSpec\(input.spec\)/);
});

test('quick publish allows first publication but does not silently reopen a paused store',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/161_catalog_quick_publish.sql'),'utf8');
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 assert.match(sql,/cfg\.catalog_slug IS NULL AND jsonb_array_length\(coalesce\(cfg\.catalog_product_ids/);
 assert.match(sql,/catalog_mode/);
 assert.match(ui,/Se activará la tienda con sus ajustes actuales/);
});

test('kitchen is independent of the public menu while retaining the existing entitlement and scoped projection',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/162_kitchen_independent_menu.sql'),'utf8');
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 assert.match(sql,/SELECT public\.app_catalog_gastronomy_allowed\(bid\) INTO enabled/);
 assert.doesNotMatch(sql,/live_type='gastronomic'/);
 for(const guard of ['app_context_is_valid()','app_context_business_id()=bid','app_user_can_view_branch(bid,branch)','app_user_can_operate_branch(bid,branch)','app_catalog_intake_entitled(bid,sys)',"i.preparation_area IS NULL OR i.preparation_area='kitchen'"])assert.ok(sql.includes(guard));
 assert.match(app,/data-page-link="cocina" hidden/);
 assert.match(app,/if\(page==='cocina'\)return clientModuleAvailable\(user,'delivery'\)/);
 assert.match(ui,/directKitchenPage=event.detail\?\.page==='cocina'/);
 assert.match(ui,/deliveryKitchenView=directKitchenPage/);
 assert.match(ui,/if\(module==='delivery'&&\(kitchenOnly\(\)\|\|deliveryKitchenView\)\)/);
 assert.match(ui,/call\('\/api\/business\/catalog-preparation',\{enabled:true,products:\[\{id:key,area\}\]\}\)/);
 assert.match(ui,/drink:'bar',coffee:'bar'/);
 assert.match(ui,/Opcionales: categoría, descripción y foto/);
});

test('cashier shows the complete order and independent dispatch without changing other industries',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const app=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const start=ui.indexOf('  const orderPaymentBusy=new Set();'),end=ui.indexOf('  function renderDeliveryDispatch(',start);
 const render=vm.runInNewContext(ui.slice(start,end)+ui.slice(ui.indexOf('  function orderTicketButton('),ui.indexOf('  function orderTicketData('))+'\nrenderGastroCashier',{
   gastroBusiness:()=>true,canDeliveryOffice:()=>true,canModule:()=>true,erpScope:()=> 'qa',activeBranchId:'qa',allowed:()=>true,user:()=>({role:'admin'}),esc:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;'),money:v=>'Gs. '+v,localFulfillment:a=>a==='Retiro en el local',fulfillmentLabel:a=>a==='Retiro en el local'?'Retiro':'Delivery',gastroSoundButton:()=>''
 });
 const base={id:'order',order_number:'#00002',recipient_name:'Cliente <test>',phone:'0981000000',address:'Dirección',status:'pending',subtotal:115000,delivery_fee:10000,total:125000,catalog_order:true,catalog_payment_preference:'cash',requires_kitchen:true,delivery_latitude:-25.5,delivery_longitude:-54.6,items:[{description:'Pizza grande',quantity:1,line_total:115000,preparation_area:'kitchen'},{description:'Gaseosa',quantity:2,line_total:0,preparation_area:'bar'}]};
 const show=order=>render({kitchen:{enabled:true,canView:true},orders:[order]});
 assert.match(show(base),/Confirmar y enviar a cocina/);
 assert.match(show(base),/data-print-order="order"/);assert.match(show({...base,gastro_account_id:'qa-account'}),/data-gastro-detail="qa-account"/);
 for(const label of ['Pizza grande','Gs. 125000','Gs. 10000','Ver teléfono del cliente','Ver ubicación del cliente','Rechazar pedido','Cliente &lt;test>'])assert.ok(show(base).includes(label));
 assert.doesNotMatch(show(base),/data-catalog-collect=/);
 assert.match(show({...base,status:'preparing'}),/Bebidas a cargo de caja/);
 assert.match(show({...base,status:'ready'}),/Registrar cobro en efectivo/);
 const transfer={...base,status:'ready',cashier_payment_choice:'Transferencia'};
 assert.match(show(transfer),/<option[^>]*selected[^>]*>Transferencia/);
 for(const method of ['Tarjeta','QR']){
  const unsupported=show({...base,status:'ready',payment_method:method,catalog_payment_preference:undefined});
  assert.match(unsupported,new RegExp(method+' \\(integración pendiente\\)'));
  assert.match(unsupported,/Este medio no está integrado/);
  assert.match(unsupported,/data-catalog-collect=[^>]*disabled/);
  assert.doesNotMatch(unsupported,/Registrar cobro en efectivo/);
 }
 const undefinedMethod=show({...base,status:'ready',catalog_payment_preference:undefined});
 assert.ok(undefinedMethod.includes('<option value="" disabled selected>A definir</option>'));
 assert.match(undefinedMethod,/Este medio no está integrado/);
 assert.match(undefinedMethod,/data-catalog-collect=[^>]*disabled/);
 assert.match(show(transfer),/Registrar cobro por transferencia/);
 assert.match(show(transfer),/Comprobantes \/ Adjuntar/);
 assert.match(show({...transfer,catalog_paid:true,payment_method:'Transferencia'}),/Comprobantes \/ Adjuntar/);
 assert.doesNotMatch(show({...transfer,catalog_paid:true,payment_method:'Transferencia'}),/data-catalog-collect=/);
 assert.match(show({...base,status:'ready'}),/Enviar a reparto/);
 assert.doesNotMatch(show({...base,status:'ready',catalog_paid:true}),/data-catalog-collect=/);
 assert.match(show({...base,status:'ready',address:'Retiro en el local'}),/Marcar entregado/);
 const manual={...base,catalog_order:false,cashier_collectable:true,status:'ready',cashier_payment_choice:'Transferencia',address:'Consumo en el local'};
 assert.match(show(manual),/Pedido del local/);
 assert.match(show(manual),/<option[^>]*selected[^>]*>Transferencia/);
 assert.match(show(manual),/Registrar cobro por transferencia/);
 assert.match(show(manual),/Comprobantes \/ Adjuntar/);
 assert.doesNotMatch(show({...manual,cashier_collectable:false}),/data-catalog-collect=/);
 assert.doesNotMatch(show({...manual,cashier_collectable:false}),/data-order-proof=/);
 assert.match(app,/data-page-link="repartos" hidden/);
 assert.match(app,/if\(page==='pedidos'&&p.template==='restaurant'\)return 'Caja de pedidos'/);
 assert.match(app,/if\(page==='repartos'\)return clientModuleAvailable/);
 assert.match(ui,/directDispatchPage=event.detail\?\.page==='repartos'/);
 const pulse=api.slice(api.indexOf("url.searchParams.get('officePulse')"),api.indexOf("if (req.method === 'GET')",api.indexOf("url.searchParams.get('officePulse')")));
 for(const field of ['o.phone','o.subtotal','o.delivery_fee','catalog_paid','catalog_order','preparation_area','o.delivery_latitude','o.branch_id'])assert.ok(pulse.includes(field));
});

test('quick local ordering uses explicit products, quantities and the existing validated delivery form',()=>{
 const root=path.join(__dirname,'..'),ui=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'),app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
 const start=ui.indexOf('  function renderQuickOrder(data)'),end=ui.indexOf('  function filterQuickOrder(',start);
 const helpers=ui.slice(ui.indexOf('  function posHasOptions('),ui.indexOf('  function posSelectionQuote('));
 const render=vm.runInNewContext(helpers+'\n'+ui.slice(ui.indexOf('  function scannerPreferenceKey('),ui.indexOf("  document.addEventListener('toggle',event=>{"))+'\n'+ui.slice(ui.indexOf('  function orderScannerAllowed('),ui.indexOf('  function orderScannerCurrent('))+'\n'+ui.slice(start,end)+'\nrenderQuickOrder',{activeBranchId:'branch',user:()=>({role:'admin'}),newIdempotencyKey:()=> 'request-key',allowed:()=>true,esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;'),money:v=>'Gs. '+v});
 const data={deliveryEnabled:true,posMenuReady:true,posMenuDetails:[{id:'a',menuSpec:null},{id:'b',menuSpec:null}],products:[{id:'a',name:'Pizza',category:'Pizzas',sale_price:50000,stock_mode:'unlimited'},{id:'b',name:'Sin stock',sale_price:5000,stock_mode:'tracked',stock:0}]};
 const html=render(data);
 for(const label of ['<strong>Nuevo pedido</strong>','En el local','Retiro','Delivery','Pizza','Gs. 50000','data-pos-cart','data-pos-total','data-pos-submit disabled','name="fulfillment" value="local"'])assert.ok(html.includes(label),label);
 assert.match(html,/data-pos-product="b"[^>]*disabled/);
 assert.doesNotMatch(html,/msOrderScanCode/);assert.match(render({...data,scannerEnabled:true}),/id="msOrderScanCode"/);
 assert.doesNotMatch(render({...data,deliveryEnabled:false}),/data-pos-mode="delivery"/);
 assert.doesNotMatch(render({...data,posMenuReady:false}),/data-pos-submit/,'Unverified menus must not allow order registration.');
 const variants=render({...data,posMenuDetails:[{id:'a',menuSpec:{sizes:[{id:'grande',price:60000,available:true}]}}]});
 assert.match(variants,/Desde Gs\. 60000/);assert.match(variants,/Elegir opciones/);
 const unavailable=render({...data,posMenuDetails:[{id:'a',menuSpec:{sizes:[{id:'grande',price:60000,available:false}]}}]});
 assert.match(unavailable,/data-pos-product="a"[^>]*disabled/);
 assert.match(ui,/form\.querySelectorAll\('\.erp-delivery-item'\)/);
 assert.match(ui,/Pedidos de hoy/);assert.match(ui,/Pedidos históricos/);
 assert.match(app,/data-page-link="carta"/);
 assert.match(api,/url\.searchParams\.get\('carta'\)==='1'/);
 assert.match(ui,/form\.requestSubmit\(submit\)/);
});

test('private customer carta contains only the brand and product presentation, independent of publishing',()=>{
 const root=path.join(__dirname,'..'),ui=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'),app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
 const start=ui.indexOf('  function safeCartaImage('),end=ui.indexOf('  function closeCartaPresentation(',start);
 const render=vm.runInNewContext(ui.slice(start,end)+'\ncartaPresentationHTML',{esc:v=>String(v??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),money:v=>'Gs. '+v,allowed:()=>false,activeBranchId:'main'});
 const html=render({brand:{name:'La Pizzería <QA>',logo:'data:image/png;base64,iVBORw0KGgo='},products:[{id:'p',name:'Pizza',category:'Pizzas',sale_price:45000,stock_mode:'unlimited'}],details:[{id:'p',description:'Masa casera',hasImage:true,menuSpec:{sizes:[{label:'Grande',price:60000,available:true}],groups:[{kind:'flavors',label:'Sabores',options:[{label:'Mozzarella',available:true}]}]}}]});
 for(const s of ['La Pizzería &lt;QA>','data:image/png;base64,','Pizza','Masa casera','Grande','Gs. 60000','Mozzarella','data-carta-asset'])assert.ok(html.includes(s),s);
 for(const s of ['data-carta-publish','data-catalog','Caja de pedidos','Repartos','data-erp-form'])assert.ok(!html.includes(s),s);
 assert.match(ui,/dialog\.showModal\(\)/);assert.match(ui,/data-carta-open/);assert.match(app,/#msCartaCustomerDialog::backdrop/);
 const sql=fs.readFileSync(path.join(root,'migrations/164_private_carta_presentation.sql'),'utf8');
 for(const s of ['app_context_is_valid()','app_context_business_id()=bid','app_user_can_view_branch(bid,branch)','m.business_id=bid','REVOKE ALL'])assert.ok(sql.includes(s),s);
 assert.doesNotMatch(sql,/catalog_slug|catalog_orders_enabled|live_type/);
});


test('owner can classify preparation areas directly in order cashier without public catalog',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=ui.indexOf('  function preparationCashierAccess()'),end=ui.indexOf('  function renderPreparationProducts(',start);
 const env={menuDraftAccess:()=>env.owner,user:()=>({license:{valid:env.valid}}),canModule:()=>env.products,canConfigureCatalog:()=>env.catalog,catalogPageActive:()=>env.catalogActive,$:()=>({classList:{contains:()=>env.active}}),owner:true,valid:true,products:true,catalog:false,catalogActive:false,active:true,directOrdersPage:true,directKitchenPage:false,directDispatchPage:false,currentModule:'delivery'};
 const api=vm.runInNewContext(ui.slice(start,end)+'\n({access:preparationPanelAccess,render:renderPreparationSettings})',env);
 const panel={dataset:{preparationPanel:'cashier'},closest:()=>({})};
 assert.equal(api.access(panel),true);
 assert.match(api.render({available:true},'cashier'),/data-preparation-panel="cashier"/);
 assert.match(ui,/renderPreparationSettings\(\{available:data\.kitchen\?\.enabled===true\},'cashier'\)/);
 for(const key of ['owner','valid','products','active','directOrdersPage']){
  env[key]=false;assert.equal(api.access(panel),false,key);env[key]=true;
 }
 env.owner=false;assert.equal(api.render({available:true},'cashier'),'');env.owner=true;
 env.directKitchenPage=true;assert.equal(api.access(panel),false);env.directKitchenPage=false;
 env.directDispatchPage=true;assert.equal(api.access(panel),false);env.directDispatchPage=false;
 env.currentModule='inventory';assert.equal(api.access(panel),false);env.currentModule='delivery';
 const catalog={dataset:{preparationPanel:'catalog'}};
 assert.equal(api.access(catalog),false);
 env.catalog=true;env.catalogActive=true;assert.equal(api.access(catalog),true);
 assert.match(ui,/if\(!preparationPanelAccess\(panel\)\|\|panel\.msPreparationBusy\)return/);
 assert.match(ui,/if\(scope!==erpScope\(\)\|\|!panel\.isConnected\|\|!preparationPanelAccess\(panel\)\)return/);
});

test('cashier history is compact and exposes operational actions only after expansion',()=>{
 const root=path.join(__dirname,'..'),ui=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const start=ui.indexOf('  function orderTicketButton('),end=ui.indexOf('  function renderDelivery(',start);
 const render=vm.runInNewContext(ui.slice(ui.indexOf('  function orderNeedsAttention('),ui.indexOf('  function renderGastroCashier('))+ui.slice(start,end)+'\nrenderCompactOrderHistory',{document:{addEventListener(){}},window:{addEventListener(){}},esc:v=>String(v??'').replace(/</g,'&lt;'),money:v=>'Gs. '+v,orderCanBeCollected:()=>true,fulfillmentLabel:()=> 'Local',localFulfillment:()=>true,orderPaymentControls:(o,can)=>can&&!o.catalog_paid?'<button data-catalog-collect>Registrar cobro</button>':''});
 const item={id:'qa',daily_order_number:'PED-0001',recipient_name:'QA',created_at:'2026-12-15T22:00:00Z',status:'confirmed',total:18000,items:[{quantity:1,description:'Hamburguesa <QA>',unit_price:18000}]};
 const active=render([item],true,{confirmed:'Confirmado'},()=>'<option>Confirmado</option>');
 assert.match(active,/ms-order-history-row/);assert.match(active,/Más de 24 h · Revisar/);assert.match(active,/ms-history-total">Gs. 18000/);assert.match(active,/Hamburguesa &lt;QA>/);assert.match(active,/data-delivery-update/);assert.match(active,/data-catalog-collect/);assert.doesNotMatch(active,/<table|<details[^>]* open/);
 const paid=render([{...item,status:'delivered',catalog_paid:true}],true,{delivered:'Entregado'},()=> '');
 assert.doesNotMatch(paid,/data-delivery-update|data-catalog-collect|Más de 24 h · Revisar/);
 const readOnly=render([item],false,{confirmed:'Confirmado'},()=> '');
 assert.doesNotMatch(readOnly,/data-delivery-update|data-catalog-collect/);
 assert.match(readOnly,/data-print-order/);assert.match(paid,/data-print-order/);assert.match(active,/data-print-order/);
 assert.match(ui,/renderGastroCashier\(data,form\)/);assert.match(ui,/ms-pos-primary/);
});

test('commercial pages and subscription API are owner-only; preset employees are restricted',()=>{
 const root=path.join(__dirname,'..'),app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8'),employee=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
 const start=app.indexOf('  function clientPageAllowed('),end=app.indexOf('  let activeLicensedModule=',start);
 const context=vm.createContext({clientModuleAvailable:()=>true,clientOperationalKeys:()=>['cash'],clientErpKeys:()=>['cash']});
 vm.runInContext(app.slice(start,end)+'\nthis.allowed=clientPageAllowed;',context);
 for(const role of ['employee','supervisor'])for(const page of ['info','configuracion'])assert.equal(context.allowed({role},page),false);
 for(const page of ['info','configuracion'])assert.equal(context.allowed({role:'admin'},page),true);
 for(const endpoint of ['/api/license/info','/api/license/verify-code','/api/license/activation-request']){
  const begin=api.indexOf("if(path==='"+endpoint+"'){"),finish=api.indexOf('const sql',begin);
  assert.match(api.slice(begin,finish),/user\.role!=='admin'/);
 }
 const a=app.indexOf('  const ownerWorkModes='),b=app.indexOf('  function renderOwnerWorkMode(',a);
 const ctx=vm.createContext({clientPageAllowed:()=>true,window:{},localStorage:{}});
 vm.runInContext(app.slice(a,b)+'\nthis.page=ownerWorkPage;this.module=ownerWorkModule;this.mode=employeeWorkCurrent;',ctx);
 const cashier={role:'employee',license:{valid:true},businessConfig:{industry:'restaurantes'},permissions:{'delivery.view':true,'delivery.manage':true,'cash.view':true,'cash.open':true,'cash.close':true,'sales.create':true}};
 assert.equal(ctx.mode(cashier),'cashier');for(const page of ['info','configuracion','cocina','repartos','notificaciones'])assert.equal(ctx.page(cashier,page),'pedidos');
 assert.equal(ctx.page(cashier,'carta'),'carta');assert.equal(ctx.module(cashier,'cash'),true);assert.equal(ctx.module(cashier,'reports'),false);
 for(const [permission,mode,page] of [['delivery.kitchen','kitchen','cocina'],['delivery.dispatch','dispatch','repartos']]){
  const staff={...cashier,permissions:{[permission]:true}};assert.equal(ctx.mode(staff),mode);assert.equal(ctx.page(staff,'info'),page);assert.equal(ctx.page(staff,'pedidos'),page);
 }
 assert.match(employee,/data-edit-work-profile/);assert.match(employee,/input\.disabled=fixed/);assert.match(employee,/profilePermissions\(chosen\)/);
});

test('simple extras preserve existing options, charge only chosen extras, and allow a normal order',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','erp-modules.js'),'utf8');
 const start=source.indexOf("  const quickExtrasId="),end=source.indexOf('  function quickExtrasFields(',start);
 const {quickExtrasSpec,stableMenuJSON}=vm.runInNewContext(source.slice(start,end)+'\n({quickExtrasSpec,stableMenuJSON})');
 const menu=require('../lib/catalog-menu'),options=[{id:'queso',label:'Queso extra',extra:5000,bySize:{},available:true},{id:'bacon',label:'Panceta',extra:7000,bySize:{},available:true}];
 const simple=menu.normalizeSpec(quickExtrasSpec(null,options));
 assert.equal(simple.groups[0].min,0);
 assert.equal(menu.quoteMenuSelection(simple,{sizeId:null,choices:{},notes:''},25000).unitPrice,25000);
 const notesOnly=menu.normalizeSpec(quickExtrasSpec(null,[],true));
 assert.equal(notesOnly.groups.length,0);
 assert.equal(menu.quoteMenuSelection(notesOnly,{sizeId:null,choices:{},notes:'Sin cebolla'},25000).unitPrice,25000);
 const noNotes=menu.normalizeSpec(quickExtrasSpec(simple,options,false));
 assert.equal(noNotes.allowNotes,false);
 assert.throws(()=>menu.quoteMenuSelection(noNotes,{sizeId:null,choices:{},notes:'Sin cebolla'},25000));
 const both=menu.quoteMenuSelection(simple,{sizeId:null,choices:{'ms-product-extras-v1':['queso','bacon']},notes:''},25000);
 assert.equal(both.unitPrice,37000);
 const base={sizes:[{id:'grande',label:'Grande',price:40000,maxFlavors:1,available:true}],groups:[{id:'salsa',label:'Salsa',kind:'options',min:1,max:1,pricing:'sum',options:[{id:'verde',label:'Verde',extra:0,bySize:{},available:true}]}],allowNotes:false};
 const merged=menu.normalizeSpec(quickExtrasSpec(base,options));
 assert.equal(stableMenuJSON(merged.sizes),stableMenuJSON(base.sizes));assert.equal(stableMenuJSON(merged.groups[0]),stableMenuJSON(base.groups[0]));assert.equal(merged.allowNotes,false);
 const removed=menu.normalizeSpec(quickExtrasSpec(merged,[]));assert.equal(stableMenuJSON(removed),stableMenuJSON(base));
 assert.throws(()=>menu.quoteMenuSelection(menu.normalizeSpec(quickExtrasSpec(null,[{...options[0],available:false}])),{sizeId:null,choices:{'ms-product-extras-v1':['queso']},notes:''},25000));
});

test('Carta reserves authenticated image slots and links the selected product to the normal POS workflow',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','erp-modules.js'),'utf8');
 const start=source.indexOf('  function safeCartaImage('),end=source.indexOf('  function closeCartaPresentation(',start);
 const render=vm.runInNewContext(source.slice(start,end)+'\ncartaPresentationHTML',{esc:v=>String(v??'').replace(/</g,'&lt;').replace(/"/g,'&quot;'),money:v=>'Gs. '+v,allowed:key=>key==='delivery.waiter',activeBranchId:'main'});
 const html=render({brand:{name:'QA'},products:[{id:'burger',name:'Hamburguesa',category:'Comidas',sale_price:25000,stock_mode:'unlimited'},{id:'sold',name:'Agotada',stock:0}],details:[{id:'burger',hasImage:true,description:'Carne, lechuga y tomate'}]});
 assert.match(html,/ms-carta-photo"><img data-carta-asset="burger" width="480" height="360"/);assert.match(html,/data-carta-order-product="burger"/);assert.doesNotMatch(html,/data-carta-order-product="sold"/);assert.match(html,/Carne, lechuga y tomate/);assert.match(source,/observer\.observe\(img\.parentElement\)/);assert.match(source,/btn=>btn\.dataset\.posProduct===shortcut\.product/);
});

test('waiter order panel respects the employee permissions and contains only relevant workflows',()=>{
 const source=fs.readFileSync(path.join(__dirname,'..','erp-modules.js'),'utf8');
 const a=source.indexOf('  function waiterWorkspaceAllowed('),b=source.indexOf('  function installWaiterStyles(',a);
 let manage=false,wait=true,role='employee';
 const ctx={window:{MattsystemEmployeeWorkspace:{getState:()=>({effectiveProfile:'waiter'})}},user:()=>({role}),canModule:()=>true,canDeliveryOffice:()=>true,gastroBusiness:()=>true,allowed:k=>k==='delivery.manage'?manage:k==='delivery.waiter'?wait:false,esc:v=>String(v??'').replace(/</g,'&lt;').replace(/"/g,'&quot;'),money:v=>'Gs. '+v,fulfillmentLabel:()=> 'Retiro',renderQuickOrder:()=>'<form data-pos-form></form>'};
 const {waiterTabs,waiterOrderCards,waiterWorkspaceAllowed}=vm.runInNewContext(source.slice(source.indexOf('  function renderNamedAccounts('),source.indexOf('  function printNamedAccount('))+source.slice(a,b)+'\n({waiterTabs,waiterOrderCards,waiterWorkspaceAllowed})',ctx);
 const web={id:'test-web',catalog_order:true,status:'pending',order_number:'WEB-01',recipient_name:'QA web',total:25000,items:[{description:'Hamburguesa',quantity:1}]};
 const data={room:{waiter:true,tables_count:4},orders:[web]};
 assert.equal(waiterWorkspaceAllowed(data),true);let html=waiterTabs(data);
 assert.match(html,/Panel del mozo/);assert.match(html,/data-waiter-tab="mine"/);assert.match(html,/data-waiter-table="4"/);assert.doesNotMatch(html,/data-waiter-tab="web"|QA web|data-waiter-review/);
 manage=true;html=waiterTabs({...data,room:{waiter:false,tables_count:4}});assert.match(html,/data-waiter-tab="web"/);assert.match(html,/data-waiter-review="test-web"/);
 assert.doesNotMatch(waiterOrderCards([{...web,catalog_order:false}],true),/data-waiter-review/);
 const noTables=waiterTabs({room:{waiter:true,tables_count:0,gastroAccountsEnabled:true,gastroAccounts:[{id:'qa',name:'Mario <QA>',status:'open',total:12000,roundCount:1}]}});
 assert.match(noTables,/data-gastro-add="qa"/);assert.match(noTables,/Mario &lt;QA>/);assert.match(noTables,/data-pos-form/);assert.doesNotMatch(noTables,/El dueño debe configurar las mesas/);
 wait=false;assert.equal(waiterWorkspaceAllowed(data),false);
 assert.match(source,/form\.isConnected&&\(allowed\('delivery.manage'\)\|\|allowed\('delivery.waiter'\)\)/);
 assert.match(source,/scope==='own'.*branchId/);
 assert.match(source,/employeeHome=1/);
});

test('unchanged delivery quote survives input blur and still invalidates on a changed subtotal or coordinates',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=ui.indexOf('  function schedulePosDeliveryQuote(form){'),end=ui.indexOf('  function quickOrderInput(event)',start);
 const calls={scheduled:0,updated:0,cleared:0};
 const number={value:'1'},price={value:'8000'},fee={value:'5000',readOnly:true},lat={value:'-25.5'},lon={value:'-54.6'};
 const row={querySelector:q=>q.includes('quantity')?number:price};
 const form={dataset:{deliveryQuoteState:'quoted',deliveryQuoteSignature:JSON.stringify([8000,'-25.5','-54.6',false]),deliveryQuoteRequest:'1'},elements:{fulfillment:{value:'delivery'},deliveryLatitude:lat,deliveryLongitude:lon,deliveryFee:fee},querySelectorAll:()=>[row],querySelector:()=>null};
 const schedule=vm.runInNewContext(ui.slice(start,end)+'\n schedulePosDeliveryQuote',{clearTimeout:()=>calls.cleared++,setTimeout:()=>{calls.scheduled++;return 1;},updateQuickOrder:()=>calls.updated++});
 schedule(form);assert.equal(form.dataset.deliveryQuoteState,'quoted');assert.equal(fee.value,'5000');assert.equal(calls.scheduled,0);
 lon.value='-54.7';schedule(form);assert.equal(form.dataset.deliveryQuoteState,'pending');assert.equal(fee.value,'0');assert.equal(calls.scheduled,1);
 schedule(form);assert.equal(calls.scheduled,1,'Duplicate blur must not debounce the same pending quote');
 number.value='2';schedule(form);assert.equal(calls.scheduled,2);assert.equal(calls.cleared,1);assert.equal(calls.updated,2);
});

test('reusable menu templates require real owner prices and labels and preserve the authoritative quote rules',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8'),start=source.indexOf('  function menuReusableTemplate('),end=source.indexOf('  function editMenuStructure(',start);
 assert(start>=0&&end>start);
 const template=new Function(source.slice(start,end)+'\nreturn menuReusableTemplate;')();
 const {normalizeSpec,quoteMenuSelection}=require('../lib/catalog-menu');
 for(const [kind,expectedSizes,expectedGroups] of [['drink-template',3,1],['dessert-template',2,2],['meal-template',0,3]]){
  let i=0;const draft=template(kind,()=>('qa-'+(++i)));
  assert.equal(draft.sizes.length,expectedSizes);assert.equal(draft.groups.length,expectedGroups);assert.equal(draft.allowNotes,true);
  assert(draft.sizes.every(s=>s.price===''));assert(draft.groups.every(g=>g.options.every(o=>o.label==='')));
  assert.throws(()=>normalizeSpec(draft),'Incomplete template cannot be published');
  const filled={...draft,sizes:draft.sizes.map((s,j)=>({...s,price:15000+j*5000,maxFlavors:Number(s.maxFlavors)})),groups:draft.groups.map(g=>({...g,min:Number(g.min),max:Number(g.max),options:g.options.map((o,j)=>({...o,label:'QA opción '+j,extra:j*2000}))}))};
  const normalized=normalizeSpec(filled),size=normalized.sizes.at(-1)||null;
  const choices=Object.fromEntries(normalized.groups.map(g=>[g.id,g.options.slice(0,Math.min(g.max,g.kind==='flavors'&&size?size.maxFlavors:g.max)).map(o=>o.id)]));
  const result=quoteMenuSelection(normalized,{sizeId:size?.id||null,choices,notes:'Sin azúcar'},12000);
  const expected=(size?.price||12000)+normalized.groups.reduce((sum,g)=>sum+g.options.filter(o=>choices[g.id].includes(o.id)).reduce((a,o)=>a+o.extra,0),0);
  assert.equal(result.unitPrice,expected);assert.equal(result.notes,'Sin azúcar');
 }
 assert.equal(template('unexpected',()=>{throw Error('unexpected ID allocation');}),null);
});

test('specialized pizza preview never hides configured third and fourth flavors',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8'),start=source.indexOf(' const pizzaBorderIds='),end=source.indexOf(' const pizzaExtra=',start);
 assert(start>=0&&end>start);
 const shape=new Function('foodCategoryKind',source.slice(start,end)+'\nreturn pizzaFlavorGroup;')(()=> 'pizza');
 for(const max of [1,2,3,4]){
  const g={kind:'flavors',min:1,max},product={name:'Pizza QA',category:'Pizzas',menuSpec:{sizes:[{maxFlavors:max}],groups:[g]}};
  assert.equal(shape(product),max<=2?g:null);
 }
});


test('order planilla reads one current draft, including manual and configured lines, and flags invalid inputs',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const from=ui.indexOf('  function orderDraftSheetRows('),to=ui.indexOf('  function refreshOrderScanSheet(',from);
 const read=vm.runInNewContext(ui.slice(from,to)+'\norderDraftSheetRows');
 const row=(description,quantity,price,productId='p1')=>({querySelector(sel){const names={'[name="description"]':description,'[name="quantity"]':quantity,'[name="unitPrice"]':price,'[name="productId"]':productId};return {value:names[sel],selectedOptions:[{textContent:'Producto'}]};}});
 const result=read({querySelectorAll:()=>[row('Pizza · Mediana',2,35000),row('Pizza · Familiar',1,45000),row('Servicio manual',0.5,10000,''),row('',1,0,''),row('Precio inválido',1,''),row('Cantidad inválida',-1,1000)]});
 assert.deepEqual(JSON.parse(JSON.stringify(result)),[
  {name:'Pizza · Mediana',quantity:2,price:35000,total:70000},
  {name:'Pizza · Familiar',quantity:1,price:45000,total:45000},
  {name:'Servicio manual',quantity:0.5,price:10000,total:5000},
  {name:'Precio inválido',quantity:1,price:null,total:null},
  {name:'Cantidad inválida',quantity:null,price:1000,total:null}
 ]);
});
