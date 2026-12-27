'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const backup = require('../lib/business-backup');
const BUSINESS = '11111111-1111-4111-8111-111111111111';
const SELECTED = '22222222-2222-4222-8222-222222222222';
const SNAPSHOT = '33333333-3333-4333-8333-333333333333';
const OTHER_BUSINESS = '44444444-4444-4444-8444-444444444444';
function database(response) {
  const calls = [];
  const sql = async (parts, ...values) => {
    calls.push({text: parts.join('?'), values});
    if (response instanceof Error) throw response;
    return response;
  };
  sql.calls = calls;
  return sql;
}

test('scope is explicit for operational, legacy and unsupported formats', () => {
  assert.deepEqual(backup.describePayload({products: []}), {scope: 'legacy', version: 1});
  assert.deepEqual(backup.describePayload({format: backup.FORMAT, version: 2, scope: 'operational'}), {scope: 'operational', version: 2});
  for (const payload of [null, [], {format: backup.FORMAT, version: 3}, {format: 'other'}]) {
    assert.equal(backup.describePayload(payload).scope, 'unsupported');
  }
});

test('create calls one atomic database function without serializing operational rows', async () => {
  const sql = database([{backup: {id: SNAPSHOT, scope: 'operational', version: 2}}]);
  const result = await backup.createBackup(sql, BUSINESS);
  assert.equal(sql.calls.length, 1);
  assert.match(sql.calls[0].text, /app_create_operational_backup/);
  assert.deepEqual(sql.calls[0].values, [BUSINESS, 'Respaldo operativo manual', 'manual']);
  assert.equal(result.backup.id, SNAPSHOT);
  assert.deepEqual(result.download, {backupId: SNAPSHOT, chunked: true});
  assert.equal('data' in result, false);
});

test('daily capture continues after a failed business and records a safe reason', async () => {
  const captured = [], failures = [];
  const sql = async (parts, ...values) => {
    const statement = parts.join('?');
    if (statement.includes('app_create_operational_backup')) {
      captured.push(values[0]);
      assert.equal(values[2], 'daily_cron');
      if (values[0] === BUSINESS) throw new Error('private SQL payload BACKUP_TOO_LARGE');
      return [{backup: {id: SNAPSHOT}}];
    }
    assert.match(statement, /INSERT INTO app_backup_log/);
    failures.push(values);
    return [];
  };
  const result = await backup.createDailyBackups(sql, [{id: BUSINESS}, {id: OTHER_BUSINESS}]);
  assert.deepEqual(captured, [BUSINESS, OTHER_BUSINESS]);
  assert.deepEqual(result.created, [{businessId: OTHER_BUSINESS, backup: {id: SNAPSHOT}}]);
  assert.deepEqual(result.failed, [{businessId: BUSINESS, code: 'BACKUP_TOO_LARGE'}]);
  assert.equal(failures[0][0], BUSINESS);
  assert.deepEqual(JSON.parse(failures[0][1]), {source: 'daily_cron', scope: 'operational', code: 'BACKUP_TOO_LARGE'});
  assert.equal(JSON.stringify({result, failures}).includes('private SQL'), false);
});

test('a failure to record an error cannot prevent the next business backup', async () => {
  let captures = 0;
  const sql = async (parts) => {
    if (parts.join('?').includes('app_create_operational_backup')) {
      captures++;
      if (captures === 1) throw new Error('connection string and tenant data must not escape');
      return [{backup: {id: SNAPSHOT}}];
    }
    throw new Error('logging connection unavailable');
  };
  const result = await backup.createDailyBackups(sql, [{id: BUSINESS}, {id: OTHER_BUSINESS}]);
  assert.equal(captures, 2);
  assert.deepEqual(result.failed, [{businessId: BUSINESS, code: 'BACKUP_UNAVAILABLE'}]);
  assert.deepEqual(result.loggingFailed, [BUSINESS]);
  assert.equal(result.created.length, 1);
  assert.equal(JSON.stringify(result).includes('connection'), false);
});

test('daily capture with no businesses performs no database writes', async () => {
  const sql = database([]);
  assert.deepEqual(await backup.createDailyBackups(sql, []), {created: [], failed: [], loggingFailed: []});
  assert.equal(sql.calls.length, 0);
});

function dailyCronHarness(failed = false,security=0,slow=0,critical=0,empty=false,due=true,alerts=null) {
  const source = fs.readFileSync(path.join(__dirname, '../api/[...path].js'), 'utf8');
  const start = source.indexOf("    if (path === '/api/internal/backup' && req.method === 'GET') {");
  const end = source.indexOf("    if (path === '/api/maintenance/status'", start);
  const gateStart = source.indexOf('  // Authenticate internal cron before touching the database or public IP rate limiter.');
  const gateEnd = source.indexOf('  const qaNeedsSession=', gateStart);
  assert.ok(gateStart > 0 && gateEnd > gateStart && start > gateEnd && end > start);
  const calls = [], emailEvents = [], pushEvents = [], claimed = new Set();
  const sql = async (parts, ...values) => {
    const statement = parts.join('?').replace(/\s+/g, ' ').trim();
    calls.push({statement, values});
    if (statement.includes('SELECT b.id, NOT EXISTS') && statement.includes('AS due FROM businesses')) return empty ? [] : [{id: BUSINESS,due}, {id: OTHER_BUSINESS,due}];
    if (statement.includes('FROM app_platform_notification_settings')) return [alerts?.settings||{enabled: false, alert_days: [15]}];
    if (statement.includes("SELECT 'service'::text")) {
      assert.match(statement, /NOW\(\) AT TIME ZONE 'America\/Asuncion'/);
      assert.match(statement, /to_char\(l\.expires_at,'YYYY-MM-DD'\) AS due_date/);
      assert.match(statement, /\(l\.expires_at-clock\.today\)::int AS days_left/);
      assert.match(statement, /WHERE \? AND renewal_date BETWEEN clock\.today/);
      return (alerts?.rows||[]).filter(row=>row.entity_type==='license'||values[0]===true);
    }
    if (statement.startsWith('WITH logged AS ( INSERT INTO app_expiry_alert_events')) {
      assert.match(statement, /ON CONFLICT\(entity_type,entity_id,due_date,alert_days_before\) DO NOTHING/);
      assert.match(statement, /FROM app_users u CROSS JOIN logged WHERE u\.active=TRUE/);
      assert.match(statement, /u\.business_id=\?::uuid AND u\.is_platform_admin=FALSE/);
      const key=JSON.stringify(values.slice(0,4));
      if(claimed.has(key))return [];
      claimed.add(key);
      const rows=[{id:'notice-admin',user_id:'admin-qa',business_id:null}];
      if(values[0]==='license')rows.push({id:'notice-customer',user_id:'customer-qa',business_id:values[4]});
      return rows;
    }
    if (statement.includes('COUNT(*)::int AS total') && statement.includes('FROM app_business_backups')) return [{total: empty ? 0 : 2, valid: empty ? 0 : 2}];
    if (statement.includes('errors_24h')) return [{errors_24h: 0, slow_api_24h: slow, critical_api_24h: critical}];
    if (statement.includes('locked_accounts')&&statement.includes('FROM app_login_attempts')) return [{locked_accounts:security}];
    if (statement.includes('expiring_7d')) return [{expiring_7d: 0}];
    if (/^(INSERT|DELETE) /.test(statement)) return [];
    throw new Error('Unexpected daily cron statement: ' + statement);
  };
  const context = vm.createContext({
    path: '/api/internal/backup', process: {env: {CRON_SECRET: 'isolated-cron-test'}}, qaPreview: require('../lib/qa-preview-guard'),
    crypto, Date, healthReview: require('../lib/health-review'), safeEqual: (a, b) => a === b, setRequestContext: () => {}, db: () => sql,
    send: (res, status, payload) => Object.assign(res, {status, payload: JSON.parse(JSON.stringify(payload))}),
    sendWebPush: async (_,userIds,title,message,tag,options) => {
      if(!alerts)throw new Error('Tests must not send notifications');
      pushEvents.push({userIds:[...userIds],title,message,tag,admin:options?.admin===true});
      if(alerts.pushFails&&options?.admin)throw new Error('Simulated push outage');
      return {sent:0,failed:0};
    },
    console:{warn:()=>{},error:()=>{}},
    notifyAdminEmail: async code => { emailEvents.push(code); return 'unconfirmed'; },
    businessBackup: {createDailyBackups: async (_,selected) => ({
      created: !selected.length ? [] : failed ? [{businessId: OTHER_BUSINESS}] : [{businessId: BUSINESS}, {businessId: OTHER_BUSINESS}],
      failed: failed ? [{businessId: BUSINESS, code: 'BACKUP_TOO_LARGE'}] : [], loggingFailed: []
    })}
  });
  const handler = new vm.Script('(async function(req,res) {const requestMethod=String(req.method||\'GET\').toUpperCase();' + source.slice(gateStart, gateEnd) + source.slice(start, end) + '})').runInContext(context);
  return {calls, emailEvents, pushEvents, request: async (authorization = 'Bearer isolated-cron-test', method='GET') => {
    const response = {};
    await handler({method, headers: {authorization}}, response);
    return response;
  }};
}

function expiryFixture(daysLeft, entityType='license') {
  // The SQL projection supplies ISO text, not the driver's DATE object.
  const due_date=new Date(Date.UTC(2026,11,27+daysLeft)).toISOString().slice(0,10);
  return {entity_type:entityType,id:'qa-'+entityType+'-'+daysLeft,business_id:entityType==='license'?BUSINESS:null,
    due_date,days_left:daysLeft,item_name:'QA Example',item_group:'QA'};
}
test('expiry alerts use calendar days and send only configured 7, 3 and 0 day notices without duplicates', async()=>{
  const alerts={settings:{enabled:true,alert_days:[7,3,0]},rows:[7,3,0,2].map(day=>expiryFixture(day)).concat(expiryFixture(3,'service'))};
  const h=dailyCronHarness(false,0,0,0,true,true,alerts);
  const first=await h.request();
  assert.equal(first.status,200);
  assert.equal(first.payload.expiryAlertsCreated,7);
  assert.deepEqual(h.pushEvents.filter(e=>!e.admin).map(e=>e.userIds[0]),['customer-qa','customer-qa','customer-qa']);
  assert.equal(h.pushEvents.filter(e=>e.admin).length,4);
  assert.ok(h.pushEvents.some(e=>e.title==='Tu licencia vence hoy'&&e.message.includes('2026-12-27')));
  assert.ok(h.pushEvents.some(e=>e.message.includes('2027-01-03')));
  assert.ok(h.pushEvents.every(e=>!e.tag.endsWith('-2')));
  assert.equal((await h.request()).payload.expiryAlertsCreated,0);
  assert.equal(h.pushEvents.length,7);
  assert.equal(h.calls.filter(c=>/^WITH logged AS/.test(c.statement)).length,8);
});
test('disabled service expiry alerts preserve critical license notices', async()=>{
  const h=dailyCronHarness(false,0,0,0,true,true,{settings:{enabled:false,alert_days:[7,3,0]},rows:[expiryFixture(0),expiryFixture(0,'service')]});
  assert.equal((await h.request()).payload.expiryAlertsCreated,2);
  assert.equal(h.calls.some(c=>c.statement.includes('expiry_clock')),true);
  assert.equal(h.pushEvents.length,2);
  assert.ok(h.pushEvents.every(e=>!e.tag.includes('-service-')));
});
test('a same-day-only fallback and push outage keep customer in-app notices and do not stop the cron', async()=>{
  const h=dailyCronHarness(false,0,0,0,true,true,{settings:{enabled:true,days_before:0},rows:[expiryFixture(0),expiryFixture(3)],pushFails:true});
  const result=await h.request();
  assert.equal(result.status,200);
  assert.equal(result.payload.expiryAlertsCreated,2);
  assert.equal(h.pushEvents.length,2);
  assert.ok(h.pushEvents.some(e=>!e.admin&&e.title==='Tu licencia vence hoy'));
  assert.equal((await h.request()).payload.expiryAlertsCreated,0);
});

test('daily cron retains prior backups for failed businesses and reports partial failure', async () => {
  const h = dailyCronHarness(true), response = await h.request();
  assert.equal(response.status, 500);
  assert.equal(response.payload.ok, false);
  assert.equal(response.payload.created, 1);
  assert.equal(response.payload.failed, 1);
  assert.equal(response.payload.healthSnapshot, 'critical');
  assert.deepEqual(h.emailEvents, ['backup_error']);
  const prune = h.calls.find(call => call.statement.startsWith('DELETE FROM app_business_backups b'));
  assert.match(prune.statement, /WHERE b\.business_id IN .* AND \(b\.created_at/);
  assert.deepEqual(JSON.parse(prune.values[0]), [OTHER_BUSINESS]);
  const globalLog = h.calls.find(call => call.statement.startsWith('INSERT INTO app_backup_log'));
  assert.equal(globalLog.values[0], 'failed');
  assert.equal(JSON.parse(globalLog.values[1]).failed, 1);
  assert.ok(h.calls.some(call => call.statement.startsWith('DELETE FROM app_health_events')));
});

test('daily cron reports success only after all business captures succeed', async () => {
  const h = dailyCronHarness(), response = await h.request();
  assert.equal(response.status, 200);
  assert.equal(response.payload.ok, true);
  assert.equal(response.payload.created, 2);
  assert.equal(response.payload.failed, 0);
  assert.equal(response.payload.healthSnapshot, 'healthy');
  assert.deepEqual(h.emailEvents, []);
});

test('daily cron rejects missing and incorrect authorization without database work', async () => {
  for (const authorization of ['', 'Bearer wrong']) {
    const h = dailyCronHarness();
    assert.equal((await h.request(authorization)).status, 401);
    assert.equal(h.calls.length, 0);
    assert.deepEqual(h.emailEvents, []);
  }
});

test('daily cron rejects other HTTP methods before database work', async () => {
  const h = dailyCronHarness();
  assert.equal((await h.request('Bearer isolated-cron-test','POST')).status,405);
  assert.equal(h.calls.length,0);
  assert.deepEqual(h.emailEvents, []);
});

test('restore uses only selected backup and tenant and preserves the microsecond version token', async () => {
  const updatedAt = '2026-12-03 18:01:02.123456+00';
  const sql = database([{result: {ok: true, restored: true, backupId: SELECTED, scope: 'operational', version: 2, updatedAt, safetyBackupId: SNAPSHOT}}]);
  const result = await backup.restoreBackup(sql, BUSINESS, SELECTED);
  assert.equal(sql.calls.length, 1);
  assert.match(sql.calls[0].text, /app_restore_operational_backup/);
  assert.deepEqual(sql.calls[0].values, [BUSINESS, SELECTED]);
  assert.equal(result.updatedAt, updatedAt);
  assert.equal(result.safetyBackupId, SNAPSHOT);
  assert.match(result.message, /permisos y las licencias/);
});

test('legacy restore never claims to restore relational ERP data', async () => {
  const sql = database([{result: {ok: true, restored: true, backupId: SELECTED, scope: 'legacy', version: 1, safetyBackupId: SNAPSHOT}}]);
  const result = await backup.restoreBackup(sql, BUSINESS, SELECTED);
  assert.match(result.message, /no contiene el historial relacional/);
});

test('invalid IDs and offsets do not reach the database', async () => {
  const sql = database([]);
  await assert.rejects(backup.createBackup(sql, 'bad'), /BACKUP_INVALID_ID/);
  await assert.rejects(backup.restoreBackup(sql, BUSINESS, 'bad'), /BACKUP_INVALID_ID/);
  for (const offset of [-1, 0.5, NaN, 'oops', '', backup.MAX_PAYLOAD_BYTES + 1]) {
    await assert.rejects(backup.getBackupChunk(sql, BUSINESS, SELECTED, offset), /BACKUP_INVALID_OFFSET/);
  }
  assert.equal(sql.calls.length, 0);
});

test('download preserves raw bigint/timestamp values and uses database character offsets', async () => {
  const chunk = '{"id":9007199254740993,"at":"2026-12-03 18:01:02.123456+00","name":"🧁"}';
  const sql = database([{id: SELECTED, checksum: 'a'.repeat(64), actual_checksum: 'a'.repeat(64), payload_bytes: Buffer.byteLength(chunk),
    total_characters: [...chunk].length, chunk}]);
  const result = await backup.getBackupChunk(sql, BUSINESS, SELECTED, '0');
  assert.equal(result.chunk, chunk);
  assert.equal(result.nextOffset, [...chunk].length);
  assert.notEqual(result.nextOffset, chunk.length);
  assert.equal(result.complete, true);
  assert.equal(sql.calls[0].values.at(-1), BUSINESS);
  assert.equal(sql.calls[0].values.at(-2), SELECTED);
  assert.match(sql.calls[0].text, /payload::text/);
});

test('download refuses corrupted and missing backups', async () => {
  await assert.rejects(backup.getBackupChunk(database([]), BUSINESS, SELECTED), /BACKUP_NOT_FOUND/);
  await assert.rejects(backup.getBackupChunk(database([{checksum: 'a', actual_checksum: 'b'}]), BUSINESS, SELECTED), /BACKUP_CHECKSUM_MISMATCH/);
});

test('list and every chunk select are scoped to the selected business', async () => {
  const sql = database([]);
  await backup.listBackups(sql, BUSINESS);
  assert.match(sql.calls[0].text, /WHERE business_id=\?::uuid/);
  assert.deepEqual(sql.calls[0].values, [BUSINESS]);
});

test('errors distinguish busy, corrupt, schema, tenant and FK failures without leaking SQL details', () => {
  assert.equal(backup.publicFailure(new Error('BACKUP_SCHEMA_MISMATCH')).body.code, 'BACKUP_SCHEMA_MISMATCH');
  assert.equal(backup.publicFailure(new Error('BACKUP_TENANT_MISMATCH')).status, 409);
  for (const code of ['23503', '23514', '23505', '23502', '22P02']) {
    const result = backup.publicFailure({code, detail: 'private table information'});
    assert.equal(result.body.code, 'BACKUP_DATA_INVALID');
    assert.equal(JSON.stringify(result).includes('private table'), false);
  }
  assert.equal(backup.publicFailure({code: '55P03'}).body.code, 'BACKUP_BUSY');
  assert.equal(backup.publicFailure({code: '42501'}).status, 403);
  assert.equal(backup.publicFailure(new Error('unexpected infrastructure failure')), null);
});

// These are deployment-contract guards, not a substitute for the isolated
// PostgreSQL restore drill. That drill must cover actual FK/rollback/role behavior.
const migration = fs.readFileSync(path.join(__dirname, '../migrations/063_operational_business_backups.sql'), 'utf8');
test('operational schema whitelist includes all 23 required tables and excludes live authorization', () => {
  assert.equal(backup.OPERATIONAL_TABLES.length, 23);
  const whitelist = migration.slice(migration.indexOf('SELECT ARRAY['), migration.indexOf(']::text[]'));
  for (const name of backup.OPERATIONAL_TABLES) assert.ok(whitelist.includes("'" + name + "'"), name);
  for (const name of ['app_users', 'app_user_branch_access', 'app_licenses', 'app_business_addons', 'app_audit_logs']) {
    assert.equal(backup.OPERATIONAL_TABLES.includes(name), false, name);
  }
});

test('restore is guarded, atomic and keeps FK/check enforcement', () => {
  assert.match(migration, /SECURITY DEFINER/);
  assert.match(migration, /authorize_operational_backup\(p_business_id,FALSE\)/);
  assert.match(migration, /saved\.checksum IS DISTINCT FROM encode/);
  assert.match(migration, /BACKUP_TENANT_MISMATCH/);
  assert.match(migration, /BACKUP_SCHEMA_MISMATCH/);
  assert.match(migration, /BACKUP_BRANCH_ACCESS_CONFLICT/);
  assert.match(migration, /IN SHARE ROW EXCLUSIVE MODE/);
  assert.match(migration, /ON CONFLICT\(id\).*DO UPDATE/s);
  assert.match(migration, /WHERE app_branches\.business_id=EXCLUDED\.business_id/);
  assert.equal(/DISABLE TRIGGER|session_replication_role/i.test(migration), false);
  assert.equal(/EXCEPTION\s+WHEN\s+OTHERS/i.test(migration), false);
  assert.match(migration, /SECURITY INVOKER/);
  assert.match(migration, /current_user=pg_get_userbyid/);
  assert.equal((migration.match(/WHEN \(NOT public\.app_is_operational_restore/g) || []).length, 4);
  assert.match(migration, /RETURNING updated_at::text INTO updated_at_text/);
  assert.match(migration, /state_data := snapshot - 'users'/);
  assert.equal(/(?:DELETE FROM|UPDATE|INSERT INTO) public\.(?:app_users|app_licenses|app_user_branch_access)\b/.test(migration), false);
});

test('daily cron includes a daily summary and warns about slow requests and blocked accounts',async()=>{const h=dailyCronHarness(false,2,3),r=await h.request();assert.equal(r.payload.healthSnapshot,'warning');const notices=h.calls.filter(c=>c.statement.startsWith('INSERT INTO app_notifications'));assert(notices.some(c=>c.values.includes('Resumen diario de MATTSYSTEM')));assert(notices.some(c=>c.values.includes('Rendimiento de MATTSYSTEM: revisar')));assert(notices.some(c=>c.values.includes('Seguridad de MATTSYSTEM: revisar')));});

test('restore refuses incomplete, mismatched or unsupported receipts without retrying', async () => {
 const receipt={ok:true,restored:true,backupId:SELECTED,safetyBackupId:SNAPSHOT,scope:'operational',version:2};
 for(const change of [{ok:false},{backupId:OTHER_BUSINESS},{safetyBackupId:SELECTED},{safetyBackupId:null},{version:3},{scope:'unknown'}]){
   const sql=database([{result:{...receipt,...change}}]);
   await assert.rejects(backup.restoreBackup(sql,BUSINESS,SELECTED),/receipt could not be verified/);
   assert.equal(sql.calls.length,1);
 }
});
test('download refuses malformed metadata and incomplete Unicode chunks', async () => {
 const receipt={id:SELECTED,checksum:'a'.repeat(64),actual_checksum:'a'.repeat(64),payload_bytes:6,total_characters:3,chunk:'a🧁b'};
 assert.equal((await backup.getBackupChunk(database([receipt]),BUSINESS,SELECTED)).complete,true);
 for(const change of [{id:OTHER_BUSINESS},{total_characters:'invalid'},{payload_bytes:2},{chunk:'🧁'},{chunk:'abcd'},{chunk:'🧁🧁'}]){
   await assert.rejects(backup.getBackupChunk(database([{...receipt,...change}]),BUSINESS,SELECTED),/could not be verified/);
 }
});

test('daily cron treats no active businesses as not applicable without a false backup alarm',async()=>{
 const h=dailyCronHarness(false,0,0,0,true),r=await h.request();
 assert.equal(r.status,200);assert.equal(r.payload.healthSnapshot,'healthy');assert.equal(r.payload.created,0);
 const notices=h.calls.filter(c=>c.statement.startsWith('INSERT INTO app_notifications'));
 assert(!notices.some(c=>c.values.includes('No hay respaldos internos registrados')));
 assert.deepEqual(h.emailEvents,[]);
});
test('daily cron records an isolated slow request without escalating to a warning',async()=>{
 const h=dailyCronHarness(false,0,1,0),r=await h.request();
 assert.equal(r.payload.healthSnapshot,'healthy');
 assert(!h.calls.some(c=>c.statement.startsWith('INSERT INTO app_notifications')&&c.values.includes('Rendimiento de MATTSYSTEM: revisar')));
});
test('daily cron escalates even one critical request',async()=>{
 const h=dailyCronHarness(false,0,1,1),r=await h.request();
 assert.equal(r.payload.healthSnapshot,'warning');
 assert(h.calls.some(c=>c.statement.startsWith('INSERT INTO app_notifications')&&c.values.includes('Rendimiento de MATTSYSTEM: revisar')));
});

test('gastronomic backup extends v2 without changing the operational schema fingerprint',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/123_catalog_menu_backup_extension.sql'),'utf8');
 assert.ok(!sql.includes('CREATE OR REPLACE FUNCTION app_private.operational_backup_tables'));
 assert.ok(!sql.includes('CREATE OR REPLACE FUNCTION app_private.operational_backup_schema'));
 assert.match(sql,/''catalogMenu'',app_private\.catalog_menu_backup_extension\(\$1\)/);
 assert.match(sql,/IF snapshot \? 'catalogMenu' THEN/);
 assert.match(sql,/app_private\.catalog_menu_backup_valid\(menu_extension\) IS NOT TRUE/);
 assert.match(sql,/IF menu_extension IS NOT NULL THEN/);
 assert.match(sql,/REVOKE ALL ON FUNCTION app_private\.restore_catalog_menu_extension\(uuid,jsonb\) FROM PUBLIC,mattsystem_app/);
 assert.match(sql,/WHERE business_id=bid/);
 assert.ok(sql.indexOf('safety := app_private.operational_backup_payload')<sql.indexOf('PERFORM app_private.restore_catalog_menu_extension'));
 assert.match(sql,/BACKUP_CHECKSUM_MISMATCH/);
 assert.match(sql,/BACKUP_BRANCH_ACCESS_CONFLICT/);
});

test('catalog branding backup remains optional, tenant scoped and independent of live authorization',()=>{
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/139_catalog_branding_backup.sql'),'utf8');
 assert.ok(!sql.includes('CREATE OR REPLACE FUNCTION app_private.operational_backup_tables'));
 assert.ok(!sql.includes('CREATE OR REPLACE FUNCTION app_private.operational_backup_schema'));
 assert.match(sql,/''catalogBranding'',app_private\.catalog_branding_backup_extension\(\$1\)/);
 assert.match(sql,/IF snapshot \? 'catalogBranding' THEN/);
 assert.match(sql,/app_private\.catalog_branding_backup_valid\(branding_extension\) IS NOT TRUE/);
 assert.match(sql,/IF branding_extension IS NOT NULL THEN/);
 assert.match(sql,/REVOKE ALL ON FUNCTION app_private\.restore_catalog_branding_extension\(uuid,jsonb\) FROM PUBLIC,mattsystem_app/);
 assert.match(sql,/WHERE business_id=bid/);
 assert.match(sql,/ON CONFLICT\(business_id\) DO UPDATE SET image=EXCLUDED.image/);
 assert.match(sql,/app_catalog_image_valid\(extension->>'image','logo'\)/);
 assert.ok(sql.indexOf('safety := app_private.operational_backup_payload')<sql.indexOf('PERFORM app_private.restore_catalog_branding_extension'));
 assert.doesNotMatch(sql,/app_catalog_permissions|catalog_orders_enabled|UPDATE public\.app_licenses/);
 assert.match(sql,/BACKUP_CHECKSUM_MISMATCH/);
 assert.match(sql,/''catalogMenu'',app_private\.catalog_menu_backup_extension\(\$1\)/);
});

test('weekly backup skips recent copies while daily checks and reminders continue',async()=>{
 const h=dailyCronHarness(false,0,0,0,false,false);
 const r=await h.request();
 assert.equal(r.status,200);
 assert.equal(r.payload.created,0);
 assert.ok(h.calls.some(c=>c.statement.includes('AS due FROM businesses')&&c.statement.includes("America/Asuncion")&&c.statement.includes('date - 6')&&c.statement.includes('bb.checksum=')&&c.statement.includes("bb.payload->>'schemaFingerprint'=s.fingerprint")&&c.statement.includes("bb.payload->>'businessId'=b.id::text")));
 assert.ok(h.calls.some(c=>c.statement.includes('app_admin_ops_daily')));
 assert.ok(h.calls.some(c=>c.statement.includes('INSERT INTO app_health_snapshots')));
 assert.ok(!h.calls.some(c=>c.statement.startsWith('INSERT INTO app_backup_log')));
});

test('restore receipt describes new business settings only if present in the restored snapshot',async()=>{
 const receipt={ok:true,restored:true,backupId:SELECTED,scope:'operational',version:2,safetyBackupId:SNAPSHOT};
 const modern=await backup.restoreBackup(database([{result:{...receipt,rowsRestored:{businessPreferences:1}}}]),BUSINESS,SELECTED);
 const old=await backup.restoreBackup(database([{result:receipt}]),BUSINESS,SELECTED);
 assert.match(modern.message,/automatizaciones e impresión térmica/);assert.doesNotMatch(old.message,/automatizaciones e impresión térmica/);
});


test('restore-specific daily order guard runs before the elevated allocator',()=>{
 const migration=require('node:fs').readFileSync(require('node:path').join(__dirname,'../migrations/20261226_preserve_daily_order_numbers_on_restore.sql'),'utf8');
 assert.match(migration,/CREATE OR REPLACE TRIGGER app_assign_daily_order_number[\s\S]*WHEN \(NOT public\.app_is_operational_restore\(NEW\.business_id\)\)[\s\S]*EXECUTE FUNCTION public\.app_assign_daily_order_number\(\)/);
 assert.doesNotMatch(migration,/DISABLE TRIGGER|GRANT .*app_daily_order_counters|UPDATE public\.app_delivery_orders/i);
});
