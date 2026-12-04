#!/usr/bin/env node
'use strict';
// Browser checks for mobile readability. Uses actual MATTSYSTEM CSS and synthetic
// markup; no authentication credentials, network services or customer data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const html = fs.readFileSync(path.join(__dirname, '..', 'app.bundle.html'), 'utf8');
const head = html.slice(0, html.indexOf('</head>')); // Exclude printable-document CSS strings in inline application scripts.
const styles = Array.from(head.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi), match => match[0]).join('\n');
assert.match(styles, /mattsystem-mobile-readable-v54/);

const pageMarkup = `<!doctype html><html lang="es"><head>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0}.row{display:flex;flex-wrap:wrap}.row>.col-6{flex:0 0 50%;max-width:50%}@media(min-width:992px){.row>.col-lg-4{flex:0 0 33.333%;max-width:33.333%}}</style>
${styles}</head><body class="platform-admin"><div class="app-shell">
<aside class="sidebar" id="sidebar"><nav class="nav-menu"><a class="nav-link" href="#administracion">Administración</a><a class="nav-link" href="#admin-licencias">Licencias</a><a class="nav-link" href="#admin-support">Soporte</a><a class="nav-link" href="#salud-sistema">Panel de salud</a></nav></aside>
<main class="main-content"><header class="topbar">
<button class="mobile-menu-button" id="menuToggle">Menú</button>
<div class="breadcrumb-label"><strong>Licencias y configuración</strong></div>
<div class="topbar-actions"><span class="topbar-current-date">03 dic 2026</span></div>
</header><div class="page-content"><section class="page-view active" id="page-admin-licencias">
<div class="page-heading"><h1>Administración de licencias</h1></div>
<div class="summary-grid"><article class="summary-card"><p class="summary-label">Usuarios activos</p><h2>120</h2></article><article class="summary-card"><p class="summary-label">Balance mensual</p><h2>Gs. 1.200.000</h2></article></div>
<article class="panel"><div class="panel-heading"><h3>Registrar licencia</h3><p>Completá las condiciones de tu licencia.</p></div>
<form class="settings-form" id="licenseCreateForm"><div class="row license-create-grid">
<div class="col-6 col-lg-4"><label class="form-label" for="business">Negocio</label><select id="business" class="form-select"><option>Seleccionar negocio</option></select></div>
<div class="col-6 col-lg-4"><label class="form-label" for="plan">Plan</label><select id="plan" class="form-select"><option>Básica</option></select></div>
<div class="col-6 col-lg-4"><label class="form-label" for="monthly">Cuota mensual</label><input id="monthly" class="form-control" value="120000"></div>
</div><div class="form-actions"><button type="button" class="btn btn-bakery">Guardar licencia</button></div></form></article>
<article class="panel"><div class="panel-heading"><h3>Licencias existentes</h3></div>
<div class="table-responsive"><table class="table"><thead><tr><th>Negocio</th><th>Licencia</th><th>Estado</th><th>Vencimiento</th><th>Acciones</th></tr></thead><tbody><tr><td>Negocio de ejemplo</td><td>Empresarial</td><td>Activa</td><td>2027-12-03</td><td><button class="btn">Gestionar</button></td></tr></tbody></table></div></article>
</section></div></main></div></body></html>`;

(async () => {
  const browser = await chromium.launch({headless:true,args:['--no-sandbox'],...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH} : {})});
  let checks = 0;
  try {
    const page = await browser.newPage();
    for (const width of [320,375,390,430,575,767,768,1024]) {
      await page.setViewportSize({width,height:850});
      await page.setContent(pageMarkup);
      const metrics = await page.evaluate(() => {
        const style = selector => getComputedStyle(document.querySelector(selector));
        const rect = selector => document.querySelector(selector).getBoundingClientRect();
        const columns = [...document.querySelectorAll('#licenseCreateForm .license-create-grid > div')].map(el => el.getBoundingClientRect());
        const wrapper = document.querySelector('.table-responsive');
        return {
          viewport:innerWidth,
          horizontalOverflow:document.documentElement.scrollWidth - innerWidth,
          bodyFont:parseFloat(style('body').fontSize),
          inputFont:parseFloat(style('#monthly').fontSize),
          inputHeight:rect('#monthly').height,
          buttonFont:parseFloat(style('.form-actions .btn').fontSize),
          buttonHeight:rect('.form-actions .btn').height,
          headingFont:parseFloat(style('.page-heading h1').fontSize),
          labelFont:parseFloat(style('.form-label').fontSize),
          summaryCols:style('.summary-grid').gridTemplateColumns.split(' ').length,
          columnsSameRow:columns[0].top === columns[1].top,
          columnWidths:columns.map(c=>c.width),
          wrapperWidth:wrapper.clientWidth,
          wrapperScrollWidth:wrapper.scrollWidth,
          overflowCandidates:[...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.left>=0&&r.right>innerWidth+2&&getComputedStyle(el).position!=='fixed';}).slice(0,12).map(el=>({tag:el.tagName,cls:el.className,id:el.id,right:Math.round(el.getBoundingClientRect().right),scroll:el.scrollWidth,client:el.clientWidth})),
          offenders: [...document.querySelectorAll('body *')].filter(el=>{const r=el.getBoundingClientRect();return r.right > innerWidth+2 && r.width>0 && getComputedStyle(el).position !== 'fixed' && !el.closest('.table-responsive');}).slice(0,12).map(el=>({element:el.tagName,selector:el.id||String(el.className||'').slice(0,70),right:Math.round(el.getBoundingClientRect().right),width:Math.round(el.getBoundingClientRect().width)}))
        };
      });
      assert(metrics.horizontalOverflow <= 2, `Page overflows viewport ${width}px: ${JSON.stringify(metrics)}`);
      assert(metrics.headingFont >= 19, `Heading too small at ${width}px`);
      if(width <= 767) {
        assert(metrics.bodyFont >= 14, `Body too small at ${width}px`);
        assert(metrics.inputFont >= 16, `Input triggers browser zoom at ${width}px`);
        assert(metrics.inputHeight >= 44, `Input touch size too small at ${width}px`);
        assert(metrics.buttonFont >= 13 && metrics.buttonHeight >= 44, `Button unreadable at ${width}px`);
        assert(metrics.labelFont >= 13, `Label too small at ${width}px`);
        if(width <= 575) assert(metrics.wrapperScrollWidth > metrics.wrapperWidth, `Table not independently scrollable at ${width}px`);
      }
      if(width <= 575) {
        assert(!metrics.columnsSameRow, `License form should be one column at ${width}px`);
        assert(metrics.summaryCols === 1, `Summary should be one column at ${width}px`);
      }
      checks++;
      console.log('PASS mobile/tablet',width+'px',JSON.stringify(metrics));
    }
    await page.setViewportSize({width:390,height:844});
    await page.setContent(pageMarkup);
    await page.evaluate(()=>document.body.classList.remove('platform-admin'));
    const client = await page.evaluate(()=>({
      display:getComputedStyle(document.querySelector('#menuToggle')).display,
      navOverflow:getComputedStyle(document.querySelector('.sidebar .nav-menu')).overflowX,
      scrollWidth:document.documentElement.scrollWidth
    }));
    assert.equal(client.display,'none','Customer should keep the existing horizontal navigation rather than a dead menu button');
    assert(client.scrollWidth <= 392,'Customer mobile shell should not overflow');
    checks++;
    console.log('PASS client mobile navigation',JSON.stringify(client));
    console.log(JSON.stringify({ok:true,checks,environment:'local synthetic browser fixture, original application CSS'},null,2));
  } finally { await browser.close(); }
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
