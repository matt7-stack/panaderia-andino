'use strict';
// Monday (index 0) to Sunday (index 6); two shifts per day.
function normalizeSchedule(v){
 const invalid=()=>{const e=new Error('Revisá los horarios de apertura y cierre.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['enabled','days'].includes(k))||typeof v.enabled!=='boolean'||!Array.isArray(v.days)||v.days.length!==7)invalid();
 const time=/^(?:[01][0-9]|2[0-3]):[0-5][0-9]$/;
 const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3));
 const days=v.days.map(day=>{
  if(!Array.isArray(day)||day.length>2)invalid();
  return day.map(slot=>{
   if(!slot||typeof slot!=='object'||Object.keys(slot).some(k=>!['open','close'].includes(k))||typeof slot.open!=='string'||typeof slot.close!=='string'||!time.test(slot.open)||!time.test(slot.close)||slot.open===slot.close)invalid();
   return {open:slot.open,close:slot.close};
  });
 });
 const spans=[];
 for(let d=0;d<7;d++)for(const slot of days[d]){
  const a=d*1440+minute(slot.open),b=d*1440+minute(slot.close)+(slot.close<slot.open?1440:0);
  spans.push([a,b]);if(b>10080)spans.push([0,b-10080]);
 }
 spans.sort((a,b)=>a[0]-b[0]);
 for(let i=1;i<spans.length;i++)if(spans[i][0]<spans[i-1][1])invalid();
 if(v.enabled&&!days.some(day=>day.length))invalid();
 return {enabled:v.enabled,days};
}
module.exports={normalizeSchedule};
