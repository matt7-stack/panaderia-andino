const MATTSYSTEM_BUILD = '2026.12.06-r8';
const CACHE_NAME = 'mattsystem-pwa-v71';
const APP_SHELL = ['/app.bundle.html', '/employee-access.js', '/erp-modules.js', '/admin-nav.js', '/admin-operations.js?v=1', '/admin-contracts.js', '/business-expenses.js', '/business-improvements.js', '/quick-guide.js', '/matt-ai.js?v=67', '/matt-ai-admin.js?v=69', '/operations-tools.js?v=2', '/security-overview.js', '/technical-center.js?v=1', '/backup-crypto.js', '/backup-recovery.html', '/backup-recovery.js', '/manifest.webmanifest', '/icons/icon.svg?v=4', '/icons/brand-security.svg?v=1', '/icons/brand-ai.svg?v=1', '/icons/brand-cloud.svg?v=1', '/icons/brand-analytics.svg?v=1', '/icons/brand-support.svg?v=1', '/icons/brand-license.svg?v=1', '/icons/brand-backup.svg?v=1'];
const APP_SHELL_PATHS = new Set(APP_SHELL.map(path => new URL(path, self.location.origin).pathname));

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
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

  if (request.mode === 'navigate' && url.pathname==='/backup-recovery.html') {
    event.respondWith(fetch(request,{cache:'no-store'}).catch(async()=>(await caches.match('/backup-recovery.html'))||Response.error()));
    return;
  }

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request,{cache:'no-store'})
        .then((response) => {
          if (response.ok && url.pathname === '/app.bundle.html') {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/app.bundle.html', copy));
          }
          return response;
        })
        .catch(async () => (await caches.match('/app.bundle.html')) || Response.error())
    );
    return;
  }

  if (APP_SHELL_PATHS.has(url.pathname)) {
    event.respondWith(
      // Revalidate public static scripts; never cache authenticated API data.
      fetch(request,{cache:url.pathname.endsWith('.js')?'no-cache':'no-store'}).then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(()=>{});
          return response;
        }
        return caches.match(request).then(cached=>cached||response);
      }).catch(()=>caches.match(request).then(cached=>cached||Response.error()))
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
