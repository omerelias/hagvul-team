// The whole week for the team's WhatsApp group: as a picture through the phone's share sheet, or as text.
import * as ui from '../../ui/index.js';
import { buildData, weekDoc } from './data.js';
import { markOf, weekShifts } from './knows.js';
import { appLink } from './parts.js';
import { shortNames, weekPicture } from './picture.js';
import { dm, hoursText, shiftEmoji, weekLabel } from './time.js';

export function groupText(ctx, ws, note) {
  const D = buildData(ctx, ws), names = shortNames(ctx), wl = weekLabel(ws);
  const bakery = (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
  const L = [`🥖 *${bakery} · סידור עבודה*`, `🗓️ ${wl ? wl + ' · ' : ''}${dm(ws)}-${dm(D.days[6])}`, ''];
  if (note) L.push(`📝 ${note}`, '');
  const who = (st, d) => (D.cell[d + '|' + st.id] || []).map(a => names[a.empId] || '?');
  // hours once at the top, so every day line is just "shift: names" (reads cleanly right to left)
  const used = D.types.map(st => [st, D.days.filter(d => who(st, d).length)]).filter(([, days]) => days.length);
  L.push('⏰ *השעות*', ...used.map(([st, days]) => `${shiftEmoji(st)} ${st.name} ${hoursText(st, days)}`), '');
  for (const d of D.days) {
    const lines = used.filter(([, days]) => days.includes(d)).map(([st]) => `${shiftEmoji(st)} ${st.name}: ${who(st, d).join(', ')}`);
    if (lines.length) L.push(`*יום ${ui.DAYS[ui.dayOfWeek(d)]} ${dm(d)}*`, ...lines, '');
  }
  L.push('🔁 צריכים החלפה? מבקשים באפליקציה:', appLink('schedule/week/' + ws));
  return L.join('\n');
}

// what everybody would learn from the schedule as it is now: if this changed while it was being sent, they learned something else
export const snapshot = (ctx, ws) => { const all = weekShifts(ctx, ws); return Object.keys(all).sort().map(id => id + ':' + markOf(all[id])).join('|'); };

export const canShare = files => { try { return !!(navigator.share && navigator.canShare && navigator.canShare({ files })); } catch { return false; } };
export const sharesFiles = () => canShare([new File(['x'], 'x.png', { type: 'image/png' })]);
export function saveFile(file) {
  const url = URL.createObjectURL(file), a = ui.h('a', { href: url, download: file.name });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// Keeps the picture ready before anyone taps (iPhones open the share sheet only straight from a tap), and draws it again
// when something changed. {el, now(), ready(), stale(), close()}: now() = the file if it is up to date, or null.
export function livePicture(ctx, ws, { print = false, note = () => (weekDoc(ctx, ws) || {}).note, onChange = () => {} } = {}) {
  const img = ui.h('img', { alt: 'תמונה של הסידור', hidden: true });
  const el = ui.h('div', { class: 'pub-pic' + (print ? ' wide' : '') }, img, ui.h('span', { class: 'pub-pic-wait' }, 'מכינים את התמונה…'));
  let file = null, url = '', seq = 0, timer = null, waiting = [], failed = false;
  const draw = async () => {
    const mine = ++seq, snap = snapshot(ctx, ws);
    let f = null;
    try { f = await weekPicture(ctx, ws, { print, note: note() }); } catch (e) { console.warn(e); }
    if (mine !== seq) return; // something changed meanwhile: a newer one is on its way
    failed = !f;
    if (f) {
      f.snap = snap; file = f;
      const old = url; url = URL.createObjectURL(f); img.src = url; img.hidden = false; el.classList.add('on');
      if (old) setTimeout(() => URL.revokeObjectURL(old), 1000);
    } else el.lastChild.textContent = 'התמונה לא הצליחה הפעם. אפשר לשלוח כטקסט.';
    waiting.splice(0).forEach(r => r(f)); onChange();
  };
  const stale = (ms = 350) => { file = null; failed = false; seq++; clearTimeout(timer); timer = setTimeout(draw, ms); };
  const off = ctx.store.on(['assign', 'employees', 'shiftTypes', 'weeks'], () => stale());
  stale(260); // after the sheet has slid in, so it doesn't stutter
  return {
    el, img, stale, now: () => file, failed: () => failed,
    ready: () => (file || failed ? Promise.resolve(file) : new Promise(r => waiting.push(r))),
    close() { off(); clearTimeout(timer); seq++; waiting.splice(0).forEach(r => r(null)); if (url) setTimeout(() => URL.revokeObjectURL(url), 60000); },
  };
}
