const MATTSYSTEM_BUILD = '2026.12.06-r8';
const CACHE_NAME = 'mattsystem-pwa-v71';
const APP_SHELL = ['/app.bundle.html', '/offline-recovery.js?v=1', '/addon-recommendations.js', '/employee-access.js', '/employee-workspace.js', '/barcode-camera.js', '/loyalty-delivery.js', '/loyalty-workspace.js', '/zxing-0.21.3.min.js', '/erp-modules.js', '/admin-nav.js', '/admin-operations.js?v=1', '/admin-contracts.js', '/legal-center.js', '/storage-choice.js', '/business-expenses.js', '/business-improvements.js', '/quick-guide.js', '/matt-ai.js?v=67', '/matt-ai-admin.js?v=69', '/operations-tools.js?v=2', '/security-overview.js', '/technical-center.js?v=1', '/client-shell.js?v=20261220-1', '/backup-crypto.js', '/backup-recovery.html', '/backup-recovery.js', '/manifest.webmanifest', '/icons/pwa-180.png?v=1', '/icons/pwa-192.png?v=1', '/icons/pwa-512.png?v=1', '/icons/icon.svg?v=4', '/icons/brand-security.svg?v=1', '/icons/brand-ai.svg?v=1', '/icons/brand-cloud.svg?v=1', '/icons/brand-analytics.svg?v=1', '/icons/brand-support.svg?v=1', '/icons/brand-license.svg?v=1', '/icons/brand-backup.svg?v=1'];
const APP_SHELL_PATHS = new Set(APP_SHELL.map(path => new URL(path, self.location.origin).pathname));
const VERSIONED_SHELL = new Set(APP_SHELL.filter(path=>new URL(path,self.location.origin).searchParams.has('msasset')));

async function assetMatches(response,asset){
  if(!response?.ok)return false;
  const expected=new URL(asset,self.location.origin).searchParams.get('msasset');
  if(!/^[a-f0-9]{64}$/.test(expected||''))return false;
  const bytes=await response.clone().arrayBuffer();
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return [...new Uint8Array(digest)].map(byte=>byte.toString(16).padStart(2,'0')).join('')===expected;
}

async function installShell(){
  const cache=await caches.open(CACHE_NAME);
  try{
    await cache.addAll(APP_SHELL.map(asset=>new Request(new URL(asset,self.location.origin).href,{cache:'reload',credentials:'same-origin'})));
    if(VERSIONED_SHELL.size){
      // Reject partial or mixed deployments; the previous worker remains active.
      const shell=await cache.match('/app.bundle.html');
      if(!shell||!(await shell.text()).includes('name="mattsystem-build" content="'+MATTSYSTEM_BUILD+'"'))throw Error('PWA shell build mismatch');
      for(const asset of VERSIONED_SHELL){
        if(!await assetMatches(await cache.match(asset),asset))throw Error('PWA asset integrity mismatch: '+asset);
      }
    }
  }catch(error){
    await caches.delete(CACHE_NAME).catch(()=>{});
    throw error;
  }
}


self.addEventListener('install', (event) => {
  event.waitUntil(
    installShell().then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key.startsWith('mattsystem-pwa-') && key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

// Retry only transient document failures. Never substitute a cached private shell,
// and never retry operations, authentication, API calls, or public storefronts.
async function freshNavigation(request,url){
  const retryable=new Set([408,425,500,502,503,504]);
  for(let attempt=0;attempt<2;attempt++){
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),attempt===0?15000:20000);
    try{
      let response;
      if(url.pathname==='/app.bundle.html'&&attempt===0){
        const fresh=new URL(url.href);
        fresh.searchParams.set('msnav',MATTSYSTEM_BUILD+'-'+Date.now()+'-'+attempt);
        response=await fetch(fresh.href,{credentials:'same-origin',cache:'no-store',redirect:'follow',signal:controller.signal});
      }else response=await fetch(request,{cache:'no-store',signal:controller.signal});
      if(!retryable.has(response.status))return response;
    }catch(_){/* A single transient network failure should not strand startup. */}
    finally{clearTimeout(timeout);}
    if(self.navigator?.onLine===false)break;
    if(attempt===0)await new Promise(resolve=>setTimeout(resolve,350));
  }
  // If the original launch path is unavailable but the same-origin
  // alternate app responds, let the browser navigate there directly.
  // Do not rely on a cached recovery script for this online recovery.
  if(self.navigator?.onLine!==false){
    const alternate=new URL('/acceso',url.origin);
    alternate.search=url.search;
    alternate.hash=url.hash;
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),8000);
    try{
      const response=await fetch(alternate.href,{method:'HEAD',credentials:'same-origin',cache:'no-store',redirect:'error',signal:controller.signal});
      if(response.ok&&/text\/html/i.test(response.headers.get('content-type')||'')){
        return new Response(null,{status:302,headers:{Location:alternate.href,'Cache-Control':'no-store'}});
      }
    }catch(_){/* A true disconnect still gets the safe local recovery screen. */}
    finally{clearTimeout(timeout);}
  }
  return offlineEntry(request);
}

// A cold offline start cannot authenticate a session. Show a self-contained,
// non-sensitive recovery document instead of booting code that requires CDNs and the API.
function offlineEntry(request){
  const preferred=(request.headers.get('accept-language')||'es').toLowerCase().split(/[,;-]/)[0];
  const messages={
    es:['Sin conexión con MATTSYSTEM','No se pudo conectar al servidor. Tus datos guardados siguen protegidos. Si tenías un formulario abierto, conservá esa ventana hasta recuperar Internet.','Volver a intentar','Abrir acceso alternativo'],
    en:['MATTSYSTEM is not connected','The server could not be reached. Your saved data remains protected. If a form was open, keep that window open until you reconnect.','Try again','Open alternate access'],
    pt:['MATTSYSTEM sem conexão','Não foi possível conectar ao servidor. Seus dados salvos continuam protegidos. Se um formulário estiver aberto, mantenha essa janela aberta até reconectar.','Tentar novamente','Abrir acesso alternativo']
  };
  const lang=Object.hasOwn(messages,preferred)?preferred:'es',[title,description,retry,alternate]=messages[lang];
  const markup=`<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#172438"><title>MATTSYSTEM · ${title}</title><link rel="manifest" href="/manifest.webmanifest"><style>html{box-sizing:border-box;color-scheme:light dark}*,*:before,*:after{box-sizing:inherit}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;background:#10182e;color:#f1f5ff;padding:22px;font:16px/1.55 system-ui,sans-serif}main{width:min(100%,420px);text-align:center}img{width:76px;height:76px;border-radius:18px}h1{font-size:clamp(23px,6vw,30px);line-height:1.18;margin:22px 0 12px}p{color:#c5cde1;max-width:36ch;margin:0 auto 24px}a{display:inline-flex;min-height:48px;padding:12px 24px;align-items:center;justify-content:center;border-radius:9px;background:#6450bd;color:white;text-decoration:none;font-weight:700}a:focus-visible{outline:3px solid #f2d991;outline-offset:4px}.ms-recovery-alternate{display:block;margin:16px auto 0;background:transparent;color:#dcd4ff;text-decoration:underline;padding:8px}.ms-recovery-status{font-size:13px;margin:14px auto 0;min-height:1.55em}</style></head><body><main id="msOfflineEntry"><img src="/icons/pwa-192.png?v=1" width="76" height="76" alt="MATTSYSTEM"><h1>${title}</h1><p>${description}</p><a href="/app.bundle.html">${retry}</a><a class="ms-recovery-alternate" href="/acceso">${alternate}</a><p class="ms-recovery-status" role="status" aria-live="polite"></p></main><script src="/offline-recovery.js?v=1" defer></script></body></html>`;
  return new Response(markup,{status:200,headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; script-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",'X-Content-Type-Options':'nosniff','X-Robots-Tag':'noindex, nofollow'}});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  // Las operaciones y datos siempre se consultan al servidor; nunca se guardan en caché.
  if (request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  // Los documentos legales nunca deben caer en la página de inicio sin conexión.
  if (/^\/legal(?:-(?:terminos|privacidad|cookies))?\.html$/.test(url.pathname)) return;

  // El portal comercial debe consultar datos vigentes y nunca caer en el sistema privado.
  if(url.pathname==='/comercial.html'||url.pathname==='/commercial-portal.js'||url.pathname==='/demo.html'||url.pathname==='/equipo.html'||url.pathname==='/diagnostico.html')return;

  // Never serve an authenticated shell as a public storefront fallback.
  if(url.pathname==='/fidelidad.html'||url.pathname==='/catalogo.html'||url.pathname.startsWith('/catalogo/'))return;
  // Private tracking links are network-only and must never fall back to the authenticated shell.
  if(url.pathname==='/seguimiento.html'||url.pathname==='/seguimiento.js')return;
  if (request.mode === 'navigate' && url.pathname==='/backup-recovery.html') {
    event.respondWith(fetch(request,{cache:'no-store'}).catch(async()=>(await caches.match('/backup-recovery.html',{cacheName:CACHE_NAME}))||Response.error()));
    return;
  }

  if (request.mode === 'navigate') {
    // /acceso is deliberately network-only, including under older workers.
    // Only private application entry points can use the offline shell.
    // Registration, subscription, public links and unknown URLs must never
    // silently become a private dashboard when the network is unavailable.
    if(!['/','/index.html','/app.bundle.html'].includes(url.pathname))return;
    event.respondWith(freshNavigation(request,url));
    return;
  }

  const asset=url.pathname+url.search;
  if(VERSIONED_SHELL.has(asset)){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE_NAME).catch(()=>null);
      const cached=cache?await cache.match(request).catch(()=>null):null;
      if(cached)return cached;
      try{
        const response=await fetch(request,{cache:'no-store'});
        if(!response.ok)return response;
        if(!await assetMatches(response,asset))return Response.error();
        if(cache)await cache.put(request,response.clone()).catch(()=>{});
        return response;
      }catch(_){return Response.error();}
    })());
    return;
  }
  // Historical package URLs remain network-backed, not cached as current assets.
  if(url.searchParams.has('msasset'))return;

  // The safe recovery script must work even when the server is completely offline.
  if(asset==='/offline-recovery.js?v=1'){
    event.respondWith((async()=>{
      const cached=await caches.match(request,{cacheName:CACHE_NAME}).catch(()=>null);
      if(cached)return cached;
      return fetch(request,{cache:'no-store'});
    })());
    return;
  }

  // Immutable, explicitly packaged icon URLs do not need another network round trip.
  if(APP_SHELL.includes(asset)&&url.pathname.startsWith('/icons/')&&url.searchParams.has('v')){
    event.respondWith((async()=>{
      const cached=await caches.match(request,{cacheName:CACHE_NAME}).catch(()=>null);
      if(cached)return cached;
      return fetch(request);
    })());
    return;
  }

  if (APP_SHELL_PATHS.has(url.pathname)) {
    event.respondWith(
      fetch(request,{cache:'no-store'}).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(()=>{});
          return response;
        }
        return caches.match(request,{cacheName:CACHE_NAME}).then(cached=>cached||response);
      }).catch(()=>caches.match(request,{cacheName:CACHE_NAME}).then(cached=>cached||Response.error()))
    );
  }
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('push', (event) => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch (_) {}
  const title = String(payload.title || 'MATTSYSTEM');
  const options = {
    body: String(payload.body || 'Tenés una nueva notificación.'),
    icon: '/icons/icon.svg?v=4',
    badge: '/icons/icon.svg?v=4',
    tag: String(payload.tag || 'mattsystem-push'),
    data: { url: String(payload.url || '/app.bundle.html#notificaciones') },
    renotify: false
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) { if ('focus' in client) { await client.focus(); if ('navigate' in client) return client.navigate(event.notification.data?.url || '/app.bundle.html#notificaciones'); return client; } }
    if (self.clients.openWindow) return self.clients.openWindow(event.notification.data?.url || '/app.bundle.html#notificaciones');
  })());
});
