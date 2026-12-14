'use strict';
// Gastronomic configuration is a draft until the order and kitchen flow is enabled.
// Never trust an amount sent by a customer; future intake must use stored specs.
const ID=/^[a-z0-9][a-z0-9_-]{0,39}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const MAX_PRICE=1000000000;
const invalid=()=>{const e=new Error('Revisá los tamaños, grupos y opciones del menú.');e.code='MENU_INVALID';e.status=400;throw e;};
function object(v,keys){if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))invalid();return v;}
function integer(v,min,max){if(!Number.isSafeInteger(v)||v<min||v>max)invalid();return v;}
function text(v,max,min=1){if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(v)||v.trim().length<min)invalid();return v.trim();}
function id(v){if(typeof v!=='string'||!ID.test(v))invalid();return v;}
function unique(rows){if(new Set(rows.map(r=>r.id)).size!==rows.length)invalid();return rows;}
function bool(v){if(typeof v!=='boolean')invalid();return v;}
function list(v,max,min=0){if(!Array.isArray(v)||v.length<min||v.length>max)invalid();return v;}
function normalizeSpec(input){
 object(input,['sizes','groups','allowNotes']);
 const sizes=unique(list(input.sizes,8).map(row=>{
  object(row,['id','label','price','maxFlavors','available']);
  return {id:id(row.id),label:text(row.label,60),price:integer(row.price,1,MAX_PRICE),maxFlavors:integer(row.maxFlavors,1,4),available:bool(row.available)};
 }));
 const sizeIds=new Set(sizes.map(s=>s.id));
 const groups=unique(list(input.groups,6).map(group=>{
  object(group,['id','label','kind','min','max','pricing','options']);
  if(!['flavors','options'].includes(group.kind)||!['sum','max'].includes(group.pricing))invalid();
  const options=unique(list(group.options,20,1).map(row=>{
   object(row,['id','label','extra','bySize','available']);
   const bySize=Object.create(null);
   if(row.bySize!==undefined){
    object(row.bySize,[...sizeIds]);
    for(const [key,amount] of Object.entries(row.bySize))bySize[key]=integer(amount,0,MAX_PRICE);
   }
   return {id:id(row.id),label:text(row.label,80),extra:integer(row.extra,0,MAX_PRICE),bySize:Object.fromEntries(Object.entries(bySize)),available:bool(row.available)};
  }));
  const max=integer(group.max,1,Math.min(options.length,group.kind==='flavors'?4:20)),min=integer(group.min,0,max);
  if(group.kind==='flavors'&&sizes.some(s=>s.maxFlavors<min))invalid();
  const normalized={id:id(group.id),label:text(group.label,80),kind:group.kind,min,max,pricing:group.pricing,options};
  // Reserved identifier used only by the pizza template. Legacy groups are unaffected.
  if(normalized.id==='ms-pizza-border-free-v1'){
   const labels={'with-border':'Con borde','without-border':'Sin borde'};
   if(normalized.label!=='Borde'||normalized.kind!=='options'||min!==1||max!==1||normalized.pricing!=='sum'||options.length!==2||options.some(o=>!Object.hasOwn(labels,o.id)||o.label!==labels[o.id]||o.extra!==0||Object.keys(o.bySize).length!==0||o.available!==true))invalid();
  }
  return normalized;
 }));
 if(groups.filter(g=>g.kind==='flavors').length>1)invalid();
 const spec={sizes,groups,allowNotes:bool(input.allowNotes)};
 if(Buffer.byteLength(JSON.stringify(spec),'utf8')>18000)invalid();
 return spec;
}
function normalizeDraft(input){
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 if(input.action==='type'){object(input,['action','type']);if(!['commercial','gastronomic'].includes(input.type))invalid();return {action:'type',type:input.type};}
 if(input.action==='publish'){object(input,['action','confirmed']);if(input.confirmed!==true)invalid();return {action:'publish',confirmed:true};}
 if(input.action==='product'){
  object(input,['action','key','spec']);if(typeof input.key!=='string'||!UUID.test(input.key))invalid();
  return {action:'product',key:input.key,spec:normalizeSpec(input.spec)};
 }
 invalid();
}
// Canonical selection sent by the public cart. It contains IDs, never trusted prices or labels.
function normalizeSelection(selection){
 object(selection,['sizeId','choices','notes']);
 const sizeId=selection.sizeId===null?null:id(selection.sizeId);
 if(!selection.choices||typeof selection.choices!=='object'||Array.isArray(selection.choices)||Object.keys(selection.choices).length>6)invalid();
 const choices=Object.fromEntries(Object.keys(selection.choices).sort().map(key=>{
  id(key);const values=list(selection.choices[key],20).map(id).sort();
  if(new Set(values).size!==values.length)invalid();
  return [key,values];
 }).filter(([,values])=>values.length));
 return {sizeId,choices,notes:text(selection.notes??'',300,0)};
}
// Integer quote for a single plate. Flavors can charge only the highest surcharge;
// other groups can sum their selected options. A selection is never a sale.
function quoteMenuSelection(input,selection,basePrice){
 const spec=normalizeSpec(input);
 object(selection,['sizeId','choices','notes']);
 const size=spec.sizes.length?spec.sizes.find(s=>s.id===selection.sizeId&&s.available):null;
 if(spec.sizes.length&&!size||!spec.sizes.length&&selection.sizeId!==null)invalid();
 const choices=object(selection.choices,spec.groups.map(g=>g.id)),notes=text(selection.notes??'',300,0);
 if(notes&&!spec.allowNotes)invalid();
 let amount=size?size.price:integer(basePrice,1,MAX_PRICE);
 const summary=[];
 for(const group of spec.groups){
  const max=group.kind==='flavors'&&size?Math.min(group.max,size.maxFlavors):group.max;
  const ids=list(Object.hasOwn(choices,group.id)?choices[group.id]:[],max,group.min);
  if(new Set(ids).size!==ids.length)invalid();
  const picked=ids.map(key=>{const option=group.options.find(o=>o.id===key&&o.available);if(!option)invalid();return option;});
  const extras=picked.map(o=>size&&Object.hasOwn(o.bySize,size.id)?o.bySize[size.id]:o.extra);
  amount+=group.pricing==='max'?Math.max(0,...extras):extras.reduce((sum,n)=>sum+n,0);
  integer(amount,1,MAX_PRICE);
  if(picked.length)summary.push({label:group.label,options:picked.map(o=>o.label)});
 }
 return {unitPrice:amount,size:size?.label||'',groups:summary,notes};
}
// Internal POS: calculate the same menu quote as the public cart. Labels and
// prices are always rebuilt from the business's stored product and menu spec.
function quotePosLine(product,spec,selection,expectedPrice){
 if(!product||typeof product.name!=='string'||!product.name.trim())invalid();
 const chosen=normalizeSelection(selection);
 const quote=quoteMenuSelection(spec,chosen,Number(product.sale_price));
 if(!Number.isSafeInteger(expectedPrice)||expectedPrice!==quote.unitPrice){
  const e=new Error('El precio de la carta cambió. Actualizá el pedido y volvé a elegir las opciones.');
  e.code='POS_MENU_PRICE_CHANGED';e.status=409;throw e;
 }
 const parts=[product.name,quote.size,...quote.groups.map(group=>group.label+': '+group.options.join(' + ')),quote.notes?'Indicaciones: '+quote.notes:''].filter(Boolean);
 const description=parts.join(' · ');
 // The existing order item description accepts 160 characters. Never silently
 // discard the chosen flavors or preparation instructions.
 if(description.length>160){
  const e=new Error('Las opciones e indicaciones del plato son demasiado largas. Acortá las observaciones.');
  e.code='POS_MENU_DESCRIPTION_LONG';e.status=400;throw e;
 }
 return {description,unit_price:quote.unitPrice,selection:chosen};
}
module.exports={normalizeSpec,normalizeDraft,normalizeSelection,quoteMenuSelection,quotePosLine,UUID};
