'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {test}=require('node:test');
const vm=require('node:vm');
const root=path.join(__dirname,'..');
const source=fs.readFileSync(path.join(root,'equipo.html'),'utf8');
const api=fs.readFileSync(path.join(root,'api','[...path].js'),'utf8');
const migration=fs.readFileSync(path.join(root,'migrations','100_platform_team_expanded_direct_operations.sql'),'utf8');
const sections=source.match(/const sections=([^;]+);/)[1];
const actions=source.match(/const actions=([^;]+);/)[1];
const presentation=source.match(/\/\/ BEGIN TEAM_ACCESS_PRESENTATION\n([\s\S]*?)\/\/ END TEAM_ACCESS_PRESENTATION/)[1];
const ctx=vm.createContext({});
vm.runInContext('const sections='+sections+';const actions='+actions+';'+presentation+';globalThis.rules={sections,teamTemplate,teamVisibleSections,teamRequestActions};',ctx);
const rules=ctx.rules;
test('all 19 areas and conservative role templates are available',()=>{assert.equal(Object.keys(rules.sections).length,19);for(const k of Object.keys(rules.sections))assert.equal(rules.teamTemplate('administrator')[k],'none');assert.equal(rules.teamTemplate('commercial').commercial,'direct');assert.equal(rules.teamTemplate('commercial').health,'none');assert.equal(rules.teamTemplate('technical').health,'direct');assert.equal(rules.teamTemplate('technical').finance,'none');assert.equal(rules.teamTemplate('technical').team,'none');assert.equal(rules.teamTemplate('unknown').security,'none');});
test('no access is fail closed; read permits only consultation',()=>{assert.equal(rules.teamVisibleSections({}).length,0);assert.equal(rules.teamRequestActions({contracts:'read',addons:'read'}).length,0);});
test('direct operations are not presented as approval requests',()=>{const p={commercial:'direct',contracts:'direct',addons:'direct'};const keys=Array.from(rules.teamRequestActions(p),x=>x[0]);for(const action of ['commercial.estimate','contract.title','addon.description'])assert(!keys.includes(action));for(const action of ['contract.create','addon.change'])assert(keys.includes(action));});
test('all three changes can be requested without direct permission',()=>{const keys=Array.from(rules.teamRequestActions({commercial:'request',contracts:'request',addons:'request'}),x=>x[0]);for(const action of ['commercial.estimate','contract.title','addon.description'])assert(keys.includes(action));});
test('API and DB use explicit action allowlists; contract mutation is draft-only and revision checked',()=>{for(const a of ['commercial.estimate','contract.title','addon.description']){assert(api.includes("'"+a+"'"));assert(migration.includes("WHEN '"+a+"'"));}assert(migration.includes("status='draft' AND revision=p_expected::integer"));assert(migration.includes("commercial_mode='addon' AND description=p_expected"));assert(migration.includes("m.permissions->>sec IS DISTINCT FROM 'direct'"));});

test('native administrator and member portal share the same 19 permission areas and four access levels',()=>{const bundle=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');const native=bundle.match(/<script id="ms-platform-team-native">([\s\S]*?)<\/script>/)[1];assert.equal(native.match(/const sections=([^;]+);/)[1],sections);assert.equal(native.match(/const actions=([^;]+);/)[1],actions);assert(native.includes("request:'Con autorización',direct:'Acceso completo'"));assert(source.includes("request:'Con autorización',direct:'Acceso completo'"));assert.equal(native.match(/\/\/ BEGIN TEAM_ROLE_TEMPLATES\n([\s\S]*?)\/\/ END TEAM_ROLE_TEMPLATES/)[1],source.match(/\/\/ BEGIN TEAM_ROLE_TEMPLATES\n([\s\S]*?)\/\/ END TEAM_ROLE_TEMPLATES/)[1]);for(const word of ['Licencias','Estadísticas','Soporte','Nube','Respaldos'])assert(bundle.includes('>'+word+'<'));});

test('team sidebar renders only authorized sections, respects assigned scope and isolates owner navigation',()=>{
 const sidebar=source.match(/\/\/ BEGIN TEAM_SIDEBAR\n([\s\S]*?)\/\/ END TEAM_SIDEBAR/)[1];
 const context=vm.createContext({});
 vm.runInContext('const sections='+sections+';const actions='+actions+';'+presentation+';'+sidebar+';globalThis.side={teamSidebarItems,teamSidebarGroups};',context);
 const {teamSidebarItems:items,teamSidebarGroups:groups}=context.side;
 assert.deepEqual(Object.keys(items({businesses:'none',users:'read',licenses:'request',support:'direct',ai:'none'},false,false)),['users','licenses','support','requests']);
 assert.deepEqual(Object.keys(items({businesses:'direct',users:'read',contracts:'direct',finance:'read',support:'request'},true,false)),['businesses','users','support','requests']);
 assert.deepEqual(Object.keys(items({},false,false)),['requests']);
 assert.deepEqual(Object.keys(items({businesses:'direct'},false,true,2)),['members','requests','history']);
 const flattened=Array.from(groups).flatMap(g=>Array.from(g[1]));for(const key of Object.keys(rules.sections))assert.equal(flattened.filter(x=>x===key).length,1);
 assert(source.includes("link.setAttribute('aria-current','page')"));
 assert(source.includes('position:fixed;inset:0 auto 0 0;'));
 assert(source.includes('#nav.mobile-open{transform:translateX(0);visibility:visible}'));
 assert(source.includes("teamNavBackdrop').addEventListener('click'"));
 assert(source.includes("e.key==='Escape'"));
 assert(source.includes("teamMobile.addEventListener('change'"));
 new vm.Script(source.match(/<script>([\s\S]*?)<\/script>/)[1]);
});

test('team responsive records preserve labelled columns and touch-friendly actions without changing permissions',()=>{
 const bundle=fs.readFileSync(path.join(root,'app.bundle.html'),'utf8');
 assert(source.includes("td.dataset.field=key;td.dataset.label="));
 assert(source.includes("action.dataset.field='actions'"));
 assert(source.includes("th.scope='col'"));
 assert(source.includes('content:attr(data-label)'));
 assert(source.includes('.team-full-table table{display:block;width:100%;min-width:0}'));
 assert(source.includes('body.team-authenticated>header #logout,body.team-authenticated>header #backApp{display:none!important}'));
 assert(source.includes('#nav .team-side-exit{min-height:44px}'));
 assert(source.includes('#workspace input,#workspace select,#workspace textarea,#login input,#login select{min-height:44px;font-size:16px}'));
 assert(source.includes("full:'Módulo completo'"));
 assert(bundle.includes("full:'Módulo completo'"));
 assert(bundle.includes('ms-team-permission-responsive'));
 assert(!source.includes("full:'Módulo completo (vista administrativa)'"));
 new vm.Script(source.match(/<script>([\s\S]*?)<\/script>/)[1]);
});

test('business profile and personal account are scoped, responsive and independent of owner access',()=>{
 const sidebar=source.match(/\/\/ BEGIN TEAM_SIDEBAR\n([\s\S]*?)\/\/ END TEAM_SIDEBAR/)[1];
 const personal=source.match(/\/\/ BEGIN TEAM_PERSONAL_ACCOUNT\n([\s\S]*?)\/\/ END TEAM_PERSONAL_ACCOUNT/)[1];
 const context=vm.createContext({});
 vm.runInContext('const sections='+sections+';const actions='+actions+';const roleNames={administrator:"Administrador secundario"};'+presentation+';'+sidebar+';'+personal+';globalThis.profile={accountIdentity,memberQuickSections};',context);
 const {accountIdentity,memberQuickSections}=context.profile;
 assert.equal(accountIdentity({name:'Integrante Demo',role:'administrator'}).initials,'ID');
 const flags={usersVisible:true,licenseVisible:true,supportVisible:true};
 assert.deepEqual(Array.from(memberQuickSections({businesses:'direct',users:'read',licenses:'none'},false,flags)),['users']);
 assert.deepEqual(Array.from(memberQuickSections({businesses:'read',licenses:'read'},true,{licenseVisible:false})),[]);
 assert.deepEqual(Array.from(memberQuickSections({},false,flags)),[]);
 assert(source.includes('if(owner||!data?.member)return;'));
 assert(source.includes("data.member.permissions.businesses!==level"));
 assert(source.includes("if(section==='businesses'){openTeamBusiness(result,row,level);return;}"));
 assert(source.includes("const request=moduleRowRequest('businesses',row,level)"));
 assert(source.includes('id="teamAccountToggle"'));
 assert(source.includes('aria-labelledby="teamBusinessTitle"'));
 assert(source.includes('teamAccountControl:not([hidden])~#logout'));
 assert(!source.includes('/api/auth/change-password'));
 new vm.Script(source.match(/<script>([\s\S]*?)<\/script>/)[1]);
});


test('full business view shows the scoped profile inline, preserving table access',()=>{assert(source.includes('openTeamBusiness(result,row,level,details)'));assert(source.includes("function openTeamBusiness(result,row,level,inlineBody=null)"));assert(source.includes('data.member.permissions.businesses!==level'));assert(source.includes("data?.member?.moduleViews?.businesses!=='full'"));assert(source.includes('tablewrap.hidden=!tableMode'));assert(source.includes("content.insertBefore(p,anchor)"));new vm.Script(source.match(/<script>([\s\S]*?)<\/script>/)[1]);});

 test('104 expands valid levels without granting arbitrary writes or removing scope checks',()=>{const m=fs.readFileSync(path.join(root,'migrations','104_team_all_module_permissions.sql'),'utf8');assert(m.includes("'security','team'"));assert(m.includes("NOT IN ('none','read','request','direct')"));assert(!m.includes("AND x.value#>>'{}'='direct'"));assert(m.includes("IF scoped AND section NOT IN ('businesses','users','licenses','support')"));assert(m.includes("s.member_revision<>m.revision"));assert(m.includes("app_private.team_execute_direct"));assert(m.includes("m.permissions->>'backups'='direct'"));assert(m.includes("IF NOT app_private.team_can_request"));assert(m.includes("WHEN p_action='technical.reconnect' THEN 'health'"));});
