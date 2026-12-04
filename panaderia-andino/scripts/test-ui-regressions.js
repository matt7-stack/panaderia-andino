'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const { test } = require('node:test');

const root = path.resolve(process.env.MATTSYSTEM_UI_TEST_ROOT || path.join(__dirname, '..'));
const html = fs.readFileSync(path.join(root, 'app.bundle.html'), 'utf8');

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
  const context=vm.createContext({accessToken:'b'.repeat(43),gate:{classList:{remove(){}}},content:{innerHTML:''},
    document:{body:{classList:{add(){}}},documentElement:{classList:{add(){}}},getElementById:id=>nodes[id]},
    window:{PanaderiaAuth:{user:{id:'previous-session'}}},
    showMessage:(...values)=>messages.push(values),showLogin:()=>{loginShown++;},
    api:async(path,options)=>{requests.push({path,body:JSON.parse(options.body)});return {ok:true,email:'new-user@example.invalid'};}
  });
  vm.runInContext(sourceBetween(html,'  function showAccessPassword() {','\n  function showRecovery() {')+'\nthis.show=showAccessPassword;',context);
  context.show();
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
  assert.equal(messages.at(-1)[1],true,'La confirmación de contraseña guardada debe mostrarse como éxito.');
});

test('el diálogo de invitación solo copia por acción del usuario y elimina el enlace al cerrarse', async () => {
  const source=fs.readFileSync(path.join(root,'employee-access.js'),'utf8');
  const nodes={},events={},copies=[],alerts=[];
  const node=selector=>nodes[selector]||(nodes[selector]={textContent:'',value:'',addEventListener(type,handler){this[type]=handler;},focus(){},select(){}});
  const dialog={style:{},innerHTML:'',setAttribute(){},addEventListener:(type,handler)=>{events[type]=handler;},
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
  assert.equal(appended,1);assert.equal(dialog.open,true);assert.deepEqual(copies,[]);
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
    {id:'operational-id',scope:'operational',version:2},
    {id:'legacy-id',scope:'legacy',version:1},
    {id:'future-id',scope:'unsupported',version:null}
  ], 'synthetic-business', 'Negocio de prueba');
  assert.match(output,/Operativo completo · 23 tablas/);
  assert.match(output,/Antiguo · Panel general parcial/);
  assert.match(output,/data-restore-backup="future-id"[^>]* disabled/);
  assert.match(output,/data-download-backup="future-id"/,'El archivo incompatible debe poder descargarse para revisión.');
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
  const button={dataset:{restoreBackup:'synthetic-backup',backupBusiness:'snapshot-business',backupBusinessName:'Negocio de la copia',backupScope:'operational',backupVersion:'2'}};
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
  vm.runInContext(sourceBetween(source, '  async function api(module,method,body){', '\n  function ensureUi') + '\nthis.callApi = api;', context);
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
    cache: {}, currentModule: 'receivables',
    FormData: class { get(name) { return values[name]; } },
    api: async (module, method, payload) => requests.push(JSON.parse(JSON.stringify({ module, method, payload }))),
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
    selectedBusinessId: '', healthRequestSample: 0,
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
  nav.append(dashboard, pipeline, future);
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

test('Soporte conserva tarjetas alineadas y estado de carga recuperable', () => {
  assert.ok(html.includes('#page-admin-support>.admin-support-queues{display:grid'));
  assert.ok(html.includes('min-height:380px;min-width:0'));
  assert.ok(html.includes('id="adminSupportTickets"'));
  assert.ok(html.includes('id="adminTrashList"'));
  assert.ok(html.includes('data-retry-support="tickets"'));
  assert.ok(html.includes('data-retry-support="trash"'));
  assert.ok(html.includes('Promise.allSettled([loadTickets(),loadTrash()])'));
});

test('Configuración inicial y sincronización siguen proporciones de los campos', () => {
  assert.ok(html.includes('id="licenseIncludeConfiguration" type="checkbox"'));
  assert.ok(html.includes('license-configuration-option{height:38px!important'));
  assert.ok(html.includes('id="adminLastSync" aria-live="polite"'));
  assert.ok(html.includes('id="adminSyncHelp"'));
  assert.ok(html.includes("platformWithoutBusiness ? 'No aplica'"));
  assert.ok(html.includes("'Sin registro todavía'"));
  assert.ok(!html.includes('id="adminLastSync" style="font-size:12px">Pendiente'));
});

test('El inicio y los módulos usan selectores de listas para forEach', () => {
  const wrong = new RegExp(String.raw`(?<!\$)\$\([^\n;]*?\)\.forEach\s*\(`);
  assert.doesNotMatch(html, wrong);
});

test('Los cobros y renovaciones interpretan miles en guaraníes sin perder ceros', () => {
  const code = sourceBetween(html, ' function parseGuaraniPayment(value) {', " $('#licensesTableBody')?.addEventListener('click',async e=>{");
  const context = vm.createContext({Number,NaN,String});
  vm.runInContext(code + '\nthis.convert=parseGuaraniPayment;', context);
  for (const [amount, expected] of [['120000',120000], ['120.000',120000], ['Gs. 120.000',120000], ['1.200.000',1200000], ['0',0], [' 1000 ',1000]]) {
    assert.equal(context.convert(amount),expected);
  }
  for (const invalid of ['', '1.5', '12,50', '1.20.000', '-100', '1.000.000.000.000']) {
    assert.ok(Number.isNaN(context.convert(invalid)), invalid + ' debe rechazarse');
  }
});

test('Las mejoras permanentes rechazan importes mal formateados', () => {
  const code=sourceBetween(html, '        const rawGuaranies=', "        if(!confirm('Confirmá que el cliente aceptó esta actualización");
  const parse=vm.runInNewContext('(amount)=>{'+code+'\nreturn parsed;}',{Number,String,Error});
  assert.equal(parse('120.000'),120000);
  assert.equal(parse('1.200.000'),1200000);
  assert.equal(parse('120000'),120000);
  assert.throws(()=>parse('1e6'),/guaraníes enteros/);
  assert.throws(()=>parse('12.50'),/guaraníes enteros/);
  assert.throws(()=>parse('0'),/importe válido/);
});

test('Administración no consulta bandeja del cliente ni duplica solicitudes en curso', () => {
  assert.ok(html.includes('if (adminDataLoadPromise) return adminDataLoadPromise;'));
  assert.ok(html.includes('Promise.allSettled([loadOverview(),loadTickets(),loadTrash(),loadPrefs(),loadLicenses()])'));
  assert.ok(!html.includes('loadTrash(),loadClientTickets(),loadPrefs()'));
  assert.ok(html.includes("if (event.detail?.isPlatformAdmin === true) {"));
});
