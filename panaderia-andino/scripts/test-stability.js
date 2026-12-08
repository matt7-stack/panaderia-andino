'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),{singleFlightTtl}=require('../lib/single-flight-ttl');
test('simultaneous project status reads share a request and expire',async()=>{
 let now=100,calls=0;
 const read=singleFlightTtl(async()=>({status:'operational',calls:++calls}),{ttlMs:15,clock:()=>now});
 const [a,b,c]=await Promise.all([read(),read(),read()]);
 assert.equal(calls,1);assert.deepEqual(a,b);assert.deepEqual(b,c);
 now=114;assert.equal((await read()).calls,1);
 now=115;assert.equal((await read()).calls,2);
});
test('failed and unhealthy reads can recover immediately',async()=>{
 let calls=0;
 const read=singleFlightTtl(async()=>{calls++;if(calls===1)throw Error('network');return {status:calls===2?'unknown':'operational'};},{cacheable:r=>r.status==='operational'});
 await assert.rejects(read(),/network/);
 assert.equal((await read()).status,'unknown');
 assert.equal((await read()).status,'operational');
 await read();assert.equal(calls,3);
});
