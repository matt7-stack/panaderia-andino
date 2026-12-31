(function(root){
'use strict';
const amount=v=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:null;
// Mirror the existing license entitlement prerequisites. Never add a paid
// module automatically: let the prospect approve the complete selection.
function missingPrerequisites(plan,extras){
 if(!plan||!Array.isArray(plan.included)||!Array.isArray(extras))return [];
 const selected=new Set([...plan.included,...extras]),required=new Set();
 if(selected.has('users'))required.add('employees');
 if(['sales','inventory','purchases','recipes','production'].some(key=>selected.has(key)))required.add('products');
 if(selected.has('delivery'))for(const key of ['products','sales','inventory','cash'])required.add(key);
 return [...required].filter(key=>!selected.has(key));
}
function calculate(plan,extras,mode,configure){
  if(!plan||!['monthly','annual','permanent'].includes(mode))return null;
  if(!Array.isArray(extras)||!Array.isArray(plan.extras)||!Array.isArray(plan.included))return null;
  const selected=new Set(extras),available=new Map();
  for(const x of plan.extras){if(!x||typeof x.key!=='string'||available.has(x.key))return null;available.set(x.key,x);}
  if([...selected].some(key=>typeof key!=='string'||(!plan.included.includes(key)&&!available.has(key)))||missingPrerequisites(plan,extras).length)return null;
  const items=plan.extras.filter(x=>selected.has(x.key)&&!plan.included.includes(x.key));
  const base=amount(mode==='permanent'?plan.permanent:plan.setup),monthly=mode==='permanent'?0:amount(plan.monthly),configuration=configure?amount(plan.configuration):0;
  if(base===null||monthly===null||configuration===null||items.some(x=>amount(x.setup)===null||amount(x.monthly)===null)||(mode==='permanent'&&base<=0))return null;
  const extraMonthly=items.reduce((s,x)=>s+x.monthly,0),initial=base+configuration+items.reduce((s,x)=>s+x.setup,0),recurring=monthly+extraMonthly;
  const discount=plan.annualDiscount;
  if(mode==='annual'&&(typeof discount!=='number'||!Number.isFinite(discount)||discount<0||discount>100||Math.abs(discount*100-Math.round(discount*100))>=1e-8))return null;
  if(amount(initial)===null||amount(recurring)===null||amount(extraMonthly)===null||amount(initial+recurring)===null)return null;
  // Integer basis points and BigInt avoid rounding or overflow in the annual calculation.
  const annual=mode==='annual'?Number((BigInt(recurring)*12n*BigInt(10000-Math.round(discount*100))+5000n)/10000n):null;
  const firstRecurring=mode==='annual'?Number(((BigInt(monthly)*11n+BigInt(extraMonthly)*12n)*BigInt(10000-Math.round(discount*100))+5000n)/10000n):extraMonthly;
  const payable=initial+firstRecurring;
  if([initial,recurring,firstRecurring,payable,...(annual===null?[]:[annual])].some(v=>amount(v)===null))return null;
  return {initial,monthly:recurring,annual,firstRecurring,payable,items};
}
// Use the same itemized quote for the on-screen summary, clipboard and WhatsApp.
// The annual monthly equivalent is explanatory, never another amount due.
function quoteBreakdown(plan,mode,quote){
 const rows=[[mode==='permanent'?'Pago de licencia y alta de módulos':'Alta (primer mes del plan incluido) y configuración',quote.initial]];
 if(mode==='annual')rows.push(['11 meses del plan + complementos anuales ('+plan.annualDiscount+'% de descuento)',quote.firstRecurring],['Próxima renovación anual (no se cobra hoy)',quote.annual]);
 else if(mode==='permanent')rows.push(['Mensualidad de módulos adicionales',quote.firstRecurring]);
 else rows.push(['Complementos recurrentes del primer mes',quote.firstRecurring],['Cuota desde el segundo mes (no se cobra hoy)',quote.monthly]);
 rows.push(['Total inicial estimado',quote.payable]);
 return rows;
}
// A different plan must not inherit optional purchases from the previous plan.
function reconcileSelection(plans,previousKey,extras){
 const retained=plans.find(p=>p.key===previousKey);
 const plan=retained||plans[0];
 const selected=retained?[...new Set(extras)].filter(key=>!plan.included.includes(key)&&plan.extras.some(e=>e.key===key&&amount(e.setup)!==null&&amount(e.monthly)!==null)):[];
 return {plan,selected,replaced:!!previousKey&&!retained,removed:!!retained&&selected.length!==new Set(extras).size};
}
if(typeof module==='object'&&module.exports){module.exports={calculate,missingPrerequisites,quoteBreakdown,reconcileSelection};return;}
const $=id=>document.getElementById(id),money=v=>amount(v)===null?'A confirmar':'Gs. '+new Intl.NumberFormat('es-PY',{maximumFractionDigits:0}).format(v);
const element=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
let data=null,selection=new Set(),generation=0,last=null,refreshing=false;
const currentPlan=()=>data?.plans.find(p=>p.key===$('plan').value);
const moduleName=key=>data?.modules.find(x=>x.key===key)?.name||key;
function appendRow(parent,label,value){const row=element('div',undefined,'total-row');row.append(element('span',label),element('strong',value));parent.append(row);}
function drawCards(){const cards=$('planCards');cards.replaceChildren();for(const plan of data.plans){const card=element('article',undefined,'card plan'),price=element('div',money(plan.monthly),'price');price.append(element('small',' / mes'));card.append(element('h3',plan.name),price,element('p','Alta: '+money(plan.setup),'muted'),element('p','Permanente: '+money(plan.permanent),'muted'));const limits=element('p','Usuarios: '+(plan.userLimit===null?'Sin límite configurado':plan.userLimit)+(plan.deviceLimit===null?' · Sin límite de dispositivos configurado':' · Dispositivos: '+plan.deviceLimit),'muted');card.append(limits);const ul=element('ul');for(const key of plan.included)ul.append(element('li',moduleName(key)));card.append(ul);const button=element('button','Personalizar licencia','button');button.type='button';button.addEventListener('click',()=>{$('plan').value=plan.key;selection.clear();drawExtras();$('cotizar').scrollIntoView({block:'start',behavior:'smooth'});});card.append(button);cards.append(card);}}
function drawExtras(){const plan=currentPlan();if(!plan)return;const container=$('extras');container.replaceChildren();$('configurationPrice').textContent=money(plan.configuration);for(const extra of plan.extras){const m=data.modules.find(x=>x.key===extra.key);if(!m)continue;const label=element('label',undefined,'check'),input=element('input');input.type='checkbox';input.checked=selection.has(extra.key);input.disabled=amount(extra.setup)===null||amount(extra.monthly)===null;input.addEventListener('change',()=>{if(input.checked)selection.add(extra.key);else selection.delete(extra.key);drawTotals();});const desc=element('span');desc.append(element('strong',m.name),element('small',money(extra.setup)+' de alta · '+money(extra.monthly)+'/mes'));if(m.description)desc.append(element('small',m.description));label.append(input,desc);container.append(label);}drawTotals();}
function drawTotals(){const p=currentPlan(),mode=$('mode').value,summary=$('totals');summary.replaceChildren();last=calculate(p,[...selection],mode,$('configuration').checked);if(!last){const missing=missingPrerequisites(p,[...selection]);summary.append(element('p',missing.length?'Para cotizar esta selección, incluí también: '+missing.map(moduleName).join(', ')+'.':'Esta combinación requiere confirmación de precios por el administrador.','notice'));}else{for(const [label,value] of quoteBreakdown(p,mode,last))appendRow(summary,label,money(value));} $('contact').disabled=refreshing||!data?.whatsapp||!last;$('copy').disabled=refreshing||!last;if(!data?.whatsapp)$('copyStatus').textContent='El contacto comercial por WhatsApp no está configurado. Podés copiar la solicitud.';else $('copyStatus').textContent='';}
function request(){if(refreshing||!last||!data)return '';const p=currentPlan();return ['Hola MATTSYSTEM. Quiero solicitar una cotización.', 'Negocio: '+($('prospect').value.trim()||'Por definir'),'Licencia: '+p.name,'Modalidad: '+$('mode').selectedOptions[0].textContent,'Configuración inicial: '+($('configuration').checked?'Sí':'No'),'Módulos extra: '+(last.items.map(m=>moduleName(m.key)).join(', ')||'Ninguno'),...quoteBreakdown(p,$('mode').value,last).map(([label,value])=>label+': '+money(value)),'Solicito confirmación de los precios y una demostración.'].join('\n');}
async function load(){
 const id=++generation;
 refreshing=true;last=null;
 $('contact').disabled=true;$('copy').disabled=true;$('reload').disabled=true;
 $('planCards').hidden=true;$('cotizar').hidden=true;$('copyStatus').textContent='';
 $('catalogStatus').className='muted';$('catalogStatus').textContent='Consultando catálogo vigente…';
 try{
  const response=await fetch('/api/public/commercial-catalog',{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('Catálogo no disponible');
  const payload=await response.json();
  if(!Array.isArray(payload.plans)||!payload.plans.length||!Array.isArray(payload.modules)||payload.currency!=='PYG'||
     payload.plans.some(p=>!p||typeof p.key!=='string'||!Array.isArray(p.included)||!Array.isArray(p.extras))||
     new Set(payload.plans.map(p=>p.key)).size!==payload.plans.length)throw Error('Catálogo incompleto');
  if(id!==generation)return;
  const next=reconcileSelection(payload.plans,$('plan').value,[...selection]);
  data=payload;selection=new Set(next.selected);
  $('plan').replaceChildren(...data.plans.map(p=>{const o=element('option',p.name);o.value=p.key;return o;}));
  $('plan').value=next.plan.key;
  if(next.replaced){$('configuration').checked=false;$('mode').value='monthly';}
  refreshing=false;drawCards();drawExtras();$('planCards').hidden=false;$('cotizar').hidden=false;
  const notice=next.replaced?' La licencia anterior ya no está disponible. Revisá la nueva selección antes de solicitar una cotización.':next.removed?' Algunos complementos ya no están disponibles por separado. Revisá tu selección.':'';
  $('catalogStatus').textContent='Precios consultados: '+new Date(data.updatedAt).toLocaleString('es-PY',{timeZone:'America/Asuncion'})+notice;
 }catch(e){
  if(id!==generation)return;
  data=null;last=null;$('planCards').replaceChildren();$('totals').replaceChildren();
  $('planCards').hidden=true;$('cotizar').hidden=true;$('contact').disabled=true;$('copy').disabled=true;
  $('catalogStatus').className='notice error';$('catalogStatus').textContent='No se pudo consultar el catálogo vigente. Probá Actualizar precios. No se mostrarán importes desactualizados.';
 }finally{if(id===generation){refreshing=false;$('reload').disabled=false;}}
}
$('reload').addEventListener('click',load);$('plan').addEventListener('change',()=>{selection.clear();drawExtras();});$('mode').addEventListener('change',drawTotals);$('configuration').addEventListener('change',drawTotals);
$('contact').addEventListener('click',()=>{const message=request();if(message&&data?.whatsapp)window.open('https://wa.me/'+data.whatsapp+'?text='+encodeURIComponent(message),'_blank','noopener,noreferrer');});
$('copy').addEventListener('click',async()=>{const message=request();if(!message)return;try{await navigator.clipboard.writeText(message);$('copyStatus').textContent='Solicitud copiada.';}catch(_){const area=element('textarea');area.value=message;area.rows=8;area.style.width='100%';$('copyStatus').replaceChildren(element('span','Copiá el texto de la solicitud:'),area);area.focus();area.select();}});
load();
})(typeof window!=='undefined'?window:globalThis);
