'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../app.bundle.html'),'utf8');
const api=fs.readFileSync(path.join(__dirname,'../api/[...path].js'),'utf8');
const plain=value=>JSON.parse(JSON.stringify(value));
function extract(startMarker,endMarker,source=html){
  const start=source.indexOf(startMarker),end=source.indexOf(endMarker,start);
  assert.ok(start>=0&&end>start,'Missing regression target: '+startMarker);
  return source.slice(start,end+endMarker.length);
}
function timer(admin=false){
  const user={id:'u',isPlatformAdmin:admin},auth={user,selectedBusinessId:admin?'':'b'};
  const document={hidden:false,visibilityState:'visible'},navigator={onLine:true};
  const counts={data:0,notices:0,activity:0};
  let tick,delay;
  const ctx={auth,user,business:auth.selectedBusinessId,document,navigator,location:{hash:'#administracion'},cloudSyncInterval:null,
    window:{PanaderiaAuth:auth,refreshNotifications(){counts.notices++;}},
    refreshCloudData(){counts.data++;},refreshPlatformActivity(){counts.activity++;},refreshAdminActivity(){counts.activity++;},refreshAdminNotifications(){counts.activity++;},
    setInterval(fn,ms){tick=fn;delay=ms;return 1;}};
  const source=admin?extract('        cloudSyncInterval = setInterval(() => {','        }, 60000);'):extract('      let cloudReadTicks=0;','      }, 15000);');
  vm.runInNewContext(source,ctx);
  return {ctx,auth,document,navigator,counts,delay,tick(n=1){for(let i=0;i<n;i++)tick();}};
}
test('client polls data 120 and notices 240 times per active hour',()=>{
  const t=timer();assert.equal(t.delay,15000);t.tick(240);assert.deepEqual(t.counts,{data:120,notices:240,activity:0});
});
test('client pauses hidden, offline, expired session and switched business timers',()=>{
  const t=timer();t.document.hidden=true;t.tick(4);t.document.hidden=false;t.navigator.onLine=false;t.tick(4);
  t.navigator.onLine=true;t.auth.selectedBusinessId='other';t.tick(4);t.auth.selectedBusinessId='b';const user=t.auth.user;t.auth.user=null;t.tick(4);t.auth.user=user;
  assert.deepEqual(t.counts,{data:0,notices:0,activity:0});t.tick(2);assert.equal(t.counts.data,1);assert.equal(t.counts.notices,2);
});
test('admin activity and notification cadence unchanged, old timer stops in other business',()=>{
  const t=timer(true);assert.equal(t.delay,60000);t.tick(3);assert.deepEqual(t.counts,{data:0,notices:3,activity:3});
  t.auth.selectedBusinessId='other';t.tick(3);assert.deepEqual(t.counts,{data:0,notices:3,activity:3});
  t.auth.selectedBusinessId='';t.ctx.window.PanaderiaAuth={...t.auth};t.tick(3);assert.equal(t.counts.notices,3);
});
const overviewSource=extract("    if(path==='/api/admin/overview'){","\n    }",api);
async function overview(query='',allowed=true,method='GET'){
  const queries=[],activity={active_users:4,movements:21,employees:3,confirmed_at:'2026-12-09T00:00:00Z'};
  let authCalls=0;
  const ctx={req:{method,url:'/api/admin/overview'+query,headers:{host:'localhost'}},res:{},path:'/api/admin/overview',URL,
    authenticated:async(_req,_res,adminOnly)=>{authCalls++;assert.equal(adminOnly,true);return allowed?{id:'admin'}:null;},
    db:()=>async strings=>{const q=strings.join('');if(q.includes('AS confirmed_at')){queries.push('activity');return [activity];}if(q.includes('app_support_tickets')){queries.push('tickets');return [{status:'open',total:2}];}if(q.includes('GROUP BY b.id')){queries.push('businesses');return [{id:'a',active:true}];}throw Error('Unexpected SQL');},
    send:(_res,status,data)=>({status,data})};
  const result=await vm.runInNewContext('(async()=>{'+overviewSource+'})()',ctx);
  return {queries,authCalls,result:result===undefined?undefined:plain(result),activity};
}
test('narrow overview performs only necessary query and retains admin authentication',async()=>{
  const r=await overview('?view=activity');assert.equal(r.authCalls,1);assert.deepEqual(r.queries,['activity']);assert.deepEqual(r.result,{status:200,data:{systemActivity:r.activity}});
});
test('legacy and unknown overview views keep complete response',async()=>{
  for(const query of ['', '?view=unknown']){const r=await overview(query);assert.deepEqual(r.queries,['businesses','tickets','activity']);assert.equal(r.result.data.totals.businesses,1);assert.deepEqual(r.result.data.systemActivity,r.activity);}
});
test('unauthorized and unsupported methods do not execute data SQL',async()=>{
  for(const query of ['', '?view=activity']){const denied=await overview(query,false);assert.equal(denied.authCalls,1);assert.deepEqual(denied.queries,[]);const invalid=await overview(query,true,'POST');assert.equal(invalid.result.status,405);assert.deepEqual(invalid.queries,[]);}
});
