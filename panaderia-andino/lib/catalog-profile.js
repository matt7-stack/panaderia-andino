'use strict';
const {normalizeSchedule}=require('./catalog-schedule');
const COLORS=['','#176b65','#24496b','#633d83','#8b4726','#414b56','#18181b','#9d174d'];
const PHONE=/^[1-9][0-9]{7,14}$/;
const CATALOG_SECTIONS=['home','products','offers','about','hours','location','branches','contact','payment','delivery','social','faq'];
const CATALOG_TEMPLATES=["general","restaurant","cafe","bakery","market","fashion","hardware","technology","butcher","fresh","pharmacy","distribution","workshop","salon","aesthetics","repair","services","custom","minimarket","grocery","retail"];
const MAP_URL=/^https:\/\/(?:(?:www\.)?google\.com(?:\.py)?\/maps(?:[\/?#]|$)|maps\.google\.com(?:\.py)?(?:\/maps(?:[\/?#]|$)|\/?[?#]|\/?$)|maps\.app\.goo\.gl\/[A-Za-z0-9_-]+(?:[?#]|$)|goo\.gl\/maps\/[A-Za-z0-9_-]+(?:[?#]|$))/i;
function validMapUrl(v){return typeof v==='string'&&v.length<=1500&&(!v||(MAP_URL.test(v)&&!(/[\s\\\u0000-\u001f\u007f-\u009f]/.test(v))));}
function normalizeDeliveryTariffDraft(input){
 const invalid=()=>{const e=new Error('Revisá los rangos, importes y condiciones de delivery.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['mode','bands','outside','minimumSubtotal','freeFrom'].includes(k))||!['fixed','distance','manual'].includes(input.mode))invalid();
 const result={mode:input.mode};
 if(Object.hasOwn(input,'outside')){if(!['manual','unavailable'].includes(input.outside))invalid();result.outside=input.outside;}
 for(const key of ['minimumSubtotal','freeFrom'])if(Object.hasOwn(input,key)){if(!Number.isSafeInteger(input[key])||input[key]<0||input[key]>1000000000)invalid();result[key]=input[key];}
 if(result.freeFrom!==undefined&&result.freeFrom<(result.minimumSubtotal??0))invalid();
 if(input.mode==='distance'){
  if(!Array.isArray(input.bands)||input.bands.length<1||input.bands.length>20)invalid();
  let previous=0;
  result.bands=input.bands.map(band=>{
   if(!band||typeof band!=='object'||Array.isArray(band)||Object.keys(band).some(k=>!['maxMeters','fee'].includes(k))||!Number.isSafeInteger(band.maxMeters)||band.maxMeters<=previous||band.maxMeters>20000000||!Number.isSafeInteger(band.fee)||band.fee<0||band.fee>1000000)invalid();
   previous=band.maxMeters;return {maxMeters:band.maxMeters,fee:band.fee};
  });
 }else if(Object.hasOwn(input,'bands'))invalid();
 return result;
}
// Presentation groups reference real inventory product IDs, never virtual prices or stock.
function normalizeVariantGroups(value){
 const invalid=()=>{const e=new Error('Revisá las familias de variantes y sus productos.');e.code='CATALOG_VARIANTS_INVALID';e.status=400;throw e;};
 const label=v=>{if(typeof v!=='string'||v.trim().length<1||v.length>80||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();return v.trim();};
 const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 if(!Array.isArray(value)||value.length>30)invalid();
 const names=new Set(),ids=new Set();
 return value.map(g=>{
  if(!g||typeof g!=='object'||Array.isArray(g)||Object.keys(g).some(k=>!['name','items'].includes(k))||!Array.isArray(g.items)||g.items.length<2||g.items.length>20)invalid();
  const name=label(g.name),key=name.toLowerCase();if(names.has(key))invalid();names.add(key);const labels=new Set();
  const items=g.items.map(item=>{
   if(!item||typeof item!=='object'||Array.isArray(item)||Object.keys(item).some(k=>!['productId','label'].includes(k))||typeof item.productId!=='string'||!uuid.test(item.productId))invalid();
   const productId=item.productId.toLowerCase(),text=label(item.label),k=text.toLowerCase();if(ids.has(productId)||labels.has(k))invalid();ids.add(productId);labels.add(k);
   return {productId,label:text};
  });
  if(ids.size>500)invalid();return {name,items};
 });
}
function normalizeProfile(input,primary){
 const invalid=()=>{const e=new Error('Revisá la información pública, los contactos y la ubicación de tu catálogo.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 const limits={headline:100,description:400,hours:180,address:200,city:100,deliveryInfo:300,instagram:30,color:7};
 const out={};
 if(Object.hasOwn(input,'deliveryTariffDraft'))out.deliveryTariffDraft=normalizeDeliveryTariffDraft(input.deliveryTariffDraft);
 if(Object.hasOwn(input,'deliveryTariffActive')){
  if(typeof input.deliveryTariffActive!=='boolean')invalid();
  out.deliveryTariffActive=input.deliveryTariffActive;
  if(out.deliveryTariffActive){
   if(!out.deliveryTariffDraft||!['fixed','distance'].includes(out.deliveryTariffDraft.mode))invalid();
   if(out.deliveryTariffDraft.mode==='distance'&&(!Number.isFinite(input.latitude)||!Number.isFinite(input.longitude)||(Array.isArray(input.sections)&&!input.sections.includes('location'))))invalid();
  }
 }
 if(Object.hasOwn(input,'variantGroups'))out.variantGroups=normalizeVariantGroups(input.variantGroups);
 if(Object.hasOwn(input,'schedule'))out.schedule=normalizeSchedule(input.schedule);
 for(const [key,max] of Object.entries(limits)){
  const v=input[key]??'';
  if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();
  out[key]=v.trim();
 }
 if(!/^([A-Za-z0-9_.]{1,30})?$/.test(out.instagram)||!/^(?:#[0-9a-fA-F]{6})?$/.test(out.color))invalid();
 out.color=out.color.toLowerCase();
 const lat=input.latitude??null,lon=input.longitude??null;
 if(!(lat===null&&lon===null)&&!(Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-90&&lat<=90&&lon>=-180&&lon<=180))invalid();
 out.latitude=lat===null?null:Number(lat.toFixed(6));out.longitude=lon===null?null:Number(lon.toFixed(6));
 if(Object.hasOwn(input,'mapUrl')){if(!validMapUrl(input.mapUrl))invalid();out.mapUrl=input.mapUrl;}
 if(Object.hasOwn(input,'sections')){if(!Array.isArray(input.sections)||input.sections.length>CATALOG_SECTIONS.length||!input.sections.includes('products')||new Set(input.sections).size!==input.sections.length||input.sections.some(x=>!CATALOG_SECTIONS.includes(x)))invalid();out.sections=input.sections.slice();}
 for(const [key,values] of Object.entries({template:CATALOG_TEMPLATES,layout:['grid','list'],salesMode:['orders','whatsapp','browse']})){if(Object.hasOwn(input,key)){if(!values.includes(input[key]))invalid();out[key]=input[key];}}
 if(Object.hasOwn(input,'appearance')){
  const a=input.appearance,values={style:['classic','minimal','elegant','modern','commercial'],font:['system','serif','rounded'],buttons:['default','square','pill'],photos:['default','square','wide','portrait'],density:['default','compact','comfortable']};
  if(!a||typeof a!=='object'||Array.isArray(a)||Object.keys(a).some(k=>k!=='background'&&!Object.hasOwn(values,k)))invalid();
  out.appearance={};
  for(const [key,allowed] of Object.entries(values)){if(Object.hasOwn(a,key)){if(!allowed.includes(a[key]))invalid();out.appearance[key]=a[key];}}
  if(Object.hasOwn(a,'background')){if(typeof a.background!=='string'||!/^(?:#[0-9a-fA-F]{6})?$/.test(a.background))invalid();out.appearance.background=a.background.toLowerCase();}
 }
 if(Object.hasOwn(input,'ordering')){
  const o=input.ordering;
  if(!o||typeof o!=='object'||Array.isArray(o)||Object.keys(o).some(k=>!['mode','featuredFirst','products','categories'].includes(k)))invalid();
  if(!['default','custom'].includes(o.mode)||typeof o.featuredFirst!=='boolean'||!Array.isArray(o.products)||!Array.isArray(o.categories)||o.products.length>500||o.categories.length>500)invalid();
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  if(o.products.some(id=>typeof id!=='string'||!uuid.test(id))||o.categories.some(v=>typeof v!=='string'||v.length>60||v!==v.trim()||/[\u0000-\u001f\u007f-\u009f]/.test(v)))invalid();
  const products=o.products.map(v=>v.toLowerCase()),categories=o.categories.slice();
  if(new Set(products).size!==products.length||new Set(categories).size!==categories.length)invalid();
  out.ordering={mode:o.mode,featuredFirst:o.featuredFirst,products,categories};
 }
 if(out.salesMode==='whatsapp'&&!primary)invalid();
 for(const key of ['showPrices','showStock']){if(Object.hasOwn(input,key)){if(typeof input[key]!=='boolean')invalid();out[key]=input[key];}}
 for(const [key,max] of Object.entries({about:600,branchesInfo:600,faq:800})){if(Object.hasOwn(input,key)){const v=input[key];if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();out[key]=v.trim();}}
 if(!Array.isArray(input.contacts)||input.contacts.length>4||(input.contacts.length&&!primary))invalid();
 const seen=new Set([primary]);
 out.contacts=input.contacts.map(contact=>{
  if(!contact||typeof contact!=='object'||Array.isArray(contact)||typeof contact.label!=='string'||contact.label.trim().length<1||contact.label.length>40||/[\u0000-\u001f\u007f-\u009f]/.test(contact.label)||typeof contact.number!=='string'||!PHONE.test(contact.number)||seen.has(contact.number))invalid();
  seen.add(contact.number);return {label:contact.label.trim(),number:contact.number};
 });
 return out;
}
module.exports={normalizeVariantGroups,normalizeProfile,normalizeDeliveryTariffDraft,COLORS,validMapUrl,CATALOG_SECTIONS,CATALOG_TEMPLATES};
