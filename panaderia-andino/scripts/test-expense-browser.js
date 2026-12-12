#!/usr/bin/env node
'use strict';

// Real Chromium UI test with an intercepted synthetic page and mocked API.
// It uses neither credentials nor a live server/database.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {chromium}=require('playwright');
const BUSINESS='10000000-0000-4000-8000-000000000001',BRANCH='20000000-0000-4000-8000-000000000001',OTHER='20000000-0000-4000-8000-000000000002';
const root=path.join(__dirname,'..'),html=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
const begin=html.indexOf('  window.PanaderiaExpenseProtocol=1;'),end=html.indexOf("  $('#movementSearch')",begin);
assert(begin>0&&end>begin);
const bridge=html.slice(begin,end),form=fs.readFileSync(path.join(root,'business-expenses.js'),'utf8');

async function main(){
  const executable=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  const browser=await chromium.launch({headless:true,...(executable?{executablePath:executable}:{}),args:['--no-sandbox']});
  const passed=[],page=await browser.newPage();
  const record=label=>{passed.push(label);process.stdout.write('PASS '+label+'\n');};
  try{
    await page.route('**/*',route=>route.fulfill({contentType:'text/html',body:`<!doctype html><html><body><section id="page-erp"><div class="page-heading">Gastos</div><select id="erpBranchSelect"><option value="${BRANCH}">Sucursal A</option><option value="${OTHER}">Sucursal B</option><option value="all">Consolidado</option></select></section></body></html>`}));
    await page.addInitScript(({business,bridge,form})=>{
      window.$=selector=>document.querySelector(selector);
      window.PanaderiaAuth={user:{id:'30000000-0000-4000-8000-000000000001',businessId:business,role:'admin',businessConfig:{modules:['cash','reports']},permissions:{}},api:async(endpoint,options)=>{
        const payload=JSON.parse(options.body),requests=JSON.parse(sessionStorage.getItem('qa_requests')||'[]');requests.push({endpoint,headers:options.headers,payload});sessionStorage.setItem('qa_requests',JSON.stringify(requests));
        const mode=sessionStorage.getItem('qa_mode')||'ok';
        if(mode==='closed')throw Object.assign(new Error('Caja cerrada'),{status:409,code:'EXPENSE_CASH_CLOSED'});
        const complete=()=>{
          const ledger=JSON.parse(sessionStorage.getItem('qa_ledger')||'{}'),replayed=!!ledger[payload.requestId];
          const receipt=ledger[payload.requestId]||{requestId:payload.requestId,branchId:payload.branchId,saved:payload.items.length,cashMovements:payload.items.filter(item=>item.payment==='Efectivo'&&item.cashMode==='current').length,historicalCashExpenses:payload.items.filter(item=>item.payment==='Efectivo'&&item.cashMode==='historical').length};
          ledger[payload.requestId]=receipt;sessionStorage.setItem('qa_ledger',JSON.stringify(ledger));return {...receipt,replayed};
        };
        if(mode==='hold')return new Promise(resolve=>{window.qaResolve=()=>resolve(complete());});
        const result=complete();if(mode==='uncertain')throw new Error('Respuesta perdida después del registro');return result;
      }};
      (0,eval)(bridge);(0,eval)(form);
    },{business:BUSINESS,bridge,form});
    await page.goto('https://expense-qa.invalid/');
    await page.locator('#bulkExpenseForm').waitFor();
    assert.equal(await page.locator('.bulk-expense-row').count(),1);assert(await page.locator('#bulkExpenseScope').textContent().then(text=>text.includes('Sucursal A')));record('missing expense panel is mounted and scoped to selected branch');
    await page.locator('[data-expense-description]').fill('Harina prueba');await page.locator('[data-expense-amount]').fill('100');
    await page.evaluate(()=>sessionStorage.setItem('qa_mode','uncertain'));
    await page.locator('#saveBulkExpenses').click();await page.getByRole('button',{name:'Comprobar y reintentar la misma carga'}).waitFor();
    assert(await page.locator('[data-expense-description]').isDisabled());record('uncertain response preserves request and locks editing');
    const requestId=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa_requests'))[0].payload.requestId);
    await page.reload();await page.getByRole('button',{name:'Comprobar y reintentar la misma carga'}).waitFor();
    assert.equal(await page.locator('[data-expense-description]').inputValue(),'Harina prueba');assert(await page.locator('[data-expense-description]').isDisabled());record('pending request survives a real reload in the same tab');
    await page.evaluate(()=>sessionStorage.setItem('qa_mode','ok'));await page.locator('#saveBulkExpenses').click();await page.getByText(/Carga ya confirmada: 1 gastos/).waitFor();
    const replayState=await page.evaluate(()=>({requests:JSON.parse(sessionStorage.getItem('qa_requests')),ledger:JSON.parse(sessionStorage.getItem('qa_ledger')),pending:Object.keys(sessionStorage).filter(key=>key.startsWith('mattsystem-expense-pending-v1:'))}));
    assert.equal(replayState.requests.length,2);assert(replayState.requests.every(request=>request.payload.requestId===requestId));assert.equal(Object.keys(replayState.ledger).length,1);assert.equal(replayState.pending.length,0);record('retry after reload returns one receipt with unchanged request UUID');
    assert.equal(await page.locator('[data-expense-description]').inputValue(),'');assert(!(await page.locator('[data-expense-description]').isDisabled()));record('confirmed success clears the form only after server acknowledgement');
    await page.locator('[data-expense-description]').fill('Gasto rechazado');await page.locator('[data-expense-amount]').fill('20');await page.evaluate(()=>sessionStorage.setItem('qa_mode','closed'));await page.locator('#saveBulkExpenses').click();await page.getByText('Caja cerrada',{exact:true}).waitFor();
    assert(!(await page.locator('[data-expense-description]').isDisabled()));assert.equal(await page.locator('[data-expense-description]').inputValue(),'Gasto rechazado');record('definite server rejection unlocks correction without clearing rows');
    await page.locator('[data-expense-payment]').selectOption('Transferencia');assert(await page.locator('[data-expense-cash-mode]').isDisabled());record('noncash payment disables physical cash treatment');
    await page.locator('[data-expense-payment]').selectOption('Efectivo');await page.locator('[data-expense-cash-mode]').selectOption('historical');await page.locator('[data-expense-date]').fill('2025-01-15');
    await page.evaluate(()=>sessionStorage.setItem('qa_mode','ok'));await page.locator('#saveBulkExpenses').click();await page.getByText(/0 salidas de la caja actual y 1 gastos históricos/).waitFor();record('explicit historical mode is sent and described without cash outflow');
    await page.locator('[data-expense-description]').fill('Solicitud en curso A');await page.locator('[data-expense-amount]').fill('50');await page.evaluate(()=>sessionStorage.setItem('qa_mode','hold'));await page.locator('#saveBulkExpenses').click();
    await page.waitForFunction(()=>typeof window.qaResolve==='function');
    const beforeDouble=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa_requests')).length);
    await page.locator('#bulkExpenseForm').evaluate(form=>form.requestSubmit());
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa_requests')).length),beforeDouble);record('second submit while saving makes no duplicate API request');
    await page.locator('#erpBranchSelect').selectOption(OTHER);assert.equal(await page.locator('[data-expense-description]').inputValue(),'');assert(await page.locator('#saveBulkExpenses').isDisabled());
    await page.evaluate(()=>window.qaResolve());await page.waitForFunction(()=>!document.querySelector('#saveBulkExpenses').disabled);
    assert.equal(await page.locator('[data-expense-description]').inputValue(),'');assert.equal(await page.locator('.bulk-expense-result').count(),0);record('late success from branch A never clears or reports success in branch B');
    const sent=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('qa_requests')).at(-1));assert.equal(sent.payload.branchId,BRANCH);assert.equal(sent.headers['x-business-id'],BUSINESS);record('in-flight request keeps its original business and branch');
    await page.locator('[data-expense-description]').fill('Borrador B');await page.locator('[data-expense-amount]').fill('60');await page.locator('#erpBranchSelect').selectOption(BRANCH);assert.equal(await page.locator('[data-expense-description]').inputValue(),'');await page.locator('#erpBranchSelect').selectOption(OTHER);assert.equal(await page.locator('[data-expense-description]').inputValue(),'Borrador B');record('unsaved drafts stay attached to their original branch');
    await page.locator('#erpBranchSelect').selectOption('all');assert(await page.locator('#saveBulkExpenses').isDisabled());record('consolidated view cannot submit expenses');
    await page.evaluate(()=>{window.PanaderiaAuth.user.role='supervisor';window.PanaderiaAuth.user.permissions={'cash.view':true};window.dispatchEvent(new CustomEvent('panaderia:authenticated'));});assert(await page.locator('#bulkExpensePanel').isHidden());record('read-only supervisor does not receive an expense creation form');

    // Representative markup and the actual application stylesheet; no real user data.
    const premium=html.match(/<style id="ms-ui-premium-v1">([\s\S]*?)<\/style>/);
    assert(premium,'UI Premium styles are present in the application');
    const inlineStyles=[...html.matchAll(/^\s*<style(?:\s[^>]*)?>\s*([\s\S]*?)<\/style>/gm)].map(x=>x[1]).join('\n');
    const visual=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1,reducedMotion:'reduce'});
    try {
      await visual.setContent('<!doctype html><html lang="es-PY"><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>'+inlineStyles+'</style></head><body class="platform-admin"><div class="app-shell"><main class="main-content"><div class="page-content"><section class="page-view active" id="page-admin-commercial" data-admin-reference="1"><div class="page-heading"><div><p class="eyebrow">GESTIÓN COMERCIAL</p><h1>Seguimiento de ventas</h1><p class="page-subtitle">Propuestas de clientes</p></div><button class="btn btn-outline-bakery" type="button">Actualizar</button></div><div class="summary-grid admin-business-overview" id="salesPipelineSummary">'+Array.from({length:4},(_,i)=>'<article class="summary-card"><p class="summary-label">'+['Prospectos','En negociación','Ventas ganadas','Valor estimado'][i]+'</p><h2>'+['12','4','3','Gs. 123.456.789.000'][i]+'</h2></article>').join('')+'</div><article class="panel settings-card"><div class="panel-heading"><div><h3>Nuevo prospecto</h3><p>Información de prueba</p></div></div><label class="form-label" for="qaName">Contacto</label><input id="qaName" class="form-control" value="Ejemplo"><button id="qaSave" class="btn btn-bakery" type="button">Guardar</button><div id="qaHidden" hidden>Contenido oculto</div></article></section></div></main></div></body></html>',{waitUntil:'domcontentloaded'});
      // This isolated layout fixture imports the actual first-paint security CSS.
      assert(await visual.locator('.app-shell').isHidden(),'An unauthenticated fixture must keep the shell hidden');
      await visual.evaluate(()=>document.documentElement.setAttribute('data-ms-authenticated','true'));
      assert(await visual.locator('.app-shell').isVisible());
      for(const width of [320,390,768,1440]){
        await visual.setViewportSize({width,height:900});
        const dimensions=await visual.evaluate(()=>{
          const cards=[...document.querySelectorAll('#salesPipelineSummary .summary-card')],grid=document.getElementById('salesPipelineSummary'),control=document.getElementById('qaName'),button=document.getElementById('qaSave');
          return {pageWidth:document.documentElement.scrollWidth,viewport:window.innerWidth,cardWidths:cards.map(c=>c.getBoundingClientRect().width),cardHeights:cards.map(c=>c.getBoundingClientRect().height),cardOverflow:cards.some(c=>c.scrollWidth>c.clientWidth+2),gridWidth:grid.getBoundingClientRect().width,controlHeight:control.getBoundingClientRect().height,controlFont:parseFloat(getComputedStyle(control).fontSize),buttonHeight:button.getBoundingClientRect().height,hidden:getComputedStyle(document.getElementById('qaHidden')).display};
        });
        assert(dimensions.pageWidth<=dimensions.viewport+2,'unexpected horizontal scrolling at '+width+'px');
        assert(!dimensions.cardOverflow,'clipped summary card at '+width+'px');
        assert(dimensions.cardWidths.every(w=>w>0&&w<=dimensions.gridWidth+2),'invalid summary card width at '+width+'px: '+JSON.stringify(dimensions));
        assert(Math.max(...dimensions.cardHeights)-Math.min(...dimensions.cardHeights)<=2,'summary cards are not aligned at '+width+'px: '+JSON.stringify(dimensions));
        assert.equal(dimensions.hidden,'none');
        if(width<768){assert(dimensions.controlHeight>=44);assert(dimensions.controlFont>=16);assert(dimensions.buttonHeight>=44);}
        record('premium summary cards and accessible controls at '+width+'px');
      }
      await visual.evaluate(()=>document.documentElement.setAttribute('data-mattsystem-theme','dark'));
      // Owner summary cards intentionally use a gradient. A transparent computed
      // background-color is not evidence of a transparent rendered card.
      // Resolve every gradient stop through canvas to compare its actual sRGB color.
      const resolveBackgrounds=el=>{
        const style=getComputedStyle(el),canvas=document.createElement('canvas');
        canvas.width=canvas.height=1;const ctx=canvas.getContext('2d',{willReadFrequently:true});
        const solid=color=>{ctx.clearRect(0,0,1,1);ctx.fillStyle='#000';ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const p=ctx.getImageData(0,0,1,1).data;const alpha=p[3]/255;if(alpha<1){const base=getComputedStyle(document.documentElement).getPropertyValue('--ms-ui-bg').trim();ctx.clearRect(0,0,1,1);ctx.fillStyle=base;ctx.fillRect(0,0,1,1);ctx.fillStyle=color;ctx.fillRect(0,0,1,1);const b=ctx.getImageData(0,0,1,1).data;if(b[3]!==255)throw Error('Unresolved backdrop: '+color);return 'rgb('+b[0]+', '+b[1]+', '+b[2]+')';}return 'rgb('+p[0]+', '+p[1]+', '+p[2]+')';};
        if(style.backgroundImage==='none')return [solid(style.backgroundColor)];
        if(!style.backgroundImage.startsWith('linear-gradient('))throw Error('Unexpected card background: '+style.backgroundImage);
        const value=style.backgroundImage.slice('linear-gradient('.length,-1);let depth=0,part='',parts=[];
        for(const ch of value){if(ch==='(')depth++;if(ch===')')depth--;if(ch===','&&depth===0){parts.push(part.trim());part='';}else part+=ch;}parts.push(part.trim());
        const stops=parts.map(p=>p.replace(/\s+-?\d+(?:\.\d+)?%?(?:px)?(?:\s+-?\d+(?:\.\d+)?%?(?:px)?)?$/,'')).filter(p=>CSS.supports('color',p));
        if(stops.length<2)throw Error('Cannot resolve gradient: '+style.backgroundImage);
        return stops.map(solid);
      };
      await visual.evaluate(fn=>{window.qaResolveBackgrounds=Function('return ('+fn+')')();},resolveBackgrounds.toString());
      const dark=await visual.locator('.summary-card').first().evaluate(card=>({backgrounds:window.qaResolveBackgrounds(card),heading:getComputedStyle(card.querySelector('h2')).color}));
      assert(dark.backgrounds.every(color=>{const rgb=color.match(/\d+/g).map(Number);return Math.max(...rgb)<100;}),'Dark card uses a light background');
      record('premium dark theme keeps readable summary cards');
      await visual.locator('#qaHidden').evaluate(el=>{
        const wrap=document.createElement('div');wrap.id='qaStatuses';
        for(const [cls,label] of [['paid','Activo'],['pending','Pendiente'],['cancelled','Cancelado'],['partial','Parcial'],['draft','Borrador']]){
          const badge=document.createElement('span');badge.className='status-pill status-'+cls;badge.textContent=label;wrap.append(badge);
        }
        el.before(wrap);
      });
      const luminance=color=>{const rgb=color.match(/[0-9.]+/g).slice(0,3).map(n=>Number(n)/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
      const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return(Math.max(x,y)+.05)/(Math.min(x,y)+.05);};
      for(const theme of ['light','dark']){
        await visual.evaluate(t=>{document.documentElement.setAttribute('data-mattsystem-theme',t);if(t==='dark')document.documentElement.setAttribute('data-bs-theme','dark');else document.documentElement.removeAttribute('data-bs-theme');},theme);
        await visual.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
        const palette=await visual.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--ms-ui-ink').trim().toUpperCase());assert.equal(palette,theme==='dark'?'#F1F5F9':'#0F172A');
        for(const width of [320,390,768,1440]){
          await visual.setViewportSize({width,height:900});
          const pairs=await visual.evaluate(()=>{
            const button=document.getElementById('qaSave'),card=document.querySelector('.summary-card'),field=document.getElementById('qaName'),status=[...document.querySelectorAll('#qaStatuses .status-pill')];
            const pair=e=>{const s=getComputedStyle(e);return {element:e.id||e.className,fg:s.color,bgs:window.qaResolveBackgrounds(e),font:parseFloat(s.fontSize)};};
            const heading={element:'summary heading',fg:getComputedStyle(card.querySelector('h2')).color,bgs:window.qaResolveBackgrounds(card)};
            return {button:pair(button),heading,status:status.map(pair),field:{border:getComputedStyle(field).borderTopColor,bg:getComputedStyle(field).backgroundColor}};
          });
          for(const pair of [pairs.button,pairs.heading,...pairs.status])assert((pair.bgs||[pair.bg]).every(bg=>contrast(pair.fg,bg)>=4.5),theme+' '+width+'px '+JSON.stringify(pair));
          assert(pairs.status.every(pair=>pair.font>=11),'unreadable status text');
          assert(contrast(pairs.field.border,pairs.field.bg)>=3,'insufficient field border contrast: '+JSON.stringify(pairs.field));
        }
        record('premium '+theme+' theme: button, totals, five states and field boundary contrast at four widths');
      }
      await visual.evaluate(()=>document.body.classList.remove('platform-admin'));
      assert(await visual.locator('#page-admin-commercial').isHidden());
      record('premium styling preserves administrator-only visibility');
    }finally{await visual.close();}

    process.stdout.write(JSON.stringify({result:'passed',checks:passed.length,network:'intercepted synthetic page only; no live HTTP or database'},null,2)+'\n');
  }finally{await browser.close();}
}
main().catch(error=>{process.stderr.write(error.stack+'\n');process.exitCode=1;});
