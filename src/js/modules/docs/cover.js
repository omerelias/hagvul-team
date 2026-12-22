// The first pages of the inspector pack - cover and table of contents - and the line under every page.
// Drawn on a canvas, because Hebrew text inside a PDF would need fonts of its own.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { BAKERY, fullDate, plural } from './folders.js';
import { canvasEl, toBlob } from './images.js';
const { todayISO } = ui;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function loadFonts() {
  if (!document.fonts || !document.fonts.load) return;
  const t = 'אבגדהוזחטיכלמנסעפצקרשת 0123';
  await Promise.race([
    Promise.all(['700 60px "Frank Ruhl Libre"', '400 30px Heebo', '500 30px Heebo', '600 30px Heebo'].map(f => document.fonts.load(f, t).catch(() => {}))),
    sleep(1800),
  ]);
}
function fitText(x, s, maxW) {
  s = String(s || '');
  if (x.measureText(s).width <= maxW) return s;
  while (s.length > 1 && x.measureText(s + '…').width > maxW) s = s.slice(0, -1);
  return s + '…';
}
async function canvasJpeg(c, q = 0.86) {
  const b = await toBlob(c, 'image/jpeg', q);
  const jpeg = new Uint8Array(await b.arrayBuffer());
  return { jpeg, iw: c.width, ih: c.height, comps: 3 };
}
// cover + table of contents (Hebrew drawn on a canvas, since a PDF needs embedded fonts for text)
export async function coverPages(entries, info) {
  await loadFonts();
  const Wd = 1240, Ht = 1754, M = 110, R = Wd - M;
  const NAME = '"Frank Ruhl Libre", Georgia, serif', SANS = 'Heebo, Arial, sans-serif';
  const INK = '#111', SOFT = '#555', HAIR = '#cfcfcf';
  const FIRST_ROWS = 19, MORE_ROWS = 30;
  const { address, licence } = store.get('settings', 'business') || {};
  const pagesNeeded = entries.length <= FIRST_ROWS ? 1 : 1 + Math.ceil((entries.length - FIRST_ROWS) / MORE_ROWS);
  const out = [];
  let idx = 0;
  for (let pg = 0; pg < pagesNeeded; pg++) {
    const c = canvasEl(Wd, Ht), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, Wd, Ht);
    x.direction = 'rtl'; x.textBaseline = 'alphabetic';
    const text = (s, at, y, font, color = INK, align = 'right') => { x.font = font; x.fillStyle = color; x.textAlign = align; x.fillText(s, at, y); };
    const line = (y, color = HAIR) => { x.fillStyle = color; x.fillRect(M, y, Wd - 2 * M, 1.5); };
    let y;
    if (pg === 0) {
      text(BAKERY, R, 172, `700 60px ${NAME}`);
      y = 172;
      // whatever isn't known is left out, and the rest moves up
      const facts = [address, licence && `רישיון יצרן מס׳ ${licence}`].filter(Boolean).join(' · ');
      if (facts) { y += 48; x.font = `400 27px ${SANS}`; text(fitText(x, facts, Wd - 2 * M), R, y, x.font, SOFT); }
      line(y += 40, INK);
      const heading = info.heading || 'תיק מסמכים לביקורת'; // a long one gets smaller letters
      let px = 54; do { x.font = `600 ${px}px ${SANS}`; } while (x.measureText(heading).width > Wd - 2 * M && (px -= 2) > 30);
      text(fitText(x, heading, Wd - 2 * M), R, y += 104, x.font);
      text(`הופק ב־${fullDate(todayISO())}${info.by ? ' · על ידי ' + info.by : ''}`, R, y += 54, `400 27px ${SANS}`, SOFT);
      text(`${plural(entries.length, 'מסמך אחד', 'מסמכים')} · ${plural(info.pages, 'עמוד אחד', 'עמודים')}`, R, y += 42, `400 27px ${SANS}`, SOFT);
      text('תוכן העניינים', R, y += 100, `600 32px ${SANS}`);
      y += 18;
    } else {
      text(`${BAKERY} · תוכן העניינים (המשך)`, R, 140, `600 32px ${SANS}`);
      y = 158;
    }
    // table
    const cols = { n: R, title: R - 56, cat: 530, date: 325, page: M + 50 };
    const small = `500 22px ${SANS}`;
    text('#', cols.n, y + 34, small, SOFT); text('מסמך', cols.title, y + 34, small, SOFT); text('תיקייה', cols.cat, y + 34, small, SOFT); text('תאריך', cols.date, y + 34, small, SOFT);
    text('עמוד', cols.page, y + 34, small, SOFT, 'center');
    line(y += 50, INK);
    const rows = pg === 0 ? FIRST_ROWS : MORE_ROWS, body = `400 24px ${SANS}`, strong = `500 25px ${SANS}`;
    for (let r = 0; r < rows && idx < entries.length; r++, idx++) {
      const e = entries[idx];
      text(String(idx + 1), cols.n, y + 32, body, SOFT);
      x.font = strong; text(fitText(x, e.title, cols.title - cols.cat - 40), cols.title, y + 32, strong);
      x.font = body; text(fitText(x, e.cat, cols.cat - cols.date - 30), cols.cat, y + 32, body, SOFT);
      text(e.date, cols.date, y + 32, body, SOFT);
      text(e.page ? String(e.page) : 'קובץ מצורף', cols.page, y + 32, e.page ? strong : small, INK, 'center');
      line(y += 46);
    }
    line(Ht - 124);
    text([`הופק באפליקציית הצוות של ${BAKERY}`, address, `עמוד ${pg + 1} מתוך ${pagesNeeded}`].filter(Boolean).join(' · '), Wd / 2, Ht - 82, `400 21px ${SANS}`, SOFT, 'center');
    out.push(await canvasJpeg(c, 0.88));
  }
  return out;
}
export async function footerImg(text) {
  const c = canvasEl(1650, 40), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.direction = 'rtl'; x.textAlign = 'center'; x.font = '400 22px Heebo, Arial, sans-serif'; x.fillStyle = '#555';
  x.fillText(fitText(x, text, 1600), c.width / 2, 28);
  return canvasJpeg(c, 0.8);
}
