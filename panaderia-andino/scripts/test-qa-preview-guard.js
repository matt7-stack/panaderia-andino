'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {QA_BRANCH,managed,ready,assertReady,requiresSession}=require('../lib/qa-preview-guard');
const {isolatedEnvironment}=require('./run-isolated-qa');
const base={VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:QA_BRANCH,MS_QA_RUNTIME_GUARD:'1',MS_QA_ISOLATED:'1',MS_QA_CREDENTIALS_READY:'1',MS_QA_DATABASE_HOST:'qa-db.example.invalid',MS_QA_DATABASE_NAME:'qa',DATABASE_URL_RUNTIME_SET_ROLE:'true',DATABASE_URL_RUNTIME:'postgresql://fake:fake@qa-db.example.invalid/qa?sslmode=require',TENANT_CONTEXT_SECRET:'a'.repeat(64),SESSION_SECRET:'b'.repeat(64)};
test('only the explicitly configured dedicated preview is allowed to reach its database',()=>{
 assert.equal(managed(base),true);assert.equal(ready(base),true);assert.doesNotThrow(()=>assertReady(base));
 for(const key of ['MS_QA_ISOLATED','MS_QA_CREDENTIALS_READY','MS_QA_DATABASE_HOST','MS_QA_DATABASE_NAME','DATABASE_URL_RUNTIME','DATABASE_URL_RUNTIME_SET_ROLE','TENANT_CONTEXT_SECRET','SESSION_SECRET']){
  const env={...base};delete env[key];assert.equal(ready(env),false,key);
 }
 assert.equal(ready({...base,VERCEL_ENV:'production'}),false);
 assert.equal(ready({...base,VERCEL_GIT_COMMIT_REF:'main'}),false);
 assert.equal(ready({...base,MS_QA_RUNTIME_GUARD:undefined,MS_QA_CREDENTIALS_READY:undefined}),false);
});
test('rejects production-like, misleading, and malformed connection strings, without revealing credentials',()=>{
 for(const url of ['postgresql://fake:fake@production.example.invalid/qa','postgresql://fake:fake@qa-db.example.invalid/production','postgresql://fake:fake@qa-db.example.invalid.evil.invalid/qa','postgresql://fake:fake@qa-db.example.invalid:9999/qa','https://fake:fake@qa-db.example.invalid/qa','postgresql://fake:fake@qa-db.example.invalid/qa?host=production.example.invalid','postgresql://fake:fake@qa-db.example.invalid/qa?options=-csearch_path=public','postgresql://fake:fake@qa-db.example.invalid/qa#fragment']){
  const env={...base,DATABASE_URL_RUNTIME:url};assert.equal(ready(env),false);assert.throws(()=>assertReady(env),{message:'Isolated preview is not configured',code:'QA_PREVIEW_NOT_READY'});
 }
 assert.equal(ready({...base,DATABASE_URL_RUNTIME:'',DATABASE_URL:base.DATABASE_URL_RUNTIME}),false);
});
test('unrelated deployments have no new configuration requirement; isolated fixture runner does not inherit branch activation',()=>{
 for(const env of [{VERCEL_ENV:'production',VERCEL_GIT_COMMIT_REF:'main'},{VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'another-feature'},{}]) {assert.equal(managed(env),false);assert.equal(ready(env),true);}
 const env=isolatedEnvironment(base);assert.equal(managed(env),false);assert.equal(env.MS_QA_ISOLATED,'1');assert.equal(env.MS_QA_DATABASE_HOST,undefined);assert.equal(env.MS_QA_CREDENTIALS_READY,undefined);
});
test('QA permits only minimal anonymous entry points; data routes and catalog navigation require a session',()=>{
 for(const [path,method] of [['/api/health/ready','GET'],['/api/auth/login','POST'],['/api/auth/logout','POST'],['/api/auth/me','GET'],['/api/auth/status','GET'],['/api/maintenance/status','GET']])assert.equal(requiresSession(base,path,method),false);
 for(const [path,method] of [['/api/catalog/page','GET'],['/api/catalog/public','GET'],['/api/catalog/logo','GET'],['/api/catalog/order','POST'],['/api/catalog/order-status','GET'],['/api/admin/businesses','GET'],['/api/auth/admin-recovery','POST'],['/api/auth/signup/status','GET'],['/api/health/ready','POST'],['/any/future/path','GET']])assert.equal(requiresSession(base,path,method),true);
 assert.equal(requiresSession({VERCEL_ENV:'production'},'/api/catalog/public','GET'),false);
});
test('API returns 503 with no network when configuration is incomplete, and blocks scheduled backups when configured',()=>{
 const child=spawnSync(process.execPath,['-e',`
 const assert=require('node:assert/strict');let network=0;globalThis.fetch=async()=>{network++;throw new Error('unexpected network');};
 const handler=require('./api/[...path].js');
 async function request(url){let body;const res={setHeader(){},end(value){body=JSON.parse(value)}};await handler({method:'GET',url,headers:{host:'preview.invalid'}},res);return {status:res.statusCode,body};}
 (async()=>{delete process.env.MS_QA_CREDENTIALS_READY;const blocked=await request('/api/health/ready');assert.equal(blocked.status,503);assert.equal(blocked.body.code,'QA_PREVIEW_NOT_READY');process.env.MS_QA_CREDENTIALS_READY='1';const cron=await request('/api/internal/backup');assert.equal(cron.status,403);for(const path of ['/catalogo/qa-fixture','/catalogo/qa-fixture/logo','/api/catalog/order-status','/api/admin/businesses']){const blocked=await request(path);assert.equal(blocked.status,401);assert.equal(blocked.body.code,'QA_SIGN_IN_REQUIRED');}assert.equal(network,0);})().catch(e=>{console.error(e);process.exitCode=1});
 `],{cwd:require('node:path').resolve(__dirname,'..'),env:{...process.env,...base},encoding:'utf8'});
 assert.equal(child.status,0,child.stderr||child.stdout);
});
