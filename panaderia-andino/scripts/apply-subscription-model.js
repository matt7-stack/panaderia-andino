'use strict';
// Idempotent guarded changes to the shipped legacy quote UI. No sales UI changes.
function patchSubscriptionModel(source){
 const edits=[
 ["const total=kind==='monthly'?setup+monthly:kind==='annual'?setup+annual:one;const firstYearTotal=setup+(kind==='annual'?annual:monthly*12);",
  "const firstRecurring=kind==='annual'?Math.round((licMonthly*11+(modMonthly+svcMonthly)*12)*(1-num('[data-quote-license=\"annual\"]')/100)):modMonthly+svcMonthly;const total=kind==='permanent'?one:setup+firstRecurring;const firstYearTotal=kind==='permanent'?setup+monthly*12:kind==='annual'?total:setup+licMonthly*11+(modMonthly+svcMonthly)*12;"],
 ["<span>Licencia, configuración y altas</span>","<span>'+(kind==='permanent'?'Licencia, configuración y altas':'Alta y configuración (primer mes del plan incluido)')+'</span>"],
 ["<span>Mensualidad estimada</span>","<span>Cuota posterior (no se cobra hoy)</span>"],
 ["<span>Proyección 12 meses</span>","<span>Renovación anual completa (referencia)</span>"],
 ["quoteMoney(kind==='annual'?annual:kind==='monthly'?setup+monthly:one)","quoteMoney(total)"],
 ["<p>Mensualidad total: '+quoteMoney(d.summary.monthly)+'","<p>'+(d.summary.kind==='permanent'?'Mensualidad de servicios':'Primer mes del plan base incluido en el alta. Cuota posterior')+': '+quoteMoney(d.summary.monthly)+'"],
 ["'Mensualidad total: '+quoteMoney(d.summary.monthly)","(d.summary.kind==='permanent'?'Mensualidad de servicios: ':'Primer mes del plan base incluido. Cuota posterior: ')+quoteMoney(d.summary.monthly)"],
 ["<span>Licencias</span></a>","<span>Suscripciones y licencias</span></a>"]
 ];
 for(const [before,after] of edits){
  if(source.includes(after))continue;
  if(source.split(before).length!==2)throw Error('Unexpected subscription anchor: '+before.slice(0,100));
  source=source.replace(before,()=>after);
 }
 return source;
}
module.exports={patchSubscriptionModel};
if(require.main===module){const fs=require('node:fs'),path=require('node:path'),file=path.resolve(__dirname,'../app.bundle.html'),before=fs.readFileSync(file,'utf8'),after=patchSubscriptionModel(before);if(before!==after)fs.writeFileSync(file,after);}
