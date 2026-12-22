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
    Promise.all(['900 60px "Frank Ruhl Libre"', '700 40px "Frank Ruhl Libre"', '400 30px Heebo', '600 30px Heebo', '800 30px Heebo'].map(f => document.fonts.load(f, t).catch(() => {}))),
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
  const Wd = 1240, Ht = 1754, M = 96;
  const SERIF = '"Frank Ruhl Libre", Georgia, serif', SANS = 'Heebo, Arial, sans-serif';
  const FIRST_ROWS = 19, MORE_ROWS = 30;
  const { address, licence } = store.get('settings', 'business') || {};
  const pagesNeeded = entries.length <= FIRST_ROWS ? 1 : 1 + Math.ceil((entries.length - FIRST_ROWS) / MORE_ROWS);
  const out = [];
  let idx = 0;
  for (let pg = 0; pg < pagesNeeded; pg++) {
    const c = canvasEl(Wd, Ht), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, Wd, Ht);
    x.direction = 'rtl'; x.textBaseline = 'alphabetic';
    x.strokeStyle = '#b8913a'; x.lineWidth = 4; x.strokeRect(40, 40, Wd - 80, Ht - 80);
    x.lineWidth = 1.5; x.strokeRect(54, 54, Wd - 108, Ht - 108);
    const center = (s, y, font, color) => { x.font = font; x.fillStyle = color; x.textAlign = 'center'; x.fillText(s, Wd / 2, y); };
    let y;
    if (pg === 0) {
      center(BAKERY, 200, `900 104px ${SERIF}`, '#5a3417');
      // whatever isn't known is left out, and the rest moves up
      let up = 104;
      if (address) { center(address, 366 - up, `600 34px ${SANS}`, '#8a6a4c'); up -= 52; }
      if (licence) { center(`רישיון יצרן מס׳ ${licence}`, 366 - up, `700 34px ${SANS}`, '#5a3417'); up -= 52; }
      x.save(); x.translate(0, -up);
      x.strokeStyle = '#b8913a'; x.lineWidth = 2;
      x.beginPath(); x.moveTo(300, 362); x.lineTo(590, 362); x.moveTo(650, 362); x.lineTo(940, 362); x.stroke();
      x.fillStyle = '#b8913a'; x.beginPath(); x.moveTo(620, 350); x.lineTo(632, 362); x.lineTo(620, 374); x.lineTo(608, 362); x.closePath(); x.fill();
      const heading = info.heading || 'תיק מסמכים לביקורת'; // a long one gets smaller letters
      let px = 66; do { x.font = `800 ${px}px ${SANS}`; } while (x.measureText(heading).width > Wd - 200 && (px -= 2) > 30);
      center(fitText(x, heading, Wd - 200), 462, x.font, '#3b2210');
      center(`הופק ב־${fullDate(todayISO())}${info.by ? ' · על ידי ' + info.by : ''}`, 524, `500 32px ${SANS}`, '#8a6a4c');
      center(`${plural(entries.length, 'מסמך אחד', 'מסמכים')} · ${plural(info.pages, 'עמוד אחד', 'עמודים')}`, 572, `600 32px ${SANS}`, '#8a6a4c');
      x.restore();
      y = 670 - up;
      x.font = `700 44px ${SERIF}`; x.fillStyle = '#5a3417'; x.textAlign = 'right'; x.fillText('תוכן העניינים', Wd - M, y);
      y += 30;
    } else {
      x.font = `700 40px ${SERIF}`; x.fillStyle = '#5a3417'; x.textAlign = 'right';
      x.fillText(`${BAKERY} · תוכן העניינים (המשך)`, Wd - M, 150);
      y = 190;
    }
    // table
    const cols = { n: Wd - M, title: Wd - M - 70, cat: 600, date: 340, page: M + 50 };
    x.fillStyle = '#f6ecd8'; x.fillRect(M, y, Wd - 2 * M, 50);
    x.font = `800 24px ${SANS}`; x.fillStyle = '#5a3417'; x.textAlign = 'right';
    x.fillText('#', cols.n, y + 34); x.fillText('מסמך', cols.title, y + 34); x.fillText('תיקייה', cols.cat, y + 34); x.fillText('תאריך', cols.date, y + 34);
    x.textAlign = 'center'; x.fillText('עמוד', cols.page, y + 34);
    y += 50;
    const rows = pg === 0 ? FIRST_ROWS : MORE_ROWS;
    for (let r = 0; r < rows && idx < entries.length; r++, idx++) {
      const e = entries[idx];
      if (r % 2) { x.fillStyle = '#fbf6ec'; x.fillRect(M, y, Wd - 2 * M, 46); }
      x.textAlign = 'right';
      x.font = `600 24px ${SANS}`; x.fillStyle = '#8a6a4c'; x.fillText(String(idx + 1), cols.n, y + 32);
      x.font = `700 25px ${SANS}`; x.fillStyle = '#3b2210'; x.fillText(fitText(x, e.title, cols.title - cols.cat - 40), cols.title, y + 32);
      x.font = `500 23px ${SANS}`; x.fillStyle = '#5a3417'; x.fillText(fitText(x, e.cat, cols.cat - cols.date - 30), cols.cat, y + 32);
      x.fillText(e.date, cols.date, y + 32);
      x.textAlign = 'center'; x.font = `700 23px ${SANS}`; x.fillStyle = e.page ? '#3b2210' : '#a83a2c';
      x.fillText(e.page ? String(e.page) : 'קובץ מצורף', cols.page, y + 32);
      x.strokeStyle = 'rgba(90,52,23,.12)'; x.lineWidth = 1; x.beginPath(); x.moveTo(M, y + 46); x.lineTo(Wd - M, y + 46); x.stroke();
      y += 46;
    }
    x.font = `500 22px ${SANS}`; x.fillStyle = '#8a6a4c'; x.textAlign = 'center';
    x.fillText([`הופק באפליקציית הצוות של ${BAKERY}`, address, `עמוד ${pg + 1} מתוך ${pagesNeeded}`].filter(Boolean).join(' · '), Wd / 2, Ht - 82);
    out.push(await canvasJpeg(c, 0.88));
  }
  return out;
}
export async function footerImg(text) {
  const c = canvasEl(1650, 40), x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  x.direction = 'rtl'; x.textAlign = 'center'; x.font = '500 22px Heebo, Arial, sans-serif'; x.fillStyle = '#7a6550';
  x.fillText(fitText(x, text, 1600), c.width / 2, 28);
  return canvasJpeg(c, 0.8);
}
