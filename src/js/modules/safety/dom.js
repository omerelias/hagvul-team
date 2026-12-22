// Small pieces of screen used by several tabs: delete button, long press, temperature line.
import * as ui from '../../ui/index.js';
import { inRange } from './common.js';
const { h, toast, icon } = ui;

const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs = {}) { const e = document.createElementNS(SVGNS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; }
export const go = () => icon('left', 'fwd');
// '3.4 · until Sunday · ...': the parts that exist, with a dot between them
export const dotted = parts => parts.filter(Boolean).flatMap((p, i) => i ? [' · ', p] : [p]);
export const num = t => h('span', { class: 'num' }, t);
export function closeSheetOf(el) { const b = el && el.closest('.modal-back'); const x = b && b.querySelector('.modal-head .icon-btn'); if (x) x.click(); else if (b) b.remove(); }
export function delButton(label, text, onYes) {
  const btn = h('button', { class: 'btn danger ghost block', type: 'button', style: { marginTop: '14px' }, onClick: async () => {
    if (await ui.confirmDialog(text, { danger: true, ok: 'מחיקה' })) { onYes(); closeSheetOf(btn); toast('נמחק'); }
  } }, label);
  return btn;
}
export function longPress(el, onLong) {
  let t = null, fired = false, sx = 0, sy = 0;
  const cancel = () => { clearTimeout(t); t = null; };
  el.addEventListener('pointerdown', e => { fired = false; sx = e.clientX; sy = e.clientY; cancel(); t = setTimeout(() => { fired = true; ui.haptic(25); onLong(); }, 520); });
  el.addEventListener('pointerup', cancel); el.addEventListener('pointerleave', cancel); el.addEventListener('pointercancel', cancel);
  el.addEventListener('pointermove', e => { if (Math.abs(e.clientX - sx) + Math.abs(e.clientY - sy) > 12) cancel(); });
  el.addEventListener('contextmenu', e => { e.preventDefault(); if (!fired) { fired = true; cancel(); onLong(); } });
  return () => { const f = fired; fired = false; return f; };
}

export function sparkline(f, list, w = 128, hh = 42) {
  const pts = list.slice(-14);
  const s = svg('svg', { viewBox: `0 0 ${w} ${hh}`, width: w, height: hh, class: 'spark', 'aria-hidden': 'true' });
  const p = 5;
  const vals = pts.map(t => Number(t.value));
  const lo = Math.min(Number(f.min), ...vals) - 1.5, hi = Math.max(Number(f.max), ...vals) + 1.5;
  const y = v => p + (hi - v) / (hi - lo || 1) * (hh - 2 * p);
  const x = i => pts.length <= 1 ? w / 2 : p + i * (w - 2 * p) / (pts.length - 1);
  s.appendChild(svg('rect', { x: 0, y: y(Number(f.max)), width: w, height: Math.max(2, y(Number(f.min)) - y(Number(f.max))), rx: 4, class: 'band' }));
  if (!pts.length) {
    s.appendChild(svg('line', { x1: p, x2: w - p, y1: hh / 2, y2: hh / 2, class: 'none' }));
    return s;
  }
  if (pts.length > 1) s.appendChild(svg('polyline', { points: pts.map((t, i) => `${x(i).toFixed(1)},${y(Number(t.value)).toFixed(1)}`).join(' '), class: 'line' }));
  pts.forEach((t, i) => {
    const out = !inRange(f, t.value), last = i === pts.length - 1;
    if (out || last) s.appendChild(svg('circle', { cx: x(i), cy: y(Number(t.value)), r: last ? 4 : 3, class: (out ? 'oor' : 'okp') + (last ? ' last' : '') }));
  });
  return s;
}

export function docsLink(ctx, sub = 'רישיון העסק, דוח הביקורת, דוחות ההדברה: במקום אחד, לפקח') {
  if (!ctx.module('docs')) return null; // no dead end while the documents folder isn't installed
  return h('button', { class: 'card doc-link no-print', onClick: () => ctx.nav('docs') },
    h('span', { class: 'grow' }, h('b', 'תיק המסמכים'), h('span', { class: 'muted' }, sub)),
    go());
}
