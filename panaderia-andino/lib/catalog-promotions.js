'use strict';
// Quote helpers. Prices are in whole guaranies, original prices are immutable.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TIME=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
function normalizePromotion(p){
 const bad=()=>{const e=new Error('Revisá los productos, precios y vigencia de la promoción.');e.code='PROMOTION_INVALID';e.status=400;throw e;};
 if(!p||typeof p!=='object'||Array.isArray(p))bad();
 const {name,type,enabled,startsOn,endsOn,days,open,close,productIds,amount}=p;
 const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+'T00:00:00Z'))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
 if(typeof name!=='string'||!name.trim()||name.trim().length>80||/[\u0000-\u001f\u007f]/.test(name)||typeof enabled!=='boolean'||!['percent','fixed','price','2x1','3x2','combo'].includes(type)||!validDate(startsOn)||!validDate(endsOn)||startsOn>endsOn)bad();
 if(!Array.isArray(days)||!days.length||days.length>7||new Set(days).size!==days.length||days.some(d=>!Number.isInteger(d)||d<1||d>7))bad();
 if(typeof open!=='string'||typeof close!=='string'||!((open===''&&close==='')||(TIME.test(open)&&TIME.test(close)&&open!==close)))bad();
 if(!Array.isArray(productIds)||!productIds.length||productIds.length>500||productIds.some(x=>typeof x!=='string'||!UUID.test(x)))bad();
 const ids=productIds.map(x=>x.toLowerCase());if(new Set(ids).size!==ids.length)bad();
 const out={name:name.trim(),type,enabled,startsOn,endsOn,days:[...days].sort(),open,close,productIds:ids};
 if(['percent','fixed','price','combo'].includes(type)){if(!Number.isSafeInteger(amount)||amount<1||amount>(type==='percent'?99:1000000000))bad();out.amount=amount;}
 if(type==='combo'){
  if(!Array.isArray(p.components)||p.components.length<2||p.components.length>20||p.components.some(x=>!x||typeof x.productId!=='string'||!UUID.test(x.productId)||!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>99))bad();
  const components=p.components.map(x=>({productId:x.productId.toLowerCase(),quantity:x.quantity}));
  if(new Set(components.map(x=>x.productId)).size!==components.length||components.length!==ids.length||components.some(x=>!ids.includes(x.productId)))bad();
  out.components=components;
 }
 return out;
}
function discountUnit(original,p){
 if(!Number.isSafeInteger(original)||original<1||original>1000000000)throw Error('Precio original inválido.');
 let price=original;
 if(p.type==='percent')price=Math.floor(original*(100-p.amount)/100);
 else if(p.type==='fixed')price=original-p.amount;
 else if(p.type==='price')price=p.amount;
 else throw Error('Tipo de descuento inválido.');
 return Math.max(1,Math.min(original,price));
}
function quoteMultiBuy(original,quantity,type){
 if(!Number.isSafeInteger(original)||original<1||original>1000000000||!Number.isSafeInteger(quantity)||quantity<1||quantity>99||!['2x1','3x2'].includes(type))throw Error('Promoción inválida.');
 const group=type==='2x1'?2:3,free=Math.floor(quantity/group),charged=quantity-free;
 return {quantity,charged,free,total:charged*original,discount:free*original};
}
module.exports={normalizePromotion,discountUnit,quoteMultiBuy};
