'use strict';

// The original collection event is immutable evidence. A reversal changes the
// sale and order together and appends an event; it never deletes the evidence
// or attempts a bank transfer. Lock order -> inventory -> sale -> cash, just
// like the existing collection and inventory operations.
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const messages={
 link:'No se pudo verificar el vínculo entre el pedido y su venta original.',
 state:'El pedido ya fue revertido o no está disponible para revertir.',
 room:'Revisá la cuenta completa antes de revertir un cobro agrupado.',
 changed:'Cambió el importe o medio de pago. Actualizá y revisá el cobro.',
 receipt:'El comprobante de caja original no coincide o ya existe una devolución.',
 stock:'No coincide el movimiento de inventario original. Revisá las existencias.',
 cash_closed:'Abrí una caja vigente de esta sucursal antes de registrar la devolución en efectivo.'
};
async function reversePaidOrder({sql,businessId,branchId,actorId,kind,input}){
 const id=String(input.id||''),reason=typeof input.reason==='string'?input.reason.trim():'',restock=input.restock,method=input.method,total=input.total;
 if(!['sale','order'].includes(kind)||!UUID.test(id)||reason.length<3||reason.length>300||typeof restock!=='boolean'||input.confirmed!==true||
   !['Efectivo','Transferencia'].includes(method)||typeof total!=='number'||!Number.isFinite(total)||total<=0||total>999999999999)
   return {status:400,error:'Confirmá el importe, medio de devolución, motivo y tratamiento del inventario.'};
 const saleKind=kind==='sale';
 const [, , rows]=await sql.transaction([
  sql`SELECT o.id FROM app_delivery_orders o WHERE o.business_id=${businessId} AND o.branch_id=${branchId}
   AND (CASE WHEN ${saleKind}::boolean THEN EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=${id}::text) ELSE o.id=${id}::uuid END)
   ORDER BY o.id FOR UPDATE OF o`,
  sql`SELECT b.product_id FROM app_branch_inventory b
   WHERE b.business_id=${businessId} AND b.branch_id=${branchId} AND ${restock}::boolean AND b.product_id IN (
    SELECT i.product_id FROM app_delivery_orders o JOIN app_delivery_events e ON e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created'
    JOIN app_sales s ON s.business_id=o.business_id AND s.branch_id=o.branch_id AND s.id::text=e.details->>'saleId'
    JOIN app_sale_items i ON i.business_id=s.business_id AND i.sale_id=s.id AND i.inventory_tracked
    WHERE o.business_id=${businessId} AND o.branch_id=${branchId} AND (CASE WHEN ${saleKind}::boolean THEN s.id=${id}::uuid ELSE o.id=${id}::uuid END))
   ORDER BY b.product_id FOR UPDATE OF b`,
  sql`WITH orders AS MATERIALIZED (
   SELECT o.id AS order_id,o.status AS order_status,o.payment_method AS order_method,o.total AS order_total,
     (SELECT count(*) FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created') AS link_count,
     (SELECT e.details FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created' LIMIT 1) AS original,
     EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_reversed') AS reversed,
     EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND (e.event_type='gastro_account_round' OR (e.event_type='created' AND e.details->>'roomTable' IS NOT NULL))) AS room
   FROM app_delivery_orders o WHERE o.business_id=${businessId} AND o.branch_id=${branchId}
    AND (CASE WHEN ${saleKind}::boolean THEN EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=${id}::text) ELSE o.id=${id}::uuid END)
  ), linked_sale AS MATERIALIZED (
   SELECT s.id,s.sale_number,s.total,s.status,s.payment_method FROM app_sales s JOIN orders o ON o.link_count=1 AND s.id::text=o.original->>'saleId'
   WHERE s.business_id=${businessId} AND s.branch_id=${branchId} AND (SELECT count(*) FROM orders)=1 FOR UPDATE OF s
  ), tracked AS MATERIALIZED (
   SELECT i.product_id,sum(i.quantity) AS quantity,sum(i.quantity*i.unit_cost) AS cost
   FROM app_sale_items i JOIN linked_sale s ON s.id=i.sale_id WHERE i.business_id=${businessId} AND i.product_id IS NOT NULL AND i.inventory_tracked GROUP BY i.product_id
  ), exits AS MATERIALIZED (
   SELECT m.product_id,sum(m.quantity) AS quantity,sum(m.quantity*m.unit_cost) AS cost
   FROM app_inventory_movements m JOIN linked_sale s ON m.reference=s.sale_number WHERE m.business_id=${businessId} AND m.branch_id=${branchId} AND m.movement_type='exit' GROUP BY m.product_id
  ), evidence AS MATERIALIZED (
   SELECT o.*,s.id AS sale_id,s.sale_number,s.total,s.status AS sale_status,s.payment_method,
    r.receipts,r.cash_amount,r.refunds
   FROM orders o LEFT JOIN linked_sale s ON s.id::text=o.original->>'saleId'
   CROSS JOIN LATERAL (
    SELECT count(*) FILTER(WHERE movement_type='income') AS receipts,
     coalesce(sum(amount) FILTER(WHERE movement_type='income' AND category='Ventas' AND lower(btrim(coalesce(payment_method,''))) IN ('efectivo','cash')),0) AS cash_amount,
     count(*) FILTER(WHERE movement_type='expense') AS refunds FROM app_cash_movements
    WHERE business_id=${businessId} AND branch_id=${branchId} AND reference=s.sale_number
   ) r
  ), plan AS MATERIALIZED (
   SELECT e.*,CASE WHEN payment_method='Efectivo' THEN total ELSE 0 END AS cash_refund,
    CASE WHEN reversed OR order_status='cancelled' OR sale_status='cancelled' THEN 'state'
     WHEN room THEN 'room'
     WHEN (SELECT count(*) FROM orders)<>1 OR sale_id IS NULL OR link_count<>1 OR
       sale_number NOT IN ('WEBVTA-'||upper(replace(order_id::text,'-','')),'PEDVTA-'||upper(replace(order_id::text,'-',''))) OR
       original->>'saleNumber' IS DISTINCT FROM sale_number OR original->'total' IS DISTINCT FROM to_jsonb(total) OR original->>'paymentMethod' IS DISTINCT FROM payment_method THEN 'link'
     WHEN sale_status<>'completed' OR order_status NOT IN ('confirmed','preparing','ready','out_for_delivery','delivered') THEN 'state'
     WHEN total IS DISTINCT FROM order_total OR payment_method IS DISTINCT FROM order_method OR total IS DISTINCT FROM ${total}::numeric OR payment_method IS DISTINCT FROM ${method}::text THEN 'changed'
     WHEN refunds>0 OR (payment_method='Efectivo' AND (receipts<>1 OR cash_amount<>total)) OR (payment_method='Transferencia' AND receipts<>0) THEN 'receipt'
     WHEN EXISTS(SELECT 1 FROM tracked t FULL JOIN exits x USING(product_id) WHERE t.quantity IS DISTINCT FROM x.quantity OR t.cost IS DISTINCT FROM x.cost)
       OR EXISTS(SELECT 1 FROM app_inventory_movements m WHERE m.business_id=${businessId} AND m.branch_id=${branchId} AND m.reference IN ('Reversión de pedido '||sale_id,'Anulación de venta '||sale_id))
       OR (${restock}::boolean AND EXISTS(SELECT 1 FROM tracked t LEFT JOIN app_branch_inventory b ON b.product_id=t.product_id AND b.business_id=${businessId} AND b.branch_id=${branchId} WHERE b.product_id IS NULL)) THEN 'stock'
     ELSE NULL END AS issue FROM evidence e
  ), locked_cash AS MATERIALIZED (
   SELECT cs.id FROM app_cash_sessions cs CROSS JOIN plan p WHERE cs.business_id=${businessId} AND cs.branch_id=${branchId} AND p.issue IS NULL AND p.cash_refund>0 AND cs.status='open'
    AND (cs.opened_at AT TIME ZONE 'America/Asuncion')::date=(now() AT TIME ZONE 'America/Asuncion')::date
    AND NOT EXISTS(SELECT 1 FROM app_cash_timers t WHERE t.session_id=cs.id AND t.mode='auto' AND t.due_at<=clock_timestamp())
   FOR UPDATE OF cs
  ), cancelled_order AS (
   UPDATE app_delivery_orders o SET status='cancelled',updated_at=now() FROM plan p WHERE o.id=p.order_id AND o.business_id=${businessId} AND o.branch_id=${branchId}
    AND o.status=p.order_status AND p.issue IS NULL AND (p.cash_refund=0 OR (SELECT count(*) FROM locked_cash)=1) RETURNING o.id
  ), cancelled_sale AS (
   UPDATE app_sales s SET status='cancelled' FROM plan p JOIN cancelled_order o ON o.id=p.order_id
   WHERE s.id=p.sale_id AND s.business_id=${businessId} AND s.branch_id=${branchId} AND s.status='completed' RETURNING s.id
  ), returned_stock AS (
   UPDATE app_branch_inventory b SET stock=b.stock+t.quantity,average_cost=(b.stock*b.average_cost+t.cost)/(b.stock+t.quantity),updated_at=now()
   FROM tracked t CROSS JOIN cancelled_sale s WHERE ${restock}::boolean AND b.business_id=${businessId} AND b.branch_id=${branchId} AND b.product_id=t.product_id RETURNING b.product_id
  ), inventory_log AS (
   INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
   SELECT ${businessId},${branchId},t.product_id,'entry',t.quantity,t.cost/t.quantity,'Reversión de pedido '||s.id,${actorId} FROM tracked t JOIN returned_stock b ON b.product_id=t.product_id CROSS JOIN cancelled_sale s RETURNING id
  ), refund AS (
   INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
   SELECT ${businessId},${branchId},cs.id,'expense','Anulación de venta','Devolución de pedido '||p.sale_number,p.cash_refund,'Efectivo',p.sale_number,${actorId}
   FROM plan p JOIN cancelled_sale s ON s.id=p.sale_id CROSS JOIN locked_cash cs WHERE p.cash_refund>0 RETURNING id
  ), event AS (
   INSERT INTO app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
   SELECT ${businessId},p.order_id,${actorId},'catalog_sale_reversed',jsonb_build_object('saleId',s.id,'saleNumber',p.sale_number,'total',p.total,'paymentMethod',p.payment_method,'reason',${reason}::text,'restock',${restock}::boolean,'previousStatus',p.order_status,'cashRefund',p.cash_refund)
   FROM plan p JOIN cancelled_sale s ON s.id=p.sale_id RETURNING id
  ), audit AS (
   INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
   SELECT ${businessId},${actorId},'order.sale_reversed','sale',s.id::text,jsonb_build_object('branchId',${branchId}::uuid,'orderId',p.order_id,'saleNumber',p.sale_number,'total',p.total,'paymentMethod',p.payment_method,'reason',${reason}::text,'restock',${restock}::boolean,'previousStatus',p.order_status,'cashRefund',p.cash_refund)
   FROM plan p JOIN cancelled_sale s ON s.id=p.sale_id RETURNING id
  ), counts AS (
   SELECT (SELECT count(*) FROM cancelled_order) AS orders,(SELECT count(*) FROM cancelled_sale) AS sales,(SELECT count(*) FROM event) AS events,
    (SELECT count(*) FROM audit) AS audits,(SELECT count(*) FROM refund) AS refunds,(SELECT count(*) FROM returned_stock) AS stock,(SELECT count(*) FROM inventory_log) AS movements,(SELECT count(*) FROM tracked) AS tracked
  )
  SELECT p.order_id,s.id AS sale_id,CASE WHEN s.id IS NOT NULL THEN NULL ELSE coalesce(p.issue,CASE WHEN p.cash_refund>0 THEN 'cash_closed' ELSE 'state' END) END AS reason,
   CASE WHEN c.orders=c.sales AND c.sales=c.events AND c.sales=c.audits AND c.refunds=CASE WHEN c.sales=1 AND p.cash_refund>0 THEN 1 ELSE 0 END
    AND c.stock=c.movements AND c.stock=CASE WHEN c.sales=1 AND ${restock}::boolean THEN c.tracked ELSE 0 END THEN 1 ELSE 1/(c.sales-c.sales)::integer END AS integrity
  FROM plan p CROSS JOIN counts c LEFT JOIN cancelled_sale s ON s.id=p.sale_id`
 ]);
 if(!rows.length)return {status:404,error:'No se encontró el pedido o venta en esta sucursal.'};
 const row=rows[0];
 if(!row.sale_id)return {status:409,code:'ORDER_REVERSAL_'+String(row.reason||'state').toUpperCase(),error:messages[row.reason]||messages.state};
 return {status:200,ok:true,orderId:row.order_id,saleId:row.sale_id};
}
module.exports={reversePaidOrder};
