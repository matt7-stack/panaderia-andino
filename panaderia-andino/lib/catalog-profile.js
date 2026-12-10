'use strict';
const COLORS=['','#176b65','#24496b','#633d83','#8b4726','#414b56','#18181b','#9d174d'];
const PHONE=/^[1-9][0-9]{7,14}$/;
function normalizeProfile(input,primary){
 const invalid=()=>{const e=new Error('Revisá la información pública, los contactos y la ubicación de tu catálogo.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 const limits={headline:100,description:400,hours:180,address:200,city:100,deliveryInfo:300,instagram:30,color:7};
 const out={};
 for(const [key,max] of Object.entries(limits)){
  const v=input[key]??'';
  if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();
  out[key]=v.trim();
 }
 if(!/^([A-Za-z0-9_.]{1,30})?$/.test(out.instagram)||!COLORS.includes(out.color))invalid();
 const lat=input.latitude??null,lon=input.longitude??null;
 if(!(lat===null&&lon===null)&&!(Number.isFinite(lat)&&Number.isFinite(lon)&&lat>=-90&&lat<=90&&lon>=-180&&lon<=180))invalid();
 out.latitude=lat===null?null:Number(lat.toFixed(6));out.longitude=lon===null?null:Number(lon.toFixed(6));
 if(!Array.isArray(input.contacts)||input.contacts.length>4||(input.contacts.length&&!primary))invalid();
 const seen=new Set([primary]);
 out.contacts=input.contacts.map(contact=>{
  if(!contact||typeof contact!=='object'||Array.isArray(contact)||typeof contact.label!=='string'||contact.label.trim().length<1||contact.label.length>40||/[\u0000-\u001f\u007f-\u009f]/.test(contact.label)||typeof contact.number!=='string'||!PHONE.test(contact.number)||seen.has(contact.number))invalid();
  seen.add(contact.number);return {label:contact.label.trim(),number:contact.number};
 });
 return out;
}
module.exports={normalizeProfile,COLORS};
