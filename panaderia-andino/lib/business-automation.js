'use strict';
const previousKeys=Object.freeze(['stock','purchases','debts','expenses','weekly','monthly','cash','anomalies']);
const keys=Object.freeze(['stock','purchases','debts','appointments','expenses','weekly','monthly','cash','anomalies']);
const object=x=>x&&typeof x==='object'&&!Array.isArray(x);
const agendaSectors=Object.freeze(['barberias_peluquerias','centros_estetica','empresas_servicios']);
function available(user){
 const has=k=>Array.isArray(user?.license_modules)&&Array.isArray(user?.business_modules)&&user.license_modules.includes(k)&&user.business_modules.includes(k);
 const stock=has('inventory'),cash=has('cash'),finance=has('movements')||cash,report=finance||has('sales');
 return {stock,purchases:stock&&has('purchases'),debts:has('receivables'),appointments:has('sales')&&agendaSectors.includes(user?.business_industry),expenses:finance,weekly:report,monthly:report,cash,anomalies:cash};
}
function owner(user){return user?.role==='admin'&&user?.is_platform_admin!==true&&!!user?.business_id&&user?.license_is_valid===true;}
function parse(input,enabled){
 if(!object(input)||Object.keys(input).some(k=>!['rules','daysBefore','appointmentDays','expenseLimit'].includes(k))||!object(input.rules))return null;
 // A PWA tab cached before this release may still submit the original eight rules.
 // Preserve the appointment settings in that case; never silently disable them.
 const legacy=!Object.hasOwn(input,'appointmentDays')&&!Object.hasOwn(input.rules,'appointments');
 const expected=legacy?previousKeys:keys;
 if(Object.keys(input.rules).length!==expected.length||expected.some(k=>typeof input.rules[k]!=='boolean'))return null;
 if(!Number.isInteger(input.daysBefore)||input.daysBefore<0||input.daysBefore>30||!Number.isSafeInteger(input.expenseLimit)||input.expenseLimit<0||input.expenseLimit>1000000000000)return null;
 if(!legacy&&(!Number.isInteger(input.appointmentDays)||input.appointmentDays<0||input.appointmentDays>7))return null;
 if(expected.some(k=>input.rules[k]&&!enabled[k])||input.rules.expenses&&input.expenseLimit===0)return null;
 return {rules:Object.fromEntries(expected.map(k=>[k,input.rules[k]])),daysBefore:input.daysBefore,...(legacy?{}:{appointmentDays:input.appointmentDays}),expenseLimit:input.expenseLimit};
}
function fromRow(row,enabled){
 return {rules:Object.fromEntries(keys.map(k=>[k,enabled[k]===true&&row?.rules?.[k]===true])),daysBefore:Number(row?.days_before??3),appointmentDays:Number(row?.appointment_days??1),expenseLimit:Number(row?.expense_limit??0)};
}
async function runAppointmentNotices(sql,runScoped,system){
 const owners=await sql`SELECT u.id,u.business_id FROM app_business_automation_settings s
   JOIN businesses b ON b.id=s.business_id AND b.active
   JOIN app_business_config bc ON bc.business_id=b.id
   JOIN LATERAL (SELECT modules FROM app_licenses l WHERE l.business_id=b.id AND lower(btrim(l.system_name))=lower(btrim(${system})) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) ORDER BY l.created_at DESC,l.id DESC LIMIT 1) lic ON true
   JOIN app_users u ON u.business_id=b.id AND u.active AND u.role='admin' AND NOT u.is_platform_admin AND NOT u.password_setup_pending
   WHERE s.rules->'appointments'='true'::jsonb AND bc.modules ? 'sales' AND lic.modules ? 'sales'
   AND bc.industry_key IN ('barberias_peluquerias','centros_estetica','empresas_servicios')
   AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
   ORDER BY u.business_id,u.id`;
 let created=0,failed=0;
 for(const u of owners){
   try{
     const rows=await runScoped(u,()=>sql`SELECT public.app_business_appointment_daily(${system}) AS result`);
     const result=rows[0]?.result;if(result?.ok!==true||!Number.isSafeInteger(result.created)||result.created<0||result.created>1)throw new Error('Invalid appointment notice receipt');
     created+=result.created;
   }catch(_){failed++}
 }
 return {ok:failed===0,created,failed};
}
module.exports={keys,available,owner,parse,fromRow,runAppointmentNotices};
