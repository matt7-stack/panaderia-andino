'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),mfa=require('../lib/platform-mfa');
const master='synthetic-master-for-testing-only',uid='synthetic-user',now=Date.now();
test('RFC 4226 HOTP vectors and Base32 encoding',()=>{
 const raw=Buffer.from('12345678901234567890');
 assert.equal(mfa.hotp(raw,0),'755224');assert.equal(mfa.hotp(raw,1),'287082');
 assert.equal(mfa.base32(Buffer.from('foobar')),'MZXW6YTBOI');
 assert.equal(mfa.verifyStep(raw.toString('hex'),mfa.hotp(raw,Math.floor(now/30000)),now),Math.floor(now/30000));
 assert.equal(mfa.verifyStep(raw.toString('hex'),'invalid',now),null);
});
function rawBase32(s){let bits=0,value=0,out=[];for(const ch of s){value=(value<<5)|'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch);bits+=5;if(bits>=8){out.push((value>>>(bits-8))&255);bits-=8;}}return Buffer.from(out);}
test('enrollment is encrypted, account-bound, time-bound and session-bound',()=>{
 const draft=mfa.start(master,uid,4,now),code=mfa.hotp(rawBase32(draft.setupKey),Math.floor(now/30000));
 assert.equal(draft.setupKey.length,32);assert(!draft.setupToken.includes(draft.setupKey));
 assert.throws(()=>mfa.confirm(master,'other',4,draft.setupToken,code,now));
 assert.throws(()=>mfa.confirm(master,uid,5,draft.setupToken,code,now));
 assert.throws(()=>mfa.confirm(master,uid,4,draft.setupToken,code,now+610000));
 const result=mfa.confirm(master,uid,4,draft.setupToken,code,now);
 assert.equal(result.codes.length,8);assert.equal(new Set(result.codes).size,8);
 assert(!result.cipher.includes(draft.setupKey));assert(!JSON.stringify(result.hashes).includes(result.codes[0]));
 assert.equal(mfa.proof(master,uid,result.cipher,code,now).step,result.step);
 assert.equal(mfa.proof(master,uid,result.cipher,result.codes[0],now).recovery,result.hashes[0]);
 assert.notEqual(mfa.recoveryHash(master,'other',result.codes[0]),result.hashes[0]);
 assert.throws(()=>mfa.proof(master,'other',result.cipher,code,now));
});
