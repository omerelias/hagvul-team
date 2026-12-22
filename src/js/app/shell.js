// The frame around every screen: top bar, connection light, bottom navigation.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';
import { ctx, modules, me } from './context.js';
const { h, mount, toast, avatar } = ui;

export const NAV = [
  { id: 'home', label: 'בית', icon: 'home' },
  { id: 'orders', label: 'הזמנות', icon: 'basket', tone: 'gold' }, // a count of items on the list, not an alarm
  { id: 'schedule', label: 'סידור', icon: 'calendar' },
  { id: 'safety', label: 'בטיחות', icon: 'shield' },
  { id: 'board', label: 'צוות', icon: 'chat' },
];

export function wheat() {
  const s = h('span', { class: 'wheat', 'aria-hidden': 'true' });
  s.innerHTML = '<svg viewBox="0 0 60 200" width="14" height="40"><path d="M30 198 C31 150 30 90 30 20" fill="none" stroke="currentColor" stroke-width="5"/><g fill="currentColor"><ellipse cx="30" cy="14" rx="6" ry="13"/><ellipse cx="20" cy="40" rx="7" ry="15" transform="rotate(-28 20 40)"/><ellipse cx="40" cy="40" rx="7" ry="15" transform="rotate(28 40 40)"/><ellipse cx="20" cy="70" rx="7" ry="15" transform="rotate(-28 20 70)"/><ellipse cx="40" cy="70" rx="7" ry="15" transform="rotate(28 40 70)"/><ellipse cx="20" cy="100" rx="7" ry="15" transform="rotate(-28 20 100)"/><ellipse cx="40" cy="100" rx="7" ry="15" transform="rotate(28 40 100)"/></g></svg>';
  return s;
}

const STATUS = {
  online: ['מחובר · מסונכרן', 'ok'], sending: ['שולח…', 'ok'], offline: ['אין אינטרנט · שומר במכשיר', 'warn'], error: ['בעיה בשרת · שומר במכשיר', 'warn'],
  local: ['מצב הדגמה · נשמר רק במכשיר הזה', 'demo'], starting: ['מתחבר…', ''], 'signed-out': ['לא מחובר', 'warn'],
};
export function statusText() {
  if (store.storageError) return ['אין מקום פנוי בטלפון · שינויים עלולים לא להישמר', 'bad'];
  const [t, k] = STATUS[store.status] || [store.status, ''];
  const n = store.pending;
  return [t + (n && store.status !== 'sending' ? ` · ${n === 1 ? 'שינוי אחד ממתין' : n + ' שינויים ממתינים'} לשליחה` : ''), k];
}

let headerTitle, navEl;
export let view;
export const setTitle = t => { headerTitle.textContent = t || ''; };
export function markNav(id) { for (const a of navEl.querySelectorAll('.nav-item')) a.classList.toggle('on', a.dataset.id === id || (id === 'docs' && a.dataset.id === 'safety')); }

export function buildShell(root) {
  const dot = h('span', { class: 'status-dot' });
  const statusBtn = h('button', { class: 'status-btn', onClick: () => toast(statusText()[0]) }, dot);
  headerTitle = h('div', { class: 'top-title' });
  const meBtn = h('button', { class: 'top-me', 'aria-label': 'הגדרות', onClick: () => ctx.nav('settings') });
  const top = h('header', { class: 'top' },
    h('button', { class: 'brand', onClick: () => ctx.nav('home') }, wheat(), h('span', { class: 'brand-name' }, CONFIG.BAKERY)),
    headerTitle, h('div', { class: 'top-side' }, statusBtn, meBtn));
  view = h('main', { class: 'view', id: 'view' });
  navEl = h('nav', { class: 'bottom-nav' }, NAV.map(n => h('a', { href: '#/' + n.id, class: 'nav-item', dataset: { id: n.id } },
    h('span', { class: 'nav-icon' }, ui.icon(n.icon)), h('span', { class: 'nav-label' }, n.label), h('span', { class: 'nav-badge', hidden: true }))));
  mount(root, top, view, navEl);
  const paintMe = () => { const m = me(); mount(meBtn, m ? avatar(m.name, m.color) : ui.icon('settings')); };
  const paintStatus = () => { const [t, k] = statusText(); dot.className = 'status-dot ' + k; dot.title = t; statusBtn.setAttribute('aria-label', 'מצב חיבור: ' + t); };
  paintMe(); paintStatus();
  store.on('employees', paintMe);
  window.addEventListener('hg:me', paintMe); // demo: someone picked their name
  store.on('status', paintStatus);
  store.on('*', () => { paintBadges(); paintStatus(); });
  return view;
}

export function paintBadges() {
  for (const a of navEl.querySelectorAll('.nav-item')) {
    const m = modules[a.dataset.id], b = a.querySelector('.nav-badge');
    let n = null;
    try { n = m && m.badge && me() ? m.badge(ctx) : null; } catch (e) { console.error(e); }
    b.hidden = !n; b.textContent = n || '';
    b.classList.toggle('gold', !!(NAV.find(x => x.id === a.dataset.id) || {}).tone);
  }
}
