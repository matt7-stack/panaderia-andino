'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),{test}=require('node:test');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const ui=read('admin-operations.js'),html=read('app.bundle.html'),api=read('api/[...path].js'),team=read('equipo.html'),sql=read('migrations/102_admin_operations.sql');
test('new UI is syntactically valid and mounted in existing administration',()=>{new vm.Script(ui);assert(html.includes('/admin-operations.js?v=1'));assert(read('sw.js').includes('/admin-operations.js?v=1'));assert(ui.includes('auth()?.isPlatformAdmin===true'));assert(!ui.includes('.innerHTML'));});
test('scoped assignments, approvals and member work are protected at the database',()=>{assert(sql.includes("IF scoped AND section NOT IN ('businesses','users','licenses','support')"));assert(sql.includes('IF scoped AND NOT app_private.admin_ops_target_allowed'));assert(sql.includes('AND member_id=mid AND revision='));assert(sql.includes('r.expires_at<=now()'));assert(team.includes("api('work_list')"));assert(team.includes("api('work_update'"));});
test('daily reminders do not modify licenses or charge payments',()=>{const daily=sql.slice(sql.indexOf('CREATE OR REPLACE FUNCTION public.app_admin_ops_daily()'),sql.indexOf('CREATE OR REPLACE FUNCTION public.app_admin_ops(p_command'));assert(daily.includes('ON CONFLICT DO NOTHING'));assert(!/UPDATE public\.app_licenses|INSERT INTO public\.app_license_payments/.test(daily));assert(api.includes('public.app_admin_ops_daily()'));});

test('owner business directory retains real filters and actions, honest recorded totals, and an accessible table fallback',()=>{
 const marker=ui.match(/\/\/ BEGIN OWNER_BUSINESS_DIRECTORY\n([\s\S]*?)\/\/ END OWNER_BUSINESS_DIRECTORY/)[1];
 const ctx=vm.createContext({words:{active:'Activo'}});
 vm.runInContext(marker+';globalThis.rules={directoryTabs,directoryNumbers,directorySelection,directoryLicenseState}',ctx);
 const r=ctx.rules;
 assert.equal(r.directoryNumbers({recorded_income:10,recorded_expenses:3}).balance,7);
 assert.equal(r.directoryNumbers({recorded_income:10}).balance,null);
 assert.equal(r.directorySelection([{id:'b'}],'a'),null);
 assert.equal(r.directoryLicenseState({}),'Sin licencia');
 assert.equal(r.directoryTabs.length,8);
 assert(html.includes('window.MattsystemBusinessDirectory?.render(visible)'));
 assert(html.includes('if(window.MattsystemBusinessDirectory?.open(b))return;'));
 assert(ui.includes("if(!directoryActive()||!directorySelection(directory.rows,id))return false;"));
 assert(ui.includes("const d=await api('business',{businessId:id})"));
 assert(ui.includes("String(d?.business?.id)!==id"));
 assert(ui.includes("directory.table.hidden=canViewDirectory()&&!directory.tableMode"));
 assert(ui.includes("directoryClear();previous=u;"));
 assert(ui.includes("await api('contract_link'"));
 assert(ui.includes('Totales de los registros generales disponibles'));
});


test('business cards retain the original trial, license and classic table profile actions',()=>{
 assert(ui.includes("['Prueba gratuita','data-activate-business-trial']"));
 assert(ui.includes("['Actualizar licencia','data-update-business-license']"));
 assert(ui.includes("'Convertir prueba':'Activar licencia','data-activate-business-license'"));
 assert(ui.includes('open:b=>directory.tableMode?false:directoryOpen(b,true)'));
 assert(ui.includes('original.click();return true;'));
 assert(html.includes('data-activate-business-trial'));
 assert(html.includes('data-ms-business-profile'));
});


test('business directory becomes the primary workspace without changing the original create action',()=>{assert(ui.includes("page.querySelector('.page-heading')?.after(panel)"));assert(ui.includes("$('addBusinessButton')?.click()"));assert(ui.includes("directory.autoSelected=true"));assert(ui.includes('grid-template-columns:minmax(245px,32%) minmax(0,1fr)'));assert(read('scripts/stamp-build.js').includes("'mattsystem-pwa-v71-'+revision"));});


test('premium workspace keeps the old tools accessible and displays only recorded totals',()=>{assert(ui.includes("text('span','Herramientas adicionales y resumen general')"));assert(ui.includes("more.append(section)"));assert(ui.includes('directoryMovementCard(n)'));assert(ui.includes('Totales de los registros disponibles'));assert(ui.includes("value===null?'No disponible':money(value)"));assert(ui.includes('@container (min-width:620px)'));assert(ui.includes("$('mattsystemGuideButton')?.click()"));new vm.Script(read('admin-nav.js'));});


test('reference styling is limited to existing administrator pages and excludes business and client workspaces',()=>{const css=html.match(/\/\* BEGIN OWNER_REFERENCE_DESIGN:([\s\S]*?)\/\* END OWNER_REFERENCE_DESIGN \*\//)[1];assert(css.includes('body.platform-admin:not(.admin-support-mode)'));assert(!css.includes('#page-admin-panaderias'));assert(!css.includes('#page-movimientos'));assert(!css.includes('#page-productos'));for(const page of ["administracion","admin-centro","admin-maintenance","admin-usuarios","admin-equipo","admin-licencias","admin-cotizador","admin-commercial","admin-contracts","admin-precios","reportes-globales","admin-matt-ai","admin-security-overview","actividad","seguridad","salud-sistema","admin-notificaciones","admin-support","novedades","admin-version-published","accesos-rapidos"]){assert(html.includes('id="page-'+page+'"'));assert(css.includes('#page-'+page));}const licenseCss=html.match(/<style id="ms-license-desktop-layout">([\s\S]*?)<\/style>/)[1];assert(licenseCss.includes('#licenseCreateForm'));assert(licenseCss.includes('body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias'));assert(!licenseCss.includes('#page-admin-panaderias'));assert(!licenseCss.includes('#page-movimientos'));assert(!licenseCss.includes('#page-productos'));assert(css.includes('#priceCatalogForm'));assert(css.includes('#maiForm'));assert(css.includes('#accountDetailsDialog'));assert(css.includes('@media(max-width:767px)'));const icons=ui.match(/\/\/ BEGIN OWNER_REFERENCE_ICONS:([\s\S]*?)\/\/ END OWNER_REFERENCE_ICONS/)[1];assert(!/\.click\(|\bapi\(|fetch\(|addEventListener\(/.test(icons));new vm.Script(ui);});


test('reference layout is in the shipped HTML and provides real administration navigation without client changes',()=>{const style=html.match(/<style id="ms-admin-reference-static">([\s\S]*?)<\/style>/)[1];assert(style.includes('ADMIN_REFERENCE_STATIC_LAYOUT'));assert(style.includes('body.platform-admin:not(.admin-support-mode)'));assert(!style.includes('#page-admin-panaderias'));assert(style.includes('@media(min-width:1200px)'));assert.equal((html.match(/data-admin-reference="1"/g)||[]).filter(Boolean).length>=22,true);for(const id of ["administracion","admin-centro","admin-maintenance","admin-usuarios","admin-equipo","admin-licencias","admin-cotizador","admin-commercial","admin-contracts","admin-precios","reportes-globales","admin-matt-ai","admin-security-overview","actividad","seguridad","salud-sistema","admin-notificaciones","admin-support","novedades","admin-version-published","accesos-rapidos","guia-uso"])assert(html.includes('id="page-'+id+'" data-page="'+id+'" data-admin-reference="1"'));assert(!html.includes('id="page-admin-panaderias" data-page="admin-panaderias" data-admin-reference'));assert(!html.includes('class="ms-ref-access"'));assert(html.includes('class="ms-ref-routes ms-ref-team-routes"'));assert(html.includes('class="ms-ref-routes ms-ref-security-routes"'));assert(html.includes('data-admin-focus="msBackupBrand"'));assert(ui.includes('Owner reference styles are delivered directly by app.bundle.html'));assert(!ui.includes('BEGIN OWNER_REFERENCE_DESIGN'));new vm.Script(ui);});


test('admin home is separate, first in owner navigation, has no quick access section and starts on login',()=>{const page=html.match(/<section class="page-view" id="page-admin-inicio"[\s\S]*?<\/section>/)[0];assert(page.includes('msHomeActivity'));assert(page.includes('msHomePublished'));assert(!/Accesos rápidos|ms-ref-access/.test(page));const nav=read('admin-nav.js');assert(nav.indexOf("title: 'Inicio'")<nav.indexOf("title: 'Administración'"));const ownerRoutes=vm.runInNewContext(html.match(/const platformAdminPages=(\[[^\]]+\]);/)[1]);assert(ownerRoutes.includes('admin-inicio'));assert(ownerRoutes.includes('administracion'));const initial=html.slice(html.indexOf('const applyInitialRoute = async'),html.indexOf('const applyInitialRoute = async')+3500);assert(initial.includes("selectedPage = 'admin-inicio'"));assert(initial.includes("else pageNavigate('admin-inicio')"));assert(html.includes('body:not(.platform-admin) #page-admin-inicio'));assert(html.includes("window.PanaderiaAuth.api('/api/admin/home')"));const block=api.slice(api.indexOf("if(path==='/api/admin/home')"),api.indexOf("if(path==='/api/admin/overview')"));assert(block.includes('authenticated(req,res,true)'));assert(block.includes("req.method!=='GET'"));assert(!/\b(INSERT INTO|UPDATE\s+app_|DELETE FROM)\b/i.test(block));assert(block.includes('app_business_addons'));assert(block.includes('LIMIT 5'));assert(block.includes('octet_length(bb.payload::text)'));assert(block.includes("status='published'"));});

test('actual initial routing activates Inicio for the owner and keeps the client dashboard',async()=>{
 const start=html.indexOf('  const applyInitialRoute = async (user) => {');
 const end=html.indexOf("  window.addEventListener('panaderia:authenticated',()=>{",start);
 const source=html.slice(start,end);
 const makeNode=page=>({dataset:{pageLink:page},active:false,attrs:{},classList:{toggle(name,on){this.owner.active=on},add(){}},setAttribute(name,value){this.attrs[name]=value},removeAttribute(name){delete this.attrs[name]}});
 const home=makeNode('admin-inicio'),admin=makeNode('administracion'),dashboard=makeNode('dashboard'),links=['admin-inicio','administracion','dashboard'].map(makeNode);
 const nodes=[home,admin,dashboard,...links];for(const node of nodes)node.classList.owner=node;
 const navigation=[],hashes=[],labels=[];
 const context=vm.createContext({
   document:{body:{classList:{add(){}}},querySelectorAll(selector){if(selector==='.page-view')return [home,admin,dashboard];if(selector==='.nav-menu [data-page-link]')return links;throw Error('Unexpected selector '+selector)}},
   window:{location:{hash:''},history:{replaceState(...args){hashes.push(args[2])}}},
   $:selector=>selector==='[data-page="admin-inicio"]'?home:null,selectedPage:'dashboard',
   setText:(id,value)=>labels.push(value),pageNavigate:page=>navigation.push(page),renderAdminPanel(){},startAuthenticatedHydration:async()=>{},ensureBusinessRuntimeVersion:async()=>false,console:{error(...args){throw Error(args.join(' '))},warn(){}}
 });
 vm.runInContext(source+';globalThis.initialRoute=applyInitialRoute;',context);
 await context.initialRoute({isPlatformAdmin:true});
 assert.equal(home.active,true);assert.equal(admin.active,false);assert.equal(dashboard.active,false);assert.equal(links[0].attrs['aria-current'],'page');
 assert.equal(context.selectedPage,'admin-inicio');assert.deepEqual(navigation,['admin-inicio']);assert.deepEqual(hashes,['#admin-inicio']);assert.deepEqual(labels,['Inicio']);
 navigation.length=0;await context.initialRoute({isPlatformAdmin:false});assert.deepEqual(navigation,['dashboard']);
 assert(!/(?<!\$)\$\([^\n;]*?\)\.forEach\s*\(/g.test(html));
});


test('owner administration group starts collapsed and opens on deliberate navigation',()=>{
 const source=read('admin-nav.js');new vm.Script(source);
 const config=source.match(/const groups = (\[[\s\S]*?\]);/);
 assert(config,'Navigation groups exist');
 const groups=vm.runInNewContext(config[1]);
 const group=groups.find(item=>item.title==='Administración');
 assert(group);assert.equal(group.open,false);
 assert.deepEqual(Array.from(group.pages),['administracion','admin-centro']);
 const expand=source.match(/toggle\.addEventListener\('click', \(\) => \{([\s\S]*?)\n    \}\);/);
 assert(expand,'Group toggle exists');
 const content={hidden:!group.open},toggle={attrs:{'aria-expanded':String(group.open)},setAttribute(k,v){this.attrs[k]=v}};
 const context=vm.createContext({content,toggle});
 assert.equal(content.hidden,true);assert.equal(toggle.attrs['aria-expanded'],'false');
 vm.runInContext(expand[1],context);assert.equal(content.hidden,false);assert.equal(toggle.attrs['aria-expanded'],'true');
 vm.runInContext(expand[1],context);assert.equal(content.hidden,true);assert.equal(toggle.attrs['aria-expanded'],'false');
 assert(source.includes('.admin-nav-group__items[hidden]{display:none!important}'));
});

test('owner license desktop layout uses full-width sections and leaves commercial fields intact',()=>{
 const start=html.indexOf('<section class="page-view" id="page-admin-licencias"');
 const end=html.indexOf('<section class="page-view" id="page-admin-notificaciones"',start);
 const section=html.slice(start,end);
 assert.equal((section.match(/<article\b/g)||[]).length,(section.match(/<\/article>/g)||[]).length);
 const css=html.match(/<style id="ms-license-desktop-layout">([\s\S]*?)<\/style>/)[1];
 assert(css.includes('@media(min-width:992px)'));
 assert(css.includes('grid-template-columns:minmax(0,1fr)'));
 assert(css.includes('grid-row:auto!important'));
 assert(css.includes('grid-template-columns:repeat(3,minmax(0,1fr))'));
 assert(css.includes('grid-template-columns:repeat(4,minmax(0,1fr))'));
 assert(css.includes('height:auto!important;min-height:76px!important;overflow:visible!important'));
 assert(css.includes('overflow-x:auto!important'));
 assert(css.includes('div[hidden]{display:none!important}'));
 assert(css.includes('body.platform-admin:not(.admin-support-mode)'));
 assert(!/page-admin-licencias[^{}\n]*\{[^{}\n]*grid-row:3\/5/.test(html));
 for(const id of ['licensePlanSettingsForm','licenseCreateForm','licenseBusiness','licenseSetup','licenseMonthlyInput','licenseIncludeConfiguration','licenseConfigurationTier','licenseAdditionalModules','licensePriceSummary','licensesTableBody','trialAccessTableBody'])assert(section.includes('id="'+id+'"'));
});

test('license reference design retains real controls and calculates expiry and filters from data',()=>{
 const section=html.slice(html.indexOf('<section class="page-view" id="page-admin-licencias"'),html.indexOf('<section class="page-view" id="page-admin-notificaciones"'));
 const ids=[...section.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);assert.equal(new Set(ids).size,ids.length);
 for(const id of ['licenseCreateForm','licensePlanSettingsForm','licenseBusiness','licensePlan','licenseStatus','licenseDurationType','licenseConfigurationTier','licenseAdditionalModules','licensePriceSummary','licenseCreateSubmit','msLicensePlanCards','msLicenseExpiring','msLicenseExport','msLicenseFilter','licensesTableBody','trialAccessTableBody'])assert(ids.includes(id),id);
 const css=html.match(/<style id="ms-license-reference-design">([\s\S]*?)<\/style>/)[1];
 assert(css.includes('body.platform-admin:not(.admin-support-mode) .page-content #page-admin-licencias'));assert(css.includes('@container(min-width:1130px)'));assert(css.includes('@container(max-width:575px)'));
 const code=html.match(/\/\/ BEGIN OWNER_LICENSE_PRESENTATION([\s\S]*?)\/\/ END OWNER_LICENSE_PRESENTATION/)[1];
 const ctx=vm.createContext({});vm.runInContext(code+';globalThis.check={licenseUiDays,licenseUiExpiring,licenseUiFilter,licenseUiCsvCell};',ctx);
 const f=ctx.check;
 assert.equal(f.licenseUiDays('2026-12-14','2026-12-07'),7);assert.equal(f.licenseUiDays(null,'2026-12-07'),null);
 const rows=[{id:'1',business_name:'Café',plan:'basic',status:'active',expires_at:'2026-12-14'},{id:'2',status:'active',is_trial:true,expires_at:'2026-12-10'},{id:'3',status:'active',expires_at:'2026-12-15'}];
 assert.equal(f.licenseUiExpiring(rows,'2026-12-07'),1);assert.equal(f.licenseUiFilter(rows,'cafe','active').length,1);assert.equal(f.licenseUiFilter(rows,'','active').length,2);
 assert.equal(f.licenseUiCsvCell('=1+1'),'"\'=1+1"');assert.equal(f.licenseUiCsvCell('A"B'),'"A""B"');
});


test('security center exposes one owner sidebar entry and six internal destinations with a selected tab',()=>{
 const source=read('admin-nav.js');const groups=vm.runInNewContext(source.match(/const groups = (\[[\s\S]*?\]);/)[1]);
 const security=groups.find(g=>g.title==='Control y seguridad');assert.equal(security.direct,true);assert.deepEqual(Array.from(security.pages),['admin-control']);
 const pages=['admin-security-overview','actividad','seguridad','salud-sistema','admin-maintenance','admin-backups'];
 const sidebar=html.match(/<nav class="nav-menu"[^>]*>[\s\S]*?<\/nav>/)[0];
 assert(sidebar.includes('data-page-link="admin-control"'));for(const p of pages)assert(!sidebar.includes('data-page-link="'+p+'"'));
 for(const p of pages){const i=html.indexOf('id="page-'+p+'" data-page="'+p+'"');assert(i>=0,p);const start=html.indexOf('<nav class="ms-ref-routes ms-ref-security-routes"',i);assert(start>=i&&start-i<4500,p);const end=html.indexOf('</nav>',start);const tabs=html.slice(start,end);for(const dest of pages)assert(tabs.includes('data-admin-go="'+dest+'"'),p+' -> '+dest);assert.equal((tabs.match(/aria-current="page"/g)||[]).length,1);assert(tabs.includes('data-admin-go="'+p+'" aria-current="page"'));}
 assert(html.includes("securityWorkspace ? 'admin-control' : page"));assert(html.includes("securityWorkspace ? 'Centro de control' : (window.MattsystemIndustryProfiles?.pageTitle(currentUser,page,titles[page])||titles[page])"));assert(sidebar.includes('>Centro de control</span>'));assert(html.includes("if (page === 'admin-backups') void loadAdminBackups();"));
 const backup=html.slice(html.indexOf('id="page-admin-backups"'),html.indexOf('id="page-admin-security-overview"'));for(const id of ['adminBackupBusiness','adminBackupButton','refreshAdminBackups','adminBackupList']){assert(backup.includes('id="'+id+'"'));assert.equal(html.split('id="'+id+'"').length,2);}
 assert(!backup.includes('adminResetSystemButton'));assert(html.includes("currentUser?.isPlatformAdmin!==true&&(page.startsWith('admin-')"));assert(html.includes('body:not(.platform-admin) #page-admin-backups'));
});

test('control dashboard retains six real controls, a single sidebar entry and owner-only routing',()=>{
 const start=html.indexOf('id="page-admin-control" data-page="admin-control"');
 const end=html.indexOf('id="page-seguridad" data-page="seguridad"',start);
 assert(start>=0&&end>start);
 const view=html.slice(start,end);
 assert.equal((view.match(/<article class="cc-kpi /g)||[]).length,6);
 assert.equal((view.match(/<article class="cc-card cc-/g)||[]).length,6);
 for(const p of ['seguridad','admin-security-overview','actividad','salud-sistema','admin-maintenance','admin-backups'])assert(view.includes('data-admin-go="'+p+'"'),p);
 assert(view.includes('id="cc-timeline"'));
 assert(html.includes("const platformAdminPages=['admin-control'"));
 assert(html.includes("body:not(.platform-admin) #page-admin-control"));
 const script=read('security-overview.js');
 assert(script.includes("user?.isPlatformAdmin===true&&!window.PanaderiaAuth?.selectedBusinessId"));
 for(const endpoint of ['/api/health/ready','/api/admin/security','/api/admin/health','/api/admin/activity','/api/admin/maintenance'])assert(script.includes(endpoint));
});
