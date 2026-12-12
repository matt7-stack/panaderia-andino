'use strict';
// Monday (index 0) to Sunday (index 6); two shifts per day.
function normalizeSchedule(v){
 const invalid=()=>{const e=new Error('Revisá los horarios de apertura y cierre.');e.code='CATALOG_INVALID_REQUEST';e.status=400;throw e;};
 if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!['enabled','days','exceptions','vacation'].includes(k))||typeof v.enabled!=='boolean'||!Array.isArray(v.days)||v.days.length!==7)invalid();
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
 const out={enabled:v.enabled,days};
 // Calendar dates are local to the shop, independent of the weekly switch.
 const date=x=>typeof x==='string'&&/^20[0-9]{2}-[0-9]{2}-[0-9]{2}$/.test(x)&&Number.isFinite(Date.parse(x+'T00:00:00Z'))&&new Date(x+'T00:00:00Z').toISOString().slice(0,10)===x;
 if(Object.hasOwn(v,'exceptions')){
  if(!Array.isArray(v.exceptions)||v.exceptions.length>24)invalid();
  const seen=new Set();
  out.exceptions=v.exceptions.map(e=>{
   if(!e||typeof e!=='object'||Array.isArray(e)||Object.keys(e).some(k=>!['date','slots'].includes(k))||!date(e.date)||seen.has(e.date)||!Array.isArray(e.slots)||e.slots.length>2)invalid();
   seen.add(e.date);
   const slots=e.slots.map(slot=>{
    if(!slot||typeof slot!=='object'||Array.isArray(slot)||Object.keys(slot).some(k=>!['open','close'].includes(k))||typeof slot.open!=='string'||typeof slot.close!=='string'||!time.test(slot.open)||!time.test(slot.close))invalid();
    const a=minute(slot.open),b=slot.close==='00:00'?1440:minute(slot.close);
    if(b<=a)invalid();
    return {open:slot.open,close:slot.close};
   }).sort((a,b)=>a.open.localeCompare(b.open));
   for(let i=1;i<slots.length;i++){const last=slots[i-1];if(last.close==='00:00'||slots[i].open<last.close)invalid();}
   return {date:e.date,slots};
  }).sort((a,b)=>a.date.localeCompare(b.date));
 }
 if(Object.hasOwn(v,'vacation')){
  const x=v.vacation;
  if(x===null)out.vacation=null;
  else{
   if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).some(k=>!['from','to'].includes(k))||!date(x.from)||!date(x.to)||x.from>x.to||Date.parse(x.to)-Date.parse(x.from)>365*86400000)invalid();
   out.vacation={from:x.from,to:x.to};
  }
 }
 return out;
}
module.exports={normalizeSchedule};
