// The board screen: who is on shift, the writing box, filters, and the posts by day.
import * as ui from '../../ui/index.js';
import { COL, DAY, FILTERS, ts, byNewest, posts, ackers, workDay, getSeen, markSeen, onBoard } from './posts.js';
import { shiftStrip } from './people.js';
import { createComposer } from './composer.js';
import { postCard } from './card.js';

const { h, mount, empty, addDays, DAYS } = ui;

const PAGE = 30;
// survives re-renders
let filter = 'all';
let shown = PAGE;

// grouped by work day: the night shift until 05:00 still belongs to the evening before
function dayLabel(t) {
  const iso = ui.isoDate(new Date(t - 5 * 3600000)), today = workDay();
  if (iso === today) return 'היום';
  if (iso === addDays(today, -1)) return 'אתמול';
  return `יום ${DAYS[ui.dayOfWeek(iso)]} · ${ui.fmtDate(iso)}`;
}
function matches(ctx, p, f) {
  const m = ctx.me();
  if (f === 'all') return true;
  if (f === 'handoff') return p.kind === 'handoff';
  if (f === 'urgent') return p.kind === 'urgent';
  if (f === 'missing') return p.kind === 'missing';
  if (f === 'mine') return p.byId === m.id || p.to === m.id;
  return true;
}
function counts(ctx, list) {
  const m = ctx.me(), day = Date.now() - DAY;
  return {
    urgent: list.filter(p => p.kind === 'urgent' && p.byId !== m.id && ts(p) > day && !ackers(p).includes(m.id)).length,
    missing: list.filter(p => p.kind === 'missing' && !p.handled).length,
  };
}

export function render(root, ctx) {
  const m = ctx.me();
  root.classList.add('m-board');
  const prevSeen = getSeen(m.id);
  markSeen(m.id);
  const rendered = new Set(); let firstPaint = true;

  const param = ctx.params[0];
  // a deep link picks the filter; a plain visit always opens the whole board (no "where did everything go?")
  filter = ['handoffs', 'urgent', 'missing', 'mine', 'all'].includes(param) ? (param === 'handoffs' ? 'handoff' : param) : 'all';
  shown = PAGE;

  const stripEl = h('div', { class: 'bd-strip-wrap' });
  const composer = createComposer(ctx, { onPosted: () => { if (filter !== 'all' && filter !== 'mine') { filter = 'all'; } paintFeed(); } });
  const filtersEl = h('div', { class: 'bd-filters', role: 'tablist' });
  const feedEl = h('div', { class: 'bd-feed', 'aria-live': 'polite' });
  const fab = h('button', { class: 'fab bd-fab', 'aria-label': 'הודעה חדשה', hidden: true, onClick: () => {
    composer.el.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(composer.focus, 350);
  } }, '✍️');
  mount(root, stripEl, composer.el, filtersEl, feedEl, fab);

  if (param === 'handoff' || param === 'new') composer.setKind(param === 'handoff' ? 'handoff' : 'note', true);
  if (param) history.replaceState(null, '', '#/board');

  function paintFilters(list) {
    const c = counts(ctx, list);
    mount(filtersEl, FILTERS.map(f => {
      const n = f.id === 'urgent' ? c.urgent : f.id === 'missing' ? c.missing : 0;
      return h('button', {
        class: 'chip bd-fchip' + (filter === f.id ? ' on' : ''), role: 'tab', 'aria-selected': filter === f.id ? 'true' : 'false',
        onClick: () => { filter = f.id; shown = PAGE; paintFeed(); feedEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
      }, f.label, n ? h('span', { class: 'bd-fcount' + (f.id === 'urgent' ? ' bad' : '') }, n) : null);
    }));
  }

  function toComposer(k) { composer.setKind(k); composer.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
  function emptyFor(f) {
    if (f === 'handoff') return empty('🔄', 'עוד לא היו מסירות. בסוף המשמרת: חצי דקה, ומי שבא אחרייך יודע הכול.', h('button', { class: 'btn primary', onClick: () => toComposer('handoff') }, '🔄 למסור משמרת'));
    if (f === 'urgent') return empty('😌', 'אין שום דבר דחוף. ככה אנחנו אוהבים.');
    if (f === 'missing') return empty('🙌', 'לא חסר כלום. איזה כיף!', h('button', { class: 'btn ghost', onClick: () => toComposer('missing') }, '📦 משהו נגמר?'));
    if (f === 'mine') return empty('✍️', 'עוד לא כתבת כלום בלוח. מה שלומך היום?', h('button', { class: 'btn ghost', onClick: () => toComposer('note') }, 'לכתוב משהו'));
    return empty('🥐', 'הלוח עוד ריק. כתבו את ההודעה הראשונה - למשל מה כבר נאפה הבוקר.', h('button', { class: 'btn primary', onClick: () => toComposer('note') }, '✍️ לכתוב ללוח'));
  }

  function paintFeed() {
    if (!root.isConnected) return;
    const all = posts(ctx).sort(byNewest);
    paintFilters(all);
    mount(stripEl, shiftStrip(ctx));
    let list = all.filter(p => matches(ctx, p, filter));
    if (filter === 'missing') list.sort((a, b) => (!!a.handled - !!b.handled) || byNewest(a, b));
    const pinned = list.filter(p => p.pinned);
    const rest = list.filter(p => !p.pinned);
    const unread = p => p.byId !== m.id && ts(p) > prevSeen && ts(p) > Date.now() - 3 * DAY;
    const card = p => { const c = postCard(ctx, p, { unread: unread(p), isNew: !firstPaint && !rendered.has(p.id) }); rendered.add(p.id); return c; };
    const out = [];
    if (!list.length) out.push(emptyFor(filter));
    if (pinned.length) out.push(h('div', { class: 'bd-group' }, h('div', { class: 'bd-day' }, h('span', '📌 נעוץ')), pinned.map(card)));
    let lastDay = null, group = null;
    for (const p of rest.slice(0, shown)) {
      const lab = filter === 'missing' && p.handled ? 'טופלו' : dayLabel(ts(p));
      if (lab !== lastDay) { lastDay = lab; group = h('div', { class: 'bd-group' }, h('div', { class: 'bd-day' }, h('span', lab))); out.push(group); }
      group.appendChild(card(p));
    }
    if (rest.length > shown) out.push(h('button', { class: 'btn ghost block bd-moreposts', onClick: () => { shown += PAGE; paintFeed(); } }, `להציג עוד (${rest.length - shown})`));
    else if (rest.length > 6) out.push(h('div', { class: 'bd-end' }, '🥖 זה הכול. משמרת טובה!'));
    const y = window.scrollY;
    mount(feedEl, out);
    window.scrollTo(0, y);
    firstPaint = false;
    if (onBoard() && !document.hidden) markSeen(m.id);
  }

  const off = ctx.store.on([COL, 'employees', 'products', 'assign', 'shiftTypes', 'weeks'], paintFeed);
  paintFeed();
  const tick = setInterval(paintFeed, 60000);
  const onVis = () => { if (!document.hidden) paintFeed(); };
  document.addEventListener('visibilitychange', onVis);
  let io = null;
  if ('IntersectionObserver' in window) {
    io = new IntersectionObserver(([e]) => { fab.hidden = e.isIntersecting; }, { threshold: 0 });
    io.observe(composer.el);
  }
  return () => {
    off(); clearInterval(tick); document.removeEventListener('visibilitychange', onVis);
    io && io.disconnect();
    markSeen(m.id);
  };
}
