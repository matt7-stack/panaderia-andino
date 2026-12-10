'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const inbox=require('../lib/admin-notification-inbox'),health=require('../lib/health-review');
test('notification page inputs are bounded and explicit',()=>{
 assert.deepEqual(inbox.filters(new URLSearchParams()),{page:1,state:'all',type:'all',days:0,search:''});
 for(const q of ['page=0','page=-1','page=1.5','page=1000001','state=other','type=bad','days=999'])assert.throws(()=>inbox.filters(new URLSearchParams(q)));
 assert.equal(inbox.PAGE_SIZE,10);
 assert.equal(inbox.filters(new URLSearchParams({q:'x'.repeat(200)})).search.length,100);
});
test('archive and mark-all mutations are scoped to the recipient',async()=>{
 let q='',values=[];
 const sql=async(strings,...args)=>{q=strings.join('?');values=args;return [{id:'test',changed:2}];};
 assert.equal((await inbox.change(sql,'owner',{action:'archive',id:'invalid'})).status,400);
 assert.equal((await inbox.change(sql,'owner',{action:'archive',id:'33333333-3333-4333-8333-333333333333'})).ok,true);
 assert.match(q,/WHERE user_id=\?/);assert.match(q,/read_at IS NOT NULL/);assert.ok(values.includes('owner'));
 assert.equal((await inbox.change(sql,'owner',{action:'read_all'})).changed,2);
 assert.match(q,/n.user_id=\?/);assert.match(q,/n.archived_at IS NULL/);
});
test('inbox uses one bounded query with parameterized filters',async()=>{
 let q='',args=[];
 const r=await inbox.list(async(strings,...values)=>{q=strings.join('?');args=values;return [{page:2,total:11,active:12,unread:5,important:1,archived:2,notifications:[]}];},'owner',inbox.filters(new URLSearchParams('page=2&q=needle&state=unread')));
 assert.equal(r.page,2);assert.equal(r.pageSize,10);assert.equal(r.counts.unread,5);assert.match(q,/LIMIT \?/);assert.ok(args.includes('needle'));assert.ok(!q.includes('needle'));
});
test('slow incidents and missing backup warnings have distinct thresholds',()=>{
 assert.equal(health.shouldAlert(1,0),false);assert.equal(health.shouldAlert(2,0),false);assert.equal(health.shouldAlert(3,0),true);assert.equal(health.shouldAlert(1,1),true);
 assert.equal(health.backupApplies(0),false);assert.equal(health.backupApplies(1),true);
 assert.deepEqual([500,1500,3000,10000,10001].map(health.level),['Excelente','Normal','Lenta','Muy lenta','Crítica']);
});
