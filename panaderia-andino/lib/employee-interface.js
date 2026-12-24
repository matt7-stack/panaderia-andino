'use strict';

// Presentation settings are deliberately separate from permission grants.
const versions = Object.freeze(['simple', 'intermediate', 'complete']);
const profiles = Object.freeze(['auto', 'waiter', 'cashier', 'kitchen', 'dispatch', 'sales', 'inventory', 'services']);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const businessUser = user => !!user && user.is_platform_admin !== true && user.isPlatformAdmin !== true && uuid(user.id) && uuid(user.business_id);
const owner = user => businessUser(user) && user.role === 'admin';
const employee = user => businessUser(user) && user.role === 'employee';

function view(policy, preferences, businessId) {
  const assignedVersion = versions.includes(policy?.assigned_version) ? policy.assigned_version : 'simple';
  const allowChange = policy?.allow_change === true;
  const profile = profiles.includes(policy?.profile) ? policy.profile : 'auto';
  const policyRevision = uuid(policy?.revision) ? policy.revision : null;
  const stored = object(preferences?.employeeInterfaces) ? preferences.employeeInterfaces[businessId] : null;
  const personalVersion = allowChange && policyRevision && object(stored) && stored.policyRevision === policyRevision && versions.includes(stored.version) ? stored.version : null;
  return {version: personalVersion || assignedVersion, assignedVersion, allowChange, profile, personalVersion, policyRevision};
}

function ownerInput(input) {
  if (!object(input) || Object.keys(input).some(key => !['employeeId', 'version', 'allowChange', 'profile'].includes(key)) ||
      !uuid(input.employeeId) || !versions.includes(input.version) || typeof input.allowChange !== 'boolean' || !profiles.includes(input.profile)) return null;
  return {employeeId: input.employeeId, version: input.version, allowChange: input.allowChange, profile: input.profile};
}

function personalInput(input) {
  return object(input) && Object.keys(input).length === 1 && versions.includes(input.version) ? {version: input.version} : null;
}

function migrationRequired(error) {
  return error?.code === '42P01' && (!error.message || /app_employee_interface_settings/.test(error.message));
}

async function policies(sql, user) {
  if (!owner(user)) return new Map();
  try {
    const rows = await sql`SELECT employee_user_id,assigned_version,allow_change,profile,revision
      FROM app_employee_interface_settings WHERE business_id=${user.business_id}`;
    return new Map(rows.map(row => [String(row.employee_user_id), view(row, null, user.business_id)]));
  } catch (error) {
    // Older deployments must keep their account list usable while the migration is being installed.
    if (!migrationRequired(error)) throw error;
    return new Map();
  }
}

async function route(path, req, res, user, {db, send, body}) {
  const ownerRoute = path === '/api/business/employees/interface';
  if (ownerRoute ? !owner(user) : !employee(user)) {
    return send(res, 403, {error: ownerRoute ? 'Solo el Dueño puede asignar la interfaz del empleado.' : 'Esta preferencia está disponible para empleados.'});
  }
  if (ownerRoute ? req.method !== 'PUT' : !['GET', 'PUT'].includes(req.method)) return send(res, 405, {error: 'Método no permitido.'});
  const input = req.method === 'PUT' ? (ownerRoute ? ownerInput(body(req)) : personalInput(body(req))) : null;
  if (req.method === 'PUT' && !input) return send(res, 400, {error: 'Configuración de interfaz inválida.'});
  const sql = db(), businessId = String(user.business_id);
  try {
    if (ownerRoute) {
      const rows = await sql`WITH target AS MATERIALIZED (
        SELECT id FROM app_users WHERE id=${input.employeeId} AND business_id=${businessId}
          AND role='employee' AND is_platform_admin=FALSE FOR UPDATE
      ), saved AS (
        INSERT INTO app_employee_interface_settings(business_id,employee_user_id,assigned_version,allow_change,profile,updated_by)
        SELECT ${businessId}::uuid,id,${input.version},${input.allowChange},${input.profile},${user.id}::uuid FROM target
        ON CONFLICT(business_id,employee_user_id) DO UPDATE SET assigned_version=EXCLUDED.assigned_version,
          allow_change=EXCLUDED.allow_change,profile=EXCLUDED.profile,updated_by=EXCLUDED.updated_by,
          revision=gen_random_uuid(),updated_at=NOW()
        RETURNING employee_user_id,assigned_version,allow_change,profile,revision
      ), audit AS (
        INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
        SELECT ${businessId}::uuid,${user.id}::uuid,'employee.interface_updated','employee',employee_user_id::text,
          jsonb_build_object('assignedVersion',assigned_version,'allowChange',allow_change,'profile',profile)
        FROM saved RETURNING id
      ) SELECT saved.* FROM saved`;
      if (!rows.length) return send(res, 404, {error: 'No se encontró un empleado de este negocio.'});
      // Every owner save rotates the revision, so an older personal choice can never override it.
      return send(res, 200, {...view(rows[0], null, businessId), employeeId: String(rows[0].employee_user_id)});
    }
    if (req.method === 'GET') {
      const rows = await sql`SELECT s.assigned_version,s.allow_change,s.profile,s.revision,p.preferences
        FROM (SELECT ${user.id}::uuid AS user_id) current_employee
        LEFT JOIN app_employee_interface_settings s ON s.employee_user_id=current_employee.user_id AND s.business_id=${businessId}
        LEFT JOIN app_notification_preferences p ON p.user_id=current_employee.user_id`;
      return send(res, 200, view(rows[0], rows[0]?.preferences, businessId));
    }
    // The choice and its policy revision come from one database snapshot. A concurrent owner
    // change invalidates the old revision; an employee never needs UPDATE rights on the policy.
    const rows = await sql`WITH policy AS MATERIALIZED (
      SELECT assigned_version,allow_change,profile,revision FROM app_employee_interface_settings
      WHERE business_id=${businessId} AND employee_user_id=${user.id}
    ), saved AS (
      INSERT INTO app_notification_preferences(user_id,preferences,updated_at)
      SELECT ${user.id}::uuid,jsonb_build_object('system',true,'financial',true,'support',true,'desktop',false,
        'employeeInterfaces',jsonb_build_object(${businessId}::text,jsonb_build_object('version',${input.version}::text,'policyRevision',revision::text))),NOW()
      FROM policy WHERE allow_change=TRUE
      ON CONFLICT(user_id) DO UPDATE SET preferences=jsonb_set(
        CASE WHEN jsonb_typeof(app_notification_preferences.preferences)='object' THEN app_notification_preferences.preferences ELSE '{}'::jsonb END,
        '{employeeInterfaces}',
        (CASE WHEN jsonb_typeof(app_notification_preferences.preferences->'employeeInterfaces')='object'
          THEN app_notification_preferences.preferences->'employeeInterfaces' ELSE '{}'::jsonb END) || EXCLUDED.preferences->'employeeInterfaces',true),updated_at=NOW()
      RETURNING preferences
    ) SELECT policy.*,saved.preferences FROM policy LEFT JOIN saved ON TRUE`;
    if (!rows.length || rows[0].allow_change !== true || !rows[0].preferences) {
      return send(res, 403, {error: 'El Dueño eligió esta versión. Pedile que habilite el cambio.', code: 'EMPLOYEE_INTERFACE_LOCKED', employeeInterface: view(rows[0], null, businessId)});
    }
    return send(res, 200, view(rows[0], rows[0].preferences, businessId));
  } catch (error) {
    if (!migrationRequired(error)) throw error;
    if (!ownerRoute && req.method === 'GET') return send(res, 200, {...view(null, null, businessId), available: false});
    return send(res, 503, {error: 'La configuración de interfaces todavía no está habilitada. Contactá al administrador.', code: 'EMPLOYEE_INTERFACE_MIGRATION_REQUIRED'});
  }
}

module.exports = {versions, profiles, uuid, owner, employee, view, ownerInput, personalInput, policies, route};
