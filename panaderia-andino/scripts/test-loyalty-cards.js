'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const loyalty=require('../lib/loyalty-cards'),recommendations=require('../addon-recommendations');
const fs=require('node:fs'),path=require('node:path');
const uid='10000000-0000-4000-8000-000000000001',bid='20000000-0000-4000-8000-000000000001',rid='30000000-0000-4000-8000-000000000001',code='VIP-1234567890ABCDEF12345678';
const owner={id:uid,business_id:bid,role:'admin',license_is_valid:true},employee={...owner,role:'employee',permissions:{'loyalty.operate':true}};
const valid={enabled:true,name:'VIP',reward:'Premio', target:5,expiryDays:30,palette:'gold'};
const url=new URL('https://localhost/api/business/loyalty');
function mock(...answers){const queries=[];return {queries,sql:async(parts,...values)=>{queries.push({query:parts.join('?'),values});assert.ok(answers.length,'Unexpected query');return answers.shift();}};}
const configRow={...valid,expiry_days:30};
async function call(user,method,input,db,u=url){return loyalty.handle({user,method,input,sql:db.sql,url:u});}
test('optional regardless of business sector; only valid license and explicit staff permission',()=>{
 for(const sector of recommendations.industries()){assert.equal(recommendations.recommendation(sector,'loyalty_cards').level,'optional');assert.ok(loyalty.eligible({...owner,sector}));}
 assert.ok(loyalty.eligible(employee));assert.equal(loyalty.eligible({...employee,permissions:{}}),false);
 assert.equal(loyalty.eligible({...owner,is_platform_admin:true}),false);assert.equal(loyalty.eligible({...owner,license_is_valid:false}),false);
});
test('strict settings, codes, optional name, and unique request identifiers',()=>{
 assert.deepEqual(loyalty.parseSettings(valid),valid);
 for(const bad of [{target:1},{target:21},{expiryDays:366},{palette:'unknown'},{name:'\n\t'},{reward:''},{enabled:'true'}])assert.equal(loyalty.parseSettings({...valid,...bad}),null);
 assert.equal(loyalty.code(code.toLowerCase()),code);assert.equal(loyalty.code('not a card'),null);
 assert.deepEqual(loyalty.requestInput({action:'issue',requestId:rid}),{action:'issue',requestId:rid,name:''});
 assert.equal(loyalty.requestInput({action:'credit',requestId:rid,code,source:'sale',reference:' receipt-1 '}).reference,'RECEIPT-1');
 assert.equal(loyalty.requestInput({action:'credit',requestId:'x',code,source:'sale',reference:'receipt-1'}),null);
});
test('missing permission or addon blocks every mutation before touching program tables',async()=>{
 const no=mock();assert.equal((await call({...employee,permissions:{}},'GET',null,no)).status,403);assert.equal(no.queries.length,0);
 const disabled=mock([]);assert.deepEqual(await call(owner,'GET',null,disabled),{status:200,data:{enabled:false}});assert.equal(disabled.queries.length,1);
 const denied=mock([]);assert.equal((await call(owner,'POST',{action:'issue',requestId:rid},denied)).status,403);assert.equal(denied.queries.length,1);
 for(const [method,input] of [['PUT',valid],['POST',{action:'issue',requestId:rid}],['POST',{action:'void',requestId:rid,code,eventId:rid}]]){const db=mock([{}]);assert.equal((await call(employee,method,input,db)).status,403);assert.equal(db.queries.length,1);}
});
test('owner configuration, random opaque card identifier and request-bound credit',async()=>{
 const config=mock([{}],[configRow]);assert.equal((await call(owner,'PUT',valid,config)).data.settings.reward,'Premio');
 const issue=mock([{}],[{code}]);assert.equal((await call(owner,'POST',{action:'issue',requestId:rid},issue)).data.code,code);assert.match(issue.queries[1].values[2],/^VIP-[A-F0-9]{24}$/);
 assert.ok(issue.queries[1].query.includes('ON CONFLICT(business_id,request_id)'));
 const credit=mock([{}],[{result:{ok:true,duplicate:true}}]);assert.deepEqual((await call(employee,'POST',{action:'credit',requestId:rid,code,source:'sale',reference:'qa-1'},credit)).data,{ok:true,duplicate:true});
 assert.deepEqual(credit.queries[1].values,[bid,rid,'credit',code,'sale','QA-1',null]);
 const rejected=mock([{}],[{result:{error:'sale_reversed'}}]);assert.equal((await call(employee,'POST',{action:'redeem',requestId:rid,code},rejected)).status,409);
});
test('build patch idempotent, SQL isolates by business and denies automatic activation',()=>{
 const src=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8'),{patchLoyalty}=require('./apply-loyalty-workspace');
 const patched=patchLoyalty(src);assert.equal(patchLoyalty(patched),patched);assert.ok(patched.includes('data-page-link="fidelidad"'));
 const sql=fs.readFileSync(path.join(__dirname,'../migrations/20261227_loyalty_cards.sql'),'utf8');
 assert.match(sql,/FORCE ROW LEVEL SECURITY/g);assert.match(sql,/UNIQUE\(business_id,request_id\)/);assert.match(sql,/FALSE,TRUE,165/);assert.doesNotMatch(sql,/INSERT INTO public.app_business_addons/i);
});

test('share action is owner-only, creates opaque token and can revoke',async()=>{
 const token='a'.repeat(64);
 for(const action of ['share','revoke_share']){const db=mock([{}]);assert.equal((await call(employee,'POST',{action,requestId:rid,code},db)).status,403);assert.equal(db.queries.length,1);}
 const share=mock([{}],[{public_token:token}]);assert.equal((await call(owner,'POST',{action:'share',requestId:rid,code},share)).data.publicToken,token);
 assert.ok(share.queries[1].values.some(v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v)));assert.match(share.queries[1].query,/COALESCE\(c.public_token/);
 const revoke=mock([{}],[{public_token:null}]);assert.equal((await call(owner,'POST',{action:'revoke_share',requestId:rid,code},revoke)).data.publicToken,null);
});
test('public card endpoint only accepts POST and exact unguessable token',async()=>{
 const token='a'.repeat(64),db=mock([{card:{code,businessName:'QA',balance:1}}]);
 assert.equal((await loyalty.publicCard({sql:db.sql,method:'GET',input:{token}})).status,405);
 assert.equal((await loyalty.publicCard({sql:db.sql,method:'POST',input:{token:code}})).status,404);assert.equal(db.queries.length,0);
 assert.equal((await loyalty.publicCard({sql:db.sql,method:'POST',input:{token},systemName:'Mattsystem'})).data.card.code,code);
 assert.deepEqual(db.queries[0].values,[token,'Mattsystem']);
});
test('QR roundtrip and link contain distinct codes; public page avoids token in query and API cache',()=>{
 const z=require('../zxing-0.21.3.min.js'),camera=require('../barcode-camera'),n=180;
 const matrix=new z.QRCodeWriter().encode(code,z.BarcodeFormat.QR_CODE,n,n,new Map()),rgba=new Uint8ClampedArray(n*n*4);
 for(let y=0;y<n;y++)for(let x=0;x<n;x++){let at=(y*n+x)*4;rgba[at]=rgba[at+1]=rgba[at+2]=matrix.get(x,y)?0:255;rgba[at+3]=255;}
 assert.deepEqual(camera.decoder(z,['QR_CODE'])(rgba,n,n),{code,format:'QR_CODE'});
 require('../loyalty-delivery.js');const D=globalThis.MattsystemLoyaltyDelivery,token='a'.repeat(64);
 assert.equal(D.link(token,'https://mattsystem.example'),'https://mattsystem.example/fidelidad.html#'+token);
 assert.throws(()=>D.link(code,'https://mattsystem.example'));
 assert.equal(D.safeLogo('data:image/svg+xml;base64,AAAA'),null);
 const page=fs.readFileSync(path.join(__dirname,'../fidelidad.html'),'utf8'),worker=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
 assert.match(page,/noindex,nofollow,noarchive/);assert.match(page,/no-referrer/);assert.match(worker,/url.pathname==='\/fidelidad.html'/);
});

test('completed sale credit uses durable sale ID, and never throws on loyalty failure',async()=>{
 const db=mock([{}],[{result:{ok:true}}]);
 assert.deepEqual(await loyalty.creditCompletedSale({sql:db.sql,user:owner,saleId:rid,saleNumber:'VTA-QA',cardCode:code}),{ok:true,duplicate:false});
 assert.deepEqual(db.queries[1].values,[bid,rid,'credit',code,'sale','VTA-QA',null]);
 const retry=mock([{}],[{result:{ok:true,duplicate:true}}]);assert.equal((await loyalty.creditCompletedSale({sql:retry.sql,user:owner,saleId:rid,saleNumber:'VTA-QA',cardCode:code})).duplicate,true);
 const error=await loyalty.creditCompletedSale({sql:()=>{throw Error('offline')},user:owner,saleId:rid,saleNumber:'VTA-QA',cardCode:code});assert.equal(error.ok,false);
 assert.equal(await loyalty.creditCompletedSale({sql:()=>{throw Error('unlinked must not query')},user:owner,saleId:rid,saleNumber:'VTA-QA',cardCode:''}),null);
});
