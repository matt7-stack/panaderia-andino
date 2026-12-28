'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const m=require('../lib/admin-email-alerts');
const key='ab'.repeat(32),env={VERCEL_ENV:'production',MS_ALERT_RELAY_URL:'https://script.google.com/macros/s/Example123/exec',MS_ALERT_HMAC_KEY:key};
const quiet={info(){},warn(){}};
test('production only, fixed relay host, no credentials in status',async()=>{
 for(const bad of [{...env,VERCEL_ENV:'preview'},{...env,MS_ALERT_RELAY_URL:'https://attacker.test/exec'},{...env,MS_ALERT_HMAC_KEY:'bad'}]){
  assert.equal(await m.createNotifier({env:bad,fetcher:()=>{throw Error('unexpected fetch');}})('user_created'),'disabled');
 }
 assert.equal(m.adminEmailStatus(env).configured,true);assert(!JSON.stringify(m.adminEmailStatus(env)).includes(key));
});
test('signed fixed events, no PII, verified response, permitted redirect and grouped critical alerts',async()=>{
 let requests=0,first;
 const send=m.createNotifier({env,logger:quiet,now:()=>1234567890000,fetcher:async(url,options)=>{
  requests++;if(requests===1){first=JSON.parse(options.body);assert.equal(crypto.createHmac('sha256',key).update(first.payload).digest('hex'),first.signature);assert.deepEqual(Object.keys(JSON.parse(first.payload)),['v','code','id','ts']);return {status:302,headers:{get:()=> 'https://script.googleusercontent.com/macros/echo?token=opaque'}};}
  assert.equal(options.method,'GET');assert.equal(options.body,undefined);return {ok:true,json:async()=>({id:JSON.parse(first.payload).id,status:'accepted'})};
 }});
 assert.equal(await send('server_error','raw private error'),'accepted');assert.equal(await send('server_error'),'duplicate');assert.equal(await send('customer_sale'),'ignored');assert.equal(requests,2);assert(!first.payload.includes('raw private'));
 const bad=m.createNotifier({env,logger:quiet,fetcher:async()=>({status:302,headers:{get:()=> 'https://attacker.test/'}})});assert.equal(await bad('business_created'),'unconfirmed');
 const failure=m.createNotifier({env,logger:quiet,fetcher:async()=>{throw Error('secret');}});assert.equal(await failure('server_error'),'unconfirmed');assert.equal(await failure('server_error'),'unconfirmed');
});
test('relay rejects bad signatures, replays, expired requests and other events; fixed recipient and caps',()=>{
 const props=new Map([['MS_ALERT_HMAC_KEY',key]]),emails=[];
 const propertyApi={getProperty:k=>props.get(k)||null,setProperty:(k,v)=>props.set(k,v),getProperties:()=>Object.fromEntries(props),deleteProperty:k=>props.delete(k),setProperties:o=>Object.entries(o).forEach(([k,v])=>props.set(k,v))};
 const ctx=vm.createContext({PropertiesService:{getScriptProperties:()=>propertyApi},LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock(){}})},Utilities:{computeHmacSha256Signature:(p,k)=>Array.from(crypto.createHmac('sha256',k).update(p).digest()),Charset:{UTF_8:'utf8'},formatDate:(d,t,f)=>f==='yyyyMMdd'?'20261209':'09/12/2026 09:00:00'},MailApp:{getRemainingDailyQuota:()=>100,sendEmail:m=>emails.push(m)},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})}});
 vm.runInContext(fs.readFileSync(path.join(__dirname,'../docs/google-mail-relay.gs'),'utf8'),ctx);
 const call=(event,invalid=false)=>{const payload=JSON.stringify(event);return ctx.doPost({postData:{contents:JSON.stringify({payload,signature:invalid?'00'.repeat(32):crypto.createHmac('sha256',key).update(payload).digest('hex')})}});};
 const event={v:1,code:'user_created',id:'00'.repeat(32),ts:Date.now()};
 assert.equal(call(event,true).status,'not_allowed');assert.equal(call({...event,ts:Date.now()-600000}).status,'not_allowed');assert.equal(call({...event,code:'customer_sale'}).status,'not_allowed');
 assert.equal(call(event).status,'accepted');assert.equal(call(event).status,'duplicate');assert.equal(emails.length,1);assert.equal(emails[0].to,'mattsystemgestion@gmail.com');
 props.set('ms_day_20261209','{"normal":75,"critical":0}');assert.equal(call({...event,id:'11'.repeat(32)}).status,'quota');assert.equal(call({...event,code:'server_error',id:'22'.repeat(32)}).status,'accepted');
 assert.equal(call({...event,code:'technical_repair_failed',id:'33'.repeat(32)}).status,'accepted');assert.equal(call({...event,code:'technical_repair_failed',id:'33'.repeat(32)}).status,'duplicate');assert.match(emails.at(-1).subject,/Reparación técnica sin resolver/);
});
test('team events require successful server result; no customer operations',()=>{
 assert.equal(m.teamOwnerEvent('invite',{error:'forbidden'}),null);
 assert.equal(m.teamOwnerEvent('update',{member:{id:'test'}}),'team_permissions');
 assert.equal(m.teamOwnerEvent('update',{}),null);
 assert.equal(m.teamMemberEvent('execute','business.create',{ok:true}),'business_created');
 assert.equal(m.teamMemberEvent('execute','business.create',{error:'conflict'}),null);
 assert.equal(m.teamMemberEvent('read','business.create',{ok:true}),null);
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const block=api.slice(api.indexOf("if(path==='/api/admin/email-alerts')"),api.indexOf("if (path === '/api/admin/activity')"));assert(block.includes('authenticated(req,res,true)'));assert(block.includes("body(req).action==='test'"));
 assert(!api.slice(api.indexOf("if (path === '/api/data')"),api.indexOf("if (path === '/api/business/tools')")).includes('notifyAdminEmail('));
});

test('repair failure uses fixed, grouped critical email with no client evidence',async()=>{
 let calls=0;const send=m.createNotifier({env,logger:quiet,now:()=>1234567890000,fetcher:async(_url,options)=>{calls++;const event=JSON.parse(JSON.parse(options.body).payload);assert.equal(event.code,'technical_repair_failed');assert.deepEqual(Object.keys(event),['v','code','id','ts']);return {ok:true,json:async()=>({id:event.id,status:'accepted'})};}});
 assert.equal(await send('technical_repair_failed'),'accepted');assert.equal(await send('technical_repair_failed'),'duplicate');assert.equal(calls,1);
});

test('legacy relay rejects repair code before sending: bounded compatibility alert, no duplicate',async()=>{
 const codes=[],signals=[];let accepted=0;
 const send=m.createNotifier({env,logger:quiet,now:()=>1234567890000,fetcher:async(_url,options)=>{
  const e=JSON.parse(JSON.parse(options.body).payload);codes.push(e.code);signals.push(options.signal);
  if(e.code==='technical_repair_failed')return {ok:true,json:async()=>({id:null,status:'not_allowed'})};
  accepted++;return {ok:true,json:async()=>({id:e.id,status:'accepted'})};
 }});
 assert.equal(await send('technical_repair_failed'),'compat_accepted');
 assert.deepEqual(codes,['technical_repair_failed','admin_browser_error']);assert.equal(signals[0],signals[1]);
 assert.equal(await send('technical_repair_failed'),'duplicate');assert.equal(await send('admin_browser_error'),'duplicate');assert.equal(accepted,1);
});
test('repair email never falls back after ambiguous transport or quota',async()=>{
 for(const mode of ['unconfirmed','quota','busy','http','transport']){
  let count=0;const send=m.createNotifier({env,logger:quiet,now:()=>1234567890000,fetcher:async(_url,options)=>{
   count++;const e=JSON.parse(JSON.parse(options.body).payload);
   if(mode==='transport')throw Error('timeout');if(mode==='http')return {ok:false};
   return {ok:true,json:async()=>({id:e.id,status:mode})};
  }});
  assert.equal(await send('technical_repair_failed'),['quota','busy'].includes(mode)?mode:'unconfirmed');assert.equal(count,1);
 }
});

test('daily license expiry alerts select 7/3/0 Paraguay days and claim notification events once',async()=>{
 const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const start=api.indexOf('      const cfg=await sql`SELECT enabled,days_before,alert_days FROM app_platform_notification_settings');
 const end=api.indexOf('      const [healthBackups,healthEvents,healthLicenses,healthSecurity]',start);
 assert.ok(start>=0&&end>start);
 const code=api.slice(start,end);
 const claimed=new Set(),deliveries=[],pushes=[];
 const candidates=[0,2,3,7].map(days=>({entity_type:'license',id:'license-'+days,business_id:'tenant-'+days,due_date:'2026-12-'+String(20+days),days_left:days,item_name:'Negocio QA',item_group:'basic'}));
 const sql=async(parts,...args)=>{
   const query=parts.join('?');
   if(query.includes('FROM app_platform_notification_settings'))return [{enabled:true,days_before:7,alert_days:[7,3,0,7,'bad']}];
   if(query.includes('WITH expiry_clock')){assert.match(query,/AT TIME ZONE 'America\/Asuncion'/);assert.match(query,/l.status='active'/);assert.match(query,/l.expires_at IS NOT NULL/);assert.deepEqual(args,[true,7,7]);return candidates;}
   if(query.includes('WITH logged AS')){assert.match(query,/ON CONFLICT\(entity_type,entity_id,due_date,alert_days_before\) DO NOTHING RETURNING id/);assert.match(query,/FROM app_users u CROSS JOIN logged/);assert.match(query,/u.active=TRUE/);assert.match(query,/u.business_id=\?::uuid/);const key=args.slice(0,4).join('|');if(claimed.has(key))return [];claimed.add(key);deliveries.push({key,days:args[3]});return [{id:'fixture-admin',user_id:'admin',business_id:null},{id:'fixture-customer',user_id:'customer-'+args[1],business_id:args[4]}];}
   throw Error('Unexpected SQL in expiry test');
 };
 const ctx=vm.createContext({sql,sendWebPush:async(_sql,ids,title,message,tag,options)=>{pushes.push({ids,title,tag,admin:!!options?.admin});},console});
 const run=vm.runInContext('(async()=>{'+code+';return expiryAlertsCreated})',ctx);
 assert.equal(await run(),6);assert.deepEqual(deliveries.map(x=>x.days),[0,3,7]);assert.equal(pushes.length,6);
 assert.equal(pushes.filter(x=>x.admin).length,3);assert.equal(pushes.filter(x=>!x.admin).length,3);
 assert.equal(new Set(pushes.map(x=>x.tag)).size,6);
 assert.match(pushes.find(x=>!x.admin&&x.tag.endsWith('-0')).title,/vence hoy/);
 assert.equal(await run(),0,'Repeated daily execution does not send duplicates');
 assert.equal(pushes.length,6,'No additional push on second run');
});
