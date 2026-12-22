// The app on the home screen, and moving to a new version.
import * as ui from '../ui/index.js';

let prompt = null;
const subs = new Set();
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); prompt = e; subs.forEach(f => f()); });
export const installPrompt = { get ready() { return !!prompt; }, async show() { const p = prompt; prompt = null; p.prompt(); const r = await p.userChoice.catch(() => null); subs.forEach(f => f()); return !!r && r.outcome === 'accepted'; }, on(f) { subs.add(f); return () => subs.delete(f); } };
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// how this phone appears in the devices list
export function deviceName() {
  const u = navigator.userAgent;
  const what = isIOS() ? (/ipad/i.test(u) || navigator.platform === 'MacIntel' ? 'אייפד' : 'אייפון') : /android/i.test(u) ? 'אנדרואיד' : 'מחשב';
  return what + (standalone() ? ' · אפליקציה' : ' · דפדפן');
}

// A new version is downloaded whole in the background and takes over in one go: straight away if the app was
// only just opened and nobody touched it yet, otherwise when the person agrees or while the app is put aside.
const AWAY_MS = 5 * 60000;
export function watchUpdates() {
  if (!('serviceWorker' in navigator) || !/^https:/.test(location.protocol) && !/[?&]sw\b/.test(location.search)) return;
  const sw = navigator.serviceWorker, opened = Date.now();
  let had = !!sw.controller, touched = false, agreed = false, left = 0, shown = null;
  addEventListener('pointerdown', () => { touched = true; }, { once: true, capture: true });
  const quiet = () => !ui.busy() && !document.hidden;
  const ready = w => {
    const go = () => { agreed = true; w.postMessage('take-over'); };
    if (!touched && Date.now() - opened < 4000 && quiet()) go();
    else if (shown !== w) { shown = w; ui.toast('יש גרסה חדשה', { action: 'רענון', onAction: go, ms: 20000 }); setTimeout(() => { if (shown === w) shown = null; }, 20000); }
  };
  sw.addEventListener('controllerchange', async () => {
    if (!had) { had = true; return; }
    if (await sameVersion(sw.controller)) return; // this page is already the new version
    if (agreed || !ui.busy()) location.reload();
    else document.addEventListener('visibilitychange', () => { if (document.hidden && !ui.busy()) location.reload(); });
  });
  sw.register('./sw.js').then(reg => {
    if (reg.waiting && had) ready(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => { if (w.state === 'installed' && had) ready(w); }); });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { left = Date.now(); return; }
      if (reg.waiting) { if (Date.now() - left > AWAY_MS && quiet()) { agreed = true; reg.waiting.postMessage('take-over'); } else ready(reg.waiting); return; }
      reg.update().catch(() => {});
    });
  }).catch(() => {});
}
// Do this page's own files belong to the version the worker holds? (File names carry a hash of what's in them.)
function sameVersion(worker) {
  const mine = [...document.querySelectorAll('script[src], link[rel=stylesheet][href]')].map(e => e.src || e.href).filter(u => u.startsWith(location.origin));
  return new Promise(res => {
    if (!worker) { res(false); return; }
    const ch = new MessageChannel();
    ch.port1.onmessage = e => res(!!e.data);
    setTimeout(() => res(false), 2000);
    worker.postMessage({ have: mine }, [ch.port2]);
  });
}
