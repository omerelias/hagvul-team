import { glyph, iconed, noIcon } from './icons.js';
export { glyph, hasIcon, icon, iconed, noIcon } from './icons.js';
// UI kit shared by every module. Everything that comes from data is set as text, never as HTML.

// h('div', {class:'x', onClick: fn, style:{...}, dataset:{...}}, 'text', child, [children])
export function h(tag, attrs, ...children) {
  const el = tag === 'frag' ? document.createDocumentFragment() : document.createElement(tag);
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) {
    children.unshift(attrs); attrs = null;
  }
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class' || k === 'className') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'text') el.textContent = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children) {
    if (c == null || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else if (c instanceof Node) el.appendChild(c);
    else el.appendChild(document.createTextNode(String(c)));
  }
}
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
export function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); return el; }
export function mount(el, ...children) { clear(el); append(el, children); return el; }

// ---------- dates (all local time, ISO yyyy-mm-dd strings for days) ----------
export const DAYS = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
export const DAYS_SHORT = ['א׳', 'ב׳', 'ג׳', 'ד׳', 'ה׳', 'ו׳', 'ש׳'];
const pad = n => String(n).padStart(2, '0');
export function isoDate(d = new Date()) { d = new Date(d); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export const todayISO = () => isoDate(new Date());
export function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
export function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return isoDate(d); }
export function weekStart(iso = todayISO()) { const d = parseISO(iso); d.setDate(d.getDate() - d.getDay()); return isoDate(d); } // Sunday
export function dayOfWeek(iso) { return parseISO(iso).getDay(); }
export function fmtDate(iso, opts = { day: 'numeric', month: 'numeric' }) { return parseISO(iso).toLocaleDateString('he-IL', opts); }
export function fmtDayDate(iso) { return `${DAYS[dayOfWeek(iso)]} ${fmtDate(iso)}`; }
export function fmtTime(ts) { return new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit' }); }
export function fmtDateTime(ts) { const d = new Date(ts); return `${d.toLocaleDateString('he-IL', { day: 'numeric', month: 'numeric' })} ${fmtTime(ts)}`; }
export function daysBetween(fromIso, toIso) { return Math.round((parseISO(toIso) - parseISO(fromIso)) / 86400000); }
export function relTime(ts) {
  const s = (Date.now() - new Date(ts).getTime()) / 1000;
  if (s < 60) return 'עכשיו';
  if (s < 3600) return `לפני ${Math.floor(s / 60)} דק׳`;
  if (s < 86400) return `לפני ${Math.floor(s / 3600)} שע׳`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'אתמול' : `לפני ${d} ימים`;
}
export function greeting() {
  const hr = new Date().getHours();
  if (hr < 5) return 'לילה טוב';
  if (hr < 12) return 'בוקר טוב';
  if (hr < 17) return 'צהריים טובים';
  return 'ערב טוב';
}

// ---------- WhatsApp ----------
// Israeli numbers: 050-1234567 -> 972501234567. Keeps numbers that already have a country code.
export function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('0')) d = '972' + d.slice(1);
  if (d.startsWith('9720')) d = '972' + d.slice(4); // +972-050...
  return d;
}
// Could this be a whole number? An Israeli mobile has exactly 10 digits, so a missing one is noticed.
export const phoneOk = p => { const n = normPhone(p); return n.startsWith('9725') ? n.length === 12 : n.length >= 11 && n.length <= 15; };
export function waLink(phone, text) {
  const n = normPhone(phone);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
export function openWhatsApp(phone, text) {
  const url = phone ? waLink(phone, text) : `https://wa.me/?text=${encodeURIComponent(text)}`;
  window.open(url, '_blank', 'noopener');
}
export async function shareText(text, title) {
  if (navigator.share) { try { await navigator.share({ text, title }); return true; } catch { return false; } }
  openWhatsApp('', text); return true;
}

// ---------- feedback ----------
let toastWrap;
export function toast(msg, { action, onAction, ms = 3200, kind = '' } = {}) {
  if (!toastWrap) { toastWrap = h('div', { class: 'toasts', 'aria-live': 'polite' }); document.body.appendChild(toastWrap); }
  msg = noIcon(msg);
  const t = h('div', { class: 'toast ' + kind }, h('span', msg),
    action && h('button', { class: 'toast-act', onClick: () => { onAction && onAction(); t.remove(); } }, action));
  // the same words twice in a row replace each other, and at most three stay on screen
  for (const o of [...toastWrap.children]) if (o.firstChild && o.firstChild.textContent === String(msg)) o.remove();
  toastWrap.appendChild(t);
  while (toastWrap.children.length > 3) toastWrap.firstChild.remove();
  if (navigator.vibrate && kind === 'ok') navigator.vibrate(12);
  setTimeout(() => t.classList.add('out'), ms);
  setTimeout(() => t.remove(), ms + 400);
}

// ---------- the phone's back button and sheets ----------
// Every open sheet owns one history entry (same address, state {hgModal:id}), so the phone's back
// button closes the sheet and stays on the screen. A sheet closed any other way (a button) never
// calls history.back() - that would race with a module navigating right after. Its entry is only
// marked "spent", and when the person later presses back onto or off a spent entry we quietly take
// one more step, so every press still does something visible.
const openModals = []; // [{id, close}] bottom -> top
let modalSeq = Date.now(), backing = 0, backTimer = null; // ids keep growing across reloads
let cur = history.state, curHref = location.href; // the entry we are on (history has no getter for the one we left)
const afterBack = [];
{
  const wrap = k => { const f = history[k].bind(history); history[k] = (st, ...r) => { f(st, ...r); cur = history.state; curHref = location.href; }; };
  wrap('pushState'); wrap('replaceState');
  window.addEventListener('hashchange', () => { cur = history.state; curHref = location.href; });
}
function settleBack() {
  backing = 0; clearTimeout(backTimer);
  while (afterBack.length && !backing) afterBack.shift()();
}
export function whenHistoryIdle(fn) { if (backing) afterBack.push(fn); else fn(); }
function stepBack() {
  backing++;
  clearTimeout(backTimer);
  backTimer = setTimeout(settleBack, 600); // never wait forever
  history.back();
}
const spent = st => !!(st && (st.hgSpent || (st.hgModal && !openModals.some(m => m.id === st.hgModal))));
let press = null; // the back press being completed: {extra, steps}
window.addEventListener('popstate', e => {
  // (a hash navigation also fires popstate - synchronously, with a new address - so it never counts as leaving a spent entry)
  const left = cur, leftHref = curHref; cur = e.state; curHref = location.href;
  const ours = backing > 0;
  let closed = false;
  if (ours) { backing = 0; clearTimeout(backTimer); }
  else {
    // leaving a spent entry changes nothing on screen, so that press owes one more step
    press = { extra: !!(left && left.hgSpent && leftHref === location.href), steps: 0 };
    // the person went back: close every sheet above the entry we landed on
    const at = (e.state && (e.state.hgModal || e.state.hgUnder)) || 0;
    for (const m of openModals.slice().reverse()) if (m.id > at) { m.close(true); closed = true; }
    if (closed) press.extra = false;
  }
  // our own steps, and presses that only closed a sheet, are not route changes for anyone else
  if (ours || closed) e.stopImmediatePropagation();
  // step over spent entries, plus the one step a press owes
  if (press && press.steps < 6 && (spent(e.state) || press.extra)) {
    if (!spent(e.state)) press.extra = false;
    press.steps++;
    e.stopImmediatePropagation(); stepBack(); return;
  }
  press = null;
  settleBack();
});

// modal({title, body: Node|Node[], actions:[{label, kind:'primary'|'danger'|'ghost', onClick(close) -> false keeps open}], sheet: true})
export function modal({ title, body, actions = [], sheet = true, wide = false, onClose } = {}) {
  const prevFocus = document.activeElement;
  const id = ++modalSeq;
  const rec = { id, close: null };
  let closed = false;
  const close = (fromHistory) => {
    back.classList.add('out');
    setTimeout(() => back.remove(), 180);
    if (closed) return;
    closed = true;
    const i = openModals.indexOf(rec); if (i >= 0) openModals.splice(i, 1);
    window.removeEventListener('hashchange', onRoute);
    // closed by a button: its history entry is spent (unless the page already moved on)
    if (fromHistory !== true && history.state && history.state.hgModal === id) {
      const st = { ...history.state, hgSpent: true, hgUnder: openModals.length ? openModals[openModals.length - 1].id : 0 }; // what is still open below delete st.hgModal;
      history.replaceState(st, '');
    }
    onClose && onClose();
    prevFocus && prevFocus.isConnected && prevFocus.focus && prevFocus.focus({ preventScroll: true });
  };
  rec.close = close;
  // a route change (a module navigating) closes the dialog instead of leaving it over the next screen.
  // Compared with the address at opening, so "navigate, then open a sheet" in one go keeps the sheet.
  let openHash = location.hash;
  const onRoute = () => { if (location.hash !== openHash) close(true); };
  window.addEventListener('hashchange', onRoute);
  const box = h('div', { class: 'modal' + (sheet ? ' sheet' : '') + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-grip' }),
    title && h('div', { class: 'modal-head' }, h('h3', iconed(title)), h('button', { class: 'icon-btn', 'aria-label': 'סגירה', onClick: () => close() }, glyph('x'))),
    h('div', { class: 'modal-body' }, body),
    actions.length ? h('div', { class: 'modal-actions' }, actions.map(a => h('button', {
      class: 'btn ' + (a.kind || ''), disabled: a.disabled,
      onClick: async () => { const r = a.onClick ? await a.onClick(close) : undefined; if (r !== false) close(); },
    }, iconed(a.label)))) : null,
  );
  const back = h('div', { class: 'modal-back', onClick: e => { if (e.target === back) close(); } }, box);
  document.body.appendChild(back);
  openModals.push(rec);
  whenHistoryIdle(() => { if (closed) return; openHash = location.hash; history.pushState({ ...(history.state || {}), hgModal: id }, ''); });
  requestAnimationFrame(() => {
    back.classList.add('in');
    const f = box.querySelector('[autofocus]') || box.querySelector('input:not([type=checkbox]),textarea,select');
    if (f && !matchMedia('(pointer:coarse)').matches) f.focus();
    else if (f && f.hasAttribute('autofocus')) f.focus();
  });
  return { close: () => close(), el: box };
}
// Escape closes only the top sheet
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && openModals.length) { e.preventDefault(); openModals[openModals.length - 1].close(); }
});

export function confirmDialog(text, { ok = 'אישור', danger = false, title = 'רגע…' } = {}) {
  return new Promise(res => {
    let done = false;
    modal({
      title, sheet: true,
      body: h('p', { class: 'confirm-text' }, text),
      onClose: () => { if (!done) res(false); },
      actions: [
        { label: 'ביטול', kind: 'ghost', onClick: () => { done = true; res(false); } },
        { label: ok, kind: danger ? 'danger' : 'primary', onClick: () => { done = true; res(true); } },
      ],
    });
  });
}

// form([{key,label,type:'text'|'number'|'tel'|'select'|'textarea'|'date'|'time'|'days'|'chips', options:[{value,label}], value, placeholder, required}])
// -> {el, values(), validate()}
export function form(fields) {
  const inputs = {};
  const el = h('div', { class: 'form' }, fields.map(f => {
    let input;
    if (f.type === 'select') {
      input = h('select', { id: 'f_' + f.key }, (f.options || []).map(o => h('option', { value: o.value, selected: String(o.value) === String(f.value ?? '') }, o.label)));
    } else if (f.type === 'textarea') {
      input = h('textarea', { id: 'f_' + f.key, rows: f.rows || 3, placeholder: f.placeholder || '' });
      input.value = f.value ?? '';
    } else if (f.type === 'days') {
      const sel = new Set(f.value || []);
      input = h('div', { class: 'days-pick' }, DAYS_SHORT.map((d, i) => h('button', {
        type: 'button', class: 'chip' + (sel.has(i) ? ' on' : ''),
        onClick: e => { sel.has(i) ? sel.delete(i) : sel.add(i); e.currentTarget.classList.toggle('on'); },
      }, d)));
      input.getValue = () => [...sel].sort();
    } else if (f.type === 'chips') {
      const sel = new Set(f.value || []);
      input = h('div', { class: 'chips-pick' }, (f.options || []).map(o => h('button', {
        type: 'button', class: 'chip' + (sel.has(o.value) ? ' on' : ''),
        onClick: e => { sel.has(o.value) ? sel.delete(o.value) : sel.add(o.value); e.currentTarget.classList.toggle('on'); },
      }, o.label)));
      input.getValue = () => [...sel];
    } else {
      input = h('input', {
        id: 'f_' + f.key, type: f.type === 'number' ? 'text' : (f.type || 'text'),
        inputmode: f.type === 'number' ? 'decimal' : (f.type === 'tel' ? 'tel' : null),
        placeholder: f.placeholder || '', autocomplete: 'off', dir: f.dir || null,
      });
      input.value = f.value ?? '';
    }
    if (f.autofocus) input.setAttribute('autofocus', '');
    inputs[f.key] = { f, input };
    return h('label', { class: 'field' + (f.half ? ' half' : '') }, h('span', { class: 'field-label' }, f.label), input, f.hint && h('small', { class: 'hint' }, f.hint));
  }));
  const values = () => {
    const v = {};
    for (const [k, { f, input }] of Object.entries(inputs)) {
      if (input.getValue) v[k] = input.getValue();
      else if (f.type === 'number') { const n = parseFloat(String(input.value).replace(',', '.')); v[k] = isNaN(n) ? (f.empty ?? null) : n; }
      else v[k] = input.value.trim();
    }
    return v;
  };
  const validate = () => {
    for (const { f, input } of Object.values(inputs)) {
      if (f.required && !String(input.value || '').trim()) { input.classList.add('bad'); input.focus(); toast(`חסר: ${f.label}`, { kind: 'warn' }); return false; }
    }
    return true;
  };
  return { el, values, validate, inputs };
}

// Opens a form in a sheet. Resolves with values or null.
export function formDialog(title, fields, { ok = 'שמירה', extra } = {}) {
  return new Promise(res => {
    const f = form(fields);
    let done = false;
    modal({
      title, body: [f.el, extra || null],
      onClose: () => { if (!done) res(null); },
      actions: [
        { label: 'ביטול', kind: 'ghost' },
        { label: ok, kind: 'primary', onClick: () => { if (!f.validate()) return false; done = true; res(f.values()); } },
      ],
    });
  });
}

// ---------- small components ----------
export function stepper(value, onChange, { step = 1, min = 0, unit = '' } = {}) {
  let v = Number(value) || 0;
  const out = h('button', { class: 'stepper-val', type: 'button', onClick: async () => {
    const r = await formDialog('כמות', [{ key: 'q', label: unit ? `כמות (${unit})` : 'כמות', type: 'number', value: v, autofocus: true }]);
    if (r && r.q != null) set(r.q);
  } }, fmtQty(v));
  const set = n => { v = Math.max(min, Math.round(n * 100) / 100); out.textContent = fmtQty(v); onChange(v); };
  return h('div', { class: 'stepper' },
    h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'פחות', onClick: () => set(v - step) }, '−'),
    out,
    h('button', { class: 'stepper-btn', type: 'button', 'aria-label': 'עוד', onClick: () => set(v + step) }, '+'));
}
export const fmtQty = n => (Math.round(Number(n) * 100) / 100).toLocaleString('he-IL');

export function empty(sign, text, action) {
  return h('div', { class: 'empty' }, h('div', { class: 'empty-emoji' }, glyph(sign)), h('p', text), action || null);
}
export function tabs(items, active, onPick) {
  const el = h('div', { class: 'tabs', role: 'tablist' }, items.map(t => h('button', {
    class: 'tab' + (t.id === active ? ' on' : ''), role: 'tab', 'aria-selected': t.id === active ? 'true' : 'false',
    onClick: () => onPick(t.id),
  }, iconed(t.label), t.badge ? h('span', { class: 'badge' }, t.badge) : null)));
  // the open tab is always in sight, also on a narrow phone
  requestAnimationFrame(() => {
    const on = el.querySelector('.tab.on'); if (!on || !el.isConnected) return;
    const r = on.getBoundingClientRect(), box = el.getBoundingClientRect();
    if (r.left < box.left) el.scrollLeft += r.left - box.left - 14; else if (r.right > box.right) el.scrollLeft += r.right - box.right + 14;
  });
  return el;
}
// "פריט אחד" / "3 פריטים"
export const plural = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
export function section(title, ...children) {
  return h('section', { class: 'sec' }, h('h2', { class: 'sec-title' }, iconed(title)), ...children);
}
export function card(...children) { return h('div', { class: 'card' }, ...children); }
export function pill(text, kind = '') { return h('span', { class: 'pill ' + kind }, iconed(text)); }
export function avatar(name, color) {
  const initials = String(name || '?').trim().split(/\s+/).map(w => w[0]).slice(0, 2).join('');
  return h('span', { class: 'avatar', style: `--av:${/^#[0-9a-f]{3,8}$/i.test(color || '') ? color : colorFor(name)}` }, initials);
}
const PALETTE = ['#8f6a24', '#5a3417', '#a2542c', '#6b7a3a', '#3f6a75', '#8a3b52', '#b07a2a', '#4e5a8a', '#7a4a22', '#2f7a5a'];
export function colorFor(s) { let x = 0; for (const c of String(s)) x = (x * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[x % PALETTE.length]; }

// progress ring: pct 0..1
export function ring(pct, label, size = 64) {
  const r = 26, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct));
  const svg = `<svg viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--line)" stroke-width="5"/><circle cx="32" cy="32" r="${r}" fill="none" stroke="${p >= 1 ? 'var(--ok)' : 'var(--gold)'}" stroke-width="5" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - p)}" transform="rotate(-90 32 32)"/></svg>`;
  const wrap = h('div', { class: 'ring', style: { width: size + 'px', height: size + 'px' } });
  wrap.innerHTML = svg; // static markup, no data inside
  wrap.appendChild(h('span', { class: 'ring-label' }, label));
  return wrap;
}

// Re-render helper: calls render() when the given collections change, but waits while the
// person is typing inside root, so focus and half-typed text are never lost.
export function live(store, cols, root, render) {
  let pending = false;
  const run = () => {
    if (!root.isConnected) return;
    const a = document.activeElement;
    if (a && root.contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) {
      if (!pending) { pending = true; a.addEventListener('blur', () => { pending = false; setTimeout(run, 0); }, { once: true }); }
      return;
    }
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
  };
  const off = store.on(cols, run);
  render();
  return () => off();
}

export function download(filename, text, type = 'text/plain') {
  const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: filename });
  document.body.appendChild(a); a.click(); a.remove();
}

export function haptic(ms = 10) { if (navigator.vibrate) navigator.vibrate(ms); }

// After a form: only what the person really changed. What someone else changed while it was open stays.
export function changedFields(was, values) {
  const flat = v => JSON.stringify(v === null || v === undefined || (Array.isArray(v) && !v.length) ? '' : v);
  return Object.fromEntries(Object.entries(values).filter(([k, v]) => flat(v) !== flat(was[k])));
}
// Is the person in the middle of something that a reload would throw away?
export function busy() {
  if (document.querySelector('.modal-back, .dz-scan:not([hidden]), .dz-viewer')) return true;
  const a = document.activeElement;
  return !!a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !!a.value;
}
