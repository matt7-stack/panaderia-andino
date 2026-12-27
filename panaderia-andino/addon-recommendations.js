/* Advisory recommendations only. Entitlements, contracts, trials and prices remain server-controlled. */
(function(root,factory){
 const value=factory();
 if(typeof module==='object'&&module.exports)module.exports=value;
 else root.MattsystemAddonRecommendations=value;
})(typeof globalThis==='object'?globalThis:this,function(){
 'use strict';
 const keys=Object.freeze(['product_scanner','thermal_printing','receivables','delivery','satisfaction_surveys','branches','loyalty_cards']);
 // Each row: scanner, thermal printer, receivables, delivery. Surveys and branches are contextual across rubros.
 const profiles=Object.freeze({
  comercios_generales:'RRRO',restaurantes:'ORLR',cafeterias_bares:'ORLR',panaderias:'OROR',
  despensas_minimercados:'RRRO',tiendas_ropa_calzados:'RROO',ferreterias:'RRRR',electronica_tecnologia:'RRRO',
  carnicerias_pollerias:'OROR',fruterias_verdulerias:'OROR',farmacias:'RROO',distribuidoras:'RRRR',
  talleres_mecanicos:'OORO',barberias_peluquerias:'LOLL',centros_estetica:'LOOL',
  reparacion_celulares_computadoras:'OORO',empresas_servicios:'LORO',otro_rubro:'OOOO',
  minimercados:'RRRO',despensas:'RRRO',tiendas:'RROO'
 });
 const levels=Object.freeze({R:'recommended',O:'optional',L:'low'});
 const hints=Object.freeze({
  recommended:Object.freeze({level:'recommended',label:'Recomendado',priority:0}),
  conditional:Object.freeze({level:'conditional',label:'Si tiene varias sucursales',priority:1}),
  optional:Object.freeze({level:'optional',label:'Opcional',priority:2}),
  low:Object.freeze({level:'low',label:'Poco necesario',priority:3}),
  restricted:Object.freeze({level:'restricted',label:'Solo administración de MATTSYSTEM',priority:4})
 });
 function recommendation(industry,key){
  if(key==='matt_ai')return hints.restricted;
  if(key==='branches')return hints.conditional;
  if(key==='satisfaction_surveys')return hints.optional; // Platform-administered surveys about the system, not a customer CRM.
  const index=keys.indexOf(key),profile=Object.hasOwn(profiles,industry)?profiles[industry]:profiles.otro_rubro;
  return hints[index>=0&&index<4?levels[profile[index]]||'optional':'optional'];
 }
 function order(items,industry,keyOf=item=>item.module_key||item.key){
  return (Array.isArray(items)?items:[]).map((item,index)=>({item,index,priority:recommendation(industry,keyOf(item)).priority}))
   .sort((a,b)=>a.priority-b.priority||a.index-b.index).map(x=>x.item);
 }
 function refresh(container,industry){
  if(!container)return;
  const nodes=Array.from(container.querySelectorAll('[data-addon-recommendation]'));
  for(const badge of nodes){
   const hint=recommendation(industry,badge.dataset.addonRecommendation);
   badge.textContent=hint.label;
   badge.dataset.recommendationLevel=hint.level;
   // Set color by existing theme classes; keep text for accessibility.
   badge.classList.toggle('text-success',hint.level==='recommended');
   badge.classList.toggle('text-muted',hint.level!=='recommended');
  }
  // Rearrange only direct recommendation cards, preserving all inputs, values and event listeners.
  const cards=Array.from(container.children).filter(el=>el.hasAttribute('data-addon-recommendation-card'));
  const sorted=order(cards,industry,card=>card.dataset.addonRecommendationCard);
  if(sorted.some((card,i)=>card!==cards[i]))for(const card of sorted)container.append(card);
 }
 return Object.freeze({recommendation,order,refresh,industries:()=>Object.keys(profiles),keys:()=>[...keys]});
});
