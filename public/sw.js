const CACHE_NAME = 'ml-publisher-v2';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/login.html',
  '/legal/terminos.html',
  '/legal/privacidad.html',
  '/legal/aviso.html'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(names =>
      Promise.all(names.filter(name => name !== CACHE_NAME).map(name => caches.delete(name)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);
  const isAPI = url.pathname.startsWith('/api/');

  if (isAPI) {
    event.respondWith(
      fetch(event.request)
        .then(response => {
          if (response && response.status === 200) {
            const cloned = response.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, cloned));
          }
          return response;
        })
        .catch(() => {
          return caches.match(event.request);
        })
    );
    return;
  }

  // Network first, so a new deploy reaches the user on the next load. The cache only answers when offline.
  event.respondWith(
    fetch(event.request).then(response => {
      if (response && response.status === 200 && !response.redirected) {
        const cloned = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, cloned));
      }
      return response;
    }).catch(() =>
      caches.match(event.request).then(cached => cached || (event.request.destination === 'document' ? caches.match('/') : undefined))
    )
  );
});
