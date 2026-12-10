'use strict';
const {decodeLogo}=require('./catalog-identity');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const validKey=k=>typeof k==='string'&&(k==='cover'||UUID.test(k));
function normalizeMedia(input){
 const invalid=()=>{const e=new Error('Revisá la imagen y la presentación comercial.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!input||typeof input!=='object'||Array.isArray(input)||!validKey(input.key)||!['keep','remove','replace'].includes(input.imageAction)||typeof input.featured!=='boolean')invalid();
 const text=(v,max)=>{if(typeof v!=='string'||v.length>max||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();return v.trim();};
 const out={key:input.key,description:text(input.description,300),promotion:text(input.promotion,80),featured:input.key!=='cover'&&input.featured,imageAction:input.imageAction};
 if(out.imageAction==='replace'){
  const image=decodeLogo(input.image);
  if(!image||!['image/png','image/jpeg','image/webp'].includes(image.type)||image.bytes.length<16||image.bytes.length>(out.key==='cover'?180:96)*1024)invalid();
  out.image=input.image;
 }
 return out;
}
module.exports={validKey,normalizeMedia};
