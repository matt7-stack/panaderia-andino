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
 vm.runInContext(slice+';this.match=matchScannedProduct;this.add=addScannedProduct;this.panel=scannerPanel;',ctx);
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
