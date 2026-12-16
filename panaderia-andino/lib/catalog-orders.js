'use strict';
const {normalizeProfile}=require('./catalog-profile');
const {normalizeSelection}=require('./catalog-menu');
// A public request is an unconfirmed order, never a sale or a payment.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PRODUCT_ID=/^[a-zA-Z0-9_-]{1,100}$/;
function invalid(){const e=new Error('Revisá los datos y artículos de la solicitud.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;}
function text(v,max,min=0){if(typeof v!=='string')invalid();v=v.trim();if(v.length<min||v.length>max||/[\u0000-\u001f\u007f]/.test(v))invalid();return v;}
function validDate(v){
 if(!v)return '';
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))invalid();
 const n=new Date(v+'T00:00:00Z');
 if(!Number.isFinite(n.getTime())||n.toISOString().slice(0,10)!==v)invalid();
 return v;
}
// Accept coordinates only, never a caller-controlled navigation URL.
function normalizeDeliveryLocation(location){
 if(!location||typeof location!=='object'||Array.isArray(location)||Object.keys(location).length!==2||!Object.hasOwn(location,'latitude')||!Object.hasOwn(location,'longitude'))invalid();
 const {latitude,longitude}=location;
 if(typeof latitude!=='number'||typeof longitude!=='number'||!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>90||Math.abs(longitude)>180)invalid();
 return {latitude:Math.round(latitude*1e6)/1e6,longitude:Math.round(longitude*1e6)/1e6};
}
function normalizeOrder(input){
 if(!input||typeof input!=='object'||Array.isArray(input))invalid();
 const {businessId,requestId,items,method,paymentPreference,expectedDeliveryFee}=input;
 if(!Number.isSafeInteger(expectedDeliveryFee)||expectedDeliveryFee<0||expectedDeliveryFee>1000000||(method==='pickup'&&expectedDeliveryFee!==0))invalid();
 if(!['cash','transfer'].includes(paymentPreference))invalid();
 if(typeof businessId!=='string'||!UUID.test(businessId)||typeof requestId!=='string'||!V4.test(requestId)||!['pickup','delivery'].includes(method)||!Array.isArray(items)||items.length<1||items.length>20)invalid();
 const seen=new Set(),quantities=new Map();
 const normalized=items.map(item=>{
  if(!item||typeof item!=='object'||Array.isArray(item)||typeof item.productId!=='string'||!PRODUCT_ID.test(item.productId)||!Number.isSafeInteger(item.quantity)||item.quantity<1||item.quantity>99||!Number.isSafeInteger(item.expectedPrice)||item.expectedPrice<1||item.expectedPrice>1000000000)invalid();
  const line={productId:item.productId,quantity:item.quantity,expectedPrice:item.expectedPrice};
  if(Object.hasOwn(item,'expectedLineTotal')){
   if(!Number.isSafeInteger(item.expectedLineTotal)||item.expectedLineTotal<1||item.expectedLineTotal>1000000000||item.expectedLineTotal>item.quantity*item.expectedPrice)invalid();
   line.expectedLineTotal=item.expectedLineTotal;
  }
  if(Object.hasOwn(item,'selection')){
   try{line.selection=normalizeSelection(item.selection);}catch(_){invalid();}
  }
  const key=item.productId+'|'+(line.selection?JSON.stringify(line.selection):'');
  if(seen.has(key))invalid();seen.add(key);
  const quantity=(quantities.get(item.productId)||0)+item.quantity;
  if(quantity>99)invalid();quantities.set(item.productId,quantity);
  return line;
 }).sort((a,b)=>{const x=a.productId+'|'+(a.selection?JSON.stringify(a.selection):''),y=b.productId+'|'+(b.selection?JSON.stringify(b.selection):'');return x<y?-1:x>y?1:0;});
 if(normalized.reduce((sum,x)=>sum+(x.expectedLineTotal??x.quantity*x.expectedPrice),0)>1000000000)invalid();
 const phone=text(input.phone,30,6);
 if(!/^\+?[0-9 ()-]+$/.test(phone)||phone.replace(/\D/g,'').length<6||phone.replace(/\D/g,'').length>18)invalid();
 let location;
 if(Object.hasOwn(input,'location')){
  if(method!=='delivery')invalid();
  location=normalizeDeliveryLocation(input.location);
 }
 const address=method==='delivery'?(location?(text(input.address??'',200)||'Ubicación GPS'):text(input.address,200,3)):'';
 if(method==='delivery'&&address.length<3)invalid();
 return {businessId:businessId.toLowerCase(),requestId:requestId.toLowerCase(),items:normalized,method,paymentPreference,expectedDeliveryFee,recipient:text(input.recipient,100,2),phone,address,date:validDate(input.date),notes:text(input.notes??'',300),...(location?{location}:{})};
}
function normalizeSettings(input){
 if(!input||!Number.isSafeInteger(input.deliveryFee)||input.deliveryFee<0||input.deliveryFee>1000000||typeof input.enabled!=='boolean'||!Number.isInteger(input.dailyLimit)||input.dailyLimit<1||input.dailyLimit>200)invalid();
 if(!Array.isArray(input.productIds)||input.productIds.length>500||input.productIds.some(id=>typeof id!=='string'||!UUID.test(id)))invalid();
 const productIds=input.productIds.map(id=>id.toLowerCase());
 if(new Set(productIds).size!==productIds.length||(input.enabled&&!productIds.length))invalid();
 if(typeof input.whatsapp!=='string'||!/^([1-9][0-9]{7,14})?$/.test(input.whatsapp)||typeof input.pickup!=='boolean'||typeof input.delivery!=='boolean'||(!input.pickup&&!input.delivery))invalid();
 const result={enabled:input.enabled,dailyLimit:input.dailyLimit,productIds,whatsapp:input.whatsapp,pickup:input.pickup,delivery:input.delivery,deliveryFee:input.deliveryFee};
 if(Object.prototype.hasOwnProperty.call(input,'profile'))result.profile=normalizeProfile(input.profile,input.whatsapp);
 if(result.profile?.variantGroups?.some(g=>g.items.some(v=>!productIds.includes(v.productId))))invalid();
 return result;
}
module.exports={normalizeOrder,normalizeSettings,normalizeDeliveryLocation,UUID,V4};
