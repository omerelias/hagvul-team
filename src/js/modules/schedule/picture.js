// The week as a picture: for the team's WhatsApp group, and for the kitchen wall ({print: true}, A4 landscape on white).
// Days go down, kinds of shifts across. It only says who works when: no counters, and a missing person is just an empty place.
import * as ui from '../../ui/index.js';
import { buildData, needOf, weekDoc } from './data.js';
import { shortNames } from './parts.js';
import { at, dm, hoursIn } from './time.js';

const NAME = '"Frank Ruhl Libre", Georgia, "Times New Roman", serif', SANS = 'Heebo, "Arial Hebrew", Arial, sans-serif';
const INK = '#24211e', MUTED = '#625b54', LINE = '#dedad5', EDGE = '#c9c4bd', HOURS = '#96580f';
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- colours ----------
const rgb = c => { const m = /^#?([0-9a-f]{6})$/i.exec(c || ''); const n = parseInt(m ? m[1] : '57504a', 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
// a colour as dark as it takes to be read easily on paper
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
  await Promise.race([Promise.all(['700 40px "Frank Ruhl Libre"', '500 30px Heebo', '600 40px Heebo'].map(f => document.fonts.load(f, t).catch(() => {}))).then(() => document.fonts.ready), sleep(1800)]);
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
const brand = z => `700 ${z}px ${NAME}`, bold = z => `600 ${z}px ${SANS}`, plain = z => `500 ${z}px ${SANS}`;

// ---------- the drawing ----------
function content(ctx, ws) {
  const D = buildData(ctx, ws), names = shortNames(D);
  const cells = (st, d) => (D.cell[d + '|' + st.id] || []).map(a => names[a.empId] || '?').sort((a, b) => a.localeCompare(b, 'he'));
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
  const wide = Math.max(...cell.people.map(p => x.measureText(p).width));
  const cols = Math.max(1, Math.min(3, cell.people.length, Math.floor((w + size * 0.45) / (wide + size * 0.45))));
  return { cols, lines: Math.ceil(cell.people.length / cols) };
}

export async function weekPicture(ctx, ws, { print = false, note = (weekDoc(ctx, ws) || {}).note } = {}) {
  await fontsReady();
  const { days, kinds } = content(ctx, ws), n = Math.max(1, kinds.length), K = 2;
  const W = print ? 1444 : 1080, pad = print ? 6 : 36, dayW = print ? 186 : n > 4 ? 132 : 156;
  const colW = (W - pad * 2 - dayW) / n, inset = n > 4 ? 9 : 16, cw = colW - inset * 2;
  const cv = document.createElement('canvas'), x = cv.getContext('2d');
  const range = `${dm(ws)}-${dm(days[6])}`, titleH = print ? 78 : 116, headH = print ? 94 : 108;
  const noteSize = print ? 30 : 32;
  x.font = plain(noteSize);
  const noteLines = note && note.trim() ? wrap(x, note.trim(), W - pad * 2, print ? 2 : 8) : [];
  const noteH = noteLines.length ? noteLines.length * noteSize * 1.35 + (print ? 30 : 60) : 0;
  const foot = print ? 0 : 36;

  // the size of the names: on the phone by the number of columns, on the wall as large as the page allows
  let size = print ? 64 : [46, 46, 46, 44, 36, 31, 28][Math.min(n, 6)], rows, seats;
  const H0 = 996 - titleH - headH - noteH;
  for (;; size -= 2) {
    seats = kinds.map(k => k.days.map(c => sit(x, c, cw, size)));
    rows = days.map((_, i) => Math.max(print ? 72 : 96, ...kinds.map((k, j) => seats[j][i].lines * size * 1.22 + (k.days[i].hours ? size * 0.72 : 0) + (print ? 14 : 30))));
    if (!print || size <= 20 || rows.reduce((a, b) => a + b, 0) <= H0) break;
  }
  const sum = rows.reduce((a, b) => a + b, 0);
  if (print) { // the rest of the page goes to the short rows first, so the days look alike
    let lo = 0, hi = H0; for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (rows.reduce((a, r) => a + Math.max(r, m), 0) > H0) hi = m; else lo = m; }
    if (sum <= H0) rows = rows.map(r => Math.max(r, lo));
  }
  const tableH = headH + rows.reduce((a, b) => a + b, 0), H = Math.ceil(titleH + tableH + noteH + foot);
  cv.width = W * K; cv.height = H * K; x.scale(K, K); x.textBaseline = 'alphabetic';

  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const bakery = (ctx.CONFIG && ctx.CONFIG.BAKERY) || 'מאפיית הגבול';
  write(x, `הסידור ${range}`, W - pad, print ? 50 : 76, { font: bold, size: print ? 48 : 52, color: INK, w: (W - pad * 2) * 0.62 });
  write(x, bakery, pad, print ? 50 : 76, { font: brand, size: print ? 34 : 36, color: MUTED, w: (W - pad * 2) * 0.36, align: 'left' });

  const top = titleH, right = W - pad, bottom = top + tableH;
  x.save();
  x.beginPath(); if (x.roundRect) x.roundRect(pad, top, W - pad * 2, tableH, 16); else x.rect(pad, top, W - pad * 2, tableH); x.clip();
  let y = top + headH;
  kinds.forEach((k, j) => {
    const r = right - dayW - j * colW, mid = r - colW / 2;
    x.fillStyle = tint(k.st.color, 0.1); x.fillRect(r - colW, top, colW, headH);
    x.fillStyle = tint(k.st.color, 1); x.fillRect(r - colW, top, colW, 6);
    write(x, k.st.name, mid, top + (print ? 47 : 53), { font: bold, size: n > 4 ? 28 : 36, color: readable(k.st.color), w: colW - 10, align: 'center', min: 0.6 });
    write(x, `${k.usual.start}-${k.usual.end}`, mid, top + headH - (print ? 12 : 21), { font: plain, size: n > 4 ? 22 : 27, color: MUTED, w: colW - 8, align: 'center', dir: 'ltr' });
  });
  const dz = print ? Math.min(40, Math.max(30, size), Math.min(...rows) * 0.42) : n > 4 ? 30 : 35;
  days.forEach((d, i) => {
    const r = rows[i], c = y + r / 2, dayMid = right - dayW / 2;
    write(x, ui.DAYS[ui.dayOfWeek(d)], dayMid, c - dz * 0.06, { font: bold, size: dz, color: INK, w: dayW - 14, align: 'center' });
    write(x, dm(d), dayMid, c + dz * 0.78, { font: plain, size: dz * 0.74, color: MUTED, align: 'center', dir: 'ltr' });
    kinds.forEach((k, j) => {
      const cell = k.days[i], s = seats[j][i], x1 = right - dayW - j * colW - inset;
      if (cell.closed) { x.fillStyle = EDGE; x.fillRect(x1 - cw / 2 - 11, c - 1, 22, 2); return; }
      const hoursH = cell.hours ? size * 0.72 : 0;
      let ty = c - (s.lines * size * 1.22 + hoursH) / 2;
      if (cell.hours) { write(x, cell.hours, x1 - cw / 2, ty + size * 0.55, { font: bold, size: Math.max(20, size * 0.56), color: HOURS, w: cw, align: 'center', dir: 'ltr' }); ty += hoursH; }
      const slot = cw / s.cols;
      cell.people.forEach((p, m) => {
        const row = Math.floor(m / s.cols), inRow = Math.min(s.cols, cell.people.length - row * s.cols), shift = (s.cols - inRow) * slot / 2;
        write(x, p, x1 - shift - (m % s.cols + 0.5) * slot, ty + row * size * 1.22 + size * 0.95, { font: bold, size, color: INK, w: slot, align: 'center', min: 0.55 });
      });
    });
    x.fillStyle = i ? LINE : EDGE; x.fillRect(pad, y - 0.75, W - pad * 2, 1.5);
    y += r;
  });
  x.fillStyle = LINE;
  for (let j = 0; j < n; j++) x.fillRect(right - dayW - j * colW - 0.75, top, 1.5, tableH);
  x.restore();
  x.strokeStyle = EDGE; x.lineWidth = 2;
  x.beginPath(); if (x.roundRect) x.roundRect(pad, top, W - pad * 2, tableH, 16); else x.rect(pad, top, W - pad * 2, tableH); x.stroke();

  noteLines.forEach((l, i) => write(x, l, W - pad, bottom + (print ? 42 : 58) + i * noteSize * 1.35, { font: plain, size: noteSize, color: INK }));
  const blob = await new Promise((ok, bad) => cv.toBlob(b => (b ? ok(b) : bad(new Error('no picture'))), 'image/png'));
  cv.width = cv.height = 1; // iPhones are slow to give the memory back
  return new File([blob], `הסידור ${range}.png`, { type: 'image/png' });
}
