'use strict';

// The sale owns the income. Never persist the read-only projection into app_state.
function isOrderIncome(row){return String(row?.id||'').startsWith('order-income:')||row?.source==='order_sale';}
function manualOnly(rows){return Array.isArray(rows)?rows.filter(row=>!isOrderIncome(row)):[];}
async function withCollectedOrders(sql,businessId,rows){
  const result=await sql`SELECT public.app_order_income_rows(${businessId}::uuid) AS movements`;
  const automatic=result[0]?.movements;
  if(!Array.isArray(automatic))throw new Error('Invalid order income projection');
  return manualOnly(rows).concat(automatic);
}
module.exports={isOrderIncome,manualOnly,withCollectedOrders};
