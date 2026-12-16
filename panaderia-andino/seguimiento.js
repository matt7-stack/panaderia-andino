'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const V4=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
 const states={
  pending:['Pedido recibido','El comercio revisará tu pedido y confirmará la disponibilidad.',0],
  confirmed:['Pedido confirmado','El comercio aceptó tu pedido.',1],
  preparing:['En preparación','Tu pedido está siendo preparado.',2],
  ready:['Pedido listo','El comercio marcó tu pedido como listo.',3],
  out_for_delivery:['En camino','Tu pedido salió para la entrega.',4],
  delivered:['Pedido finalizado','El comercio marcó tu pedido como entregado o retirado.',5],
  cancelled:['Pedido cancelado','El comercio canceló este pedido. Consultá directamente con el negocio.',-1]
 };
 const interval=90000;
 let current=null,timer=null,controller=null,generation=0,lastAttempt=0,terminal=false,failed=false,busy=false,backoffUntil=0;
 const cancelTimer=()=>{clearTimeout(timer);timer=null;};
 function parse(){
  const parts=location.hash.slice(1).split('.');
  if(parts.length!==3||parts[0]!=='v1'||!UUID.test(parts[1])||!V4.test(parts[2]))return null;
  return {businessId:parts[1].toLowerCase(),requestId:parts[2].toLowerCase()};
 }
 function setNotice(message){$('notice').textContent=message;$('notice').hidden=!message;}
 function schedule(){
  cancelTimer();
  if(!current||terminal||failed||busy||document.visibilityState!=='visible'||navigator.onLine===false)return;
  timer=setTimeout(()=>load(),Math.max(1000,interval-(Date.now()-lastAttempt)));
 }
 function render(data){
  if(!Object.hasOwn(states,data.status)||typeof data.orderNumber!=='string'||!data.orderNumber||data.orderNumber.length>150)throw Error('invalid response');
  let [title,description,phase]=states[data.status];
  const number=typeof data.displayOrderNumber==='string'&&/^PED-\d{4,}$/.test(data.displayOrderNumber)?data.displayOrderNumber:data.orderNumber;
  $('orderNumber').textContent=number;
  $('orderDate').textContent=typeof data.orderDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(data.orderDate)?data.orderDate.split('-').reverse().join('/'):'';
  $('statusTitle').textContent=title;$('statusDescription').textContent=description;$('orderStatus').dataset.cancelled=String(phase===-1);
  const labels=['Recibido','Confirmado','En preparación','Listo','En camino','Finalizado'];
  // The delivery stage is conditional. A pickup can be completed without a trip.
  const indices=phase===4?[0,1,2,3,4,5]:[0,1,2,3,5];
  $('steps').replaceChildren();
  if(phase>=0)for(const index of indices){const li=document.createElement('li');li.textContent=labels[index];if(index===phase)li.setAttribute('aria-current','step');if(index<phase)li.dataset.passed='true';$('steps').append(li);}
  $('steps').hidden=phase===-1;
  terminal=phase===-1||phase===5;
  $('orderCard').hidden=false;
  $('lastChecked').textContent='Actualizado '+new Date().toLocaleTimeString('es-PY',{hour:'2-digit',minute:'2-digit'})+(terminal?'':' · Se actualiza cada 90 segundos mientras está visible.');
 }
 async function load(){
  if(!current||busy)return;
  if(Date.now()<backoffUntil){setNotice('Esperá unos minutos antes de volver a actualizar.');return;}
  cancelTimer();busy=true;failed=false;lastAttempt=Date.now();const gen=generation;const token=current;const abort=new AbortController();controller=abort;
  $('refresh').disabled=true;setNotice('Consultando el estado…');
  const timeout=setTimeout(()=>abort.abort(),15000);
  try{
   const response=await fetch('/api/catalog/order-status',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(token),credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',signal:abort.signal});
   if(gen!==generation)return;
   if(response.status===404||response.status===403){$('orderCard').hidden=true;terminal=true;failed=true;setNotice('No se encontró el pedido. Comprobá que el enlace esté completo.');return;}
   if(response.status===429){const retry=Number(response.headers.get('Retry-After'));backoffUntil=Date.now()+Math.min(900,Number.isFinite(retry)&&retry>0?retry:300)*1000;throw Error('rate');}
   if(!response.ok)throw Error('server');
   const data=await response.json();if(gen!==generation)return;
   render(data);setNotice('');
  }catch(error){
   if(gen===generation){failed=true;setNotice(error.message==='rate'?'Demasiadas consultas. Esperá unos minutos y volvé a actualizar.':$('orderCard').hidden?'No se pudo consultar el pedido. Volvé a intentar.':'No se pudo actualizar. El estado mostrado corresponde a la última consulta correcta.');}
  }finally{
   clearTimeout(timeout);if(gen===generation){busy=false;controller=null;$('refresh').disabled=false;schedule();}
  }
 }
 function start(){
  generation++;cancelTimer();controller?.abort();controller=null;busy=false;terminal=false;failed=false;backoffUntil=0;current=parse();$('orderCard').hidden=true;$('refresh').disabled=!current;$('copy').hidden=!current;
  if(!current){setNotice('El enlace de seguimiento no es válido o está incompleto. Abrí el enlace que recibiste al hacer el pedido.');return;}
  void load();
 }
 $('refresh').addEventListener('click',()=>void load());
 $('copy').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(location.href);$('copy').textContent='Enlace copiado';}catch(_){$('copy').textContent='Copiá el enlace desde la barra del navegador';}});
 window.addEventListener('hashchange',start);
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')cancelTimer();else schedule();});
 window.addEventListener('offline',cancelTimer);
 window.addEventListener('online',()=>{if(!failed)schedule();});
 start();
})();
