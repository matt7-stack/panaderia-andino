'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
const script=html.match(/<script id="ms-client-plan-design">([\s\S]*?)<\/script>/)[1];
test('authenticated plan determines presentation, regardless of payment or personal level',()=>{
  const listeners={},label={hidden:true,textContent:''},body={dataset:{}};
  const window={PanaderiaAuth:{user:null},addEventListener:(event,fn)=>listeners[event]=fn};
  vm.runInNewContext(script,{window,document:{body,getElementById:id=>id==='msClientPlanLabel'?label:null},Promise});
  for(const [plan,name] of [['basic','Básico'],['professional','Profesional'],['enterprise','Empresa']]){
    for(const role of ['admin','supervisor','employee']){
      window.PanaderiaAuth.user={role,license:{valid:true,plan,billingCycle:'permanent'},experience:'simple'};
      listeners['panaderia:authenticated']();
      assert.equal(body.dataset.msClientPlan,plan);assert.equal(label.hidden,false);assert(label.textContent.includes(name));
    }
  }
  for(const user of [null,{role:'admin',isPlatformAdmin:true,license:{valid:true,plan:'enterprise'}},{role:'admin',is_platform_admin:true,license:{valid:true,plan:'enterprise'}},{role:'admin',license:{valid:false,plan:'enterprise'}},{role:'admin',license:{valid:true,plan:'unknown'}},{role:'admin',license:{valid:true,plan:'__proto__'}}]){
    window.PanaderiaAuth.user=user;listeners['panaderia:pagenavigate']();assert.equal(body.dataset.msClientPlan,undefined);assert.equal(label.hidden,true);assert.equal(label.textContent,'');
  }
});
test('login and session use the selected license plan and existing entitlement fields',()=>{
  assert.equal((api.match(/lic\.plan AS license_plan/g)||[]).length,2);
  assert.match(api,/SELECT l\.license_code, l\.system_name, l\.status, l\.expires_at, l\.modules, l\.device_limit, l\.plan,/);
  assert.match(api,/SELECT l\.license_code,l\.system_name,l\.status,l\.expires_at,l\.device_limit,l\.modules,l\.plan,/);
  assert.match(api,/plan:u\.license_is_valid === true && \['basic','professional','enterprise'\]\.includes\(u\.license_plan\) \? u\.license_plan : null/);
  assert.match(api,/modules:Array\.isArray\(u\.license_modules\) && u\.license_is_valid === true/);
  assert.match(html,/No modifica permisos ni licencia/);
  assert(!/fetch\(|\.api\(|localStorage|sessionStorage/.test(script));
});

test('trial only exposes actual license modules, not templates or unrelated addon responses',()=>{
 const start=html.indexOf('  const BUSINESS_MODULE_META={'),end=html.indexOf('  let activeLicensedModule=null;',start);
 assert.ok(start>=0&&end>start);
 const ctx=vm.createContext({});
 vm.runInContext(html.slice(start,end)+'\nthis.keys=licensedModuleKeys;this.available=clientModuleAvailable;this.page=clientPageAllowed;this.operational=clientOperationalKeys;this.setAddon=u=>{addonScope=clientModuleScope(u);enabledBusinessAddons.add("receivables");};',ctx);
 const u={id:'qa',businessId:'b',role:'admin',license:{valid:true,isTrial:true,modules:['dashboard','movements','products','__proto__']},businessConfig:{modules:['dashboard','movements','products','employees','cash','inventory','delivery'],licensedModules:['employees','cash']}};
 assert.deepEqual(Array.from(ctx.keys(u)),['dashboard','movements','products']);
 ctx.setAddon(u);assert.deepEqual(Array.from(ctx.operational(u)),['movements','products']);
 assert.equal(ctx.page(u,'empleados'),false);assert.equal(ctx.available(u,'receivables'),false);assert.equal(ctx.page(u,'movimientos'),true);
 const staff={...u,role:'supervisor',permissions:{'products.view':true}};
 assert.deepEqual(Array.from(ctx.operational(staff)),['products']);
 assert.equal(ctx.page({...u,license:{valid:false,modules:['dashboard','products']}},'productos'),false);
 assert.deepEqual(Array.from(ctx.keys({...u,license:{valid:true,isTrial:true}})),[]);
 const paid={...u,license:{...u.license,isTrial:false}};
 ctx.setAddon(paid);assert.equal(ctx.available(paid,'receivables'),true);
 assert.equal(ctx.available({...paid,id:'other'},'receivables'),false);
 assert.equal(ctx.page({...u,license:{valid:true,isTrial:true,modules:['dashboard']}},'modulos'),false);
 assert.match(api,/isTrial:u\.license_is_trial === true/);
 const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 assert.match(erp,/Pérdida de inventario/);assert.doesNotMatch(erp,/>Merma<|Cantidad de merma/);
 assert.match(html,/ms-client-visual-refresh-20261211/);
});

test('industry names are consistent across 21 profiles and never mutate license data',()=>{
 const code=html.match(/<script id="ms-industry-profiles">([\s\S]*?)<\/script>/)[1];
 const window={};vm.runInNewContext(code,{window});
 const profile=window.MattsystemIndustryProfiles;
 const expected=[
 ['restaurantes','Inventario de cocina','Pedidos y cocina','Mi menú online'],
 ['cafeterias_bares','Stock de alimentos y bebidas','Pedidos y cocina','Mi carta online'],
 ['panaderias','Stock de ingredientes y productos','Pedidos y entregas','Mi catálogo online'],
 ['despensas_minimercados','Stock y reposición','Pedidos y entregas','Mi tienda online'],
 ['ferreterias','Stock de materiales','Pedidos y despacho','Mi catálogo online'],
 ['distribuidoras','Stock de mercadería','Pedidos y distribución','Mi catálogo mayorista'],
 ['barberias_peluquerias','Stock de productos e insumos','Pedidos de servicios','Mis servicios online']
 ];
 const user=industry=>({role:'admin',license:{valid:true,plan:'basic',modules:['cash','inventory','products','delivery']},businessConfig:{industry,modules:['cash','inventory','products','delivery']}});
 assert.equal(profile.keys().length,21);
 for(const id of profile.keys()){
   const u=user(id),before=JSON.stringify(u),keys=u.license.modules.slice();
   for(const key of keys)assert.equal(typeof profile.title(u,key,key),'string');
   assert.equal(profile.pageTitle(u,'pedidos','Pedidos'),['restaurantes','cafeterias_bares'].includes(id)?'Caja de pedidos':profile.title(u,'delivery','Pedidos'));
   assert.equal(profile.pageTitle(u,'productos','Disponibilidad'),profile.title(u,'products','Disponibilidad'));
   assert.equal(JSON.stringify(u),before);
   assert.deepEqual(u.license.modules,keys);
 }
 for(const [id,inventory,delivery,catalog] of expected){
   const u=user(id);
   assert.equal(profile.title(u,'inventory','Inventario'),inventory);
   assert.equal(profile.title(u,'delivery','Pedidos'),delivery);
   assert.equal(profile.pageTitle(u,'pedidos','Pedidos'),['restaurantes','cafeterias_bares'].includes(id)?'Caja de pedidos':delivery);
   assert.equal(profile.pageTitle(u,'catalogo','Mi catálogo online'),catalog);
 }
 const restaurant=user('restaurantes');
 assert.equal(profile.title({...restaurant,role:'employee',permissions:{'delivery.kitchen':true}},'delivery','Pedidos'),'Cocina');
 assert.equal(profile.title({...restaurant,role:'employee',permissions:{'delivery.dispatch':true}},'delivery','Pedidos'),'Repartos');
 assert.equal(profile.title({...restaurant,role:'employee',permissions:{'delivery.manage':true}},'delivery','Pedidos'),'Pedidos y cocina');
 assert.equal(profile.title({...restaurant,isPlatformAdmin:true},'inventory','Inventario'),'Inventario');
 assert.equal(profile.title({...restaurant,is_platform_admin:true},'inventory','Inventario'),'Inventario');
 assert.equal(profile.title(user('unknown'),'inventory','Inventario'),'Inventario');
 const erp=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const staff=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
 assert.match(erp,/esc\(moduleTitle\(key\)\)/);
 assert.match(erp,/data-erp-tab="\'\+key/);
 assert.match(staff,/MattsystemIndustryProfiles\?\.title\(authUser\(\),group\.module/);
 assert.match(staff,/data-permission="\'\s*\+\s*escapeHtml\(key\)/);
});

function previewModel(){
 const window={};
 for(const id of ['ms-industry-profiles','ms-license-menu-preview']){
  const code=html.split('<script id="'+id+'">')[1].split('</script>')[0];
  vm.runInNewContext(code,{window});
 }
 return window.MattsystemMenuPreview.model;
}
test('preview uses industry titles and separates extras without changing plan access',()=>{
 const model=previewModel();
 const plan=Object.freeze(['products','sales','products']);
 const selected=Object.freeze(['sales','inventory','delivery']);
 const result=model({industry:'restaurantes',included:plan,extra:selected,online:true});
 assert.deepEqual([...result.groups[0]].sort(),['Platos y disponibilidad','Punto de venta','Mi menú online'].sort());
 assert.deepEqual([...result.groups[1]],['Pedidos y cocina','Inventario de cocina']);
 assert.equal(plan.length,3);
});
test('preview never carries a catalog grant to a different selection',()=>{
 const model=previewModel(),draft={industry:'barberias_peluquerias',included:['products']};
 assert.ok(model({...draft,online:true}).groups[0].includes('Mis servicios online'));
 for(const online of [false,null,undefined]){
  const view=model({...draft,online});
  assert.equal(view.groups[0].length,1);
  assert.equal(view.pending,online==null);
 }
 assert.equal(model({...draft,included:[],online:true}).groups[0].length,0);
 assert.match(html,/createCatalogState.businessId===id\?createCatalogState.enabled:null/);
});
test('disabled and unfinished modules are not advertised',()=>{
 const result=previewModel()({industry:'otro_rubro',included:['sales'],extra:['cash','inventory'],catalog:[
 {module_key:'cash',implemented:false},{module_key:'inventory',active:false},{module_key:'sales',title:'Ventas'}
 ]});
 assert.equal(result.groups[1].length,0);
 assert.equal(result.groups[0][0],'Ventas');
});
test('retired industries are excluded only from the new business selector',()=>{
 const source=html.split("const industrySelect=fields.querySelector('#businessIndustry');")[1].split('const industryPreview=')[0];
 const removed=[];
 const options=['restaurantes','carnicerias_pollerias','fruterias_verdulerias','farmacias'].map(value=>({value,remove(){removed.push(value)}}));
 vm.runInNewContext(source,{industrySelect:{options}});
 assert.deepEqual(removed,['carnicerias_pollerias','fruterias_verdulerias']);
 for(const industry of removed)assert.match(html.split('id="editBusinessIndustry"')[1].split('</select>')[0],new RegExp(industry));
});

function productTools(){
 const source=fs.readFileSync(path.join(root,'operations-tools.js'),'utf8');
 return vm.runInNewContext('(()=>{'+source.slice(source.indexOf('const parseCSV ='),source.indexOf('let xlsxLoadPromise'))+source.slice(source.indexOf('function productRows('),source.indexOf('function productPreview('))+'return {productRows,parseCSV}})()');
}
test('product import preserves integer prices and reads Spanish headings and availability',()=>{
 const {productRows,parseCSV}=productTools();
 const rows=productRows(parseCSV('Nombre;Precio (Gs.);Categoría;Disponibilidad\nCafé;120.000;Bebidas;Sin stock\nTé;120000;Bebidas;Disponible',true));
 assert.equal(rows[0].price,120000);
 assert.equal(rows[0].category,'Bebidas');
 assert.equal(rows[0].available,false);
 assert.equal(rows[1].available,true);
 assert.equal(rows[1].price,120000);
 assert.equal(productRows([{Producto:'Prueba',Precio:0}])[0].price,0);
});
test('product imports reject missing, ambiguous and invalid amounts instead of accepting zero',()=>{
 const {productRows,parseCSV}=productTools();
 for(const value of ['',null,'120.00','1,200','-1','120.000.1',1.5,'abc'])assert.throws(()=>productRows([{Nombre:'Café',Precio:value}]),/Precio/);
 assert.throws(()=>productRows([{Nombre:'Café',Precio:120,price:500}]));
 assert.throws(()=>parseCSV('Nombre,Precio\nCafé,120,000',true));
 assert.throws(()=>parseCSV('Nombre,Precio,Precio\nCafé,120,000',true));
});
