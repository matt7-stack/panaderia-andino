'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {isolatedEnvironment}=require('./run-isolated-qa');
const {createNotifier,adminEmailStatus}=require('../lib/admin-email-alerts');
const signup=require('../lib/self-signup');
const inherited={VERCEL_ENV:'production',MS_ALERT_RELAY_URL:'https://script.google.com/macros/s/example/exec',MS_ALERT_HMAC_KEY:'a'.repeat(64),MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RESEND_API_KEY:'synthetic',MS_SIGNUP_FROM:'fake@example.invalid'};
test('QA child receives an explicit no-mail flag and no inherited email credentials',()=>{
 const env=isolatedEnvironment({...inherited,OTHER:'preserved'});
 assert.equal(env.MS_QA_ISOLATED,'1');assert.equal(env.OTHER,'preserved');assert.equal(env.VERCEL_ENV,'production');
 for(const key of Object.keys(inherited).filter(k=>k.startsWith('MS_')))assert.equal(env[key],undefined,key);
 assert.equal(adminEmailStatus(env).configured,false);assert.equal(signup.config(env),null);
 assert.equal(adminEmailStatus(inherited).configured,true);assert.ok(signup.config(inherited));
});
test('even production-like configured mail is blocked in QA before any default network transport',()=>{
 const child=spawnSync(process.execPath,['-e',`
 const assert=require('node:assert/strict');
 let networkCalls=0;globalThis.fetch=async()=>{networkCalls++;throw Error('unexpected network');};
 const alert=require('./lib/admin-email-alerts'),signup=require('./lib/self-signup');
 (async()=>{
  const fake={...process.env,MS_QA_ISOLATED:undefined};
  assert.equal(alert.adminEmailStatus(process.env).configured,false);
  assert.equal(await alert.createNotifier({env:fake})('business_created'),'disabled');
  assert.equal(signup.config(process.env),null);
  await assert.rejects(signup.sendVerification(signup.config(fake),'fake@example.invalid','a'.repeat(43)),/mail disabled in QA/);
  assert.equal(networkCalls,0);
 })().catch(e=>{console.error(e);process.exitCode=1;});
 `],{cwd:require('node:path').resolve(__dirname,'..'),env:{...process.env,...inherited,MS_QA_ISOLATED:'1'},encoding:'utf8'});
 assert.equal(child.status,0,child.stderr||child.stdout);
});
test('injected mock transport can still validate a simulated production email without networking',async()=>{
 let attempts=0;const send=createNotifier({env:inherited,logger:{info(){},warn(){}},fetcher:async(_u,o)=>{attempts++;const p=JSON.parse(JSON.parse(o.body).payload);return {ok:true,json:async()=>({id:p.id,status:'accepted'})};}});
 assert.equal(await send('business_created'),'accepted');assert.equal(attempts,1);
});
