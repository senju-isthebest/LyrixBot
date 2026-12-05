const CACHE_NAME = 'lyrix-dashboard-v3';
const APP_SHELL = [
  '/css/style.css',
  '/css/fonts.css',
  '/js/emoji.js',
  '/emoji/lyrix.svg',
  '/js/theme.js',
  '/js/telemetry.js',
  '/js/notifications.js',
  '/js/appearance-core.js',
  '/js/appearance.js',
  '/icons/icon.svg',
  '/manifest.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  const isStatic = /^\/(css|js|icons)\//.test(url.pathname) || url.pathname === '/manifest.json';
  if (!isStatic || event.request.method !== 'GET') return; // اترك كل شيء ديناميكي للشبكة دائماً

  event.respondWith(
    caches.match(event.request).then((cached) => cached || fetch(event.request))
  );
});
