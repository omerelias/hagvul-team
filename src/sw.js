// Keeps the whole app on the phone, so it opens at once and without internet.
// Every version is downloaded complete (the build fills in the list) and swapped in one go: old and new files
// never mix, and a download that stops midway changes nothing. The team's data never goes through here.
const VERSION = '__VERSION__';
const FILES = ['__FILES__'];
const CACHE = 'hagvul-app-' + VERSION, FONTS = 'hagvul-fonts';

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  await c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })));
  // coming from the first version of the app, which can't ask us to take over
  if ((await caches.keys()).some(k => k.startsWith('hagvul-team-'))) await self.skipWaiting();
})()));
self.addEventListener('activate', e => e.waitUntil((async () => {
  // The version before this one stays until the next: a page that is still open may need more of its files.
  const old = (await caches.keys()).filter(k => k.startsWith('hagvul-app-') && k !== CACHE), keep = old[old.length - 1];
  for (const k of await caches.keys()) if (k.startsWith('hagvul-') && k !== CACHE && k !== FONTS && k !== keep) await caches.delete(k);
  await self.clients.claim();
})()));
const base = new URL('./', self.location).href;
self.addEventListener('message', e => {
  if (e.data === 'take-over') self.skipWaiting();
  else if (e.data && e.data.have) e.ports[0].postMessage(e.data.have.every(u => FILES.includes(u.slice(base.length)))); // a page asks: is my version yours?
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (/^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    e.respondWith(caches.open(FONTS).then(async c => (await c.match(req)) || fetch(req).then(r => { if (r.ok || r.type === 'opaque') c.put(req, r.clone()); return r; })));
    return;
  }
  if (!url.href.startsWith(base)) return;
  const key = req.mode === 'navigate' ? base + 'index.html' : base + url.pathname.slice(new URL(base).pathname.length);
  e.respondWith(caches.open(CACHE).then(c => c.match(key)).then(hit => hit || (/\/assets\//.test(key) && caches.match(key)) || fetch(req)));
});
