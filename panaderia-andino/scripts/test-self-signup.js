'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {config,route,relayPayload,sendVerification}=require('../lib/self-signup');
const env={MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RESEND_API_KEY:'test',MS_SIGNUP_FROM:'test@example.invalid'};
test('registration explicitly enabled, HTTPS fixed origin, email configuration required',()=>{
 assert.equal(config({}),null);assert.equal(config({...env,MS_SELF_SIGNUP_ENABLED:'false'}),null);
 assert.equal(config({...env,MS_SIGNUP_PUBLIC_URL:'http://example.invalid'}),null);
 assert.equal(config({...env,MS_SIGNUP_PUBLIC_URL:'https://example.invalid/other'}),null);
 assert.equal(config({...env,MS_SIGNUP_RESEND_API_KEY:''}),null);
 assert.equal(config(env).url,'https://example.invalid');
});
test('cross-origin requests are refused before touching database',async()=>{
 const result=await route('/api/auth/signup/start',{method:'POST'},{},{sameOrigin:()=>false,send:(r,status,data)=>({status,data}),db:()=>{throw Error('DB called')}});
 assert.equal(result.status,403);
});

const relayEnv={MS_SELF_SIGNUP_ENABLED:'true',MS_SIGNUP_PROVIDER:'google-relay',MS_SIGNUP_PUBLIC_URL:'https://example.invalid',MS_SIGNUP_RELAY_URL:'https://script.google.com/macros/s/abc123/exec',MS_SIGNUP_RELAY_SECRET:'a'.repeat(64)};
test('Google relay is opt-in, exact host, deployment URL and strong secret required',()=>{
 assert.equal(config(relayEnv).provider,'google-relay');
 for(const override of [{MS_SIGNUP_RELAY_URL:'https://example.invalid/macros/s/a/exec'},{MS_SIGNUP_RELAY_URL:'https://script.google.com/macros/s/a/dev'},{MS_SIGNUP_RELAY_URL:'https://script.google.com/macros/s/a/exec?x=1'},{MS_SIGNUP_RELAY_SECRET:'short'},{MS_SIGNUP_PROVIDER:'unknown'}])assert.equal(config({...relayEnv,...override}),null);
});
test('relay receives signed fixed-purpose payload and requires positive result',async()=>{
 const cfg=config(relayEnv),token='b'.repeat(43),email='test@example.invalid';
 const payload=relayPayload(cfg,email,token,1700000000000);
 const expected=require('node:crypto').createHmac('sha256',cfg.key).update(['mattsystem-signup-v1','1700000000',email,token,cfg.url].join('\n')).digest('hex');
 assert.equal(payload.signature,expected);
 assert(!JSON.stringify(payload).includes(cfg.key));
 await sendVerification(cfg,email,token,async(url,opts)=>{assert.equal(url,cfg.relay);const data=JSON.parse(opts.body);assert.equal(data.email,email);assert.equal(data.token,token);assert.deepEqual(Object.keys(data).sort(),['email','origin','signature','timestamp','token']);return {ok:true,json:async()=>({ok:true})};});
 await assert.rejects(sendVerification(cfg,email,token,async()=>({ok:true,json:async()=>({ok:false})})));
});
test('Apps Script mock rejects tampering and replay, and sends only a fixed verification email',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),crypto=require('node:crypto'),path=require('node:path');
 const cfg=config(relayEnv),props=new Map([['MS_SIGNUP_RELAY_SECRET',cfg.key],['MS_SIGNUP_PUBLIC_URL',cfg.url]]),sent=[];
 const lock={tryLock:()=>true,hasLock:()=>true,releaseLock:()=>{}};
 const ctx={ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},Utilities:{Charset:{UTF_8:'utf8'},DigestAlgorithm:{SHA_256:'sha256'},computeHmacSha256Signature:(m,k)=>[...crypto.createHmac('sha256',k).update(m).digest()],computeDigest:(a,m)=>[...crypto.createHash(a).update(m).digest()]},LockService:{getScriptLock:()=>lock},MailApp:{getRemainingDailyQuota:()=>100-sent.length,sendEmail:m=>sent.push(m)}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.join(__dirname,'signup-google-relay.gs'),'utf8'),ctx);
 const call=p=>ctx.doPost({postData:{contents:JSON.stringify(p)}}).ok;
 const p=relayPayload(cfg,'test@example.invalid','b'.repeat(43));
 assert.equal(call({...p,email:'other@example.invalid'}),false);assert.equal(sent.length,0);
 assert.equal(call(p),true);assert.equal(sent.length,1);assert.equal(sent[0].to,p.email);assert(sent[0].body.includes(cfg.url+'/registro.html#verify='+p.token));
 assert.equal(call(p),false);assert.equal(sent.length,1);
 const expired=relayPayload(cfg,'test@example.invalid','c'.repeat(43),Date.now()-120000);assert.equal(call(expired),false);
 for(let i=0;i<59;i++){const token=crypto.createHash('sha256').update(String(i)).digest('base64url');assert.equal(call(relayPayload(cfg,'test@example.invalid',token)),true);}
 assert.equal(sent.length,60);assert.equal(call(relayPayload(cfg,'test@example.invalid','d'.repeat(43))),false);
 assert(Buffer.byteLength(props.get('MS_SIGNUP_RELAY_STATE'))<9000);
});

// Keep the signup UI, server allowlist, administrative validation, and schema
// synchronized; legacy aliases stay accepted by the admin API only.
test('new registrations exclude retired industries and respect the database constraint',()=>{
 const fs=require('node:fs'),path=require('node:path'),root=path.resolve(__dirname,'..');
 const read=f=>fs.readFileSync(path.join(root,f),'utf8');
 const values=list=>[...list.matchAll(/'([a-z_]+)'/g)].map(m=>m[1]).sort();
 const rule=read('migrations/20261217_sector.sql').match(/app_business_config_industry_key_check CHECK \(industry_key IN \(([^)]+)\)\)/)[1];
 const db=values(rule),publicKeys=db.filter(k=>!['minimercados','despensas','tiendas'].includes(k));
 for(const retired of ['carnicerias_pollerias','fruterias_verdulerias'])assert(!db.includes(retired));
 const registration=read('registro.js').match(/const industries=\{([^}]+)\}/)[1];
 assert.deepEqual([...registration.matchAll(/(?:^|,)([a-z_]+):/g)].map(m=>m[1]).sort(),publicKeys);
 assert.deepEqual(values(read('lib/self-signup.js').match(/const signupIndustries=new Set\(\[([^\]]+)\]\)/)[1]),publicKeys);
 const api=read('api/[...path].js');
 for(const m of api.matchAll(/const industries=\[([^\]]+)\]/g))assert.deepEqual(values(m[1]),db);
 const migration=read('migrations/20261226_retired_industry_validation.sql');
 assert.deepEqual(values(migration.match(/p_industry NOT IN \(([^)]+)\)/)[1]),publicKeys);
 assert.deepEqual(values(migration.match(/r.industry NOT IN \(([^)]+)\)/)[1]),publicKeys);
});
