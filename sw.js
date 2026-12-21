// Keeps the app shell on the phone so it opens instantly and without internet.
// Pages and scripts: network first (fresh after every deploy), but a slow or half-dead connection
// (a bakery basement...) falls back to the saved copy after a few seconds instead of a white screen.
// Fonts: cache first. Data never goes through here (Supabase calls are cross-origin and skipped).
const CACHE = 'hagvul-team-v2';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/store.js', 'js/ui.js', 'config.js',
  'js/modules/orders.js', 'js/modules/schedule.js', 'js/modules/safety.js', 'js/modules/docs.js', 'js/modules/board.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
const NET_WAIT = 3500;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(SHELL.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('hagvul-team-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

const fromCache = req => caches.match(req, { ignoreSearch: true }).then(hit => hit || (req.mode === 'navigate' ? caches.match('./') : undefined));

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isFont = /fonts\.(googleapis|gstatic)\.com$/.test(url.hostname);
  const isSupabaseLib = url.hostname === 'cdn.jsdelivr.net' && /supabase|pdf-lib/.test(url.pathname);
  if (isFont || isSupabaseLib) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => {
      if (res.ok || res.type === 'opaque') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  if (url.origin !== location.origin) return;
  e.respondWith(new Promise(resolve => {
    let done = false;
    const finish = r => { if (!done && r) { done = true; resolve(r); } };
    const net = fetch(req).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return res;
    });
    // slow network: serve the saved copy (when there is one) and let the fresh one refresh the cache
    const timer = setTimeout(() => fromCache(req).then(finish), NET_WAIT);
    net.then(res => { clearTimeout(timer); finish(res); })
      .catch(() => { clearTimeout(timer); fromCache(req).then(hit => finish(hit || Response.error())); });
  }));
});
