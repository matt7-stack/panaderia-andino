'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('../backup-crypto.js');
const phrase='synthetic backup passphrase only';
const data=new TextEncoder().encode('{"id":9007199254740993,"text":"Paraguay ñ 🛡️"}');
test('encrypted backup round-trip preserves exact bytes and does not contain plaintext',async()=>{
 const encrypted=await crypto.encrypt(data,phrase);
 assert.equal(encrypted.length,data.length+52);
 assert.equal(Buffer.from(encrypted).includes(Buffer.from(data)),false);
 assert.deepEqual(await crypto.decrypt(encrypted,phrase),data);
});
test('identical backups have independent random salts and IVs',async()=>{
 const a=await crypto.encrypt(data,phrase),b=await crypto.encrypt(data,phrase);
 assert.notDeepEqual(a.slice(8,24),b.slice(8,24));
 assert.notDeepEqual(a.slice(24,36),b.slice(24,36));
});
test('wrong passwords and tampered encrypted bytes are rejected',async()=>{
 const encrypted=await crypto.encrypt(data,phrase);
 await assert.rejects(crypto.decrypt(encrypted,'another synthetic phrase'),/incorrecta o archivo alterado/);
 const tampered=encrypted.slice();tampered[tampered.length-1]^=1;
 await assert.rejects(crypto.decrypt(tampered,phrase),/incorrecta o archivo alterado/);
 const changedHeader=encrypted.slice();changedHeader[8]^=1;
 await assert.rejects(crypto.decrypt(changedHeader,phrase),/incorrecta o archivo alterado/);
});
test('invalid sizes, unknown formats and short passwords fail closed',async()=>{
 await assert.rejects(crypto.encrypt(data,'short'),/16 a 256/);
 await assert.rejects(crypto.encrypt(new Uint8Array(0),phrase),/25 MiB/);
 await assert.rejects(crypto.encrypt(new Uint8Array(crypto.MAX_BYTES+1),phrase),/25 MiB/);
 await assert.rejects(crypto.decrypt(new Uint8Array(60),phrase),/no es un respaldo/);
});
test('recovery uses only local scripts and denies network connections',()=>{
 const root=path.join(__dirname,'..');
 const html=fs.readFileSync(path.join(root,'backup-recovery.html'),'utf8');
 const js=fs.readFileSync(path.join(root,'backup-recovery.js'),'utf8');
 assert.match(html,/connect-src 'none'/);
 assert.match(html,/form-action 'none'/);
 assert.doesNotMatch(js,/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|sendBeacon)\b/);
 const app=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
 assert.match(app,/data-backup-encrypted="true"/);
 assert.match(app,/MattsystemBackupCrypto\.encrypt/);
 assert.match(app,/src="\/backup-crypto\.js"/);
});
