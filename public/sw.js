// VELORIS Offline-Resilient Service Worker
const CACHE_NAME = 'veloris-os-v2';
const ASSETS = [
  '/', '/index.html', '/mobile.html', '/lite.html', '/admin.html',
  '/css/veloris.css', '/icons/veloris.svg',
  '/js/mcu-detect.js', '/js/diagnostics.js', '/js/maps.js',
  '/js/firebase-bridge.js', '/js/player.js', '/js/voice.js', '/js/app.js'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('fetch', (e) => {
  if (e.request.url.includes('/api/')) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});