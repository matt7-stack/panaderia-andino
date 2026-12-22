const MATTSYSTEM_BUILD = '2026.12.06-r8';
const CACHE_NAME = 'mattsystem-pwa-v71';
const APP_SHELL = ['/app.bundle.html', '/employee-access.js', '/erp-modules.js', '/admin-nav.js', '/admin-operations.js?v=1', '/admin-contracts.js', '/legal-center.js', '/storage-choice.js', '/business-expenses.js', '/business-improvements.js', '/quick-guide.js', '/matt-ai.js?v=67', '/matt-ai-admin.js?v=69', '/operations-tools.js?v=2', '/security-overview.js', '/technical-center.js?v=1', '/client-shell.js?v=20261220-1', '/backup-crypto.js', '/backup-recovery.html', '/backup-recovery.js', '/manifest.webmanifest', '/icons/icon.svg?v=4', '/icons/brand-security.svg?v=1', '/icons/brand-ai.svg?v=1', '/icons/brand-cloud.svg?v=1', '/icons/brand-analytics.svg?v=1', '/icons/brand-support.svg?v=1', '/icons/brand-license.svg?v=1', '/icons/brand-backup.svg?v=1'];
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
  if(url.pathname==='/catalogo.html'||url.pathname.startsWith('/catalogo/'))return;
  // Private tracking links are network-only and must never fall back to the authenticated shell.
  if(url.pathname==='/seguimiento.html'||url.pathname==='/seguimiento.js')return;
  if (request.mode === 'navigate' && url.pathname==='/backup-recovery.html') {
    event.respondWith(fetch(request,{cache:'no-store'}).catch(async()=>(await caches.match('/backup-recovery.html',{cacheName:CACHE_NAME}))||Response.error()));
    return;
  }

  if (request.mode === 'navigate') {
    // Only private application entry points can use the offline shell.
    // Registration, subscription, public links and unknown URLs must never
    // silently become a private dashboard when the network is unavailable.
    if(!['/','/index.html','/app.bundle.html'].includes(url.pathname))return;
    event.respondWith((async()=>{
      try{
        // A new app navigation must fetch fresh HTML even if an intermediary
        // still has the previous stable URL. Existing tabs are not reloaded.
        if(url.pathname==='/app.bundle.html'){
          const fresh=new URL(url.href);
          fresh.searchParams.set('msnav',MATTSYSTEM_BUILD+'-'+Date.now());
          return await fetch(fresh.href,{credentials:'same-origin',cache:'no-store',redirect:'follow'});
        }
        return await fetch(request,{cache:'no-store'});
      }catch(_){
        return (await caches.match('/app.bundle.html',{cacheName:CACHE_NAME}))||Response.error();
      }
    })());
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
