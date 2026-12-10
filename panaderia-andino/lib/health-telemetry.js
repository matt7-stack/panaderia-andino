'use strict';
// Telemetry attribution only. These are reported browser observations, not trusted request traces.
const ROUTES=Object.freeze(["/api/auth/me","/api/data","/api/business/erp","/api/business/users","/api/business/config","/api/admin/health","/api/admin/businesses","/api/admin/users","/api/admin/licenses","/api/admin/version-deployments","/api/admin/technical-commands","/api/admin/technical-reports","/api/admin/matt-ai-dashboard","/api/auth/login","/api/admin/overview","/api/admin/home","/api/health/ready","/api/admin/activity","/api/admin/notifications","/api/notifications","/api/notification-preferences","/api/admin/technical-incidents","/api/admin/matt-ai-status","/api/admin/security","/api/admin/maintenance","/api/support/tickets","/api/admin/trash","/api/admin/notification-inbox","/api/business/catalog-settings","/api/business/catalog-media","/api/catalog/public","/api/catalog/order","/api/catalog/order-status"]);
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
function sessionTiming(started,ended){
 const ms=Math.max(0,Math.round(ended-started));
 return {duration:ms,header:'auth;dur='+ms,slow:ms>=2000};
}
module.exports={ROUTES,API_CATEGORIES,PAGE_ROUTES,LEGACY_ROUTE_PATTERN,canonicalRoute,sessionTiming};
