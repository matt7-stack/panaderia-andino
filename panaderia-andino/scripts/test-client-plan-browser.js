'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const html=fs.readFileSync(path.join(__dirname,'..','app.bundle.html'),'utf8');
const script=html.match(/<script id="ms-client-plan-design">([\s\S]*?)<\/script>/)[1];
(async()=>{
  const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    await page.route('**/*',r=>r.abort());
    await page.setContent('<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body><main class="page-content"></main></body></html>');
    await page.evaluate(html=>{
      const source=new DOMParser().parseFromString(html,'text/html');
      for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
      const dashboard=source.getElementById('page-dashboard');dashboard.classList.add('active');document.querySelector('main').append(dashboard);
      window.PanaderiaAuth={user:null};
    },html);
    await page.addScriptTag({content:script});
    for(const [plan,name,cols] of [['basic','Básico',2],['professional','Profesional',4],['enterprise','Empresa',4]]){
      await page.evaluate(plan=>{window.PanaderiaAuth.user={role:'admin',license:{valid:true,plan}};window.dispatchEvent(new Event('panaderia:authenticated'));},plan);
      assert.match(await page.locator('#msClientPlanLabel').textContent(),new RegExp(name));
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>document.documentElement.dataset.mattsystemTheme=theme,theme);
        for(const width of [320,390,768,1440]){
          await page.setViewportSize({width,height:900});
          const metrics=await page.evaluate(()=>({cols:getComputedStyle(document.querySelector('#page-dashboard>.summary-grid')).gridTemplateColumns.split(' ').length,width:document.documentElement.scrollWidth,viewport:innerWidth,controls:document.querySelectorAll('#page-dashboard [data-open-movement]').length}));
          assert.equal(metrics.cols,width<576?1:width<1100?2:cols,JSON.stringify({plan,width,metrics}));
          assert(metrics.width<=width+2,'Client overflow '+JSON.stringify({plan,width,metrics}));
          assert.equal(metrics.controls,1);
        }
      }
    }
    await page.evaluate(()=>{window.PanaderiaAuth.user={isPlatformAdmin:true,license:{valid:true,plan:'enterprise'}};document.body.classList.add('platform-admin');window.dispatchEvent(new Event('panaderia:authenticated'));});
    assert.equal(await page.locator('#msClientPlanLabel').isVisible(),false);
    assert.equal(await page.evaluate(()=>document.body.dataset.msClientPlan),undefined);
    console.log('PASS client license designs: three plans, four viewports, both themes and platform isolation');
  }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
