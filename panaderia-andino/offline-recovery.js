'use strict';
// Cold-start fallback only. Never opens an authenticated cached workspace.
(() => {
 const root=document.getElementById('msOfflineEntry');
 if(!root)return;
 const title=root.querySelector('h1'),status=root.querySelector('[role="status"]'),retry=root.querySelector('a');
 const messages={
  es:['No se pudo cargar MATTSYSTEM','Comprobando conexión…','Esperando Internet. Reintentaremos al recuperar la conexión.','No se pudo conectar. Podés volver a intentar.'],
  en:['MATTSYSTEM could not load','Checking connection…','Waiting for internet. We will retry when connected.','Unable to connect. You can try again.'],
  pt:['Não foi possível carregar MATTSYSTEM','Verificando conexão…','Aguardando Internet. Tentaremos novamente ao reconectar.','Não foi possível conectar. Você pode tentar novamente.']
 };
 const lang=document.documentElement.lang,copy=messages[lang]||messages.es;
 const target=['/','/index.html','/app.bundle.html','/acceso'].includes(location.pathname)?location.pathname+location.search+location.hash:'/app.bundle.html';
 retry.href=target;
 // A same-origin entry bypasses historic workers that intercepted only the
 // original paths. Do not unregister workers or clear saved work.
 const alternate='/acceso'+location.search+location.hash;
 const alternateLink=root.querySelector('.ms-recovery-alternate');
 if(alternateLink)alternateLink.href=alternate;
 const counterKey='mattsystem.recovery.attempts';
 let attempts=0,busy=false,timer=null;
 function canReload(){
  // A failed navigation following a successful probe must not become a reload loop.
  // If storage is unavailable, automatic reload is disabled; manual retry still works.
  try{
   const previous=JSON.parse(sessionStorage.getItem(counterKey)||'null');
   const now=Date.now(),count=previous&&now-previous.at<120000?Number(previous.count)||0:0;
   if(count>=3)return false;
   sessionStorage.setItem(counterKey,JSON.stringify({at:now,count:count+1}));return true;
  }catch(_){return false;}
 }
 function schedule(delay){
  clearTimeout(timer);
  if(document.visibilityState==='hidden'||attempts>=4)return;
  timer=setTimeout(check,delay);
 }
 async function check(){
  clearTimeout(timer);
  if(busy||document.visibilityState==='hidden'||attempts>=4)return;
  if(!navigator.onLine){status.textContent=copy[2];return;}
  attempts++;busy=true;title.textContent=copy[0];status.textContent=copy[1];
  const controller=new AbortController(),deadline=setTimeout(()=>controller.abort(),8000);
  try{
   // A static HEAD probe bypasses the service worker and does not touch Neon or a session.
   const result=await fetch('/acceso?msprobe='+Date.now(),{method:'HEAD',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
   if(result.ok&&/text\/html/i.test(result.headers.get('content-type')||'')&&canReload()){
    if(location.pathname+location.search+location.hash===alternate)location.reload();else location.replace(alternate);
    return;
   }
  }catch(_){/* Keep the safe fallback visible. */}
  finally{clearTimeout(deadline);busy=false;}
  status.textContent=navigator.onLine?copy[3]:copy[2];
  if(navigator.onLine)schedule([1500,4000,10000,20000][attempts]||20000);
 }
 retry.addEventListener('click',event=>{
  event.preventDefault();clearTimeout(timer);
  try{sessionStorage.removeItem(counterKey);}catch(_){}
  attempts=0;void check();
 });
 alternateLink?.addEventListener('click',event=>{
  if(!navigator.onLine){event.preventDefault();status.textContent=copy[2];}
 });
 window.addEventListener('online',()=>{attempts=0;schedule(250);});
 window.addEventListener('offline',()=>{clearTimeout(timer);status.textContent=copy[2];});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){attempts=0;schedule(250);}else clearTimeout(timer);});
 if(navigator.onLine)schedule(1000);else status.textContent=copy[2];
})();
