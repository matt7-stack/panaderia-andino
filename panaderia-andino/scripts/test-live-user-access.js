#!/usr/bin/env node
'use strict';
// Guarded API QA for invitations/recovery. --plan (default) and --validate do
// not send HTTP. --run creates only new synthetic accounts in the isolated
// fixture business. Account mutations target IDs returned by this execution.
// Link secrets/passwords stay in memory and are never included in evidence.
const crypto = require('node:crypto');
const { Client, loadFixture } = require('./test-live-roles');
const ORIGIN = 'http://127.0.0.1:4317';
const USERS = '/api/business/users';
const ADMIN_USERS = '/api/admin/users';
const REDEEM = '/api/auth/access-link';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function ensure(ok,label) { if (!ok) throw new Error(label); }
function validate(fixture,base) {
  ensure(base.origin===ORIGIN,'Only the explicitly isolated loopback QA origin is allowed.');
  const admin=fixture.platformAdmin;
  ensure(admin&&UUID.test(admin.id||'')&&typeof admin.email==='string'&&typeof admin.password==='string'&&admin.password.length>=12,
    'A private synthetic platformAdmin fixture is required.');
  ensure(admin.businessId==null,'The fixture platform administrator must not belong to a business.');
  return admin;
}
function plan() {
  return {
    origin:ORIGIN,
    usage:'BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=<private fixture outside repo> node scripts/test-live-user-access.js --run',
    modes:{'--plan':'No fixture or network.','--validate':'Fixture validation only.','--run':'Explicit isolated integration run.'},
    preconditions:'Migration 066 applied to isolated QA; fixture from test-live-roles plus synthetic platformAdmin; one spare staff slot; unlimited or at least four device slots; maintenance off.',
    checks:['manual staff and owner invitation','reserved quota and metadata secrecy','owner/platform authorization','single-use concurrent redemption',
      'normal login after password setup','regeneration and explicit revocation','password-change invalidation','recovery and stale-session rejection',
      'deactivation invalidation','platform recovery of a business owner'],
    mutations:'Creates one invited employee and one invited business owner in the isolated fixture business; only their passwords, links and sessions change; new employee is deactivated at the end.',
    noMessages:true,noDeletes:true,noCleanup:true,noMutationRetries:true,
    limitation:'API/session integration. SQL expiry and direct database privileges are checked separately in test-user-access-links.sql.'
  };
}
async function run(fixture,base) {
  const platformFixture=validate(fixture,base);
  const runId='qa-access-'+Date.now().toString(36)+'-'+crypto.randomBytes(4).toString('hex');
  const requests=[],passed=[],clients=[],created={userIds:[]};
  const ownedUsers=new Set(),tokens=new Map();
  const client=role=>{const c=new Client(role,base,requests);clients.push(c);return c;};
  const admin=client('platform-admin'),owner=client('owner'),supervisor=client('supervisor'),invited=client('new-employee'),newOwner=client('new-owner');
  const anonymous=client('anonymous');
  const firstPassword='Qa!'+crypto.randomBytes(24).toString('base64url');
  const secondPassword='Qa!'+crypto.randomBytes(24).toString('base64url');
  const recoveredPassword='Qa!'+crypto.randomBytes(24).toString('base64url');
  const ownerPassword='Qa!'+crypto.randomBytes(24).toString('base64url');
  const recoveredOwnerPassword='Qa!'+crypto.randomBytes(24).toString('base64url');
  const invitedEmail=runId+'-employee@example.invalid',ownerEmail=runId+'-owner@example.invalid';
  const record=label=>{passed.push(label);process.stdout.write('PASS '+label+'\n');};
  async function expect(who,method,path,status,label,input,headers) {
    const result=await who.request(method,path,{...(input===undefined?{}:{body:input}),...(headers?{headers}:{})});
    ensure(result.status===status,label+': expected HTTP '+status+', received '+result.status+'.');
    ensure(result.data&&typeof result.data==='object',label+': expected a JSON object.');
    record(label);return result.data;
  }
  function own(id) { ensure(ownedUsers.has(id),'Mutation attempted to target an account not created by this run.'); }
  function rememberUser(user) {
    ensure(user&&UUID.test(user.id||''),'Create response must contain a valid account ID.');
    ownedUsers.add(user.id);created.userIds.push(user.id);return user.id;
  }
  function tokenOf(data,id,kind) {
    own(id);
    const link=data.accessLink;
    ensure(link&&link.kind===kind&&link.delivery==='manual','Generated link must use the expected manual delivery mode.');
    ensure(/^\/app\.bundle\.html#acceso=[A-Za-z0-9_-]{43}$/.test(link.path||''),'Generated link must keep its secret in the app URL fragment.');
    const parsed=new URL(link.path,base);
    ensure(parsed.origin===base.origin&&!parsed.search,'Generated link must stay on the isolated origin without query secrets.');
    const token=new URLSearchParams(parsed.hash.slice(1)).get('acceso');
    ensure(!tokens.has(token),'Regeneration must use a fresh token.');
    const remaining=Date.parse(link.expiresAt)-Date.now(),hours=kind==='invitation'?48:1;
    ensure(remaining>(hours*3600000)-120000&&remaining<=(hours*3600000)+120000,'Generated link has an unexpected expiry.');
    tokens.set(token,id);return token;
  }
  async function issue(who,endpoint,id,label,kind='password_reset') {
    own(id);
    return tokenOf(await expect(who,'PATCH',endpoint,200,label,{id,action:'issue_access_link'}),id,kind);
  }
  async function redeem(who,token,password,status,label,headers) {
    ensure(tokens.has(token),'Redemption attempted to use a token not created by this run.');
    return expect(who,'POST',REDEEM,status,label,{token,password},headers);
  }
  try {
    const adminLogin=await expect(admin,'POST','/api/auth/login',200,'synthetic platform administrator logs in',platformFixture);
    ensure(adminLogin.user?.id===platformFixture.id&&adminLogin.user?.isPlatformAdmin===true,'Platform fixture identity did not match.');
    for(const [who,role] of [[owner,'owner'],[supervisor,'supervisor']]) {
      const result=await expect(who,'POST','/api/auth/login',200,role+' logs in',fixture.users[role]);
      ensure(result.user?.businessId===fixture.businessId&&result.user?.isPlatformAdmin===false,'Fixture role escaped the isolated business.');
      ensure(result.user.role===(role==='owner'?'admin':'supervisor'),'Fixture business role did not match.');
    }
    const baseline=await expect(owner,'GET',USERS,200,'owner reads baseline staff quota');
    ensure(baseline.limits?.remaining==null||baseline.limits.remaining>=1,'This isolated test needs one free staff slot.');
    const createdStaff=await expect(owner,'POST',USERS,201,'owner creates an invitation without a shared password',{
      name:'QA invited employee '+runId,email:invitedEmail,delivery:'link',role:'employee',permissions:{'products.view':true}
    });
    const employeeId=rememberUser(createdStaff.employee);
    ensure(createdStaff.employee.active===true&&createdStaff.employee.password_setup_pending===true,'Invitation must reserve an active pending account.');
    const initialToken=tokenOf(createdStaff,employeeId,'invitation');
    let list=await expect(owner,'GET',USERS,200,'owner sees pending invitation and reserved slot');
    ensure(list.employees.some(u=>u.id===employeeId&&u.password_setup_pending===true),'Pending account is missing from staff list.');
    ensure(Number(list.limits.activeEmployees)===Number(baseline.limits.activeEmployees)+1,'Pending invitation did not reserve a staff slot.');
    ensure(!JSON.stringify(list).includes(initialToken)&&!JSON.stringify(list).includes('token_hash'),'Account lists must never expose link secrets or hashes.');
    await expect(invited,'POST','/api/auth/login',401,'pending invitation cannot authenticate',{email:invitedEmail,password:firstPassword});
    for(const action of ['issue_access_link','revoke_access_links'])
      await expect(supervisor,'PATCH',USERS,403,'supervisor cannot '+action,{id:employeeId,action});
    await expect(owner,'PATCH',USERS,404,'owner cannot recover a platform account',{id:platformFixture.id,action:'issue_access_link'});
    await redeem(anonymous,initialToken,firstPassword,403,'cross-origin redemption is denied',{origin:'https://untrusted.example'});
    await redeem(anonymous,initialToken,'short',400,'invalid password does not consume invitation');
    own(employeeId);
    await expect(owner,'PATCH',USERS,200,'owner explicitly revokes the initial invitation',{id:employeeId,action:'revoke_access_links'});
    await redeem(anonymous,initialToken,firstPassword,403,'revoked invitation is rejected');
    const activeToken=await issue(owner,USERS,employeeId,'owner regenerates a pending invitation','invitation');

    const raceA=client('redeemer-a'),raceB=client('redeemer-b');
    const race=await Promise.all([raceA.request('POST',REDEEM,{body:{token:activeToken,password:firstPassword}}),
      raceB.request('POST',REDEEM,{body:{token:activeToken,password:firstPassword}})]);
    ensure(race.filter(r=>r.status===200).length===1&&race.filter(r=>r.status===403).length===1,
      'Concurrent redemption must allow exactly one winner.');
    ensure(!raceA.cookies.has('pa_session')&&!raceB.cookies.has('pa_session'),'Redemption must not bypass normal login.');
    record('concurrent invitation redemption succeeds exactly once without creating a session');
    await redeem(anonymous,activeToken,firstPassword,403,'consumed invitation cannot be replayed');
    const employeeLogin=await expect(invited,'POST','/api/auth/login',200,'invited employee logs in with their chosen password',{email:invitedEmail,password:firstPassword});
    ensure(employeeLogin.user.id===employeeId&&employeeLogin.user.businessId===fixture.businessId&&employeeLogin.user.role==='employee',
      'Accepted invitation changed the account role or business.');
    ensure(employeeLogin.user.permissions?.['products.view']===true,'Accepted invitation lost owner-assigned permissions.');
    await expect(invited,'PATCH',USERS,403,'employee cannot issue their own recovery link',{id:employeeId,action:'issue_access_link'});
    list=await expect(owner,'GET',USERS,200,'accepted invitation becomes an active account without another slot');
    ensure(list.employees.some(u=>u.id===employeeId&&u.password_setup_pending===false),'Accepted account stayed pending.');
    ensure(Number(list.limits.activeEmployees)===Number(baseline.limits.activeEmployees)+1,'Acceptance consumed an extra staff slot.');

    const resetA=await issue(owner,USERS,employeeId,'owner creates an employee recovery link');
    await expect(invited,'GET','/api/auth/me',200,'issuing recovery leaves the current session until password reset');
    const resetB=await issue(owner,USERS,employeeId,'owner regenerates recovery with a fresh secret');
    await redeem(anonymous,resetA,recoveredPassword,403,'regenerated recovery rejects its predecessor');
    await expect(owner,'PATCH',USERS,200,'owner revokes an outstanding recovery link',{id:employeeId,action:'revoke_access_links'});
    await redeem(anonymous,resetB,recoveredPassword,403,'explicitly revoked recovery cannot change a password');
    const beforeChange=await issue(owner,USERS,employeeId,'owner creates recovery before a normal password change');
    await expect(invited,'POST','/api/auth/change-password',200,'employee changes own password normally',{currentPassword:firstPassword,newPassword:secondPassword});
    await redeem(anonymous,beforeChange,recoveredPassword,403,'normal password change invalidates older recovery links');
    const reset=await issue(owner,USERS,employeeId,'owner issues a fresh recovery link after password change');
    const stale=client('stale-employee-session');stale.cookies=new Map(invited.cookies);
    const recovered=await redeem(anonymous,reset,recoveredPassword,200,'employee resets their password with a valid link');
    ensure(recovered.email===invitedEmail&&!recovered.user&&!anonymous.cookies.has('pa_session'),'Recovery must return login guidance without a session.');
    await expect(stale,'GET','/api/auth/me',401,'recovery revokes the prior employee session');
    await expect(invited,'POST','/api/auth/login',401,'previous employee password stops working',{email:invitedEmail,password:secondPassword});
    await expect(invited,'POST','/api/auth/login',200,'recovered employee password permits normal login',{email:invitedEmail,password:recoveredPassword});
    const beforeDisable=await issue(owner,USERS,employeeId,'owner creates recovery before employee deactivation');
    await expect(owner,'PATCH',USERS,200,'owner deactivates only this new test employee',{id:employeeId,action:'terminate',reason:'Synthetic access QA finished'});
    await redeem(anonymous,beforeDisable,recoveredPassword,403,'deactivation invalidates outstanding recovery');
    await expect(owner,'PATCH',USERS,409,'owner cannot issue a link to inactive staff',{id:employeeId,action:'issue_access_link'});
    await expect(admin,'PATCH',ADMIN_USERS,404,'platform cannot issue a link to an inactive account',{id:employeeId,action:'issue_access_link'});
    const released=await expect(owner,'GET',USERS,200,'employee deactivation releases the reserved slot');
    ensure(Number(released.limits.activeEmployees)===Number(baseline.limits.activeEmployees),'Deactivation did not release the test staff slot.');

    const createdOwner=await expect(admin,'POST',ADMIN_USERS,201,'platform creates a business owner invitation',{
      name:'QA invited owner '+runId,email:ownerEmail,role:'admin',businessId:fixture.businessId,delivery:'link'
    });
    const newOwnerId=rememberUser(createdOwner.user);
    ensure(createdOwner.user.passwordSetupPending===true,'Platform invitation must start pending.');
    const ownerInvitation=tokenOf(createdOwner,newOwnerId,'invitation');
    await redeem(anonymous,ownerInvitation,ownerPassword,200,'business owner accepts their invitation');
    await expect(newOwner,'POST','/api/auth/login',200,'new business owner logs in normally',{email:ownerEmail,password:ownerPassword});
    await expect(owner,'PATCH',USERS,404,'tenant owner cannot recover another owner',{id:newOwnerId,action:'issue_access_link'});
    await expect(owner,'PATCH',ADMIN_USERS,403,'tenant session cannot invoke platform recovery',{id:newOwnerId,action:'issue_access_link'});
    const ownerReset=await issue(admin,ADMIN_USERS,newOwnerId,'platform issues owner recovery');
    const ownerStale=client('stale-owner-session');ownerStale.cookies=new Map(newOwner.cookies);
    await redeem(anonymous,ownerReset,recoveredOwnerPassword,200,'owner recovers access through the platform-issued link');
    await expect(ownerStale,'GET','/api/auth/me',401,'owner recovery revokes their previous session');
    await expect(newOwner,'POST','/api/auth/login',200,'recovered owner logs in with the new password',{email:ownerEmail,password:recoveredOwnerPassword});
    await expect(admin,'PATCH',ADMIN_USERS,404,'business recovery cannot target the platform administrator',{id:platformFixture.id,action:'issue_access_link'});
    const adminList=await expect(admin,'GET',ADMIN_USERS,200,'platform user list never repeats generated secrets');
    const adminText=JSON.stringify(adminList);
    ensure(!adminText.includes('token_hash')&&![...tokens.keys()].some(token=>adminText.includes(token)),
      'Platform list exposed a one-time link secret.');
    return {passed:passed.length,failed:0,checks:passed,created,requests};
  } catch(error) {
    return {passed:passed.length,failed:1,error:error.message,checks:passed,created,requests};
  } finally {
    for(const c of clients) if(c.cookies.has('pa_session')) {
      try { await c.request('POST','/api/auth/logout',{body:{}}); } catch (_) { /* no mutation retry */ }
      c.cookies.clear();
    }
    tokens.clear();
  }
}
async function main() {
  const mode=process.argv[2]||'--plan';
  if(mode==='--plan'){console.log(JSON.stringify(plan(),null,2));return;}
  ensure(['--validate','--run'].includes(mode),'Use --plan, --validate or --run.');
  const {fixture,base}=loadFixture();validate(fixture,base);
  if(mode==='--validate'){console.log(JSON.stringify({validated:true,origin:base.origin,network:false}));return;}
  const result=await run(fixture,base);console.log(JSON.stringify(result,null,2));
  if(result.failed)process.exitCode=1;
}
main().catch(error=>{console.error(JSON.stringify({failed:1,error:error.message}));process.exitCode=1;});
