'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const config=JSON.parse(fs.readFileSync(path.join(root,'vercel.json'),'utf8'));
const source=fs.readFileSync(path.join(root,'lib/catalog-preview-qa.js'),'utf8');
test('fixture preview does not schedule backups or expose the normal database',()=>{
 assert.equal(config.crons,undefined);assert.equal(config.outputDirectory,'qa-public');
 assert.equal(config.git.deploymentEnabled['qa-catalogo-live-2026-12-10'],false);
 const api=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
 assert.match(api,/function db\(\) \{\s*throw new Error\('QA fixture deployment forbids/);
 assert.match(api,/return require\('\.\.\/lib\/catalog-preview-qa'\)\(req,res\);/);
 for(const p of ['api/admin/business-addons.js','api/business/receivables.js'])assert.match(fs.readFileSync(path.join(root,p),'utf8'),/module\.exports = async function \w+\(req,\s*res\) \{\s*return send\(res,404/);
});
const slug='mattsystem-demo-catalogo-qa',bid='c412e901-19ab-4dca-8f32-842d2da997ce',pid='9dcffda6-04e5-4eb1-a890-d495d372d801';
const env={VERCEL_ENV:'preview',CATALOG_QA_DATABASE_URL:'postgresql://catalog_preview_runtime_20261210:fake@ep-mute-queen-b648zmx5.c-2.sa-east-1.aws.neon.tech/gestion_panaderia?sslmode=require'};
function setup(e=env){
 const calls=[];const module={exports:{}};
 const profile={business:{id:bid,slug,name:'QA',hasLogo:false,hasCover:false},acceptingOrders:true,products:[{id:pid,name:'QA',price:12000,available:true}]};
 const reqModule=n=>n==='@neondatabase/serverless'?{neon:()=>async(strings,...args)=>{const q=strings.join('?');calls.push({q,args});return q.includes('.submit')?[{result:{orderNumber:'QA-01',duplicate:false,total:12000}}]:q.includes('.asset')?[{image:null}]:[{result:profile}];}}:n.startsWith('./')?require('../lib/'+n.slice(2)):require(n);
 vm.runInNewContext(source,{require:reqModule,module,exports:module.exports,__dirname:path.join(root,'lib'),process:{env:e},URL,Buffer});
 return {calls,handler:module.exports};
}
async function invoke(handler,url,method='GET',body=null,headers={}){
 const res={headers:{},setHeader(k,v){this.headers[k]=v;},end(v){this.body=v;}};
 await handler({url,method,headers:{host:'qa.example',...headers},body},res);return res;
}
test('fails closed in production and with absent or incorrect QA database',async()=>{
 for(const e of [{...env,VERCEL_ENV:'production'},{VERCEL_ENV:'preview'},{...env,CATALOG_QA_DATABASE_URL:'postgresql://owner:fake@prod.example/gestion_panaderia'}]){
 const {handler,calls}=setup(e);const r=await invoke(handler,'/catalogo/'+slug);assert.equal(r.statusCode,503);assert.equal(calls.length,0);}
});
test('only fixture catalog and named routes reach the restricted database',async()=>{
 const {handler,calls}=setup();for(const p of ['/api/admin/operations','/api/business/catalog-settings','/api/internal/backup','/catalogo/other'])assert.equal((await invoke(handler,p)).statusCode,404);
 assert.equal(calls.length,0);
 const r=await invoke(handler,'/catalogo/'+slug);assert.equal(r.statusCode,200);assert.match(r.body,/Demostración de MATTSYSTEM/);assert.match(r.headers['Content-Security-Policy'],/sha256-/);
 const data=await invoke(handler,'/api/catalog/public?slug='+slug);assert.equal(data.statusCode,200);assert.equal(JSON.parse(data.body).business.id,bid);
 assert.equal((await invoke(handler,'/api/catalog/asset?slug='+slug+'&key=../admin')).statusCode,404);
});
test('order checks same origin and fixture business before calling SQL',async()=>{
 const {handler,calls}=setup(),order={businessId:bid,requestId:'33333333-3333-4333-8333-333333333333',items:[{productId:pid,quantity:1,expectedPrice:12000}],method:'pickup',paymentPreference:'cash',expectedDeliveryFee:0,recipient:'QA',phone:'0981000000',date:'',notes:''};
 const hdr={origin:'https://qa.example','content-type':'application/json'};
 assert.equal((await invoke(handler,'/api/catalog/order','POST',order,{...hdr,origin:'https://other.example'})).statusCode,403);
 assert.equal((await invoke(handler,'/api/catalog/order','POST',{...order,businessId:pid},hdr)).statusCode,404);
 assert.equal(calls.length,0);assert.equal((await invoke(handler,'/api/catalog/order','POST',order,hdr)).statusCode,201);
 assert.match(calls[0].q,/catalog_preview_qa\.submit/);
});
