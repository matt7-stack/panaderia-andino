'use strict';
// Only use for non-user-specific reads. A failed or unhealthy response is
// never cached; simultaneous readers share the same in-flight promise.
function singleFlightTtl(load,{ttlMs=15000,clock=Date.now,cacheable=()=>true}={}){
 if(typeof load!=='function'||!Number.isFinite(ttlMs)||ttlMs<0)throw new TypeError('Invalid read cache');
 let pending=null,entry=null;
 return function read(){
  const now=clock();
  if(entry&&now<entry.expiresAt)return Promise.resolve(entry.value);
  if(pending)return pending;
  pending=Promise.resolve().then(load).then(value=>{
   if(cacheable(value))entry={value,expiresAt:clock()+ttlMs};
   else entry=null;
   return value;
  }).finally(()=>{pending=null;});
  return pending;
 };
}
module.exports={singleFlightTtl};
