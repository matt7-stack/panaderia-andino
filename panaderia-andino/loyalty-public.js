(function(){
'use strict';
const $=id=>document.getElementById(id),D=window.MattsystemLoyaltyDelivery;
let model=null,request=0,loading=false,last=0,token=location.hash.slice(1);
function clear(message){model=null;$('card').hidden=true;$('qrPanel').hidden=true;$('status').textContent=message;$('business').textContent='Mi tarjeta';$('brandInitial').textContent='M';$('refresh').hidden=!D.validToken(token);}
function render(c){
 model=D.cardModel(c);$('business').textContent=model.businessName;$('brandInitial').textContent=model.businessName.slice(0,1).toUpperCase()||'M';
 if(model.logo){const img=document.createElement('img');img.alt='';img.src=model.logo;$('brandInitial').replaceChildren(img);}
 $('program').textContent=model.programName;$('holder').textContent=model.name||'Titular sin nombre';$('digital').dataset.palette=model.palette;
 $('progress').textContent=model.balance+' de '+model.target+' sellos';$('remaining').textContent=model.balance>=model.target?'Premio disponible':'Faltan '+(model.target-model.balance);
 $('reward').textContent=model.reward;$('stamps').replaceChildren(...Array.from({length:model.target},(_,i)=>{const s=document.createElement('span');s.className='stamp'+(i<model.balance?' filled':'');s.textContent=i<model.balance?'✓':i+1;return s;}));
 D.drawQR($('qr'),model.code,window.ZXing);$('code').textContent=model.code;$('status').textContent=c.expired?'Tus sellos vencieron. Consultá con el negocio.':'';$('card').hidden=false;$('refresh').hidden=false;
}
async function refresh(force=false){
 if(loading||(!force&&Date.now()-last<15000))return;
 if(!D.validToken(token)){clear('Enlace de tarjeta inválido.');return;}
 loading=true;last=Date.now();const n=++request;$('refresh').disabled=true;
 try{const result=await fetch('/api/loyalty/card',{method:'POST',credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json'},body:JSON.stringify({token})});
  const body=await result.json();if(n!==request)return;
  if(!result.ok||!body.card){clear(result.status===401?'La vista de pruebas requiere iniciar sesión.':'Tarjeta no disponible. Consultá con el negocio.');return;}
  render(body.card);
 }catch(_){if(n===request)clear('No se pudo consultar la tarjeta. Volvé a intentar.');}finally{if(n===request){loading=false;$('refresh').disabled=false;}}
}
$('refresh').addEventListener('click',()=>void refresh(true));
$('showQr').addEventListener('click',()=>{const open=$('qrPanel').hidden;$('qrPanel').hidden=!open;$('showQr').textContent=open?'Ocultar QR':'Mostrar mi QR';$('showQr').setAttribute('aria-expanded',String(open));});
$('download').addEventListener('click',async()=>{if(!model)return;const current=model;$('download').disabled=true;try{const canvas=await D.artwork(current,window.ZXing);if(model!==current)return;await D.download(canvas);}catch(_){$('status').textContent='No se pudo descargar la tarjeta.';}finally{$('download').disabled=false;}});
window.addEventListener('hashchange',()=>{token=location.hash.slice(1);request++;loading=false;clear('Cargando tarjeta…');void refresh(true);});
window.addEventListener('pageshow',e=>{if(e.persisted)void refresh(true);});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refresh();});
void refresh(true);
})();
