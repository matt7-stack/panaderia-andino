#!/usr/bin/env node
'use strict';

/*
 * Administrative integration checks against the isolated loopback QA server.
 * Default/--plan and --validate never send HTTP. Only --run performs requests.
 * Reuses the private fixture safeguards and HTTP client from test-live-roles.js.
 * The fixture must additionally contain platformAdmin: { id, email, password }.
 * The caller must independently verify that this server uses the isolated DB.
 *
 * BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=/private/qa.json \
 *   node scripts/test-live-admin.js --run
 *
 * Creates a NEW QA business, accounts, licenses and branch on every run. All
 * target IDs are collected from that run's successful create responses; no
 * existing tenant is edited. No deletes, cleanup or mutation retries occur.
 * Passwords remain in memory. Output contains only labels, IDs and HTTP metadata.
 */

const crypto = require('node:crypto');
const { Client, loadFixture } = require('./test-live-roles');

const QA_ORIGIN = 'http://127.0.0.1:4317';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ERP = '/api/business/erp';
const USERS = '/api/business/users';
const REQUIRED_ENTERPRISE_MODULES = ['products', 'employees', 'users'];
const ADDONS = '/api/admin/business-addons';

class QaFailure extends Error {
  constructor(label, details = {}) {
    super(label);
    this.name = 'QaFailure';
    this.details = details;
  }
}

function ensure(value, label, details) {
  if (!value) throw new QaFailure(label, details);
}

function validateAdminFixture(fixture, base) {
  ensure(base.origin === QA_ORIGIN, 'Only the explicitly isolated loopback QA origin is allowed.');
  ensure(fixture.safety?.environment === 'isolated-test', 'An isolated-test fixture is required.');
  ensure(fixture.safety?.targetOrigin === base.origin, 'Fixture and QA origin must match.');
  ensure(fixture.safety?.allowSyntheticWrites === true, 'Synthetic writes must be explicitly enabled.');
  const admin = fixture.platformAdmin;
  ensure(admin && UUID.test(admin.id || ''), 'The synthetic platform administrator ID is required.');
  ensure(typeof admin.email === 'string' && admin.email.includes('@') &&
    typeof admin.password === 'string' && admin.password.length >= 12,
  'Private credentials for the synthetic platform administrator are required.');
  ensure(admin.businessId === undefined || admin.businessId === null, 'The fixture administrator must not belong to a business.');
  return admin;
}

function plan() {
  return {
    origin: QA_ORIGIN,
    usage: 'BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=<private fixture outside repo> node scripts/test-live-admin.js --run',
    modes: { '--plan': 'No fixture or network.', '--validate': 'Private fixture validation only; no HTTP.', '--run': 'Explicit isolated integration run.' },
    fixture: 'Existing test-live-roles fixture plus platformAdmin: { id, email, password }; mode 0600, outside repository.',
    independentPrecondition: 'Verify that the loopback QA server connects to the isolated QA database, never production.',
    checks: ['pinned synthetic administrator identity', 'new business and owner', 'Basic pending license denies ERP',
      'Enterprise pending license plus explicitly contracted branches addon synchronizes modules', 'addon pending/active state', 'license/user/device quotas',
      'owner-only employee creation and quota enforcement', 'branch creation/editing and membership', 'addon suspension/reactivation preserves branches',
      'staff permission changes revoke sessions', 'license suspension/reactivation/renewal',
      'own password change and stale-session rejection', 'user deactivation', 'business deactivation/reactivation', 'concurrent reactivation versus creation for the last staff slot'],
    mutations: 'Only accounts, licenses, branch, permissions and business created by this execution; synthetic renewal payment of 1000.',
    noDeletes: true, noCleanup: true, noMutationRetries: true,
    limitations: 'API integration, not a browser test. Does not modify shared plan settings or use existing business fixtures.'
  };
}

async function run(fixture, base) {
  const platformAdmin = validateAdminFixture(fixture, base);
  const runId = 'QA-ADMIN-' + Date.now().toString(36).toUpperCase() + '-' + crypto.randomBytes(4).toString('hex').toUpperCase();
  const businessName = runId + ' isolated business';
  const businessSlug = runId.toLowerCase();
  const requests = [], passed = [], clients = [], uncertainWrites = [];
  const created = { userIds: [], licenseIds: [], branchIds: [] };
  const evidence = {};
  const newUserIds = new Set(), newLicenseIds = new Set(), newBranchIds = new Set();
  const newEmails = new Set();
  const client = role => { const value = new Client(role, base, requests); clients.push(value); return value; };
  const admin = client('platform-admin'), owner = client('new-owner'), supervisor = client('new-supervisor'), employee = client('new-employee');
  const credentials = role => {
    const value = { email: businessSlug + '-' + role + '@example.invalid', password: 'Qa!' + crypto.randomBytes(24).toString('base64url') };
    newEmails.add(value.email);
    return value;
  };
  const ownerCredentials = credentials('owner'), supervisorCredentials = credentials('supervisor'), employeeCredentials = credentials('employee');
  const record = label => { passed.push(label); process.stdout.write('PASS ' + label + '\n'); };
  const ownedBusiness = id => ensure(UUID.test(created.businessId || '') && id === created.businessId, 'Mutation must target only this run\'s new business.');
  const ownedUser = id => ensure(newUserIds.has(id), 'Mutation must target only an account created in this run.');
  const ownedLicense = id => ensure(newLicenseIds.has(id), 'Mutation must target only a license created in this run.');
  const ownedBranch = id => ensure(newBranchIds.has(id), 'Mutation must target only a branch of the new QA business.');

  function guard(who, method, endpoint, options) {
    ensure(new URL(endpoint, base).origin === QA_ORIGIN, 'Request cannot leave the isolated origin.');
    ensure(method !== 'DELETE', 'Deletion is forbidden in this integration test.');
    if (method === 'GET') return;
    const input = options.body || {};
    if (endpoint === '/api/auth/logout') return;
    if (endpoint === '/api/auth/login') {
      ensure(who === admin ? input.email === platformAdmin.email : newEmails.has(input.email), 'Login must use the pinned fixture admin or a new QA account.');
      return;
    }
    if (endpoint === '/api/auth/change-password') {
      ensure(who !== admin && who.qaUserId && newUserIds.has(who.qaUserId), 'Password change is restricted to a newly created QA account.');
      return;
    }
    if (endpoint.startsWith('/api/admin/')) ensure(who === admin && admin.qaVerified === true, 'Administrative writes require the verified synthetic administrator.');
    if (endpoint === '/api/admin/businesses' && method === 'POST') {
      ensure(!created.businessId && input.name === businessName && input.slug === businessSlug && input.activateTrial === false,
        'Only one uniquely named new QA business can be created.');
      return;
    }
    if (endpoint === '/api/admin/businesses' && method === 'PATCH') { ownedBusiness(input.id); return; }
    if (endpoint === '/api/admin/users' && method === 'POST') {
      ownedBusiness(input.businessId); ensure(newEmails.has(input.email), 'Owner must use a generated QA email.'); return;
    }
    if (endpoint === '/api/admin/users' && method === 'PATCH') { ownedUser(input.id); return; }
    if (endpoint === '/api/admin/licenses' && method === 'POST') { ownedBusiness(input.businessId); return; }
    if (endpoint === '/api/admin/licenses' && method === 'PATCH') { ownedLicense(input.id); return; }
    if (endpoint === ADDONS && method === 'PUT') {
      ownedBusiness(input.businessId);
      ensure(input.moduleKey === 'branches' && ['active', 'suspended'].includes(input.status) &&
        (input.status !== 'active' || input.contractConfirmed === true),
      'Addon writes are restricted to the newly contracted branches addon of this run.');
      return;
    }
    ensure(who !== admin && who.qaBusinessId === created.businessId && newUserIds.has(who.qaUserId),
      'Tenant writes require an authenticated account created in the new QA business.');
    if (endpoint === USERS && method === 'POST') { ensure(newEmails.has(input.email), 'Staff creation must use a generated QA email.'); return; }
    if (endpoint === USERS && method === 'PATCH') {
      ownedUser(input.id);
      ensure((input.permissions && !input.action) || input.action === 'reactivate', 'Only permission edits or reactivation of a newly created QA account are allowed here.');
      return;
    }
    if (endpoint === ERP && input.module === 'branches') {
      if (method === 'POST') { ensure(input.name.startsWith(runId), 'Branch creation requires the unique QA label.'); return; }
      if (method === 'PATCH' && input.action === 'assign_user') {
        ownedBranch(input.branchId); ensure(newEmails.has(input.email), 'Branch assignment must target a newly created QA account.'); return;
      }
      if (method === 'PATCH' && !input.action) { ownedBranch(input.id); return; }
    }
    throw new QaFailure('Mutation is outside the explicit integration-test allowlist.');
  }

  function rememberResponse(method, endpoint, data, who) {
    // Preserve IDs even when a negative test unexpectedly creates a record.
    if (method !== 'POST' || !created.businessId || !data || typeof data !== 'object') return;
    if ([USERS, '/api/admin/users'].includes(endpoint)) {
      const row = data.employee || data.user;
      if (UUID.test(row?.id || '') && newEmails.has(row.email) &&
        (endpoint === USERS ? who.qaBusinessId === created.businessId : row.businessId === created.businessId)) {
        newUserIds.add(row.id); if (!created.userIds.includes(row.id)) created.userIds.push(row.id);
      }
    }
    if (endpoint === '/api/admin/licenses' && UUID.test(data.license?.id || '') && data.license.business_id === created.businessId) {
      newLicenseIds.add(data.license.id); if (!created.licenseIds.includes(data.license.id)) created.licenseIds.push(data.license.id);
    }
    if (endpoint === ERP && UUID.test(data.branch?.id || '') && data.branch.business_id === created.businessId) {
      newBranchIds.add(data.branch.id); if (!created.branchIds.includes(data.branch.id)) created.branchIds.push(data.branch.id);
    }
  }

  let currentStep = 'initialization', failure;
  async function expect(who, method, endpoint, status, label, options = {}) {
    currentStep = label;
    guard(who, method, endpoint, options);
    let response;
    try { response = await who.request(method, endpoint, options); }
    catch (_) {
      if (method !== 'GET') uncertainWrites.push({ role: who.role, method, endpoint, reason: 'transport-error; never retried' });
      throw new QaFailure(label, { transportError: true });
    }
    rememberResponse(method, endpoint, response.data, who);
    const details = { expectedStatus: status, actualStatus: response.status };
    if (/^[A-Z0-9_]{1,80}$/.test(response.data?.code || '')) details.code = response.data.code;
    if (response.status >= 500 && method !== 'GET') uncertainWrites.push({ role: who.role, method, endpoint, status: response.status, reason: 'server error; mutation may have committed; never retried' });
    ensure((Array.isArray(status) ? status : [status]).includes(response.status), label, details);
    ensure(response.data && typeof response.data === 'object', label + ': JSON response required.');
    record(label);
    return Array.isArray(status) ? { status: response.status, data: response.data } : response.data;
  }

  async function login(who, creds, role, expectedId, label) {
    await expect(who, 'POST', '/api/auth/login', 200, label, { body: creds });
    const result = await expect(who, 'GET', '/api/auth/me', 200, label + ' session');
    ensure(result.authenticated === true && result.user?.id === expectedId && result.user.active === true, label + ': wrong authenticated identity.');
    if (who === admin) {
      ensure(result.user.isPlatformAdmin === true && result.user.businessId === null, 'Fixture account is not a tenant-free platform administrator.');
      admin.qaVerified = true;
    } else {
      ensure(result.user.isPlatformAdmin === false && result.user.businessId === created.businessId && result.user.role === role,
        label + ': account escaped the new QA business or role.');
      who.qaUserId = expectedId; who.qaBusinessId = created.businessId;
    }
    return result.user;
  }
  const erpGet = (who, module, branchId, status, label) => expect(who, 'GET', ERP, status, label, { query: { module, branchId } });
  const branchPatch = (who, payload, status, label) => expect(who, 'PATCH', ERP, status, label, { body: { module: 'branches', ...payload } });
  const licenseRead = label => expect(admin, 'GET', '/api/admin/business-license', 200, label, { query: { businessId: created.businessId } });
  const addonsRead = label => expect(admin, 'GET', ADDONS, 200, label, { query: { businessId: created.businessId } });
  const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());

  try {
    await login(admin, { email: platformAdmin.email, password: platformAdmin.password }, 'admin', platformAdmin.id, 'pinned synthetic platform administrator login');
    const catalog = await expect(admin, 'GET', '/api/admin/license-plan-settings', 200, 'read plan definitions without changing settings');
    const basic = catalog.plans?.find(row => row.plan_key === 'basic'), enterprise = catalog.plans?.find(row => row.plan_key === 'enterprise');
    ensure(basic && enterprise && Array.isArray(basic.modules) && Array.isArray(enterprise.modules), 'Basic and Enterprise plan definitions must exist.');
    ensure(REQUIRED_ENTERPRISE_MODULES.every(key => enterprise.modules.includes(key)), 'Enterprise fixture plan lacks a required test module.');
    const branchesCatalogEntry = catalog.modules?.find(row => row.module_key === 'branches');
    ensure(branchesCatalogEntry?.commercial_mode === 'addon' && branchesCatalogEntry.implemented === true && !enterprise.modules.includes('branches'),
      'This integration scenario requires branches to be an available addon outside the Enterprise plan.');
    const expectedEnterpriseModules = [...new Set([...enterprise.modules, 'branches'])];
    const baseline = await expect(admin, 'GET', '/api/admin/businesses', 200, 'read existing business IDs before creation');
    ensure(Array.isArray(baseline.businesses), 'Business list must be an array.');
    const existingIds = new Set(baseline.businesses.map(row => row.id));
    const business = await expect(admin, 'POST', '/api/admin/businesses', 201, 'create uniquely labeled Basic QA business without trial', {
      body: { name: businessName, slug: businessSlug, industry: 'comercios_generales', configMode: 'template', licensePlanKey: 'basic', activateTrial: false, trialOptInConfirmed: false, ownerName: runId + ' owner' }
    });
    ensure(UUID.test(business.business?.id || '') && !existingIds.has(business.business.id) && business.business.name === businessName && business.business.slug === businessSlug,
      'Create response must identify the newly named QA business, never an existing tenant.');
    created.businessId = business.business.id;
    ensure(business.licenseCreated === false && sameSet(business.configuration?.modules, basic.modules), 'New Basic business must have its plan modules and no automatic trial license.');

    const ownerCreated = await expect(admin, 'POST', '/api/admin/users', 201, 'create owner only in the new QA business', {
      body: { ...ownerCredentials, name: runId + ' owner', role: 'admin', businessId: created.businessId }
    });
    ensure(newUserIds.has(ownerCreated.user?.id), 'Owner creation must return a new scoped account.'); created.ownerId = ownerCreated.user.id;
    const basicCreated = await expect(admin, 'POST', '/api/admin/licenses', 201, 'issue Basic pending license', {
      body: { businessId: created.businessId, systemName: 'Mattsystem', plan: 'basic', status: 'pending', durationType: 'custom_days', durationDays: 30, billingDay: 1, notes: runId }
    });
    created.basicLicenseId = basicCreated.license?.id; ownedLicense(created.basicLicenseId);
    ensure(basicCreated.license.status === 'pending' && basicCreated.license.plan === 'basic' && sameSet(basicCreated.license.modules, basic.modules), 'Basic pending license must retain its plan modules.');
    ensure(basicCreated.license.user_limit === null ? basic.user_limit === null : Number(basicCreated.license.user_limit) === Number(basic.user_limit), 'Basic user quota must match the plan.');
    ensure(basicCreated.license.device_limit === null ? basic.device_limit == null : Number(basicCreated.license.device_limit) === Number(basic.device_limit), 'Basic device quota must match the plan.');
    await login(owner, ownerCredentials, 'admin', created.ownerId, 'new owner can authenticate with a pending license');
    const pending = await erpGet(owner, 'products', undefined, 403, 'pending license blocks ERP');
    ensure(pending.code === 'LICENSE_INACTIVE', 'Pending license must return LICENSE_INACTIVE.'); evidence.pendingLicenseBlocked = true;

    const enterpriseCreated = await expect(admin, 'POST', '/api/admin/licenses', 201, 'issue Enterprise pending license for the Basic-configured business', {
      body: { businessId: created.businessId, systemName: 'Mattsystem', plan: 'enterprise', status: 'pending', durationType: 'custom_days', durationDays: 30, billingDay: 1, userLimit: 2, deviceLimit: 3, additionalModules: ['branches'], notes: runId }
    });
    created.enterpriseLicenseId = enterpriseCreated.license?.id; ownedLicense(created.enterpriseLicenseId);
    ensure(enterpriseCreated.license.plan === 'enterprise' && enterpriseCreated.license.status === 'pending' && sameSet(enterpriseCreated.license.modules, expectedEnterpriseModules),
      'Pending Enterprise license must include its explicitly contracted branches addon.');
    const pendingAddon = (await addonsRead('read explicitly contracted branches addon before activation')).addons?.find(row => row.module_key === 'branches');
    ensure(pendingAddon?.contracted === false && pendingAddon.enabled === false && pendingAddon.status === 'pending',
      'An addon selected with a pending license must remain uncontracted, pending and disabled until activation.');
    const beforeActivation = await expect(owner, 'GET', '/api/auth/me', 200, 'inspect Basic configuration while Enterprise remains pending');
    ensure(sameSet(beforeActivation.user?.businessConfig?.configuredModules, basic.modules), 'Issuing a pending license must not silently change business configuration.');
    const activated = await expect(admin, 'PATCH', '/api/admin/licenses', 200, 'activate pending Enterprise through license action endpoint', {
      body: { id: created.enterpriseLicenseId, action: 'activate', durationType: 'custom_days', durationDays: 30 }
    });
    ensure(activated.license?.id === created.enterpriseLicenseId && activated.license.status === 'active', 'Enterprise activation must affect the newly issued license.');
    const activeOwner = await login(owner, ownerCredentials, 'admin', created.ownerId, 'owner authenticates with active Enterprise');
    const expectedConfigured = [...new Set([...basic.modules, ...expectedEnterpriseModules])];
    ensure(activeOwner.license?.valid === true && sameSet(activeOwner.license.modules, expectedEnterpriseModules) &&
      sameSet(activeOwner.businessConfig?.configuredModules, expectedConfigured) && sameSet(activeOwner.businessConfig?.licensedModules, expectedEnterpriseModules),
    'Activating pending Enterprise must synchronize configured and licensed modules.');
    const activeAddon = (await addonsRead('read branches addon after Enterprise activation')).addons?.find(row => row.module_key === 'branches');
    ensure(activeAddon?.contracted === true && activeAddon.enabled === true && activeAddon.status === 'active',
      'Enterprise activation must activate its contracted branches addon.');
    const activeLicense = (await licenseRead('read activated Enterprise license and quotas')).license;
    ensure(activeLicense.id === created.enterpriseLicenseId && activeLicense.plan === 'enterprise' && Number(activeLicense.user_limit) === 2 && Number(activeLicense.device_limit) === 3,
      'Enterprise license must preserve the explicitly selected staff and device quotas.');
    evidence.enterpriseActivation = { modulesSynchronized: true, branchesAddonExplicitlyContracted: true, addonPendingThenActive: true, staffLimit: 2, deviceLimit: 3 };
    const duplicateActive = await expect(admin, 'PATCH', '/api/admin/licenses', 409, 'a second license cannot become active for the same QA business', {
      body: { id: created.basicLicenseId, action: 'activate', durationType: 'custom_days', durationDays: 30 }
    });
    ensure(duplicateActive.code === 'ACTIVE_LICENSE_EXISTS', 'Duplicate activation must report ACTIVE_LICENSE_EXISTS.');
    evidence.enterpriseActivation.duplicateActiveLicenseRejected = true;

    // A later pending offer must not suspend an addon already enabled by the
    // current active license. The ordinary creation guard pins this one POST to
    // the business created above; its returned ID is retained without retries.
    const followupPending = await expect(admin, 'POST', '/api/admin/licenses', 201, 'issue a third pending license without disabling the already active branches addon', {
      body: { businessId: created.businessId, systemName: 'Mattsystem', plan: 'enterprise', status: 'pending', durationType: 'custom_days', durationDays: 30, billingDay: 1, userLimit: 2, deviceLimit: 3, additionalModules: ['branches'], notes: runId + ' follow-up pending license' }
    });
    created.followupPendingLicenseId = followupPending.license?.id; ownedLicense(created.followupPendingLicenseId);
    ensure(created.followupPendingLicenseId !== created.enterpriseLicenseId && created.followupPendingLicenseId !== created.basicLicenseId &&
      followupPending.license.status === 'pending' && sameSet(followupPending.license.modules, expectedEnterpriseModules),
    'The follow-up license must be a distinct pending record scoped to this new QA business.');
    const preservedAddon = (await addonsRead('existing branches addon remains active after another pending license is issued')).addons?.find(row => row.module_key === 'branches');
    ensure(preservedAddon?.contracted === true && preservedAddon.enabled === true && preservedAddon.status === 'active',
      'Issuing another pending license must preserve an existing active addon contract.');

    const initialBranches = await erpGet(owner, 'branches', undefined, 200, 'owner retains branch access after a third pending license is issued');
    ensure(initialBranches.branches?.length === 1 && UUID.test(initialBranches.branches[0].id || '') && initialBranches.branches[0].is_main === true && initialBranches.branches[0].active === true,
      'A new business must have exactly one active main branch.');
    evidence.enterpriseActivation.followupPendingPreservedActiveAddonAndAccess = true;
    created.mainBranchId = initialBranches.branches[0].id; newBranchIds.add(created.mainBranchId); created.branchIds.push(created.mainBranchId);
    await erpGet(owner, 'products', created.mainBranchId, 200, 'active Enterprise permits products in the main branch');
    const branchCreated = await expect(owner, 'POST', ERP, 201, 'owner creates secondary branch', {
      body: { module: 'branches', name: runId + ' secondary', code: 'QA-' + crypto.randomBytes(5).toString('hex').toUpperCase(), address: 'Synthetic QA address', managerName: 'Synthetic QA manager' }
    });
    created.secondaryBranchId = branchCreated.branch?.id; ownedBranch(created.secondaryBranchId);
    const editedBranch = await branchPatch(owner, { id: created.secondaryBranchId, name: runId + ' secondary edited', address: 'Synthetic edited address', managerName: 'Synthetic edited manager' }, 200, 'owner edits only the new secondary branch');
    ensure(editedBranch.branch?.name === runId + ' secondary edited' && editedBranch.branch.address === 'Synthetic edited address', 'Branch edits must persist.');

    const supervisorPermissions = { 'products.view': true, 'branches.view': true, 'branches.manage': true };
    const employeePermissions = { 'products.view': true, 'branches.view': true };
    for (const [role, creds, permissions] of [['supervisor', supervisorCredentials, supervisorPermissions], ['employee', employeeCredentials, employeePermissions]]) {
      const result = await expect(owner, 'POST', USERS, 201, 'owner creates ' + role, { body: { ...creds, name: runId + ' ' + role, role, permissions } });
      ensure(newUserIds.has(result.employee?.id) && result.employee.role === role, 'Created staff account must match its requested role.');
      created[role + 'Id'] = result.employee.id;
    }
    await login(supervisor, supervisorCredentials, 'supervisor', created.supervisorId, 'new supervisor login');
    await login(employee, employeeCredentials, 'employee', created.employeeId, 'new employee login');
    const excessDevice = client('new-owner-extra-device');
    const deviceDenied = await expect(excessDevice, 'POST', '/api/auth/login', 403, 'device quota rejects a fourth synthetic device', { body: ownerCredentials });
    ensure(deviceDenied.code === 'DEVICE_LIMIT_REACHED' && Number(deviceDenied.devices?.active) === 3 && Number(deviceDenied.devices?.limit) === 3 && !excessDevice.cookies.has('pa_session'),
      'Device quota must reject the extra device without issuing a session.');
    evidence.enterpriseActivation.deviceQuotaEnforced = true;
    const staff = await expect(owner, 'GET', USERS, 200, 'owner reads staff quotas');
    ensure(staff.limits?.plan === 'enterprise' && staff.limits.employeeLimit === 2 && staff.limits.activeEmployees === 2 && staff.limits.remaining === 0, 'Staff quota must count both new staff accounts.');
    const excessCredentials = credentials('quota-denied');
    await expect(owner, 'POST', USERS, 409, 'staff quota rejects a third active account', { body: { ...excessCredentials, name: runId + ' quota denied', role: 'employee', permissions: employeePermissions } });
    for (const who of [supervisor, employee]) {
      const deniedCredentials = credentials(who.role + '-denied');
      await expect(who, 'POST', USERS, 403, who.role + ' cannot create another employee', { body: { ...deniedCredentials, name: runId + ' denied staff', role: 'employee' } });
    }
    evidence.employeeCreation = { ownerOnly: true, quotaEnforced: true };

    await erpGet(employee, 'products', created.secondaryBranchId, 403, 'employee cannot access an unassigned secondary branch');
    for (const [who, creds] of [[supervisor, supervisorCredentials], [employee, employeeCredentials]]) {
      await branchPatch(owner, { action: 'assign_user', branchId: created.secondaryBranchId, email: creds.email }, 200, 'owner assigns secondary branch to ' + who.role);
      await erpGet(who, 'products', created.secondaryBranchId, 200, who.role + ' can read the newly assigned branch');
    }
    await expect(supervisor, 'POST', ERP, 403, 'supervisor cannot create a branch despite branches.manage permission', {
      body: { module: 'branches', branchId: created.secondaryBranchId, name: runId + ' forbidden branch', code: 'QA-DENIED' }
    });
    await branchPatch(supervisor, { id: created.secondaryBranchId, name: runId + ' forbidden edit' }, 403, 'supervisor cannot edit a branch');
    await expect(supervisor, 'PATCH', USERS, 403, 'supervisor cannot modify employee permissions', { body: { id: created.employeeId, permissions: { 'products.manage': true } } });
    await expect(owner, 'PATCH', USERS, 200, 'owner removes product read permission from the new employee', { body: { id: created.employeeId, permissions: { 'branches.view': true } } });
    await expect(employee, 'GET', '/api/auth/me', 401, 'permission edit revokes the old employee session');
    await login(employee, employeeCredentials, 'employee', created.employeeId, 'employee login after permission restriction');
    await erpGet(employee, 'products', created.secondaryBranchId, 403, 'assigned branch does not bypass missing product permission');
    await expect(owner, 'PATCH', USERS, 200, 'owner restores product read permission for the new employee', { body: { id: created.employeeId, permissions: employeePermissions } });
    await login(employee, employeeCredentials, 'employee', created.employeeId, 'employee login after permission restoration');
    await erpGet(employee, 'products', created.secondaryBranchId, 200, 'restored permission permits product read');
    evidence.branchesAndPermissions = { createdAndEdited: true, membershipEnforced: true, ownerOnlyAdministration: true, sessionsRevokedOnPermissionChange: true };

    const addonSuspended = await expect(admin, 'PUT', ADDONS, 200, 'suspend only the new QA business branches addon', {
      body: { businessId: created.businessId, moduleKey: 'branches', status: 'suspended' }
    });
    ensure(addonSuspended.addon?.business_id === created.businessId && addonSuspended.addon.module_key === 'branches' &&
      addonSuspended.addon.status === 'suspended' && addonSuspended.addon.enabled === false && addonSuspended.addon.contracted === true,
    'Addon suspension must preserve its contract and disable access.');
    const addonReadDenied = await erpGet(owner, 'branches', undefined, 403, 'suspended branches addon blocks branch listing');
    ensure(addonReadDenied.code === 'ADDON_INACTIVE', 'Suspended addon reads must report ADDON_INACTIVE.');
    const addonWriteDenied = await expect(owner, 'POST', ERP, 403, 'suspended branches addon blocks branch creation', {
      body: { module: 'branches', name: runId + ' forbidden suspended addon', code: 'QA-ADDON-DENIED' }
    });
    ensure(addonWriteDenied.code === 'ADDON_INACTIVE', 'Suspended addon writes must report ADDON_INACTIVE.');
    await erpGet(owner, 'products', created.mainBranchId, 200, 'suspending branches addon preserves base product access in the main branch');
    const addonReactivated = await expect(admin, 'PUT', ADDONS, 200, 'reactivate only the explicitly contracted new branches addon', {
      body: { businessId: created.businessId, moduleKey: 'branches', status: 'active', contractConfirmed: true }
    });
    ensure(addonReactivated.addon?.business_id === created.businessId && addonReactivated.addon.status === 'active' && addonReactivated.addon.enabled === true,
      'Addon reactivation must restore the same scoped contract.');
    const preservedBranches = await erpGet(owner, 'branches', undefined, 200, 'reactivated branches addon returns the existing branch records');
    ensure(preservedBranches.branches?.length === 2 && preservedBranches.branches.some(row => row.id === created.mainBranchId && row.is_main === true) &&
      preservedBranches.branches.some(row => row.id === created.secondaryBranchId && row.name === runId + ' secondary edited'),
    'Addon suspension/reactivation must preserve both existing branches and their edits.');
    evidence.branchesAddonLifecycle = { suspendedReadDenied: true, suspendedWriteDenied: true, mainBranchBaseAccessPreserved: true, reactivationPreservedBranches: true };

    await expect(admin, 'PATCH', '/api/admin/licenses', 200, 'suspend only the new Enterprise license', { body: { id: created.enterpriseLicenseId, status: 'suspended' } });
    const suspended = await erpGet(owner, 'products', created.mainBranchId, 403, 'suspended license blocks the existing owner session');
    ensure(suspended.code === 'LICENSE_INACTIVE', 'Suspension must return LICENSE_INACTIVE.');
    await expect(admin, 'PATCH', '/api/admin/licenses', 200, 'reactivate the new Enterprise license', { body: { id: created.enterpriseLicenseId, status: 'active' } });
    await erpGet(owner, 'products', created.mainBranchId, 200, 'reactivation restores owner ERP access');
    const expiryBefore = (await licenseRead('read expiry before renewal')).license.expires_at;
    await expect(admin, 'PUT', ADDONS, 200, 'manually suspend the new branches addon before renewing its license', {
      body: { businessId: created.businessId, moduleKey: 'branches', status: 'suspended' }
    });
    const renewal = await expect(admin, 'PATCH', '/api/admin/licenses', 200, 'renew new Enterprise license and record its synthetic payment', {
      body: { id: created.enterpriseLicenseId, action: 'renew', durationType: 'custom_days', durationDays: 60, amount: 1000 }
    });
    ensure(renewal.paymentRecorded === true && renewal.license?.id === created.enterpriseLicenseId && Date.parse(renewal.license.expires_at) > Date.parse(expiryBefore),
      'Renewal must extend expiry and record exactly its requested payment.');
    const afterRenewal = await expect(owner, 'GET', '/api/auth/me', 200, 'owner retains synchronized modules after renewal');
    ensure(afterRenewal.user?.license?.valid === true && sameSet(afterRenewal.user.businessConfig?.configuredModules, expectedConfigured), 'Renewal must preserve synchronized modules.');
    const addonAfterRenewal = (await addonsRead('license renewal preserves manually suspended addon status')).addons?.find(row => row.module_key === 'branches');
    ensure(addonAfterRenewal?.status === 'suspended' && addonAfterRenewal.contracted === true && addonAfterRenewal.enabled === false,
      'Renewing a license must not reactivate an addon suspended by the administrator.');
    const stillSuspended = await erpGet(owner, 'branches', undefined, 403, 'manually suspended branches remain inaccessible after license renewal');
    ensure(stillSuspended.code === 'ADDON_INACTIVE', 'Addon suspension must remain enforced after renewal.');
    await expect(admin, 'PUT', ADDONS, 200, 'explicitly reactivate the new branches addon after renewing the license', {
      body: { businessId: created.businessId, moduleKey: 'branches', status: 'active', contractConfirmed: true }
    });
    const branchesAfterRenewal = await erpGet(owner, 'branches', undefined, 200, 'explicit addon reactivation restores branch access after renewal');
    ensure(branchesAfterRenewal.branches?.length === 2 && branchesAfterRenewal.branches.some(row => row.id === created.mainBranchId) &&
      branchesAfterRenewal.branches.some(row => row.id === created.secondaryBranchId), 'Renewal and explicit reactivation must preserve both QA branches.');
    evidence.licenseLifecycle = { suspensionBlockedErp: true, reactivationRestoredErp: true, renewalExtendedExpiry: true, syntheticPaymentRecorded: true,
      manualAddonSuspensionPreserved: true, explicitAddonReactivationRestoredAccess: true };

    const staleOwner = client('stale-new-owner'); staleOwner.cookies = new Map(owner.cookies);
    const oldPassword = ownerCredentials.password, replacementPassword = 'Qa!' + crypto.randomBytes(24).toString('base64url');
    await expect(owner, 'POST', '/api/auth/change-password', 200, 'new owner changes only their own password', { body: { currentPassword: oldPassword, newPassword: replacementPassword } });
    await expect(staleOwner, 'GET', '/api/auth/me', 401, 'password change revokes the previous owner session');
    await expect(owner, 'GET', '/api/auth/me', 200, 'password change issues a valid replacement session');
    await expect(owner, 'POST', '/api/auth/logout', 200, 'owner logout before password credential checks');
    await expect(owner, 'POST', '/api/auth/login', 401, 'old owner password is rejected', { body: { email: ownerCredentials.email, password: oldPassword } });
    ownerCredentials.password = replacementPassword;
    await login(owner, ownerCredentials, 'admin', created.ownerId, 'new owner password is accepted');
    evidence.passwordChange = { staleSessionRevoked: true, oldPasswordRejected: true, newPasswordAccepted: true };

    const deactivated = await expect(admin, 'PATCH', '/api/admin/users', 200, 'administrator deactivates only the new employee', { body: { id: created.employeeId, active: false } });
    ensure(deactivated.user?.id === created.employeeId && deactivated.user.active === false, 'Only the new employee must be deactivated.');
    await expect(employee, 'GET', '/api/auth/me', 401, 'deactivated employee session is invalid');
    await expect(employee, 'POST', '/api/auth/login', 401, 'deactivated employee cannot log in', { body: employeeCredentials });
    evidence.userDeactivation = { sessionRevoked: true, loginRejected: true };

    await expect(owner, 'POST', '/api/auth/logout', 200, 'owner logout before business availability checks');
    await expect(admin, 'PATCH', '/api/admin/businesses', 200, 'deactivate only the newly created business', { body: { id: created.businessId, active: false } });
    const inactiveBusiness = await expect(owner, 'POST', '/api/auth/login', 403, 'inactive business rejects owner login', { body: ownerCredentials });
    ensure(inactiveBusiness.code === 'BUSINESS_INACTIVE' && !owner.cookies.has('pa_session'), 'Inactive business must deny login without issuing a session.');
    await expect(admin, 'PATCH', '/api/admin/businesses', 200, 'reactivate only the newly created business', { body: { id: created.businessId, active: true } });
    await login(owner, ownerCredentials, 'admin', created.ownerId, 'reactivated business permits owner login');
    await erpGet(owner, 'products', created.mainBranchId, 200, 'reactivated business retains Enterprise access');
    evidence.businessDeactivation = { loginRejected: true, noSessionIssued: true, reactivationRestoredAccess: true };

    const beforeRace = await expect(owner, 'GET', USERS, 200, 'verify exactly one staff slot remains before the concurrency test');
    ensure(beforeRace.limits?.employeeLimit === 2 && beforeRace.limits.activeEmployees === 1 && beforeRace.limits.remaining === 1 &&
      beforeRace.employees?.some(row => row.id === created.employeeId && row.active === false),
    'Quota race requires the new employee inactive and exactly one available slot.');
    const raceCredentials = credentials('last-slot');
    // Both writes are scoped by guard(), started once, and fully settled before
    // examining the result or ending a session. Never retry either contender.
    const race = await Promise.allSettled([
      expect(owner, 'PATCH', USERS, [200, 409], 'concurrent reactivation competes for the last staff slot', {
        body: { id: created.employeeId, action: 'reactivate', notes: runId + ' isolated quota race' }
      }),
      expect(owner, 'POST', USERS, [201, 409], 'concurrent creation competes for the last staff slot', {
        body: { ...raceCredentials, name: runId + ' last slot', role: 'employee', permissions: employeePermissions }
      })
    ]);
    const rejectedRace = race.find(result => result.status === 'rejected');
    if (rejectedRace) throw rejectedRace.reason;
    const results = race.map(result => result.value);
    ensure(results.filter(result => result.status >= 200 && result.status < 300).length === 1 && results.filter(result => result.status === 409).length === 1,
      'Exactly one contender must obtain the last staff slot and the other must receive 409.');
    const afterRace = await expect(owner, 'GET', USERS, 200, 'read final staff count after concurrent activation and creation');
    ensure(afterRace.limits?.activeEmployees === 2 && afterRace.limits.remaining === 0 && afterRace.employees.filter(row => row.active === true).length === 2,
      'Concurrent writes must never exceed the configured staff quota.');
    const winner = results[0].status === 200 ? 'reactivation' : 'new-account';
    if (winner === 'reactivation') {
      ensure(afterRace.employees.some(row => row.id === created.employeeId && row.active === true), 'Winning reactivation must restore only the new QA employee.');
    } else {
      created.quotaRaceUserId = results[1].data.employee?.id; ownedUser(created.quotaRaceUserId);
      ensure(afterRace.employees.some(row => row.id === created.quotaRaceUserId && row.active === true) &&
        afterRace.employees.some(row => row.id === created.employeeId && row.active === false),
      'Winning creation must leave the other QA employee inactive.');
    }
    record('last staff slot is assigned atomically under concurrent creation and reactivation');
    evidence.quotaConcurrency = { winner, statuses: results.map(result => result.status), activeStaff: 2, remainingSlots: 0 };
  } catch (error) {
    failure = error instanceof QaFailure ? { step: currentStep, label: error.message, ...error.details } : { step: currentStep, label: 'Unexpected test error; response bodies and credentials omitted.', errorType: /^[A-Za-z]{1,40}$/.test(error?.name || '') ? error.name : 'Error' };
  } finally {
    for (const who of clients.filter(value => value.cookies.has('pa_session'))) {
      try { await expect(who, 'POST', '/api/auth/logout', 200, who.role + ' final logout'); }
      catch (_) { if (!failure) failure = { step: who.role + ' final logout', label: 'Session logout failed.' }; }
    }
  }
  const summary = { runId, origin: base.origin, result: failure ? 'failed' : 'passed', passedChecks: passed.length, requestCount: requests.length,
    syntheticRecords: created, evidence, uncertainWrites, lastRequests: requests.slice(-15) };
  if (failure) summary.failure = failure;
  process.stdout.write(JSON.stringify(summary, null, 2) + '\n');
  if (failure) process.exitCode = 1;
  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  ensure(args.length <= 1 && args.every(value => ['--plan', '--validate', '--run'].includes(value)), 'Use one of --plan, --validate or --run.');
  if (!args.length || args[0] === '--plan') { process.stdout.write(JSON.stringify(plan(), null, 2) + '\n'); return; }
  const { fixture, base } = loadFixture();
  validateAdminFixture(fixture, base);
  if (args[0] === '--validate') { process.stdout.write('Private fixture and pinned QA administrator safeguards are valid. No HTTP requests were sent.\n'); return; }
  await run(fixture, base);
}

if (require.main === module) main().catch(error => {
  process.stderr.write((error instanceof QaFailure ? error.message : 'Isolated fixture validation failed; credentials and paths omitted.') + '\n');
  process.exitCode = 1;
});
module.exports = { plan, validateAdminFixture, run };
