// Hebrew words and amounts: units, "5 תבניות", understanding "10 קמח ו-2 שמרים", and matching names.
// No data and no screens here.
import { fmtQty } from '../../ui/index.js';

export const UNITS = ['יח׳', 'ק״ג', 'שק', 'ארגז', 'קרטון', 'חבילה', 'ליטר', 'תבנית'];
export const r2 = n => Math.round(Number(n) * 100) / 100;
export const firstName = s => String(s || '').trim().split(/\s+/)[0] || '';
export const clean = d => { const o = { ...d }; delete o._at; delete o._by; return o; };
// "5 תבניות", "1 ארגז", "20 ק״ג": the unit as you would say it after the number
const PLURAL = { 'שק': 'שקים', 'ארגז': 'ארגזים', 'קרטון': 'קרטונים', 'חבילה': 'חבילות', 'תבנית': 'תבניות', 'יחידה': 'יחידות', 'קופסה': 'קופסאות', 'דלי': 'דליים', 'פח': 'פחים' };
export const unitFor = (q, unit) => (unit && Number(q) > 1 && PLURAL[unit]) || unit || '';
export const unitsWord = unit => (unit === 'יח׳' || !unit ? 'יחידות' : PLURAL[unit] || unit);
export const qtyTxt = (q, unit) => `${fmtQty(q)}${unit ? ' ' + unitFor(q, unit) : ''}`;

// ---------- matching ----------
const FINALS = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' };
export function norm(s) {
  return String(s || '').toLowerCase()
    .replace(/[\u0591-\u05C7]/g, '')
    .replace(/[״׳"'`]/g, '')
    .replace(/[ךםןףץ]/g, c => FINALS[c])
    .replace(/[-–—_/.()+]/g, ' ')
    .replace(/\s+/g, ' ').trim();
}
export function variants(w) {
  const v = [w];
  if (w.length >= 4 && w[0] === 'ה') v.push(w.slice(1));
  for (const x of [...v]) if (x.length >= 5 && /(ימ|ות)$/.test(x)) v.push(x.slice(0, -2));
  for (const x of [...v]) if (x.length >= 4 && /[הת]$/.test(x)) v.push(x.slice(0, -1));
  return v;
}
const NUMW = Object.fromEntries(Object.entries({
  'אחד': 1, 'אחת': 1, 'שניים': 2, 'שנים': 2, 'שתיים': 2, 'שתים': 2, 'שני': 2, 'שתי': 2, 'שלוש': 3, 'שלושה': 3,
  'ארבע': 4, 'ארבעה': 4, 'חמש': 5, 'חמישה': 5, 'שש': 6, 'שישה': 6, 'שבע': 7, 'שבעה': 7, 'שמונה': 8,
  'תשע': 9, 'תשעה': 9, 'עשר': 10, 'עשרה': 10, 'חצי': 0.5, 'תריסר': 12, 'עשרים': 20, 'שלושים': 30,
  'ארבעים': 40, 'חמישים': 50, 'מאה': 100,
}).map(([k, v]) => [norm(k), v]));
const UNIT_WORDS = {};
Object.entries({
  'יח׳': ['יח׳', 'יחידה', 'יחידות'], 'ק״ג': ['ק״ג', 'קילו', 'קילוגרם', 'קילוגרמים', 'קילואים'],
  'שק': ['שק', 'שקים', 'שקי'], 'ארגז': ['ארגז', 'ארגזים'], 'קרטון': ['קרטון', 'קרטונים'],
  'חבילה': ['חבילה', 'חבילות'], 'ליטר': ['ליטר', 'ליטרים'], 'תבנית': ['תבנית', 'תבניות'],
}).forEach(([u, ws]) => ws.forEach(w => { UNIT_WORDS[norm(w)] = u; }));
const isNumTok = n => /^\d/.test(n) || NUMW[n] != null;

// "10 קמח" | "קמח 10" | "2 ארגזים של עגבניות" | "שמרים" -> {qty|null, unit|null, name}
export function parseOne(str) {
  const toks = String(str).replace(/(\d)([^\d\s.,])/g, '$1 $2').replace(/([^\d\s.,x×*])(\d)/g, '$1 $2').trim().split(/\s+/).filter(Boolean);
  let qty = null, unit = null;
  const name = [];
  for (const t of toks) {
    const n = norm(t);
    const m = String(t).trim().match(/^[x×*]?(\d+(?:[.,]\d+)?|[.,]\d+)[x×*]?$/);
    if (m && qty == null) { qty = parseFloat(m[1].replace(',', '.').replace(/^\./, '0.')); continue; }
    if (qty == null && NUMW[n] != null && toks.length > 1) { qty = NUMW[n]; continue; }
    if (!unit && UNIT_WORDS[n]) { unit = UNIT_WORDS[n]; continue; }
    if (n === 'של' || n === 'עוד') continue;
    name.push(t);
  }
  return { qty, unit, name: name.join(' ').trim() };
}
// "10 קמח, 2 שמרים וגם ארגז עגבניות ובצל" -> ["10 קמח", "2 שמרים", "ארגז עגבניות", "בצל"]
export function splitItems(text, bank = []) {
  const isWord = w => w.length >= 2 && (!!UNIT_WORDS[w] || variants(w).some(v => bank.some(b => b.startsWith(v))));
  const parts = String(text || '').replace(/(\d),(\d)/g, '$1.$2').split(/[,،;\n]+|\s+(?:וגם|ועוד)\s+|\s\+\s/).map(s => s.trim()).filter(Boolean);
  const out = [];
  for (const part of parts) {
    const toks = part.replace(/(^|\s)ו-(?=\S)/g, '$1ו').split(/\s+/);
    let cur = [], hasName = false;
    for (const t of toks) {
      const n = norm(t);
      if (cur.length && n.length >= 2 && n[0] === 'ו') {
        const rest = n.slice(1);
        const restNum = isNumTok(rest);
        if ((restNum && hasName) || (hasName && isWord(rest) && !isWord(n))) {
          out.push(cur.join(' '));
          cur = [t.slice(1)];
          hasName = !restNum && !UNIT_WORDS[rest];
          continue;
        }
      }
      cur.push(t);
      if (!isNumTok(n) && !UNIT_WORDS[n]) hasName = true;
    }
    if (cur.length) out.push(cur.join(' '));
  }
  return out;
}

const EMOJI_GUESS = [[/קמח/, '🌾'], [/שמר/, '🧫'], [/מלח/, '🧂'], [/סוכר/, '🍚'], [/שמנ |שמנ$|שמן/, '🫗'], [/מרגרינ|חמא/, '🧈'],
  [/שומשומ/, '⚪'], [/זעתר/, '🌿'], [/נוטל|שוקו/, '🍫'], [/גבינ|בולגרי|צהוב|מוצרל|פרמז/, '🧀'], [/ביצ/, '🥚'], [/טונה|דג/, '🐟'],
  [/זית|קלמט/, '🫒'], [/תירס/, '🌽'], [/פטרי/, '🍄'], [/תפוח|תפוא/, '🥔'], [/בצל/, '🧅'], [/חציל/, '🍆'], [/תרד|חסה|פטרוזיל|כוסבר/, '🥬'],
  [/עגבני|רוטב|קטשופ/, '🍅'], [/אריסה|סחוג|חריפ|פלפל/, '🌶️'], [/מימ|מים/, '💧'], [/סודה/, '🫧'], [/קולה|ספרייט|פאנטה|שתיי|מיצ/, '🥤'],
  [/קפה/, '☕'], [/חלב|שמנת/, '🥛'], [/כוס|מכס/, '🥤'], [/שקית|שקיות/, '🛍️'], [/קופס|אריז/, '📦'], [/מפית|נייר|טואלט|מגבת/, '🧻'],
  [/כפפ/, '🧤'], [/סבונ|ניקוי|אקונומ|ספוג|נוזל/, '🧽'], [/זבל/, '🗑️'], [/מדבק/, '🏷️'], [/לימונ/, '🍋'], [/שומ /, '🧄']];
export function guessEmoji(name) {
  const n = norm(name);
  for (const [re, e] of EMOJI_GUESS) if (re.test(n)) return e;
  return '';
}
