#!/usr/bin/env node
'use strict';
// Explicitly isolated HTTP/SQL lifecycle checks. No network in default/--plan
// mode. Only uniquely named businesses/accounts created by this execution can be
// mutated. No settings writes, deletes, cleanup, secrets in output, or retries.
const crypto=require('node:crypto');
const {Client,loadFixture}=require('./test-live-roles');
const {validateAdminFixture}=require('./test-live-admin');
const ORIGIN='http://127.0.0.1:4317';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
class Failure extends Error{constructor(label,details={}){super(label);this.details=details;}}
function ensure(value,label,details){if(!value)throw new Failure(label,details);}
function plan(){return {origin:ORIGIN,usage:'BASE_URL=http://127.0.0.1:4317 QA_FIXTURES_FILE=<private fixture> node scripts/test-live-trials.js --run',modes:{'--plan':'No fixture or network.','--validate':'Validate private fixture only.','--run':'Explicit isolated integration run.'},independentPrecondition:'Caller verifies the loopback server uses only the isolated QA database. Global trials must be enabled; shared settings are read but never changed.',checks:['platform identity and consent','concurrent trial starts yield one license','global trial days/device limits cannot be overridden','owner API access and synthetic product creation during trial','trial cannot be renewed/edited into a commercial license','inactive business and previous-trial guards','concurrent conversion yields one commercial update retaining license ID and data','converted modules and branches addon','duplicate active-license and alternate-editor guards','new-business trial obeys the same global settings'],mutations:'Two newly named QA businesses, one new owner, one product, trial/commercial licenses and one explicitly selected branches addon. Status changes affect only those new IDs.',noDeletes:true,noCleanup:true,noMutationRetries:true};}
async function run(fixture,base){
  ensure(base.origin===ORIGIN,'Only the isolated loopback QA origin is permitted.');
  const adminFixture=validateAdminFixture(fixture,base),runId='QA-TRIAL-'+Date.now().toString(36).toUpperCase()+'-'+crypto.randomBytes(4).toString('hex').toUpperCase();
  const requests=[],passed=[],uncertainWrites=[],businessIds=new Set(),licenseIds=new Set(),userIds=new Set(),productIds=new Set(),created={businessIds:[],licenseIds:[],userIds:[],productIds:[]};
  const admin=new Client('platform-admin',base,requests),owner=new Client('new-trial-owner',base,requests);
  const ownerCredentials={email:runId.toLowerCase()+'-owner@example.invalid',password:'Qa!'+crypto.randomBytes(24).toString('base64url')};
  const names=new Set([runId+' existing business',runId+' new trial business']);
  let adminVerified=false,ownerVerified=false,currentStep='initialization',failure;
  const ownedBusiness=id=>ensure(businessIds.has(id),'Mutation must target only a business created in this run.');
  const ownedLicense=id=>ensure(licenseIds.has(id),'Mutation must target only a license returned by this run.');
  function guard(who,method,endpoint,input={}){
    ensure(new URL(endpoint,base).origin===ORIGIN,'Request cannot leave the isolated origin.');
    ensure(method!=='DELETE','Deletes are forbidden.');if(method==='GET')return;
    if(endpoint==='/api/auth/logout')return;
    if(endpoint==='/api/auth/login'){ensure(who===admin?input.email===adminFixture.email:input.email===ownerCredentials.email,'Login identity is not an approved synthetic account.');return;}
    ensure(who===admin?adminVerified:ownerVerified,'Authenticated synthetic identity must be pinned before mutation.');
    if(endpoint==='/api/admin/businesses'&&method==='POST'){ensure(who===admin&&names.has(input.name)&&input.slug===input.name.toLowerCase().replace(/ /g,'-'),'Business creation must use this run\'s unique name and slug.');return;}
    if(endpoint==='/api/admin/businesses'&&method==='PATCH'){ensure(who===admin,'Only synthetic administrator can change business status.');ownedBusiness(input.id);return;}
    if(endpoint==='/api/admin/users'&&method==='POST'){ensure(who===admin&&input.email===ownerCredentials.email,'Only one generated owner may be created.');ownedBusiness(input.businessId);return;}
    if(endpoint==='/api/admin/business-trial'&&method==='POST'){ownedBusiness(input.businessId);return;}
    if(endpoint==='/api/admin/licenses'&&method==='POST'){ownedBusiness(input.businessId);return;}
    if(['/api/admin/licenses','/api/admin/business-license'].includes(endpoint)&&method==='PATCH'){ownedLicense(input.id);if(input.businessId)ownedBusiness(input.businessId);return;}
    if(endpoint==='/api/business/erp'&&method==='POST'){ensure(who===owner&&input.module==='products'&&input.name===runId+' product'&&input.sku===runId,'Only one synthetic product may be created.');return;}
    throw new Failure('Mutation is outside the trial-test allowlist.');
  }
  function remember(data){
    const b=data?.business;if(UUID.test(b?.id||'')&&names.has(b.name)){businessIds.add(b.id);if(!created.businessIds.includes(b.id))created.businessIds.push(b.id);}
    const l=data?.license||data?.trialLicense;if(UUID.test(l?.id||'')&&(businessIds.has(l.business_id)||data?.business&&businessIds.has(data.business.id))){licenseIds.add(l.id);if(!created.licenseIds.includes(l.id))created.licenseIds.push(l.id);}
    const u=data?.user;if(UUID.test(u?.id||'')&&u.email===ownerCredentials.email&&businessIds.has(u.businessId)){userIds.add(u.id);if(!created.userIds.includes(u.id))created.userIds.push(u.id);}
    const p=data?.product;if(UUID.test(p?.id||'')&&p.name===runId+' product'){productIds.add(p.id);if(!created.productIds.includes(p.id))created.productIds.push(p.id);}
  }
  async function request(who,method,endpoint,status,label,options={}){
    currentStep=label;guard(who,method,endpoint,options.body);let response;
    try{response=await who.request(method,endpoint,options);}catch(_){if(method!=='GET')uncertainWrites.push({method,endpoint,reason:'transport-error; never retried'});throw new Failure(label,{transportError:true});}
    remember(response.data);
    if(response.status>=500&&method!=='GET')uncertainWrites.push({method,endpoint,status:response.status,reason:'server error; mutation may have committed; never retried'});
    const details={expectedStatus:status,actualStatus:response.status};if(/^[A-Z0-9_]{1,80}$/.test(response.data?.code||''))details.code=response.data.code;
    ensure((Array.isArray(status)?status:[status]).includes(response.status),label,details);ensure(response.data&&typeof response.data==='object',label+': JSON response required.');
    passed.push(label);process.stdout.write('PASS '+label+'\n');return Array.isArray(status)?response:response.data;
  }
  const adminRequest=(method,endpoint,status,label,body)=>request(admin,method,endpoint,status,label,{body});
  const get=(who,endpoint,label,query)=>request(who,'GET',endpoint,200,label,{query});
  const days=license=>Math.round((Date.parse(String(license.expires_at).slice(0,10)+'T00:00:00Z')-Date.parse(String(license.sold_at).slice(0,10)+'T00:00:00Z'))/86400000);
  const edit=license=>({id:license.id,plan:license.plan,status:'active',setupAmount:Number(license.setup_amount||0),monthlyAmount:Number(license.monthly_amount||0),configurationPlan:null,billingDay:1,userLimit:license.user_limit,deviceLimit:license.device_limit,modules:license.modules});
  try{
    await request(admin,'POST','/api/auth/login',200,'synthetic administrator login',{body:{email:adminFixture.email,password:adminFixture.password}});
    const identity=await get(admin,'/api/auth/me','pin synthetic administrator identity');ensure(identity.authenticated&&identity.user?.id===adminFixture.id&&identity.user.isPlatformAdmin===true&&identity.user.businessId===null,'Administrator identity mismatch.');adminVerified=true;
    const settings=(await get(admin,'/api/admin/license-settings','read trial settings without modifying them')).settings;
    ensure(settings?.trialEnabled===true,'The isolated fixture must have trials enabled. No settings were changed.');
    const catalog=await get(admin,'/api/admin/license-plan-settings','read commercial plan and addon catalog');const selectedPlan=catalog.plans?.find(row=>row.plan_key==='enterprise');
    ensure(selectedPlan&&['products','employees','users'].every(key=>selectedPlan.modules?.includes(key)),'Isolated Enterprise plan must include product and user modules.');
    ensure(catalog.modules?.some(row=>row.module_key==='branches'&&row.commercial_mode==='addon'&&row.implemented===true),'Isolated catalog must include the implemented branches addon.');
    const baseline=await get(admin,'/api/admin/businesses','record preexisting business IDs');const preexistingIds=new Set((baseline.businesses||[]).map(row=>row.id));
    const name=runId+' existing business';const business=await adminRequest('POST','/api/admin/businesses',201,'create a fresh business without a trial',{name,slug:name.toLowerCase().replace(/ /g,'-'),industry:'comercios_generales',configMode:'template',licensePlanKey:'enterprise',activateTrial:false,trialOptInConfirmed:false});
    const businessId=business.business?.id;ownedBusiness(businessId);ensure(!preexistingIds.has(businessId)&&business.licenseCreated===false,'New business must be distinct and initially unlicensed.');
    const account=await adminRequest('POST','/api/admin/users',201,'create a synthetic owner in the fresh business',{...ownerCredentials,name:runId+' owner',role:'admin',businessId});const ownerId=account.user?.id;ensure(userIds.has(ownerId),'New owner must be returned and scoped to the fresh business.');
    const trialBody={businessId,plan:'enterprise',trialOptInConfirmed:true,trialDays:3650,deviceLimit:99};
    const noConsent=await adminRequest('POST','/api/admin/business-trial',400,'reject trial start without explicit consent',{...trialBody,trialOptInConfirmed:false});ensure(noConsent.code==='TRIAL_CONSENT_REQUIRED','Consent error must be explicit.');
    const starts=await Promise.all([adminRequest('POST','/api/admin/business-trial',[201,409],'concurrent trial start A',trialBody),adminRequest('POST','/api/admin/business-trial',[201,409],'concurrent trial start B',trialBody)]);
    ensure(starts.filter(value=>value.status===201).length===1&&starts.filter(value=>value.status===409).length===1,'Concurrent starts must create exactly one trial.');
    const trial=starts.find(value=>value.status===201).data.license;ownedLicense(trial.id);ensure(trial.is_trial===true&&Number(trial.trial_days)===Number(settings.trialDays)&&days(trial)===Number(settings.trialDays),'Trial duration must equal global settings.');ensure(trial.device_limit===null?settings.deviceLimit===null:Number(trial.device_limit)===Number(settings.deviceLimit),'Trial device quota must equal global settings.');
    await request(owner,'POST','/api/auth/login',200,'new owner authenticates during trial',{body:ownerCredentials});
    const ownerIdentity=await get(owner,'/api/auth/me','pin newly created owner and trial business');ensure(ownerIdentity.authenticated&&ownerIdentity.user?.id===ownerId&&ownerIdentity.user.businessId===businessId&&ownerIdentity.user.isPlatformAdmin===false,'Owner identity mismatch.');ownerVerified=true;
    const info=await get(owner,'/api/license/info','owner sees the active trial');ensure(info.license?.license_code===trial.license_code&&info.license.is_trial===true,'Owner must see the trial created above.');
    await request(owner,'GET','/api/business/erp',403,'trial without branches addon cannot access branch administration',{query:{module:'branches'}});
    const trialCash=await get(owner,'/api/business/erp','cash resolves the main branch without the branches addon',{module:'cash'});
    ensure(UUID.test(trialCash.activeBranchId||'')&&trialCash.branches?.length===1&&trialCash.branches[0].id===trialCash.activeBranchId&&typeof trialCash.branches[0].code==='string'&&trialCash.branches[0].code&&typeof trialCash.branches[0].name==='string'&&trialCash.branches[0].name,'Cash must expose the sole scoped branch as id/code/name without requiring branch administration.');
    created.mainBranchId=trialCash.activeBranchId;
    await request(owner,'POST','/api/admin/business-trial',403,'owner cannot grant another trial',{body:trialBody});
    const conversion={id:trial.id,businessId,action:'convert_trial',conversionConfirmed:true,systemName:'Mattsystem',plan:'enterprise',durationType:'custom_days',durationDays:30,billingDay:1,additionalModules:['branches'],notes:runId};
    await request(owner,'PATCH','/api/admin/licenses',403,'owner cannot self-convert a trial',{body:conversion});
    const product=await request(owner,'POST','/api/business/erp',201,'create a product that must survive conversion',{body:{module:'products',name:runId+' product',sku:runId,category:'QA synthetic',unit:'unidad',salePrice:10000,costPrice:4000,minStock:0}});ensure(productIds.has(product.product?.id),'Synthetic product must be identified.');
    for(const [label,payload] of [['renew',{action:'renew',durationType:'permanent'}],['activate',{action:'activate',durationType:'year_5'}],['status',{status:'active'}]]){
      const denied=await adminRequest('PATCH','/api/admin/licenses',409,'trial cannot use generic '+label,{id:trial.id,...payload});ensure(denied.code==='TRIAL_CONVERSION_REQUIRED','Trial must require explicit conversion.');
    }
    const deniedEdit=await adminRequest('PATCH','/api/admin/business-license',409,'business-license editor cannot silently convert a trial',edit(trial));ensure(deniedEdit.code==='TRIAL_CONVERSION_REQUIRED','Editor must use explicit conversion.');
    await adminRequest('PATCH','/api/admin/licenses',200,'mark only the new trial expired',{id:trial.id,status:'expired'});
    const previous=await adminRequest('POST','/api/admin/business-trial',409,'expired trial cannot be started again',trialBody);ensure(previous.code==='TRIAL_ALREADY_USED','Trial history must prevent restarting an expired trial.');
    await adminRequest('PATCH','/api/admin/businesses',200,'deactivate only the synthetic business',{id:businessId,active:false});
    const inactive=await adminRequest('POST','/api/admin/business-trial',409,'inactive business cannot start a trial',trialBody);ensure(inactive.code==='BUSINESS_INACTIVE','Inactive guard must be explicit.');
    await adminRequest('PATCH','/api/admin/businesses',200,'reactivate only the synthetic business',{id:businessId,active:true});
    const conversions=await Promise.all([adminRequest('PATCH','/api/admin/licenses',[200,409],'concurrent conversion A',conversion),adminRequest('PATCH','/api/admin/licenses',[200,409],'concurrent conversion B',conversion)]);
    ensure(conversions.filter(value=>value.status===200).length===1&&conversions.filter(value=>value.status===409).length===1,'Only one concurrent conversion may succeed.');
    const paid=conversions.find(value=>value.status===200).data.license;ensure(paid.id===trial.id&&paid.business_id===businessId&&paid.is_trial===false&&paid.status==='active','Conversion must update the same trial row to commercial.');ensure(paid.created_at===trial.created_at&&paid.trial_started_at===trial.trial_started_at,'Creation date and trial history must be retained.');ensure(days(paid)===30&&/^MTS-/.test(paid.license_code),'Commercial code and duration must be applied.');
    const licenses=await get(admin,'/api/admin/licenses','verify one commercial license after concurrent conversion');const scoped=licenses.licenses?.filter(row=>row.business_id===businessId);ensure(scoped?.length===1&&scoped[0].id===trial.id&&scoped[0].is_trial===false,'Conversion must not insert a duplicate license.');
    // Business status changes revoke sessions; re-authenticate the same new owner.
    await request(owner,'POST','/api/auth/login',200,'owner signs in again after status revocation',{body:ownerCredentials});
    const afterInfo=await get(owner,'/api/license/info','owner sees converted commercial conditions');ensure(afterInfo.license?.license_code===paid.license_code&&afterInfo.license.is_trial===false,'Owner must see commercial conditions after conversion.');
    const products=await get(owner,'/api/business/erp','product and values survive conversion',{module:'products'});const preserved=products.products?.find(row=>row.id===product.product.id);ensure(preserved?.name===runId+' product'&&Number(preserved.sale_price)===10000&&Number(preserved.cost_price)===4000,'Conversion must preserve product data.');
    const branches=await get(owner,'/api/business/erp','converted addon enables the retained main branch',{module:'branches'});ensure(branches.branches?.length===1&&branches.branches[0].is_main===true&&branches.branches[0].id===created.mainBranchId,'Conversion must preserve the main branch previously resolved by cash and enable the explicitly selected addon.');
    const pending=await adminRequest('POST','/api/admin/licenses',201,'create a separate pending commercial offer',{businessId,plan:'enterprise',status:'pending',durationType:'monthly'});ownedLicense(pending.license?.id);
    const duplicateEdit=await adminRequest('PATCH','/api/admin/business-license',409,'alternate editor cannot activate a duplicate license',edit(pending.license));ensure(duplicateEdit.code==='ACTIVE_LICENSE_EXISTS','Duplicate editor activation must be rejected.');
    const duplicateActivation=await adminRequest('PATCH','/api/admin/licenses',409,'activation cannot bypass the converted commercial license',{id:pending.license.id,action:'activate',durationType:'monthly'});ensure(duplicateActivation.code==='ACTIVE_LICENSE_EXISTS','Duplicate generic activation must be rejected.');
    await adminRequest('PATCH','/api/admin/licenses',200,'suspend only the converted commercial license',{id:trial.id,status:'suspended'});
    const used=await adminRequest('POST','/api/admin/business-trial',409,'converted trial history survives commercial suspension',trialBody);ensure(used.code==='TRIAL_ALREADY_USED','Converting cannot erase prior trial eligibility history.');
    await adminRequest('PATCH','/api/admin/licenses',200,'restore the synthetic commercial license',{id:trial.id,status:'active'});
    const newName=runId+' new trial business';const withTrial=await adminRequest('POST','/api/admin/businesses',201,'new-business trial also uses the global duration',{name:newName,slug:newName.toLowerCase().replace(/ /g,'-'),industry:'comercios_generales',configMode:'template',licensePlanKey:'enterprise',trialPlanKey:'enterprise',activateTrial:true,trialOptInConfirmed:true,trialDays:3650});ownedBusiness(withTrial.business?.id);ensure(!preexistingIds.has(withTrial.business.id)&&withTrial.trialLicense?.isTrial===true&&Number(withTrial.trialLicense.trialDays)===Number(settings.trialDays),'New-business trial cannot override global duration.');
    const newLicense=await get(admin,'/api/admin/business-license','new-business trial has global device quota',{businessId:withTrial.business.id});ensure(newLicense.license?.device_limit===null?settings.deviceLimit===null:Number(newLicense.license?.device_limit)===Number(settings.deviceLimit),'New-business trial device quota must follow global settings.');
  }catch(error){failure=error instanceof Failure?{step:currentStep,label:error.message,...error.details}:{step:currentStep,label:'Unexpected test error; response bodies and credentials omitted.'};}
  finally{for(const who of [owner,admin].filter(client=>client.cookies.has('pa_session'))){try{await request(who,'POST','/api/auth/logout',200,who.role+' final logout');}catch(_){if(!failure)failure={step:'final logout',label:'Could not close synthetic session.'};}}}
  const summary={runId,origin:base.origin,result:failure?'failed':'passed',passedChecks:passed.length,requestCount:requests.length,syntheticRecords:created,uncertainWrites,lastRequests:requests.slice(-12)};if(failure)summary.failure=failure;process.stdout.write(JSON.stringify(summary,null,2)+'\n');if(failure)process.exitCode=1;return summary;
}
async function main(){const args=process.argv.slice(2);ensure(args.length<=1&&args.every(value=>['--plan','--validate','--run'].includes(value)),'Use --plan, --validate or --run.');if(!args.length||args[0]==='--plan'){process.stdout.write(JSON.stringify(plan(),null,2)+'\n');return;}const {fixture,base}=loadFixture();validateAdminFixture(fixture,base);ensure(base.origin===ORIGIN,'Only the isolated loopback QA origin is permitted.');if(args[0]==='--validate'){process.stdout.write('Private fixture safeguards valid. No HTTP requests sent.\n');return;}await run(fixture,base);}
if(require.main===module)main().catch(error=>{process.stderr.write((error instanceof Failure?error.message:'Isolated fixture validation failed; private details omitted.')+'\n');process.exitCode=1;});
module.exports={plan,run};
