'use strict';
// Pure, fail-closed policy. Not yet connected to the HTTP router or database.
// All inputs must be constructed by the server from verified session and DB state.
const LEVELS=Object.freeze(['none','read','request','direct']);
const ROLES=Object.freeze(['administrator','commercial','support','technical']);
const ACTIONS=Object.freeze({
  'business.view':{section:'businesses',kind:'read'},
  'business.create':{section:'businesses',kind:'write'},
  'business.update':{section:'businesses',kind:'write'},
  'business.deactivate':{section:'businesses',kind:'write'},
  'business.delete':{section:'businesses',kind:'write'},
  'user.view':{section:'users',kind:'read'},
  'user.create':{section:'users',kind:'write'},
  'user.update':{section:'users',kind:'write'},
  'license.view':{section:'licenses',kind:'read'},
  'license.change':{section:'licenses',kind:'write'},
  'price.view':{section:'prices',kind:'read'},
  'price.change':{section:'prices',kind:'write'},
  'quote.view':{section:'commercial',kind:'read'},
  'quote.create':{section:'commercial',kind:'write'},
  'contract.create':{section:'commercial',kind:'write'},
  'support.view':{section:'support',kind:'read'},
  'support.reply':{section:'support',kind:'write',direct:true},
  'health.view':{section:'technical',kind:'read'},
  'release.propose':{section:'technical',kind:'write'},
  'backup.restore':{section:'technical',kind:'write'},
  'release.publish':{section:'technical',kind:'write'},
  'team.manage':{section:'team',kind:'owner'},
  'approval.decide':{section:'team',kind:'owner'},
  'security.change':{section:'security',kind:'owner'},
  'owner.modify':{section:'security',kind:'owner'},
  'ai.configure':{section:'security',kind:'owner'}
});
for(const rule of Object.values(ACTIONS))Object.freeze(rule);
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const validId=value=>typeof value==='string'&&UUID.test(value);
const isOwner=(actor,ownerId)=>validId(ownerId)&&actor?.id===ownerId&&actor.active===true&&actor.isPlatformAdmin===true&&actor.businessId==null;
const isMember=(actor,ownerId)=>validId(ownerId)&&validId(actor?.id)&&actor.id!==ownerId&&actor.active===true&&actor.isPlatformAdmin===false&&actor.isTeamMember===true&&actor.businessId==null&&ROLES.includes(actor.teamRole);
function authorize({actor,ownerId,action}={}){
  const rule=Object.prototype.hasOwnProperty.call(ACTIONS,action)?ACTIONS[action]:null;
  if(!rule)return 'deny';
  if(isOwner(actor,ownerId))return 'allow';
  if(!isMember(actor,ownerId)||rule.kind==='owner')return 'deny';
  const permissions=actor.teamPermissions;
  const level=permissions&&Object.prototype.hasOwnProperty.call(permissions,rule.section)?permissions[rule.section]:'none';
  if(!LEVELS.includes(level)||level==='none')return 'deny';
  if(rule.kind==='read')return 'allow';
  if(level==='read')return 'deny';
  if(level==='direct'&&rule.direct===true)return 'allow';
  return 'request';
}
function canApprove({actor,ownerId,request,requester,currentRevision,payloadDigest,now=Date.now()}={}){
  if(authorize({actor,ownerId,action:'approval.decide'})!=='allow')return false;
  if(!request||request.status!=='pending'||!validId(request.id)||!validId(request.requesterId)||request.requesterId===actor.id||request.requesterId!==requester?.id)return false;
  if(!Number.isFinite(now)||!Number.isFinite(request.expiresAt)||request.expiresAt<=now)return false;
  if(!Number.isSafeInteger(request.expectedRevision)||request.expectedRevision<0||request.expectedRevision!==currentRevision)return false;
  if(typeof payloadDigest!=='string'||!/^[0-9a-f]{64}$/.test(payloadDigest)||payloadDigest!==request.payloadDigest)return false;
  const rule=Object.prototype.hasOwnProperty.call(ACTIONS,request.action)?ACTIONS[request.action]:null;
  if(!rule||rule.kind!=='write')return false;
  // Re-check the requester's current access; revoking a member invalidates requests.
  return authorize({actor:requester,ownerId,action:request.action})==='request';
}
module.exports={LEVELS,ROLES,ACTIONS,authorize,canApprove};
