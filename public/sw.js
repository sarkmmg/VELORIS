/* TeslaMedia Service Worker — "network-first": ონლაინ ყოველთვის ახალი ფაილები, ოფლაინ — ბოლო შენახული ვერსია.
 * /api/* და სხვა დომენები არ ქეშირდება (ძიება, pair და რუკა ყოველთვის ცოცხალია). */
const CACHE = 'teslamedia-shell-v18';
const SHELL = [
  './', 'index.html', 'manifest.json', 'css/app.css', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png',
  'js/core.js', 'js/state.js', 'js/utils.js', 'js/account.js', 'js/dashboard.js', 'js/player.js', 'js/search.js',
  'js/youtube.js', 'js/music.js', 'js/tv.js', 'js/remote.js', 'js/vehicle.js', 'js/keyboard.js', 'js/nav.js', 'js/navplus.js', 'js/discover.js', 'js/settings.js', 'js/qr.js', 'js/install.js', 'js/cards.js', 'js/pin.js', 'js/sync.js', 'js/phone.js', 'js/extras.js', 'js/cloud.js', 'js/social.js', 'js/voice.js', 'js/app.js',
  'views/dashboard.html', 'views/youtube.html', 'views/music.html', 'views/tv.html', 'views/remote.html', 'views/vehicle.html', 'views/phone.html',
  'views/extras.html', 'views/cloud.html', 'views/social.html', 'views/pair-qr.html', 'views/account.html', 'views/settings.html'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((u) => cache.add(u))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/healthz') return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        // ?pair=...&k=... (QR-ის საიდუმლო) არასოდეს ინახება ქეშში
        if (res && res.ok && !url.search.includes('k=')) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : Response.error())))
  );
});
