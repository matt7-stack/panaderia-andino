'use strict';
// Exact standalone team portal, actual DOM/CSS/JS, isolated synthetic APIs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..'),origin='https://team-qa.invalid';
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png'};
async function main(){
 const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
 const browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{}),args:['--no-sandbox']});
 try{
  for(const spec of [
    {width:390,theme:'light',scope:'all',permissions:{businesses:'read',support:'direct',licenses:'request',finance:'none'},expected:['businesses','licenses','support']},
    {width:320,theme:'dark',scope:'assigned',permissions:{businesses:'direct',support:'read',finance:'direct',health:'read'},expected:['businesses','support']},
    {width:1440,theme:'dark',scope:'all',permissions:{businesses:'read',support:'direct',health:'request',users:'read',technical:'direct'},expected:['businesses','users','support','technical','health']},
    {width:390,theme:'dark',scope:'all',permissions:{},expected:[]}
  ]){
   const context=await browser.newContext({viewport:{width:spec.width,height:850},colorScheme:spec.theme,serviceWorkers:'block'});
   const page=await context.newPage();page.setDefaultTimeout(12000);const calls=[],errors=[];
   page.on('pageerror',error=>errors.push(error.message));let logged=true;
   const member={id:'qa-member',name:'Lucía QA',email:'lucia@example.invalid',role:'support',active:true,permissions:spec.permissions,moduleViews:{}};
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());if(u.origin!==origin)return route.abort();
    if(u.pathname==='/api/platform-team/member'){
     const body=route.request().postDataJSON()||{command:'list'};calls.push(body);
     let result,status=200;
     if(!logged){status=401;result={error:'Sesión cerrada'};}
     else if(body.command==='list')result={member,scopeMode:spec.scope,requests:[{id:'req',status:'pending',expires_at:'2099-01-01',action:'support.reply',target:'QA',description:'Solicitud ficticia'}]};
     else if(body.command==='work_list')result={tasks:[{id:'task1',title:'Tarea abierta QA',status:'open'},{id:'task2',title:'Tarea cerrada QA',status:'done'}],tickets:[]};
     else if(body.command==='read'){assert(spec.expected.includes(body.section),'No read for forbidden section');result={rows:[{id:'qa',name:'Registro QA'}]};}
     else if(body.command==='logout'){logged=false;result={ok:true};}else throw Error('Unexpected operation '+body.command);
     return route.fulfill({status,contentType:'application/json',body:JSON.stringify(result)});
    }
    const f=path.resolve(root,'.'+u.pathname);if(!f.startsWith(root+path.sep)||!fs.existsSync(f)||!fs.statSync(f).isFile())return route.fulfill({status:404,body:'Not found'});
    return route.fulfill({status:200,contentType:types[path.extname(f)]||'application/octet-stream',body:fs.readFileSync(f)});
   });
   await page.goto(origin+'/equipo.html',{waitUntil:'domcontentloaded'});
   await page.locator('.team-home-hero').waitFor();
   await page.locator('.team-home-task').getByText('Tarea abierta QA').waitFor();
   assert.equal(await page.locator('#title').textContent(),'Inicio');
   assert.equal(await page.locator('.team-home-hero h2').textContent(),'Lucía QA');
   const visual=await page.evaluate(()=>{const hero=getComputedStyle(document.querySelector('.team-home-hero')),stat=getComputedStyle(document.querySelector('.team-home-stat')),body=getComputedStyle(document.body);return {image:hero.backgroundImage,accent:hero.borderInlineStartWidth,card:stat.borderRadius,bg:body.getPropertyValue('--bg').trim().toUpperCase()};});
   assert.deepEqual(visual,{image:'none',accent:'3px',card:'10px',bg:spec.theme==='dark'?'#18162B':'#F6F5FA'},'Unified team palette respects the device theme and compact hero');

   assert.deepEqual((await page.locator('[data-team-home-section]').evaluateAll(ns=>ns.map(n=>n.dataset.teamHomeSection))).sort(),[...spec.expected].sort());
   assert.deepEqual(await page.locator('.team-home-stat strong').allTextContents(),[String(spec.expected.length),'1','1']);
   assert(!calls.some(x=>x.command==='read'),'Opening home should not fetch any module data');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'No horizontal overflow');
   if(spec.width<768){
    await page.locator('#teamBottomNav').waitFor({state:'visible'});
    assert.equal(await page.locator('#teamBottomNav [data-team-bottom="home"]').getAttribute('aria-current'),'page');
    await page.locator('#navToggle').click();await page.locator('#nav').waitFor({state:'visible'});
    const navKeys=await page.locator('#nav [data-team-section]').evaluateAll(ns=>ns.map(n=>n.dataset.teamSection));
    assert.deepEqual(navKeys.sort(),['home','requests',...spec.expected].sort());
    await page.keyboard.press('Escape');assert.equal(await page.locator('#navToggle').getAttribute('aria-expanded'),'false');
   }else assert.equal(await page.locator('#teamBottomNav').isVisible(),false);
   if(spec.expected.length){
    await page.locator('[data-team-home-section="'+spec.expected[0]+'"]').click();
    await page.locator('#content').getByText('Registro QA',{exact:true}).waitFor();
    assert(calls.some(x=>x.command==='read'&&x.section===spec.expected[0]));
    await page.locator('#teamBrandHome').click();await page.locator('.team-home-hero').waitFor();
   }
   await page.locator('.team-home-task-list + button').click();await page.waitForFunction(()=>document.getElementById('title').textContent==='Mis tareas y solicitudes');
   assert.equal(await page.locator('#title').textContent(),'Mis tareas y solicitudes');
   await page.locator('#teamBrandHome').click();await page.locator('.team-home-hero').waitFor();
   await page.locator('#teamAccountToggle').click();await page.locator('#teamOpenPermissions').click();
   const perms=await page.locator('#teamAccountBody .team-account-permissions .row').count();
   assert.equal(perms,spec.expected.length);
   await page.locator('#teamAccountClose').click();
   if(process.env.TEAM_QA_SCREENSHOT_DIR)await page.screenshot({path:path.join(process.env.TEAM_QA_SCREENSHOT_DIR,'team-'+spec.width+'-'+spec.theme+'-'+spec.scope+'.png'),fullPage:false});
   await page.locator('#teamAccountToggle').click();await page.locator('#teamAccountLogout').click();await page.locator('#login').waitFor();
   assert.equal(await page.locator('#teamBottomNav').isVisible(),false);
   assert.equal(await page.locator('[data-team-home-section]').count(),0);assert.deepEqual(errors,[]);
   console.log('PASS member home, authorized modules only, scope, tasks, navigation/account/logout '+spec.width+' '+spec.theme+' '+spec.scope);
   await context.close();
  }
 }finally{await browser.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});
