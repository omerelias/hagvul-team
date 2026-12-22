// Start-up and routing.
// The order matters: the phone's own copy goes on screen first, the network comes after.
import store from './core/store.js';
import * as ui from './ui/index.js';
import { ctx, modules, MODULE_IDS, me, pickDemoPerson } from './app/context.js';
import { buildShell, markNav, paintBadges, setTitle } from './app/shell.js';
import { renderHome } from './app/home.js';
import { renderSettings } from './app/settings.js';
import { loginScreen, useLink, demoPicker, firstCopy, welcome } from './app/login.js';
import { watchUpdates } from './app/install.js';
const { h, mount, empty, card, toast } = ui;

// Each area of the app is its own file, so a broken one never takes the rest down.
const LOADERS = {
  orders: () => import('./modules/orders/index.js'),
  schedule: () => import('./modules/schedule/index.js'),
  safety: () => import('./modules/safety/index.js'),
  docs: () => import('./modules/docs/index.js'),
  board: () => import('./modules/board/index.js'),
};
const failed = new Set(); // gave up on these, until the internet is back or the page is reloaded
async function load(id) {
  try { modules[id] = (await LOADERS[id]()).default; failed.delete(id); return true; } catch (e) { console.warn('module not here yet', id, e); return false; }
}
// A file that didn't arrive (one bar of reception, on the very first visit) is asked for again. Some browsers
// remember the failure until the page is reloaded, so that is the last try: once, and not over something half done.
async function loadLate(id) {
  for (const ms of [800, 2500, 6000]) {
    await new Promise(r => setTimeout(r, ms));
    if (!(await load(id))) continue;
    paintBadges();
    const at = location.hash.replace(/^#\/?/, '').split(/[/?]/)[0] || 'home';
    if (me() && store.synced && (at === id || (at === 'home' && window.scrollY < 40 && !ui.busy()))) route();
    return;
  }
  failed.add(id);
  if (me() && store.synced && !ui.busy() && !store.pending && window.hgOnce()) { location.reload(); return; }
  if (me() && store.synced && location.hash.startsWith('#/' + id)) route();
}
window.addEventListener('online', () => { for (const id of [...failed]) { failed.delete(id); loadLate(id); } });

let cleanup = null;
const view = buildShell(document.getElementById('app'));
function leave() { if (cleanup) { const c = cleanup; cleanup = null; try { c(); } catch (e) { console.error(e); } } }

function entered(person, code) { route(); welcome(person, code); }

let gate = ''; // which "not in yet" screen is showing, so it isn't redrawn under someone who is typing
function route() {
  const person = me();
  const need = !person ? (store.mode === 'local' ? 'demo' : 'login') : !store.synced ? 'copy' : '';
  if (need) {
    if (gate === need) return;
    leave(); gate = need; setTitle('');
    document.body.classList.add('signed-out');
    if (need === 'demo') demoPicker(view, entered);
    else if (need === 'login') loginScreen(view, entered);
    else cleanup = firstCopy(view);
    return;
  }
  gate = '';
  document.body.classList.remove('signed-out');
  const [id = 'home', ...params] = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean);
  leave();
  markNav(id);
  view.className = 'view view-' + id;
  mount(view);
  window.scrollTo(0, 0);
  setTitle('');
  const c = { ...ctx, params, setTitle };
  try {
    if (id === 'home') cleanup = renderHome(view, c);
    else if (id === 'settings') cleanup = renderSettings(view, c);
    else if (modules[id]) { setTitle(modules[id].title); cleanup = modules[id].render(view, c) || null; }
    else if (failed.has(id)) mount(view, card(h('h3', 'המסך הזה לא נטען'), h('p', { class: 'muted' }, 'כנראה בגלל החיבור.'), h('button', { class: 'btn', onClick: () => location.reload() }, 'לנסות שוב')));
    else if (MODULE_IDS.includes(id)) mount(view, empty('⏳', 'טוען…'));
    else ctx.nav('home');
  } catch (e) {
    console.error(e);
    mount(view, card(h('h3', 'אופס, משהו נשבר במסך הזה'), h('p', { class: 'muted' }, String((e && e.message) || e)), h('button', { class: 'btn', onClick: () => ctx.nav('home') }, 'לדף הבית')));
  }
}

const REFUSED = {
  forbidden: 'אין לך הרשאה לזה, אז השינוי לא נשמר', gone: 'מישהו אחר כבר מחק את זה', taken: 'מישהו אחר כבר לקח את המשמרת',
  last_manager: 'חייב להישאר לפחות מנהל אחד', too_big: 'ארוך מדי, השינוי לא נשמר', name_taken: 'יש כבר מישהו בצוות עם השם הזה',
  too_late: 'עברו יותר מדי ימים, אז הרישום לא נשמר', changed: 'משהו השתנה בינתיים, אז זה לא נשמר. כדאי לבדוק שוב',
};

async function boot() {
  const files = Promise.all(MODULE_IDS.map(async id => { if (!(await load(id))) loadLate(id); }));
  await store.open();
  if (store.mode === 'local') await demoData();
  // leftovers of the first version of the app (it was never handed out, so nothing real waits in them)
  try { for (const k of ['hg:cache:v1', 'hg:outbox:v1', 'hg:lastSync:v1', 'hg:teamKey']) localStorage.removeItem(k); } catch { /* private mode */ }

  let was = '';
  const watch = () => { // signed in / signed out / first copy arrived / removed from the team
    const now = [me() ? me().id : '', store.synced].join();
    if (now !== was) { was = now; if (started) route(); }
  };
  let started = false;
  store.on(['*'], watch); store.on('status', watch); window.addEventListener('hg:me', watch);
  store.on('refused', list => { for (const e of new Set(list.map(x => x.error))) toast(REFUSED[e] || 'השינוי לא נשמר', { kind: 'warn', ms: 5000 }); });

  const taken = await useLink(view, entered);
  if (taken) { gate = 'login'; }
  watch(); started = true;
  if (!taken) route();
  window.addEventListener('hashchange', () => { if (/^#j=/.test(location.hash)) location.reload(); else route(); });
  if (!taken) store.connect(); // (otherwise login() does, as the new person)

  await files;
  paintBadges();
  if (me() && store.synced) route();
  watchUpdates();
}

// Demo (localhost only): made-up starter data, so there is something to try.
async function demoData() {
  if (!store.rows.size) {
    try { for (const r of await (await fetch('demo.json')).json()) store.put(r.col, { ...r.data, id: r.id }); } catch { /* start empty */ }
  }
  const m = me(); if (m) pickDemoPerson(m.id);
}
boot();

window.hg = { store, ui, ctx, modules }; // for debugging and the automated tests
