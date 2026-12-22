// What the folder knows about its documents: the categories, names to suggest, dates and expiry, what an
// inspector asks for first, and who may change a document. No screens here.
import store from '../../core/store.js';
import * as ui from '../../ui/index.js';
const { todayISO, fmtDate, daysBetween } = ui;

export const COL = 'files';
export const BAKERY = 'מאפיית הגבול';

export const CATS = [
  { id: 'health', emoji: '🏛️', name: 'משרד הבריאות - ביקורות ותגובות', short: 'משרד הבריאות', keys: ['בריאות', 'ביקורת', 'health'] },
  { id: 'pest', emoji: '🐜', name: 'הדברה', short: 'הדברה', keys: ['הדבר', 'pest'] },
  { id: 'license', emoji: '📜', name: 'רישיון עסק ורישוי יצרן', short: 'רישוי', keys: ['רישיון', 'רישוי', 'יצרן', 'license', 'licence'] },
  { id: 'kosher', emoji: '✡️', name: 'כשרות', short: 'כשרות', keys: ['כשר', 'kosher'] },
  { id: 'haccp', emoji: '📋', name: 'HACCP ונהלים', short: 'HACCP ונהלים', keys: ['haccp', 'נוהל', 'נהלים'] },
  { id: 'lab', emoji: '🧪', name: 'בדיקות מעבדה ומים', short: 'מעבדה ומים', keys: ['מעבדה', 'מים', 'lab', 'water'] },
  { id: 'suppliers', emoji: '🚚', name: 'ספקים - תעודות ואישורים', short: 'ספקים', keys: ['ספק', 'supplier'] },
  { id: 'staff', emoji: '👩‍🍳', name: 'עובדים - הדרכות ותעודות', short: 'עובדים', keys: ['עובד', 'הדרכ', 'staff', 'training'] },
  { id: 'invoices', emoji: '🧾', name: 'חשבוניות', short: 'חשבוניות', keys: ['חשבונ', 'invoice'] },
  { id: 'other', emoji: '📁', name: 'אחר', short: 'אחר', keys: ['other'] },
];
export const CAT_BY_ID = Object.fromEntries(CATS.map(c => [c.id, c]));
// accepts an id ('pest'), the full name, the short name or a word in it ('הדברה')
export function catOf(x) {
  if (!x) return CAT_BY_ID.other;
  if (typeof x === 'object') x = x.id || x.name || '';
  const s = String(x).trim();
  if (CAT_BY_ID[s]) return CAT_BY_ID[s];
  const low = s.toLowerCase();
  return CATS.find(c => c.name === s || c.short === s || c.emoji === s)
    || CATS.find(c => c.keys.some(k => low.includes(k)) || c.name.includes(s))
    || CAT_BY_ID.other;
}

export const TITLE_SUGG = {
  health: ['דוח ביקורת משרד הבריאות', 'תגובה לדוח הביקורת', 'מכתב ממשרד הבריאות'],
  pest: ['דוח הדברה', 'חוזה הדברה', 'מפת מלכודות'],
  license: ['רישיון יצרן', 'רישיון עסק', 'אישור כיבוי אש'],
  kosher: ['תעודת כשרות', 'אישור משגיח'],
  haccp: ['נוהל HACCP', 'נוהל ניקיון ותברואה', 'נוהל סימון חומרי גלם', 'טבלת טמפרטורות'],
  lab: ['בדיקת מים', 'בדיקה מיקרוביאלית', 'בדיקת משטחים'],
  suppliers: ['אישור יצרן - ספק', 'תעודת כשרות - ספק', 'תעודת משלוח'],
  staff: ['הדרכת היגיינה', 'תעודת עובד מזון', 'הצהרת בריאות עובד'],
  invoices: ['חשבונית', 'קבלה'],
  other: ['מסמך'],
};
export const monthName = (iso = todayISO()) => { const [y, m] = iso.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString('he-IL', { month: 'long', year: 'numeric' }); };
export const fullDate = iso => fmtDate(iso, { day: 'numeric', month: 'numeric', year: 'numeric' });
export function defaultTitle(catId, iso = todayISO()) {
  const year = iso.slice(0, 4);
  switch (catId) {
    case 'pest': return `דוח הדברה ${monthName(iso)}`;
    case 'health': return `דוח ביקורת משרד הבריאות ${monthName(iso)}`;
    case 'license': return 'רישיון יצרן';
    case 'kosher': return `תעודת כשרות ${year}`;
    case 'haccp': return 'נוהל HACCP';
    case 'lab': return `בדיקת מים ${monthName(iso)}`;
    case 'suppliers': return 'אישור ספק';
    case 'staff': return 'תעודת הדרכה';
    case 'invoices': return `חשבונית ${fmtDate(iso)}`;
    default: return `מסמך ${fullDate(iso)}`;
  }
}

// ---------- one document ----------
export const isImg = p => !p.mime || p.mime.startsWith('image/');
export const docDay = f => f.docDate || (f._at ? f._at.slice(0, 10) : '');
export const byDocDate = (a, b) => (docDay(b).localeCompare(docDay(a))) || String(b._at || '').localeCompare(String(a._at || ''));
export const files = () => store.list(COL);
// (documents from before personal sign-in only carry the name)
export const adder = f => { const e = f.addedById && store.get('employees', f.addedById); return (e && e.name) || f.addedBy || ''; };
// the server's rule: details, folder and deleting belong to whoever added the document, and to managers
export const mayEdit = (ctx, f) => ctx.isManager() || (!!f.addedById && f.addedById === (ctx.me() || {}).id);
const isValid = f => !f.replacedBy && (!f.expires || f.expires >= todayISO());
const daysSince = iso => iso ? daysBetween(iso, todayISO()) : 1e9;
export const fmtSize = b => !b ? '' : b < 1048576 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1048576).toFixed(1)}MB`;
export const safeName = s => String(s || 'מסמך').replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 80) || 'מסמך';
export const plural = (n, one, many) => n === 1 ? one : `${n} ${many}`;

export function expiryInfo(f) {
  if (!f.expires) return null;
  const d = daysBetween(todayISO(), f.expires);
  if (d < -1) return { d, text: `פג לפני ${d === -2 ? 'יומיים' : -d + ' ימים'}`, kind: 'bad' };
  if (d === -1) return { d, text: 'פג אתמול', kind: 'bad' };
  if (d === 0) return { d, text: 'פג היום', kind: 'bad' };
  if (d === 1) return { d, text: 'פג מחר', kind: 'bad' };
  if (d <= 30) return { d, text: `עוד ${d === 2 ? 'יומיים' : d + ' ימים'}`, kind: d <= 7 ? 'bad' : 'warn' };
  return { d, text: `בתוקף עד ${fullDate(f.expires)}`, kind: 'ok' };
}
export const expiring = list => list.filter(f => f.expires && !f.replacedBy && daysBetween(todayISO(), f.expires) <= 30)
  .sort((a, b) => a.expires.localeCompare(b.expires));
export function pestThisMonth(list) {
  const m = todayISO().slice(0, 7);
  return list.some(f => catOf(f.category).id === 'pest' && ((f.docDate || '').slice(0, 7) === m || (f.addedAt ? ui.isoDate(f.addedAt) : '').slice(0, 7) === m));
}

// what an inspector asks for first
export const READY = [
  { cat: 'license', label: 'רישיון יצרן', test: fs => fs.some(isValid) },
  { cat: 'pest', label: 'דוח הדברה עדכני', test: fs => fs.some(f => isValid(f) && daysSince(docDay(f)) <= 35) },
  { cat: 'haccp', label: 'נהלי HACCP', test: fs => fs.some(isValid) },
  { cat: 'lab', label: 'בדיקת מים (שנה)', test: fs => fs.some(f => isValid(f) && daysSince(docDay(f)) <= 365) },
  { cat: 'health', label: 'תגובה לביקורת', test: fs => fs.length > 0 },
  { cat: 'staff', label: 'הדרכות עובדים', test: fs => fs.some(isValid) },
  { cat: 'suppliers', label: 'אישורי ספקים', test: fs => fs.some(isValid) },
];
export function readiness(list) {
  return READY.map(r => ({ ...r, ok: r.test(list.filter(f => catOf(f.category).id === r.cat)) }));
}
