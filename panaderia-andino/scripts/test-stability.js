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


test('health query grouping preserves the ordering of every result and leaves provider call independent',async()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
 const source=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
 const first=source.indexOf('const healthQueries=['),last=source.indexOf('const dbInfo=',first);
 assert.ok(first>=0&&last>first);
 const batches=[];let n=0,providerCalls=0;
 const sql=()=>++n;
 sql.transaction=async queries=>{batches.push(queries);return queries.map(id=>[{id}]);};
 const context=vm.createContext({sql,process:{env:{}},getVercelDeploymentHealth:async()=>{providerCalls++;return {status:'operational'};}});
 const result=await vm.runInContext('(async()=>{'+source.slice(first,last)+'return {database,counts,backups,licenses,payments,events,latency,history,audit,tickets,dailyTrend,weeklyTrend,monthlyTrend,backupCron,securityStats,schemaStatus,moduleStatus,versionStatus,vercelDeployment,dbPingMs};})()',context);
 assert.deepEqual(batches.map(b=>b.length),[6,6,6]);
 const keys=['database','counts','backups','licenses','payments','events','latency','history','audit','tickets','dailyTrend','weeklyTrend','monthlyTrend','backupCron','securityStats','schemaStatus','moduleStatus','versionStatus'];
 for(const [i,key] of keys.entries())assert.equal(result[key][0].id,i+1,key);
 assert.equal(providerCalls,1);assert.equal(result.vercelDeployment.status,'operational');assert.equal(n,19);assert.ok(result.dbPingMs>=0);
});
