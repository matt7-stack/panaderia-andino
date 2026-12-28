'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path');
const {route,config}=require('../lib/self-signup'),{version}=require('../lib/legal-py');
const migration=fs.readFileSync(path.join(__dirname,'../migrations/20261228_versioned_signup_consent.sql'),'utf8');
const base={owner:'QA Owner',email:'qa@example.invalid',business:'QA Shop',industry:'restaurantes',plan:'basic',addons:[],trialConsent:true,termsVersion:version};
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
test('server, UI and SQL use a versioned signup; existing unversioned records are not backfilled',()=>{
 const js=fs.readFileSync(path.join(__dirname,'../registro.js'),'utf8');
 assert.match(js,/termsVersion:catalog\.termsVersion/);assert.match(migration,new RegExp(version.replaceAll('.','\\.')));
 assert.match(migration,/ADD COLUMN IF NOT EXISTS terms_version text;/);
 assert.match(migration,/terms_version=NULL/);assert.match(migration,/app_trial_claims\(business_id,license_id,accepted_by,terms_version,accepted_at\)/);
 assert.match(migration,/r\.requested_at/);assert.match(migration,/consumed_at IS NULL AND expires_at>now\(\) FOR UPDATE/);
 assert.doesNotMatch(migration,/UPDATE app_private\.self_signup SET terms_version='[^']+'/);
});
test('real signup route: consent version, synthetic transport, confirmation and replay',async()=>{
 const oldEnv={...process.env},oldFetch=global.fetch;
 let pending,mail=[],calls=0,notices=0,trans=false;
 try{
  // This process has only synthetic dependencies. No external request can occur.
  Object.assign(process.env,{MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PROVIDER:'resend',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RESEND_API_KEY:'qa-fixture-not-real',MS_SIGNUP_FROM:'qa@example.invalid'});
  delete process.env.MS_QA_ISOLATED;
  global.fetch=async(url,opts)=>{assert.equal(url,'https://api.resend.com/emails');const data=JSON.parse(opts.body);assert.deepEqual(data.to,[base.email]);if(trans)throw Error('synthetic mail failure');mail.push(data);return {ok:true};};
  const deps=(input,sameOrigin=true)=>({send:(_r,status,data)=>({status,data}),sameOrigin:()=>sameOrigin,db:()=>async(parts,...args)=>{calls++;const q=parts.join('?');
   if(q.includes('app_self_signup_catalog'))return [{catalog:{enabled:true,days:15,plans:[],addons:[]}}];
   if(q.includes('app_self_signup_start_v2')){const [email,owner,business,industry,plan,addons,token,ip,v]=args;assert.equal(v,version);assert.equal(email,base.email);assert.match(token,/^[a-f0-9]{64}$/);assert.match(ip,/^[a-f0-9]{64}$/);pending={token,v,used:false,expired:false};return [{result:'send'}];}
   if(q.includes('app_self_signup_confirm_v2')){const [token,pwd,system,v]=args;assert.equal(v,version);if(!pending||pending.token!==token||pending.used||pending.expired)return [{result:null}];pending.used=true;return [{result:{businessId:'qa-fixture',days:15}}];}
   throw Error('Unexpected query');
  },setRequestContext:x=>assert.equal(x.bootstrapMode,true),body:()=>input,validEmail:x=>x===base.email,validPassword:x=>x.length>=12,hashPassword:async()=> 'scrypt$fixture-not-a-real-password',requestIp:()=> '127.0.0.1',notifyAdminEmail:async()=>notices++});
  const run=(p,input,method='POST',same=true)=>route('/api/auth/signup/'+p,{method},{},deps(input,same));
  assert.deepEqual((await run('catalog',{},'GET')).data.termsVersion,version);const baseline=calls;
  assert.equal((await run('start',{...base,trialConsent:false})).status,400);
  assert.equal((await run('start',{...base,termsVersion:undefined})).status,409);
  assert.equal((await run('start',{...base,termsVersion:'old'})).status,409);
  assert.equal((await run('start',base,'POST',false)).status,403);
  assert.equal(calls,baseline);assert.equal(mail.length,0);
  assert.equal((await run('start',base)).status,202);assert.equal(mail.length,1);
  const token=mail[0].text.match(/#verify=([A-Za-z0-9_-]{43})/)[1];
  assert.equal(hash(token),pending.token);assert.equal(pending.v,version);assert.ok(!mail[0].text.includes(pending.token));
  assert.equal((await run('confirm',{token,password:'short'})).status,400);
  assert.equal((await run('confirm',{token,password:'QA-fictitious-only'})).status,201);
  assert.equal(notices,1);
  assert.equal((await run('confirm',{token,password:'QA-fictitious-only'})).status,409);assert.equal(notices,1);
  assert.equal((await run('start',base)).status,202);pending.expired=true;
  const expired=mail[1].text.match(/#verify=([A-Za-z0-9_-]{43})/)[1];
  assert.equal((await run('confirm',{token:expired,password:'QA-fictitious-only'})).status,409);
  trans=true;assert.equal((await run('start',base)).status,503);assert.equal(mail.length,2);
  const before=calls;process.env.MS_QA_ISOLATED='1';assert.equal(config(),null);
  assert.equal((await run('start',base)).status,503);assert.equal(calls,before);assert.equal(mail.length,2);
 }finally{for(const k of Object.keys(process.env))if(!(k in oldEnv))delete process.env[k];Object.assign(process.env,oldEnv);global.fetch=oldFetch;}
});
