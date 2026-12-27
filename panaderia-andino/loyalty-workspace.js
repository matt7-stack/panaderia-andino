/* Optional loyalty workspace. Session-scoped, no persistent local customer data. */
(function(){
'use strict';
const $=s=>document.querySelector(s),user=()=>window.PanaderiaAuth?.user;
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const codeValid=v=>/^VIP-[A-F0-9]{24}$/i.test(String(v||'').trim());
const eligible=u=>!!u?.businessId&&u.license?.valid===true&&u.isPlatformAdmin!==true&&u.is_platform_admin!==true&&(u.role==='admin'||u.permissions?.['loyalty.operate']===true);
const scope=u=>eligible(u)?JSON.stringify([u.id,u.businessId,u.role,u.license.code,u.permissions?.['loyalty.operate']===true]):null;
let entitlement=null,session=null,revision=0,authRev=0,view=null,busy=false,pending=null;
function canAccess(u=user()){return eligible(u)&&session===scope(u)&&entitlement?.enabled===true;}
function active(){return canAccess()&&$('#page-fidelidad')?.classList.contains('active');}
function setStatus(text){const p=$('#msLoyaltyStatus');if(p)p.textContent=text;}
function canLinkSale(){return canAccess()&&entitlement?.settings?.enabled===true;}
function saleField(){return canLinkSale()?'<details class="border rounded p-2" data-loyalty-sale><summary>Tarjeta de fidelidad (opcional)</summary><div class="d-flex gap-2 align-items-end mt-2"><label class="flex-grow-1">Código de tarjeta<input name="loyaltyCode" class="form-control" autocomplete="off" maxlength="28" placeholder="VIP-…"></label><button type="button" aria-label="Escanear tarjeta de fidelidad" class="btn btn-outline-bakery" data-loyalty-sale-camera><i class="bi bi-camera"></i></button></div><p class="small mb-0" data-loyalty-sale-status role="status"></p></details>':'';}
function syncSaleFields(){for(const slot of document.querySelectorAll('[data-loyalty-sale-slot]')){if(!canLinkSale())slot.replaceChildren();else if(!slot.querySelector('[data-loyalty-sale]'))slot.innerHTML=saleField();slot.hidden=!canLinkSale();}}
function nav(){const link=$('[data-page-link="fidelidad"]');if(link){link.hidden=!canAccess();link.setAttribute('aria-hidden',String(link.hidden));}syncSaleFields();}
function reset(){revision++;authRev++;entitlement=null;session=null;view=null;busy=false;pending=null;$('#msLoyaltyContent')?.replaceChildren();nav();}
async function request(url='/api/business/loyalty',method='GET',data){return window.PanaderiaAuth.api(url,{method,...(data?{body:JSON.stringify(data)}:{})});}
async function refresh(){
 const current=scope(user()),run=++authRev;
 if(current!==session){entitlement=null;view=null;busy=false;pending=null;$('#msLoyaltyContent')?.replaceChildren();}
 session=current;nav();if(!current)return;
 try{const result=await request();if(run!==authRev||scope(user())!==current)return;entitlement=result;nav();if(active())render(result);}
 catch(_){if(run!==authRev||scope(user())!==current)return;entitlement=null;nav();$('#msLoyaltyContent')?.replaceChildren();}
}
function stampInfo(c){const balance=Number(c?.balance||0),target=Number(c?.target||5);return {balance:c?.expired?0:balance,target,shown:c?.expired?0:Math.max(0,balance)};}
const styles=`#msLoyaltyContent{display:grid;gap:12px;min-width:0}.ms-loyalty-panel{padding:14px;border:1px solid var(--line,#dedbe9);border-radius:13px;min-width:0;background:var(--surface,#fff)}[data-mattsystem-theme="dark"] .ms-loyalty-panel{background:var(--card-bg,#27223d)}.ms-loyalty-panel h2,.ms-loyalty-panel h3{font-size:1rem;margin:0 0 10px}.ms-loyalty-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}.ms-loyalty-row{display:flex;gap:8px;align-items:end;flex-wrap:wrap}.ms-loyalty-row label{flex:1;min-width:130px;display:grid;gap:4px}.ms-loyalty-row button{min-height:44px}.ms-loyalty-card{padding:18px;border-radius:16px;color:#fff;background:radial-gradient(ellipse at top right,#51442e,transparent 60%),#191a24;border:1px solid #b89c5f;display:grid;gap:12px;min-width:0;overflow:hidden}.ms-loyalty-card[data-palette=purple]{background:radial-gradient(ellipse at top right,#7250a9,transparent 70%),#25203e}.ms-loyalty-card[data-palette=teal]{background:radial-gradient(ellipse at top right,#227c73,transparent 70%),#102f35}.ms-loyalty-card strong,.ms-loyalty-card h2{color:#f3d58f}.ms-loyalty-card h2{font-size:1.4rem;margin:0;overflow-wrap:anywhere}.ms-loyalty-code{font-size:.78rem;overflow-wrap:anywhere;letter-spacing:.03em}.ms-loyalty-card p{margin:0;overflow-wrap:anywhere}.ms-loyalty-qr{display:inline-grid;place-items:center;background:#fff;padding:5px;border-radius:8px;width:104px;min-height:104px}.ms-loyalty-qr svg{width:94px;height:94px}.ms-loyalty-card-top{display:flex;justify-content:space-between;align-items:start;gap:10px}.ms-loyalty-card-top>div:first-child{min-width:0}.ms-loyalty-stamps{display:grid;grid-template-columns:repeat(auto-fit,minmax(31px,1fr));gap:5px}.ms-loyalty-stamp{display:grid;place-items:center;min-height:34px;border:1px dashed #cab98b;border-radius:8px}.ms-loyalty-stamp.filled{background:#f3d58f;color:#24212a;border-style:solid;font-weight:800}.ms-loyalty-history{margin:0;padding:0;list-style:none}.ms-loyalty-history li{padding:8px 0;border-top:1px solid var(--line,#dedbe9);display:flex;justify-content:space-between;align-items:center;gap:8px}.ms-loyalty-history li span{overflow-wrap:anywhere;min-width:0}.ms-loyalty-history small{display:block}.ms-loyalty-panel summary{cursor:pointer;font-weight:700;min-height:40px}.ms-loyalty-actions{display:flex;gap:8px;flex-wrap:wrap}.ms-loyalty-actions button{flex:1;min-height:44px}.ms-loyalty-status{min-height:1.3em;margin:0;font-size:.85rem}.ms-loyalty-card small{color:#e8dec9}@media(max-width:740px){.ms-loyalty-grid{grid-template-columns:1fr}.ms-loyalty-panel{padding:12px}.ms-loyalty-card{padding:14px}}@media(max-width:350px){.ms-loyalty-row button{flex:1}.ms-loyalty-card-top{flex-wrap:wrap}}`;
function installStyle(){if($('#msLoyaltyStyle'))return;const s=document.createElement('style');s.id='msLoyaltyStyle';s.textContent=styles;document.head.append(s);}
function render(result,msg=''){
 if(!active())return;const host=$('#msLoyaltyContent');if(!host)return;installStyle();
 view=result;entitlement={enabled:result.enabled===true,settings:result.settings};syncSaleFields();const p=result.settings||{},c=result.card,owner=result.canManage===true&&user()?.role==='admin',st=stampInfo(c),enabled=p.enabled===true;
 const config=owner?`<details class="ms-loyalty-panel" ${!enabled?'open':''}><summary>Configurar programa</summary><form id="msLoyaltyConfig"><div class="ms-loyalty-row"><label>Estado<select name="enabled" class="form-select"><option value="true" ${enabled?'selected':''}>Activado</option><option value="false" ${!enabled?'selected':''}>Pausado</option></select></label><label>Sellos para el premio<input class="form-control" name="target" type="number" min="2" max="20" required value="${esc(p.target||5)}"></label></div><div class="ms-loyalty-row mt-2"><label>Nombre del programa<input class="form-control" name="name" maxlength="40" required value="${esc(p.name||'Cliente VIP')}"></label><label>Premio<input class="form-control" name="reward" maxlength="100" required value="${esc(p.reward||'')}"></label></div><div class="ms-loyalty-row mt-2"><label>Días sin visitas<input class="form-control" name="expiryDays" type="number" min="0" max="365" required value="${esc(p.expiryDays||0)}"></label><label>Diseño<select name="palette" class="form-select">${[['gold','Negro y dorado'],['purple','Violeta'],['teal','Verde']].map(([v,l])=>'<option value="'+v+'" '+(p.palette===v?'selected':'')+'>'+l+'</option>').join('')}</select></label></div><p class="small text-muted my-2">0 días = sin vencimiento. Las reglas nuevas se aplican al siguiente ciclo o a tarjetas nuevas.</p><button class="btn btn-bakery w-100" type="submit">Guardar programa</button></form></details>`:'';
 const preview=c?`<article class="ms-loyalty-card" id="msLoyaltyCard" data-palette="${esc(c.palette)}"><div class="ms-loyalty-card-top"><div><strong>${esc(user()?.businessName||'Mi negocio')}</strong><h2>${esc(c.program_name)}</h2><p>${esc(c.display_name||'Titular sin nombre')}</p></div><span class="ms-loyalty-qr" id="msLoyaltyQR" aria-label="Código QR"></span></div><div class="ms-loyalty-code">${esc(c.code)}</div><strong>${st.shown} de ${st.target} sellos · ${st.shown>=st.target?'Premio disponible':'Faltan '+(st.target-st.shown)}</strong><div class="ms-loyalty-stamps" aria-hidden="true">${Array.from({length:st.target},(_,i)=>'<span class="ms-loyalty-stamp '+(i<st.shown?'filled':'')+'">'+(i<st.shown?'✓':i+1)+'</span>').join('')}</div><p>Premio: ${esc(c.reward)}</p><small>${c.expired?'Sellos vencidos; el próximo crédito inicia un ciclo nuevo.':c.expiry_days?'Plazo sin visitas: '+Number(c.expiry_days)+' días.':'Sin vencimiento de sellos.'}${st.balance<0?' Ajustes pendientes: '+Math.abs(st.balance)+'.':''}</small></article><div class="ms-loyalty-actions mt-2"><button type="button" class="btn btn-outline-bakery" data-loyalty-action="download">Descargar imagen</button><button type="button" class="btn btn-outline-bakery" data-loyalty-action="print">Imprimir tarjeta</button><button type="button" class="btn btn-outline-bakery" data-loyalty-action="copy">Copiar código</button>${enabled&&c.public_token?'<button type="button" class="btn btn-bakery" data-loyalty-action="copy-link">Copiar enlace</button><button type="button" class="btn btn-outline-bakery" data-loyalty-action="whatsapp">WhatsApp</button>':''}${owner?(c.public_token?'<button type="button" class="btn btn-outline-danger" data-loyalty-action="revoke-share">Desactivar enlace</button>':enabled?'<button type="button" class="btn btn-bakery" data-loyalty-action="share">Crear enlace privado</button>':''):''}</div>`:'<div class="empty-state compact"><strong>Buscá o emití una tarjeta</strong></div>';
 const actionPanel=c&&enabled?`<form class="ms-loyalty-panel" id="msLoyaltyCredit"><h3>Acreditar sello</h3><div class="ms-loyalty-row"><label>Tipo<select name="source" class="form-select"><option value="sale">Venta registrada</option><option value="visit">Visita / servicio</option></select></label><label>Referencia única<input name="reference" class="form-control" required maxlength="100" placeholder="N.º de venta o visita"></label></div><button class="btn btn-bakery w-100 mt-2" type="submit" ${st.shown>=st.target?'disabled':''}>Registrar sello</button></form><button class="btn btn-bakery w-100" type="button" data-loyalty-action="redeem" ${st.shown<st.target?'disabled':''}>Canjear premio</button>`:'';
 const history=owner&&c?`<details class="ms-loyalty-panel"><summary>Actividad y correcciones</summary><ul class="ms-loyalty-history">${(result.events||[]).map(e=>'<li><span><strong>'+esc({credit:'Sello acreditado',redeem:'Premio canjeado',expire:'Sellos vencidos',void:'Corrección'}[e.event_type]||e.event_type)+'</strong><small>'+esc(e.reference||e.reward||'')+' · '+esc(new Date(e.created_at).toLocaleString('es-PY'))+'</small></span>'+(e.can_void&&enabled?'<button class="btn btn-outline-danger btn-sm" type="button" data-loyalty-action="void" data-event="'+esc(e.id)+'">Corregir</button>':'')+'</li>').join('')||'<li>Sin movimientos.</li>'}</ul></details>`:'';
 host.innerHTML=`<p class="ms-loyalty-status" id="msLoyaltyStatus" role="status">${esc(msg)}</p>${config}${owner&&result.canRecover?'<div class="ms-loyalty-panel"><button type="button" class="btn btn-outline-bakery w-100" data-loyalty-action="recover"><i class="bi bi-clock-history"></i> Recuperar fidelidad desde una copia</button></div>':''}${enabled||owner?`<div class="ms-loyalty-grid"><div>${preview}</div><div class="d-grid gap-2"><div class="ms-loyalty-panel"><form id="msLoyaltySearch"><div class="ms-loyalty-row"><label>Buscar tarjeta<input name="code" class="form-control" maxlength="28" autocomplete="off" placeholder="VIP-…" value="${esc(c?.code||'')}" required></label><button type="submit" class="btn btn-bakery">Buscar</button><button type="button" class="btn btn-outline-bakery" data-loyalty-action="camera" aria-label="Escanear tarjeta"><i class="bi bi-camera"></i></button></div></form></div>${owner&&enabled?`<form id="msLoyaltyIssue" class="ms-loyalty-panel"><h3>Nueva tarjeta</h3><div class="ms-loyalty-row"><label>Nombre (opcional)<input name="name" class="form-control" maxlength="80" autocomplete="off"></label><button type="submit" class="btn btn-bakery">Emitir</button></div></form>`:''}${actionPanel}</div></div>${history}`:'<div class="ms-loyalty-panel">Programa pausado.</div>'}`;
 if(c&&codeValid(c.code)){const qr=$('#msLoyaltyQR'),current=scope(user());window.MattsystemBarcodeCamera?.loadLibrary().then(z=>{if(active()&&scope(user())===current&&qr?.isConnected&&view?.card?.code===c.code){qr.replaceChildren();const svg=new z.BrowserQRCodeSvgWriter().write(c.code,94,94);qr.append(svg);}}).catch(()=>{if(qr?.isConnected)qr.textContent='Código manual';});}
}
async function load(code,msg=''){
 if(!active())return;const current=scope(user()),run=++revision;
 if(code&&!codeValid(code)){setStatus('Ingresá un código de tarjeta válido.');return;}
 try{const result=await request('/api/business/loyalty'+(code?'?code='+encodeURIComponent(code.trim()):''));if(run!==revision||scope(user())!==current||!active())return;if(!result.enabled){reset();return;}render(result,msg);}
 catch(e){if(run===revision&&scope(user())===current&&active())setStatus(e.message||'No se pudo cargar la tarjeta.');}
}
function lock(on){busy=on;const root=$('#msLoyaltyContent');if(root)for(const btn of root.querySelectorAll('button')){if(on){btn.dataset.loyaltyPreviousDisabled=String(btn.disabled);btn.disabled=true;}else if(btn.dataset.loyaltyPreviousDisabled!==undefined){btn.disabled=btn.dataset.loyaltyPreviousDisabled==='true';delete btn.dataset.loyaltyPreviousDisabled;}}}
async function mutate(payload,method='POST'){
 if(busy||!active())return;const current=scope(user()),fingerprint=JSON.stringify(payload);
 if(method==='POST'){if(!pending||pending.fingerprint!==fingerprint)pending={fingerprint,requestId:crypto.randomUUID()};payload={...payload,requestId:pending.requestId};}
 lock(true);setStatus('Guardando…');
 try{const result=await request('/api/business/loyalty',method,payload);if(scope(user())!==current||!active())return;pending=null;
   if(method==='PUT'){render(result,'Programa guardado.');return;}
   await load(result.code||payload.code,({issue:'Tarjeta emitida.',credit:'Sello acreditado.',redeem:'Premio canjeado. No modifica la caja.',void:'Corrección registrada.',share:'Enlace privado habilitado.',revoke_share:'Enlace desactivado.'})[payload.action]||'Guardado.');
 }catch(e){if(scope(user())===current&&active())setStatus(e.message||'No se pudo confirmar. Reintentá la misma operación.');}
 finally{if(scope(user())===current)lock(false);}
}
document.addEventListener('submit',event=>{
 const f=event.target;if(!['msLoyaltySearch','msLoyaltyConfig','msLoyaltyIssue','msLoyaltyCredit'].includes(f.id))return;event.preventDefault();if(!active()||busy)return;
 const data=Object.fromEntries(new FormData(f));
 if(f.id==='msLoyaltySearch'){void load(String(data.code));return;}
 if(f.id==='msLoyaltyConfig'&&view?.canManage){void mutate({...data,enabled:data.enabled==='true',target:Number(data.target),expiryDays:Number(data.expiryDays)},'PUT');return;}
 if(f.id==='msLoyaltyIssue'&&view?.canManage){void mutate({action:'issue',name:data.name});return;}
 if(f.id==='msLoyaltyCredit'&&view?.card){void mutate({action:'credit',code:view.card.code,source:data.source,reference:data.reference});}
});
async function recoverLoyalty(){
 if(busy||!active()||!view?.canRecover||user()?.role!=='admin')return;
 const current=scope(user());lock(true);setStatus('Buscando copias…');
 try{
   const result=await request('/api/business/backups');
   if(!active()||scope(user())!==current)return;
   const choices=(result.backups||[]).filter(b=>b.has_loyalty===true);
   if(!choices.length){setStatus('Todavía no hay copias con fidelidad.');return;}
   const dialog=document.createElement('dialog');dialog.className='ms-loyalty-panel';dialog.style.maxWidth='min(420px,calc(100% - 24px))';
   dialog.innerHTML='<form method="dialog"><h3>Recuperar fidelidad</h3><label class="d-block">Copia<select name="backup" class="form-select mt-1">'+choices.map(b=>'<option value="'+esc(b.id)+'">'+esc(new Date(b.created_at).toLocaleString('es-PY')+' · '+(b.label||'Respaldo'))+'</option>').join('')+'</select></label><p class="small mt-2">Solo para una pérdida total del historial. El programa quedará pausado; los enlaces anteriores no se recuperan. Compará los canjes posteriores a la fecha de la copia antes de reactivar.</p><label class="d-flex align-items-start gap-2"><input type="checkbox" required name="confirmed"> Confirmo que revisaré los canjes posteriores a la copia.</label><div class="d-flex gap-2 mt-3"><button class="btn btn-outline-secondary" type="button" data-cancel>Cancelar</button><button class="btn btn-bakery" value="recover">Recuperar</button></div></form>';
   document.body.append(dialog);
   const selected=await new Promise(resolve=>{dialog.querySelector('[data-cancel]').onclick=()=>dialog.close('cancel');dialog.addEventListener('close',()=>{const f=dialog.querySelector('form');resolve(dialog.returnValue==='recover'&&f.elements.confirmed.checked?f.elements.backup.value:null);dialog.remove();},{once:true});dialog.showModal();});
   if(!selected||!active()||scope(user())!==current){setStatus('');return;}
   const receipt=await request('/api/business/backups','POST',{action:'recover_loyalty',backupId:selected,confirmed:true});
   if(active()&&scope(user())===current&&receipt.ok&&receipt.paused)await load(null,'Recuperadas '+receipt.cards+' tarjetas y '+receipt.events+' movimientos. Programa pausado: revisá los canjes antes de activarlo.');
 }catch(e){if(active()&&scope(user())===current)setStatus(e.message||'No se pudo recuperar. No repitas sin verificar el programa.');}
 finally{if(scope(user())===current)lock(false);}
}
document.addEventListener('click',event=>{
 const b=event.target.closest?.('[data-loyalty-action]');if(!b||!active()||busy)return;const action=b.dataset.loyaltyAction,c=view?.card;
 if(action==='recover'){void recoverLoyalty();return;}
 if(action==='camera'){const current=scope(user()),button=b;window.MattsystemBarcodeCamera?.open({formats:['QR_CODE','CODE_128','CODE_39'],isCurrent:()=>active()&&scope(user())===current&&button.isConnected,onError:setStatus,onCode:code=>void load(code)});return;}
 if(!c)return;
 if(action==='copy'){navigator.clipboard?.writeText(c.code).then(()=>setStatus('Código copiado.'),()=>setStatus('No se pudo copiar; usá el código visible.'));return;}
 if(action==='share'&&view.canManage&&view.settings?.enabled&&confirm('¿Habilitar enlace privado? Cualquiera que tenga el enlace verá el nombre y los sellos, pero no podrá modificarlos.')){void mutate({action:'share',code:c.code});return;}
 if(action==='revoke-share'&&view.canManage&&confirm('¿Desactivar este enlace? La tarjeta y los sellos se conservarán.')){void mutate({action:'revoke_share',code:c.code});return;}
 const D=window.MattsystemLoyaltyDelivery;
 if((action==='copy-link'||action==='whatsapp')&&D?.validToken(c.public_token)&&view.settings?.enabled){
   const url=D.link(c.public_token);
   if(action==='whatsapp'){window.open(D.whatsapp(url),'_blank','noopener,noreferrer');return;}
   if(navigator.clipboard?.writeText)navigator.clipboard.writeText(url).then(()=>setStatus('Enlace copiado.'),()=>window.prompt('Copiá el enlace privado:',url));else window.prompt('Copiá el enlace privado:',url);
   return;
 }
 if(action==='print'||action==='download'){
   if(!D){setStatus('Actualizá la aplicación para entregar tarjetas.');return;}
   const popup=action==='print'?window.open('','_blank','width=480,height=360'):null;
   if(action==='print'&&!popup){setStatus('Permití la ventana de impresión.');return;}
   if(popup)popup.opener=null;
   const current=scope(user()),code=c.code,stillCurrent=()=>active()&&scope(user())===current&&view?.card?.code===code;
   lock(true);setStatus('Preparando tarjeta…');
   (async()=>{try{
      const z=await window.MattsystemBarcodeCamera.loadLibrary(),canvas=await D.artwork(D.cardModel(c,user()?.businessName),z);
      if(!stillCurrent()){popup?.close();return;}
      if(action==='print')D.printCard(popup,canvas);else await D.download(canvas);
      if(stillCurrent())setStatus(action==='print'?'Tarjeta lista para imprimir.':'Imagen descargada.');
   }catch(_){popup?.close();if(stillCurrent())setStatus('No se pudo preparar la tarjeta. Reintentá.');}
   finally{if(stillCurrent())lock(false);}})();return;
 }
 if(action==='redeem'&&confirm('¿Confirmás entregar el premio? Esta acción no registra un cobro.'))void mutate({action:'redeem',code:c.code});
 if(action==='void'&&view.canManage&&confirm('¿Confirmás corregir este sello? Quedará registrado en el historial.'))void mutate({action:'void',code:c.code,eventId:b.dataset.event});
});
document.addEventListener('keydown',event=>{if(event.key==='Enter'&&event.target?.matches?.('input[name=loyaltyCode]')){event.preventDefault();}});
document.addEventListener('click',event=>{
 const button=event.target.closest?.('[data-loyalty-sale-camera]');if(!button||!canLinkSale())return;
 const section=button.closest('[data-loyalty-sale]'),input=section?.querySelector('input[name=loyaltyCode]'),status=section?.querySelector('[data-loyalty-sale-status]'),current=scope(user());
 const currentView=()=>canLinkSale()&&scope(user())===current&&button.isConnected;
 window.MattsystemBarcodeCamera?.open({formats:['QR_CODE','CODE_128','CODE_39'],isCurrent:currentView,onError:m=>{if(currentView())status.textContent=m;},onCode:value=>{if(!currentView())return;if(!codeValid(value)){status.textContent='Código de tarjeta inválido.';return;}input.value=value.trim().toUpperCase();status.textContent='Tarjeta vinculada a esta venta.';}});
});
window.MattsystemLoyalty={canAccess,eligible,canLinkSale,saleField};
window.addEventListener('panaderia:authenticated',()=>void refresh());
window.addEventListener('panaderia:logout',reset);
window.addEventListener('panaderia:business-addons-ready',()=>{if(scope(user())!==session||!entitlement?.enabled)void refresh();});
window.addEventListener('panaderia:pagenavigate',e=>{if(e.detail?.page==='fidelidad'&&canAccess())void load();else if(!active()){revision++;view=null;busy=false;$('#msLoyaltyContent')?.replaceChildren();}});
Promise.resolve(window.PanaderiaAuthReady).then(()=>{if(scope(user())!==session)void refresh();});
})();
