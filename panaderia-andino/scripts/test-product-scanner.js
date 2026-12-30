const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..');
const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
const api=fs.readFileSync(path.join(root,'api','[...path].js'),'utf8');
const slice=erp.slice(erp.indexOf('// PRODUCT_SCANNER_BEGIN'),erp.indexOf('// PRODUCT_SCANNER_END'));
function harness(options={}){
 const p={id:'p1',sku:'00123',name:'Producto',sale_price:1234,active:true};
 let rows=[],listeners={},events=[],submitted=0,breakdowns=0;
 function makeInput(value=''){return {value,dispatchEvent(e){events.push(e.type)},focus(){},select(){}}}
 function makeRow(id='',qty='1'){const select=makeInput(id),quantity=makeInput(qty);return {querySelector(s){return s.includes('productId')?select:quantity},select,quantity}}
 let status={},input=makeInput('00123'),container={querySelectorAll(){return rows},insertAdjacentHTML(){rows.push(makeRow())},get lastElementChild(){return rows.at(-1)}};
 let form={isConnected:true,dataset:{},querySelector(s){return s==='#msScanProductCode'?input:s==='#erpSaleItems'?container:status}};
 const ctx=vm.createContext({document:{addEventListener(name,fn){listeners[name]=fn}},Event:class{constructor(type){this.type=type}},allowed:()=>options.allowed!==false,user:()=>({isPlatformAdmin:options.admin===true}),canModule:()=>options.module!==false,currentModule:'sales',cache:{sales:{scannerEnabled:options.enabled!==false,products:[p]}},saleItemRow:()=>'',saleBreakdown(){breakdowns++}});
 vm.runInContext(slice+';this.match=matchScannedProduct;this.cameraMatch=matchCameraProduct;this.feedback=cameraFeedback;this.add=addScannedProduct;this.manual=appendSaleProduct;this.panel=scannerPanel;',ctx);
 return {ctx,form,input,status,rows,events,makeRow,listeners,p,get breakdowns(){return breakdowns},get submitted(){return submitted}};
}
test('exact code retains leading zero and refuses ambiguous inactive and invalid SKU',()=>{
 const {ctx,p}=harness();
 assert.equal(ctx.match([p],'00123').product.id,p.id);
 assert.equal(ctx.match([p],'123').product,undefined);
 assert.match(ctx.match([p,{...p,id:'p2'}],'00123').error,/duplicado/);
 assert.match(ctx.match([{...p,active:false}],'00123').error,/no encontrado/);
 assert.match(ctx.match([p],'00\u0000123').error,/válido/);
});
test('scan uses existing blank sale row, normal change and calculation, does not submit',()=>{
 const h=harness();h.rows.push(h.makeRow());h.ctx.add(h.form);
 assert.equal(h.rows[0].select.value,'p1');assert.equal(h.rows[0].quantity.value,'1');assert.deepEqual(h.events,['change']);assert.equal(h.breakdowns,1);assert.equal(h.input.value,'');assert.equal(h.submitted,0);
});
test('another scan increments the same product via normal input event',()=>{
 const h=harness();h.rows.push(h.makeRow('p1','2'));h.ctx.add(h.form);assert.equal(h.rows[0].quantity.value,'3');assert.deepEqual(h.events,['input']);assert.equal(h.rows.length,1);
});
test('scanner and manual selection preserve invalid quantities instead of rounding them silently',()=>{
 for(const value of ['', '0', '1.234', '999999.5']){
  const h=harness();h.rows.push(h.makeRow('p1',value));h.rows[0].quantity.validity={valid:value==='999999.5'};
  h.ctx.add(h.form);assert.equal(h.rows[0].quantity.value,value);assert.match(h.status.textContent,/cantidad/i);assert.equal(h.events.length,0);
  assert.match(h.ctx.manual(h.form,h.p),/cantidad/i);assert.equal(h.rows[0].quantity.value,value);
 }
 const h=harness();h.rows.push(h.makeRow('p1','1.25'));h.rows[0].quantity.validity={valid:true};h.ctx.add(h.form);assert.equal(h.rows[0].quantity.value,'2.25');
});
test('non-POS scanner never replaces a missing or invalid quantity and honors fractional stock',()=>{
 const start=erp.indexOf('  function addScannedOrderProduct('),end=erp.indexOf("  document.addEventListener('keydown',event=>{",start);
 const product={id:'p1',name:'Producto QA',sale_price:1000,stock_mode:'tracked',stock:2.25};
 for(const [value,valid,expected,stock] of [['',false,'',2.25],['0',false,'0',2.25],['1.234',false,'1.234',2.25],['1.25',true,'2.25',2.25],['1.25',true,'1.25',2],['999999.5',true,'999999.5',2000000]]){
  let changes=0;const qty={value,validity:{valid},dispatchEvent(){changes++}},fields={productId:{value:'p1'},quantity:qty,unitPrice:{value:'1000'},description:{value:product.name}};
  const row={querySelector:s=>fields[s.match(/name="([^"]+)"/)[1]]},container={querySelectorAll:()=>[row]},input={value:'00123',focus(){},select(){}},status={};
  const form={elements:{},hasAttribute:()=>false,querySelector:s=>s==='#msOrderScanCode'?input:s==='#erpDeliveryItems'?container:status};
  const ctx=vm.createContext({orderScannerCurrent:()=>true,cache:{delivery:{products:[{...product,stock}]}},matchScannedProduct:products=>({product:products[0]}),refreshOrderScanSheet:()=>{},Event:class{}});
  const scan=vm.runInContext(erp.slice(start,end)+'addScannedOrderProduct',ctx);scan(form);
  assert.equal(qty.value,expected);assert.equal(changes,expected===value?0:1);
  assert.match(status.textContent,expected===value?/cantidad|stock/i:/agregado/i);
 }
});
test('unlicensed, permission denied, administrator and disconnected forms cannot scan',()=>{
 for(const opt of [{enabled:false},{allowed:false},{admin:true},{module:false}]){
  const h=harness(opt);h.rows.push(h.makeRow());h.ctx.add(h.form);assert.equal(h.rows[0].select.value,'');assert.equal(h.breakdowns,0);
 }
 const h=harness();h.form.isConnected=false;h.ctx.add(h.form);assert.equal(h.rows.length,0);
});
test('scanner controls shown only for enabled seller; no submit button',()=>{
 const h=harness();assert.match(h.ctx.panel({scannerEnabled:true}),/type="button" data-ms-scan-product/);
 assert.equal(h.ctx.panel({scannerEnabled:false}),'');
 assert.equal(harness({allowed:false}).ctx.panel({scannerEnabled:true}),'');
});
test('server requires active addon, sale permission and tenant-scoped branch options',()=>{
 const start=api.indexOf("const scannerEnabled=module==='sales'");
 assert.ok(start>0);const s=api.slice(start,start+2200);
 for(const term of ["can('sales.create')","a.business_id=\${businessId}","a.contracted=TRUE","a.enabled=TRUE","a.status='active'","m.active=TRUE","m.implemented=TRUE","m.commercial_mode='addon'","THEN p.sku ELSE NULL","i.branch_id=\${branchId}","p.business_id=\${businessId}"])assert.ok(s.includes(term),term);
 assert.match(erp,/event\.preventDefault\(\);event\.stopPropagation\(\);if\(!event\.repeat/);
});


test('actual ZXing decoder reads checksummed EAN13, EAN8, UPC-A and Code128, preserves code strings',()=>{
 const camera=require('../barcode-camera'),zxing=require('@zxing/library'),f=require('./scanner-test-fixtures'),read=camera.decoder(zxing);
 const cases=[[f.ean13('5901234123457'),'5901234123457','EAN_13'],[f.ean8('96385074'),'96385074','EAN_8'],[f.ean13('0036000291452'),'036000291452','UPC_A'],[f.code128('00123',zxing),'00123','CODE_128']];
 for(const [bits,code,format] of cases){const {data,width,height}=f.image(bits);assert.deepEqual(read(data,width,height),{code,format});}
 let {data,width,height}=f.image('0'.repeat(95));assert.equal(read(data,width,height),null);
 ({data,width,height}=f.image(f.ean13('5901234123458')));assert.equal(read(data,width,height),null);
 assert.throws(()=>read(new Uint8ClampedArray(8),500,500),/Imagen no válida/);
});
test('UPC-A versus EAN-13 optical equivalence never guesses between two active SKUs',()=>{
 const h=harness(),entry={id:'retail',sku:'0036000291452',active:true};
 assert.equal(h.ctx.cameraMatch([entry],'036000291452','UPC_A').product.id,'retail');
 assert.match(h.ctx.cameraMatch([entry,{id:'other',sku:'036000291452',active:true}],'036000291452','UPC_A').error,/duplicado/);
 assert.equal(h.ctx.cameraMatch([entry],'036000291452','CODE_128').product,undefined);
 assert.equal(h.ctx.match([entry],'036000291452').product,undefined);
});
test('camera package is pinned, unmodified, SRI checked and same-origin; other routes retain restriction',()=>{
 const crypto=require('node:crypto'),source=fs.readFileSync(path.join(root,'barcode-camera.js'),'utf8'),vendor=fs.readFileSync(path.join(root,'zxing-0.21.3.min.js'));
 const {dependencies}=require('../package.json');assert.equal(dependencies['@zxing/library'],'0.21.3');
 assert.deepEqual(vendor,fs.readFileSync(require.resolve('@zxing/library/package.json').replace(/package\.json$/,'umd/index.min.js')));
 assert.ok(source.includes('sha384-'+crypto.createHash('sha384').update(vendor).digest('base64')));
 assert.ok(fs.existsSync(path.join(root,'licenses/zxing-0.21.3-LICENSE.txt')));
 const config=require('../vercel.json'),policy=route=>config.headers.find(h=>h.source===route).headers.find(h=>h.key==='Permissions-Policy').value;
 assert.equal(policy('/(.*)'),'camera=(), microphone=(), geolocation=(self)');
 assert.equal(policy('/app.bundle.html'),'camera=(self), microphone=(), geolocation=(self)');
 assert.match(source,/getUserMedia\(\{audio:false,video:/);assert.doesNotMatch(source,/fetch\(|XMLHttpRequest|sendBeacon/);
 assert.match(source,/panaderia:logout/);assert.match(source,/stopTracks\(stream\)/);assert.match(erp,/addScannedProduct\(form,\{focus:false\}\)/);
 assert.match(fs.readFileSync(path.join(root,'app.bundle.html'),'utf8'),/src="\/barcode-camera.js"/);
 assert.match(fs.readFileSync(path.join(root,'sw.js'),'utf8'),/zxing-0.21.3.min.js/);
});

test('unregistered camera code is readable and is not added as a sale item',()=>{
 const h=harness(),result=h.ctx.cameraMatch([],'5901234123457','EAN_13');
 assert.equal(result.notFound,true);
 assert.match(h.ctx.feedback(result,'5901234123457'),/Código leído: 5901234123457. Producto no registrado/);
 assert.equal(h.rows.length,0);assert.equal(h.submitted,0);
});
test('portrait camera guide maps to high-resolution central barcode pixels',()=>{
 const camera=require('../barcode-camera');
 const region=camera.scanRegion(1080,1920,340,255);
 assert.ok(region.width>=1050&&region.width<=1080);assert.ok(region.x>=10&&region.x<=11);
 assert.ok(region.y>600&&region.y<960);assert.ok(region.height>=400&&region.height<=500);
 assert.ok(region.y+region.height<=1920);
 const landscape=camera.scanRegion(1920,1080,340,255);
 assert.ok(landscape.x>0&&landscape.width<1920&&landscape.height<1080);
});

test('availability barcode updates are authorized, exact, idempotent, tenant-scoped and collision safe',async()=>{
 const start=api.indexOf("if(path==='/api/business/availability-stock')"),end=api.indexOf("\n    }",start);
 assert.ok(start>=0);
 // Test the actual handler body, ending just before the next endpoint.
 const block=api.slice(start,end+6);
 assert.match(block,/sku IS NOT DISTINCT FROM/);
 const productId='22222222-2222-4222-8222-222222222222',business_id='11111111-1111-4111-8111-111111111111';
 async function run({sku='00123',expectedSku=null,enabled=true,canManage=true,exists=true,collision=false,conflict=false,role='admin',method='PATCH'}={}){
  let writes=0;
  const ctx=vm.createContext({path:'/api/business/availability-stock',requestMethod:method,req:{method},res:{},authenticated:async()=>({business_id,role}),body:()=>({productId,sku,expectedSku}),process:{env:{}},catalogOrders:{UUID:/^[0-9a-f-]{36}$/},send:(_,status,body)=>({status,body}),db:()=>async(parts,...values)=>{
   const sql=parts.join('?');
   if(sql.includes('app_availability_stock('))return [{result:{canManage,products:exists?[{id:productId,stock:7}]:[]}}];
   if(sql.includes('UPDATE app_products')){writes++;assert.ok(values.includes(business_id)&&values.includes(productId)&&values.includes(sku));assert.match(sql,/business_id=\?::uuid AND id=\?::uuid AND active=TRUE/);if(collision)throw Object.assign(Error('duplicate'),{code:'23505'});return conflict?[]:[{sku}];}
   if(sql.includes('app_business_addons'))return enabled?[{}]:[];
   if(sql.includes('SELECT id,name,'))return [{id:productId,name:'QA',sku,catalog_available:true,stock_mode:'tracked'}];
   throw Error('Unexpected query '+sql);
  }});
  const result=await vm.runInContext('(async()=>{'+block+'})()',ctx);return {status:result.status,writes,body:JSON.parse(JSON.stringify(result.body))};
 }
 assert.deepEqual(await run(),{status:200,writes:1,body:{sku:'00123'}});
 assert.deepEqual(await run({sku:null,expectedSku:'00123'}),{status:200,writes:1,body:{sku:null}});
 for(const config of [{enabled:false},{canManage:false},{exists:false}]){const r=await run(config);assert.equal(r.status,403);assert.equal(r.writes,0);}
 for(const config of [{sku:' 00123'},{sku:'x'.repeat(61)},{sku:123}]){const r=await run(config);assert.equal(r.status,400);assert.equal(r.writes,0);}
 for(const config of [{collision:true},{conflict:true}]){const r=await run(config);assert.equal(r.status,409);assert.equal(r.writes,1);}
});

test('compact sale rows show name, price and quantity controls, never stock, preserving permissions',()=>{
 const start=erp.indexOf('  function saleItemRow(){'),end=erp.indexOf('  function adjustSaleQuantity(',start);
 const ctx=vm.createContext({operationalProducts:()=>[{id:'p',name:'Nos <QA>',stock:10,sale_price:6000},{id:'inactive',name:'Inactivo',active:false}],allowed:()=>false,esc:v=>String(v).replace(/</g,'&lt;')});
 const render=vm.runInContext(erp.slice(start,end)+'saleItemRow',ctx);
 const text=render();assert.match(text,/Nos &lt;QA>/);assert.doesNotMatch(text,/Stock|stock|Inactivo|Precio unitario \(Gs\.\)/);
 assert.match(text,/data-ms-sale-adjust="1"/);assert.match(text,/data-ms-sale-adjust="-1"/);assert.match(text,/name="unitPrice" type="hidden" value="0" readonly/);
 ctx.allowed=()=>true;assert.match(render(),/name="unitPrice" aria-label="Precio unitario en guaraníes" type="number"/);
});
test('compact plus/minus uses normal quantity change events, clears the last row and respects permission',()=>{
 const start=erp.indexOf('  function adjustSaleQuantity('),end=erp.indexOf("  document.addEventListener('click',event=>{",start);
 let events=[],calls=0;const input=value=>({value,dispatchEvent(e){events.push(e.type)},focus(){}});
 const select=input('p'),qty=input('1'),price=input('6000'),row={querySelector(s){return s.includes('productId')?select:s.includes('quantity')?qty:price}};
 const form={isConnected:true,dataset:{},querySelectorAll(){return [row]}};
 const ctx=vm.createContext({currentModule:'sales',canModule:()=>true,allowed:()=>true,saleBreakdown:()=>calls++,Event:class{constructor(type){this.type=type}}});
 const adjust=vm.runInContext(erp.slice(start,end)+'adjustSaleQuantity',ctx);
 assert.equal(adjust(form,row,1),true);assert.equal(qty.value,'2');assert.deepEqual(events,['input']);
 assert.equal(adjust(form,row,-1),true);assert.equal(qty.value,'1');
 assert.equal(adjust(form,row,-1),true);assert.equal(select.value,'');assert.equal(price.value,'0');assert.equal(qty.value,'1');assert.equal(calls,3);
 select.value='p';qty.value='1';ctx.allowed=()=>false;assert.equal(adjust(form,row,1),false);assert.equal(qty.value,'1');
 ctx.allowed=()=>true;select.value='p';qty.value='1.234';qty.validity={valid:false};
 assert.equal(adjust(form,row,1),false);assert.equal(qty.value,'1.234');assert.equal(adjust(form,row,-1),false);assert.equal(qty.value,'1.234');
 qty.value='1.25';qty.validity={valid:true};assert.equal(adjust(form,row,1),true);assert.equal(qty.value,'2.25');
 form.dataset.submitting='true';assert.equal(adjust(form,row,1),false);
});

test('manual selection is independent of scanner entitlement and shares quantities with scanning',()=>{
 const h=harness({enabled:false});h.rows.push(h.makeRow());
 assert.equal(h.ctx.manual(h.form,h.p),'');assert.equal(h.rows[0].select.value,'p1');assert.equal(h.rows[0].quantity.value,'1');
 assert.equal(h.ctx.manual(h.form,h.p),'');assert.equal(h.rows[0].quantity.value,'2');assert.equal(h.rows.length,1);
 h.ctx.add(h.form);assert.equal(h.rows[0].quantity.value,'2');
 h.ctx.cache.sales.scannerEnabled=true;h.ctx.add(h.form);assert.equal(h.rows[0].quantity.value,'3');assert.equal(h.rows.length,1);
 for(const options of [{allowed:false},{admin:true},{module:false}]){const denied=harness(options);denied.rows.push(denied.makeRow());assert.match(denied.ctx.manual(denied.form,denied.p),/no disponible/);assert.equal(denied.rows[0].select.value,'');}
});

test('manual sales search requires non-empty text and never renders a permanent catalog list',()=>{
 const start=erp.indexOf('  function manualSaleProducts('),end=erp.indexOf('  function updateManualSaleSearch(',start);
 const ctx=vm.createContext({operationalProducts:()=>[{id:'p',name:'Sándwich',category:'Comidas',sale_price:18000,stock:20},{id:'q',name:'Café',category:'Bebidas',sale_price:5000},{id:'inactive',name:'Sándwich viejo',sale_price:1,active:false}],esc:v=>String(v),money:n=>'Gs. '+n});
 const render=vm.runInContext(erp.slice(start,end)+'this.manual=manualSaleProducts;this.picker=manualSalePicker;',ctx);
 assert.equal(ctx.manual(''),'');assert.equal(ctx.manual('   '),'');assert.match(ctx.picker(),/data-ms-sale-pick-list[^>]*hidden><\/div>/);
 const result=ctx.manual('sandwich');assert.match(result,/Sándwich/);assert.doesNotMatch(result,/Café|viejo|Stock|stock/);assert.match(ctx.manual('inexistente'),/No se encontraron/);
});

test('keyboard sales search navigates only visible results without accidentally submitting a sale',()=>{
 const start=erp.indexOf("  document.addEventListener('keydown',event=>{\n    const field=event.target.closest?.('[data-ms-sale-search]')"),end=erp.indexOf("  document.addEventListener('click',event=>{",start);
 assert(start>=0&&end>start);
 let handle,focused=null,clears=0,clicks=[];
 const list={hidden:false,querySelectorAll:()=>picks};
 const form={isConnected:true,querySelector:s=>s==='[data-ms-sale-search]'?search:list};
 const node=(name,isSearch)=>({closest:s=>s==='form[data-erp-form="sales"]'?form:s===(isSearch?'[data-ms-sale-search]':'[data-ms-sale-pick]')?selfs[name]:null,focus:()=>{focused=name},click:()=>clicks.push(name)});
 const selfs={},search=selfs.search=node('search',true),picks=[selfs.a=node('a',false),selfs.b=node('b',false)];
 const ctx=vm.createContext({document:{addEventListener:(name,fn,capture)=>{assert.equal(name,'keydown');assert.equal(capture,true);handle=fn;}},currentModule:'sales',canModule:()=>true,allowed:()=>true,clearManualSaleSearch:()=>{clears++;list.hidden=true;}});
 vm.runInContext(erp.slice(start,end),ctx);
 const key=(target,key,options={})=>{let prevented=0,stopped=0;handle({target,key,preventDefault:()=>prevented++,stopPropagation:()=>stopped++,stopImmediatePropagation:()=>stopped++,...options});return {prevented,stopped};};
 assert.equal(key(search,'Enter').prevented,1);assert.deepEqual(clicks,[]);
 assert.equal(key(search,'ArrowDown').prevented,1);assert.equal(focused,'a');
 key(picks[0],'ArrowDown');assert.equal(focused,'b');key(picks[1],'ArrowUp');assert.equal(focused,'a');
 key(picks[0],'ArrowUp');assert.equal(focused,'search');
 key(picks[1],'Enter',{repeat:true});assert.deepEqual(clicks,[]);
 key(picks[1],'Enter',{isComposing:true});assert.deepEqual(clicks,[]);
 key(picks[1],'Enter');assert.deepEqual(clicks,['b']);assert.equal(focused,'search');
 assert.deepEqual(key(picks[0],'Escape'),{prevented:1,stopped:1});assert.equal(clears,1);assert.equal(focused,'search');
 key(picks[0],'Enter');assert.deepEqual(clicks,['b'],'Hidden results never selected');
 ctx.allowed=()=>false;list.hidden=false;assert.equal(key(search,'Enter').prevented,0);assert.deepEqual(clicks,['b']);
});
