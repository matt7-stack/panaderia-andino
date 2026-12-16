'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const orders=require('../lib/catalog-orders'),{normalizeProfile}=require('../lib/catalog-profile');
const settings={enabled:true,productIds:['11111111-1111-4111-8111-111111111112'],dailyLimit:30,whatsapp:'',pickup:true,delivery:true,deliveryFee:5000};
const pro={headline:'',description:'',hours:'',address:'',city:'',deliveryInfo:'',instagram:'',color:'',latitude:null,longitude:null,contacts:[]};
test('catalog report adapts to services, food and commercial rubros without inventing sales',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const begin=ui.indexOf('  function buildCatalogAnalytics('),end=ui.indexOf('  function catalogAnalyticsPane(',begin);
 assert(begin>=0&&end>begin);
 const {build,csv}=vm.runInNewContext(ui.slice(begin,end)+'\n({build:buildCatalogAnalytics,csv:catalogAnalyticsCsv})');
 const data={daily:[{day:'2026-12-15',event_type:'visit',total:10},{day:'2026-12-15',event_type:'visit',total:2},{day:'2026-12-14',event_type:'whatsapp_click',total:'3'},{day:'2026-12-15',event_type:'product_view',total:8},{day:'2026-12-15',event_type:'cart_add',total:1},{day:'2026-12-15',event_type:'unknown',total:1000},{day:'invalid',event_type:'visit',total:50}],products:[{product_key:'a',views:4,cart_adds:2},{product_key:'b',views:5,cart_adds:1},{product_key:'c',views:3,cart_adds:0},{product_key:'old',views:2,cart_adds:-2}],orders:{received:3,withPromotion:1},sales:{completed:2,total:78000}};
 const products=[{id:'a',name:'=IMPORTXML("test")',category:'Cortes'},{id:'b',name:'Corte clásico',category:'Cortes'},{id:'c',name:'Peinado',category:'Peinados'}];
 const r=build(data,products,'barberias_peluquerias','whatsapp');
 assert.equal(r.subject,'servicios y productos');assert.equal(r.interactions[0][1],12);assert.equal(r.interactions[1][0],'Clics en WhatsApp');assert.equal(r.interactions[1][1],3);
 assert.equal(r.categories[0].name,'Cortes');assert.equal(r.categories[0].views,9);assert.equal(r.categories[0].adds,3);assert.equal(r.categories[2].name,'No disponibles actualmente');
 assert.equal(r.items[0].name,'Corte clásico');assert.equal(r.orders[1][1],2);assert.equal(r.orders[2][1],78000);assert.equal(r.days[0][0],'2026-12-14');
 const out=csv(r,'2026-12-14','2026-12-15');assert(out.startsWith('\ufeff'));assert(out.includes('"\'=IMPORTXML(""test"")"'));assert(out.includes('"Importe de ventas";"78000"'));assert(!out.includes('businessId'));
 assert.equal(build(data,products,'restaurantes','orders').subject,'platos y bebidas');
 assert.equal(build(data,products,'tiendas_ropa_calzados','browse').subject,'productos');
 const empty=build({daily:[],products:[]},[],'otro_rubro','browse');assert(empty.interactions.every(x=>x[1]===0));assert(empty.orders.every(x=>x[1]===0));assert.equal(empty.items.length,0);
 const pane=ui.slice(end,ui.indexOf('  function setCatalogWorkspaceStep',end));assert.match(pane,/r\.scope!==erpScope\(\)/);assert.match(pane,/canConfigureCatalog\(\)&&catalogPageActive\(\)/);assert.match(pane,/exportButton\.disabled=true/);assert.match(pane,/seq===seq|msAnalyticsSeq===seq/);
});

test('commercial variants require distinct real published inventory products and safe labels',()=>{
 const {normalizeVariantGroups}=require('../lib/catalog-profile');
 const a='11111111-1111-4111-8111-111111111112',b='11111111-1111-4111-8111-111111111113';
 const variants=[{name:' Remera clásica ',items:[{productId:a,label:' Azul M '},{productId:b,label:'Negra L'}]}];
 const normalized=normalizeVariantGroups(variants);assert.equal(normalized[0].name,'Remera clásica');assert.equal(normalized[0].items[0].label,'Azul M');
 assert.deepEqual(normalizeProfile({...pro,variantGroups:variants},settings.whatsapp).variantGroups,normalized);
 assert.deepEqual(orders.normalizeSettings({...settings,productIds:[a,b],profile:{...pro,variantGroups:variants}}).profile.variantGroups,normalized);
 assert.throws(()=>orders.normalizeSettings({...settings,productIds:[a],profile:{...pro,variantGroups:variants}}));
 for(const bad of [[{name:'X',items:[{productId:a,label:'M'},{productId:a,label:'L'}]}],[{name:'X',items:[{productId:a,label:'M'},{productId:b,label:'m'}]}],[{name:'X',items:[{productId:a,label:'M',price:1},{productId:b,label:'L'}]}],[{name:'X',items:[{productId:a,label:'M'}]}],[{name:'X',items:[{productId:a,label:'M'},{productId:b,label:'L\n'}]}]])assert.throws(()=>normalizeVariantGroups(bad));
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8'),a0=html.indexOf('  function publicVariantGroups('),b0=html.indexOf('  function variantCard(',a0);
 const build=vm.runInNewContext(html.slice(a0,b0)+'\npublicVariantGroups',{validId:x=>typeof x==='string'&&x.length>0});
 const products=[{id:a,category:'Remeras',price:35000,available:true},{id:b,category:'Remeras',price:40000,available:false}];
 const map=build(products,normalized);assert.equal(map.get(a),map.get(b));assert.equal(map.get(a).variants[1].product.price,40000);assert.equal(map.get(a).variants[1].product.available,false);
 assert.equal(build(products.slice(0,1),normalized).size,0);assert.equal(build([{...products[0],menuSpec:{}},products[1]],normalized).size,0);assert.equal(build([products[0],{...products[1],category:'Pantalones'}],normalized).size,0);
 const card=html.slice(b0,html.indexOf('  function renderProducts',b0));assert.match(card,/changeQuantity\(p\.id,1\)/);assert.match(card,/business\?\.showPrices!==false/);assert.match(card,/business\?\.showStock!==false/);assert.match(card,/orderMode&&buyable\(p\)/);
});

test('service intake canonicalizes contact and slots, and keeps quote status separate from payment',()=>{
 const {normalizeServiceRequest,normalizeServiceSettings,normalizeServiceOwner,SERVICE_INDUSTRIES}=require('../lib/catalog-services');
 const a='11111111-1111-4111-8111-111111111112',b='11111111-1111-4111-8111-111111111113';
 const v={businessId:a,productId:b,requestId:a,kind:'appointment',name:' TEST_FIXTURE ',phone:['0000','000','000'].join(' '),detail:'',date:'2027-01-01',time:'10:00'};
 assert.equal(normalizeServiceRequest(v).phone,'0'.repeat(10));assert.equal(normalizeServiceRequest(v).name,'TEST_FIXTURE');
 for(const change of [{phone:'no number'},{date:'2027-02-30'},{time:'24:00'},{name:'A'},{status:'confirmed'},{requestId:'bad'},{date:undefined}])assert.throws(()=>normalizeServiceRequest({...v,...change}));
 const {date,time,...q}=v;const quote={...q,kind:'quote',detail:'Consulta sobre el servicio'};
 assert.equal(normalizeServiceRequest(quote).kind,'quote');assert.throws(()=>normalizeServiceRequest({...quote,date}));assert.throws(()=>normalizeServiceRequest({...quote,detail:'no'}));
 const s={appointments:true,quotes:true,durationMinutes:30,days:[5,1],opens:'08:00',closes:'18:00'};
 assert.deepEqual(normalizeServiceSettings(s).days,[1,5]);for(const change of [{durationMinutes:31},{days:[]},{days:[1,1]},{closes:'08:15'},{quotes:'true'}])assert.throws(()=>normalizeServiceSettings({...s,...change}));
 assert.equal(normalizeServiceOwner({action:'update',id:b,status:'quoted',amount:35000}).amount,35000);assert.throws(()=>normalizeServiceOwner({action:'update',id:b,status:'confirmed',amount:35000}));assert.throws(()=>normalizeServiceOwner({action:'update',id:b,status:'paid'}));
 assert(SERVICE_INDUSTRIES.has('barberias_peluquerias'));assert(!SERVICE_INDUSTRIES.has('restaurantes'));
});

test('service appointment options use the business day and slot length',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8');
 const begin=html.indexOf('  function catalogServiceSlots('),end=html.indexOf('  function appendServiceActions(',begin);
 assert(begin>=0&&end>begin);
 const slots=vm.runInNewContext(html.slice(begin,end)+'\ncatalogServiceSlots');
 const config={days:[5],opens:'08:00',closes:'09:30',durationMinutes:30};
 assert.deepEqual(Array.from(slots(config,'2027-01-01')),['08:00','08:30','09:00']);
 assert.equal(slots(config,'2027-01-02').length,0);assert.equal(slots(config,'2027-02-30').length,0);assert.equal(slots({...config,durationMinutes:0},'2027-01-01').length,0);
});

test('cashier history filters by local Paraguay date, origin, payment, state and item, with bounded pages',()=>{
 const ui=fs.readFileSync(path.join(__dirname,'../erp-modules.js'),'utf8');
 const start=ui.indexOf('  const historyPageSize='),end=ui.indexOf('  function renderCompactOrderHistory(',start);
 assert(start>=0&&end>start);
 const {page,day,capture}=vm.runInNewContext(ui.slice(start,end)+'\n({page:orderHistoryPage,day:historyDayKey,capture:captureHistoryView})');
 const now=new Date('2026-12-16T12:00:00Z');
 assert.equal(day('2026-12-16T02:59:00Z'),'2026-12-15');assert.equal(day('2026-12-16T03:00:00Z'),'2026-12-16');assert.equal(day(null),'');
 const sample=Array.from({length:32},(_,i)=>({id:i,search:'PED-'+String(i).padStart(4,'0')+' Café clásico',day:'2026-12-16',origin:i%2?'web':'internal',payment:i%2?'paid':'unpaid',status:i%2?'delivered':'confirmed'}));
 const old={...sample[0],id:33,day:'2026-12-09',status:'cancelled',payment:'none'};
 const rows=[...sample,old];
 assert.equal(page(rows,{},now).rows.length,15);assert.equal(page(rows,{page:99},now).page,3);
 assert.deepEqual(Array.from(page(rows,{page:99},now).rows,x=>x.id),[30,31,33]);
 assert.equal(page(rows,{query:'clasico CAFE',origin:'web',status:'delivered',payment:'paid',period:'today'},now).count,16);
 assert.equal(page(rows,{payment:'unpaid',period:'week'},now).count,16);
 assert.equal(page(rows,{status:'cancelled',period:'week'},now).count,0);assert.equal(page(rows,{query:'unknown'},now).page,1);
 const panel={open:true,msHistoryScope:'scope-a',msHistoryBranch:'branch-a',dataset:{historyPage:'2'},querySelectorAll:()=>[{dataset:{historyFilter:'payment'},value:'paid'}]};
 assert.equal(capture(panel,'scope-b','branch-a'),null);assert.equal(capture(panel,'scope-a','branch-b'),null);
 assert.equal(capture(panel,'scope-a','branch-a').filters.payment,'paid');
});

test('catalog service dates exclude elapsed slots and skip days with no available times',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8');
 const start=html.indexOf('  function catalogServiceSlots('),end=html.indexOf('  function appendServiceActions(',start);
 const {slots,first}=vm.runInNewContext(html.slice(start,end)+'\n({slots:catalogServiceSlots,first:firstServiceDate})');
 const cfg={days:[3,5],opens:'08:00',closes:'10:00',durationMinutes:30},now=new Date('2026-12-16T12:00:00Z');
 assert.deepEqual(Array.from(slots(cfg,'2026-12-16',now)),['09:30']);
 assert.equal(slots(cfg,'2026-12-15',now).length,0);
 assert.equal(first(cfg,'2026-12-16',now),'2026-12-16');
 assert.equal(first(cfg,'2026-12-16',new Date('2026-12-16T14:00:00Z')),'2026-12-18');
 assert.equal(first({...cfg,days:[]},'2026-12-16',now),'');
});

test('catalog search accepts accent-free words in any order without matching sibling variants',()=>{
 const html=fs.readFileSync(path.join(__dirname,'../catalogo.html'),'utf8');
 const start=html.indexOf('  function catalogMatchesSearch('),end=html.indexOf('  function renderProducts(',start);
 const match=vm.runInNewContext(html.slice(start,end)+'\ncatalogMatchesSearch',{fold:v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es')});
 const p={id:'a',name:'Remera',category:'Ropa',description:'Algodón'},family={name:'Colección clásica',variants:[{product:{id:'a'},label:'Negro M'},{product:{id:'b'},label:'Azul L'}]};
 assert.equal(match(p,'algodon   negro coleccion',family),true);
 assert.equal(match(p,'M NEGRO',family),true);
 assert.equal(match(p,'azul',family),false);
 assert.equal(match(p,'   ',family),true);
 assert.equal(match(p,'remera cafe',family),false);
});

test('industry repair matches all current and legacy UI industry keys without changing license assignments',()=>{
 const root=path.join(__dirname,'..'),ui=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),sql=fs.readFileSync(path.join(root,'migrations/181_restore_industry_library_constraints.sql'),'utf8');
 const begin=ui.indexOf('const rows=[["comercios_generales"'),end=ui.indexOf(';',begin);
 assert(begin>=0&&end>begin);const rows=JSON.parse(ui.slice(begin+'const rows='.length,end));
 const expected=rows.map(row=>row[0]).sort();
 assert.equal(expected.length,21);
 const checks=[...sql.matchAll(/CHECK \(industry_key = ANY \(ARRAY\[([\s\S]*?)\]\)\)/g)];
 assert.equal(checks.length,3);
 for(const check of checks)assert.deepEqual([...check[1].matchAll(/'([^']+)'/g)].map(m=>m[1]).sort(),expected);
 assert.match(sql,/ON CONFLICT \(industry_key, module_key\) DO NOTHING/);
 assert.doesNotMatch(sql,/\b(?:UPDATE|DELETE\s+FROM)\s+(?:public\.)?app_(?:licenses|business_config)\b/i);
});
