'use strict';

const crypto = require('node:crypto');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const PAYMENTS = new Map([['efectivo','Efectivo'],['cash','Efectivo'],['transferencia','Transferencia'],['tarjeta','Tarjeta'],['qr','QR']]);

class ExpenseError extends Error {
  constructor(code, status, message) { super(message); this.code = code; this.status = status; }
}

function localDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  return ['year','month','day'].map(key => parts.find(part => part.type === key).value).join('-');
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '1900-01-01') return false;
  const parsed = new Date(value + 'T12:00:00.000Z');
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10) === value;
}

function deterministicId(businessId, requestId, index) {
  const hex = crypto.createHash('sha256').update(`mattsystem-expense-v1|${businessId}|${requestId}|${index}`).digest('hex').slice(0,32).split('');
  hex[12] = '5'; hex[16] = ((parseInt(hex[16],16) & 3) | 8).toString(16);
  const value = hex.join('');
  return [value.slice(0,8),value.slice(8,12),value.slice(12,16),value.slice(16,20),value.slice(20)].join('-');
}

function prepareBatch(businessId, branchId, input) {
  const invalid = () => { throw new ExpenseError('EXPENSE_INVALID',400,'Revisá la fecha, el concepto, la categoría, el importe y la forma de pago de cada gasto. No se guardó ningún registro.'); };
  if (typeof businessId !== 'string' || !UUID.test(businessId) || typeof branchId !== 'string' || !UUID.test(branchId) ||
      typeof input?.requestId !== 'string' || !UUID.test(input.requestId))
    throw new ExpenseError('EXPENSE_SCOPE_REQUIRED',400,'Seleccioná una sucursal y volvé a preparar la carga de gastos.');
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 250) invalid();
  businessId = businessId.toLowerCase(); branchId = branchId.toLowerCase();
  const requestId = input.requestId.toLowerCase();
  const items = input.items.map(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) invalid();
    // Reject coercion of booleans, arrays, objects, hexadecimal and scientific notation strings.
    const rawAmount = item.amount;
    const amount = typeof rawAmount === 'number' || (typeof rawAmount === 'string' && /^\d+$/.test(rawAmount.trim())) ? Number(rawAmount) : NaN;
    const payment = typeof item.payment === 'string' ? PAYMENTS.get(item.payment.trim().toLowerCase()) : undefined;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 999999999999 || !validDate(item.date) || !payment ||
        typeof item.description !== 'string' || !item.description.trim() || item.description.trim().length > 100 ||
        typeof item.category !== 'string' || !item.category.trim() || item.category.trim().length > 80 ||
        /\u0000/.test(item.description + item.category)) invalid();
    const cashMode = payment === 'Efectivo' ? item.cashMode : 'none';
    if (payment === 'Efectivo' && !['current','historical'].includes(cashMode)) invalid();
    return {date:item.date,description:item.description.trim(),category:item.category.trim(),amount,payment,cashMode};
  });
  const digest = crypto.createHash('sha256').update(JSON.stringify({version:1,branchId,items})).digest('hex');
  const prefix = 'ms-expense:' + requestId + ':', reference = prefix + digest;
  const records = items.map((item,index) => ({...item,id:deterministicId(businessId,requestId,index),cash_mode:item.cashMode,reference}));
  return {businessId,branchId,requestId,reference,prefix,items,records,json:JSON.stringify(records),
    total:items.reduce((sum,item)=>sum+item.amount,0),
    cashCount:items.filter(item=>item.payment === 'Efectivo' && item.cashMode === 'current').length,
    historicalCount:items.filter(item=>item.payment === 'Efectivo' && item.cashMode === 'historical').length};
}

async function saveBatch(sql, actorUserId, batch, today = localDate()) {
  const {businessId,branchId,requestId,reference,prefix} = batch;
  let rows;
  try {
    // A preceding statement gives a concurrent replay a fresh READ COMMITTED
    // snapshot after it acquires the mutex. Existing primary keys are the final
    // duplicate guard; no schema change invalidates existing operational backups.
    [,rows] = await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtextextended(${`expense-batch:${businessId}:${requestId}`}::text,0))`,
      sql`WITH incoming AS MATERIALIZED (
          SELECT * FROM jsonb_to_recordset(${batch.json}::jsonb)
            AS i(id uuid,date text,description text,category text,amount numeric,payment text,cash_mode text,reference text)
        ), existing AS MATERIALIZED (
          SELECT e.* FROM app_financial_entries e WHERE e.business_id=${businessId}::uuid
            AND (e.reference LIKE ${prefix + '%'}::text OR e.id IN (SELECT id FROM incoming))
        ), existing_state AS MATERIALIZED (
          SELECT count(*)::integer AS count,
            NOT EXISTS (SELECT 1 FROM existing e LEFT JOIN incoming i ON i.id=e.id
              WHERE i.id IS NULL OR e.branch_id IS DISTINCT FROM ${branchId}::uuid
                OR e.reference IS DISTINCT FROM ${reference}::text OR e.entry_type <> 'expense'
                OR e.description IS DISTINCT FROM i.description OR e.category IS DISTINCT FROM i.category
                OR e.amount IS DISTINCT FROM i.amount OR e.payment_method IS DISTINCT FROM i.payment
                OR e.paid_at IS DISTINCT FROM (i.date||'T12:00:00.000Z')::timestamptz) AS matches
          FROM existing
        ), session AS MATERIALIZED (
          SELECT id FROM app_cash_sessions
          WHERE business_id=${businessId}::uuid AND branch_id=${branchId}::uuid AND status='open'
            AND ${batch.cashCount}::integer > 0 AND NOT EXISTS (SELECT 1 FROM existing)
            AND NOT EXISTS (SELECT 1 FROM incoming WHERE cash_mode='current' AND date<>${today}::text)
          ORDER BY opened_at DESC LIMIT 1 FOR UPDATE
        ), gate AS MATERIALIZED (
          SELECT CASE
            WHEN state.count > 0 THEN CASE WHEN state.count=${batch.items.length}::integer AND state.matches THEN 'replayed' ELSE 'conflict' END
            WHEN EXISTS (SELECT 1 FROM incoming WHERE date>${today}::text) THEN 'future_date'
            WHEN EXISTS (SELECT 1 FROM incoming WHERE cash_mode='current' AND date<>${today}::text) THEN 'cash_date'
            WHEN ${batch.cashCount}::integer > 0 AND NOT EXISTS (SELECT 1 FROM session) THEN 'cash_closed'
            ELSE 'created' END AS code FROM existing_state state
        ), inserted AS (
          INSERT INTO app_financial_entries(id,business_id,branch_id,entry_type,category,description,amount,payment_method,reference,paid_at,actor_user_id)
          SELECT i.id,${businessId}::uuid,${branchId}::uuid,'expense',i.category,i.description,i.amount,i.payment,i.reference,
            (i.date||'T12:00:00.000Z')::timestamptz,${actorUserId}::uuid
          FROM incoming i,gate WHERE gate.code='created' RETURNING *
        ), cash AS (
          INSERT INTO app_cash_movements(id,business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
          SELECT e.id,e.business_id,e.branch_id,session.id,'expense',e.category,e.description,e.amount,e.payment_method,e.reference,e.actor_user_id
          FROM inserted e JOIN incoming i ON i.id=e.id CROSS JOIN session WHERE i.cash_mode='current' RETURNING id
        ), audit AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT ${businessId}::uuid,${actorUserId}::uuid,'cash.expenses_batch_created','expense_batch',${requestId}::text,
            jsonb_build_object('branch_id',${branchId}::uuid,'count',${batch.items.length}::integer,'total',${batch.total}::numeric,
              'cash_count',${batch.cashCount}::integer,'historical_count',${batch.historicalCount}::integer)
          FROM gate WHERE gate.code='created' RETURNING id
        )
        SELECT gate.code,
          CASE WHEN gate.code='created' THEN COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM inserted e),'[]'::jsonb)
            WHEN gate.code='replayed' THEN COALESCE((SELECT jsonb_agg(to_jsonb(e) ORDER BY e.id) FROM existing e),'[]'::jsonb)
            ELSE '[]'::jsonb END AS entries,
          CASE WHEN gate.code='created' THEN (SELECT count(*)::integer FROM cash)
            WHEN gate.code='replayed' THEN (SELECT count(*)::integer FROM app_cash_movements m JOIN existing e ON e.id=m.id
              WHERE m.business_id=${businessId}::uuid AND m.branch_id=${branchId}::uuid)
            ELSE 0 END AS cash_count
        FROM gate`
    ]);
  } catch (error) {
    // An inaccessible branch may hide a previously used key under RLS. A PK
    // conflict still rejects the reuse without disclosing the other branch.
    if (error?.code === '23505') throw new ExpenseError('EXPENSE_IDEMPOTENCY_CONFLICT',409,'Esta carga ya fue utilizada con otros datos. Actualizá los gastos antes de volver a guardar.');
    throw error;
  }
  const result = rows?.[0];
  const failures = {
    conflict:['EXPENSE_IDEMPOTENCY_CONFLICT',409,'La carga ya fue registrada con otros datos. No se agregó ningún gasto.'],
    cash_closed:['EXPENSE_CASH_CLOSED',409,'No hay una caja abierta en esta sucursal. Abrila para registrar los gastos en efectivo de hoy. No se guardó ningún gasto del lote.'],
    cash_date:['EXPENSE_CASH_DATE',400,'Caja actual solo admite gastos con fecha de hoy en Paraguay. Para un gasto de otra fecha, seleccioná Histórico sin caja. No se guardó ningún gasto del lote.'],
    future_date:['EXPENSE_FUTURE_DATE',400,'Un gasto pagado no puede tener fecha futura. No se guardó ningún gasto del lote.']
  };
  if (failures[result?.code]) throw new ExpenseError(...failures[result.code]);
  if (!result || !['created','replayed'].includes(result.code) || !Array.isArray(result.entries) || result.entries.length !== batch.items.length)
    throw new Error('Expense batch returned an invalid receipt');
  return {ok:true,requestId,branchId,saved:result.entries.length,replayed:result.code === 'replayed',
    cashMovements:Number(result.cash_count),historicalCashExpenses:batch.historicalCount,entries:result.entries};
}

module.exports = {ExpenseError,localDate,prepareBatch,saveBatch};
