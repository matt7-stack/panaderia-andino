'use strict';
(()=>{
 const key='ms_storage_py_v1';
 function read(){try{return localStorage.getItem(key);}catch(_){return null;}}
 function show(){
  if(document.getElementById('msStorageBox'))return;
  const box=document.createElement('aside');
  box.id='msStorageBox';box.setAttribute('aria-label','Privacidad y almacenamiento');
  const root=box.attachShadow({mode:'open'});
  root.innerHTML='<style>section{font:14px/1.45 system-ui;color:#191939;background:white;box-shadow:0 6px 32px #10102245;border:1px solid #ddd7f0;border-top:4px solid #e4b846;border-radius:16px;padding:15px;position:fixed;z-index:2147483600;inset:auto max(12px,env(safe-area-inset-right)) calc(10px + max(var(--ms-bar,0px),env(safe-area-inset-bottom,0px))) auto;box-sizing:border-box;overflow-wrap:anywhere;max-width:min(407px,calc(100vw - max(12px,env(safe-area-inset-left,0px)) - max(12px,env(safe-area-inset-right,0px))));max-height:45vh;max-height:clamp(72px,calc(var(--ms-screen,100dvh) - max(var(--ms-bar,0px),env(safe-area-inset-bottom,0px)) - var(--ms-head,0px) - 134px),52dvh);overscroll-behavior:contain;overflow:auto}strong{font-size:17px}p{margin:6px 0 12px}div{display:flex;flex-wrap:wrap;gap:8px}button{flex:1;min-width:min(100%,114px);overflow-wrap:anywhere;min-height:44px;padding:6px;background:#513597;border:none;border-radius:10px;font:600 14px system-ui;color:white;cursor:pointer}a{color:#41258f}summary{cursor:pointer;padding:7px 0}</style><section><strong>Tu privacidad</strong><p>Usamos cookies para mantener la sesión y reconocer dispositivos. El catálogo conserva los productos de tu carrito por 24 horas, salvo que desactives esa opción.</p><div><button id="yes">Aceptar</button><button id="no">Rechazar opcionales</button></div><details><summary>Configurar preferencias</summary><p>Podés bloquear las cookies de sesión en tu navegador. Esto puede impedir el acceso. Guardamos tu elección en este dispositivo.</p><label><input type="checkbox"> Recordar carrito</label> <button id="save">Guardar</button></details><a href="/legal-cookies.html" target="_blank" rel="noopener">Más información</a></section>';
  const check=root.querySelector('input');check.checked=read()!=='no';
  root.addEventListener('click',event=>{
   const id=event.target.id;if(!['yes','no','save'].includes(id))return;
   const yes=id==='yes'||id==='save'&&check.checked;
   try{localStorage.setItem(key,yes?'yes':'no');
    if(!yes)for(const k of Object.keys(localStorage)){
     if(!k.startsWith('mattsystem:catalog-cart:v1:'))continue;
     try{if(!JSON.parse(localStorage.getItem(k))?.pending)localStorage.removeItem(k);}catch(_){localStorage.removeItem(k);}
    }
   }catch(_){}
   box.remove();window.dispatchEvent(new Event('ms-storage-change'));
  });
  document.body.append(box);
  if(window.ResizeObserver&&document.getElementById('authGate')){
   const section=root.querySelector('section');
   const observer=new ResizeObserver(()=>{
    if(box.isConnected)document.documentElement.style.setProperty('--ms-notice',Math.ceil(section.getBoundingClientRect().height+18)+'px');
   });
   observer.observe(section);
   window.addEventListener('ms-storage-change',()=>{
    observer.disconnect();document.documentElement.style.removeProperty('--ms-notice');
   },{once:true});
  }
 }
 document.addEventListener('click',e=>{if(e.target.closest('[data-storage-settings]'))show();});
 window.addEventListener('ms-open-storage',show);
 if(!read()&&!document.getElementById('catalogGrid'))show();
})();
