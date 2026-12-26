'use strict';

// A permanent preview must not use project-wide/production database credentials.
// Host and activation are deployment configuration, never hardcoded credentials.
const QA_BRANCH = 'qa/estabilidad-respaldos-2612';
function managed(env=process.env) {
  return env.MS_QA_RUNTIME_GUARD==='1'||env.VERCEL_GIT_COMMIT_REF===QA_BRANCH;
}
function ready(env=process.env) {
  if(!managed(env))return true;
  if(env.VERCEL_ENV!=='preview'||env.VERCEL_GIT_COMMIT_REF!==QA_BRANCH||
    env.MS_QA_ISOLATED!=='1'||env.MS_QA_CREDENTIALS_READY!=='1'||
    env.DATABASE_URL_RUNTIME_SET_ROLE!=='true'||
    !/^[a-f0-9]{64}$/i.test(env.TENANT_CONTEXT_SECRET||'')||
    typeof env.SESSION_SECRET!=='string'||env.SESSION_SECRET.length<32)return false;
  const host=String(env.MS_QA_DATABASE_HOST||'').toLowerCase();
  const database=String(env.MS_QA_DATABASE_NAME||'');
  if(!/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(host)||! /^[a-zA-Z0-9_]+$/.test(database))return false;
  try{
    const u=new URL(env.DATABASE_URL_RUNTIME||'');
    return ['postgres:','postgresql:'].includes(u.protocol)&&u.hostname===host&&
      (!u.port||u.port==='5432')&&Boolean(u.username&&u.password)&&
      u.pathname==='/'+database&&!u.hash&&
      ![...u.searchParams.keys()].some(k=>!['sslmode','channel_binding','application_name','connect_timeout'].includes(k));
  }catch(_){return false;}
}
// The QA snapshot can contain prior test records. A private preview must
// not publish copied catalogs or order-tracking data to anonymous visitors.
const ANONYMOUS = new Set([
  'GET /api/health/ready', 'GET /api/auth/status', 'GET /api/auth/me',
  'GET /api/maintenance/status', 'POST /api/auth/login', 'POST /api/auth/logout'
]);
function requiresSession(env, path, method) {
  return managed(env)&&!ANONYMOUS.has(String(method).toUpperCase()+' '+path);
}
function assertReady(env=process.env) {
  if(ready(env))return;
  const error=new Error('Isolated preview is not configured');
  error.code='QA_PREVIEW_NOT_READY';throw error;
}
module.exports={QA_BRANCH,managed,ready,assertReady,requiresSession};
