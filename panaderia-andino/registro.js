'use strict';
const $=id=>document.getElementById(id),status=$('status'),start=$('start'),confirm=$('confirm'),plan=$('plan'),addons=$('addons');
const fmt=v=>'Gs. '+Math.round(Number(v)||0).toLocaleString('es-PY');
let catalog;
const industries={despensas_minimercados:'Despensa / minimercado',tiendas_ropa_calzados:'Ropa y calzados',ferreterias:'Ferretería',electronica_tecnologia:'Electrónica y tecnología',comercios_generales:'Comercio general',panaderias:'Panadería',restaurantes:'Restaurante / gastronomía',cafeterias_bares:'Cafetería / bar',talleres_mecanicos:'Taller mecánico',barberias_peluquerias:'Barbería / peluquería',centros_estetica:'Centro de estética',reparacion_celulares_computadoras:'Reparación de equipos',empresas_servicios:'Servicios',farmacias:'Farmacia',distribuidoras:'Distribuidora',otro_rubro:'Otro rubro'};
for(const [key,name] of Object.entries(industries))$('industry').add(new Option(name,key));
async function api(path,data){const res=await fetch('/api/auth/signup/'+path,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});const json=await res.json();if(!res.ok)throw new Error(json.error||'No se pudo continuar.');return json;}
function selected(){return [...addons.querySelectorAll('input:checked')].map(x=>x.value);}
function update(){const p=catalog.plans.find(x=>x.key===plan.value);if(!p)return;let monthly=Number(p.monthly)||0,setup=Number(p.setup)||0;for(const a of catalog.addons.filter(x=>selected().includes(x.key))){monthly+=Number(p.prices?.[a.key]?.monthly??a.monthly)||0;setup+=Number(p.prices?.[a.key]?.setup??a.setup)||0;}$('price').textContent='Prueba gratuita de '+catalog.days+' días. Después, si contratás: '+fmt(monthly)+' / mes'+(setup?' + '+fmt(setup)+' de activación.':'.')+' Sin renovación automática.';}
async function init(){try{catalog=await api('catalog');if(token)return;if(!catalog.enabled||!catalog.plans.length||typeof catalog.termsVersion!=='string'||!catalog.termsVersion)throw new Error('La prueba gratuita no está disponible en este momento.');for(const p of catalog.plans)plan.add(new Option(p.name+' · '+fmt(p.monthly)+'/mes',p.key));for(const a of catalog.addons){const l=document.createElement('label'),i=document.createElement('input');l.className='checkbox';i.type='checkbox';i.value=a.key;l.append(i,document.createTextNode(a.name));addons.append(l);}addons.hidden=!catalog.addons.length;$('termsVersion').textContent=catalog.termsVersion;start.hidden=false;status.textContent='';update();}catch(e){if(!token){status.textContent=e.message;$('support').hidden=false;}}}
function busy(form,value){form.querySelector('button').disabled=value;}
let token='';
function openVerification(){
 const next=new URLSearchParams(location.hash.slice(1)).get('verify');
 if(!next)return false;
 token=next;
 history.replaceState(null,'',location.pathname+location.search);
 start.hidden=true;$('support').hidden=true;confirm.reset();
 $('heading').textContent='Confirmá tu cuenta';$('intro').textContent='Creá tu contraseña para iniciar la prueba gratuita.';
 status.textContent='';confirm.hidden=false;return true;
}
window.addEventListener('hashchange',openVerification);
if(!openVerification())init();
start.addEventListener('change',update);
start.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(start);busy(start,true);status.textContent='Enviando enlace…';try{const r=await api('start',{owner:f.get('owner'),email:f.get('email'),business:f.get('business'),industry:f.get('industry'),plan:f.get('plan'),addons:selected(),trialConsent:f.has('consent'),termsVersion:catalog.termsVersion});status.textContent=r.message;start.hidden=true;}catch(e){status.textContent=e.message;}finally{busy(start,false);}});
confirm.addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(confirm);if(f.get('password')!==f.get('repeat')){status.textContent='Las contraseñas no coinciden.';return;}busy(confirm,true);status.textContent='Creando tu negocio…';try{const r=await api('confirm',{token,password:f.get('password')});confirm.reset();confirm.hidden=true;status.textContent=r.message+' Tu prueba dura '+r.days+' días.';}catch(e){status.textContent=e.message;}finally{busy(confirm,false);}});
