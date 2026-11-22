// PulseCorridorEx Ambulance Mode Service Worker
// Strictly follows safety rule: NEVER cache live GPS, auth tokens, emergency commands or API telemetry.

const CACHE_NAME = 'pulsecorridorex-v1';
const STATIC_ASSETS = [
  '/',
  '/ambulance',
  '/logo-icon.png',
  '/logo.png',
  '/favicon.png',
  '/manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch(() => {});
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // NEVER cache API, SSE streams, authentication, emergency commands, or real-time tracking
  if (
    url.pathname.startsWith('/api') ||
    url.pathname.startsWith('/realtime') ||
    url.pathname.includes('/trip') ||
    url.pathname.includes('/auth') ||
    url.pathname.includes('/map') ||
    event.request.method !== 'GET'
  ) {
    return;
  }

  // Network-first strategy for navigation and static shell
  event.respondWith(
    fetch(event.request)
      .then((networkResponse) => {
        if (
          networkResponse &&
          networkResponse.status === 200 &&
          (url.pathname.endsWith('.js') ||
            url.pathname.endsWith('.css') ||
            url.pathname.endsWith('.png') ||
            url.pathname.endsWith('.svg') ||
            url.pathname.endsWith('.ico'))
        ) {
          const clone = networkResponse.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkResponse;
      })
      .catch(async () => {
        const cached = await caches.match(event.request);
        if (cached) return cached;
        if (event.request.mode === 'navigate') {
          const fallback = await caches.match('/ambulance');
          if (fallback) return fallback;
        }
        return new Response('Network offline. Connect to internet for emergency corridor coordination.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain' },
        });
      })
  );
});
