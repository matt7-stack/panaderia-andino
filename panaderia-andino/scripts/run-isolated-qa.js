'use strict';
// The build also runs these tests on Vercel, where VERCEL_ENV can be
// "production" and live mail credentials can be inherited. Isolate children,
// not the deployed application. Explicit mock transports remain testable.
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const {mattsystemQa}=require('../package.json');
const {QA_BRANCH}=require('../lib/qa-preview-guard');
function isolatedEnvironment(source){
 const env={...source,MS_QA_ISOLATED:'1'};
 // Unit/browser fixtures simulate the runtime; never inherit its activation.
 if(env.VERCEL_GIT_COMMIT_REF===QA_BRANCH)delete env.VERCEL_GIT_COMMIT_REF;
 for(const key of ['MS_QA_RUNTIME_GUARD','MS_QA_CREDENTIALS_READY','MS_QA_DATABASE_HOST','MS_QA_DATABASE_NAME','MS_MANUAL_V1_KEY'])delete env[key];
 for(const key of Object.keys(env)){
  if(/^MS_ALERT_(RELAY_URL|HMAC_KEY)$/.test(key)||/^MS_SIGNUP_/.test(key)||key==='MS_SELF_SIGNUP_ENABLED')delete env[key];
 }
 return env;
}
function run(mode){
 const commands=mattsystemQa[mode];
 if(!Array.isArray(commands))throw new Error('Unknown QA suite');
 for(const args of commands){
  const result=spawnSync(process.execPath,args,{cwd:path.resolve(__dirname,'..'),env:isolatedEnvironment(process.env),stdio:'inherit'});
  if(result.error)throw result.error;
  if(result.status!==0)return result.status||1;
 }
 return 0;
}
if(require.main===module)process.exitCode=run(process.argv[2]);
module.exports={isolatedEnvironment};
