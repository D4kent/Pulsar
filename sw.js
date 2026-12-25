// sw.js — "Service worker" : il garde une copie du jeu dans le casque pour y jouer sans Internet.
// Stratégie : on répond tout de suite avec la copie, et on la rafraîchit en arrière-plan quand il y a du réseau.
const CACHE = 'pulsar-v1';
const CORE = [
  './',
  'index.html',
  'manifest.webmanifest',
  'lib/three.min.js',
  'js/main.js',
  'js/settings.js',
  'js/library.js',
  'js/audio/engine.js',
  'js/audio/worker.js',
  'js/audio/analyzer.js',
  'js/audio/mapper.js',
  'js/audio/fft.js',
  'js/audio/sfx.js',
  'js/game/game.js',
  'js/game/bot.js',
  'js/ui/panel.js',
  'js/ui/menus.js',
  'js/gfx/core.js',
  'js/gfx/sky.js',
  'js/gfx/stage.js',
  'js/gfx/blocks.js',
  'js/gfx/sabers.js',
  'js/gfx/fx.js',
  'js/gfx/crowd.js',
  'js/gfx/text.js',
  'fonts/oxanium-latin-500-normal.woff2',
  'fonts/oxanium-latin-700-normal.woff2',
  'fonts/oxanium-latin-800-normal.woff2',
  'icons/icon-192.png',
  'icons/monde-nebuleuse.jpg',
  'icons/monde-trounoir.jpg',
  'icons/monde-geante.jpg',
  'icons/monde-lune.jpg',
  'icons/monde-hyper.jpg',
];
const LATER = ['decollage', 'disco', 'asteroides', 'supernova'].flatMap((n) => [`audio/${n}.json`, `audio/${n}.mp3`]);

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(CORE))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((k) => Promise.all(k.filter((n) => n !== CACHE).map((n) => caches.delete(n))))
      .then(() => self.clients.claim())
      .then(() => {
        caches.open(CACHE).then((c) => LATER.forEach((u) => c.match(u).then((m) => m || c.add(u).catch(() => {}))));
      }),
  );
});
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    caches.open(CACHE).then(async (c) => {
      const hit = await c.match(e.request, { ignoreSearch: true }),
        heavy = /\.(mp3|woff2|jpg|png)$/.test(u.pathname);
      if (hit && heavy) return hit;
      const net = fetch(e.request).then((r) => {
        if (r.ok && r.status === 200) c.put(e.request, r.clone());
        return r;
      });
      if (hit) {
        net.catch(() => {});
        return hit;
      }
      return net;
    }),
  );
});
