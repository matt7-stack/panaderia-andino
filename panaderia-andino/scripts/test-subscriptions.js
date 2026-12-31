'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {route,validateProof}=require('../lib/subscriptions');
const UUID='d6e60d03-8c2e-4075-9fb5-7859be92a9e0';
const proof=Buffer.from('ffd8ff00010203040506','hex').toString('base64');
const actor={id:UUID,business_id:UUID,role:'admin',is_platform_admin:false};
function deps(user,input={},result={status:'pending'},extra={}){
 let calls=0;const d={send:(_r,status,data)=>({status,data}),authenticated:async(_q,_s,adminOnly,allowInactive)=>{assert.equal(allowInactive,true);return adminOnly&&!user.is_platform_admin?null:user;},db:()=>async()=>{calls++;return [{data:result}];},body:()=>input,notifyPlatformAdmins:async()=>{},notifyAdminEmail:async()=>{},url:new URL('https://example.invalid/api/subscription'),...extra};
 return [d,()=>calls];
}
test('receipt validation rejects spoofed media, malformed and oversized payloads',()=>{
 assert.equal(validateProof('image/jpeg',proof),true);
 assert.equal(validateProof('image/png',proof),false);
 assert.equal(validateProof('text/html',proof),false);
 assert.equal(validateProof('image/jpeg',proof+'=='),false);
 assert.equal(validateProof('image/jpeg','A'.repeat(1500000)),false);
 assert.equal(validateProof('application/pdf',Buffer.from('%PDF-1.4').toString('base64')),true);
});
test('employee cannot access subscription owner route even with valid login',async()=>{
 const [d,calls]=deps({...actor,role:'employee'});
 const r=await route('/api/subscription',{method:'GET'},{},d);assert.equal(r.status,403);assert.equal(calls(),0);
});
test('proof submission must include explicit confirmation and a server quote',async()=>{
 const [d,calls]=deps(actor,{id:UUID,kind:'renewal',message:'',reference:'test',mime:'image/jpeg',base64:proof,quoteId:'a'.repeat(64),confirmed:false});
 let r=await route('/api/subscription',{method:'POST'},{},d);assert.equal(r.status,400);assert.equal(calls(),0);
});
test('valid request returns pending and notifies platform once',async()=>{
 let notices=0;const input={id:UUID,kind:'renewal',message:'',reference:'test',mime:'image/jpeg',base64:proof,quoteId:'a'.repeat(64),confirmed:true};
 const [d,calls]=deps(actor,input,{id:UUID,status:'pending'},{notifyPlatformAdmins:async()=>{notices++;}});
 let r=await route('/api/subscription',{method:'POST'},{},d);assert.equal(r.status,201);assert.equal(calls(),1);assert.equal(notices,1);
 const [replay]=deps(actor,input,{id:UUID,status:'pending',replayed:true},{notifyPlatformAdmins:async()=>{notices++;}});
 r=await route('/api/subscription',{method:'POST'},{},replay);assert.equal(r.status,200);assert.equal(notices,1);
});
test('platform approval requires bank verification confirmation',async()=>{
 const [d,calls]=deps({...actor,is_platform_admin:true},{id:UUID,action:'approve',note:'',confirmed:false});
 const r=await route('/api/admin/subscription-requests',{method:'PATCH'},{},d);assert.equal(r.status,400);assert.equal(calls(),0);
});
test('stale quote or manual-payment conflict returns 409 without notifying payment',async()=>{
 let mail=0;const [d]=deps({...actor,is_platform_admin:true},{id:UUID,action:'approve',note:'',confirmed:true},{error:'changed'},{notifyAdminEmail:async()=>{mail++;}});
 const r=await route('/api/admin/subscription-requests',{method:'PATCH'},{},d);assert.equal(r.status,409);assert.equal(mail,0);
});

test('invalid commercial selections cannot reach the database',async()=>{
 for(const selected of [{plan:'fake'},{cycle:'other'},{addons:['invalid key']},{timing:'unconfirmed'},{amount:1}]){
  const [d,calls]=deps(actor,{id:UUID,kind:'activation',message:'',selection:selected});
  const r=await route('/api/subscription',{method:'POST'},{},d);assert.equal(r.status,400);assert.equal(calls(),0);
 }
});
test('manual subscription requires actual confirmation, valid receipt and authorized platform actor',async()=>{
 const base={id:UUID,businessId:UUID,selection:{plan:'basic',cycle:'monthly',timing:'preserve'},quoteId:'a'.repeat(64),reference:'QA',method:'efectivo',mime:'image/jpeg',base64:proof};
 const [bad,calls]=deps({...actor,is_platform_admin:true},{...base,confirmed:false});
 assert.equal((await route('/api/admin/subscription-manual',{method:'POST'},{},bad)).status,400);assert.equal(calls(),0);
 let notices=0;const [good]=deps({...actor,is_platform_admin:true},{...base,confirmed:true},{id:UUID,status:'approved',paymentId:UUID},{notifyAdminEmail:async()=>notices++});
 assert.equal((await route('/api/admin/subscription-manual',{method:'POST'},{},good)).status,201);assert.equal(notices,1);
});
