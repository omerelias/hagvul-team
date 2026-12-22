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

// A new version is downloaded whole in the background and takes over in one go: straight away if the app
// was only just opened, otherwise when the person agrees.
export function watchUpdates() {
  if (!('serviceWorker' in navigator) || !/^https:/.test(location.protocol) && !/[?&]sw\b/.test(location.search)) return;
  const opened = Date.now();
  let had = !!navigator.serviceWorker.controller, reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (!had) { had = true; return; } if (!reloading) { reloading = true; location.reload(); } });
  const ready = w => {
    const go = () => w.postMessage('take-over');
    if (Date.now() - opened < 4000 && !document.querySelector('.modal-back')) go();
    else ui.toast('יש גרסה חדשה', { action: 'רענון', onAction: go, ms: 20000 });
  };
  navigator.serviceWorker.register('./sw.js').then(reg => {
    if (reg.waiting && had) ready(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w && w.addEventListener('statechange', () => { if (w.state === 'installed' && had) ready(w); }); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
  }).catch(() => {});
}
