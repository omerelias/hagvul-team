// The week as a picture: for the team's WhatsApp group, and for the kitchen wall ({print: true}, A4 landscape on white).
// Days go down, kinds of shifts across. It only says who works when: no counters, and a missing person is just an empty place.
import * as ui from '../../ui/index.js';
import { buildData, needOf, weekDoc } from './data.js';
import { at, dm, firstName, hoursIn, shiftEmoji } from './time.js';

const SERIF = '"Frank Ruhl Libre", Georgia, "Times New Roman", serif', SANS = 'Heebo, "Arial Hebrew", Arial, sans-serif';
const INK = '#3b2210', BROWN = '#5a3417', MUTED = '#7d5f43', GOLD = '#b8913a', LINE = 'rgba(90,52,23,.18)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- names and colours ----------
// First names; two people with the same one get the initial of the family name ("אבי כ׳"), and if that is the same too, all of it.
export function shortNames(ctx) {
  const all = ctx.employees(), count = {}, out = {};
  const init = e => { const w = String(e.name || '').trim().split(/\s+/); return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}׳` : w[0] || '?'; };
  for (const e of all) for (const k of new Set([firstName(e.name), init(e)])) count[k] = (count[k] || 0) + 1;
  for (const e of all) out[e.id] = count[firstName(e.name)] === 1 ? firstName(e.name) : count[init(e)] === 1 ? init(e) : e.name || '?';
  return out;
}
const rgb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = parseInt(m ? m[1] : '5a3417', 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// the person's own colour, as dark as it takes to be read easily on paper
export function readable(color) {
  let c = rgb(color);
  while (1.05 / (lum(c) + 0.05) < 6.5) c = c.map(v => Math.floor(v * 0.94));
  return `rgb(${c.join(',')})`;
}
const tint = (color, a) => `rgba(${rgb(color).join(',')},${a})`;

// ---------- text ----------
async function fontsReady() {
  if (!document.fonts || !document.fonts.load) return;
  const t = 'אבגדהוזחטיכלמנסעפצקרשתךםןףץ׳״ 0123456789:-.·';
  // no reception: whatever the phone has will do
  await Promise.race([Promise.all(['900 50px "Frank Ruhl Libre"', '600 30px Heebo', '800 40px Heebo'].map(f => document.fonts.load(f, t).catch(() => {}))).then(() => document.fonts.ready), sleep(1800)]);
}
function clip(x, s, w) {
  if (x.measureText(s).width <= w) return s;
  while (s.length > 1 && x.measureText(s + '…').width > w) s = s.slice(0, -1).trim();
  return s + '…';
}
function write(x, s, px, y, { font, size, color, w, align = 'right', dir = 'rtl', min = 0.62 }) {
  let z = size;
  const set = () => { x.font = font(z); };
  set();
  while (w && z > size * min && x.measureText(s).width > w) { z -= 1; set(); } // a long one gets smaller letters, then a cut
  x.direction = dir; x.textAlign = align; x.fillStyle = color;
  x.fillText(w ? clip(x, s, w) : s, px, y);
}
function wrap(x, text, w, max) {
  const out = [];
  for (const par of String(text).split('\n')) {
    let line = '';
    for (const word of par.trim().split(/\s+/)) {
      const next = line ? line + ' ' + word : word;
      if (line && x.measureText(next).width > w) { out.push(line); line = word; } else line = next;
    }
    if (line) out.push(line);
  }
  if (out.length > max) { out.length = max; out[max - 1] += '…'; }
  return out.map(l => clip(x, l, w));
}
const black = z => `900 ${z}px ${SERIF}`, bold = z => `800 ${z}px ${SANS}`, semi = z => `600 ${z}px ${SANS}`;

// ---------- the drawing ----------
function content(ctx, ws) {
  const D = buildData(ctx, ws), names = shortNames(ctx);
  const cells = (st, d) => (D.cell[d + '|' + st.id] || []).map(a => ({ name: names[a.empId] || '?', color: readable((D.eById[a.empId] || {}).color || ui.colorFor((D.eById[a.empId] || {}).name)) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'he'));
  const kinds = D.types.map(st => {
    const open = D.days.filter(d => needOf(st, d) || cells(st, d).length), usual = (hoursIn(st, open)[0] || { st }).st;
    return { st, open, usual, days: D.days.map(d => { const t = at(st, d), people = cells(st, d); return { people, closed: !open.includes(d), hours: people.length && (t.start !== usual.start || t.end !== usual.end) ? `${t.start}-${t.end}` : '' }; }) };
  }).filter(k => k.open.length);
  return { days: D.days, kinds };
}
// how the names of one cell sit: as many next to each other as fit, in equal columns
function sit(x, cell, w, size) {
  if (!cell.people.length) return { cols: 1, lines: 0 };
  x.font = bold(size);
  const wide = Math.max(...cell.people.map(p => x.measureText(p.name).width));
  const cols = Math.max(1, Math.min(3, cell.people.length, Math.floor((w + size * 0.45) / (wide + size * 0.45))));
  return { cols, lines: Math.ceil(cell.people.length / cols) };
}

export async function weekPicture(ctx, ws, { print = false, note = (weekDoc(ctx, ws) || {}).note } = {}) {
  await fontsReady();
  const { days, kinds } = content(ctx, ws), n = Math.max(1, kinds.length), K = 2;
  const W = print ? 1444 : 1080, pad = print ? 6 : 36, dayW = print ? 186 : n > 4 ? 132 : 156;
  const colW = (W - pad * 2 - dayW) / n, inset = n > 4 ? 9 : 16, cw = colW - inset * 2;
  const cv = document.createElement('canvas'), x = cv.getContext('2d');
  const range = `${dm(ws)}-${dm(days[6])}`, titleH = print ? 84 : 118, tall = !print && n > 4, headH = print ? 96 : tall ? 140 : 108;
  const noteSize = print ? 30 : 32;
  x.font = semi(noteSize);
  const noteLines = note && note.trim() ? wrap(x, note.trim(), W - pad * 2 - 100, print ? 2 : 8) : [];
  const noteH = noteLines.length ? noteLines.length * noteSize * 1.35 + (print ? 30 : 60) : 0;
  const foot = print ? 0 : 36;

  // the size of the names: on the phone by the number of columns, on the wall as large as the page allows
  let size = print ? 64 : [46, 46, 46, 44, 36, 31, 28][Math.min(n, 6)], rows, seats;
  const H0 = 996 - titleH - headH - noteH;
  for (;; size -= 2) {
    seats = kinds.map(k => k.days.map(c => sit(x, c, cw, size)));
    rows = days.map((_, i) => Math.max(print ? 0 : 96, ...kinds.map((k, j) => seats[j][i].lines * size * 1.22 + (k.days[i].hours ? size * 0.72 : 0) + (print ? 14 : 30))));
    if (!print || size <= 20 || rows.reduce((a, b) => a + b, 0) <= H0) break;
  }
  const sum = rows.reduce((a, b) => a + b, 0);
  if (print) { // the rest of the page goes to the short rows first, so the days look alike
    let lo = 0, hi = H0; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (rows.reduce((a, r) => a + Math.max(r, m), 0) > H0) hi = m; else lo = m; }
    if (sum <= H0) rows = rows.map(r => Math.max(r, lo));
  }
  const tableH = headH + rows.reduce((a, b) => a + b, 0), H = Math.ceil(titleH + tableH + noteH + foot);
  cv.width = W * K; cv.height = H * K; x.scale(K, K); x.textBaseline = 'alphabetic';

  x.fillStyle = print ? '#fff' : '#fbf5e9'; x.fillRect(0, 0, W, H);
  const bakery = (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
  write(x, `${bakery} · הסידור ${range}`, W / 2, print ? 54 : 76, { font: black, size: print ? 54 : 56, color: BROWN, w: W - pad * 2, align: 'center' });

  const top = titleH, right = W - pad, bottom = top + tableH;
  x.save();
  x.beginPath(); if (x.roundRect) x.roundRect(pad, top, W - pad * 2, tableH, 22); else x.rect(pad, top, W - pad * 2, tableH); x.clip();
  if (!print) { x.fillStyle = '#fffcf5'; x.fillRect(pad, top, W - pad * 2, tableH); }
  let y = top + headH;
  rows.forEach((r, i) => { if (i % 2) { x.fillStyle = print ? '#f7f2e8' : '#f8efdd'; x.fillRect(pad, y, W - pad * 2, r); } y += r; });
  kinds.forEach((k, j) => {
    const r = right - dayW - j * colW, mid = r - colW / 2;
    x.fillStyle = tint(k.st.color, 0.17); x.fillRect(r - colW, top, colW, headH);
    x.fillStyle = tint(k.st.color, 1); x.fillRect(r - colW, top, colW, 7);
    if (tall) write(x, shiftEmoji(k.usual), mid, top + 48, { font: bold, size: 32, color: INK, align: 'center' }); // narrow columns: the name gets a line of its own
    write(x, tall ? k.st.name : `${shiftEmoji(k.usual)} ${k.st.name}`, mid, top + (tall ? 88 : print ? 49 : 53), { font: bold, size: n > 4 ? 28 : 36, color: INK, w: colW - 10, align: 'center', min: 0.6 });
    write(x, `${k.usual.start}-${k.usual.end}`, mid, top + headH - (print ? 12 : 21), { font: semi, size: n > 4 ? 22 : 27, color: MUTED, w: colW - 8, align: 'center', dir: 'ltr' });
  });
  x.fillStyle = tint(GOLD, 0.2); x.fillRect(right - dayW, top, dayW, headH);
  y = top + headH;
  const dz = print ? Math.min(40, Math.min(...rows) * 0.42) : n > 4 ? 30 : 35;
  days.forEach((d, i) => {
    const r = rows[i], c = y + r / 2, dayMid = right - dayW / 2;
    write(x, ui.DAYS[ui.dayOfWeek(d)], dayMid, c - dz * 0.06, { font: bold, size: dz, color: BROWN, w: dayW - 14, align: 'center' });
    write(x, dm(d), dayMid, c + dz * 0.78, { font: semi, size: dz * 0.74, color: MUTED, align: 'center', dir: 'ltr' });
    kinds.forEach((k, j) => {
      const cell = k.days[i], s = seats[j][i], x1 = right - dayW - j * colW - inset;
      if (cell.closed) { x.fillStyle = 'rgba(90,52,23,.28)'; x.fillRect(x1 - cw / 2 - 11, c - 1.5, 22, 3); return; }
      const hoursH = cell.hours ? size * 0.72 : 0;
      let ty = c - (s.lines * size * 1.22 + hoursH) / 2;
      if (cell.hours) { write(x, cell.hours, x1 - cw / 2, ty + size * 0.55, { font: bold, size: Math.max(20, size * 0.56), color: '#8a5a12', w: cw, align: 'center', dir: 'ltr' }); ty += hoursH; }
      const slot = cw / s.cols;
      cell.people.forEach((p, m) => {
        const row = Math.floor(m / s.cols), inRow = Math.min(s.cols, cell.people.length - row * s.cols), shift = (s.cols - inRow) * slot / 2;
        write(x, p.name, x1 - shift - (m % s.cols + 0.5) * slot, ty + row * size * 1.22 + size * 0.95, { font: bold, size, color: p.color, w: slot, align: 'center', min: 0.55 });
      });
    });
    if (i) { x.fillStyle = LINE; x.fillRect(pad, y - 0.75, W - pad * 2, 1.5); }
    y += r;
  });
  x.fillStyle = LINE;
  for (let j = 0; j < n; j++) x.fillRect(right - dayW - j * colW - 0.75, top, 1.5, tableH);
  x.restore();
  x.strokeStyle = print ? 'rgba(90,52,23,.45)' : tint(GOLD, 0.6); x.lineWidth = 2;
  x.beginPath(); if (x.roundRect) x.roundRect(pad, top, W - pad * 2, tableH, 22); else x.rect(pad, top, W - pad * 2, tableH); x.stroke();

  noteLines.forEach((l, i) => write(x, l, W / 2, bottom + (print ? 42 : 64) + i * noteSize * 1.35, { font: semi, size: noteSize, color: INK, align: 'center' }));
  if (noteLines.length && !print) { // a small gold diamond, as between the parts of the app
    x.save(); x.translate(W / 2, bottom + 22); x.rotate(Math.PI / 4); x.fillStyle = GOLD; x.fillRect(-6, -6, 12, 12); x.restore();
  }
  const blob = await new Promise((ok, bad) => cv.toBlob(b => (b ? ok(b) : bad(new Error('no picture'))), 'image/png'));
  cv.width = cv.height = 1; // iPhones are slow to give the memory back
  return new File([blob], `הסידור ${range}.png`, { type: 'image/png' });
}
