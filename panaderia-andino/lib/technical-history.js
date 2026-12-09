'use strict';
const modes=new Set(['quick','full','retry','latency']);
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const keys=['database','signedContext','applicationRole','schema'];
function observation(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||typeof input.requestId!=='string'||!UUID.test(input.requestId)||!modes.has(input.mode)||!Array.isArray(input.samples)||input.samples.length<1||input.samples.length>3)return null;
 const samples=[];
 for(const s of input.samples){
  if(!s||typeof s!=='object'||!Number.isInteger(s.httpStatus)||!(s.httpStatus===0||s.httpStatus>=100&&s.httpStatus<=599)||!Number.isInteger(s.elapsedMs)||s.elapsedMs<0||s.elapsedMs>60000||!s.checks||typeof s.checks!=='object'||Array.isArray(s.checks))return null;
  const checks={};for(const k of keys){if(![true,false,null].includes(s.checks[k]))return null;checks[k]=s.checks[k];}
  const state=s.httpStatus===200&&s.state==='ready'&&keys.every(k=>checks[k]===true)?'ready':s.httpStatus===200||s.httpStatus===503?'not_ready':'unavailable';
  samples.push({httpStatus:s.httpStatus,elapsedMs:s.elapsedMs,state,checks});
 }
 return {requestId:input.requestId.toLowerCase(),mode:input.mode,samples};
}
module.exports={observation};
