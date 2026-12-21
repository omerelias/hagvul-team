import store from './store.js';
import CONFIG from '../config.js';
import * as ui from './ui.js';
const { h, mount, toast, modal, formDialog, confirmDialog, avatar, section, card, empty } = ui;

// Modules load on their own, so one failing file never takes the whole app down.
const MODULE_IDS = ['orders', 'schedule', 'safety', 'docs', 'board'];
const NAV = [
  { id: 'home', label: 'בית', icon: '🏠' },
  { id: 'orders', label: 'הזמנות', icon: '🧺', tone: 'gold' }, // a count of items on the list, not an alarm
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
  const e = id ? store.get('employees', id) : null;
  return e && e.active !== false ? e : null; // someone removed from the team is asked who they are again
}
export const isManager = () => { const m = me(); return !!m && m.role === 'manager'; };
export const empName = id => { const e = store.get('employees', id); return e ? e.name : '—'; };

const ctxBase = {
  store, ui, CONFIG,
  me, isManager, employees, allEmployees, empName,
  // waits for a sheet's own history step to finish, so a late 'back' never undoes the move
  nav: path => ui.whenHistoryIdle(() => { location.hash = '#/' + path.replace(/^#?\/?/, ''); }),
  module: id => modules[id],
};

// ---------- layout ----------
const root = document.getElementById('app');
let view, headerTitle, statusDot, navEl, cleanup = null;

function shell() {
  statusDot = h('span', { class: 'status-dot' });
  const statusBtn = h('button', { class: 'status-btn', 'aria-label': 'מצב חיבור', onClick: () => toast(statusDot.title) }, statusDot);
  headerTitle = h('div', { class: 'top-title' });
  const meBtn = h('button', { class: 'top-me', 'aria-label': 'הגדרות', onClick: () => ctxBase.nav('settings') });
  const top = h('header', { class: 'top' },
    h('button', { class: 'brand', onClick: () => ctxBase.nav('home') }, wheat(), h('span', { class: 'brand-name' }, CONFIG.BAKERY)),
    headerTitle,
    h('div', { class: 'top-side' }, statusBtn, meBtn));
  view = h('main', { class: 'view', id: 'view' });
  navEl = h('nav', { class: 'bottom-nav' }, NAV.map(n => h('a', { href: '#/' + n.id, class: 'nav-item', dataset: { id: n.id } },
    h('span', { class: 'nav-icon' }, n.icon), h('span', { class: 'nav-label' }, n.label), h('span', { class: 'nav-badge', hidden: true }))));
  mount(root, top, view, navEl);
  const paintMe = () => { const m = me(); mount(meBtn, m ? avatar(m.name, m.color) : h('span', '⚙️')); };
  paintMe();
  store.on('employees', paintMe);
  window.addEventListener('hg:me', paintMe); // fired when someone picks their name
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
  statusDot.parentNode && statusDot.parentNode.setAttribute('aria-label', statusDot.title);
  if (s === 'needs-key' || s === 'bad-key') keyScreen(s === 'bad-key');
}
function paintBadges() {
  for (const a of navEl.querySelectorAll('.nav-item')) {
    const m = modules[a.dataset.id];
    const b = a.querySelector('.nav-badge');
    let n = null;
    try { n = m && m.badge ? m.badge(ctxBase) : null; } catch (e) { console.error(e); }
    b.hidden = !n; b.textContent = n || '';
    b.classList.toggle('gold', !!(NAV.find(x => x.id === a.dataset.id) || {}).tone);
  }
}

// ---------- router ----------
function route() {
  document.body.classList.toggle('signed-out', !me());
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
// One look tells the story of the shift: a warm hero (who is in the bakery right now, what is waiting),
// big shortcuts, then the modules' cards - urgent first, the calm ones folded away when it gets busy.
const PULSE = {
  orders: { emoji: '🧺', label: 'ברשימה' },
  safety: { emoji: '🧼', label: 'לטיפול' },
  board: { emoji: '💬', label: 'חדשות' },
  schedule: { emoji: '🔁', label: 'החלפות' },
};
const URGENT_ORDER = 10, CALM_ORDER = 40, CALM_FOLD_AT = 6;
let homeFoldOpen = false;

function nowShift(ctx) {
  const sch = modules.schedule;
  if (!sch || !sch.shiftsOn) return null;
  const now = Date.now(), today = ui.todayISO();
  const at = (d, hm) => { const [H, M] = String(hm || '0:0').split(':').map(Number); const x = ui.parseISO(d); x.setHours(H, M, 0, 0); return x.getTime(); };
  for (const d of [ui.addDays(today, -1), today]) {
    let rows = [];
    try { rows = sch.shiftsOn(ctx, d) || []; } catch (e) { console.error(e); }
    for (const r of rows) {
      if (!r || !r.shift || !r.emps || !r.emps.length) continue;
      const s = at(d, r.shift.start);
      let e = at(d, r.shift.end); if (e <= s) e += 86400000;
      if (now >= s && now < e) return { shift: r.shift, emps: r.emps, end: e };
    }
  }
  return null;
}

// the first days: a lonely manager is shown how to bring the team in
function coreWidget(ctx) {
  if (!isManager() || employees().length > 2) return null;
  const invite = () => ctxBase.nav('settings');
  return { order: 11, el: h('div', { class: 'card framed core-start' },
    h('div', { class: 'card-head' }, h('span', { class: 'core-start-e', 'aria-hidden': 'true' }, '👋'), h('h3', 'מכניסים את הצוות')),
    h('p', { class: 'muted' }, 'מוסיפים את העובדים (שם, טלפון ותפקיד) ושולחים להם קישור בווצאפ. ככה הסידור, הרשימה והלוח עובדים לכולם.'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onClick: () => editEmployee(null) }, '+ הוספת עובד/ת'),
      h('button', { class: 'btn ghost', onClick: invite }, 'קישור הצטרפות'))) };
}

function renderHome(el, ctx) {
  const hero = h('div', { class: 'hero' });
  const urgent = h('div', { class: 'widgets urgent' });
  const quick = h('div', { class: 'quick' });
  const widgets = h('div', { class: 'widgets' });
  mount(el, hero, urgent, quick, widgets);

  const paintHero = () => {
    const m = me(); if (!m) return;
    const d = new Date(), hr = d.getHours();
    const heb = (() => { try { return d.toLocaleDateString('he-IL-u-ca-hebrew', { day: 'numeric', month: 'long' }); } catch { return ''; } })();
    const icon = hr >= 5 && hr < 12 ? '☀️' : hr >= 12 && hr < 18 ? '🌤️' : '🌙';
    const ns = nowShift(ctx);
    const pulse = [];
    for (const n of NAV) {
      const mod = modules[n.id], p = PULSE[n.id];
      if (!mod || !mod.badge || !p) continue;
      let v = null;
      try { v = mod.badge(ctx); } catch (e) { console.error(e); }
      if (v) pulse.push(h('button', { class: 'hero-chip', onClick: () => ctx.nav(n.id) }, h('span', { 'aria-hidden': 'true' }, p.emoji), h('b', { class: 'num' }, String(v)), p.label));
    }
    const left = ns ? Math.round((ns.end - Date.now()) / 60000) : 0;
    mount(hero,
      h('div', { class: 'hero-deco', 'aria-hidden': 'true' }, wheat()),
      h('div', { class: 'hero-top' },
        h('div', { class: 'grow' },
          h('div', { class: 'hero-hi' }, `${ui.greeting()}, ${m.name.split(' ')[0]}`),
          h('div', { class: 'hero-date' }, `יום ${ui.DAYS[d.getDay()]} · ${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'long' })}${heb ? ' · ' + heb : ''}`)),
        h('span', { class: 'hero-icon', 'aria-hidden': 'true' }, icon)),
      ns && h('button', { class: 'hero-now', onClick: () => ctx.nav('schedule') },
        h('span', { class: 'hero-live', 'aria-hidden': 'true' }),
        h('div', { class: 'grow' },
          h('div', { class: 'hero-now-t' }, `עכשיו במשמרת ${ns.shift.name}`),
          h('div', { class: 'hero-now-s' }, ns.emps.slice(0, 4).map(e => e.name.split(' ')[0]).join(', ') + (ns.emps.length > 4 ? ` ועוד ${ns.emps.length - 4}` : ''),
            left > 0 && left <= 90 ? ` · נגמרת בעוד ${left} דק׳` : '')),
        h('span', { class: 'hero-stack' }, ns.emps.slice(0, 4).map(e => avatar(e.name, e.color)))),
      h('div', { class: 'hero-pulse' }, pulse.length ? pulse : MODULE_IDS.every(id => modules[id]) ? h('span', { class: 'hero-chip calm' }, '☕ אין התראות חדשות') : null));
  };

  const paintQuick = () => {
    const acts = [];
    for (const id of MODULE_IDS) {
      const mod = modules[id];
      if (mod && mod.quick) { try { acts.push(...mod.quick(ctx)); } catch (e) { console.error(e); } }
    }
    quick.classList.toggle('n4', acts.length <= 4);
    mount(quick, acts.slice(0, 8).map(a => h('button', { class: 'quick-btn', onClick: () => { ui.haptic(8); a.run(ctx); } }, h('span', { class: 'quick-emoji', 'aria-hidden': 'true' }, a.emoji), h('span', { class: 'quick-label' }, a.label))));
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
    const setup = coreWidget(ctx);
    if (setup) list.push(setup);
    list.sort((a, b) => a.order - b.order);
    // alarms (a fridge out of range, an urgent message) go right under the hero, above the shortcuts
    const top = list.filter(w => w.order < URGENT_ORDER);
    mount(urgent, top.map(w => w.el));
    list.splice(0, top.length);
    const loading = MODULE_IDS.some(id => !modules[id]);
    if (!list.length) { mount(widgets, loading || top.length ? null : empty('🥐', 'הכול שקט. יום טוב במאפייה!')); return; }
    // when the page gets long, the calm cards wait behind one button
    let fold = list.length > CALM_FOLD_AT ? list.filter(w => w.order >= CALM_ORDER) : [];
    if (fold.length < 2) fold = [];
    const shown = list.filter(w => !fold.includes(w));
    mount(widgets, shown.map(w => w.el),
      fold.length ? [
        h('button', { class: 'home-more' + (homeFoldOpen ? ' on' : ''), 'aria-expanded': homeFoldOpen ? 'true' : 'false', onClick: () => { homeFoldOpen = !homeFoldOpen; paintWidgets(); } },
          homeFoldOpen ? 'לקפל' : `עוד ${fold.length} עדכונים`, h('span', { class: 'home-more-ar', 'aria-hidden': 'true' }, '‹')),
        homeFoldOpen && fold.map(w => w.el),
      ] : null);
  };
  const paint = () => { paintHero(); paintWidgets(); };
  paintQuick();
  const off = ui.live(store, '*', el, paint);
  const tick = setInterval(paintHero, 60000);
  return () => { off(); clearInterval(tick); };
}

// ---------- who am I ----------
function whoAmI() {
  headerTitle && (headerTitle.textContent = '');
  const list = employees();
  const pick = id => { localStorage.setItem(LS_ME, id); store.me = { id, name: store.get('employees', id).name }; toast(`שלום ${store.get('employees', id).name} 👋`, { kind: 'ok' }); window.dispatchEvent(new Event('hg:me')); route(); };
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
  document.body.classList.add('signed-out');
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
// "Add to home screen": Android/desktop Chrome hand us a prompt, iPhone needs two taps in Safari.
let installPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installPrompt = e; });
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

function renderSettings(el, ctx) {
  ctx.setTitle('הגדרות');
  const paint = () => {
    const m = me(); if (!m) return;
    const mgr = isManager();
    const team = employees();
    const inviteUrl = location.origin + location.pathname + (store.mode === 'supabase' && store.teamKey ? '#k=' + encodeURIComponent(store.teamKey) : '');
    const roleText = e => [e.role === 'manager' ? 'מנהל/ת' : 'צוות', ...(e.jobs || [])].join(' · ');
    const managers = team.filter(e => e.role === 'manager'), staff = team.filter(e => e.role !== 'manager');
    const row = e => h('div', { class: 'row line set-person' }, avatar(e.name, e.color),
      h('div', { class: 'grow' }, h('b', e.name, e.id === m.id ? h('span', { class: 'muted' }, ' (את/ה)') : null),
        h('div', { class: 'muted' }, roleText(e), e.maxShifts ? ` · עד ${e.maxShifts} משמרות` : '')),
      e.phone && h('a', { class: 'icon-btn set-wa', href: ui.waLink(e.phone, ''), target: '_blank', rel: 'noopener', 'aria-label': `ווצאפ ל${e.name}` }, '💬'),
      mgr && h('button', { class: 'btn ghost sm', onClick: () => editEmployee(e) }, 'עריכה'));
    let installEl;
    if (standalone()) installEl = h('p', { class: 'muted' }, '✓ האפליקציה מותקנת במכשיר הזה.');
    else if (installPrompt) installEl = h('button', { class: 'btn primary', onClick: async () => { const p = installPrompt; installPrompt = null; p.prompt(); try { const r = await p.userChoice; if (r.outcome === 'accepted') toast('מותקן! מחכה לך במסך הבית 🥖', { kind: 'ok' }); } catch { /* closed */ } paint(); } }, '📲 התקנה במסך הבית');
    else if (isIOS()) installEl = h('p', { class: 'set-steps' }, 'באייפון: פותחים בספארי ← לוחצים על ', h('b', 'שיתוף ⬆️'), ' ← ', h('b', '"הוספה למסך הבית"'), '.');
    else installEl = h('p', { class: 'muted' }, 'בתפריט הדפדפן (⋮) בוחרים "התקנת אפליקציה" או "הוספה למסך הבית".');
    mount(el,
      section('אני',
        card(h('div', { class: 'row' }, avatar(m.name, m.color), h('div', { class: 'grow' }, h('b', m.name), h('div', { class: 'muted' }, roleText(m))),
          h('button', { class: 'btn ghost sm', onClick: () => editEmployee(m, { self: true }) }, 'הפרטים שלי')),
          h('div', { class: 'row wrap set-me-acts' },
            h('button', { class: 'btn ghost sm', onClick: () => { localStorage.removeItem(LS_ME); store.me = null; window.dispatchEvent(new Event('hg:me')); route(); } }, '🔄 החלפת משתמש בטלפון הזה')))),
      section(`הצוות · ${team.length}`,
        card(
          managers.length ? [h('div', { class: 'set-sub' }, 'מנהלים'), managers.map(row)] : null,
          staff.length ? [h('div', { class: 'set-sub' }, 'צוות'), staff.map(row)] : null,
          mgr ? h('button', { class: 'btn primary block set-add', onClick: () => editEmployee(null) }, '+ הוספת עובד/ת')
            : h('p', { class: 'muted set-note' }, 'הוספה ועריכה של עובדים - אצל המנהלים.'))),
      section('הזמנת הצוות לאפליקציה',
        card(h('p', { class: 'muted' }, 'שולחים את הקישור בקבוצת הווצאפ של העובדים. כל אחד פותח, בוחר את השם שלו, ו"מוסיף למסך הבית".'),
          store.mode === 'local' && h('p', { class: 'set-warn' }, '⚠️ כרגע במצב הדגמה: מי שיפתח את הקישור יקבל אפליקציה ריקה משלו, לא את הנתונים מהטלפון הזה.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn wa', onClick: () => ui.openWhatsApp('', `🥖 ${CONFIG.BAKERY} - אפליקציית הצוות\nהזמנות, סידור עבודה, בטיחות מזון ולוח צוות במקום אחד.\nלהצטרפות: ${inviteUrl}`) }, 'שליחה בווצאפ'),
            h('button', { class: 'btn ghost', onClick: async () => { try { await navigator.clipboard.writeText(inviteUrl); toast('הקישור הועתק', { kind: 'ok' }); } catch { toast(inviteUrl); } } }, 'העתקת קישור')))),
      section('במסך הבית של הטלפון', card(h('p', { class: 'muted' }, 'נפתחת בלחיצה, במסך מלא, וממשיכה לעבוד גם בלי אינטרנט.'), installEl)),
      section('המחירון בטלוויזיה',
        card(h('p', { class: 'muted' }, 'המחירים במסך ובתפריט בטלפון מגיעים מהגיליון.'),
          h('div', { class: 'row wrap' },
            h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/edit', target: '_blank', rel: 'noopener' }, 'עריכת מחירים'),
            h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/m/', target: '_blank', rel: 'noopener' }, 'התפריט בטלפון')))),
      section('נתונים',
        card(h('p', { class: 'muted' }, store.mode === 'local' ? 'מצב הדגמה: הנתונים נשמרים רק במכשיר הזה.' : `מסונכרן בין כל הטלפונים${store.outbox.length ? ` · ${store.outbox.length} שינויים ממתינים לשליחה` : ''}.`),
          h('div', { class: 'row wrap' },
            mgr && h('button', { class: 'btn ghost', onClick: () => { ui.download(`hagvul-backup-${ui.todayISO()}.json`, JSON.stringify(store.dump(), null, 1), 'application/json'); toast('קובץ הגיבוי ירד למכשיר', { kind: 'ok' }); } }, '💾 גיבוי לקובץ'),
            store.mode === 'supabase' && h('button', { class: 'btn ghost', onClick: () => { store.pull(); store.flush(); toast('מסנכרן…'); } }, 'סנכרון עכשיו')))),
      h('p', { class: 'set-foot muted' }, `${CONFIG.BAKERY} · יפת 262, יפו · נאפה באהבה 🥖`),
    );
  };
  return ui.live(store, ['employees'], el, paint);
}

export async function editEmployee(e, { self = false } = {}) {
  const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];
  // a staff member edits only their own name and phone; managers edit everything
  const full = isManager();
  const mine = !!(e && me() && e.id === me().id);
  const fields = [
    { key: 'name', label: 'שם', value: e && e.name, required: true, autofocus: !e },
    { key: 'phone', label: 'טלפון (לווצאפ)', type: 'tel', dir: 'ltr', value: e && e.phone, placeholder: '050-0000000' },
  ];
  if (full) fields.push(
    { key: 'role', label: 'הרשאה', type: 'select', value: e ? e.role : 'staff', options: [{ value: 'staff', label: 'צוות' }, { value: 'manager', label: 'מנהל/ת (סידור, ספקים, הגדרות)' }] },
    { key: 'jobs', label: 'תפקידים', type: 'chips', value: e ? e.jobs : [], options: JOBS.map(j => ({ value: j, label: j })) },
    { key: 'maxShifts', label: 'מקסימום משמרות בשבוע', type: 'number', value: e ? e.maxShifts ?? '' : '', half: true, hint: 'ריק = בלי הגבלה' });
  const v = await formDialog(self ? 'הפרטים שלי' : e ? 'עריכת עובד/ת' : 'עובד/ת חדש/ה', fields, { extra: e && full && !mine ? h('button', { class: 'btn danger ghost', onClick: async ev => {
    const sheetX = ev.currentTarget.closest('.modal').querySelector('.modal-head .icon-btn');
    if (await confirmDialog(`להסיר את ${e.name} מהצוות? ההיסטוריה נשמרת.`, { danger: true, ok: 'הסרה' })) { store.update('employees', e.id, { active: false }); sheetX.click(); toast(`${e.name} הוסר/ה מהצוות`); }
  } }, 'הסרה מהצוות') : null });
  if (!v) return;
  // the last manager can't take away their own keys
  if (full && mine && v.role !== 'manager' && !employees().some(x => x.id !== e.id && x.role === 'manager')) { v.role = 'manager'; toast('נשאר/ת מנהל/ת: חייב להיות לפחות מנהל אחד', { kind: 'warn' }); }
  const saved = store.put('employees', { ...(e || { active: true, color: ui.colorFor(v.name) }), ...v, id: e && e.id });
  if (mine) store.me = { id: saved.id, name: saved.name };
  toast(e ? 'נשמר' : `${saved.name} נוסף/ה לצוות 🎉`, { kind: 'ok' });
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
  store.on('employees', () => { if (!me() && store.status !== 'needs-key' && store.status !== 'bad-key' && !document.querySelector('.who')) route(); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();

// for modules that need it, and for debugging
window.hg = { store, ui, ctx: ctxBase, modules };
