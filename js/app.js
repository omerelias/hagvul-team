import store from './store.js';
import CONFIG from '../config.js';
import * as ui from './ui.js';
const { h, mount, toast, modal, formDialog, confirmDialog, avatar, section, card, empty } = ui;

// Modules load on their own, so one failing file never takes the whole app down.
const MODULE_IDS = ['orders', 'schedule', 'safety', 'docs', 'board'];
const NAV = [
  { id: 'home', label: 'בית', icon: '🏠' },
  { id: 'orders', label: 'הזמנות', icon: '🧺' },
  { id: 'schedule', label: 'סידור', icon: '📅' },
  { id: 'safety', label: 'בטיחות', icon: '🧼' },
  { id: 'board', label: 'צוות', icon: '💬' },
];
const modules = {};
const LS_ME = 'hg:me';

// ---------- people ----------
export const employees = () => store.list('employees').filter(e => e.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'he'));
export const allEmployees = () => store.list('employees');
export function me() {
  const id = localStorage.getItem(LS_ME);
  return id ? store.get('employees', id) : null;
}
export const isManager = () => { const m = me(); return !!m && m.role === 'manager'; };
export const empName = id => { const e = store.get('employees', id); return e ? e.name : '—'; };

const ctxBase = {
  store, ui, CONFIG,
  me, isManager, employees, allEmployees, empName,
  nav: path => { location.hash = '#/' + path.replace(/^#?\/?/, ''); },
  module: id => modules[id],
};

// ---------- layout ----------
const root = document.getElementById('app');
let view, headerTitle, statusDot, navEl, cleanup = null;

function shell() {
  statusDot = h('span', { class: 'status-dot', title: '' });
  headerTitle = h('div', { class: 'top-title' });
  const meBtn = h('button', { class: 'top-me', 'aria-label': 'הגדרות', onClick: () => ctxBase.nav('settings') });
  const top = h('header', { class: 'top' },
    h('button', { class: 'brand', onClick: () => ctxBase.nav('home') }, wheat(), h('span', { class: 'brand-name' }, CONFIG.BAKERY)),
    headerTitle,
    h('div', { class: 'top-side' }, statusDot, meBtn));
  view = h('main', { class: 'view', id: 'view' });
  navEl = h('nav', { class: 'bottom-nav' }, NAV.map(n => h('a', { href: '#/' + n.id, class: 'nav-item', dataset: { id: n.id } },
    h('span', { class: 'nav-icon' }, n.icon), h('span', { class: 'nav-label' }, n.label), h('span', { class: 'nav-badge', hidden: true }))));
  mount(root, top, view, navEl);
  const paintMe = () => { const m = me(); mount(meBtn, m ? avatar(m.name, m.color) : h('span', '⚙️')); };
  paintMe();
  store.on('employees', paintMe);
  store.on('status', paintStatus); paintStatus(store.status);
  store.on('*', paintBadges);
}
function wheat() {
  const s = h('span', { class: 'wheat', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 60 200" width="14" height="40"><path d="M30 198 C31 150 30 90 30 20" fill="none" stroke="currentColor" stroke-width="5"/><g fill="currentColor"><ellipse cx="30" cy="14" rx="6" ry="13"/><ellipse cx="20" cy="40" rx="7" ry="15" transform="rotate(-28 20 40)"/><ellipse cx="40" cy="40" rx="7" ry="15" transform="rotate(28 40 40)"/><ellipse cx="20" cy="70" rx="7" ry="15" transform="rotate(-28 20 70)"/><ellipse cx="40" cy="70" rx="7" ry="15" transform="rotate(28 40 70)"/><ellipse cx="20" cy="100" rx="7" ry="15" transform="rotate(-28 20 100)"/><ellipse cx="40" cy="100" rx="7" ry="15" transform="rotate(28 40 100)"/></g></svg>';
  return s;
}
const STATUS = {
  online: ['מחובר · מסונכרן', 'ok'], offline: ['אין אינטרנט · שומר במכשיר', 'warn'], error: ['בעיה בחיבור · שומר במכשיר', 'warn'],
  local: ['מצב הדגמה · נשמר רק במכשיר הזה', 'demo'], starting: ['מתחבר…', ''], 'needs-key': ['חסר קוד צוות', 'warn'], 'bad-key': ['קוד צוות שגוי', 'bad'],
};
function paintStatus(s) {
  const [t, k] = STATUS[s] || [s, ''];
  statusDot.className = 'status-dot ' + k;
  statusDot.title = t + (store.outbox.length ? ` · ${store.outbox.length} ממתינים לשליחה` : '');
  if (s === 'needs-key' || s === 'bad-key') keyScreen(s === 'bad-key');
}
function paintBadges() {
  for (const a of navEl.querySelectorAll('.nav-item')) {
    const m = modules[a.dataset.id];
    const b = a.querySelector('.nav-badge');
    let n = null;
    try { n = m && m.badge ? m.badge(ctxBase) : null; } catch (e) { console.error(e); }
    b.hidden = !n; b.textContent = n || '';
  }
}

// ---------- router ----------
function route() {
  if (!me()) return whoAmI();
  const parts = (location.hash.replace(/^#\/?/, '') || 'home').split('?')[0].split('/').filter(Boolean);
  const [id, ...params] = parts.length ? parts : ['home'];
  for (const a of navEl.querySelectorAll('.nav-item')) a.classList.toggle('on', a.dataset.id === id || (id === 'docs' && a.dataset.id === 'safety'));
  if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
  view.className = 'view view-' + id;
  mount(view);
  window.scrollTo(0, 0);
  const ctx = { ...ctxBase, params, setTitle: t => { headerTitle.textContent = t || ''; } };
  headerTitle.textContent = '';
  try {
    if (id === 'home') cleanup = renderHome(view, ctx);
    else if (id === 'settings') cleanup = renderSettings(view, ctx);
    else if (modules[id]) { headerTitle.textContent = modules[id].title || ''; cleanup = modules[id].render(view, ctx) || null; }
    else if (MODULE_IDS.includes(id)) mount(view, empty('⏳', 'טוען…'));
    else ctxBase.nav('home');
  } catch (e) {
    console.error(e);
    mount(view, card(h('h3', 'אופס, משהו נשבר במסך הזה'), h('p', { class: 'muted' }, String(e && e.message || e)), h('button', { class: 'btn', onClick: () => ctxBase.nav('home') }, 'לדף הבית')));
  }
}

// ---------- home ----------
function renderHome(el, ctx) {
  const m = me();
  const heb = (() => { try { return new Date().toLocaleDateString('he-IL-u-ca-hebrew', { day: 'numeric', month: 'long' }); } catch { return ''; } })();
  const hero = h('div', { class: 'hero' },
    h('div', { class: 'hero-hi' }, `${ui.greeting()}, ${m.name.split(' ')[0]}`),
    h('div', { class: 'hero-date' }, `יום ${ui.DAYS[new Date().getDay()]} · ${new Date().toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}${heb ? ' · ' + heb : ''}`));
  const quick = h('div', { class: 'quick' });
  const widgets = h('div', { class: 'widgets' });
  mount(el, hero, quick, widgets);

  const paintQuick = () => {
    const acts = [];
    for (const id of MODULE_IDS) {
      const mod = modules[id];
      if (mod && mod.quick) { try { acts.push(...mod.quick(ctx)); } catch (e) { console.error(e); } }
    }
    mount(quick, acts.slice(0, 8).map(a => h('button', { class: 'quick-btn', onClick: () => a.run(ctx) }, h('span', { class: 'quick-emoji' }, a.emoji), h('span', a.label))));
  };
  const paintWidgets = () => {
    const list = [];
    for (const id of MODULE_IDS) {
      const mod = modules[id];
      if (!mod || !mod.widgets) continue;
      try {
        for (const w of mod.widgets(ctx) || []) if (w && w.el) list.push({ order: w.order ?? 50, el: w.el });
      } catch (e) { console.error(id, e); }
    }
    list.sort((a, b) => a.order - b.order);
    mount(widgets, list.length ? list.map(w => w.el) : empty('🥐', 'הכול שקט. יום טוב במאפייה!'));
  };
  paintQuick();
  return ui.live(store, '*', widgets, paintWidgets);
}

// ---------- who am I ----------
function whoAmI() {
  headerTitle && (headerTitle.textContent = '');
  const list = employees();
  const pick = id => { localStorage.setItem(LS_ME, id); store.me = { id, name: store.get('employees', id).name }; toast(`שלום ${store.get('employees', id).name} 👋`, { kind: 'ok' }); route(); };
  const add = async (first) => {
    const v = await formDialog(first ? 'נעים להכיר! מי את/ה?' : 'עובד/ת חדש/ה', [
      { key: 'name', label: 'שם', required: true, autofocus: true },
      { key: 'phone', label: 'טלפון (לווצאפ)', type: 'tel', dir: 'ltr' },
    ], { ok: 'כניסה' });
    if (!v) return;
    const e = store.put('employees', { name: v.name, phone: v.phone, role: first ? 'manager' : 'staff', active: true, color: ui.colorFor(v.name), jobs: [] });
    pick(e.id);
  };
  mount(view, h('div', { class: 'who' },
    h('div', { class: 'who-logo' }, wheat()),
    h('h1', { class: 'who-title' }, CONFIG.BAKERY),
    h('p', { class: 'who-sub' }, 'אפליקציית הצוות'),
    list.length ? [
      h('p', { class: 'who-q' }, 'מי משתמש/ת בטלפון הזה?'),
      h('div', { class: 'who-grid' }, list.map(e => h('button', { class: 'who-btn', onClick: () => pick(e.id) }, avatar(e.name, e.color), h('span', e.name)))),
      h('button', { class: 'btn ghost', onClick: () => add(false) }, '+ אני לא ברשימה'),
    ] : [
      h('p', { class: 'who-q' }, 'זה הטלפון הראשון שמתחבר. נתחיל ממך:'),
      h('button', { class: 'btn primary big', onClick: () => add(true) }, 'בואו נתחיל'),
    ]));
}

// ---------- team code ----------
function keyScreen(bad) {
  mount(view, h('div', { class: 'who' },
    h('div', { class: 'who-logo' }, wheat()),
    h('h1', { class: 'who-title' }, CONFIG.BAKERY),
    h('p', { class: 'who-q' }, bad ? 'הקוד לא נכון. אפשר לבקש קישור הצטרפות ממנהל.' : 'כדי להיכנס צריך את קוד הצוות (מופיע בקישור ההצטרפות).'),
    (() => {
      const f = ui.form([{ key: 'k', label: 'קוד צוות', dir: 'ltr', autofocus: true }]);
      return h('div', { class: 'card' }, f.el, h('button', { class: 'btn primary big', onClick: () => { store.setTeamKey(f.values().k); location.reload(); } }, 'כניסה'));
    })()));
}

// ---------- settings ----------
function renderSettings(el, ctx) {
  ctx.setTitle('הגדרות');
  const paint = () => {
    const m = me();
    const team = employees();
    const inviteUrl = location.origin + location.pathname + (store.mode === 'supabase' && store.teamKey ? '#k=' + encodeURIComponent(store.teamKey) : '');
    mount(el,
      section('אני',
        card(h('div', { class: 'row' }, avatar(m.name, m.color), h('div', { class: 'grow' }, h('b', m.name), h('div', { class: 'muted' }, m.role === 'manager' ? 'מנהל/ת' : 'צוות')),
          h('button', { class: 'btn ghost sm', onClick: () => { localStorage.removeItem(LS_ME); route(); } }, 'החלפת משתמש')))),
      section('הצוות',
        card(
          team.map(e => h('div', { class: 'row line' }, avatar(e.name, e.color),
            h('div', { class: 'grow' }, h('b', e.name), h('div', { class: 'muted' }, [e.role === 'manager' ? 'מנהל/ת' : 'צוות', ...(e.jobs || [])].join(' · '))),
            isManager() && h('button', { class: 'btn ghost sm', onClick: () => editEmployee(e) }, 'עריכה'))),
          isManager() && h('button', { class: 'btn ghost', onClick: () => editEmployee(null) }, '+ הוספת עובד/ת'))),
      section('הזמנת הצוות לאפליקציה',
        card(h('p', { class: 'muted' }, 'שולחים את הקישור בקבוצת הווצאפ של העובדים. כל אחד פותח, בוחר את השם שלו, ו"מוסיף למסך הבית".'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary', onClick: () => ui.openWhatsApp('', `🥖 ${CONFIG.BAKERY} - אפליקציית הצוות\nהזמנות, סידור עבודה, בטיחות מזון ולוח צוות במקום אחד.\nלהצטרפות: ${inviteUrl}`) }, 'שליחה בווצאפ'),
            h('button', { class: 'btn ghost', onClick: async () => { try { await navigator.clipboard.writeText(inviteUrl); toast('הקישור הועתק', { kind: 'ok' }); } catch { toast(inviteUrl); } } }, 'העתקת קישור')))),
      section('המחירון בטלוויזיה',
        card(h('p', { class: 'muted' }, 'המחירים במסך ובתפריט בטלפון מגיעים מהגיליון.'),
          h('div', { class: 'row wrap' },
            h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/edit', target: '_blank', rel: 'noopener' }, 'עריכת מחירים'),
            h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/m/', target: '_blank', rel: 'noopener' }, 'התפריט בטלפון')))),
      section('נתונים',
        card(h('p', { class: 'muted' }, store.mode === 'local' ? 'מצב הדגמה: הנתונים נשמרים רק במכשיר הזה.' : `מסונכרן בין כל הטלפונים${store.outbox.length ? ` · ${store.outbox.length} שינויים ממתינים לשליחה` : ''}.`),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn ghost', onClick: () => ui.download(`hagvul-backup-${ui.todayISO()}.json`, JSON.stringify(store.dump(), null, 1), 'application/json') }, 'גיבוי לקובץ'),
            store.mode === 'supabase' && h('button', { class: 'btn ghost', onClick: () => { store.pull(); toast('מסנכרן…'); } }, 'סנכרון עכשיו')))),
    );
  };
  return ui.live(store, ['employees'], el, paint);
}

export async function editEmployee(e) {
  const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];
  const v = await formDialog(e ? 'עריכת עובד/ת' : 'עובד/ת חדש/ה', [
    { key: 'name', label: 'שם', value: e && e.name, required: true, autofocus: !e },
    { key: 'phone', label: 'טלפון', type: 'tel', dir: 'ltr', value: e && e.phone },
    { key: 'role', label: 'הרשאה', type: 'select', value: e ? e.role : 'staff', options: [{ value: 'staff', label: 'צוות' }, { value: 'manager', label: 'מנהל/ת (סידור, ספקים, הגדרות)' }] },
    { key: 'jobs', label: 'תפקידים', type: 'chips', value: e ? e.jobs : [], options: JOBS.map(j => ({ value: j, label: j })) },
    { key: 'maxShifts', label: 'מקסימום משמרות בשבוע', type: 'number', value: e ? e.maxShifts ?? '' : '', half: true },
  ], { extra: e ? h('button', { class: 'btn danger ghost', onClick: async () => {
    if (await confirmDialog(`להסיר את ${e.name} מהצוות? ההיסטוריה נשמרת.`, { danger: true, ok: 'הסרה' })) { store.update('employees', e.id, { active: false }); document.querySelector('.modal-back')?.remove(); }
  } }, 'הסרה מהצוות') : null });
  if (!v) return;
  store.put('employees', { ...(e || { active: true, color: ui.colorFor(v.name) }), ...v, id: e && e.id });
  toast('נשמר', { kind: 'ok' });
}
ctxBase.editEmployee = editEmployee;

// ---------- boot ----------
async function boot() {
  shell();
  await store.start();
  // Demo mode on an empty device: load the starter data so there is something to try.
  // (On the server the same files are inserted once, by SQL.)
  if (store.mode === 'local' && !Object.keys(store.cache).length) {
    await Promise.all(MODULE_IDS.map(async id => {
      try {
        const rows = await (await fetch(`sql/seed-${id}.json`)).json();
        for (const r of rows) if (!store.get(r.col, r.id)) store.put(r.col, { ...r.data, id: r.id });
      } catch (e) { /* no seed for this module */ }
    }));
  }
  const m = me();
  if (m) store.me = { id: m.id, name: m.name };
  window.addEventListener('hashchange', route);
  // render straight away from the device copy, modules fill in as they load
  if (store.status !== 'needs-key' && store.status !== 'bad-key') route();
  await Promise.all(MODULE_IDS.map(async id => {
    try { modules[id] = (await import(`./modules/${id}.js`)).default; }
    catch (e) { console.error('module failed', id, e); }
  }));
  paintBadges();
  if (store.status !== 'needs-key' && store.status !== 'bad-key') route();
  // the people list may arrive from the server after the first paint
  store.on('employees', () => { if (!me() && store.status !== 'needs-key') route(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();

// for modules that need it, and for debugging
window.hg = { store, ui, ctx: ctxBase, modules };
