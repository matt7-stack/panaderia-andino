(()=> {
'use strict';
const $=id=>document.getElementById(id),auth=()=>window.PanaderiaAuth?.user,owner=()=>auth()?.isPlatformAdmin===true;
const text=(tag,value,cls='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=String(value??'');return n;};
const add=(n,...c)=>{n.append(...c);return n;};
const box=(title,note)=>add(text('article','','msops-card'),text('h4',title,'h6 mb-2'),...(note?[text('p',note,'small text-muted')]:[]));
const btn=(label,fn,primary=false)=>{const n=text('button',label,'btn btn-sm '+(primary?'btn-bakery':'btn-outline-bakery'));n.type='button';n.addEventListener('click',fn);return n;};
const input=(type='text',max=180)=>{const n=text('input','','form-control');n.type=type;if(['text','password','search'].includes(type))n.maxLength=max;return n;};
const select=(options,value='')=>{const n=text('select','','form-select');for(const [key,label] of options){const o=text('option',label);o.value=key;n.append(o);}n.value=String(value??'');return n;};
const field=(label,n)=>add(text('label','','msops-field'),text('span',label,'small'),n);
const opts=(arr,blank,label=x=>x.name)=>[['',blank],...arr.map(x=>[x.id,label(x)])];
const priority=[['low','Baja'],['normal','Normal'],['high','Alta'],['urgent','Urgente']];
const statuses=[['open','Abierta'],['in_progress','En curso'],['done','Completada'],['cancelled','Cancelada']];
const labels={name:'Nombre',business:'Negocio',active:'Activo',role:'Rol',title:'Título',kind:'Tipo',status:'Estado',state:'Estado',priority:'Prioridad',member:'Responsable',assigned_to:'Responsable',due_date:'Fecha límite',period_start:'Período',period_end:'Hasta',expected:'Importe esperado',allocated:'Pago imputado',unallocated_payments:'Pagos sin período',amount:'Importe',payment_type:'Tipo de pago',monthly_amount:'Mensualidad',annual_amount:'Anualidad',created_at:'Creado',completed_at:'Completado',paid_at:'Pagado',plan:'Plan',expires_at:'Vencimiento',valid_until:'Vigencia',first_seen_at:'Registrado',last_seen_at:'Última actividad',revoked_at:'Revocación',latest_at:'Última copia',subject:'Asunto',user_name:'Usuario',resolution_hours:'Horas de resolución',contract_reference:'Referencia contractual',billing_cycle:'Frecuencia',license_type:'Tipo de licencia',is_trial:'Prueba',signed_on:'Firma',revision:'Revisión',prospect_name:'Cliente',contracted:'Contratado',enabled:'Habilitado',module_key:'Módulo',label:'Dispositivo',ruc:'RUC',email:'Correo',phone:'Teléfono',owner_name:'Titular',action:'Acción',entity_type:'Tipo de registro',reference:'Referencia'};
const words={open:'Abierto',in_progress:'En curso',done:'Completado',cancelled:'Cancelado',resolved:'Resuelto',closed:'Cerrado',paid:'Pagado',due:'Vence hoy',overdue:'Vencido estimado',upcoming:'Próximo',review:'Revisar imputación',verified:'Checksum válido',missing:'Sin respaldo',invalid:'Checksum inválido',stale:'Copia antigua',low:'Baja',normal:'Normal',high:'Alta',urgent:'Urgente',task:'Tarea',renewal:'Renovación',active:'Activo',pending:'Pendiente',suspended:'Suspendido',expired:'Vencido',monthly:'Mensual',annual:'Anual',permanent:'Permanente',subscription:'Suscripción',draft:'Borrador',signed:'Firmado',archived:'Archivado',healthy:'Saludable',warning:'Advertencia',critical:'Crítico'};
const money=v=>'Gs. '+Number(v||0).toLocaleString('es-PY',{maximumFractionDigits:0});
function date(v){if(!v)return '—';if(/^\d{4}-\d{2}-\d{2}$/.test(String(v)))return String(v).split('-').reverse().join('/');const d=new Date(v);return Number.isFinite(d.getTime())?d.toLocaleString('es-PY',{timeZone:'America/Asuncion'}):String(v);}
function fmt(k,v){if(v==null)return '—';if(typeof v==='boolean')return v?'Sí':'No';if(/(_at|_date|_start|_end|_on|valid_until)$/.test(k))return date(v);if(/^(amount|expected|allocated|monthly_amount|annual_amount)$/.test(k))return money(v);return Object.hasOwn(words,v)?words[v]:String(v);}
function facts(row,keys=Object.keys(row)){const d=text('dl','','msops-facts');for(const k of keys){if(!Object.hasOwn(row,k)||/^(id|business_id|member_id|license_id|business_ids)$/.test(k))continue;d.append(add(text('div',''),text('dt',labels[k]||k.replaceAll('_',' ')),text('dd',fmt(k,row[k]))));}return d;}
function detail(title,rows,keys){const n=add(text('details','','msops-card'),text('summary',title+' · '+rows.length));for(const x of rows)n.append(facts(x,keys));if(!rows.length)n.append(text('p','Sin registros.','small text-muted'));return n;}
async function api(command,params={}){const u=auth();if(!owner())throw Error('Acceso reservado al administrador.');const r=await window.PanaderiaAuth.api('/api/admin/operations',{method:'POST',body:JSON.stringify({command,...params})});if(auth()!==u||!owner())throw Error('Sesión modificada.');return r;}
function form(root,fields,label,save){const f=text('form','','msops-grid'),b=text('button',label,'btn btn-bakery btn-sm'),msg=text('p','','small');b.type='submit';msg.setAttribute('role','status');f.append(...fields,b,msg);f.addEventListener('submit',async e=>{e.preventDefault();if(b.disabled||!owner())return;b.disabled=true;msg.textContent='Guardando…';try{const saved=await save();if(msg.isConnected)msg.textContent=saved===false?'No se realizaron cambios.':'Operación completada.';}catch(error){msg.textContent=error.message||'No se pudo guardar.';}finally{b.disabled=false;f.querySelectorAll('input[type=password]').forEach(n=>n.value='');}});root.append(f);return f;}
const businessSelect=(arr,v)=>select(opts(arr,'Seleccionar negocio'),v),memberSelect=(arr,v)=>select(opts(arr.filter(x=>x.active),'Administrador / sin asignar'),v);
function renderTasks(root,arr,reload){const c=box('Responsabilidades registradas','Tareas y renovaciones · últimos 250 registros.');for(const t of arr){const d=add(text('details','','msops-card'),text('summary',t.title+' · '+(words[t.status]||t.status)),facts(t,['kind','priority','member','business','due_date','completed_at']));const s=select(statuses,t.status);form(d,[field('Estado',s)],'Actualizar',async()=>{if(s.value===t.status)return false;await api('task_status',{id:t.id,revision:t.revision,status:s.value});await reload();});c.append(d);}if(!arr.length)c.append(text('p','Sin responsabilidades registradas.','small text-muted'));root.append(c);}
async function team(root,reload){
 const [data,dir]=await Promise.all([api('team'),api('directory')]);const members=data.members||[],businesses=dir.businesses||[];
 const p=box('Alcance de acceso y vigencia','Los cambios cierran las sesiones del integrante y revocan sus solicitudes pendientes. El servidor aplica el alcance en cada operación.');
 for(const m of members){const d=add(text('details','','msops-card'),text('summary',m.name+' · '+(m.scope_mode==='assigned'?'Negocios asignados':'Todos los negocios')),facts(m,['role','active']),text('p','Últimos 30 días: '+m.completed_30d+' tareas completadas · '+m.direct_30d+' operaciones directas · '+m.open_tasks+' tareas abiertas','small'));
 const mode=select([['all','Todos los negocios (según permisos)'],['assigned','Solo negocios seleccionados']],m.scope_mode);
 const list=text('select','','form-select');list.multiple=true;list.size=Math.min(8,Math.max(3,businesses.length));const saved=new Set(m.business_ids||[]);for(const b of businesses){const o=text('option',b.name);o.value=b.id;o.selected=saved.has(b.id);list.append(o);}
 const outside=[...saved].filter(id=>!businesses.some(b=>b.id===id));if(outside.length)d.append(text('p',outside.length+' asignaciones fuera de la lista actual se conservarán si mantenés el alcance restringido.','small'));
 const hours=input('number');hours.min=1;hours.max=168;hours.step=1;hours.value=m.approval_hours;hours.required=true;const password=input('password',200);password.required=true;password.autocomplete='current-password';
 const selected=field('Negocios autorizados',list);const sync=()=>{selected.hidden=mode.value!=='assigned';list.disabled=selected.hidden;};mode.addEventListener('change',sync);sync();
 form(d,[field('Alcance',mode),selected,field('Vigencia de solicitudes (horas, 1 a 168)',hours),field('Contraseña actual',password)],'Guardar alcance',async()=>{if(!confirm('¿Confirmar el alcance y cerrar las sesiones de este integrante?'))return false;const ids=mode.value==='assigned'?[...new Set([...Array.from(list.selectedOptions,o=>o.value),...outside])]:[];await api('scope_save',{memberId:m.id,mode:mode.value,businessIds:ids,approvalHours:Number(hours.value),currentPassword:password.value});await reload();});p.append(d);}
 if(!members.length)p.append(text('p','Creá integrantes desde el formulario habitual.','small text-muted'));root.append(p);
 const c=box('Asignar responsabilidad','Las tareas no cambian por sí mismas licencias ni pagos.');const title=input();title.required=true;const kind=select([['task','Tarea'],['renewal','Renovación programada']],'task'),member=memberSelect(members),business=businessSelect(businesses),prio=select(priority,'normal'),due=input('date');
 form(c,[field('Responsabilidad',title),field('Tipo',kind),field('Responsable',member),field('Negocio',business),field('Prioridad',prio),field('Fecha límite',due)],'Crear tarea',async()=>{await api('task_create',{title:title.value,kind:kind.value,memberId:member.value,businessId:business.value,priority:prio.value,dueDate:due.value});await reload();});root.append(c);renderTasks(root,data.tasks||[],reload);
}
async function billing(root,reload){
 const [data,dir,work]=await Promise.all([api('billing'),api('directory'),api('team')]);const t=data.totals||{},p=box('Control de mensualidades','Estimación de los últimos tres meses de licencias mensuales activas usando su importe actual. No es una factura ni deuda confirmada; excluye pruebas, anualidades y licencias permanentes.');const k=text('div','','msops-grid');for(const [n,v] of [['Proyección mensual',money(t.monthly_projection)],['Cobrado imputado del mes',money(t.allocated_current)],['Vencido estimado',money(t.estimated_overdue)],['Períodos a revisar',t.review_count||0]])k.append(add(text('div','','msops-card'),text('small',n),text('h5',v,'mb-0')));p.append(k);
 const filter=select([['all','Todos los estados'],['overdue','Vencidos estimados'],['due','Vencen hoy'],['upcoming','Próximos'],['review','Revisar pagos'],['paid','Pagados']],'all'),search=input('search',120),list=text('div','');search.placeholder='Buscar negocio';
 function render(){list.replaceChildren();const rows=(data.items||[]).filter(x=>(filter.value==='all'||x.state===filter.value)&&String(x.business).toLowerCase().includes(search.value.trim().toLowerCase()));for(const x of rows.slice(0,250))list.append(facts(x,['business','period_start','due_date','expected','allocated','state','unallocated_payments']));if(!rows.length)list.append(text('p','Sin períodos para este filtro.','small'));if(rows.length>250||Number(t.rows)>1500)list.append(text('p','Vista limitada a registros recientes. Refiná la búsqueda.','small'));}
 search.addEventListener('input',render);filter.addEventListener('change',render);p.append(add(text('div','','msops-grid'),field('Estado',filter),field('Negocio',search)),list);render();root.append(p);
 const c=box('Programar renovación','Genera una tarea y recordatorios; no cobra ni renueva automáticamente.');const b=businessSelect(dir.businesses||[]),m=memberSelect(work.members||[]),d=input('date');b.required=true;d.required=true;form(c,[field('Negocio',b),field('Responsable',m),field('Fecha prevista',d)],'Programar renovación',async()=>{await api('task_create',{title:('Gestionar renovación: '+b.selectedOptions[0].textContent).slice(0,180),kind:'renewal',businessId:b.value,memberId:m.value,priority:'normal',dueDate:d.value});await reload();});root.append(c);renderTasks(root,(work.tasks||[]).filter(x=>x.kind==='renewal'),reload);
}

/* Business directory uses the existing owner-only list and RPC; never switches into a client account. */
// BEGIN OWNER_BUSINESS_DIRECTORY
const directoryTabs=[
 ['summary','Resumen',[]],
 ['licenses','Licencia',['licenses']],
 ['users','Usuarios',['users','devices','sessions']],
 ['addons','Módulos',['addons']],
 ['payments','Pagos',['payments']],
 ['contracts','Contratos',['contracts','quotes']],
 ['history','Actividad',['history']],
 ['tickets','Soporte',['tickets']]
];
const directoryFields={licenses:['plan','status','license_type','billing_cycle','monthly_amount','annual_amount','expires_at','is_trial','contract_reference'],users:['name','role','active','last_seen_at'],payments:['amount','payment_type','paid_at','period_start','period_end','reference'],contracts:['title','status','signed_on','revision'],quotes:['prospect_name','status','valid_until','monthly_amount'],addons:['title','module_key','contracted','enabled','status'],devices:['label','user_name','last_seen_at','revoked_at'],sessions:['label','user_name','last_seen_at','expires_at'],tickets:['subject','status','priority','assigned_to','created_at'],history:['action','entity_type','created_at']};
const directoryTitles={licenses:'Licencias',users:'Usuarios',payments:'Pagos de licencia',contracts:'Contratos vinculados',quotes:'Cotizaciones',addons:'Complementos',devices:'Dispositivos',sessions:'Sesiones activas',tickets:'Soporte',history:'Actividad reciente'};
function directoryNumbers(b){
 const value=k=>b[k]==null||b[k]===''||!Number.isFinite(Number(b[k]))?null:Number(b[k]);
 const income=value('recorded_income'),expenses=value('recorded_expenses');
 return {income,expenses,balance:income===null||expenses===null?null:income-expenses,users:value('active_user_count')};
}
function directorySelection(rows,selected){return rows.find(b=>String(b.id)===String(selected))||null;}
function directoryLicenseState(b){return !b.license_status?'Sin licencia':b.license_is_trial===true?'Prueba · '+(words[b.license_status]||b.license_status):words[b.license_status]||b.license_status;}
// END OWNER_BUSINESS_DIRECTORY
const directory={host:null,table:null,list:null,profile:null,toggle:null,rows:[],selected:null,tab:'summary',detail:null,sequence:0,user:null,tableMode:false,autoSelected:false};
const businessPage=()=>$('page-admin-panaderias');
function canViewDirectory(){return owner()&&document.body.classList.contains('platform-admin');}
function directoryActive(){return canViewDirectory()&&businessPage()?.classList.contains('active');}
function directoryAction(id,attribute){
 if(!directoryActive()||!directorySelection(directory.rows,id))return false;
 const tbody=$('businessesTableBody');
 const original=Array.from(tbody?.querySelectorAll('['+attribute+']')||[]).find(n=>n.getAttribute(attribute)===String(id));
 if(!original||original.disabled)return false;
 original.click();return true;
}
function directoryActions(b){
 const result=text('div','','msbd-actions');
 const actions=[['Abrir negocio','data-open-business',true],['Editar negocio','data-edit-business'],[(b.license_is_trial===true||b.license_mode==='trial')?'Convertir prueba':'Activar licencia','data-activate-business-license'],['Prueba gratuita','data-activate-business-trial'],['Actualizar licencia','data-update-business-license'],['Configurar módulos','data-configure-business'],['Ver cargos','data-manage-business-charges'],[b.active?'Desactivar':'Reactivar','data-toggle-business'],['Enviar a papelera','data-permanent-delete-business']];
 for(const [label,attribute,primary] of actions){
  if(!Array.from($('businessesTableBody')?.querySelectorAll('['+attribute+']')||[]).some(n=>n.getAttribute(attribute)===String(b.id)))continue;
  const action=btn(label,()=>{if(!directoryAction(b.id,attribute))window.alert('Actualizá la lista de negocios antes de continuar.');},primary);action.prepend(directoryIcon(({'data-open-business':'box-arrow-up-right','data-edit-business':'pencil','data-activate-business-license':'key','data-activate-business-trial':'clock-history','data-update-business-license':'patch-check','data-configure-business':'layers','data-manage-business-charges':'receipt','data-toggle-business':'pause-circle','data-permanent-delete-business':'trash'})[attribute]||'gear'));if(attribute==='data-permanent-delete-business')action.classList.add('msbd-danger');result.append(action);
 }
 return result;
}
function directoryIcon(name){const i=text('i','','bi bi-'+name);i.setAttribute('aria-hidden','true');return i;}
function directoryStat(label,value,kind){return add(text('article','','msbd-stat '+kind),directoryIcon(({income:'bar-chart-line',expense:'graph-down-arrow',balance:'wallet2',users:'people'})[kind]||'info-circle'),text('strong',value),text('small',label));}
function directoryCard(title,icon){const card=box(title);card.querySelector('h4')?.prepend(directoryIcon(icon));return card;}
function directoryMovementCard(n){const card=directoryCard('Movimientos del negocio','bar-chart-line');card.classList.add('msbd-movement-card');card.append(text('p','Totales de los registros disponibles','msbd-muted'));const amounts=[['Ingresos',n.income,'income'],['Gastos',n.expenses,'expense']];const scale=Math.max(1,...amounts.map(x=>Math.abs(x[1]??0)));for(const [label,value,kind] of amounts){const track=text('div','','msbd-bar-track'),fill=text('span','','msbd-bar-fill '+kind);fill.style.width=value===null?'0%':Math.min(100,Math.abs(value)/scale*100)+'%';track.setAttribute('aria-hidden','true');track.append(fill);card.append(add(text('div','','msbd-bar-row'),add(text('div','','msbd-bar-label'),text('span',label),text('strong',value===null?'No disponible':money(value))),track));}return card;}
function directoryRecords(key,rows){
 const card=box(directoryTitles[key]||key,rows.length?'Registros disponibles: '+rows.length:'Sin registros.');
 for(const row of rows)card.append(facts(row,directoryFields[key]||[]));
 return card;
}
async function directoryContractLink(root,b,seq){
 try{
  const result=await api('contracts');
  if(!directoryActive()||seq!==directory.sequence||directory.selected!==String(b.id)||directory.tab!=='contracts'||!root.isConnected)return;
  const available=(result.contracts||[]).filter(c=>!c.business_id);
  const card=box('Vincular contrato existente','Elegí el contrato correcto y confirmá con tu contraseña.');
  const choice=select(opts(available,'Seleccionar contrato',x=>x.title+' · '+x.client_name)),pass=input('password',200);choice.required=true;pass.required=true;pass.autocomplete='current-password';
  form(card,[field('Contrato sin vínculo',choice),field('Contraseña actual',pass)],'Vincular',async()=>{if(!directoryActive()||seq!==directory.sequence||directory.selected!==String(b.id)||directory.tab!=='contracts')throw Error('La ficha cambió. Volvé a seleccionarla.');if(!confirm('¿Vincular este contrato al negocio seleccionado?'))return;await api('contract_link',{contractId:choice.value,businessId:b.id,currentPassword:pass.value});if(directory.selected===String(b.id))await directoryLoad(b);});root.append(card);
 }catch(e){if(seq===directory.sequence&&directory.tab==='contracts'&&root.isConnected)root.append(text('p',e.message,'small text-muted'));}
}
function directoryProfile(){
 if(!directory.profile)return;
 const root=directory.profile,b=directorySelection(directory.rows,directory.selected);root.replaceChildren();
 if(!canViewDirectory())return;
 if(!b){root.append(add(text('div','','msbd-placeholder'),text('h3','Ficha del negocio'),text('p','Seleccioná un negocio para consultar su información y gestionar sus servicios.','text-muted small')));return;}
 const heading=add(text('div','','msbd-heading'),text('span',String(b.name||'N').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase(),'msbd-avatar'),add(text('div','','msbd-title'),text('small','FICHA DEL NEGOCIO'),text('h2',b.name||'Negocio'),text('p',[b.ruc?'RUC '+b.ruc:'',b.owner_name||''].filter(Boolean).join(' · '),'small')),text('span',b.active?'Activo':'Desactivado','msbd-state '+(b.active?'is-active':'is-inactive')),btn('Cerrar',()=>{directory.selected=null;directory.detail=null;directory.sequence++;directoryDraw();}));
 root.append(heading);
 const tabs=text('div','','msbd-tabs');tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','Apartados de la ficha');
 for(const [key,label] of directoryTabs){const n=btn(label,()=>{directory.tab=key;directoryProfile();directory.profile.querySelector('[data-profile-tab="'+key+'"]')?.focus({preventScroll:true});});n.prepend(directoryIcon(({summary:'grid',licenses:'patch-check',users:'people',addons:'layers',payments:'credit-card',contracts:'file-earmark-text',history:'clock-history',tickets:'headset'})[key]||'folder'));n.dataset.profileTab=key;n.setAttribute('role','tab');n.setAttribute('aria-selected',String(directory.tab===key));n.setAttribute('aria-controls','msbd-profile-content');n.tabIndex=directory.tab===key?0:-1;tabs.append(n);}
 tabs.addEventListener('keydown',e=>{const keys=directoryTabs.map(x=>x[0]);let i=keys.indexOf(directory.tab);if(e.key==='ArrowRight')i=(i+1)%keys.length;else if(e.key==='ArrowLeft')i=(i+keys.length-1)%keys.length;else if(e.key==='Home')i=0;else if(e.key==='End')i=keys.length-1;else return;e.preventDefault();directory.tab=keys[i];directoryProfile();directory.profile.querySelector('[data-profile-tab="'+directory.tab+'"]')?.focus();});
 root.append(tabs);
 const content=text('div','','msbd-content');content.id='msbd-profile-content';content.setAttribute('role','tabpanel');content.setAttribute('aria-label',directoryTabs.find(t=>t[0]===directory.tab)?.[1]||'Resumen');root.append(content);
 const d=directory.detail;
 if(directory.tab==='summary'){
  const n=directoryNumbers(b),show=v=>v===null?'No disponible':money(v);
  content.append(add(text('div','','msbd-kpis'),directoryStat('Ingresos registrados',show(n.income),'income'),directoryStat('Gastos registrados',show(n.expenses),'expense'),directoryStat('Beneficio registrado',show(n.balance),'balance'),directoryStat('Usuarios activos',n.users??'—','users')));
  content.append(text('p','Totales de los registros generales disponibles; no son cifras del mes ni incluyen necesariamente todas las sucursales.','msbd-data-note'));
  const grid=text('div','','msbd-summary-grid'),license=directoryCard('Licencia y plan','patch-check');
  license.append(facts({plan:b.license_plan_key?({basic:'Básico',professional:'Profesional',enterprise:'Empresa'}[b.license_plan_key]||b.license_plan_key):'Sin asignar',status:directoryLicenseState(b),expires_at:b.license_expires_at??null},['plan','status','expires_at']));
  if(Array.isArray(d?.addons)){const modules=d.addons.filter(x=>x.contracted===true&&x.enabled===true);const chips=text('div','','msbd-chips');for(const module of modules)chips.append(text('span',module.title||module.module_key,'msbd-chip'));license.append(text('small','Módulos activos','msbd-muted'),modules.length?chips:text('p','Sin complementos activos','msbd-muted'));}
  const quick=directoryCard('Acciones rápidas','lightning-charge');quick.append(directoryActions(b));
  const business=directoryCard('Información del negocio','info-circle');business.append(facts({...b,...(d?.business||{})},['ruc','phone','email','address','owner_name','created_at','last_seen_at']));
  grid.append(license,quick,directoryMovementCard(n),business);content.append(grid);
  if(d?.error)content.append(text('p',d.error,'small text-danger'),btn('Reintentar',()=>directoryLoad(b)));
  else if(!d)content.append(text('p','Consultando datos relacionados…','small text-muted'));
 }else{
  if(!d){content.append(text('p','Consultando datos relacionados…','small text-muted'));return;}
  if(d.error){content.append(text('p',d.error,'small text-danger'),btn('Reintentar',()=>directoryLoad(b)));return;}
  const selected=directoryTabs.find(t=>t[0]===directory.tab);
  for(const key of selected?.[2]||[])content.append(directoryRecords(key,Array.isArray(d[key])?d[key]:[]));
  if(directory.tab==='contracts')directoryContractLink(content,b,directory.sequence);
 }
}
function directoryDraw(){
 if(!directory.host)return;
 directory.host.hidden=!canViewDirectory()||directory.tableMode;directory.table.hidden=canViewDirectory()&&!directory.tableMode;
 directory.toggle.textContent=directory.tableMode?'Vista de fichas':'Vista de tabla';
 directory.list.replaceChildren();
 if(!canViewDirectory())return;
 const rows=directory.rows;
 if(!rows.length)directory.list.append(text('p','No hay negocios para los filtros seleccionados.','small text-muted'));
 for(const b of rows){
  const chosen=String(b.id)===directory.selected,n=btn('',()=>directoryOpen(b,true));n.className='msbd-list-item'+(chosen?' is-selected':'');n.setAttribute('aria-pressed',String(chosen));
  n.append(text('span',String(b.name||'N').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase(),'msbd-list-avatar'),add(text('span','','msbd-list-label'),text('strong',b.name||'Negocio'),text('small',directoryLicenseState(b)),text('small',b.ruc?'RUC '+b.ruc:(b.slug||''))),text('span',b.active?'Activo':'Inactivo','msbd-state '+(b.active?'is-active':'is-inactive')),directoryIcon('chevron-right'));
  directory.list.append(n);
 }
 directoryProfile();
}
async function directoryLoad(b){
 if(!directoryActive()||directory.selected!==String(b.id))return;
 const seq=++directory.sequence,user=auth(),id=String(b.id);directory.detail=null;directoryProfile();
 try{const d=await api('business',{businessId:id});if(seq!==directory.sequence||user!==auth()||!directoryActive()||directory.selected!==id)return;if(String(d?.business?.id)!==id)throw Error('El servidor no confirmó el negocio seleccionado.');directory.detail=d;directoryProfile();}
 catch(e){if(seq===directory.sequence&&user===auth()&&directoryActive()&&directory.selected===id){directory.detail={error:e.message||'No se pudo cargar la ficha.'};directoryProfile();}}
}
function directoryOpen(b,scroll=false){
 if(!directoryActive()||!directorySelection(directory.rows,b.id))return false;
 directory.selected=String(b.id);directory.tab='summary';directory.detail=null;directory.tableMode=false;directoryDraw();directoryLoad(b);
 if(scroll&&window.matchMedia('(max-width:1100px)').matches)directory.profile.scrollIntoView({block:'start',behavior:'auto'});
 return true;
}
function directoryMount(){
 if(directory.host)return true;
 const table=$('businessesTableBody')?.closest('.table-responsive');if(!table)return false;
 directory.table=table;
 directory.host=text('div','','msbd-layout');directory.host.id='msBusinessDirectory';directory.host.hidden=true;
 directory.list=text('div','','msbd-list');directory.profile=text('section','','msbd-profile');
 directory.profile.setAttribute('aria-label','Ficha integral del negocio');
 directory.host.append(directory.list,directory.profile);
 directory.toggle=btn('Vista de tabla',()=>{if(!directoryActive())return;directory.tableMode=!directory.tableMode;directoryDraw();});directory.toggle.id='msBusinessViewToggle';directory.toggle.hidden=true;
 const bar=$('businessSearch')?.closest('.filter-bar');if(bar)bar.append(directory.toggle);else table.before(directory.toggle);
 table.before(directory.host);
 const panel=table.closest('article.panel'),page=businessPage(),heading=panel?.querySelector('.panel-heading'),wizard=$('businessWizardEntry');
 if(panel&&page&&wizard&&panel.parentElement===page){panel.classList.add('msbd-directory-panel');page.querySelector('.page-heading')?.after(panel);const more=add(text('details','','panel msbd-more'),add(text('summary',''),directoryIcon('grid-3x3-gap'),text('span','Herramientas adicionales y resumen general')));panel.after(more);for(const section of [wizard,$('adminBusinessOverview'),page.querySelector('[data-admin-ops="business"]')])if(section)more.append(section);}
 if(heading&&$('addBusinessButton')){const create=btn('Nuevo negocio',()=>{if(directoryActive())$('addBusinessButton')?.click();},true);create.classList.add('msbd-create');create.prepend(directoryIcon('plus-lg'));heading.append(create);heading.querySelector('h3')?.prepend(directoryIcon('shop-window'));}
 return true;
}
function directorySync(rows){
 if(!canViewDirectory()||!directoryMount())return;
 directory.user=auth();directory.rows=Array.isArray(rows)?rows.slice():[];directory.toggle.hidden=false;
 if(!directorySelection(directory.rows,directory.selected)){directory.selected=null;directory.detail=null;directory.sequence++;}
 if(directoryActive()&&!directory.autoSelected&&!directory.tableMode&&directory.rows.length){directory.autoSelected=true;if(window.matchMedia('(min-width:1101px)').matches){directory.selected=String(directory.rows[0].id);directory.tab='summary';}}
 directoryDraw();
 if(directoryActive()&&directory.selected&&directory.detail==null)directoryLoad(directorySelection(directory.rows,directory.selected));
}
function directoryClear(){
 directory.sequence++;directory.rows=[];directory.selected=null;directory.detail=null;directory.user=null;directory.autoSelected=false;
 if(directory.host){directory.host.hidden=true;directory.list.replaceChildren();directory.profile.replaceChildren();directory.table.hidden=false;directory.toggle.hidden=true;}
}
function directoryError(){
 directoryClear();
}
function directoryNavigation(){
 if(!directoryActive()){directory.sequence++;directory.selected=null;directory.detail=null;directory.autoSelected=false;if(directory.profile)directory.profile.replaceChildren();return;}
 if(directoryMount()&&directory.user!==auth())$('refreshBusinessesButton')?.click();
 else if(directory.rows.length)directorySync(directory.rows);
}
window.MattsystemBusinessDirectory={render:directorySync,open:b=>directory.tableMode?false:directoryOpen(b,true),error:directoryError};

async function business(root){
 const dir=await api('directory'),p=box('Ficha integral','Consultá datos vinculados sin entrar al espacio operativo del cliente.');const b=businessSelect(dir.businesses||[]),out=text('div','','msops-stack');let seq=0;
 async function load(id){const s=++seq;out.replaceChildren(text('p','Consultando…','small'));try{const d=await api('business',{businessId:id});if(seq!==s)return;out.replaceChildren(facts(d.business||{}));const sections=[['licenses','Licencias',['plan','status','license_type','billing_cycle','monthly_amount','annual_amount','expires_at','is_trial','contract_reference']],['users','Usuarios',['name','role','active','last_seen_at']],['payments','Pagos',['amount','payment_type','paid_at','period_start','period_end','reference']],['contracts','Contratos vinculados',['title','status','signed_on','revision']],['quotes','Cotizaciones',['prospect_name','status','valid_until','monthly_amount']],['addons','Complementos',['title','module_key','contracted','enabled','status']],['devices','Dispositivos de licencia',['label','user_name','last_seen_at','revoked_at']],['sessions','Sesiones personales activas',['label','user_name','last_seen_at','expires_at']],['tickets','Soporte',['subject','status','priority','assigned_to','created_at']],['history','Historial reciente',['action','entity_type','created_at']]];for(const [key,title,keys] of sections)out.append(detail(title,d[key]||[],keys));const r=await api('contracts');if(seq!==s)return;const c=box('Vincular contrato existente','Seleccioná explícitamente el contrato correcto. No se vinculan documentos por coincidencia de nombre.'),choice=select(opts((r.contracts||[]).filter(x=>!x.business_id),'Seleccionar contrato',x=>x.title+' · '+x.client_name)),pass=input('password',200);choice.required=true;pass.required=true;pass.autocomplete='current-password';form(c,[field('Contrato sin vínculo',choice),field('Contraseña actual',pass)],'Vincular',async()=>{if(!confirm('¿Vincular el contrato al negocio seleccionado?'))return;await api('contract_link',{contractId:choice.value,businessId:id,currentPassword:pass.value});await load(id);});out.append(c);}catch(e){if(seq===s)out.replaceChildren(text('p',e.message,'small'));}}
 b.addEventListener('change',()=>{if(b.value)load(b.value);else{seq++;out.replaceChildren();}});p.append(field('Negocio',b),out);root.append(p);
}
async function support(root,reload){
 const [data,team]=await Promise.all([api('support'),api('team')]);const c=box('Prioridad y responsables','Resolución medida desde esta actualización. No se inventan fechas históricas.');c.append(text('p','Resoluciones medidas en 30 días: '+(data.metrics?.resolved_measured||0)+' · promedio: '+(data.metrics?.average_hours==null?'Sin mediciones':data.metrics.average_hours+' h'),'small'));
 const filter=select([['all','Todas'],['open','Abiertas'],['in_progress','En proceso'],['resolved','Resueltas'],['closed','Cerradas']],'all'),out=text('div','');function render(){out.replaceChildren();for(const t of (data.tickets||[]).filter(x=>filter.value==='all'||x.status===filter.value)){const d=add(text('details','','msops-card'),text('summary',t.subject+' · '+(words[t.priority]||t.priority)),facts(t,['business','status','assigned_to','created_at','resolution_hours']));const m=memberSelect(team.members||[],t.member_id),p=select(priority,t.priority);form(d,[field('Responsable',m),field('Prioridad',p)],'Guardar asignación',async()=>{await api('support_assign',{ticketId:t.id,memberId:m.value,priority:p.value});await reload();});out.append(d);}if(!out.children.length)out.append(text('p','Sin solicitudes.','small'));}filter.addEventListener('change',render);c.append(field('Estado',filter),out);render();root.append(c);
 const p=box('Respuestas predeterminadas','Copiá una plantilla y revisala antes de enviarla desde la bandeja habitual.');for(const t of data.templates||[]){const d=add(text('details','','msops-card'),text('summary',t.title),text('p',t.message,'small'));d.append(btn('Copiar respuesta',async e=>{const b=e.currentTarget;try{await navigator.clipboard.writeText(t.message);b.textContent='Copiado';}catch(_){const x=text('textarea','','form-control');x.value=t.message;x.readOnly=true;d.append(x);x.select();}}),btn('Eliminar plantilla',async e=>{if(!confirm('¿Eliminar esta plantilla?'))return;const b=e.currentTarget;b.disabled=true;try{await api('template_delete',{id:t.id});await reload();}catch(err){d.append(text('p',err.message,'small'));b.disabled=false;}}));p.append(d);}
 const title=input('text',100),message=text('textarea','','form-control');title.required=true;message.required=true;message.maxLength=1500;form(p,[field('Nombre',title),field('Respuesta',message)],'Guardar plantilla',async()=>{await api('template_create',{title:title.value,message:message.value});await reload();});root.append(p);
}
async function security(root){const d=await api('security'),p=box('Registro de sesiones','Las nuevas sesiones de administración generan una notificación. Las sesiones antiguas aparecen al reconectarse.');p.append(text('p','Intentos fallidos o bloqueados (24 h): '+d.failed_24h,'small'),detail('Sesiones de los últimos 30 días',d.sessions||[],['label','first_seen_at','last_seen_at','expires_at','revoked_at']));root.append(p);}
async function health(root){const d=await api('health'),p=box('Comprobación preventiva','Última copia de cada negocio activo. Verificación de solo lectura.');p.append(text('p','Último diagnóstico: '+date(d.daily_check?.at)+' · '+fmt('status',d.daily_check?.status),'small'),text('p','Eventos de error en 24 h: '+d.errors_24h,'small'),text('p',d.backup_check_note,'small text-muted'));for(const b of d.backups||[])p.append(facts(b,['name','latest_at','status']));if(!d.backups?.length)p.append(text('p','Sin negocios activos para comprobar.','small'));root.append(p);}
const pages=[['administracion','Administrador'],['admin-panaderias','Negocios'],['admin-usuarios','Usuarios y permisos'],['admin-equipo','Equipo de trabajo'],['admin-licencias','Licencias'],['admin-cotizador','Cotizador'],['admin-precios','Catálogo de precios'],['admin-commercial','Seguimiento de ventas'],['admin-contracts','Contratos'],['admin-support','Soporte'],['seguridad','Centro de seguridad'],['admin-notificaciones','Notificaciones'],['admin-centro','Centro de gestión'],['reportes-globales','Estadísticas'],['admin-version-published','Nube']];
function prefKey(){return owner()?'ms-admin-layout-'+auth().id:null;}
function prefs(){try{const p=JSON.parse(localStorage.getItem(prefKey())||'{}');return p&&typeof p==='object'&&!Array.isArray(p)?p:{};}catch(_){return{};}}
function store(p){if(!owner())return;try{localStorage.setItem(prefKey(),JSON.stringify(p));}catch(_){}syncCompact();}
function syncCompact(){const state=owner()&&prefs().compact===true;if(document.body.classList.contains('ms-admin-compact')!==state)document.body.classList.toggle('ms-admin-compact',state);}
function navigate(page){if(!owner()||!pages.some(x=>x[0]===page))return;document.querySelector('.nav-menu [data-page-link="'+page+'"]')?.click();}
function favorites(p){return Array.isArray(p.favorites)?p.favorites.filter(x=>pages.some(a=>a[0]===x)):[];}
function personal(root){
 const c=box('Tus preferencias','Guardadas en este navegador y esta cuenta. Ctrl/⌘ + K abre el buscador de apartados.'),search=input('search',100),list=text('div','','msops-stack'),fav=text('div','','msops-actions'),compact=input('checkbox');compact.checked=prefs().compact===true;compact.addEventListener('change',()=>store({...prefs(),compact:compact.checked}));search.placeholder='Buscar apartado';
 function render(){list.replaceChildren();const q=search.value.toLowerCase().trim(),f=favorites(prefs());fav.replaceChildren(...f.map(k=>btn(pages.find(x=>x[0]===k)[1],()=>navigate(k))));if(!f.length)fav.append(text('small','Sin favoritos.'));for(const [k,n] of pages.filter(([,n])=>n.toLowerCase().includes(q)))list.append(add(text('div','','msops-actions'),btn(n,()=>navigate(k)),btn(f.includes(k)?'Quitar favorito':'Marcar favorito',()=>{const set=new Set(favorites(prefs()));if(set.has(k))set.delete(k);else set.add(k);store({...prefs(),favorites:[...set]});render();})));}search.addEventListener('input',render);c.append(text('strong','Favoritos','small'),fav,field('Menú compacto',compact),field('Buscar apartado',search),list);root.append(c);render();
}
const renderers={team,billing,business,support,security,health,personal},panels=new Map();let previous=null;
async function refresh(key){const p=panels.get(key);if(!p||!owner())return;const seq=++p.seq,u=auth(),staging=text('div','','msops-stack');p.content.replaceChildren(text('p','Consultando…','small text-muted'));try{await renderers[key](staging,()=>refresh(key));if(seq!==p.seq||auth()!==u||!owner())return;p.content.replaceChildren(...staging.childNodes);}catch(e){if(seq===p.seq&&auth()===u&&owner())p.content.replaceChildren(text('p',e.message||'No se pudo cargar.','small'),btn('Reintentar',()=>refresh(key)));}}
function mount(key,page,title){const target=$('page-'+page);if(!target||panels.has(key))return;const n=add(text('details','','panel ms-admin-ops mt-3'),text('summary',title));n.hidden=true;n.dataset.adminOps=key;const content=text('div','','msops-stack');n.append(add(text('div','','msops-actions'),btn('Actualizar',()=>refresh(key))),content);const h=target.querySelector('.ms-ref-security-routes')||target.querySelector('.page-heading');if(h)h.after(n);else target.prepend(n);panels.set(key,{node:n,content,seq:0});n.addEventListener('toggle',()=>{if(n.open&&owner())refresh(key);});}
function sync(){const u=owner()?auth():null;if(u!==previous){directoryClear();previous=u;for(const p of panels.values()){p.seq++;p.node.open=false;p.content.replaceChildren();}}for(const p of panels.values())p.node.hidden=!u;syncCompact();}
function boot(){if(document.getElementById('ms-admin-ops-style'))return;const style=text('style',`

.msbd-layout{display:grid;grid-template-columns:minmax(210px,30%) minmax(0,1fr);gap:14px;align-items:start;min-width:0;margin:12px 0}
.msbd-layout[hidden],#msBusinessViewToggle[hidden],body:not(.platform-admin) .msbd-layout,body:not(.platform-admin) #msBusinessViewToggle{display:none!important}
#page-admin-panaderias .table-responsive[hidden]{display:none!important}
.msbd-list{display:grid;gap:8px;min-width:0;max-height:72vh;overflow:auto;padding:1px}
.msbd-list-item{display:flex;align-items:center;gap:9px;text-align:left;width:100%;min-width:0;padding:11px;border:1px solid var(--line,#dce5ed);background:var(--surface,var(--cream-50,#fff));color:inherit;border-radius:11px;min-height:72px;cursor:pointer}
.msbd-list-item:hover,.msbd-list-item.is-selected{border-color:#0f8c88;background:rgba(20,184,166,.09)}
.msbd-list-avatar,.msbd-avatar{display:grid;place-items:center;background:#114c5c;color:#fff;border-radius:10px;font-weight:800;flex-shrink:0;width:38px;height:38px}
.msbd-list-label,.msbd-title{flex:1;min-width:0;overflow-wrap:anywhere}.msbd-list-label strong,.msbd-list-label small{display:block}.msbd-list-label strong{font-size:.85rem}.msbd-list-label small{font-size:.72rem;opacity:.78;margin-top:3px}
.msbd-state{font-size:.68rem;font-weight:750;padding:4px 7px;border-radius:99px;background:#64748b24;white-space:nowrap}.msbd-state.is-active{background:#16a34a18;color:#16803f}.msbd-state.is-inactive{color:inherit}
html[data-mattsystem-theme="dark"] .msbd-state.is-active{color:#86efac}
.msbd-profile{min-width:0;overflow-wrap:anywhere;border:1px solid var(--line,#dce5ed);background:var(--surface,var(--cream-50,#fff));border-radius:14px;overflow:hidden;scroll-margin-top:85px}
.msbd-placeholder{padding:28px;text-align:center}.msbd-placeholder h3{font-size:1rem}
.msbd-heading{padding:17px;display:flex;align-items:center;gap:12px;background:linear-gradient(110deg,rgba(15,118,110,.07),rgba(20,184,166,.18));border-bottom:1px solid var(--line,#dce5ed);flex-wrap:wrap}
.msbd-avatar{width:60px;height:60px;font-size:21px}.msbd-title small{font-size:.67rem;letter-spacing:.08em;opacity:.8}.msbd-title h2{font-size:clamp(17px,2vw,24px);margin:2px 0 3px}.msbd-title p{margin:0}
.msbd-tabs{display:flex;flex-wrap:wrap;gap:5px;padding:10px;border-bottom:1px solid var(--line,#dce5ed);background:var(--surface,var(--cream-50,#fff))}
.msbd-tabs button{min-height:40px;flex:1 0 auto;font-size:.75rem;white-space:nowrap}
.msbd-tabs button[aria-selected="true"]{background:#0f766e!important;color:white!important;border-color:#0f766e!important}
.msbd-content{padding:12px;min-width:0}
.msbd-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,132px),1fr));gap:8px;margin-bottom:9px}
.msbd-stat{border:1px solid var(--line,#dce5ed);border-radius:10px;padding:12px;min-width:0;display:grid;gap:5px}.msbd-stat small{font-size:.72rem}.msbd-stat strong{font-size:clamp(.85rem,1.35vw,1.05rem);overflow-wrap:anywhere}
.msbd-stat.income{background:rgba(22,163,74,.08)}.msbd-stat.expense{background:rgba(220,38,38,.07)}.msbd-stat.balance{background:rgba(124,58,237,.07)}.msbd-stat.users{background:rgba(37,99,235,.08)}
.msbd-summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr));gap:9px}
.msbd-actions{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr));gap:7px}.msbd-actions button{min-height:40px;white-space:normal;overflow-wrap:anywhere}
@media(max-width:1100px){.msbd-layout{grid-template-columns:minmax(0,1fr)}.msbd-list{max-height:360px;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr))}.msbd-profile{width:100%}}
@media(max-width:767px){.msbd-layout{gap:10px}.msbd-list{max-height:320px;grid-template-columns:minmax(0,1fr)}.msbd-list-item{min-height:64px}.msbd-heading{padding:12px;gap:8px}.msbd-avatar{width:42px;height:42px;font-size:15px}.msbd-content{padding:9px}.msbd-tabs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.msbd-tabs button,.msbd-actions button,.msbd-heading button{min-height:44px}.msbd-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}.msbd-stat{padding:10px}.msbd-summary-grid{grid-template-columns:minmax(0,1fr)}}
@media(max-width:350px){.msbd-kpis{grid-template-columns:minmax(0,1fr)}.msbd-list-item{flex-wrap:wrap}.msbd-heading .msbd-title{flex-basis:60%}}

.ms-admin-ops{min-width:0;padding:13px;margin:12px 0;overflow-wrap:anywhere}
.ms-admin-ops[hidden],.ms-admin-ops [hidden],body:not(.platform-admin) .ms-admin-ops{display:none!important}
.ms-admin-ops>summary,.msops-card>summary{cursor:pointer;font-weight:700;font-size:.95rem}
.ms-ops-card{min-width:0}
.msops-card{border:1px solid var(--line,#94a3b866);border-radius:10px;padding:11px;margin:5px 0;min-width:0;overflow-wrap:anywhere}
.msops-stack{display:grid;gap:8px;min-width:0}
.msops-grid,.msops-facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,165px),1fr));gap:9px;min-width:0}
.msops-grid{align-items:end;margin:8px 0}
.msops-grid>p{grid-column:1/-1;margin:0}
.msops-grid>button{justify-self:start}
.msops-field{display:grid;gap:4px;min-width:0;font-weight:600}
.msops-field input,.msops-field textarea,.msops-field select{max-width:100%;min-width:0;font-size:.86rem}
.msops-field input[type=checkbox]{width:18px;height:18px}
.msops-facts{padding:8px 0;border-bottom:1px solid var(--line,#94a3b844);font-size:.82rem;margin:7px 0}
.msops-facts dt{font-weight:500;opacity:.8}.msops-facts dd{margin:0;font-weight:600}
.msops-actions{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:7px 0}
body.platform-admin.ms-admin-compact .nav-link.admin-only-menu{padding-top:6px!important;padding-bottom:6px!important;min-height:32px!important;font-size:12px!important}
@media(max-width:600px){.ms-admin-ops{padding:10px}.msops-card{padding:9px}.msops-grid{grid-template-columns:1fr}.msops-facts{grid-template-columns:repeat(2,minmax(0,1fr))}}

/* Visual reference: navy navigation, turquoise selection, compact business directory. */
html body.platform-admin .app-shell .sidebar{background:linear-gradient(160deg,#08283b,#061b2a 85%)!important}
html body.platform-admin .sidebar .nav-menu a.nav-link.active{background:linear-gradient(100deg,#087b78,#079e9f)!important;color:#fff!important;border-left-color:#5eead4!important}
html body.platform-admin .sidebar .nav-menu a.nav-link.active>i:first-child{color:#fff!important}
html body.platform-admin .sidebar .nav-menu button.admin-nav-group__toggle[aria-expanded="true"]{background:#10374b!important}
html body.platform-admin .topbar .account-menu-toggle .avatar{background:#087c80!important;color:#fff!important}
#msBusinessDirectory{--bd-surface:var(--ms-ui-surface,#fff);--bd-border:var(--ms-ui-border,#e2e8f0);--bd-ink:var(--ms-ui-ink,#0f172a);--bd-muted:var(--ms-ui-muted,#475569);--bd-accent:var(--ms-ui-accent,#0f766e);--bd-soft:var(--ms-ui-accent-soft,#ccfbf1);color:var(--bd-ink);gap:14px}
#msBusinessDirectory .msbd-list{gap:10px;padding:2px;max-height:76vh}
#msBusinessDirectory .msbd-list-item{background:var(--bd-surface);border:1px solid var(--bd-border);border-radius:12px;padding:12px;min-height:78px;gap:10px;box-shadow:0 2px 6px #0f172a08}
#msBusinessDirectory .msbd-list-item:hover,#msBusinessDirectory .msbd-list-item.is-selected{border-color:var(--bd-accent);background:var(--bd-soft)}
#msBusinessDirectory .msbd-list-avatar,#msBusinessDirectory .msbd-avatar{background:linear-gradient(145deg,#0e7779,#07536b);color:#fff;border:1px solid #ffffff22;border-radius:12px}
#msBusinessDirectory .msbd-list-avatar{width:44px;height:44px;font-size:15px}
#msBusinessDirectory .msbd-list-label strong{font-size:13px;line-height:1.35;font-weight:750}
#msBusinessDirectory .msbd-list-label small{font-size:11px;color:var(--bd-muted);opacity:1}
#msBusinessDirectory .msbd-state{display:inline-flex;align-items:center;gap:5px;font-size:10px;padding:4px 7px}
#msBusinessDirectory .msbd-state::before{content:"";width:6px;height:6px;background:currentColor;border-radius:50%;flex:0 0 6px}
#msBusinessDirectory .msbd-profile{background:var(--bd-surface);border-color:var(--bd-border);border-radius:16px;padding:10px;box-shadow:var(--ms-ui-shadow,0 2px 12px #0f172a0a)}
#msBusinessDirectory .msbd-heading{background:radial-gradient(ellipse at 105% -25%,#0aabbf55 0%,#0aabbf18 40%,transparent 65%),linear-gradient(115deg,var(--bd-surface),var(--bd-soft));border:1px solid var(--bd-border);border-radius:12px;padding:17px;gap:13px}
#msBusinessDirectory .msbd-avatar{width:66px;height:66px;font-size:24px}
#msBusinessDirectory .msbd-title h2{font-weight:800;letter-spacing:-.035em;color:var(--bd-ink);line-height:1.2}
#msBusinessDirectory .msbd-title small,#msBusinessDirectory .msbd-title p{color:var(--bd-muted)}
#msBusinessDirectory .msbd-tabs{background:var(--bd-surface);border-bottom:1px solid var(--bd-border);padding:10px 0;gap:5px;display:grid;grid-template-columns:repeat(4,minmax(0,1fr))}
#msBusinessDirectory .msbd-tabs button{background:var(--bd-surface);border-color:var(--bd-border);border-radius:9px;min-width:0;min-height:42px;font-weight:700;font-size:11px;white-space:normal;line-height:1.25;padding:7px 4px;color:var(--bd-ink)}
#msBusinessDirectory .msbd-tabs button[aria-selected="true"]{background:linear-gradient(140deg,#0f766e,#079a9a)!important;border-color:#0f766e!important;color:#fff!important;box-shadow:0 3px 8px #0f766e22}
#msBusinessDirectory .msbd-tabs button:focus-visible,#msBusinessDirectory .msbd-list-item:focus-visible{outline:2px solid var(--bd-accent);outline-offset:2px}
#msBusinessDirectory .msbd-content{padding:10px 0 0}
#msBusinessDirectory .msbd-kpis{gap:8px;grid-template-columns:repeat(4,minmax(0,1fr))}
#msBusinessDirectory .msbd-stat{border:1px solid var(--bd-border);border-radius:11px;padding:12px 10px;align-content:start;min-height:87px}
#msBusinessDirectory .msbd-stat small{font-size:11px;color:var(--bd-ink);font-weight:600}
#msBusinessDirectory .msbd-stat strong{font-size:clamp(13px,1.22vw,18px);font-weight:800;line-height:1.25;font-variant-numeric:tabular-nums}
#msBusinessDirectory .msbd-stat::before{content:"";width:23px;height:4px;border-radius:4px;background:currentColor}
#msBusinessDirectory .msbd-stat.income{background:#16a34a12;color:#16803f}
#msBusinessDirectory .msbd-stat.expense{background:#ef444412;color:#b91c1c}
#msBusinessDirectory .msbd-stat.balance{background:#7c3aed12;color:#6d28d9}
#msBusinessDirectory .msbd-stat.users{background:#0284c712;color:#0369a1}
#msBusinessDirectory .msbd-stat strong{color:var(--bd-ink)}
#msBusinessDirectory .msbd-summary-grid{gap:10px;grid-template-columns:repeat(2,minmax(0,1fr))}
#msBusinessDirectory .msops-card{background:var(--bd-surface);border-color:var(--bd-border);border-radius:12px;padding:14px;margin:4px 0 8px;box-shadow:0 2px 6px #0f172a06}
#msBusinessDirectory .msops-card h4{font-size:14px;font-weight:750;color:var(--bd-ink)}
#msBusinessDirectory .msops-facts{border-color:var(--bd-border);gap:8px;grid-template-columns:repeat(2,minmax(0,1fr))}
#msBusinessDirectory .msops-facts dt{font-size:11px;color:var(--bd-muted);opacity:1}
#msBusinessDirectory .msops-facts dd{font-size:12px;font-weight:650}
#msBusinessDirectory .msbd-actions{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
#msBusinessDirectory .msbd-actions button{font-size:11px;line-height:1.25;border-radius:9px;padding:8px 6px;min-height:42px}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.income{color:#86efac}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.expense{color:#fca5a5}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.balance{color:#c4b5fd}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.users{color:#7dd3fc}
@media(min-width:1101px){#msBusinessDirectory{grid-template-columns:minmax(220px,33%) minmax(0,1fr)}}
@media(min-width:1500px){#msBusinessDirectory .msbd-tabs{grid-template-columns:repeat(8,minmax(0,1fr))}}
@media(max-width:767px){#msBusinessDirectory{gap:10px}#msBusinessDirectory .msbd-profile{padding:8px}#msBusinessDirectory .msbd-list{max-height:320px}#msBusinessDirectory .msbd-list-item{min-height:66px;padding:9px}#msBusinessDirectory .msbd-heading{padding:11px;gap:9px}#msBusinessDirectory .msbd-avatar{width:46px;height:46px;font-size:17px}#msBusinessDirectory .msbd-tabs{grid-template-columns:repeat(2,minmax(0,1fr))}#msBusinessDirectory .msbd-kpis{grid-template-columns:repeat(2,minmax(0,1fr))}#msBusinessDirectory .msbd-summary-grid{grid-template-columns:minmax(0,1fr)}#msBusinessDirectory .msbd-actions button,#msBusinessDirectory .msbd-tabs button{min-height:44px}#msBusinessDirectory .msops-card{padding:11px}}
@media(max-width:350px){#msBusinessDirectory .msbd-kpis,#msBusinessDirectory .msbd-actions,#msBusinessDirectory .msops-facts{grid-template-columns:minmax(0,1fr)}}

/* Primary split business workspace; old actions and overview remain below. */
html body.platform-admin .sidebar .brand{display:flex!important;justify-content:flex-start!important;align-items:center!important;gap:8px!important}
html body.platform-admin .sidebar .brand::after{content:"MATTSYSTEM";font-size:16px;font-weight:800;letter-spacing:-.04em;color:#f1f5f9}
body.platform-admin #page-admin-panaderias .msbd-directory-panel{padding:14px!important;margin:8px 0 16px!important;min-width:0}
.msbd-directory-panel>.panel-heading{gap:8px;align-items:flex-start;margin-bottom:10px}
.msbd-directory-panel>.panel-heading>div:first-child{flex:1 1 150px;min-width:0}
.msbd-directory-panel>.panel-heading>div:first-child h3{font-size:18px;font-weight:800;letter-spacing:-.025em}
.msbd-directory-panel>.panel-heading>div:first-child p{font-size:12px;margin:3px 0}
.msbd-create{white-space:normal;min-height:38px;display:inline-flex;align-items:center;gap:5px}
#msBusinessDirectory .msbd-list-item{min-height:90px;gap:9px}
.msbd-list-item>.bi-chevron-right{font-size:12px;color:var(--bd-muted);flex-shrink:0}
#msBusinessDirectory .msbd-list-label small:empty{display:none}
#msBusinessDirectory .msbd-tabs button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;min-height:58px}
#msBusinessDirectory .msbd-tabs button>.bi{font-size:19px;line-height:1}
#msBusinessDirectory .msbd-stat::before{display:none}
#msBusinessDirectory .msbd-stat>.bi{font-size:23px;line-height:1.1}
#msBusinessDirectory .msbd-stat{min-height:100px}
#msBusinessDirectory .msbd-title h2{font-size:clamp(20px,2vw,30px)}
#msBusinessDirectory .msbd-heading{min-height:108px}
#msBusinessDirectory .msbd-list-item.is-selected{box-shadow:inset 3px 0 var(--bd-accent)}
@media(min-width:1101px){
 body.platform-admin #page-admin-panaderias .msbd-directory-panel:has(#msBusinessDirectory:not([hidden])){display:grid;grid-template-columns:minmax(245px,32%) minmax(0,1fr);grid-template-rows:auto auto 1fr auto;gap:10px 14px;align-items:start}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.panel-heading{grid-column:1;grid-row:1;flex-wrap:wrap;margin:0}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.panel-heading>.d-flex{order:3;width:100%}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.panel-heading>.d-flex>.btn{font-size:10px;padding:6px 7px;min-height:32px}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.filter-bar{grid-column:1;grid-row:2;display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.filter-bar>.search-field{flex:1 1 100%;width:100%;min-width:0}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.filter-bar>.filter-select{flex:1 1 100%;width:100%;max-width:none}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.filter-bar>.btn{flex:1 1 auto;font-size:11px;min-height:32px}
 .msbd-directory-panel #msBusinessDirectory:not([hidden]){display:contents}
 .msbd-directory-panel #msBusinessDirectory>.msbd-list{grid-column:1;grid-row:3;max-height:64vh;align-content:start}
 .msbd-directory-panel #msBusinessDirectory>.msbd-profile{grid-column:2;grid-row:1/4}
 .msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.info-note{grid-column:1/-1;grid-row:4;margin:0}
}
@media(max-width:1100px){#msBusinessDirectory .msbd-heading{min-height:84px}.msbd-directory-panel>.panel-heading{flex-wrap:wrap}}
@media(max-width:767px){#msBusinessDirectory .msbd-stat{min-height:92px}#msBusinessDirectory .msbd-tabs button{min-height:50px}#msBusinessDirectory .msbd-list-item{min-height:76px}body.platform-admin #page-admin-panaderias .msbd-directory-panel{padding:9px!important}.msbd-create{min-height:44px}}

/* MATTSYSTEM workspace refinement, scoped to platform administration only. */
html[data-mattsystem-theme="dark"] body.platform-admin:not(.admin-support-mode){--ms-ui-bg:#071522;--ms-ui-surface:#0e2030;--ms-ui-subtle:#132a3b;--ms-ui-ink:#f4f8fc;--ms-ui-muted:#b1c3d4;--ms-ui-border:#294358;--ms-ui-field:#405d72;--ms-ui-accent:#20c9c7;--ms-ui-accent-soft:#103c43;--ms-ui-accent-ink:#8be9e7;--ms-ui-shadow:none;--ms-brand-button:#12b7b7;--ms-brand-button-ink:#06252b;--ms-brand-button-hover:#39dad7}
html body.platform-admin:not(.admin-support-mode) .app-shell .sidebar{background:linear-gradient(170deg,#081d2e,#061522)!important;border-right:1px solid #213b4f;box-shadow:none!important}
html body.platform-admin .sidebar .brand{min-height:59px!important;margin-bottom:8px!important;gap:9px!important}
html body.platform-admin .sidebar .brand::after{font-size:18px;letter-spacing:-.04em;font-weight:850}
html body.platform-admin .sidebar .sidebar-label{font-size:10px!important;color:#90a8bb!important;letter-spacing:.08em!important}
html body.platform-admin .sidebar .nav-menu :is(a.nav-link,button.admin-nav-group__toggle){border-left:0!important;border-radius:8px!important;min-height:36px!important;padding:8px 10px!important;font-size:12px!important;line-height:1.25!important;letter-spacing:0!important;text-transform:none!important}
html body.platform-admin .sidebar .nav-menu :is(a.nav-link,button.admin-nav-group__toggle)>i:first-child{color:#d6e6ef!important;font-size:16px!important}
html body.platform-admin .sidebar .nav-menu a.nav-link.active{background:linear-gradient(100deg,#078e94,#08b4b7)!important;color:#fff!important;box-shadow:inset 0 0 0 1px #22c9cc!important}
html body.platform-admin .sidebar .nav-menu button.admin-nav-group__toggle[aria-expanded="true"]{background:#112b3c!important}
html body.platform-admin .sidebar .nav-menu .admin-nav-group__items a.nav-link{padding-left:17px!important}
#msbdTopSearch,#msbdTopHelp,#msbdTopBell{display:none}
html body.platform-admin:not(.admin-support-mode) #msbdTopSearch{display:flex;align-items:center;gap:9px;justify-content:flex-start;width:min(34vw,460px);min-width:160px;min-height:36px;text-align:left;font-size:12px;font-weight:500;padding:8px 13px;border:1px solid var(--ms-ui-border);color:var(--ms-ui-muted);background:var(--ms-ui-surface);border-radius:8px;margin-left:auto;margin-right:auto}
html body.platform-admin:not(.admin-support-mode) :is(#msbdTopHelp,#msbdTopBell){display:grid;place-items:center;min-width:35px;min-height:35px;padding:4px;border:0;background:transparent;color:var(--ms-ui-ink);font-size:19px}
html body.platform-admin .topbar .account-menu-toggle{border:0!important;background:transparent!important}
html body.platform-admin .topbar .account-menu-toggle .avatar{border-radius:50%!important;background:#0d9699!important}
body.platform-admin #page-admin-panaderias .page-heading{margin-bottom:7px!important}
body.platform-admin #page-admin-panaderias .page-heading h1{font-size:24px!important;margin:0!important}
body.platform-admin #page-admin-panaderias .page-heading :is(.eyebrow,.page-subtitle){font-size:11px;margin-bottom:3px}
body.platform-admin #page-admin-panaderias .msbd-directory-panel{padding:12px!important;margin:6px 0 9px!important;border:1px solid var(--ms-ui-border)!important;background:var(--ms-ui-bg)!important;box-shadow:none!important;gap:8px 12px}
.msbd-directory-panel>.panel-heading h3{display:flex;align-items:center;gap:7px}.msbd-directory-panel>.panel-heading h3>.bi{font-size:22px;color:var(--ms-ui-accent)}
.msbd-directory-panel>.panel-heading>div:first-child p{line-height:1.35;max-width:250px}.msbd-directory-panel>#businessSummary{font-size:11px}
.msbd-directory-panel>.panel-heading>.d-flex{gap:5px!important}
.msbd-directory-panel>.filter-bar{padding:0!important}
.msbd-directory-panel>.filter-bar :is(.search-field,.filter-select){min-height:36px!important;border-radius:8px!important;font-size:12px!important}
.msbd-directory-panel>.info-note{font-size:11px!important;padding:8px 10px!important;border-radius:8px!important}
#msBusinessDirectory .msbd-list-item{min-height:77px!important;padding:9px!important;text-align:left!important;gap:9px;border-radius:10px!important;justify-content:flex-start!important;color:var(--bd-ink)!important;box-shadow:none}
#msBusinessDirectory .msbd-list-label{display:block;text-align:left!important;align-self:center}
#msBusinessDirectory .msbd-list-label strong{font-size:14px;line-height:1.2}
#msBusinessDirectory .msbd-list-label small{font-size:11px;line-height:1.3}
#msBusinessDirectory .msbd-list-avatar{width:46px;height:46px;font-size:19px;border-radius:9px}
#msBusinessDirectory .msbd-list-item.is-selected{border-color:var(--bd-accent)!important;background:var(--bd-soft)!important;box-shadow:inset 0 0 0 1px var(--bd-accent)}
#msBusinessDirectory .msbd-state{font-size:10px;padding:5px 8px}
#msBusinessDirectory .msbd-profile{padding:9px!important;background:var(--ms-ui-bg)!important;border:1px solid var(--ms-ui-border)!important;box-shadow:none!important;container-type:inline-size}
#msBusinessDirectory .msbd-heading{min-height:98px;padding:12px 13px;border-radius:11px;background:radial-gradient(ellipse at 100% 0%,#10b8bd66,transparent 55%),linear-gradient(115deg,var(--bd-surface),var(--bd-soft))}
#msBusinessDirectory .msbd-avatar{width:69px;height:69px;font-size:26px;border-radius:10px}
#msBusinessDirectory .msbd-title h2{font-size:clamp(19px,2.1vw,28px)}
#msBusinessDirectory .msbd-title small{font-size:10px;letter-spacing:.07em}
#msBusinessDirectory .msbd-title p{font-size:12px}
#msBusinessDirectory .msbd-tabs{border:0;background:transparent;padding:8px 0 7px;gap:4px}
#msBusinessDirectory .msbd-tabs button{min-height:54px;font-size:11px;padding:6px 2px;gap:4px;border-radius:8px;color:var(--bd-ink)!important;border-color:var(--bd-border)!important}
#msBusinessDirectory .msbd-tabs button>.bi{font-size:18px}
#msBusinessDirectory .msbd-tabs button[aria-selected="true"]{background:linear-gradient(140deg,#07a3a7,#1bc8c9)!important;color:#06252b!important;border-color:#1bc8c9!important;box-shadow:none}
@container (min-width:620px){#msBusinessDirectory .msbd-tabs{grid-template-columns:repeat(8,minmax(0,1fr))}}
#msBusinessDirectory .msbd-content{padding:6px 0 0}
#msBusinessDirectory .msbd-kpis{gap:7px;margin:0 0 6px}
#msBusinessDirectory .msbd-stat{min-height:94px;padding:9px;gap:3px;border-radius:10px}
#msBusinessDirectory .msbd-stat strong{font-size:clamp(14px,1.45vw,21px);font-weight:800;letter-spacing:-.025em}
#msBusinessDirectory .msbd-stat small{font-size:11px;line-height:1.25}
#msBusinessDirectory .msbd-stat>.bi{font-size:25px}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.income{background:#103b38;border-color:#246654;color:#43e49c}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.expense{background:#392633;border-color:#63404b;color:#ff8494}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.balance{background:#282746;border-color:#504c78;color:#c5a3ff}
html[data-mattsystem-theme="dark"] #msBusinessDirectory .msbd-stat.users{background:#10334a;border-color:#245676;color:#59d8ff}
.msbd-data-note{font-size:10px;line-height:1.35;color:var(--bd-muted);margin:5px 0 9px}
#msBusinessDirectory .msbd-summary-grid{gap:8px}
#msBusinessDirectory .msops-card{margin:0;padding:11px;border-radius:10px;background:var(--bd-surface);box-shadow:none}
#msBusinessDirectory .msops-card h4{display:flex;align-items:center;gap:7px;margin:0 0 9px!important;font-size:15px;letter-spacing:-.015em}
#msBusinessDirectory .msops-card h4>.bi{font-size:18px;color:var(--bd-accent)}
#msBusinessDirectory .msops-facts{padding:0;border:0;gap:7px 12px;margin:0 0 8px}
#msBusinessDirectory .msops-facts dt{font-size:11px}
#msBusinessDirectory .msops-facts dd{font-size:12px;line-height:1.4;font-weight:650}
#msBusinessDirectory .msbd-actions{gap:5px}
#msBusinessDirectory .msbd-actions button{display:flex;align-items:center;justify-content:flex-start;gap:5px;text-align:left;font-size:11px;min-height:33px;line-height:1.25;padding:6px 7px!important;border-radius:7px!important;color:var(--bd-ink)!important;border-color:var(--bd-border)!important}
#msBusinessDirectory .msbd-actions button>.bi{font-size:13px;flex-shrink:0}
#msBusinessDirectory .msbd-actions button.btn-bakery{color:var(--ms-brand-button-ink)!important;border-color:var(--ms-brand-button)!important}
#msBusinessDirectory .msbd-actions button.msbd-danger{color:var(--ms-state-error-ink)!important}
.msbd-muted{font-size:11px;line-height:1.35;color:var(--bd-muted);margin:5px 0 7px}
.msbd-chips{display:flex;flex-wrap:wrap;gap:5px}.msbd-chip{padding:3px 7px;border-radius:6px;font-size:11px;font-weight:650;color:var(--ms-ui-accent-ink);background:var(--ms-ui-accent-soft)}
.msbd-bar-row{display:grid;gap:4px;margin:8px 0}.msbd-bar-label{display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px}.msbd-bar-label strong{font-variant-numeric:tabular-nums}.msbd-bar-track{height:9px;border-radius:4px;background:var(--ms-ui-subtle);overflow:hidden}.msbd-bar-fill{display:block;height:100%;border-radius:4px}.msbd-bar-fill.income{background:#20b981}.msbd-bar-fill.expense{background:#f16b78}
body.platform-admin #page-admin-panaderias .msbd-more{padding:10px 13px!important;margin:8px 0!important;box-shadow:none!important;border:1px solid var(--ms-ui-border)!important}
.msbd-more>summary{cursor:pointer;font-size:12px;font-weight:650;min-height:30px;line-height:30px}.msbd-more>summary>.bi{margin:0 7px;color:var(--ms-ui-accent)}.msbd-more[open]>summary{margin-bottom:12px}
.msbd-more>.ms-admin-ops{margin:8px 0}
@media(min-width:1101px){html body.platform-admin .page-content:has(#page-admin-panaderias.active){padding:12px 14px 14px!important;max-width:none!important}.msbd-directory-panel #msBusinessDirectory>.msbd-list{max-height:65vh;gap:7px}.msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.filter-bar>.search-field{flex:1 1 100%;width:100%}.msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.panel-heading>.d-flex{justify-content:flex-start}.msbd-directory-panel:has(#msBusinessDirectory:not([hidden]))>.panel-heading>.d-flex>.btn{padding:4px 6px!important;min-height:28px!important}}
@media(max-width:1100px){html body.platform-admin #msbdTopSearch{display:none!important}}
@media(max-width:767px){html body.platform-admin .sidebar .nav-menu :is(a.nav-link,button.admin-nav-group__toggle){min-height:44px!important}html body.platform-admin :is(#msbdTopHelp,#msbdTopBell){display:none!important}#msBusinessDirectory .msbd-heading{min-height:80px}#msBusinessDirectory .msbd-avatar{width:48px;height:48px;font-size:18px}#msBusinessDirectory .msbd-actions button,#msBusinessDirectory .msbd-tabs button{min-height:44px}#msBusinessDirectory .msbd-profile{padding:7px!important}#msBusinessDirectory .msbd-stat{min-height:88px}#msBusinessDirectory .msbd-list-item{min-height:68px!important}}
@media(max-width:350px){#msBusinessDirectory .msbd-list-item{flex-wrap:wrap}}

/* Owner reference styles are delivered directly by app.bundle.html. */
`);style.id='ms-admin-ops-style';document.head.append(style);
 // BEGIN OWNER_REFERENCE_ICONS: decorative, no new controls or metrics.
 for(const id of ["administracion","admin-centro","admin-maintenance","admin-usuarios","admin-equipo","admin-licencias","admin-cotizador","admin-commercial","admin-contracts","admin-precios","reportes-globales","admin-matt-ai","admin-security-overview","actividad","seguridad","salud-sistema","admin-notificaciones","admin-support","novedades","admin-version-published","accesos-rapidos"]){const page=document.getElementById('page-'+id);if(!page)continue;for(const card of page.querySelectorAll('.summary-card,.mai-kpis>div')){if(card.querySelector('.ms-adm-kpi-icon'))continue;const label=card.querySelector('.summary-label,small')?.textContent?.toLowerCase()||'';const name=/gasto|error|fallido|bloquead/.test(label)?'exclamation-circle':/ingreso|pago|valor|balance|resultado|consumo/.test(label)?'wallet2':/usuario|empleado|cliente/.test(label)?'people':/licencia|prueba/.test(label)?'patch-check':/negocio/.test(label)?'shop-window':/conexión|nube/.test(label)?'cloud-check':/solicitud|alerta|ticket/.test(label)?'bell':/tiempo|api|actividad|movimiento/.test(label)?'activity':'bar-chart-line';const icon=directoryIcon(name);icon.classList.add('ms-adm-kpi-icon');card.prepend(icon);}}
 // END OWNER_REFERENCE_ICONS

 const topbar=document.querySelector('.topbar'),topActions=topbar?.querySelector('.topbar-actions');if(topbar&&topActions&&!$('msbdTopSearch')){const search=btn('Buscar apartados y guía',()=>{if(owner())$('mattsystemGuideButton')?.click();});search.id='msbdTopSearch';search.prepend(directoryIcon('search'));topbar.insertBefore(search,topActions);const help=btn('',()=>{if(owner())$('mattsystemGuideButton')?.click();});help.id='msbdTopHelp';help.setAttribute('aria-label','Ayuda y guía');help.append(directoryIcon('question-circle'));topActions.prepend(help);const bell=btn('',()=>{if(owner())navigate('admin-notificaciones');});bell.id='msbdTopBell';bell.setAttribute('aria-label','Notificaciones');bell.append(directoryIcon('bell'));topActions.prepend(bell);}
 for(const args of [['team','admin-equipo','Equipo · alcance y responsabilidades'],['billing','admin-licencias','Seguimiento de cobros y renovaciones'],['business','admin-panaderias','Ficha integral de negocios'],['support','admin-support','Asignación y plantillas'],['security','admin-security-overview','Registro de sesiones'],['health','salud-sistema','Mantenimiento preventivo'],['personal','admin-centro','Personalizar administración']])mount(...args);
 sync();window.addEventListener('panaderia:authenticated',sync);window.addEventListener('panaderia:pagenavigate',()=>{sync();directoryNavigation();});window.addEventListener('panaderia:logout',sync);new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});document.addEventListener('keydown',e=>{if(!owner()||!(e.ctrlKey||e.metaKey)||e.key.toLowerCase()!=='k')return;e.preventDefault();navigate('admin-centro');const p=panels.get('personal');if(p){p.node.open=true;refresh('personal').then(()=>p.content.querySelector('input[type=search]')?.focus());}});Promise.resolve(window.PanaderiaAuthReady).then(()=>{sync();directoryNavigation();}).catch(()=>{});
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();