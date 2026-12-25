'use strict';

// Called only after the ERP route has checked license, module, user and branch access.
// These projections add no write actions and intentionally omit order amounts and contact data.
async function waiter(sql, businessId, branchId, userId) {
  const rows = await sql`WITH own_orders AS MATERIALIZED (
    SELECT o.id,o.daily_order_number,o.order_number,o.status,o.created_at,o.updated_at,
      (SELECT e.details->>'roomTable' FROM app_delivery_events e WHERE e.business_id=o.business_id
        AND e.order_id=o.id AND e.event_type='created' ORDER BY e.created_at,e.id LIMIT 1) AS room_table
    FROM app_delivery_orders o WHERE o.business_id=${businessId} AND o.branch_id=${branchId}
      AND (o.created_by=${userId} OR EXISTS(SELECT 1 FROM app_delivery_events e
        WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created' AND e.actor_user_id=${userId}))
      AND NOT EXISTS(SELECT 1 FROM app_delivery_events e
        WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_created')
  ), recent AS (
    SELECT * FROM own_orders ORDER BY created_at DESC,id DESC LIMIT 41
  ), current_tables AS (
    SELECT CASE WHEN o.room_table ~ '^([1-9][0-9]?|100)$' THEN o.room_table::integer END AS table_no,
      jsonb_agg(o.id ORDER BY o.created_at) AS orders,count(*)::integer AS count
    FROM own_orders o WHERE o.status IN ('pending','confirmed','preparing','ready')
      AND o.room_table ~ '^([1-9][0-9]?|100)$'
      AND NOT EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=${businessId}
        AND e.order_id=o.id AND e.event_type='catalog_sale_created')
    GROUP BY o.room_table
  ) SELECT
    COALESCE((SELECT jsonb_agg(to_jsonb(r)||jsonb_build_object('items',COALESCE((
      SELECT jsonb_agg(jsonb_build_object('description',i.description,'quantity',i.quantity) ORDER BY i.created_at,i.id)
      FROM app_delivery_order_items i WHERE i.business_id=${businessId} AND i.order_id=r.id
    ),'[]'::jsonb)) ORDER BY r.created_at DESC,r.id DESC) FROM recent r),'[]'::jsonb) AS orders,
    COALESCE((SELECT jsonb_agg(to_jsonb(t) ORDER BY t.table_no) FROM current_tables t),'[]'::jsonb) AS tables,
    (SELECT jsonb_build_object('total',count(*),'today',count(*) FILTER(WHERE created_at >=
      (date_trunc('day',now() AT TIME ZONE 'America/Asuncion') AT TIME ZONE 'America/Asuncion')),
      'pending',count(*) FILTER(WHERE status IN ('pending','confirmed')),
      'preparing',count(*) FILTER(WHERE status='preparing'),'ready',count(*) FILTER(WHERE status='ready'),
      'completed',count(*) FILTER(WHERE status='delivered')) FROM own_orders) AS activity`;
  const result = rows[0] || {}, orders = Array.isArray(result.orders) ? result.orders : [];
  return {branchId, scope: 'own', orders: orders.slice(0, 40), tables: Array.isArray(result.tables) ? result.tables : [],
    activity: result.activity || {total: 0, today: 0, pending: 0, preparing: 0, ready: 0, completed: 0}, truncated: orders.length > 40};
}

async function dispatch(sql, businessId, branchId, userId, board) {
  const orders = Array.isArray(board.orders) ? board.orders : [];
  const rows = await sql`SELECT o.id FROM app_delivery_orders o
    WHERE o.business_id=${businessId} AND o.branch_id=${branchId} AND o.status='out_for_delivery'
      AND (SELECT e.actor_user_id FROM app_delivery_events e
        WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='status_out_for_delivery'
        ORDER BY e.created_at DESC,e.id DESC LIMIT 1)=${userId}`;
  const ownIds = new Set(rows.map(row => String(row.id)));
  return {...board, branchId, scope: 'own', availableCount: orders.filter(order => order.status === 'ready').length,
    orders: orders.filter(order => ownIds.has(String(order.id)))};
}

module.exports = {waiter, dispatch};
