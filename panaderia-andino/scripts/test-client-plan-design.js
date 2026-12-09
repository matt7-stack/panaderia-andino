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
