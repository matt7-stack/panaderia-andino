'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),crypto=require('node:crypto');
const fs=require('node:fs'),path=require('node:path');
const manuals=require('../lib/manual-v1');
const key='42'.repeat(32);
function fixture(kind,bytes){
 const nonce=Buffer.alloc(12,1),cipher=crypto.createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),nonce);
 cipher.setAAD(Buffer.from('MATTSYSTEM/V1/manual/'+kind));
 const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
 return Buffer.concat([nonce,cipher.getAuthTag(),encrypted]);
}
test('PDF vault cryptographically separates roles and rejects missing, wrong and tampered secrets',()=>{
 const pdf=Buffer.from('%PDF-1.7\nfixture');
 for(const kind of ['client','administrator']){
  const encrypted=fixture(kind,pdf);
  assert.deepEqual(manuals.decrypt(kind,encrypted,key),pdf);
  assert.throws(()=>manuals.decrypt(kind,encrypted,''));
  assert.throws(()=>manuals.decrypt(kind,encrypted,'99'.repeat(32)));
  assert.throws(()=>manuals.decrypt(kind==='client'?'administrator':'client',encrypted,key));
  const corrupt=Buffer.from(encrypted);corrupt[corrupt.length-1]^=1;
  assert.throws(()=>manuals.decrypt(kind,corrupt,key));
  assert.throws(()=>manuals.decrypt(kind,fixture(kind,Buffer.from('not a PDF')),key));
 }
 assert.throws(()=>manuals.readManual('administrator',''));
 assert.throws(()=>manuals.readManual('client',''));
 const assets=fs.readdirSync(path.join(__dirname,'../lib/manual-v1'));
 assert.equal(assets.length,10);
 for(const file of assets){
  const content=fs.readFileSync(path.join(__dirname,'../lib/manual-v1',file),'utf8');
  assert.match(content,/^'use strict';\nmodule.exports='[A-Za-z0-9+/=]+';\n$/);
  assert(!content.includes('%PDF-'));
 }
});
test('manual delivery fails closed and does not reveal the vault or key',()=>{
 const res={setHeader(){throw Error('must not serve raw PDF');},end(){throw Error('must not serve raw PDF');}};
 let error;
 manuals.serveManual('administrator',{url:'/api/manuals/administrator'},res,(_res,status,data)=>{error={status,data};},'');
 assert.equal(error.status,503);assert.match(error.data.error,/guía no está disponible/);
});
test('recovery never caches API/manual calls or a private workspace',()=>{
 const worker=fs.readFileSync(path.join(__dirname,'../sw.js'),'utf8');
 assert.match(worker,/url\.pathname\.startsWith\('\/api\/'\)/);
 assert.match(worker,/freshNavigation\(request,url\)/);
 const recovery=fs.readFileSync(path.join(__dirname,'../offline-recovery.js'),'utf8');
 assert.match(recovery,/method:'HEAD'/);assert.match(recovery,/count>=3/);
 assert.match(recovery,/addEventListener\('online'/);assert.match(recovery,/location\.reload\(\)/);
 assert.doesNotMatch(recovery,/localStorage|indexedDB|\/api\//);
});
