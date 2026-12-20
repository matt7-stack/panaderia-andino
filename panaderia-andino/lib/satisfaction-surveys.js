'use strict';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const clean=(value,max)=>typeof value==='string'&&value.trim().length<=max?value.trim():null;
function campaignInput(input,now=Date.now()){
 const title=clean(input?.title,100),question=clean(input?.question,240);
 const iso=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)?Date.parse(value):NaN;
 const start=iso(input?.startsAt),end=iso(input?.endsAt);
 if(!uuid(input?.businessId)||!uuid(input?.requestId)||!title||!question||!Number.isFinite(start)||!Number.isFinite(end)||end<=start||end<=now||end-start>90*86400000||start<now-86400000||start>now+90*86400000)return null;
 return {businessId:input.businessId,requestId:input.requestId,title,question,startsAt:new Date(start).toISOString(),endsAt:new Date(end).toISOString()};
}
function responseInput(input){
 const comment=input?.comment===undefined?'':clean(input.comment,500),rating=input?.rating;
 return uuid(input?.campaignId)&&Number.isInteger(rating)&&rating>=1&&rating<=5&&comment!==null?{campaignId:input.campaignId,rating,comment}:null;
}
module.exports={uuid,campaignInput,responseInput};
