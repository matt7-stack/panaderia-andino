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

test('delivery fee is nonnegative, bounded and cannot be added to pickup',()=>{assert.equal(orders.normalizeOrder({...req,method:'delivery',address:'Calle 123',expectedDeliveryFee:5000}).expectedDeliveryFee,5000);assert.throws(()=>orders.normalizeOrder({...req,expectedDeliveryFee:5000}));for(const deliveryFee of [-1,1.2,1000001,'5000'])assert.throws(()=>orders.normalizeSettings({...settings,deliveryFee}));});

const {normalizeProfile}=require('../lib/catalog-profile');
const pro={headline:'Bienvenidos',description:'Catálogo profesional',hours:'Lun a sáb 08:00–19:00',address:'Calle 123',city:'Ciudad del Este',deliveryInfo:'Consultar zonas',instagram:'tienda.qa',color:'#24496b',latitude:-25.5,longitude:-54.6,contacts:[{label:'Atención',number:'595982123456'}]};
test('professional profile stores only allowed explicit public fields',()=>{assert.deepEqual(normalizeProfile({...pro,privateToken:'not public'},settings.whatsapp),pro);assert.deepEqual(orders.normalizeSettings({...settings,profile:pro}).profile,pro);});
test('reject duplicate contacts, malicious handles and invalid map positions',()=>{for(const invalid of [{contacts:[{label:'Duplicado',number:settings.whatsapp}]},{contacts:[pro.contacts[0],pro.contacts[0]]},{contacts:Array(5).fill(pro.contacts[0])},{instagram:'https://evil.test/'},{latitude:91},{longitude:null},{color:'#ffffff'},{headline:'invalid\ntext'}])assert.throws(()=>normalizeProfile({...pro,...invalid},settings.whatsapp));assert.throws(()=>normalizeProfile(pro,''));});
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
