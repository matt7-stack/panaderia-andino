'use strict';
(()=>{
const types={
 monthly:{title:'Contrato de licencia mensual de MATTSYSTEM',scope:'Licencia de uso mensual de MATTSYSTEM. Plan, módulos, usuarios, dispositivos y negocio autorizado: completar según la propuesta aceptada.',duration:'Vigencia mensual desde la fecha de activación acordada. Detallar día de cobro, renovación, preaviso, suspensión y finalización.',clauses:'1. Licencia de uso no exclusiva para el negocio y los usuarios autorizados.\n2. El cliente protege las credenciales y garantiza el uso legítimo de los datos.\n3. La licencia no transfiere código fuente ni propiedad intelectual. Los complementos y la configuración se contratan por separado cuando corresponda.\n4. Los precios, vencimientos y condiciones de renovación son los expresamente aceptados. No se presume autorización de cobros automáticos.\n5. Soporte según disponibilidad, por los canales acordados, sin horario fijo ni garantía de tiempo de respuesta. Precisar alcance de respaldo, alojamiento y recuperación.\n6. Ante finalización de la licencia, los datos del negocio se conservarán durante 90 días para facilitar recuperación o reactivación; después se revisará su conservación o supresión conforme a las obligaciones aplicables.\n7. En licencias mensuales y anuales se ofrece un reembolso comercial del 50 % del importe efectivamente pagado por los días sin utilizar. Se divide el pago neto del período entre sus días calendario y se multiplica por los días restantes y por 0,5. Se cuentan desde el primer día sin acceso hasta el vencimiento inclusive, según la fecha de Paraguay. Se redondea al guaraní más cercano. Se excluyen la implementación y la personalización solo en la medida en que se hayan realizado. Los trabajos pendientes o parciales se revisan por separado. Se respetan los derechos legales y las condiciones más favorables que correspondan.\n8. Las partes respetarán la normativa aplicable de Paraguay y los derechos irrenunciables. Acordar procedimiento de reclamos y condiciones particulares antes de firmar.'},
 annual:{title:'Contrato de licencia anual de MATTSYSTEM',scope:'Licencia de uso anual de MATTSYSTEM. Especificar plan, módulos incluidos y adicionales, límites y negocio autorizado.',duration:'Vigencia anual desde la activación acordada. Completar fecha de inicio, vencimiento, renovación, preaviso y servicios recurrentes.',clauses:''},
 permanent:{title:'Contrato de licencia permanente de MATTSYSTEM',scope:'Derecho de uso permanente de la versión, alcance y módulos expresamente contratados para el negocio autorizado. Identificar versión, usuarios y dispositivos.',duration:'Derecho de uso permanente sujeto a las condiciones acordadas. Detallar vigencia y renovación de alojamiento, soporte, mantenimiento y actualizaciones por separado.',clauses:'1. La licencia permanente es un derecho de uso, no una venta del código fuente ni cesión de propiedad intelectual.\n2. Definir la versión, módulos, límites, entregables y condiciones de acceso al software.\n3. El alojamiento, continuidad del servicio, soporte y futuras mejoras no se presumen incluidos de forma perpetua; detallar su alcance, plazos y cargos.\n4. El cliente protege sus credenciales y utiliza datos lícitos. El proveedor resguarda la confidencialidad y presta las funciones acordadas.\n5. Precisar el procedimiento de cancelación de servicios recurrentes, recuperación de datos y conservación durante 90 días tras el cierre del servicio de alojamiento, sin perjuicio del derecho de uso contratado ni de la normativa aplicable.\n6. El prorrateo comercial por tiempo restante no corresponde a licencias permanentes. Se revisarán los trabajos pendientes y se respetarán los derechos legales y contractuales aplicables.\n7. Los cambios y servicios extra requieren acuerdo de las partes. Establecer las condiciones particulares antes de firmar.'},
 services:{title:'Contrato de prestación de servicios',scope:'Describir servicios, entregables, exclusiones, criterios de aceptación y responsabilidades de cada parte.',duration:'Completar cronograma, fecha de inicio, entregas, aceptación y condiciones de finalización.',clauses:'1. El proveedor prestará los servicios descritos en el objeto y el alcance acordado.\n2. El cliente facilitará la información y accesos estrictamente necesarios y revisará los entregables dentro del plazo que se acuerde.\n3. Definir criterios de aceptación, correcciones incluidas y cambios de alcance mediante aprobación escrita.\n4. Acordar titularidad o licencias de uso de los entregables y tratamiento de datos; no presumir cesión de propiedad intelectual.\n5. Mantener confidencialidad, proteger credenciales y respetar derechos de terceros.\n6. Precisar condiciones de cancelación, pagos devengados, entrega de materiales y gestión de reclamos conforme a la normativa aplicable.'},
 development:{title:'Contrato de desarrollo personalizado',scope:'Describir proyecto, funciones, requisitos, hitos, entregables, pruebas, instalación y exclusiones.',duration:'Definir etapas, fechas de entrega, revisiones, aceptación, garantía de correcciones y mantenimiento posterior.',clauses:'1. El alcance funcional y criterios de aceptación deben quedar detallados y aprobados antes de iniciar.\n2. Los cambios de alcance, precio y plazo requieren una nueva aprobación de ambas partes.\n3. Especificar derechos de uso, titularidad del código y entregables, dependencias de terceros y cualquier autorización de reutilización; no se presume ninguna cesión ni autorización.\n4. Definir entregas parciales, pruebas, correcciones y procedimiento de aceptación.\n5. Precisar alojamiento, soporte, costos externos, confidencialidad y protección de datos.\n6. Acordar condiciones de suspensión, cancelación, entrega de trabajos realizados y resolución de controversias.'},
 maintenance:{title:'Contrato de soporte y mantenimiento',scope:'Identificar sistema, versión, servicios incluidos, exclusiones, canales y prioridades de atención.',duration:'Completar plazo, renovaciones, procedimiento de cancelación y vigencia de servicios externos.',clauses:'1. Precisar tareas preventivas, correctivas y actualizaciones incluidas, así como exclusiones.\n2. Soporte según disponibilidad; acordar por escrito prioridades, horarios o tiempos de atención si se ofrecen.\n3. El cliente facilitará información y acceso autorizado; nunca se compartirán credenciales innecesarias.\n4. Acordar ventanas de mantenimiento, respaldos, alcance de restauración y responsabilidades.\n5. Los trabajos fuera de alcance y servicios de terceros requieren aprobación comercial previa.\n6. Establecer confidencialidad, entrega de información y condiciones de finalización.'},
 confidentiality:{title:'Acuerdo de confidencialidad',scope:'Identificar información protegida, finalidad de la comunicación, partes autorizadas y si las obligaciones son mutuas o unilaterales.',duration:'Completar período de vigencia y plazo de confidencialidad posterior; establecer devolución o supresión.',clauses:'1. Usar la información confidencial exclusivamente para la finalidad acordada.\n2. Limitar acceso a quienes lo necesiten y estén sujetos a obligaciones de confidencialidad; aplicar medidas de seguridad razonables.\n3. Precisar exclusiones para información pública, previamente conocida o recibida legítimamente de terceros.\n4. Regular divulgaciones exigidas por autoridad competente y, cuando sea legalmente posible, su comunicación a la otra parte.\n5. No se concede licencia de propiedad intelectual por el mero intercambio de información.\n6. Acordar devolución, conservación o eliminación, excepciones legales y procedimiento de reclamos.'},
 custom:{title:'Contrato personalizado',scope:'',duration:'',clauses:''}
};
types.annual.clauses=types.monthly.clauses.replace('licencia mensual','licencia anual')+'\n9. Detallar el importe anual, las fechas de pago y los servicios recurrentes no incluidos.';
const labels={draft:'Borrador',signed:'Firma registrada',archived:'Archivado'};
const docFields=['providerName','providerDoc','providerAddress','providerContact','clientName','clientDoc','clientAddress','clientContact','place','date','reference','scope','payments','duration','clauses'];
const root=document.getElementById('page-admin-contracts');if(!root)return;
const el=id=>document.getElementById(id),f=key=>el('contract-'+key);
const form=el('contractForm'),fieldset=el('contractFields'),status=el('contractStatus'),list=el('contractList');
const today=()=>{const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Asuncion',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());const v=k=>parts.find(p=>p.type===k)?.value;return v('year')+'-'+v('month')+'-'+v('day');};
const uuid=()=>crypto.randomUUID();
const user=()=>window.PanaderiaAuth?.user;
const isAdmin=()=>user()?.isPlatformAdmin===true;
const onPage=()=>root.classList.contains('active');
const api=(path,options)=>{if(!isAdmin())throw new Error('Acceso exclusivo del administrador principal.');return window.PanaderiaAuth.api('/api/admin/contracts'+path,options);};
let current=null,draftId=null,dirty=false,busy=false,listSeq=0,openSeq=0,ownerId=null,loadedCategory='',templateSnapshot=null;
const templateFields=['title','scope','payments','duration','clauses'];
const captureTemplate=()=>Object.fromEntries(templateFields.map(k=>[k,f(k).value]));
function trackTemplate(){loadedCategory=f('category').value;templateSnapshot=captureTemplate();}
function message(text,error=false){status.textContent=text;status.dataset.error=String(error);}
function controls(){
 const draft=!current||current.status==='draft',editable=isAdmin()&&draft&&!busy;
 fieldset.disabled=!editable;el('contractSave').disabled=!editable;
 el('contractPrint').disabled=!isAdmin()||busy||!current||dirty;
 el('contractCopy').disabled=!isAdmin()||busy||!current||dirty;
 el('contractSign').disabled=!isAdmin()||busy||!current||!draft||dirty;
 el('contractArchive').disabled=!isAdmin()||busy||!current||!draft||dirty;
 el('contractNew').disabled=busy||!isAdmin();el('contractRefresh').disabled=busy||!isAdmin();
 el('contractMeta').textContent=current?current.id+' · '+(labels[current.status]||current.status)+' · Rev. '+current.revision+(dirty?' · Cambios sin guardar':''):'Sin guardar · Borrador';
 el('contractEditorTitle').textContent=current?(draft?'Editar borrador':'Consultar contrato'):'Nuevo contrato';
}
function blank(){
 current=null;draftId=uuid();form.reset();
 for(const key of docFields)f(key).value='';
 f('category').value='monthly';f('date').value=today();f('place').value='Ciudad del Este, Paraguay';
 f('providerName').value='Mathias Alberto Fernández Silva';
 f('providerContact').value='MATTSYSTEM · matt7atx@gmail.com · WhatsApp +595 987 426497';
 applyTemplate(false);dirty=false;message('');controls();
}
function applyTemplate(mark=true){
 const type=types[f('category').value]||types.custom;
 f('title').value=type.title;f('scope').value=type.scope;f('payments').value='';f('duration').value=type.duration;f('clauses').value=type.clauses;trackTemplate();
 if(mark){dirty=true;message('Modelo cargado. Completá los importes, condiciones y datos antes de guardar.');controls();}
}
function read(){const document={};for(const key of docFields)document[key]=f(key).value;return {id:draftId,category:f('category').value,title:f('title').value,document,revision:current?.revision};}
function display(item){
 if(!item||!item.document)throw Error('El servidor no devolvió el documento.');
 current=item;draftId=item.id;f('category').value=item.category;f('title').value=item.title;
 for(const key of docFields)f(key).value=String(item.document[key]??'');
 trackTemplate();dirty=false;controls();
}
function discard(){return !dirty||window.confirm('Hay cambios sin guardar. ¿Querés descartarlos?');}
function recordNode(item){
 const row=document.createElement('article');row.className='contract-record';
 const copy=document.createElement('div'),name=document.createElement('strong'),sub=document.createElement('small'),meta=document.createElement('small'),button=document.createElement('button');
 name.textContent=item.title;sub.textContent=item.client_name+' · '+(labels[item.status]||item.status);
 meta.textContent=(item.updated_at?new Date(item.updated_at).toLocaleDateString('es-PY',{timeZone:'America/Asuncion'}):'')+' · '+item.id;
 copy.append(name,sub,meta);button.type='button';button.className='btn btn-outline-bakery btn-sm';button.textContent=item.status==='draft'?'Abrir borrador':'Consultar';button.addEventListener('click',()=>open(item.id));row.append(copy,button);return row;
}
async function load(){
 if(!isAdmin()||!onPage())return;
 const seq=++listSeq,account=user()?.id;
 list.textContent='Cargando contratos…';
 try{const result=await api('');
 if(seq!==listSeq||!isAdmin()||user()?.id!==account)return;
 const q=el('contractSearch').value.trim().toLocaleLowerCase('es-PY');
 const items=(Array.isArray(result.items)?result.items:[]).filter(item=>[item.title,item.client_name,item.id].some(v=>String(v||'').toLocaleLowerCase('es-PY').includes(q)));
 list.replaceChildren(...items.map(recordNode));if(!items.length)list.textContent='No hay contratos que coincidan con la búsqueda.';
 }catch(error){if(seq===listSeq&&isAdmin()&&user()?.id===account)list.textContent='No se pudo cargar el historial: '+(error.message||'Error de conexión.');}
}
async function open(id){
 if(!isAdmin()||busy||!discard())return;
 const seq=++openSeq,account=user()?.id;busy=true;controls();
 try{const result=await api('?id='+encodeURIComponent(id));if(seq!==openSeq||!isAdmin()||user()?.id!==account)return;display(result.item);message('Contrato cargado.');el('contractEditorTitle').scrollIntoView({block:'start',behavior:'smooth'});}
 catch(error){if(isAdmin()&&user()?.id===account)message(error.message||'No se pudo cargar el contrato.',true);}
 finally{if(seq===openSeq&&user()?.id===account){busy=false;controls();}}
}
async function write(method,input,success){
 if(!isAdmin()||busy)return;
 const account=user()?.id,seq=++openSeq;busy=true;controls();message('Guardando…');
 try{
  const result=await api('',{method,body:JSON.stringify(input)});
  if(seq!==openSeq||!isAdmin()||user()?.id!==account)return;
  display(result.item);message(success);await load();
 }catch(error){if(seq===openSeq&&isAdmin()&&user()?.id===account)message(error.message||'No se pudo guardar. Revisá el historial antes de reintentar.',true);}
 finally{if(seq===openSeq&&user()?.id===account){busy=false;controls();}}
}
function print(item){
 if(!item||dirty||!isAdmin())return;
 const popup=window.open('','_blank');
 if(!popup){message('Habilitá las ventanas emergentes para imprimir el documento.',true);return;}
 popup.opener=null;
 const d=popup.document;d.open();d.write('<!doctype html><html lang="es-PY"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Contrato MATTSYSTEM</title><style>body{font:14px/1.55 system-ui,sans-serif;color:#19354b;margin:0;background:#eef2f6}main{box-sizing:border-box;max-width:860px;margin:24px auto;padding:44px;background:white}h1{font-size:25px;line-height:1.2;color:#19354b;overflow-wrap:anywhere}h2{font-size:16px;border-bottom:1px solid #cad8e2;padding-bottom:5px;margin-top:24px}p{white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0}small{color:#526c80}.brand{font-weight:800;letter-spacing:1px;color:#176b78}.signatures{display:grid;grid-template-columns:1fr 1fr;gap:30px;margin-top:65px;break-inside:avoid}.signature{border-top:1px solid #19354b;padding-top:8px}.toolbar{display:flex;gap:10px;justify-content:center;padding:15px}.toolbar button{padding:12px 20px;border:0;border-radius:8px;background:#176b78;color:white;font-weight:700;cursor:pointer}@media(max-width:640px){main{margin:0;padding:20px}.signatures{grid-template-columns:1fr;gap:45px}}@media print{@page{size:A4;margin:16mm}body{background:white;font-size:11pt}main{margin:0;padding:0;max-width:none}.toolbar{display:none}h2{break-after:avoid}p{orphans:3;widows:3}.signatures{grid-template-columns:1fr 1fr}}</style></head><body></body></html>');d.close();
 d.title=item.title+' | MATTSYSTEM';
 const make=(tag,txt,cls)=>{const node=d.createElement(tag);if(txt!=null)node.textContent=txt;if(cls)node.className=cls;return node;};
 const toolbar=make('div',null,'toolbar'),printButton=make('button','Imprimir / guardar PDF'),closeButton=make('button','Cerrar');
 printButton.onclick=()=>popup.print();closeButton.onclick=()=>popup.close();toolbar.append(printButton,closeButton);
 const main=make('main'),data=item.document;
 const line=(label,val)=>label+': '+(val||'Sin completar');
 const block=(title,body)=>{main.append(make('h2',title),make('p',body||'Sin completar'));};
 main.append(make('div','MATTSYSTEM','brand'),make('h1',item.title),make('small','Referencia: '+item.id+' · Revisión '+item.revision),make('p',item.status==='signed'?'Registro administrativo de firma: '+item.signed_on+' (no constituye firma electrónica).':item.status==='archived'?'Borrador archivado · No vigente':'Documento pendiente de firma y revisión de las partes.'),make('p',line('Lugar',data.place)+' · '+line('Fecha',data.date)));
 block('1. Proveedor',line('Nombre',data.providerName)+'\n'+line('RUC / documento',data.providerDoc)+'\n'+line('Domicilio',data.providerAddress)+'\n'+line('Contacto',data.providerContact));
 block('2. Cliente / contraparte',line('Nombre',data.clientName)+'\n'+line('RUC / documento',data.clientDoc)+'\n'+line('Domicilio',data.clientAddress)+'\n'+line('Contacto',data.clientContact));
 if(data.reference)block('3. Referencia comercial',data.reference);
 block('Objeto y alcance',data.scope);block('Condiciones económicas',data.payments);block('Vigencia y finalización',data.duration);block('Cláusulas',data.clauses);
 const signatures=make('div',null,'signatures');for(const person of [['Firma del proveedor',data.providerName],['Firma del cliente',data.clientName]]){const node=make('div',null,'signature');node.append(make('strong',person[0]),make('p',person[1]),make('p','Aclaración / fecha: __________________'));signatures.append(node);}main.append(signatures);d.body.append(toolbar,main);
}
form.addEventListener('input',event=>{if(event.target===f('category'))return;if(!busy&&(!current||current.status==='draft')){dirty=true;controls();}});
f('category').addEventListener('change',()=>{
 if(!isAdmin()||busy||(current&&current.status!=='draft')){f('category').value=loadedCategory;return;}
 if(f('category').value===loadedCategory)return;
 const hasEdits=!!current||!templateSnapshot||templateFields.some(k=>f(k).value!==templateSnapshot[k]);
 if(hasEdits&&!window.confirm('¿Cambiar el tipo de contrato? Se sustituirán el título, alcance, condiciones económicas, vigencia y cláusulas. Se conservarán los datos de las partes.')){f('category').value=loadedCategory;return;}
 applyTemplate();
});
form.addEventListener('change',event=>{if(event.target===f('category'))return;if(!busy&&(!current||current.status==='draft')){dirty=true;controls();}});
form.addEventListener('submit',event=>{event.preventDefault();if(!isAdmin()||busy||(current&&current.status!=='draft'))return;write(current?'PATCH':'POST',read(),'Borrador guardado en el servidor.');});
el('contractTemplate').addEventListener('click',()=>{if(!isAdmin()||busy||(current&&current.status!=='draft'))return;if(window.confirm('¿Cargar el modelo y sustituir el título, alcance, importes, vigencia y cláusulas actuales?'))applyTemplate();});
el('contractNew').addEventListener('click',()=>{if(isAdmin()&&!busy&&discard())blank();});
el('contractRefresh').addEventListener('click',load);
el('contractSearchForm').addEventListener('submit',event=>{event.preventDefault();load();});
el('contractPrint').addEventListener('click',()=>print(current));
el('contractCopy').addEventListener('click',()=>{if(!current||busy||dirty||!isAdmin())return;const prev=current;current=null;draftId=uuid();f('title').value=(prev.title+' — copia').slice(0,180);dirty=true;message('Copia nueva sin guardar. Revisá las condiciones y guardá el borrador.');controls();});
el('contractSign').addEventListener('click',()=>{
 if(!current||current.status!=='draft'||dirty||busy||!isAdmin())return;
 const signedOn=window.prompt('Fecha de firma efectiva (AAAA-MM-DD). Registrá únicamente un documento ya firmado por las partes.',today());
 if(signedOn===null)return;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(signedOn)){message('Indicá una fecha válida (AAAA-MM-DD).',true);return;}
 if(!window.confirm('¿Confirmás que las partes firmaron este documento? El registro quedará bloqueado para edición. Esto no genera una firma electrónica.'))return;
 write('PATCH',{id:current.id,revision:current.revision,action:'sign',signedOn,confirmSigned:true},'Firma registrada. El documento quedó protegido contra modificaciones.');
});
el('contractArchive').addEventListener('click',()=>{if(current?.status==='draft'&&!dirty&&!busy&&isAdmin()&&window.confirm('¿Archivar el borrador? Seguirá disponible para consultar y duplicar.'))write('PATCH',{id:current.id,revision:current.revision,action:'archive',confirmArchive:true},'Borrador archivado.');});
function sync(){
 if(!isAdmin()){ownerId=null;current=null;draftId=null;dirty=false;busy=false;loadedCategory='';templateSnapshot=null;++listSeq;++openSeq;form.reset();for(const k of docFields)f(k).value='';f('title').value='';list.replaceChildren();message('');controls();return;}
 if(ownerId!==user().id||!draftId){ownerId=user().id;blank();}
 if(onPage())load();
}
window.addEventListener('panaderia:authenticated',sync);
window.addEventListener('panaderia:pagenavigate',event=>{if(event.detail?.page==='admin-contracts')sync();});
window.addEventListener('panaderia:logout',sync);
new MutationObserver(()=>{if(!isAdmin()&&draftId)sync();}).observe(document.body,{attributes:true,attributeFilter:['class']});
Promise.resolve(window.PanaderiaAuthReady).then(sync).catch(()=>{});
})();
