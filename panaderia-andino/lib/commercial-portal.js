'use strict';
// Public catalog projection only. Never return a raw database row or private fields.
const number=value=>{
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.\d+)?$/.test(value.trim())))return null;
  const n=Number(value),rounded=Math.round(n);
  return Number.isFinite(n)&&n>=0&&Number.isSafeInteger(rounded)?rounded:null;
};
// The database permits discounts with two decimal places. Keep that precision
// instead of rounding a commercial discount to a different percentage.
const discount=value=>{
  if(typeof value!=='number'&&(typeof value!=='string'||!/^\d+(?:\.\d{1,2})?$/.test(value.trim())))return null;
  const n=Number(value);
  return Number.isFinite(n)&&n>=0&&n<=100&&Math.abs(n*100-Math.round(n*100))<1e-8?n:null;
};
const price=(value,fallback)=>number(value)??number(fallback);
const list=value=>Array.isArray(value)?value:[];
function publicCatalog(plans,modules,support){
  const available=list(modules).filter(m=>m.active===true&&m.implemented===true&&['core','addon'].includes(m.commercial_mode)).map(m=>({
    key:String(m.module_key),name:String(m.title),description:String(m.description||''),category:String(m.category||''),kind:m.commercial_mode,setup:number(m.setup_price),monthly:number(m.monthly_price)
  }));
  const output=list(plans).filter(p=>['basic','professional','enterprise'].includes(p.plan_key)).map(p=>{
    const included=available.filter(m=>m.kind==='core'&&list(p.modules).includes(m.key)).map(m=>m.key);
    const extras=available.filter(m=>!included.includes(m.key)).map(m=>{
      const override=p.module_prices&&typeof p.module_prices==='object'&&Object.prototype.hasOwnProperty.call(p.module_prices,m.key)?p.module_prices[m.key]:null;
      return {key:m.key,setup:price(override?.setup,m.setup),monthly:price(override?.monthly,m.monthly)};
    });
    return {key:p.plan_key,name:String(p.display_name),setup:number(p.setup_amount),configuration:number(p.configuration_amount),monthly:number(p.monthly_amount),permanent:number(p.permanent_price),annualDiscount:discount(p.annual_discount_percent),userLimit:number(p.user_limit),deviceLimit:number(p.device_limit),included,extras};
  });
  const raw=String(support?.whatsapp_phone||'').replace(/\D/g,'');
  return {currency:'PYG',plans:output,modules:available,whatsapp:support?.enabled===true&&/^[1-9]\d{7,14}$/.test(raw)?raw:null,updatedAt:new Date().toISOString()};
}
module.exports={publicCatalog};
