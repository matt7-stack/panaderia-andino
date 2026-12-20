'use strict';
const keys=Object.freeze(['stock','purchases','debts','expenses','weekly','monthly','cash','anomalies']);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
function available(user){
 const has=k=>Array.isArray(user?.license_modules)&&Array.isArray(user?.business_modules)&&user.license_modules.includes(k)&&user.business_modules.includes(k);
 const stock=has('inventory'),cash=has('cash'),finance=has('movements')||cash,report=finance||has('sales');
 return {stock,purchases:stock&&has('purchases'),debts:has('receivables'),expenses:finance,weekly:report,monthly:report,cash,anomalies:cash};
}
function owner(user){return user?.role==='admin'&&user?.is_platform_admin!==true&&!!user?.business_id&&user?.license_is_valid===true;}
function parse(input,enabled){
 if(!object(input)||Object.keys(input).some(k=>!['rules','daysBefore','expenseLimit'].includes(k))||!object(input.rules)||Object.keys(input.rules).length!==keys.length||keys.some(k=>typeof input.rules[k]!=='boolean'))return null;
 if(!Number.isInteger(input.daysBefore)||input.daysBefore<0||input.daysBefore>30||!Number.isSafeInteger(input.expenseLimit)||input.expenseLimit<0||input.expenseLimit>1000000000000)return null;
 if(keys.some(k=>input.rules[k]&&!enabled[k])||input.rules.expenses&&input.expenseLimit===0)return null;
 return {rules:Object.fromEntries(keys.map(k=>[k,input.rules[k]])),daysBefore:input.daysBefore,expenseLimit:input.expenseLimit};
}
function fromRow(row,enabled){
 return {rules:Object.fromEntries(keys.map(k=>[k,enabled[k]===true&&row?.rules?.[k]===true])),daysBefore:Number(row?.days_before??3),expenseLimit:Number(row?.expense_limit??0)};
}
module.exports={keys,available,owner,parse,fromRow};
