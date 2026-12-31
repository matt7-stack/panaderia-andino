'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { test } = require('node:test');

const root = path.resolve(process.env.MATTSYSTEM_UI_TEST_ROOT || path.join(__dirname, '..'));
const html = fs.readFileSync(path.join(root, 'app.bundle.html'), 'utf8');

test('soporte administrativo actualiza ambas bandejas sin duplicar consultas y ofrece reintento visible', async () => {
  const user={isPlatformAdmin:true},calls=[];
  const waiters=[];
  const deferred=key=>()=>{calls.push(key);return new Promise(resolve=>waiters.push(resolve));};
  const context=vm.createContext({window:{PanaderiaAuth:{user}},document:{hidden:false},navigator:{onLine:true},location:{hash:'#admin-support'},loadOverview:deferred('overview'),loadTickets:deferred('tickets'),loadTrash:deferred('trash'),loadLicenses:deferred('licenses'),loadPrefs:deferred('preferences')});
  const code=sourceBetween(html,' const adminSectionLoads=new WeakMap();'," window.addEventListener('panaderia:authenticated', event => {");
  vm.runInContext(code+'\nthis.loadSection=loadPlatformAdminData;',context);
  const first=context.loadSection('admin-support'),second=context.loadSection('admin-support');
  await Promise.resolve();await Promise.resolve();
  assert.deepEqual(calls,['tickets','trash']);
  waiters.splice(0).forEach(resolve=>resolve(true));assert.equal(await first,true);assert.equal(await second,true);
  const third=context.loadSection('admin-licencias');await Promise.resolve();await Promise.resolve();
  assert.deepEqual(calls,['tickets','trash','licenses']);waiters.splice(0).forEach(resolve=>resolve(true));assert.equal(await third,true);
  context.document.hidden=true;assert.equal(await context.loadSection('admin-support'),false);
  assert.match(html,/data-retry-support="tickets"/);
  assert.match(html,/data-retry-support="trash"/);
  assert.match(html,/Array\.isArray\(r\.tickets\)/);
  assert.match(html,/Array\.isArray\(r\.items\)/);
});

test('el administrador consulta actividad global sin seleccionar un negocio y conserva el estado de conexión', async () => {
  assert.match(html, /platformWithoutBusiness/);
  assert.doesNotMatch(html, /No aplica · administración/);
  assert.match(html, /cleanUrl\.searchParams\.delete\('signedout'\)/);
  const values={},nodes={},requests=[];
  const context=vm.createContext({$:id=>nodes[id]??(nodes[id]={}),setText:(id,value)=>{values[id]=String(value);},window:{PanaderiaAuth:{user:{isPlatformAdmin:true},api:async url=>{requests.push(url);return {systemActivity:{active_users:3,employees:2,movements:0,confirmed_at:'2026-12-04T13:00:00Z'}};}}},console,cloudUsers:[],state:{},cloudUpdatedAt:null,cloudReady:false});
  vm.runInContext(sourceBetween(html,'  let platformActivity=null','  let adminBackupBusy')+'\nthis.refresh=refreshPlatformActivity;',context);
  await context.refresh();
  assert.deepEqual(requests,['/api/admin/overview?view=activity']);
  assert.equal(values['#adminUserCount'],'3');
  assert.equal(values['#adminEmployeeCount'],'2');
  assert.equal(values['#adminMovementCount'],'0');
  assert.match(values['#adminLastSync'],/10:00/);
  context.window.PanaderiaAuth.api=async()=>{throw Error('Red no disponible');};
  await context.refresh();
  assert.equal(values['#adminLastSync'],'Sin conexión confirmada');
});


test('un enlace de acceso se retira de la URL y evita restaurar otra sesión antes del canje', async () => {
  const token='a'.repeat(43),url=new URL('https://qa.example.invalid/app.bundle.html?screen=login#acceso='+token);
  const replaced=[],requests=[];
  const context=vm.createContext({URL,URLSearchParams,
    window:{location:{href:url.href,hash:url.hash}},
    history:{replaceState:(state,title,value)=>replaced.push(value)},
    api:async path=>{requests.push(path);throw new Error('No debe consultar otra sesión durante el canje.');}
  });
  vm.runInContext(sourceBetween(html,"  let activationToken = '';",'  let selectedBusinessId =')+'\nthis.inMemoryToken=accessToken;',context);
  assert.equal(context.inMemoryToken,token);
  assert.deepEqual(replaced,['/app.bundle.html?screen=login']);
  vm.runInContext(sourceBetween(html,'  window.PanaderiaAuthReady = (async () => {','\n})();\n\n  </script>'),context);
  assert.equal(await context.window.PanaderiaAuthReady,null);
  assert.deepEqual(requests,[]);
});

test('el formulario de acceso valida ambas contraseñas y vuelve al login normal sin crear una sesión', async () => {
  const handlers={},messages=[],requests=[];
  let loginShown=0;
  const button={disabled:false};
  const element=()=>({value:'',focus(){this.focused=true;},addEventListener(type,handler){this[type]=handler;}});
  const nodes=Object.fromEntries(['accessBackToLogin','accessPassword','accessPasswordConfirm','authEmail','authPassword'].map(id=>[id,element()]));
  const form={addEventListener:(type,handler)=>{handlers[type]=handler;},querySelector:()=>button};
  nodes.accessPasswordForm=form;
  const securityNode=()=>{const attributes=new Map(),classes=new Set();return {hidden:false,inert:false,attributes,classes,setAttribute:(key,value)=>attributes.set(key,value),removeAttribute:key=>attributes.delete(key),classList:{add:key=>classes.add(key),remove:key=>classes.delete(key)}};};
  const rootNode=securityNode(),body=securityNode(),shell=securityNode(),gate=securityNode();
  rootNode.setAttribute('data-ms-authenticated','true');
  gate.classList.add('auth-gate-hidden');
  const context=vm.createContext({accessToken:'b'.repeat(43),gate,content:{innerHTML:''},
    document:{body,documentElement:rootNode,querySelector:selector=>selector==='.app-shell'?shell:null,getElementById:id=>nodes[id]},
    window:{PanaderiaAuth:{user:{id:'previous-session'}}},
    showMessage:(...values)=>messages.push(values),showLogin:()=>{loginShown++;},
    api:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)});return {ok:true,email:'new-user@example.invalid'};}
  });
  const guard=sourceBetween(html,'  function lockPrivateShell() {','  // END MS_AUTH_SHELL_GUARD');
  vm.runInContext(guard+'\n'+sourceBetween(html,'  function showAccessPassword() {','\n  function showRecovery() {')+'\nthis.show=showAccessPassword;',context);
  context.show();
  assert.equal(shell.hidden,true);
  assert.equal(shell.inert,true);
  assert.equal(shell.attributes.get('aria-hidden'),'true');
  assert.equal(rootNode.attributes.has('data-ms-authenticated'),false);
  assert.equal(rootNode.classes.has('auth-locked'),true);
  assert.equal(body.classes.has('auth-locked'),true);
  assert.equal(gate.classes.has('auth-gate-hidden'),false);
  nodes.accessPassword.value='valid-personal-password';nodes.accessPasswordConfirm.value='different-personal-password';
  await handlers.submit({preventDefault(){},currentTarget:form});
  assert.equal(requests.length,0);assert.match(messages.at(-1)[0],/no coinciden/);
  nodes.accessPassword.value='short';nodes.accessPasswordConfirm.value='short';
  await handlers.submit({preventDefault(){},currentTarget:form});
  assert.equal(requests.length,0);assert.match(messages.at(-1)[0],/12 y 200/);
  nodes.accessPassword.value='valid-personal-password';nodes.accessPasswordConfirm.value='valid-personal-password';
  await handlers.submit({preventDefault(){},currentTarget:form});
  assert.deepEqual(requests,[{path:'/api/auth/access-link',body:{token:'b'.repeat(43),password:'valid-personal-password'}}]);
  assert.equal(context.accessToken,'');assert.equal(context.window.PanaderiaAuth.user,null);
  assert.equal(loginShown,1);assert.equal(nodes.authEmail.value,'new-user@example.invalid');assert.equal(nodes.authPassword.focused,true);
  assert.equal(shell.hidden,true,'El formulario no debe revelar el panel privado después de guardar la contraseña.');
  assert.equal(shell.inert,true);
  assert.equal(rootNode.attributes.has('data-ms-authenticated'),false);
  assert.equal(messages.at(-1)[1],true,'La confirmación de contraseña guardada debe mostrarse como éxito.');
});

test('el diálogo de invitación solo copia por acción del usuario y elimina el enlace al cerrarse', async () => {
  const source=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
  const nodes={},events={},copies=[],alerts=[];
  const node=selector=>nodes[selector]||(nodes[selector]={textContent:'',value:'',addEventListener(type,handler){this[type]=handler;},focus(){},select(){}});
  const dialog={style:{},dataset:{},innerHTML:'',setAttribute(){},addEventListener:(type,handler)=>{events[type]=handler;},
    showModal(){this.open=true;},close(){events.close();},remove(){this.removed=true;}};
  let appended=0;
  const context=vm.createContext({URL,Date,$:selector=>node(selector),
    document:{createElement:()=>dialog,body:{appendChild:()=>{appended++;}}},
    window:{location:{origin:'https://qa.example.invalid'},alert:value=>alerts.push(value)},
    navigator:{clipboard:{writeText:async value=>copies.push(value)}},
    fetch:()=>{throw new Error('Mostrar una invitación no debe enviar mensajes.');}
  });
  vm.runInContext(sourceBetween(source,'  function showAccessLink(','  window.MattsystemAccessLinks =')+'\nthis.show=showAccessLink;',context);
  context.show({path:'https://untrusted.example/#acceso='+'c'.repeat(43)});
  assert.equal(appended,0);assert.equal(alerts.length,1,'El diálogo no debe aceptar enlaces de un origen distinto.');
  const linkPath='/app.bundle.html#acceso='+'c'.repeat(43);
  context.show({path:linkPath,kind:'invitation',expiresAt:'2030-01-02T00:00:00Z'},{name:'<b>Nombre literal</b>',email:'invite@example.invalid'});
  assert.equal(appended,1);assert.equal(dialog.open,true);assert.equal(dialog.dataset.msAccessDialog,'1');assert.deepEqual(copies,[]);
  assert.equal(nodes['#userAccessLinkValue'].value,'https://qa.example.invalid'+linkPath);
  assert.equal(nodes['[data-access-account]'].textContent,'<b>Nombre literal</b> · invite@example.invalid');
  await nodes['[data-access-copy]'].click();
  assert.deepEqual(copies,['https://qa.example.invalid'+linkPath]);
  nodes['[data-access-close]'].click();
  assert.equal(nodes['#userAccessLinkValue'].value,'');assert.equal(dialog.removed,true);
});

test('una invitación creada desde Plataforma se muestra aunque falle la actualización de la lista', async () => {
  const order=[],notices=[];
  const submit={disabled:false},link={path:'/app.bundle.html#acceso='+'d'.repeat(43),kind:'invitation',expiresAt:'2030-01-02T00:00:00Z'};
  const inputs={'#simpleForm':{querySelector:()=>submit},'#simpleBusiness':{value:'synthetic-business'},
    '#simpleEmail':{value:'owner@example.invalid'},'#simpleRole':{value:'admin'}};
  const context=vm.createContext({simpleModalMode:'user',name:'QA owner',$:selector=>inputs[selector],
    simpleModal:{hide:()=>order.push('hide')},notify:message=>notices.push(message),
    refreshCloudUsers:async()=>{order.push('refresh');throw new Error('Synthetic list failure');},
    window:{PanaderiaAuth:{api:async()=>{order.push('post');return {accessLink:link};}},
      MattsystemAccessLinks:{show:(value,account)=>{assert.equal(value,link);assert.equal(account.email,'owner@example.invalid');order.push('show');}}}
  });
  const branch=sourceBetween(html,"    } else if (simpleModalMode === 'user') {","    saveState(); simpleModal.hide(); renderSettings(); notify('Información agregada correctamente.');");
  vm.runInContext('this.submit = async function(){ if(false){\n'+branch+'\n};',context);
  await context.submit();
  assert.deepEqual(order,['post','hide','show','refresh']);
  assert.equal(submit.disabled,false);assert.match(notices[0],/invitación fue creada/);
});

function sourceBetween(source, start, end) {
  const first = source.indexOf(start);
  const last = source.indexOf(end, first);
  assert.ok(first >= 0 && last > first, 'No se encontró el código de producción que se prueba.');
  return source.slice(first, last);
}

test('la descarga de respaldo conserva bigint, microsegundos y Unicode siguiendo nextOffset', async () => {
  const raw = '{"name":"Sucursal 🧁 Ñandutí","id":9007199254740993,"at":"2026-12-03 18:01:02.123456+00"}';
  const characters = [...raw], cut = 29;
  const chunks = [characters.slice(0,cut).join(''), characters.slice(cut).join('')];
  assert.notEqual(chunks[0].length, cut, 'El fixture debe detectar el uso incorrecto de string.length.');
  const checksum = crypto.createHash('sha256').update(raw).digest('hex');
  const offsets = [], headers = [], progress = [];
  const context = vm.createContext({
    Blob,
    window: { crypto: crypto.webcrypto, PanaderiaAuth: { api: async (endpoint, options) => {
      const url = new URL(endpoint, 'https://qa.example.invalid'), offset = Number(url.searchParams.get('offset'));
      offsets.push(offset); headers.push(options.headers);
      assert.equal(url.pathname, '/api/business/backups'); assert.equal(url.searchParams.get('download'), 'synthetic-backup');
      assert(offset === 0 || offset === cut, 'Debe usar el offset del servidor, no la longitud UTF-16.');
      const index = offset === 0 ? 0 : 1;
      return {backupId:'synthetic-backup',checksum,payloadBytes:Buffer.byteLength(raw),chunk:chunks[index],offset,nextOffset:index === 0 ? cut : characters.length,totalCharacters:characters.length,complete:index === 1};
    } } }
  });
  vm.runInContext(sourceBetween(html, '  async function getAdminBackupDownload(', '\n  async function downloadAdminBackup(') + '\nthis.download = getAdminBackupDownload;', context);
  const blob = await context.download('synthetic-business', 'synthetic-backup', value => progress.push(value));
  assert.equal(await blob.text(), raw, 'No debe parsear ni volver a serializar el JSON del respaldo.');
  assert.deepEqual(offsets, [0, cut]);
  assert(headers.every(value => value['x-business-id'] === 'synthetic-business'));
  assert.equal(progress.at(-1), 100);
});

test('la descarga rechaza datos incompletos, checksum incorrecto y un offset que no avanza', async () => {
  const raw = '{"id":9007199254740993}';
  const checksum = crypto.createHash('sha256').update(raw).digest('hex');
  const base = {backupId:'synthetic-backup',checksum,payloadBytes:Buffer.byteLength(raw),chunk:raw,offset:0,nextOffset:raw.length,totalCharacters:raw.length,complete:true};
  for (const [change, pattern] of [
    [{payloadBytes:base.payloadBytes + 1}, /incompleta/],
    [{checksum:'0'.repeat(64)}, /integridad/],
    [{nextOffset:0,complete:false}, /fragmento inválido/]
  ]) {
    let calls = 0;
    const context = vm.createContext({Blob,window:{crypto:crypto.webcrypto,PanaderiaAuth:{api:async()=>{calls++;return {...base,...change};}}}});
    vm.runInContext(sourceBetween(html, '  async function getAdminBackupDownload(', '\n  async function downloadAdminBackup(') + '\nthis.download = getAdminBackupDownload;', context);
    await assert.rejects(context.download('synthetic-business','synthetic-backup'), pattern);
    assert.equal(calls,1,'No debe reintentar una descarga inválida automáticamente.');
  }
});

test('el historial distingue alcance operativo, legado e incompatible y muestra el resultado de restauración', () => {
  const context = vm.createContext({escapeHTML:value=>String(value)});
  vm.runInContext(sourceBetween(html, '  function adminBackupScope(', '\n  async function getAdminBackupDownload(') + '\n' +
    sourceBetween(html, '  function adminBackupRestoreSummary(', '\n  async function loadAdminBackups(') +
    '\nthis.render = renderAdminBackupHistory; this.describe = adminBackupScope; this.summary = adminBackupRestoreSummary;',context);
  const output = context.render([
    {id:'operational-id',scope:'operational',version:2,schema_compatibility:'compatible'},
    {id:'legacy-id',scope:'legacy',version:1,schema_compatibility:'legacy'},
    {id:'conversion-id',scope:'operational',version:2,schema_compatibility:'requires_conversion'},
    {id:'unconfirmed-id',scope:'operational',version:2},
    {id:'future-id',scope:'unsupported',version:null}
  ], 'synthetic-business', 'Negocio de prueba');
  assert.match(output,/Operativo completo · 23 tablas/);
  assert.match(output,/Antiguo · Panel general parcial/);
  assert.match(output,/data-restore-backup="future-id"[^>]* disabled/);
  assert.match(output,/data-restore-backup="conversion-id"[^>]* disabled/);
  assert.match(output,/data-restore-backup="unconfirmed-id"[^>]* disabled/);
  assert.match(output,/Requiere conversión de esquema/);
  assert.match(output,/Compatibilidad no confirmada/);
  assert.match(output,/data-download-backup="conversion-id"/);
  assert.doesNotMatch(output,/data-restore-backup="(?:operational-id|legacy-id)"[^>]* disabled/);
  assert.equal(context.describe({scope:'operational',version:2,schema_compatibility:'compatible'}).compatible,true);
  assert.equal(context.describe({scope:'operational',version:2,schema_compatibility:'requires_conversion'}).compatible,false);
  assert.equal(context.describe({scope:'operational',version:2}).compatible,false);
  assert.equal(context.describe({scope:'legacy',version:1,schema_compatibility:'legacy'}).compatible,true);
  assert.match(output,/data-download-backup="future-id"/,'El archivo incompatible debe poder descargarse para revisión.');
  assert.doesNotMatch(output,/data-verify-backup/,'Un usuario no administrador no recibe el control de ensayo.');
  const adminOutput=context.render([{id:'operational-id',scope:'operational',version:2,schema_compatibility:'compatible'}],'synthetic-business','Negocio de prueba',true);
  assert.match(adminOutput,/data-verify-backup="operational-id"/);
  assert.equal(context.describe({scope:'operational',version:3}).compatible,false);
  const summary = context.summary({scope:'legacy',message:'Se recuperó solo el panel general.',safetyBackupId:'previous-snapshot',rowsRestored:{app_state:1},missingHistoricalAuthors:2});
  assert.match(summary,/solo el panel general/);
  assert.match(summary,/1 en 1 tablas/);
  assert.match(summary,/previous-snapshot/);
  assert.match(summary,/2 referencias históricas/);
});

test('crear respaldo usa el contrato sin data y descarga la copia guardada', async () => {
  const requests = [], downloads = [], notices = [], busy = [];
  let refreshes = 0;
  const button = {innerHTML:'Crear copia'}, select = {value:'synthetic-business',selectedOptions:[{textContent:'Negocio de prueba'}]};
  const context = vm.createContext({
    adminBackupBusy:false,
    $:selector=>selector === '#adminBackupButton' ? button : selector === '#adminBackupBusiness' ? select : null,
    notify:message=>notices.push(message),
    setAdminBackupBusy:value=>busy.push(value),
    loadAdminBackups:async()=>{refreshes++;},
    downloadAdminBackup:async(...values)=>downloads.push(values.slice(0,3)),
    window:{PanaderiaAuth:{api:async(endpoint,options)=>{
      requests.push({endpoint,body:JSON.parse(options.body),business:options.headers['x-business-id']});
      return {ok:true,backup:{id:'synthetic-backup',scope:'operational',version:2},download:{backupId:'synthetic-backup',chunked:true}};
    }}}
  });
  vm.runInContext(sourceBetween(html,'  async function exportAdminBackup() {','\n  function renderSettings()')+'\nthis.create = exportAdminBackup;',context);
  await context.create();
  assert.deepEqual(requests,[{endpoint:'/api/business/backups',body:{action:'create'},business:'synthetic-business'}]);
  assert.deepEqual(downloads,[['synthetic-backup','synthetic-business','Negocio de prueba']]);
  assert.equal(refreshes,1); assert.deepEqual(busy,[true,false]);
  assert.equal(button.innerHTML,'Crear copia'); assert.match(notices[0],/23 tablas operativas/);
});

test('restaurar pausa autosave, conserva el negocio de la copia y muestra la copia previa antes de recargar', async () => {
  const requests=[], confirmations=[], alerts=[];
  let reloaded=false;
  const button={dataset:{restoreBackup:'synthetic-backup',backupBusiness:'snapshot-business',backupBusinessName:'Negocio de la copia',backupScope:'operational',backupVersion:'2',backupSchemaCompatibility:'compatible'}};
  const context=vm.createContext({
    adminBackupBusy:false,cloudConflict:false,
    setAdminBackupBusy(value){context.adminBackupBusy=value;},
    notify(message){throw new Error('Unexpected notice: '+message);},
    window:{
      confirm:message=>{confirmations.push(message);return true;},
      alert:message=>alerts.push(message),
      location:{reload(){assert.equal(alerts.length,1);reloaded=true;}},
      PanaderiaAuth:{api:async(endpoint,options)=>{
        assert.equal(context.cloudConflict,true,'Los datos locales antiguos no deben guardarse durante la restauración.');
        requests.push({endpoint,body:JSON.parse(options.body),business:options.headers['x-business-id']});
        return {ok:true,restored:true,scope:'operational',message:'Datos operativos recuperados.',safetyBackupId:'previous-snapshot',rowsRestored:{app_sales:2,app_state:1},missingHistoricalAuthors:1};
      }}
    }
  });
  vm.runInContext(sourceBetween(html,'  function adminBackupScope(','\n  function setAdminBackupBusy(')+'\n'+
    sourceBetween(html,'  function adminBackupRestoreSummary(','\n  async function loadAdminBackups(')+'\n'+
    sourceBetween(html,'  async function handleAdminBackupAction(event) {',"\n  document.addEventListener('click', handleAdminBackupAction);")+'\nthis.restore = handleAdminBackupAction;',context);
  await context.restore({target:{closest:selector=>selector === '[data-restore-backup]' ? button : null}});
  assert.deepEqual(requests,[{endpoint:'/api/business/backups',body:{action:'restore',backupId:'synthetic-backup'},business:'snapshot-business'}]);
  assert.match(confirmations[0],/Negocio de la copia/); assert.match(confirmations[0],/licencias vigentes se conservarán/);
  assert.match(alerts[0],/previous-snapshot/); assert.match(alerts[0],/3 en 2 tablas/); assert.equal(reloaded,true);
  assert.equal(context.cloudConflict,true); assert.equal(context.adminBackupBusy,false);
});

test('cuentas por cobrar envía la sucursal en una URL válida y conserva el contrato ERP', async () => {
  const source = fs.readFileSync(path.join(root, 'erp-modules.js'), 'utf8');
  const requests = [];
  const branchId = '00000000-0000-4000-8000-000000000012';
  const context = vm.createContext({
    activeBranchId: branchId,
    window: { PanaderiaAuth: { api: async (endpoint, options) => { requests.push({ endpoint, options }); return {}; } } }
  });
  vm.runInContext(sourceBetween(source, '  async function api(module,method,body,query=', '\n  function ensureUi') + '\nthis.callApi = api;', context);
  await context.callApi('receivables');
  await context.callApi('receivables', 'PATCH', { action: 'reverse_payment', paymentId: 'synthetic-payment' });
  await context.callApi('inventory');
  await context.callApi('branches', 'PATCH', { action: 'assign_user', branchId: 'explicit-branch' });
  for (const request of requests.slice(0, 2)) {
    const url = new URL(request.endpoint, 'https://qa.example.invalid');
    assert.equal(url.pathname, '/api/business/receivables', 'La sucursal debe ser un parámetro; no parte del nombre de ruta.');
    assert.equal(url.searchParams.get('branchId'), branchId);
  }
  assert.equal(JSON.parse(requests[1].options.body).branchId, branchId);
  const inventoryUrl = new URL(requests[2].endpoint, 'https://qa.example.invalid');
  assert.equal(inventoryUrl.searchParams.get('module'), 'inventory');
  assert.equal(inventoryUrl.searchParams.get('branchId'), branchId);
  assert.equal(JSON.parse(requests[3].options.body).branchId, 'explicit-branch');
  context.activeBranchId = '';
  await context.callApi('receivables');
  assert.equal(requests.at(-1).endpoint, '/api/business/receivables');
  await context.callApi('sales','GET',undefined,'productOptions=1');
  const optionsUrl=new URL(requests.at(-1).endpoint,'https://qa.example.invalid');
  assert.equal(optionsUrl.searchParams.get('module'),'sales');assert.equal(optionsUrl.searchParams.get('productOptions'),'1');
  context.activeBranchId=branchId;await context.callApi('sales','GET',undefined,'productOptions=1');
  assert.equal(new URL(requests.at(-1).endpoint,'https://qa.example.invalid').searchParams.get('branchId'),branchId);
});

test('el formulario de cobros interpreta el ejemplo 200.000 como doscientos mil guaraníes', async () => {
  const source = fs.readFileSync(path.join(root, 'erp-modules.js'), 'utf8');
  const requests = [], alerts = [];
  const button = { disabled: false };
  const values = { amount: '200.000', paymentMethod: 'Efectivo', idempotencyKey: 'synthetic-payment-key' };
  const form = {
    dataset: { erpForm: 'receivables-payment', debtId: 'synthetic-debt' },
    querySelector: () => button,
    reset() {}
  };
  const context = vm.createContext({
    cache: {}, currentModule: 'receivables', clientV1: () => true,
    FormData: class { get(name) { return values[name]; } },
    api: async (module, method, payload) => { assert.equal(form.dataset.submitting, 'true'); requests.push(JSON.parse(JSON.stringify({ module, method, payload }))); },
    loadModule: async () => {},
    window: { alert: message => alerts.push(message) }
  });
  vm.runInContext(sourceBetween(source, '  function parseGsAmount(value){', '\n  function table(') + '\n' +
    sourceBetween(source, '  async function submitForm(event){', "\n  document.addEventListener('change'") + '\nthis.submit = submitForm;', context);
  await context.submit({ target: { closest: () => form }, preventDefault() {} });
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0], { module: 'receivables', method: 'POST', payload: {
    action: 'payment', debtId: 'synthetic-debt', amount: 200000, paymentMethod: 'Efectivo', idempotencyKey: 'synthetic-payment-key'
  } });
  assert.equal(button.disabled, false);
  assert.equal(form.dataset.submitting, undefined);
  assert.deepEqual(alerts, ['Operación registrada correctamente.']);
});

test('el wrapper publicado conserva los conflictos y protege los cambios locales', async () => {
  const apiSource = sourceBetween(html, '  async function api(path, options = {}) {', '\n  function showMessage');
  const conflictSource = sourceBetween(html, "  window.addEventListener('mattsystem:data-conflict'", '\n  const cloudPayload');
  const listeners = new Map();
  const storage = new Map();
  const notices = [];
  const localData = { movements: [{ id: 'local-pending', amount: 15000 }] };
  const serverUpdatedAt = '2026-12-03T18:00:00.000Z';
  const context = vm.createContext({
    selectedBusinessId: '', healthRequestSample: 0, loginAttemptVersion: 0,
    cloudConflict: false, state: localData, STORAGE_KEY: 'regression-data',
    performance: { now: () => 0 }, AbortController, setTimeout, clearTimeout,
    console, reportHealthEvent() {}, notify: message => notices.push(message),
    localStorage: { setItem: (key, value) => storage.set(key, value) },
    fetch: async () => ({
      ok: false, status: 409,
      json: async () => ({ error: 'Otro usuario guardó primero.', code: 'DATA_VERSION_CONFLICT', serverUpdatedAt })
    }),
    window: {
      PanaderiaAuth: { user: { id: 'test-user' } },
      addEventListener: (type, listener) => listeners.set(type, listener),
      dispatchEvent: event => listeners.get(event.type)?.(event)
    },
    CustomEvent: class {
      constructor(type, options) { this.type = type; this.detail = options?.detail; }
    }
  });
  vm.runInContext(apiSource + '\n' + conflictSource + '\nthis.testApi = api;', context);
  await assert.rejects(context.testApi('/api/data', { method: 'PUT', body: '{}' }), error => {
    assert.equal(error.status, 409);
    assert.equal(error.code, 'DATA_VERSION_CONFLICT');
    assert.equal(error.serverUpdatedAt, serverUpdatedAt);
    return true;
  });
  assert.equal(context.cloudConflict, true, 'La sincronización debe pausarse ante el conflicto.');
  const backup = JSON.parse(storage.get('regression-data_conflict_backup'));
  assert.deepEqual(backup.data, localData);
  assert.equal(backup.serverUpdatedAt, serverUpdatedAt);
  assert.equal(notices.length, 1);
});

// DOM mínimo: ejecuta admin-nav.js sin dependencias ni acceso al navegador o a la red.
class Element {
  constructor(tagName) {
    this.tagName = tagName;
    this.dataset = {};
    this.children = [];
    this.parentElement = null;
    this.hidden = false;
    this.attributes = new Map();
    this.listeners = new Map();
  }
  appendChild(child) {
    if (child.parentElement) {
      child.parentElement.children = child.parentElement.children.filter(item => item !== child);
    }
    child.parentElement = this;
    this.children.push(child);
    return child;
  }
  append(...children) { children.forEach(child => this.appendChild(child)); }
  replaceChildren(...children) {
    this.children.forEach(child => { child.parentElement = null; });
    this.children = [];
    this.append(...children);
  }
  querySelectorAll(selector) {
    assert.equal(selector, ':scope > a[data-page-link]');
    return this.children.filter(child => child.tagName === 'a' && child.dataset.pageLink);
  }
  setAttribute(key, value) { this.attributes.set(key, value); }
  addEventListener(type, listener) { this.listeners.set(type, listener); }
}

test('el menú mantiene Pipeline comercial y los enlaces aún no agrupados', async () => {
  const nav = new Element('nav');
  const dashboard = new Element('a'); dashboard.dataset.pageLink = 'dashboard';
  const pipeline = new Element('a'); pipeline.dataset.pageLink = 'admin-commercial';
  const future = new Element('a'); future.dataset.pageLink = 'future-module'; future.hidden = true;
  const onFutureClick = () => {};
  future.addEventListener('click', onFutureClick);
  const news = new Element('a'); news.dataset.pageLink = 'novedades';
  const published = new Element('a'); published.dataset.pageLink = 'admin-version-published';
  nav.append(dashboard, pipeline, news, published, future);
  const context = vm.createContext({
    document: {
      querySelector: selector => selector === '.nav-menu' ? nav : null,
      getElementById: () => null,
      createElement: tag => new Element(tag),
      head: new Element('head'), body: new Element('body')
    },
    window: {
      PanaderiaAuthReady: Promise.resolve(),
      PanaderiaAuth: { user: { isPlatformAdmin: true } },
      addEventListener() {}
    },
    MutationObserver: class { observe() {} }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'admin-nav.js'), 'utf8'), context);
  await new Promise(resolve => setImmediate(resolve));
  const commercial = nav.children.find(child => child.dataset.adminNavGroup === 'Comercial');
  assert.ok(commercial, 'Debe existir el grupo Comercial.');
  assert.equal(pipeline.parentElement?.parentElement, commercial, 'Pipeline comercial debe seguir en el menú.');
  assert.equal(pipeline.parentElement.hidden,false,'Comercial permanece desplegado.');
  assert.equal(commercial.children.some(child=>child.tagName==='button'),false);
  assert.deepEqual(nav.children.filter(child=>child.className==='admin-nav-section-heading').map(child=>child.textContent),['Comercial','Soporte y comunicación']);
  assert.equal(nav.children.filter(child=>child.className==='admin-nav-section-heading').every(child=>!child.hidden),true);
  const preferences = nav.children.find(child => child.dataset.adminNavGroup === 'Preferencias y ayuda');
  assert.ok(preferences);
  const cloud = nav.children.find(child => child.dataset.adminNavGroup === 'Nube');
  assert.ok(cloud, 'Nube tiene acceso directo.');
  assert.equal(published.parentElement, cloud);
  assert.deepEqual([...cloud.children], [published]);
  assert.equal(news.parentElement.parentElement, preferences, 'El enlace original se conserva para la navegación de negocios.');
  assert.match(cloud.className, /admin-nav-group--direct/);
  assert.equal(future.parentElement, nav, 'Un enlace nuevo no debe desaparecer al agrupar.');
  assert.equal(future.hidden, true, 'Debe conservarse la visibilidad original.');
  assert.equal(future.listeners.get('click'), onFutureClick, 'Debe conservarse el enlace original y sus listeners.');
});

test('el catálogo conserva los límites de dispositivos y permite editarlos sin afectar otros planes', async () => {
  const selector = { value: 'basic' };
  const submitButton = {};
  const requests = [];
  const notices = [];
  let inputs = [];
  let rendered = '';
  const matches = (input, query) => {
    const attribute = query.match(/\[([^\]=]+)(?:="([^"]*)")?\]/);
    return !!attribute && Object.hasOwn(input.attributes, attribute[1]) &&
      (attribute[2] === undefined || input.attributes[attribute[1]] === attribute[2]) &&
      (!query.includes(':checked') || input.checked);
  };
  const editor = {
    get innerHTML() { return rendered; },
    set innerHTML(value) {
      rendered = value;
      inputs = [...value.matchAll(/<input\b([^>]*)>/g)].map(match => {
        const attributes = Object.fromEntries([...match[1].matchAll(/([\w-]+)="([^"]*)"/g)].map(item => [item[1], item[2]]));
        return { attributes, value: attributes.value || '', checked: /\bchecked\b/.test(match[1]), dataset: { commercialModule: attributes['data-commercial-module'] } };
      });
    },
    querySelector: query => inputs.find(input => matches(input, query)) || null,
    querySelectorAll: query => inputs.filter(input => matches(input, query))
  };
  const query = selectorText => {
    if (selectorText === '#commercialPlanSelector') return selector;
    if (selectorText === '#commercialPlanEditor') return editor;
    if (selectorText === '#simpleForm') return { querySelector: () => submitButton };
    return editor.querySelector(selectorText);
  };
  const modules = [{ module_key: 'dashboard', title: 'Panel', implemented: true, monthly_price: 0, setup_price: 0 }];
  const context = vm.createContext({
    result: { plans: ['basic', 'professional', 'enterprise'].map((plan_key, index) => ({
      plan_key, device_limit: [2, 8, null][index], user_limit: 5,
      setup_amount: 100, configuration_amount: 0, monthly_amount: 200,
      annual_discount_percent: 15, permanent_price: 0, full_sale_price: 0,
      modules: ['dashboard'], module_prices: {}
    })) },
    commercialPlansCache: [], commercialModuleCatalog: modules, activeCommercialPlanKey: 'basic',
    simpleModalMode: 'module-pricing', simpleModal: { hide() {} },
    escapeHTML: value => String(value), $: query,
    document: { querySelectorAll: selectorText => editor.querySelectorAll(selectorText) },
    notify: message => notices.push(message),
    window: {
      commercialModuleCatalog: modules,
      PanaderiaAuth: { api: async (url, options) => { requests.push({ url, ...JSON.parse(options.body) }); return { ok: true }; } }
    }
  });
  const loadSource = sourceBetween(html, '        const defaults={basic:', '        const plansByKey=');
  const editorSource = sourceBetween(html, '      const captureCommercialPlan=()=>{', "      Promise.all([window.PanaderiaAuth.api('/api/admin/license-plan-settings')])");
  const saveSource = sourceBetween(html, "    if (simpleModalMode === 'module-pricing') {", "    if (simpleModalMode === 'employee') {");
  vm.runInContext(loadSource + '\n' + editorSource + '\nthis.capturePlan=captureCommercialPlan;this.renderPlan=renderCommercialPlan;\nthis.savePlan=async()=>{' + saveSource + '};', context);
  context.window.commercialPlansCache = context.commercialPlansCache;
  context.renderPlan();
  await context.savePlan();
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].plans.map(plan => plan.deviceLimit), [2, 8, null], 'Guardar precios debe conservar todos los límites existentes.');
  assert.ok(editor.querySelector('[data-commercial-field="devices"]'), 'El límite debe poder editarse explícitamente.');

  editor.querySelector('[data-commercial-field="devices"]').value = '4';
  context.capturePlan();
  selector.value = 'professional';
  context.renderPlan();
  assert.equal(editor.querySelector('[data-commercial-field="devices"]').value, '8');
  editor.querySelector('[data-commercial-field="devices"]').value = '';
  await context.savePlan();
  assert.deepEqual(requests[1].plans.map(plan => plan.deviceLimit), [4, null, null], 'Cambiar de plan debe conservar las ediciones y respetar ilimitado.');

  editor.querySelector('[data-commercial-field="devices"]').value = '101';
  await context.savePlan();
  assert.equal(requests.length, 2, 'Un límite fuera de rango no debe enviarse al servidor.');
  assert.match(notices.at(-1), /dispositivos/);
});


test('version center verifies the production alias independently of ready builds and preserves safe failure states', async () => {
  const source=fs.readFileSync(path.join(root,'api/[...path].js'),'utf8');
  const start=source.indexOf('async function getVersionDeployments()');
  const end=source.indexOf('function parseMoney(value)',start);
  assert(start>=0&&end>start);
  const prod=(id,state='READY')=>({uid:id,target:'production',state,createdAt:1796438164658,name:'mattsystem',projectId:'prj_test',meta:{githubCommitSha:'a'.repeat(40),githubCommitRef:'release'}});
  const calls=[];
  const get=async (alias,deployments,env={})=>new Function('process','fetch','qaPreview',source.slice(start,end)+'\nreturn getVersionDeployments();')({env:{VERCEL_API_TOKEN:'synthetic',VERCEL_PROJECT_ID:'prj_test',VERCEL_TEAM_ID:'team_test',VERCEL_ENV:'preview',VERCEL_DEPLOYMENT_ID:'dpl_preview',...env}},async url=>{
    const u=new URL(url);calls.push(u);
    if(u.pathname.includes('/v13/'))return {ok:!!alias,json:async()=>alias};
    return {ok:!!deployments,json:async()=>({deployments})};
  },require('../lib/qa-preview-guard'));
  const data=await get(prod('dpl_active'),[prod('dpl_new'),prod('dpl_failed','ERROR'),{...prod('dpl_preview'),target:null}]);
  assert.equal(data.active.id,'dpl_active');
  assert.equal(data.activeVerified,true);
  assert.equal(data.running.environment,'preview');
  assert.deepEqual(data.history.map(d=>d.id),['dpl_active','dpl_new','dpl_failed']);
  assert.equal(calls[0].hostname,'api.vercel.com');
  assert.equal(calls[1].searchParams.get('target'),'production');
  assert.equal(calls[1].searchParams.get('teamId'),'team_test');
  const failed=await get(null,[prod('dpl_new')]);
  assert.equal(failed.activeVerified,false);
  assert.equal(failed.active,null);
  assert.equal(failed.historyAvailable,true);
  const wrong=await get({...prod('dpl_wrong'),projectId:'other',name:'other'},[]);
  assert.equal(wrong.active,null);
  const missing=await get(null,null,{VERCEL_API_TOKEN:''});
  assert.equal(missing.configured,false);
  const before=calls.length;const isolated=await get(prod('dpl_active'),[],{VERCEL_GIT_COMMIT_REF:require('../lib/qa-preview-guard').QA_BRANCH});
  assert.equal(isolated.configured,false);assert.equal(calls.length,before);
  assert.match(source,/path === '\/api\/admin\/version-deployments'\) \{\s*const admin=await authenticated\(req,res,true\)/);
  assert.match(html,/id="versionActiveDeployment"/);
  assert.match(html,/id="versionDeploymentHistory"/);
  assert.match(html,/Lista, no confirmada activa/);
  assert.match(html,/Publicar un paquete no cambia el dominio/);
});


test('Versión publicada is a separate admin-only page with collapsed advanced controls and explicit publishing', async () => {
  const page = html.match(/<section class="page-view" id="page-admin-version-published"[\s\S]*?<\/article>\s*<\/section>/)?.[0];
  assert.ok(page);
  assert.equal((html.match(/id="adminVersionCenter"/g)||[]).length,1);
  assert.match(page,/id="adminVersionCenter"/);
  assert.match(page,/id="versionActiveDeployment"/);
  assert.match(page,/id="versionLatestCommercial"/);
  for(const id of ['releaseExtraOptions','versionCommercialDetails','versionTechnicalDetails']){
    const opening=page.match(new RegExp('<details id="'+id+'"[^>]*>'))?.[0];
    assert.ok(opening,id);
    assert.doesNotMatch(opening,/\bopen(?:\s|=|>)/);
  }
  assert.match(html,/body:not\(\.platform-admin\) #page-admin-version-published,/);
  assert.match(html,/if \(page === 'admin-version-published' && currentUser\?\.isPlatformAdmin !== true\) return;/);
  assert.match(html,/if \(page === 'admin-version-published'\) void loadAdminVersionCenter\(\);/);
  assert.match(html,/link.hidden = platformAdmin[^;\n]*'admin-version-published'/);
  const start=html.indexOf('  function syncReleaseSaveLabel(){');
  const end=html.indexOf("  $('#versionSelectAllMonthly')?.addEventListener",start);
  assert(start>=0&&end>start);
  const listeners={},requests=[],notices=[];
  const button={textContent:'Guardar borrador',disabled:false};
  const nodes={
    '#releaseSaveButton':button,'#releasePublishNow':{checked:false},
    '#releaseCreateForm':{},'#releaseArtifactFile':{files:[]},
    '#releaseNewVersion':{value:'2.1.0'},'#releaseNewTitle':{value:'Prueba'},
    '#releaseNewSummary':{value:'Resumen'},'#releaseNewDetails':{value:''}
  };
  nodes['#releasePublishNow'].addEventListener=(name,fn)=>listeners.change=fn;
  nodes['#releaseCreateForm'].addEventListener=(name,fn)=>listeners.submit=fn;
  let accepted=false;
  const user={isPlatformAdmin:true};
  const ctx=vm.createContext({$:id=>nodes[id],window:{PanaderiaAuth:{user,api:async(url,opts)=>{
    requests.push({url,body:JSON.parse(opts.body)});
    return {release:{status:requests.at(-1).body.publish?'published':'draft',delivery_ready:true}};
  }}},confirm:()=>accepted,notify:value=>notices.push(value),loadAdminVersionCenter:async()=>{}});
  vm.runInContext(html.slice(start,end),ctx);
  const event={preventDefault(){},currentTarget:{querySelector:()=>button,reset(){nodes['#releasePublishNow'].checked=false;}}};
  nodes['#releasePublishNow'].checked=true;listeners.change();
  assert.equal(button.textContent,'Publicar versión');
  await listeners.submit(event);
  assert.equal(requests.length,0,'Cancelación no debe enviar cambios');
  accepted=true;
  await listeners.submit(event);
  assert.equal(requests.length,1);
  assert.equal(requests[0].body.publish,true);
  assert.equal(requests[0].body.captureCurrentBuild,true);
  assert.equal(button.textContent,'Guardar borrador');
  assert.equal(button.disabled,false);
  user.isPlatformAdmin=false;
  await listeners.submit(event);
  assert.equal(requests.length,1,'Un usuario de negocio no puede publicar');
});


test('readiness helpers suggest versions, honor enabled modules, validate branding and reject cross-tenant backup rows',()=>{
  const block=sourceBetween(html,'  // BEGIN READINESS_SUITE','  // END READINESS_SUITE');
  const ctx=vm.createContext({});
  vm.runInContext(block+'\nthis.helpers={readinessBrand,readinessNextVersion,readinessOwnerSteps,readinessBackupPlan,readinessRecommendations,readinessBackupTables};',ctx);
  const f=ctx.helpers;
  assert.equal(f.readinessNextVersion([{version:'2.9.9'},{version:'2.10.2'},{version:'2.10.4-rc.1'}],'2.0.1'),'2.10.5');
  assert.equal(f.readinessBrand({brandName:'Comercio',brandColor:'url(javascript:bad)',logo:'javascript:bad'}).color,'#176b65');
  assert.equal(f.readinessBrand({logo:'javascript:bad'}).logo,'');
  const steps=f.readinessOwnerSteps({business:{name:'Comercio',phone:'123'},products:[{}]},['products']);
  assert.equal(steps.length,3);assert.equal(steps.filter(x=>x.done).length,2);
  const tables=Object.fromEntries(Array.from(f.readinessBackupTables,k=>[k,[]]));
  tables.app_branches=[{business_id:'qa',is_main:true,active:true}];
  const payload={format:'mattsystem-business-operational',scope:'operational',version:2,businessId:'qa',schemaFingerprint:'a'.repeat(64),tables};
  assert.equal(f.readinessBackupPlan(payload,'qa').tables,23);
  assert.throws(()=>f.readinessBackupPlan(payload,'another'));
  tables.app_sales.push({business_id:'another'});
  assert.throws(()=>f.readinessBackupPlan(payload,'qa'),/otro negocio/);
  assert.equal(f.readinessBackupPlan({movements:[]},'qa').scope,'legacy');
  assert.throws(()=>f.readinessBackupPlan({format:'unknown'},'qa'));
  const now=Date.parse('2026-12-05T00:00:00Z');
  const advice=f.readinessRecommendations([{active:true,license_status:'active',license_expires_at:'2026-12-08',last_seen_at:'2026-10-01'},{active:true}],{metrics:{checks:{application:{errors24h:2},backups:{businessesMissingBackup:1}}}},now);
  assert.equal(advice.complete,true);assert.equal(advice.alerts.length,5);
  assert.equal(f.readinessRecommendations(null,null,now).complete,false);
  assert.match(html,/id="readinessRunChecks"/);
  assert.match(html,/id="readinessRecoveryOpen"/);
  assert.match(html,/id="readinessOnboarding"/);
  assert.match(html,/data-verify-backup/);
  const demo=fs.readFileSync(path.join(root,'demo.html'),'utf8');
  assert.match(demo,/connect-src 'none'/);
  assert.doesNotMatch(demo,/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|PanaderiaAuth)\b/);
  assert.match(demo,/Datos ficticios/);
});


test('Matt AI separates the administrator account chat from the advanced control center',()=>{
  const source=sourceBetween(html,'  // BEGIN MATT_AI_ADMIN_ROUTING','  // END MATT_AI_ADMIN_ROUTING');
  const calls=[],listeners={},user={isPlatformAdmin:true};
  const dialog={open:true,close(){this.open=false;}},account={hidden:false},toggle={setAttribute(k,v){this[k]=v;}};
  const nodes={'page-admin-matt-ai':{},maiGlobal:{},maiFreeToggle:{},mattAiDialog:dialog,accountMenuPanel:account,accountMenuToggle:toggle};
  const location={pathname:'/app.bundle.html',search:'',hash:'',replace:path=>calls.push(path)};
  const ctx=vm.createContext({location,document:{getElementById:id=>nodes[id],addEventListener:(name,fn,capture)=>{assert.equal(capture,true);listeners[name]=fn;}},window:{PanaderiaAuth:{user},MattsystemAdminAiChat:{open:()=>{calls.push('chat');return true;},close:()=>{}},alert:()=>calls.push('alert')},pageNavigate:page=>calls.push(page)});
  vm.runInContext(source,ctx);
  function click(id){let blocked=false;listeners.click({target:{closest:()=>({id})},preventDefault(){blocked=true;},stopImmediatePropagation(){}});return blocked;}
  for(const id of ['mattAiButton','mattAiAdminOpen','adminMattAiNav'])assert.equal(click(id),true);
  assert.deepEqual(calls,['chat','admin-matt-ai','admin-matt-ai']);
  assert.equal(dialog.open,false);assert.equal(account.hidden,true);
  user.isPlatformAdmin=false;user.is_platform_admin=true;assert.equal(click('mattAiButton'),true);
  user.is_platform_admin=false;user.role='admin';const clientBefore=calls.length;assert.equal(click('mattAiButton'),true);assert.equal(calls.length,clientBefore);
  const before=calls.length;assert.equal(click('mattAiAdminOpen'),true);assert.equal(calls.length,before);
  user.isPlatformAdmin=true;delete nodes.maiGlobal;click('adminMattAiNav');assert.equal(calls.at(-1),'/app.bundle.html?mattai=66#admin-matt-ai');
  location.search='?mattai=66';location.hash='#admin-matt-ai';click('adminMattAiNav');assert.equal(calls.at(-1),'alert');
  const adminChatAsset=html.match(/src="(\/matt-ai-admin\.js\?v=\d+)"/)?.[1];
  assert.ok(adminChatAsset);
  assert.ok(fs.readFileSync(path.join(root,'sw.js'),'utf8').includes("'"+adminChatAsset+"'"));
  assert.match(html,/id="maiGlobal"/);assert.match(html,/id="maiFreeToggle"/);assert.match(html,/id="maiCost"/);
});


test('Accesos cotidianos respetan licencia, rol y permisos; períodos cruzan meses sin errores',()=>{
  const ctx=vm.createContext({});
  vm.runInContext(sourceBetween(html,'  // BEGIN CLIENT_DAILY_HELPERS','  // END CLIENT_DAILY_HELPERS')+'\nthis.tasks=msClientTaskDefinitions;this.period=msMovementPeriodRange;',ctx);
  const keys=['movements','cash','invoices','sales','inventory','receivables','reports','employees'];
  const list=(user,modules=keys,limit=5)=>Array.from(ctx.tasks(user,modules,limit),x=>x[0]);
  assert.deepEqual(list({role:'admin'}),['income','expense','note','inventory','employees']);
  assert.deepEqual(list({role:'admin'},keys,7),['income','expense','note','inventory','employees','sales','receivables']);
  assert.deepEqual(list({role:'admin'},keys,99),['income','expense','note','inventory','employees','sales','receivables','reports']);
  assert.deepEqual(list({role:'admin'},['invoices']),['note']);
  assert.deepEqual(list({role:'employee',permissions:{'cash.view':true,'sales.view':true,'inventory.view':true}}),['inventory','sales']);
  assert.deepEqual(list({role:'employee',permissions:{'cash.manage':true,'sales.create':true}}),['income','expense','note','sales']);
  assert.deepEqual(list({role:'supervisor',permissions:{'reports.view':true}}),['reports']);
  assert.deepEqual(list({role:'admin',isPlatformAdmin:true}),[]);
  assert.deepEqual(list(null),[]);
  assert.deepEqual(Array.from(ctx.period('today','2026-12-05')),['2026-12-05','2026-12-05']);
  assert.deepEqual(Array.from(ctx.period('week','2026-12-05')),['2026-11-29','2026-12-05']);
  assert.deepEqual(Array.from(ctx.period('month','2026-12-05')),['2026-12-01','2026-12-05']);
  assert.deepEqual(Array.from(ctx.period('all','2026-12-05')),['','']);
});
test('Buscador acepta sinónimos y búsquedas de varias palabras, sin alterar los permisos',()=>{
  const guide=fs.readFileSync(path.join(root,'quick-guide.js'),'utf8');
  const code=sourceBetween(guide,'const norm=','const key=')+'\nthis.matches=matchesSearch;this.visible=visible;';
  const ctx=vm.createContext({document:{body:{}},getComputedStyle:n=>({display:n.hidden?'none':'block',visibility:'visible'})});
  vm.runInContext(code,ctx);
  assert.equal(ctx.matches('Movimientos','movimientos','registrar gasto'),true);
  assert.equal(ctx.matches('Gestión operativa','modulos','fiado'),true);
  assert.equal(ctx.matches('Notas','notas','inventario'),false);
  const node=(classes=[],hidden=false,parentElement=ctx.document.body)=>({classList:{contains:c=>classes.includes(c)},hidden,parentElement,getAttribute:()=>null});
  const group=node(),collapsed=node(['admin-nav-group__items'],true,group),link=node([],false,collapsed);
  assert.equal(ctx.visible(link),true);
  link.hidden=true;assert.equal(ctx.visible(link),false);link.hidden=false;
  group.hidden=true;assert.equal(ctx.visible(link),false);
});


test('Invitación del equipo abre el formulario sin borrar el enlace, valida confirmación y maneja errores',async()=>{
 const src=fs.readFileSync(path.join(root,'equipo.html'),'utf8');
 const script=src.match(/<script>([\s\S]*?)<\/script>/)[1];
 const fakeToken='A'.repeat(43);
 function setup(hash,response){
  const nodes=new Map(),calls=[],replacements=[];
  const node=id=>{if(!nodes.has(id))nodes.set(id,{hidden:true,disabled:false,textContent:'',value:'',listeners:{},addEventListener(event,fn){this.listeners[event]=fn;},classList:{toggle(){},contains(){return false;},remove(){}},setAttribute(){},replaceChildren(){},reset(){this.elements.password.value='';this.elements.confirmPassword.value='';}});return nodes.get(id);};
  const form=node('loginForm');form.elements={email:{value:'test@example.invalid'},password:{value:''},confirmPassword:{value:''}};
  const location={hash,pathname:'/equipo.html',search:'',origin:'https://example.invalid'};
  const context=vm.createContext({document:{getElementById:node,body:{classList:{remove(){}}},addEventListener(){}},location,window:{matchMedia:()=>({matches:true,addEventListener(){}}),history:{replaceState(...args){replacements.push(args);}}},fetch:async(url,options)=>{calls.push(options.body?JSON.parse(options.body):{});return response(calls.length);}});
  vm.runInContext(script,context);
  const submit=()=>form.listeners.submit({preventDefault(){},currentTarget:form});
  return {node,form,calls,replacements,submit};
 }
 const invalid=setup('#invite=bad',()=>{throw Error('Malformed invitation must not call the API');});
 assert.equal(invalid.node('login').hidden,false);assert.equal(invalid.node('loginSubmit').disabled,true);assert.match(invalid.node('loginError').textContent,/no es válido/);
 const valid=setup('#invite='+fakeToken,async()=>({ok:false,status:400,json:async()=>({code:'invalid_link',error:'El enlace venció.'})}));
 assert.equal(valid.node('login').hidden,false);assert.equal(valid.node('teamStartup').hidden,true);assert.equal(valid.node('teamConfirmField').hidden,false);assert.equal(valid.node('emailField').hidden,true);assert.equal(valid.replacements.length,0);
 valid.form.elements.password.value='test-password-1';valid.form.elements.confirmPassword.value='test-password-2';await valid.submit();assert.equal(valid.calls.length,0);assert.match(valid.node('loginError').textContent,/no coinciden/);
 valid.form.elements.confirmPassword.value='test-password-1';await valid.submit();assert.equal(valid.calls[0].command,'activate');assert.equal(valid.calls[0].token,fakeToken);assert.match(valid.node('loginError').textContent,/venció/);assert.equal(valid.replacements.length,0);
 const activated=setup('#invite='+fakeToken,async n=>n===1?{ok:true,json:async()=>({activated:true})}:{ok:false,status:503,json:async()=>({error:'No disponible'})});
 activated.form.elements.password.value=activated.form.elements.confirmPassword.value='test-password-1';await activated.submit();
 assert.equal(activated.replacements.length,1);assert.equal(activated.replacements[0][2],'/equipo.html');assert.equal(activated.node('emailField').hidden,false);assert.equal(activated.node('teamConfirmField').hidden,true);assert.match(activated.node('loginError').textContent,/Cuenta activada/);
});


test('Equipo: secciones y solicitudes respetan los niveles, y acceso completo prioriza operaciones directas',()=>{
 const source=fs.readFileSync(path.join(root,'equipo.html'),'utf8');
 const head=sourceBetween(source,'const sections=','const stateNames=');
 const code=sourceBetween(source,'// BEGIN TEAM_ACCESS_PRESENTATION','// END TEAM_ACCESS_PRESENTATION');
 const ctx=vm.createContext({});vm.runInContext(head+code+'\nthis.visible=teamVisibleSections;this.initial=teamDefaultTab;this.allowed=teamRequestActions;this.copy=teamAccessText;',ctx);
 assert.deepEqual(Array.from(ctx.visible({businesses:'none',users:'read',licenses:'request',prices:'direct'})),['users','licenses','prices']);
 assert.equal(ctx.initial({businesses:'direct',users:'direct'}),'businesses');
 assert.equal(ctx.initial({businesses:'none',users:'read'}),'users');
 assert.equal(ctx.initial({}),'requests');
 assert.equal(ctx.allowed({businesses:'read'}).length,0);
 assert.ok(ctx.allowed({businesses:'request'}).some(x=>x[0]==='business.create'));
 assert.ok(!ctx.allowed({businesses:'direct'}).some(x=>x[0]==='business.create'));
 assert.ok(ctx.allowed({businesses:'direct'}).some(x=>x[0]==='business.delete'));
 assert.match(ctx.copy('direct','businesses'),/Crear un negocio pendiente de licencia/);
 assert.match(source,/api\('execute',\{action:'business.create'/);
 assert.match(source,/direct&&section==='businesses'/);
 assert.match(source,/id="navToggle"/);
});


test('Nivel de experiencia es individual y exclusivo del dueño y supervisor; sincroniza mediante la cuenta',async()=>{
  const store=new Map(),calls=[],owner={role:'admin',id:'u1',businessId:'b1'},supervisor={role:'supervisor',id:'u2',businessId:'b1'};
  let remote='intermediate';
  const context=vm.createContext({window:{PanaderiaAuth:{user:owner,api:async(url,options)=>{calls.push({url,options});if(options?.method==='PUT')remote=JSON.parse(options.body).level;return {level:remote};}}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v)},cloudReady:true,msExperienceApply:()=>{},setText:()=>{}});
  vm.runInContext(sourceBetween(html,'  const msExperienceLevels=','  function msExperienceModuleDetails')+'\nthis.scope=msExperienceScope;this.getLevel=msExperienceGet;this.sync=msExperienceSync;this.save=msExperienceSave;',context);
  assert.ok(context.scope(owner));assert.notEqual(context.scope(owner),context.scope(supervisor));assert.notEqual(context.scope(owner),context.scope({...owner,businessId:'b2'}));assert.equal(context.scope({...owner,role:'employee'}),null);assert.equal(context.scope({...owner,isPlatformAdmin:true}),null);
  assert.equal(context.getLevel(owner),'complete');assert.equal(context.getLevel({...owner,role:'employee'}),'simple');
  await context.sync(true);assert.equal(context.getLevel(owner),'intermediate');await context.save('simple');assert.equal(remote,'simple');assert.equal(context.getLevel(owner),'simple');
  context.window.PanaderiaAuth.user=supervisor;remote='complete';await context.sync(true);assert.equal(context.getLevel(supervisor),'complete');assert.equal(context.getLevel(owner),'simple');
  const count=calls.length;context.window.PanaderiaAuth.user={...owner,role:'employee'};await context.sync(true);await context.save('complete');assert.equal(calls.length,count);
  assert.match(html,/mattsystem:experience-changed/);assert.match(html,/msExperienceWelcome/);
});


test('Easy Experience conserva la elección pendiente incluso después de recargar y no bloquea otra cuenta',async()=>{
  const store=new Map(),owner={role:'admin',id:'u1',businessId:'b1'},supervisor={role:'supervisor',id:'u2',businessId:'b1'};
  let remote='complete',offline=false,resolveWrite;
  const make=()=>{const ctx=vm.createContext({window:{PanaderiaAuth:{user:owner,api:async(url,options)=>{if(offline)throw Error('offline');if(options?.method==='PUT'){const level=JSON.parse(options.body).level;if(level==='intermediate')await new Promise(r=>{resolveWrite=r;});remote=level;}return {level:remote};}}},localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},cloudReady:true,msExperienceApply:()=>{},setText:()=>{}});vm.runInContext(sourceBetween(html,'  const msExperienceLevels=','  function msExperienceModuleDetails')+'\nthis.scope=msExperienceScope;this.getLevel=msExperienceGet;this.sync=msExperienceSync;this.save=msExperienceSave;',ctx);return ctx;};
  let ctx=make();await ctx.sync(true);offline=true;await ctx.save('simple');assert.equal(ctx.getLevel(owner),'simple');assert.equal(store.get(ctx.scope(owner)+':pending'),'simple');
  offline=false;ctx=make();await ctx.sync(true);assert.equal(remote,'simple');assert.equal(store.has(ctx.scope(owner)+':pending'),false);
  const old=ctx.save('intermediate');ctx.window.PanaderiaAuth.user=supervisor;await ctx.sync(true);await ctx.save('complete');assert.equal(ctx.getLevel(supervisor),'complete');resolveWrite();await old;assert.equal(ctx.getLevel(supervisor),'complete');
});

test('ERP descarta respuestas lentas de otra sucursal y no reemplaza el contenido vigente',async()=>{
  const src=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8'),content={innerHTML:'',dataset:{}},pending=[],events=[],dialog={open:true,close(){this.open=false;},remove(){this.removed=true;}};
  const ctx=vm.createContext({$:selector=>selector==='#msPosOptionsDialog'?(dialog.removed?null:dialog):content,activeBranchId:'a',tvMode:null,erpLoadRevision:0,erpScope:()=> 'user-business',cache:{},labels:{cash:{title:'Caja'}},user:()=>null,canModule:()=>true,canRead:()=>true,canLoadProducts:()=>false,esc:String,api:()=>new Promise(resolve=>pending.push(resolve)),renderModule:(_m,data)=>data.value,applyExperience:()=>{},stopGastroPulse:()=>{},stopWaiterWorkspace:()=>{},window:{dispatchEvent:e=>events.push(e)},CustomEvent:class{constructor(type,options){this.type=type;this.detail=options.detail;}}});
  vm.runInContext(sourceBetween(src,'  function moduleTitle(','  function manager(){')+'\n'+sourceBetween(src,'  function markActiveModule(module){','  function selectModule(module){')+'\n'+sourceBetween(src,'  function closePosOptions(){','  function posStockLimit(')+'\n'+sourceBetween(src,'  async function loadModule(module){','  async function activate(user){')+'\nthis.load=loadModule;',ctx);
  const first=ctx.load('cash');assert.equal(dialog.open,false);assert.equal(dialog.removed,true);ctx.activeBranchId='b';ctx.cache={};const second=ctx.load('cash');pending[1]({value:'Sucursal B'});await second;pending[0]({value:'Sucursal A'});await first;
  assert.equal(content.innerHTML,'Sucursal B');assert.equal(ctx.cache.cash.value,'Sucursal B');assert.equal(content.dataset.erpActiveModule,'cash');assert.equal(events.length,1);
});


test('autosave serializa escrituras y mantiene la version confirmada por el primer guardado', async () => {
  const user={id:'test',role:'admin'},calls=[],timers=new Map();let next=0;
  let resolveFirst;
  const auth={user,selectedBusinessId:'A',api:async(path,opts)=>{
    calls.push(JSON.parse(opts.body));
    if(calls.length===1)return new Promise(resolve=>{resolveFirst=resolve;});
    return {updatedAt:'v3'};
  }};
  const ctx=vm.createContext({window:{PanaderiaAuth:auth,addEventListener(){}},navigator:{onLine:true},localStorage:{setItem(){}},console,notify(){},createEmptyState:()=>({movements:[]}),STORAGE_KEY:'qa',setTimeout(fn){timers.set(++next,fn);return next;},clearTimeout(id){timers.delete(id);}});
  const code=sourceBetween(html,'  let state = createEmptyState();','  const movementModalEl');
  vm.runInContext(code+'\ncloudReady=true;cloudUpdatedAt="v1";this.edit=(id)=>{state.movements.push(id);saveState();};this.pending=cloudHasPendingWrite;this.flush=flushCloudWrite;',ctx);
  ctx.edit('one');let first=ctx.flush();ctx.edit('two');await ctx.flush();
  assert.equal(calls.length,1);
  resolveFirst({updatedAt:'v2'});await first;assert.equal(ctx.pending(),true);
  await ctx.flush();assert.equal(calls.length,2);assert.equal(calls[1].expectedUpdatedAt,'v2');
  assert.deepEqual(calls[1].data.movements,['one','two']);assert.equal(ctx.pending(),false);
});
test('autosave conserva cambios al quedar offline y no escribe en otro negocio', async () => {
  const calls=[],user={id:'test',role:'admin'},timers=[];
  const auth={user,selectedBusinessId:'A',api:async(path,opts)=>{calls.push(JSON.parse(opts.body));return {updatedAt:'v2'};}};
  const ctx=vm.createContext({window:{PanaderiaAuth:auth,addEventListener(){}},navigator:{onLine:false},localStorage:{setItem(){}},console,notify(){},createEmptyState:()=>({movements:[]}),STORAGE_KEY:'qa',setTimeout(fn){timers.push(fn);return timers.length;},clearTimeout(){}});
  vm.runInContext(sourceBetween(html,'  let state = createEmptyState();','  const movementModalEl')+'\ncloudReady=true;cloudUpdatedAt="v1";this.edit=()=>{state.movements.push("local");saveState();};this.pending=cloudHasPendingWrite;this.flush=flushCloudWrite;this.retry=retryCloudWriteOnReconnect;',ctx);
  ctx.edit();await ctx.flush();assert.equal(calls.length,0);assert.equal(ctx.pending(),true);
  ctx.navigator.onLine=true;auth.selectedBusinessId='B';ctx.retry();await ctx.flush();assert.equal(calls.length,0);
  auth.selectedBusinessId='A';ctx.retry();await ctx.flush();assert.equal(calls.length,1);assert.equal(calls[0].expectedUpdatedAt,'v1');assert.equal(ctx.pending(),false);
});
test('una respuesta de guardado fallida conserva el cambio y reintenta con la version original', async () => {
  const calls=[],user={id:'test',role:'admin'};
  const auth={user,selectedBusinessId:'A',api:async(path,opts)=>{calls.push(JSON.parse(opts.body));if(calls.length===1)throw Error('network');return {updatedAt:'v2'};}};
  const ctx=vm.createContext({window:{PanaderiaAuth:auth,addEventListener(){}},navigator:{onLine:true},localStorage:{setItem(){}},console:{error(){}},notify(){},createEmptyState:()=>({movements:[]}),STORAGE_KEY:'qa',setTimeout(){return 1;},clearTimeout(){}});
  vm.runInContext(sourceBetween(html,'  let state = createEmptyState();','  const movementModalEl')+'\ncloudReady=true;cloudUpdatedAt="v1";this.edit=()=>{state.movements.push("local");saveState();};this.pending=cloudHasPendingWrite;this.flush=flushCloudWrite;this.retry=retryCloudWriteOnReconnect;',ctx);
  ctx.edit();await ctx.flush();assert.equal(ctx.pending(),true);ctx.retry();await ctx.flush();assert.equal(ctx.pending(),false);
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);
});


function notificationFixture(){
  const requests=[],renders=[];
  const nodes={
    '#notificationsList':{get innerHTML(){return renders.at(-1)||'';},set innerHTML(value){renders.push(value);}},
    '#notificationSyncStatus':{textContent:'',hidden:true},
    '#notificationNavCount':{textContent:'0',classList:{add(){},toggle(){}}}
  };
  const auth={user:{id:'QA-A'},selectedBusinessId:'business-A',api(path){
    assert.equal(path,'/api/notifications');
    return new Promise((resolve,reject)=>requests.push({resolve,reject,business:auth.selectedBusinessId,user:auth.user}));
  }};
  const window={PanaderiaAuth:auth};
  const context=vm.createContext({window,navigator:{},console:{warn(){}},$:id=>nodes[id],escapeHTML:value=>String(value??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')});
  vm.runInContext(sourceBetween(html,'// BEGIN SCOPED_NOTIFICATION_REFRESH','// END SCOPED_NOTIFICATION_REFRESH'),context);
  const item=(id,title,read_at=null)=>({id,title,message:'Aviso QA',created_at:'2026-12-06T10:00:00Z',read_at});
  const result=(...notifications)=>({notifications});
  const refresh=force=>window.refreshNotifications(force);
  const tick=async()=>{await Promise.resolve();await Promise.resolve();};
  return {requests,renders,nodes,auth,item,result,refresh,tick};
}
test('notificaciones comparten lecturas simultaneas y evitan redibujar si no cambiaron',async()=>{
  const h=notificationFixture();
  const first=h.refresh(),second=h.refresh();
  await h.tick();assert.equal(h.requests.length,1);
  const unread=h.item('1','Primer aviso');
  h.requests[0].resolve(h.result(unread));await Promise.all([first,second]);
  assert.match(h.nodes['#notificationsList'].innerHTML,/Primer aviso/);
  assert.equal(String(h.nodes['#notificationNavCount'].textContent),'1');
  const rendered=h.renders.length;
  const third=h.refresh();await h.tick();h.requests[1].resolve(h.result(unread));await third;
  assert.equal(h.renders.length,rendered);
  const read=h.refresh(true);await h.tick();h.requests[2].resolve(h.result({...unread,read_at:'2026-12-06T10:01:00Z'}));await read;
  assert.equal(h.renders.length,rendered+1);assert.equal(String(h.nodes['#notificationNavCount'].textContent),'0');
});
test('notificaciones preservan la ultima lectura valida ante un fallo y recuperan el estado al reintentar',async()=>{
  const h=notificationFixture();
  const first=h.refresh();await h.tick();h.requests[0].resolve(h.result(h.item('1','Aviso conservado')));await first;
  const saved=h.nodes['#notificationsList'].innerHTML,count=h.renders.length;
  const failed=h.refresh();await h.tick();h.requests[1].reject(Error('network'));await failed;
  assert.equal(h.nodes['#notificationsList'].innerHTML,saved);assert.equal(h.renders.length,count);
  assert.equal(h.nodes['#notificationSyncStatus'].hidden,false);
  const retry=h.refresh(true);await h.tick();h.requests[2].resolve(h.result(h.item('2','Aviso recuperado')));await retry;
  assert.match(h.nodes['#notificationsList'].innerHTML,/Aviso recuperado/);
  assert.equal(h.nodes['#notificationSyncStatus'].hidden,true);
});
test('notificaciones descartan respuestas atrasadas al cambiar de negocio, cuenta o refrescar manualmente',async()=>{
  const h=notificationFixture();
  const old=h.refresh();await h.tick();
  h.auth.selectedBusinessId='business-B';
  const b=h.refresh();await h.tick();h.requests[1].resolve(h.result(h.item('2','Negocio B')));await b;
  h.requests[0].resolve(h.result(h.item('1','Privado A')));await old;
  assert.match(h.nodes['#notificationsList'].innerHTML,/Negocio B/);assert.doesNotMatch(h.nodes['#notificationsList'].innerHTML,/Privado A/);
  const bOld=h.refresh();await h.tick();h.auth.user={id:'QA-C'};
  const c=h.refresh();await h.tick();h.requests[3].resolve(h.result(h.item('3','Cuenta C')));await c;
  h.requests[2].reject(Error('late failure'));await bOld;
  assert.match(h.nodes['#notificationsList'].innerHTML,/Cuenta C/);assert.equal(h.nodes['#notificationSyncStatus'].hidden,true);
  const stale=h.refresh();await h.tick();const manual=h.refresh(true);await h.tick();
  h.requests[5].resolve(h.result(h.item('4','Lectura nueva')));await manual;
  h.requests[4].resolve(h.result(h.item('3','Lectura antigua')));await stale;
  assert.match(h.nodes['#notificationsList'].innerHTML,/Lectura nueva/);assert.doesNotMatch(h.nodes['#notificationsList'].innerHTML,/Lectura antigua/);
});

test('security monitoring distinguishes unavailable metrics from verified zero',()=>{
  const values=new Map(),ctx=vm.createContext({setText:(key,value)=>values.set(key,value)});
  vm.runInContext(sourceBetween(html,'  function renderAdminSecuritySignals(', '\n  async function refreshAdminSecurity(')+'\nthis.render=renderAdminSecuritySignals;',ctx);
  ctx.render({available:true,windowMinutes:60,activeConnectionBlocks:0,repeatedConnections:0,multiAccountConnections:0,recordedFailures:0});
  assert.equal(values.get('#securitySignalRepeated'),'0');
  assert.match(values.get('#securitySignalStatus'),/No se detectaron estos patrones/);
  ctx.render({available:true,windowMinutes:60,activeConnectionBlocks:1,repeatedConnections:2,multiAccountConnections:1,recordedFailures:12});
  assert.equal(values.get('#securitySignalMultiAccount'),'1');
  assert.match(values.get('#securitySignalStatus'),/requieren revisión/);
  ctx.render({available:false});
  assert.equal(values.get('#securitySignalRepeated'),'—');
  assert.match(values.get('#securitySignalStatus'),/No se pudieron verificar/);
  ctx.render({available:true,windowMinutes:60,activeConnectionBlocks:0,repeatedConnections:0,multiAccountConnections:-1,recordedFailures:0});
  assert.equal(values.get('#securitySignalMultiAccount'),'—');
});


test('premium brand palette uses accessible text pairs and a versioned offline icon',()=>{
 const premium=sourceBetween(html,'<style id="ms-brand-premium-2026">','</style>');
 function lum(hex){const v=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*v[0]+.7152*v[1]+.0722*v[2];}
 for(const [a,b] of [['#0F172A','#F8FAFC'],['#475569','#FFFFFF'],['#FFFFFF','#0F766E'],['#F1F5F9','#172438'],['#CBD5E1','#172438'],['#0B1220','#2DD4BF'],['#115E59','#CCFBF1'],['#99F6E4','#163B3C']]){
  assert(premium.includes(a)&&premium.includes(b));const x=lum(a),y=lum(b);assert((Math.max(x,y)+.05)/(Math.min(x,y)+.05)>=4.5,a+' / '+b);
 }
 const manifest=JSON.parse(fs.readFileSync(path.join(root,'manifest.webmanifest'),'utf8'));
 assert.equal(manifest.icons[0].src,'/icons/icon.svg?v=4');assert.equal(manifest.theme_color,'#172438');
 const sw=fs.readFileSync(path.join(root,'sw.js'),'utf8');assert(sw.includes(manifest.icons[0].src));
 for(const name of ['security','ai','cloud','analytics','support','license','backup']){const url='/icons/brand-'+name+'.svg?v=1';assert(html.includes(url)&&sw.includes(url));assert(fs.existsSync(path.join(root,'icons','brand-'+name+'.svg')));}
});


test('las respuestas de empleados no sobreviven a un cambio de sesión y los enlaces privados desaparecen',async()=>{
 const source=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
 const oldUser={id:'old'},nextUser={id:'next'};
 const resolvers=[],fields={},controls={};
 const node=id=>fields[id]||(fields[id]={value:'private',dataset:{ready:'true'},replaceChildren(){this.cleared=true;if(id==='businessEmployeeCreatePermissions')controls.checkbox.checked=false;},reset(){this.resetCalled=true;},remove(){this.removed=true;},querySelectorAll(){return [controls.checkbox];}});
 controls.checkbox={checked:true};
 const dialog={open:true,querySelector:()=>node('private-link'),close(){this.open=false;},remove(){this.removed=true;}};
 const context=vm.createContext({window:{PanaderiaAuth:{user:oldUser,api:()=>new Promise(resolve=>resolvers.push(resolve))}},document:{getElementById:node,querySelectorAll:()=>[dialog]},$:selector=>node(selector.slice(1))});
 vm.runInContext(sourceBetween(source,'  let loading = false, sessionEpoch = 0;','  function showAccessLink(')+sourceBetween(source,'  function resetEmployeeSession(){',"  window.addEventListener('panaderia:authenticated'")+"\nthis.api=api;this.reset=resetEmployeeSession;",context);
 const old=context.api('/api/business/users');
 const rejected=assert.rejects(old,/Sesión modificada/);
 context.window.PanaderiaAuth.user=nextUser;context.reset();
 const current=context.api('/api/business/users');
 resolvers[0]({employees:['old-private']});resolvers[1]({employees:['new']});
 await rejected;assert.equal((await current).employees[0],'new');
 assert.equal(node('businessEmployeeAccountsList').cleared,true);
 assert.equal(node('businessEmployeeOffboardingHistory').cleared,true);
 assert.equal(node('businessEmployeeCreateForm').resetCalled,true);
 assert.equal(node('businessEmployeeWorkProfile').removed,true);
 assert.equal(node('businessEmployeeCreatePermissions').cleared,true);
 assert.equal(node('businessEmployeeCreatePermissions').dataset.ready,undefined);
 assert.equal(controls.checkbox.checked,false);
 assert.equal(dialog.removed,true);assert.equal(node('private-link').value,'');
});

test('inventory renders the authorized branch product list without borrowing products from another module',()=>{
 const src=fs.readFileSync(path.join(root,'erp-modules.js'),'utf8');
 const context=vm.createContext({cache:{products:{products:[{id:'stale',name:'Otro listado',stock:999}]}},currentModule:'inventory',allowed:()=>true,canModule:()=>true,user:()=>({role:'admin'}),esc:v=>String(v??'').replace(/</g,'&lt;'),money:String,formField:()=>'',table:()=>''});
 vm.runInContext(sourceBetween(src,'  function operationalProducts(){','  function saleItemRow(){')+'\n'+sourceBetween(src,'  function renderInventory(data){','  function renderContacts(module,data){')+'\nthis.render=renderInventory;',context);
 const data={products:[{id:'a',name:'Pan',stock:12,min_stock:2,unit:'unidad'},{id:'b',name:'Leche',stock:0,min_stock:3},{id:'c',name:'Harina',stock:2,min_stock:5},{id:'d',name:'Inactivo',active:false}],movements:[]};
 const markup=context.render(data);
 assert.match(markup,/Existencias por sucursal/);assert.match(markup,/data-stock-state="ok" data-stock-product="a"/);
 assert.match(markup,/data-stock-state="out" data-stock-product="b"/);assert.match(markup,/data-stock-state="low" data-stock-product="c"/);
 assert.match(markup,/Pan · Stock 12/);assert.doesNotMatch(markup,/Otro listado|Inactivo|value="stale"/);
 assert.match(context.render({products:[],movements:[]}),/Guardar movimiento/);
 assert.match(context.render({products:[],movements:[]}),/type="submit" disabled/);
 context.allowed=()=>false;assert.doesNotMatch(context.render(data),/data-erp-form="inventory"|data-erp-open-availability/);
});

test('startup authentication independently recovers transient session and status failures',async()=>{
 const code=sourceBetween(html,'  // AUTH_STARTUP_RESILIENCE_BEGIN','  // AUTH_STARTUP_RESILIENCE_END');
 const context=vm.createContext({});
 vm.runInContext(code+'\nthis.read=readInitialAuth;',context);
 const run=async sequence=>{
  const calls=[];
  const result=await context.read(async endpoint=>{
   calls.push(endpoint);
   const value=sequence.shift();
   if(value instanceof Error)throw value;
   return value;
  },()=>true);
  return {result:JSON.parse(JSON.stringify(result)),calls};
 };
 const missing={authenticated:false},exists={adminExists:true},user={id:'verified-user'};
 assert.deepEqual(await run([missing,new Error('status timeout')]),{result:{kind:'login'},calls:['/api/auth/me','/api/auth/status']});
 assert.deepEqual(await run([new Error('session timeout'),exists,missing]),{result:{kind:'login'},calls:['/api/auth/me','/api/auth/status','/api/auth/me']});
 assert.deepEqual((await run([new Error('session timeout'),exists,{authenticated:true,user}])).result,{kind:'session',user});
 assert.deepEqual((await run([missing,{adminExists:false}])).result,{kind:'setup'});
 assert.deepEqual((await run([new Error('offline'),new Error('offline')])).result,{kind:'unverified'});
 assert.deepEqual((await run([{authenticated:true,user}])).calls,['/api/auth/me']);
 let active=true,calls=0;
 const replaced=await context.read(async()=>{calls++;active=false;return missing;},()=>active);
 assert.equal(replaced.kind,'superseded');assert.equal(calls,1);
 assert.match(html,/const maxNetworkAttempts=requestMethod==='GET'\?2:1/);
 assert.match(html,/path==='\/api\/auth\/login'&&requestMethod==='POST'\?30000:15000/);
});

test('Los idiomas comparten códigos y no contienen traducciones duplicadas ni incompletas',()=>{
 const client=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
 const publicSrc=fs.readFileSync(path.join(root,'public-language.js'),'utf8');
 function table(source){
  const a=source.indexOf('const names={es:'),b=source.indexOf(',langs=',a);
  const names=vm.runInNewContext('('+source.slice(a+'const names='.length,b)+')');
  const start=source.indexOf('rows=',b)+5;
  const end=source===client?source.indexOf('],dict=',start)+1:source.indexOf(']];',start)+2;
  return {codes:Object.keys(names),rows:JSON.parse(source.slice(start,end))};
 }
 const current=table(client),external=table(publicSrc);
 assert.deepEqual(current.codes,['es','en','pt']);
 assert.deepEqual(current.codes,external.codes);
 for(const {codes,rows} of [current,external]){
  assert(rows.length>200);
  const keys=new Set();
  for(const row of rows){
   assert.equal(row.length,codes.length,'Incomplete translation: '+row[0]);
   assert(row.every(v=>typeof v==='string'&&v.trim().length>0),'Empty translation: '+row[0]);
   const key=row[0].toLocaleLowerCase('es');assert(!keys.has(key),'Duplicate translation: '+row[0]);keys.add(key);
  }
 }
});

test('Guaraní retirado: preferencia antigua vuelve a español y los empleados y offline usan tres idiomas',async()=>{
 const files=['client-shell.js','public-language.js'];
 for(const filename of files){
  const src=fs.readFileSync(path.join(root,filename),'utf8');
  const init=src.split('\n').find(line=>line.includes("const saved=localStorage.getItem('mattsystem.language')"));
  assert(init,filename);
  const preference=filename==='public-language.js'?'lang':'language';
  for(const [saved,want] of [['gn','es'],['pt','pt'],['en','en'],['es','es']]){
   let persisted=saved;
   const context={langs:['es','en','pt'],localStorage:{getItem:()=>persisted,setItem:(key,value)=>{assert.equal(key,'mattsystem.language');persisted=value;}}};
   assert.equal(vm.runInNewContext("let "+preference+"='es';"+init+";"+preference,context),want,filename+' '+saved);
   assert.equal(persisted,want);
  }
 }
 const employee=fs.readFileSync(path.join(root,'employee-workspace.js'),'utf8');
 const words=vm.runInNewContext('('+employee.slice(employee.indexOf('const words = ')+14,employee.indexOf('  const langIndex')).trim().replace(/;$/,'')+')');
 assert(Object.values(words).every(row=>row.length===3));
 const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8');
 const offline=worker.slice(worker.indexOf('function offlineEntry('),worker.indexOf("self.addEventListener('fetch'"));
 const response=vm.runInNewContext(offline+";offlineEntry({headers:{get:()=> 'gn-PY'}})",{Response});
 assert.match(await response.text(),/<html lang="es">/);
});

test('La guía concentra instrucciones nuevas en secciones desplegables sin duplicarlas',()=>{
 const source=fs.readFileSync(path.join(root,'client-shell.js'),'utf8');
 const marker="  if(guide&&!guide.querySelector('#msGuideDailyOperations')){";
 const start=source.indexOf(marker),end=source.indexOf("  const form=document.getElementById('productForm');",start);
 assert(start>=0&&end>start);
 const make=tag=>({tag,id:'',textContent:'',children:[],style:{},append(...items){this.children.push(...items);}});
 const guide=make('main');guide.querySelector=selector=>guide.children.find(c=>'#'+c.id===selector);
 const ctx=vm.createContext({guide,document:{createElement:make}});
 const block=source.slice(start,end);
 vm.runInContext(block,ctx);vm.runInContext(block,ctx);
 assert.equal(guide.children.length,1);
 const [card]=guide.children;assert.equal(card.id,'msGuideDailyOperations');
 const topics=card.children.filter(n=>n.tag==='details');assert.equal(topics.length,4);
 assert(topics.every(n=>n.children[0].tag==='summary'&&n.children[1].tag==='ol'&&n.children[1].children.length>=2));
 const all=topics.flatMap(n=>n.children[1].children.map(c=>c.textContent)).join(' ');
 assert.match(all,/MATTSYSTEM no mueve dinero/);
 assert.match(all,/complementos deben estar habilitados/);
 assert.match(all,/vista previa del ticket/);
 assert.match(all,/tamaño, sabores y borde/);
});

test('La demo registra una venta de varios productos sin datos reales ni duplicar cobros',()=>{
 const demo=fs.readFileSync(path.join(root,'demo.html'),'utf8'),script=demo.match(/<script>([\s\S]*?)<\/script>/)[1];
 const nodes=new Map();
 function fake(tag){
  return {tag,children:[],listeners:{},dataset:{},value:'',textContent:'',hidden:false,disabled:false,append(...items){this.children.push(...items);},replaceChildren(...items){this.children=[...items];},addEventListener(event,fn){this.listeners[event]=fn;},setAttribute(){},focus(){},get childElementCount(){return this.children.length;}};
 }
 const get=id=>{if(!nodes.has(id))nodes.set(id,fake(id));return nodes.get(id);};
 get('role').value='owner';get('payment').value='Efectivo';get('kind').value='income';get('amount').value='50000';
 const ctx=vm.createContext({document:{getElementById:get,createElement:fake,documentElement:fake('html')}});
 vm.runInContext(script,ctx);
 const state=()=>JSON.parse(vm.runInContext('JSON.stringify({state,cart:[...cart]})',ctx));
 const click=id=>get(id).listeners.click();
 function search(value){get('search').value=value;get('search').listeners.input();}
 assert.equal(get('results').childElementCount,0,'No catalogue by default');
 search('Café');assert.equal(get('results').childElementCount,1);get('results').children[0].children[1].listeners.click();
 assert.equal(get('results').childElementCount,0);assert.equal(state().cart[0][1],1);
 get('cart').children[0].children[1].children[2].listeners.click();
 search('Pizza');get('results').children[0].children[1].listeners.click();
 assert.deepEqual(state().cart,[[0,2],[4,1]]);
 assert.equal(vm.runInContext('saleTotal()',ctx),59000);
 get('customer').value='Cliente ficticio';click('sale');click('sale');
 let snapshot=state();assert.equal(snapshot.cart.length,0);assert.equal(snapshot.state.products[0].stock,28);assert.equal(snapshot.state.products[4].stock,14);
 assert.equal(snapshot.state.movements.length,4);assert.equal(snapshot.state.movements[3].amount,59000);assert.match(snapshot.state.movements[3].label,/Cliente ficticio/);
 get('role').value='employee';get('role').listeners.change();
 assert.equal(get('dashboard').hidden,true);assert.equal(get('businessDetails').hidden,true);assert.equal(get('movements').childElementCount,0);assert.equal(get('employees').childElementCount,0);assert.equal(get('products').childElementCount,0);
 click('movement');assert.equal(state().state.movements.length,4);
 click('reset');snapshot=state();assert.equal(snapshot.state.movements.length,3);assert.equal(snapshot.state.products[0].stock,30);assert.equal(get('dashboard').hidden,false);
 assert.match(demo,/connect-src 'none'/);assert.doesNotMatch(demo,/\b(?:fetch|XMLHttpRequest|localStorage|sessionStorage|PanaderiaAuth)\b/);
});

test('La fidelidad de demostración es optativa, acredita una vez por venta y conserva las reglas del ciclo',()=>{
 const demo=fs.readFileSync(path.join(root,'demo.html'),'utf8'),script=demo.match(/<script>([\s\S]*?)<\/script>/)[1];
 const nodes=new Map();
 function fake(tag){return {tag,children:[],listeners:{},dataset:{},value:'',textContent:'',hidden:false,disabled:false,append(...items){this.children.push(...items);},replaceChildren(...items){this.children=[...items];},addEventListener(event,fn){this.listeners[event]=fn;},setAttribute(){},focus(){},get childElementCount(){return this.children.length;}};}
 const get=id=>{if(!nodes.has(id))nodes.set(id,fake(id));return nodes.get(id);};
 get('role').value='owner';get('payment').value='Efectivo';get('kind').value='income';get('amount').value='50000';
 const ctx=vm.createContext({document:{getElementById:get,createElement:fake,documentElement:fake('html')}});
 vm.runInContext(script,ctx);
 const snapshot=()=>JSON.parse(vm.runInContext('JSON.stringify({loyalty,state})',ctx));
 const click=id=>get(id).listeners.click();
 const value=(id,v)=>get(id).value=v;
 const sale=(link=true)=>{if(link)click('loyaltyUseCard');value('search','Café');get('search').listeners.input();get('results').children[0].children[1].listeners.click();click('sale');click('sale');};
 assert.equal(snapshot().loyalty.cards[0].stamps,2);
 sale(false);assert.equal(snapshot().loyalty.cards[0].stamps,2,'Anonymous sale must not earn a stamp');
 click('loyaltyUseCard');value('loyaltySaleCode','NONEXISTENT');click('loyaltyLink');assert.equal(snapshot().loyalty.linkedCode,null);
 sale(false);assert.equal(snapshot().loyalty.cards[0].stamps,2,'Invalid replacement cannot award old card');
 sale();assert.equal(snapshot().loyalty.cards[0].stamps,3);
 assert.equal(snapshot().loyalty.cards[0].events.length,2);
 value('loyaltyTarget','3');value('loyaltyProgramReward','Café gratis');value('loyaltyExpiry','30');click('loyaltySave');
 assert.equal(snapshot().loyalty.config.target,3);
 assert.equal(snapshot().loyalty.cards[0].rule.target,5,'Rules frozen on current cycle');
 click('loyaltyRedeem');assert.equal(snapshot().loyalty.cards[0].stamps,3);
 sale();sale();assert.equal(snapshot().loyalty.cards[0].stamps,5);assert.equal(get('loyaltyRedeem').disabled,false);
 sale();assert.equal(snapshot().loyalty.cards[0].stamps,5,'Pending reward cannot accumulate extra stamps');
 const movements=snapshot().state.movements.length;
 click('loyaltyRedeem');click('loyaltyRedeem');
 assert.equal(snapshot().loyalty.cards[0].stamps,0);assert.equal(snapshot().loyalty.cards[0].rule.target,3);
 assert.equal(snapshot().loyalty.cards[0].rule.reward,'Café gratis');
 assert.equal(snapshot().loyalty.cards[0].events.filter(e=>e.label.startsWith('Premio canjeado:')).length,1);
 assert.equal(snapshot().state.movements.length,movements,'Redeeming must not change demo cash');
 value('loyaltyNewName','');click('loyaltyIssue');assert.equal(snapshot().loyalty.cards.length,2);
 assert.equal(snapshot().loyalty.cards[1].name,'');assert.equal(snapshot().loyalty.cards[1].code,'VIP-DEMO-002');
 value('loyaltyFindCode','vip-demo-001');click('loyaltyFind');assert.equal(snapshot().loyalty.activeCode,'VIP-DEMO-001');
 sale();assert.equal(snapshot().loyalty.cards[0].stamps,1);
 vm.runInContext('loyalty.cards[0].lastVisit=Date.now()-31*86400000',ctx);
 sale();assert.equal(snapshot().loyalty.cards[0].stamps,1);assert(snapshot().loyalty.cards[0].events.some(e=>e.label==='Sellos vencidos'));
 value('loyaltyMode','off');click('loyaltySave');assert.equal(get('loyaltyCheckout').hidden,true);
 sale();assert.equal(snapshot().loyalty.cards[0].stamps,1);
 value('role','employee');get('role').listeners.change();assert.equal(get('loyaltyConfig').hidden,true);
 value('loyaltyMode','on');click('loyaltySave');click('loyaltyIssue');assert.equal(snapshot().loyalty.config.enabled,false);assert.equal(snapshot().loyalty.cards.length,2);
 click('reset');assert.equal(snapshot().loyalty.config.enabled,true);assert.equal(snapshot().loyalty.cards.length,1);
 assert.equal(snapshot().loyalty.cards[0].stamps,2);
});


test('CSV export trata fórmulas de texto como texto y conserva importes numéricos',()=>{
 const code=sourceBetween(html,'  function msCsvCell(value){','  function msDailyPreferences(value){');
 const csv=vm.runInNewContext(code+'\nmsCsvCell;');
 for(const text of ['=1+1','  +1+1','-1+1','@QA','\ttexto','\rtexto','\ntexto','＝1+1','＋1','－1','＠QA','\u0001=1+1']){
   assert.equal(csv(text),"\"'"+text.replace(/"/g,'""')+'"');
 }
 for(const value of [120000,-8000,0])assert.equal(csv(value),'"'+value+'"');
 assert.equal(csv('Café; "Ñandutí"\nSegunda línea'),'"Café; ""Ñandutí""\nSegunda línea"');
 assert.equal(csv(null),'""');
});

test('Movimientos y reportes administrativos utilizan celdas CSV seguras',async()=>{
 const helper=sourceBetween(html,'  function msCsvCell(value){','  function msDailyPreferences(value){');
 const movement=sourceBetween(html,"  $('#exportMovements')?.addEventListener('click', () => {",'  // Notas');
 const admin=sourceBetween(html,'  function exportAdminTableCSV(tableId,fileBase){',"  document.addEventListener('click',(event)=>{");
 let content,click;
 const fields={exportMovements:{addEventListener:(_,fn)=>{click=fn;}},movementsTableBody:{querySelectorAll:()=>[{}]},movementSearch:{value:''},movementTypeFilter:{value:'all'},movementCategoryFilter:{value:'all'},movementStartDate:{value:''},movementEndDate:{value:''}};
 const rows=[{date:'2026-12-29',description:'=1+1',category:'Caja',type:'income',payment:'Efectivo',amount:120000,note:'  @QA'}];
 const table={querySelectorAll:()=>[{querySelectorAll:()=>[{innerText:'+1+1'},{innerText:'123000'}]}]};
 const context=vm.createContext({Blob,URL:{createObjectURL:b=>(content=b,'blob:qa'),revokeObjectURL(){}},document:{getElementById:()=>table,createElement:()=>({click(){},remove(){}}),body:{appendChild(){}}},$:id=>fields[id.slice(1)],state:{movements:rows},msDailyMatches:()=>true,todayISO:()=> '2026-12-29',notify(){},setTimeout(){}});
 vm.runInContext(helper+'\n'+movement+'\n'+admin,context);
 click();
 const exported=await content.text();
 assert.match(exported,/"2026-12-29";"'=1\+1";"Caja";"Ingreso";"Efectivo";"120000";"'  @QA"/);
 vm.runInContext("exportAdminTableCSV('qa','qa');",context);
 assert.equal(await content.text(),"\"'+1+1\";\"123000\"");
});
