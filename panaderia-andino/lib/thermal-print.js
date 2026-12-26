'use strict';
const {decodeLogo}=require('./catalog-identity');
const limits=Object.freeze({name:120,ruc:40,phone:50,address:180,email:120,footer:180});
const defaultBranding=()=>({showName:true,name:'',ruc:'',phone:'',address:'',email:'',footer:'',logo:''});
function validateBranding(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['showName','logo',...Object.keys(limits)].includes(k)))return null;
 const result=defaultBranding();
 if(input.showName!==undefined){if(typeof input.showName!=='boolean')return null;result.showName=input.showName;}
 for(const [key,max] of Object.entries(limits)){
  if(input[key]===undefined)continue;
  if(typeof input[key]!=='string'||input[key].length>max||/[\x00-\x1f\x7f]/.test(input[key]))return null;
  result[key]=input[key].trim();
 }
 if(input.logo!==undefined){
  if(typeof input.logo!=='string'||input.logo.length>131100)return null;
  if(input.logo){const decoded=decodeLogo(input.logo);if(!decoded||!['image/png','image/jpeg','image/webp'].includes(decoded.type)||decoded.bytes.length>96*1024)return null;}
  result.logo=input.logo;
 }
 return result;
}
function identityDefaults(row){
 const value={};
 for(const [key,max] of Object.entries(limits)){if(key!=='footer')value[key]=String(row?.[key]??'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,max);}
 value.logo=validateBranding({logo:row?.logo||''})?.logo||'';
 return value;
}
function validate(input){
 if(!input||!['sale','order'].includes(input.documentKind))return null;
 const {documentKind,widthMm,marginMm,template}=input;
 const destination=typeof input.destination==='string'?input.destination.trim():null;
 if(!Number.isInteger(widthMm)||widthMm<48||widthMm>120||!Number.isInteger(marginMm)||marginMm<0||marginMm>10||marginMm*2>=widthMm||!['standard','compact','kitchen'].includes(template)||(template==='kitchen'&&documentKind!=='order')||destination===null||destination.length>60||/[\x00-\x1F\x7F]/.test(destination))return null;
 const branding=input.branding===undefined?undefined:validateBranding(input.branding);
 if(branding===null)return null;
 return {documentKind,widthMm,marginMm,template,destination,...(branding===undefined?{}:{branding})};
}
function defaults(kind){return {documentKind:kind,widthMm:80,marginMm:3,template:'standard',destination:kind==='sale'?'Caja':'Mostrador',branding:defaultBranding()}}
function fromRow(row,kind){
 const layout=validate({documentKind:kind,widthMm:Number(row?.width_mm),marginMm:Number(row?.margin_mm),template:row?.template,destination:row?.destination})||defaults(kind);
 return {...layout,branding:validateBranding(row?.branding||{})||defaultBranding()};
}
module.exports={validate,defaults,fromRow,validateBranding,defaultBranding,identityDefaults};
