#!/usr/bin/env node
'use strict';
// Exercises all nine new layouts using the actual shipped page markup and
// styles, isolated from production credentials, APIs and customer data.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'..');
const html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const nav=fs.readFileSync(path.join(root,'admin-nav.js'),'utf8');
const start=nav.indexOf('/* MATTSYSTEM: nine approved owner reference workspaces');
assert(start>=0);
const script=nav.slice(start);
const ids=['admin-matt-ai','reportes-globales','admin-equipo','admin-commercial','admin-cotizador','admin-support','admin-version-published','admin-contracts','admin-precios'];
(async()=>{
 const browser=await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 try{
  for(const id of ids){
   const page=await browser.newPage({viewport:{width:1440,height:900}});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('**/*',r=>r.abort());
   await page.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body class="platform-admin"><main class="page-content"></main></body></html>');
   await page.evaluate(({html,id})=>{
     const source=new DOMParser().parseFromString(html,'text/html');
     for(const style of source.querySelectorAll('style'))document.head.append(style.cloneNode(true));
     const css=document.createElement('style');
     css.textContent='body{margin:0}.page-content{width:100%;margin:0;padding:12px;box-sizing:border-box}.page-view.active{display:block!important}.form-control,.form-select{max-width:100%;box-sizing:border-box}.table-responsive{overflow-x:auto;max-width:100%}';
     document.head.append(css);
     const section=source.getElementById('page-'+id);if(!section)throw Error('Missing '+id);
     section.querySelectorAll('script').forEach(n=>n.remove());
     section.classList.add('active');
     document.querySelector('main').append(section);
     window.originals=[...section.querySelectorAll('[id]')];
     window.PanaderiaAuth={user:{id:'qa-client',isPlatformAdmin:false}};
     window.PanaderiaAuthReady=Promise.resolve(window.PanaderiaAuth.user);
     if(id==='admin-matt-ai'){
       window.assistantHome=document.createComment('matt-ai-assistant-home');
       document.getElementById('maiAssistantPanel').before(window.assistantHome);
     }
   },{html,id});
   await page.addScriptTag({content:script});
   assert.equal(await page.locator('.nine-hero').count(),0,'Client received owner layout '+id);
   await page.evaluate(id=>{
      window.PanaderiaAuth.user={id:'qa-admin',isPlatformAdmin:true};
      document.body.classList.add('admin-support-mode');
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
   },id);
   assert.equal(await page.locator('.nine-hero').count(),0,'Business assistance received owner layout '+id);
   await page.evaluate(id=>{
      document.body.classList.remove('admin-support-mode');
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
      window.dispatchEvent(new CustomEvent('panaderia:pagenavigate',{detail:{page:id}}));
   },id);
   assert.equal(await page.locator('.nine-hero').count(),1,'Repeated navigation '+id);
   assert.equal(await page.locator('.nine-workspace').count(),1);
   assert(await page.evaluate(()=>window.originals.every(n=>n.isConnected&&document.getElementById(n.id)===n)),'An original control was removed or duplicated '+id);
   if(id==='admin-matt-ai'){
     assert(await page.evaluate(()=>{
       const assistant=document.getElementById('maiAssistantPanel'),home=window.assistantHome;
       if(!home.isConnected||!home.parentElement.closest('.nine-main'))return false;
       const dialog=document.createElement('div');document.body.append(dialog);dialog.append(assistant);
       home.after(assistant);dialog.remove();
       return assistant.isConnected&&assistant.closest('.nine-main')!==null;
     }),'Account assistant restore anchor was detached');
   }
   if(id==='admin-commercial'){
     await page.evaluate(()=>{
       document.getElementById('salesPipelineList').innerHTML='<table><tbody><tr data-pipeline-row="qa" data-business-name="QA"><td><strong>Prospecto QA</strong></td><td><select data-field="stage"><option value="new">Nuevo</option></select></td><td><input data-field="estimatedValue" value="123000"></td><td></td><td><span>Sin fecha</span><input data-field="nextFollowUpAt"></td></tr></tbody></table>';
     });
     await page.locator('.nine-kanban-card').waitFor();
     assert.match(await page.locator('.nine-kanban-card').textContent(),/Prospecto QA/);
   }
   for(const width of [320,390,768,1440]){
     await page.setViewportSize({width,height:900});
     const rect=await page.locator('.nine-workspace').boundingBox();
     const hero=await page.locator('.nine-hero').boundingBox();
     assert(rect&&rect.width>0&&rect.x>=-1&&rect.x+rect.width<=width+2,'Workspace outside viewport '+id+' '+width+' '+JSON.stringify(rect));
     assert(hero&&hero.width>0&&hero.x>=-1&&hero.x+hero.width<=width+2,'Hero outside viewport '+id+' '+width);
   }
   assert.deepEqual(errors,[],'Browser errors '+id);
   await page.close();
   console.log('PASS administrator reference layout '+id+': owner only, original controls, repeated navigation and four viewport sizes');
  }
 }finally{await browser.close();}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});
