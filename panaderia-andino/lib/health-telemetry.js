'use strict';
// Telemetry attribution only. These are reported browser observations, not trusted request traces.
const ROUTES=Object.freeze(["/api/auth/me","/api/data","/api/business/erp","/api/business/users","/api/business/config","/api/admin/health","/api/admin/businesses","/api/admin/users","/api/admin/licenses","/api/admin/version-deployments","/api/admin/technical-commands","/api/admin/technical-reports","/api/admin/matt-ai-dashboard","/api/auth/login","/api/admin/overview","/api/admin/home","/api/health/ready","/api/admin/activity","/api/admin/notifications","/api/notifications","/api/notification-preferences","/api/admin/technical-incidents","/api/admin/matt-ai-status","/api/admin/security","/api/admin/maintenance","/api/support/tickets","/api/admin/trash","/api/admin/notification-inbox","/api/business/catalog-settings","/api/business/catalog-media","/api/catalog/public","/api/catalog/order","/api/catalog/order-status","/api/business/automation","/api/business/satisfaction","/api/business/thermal-print","/api/admin/satisfaction","/api/admin/technical-history","/api/admin/technical-repair","/api/admin/technical-changes","/api/admin/weekly-technical-report"]);
const API_CATEGORIES=Object.freeze(['api_request','api_slow','api_error']);
const LEGACY_ROUTE_PATTERN='^(/api/[A-Za-z0-9/_-]+)(?:[? :]|$)';
const PAGE_ROUTES=Object.freeze(['/','/app.bundle.html']);
function canonicalRoute(category,route,message){
 const original=String(route||'').split('?')[0].slice(0,240);
 if(!API_CATEGORIES.includes(category))return original;
 if(ROUTES.includes(original))return original;
 if(!PAGE_ROUTES.includes(original))return original;
 const candidate=String(message||'').match(new RegExp(LEGACY_ROUTE_PATTERN))?.[1];
 return ROUTES.includes(candidate)?candidate:original;
}
function sessionTiming(started,ended,phases){
 const ms=Math.max(0,Math.round(ended-started));
 const result={duration:ms,header:'auth;dur='+ms,slow:ms>=2000};
 if(phases){
  result.phases={};
  for(const name of ['session','device','catalog']){
   const value=phases[name];
   if(typeof value==='number'&&Number.isFinite(value)&&value>=0)result.phases[name]=Math.min(ms,Math.round(value));
  }
 }
 return result;
}
const MAX_BATCH=12;
const CATEGORIES=Object.freeze(['js_error','promise_rejection','api_error','api_slow','api_request']);
function normalizeEvent(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||!CATEGORIES.includes(input.category))return null;
 const category=input.category,message=String(input.message||'').replace(/[\r\n\t]+/g,' ').slice(0,500);
 const route=canonicalRoute(category,input.route,message);
 const duration=input.durationMs===null||input.durationMs===undefined||input.durationMs===''?null:Number.isFinite(Number(input.durationMs))?Math.max(0,Math.min(120000,Math.round(Number(input.durationMs)))):null;
 return {category,message,route,duration};
}
function parseNormalBatch(input){
 if(!input||typeof input!=='object'||Object.keys(input).length!==1||!Array.isArray(input.events)||input.events.length<1||input.events.length>MAX_BATCH)return null;
 const result=[];
 for(const item of input.events){
  if(item?.category!=='api_request'||typeof item.durationMs!=='number'||!Number.isFinite(item.durationMs)||item.durationMs<0||Math.round(item.durationMs)>=5000)return null;
  const event=normalizeEvent(item);if(!event)return null;
  // Store only a recognized route and duration for sampled successful reads.
  const route=ROUTES.includes(event.route)?event.route:'Sin atribuir';
  result.push({category:'api_request',message:route,route,duration:event.duration});
 }
 return result;
}
module.exports={ROUTES,API_CATEGORIES,PAGE_ROUTES,LEGACY_ROUTE_PATTERN,canonicalRoute,sessionTiming,normalizeEvent,parseNormalBatch,MAX_BATCH};
