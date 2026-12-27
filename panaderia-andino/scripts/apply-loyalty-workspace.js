'use strict';
// The committed application bundle is large; use exact, guarded idempotent edits
// during the existing build step, before source validation and asset fingerprinting.
function patchLoyalty(source){
 const edits=[
  ['<a class="nav-link" href="#dispositivos" data-page-link="dispositivos" hidden aria-hidden="true"><i class="bi bi-printer"></i><span>Dispositivos e impresión</span></a>','<a class="nav-link" href="#dispositivos" data-page-link="dispositivos" hidden aria-hidden="true"><i class="bi bi-printer"></i><span>Dispositivos e impresión</span></a>\n        <a class="nav-link" href="#fidelidad" data-page-link="fidelidad" hidden aria-hidden="true"><i class="bi bi-gift"></i><span>Fidelidad</span></a>'],
  ['<section class="page-view" id="page-dispositivos" data-page="dispositivos">','<section class="page-view" id="page-fidelidad" data-page="fidelidad"><div class="page-heading"><div><h1><i class="bi bi-gift heading-page-icon"></i> Fidelidad</h1></div></div><div id="msLoyaltyContent" aria-live="polite"></div></section>\n        <section class="page-view" id="page-dispositivos" data-page="dispositivos">'],
  ["if(page==='dispositivos'){link.hidden=platformAdmin||window.MattsystemDevices?.canAccess(user)!==true;link.setAttribute('aria-hidden',String(link.hidden));}","if(page==='dispositivos'){link.hidden=platformAdmin||window.MattsystemDevices?.canAccess(user)!==true;link.setAttribute('aria-hidden',String(link.hidden));}\n      if(page==='fidelidad'){link.hidden=platformAdmin||window.MattsystemLoyalty?.canAccess(user)!==true;link.setAttribute('aria-hidden',String(link.hidden));}"],
  ["if(page==='dispositivos')return window.MattsystemDevices?.canAccess(user)===true;","if(page==='dispositivos')return window.MattsystemDevices?.canAccess(user)===true;\n    if(page==='fidelidad')return window.MattsystemLoyalty?.canAccess(user)===true;"],
  ["const pages=['dashboard','dispositivos','movimientos'","const pages=['dashboard','dispositivos','fidelidad','movimientos'"],
  ["['cocina','repartos','carta','dispositivos'].includes(page)","['cocina','repartos','carta','dispositivos','fidelidad'].includes(page)"],
  ["(page === 'carta' && clientPageAllowed(currentUser,'carta')) ||","(page === 'carta' && clientPageAllowed(currentUser,'carta')) ||\n        (page === 'fidelidad' && clientPageAllowed(currentUser,'fidelidad')) ||"],
  ['<script src="/barcode-camera.js" defer></script>','<script src="/barcode-camera.js" defer></script><script src="/loyalty-workspace.js" defer></script>'],
  ['<script src="/loyalty-workspace.js" defer></script>','<script src="/loyalty-delivery.js" defer></script><script src="/loyalty-workspace.js" defer></script>']
 ];
 for(const [a,b] of edits){
  if(source.includes(b)||a.includes('/barcode-camera.js')&&source.includes('/loyalty-workspace.js'))continue;
  if(source.split(a).length!==2)throw Error('Unexpected loyalty anchor: '+a.slice(0,100));
  source=source.replace(a,()=>b);
 }
 return source;
}
module.exports={patchLoyalty};
if(require.main===module){const fs=require('node:fs'),path=require('node:path'),file=path.resolve(__dirname,'../app.bundle.html'),before=fs.readFileSync(file,'utf8'),after=patchLoyalty(before);if(before!==after)fs.writeFileSync(file,after);console.log('Loyalty workspace: verified');}
