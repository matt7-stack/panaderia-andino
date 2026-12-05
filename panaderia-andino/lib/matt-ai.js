'use strict';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const has=(u,k)=>Array.isArray(u.business_modules)&&u.business_modules.includes(k)&&Array.isArray(u.license_modules)&&u.license_modules.includes(k);
function allowed(user,enabled,addon){
 const admin=user.is_platform_admin===true;
 const available=enabled===true&&(admin||(user.license_is_valid===true&&has(user,'matt_ai')&&addon===true));
 const owner=!admin&&user.role==='admin';
 const canCash=available&&!admin&&has(user,'cash')&&(owner||user.permissions?.['cash.manage']===true);
 return {available,expense:canCash,employee:available&&owner&&has(user,'employees')&&has(user,'users'),admin};
}
function operation(user,capability,input){
 if(!capability.available||input?.confirm!==true||!UUID.test(String(input.requestId||'')))return null;
 if(input.action==='business'&&capability.admin&&user.is_platform_admin===true){
  const name=String(input.name||'').trim(),ownerName=String(input.ownerName||'').trim(),email=String(input.email||'').trim(),plan=String(input.plan||'');
  if(!name||name.length>120||!ownerName||ownerName.length>120||email.length>254||(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||!['basic','professional','enterprise'].includes(plan))return null;
  return {path:'/api/admin/businesses',body:{name,ownerName,email,licensePlanKey:plan,activationMode:'pending',configMode:'template',activateTrial:false,commercialConfirmed:false,includeConfiguration:false,additionalCoreModules:[],additionalModules:[]}};
 }
 if(input.action==='expense'&&capability.expense){
  const x=input.item;if(!x||!UUID.test(String(input.branchId||'')))return null;
  return {path:'/api/business/erp',body:{module:'cash',action:'expenses_batch',branchId:input.branchId,requestId:input.requestId,items:[{date:x.date,description:x.description,category:x.category,amount:x.amount,payment:x.payment,cashMode:x.cashMode}]}};
 }
 if(input.action==='employee'&&capability.employee){
  const name=String(input.name||'').trim(),email=String(input.email||'').trim();
  if(!name||name.length>70||!email||email.length>254||!['employee','supervisor'].includes(input.role))return null;
  return {path:'/api/business/users',body:{name,email,role:input.role,delivery:'link',permissions:{}}};
 }
 return null;
}
module.exports={allowed,operation};
