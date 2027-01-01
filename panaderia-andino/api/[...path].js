'use strict';
const { neon } = require('@neondatabase/serverless');
const { AsyncLocalStorage } = require('node:async_hooks');
const crypto = require('node:crypto');
const net = require('node:net');
const businessBackup = require('../lib/business-backup');
const catalogOrders = require('../lib/catalog-orders');
const catalogIdentity = require('../lib/catalog-identity');
const catalogMedia = require('../lib/catalog-media');
const catalogMenu = require('../lib/catalog-menu');
const adminInbox = require('../lib/admin-notification-inbox');
const healthReview = require('../lib/health-review');
const fs = require('node:fs');
const nodePath = require('node:path');
const { singleFlightTtl } = require('../lib/single-flight-ttl');
const userAccessLinks = require('../lib/user-access-links');
const businessExpenses = require('../lib/business-expenses');
const orderIncome = require('../lib/order-income');
const employeeInterface = require('../lib/employee-interface');
const { notifyAdminEmail, adminEmailStatus, teamOwnerEvent, teamMemberEvent } = require('../lib/admin-email-alerts');
const qaPreview = require('../lib/qa-preview-guard');
const { invalidUnimplementedPrice } = require('../lib/admin-price-rules');
const requestContext = new AsyncLocalStorage();
const { promisify } = require('node:util');
const scrypt = promisify(crypto.scrypt);
let sqlClient;
function hasDbContext(context) {
  return !!(context && (context.userId || context.businessId || context.loginEmail || context.ipHash || context.bootstrapMode || context.publicCatalogBusinessId || context.isPlatformAdmin));
}
function setRequestContext(values) {
  const context = requestContext.getStore();
  if (context) Object.assign(context, values || {});
}
function db() {
  qaPreview.assertReady();
  const previewRequiresRuntime = process.env.VERCEL_ENV === 'preview';
  const runtimeConnectionString = process.env.DATABASE_URL_RUNTIME;
  if (previewRequiresRuntime && !runtimeConnectionString) {
    throw new Error('DATABASE_URL_RUNTIME is required on Vercel Preview; refusing to fall back to DATABASE_URL.');
  }
  const connectionString = runtimeConnectionString || process.env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL_RUNTIME or DATABASE_URL missing');
  if (!sqlClient) {
    const raw = neon(connectionString);
    const usesRuntimeRole = Boolean(process.env.DATABASE_URL_RUNTIME);
    const contextQuery = context => {
      const ctx = context || {};
      const businessId = String(ctx.businessId || '');
      const userId = String(ctx.userId || '');
      const isPlatformAdmin = ctx.isPlatformAdmin === true ? 'true' : 'false';
      const loginEmail = String(ctx.loginEmail || '');
      const ipHash = String(ctx.ipHash || '');
      const bootstrapMode = ctx.bootstrapMode === true ? 'true' : 'false';
      const publicCatalogBusinessId = String(ctx.publicCatalogBusinessId || '');
      const contextSecret = secret('TENANT_CONTEXT_SECRET');
      if (!/^[a-f0-9]{64}$/i.test(contextSecret)) {
        throw new Error('TENANT_CONTEXT_SECRET must be 32 bytes encoded as 64 hexadecimal characters');
      }
      const contextPayload = [businessId, userId, isPlatformAdmin, loginEmail, ipHash, bootstrapMode, publicCatalogBusinessId].join('|');
      const contextSignature = crypto.createHmac('sha256', Buffer.from(contextSecret, 'hex'))
        .update(contextPayload, 'utf8').digest('hex');
      const setApplicationRole = !usesRuntimeRole || process.env.DATABASE_URL_RUNTIME_SET_ROLE === 'true';
      return setApplicationRole
        ? raw`SELECT
            set_config('role', 'mattsystem_app', true),
            set_config('app.user_id', ${userId}, true),
            set_config('app.business_id', ${businessId}, true),
            set_config('app.is_platform_admin', ${isPlatformAdmin}, true),
            set_config('app.login_email', ${loginEmail}, true),
            set_config('app.ip_hash', ${ipHash}, true),
            set_config('app.bootstrap_mode', ${bootstrapMode}, true),
            set_config('app.public_catalog_business_id', ${publicCatalogBusinessId}, true),
            set_config('app.context_signature', ${contextSignature}, true)`
        : raw`SELECT
            set_config('app.user_id', ${userId}, true),
            set_config('app.business_id', ${businessId}, true),
            set_config('app.is_platform_admin', ${isPlatformAdmin}, true),
            set_config('app.login_email', ${loginEmail}, true),
            set_config('app.ip_hash', ${ipHash}, true),
            set_config('app.bootstrap_mode', ${bootstrapMode}, true),
            set_config('app.public_catalog_business_id', ${publicCatalogBusinessId}, true),
            set_config('app.context_signature', ${contextSignature}, true)`;
    };
    const scoped = (strings, ...values) => {
      // Accept only tagged template queries; all input must be bound as parameters.
      // This guards against accidentally introducing concatenated SQL later.
      if (!Array.isArray(strings) || !Array.isArray(strings.raw) ||
          !Object.isFrozen(strings) || !Object.isFrozen(strings.raw) ||
          strings.length !== values.length + 1) {
        throw new TypeError('Database queries require a tagged SQL template.');
      }
      const query = raw(strings, ...values);
      const execute = () => {
        const context = requestContext.getStore() || {};
        return (!usesRuntimeRole || hasDbContext(context))
          ? raw.transaction([contextQuery(context), query]).then(results => results[1])
          : query;
      };
      return {
        rawQuery: query,
        then: (resolve, reject) => execute().then(resolve, reject),
        catch: reject => execute().catch(reject),
        finally: callback => execute().finally(callback)
      };
    };
    scoped.transaction = queries => {
      const rawQueries = (Array.isArray(queries) ? queries : []).map(query => query && query.rawQuery ? query.rawQuery : query);
      const context = requestContext.getStore() || {};
      if (usesRuntimeRole && !hasDbContext(context)) return raw.transaction(rawQueries);
      return raw.transaction([contextQuery(context), ...rawQueries]).then(results => results.slice(1));
    };
    sqlClient = scoped;
  }
  return sqlClient;
}
async function ensureSchema() {
  // Las tablas de autenticación se crean mediante migraciones versionadas.
  // No ejecutar DDL en cada request serverless: evita latencia y bloqueos innecesarios.
  return db();
}
function send(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(data));
}
function body(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch (_) { return {}; } }
  return {};
}

async function fetchVercelDeploymentHealth() {
  if(qaPreview.managed(process.env))return {status:'not_connected',configured:false,reason:'isolated_preview',latest:null};
  const token=String(process.env.VERCEL_API_TOKEN||'').trim();
  const projectId=String(process.env.VERCEL_PROJECT_ID||process.env.VERCEL_PROJECT_NAME||'').trim();
  const teamId=String(process.env.VERCEL_TEAM_ID||'').trim();
  if(!token||!projectId)return {status:'not_connected',configured:false,reason:'missing_credentials',latest:null};
  try{
    const endpoint=new URL('https://api.vercel.com/v6/deployments');
    endpoint.searchParams.set('projectId',projectId);
    endpoint.searchParams.set('limit','20');
    const production=process.env.VERCEL_ENV==='production';
    if(production)endpoint.searchParams.set('target','production');
    if(teamId)endpoint.searchParams.set('teamId',teamId);
    const response=await fetch(endpoint.toString(),{
      method:'GET',
      headers:{Authorization:'Bearer '+token,Accept:'application/json'},
      signal:AbortSignal.timeout(5000)
    });
    if(!response.ok)return {status:'unknown',configured:true,httpStatus:response.status,reason:'provider_request_failed',latest:null};
    const payload=await response.json();
    const candidates=(Array.isArray(payload.deployments)?payload.deployments:[]).filter(item=>production?item.target==='production':item.target!=='production');
    const runningId=String(process.env.VERCEL_DEPLOYMENT_ID||'');
    const deployment=(runningId&&candidates.find(item=>String(item.uid||item.id||'')===runningId))||candidates[0]||null;
    if(!deployment)return {status:'unknown',configured:true,reason:'no_deployments',latest:null};
    const readyState=String(deployment.readyState||deployment.state||'UNKNOWN').toUpperCase();
    const status=readyState==='READY'?'operational':readyState==='ERROR'?'critical':readyState==='BUILDING'||readyState==='QUEUED'?'warning':readyState==='CANCELED'?'warning':'unknown';
    return {
      status,configured:true,reason:null,
      latest:{
        id:String(deployment.uid||deployment.id||''),
        url:deployment.url?'https://'+String(deployment.url).replace('https://','').replace('http://',''):null,
        readyState,
        createdAt:deployment.createdAt?new Date(deployment.createdAt).toISOString():null,
        target:deployment.target||null,
        branch:deployment.meta?.githubCommitRef||deployment.meta?.gitCommitRef||null,
        commit:deployment.meta?.githubCommitSha||deployment.meta?.gitCommitSha||null
      }
    };
  }catch(error){
    return {status:'unknown',configured:true,reason:error.name==='TimeoutError'?'timeout':'provider_unavailable',latest:null};
  }
}

// Only provider deployment metadata is cached; authentication, permissions,
// business data and current deployment history remain uncached.
const getVercelDeploymentHealth = singleFlightTtl(fetchVercelDeploymentHealth, {
  ttlMs: 15000, cacheable: value => value?.status === 'operational'
});

/* Real deployment history is independent of the commercial HTML package registry.
 * Never infer that the latest READY build is the one serving the production domain. */
async function getVersionDeployments() {
  const domain='mattsystem.bbroot.com';
  const token=qaPreview.managed(process.env)?'':String(process.env.VERCEL_API_TOKEN||'').trim();
  const projectId=String(process.env.VERCEL_PROJECT_ID||process.env.VERCEL_PROJECT_NAME||'').trim();
  const teamId=String(process.env.VERCEL_TEAM_ID||'').trim();
  const running={
    environment:process.env.VERCEL_ENV||process.env.NODE_ENV||'unknown',
    id:process.env.VERCEL_DEPLOYMENT_ID||null,
    commit:process.env.VERCEL_GIT_COMMIT_SHA||null,
    branch:process.env.VERCEL_GIT_COMMIT_REF||null
  };
  const result={domain,running,configured:!!(token&&projectId),active:null,history:[],activeVerified:false,historyAvailable:false};
  if(!result.configured)return {...result,reason:'missing_credentials'};
  const clean=d=>{
    if(!d||d.target!=='production')return null;
    const id=String(d.uid||d.id||'');
    if(!id)return null;
    const timestamp=d.createdAt||d.created;
    const createdAt=timestamp&&Number.isFinite(new Date(timestamp).getTime())?new Date(timestamp).toISOString():null;
    return {id,readyState:String(d.readyState||d.state||'UNKNOWN').toUpperCase(),createdAt,isRollbackCandidate:d.isRollbackCandidate===true,
      commit:d.meta?.githubCommitSha||d.meta?.gitCommitSha||null,
      branch:d.meta?.githubCommitRef||d.meta?.gitCommitRef||null,
      message:d.meta?.githubCommitMessage||d.meta?.gitCommitMessage||null};
  };
  const request=async endpoint=>{
    try{
      if(teamId)endpoint.searchParams.set('teamId',teamId);
      const response=await fetch(endpoint.toString(),{method:'GET',headers:{Authorization:'Bearer '+token,Accept:'application/json'},cache:'no-store',signal:AbortSignal.timeout(5000)});
      return response.ok?await response.json():null;
    }catch(_){return null;}
  };
  const aliasEndpoint=new URL('https://api.vercel.com/v13/deployments/'+encodeURIComponent(domain));
  const listEndpoint=new URL('https://api.vercel.com/v6/deployments');
  listEndpoint.searchParams.set('projectId',projectId);
  listEndpoint.searchParams.set('target','production');
  listEndpoint.searchParams.set('limit','20');
  const [alias,history]=await Promise.all([request(aliasEndpoint),request(listEndpoint)]);
  if(Array.isArray(history?.deployments)){
    result.history=history.deployments.map(clean).filter(Boolean);
    result.historyAvailable=true;
  }
  const active=clean(alias);
  const sameProject=alias&&(
    String(alias.projectId||alias.project?.id||'')===projectId||
    String(alias.name||alias.project?.name||'')===projectId
  );
  if(active&&sameProject&&active.readyState==='READY'){
    result.active=active;
    result.activeVerified=true;
    if(!result.history.some(d=>d.id===active.id))result.history.unshift(active);
  }
  return result;
}

function licenseGuaraniAmount(value){
   if(typeof value!=='string'&&typeof value!=='number')return NaN;
   const raw=String(value).trim();
   if(!/^(?:\d+|[1-9]\d{0,2}(?:\.\d{3})+)$/.test(raw))return NaN;
   const amount=Number(raw.replace(/\./g,''));
   return Number.isSafeInteger(amount)&&amount<=999999999999?amount:NaN;
 }
function parseMoney(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  let raw = String(value ?? '').trim().replace(/[^0-9,.-]/g, '');
  if (!raw || !/[0-9]/.test(raw)) return NaN;
  const comma = raw.lastIndexOf(',');
  const dot = raw.lastIndexOf('.');
  if (comma >= 0 && dot >= 0) {
    raw = comma > dot ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
  } else if (comma >= 0) {
    if ((raw.match(/,/g) || []).length > 1) return NaN;
    raw = raw.replace(',', '.');
  } else if (dot >= 0) {
    const parts = raw.split('.');
    if (parts.length > 2 || parts.slice(1).every(part => part.length === 3)) raw = parts.join('');
  }
  const amount = Number(raw);
  return Number.isFinite(amount) && amount <= 999999999999.99 ? amount : NaN;
}
function isNewerVersion(candidate, current) {
  const parse = value => String(value || '').split(/[+-]/)[0].split('.').slice(0,3).map(part => Number(part));
  const next=parse(candidate),previous=parse(current);
  for(let i=0;i<3;i++){if((next[i]||0)!==(previous[i]||0))return (next[i]||0)>(previous[i]||0);}
  return false;
}
function validISODate(value) {
  const dateText = String(value || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return false;
  const date = new Date(dateText + 'T00:00:00Z');
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === dateText;
}
function requestIp(req) {
  // Vercel establece x-real-ip en el borde. No confiar en x-forwarded-for
  // enviado por el cliente para decisiones de seguridad o límites por IP.
  const address = String(req.headers['x-real-ip'] || '').trim();
  return net.isIP(address) ? address : null;
}
function sameOrigin(req) {
  const method = String(req.method || 'GET').toUpperCase();
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  // Sibling subdomains are not trusted as same-origin applications.
  if (fetchSite === 'cross-site' || fetchSite === 'same-site') return false;
  const origin = req.headers.origin;
  // Browser mutations must carry a verifiable Origin. Safe reads may omit it
  // for health checks and non-browser clients.
  if (!origin) return safeMethods.has(method);
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0].trim().toLowerCase();
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      parsed.origin === origin && parsed.host.toLowerCase() === host;
  } catch (_) {
    return false;
  }
}
function cookie(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === 'pa_session') {
      try {
        const token=decodeURIComponent(part.slice(i + 1).trim());
        return /^[A-Za-z0-9_-]{1,400}\.[A-Za-z0-9_-]{43}$/.test(token) ? token : '';
      } catch (_) { return ''; }
    }
  }
  return '';
}
function deviceTokenCookie(req) {
  for (const part of String(req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > -1 && part.slice(0, i).trim() === 'pa_device') {
      try { return decodeURIComponent(part.slice(i + 1).trim()); } catch (_) { return ''; }
    }
  }
  return '';
}
function deviceTokenCookieHeader(token) {
  return 'pa_device=' + encodeURIComponent(token) + '; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000';
}
function secret(key) {
  const value = process.env[key];
  if (!value || value.length < 32) throw new Error('Security configuration missing');
  return value;
}
function safeEqual(a, b) {
  const aa = Buffer.from(String(a || '')); const bb = Buffer.from(String(b || ''));
  return aa.length === bb.length && crypto.timingSafeEqual(aa, bb);
}
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const result = await scrypt(password, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  return `scrypt$32768$${salt.toString('hex')}$${Buffer.from(result).toString('hex')}`;
}
async function verifyPassword(password, stored) {
  const p = String(stored || '').split('$');
  if (p.length !== 4 || p[0] !== 'scrypt' || p[1] !== '32768') return false;
  try {
    const expected = Buffer.from(p[3], 'hex');
    const actual = Buffer.from(await scrypt(password, Buffer.from(p[2], 'hex'), 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }));
    return expected.length === 64 && crypto.timingSafeEqual(actual, expected);
  } catch (_) { return false; }
}
// An absent/disabled account still incurs the same scrypt cost as an existing one.
// This constant is synthetic and is never a valid account credential.
const LOGIN_DUMMY_HASH='scrypt$32768$'+'0'.repeat(32)+'$'+'0'.repeat(128);
async function verifyLoginPassword(password, stored, eligible) {
  const usable=eligible===true && typeof stored==='string' && /^scrypt\$32768\$[a-f0-9]{32}\$[a-f0-9]{128}$/i.test(stored);
  const matches=await verifyPassword(password,usable?stored:LOGIN_DUMMY_HASH);
  return usable && matches;
}
function sessionCookie(id, sessionVersion = 0, privileged = false) {
  // New platform-administrator sessions expire after 12h. Client sessions retain 30 days.
  const lifetimeMs = (privileged ? 12 * 60 * 60 : 30 * 24 * 60 * 60) * 1000;
  const payload = Buffer.from(JSON.stringify({ sub: id, sv: sessionVersion || 0, exp: Date.now() + lifetimeMs, jti: crypto.randomBytes(16).toString('base64url') })).toString('base64url');
  const sig = crypto.createHmac('sha256', secret('SESSION_SECRET')).update(payload).digest('base64url');
  return `pa_session=${encodeURIComponent(payload + '.' + sig)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${lifetimeMs / 1000}`;
}
const clearCookie = 'pa_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
function personalSessionLabel(req){
 const ua=String(req.headers['user-agent']||'').slice(0,512);
 const os=/Android/i.test(ua)?'Android':/iPhone|iPad|iPod/i.test(ua)?'iOS / iPadOS':/Windows/i.test(ua)?'Windows':/Macintosh|Mac OS/i.test(ua)?'macOS':/Linux/i.test(ua)?'Linux':'Dispositivo';
 const browser=/Edg/i.test(ua)?'Edge':/OPR|Opera/i.test(ua)?'Opera':/Firefox|FxiOS/i.test(ua)?'Firefox':/Chrome|CriOS/i.test(ua)?'Chrome':/Safari/i.test(ua)?'Safari':'Navegador';
 return os+' · '+browser;
}
const personalSessionHash=token=>crypto.createHash('sha256').update(token).digest('hex');
async function registerIssuedSession(req,user,issuedCookie){
 const token=decodeURIComponent(issuedCookie.split(';')[0].slice('pa_session='.length));
 const claims=JSON.parse(Buffer.from(token.split('.')[0],'base64url').toString('utf8'));
 const rows=await db()`SELECT public.app_personal_session_touch(${user.id}::uuid,${personalSessionHash(token)},${Number(user.session_version||0)}::integer,to_timestamp(${claims.exp}::double precision/1000.0),${personalSessionLabel(req)}) AS allowed`;
 if(rows[0]?.allowed!==true)throw new Error('No se pudo registrar la sesión personal.');
}
async function currentUser(req, phases, includeMaintenance = false) {
  const token = cookie(req); if (!token) return null;
  const [payload, sig, extra] = token.split('.'); if (!payload || !sig || extra) return null;
  const expected = crypto.createHmac('sha256', secret('SESSION_SECRET')).update(payload).digest('base64url');
  if (!safeEqual(sig, expected)) return null;
  let data; try { data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')); } catch (_) { return null; }
  if (!data.sub || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(data.sub)) || !Number.isFinite(data.exp) || data.exp < Date.now()) return null;
  const version=Number(data.sv||0);
  if(!Number.isInteger(version)||version<0||version>2147483647||data.exp>Date.now()+30*24*60*60*1000+120000)return null;
  setRequestContext({ userId: String(data.sub) });
  const licenseSystem = String(process.env.LICENSE_SYSTEM_NAME || 'Mattsystem').trim() || 'Mattsystem';
  // Verify the license and its device quota in the same signed-context query.
  // All checks remain request-scoped; never cache device or license authorization.
  const deviceToken = deviceTokenCookie(req);
  const deviceHash = deviceToken && /^[A-Za-z0-9_-]{40,100}$/.test(deviceToken)
    ? crypto.createHash('sha256').update(deviceToken).digest('hex') : null;
  const sessionStarted = Date.now();
  const sql = db();
  const userQuery = sql`SELECT u.id, u.name, u.email, u.role, u.active, u.business_id, u.is_platform_admin, u.session_version, u.permissions, u.password_setup_pending,
      lic.license_code, lic.system_name AS license_system_name, lic.status AS license_status, lic.plan AS license_plan,
      lic.expires_at AS license_expires_at, lic.is_valid AS license_is_valid, lic.device_limit, lic.modules AS license_modules, lic.is_trial AS license_is_trial,
      bc.industry_key AS business_industry, bc.config_mode AS business_config_mode, bc.modules AS business_modules,
      CASE WHEN u.is_platform_admin IS NOT TRUE AND lic.is_valid IS TRUE AND lic.device_limit > 0 THEN
        EXISTS(SELECT 1 FROM (
          SELECT dr.device_hash,ROW_NUMBER() OVER(ORDER BY dr.last_seen_at DESC,dr.first_seen_at ASC,dr.id ASC) AS device_rank
          FROM app_device_registrations dr WHERE dr.business_id=u.business_id AND dr.revoked_at IS NULL
        ) active_devices WHERE device_hash=${deviceHash} AND device_rank<=lic.device_limit)
      ELSE TRUE END AS device_allowed
    FROM app_users u LEFT JOIN businesses b ON b.id=u.business_id
    LEFT JOIN app_business_config bc ON bc.business_id=u.business_id
    LEFT JOIN LATERAL (
      SELECT l.license_code, l.system_name, l.status, l.expires_at, l.modules, l.device_limit, l.plan, l.is_trial,
        (l.status='active' AND (l.expires_at IS NULL OR l.expires_at >= CURRENT_DATE)) AS is_valid
      FROM app_licenses l
      WHERE l.business_id=u.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${licenseSystem}))
      ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at >= CURRENT_DATE)) DESC, l.created_at DESC
      LIMIT 1
    ) lic ON TRUE
    WHERE u.id = ${data.sub} AND (u.is_platform_admin=TRUE OR b.active=TRUE)
      AND public.app_personal_session_touch(u.id,${personalSessionHash(token)},${version}::integer,to_timestamp(${data.exp}::double precision/1000.0),${personalSessionLabel(req)}) LIMIT 1`;
  // The maintenance flag is publicly readable under RLS. Batch both reads
  // using the original signed user scope; no cross-request authorization cache.
  const [rows, maintenanceRows] = includeMaintenance
    ? await sql.transaction([userQuery, sql`SELECT enabled,reason,message,starts_at,ends_at,
      (enabled AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW())) AS active
      FROM app_platform_maintenance WHERE id=1 LIMIT 1`])
    : [await userQuery, []];
  if(phases)phases.session=Date.now()-sessionStarted;
  const user = rows[0];
  if (!user || !user.active || user.password_setup_pending === true || Number(user.session_version || 0) !== Number(data.sv || 0)) return null;
  // Revalidar el dispositivo en cada petición: revocar un equipo invalida también
  // sus sesiones ya abiertas y los límites nuevos obligan a reautenticar sesiones antiguas.
  if (user.is_platform_admin !== true && user.license_is_valid === true &&
      Number.isInteger(Number(user.device_limit)) && Number(user.device_limit) > 0) {
    if (!deviceHash || user.device_allowed !== true) return null;
  }
  if (includeMaintenance) Object.defineProperty(user, 'requestMaintenance', {value:maintenanceRows[0] || null});
  setRequestContext({ userId: String(user.id), businessId: user.business_id || '', isPlatformAdmin: user.is_platform_admin === true });
  return user;
}
async function authenticated(req, res, adminOnly = false, allowInactiveLicense = false) {
  if (!sameOrigin(req)) { send(res, 403, { error: 'Solicitud no permitida.' }); return null; }
  await ensureSchema();
  // The preview guard already validated this very request. Restore its
  // verified identity only here, never on a public catalog handler.
  const user = requestContext.getStore()?.qaVerifiedUser || await currentUser(req, undefined, true);
  if (!user) { send(res, 401, { error: 'Iniciá sesión para continuar.' }); return null; }
  setRequestContext({userId:String(user.id),businessId:user.business_id||'',isPlatformAdmin:user.is_platform_admin===true});
  const maintenance = user.requestMaintenance;
  if (user.is_platform_admin !== true && maintenance?.active === true) {
    send(res,503,{code:'PLATFORM_MAINTENANCE',error:maintenance.message||'MATTSYSTEM está temporalmente en mantenimiento.',maintenance:{reason:maintenance.reason,startsAt:maintenance.starts_at,endsAt:maintenance.ends_at}});
    return null;
  }
  if (!allowInactiveLicense && user.is_platform_admin !== true && user.license_is_valid !== true) {
    const status = !user.license_status ? 'missing' : (user.license_status === 'active' ? 'expired' : user.license_status);
    const messages = {
      missing: 'Este negocio todavía no tiene una licencia para Mattsystem. Contactá al administrador para activar el servicio.',
      pending: 'La licencia de este negocio está pendiente de activación.',
      suspended: 'La licencia de este negocio está suspendida. Contactá al administrador.',
      cancelled: 'La licencia de este negocio fue cancelada. Contactá al administrador.',
      expired: 'La licencia de este negocio venció. Renovala para recuperar el acceso.'
    };
    send(res, 403, {
      code: 'LICENSE_INACTIVE',
      error: messages[status] || 'La licencia de este negocio no está habilitada.',
      license: { status, code: user.license_code || null, systemName: user.license_system_name || 'Mattsystem', expiresAt: user.license_expires_at || null }
    });
    return null;
  }
  if (adminOnly && user.is_platform_admin !== true) { send(res, 403, { error: 'Solo el administrador puede acceder a estos datos.' }); return null; }
  return user;
}
// Limit Web Push to HTTPS endpoints of known browser push services.
function isBrowserPushEndpoint(value){
  try{
    const u=new URL(value);
    return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&
      ['fcm.googleapis.com','android.googleapis.com','push.services.mozilla.com','push.apple.com','notify.windows.com','wns.windows.com','push.microsoft.com'].some(domain=>u.hostname===domain||u.hostname.endsWith('.'+domain));
  }catch(_){return false;}
}
async function sendWebPush(sql, userIds, title, message, tag, options={}) {
  if(process.env.MS_QA_ISOLATED==='1'||qaPreview.managed(process.env))return {sent:0,failed:0};
  const publicKey=process.env.VAPID_PUBLIC_KEY||'',privateKey=process.env.VAPID_PRIVATE_KEY||'';
  if(!publicKey||!privateKey||!Array.isArray(userIds)||!userIds.length)return {sent:0,failed:0};
  let webpush;
  try { webpush=require('web-push'); webpush.setVapidDetails(process.env.VAPID_SUBJECT||'mailto:soporte@mattsystem.app',publicKey,privateKey); }
  catch(error){ console.error('Web Push no configurado:',error.message); return {sent:0,failed:0}; }
  const subscriptions=await sql`SELECT s.id,s.user_id,s.subscription FROM app_push_subscriptions s JOIN app_users u ON u.id=s.user_id AND u.active=TRUE WHERE s.user_id=ANY(${userIds}::uuid[]) AND (${options.endpoint||null}::text IS NULL OR s.endpoint=${options.endpoint||null})`;
  // Parallelize a small batch, reuse the payload, and group database writes.
  const technical=options.admin===true&&options.technical===true;
  const payload=JSON.stringify({title:technical?'MATTSYSTEM · Informe diario':options.admin?'MATTSYSTEM · Administración':String(title||'MATTSYSTEM'),body:technical?'Resumen técnico disponible. Abrí el Centro técnico para consultar los resultados y generar el PDF.':options.admin?'Tenés un nuevo aviso. Abrí MATTSYSTEM para consultar el detalle.':String(message||'Tenés una nueva notificación.'),tag:String(tag||'mattsystem-alert'),url:technical?'/app.bundle.html?msNotice=1#admin-tecnico':options.admin?'/app.bundle.html?msNotice=1#admin-notificaciones':'/app.bundle.html#notificaciones'});
  const delivered=[],expired=[];let failed=0;
  for(let offset=0;offset<subscriptions.length;offset+=5){
    await Promise.all(subscriptions.slice(offset,offset+5).map(async item=>{
      try{
        if(!isBrowserPushEndpoint(item.subscription?.endpoint)){failed++;return;}
        await webpush.sendNotification(item.subscription,payload,{TTL:86400,urgency:'high',timeout:4000});
        delivered.push(item.id);
      }catch(error){
        failed++;
        if(error.statusCode===404||error.statusCode===410)expired.push(item.id);
        else console.warn('Web Push delivery failed',Number(error.statusCode)||'unavailable');
      }
    }));
  }
  // A provider acceptance stays an acceptance even if the last-seen write fails.
  try{
    if(delivered.length)await sql`UPDATE app_push_subscriptions SET last_success_at=NOW(),updated_at=NOW() WHERE id=ANY(${delivered}::uuid[])`;
    if(expired.length)await sql`DELETE FROM app_push_subscriptions WHERE id=ANY(${expired}::uuid[])`;
  }catch(error){console.warn('Push subscription maintenance unavailable',String(error?.code||'unavailable').slice(0,30));}
  const sent=delivered.length;
  return {sent,failed};
}
// Internal, server-selected notification only. Never grant the caller's request
// an elevated context; use a separate AsyncLocalStorage scope for this operation.
async function notifyPlatformAdmins(businessId,type,title,message,dedupeMinutes=0){
  return requestContext.run({isPlatformAdmin:true},async()=>{
    const sql=db();
    const rows=await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
      SELECT ${businessId},u.id,${type},${title},${message} FROM app_users u
      WHERE u.is_platform_admin=TRUE AND u.active=TRUE AND NOT EXISTS(
        SELECT 1 FROM app_notifications n WHERE n.user_id=u.id AND n.business_id IS NOT DISTINCT FROM ${businessId}::uuid
        AND n.type=${type} AND n.title=${title} AND n.message=${message}
        AND n.created_at>NOW()-make_interval(mins=>${dedupeMinutes}::int))
      RETURNING id,user_id`;
    if(rows.length){
      try{await sendWebPush(sql,rows.map(row=>row.user_id),title,message,'mattsystem-admin-'+String(rows[0].id),{admin:true});}
      catch(error){console.warn('Admin notification push unavailable',String(error?.code||'push_failed').slice(0,30));}
    }
    return rows.length;
  });
}
const validEmail = value => typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validPassword = value => typeof value === 'string' && value.length >= 12 && value.length <= 200;
// Read only during login/session refresh; catalog mutations are independently guarded in SQL.
async function attachCatalogPermission(user){
  if(!user||user.is_platform_admin===true||!user.business_id)return;
  user.catalog_enabled=false;
  try{
    const rows=await db()`SELECT public.app_catalog_permission_current(${user.business_id}::uuid) AS enabled`;
    user.catalog_enabled=rows[0]?.enabled===true;
  }catch(error){
    if(error.code!=='42883')throw error; // Older schema: hide only the catalog.
  }
}
const publicUser = u => ({
  id:u.id, name:u.name, email:u.email, role:u.role, active:u.active,
  businessId:u.business_id || null, businessName:u.business_name || null,
  permissions:u.permissions && typeof u.permissions==='object' ? u.permissions : {},
  isPlatformAdmin:u.is_platform_admin === true,
  passwordSetupPending:u.password_setup_pending === true,
  accessLinkExpiresAt:u.access_link_expires_at || null,
  businessConfig:u.is_platform_admin === true || (!u.business_industry && !(u.license_is_valid === true && Array.isArray(u.license_modules))) ? null : {
    catalogEnabled:u.catalog_enabled===true,
    industry:u.business_industry || 'general',
    mode:u.business_config_mode || 'legacy',
    configuredModules:Array.isArray(u.business_modules)?u.business_modules:[],
    licensedModules:Array.isArray(u.license_modules)
      ? (u.license_is_valid === true ? u.license_modules : [])
      : null,
    modules:Array.isArray(u.license_modules)
      ? (u.license_is_valid === true ? u.license_modules : [])
      : (Array.isArray(u.business_modules) ? u.business_modules.filter(key=>key==='dashboard') : null)
  },
  license:u.is_platform_admin === true ? null : {
    code:u.license_code || null,
    plan:u.license_is_valid === true && ['basic','professional','enterprise'].includes(u.license_plan) ? u.license_plan : null,
    systemName:u.license_system_name || 'Mattsystem',
    status:!u.license_status ? 'missing' : (u.license_status === 'active' && u.license_is_valid !== true ? 'expired' : u.license_status),
    valid:u.license_is_valid === true,
    isTrial:u.license_is_trial === true,
    expiresAt:u.license_expires_at || null,
    modules:Array.isArray(u.license_modules) && u.license_is_valid === true ? u.license_modules : (Array.isArray(u.license_modules) ? [] : null)
  },
  createdAt:u.created_at || u.createdAt
});

module.exports = async function handler(req, res) {
  return requestContext.run({}, async () => {
  if(!qaPreview.ready())return send(res,503,{ok:false,error:'La vista previa de pruebas todavía no está configurada.',code:'QA_PREVIEW_NOT_READY'});
  const requestMethod = String(req.method || 'GET').toUpperCase();
  if (!['GET','HEAD','OPTIONS'].includes(requestMethod) && !sameOrigin(req)) {
    return send(res,403,{error:'Solicitud no permitida. El origen no coincide con MATTSYSTEM.'});
  }
  const routeParam = req.query && req.query.path;
  const routeSegments = Array.isArray(routeParam) ? routeParam : (routeParam ? [routeParam] : []);
  let path = routeSegments.length
    ? '/api/' + routeSegments.map(segment => String(segment).replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/')
    : new URL(req.url, `https://${req.headers.host || 'localhost'}`).pathname;
  const namedCatalog=new URL(req.url,'https://localhost').pathname.match(/^\/catalogo\/([a-z0-9-]+)(\/logo)?\/?$/);
  if(namedCatalog)path=namedCatalog[2]?'/api/catalog/logo':'/api/catalog/page';
  // Authenticate internal cron before touching the database or public IP rate limiter.
  let backupCronAuthorized=false;
  if(path==='/api/internal/backup'){
    if(qaPreview.managed(process.env))return send(res,403,{error:'Las tareas automáticas están desactivadas en esta vista previa.'});
    if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
    const expected=process.env.CRON_SECRET||'';
    const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'').trim();
    if(!expected||!safeEqual(supplied,expected))return send(res,401,{error:'No autorizado.'});
    backupCronAuthorized=true;
  }
  const qaNeedsSession=qaPreview.requiresSession(process.env,path,requestMethod);
  // Fail closed before touching the database when an isolated preview receives
  // an anonymous catalog, receipt, or other non-login request.
  if(qaNeedsSession&&!cookie(req))return send(res,401,{error:'Iniciá sesión en MATTSYSTEM Pruebas para continuar.',code:'QA_SIGN_IN_REQUIRED'});
  try {
    if (path === '/api/auth/logout' && requestMethod === 'POST') {
      if (!sameOrigin(req)) return send(res, 403, { error: 'Solicitud no permitida.' });
      // Always clear the local cookie, even if Neon cannot confirm server-side logout.
      let serverRevoked=false;
      try{
        const user=await currentUser(req);
        if(user){const rows=await db()`SELECT public.app_personal_session_end(${personalSessionHash(cookie(req))},${Number(user.session_version||0)}::integer) AS revoked`;serverRevoked=rows[0]?.revoked===true;}
      }catch(_){/* local logout must still work during a database outage */}
      return send(res, 200, { ok: true, authenticated: false, serverRevoked }, {
        'Set-Cookie': [clearCookie, 'pa_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Expires=Thu, 01 Jan 1970 00:00:00 GMT'],
        'Clear-Site-Data': '"cache"',
        'Pragma': 'no-cache'
      });
    }
    // Límite global de API por IP (300 solicitudes cada 5 minutos).
    // La IP se HMAC-hashea antes de persistirla; nunca se guarda en texto plano.
    if (requestMethod !== 'OPTIONS' && !backupCronAuthorized) {
      const clientIp = requestIp(req);
      if (clientIp) {
        const ipHash = crypto.createHmac('sha256', secret('SESSION_SECRET')).update(clientIp).digest('hex');
        setRequestContext({ ipHash });
        const rateSql = await ensureSchema();
        const rate = await rateSql`
          INSERT INTO app_api_rate_limits(ip_hash,window_started,request_count,updated_at)
          VALUES(${ipHash},NOW(),1,NOW())
          ON CONFLICT(ip_hash) DO UPDATE SET
            request_count=CASE
              WHEN app_api_rate_limits.window_started <= NOW()-INTERVAL '5 minutes' THEN 1
              ELSE app_api_rate_limits.request_count+1
            END,
            window_started=CASE
              WHEN app_api_rate_limits.window_started <= NOW()-INTERVAL '5 minutes' THEN NOW()
              ELSE app_api_rate_limits.window_started
            END,
            updated_at=NOW()
          RETURNING request_count,
            GREATEST(1,CEIL(EXTRACT(EPOCH FROM (window_started+INTERVAL '5 minutes'-NOW()))))::integer AS retry_after
        `;
        if (Number(rate[0]?.request_count || 0) > 300) {
          return send(res,429,{error:'Se alcanzó el límite de solicitudes. Esperá unos minutos y volvé a intentar.'},{'Retry-After':String(rate[0]?.retry_after || 300)});
        }
      }
    }


    if(qaNeedsSession){
      // Validate active QA session and device. Use a separate request scope so
      // public catalog routes cannot inherit an elevated platform-admin context.
      const qaUser=await requestContext.run({ipHash:requestContext.getStore()?.ipHash||''},()=>currentUser(req,undefined,true));
      if(!qaUser)return send(res,401,{error:'Iniciá sesión en MATTSYSTEM Pruebas para continuar.',code:'QA_SIGN_IN_REQUIRED'});
      // Keep the verified object request-local without granting its privileges
      // to catalog routes or other public handlers.
      setRequestContext({qaVerifiedUser:qaUser});
    }

    if(path==='/api/manuals/client'||path==='/api/manuals/administrator'){
      if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
      const kind=path.endsWith('/administrator')?'administrator':'client';
      const user=await authenticated(req,res,kind==='administrator',true);if(!user)return;
      return require('../lib/manual-v1').serveManual(kind,req,res,send,process.env.MS_MANUAL_V1_KEY);
    }

    if(path==='/api/admin/operations'){
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const admin=await authenticated(req,res,true);if(!admin)return;
      const input=body(req);
      if(!input||typeof input!=='object'||Array.isArray(input)||Buffer.byteLength(JSON.stringify(input),'utf8')>23000)return send(res,400,{error:'Datos inválidos.'});
      const command=String(input.command||'');
      if(!['directory','team','scope_save','task_create','task_status','billing','business','contracts','contract_link','support','support_assign','template_create','template_delete','security','health'].includes(command))return send(res,400,{error:'Operación no disponible.'});
      const sql=db(),{command:ignored,currentPassword,...payload}=input;
      if(['scope_save','contract_link'].includes(command)){
        if(typeof currentPassword!=='string'||!currentPassword||currentPassword.length>200)return send(res,400,{error:'Confirmá tu contraseña actual.'});
        const credentials=await sql`SELECT password_hash FROM app_users WHERE id=${admin.id} AND active=TRUE LIMIT 1`;
        if(!credentials.length||!(await verifyPassword(currentPassword,credentials[0].password_hash)))return send(res,403,{error:'La contraseña actual no coincide.'});
      }
      const rows=await sql`SELECT public.app_admin_ops(${command},${JSON.stringify(payload)}::jsonb) AS result`;
      const result=rows[0]?.result;
      if(!result||typeof result!=='object')return send(res,503,{error:'Administración no disponible.'});
      if(result.error){const status={forbidden:403,not_found:404,conflict:409,invalid_input:400,unsupported:400}[result.error]||400;return send(res,status,{code:result.error,error:{forbidden:'Operación reservada al administrador principal.',not_found:'Registro no encontrado.',conflict:'El registro cambió. Actualizá la información.',invalid_input:'Revisá los datos ingresados.',unsupported:'Operación no disponible.'}[result.error]||'No se pudo completar la operación.'});}
      return send(res,200,result);
    }

    // Team identities use a distinct opaque cookie; they never receive pa_session
    // and never become app_users or platform administrators.
    if(path==='/api/admin/technical-history'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const input=requestMethod==='GET'?{}:body(req),command=requestMethod==='GET'?'list':'save';
      const observation=require('../lib/technical-history').observation;
      let payload=command==='save'?observation(input):{};
      if(!payload)return send(res,400,{error:'Diagnóstico inválido.'});
      if(command==='save')payload={...payload,environment:['production','preview','development','local'].includes(process.env.VERCEL_ENV)?process.env.VERCEL_ENV:'unknown',commitSha:/^[a-f0-9]{7,64}$/.test(process.env.VERCEL_GIT_COMMIT_SHA||'')?process.env.VERCEL_GIT_COMMIT_SHA:null};
      const rows=await db()`SELECT public.app_technical_history(NULL,${command},${JSON.stringify(payload)}::jsonb) AS result`;
      const result=rows[0]?.result;
      if(!result||result.error)return send(res,result?.error==='rate_limited'?429:result?.error==='forbidden'?403:400,{error:'No se pudo registrar o consultar el historial técnico.',code:result?.error});
      return send(res,200,result);
    }

    if(path==='/api/platform-team/owner'||path==='/api/platform-team/member'){
      if(!sameOrigin(req))return send(res,403,{error:'Solicitud no permitida.'});
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const input=requestMethod==='GET'?{}:body(req);
      if(!input||typeof input!=='object'||Array.isArray(input)||Buffer.byteLength(JSON.stringify(input),'utf8')>14000)return send(res,400,{error:'Datos inválidos.'});
      const cmd=requestMethod==='GET'?'list':String(input.command||'');
      const digest=token=>crypto.createHash('sha256').update(token).digest('hex');
      const tokenValid=token=>typeof token==='string'&&/^[A-Za-z0-9_-]{43}$/.test(token);
      const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
      const cleanPermissions=p=>{
        if(!p||typeof p!=='object'||Array.isArray(p))return null;
        const out={};
        for(const key of Object.keys(p)){
          if(!['businesses','users','licenses','prices','commercial','support','technical','quotes','contracts','finance','notifications','analytics','backups','cloud','health','addons','ai','security','team'].includes(key)||!['none','read','request','direct'].includes(p[key]))return null;
          out[key]=p[key];
        }
        return out;
      };
      const response=(value,headers={})=>{
        if(!value||typeof value!=='object')return send(res,503,{error:'Equipo de trabajo no disponible.'});
        const errors={forbidden:[403,'No tenés permiso para esta operación.'],unauthenticated:[401,'Iniciá sesión en el equipo.'],invalid_credentials:[401,'Correo o contraseña incorrectos.'],rate_limited:[429,'Demasiados intentos. Volvé a intentar más tarde.'],invalid_link:[400,'El enlace venció o ya fue utilizado.'],invalid_input:[400,'Revisá los datos ingresados.'],email_in_use:[409,'Este correo ya está registrado.'],not_found:[404,'No se encontró el registro.'],conflict:[409,'El registro ya cambió. Actualizá la lista.'],expired:[409,'La solicitud venció.'],revoked:[409,'El acceso o permiso fue revocado.'],too_many_pending:[409,'Hay demasiadas solicitudes pendientes.'],unsupported:[400,'Operación no disponible.']};
        if(value.error){const [status,error]=errors[value.error]||[400,'No se pudo completar la operación.'];return send(res,status,{error,code:value.error});}
        // Never pass the login-candidate result into this response.
        return send(res,200,value,headers);
      };
      if(path.endsWith('/owner')){
        const owner=await authenticated(req,res,true);
        if(!owner)return;
        if(!['list','invite','update','reinvite','suspend','reactivate','delete','decide','mark_applied'].includes(cmd)||requestMethod==='POST'&&cmd==='list')return send(res,400,{error:'Operación no disponible.'});
        let payload={},invitation=null;
        if(['invite','update'].includes(cmd)){
          const permissions=cleanPermissions(input.permissions);
          if(!permissions||!['administrator','commercial','support','technical'].includes(input.role))return send(res,400,{error:'Rol o permisos inválidos.'});
          payload={role:input.role,permissions};
          if(Object.hasOwn(input,'moduleViews')){
            const views=input.moduleViews;
            if(!views||typeof views!=='object'||Array.isArray(views)||Object.entries(views).some(([key,value])=>key==='ai'||!Object.hasOwn(permissions,key)||!['read','request','direct'].includes(permissions[key])||value!=='full'))return send(res,400,{error:'Presentación del módulo inválida.'});
            payload.moduleViews=views;
          }
          if(cmd==='invite'){
            const name=String(input.name||'').trim(),email=String(input.email||'').trim().toLowerCase();
            if(name.length<1||name.length>100||!validEmail(email))return send(res,400,{error:'Completá nombre y correo válidos.'});
            invitation=crypto.randomBytes(32).toString('base64url');
            Object.assign(payload,{name,email,invitationHash:digest(invitation)});
          }
        }
        if(['update','reinvite','suspend','reactivate','delete'].includes(cmd)){
          if(!uuid(input.memberId))return send(res,400,{error:'Integrante inválido.'});
          payload.memberId=input.memberId;
          if(cmd==='reinvite'){invitation=crypto.randomBytes(32).toString('base64url');payload.invitationHash=digest(invitation);}
        }
        if(['decide','mark_applied'].includes(cmd)){
          if(!uuid(input.requestId)||cmd==='decide'&&!['authorized','rejected'].includes(input.decision))return send(res,400,{error:'Solicitud inválida.'});
          payload={requestId:input.requestId,decision:input.decision,note:String(input.note||'').slice(0,1000)};
        }
        const rows=await db()`SELECT public.app_platform_team_owner_command(${cmd},${JSON.stringify(payload)}::jsonb) AS result`;
        const value=rows[0]?.result;
        if(invitation&&value&&!value.error){value.invitationPath='/equipo.html#invite='+invitation;}
        const emailEvent=teamOwnerEvent(cmd,value);
        if(emailEvent)await notifyAdminEmail(emailEvent);
        return response(value);
      }
      if(!['list','read','submit','execute','login','activate','logout','work_list','work_update','technical_history','technical_save','ai_ask'].includes(cmd)||requestMethod==='POST'&&cmd==='list')return send(res,400,{error:'Operación no disponible.'});
      // Only a signed, non-admin bootstrap context can call member RPCs.
      setRequestContext({bootstrapMode:true,isPlatformAdmin:false,userId:'',businessId:'',loginEmail:''});
      const setSession=token=>({'Set-Cookie':'ms_team_session='+token+'; Path=/api/platform-team; HttpOnly; Secure; SameSite=Strict; Max-Age=43200'});
      const clearSession={'Set-Cookie':'ms_team_session=; Path=/api/platform-team; HttpOnly; Secure; SameSite=Strict; Max-Age=0'};
      if(cmd==='activate'||cmd==='login'){
        const password=input.password;
        if(!validPassword(password))return send(res,400,{error:'La contraseña debe tener de 12 a 200 caracteres.'});
        const token=crypto.randomBytes(32).toString('base64url');
        if(cmd==='activate'){
          if(!tokenValid(input.token))return send(res,400,{error:'Enlace inválido.'});
          const passwordHash=await hashPassword(password);
          const rows=await db()`SELECT public.app_platform_team_activate(${digest(input.token)},${digest(token)},${passwordHash}) AS result`;
          return response(rows[0]?.result,setSession(token));
        }
        const email=String(input.email||'').trim().toLowerCase();
        if(!validEmail(email))return send(res,400,{error:'Correo inválido.'});
        setRequestContext({loginEmail:email});
        const candidates=await db()`SELECT public.app_platform_team_login_candidate(${email}) AS result`;
        const candidate=candidates[0]?.result;
        if(candidate?.error==='rate_limited')return response(candidate);
        if(!(await verifyLoginPassword(password,candidate?.passwordHash,Boolean(candidate?.passwordHash))))return response({error:'invalid_credentials'});
        const rows=await db()`SELECT public.app_platform_team_login_finish(${email},${Number(candidate.revision)}::integer,${candidate.passwordHash},${digest(token)}) AS result`;
        return response(rows[0]?.result,setSession(token));
      }
      const token=String(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('ms_team_session='))?.slice('ms_team_session='.length);
      if(!tokenValid(token))return send(res,401,{error:'Iniciá sesión en el equipo.'},clearSession);
      if(cmd==='ai_ask'){
        const result=await require('../lib/matt-ai').teamQuestion(async section=>{
          const rows=await db()`SELECT public.app_platform_team_member_command(${digest(token)},'read',${JSON.stringify({section})}::jsonb) AS result`;
          return rows[0]?.result;
        },input.question);
        return response(result);
      }
      if(cmd==='technical_history'||cmd==='technical_save'){
        const command=cmd==='technical_history'?'list':'save';let payload=command==='save'?require('../lib/technical-history').observation(input):{};
        if(!payload)return send(res,400,{error:'Diagnóstico inválido.'});
        if(command==='save')payload={...payload,environment:['production','preview','development','local'].includes(process.env.VERCEL_ENV)?process.env.VERCEL_ENV:'unknown',commitSha:/^[a-f0-9]{7,64}$/.test(process.env.VERCEL_GIT_COMMIT_SHA||'')?process.env.VERCEL_GIT_COMMIT_SHA:null};
        const rows=await db()`SELECT public.app_technical_history(${digest(token)},${command},${JSON.stringify(payload)}::jsonb) AS result`;
        return response(rows[0]?.result);
      }
      if(cmd==='execute'&&(!['business.create','business.rename','user.set_active','license.reference','price.monthly','commercial.stage','commercial.estimate','support.status','technical.draft_title','contract.title','addon.description'].includes(input.action)||typeof input.target!=='string'||input.target.length>80||typeof input.value!=='string'||input.value.length>(input.action==='business.create'?1500:500)||typeof input.expected!=='string'||input.expected.length>500))return send(res,400,{error:'Datos de operación inválidos.'});
      if(cmd==='execute'&&input.action==='business.create'){
        let form;try{form=JSON.parse(input.value);}catch(_){return send(res,400,{error:'Datos de negocio inválidos.'});}
        if(!form||typeof form!=='object'||Array.isArray(form)||typeof form.name!=='string'||!form.name.trim()||input.expected!==''||form.email&&(!validEmail(String(form.email))))return send(res,400,{error:'Completá un nombre y correo válidos.'});
        input.target=form.name.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80).replace(/-$/,'');
        if(!input.target)return send(res,400,{error:'Ingresá un nombre válido para el negocio.'});
      }
      if(cmd==='work_update'&&(!uuid(input.id)||!Number.isSafeInteger(input.revision)||input.revision<1||input.revision>999999999||!['open','in_progress','done'].includes(input.status)))return send(res,400,{error:'Tarea inválida.'});
      const payload=cmd==='read'?{section:String(input.section||'')}:cmd==='submit'?{action:String(input.action||''),target:String(input.target||''),description:String(input.description||'')}:cmd==='execute'?{action:input.action,target:input.target,value:input.value,expected:input.expected}:cmd==='work_update'?{id:input.id,revision:input.revision,status:input.status}:{};
      const rows=await db()`SELECT public.app_platform_team_member_command(${digest(token)},${cmd},${JSON.stringify(payload)}::jsonb) AS result`;
      const emailEvent=teamMemberEvent(cmd,input.action,rows[0]?.result);
      if(emailEvent)await notifyAdminEmail(emailEvent);
      return response(rows[0]?.result,cmd==='logout'?clearSession:{});
    }

    if (path === '/api/public/commercial-catalog') {
      if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
      // Fixed signed, read-only platform projection. No caller-defined identifiers,
      // business records, internal commercial notes or private price history.
      setRequestContext({bootstrapMode:true,isPlatformAdmin:true});
      const sql=db();
      const [plans,modules,support]=await Promise.all([
        sql`SELECT plan_key,display_name,setup_amount,configuration_amount,monthly_amount,permanent_price,user_limit,device_limit,modules,annual_discount_percent,module_prices FROM app_license_plan_settings WHERE plan_key IN ('basic','professional','enterprise') ORDER BY CASE plan_key WHEN 'basic' THEN 1 WHEN 'professional' THEN 2 ELSE 3 END`,
        sql`SELECT module_key,title,description,category,commercial_mode,setup_price,monthly_price,active,implemented FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode IN ('core','addon') ORDER BY sort_order,title`,
        sql`SELECT whatsapp_phone,enabled FROM app_platform_settings WHERE setting_key='support' LIMIT 1`
      ]);
      return send(res,200,require('../lib/commercial-portal').publicCatalog(plans,modules,support[0]));
    }



    if(path==='/api/admin/matt-ai-status'||path==='/api/admin/matt-ai-dashboard'||path==='/api/admin/matt-ai-free'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db(),ai=require('../lib/matt-ai-admin');
      const settings=await sql`SELECT setting_key,enabled FROM app_platform_settings WHERE setting_key IN ('matt_ai','matt_ai_free')`;
      const enabled=settings.some(x=>x.setting_key==='matt_ai'&&x.enabled===true),freeEnabled=settings.some(x=>x.setting_key==='matt_ai_free'&&x.enabled===true);
      // Availability must not depend on audit counters, metrics, or external billing.
      if(path==='/api/admin/matt-ai-status'){
        if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
        return send(res,200,{enabled,globalConfigured:settings.some(x=>x.setting_key==='matt_ai'),freeEnabled,freeReady:ai.ready(),freeAvailable:ai.externalAllowed(admin,enabled,freeEnabled),monthlyMax:ai.MONTHLY_MAX,reserveUsd:ai.RESERVE_USD});
      }
      if(path==='/api/admin/matt-ai-dashboard'){
        if(requestMethod==='PUT'){
          const input=body(req);if(typeof input.freeEnabled!=='boolean')return send(res,400,{error:'Estado inválido.'});
          if(input.freeEnabled&&(!enabled||!ai.ready()))return send(res,409,{error:'Primero debe verificarse la facturación sin recarga automática y habilitar el asistente general.'});
          const rows=await sql`WITH changed AS (INSERT INTO app_platform_settings(setting_key,enabled,display_name,updated_by,updated_at) VALUES('matt_ai_free',${input.freeEnabled},'Matt AI libre - administrador',${admin.id},NOW()) ON CONFLICT(setting_key) DO UPDATE SET enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING enabled), audited AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,details) SELECT NULL,${admin.id},'assistant.free_status','assistant',jsonb_build_object('enabled',enabled) FROM changed) SELECT enabled FROM changed`;
          return send(res,200,{freeEnabled:rows[0]?.enabled===true});
        }
        if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
        const [counts,activity,topics,budget]=await sql.transaction([
          sql`SELECT COUNT(*) FILTER(WHERE action='assistant.question' AND business_id IS NULL)::int AS admin_questions,COUNT(*) FILTER(WHERE action='assistant.question' AND business_id IS NOT NULL)::int AS client_questions,COUNT(*) FILTER(WHERE action='assistant.question' AND created_at>=date_trunc('day',NOW() AT TIME ZONE 'America/Asuncion') AT TIME ZONE 'America/Asuncion')::int AS today,COUNT(*) FILTER(WHERE action='assistant.operation_requested')::int AS operations,COUNT(DISTINCT business_id) FILTER(WHERE action='assistant.question')::int AS businesses,COUNT(*) FILTER(WHERE action='assistant.free_reserved')::int AS free_attempts,COUNT(*) FILTER(WHERE action='assistant.free_completed')::int AS free_completed,COALESCE(SUM(CASE WHEN action='assistant.free_completed' THEN (details->>'estimatedUsd')::numeric ELSE 0 END),0) AS estimated_usd,COALESCE(SUM(CASE WHEN action='assistant.free_completed' THEN (details->>'inputTokens')::bigint ELSE 0 END),0) AS input_tokens,COALESCE(SUM(CASE WHEN action='assistant.free_completed' THEN (details->>'outputTokens')::bigint ELSE 0 END),0) AS output_tokens FROM app_audit_logs WHERE action IN ('assistant.question','assistant.operation_requested','assistant.free_reserved','assistant.free_completed') AND created_at>=date_trunc('month',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'`,
          sql`SELECT l.action,l.details->>'topic' AS topic,l.created_at,CASE WHEN l.business_id IS NULL THEN 'Administración' ELSE COALESCE(b.name,'Negocio') END AS scope FROM app_audit_logs l LEFT JOIN businesses b ON b.id=l.business_id WHERE l.action IN ('assistant.question','assistant.operation_requested','assistant.free_reserved') AND l.created_at>=NOW()-INTERVAL '30 days' ORDER BY l.created_at DESC,l.id DESC LIMIT 100`,
          sql`SELECT details->>'topic' AS topic,COUNT(*)::int AS count FROM app_audit_logs WHERE action='assistant.question' AND created_at>=date_trunc('month',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC' GROUP BY details->>'topic' ORDER BY count DESC LIMIT 20`,
          sql`SELECT details,created_at FROM app_audit_logs WHERE action='assistant.gateway_budget_snapshot' AND business_id IS NULL ORDER BY created_at DESC,id DESC LIMIT 1`
        ]);
        const row=budget[0],v=row?.details||{},valid=!!row&&typeof v.limit==='number'&&v.limit>0&&typeof v.spend==='number'&&v.spend>=0;
        return send(res,200,{enabled,freeEnabled,freeReady:ai.ready(),freeAvailable:ai.externalAllowed(admin,enabled,freeEnabled),monthlyMax:ai.MONTHLY_MAX,reserveUsd:ai.RESERVE_USD,counts:counts[0]||{},provider:valid?{limit:v.limit,spend:v.spend,active:v.active===true,checkedAt:row.created_at}:null,activity:activity.map(x=>({topic:ai.label(x.topic),kind:x.action==='assistant.question'?'Consulta':x.action==='assistant.free_reserved'?'Solicitud de chat libre':'Operación solicitada',scope:x.scope,at:x.created_at})),topics:topics.map(x=>({topic:ai.label(x.topic),count:x.count}))});
      }
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(!ai.externalAllowed(admin,enabled,freeEnabled))return send(res,403,{error:'Chat libre no habilitado para esta cuenta o facturación sin verificar.'});
      const input=body(req),messages=ai.messages(input);
      if(!messages||input?.externalConsent!==true)return send(res,400,{error:'Confirmá el envío al proveedor y revisá la consulta y el historial. No incluyas contraseñas, claves, enlaces privados ni credenciales.'});
      // Reserve a conservative allowance before every request; serialize concurrent reservations.
      const id=crypto.randomUUID();
      const [,reserved]=await sql.transaction([
        sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-ai-budget',0))`,
        sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) SELECT NULL,${admin.id},'assistant.free_reserved','assistant',${id},jsonb_build_object('topic','free','reserveUsd',${ai.RESERVE_USD}::numeric) WHERE (SELECT COUNT(*) FROM app_audit_logs WHERE action='assistant.free_reserved' AND created_at>=date_trunc('month',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC')<${ai.MONTHLY_MAX} AND (SELECT COUNT(*) FROM app_audit_logs WHERE action='assistant.free_reserved' AND actor_user_id=${admin.id} AND created_at>NOW()-INTERVAL '1 minute')<6 AND (SELECT COUNT(*) FROM app_audit_logs WHERE action='assistant.free_reserved' AND actor_user_id=${admin.id} AND created_at>NOW()-INTERVAL '24 hours')<150 AND EXISTS(SELECT 1 FROM app_platform_settings WHERE setting_key='matt_ai' AND enabled) AND EXISTS(SELECT 1 FROM app_platform_settings WHERE setting_key='matt_ai_free' AND enabled) RETURNING id`
      ]);
      if(!reserved.length)return send(res,429,{error:'Matt AI está suspendido o alcanzó un límite preventivo de frecuencia o consumo. No se envió ninguna consulta.'});
      try{
        const response=await fetch('https://ai-gateway.vercel.sh/v1/chat/completions',{method:'POST',headers:{Authorization:'Bearer '+process.env.VERCEL_OIDC_TOKEN,'Content-Type':'application/json'},body:JSON.stringify({model:ai.MODEL,messages,max_tokens:768,stream:false,reasoning:{effort:'minimal'}}),signal:AbortSignal.timeout(10000)});
        if(!response.ok){if([402,403].includes(response.status)){await sql`UPDATE app_platform_settings SET enabled=FALSE,updated_at=NOW(),updated_by=${admin.id} WHERE setting_key='matt_ai_free'`;}return send(res,response.status===402?429:503,{error:response.status===402?'Límite o saldo de Vercel agotado. Chat libre suspendido.':response.status===403?'Vercel requiere verificar la cuenta. Chat libre suspendido.':'El proveedor no está disponible. No se realizará ningún reintento automático.'});}
        const result=await response.json(),answer=ai.safeAnswer(result),usage=ai.estimate(result.usage);
        if(usage)await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'assistant.free_completed','assistant',${id},jsonb_build_object('inputTokens',${usage.input}::numeric,'outputTokens',${usage.output}::numeric,'estimatedUsd',${usage.usd}::numeric))`;
        if(typeof answer!=='string'||!answer.trim())return send(res,503,{error:'El modelo no devolvió una respuesta de texto. No se realizará otro intento.'});
        return send(res,200,{answer:answer.slice(0,8000),usage,model:ai.MODEL});
      }catch(_){return send(res,503,{error:'No se pudo confirmar la respuesta de Vercel. La reserva se conserva para evitar sobreconsumo.'});}
    }

    if(path==='/api/matt-ai'){
      const user=await authenticated(req,res,true);if(!user)return;
      const sql=db(),assistant=require('../lib/matt-ai');
      const admin=user.is_platform_admin===true;
      const config=await sql`SELECT enabled FROM app_platform_settings WHERE setting_key='matt_ai' LIMIT 1`;
      const globalEnabled=config[0]?.enabled===true;
      if(requestMethod==='PUT'){
        if(!admin)return send(res,403,{error:'Solo el administrador principal puede cambiar Matt AI.'});
        const input=body(req);if(typeof input.enabled!=='boolean')return send(res,400,{error:'Indicá si el asistente debe estar habilitado.'});
        const rows=await sql`WITH changed AS (INSERT INTO app_platform_settings(setting_key,enabled,display_name,updated_by,updated_at) VALUES('matt_ai',${input.enabled},'Matt AI',${user.id},NOW()) ON CONFLICT(setting_key) DO UPDATE SET enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING enabled), audit AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) SELECT NULL,${user.id},'assistant.global_status','platform_settings','matt_ai',jsonb_build_object('enabled',enabled) FROM changed RETURNING id) SELECT enabled FROM changed`;
        return send(res,200,{enabled:rows[0]?.enabled===true});
      }
      const capability=assistant.allowed(user,globalEnabled,false);
      if(requestMethod==='GET'){
        const branches=[];let summary=null;
        if(admin&&globalEnabled){
          const rows=await sql`SELECT (SELECT count(*)::int FROM businesses WHERE active) AS businesses,(SELECT count(*)::int FROM app_licenses WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) AS licenses,(SELECT count(*)::int FROM app_licenses WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+30) AS expiring,(SELECT count(*)::int FROM app_business_backups) AS backups`;
          summary=rows[0]||null;
        }
        return send(res,200,{...capability,globalEnabled,branches,summary,mode:'local_guided',externalEnabled:false,provider:'Vercel AI Gateway',model:'openai/gpt-5-nano',externalStatus:'pending_cost_verification'});
      }
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(!capability.available)return send(res,403,{code:'MATT_AI_DISABLED',error:'Matt AI está suspendido por el administrador.'});

      const input=body(req),ai=require('../lib/matt-ai-admin');
      if(!input||typeof input!=='object'||Array.isArray(input)||Buffer.byteLength(JSON.stringify(input),'utf8')>16000)return send(res,400,{error:'Solicitud de Matt AI inválida.'});
      if(input.action==='question'){
        if(typeof input.question!=='string'||!input.question.trim()||input.question.length>500)return send(res,400,{error:'Escribí una consulta de hasta 500 caracteres.'});
        const topic=ai.topic(input.question);
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,details) VALUES(${admin?null:user.business_id},${user.id},'assistant.question','assistant',jsonb_build_object('topic',${topic}::text))`;
        let data=null;
        if(topic==='businesses'||topic==='licenses'){
          const rows=await sql`SELECT (SELECT count(*)::int FROM businesses WHERE active) AS businesses,(SELECT count(*)::int FROM app_licenses WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) AS licenses,(SELECT count(*)::int FROM app_licenses WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+30) AS expiring`;data=rows[0];
          if(topic==='licenses')data.upcoming=await sql`SELECT b.name,l.plan,l.expires_at FROM app_licenses l JOIN businesses b ON b.id=l.business_id WHERE b.active AND l.status='active' AND l.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+30 ORDER BY l.expires_at LIMIT 20`;
        }else if(topic==='prices')data=await sql`SELECT display_name,setup_amount,monthly_amount,permanent_price FROM app_license_plan_settings ORDER BY monthly_amount`;
        else if(topic==='health'){const rows=await sql`SELECT (SELECT count(*)::int FROM app_business_backups) AS backups,(SELECT count(*)::int FROM app_backup_log WHERE status<>'completed' AND created_at>NOW()-INTERVAL '7 days' AND NOT EXISTS (SELECT 1 FROM app_backup_log resolved WHERE resolved.business_id IS NULL AND resolved.details->>'source'='daily_cron' AND resolved.status='completed' AND resolved.created_at>app_backup_log.created_at)) AS failed_backups,(SELECT count(*)::int FROM app_health_events WHERE category='api_slow' AND created_at>NOW()-INTERVAL '24 hours' AND duration_ms>=5000) AS slow_requests,(SELECT count(*)::int FROM app_health_events WHERE created_at>NOW()-INTERVAL '24 hours' AND (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%') AS errors`;data=rows[0];}
        else if(topic==='finance'){const rows=await sql`SELECT (SELECT COALESCE(SUM(amount),0) FROM app_license_payments WHERE voided_at IS NULL AND date_trunc('month',paid_at AT TIME ZONE 'America/Asuncion')=date_trunc('month',now() AT TIME ZONE 'America/Asuncion')) AS income,(SELECT COALESCE(SUM(amount),0) FROM app_platform_expenses WHERE expense_date>=date_trunc('month',(now() AT TIME ZONE 'America/Asuncion')::date) AND expense_date<date_trunc('month',(now() AT TIME ZONE 'America/Asuncion')::date)+INTERVAL '1 month') AS expenses`;data=rows[0];}
        else if(topic==='commercial'||topic==='quotation')data=await sql`SELECT status,COUNT(*)::int AS total FROM app_quotations GROUP BY status ORDER BY status`;
        return send(res,200,{topic,label:ai.label(topic),data});
      }

      const operation=assistant.operation(user,capability,input);
      if(!operation)return send(res,400,{error:'Acción no disponible o sin confirmación válida.'});
      // Reuse the original authenticated handlers: they re-check permissions,
      // business scope, branch, licence quotas, idempotency and persistence.
      const operationTopic=input.action==='business'?'business_create':input.action;
      if(input.action==='business'||input.action==='employee'){
        if(!(await assistant.reserveCreation(sql,user,input.requestId.toLowerCase(),operationTopic)))return send(res,409,{code:'MATT_AI_CREATION_NOT_RESERVED',error:'Esta operación ya fue solicitada o Matt AI está suspendido. Revisá los registros antes de crear otra.'});
      }else{
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,details) VALUES(${admin?null:user.business_id},${user.id},'assistant.operation_requested','assistant',jsonb_build_object('topic',${operationTopic}::text))`;
      }
      path=operation.path;req.body=operation.body;
    }

    if (path === '/api/health/ready' && req.method === 'GET') {
      // Exercise the same signed application role and database as real requests.
      // Return only readiness flags: no connection strings, users or tenant data.
      // The migration ledger is platform-only under RLS; this fixed metadata
      // query needs an internally signed platform context, returning flags only.
      setRequestContext({ bootstrapMode: true, isPlatformAdmin: true });
      try {
        const sql = db();
        const required = [
          '026_branch_scoped_operations','027_branch_scoped_rls','028_user_main_branch_access',
          '029_seed_branch_product_inventory','030_branch_inventory_average_cost',
          '031_branch_membership_rls','032_operational_branch_rls',
          '033_require_branch_and_cash_per_branch','034_branch_compatibility_and_receivable_finance',
          '063_operational_business_backups','064_app_state_bigint','065_employee_license_limit_rls','066_user_access_links',
          '146_product_stock_policy','147_catalog_stock_policy','148_pizza_free_border',
          '149_kitchen_order_identity','150_gastronomic_preparation_areas','151_catalog_delivery_location',
          '152_catalog_delivery_dispatch','153_catalog_order_stock_alias','154_catalog_delivery_switch','155_catalog_kitchen_routing',
          '20261220_business_automation','20261220_appointment_automation','20261220_preferences_backup',
          '20261224_employee_interface_settings','20261225_internal_catalog_intake_entitlement',
          '20261226_preserve_daily_order_numbers_on_restore','20261226_thermal_ticket_branding','20261226_ticket_white_label','20261226_retired_industry_validation',
          '20261228_trial_receivables_entitlement','20261228_catalog_shared_network_intake'
        ];
        const rows = await sql`SELECT public.app_context_is_valid() AS context_valid,
          current_user='mattsystem_app' AS application_role,
          COALESCE(has_function_privilege(current_user,to_regprocedure('public.app_catalog_internal_intake_entitled(uuid,text)'),'EXECUTE'),FALSE)
            AND NOT has_function_privilege(current_user,'public.app_catalog_intake_entitled(uuid,text)','EXECUTE') AS scoped_order_entitlement,
          EXISTS(SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.app_thermal_print_settings') AND attname='branding' AND NOT attisdropped AND atttypid='jsonb'::regtype)
            AND COALESCE(has_function_privilege(current_user,to_regprocedure('public.app_thermal_branding_valid(jsonb)'),'EXECUTE'),FALSE)
            AND EXISTS(SELECT 1 FROM public.app_module_catalog WHERE module_key='ticket_white_label' AND implemented AND commercial_mode='addon') AS ticket_schema,
          COALESCE(has_function_privilege(current_user,to_regprocedure('public.app_catalog_submit_validated_order(uuid,text,jsonb,text)'),'EXECUTE'),FALSE) AS catalog_intake_schema,
          (SELECT COUNT(*)::int FROM jsonb_array_elements_text(${JSON.stringify(required)}::jsonb) AS required(version)
            WHERE NOT EXISTS(SELECT 1 FROM public.schema_migrations m WHERE m.version=required.version)) AS missing_migrations`;
        const row = rows[0] || {};
        const checks = { database: true, signedContext: row.context_valid === true,
          applicationRole: row.application_role === true, schema: row.missing_migrations === 0 && row.scoped_order_entitlement === true && row.ticket_schema === true && row.catalog_intake_schema === true };
        const ok = Object.values(checks).every(value => value === true);
        return send(res,ok?200:503,{ok,checks,environment:process.env.VERCEL_ENV||'local',
          commit:process.env.VERCEL_GIT_COMMIT_SHA||null});
      } catch (error) {
        await notifyAdminEmail('database_error');
        console.error('Database readiness check failed', {name:error.name,code:error.code||'unavailable'});
        return send(res,503,{ok:false,checks:{database:false},error:'El servicio todavía no está listo.'});
      }
    }
    if (path === '/api/internal/backup' && req.method === 'GET') {
      if(!backupCronAuthorized)return send(res,401,{error:'No autorizado.'});
      setRequestContext({ isPlatformAdmin: true });
      const sql = db();
      try{await sql`SELECT public.app_cash_expire(NULL::uuid,NULL::uuid)`;}catch(e){console.warn('Cash timer sweep failed',e.code);}
      // Check daily so failed copies retry tomorrow. The seventh local date is due even if the cron ran later last week.
      const backupBusinesses = await sql`WITH current_backup_schema AS MATERIALIZED (
          SELECT public.app_operational_backup_fingerprint() AS fingerprint
        ) SELECT b.id, NOT EXISTS (
          SELECT 1 FROM app_business_backups bb CROSS JOIN current_backup_schema s WHERE bb.business_id=b.id
          AND bb.created_at >= (((NOW() AT TIME ZONE 'America/Asuncion')::date - 6)::timestamp AT TIME ZONE 'America/Asuncion')
          AND bb.payload->>'format'='mattsystem-business-operational' AND bb.payload->'version'='2'::jsonb
          AND bb.payload->>'scope'='operational' AND bb.payload->>'businessId'=b.id::text
          AND bb.payload->>'schemaFingerprint'=s.fingerprint
          AND bb.checksum=encode(public.digest(convert_to(bb.payload::text,'UTF8'),'sha256'::text),'hex')
        ) AS due FROM businesses b WHERE b.active=TRUE
        AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business'
          AND t.entity_id=b.id::text AND t.restored_at IS NULL) ORDER BY b.id`;
      let billingReminderStatus='not_checked';
      try{
        const reminders=await sql`SELECT public.app_admin_ops_daily() AS result`;
        billingReminderStatus=reminders[0]?.result?.ok===true?'completed':'failed';
      }catch(error){billingReminderStatus='failed';console.warn('Daily administrative reminders unavailable',{code:String(error?.code||'unavailable').slice(0,20)});}
      let businessAutomationStatus='not_checked';
      try{
        const automation=await sql`SELECT public.app_business_automation_daily(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')}) AS result`;
        businessAutomationStatus=automation[0]?.result?.ok===true?'completed':'failed';
      }catch(error){businessAutomationStatus='failed';console.warn('Daily business automation unavailable',{code:String(error?.code||'unavailable').slice(0,20)});}
      let appointmentAutomationStatus='not_checked';
      try{
        const result=await require('../lib/business-automation').runAppointmentNotices(sql,(owner,run)=>requestContext.run({...requestContext.getStore(),userId:String(owner.id),businessId:String(owner.business_id),isPlatformAdmin:false},run),String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem'));
        appointmentAutomationStatus=result.ok?'completed':'failed';
      }catch(error){appointmentAutomationStatus='failed';console.warn('Daily appointment notices unavailable',{code:String(error?.code||'unavailable').slice(0,20)});}
      const {created,failed,loggingFailed} = await businessBackup.createDailyBackups(sql,backupBusinesses.filter(b=>b.due===true));
      const successfulBusinessIds = created.map(item=>item.businessId);
      if(created.length||failed.length)await sql`INSERT INTO app_backup_log(business_id,status,storage_reference,details)
        VALUES(NULL,${failed.length?'failed':'completed'},NULL,${JSON.stringify({source:'daily_cron',scope:'global',created:created.length,failed:failed.length,failures:failed,loggingFailed:loggingFailed.length})}::jsonb)`;
      const pruned = await sql`DELETE FROM app_business_backups b
        WHERE b.business_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(successfulBusinessIds)}::jsonb))
        AND (b.created_at < NOW()-INTERVAL '30 days'
          OR b.id IN (
            SELECT old.id FROM app_business_backups old
            WHERE old.business_id=b.business_id
            ORDER BY old.created_at DESC,old.id DESC OFFSET 14
          )) RETURNING id`;
      // Retener solo hashes recientes; elimina contadores abandonados diariamente.
      await sql`DELETE FROM app_api_rate_limits WHERE updated_at < NOW()-INTERVAL '1 day'`;
      const cfg=await sql`SELECT enabled,days_before,alert_days FROM app_platform_notification_settings WHERE id=1 LIMIT 1`;
      const settings=cfg[0]||{enabled:true,days_before:15,alert_days:[15]};
      let expiryAlertsCreated=0;
      {
        const configuredDays=Array.isArray(settings.alert_days)&&settings.alert_days.length?settings.alert_days:[settings.days_before??15];
        const alertDays=[...new Set(configuredDays.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=90))].sort((a,b)=>a-b);
        const maxDays=Math.max(0,...alertDays);
        const candidates=await sql`
          WITH expiry_clock AS (SELECT (NOW() AT TIME ZONE 'America/Asuncion')::date AS today)
          SELECT 'service'::text AS entity_type,id,NULL::uuid AS business_id,to_char(renewal_date,'YYYY-MM-DD') AS due_date,
            (renewal_date-clock.today)::int AS days_left,description AS item_name,category AS item_group
          FROM app_platform_expenses CROSS JOIN expiry_clock clock WHERE ${settings.enabled===true} AND renewal_date BETWEEN clock.today AND clock.today+(${maxDays}::integer)
          UNION ALL
          SELECT 'license'::text AS entity_type,l.id,l.business_id,to_char(l.expires_at,'YYYY-MM-DD') AS due_date,
            (l.expires_at-clock.today)::int AS days_left,b.name AS item_name,l.plan AS item_group
          FROM app_licenses l JOIN businesses b ON b.id=l.business_id CROSS JOIN expiry_clock clock
          WHERE l.status='active' AND l.expires_at IS NOT NULL AND l.expires_at BETWEEN clock.today AND clock.today+(${maxDays}::integer)`;
        for(const item of candidates){
          // DATE values from the driver may be JavaScript Date objects.
          // SQL supplies ISO text and Paraguayan calendar days, independent of the runtime timezone.
          const due=item.due_date;
          const daysLeft=item.days_left;
          if(!alertDays.includes(daysLeft))continue;
          const title=item.entity_type==='license'?(daysLeft===0?'Licencia vence hoy':'Licencia próxima a vencer'):(daysLeft===0?'Servicio vence hoy':'Servicio próximo a vencer');
          const message=item.entity_type==='license'?(daysLeft===0?'La licencia de '+item.item_name+' vence HOY ('+due+'). Avisá al cliente y gestioná la renovación para evitar la interrupción del servicio.':'La licencia de '+item.item_name+' vence el '+due+'. Restan '+daysLeft+' día(s).'):(daysLeft===0?'El servicio '+item.item_name+' ('+item.item_group+') se renueva HOY ('+due+').':'El servicio '+item.item_name+' ('+item.item_group+') se renueva el '+due+'. Restan '+daysLeft+' día(s).');
          const customerTitle=daysLeft===0?'Tu licencia vence hoy':'Tu licencia está próxima a vencer';
          const customerMessage=daysLeft===0?'Tu licencia vence HOY ('+due+'). Contactá al administrador de MATTSYSTEM hoy mismo para renovar y evitar la interrupción del acceso.':'Tu licencia vence el '+due+'. Restan '+daysLeft+' día(s). Para mantener el acceso a MATTSYSTEM, contactá al administrador o realizá la renovación antes del vencimiento.';
          // Claim the event and store its in-app notifications in one atomic statement.
          // If the notification insert fails the event claim rolls back, permitting retry.
          const notices=await sql`WITH logged AS (
            INSERT INTO app_expiry_alert_events(entity_type,entity_id,due_date,alert_days_before)
            VALUES(${item.entity_type},${item.id},${due}::date,${daysLeft})
            ON CONFLICT(entity_type,entity_id,due_date,alert_days_before) DO NOTHING RETURNING id
          )
          INSERT INTO app_notifications(business_id,user_id,type,title,message)
          SELECT CASE WHEN u.is_platform_admin THEN NULL::uuid ELSE ${item.business_id}::uuid END,u.id,
            CASE WHEN u.is_platform_admin THEN 'system_activity' ELSE 'license_expiry' END,
            CASE WHEN u.is_platform_admin THEN ${title} ELSE ${customerTitle} END,
            CASE WHEN u.is_platform_admin THEN ${message} ELSE ${customerMessage} END
          FROM app_users u CROSS JOIN logged
          WHERE u.active=TRUE AND (u.is_platform_admin=TRUE OR
            (${item.entity_type}='license' AND u.business_id=${item.business_id}::uuid AND u.is_platform_admin=FALSE))
          RETURNING id,user_id,business_id`;
          expiryAlertsCreated+=notices.length;
          const adminIds=notices.filter(row=>row.business_id===null).map(row=>row.user_id);
          const customerIds=notices.filter(row=>row.business_id!==null).map(row=>row.user_id);
          if(adminIds.length)try{
            await sendWebPush(sql,adminIds,title,message,'mattsystem-expiry-'+item.entity_type+'-'+item.id+'-'+due+'-'+daysLeft,{admin:true});
          }catch(error){console.warn('Expiry admin push unavailable',String(error?.code||'push_failed').slice(0,30));}
          if(customerIds.length)try{
            await sendWebPush(sql,customerIds,customerTitle,customerMessage,'mattsystem-license-'+item.id+'-'+due+'-'+daysLeft);
          }catch(error){console.warn('Expiry customer push unavailable',String(error?.code||'push_failed').slice(0,30));}
        }
      }
      const [healthBackups,healthEvents,healthLicenses,healthSecurity]=await Promise.all([
        sql`SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE checksum=encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'::text),'hex'))::int AS valid,MAX(created_at) AS latest_at FROM app_business_backups`,
        sql`SELECT COUNT(*) FILTER(WHERE created_at>NOW()-INTERVAL '24 hours' AND (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red') ) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors_24h,COUNT(*) FILTER(WHERE category='api_slow' AND created_at>NOW()-INTERVAL '24 hours' AND duration_ms>=5000)::int AS slow_api_24h,COUNT(*) FILTER(WHERE category='api_slow' AND created_at>NOW()-INTERVAL '24 hours' AND duration_ms>10000)::int AS critical_api_24h FROM app_health_events WHERE created_at>NOW()-INTERVAL '24 hours'`,
        sql`SELECT COUNT(*) FILTER(WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+7)::int AS expiring_7d FROM app_licenses`,
        sql`SELECT COUNT(*) FILTER(WHERE locked_until>NOW())::int AS locked_accounts FROM app_login_attempts`
      ]);
      const backupHealth=healthBackups[0]||{},eventHealth=healthEvents[0]||{},licenseHealth=healthLicenses[0]||{};
      const healthMetrics={
        checks:{
          backups:{status:failed.length?'critical':healthReview.backupApplies(backupBusinesses.length)?(Number(backupHealth.total||0)===0?'unknown':'operational'):'not_applicable',applicable:healthReview.backupApplies(backupBusinesses.length),total:Number(backupHealth.total||0),valid:Number(backupHealth.valid||0),latestAt:backupHealth.latest_at||null,createdToday:created.length,failedToday:failed.length,loggingFailed:loggingFailed.length,providerSnapshots:'not_verified'},
          application:{errors24h:Number(eventHealth.errors_24h||0),slowApi24h:Number(eventHealth.slow_api_24h||0),criticalApi24h:Number(eventHealth.critical_api_24h||0)},
          licenses:{expiring7d:Number(licenseHealth.expiring_7d||0)},
          security:{lockedAccounts:Number(healthSecurity[0]?.locked_accounts||0)}
        },
        source:'daily_backup_cron'
      };
      const invalidBackups=healthMetrics.checks.backups.total>0&&healthMetrics.checks.backups.valid<healthMetrics.checks.backups.total;
      if(failed.length||invalidBackups)await notifyAdminEmail('backup_error');
      const healthCritical=failed.length>0||invalidBackups;
      const healthWarning=healthMetrics.checks.application.errors24h>0||healthMetrics.checks.licenses.expiring7d>0||(healthMetrics.checks.backups.applicable&&healthMetrics.checks.backups.total===0)||healthReview.shouldAlert(healthMetrics.checks.application.slowApi24h,healthMetrics.checks.application.criticalApi24h)||healthMetrics.checks.security.lockedAccounts>0;
      const healthStatus=healthCritical?'critical':healthWarning?'warning':'healthy';
      await sql`INSERT INTO app_health_snapshots(overall_status,metrics) VALUES(${healthStatus},${JSON.stringify(healthMetrics)}::jsonb)`;
      const healthAlerts=[];
      try{
        const checks=await require('../lib/legal-py').reminders(sql);
        for(const check of checks)healthAlerts.push(check);
      }catch(e){console.warn('Legal reminders unavailable',String(e.code||'unknown').slice(0,20));}
      if(appointmentAutomationStatus==='failed')healthAlerts.push({title:'Recordatorios de agenda: revisar',message:'No fue posible completar todos los avisos de citas. Los restantes procesos diarios continuaron.'});
      if(businessAutomationStatus==='failed')healthAlerts.push({title:'Automatizaciones de negocios: revisar',message:'No se completó la comprobación diaria. Los respaldos se procesaron por separado.'});
      if(billingReminderStatus==='failed')healthAlerts.push({title:'Seguimiento de cobros: revisar',message:'No se pudo completar la comprobación diaria de cobros y renovaciones. Revisá Licencias.'});
      if(invalidBackups)healthAlerts.push({title:'Integridad de respaldos: revisar',message:'El diagnóstico diario detectó respaldos con checksum inválido.'});
      if(failed.length)healthAlerts.push({title:'Respaldos semanales incompletos',message:'No se pudo crear el respaldo de '+failed.length+' negocio(s). Se completaron '+created.length+' respaldo(s) y se conservaron las copias anteriores de los negocios afectados. Revisá el registro de respaldos.'});
      if(healthMetrics.checks.backups.applicable&&healthMetrics.checks.backups.total===0)healthAlerts.push({title:'No hay respaldos internos registrados',message:'El diagnóstico diario no encontró respaldos internos de negocios para verificar.'});
      if(healthMetrics.checks.application.errors24h>0)healthAlerts.push({title:'Errores de MATTSYSTEM detectados',message:'Se registraron '+healthMetrics.checks.application.errors24h+' errores de JavaScript o API en las últimas 24 horas.'});
      if(healthMetrics.checks.licenses.expiring7d>0)healthAlerts.push({title:'Licencias próximas a vencer',message:healthMetrics.checks.licenses.expiring7d+' licencia(s) vencen dentro de los próximos 7 días.'});
      if(healthReview.shouldAlert(healthMetrics.checks.application.slowApi24h,healthMetrics.checks.application.criticalApi24h))healthAlerts.push({title:'Rendimiento de MATTSYSTEM: revisar',message:healthMetrics.checks.application.slowApi24h+' solicitud(es) de 5 segundos o más en las últimas 24 horas. Revisá el Centro técnico.'});
      if(healthMetrics.checks.security.lockedAccounts>0)healthAlerts.push({title:'Seguridad de MATTSYSTEM: revisar',message:healthMetrics.checks.security.lockedAccounts+' cuenta(s) tienen bloqueos activos. Revisá Centro de control.'});
      const dayPY=new Date().toLocaleDateString('es-PY',{timeZone:'America/Asuncion'});
      healthAlerts.push({technical:true,title:'Resumen diario de MATTSYSTEM',message:'Fecha PY: '+dayPY+'. Estado del control diario: '+(healthStatus==='critical'?'crítico':healthStatus==='warning'?'con advertencias':'sin alertas en las comprobaciones ejecutadas')+'. Respaldos válidos: '+healthMetrics.checks.backups.valid+'/'+healthMetrics.checks.backups.total+'. Fallos de creación: '+failed.length+'. Errores registrados (24 h): '+healthMetrics.checks.application.errors24h+'. Solicitudes lentas (24 h): '+healthMetrics.checks.application.slowApi24h+'. Cuentas bloqueadas: '+healthMetrics.checks.security.lockedAccounts+'. Licencias próximas a vencer: '+healthMetrics.checks.licenses.expiring7d+'. Abrí Centro técnico para consultar y generar el PDF. No equivale a una prueba de recuperación integral.'});
      for(const alert of healthAlerts){
        const createdAlerts=await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
          SELECT NULL,u.id,'system_activity',${alert.title},${alert.message} FROM app_users u
          WHERE u.active=TRUE AND u.is_platform_admin=TRUE
          AND NOT EXISTS(SELECT 1 FROM app_notifications n WHERE n.user_id=u.id AND n.type='system_activity' AND n.title=${alert.title} AND (n.created_at AT TIME ZONE 'America/Asuncion')::date=(NOW() AT TIME ZONE 'America/Asuncion')::date)
          RETURNING id,user_id`;
        if(createdAlerts.length)await sendWebPush(sql,createdAlerts.map(x=>x.user_id),alert.title,alert.message,'mattsystem-health-'+crypto.createHash('sha1').update(alert.title+alert.message).digest('hex').slice(0,20),{admin:true,technical:alert.technical===true});
      }
      // Mantener tendencias de salud durante 13 meses y telemetría operativa por 90 días.
      await sql`DELETE FROM app_health_snapshots WHERE captured_at<NOW()-INTERVAL '13 months'`;
      await sql`DELETE FROM app_health_events WHERE created_at<NOW()-INTERVAL '90 days'`;
      return send(res,failed.length?500:200,{ok:failed.length===0,created:created.length,failed:failed.length,loggingFailed:loggingFailed.length,pruned:pruned.length,expiryAlertsCreated,healthSnapshot:healthStatus,healthAlerts:healthAlerts.length,billingReminderStatus,businessAutomationStatus,appointmentAutomationStatus,source:'daily_cron'});
    }

    if (path === '/api/maintenance/status' && req.method === 'GET') {
      if(qaPreview.managed(process.env)&&!cookie(req))return send(res,200,{active:false,message:null,reason:null,startsAt:null,endsAt:null});
      const rows = await db()`SELECT enabled,reason,message,starts_at,ends_at,updated_at,
        (enabled AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW())) AS active
        FROM app_platform_maintenance WHERE id=1 LIMIT 1`;
      const row=rows[0]||{};
      return send(res,200,{active:row.active===true,message:row.active?row.message:null,reason:row.active?row.reason:null,startsAt:row.starts_at||null,endsAt:row.ends_at||null});
    }
    if (path === '/api/admin/maintenance' && req.method === 'GET') {
      const user=await authenticated(req,res,true);if(!user)return;
      const rows=await db()`SELECT enabled,reason,message,starts_at,ends_at,updated_at,updated_by,
        (enabled AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW())) AS active
        FROM app_platform_maintenance WHERE id=1 LIMIT 1`;
      const row=rows[0]||{};
      return send(res,200,{settings:{enabled:row.enabled===true,active:row.active===true,reason:row.reason||'maintenance',message:row.message||'',startsAt:row.starts_at||null,endsAt:row.ends_at||null,updatedAt:row.updated_at||null}});
    }
    if (path === '/api/admin/maintenance' && req.method === 'PUT') {
      const user=await authenticated(req,res,true);if(!user)return;
      if(!sameOrigin(req))return send(res,403,{error:'Solicitud no permitida.'});
      const input=body(req);
      const enabled=input.enabled===true;
      const reasons=['maintenance','security','improvements','upgrade','other'];
      const reason=reasons.includes(input.reason)?input.reason:'maintenance';
      const message=String(input.message||'').trim().slice(0,1000);
      const parseDate=value=>{if(value===null||value===undefined||value==='')return null;const date=new Date(value);return Number.isNaN(date.getTime())?undefined:date.toISOString();};
      const startsAt=parseDate(input.startsAt),endsAt=parseDate(input.endsAt);
      if(!message)return send(res,400,{error:'Ingresá el mensaje que verán los usuarios.'});
      if(startsAt===undefined||endsAt===undefined)return send(res,400,{error:'La fecha de mantenimiento no es válida.'});
      if(startsAt&&endsAt&&new Date(endsAt)<=new Date(startsAt))return send(res,400,{error:'La fecha de finalización debe ser posterior al inicio.'});
      const rows=await db()`INSERT INTO app_platform_maintenance(id,enabled,reason,message,starts_at,ends_at,updated_by,updated_at)
        VALUES(1,${enabled},${reason},${message},${startsAt},${endsAt},${user.id},NOW())
        ON CONFLICT(id) DO UPDATE SET enabled=EXCLUDED.enabled,reason=EXCLUDED.reason,message=EXCLUDED.message,
          starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,updated_by=EXCLUDED.updated_by,updated_at=NOW()
        RETURNING enabled,reason,message,starts_at,ends_at,updated_at,
          (enabled AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW())) AS active`;
      try{await db()`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address)
        VALUES(NULL,${user.id},${enabled?'platform.maintenance_enabled':'platform.maintenance_disabled'},'platform_maintenance','1',
        ${JSON.stringify({enabled,reason,startsAt,endsAt,message})}::jsonb,${requestIp(req)})`;}catch(logError){console.error('No se pudo registrar el cambio de mantenimiento:',logError);}
      const row=rows[0];
      return send(res,200,{ok:true,settings:{enabled:row.enabled,active:row.active,reason:row.reason,message:row.message,startsAt:row.starts_at,endsAt:row.ends_at,updatedAt:row.updated_at}});
    }
    if(path==='/api/legal/requests'){
      const user=await authenticated(req,res,false,true);if(!user)return;
      return await require('../lib/legal-py').handle({req,res,user,sql:db(),body,send,notifyPlatformAdmins});
    }
    if(path==='/api/support/tickets'){
      const user=await authenticated(req,res,false);if(!user)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=user.is_platform_admin===true
          ? await sql`SELECT t.*,b.name AS business_name,u.name AS creator_name,(SELECT COALESCE(json_agg(json_build_object('id',r.id,'message',r.message,'is_admin',r.is_admin,'created_at',r.created_at,'author_name',au.name) ORDER BY r.created_at),'[]'::json) FROM app_support_replies r JOIN app_users au ON au.id=r.author_user_id WHERE r.ticket_id=t.id) AS replies FROM app_support_tickets t JOIN businesses b ON b.id=t.business_id JOIN app_users u ON u.id=t.created_by WHERE NOT EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.action='legal.request' AND a.entity_id=t.id::text) ORDER BY t.updated_at DESC LIMIT 200`
          : await sql`SELECT t.*,b.name AS business_name,u.name AS creator_name,(SELECT COALESCE(json_agg(json_build_object('id',r.id,'message',r.message,'is_admin',r.is_admin,'created_at',r.created_at,'author_name',au.name) ORDER BY r.created_at),'[]'::json) FROM app_support_replies r JOIN app_users au ON au.id=r.author_user_id WHERE r.ticket_id=t.id) AS replies FROM app_support_tickets t JOIN businesses b ON b.id=t.business_id JOIN app_users u ON u.id=t.created_by WHERE t.business_id=${user.business_id} AND NOT EXISTS (SELECT 1 FROM app_audit_logs a WHERE a.action='legal.request' AND a.entity_id=t.id::text) ORDER BY t.updated_at DESC LIMIT 100`;
        return send(res,200,{tickets:rows});
      }
      if(req.method==='POST'){
        if(user.is_platform_admin===true||!user.business_id)return send(res,403,{error:'Solo las cuentas de negocio pueden crear solicitudes.'});
        const input=body(req),subject=String(input.subject||'').trim().slice(0,120),message=String(input.message||'').trim().slice(0,3000);
        if(!subject||!message)return send(res,400,{error:'Completá el asunto y el mensaje.'});
        const rows=await sql`INSERT INTO app_support_tickets(business_id,created_by,subject,message) VALUES(${user.business_id},${user.id},${subject},${message}) RETURNING id`;
        await notifyPlatformAdmins(user.business_id,'system_activity','Nueva solicitud de soporte','El negocio '+String(user.business_name||'')+' envió una solicitud: '+subject);
        return send(res,201,{ticket:rows[0]});
      }
      if(req.method==='PATCH'){
        if(user.is_platform_admin!==true)return send(res,403,{error:'Solo el administrador puede cambiar el estado.'});
        const input=body(req),id=String(input.id||''),status=String(input.status||'');
        if(!['open','in_progress','resolved','closed'].includes(status))return send(res,400,{error:'Estado no válido.'});
        const rows=await sql`UPDATE app_support_tickets SET status=${status},updated_at=NOW() WHERE id=${id} AND NOT EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.action='legal.request' AND a.entity_id=${id}::text) RETURNING *`;
        if(!rows.length)return send(res,404,{error:'Solicitud no encontrada.'});
        return send(res,200,{ticket:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/support/tickets/reply'){
      const user=await authenticated(req,res,false);if(!user)return;
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),ticketId=String(input.ticketId||''),message=String(input.message||'').trim().slice(0,3000);
      if(!ticketId||!message)return send(res,400,{error:'Falta la solicitud o el mensaje.'});
      const sql=db();
      const tickets=user.is_platform_admin===true
        ? await sql`SELECT id FROM app_support_tickets WHERE id=${ticketId} AND NOT EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.action='legal.request' AND a.entity_id=${ticketId}::text)`
        : await sql`SELECT id FROM app_support_tickets WHERE id=${ticketId} AND business_id=${user.business_id} AND NOT EXISTS (SELECT 1 FROM app_audit_logs a WHERE a.action='legal.request' AND a.entity_id=${ticketId}::text)`;
      if(!tickets.length)return send(res,404,{error:'Solicitud no encontrada.'});
      const rows=await sql`INSERT INTO app_support_replies(ticket_id,author_user_id,message,is_admin) VALUES(${ticketId},${user.id},${message},${user.is_platform_admin===true}) RETURNING *`;
      await sql`UPDATE app_support_tickets SET updated_at=NOW(),status=CASE WHEN ${user.is_platform_admin===true}::boolean AND status='open' THEN 'in_progress' ELSE status END WHERE id=${ticketId}`;
      return send(res,201,{reply:rows[0]});
    }
    // Personal sessions are independent of business device-license registrations.
    if(path==='/api/auth/sessions'){
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false,true);if(!user)return;
      const rows=await db()`SELECT public.app_personal_session_list(${personalSessionHash(cookie(req))},${Number(user.session_version||0)}::integer) AS sessions`;
      if(!Array.isArray(rows[0]?.sessions))return send(res,401,{error:'La sesión ya no está activa.'});
      return send(res,200,{sessions:rows[0].sessions});
    }
    if(path==='/api/auth/revoke-session'){
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false,true);if(!user)return;
      const input=body(req),id=String(input.sessionId||''),password=input.currentPassword;
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)||typeof password!=='string'||!password||password.length>200)return send(res,400,{error:'Seleccioná una sesión válida y confirmá tu contraseña.'});
      const sql=db(),current=await sql`SELECT password_hash FROM app_users WHERE id=${user.id} AND active=TRUE LIMIT 1`;
      if(!current.length||!(await verifyPassword(password,current[0].password_hash)))return send(res,403,{code:'CURRENT_PASSWORD_INCORRECT',error:'La contraseña actual no coincide.'});
      const rows=await sql`SELECT public.app_personal_session_revoke(${id}::uuid,${personalSessionHash(cookie(req))},${Number(user.session_version||0)}::integer) AS revoked`;
      if(rows[0]?.revoked!==true)return send(res,409,{error:'No se encontró otra sesión activa de tu cuenta. Actualizá la lista.'});
      return send(res,200,{ok:true,message:'Sesión seleccionada cerrada.'});
    }
    // Personal device history uses the existing business-license registry. No
    // account may enumerate another account's devices through this endpoint.
    if(path==='/api/auth/devices'){
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      const limited=user.is_platform_admin!==true && Number.isInteger(Number(user.device_limit)) && Number(user.device_limit)>0;
      if(user.is_platform_admin===true||!user.business_id)return send(res,200,{devices:[],tracking:'platform',limit:null});
      const token=deviceTokenCookie(req);
      const currentHash=token&&/^[A-Za-z0-9_-]{40,100}$/.test(token)?crypto.createHash('sha256').update(token).digest('hex'):'';
      const rows=await db()`SELECT id,label,first_seen_at,last_seen_at,revoked_at,
        (revoked_at IS NULL) AS active,(device_hash=${currentHash}) AS is_current
        FROM app_device_registrations
        WHERE business_id=${user.business_id} AND user_id=${user.id}
        ORDER BY (device_hash=${currentHash}) DESC,revoked_at NULLS FIRST,last_seen_at DESC LIMIT 100`;
      return send(res,200,{devices:rows.map(({id,label,first_seen_at,last_seen_at,revoked_at,active,is_current})=>({id,label,first_seen_at,last_seen_at,revoked_at,active,is_current})),tracking:limited?'limited':'unlimited',limit:limited?Number(user.device_limit):null});
    }
    if(path==='/api/business/devices'){
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||!user.business_id||user.role!=='admin')return send(res,403,{error:'Solo el dueño del negocio puede administrar los dispositivos.'});
      const sql=db();
      if(req.method==='GET'){
        const token=deviceTokenCookie(req);
        const currentHash=token?crypto.createHash('sha256').update(token).digest('hex'):'';
        const rows=await sql`SELECT id,label,first_seen_at,last_seen_at,revoked_at,
          (revoked_at IS NULL) AS active,(device_hash=${currentHash}) AS is_current
          FROM app_device_registrations
          WHERE business_id=${user.business_id}
          ORDER BY revoked_at NULLS FIRST,last_seen_at DESC LIMIT 100`;
        const license=await sql`SELECT device_limit FROM app_licenses
          WHERE business_id=${user.business_id}
            AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem'}))
          ORDER BY (status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) DESC,created_at DESC LIMIT 1`;
        return send(res,200,{devices:rows,limit:license[0]?.device_limit??null,active:rows.filter(x=>!x.revoked_at).length});
      }
      if(req.method==='POST'){
        const id=String(body(req).deviceId||'');
        if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return send(res,400,{error:'Seleccioná un dispositivo válido.'});
        const currentToken=deviceTokenCookie(req);
        const currentHash=currentToken?crypto.createHash('sha256').update(currentToken).digest('hex'):'';
        const rows=await sql`UPDATE app_device_registrations
          SET revoked_at=NOW()
          WHERE id=${id} AND business_id=${user.business_id} AND revoked_at IS NULL
            AND (${currentHash}='' OR device_hash<>${currentHash})
          RETURNING id,label`;
        if(!rows.length)return send(res,404,{error:'No se encontró el dispositivo, ya estaba revocado o corresponde a esta sesión.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          VALUES(${user.business_id},${user.id},'device.revoked','device',${id},${JSON.stringify({label:rows[0].label})}::jsonb)`;
        return send(res,200,{ok:true,message:'Dispositivo revocado. Ya no podrá iniciar sesión con ese dispositivo.',device:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/subscription'||path==='/api/subscription-proof'||['/api/admin/subscription-manual','/api/admin/subscription-requests','/api/admin/subscription-instructions','/api/admin/subscription-proof'].includes(path))return await require('../lib/subscriptions').route(path,req,res,{send,authenticated,db,body,notifyPlatformAdmins,notifyAdminEmail,url:new URL(req.url,'https://localhost')});
    if(path==='/api/license/info'){
      const user=await authenticated(req,res,false,true);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!user.business_id)return send(res,403,{error:'Esta información está disponible desde una cuenta vinculada a un negocio.'});
      const sql=db();
      const licenseSystem=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
      const rows=await sql`SELECT l.license_code,l.system_name,l.plan,l.configuration_plan,
        CASE WHEN l.status='active' AND l.expires_at<CURRENT_DATE THEN 'expired' ELSE l.status END AS effective_status,
        l.sold_at::text AS sold_at,l.created_at,COALESCE(l.expires_at,CASE WHEN l.is_trial=TRUE AND l.trial_started_at IS NOT NULL THEN (l.trial_started_at::date+GREATEST(COALESCE(l.trial_days,0),1))::date WHEN l.billing_cycle IS DISTINCT FROM 'permanent' AND l.monthly_amount>0 THEN (COALESCE(l.sold_at::date,l.created_at::date)+INTERVAL '1 month')::date ELSE NULL END)::text AS expires_at,COALESCE(l.sold_at::date,l.trial_started_at::date,l.created_at::date)::text AS license_start_date,l.setup_amount,l.configuration_amount,l.monthly_amount,l.annual_amount,l.billing_cycle,l.billing_term_years,l.billing_day,
        l.contract_reference,l.is_trial,l.trial_started_at,l.trial_days,l.device_limit,l.user_limit,l.modules,
        EXISTS(SELECT 1 FROM app_support_tickets t WHERE t.business_id=l.business_id AND t.subject='Solicitud de activación de licencia' AND t.status IN ('open','in_progress')) AS activation_requested
        FROM app_licenses l
        WHERE l.business_id=${user.business_id} AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${licenseSystem}))
        ORDER BY (l.id=(SELECT verified_license_id FROM app_users WHERE id=${user.id} AND business_id=${user.business_id})) DESC,(l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC
        LIMIT 1`;
      if(!rows.length)return send(res,404,{error:'No encontramos una licencia asociada a este negocio. Contactá al administrador.'});
      const license=rows[0];
      return send(res,200,{license:{...license,is_trial:license.is_trial===true||license.is_trial==='true',days_remaining:license.expires_at?Math.max(0,Math.ceil((Date.parse(String(license.expires_at).slice(0,10)+'T00:00:00Z')-Date.parse(new Date().toISOString().slice(0,10)+'T00:00:00Z'))/86400000)):null}});
    }
    if(path==='/api/license/verify-code'){
      const user=await authenticated(req,res,false,true);if(!user)return;
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(user.is_platform_admin===true||user.role!=='admin'||!user.business_id)return send(res,403,{error:'Esta verificación está disponible únicamente para cuentas de negocio.'});
      const code=String(body(req).licenseCode||'').trim().toUpperCase();
      if(!/^MTS-[A-Z0-9]+-[A-F0-9]{6}$/.test(code))return send(res,400,{error:'Ingresá un código de licencia válido.'});
      const sql=db(),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
      const rows=await sql`SELECT id,license_code,system_name,plan,status,expires_at,setup_amount,configuration_plan,configuration_amount,monthly_amount,billing_day,user_limit,device_limit,modules,is_trial
        FROM app_licenses WHERE business_id=${user.business_id} AND UPPER(license_code)=${code} AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${system})) LIMIT 1`;
      if(!rows.length)return send(res,404,{error:'El código no corresponde a una licencia de este negocio. Verificá el código con el administrador.'});
      const license=rows[0];
      if(license.status!=='active')return send(res,409,{error:'El código es correcto, pero la licencia todavía no está activa. Contactá al administrador.'});
      if(license.expires_at&&license.expires_at<new Date().toISOString().slice(0,10))return send(res,409,{error:'La licencia está vencida. Contactá al administrador para renovarla.'});
      await sql`UPDATE app_users SET verified_license_id=${license.id} WHERE id=${user.id} AND business_id=${user.business_id}`;
      await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${user.business_id},${user.id},'license.code_verified','license',${license.id},${JSON.stringify({license_code:license.license_code})}::jsonb)`;
      return send(res,200,{verified:true,message:'Licencia verificada correctamente.',license});
    }
    if(path==='/api/license/activation-request'){
      const user=await authenticated(req,res,false,true);if(!user)return;
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(user.is_platform_admin===true||user.role!=='admin'||!user.business_id)return send(res,403,{error:'Esta acción está disponible únicamente para cuentas de negocio.'});
      const sql=db(),licenseSystem=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
      const licenses=await sql`SELECT id,is_trial FROM app_licenses WHERE business_id=${user.business_id} AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${licenseSystem})) ORDER BY (status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) DESC,created_at DESC LIMIT 1`;
      if(!licenses.length)return send(res,404,{error:'No encontramos una prueba o licencia asociada a este negocio.'});
      if(licenses[0].is_trial!==true)return send(res,409,{error:'Este negocio ya tiene una licencia contratada.'});
      const {version,acceptance}=require('../lib/legal-py');
      if(body(req).accepted!==true||body(req).version!==version)return send(res,400,{error:'Revisá y aceptá las condiciones actuales antes de solicitar la activación.'});
      const subject='Solicitud de activación de licencia';
      const existing=await sql`SELECT id FROM app_support_tickets WHERE business_id=${user.business_id} AND subject=${subject} AND status IN ('open','in_progress') ORDER BY created_at DESC LIMIT 1`;
      const alreadyRequested=existing.length>0;
      const tickets=alreadyRequested?existing:await sql`INSERT INTO app_support_tickets(business_id,created_by,subject,message) VALUES(${user.business_id},${user.id},${subject},'El negocio solicita convertir su prueba gratuita en una licencia contratada. Contactar para coordinar plan, condiciones y activación comercial.') RETURNING id`;
      const ticketId=tickets[0].id;
      await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
        VALUES(${user.business_id},${user.id},'legal.accepted','license',${licenses[0].id},${JSON.stringify({version,acceptance,step:'Solicitud de activación',ticketId})}::jsonb)`;
      const businessRows=await sql`SELECT name FROM businesses WHERE id=${user.business_id} LIMIT 1`;
      const businessName=String(businessRows[0]?.name||'Un negocio').trim();
      const clientTitle='Solicitud de activación recibida';
      const clientMessage='Recibimos tu solicitud de activación de licencia. El administrador se pondrá en contacto para coordinar el plan y las condiciones. Podés consultar el estado desde Soporte.';
      await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
        SELECT ${user.business_id},${user.id},'license_update',${clientTitle},${clientMessage}
        WHERE NOT EXISTS(SELECT 1 FROM app_notifications WHERE user_id=${user.id} AND type='license_update' AND title=${clientTitle} AND message=${clientMessage} AND created_at>NOW()-INTERVAL '10 minutes')`;
      const adminTitle='Solicitud de activación de licencia';
      const adminMessage='El negocio '+businessName+' solicitó convertir su prueba gratuita en una licencia contratada. Revisá la solicitud en Soporte.';
      await notifyPlatformAdmins(user.business_id,'system_activity',adminTitle,adminMessage,10);
      return send(res,alreadyRequested?200:201,{requested:true,alreadyRequested,ticketId});
    }
    if(path==='/api/admin/license-settings'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT trial_enabled,trial_days,device_limit,activation_mode,currency_mode,billing_mode FROM app_license_settings WHERE setting_key='default' LIMIT 1`;
        const row=rows[0]||{trial_enabled:true,trial_days:15,device_limit:5,activation_mode:'manual',currency_mode:'both',billing_mode:'both'};
        return send(res,200,{settings:{trialEnabled:row.trial_enabled===true,trialDays:Number(row.trial_days||15),deviceLimit:row.device_limit===null?null:Number(row.device_limit),activationMode:row.activation_mode,currencyMode:row.currency_mode,billingMode:row.billing_mode}});
      }
      if(req.method==='PUT'){
        const input=body(req),trialEnabled=input.trialEnabled===true,trialDays=Number(input.trialDays),deviceLimit=input.deviceLimit===null?null:Number(input.deviceLimit);
        if(!Number.isInteger(trialDays)||trialDays<1||trialDays>90||!(deviceLimit===null||(Number.isInteger(deviceLimit)&&deviceLimit>=1&&deviceLimit<=100)))return send(res,400,{error:'La duración debe ser de 1 a 90 días y el límite de dispositivos de 1 a 100 (o sin límite).'});
        const rows=await sql`INSERT INTO app_license_settings(setting_key,trial_enabled,trial_days,device_limit,updated_by,updated_at) VALUES('default',${trialEnabled},${trialDays},${deviceLimit},${admin.id},NOW()) ON CONFLICT(setting_key) DO UPDATE SET trial_enabled=EXCLUDED.trial_enabled,trial_days=EXCLUDED.trial_days,device_limit=EXCLUDED.device_limit,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING trial_enabled,trial_days,device_limit,activation_mode,currency_mode,billing_mode`;
        const row=rows[0];return send(res,200,{settings:{trialEnabled:row.trial_enabled===true,trialDays:Number(row.trial_days),deviceLimit:row.device_limit===null?null:Number(row.device_limit),activationMode:row.activation_mode,currencyMode:row.currency_mode,billingMode:row.billing_mode}});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/business-trial'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),businessId=String(input.businessId||''),plan=String(input.plan||'basic');
      if(!/^[0-9a-f-]{36}$/i.test(businessId)||!['basic','professional','enterprise'].includes(plan))return send(res,400,{error:'Seleccioná un negocio y un plan válidos.'});
      if(input.trialOptInConfirmed!==true)return send(res,400,{code:'TRIAL_CONSENT_REQUIRED',error:'Confirmá expresamente que querés iniciar la prueba gratuita.'});
      const sql=db(),systemName=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
      const plans=await sql`SELECT modules FROM app_license_plan_settings WHERE plan_key=${plan} LIMIT 1`;
      const planModules=[...new Set((Array.isArray(plans[0]?.modules)?plans[0].modules:[]).map(String))];
      if(!planModules.length)return send(res,409,{error:'El plan seleccionado no tiene módulos configurados.'});
      const valid=await sql`SELECT module_key FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='core' AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(planModules)}::jsonb))`;
      if(valid.length!==planModules.length)return send(res,409,{error:'El plan contiene módulos que no están disponibles para la prueba.'});
      if(input.trialAdditionalModules!==undefined&&(!Array.isArray(input.trialAdditionalModules)||input.trialAdditionalModules.length>50||input.trialAdditionalModules.some(key=>typeof key!=='string'||!/^[a-z_]{1,60}$/.test(key))))return send(res,400,{error:'Seleccioná módulos adicionales de prueba válidos.'});
      const extras=[...new Set(input.trialAdditionalModules||[])];
      if(extras.some(key=>planModules.includes(key)))return send(res,400,{error:'Un módulo adicional ya está incluido en el plan de prueba.'});
      const availableExtras=extras.length?await sql`SELECT module_key FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode IN ('core','addon') AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(extras)}::jsonb))`:[];
      if(availableExtras.length!==extras.length||extras.some(key=>!availableExtras.some(row=>row.module_key===key)))return send(res,400,{error:'Uno o más módulos adicionales no están disponibles para probar.'});
      const modules=[...planModules,...extras];
      if(modules.some(key=>['sales','inventory','purchases','recipes','production'].includes(key))&&!modules.includes('products'))return send(res,409,{error:'El plan requiere Productos y costos.'});
      if(modules.includes('users')&&!modules.includes('employees'))return send(res,409,{error:'El plan requiere Empleados y pagos para gestionar usuarios.'});
      if(modules.includes('delivery')&&!['products','sales','inventory','cash'].every(key=>modules.includes(key)))return send(res,400,{error:'Para probar pedidos y catálogo, incluí también Productos y costos, Ventas, Inventario y Caja.'});
      const code='TRIAL-'+crypto.randomBytes(8).toString('hex').toUpperCase();
      const [,rows]=await sql.transaction([
        sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-license:' || ${businessId}::text,0))`,
        sql`WITH trial_context AS MATERIALIZED (
          SELECT b.id,b.active,
            NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) AS available,
            EXISTS(SELECT 1 FROM app_business_config bc WHERE bc.business_id=b.id) AS has_configuration,
            COALESCE((SELECT trial_enabled FROM app_license_settings WHERE setting_key='default'),TRUE) AS trial_enabled,
            COALESCE((SELECT trial_days FROM app_license_settings WHERE setting_key='default'),15) AS trial_days,
            CASE WHEN EXISTS(SELECT 1 FROM app_license_settings WHERE setting_key='default') THEN (SELECT device_limit FROM app_license_settings WHERE setting_key='default') ELSE 5 END AS device_limit,
            EXISTS(SELECT 1 FROM app_licenses l WHERE l.business_id=b.id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${systemName})) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) AS active_license,
            (EXISTS(SELECT 1 FROM app_licenses l WHERE l.business_id=b.id AND (l.is_trial=TRUE OR l.trial_started_at IS NOT NULL))
              OR EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.business_id=b.id AND (a.action='license.trial_started' OR (a.action='business.created' AND a.details->>'trialLicense'='true')))) AS previous_trial,
            (SELECT COUNT(*)::int FROM app_users u WHERE u.business_id=b.id AND u.active=TRUE AND u.is_platform_admin=FALSE AND u.role IN ('employee','supervisor')) AS active_staff
          FROM businesses b WHERE b.id=${businessId}
        ), trial_started AS (
          INSERT INTO app_licenses(business_id,license_code,system_name,plan,status,sold_at,expires_at,setup_amount,monthly_amount,billing_day,user_limit,device_limit,created_by,is_trial,trial_started_at,trial_days,modules)
          SELECT id,${code},${systemName},${plan},'active',CURRENT_DATE,CURRENT_DATE+trial_days,0,0,1,10,device_limit,${admin.id},TRUE,NOW(),trial_days,${JSON.stringify(modules)}::jsonb
          FROM trial_context WHERE active AND available AND has_configuration AND trial_enabled AND NOT active_license AND NOT previous_trial AND active_staff<=10
          RETURNING *
        ), configured AS (
          UPDATE app_business_config bc SET modules=started.modules,updated_by=${admin.id},updated_at=NOW()
          FROM trial_started started WHERE bc.business_id=started.business_id RETURNING bc.business_id
        ), audited AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT business_id,${admin.id},'license.trial_started','license',id::text,
            jsonb_build_object('plan',plan,'trialDays',trial_days,'deviceLimit',device_limit,'consentConfirmed',TRUE,'modules',modules)
          FROM trial_started RETURNING id
        ) SELECT trial_context.*,(SELECT row_to_json(trial_started) FROM trial_started) AS license FROM trial_context`
      ]);
      const result=rows[0];
      if(!result||!result.available)return send(res,404,{error:'El negocio no existe o está en la papelera.'});
      if(!result.active)return send(res,409,{code:'BUSINESS_INACTIVE',error:'Reactivá el negocio antes de iniciar una prueba.'});
      if(!result.has_configuration)return send(res,409,{error:'Completá la configuración del negocio antes de iniciar la prueba.'});
      if(!result.trial_enabled)return send(res,409,{code:'TRIAL_DISABLED',error:'Las pruebas gratuitas están deshabilitadas en la configuración global.'});
      if(result.active_license)return send(res,409,{code:'ACTIVE_LICENSE_EXISTS',error:'El negocio ya tiene una licencia vigente. No se inició otra prueba.'});
      if(result.previous_trial)return send(res,409,{code:'TRIAL_ALREADY_USED',error:'Este negocio ya utilizó su prueba gratuita. Convertí la prueba existente o registrá una licencia comercial.'});
      if(Number(result.active_staff)>10)return send(res,409,{code:'TRIAL_USER_LIMIT',error:'La prueba admite hasta 10 empleados o supervisores activos. Revisá los usuarios antes de iniciarla.'});
      if(!result.license)return send(res,409,{error:'No se pudo iniciar la prueba. Actualizá la lista e intentá nuevamente.'});
      await notifyAdminEmail('trial_started',result.license.id);
      return send(res,201,{license:result.license,trialStarted:true});
    }
    if(path==='/api/admin/catalog-permission'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(!['GET','PATCH'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const input=requestMethod==='PATCH'?body(req):{};
      const businessId=String(requestMethod==='GET'?req.query?.businessId||'':input.businessId||'').toLowerCase();
      if(!catalogOrders.UUID.test(businessId)||(requestMethod==='PATCH'&&typeof input.enabled!=='boolean'))return send(res,400,{error:'Revisá el negocio y el permiso del catálogo.'});
      let rows;
      try{rows=await db()`SELECT public.app_catalog_permission_admin(${businessId}::uuid,${requestMethod==='PATCH'?input.enabled:null}::boolean) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'La configuración independiente del catálogo requiere la migración 137.'});throw error;}
      const result=rows[0]?.result;
      if(!result||result.error)return send(res,result?.error==='forbidden'?403:404,{error:'No se pudo consultar o modificar el catálogo de este negocio.'});
      if(requestMethod==='PATCH'){
        try{await db()`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${businessId},${admin.id},'catalog.permission_updated','business',${businessId},${JSON.stringify({enabled:result.enabled})}::jsonb)`;}
        catch(error){console.warn('Catalog permission audit unavailable',String(error.code||'unknown'));}
      }
      return send(res,200,result);
    }
    if(path==='/api/admin/business-license'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const businessId=String(req.query?.businessId||'');
        if(!/^[0-9a-f-]{36}$/i.test(businessId))return send(res,400,{error:'Negocio no válido.'});
        const rows=await sql`SELECT id,business_id,license_code,system_name,plan,status,to_char(expires_at,'YYYY-MM-DD') AS expires_at,setup_amount,configuration_plan,configuration_amount,monthly_amount,annual_amount,billing_cycle,billing_term_years,billing_day,user_limit,device_limit,modules,is_trial,created_at,updated_at FROM app_licenses WHERE business_id=${businessId} AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)) DESC,created_at DESC LIMIT 1`;
        if(!rows.length)return send(res,404,{error:'Este negocio todavía no tiene una licencia registrada. Creá la licencia desde Licencias y ventas.'});
        return send(res,200,{license:rows[0]});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||''),plan=String(input.plan||''),status=String(input.status||''),setup=Number(input.setupAmount),monthly=Number(input.monthlyAmount),configurationPlan=input.configurationPlan===null||input.configurationPlan===''?null:String(input.configurationPlan),billingDay=Number(input.billingDay),userLimit=input.userLimit===''||input.userLimit===null?null:Number(input.userLimit),deviceLimit=input.deviceLimit===''||input.deviceLimit===null?null:Number(input.deviceLimit);
        if(!/^[0-9a-f-]{36}$/i.test(id)||!['basic','professional','enterprise'].includes(plan)||!['pending','active','suspended','cancelled'].includes(status)||!Number.isFinite(setup)||setup<0||!Number.isFinite(monthly)||monthly<0||(configurationPlan!==null&&!['basic','professional','enterprise'].includes(configurationPlan))||!Number.isInteger(billingDay)||billingDay<1||billingDay>28||!(userLimit===null||(Number.isInteger(userLimit)&&userLimit>=1&&userLimit<=500))||!(deviceLimit===null||(Number.isInteger(deviceLimit)&&deviceLimit>=1&&deviceLimit<=100)))return send(res,400,{error:'Revisá el plan, estado, configuración inicial, importes, fecha y límites de la licencia.'});
        const configRows=configurationPlan?await sql`SELECT configuration_amount FROM app_license_plan_settings WHERE plan_key=${configurationPlan} LIMIT 1`:[];
        if(configurationPlan&&!configRows.length)return send(res,400,{error:'El nivel de configuración seleccionado no existe.'});
        const configurationAmount=configurationPlan?Number(configRows[0].configuration_amount||0):0;
        const annualAmount=input.annualAmount==null?null:Number(input.annualAmount);
        if(annualAmount!==null&&(!Number.isSafeInteger(annualAmount)||annualAmount<0||annualAmount>1000000000))return send(res,400,{error:'Importe anual inválido.'});
        const current=await sql`SELECT id,business_id,license_code,modules,is_trial,billing_cycle FROM app_licenses WHERE id=${id} LIMIT 1`;
        if(!current.length)return send(res,404,{error:'Licencia no encontrada.'});
        if(current[0].is_trial===true)return send(res,409,{code:'TRIAL_CONVERSION_REQUIRED',error:'Usá Convertir prueba para registrar las condiciones comerciales y conservar los datos del negocio.'});
        if((current[0].billing_cycle==='annual'&&monthly!==0)||(annualAmount!==null&&current[0].billing_cycle!=='annual'))return send(res,409,{error:'El importe debe respetar la modalidad de facturación contratada.'});
        const configured=await sql`SELECT modules FROM app_business_config WHERE business_id=${current[0].business_id} LIMIT 1`;
        const requestedModules=Array.isArray(input.modules)?[...new Set(input.modules.map(value=>String(value).trim()).filter(Boolean))]:null;
        const authorizedModules=requestedModules|| (Array.isArray(current[0].modules)?current[0].modules:(Array.isArray(configured[0]?.modules)?configured[0].modules:[]));
        if(!authorizedModules.length||authorizedModules.length>50)return send(res,400,{error:'Seleccioná al menos un módulo válido.'});
        const validModules=await sql`SELECT module_key FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(authorizedModules)}::jsonb))`;
        if(validModules.length!==authorizedModules.length)return send(res,400,{error:'Uno o más módulos no están disponibles o todavía no están implementados.'});
        if(authorizedModules.some(key=>['sales','inventory','purchases','recipes','production'].includes(key))&&!authorizedModules.includes('products'))return send(res,400,{error:'Ventas, inventario, compras y producción requieren Productos y costos.'});
        if(authorizedModules.includes('users')&&!authorizedModules.includes('employees'))return send(res,400,{error:'La gestión de usuarios requiere Empleados y pagos.'});
        const [,rows]=await sql.transaction([
          sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-license:' || ${String(current[0].business_id)}::text,0))`,
          sql`WITH edit_context AS MATERIALIZED (
            SELECT l.*,
              EXISTS(SELECT 1 FROM app_business_config bc WHERE bc.business_id=l.business_id) AS has_configuration,
              EXISTS(SELECT 1 FROM businesses b WHERE b.id=l.business_id AND b.active=TRUE AND NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)) AS business_active,
              EXISTS(SELECT 1 FROM app_licenses other WHERE other.business_id=l.business_id AND other.id<>l.id AND LOWER(BTRIM(other.system_name))=LOWER(BTRIM(l.system_name)) AND other.status='active' AND (other.expires_at IS NULL OR other.expires_at>=CURRENT_DATE)) AS other_active,
              COALESCE(l.expires_at<CURRENT_DATE,FALSE) AS expired
            FROM app_licenses l WHERE l.id=${id}
          ), editable AS (
            SELECT * FROM edit_context WHERE NOT is_trial AND has_configuration AND (${status!=='active'}::boolean OR (business_active AND NOT other_active AND NOT expired))
          ), config_updated AS (
          UPDATE app_business_config bc SET modules=${JSON.stringify(authorizedModules)}::jsonb,updated_by=${admin.id},updated_at=NOW()
          FROM editable WHERE bc.business_id=editable.business_id RETURNING bc.business_id
        ), license_updated AS (
          UPDATE app_licenses SET plan=${plan},status=${status},setup_amount=${setup},configuration_plan=${configurationPlan},configuration_amount=${configurationAmount},monthly_amount=CASE WHEN billing_cycle='annual' THEN 0 ELSE ${monthly} END,annual_amount=CASE WHEN billing_cycle='annual' THEN COALESCE(${annualAmount}::numeric,annual_amount) ELSE annual_amount END,billing_day=${billingDay},user_limit=${userLimit},device_limit=${deviceLimit},modules=${JSON.stringify(authorizedModules)}::jsonb,updated_at=NOW()
          WHERE id=${id} AND business_id IN (SELECT business_id FROM config_updated)
          RETURNING id,business_id,license_code,system_name,plan,status,sold_at,created_at,expires_at,setup_amount,configuration_amount,monthly_amount,annual_amount,billing_cycle,billing_term_years,billing_day,user_limit,device_limit,modules,is_trial,updated_at
        ), audited AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT business_id,${admin.id},'license.updated_by_business','license',id::text,${JSON.stringify({plan,status,setup_amount:setup,configuration_plan:configurationPlan,configuration_amount:configurationAmount,monthly_amount:monthly,annual_amount:annualAmount,user_limit:userLimit,device_limit:deviceLimit,modules:authorizedModules,is_trial:false})}::jsonb FROM license_updated RETURNING id
        ), notified AS (
          INSERT INTO app_notifications(business_id,user_id,type,title,message)
          SELECT l.business_id,u.id,'license_update','Licencia actualizada','El administrador actualizó tu plan o las condiciones de tu licencia. Consultá el apartado Info para ver los nuevos datos.' FROM license_updated l JOIN app_users u ON u.business_id=l.business_id AND u.active=TRUE AND u.role IN ('admin','supervisor') RETURNING id
        ) SELECT edit_context.is_trial,edit_context.has_configuration,edit_context.business_active,edit_context.other_active,edit_context.expired,(SELECT row_to_json(license_updated) FROM license_updated) AS license FROM edit_context`
        ]);
        const result=rows[0];
        if(!result)return send(res,404,{error:'Licencia no encontrada.'});
        if(result.is_trial)return send(res,409,{code:'TRIAL_CONVERSION_REQUIRED',error:'Usá Convertir prueba para contratar una licencia comercial.'});
        if(status==='active'&&!result.business_active)return send(res,409,{code:'BUSINESS_INACTIVE',error:'Reactivá el negocio antes de activar su licencia.'});
        if(status==='active'&&result.other_active)return send(res,409,{code:'ACTIVE_LICENSE_EXISTS',error:'El negocio ya tiene otra licencia vigente.'});
        if(status==='active'&&result.expired)return send(res,409,{code:'LICENSE_EXPIRED',error:'La licencia venció. Usá Renovar para establecer una nueva duración.'});
        if(!result.license)return send(res,409,{error:'No se pudieron guardar juntos los módulos y la licencia. Revisá la configuración del negocio.'});
        await notifyAdminEmail('license_updated');
        return send(res,200,{license:result.license,updated:true});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/price-catalog'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        await sql`INSERT INTO app_commercial_other_prices(concept_key,title,price,billing_mode,active) VALUES ('support','Soporte técnico',0,'monthly',TRUE),('updates','Actualizaciones y mejoras',0,'monthly',TRUE) ON CONFLICT(concept_key) DO NOTHING`;
        const [plans,modules,otherConcepts]=await Promise.all([
          sql`SELECT plan_key,display_name,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices,updated_at FROM app_license_plan_settings ORDER BY CASE plan_key WHEN 'basic' THEN 1 WHEN 'professional' THEN 2 ELSE 3 END`,
          sql`SELECT module_key,title,category,description,implemented,active,commercial_mode,monthly_price,setup_price,sort_order FROM app_module_catalog ORDER BY sort_order,title`,
          sql`SELECT concept_key,title,price,billing_mode,active FROM app_commercial_other_prices ORDER BY concept_key`
        ]);
        return send(res,200,{plans,modules,otherConcepts});
      }
      if(req.method==='PUT'){
        const input=body(req),plans=Array.isArray(input.plans)?input.plans:[],modules=Array.isArray(input.modules)?input.modules:[],otherConcepts=Array.isArray(input.otherConcepts)?input.otherConcepts:[];
        const keys=['basic','professional','enterprise'];
        if(plans.length!==3||new Set(plans.map(x=>String(x.planKey||''))).size!==3||!keys.every(k=>plans.some(x=>x.planKey===k)))return send(res,400,{error:'Deben enviarse los tres planes.'});
        if(!modules.length||modules.length>100||new Set(modules.map(x=>String(x.moduleKey||''))).size!==modules.length)return send(res,400,{error:'Revisá la lista de módulos.'});
        const ps=plans.map(p=>({plan_key:String(p.planKey),setup_amount:Number(p.setupAmount),configuration_amount:Number(p.configurationAmount??0),monthly_amount:Number(p.monthlyAmount),annual_discount_percent:Number(p.annualDiscountPercent??15),permanent_price:Number(p.permanentPrice??0),full_sale_price:Number(p.fullSalePrice??0)}));
        if(ps.some(p=>[p.setup_amount,p.configuration_amount,p.monthly_amount,p.annual_discount_percent,p.permanent_price,p.full_sale_price].some(v=>!Number.isFinite(v)||v<0||v>1000000000)||p.annual_discount_percent>100))return send(res,400,{error:'Los importes no son válidos.'});
        const ms=modules.map(m=>({module_key:String(m.moduleKey||'').trim(),monthly_price:Number(m.monthlyPrice),setup_price:Number(m.setupPrice)}));
        if(ms.some(m=>!m.module_key||![m.monthly_price,m.setup_price].every(v=>Number.isFinite(v)&&v>=0&&v<=1000000000)))return send(res,400,{error:'Revisá los precios de cada módulo.'});
        const allowedConcepts=['exclusive_development','hosting','maintenance','special_installation','support','updates'];
        const oc=otherConcepts.map(x=>({concept_key:String(x.conceptKey||''),title:String(x.title||'').trim().slice(0,100),price:Number(x.price),billing_mode:String(x.billingMode||'one_time'),active:x.active===true}));
        if(oc.length!==allowedConcepts.length||new Set(oc.map(x=>x.concept_key)).size!==allowedConcepts.length||!allowedConcepts.every(k=>oc.some(x=>x.concept_key===k))||oc.some(x=>!x.title||!Number.isFinite(x.price)||x.price<0||x.price>1000000000||!['one_time','monthly','quote'].includes(x.billing_mode)))return send(res,400,{error:'Revisá los otros conceptos comerciales.'});
        const [ep,em]=await Promise.all([
          sql`SELECT plan_key FROM app_license_plan_settings WHERE plan_key IN ('basic','professional','enterprise')`,
          sql`SELECT module_key,implemented,monthly_price,setup_price FROM app_module_catalog WHERE module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(ms.map(x=>x.module_key))}::jsonb))`
        ]);
        if(ep.length!==3)return send(res,409,{error:'Falta configurar uno de los planes.'});
        if(em.length!==ms.length)return send(res,400,{error:'La lista contiene módulos desconocidos.'});
        const currentModules=new Map(em.map(x=>[x.module_key,x]));
        if(ms.some(x=>invalidUnimplementedPrice(x,currentModules.get(x.module_key))))return send(res,409,{error:'No se pueden asignar precios a módulos no implementados.'});
        const priceMap=Object.fromEntries(ms.map(x=>[x.module_key,{monthly:x.monthly_price,setup:x.setup_price}]));
        const normalizedPlans=ps.map(p=>({...p,module_prices:priceMap}));
        const [oldPlans,oldModules,oldOther]=await Promise.all([
          sql`SELECT plan_key,setup_amount,configuration_amount,monthly_amount,annual_discount_percent,permanent_price,full_sale_price,module_prices FROM app_license_plan_settings WHERE plan_key IN ('basic','professional','enterprise')`,
          sql`SELECT module_key,title,monthly_price,setup_price FROM app_module_catalog WHERE module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(ms.map(x=>x.module_key))}::jsonb))`,
          sql`SELECT concept_key,title,price,billing_mode,active FROM app_commercial_other_prices`
        ]);
        await sql`UPDATE app_commercial_other_prices t SET title=x.title,price=x.price,billing_mode=x.billing_mode,active=x.active,updated_by=${admin.id},updated_at=NOW() FROM jsonb_to_recordset(${JSON.stringify(oc)}::jsonb) AS x(concept_key text,title text,price numeric,billing_mode text,active boolean) WHERE t.concept_key=x.concept_key`;
        const result=await sql`
          WITH module_update AS (
            UPDATE app_module_catalog m SET monthly_price=x.monthly_price,setup_price=x.setup_price,updated_by=${admin.id},updated_at=NOW()
            FROM jsonb_to_recordset(${JSON.stringify(ms)}::jsonb) AS x(module_key text,monthly_price numeric,setup_price numeric)
            WHERE m.module_key=x.module_key RETURNING m.module_key
          ), plan_update AS (
            UPDATE app_license_plan_settings p SET setup_amount=x.setup_amount,configuration_amount=x.configuration_amount,monthly_amount=x.monthly_amount,annual_discount_percent=x.annual_discount_percent,permanent_price=x.permanent_price,full_sale_price=x.full_sale_price,module_prices=x.module_prices,updated_by=${admin.id},updated_at=NOW()
            FROM jsonb_to_recordset(${JSON.stringify(normalizedPlans)}::jsonb) AS x(plan_key text,setup_amount numeric,configuration_amount numeric,monthly_amount numeric,annual_discount_percent numeric,permanent_price numeric,full_sale_price numeric,module_prices jsonb)
            WHERE p.plan_key=x.plan_key RETURNING p.plan_key
          )
          SELECT (SELECT COUNT(*) FROM module_update)::int AS modules_updated,(SELECT COUNT(*) FROM plan_update)::int AS plans_updated
        `;
        if(Number(result[0]?.plans_updated)!==3||Number(result[0]?.modules_updated)!==ms.length)return send(res,409,{error:'No se pudo actualizar el catálogo completo.'});
        const oldPlanMap=new Map(oldPlans.map(x=>[x.plan_key,x])),oldModuleMap=new Map(oldModules.map(x=>[x.module_key,x])),oldOtherMap=new Map(oldOther.map(x=>[x.concept_key,x]));
        for(const item of ps){
          const before=oldPlanMap.get(item.plan_key);
          const beforeComparable=before?{setup_amount:Number(before.setup_amount),configuration_amount:Number(before.configuration_amount),monthly_amount:Number(before.monthly_amount),annual_discount_percent:Number(before.annual_discount_percent),permanent_price:Number(before.permanent_price),full_sale_price:Number(before.full_sale_price),module_prices:Object.fromEntries(Object.entries(before.module_prices||{}).sort(([a],[b])=>a.localeCompare(b)))}:null;
          const afterComparable={setup_amount:item.setup_amount,configuration_amount:item.configuration_amount,monthly_amount:item.monthly_amount,annual_discount_percent:item.annual_discount_percent,permanent_price:item.permanent_price,full_sale_price:item.full_sale_price,module_prices:Object.fromEntries(Object.entries(priceMap).sort(([a],[b])=>a.localeCompare(b)))};
          if(before&&JSON.stringify(beforeComparable)!==JSON.stringify(afterComparable))
            await sql`INSERT INTO app_commercial_price_history(entity_type,entity_key,display_name,previous_values,new_values,actor_user_id) VALUES('license_plan',${item.plan_key},${item.plan_key},${JSON.stringify(beforeComparable)}::jsonb,${JSON.stringify(afterComparable)}::jsonb,${admin.id})`;
        }
        for(const item of ms){
          const before=oldModuleMap.get(item.module_key),after={monthly_price:item.monthly_price,setup_price:item.setup_price};
          if(before&&(Number(before.monthly_price)!==item.monthly_price||Number(before.setup_price)!==item.setup_price))
            await sql`INSERT INTO app_commercial_price_history(entity_type,entity_key,display_name,previous_values,new_values,actor_user_id) VALUES('module',${item.module_key},${String(before.title||item.module_key)},${JSON.stringify({monthly_price:Number(before.monthly_price),setup_price:Number(before.setup_price)})}::jsonb,${JSON.stringify(after)}::jsonb,${admin.id})`;
        }
        for(const item of oc){
          const before=oldOtherMap.get(item.concept_key),after={title:item.title,price:item.price,billing_mode:item.billing_mode,active:item.active};
          if(before&&(before.title!==item.title||Number(before.price)!==item.price||before.billing_mode!==item.billing_mode||before.active!==item.active))
            await sql`INSERT INTO app_commercial_price_history(entity_type,entity_key,display_name,previous_values,new_values,actor_user_id) VALUES('other_concept',${item.concept_key},${item.title},${JSON.stringify({title:before.title,price:Number(before.price),billing_mode:before.billing_mode,active:before.active})}::jsonb,${JSON.stringify(after)}::jsonb,${admin.id})`;
        }
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'commercial.price_catalog_updated','commercial_price_catalog','default',${JSON.stringify({plans:keys,modules:ms.length})}::jsonb)`;
        const [savedPlans,savedModules,savedOtherConcepts]=await Promise.all([
          sql`SELECT plan_key,display_name,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices,updated_at FROM app_license_plan_settings ORDER BY CASE plan_key WHEN 'basic' THEN 1 WHEN 'professional' THEN 2 ELSE 3 END`,
          sql`SELECT module_key,title,category,description,implemented,active,commercial_mode,monthly_price,setup_price,sort_order FROM app_module_catalog ORDER BY sort_order,title`,
          sql`SELECT concept_key,title,price,billing_mode,active FROM app_commercial_other_prices ORDER BY concept_key`
        ]);
        return send(res,200,{ok:true,plans:savedPlans,modules:savedModules,otherConcepts:savedOtherConcepts});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/license-plan-settings'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const [plans,modules]=await Promise.all([
          sql`SELECT plan_key,display_name,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices,updated_at FROM app_license_plan_settings ORDER BY CASE plan_key WHEN 'basic' THEN 1 WHEN 'professional' THEN 2 ELSE 3 END`,
          sql`SELECT module_key,title,category,description,implemented,monthly_price,setup_price,commercial_mode FROM app_module_catalog WHERE active=TRUE ORDER BY sort_order,title`
        ]);
        return send(res,200,{plans,modules});
      }
      if(req.method==='PUT'){
        const input=body(req),items=Array.isArray(input.plans)?input.plans:[];
        if(items.length!==3||new Set(items.map(x=>String(x.planKey||''))).size!==3||!['basic','professional','enterprise'].every(k=>items.some(x=>x.planKey===k)))
          return send(res,400,{error:'Debés configurar los tres tipos de licencia.'});
        const normalized=[];
        for(const item of items){
          const planKey=String(item.planKey),setup=Number(item.setupAmount),configuration=Number(item.configurationAmount??0),monthly=Number(item.monthlyAmount);
          const userLimit=item.userLimit===null||item.userLimit===''?null:Number(item.userLimit),deviceLimit=item.deviceLimit===null||item.deviceLimit===''?null:Number(item.deviceLimit);
          const annualDiscount=item.annualDiscountPercent===undefined?null:Number(item.annualDiscountPercent),permanent=item.permanentPrice===undefined?null:Number(item.permanentPrice),fullSale=item.fullSalePrice===undefined?null:Number(item.fullSalePrice);
          const modules=[...new Set((Array.isArray(item.modules)?item.modules:[]).map(x=>String(x).trim()).filter(Boolean))];
          const modulePrices=item.modulePrices===undefined?null:(item.modulePrices&&typeof item.modulePrices==='object'&&!Array.isArray(item.modulePrices)?item.modulePrices:{});
          if(!Number.isFinite(setup)||setup<0||!Number.isFinite(configuration)||configuration<0||!Number.isFinite(monthly)||monthly<0||
             (annualDiscount!==null&&(!Number.isFinite(annualDiscount)||annualDiscount<0||annualDiscount>100))||
             (permanent!==null&&(!Number.isFinite(permanent)||permanent<0))||(fullSale!==null&&(!Number.isFinite(fullSale)||fullSale<0))||
             (userLimit!==null&&(!Number.isInteger(userLimit)||userLimit<1||userLimit>500))||(deviceLimit!==null&&(!Number.isInteger(deviceLimit)||deviceLimit<1||deviceLimit>100))||modules.length===0||modules.length>50)
            return send(res,400,{error:'Revisá los precios, descuentos y límites de usuarios/dispositivos y módulos de cada plan.'});
          for(const [key,price] of Object.entries(modulePrices||{})){
            if(!modules.includes(key))continue;
            const m=Number(price?.monthly??0),s=Number(price?.setup??0);
            if(!Number.isFinite(m)||m<0||!Number.isFinite(s)||s<0)return send(res,400,{error:'Revisá los precios de los módulos de cada plan.'});
          }
          normalized.push({plan_key:planKey,display_name:({basic:'Básico',professional:'Profesional',enterprise:'Empresa'})[planKey],setup_amount:setup,configuration_amount:configuration,monthly_amount:monthly,user_limit:userLimit,device_limit:deviceLimit,modules,annual_discount_percent:annualDiscount,permanent_price:permanent,full_sale_price:fullSale,module_prices:modulePrices});
        }
        const previousPlans=await sql`SELECT plan_key,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices FROM app_license_plan_settings WHERE plan_key IN ('basic','professional','enterprise')`;
        const allKeys=[...new Set(normalized.flatMap(x=>x.modules))];
        const valid=await sql`SELECT module_key,commercial_mode FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(allKeys)}::jsonb))`;
        if(valid.length!==allKeys.length)return send(res,400,{error:'Un plan contiene módulos no disponibles o todavía no implementados.'});
        if(valid.some(item=>item.commercial_mode!=='core'))return send(res,400,{error:'Los complementos independientes no pueden incluirse dentro de una licencia base.'});
        const rows=await sql`INSERT INTO app_license_plan_settings(plan_key,display_name,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices,updated_by,updated_at)
          SELECT x.plan_key,x.display_name,x.setup_amount,x.configuration_amount,x.monthly_amount,x.user_limit,x.device_limit,x.modules,COALESCE(x.annual_discount_percent,15),COALESCE(x.permanent_price,0),COALESCE(x.full_sale_price,0),COALESCE(x.module_prices,'{}'::jsonb),x.updated_by,NOW()
          FROM jsonb_to_recordset(${JSON.stringify(normalized.map(x=>({...x,updated_by:admin.id})))}::jsonb)
          AS x(plan_key text,display_name text,setup_amount numeric,configuration_amount numeric,monthly_amount numeric,user_limit integer,device_limit integer,modules jsonb,annual_discount_percent numeric,permanent_price numeric,full_sale_price numeric,module_prices jsonb,updated_by uuid)
          ON CONFLICT(plan_key) DO UPDATE SET display_name=EXCLUDED.display_name,setup_amount=EXCLUDED.setup_amount,configuration_amount=EXCLUDED.configuration_amount,monthly_amount=EXCLUDED.monthly_amount,user_limit=EXCLUDED.user_limit,device_limit=EXCLUDED.device_limit,modules=EXCLUDED.modules,annual_discount_percent=COALESCE(EXCLUDED.annual_discount_percent,app_license_plan_settings.annual_discount_percent),permanent_price=COALESCE(EXCLUDED.permanent_price,app_license_plan_settings.permanent_price),full_sale_price=COALESCE(EXCLUDED.full_sale_price,app_license_plan_settings.full_sale_price),module_prices=COALESCE(EXCLUDED.module_prices,app_license_plan_settings.module_prices),updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING plan_key,display_name,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,annual_discount_percent,permanent_price,full_sale_price,module_prices,updated_at`;
        const previousMap=new Map(previousPlans.map(x=>[x.plan_key,x]));
        for(const current of rows){
          const before=previousMap.get(current.plan_key);
          const beforeValues=before?{setup_amount:Number(before.setup_amount),configuration_amount:Number(before.configuration_amount),monthly_amount:Number(before.monthly_amount),user_limit:before.user_limit,device_limit:before.device_limit,modules:before.modules,annual_discount_percent:Number(before.annual_discount_percent),permanent_price:Number(before.permanent_price),full_sale_price:Number(before.full_sale_price),module_prices:Object.fromEntries(Object.entries(before.module_prices||{}).sort(([a],[b])=>a.localeCompare(b)))}:{};
          const newValues={setup_amount:Number(current.setup_amount),configuration_amount:Number(current.configuration_amount),monthly_amount:Number(current.monthly_amount),user_limit:current.user_limit,device_limit:current.device_limit,modules:current.modules,annual_discount_percent:Number(current.annual_discount_percent),permanent_price:Number(current.permanent_price),full_sale_price:Number(current.full_sale_price),module_prices:Object.fromEntries(Object.entries(current.module_prices||{}).sort(([a],[b])=>a.localeCompare(b)))};
          if(before&&JSON.stringify(beforeValues)!==JSON.stringify(newValues))await sql`INSERT INTO app_commercial_price_history(entity_type,entity_key,display_name,previous_values,new_values,actor_user_id) VALUES('license_plan',${current.plan_key},${current.display_name},${JSON.stringify(beforeValues)}::jsonb,${JSON.stringify(newValues)}::jsonb,${admin.id})`;
        }
        return send(res,200,{plans:rows,updated:true});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/licenses'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT l.*,to_char(l.expires_at,'YYYY-MM-DD') AS expiry_calendar,l.updated_at::text AS renewal_revision,CASE WHEN l.status='active' AND l.expires_at<CURRENT_DATE THEN 'expired' ELSE l.status END AS effective_status,b.name AS business_name,b.ruc AS business_ruc,COALESCE((SELECT SUM(p.amount) FROM app_license_payments p WHERE p.license_id=l.id AND p.voided_at IS NULL),0)::numeric AS paid_total,COALESCE((SELECT json_agg(json_build_object('id',p.id,'amount',p.amount,'payment_type',p.payment_type,'paid_at',p.paid_at,'reference',p.reference,'voided_at',p.voided_at) ORDER BY p.paid_at DESC,p.id DESC) FROM app_license_payments p WHERE p.license_id=l.id),'[]'::json) AS payments FROM app_licenses l JOIN businesses b ON b.id=l.business_id ORDER BY l.created_at DESC LIMIT 500`;
        const commercial=rows.filter(x=>x.is_trial!==true),trials=rows.filter(x=>x.is_trial===true);
        // A PostgreSQL DATE is a calendar day, not a UTC instant. Serialize it explicitly for admin displays.
        const licenses=rows.map(({expiry_calendar,...row})=>({...row,expires_at:expiry_calendar}));
        return send(res,200,{licenses,totals:{count:commercial.length,active:commercial.filter(x=>x.effective_status==='active').length,monthly:commercial.filter(x=>x.effective_status==='active').reduce((n,x)=>n+Number(x.monthly_amount||0),0),trials:trials.length,activeTrials:trials.filter(x=>x.effective_status==='active').length}});
      }
      if(req.method==='POST'||(req.method==='PATCH'&&body(req).action==='convert_trial')){
        const input=body(req),convertingTrial=req.method==='PATCH',trialId=convertingTrial?String(input.id||''):'',businessId=String(input.businessId||''),systemName=String(input.systemName||'Mattsystem').trim().slice(0,100),plan=String(input.plan||'basic'),status=convertingTrial?'active':String(input.status||'pending'),includeConfiguration=input.includeConfiguration===true,configurationPlan=includeConfiguration?String(input.configurationPlan||''):null;
        if(convertingTrial&&(!/^[0-9a-f-]{36}$/i.test(trialId)||input.conversionConfirmed!==true))return send(res,400,{code:'TRIAL_CONVERSION_CONFIRMATION_REQUIRED',error:'Confirmá la conversión de la prueba a una licencia comercial.'});
        const billingDay=Number(input.billingDay??1),termMonths={monthly:1,year_1:12,year_2:24,year_3:36,year_4:48,year_5:60,permanent:null,custom_days:null};
        const durationType=String(input.durationType||'year_1'),durationMonths=Object.prototype.hasOwnProperty.call(termMonths,durationType)?termMonths[durationType]:Number(input.durationMonths??12),durationDays=Number(input.durationDays??0);
        const validDuration=durationType==='custom_days'?Number.isInteger(durationDays)&&durationDays>=1&&durationDays<=3650:(durationMonths===null||Number.isInteger(durationMonths)&&durationMonths>=1&&durationMonths<=120);
        if(!/^[0-9a-f-]{36}$/i.test(businessId)||!['basic','professional','enterprise'].includes(plan)||!['pending','active','suspended'].includes(status)||!Number.isInteger(billingDay)||billingDay<1||billingDay>28||!validDuration||(includeConfiguration&&!['basic','professional','enterprise'].includes(configurationPlan)))return send(res,400,{error:'Datos de licencia no válidos. Elegí un nivel de configuración válido y verificá la duración.'});
        const planRows=await sql`SELECT setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,modules,module_prices,annual_discount_percent,permanent_price FROM app_license_plan_settings WHERE plan_key=${plan} LIMIT 1`;
        if(!planRows.length)return send(res,409,{error:'No existe una configuración para este tipo de licencia. Configurá los planes antes de emitir licencias.'});
        const hasUserLimit=Object.prototype.hasOwnProperty.call(input,'userLimit'),hasDeviceLimit=Object.prototype.hasOwnProperty.call(input,'deviceLimit');
        const userLimit=hasUserLimit?(input.userLimit===null||input.userLimit===''?null:Number(input.userLimit)):(planRows[0].user_limit===null?null:Number(planRows[0].user_limit));
        // NULL en el catálogo significa ilimitado; no sustituirlo por el límite global antiguo.
        const deviceLimit=hasDeviceLimit?(input.deviceLimit===null||input.deviceLimit===''?null:Number(input.deviceLimit)):(planRows[0].device_limit===null||planRows[0].device_limit===undefined?null:Number(planRows[0].device_limit));
        if(!(userLimit===null||(Number.isInteger(userLimit)&&userLimit>=1&&userLimit<=500))||!(deviceLimit===null||(Number.isInteger(deviceLimit)&&deviceLimit>=1&&deviceLimit<=100)))return send(res,400,{error:'Los límites deben ser enteros: usuarios de 1 a 500 y dispositivos de 1 a 100, o dejarlos sin límite.'});
        const configurationRows=includeConfiguration?await sql`SELECT configuration_amount FROM app_license_plan_settings WHERE plan_key=${configurationPlan} LIMIT 1`:[];
        if(includeConfiguration&&!configurationRows.length)return send(res,409,{error:'No existe el nivel de configuración seleccionado.'});
        const permanentContract=durationType==='permanent',billingTermYears=/^year_[1-5]$/.test(durationType)?Number(durationType.slice(-1)):1;
        const planSetup=Number(permanentContract?planRows[0].permanent_price:planRows[0].setup_amount),configurationAmount=includeConfiguration?Number(configurationRows[0].configuration_amount||0):0,planMonthly=permanentContract?0:Number(planRows[0].monthly_amount),planModules=Array.isArray(planRows[0].modules)?planRows[0].modules:[];
        if(permanentContract&&!(planSetup>0))return send(res,409,{error:'Configurá el precio de la licencia permanente antes de contratar.'});
        const requestedExtraModules=[...new Set((Array.isArray(input.additionalModules)?input.additionalModules:[]).map(x=>String(x).trim()).filter(Boolean))];
        if(requestedExtraModules.length>50||requestedExtraModules.some(key=>planModules.includes(key)))return send(res,400,{error:'Los módulos adicionales no son válidos o ya están incluidos en el plan.'});
        let extraModules=[],setup=planSetup,monthly=planMonthly;
        if(requestedExtraModules.length){
          extraModules=await sql`SELECT module_key,monthly_price,setup_price,commercial_mode FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode IN ('core','addon') AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(requestedExtraModules)}::jsonb))`;
          if(extraModules.length!==requestedExtraModules.length)return send(res,400,{error:'Uno o más módulos adicionales no están disponibles o implementados.'});
          const planModulePrices=planRows[0].module_prices&&typeof planRows[0].module_prices==='object'?planRows[0].module_prices:{};
          extraModules=extraModules.map(module=>{const price=planModulePrices[module.module_key]||{};return {...module,setup_price:Number(price.setup??module.setup_price??0),monthly_price:Number(price.monthly??module.monthly_price??0)};});
          setup+=extraModules.reduce((sum,m)=>sum+Number(m.setup_price||0),0);
          monthly+=extraModules.reduce((sum,m)=>sum+Number(m.monthly_price||0),0);
        }
        const billingCycle=/^year_[1-5]$/.test(durationType)?'annual':permanentContract?'permanent':durationType==='monthly'?'monthly':null;
        const discount=Number(planRows[0].annual_discount_percent??0);
        const annualAmount=billingCycle==='annual'?Math.round(monthly*12*(1-discount/100)):0;
        const monthlyAmount=billingCycle==='annual'?0:monthly;
        if(![setup,configurationAmount,monthly,annualAmount,monthlyAmount,annualAmount*billingTermYears].every(v=>Number.isFinite(v)&&v>=0&&v<=1000000000)||!Number.isFinite(discount)||discount<0||discount>100)return send(res,409,{error:'El catálogo comercial tiene importes inválidos.'});
        const licensedModules=[...new Set([...planModules,...requestedExtraModules])];
        const business=await sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL) LIMIT 1`;
        if(!business.length)return send(res,404,{error:'El negocio seleccionado no existe.'});
        if(status==='active'&&!convertingTrial){
          const activeLicense=await sql`SELECT id,is_trial FROM app_licenses
            WHERE business_id=${businessId} AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${systemName}))
              AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
            ORDER BY created_at DESC LIMIT 1`;
          if(activeLicense.length)return send(res,409,{code:'ACTIVE_LICENSE_EXISTS',error:'Este negocio ya tiene una licencia activa. Para evitar licencias duplicadas, actualizá o convertí la licencia existente en lugar de crear otra.',existingLicenseId:activeLicense[0].id,isTrial:activeLicense[0].is_trial===true});
        }
        const linkedQuote=await sql`SELECT status,modules,industry_key,config_mode,price_breakdown FROM app_quotations WHERE business_id=${businessId} AND is_module_expansion=FALSE ORDER BY created_at DESC LIMIT 1`;
        if(linkedQuote.length){
          if(!['accepted','converted'].includes(linkedQuote[0].status))return send(res,409,{error:'La cotización asociada todavía no fue aceptada. No se puede emitir la licencia hasta confirmar la aceptación comercial.'});
          const config=await sql`SELECT modules,industry_key,config_mode FROM app_business_config WHERE business_id=${businessId} LIMIT 1`;
          if(!config.length||JSON.stringify(linkedQuote[0].modules||[])!==JSON.stringify(config[0].modules||[])||linkedQuote[0].config_mode!==config[0].config_mode)return send(res,409,{error:'La configuración del negocio cambió después de la cotización. Generá y obtené la aceptación de una cotización actualizada.'});
        }
        if(['monthly','year_1'].includes(durationType)){
          const historicalQuote=linkedQuote.length&&['accepted','converted'].includes(linkedQuote[0].status)&&linkedQuote[0].price_breakdown?.firstMonthIncluded!==true;
          const legacy=await sql`SELECT EXISTS(SELECT 1 FROM app_licenses WHERE business_id=${businessId} AND is_trial=FALSE AND subscription_model IS DISTINCT FROM 'first_month_included') AND NOT EXISTS(SELECT 1 FROM app_licenses WHERE business_id=${businessId} AND subscription_model='first_month_included') AS legacy_contract`;
          if(linkedQuote[0]?.price_breakdown?.firstMonthIncluded===true||(!historicalQuote&&legacy[0]?.legacy_contract!==true))return send(res,409,{code:'VERIFIED_SUBSCRIPTION_REQUIRED',error:'Para una suscripción nueva, usá Suscripciones y licencias → Contratar o renovar manualmente. Confirmá allí el único cobro con el primer mes incluido. Los contratos anteriores conservan su flujo.'});
        }
        const code='MTS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(3).toString('hex').toUpperCase();
        const licenseId=convertingTrial?trialId:crypto.randomUUID();
        const [,rows]=await sql.transaction([
          sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-license:' || ${businessId}::text,0))`,
          sql`WITH commercial_context AS MATERIALIZED (
            SELECT b.id,b.active,
              NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) AS available,
              EXISTS(SELECT 1 FROM app_business_config bc WHERE bc.business_id=b.id) AS has_configuration,
              EXISTS(SELECT 1 FROM app_licenses other WHERE other.business_id=b.id AND other.id<>${licenseId}::uuid
                AND LOWER(BTRIM(other.system_name))=LOWER(BTRIM(${systemName})) AND other.status='active' AND (other.expires_at IS NULL OR other.expires_at>=CURRENT_DATE)) AS other_active,
              EXISTS(SELECT 1 FROM app_licenses trial WHERE trial.id=NULLIF(${trialId},'')::uuid AND trial.business_id=b.id AND trial.is_trial=TRUE AND LOWER(BTRIM(trial.system_name))=LOWER(BTRIM(${systemName}))) AS trial_exists
            FROM businesses b WHERE b.id=${businessId}
          ), license_created AS (
            INSERT INTO app_licenses(id,business_id,license_code,system_name,plan,status,sold_at,expires_at,setup_amount,configuration_plan,configuration_amount,monthly_amount,annual_amount,billing_cycle,billing_day,user_limit,device_limit,contract_reference,notes,created_by,modules,billing_term_years)
            SELECT ${licenseId},id,${code},${systemName},${plan},${status},CURRENT_DATE,CASE WHEN ${durationType}='permanent' THEN NULL WHEN ${durationType}='custom_days' THEN (CURRENT_DATE + (${durationDays}::integer))::date ELSE (CURRENT_DATE + (${durationMonths}::integer * INTERVAL '1 month'))::date END,${setup},${configurationPlan},${configurationAmount},${monthlyAmount},${annualAmount},${billingCycle},${billingDay},${userLimit},${deviceLimit},${String(input.contractReference||'').slice(0,120)},${String(input.notes||'').slice(0,1000)},${admin.id},${JSON.stringify(licensedModules)}::jsonb,${billingTermYears}
            FROM commercial_context WHERE active AND available AND has_configuration
              AND (${status!=='active'}::boolean OR NOT other_active) AND (NOT ${convertingTrial}::boolean OR trial_exists)
            ON CONFLICT(id) DO UPDATE SET license_code=EXCLUDED.license_code,plan=EXCLUDED.plan,status=EXCLUDED.status,sold_at=EXCLUDED.sold_at,expires_at=EXCLUDED.expires_at,
              setup_amount=EXCLUDED.setup_amount,configuration_plan=EXCLUDED.configuration_plan,configuration_amount=EXCLUDED.configuration_amount,monthly_amount=EXCLUDED.monthly_amount,annual_amount=EXCLUDED.annual_amount,billing_cycle=EXCLUDED.billing_cycle,billing_term_years=EXCLUDED.billing_term_years,
              billing_day=EXCLUDED.billing_day,user_limit=EXCLUDED.user_limit,device_limit=EXCLUDED.device_limit,contract_reference=EXCLUDED.contract_reference,notes=EXCLUDED.notes,modules=EXCLUDED.modules,is_trial=FALSE,updated_at=NOW()
            WHERE ${convertingTrial}::boolean AND app_licenses.is_trial=TRUE AND app_licenses.business_id=EXCLUDED.business_id
            RETURNING *
          ), addons_created AS (
            INSERT INTO app_business_addons(business_id,module_key,contracted,enabled,status,contracted_at,activated_at,deactivated_at,updated_by,updated_at)
            SELECT license_created.business_id,addon.module_key,${status==='active'}::boolean,${status==='active'}::boolean,CASE WHEN ${status==='active'}::boolean THEN 'active' ELSE 'pending' END,CASE WHEN ${status==='active'}::boolean THEN NOW() ELSE NULL END,CASE WHEN ${status==='active'}::boolean THEN NOW() ELSE NULL END,NULL,${admin.id},NOW()
            FROM license_created
            CROSS JOIN jsonb_to_recordset(${JSON.stringify(requestedExtraModules.map(module_key=>({module_key})))}::jsonb) AS addon(module_key text)
            JOIN app_module_catalog catalog ON catalog.module_key=addon.module_key AND catalog.commercial_mode IN ('core','addon')
            ON CONFLICT (business_id,module_key) DO UPDATE SET contracted=EXCLUDED.contracted,enabled=EXCLUDED.enabled,status=EXCLUDED.status,contracted_at=CASE WHEN EXCLUDED.contracted THEN COALESCE(app_business_addons.contracted_at,NOW()) ELSE app_business_addons.contracted_at END,activated_at=CASE WHEN EXCLUDED.enabled THEN NOW() ELSE app_business_addons.activated_at END,deactivated_at=CASE WHEN EXCLUDED.enabled THEN NULL ELSE app_business_addons.deactivated_at END,updated_by=EXCLUDED.updated_by,updated_at=NOW()
            WHERE EXCLUDED.status='active' OR app_business_addons.status IN ('pending','not_contracted')
            RETURNING module_key
          ), config_updated AS (
            UPDATE app_business_config bc SET modules=CASE WHEN ${convertingTrial}::boolean THEN license_created.modules ELSE COALESCE((SELECT jsonb_agg(d.module_key ORDER BY d.first_seen) FROM (
              SELECT module_key,MIN(position) AS first_seen FROM jsonb_array_elements_text(COALESCE(bc.modules,'[]'::jsonb)||license_created.modules) WITH ORDINALITY AS selected(module_key,position) GROUP BY module_key
            ) d),'[]'::jsonb) END,updated_by=${admin.id},updated_at=NOW()
            FROM license_created WHERE bc.business_id=license_created.business_id AND license_created.status='active' RETURNING bc.business_id
          ), audited AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT business_id,${admin.id},${convertingTrial?'license.trial_converted':'license.created'},'license',id::text,
              jsonb_build_object('plan',plan,'status',status,'durationType',${durationType}::text,'expiresAt',expires_at,'setup_amount',setup_amount,'configuration_plan',configuration_plan,'configuration_amount',configuration_amount,'monthly_amount',monthly_amount,'annual_amount',annual_amount,'billingCycle',billing_cycle,'billingTermYears',billing_term_years,'annualDiscountPercent',${discount}::numeric,'modules',modules,'additionalModules',${JSON.stringify(requestedExtraModules)}::jsonb,'isTrial',FALSE)
            FROM license_created RETURNING id
          ), notified AS (
            INSERT INTO app_notifications(business_id,user_id,type,title,message)
            SELECT l.business_id,u.id,'license_update','Licencia comercial activada','La prueba gratuita se convirtió en una licencia contratada. Tus datos se conservaron; consultá las condiciones actualizadas en Info.'
            FROM license_created l JOIN app_users u ON u.business_id=l.business_id AND u.active=TRUE AND u.role IN ('admin','supervisor') WHERE ${convertingTrial}::boolean RETURNING id
          ) SELECT commercial_context.*,(SELECT row_to_json(license_created) FROM license_created) AS license FROM commercial_context`
        ]);
        const result=rows[0];
        if(!result||!result.available)return send(res,404,{error:'El negocio no existe o está en la papelera.'});
        if(!result.active)return send(res,409,{code:'BUSINESS_INACTIVE',error:'Reactivá el negocio antes de emitir o convertir una licencia.'});
        if(!result.has_configuration)return send(res,409,{error:'No se encontró la configuración del negocio. No se guardó la licencia.'});
        if(convertingTrial&&!result.trial_exists)return send(res,409,{code:'TRIAL_NOT_FOUND',error:'La prueba ya fue convertida o no corresponde al negocio y sistema seleccionados. Actualizá la lista.'});
        if(status==='active'&&result.other_active)return send(res,409,{code:'ACTIVE_LICENSE_EXISTS',error:'El negocio ya tiene otra licencia vigente. No se creó ni convirtió otra licencia.'});
        if(!result.license)return send(res,409,{error:'No se pudo guardar la licencia. Actualizá la lista e intentá nuevamente.'});
        await notifyAdminEmail(convertingTrial?'trial_converted':'license_created',convertingTrial?undefined:result.license.id);
        return send(res,convertingTrial?200:201,{license:result.license,convertedTrial:convertingTrial});
      }
      if(req.method==='DELETE'){
        const input=body(req),id=String(input.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Licencia no válida.'});
        const linked=await sql`SELECT 1 FROM app_license_payments WHERE license_id=${id} LIMIT 1`;
        if(linked.length)return send(res,409,{error:'Esta licencia tiene historial de cobros. Desactivala para conservar los registros.'});
        const removed=await sql`WITH target AS MATERIALIZED (
            SELECT id,business_id,license_code FROM app_licenses WHERE id=${id} LIMIT 1
          ),





          deleted_license AS (
            DELETE FROM app_licenses
            WHERE id IN (SELECT id FROM target)

            RETURNING id,business_id,license_code
          ),
          audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT business_id,${admin.id},'license.deleted','license',id::text,
              jsonb_build_object('licenseCode',license_code,'deletedPayments',0)
            FROM deleted_license
            RETURNING entity_id
          )
          SELECT entity_id FROM audit`;
        if(!removed.length)return send(res,404,{error:'La licencia no existe o ya fue eliminada.'});
        await notifyAdminEmail('license_deleted');
        return send(res,200,{ok:true,deleted:true,id,deletedPayments:false});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||'');
        if(input.action==='modules'){
          const modules=[...new Set((Array.isArray(input.modules)?input.modules:[]).map(x=>String(x).trim()).filter(Boolean))];
          if(!id||!modules.length||modules.length>50)return send(res,400,{error:'Seleccioná al menos un módulo válido.'});
          const valid=await sql`SELECT module_key FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='core' AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(modules)}::jsonb))`;
          if(valid.length!==modules.length)return send(res,400,{error:'La selección contiene módulos no disponibles.'});
          const license=await sql`SELECT business_id FROM app_licenses WHERE id=${id} LIMIT 1`;
          if(!license.length)return send(res,404,{error:'Licencia no encontrada.'});
          const config=await sql`SELECT modules FROM app_business_config WHERE business_id=${license[0].business_id} LIMIT 1`;
          const configured=Array.isArray(config[0]?.modules)?config[0].modules:[];
          if(modules.some(key=>!configured.includes(key)))return send(res,409,{error:'Primero agregá esos módulos a la configuración comercial del negocio.'});
          const rows=await sql`UPDATE app_licenses SET modules=${JSON.stringify(modules)}::jsonb,updated_at=NOW() WHERE id=${id} RETURNING *`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${license[0].business_id},${admin.id},'license.modules_updated','license',${id},${JSON.stringify({modules})}::jsonb)`;
          return send(res,200,{license:rows[0]});
        }
        if(input.action==='activate'||input.action==='renew'||(!input.action&&input.status==='active')){
          const changesDuration=input.action==='activate'||input.action==='renew';
          const termMonths={monthly:1,year_1:12,year_2:24,year_3:36,year_4:48,year_5:60,permanent:null,custom_days:null};
          const durationType=String(input.durationType||''),durationMonths=changesDuration?(Object.prototype.hasOwnProperty.call(termMonths,durationType)?termMonths[durationType]:Number(input.durationMonths)):null,durationDays=Number(input.durationDays??0);
          const validDuration=durationType==='custom_days'?Number.isInteger(durationDays)&&durationDays>=1&&durationDays<=3650:(durationMonths===null||Number.isInteger(durationMonths)&&durationMonths>=1&&durationMonths<=120);
          const rawAmount=input.action==='renew'?(input.amount??0):0;
          const amount=typeof rawAmount==='number'||(typeof rawAmount==='string'&&/^\d+$/.test(rawAmount.trim()))?Number(rawAmount):NaN;
          const validId=typeof input.id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
          const validIntegerInput=value=>typeof value==='number'||(typeof value==='string'&&/^\d+$/.test(value.trim()));
          const durationInputValid=!changesDuration||(durationType==='custom_days'?validIntegerInput(input.durationDays):Object.prototype.hasOwnProperty.call(termMonths,durationType)||validIntegerInput(input.durationMonths));
          if(!validId||!validDuration||!durationInputValid)
            return send(res,400,{error:'Elegí una licencia y una duración válidas. Los días personalizados deben estar entre 1 y 3650.'});
          if(input.action==='renew'&&(!Number.isSafeInteger(amount)||amount<0))
            return send(res,400,{error:'Ingresá un importe entero en guaraníes, igual o mayor que cero.'});
          const renewalRequestId=input.action==='renew'&&input.renewalRequestId!=null?input.renewalRequestId:null;
          if(renewalRequestId!==null&&(typeof renewalRequestId!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(renewalRequestId)))return send(res,400,{error:'Identificador de renovación no válido.'});
          const renewalKey=renewalRequestId?.toLowerCase()??null;
          const renewalRevision=input.action==='renew'&&input.renewalRevision!=null?input.renewalRevision:null;
          if(renewalRevision!==null&&(typeof renewalRevision!=='string'||renewalRevision.length<10||renewalRevision.length>64||!/^[0-9 :.+-]+$/.test(renewalRevision)))return send(res,400,{error:'Versión de licencia no válida. Actualizá la lista.'});
          if(renewalRevision!==null&&renewalKey===null)return send(res,400,{error:'Falta identificar la solicitud de renovación.'});
          const current=await sql`SELECT id,business_id,billing_cycle,billing_term_years,subscription_model FROM app_licenses WHERE id=${id} LIMIT 1`;
          if(!current.length)return send(res,404,{error:'Licencia no encontrada.'});
          if(changesDuration&&current[0].subscription_model==='first_month_included')return send(res,409,{error:'Usá Contratar o renovar manualmente en Suscripciones y licencias para registrar un único cobro y mantener las fechas pactadas.'});
          const cycle=current[0].billing_cycle,requiredTerm={monthly:'monthly',annual:'year_'+(Number(current[0].billing_term_years)||1),permanent:'permanent'}[cycle];
          if(changesDuration&&requiredTerm&&durationType!==requiredTerm)return send(res,409,{error:'La renovación debe conservar la modalidad comercial contratada. Para cambiarla, revisá primero las condiciones de la licencia.'});
          // Serialize activations for this business. The second statement reads
          // after the lock and commits entitlements, payment and audit together.
          const [,rows]=await sql.transaction([
            sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-license:' || ${String(current[0].business_id)}::text,0))`,
            sql`WITH target AS MATERIALIZED (
              SELECT l.*,
                EXISTS(SELECT 1 FROM businesses b WHERE b.id=l.business_id AND b.active=TRUE AND NOT EXISTS(SELECT 1 FROM app_trash trash WHERE trash.entity_type='business' AND trash.entity_id=b.id::text AND trash.restored_at IS NULL)) AS business_active,
                EXISTS(SELECT 1 FROM app_business_config bc WHERE bc.business_id=l.business_id) AS has_configuration,
                EXISTS(SELECT 1 FROM app_licenses other WHERE other.business_id=l.business_id AND other.id<>l.id
                  AND LOWER(BTRIM(other.system_name))=LOWER(BTRIM(l.system_name))
                  AND other.status='active' AND (other.expires_at IS NULL OR other.expires_at>=CURRENT_DATE)) AS other_active,
                COALESCE(l.expires_at<CURRENT_DATE,FALSE) AS expired,
                CASE WHEN ${input.action==='renew'}::boolean THEN GREATEST(CURRENT_DATE,l.expires_at) ELSE CURRENT_DATE END AS renewal_base,
                CASE WHEN ${renewalKey}::text IS NULL THEN FALSE ELSE EXISTS(SELECT 1 FROM app_audit_logs a WHERE a.business_id=l.business_id AND a.action='license.renewed' AND a.entity_type='license' AND a.entity_id=l.id::text AND a.details->>'renewalRequestId'=${renewalKey}::text) END AS renewal_replayed,
                (${!changesDuration}::boolean OR l.billing_cycle IS NULL OR l.billing_cycle NOT IN ('monthly','annual','permanent') OR CASE l.billing_cycle WHEN 'monthly' THEN 'monthly' WHEN 'annual' THEN 'year_'||COALESCE(l.billing_term_years,1)::text WHEN 'permanent' THEN 'permanent' END=${durationType}::text) AS renewal_cycle_valid,
                (${renewalRevision}::text IS NULL OR l.updated_at::text=${renewalRevision}::text) AS renewal_revision_valid
              FROM app_licenses l WHERE l.id=${id}
            ), renewed AS (
              UPDATE app_licenses l
              SET status='active',
                  sold_at=CASE WHEN ${input.action==='activate'}::boolean THEN COALESCE(l.sold_at,CURRENT_DATE) ELSE l.sold_at END,
                  expires_at=CASE WHEN NOT ${changesDuration}::boolean THEN l.expires_at WHEN ${durationType}='permanent' THEN NULL WHEN ${durationType}='custom_days' THEN (t.renewal_base + (${durationDays}::integer))::date ELSE (t.renewal_base + (${durationMonths}::integer * INTERVAL '1 month'))::date END,
                  updated_at=NOW()
              FROM target t WHERE l.id=t.id AND t.has_configuration AND t.business_active AND NOT t.is_trial AND NOT t.other_active
                AND (NOT ${changesDuration}::boolean OR t.subscription_model IS DISTINCT FROM 'first_month_included') AND (${changesDuration}::boolean OR NOT t.expired) AND NOT t.renewal_replayed AND t.renewal_cycle_valid AND t.renewal_revision_valid
              RETURNING l.*
            ), config_updated AS (
              UPDATE app_business_config bc
              SET modules=COALESCE((SELECT jsonb_agg(d.module_key ORDER BY d.first_seen) FROM (
                    SELECT module_key,MIN(position) AS first_seen
                    FROM jsonb_array_elements_text(COALESCE(bc.modules,'[]'::jsonb)||COALESCE(renewed.modules,'[]'::jsonb))
                      WITH ORDINALITY AS selected(module_key,position)
                    GROUP BY module_key
                  ) d),'[]'::jsonb),
                  updated_by=${admin.id},updated_at=NOW()
              FROM renewed WHERE bc.business_id=renewed.business_id RETURNING bc.business_id
            ), addons_activated AS (
              UPDATE app_business_addons a SET contracted=TRUE,enabled=TRUE,status='active',
                contracted_at=COALESCE(a.contracted_at,NOW()),activated_at=COALESCE(a.activated_at,NOW()),deactivated_at=NULL,updated_by=${admin.id},updated_at=NOW()
              FROM renewed WHERE a.business_id=renewed.business_id
                AND a.module_key IN (SELECT jsonb_array_elements_text(COALESCE(renewed.modules,'[]'::jsonb)))
                AND (${input.action!=='renew'}::boolean OR a.status NOT IN ('suspended','cancelled'))
                AND EXISTS(SELECT 1 FROM app_module_catalog catalog
                  WHERE catalog.module_key=a.module_key AND catalog.commercial_mode='addon')
                AND EXISTS(SELECT 1 FROM config_updated c WHERE c.business_id=a.business_id)
              RETURNING a.module_key
            ), payment AS (
              INSERT INTO app_license_payments(license_id,amount,payment_type,period_start,period_end,reference,notes,created_by)
              SELECT id,${amount},CASE WHEN billing_cycle='annual' THEN 'extra' WHEN billing_cycle='permanent' THEN 'setup' ELSE 'monthly' END,(SELECT CASE WHEN expires_at>=CURRENT_DATE AND ${durationType}<>'permanent' THEN expires_at+1 ELSE CURRENT_DATE END FROM target),expires_at,
                CASE WHEN ${input.action==='activate'}::boolean THEN 'Activación de licencia' ELSE 'Renovación de licencia' END,
                CASE WHEN ${input.action==='activate'}::boolean THEN 'Pago registrado al activar la licencia.' ELSE 'Pago registrado al renovar la licencia.' END,${admin.id}
              FROM renewed WHERE ${input.action==='renew'}::boolean AND ${amount}>0 RETURNING *
            ), license_income AS (
              INSERT INTO app_admin_finance_entries(id,entry_date,entry_type,concept,amount,notes,created_by)
              SELECT p.id,(p.paid_at AT TIME ZONE 'America/Asuncion')::date,'income',
                LEFT('Cobro de licencia · ' || COALESCE(b.name,l.license_code,p.license_id::text),240),
                p.amount,'license_payment:' || p.id::text,p.created_by
              FROM payment p LEFT JOIN app_licenses l ON l.id=p.license_id
              LEFT JOIN businesses b ON b.id=l.business_id
              WHERE p.amount>0 RETURNING id
            ), audit AS (
              INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
              SELECT business_id,${admin.id},${input.action==='renew'?'license.renewed':'license.activated'},'license',id::text,
                jsonb_build_object('durationType',${durationType||null}::text,'durationMonths',${durationMonths}::numeric,
                  'expiresAt',expires_at,'modules',modules,'renewalRequestId',${renewalKey}::text,'amount',${amount}::numeric,'previousExpiresAt',(SELECT expires_at FROM target))
              FROM renewed RETURNING id
            )
            SELECT target.id AS target_id,target.has_configuration,target.other_active,target.expired,target.is_trial,target.business_active,target.renewal_replayed,target.renewal_cycle_valid,target.renewal_revision_valid,
              (SELECT row_to_json(renewed) FROM renewed) AS license,
              (SELECT COUNT(*)::int FROM payment) AS payment_recorded
            FROM target`
          ]);
          const result=rows[0];
          if(!result)return send(res,404,{error:'Licencia no encontrada.'});
          if(result.renewal_replayed===true)return send(res,409,{code:'RENEWAL_ALREADY_RECORDED',error:'Esta solicitud de renovación ya fue registrada. Actualizá la licencia y revisá sus pagos antes de realizar otra.'});
          if(result.renewal_revision_valid===false)return send(res,409,{code:'RENEWAL_VERSION_CHANGED',error:'La licencia cambió desde la última consulta. Revisá su vencimiento y los pagos antes de confirmar otra renovación.'});
          if(result.renewal_cycle_valid===false)return send(res,409,{code:'RENEWAL_CYCLE_CHANGED',error:'La modalidad comercial cambió. Actualizá la licencia antes de continuar.'});
          if(result.is_trial===true)return send(res,409,{code:'TRIAL_CONVERSION_REQUIRED',error:'La prueba gratuita no se renueva como una licencia comercial. Usá Convertir prueba para contratar el plan y su duración.'});
          if(result.business_active===false)return send(res,409,{code:'BUSINESS_INACTIVE',error:'Reactivá el negocio antes de activar o renovar su licencia.'});
          if(!result.has_configuration)return send(res,409,{error:'No encontramos la configuración del negocio. Completala antes de activar la licencia.'});
          if(result.other_active)return send(res,409,{code:'ACTIVE_LICENSE_EXISTS',error:'Este negocio ya tiene otra licencia activa. Actualizá la licencia vigente o suspendela antes de activar otra.'});
          if(!changesDuration&&result.expired)return send(res,409,{error:'La licencia ya venció. Usá Renovar para establecer una nueva fecha antes de reactivar el acceso.'});
          if(!result.license)return send(res,409,{error:'No se pudo activar la licencia. Actualizá la lista e intentá nuevamente.'});
          await notifyAdminEmail('license_activated');
          return send(res,200,{license:result.license,paymentRecorded:Number(result.payment_recorded||0)>0,durationMonths,durationDays:durationType==='custom_days'?durationDays:null,durationType:durationType||null});
        }
        const status=String(input.status||'');
        if(!id||!['pending','suspended','cancelled','expired'].includes(status))return send(res,400,{error:'Estado de licencia no válido.'});
        const rows=await sql`UPDATE app_licenses SET status=${status},updated_at=NOW() WHERE id=${id} RETURNING *`;
        if(!rows.length)return send(res,404,{error:'Licencia no encontrada.'});
        await notifyAdminEmail('license_status_changed');
        return send(res,200,{license:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/license-payments'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||''),reason=String(input.reason||'').trim();
        if(input.action!=='void'||!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)||!reason||reason.length>300)
          return send(res,400,{error:'Indicá el cobro y un motivo de hasta 300 caracteres.'});
        const sql=db();
        const result=await sql`WITH canceled AS (
          UPDATE app_license_payments SET voided_at=now(),voided_by=${admin.id},void_reason=${reason}
          WHERE id=${id} AND voided_at IS NULL
          RETURNING id,license_id,amount,void_reason,voided_by
        )
        INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
        SELECT l.business_id,c.voided_by,'license.payment_voided','license_payment',c.id::text,
          jsonb_build_object('licenseId',l.id,'amount',c.amount,'reason',c.void_reason)
        FROM canceled c JOIN app_licenses l ON l.id=c.license_id RETURNING entity_id`;
        if(!result.length)return send(res,409,{error:'El cobro ya fue anulado o no existe. Actualizá la lista.'});
        return send(res,200,{ok:true});
      }
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),licenseId=String(input.licenseId||''),amount=licenseGuaraniAmount(input.amount),type=String(input.paymentType||'monthly');
      if(!licenseId||!Number.isFinite(amount)||amount<=0||!['setup','monthly','extra'].includes(type))return send(res,400,{error:'Datos de pago no válidos.'});
      const after=String(input.paymentAfter||'');
      if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(after))return send(res,409,{error:'Actualizá Licencias antes de cobrar.'});
      const sql=db(),exists=await sql`SELECT id,subscription_model FROM app_licenses WHERE id=${licenseId}`;
      if(!exists.length)return send(res,404,{error:'Licencia no encontrada.'});
      if(exists[0].subscription_model==='first_month_included')return send(res,409,{error:'Registrá este cobro en Contratar o renovar manualmente para evitar una cuota duplicada.'});
      const rows=await sql`WITH payment AS (INSERT INTO app_license_payments(license_id,amount,payment_type,period_start,period_end,reference,notes,created_by,payment_after) SELECT ${licenseId},${amount},${type},${input.periodStart||null},${input.periodEnd||null},${String(input.reference||'').slice(0,120)},${String(input.notes||'').slice(0,500)},${admin.id},${after}::uuid
            WHERE ${after}::uuid=COALESCE((SELECT id FROM app_license_payments WHERE license_id=${licenseId} ORDER BY paid_at DESC,id DESC LIMIT 1),'00000000-0000-0000-0000-000000000000'::uuid) AND EXISTS(SELECT 1 FROM app_licenses l WHERE l.id=${licenseId} AND l.subscription_model IS DISTINCT FROM 'first_month_included')
            ON CONFLICT (license_id,payment_after) DO NOTHING RETURNING *), license_income AS (
              INSERT INTO app_admin_finance_entries(id,entry_date,entry_type,concept,amount,notes,created_by)
              SELECT p.id,(p.paid_at AT TIME ZONE 'America/Asuncion')::date,'income',
                LEFT('Cobro de licencia · ' || COALESCE(b.name,l.license_code,p.license_id::text),240),
                p.amount,'license_payment:' || p.id::text,p.created_by
              FROM payment p LEFT JOIN app_licenses l ON l.id=p.license_id
              LEFT JOIN businesses b ON b.id=l.business_id
              WHERE p.amount>0 RETURNING id
            )
            SELECT payment.* FROM payment JOIN license_income USING(id)`;
      if(!rows.length)return send(res,409,{error:'Ya se registró un cobro desde esa consulta. Verificá el historial antes de volver a cobrar.'});
      await notifyAdminEmail('license_payment',rows[0].id);
      return send(res,201,{payment:rows[0]});
    }

    // Read-only overview for the platform administrator's landing page.
    if(path==='/api/admin/home'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const sql=db();
      // One authenticated database transaction for the five independent home reads.
      const [summaryRows,activityRows,backupRows,healthRows,releaseRows]=await sql.transaction([
        sql`WITH month_bounds AS (
            SELECT date_trunc('month',NOW() AT TIME ZONE 'America/Asuncion') AT TIME ZONE 'America/Asuncion' AS current_start,
            (date_trunc('month',NOW() AT TIME ZONE 'America/Asuncion')-INTERVAL '1 month') AT TIME ZONE 'America/Asuncion' AS previous_start
          ), visible_businesses AS (
            SELECT b.id,b.created_at FROM businesses b WHERE NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
          ), business_counts AS (
            SELECT COUNT(*)::int AS businesses,
              COUNT(*) FILTER(WHERE b.created_at>=m.current_start)::int AS businesses_this,
              COUNT(*) FILTER(WHERE b.created_at>=m.previous_start AND b.created_at<m.current_start)::int AS businesses_previous
            FROM visible_businesses b CROSS JOIN month_bounds m
          ), user_counts AS (
            SELECT COUNT(*)::int AS users,
              COUNT(*) FILTER(WHERE u.created_at>=m.current_start)::int AS users_this,
              COUNT(*) FILTER(WHERE u.created_at>=m.previous_start AND u.created_at<m.current_start)::int AS users_previous
            FROM app_users u CROSS JOIN month_bounds m WHERE u.is_platform_admin=TRUE OR u.business_id IN(SELECT id FROM visible_businesses)
          )
          SELECT bc.*,uc.*,
            (SELECT COUNT(*)::int FROM app_licenses l WHERE l.business_id IN(SELECT id FROM visible_businesses) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) AS licenses,
            (SELECT COUNT(*)::int FROM app_business_addons a WHERE a.contracted=TRUE AND a.business_id IN(SELECT id FROM visible_businesses)) AS modules
          FROM business_counts bc CROSS JOIN user_counts uc`,
        sql`SELECT l.action,l.created_at,u.name AS actor_name,b.name AS business_name FROM app_audit_logs l LEFT JOIN app_users u ON u.id=l.actor_user_id LEFT JOIN businesses b ON b.id=l.business_id ORDER BY l.created_at DESC LIMIT 5`,
        sql`WITH visible_businesses AS (SELECT b.id,b.name,b.active,b.created_at FROM businesses b WHERE NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)),
          latest AS (SELECT bb.created_at,octet_length(bb.payload::text) AS bytes,b.name FROM app_business_backups bb JOIN visible_businesses b ON b.id=bb.business_id ORDER BY bb.created_at DESC,bb.id DESC LIMIT 1)
          SELECT (SELECT created_at FROM latest) AS latest_at,(SELECT bytes FROM latest) AS bytes,(SELECT name FROM latest) AS business_name,
            (SELECT COUNT(*)::int FROM visible_businesses b WHERE b.active=TRUE) AS active_businesses,
            (SELECT COUNT(*)::int FROM visible_businesses b WHERE b.active=TRUE AND b.created_at<NOW()-INTERVAL '7 days' AND NOT EXISTS(SELECT 1 FROM app_business_backups bb WHERE bb.business_id=b.id AND bb.created_at>=NOW()-INTERVAL '7 days' AND bb.checksum=encode(public.digest(convert_to(bb.payload::text,'UTF8'),'sha256'::text),'hex'))) AS missing_businesses,
            (SELECT COUNT(*)::int FROM app_backup_log WHERE status<>'completed' AND created_at>NOW()-INTERVAL '7 days' AND NOT EXISTS (SELECT 1 FROM app_backup_log resolved WHERE resolved.business_id IS NULL AND resolved.details->>'source'='daily_cron' AND resolved.status='completed' AND resolved.created_at>app_backup_log.created_at)) AS failures_7d`,
        sql`SELECT COUNT(*) FILTER(WHERE (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors_24h,
          COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>=5000)::int AS slow_24h,
          (SELECT COUNT(*)::int FROM app_licenses WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+7) AS expiring_7d
          FROM app_health_events WHERE created_at>NOW()-INTERVAL '24 hours'`,
        sql`SELECT version,title,published_at,delivery_ready FROM app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1`
      ]);
      const s=summaryRows[0]||{},b=backupRows[0]||{},h=healthRows[0]||{},v=releaseRows[0]||{};
      return send(res,200,{ok:true,checkedAt:new Date().toISOString(),
        summary:{businesses:Number(s.businesses),users:Number(s.users),licenses:Number(s.licenses),modules:Number(s.modules)},
        comparison:{businesses:{current:Number(s.businesses_this),previous:Number(s.businesses_previous)},users:{current:Number(s.users_this),previous:Number(s.users_previous)}},
        activity:activityRows.map(x=>({action:x.action,createdAt:x.created_at,actorName:x.actor_name,businessName:x.business_name})),
        backup:{latestAt:b.latest_at||null,bytes:b.bytes==null?null:Number(b.bytes),businessName:b.business_name||null,activeBusinesses:Number(b.active_businesses),missingBusinesses:Number(b.missing_businesses),failures7d:Number(b.failures_7d)},
        health:{errors24h:Number(h.errors_24h),slow24h:Number(h.slow_24h),expiring7d:Number(h.expiring_7d)},
        version:{version:v.version||null,title:v.title||null,publishedAt:v.published_at||null,deliveryReady:v.delivery_ready===true}});
    }

    if(path==='/api/admin/overview'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const activityOnly=new URL(req.url, `https://${req.headers.host || 'localhost'}`).searchParams.get('view')==='activity';
      const sql=db();
      const businesses=activityOnly?[]:await sql`SELECT b.id,b.name,b.active,b.created_at,MAX(u.last_seen_at) AS last_seen_at,COUNT(u.id)::int AS users,COUNT(*) FILTER(WHERE u.active)::int AS active_users FROM businesses b LEFT JOIN app_users u ON u.business_id=b.id WHERE NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) GROUP BY b.id ORDER BY b.created_at DESC`;
      const ticketCounts=activityOnly?[]:await sql`SELECT status,COUNT(*)::int AS total FROM app_support_tickets GROUP BY status`;
      const [systemActivity]=await sql`SELECT
        (SELECT COUNT(*)::int FROM app_users u WHERE u.active=TRUE AND (u.is_platform_admin=TRUE OR EXISTS (SELECT 1 FROM businesses b WHERE b.id=u.business_id AND b.active=TRUE AND NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)))) AS active_users,
        COALESCE(SUM(CASE WHEN jsonb_typeof(s.data->'movements')='array' THEN jsonb_array_length(s.data->'movements') ELSE 0 END),0)::int AS movements,
        COALESCE(SUM((SELECT COUNT(*) FROM jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'employees')='array' THEN s.data->'employees' ELSE '[]'::jsonb END) e WHERE e->'active' IS DISTINCT FROM 'false'::jsonb)),0)::int AS employees,
        NOW() AS confirmed_at
        FROM app_state s JOIN businesses b ON b.id=s.business_id WHERE b.active=TRUE AND NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)`;
      if(activityOnly)return send(res,200,{systemActivity});
      return send(res,200,{businesses,ticketCounts,systemActivity,totals:{businesses:businesses.length,active:businesses.filter(x=>x.active).length,inactive:businesses.filter(x=>!x.active).length,needsAttention:businesses.filter(x=>x.active&&Number.isFinite(new Date(x.last_seen_at||x.created_at).getTime())&&Date.now()-new Date(x.last_seen_at||x.created_at).getTime()>30*86400000).length}});
    }
    if(path==='/api/push/public-key'&&req.method==='GET'){
      const key=process.env.VAPID_PUBLIC_KEY||'',configured=process.env.MS_QA_ISOLATED!=='1'&&!qaPreview.managed(process.env)&&Boolean(key&&process.env.VAPID_PRIVATE_KEY);
      return send(res,configured?200:503,{publicKey:configured?key:null,configured});
    }
    if(path==='/api/push/admin-device'){
      const user=await authenticated(req,res,true,true);if(!user)return;
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),endpoint=String(input.endpoint||''),action=String(input.action||'status');
      if(!isBrowserPushEndpoint(endpoint)||endpoint.length>3000||!['status','test'].includes(action))return send(res,400,{error:'Dispositivo no válido.'});
      const sql=db();
      const rows=await sql`SELECT id FROM app_push_subscriptions WHERE user_id=${user.id} AND endpoint=${endpoint}`;
      const configured=process.env.MS_QA_ISOLATED!=='1'&&!qaPreview.managed(process.env)&&Boolean(process.env.VAPID_PUBLIC_KEY&&process.env.VAPID_PRIVATE_KEY);
      if(action==='status')return send(res,200,{registered:rows.length>0,configured});
      if(!configured||!rows.length)return send(res,409,{error:'Activá las notificaciones en este dispositivo antes de probarlas.'});
      const notices=await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
        SELECT NULL,${user.id},'system_activity','Prueba de notificaciones','Esta es una prueba solicitada desde tu dispositivo.'
        WHERE NOT EXISTS(SELECT 1 FROM app_notifications WHERE user_id=${user.id} AND title='Prueba de notificaciones' AND created_at>NOW()-INTERVAL '1 minute') RETURNING id`;
      if(!notices.length)return send(res,429,{error:'Ya se solicitó una prueba durante el último minuto.'});
      const result=await sendWebPush(sql,[user.id],'MATTSYSTEM','Notificación de prueba','mattsystem-admin-test-'+notices[0].id,{admin:true,endpoint});
      return send(res,200,{ok:true,accepted:result.sent>0,failed:result.failed});
    }
    if(path==='/api/push/subscriptions'){
      const user=await authenticated(req,res,false,true);if(!user)return;
      const sql=db();
      if(req.method==='POST'){
        const input=body(req),subscription=input.subscription;
        if(!subscription||typeof subscription.endpoint!=='string'||subscription.endpoint.length>3000||!isBrowserPushEndpoint(subscription.endpoint)||!subscription.keys||typeof subscription.keys.p256dh!=='string'||typeof subscription.keys.auth!=='string'||subscription.keys.p256dh.length>200||subscription.keys.auth.length>100)return send(res,400,{error:'Suscripción de dispositivo no válida.'});
        const rows=await sql`INSERT INTO app_push_subscriptions(user_id,business_id,endpoint,subscription,user_agent,updated_at)
          VALUES(${user.id},${user.business_id||null},${subscription.endpoint},${JSON.stringify(subscription)}::jsonb,${String(req.headers['user-agent']||'').slice(0,300)},NOW())
          ON CONFLICT(endpoint) DO UPDATE SET user_id=EXCLUDED.user_id,business_id=EXCLUDED.business_id,subscription=EXCLUDED.subscription,user_agent=EXCLUDED.user_agent,updated_at=NOW()
          RETURNING id`;
        return send(res,201,{ok:true,id:rows[0]?.id});
      }
      if(req.method==='DELETE'){
        const endpoint=String(body(req).endpoint||'');
        if(!endpoint||endpoint.length>3000)return send(res,400,{error:'Dispositivo no válido.'});
        const rows=await sql`DELETE FROM app_push_subscriptions WHERE user_id=${user.id} AND endpoint=${endpoint} RETURNING id`;
        return send(res,200,{ok:true,deleted:rows.length});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/user/employee-interface'||path==='/api/business/employees/interface'){
      const user=await authenticated(req,res,false);if(!user)return;
      return employeeInterface.route(path,req,res,user,{db,send,body});
    }
    if(path==='/api/user/experience'){
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||!user.business_id||!['admin','supervisor'].includes(user.role))return send(res,403,{error:'Esta preferencia es exclusiva del dueño y supervisor.'});
      const sql=db(),valid=['simple','intermediate','complete'],businessId=String(user.business_id);
      if(req.method==='GET'){
        const rows=await sql`SELECT preferences FROM app_notification_preferences WHERE user_id=${user.id}`;
        const p=rows[0]?.preferences||{};
        return send(res,200,{level:p.experienceBusinessId===businessId&&valid.includes(p.experienceLevel)?p.experienceLevel:null});
      }
      if(req.method==='PUT'){
        const level=body(req).level;
        if(!valid.includes(level))return send(res,400,{error:'Nivel de experiencia no válido.'});
        const initial={system:true,financial:true,support:true,desktop:false,experienceBusinessId:businessId,experienceLevel:level};
        const patch={experienceBusinessId:businessId,experienceLevel:level};
        await sql`INSERT INTO app_notification_preferences(user_id,preferences,updated_at) VALUES(${user.id},${JSON.stringify(initial)}::jsonb,NOW()) ON CONFLICT(user_id) DO UPDATE SET preferences=COALESCE(app_notification_preferences.preferences,'{}'::jsonb)||${JSON.stringify(patch)}::jsonb,updated_at=NOW()`;
        return send(res,200,{level});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/notification-preferences'){
      const user=await authenticated(req,res,false);if(!user)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT preferences FROM app_notification_preferences WHERE user_id=${user.id}`;
        return send(res,200,{preferences:rows[0]?.preferences||{system:true,financial:true,support:true,desktop:false}});
      }
      if(req.method==='PUT'){
        const p=body(req).preferences||{};
        const preferences={system:p.system!==false,financial:p.financial!==false,support:p.support!==false,desktop:p.desktop===true};
        const rows=await sql`INSERT INTO app_notification_preferences(user_id,preferences,updated_at) VALUES(${user.id},${JSON.stringify(preferences)}::jsonb,NOW()) ON CONFLICT(user_id) DO UPDATE SET preferences=COALESCE(app_notification_preferences.preferences,'{}'::jsonb)||EXCLUDED.preferences,updated_at=NOW() RETURNING preferences`;
        return send(res,200,{preferences:rows[0].preferences});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/trash'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT id,entity_type,entity_id,business_id,payload,deleted_at FROM app_trash WHERE restored_at IS NULL ORDER BY deleted_at DESC LIMIT 200`;
        return send(res,200,{items:rows});
      }
      if(req.method==='POST'){
        const input=body(req),id=String(input.id||'');
        if(input.action!=='restore'||!id)return send(res,400,{error:'Acción no válida.'});
        const rows=await sql`SELECT * FROM app_trash WHERE id=${id} AND restored_at IS NULL`;
        if(!rows.length)return send(res,404,{error:'Elemento no disponible.'});
        const item=rows[0],p=item.payload||{};
        if(item.entity_type==='business'){
          const restored=await sql`UPDATE businesses SET active=TRUE,updated_at=NOW() WHERE id=${item.entity_id} RETURNING id`;
          if(!restored.length)return send(res,409,{error:'El negocio ya no existe; no se puede restaurar automáticamente.'});
        }else if(item.entity_type==='user'){
          const restored=await sql`UPDATE app_users SET active=TRUE,session_version=session_version+1 WHERE id=${item.entity_id} AND is_platform_admin=FALSE RETURNING id`;
          if(!restored.length)return send(res,409,{error:'El usuario no existe o no se puede restaurar.'});
        }else if(item.entity_type==='announcement'){
          const title=String(p.title||''),message=String(p.message||''),businessId=p.business_id||item.business_id||null;
          if(!title||!message)return send(res,409,{error:'No se pudo recuperar el contenido del comunicado.'});
          if(businessId)await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${businessId},u.id,'admin_message',${title},${message} FROM app_users u WHERE u.business_id=${businessId} AND u.active=TRUE`;
          else await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT NULL,u.id,'admin_message',${title},${message} FROM app_users u WHERE u.active=TRUE AND u.is_platform_admin=FALSE`;
        }
        await sql`UPDATE app_trash SET restored_at=NOW() WHERE id=${id}`;
        return send(res,200,{ok:true});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/support' && req.method === 'GET') {
      const sql=db();
      const rows=await sql`SELECT whatsapp_phone,enabled,welcome_message,display_name FROM app_platform_settings WHERE setting_key='support' LIMIT 1`;
      const row=rows[0]||{whatsapp_phone:'595987426497',enabled:true,welcome_message:'Hola, necesito ayuda con el sistema.',display_name:'Soporte técnico Mattsystem'};
      const localPhone=String(row.whatsapp_phone||'').startsWith('595')?'0'+String(row.whatsapp_phone).slice(3):String(row.whatsapp_phone||'');
      return send(res,200,{settings:{phone:row.whatsapp_phone,phoneDisplay:localPhone,enabled:row.enabled===true,message:row.welcome_message,displayName:row.display_name}});
    }
    if (path === '/api/admin/support-settings') {
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT whatsapp_phone,enabled,welcome_message,display_name FROM app_platform_settings WHERE setting_key='support' LIMIT 1`;
        const row=rows[0]||{whatsapp_phone:'595987426497',enabled:true,welcome_message:'Hola, necesito ayuda con el sistema.',display_name:'Soporte técnico Mattsystem'};
        const localPhone=String(row.whatsapp_phone||'').startsWith('595')?'0'+String(row.whatsapp_phone).slice(3):String(row.whatsapp_phone||'');
        return send(res,200,{settings:{phone:row.whatsapp_phone,phoneDisplay:localPhone,enabled:row.enabled===true,message:row.welcome_message,displayName:row.display_name}});
      }
      if(req.method==='PUT'){
        const input=body(req);let phone=String(input.phone||'').replace(/[^0-9]/g,'');
        if(phone.startsWith('0'))phone='595'+phone.slice(1);else if(!phone.startsWith('595'))phone='595'+phone;
        const displayName=String(input.displayName||'').trim().slice(0,80);
        const message=String(input.message||'').trim().slice(0,500);
        const enabled=input.enabled===true;
        if(phone.length<11||phone.length>15||!displayName||!message)return send(res,400,{error:'Ingresá un número válido, el nombre de soporte y un mensaje inicial.'});
        const rows=await sql`INSERT INTO app_platform_settings(setting_key,whatsapp_phone,enabled,welcome_message,display_name,updated_by,updated_at)
          VALUES('support',${phone},${enabled},${message},${displayName},${admin.id},NOW())
          ON CONFLICT(setting_key) DO UPDATE SET whatsapp_phone=EXCLUDED.whatsapp_phone,enabled=EXCLUDED.enabled,welcome_message=EXCLUDED.welcome_message,display_name=EXCLUDED.display_name,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING whatsapp_phone,enabled,welcome_message,display_name`;
        const row=rows[0];const phoneDisplay=String(row.whatsapp_phone).startsWith('595')?'0'+String(row.whatsapp_phone).slice(3):row.whatsapp_phone;
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'platform.support_updated','platform_setting','support',${JSON.stringify({enabled:row.enabled,displayName:row.display_name})}::jsonb)`;
        return send(res,200,{ok:true,settings:{phone:row.whatsapp_phone,phoneDisplay,enabled:row.enabled,message:row.welcome_message,displayName:row.display_name}});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path.startsWith('/api/auth/signup/')) return await require('../lib/self-signup').route(path,req,res,{send,sameOrigin,db,setRequestContext,body,validEmail,validPassword,hashPassword,requestIp,notifyAdminEmail});
    if (path === '/api/auth/status' && req.method === 'GET') {
      setRequestContext({ bootstrapMode: true });
      const sql = await ensureSchema();
      const rows = await sql`SELECT public.app_auth_admin_exists() AS admin_exists`;
      return send(res, 200, { adminExists: rows[0]?.admin_exists === true });
    }
    if (path === '/api/auth/me' && req.method === 'GET') {
      if(!sameOrigin(req))return send(res,403,{error:'Solicitud no permitida.'});
      const started=Date.now();
      const phases={};
      await ensureSchema(); const user = await currentUser(req,phases);
      if(user&&user.is_platform_admin!==true&&user.business_id){
        const catalogStarted=Date.now();
        await attachCatalogPermission(user);
        phases.catalog=Date.now()-catalogStarted;
      }
      const timing=require('../lib/health-telemetry').sessionTiming(started,Date.now(),phases);
      // Phase metrics are internal; never log identity, cookies, device IDs or business details.
      if(timing.slow)console.warn('MATTSYSTEM auth/me server duration ms:',timing.duration,timing.phases);
      const headers={'Server-Timing':timing.header};
      return user ? send(res,200,{authenticated:true,user:publicUser(user)},headers) : send(res,401,{authenticated:false},headers);
    }
    if (path === '/api/auth/bootstrap' && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res,403,{error:'Solicitud no permitida.'});
      setRequestContext({ bootstrapMode: true });
      const sql = await ensureSchema();
      const existing = await sql`SELECT public.app_auth_admin_exists() AS admin_exists`;
      if (existing[0]?.admin_exists === true) return send(res,409,{error:'La cuenta administradora ya fue activada. Iniciá sesión.'});
      const input = body(req); const token = String(input.token || '');
      if (token.length < 32) return send(res,403,{error:'El enlace de activación no es válido.'});
      const email = String(input.email || '').trim().toLowerCase(); const name = String(input.name || '').trim().slice(0,70); const password = input.password;
      if (!validEmail(email) || !name || !validPassword(password)) return send(res,400,{error:'Completá nombre, correo válido y una contraseña de al menos 12 caracteres.'});
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      const claimed = await sql`UPDATE app_admin_setup_tokens SET used_at=NOW() WHERE token_hash=${tokenHash} AND used_at IS NULL AND expires_at>NOW() RETURNING token_hash`;
      if (!claimed.length) return send(res,403,{error:'El enlace venció o ya fue utilizado. Solicitá uno nuevo.'});
      const id = crypto.randomUUID(); const passwordHash = await hashPassword(password);
      const rows = await sql`INSERT INTO app_users (id,name,email,password_hash,role,active,business_id,is_platform_admin) VALUES (${id},${name},${email},${passwordHash},'admin',TRUE,NULL,TRUE) RETURNING id,name,email,role,active,business_id,is_platform_admin`;
      return send(res,201,{user:publicUser(rows[0])},{'Set-Cookie':sessionCookie(id,0,true)});
    }
    if (path === '/api/auth/admin-recovery' && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res,403,{error:'Solicitud no permitida.'});
      const input=body(req);
      const token=String(input.token||'');
      const email=String(input.email||'').trim().toLowerCase();
      const password=input.password;
      const configuredToken=String(process.env.ADMIN_RECOVERY_TOKEN||'');
      const expiresAt=Date.parse(String(process.env.ADMIN_RECOVERY_EXPIRES_AT||''));
      if(!configuredToken || !Number.isFinite(expiresAt) || Date.now()>expiresAt)
        return send(res,503,{error:'La recuperación administrativa no está configurada o el enlace venció.'});
      if(token.length<32 || token.length>256 || !safeEqual(token,configuredToken) || !validEmail(email) || !validPassword(password))
        return send(res,403,{error:'El enlace o los datos de recuperación no son válidos.'});
      setRequestContext({bootstrapMode:true,loginEmail:email});
      const sql=await ensureSchema();
      const matches=await sql`SELECT id,email FROM app_users
        WHERE lower(email)=${email} AND active=TRUE AND role='admin' AND is_platform_admin=TRUE LIMIT 1`;
      if(!matches.length)return send(res,403,{error:'No se encontró la cuenta administradora habilitada.'});
      const userId=String(matches[0].id);
      setRequestContext({userId,isPlatformAdmin:true,bootstrapMode:true,loginEmail:email});
      const tokenHash=crypto.createHash('sha256').update(token).digest('hex');
      const used=await sql`INSERT INTO app_password_resets(user_id,token_hash,expires_at,used_at)
        VALUES(${userId},${tokenHash},to_timestamp(${expiresAt}::double precision / 1000.0),NOW())
        ON CONFLICT(token_hash) DO NOTHING RETURNING id`;
      if(!used.length)return send(res,403,{error:'Este enlace de recuperación ya fue utilizado.'});
      const passwordHash=await hashPassword(password);
      const rows=await sql`UPDATE app_users SET password_hash=${passwordHash},
        session_version=COALESCE(session_version,0)+1
        WHERE id=${userId} AND active=TRUE AND role='admin' AND is_platform_admin=TRUE
        RETURNING id,name,email,role,active,business_id,is_platform_admin,session_version`;
      if(!rows.length)return send(res,403,{error:'No se pudo recuperar esta cuenta administradora.'});
      try { await sql`DELETE FROM app_login_attempts WHERE lower(email)=lower(${email})`; } catch (e) { console.error('No se pudieron limpiar intentos tras recuperación:',e.message); }
      return send(res,200,{ok:true,user:publicUser(rows[0])},{'Set-Cookie':sessionCookie(rows[0].id,rows[0].session_version,rows[0].is_platform_admin===true)});
    }
    if (path === '/api/auth/access-link' && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res,403,{error:'Solicitud no permitida.'});
      const input=body(req),tokenHash=userAccessLinks.hashToken(input.token);
      if(!tokenHash)return send(res,400,{code:'ACCESS_LINK_INVALID',error:'El enlace no es válido. Solicitá uno nuevo al Dueño o al administrador.'});
      if(!validPassword(input.password))return send(res,400,{error:'La contraseña debe tener entre 12 y 200 caracteres.'});
      setRequestContext({bootstrapMode:true});
      const sql=await ensureSchema(),passwordHash=await hashPassword(input.password);
      const rows=await sql`SELECT email FROM public.app_redeem_user_access_link(${tokenHash},${passwordHash})`;
      if(!rows.length)return send(res,403,{code:'ACCESS_LINK_INVALID',error:'El enlace venció, fue revocado o ya se utilizó. Solicitá uno nuevo al Dueño o al administrador.'});
      // Always use normal login next: it applies maintenance, license and device checks.
      return send(res,200,{ok:true,email:rows[0].email,message:'Contraseña guardada. Iniciá sesión con tu correo y tu nueva contraseña.'},{'Set-Cookie':clearCookie});
    }
    // Close every previous session while preserving the current authenticated browser.
    if (path === '/api/auth/revoke-other-sessions') {
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false,true);if(!user)return;
      const password=body(req).currentPassword;
      if(typeof password!=='string'||!password||password.length>200)return send(res,400,{error:'Ingresá tu contraseña actual.'});
      const sql=await ensureSchema();
      const current=await sql`SELECT password_hash FROM app_users WHERE id=${user.id} AND active=TRUE LIMIT 1`;
      if(!current.length||!(await verifyPassword(password,current[0].password_hash)))return send(res,403,{code:'CURRENT_PASSWORD_INCORRECT',error:'La contraseña actual no coincide.'});
      const rows=await sql`WITH changed AS (
        UPDATE app_users SET session_version=COALESCE(session_version,0)+1
          WHERE id=${user.id} AND active=TRUE AND password_setup_pending=FALSE
            AND password_hash=${current[0].password_hash} AND COALESCE(session_version,0)=${Number(user.session_version||0)}
          RETURNING id,business_id,session_version
      ), logged AS (
        INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT business_id,id,'auth.other_sessions_revoked','user',id::text,'{}'::jsonb FROM changed
          RETURNING id
      ) SELECT id,session_version FROM changed`;
      if(!rows.length)return send(res,409,{code:'ACCOUNT_ACCESS_CHANGED',error:'Tu cuenta cambió. Volvé a iniciar sesión.'});
      return send(res,200,{ok:true,message:'Las demás sesiones quedaron cerradas.'},{'Set-Cookie':sessionCookie(rows[0].id,rows[0].session_version,user.is_platform_admin===true)});
    }
    if (path === '/api/auth/change-password' && req.method === 'POST') {
      const user=await authenticated(req,res,false,true);
      if(!user)return;
      const input=body(req);
      const currentPassword=typeof input.currentPassword==='string'?input.currentPassword:'';
      const newPassword=input.newPassword;
      if(!currentPassword || currentPassword.length>200)return send(res,400,{error:'Ingresá una contraseña actual válida.'});
      if(!validPassword(newPassword))return send(res,400,{error:'La nueva contraseña debe tener entre 12 y 200 caracteres.'});
      if(currentPassword===newPassword)return send(res,400,{error:'Elegí una contraseña diferente de la actual.'});
      const sql=await ensureSchema();
      const current=await sql`SELECT password_hash FROM app_users WHERE id=${user.id} AND active=TRUE LIMIT 1`;
      if(!current.length || !(await verifyPassword(currentPassword,current[0].password_hash)))
        return send(res,401,{code:'CURRENT_PASSWORD_INCORRECT',error:'La contraseña actual no coincide.'});
      const passwordHash=await hashPassword(newPassword);
      const rows=await sql`UPDATE app_users SET password_hash=${passwordHash},
        session_version=COALESCE(session_version,0)+1
        WHERE id=${user.id} AND active=TRUE AND password_setup_pending=FALSE
          AND password_hash=${current[0].password_hash}
          AND COALESCE(session_version,0)=${Number(user.session_version||0)}
        RETURNING id,name,email,role,active,business_id,is_platform_admin,session_version`;
      if(!rows.length)return send(res,409,{code:'ACCOUNT_ACCESS_CHANGED',error:'El acceso de esta cuenta cambió mientras actualizabas la contraseña. Iniciá sesión nuevamente para continuar.'});
      return send(res,200,{ok:true,user:publicUser(rows[0])},{'Set-Cookie':sessionCookie(rows[0].id,rows[0].session_version,rows[0].is_platform_admin===true)});
    }
    if (path === '/api/auth/login' && req.method === 'POST') {
      if (!sameOrigin(req)) return send(res,403,{error:'Solicitud no permitida.'});
      const sql = await ensureSchema(); const input = body(req);
      const email = String(input.email || '').trim().toLowerCase(); const password = typeof input.password === 'string' ? input.password : '';
      if (!email || email.length > 254 || !password || password.length > 200) return send(res,400,{error:'Ingresá tu correo y contraseña válidos.'});
      setRequestContext({ loginEmail: email });
      const normalizedIp = requestIp(req) || '';
      const ipHash = normalizedIp ? crypto.createHmac('sha256', secret('SESSION_SECRET')).update(normalizedIp).digest('hex') : '';
      setRequestContext({ ipHash });
      // Both lockout checks are scoped to the same signed login context.
      // Batch the independent reads in one database round trip; keep IP priority
      // and reject blocked requests before fetching credentials or hashing.
      const [ipAttempt,attempts] = ipHash
        ? await sql.transaction([
            sql`SELECT failures,locked_until FROM app_login_ip_attempts WHERE ip_hash=${ipHash} LIMIT 1`,
            sql`SELECT failures,locked_until FROM app_login_attempts WHERE email=${email} LIMIT 1`
          ])
        : [[],await sql`SELECT failures,locked_until FROM app_login_attempts WHERE email=${email} LIMIT 1`];
      if(ipAttempt[0]?.locked_until && new Date(ipAttempt[0].locked_until).getTime()>Date.now()){
        return send(res,429,{error:'Se alcanzó el límite de intentos desde esta conexión. Probá nuevamente dentro de unos minutos.'});
      }
      if (attempts[0]?.locked_until && new Date(attempts[0].locked_until).getTime()>Date.now()) {
        try { await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address) VALUES(NULL,NULL,'auth.login_blocked','authentication',NULL,${JSON.stringify({email,failures:Number(attempts[0].failures||0)})}::jsonb,${requestIp(req)})`; } catch (logError) { console.error('No se pudo registrar el bloqueo de acceso:',logError); }
        return send(res,429,{error:'Demasiados intentos. Probá nuevamente dentro de unos minutos.'});
      }
      const licenseSystem = String(process.env.LICENSE_SYSTEM_NAME || 'Mattsystem').trim() || 'Mattsystem';
      const rows = await sql`SELECT u.id,u.name,u.email,u.password_hash,u.role,u.active,u.business_id,u.is_platform_admin,u.session_version,u.permissions,u.password_setup_pending,
          COALESCE(b.active,FALSE) AS business_active,
          lic.license_code, lic.system_name AS license_system_name, lic.status AS license_status, lic.plan AS license_plan,
          lic.expires_at AS license_expires_at, lic.is_valid AS license_is_valid, lic.device_limit,
          lic.modules AS license_modules, lic.is_trial AS license_is_trial,
          lic.trial_started_at AS license_trial_started_at, lic.trial_days AS license_trial_days,
          bc.industry_key AS business_industry, bc.config_mode AS business_config_mode,
          bc.modules AS business_modules
        FROM app_users u
        LEFT JOIN businesses b ON b.id=u.business_id
        LEFT JOIN app_business_config bc ON bc.business_id=u.business_id
        LEFT JOIN LATERAL (
          SELECT l.license_code,l.system_name,l.status,l.expires_at,l.device_limit,l.modules,l.plan,
            l.is_trial,l.trial_started_at,l.trial_days,
            (l.status='active' AND (l.expires_at IS NULL OR l.expires_at >= CURRENT_DATE)) AS is_valid
          FROM app_licenses l
          WHERE l.business_id=u.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${licenseSystem}))
          ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at >= CURRENT_DATE)) DESC, l.created_at DESC
          LIMIT 1
        ) lic ON TRUE
        WHERE lower(u.email)=${email} LIMIT 1`; const u = rows[0];
      if (!(await verifyLoginPassword(password,u?.password_hash,Boolean(u?.active && u.password_setup_pending!==true)))) {
        await sql`INSERT INTO app_login_attempts(email,failures,locked_until,updated_at) VALUES(${email},1,NULL,NOW()) ON CONFLICT(email) DO UPDATE SET failures=CASE WHEN app_login_attempts.updated_at<NOW()-INTERVAL '15 minutes' THEN 1 ELSE app_login_attempts.failures+1 END, locked_until=CASE WHEN (CASE WHEN app_login_attempts.updated_at<NOW()-INTERVAL '15 minutes' THEN 1 ELSE app_login_attempts.failures+1 END)>=6 THEN NOW()+INTERVAL '15 minutes' ELSE NULL END, updated_at=NOW()`;
        if (ipHash) await sql`INSERT INTO app_login_ip_attempts(ip_hash,failures,locked_until,updated_at) VALUES(${ipHash},1,NULL,NOW()) ON CONFLICT(ip_hash) DO UPDATE SET failures=CASE WHEN app_login_ip_attempts.updated_at<NOW()-INTERVAL '15 minutes' THEN 1 ELSE app_login_ip_attempts.failures+1 END, locked_until=CASE WHEN (CASE WHEN app_login_ip_attempts.updated_at<NOW()-INTERVAL '15 minutes' THEN 1 ELSE app_login_ip_attempts.failures+1 END)>=12 THEN NOW()+INTERVAL '15 minutes' ELSE NULL END, updated_at=NOW()`;
        try { await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address) VALUES(NULL,NULL,'auth.login_failed','authentication',NULL,${JSON.stringify({email})}::jsonb,${requestIp(req)})`; } catch (logError) { console.error('No se pudo registrar el intento fallido:',logError); }
        return send(res,401,{error:'Correo o contraseña incorrectos.'});
      }
      if(u.is_platform_admin!==true && u.business_active===false){
        return send(res,403,{code:'BUSINESS_INACTIVE',error:'Este negocio está desactivado. Contactá al administrador para reactivar el acceso.'});
      }
      if(u.is_platform_admin!==true){
        const maintenance=await sql`SELECT message,(enabled AND (starts_at IS NULL OR starts_at<=NOW()) AND (ends_at IS NULL OR ends_at>NOW())) AS active FROM app_platform_maintenance WHERE id=1 LIMIT 1`;
        if(maintenance[0]?.active===true)return send(res,503,{code:'PLATFORM_MAINTENANCE',error:maintenance[0].message||'MATTSYSTEM está temporalmente en mantenimiento.'});
      }
      // La cuota de dispositivos se aplica solo a licencias vigentes con límite configurado.
      // Un lock por negocio serializa las altas sin exigir permiso de escritura sobre licencias.
      setRequestContext({ userId: String(u.id), businessId: u.business_id || '', isPlatformAdmin: u.is_platform_admin === true });
      let issuedDeviceToken = '';
      if (u.is_platform_admin !== true && u.license_is_valid === true &&
          Number.isInteger(Number(u.device_limit)) && Number(u.device_limit) > 0 && u.business_id) {
        const suppliedToken = deviceTokenCookie(req);
        const rawDeviceToken = suppliedToken && /^[A-Za-z0-9_-]{40,100}$/.test(suppliedToken)
          ? suppliedToken : crypto.randomBytes(32).toString('base64url');
        const deviceHash = crypto.createHash('sha256').update(rawDeviceToken).digest('hex');
        // La lectura ocurre en una sentencia posterior al lock para ver las altas ya confirmadas.
        const [,registration] = await sql.transaction([
          sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-device:' || ${String(u.business_id)}::text, 0))`,
          sql`
          WITH selected_license AS MATERIALIZED (
            SELECT l.id,l.device_limit FROM app_licenses l
            WHERE l.business_id=${u.business_id}
              AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${licenseSystem}))
              AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)
            ORDER BY l.created_at DESC LIMIT 1
          ),
          existing AS MATERIALIZED (
            SELECT d.id,d.revoked_at FROM app_device_registrations d
            WHERE d.business_id=${u.business_id} AND d.device_hash=${deviceHash}
          ),
          active_count AS MATERIALIZED (
            SELECT COUNT(*)::int AS total FROM app_device_registrations d
            CROSS JOIN selected_license l
            WHERE d.business_id=${u.business_id} AND d.revoked_at IS NULL
          ),
          touched_existing AS (
            UPDATE app_device_registrations d
            SET last_seen_at=NOW(),user_id=${u.id}
            WHERE d.business_id=${u.business_id} AND d.device_hash=${deviceHash} AND d.revoked_at IS NULL
              AND EXISTS(SELECT 1 FROM selected_license)
            RETURNING d.id
          ),
          inserted AS (
            INSERT INTO app_device_registrations(business_id,user_id,device_hash,label)
            SELECT ${u.business_id},${u.id},${deviceHash},'Dispositivo registrado'
            FROM selected_license l CROSS JOIN active_count c
            WHERE NOT EXISTS(SELECT 1 FROM existing)
              AND (l.device_limit IS NULL OR c.total < l.device_limit)
            ON CONFLICT(business_id,device_hash) DO UPDATE
              SET last_seen_at=NOW(),user_id=EXCLUDED.user_id
              WHERE app_device_registrations.revoked_at IS NULL
            RETURNING id
          )
          SELECT (EXISTS(SELECT 1 FROM touched_existing) OR EXISTS(SELECT 1 FROM inserted)) AS allowed,
                 (SELECT total FROM active_count) AS active_devices,
                 (SELECT device_limit FROM selected_license) AS device_limit,
                 EXISTS(SELECT 1 FROM existing WHERE revoked_at IS NOT NULL) AS was_revoked
          `
        ]);
        if (registration[0]?.allowed !== true) {
          const limit = Number(registration[0]?.device_limit ?? u.device_limit);
          const count = Number(registration[0]?.active_devices ?? 0);
          const message = registration[0]?.was_revoked
            ? 'Este dispositivo fue revocado. Contactá al dueño del negocio para habilitarlo nuevamente.'
            : 'Se alcanzó el límite de dispositivos de la licencia (' + count + '/' + limit + '). El dueño del negocio debe revocar un dispositivo anterior.';
          return send(res,403,{code:'DEVICE_LIMIT_REACHED',error:message,devices:{active:count,limit}});
        }
        issuedDeviceToken = rawDeviceToken;
      }
      // Generar la cookie antes de registrar el acceso como exitoso.
      const issuedCookie = sessionCookie(u.id,u.session_version,u.is_platform_admin===true);
      await registerIssuedSession(req,u,issuedCookie);
      await sql`DELETE FROM app_login_attempts WHERE email=${email}`;
      if (ipHash) await sql`DELETE FROM app_login_ip_attempts WHERE ip_hash=${ipHash}`;
      try { await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address) VALUES(${u.business_id||null},${u.id},'auth.login_success','authentication',${u.id},${JSON.stringify({email:u.email})}::jsonb,${requestIp(req)})`; } catch (logError) { console.error('No se pudo registrar el acceso:',logError); }
      await attachCatalogPermission(u);
      return send(res,200,{user:publicUser(u)},{'Set-Cookie':issuedDeviceToken ? [issuedCookie,deviceTokenCookieHeader(issuedDeviceToken)] : issuedCookie});
    }
    if (path === '/api/admin/database-info' && req.method === 'GET') {
      // Use the same revocation and account checks as every other admin route.
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      const rows = await sql`SELECT current_database() AS database, current_user AS database_role, inet_server_addr()::text AS server_address, inet_server_port() AS server_port, version() AS server_version`;
      let configuredHost = null;
      try { const activeDatabaseUrl = process.env.DATABASE_URL_RUNTIME || process.env.DATABASE_URL; configuredHost = activeDatabaseUrl ? new URL(activeDatabaseUrl).hostname : (process.env.PGHOST || process.env.POSTGRES_HOST || null); } catch (_) {}
      const info = rows[0] || {};
      return send(res,200,{
        provider: configuredHost && configuredHost.includes('neon.tech') ? 'Neon' : (configuredHost ? 'PostgreSQL compatible' : 'unknown'),
        configuredHost,
        database: info.database || null,
        databaseRole: info.database_role || null,
        serverAddress: info.server_address || null,
        serverPort: info.server_port || null,
        serverVersion: info.server_version || null,
        environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
        vercelProject: process.env.VERCEL_PROJECT_NAME || null,
        vercelRegion: process.env.VERCEL_REGION || null,
        deploymentId: process.env.VERCEL_DEPLOYMENT_ID || null,
        gitCommit: process.env.VERCEL_GIT_COMMIT_SHA || null,
        gitBranch: process.env.VERCEL_GIT_COMMIT_REF || null,
        readOnly: true
      });
    }
    if (path === '/api/admin/health') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const healthQueries=[
        sql`SELECT current_database() AS name,pg_database_size(current_database())::bigint AS bytes,version() AS server_version`,
        sql`SELECT (SELECT COUNT(*)::int FROM businesses) AS businesses,
          (SELECT COUNT(*)::int FROM businesses WHERE active=TRUE) AS active_businesses,
          (SELECT COUNT(*)::int FROM app_users WHERE active=TRUE) AS active_users`,
        sql`WITH current_backup_schema AS MATERIALIZED (
          SELECT public.app_operational_backup_fingerprint() AS fingerprint
        ), copies AS MATERIALIZED (
          SELECT business_id,created_at,restored_at,
            checksum=encode(public.digest(convert_to(payload::text,'UTF8'),'sha256'::text),'hex') AS valid,
            COALESCE(payload->>'format'='mattsystem-business-operational' AND payload->'version'='2'::jsonb
              AND payload->>'scope'='operational' AND payload->>'businessId'=business_id::text
              AND payload->>'schemaFingerprint'=s.fingerprint,FALSE) AS schema_compatible
          FROM app_business_backups CROSS JOIN current_backup_schema s
        ), active_tenants AS MATERIALIZED (
          SELECT b.id FROM businesses b WHERE b.active=TRUE AND NOT EXISTS(
            SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL
          )
        ) SELECT COUNT(*)::int AS total,COUNT(*) FILTER(WHERE valid)::int AS valid,
          COUNT(*) FILTER(WHERE valid AND schema_compatible)::int AS compatible,
          MAX(created_at) AS latest_at,MAX(restored_at) AS latest_restore_at,
          MAX(created_at) FILTER(WHERE valid AND schema_compatible) AS latest_compatible_at,
          (SELECT COUNT(*)::int FROM active_tenants b WHERE NOT EXISTS(
            SELECT 1 FROM copies bb WHERE bb.business_id=b.id AND bb.created_at>=NOW()-INTERVAL '7 days' AND bb.valid AND bb.schema_compatible
          )) AS businesses_missing_backup FROM copies`,
        sql`SELECT COUNT(*) FILTER(WHERE status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE))::int AS active,
          COUNT(*) FILTER(WHERE status='active' AND expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+7)::int AS expiring_7d,
          COUNT(*) FILTER(WHERE status<>'active' OR (expires_at IS NOT NULL AND expires_at<CURRENT_DATE))::int AS inactive,
          COUNT(*) FILTER(WHERE status='suspended')::int AS suspended,
          COUNT(*) FILTER(WHERE expires_at IS NOT NULL AND expires_at<CURRENT_DATE)::int AS expired,
          COUNT(*) FILTER(WHERE is_trial=TRUE AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE))::int AS active_trials,
          COUNT(*) FILTER(WHERE is_trial=TRUE AND (status<>'active' OR (expires_at IS NOT NULL AND expires_at<CURRENT_DATE)))::int AS expired_trials,
          COUNT(*) FILTER(WHERE device_limit IS NOT NULL AND device_limit>0)::int AS device_limits_configured,
          COUNT(*) FILTER(WHERE device_limit IS NOT NULL AND device_limit>0 AND NOT EXISTS(SELECT 1 FROM app_device_registrations d WHERE d.business_id=app_licenses.business_id AND d.revoked_at IS NULL))::int AS device_limits_without_devices,
          (SELECT COUNT(*)::int FROM (
            SELECT DISTINCT ON (business_id) business_id,user_limit FROM app_licenses
            WHERE LOWER(BTRIM(system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')}))
              AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
            ORDER BY business_id,created_at DESC
          ) l WHERE l.user_limit IS NOT NULL AND l.user_limit>0 AND
            (SELECT COUNT(*) FROM app_users u WHERE u.business_id=l.business_id AND u.active=TRUE
              AND u.role IN ('employee','supervisor') AND u.is_platform_admin=FALSE)>l.user_limit) AS user_limit_exceeded
          FROM app_licenses`,
        sql`SELECT COUNT(*)::int AS payments_30d,COALESCE(SUM(amount),0)::numeric(14,2) AS paid_amount_30d FROM app_license_payments WHERE voided_at IS NULL AND paid_at>NOW()-INTERVAL '30 days'`,
        sql`SELECT COUNT(*) FILTER(WHERE created_at>NOW()-INTERVAL '24 hours')::int AS events_24h,
          COUNT(*) FILTER(WHERE created_at>NOW()-INTERVAL '24 hours' AND (category IN ('js_error','promise_rejection') OR (category='api_error' AND message ~ 'respondió HTTP 5[0-9]{2}|fallo de red')) AND message NOT LIKE '%signal is aborted without reason%')::int AS errors_24h,
          COUNT(*) FILTER(WHERE category='api_slow' AND created_at>NOW()-INTERVAL '24 hours' AND duration_ms>=5000)::int AS slow_api_24h,
          COUNT(*) FILTER(WHERE category='api_slow' AND duration_ms>10000)::int AS critical_api_24h,
          COALESCE(ROUND(AVG(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error')))::int,0) AS avg_ms,
          COALESCE((percentile_cont(0.95) WITHIN GROUP (ORDER BY duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error') AND duration_ms IS NOT NULL))::int,0) AS p95_ms,
          COUNT(duration_ms) FILTER(WHERE category IN ('api_request','api_slow','api_error'))::int AS latency_samples
          FROM app_health_events WHERE created_at>NOW()-INTERVAL '24 hours'`,
        sql`SELECT id,captured_at,overall_status,metrics FROM app_health_snapshots ORDER BY captured_at DESC LIMIT 30`,
        sql`SELECT COUNT(*)::int AS events_24h, COUNT(*) FILTER(WHERE action IN ('auth.login_failed','auth.login_blocked'))::int AS failed_logins_24h FROM app_audit_logs WHERE created_at>NOW()-INTERVAL '24 hours'`,
        sql`SELECT COUNT(*) FILTER(WHERE LOWER(status) NOT IN ('resolved','closed','cancelled'))::int AS open FROM app_support_tickets`,
        sql`SELECT date_trunc('day',captured_at) AS period,COUNT(*)::int AS checks,COUNT(*) FILTER(WHERE overall_status='critical')::int AS critical,COUNT(*) FILTER(WHERE overall_status='warning')::int AS warnings FROM app_health_snapshots WHERE captured_at>NOW()-INTERVAL '90 days' GROUP BY 1 ORDER BY 1 DESC LIMIT 90`,
        sql`SELECT date_trunc('week',captured_at) AS period,COUNT(*)::int AS checks,COUNT(*) FILTER(WHERE overall_status='critical')::int AS critical,COUNT(*) FILTER(WHERE overall_status='warning')::int AS warnings FROM app_health_snapshots WHERE captured_at>NOW()-INTERVAL '90 days' GROUP BY 1 ORDER BY 1 DESC LIMIT 26`,
        sql`SELECT date_trunc('month',captured_at) AS period,COUNT(*)::int AS checks,COUNT(*) FILTER(WHERE overall_status='critical')::int AS critical,COUNT(*) FILTER(WHERE overall_status='warning')::int AS warnings FROM app_health_snapshots WHERE captured_at>NOW()-INTERVAL '12 months' GROUP BY 1 ORDER BY 1 DESC LIMIT 12`,
        sql`WITH runs AS (
          SELECT created_at AS at,status='completed' AS completed FROM app_backup_log WHERE business_id IS NULL AND details->>'source'='daily_cron'
          UNION ALL SELECT captured_at,CASE WHEN metrics->'checks'->'backups'->>'failedToday' ~ '^[0-9]+$' THEN
            (metrics->'checks'->'backups'->>'failedToday')='0' AND COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')='0' END
          FROM app_health_snapshots WHERE metrics->>'source'='daily_backup_cron'
            AND ((metrics->'checks'->'backups'->>'createdToday'='0' AND metrics->'checks'->'backups'->>'failedToday'='0')
              OR COALESCE(metrics->'checks'->'backups'->>'loggingFailed','0')<>'0')
        ), summary AS (SELECT MAX(at) FILTER(WHERE completed) AS latest_success,MAX(at) AS latest_run FROM runs)
        SELECT latest_success,latest_run,(SELECT COUNT(*)::int FROM runs WHERE completed=FALSE AND at>NOW()-INTERVAL '7 days' AND (latest_success IS NULL OR at>latest_success)) AS failures_7d FROM summary`,
        sql`SELECT COUNT(*) FILTER(WHERE locked_until>NOW())::int AS locked_accounts,COUNT(*) FILTER(WHERE updated_at>NOW()-INTERVAL '24 hours' AND failures>0)::int AS accounts_with_failures,COALESCE(MAX(failures),0)::int AS max_failures FROM app_login_attempts`,
        sql`SELECT COUNT(*)::int AS applied_count,MAX(applied_at) AS latest_applied_at,BOOL_OR(version='053_system_health_observability') AS health_migration_applied FROM schema_migrations`,
        sql`SELECT COUNT(*) FILTER(WHERE active=TRUE)::int AS active,COUNT(*) FILTER(WHERE implemented=TRUE)::int AS implemented,COUNT(*) FILTER(WHERE active=TRUE AND implemented=FALSE)::int AS active_unimplemented FROM app_module_catalog`,
        sql`SELECT
          (SELECT version FROM app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) AS latest_version,
          (SELECT published_at FROM app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) AS latest_published_at,
          (SELECT delivery_ready FROM app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1) AS latest_delivery_ready,
          (SELECT COUNT(*)::int FROM app_releases WHERE status='published' AND artifact_content IS NOT NULL AND (artifact_sha256 IS NULL OR encode(public.digest(convert_to(artifact_content,'UTF8'),'sha256'),'hex')<>artifact_sha256)) AS invalid_artifacts,
          (SELECT COUNT(*)::int FROM app_releases WHERE status='published' AND artifact_content IS NULL) AS unverifiable_artifacts,
          (SELECT COUNT(*)::int FROM app_business_versions bv JOIN businesses b ON b.id=bv.business_id WHERE b.active=TRUE AND bv.target_release_id IS NOT NULL AND bv.installed_release_id IS DISTINCT FROM bv.target_release_id) AS pending_business_updates,
          (SELECT COUNT(*)::int FROM app_version_upgrade_requests WHERE applied_at IS NULL AND status NOT IN ('applied','rejected','cancelled')) AS pending_upgrade_requests`
      ];
      const [healthA,healthB,healthC,vercelDeployment,routeSummary]=await Promise.all([
        sql.transaction(healthQueries.slice(0,6)),sql.transaction(healthQueries.slice(6,11)),
        sql.transaction(healthQueries.slice(11)),getVercelDeploymentHealth(),healthReview.routeSummary(sql)
      ]);
      const [database,counts,backups,licenses,payments,events,history,audit,tickets,dailyTrend,weeklyTrend,monthlyTrend,backupCron,securityStats,schemaStatus,moduleStatus,versionStatus]=[...healthA,...healthB,...healthC];
      const dbPingStarted=Date.now();
      await sql`SELECT 1 AS ok`;
      const dbPingMs=Date.now()-dbPingStarted;
      const dbInfo=database[0]||{}, totals=counts[0]||{}, backup=backups[0]||{}, lic=licenses[0]||{}, ev=events[0]||{}, perf=ev, cron=backupCron[0]||{}, security=securityStats[0]||{}, schema=schemaStatus[0]||{}, modules=moduleStatus[0]||{}, versions=versionStatus[0]||{};
      const backupAgeHours=backup.latest_compatible_at?Math.max(0,Math.round((Date.now()-new Date(backup.latest_compatible_at).getTime())/3600000)):null;
      const backupCronAgeHours=cron.latest_run?Math.max(0,Math.round((Date.now()-new Date(cron.latest_run).getTime())/3600000)):null;
      const backupCronOverdue=Number(totals.active_businesses||0)>0&&(backupCronAgeHours===null||backupCronAgeHours>36);
      const checks={
        database:{status:schema.health_migration_applied===true?'operational':'warning',name:dbInfo.name,sizeBytes:Number(dbInfo.bytes||0),serverVersion:String(dbInfo.server_version||'').split(' ').slice(0,2).join(' '),pingMs:dbPingMs,appliedMigrations:Number(schema.applied_count||0),latestMigrationAt:schema.latest_applied_at||null,healthMigrationApplied:schema.health_migration_applied===true},
        backups:{status:healthReview.backupCoverageStatus({active:totals.active_businesses,total:backup.total,valid:backup.valid,compatible:backup.compatible,missing:backup.businesses_missing_backup,failures:cron.failures_7d,cronOverdue:backupCronOverdue}),total:Number(backup.total||0),valid:Number(backup.valid||0),compatible:Number(backup.compatible||0),latestAt:backup.latest_at||null,latestCompatibleAt:backup.latest_compatible_at||null,latestRestoreAt:backup.latest_restore_at||null,ageHours:backupAgeHours,businessesMissingBackup:Number(backup.businesses_missing_backup||0),latestCronSuccess:cron.latest_success||null,latestCronRun:cron.latest_run||null,cronAgeHours:backupCronAgeHours,cronOverdue:backupCronOverdue,cronFailures7d:Number(cron.failures_7d||0),providerSnapshots:'not_verified',restoreDrill:'not_verified'},
        application:{status:Number(ev.errors_24h||0)>0||healthReview.shouldAlert(ev.slow_api_24h,ev.critical_api_24h)?'warning':'operational',events24h:Number(ev.events_24h||0),errors24h:Number(ev.errors_24h||0),slowApi24h:Number(ev.slow_api_24h||0),criticalApi24h:Number(ev.critical_api_24h||0),routeSummary,latencySamples:Number(perf.latency_samples||0),avgApiMs:Number(perf.avg_ms||0),p95ApiMs:Number(perf.p95_ms||0)},
        security:{status:Number(security.locked_accounts||0)>0?'warning':'operational',lockedAccounts:Number(security.locked_accounts||0),accountsWithFailures:Number(security.accounts_with_failures||0),maxFailures:Number(security.max_failures||0)},
        deviceLimits:{status:Number(lic.device_limits_configured||0)===0?'not_applicable':Number(lic.device_limits_without_devices||0)>0?'warning':'operational',configured:Number(lic.device_limits_configured||0),withoutRegisteredDevices:Number(lic.device_limits_without_devices||0),enforcement:'verified',reason:Number(lic.device_limits_without_devices||0)>0?'Hay negocios con límite de dispositivos sin equipos registrados.':'Los negocios con límite de dispositivos tienen equipos activos registrados.'},
        modules:{status:Number(modules.active_unimplemented||0)>0?'critical':'operational',active:Number(modules.active||0),implemented:Number(modules.implemented||0),activeUnimplemented:Number(modules.active_unimplemented||0)},
        versions:{latestPublishedVersion:versions.latest_version||null,latestPublishedAt:versions.latest_published_at||null,latestDeliveryReady:versions.latest_delivery_ready===true,invalidPublishedArtifacts:Number(versions.invalid_artifacts||0),unverifiablePublishedArtifacts:Number(versions.unverifiable_artifacts||0),pendingBusinessUpdates:Number(versions.pending_business_updates||0),pendingUpgradeRequests:Number(versions.pending_upgrade_requests||0)},
        licenses:{active:Number(lic.active||0),expiring7d:Number(lic.expiring_7d||0),inactive:Number(lic.inactive||0),suspended:Number(lic.suspended||0),expired:Number(lic.expired||0),activeTrials:Number(lic.active_trials||0),expiredTrials:Number(lic.expired_trials||0),deviceLimitsConfigured:Number(lic.device_limits_configured||0),userLimitExceeded:Number(lic.user_limit_exceeded||0),payments30d:Number(payments[0]?.payments_30d||0),paidAmount30d:Number(payments[0]?.paid_amount_30d||0)},
        platform:{environment:process.env.VERCEL_ENV||process.env.NODE_ENV||'unknown',project:process.env.VERCEL_PROJECT_NAME||null,region:process.env.VERCEL_REGION||null,deploymentId:process.env.VERCEL_DEPLOYMENT_ID||null,commit:process.env.VERCEL_GIT_COMMIT_SHA||null,branch:process.env.VERCEL_GIT_COMMIT_REF||null,externalLogs:'not_connected',deployment:vercelDeployment}
      };
      const alerts=[];
      if(checks.backups.status==='unknown')alerts.push({level:'warning',title:'No hay respaldos internos registrados',detail:'Todavía no existe un respaldo de negocio que se pueda verificar.'});
      else if(Number(backup.valid)<Number(backup.total))alerts.push({level:'critical',title:'Hay respaldos con checksum inválido',detail:'Revisá la integridad de los respaldos antes de restaurar.'});
      if(backupAgeHours!==null&&backupAgeHours>168)alerts.push({level:'warning',title:'Respaldo compatible desactualizado',detail:'El último respaldo compatible tiene '+backupAgeHours+' horas.'});
      if(Number(ev.errors_24h||0)>0)alerts.push({level:'warning',title:'Errores de aplicación detectados',detail:Number(ev.errors_24h)+' errores registrados en las últimas 24 horas.'});
      if(Number(ev.slow_api_24h||0)>0)alerts.push({level:healthReview.shouldAlert(ev.slow_api_24h,ev.critical_api_24h)?'warning':'info',title:'Solicitudes lentas detectadas',detail:Number(ev.slow_api_24h)===1?'Una solicitud superó los 5 segundos en las últimas 24 horas.':Number(ev.slow_api_24h)+' solicitudes superaron los 5 segundos en las últimas 24 horas.'});
      if(Number(backup.businesses_missing_backup||0)>0)alerts.push({level:'warning',title:'Negocios sin respaldo compatible reciente',detail:Number(backup.businesses_missing_backup)+' negocio(s) activos no tienen una copia con checksum y estructura vigentes en los últimos 7 días.'});
      if(backupCronOverdue)alerts.push({level:'warning',title:'Revisión automática de respaldos pendiente',detail:backupCronAgeHours===null?'No hay ejecución diaria registrada.':'La última revisión diaria fue hace '+backupCronAgeHours+' horas.'});
      if(Number(cron.failures_7d||0)>0)alerts.push({level:'critical',title:'Falló una tarea de respaldo',detail:Number(cron.failures_7d)+' ejecución(es) fallidas registradas en los últimos 7 días.'});
      if(Number(security.locked_accounts||0)>0)alerts.push({level:'warning',title:'Cuentas bloqueadas por seguridad',detail:Number(security.locked_accounts)+' cuenta(s) tienen un bloqueo activo por intentos fallidos.'});
      if(Number(modules.active_unimplemented||0)>0)alerts.push({level:'critical',title:'Módulos activos sin implementación',detail:Number(modules.active_unimplemented)+' módulo(s) figuran activos en el catálogo, pero todavía no están implementados.'});
      if(Number(versions.invalid_artifacts||0)>0)alerts.push({level:'critical',title:'Paquetes de versión con checksum incorrecto',detail:Number(versions.invalid_artifacts)+' paquete(s) publicados tienen contenido cuyo checksum no coincide.'});
      if(Number(versions.unverifiable_artifacts||0)>0)alerts.push({level:'warning',title:'Paquetes publicados no verificables',detail:Number(versions.unverifiable_artifacts)+' paquete(s) publicados no conservan el contenido necesario para verificar el checksum o entregar el archivo.'});
      if(versions.latest_version&&!versions.latest_delivery_ready)alerts.push({level:'warning',title:'La última versión no está lista para entrega',detail:'La versión '+versions.latest_version+' no tiene un paquete marcado como listo para distribuir.'});
      if(Number(versions.pending_business_updates||0)>0)alerts.push({level:'info',title:'Actualizaciones asignadas pendientes',detail:Number(versions.pending_business_updates)+' negocio(s) tienen una versión objetivo todavía no instalada.'});
      if(Number(versions.pending_upgrade_requests||0)>0)alerts.push({level:'info',title:'Solicitudes de actualización pendientes',detail:Number(versions.pending_upgrade_requests)+' solicitud(es) de actualización todavía no fueron aplicadas.'});
      if(Number(lic.device_limits_without_devices||0)>0)alerts.push({level:'warning',title:'Negocios con dispositivos sin registrar',detail:Number(lic.device_limits_without_devices)+' negocio(s) con límite de dispositivos todavía no tienen equipos activos registrados.'});
      if(schema.health_migration_applied!==true)alerts.push({level:'critical',title:'Migración de observabilidad no aplicada',detail:'La base de datos no registra la migración 053 requerida por el panel de salud.'});
      if(!vercelDeployment.configured)alerts.push({level:'warning',title:'Vercel no está conectado al panel',detail:'Agregá VERCEL_API_TOKEN en las variables de entorno de Vercel para consultar el estado real de los despliegues.'});
      else if(vercelDeployment.status==='critical')alerts.push({level:'critical',title:'El despliegue consultado de Vercel falló',detail:'El proveedor informa estado '+(vercelDeployment.latest?.readyState||'ERROR')+'. Revisá el build antes de publicar.'});
      else if(vercelDeployment.status==='warning')alerts.push({level:'warning',title:'Despliegue de Vercel en proceso o cancelado',detail:'El despliegue consultado informa estado '+(vercelDeployment.latest?.readyState||'BUILDING')+'.'});
      else if(vercelDeployment.status==='unknown')alerts.push({level:'warning',title:'No se pudo verificar Vercel',detail:vercelDeployment.reason==='missing_credentials'?'Faltan VERCEL_API_TOKEN y VERCEL_PROJECT_ID (o VERCEL_PROJECT_NAME) en el entorno.':'La consulta al proveedor no devolvió un estado verificable: '+(vercelDeployment.reason||'causa desconocida')+'.'});
      if(Number(lic.expiring_7d||0)>0)alerts.push({level:'info',title:'Licencias próximas a vencer',detail:Number(lic.expiring_7d)+' licencias vencen dentro de 7 días.'});
      if(Number(lic.user_limit_exceeded||0)>0)alerts.push({level:'warning',title:'Límite de usuarios superado',detail:Number(lic.user_limit_exceeded)+' negocio(s) superan el límite de usuarios de su licencia.'});
      if(Number(lic.expired_trials||0)>0)alerts.push({level:'info',title:'Pruebas vencidas',detail:Number(lic.expired_trials)+' prueba(s) gratuita(s) están vencidas.'});
      const critical=alerts.some(a=>a.level==='critical'),warning=alerts.some(a=>a.level==='warning');
      const overall=critical?'critical':warning?'warning':'healthy';
      const metrics={totals:{businesses:Number(totals.businesses||0),activeBusinesses:Number(totals.active_businesses||0),activeUsers:Number(totals.active_users||0),openTickets:Number(tickets[0]?.open||0),auditEvents24h:Number(audit[0]?.events_24h||0),failedLogins24h:Number(audit[0]?.failed_logins_24h||0)},checks,alerts};
      const latest=history[0];let freshHistory=history;
      if(!latest||Date.now()-new Date(latest.captured_at).getTime()>15*60*1000){
        const inserted=await sql`INSERT INTO app_health_snapshots(overall_status,metrics) VALUES(${overall},${JSON.stringify(metrics)}::jsonb) RETURNING id,captured_at,overall_status,metrics`;
        freshHistory=[...inserted,...history].slice(0,30);
      }
      return send(res,200,{capturedAt:new Date().toISOString(),overall,metrics,history:freshHistory,trends:{daily:dailyTrend,weekly:weeklyTrend,monthly:monthlyTrend}});
    }
    if (path === '/api/health/events') {
      const user=await authenticated(req,res,false); if(!user)return;
      const sql=db();
      if(req.method!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),telemetry=require('../lib/health-telemetry');
      if(Object.hasOwn(input||{},'events')){
        const events=telemetry.parseNormalBatch(input);
        if(!events)return send(res,400,{error:'Lote de telemetría no válido.'});
        const saved=await sql`INSERT INTO app_health_events(business_id,actor_user_id,category,message,route,duration_ms)
          SELECT ${user.business_id||null}::uuid,${user.id}::uuid,e.category,e.message,e.route,e.duration
          FROM jsonb_to_recordset(${JSON.stringify(events)}::jsonb) AS e(category text,message text,route text,duration integer) RETURNING id`;
        return send(res,201,{ok:true,accepted:saved.length});
      }
      const event=telemetry.normalizeEvent(input);
      if(!event)return send(res,400,{error:'Tipo de evento no válido.'});
      const {category,message,route,duration}=event;
      const saved=await sql`INSERT INTO app_health_events(business_id,actor_user_id,category,message,route,duration_ms)
        VALUES(${user.business_id||null},${user.id},${category},${message},${route},${duration}) RETURNING id`;
      if(user.is_platform_admin===true&&['js_error','promise_rejection'].includes(category)&&!message.includes('signal is aborted without reason'))await notifyAdminEmail('admin_browser_error');
      return send(res,201,{ok:true,id:saved[0]?.id||null});
    }
    if (path === '/api/admin/security') {
      const admin=await authenticated(req,res,true); if(!admin) return;
      const sql=db();
      if(req.method==='GET'){
        const [counts,attempts,events,users]=await Promise.all([
          sql`SELECT COUNT(*)::int AS total_users,COUNT(*) FILTER(WHERE active=TRUE)::int AS active_users,COUNT(*) FILTER(WHERE active=FALSE)::int AS inactive_users FROM app_users WHERE is_platform_admin=FALSE`,
          sql`SELECT email,failures,locked_until,updated_at FROM app_login_attempts WHERE failures>0 ORDER BY updated_at DESC LIMIT 100`,
          sql`SELECT l.id,l.action,l.details,l.ip_address,l.created_at,u.name AS user_name,u.email AS user_email,b.name AS business_name FROM app_audit_logs l LEFT JOIN app_users u ON u.id=l.actor_user_id LEFT JOIN businesses b ON b.id=l.business_id WHERE l.action IN ('auth.login_success','auth.login_failed','auth.login_blocked') ORDER BY l.created_at DESC LIMIT 100`,
          sql`SELECT u.id,u.name,u.email,u.role,u.active,b.name AS business_name FROM app_users u LEFT JOIN businesses b ON b.id=u.business_id WHERE u.is_platform_admin=FALSE ORDER BY u.active DESC,u.name`
        ]);
        const totals=await sql`SELECT COUNT(*) FILTER(WHERE action='auth.login_success' AND created_at>NOW()-INTERVAL '24 hours')::int AS successful_24h,COUNT(*) FILTER(WHERE action IN ('auth.login_failed','auth.login_blocked') AND created_at>NOW()-INTERVAL '24 hours')::int AS failed_24h FROM app_audit_logs WHERE action IN ('auth.login_success','auth.login_failed','auth.login_blocked')`;
        // Aggregate only; no new IP addresses, e-mails or request payloads are returned.
        // Shared connections can legitimately serve several accounts, so these are
        // review signals, never automatic new bans or proof of an attack.
        let signals={available:false};
        try {
          const rows=await sql`WITH recent_failed_sources AS (
            SELECT ip_address,COUNT(*)::int AS failures,
              COUNT(DISTINCT NULLIF(LOWER(BTRIM(details->>'email')),''))::int AS accounts
            FROM app_audit_logs
            WHERE action='auth.login_failed' AND created_at>NOW()-INTERVAL '1 hour'
              AND ip_address IS NOT NULL AND BTRIM(ip_address::text)<>''
            GROUP BY ip_address
          ) SELECT
            (SELECT COUNT(*)::int FROM app_login_ip_attempts WHERE locked_until>NOW()) AS active_ip_blocks,
            (SELECT COUNT(*)::int FROM app_login_attempts WHERE locked_until>NOW()) AS active_account_blocks,
            COUNT(*) FILTER(WHERE failures>=10)::int AS repeated_sources,
            COUNT(*) FILTER(WHERE failures>=8 AND accounts>=5)::int AS multi_account_sources,
            COALESCE(SUM(failures),0)::int AS recorded_failed_1h
            FROM recent_failed_sources`;
          const row=rows[0]||{};
          const metric=key=>{const value=Number(row[key]);if(!Number.isSafeInteger(value)||value<0)throw new Error('Invalid security aggregate');return value;};
          signals={available:true,windowMinutes:60,activeConnectionBlocks:metric('active_ip_blocks'),activeAccountBlocks:metric('active_account_blocks'),repeatedConnections:metric('repeated_sources'),multiAccountConnections:metric('multi_account_sources'),recordedFailures:metric('recorded_failed_1h'),checkedAt:new Date().toISOString()};
        }catch(error){console.warn('Security signals unavailable',{code:String(error?.code||'unavailable').slice(0,20)});}
        return send(res,200,{summary:{...(counts[0]||{}),...(totals[0]||{}),locked_accounts:signals.available?signals.activeAccountBlocks:attempts.filter(x=>x.locked_until&&new Date(x.locked_until).getTime()>Date.now()).length},attempts,events,users,signals});
      }
      if(req.method==='POST'){
        const input=body(req),userId=String(input.userId||'');
        if(!userId||userId===admin.id)return send(res,400,{error:'Seleccioná otro usuario. No podés revocar tu propia sesión desde este apartado.'});
        const rows=await sql`UPDATE app_users SET session_version=session_version+1 WHERE id=${userId} AND is_platform_admin=FALSE RETURNING id,name,email,business_id`;
        if(!rows.length)return send(res,404,{error:'No se encontró el usuario o no se puede revocar su sesión.'});
        const target=rows[0];
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${target.business_id||null},${admin.id},'auth.sessions_revoked','user',${target.id},${JSON.stringify({name:target.name,email:target.email})}::jsonb)`;
        await notifyAdminEmail('sessions_revoked');
        return send(res,200,{ok:true,message:'Se revocaron las sesiones activas del usuario.',user:{id:target.id,name:target.name,email:target.email}});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/module-catalog') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      // Implemented commercial add-ons have independent gates. Changing a gate never changes prices or contracts.
      if(req.method==='PATCH'){
        const input=body(req),key=String(input.moduleKey||'');
        if(!(/^[a-z][a-z0-9_]{0,59}$/.test(key))||key==='matt_ai'||typeof input.active!=='boolean'||typeof input.expectedActive!=='boolean'||input.active===input.expectedActive||input.confirmed!==true)return send(res,400,{error:'Confirmá el cambio de disponibilidad del complemento.'});
        const rows=await sql`WITH changed AS (
          UPDATE app_module_catalog SET active=${input.active},updated_by=${admin.id},updated_at=NOW()
          WHERE module_key=${key} AND commercial_mode='addon' AND implemented=TRUE AND active=${input.expectedActive}
          RETURNING module_key,title,active,implemented,commercial_mode
        ), audited AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT NULL,${admin.id},'commercial.addon_availability_updated','module_catalog',module_key,
            jsonb_build_object('previousActive',${input.expectedActive}::boolean,'active',active)
          FROM changed RETURNING id
        ) SELECT * FROM changed`;
        if(!rows.length)return send(res,409,{error:'La disponibilidad cambió o el complemento no está disponible. Recargá el catálogo.'});
        return send(res,200,{module:rows[0]},{'Cache-Control':'private, no-store'});
      }
      if(req.method==='GET'){
        const modules=await sql`SELECT module_key,title,description,category,monthly_price,setup_price,active,implemented,sort_order FROM app_module_catalog ORDER BY sort_order,title`;
        const templates=await sql`SELECT industry_key,module_key,enabled_by_default FROM app_industry_templates ORDER BY industry_key,module_key`;
        return send(res,200,{modules,templates});
      }
      if(req.method==='PUT'){
        const input=body(req),items=Array.isArray(input.modules)?input.modules:[input];
        if(!items.length||items.length>100)return send(res,400,{error:'No hay precios válidos para actualizar.'});
        for(const item of items){
          const key=String(item.moduleKey||'').trim();
          const monthly=Number(item.monthlyPrice),setup=Number(item.setupPrice);
          if(!key||!Number.isFinite(monthly)||monthly<0||!Number.isFinite(setup)||setup<0)return send(res,400,{error:'Revisá los precios de los módulos.'});
          const moduleRow=await sql`SELECT implemented FROM app_module_catalog WHERE module_key=${key} LIMIT 1`;
          if(!moduleRow.length)return send(res,404,{error:'No se encontró el módulo '+key+'.'});
          if(moduleRow[0].implemented!==true&&(item.active===true||monthly>0||setup>0))return send(res,409,{error:'El módulo '+key+' todavía no está implementado y no puede comercializarse.'});
          const rows=await sql`UPDATE app_module_catalog SET monthly_price=${monthly},setup_price=${setup},active=CASE WHEN ${typeof item.active==='boolean'}::boolean AND implemented=TRUE THEN ${item.active} ELSE active END,updated_by=${admin.id},updated_at=NOW() WHERE module_key=${key} RETURNING module_key`;
          if(!rows.length)return send(res,404,{error:'No se encontró el módulo '+key+'.'});
        }
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'commercial.catalog_updated','module_catalog','catalog',${JSON.stringify({moduleKeys:items.map(item=>String(item.moduleKey||''))})}::jsonb)`;
        const modules=await sql`SELECT module_key,title,description,category,monthly_price,setup_price,active,implemented,sort_order FROM app_module_catalog ORDER BY sort_order,title`;
        return send(res,200,{ok:true,modules});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/commercial-settings') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT monthly_base,annual_discount_percent,permanent_price,full_sale_price,setup_fee,currency FROM app_commercial_settings WHERE setting_key='default' LIMIT 1`;
        return send(res,200,{settings:rows[0]||null});
      }
      if(req.method==='PUT'){
        const input=body(req);
        const values={monthlyBase:Number(input.monthlyBase),annualDiscountPercent:Number(input.annualDiscountPercent),permanentPrice:Number(input.permanentPrice),fullSalePrice:Number(input.fullSalePrice),setupFee:Number(input.setupFee)};
        if(Object.values(values).some(v=>!Number.isFinite(v)||v<0)||values.annualDiscountPercent>100)return send(res,400,{error:'Los importes deben ser positivos y el descuento anual no puede superar 100%.'});
        const currency=String(input.currency||'PYG').trim().toUpperCase();
        if(!/^[A-Z]{3}$/.test(currency))return send(res,400,{error:'Moneda no válida.'});
        const items=Array.isArray(input.modules)?input.modules:[];
        if(items.length>100)return send(res,400,{error:'Demasiados módulos en una sola actualización.'});
        const seen=new Set();
        for(const item of items){
          const key=String(item.moduleKey||'').trim(),monthly=Number(item.monthlyPrice),setup=Number(item.setupPrice);
          if(!key||seen.has(key)||!Number.isFinite(monthly)||monthly<0||!Number.isFinite(setup)||setup<0)return send(res,400,{error:'Revisá los precios y las claves de los módulos.'});
          seen.add(key);
        }
        const normalizedItems=items.map(item=>({module_key:String(item.moduleKey),monthly_price:Number(item.monthlyPrice),setup_price:Number(item.setupPrice),active:typeof item.active==='boolean'?item.active:null}));
        if(items.length){
          const keys=await sql`SELECT module_key,implemented FROM app_module_catalog WHERE module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(items.map(item=>String(item.moduleKey)))}::jsonb))`;
          if(keys.length!==items.length)return send(res,400,{error:'La lista contiene módulos desconocidos.'});
          const status=new Map(keys.map(row=>[row.module_key,row.implemented]));
          if(items.some(item=>status.get(String(item.moduleKey))!==true&&(Number(item.monthlyPrice)>0||Number(item.setupPrice)>0||item.active===true)))return send(res,409,{error:'No se pueden comercializar módulos que todavía no están implementados.'});
        }
        const rows=items.length
          ? await sql`WITH module_update AS (
              UPDATE app_module_catalog m SET monthly_price=item.monthly_price,setup_price=item.setup_price,
                active=CASE WHEN item.active IS NULL OR m.implemented=FALSE THEN m.active ELSE item.active END,
                updated_by=${admin.id},updated_at=NOW()
              FROM jsonb_to_recordset(${JSON.stringify(normalizedItems)}::jsonb) AS item(module_key text,monthly_price numeric,setup_price numeric,active boolean)
              WHERE m.module_key=item.module_key RETURNING m.module_key
            )
            UPDATE app_commercial_settings SET monthly_base=${values.monthlyBase},annual_discount_percent=${values.annualDiscountPercent},permanent_price=${values.permanentPrice},full_sale_price=${values.fullSalePrice},setup_fee=${values.setupFee},currency=${currency},updated_by=${admin.id},updated_at=NOW()
            WHERE setting_key='default' AND (SELECT COUNT(*) FROM module_update)=${items.length}
            RETURNING monthly_base,annual_discount_percent,permanent_price,full_sale_price,setup_fee,currency`
          : await sql`UPDATE app_commercial_settings SET monthly_base=${values.monthlyBase},annual_discount_percent=${values.annualDiscountPercent},permanent_price=${values.permanentPrice},full_sale_price=${values.fullSalePrice},setup_fee=${values.setupFee},currency=${currency},updated_by=${admin.id},updated_at=NOW() WHERE setting_key='default' RETURNING monthly_base,annual_discount_percent,permanent_price,full_sale_price,setup_fee,currency`;
        if(!rows.length)return send(res,409,{error:'No se pudo guardar todo el catálogo comercial. No se aplicaron cambios parciales.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'commercial.pricing_updated','commercial_settings','default',${JSON.stringify({...values,moduleKeys:items.map(item=>String(item.moduleKey))})}::jsonb)`;
        return send(res,200,{settings:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/business-config') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const url=new URL(req.url,`https://${req.headers.host||'localhost'}`),businessId=String(url.searchParams.get('businessId')||'');
        if(!/^[0-9a-f-]{36}$/i.test(businessId))return send(res,400,{error:'Seleccioná un negocio válido.'});
        const rows=await sql`SELECT b.id AS business_id,b.name AS business_name,bc.industry_key,bc.config_mode,bc.modules,bc.updated_at FROM businesses b LEFT JOIN app_business_config bc ON bc.business_id=b.id WHERE b.id=${businessId} LIMIT 1`;
        if(!rows.length)return send(res,404,{error:'No se encontró el negocio.'});
        const catalog=await sql`SELECT module_key,title,description,category,monthly_price,setup_price,active,implemented,sort_order FROM app_module_catalog WHERE implemented=TRUE AND commercial_mode='core' ORDER BY sort_order,title`;
        const addons=await sql`SELECT m.module_key,m.title,m.description,m.monthly_price,m.setup_price,m.active AS catalog_active,COALESCE(a.contracted,FALSE) AS contracted,COALESCE(a.enabled,FALSE) AS enabled,COALESCE(a.status,'not_contracted') AS status,a.contracted_at,a.activated_at,a.deactivated_at,a.updated_at FROM app_module_catalog m LEFT JOIN app_business_addons a ON a.module_key=m.module_key AND a.business_id=${businessId} WHERE m.commercial_mode='addon' AND m.implemented=TRUE ORDER BY m.sort_order,m.title`;
        return send(res,200,{config:rows[0],modules:catalog,addons});
      }
      if(req.method==='PUT'){
        const input=body(req),businessId=String(input.businessId||''),industry=input.industry==null?null:String(input.industry),mode=String(input.configMode||'template'),modules=[...new Set((Array.isArray(input.modules)?input.modules:[]).map(x=>String(x).trim()).filter(Boolean))];
        const industries=['despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'];
        if(!/^[0-9a-f-]{36}$/i.test(businessId)||(industry!==null&&!industries.includes(industry))||!['template','custom','hybrid'].includes(mode)||!modules.length||modules.length>50)return send(res,400,{error:'La configuración del negocio no es válida.'});
        const valid=await sql`SELECT module_key,active FROM app_module_catalog WHERE implemented=TRUE AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(modules)}::jsonb))`;
        if(valid.length!==modules.length)return send(res,400,{error:'La selección contiene módulos inexistentes o no implementados.'});
        const currentConfig=await sql`SELECT modules FROM app_business_config WHERE business_id=${businessId} LIMIT 1`;
        const previouslyConfigured=Array.isArray(currentConfig[0]?.modules)?currentConfig[0].modules:[];
        if(valid.some(row=>row.active!==true&&!previouslyConfigured.includes(row.module_key)))return send(res,409,{error:'Un módulo desactivado comercialmente no puede agregarse a un negocio nuevo. Solo puede conservarse si ya estaba configurado.'});
        if(!modules.includes('dashboard'))modules.push('dashboard');
        if(modules.some(key=>['sales','inventory','purchases','recipes','production'].includes(key))&&!modules.includes('products'))return send(res,400,{error:'Los módulos de ventas, inventario, compras y producción requieren Productos y costos.'});
        if(modules.includes('users')&&!modules.includes('employees'))return send(res,400,{error:'La gestión de usuarios requiere el módulo Empleados y pagos.'});
        const business=await sql`SELECT id FROM businesses WHERE id=${businessId} LIMIT 1`;
        if(!business.length)return send(res,404,{error:'No se encontró el negocio.'});
        const rows=await sql`INSERT INTO app_business_config(business_id,industry_key,config_mode,modules,created_by,updated_by)
          VALUES(${businessId},COALESCE(${industry},'comercios_generales'),${mode},${JSON.stringify(modules)}::jsonb,${admin.id},${admin.id})
          ON CONFLICT(business_id) DO UPDATE SET industry_key=COALESCE(${industry},app_business_config.industry_key),config_mode=EXCLUDED.config_mode,modules=EXCLUDED.modules,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING business_id,industry_key,config_mode,modules,updated_at`;
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${businessId},${admin.id},'business.modules_updated','business',${businessId},${JSON.stringify({industry,mode,modules})}::jsonb)`;
        return send(res,200,{config:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/commercial-price-history'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const sql=db(),url=new URL(req.url,`https://${req.headers.host||'localhost'}`);
      const entityType=String(url.searchParams.get('entityType')||'').trim();
      if(entityType&&!['license_plan','module','other_concept'].includes(entityType))return send(res,400,{error:'Tipo de historial no válido.'});
      const rows=entityType
        ? await sql`SELECT id,entity_type,entity_key,display_name,previous_values,new_values,actor_user_id,created_at FROM app_commercial_price_history WHERE entity_type=${entityType} ORDER BY created_at DESC LIMIT 300`
        : await sql`SELECT id,entity_type,entity_key,display_name,previous_values,new_values,actor_user_id,created_at FROM app_commercial_price_history ORDER BY created_at DESC LIMIT 300`;
      return send(res,200,{history:rows});
    }
    if(path==='/api/admin/contracts'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db(),contract=require('../lib/admin-contracts');
      if(req.method==='GET'){
        const url=new URL(req.url,`https://${req.headers.host||'localhost'}`),id=url.searchParams.get('id');
        if(id){if(!contract.uuid(id))return send(res,400,{error:'Contrato no válido.'});
          const rows=await sql`SELECT * FROM app_admin_contracts WHERE id=${id} LIMIT 1`;if(!rows.length)return send(res,404,{error:'No se encontró el contrato.'});return send(res,200,{item:rows[0]});}
        const q=String(url.searchParams.get('q')||'').trim().slice(0,160),pattern='%'+q+'%';
        const rows=await sql`SELECT id,category,title,client_name,status,signed_on,revision,created_at,updated_at FROM app_admin_contracts WHERE title ILIKE ${pattern} OR client_name ILIKE ${pattern} OR id::text ILIKE ${pattern} ORDER BY updated_at DESC LIMIT 200`;
        return send(res,200,{items:rows});
      }
      if(req.method==='POST'||req.method==='PATCH'){
        const input=body(req),id=input.id;
        if(!contract.uuid(id))return send(res,400,{error:'Identificador no válido.'});
        if(req.method==='PATCH'&&!contract.validRevision(input.revision))return send(res,400,{error:'Actualizá el contrato antes de continuar.'});
        if(req.method==='PATCH'&&['sign','archive'].includes(input.action)){
          if(input.action==='sign'){
            if(input.confirmSigned!==true||!contract.isoDate(input.signedOn)||input.signedOn>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion'}).format(new Date()))return send(res,400,{error:'Confirmá la firma efectiva e indicá una fecha válida.'});
            const current=await sql`SELECT document FROM app_admin_contracts WHERE id=${id} AND status='draft' AND revision=${input.revision}`;
            if(!current.length)return send(res,409,{error:'El contrato cambió o dejó de ser un borrador.'});
            if(!contract.readyToSign(current[0].document))return send(res,400,{error:'Completá identificación y domicilio de ambas partes, lugar, condiciones económicas, duración y cláusulas antes de registrar la firma.'});
          }else if(input.confirmArchive!==true)return send(res,400,{error:'Confirmá el archivo del borrador.'});
          const nextStatus=input.action==='sign'?'signed':'archived',signedOn=input.action==='sign'?input.signedOn:null;
          const rows=await sql`WITH changed AS (UPDATE app_admin_contracts SET status=${nextStatus},signed_on=${signedOn}::date,updated_by=${admin.id},updated_at=NOW(),revision=revision+1 WHERE id=${id} AND revision=${input.revision} AND status='draft' RETURNING *), audit AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) SELECT NULL,${admin.id},'commercial.contract_status','contract',id,jsonb_build_object('status',status,'revision',revision) FROM changed RETURNING id) SELECT * FROM changed`;
          if(!rows.length)return send(res,409,{error:'El contrato cambió o dejó de ser un borrador.'});return send(res,200,{item:rows[0]});
        }
        if(input.action&&input.action!=='save')return send(res,400,{error:'Acción no válida.'});
        const data=contract.validate(input);if(data.error)return send(res,400,{error:data.error});
        const doc=JSON.stringify(data.document);
        const rows=req.method==='POST'
          ?await sql`WITH changed AS (INSERT INTO app_admin_contracts(id,category,title,client_name,document,created_by,updated_by) VALUES(${id},${data.category},${data.title},${data.document.clientName},${doc}::jsonb,${admin.id},${admin.id}) ON CONFLICT(id) DO NOTHING RETURNING *),audit AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) SELECT NULL,${admin.id},'commercial.contract_created','contract',id,jsonb_build_object('category',category,'revision',revision) FROM changed RETURNING id) SELECT * FROM changed`
          :await sql`WITH changed AS (UPDATE app_admin_contracts SET category=${data.category},title=${data.title},client_name=${data.document.clientName},document=${doc}::jsonb,updated_by=${admin.id},updated_at=NOW(),revision=revision+1 WHERE id=${id} AND status='draft' AND revision=${input.revision} RETURNING *),audit AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) SELECT NULL,${admin.id},'commercial.contract_updated','contract',id,jsonb_build_object('category',category,'revision',revision) FROM changed RETURNING id) SELECT * FROM changed`;
        if(!rows.length)return send(res,409,{error:'El contrato ya existe o cambió. Actualizá el historial antes de reintentar.'});return send(res,req.method==='POST'?201:200,{item:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/sales-pipeline'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db(),stages=['new','contacted','meeting','proposal','negotiation','won','lost'];
      const clean=(value,max)=>String(value??'').trim().slice(0,max);
      if(req.method==='GET'){
        const [rows,summary]=await Promise.all([
          sql`SELECT id,prospect_name,business_name,email,phone,industry,source,stage,estimated_value,estimated_monthly_amount,expected_close_date,next_follow_up_at,notes,created_at,updated_at FROM app_sales_pipeline ORDER BY CASE WHEN next_follow_up_at IS NOT NULL AND next_follow_up_at<NOW() THEN 0 ELSE 1 END,updated_at DESC LIMIT 500`,
          sql`SELECT stage,COUNT(*)::int AS total,COALESCE(SUM(estimated_value),0)::numeric AS value,COALESCE(SUM(estimated_monthly_amount),0)::numeric AS monthly FROM app_sales_pipeline GROUP BY stage`
        ]);
        return send(res,200,{items:rows,summary});
      }
      if(req.method==='POST'||req.method==='PATCH'){
        const input=body(req),id=String(input.id||''),prospectName=clean(input.prospectName,120),businessName=clean(input.businessName,160),email=clean(input.email,254),phone=clean(input.phone,50),industry=clean('',80),source=clean(input.source,80),stage=String(input.stage||'new'),estimatedValue=Number(input.estimatedValue||0),estimatedMonthlyAmount=input.estimatedMonthlyAmount==null||input.estimatedMonthlyAmount===''?null:Number(input.estimatedMonthlyAmount),expectedCloseDate=input.expectedCloseDate?String(input.expectedCloseDate):null,nextFollowUpAt=input.nextFollowUpAt?String(input.nextFollowUpAt):null,notes=clean(input.notes,4000);
        if((req.method==='PATCH'&&!/^[0-9a-f-]{36}$/i.test(id))||!prospectName||!stages.includes(stage)||!Number.isFinite(estimatedValue)||estimatedValue<0||estimatedValue>1000000000000)return send(res,400,{error:'Revisá el nombre, etapa e importe estimado del prospecto.'});
        if(estimatedMonthlyAmount!==null&&(!Number.isFinite(estimatedMonthlyAmount)||estimatedMonthlyAmount<0||estimatedMonthlyAmount>1000000000000))return send(res,400,{error:'Revisá el importe de la mensualidad estimada.'});
        const monthlyValue=estimatedMonthlyAmount===null?null:Math.round(estimatedMonthlyAmount);
        if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return send(res,400,{error:'Correo electrónico no válido.'});
        if(expectedCloseDate&&!validISODate(expectedCloseDate))return send(res,400,{error:'Fecha de cierre no válida.'});
        if(nextFollowUpAt&&!Number.isFinite(Date.parse(nextFollowUpAt)))return send(res,400,{error:'Fecha de seguimiento no válida.'});
        const rows=req.method==='POST'
          ? await sql`INSERT INTO app_sales_pipeline(prospect_name,business_name,email,phone,industry,source,stage,estimated_value,estimated_monthly_amount,expected_close_date,next_follow_up_at,notes,created_by,updated_by) VALUES(${prospectName},${businessName},${email},${phone},${industry},${source},${stage},${Math.round(estimatedValue)},${monthlyValue},${expectedCloseDate},${nextFollowUpAt},${notes},${admin.id},${admin.id}) RETURNING id,prospect_name,business_name,email,phone,industry,source,stage,estimated_value,estimated_monthly_amount,expected_close_date,next_follow_up_at,notes,created_at,updated_at`
          : await sql`UPDATE app_sales_pipeline SET prospect_name=${prospectName},business_name=${businessName},email=${email},phone=${phone},source=${source},stage=${stage},estimated_value=${Math.round(estimatedValue)},estimated_monthly_amount=CASE WHEN ${Object.hasOwn(input,'estimatedMonthlyAmount')}::boolean THEN ${monthlyValue}::numeric ELSE estimated_monthly_amount END,expected_close_date=${expectedCloseDate},next_follow_up_at=${nextFollowUpAt},notes=${notes},updated_by=${admin.id},updated_at=NOW() WHERE id=${id} RETURNING id,prospect_name,business_name,email,phone,industry,source,stage,estimated_value,estimated_monthly_amount,expected_close_date,next_follow_up_at,notes,created_at,updated_at`;
        if(!rows.length)return send(res,404,{error:'No se encontró el prospecto.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},${req.method==='POST'?'commercial.pipeline_created':'commercial.pipeline_updated'},'sales_pipeline',${rows[0].id},${JSON.stringify({prospectName,stage})}::jsonb)`;
        return send(res,req.method==='POST'?201:200,{item:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/quotations') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT q.*,b.name AS business_name FROM app_quotations q LEFT JOIN businesses b ON b.id=q.business_id ORDER BY q.created_at DESC LIMIT 300`;
        return send(res,200,{quotations:rows});
      }
      if(req.method==='POST'){
        const input=body(req),prospectName=String(input.prospectName||'').trim().slice(0,120),prospectEmail=String(input.prospectEmail||'').trim().slice(0,254);
        const industry='comercios_generales',mode=String(input.configMode||'template'),plan=String(input.planType||'monthly'),licensePlanKey=String(input.licensePlanKey||'professional');
        const modules=[...new Set((Array.isArray(input.modules)?input.modules:[]).map(x=>String(x).trim()).filter(Boolean))];
        const industries=['despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'];
        if(!prospectName||!industries.includes(industry)||!['template','custom','hybrid'].includes(mode)||!['monthly','annual','permanent'].includes(plan)||!['basic','professional','enterprise'].includes(licensePlanKey)||(input.moduleExpansion===true&&!modules.length)||modules.length>50)return send(res,400,{error:'Completá el prospecto, tipo de licencia y modalidad. Las ampliaciones requieren módulos.'});
        if(prospectEmail&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(prospectEmail))return send(res,400,{error:'Correo electrónico no válido.'});
        const catalog=await sql`SELECT module_key,title,monthly_price,setup_price,commercial_mode FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(modules)}::jsonb))`;
        if(catalog.length!==modules.length)return send(res,400,{error:'La cotización contiene módulos no disponibles o todavía no implementados.'});
        const settingsRows=await sql`SELECT monthly_base,annual_discount_percent,permanent_price,full_sale_price,setup_fee,currency FROM app_commercial_settings WHERE setting_key='default' LIMIT 1`;
        const settings=settingsRows[0]||{monthly_base:0,annual_discount_percent:0,permanent_price:0,full_sale_price:0,setup_fee:0,currency:'PYG'};
        const planSettingsRows=await sql`SELECT setup_amount,monthly_amount,annual_discount_percent,permanent_price,full_sale_price,modules,module_prices,user_limit,device_limit FROM app_license_plan_settings WHERE plan_key=${licensePlanKey} LIMIT 1`;
        if(!planSettingsRows.length)return send(res,409,{error:'Configurá primero el tipo de licencia seleccionado.'});
        const planSettings=planSettingsRows[0],planModules=Array.isArray(planSettings.modules)?planSettings.modules:[];
        const moduleExpansion=input.moduleExpansion===true,manualPricing=input.manualPricing===true;
        if(!moduleExpansion&&modules.some(key=>planModules.includes(key)))return send(res,400,{error:'No se puede cobrar un módulo que ya está incluido en el plan. Quitalo de los complementos de la cotización.'});
        const addonKeys=catalog.filter(item=>item.commercial_mode==='addon').map(item=>item.module_key);
        if(!manualPricing&&!moduleExpansion&&modules.some(key=>!planModules.includes(key)&&!catalog.some(item=>item.module_key===key&&['core','addon'].includes(item.commercial_mode))))return send(res,400,{error:'La cotización contiene módulos que no están incluidos en el plan ni disponibles como complementos.'});
        if(moduleExpansion&&(!input.businessId||!['monthly','annual'].includes(plan)))return send(res,400,{error:'La ampliación de módulos requiere un negocio y una modalidad mensual o anual.'});
        const reusableInMattsystem=input.reusableInMattsystem===true;
        const reuseConsentNotes=String(input.reuseConsentNotes||'').trim().slice(0,1000);
        if(reusableInMattsystem&&!reuseConsentNotes)return send(res,400,{error:'Registrá la aceptación expresa del cliente para reutilizar y comercializar el módulo.'});
        const requestedReuseDiscount=Number(input.reuseDiscountPercent??20);
        if(!Number.isFinite(requestedReuseDiscount)||requestedReuseDiscount<0||requestedReuseDiscount>30)return send(res,400,{error:'El descuento por reutilización debe estar entre 0 y 30 por ciento.'});
        const reuseDiscountPercent=reusableInMattsystem?requestedReuseDiscount:0;
        const modulePrices=planSettings.module_prices&&typeof planSettings.module_prices==='object'?planSettings.module_prices:{};
        let pricedCatalog=catalog.map(m=>{const p=modulePrices[m.module_key]||{};return {...m,monthly_price:Number(p.monthly??m.monthly_price??0),setup_price:Number(p.setup??m.setup_price??0)};});
        let licenseSetup=Number(planSettings.setup_amount||0),licenseMonthly=Number(planSettings.monthly_amount||0);
        let licensePermanent=Number(planSettings.permanent_price||0);
        if(manualPricing){
          const manualLicense=input.manualLicense&&typeof input.manualLicense==='object'?input.manualLicense:{};
          const manualModules=input.manualModulePrices&&typeof input.manualModulePrices==='object'?input.manualModulePrices:{};
          const includeLicense=manualLicense.enabled!==false;
          const amount=(value,label)=>{const n=Number(value??0);if(!Number.isFinite(n)||n<0||n>1000000000)throw new Error('Importe manual no válido: '+label+'.');return Math.round(n);};
          try{
            licenseSetup=includeLicense?amount(manualLicense.setup,'configuración de licencia'):0;
            licenseMonthly=includeLicense?amount(manualLicense.monthly,'licencia mensual'):0;
            licensePermanent=includeLicense?amount(manualLicense.permanent,'licencia permanente'):0;
            pricedCatalog=catalog.map(m=>{const p=manualModules[m.module_key]||{};return {...m,setup_price:amount(p.setup,'configuración de '+m.title),monthly_price:amount(p.monthly,'valor mensual de '+m.title)};});
          }catch(error){return send(res,400,{error:error.message||'Revisá los importes manuales.'});}
        }
        const moduleMonthly=pricedCatalog.reduce((n,m)=>n+Number(m.monthly_price||0),0),moduleSetup=pricedCatalog.reduce((n,m)=>n+Number(m.setup_price||0),0);
        const serviceItems=(Array.isArray(input.serviceItems)?input.serviceItems:[]).map(item=>({key:String(item.key||'').slice(0,60),title:String(item.title||'').trim().slice(0,120),setup:Number(item.setup||0),monthly:Number(item.monthly||0)})).filter(item=>item.title);
        if(serviceItems.length>20||serviceItems.some(item=>!Number.isFinite(item.setup)||item.setup<0||!Number.isFinite(item.monthly)||item.monthly<0||item.setup>1000000000||item.monthly>1000000000))return send(res,400,{error:'Revisá los conceptos adicionales y sus importes.'});
        const separateOnlyKeys=new Set(['hosting','maintenance','support','updates']);
        if(plan!=='permanent'&&serviceItems.some(item=>separateOnlyKeys.has(item.key)))return send(res,400,{error:'Hosting, mantenimiento, soporte y actualizaciones como cargos separados solo se pueden agregar a una licencia permanente.'});
        if(serviceItems.some(item=>item.key==='configuration'&&item.monthly>0))return send(res,400,{error:'La configuración inicial se cobra una sola vez y no puede generar mensualidad.'});
        const serviceSetup=serviceItems.reduce((n,item)=>n+item.setup,0),serviceMonthly=serviceItems.reduce((n,item)=>n+item.monthly,0);
        const grossMonthly=(moduleExpansion?0:licenseMonthly)+moduleMonthly+serviceMonthly,grossSetup=(moduleExpansion?0:licenseSetup)+moduleSetup+serviceSetup;
        const monthly=grossMonthly,setup=Math.round(grossSetup*(1-reuseDiscountPercent/100));
        const annual=Math.round(monthly*12*(1-Number(planSettings.annual_discount_percent??settings.annual_discount_percent??0)/100));
        if(moduleExpansion&&moduleMonthly<=0&&moduleSetup<=0)return send(res,409,{error:'Configurá un precio mensual o de instalación para este módulo en el plan seleccionado.'});
        const oneTime=plan==='permanent'?licensePermanent+moduleSetup+serviceSetup:setup;
        if(plan==='permanent'&&licensePermanent<=0)return send(res,409,{error:'Definí un precio mayor que cero para la licencia permanente antes de crear la cotización.'});
        const businessId=input.businessId?String(input.businessId):null;
        if(businessId&&!/^[0-9a-f-]{36}$/i.test(businessId))return send(res,400,{error:'Negocio asociado a la cotización no válido.'});
        if(moduleExpansion){const exists=await sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL) LIMIT 1`;if(!exists.length)return send(res,404,{error:'No se encontró el negocio para la ampliación.'});}
        const validUntil=input.validUntil?String(input.validUntil):null;
        if(validUntil){const parsed=new Date(validUntil+'T00:00:00Z');if(!/^\d{4}-\d{2}-\d{2}$/.test(validUntil)||Number.isNaN(parsed.getTime())||parsed.toISOString().slice(0,10)!==validUntil)return send(res,400,{error:'Fecha de validez de cotización no válida.'});if(parsed.getTime()<new Date(new Date().toISOString().slice(0,10)+'T00:00:00Z').getTime())return send(res,400,{error:'La fecha de vencimiento de la cotización debe ser hoy o una fecha futura.'});}
        const firstMonthIncluded=!moduleExpansion&&plan!=='permanent'&&(!manualPricing||input.manualLicense?.enabled!==false);
        const discountRate=1-Number(planSettings.annual_discount_percent??settings.annual_discount_percent??0)/100;
        const firstRecurring=firstMonthIncluded?(plan==='annual'?Math.round((licenseMonthly*11+(moduleMonthly+serviceMonthly)*12)*discountRate):moduleMonthly+serviceMonthly):plan==='annual'?annual:monthly;
        const breakdown={firstMonthIncluded,includedModules:planModules,renewalMonthlyAmount:monthly,userLimit:planSettings.user_limit??null,deviceLimit:planSettings.device_limit??null,initialPayable:(plan==='permanent'?Math.round(oneTime*(1-reuseDiscountPercent/100)):setup)+firstRecurring,firstRecurring,currency:settings.currency||'PYG',licensePlanKey,manualPricing,licenseIncluded:!manualPricing||input.manualLicense?.enabled!==false,monthlyBase:moduleExpansion?0:licenseMonthly,annualDiscountPercent:Number(planSettings.annual_discount_percent??settings.annual_discount_percent??0),setupFee:moduleExpansion?0:licenseSetup,licensePermanent:manualPricing?licensePermanent:Number(planSettings.permanent_price||0),grossSetup,reuseDiscountPercent,modules:pricedCatalog.map(m=>({key:m.module_key,title:m.title,monthly:Number(m.monthly_price||0),setup:Number(m.setup_price||0)})),services:serviceItems};
        const rows=await sql`INSERT INTO app_quotations(business_id,prospect_name,prospect_email,industry_key,config_mode,modules,plan_type,setup_amount,monthly_amount,annual_amount,currency,valid_until,notes,price_breakdown,is_module_expansion,created_by,reusable_in_mattsystem,reuse_discount_percent,reuse_consent_recorded_at,reuse_consent_notes)
          VALUES(${businessId},${prospectName},${prospectEmail},${industry},${mode},${JSON.stringify(modules)}::jsonb,${plan},${plan==='monthly'||plan==='annual'?setup:Math.round(oneTime*(1-reuseDiscountPercent/100))},${plan==='monthly'?monthly:0},${plan==='annual'?annual:0},${settings.currency||'PYG'},${validUntil},${String(input.notes||'').slice(0,2000)},${JSON.stringify(breakdown)}::jsonb,${moduleExpansion},${admin.id},${reusableInMattsystem},${reuseDiscountPercent},${reusableInMattsystem?new Date().toISOString():null},${reuseConsentNotes}) RETURNING *`;
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${businessId},${admin.id},'commercial.quotation_created','quotation',${rows[0].id},${JSON.stringify({prospectName,industry,licensePlanKey,plan,modules,moduleExpansion})}::jsonb)`;
        return send(res,201,{quotation:rows[0],totals:{setup:plan==='monthly'||plan==='annual'?setup:oneTime,monthly:plan==='monthly'?monthly:0,annual:plan==='annual'?annual:0,currency:settings.currency||'PYG'},pricingConfigured:pricedCatalog.some(m=>Number(m.monthly_price||0)>0||Number(m.setup_price||0)>0)||(moduleExpansion?false:Number(planSettings.monthly_amount||0)>0||Number(planSettings.setup_amount||0)>0)||(plan==='permanent'&&Number(planSettings.permanent_price||0)>0)});
      }
      if(req.method==='DELETE'){
        const input=body(req),id=String(input.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Cotización no válida.'});
        const deleted=await sql`
          WITH deleted AS (
            DELETE FROM app_quotations
            WHERE id=${id} AND status NOT IN ('accepted','converted')
            RETURNING id,business_id,status,prospect_name
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT business_id,${admin.id},'commercial.quotation_deleted','quotation',id,
              ${JSON.stringify({source:'api',reason:'admin_delete'})}::jsonb ||
              jsonb_build_object('prospectName',prospect_name,'status',status)
            FROM deleted
            RETURNING id
          )
          SELECT id FROM deleted
        `;
        if(!deleted.length){
          const current=await sql`SELECT status FROM app_quotations WHERE id=${id} LIMIT 1`;
          if(!current.length)return send(res,404,{error:'Cotización no encontrada.'});
          if(['accepted','converted'].includes(current[0].status))
            return send(res,409,{error:'No se puede borrar una cotización aceptada o convertida porque forma parte del historial comercial. Podés conservarla como registro.'});
          return send(res,409,{error:'La cotización cambió mientras se intentaba borrar. Actualizá la lista.'});
        }
        return send(res,200,{ok:true,id:deleted[0].id});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||''),status=String(input.status||'');
        if(!/^[0-9a-f-]{36}$/i.test(id)||!['sent','accepted','rejected','expired'].includes(status))return send(res,400,{error:'Estado de cotización no válido.'});
        const current=await sql`SELECT status,setup_amount,monthly_amount,annual_amount,valid_until FROM app_quotations WHERE id=${id} LIMIT 1`;
        if(!current.length)return send(res,404,{error:'Cotización no encontrada.'});
        if(!['draft','sent'].includes(current[0].status))return send(res,409,{error:'La cotización ya está cerrada.'});
        if(status==='sent'&&Number(current[0].setup_amount||0)+Number(current[0].monthly_amount||0)+Number(current[0].annual_amount||0)<=0)return send(res,409,{error:'Configurá los precios comerciales antes de enviar una cotización con importe cero.'});
        if(status==='accepted'&&current[0].status!=='sent')return send(res,409,{error:'Primero enviá la cotización al cliente para poder marcarla como aceptada.'});
        if(status==='accepted'&&current[0].valid_until&&String(current[0].valid_until).slice(0,10)<new Date().toISOString().slice(0,10))return send(res,409,{error:'La cotización venció. Generá una nueva antes de aceptarla.'});
        const rows=await sql`UPDATE app_quotations SET status=${status},updated_at=NOW() WHERE id=${id} AND status IN ('draft','sent') RETURNING *`;
        if(!rows.length)return send(res,409,{error:'La cotización cambió mientras se actualizaba. Volvé a cargarla.'});
        if(status==='sent'&&rows[0].business_id)await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${rows[0].business_id},u.id,'license_update','Cotización disponible','Hay una cotización disponible para un módulo adicional. Ingresá a Gestión operativa para revisarla.' FROM app_users u WHERE u.business_id=${rows[0].business_id} AND u.active=TRUE AND u.role IN ('admin','supervisor')`;
        return send(res,200,{quotation:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/business/module-catalog') {
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||!user.business_id)return send(res,403,{error:'Este catálogo corresponde a cuentas de negocio.'});
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const modules=await db()`SELECT module_key,title,description,category FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='core' ORDER BY sort_order,title`;
      return send(res,200,{modules});
    }
    if (path === '/api/business/module-requests') {
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||!user.business_id||!['admin','supervisor'].includes(user.role))return send(res,403,{error:'Solo el administrador o supervisor del negocio puede solicitar módulos.'});
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT r.*,m.title AS module_title,q.status AS quotation_status,q.setup_amount AS quotation_setup_amount,q.monthly_amount AS quotation_monthly_amount,q.annual_amount AS quotation_annual_amount,q.currency AS quotation_currency
          FROM app_module_requests r JOIN app_module_catalog m ON m.module_key=r.module_key LEFT JOIN app_quotations q ON q.id=r.quotation_id
          WHERE r.business_id=${user.business_id} ORDER BY r.created_at DESC LIMIT 100`;
        return send(res,200,{requests:rows});
      }
      if(req.method==='PATCH'){
        if(!['admin','supervisor'].includes(user.role))return send(res,403,{error:'Solo el administrador o supervisor puede responder cotizaciones.'});
        const input=body(req),id=String(input.id||''),action=String(input.action||'');
        if(!/^[0-9a-f-]{36}$/i.test(id)||!['accept','reject'].includes(action))return send(res,400,{error:'Respuesta de cotización no válida.'});
        const requests=await sql`SELECT id,quotation_id,module_key FROM app_module_requests WHERE id=${id} AND business_id=${user.business_id} AND status='quoted' LIMIT 1`;
        if(!requests.length||!requests[0].quotation_id)return send(res,404,{error:'No se encontró una cotización pendiente para esta solicitud.'});
        const quoteId=requests[0].quotation_id;
        if(action==='accept'){
          const accepted=await sql`UPDATE app_quotations SET status='accepted',updated_at=NOW() WHERE id=${quoteId} AND business_id=${user.business_id} AND status='sent' AND (valid_until IS NULL OR valid_until>=CURRENT_DATE) RETURNING id`;
          if(!accepted.length)return send(res,409,{error:'La cotización todavía no fue enviada o ya no está disponible.'});
        }else{
          await sql`UPDATE app_quotations SET status='rejected',updated_at=NOW() WHERE id=${quoteId} AND business_id=${user.business_id} AND status IN ('draft','sent')`;
          await sql`UPDATE app_module_requests SET status='rejected',updated_at=NOW() WHERE id=${id} AND business_id=${user.business_id}`;
        }
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${user.business_id},${user.id},${action==='accept'?'business.module_quote_accepted':'business.module_quote_rejected'},'module_request',${id},${JSON.stringify({quotationId:quoteId,moduleKey:requests[0].module_key})}::jsonb)`;
        await notifyPlatformAdmins(user.business_id,'license_update',action==='accept'?'Cotización aceptada':'Cotización rechazada',action==='accept'?'El cliente aceptó una cotización de ampliación. Revisá el pago antes de habilitar el módulo.':'El cliente rechazó una cotización de ampliación.');
        return send(res,200,{ok:true,status:action==='accept'?'accepted':'rejected'});
      }
      if(req.method==='POST'){
        const input=body(req),key=String(input.moduleKey||'').trim(),notes=String(input.notes||'').trim().slice(0,1000);
        const module=await sql`SELECT module_key FROM app_module_catalog WHERE module_key=${key} AND active=TRUE AND commercial_mode='core' LIMIT 1`;
        if(!module.length)return send(res,404,{error:'Módulo no disponible.'});
        const config=await sql`SELECT modules FROM app_business_config WHERE business_id=${user.business_id} LIMIT 1`;
        const licensed=user.license_modules;
        const configured=Array.isArray(config[0]?.modules)?config[0].modules:[];
        const effective=configured.filter(moduleKey=>!Array.isArray(licensed)||licensed.includes(moduleKey));
        if(['sales','inventory','purchases','recipes','production'].includes(key)&&!effective.includes('products'))return send(res,409,{error:'Primero necesitás habilitar Productos y costos para solicitar este módulo.'});
        if(key==='users'&&!effective.includes('employees'))return send(res,409,{error:'Primero necesitás habilitar Empleados y pagos para solicitar la gestión de usuarios.'});
        const configHas=configured.includes(key);
        const licenseAllows=!Array.isArray(licensed)||licensed.includes(key);
        if(configHas&&licenseAllows)return send(res,409,{error:'Este módulo ya está habilitado.'});
        const pending=await sql`SELECT id FROM app_module_requests WHERE business_id=${user.business_id} AND module_key=${key} AND status IN ('requested','quoted') LIMIT 1`;
        if(pending.length)return send(res,409,{error:'Ya existe una solicitud abierta para este módulo.'});
        const rows=await sql`INSERT INTO app_module_requests(business_id,module_key,requested_by,notes) VALUES(${user.business_id},${key},${user.id},${notes}) ON CONFLICT(business_id,module_key,status) DO NOTHING RETURNING *`;
        if(!rows.length)return send(res,409,{error:'No se pudo registrar la solicitud.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${user.business_id},${user.id},'business.module_requested','module_request',${rows[0].id},${JSON.stringify({moduleKey:key})}::jsonb)`;
        await notifyPlatformAdmins(user.business_id,'license_update','Solicitud de módulo','Un negocio solicitó ampliar su configuración con el módulo '+key+'.');
        return send(res,201,{request:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/module-requests') {
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT r.*,m.title AS module_title,b.name AS business_name,u.name AS requester_name,bc.industry_key,bc.config_mode FROM app_module_requests r JOIN app_module_catalog m ON m.module_key=r.module_key JOIN businesses b ON b.id=r.business_id LEFT JOIN app_users u ON u.id=r.requested_by LEFT JOIN app_business_config bc ON bc.business_id=b.id ORDER BY r.created_at DESC LIMIT 300`;
        return send(res,200,{requests:rows});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||''),action=String(input.action||'');
        if(!/^[0-9a-f-]{36}$/i.test(id)||!['approve','reject','quote'].includes(action))return send(res,400,{error:'Acción de solicitud no válida.'});
        const requestRows=await sql`SELECT * FROM app_module_requests WHERE id=${id} AND status IN ('requested','quoted') LIMIT 1`;
        if(!requestRows.length)return send(res,404,{error:'Solicitud no encontrada o ya procesada.'});
        const request=requestRows[0];
        if(action==='approve'){
          const moduleStatus=await sql`SELECT active,implemented FROM app_module_catalog WHERE module_key=${request.module_key} LIMIT 1`;
          if(!moduleStatus.length||moduleStatus[0].active!==true||moduleStatus[0].implemented!==true)return send(res,409,{error:'Este módulo ya no está disponible para nuevas habilitaciones.'});
        }
        if(action==='approve'&&request.quotation_id){
          const quote=await sql`SELECT status FROM app_quotations WHERE id=${request.quotation_id} AND business_id=${request.business_id} LIMIT 1`;
          if(!quote.length||quote[0].status!=='accepted')return send(res,409,{error:'La cotización asociada debe estar aceptada antes de habilitar el módulo.'});
        }
        if(action==='quote'){
          const quotationId=String(input.quotationId||'');
          if(quotationId&&!/^[0-9a-f-]{36}$/i.test(quotationId))return send(res,400,{error:'Referencia de cotización no válida.'});
          if(quotationId){
            const quote=await sql`SELECT id FROM app_quotations WHERE id=${quotationId} AND (business_id=${request.business_id} OR business_id IS NULL) LIMIT 1`;
            if(!quote.length)return send(res,404,{error:'No se encontró la cotización asociada.'});
          }
          const rows=await sql`UPDATE app_module_requests SET status='quoted',quotation_id=COALESCE(NULLIF(${quotationId},'')::uuid,quotation_id),reviewed_by=${admin.id},notes=CASE WHEN ${String(input.notes||'').trim()}='' THEN notes ELSE ${String(input.notes||'').trim().slice(0,1000)} END,updated_at=NOW() WHERE id=${id} RETURNING *`;
          return send(res,200,{request:rows[0]});
        }
        if(action==='reject'){
          if(request.quotation_id)await sql`UPDATE app_quotations SET status='rejected',updated_at=NOW() WHERE id=${request.quotation_id} AND status IN ('draft','sent','accepted')`;
          const rows=await sql`UPDATE app_module_requests SET status='rejected',reviewed_by=${admin.id},updated_at=NOW() WHERE id=${id} RETURNING *`;
          await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${request.business_id},u.id,'license_update','Solicitud de módulo rechazada',${'La solicitud del módulo '+request.module_key+' fue rechazada por el administrador.'} FROM app_users u WHERE u.business_id=${request.business_id} AND u.active=TRUE AND u.role IN ('admin','supervisor')`;
          return send(res,200,{request:rows[0]});
        }
        const licenseSystem=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
        const license=await sql`SELECT id,modules FROM app_licenses WHERE business_id=${request.business_id} AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${licenseSystem})) AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) ORDER BY created_at DESC LIMIT 1`;
        if(!license.length)return send(res,409,{error:'El negocio necesita una licencia activa antes de habilitar módulos.'});
        const config=await sql`SELECT modules FROM app_business_config WHERE business_id=${request.business_id} LIMIT 1`;
        const configured=Array.isArray(config[0]?.modules)?config[0].modules:[];
        const licensed=Array.isArray(license[0].modules)?license[0].modules:[];
        const effective=configured.filter(moduleKey=>Array.isArray(license[0].modules)&&license[0].modules.includes(moduleKey));
        if(['sales','inventory','purchases','recipes','production'].includes(request.module_key)&&!effective.includes('products'))return send(res,409,{error:'Habilitá primero Productos y costos para poder activar este módulo.'});
        if(request.module_key==='users'&&!effective.includes('employees'))return send(res,409,{error:'Habilitá primero Empleados y pagos para poder activar la gestión de usuarios.'});
        const nextConfig=[...new Set([...configured,request.module_key])],nextLicense=[...new Set([...licensed,request.module_key])];
        const rows=await sql`WITH config_updated AS (
          UPDATE app_business_config SET modules=${JSON.stringify(nextConfig)}::jsonb,updated_by=${admin.id},updated_at=NOW()
          WHERE business_id=${request.business_id} RETURNING business_id
        ), license_updated AS (
          UPDATE app_licenses SET modules=${JSON.stringify(nextLicense)}::jsonb,updated_at=NOW()
          WHERE id=${license[0].id} AND business_id IN (SELECT business_id FROM config_updated) RETURNING id
        ), request_updated AS (
          UPDATE app_module_requests SET status='approved',reviewed_by=${admin.id},updated_at=NOW()
          WHERE id=${id} AND EXISTS(SELECT 1 FROM license_updated) RETURNING *
        )
        SELECT * FROM request_updated`;
        if(!rows.length)return send(res,409,{error:'No se pudo aplicar la ampliación de forma consistente. Verificá la licencia y la configuración.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${request.business_id},${admin.id},'business.module_enabled','module',${request.module_key},${JSON.stringify({requestId:id})}::jsonb)`;
        await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${request.business_id},u.id,'license_update','Módulo habilitado',${'El módulo '+request.module_key+' ya está habilitado en la licencia de tu negocio.'} FROM app_users u WHERE u.business_id=${request.business_id} AND u.active=TRUE AND u.role IN ('admin','supervisor')`;
        return send(res,200,{request:rows[0],enabledModule:request.module_key});
      }
      return send(res,405,{error:'Método no permitido.'});
    }

    if(path==='/api/admin/business-charges'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db(),url=new URL(req.url,`https://${req.headers.host||'localhost'}`);
      const businessId=String(url.searchParams.get('businessId')||body(req).businessId||'').trim();
      const uuidPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if(!uuidPattern.test(businessId))return send(res,400,{error:'Seleccioná un negocio válido.'});
      const business=await sql`SELECT id,name FROM businesses WHERE id=${businessId} LIMIT 1`;
      if(!business.length)return send(res,404,{error:'No se encontró el negocio.'});
      if(req.method==='GET'){
        const rows=await sql`SELECT id,business_id,concept_key,title,description,billing_mode,amount,status,due_date,paid_at,reference,notes,created_at,updated_at,
          CASE WHEN status='pending' AND due_date<CURRENT_DATE THEN 'overdue' ELSE status END AS effective_status
          FROM app_business_charges WHERE business_id=${businessId}
          ORDER BY CASE WHEN status='pending' AND due_date<CURRENT_DATE THEN 0 WHEN status='pending' THEN 1 ELSE 2 END,due_date NULLS LAST,created_at DESC LIMIT 500`;
        const summary=await sql`SELECT COUNT(*)::int AS total,
          COUNT(*) FILTER(WHERE status='pending' AND (due_date IS NULL OR due_date>=CURRENT_DATE))::int AS pending,
          COUNT(*) FILTER(WHERE status='pending' AND due_date<CURRENT_DATE)::int AS overdue,
          COUNT(*) FILTER(WHERE status='paid')::int AS paid,
          COALESCE(SUM(amount) FILTER(WHERE status IN ('pending','paid') AND billing_mode<>'quote'),0)::numeric(14,0) AS total_amount,
          COALESCE(SUM(amount) FILTER(WHERE status='pending' AND due_date<CURRENT_DATE AND billing_mode<>'quote'),0)::numeric(14,0) AS overdue_amount
          FROM app_business_charges WHERE business_id=${businessId}`;
        return send(res,200,{business:business[0],charges:rows,summary:summary[0]||{}});
      }
      if(req.method==='POST'){
        const input=body(req),conceptKey=String(input.conceptKey||'').trim().slice(0,80);
        const title=String(input.title||'').trim().slice(0,120),description=String(input.description||'').trim().slice(0,300);
        const billingMode=String(input.billingMode||'one_time'),status=String(input.status||'pending');
        const amount=parseMoney(input.amount),dueDate=input.dueDate?String(input.dueDate):null;
        const reference=String(input.reference||'').trim().slice(0,120),notes=String(input.notes||'').trim().slice(0,2000);
        if(!title||!['one_time','monthly','quote'].includes(billingMode)||!['pending','paid'].includes(status)||
          !Number.isFinite(amount)||amount<0||amount>1000000000||(!dueDate&&status==='pending')||(dueDate&&!validISODate(dueDate))||
          (billingMode==='quote'&&amount!==0))return send(res,400,{error:'Revisá el concepto, importe, modalidad, estado y vencimiento.'});
        const concept=conceptKey?await sql`SELECT concept_key,title,price,billing_mode,active FROM app_commercial_other_prices WHERE concept_key=${conceptKey} AND active=TRUE LIMIT 1`:[];
        if(conceptKey&&!concept.length)return send(res,400,{error:'El concepto elegido no está activo en el catálogo.'});
        const rows=await sql`INSERT INTO app_business_charges(business_id,concept_key,title,description,billing_mode,amount,status,due_date,paid_at,reference,notes,created_by,updated_by)
          VALUES(${businessId},${conceptKey||null},${title},${description},${billingMode},${Math.round(amount)},${status},${dueDate},CASE WHEN ${status}='paid' THEN NOW() ELSE NULL END,${reference},${notes},${admin.id},${admin.id})
          RETURNING id,business_id,concept_key,title,description,billing_mode,amount,status,due_date,paid_at,reference,notes,created_at,updated_at`;
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          VALUES(${businessId},${admin.id},'business.charge_created','business_charge',${rows[0].id},${JSON.stringify({title,billingMode,amount:Math.round(amount),status,dueDate})}::jsonb)`;
        return send(res,201,{charge:rows[0]});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||'').trim(),status=String(input.status||'');
        if(!uuidPattern.test(id)||!['pending','paid','cancelled'].includes(status))return send(res,400,{error:'El cargo o el estado no son válidos.'});
        const rows=await sql`UPDATE app_business_charges SET status=${status},paid_at=CASE WHEN ${status}='paid' THEN COALESCE(paid_at,NOW()) ELSE NULL END,
          notes=CASE WHEN ${input.notes===undefined}::boolean THEN notes ELSE ${String(input.notes||'').trim().slice(0,2000)} END,
          updated_by=${admin.id},updated_at=NOW()
          WHERE id=${id} AND business_id=${businessId}
          RETURNING id,business_id,concept_key,title,description,billing_mode,amount,status,due_date,paid_at,reference,notes,created_at,updated_at`;
        if(!rows.length)return send(res,404,{error:'No se encontró el cargo.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          VALUES(${businessId},${admin.id},'business.charge_status_updated','business_charge',${id},${JSON.stringify({status})}::jsonb)`;
        return send(res,200,{charge:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }

    if (path === '/api/admin/businesses') {
      const admin=await authenticated(req,res,true); if(!admin) return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT b.id,b.name,b.slug,b.active,b.address,b.phone,b.email,b.ruc,b.owner_name,b.created_at,b.updated_at,
          bc.industry_key,bc.config_mode,bc.modules AS configured_modules,
          (SELECT COALESCE(json_agg(a.module_key) FILTER (WHERE a.status='pending' AND a.contracted=FALSE),'[]'::json) FROM app_business_addons a WHERE a.business_id=b.id) AS pending_addon_modules,
          (SELECT r.version FROM app_business_versions bv JOIN app_releases r ON r.id=bv.installed_release_id WHERE bv.business_id=b.id LIMIT 1) AS installed_version,
          (SELECT r.version FROM app_business_versions bv JOIN app_releases r ON r.id=bv.target_release_id WHERE bv.business_id=b.id LIMIT 1) AS target_version,
          license_info.license_mode,
          license_info.status AS license_status,
          license_info.plan AS license_plan_key,
          to_char(license_info.expires_at,'YYYY-MM-DD') AS license_expires_at,
          license_info.is_trial AS license_is_trial,
          user_stats.user_count,
          user_stats.active_user_count,
          invoice_stats.customer_count,
          state_info.product_count,
          invoice_stats.sales_count,
          state_info.purchase_count,
          movement_stats.recorded_income,
          movement_stats.recorded_expenses,
          invoice_stats.sales_total,
          state_info.last_sync,
          user_stats.last_seen_at
          FROM businesses b LEFT JOIN app_business_config bc ON bc.business_id=b.id
          LEFT JOIN LATERAL (
            SELECT CASE WHEN l.is_trial THEN 'trial' WHEN l.billing_cycle IS NOT NULL THEN l.billing_cycle WHEN l.monthly_amount>0 THEN 'monthly' WHEN l.expires_at IS NULL THEN 'permanent' ELSE 'fixed_term' END AS license_mode,
              l.status,l.plan,l.expires_at,l.is_trial FROM app_licenses l WHERE l.business_id=b.id
              ORDER BY (l.status='active') DESC,l.created_at DESC LIMIT 1
          ) license_info ON TRUE
          LEFT JOIN LATERAL (
            SELECT COUNT(*)::int AS user_count,COUNT(*) FILTER(WHERE u.active=TRUE)::int AS active_user_count,MAX(u.last_seen_at) AS last_seen_at
            FROM app_users u WHERE u.business_id=b.id
          ) user_stats ON TRUE
          LEFT JOIN LATERAL (
            SELECT COUNT(DISTINCT lower(trim(item->>'party'))) FILTER(WHERE COALESCE(trim(item->>'party'),'')<>'')::int AS customer_count,
              COUNT(*)::int AS sales_count,
              COALESCE(SUM(COALESCE(NULLIF(item->>'total','')::numeric,NULLIF(item->>'totalAmount','')::numeric,NULLIF(item->>'amount','')::numeric,0)) FILTER(WHERE COALESCE(item->>'status','completed') NOT IN ('cancelled','void')),0)::numeric(14,2) AS sales_total
            FROM app_state st CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'invoices')='array' THEN st.data->'invoices' ELSE '[]'::jsonb END) item WHERE st.business_id=b.id
          ) invoice_stats ON TRUE
          LEFT JOIN LATERAL (
            SELECT COALESCE(SUM((item->>'amount')::numeric) FILTER(WHERE item->>'type'='income'),0)::numeric(14,2) AS recorded_income,
              COALESCE(SUM((item->>'amount')::numeric) FILTER(WHERE item->>'type'='expense'),0)::numeric(14,2) AS recorded_expenses
            FROM app_state st CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'movements')='array' THEN st.data->'movements' ELSE '[]'::jsonb END) item WHERE st.business_id=b.id
          ) movement_stats ON TRUE
          LEFT JOIN LATERAL (
            SELECT CASE WHEN jsonb_typeof(st.data->'products')='array' THEN jsonb_array_length(st.data->'products') ELSE 0 END::int AS product_count,
              CASE WHEN jsonb_typeof(st.data->'purchases')='array' THEN jsonb_array_length(st.data->'purchases') ELSE 0 END::int AS purchase_count,st.updated_at AS last_sync
            FROM app_state st WHERE st.business_id=b.id LIMIT 1
          ) state_info ON TRUE
          WHERE NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL) ORDER BY b.created_at DESC`;
        return send(res,200,{businesses:rows});
      }
      if(req.method==='POST'){
        const input=body(req); const name=String(input.name||'').trim().slice(0,120);
        const slug=String(input.slug||name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,80);
        const industry=String(input.industry||'comercios_generales'),configMode=String(input.configMode||'template');
        const industries=['despensas_minimercados','tiendas_ropa_calzados','ferreterias','electronica_tecnologia','comercios_generales','panaderias','restaurantes','cafeterias_bares','talleres_mecanicos','barberias_peluquerias','centros_estetica','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','minimercados','despensas','tiendas','farmacias','distribuidoras'];
        if(!name||!slug) return send(res,400,{error:'Ingresá el nombre del negocio.'});
        if(!industries.includes(industry)||!['template','custom','hybrid'].includes(configMode))return send(res,400,{error:'Seleccioná una modalidad de configuración válida.'});
        if(input.activateTrial===true&&input.trialOptInConfirmed!==true)return send(res,400,{code:'TRIAL_CONSENT_REQUIRED',error:'Confirmá expresamente que querés iniciar la prueba gratuita.'});
        const activateTrial=input.activateTrial===true && input.trialOptInConfirmed===true;
        const activationMode=String(input.activationMode||((input.activateTrial===true)?'trial':'pending'));
        if(!['pending','trial','commercial'].includes(activationMode))return send(res,400,{error:'Elegí una modalidad de activación válida.'});
        if(activationMode==='trial'&&!activateTrial)return send(res,400,{code:'TRIAL_CONSENT_REQUIRED',error:'Confirmá expresamente la prueba antes de crear el negocio.'});
        if(activationMode!=='trial'&&activateTrial)return send(res,400,{error:'La modalidad seleccionada no coincide con la prueba gratuita.'});
        if(activationMode==='commercial'&&input.commercialConfirmed!==true)return send(res,400,{code:'COMMERCIAL_CONFIRMATION_REQUIRED',error:'Confirmá el plan, los módulos y los importes de la licencia comercial.'});
        const activateCommercial=activationMode==='commercial';
        const commercialDuration=String(input.commercialDuration||'monthly');
        if(activateCommercial&&!['monthly','year_1','permanent'].includes(commercialDuration))return send(res,400,{error:'Elegí suscripción mensual, anual o licencia permanente.'});
        const billingCycle=commercialDuration==='year_1'?'annual':commercialDuration==='permanent'?'permanent':'monthly';
        const trialSettingsRows=activateTrial?await sql`SELECT trial_enabled,trial_days,device_limit FROM app_license_settings WHERE setting_key='default' LIMIT 1`:[];
        const trialSettings=trialSettingsRows[0]||{trial_enabled:true,trial_days:15,device_limit:5};
        if(activateTrial&&trialSettings.trial_enabled!==true)return send(res,409,{code:'TRIAL_DISABLED',error:'Las pruebas gratuitas están deshabilitadas en la configuración global.'});
        const licensePlanKey=String(input.licensePlanKey||input.trialPlanKey||'basic');
        const trialPlanKey=String(input.trialPlanKey||licensePlanKey);
        if(!['basic','professional','enterprise'].includes(licensePlanKey)||!['basic','professional','enterprise'].includes(trialPlanKey))return send(res,400,{error:'Seleccioná un tipo de licencia válido.'});
        if(activateTrial&&trialPlanKey!==licensePlanKey)return send(res,400,{error:'El plan de prueba debe coincidir con el tipo de licencia seleccionado.'});
        const planRows=await sql`SELECT plan_key,modules,setup_amount,configuration_amount,monthly_amount,user_limit,device_limit,module_prices,annual_discount_percent,permanent_price FROM app_license_plan_settings WHERE plan_key=${licensePlanKey} LIMIT 1`;
        if(!planRows.length)return send(res,409,{error:'No encontramos la configuración comercial del plan seleccionado.'});
        const planModules=[...new Set((Array.isArray(planRows[0].modules)?planRows[0].modules:[]).map(x=>String(x).trim()).filter(Boolean))];
        const validModules=await sql`SELECT module_key FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='core' AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(planModules)}::jsonb))`;
        if(!planModules.length||validModules.length!==planModules.length)return send(res,409,{error:'El plan contiene módulos no disponibles. Revisá las condiciones comerciales antes de crear el negocio.'});
        const requestedCoreModules=[...new Set((Array.isArray(input.additionalCoreModules)?input.additionalCoreModules:[]).map(x=>String(x).trim()).filter(Boolean))];
        const requestedAddons=[...new Set((Array.isArray(input.additionalModules)?input.additionalModules:[]).map(x=>String(x).trim()).filter(Boolean))];
        if(activateTrial&&(requestedAddons.length+requestedCoreModules.length>50||requestedAddons.some(key=>planModules.includes(key))))return send(res,400,{error:'Revisá los módulos adicionales de la prueba.'});
        if(requestedCoreModules.some(key=>planModules.includes(key)))return send(res,400,{error:'Los módulos adicionales no incluidos no pueden repetirse entre los módulos del plan.'});
        const coreRows=requestedCoreModules.length?await sql`SELECT module_key,setup_price,monthly_price FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='core' AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(requestedCoreModules)}::jsonb))`:[];
        if(coreRows.length!==requestedCoreModules.length)return send(res,400,{error:'Uno o más módulos adicionales del plan no están disponibles o implementados.'});
        const addonRows=requestedAddons.length?await sql`SELECT module_key,monthly_price,setup_price FROM app_module_catalog WHERE active=TRUE AND implemented=TRUE AND commercial_mode='addon' AND module_key IN (SELECT jsonb_array_elements_text(${JSON.stringify(requestedAddons)}::jsonb))`:[];
        if(addonRows.length!==requestedAddons.length)return send(res,400,{error:'Uno o más complementos seleccionados no están disponibles para contratación.'});
        const licensedModules=[...new Set([...planModules,...requestedCoreModules,...requestedAddons])];
        const selectedModules=activateTrial?licensedModules:planModules;
        if(activateTrial&&licensedModules.includes('delivery')&&!['products','sales','inventory','cash'].every(key=>licensedModules.includes(key)))return send(res,400,{error:'Para probar pedidos y catálogo, incluí también Productos y costos, Ventas, Inventario y Caja.'});
        const moduleOverrides=planRows[0].module_prices&&typeof planRows[0].module_prices==='object'?planRows[0].module_prices:{};
        const moduleCharge=(row,kind)=>{const override=moduleOverrides[row.module_key]||{};return Number(override[kind]??row[kind==='setup'?'setup_price':'monthly_price']??0);};
        const extraRows=[...coreRows,...addonRows];
        const baseSetup=Number(billingCycle==='permanent'&&activateCommercial?planRows[0].permanent_price:planRows[0].setup_amount);
        const baseMonthly=billingCycle==='permanent'&&activateCommercial?0:Number(planRows[0].monthly_amount||0);
        const discount=Number(planRows[0].annual_discount_percent??0);
        const extraSetup=extraRows.reduce((sum,row)=>sum+moduleCharge(row,'setup'),0),extraMonthly=extraRows.reduce((sum,row)=>sum+moduleCharge(row,'monthly'),0);
        const rate=baseMonthly+extraMonthly,planSetup=baseSetup+extraSetup;
        const planMonthly=activateCommercial&&billingCycle==='annual'?0:rate;
        const planAnnual=activateCommercial&&billingCycle==='annual'?Math.round(rate*12*(1-discount/100)):0;
        if(![baseSetup,baseMonthly,extraSetup,extraMonthly,planSetup,planMonthly,planAnnual].every(value=>Number.isFinite(value)&&value>=0&&value<=1000000000)||!Number.isFinite(discount)||discount<0||discount>100||extraRows.some(row=>['setup','monthly'].some(kind=>!Number.isFinite(moduleCharge(row,kind))||moduleCharge(row,kind)<0)))return send(res,409,{error:'El catálogo comercial tiene importes inválidos.'});
        if(activateCommercial&&billingCycle==='permanent'&&baseSetup<=0)return send(res,409,{error:'Configurá el precio de la licencia permanente antes de contratar.'});
        if(licensedModules.some(key=>['sales','inventory','purchases','recipes','production'].includes(key))&&!licensedModules.includes('products'))return send(res,400,{error:'Para contratar esos módulos también se necesita Productos y costos.'});
        if(licensedModules.includes('users')&&!licensedModules.includes('employees'))return send(res,400,{error:'Usuarios y permisos requiere Empleados y pagos.'});
        const includeConfiguration=input.includeConfiguration===true&&!activateTrial;
        const configurationPlan=includeConfiguration?String(input.configurationPlan||licensePlanKey):null;
        if(includeConfiguration&&!['basic','professional','enterprise'].includes(configurationPlan))return send(res,400,{error:'Seleccioná un nivel válido para la configuración inicial.'});
        const configurationRows=includeConfiguration?await sql`SELECT configuration_amount FROM app_license_plan_settings WHERE plan_key=${configurationPlan} LIMIT 1`:[];
        if(includeConfiguration&&!configurationRows.length)return send(res,409,{error:'No encontramos el nivel de configuración seleccionado.'});
        const configurationAmount=includeConfiguration?Number(configurationRows[0].configuration_amount||0):0;
        const planUserLimit=planRows[0].user_limit===null?null:Number(planRows[0].user_limit);
        if(selectedModules.some(key=>['sales','inventory','purchases','recipes','production'].includes(key))&&!selectedModules.includes('products'))return send(res,400,{error:'Los módulos de ventas, inventario, compras y producción requieren Productos y costos.'});
        if(selectedModules.includes('users')&&!selectedModules.includes('employees'))return send(res,400,{error:'La gestión de usuarios requiere el módulo Empleados y pagos.'});
        // Los límites de dispositivos se heredan del plan comercial seleccionado; NULL significa ilimitado.
        const licenseDeviceLimit=planRows[0].device_limit===null||planRows[0].device_limit===undefined?null:Number(planRows[0].device_limit);
        const newLicenseCode='MTS-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(3).toString('hex').toUpperCase();
        const quotationId=String(input.quotationId||'');
        const requestedReleaseId=String(input.releaseId||'');
        let selectedRelease;
        if(requestedReleaseId){
          if(!/^[0-9a-f-]{36}$/i.test(requestedReleaseId))return send(res,400,{error:'La versión inicial seleccionada no es válida.'});
          const chosen=await sql`SELECT id,version,delivery_ready,status FROM app_releases WHERE id=${requestedReleaseId} LIMIT 1`;
          if(!chosen.length||chosen[0].status!=='published'||chosen[0].delivery_ready!==true)return send(res,409,{error:'La versión seleccionada no tiene un paquete independiente listo para instalar.'});
          selectedRelease=chosen[0];
        }else{
          const current=await sql`SELECT id,version,delivery_ready,status FROM app_releases WHERE version='2.0.1' AND status='published' LIMIT 1`;
          if(!current.length)return send(res,409,{error:'No hay una versión base registrada para crear el negocio.'});
          selectedRelease=current[0];
        }
        const requestedTrialDays=Number(trialSettings.trial_days||7);
        if(quotationId&&!/^[0-9a-f-]{36}$/i.test(quotationId))return send(res,400,{error:'Referencia de cotización no válida.'});
        let linkedCommercialQuote=null;
        if(quotationId){
          const quote=await sql`SELECT id,status,prospect_name,prospect_email,industry_key,config_mode,modules,price_breakdown,plan_type,setup_amount,monthly_amount,annual_amount FROM app_quotations WHERE id=${quotationId} AND business_id IS NULL AND status IN ('draft','sent','accepted') LIMIT 1`;
          if(!quote.length)return send(res,404,{error:'No se encontró una cotización abierta para vincular.'});
          linkedCommercialQuote=quote[0];
          if(activateCommercial&&quote[0].status!=='accepted')return send(res,409,{error:'La cotización vinculada debe estar aceptada antes de activar la licencia. Podés crearla sin vincular esa cotización.'});
          const quoteModules=Array.isArray(quote[0].modules)?quote[0].modules:[];
          const expectedExtras=[...requestedCoreModules,...requestedAddons].sort();
          const quotedExtras=quoteModules.filter(key=>!selectedModules.includes(key)).sort();
          const quotedConfiguration=Array.isArray(quote[0].price_breakdown?.services)?quote[0].price_breakdown.services.filter(item=>item.key==='configuration').reduce((sum,item)=>sum+Number(item.setup||0),0):0;
          if(quote[0].prospect_name!==name||quote[0].prospect_email!==String(input.email||'').trim()||quote[0].price_breakdown?.licensePlanKey!==licensePlanKey||JSON.stringify(quotedExtras)!==JSON.stringify(expectedExtras)||(quote[0].price_breakdown?.firstMonthIncluded!==true&&quotedConfiguration!==configurationAmount))return send(res,409,{error:'La cotización no coincide con el nombre, licencia, complementos o configuración inicial actuales. Generá una cotización nueva.'});
          if(activateCommercial&&(quote[0].plan_type!==billingCycle||(quote[0].price_breakdown?.firstMonthIncluded!==true&&(Number(quote[0].setup_amount)!==planSetup+configurationAmount||Number(quote[0].annual_amount)!==planAnnual||Number(quote[0].monthly_amount)!==planMonthly))))return send(res,409,{error:'La cotización aceptada no coincide con la modalidad y los importes actuales del catálogo.'});
        }
        const deferredCommercial=activateCommercial&&billingCycle!=='permanent'&&(!linkedCommercialQuote||linkedCommercialQuote.price_breakdown?.firstMonthIncluded===true);
        const directCommercial=activateCommercial&&!deferredCommercial;
        const retainPendingQuote=deferredCommercial||linkedCommercialQuote?.price_breakdown?.firstMonthIncluded===true;
        const firstRecurring=billingCycle==='annual'?Math.round((baseMonthly*11+extraMonthly*12)*(1-discount/100)):extraMonthly;
        const initialOffer={firstMonthIncluded:true,includedModules:planModules,licensePlanKey,renewalMonthlyAmount:rate,userLimit:planUserLimit,deviceLimit:licenseDeviceLimit,initialPayable:planSetup+configurationAmount+firstRecurring,firstRecurring,monthlyBase:baseMonthly,annualDiscountPercent:discount,setupFee:baseSetup,services:includeConfiguration?[{key:'configuration',setup:configurationAmount}]:[],modules:extraRows.map(row=>({key:row.module_key,setup:moduleCharge(row,'setup'),monthly:moduleCharge(row,'monthly')})),currency:'PYG'};
        const id=crypto.randomUUID();
        const trialCode='TRIAL-'+id.replace(/-/g,'').slice(0,16).toUpperCase();
        const licenseSystem=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
        const rows=await sql`WITH created AS (
          INSERT INTO businesses(id,name,slug,active,address,phone,email,ruc,owner_name)
          SELECT ${id},${name},${slug},TRUE,${String(input.address||'').slice(0,250)},${String(input.phone||'').slice(0,60)},${String(input.email||'').slice(0,254)},${String(input.ruc||'').slice(0,40)},${String(input.ownerName||'').slice(0,120)}
          WHERE NOT ${activateTrial}::boolean OR COALESCE((SELECT trial_enabled FROM app_license_settings WHERE setting_key='default'),TRUE)
          RETURNING *
        ), state_created AS (
          INSERT INTO app_state(data,business_id) SELECT '{}'::jsonb,id FROM created ON CONFLICT(business_id) DO NOTHING RETURNING business_id
        ), config_created AS (
          INSERT INTO app_business_config(business_id,industry_key,config_mode,modules,created_by,updated_by)
          SELECT id,${industry},${configMode},${JSON.stringify(directCommercial?licensedModules:selectedModules)}::jsonb,${admin.id},${admin.id} FROM created RETURNING business_id
        ), version_created AS (
          INSERT INTO app_business_versions(business_id,installed_release_id,target_release_id,updated_by)
          SELECT id,${selectedRelease.id},${selectedRelease.id},${admin.id} FROM created
          RETURNING business_id
        ), trial_settings AS (
          SELECT
            COALESCE((SELECT trial_enabled FROM app_license_settings WHERE setting_key='default'),TRUE) AS enabled,
            COALESCE((SELECT trial_days FROM app_license_settings WHERE setting_key='default'),15) AS trial_days,
            10::int AS user_limit,
            CASE WHEN EXISTS(SELECT 1 FROM app_license_settings WHERE setting_key='default') THEN (SELECT device_limit FROM app_license_settings WHERE setting_key='default') ELSE 5 END AS device_limit
        ), trial_created AS (
          INSERT INTO app_licenses(
            business_id,license_code,system_name,plan,status,sold_at,expires_at,
            setup_amount,monthly_amount,billing_day,user_limit,device_limit,created_by,is_trial,
            trial_started_at,trial_days,modules
          )
          SELECT created.id,${trialCode},${licenseSystem},${trialPlanKey},'active',CURRENT_DATE,
            (CURRENT_DATE + trial_settings.trial_days),
            0,0,1,trial_settings.user_limit,trial_settings.device_limit,${admin.id},TRUE,NOW(),trial_settings.trial_days,
            ${JSON.stringify(selectedModules)}::jsonb
          FROM created CROSS JOIN trial_settings
          WHERE ${activateTrial}::boolean=TRUE AND trial_settings.enabled=TRUE
          RETURNING id,business_id,license_code,plan,status,expires_at,is_trial,trial_days,device_limit,modules
        ), commercial_created AS (
          INSERT INTO app_licenses(business_id,license_code,system_name,plan,status,sold_at,expires_at,setup_amount,configuration_plan,configuration_amount,monthly_amount,annual_amount,billing_cycle,billing_day,user_limit,device_limit,created_by,is_trial,modules)
          SELECT id,${newLicenseCode},${licenseSystem},${licensePlanKey},'active',CURRENT_DATE,
            CASE WHEN ${commercialDuration}='permanent' THEN NULL WHEN ${commercialDuration}='year_1' THEN (CURRENT_DATE+INTERVAL '1 year')::date ELSE (CURRENT_DATE+INTERVAL '1 month')::date END,
            ${planSetup},${configurationPlan},${configurationAmount},${planMonthly},${planAnnual},${billingCycle},1,${planUserLimit},${licenseDeviceLimit},${admin.id},FALSE,${JSON.stringify(licensedModules)}::jsonb
          FROM created WHERE ${directCommercial}::boolean=TRUE
          RETURNING id,business_id,license_code,plan,status,expires_at,is_trial,monthly_amount,annual_amount,billing_cycle,setup_amount,configuration_amount,modules
        ), modules_activated AS (
          INSERT INTO app_business_addons(business_id,module_key,contracted,enabled,status,contracted_at,activated_at,updated_by,updated_at)
          SELECT commercial_created.business_id,extras.module_key,TRUE,TRUE,'active',NOW(),NOW(),${admin.id},NOW()
          FROM commercial_created
          CROSS JOIN jsonb_to_recordset(${JSON.stringify([...requestedCoreModules,...requestedAddons].map(module_key=>({module_key})))}::jsonb) AS extras(module_key text)
          JOIN app_module_catalog catalog ON catalog.module_key=extras.module_key AND catalog.active=TRUE AND catalog.implemented=TRUE
          ON CONFLICT(business_id,module_key) DO UPDATE SET contracted=TRUE,enabled=TRUE,status='active',contracted_at=NOW(),activated_at=NOW(),deactivated_at=NULL,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING module_key
        ), commercial_audit AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT business_id,${admin.id},'license.created','license',id::text,
            jsonb_build_object('source','business_wizard','plan',plan,'status',status,'modules',modules,'setupAmount',setup_amount,'configurationAmount',configuration_amount,'monthlyAmount',monthly_amount,'annualAmount',annual_amount,'billingCycle',billing_cycle)
          FROM commercial_created RETURNING id
        ), modules_pending AS (
          INSERT INTO app_business_addons(business_id,module_key,contracted,enabled,status,contracted_at,activated_at,deactivated_at,updated_by,updated_at)
          SELECT created.id,requested.module_key,FALSE,FALSE,'pending',NULL,NULL,NULL,${admin.id},NOW()
          FROM created
          CROSS JOIN jsonb_to_recordset(${JSON.stringify([...requestedCoreModules,...requestedAddons].map(module_key=>({module_key})))}::jsonb) AS requested(module_key text)
          WHERE ${activateTrial}::boolean=FALSE AND ${directCommercial}::boolean=FALSE
          ON CONFLICT (business_id,module_key) DO UPDATE SET contracted=FALSE,enabled=FALSE,status='pending',contracted_at=NULL,activated_at=NULL,deactivated_at=NULL,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING module_key
        ), quote_linked AS (
          UPDATE app_quotations SET business_id=(SELECT id FROM created),status=CASE WHEN status='accepted' AND NOT ${retainPendingQuote}::boolean THEN 'converted' ELSE status END,updated_at=NOW()
          WHERE id=NULLIF(${quotationId},'')::uuid AND (business_id IS NULL OR business_id=(SELECT id FROM created)) RETURNING id
        ), subscription_offer_created AS (
          INSERT INTO app_quotations(business_id,prospect_name,prospect_email,industry_key,config_mode,modules,plan_type,setup_amount,monthly_amount,annual_amount,currency,status,notes,price_breakdown,is_module_expansion,created_by)
          SELECT id,${name},${String(input.email||'').trim()},${industry},${configMode},${JSON.stringify(licensedModules)}::jsonb,${billingCycle},${planSetup+configurationAmount},${planMonthly},${planAnnual},'PYG','accepted','Condiciones confirmadas por el administrador; pago pendiente de verificar.',${JSON.stringify(initialOffer)}::jsonb,FALSE,${admin.id}
          FROM created WHERE ${deferredCommercial}::boolean AND ${!quotationId}::boolean
          RETURNING id,business_id
        ), subscription_offer_audit AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT business_id,${admin.id},'commercial.quotation_created','quotation',id::text,jsonb_build_object('source','business_wizard','paymentPending',true) FROM subscription_offer_created
          RETURNING id
        ), audit_created AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT id,${admin.id},'business.created','business',id,${JSON.stringify({name,slug,industry,configMode,modules:selectedModules,licensePlanKey,additionalCoreModules:requestedCoreModules,additionalModules:requestedAddons,includeConfiguration,configurationPlan,configurationAmount,quotationId:quotationId||null,trialLicense:activateTrial,commercialLicense:activateCommercial,trialDays:activateTrial?requestedTrialDays:null})}::jsonb FROM created RETURNING id
        )
        SELECT created.*,
          (SELECT json_build_object('id',l.id,'licenseCode',l.license_code,'plan',l.plan,'status',l.status,'expiresAt',l.expires_at,'isTrial',l.is_trial,'trialDays',l.trial_days,'modules',l.modules) FROM trial_created l LIMIT 1) AS trial_license,
          (SELECT row_to_json(l) FROM commercial_created l LIMIT 1) AS paid_license,
          (SELECT COUNT(*)::int FROM modules_pending) AS addons_pending_count,
          (SELECT COUNT(*)::int FROM modules_activated) AS addons_activated_count
        FROM created`;
        if(!rows.length)return send(res,409,{code:'TRIAL_DISABLED',error:'La configuración de prueba cambió. Actualizá el formulario e intentá nuevamente; no se creó el negocio.'});
        const trialLicense=rows[0]?.trial_license||null,commercialLicense=rows[0]?.paid_license||null;
        if(directCommercial&&!commercialLicense)return send(res,409,{error:'No se pudo activar la licencia comercial. Verificá el registro antes de volver a intentarlo.'});
        await notifyAdminEmail('business_created',rows[0].id);
        return send(res,201,{business:rows[0],configuration:{industry,configMode,modules:directCommercial?licensedModules:selectedModules},subscriptionPending:deferredCommercial,version:{id:selectedRelease.id,version:selectedRelease.version},licenseCreated:!!(trialLicense||commercialLicense),trialLicense,license:commercialLicense,additionalCoreModules:requestedCoreModules,additionalModules:requestedAddons,pendingModules:directCommercial?[]:requestedCoreModules,pendingAddons:Number(rows[0]?.addons_pending_count||0),activatedAddons:Number(rows[0]?.addons_activated_count||0)});
      }
      if(req.method==='PATCH'){
        const input=body(req); const id=String(input.id||''); if(!id) return send(res,400,{error:'Falta el identificador del negocio.'});
        if(typeof input.active==='boolean'){
          const rows=await sql`WITH changed AS (
            UPDATE businesses SET active=${input.active},updated_at=NOW() WHERE id=${id} RETURNING *
          ), revoked AS (
            UPDATE app_users SET session_version=session_version+1 WHERE business_id=${id} AND is_platform_admin=FALSE RETURNING id
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT id,${admin.id},CASE WHEN ${input.active}::boolean THEN 'business.reactivated' ELSE 'business.deactivated' END,
              'business',id,${JSON.stringify({active:input.active})}::jsonb FROM changed RETURNING id
          )
          SELECT * FROM changed`;
          if(!rows[0]) return send(res,404,{error:'No se encontró el negocio.'});
          await notifyAdminEmail(input.active?'business_reactivated':'business_suspended');
          return send(res,200,{business:rows[0],message:input.active?'Negocios reactivada.':'Negocio desactivado. El acceso de sus usuarios quedó bloqueado.'});
        }
        const rows=await sql`WITH changed AS (
          UPDATE businesses SET name=COALESCE(${input.name===undefined?null:String(input.name).trim().slice(0,120)},name),
            address=COALESCE(${input.address===undefined?null:String(input.address).slice(0,250)},address),
            phone=COALESCE(${input.phone===undefined?null:String(input.phone).slice(0,60)},phone),
            email=COALESCE(${input.email===undefined?null:String(input.email).slice(0,254)},email),
            ruc=COALESCE(${input.ruc===undefined?null:String(input.ruc).slice(0,40)},ruc),
            owner_name=COALESCE(${input.ownerName===undefined?null:String(input.ownerName).slice(0,120)},owner_name),
            updated_at=NOW() WHERE id=${id} RETURNING *
        ), audit AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT id,${admin.id},'business.updated','business',id,'{}'::jsonb FROM changed RETURNING id
        )
        SELECT * FROM changed`;
        if(!rows[0]) return send(res,404,{error:'No se encontró el negocio.'});
        await notifyAdminEmail('business_updated');
        return send(res,200,{business:rows[0]});
      }
      if(req.method==='DELETE'){
        const id=String(body(req).id||'').trim();
        if(!id) return send(res,400,{error:'Falta el identificador del negocio.'});
        const business=await sql`SELECT id,name,active FROM businesses WHERE id=${id} LIMIT 1`;
        if(!business[0]) return send(res,404,{error:'No se encontró el negocio.'});
        const alreadyArchived=await sql`SELECT id FROM app_trash WHERE entity_type='business' AND entity_id=${id} AND restored_at IS NULL LIMIT 1`;
        if(alreadyArchived.length) return send(res,409,{error:'Este negocio ya está en la papelera. Podés restaurarlo desde Administración.'});
        const snapshot=await sql`SELECT * FROM businesses WHERE id=${id} LIMIT 1`;
        await sql`INSERT INTO app_trash(entity_type,entity_id,business_id,payload,deleted_by) VALUES('business',${id},${id},${JSON.stringify(snapshot[0])}::jsonb,${admin.id})`;
        await sql`UPDATE businesses SET active=FALSE,updated_at=NOW() WHERE id=${id}`;
        await sql`UPDATE app_users SET session_version=session_version+1 WHERE business_id=${id} AND is_platform_admin=FALSE`;
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${id},${admin.id},'business.trashed','business',${id},${JSON.stringify({name:business[0].name})}::jsonb)`;
        await notifyAdminEmail('business_archived');
        return send(res,200,{ok:true,deleted:false,trashed:true,message:'Negocio movido a la papelera. Sus datos se conservaron y puede restaurarse.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/clients') {
      const admin=await authenticated(req,res,true); if(!admin) return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const sql=db();
      const rows=await sql`SELECT b.id AS business_id,b.name AS business_name,MIN(item->>'party') AS customer_name,COUNT(*)::int AS note_count,COALESCE(SUM(NULLIF(item->>'amount','')::numeric),0)::numeric(14,2) AS note_total,MAX(NULLIF(item->>'date','')::date) AS last_note_date FROM app_state st JOIN businesses b ON b.id=st.business_id CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(st.data->'invoices')='array' THEN st.data->'invoices' ELSE '[]'::jsonb END) item WHERE COALESCE(trim(item->>'party'),'')<>'' GROUP BY b.id,b.name,lower(trim(item->>'party')) ORDER BY b.name,customer_name LIMIT 1000`;
      return send(res,200,{clients:rows});
    }

    // User preference for the independently scheduled weekly technical report.
    // It does not alter internal alerts, cron backups or the external task schedule.
    // Fixed technical diagnostics: owner-only and audited, with no executable user-supplied text.


    // Owner-only archived technical evidence; report contents are created by the server.
    if(path==='/api/admin/technical-reports'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const reports=require('../lib/technical-reports'),commands=require('../lib/technical-commands'),sql=db();
      if(requestMethod==='GET'){
        const q=req.query||{},u=new URL(req.url,'https://mattsystem.vercel.app'),get=k=>q[k]??u.searchParams.get(k);
        const id=get('id');
        if(id!==null&&id!==undefined){
          if(!reports.validId(id))return send(res,400,{error:'Referencia inválida.'});
          const report=await reports.detail(sql,id);
          if(!report)return send(res,404,{error:'Informe no encontrado.'});
          const download=get('download');
          if(download!==null&&download!==undefined){
            if(download!=='pdf')return send(res,400,{error:'Formato de descarga inválido.'});
            const pdf=require('../technical-center'),bytes=Buffer.from(pdf.operationPdf(report,true));
            res.statusCode=200;
            res.setHeader('Content-Type','application/pdf');
            res.setHeader('Content-Disposition','attachment; filename="'+pdf.operationFileName(report)+'"');
            res.setHeader('Content-Length',String(bytes.length));
            res.setHeader('Cache-Control','private, no-store, max-age=0');
            res.setHeader('X-Content-Type-Options','nosniff');
            res.setHeader('Cross-Origin-Resource-Policy','same-origin');
            res.setHeader('X-Frame-Options','DENY');
            res.setHeader('Content-Security-Policy',"default-src 'none'; frame-ancestors 'none'; sandbox");
            return res.end(bytes);
          }
          return send(res,200,{report});
        }
        const filter=reports.filters({type:get('type'),outcome:get('outcome'),date:get('date')});
        if(!filter)return send(res,400,{error:'Filtros inválidos.'});
        return send(res,200,await reports.list(sql,filter));
      }
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req),started=Date.now();
      if(input?.action==='generate'){
        const integral=require('../lib/technical-integral'),format=integral.parseReport(input);
        if(!format)return send(res,400,{error:'Formato de informe inválido.'});
        let info=null;try{info=await getVersionDeployments();}catch(_){}
        const report=await integral.generate({sql,format,actor:admin,env:process.env,info,emailStatus:adminEmailStatus(),started});
        const reportRecorded=await reports.safeArchive(sql,admin.id,report);
        return send(res,200,{report,reportRecorded});
      }
      if(!input||Array.isArray(input)||Object.keys(input).length!==2||input.action!=='verify'||!reports.validId(input.reference))return send(res,400,{error:'Operación no permitida.'});
      const approval=await reports.approvedChange(sql,input.reference);
      if(!approval)return send(res,404,{error:'Autorización no encontrada.'});
      let info=null,diagnostics={};
      try{info=await getVersionDeployments();}catch(_){}
      if(info?.activeVerified===true&&info?.running?.environment==='production'&&info.running.id===info.active?.id&&info.running.commit===info.active?.commit){
        for(const [key,cmd] of [['database','verificar-db'],['backups','verificar-respaldos'],['security','verificar-seguridad']]){
          try{diagnostics[key]=await commands.execute(sql,cmd,process.env);}catch(_){}
        }
      }
      const report=reports.verification({approval,info,diagnostics,actor:admin,started,env:process.env});
      const reportRecorded=await reports.safeArchive(sql,admin.id,report);
      return send(res,200,{report,reportRecorded});
    }
    if(path==='/api/admin/technical-incidents'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const integral=require('../lib/technical-integral'),sql=db();
      if(requestMethod==='GET')return send(res,200,await integral.list(sql));
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const input=body(req);if(!integral.parseIncident(input))return send(res,400,{error:'Operación inválida.'});
      const result=await integral.transition({sql,input,actor:admin,env:process.env});
      return result.error?send(res,result.status,{error:result.error}):send(res,200,result);
    }
    // Owner-only repair observations. No arbitrary commands or provider changes.
    if(path==='/api/admin/technical-repair'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(!sameOrigin(req))return send(res,403,{error:'Solicitud no permitida.'});
      const repair=require('../lib/technical-repair'),input=repair.parse(body(req));if(!input)return send(res,400,{error:'Observación no permitida.'});
      const result=await repair.record(db(),input,admin,process.env);
      if(result.error)return send(res,result.status,{error:result.error});
      let alert='not_required';
      if(repair.needsAlert(result.report)){
        try{const count=await notifyPlatformAdmins(null,'system_activity','Reparación técnica sin resolver',repair.alertMessage(input.kind),30);alert=count>0?'registered':'recent';}
        catch(_){alert='unconfirmed';}
      }
      // Do not resend mail on retries of the same archived observation; the relay also deduplicates critical events.
      let email='not_required';
      if(repair.needsAlert(result.report))email=result.duplicate?'not_repeated':await notifyAdminEmail('technical_repair_failed');
      return send(res,200,{report:result.report,reportRecorded:true,alert,email,duplicate:result.duplicate});
    }
    // Maintenance planning: no provider write credentials, no shell, no deployment execution.
    if(path==='/api/admin/technical-changes'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const changes=require('../lib/technical-changes'),commands=require('../lib/technical-commands'),reports=require('../lib/technical-reports'),sql=db();
      // Tie this short-lived approval to this authenticated browser session, not just its user ID.
      const actor={id:admin.id,session_version:admin.session_version,technicalSession:crypto.createHmac('sha256',secret('SESSION_SECRET')).update('technical-change-session:'+String(cookie(req)||'')).digest('hex')};
      if(requestMethod==='GET'){
        const info=await getVersionDeployments();
        return send(res,200,{...changes.candidates(info),history:await changes.history(sql,info)});
      }
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const raw=body(req);
      if(Buffer.byteLength(JSON.stringify(raw),'utf8')>6000)return send(res,400,{error:'Datos inválidos.'});
      const input=changes.parse(raw);if(!input)return send(res,400,{error:'Operación o confirmaciones inválidas.'});
      const started=Date.now();
      async function rejectApproval(status,error,plan=null,diagnostics={},reference=null){
        const report=reports.change({type:'approval',kind:input.kind,plan,diagnostics,actor:admin,started,env:process.env,reference,outcome:'failed',reason:error});
        const reportRecorded=await reports.safeArchive(sql,admin.id,report);
        return send(res,status,{error,reportId:reportRecorded?report.id:null,reportRecorded});
      }
      if(input.action==='approve'){
        const ticket=changes.verify(input.ticket,actor,secret('SESSION_SECRET'));
        if(!ticket||ticket.kind!==input.kind||ticket.targetId!==input.targetId)return rejectApproval(409,'Prevalidación vencida o modificada. Volvé a comprobar.');
        // Separate atomic per-admin password attempt budget; restore the request context afterwards.
        const ctx=requestContext.getStore(),oldHash=ctx?.ipHash;
        const key=crypto.createHmac('sha256',secret('SESSION_SECRET')).update('technical-change-auth:'+admin.id).digest('hex');
        let attempts;
        try{
          setRequestContext({ipHash:key});
          attempts=await sql`INSERT INTO app_api_rate_limits(ip_hash,window_started,request_count,updated_at)
            VALUES(${key},NOW(),1,NOW())
            ON CONFLICT(ip_hash) DO UPDATE SET
             request_count=CASE WHEN app_api_rate_limits.window_started<=NOW()-INTERVAL '15 minutes' THEN 1 ELSE app_api_rate_limits.request_count+1 END,
             window_started=CASE WHEN app_api_rate_limits.window_started<=NOW()-INTERVAL '15 minutes' THEN NOW() ELSE app_api_rate_limits.window_started END,
             updated_at=NOW() RETURNING request_count`;
        }finally{setRequestContext({ipHash:oldHash});}
        if(!attempts[0]||Number(attempts[0].request_count)>5)return rejectApproval(429,'Límite de confirmaciones alcanzado. Volvé a intentar después de 15 minutos.',null,{},ticket.nonce);
        const credentials=await sql`SELECT password_hash FROM app_users WHERE id=${admin.id} AND active=TRUE AND is_platform_admin=TRUE LIMIT 1`;
        if(!credentials.length||!(await verifyPassword(input.currentPassword,credentials[0].password_hash)))return rejectApproval(403,'La contraseña actual no coincide.',null,{},ticket.nonce);
        const info=await getVersionDeployments();
        let diagnostics={};
        try{diagnostics.database=await commands.execute(sql,'verificar-db');diagnostics.backups=await commands.execute(sql,'verificar-respaldos');}catch(_){}
        const plan=changes.preflight(info,input.kind,input.targetId,diagnostics);
        if(ticket.exp<=Date.now()||!changes.samePlan(plan,ticket))return rejectApproval(409,'Cambió la versión o un control. Ejecutá otra prevalidación.',plan,diagnostics,ticket.nonce);
        const report=reports.change({type:'approval',kind:input.kind,plan,diagnostics,actor:admin,started,env:process.env,reference:ticket.nonce,outcome:'authorized',approved:true});
        const recorded=await changes.record(sql,admin.id,ticket,report);
        if(!recorded)return rejectApproval(409,'La autorización ya fue registrada o no pudo confirmarse. Revisá el historial.',plan,diagnostics,ticket.nonce);
        return send(res,200,{authorized:true,executed:false,reference:ticket.nonce,report,reportRecorded:true,history:await changes.history(sql,info)});
      }
      const info=await getVersionDeployments();
      let diagnostics={};
      if(changes.candidates(info).candidates.some(d=>d.id===input.targetId&&d.kinds.includes(input.kind))){
        try{diagnostics.database=await commands.execute(sql,'verificar-db');diagnostics.backups=await commands.execute(sql,'verificar-respaldos');}catch(_){}
      }
      const plan=changes.preflight(info,input.kind,input.targetId,diagnostics);
      const report=reports.change({type:'preflight',kind:input.kind,plan,diagnostics,actor:admin,started,env:process.env,outcome:plan.ready?'completed':'review'});
      const reportRecorded=await reports.safeArchive(sql,admin.id,report);
      return send(res,200,{...plan,ready:plan.ready&&reportRecorded,ticket:plan.ready&&reportRecorded?changes.issue(plan,actor,secret('SESSION_SECRET')):null,report,reportRecorded});
    }
    if(path==='/api/admin/technical-commands'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const commands=require('../lib/technical-commands'),reports=require('../lib/technical-reports'),sql=db();
      if(requestMethod==='GET')return send(res,200,{commands:commands.CATALOG,history:await commands.history(sql)});
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const command=commands.parseCommand(body(req));
      if(!command)return send(res,400,{error:'Comando no autorizado.'});
      const started=Date.now(),label=commands.CATALOG.find(c=>c.id===command)?.label;let result;
      try{result=await commands.execute(sql,command,process.env);}
      catch(_){
        let historyRecorded=false;
        const report=reports.diagnostic({command,label,result:null,actor:admin,started,env:process.env});
        try{historyRecorded=await commands.record(sql,admin.id,command,'failed',Date.now()-started,report);}catch(_){}
        return send(res,503,{error:'No se pudo completar la comprobación.',historyRecorded,reportId:historyRecorded?report.id:null});
      }
      let historyRecorded=false;
      const report=reports.diagnostic({command,label,result,actor:admin,started,env:process.env});
      try{historyRecorded=await commands.record(sql,admin.id,command,result.outcome,Date.now()-started,report);}catch(_){}
      return send(res,200,{...result,historyRecorded,report,reportRecorded:historyRecorded});
    }
    if(path==='/api/admin/weekly-technical-report'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(requestMethod==='GET'){
        const rows=await sql`SELECT enabled,updated_at FROM app_platform_settings WHERE setting_key='weekly_technical_report' LIMIT 1`;
        return send(res,200,{enabled:rows.length===0||rows[0].enabled===true,updatedAt:rows[0]?.updated_at||null});
      }
      if(requestMethod==='PUT'){
        const input=body(req);
        if(typeof input.enabled!=='boolean')return send(res,400,{error:'Indicá si el informe semanal debe estar habilitado.'});
        const rows=await sql`WITH changed AS (
          INSERT INTO app_platform_settings(setting_key,enabled,display_name,whatsapp_phone,welcome_message,updated_by,updated_at)
          VALUES('weekly_technical_report',${input.enabled},'Informe técnico semanal','','',${admin.id},NOW())
          ON CONFLICT(setting_key) DO UPDATE SET enabled=EXCLUDED.enabled,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          RETURNING enabled,updated_at
        ), audit AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
          SELECT NULL,${admin.id},'technical.weekly_report_status','platform_settings','weekly_technical_report',jsonb_build_object('enabled',enabled)
          FROM changed RETURNING id
        ) SELECT enabled,updated_at FROM changed`;
        if(typeof rows[0]?.enabled!=='boolean')return send(res,503,{error:'No se pudo confirmar el cambio.'});
        return send(res,200,{enabled:rows[0].enabled,updatedAt:rows[0].updated_at});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/email-alerts'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(req.method==='GET')return send(res,200,adminEmailStatus());
      if(req.method==='POST'&&body(req).action==='test'){
        const status=await notifyAdminEmail('connection_test');
        return send(res,status==='accepted'||status==='duplicate'?200:503,{status,accepted:status==='accepted'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/activity') {
      const admin=await authenticated(req,res,true); if(!admin) return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT l.id,l.action,l.entity_type,l.entity_id,l.details,l.created_at,u.name AS actor_name,u.email AS actor_email,b.name AS business_name FROM app_audit_logs l LEFT JOIN app_users u ON u.id=l.actor_user_id LEFT JOIN businesses b ON b.id=l.business_id ORDER BY l.created_at DESC LIMIT 250`;
        const notifications=await sql`SELECT n.id,n.title,n.message,n.type,n.read_at,n.created_at FROM app_notifications n WHERE n.user_id=${admin.id} AND n.type='system_activity' ORDER BY n.created_at DESC LIMIT 100`;
        return send(res,200,{activities:rows,notifications});
      }
      if(req.method==='PATCH'){
        const id=String(body(req).id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Alerta no válida.'});
        const updated=await sql`UPDATE app_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=${id} AND user_id=${admin.id} AND type='system_activity' RETURNING id,read_at`;
        if(!updated.length)return send(res,404,{error:'No se encontró la alerta.'});
        return send(res,200,{ok:true,notification:updated[0]});
      }
      if(req.method==='DELETE'){
        const target=String(body(req).target||'');
        if(target==='history'){
          const removed=await sql`DELETE FROM app_audit_logs RETURNING id`;
          return send(res,200,{ok:true,deleted:removed.length,target});
        }
        if(target==='alerts'){
          const removed=await sql`DELETE FROM app_notifications WHERE user_id=${admin.id} AND type='system_activity' RETURNING id`;
          return send(res,200,{ok:true,deleted:removed.length,target});
        }
        return send(res,400,{error:'Seleccioná si querés eliminar el historial o las alertas.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/notifications') {
      const admin=await authenticated(req,res,true); if(!admin) return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT (ARRAY_AGG(n.id::text ORDER BY n.id))[1] AS id,n.title,n.message,n.business_id,b.name AS business_name,MIN(n.created_at) AS created_at,COUNT(*)::int AS recipients,COUNT(n.read_at)::int AS read_count FROM app_notifications n LEFT JOIN businesses b ON b.id=n.business_id WHERE n.type='admin_message' GROUP BY n.title,n.message,n.business_id,b.name,n.created_at ORDER BY n.created_at DESC LIMIT 100`;
        return send(res,200,{notifications:rows});
      }
      if(req.method==='POST'){
        const input=body(req); const title=String(input.title||'').trim().slice(0,100); const message=String(input.message||'').trim().slice(0,2000);
        const businessId=input.businessId==='all'?'':String(input.businessId||'');
        if(!title||!message) return send(res,400,{error:'Completá el título y el mensaje.'});
        let rows;
        if(businessId){
          const target=await sql`SELECT id,name FROM businesses WHERE id=${businessId} AND active=TRUE LIMIT 1`;
          if(!target.length) return send(res,404,{error:'El negocio seleccionado no existe o está inactiva.'});
          rows=await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${businessId},u.id,'admin_message',${title},${message} FROM app_users u WHERE u.business_id=${businessId} AND u.active=TRUE AND u.is_platform_admin=FALSE RETURNING id`;
          if(!rows.length) return send(res,409,{error:'El negocio seleccionado no tiene usuarios activos que puedan recibir el aviso.'});
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${businessId},${admin.id},'notification.sent','notification',${rows[0].id},${JSON.stringify({title,recipients:rows.length,target:target[0].name})}::jsonb)`;
        } else {
          rows=await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT NULL,u.id,'admin_message',${title},${message} FROM app_users u WHERE u.active=TRUE AND u.is_platform_admin=FALSE RETURNING id`;
          if(!rows.length) return send(res,409,{error:'No hay usuarios activos en ningun negocio para recibir el aviso.'});
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(NULL,${admin.id},'notification.sent','notification',${rows[0].id},${JSON.stringify({title,recipients:rows.length,target:'all'})}::jsonb)`;
        }
        return send(res,201,{ok:true,recipients:rows.length});
      }
      if(req.method==='PATCH'||req.method==='DELETE'){
        const input=body(req),id=String(input.id||''); if(!id)return send(res,400,{error:'Falta la notificación.'});
        const found=await sql`SELECT id,business_id,title,message,created_at FROM app_notifications WHERE id=${id} AND type='admin_message' LIMIT 1`;
        if(!found.length)return send(res,404,{error:'No se encontró el comunicado.'});
        const item=found[0];
        if(req.method==='PATCH'){
          const title=String(input.title||'').trim().slice(0,100),message=String(input.message||'').trim().slice(0,2000);
          if(!title||!message)return send(res,400,{error:'El título y el mensaje son obligatorios.'});
          const changed=await sql`UPDATE app_notifications SET title=${title},message=${message} WHERE type='admin_message' AND business_id IS NOT DISTINCT FROM ${item.business_id} AND created_at=${item.created_at} AND title=${item.title} AND message=${item.message} RETURNING id`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${item.business_id},${admin.id},'notification.updated','notification',${id},${JSON.stringify({title,recipients:changed.length})}::jsonb)`;
          return send(res,200,{ok:true,updated:changed.length});
        }
        await sql`INSERT INTO app_trash(entity_type,entity_id,business_id,payload,deleted_by) SELECT 'announcement',${id},business_id,jsonb_build_object('title',title,'message',message,'created_at',created_at),${admin.id} FROM app_notifications WHERE id=${id} AND type='admin_message'`;
        const removed=await sql`DELETE FROM app_notifications AS target USING app_notifications AS seed WHERE seed.id::text=${id} AND target.type='admin_message' AND target.business_id IS NOT DISTINCT FROM seed.business_id AND target.created_at=seed.created_at AND target.title=seed.title AND target.message=seed.message RETURNING target.id`;
        if(!removed.length)return send(res,404,{error:'El comunicado ya no existe o fue eliminado.'});
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details) VALUES(${item.business_id},${admin.id},'notification.deleted','notification',${id},${JSON.stringify({recipients:removed.length})}::jsonb)`;
        return send(res,200,{ok:true,deleted:removed.length});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/notification-inbox'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      if(admin.is_platform_admin!==true)return send(res,403,{error:'Acceso reservado al administrador.'});
      const sql=db();
      if(req.method==='GET'){
        let f;try{f=adminInbox.filters(new URL(req.url,'https://localhost').searchParams);}catch(error){return send(res,400,{error:error.message});}
        return send(res,200,await adminInbox.list(sql,admin.id,f));
      }
      if(req.method==='PATCH'){
        const r=await adminInbox.change(sql,admin.id,body(req));
        if(r.error)return send(res,r.status,{error:r.error});
        return send(res,200,r);
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/notifications') {
      const user=await authenticated(req,res,false); if(!user) return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT n.id,n.type,n.title,n.message,n.read_at,n.created_at,b.name AS business_name FROM app_notifications n LEFT JOIN businesses b ON b.id=n.business_id LEFT JOIN app_notification_preferences p ON p.user_id=n.user_id WHERE n.user_id=${user.id} AND n.archived_at IS NULL AND (${user.is_platform_admin===true} OR n.type<>'system_activity') AND CASE WHEN n.type='system_activity' OR n.type='admin_message' OR n.type='license_expiry' OR n.type='employee_offboarding' THEN COALESCE((p.preferences->>'system')::boolean,TRUE) WHEN n.type='financial' THEN COALESCE((p.preferences->>'financial')::boolean,TRUE) ELSE COALESCE((p.preferences->>'support')::boolean,TRUE) END ORDER BY n.created_at DESC LIMIT 100`;
        return send(res,200,{notifications:rows});
      }
      if(req.method==='PATCH'){
        const id=String(body(req).id||''); if(!id) return send(res,400,{error:'Falta la notificación.'});
        const rows=await sql`UPDATE app_notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=${id} AND user_id=${user.id} RETURNING id,read_at`;
        if(!rows.length) return send(res,404,{error:'No se encontró la notificación.'});
        return send(res,200,{ok:true,notification:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    // Gestión de empleados, bajas formales y revocación de sesiones.
    if (path === '/api/business/users') {
      const user = await authenticated(req,res,false); if (!user) return;
      if (user.is_platform_admin === true || !['admin','supervisor'].includes(user.role) || !user.business_id)
        return send(res,403,{error:'Solo el Dueño o Supervisor del negocio puede administrar sus empleados.'});
      const sql = db();
      const licenseSystem=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem').trim()||'Mattsystem';
      const moduleRows=await sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules,bc.industry_key FROM app_business_config bc
        LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1) lic ON TRUE
        WHERE bc.business_id=${user.business_id} LIMIT 1`;
      const configured=moduleRows[0]?.configured_modules,licensed=moduleRows[0]?.licensed_modules;
      const enabledModules=Array.isArray(configured)?(Array.isArray(licensed)?configured.filter(key=>licensed.includes(key)):configured):null;
      const advancedAccounts=Array.isArray(enabledModules)&&enabledModules.includes('users')&&enabledModules.includes('employees');
      // Basic operational accounts do not unlock payroll or advanced administration.
      const operationalAccounts=user.role==='admin'&&user.license_is_valid===true&&Array.isArray(configured)&&Array.isArray(licensed)&&enabledModules?.includes('delivery')&&['cash','sales','products','inventory'].every(key=>enabledModules.includes(key));
      const operationalPolicy=operationalAccounts&&!advancedAccounts?await sql`SELECT 1 FROM app_module_catalog WHERE module_key='delivery' AND commercial_mode='core' AND active AND implemented LIMIT 1`:[];
      if(!advancedAccounts&&!operationalPolicy.length)return send(res,403,{code:'MODULE_NOT_INCLUDED',error:'La gestión de usuarios no está incluida en la configuración contratada.'});
      const permissionKeys = ['sales.view','sales.create','sales.cancel','sales.price_override','sales.discount','products.view','products.manage','inventory.view','inventory.manage','customers.view','customers.manage','loyalty.operate','suppliers.view','suppliers.manage','purchases.view','purchases.create','cash.view','cash.manage','cash.open','cash.close','recipes.view','recipes.manage','production.view','production.manage','reports.view','reports.export','receivables.view','receivables.manage','branches.view','branches.manage','delivery.view','delivery.manage','delivery.price_override','delivery.discount','delivery.kitchen','delivery.dispatch','delivery.waiter'];
      const operationalPermissions=new Set(['loyalty.operate','sales.view','sales.create','products.view','inventory.view','cash.view','cash.manage','cash.open','cash.close','delivery.view','delivery.manage','delivery.kitchen','delivery.dispatch','delivery.waiter']);
      const grantPermissions=requested=>Object.fromEntries(permissionKeys.map(key=>[key,requested[key]===true&&(advancedAccounts||operationalPermissions.has(key))]));
      const isOwner = user.role === 'admin';
      const getEmployee = async id => {
        const rows=await sql`SELECT id,name,email,role,active,permissions,created_at,password_setup_pending FROM app_users
          WHERE id=${id} AND business_id=${user.business_id} AND role IN ('employee','supervisor') AND is_platform_admin=FALSE LIMIT 1`;
        return rows[0]||null;
      };
      if (req.method === 'GET') {
        const employeeQuery=new URL(req.url,'https://localhost').searchParams;
        if(employeeQuery.get('activity')==='1'){
          if(!isOwner||user.license_is_valid!==true)return send(res,403,{error:'Solo el Dueño con licencia vigente puede consultar esta actividad.'});
          const id=String(employeeQuery.get('id')||'');
          if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))return send(res,400,{error:'Empleado inválido.'});
          if(!await getEmployee(id))return send(res,404,{error:'Empleado no encontrado.'});
          const sales=enabledModules?.includes('sales')===true,orders=enabledModules?.includes('delivery')===true;
          const rows=await sql`WITH operations AS (
            SELECT 'sales' AS kind,s.sale_number AS reference,s.created_at,s.total AS amount,s.payment_method AS method FROM app_sales s
              WHERE ${sales}::boolean AND s.business_id=${user.business_id} AND s.actor_user_id=${id} AND s.status='completed' AND s.order_income_managed IS DISTINCT FROM TRUE AND s.created_at>=now()-interval '30 days'
            UNION ALL SELECT 'voids',COALESCE(a.details->>'saleNumber','Venta'),a.created_at,NULL::numeric,NULL::text FROM app_audit_logs a
              WHERE ${sales}::boolean AND a.business_id=${user.business_id} AND a.actor_user_id=${id} AND a.action='sale.cancelled' AND a.created_at>=now()-interval '30 days'
            UNION ALL SELECT 'orders',COALESCE(o.daily_order_number,o.order_number),o.created_at,NULL::numeric,NULL::text FROM app_delivery_orders o
              WHERE ${orders}::boolean AND o.business_id=${user.business_id} AND o.created_by=${id} AND o.created_at>=now()-interval '30 days'
            UNION ALL SELECT 'collections',COALESCE(e.details->>'saleNumber','Cuenta agrupada'),e.created_at,CASE WHEN e.details->>'total' ~ '^[0-9]+([.][0-9]+)?$' THEN (e.details->>'total')::numeric ELSE NULL END,COALESCE(e.details->>'paymentMethod',e.details->>'method') FROM app_delivery_events e
              WHERE ${sales&&orders}::boolean AND e.business_id=${user.business_id} AND e.actor_user_id=${id} AND e.created_at>=now()-interval '30 days' AND
               ((e.event_type='catalog_sale_created' AND NOT EXISTS(SELECT 1 FROM app_delivery_events r WHERE r.business_id=e.business_id AND r.order_id=e.order_id AND r.event_type='gastro_account_round')) OR (e.event_type='gastro_account_closed' AND e.details->>'status'='paid'))
            UNION ALL SELECT 'reversals','Reversión de pedido o cuenta',e.created_at,NULL::numeric,NULL::text FROM app_delivery_events e
              WHERE ${sales&&orders}::boolean AND e.business_id=${user.business_id} AND e.actor_user_id=${id} AND e.created_at>=now()-interval '30 days' AND
               (e.event_type='gastro_account_reversed' OR (e.event_type='catalog_sale_reversed' AND NOT EXISTS(SELECT 1 FROM app_delivery_events r WHERE r.business_id=e.business_id AND r.order_id=e.order_id AND r.event_type='gastro_account_round')))
          ), ranked AS (SELECT *,count(*) OVER(PARTITION BY kind)::int AS total_count,row_number() OVER(PARTITION BY kind ORDER BY created_at DESC,reference) AS rank FROM operations)
          SELECT kind,reference,created_at,amount,method,total_count FROM ranked WHERE rank<=5 ORDER BY kind,created_at DESC`;
          const categories=[...(sales?['sales','voids']:[]),...(orders?['orders']:[]),...(sales&&orders?['collections','reversals']:[])];
          return send(res,200,{rows,categories,days:30},{'Cache-Control':'private, no-store'});
        }
        const rows = user.role === 'admin'
          ? await sql`SELECT id,name,email,role,active,permissions,created_at,password_setup_pending,
              (SELECT l.expires_at FROM app_user_access_links l WHERE l.user_id=app_users.id
                AND l.used_at IS NULL AND l.revoked_at IS NULL AND l.session_version=app_users.session_version
                ORDER BY l.created_at DESC LIMIT 1) AS access_link_expires_at
              FROM app_users WHERE business_id=${user.business_id} AND is_platform_admin=FALSE AND role IN ('employee','supervisor') ORDER BY CASE role WHEN 'supervisor' THEN 0 ELSE 1 END,created_at DESC`
          : await sql`SELECT id,name,email,role,active,permissions,created_at,password_setup_pending FROM app_users WHERE business_id=${user.business_id} AND is_platform_admin=FALSE AND role='employee' ORDER BY created_at DESC`;
        const events = await sql`SELECT ev.id,ev.employee_user_id,ev.employee_name,ev.employee_email,ev.event_type,CASE WHEN ${user.role}='admin' THEN ev.reason ELSE NULL END AS reason,CASE WHEN ${user.role}='admin' THEN ev.notes ELSE NULL END AS notes,ev.created_at,actor.name AS actor_name
          FROM app_employee_offboarding_events ev LEFT JOIN app_users actor ON actor.id=ev.actor_user_id
          WHERE ev.business_id=${user.business_id} ORDER BY ev.created_at DESC LIMIT 100`;
        const lic = await sql`SELECT plan,user_limit FROM app_licenses WHERE business_id=${user.business_id}
          AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${licenseSystem}))
          AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE) ORDER BY created_at DESC LIMIT 1`;
        const plan=lic[0]?.plan||'basic',limit=lic.length ? (lic[0].user_limit===null?null:Number(lic[0].user_limit)) : (plan==='basic'?1:(plan==='professional'?4:null));
        const count=await sql`SELECT COUNT(*)::int AS total FROM app_users WHERE business_id=${user.business_id} AND role IN ('employee','supervisor') AND active=TRUE`;
        const interfacePolicies=await employeeInterface.policies(sql,user);
        const employees=rows.map(employee=>employee.role==='employee'?{...employee,employeeInterface:interfacePolicies.get(String(employee.id))||employeeInterface.view(null,null,String(user.business_id))}:employee);
        return send(res,200,{employees,events,limits:{plan,employeeLimit:limit,activeEmployees:Number(count[0]?.total||0),remaining:limit===null?null:Math.max(0,limit-Number(count[0]?.total||0))},canOffboard:isOwner});
      }
      if (req.method === 'POST') {
        if (user.role !== 'admin') return send(res,403,{error:'Solo el Dueño puede crear empleados o supervisores.'});
        const input=body(req),name=String(input.name||'').trim().slice(0,70),email=String(input.email||'').trim().toLowerCase(),password=input.password,requestedRole=advancedAccounts&&input.role==='supervisor'?'supervisor':'employee';
        const invitation=input.delivery==='link'||password===undefined;
        if(!name||!validEmail(email)||(!invitation&&!validPassword(password)))return send(res,400,{error:'Completá nombre y correo válido. Si definís una contraseña, debe tener entre 12 y 200 caracteres.'});
        const requested=input.permissions&&typeof input.permissions==='object'&&!Array.isArray(input.permissions)?input.permissions:{};
        const permissions=grantPermissions(requested);
        const id=crypto.randomUUID(),token=invitation?userAccessLinks.createToken():null;
        const hash=await hashPassword(invitation?userAccessLinks.createToken():password);
        const statements=[
          sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-users:' || ${String(user.business_id)}::text,0))`,
          sql`WITH current_license AS MATERIALIZED (
            SELECT plan,user_limit FROM app_licenses WHERE business_id=${user.business_id}
              AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${licenseSystem}))
              AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
            ORDER BY created_at DESC LIMIT 1
          ), active_count AS MATERIALIZED (
            SELECT COUNT(*)::int AS total FROM app_users WHERE business_id=${user.business_id}
              AND role IN ('employee','supervisor') AND active=TRUE
          ), quota AS MATERIALIZED (
            SELECT l.user_limit,c.total,(l.user_limit IS NULL OR c.total<l.user_limit) AS available
            FROM current_license l CROSS JOIN active_count c
          ), created AS (
            INSERT INTO app_users(id,name,email,password_hash,role,active,business_id,is_platform_admin,permissions,password_setup_pending)
            SELECT ${id},${name},${email},${hash},${requestedRole},TRUE,${user.business_id},FALSE,${JSON.stringify(permissions)}::jsonb,${invitation}
            FROM quota WHERE available
            RETURNING id,name,email,role,active,permissions,created_at,password_setup_pending
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT ${user.business_id},${user.id},${requestedRole==='supervisor'?'supervisor.account_created':'employee.account_created'},
              ${requestedRole},id::text,jsonb_build_object('email',email,'permissions',permissions)
            FROM created RETURNING id
          )
          SELECT EXISTS(SELECT 1 FROM current_license) AS license_valid,
            COALESCE((SELECT available FROM quota),FALSE) AS available,
            (SELECT row_to_json(created) FROM created) AS employee`
        ];
        if(invitation)statements.push(sql`SELECT * FROM public.app_manage_user_access_link(${id},${userAccessLinks.hashToken(token)})`);
        const [,rows,accessRows]=await sql.transaction(statements);
        const result=rows[0];
        if(!result?.license_valid)return send(res,403,{code:'LICENSE_INACTIVE',error:'La licencia dejó de estar activa. Actualizá la sesión antes de agregar usuarios.'});
        if(!result.available)return send(res,409,{error:'Alcanzaste el límite de usuarios de tu licencia. Podés ampliar tu plan desde el administrador.'});
        if(!result.employee)return send(res,409,{error:'No se pudo crear la cuenta. Actualizá la lista e intentá nuevamente.'});
        return send(res,201,{employee:result.employee,...(invitation?{accessLink:userAccessLinks.publicLink(token,accessRows?.[0])}: {})});
      }
      if (req.method === 'PATCH') {
        const input=body(req),id=String(input.id||''),action=String(input.action||'');
        if(!id)return send(res,400,{error:'Falta identificar al empleado.'});
        const target=await getEmployee(id);
        if(!target)return send(res,404,{error:'No se encontró el empleado de este negocio.'});
        if(action==='issue_access_link'||action==='revoke_access_links'){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede generar o revocar enlaces de acceso.'});
          if(!target.active)return send(res,409,{error:'Reactivá la cuenta antes de gestionar su acceso.'});
          const token=action==='issue_access_link'?userAccessLinks.createToken():null;
          const rows=await sql`SELECT * FROM public.app_manage_user_access_link(${id},${token?userAccessLinks.hashToken(token):null}::text)`;
          if(!rows.length)return send(res,404,{error:'No se encontró una cuenta habilitada de este negocio.'});
          return send(res,200,{ok:true,...(token?{accessLink:userAccessLinks.publicLink(token,rows[0])}:{revoked:Number(rows[0].revoked_count||0)})});
        }
        if(action==='request_termination'){
          if(target.role!=='employee')return send(res,403,{error:'El Supervisor solo puede solicitar la baja de empleados.'});
          if(user.role!=='supervisor')return send(res,403,{error:'Esta solicitud está reservada al Supervisor.'});
          if(!target.active)return send(res,409,{error:'El empleado ya está dado de baja.'});
          const latest=await sql`SELECT event_type FROM app_employee_offboarding_events
            WHERE business_id=${user.business_id} AND employee_user_id=${id}
            ORDER BY created_at DESC LIMIT 1`;
          if(latest[0]?.event_type==='termination_requested')return send(res,409,{error:'Ya existe una solicitud de baja pendiente para este empleado.'});
          const reason=String(input.reason||'').trim().slice(0,500);
          const notes=String(input.notes||'').trim().slice(0,1000);
          const event=await sql`WITH saved AS (
            INSERT INTO app_employee_offboarding_events(business_id,employee_user_id,employee_name,employee_email,event_type,reason,notes,actor_user_id)
            VALUES(${user.business_id},${id},${target.name},${target.email},'termination_requested',${reason||null},${notes||null},${user.id})
            RETURNING id,event_type,reason,notes,created_at
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT ${user.business_id},${user.id},'employee.termination_requested','employee',${id},jsonb_build_object('reason',${reason}::text) FROM saved
            RETURNING id
          ) SELECT saved.* FROM saved`;
          await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
            SELECT ${user.business_id},owner.id,'employee_offboarding','Solicitud de baja de empleado',
              ${user.name+' solicitó la baja de '+target.name+'. Revisá Empleados para confirmar o rechazar la solicitud.'}
            FROM app_users owner
            WHERE owner.business_id=${user.business_id} AND owner.role='admin'
              AND owner.is_platform_admin=FALSE AND owner.active=TRUE`;
          return send(res,201,{ok:true,event:event[0],message:'Solicitud registrada. El Dueño recibió una notificación para revisarla.'});
        }
        if(action==='reject_request'){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede rechazar una solicitud de baja.'});
          const latest=await sql`SELECT event_type,actor_user_id FROM app_employee_offboarding_events
            WHERE business_id=${user.business_id} AND employee_user_id=${id}
            ORDER BY created_at DESC LIMIT 1`;
          if(latest[0]?.event_type!=='termination_requested')return send(res,409,{error:'No hay una solicitud pendiente para este empleado.'});
          const reason=String(input.reason||'').trim().slice(0,500);
          const event=await sql`WITH saved AS (
            INSERT INTO app_employee_offboarding_events(business_id,employee_user_id,employee_name,employee_email,event_type,reason,actor_user_id)
            VALUES(${user.business_id},${id},${target.name},${target.email},'termination_rejected',${reason||null},${user.id})
            RETURNING id,event_type,reason,created_at
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT ${user.business_id},${user.id},'employee.termination_rejected','employee',${id},jsonb_build_object('reason',${reason}::text) FROM saved
            RETURNING id
          ) SELECT saved.* FROM saved`;
          if(latest[0].actor_user_id){
            await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message)
              SELECT ${user.business_id},u.id,'employee_offboarding','Solicitud de baja rechazada',
                ${'El Dueño rechazó la solicitud de baja de '+target.name+'.'+(reason?' Motivo: '+reason:'')}
              FROM app_users u WHERE u.id=${latest[0].actor_user_id}
                AND u.business_id=${user.business_id} AND u.active=TRUE`;
          }
          return send(res,200,{ok:true,event:event[0],message:'Solicitud rechazada. Se notificó al Supervisor.'});
        }
        if(action==='terminate'){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede confirmar la baja de un empleado.'});
          if(!target.active)return send(res,409,{error:'El empleado ya está dado de baja.'});
          const reason=String(input.reason||'').trim().slice(0,500);
          const notes=String(input.notes||'').trim().slice(0,1000);
          const changed=await sql`WITH changed AS (
            UPDATE app_users SET active=FALSE,session_version=session_version+1
            WHERE id=${id} AND business_id=${user.business_id} AND active=TRUE
            RETURNING id,name,email,role,active,permissions,created_at
          ), event AS (
            INSERT INTO app_employee_offboarding_events(business_id,employee_user_id,employee_name,employee_email,event_type,reason,notes,actor_user_id)
            SELECT ${user.business_id},id,name,email,'terminated',${reason||null},${notes||null},${user.id} FROM changed
            RETURNING id,event_type,reason,notes,created_at
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT ${user.business_id},${user.id},'employee.terminated','employee',changed.id,jsonb_build_object('reason',${reason}::text,'sessionsRevoked',true)
            FROM changed RETURNING id
          )
          SELECT changed.*,event.id AS event_id,event.event_type,event.reason,event.notes,event.created_at AS event_created_at
          FROM changed CROSS JOIN event`;
          if(!changed.length)return send(res,409,{error:'La cuenta ya no está activa. Actualizá la lista.'});
          return send(res,200,{ok:true,employee:changed[0],event:{id:changed[0].event_id,event_type:changed[0].event_type,reason:changed[0].reason,notes:changed[0].notes,created_at:changed[0].event_created_at},sessionsRevoked:true});
        }
        if(action==='reactivate'){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede reactivar a un empleado.'});
          if(target.active)return send(res,409,{error:'La cuenta ya está activa.'});
          const notes=String(input.notes||'').trim().slice(0,1000);
          const [,rows]=await sql.transaction([
            sql`SELECT pg_advisory_xact_lock(hashtextextended('mattsystem-users:' || ${String(user.business_id)}::text,0))`,
            sql`WITH current_license AS MATERIALIZED (
              SELECT plan,user_limit FROM app_licenses WHERE business_id=${user.business_id}
                AND LOWER(BTRIM(system_name))=LOWER(BTRIM(${licenseSystem}))
                AND status='active' AND (expires_at IS NULL OR expires_at>=CURRENT_DATE)
              ORDER BY created_at DESC LIMIT 1
            ), active_count AS MATERIALIZED (
              SELECT COUNT(*)::int AS total FROM app_users WHERE business_id=${user.business_id}
                AND role IN ('employee','supervisor') AND active=TRUE
            ), quota AS MATERIALIZED (
              SELECT l.user_limit,c.total,(l.user_limit IS NULL OR c.total<l.user_limit) AS available
              FROM current_license l CROSS JOIN active_count c
            ), changed AS (
            UPDATE app_users SET active=TRUE,session_version=session_version+1
            WHERE id=${id} AND business_id=${user.business_id} AND active=FALSE
              AND role IN ('employee','supervisor') AND is_platform_admin=FALSE
              AND EXISTS(SELECT 1 FROM quota WHERE available)
            RETURNING id,name,email,role,active,permissions,created_at
          ), event AS (
            INSERT INTO app_employee_offboarding_events(business_id,employee_user_id,employee_name,employee_email,event_type,notes,actor_user_id)
            SELECT ${user.business_id},id,name,email,'reactivated',${notes||null},${user.id} FROM changed
            RETURNING id,event_type,reason,notes,created_at
          ), audit AS (
            INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            SELECT ${user.business_id},${user.id},'employee.reactivated','employee',changed.id,jsonb_build_object('sessionsRevoked',true)
            FROM changed RETURNING id
          )
          SELECT EXISTS(SELECT 1 FROM current_license) AS license_valid,
            COALESCE((SELECT available FROM quota),FALSE) AS available,
            (SELECT to_jsonb(changed)||jsonb_build_object('event_id',event.id,'event_type',event.event_type,
              'reason',event.reason,'notes',event.notes,'event_created_at',event.created_at)
             FROM changed CROSS JOIN event) AS employee`
          ]);
          const result=rows[0];
          if(!result?.license_valid)return send(res,403,{code:'LICENSE_INACTIVE',error:'La licencia dejó de estar activa. Actualizá la sesión antes de reactivar usuarios.'});
          if(!result.available)return send(res,409,{error:'No se puede reactivar: el negocio alcanzó el límite de usuarios de su licencia.'});
          const changed=result.employee;
          if(!changed)return send(res,409,{error:'La cuenta cambió mientras se procesaba. Actualizá la lista.'});
          return send(res,200,{ok:true,employee:changed,event:{id:changed.event_id,event_type:changed.event_type,reason:changed.reason,notes:changed.notes,created_at:changed.event_created_at},sessionsRevoked:true});
        }
        if(typeof input.active==='boolean'){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede dar de baja o reactivar empleados.'});
          return send(res,400,{error:'Usá la acción formal de baja o reactivación.'});
        }
        if(input.permissions&&typeof input.permissions==='object'&&!Array.isArray(input.permissions)){
          if(!isOwner)return send(res,403,{error:'Solo el Dueño puede modificar permisos de usuarios.'});
          const permissions=grantPermissions(input.permissions);
          const rows=await sql`UPDATE app_users SET permissions=${JSON.stringify(permissions)}::jsonb,session_version=session_version+1 WHERE id=${id} AND business_id=${user.business_id} RETURNING id,name,email,role,active,permissions,created_at`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            VALUES(${user.business_id},${user.id},${target.role+'.permissions_updated'},${target.role},${id},jsonb_build_object('sessionsRevoked',true))`;
          return send(res,200,{employee:rows[0]});
        }
        return send(res,400,{error:'No se recibieron permisos o una acción válida.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/users') {
      const admin = await authenticated(req,res,true); if (!admin) return;
      const sql = db();
      if (req.method === 'GET') {
        const rows = await sql`SELECT u.id,u.name,u.email,u.role,u.active,u.business_id,u.is_platform_admin,u.created_at,u.password_setup_pending,b.name AS business_name,
          (SELECT l.expires_at FROM app_user_access_links l WHERE l.user_id=u.id AND l.used_at IS NULL AND l.revoked_at IS NULL
            AND l.session_version=u.session_version ORDER BY l.created_at DESC LIMIT 1) AS access_link_expires_at
          FROM app_users u LEFT JOIN businesses b ON b.id=u.business_id WHERE NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='user' AND t.entity_id=u.id::text AND t.restored_at IS NULL) AND (u.business_id IS NULL OR NOT EXISTS (SELECT 1 FROM app_trash bt WHERE bt.entity_type='business' AND bt.entity_id=u.business_id::text AND bt.restored_at IS NULL)) ORDER BY u.is_platform_admin DESC,u.created_at ASC`;
        return send(res,200,{users:rows.map(publicUser)});
      }
      if (req.method === 'POST') {
        const input=body(req); const name=String(input.name||'').trim().slice(0,70); const email=String(input.email||'').trim().toLowerCase(); const password=input.password; const role=['admin','supervisor','employee'].includes(input.role)?input.role:'employee'; let businessId=String(input.businessId||'');
        const invitation=input.delivery==='link'||password===undefined;
        if (!name || !validEmail(email) || (!invitation&&!validPassword(password))) return send(res,400,{error:'Completá nombre y correo válido. Si definís una contraseña, debe tener entre 12 y 200 caracteres.'});
        if(!businessId) return send(res,400,{error:'Seleccioná el negocio a la que pertenecerá el usuario.'});
        const business=await sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE LIMIT 1`; if(!business.length) return send(res,400,{error:'El negocio seleccionado no existe o está inactiva.'});
        const id=crypto.randomUUID(),token=invitation?userAccessLinks.createToken():null;
        const hash=await hashPassword(invitation?userAccessLinks.createToken():password);
        const statements=[sql`INSERT INTO app_users(id,name,email,password_hash,role,active,business_id,is_platform_admin,password_setup_pending)
          VALUES(${id},${name},${email},${hash},${role},TRUE,${businessId},FALSE,${invitation})
          RETURNING id,name,email,role,active,business_id,is_platform_admin,created_at,password_setup_pending`];
        if(invitation)statements.push(sql`SELECT * FROM public.app_manage_user_access_link(${id},${userAccessLinks.hashToken(token)})`);
        const [rows,accessRows]=await sql.transaction(statements);
        await notifyAdminEmail('user_created',rows[0].id);
        return send(res,201,{user:publicUser(rows[0]),...(invitation?{accessLink:userAccessLinks.publicLink(token,accessRows?.[0])}: {})});
      }
      if (req.method === 'PATCH') {
        const input=body(req); const id=String(input.id||'');
        if(input.action==='issue_access_link'||input.action==='revoke_access_links'){
          if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id))return send(res,400,{error:'Seleccioná una cuenta de negocio válida.'});
          const token=input.action==='issue_access_link'?userAccessLinks.createToken():null;
          const rows=await sql`SELECT * FROM public.app_manage_user_access_link(${id},${token?userAccessLinks.hashToken(token):null}::text)`;
          if(!rows.length)return send(res,404,{error:'Solo se puede gestionar el acceso de una cuenta activa de un negocio habilitado.'});
          await notifyAdminEmail(token?'user_access_issued':'user_access_revoked');
          return send(res,200,{ok:true,...(token?{accessLink:userAccessLinks.publicLink(token,rows[0])}:{revoked:Number(rows[0].revoked_count||0)})});
        }
        if (!id || typeof input.active!=='boolean') return send(res,400,{error:'Datos de usuario incompletos.'});
        const rows=await sql`UPDATE app_users SET active=${input.active},session_version=session_version+1 WHERE id=${id} AND is_platform_admin=FALSE RETURNING id,name,email,role,active,business_id,is_platform_admin,created_at`;
        if (!rows[0]) return send(res,404,{error:'No se encontró ese usuario o no se puede modificar.'});
        await notifyAdminEmail(input.active?'user_reactivated':'user_suspended');
        return send(res,200,{user:publicUser(rows[0])});
      }
      if (req.method === 'DELETE') {
        const id=String(body(req).id||''); if(!id||id===admin.id)return send(res,400,{error:'No se puede eliminar la cuenta administradora.'});
        const target=await sql`SELECT u.*,to_jsonb(u)-'password_hash' AS safe_payload FROM app_users u WHERE u.id=${id} AND u.is_platform_admin=FALSE LIMIT 1`;
        if(!target.length)return send(res,404,{error:'No se encontró ese usuario.'});
        const alreadyArchived=await sql`SELECT id FROM app_trash WHERE entity_type='user' AND entity_id=${id} AND restored_at IS NULL LIMIT 1`;
        if(alreadyArchived.length)return send(res,409,{error:'Este usuario ya está en la papelera.'});
        await sql`INSERT INTO app_trash(entity_type,entity_id,business_id,payload,deleted_by) VALUES('user',${id},${target[0].business_id},${JSON.stringify(target[0].safe_payload)}::jsonb,${admin.id})`;
        await sql`UPDATE app_users SET active=FALSE,session_version=session_version+1 WHERE id=${id} AND is_platform_admin=FALSE`;
        await notifyAdminEmail('user_archived');
        return send(res,200,{ok:true,trashed:true,message:'Usuario movido a la papelera. Sus sesiones fueron revocadas y puede restaurarse.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/reset-system') {
      const admin = await authenticated(req,res,true); if (!admin) return;
      if (req.method !== 'POST') return send(res,405,{error:'Método no permitido.'});
      const input = body(req);
      if (input.confirmation !== 'REINICIAR') return send(res,400,{error:'Confirmación inválida. No se eliminó ningún dato.'});
      const password = typeof input.password === 'string' ? input.password : '';
      if (!password || password.length > 200) return send(res,400,{error:'Ingresá la contraseña actual del administrador.'});
      const sql = db();
      const adminCredentials = await sql`SELECT password_hash FROM app_users WHERE id=${admin.id} AND is_platform_admin=TRUE AND active=TRUE LIMIT 1`;
      if (!adminCredentials.length || !(await verifyPassword(password, adminCredentials[0].password_hash))) {
        return send(res,403,{error:'La contraseña del administrador es incorrecta. No se eliminó ningún dato.'});
      }
      // Se eliminan primero las tablas dependientes para respetar las claves foráneas.
      // La cuenta del administrador principal es la única fila de app_users que se conserva.
      const deletions = [
        // Las entregas dependen de pedidos, sucursales y productos; limpiar de hijo a padre.
        ['app_delivery_order_items', sql`DELETE FROM app_delivery_order_items`],
        ['app_delivery_events', sql`DELETE FROM app_delivery_events`],
        ['app_delivery_orders', sql`DELETE FROM app_delivery_orders`],
        ['admin_password_resets', sql`DELETE FROM admin_password_resets`],
        ['app_admin_setup_tokens', sql`DELETE FROM app_admin_setup_tokens`],
        ['app_audit_logs', sql`DELETE FROM app_audit_logs`],
        ['app_backup_log', sql`DELETE FROM app_backup_log`],
        ['app_cash_movements', sql`DELETE FROM app_cash_movements`],
        ['app_cash_sessions', sql`DELETE FROM app_cash_sessions`],
        ['app_sale_items', sql`DELETE FROM app_sale_items`],
        ['app_sales', sql`DELETE FROM app_sales`],
        ['app_purchase_items', sql`DELETE FROM app_purchase_items`],
        ['app_purchases', sql`DELETE FROM app_purchases`],
        ['app_recipe_ingredients', sql`DELETE FROM app_recipe_ingredients`],
        ['app_production_batches', sql`DELETE FROM app_production_batches`],
        ['app_inventory_movements', sql`DELETE FROM app_inventory_movements`],
        ['app_recipes', sql`DELETE FROM app_recipes`],
        ['app_branch_inventory', sql`DELETE FROM app_branch_inventory`],
        ['app_products', sql`DELETE FROM app_products`],
        ['app_suppliers', sql`DELETE FROM app_suppliers`],
        ['app_financial_entries', sql`DELETE FROM app_financial_entries`],
        // Complementos y cuentas por cobrar tienen FKs RESTRICT hacia negocios/deudas.
        ['app_receivable_audit', sql`DELETE FROM app_receivable_audit`],
        ['app_receivable_payments', sql`DELETE FROM app_receivable_payments`],
        ['app_receivable_debts', sql`DELETE FROM app_receivable_debts`],
        ['app_customers', sql`DELETE FROM app_customers`],
        ['app_business_addons', sql`DELETE FROM app_business_addons`],
        ['app_business_config', sql`DELETE FROM app_business_config`],
        ['app_license_payments', sql`DELETE FROM app_license_payments`],
        ['app_trial_claims', sql`DELETE FROM app_trial_claims`],
        ['app_licenses', sql`DELETE FROM app_licenses`],
        ['app_notification_preferences', sql`DELETE FROM app_notification_preferences`],
        ['app_notifications', sql`DELETE FROM app_notifications`],
        ['app_platform_settings', sql`DELETE FROM app_platform_settings`],
        ['app_license_settings', sql`DELETE FROM app_license_settings`],
        ['app_login_attempts', sql`DELETE FROM app_login_attempts`],
        ['app_support_replies', sql`DELETE FROM app_support_replies`],
        ['app_support_tickets', sql`DELETE FROM app_support_tickets`],
        ['app_module_requests', sql`DELETE FROM app_module_requests`],
        ['app_trash', sql`DELETE FROM app_trash`],
        ['app_state', sql`DELETE FROM app_state`],
        ['app_user_branch_access', sql`DELETE FROM app_user_branch_access`],
        ['app_branches', sql`DELETE FROM app_branches`]
      ];
      // Algunas instalaciones pueden tener migraciones opcionales distintas.
      // Solo se ejecutan DELETE sobre tablas realmente presentes en esta base.
      const tableNames = deletions.map(([name]) => name).concat(['app_users','businesses']);
      const existingRows = await sql`SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' AND table_name = ANY(${tableNames})`;
      const existingTables = new Set(existingRows.map(row => row.table_name));
      if (!existingTables.has('app_users') || !existingTables.has('businesses')) {
        return send(res,500,{error:'La base de datos no tiene las tablas esenciales para el reinicio. No se modificó ningún dato.'});
      }
      const statements = deletions.filter(([name]) => existingTables.has(name)).map(([,statement]) => statement);
      statements.push(sql`DELETE FROM app_users WHERE id <> ${admin.id}`);
      statements.push(sql`DELETE FROM businesses`);
      try {
        await sql.transaction(statements);
        return send(res,200,{ok:true,message:'Sistema restablecido. Se conservó la cuenta del administrador principal.'});
      } catch (error) {
        console.error('Error en el reinicio total del sistema:', error);
        return send(res,500,{error:'No se pudo completar el reinicio. La operación fue revertida y no se aplicaron cambios parciales.', code:error?.code||'RESET_FAILED'});
      }
    }

    if (path === '/api/admin/reset-data') {
      const admin = await authenticated(req,res,true); if (!admin) return;
      if (req.method !== 'POST') return send(res,405,{error:'Método no permitido.'});
      const sql=db();
      let businessId=String(req.headers['x-business-id']||'');
      if(!/^[0-9a-f-]{36}$/i.test(businessId)) return send(res,400,{error:'Seleccioná explícitamente un negocio válido antes de limpiar sus datos.'});
      const allowed=await sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL) LIMIT 1`;
      if(!allowed.length) return send(res,404,{error:'El negocio seleccionado no existe, está inactivo o se encuentra en la papelera.'});
      const rows=await sql`SELECT data FROM app_state WHERE business_id=${businessId} LIMIT 1`;
      const current=rows[0]?.data&&typeof rows[0].data==='object'&&!Array.isArray(rows[0].data)?rows[0].data:{};
      const data={...current,movements:[],invoices:[],employees:[],employeePayments:[]}; delete data.users;
      const serialized=JSON.stringify(data);
      const saved=await sql`INSERT INTO app_state(data,updated_by,business_id,updated_at) VALUES(${serialized}::jsonb,${admin.id},${businessId},NOW()) ON CONFLICT(business_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING updated_at::text AS updated_at`;
      return send(res,200,{ok:true,data,updatedAt:saved[0]?.updated_at||null});
    }


    // Scheduled satisfaction campaigns: only the platform administrator creates/cancels campaigns.
    if(path==='/api/admin/satisfaction'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db(),surveys=require('../lib/satisfaction-surveys');
      if(req.method==='GET'){
        const businesses=await sql`SELECT b.id,b.name FROM businesses b JOIN app_business_addons a ON a.business_id=b.id AND a.module_key='satisfaction_surveys' JOIN app_module_catalog m ON m.module_key=a.module_key WHERE b.active=TRUE AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon' ORDER BY b.name`;
        const campaigns=await sql`SELECT c.id,c.business_id,c.title,c.question,c.starts_at,c.ends_at,c.cancelled,b.name AS business_name,COUNT(r.user_id)::int AS responses,ROUND(AVG(r.rating),2) AS average_rating FROM app_satisfaction_campaigns c JOIN businesses b ON b.id=c.business_id LEFT JOIN app_satisfaction_responses r ON r.campaign_id=c.id AND r.business_id=c.business_id GROUP BY c.id,b.name ORDER BY c.created_at DESC LIMIT 100`;
        const url=new URL(req.url,'https://'+(req.headers.host||'localhost')),campaignId=url.searchParams.get('campaignId');
        let responses=[];
        if(campaignId){if(!surveys.uuid(campaignId))return send(res,400,{error:'Encuesta inválida.'});
          responses=await sql`SELECT rating,comment,answered_at FROM app_satisfaction_responses WHERE campaign_id=${campaignId} ORDER BY answered_at DESC LIMIT 100`;}
        return send(res,200,{businesses,campaigns,responses});
      }
      if(req.method==='POST'){
        const input=surveys.campaignInput(body(req));if(!input)return send(res,400,{error:'Revisá el negocio, el contenido y el intervalo de la encuesta (máximo 90 días).'});
        const rows=await sql`INSERT INTO app_satisfaction_campaigns(business_id,request_id,title,question,starts_at,ends_at,created_by)
          SELECT b.id,${input.requestId},${input.title},${input.question},${input.startsAt}::timestamptz,${input.endsAt}::timestamptz,${admin.id}
          FROM businesses b JOIN app_business_addons a ON a.business_id=b.id AND a.module_key='satisfaction_surveys'
          JOIN app_module_catalog m ON m.module_key=a.module_key
          WHERE b.id=${input.businessId} AND b.active AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'
          ON CONFLICT(business_id,request_id) DO NOTHING RETURNING id`;
        if(!rows.length){const prior=await sql`SELECT id FROM app_satisfaction_campaigns WHERE business_id=${input.businessId} AND request_id=${input.requestId} AND title=${input.title} AND question=${input.question} AND starts_at=${input.startsAt}::timestamptz AND ends_at=${input.endsAt}::timestamptz LIMIT 1`;if(prior.length)return send(res,200,{ok:true,id:prior[0].id,alreadyCreated:true});return send(res,409,{error:'El complemento no está activado o la solicitud ya tiene otra encuesta. Actualizá antes de reintentar.'});}
        return send(res,201,{ok:true,id:rows[0].id});
      }
      if(req.method==='PUT'){
        const input=body(req);if(input.action!=='cancel'||!surveys.uuid(input.campaignId))return send(res,400,{error:'Encuesta inválida.'});
        const rows=await sql`UPDATE app_satisfaction_campaigns SET cancelled=TRUE WHERE id=${input.campaignId} AND cancelled=FALSE RETURNING id`;
        if(!rows.length)return send(res,404,{error:'La encuesta no está disponible.'});
        return send(res,200,{ok:true});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/business/satisfaction'){
      const user=await authenticated(req,res,false);if(!user)return;
      const sql=db(),surveys=require('../lib/satisfaction-surveys'),businessId=user.business_id;
      if(user.is_platform_admin===true||!surveys.uuid(businessId))return send(res,403,{error:'Disponible solo para cuentas de negocio.'});
      if(req.method==='GET'){
        const rows=await sql`SELECT c.id,c.title,c.question,c.ends_at FROM app_satisfaction_campaigns c
          JOIN app_business_addons a ON a.business_id=c.business_id AND a.module_key='satisfaction_surveys'
          JOIN app_module_catalog m ON m.module_key=a.module_key
          WHERE c.business_id=${businessId} AND NOT c.cancelled AND c.starts_at<=NOW() AND c.ends_at>NOW()
          AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'
          AND NOT EXISTS(SELECT 1 FROM app_satisfaction_responses r WHERE r.campaign_id=c.id AND r.user_id=${user.id} AND r.business_id=${businessId})
          ORDER BY c.starts_at,c.created_at LIMIT 1`;
        return send(res,200,{campaign:rows[0]||null});
      }
      if(req.method==='POST'){
        const input=surveys.responseInput(body(req));if(!input)return send(res,400,{error:'Elegí una valoración de 1 a 5 y un comentario de hasta 500 caracteres.'});
        const rows=await sql`INSERT INTO app_satisfaction_responses(campaign_id,business_id,user_id,rating,comment)
          SELECT c.id,c.business_id,${user.id},${input.rating},${input.comment}
          FROM app_satisfaction_campaigns c JOIN app_business_addons a ON a.business_id=c.business_id AND a.module_key='satisfaction_surveys'
          JOIN app_module_catalog m ON m.module_key=a.module_key
          WHERE c.id=${input.campaignId} AND c.business_id=${businessId} AND NOT c.cancelled AND c.starts_at<=NOW() AND c.ends_at>NOW()
          AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'
          ON CONFLICT(campaign_id,user_id) DO NOTHING RETURNING campaign_id`;
        if(rows.length)return send(res,201,{ok:true});
        const existing=await sql`SELECT 1 FROM app_satisfaction_responses WHERE campaign_id=${input.campaignId} AND user_id=${user.id} AND business_id=${businessId} LIMIT 1`;
        return existing.length?send(res,200,{ok:true,alreadyAnswered:true}):send(res,409,{error:'La encuesta ya no está disponible.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }


    if(path==='/api/business/automation'){
      const user=await authenticated(req,res,false);if(!user)return;
      const automation=require('../lib/business-automation');
      if(!automation.owner(user))return send(res,403,{error:'Solo el dueño del negocio puede configurar las automatizaciones.'});
      if(!['GET','PUT'].includes(req.method))return send(res,405,{error:'Método no permitido.'});
      const sql=db(),businessId=user.business_id,available=automation.available(user);
      if(req.method==='GET'){
        const rows=await sql`SELECT rules,days_before,appointment_days,expense_limit FROM app_business_automation_settings WHERE business_id=${businessId}`;
        return send(res,200,{available,settings:automation.fromRow(rows[0],available)},{'Cache-Control':'private, no-store'});
      }
      const input=automation.parse(body(req),available);
      if(!input)return send(res,400,{error:'Configuración inválida. Revisá los módulos disponibles y los límites.'});
      const rows=await sql`INSERT INTO app_business_automation_settings(business_id,rules,days_before,appointment_days,expense_limit,updated_by)
        VALUES(${businessId},${JSON.stringify(input.rules)}::jsonb,${input.daysBefore},COALESCE(${input.appointmentDays??null}::smallint,1),${input.expenseLimit},${user.id})
        ON CONFLICT(business_id) DO UPDATE SET rules=app_business_automation_settings.rules||EXCLUDED.rules,days_before=EXCLUDED.days_before,appointment_days=COALESCE(${input.appointmentDays??null}::smallint,app_business_automation_settings.appointment_days),expense_limit=EXCLUDED.expense_limit,updated_by=EXCLUDED.updated_by,updated_at=NOW()
        RETURNING rules,days_before,appointment_days,expense_limit`;
      return send(res,200,{available,settings:automation.fromRow(rows[0],available)},{'Cache-Control':'private, no-store'});
    }

    // Lightweight owner-only navigation entitlement; actual reads/writes still enforce their own permissions.
    if(path==='/api/loyalty/card'){
      const loyalty=require('../lib/loyalty-cards');
      const result=await loyalty.publicCard({sql:db(),method:requestMethod,input:requestMethod==='POST'?body(req):null,systemName:String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')});
      return send(res,result.status,result.data,{'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
    }

    if(path==='/api/business/loyalty'){
      const user=await authenticated(req,res,false);if(!user)return;
      const loyalty=require('../lib/loyalty-cards');
      const result=await loyalty.handle({sql:db(),user,method:req.method,url:new URL(req.url,'https://'+(req.headers.host||'localhost')),input:req.method==='GET'?null:body(req)});
      return send(res,result.status,result.data,{'Cache-Control':'private, no-store'});
    }

    if(path==='/api/business/pos-devices'){
      const user=await authenticated(req,res,false);if(!user)return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      if(user.is_platform_admin===true||user.role!=='admin'||!user.business_id)return send(res,403,{error:'Disponible solo para el dueño del negocio.'});
      const businessId=user.business_id,hasModule=key=>Array.isArray(user.license_modules)&&user.license_modules.includes(key)&&Array.isArray(user.business_modules)&&user.business_modules.includes(key);
      const sql=db(),rows=await sql`SELECT a.module_key FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key
        WHERE a.business_id=${businessId} AND a.module_key IN ('product_scanner','thermal_printing') AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon'`;
      const active=new Set(rows.map(row=>row.module_key));
      return send(res,200,{scanner:(hasModule('sales')||hasModule('delivery')||hasModule('products'))&&active.has('product_scanner'),sale:hasModule('sales')&&active.has('thermal_printing'),order:hasModule('delivery')&&active.has('thermal_printing')},{'Cache-Control':'private, no-store'});
    }

    if(path==='/api/business/thermal-print'){
      const user=await authenticated(req,res,false);if(!user)return;
      const sql=db(),thermal=require('../lib/thermal-print'),businessId=user.business_id;
      if(user.is_platform_admin===true||!businessId)return send(res,403,{error:'Disponible solo para cuentas de negocio.'});
      if(!['GET','PUT'].includes(req.method))return send(res,405,{error:'Método no permitido.'});
      const owner=user.role==='admin',permissions=user.permissions||{},can=key=>owner||permissions[key]===true;
      const url=new URL(req.url,'https://'+(req.headers.host||'localhost'));
      const input=req.method==='PUT'?thermal.validate(body(req)):null;
      const kind=req.method==='PUT'?input?.documentKind:url.searchParams.get('kind');
      if(!['sale','order'].includes(kind))return send(res,400,{error:'Configuración de impresión inválida.'});
      if(req.method==='PUT'&&!owner)return send(res,403,{error:'Solo el dueño puede modificar las plantillas.'});
      const requiredModule=kind==='sale'?'sales':'delivery';
      if(!Array.isArray(user.license_modules)||!user.license_modules.includes(requiredModule)||!Array.isArray(user.business_modules)||!user.business_modules.includes(requiredModule))return send(res,403,{error:'El módulo operativo no está incluido en la licencia.'});
      if(kind==='sale'&&!can('sales.view')&&!can('sales.create')||kind==='order'&&!can('delivery.view')&&!can('delivery.manage'))return send(res,403,{error:'No tenés permiso para acceder a la impresión de este módulo.'});
      // The paid white-label entitlement is never taken from request, template or backup data.
      const entitled=await sql`SELECT a.module_key FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key
        WHERE a.business_id=${businessId} AND a.module_key IN ('thermal_printing','ticket_white_label') AND a.contracted AND a.enabled AND a.status='active'
        AND m.active AND m.implemented AND m.commercial_mode='addon'
        AND (a.module_key<>'ticket_white_label' OR m.monthly_price>0 OR m.setup_price>0)`;
      const activeAddons=new Set(entitled.map(row=>row.module_key));
      const whiteLabel=user.license_is_trial!==true&&activeAddons.has('ticket_white_label');
      if(!activeAddons.has('thermal_printing'))return req.method==='GET'?send(res,200,{enabled:false,whiteLabel},{'Cache-Control':'private, no-store'}):send(res,403,{error:'El complemento de impresión térmica no está activo.'});
      if(req.method==='GET'){
        const rows=await sql`SELECT width_mm,margin_mm,template,destination,branding FROM app_thermal_print_settings WHERE business_id=${businessId} AND document_kind=${kind} LIMIT 1`;
        const identity=owner?await sql`SELECT b.name,b.ruc,b.phone,b.address,b.email,CASE WHEN length(st.data#>>'{business,logo}')<=131100 THEN st.data#>>'{business,logo}' ELSE NULL END AS logo FROM businesses b LEFT JOIN app_state st ON st.business_id=b.id WHERE b.id=${businessId} LIMIT 1`:[];
        return send(res,200,{enabled:true,settings:thermal.fromRow(rows[0],kind),canManage:owner,whiteLabel,...(owner?{identityDefaults:thermal.identityDefaults(identity[0])}:{})},{'Cache-Control':'private, no-store'});
      }
      const saved=await sql`INSERT INTO app_thermal_print_settings(business_id,document_kind,width_mm,margin_mm,template,destination,branding,updated_by)
        SELECT ${businessId},${kind},${input.widthMm},${input.marginMm},${input.template},${input.destination},COALESCE(${input.branding===undefined?null:JSON.stringify(input.branding)}::jsonb,'{}'::jsonb),${user.id}
        WHERE EXISTS(SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${businessId} AND a.module_key='thermal_printing' AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon')
        ON CONFLICT(business_id,document_kind) DO UPDATE SET width_mm=EXCLUDED.width_mm,margin_mm=EXCLUDED.margin_mm,template=EXCLUDED.template,destination=EXCLUDED.destination,branding=COALESCE(${input.branding===undefined?null:JSON.stringify(input.branding)}::jsonb,app_thermal_print_settings.branding),updated_by=EXCLUDED.updated_by,updated_at=NOW()
        RETURNING width_mm,margin_mm,template,destination,branding`;
      if(!saved.length)return send(res,403,{error:'El complemento de impresión térmica ya no está activo.'});
      return send(res,200,{enabled:true,settings:thermal.fromRow(saved[0],kind),canManage:true,whiteLabel},{'Cache-Control':'private, no-store'});
    }

    if (path === '/api/business/erp') {
      const user = await authenticated(req,res,false); if (!user) return;
      const sql = db();
      const businessId = user.is_platform_admin === true ? String(req.headers['x-business-id'] || '') : String(user.business_id || '');
      if (!/^[0-9a-f-]{36}$/i.test(businessId)) return send(res,400,{error:'Seleccioná un negocio válido.'});
      const businessQuery = sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL) LIMIT 1`;
      const permissions = user.permissions && typeof user.permissions === 'object' && !Array.isArray(user.permissions) ? user.permissions : {};
      const owner = user.is_platform_admin === true || user.role === 'admin';
      // El supervisor recibe acceso operativo estándar, nunca privilegios exclusivos del dueño.
      const manager = owner;
      // Supervisores: únicamente los permisos explícitamente asignados por el Dueño.
      const can = key => owner || permissions[key] === true;
      const canAny = keys => keys.some(can);
      const url = new URL(req.url, `https://${req.headers.host || 'localhost'}`);
      const input = req.method === 'GET' ? {} : body(req);
      const module = String(req.method === 'GET' ? url.searchParams.get('module') || '' : input.module || url.searchParams.get('module') || '').toLowerCase();
      const moduleConfigQuery=user.is_platform_admin===true?null:sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules,bc.industry_key
          FROM app_business_config bc
          LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1) lic ON TRUE
          WHERE bc.business_id=${businessId} LIMIT 1`;
      const branchQuery=manager
        ? sql`SELECT id,code,name,is_main,TRUE AS can_operate FROM app_branches WHERE business_id=${businessId} AND active=TRUE ORDER BY is_main DESC,name`
        : sql`SELECT b.id,b.code,b.name,b.is_main,a.can_operate FROM app_branches b
            JOIN app_user_branch_access a ON a.business_id=b.business_id AND a.branch_id=b.id AND a.user_id=${user.id} AND a.can_view=TRUE
            WHERE b.business_id=${businessId} AND b.active=TRUE ORDER BY b.is_main DESC,b.name`;
      // Read-only authorization context in one signed database round trip.
      // No entitlement cache; write requests retain ordered authorization checks.
      // Keep branch reads behind the extra commercial entitlement checks for addons.
      const batchBranches=user.is_platform_admin===true||!['branches','delivery'].includes(module);
      const readContext=req.method==='GET'?await sql.transaction([businessQuery,...(moduleConfigQuery?[moduleConfigQuery]:[]),...(batchBranches?[branchQuery]:[])]):null;
      const businesses=readContext?readContext[0]:await businessQuery;
      if (!businesses.length) return send(res,404,{error:'El negocio no existe o está desactivado.'});
      let sector;
      let cashLicensed=user.is_platform_admin===true;
      if(user.is_platform_admin!==true){
        const moduleConfig=readContext?readContext[1]:await moduleConfigQuery;
        const config=moduleConfig[0];
        sector=config?.industry_key;
        cashLicensed=Array.isArray(config?.configured_modules)&&config.configured_modules.includes('cash')&&Array.isArray(config?.licensed_modules)&&config.licensed_modules.includes('cash');
        if(!config||!Array.isArray(config.configured_modules)||!config.configured_modules.includes(module))return send(res,403,{code:'MODULE_NOT_INCLUDED',error:'Este módulo no está incluido en la configuración contratada. Solicitá una ampliación al administrador.'});
        if(!Array.isArray(config.licensed_modules)||!config.licensed_modules.includes(module))return send(res,403,{code:'MODULE_NOT_LICENSED',error:'Este módulo no está habilitado en la licencia de tu negocio. Contactá al administrador.'});
        if(module==='delivery'){
          const policy=await sql`SELECT commercial_mode FROM app_module_catalog WHERE module_key='delivery' AND active AND implemented LIMIT 1`;
          if(!policy.length)return send(res,403,{code:'MODULE_NOT_INCLUDED',error:'Pedidos y entregas no está disponible.'});
          if(policy[0].commercial_mode!=='core'&&policy[0].commercial_mode!=='addon')return send(res,403,{code:'MODULE_NOT_INCLUDED',error:'Pedidos y entregas no está disponible.'});
          if(policy[0].commercial_mode==='addon'){
            const legacy=user.license_is_trial===true|| (await sql`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${businessId} AND a.module_key='delivery' AND a.contracted AND a.enabled AND a.status='active' AND m.active AND m.implemented AND m.commercial_mode='addon' LIMIT 1`).length>0;
            if(!legacy)return send(res,403,{code:'ADDON_INACTIVE',error:'Este complemento no está contratado y activado para tu negocio.'});
          }
        }
        if(module==='branches'){
          const addon=user.license_is_trial===true?await sql`SELECT 1 FROM app_module_catalog m WHERE m.module_key=${module} AND m.active AND m.implemented AND m.commercial_mode='addon' LIMIT 1`:await sql`SELECT 1 FROM app_business_addons a
            JOIN app_module_catalog m ON m.module_key=a.module_key
            WHERE a.business_id=${businessId} AND a.module_key=${module}
              AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active'
              AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon'
            LIMIT 1`;
          if(!addon.length)return send(res,403,{code:'ADDON_INACTIVE',error:'Este complemento no está contratado y activado para tu negocio.'});
        }
      }

      // Resolve and authorize an operational branch on the server.
      const requestedBranchId=String(req.method==='GET'?url.searchParams.get('branchId')||'':input.branchId||'');
      const branchRows=readContext&&batchBranches?readContext[readContext.length-1]:await branchQuery;
      const allBranches=requestedBranchId==='all'&&manager&&module==='reports'&&req.method==='GET';
      if(requestedBranchId==='all'&&!allBranches)return send(res,403,{error:'El consolidado de todas las sucursales está disponible solo para el dueño en Informes.'});
      const activeBranch=allBranches?branchRows[0]:(requestedBranchId?branchRows.find(row=>String(row.id)===requestedBranchId):branchRows[0]);
      if(module!=='branches'&&!allBranches&&!activeBranch)return send(res,403,{error:'No tenés acceso a una sucursal activa.'});
      if(requestedBranchId&&!activeBranch&&!allBranches)return send(res,403,{error:'No tenés permiso para consultar esa sucursal.'});
      const branchId=allBranches?null:(activeBranch?.id||null);

      const readPermissions = {
        products:['products.view','products.manage','sales.create','purchases.create','inventory.manage','recipes.manage','production.manage'], sales:['sales.view'], inventory:['inventory.view','inventory.manage'],
        customers:['customers.view','customers.manage'], suppliers:['suppliers.view','suppliers.manage'],
        purchases:['purchases.view','purchases.create'], recipes:['recipes.view','recipes.manage'],
        production:['production.view','production.manage'], cash:['cash.view','cash.manage','cash.open','cash.close'],
        reports:['reports.view','reports.export'], branches:['branches.view','branches.manage'], delivery:['delivery.view','delivery.manage']
      };
      const writePermissions = {
        products:['products.manage'], sales:['sales.create'], inventory:['inventory.manage'],
        customers:['customers.manage'], suppliers:['suppliers.manage'], purchases:['purchases.create'],
        recipes:['recipes.manage'], production:['production.manage'], cash:['cash.manage','cash.open','cash.close'], reports:['reports.export'], branches:['branches.manage'], delivery:['delivery.manage']
      };
      if (!readPermissions[module]) return send(res,400,{error:'Módulo ERP no válido.'});
      if(branchId&&user.is_platform_admin!==true&&!(module==='sales'&&input?.action==='verify_sale')&&(module==='cash'||(req.method!=='GET'&&['sales','delivery','purchases'].includes(module)))){
        await sql`SELECT public.app_cash_expire(${businessId}::uuid,${branchId}::uuid)`;
      }
      // Compact dashboard reads use the same license, tenant and branch authorization as the native modules.
      if(req.method==='GET'&&url.searchParams.get('dashboard')==='1'){
        if(user.is_platform_admin===true||!['sales','cash','delivery','inventory'].includes(module)||!canAny(readPermissions[module])||(module==='delivery'&&can('delivery.waiter')&&!can('delivery.manage')))return send(res,403,{error:'Indicador no disponible.'});
        const dateExpr='America/Asuncion';
        let days=[],recent=[],cashOpen=null,attention={};
        if(module==='sales'){
          days=await sql`SELECT to_char((s.created_at AT TIME ZONE ${dateExpr})::date,'YYYY-MM-DD') AS day,COALESCE(SUM(s.total),0) AS amount,count(*)::int AS count
            FROM app_sales s WHERE s.business_id=${businessId} AND s.branch_id=${branchId} AND s.status='completed'
            AND s.created_at >= ((CURRENT_TIMESTAMP AT TIME ZONE ${dateExpr})::date-30)::timestamp AT TIME ZONE ${dateExpr}
            GROUP BY 1 ORDER BY 1`;
          recent=await sql`SELECT sale_number AS number,total AS amount,created_at,status FROM app_sales WHERE business_id=${businessId} AND branch_id=${branchId} AND status='completed' ORDER BY created_at DESC LIMIT 3`;
        }else if(module==='cash'){
          days=await sql`SELECT to_char((COALESCE(e.paid_at,e.created_at) AT TIME ZONE ${dateExpr})::date,'YYYY-MM-DD') AS day,COALESCE(SUM(e.amount),0) AS amount,count(*)::int AS count
            FROM app_financial_entries e WHERE e.business_id=${businessId} AND e.branch_id=${branchId} AND e.entry_type='expense'
            AND COALESCE(e.paid_at,e.created_at) >= ((CURRENT_TIMESTAMP AT TIME ZONE ${dateExpr})::date-30)::timestamp AT TIME ZONE ${dateExpr}
            GROUP BY 1 ORDER BY 1`;
          const sessions=await sql`SELECT COALESCE(bool_or(s.status='open'),false) AS cash_open,count(*) FILTER(WHERE s.status='closed' AND s.difference<>0 AND s.closed_at>=now()-interval '30 days')::int AS differences,count(*) FILTER(WHERE s.status='closed' AND s.closing_amount IS NULL AND t.executed_at IS NOT NULL)::int AS pending FROM app_cash_sessions s LEFT JOIN app_cash_timers t ON t.session_id=s.id WHERE s.business_id=${businessId} AND s.branch_id=${branchId}`;
          cashOpen=sessions[0]?.cash_open===true;attention={differences:sessions[0]?.differences,pending:sessions[0]?.pending};
          recent=await sql`SELECT description AS number,amount,COALESCE(paid_at,created_at) AS created_at,'expense' AS status FROM app_financial_entries WHERE business_id=${businessId} AND branch_id=${branchId} AND entry_type='expense' ORDER BY COALESCE(paid_at,created_at) DESC LIMIT 3`;
        }else if(module==='inventory'){
          const [row]=await sql`SELECT count(*) FILTER(WHERE COALESCE(i.stock,0)<=0)::int AS out,count(*) FILTER(WHERE COALESCE(i.stock,0)>0 AND COALESCE(i.min_stock,p.min_stock)>0 AND COALESCE(i.stock,0)<=COALESCE(i.min_stock,p.min_stock))::int AS low FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE AND p.stock_mode IS DISTINCT FROM 'unlimited'`;attention=row||{};
        }else{
          days=await sql`SELECT to_char((o.created_at AT TIME ZONE ${dateExpr})::date,'YYYY-MM-DD') AS day,count(*) FILTER(WHERE status<>'cancelled')::int AS count,count(*) FILTER(WHERE status='preparing')::int AS preparing,count(*) FILTER(WHERE status IN ('pending','confirmed'))::int AS pending
            FROM app_delivery_orders o WHERE o.business_id=${businessId} AND o.branch_id=${branchId}
            AND o.created_at >= ((CURRENT_TIMESTAMP AT TIME ZONE ${dateExpr})::date-30)::timestamp AT TIME ZONE ${dateExpr}
            GROUP BY 1 ORDER BY 1`;
          recent=await sql`SELECT COALESCE(daily_order_number,order_number) AS number,total AS amount,created_at,status FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branchId} ORDER BY created_at DESC LIMIT 3`;
          const [row]=await sql`SELECT count(*) FILTER(WHERE status IN ('pending','confirmed','preparing','ready','out_for_delivery') AND created_at<=now()-interval '24 hours' AND (scheduled_for IS NULL OR scheduled_for<=now()))::int AS delayed FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branchId}`;attention=row||{};
        }
        return send(res,200,{days,recent,cashOpen,attention,branchId,branchName:activeBranch.name},{'Cache-Control':'private, no-store'});
      }
      if(module==='cash'&&req.method==='GET'&&url.searchParams.get('clock')==='1'){
        if(!canAny(readPermissions.cash)||user.is_platform_admin)return send(res,403,{error:'Caja no disponible.'});
        const sessions=await sql`SELECT s.id,s.status,s.opened_at,t.due_at,t.mode,t.executed_at
          FROM app_cash_sessions s LEFT JOIN app_cash_timers t ON t.session_id=s.id
          WHERE s.business_id=${businessId} AND s.branch_id=${branchId} AND (s.status='open' OR (s.closing_amount IS NULL AND t.executed_at IS NOT NULL))
          ORDER BY s.opened_at DESC`;
        return send(res,200,{sessions,branchId,branchName:activeBranch.name,canOperate:activeBranch.can_operate,serverNow:Date.now()},{'Cache-Control':'private, no-store'});
      }
      if(module==='sales'&&url.searchParams.get('sector')==='1'){
        const work=require('../lib/sector-work');
        if(user.is_platform_admin||!Object.hasOwn(work.types,sector)||!can('sales.view')||!activeBranch)return send(res,403,{error:'Rubro no disponible.'});
        if(req.method==='GET'){
          if(url.searchParams.has('photo')){
            const id=url.searchParams.get('photo');
            if(!catalogOrders.UUID.test(id))return send(res,400,{error:'Identificador incorrecto.'});
            const [row]=await sql`SELECT body->>'photo' AS photo FROM app_sector_entries WHERE business_id=${businessId} AND branch_id=${branchId} AND sector=${sector} AND id=${id} AND (staff_id=${user.id} OR ${owner}::boolean)`;
            return send(res,row?.photo?200:404,{photo:row?.photo},{'Cache-Control':'private, no-store'});
          }
          const board=await work.board(sql,businessId,branchId,sector,owner,user.id);
          return send(res,200,{...board,canWrite:activeBranch.can_operate&&can('sales.create'),principal:activeBranch.is_main},{'Cache-Control':'private, no-store'});
        }
        if(req.method!=='POST'||!activeBranch.can_operate||!can('sales.create')||(!owner&&['offer','variant','batch','terms','account','pack'].includes(input.kind)))return send(res,403,{error:'No tenés permiso para hacer este cambio.'});
        return work.act(sql,send,res,businessId,branchId,String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem'),input,sector);
      }
      const kitchenResult=async(op,id=null,status=null)=>{
        try{
          const rows=await sql`SELECT public.app_catalog_kitchen_board(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${branchId}::uuid,${op},${id}::uuid,${status}) AS result`;
          return rows[0]?.result||{error:'unavailable'};
        }catch(error){if(error.code==='42883')return op==='info'?{enabled:false,canView:false,canOperate:false}:{error:'unavailable'};throw error;}
      };
      const namedAccountsAllowed=['restaurantes','cafeterias_bares'].includes(sector)&&!user.is_platform_admin&&(can('delivery.manage')||(can('delivery.waiter')&&can('delivery.view')));
      const namedAccountRead=async(id=null)=>{
        try{const rows=await sql`SELECT public.app_gastro_account_read(${businessId}::uuid,${branchId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${id}::uuid) AS result`;return rows[0]?.result||{error:'unavailable'};}
        catch(error){if(error.code==='42883')return {error:'unavailable'};throw error;}
      };
      if(module==='delivery'&&url.searchParams.get('gastroAccounts')==='1'){
        if(!namedAccountsAllowed||!activeBranch)return send(res,403,{error:'No tenés acceso a cuentas de esta sucursal.'});
        const isGet=req.method==='GET',id=isGet?url.searchParams.get('id'):input.id;
        if(!isGet&&req.method!=='PATCH')return send(res,405,{error:'Método no permitido.'});
        if((id!==null||!isGet)&&(typeof id!=='string'||!catalogOrders.UUID.test(id)))return send(res,400,{error:'Cuenta inválida.'});
        let result;
        if(isGet)result=await namedAccountRead(id);
        else{
          const {action,method,total,ids,confirmed}=input;
          const reverse=action==='reverse';
          if(!can('delivery.manage')||!(reverse?can('sales.cancel'):can('sales.create'))||!activeBranch.can_operate)return send(res,403,{error:'Acceso restringido a caja.'});
          if(!['collect','cancel','reverse'].includes(action)||confirmed!==true||typeof total!=='number'||!Number.isFinite(total)||total<0||!Array.isArray(ids)||ids.length>100||ids.some(v=>typeof v!=='string'||!catalogOrders.UUID.test(v))||new Set(ids).size!==ids.length||(action==='cancel'?method!=null:!['Efectivo','Transferencia'].includes(method))||(reverse&&(typeof input.reason!=='string'||input.reason.trim().length<3||input.reason.trim().length>300||typeof input.restock!=='boolean'||total<=0||!ids.length)))return send(res,400,{error:'Confirmación de cuenta inválida.'});
          try{const rows=reverse?await sql`SELECT public.app_gastro_account_reverse(${businessId}::uuid,${branchId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${id}::uuid,${JSON.stringify({action,method,total,ids,confirmed,reason:input.reason.trim(),restock:input.restock})}::jsonb) AS result`:await sql`SELECT public.app_gastro_account_collect(${businessId}::uuid,${branchId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${id}::uuid,${JSON.stringify({action,method:method??null,total,ids,confirmed})}::jsonb) AS result`;result=rows[0]?.result;}
          catch(error){if(error.code==='42883')result={error:'unavailable'};else throw error;}
        }
        const errors={forbidden:[403,'No tenés permiso para acceder a la cuenta.'],not_found:[404,'Cuenta no encontrada.'],invalid:[400,'Revisá la cuenta y el medio de pago.'],changed:[409,'La cuenta cambió. Actualizá y confirmá nuevamente.'],stock:[409,'Stock insuficiente. No se registró ningún cobro.'],cash_closed:[409,'Abrí la caja antes de cobrar.'],cash_previous_day:[409,'Cerrá la caja del día anterior.'],conflict:[409,'La cuenta cambió de estado.'],link:[409,'No coincide el vínculo con las ventas originales. No se realizó la anulación.'],receipt:[409,'No coincide el comprobante de caja original. No se realizó la anulación.'],state:[409,'La cuenta cambió de estado. No se confirmó la anulación.'],unavailable:[503,'Las cuentas abiertas todavía no están habilitadas.']};
        if(!result||result.error){const [status,error]=errors[result?.error]||[409,'No se pudo cerrar la cuenta. No se confirmó el cobro.'];return send(res,status,{error,code:result?.error||'unavailable'});}
        return send(res,200,result,{'Cache-Control':'private, no-store'});
      }
      // Private payment actions: only scoped order/sale permissions; the database validates the tenant and branch again.
      if(['delivery','sales'].includes(module)&&url.searchParams.get('orderPayment')==='1'){
        const isGet=req.method==='GET',kind=module==='sales'?'sale':'order';
        const op=String(isGet?url.searchParams.get('op')||'list':input.op||'');
        const id=String(isGet?url.searchParams.get('id')||'':input.id||'');
        if(user.is_platform_admin===true)return send(res,403,{error:'No tenés permiso para acceder a este cobro.'});
        if(!catalogOrders.UUID.test(id)||!(isGet?['list','read'].includes(op):req.method==='PATCH'&&['choose','attach','collect'].includes(op)))return send(res,400,{error:'Acción de cobro inválida.'});
        if(isGet?!canAny(readPermissions[module])&&!(can('delivery.manage')&&can('sales.create')):!can('delivery.manage')||!can('sales.create')||!activeBranch?.can_operate)return send(res,403,{error:'No tenés permiso para acceder a este cobro.'});
        if(module==='delivery'&&can('delivery.waiter')&&!can('delivery.manage'))return send(res,403,{error:'Acceso restringido a caja.'});
        if(kind==='order'&&op==='collect'&&(await sql`SELECT 1 FROM app_delivery_events WHERE business_id=${businessId} AND order_id=${id} AND event_type='created' AND details->>'roomTable' IS NOT NULL LIMIT 1`).length)return send(res,409,{error:'Cobrá la cuenta completa desde Mesas.'});
        const linkedLoyalty=input.loyaltyCode!==undefined;
        if(linkedLoyalty&&(isGet||kind!=='order'||op!=='collect'||!require('../lib/loyalty-cards').code(input.loyaltyCode)))return send(res,400,{error:'Tarjeta de fidelidad inválida para este cobro.'});
        const parameters=isGet?{proofId:url.searchParams.get('proofId')}:op==='choose'?{method:input.method}:op==='collect'?{method:input.method,total:input.total,confirmed:input.confirmed}:{name:input.name,mime:input.mime,base64:input.base64};
        if(op==='attach'&&(typeof input.base64!=='string'||input.base64.length>1466670))return send(res,413,{error:'El comprobante supera el límite de 1,1 MB.'});
        let result;
        try{
          const rows=await sql`SELECT public.app_order_payment_action(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${branchId}::uuid,${id}::uuid,${kind},${op},${JSON.stringify(parameters)}::jsonb) AS result`;
          result=rows[0]?.result;
        }catch(error){if(error.code==='42883')return send(res,503,{error:'La gestión de comprobantes requiere la migración 166.'});throw error;}
        const errors={account_collect:[409,'Cobrá la cuenta completa desde Cuentas abiertas.'],forbidden:[403,'No tenés permiso para acceder a este cobro.'],not_found:[404,'No se encontró el pedido o comprobante.'],invalid:[400,'Revisá el medio de pago o el formato del archivo.'],changed:[409,'Cambió el importe o el medio de cobro. Actualizá el pedido y confirmá de nuevo.'],conflict:[409,'La acción no corresponde al estado del pedido o al medio de cobro.'],stock:[409,'Stock insuficiente. No se registró la venta.'],cash_closed:[409,'La apertura manual está activada. Abrí la caja antes de registrar el cobro.'],cash_previous_day:[409,'Cerrá la caja del día anterior antes de registrar nuevos cobros.'],limit:[409,'Máximo cinco comprobantes por pedido.'],unavailable:[409,'La gestión de cobros no está habilitada.']};
        if(!result||result.error){const [status,error]=errors[result?.error]||[503,'No se pudo completar la acción.'];return send(res,status,{error,code:result?.error||'unavailable'});}
        if(linkedLoyalty)result.loyalty=await require('../lib/loyalty-cards').creditCompletedSale({sql,user,saleId:result.saleId,saleNumber:result.saleNumber,cardCode:input.loyaltyCode});
        if(op==='list'&&result.orderId){
          const [reversal]=await sql`SELECT EXISTS(SELECT 1 FROM app_delivery_events e JOIN app_delivery_orders o ON o.id=e.order_id AND o.business_id=e.business_id
            WHERE e.business_id=${businessId} AND o.branch_id=${branchId} AND o.id=${result.orderId}::uuid AND e.event_type='catalog_sale_reversed') AS reversed`;
          result.reversed=reversal?.reversed===true;
        }
        return send(res,200,result,{'Cache-Control':'private, no-store, max-age=0'});
      }
      // Carta is a read-only, branch-scoped product projection; never returns orders or costs.
      if(module==='delivery'&&req.method==='GET'&&(url.searchParams.get('carta')==='1'||url.searchParams.has('cartaAsset'))){
        if(user.is_platform_admin===true||!canAny(readPermissions.delivery))return send(res,403,{error:'No tenés acceso a la carta.'});
        const key=url.searchParams.get('cartaAsset');
        if(key!==null&&!catalogOrders.UUID.test(key))return send(res,400,{error:'Producto inválido.'});
        const privateRows=await sql`SELECT public.app_private_carta(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${branchId}::uuid,${key}) AS result`;
        const privateCarta=privateRows[0]?.result;
        if(!privateCarta||privateCarta.error)return send(res,privateCarta?.error==='forbidden'?403:409,{error:'La carta no está disponible para esta cuenta o sucursal.'});
        if(key!==null){const image=privateCarta.image;return send(res,200,{image:typeof image==='string'&&image.length<=2000000&&/^data:image\/(?:png|jpeg|webp|gif);base64,[a-z0-9+/=]+$/i.test(image)?image:null},{'Cache-Control':'no-store, max-age=0'});}
        const configs=await sql`SELECT catalog_slug FROM app_business_config WHERE business_id=${businessId} AND industry_key IN ('restaurantes','cafeterias_bares') LIMIT 1`;
        if(!configs.length)return send(res,403,{error:'La carta está disponible para negocios gastronómicos.'});
        const products=await sql`SELECT p.id,p.name,p.category,p.sale_price,p.stock_mode,p.catalog_available,COALESCE(i.stock,0) AS stock
          FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId}
          WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.category NULLS LAST,p.name LIMIT 2000`;
        let published=null;
        const slug=configs[0].catalog_slug;
        if(typeof slug==='string'&&catalogIdentity.validSlug(slug)){
          const rows=await sql`SELECT public.app_catalog_public_profile(${slug},${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'data',false) AS result`;
          const result=rows[0]?.result;
          if(result?.business&&String(result.business.id)===businessId&&Array.isArray(result.products))published={slug,products:result.products.map(p=>({id:p.id,description:p.description,hasImage:p.hasImage===true,menuSpec:p.menuSpec||null,price:p.price,available:p.available===true}))};
        }
        return send(res,200,{products,published,brand:privateCarta.brand,details:privateCarta.products},{'Cache-Control':'no-store, max-age=0'});
      }
      if(module==='delivery'&&req.method==='GET'&&url.searchParams.get('employeeHome')==='1'&&url.searchParams.get('dispatch')!=='1'){
        if(user.role!=='employee'||user.is_platform_admin===true||!can('delivery.waiter')||!canAny(readPermissions.delivery)||!['restaurantes','cafeterias_bares','panaderias'].includes(sector))return send(res,403,{error:'No tenés permiso para consultar este inicio.'});
        const result=await require('../lib/employee-home').waiter(sql,businessId,branchId,user.id);
        return send(res,200,result,{'Cache-Control':'private, no-store'});
      }
      if(module==='delivery'&&url.searchParams.get('dispatch')==='1'){
        if(user.is_platform_admin===true||!canAny([...readPermissions.delivery,'delivery.dispatch']))return send(res,403,{error:'No tenés permiso para consultar los repartos.'});
        if(!['GET','PATCH'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
        const id=requestMethod==='PATCH'?String(input.id||''):null;
        const status=requestMethod==='PATCH'?String(input.status||''):'';
        if(requestMethod==='PATCH'&&(input.action!=='dispatch_status'||!catalogOrders.UUID.test(id)||!['out_for_delivery','delivered'].includes(status)))return send(res,400,{error:'Acción de reparto inválida.'});
        let result;
        try{
          const rows=await sql`SELECT public.app_catalog_delivery_board(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${branchId}::uuid,${requestMethod==='GET'?'queue':'status'},${id}::uuid,${status||null}) AS result`;
          result=rows[0]?.result||{error:'unavailable'};
        }catch(error){
          if(error.code==='42883')return send(res,503,{error:'El tablero de repartos requiere la migración 152.',code:'DELIVERY_DISPATCH_MIGRATION'});
          throw error;
        }
        if(requestMethod==='GET'&&result.error==='unavailable')return send(res,200,{enabled:false,canView:false,canManage:false,orders:[]},{'Cache-Control':'no-store, max-age=0'});
        const errors={forbidden:[403,'No tenés acceso a los repartos de esta sucursal.'],unavailable:[409,'El catálogo gastronómico no está habilitado.'],not_found:[404,'No se encontró el pedido de delivery.'],invalid:[400,'Acción de reparto inválida.'],conflict:[409,'El pedido cambió de estado. Actualizá la lista.']};
        if(result.error){const [http,error]=errors[result.error]||[503,'No se pudo consultar el tablero de repartos.'];return send(res,http,{error,code:'DELIVERY_DISPATCH_'+String(result.error).toUpperCase()});}
        if(req.method==='GET'&&url.searchParams.get('employeeHome')==='1'){
          if(user.role!=='employee'||!can('delivery.dispatch'))return send(res,403,{error:'No tenés permiso para consultar este inicio.'});
          result=await require('../lib/employee-home').dispatch(sql,businessId,branchId,user.id,result);
        }
        return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
      }
      if(module==='delivery'&&url.searchParams.get('kitchen')==='1'){
        // Never call the general delivery loader for a kitchen-only account.
        if(user.is_platform_admin===true||!can('delivery.kitchen'))return send(res,403,{error:'No tenés permiso de cocina.'});
        if(!['GET','PATCH'].includes(req.method))return send(res,405,{error:'Método no permitido.'});
        const id=req.method==='PATCH'?String(input.id||''):null,status=req.method==='PATCH'?String(input.status||''):null;
        if(req.method==='PATCH'&&(input.action!=='kitchen_status'||!catalogOrders.UUID.test(id)||!['preparing','ready'].includes(status)))return send(res,400,{error:'Acción de cocina inválida.'});
        const result=await kitchenResult(req.method==='GET'?'queue':'status',id,status);
        const errors={forbidden:[403,'No tenés acceso a esta cocina o sucursal.'],unavailable:[409,'El menú gastronómico no está habilitado.'],not_found:[404,'No se encontró el pedido.'],invalid:[400,'Acción inválida.'],conflict:[409,'El pedido cambió de estado. Actualizá las órdenes.']};
        if(result.error){const [http,error]=errors[result.error]||[503,'No se pudo consultar cocina.'];return send(res,http,{error,code:'KITCHEN_'+String(result.error).toUpperCase()});}
        return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
      }
      if(module==='delivery'&&req.method==='GET'&&url.searchParams.get('deliveryQuote')==='1'){
        if(user.is_platform_admin===true||!can('delivery.manage')||!activeBranch?.can_operate)return send(res,403,{error:'No tenés permiso para calcular envíos en esta sucursal.'});
        const fulfillment=String(url.searchParams.get('fulfillment')||'delivery');
        if(!['delivery','pickup','local'].includes(fulfillment))return send(res,400,{error:'Modalidad de entrega inválida.'});
        const subtotalRaw=String(url.searchParams.get('subtotal')??'');
        if(!/^\d{1,10}$/.test(subtotalRaw))return send(res,400,{error:'El subtotal no es válido.'});
        const subtotal=Number(subtotalRaw);
        if(!Number.isSafeInteger(subtotal)||subtotal>1000000000)return send(res,400,{error:'El subtotal supera el límite permitido.'});
        let point=null;
        const latitude=url.searchParams.get('latitude'),longitude=url.searchParams.get('longitude');
        if(latitude!==null||longitude!==null){
          if(latitude===null||longitude===null)return send(res,400,{error:'Ingresá latitud y longitud completas.'});
          try{point=catalogOrders.normalizeDeliveryLocation({latitude:Number(latitude),longitude:Number(longitude)});}
          catch(_){return send(res,400,{error:'La ubicación del cliente no es válida.'});}
        }
        const method=fulfillment==='delivery'?'delivery':'pickup';
        const allowedRows=await sql`SELECT public.app_catalog_internal_delivery_allowed(${businessId}::uuid,${fulfillment}::text) AS allowed`;
        if(allowedRows[0]?.allowed!==true)return send(res,409,{error:'El servicio seleccionado no está habilitado para este negocio.'});
        const configs=await sql`SELECT catalog_profile,catalog_delivery_fee FROM app_business_config WHERE business_id=${businessId} LIMIT 1`;
        if(!configs.length)return send(res,404,{error:'No se encontró la configuración del negocio.'});
        let quote;
        try{
          const rows=await sql`SELECT public.app_catalog_checkout_delivery_quote(
            ${JSON.stringify(configs[0].catalog_profile||{})}::jsonb,
            ${Number(configs[0].catalog_delivery_fee||0)}::numeric,
            ${method}::text,
            ${JSON.stringify(point)}::jsonb,
            ${subtotal}::numeric
          ) AS result`;
          quote=rows[0]?.result||{state:'invalid'};
        }catch(error){
          if(error.code==='42883')return send(res,503,{error:'El cálculo automático requiere la migración 160.'});
          throw error;
        }
        const messages={
          quoted:'',
          location_required:'Marcá la ubicación exacta del cliente para calcular el envío.',
          configuration_required:'La tarifa automática está desactivada o falta configurar el origen del negocio. No se calculó un costo de envío.',
          unavailable:'El destino está fuera de la cobertura de delivery configurada.',
          manual:'El destino requiere una revisión manual del costo de envío.',
          below_minimum:'El pedido no alcanza el subtotal mínimo para delivery.',
          invalid:'La tarifa de delivery tiene una configuración inválida. Revisá los datos del negocio.'
        };
        return send(res,200,{quote,message:messages[quote.state]||'No se pudo calcular el costo de envío.',subtotal,fulfillment},{'Cache-Control':'private, no-store, max-age=0'});
      }
      if(module==='delivery'&&req.method==='GET'&&url.searchParams.get('officePulse')==='1'){
        if(can('delivery.waiter')&&!can('delivery.manage'))return send(res,403,{error:'Acceso restringido a caja.'});
        if(user.is_platform_admin===true||!canAny(readPermissions.delivery))return send(res,403,{error:'No tenés permiso para consultar pedidos.'});
        const kitchen=await kitchenResult('info');
        if(kitchen.enabled!==true)return send(res,200,{kitchen:{enabled:false},orders:[]},{'Cache-Control':'no-store, max-age=0'});
        const orders=await sql`SELECT o.id,o.order_number,o.daily_order_number,o.recipient_name,o.phone,o.address,o.subtotal,o.delivery_fee,o.discount,o.total,o.status,o.created_at,o.scheduled_for,o.updated_at,o.payment_method,o.cashier_payment_choice,o.cashier_collectable,o.catalog_payment_preference,o.delivery_latitude,o.delivery_longitude,o.notes,
          (SELECT e.details->>'roomTable' FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created' LIMIT 1) AS room_table,
          (SELECT e.details->>'accountId' FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='gastro_account_round' LIMIT 1) AS gastro_account_id,
          EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_created') AS catalog_order,
          EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created') AS catalog_paid,
          public.app_catalog_order_requires_kitchen(o.business_id,o.id) AS requires_kitchen,
          COALESCE((SELECT json_agg(json_build_object('id',i.id,'product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total,'preparation_area',i.preparation_area) ORDER BY i.created_at)
             FROM app_delivery_order_items i WHERE i.business_id=o.business_id AND i.order_id=o.id),'[]'::json) AS items
          FROM app_delivery_orders o WHERE o.business_id=${businessId} AND o.branch_id=${branchId}
          AND o.status IN ('pending','confirmed','preparing','ready') ORDER BY o.created_at DESC LIMIT 500`;
        const counts=await sql`SELECT count(*)::int AS total,count(*) FILTER (WHERE created_at >= (date_trunc('day',now() AT TIME ZONE 'America/Asuncion') AT TIME ZONE 'America/Asuncion') AND created_at < ((date_trunc('day',now() AT TIME ZONE 'America/Asuncion')+interval '1 day') AT TIME ZONE 'America/Asuncion'))::int AS today FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branchId}`;
        return send(res,200,{orders,kitchen,orderCounts:counts[0]},{'Cache-Control':'no-store, max-age=0'});
      }
      if (req.method === 'GET') {
        if(url.searchParams.get('branchContext')==='1'){
          if(!canAny([...readPermissions[module],...writePermissions[module]])&&!(module==='delivery'&&canAny(['delivery.kitchen','delivery.dispatch'])&&user.is_platform_admin!==true))return send(res,403,{error:'No tenés permiso para consultar este módulo.'});
          return send(res,200,{branches:branchRows,activeBranchId:branchId});
        }
        if(url.searchParams.get('productOptions')==='1'&&module==='delivery'){
          if(user.is_platform_admin===true||!canAny(['delivery.manage','delivery.waiter']))return send(res,403,{error:'No tenés permiso para consultar el escáner de pedidos.'});
          const scannerEnabled=(await sql`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${businessId} AND a.module_key='product_scanner' AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active' AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon' LIMIT 1`).length>0;
          const products=scannerEnabled?await sql`SELECT p.id,p.name,p.sku,p.stock_mode,COALESCE(i.stock,0) AS stock FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name LIMIT 2000`:[];
          return send(res,200,{products,scannerEnabled},{'Cache-Control':'no-store, max-age=0'});
        }
        if(url.searchParams.get('productOptions')==='1'&&['sales','purchases','production'].includes(module)){
          if(!canAny([...readPermissions[module],...writePermissions[module]]))return send(res,403,{error:'No tenés permiso para consultar los productos de este módulo.'});
          const scannerEnabled=module==='sales'&&user.is_platform_admin!==true&&can('sales.create')&&(await sql`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${businessId} AND a.module_key='product_scanner' AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active' AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon' LIMIT 1`).length>0;
          const rows=await sql`SELECT p.id,p.name,p.unit,p.sale_price,p.stock_mode,CASE WHEN ${scannerEnabled}::boolean THEN p.sku ELSE NULL END AS sku,COALESCE(i.stock,0) AS stock,CASE WHEN ${module!=='sales'||canAny(['products.view','products.manage'])}::boolean THEN COALESCE(i.average_cost,p.cost_price) ELSE NULL END AS cost_price,p.active FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name LIMIT 2000`;
          return send(res,200,{products:rows,scannerEnabled});
        }
        if (!canAny(readPermissions[module]) && !(module==='branches'&&branchRows.length)) return send(res,403,{error:'No tenés permiso para consultar este módulo.'});
        if (module === 'branches') {
          const rows=await sql`SELECT b.id,b.code,b.name,b.address,b.phone,b.manager_name,b.is_main,b.active,b.created_at,b.updated_at
            FROM app_branches b WHERE b.business_id=${businessId}
              AND (${manager}::boolean OR (b.active=TRUE AND EXISTS(SELECT 1 FROM app_user_branch_access a WHERE a.business_id=b.business_id AND a.branch_id=b.id AND a.user_id=${user.id} AND a.can_view=TRUE)))
            ORDER BY b.is_main DESC,b.name ASC LIMIT 200`;
          return send(res,200,{branches:rows});
        }
        if (module === 'delivery') {
          const scannerEnabled=user.is_platform_admin!==true&&canAny(['delivery.manage','delivery.waiter'])&&(await sql`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${businessId} AND a.module_key='product_scanner' AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active' AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon' LIMIT 1`).length>0;
          const [orders,customers,products,branches,events,kitchen,deliverySettings]=await Promise.all([
            sql`SELECT o.*,b.name AS branch_name,(SELECT e.details->>'roomTable' FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='created' LIMIT 1) AS room_table,(SELECT e.details->>'accountId' FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='gastro_account_round' LIMIT 1) AS gastro_account_id,concat_ws(' ',c.name,c.last_name) AS customer_name,
              EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_created') AS catalog_order,
              EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created') AS catalog_paid,
              EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_reversed') AS catalog_reversed,
              public.app_catalog_order_requires_kitchen(o.business_id,o.id) AS requires_kitchen,
              COALESCE((SELECT json_agg(json_build_object('id',i.id,'product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'line_total',i.line_total,'preparation_area',i.preparation_area) ORDER BY i.created_at)
                FROM app_delivery_order_items i WHERE i.business_id=o.business_id AND i.order_id=o.id),'[]'::json) AS items
              FROM app_delivery_orders o
              LEFT JOIN app_branches b ON b.business_id=o.business_id AND b.id=o.branch_id
              LEFT JOIN app_customers c ON c.business_id=o.business_id AND c.id=o.customer_id
              WHERE o.business_id=${businessId} AND o.branch_id=${branchId} ORDER BY o.created_at DESC LIMIT 500`,
            sql`SELECT id,name,last_name,phone,address FROM app_customers WHERE business_id=${businessId} AND active=TRUE ORDER BY name,last_name LIMIT 1000`,
            sql`SELECT p.id,p.name,CASE WHEN ${scannerEnabled}::boolean THEN p.sku ELSE NULL END AS sku,p.category,p.sale_price,p.stock_mode,COALESCE(i.stock,0) AS stock,p.unit,p.preparation_area FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name LIMIT 2000`,
            sql`SELECT id,code,name FROM app_branches WHERE business_id=${businessId} AND active=TRUE AND (${manager}::boolean OR id IN (SELECT branch_id FROM app_user_branch_access WHERE business_id=${businessId} AND user_id=${user.id} AND can_view=TRUE)) ORDER BY is_main DESC,name`,
            sql`SELECT e.id,e.order_id,e.event_type,e.details,e.created_at,e.actor_user_id,u.name AS actor_name,coalesce(o.daily_order_number,o.order_number) AS order_number
              FROM app_delivery_events e JOIN app_delivery_orders o ON o.business_id=e.business_id AND o.id=e.order_id
              LEFT JOIN app_users u ON u.id=e.actor_user_id
              WHERE e.business_id=${businessId} AND o.branch_id=${branchId} ORDER BY e.created_at DESC LIMIT 500`,
            user.is_platform_admin===true?Promise.resolve({enabled:false,canView:false}):kitchenResult('info'),
            sql`SELECT CASE WHEN industry_key IN ('restaurantes','cafeterias_bares') THEN catalog_delivery ELSE true END AS delivery_enabled,CASE WHEN industry_key IN ('restaurantes','cafeterias_bares') THEN gastronomic_area_routing_enabled ELSE false END AS preparation_routing_enabled FROM app_business_config WHERE business_id=${businessId} LIMIT 1`
          ]);
          const counts=await sql`SELECT count(*)::int AS total,count(*) FILTER (WHERE created_at >= (date_trunc('day',now() AT TIME ZONE 'America/Asuncion') AT TIME ZONE 'America/Asuncion') AND created_at < ((date_trunc('day',now() AT TIME ZONE 'America/Asuncion')+interval '1 day') AT TIME ZONE 'America/Asuncion'))::int AS today FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branchId}`;
          const summary={
            total:orders.length,
            pending:orders.filter(x=>['pending','confirmed'].includes(x.status)).length,
            inPreparation:orders.filter(x=>['preparing','ready'].includes(x.status)).length,
            inRoute:orders.filter(x=>x.status==='out_for_delivery').length,
            delivered:orders.filter(x=>x.status==='delivered').length
          };
          let room=null;
          const waiter=can('delivery.waiter')&&!can('delivery.manage');
          if(['restaurantes','cafeterias_bares','panaderias'].includes(sector)&&!user.is_platform_admin&&(can('delivery.manage')||waiter)){
            const [settings]=await sql`SELECT tables_count,seats,duration,online,lead_minutes FROM app_room_settings WHERE business_id=${businessId} AND branch_id=${branchId}`;
            room={...settings,main:activeBranch.is_main,bakery:sector==='panaderias',owner,waiter};
            if(namedAccountsAllowed){
              const named=await namedAccountRead();
              if(!named.error&&Array.isArray(named.accounts)){room.gastroAccountsEnabled=true;room.gastroAccounts=named.accounts;room.gastroCanCollect=named.canCollect===true&&activeBranch.can_operate;room.gastroCanReverse=named.canReverse===true&&activeBranch.can_operate;}
            }
            if(settings?.tables_count&&!room.bakery){
              room.tickets=await sql`SELECT * FROM public.app_room_open(${businessId}::uuid,${branchId}::uuid)`;
              if(!waiter)room.bookings=await sql`SELECT id,guest,phone,party,table_no,starts_at,ends_at,status FROM app_room_bookings WHERE business_id=${businessId} AND branch_id=${branchId} AND ends_at>now() AND status IN ('confirmed','seated') ORDER BY starts_at`;
            }
          }
          const routedProducts=products.map(p=>({...p,requires_kitchen:deliverySettings[0]?.preparation_routing_enabled!==true||!['bar','dispatch'].includes(p.preparation_area)}));
          if(waiter)return send(res,200,{room,products:routedProducts,scannerEnabled,orders:[],customers:[],branches:[],events:[],deliveryEnabled:false});
          return send(res,200,{room,orders,customers,products:routedProducts,scannerEnabled,branches,events,summary,orderCounts:counts[0],deliveryEnabled:deliverySettings[0]?.delivery_enabled!==false,kitchen:{enabled:kitchen?.enabled===true,canView:kitchen?.canView===true,canOperate:kitchen?.canOperate===true}});
        }
        if(module==='sales'&&url.searchParams.get('commissions')==='1'){
          if(user.role!=='admin'||user.is_platform_admin||!branchId)return send(res,403,{error:'Solo el dueño puede consultar las comisiones de una sucursal.'});
          const period=String(url.searchParams.get('period')||'');
          if(!/^20[0-9]{2}-(0[1-9]|1[0-2])$/.test(period))return send(res,400,{error:'Elegí el mes de las ventas.'});
          const entries=await sql`WITH sales AS (
            SELECT s.id,s.sale_number,s.actor_user_id,s.created_at,s.subtotal,s.total
            FROM app_sales s WHERE s.business_id=${businessId} AND s.branch_id=${branchId} AND s.status='completed' AND s.subtotal>0
            AND s.actor_user_id IS NOT NULL AND s.created_at>=(${period+'-01'}::date::timestamp AT TIME ZONE 'America/Asuncion')
            AND s.created_at<((${period+'-01'}::date+interval '1 month') AT TIME ZONE 'America/Asuncion')
          ), amounts AS (
            SELECT s.actor_user_id,s.id,round(sum(i.line_total*s.total/s.subtotal*r.rate/100)) AS earned
            FROM sales s JOIN app_sale_items i ON i.business_id=${businessId} AND i.sale_id=s.id
            JOIN LATERAL(SELECT rate FROM app_product_commission_rates r WHERE r.business_id=i.business_id AND r.product_id=i.product_id
              AND r.effective_at<=s.created_at ORDER BY r.effective_at DESC,r.id DESC LIMIT 1) r ON r.rate>0
            GROUP BY s.id,s.actor_user_id
          ) SELECT a.actor_user_id,COALESCE(u.name,'Usuario sin ficha') AS name,count(*) AS sales,sum(earned) AS commission
            FROM amounts a LEFT JOIN app_users u ON u.business_id=${businessId} AND u.id=a.actor_user_id
            GROUP BY a.actor_user_id,u.name ORDER BY commission DESC`;
          return send(res,200,{period,entries});
        }
        if (module === 'products') {
          const full=can('products.view')||can('products.manage');
          const rows=full
            ? await sql`SELECT p.id,p.sku,p.name,p.category,p.unit,p.sale_price,COALESCE(i.average_cost,p.cost_price) AS cost_price,COALESCE(i.stock,0) AS stock,COALESCE(i.min_stock,p.min_stock) AS min_stock,p.active,p.stock_mode,p.catalog_available,p.catalog_max_per_order,p.created_at,p.updated_at FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} ORDER BY p.name LIMIT 2000`
            : await sql`SELECT p.id,p.name,p.unit,p.sale_price,COALESCE(i.stock,0) AS stock,COALESCE(i.min_stock,p.min_stock) AS min_stock,p.active,p.stock_mode FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name LIMIT 2000`;
          if(user.role==='admin'&&!user.is_platform_admin){
            const rates=await sql`SELECT DISTINCT ON(product_id) product_id,rate FROM app_product_commission_rates
              WHERE business_id=${businessId} ORDER BY product_id,effective_at DESC,id DESC`;
            const current=new Map(rates.map(r=>[r.product_id,Number(r.rate)]));
            for(const row of rows)row.commissionRate=current.get(row.id)??0;
          }
          return send(res,200,{products:rows});
        }
        if (module === 'customers') {
          const rows=await sql`SELECT id,name,last_name,document,phone,email,address,notes,active,created_at,updated_at FROM app_customers WHERE business_id=${businessId} ORDER BY name LIMIT 2000`;
          return send(res,200,{customers:rows});
        }
        if (module === 'suppliers') {
          const rows=await sql`SELECT id,name,ruc,phone,email,address,notes,active,created_at,updated_at FROM app_suppliers WHERE business_id=${businessId} ORDER BY name LIMIT 2000`;
          return send(res,200,{suppliers:rows});
        }
        if (module === 'sales') {
          const rows=await sql`SELECT s.*,CASE WHEN s.status='completed' AND (s.order_income_managed OR s.sale_number LIKE 'WEBVTA-%' OR s.sale_number LIKE 'PEDVTA-%') THEN EXISTS(
            SELECT 1 FROM app_delivery_events e JOIN app_delivery_orders o ON o.id=e.order_id AND o.business_id=e.business_id
            WHERE e.business_id=s.business_id AND o.branch_id=s.branch_id AND e.event_type='catalog_sale_created' AND e.details->>'saleId'=s.id::text
            AND o.status IN ('confirmed','preparing','ready','out_for_delivery','delivered')
            AND NOT EXISTS(SELECT 1 FROM app_delivery_events t WHERE t.business_id=o.business_id AND t.order_id=o.id AND (t.event_type IN ('catalog_sale_reversed','gastro_account_round') OR (t.event_type='created' AND t.details->>'roomTable' IS NOT NULL)))
          ) ELSE false END AS order_reversible,CASE WHEN s.payment_method='Mixto' AND s.sale_number LIKE 'VTA-MX-%' THEN
            (SELECT m.amount FROM app_cash_movements m WHERE m.business_id=s.business_id AND m.branch_id=s.branch_id AND m.reference=s.sale_number AND m.movement_type='income' AND m.category='Ventas' LIMIT 1) END AS cash_amount,
            concat_ws(' ',c.name,c.last_name) AS customer_name,COALESCE((SELECT json_agg(json_build_object('id',i.id,'product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_price',i.unit_price,'unit_cost',i.unit_cost,'line_total',i.line_total,'inventory_tracked',i.inventory_tracked) ORDER BY i.created_at) FROM app_sale_items i WHERE i.business_id=s.business_id AND i.sale_id=s.id),'[]'::json) AS items FROM app_sales s LEFT JOIN app_customers c ON c.business_id=s.business_id AND c.id=s.customer_id WHERE s.business_id=${businessId} AND s.branch_id=${branchId} ORDER BY s.created_at DESC LIMIT 500`;
          return send(res,200,{sales:rows.map(require('../lib/sale-consumer').decorate)});
        }
        if (module === 'purchases') {
          const rows=await sql`SELECT p.*,s.name AS supplier_name,COALESCE((SELECT json_agg(json_build_object('id',i.id,'product_id',i.product_id,'description',i.description,'quantity',i.quantity,'unit_cost',i.unit_cost,'line_total',i.line_total) ORDER BY i.created_at) FROM app_purchase_items i WHERE i.business_id=p.business_id AND i.purchase_id=p.id),'[]'::json) AS items FROM app_purchases p LEFT JOIN app_suppliers s ON s.business_id=p.business_id AND s.id=p.supplier_id WHERE p.business_id=${businessId} AND p.branch_id=${branchId} ORDER BY p.created_at DESC LIMIT 500`;
          return send(res,200,{purchases:rows});
        }
        if (module === 'inventory') {
          const rows=await sql`SELECT m.*,p.name AS product_name,p.sku FROM app_inventory_movements m JOIN app_products p ON p.business_id=m.business_id AND p.id=m.product_id WHERE m.business_id=${businessId} AND m.branch_id=${branchId} ORDER BY m.created_at DESC LIMIT 1000`;
          const products=await sql`SELECT p.id,p.name,p.sku,COALESCE(i.stock,0) AS stock,COALESCE(i.min_stock,p.min_stock) AS min_stock,p.stock_mode,p.unit,COALESCE(i.average_cost,p.cost_price) AS cost_price FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name`;
          return send(res,200,{movements:rows,products});
        }
        if (module === 'recipes') {
          const rows=await sql`SELECT r.*,p.name AS product_name,COALESCE((SELECT json_agg(json_build_object('id',ri.id,'product_id',ri.product_id,'product_name',ip.name,'quantity',ri.quantity,'unit',ri.unit) ORDER BY ip.name) FROM app_recipe_ingredients ri JOIN app_products ip ON ip.business_id=ri.business_id AND ip.id=ri.product_id WHERE ri.business_id=r.business_id AND ri.recipe_id=r.id),'[]'::json) AS ingredients FROM app_recipes r LEFT JOIN app_products p ON p.business_id=r.business_id AND p.id=r.product_id WHERE r.business_id=${businessId} ORDER BY r.name LIMIT 1000`;
          const products=await sql`SELECT p.id,p.name,p.unit,COALESCE(i.average_cost,p.cost_price) AS cost_price,COALESCE(i.stock,0) AS stock FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.active=TRUE ORDER BY p.name`;
          return send(res,200,{recipes:rows,products});
        }
        if (module === 'production') {
          const rows=await sql`SELECT b.*,r.name AS recipe_name,p.name AS product_name FROM app_production_batches b LEFT JOIN app_recipes r ON r.business_id=b.business_id AND r.id=b.recipe_id LEFT JOIN app_products p ON p.business_id=b.business_id AND p.id=COALESCE(b.product_id,r.product_id) WHERE b.business_id=${businessId} AND b.branch_id=${branchId} ORDER BY b.created_at DESC LIMIT 500`;
          const recipes=await sql`SELECT id,name,product_id,yield_quantity FROM app_recipes WHERE business_id=${businessId} AND active=TRUE ORDER BY name`;
          return send(res,200,{batches:rows,recipes});
        }
        if (module === 'cash') {
          const [sessions,movements,expenses,policy]=await Promise.all([
            sql`SELECT s.*,t.mode,t.due_at,t.executed_at,t.counted_at,t.source,u.name AS closed_by_name,c.name AS counted_by_name FROM app_cash_sessions s LEFT JOIN app_cash_timers t ON t.session_id=s.id LEFT JOIN app_users u ON u.id=s.closed_by AND u.business_id=s.business_id LEFT JOIN app_users c ON c.id=t.counted_by AND c.business_id=s.business_id WHERE s.business_id=${businessId} AND s.branch_id=${branchId} ORDER BY s.opened_at DESC LIMIT 200`,
            sql`SELECT m.*,s.status AS session_status FROM app_cash_movements m JOIN app_cash_sessions s ON s.business_id=m.business_id AND s.id=m.cash_session_id WHERE m.business_id=${businessId} AND s.branch_id=${branchId} ORDER BY m.created_at DESC LIMIT 1000`,
            sql`SELECT e.*,m.cash_session_id,
                CASE WHEN e.reference LIKE 'ms-expense:%' THEN
                  CASE WHEN m.id IS NOT NULL THEN 'current' WHEN lower(e.payment_method)='efectivo' THEN 'historical' ELSE 'none' END
                  ELSE 'legacy' END AS cash_mode
              FROM app_financial_entries e LEFT JOIN app_cash_movements m ON m.business_id=e.business_id AND m.branch_id=e.branch_id AND m.id=e.id
              WHERE e.business_id=${businessId} AND e.branch_id=${branchId} AND e.entry_type='expense'
              ORDER BY COALESCE(e.paid_at,e.created_at) DESC,e.created_at DESC LIMIT 1000`,
            sql`SELECT cash_auto_open FROM app_business_config WHERE business_id=${businessId}`
          ]);
          return send(res,200,{sessions,movements,expenses,serverNow:Date.now(),canOperate:activeBranch.can_operate,branchName:activeBranch.name,branchId,cashAutoOpen:policy[0]?.cash_auto_open===true,canConfigureOpening:user.role==='admin'&&user.is_platform_admin!==true,accountingDate:businessExpenses.localDate(),activeBranchId:branchId,
            branches:branchRows.map(branch=>({id:branch.id,code:branch.code,name:branch.name}))});
        }
        if (module === 'reports') {
          const rows=await sql`SELECT to_char(months.month,'YYYY-MM') AS month,
            (SELECT COALESCE(SUM(s.total),0) FROM app_sales s WHERE s.business_id=${businessId} AND (${allBranches}::boolean OR s.branch_id=${branchId}) AND s.status='completed' AND date_trunc('month',s.created_at AT TIME ZONE 'America/Asuncion')=months.month) AS sales,
            (SELECT COALESCE(SUM(i.quantity*i.unit_cost),0) FROM app_sale_items i JOIN app_sales s ON s.business_id=i.business_id AND s.id=i.sale_id WHERE i.business_id=${businessId} AND (${allBranches}::boolean OR s.branch_id=${branchId}) AND (s.status='completed' OR (s.status='cancelled' AND EXISTS(SELECT 1 FROM app_delivery_events e JOIN app_delivery_orders o ON o.id=e.order_id AND o.business_id=e.business_id
              WHERE e.business_id=s.business_id AND o.branch_id=s.branch_id AND e.event_type='catalog_sale_reversed' AND e.details->>'saleId'=s.id::text AND e.details->'restock'='false'::jsonb))) AND date_trunc('month',s.created_at AT TIME ZONE 'America/Asuncion')=months.month) AS cost_of_goods,
            (SELECT COALESCE(SUM(e.amount),0) FROM app_financial_entries e WHERE e.business_id=${businessId} AND (${allBranches}::boolean OR e.branch_id=${branchId}) AND e.entry_type='expense' AND date_trunc('month',COALESCE(e.paid_at,e.created_at) AT TIME ZONE 'America/Asuncion')=months.month) AS expenses,
            (SELECT COALESCE(SUM(e.amount),0) FROM app_financial_entries e WHERE e.business_id=${businessId} AND (${allBranches}::boolean OR e.branch_id=${branchId}) AND e.entry_type='income' AND lower(e.category) NOT IN ('ventas','venta') AND date_trunc('month',COALESCE(e.paid_at,e.created_at) AT TIME ZONE 'America/Asuncion')=months.month) AS other_income,
            (SELECT COALESCE(SUM(s.total),0) FROM app_sales s WHERE s.business_id=${businessId} AND (${allBranches}::boolean OR s.branch_id=${branchId}) AND s.status='completed' AND date_trunc('month',s.created_at AT TIME ZONE 'America/Asuncion')=months.month)
              +(SELECT COALESCE(SUM(e.amount),0) FROM app_financial_entries e WHERE e.business_id=${businessId} AND (${allBranches}::boolean OR e.branch_id=${branchId}) AND e.entry_type='income' AND lower(e.category) NOT IN ('ventas','venta') AND date_trunc('month',COALESCE(e.paid_at,e.created_at) AT TIME ZONE 'America/Asuncion')=months.month)
              -(SELECT COALESCE(SUM(i.quantity*i.unit_cost),0) FROM app_sale_items i JOIN app_sales s ON s.business_id=i.business_id AND s.id=i.sale_id WHERE i.business_id=${businessId} AND (${allBranches}::boolean OR s.branch_id=${branchId}) AND (s.status='completed' OR (s.status='cancelled' AND EXISTS(SELECT 1 FROM app_delivery_events e JOIN app_delivery_orders o ON o.id=e.order_id AND o.business_id=e.business_id
              WHERE e.business_id=s.business_id AND o.branch_id=s.branch_id AND e.event_type='catalog_sale_reversed' AND e.details->>'saleId'=s.id::text AND e.details->'restock'='false'::jsonb))) AND date_trunc('month',s.created_at AT TIME ZONE 'America/Asuncion')=months.month)
              -(SELECT COALESCE(SUM(e.amount),0) FROM app_financial_entries e WHERE e.business_id=${businessId} AND (${allBranches}::boolean OR e.branch_id=${branchId}) AND e.entry_type='expense' AND date_trunc('month',COALESCE(e.paid_at,e.created_at) AT TIME ZONE 'America/Asuncion')=months.month) AS net_profit
            FROM generate_series(date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'America/Asuncion')-INTERVAL '11 months',date_trunc('month',CURRENT_TIMESTAMP AT TIME ZONE 'America/Asuncion'),INTERVAL '1 month') months(month) ORDER BY months.month`;
          return send(res,200,{months:rows,calculation:'Ventas + otros ingresos - costo histórico de productos vendidos - gastos registrados.'});
        }
      }
      if (req.method === 'POST') {
        if (!canAny(writePermissions[module])&&!(module==='delivery'&&can('delivery.waiter'))) return send(res,403,{error:'No tenés permiso para registrar cambios en este módulo.'});
        if(!manager&&!branchRows.find(row=>String(row.id)===String(branchId))?.can_operate)return send(res,403,{error:'Tenés acceso de consulta, pero no permiso para operar en esta sucursal.'});
        if (module === 'branches') {
          if(!manager)return send(res,403,{error:'Solo el dueño puede crear sucursales.'});
          const name=String(input.name||'').trim().slice(0,120);
          const code=String(input.code||'').trim().toUpperCase().replace(/[^A-Z0-9-]/g,'').slice(0,20);
          if(!name||!code)return send(res,400,{error:'Ingresá el nombre y el código de la sucursal.'});
          const rows=await sql`INSERT INTO app_branches(business_id,code,name,address,phone,manager_name,created_by)
            VALUES(${businessId},${code},${name},${String(input.address||'').trim().slice(0,250)||null}::text,
              ${String(input.phone||'').trim().slice(0,60)||null}::text,${String(input.managerName||'').trim().slice(0,120)||null}::text,${user.id})
            ON CONFLICT(business_id,code) DO NOTHING RETURNING *`;
          if(!rows.length)return send(res,409,{error:'Ya existe una sucursal con ese código.'});
          await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost)
            SELECT ${businessId},${rows[0].id},p.id,0,p.min_stock,GREATEST(COALESCE(p.cost_price,0),0) FROM app_products p WHERE p.business_id=${businessId}
            ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
          if(!manager)await sql`INSERT INTO app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate)
            VALUES(${businessId},${user.id},${rows[0].id},TRUE,TRUE) ON CONFLICT(business_id,user_id,branch_id) DO NOTHING`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            VALUES(${businessId},${user.id},'branch.created','branch',${rows[0].id}::text,jsonb_build_object('code',${code}::text,'name',${name}::text))`;
          return send(res,201,{branch:rows[0]});
        }
        if (module === 'delivery') {
          const raw=Array.isArray(input.items)?input.items:[];
          const roomTable=input.roomTable??null;
          const accountRequest=input.gastroAccountId==null||input.gastroAccountId===''?null:input.gastroAccountId;
          if(accountRequest!==null&&(!namedAccountsAllowed||input.fulfillment!=='local'||typeof accountRequest!=='string'||(accountRequest!=='new'&&!catalogOrders.UUID.test(accountRequest))||input.paymentMethod||input.phone||input.customerId||input.scheduledFor||input.deliveryLocation))return send(res,400,{error:'La cuenta abierta solo admite consumo en el local y sin cobro anticipado.'});
          if(roomTable!==null&&(!Number.isInteger(roomTable)||roomTable<1||roomTable>100||input.fulfillment!=='local'||user.is_platform_admin||!['restaurantes','cafeterias_bares'].includes(sector)))return send(res,400,{error:'Mesa inválida.'});
          if(!manager&&permissions['delivery.waiter']===true&&permissions['delivery.manage']!==true&&((!roomTable&&!accountRequest)||input.paymentMethod||input.customerId||input.discount||input.deliveryFeeOverride||input.scheduledFor||raw.some(i=>!i?.productId)))return send(res,403,{error:'El mozo solo puede registrar productos de la carta en una mesa o cuenta abierta.'});
          const requestedName=String(input.recipientName||'').trim();
          if(accountRequest&&(requestedName.length<2||requestedName.length>90||/[\u0000-\u001f\u007f-\u009f]/.test(requestedName)))return send(res,400,{error:'Ingresá el nombre del cliente (2 a 90 caracteres).'});
          const recipientName=accountRequest?requestedName:((roomTable?'Mesa '+roomTable+' · ':'')+(requestedName||(!roomTable&&input.fulfillment==='local'?'Consumidor final':''))).replace(/ · $/,'').slice(0,120);
          // Existing delivery clients can omit fulfillment; only explicit local/pickup
          // requests use the canonical address markers consumed by the order workflow.
          const fulfillment=input.fulfillment===undefined?'delivery':input.fulfillment;
          if(!['local','pickup','delivery'].includes(fulfillment))return send(res,400,{error:'Seleccioná una modalidad de pedido válida.'});
          const address=fulfillment==='local'?'Consumo en el local':fulfillment==='pickup'?'Retiro en el local':String(input.address||'').trim().slice(0,250);
          const phone=String(input.phone||'').trim().slice(0,60)||null;
          const customerId=String(input.customerId||'')||null;
          const idempotencyKey=String(input.idempotencyKey||'').trim().slice(0,128);
          const canOverrideDeliveryPrice=manager||permissions['delivery.price_override']===true;
          const canDiscountDelivery=manager||permissions['delivery.discount']===true;
          const deliveryFeeOverride=input.deliveryFeeOverride===true;
          const requestedDeliveryFee=input.deliveryFee===undefined||input.deliveryFee===null||input.deliveryFee===''?null:Number(input.deliveryFee);
          const discount=Number(input.discount??0);
          let deliveryPoint=null;
          if(Object.hasOwn(input,'deliveryLocation')){
            try{deliveryPoint=catalogOrders.normalizeDeliveryLocation(input.deliveryLocation);}
            catch(_){return send(res,400,{error:'La ubicación exacta del cliente no es válida.'});}
          }
          if(recipientName.length<2||/[\u0000-\u001f\u007f-\u009f]/.test(recipientName)||!address||raw.length<1||raw.length>40||idempotencyKey.length<8||
             (requestedDeliveryFee!==null&&(!Number.isSafeInteger(requestedDeliveryFee)||requestedDeliveryFee<0||requestedDeliveryFee>1000000))||
             (deliveryFeeOverride&&requestedDeliveryFee===null)||!Number.isFinite(discount)||discount<0)
            return send(res,400,{error:'Completá el nombre del cliente, la dirección si corresponde, los artículos y los importes.'});
          if(fulfillment!=='delivery'&&(deliveryFeeOverride||(requestedDeliveryFee!==null&&requestedDeliveryFee!==0)||deliveryPoint))
            return send(res,400,{error:'Los pedidos en el local o para retirar no llevan costo de envío ni ubicación de delivery.'});
          if(deliveryFeeOverride&&!canOverrideDeliveryPrice)
            return send(res,403,{error:'No tenés autorización para modificar el costo de envío.'});
          if(!deliveryFeeOverride&&requestedDeliveryFee!==null&&requestedDeliveryFee!==0)
            return send(res,400,{error:'El costo de envío debe calcularse automáticamente. Para ajustarlo, usá el control de ajuste manual autorizado.'});
          if(!canDiscountDelivery&&discount>0)
            return send(res,403,{error:'No tenés autorización para aplicar descuentos en pedidos.'});
          let deliveryFee=0,deliveryFeeSource=fulfillment==='delivery'?'automatic':'pickup',deliveryDistanceMeters=null;
          if(raw.some(item=>!item||typeof item!=='object'||Array.isArray(item)))return send(res,400,{error:'Revisá los artículos del pedido.'});
          const requestedItems=raw.map(item=>({
            product_id:String(item.productId||'')||null,
            description:String(item.description||'').trim().slice(0,160),
            quantity:Number(item.quantity),
            unit_price:Number(item.unitPrice),
            ...(Object.hasOwn(item,'selection')?{selection:item.selection}:{})
          }));
          if(requestedItems.some(item=>!item.description||!Number.isFinite(item.quantity)||item.quantity<=0||
             !Number.isFinite(item.unit_price)||item.unit_price<0||
             (item.product_id&&!/^[0-9a-f-]{36}$/i.test(item.product_id))))
            return send(res,400,{error:'Revisá los productos, cantidades y precios del pedido.'});
          const productIds=[...new Set(requestedItems.filter(x=>x.product_id).map(x=>x.product_id))];
          const products=productIds.length?await sql`SELECT id,name,sale_price,active FROM app_products WHERE business_id=${businessId}
            AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb))`:[];
          if(products.length!==productIds.length||products.some(product=>product.active!==true))
            return send(res,400,{error:'Uno o más productos no pertenecen a este negocio o están inactivos.'});
          const requestedDeliveryBranchId=String(input.branchId||'');
          if(requestedDeliveryBranchId&&!/^[0-9a-f-]{36}$/i.test(requestedDeliveryBranchId))return send(res,400,{error:'El identificador de la sucursal no es válido.'});
          const branch=requestedDeliveryBranchId
            ? await sql`SELECT id FROM app_branches WHERE id=${requestedDeliveryBranchId} AND business_id=${businessId} AND active=TRUE LIMIT 1`
            : await sql`SELECT id FROM app_branches WHERE business_id=${businessId} AND is_main=TRUE AND active=TRUE LIMIT 1`;
          if(!branch.length)return send(res,400,{error:'Seleccioná una sucursal activa para preparar el pedido.'});
          if((roomTable||accountRequest)&&String(branch[0].id)!==String(branchId))return send(res,403,{error:'Sucursal incorrecta.'});
          if(!manager&&!branchRows.some(item=>String(item.id)===String(branch[0].id)&&item.can_operate===true))return send(res,403,{error:'No tenés permiso para crear pedidos en esa sucursal.'});
          const productById=new Map(products.map(product=>[String(product.id),product]));
          // A POS selection is quoted using the same business/branch-scoped menu
          // shown in the private Carta. A cashier never needs a price-override grant.
          const hasSelections=requestedItems.some(item=>Object.hasOwn(item,'selection'));
          const menuSpecs=new Map();
          if(productIds.length&&user.is_platform_admin!==true){
            const configs=await sql`SELECT industry_key FROM app_business_config WHERE business_id=${businessId} LIMIT 1`;
            if(['restaurantes','cafeterias_bares'].includes(configs[0]?.industry_key)){
              let carta;
              try{
                const rows=await sql`SELECT public.app_private_carta(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${branch[0].id}::uuid,NULL::text) AS result`;
                carta=rows[0]?.result;
              }catch(error){
                if(error.code==='42883')return send(res,503,{code:'POS_MENU_MIGRATION',error:'La carta de Caja requiere la migración 164.'});
                throw error;
              }
              if(carta?.error==='forbidden')return send(res,403,{error:'No tenés acceso a la carta de esta sucursal.'});
              if(carta?.error==='unavailable'){
                if(hasSelections)return send(res,409,{error:'La carta gastronómica no está disponible. Actualizá el pedido.'});
              }else{
                if(!Array.isArray(carta?.products))return send(res,503,{error:'No se pudo verificar la carta. Intentá nuevamente.'});
                for(const detail of carta.products)if(productById.has(String(detail.id)))menuSpecs.set(String(detail.id),detail.menuSpec||null);
                if(productIds.some(id=>!menuSpecs.has(id)))return send(res,409,{error:'Un artículo ya no está disponible en la carta de esta sucursal.'});
              }
            }
          }
          let items;
          try{
            items=requestedItems.map(item=>{
              const selected=Object.hasOwn(item,'selection');
              if(!item.product_id){if(selected)return null;return canOverrideDeliveryPrice?item:null;}
              const product=productById.get(item.product_id);
              if(!product)return null;
              const spec=menuSpecs.get(item.product_id);
              if(selected){
                if(!spec)return null;
                const quoted=catalogMenu.quotePosLine(product,spec,item.selection,item.unit_price);
                return {...item,description:quoted.description,unit_price:quoted.unit_price,selection:quoted.selection};
              }
              if(spec&&(spec.sizes?.length||spec.groups?.some(group=>group.min>0))){
                const error=new Error('Elegí el tamaño y las opciones requeridas de '+product.name+' antes de registrar el pedido.');
                error.code='POS_MENU_SELECTION_REQUIRED';error.status=400;throw error;
              }
              const catalogPrice=Number(product.sale_price||0);
              if(!canOverrideDeliveryPrice&&item.unit_price!==catalogPrice)return null;
              return {...item,unit_price:canOverrideDeliveryPrice?item.unit_price:catalogPrice};
            });
          }catch(error){
            if(['MENU_INVALID','POS_MENU_PRICE_CHANGED','POS_MENU_DESCRIPTION_LONG','POS_MENU_SELECTION_REQUIRED'].includes(error.code))
              return send(res,error.status||400,{code:error.code,error:error.message});
            throw error;
          }
          if(items.some(item=>!item))
            return send(res,403,{error:'El precio del pedido debe coincidir con el catálogo. Solicitá autorización para modificarlo.'});
          if(customerId){
            if(!/^[0-9a-f-]{36}$/i.test(customerId))return send(res,400,{error:'El identificador del cliente no es válido.'});
            const customer=await sql`SELECT id FROM app_customers WHERE id=${customerId} AND business_id=${businessId} AND active=TRUE LIMIT 1`;
            if(!customer.length)return send(res,400,{error:'El cliente seleccionado no pertenece a este negocio o está inactivo.'});
          }
          let scheduledFor=null;
          if(input.scheduledFor){
            const parsed=new Date(input.scheduledFor);
            if(Number.isNaN(parsed.valueOf()))return send(res,400,{error:'La fecha programada no es válida.'});
            scheduledFor=parsed.toISOString();
          }
          const subtotal=items.reduce((sum,item)=>sum+item.quantity*item.unit_price,0);
          if(fulfillment==='delivery'){
            const allowedRows=await sql`SELECT public.app_catalog_internal_delivery_allowed(${businessId}::uuid,'delivery'::text) AS allowed`;
            if(allowedRows[0]?.allowed!==true)return send(res,409,{error:'El servicio de delivery está desactivado para este negocio.'});
            const configs=await sql`SELECT catalog_profile,catalog_delivery_fee FROM app_business_config WHERE business_id=${businessId} LIMIT 1`;
            if(!configs.length)return send(res,409,{error:'No se encontró la configuración de delivery del negocio.'});
            let quote;
            try{
              const quoteRows=await sql`SELECT public.app_catalog_checkout_delivery_quote(
                ${JSON.stringify(configs[0].catalog_profile||{})}::jsonb,
                ${Number(configs[0].catalog_delivery_fee||0)}::numeric,
                'delivery'::text,
                ${JSON.stringify(deliveryPoint)}::jsonb,
                ${subtotal}::numeric
              ) AS result`;
              quote=quoteRows[0]?.result||{state:'invalid'};
            }catch(error){
              if(error.code==='42883')return send(res,503,{error:'El cálculo de delivery requiere la migración 160.'});
              throw error;
            }
            deliveryDistanceMeters=Number.isSafeInteger(quote.distanceMeters)?quote.distanceMeters:null;
            if(quote.state==='unavailable')return send(res,409,{code:'DELIVERY_OUTSIDE_COVERAGE',error:'El destino está fuera de la cobertura configurada. No se registró el pedido.'});
            if(quote.state==='location_required')return send(res,409,{code:'DELIVERY_LOCATION_REQUIRED',error:'Marcá la ubicación exacta del cliente para calcular el costo de envío. No se usó Gs. 0.'});
            if(quote.state==='below_minimum')return send(res,409,{code:'DELIVERY_BELOW_MINIMUM',error:'El pedido no alcanza el subtotal mínimo para delivery.'});
            if(quote.state==='invalid')return send(res,409,{code:'DELIVERY_TARIFF_INVALID',error:'La tarifa de delivery tiene una configuración inválida. Revisá los datos del negocio.'});
            if(quote.state!=='quoted'&&!deliveryFeeOverride)
              return send(res,409,{code:quote.state==='manual'?'DELIVERY_MANUAL_REVIEW':'DELIVERY_CONFIGURATION_REQUIRED',
                error:quote.state==='manual'?'El destino requiere revisión manual. Solo personal autorizado puede ajustar el costo.':'La tarifa automática está desactivada o falta configurar el origen del negocio. No se calculó un costo de envío.'});
            if(deliveryFeeOverride){
              if(!canOverrideDeliveryPrice)return send(res,403,{error:'No tenés autorización para modificar el costo de envío.'});
              if(quote.state==='manual'||quote.state==='configuration_required'||quote.state==='quoted'){
                deliveryFee=requestedDeliveryFee;deliveryFeeSource='manual_override';
              }else return send(res,409,{error:'No se puede ajustar manualmente un destino rechazado por la cobertura.'});
            }else{
              if(quote.state!=='quoted')return send(res,409,{error:'No se pudo calcular el costo de delivery.'});
              deliveryFee=Number(quote.fee);deliveryFeeSource=quote.mode==='distance'?'automatic_distance':'automatic_fixed';
            }
          }else{
            deliveryFee=0;deliveryFeeSource='pickup';
          }
          if(discount>subtotal+deliveryFee)return send(res,400,{error:'El descuento no puede superar el subtotal más el envío.'});
          const total=subtotal+deliveryFee-discount;
          const orderNumber='PED-'+new Date().toISOString().slice(0,10).replace(/-/g,'')+'-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(4).toString('hex').toUpperCase();
          const itemJson=JSON.stringify(items);
          const orderId=crypto.randomUUID();
          const accountId=accountRequest==='new'?orderId:accountRequest;
          const accountFingerprint=accountRequest?crypto.createHash('sha256').update(JSON.stringify({accountRequest,...(roomTable!==null?{roomTable}:{}),recipientName,items,discount,notes:String(input.notes||'').trim().slice(0,1000)})).digest('hex'):null;
          if(accountRequest&&total<=0)return send(res,400,{error:'La comanda debe tener un importe mayor que cero.'});
          // The authenticated cashier has already authorized counter orders.
          // The public catalog and manual delivery continue to require confirmation.
          const confirmAtCounter=fulfillment==='local'||fulfillment==='pickup';
          // Child RLS policies read the parent table. A separate statement in
          // the same transaction makes that parent visible without bypassing RLS.
          let rows,links;
          try{[rows,,links]=await sql.transaction([
            sql`INSERT INTO app_delivery_orders(id,business_id,branch_id,customer_id,order_number,recipient_name,phone,address,
                delivery_latitude,delivery_longitude,scheduled_for,status,subtotal,delivery_fee,discount,total,payment_method,notes,created_by,idempotency_key,cashier_collectable)
              SELECT ${orderId},${businessId},${branch[0].id},${customerId},${orderNumber},${recipientName},${phone},${address},
                ${deliveryPoint?.latitude??null},${deliveryPoint?.longitude??null},${scheduledFor},
                CASE WHEN ${confirmAtCounter}::boolean AND EXISTS(SELECT 1 FROM app_business_config cfg WHERE cfg.business_id=${businessId} AND cfg.industry_key IN ('restaurantes','cafeterias_bares')) THEN 'confirmed' ELSE 'pending' END,
                ${subtotal},${deliveryFee},${discount},${total},
                ${String(input.paymentMethod||'').trim().slice(0,40)||null},${String(input.notes||'').trim().slice(0,1000)||null},
                ${user.id},${idempotencyKey},(${user.is_platform_admin!==true}::boolean AND public.app_catalog_internal_intake_entitled(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')}))
              WHERE public.app_catalog_internal_delivery_allowed(${businessId}::uuid,${fulfillment}::text)
                AND CASE WHEN ${roomTable}::numeric IS NULL THEN true ELSE public.app_room_action(${businessId}::uuid,${branchId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},jsonb_build_object('action','room_check','seat',${roomTable}::numeric,'accountId',${accountId}::uuid))->>'ok'='true' END
              ON CONFLICT(business_id,idempotency_key) DO NOTHING RETURNING *`,
            sql`WITH created AS (
              SELECT * FROM app_delivery_orders WHERE id=${orderId} AND business_id=${businessId} AND branch_id=${branch[0].id}
            ), item_rows AS (
              INSERT INTO app_delivery_order_items(business_id,order_id,product_id,description,quantity,unit_price,line_total)
              SELECT c.business_id,c.id,NULLIF(x.product_id,'')::uuid,x.description,x.quantity,x.unit_price,x.quantity*x.unit_price
              FROM created c CROSS JOIN jsonb_to_recordset(${itemJson}::jsonb) AS x(product_id text,description text,quantity numeric,unit_price numeric)
              RETURNING id
            ), event_row AS (
              INSERT INTO app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
              SELECT business_id,id,${user.id},'created',jsonb_build_object('roomTable',${roomTable}::numeric,'order_number',order_number,'total',total,'delivery_fee_source',${deliveryFeeSource}::text,'delivery_fee',${deliveryFee}::numeric,'delivery_distance_meters',${deliveryDistanceMeters}::numeric,'delivery_location_saved',${deliveryPoint!==null}::boolean)
              FROM created RETURNING id
            ), confirmation_row AS (
              INSERT INTO app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
              SELECT business_id,id,${user.id},'status_confirmed',jsonb_build_object('to','confirmed','source','local_cashier','automatic',true)
              FROM created WHERE status='confirmed' RETURNING id
            ) SELECT * FROM created`,
            ...(accountRequest?[sql`SELECT public.app_gastro_account_link(${businessId}::uuid,${branch[0].id}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},id,${accountId}::uuid,${recipientName},${accountFingerprint}) AS result FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branch[0].id} AND id=${orderId}::uuid`]:[])
          ]);}catch(error){
            if(accountRequest&&error.code==='MSGA1')return send(res,409,{error:'La cuenta cambió, se cerró o alcanzó su límite. Actualizá los pedidos.'});
            if(accountRequest&&error.code==='42501')return send(res,403,{error:'No tenés permiso para agregar consumos en esa cuenta.'});
            if(accountRequest&&error.code==='42883')return send(res,503,{error:'Las cuentas abiertas todavía no están habilitadas.'});
            throw error;
          }
          if(!rows.length){
            const existing=await sql`SELECT *, (SELECT e.details FROM app_delivery_events e WHERE e.business_id=app_delivery_orders.business_id AND e.order_id=app_delivery_orders.id AND e.event_type='gastro_account_round' LIMIT 1) AS gastro_round FROM app_delivery_orders WHERE business_id=${businessId} AND branch_id=${branch[0].id} AND idempotency_key=${idempotencyKey} LIMIT 1`;
            if(!existing.length&&roomTable)return send(res,409,{error:'Mesa no disponible. Verificá el número o marcá la llegada de la reserva en Caja.'});
            if(!existing.length)return send(res,409,{error:'La modalidad no está disponible o el pedido no se pudo registrar. Actualizá la pantalla e intentá nuevamente.'});
            if(Number(existing[0].total)!==total||existing[0].recipient_name!==recipientName||existing[0].address!==address)
              return send(res,409,{error:'La clave de envío ya fue utilizada para otro pedido. Actualizá el formulario e intentá nuevamente.'});
            const linked=existing[0].gastro_round;
            if(accountRequest?(!linked||linked.fingerprint!==accountFingerprint||linked.accountId!==(accountRequest==='new'?String(existing[0].id):accountRequest)):!!linked)return send(res,409,{error:'La clave de envío ya fue utilizada para otra cuenta.'});
            const {gastro_round,...order}=existing[0];
            return send(res,200,{order,duplicate:true,...(linked?{accountId:linked.accountId,round:linked.round}:{})});
          }
          return send(res,201,{order:rows[0],...(accountRequest?{accountId:links?.[0]?.result?.accountId,round:links?.[0]?.result?.round}:{})});
        }
        if (module === 'products') {
          const name=String(input.name||'').trim().slice(0,120),sku=String(input.sku||'').trim().slice(0,60)||null;
          const salePrice=Number(input.salePrice??0),costPrice=Number(input.costPrice??0),minStock=Number(input.minStock??0);
          if(!name||![salePrice,costPrice,minStock].every(Number.isFinite)||salePrice<0||costPrice<0||minStock<0)return send(res,400,{error:'Datos del producto no válidos.'});
          const rows=await sql`INSERT INTO app_products(business_id,sku,name,category,unit,sale_price,cost_price,stock,min_stock) VALUES(${businessId},${sku},${name},${String(input.category||'').trim().slice(0,80)||null},${String(input.unit||'unidad').trim().slice(0,24)},${salePrice},${costPrice},0,${minStock}) RETURNING *`;
          await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) SELECT ${businessId},b.id,${rows[0].id},0,${minStock},${costPrice} FROM app_branches b WHERE b.business_id=${businessId} AND b.active=TRUE AND (${manager}::boolean OR b.id=${branchId}) ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
          return send(res,201,{product:rows[0]});
        }
        if (module === 'customers') {
          const name=String(input.name||'').trim().slice(0,120);if(!name)return send(res,400,{error:'Ingresá el nombre del cliente.'});
          const rows=await sql`INSERT INTO app_customers(business_id,name,last_name,document,phone,email,address,notes) VALUES(${businessId},${name},${String(input.lastName||'').trim().slice(0,100)||''},${String(input.document||'').trim().slice(0,40)||null},${String(input.phone||'').trim().slice(0,60)||null},${String(input.email||'').trim().slice(0,254)||null},${String(input.address||'').trim().slice(0,250)||null},${String(input.notes||'').trim().slice(0,1000)||null}) RETURNING *`;
          return send(res,201,{customer:rows[0]});
        }
        if (module === 'suppliers') {
          const name=String(input.name||'').trim().slice(0,120);if(!name)return send(res,400,{error:'Ingresá el nombre del proveedor.'});
          const rows=await sql`INSERT INTO app_suppliers(business_id,name,ruc,phone,email,address,notes) VALUES(${businessId},${name},${String(input.ruc||'').trim().slice(0,40)||null},${String(input.phone||'').trim().slice(0,60)||null},${String(input.email||'').trim().slice(0,254)||null},${String(input.address||'').trim().slice(0,250)||null},${String(input.notes||'').trim().slice(0,1000)||null}) RETURNING *`;
          return send(res,201,{supplier:rows[0]});
        }
        if (module === 'inventory') {
          const productId=String(input.productId||''),type=String(input.movementType||''),quantity=Number(input.quantity),unitCost=Number(input.unitCost||0);
          if(!/^[0-9a-f-]{36}$/i.test(productId)||!['entry','exit','adjustment','waste'].includes(type)||!Number.isFinite(quantity)||quantity<0||(type!=='adjustment'&&quantity===0)||!Number.isFinite(unitCost)||unitCost<0)return send(res,400,{error:'Datos de movimiento de inventario no válidos.'});
          await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) SELECT ${businessId},${branchId},p.id,0,p.min_stock,GREATEST(COALESCE(p.cost_price,0),0) FROM app_products p WHERE p.business_id=${businessId} AND p.id=${productId} ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
          const rows=await sql`WITH locked AS MATERIALIZED (
              SELECT i.product_id AS id,i.stock,i.average_cost AS cost_price FROM app_branch_inventory i JOIN app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.product_id=${productId} AND i.business_id=${businessId} AND i.branch_id=${branchId} FOR UPDATE OF i
            ), calculated AS (
              SELECT id,stock AS old_stock,
                CASE WHEN ${type}='entry' THEN stock+${quantity}
                     WHEN ${type}='adjustment' THEN ${quantity}
                     ELSE stock-${quantity} END AS new_stock,
                CASE WHEN ${type}='adjustment' THEN ABS(${quantity}-stock) ELSE ${quantity} END AS movement_quantity
              FROM locked
            ), changed AS (
              UPDATE app_branch_inventory p SET stock=c.new_stock,
                average_cost=CASE WHEN (${type}='entry' OR (${type}='adjustment' AND c.new_stock>c.old_stock)) AND c.new_stock>0
                  THEN ((p.stock*p.average_cost)+(c.movement_quantity*${unitCost}))/c.new_stock ELSE p.average_cost END,
                updated_at=NOW()
              FROM calculated c
              WHERE p.product_id=c.id AND p.business_id=${businessId} AND p.branch_id=${branchId} AND c.new_stock>=0 AND c.movement_quantity>0
                AND (${type} NOT IN ('exit','waste') OR c.old_stock>=${quantity})
              RETURNING p.product_id AS id,p.stock
            ), movement AS (
              INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,notes,actor_user_id)
              SELECT ${businessId},${branchId},c.id,${type},c.movement_quantity,${unitCost},${String(input.reference||'').slice(0,120)||null},
                ${String(input.notes||'').slice(0,1000)||null},${user.id}
              FROM calculated c JOIN changed ch ON ch.id=c.id RETURNING *
            )
            SELECT movement.*,changed.stock FROM movement JOIN changed ON changed.id=movement.product_id`;
          if(!rows.length){
            const exists=await sql`SELECT id FROM app_products WHERE id=${productId} AND business_id=${businessId} LIMIT 1`;
            if(!exists.length)return send(res,404,{error:'Producto no encontrado en este negocio.'});
            return send(res,409,{error:'No se pudo aplicar el movimiento: verificá el stock disponible y que el ajuste cambie las existencias.'});
          }
          return send(res,201,{movement:rows[0],stock:Number(rows[0].stock)});
        }
        if (module === 'sales') {
          const draft=input.action==='quote',convert=input.action==='convert_quote';
          const queued=input.offline;
          const onlineId=input.idempotencyKey;
          const verifyOnly=input.action==='verify_sale';
          if(input.action&&!draft&&!convert&&!verifyOnly&&input.action!=='create')return send(res,400,{error:'Acción de venta inválida.'});
          if(onlineId!==undefined&&(!catalogOrders.V4.test(String(onlineId))||typeof onlineId!=='string'||queued||draft||convert))
            return send(res,400,{error:'Identificador de venta inválido.'});
          if(verifyOnly&&!onlineId)return send(res,400,{error:'Identificador de venta inválido.'});
          const linkedLoyalty=input.loyaltyCode!==undefined;
          if(linkedLoyalty&&(draft||convert||verifyOnly||(!queued&&!onlineId)||!require('../lib/loyalty-cards').code(input.loyaltyCode)))
            return send(res,400,{error:'Vinculá una tarjeta válida solamente al registrar una venta.'});
          const loyaltyReceipt=async(id,number)=>linkedLoyalty?{loyalty:await require('../lib/loyalty-cards').creditCompletedSale({sql,user,saleId:id,saleNumber:number,cardCode:input.loyaltyCode})}:{};
          const retryId=queued?.id||onlineId;
          let retryNumber=null;
          const findReceipt=async()=>retryId?(await sql`SELECT sale_number,status,subtotal,discount,total FROM app_sales WHERE business_id=${businessId} AND branch_id=${branchId} AND actor_user_id=${user.id} AND id=${retryId}`)[0]:null;
          const receiptResult=async past=>{
            if(past.sale_number!==retryNumber||past.status!=='completed')
              return send(res,409,{code:'SALE_RETRY_CONFLICT',error:'Verificá la venta ya registrada. No se creó otro cobro.'});
            return send(res,200,{saleId:retryId,saleNumber:past.sale_number,subtotal:Number(past.subtotal),discount:Number(past.discount),total:Number(past.total),duplicate:true,...await loyaltyReceipt(retryId,past.sale_number)});
          };
          if(verifyOnly){
            const past=await findReceipt();
            if(!past||!/^VTA-(?:MX-)?ON-[0-9A-F]{32}$/.test(past.sale_number))return send(res,200,{saleId:onlineId,status:'unconfirmed'});
            return send(res,200,{saleId:onlineId,saleNumber:past.sale_number,status:past.status,total:Number(past.total)});
          }
          if(queued){
            if(input.action||queued.actor!==user.id||queued.branch!==branchId||queued.business!==businessId||!cashLicensed||!catalogOrders.V4.test(queued.id)||!catalogOrders.UUID.test(queued.session)||!Number.isSafeInteger(queued.time))return send(res,400,{error:'Verificá la cuenta y la sucursal de la venta pendiente.'});
            // Preserve the number/hash used by older offline clients.
            retryNumber=(input.paymentMethod==='Mixto'?'VTA-MX-':'VTA-')+'OFF-'+crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0,24).toUpperCase();
          }else if(onlineId){
            // Canonical key ordering makes a semantically identical JSON retry stable.
            const canonical=value=>value&&typeof value==='object'?(Array.isArray(value)?value.map(canonical):Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])]))):value;
            retryNumber=(String(input.paymentMethod||'Efectivo').trim()==='Mixto'?'VTA-MX-':'VTA-')+'ON-'+crypto.createHash('sha256').update(JSON.stringify(canonical(input))).digest('hex').slice(0,32).toUpperCase();
          }
          if(retryId){
            const past=await findReceipt();
            if(past)return receiptResult(past);
          }
          if(queued){
            const [session]=await sql`SELECT id FROM app_cash_sessions WHERE id=${queued.session} AND business_id=${businessId} AND branch_id=${branchId} AND status='open'`;
            if(!session)return send(res,409,{error:'El turno original está cerrado. Revisá la venta pendiente con el dueño.'});
          }
          if((draft||convert)&&!can('sales.view'))return send(res,403,{error:'Para presupuestar necesitás acceso al historial de ventas.'});
          let quote=null;
          if(convert){
            if(!catalogOrders.UUID.test(String(input.quoteId||'')))return send(res,400,{error:'Presupuesto inválido.'});
            const found=await sql`SELECT s.id,s.customer_id,s.discount,s.total,s.sale_number,s.notes,
              (SELECT json_agg(json_build_object('productId',i.product_id,'description',i.description,'quantity',i.quantity,'unitPrice',i.unit_price) ORDER BY i.id)
                FROM app_sale_items i WHERE i.business_id=s.business_id AND i.sale_id=s.id) AS items
              FROM app_sales s WHERE s.id=${input.quoteId} AND s.business_id=${businessId} AND s.branch_id=${branchId} AND s.status='draft' AND s.sale_number LIKE 'PRE-%'`;
            quote=found[0];
            if(!quote)return send(res,409,{error:'El presupuesto ya se convirtió o no está disponible en esta sucursal.'});
          }
          const source=quote||input;
          const raw=Array.isArray(source.items)?source.items:[];if(!raw.length||raw.length>100)return send(res,400,{error:'Agregá entre 1 y 100 artículos a la venta.'});
          const canOverrideSalePrice=manager||permissions['sales.price_override']===true;
          const canDiscountSale=manager||permissions['sales.discount']===true;
          const requestedItems=raw.map(item=>({product_id:item.productId?String(item.productId):null,description:String(item.description||'').trim().slice(0,160),quantity:Number(item.quantity),unit_price:Number(item.unitPrice)}));
          if(requestedItems.some(item=>!item.description||!Number.isFinite(item.quantity)||item.quantity<=0||!Number.isFinite(item.unit_price)||item.unit_price<0||(item.product_id&&!/^[0-9a-f-]{36}$/i.test(item.product_id))))return send(res,400,{error:'Hay artículos con descripción, cantidad o precio no válidos.'});
          const productIds=[...new Set(requestedItems.filter(item=>item.product_id).map(item=>item.product_id))];
          if(!draft&&productIds.length)await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) SELECT ${businessId},${branchId},p.id,0,p.min_stock,GREATEST(COALESCE(p.cost_price,0),0) FROM app_products p WHERE p.business_id=${businessId} AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb)) ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
          const products=productIds.length?await sql`SELECT p.id,p.name,COALESCE(i.stock,0) AS stock,COALESCE(i.average_cost,p.cost_price) AS cost_price,p.sale_price,p.active,p.stock_mode FROM app_products p LEFT JOIN app_branch_inventory i ON i.business_id=p.business_id AND i.product_id=p.id AND i.branch_id=${branchId} WHERE p.business_id=${businessId} AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb))`:[];
          if(products.length!==productIds.length||products.some(product=>product.active!==true))return send(res,400,{error:'Uno o más productos no pertenecen a este negocio o están inactivos.'});
          const byId=new Map(products.map(product=>[String(product.id),product]));
          const quantityPrice=new Map();
          if(productIds.length&&['ferreterias','distribuidoras','comercios_generales','otro_rubro'].includes(typeof sector==='string'?sector:'')){
            const rules=await sql`SELECT product_id,body FROM app_sector_entries WHERE business_id=${businessId} AND branch_id=${branchId} AND sector=${sector} AND (kind='terms' OR (kind='account' AND body->>'customer'=${String((quote?quote.customer_id:input.customerId)||'')})) AND status='active' ORDER BY (kind='account')`;
            for(const rule of rules)quantityPrice.set(String(rule.product_id),rule.body);
          }
          const items=requestedItems.map(item=>{
            if(!item.product_id)return canOverrideSalePrice?item:null;
            const product=byId.get(item.product_id);
            if(!product)return null;
            const rule=quantityPrice.get(item.product_id);
            const catalogPrice=rule&&item.quantity>=Number(rule.minimum)?Number(rule.price):Number(product.sale_price||0);
            if(!canOverrideSalePrice&&item.unit_price!==catalogPrice)return null;
            return {...item,description:queued?product.name:item.description,unit_price:canOverrideSalePrice?item.unit_price:catalogPrice};
          });
          if(items.some(item=>!item))return send(res,403,{error:'El precio de venta debe coincidir con el catálogo. Solicitá autorización para modificarlo.'});
          const required=new Map();for(const item of items)if(item.product_id)required.set(item.product_id,(required.get(item.product_id)||0)+item.quantity);
          if(!draft)for(const [id,qty] of required){if(byId.get(id).stock_mode!=='unlimited'&&Number(byId.get(id).stock||0)<qty){if(retryId){const past=await findReceipt();if(past)return receiptResult(past);}return send(res,409,{error:'Existencias insuficientes para '+byId.get(id).name+'.'});}}
          const customerId=String((quote?quote.customer_id:input.customerId)||'')||null;
          const consumer=require('../lib/sale-consumer');
          let consumerName='';
          try{consumerName=quote?consumer.unpack(quote.notes).name:consumer.normalizeName(input.consumerName);}catch(error){return send(res,400,{error:error.message});}
          if(customerId&&consumerName)return send(res,400,{error:'Elegí una ficha de cliente o un nombre ocasional, no ambos.'});
          const saleNotes=consumer.pack(consumerName,convert?'Presupuesto '+quote.sale_number:input.notes);
          if(customerId){const customer=await sql`SELECT id FROM app_customers WHERE id=${customerId} AND business_id=${businessId} AND active=TRUE LIMIT 1`;if(!customer.length)return send(res,400,{error:'El cliente no pertenece a este negocio o está inactivo.'});}
          const payload=items.map(item=>({...item,unit_cost:item.product_id?Number(byId.get(item.product_id).cost_price||0):0}));
          const subtotal=items.reduce((sum,item)=>sum+item.quantity*item.unit_price,0),discount=Number(source.discount??0);
          if(!Number.isFinite(discount)||discount<0||discount>subtotal)return send(res,400,{error:'El descuento no puede superar el subtotal.'});
          if(!canDiscountSale&&discount>0)return send(res,403,{error:'No tenés autorización para aplicar descuentos en ventas.'});
          const total=subtotal-discount;
          if(!Number.isFinite(total)||total<0||quote&&Math.abs(Number(quote.total)-total)>0.001)return send(res,409,{error:'Revisá el total de la operación.'});
          const paymentMethod=String(input.paymentMethod||'Efectivo').trim().slice(0,40);
          const mixed=!draft&&paymentMethod==='Mixto',cashAmount=mixed?input.cashAmount:total;
          if(!draft&&(!paymentMethod||paymentMethod.toLowerCase()==='mixto'&&!mixed))return send(res,400,{error:'Revisá el medio de pago.'});
          if(mixed&&(!Number.isSafeInteger(total)||!Number.isSafeInteger(cashAmount)||!Number.isSafeInteger(input.transferAmount)||cashAmount<=0||input.transferAmount<=0||cashAmount+input.transferAmount!==total))
            return send(res,400,{error:'Efectivo y transferencia deben ser positivos y sumar el total exacto en guaraníes.'});
          if(mixed&&!cashLicensed)return send(res,403,{error:'El pago combinado requiere Caja habilitada.'});
          const saleNumber=(draft?'PRE-':mixed?'VTA-MX-':'VTA-')+(retryNumber?retryNumber.slice(mixed?7:4):Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(6).toString('hex').toUpperCase());
          const payloadJson=JSON.stringify(payload);
          const saleId=quote?.id||retryId||crypto.randomUUID();
          if(draft){
            await sql.transaction([
              sql`INSERT INTO app_sales(id,business_id,branch_id,customer_id,sale_number,status,subtotal,discount,total,actor_user_id,notes)
                VALUES(${saleId},${businessId},${branchId},${customerId},${saleNumber},'draft',${subtotal},${discount},${total},${user.id},${saleNotes})`,
              sql`INSERT INTO app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total,inventory_tracked)
                SELECT ${businessId},${saleId},x.product_id,x.description,x.quantity,x.unit_price,x.unit_cost,x.quantity*x.unit_price,false
                FROM jsonb_to_recordset(${payloadJson}::jsonb) AS x(product_id uuid,description text,quantity numeric,unit_price numeric,unit_cost numeric)`
            ]);
            return send(res,201,{quoteId:saleId,quoteNumber:saleNumber,total});
          }
          const cashMethod=mixed?'Efectivo':paymentMethod;
          // Converting updates a draft, so the insert-only cash-day trigger does not run.
          const resolveSession=mixed||(convert&&cashLicensed&&total>0&&['efectivo','cash'].includes(paymentMethod.toLowerCase()));
          // Keep the stock locks until items, inventory and cash are committed.
          // Child policies must see a parent inserted by an earlier statement.
          // The transaction-local guard proves this transaction wrote the parent:
          // a retry whose stock check fails must never reuse an existing parent.
          let rows;
          try{[rows]=await sql.transaction([
            sql`WITH locked_policy AS MATERIALIZED (
              SELECT id,stock_mode,active FROM app_products WHERE business_id=${businessId} AND id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb)) ORDER BY id FOR SHARE
            ), locked_products AS MATERIALIZED (
              SELECT i.product_id AS id,i.stock,p.stock_mode,p.active FROM app_branch_inventory i JOIN locked_policy p ON p.id=i.product_id WHERE i.business_id=${businessId} AND i.branch_id=${branchId} ORDER BY i.product_id FOR UPDATE OF i
            ), stock_check AS (
              SELECT NOT EXISTS (SELECT 1 FROM (SELECT x.product_id::uuid AS product_id,SUM(x.quantity) AS quantity FROM jsonb_to_recordset(${payloadJson}::jsonb) AS x(product_id text,quantity numeric) WHERE x.product_id IS NOT NULL GROUP BY x.product_id) requested
                LEFT JOIN locked_products lp ON lp.id=requested.product_id WHERE lp.id IS NULL OR lp.active IS DISTINCT FROM true OR (lp.stock_mode<>'unlimited' AND lp.stock<requested.quantity)) AS ok
            ), converted AS (
              UPDATE app_sales SET status='completed',notes=${saleNotes},sale_number=${saleNumber},
                actor_user_id=${user.id},payment_method=${paymentMethod},created_at=NOW()
              WHERE ${convert}::boolean AND id=${saleId} AND business_id=${businessId} AND branch_id=${branchId}
                AND status='draft' AND sale_number=${quote?.sale_number||null} AND (SELECT ok FROM stock_check)
              RETURNING id
            ), sale AS (
              INSERT INTO app_sales(id,business_id,branch_id,customer_id,sale_number,status,subtotal,discount,total,payment_method,notes,actor_user_id)
              SELECT ${saleId},${businessId},${branchId},${customerId},${saleNumber},'completed',${subtotal},${discount},${total},${paymentMethod},${saleNotes},${user.id} FROM stock_check WHERE ok AND NOT ${convert}::boolean
              AND (${queued?.session||null}::uuid IS NULL OR EXISTS(SELECT 1 FROM app_cash_sessions cs LEFT JOIN app_cash_timers t ON t.session_id=cs.id
                WHERE cs.id=${queued?.session||null}::uuid AND cs.business_id=${businessId} AND cs.branch_id=${branchId} AND cs.status='open' AND (t.mode IS DISTINCT FROM 'auto' OR t.due_at>clock_timestamp()) FOR UPDATE OF cs)) RETURNING id
            ) SELECT COALESCE(sale.id,converted.id) AS id,stock_check.ok,
              set_config('app.sale_write_id',COALESCE(COALESCE(sale.id,converted.id)::text,''),true) AS write_guard FROM stock_check LEFT JOIN sale ON TRUE LEFT JOIN converted ON TRUE`,
            ...(convert?[sql`DELETE FROM app_sale_items i USING app_sales s WHERE i.sale_id=s.id AND i.business_id=s.business_id
              AND s.business_id=${businessId} AND s.branch_id=${branchId} AND s.id=${saleId} AND s.sale_number=${saleNumber} AND s.id::text=current_setting('app.sale_write_id',true)`]:[]),
            sql`WITH sale AS (
              SELECT id FROM app_sales WHERE id=${saleId} AND business_id=${businessId} AND branch_id=${branchId} AND sale_number=${saleNumber} AND id::text=current_setting('app.sale_write_id',true)
            ), locked_cash AS MATERIALIZED (
              SELECT public.app_cash_day_session(${businessId}::uuid,${branchId}::uuid,true) AS id FROM sale WHERE ${resolveSession}::boolean
              ), ordinary_cash AS MATERIALIZED (
              SELECT cs.id FROM app_cash_sessions cs
              WHERE cs.business_id=${businessId} AND cs.branch_id=${branchId} AND cs.status='open'
                AND NOT ${resolveSession}::boolean AND lower(COALESCE(${paymentMethod},'')) IN ('efectivo','cash') AND ${total}::numeric>0 FOR UPDATE OF cs
              
            ), item_rows AS (
              INSERT INTO app_sale_items(business_id,sale_id,product_id,description,quantity,unit_price,unit_cost,line_total,inventory_tracked)
              SELECT ${businessId},sale.id,NULLIF(x.product_id,'')::uuid,x.description,x.quantity,x.unit_price,x.unit_cost,x.quantity*x.unit_price,COALESCE(p.stock_mode='limited',false)
              FROM sale CROSS JOIN jsonb_to_recordset(${payloadJson}::jsonb) AS x(product_id text,description text,quantity numeric,unit_price numeric,unit_cost numeric)
              LEFT JOIN app_products p ON p.business_id=${businessId} AND p.id=NULLIF(x.product_id,'')::uuid
              RETURNING product_id,quantity,unit_cost,inventory_tracked
            ), stock AS (
              UPDATE app_branch_inventory p SET stock=p.stock-i.quantity,updated_at=NOW() FROM (SELECT product_id,SUM(quantity) AS quantity FROM item_rows WHERE product_id IS NOT NULL AND inventory_tracked GROUP BY product_id) i
              WHERE i.product_id=p.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} RETURNING p.product_id
            ), movement AS (
              INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
              SELECT ${businessId},${branchId},i.product_id,'exit',i.quantity,i.unit_cost,${saleNumber},${user.id}
              FROM item_rows i WHERE i.product_id IS NOT NULL AND i.inventory_tracked RETURNING id
            ), cash AS (
              INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
              SELECT ${businessId},${branchId},cs.id,'income','Ventas','Venta '||${saleNumber},${cashAmount},${cashMethod},${saleNumber},${user.id}
              FROM sale CROSS JOIN (SELECT id FROM locked_cash UNION ALL SELECT id FROM ordinary_cash) cs
              WHERE lower(COALESCE(${cashMethod},'')) IN ('efectivo','cash') AND ${total}::numeric > 0 RETURNING id
            )
            SELECT sale.id FROM sale`
          ]);}catch(error){
            // Concurrent requests can collide on the primary/unique key. The
            // failed transaction has rolled back before looking up its receipt.
            if(retryId){const past=await findReceipt();if(past)return receiptResult(past);}
            throw error;
          }
          if(!rows[0]?.id&&retryId){const past=await findReceipt();if(past)return receiptResult(past);}
          if(!rows[0]?.id)return send(res,409,{error:convert?'Actualizá las existencias y verificá si el presupuesto ya fue convertido.':'El stock cambió o es insuficiente para la venta.'});
          return send(res,201,{saleId:rows[0].id,saleNumber,subtotal,discount,total,...await loyaltyReceipt(rows[0].id,saleNumber)});
        }
        if (module === 'purchases') {
          const raw=Array.isArray(input.items)?input.items:[];if(!raw.length||raw.length>100)return send(res,400,{error:'Agregá entre 1 y 100 artículos a la compra.'});
          const items=raw.map(item=>({product_id:item.productId?String(item.productId):null,description:String(item.description||'').trim().slice(0,160),quantity:Number(item.quantity),unit_cost:Number(item.unitCost)}));
          if(items.some(item=>!item.description||!Number.isFinite(item.quantity)||item.quantity<=0||!Number.isFinite(item.unit_cost)||item.unit_cost<0))return send(res,400,{error:'Hay artículos con descripción, cantidad o costo no válidos.'});
          const supplierId=String(input.supplierId||'')||null;
          if(supplierId){const supplier=await sql`SELECT id FROM app_suppliers WHERE id=${supplierId} AND business_id=${businessId} AND active=TRUE LIMIT 1`;if(!supplier.length)return send(res,400,{error:'El proveedor no pertenece a este negocio o está inactivo.'});}
          const productIds=[...new Set(items.filter(item=>item.product_id).map(item=>item.product_id))];
          if(productIds.length)await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) SELECT ${businessId},${branchId},p.id,0,p.min_stock,GREATEST(COALESCE(p.cost_price,0),0) FROM app_products p WHERE p.business_id=${businessId} AND p.id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb)) ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
          const subtotal=items.reduce((sum,item)=>sum+item.quantity*item.unit_cost,0),purchaseNumber=String(input.documentNumber||'').trim().slice(0,80)||('COMP-'+Date.now().toString(36).toUpperCase());
          const payload=JSON.stringify(items);
          const purchaseId=crypto.randomUUID();
          const [rows]=await sql.transaction([
            sql`INSERT INTO app_purchases(id,business_id,branch_id,supplier_id,document_number,status,subtotal,total,due_date,notes,actor_user_id)
              VALUES(${purchaseId},${businessId},${branchId},${supplierId},${purchaseNumber},'received',${subtotal},${subtotal},NULLIF(${String(input.dueDate||'')},'')::date,${String(input.notes||'').slice(0,1000)||null},${user.id}) RETURNING id`,
            sql`WITH purchase AS (
              SELECT id FROM app_purchases WHERE id=${purchaseId} AND business_id=${businessId} AND branch_id=${branchId}
            ), item_rows AS (
              INSERT INTO app_purchase_items(business_id,purchase_id,product_id,description,quantity,unit_cost,line_total)
              SELECT ${businessId},purchase.id,NULLIF(x.product_id,'')::uuid,x.description,x.quantity,x.unit_cost,x.quantity*x.unit_cost
              FROM purchase CROSS JOIN jsonb_to_recordset(${payload}::jsonb) AS x(product_id text,description text,quantity numeric,unit_cost numeric)
              RETURNING product_id,quantity,unit_cost
            ), stock AS (
              UPDATE app_branch_inventory p SET stock=p.stock+i.quantity,
                average_cost=CASE WHEN p.stock+i.quantity>0 THEN ((p.stock*p.average_cost)+(i.quantity*i.unit_cost))/(p.stock+i.quantity) ELSE p.average_cost END,
                updated_at=NOW()
              FROM (SELECT product_id,SUM(quantity) AS quantity,SUM(quantity*unit_cost)/NULLIF(SUM(quantity),0) AS unit_cost FROM item_rows WHERE product_id IS NOT NULL GROUP BY product_id) i
              WHERE i.product_id=p.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} RETURNING p.product_id
            ), movement AS (
              INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
              SELECT ${businessId},${branchId},i.product_id,'entry',i.quantity,i.unit_cost,${purchaseNumber},${user.id}
              FROM item_rows i WHERE i.product_id IS NOT NULL RETURNING id
            )
            SELECT purchase.id FROM purchase`
          ]);
          if(!rows.length)return send(res,409,{error:'No se pudo registrar la compra.'});
          return send(res,201,{purchaseId:rows[0].id,documentNumber:purchaseNumber,total:subtotal});
        }
        if (module === 'recipes') {
          const name=String(input.name||'').trim().slice(0,120),yieldQuantity=Number(input.yieldQuantity||1),ingredients=Array.isArray(input.ingredients)?input.ingredients:[];
          if(!name||!Number.isFinite(yieldQuantity)||yieldQuantity<=0||!ingredients.length)return send(res,400,{error:'Completá el nombre, rendimiento e ingredientes de la receta.'});
          const normalized=ingredients.map(item=>({product_id:String(item.productId||''),quantity:Number(item.quantity),unit:String(item.unit||'unidad').slice(0,24)}));
          if(normalized.some(item=>!item.product_id||!Number.isFinite(item.quantity)||item.quantity<=0))return send(res,400,{error:'Hay ingredientes no válidos.'});
          const productId=String(input.productId||'')||null,recipeId=crypto.randomUUID();
          const rows=await sql`WITH recipe AS (
              INSERT INTO app_recipes(id,business_id,product_id,name,yield_quantity,instructions)
              VALUES(${recipeId},${businessId},${productId},${name},${yieldQuantity},${String(input.instructions||'').slice(0,3000)||null}) RETURNING id
            ), ingredients AS (
              INSERT INTO app_recipe_ingredients(business_id,recipe_id,product_id,quantity,unit)
              SELECT ${businessId},recipe.id,x.product_id::uuid,x.quantity,x.unit
              FROM recipe CROSS JOIN jsonb_to_recordset(${JSON.stringify(normalized)}::jsonb) AS x(product_id text,quantity numeric,unit text)
              RETURNING id
            )
            SELECT recipe.id FROM recipe`;
          return send(res,201,{recipeId:rows[0].id});
        }
        if (module === 'production') {
          const recipeId=String(input.recipeId||'')||null,productId=String(input.productId||'')||null,planned=Number(input.plannedQuantity);
          if(!Number.isFinite(planned)||planned<=0||(!recipeId&&!productId))return send(res,400,{error:'Seleccioná una receta o producto e ingresá una cantidad válida.'});
          let plan='';
          if(sector==='panaderias'){
            if(!/^\d{4}-\d{2}-\d{2}$/.test(input.planDate)||!Number.isFinite(Date.parse(input.planDate))||new Date(input.planDate).toISOString().slice(0,10)!==input.planDate||!['Mañana','Tarde','Noche'].includes(input.shift))return send(res,400,{error:'Elegí fecha y turno.'});
            plan='[Turno '+input.planDate+' '+input.shift+'] ';
          }
          const rows=await sql`INSERT INTO app_production_batches(business_id,branch_id,recipe_id,product_id,planned_quantity,status,notes,actor_user_id)
            VALUES(${businessId},${branchId},${recipeId},${productId},${planned},'planned',${(plan+String(input.notes||'')).slice(0,1000)||null},${user.id}) RETURNING *`;
          return send(res,201,{batch:rows[0]});
        }
        if (module === 'cash') {
          const action=String(input.action||'movement');
          if(action==='expenses_batch'){
            if(!can('cash.manage'))return send(res,403,{error:'No tenés permiso para registrar gastos.'});
            if(!requestedBranchId)return send(res,400,{code:'EXPENSE_SCOPE_REQUIRED',error:'Seleccioná una sucursal antes de registrar gastos.'});
            try{
              const batch=businessExpenses.prepareBatch(businessId,branchId,input);
              const result=await businessExpenses.saveBatch(sql,user.id,batch);
              return send(res,result.replayed?200:201,result);
            }catch(error){
              if(error instanceof businessExpenses.ExpenseError)return send(res,error.status,{code:error.code,error:error.message});
              throw error;
            }
          }
          if(action==='opening_policy'||action==='opening_adjust'){
            if(user.role!=='admin'||user.is_platform_admin===true||!activeBranch?.can_operate)return send(res,403,{error:'Solo el dueño puede configurar la apertura de caja.'});
            const policyAction=action==='opening_policy', automatic=policyAction?input.automatic:null, sessionId=policyAction?null:String(input.sessionId||''), amount=policyAction?null:input.openingAmount;
            if(policyAction?typeof automatic!=='boolean':!catalogOrders.UUID.test(sessionId)||!Number.isSafeInteger(amount)||amount<0||amount>999999999999)return send(res,400,{error:'Revisá la configuración y el importe inicial.'});
            const rows=await sql`SELECT public.app_order_cash_settings(${businessId}::uuid,${branchId}::uuid,${policyAction?'policy':'adjust'},${automatic}::boolean,${sessionId}::uuid,${amount}::numeric) AS result`;
            const result=rows[0]?.result;
            if(!result||result.error)return send(res,result?.error==='forbidden'?403:409,{error:'No se pudo actualizar la apertura. Revisá el estado de la caja.'});
            return send(res,200,result);
          }
          if(['open','timer','count'].includes(action)){
            if(user.is_platform_admin||!can(action==='open'?'cash.open':'cash.close'))return send(res,403,{error:'No tenés permiso para esta acción de caja.'});
            const mode=input.mode??'manual',minutes=input.minutes??0,sid=action==='open'?null:input.sessionId;
            const amount=action==='timer'?0:action==='count'?input.closingAmount:input.openingAmount;
            if((action!=='open'&&!catalogOrders.UUID.test(sid))||!['auto','alert','manual'].includes(mode)||!Number.isSafeInteger(minutes)||minutes<0||minutes>1440||(mode!=='manual'&&!minutes)||!Number.isSafeInteger(amount)||amount<0||amount>999999999999)return send(res,400,{error:'Verificá el importe y la duración del turno.'});
            if(mode==='auto'&&!can('cash.close'))return send(res,403,{error:'No tenés permiso para programar cierres.'});
            const [row]=await sql`SELECT public.app_cash_shift(${businessId}::uuid,${branchId}::uuid,${action},${sid}::uuid,${mode},${minutes}::integer,${amount}::numeric) AS result`;
            if(!row?.result?.session)return send(res,409,{error:'Cambió el estado de la caja. Actualizá antes de continuar.'});
            return send(res,action==='open'?201:200,row.result);
          }
          if(action==='movement'){
            if(!can('cash.manage'))return send(res,403,{error:'No tenés permiso para registrar movimientos de caja.'});
            if(String(input.reference||'').startsWith('ms-expense:'))return send(res,400,{error:'La referencia indicada está reservada para cargas de gastos.'});
            const type=String(input.movementType||''),amount=parseMoney(input.amount);
            if(!['income','expense'].includes(type)||!Number.isFinite(amount)||amount<=0||!String(input.category||'').trim()||!String(input.description||'').trim())return send(res,400,{error:'Completá tipo, categoría, descripción e importe válido.'});
            // The row lock serializes this insert with cash closing. If a close
            // wins first, PostgreSQL rechecks status and no movement is inserted.
            const rows=await sql`WITH session AS MATERIALIZED (
                SELECT public.app_cash_day_session(${businessId}::uuid,${branchId}::uuid,true) AS id
              ), movement AS (INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
              SELECT ${businessId},${branchId},session.id,${type},${String(input.category).trim().slice(0,80)},${String(input.description).trim().slice(0,160)},${amount},${String(input.paymentMethod||'').trim().slice(0,40)||'Efectivo'},${String(input.reference||'').slice(0,120)||null},${user.id} FROM session RETURNING *),
              entry AS (INSERT INTO app_financial_entries(business_id,branch_id,entry_type,category,description,amount,payment_method,reference,paid_at,actor_user_id)
                SELECT business_id,branch_id,movement_type,category,description,amount,payment_method,reference,NOW(),actor_user_id FROM movement RETURNING id)
              SELECT * FROM movement`;
            if(!rows.length)return send(res,409,{error:'No hay una caja abierta. Actualizá la información antes de registrar el movimiento.'});
            return send(res,201,{movement:rows[0]});
          }
          if(action==='close'){
            if(!can('cash.close'))return send(res,403,{error:'No tenés permiso para cerrar caja.'});
            const sessionId=String(input.sessionId||''),closingAmount=Number(input.closingAmount);
            if(!catalogOrders.UUID.test(sessionId)||!Number.isSafeInteger(input.closingAmount)||closingAmount<0||closingAmount>999999999999)return send(res,400,{error:'Ingresá el importe contado al cerrar la caja.'});
            // Acquire the lock in an earlier statement so the totals statement
            // gets a fresh READ COMMITTED snapshot after any writer finishes.
            const [,rows]=await sql.transaction([
              sql`SELECT id FROM app_cash_sessions WHERE id=${sessionId} AND business_id=${businessId}
                AND branch_id=${branchId} AND status='open' FOR UPDATE`,
              sql`WITH totals AS (
                SELECT COALESCE(SUM(CASE WHEN movement_type='income' THEN amount ELSE -amount END),0) AS net
                FROM app_cash_movements WHERE business_id=${businessId} AND branch_id=${branchId} AND cash_session_id=${sessionId}
                  AND lower(COALESCE(NULLIF(btrim(payment_method),''),'Efectivo')) IN ('efectivo','cash')
              )
              UPDATE app_cash_sessions cs SET status='closed',closed_by=${user.id},closed_at=NOW(),closing_amount=${closingAmount},
                expected_amount=cs.opening_amount+totals.net,difference=${closingAmount}-(cs.opening_amount+totals.net)
              FROM totals WHERE cs.id=${sessionId} AND cs.business_id=${businessId} AND cs.branch_id=${branchId} AND cs.status='open' RETURNING cs.*`
            ]);
            if(!rows.length)return send(res,404,{error:'No se encontró una caja abierta para cerrar.'});
            return send(res,200,{session:rows[0]});
          }
          return send(res,400,{error:'Acción de caja no válida.'});
        }
      }
      if (req.method === 'PATCH') {
        if(module==='branches'&&!manager)return send(res,403,{error:'Solo el dueño puede administrar sucursales.'});
        if(module!=='branches'&&!manager&&!branchRows.find(row=>String(row.id)===String(branchId))?.can_operate)return send(res,403,{error:'Tenés acceso de consulta, pero no permiso para operar en esta sucursal.'});
        if(['sales','delivery'].includes(module)&&input.action==='reverse_paid_order'){
          if(user.is_platform_admin===true||!can('sales.cancel')||!can('delivery.manage')||!activeBranch?.can_operate)return send(res,403,{error:'No tenés permiso para revertir este pedido.'});
          const result=await require('../lib/paid-order-reversal').reversePaidOrder({sql,businessId,branchId,actorId:user.id,kind:module==='sales'?'sale':'order',input});
          const {status,...response}=result;
          return send(res,status,response,{'Cache-Control':'private, no-store'});
        }
        if(module==='delivery'&&['room_settings','room_booking','room_collect'].includes(input.action)){
          if(user.is_platform_admin||!activeBranch.can_operate||!can('delivery.manage')||(input.action==='room_settings'&&!owner)||(input.action==='room_collect'&&(!can('sales.create')||input.confirmed!==true)))return send(res,403,{error:'Acceso restringido.'});
          const valid=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
          if(input.action==='room_settings'&&(sector==='panaderias'?!valid(input.lead,0,43200):(!valid(input.count,0,100)||!valid(input.seats,1,40)||!valid(input.duration,15,360)||typeof input.online!=='boolean'))||
            input.action==='room_booking'&&!catalogOrders.UUID.test(input.id)||input.action==='room_collect'&&(!valid(input.seat,1,100)||!Array.isArray(input.ids)||!Number.isFinite(input.total)))return send(res,400,{error:'Revisá los datos.'});
          const linkedLoyalty=input.loyaltyCode!==undefined;
          if(linkedLoyalty&&(input.action!=='room_collect'||!require('../lib/loyalty-cards').code(input.loyaltyCode)||!input.ids.every(id=>typeof id==='string'&&catalogOrders.UUID.test(id))))return send(res,400,{error:'Tarjeta o cuenta inválida.'});
          const [row]=await sql`SELECT public.app_room_action(${businessId}::uuid,${branchId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${JSON.stringify(input)}::jsonb) AS result`;
          if(!row?.result?.ok)return send(res,409,{error:({occupied:'Revisá la hora de la reserva y las cuentas abiertas.',changed:'La cuenta cambió. Actualizá antes de cobrar.',payment:'No se cobró la cuenta. Revisá la caja, el stock y el estado de los pedidos.'})[row?.result?.error]||'Operación no disponible.'});
          if(linkedLoyalty){
            try{
              const receipts=await sql`SELECT DISTINCT s.id,s.sale_number FROM app_delivery_events e JOIN app_delivery_orders o ON o.id=e.order_id AND o.business_id=e.business_id
                JOIN app_sales s ON s.id::text=e.details->>'saleId' AND s.business_id=e.business_id AND s.branch_id=o.branch_id
                WHERE e.business_id=${businessId} AND o.branch_id=${branchId} AND e.event_type='catalog_sale_created' AND s.status='completed'
                AND e.order_id::text IN (SELECT jsonb_array_elements_text(${JSON.stringify(input.ids)}::jsonb)) ORDER BY s.sale_number`;
              row.result.loyalty=[];
              for(const receipt of receipts)row.result.loyalty.push({saleNumber:receipt.sale_number,...await require('../lib/loyalty-cards').creditCompletedSale({sql,user,saleId:receipt.id,saleNumber:receipt.sale_number,cardCode:input.loyaltyCode})});
              if(receipts.length!==new Set(input.ids).size)row.result.loyalty.push({ok:false,error:'No se localizaron todos los comprobantes. Revisá el historial de ventas.'});
            }catch(_){row.result.loyalty=[{ok:false,error:'No se pudo confirmar los sellos. Revisá los comprobantes en el historial.'}];}
          }
          return send(res,200,row.result);
        }
        if(module==='branches'&&manager){
          if(input.action==='assign_user'||input.action==='unassign_user'){
            const targetBranch=String(input.branchId||''),email=String(input.email||'').trim().toLowerCase();
            if(!/^[0-9a-f-]{36}$/i.test(targetBranch)||!email)return send(res,400,{error:'Indicá la sucursal y el correo del usuario.'});
            const branch=await sql`SELECT id FROM app_branches WHERE id=${targetBranch} AND business_id=${businessId} AND active=TRUE LIMIT 1`;
            if(!branch.length)return send(res,404,{error:'La sucursal no pertenece a este negocio o está inactiva.'});
            const target=await sql`SELECT id,role FROM app_users WHERE business_id=${businessId} AND LOWER(email)=${email} AND active=TRUE LIMIT 1`;
            if(!target.length)return send(res,404,{error:'No se encontró un usuario activo de este negocio con ese correo.'});
            if(target[0].role==='admin')return send(res,400,{error:'El dueño ya tiene acceso a todas las sucursales.'});
            if(input.action==='unassign_user'){
              await sql`DELETE FROM app_user_branch_access WHERE business_id=${businessId} AND user_id=${target[0].id} AND branch_id=${targetBranch}`;
              return send(res,200,{ok:true,message:'Acceso a la sucursal revocado.'});
            }
            await sql`INSERT INTO app_user_branch_access(business_id,user_id,branch_id,can_view,can_operate)
              VALUES(${businessId},${target[0].id},${targetBranch},TRUE,TRUE)
              ON CONFLICT(business_id,user_id,branch_id) DO UPDATE SET can_view=TRUE,can_operate=TRUE`;
            await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
              VALUES(${businessId},${user.id},'branch.user_assigned','branch',${targetBranch},jsonb_build_object('user_id',${target[0].id}::uuid,'email',${email}::text))`;
            return send(res,200,{ok:true,message:'Usuario asignado a la sucursal.'});
          }
          const id=String(input.id||'');if(!id)return send(res,400,{error:'Falta identificar la sucursal.'});
          const current=await sql`SELECT id,is_main FROM app_branches WHERE id=${id} AND business_id=${businessId} LIMIT 1`;
          if(!current.length)return send(res,404,{error:'No se encontró la sucursal de este negocio.'});
          if(input.active===false&&current[0].is_main)return send(res,409,{error:'La sucursal principal no se puede desactivar.'});
          const rows=await sql`UPDATE app_branches SET
            name=CASE WHEN ${input.name===undefined}::boolean THEN name ELSE COALESCE(NULLIF(${String(input.name||'').trim().slice(0,120)}::text,''),name) END,
            address=CASE WHEN ${input.address===undefined}::boolean THEN address ELSE NULLIF(${String(input.address||'').trim().slice(0,250)}::text,'') END,
            phone=CASE WHEN ${input.phone===undefined}::boolean THEN phone ELSE NULLIF(${String(input.phone||'').trim().slice(0,60)}::text,'') END,
            manager_name=CASE WHEN ${input.managerName===undefined}::boolean THEN manager_name ELSE NULLIF(${String(input.managerName||'').trim().slice(0,120)}::text,'') END,
            active=CASE WHEN ${typeof input.active==='boolean'}::boolean THEN ${input.active}::boolean ELSE active END,
            updated_at=NOW()
            WHERE id=${id} AND business_id=${businessId} RETURNING *`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            VALUES(${businessId},${user.id},'branch.updated','branch',${id},jsonb_build_object('active',${rows[0].active}::boolean,'name',${rows[0].name}::text))`;
          return send(res,200,{branch:rows[0]});
        }
        if(module==='delivery'&&can('delivery.manage')){
          const id=String(input.id||''),nextStatus=String(input.status||'').trim();
          if(!catalogOrders.UUID.test(id))return send(res,400,{error:'Identificá un pedido válido.'});
          const sys=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
          if(input.action==='catalog_sale'){
            return send(res,409,{error:'Actualizá MATTSYSTEM para confirmar el importe y el medio de cobro antes de registrar la venta.'});
          }
          if(input.action!=='status')return send(res,400,{error:'Identificá la acción solicitada.'});
          const kitchenActive=user.is_platform_admin!==true&&['preparing','ready'].includes(nextStatus)&&(await kitchenResult('info')).enabled===true;
          const kitchenPermission=can('delivery.kitchen');
          const transitions={pending:['confirmed','cancelled'],confirmed:['preparing','cancelled'],preparing:['ready','cancelled'],ready:['out_for_delivery','delivered','cancelled'],out_for_delivery:['delivered'],delivered:[],cancelled:[]};
          const [,current,rows]=await sql.transaction([
            sql`SELECT id FROM app_delivery_orders WHERE id=${id}::uuid AND business_id=${businessId} AND branch_id=${branchId} FOR UPDATE`,
            sql`SELECT o.status,EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created') AS paid FROM app_delivery_orders o WHERE o.id=${id}::uuid AND o.business_id=${businessId} AND o.branch_id=${branchId}`,
            sql`WITH changed AS (
              UPDATE app_delivery_orders o SET status=${nextStatus},updated_at=NOW(),
              delivered_at=CASE WHEN ${nextStatus}='delivered' THEN NOW() ELSE delivered_at END
              WHERE o.id=${id}::uuid AND o.business_id=${businessId} AND o.branch_id=${branchId}
              AND (CASE o.status WHEN 'pending' THEN ${nextStatus} IN ('confirmed','cancelled') WHEN 'confirmed' THEN ${nextStatus}='cancelled' OR (${nextStatus}='preparing' AND (NOT ${kitchenActive}::boolean OR (${kitchenPermission}::boolean AND public.app_catalog_order_requires_kitchen(o.business_id,o.id)))) OR (${nextStatus}='ready' AND ${kitchenActive}::boolean AND NOT public.app_catalog_order_requires_kitchen(o.business_id,o.id)) WHEN 'preparing' THEN ${nextStatus}='cancelled' OR (${nextStatus}='ready' AND (NOT ${kitchenActive}::boolean OR (${kitchenPermission}::boolean AND public.app_catalog_order_requires_kitchen(o.business_id,o.id)))) WHEN 'ready' THEN ${nextStatus}='cancelled' OR (${nextStatus}='delivered' AND o.address IN ('Retiro en el local','Consumo en el local')) OR (${nextStatus}='out_for_delivery' AND o.address NOT IN ('Retiro en el local','Consumo en el local')) WHEN 'out_for_delivery' THEN ${nextStatus}='delivered' ELSE false END)
              AND (${nextStatus}<>'cancelled' OR NOT EXISTS(SELECT 1 FROM app_delivery_events e WHERE e.business_id=o.business_id AND e.order_id=o.id AND e.event_type='catalog_sale_created'))
              RETURNING o.*
            ),logged AS (
              INSERT INTO app_delivery_events(business_id,order_id,actor_user_id,event_type,details)
              SELECT business_id,id,${user.id},${'status_'+nextStatus},jsonb_build_object('to',${nextStatus}::text) FROM changed RETURNING id
            ) SELECT * FROM changed`
          ]);
          if(!current.length)return send(res,404,{error:'No se encontró el pedido de este negocio.'});
          if(!rows.length)return send(res,409,{error:current[0].paid&&nextStatus==='cancelled'?'No se puede cancelar una venta cobrada sin un procedimiento de reversión.':'El cambio de estado no está permitido.'});
          return send(res,200,{order:rows[0]});
        }
        if(module==='branches'&&!manager)return send(res,403,{error:'Solo el dueño puede administrar sucursales.'});
        const id=String(input.id||'');if(!id)return send(res,400,{error:'Falta el identificador del registro.'});
        if(module==='products'&&input.action==='commission'){
          if(user.role!=='admin'||user.is_platform_admin)return send(res,403,{error:'Solo el dueño puede definir comisiones.'});
          const rate=String(input.rate??'').trim().replace(',','.');
          if(!catalogOrders.UUID.test(id)||!/^\d{1,3}(?:\.\d{1,2})?$/.test(rate)||Number(rate)>100)
            return send(res,400,{error:'Ingresá un porcentaje de 0 a 100 con hasta dos decimales.'});
          const saved=await sql`INSERT INTO app_product_commission_rates(business_id,product_id,rate,changed_by)
            SELECT p.business_id,p.id,${rate}::numeric,${user.id} FROM app_products p WHERE p.id=${id} AND p.business_id=${businessId} AND p.active
            RETURNING rate`;
          if(!saved.length)return send(res,404,{error:'Producto o servicio no disponible.'});
          return send(res,200,{rate:Number(saved[0].rate)});
        }
        if(module==='products'&&can('products.manage')){
          const rows=await sql`UPDATE app_products SET name=COALESCE(NULLIF(${String(input.name||'').trim().slice(0,120)},''),name),sku=CASE WHEN ${input.sku===undefined}::boolean THEN sku ELSE NULLIF(${String(input.sku||'').trim().slice(0,60)},'') END,category=CASE WHEN ${input.category===undefined}::boolean THEN category ELSE NULLIF(${String(input.category||'').trim().slice(0,80)},'') END,unit=COALESCE(NULLIF(${String(input.unit||'').trim().slice(0,24)},''),unit),sale_price=CASE WHEN ${input.salePrice===undefined}::boolean THEN sale_price ELSE ${Number(input.salePrice)} END,cost_price=CASE WHEN ${input.costPrice===undefined}::boolean THEN cost_price ELSE ${Number(input.costPrice)} END,min_stock=CASE WHEN ${input.minStock===undefined}::boolean THEN min_stock ELSE ${Number(input.minStock)} END,active=CASE WHEN ${typeof input.active==='boolean'}::boolean THEN ${input.active} ELSE active END,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING *`;
          if(!rows.length)return send(res,404,{error:'Producto no encontrado.'});return send(res,200,{product:rows[0]});
        }
        if(module==='customers'&&can('customers.manage')){
          const rows=await sql`UPDATE app_customers SET name=COALESCE(NULLIF(${String(input.name||'').trim().slice(0,120)},''),name),last_name=CASE WHEN ${input.lastName===undefined}::boolean THEN last_name ELSE ${String(input.lastName||'').trim().slice(0,100)} END,phone=CASE WHEN ${input.phone===undefined}::boolean THEN phone ELSE NULLIF(${String(input.phone||'').slice(0,60)},'') END,email=CASE WHEN ${input.email===undefined}::boolean THEN email ELSE NULLIF(${String(input.email||'').slice(0,254)},'') END,active=CASE WHEN ${typeof input.active==='boolean'}::boolean THEN ${input.active} ELSE active END,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING *`;
          if(!rows.length)return send(res,404,{error:'Cliente no encontrado.'});return send(res,200,{customer:rows[0]});
        }
        if(module==='suppliers'&&can('suppliers.manage')){
          const rows=await sql`UPDATE app_suppliers SET name=COALESCE(NULLIF(${String(input.name||'').trim().slice(0,120)},''),name),phone=CASE WHEN ${input.phone===undefined}::boolean THEN phone ELSE NULLIF(${String(input.phone||'').slice(0,60)},'') END,email=CASE WHEN ${input.email===undefined}::boolean THEN email ELSE NULLIF(${String(input.email||'').slice(0,254)},'') END,active=CASE WHEN ${typeof input.active==='boolean'}::boolean THEN ${input.active} ELSE active END,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING *`;
          if(!rows.length)return send(res,404,{error:'Proveedor no encontrado.'});return send(res,200,{supplier:rows[0]});
        }
        if(module==='sales'&&input.action==='cancel'&&can('sales.cancel')){
          // Match sale creation: acquire all stock locks before the cash session.
          const [,rows]=await sql.transaction([
            sql`SELECT p.product_id FROM app_branch_inventory p
              WHERE p.business_id=${businessId} AND p.branch_id=${branchId}
                AND p.product_id IN (SELECT i.product_id FROM app_sale_items i
                  JOIN app_sales s ON s.id=i.sale_id AND s.business_id=i.business_id
                  WHERE s.id=${id} AND s.business_id=${businessId} AND s.branch_id=${branchId}
                    AND s.status='completed' AND i.product_id IS NOT NULL AND i.inventory_tracked)
              ORDER BY p.product_id FOR UPDATE OF p`,
            // The receipt is authoritative: do not invent a refund from the sale
            // total when the original cash movement is absent or inconsistent.
            sql`WITH target AS MATERIALIZED (
              SELECT s.id,s.sale_number,s.total,s.payment_method,s.status,s.order_income_managed
              FROM app_sales s WHERE s.id=${id} AND s.business_id=${businessId} AND s.branch_id=${branchId} FOR UPDATE OF s
            ), evidence AS MATERIALIZED (
              SELECT t.*,lower(btrim(COALESCE(t.payment_method,''))) IN ('efectivo','cash') AS is_cash,
                lower(btrim(COALESCE(t.payment_method,'')))='mixto' AS is_mixed,
                r.receipts,r.cash_amount,r.refunds
              FROM target t CROSS JOIN LATERAL (
                SELECT count(*) FILTER(WHERE movement_type='income' AND category='Ventas' AND lower(btrim(COALESCE(payment_method,''))) IN ('efectivo','cash')) AS receipts,
                  COALESCE(sum(amount) FILTER(WHERE movement_type='income' AND category='Ventas' AND lower(btrim(COALESCE(payment_method,''))) IN ('efectivo','cash')),0) AS cash_amount,
                  count(*) FILTER(WHERE movement_type='expense' AND category='Anulación de venta') AS refunds
                FROM app_cash_movements WHERE business_id=${businessId} AND branch_id=${branchId} AND reference=t.sale_number
              ) r
            ), plan AS MATERIALIZED (
              SELECT e.*,CASE WHEN receipts=1 AND (is_cash OR is_mixed) THEN cash_amount ELSE 0 END AS refund_amount,
                CASE WHEN status<>'completed' THEN 'state'
                  WHEN order_income_managed OR sale_number LIKE 'WEBVTA-%' OR sale_number LIKE 'PEDVTA-%' THEN 'order'
                  WHEN refunds>0 THEN 'receipt'
                  WHEN is_mixed AND (receipts<>1 OR cash_amount<=0 OR cash_amount>=total) THEN 'receipt'
                  WHEN is_cash AND total>0 AND NOT ((receipts=1 AND cash_amount=total) OR (receipts=0 AND NOT ${cashLicensed}::boolean)) THEN 'receipt'
                  WHEN (NOT is_cash AND NOT is_mixed OR total=0) AND receipts<>0 THEN 'receipt'
                  WHEN EXISTS(SELECT 1 FROM app_sale_items i LEFT JOIN app_branch_inventory b ON b.business_id=i.business_id AND b.branch_id=${branchId} AND b.product_id=i.product_id
                    WHERE i.business_id=${businessId} AND i.sale_id=e.id AND i.product_id IS NOT NULL AND i.inventory_tracked AND b.product_id IS NULL) THEN 'stock'
                  ELSE NULL END AS issue FROM evidence e
            ), locked_cash AS MATERIALIZED (
              SELECT cs.id FROM app_cash_sessions cs CROSS JOIN plan p
              WHERE cs.business_id=${businessId} AND cs.branch_id=${branchId} AND cs.status='open' AND p.issue IS NULL AND p.refund_amount>0
                AND (cs.opened_at AT TIME ZONE 'America/Asuncion')::date=(now() AT TIME ZONE 'America/Asuncion')::date
                AND NOT EXISTS(SELECT 1 FROM app_cash_timers timer WHERE timer.session_id=cs.id AND timer.mode='auto' AND timer.due_at<=clock_timestamp())
              FOR UPDATE OF cs
            ), cancelled AS (
              UPDATE app_sales s SET status='cancelled' FROM plan p
              WHERE s.id=p.id AND s.business_id=${businessId} AND s.branch_id=${branchId} AND s.status='completed'
                AND p.issue IS NULL AND (p.refund_amount=0 OR EXISTS(SELECT 1 FROM locked_cash))
              RETURNING s.id,s.sale_number,s.total,s.payment_method
            ), items AS (SELECT product_id,SUM(quantity) AS quantity,CASE WHEN SUM(quantity)>0 THEN SUM(quantity*unit_cost)/SUM(quantity) ELSE 0 END AS unit_cost FROM app_sale_items WHERE business_id=${businessId} AND sale_id IN (SELECT id FROM cancelled) AND product_id IS NOT NULL AND inventory_tracked GROUP BY product_id),
            stock AS (UPDATE app_branch_inventory p SET stock=p.stock+i.quantity,updated_at=NOW() FROM items i WHERE p.product_id=i.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} RETURNING p.product_id),
            movements AS (INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id) SELECT ${businessId},${branchId},i.product_id,'entry',i.quantity,i.unit_cost,'Anulación de venta '||${id},${user.id} FROM items i RETURNING id),
            cash_refund AS (INSERT INTO app_cash_movements(business_id,branch_id,cash_session_id,movement_type,category,description,amount,payment_method,reference,actor_user_id)
              SELECT ${businessId},${branchId},cs.id,'expense','Anulación de venta','Devolución de venta '||c.sale_number,p.refund_amount,'Efectivo',c.sale_number,${user.id}
              FROM cancelled c JOIN plan p ON p.id=c.id CROSS JOIN locked_cash cs WHERE p.refund_amount>0 RETURNING id),
            audit AS (INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
              SELECT ${businessId},${user.id},'sale.cancelled','sale',c.id::text,jsonb_build_object('branchId',${branchId}::uuid,'saleNumber',c.sale_number,'total',c.total,'paymentMethod',c.payment_method,'cashRefund',p.refund_amount)
              FROM cancelled c JOIN plan p ON p.id=c.id RETURNING id)
            SELECT c.id,CASE WHEN c.id IS NOT NULL THEN NULL ELSE COALESCE(p.issue,CASE WHEN p.refund_amount>0 THEN 'cash_closed' ELSE 'state' END) END AS reason
            FROM plan p LEFT JOIN cancelled c ON c.id=p.id`
          ]);
          if(!rows.length)return send(res,404,{error:'No se encontró la venta en esta sucursal.'});
          if(!rows[0].id){
            const reasons={order:'Esta venta corresponde a un pedido cobrado. Requiere una reversión de pedido para no dejar el cobro inconsistente.',cash_closed:'Abrí una caja vigente de esta sucursal antes de registrar la devolución en efectivo.',receipt:'No se pudo verificar el cobro original o ya existe una devolución. Revisá el historial de caja antes de anular.',stock:'No se encontró el registro de inventario original. Revisá el stock antes de anular.',state:'La venta ya no está disponible para anular.'};
            return send(res,409,{code:'SALE_CANCEL_'+String(rows[0].reason||'state').toUpperCase(),error:reasons[rows[0].reason]||reasons.state});
          }
          return send(res,200,{ok:true});
        }
        if(module==='purchases'&&input.action==='cancel'&&can('purchases.create')){
          const items=await sql`SELECT i.product_id,SUM(i.quantity) AS quantity,CASE WHEN SUM(i.quantity)>0 THEN SUM(i.quantity*i.unit_cost)/SUM(i.quantity) ELSE 0 END AS unit_cost,p.created_at AS purchase_created_at FROM app_purchase_items i JOIN app_purchases p ON p.business_id=i.business_id AND p.id=i.purchase_id WHERE i.business_id=${businessId} AND i.purchase_id=${id} AND p.branch_id=${branchId} AND i.product_id IS NOT NULL GROUP BY i.product_id,p.created_at`;
          const productIds=[...new Set(items.map(item=>String(item.product_id)))];
          if(productIds.length){const products=await sql`SELECT p.id,i.stock,p.name FROM app_branch_inventory i JOIN app_products p ON p.business_id=i.business_id AND p.id=i.product_id WHERE i.business_id=${businessId} AND i.branch_id=${branchId} AND i.product_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb))`;const available=new Map(products.map(p=>[String(p.id),Number(p.stock||0)]));for(const item of items){if((available.get(String(item.product_id))||0)<Number(item.quantity))return send(res,409,{error:'No se puede anular: el stock comprado ya fue utilizado.'});}
            const used=await sql`SELECT 1 FROM app_inventory_movements m JOIN app_purchases p ON p.business_id=m.business_id AND p.id=${id} WHERE m.business_id=${businessId} AND m.branch_id=${branchId} AND m.product_id IN (SELECT value::uuid FROM jsonb_array_elements_text(${JSON.stringify(productIds)}::jsonb)) AND m.created_at>p.created_at AND m.movement_type IN ('exit','waste','adjustment') LIMIT 1`;
            if(used.length)return send(res,409,{error:'No se puede anular esta compra porque hubo ventas, consumos o ajustes posteriores de sus productos.'});}
          const rows=await sql`WITH cancelled AS (UPDATE app_purchases SET status='cancelled' WHERE id=${id} AND business_id=${businessId} AND branch_id=${branchId} AND status='received' RETURNING id),
            purchase_items AS (SELECT product_id,SUM(quantity) AS quantity,CASE WHEN SUM(quantity)>0 THEN SUM(quantity*unit_cost)/SUM(quantity) ELSE 0 END AS unit_cost FROM app_purchase_items WHERE business_id=${businessId} AND purchase_id IN (SELECT id FROM cancelled) AND product_id IS NOT NULL GROUP BY product_id),
            stock AS (UPDATE app_branch_inventory p SET stock=p.stock-i.quantity,
              average_cost=CASE WHEN p.stock>i.quantity AND p.stock>0 THEN GREATEST(0,((p.stock*p.average_cost)-(i.quantity*i.unit_cost))/(p.stock-i.quantity)) ELSE 0 END,
              updated_at=NOW() FROM purchase_items i WHERE p.product_id=i.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} RETURNING p.product_id),
            movements AS (INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id) SELECT ${businessId},${branchId},i.product_id,'exit',i.quantity,i.unit_cost,'Anulación de compra '||${id},${user.id} FROM purchase_items i RETURNING id)
            SELECT id FROM cancelled`;
          if(!rows.length)return send(res,404,{error:'Compra no encontrada o ya anulada.'});return send(res,200,{ok:true});
        }
        if(module==='recipes'&&can('recipes.manage')){
          const rows=await sql`UPDATE app_recipes SET name=COALESCE(NULLIF(${String(input.name||'').trim().slice(0,120)},''),name),yield_quantity=CASE WHEN ${input.yieldQuantity===undefined}::boolean THEN yield_quantity ELSE ${Number(input.yieldQuantity)} END,instructions=CASE WHEN ${input.instructions===undefined}::boolean THEN instructions ELSE NULLIF(${String(input.instructions||'').slice(0,3000)},'') END,active=CASE WHEN ${typeof input.active==='boolean'}::boolean THEN ${input.active} ELSE active END,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING *`;
          if(!rows.length)return send(res,404,{error:'Receta no encontrada.'});return send(res,200,{recipe:rows[0]});
        }
        if(module==='production'&&can('production.manage')){
          if(input.action==='complete'){
            await sql`INSERT INTO app_branch_inventory(business_id,branch_id,product_id,stock,min_stock,average_cost) SELECT ${businessId},${branchId},p.id,0,p.min_stock,GREATEST(COALESCE(p.cost_price,0),0) FROM app_products p WHERE p.business_id=${businessId} ON CONFLICT(business_id,branch_id,product_id) DO NOTHING`;
            const produced=Number(input.producedQuantity),waste=Number(input.wasteQuantity||0),consumed=produced+waste;
            if(!Number.isFinite(produced)||produced<=0||!Number.isFinite(waste)||waste<0)return send(res,400,{error:'Ingresá cantidades producidas y pérdidas de producción válidas.'});
            const batchCheck=await sql`SELECT b.id,COALESCE(b.product_id,r.product_id) AS product_id FROM app_production_batches b LEFT JOIN app_recipes r ON r.business_id=b.business_id AND r.id=b.recipe_id WHERE b.id=${id} AND b.business_id=${businessId} AND b.branch_id=${branchId} AND b.status IN ('planned','in_progress') LIMIT 1`;
            if(!batchCheck.length)return send(res,404,{error:'Lote no encontrado o ya finalizado.'});
            if(!batchCheck[0].product_id)return send(res,400,{error:'El lote no tiene un producto de salida asociado.'});
            const rows=await sql`WITH batch AS MATERIALIZED (
                SELECT b.id,b.business_id,b.branch_id,b.recipe_id,COALESCE(b.product_id,r.product_id) AS product_id,COALESCE(r.yield_quantity,1) AS yield_quantity
                FROM app_production_batches b LEFT JOIN app_recipes r ON r.business_id=b.business_id AND r.id=b.recipe_id
                WHERE b.id=${id} AND b.business_id=${businessId} AND b.branch_id=${branchId} AND b.status IN ('planned','in_progress') FOR UPDATE OF b
              ), ingredient_need AS MATERIALIZED (
                SELECT ri.product_id,SUM(ri.quantity*(${consumed}/NULLIF(batch.yield_quantity,0))) AS quantity
                FROM batch JOIN app_recipe_ingredients ri ON ri.business_id=batch.business_id AND ri.recipe_id=batch.recipe_id
                GROUP BY ri.product_id
              ), locked_products AS MATERIALIZED (
                SELECT p.product_id AS id,p.stock,p.average_cost AS cost_price FROM app_branch_inventory p JOIN app_products pr ON pr.business_id=p.business_id AND pr.id=p.product_id JOIN ingredient_need i ON i.product_id=p.product_id
                WHERE p.business_id=${businessId} AND p.branch_id=${branchId} FOR UPDATE OF p
              ), stock_check AS (
                SELECT EXISTS(SELECT 1 FROM batch WHERE product_id IS NOT NULL)
                  AND NOT EXISTS(SELECT 1 FROM ingredient_need i LEFT JOIN locked_products lp ON lp.id=i.product_id WHERE lp.id IS NULL OR lp.stock<i.quantity)
                  AND NOT EXISTS(SELECT 1 FROM ingredient_need i WHERE i.product_id=(SELECT product_id FROM batch)) AS ok
              ), consumed_rows AS (
                UPDATE app_branch_inventory p SET stock=p.stock-i.quantity,updated_at=NOW()
                FROM ingredient_need i,locked_products lp,stock_check sc
                WHERE p.product_id=i.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} AND lp.id=p.product_id AND sc.ok
                RETURNING p.product_id AS id,i.quantity,lp.cost_price
              ), output_product AS (
                UPDATE app_branch_inventory p SET stock=p.stock+${produced},
                  average_cost=CASE WHEN p.stock+${produced}>0 THEN ((p.stock*p.average_cost)+COALESCE((SELECT SUM(c.quantity*c.cost_price) FROM consumed_rows c),0))/(p.stock+${produced}) ELSE p.average_cost END,
                  updated_at=NOW()
                FROM batch,stock_check sc WHERE p.product_id=batch.product_id AND p.business_id=${businessId} AND p.branch_id=${branchId} AND sc.ok RETURNING p.product_id AS id
              ), batch_done AS (
                UPDATE app_production_batches b SET status='completed',produced_quantity=${produced},waste_quantity=${waste},
                  started_at=COALESCE(started_at,NOW()),completed_at=NOW()
                FROM batch,stock_check sc WHERE b.id=batch.id AND sc.ok RETURNING b.id
              ), consumption_movements AS (
                INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
                SELECT ${businessId},${branchId},c.id,'exit',c.quantity,c.cost_price,'Producción '||${id},${user.id} FROM consumed_rows c RETURNING id
              ), output_movements AS (
                INSERT INTO app_inventory_movements(business_id,branch_id,product_id,movement_type,quantity,unit_cost,reference,actor_user_id)
                SELECT ${businessId},${branchId},o.id,'entry',${produced},COALESCE((SELECT SUM(c.quantity*c.cost_price) FROM consumed_rows c)/NULLIF(${produced},0),0),'Producción '||${id},${user.id}
                FROM output_product o RETURNING id
              )
              SELECT stock_check.ok,batch_done.id FROM stock_check LEFT JOIN batch_done ON TRUE`;
            if(!rows[0]?.ok)return send(res,409,{error:'No hay stock suficiente de ingredientes o el producto de salida no es válido.'});
            if(!rows[0]?.id)return send(res,409,{error:'No se pudo finalizar el lote.'});
            return send(res,200,{ok:true,batchId:rows[0].id,producedQuantity:produced,wasteQuantity:waste});
          }
          const status=String(input.status||'');if(!['in_progress','cancelled'].includes(status))return send(res,400,{error:'Estado de producción no válido.'});
          const rows=await sql`UPDATE app_production_batches SET status=${status},started_at=CASE WHEN ${status}='in_progress' THEN COALESCE(started_at,NOW()) ELSE started_at END WHERE id=${id} AND business_id=${businessId} AND branch_id=${branchId} AND status IN ('planned','in_progress') RETURNING *`;
          if(!rows.length)return send(res,404,{error:'Lote no encontrado o ya finalizado.'});return send(res,200,{batch:rows[0]});
        }
        return send(res,403,{error:'No tenés permiso para modificar este registro.'});
      }
      if (req.method === 'DELETE') {
        if(module==='branches'&&!manager)return send(res,403,{error:'Solo el dueño puede administrar sucursales.'});
        if(module!=='branches'&&!manager&&!branchRows.find(row=>String(row.id)===String(branchId))?.can_operate)return send(res,403,{error:'Tenés acceso de consulta, pero no permiso para operar en esta sucursal.'});
        const id=String(input.id||'');if(!id)return send(res,400,{error:'Falta el identificador del registro.'});
        if(module==='products'&&can('products.manage')){const rows=await sql`UPDATE app_products SET active=FALSE,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING id`;return send(res,rows.length?200:404,{ok:rows.length>0});}
        if(module==='customers'&&can('customers.manage')){const rows=await sql`UPDATE app_customers SET active=FALSE,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING id`;return send(res,rows.length?200:404,{ok:rows.length>0});}
        if(module==='suppliers'&&can('suppliers.manage')){const rows=await sql`UPDATE app_suppliers SET active=FALSE,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING id`;return send(res,rows.length?200:404,{ok:rows.length>0});}
        if(module==='recipes'&&can('recipes.manage')){const rows=await sql`UPDATE app_recipes SET active=FALSE,updated_at=NOW() WHERE id=${id} AND business_id=${businessId} RETURNING id`;return send(res,rows.length?200:404,{ok:rows.length>0});}
        return send(res,403,{error:'No tenés permiso para eliminar este registro.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/business/employee-data') {
      const user = await authenticated(req,res,false); if (!user) return;
      if (user.is_platform_admin === true || user.role !== 'employee' || !user.business_id)
        return send(res,403,{error:'Este servicio está reservado para cuentas de empleado vinculadas a un negocio.'});
      const permissions = user.permissions && typeof user.permissions === 'object' && !Array.isArray(user.permissions) ? user.permissions : {};
      const can = key => permissions[key] === true;
      const canAny = keys => keys.some(can);
      const sql = db();
      const moduleRows=await sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules FROM app_business_config bc
        LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1) lic ON TRUE
        WHERE bc.business_id=${user.business_id} LIMIT 1`;
      const configured=moduleRows[0]?.configured_modules,licensed=moduleRows[0]?.licensed_modules;
      // Fail closed: un empleado nunca recibe datos si falta la configuración
      // del negocio o la lista de módulos de una licencia válida.
      if(!moduleRows.length||!Array.isArray(configured)||!Array.isArray(licensed)){
        return send(res,403,{code:'MODULE_ACCESS_UNVERIFIED',error:'No se pudo verificar la configuración y los módulos de tu licencia. Contactá al administrador del negocio.'});
      }
      const enabledModules=configured.filter(key=>licensed.includes(key));
      // Compatibilidad del almacenamiento histórico con las claves actuales del catálogo.
      const moduleAliases={invoices:'sales',movements:'cash'};
      const moduleEnabled=key=>enabledModules.includes(moduleAliases[key]||key);
      if (req.method === 'GET') {
        const rows = await sql`SELECT st.data,st.updated_at::text AS updated_at,b.id AS business_id,b.name AS business_name,b.address AS business_address,b.phone AS business_phone,b.email AS business_email,b.ruc AS business_ruc,b.owner_name AS business_owner
          FROM businesses b LEFT JOIN app_state st ON st.business_id=b.id
          WHERE b.id=${user.business_id} AND b.active=TRUE LIMIT 1`;
        if (!rows.length) return send(res,404,{error:'El negocio no está disponible.'});
        const source = rows[0].data && typeof rows[0].data === 'object' && !Array.isArray(rows[0].data) ? rows[0].data : {};
        const data = { business:{id:rows[0].business_id,name:rows[0].business_name,address:rows[0].business_address||'',phone:rows[0].business_phone||'',email:rows[0].business_email||'',ruc:rows[0].business_ruc||'',owner:rows[0].business_owner||''} };
        if (moduleEnabled('invoices') && canAny(['sales.view','sales.create','sales.cancel','reports.view'])) data.invoices = can('sales.view') || can('reports.view') ? (Array.isArray(source.invoices)?source.invoices:[]) : [];
        if (moduleEnabled('products') && canAny(['products.view','products.manage','inventory.view','inventory.manage','reports.view'])) data.products = Array.isArray(source.products)?source.products:[];
        if (moduleEnabled('movements') && canAny(['cash.view','cash.manage','reports.view'])) data.movements = await orderIncome.withCollectedOrders(sql,user.business_id,source.movements);
        if (moduleEnabled('inventory') && canAny(['inventory.view','inventory.manage','reports.view'])) data.productMovements = Array.isArray(source.productMovements)?source.productMovements:[];
        if (moduleEnabled('customers') && canAny(['customers.view','customers.manage'])) data.customers = Array.isArray(source.customers)?source.customers:[];
        if (moduleEnabled('suppliers') && canAny(['suppliers.view','suppliers.manage'])) data.suppliers = Array.isArray(source.suppliers)?source.suppliers:[];
        if (moduleEnabled('purchases') && canAny(['purchases.view','purchases.create','reports.view'])) data.purchases = Array.isArray(source.purchases)?source.purchases:[];
        if (moduleEnabled('recipes') && canAny(['recipes.view','recipes.manage'])) data.recipes = Array.isArray(source.recipes)?source.recipes:[];
        if (moduleEnabled('production') && canAny(['production.view','production.manage'])) data.productionBatches = Array.isArray(source.productionBatches)?source.productionBatches:[];
        if (moduleEnabled('reports') && canAny(['reports.view'])) {
          data.categories = source.categories && typeof source.categories === 'object' ? source.categories : {};
          data.paymentMethods = Array.isArray(source.paymentMethods)?source.paymentMethods:[];
        }
        return send(res,200,{data,updatedAt:rows[0].updated_at||null},{'Cache-Control':'no-store, max-age=0'});
      }
      if (req.method === 'PUT') {
        const input = body(req);
        if (!input.data || typeof input.data !== 'object' || Array.isArray(input.data)) return send(res,400,{error:'No se recibieron datos válidos.'});
        if(!Object.prototype.hasOwnProperty.call(input,'expectedUpdatedAt') || (input.expectedUpdatedAt!==null && (typeof input.expectedUpdatedAt!=='string' || !Number.isFinite(Date.parse(input.expectedUpdatedAt))))) return send(res,428,{error:'La versión de los datos no fue indicada. Actualizá la pantalla antes de guardar.',code:'EXPECTED_VERSION_REQUIRED'});
        // Conservar los microsegundos del token PostgreSQL; Date perdería precisión.
        const expectedUpdatedAt=input.expectedUpdatedAt;
        const incoming = {...input.data};
        if(Array.isArray(incoming.movements))incoming.movements=orderIncome.manualOnly(incoming.movements);
        if (Buffer.byteLength(JSON.stringify(incoming),'utf8') > 900000) return send(res,413,{error:'El volumen de datos supera el límite permitido.'});
        const currentRows = await sql`SELECT data FROM app_state WHERE business_id=${user.business_id} LIMIT 1`;
        const current = currentRows[0]?.data && typeof currentRows[0].data === 'object' && !Array.isArray(currentRows[0].data) ? currentRows[0].data : {};
        const next = {...current};
        const savedFields = [];
        const appendOnly = key => {
          const oldItems = Array.isArray(current[key]) ? current[key] : [];
          const seen = new Set(oldItems.map(item=>String(item?.id||'')));
          const additions = [];
          for (const item of (Array.isArray(incoming[key]) ? incoming[key] : [])) {
            const id = String(item?.id || '');
            if (item && id && !seen.has(id)) { seen.add(id); additions.push(item); }
          }
          if (additions.length) { next[key] = oldItems.concat(additions); savedFields.push(key); }
        };
        if (moduleEnabled('invoices') && can('sales.create')) appendOnly('invoices');
        if (moduleEnabled('invoices') && can('sales.cancel') && Array.isArray(incoming.invoices)) {
          const requested = new Set(incoming.invoices.filter(item=>item && item.status==='cancelled').map(item=>String(item.id||'')));
          const oldItems = Array.isArray(next.invoices) ? next.invoices : (Array.isArray(current.invoices)?current.invoices:[]);
          let changed = false;
          next.invoices = oldItems.map(item => {
            if (requested.has(String(item?.id||'')) && item?.status !== 'cancelled') { changed=true; return {...item,status:'cancelled'}; }
            return item;
          });
          if (changed) { if (!savedFields.includes('invoices')) savedFields.push('invoices'); }
        }
        if (moduleEnabled('products') && can('products.manage') && Array.isArray(incoming.products)) {
          next.products = incoming.products.filter(item=>item&&String(item.name||'').trim()).slice(0,5000);
          savedFields.push('products');
        }
        if (moduleEnabled('movements') && can('cash.manage')) appendOnly('movements');
        if (moduleEnabled('inventory') && can('inventory.manage')) appendOnly('productMovements');
        if (moduleEnabled('customers') && can('customers.manage') && Array.isArray(incoming.customers)) { next.customers=incoming.customers.filter(item=>item&&String(item.name||'').trim()).slice(0,5000); savedFields.push('customers'); }
        if (moduleEnabled('suppliers') && can('suppliers.manage') && Array.isArray(incoming.suppliers)) { next.suppliers=incoming.suppliers.filter(item=>item&&String(item.name||'').trim()).slice(0,2000); savedFields.push('suppliers'); }
        if (moduleEnabled('purchases') && can('purchases.create')) appendOnly('purchases');
        if (moduleEnabled('recipes') && can('recipes.manage') && Array.isArray(incoming.recipes)) { next.recipes=incoming.recipes.filter(item=>item&&String(item.name||'').trim()).slice(0,2000); savedFields.push('recipes'); }
        if (moduleEnabled('production') && can('production.manage')) appendOnly('productionBatches');
        if (!savedFields.length) return send(res,403,{error:'Tu cuenta no tiene permisos de escritura para los cambios enviados.'});
        const serialized = JSON.stringify(next);
        const saved = await sql`INSERT INTO app_state(data,updated_by,business_id,updated_at) VALUES(${serialized}::jsonb,${user.id},${user.business_id},NOW())
          ON CONFLICT(business_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          WHERE app_state.updated_at IS NOT DISTINCT FROM ${expectedUpdatedAt}::timestamptz RETURNING updated_at::text AS updated_at`;
        if(!saved.length){
          const latest=await sql`SELECT updated_at::text AS updated_at FROM app_state WHERE business_id=${user.business_id} LIMIT 1`;
          return send(res,409,{error:'Otro usuario modificó los datos de este negocio. Actualizá la información antes de volver a guardar para evitar sobrescribir sus cambios.',code:'DATA_VERSION_CONFLICT',serverUpdatedAt:latest[0]?.updated_at||null},{'Cache-Control':'no-store, max-age=0'});
        }
        await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address)
          VALUES(${user.business_id},${user.id},'employee.data_updated','business_data',${user.business_id},${JSON.stringify({savedFields})}::jsonb,${requestIp(req)})`;
        return send(res,200,{ok:true,savedFields,updatedAt:saved[0]?.updated_at||null});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    // Only explicitly published images are served; data URLs are not included in the product listing.
    if(path==='/api/catalog/asset'){
      if(!['GET','HEAD'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const query=new URL(req.url,'https://localhost').searchParams;
      const slug=String(req.query?.slug||query.get('slug')||''),key=String(req.query?.key||query.get('key')||''),legacyId=String(query.get('businessId')||'').toLowerCase();
      if(!catalogMedia.validKey(key)||(!slug&&(!catalogOrders.UUID.test(legacyId)||key==='cover'))||(slug&&!catalogIdentity.validSlug(slug)))return send(res,404,{error:'Imagen no disponible.'});
      let rawImage;
      if(slug){
        const sql=db(),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');let rows;
        try{rows=await sql`SELECT public.app_catalog_public_asset(COALESCE(public.app_catalog_redirect_slug(${slug},${system}),${slug}),${system},${key}) AS image`;}
        catch(error){if(error.code!=='42883')throw error;rows=await sql`SELECT public.app_catalog_public_asset(${slug},${system},${key}) AS image`;}
        rawImage=rows[0]?.image;
      }
      else{
        setRequestContext({publicCatalogBusinessId:legacyId});
        try{const rows=await db()`SELECT public.app_availability_media_public(${legacyId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${key}) AS result`;rawImage=rows[0]?.result?.image;}
        catch(error){if(error.code!=='42883')throw error;}
      }
      const image=catalogIdentity.decodeLogo(rawImage);
      if(!image)return send(res,404,{error:'Imagen no disponible.'});
      res.statusCode=200;res.setHeader('Content-Type',image.type);res.setHeader('Content-Length',String(image.bytes.length));
      res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
      return res.end(requestMethod==='HEAD'?undefined:image.bytes);
    }
    if(path==='/api/business/availability-stock'){
      if(!['GET','POST','PATCH'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo una cuenta del negocio puede consultar estas existencias.'});
      const input=requestMethod==='GET'?null:body(req);
      const codeEdit=requestMethod==='PATCH'&&input&&Object.hasOwn(input,'sku');
      const manual=requestMethod==='PATCH'&&!codeEdit;
      const validSku=value=>value===null||(typeof value==='string'&&value.length<=60&&value===value.trim()&&!/[\x00-\x1f\x7f]/.test(value)&&value.length>0);
      if(codeEdit&&(!catalogOrders.UUID.test(String(input.productId||''))||!validSku(input.sku)||!validSku(input.expectedSku)))return send(res,400,{error:'Ingresá un código válido, de hasta 60 caracteres.'});
      if(manual&&(user.role!=='admin'||!input||!catalogOrders.UUID.test(String(input.productId||''))||typeof input.catalogAvailable!=='boolean'||typeof input.expectedAvailable!=='boolean'))return send(res,user.role!=='admin'?403:400,{error:user.role!=='admin'?'Solo el dueño puede cambiar la disponibilidad comercial.':'Estado de disponibilidad inválido.'});
      const validQty=(value,max)=>typeof value==='number'&&Number.isFinite(value)&&value>=0&&value<=max&&Math.abs(value*1000-Math.round(value*1000))<0.001;
      if(requestMethod==='POST'&&(!input||!catalogOrders.UUID.test(String(input.productId||''))||!validQty(input.quantity,99999999.999)||!validQty(input.expectedStock,99999999999.999)))return send(res,400,{error:'Ingresá una cantidad válida con hasta tres decimales.'});
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      let rows;try{rows=await db()`SELECT public.app_availability_stock(${user.business_id}::uuid,${system},${(manual||codeEdit)?null:input?.productId||null}::uuid,${(manual||codeEdit)?null:input?.quantity??null}::numeric,${(manual||codeEdit)?null:input?.expectedStock??null}::numeric) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'El control de existencias todavía no está habilitado.',code:'AVAILABILITY_STOCK_MIGRATION'});throw error;}
      const result=rows[0]?.result;
      if(!result)return send(res,503,{error:'No se pudo verificar el inventario.'});
      if(result.error){const errors={forbidden:[403,'No tenés permiso para gestionar estas existencias.'],unavailable:[409,'La licencia o el negocio no habilitan Disponibilidad.'],invalid:[400,'Cantidad no válida.'],not_found:[404,'El producto aún no está sincronizado con el inventario.'],conflict:[409,'Las existencias cambiaron mientras editabas. Actualizá la cantidad y volvé a intentarlo.']};const [status,message]=errors[result.error]||[503,'No se pudo actualizar el inventario.'];return send(res,status,{error:message,code:'AVAILABILITY_STOCK_'+String(result.error).toUpperCase()});}
      const scannerEnabled=(codeEdit||requestMethod==='GET')&&result.canManage===true&&(await db()`SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=${user.business_id}::uuid AND a.module_key='product_scanner' AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active' AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon' LIMIT 1`).length>0;
      if(codeEdit){
        if(!scannerEnabled||!Array.isArray(result.products)||!result.products.some(p=>String(p.id)===String(input.productId)))return send(res,403,{error:'No tenés permiso para asignar códigos de barras a este producto.'});
        try{
          const saved=await db()`UPDATE app_products SET sku=${input.sku}::text,updated_at=NOW()
            WHERE business_id=${user.business_id}::uuid AND id=${input.productId}::uuid AND active=TRUE AND (sku IS NOT DISTINCT FROM ${input.expectedSku}::text OR sku IS NOT DISTINCT FROM ${input.sku}::text)
            AND EXISTS(SELECT 1 FROM app_business_addons a JOIN app_module_catalog m ON m.module_key=a.module_key WHERE a.business_id=app_products.business_id AND a.module_key='product_scanner' AND a.contracted=TRUE AND a.enabled=TRUE AND a.status='active' AND m.active=TRUE AND m.implemented=TRUE AND m.commercial_mode='addon')
            RETURNING sku`;
          if(!saved.length)return send(res,409,{error:'El código o los permisos cambiaron. Actualizá antes de reintentar.'});
          return send(res,200,{sku:saved[0].sku},{'Cache-Control':'no-store, max-age=0'});
        }catch(error){if(error.code==='23505')return send(res,409,{error:'Este código ya pertenece a otro producto del negocio.'});throw error;}
      }
      if(manual){
        if(result.canManage!==true||!Array.isArray(result.products)||!result.products.some(p=>String(p.id)===String(input.productId)))return send(res,403,{error:'El producto no está disponible para esta cuenta.'});
        const saved=await db()`UPDATE app_products SET catalog_available=${input.catalogAvailable},updated_at=NOW() WHERE business_id=${user.business_id}::uuid AND id=${input.productId}::uuid AND active=TRUE AND catalog_available=${input.expectedAvailable} RETURNING catalog_available`;
        if(!saved.length)return send(res,409,{error:'La disponibilidad cambió. Actualizá la lista antes de volver a intentar.'});
        return send(res,200,{catalogAvailable:saved[0].catalog_available},{'Cache-Control':'no-store, max-age=0'});
      }
      if(requestMethod==='GET'&&Array.isArray(result.products)){
        const policies=await db()`SELECT id,name,catalog_available,stock_mode,CASE WHEN ${scannerEnabled}::boolean THEN sku ELSE NULL END AS sku FROM app_products WHERE business_id=${user.business_id}::uuid AND active=TRUE`;
        const byId=new Map(policies.map(p=>[String(p.id),p]));
        result.products=result.products.map(p=>({...p,catalogAvailable:byId.get(String(p.id))?.catalog_available??null,stockMode:byId.get(String(p.id))?.stock_mode??null,...(scannerEnabled?{sku:byId.get(String(p.id))?.sku??null,name:byId.get(String(p.id))?.name||''}:{})}));
        result.scannerEnabled=scannerEnabled;
        result.canManageAvailability=result.canManage===true&&user.role==='admin';
      }
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    if(path==='/api/business/availability-photo'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede editar las fotografías.'});
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem'),input=requestMethod==='POST'?body(req):null;
      const key=requestMethod==='POST'?input?.key:new URL(req.url,'https://localhost').searchParams.get('key');
      if(typeof key!=='string'||key==='cover'||!catalogMedia.validKey(key))return send(res,400,{error:'Producto inválido.'});
      let changes=null;
      if(requestMethod==='POST'){
        if(!['replace','remove'].includes(input?.imageAction))return send(res,400,{error:'Acción de imagen inválida.'});
        try{changes=catalogMedia.normalizeMedia({key,imageAction:input.imageAction,image:input.image,description:'',promotion:'',featured:false});}catch(err){return send(res,400,{error:err.message,code:err.code});}
      }
      let rows;
      try{rows=await db()`SELECT public.app_availability_media_owner(${user.business_id}::uuid,${system},${key},${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'La función de fotografías todavía no está habilitada.',code:'AVAILABILITY_MEDIA_MIGRATION'});throw error;}
      const result=rows[0]?.result;if(!result)return send(res,503,{error:'No se pudo consultar la fotografía.'});
      if(result.error){const messages={capacity:'Alcanzaste el límite de fotografías de tu licencia.',unavailable:'La carga de fotos requiere Productos en una licencia activa.',not_found:'Guardá y sincronizá el producto antes de agregar la foto.',forbidden:'Acceso no autorizado.',invalid:'Fotografía inválida.'};return send(res,({capacity:409,unavailable:409,not_found:404,forbidden:403,invalid:400}[result.error]||503),{error:messages[result.error]||'No se pudo guardar la fotografía.',code:'CATALOG_'+String(result.error).toUpperCase()});}
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    if(path==='/api/business/catalog-menu-draft'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede configurar el menú.'});
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      let key=null,changes=null;
      if(requestMethod==='POST'){
        try{changes=catalogMenu.normalizeDraft(body(req));}catch(err){return send(res,400,{error:err.message,code:err.code});}
        if(changes.action==='product')key=changes.key;
      }else{
        key=new URL(req.url,'https://localhost').searchParams.get('key');
        if(key!==null&&!catalogMenu.UUID.test(key))return send(res,400,{error:'Producto inválido.'});
      }
      let rows;try{rows=await db()`SELECT public.app_catalog_menu_draft_owner(${user.business_id}::uuid,${system},${key},${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'El editor gastronómico todavía no está habilitado.',code:'MENU_MIGRATION'});throw error;}
      const result=rows[0]?.result;
      if(!result)return send(res,503,{error:'No se pudo consultar el menú.'});
      if(result.error){const status={forbidden:403,invalid:400,not_found:404,unavailable:409,capacity:409,active_orders:409,catalog_inactive:409,no_drafts:409}[result.error]||503;const messages={active_orders:'Finalizá los pedidos activos antes de cambiar de modalidad.',catalog_inactive:'Publicá primero el catálogo con recepción de pedidos online habilitada.',no_drafts:'Guardá al menos un plato que esté seleccionado en los productos publicados.'};return send(res,status,{error:messages[result.error]||(status===409?'Revisá la licencia, modalidad o límite del menú.':'No se pudo guardar o consultar el borrador.'),code:'MENU_'+String(result.error).toUpperCase()});}
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    if(path==='/api/business/catalog-branding'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede personalizar el logo.'});
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      let changes=null;
      if(requestMethod==='POST'){
        const input=body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!['action','image'].includes(k))||!['inherit','hide','replace'].includes(input.action))return send(res,400,{error:'Acción de logo inválida.'});
        if(input.action==='replace'){
          const image=catalogIdentity.decodeLogo(input.image);
          if(!image||!['image/png','image/jpeg','image/webp'].includes(image.type)||image.bytes.length<16||image.bytes.length>96*1024)return send(res,400,{error:'Elegí una imagen JPG, PNG o WebP de hasta 96 KB después de comprimirla.'});
          changes={action:'replace',image:input.image};
        }else{
          if(Object.hasOwn(input,'image'))return send(res,400,{error:'Acción de logo inválida.'});
          changes={action:input.action};
        }
      }
      let rows;try{rows=await db()`SELECT public.app_catalog_logo_owner(${user.business_id}::uuid,${system},${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'La personalización del logo requiere la migración 138.'});throw error;}
      const result=rows[0]?.result;
      if(!result)return send(res,503,{error:'No se pudo consultar el logo.'});
      if(result.error)return send(res,({forbidden:403,unavailable:409,invalid:400}[result.error]||503),{error:'No se pudo guardar o consultar el logo.',code:'CATALOG_'+String(result.error).toUpperCase()});
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    if(path==='/api/business/catalog-media'){
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);
      if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede configurar las imágenes.'});
      let input;try{input=catalogMedia.normalizeMedia(body(req));}catch(err){return send(res,400,{error:err.message,code:err.code});}
      const rows=await db()`SELECT public.app_catalog_media_owner(${user.business_id}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${JSON.stringify(input)}::jsonb) AS result`;
      const r=rows[0]?.result;
      if(!r)return send(res,503,{error:'No se pudo guardar la presentación.'});
      if(r.error)return send(res,({forbidden:403,invalid:400,not_found:404,unavailable:409,capacity:409}[r.error]||503),{error:r.error==='capacity'?'Alcanzaste el límite de fotografías de tu licencia. Podés reemplazar o quitar una existente.':'No se pudo guardar la presentación.',code:'CATALOG_'+String(r.error).toUpperCase()});
      return send(res,200,r);
    }
    // Public storefront: use only fields returned by the narrow publication function.
    if (['/api/catalog/page','/api/catalog/public','/api/catalog/logo'].includes(path)) {
      if(!['GET','HEAD'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const slug=String(req.query?.slug||new URL(req.url,'https://localhost').searchParams.get('slug')||namedCatalog?.[1]||'');
      if(!catalogIdentity.validSlug(slug))return send(res,404,{error:'Catálogo no disponible.'});
      const part=path.endsWith('/page')?'page':path.endsWith('/logo')?'logo':'data';
      const sql=db(),system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');let rows;
      try{rows=await sql`SELECT public.app_catalog_public_profile(COALESCE(public.app_catalog_redirect_slug(${slug},${system}),${slug}),${system},${part},false) AS result`;}
      catch(error){if(error.code!=='42883')throw error;rows=await sql`SELECT public.app_catalog_public_profile(${slug},${system},${part},false) AS result`;}
      const result=rows[0]?.result;
      if(!result)return send(res,404,{error:'Catálogo no disponible.'});
      // The canonical link follows the current official name; preserve historical
      // links without allowing a different business to claim them. No permanent
      // client cache: the business may rename itself again or pause publication.
      if(part==='page'&&catalogIdentity.validSlug(result.business?.slug)&&result.business.slug!==slug){
        res.statusCode=307;res.setHeader('Location',catalogIdentity.catalogPath(result.business.slug));res.setHeader('Cache-Control','no-store, max-age=0');return res.end();
      }
      if(part==='data'){
        if(result.acceptingOrders===true&&result.business?.id){
          setRequestContext({publicCatalogBusinessId:result.business.id});
          const [info]=await db()`SELECT public.app_room_public(${result.business.id}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'info','{}'::jsonb) AS result,public.app_sector_action(${result.business.id}::uuid,NULL::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'{"op":"public"}'::jsonb) AS industry`;
          if(!info?.result?.error)result.business.hospitality=info?.result;
          if(info?.industry?.offers||info?.industry?.variants)result.business.industryOptions=info.industry;
        }
        return send(res,200,result);
      }
      if(part==='logo'){
        const image=catalogIdentity.decodeLogo(result.logo);
        if(!image)return send(res,404,{error:'Logo no disponible.'});
        res.statusCode=200;res.setHeader('Content-Type',image.type);
        res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox");
        res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('Content-Length',String(image.bytes.length));
        return res.end(requestMethod==='HEAD'?undefined:image.bytes);
      }
      const html=catalogIdentity.renderPage(fs.readFileSync(nodePath.join(__dirname,'../catalogo.html'),'utf8'),result,catalogIdentity.origin());
      res.statusCode=200;res.setHeader('Content-Type','text/html; charset=utf-8');
      res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('X-Content-Type-Options','nosniff');
      res.setHeader('Content-Security-Policy',catalogIdentity.pageCsp(html));
      // Tile servers require the site referrer; send only the origin, never the catalog path or query.
      res.setHeader('X-Robots-Tag','noindex, noarchive');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','strict-origin');
      // The public storefront may request location after an explicit customer action.
      // JSON endpoints retain their restrictive geolocation=() policy.
      res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(self)');
      return res.end(requestMethod==='HEAD'?undefined:html);
    }
    if(path==='/api/business/catalog-preparation'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede configurar las áreas de preparación.'});
      const changes=requestMethod==='POST'?body(req):null;
      if(requestMethod==='POST'&&(!changes||typeof changes!=='object'||Array.isArray(changes)||JSON.stringify(changes).length>80000))return send(res,400,{error:'Configuración inválida.'});
      let rows;try{rows=await db()`SELECT public.app_catalog_preparation_owner(${user.business_id}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'Las áreas de preparación todavía no están habilitadas.'});throw error;}
      const result=rows[0]?.result;
      if(!result||result.error)return send(res,({forbidden:403,invalid:400,unavailable:409}[result?.error]||503),{error:result?.error==='unavailable'?'La clasificación requiere un negocio gastronómico y pedidos habilitados.':'No se pudo consultar o guardar las áreas de preparación.'});
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    if(path==='/api/business/catalog-promotions'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede administrar promociones.'});
      let pid=null,changes=null;
      if(requestMethod==='POST'){
        const input=body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>28000)return send(res,400,{error:'Promoción inválida.'});
        if(input.id!=null&&!catalogOrders.UUID.test(String(input.id)))return send(res,400,{error:'Identificador inválido.'});
        pid=input.id||null;
        try{changes=require('../lib/catalog-promotions').normalizePromotion(input.definition);}catch(err){return send(res,400,{error:err.message,code:err.code});}
        if(!['percent','fixed','price','2x1','3x2','combo'].includes(changes.type))return send(res,400,{error:'Este tipo de promoción aún no está habilitado.'});
      }
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      const rows=await db()`SELECT public.app_catalog_promotions_owner(${user.business_id}::uuid,${system},${pid}::uuid,${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;
      const result=rows[0]?.result;
      if(!result)return send(res,503,{error:'No se pudo consultar las promociones.'});
      if(result.error){const errors={forbidden:[403,'No tenés permiso.'],unavailable:[409,'La licencia no habilita el catálogo.'],invalid:[400,'Revisá los productos y la vigencia.'],capacity:[409,'Se alcanzó el máximo de promociones.'],not_found:[404,'No se encontró la promoción.']};const [status,error]=errors[result.error]||[503,'No se pudo guardar la promoción.'];return send(res,status,{error,code:'PROMOTION_'+String(result.error).toUpperCase()});}
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    // Anonymous catalog analytics: shared global IP rate limiter runs before these routes.
    if(path==='/api/catalog/analytics'||path==='/api/business/catalog-analytics'){
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      let rows;
      if(path==='/api/business/catalog-analytics'){
        if(requestMethod!=='GET')return send(res,405,{error:'Método no permitido.'});
        const user=await authenticated(req,res,false);if(!user)return;
        if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede consultar estadísticas.'});
        const q=new URL(req.url,'https://localhost').searchParams;
        const start=q.get('start'),end=q.get('end');
        const validDate=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
        if(!validDate(start)||!validDate(end)||end<start||(Date.parse(end)-Date.parse(start))/86400000>90)return send(res,400,{error:'Período inválido.'});
        rows=await db()`SELECT public.app_catalog_analytics_owner(${user.business_id}::uuid,${system},${start}::date,${end}::date) AS result`;
      }else{
        if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
        if(!sameOrigin(req)||!requestIp(req))return send(res,403,{error:'Solicitud no permitida.'});
        if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return send(res,415,{error:'Formato no permitido.'});
        const input=body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||Buffer.byteLength(JSON.stringify(input),'utf8')>4096||!catalogOrders.UUID.test(String(input.businessId||''))||!Array.isArray(input.events)||input.events.length<1||input.events.length>20||Object.keys(input).some(k=>!['businessId','events'].includes(k)))return send(res,400,{error:'Eventos inválidos.'});
        const events=input.events;
        if(events.some(e=>!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['type','productId'].includes(k))||!['visit','product_view','cart_add','whatsapp_click'].includes(e.type)||(['product_view','cart_add'].includes(e.type)?typeof e.productId!=='string'||!catalogOrders.UUID.test(e.productId):Object.hasOwn(e,'productId'))))return send(res,400,{error:'Eventos inválidos.'});
        setRequestContext({publicCatalogBusinessId:input.businessId.toLowerCase()});
        rows=await db()`SELECT public.app_catalog_analytics_record(${input.businessId}::uuid,${system},${JSON.stringify(events)}::jsonb) AS result`;
      }
      const result=rows[0]?.result;
      if(!result||typeof result!=='object')return send(res,503,{error:'Estadísticas temporalmente no disponibles.'});
      if(result.error)return send(res,({forbidden:403,invalid:400,unavailable:409})[result.error]||503,{error:'No se pudo procesar la solicitud de estadísticas.'});
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    // Explicit, single-product publication. The database rechecks owner, license and drafts.
    if(path==='/api/business/catalog-quick-publish'){
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño puede publicar productos.'});
      if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return send(res,415,{error:'Formato de solicitud no permitido.'});
      const input=body(req);
      if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>23000||Object.keys(input).some(k=>!['key','spec','confirmed'].includes(k))||input.confirmed!==true||typeof input.key!=='string'||!catalogOrders.UUID.test(input.key)||!Object.hasOwn(input,'spec'))return send(res,400,{error:'Solicitud de publicación inválida.'});
      let spec=null;try{if(input.spec!==null)spec=catalogMenu.normalizeSpec(input.spec);}catch(error){return send(res,400,{error:error.message,code:error.code});}
      let rows;
      try{rows=await db()`SELECT public.app_catalog_quick_publish(${user.business_id}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},${input.key}::uuid,${spec===null?null:JSON.stringify(spec)}::jsonb) AS result`;}
      catch(error){if(error.code==='42883')return send(res,503,{error:'La publicación rápida todavía no está habilitada.',code:'CATALOG_QUICK_MIGRATION'});throw error;}
      const result=rows[0]?.result;
      if(!result||typeof result!=='object')return send(res,503,{error:'No se pudo verificar la publicación.'});
      if(result.error){const errors={forbidden:[403,'No tenés permiso para publicar este producto.'],not_found:[404,'El producto no está disponible.'],invalid:[400,'Revisá la configuración del producto.'],unavailable:[409,'Revisá la licencia y la configuración del catálogo.'],catalog_inactive:[409,'Tu tienda está pausada. Activala desde General.'],catalog_mode:[409,'Elegí primero la modalidad de tu tienda en General.'],draft_pending:[409,'Publicá o descartá primero el borrador general pendiente.'],menu_pending:[409,'Revisá los cambios pendientes de otros platos o de modalidad.'],menu_mode:[409,'Activá la recepción de pedidos online para publicar pizzas personalizables.'],active_orders:[409,'Finalizá los pedidos activos antes de cambiar la modalidad.'],capacity:[409,'Se alcanzó el límite de productos.'],no_drafts:[409,'No se pudo verificar el plato seleccionado.']};const [http,error]=errors[result.error]||[503,'No se pudo publicar el producto.'];return send(res,http,{error,code:'CATALOG_QUICK_'+String(result.error).toUpperCase()});}
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    // Private configuration drafts; the business ID always comes from authenticated context.
    if(path==='/api/business/catalog-draft'){
      if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño del negocio puede administrar borradores.'});
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      let action='get',revision=null,changes=null;
      if(requestMethod==='POST'){
        if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return send(res,415,{error:'Formato de solicitud no permitido.'});
        const input=body(req);
        if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>180000||Object.keys(input).some(k=>!['action','revision','settings'].includes(k))||!['save','discard','publish'].includes(input.action)||(input.revision!==null&&!catalogOrders.UUID.test(String(input.revision||''))))return send(res,400,{error:'Borrador inválido.',code:'CATALOG_DRAFT_INVALID'});
        action=input.action;revision=input.revision;
        if(action==='save'){try{changes=catalogOrders.normalizeSettings(input.settings);}catch(err){return send(res,400,{error:err.message,code:err.code});}}
        else if(Object.hasOwn(input,'settings'))return send(res,400,{error:'Solicitud inválida.'});
      }
      const rows=await db()`SELECT public.app_catalog_config_draft(${user.business_id}::uuid,${system},${action},${revision}::uuid,${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;
      const result=rows[0]?.result;
      if(!result||typeof result!=='object')return send(res,503,{error:'No se pudo consultar el borrador.'});
      if(result.error){const errors={forbidden:[403,'No tenés permiso.'],invalid:[400,'Revisá la configuración y los productos.'],unavailable:[409,'La licencia no habilita el catálogo.'],conflict:[409,'Cambió el catálogo o el borrador desde otro dispositivo. Volvé a cargar antes de continuar.'],not_found:[404,'El borrador ya no existe.']};const [status,error]=errors[result.error]||[503,'No se pudo guardar el borrador.'];return send(res,status,{error,code:'CATALOG_DRAFT_'+String(result.error).toUpperCase()});}
      return send(res,200,result,{'Cache-Control':'no-store, max-age=0'});
    }
    // Public intake and private bearer receipt: no session impersonation, no client prices trusted.
    if (path === '/api/catalog/order' || path === '/api/catalog/order-status' || path === '/api/business/catalog-settings') {
      const system=String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem');
      const catalogReply=result=>{
        if(!result||typeof result!=='object')return send(res,503,{error:'El servicio de pedidos no está disponible.',code:'CATALOG_UNAVAILABLE'});
        if(!result.error)return send(res,path==='/api/catalog/order'&&!result.duplicate?201:200,result);
        const errors={no_table:[409,'No quedan mesas para ese horario. Elegí otra hora.'],booking_time:[409,'Revisá el horario de atención y la capacidad de la mesa.'],pickup_time:[409,'Elegí un horario de retiro dentro de la atención y con suficiente anticipación.'],forbidden:[403,'Solicitud no autorizada.'],invalid:[400,'Revisá los datos de la solicitud.'],unavailable:[409,'Este negocio no está recibiendo pedidos.'],closed:[409,'El negocio está cerrado. Volvé en el próximo horario de apertura.'],capacity:[409,'Se alcanzó el límite diario. Consultá al negocio.'],changed:[409,'Cambió el precio o la disponibilidad. Actualizá el carrito.'],location_required:[400,'Compartí la ubicación GPS para calcular el delivery.'],below_minimum:[409,'El pedido no alcanza el mínimo de delivery.'],outside_coverage:[409,'La ubicación está fuera de la tarifa automática. Consultá con el negocio.'],conflict:[409,'La solicitud ya fue utilizada con otros datos.'],not_found:[404,'No se encontró la solicitud.'],rate:[429,'Demasiadas solicitudes. Intentá más tarde.']};
        const [status,error]=errors[result.error]||[503,'No se pudo consultar el servicio de pedidos.'];
        return send(res,status,{error,code:'CATALOG_'+String(result.error).toUpperCase()});
      };
      if(path==='/api/business/catalog-settings'){
        if(!['GET','POST'].includes(requestMethod))return send(res,405,{error:'Método no permitido.'});
        const user=await authenticated(req,res,false);
        if(!user)return;
        if(user.is_platform_admin===true||user.role!=='admin'||!catalogOrders.UUID.test(String(user.business_id||'')))return send(res,403,{error:'Solo el dueño del negocio puede configurar el catálogo.'});
        let changes=null;
        if(requestMethod==='POST'){
          try{changes=catalogOrders.normalizeSettings(body(req));}catch(err){return send(res,400,{error:err.message,code:err.code});}
        }
        const rows=await db()`SELECT public.app_catalog_named_settings(${user.business_id}::uuid,${system},${changes===null?null:JSON.stringify(changes)}::jsonb) AS result`;
        const result=rows[0]?.result;
        if(result&&!result.error&&result.slug)result.path=catalogIdentity.catalogPath(result.slug);
        return catalogReply(result);
      }
      if(requestMethod!=='POST')return send(res,405,{error:'Método no permitido.'});
      if(!/^application\/json(?:\s*;|$)/i.test(String(req.headers['content-type']||'')))return send(res,415,{error:'Formato de solicitud no permitido.'});
      const input=body(req);
      if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>20000)return send(res,400,{error:'Solicitud inválida.'});
      if(path==='/api/catalog/order-status'){
        if(typeof input.businessId!=='string'||!catalogOrders.UUID.test(input.businessId)||typeof input.requestId!=='string'||!catalogOrders.V4.test(input.requestId))return send(res,400,{error:'Identificador de seguimiento inválido.'});
        setRequestContext({publicCatalogBusinessId:input.businessId.toLowerCase()});
        const rows=await db()`SELECT public.app_catalog_order_status(${input.businessId}::uuid,${input.requestId}::uuid) AS result`;
        return catalogReply(rows[0]?.result);
      }
      if(input.action==='sector'&&path==='/api/catalog/order'){
        if(typeof input.businessId!=='string'||!catalogOrders.UUID.test(input.businessId))return send(res,400,{error:'Identificá el negocio.'});
        const bid=input.businessId.toLowerCase();
        setRequestContext({publicCatalogBusinessId:bid});
        return require('../lib/sector-work').act(db(),send,res,bid,null,system,input,null,true);
      }
      if(input.action==='reserve'){
        if(!catalogOrders.UUID.test(input.businessId)||!catalogOrders.V4.test(input.requestId)||typeof input.guest!=='string'||typeof input.phone!=='string'||!Number.isInteger(input.party))return send(res,400,{error:'Revisá los datos de la reserva.'});
        setRequestContext({publicCatalogBusinessId:input.businessId.toLowerCase()});
        const [row]=await db()`SELECT public.app_room_public(${input.businessId}::uuid,${system},'reserve',${JSON.stringify(input)}::jsonb) AS result`;
        return catalogReply(row?.result);
      }
      let normalized;
      try{normalized=catalogOrders.normalizeOrder(input);}catch(err){return send(res,400,{error:err.message,code:err.code});}
      setRequestContext({publicCatalogBusinessId:normalized.businessId});
      // Resolve ordinary vs scheduled bakery pickup inside the same signed DB
      // transaction; never accept an unvalidated raw payload.
      const pickupTime=typeof input.time==='string'?input.time:null;
      const rows=await db()`SELECT public.app_catalog_submit_validated_order(${normalized.businessId}::uuid,${system},${JSON.stringify(normalized)}::jsonb,${pickupTime}::text) AS result`;
      return catalogReply(rows[0]?.result);
    }
    if (path === '/api/data' && req.method === 'GET' && new URL(req.url, `https://${req.headers.host || 'localhost'}`).searchParams.has('catalogBusinessId')) {
      const businessId=String(new URL(req.url, `https://${req.headers.host || 'localhost'}`).searchParams.get('catalogBusinessId')||'').trim();
      if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) return send(res,400,{error:'Falta identificar un negocio válido.'});
      setRequestContext({ publicCatalogBusinessId: businessId.toLowerCase() });
      const sql=db();
      const published=await sql`SELECT public.app_catalog_public_profile(${businessId.toLowerCase()},${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'data',true) AS result`;
      if(published[0]?.result){
        const result=published[0].result;
        if(result.acceptingOrders&&result.business){
          const [info]=await sql`SELECT public.app_room_public(${businessId}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'info','{}'::jsonb) AS result,public.app_sector_action(${businessId}::uuid,NULL::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},'{"op":"public"}'::jsonb) AS industry`;
          if(!info?.result?.error)result.business.hospitality=info?.result;
          if(info?.industry?.offers||info?.industry?.variants)result.business.industryOptions=info.industry;
        }
        return send(res,200,result);
      }
      const legacy=await sql`SELECT public.app_catalog_legacy_allowed(${businessId}::uuid) AS allowed`;
      if(legacy[0]?.allowed!==true)return send(res,404,{error:'Catálogo no disponible.'});
      const rows=await sql`SELECT b.id,b.name,b.address,b.phone,st.data,st.updated_at::text AS updated_at FROM businesses b LEFT JOIN app_state st ON st.business_id=b.id WHERE b.id=${businessId} AND b.active=TRUE LIMIT 1`;
      if(!rows.length) return send(res,404,{error:'No se encontró un negocio activa.'});
      const configRows=await sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules FROM app_business_config bc
        LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1) lic ON TRUE
        WHERE bc.business_id=${businessId} LIMIT 1`;
      const configured=configRows[0]?.configured_modules,licensed=configRows[0]?.licensed_modules;
      if(Array.isArray(configured)&&(!configured.includes('products')||(Array.isArray(licensed)&&!licensed.includes('products'))))return send(res,403,{error:'El catálogo público no está incluido en la configuración de este negocio.'});
      const data=rows[0].data&&typeof rows[0].data==='object'?rows[0].data:{};
      let photoKeys=new Set();
      try{const mediaRows=await sql`SELECT public.app_availability_media_public(${businessId.toLowerCase()}::uuid,${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')},NULL) AS result`;photoKeys=new Set(Array.isArray(mediaRows[0]?.result?.keys)?mediaRows[0].result.keys:[]);}
      catch(error){if(error.code!=='42883')throw error;}
      let availableIds=new Set();
      try{const stockRows=await sql`SELECT public.app_catalog_legacy_stock(${businessId.toLowerCase()}::uuid) AS result`;availableIds=new Set(Array.isArray(stockRows[0]?.result)?stockRows[0].result:[]);}catch(error){if(error.code!=='42883')throw error;}
      const products=(Array.isArray(data.products)?data.products:[]).filter(p=>p&&p.active!==false).map(p=>({
        id:String(p.id||''),name:String(p.name||'').slice(0,100),category:String(p.category||'').slice(0,60),
        description:String(p.description||'').slice(0,300),price:Math.max(0,Number(p.price)||0),
        available:availableIds.has(String(p.id||'')),
        hasImage:photoKeys.has(String(p.id||''))
      })).filter(p=>p.name);
      return send(res,200,{business:{id:rows[0].id,name:rows[0].name,address:rows[0].address||'',phone:rows[0].phone||''},products,acceptingOrders:false,updatedAt:rows[0].updated_at||null},{'Cache-Control':'no-store, max-age=0'});
    }
    if (path === '/api/business/backups') {
      const user = await authenticated(req,res,false,true);
      if (!user) return;
      if (user.is_platform_admin !== true && user.role !== 'admin') {
        return send(res,403,{error:'Solo el administrador del negocio puede gestionar copias de seguridad.'});
      }
      const businessId = String(user.is_platform_admin === true ? req.headers['x-business-id'] || '' : user.business_id || '');
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(businessId)) {
        return send(res,400,{error:'Seleccioná un negocio válido antes de gestionar sus copias.'});
      }
      const sql = db();
      const business = await sql`SELECT id FROM businesses
        WHERE id=${businessId} AND active=TRUE
          AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL)
        LIMIT 1`;
      if (!business.length) return send(res,404,{error:'El negocio no existe, está inactivo o está en la papelera.'});

      try {
        if (req.method === 'GET') {
          const params = new URL(req.url,'http://localhost').searchParams;
          if (params.has('download')) {
            const chunk = await businessBackup.getBackupChunk(sql,businessId,params.get('download'),params.get('offset') || '0');
            return send(res,200,chunk,{'Cache-Control':'no-store, max-age=0'});
          }
          const backups = await businessBackup.listBackups(sql,businessId);
          return send(res,200,{backups},{'Cache-Control':'no-store, max-age=0'});
        }
        if (req.method !== 'POST') return send(res,405,{error:'Método no permitido.'});
        const input = body(req);
        if (input.action === 'recover_loyalty') {
          if(input.confirmed!==true||!(/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(input.backupId||''))))return send(res,400,{error:'Confirmá la recuperación y seleccioná una copia válida.'});
          const [row]=await sql`SELECT public.app_recover_loyalty_backup(${businessId}::uuid,${input.backupId}::uuid) AS result`;
          if(row?.result?.ok!==true||row.result.paused!==true||row.result.backupId!==input.backupId)return send(res,503,{error:'No se pudo verificar la recuperación. Revisá el programa antes de reintentar.'});
          return send(res,200,row.result,{'Cache-Control':'no-store'});
        }
        if (input.action === 'restore') {
          const result = await businessBackup.restoreBackup(sql,businessId,String(input.backupId || ''));
          return send(res,200,result);
        }
        if (input.action && input.action !== 'create') return send(res,400,{error:'La acción de respaldo no es válida.'});
        const result = await businessBackup.createBackup(sql,businessId,{label:input.label});
        return send(res,201,result);
      } catch (error) {
        const failure = businessBackup.publicFailure(error);
        if (failure) return send(res,failure.status,failure.body);
        throw error;
      }
    }

    if(path==='/api/admin/platform-expenses'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const [rows,totals,settings,upcomingServices,upcomingLicenses,licenseIncome]=await Promise.all([
          sql`SELECT id,expense_date,category,description,amount,recurrence,renewal_date,notes,created_at FROM app_platform_expenses ORDER BY COALESCE(renewal_date,expense_date) ASC NULLS LAST,created_at DESC LIMIT 500`,
          sql`SELECT COALESCE(SUM(amount) FILTER(WHERE date_trunc('month',expense_date)=date_trunc('month',(now() AT TIME ZONE 'America/Asuncion')::date)),0)::numeric AS month_total,COALESCE(SUM(amount),0)::numeric AS all_total FROM app_platform_expenses`,
          sql`SELECT enabled,days_before,alert_days FROM app_platform_notification_settings WHERE id=1 LIMIT 1`,
          sql`SELECT id,category,description,renewal_date,amount FROM app_platform_expenses WHERE renewal_date BETWEEN CURRENT_DATE AND CURRENT_DATE+30 ORDER BY renewal_date ASC LIMIT 100`,
          sql`SELECT l.id,l.expires_at,b.name AS business_name,l.plan FROM app_licenses l JOIN businesses b ON b.id=l.business_id WHERE l.status='active' AND l.expires_at IS NOT NULL AND l.expires_at BETWEEN CURRENT_DATE AND CURRENT_DATE+30 ORDER BY l.expires_at ASC LIMIT 200`,
          sql`SELECT COALESCE(SUM(amount),0)::numeric AS month_license_income FROM app_license_payments WHERE voided_at IS NULL AND date_trunc('month',paid_at AT TIME ZONE 'America/Asuncion')=date_trunc('month',now() AT TIME ZONE 'America/Asuncion')`
        ]);
        return send(res,200,{expenses:rows,totals:totals[0]||{month_total:0,all_total:0},settings:settings[0]||{enabled:true,days_before:15},upcomingServices,upcomingLicenses,licenseIncome:licenseIncome[0]||{month_license_income:0}});
      }
      if(req.method==='POST'){
        const input=body(req);
        if(input.kind==='settings'){
          const enabled=input.enabled===true;
          const rawDays=Array.isArray(input.alertDays)?input.alertDays:(input.daysBefore!==undefined?[input.daysBefore]:[15]);
          const alertDays=[...new Set(rawDays.map(Number).filter(n=>Number.isInteger(n)&&n>=0&&n<=90))].sort((a,b)=>b-a);
          if(!alertDays.length||alertDays.length>10||alertDays.length!==rawDays.length)return send(res,400,{error:'Configurá entre 1 y 10 alertas distintas, con anticipación de 0 a 90 días.'});
          const daysBefore=Math.max(...alertDays);
          const rows=await sql`INSERT INTO app_platform_notification_settings(id,enabled,days_before,alert_days,updated_by,updated_at) VALUES(1,${enabled},${daysBefore},${alertDays}::integer[],${admin.id},NOW()) ON CONFLICT(id) DO UPDATE SET enabled=EXCLUDED.enabled,days_before=EXCLUDED.days_before,alert_days=EXCLUDED.alert_days,updated_by=EXCLUDED.updated_by,updated_at=NOW() RETURNING enabled,days_before,alert_days`;
          return send(res,200,{ok:true,settings:rows[0]});
        }
        const category=String(input.category||'').trim().slice(0,80),description=String(input.description||'').trim().slice(0,240),amount=parseMoney(input.amount),recurrence=['one_time','monthly','annual'].includes(input.recurrence)?input.recurrence:'one_time',notes=String(input.notes||'').trim().slice(0,500),date=String(input.date||''),renewalDate=String(input.renewalDate||'');
        if(!category||!description||!Number.isFinite(amount)||amount<=0)return send(res,400,{error:'Ingresá categoría, descripción e importe mayor que cero.'});
        if(date&&!validISODate(date))return send(res,400,{error:'La fecha del gasto no es válida.'});
        if(renewalDate&&!validISODate(renewalDate))return send(res,400,{error:'La fecha de renovación no es válida.'});
        const rows=await sql`INSERT INTO app_platform_expenses(expense_date,category,description,amount,recurrence,renewal_date,notes,created_by) VALUES(${date||null}::date,${category},${description},${amount},${recurrence},${renewalDate||null}::date,${notes},${admin.id}) RETURNING id,expense_date,category,description,amount,recurrence,renewal_date,notes,created_at`;
        return send(res,201,{ok:true,expense:rows[0]});
      }
      if(req.method==='DELETE'){
        const id=String(body(req).id||'');if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Registro no válido.'});
        const rows=await sql`DELETE FROM app_platform_expenses WHERE id=${id} RETURNING id`;
        return send(res,200,{ok:true,deleted:rows.length});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if(path==='/api/admin/private-finance'){
      const admin=await authenticated(req,res,true);if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const requestedMonth=String(req.query?.month||new Date().toLocaleDateString('sv-SE',{timeZone:'America/Asuncion'}).slice(0,7));
        if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth))return send(res,400,{error:'El mes solicitado no es válido.'});
        const monthStart=requestedMonth+'-01';
        const [notes,entries,totals]=await Promise.all([
          sql`SELECT id,title,content,created_at,updated_at FROM app_admin_private_notes ORDER BY updated_at DESC,created_at DESC LIMIT 200`,
          sql`SELECT f.id,f.entry_date::text AS entry_date,f.entry_type,f.concept,f.amount,f.payment_method,f.notes,f.created_at,
              p.id AS payment_id,p.voided_at,p.void_reason,p.voided_by
            FROM app_admin_finance_entries f LEFT JOIN app_license_payments p ON p.id=f.id
            ORDER BY f.entry_date DESC,f.created_at DESC LIMIT 500`,
          sql`SELECT COALESCE(SUM(amount) FILTER(WHERE entry_type='income'),0)::numeric AS income,COALESCE(SUM(amount) FILTER(WHERE entry_type='expense'),0)::numeric AS expense FROM app_admin_finance_entries f WHERE NOT EXISTS (SELECT 1 FROM app_license_payments p WHERE p.id=f.id AND p.voided_at IS NOT NULL) AND entry_date>=${monthStart}::date AND entry_date<(${monthStart}::date+INTERVAL '1 month')`
        ]);
        return send(res,200,{notes,entries,totals:totals[0]||{income:0,expense:0},month:requestedMonth},{'Cache-Control':'no-store, max-age=0'});
      }
      if(req.method==='POST'){
        const input=body(req),kind=String(input.kind||'');
        if(kind==='note'){
          const title=String(input.title||'').trim().slice(0,160)||'Nota',content=String(input.content||'').trim().slice(0,4000);
          if(!content)return send(res,400,{error:'Escribí el contenido de la nota.'});
          const rows=await sql`INSERT INTO app_admin_private_notes(title,content,created_by) VALUES(${title},${content},${admin.id}) RETURNING id,title,content,created_at,updated_at`;
          return send(res,201,{ok:true,note:rows[0]});
        }
        if(kind==='entry'){
          const type=String(input.type||''),concept=String(input.concept||'').trim().slice(0,240),amount=parseMoney(input.amount),date=String(input.date||''),method=String(input.paymentMethod||'').trim().slice(0,60);
          if(!['income','expense'].includes(type)||!concept||!Number.isFinite(amount)||amount<=0)return send(res,400,{error:'Completá tipo, concepto e importe mayor que cero.'});
          if(!validISODate(date))return send(res,400,{error:'La fecha no es válida.'});
          const rows=await sql`INSERT INTO app_admin_finance_entries(entry_date,entry_type,concept,amount,payment_method,created_by) VALUES(${date}::date,${type},${concept},${amount},${method},${admin.id}) RETURNING id,entry_date,entry_type,concept,amount,payment_method,created_at`;
          return send(res,201,{ok:true,entry:rows[0]});
        }
        return send(res,400,{error:'Tipo de registro no válido.'});
      }
      if(req.method==='DELETE'){
        const input=body(req),id=String(input.id||''),kind=String(input.kind||'');
        if(!/^[0-9a-f-]{36}$/i.test(id)||!['note','entry'].includes(kind))return send(res,400,{error:'Registro no válido.'});
        const rows=kind==='note'
          ? await sql`DELETE FROM app_admin_private_notes WHERE id=${id} RETURNING id`
          : await sql`DELETE FROM app_admin_finance_entries WHERE id=${id}
              AND COALESCE(notes,'') NOT LIKE 'license_payment:%'
              AND NOT EXISTS(SELECT 1 FROM app_license_payments p WHERE p.id=app_admin_finance_entries.id) RETURNING id`;
        if(kind==='entry'&&!rows.length)return send(res,409,{error:'Registro inexistente o protegido. Para corregir un ingreso de licencia usá Anular cobro.'});
        return send(res,200,{ok:true,deleted:rows.length});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/business/version') {
      const user=await authenticated(req,res,false); if(!user)return;
      if(user.is_platform_admin===true)return send(res,200,{action:'current',platformAdmin:true});
      const businessId=String(user.business_id||''),buildVersion=String(req.query?.build||'').trim().slice(0,40);
      if(!businessId)return send(res,400,{error:'La cuenta no está asociada a un negocio.'});
      if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(buildVersion))return send(res,400,{error:'Versión del programa no válida.'});
      const sql=db();
      const rows=await sql`SELECT bv.business_id,bv.installed_release_id,bv.target_release_id,
        installed.version AS installed_version,target.version AS target_version,target.artifact_url,target.artifact_sha256,
        target.delivery_ready,target.status AS target_status
        FROM app_business_versions bv
        LEFT JOIN app_releases installed ON installed.id=bv.installed_release_id
        LEFT JOIN app_releases target ON target.id=bv.target_release_id
        WHERE bv.business_id=${businessId} LIMIT 1`;
      if(!rows.length)return send(res,404,{error:'Este negocio todavía no tiene una versión asignada.'});
      const version=rows[0];
      if(version.target_status==='published'&&version.delivery_ready===true&&version.target_version&&version.target_version!==buildVersion){
        if(!(/^\/releases\/[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?\/app\.bundle\.html$/.test(String(version.artifact_url||'')) || /^\/api\/releases\/[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(String(version.artifact_url||''))))
          return send(res,409,{error:'El paquete asignado no tiene una ruta segura dentro de MATTSYSTEM.'});
        return send(res,200,{action:'redirect',version:version.target_version,artifactUrl:version.artifact_url,sha256:version.artifact_sha256});
      }
      if(version.target_version===buildVersion&&version.target_release_id&&version.installed_release_id!==version.target_release_id){
        await sql`INSERT INTO app_business_version_history(business_id,from_release_id,to_release_id,change_reason)
          VALUES(${businessId},${version.installed_release_id},${version.target_release_id},'runtime_acknowledged')`;
        await sql`UPDATE app_business_versions SET installed_release_id=target_release_id,assigned_at=NOW(),updated_at=NOW()
          WHERE business_id=${businessId} AND target_release_id=${version.target_release_id}`;
        await sql`UPDATE app_version_upgrade_requests SET status='applied',applied_at=NOW(),updated_at=NOW()
          WHERE business_id=${businessId} AND to_release_id=${version.target_release_id} AND status='paid'`;
        return send(res,200,{action:'installed',version:buildVersion,previousVersion:version.installed_version});
      }
      return send(res,200,{action:'current',version:version.installed_version||buildVersion,targetVersion:version.target_version||null});
    }
    if (path.startsWith('/api/releases/')) {
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      const user=await authenticated(req,res,false);if(!user)return;
      const version=String(path.slice('/api/releases/'.length)||'').trim();
      if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(version))return send(res,400,{error:'Versión de paquete no válida.'});
      const sql=db();
      const rows=await sql`SELECT artifact_content FROM app_releases WHERE version=${version} AND status='published' AND delivery_ready=TRUE LIMIT 1`;
      if(!rows.length||!rows[0].artifact_content)return send(res,404,{error:'No se encontró el paquete publicado.'});
      res.statusCode=200;res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Cache-Control','no-store, max-age=0');
      res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','strict-origin-when-cross-origin');
      res.end(rows[0].artifact_content);return;
    }
    if (path === '/api/admin/version-deployments') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      if(req.method!=='GET')return send(res,405,{error:'Método no permitido.'});
      return send(res,200,await getVersionDeployments());
    }
    if (path === '/api/admin/releases') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const releases=await sql`SELECT r.id,r.version,r.title,r.summary,r.details,r.artifact_url,r.artifact_sha256,r.artifact_bytes,r.runtime_compatible,r.status,r.delivery_ready,r.published_at,r.created_at,r.updated_at,
          (SELECT COUNT(*)::int FROM app_business_versions bv WHERE bv.installed_release_id=r.id) AS installed_businesses,
          (SELECT COUNT(*)::int FROM app_business_versions bv WHERE bv.target_release_id=r.id AND bv.installed_release_id IS DISTINCT FROM bv.target_release_id) AS pending_businesses
          FROM app_releases r ORDER BY published_at DESC NULLS LAST,created_at DESC`;
        return send(res,200,{releases});
      }
      if(req.method==='POST'){
        const input=body(req),version=String(input.version||'').trim(),title=String(input.title||'').trim().slice(0,160),
          summary=String(input.summary||'').trim().slice(0,500),details=String(input.details||'').trim();
        if(!/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(version)||!title)
          return send(res,400,{error:'Ingresá una versión semántica válida (ej. 2.1.0) y un título.'});
        let artifactContent=typeof input.artifactContent==='string'?input.artifactContent:'';
        if(!artifactContent&&input.captureCurrentBuild===true){
          const deploymentHost=String(process.env.VERCEL_URL||'').trim();
          if(!deploymentHost)return send(res,503,{error:'No se pudo identificar la versión desplegada. Subí el archivo HTML del paquete.'});
          const snapshot=await fetch('https://'+deploymentHost+'/app.bundle.html',{cache:'no-store'});
          if(!snapshot.ok)return send(res,502,{error:'No se pudo capturar el paquete de la versión desplegada.'});
          artifactContent=await snapshot.text();
        }
        const versionMeta=/(<meta\s+name=["']mattsystem-version["']\s+content=["'])[^"']+(["'])/i;
        if(versionMeta.test(artifactContent))artifactContent=artifactContent.replace(versionMeta,(_,prefix,suffix)=>prefix+version+suffix);
        const artifactBytes=artifactContent?Buffer.byteLength(artifactContent,'utf8'):null;
        const artifactSha=artifactContent?crypto.createHash('sha256').update(artifactContent,'utf8').digest('hex'):'';
        const artifactUrl=artifactContent?'/api/releases/'+version:'';
        const runtimeCompatible=!!(artifactContent&&artifactContent.toLowerCase().includes('<!doctype html')&&artifactContent.includes('</html>')&&artifactContent.includes('<meta name="mattsystem-version" content="'+version+'">')&&artifactContent.includes('/api/business/version?build=')&&artifactContent.includes("crypto.subtle.digest('SHA-256'"));
        const publish=input.publish===true;
        const duplicate=await sql`SELECT id FROM app_releases WHERE version=${version} LIMIT 1`;
        if(duplicate.length)return send(res,409,{error:'Ese número de versión ya está registrado. Usá uno nuevo.'});
        const latestPublished=await sql`SELECT version FROM app_releases WHERE status='published' ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1`;
        if(latestPublished.length&&!isNewerVersion(version,latestPublished[0].version))return send(res,409,{error:'La nueva versión debe ser superior a la última versión publicada.'});
        if(artifactBytes!==null&&artifactBytes>4000000)return send(res,413,{error:'El paquete supera el máximo permitido de 4 MB.'});
        const ready=!!(artifactContent&&artifactSha&&artifactBytes&&runtimeCompatible);
        if(publish&&!ready)return send(res,409,{error:'No se puede publicar: el paquete debe contener el runtime compatible y su versión identificada.'});
        const rows=await sql`INSERT INTO app_releases(version,title,summary,details,artifact_url,artifact_sha256,artifact_bytes,runtime_compatible,artifact_content,status,delivery_ready,published_at,created_by)
          VALUES(${version},${title},${summary},${details},NULLIF(${artifactUrl},''),NULLIF(${artifactSha},''),${artifactBytes},${runtimeCompatible},NULLIF(${artifactContent},''),
          CASE WHEN ${publish}::boolean THEN 'published' ELSE 'draft' END,${ready},CASE WHEN ${publish}::boolean THEN NOW() ELSE NULL END,${admin.id})
          RETURNING id,version,title,summary,details,artifact_url,artifact_sha256,artifact_bytes,runtime_compatible,status,delivery_ready,published_at,created_at,updated_at`;
        if(publish){
          await sql`INSERT INTO app_business_versions(business_id,installed_release_id,target_release_id,updated_by)
            SELECT b.id,bv.installed_release_id,${rows[0].id},${admin.id}
            FROM businesses b JOIN app_business_versions bv ON bv.business_id=b.id
            WHERE EXISTS(SELECT 1 FROM app_licenses l WHERE l.business_id=b.id AND l.status='active' AND l.is_trial=FALSE AND (l.billing_cycle IN ('monthly','annual') OR (l.billing_cycle IS NULL AND l.monthly_amount>0)))
            ON CONFLICT(business_id) DO UPDATE SET target_release_id=EXCLUDED.target_release_id,updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
        }
        await sql`INSERT INTO app_audit_logs(actor_user_id,action,entity_type,entity_id,details)
          VALUES(${admin.id},'release.created','release',${rows[0].id},${JSON.stringify({version,published:publish,deliveryReady:ready})}::jsonb)`;
        return send(res,201,{release:rows[0]});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Versión no válida.'});
        const oldRows=await sql`SELECT * FROM app_releases WHERE id=${id} LIMIT 1`;
        if(!oldRows.length)return send(res,404,{error:'No se encontró la versión.'});
        const old=oldRows[0],artifactUrl=old.artifact_url,artifactSha=old.artifact_sha256,
          artifactBytes=old.artifact_bytes,runtimeCompatible=old.runtime_compatible;
        const contentHash=old.artifact_content?crypto.createHash('sha256').update(old.artifact_content,'utf8').digest('hex'):'';
        const ready=!!(old.artifact_content&&artifactUrl==='/api/releases/'+old.version&&artifactSha===contentHash&&Number(artifactBytes)===Buffer.byteLength(old.artifact_content,'utf8')&&runtimeCompatible),publish=input.publish===true;
        if(publish&&!ready)return send(res,409,{error:'No se puede publicar sin un paquete verificable.'});
        if(publish){
          const latestPublished=await sql`SELECT version FROM app_releases WHERE status='published' AND id<>${id} ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1`;
          if(latestPublished.length&&!isNewerVersion(old.version,latestPublished[0].version))return send(res,409,{error:'Solo se puede publicar una versión superior a la última versión estable.'});
        }
        const rows=await sql`UPDATE app_releases SET title=${input.title===undefined?old.title:String(input.title).trim().slice(0,160)},
          summary=${input.summary===undefined?old.summary:String(input.summary).trim().slice(0,500)},
          details=${input.details===undefined?old.details:String(input.details).trim()},
          artifact_url=NULLIF(${artifactUrl},''),artifact_sha256=NULLIF(${artifactSha},''),artifact_bytes=${artifactBytes},runtime_compatible=${runtimeCompatible},
          delivery_ready=${ready},status=CASE WHEN ${publish}::boolean THEN 'published' ELSE status END,
          published_at=CASE WHEN ${publish}::boolean THEN COALESCE(published_at,NOW()) ELSE published_at END,updated_at=NOW()
          WHERE id=${id} RETURNING id,version,title,summary,details,artifact_url,artifact_sha256,artifact_bytes,runtime_compatible,status,delivery_ready,published_at,created_at,updated_at`;
        if(publish){
          await sql`INSERT INTO app_business_versions(business_id,installed_release_id,target_release_id,updated_by)
            SELECT b.id,bv.installed_release_id,${id},${admin.id} FROM businesses b JOIN app_business_versions bv ON bv.business_id=b.id
            WHERE EXISTS(SELECT 1 FROM app_licenses l WHERE l.business_id=b.id AND l.status='active' AND l.is_trial=FALSE AND (l.billing_cycle IN ('monthly','annual') OR (l.billing_cycle IS NULL AND l.monthly_amount>0)))
            ON CONFLICT(business_id) DO UPDATE SET target_release_id=EXCLUDED.target_release_id,updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
        }
        return send(res,200,{release:rows[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/business-versions') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT b.id AS business_id,b.name,b.active,
          installed.version AS installed_version,installed.id AS installed_release_id,
          target.version AS target_version,target.id AS target_release_id,target.delivery_ready AS target_delivery_ready,
          CASE WHEN lic.status IS NULL THEN 'missing' WHEN lic.is_trial THEN 'trial' WHEN lic.billing_cycle IS NOT NULL THEN lic.billing_cycle WHEN lic.monthly_amount>0 THEN 'monthly' WHEN lic.expires_at IS NULL THEN 'permanent' ELSE 'fixed_term' END AS license_mode,
          COALESCE(lic.status,'missing') AS license_status,
          COALESCE((SELECT json_agg(json_build_object('release_id',v.release_id,'version',v.version))
            FROM (SELECT h.to_release_id AS release_id,tr.version FROM app_business_version_history h JOIN app_releases tr ON tr.id=h.to_release_id WHERE h.business_id=b.id
              UNION SELECT h.from_release_id AS release_id,fr.version FROM app_business_version_history h JOIN app_releases fr ON fr.id=h.from_release_id WHERE h.business_id=b.id AND h.from_release_id IS NOT NULL) v),'[]'::json) AS version_history,
          (SELECT COUNT(*)::int FROM app_version_upgrade_requests u WHERE u.business_id=b.id AND u.status NOT IN ('applied','rejected','cancelled')) AS open_upgrade_requests
          FROM businesses b LEFT JOIN app_business_versions bv ON bv.business_id=b.id
          LEFT JOIN app_releases installed ON installed.id=bv.installed_release_id
          LEFT JOIN app_releases target ON target.id=bv.target_release_id
          LEFT JOIN LATERAL(SELECT l.status,l.is_trial,l.monthly_amount,l.expires_at,l.billing_cycle FROM app_licenses l WHERE l.business_id=b.id
            ORDER BY (l.status='active') DESC,l.created_at DESC LIMIT 1) lic ON TRUE
          WHERE NOT EXISTS(SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=b.id::text AND t.restored_at IS NULL)
          ORDER BY b.name`;
        return send(res,200,{businesses:rows});
      }
      if(req.method==='POST'){
        const input=body(req),action=String(input.action||''),releaseId=String(input.releaseId||'');
        if(action==='rollback'){
          const businessId=String(input.businessId||'');
          if(!/^[0-9a-f-]{36}$/i.test(businessId)||!/^[0-9a-f-]{36}$/i.test(releaseId))return send(res,400,{error:'Negocio o versión de respaldo inválidos.'});
          const lic=await sql`SELECT status,is_trial,monthly_amount,expires_at,billing_cycle FROM app_licenses WHERE business_id=${businessId} ORDER BY (status='active') DESC,created_at DESC LIMIT 1`;
          if(!lic.length||lic[0].status!=='active'||lic[0].is_trial||!(lic[0].billing_cycle==='permanent'||(!lic[0].billing_cycle&&lic[0].expires_at==null&&Number(lic[0].monthly_amount||0)===0)))return send(res,409,{error:'El retorno manual a versiones anteriores está reservado a licencias de pago único/permanentes.'});
          const release=await sql`SELECT id,version,delivery_ready,status FROM app_releases WHERE id=${releaseId} LIMIT 1`;
          if(!release.length||release[0].status!=='published'||release[0].delivery_ready!==true)return send(res,409,{error:'La versión de respaldo no tiene un paquete publicado y verificable.'});
          const current=await sql`SELECT installed_release_id FROM app_business_versions WHERE business_id=${businessId} LIMIT 1`;
          if(!current.length)return send(res,404,{error:'El negocio todavía no tiene versión instalada.'});
          const history=await sql`SELECT id FROM app_business_version_history WHERE business_id=${businessId} AND (to_release_id=${releaseId} OR from_release_id=${releaseId}) LIMIT 1`;
          if(current[0].installed_release_id!==releaseId&&!history.length)return send(res,403,{error:'Solo se puede volver a una versión que este negocio ya tuvo instalada.'});
          await sql`UPDATE app_business_versions SET target_release_id=${releaseId},updated_at=NOW(),updated_by=${admin.id} WHERE business_id=${businessId}`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            VALUES(${businessId},${admin.id},'release.rollback_assigned','business',${businessId},${JSON.stringify({version:release[0].version})}::jsonb)`;
          return send(res,200,{assigned:1,rollback:true,release:release[0]});
        }
        const ids=[...new Set((Array.isArray(input.businessIds)?input.businessIds:[]).map(String))];
        if(!ids.length||ids.length>200||ids.some(id=>!/^[0-9a-f-]{36}$/i.test(id))||!/^[0-9a-f-]{36}$/i.test(releaseId))
          return send(res,400,{error:'Seleccioná una versión y uno o más negocios válidos.'});
        const release=await sql`SELECT id,version,delivery_ready,status FROM app_releases WHERE id=${releaseId} LIMIT 1`;
        if(!release.length||release[0].status!=='published'||release[0].delivery_ready!==true)
          return send(res,409,{error:'Esta versión todavía no tiene un paquete publicado y verificable.'});
        const latest=await sql`SELECT id FROM app_releases WHERE status='published' AND delivery_ready=TRUE ORDER BY published_at DESC NULLS LAST,created_at DESC LIMIT 1`;
        if(!latest.length||latest[0].id!==releaseId)return send(res,409,{error:'Los negocios con mensualidad solo pueden recibir la versión estable más reciente.'});
        const businesses=await sql`SELECT b.id,COALESCE(l.monthly_amount,0) AS monthly_amount,COALESCE(l.is_trial,FALSE) AS is_trial,
          l.expires_at,l.billing_cycle,lic.status AS license_status
          FROM businesses b LEFT JOIN LATERAL(SELECT status,is_trial,monthly_amount,expires_at,billing_cycle FROM app_licenses x
            WHERE x.business_id=b.id ORDER BY (x.status='active') DESC,x.created_at DESC LIMIT 1) l ON TRUE
          LEFT JOIN LATERAL(SELECT status FROM app_licenses x WHERE x.business_id=b.id ORDER BY (x.status='active') DESC,x.created_at DESC LIMIT 1) lic ON TRUE
          WHERE b.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)`;
        if(businesses.length!==ids.length)return send(res,404,{error:'Uno o más negocios no existen.'});
        if(businesses.some(b=>b.license_status!=='active'))return send(res,409,{error:'Solo se pueden asignar versiones a negocios con licencia activa.'});
        const permanent=businesses.filter(b=>!b.is_trial&&(b.billing_cycle==='permanent'||(!b.billing_cycle&&Number(b.monthly_amount||0)===0)));
        if(permanent.length)return send(res,409,{error:'Las licencias permanentes requieren aceptación y pago registrados en Solicitudes de mejora antes de actualizarse.',permanentBusinessIds:permanent.map(b=>b.id)});
        const trial=businesses.filter(b=>b.is_trial);
        if(trial.length)return send(res,409,{error:'Las pruebas gratuitas no se pueden actualizar mediante una asignación comercial.'});
        await sql`INSERT INTO app_business_versions(business_id,installed_release_id,target_release_id,updated_by)
          SELECT b.id,bv.installed_release_id,${releaseId},${admin.id} FROM businesses b
          LEFT JOIN app_business_versions bv ON bv.business_id=b.id
          WHERE b.id IN (SELECT jsonb_array_elements_text(${JSON.stringify(ids)}::jsonb)::uuid)
          ON CONFLICT(business_id) DO UPDATE SET target_release_id=EXCLUDED.target_release_id,updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
        await sql`INSERT INTO app_audit_logs(actor_user_id,action,entity_type,entity_id,details)
          VALUES(${admin.id},'release.assignment_created','release',${releaseId},${JSON.stringify({businessIds:ids,version:release[0].version})}::jsonb)`;
        return send(res,200,{assigned:ids.length,release:release[0]});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/admin/version-upgrades') {
      const admin=await authenticated(req,res,true); if(!admin)return;
      const sql=db();
      if(req.method==='GET'){
        const rows=await sql`SELECT u.*,b.name AS business_name,fr.version AS from_version,tr.version AS to_version
          FROM app_version_upgrade_requests u JOIN businesses b ON b.id=u.business_id
          LEFT JOIN app_releases fr ON fr.id=u.from_release_id JOIN app_releases tr ON tr.id=u.to_release_id
          ORDER BY u.created_at DESC LIMIT 300`;
        return send(res,200,{requests:rows});
      }
      if(req.method==='POST'){
        const input=body(req),action=String(input.action||''),businessId=String(input.businessId||''),releaseId=String(input.releaseId||'');
        if(action==='record-permanent-upgrade'){
          if(!/^[0-9a-f-]{36}$/i.test(businessId)||!/^[0-9a-f-]{36}$/i.test(releaseId))return send(res,400,{error:'Negocio o versión inválidos.'});
          const amount=Number(input.amount),accepted=input.clientAccepted===true,paid=input.paymentReceived===true,
            paymentReference=String(input.paymentReference||'').trim().slice(0,160),notes=String(input.notes||'').trim().slice(0,3000);
          if(!Number.isFinite(amount)||amount<=0||!accepted||!paid||!paymentReference)
            return send(res,400,{error:'Para autorizar una mejora permanente registrá el importe, aceptación del cliente, pago recibido y referencia del pago.'});
          const release=await sql`SELECT id,version,delivery_ready,status FROM app_releases WHERE id=${releaseId} LIMIT 1`;
          if(!release.length||release[0].status!=='published'||release[0].delivery_ready!==true)return send(res,409,{error:'La versión no tiene un paquete publicado y verificable.'});
          const lic=await sql`SELECT id,status,is_trial,monthly_amount,expires_at,billing_cycle FROM app_licenses WHERE business_id=${businessId} ORDER BY (status='active') DESC,created_at DESC LIMIT 1`;
          if(!lic.length||lic[0].status!=='active'||lic[0].is_trial||!(lic[0].billing_cycle==='permanent'||(!lic[0].billing_cycle&&lic[0].expires_at==null&&Number(lic[0].monthly_amount||0)===0)))return send(res,409,{error:'Este flujo es exclusivo para licencias permanentes activas.'});
          const current=await sql`SELECT bv.installed_release_id,bv.target_release_id FROM app_business_versions bv WHERE bv.business_id=${businessId} LIMIT 1`;
          if(current[0]?.installed_release_id===releaseId||current[0]?.target_release_id===releaseId)
            return send(res,409,{error:'Ese negocio ya tiene esa versión instalada o asignada.'});
          if(current[0]?.installed_release_id){
            const installed=await sql`SELECT version FROM app_releases WHERE id=${current[0].installed_release_id} LIMIT 1`;
            if(installed.length){
              const nextParts=release[0].version.split(/[+-]/)[0].split('.').map(Number),currentParts=installed[0].version.split(/[+-]/)[0].split('.').map(Number);
              let isNewer=false;for(let i=0;i<3;i++){if(nextParts[i]!==currentParts[i]){isNewer=nextParts[i]>currentParts[i];break;}}
              if(!isNewer)return send(res,409,{error:'Una mejora de licencia permanente debe ser una versión superior. Para volver atrás usá Revertir.'});
            }
          }
          const rows=await sql`INSERT INTO app_version_upgrade_requests(business_id,from_release_id,to_release_id,quoted_amount,client_accepted_at,paid_at,payment_reference,status,notes,created_by,approved_by)
            VALUES(${businessId},${current[0]?.installed_release_id||null},${releaseId},${amount},NOW(),NOW(),${paymentReference},'paid',${notes},${admin.id},${admin.id}) RETURNING *`;
          await sql`INSERT INTO app_business_versions(business_id,installed_release_id,target_release_id,updated_by)
            VALUES(${businessId},${current[0]?.installed_release_id||null},${releaseId},${admin.id})
            ON CONFLICT(business_id) DO UPDATE SET target_release_id=EXCLUDED.target_release_id,updated_at=NOW(),updated_by=EXCLUDED.updated_by`;
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details)
            VALUES(${businessId},${admin.id},'release.permanent_upgrade_paid','business',${businessId},${JSON.stringify({requestId:rows[0].id,release:release[0].version,amount,paymentReference})}::jsonb)`;
          return send(res,201,{request:rows[0],authorized:true,message:'Aceptación y pago registrados. La actualización queda autorizada; la instalación se confirmará cuando el runtime cargue el paquete.'});
        }
        return send(res,400,{error:'Acción de mejora no reconocida.'});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/release-notes') {
      const user=await authenticated(req,res,false); if(!user) return;
      const sql=db();
      const isAdmin=user.is_platform_admin===true;
      if(req.method==='GET'){
        const rows=isAdmin
          ? await sql`SELECT id,title,version,category,summary,content,published,published_at,created_at,updated_at FROM app_release_notes ORDER BY COALESCE(published_at,created_at) DESC LIMIT 200`
          : await sql`SELECT id,title,version,category,summary,content,published,published_at,created_at FROM app_release_notes WHERE published=TRUE ORDER BY COALESCE(published_at,created_at) DESC LIMIT 100`;
        return send(res,200,{items:rows});
      }
      if(!isAdmin)return send(res,403,{error:'Solo el administrador puede gestionar novedades.'});
      if(req.method==='POST'){
        const input=body(req),title=String(input.title||'').trim().slice(0,140),version=String(input.version||'').trim().slice(0,40),category=['mejora','funcion','seguridad','mantenimiento','correccion'].includes(input.category)?input.category:'mejora',summary=String(input.summary||'').trim().slice(0,500),content=String(input.content||'').trim(),published=input.published===true;
        if(!title||!content)return send(res,400,{error:'Completá el título y el detalle de la novedad.'});
        const rows=await sql`INSERT INTO app_release_notes(title,version,category,summary,content,published,published_at,created_by) VALUES(${title},${version},${category},${summary},${content},${published},CASE WHEN ${published}::boolean THEN NOW() ELSE NULL END,${user.id}) RETURNING id,title,version,category,summary,content,published,published_at,created_at`;
        return send(res,201,{ok:true,item:rows[0]});
      }
      if(req.method==='PATCH'){
        const input=body(req),id=String(input.id||'');
        if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Novedad no válida.'});
        const existing=await sql`SELECT * FROM app_release_notes WHERE id=${id} LIMIT 1`;
        if(!existing.length)return send(res,404,{error:'No se encontró la novedad.'});
        const old=existing[0],published=typeof input.published==='boolean'?input.published:old.published;
        const rows=await sql`UPDATE app_release_notes SET title=${input.title===undefined?old.title:String(input.title).trim().slice(0,140)},version=${input.version===undefined?old.version:String(input.version).trim().slice(0,40)},category=${input.category===undefined?old.category:(['mejora','funcion','seguridad','mantenimiento','correccion'].includes(input.category)?input.category:'mejora')},summary=${input.summary===undefined?old.summary:String(input.summary).trim().slice(0,500)},content=${input.content===undefined?old.content:String(input.content).trim()},published=${published},published_at=CASE WHEN ${published}::boolean THEN COALESCE(published_at,NOW()) ELSE NULL END,updated_at=NOW() WHERE id=${id} RETURNING id,title,version,category,summary,content,published,published_at,created_at,updated_at`;
        return send(res,200,{ok:true,item:rows[0]});
      }
      if(req.method==='DELETE'){
        const id=String(body(req).id||'');if(!/^[0-9a-f-]{36}$/i.test(id))return send(res,400,{error:'Novedad no válida.'});
        const rows=await sql`DELETE FROM app_release_notes WHERE id=${id} RETURNING id`;
        return send(res,200,{ok:true,deleted:rows.length});
      }
      return send(res,405,{error:'Método no permitido.'});
    }
    if (path === '/api/data') {
      const user=await authenticated(req,res,false); if(!user) return;
      const sql=db();
      let businessId=user.is_platform_admin===true?String(req.headers['x-business-id']||''):String(user.business_id||'');
      if(user.is_platform_admin===true&&!businessId) return send(res,400,{error:'Seleccioná un negocio desde Administración antes de acceder a sus datos. La cuenta principal no pertenece a ningún negocio.'});
      if(!businessId) return send(res,400,{error:'No hay un negocio asignado a esta cuenta.'});
      // [deploy] Los empleados no pueden leer ni reemplazar el estado operativo completo.
      // Hasta que exista un modelo de operaciones individuales con autorización por módulo,
      // se aplica denegación por defecto para evitar escalar permisos manipulando /api/data.
      if(user.is_platform_admin!==true && !['admin','supervisor'].includes(user.role))
        return send(res,403,{error:'Tu cuenta de empleado no tiene acceso directo a los datos generales. Solicitá al Dueño los permisos o una operación habilitada.'});
      const allowedQuery=sql`SELECT id FROM businesses WHERE id=${businessId} AND active=TRUE AND NOT EXISTS (SELECT 1 FROM app_trash t WHERE t.entity_type='business' AND t.entity_id=businesses.id::text AND t.restored_at IS NULL) LIMIT 1`;
      let allowed,moduleRows=[];
      if(user.is_platform_admin===true)allowed=await allowedQuery;
      else{
        const moduleQuery=sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules
          FROM app_business_config bc
          LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) ORDER BY (l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE)) DESC,l.created_at DESC LIMIT 1) lic ON TRUE
          WHERE bc.business_id=${businessId} LIMIT 1`;
        // The same signed tenant context covers both reads in one HTTP round trip.
        [allowed,moduleRows]=await sql.transaction([allowedQuery,moduleQuery]);
      }
      if(!allowed.length) return send(res,404,{error:'El negocio seleccionado no existe o está inactiva.'});
      let enabledBusinessModules=user.is_platform_admin===true?null:['dashboard'];
      if(user.is_platform_admin!==true){
        const configured=Array.isArray(moduleRows[0]?.configured_modules)?moduleRows[0].configured_modules:[];
        const licensed=moduleRows[0]?.licensed_modules;
        enabledBusinessModules=Array.isArray(licensed)?configured.filter(key=>licensed.includes(key)&&key!=='dashboard').concat(configured.includes('dashboard')?['dashboard']:[]):['dashboard'];
      }
      const moduleEnabled=key=>!Array.isArray(enabledBusinessModules)||enabledBusinessModules.includes(key);
      if(req.method==='GET'){
        const rows=await sql`SELECT st.data,st.updated_at::text AS updated_at,b.id AS business_id,b.name AS business_name,b.address AS business_address,b.phone AS business_phone,b.email AS business_email,b.ruc AS business_ruc,b.owner_name AS business_owner FROM app_state st JOIN businesses b ON b.id=st.business_id WHERE st.business_id=${businessId} LIMIT 1`;
        if(!rows.length)return send(res,200,{data:null,updatedAt:null},{'Cache-Control':'no-store, max-age=0'});
        const row=rows[0], data=row.data&&typeof row.data==='object'?row.data:{};
        // El registro businesses es la fuente principal de identidad del negocio.
        // Los datos operativos (productos, facturas, movimientos) permanecen en app_state.
        data.business={...(data.business&&typeof data.business==='object'?data.business:{}),id:row.business_id,name:row.business_name,address:row.business_address||'',phone:row.business_phone||'',email:row.business_email||'',ruc:row.business_ruc||'',owner:row.business_owner||''};
        const visibleData={...data};
        const fieldsByModule={movements:['movements','categories','paymentMethods'],invoices:['invoices'],products:['products'],inventory:['productMovements'],customers:['customers'],suppliers:['suppliers'],purchases:['purchases'],recipes:['recipes'],production:['productionBatches'],employees:['employees','employeePayments']};
        for(const [moduleKey,fields] of Object.entries(fieldsByModule))if(!moduleEnabled(moduleKey))for(const field of fields)delete visibleData[field];
        if(!moduleEnabled('movements')&&!moduleEnabled('invoices')){delete visibleData.categories;delete visibleData.paymentMethods;}
        if(moduleEnabled('movements'))visibleData.movements=await orderIncome.withCollectedOrders(sql,businessId,data.movements);
        return send(res,200,{data:visibleData,updatedAt:row.updated_at},{'Cache-Control':'no-store, max-age=0'});
      }
      if(req.method==='PUT'){
        const input=body(req); if(!input.data||typeof input.data!=='object'||Array.isArray(input.data)) return send(res,400,{error:'No se recibieron datos válidos.'});
        if(!Object.prototype.hasOwnProperty.call(input,'expectedUpdatedAt') || (input.expectedUpdatedAt!==null && (typeof input.expectedUpdatedAt!=='string' || !Number.isFinite(Date.parse(input.expectedUpdatedAt))))) return send(res,428,{error:'La versión de los datos no fue indicada. Actualizá la pantalla antes de guardar.',code:'EXPECTED_VERSION_REQUIRED'});
        // Conservar los microsegundos del token PostgreSQL; Date perdería precisión.
        const expectedUpdatedAt=input.expectedUpdatedAt;
        const data={...input.data}; delete data.users;
        if(Array.isArray(data.movements))data.movements=orderIncome.manualOnly(data.movements);
        if(user.is_platform_admin!==true && user.role==='supervisor'){
          const currentRows=await sql`SELECT data FROM app_state WHERE business_id=${businessId} LIMIT 1`;
          const current=currentRows[0]?.data&&typeof currentRows[0].data==='object'&&!Array.isArray(currentRows[0].data)?currentRows[0].data:{};
          // Identidad y preferencias globales del negocio pertenecen exclusivamente al dueño.
          for(const field of ['business','preferences']){
            if(Object.prototype.hasOwnProperty.call(current,field)) data[field]=current[field];
            else delete data[field];
          }
        }
        if(Array.isArray(enabledBusinessModules)){
          const currentRows=await sql`SELECT data FROM app_state WHERE business_id=${businessId} LIMIT 1`;
          const current=currentRows[0]?.data&&typeof currentRows[0].data==='object'&&!Array.isArray(currentRows[0].data)?currentRows[0].data:{};
          const fieldsByModule={movements:['movements'],invoices:['invoices'],products:['products'],inventory:['productMovements'],customers:['customers'],suppliers:['suppliers'],purchases:['purchases'],recipes:['recipes'],production:['productionBatches'],employees:['employees','employeePayments']};
          for(const [moduleKey,fields] of Object.entries(fieldsByModule))if(!moduleEnabled(moduleKey))for(const field of fields){if(Object.prototype.hasOwnProperty.call(current,field))data[field]=current[field];else delete data[field];}
          if(!moduleEnabled('movements')&&!moduleEnabled('invoices'))for(const field of ['categories','paymentMethods']){if(Object.prototype.hasOwnProperty.call(current,field))data[field]=current[field];else delete data[field];}
        }
        const serialized=JSON.stringify(data);
        if(Buffer.byteLength(serialized,'utf8')>900000) return send(res,413,{error:'El volumen de datos supera el límite permitido.'});
        const saved=await sql`INSERT INTO app_state(data,updated_by,business_id,updated_at) VALUES(${serialized}::jsonb,${user.id},${businessId},NOW()) ON CONFLICT(business_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW() WHERE app_state.updated_at IS NOT DISTINCT FROM ${expectedUpdatedAt}::timestamptz RETURNING updated_at::text AS updated_at`;
        if(!saved.length){
          const latest=await sql`SELECT updated_at::text AS updated_at FROM app_state WHERE business_id=${businessId} LIMIT 1`;
          return send(res,409,{error:'Otro usuario modificó los datos de este negocio. Actualizá la información antes de volver a guardar para evitar sobrescribir sus cambios.',code:'DATA_VERSION_CONFLICT',serverUpdatedAt:latest[0]?.updated_at||null},{'Cache-Control':'no-store, max-age=0'});
        }
        if(user.is_platform_admin!==true){
          const biz=await sql`SELECT name FROM businesses WHERE id=${businessId} LIMIT 1`;
          const title='Actividad en '+(biz[0]?.name||'un negocio');
          const message=user.name+' ('+user.email+') modificó información operativa. Revisá el historial para ver cuándo ocurrió.';
          await sql`INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address) VALUES(${businessId},${user.id},'business.data_updated','business_data',${businessId},${JSON.stringify({businessName:biz[0]?.name||'',updatedAt:saved[0]?.updated_at||null})}::jsonb,${requestIp(req)})`;
          await sql`INSERT INTO app_notifications(business_id,user_id,type,title,message) SELECT ${businessId},u.id,'system_activity',${title},${message} FROM app_users u WHERE u.is_platform_admin=TRUE AND u.active=TRUE AND NOT EXISTS (SELECT 1 FROM app_notifications n WHERE n.user_id=u.id AND n.type='system_activity' AND n.title=${title} AND n.message=${message} AND n.created_at>NOW()-INTERVAL '2 minutes')`;
        }
        return send(res,200,{ok:true,updatedAt:saved[0]?.updated_at||null});
      }
      return send(res,405,{error:'Método no permitido.'});
    }

    if (path === '/api/business/tools') {
      const user = await authenticated(req,res,false);
      if (!user) return;
      if (user.is_platform_admin === true || !user.business_id) return send(res,403,{error:'Seleccioná un negocio para usar estas herramientas.'});
      const role = String(user.role || '').toLowerCase();
      const manager = role === 'admin' || role === 'supervisor';
      if (!['admin','supervisor','employee'].includes(role)) return send(res,403,{error:'Tu rol no tiene acceso a estas herramientas.'});
      const sql = db();
      const businessRows = await sql`SELECT id FROM businesses WHERE id=${user.business_id} AND active=TRUE LIMIT 1`;
      if (!businessRows.length) return send(res,404,{error:'El negocio no está disponible.'});
      const moduleRows=await sql`SELECT bc.modules AS configured_modules,lic.modules AS licensed_modules FROM app_business_config bc
        LEFT JOIN LATERAL (SELECT l.modules FROM app_licenses l WHERE l.business_id=bc.business_id AND LOWER(BTRIM(l.system_name))=LOWER(BTRIM(${String(process.env.LICENSE_SYSTEM_NAME||'Mattsystem')})) AND l.status='active' AND (l.expires_at IS NULL OR l.expires_at>=CURRENT_DATE) ORDER BY l.created_at DESC LIMIT 1) lic ON TRUE
        WHERE bc.business_id=${user.business_id} LIMIT 1`;
      const configured=Array.isArray(moduleRows[0]?.configured_modules)?moduleRows[0].configured_modules:[];
      const licensed=moduleRows[0]?.licensed_modules;
      const enabledModules=Array.isArray(licensed)?configured.filter(key=>licensed.includes(key)):configured.filter(key=>key==='dashboard');
      const moduleEnabled=key=>enabledModules.includes(key);
      const canViewMovements=manager||user.permissions?.['cash.view']===true||user.permissions?.['cash.manage']===true;
      const stateRows = await sql`SELECT data,updated_at::text AS updated_at FROM app_state WHERE business_id=${user.business_id} LIMIT 1`;
      const expectedUpdatedAt=stateRows[0]?.updated_at||null;
      const source = stateRows[0]?.data && typeof stateRows[0].data === 'object' && !Array.isArray(stateRows[0].data) ? stateRows[0].data : {};
      const toolsState = source.mattsystemTools && typeof source.mattsystemTools === 'object' ? source.mattsystemTools : {};
      const tasks = Array.isArray(toolsState.tasks) ? toolsState.tasks : [];
      const attachments = Array.isArray(toolsState.attachments) ? toolsState.attachments : [];
      const importLogs = Array.isArray(toolsState.importLogs) ? toolsState.importLogs : [];
      if (req.method === 'GET') {
        const team = await sql`SELECT id,name,role,active FROM app_users WHERE business_id=${user.business_id} AND active=TRUE AND is_platform_admin=FALSE AND (${role==='admin'}::boolean OR role='employee') ORDER BY name`;
        const visibleTasks = manager ? tasks : tasks.filter(t => String(t.assignedToUserId || '') === String(user.id));
        const movementRows = canViewMovements&&moduleEnabled('movements') ? (Array.isArray(source.movements) ? source.movements : []).slice(-500).map(m => ({id:String(m.id||''),description:String(m.description||m.category||'Movimiento'),date:String(m.date||''),amount:Number(m.amount||0),type:String(m.type||'')})) : [];
        const attachmentId=String(new URL(req.url, `https://${req.headers.host || 'localhost'}`).searchParams.get('attachmentId')||'');
        if(attachmentId){
          if(!canViewMovements||!moduleEnabled('movements'))return send(res,403,{error:'No tenés permiso para consultar comprobantes.'});
          const file=attachments.find(a=>String(a.id)===attachmentId);
          if(!file)return send(res,404,{error:'No se encontró el comprobante.'});
          return send(res,200,{id:file.id,name:file.name,mime:file.mime,dataUrl:file.dataUrl});
        }
        const canViewAttachments=canViewMovements&&moduleEnabled('movements');
        const canAddAttachment=moduleEnabled('movements')&&(manager||user.permissions?.['cash.manage']===true);
        const importTargets=manager?['movements','products','invoices','customers','suppliers'].filter(moduleEnabled):[];
        const attachmentList=canViewAttachments?attachments.map(a=>{const movement=movementRows.find(m=>m.id===String(a.movementId));return {id:a.id,movementId:a.movementId,movementDescription:movement?.description||'Movimiento',name:a.name,mime:a.mime,uploadedByName:a.uploadedByName,createdAt:a.createdAt};}):[];
        return send(res,200,{tasks:visibleTasks,attachments:attachmentList,canViewAttachments,canAddAttachment,importTargets,team:manager?team:[],movements:movementRows,importLogs:manager?importLogs:[],pendingOperations:Array.isArray(toolsState.appliedOps)?toolsState.appliedOps.length:0});
      }
      if (req.method !== 'POST') return send(res,405,{error:'Método no permitido.'});
      const input = body(req);
      const operationId = String(input.operationId || '').trim();
      if (!/^[a-zA-Z0-9_-]{8,100}$/.test(operationId)) return send(res,400,{error:'La operación no tiene un identificador válido.'});
      const appliedOps = Array.isArray(toolsState.appliedOps) ? toolsState.appliedOps : [];
      if (appliedOps.includes(operationId)) return send(res,200,{ok:true,alreadyApplied:true});
      const nextTools = {...toolsState,tasks:[...tasks],attachments:[...attachments],importLogs:[...importLogs]};
      if (input.action === 'task_create') {
        if (!manager) return send(res,403,{error:'Solo el dueño o Supervisor puede asignar tareas.'});
        const title=String(input.title||'').trim().slice(0,120),description=String(input.description||'').trim().slice(0,1000);
        const assignedToUserId=String(input.assignedToUserId||'');
        const dueDate=input.dueDate?String(input.dueDate):null;
        if(!title||!assignedToUserId||!(/^[0-9a-f-]{36}$/i.test(assignedToUserId))||(dueDate&&!validISODate(dueDate)))return send(res,400,{error:'Completá el título, responsable y una fecha válida.'});
        const assigned=await sql`SELECT id,name FROM app_users WHERE id=${assignedToUserId} AND business_id=${user.business_id} AND active=TRUE AND is_platform_admin=FALSE AND (${role==='admin'}::boolean OR role='employee') LIMIT 1`;
        if(!assigned.length)return send(res,400,{error:'El responsable no pertenece a este negocio o está inactivo.'});
        nextTools.tasks.push({id:crypto.randomUUID(),title,description,assignedToUserId,assignedToName:assigned[0].name,dueDate,status:'pending',createdByUserId:user.id,createdByName:user.name,createdAt:new Date().toISOString()});
      } else if (input.action === 'task_status') {
        const taskId=String(input.taskId||''),status=String(input.status||'');
        if(!['pending','in_progress','completed'].includes(status))return send(res,400,{error:'Estado de tarea no válido.'});
        const index=nextTools.tasks.findIndex(t=>String(t.id)===taskId);
        if(index<0)return send(res,404,{error:'No se encontró la tarea.'});
        if(!manager&&String(nextTools.tasks[index].assignedToUserId||'')!==String(user.id))return send(res,403,{error:'Solo podés actualizar tus propias tareas asignadas.'});
        nextTools.tasks[index]={...nextTools.tasks[index],status,updatedAt:new Date().toISOString(),updatedByUserId:user.id};
      } else if (input.action === 'attachment_add') {
        if(!moduleEnabled('movements'))return send(res,403,{error:'El módulo de movimientos no está incluido en el plan activo de este negocio.'});
        if(role==='employee'){
          const permissions=user.permissions&&typeof user.permissions==='object'&&!Array.isArray(user.permissions)?user.permissions:{};
          if(permissions['cash.manage']!==true)return send(res,403,{error:'Tu perfil no tiene permiso para adjuntar comprobantes a movimientos.'});
        }
        const movementId=String(input.movementId||''),name=String(input.name||'').trim().replace(/[\/\\]/g,'_').replace(/[\\x00-\\x1f]/g,'_').slice(0,160),mime=String(input.mime||'').toLowerCase(),dataUrl=String(input.dataUrl||'');
        if(!movementId||!name||!['application/pdf','image/jpeg','image/png','image/webp'].includes(mime)||!dataUrl.startsWith('data:'+mime+';base64,'))return send(res,400,{error:'El comprobante debe ser PDF o imagen JPG, PNG o WEBP.'});
        const movement=(Array.isArray(source.movements)?source.movements:[]).find(m=>String(m?.id||'')===movementId);
        if(!movement)return send(res,404,{error:'No se encontró el movimiento seleccionado.'});
        const base64=dataUrl.slice(dataUrl.indexOf(',')+1);
        if(!/^[A-Za-z0-9+/=]+$/.test(base64))return send(res,400,{error:'El archivo adjunto no tiene una codificación válida.'});
        const fileBytes=Buffer.from(base64,'base64');
        if(fileBytes.length>1100000)return send(res,413,{error:'El comprobante supera el límite de 1,1 MB.'});
        if(fileBytes.toString('base64').replace(/=+$/,'')!==base64.replace(/=+$/,''))return send(res,400,{error:'El archivo adjunto no tiene una codificación válida.'});
        const signatureOk=mime==='application/pdf'?fileBytes.subarray(0,5).toString('ascii')==='%PDF-':
          mime==='image/jpeg'?fileBytes[0]===0xff&&fileBytes[1]===0xd8&&fileBytes[2]===0xff:
          mime==='image/png'?fileBytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
          mime==='image/webp'?fileBytes.subarray(0,4).toString('ascii')==='RIFF'&&fileBytes.subarray(8,12).toString('ascii')==='WEBP':false;
        if(!signatureOk)return send(res,400,{error:'El contenido del archivo no coincide con el formato seleccionado.'});
        const movementAttachments=nextTools.attachments.filter(a=>String(a.movementId)===movementId);
        if(movementAttachments.length>=5)return send(res,409,{error:'Este movimiento ya tiene el máximo de 5 comprobantes.'});
        nextTools.attachments.push({id:crypto.randomUUID(),movementId,name,mime,dataUrl,uploadedByUserId:user.id,uploadedByName:user.name,createdAt:new Date().toISOString()});
      } else if (input.action === 'import_rows') {
        if (!manager) return send(res,403,{error:'Solo el dueño o Supervisor puede importar datos.'});
        const target=String(input.target||''),rows=Array.isArray(input.rows)?input.rows:[];
        const requiredModule={movements:'movements',products:'products',invoices:'invoices',customers:'customers',suppliers:'suppliers'}[target];
        if(!requiredModule||!moduleEnabled(requiredModule))return send(res,403,{error:'Ese tipo de datos no está incluido en los módulos activos de este negocio.'});
        if(!rows.length||rows.length>1000)return send(res,400,{error:'Tipo de importación o cantidad de filas no válida (máximo 1.000).'});
        const old=Array.isArray(source[target])?source[target]:[],seen=new Set(old.map(x=>String(x?.id||''))),added=[];
        for(const row of rows){
          if(!row||typeof row!=='object'||Array.isArray(row))continue;
          let item={id:crypto.randomUUID(),createdAt:new Date().toISOString()};
          if(target==='movements'){
            const amount=parseMoney(row.amount??row.importe??row.monto);
            const type=String(row.type||row.tipo||'').toLowerCase();
            const date=String(row.date||row.fecha||'').slice(0,10);
            const description=String(row.description||row.descripcion||row.concepto||'').trim().slice(0,160);
            if(!Number.isFinite(amount)||amount<=0||!['income','expense','ingreso','gasto'].includes(type)||!validISODate(date)||!description)continue;
            item={...item,type:type==='income'||type==='ingreso'?'income':'expense',date,description,category:String(row.category||row.categoria||'Importado').slice(0,80),amount,note:String(row.note||row.observacion||'').slice(0,500)};
          }else if(target==='products'){
            const name=String(row.name||row.nombre||'').trim().slice(0,100);if(!name)continue;
            const price=parseMoney(row.price??row.precio??0);item={...item,name,category:String(row.category||row.categoria||'').slice(0,60),price:Number.isFinite(price)?Math.max(0,price):0,available:row.available===false||String(row.available||row.disponibilidad||'').toLowerCase()==='sin stock'?false:true,active:true};
          }else if(target==='invoices'){
            const customerName=String(row.customerName||row.cliente||row.customer||'').trim().slice(0,120),amount=parseMoney(row.amount??row.importe??row.monto),date=String(row.date||row.fecha||'').slice(0,10);
            if(!customerName||!Number.isFinite(amount)||amount<=0||!validISODate(date))continue;
            item={...item,customerName,amount,date,description:String(row.description||row.descripcion||'Venta importada').slice(0,160),status:'pending',paidAmount:0};
          }else{
            const name=String(row.name||row.nombre||row.razon_social||'').trim().slice(0,120);if(!name)continue;
            item={...item,name,phone:String(row.phone||row.telefono||'').slice(0,60),email:String(row.email||'').slice(0,160),address:String(row.address||row.direccion||'').slice(0,200),notes:String(row.notes||row.observaciones||'').slice(0,400)};
          }
          if(item.id&&!seen.has(item.id)){seen.add(item.id);added.push(item);}
        }
        if(!added.length)return send(res,400,{error:'No se encontraron filas válidas para importar. Revisá los encabezados y los datos.'});
        if(added.length>1000)return send(res,400,{error:'La importación supera el máximo permitido.'});
        nextTools.importLogs.push({id:crypto.randomUUID(),target,rowsAdded:added.length,createdBy:user.name,createdAt:new Date().toISOString()});
        nextTools.appliedOps=[...appliedOps,operationId].slice(-1000);
        const serializedSource={...source,[target]:old.concat(added),mattsystemTools:nextTools};
        if(Buffer.byteLength(JSON.stringify(serializedSource),'utf8')>4500000)return send(res,413,{error:'La importación supera el límite de almacenamiento del negocio.'});
        const saved=await sql`WITH saved AS (
          INSERT INTO app_state(data,updated_by,business_id,updated_at) VALUES(${JSON.stringify(serializedSource)}::jsonb,${user.id},${user.business_id},NOW())
          ON CONFLICT(business_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
          WHERE app_state.updated_at IS NOT DISTINCT FROM ${expectedUpdatedAt}::timestamptz RETURNING updated_at::text AS updated_at
        ), audited AS (
          INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address)
          SELECT ${user.business_id},${user.id},'business.tools.import_rows','business_tools',${operationId},${JSON.stringify({target,rowsAdded:added.length})}::jsonb,${requestIp(req)} FROM saved RETURNING id
        ) SELECT saved.updated_at FROM saved CROSS JOIN (SELECT COUNT(*) FROM audited) audit`;
        if(!saved.length)return send(res,409,{error:'Los datos del negocio cambiaron durante la importación. Recargá e intentá nuevamente.'});
        return send(res,200,{ok:true,rowsAdded:added.length,updatedAt:saved[0]?.updated_at||null});
      } else {
        return send(res,400,{error:'Acción no reconocida.'});
      }
      nextTools.appliedOps=[...appliedOps,operationId].slice(-1000);
      const serialized={...source,mattsystemTools:nextTools};
      if(Buffer.byteLength(JSON.stringify(serialized),'utf8')>4500000)return send(res,413,{error:'Los datos de estas herramientas superan el límite de almacenamiento.'});
      const auditAction=input.action;
      const saved=await sql`WITH saved AS (
        INSERT INTO app_state(data,updated_by,business_id,updated_at) VALUES(${JSON.stringify(serialized)}::jsonb,${user.id},${user.business_id},NOW())
        ON CONFLICT(business_id) DO UPDATE SET data=EXCLUDED.data,updated_by=EXCLUDED.updated_by,updated_at=NOW()
        WHERE app_state.updated_at IS NOT DISTINCT FROM ${expectedUpdatedAt}::timestamptz RETURNING updated_at::text AS updated_at
      ), audited AS (
        INSERT INTO app_audit_logs(business_id,actor_user_id,action,entity_type,entity_id,details,ip_address)
        SELECT ${user.business_id},${user.id},${'business.tools.'+auditAction},'business_tools',${operationId},${JSON.stringify({action:auditAction})}::jsonb,${requestIp(req)} FROM saved RETURNING id
      ) SELECT saved.updated_at FROM saved CROSS JOIN (SELECT COUNT(*) FROM audited) audit`;
      if(!saved.length)return send(res,409,{error:'Los datos del negocio cambiaron mientras trabajabas. Recargá e intentá nuevamente.'});
      return send(res,200,{ok:true,updatedAt:saved[0]?.updated_at||null});
    }
    return send(res,404,{error:'Ruta no encontrada.'});
  } catch (err) {
    if(err?.code==='MST01')return send(res,409,{code:'cash_shift_ended',error:'Terminó el turno. Abrí una caja nueva antes de cobrar.'});
    if(err?.code==='MSD01')return send(res,409,{code:'cash_previous_day',error:'Cerrá la caja del día anterior antes de registrar nuevos movimientos.'});
    if(err?.code==='MSD02')return send(res,409,{code:'cash_closed',error:'La apertura manual está activada. Abrí la caja antes de continuar.'});
    if(backupCronAuthorized){
      try{
        setRequestContext({isPlatformAdmin:true});
        const failureDb=db();
        await failureDb`INSERT INTO app_backup_log(business_id,status,storage_reference,details)
          VALUES(NULL,'failed',NULL,${JSON.stringify({source:'daily_cron',scope:'global',code:businessBackup.publicFailure(err)?.body.code||'BACKUP_UNAVAILABLE'})}::jsonb)`;
      }catch(_){console.error('No se pudo registrar el fallo del respaldo.');}
    }
    if (err && err.code==='23505') {
      const constraint=String(err.constraint||'');
      if (constraint.includes('businesses_slug')) return send(res,409,{error:'Ya existe un negocio con un nombre similar. Cambiá el nombre e intentá nuevamente.'});
      if (constraint.includes('app_users_email')) return send(res,409,{error:'Ya existe un usuario con ese correo.'});
      return send(res,409,{error:'Ya existe un registro con esos datos. Revisá los campos e intentá nuevamente.'});
    }
    if(backupCronAuthorized)console.error('Backup cron error:',businessBackup.publicFailure(err)?.body.code||'BACKUP_UNAVAILABLE');
    else console.error('API error:',err);
    await notifyAdminEmail(backupCronAuthorized?'backup_error':'server_error');
    return send(res,500,{error:'No se pudo completar la solicitud. Verificá la conexión de la base de datos.'});
  }
  });
};

module.exports._internal = {
  db, authenticated, send, body,
  runWithRequestContext: callback => requestContext.run({}, callback),
  sameOrigin, setRequestContext
};
