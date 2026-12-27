'use strict';

// Persistence/restore lives in migration 063. A single SQL function call keeps
// validation, the safety snapshot and every replacement in one transaction.
// Never round-trip operational rows through JS: bigint IDs and timestamp
// microseconds must survive backup, export and restore without conversion.
const FORMAT = 'mattsystem-business-operational';
const VERSION = 2;
const MAX_PAYLOAD_BYTES = 25 * 1024 * 1024;
const CHUNK_CHARACTERS = 512 * 1024;
const OPERATIONAL_TABLES = Object.freeze([
  'app_branches', 'app_customers', 'app_suppliers', 'app_products',
  'app_recipes', 'app_recipe_ingredients', 'app_branch_inventory',
  'app_sales', 'app_sale_items', 'app_purchases', 'app_purchase_items',
  'app_cash_sessions', 'app_production_batches', 'app_inventory_movements',
  'app_delivery_orders', 'app_delivery_order_items', 'app_delivery_events',
  'app_receivable_debts', 'app_receivable_payments', 'app_financial_entries',
  'app_cash_movements', 'app_receivable_audit', 'app_state'
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ERROR_MESSAGES = Object.freeze({
  BACKUP_FORBIDDEN: [403, 'Solo un administrador activo puede gestionar copias de este negocio.'],
  BACKUP_BUSINESS_NOT_FOUND: [404, 'El negocio no existe, está inactivo o está en la papelera.'],
  BACKUP_NOT_FOUND: [404, 'No se encontró la copia de seguridad de este negocio.'],
  BACKUP_CHECKSUM_MISMATCH: [409, 'La copia no superó la verificación de integridad. No se restauró ningún dato.'],
  BACKUP_TOO_LARGE: [413, 'El respaldo supera el límite de 25 MiB por negocio. Solicitá una copia de base de datos al administrador de la plataforma.'],
  BACKUP_INVALID_FORMAT: [409, 'La copia no tiene un formato válido. No se restauró ningún dato.'],
  BACKUP_UNSUPPORTED_VERSION: [409, 'Esta versión de respaldo no es compatible. No se restauró ningún dato.'],
  BACKUP_ORDER_PROOF_CONFLICT: [409, 'La copia no conserva un pedido, sucursal o cobro con comprobantes privados. No se restauró ni eliminó ningún dato.'],
  BACKUP_SCHEMA_MISMATCH: [409, 'La estructura de la base cambió desde esta copia. Se necesita una conversión revisada antes de restaurarla. No se restauró ningún dato.'],
  BACKUP_TENANT_MISMATCH: [409, 'La copia contiene referencias que no pertenecen a este negocio. No se restauró ningún dato.'],
  BACKUP_INVALID_TABLES: [409, 'La copia está incompleta o incluye tablas no permitidas. No se restauró ningún dato.'],
  BACKUP_INVALID_COLUMNS: [409, 'Los campos de la copia no coinciden con la estructura vigente. No se restauró ningún dato.'],
  BACKUP_INVALID_MAIN_BRANCH: [409, 'La copia debe contener una sucursal principal activa. No se restauró ningún dato.'],
  BACKUP_BRANCH_ACCESS_CONFLICT: [409, 'Hay usuarios con acceso vigente a una sucursal que no figura en esta copia. Revisá esas asignaciones antes de restaurar. No se cambió ningún permiso ni dato.'],
  BACKUP_MISSING_USER: [409, 'La copia necesita un usuario histórico que ya no existe. No se restauró ningún dato.'],
  BACKUP_RECEIVABLE_BALANCE_INVALID: [409, 'Las deudas y sus pagos no concuerdan en esta copia. No se restauró ningún dato.'],
  BACKUP_LOYALTY_EXISTS: [409, 'Ya existe un programa o historial de fidelidad. No se sobrescribió ningún sello.'],
  BACKUP_LOYALTY_MISSING: [409, 'Esta copia no contiene un programa de fidelidad recuperable.'],
  BACKUP_LOYALTY_INVALID: [409, 'El historial de sellos no coincide con los saldos. No se recuperaron datos.'],
  BACKUP_INVALID_SOURCE: [400, 'El origen del respaldo no es válido.'],
  BACKUP_INVALID_ID: [400, 'Seleccioná un negocio y una copia válidos.'],
  BACKUP_INVALID_OFFSET: [400, 'La posición de descarga no es válida.']
});

class BackupError extends Error {
  constructor(code) {
    super(code);
    this.name = 'BackupError';
    this.code = code;
  }
}

function requireId(value) {
  if (typeof value !== 'string' || !UUID.test(value)) throw new BackupError('BACKUP_INVALID_ID');
  return value.toLowerCase();
}

function describePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return {scope: 'unsupported', version: null};
  if (!Object.prototype.hasOwnProperty.call(payload, 'format')) return {scope: 'legacy', version: 1};
  return payload.format === FORMAT && payload.version === VERSION && payload.scope === 'operational'
    ? {scope: 'operational', version: VERSION}
    : {scope: 'unsupported', version: null};
}

function publicFailure(error) {
  const match = String(error && error.message || '').match(/\bBACKUP_[A-Z_]+\b/);
  let code = error instanceof BackupError ? error.code : match && match[0];
  if (code && ERROR_MESSAGES[code]) {
    return {status: ERROR_MESSAGES[code][0], body: {error: ERROR_MESSAGES[code][1], code}};
  }
  const sqlCode = String(error && error.code || '');
  if (sqlCode === '42501') return publicFailure(new BackupError('BACKUP_FORBIDDEN'));
  if (['55P03', '40P01', '40001'].includes(sqlCode)) {
    return {status: 409, body: {error: 'El negocio está recibiendo cambios. Esperá unos segundos e intentá nuevamente. No se restauró ningún dato.', code: 'BACKUP_BUSY'}};
  }
  if (['23503', '23505', '23514', '23502', '22P02', '22003', '22007', '22008'].includes(sqlCode)) {
    return {status: 409, body: {error: 'La copia contiene datos o relaciones incompatibles con la base actual. La restauración se revirtió por completo.', code: 'BACKUP_DATA_INVALID'}};
  }
  return null;
}

async function listBackups(sql, businessId) {
  const id = requireId(businessId);
  return sql`SELECT id,label,checksum,payload_bytes,created_at::text AS created_at,restored_at::text AS restored_at,
      (jsonb_typeof(payload->'loyaltySnapshot')='object' AND payload->'loyaltySnapshot'->'version'='1'::jsonb) AS has_loyalty,
      CASE WHEN NOT (payload ? 'format') THEN 'legacy'
        WHEN payload->>'format'='mattsystem-business-operational' AND payload->'version'='2'::jsonb AND payload->>'scope'='operational'
          THEN 'operational' ELSE 'unsupported' END AS scope,
      CASE WHEN NOT (payload ? 'format') THEN 1
        WHEN payload->>'format'='mattsystem-business-operational' AND payload->'version'='2'::jsonb THEN 2 ELSE NULL END AS version,
      CASE WHEN NOT (payload ? 'format') THEN 'legacy'
        WHEN payload->>'format'='mattsystem-business-operational' AND payload->'version'='2'::jsonb AND payload->>'scope'='operational'
          THEN CASE WHEN payload->>'schemaFingerprint'=(SELECT public.app_operational_backup_fingerprint())
            THEN 'compatible' ELSE 'requires_conversion' END
        ELSE 'unsupported' END AS schema_compatibility
    FROM app_business_backups WHERE business_id=${id}::uuid
    ORDER BY created_at DESC,id DESC LIMIT 20`;
}

async function createBackup(sql, businessId, options = {}) {
  const id = requireId(businessId);
  const source = options.source || 'manual';
  if (!['manual', 'daily_cron'].includes(source)) throw new BackupError('BACKUP_INVALID_SOURCE');
  const label = String(options.label || (source === 'daily_cron' ? 'Respaldo operativo automático semanal' : 'Respaldo operativo manual')).slice(0, 120);
  const rows = await sql`SELECT public.app_create_operational_backup(${id}::uuid,${label}::text,${source}::text) AS backup`;
  const backup = rows[0] && rows[0].backup;
  if (!backup || !UUID.test(String(backup.id || ''))) throw new Error('Operational backup returned no identifier');
  return {ok: true, backup, download: {backupId: backup.id, chunked: true}};
}

// Each capture is atomic on its own. A failed business must not prevent the
// remaining businesses from receiving their daily backup. Keep diagnostics
// limited to known error codes, never SQL details or operational payloads.
async function createDailyBackups(sql, businesses) {
  const created = [], failed = [], loggingFailed = [];
  for (const candidate of businesses) {
    const businessId = requireId(candidate.id);
    try {
      const result = await createBackup(sql, businessId, {source: 'daily_cron'});
      created.push({businessId, backup: result.backup});
    } catch (error) {
      const failure = {businessId, code: publicFailure(error)?.body.code || 'BACKUP_UNAVAILABLE'};
      failed.push(failure);
      try {
        await sql`INSERT INTO app_backup_log(business_id,status,storage_reference,details)
          VALUES(${businessId}::uuid,'failed',NULL,${JSON.stringify({source: 'daily_cron', scope: 'operational', code: failure.code})}::jsonb)`;
      } catch (_) {
        loggingFailed.push(businessId);
      }
    }
  }
  return {created, failed, loggingFailed};
}

async function restoreBackup(sql, businessId, backupId) {
  const id = requireId(businessId);
  const selected = requireId(backupId);
  const rows = await sql`SELECT public.app_restore_operational_backup(${id}::uuid,${selected}::uuid) AS result`;
  const result = rows[0] && rows[0].result;
  // A restore may already have committed when its receipt is incomplete.
  // Never label an unverified response as a successful operational restore.
  if (!result || result.ok !== true || result.restored !== true ||
      result.backupId !== selected || typeof result.safetyBackupId !== 'string' ||
      !UUID.test(result.safetyBackupId) || result.safetyBackupId === selected ||
      !((result.scope === 'operational' && result.version === VERSION) ||
        (result.scope === 'legacy' && result.version === 1)))
    throw new Error('Operational restore receipt could not be verified');
  const message = result.scope === 'legacy'
    ? 'Se restauró la copia antigua de configuración y datos sincronizados (app_state). Esta copia no contiene el historial relacional de ventas, caja, inventario ni cuentas por cobrar. Recargá el sistema.'
    : 'Se restauraron los datos operativos del negocio y se guardó una copia del estado anterior. Las cuentas de acceso, los permisos y las licencias vigentes se conservaron. Recargá el sistema.';
  const preferences = result.scope==='operational' && result.rowsRestored?.businessPreferences===1 ? ' Se restauraron también las preferencias de automatizaciones e impresión térmica.' : '';
  return {...result, message: message + preferences};
}

// PostgreSQL substring offsets count characters, while JavaScript strings count
// UTF-16 code units. Always use nextOffset returned by this query; never compute
// it with chunk.length. Raw text also preserves bigint IDs > Number.MAX_SAFE_INTEGER.
async function getBackupChunk(sql, businessId, backupId, offset = 0) {
  const id = requireId(businessId);
  const selected = requireId(backupId);
  const position = typeof offset === 'string' && /^\d+$/.test(offset) ? Number(offset) : offset;
  if (!Number.isSafeInteger(position) || position < 0 || position > MAX_PAYLOAD_BYTES) throw new BackupError('BACKUP_INVALID_OFFSET');
  const rows = await sql`SELECT id,checksum,payload_bytes,
      substring(payload::text FROM ${position + 1}::integer FOR ${CHUNK_CHARACTERS}::integer) AS chunk,
      char_length(payload::text) AS total_characters,
      encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'::text),'hex') AS actual_checksum
    FROM app_business_backups WHERE id=${selected}::uuid AND business_id=${id}::uuid LIMIT 1`;
  const row = rows[0];
  if (!row) throw new BackupError('BACKUP_NOT_FOUND');
  if (row.checksum !== row.actual_checksum) throw new BackupError('BACKUP_CHECKSUM_MISMATCH');
  const totalCharacters = Number(row.total_characters), payloadBytes = Number(row.payload_bytes);
  if (row.id !== selected || typeof row.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(row.checksum) ||
      !Number.isSafeInteger(totalCharacters) || totalCharacters < 1 ||
      !Number.isSafeInteger(payloadBytes) || payloadBytes < totalCharacters || payloadBytes > MAX_PAYLOAD_BYTES ||
      typeof row.chunk !== 'string')
    throw new Error('Backup download receipt could not be verified');
  if (position > totalCharacters) throw new BackupError('BACKUP_INVALID_OFFSET');
  const expectedCharacters = Math.min(CHUNK_CHARACTERS, totalCharacters - position);
  if (row.chunk.length !== expectedCharacters) {
    // Fast path for ordinary text; count Unicode code points only when needed.
    if (row.chunk.length < expectedCharacters || row.chunk.length > expectedCharacters * 2)
      throw new Error('Backup download chunk length could not be verified');
    let characters = 0;
    for (const _character of row.chunk) characters++;
    if (characters !== expectedCharacters)
      throw new Error('Backup download chunk length could not be verified');
  }
  const nextOffset = Math.min(position + CHUNK_CHARACTERS, totalCharacters);
  return {backupId: row.id, checksum: row.checksum, payloadBytes,
    chunk: row.chunk, offset: position, nextOffset, totalCharacters, complete: nextOffset === totalCharacters};
}

module.exports = {FORMAT, VERSION, MAX_PAYLOAD_BYTES, CHUNK_CHARACTERS, OPERATIONAL_TABLES,
  BackupError, describePayload, publicFailure, listBackups, createBackup, createDailyBackups, restoreBackup, getBackupChunk};
