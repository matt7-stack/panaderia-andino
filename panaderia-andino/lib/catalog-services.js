'use strict';
const {UUID,V4}=require('./catalog-orders');
const SERVICE_INDUSTRIES=new Set(['barberias_peluquerias','centros_estetica','talleres_mecanicos','reparacion_celulares_computadoras','empresas_servicios','otro_rubro','comercios_generales']);
const invalid=()=>{const e=new Error('Revisá los datos del turno o presupuesto.');e.code='SERVICE_INVALID';e.status=400;throw e;};
const obj=(v,keys)=>{if(!v||typeof v!=='object'||Array.isArray(v)||Object.keys(v).some(k=>!keys.includes(k)))invalid();return v;};
const txt=(v,max,min=0)=>{if(typeof v!=='string'||v.length>max||v.trim().length<min||/[\u0000-\u001f\u007f-\u009f]/.test(v))invalid();return v.trim();};
const id=(v,re=UUID)=>{if(typeof v!=='string'||!re.test(v))invalid();return v.toLowerCase();};
const time=v=>{if(typeof v!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))invalid();return v;};
const date=v=>{if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v)invalid();return v;};
const minutes=v=>Number(v.slice(0,2))*60+Number(v.slice(3,5));
function normalizeServiceSettings(input){
 const v=obj(input,['appointments','quotes','durationMinutes','days','opens','closes']);
 if(typeof v.appointments!=='boolean'||typeof v.quotes!=='boolean'||!Number.isInteger(v.durationMinutes)||v.durationMinutes<15||v.durationMinutes>240||v.durationMinutes%15!==0||!Array.isArray(v.days)||v.days.length>7||v.days.some(d=>!Number.isInteger(d)||d<1||d>7)||new Set(v.days).size!==v.days.length)invalid();
 const opens=time(v.opens),closes=time(v.closes);if(minutes(closes)-minutes(opens)<v.durationMinutes||v.appointments&&!v.days.length)invalid();
 return {appointments:v.appointments,quotes:v.quotes,durationMinutes:v.durationMinutes,days:[...v.days].sort((a,b)=>a-b),opens,closes};
}
function normalizeServiceRequest(input){
 const v=obj(input,['businessId','requestId','productId','kind','name','phone','detail','date','time']);
 if(!['appointment','quote'].includes(v.kind))invalid();
 const name=txt(v.name,100,2),phone=txt(v.phone,30,8).replace(/[\s()-]/g,'');
 if(!/^\+?[0-9]{8,15}$/.test(phone))invalid();
 const detail=txt(v.detail,500,v.kind==='quote'?5:0);
 const r={businessId:id(v.businessId),requestId:id(v.requestId,V4),productId:id(v.productId),kind:v.kind,name,phone,detail};
 if(v.kind==='appointment'){r.date=date(v.date);r.time=time(v.time);}else if(v.date!==undefined||v.time!==undefined)invalid();
 return r;
}
function normalizeServiceOwner(input){
 const v=obj(input,['action','settings','id','status','amount','note']);
 if(v.action==='settings'){if(Object.keys(v).some(k=>!['action','settings'].includes(k)))invalid();return {action:'settings',settings:normalizeServiceSettings(v.settings)};}
 if(v.action!=='update'||!['confirmed','quoted','rejected','cancelled','completed'].includes(v.status))invalid();
 const result={action:'update',id:id(v.id),status:v.status,note:txt(v.note??'',500)};
 if(v.status==='quoted'){if(!Number.isSafeInteger(v.amount)||v.amount<1||v.amount>1000000000)invalid();result.amount=v.amount;}
 else if(v.amount!==undefined)invalid();
 return result;
}
module.exports={SERVICE_INDUSTRIES,normalizeServiceSettings,normalizeServiceRequest,normalizeServiceOwner};
