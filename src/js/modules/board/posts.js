// What a post on the board is: its kinds, and small helpers for reading posts and their text.
// One document per post in the `posts` collection. "Unread" is remembered on this phone only, per person.
import * as ui from '../../ui/index.js';

const { todayISO, addDays } = ui;

export const COL = 'posts';
export const DAY = 86400000;
// (the emoji are for messages that leave the app; on screen a kind is an icon)
export const KINDS = {
  note:    { emoji: '📝', icon: 'message',   label: 'הודעה',       short: 'הודעה',    btn: 'לפרסם',        ph: 'מה חשוב שכולם יידעו?' },
  handoff: { emoji: '🔄', icon: 'clipboard', label: 'מסירת משמרת', short: 'מסירה',    btn: 'למסור משמרת' },
  urgent:  { emoji: '🚨', icon: 'siren',     label: 'דחוף',        short: 'דחוף',     btn: 'לשלוח לכולם',  ph: 'מה קרה? מה צריך לעשות עכשיו?' },
  missing: { emoji: '📦', icon: 'package',   label: 'נגמר / חסר',  short: 'חסר',      btn: 'לרשום שחסר' },
  praise:  { emoji: '🌟', icon: 'star',      label: 'כל הכבוד',    short: 'כל הכבוד', btn: 'לפרגן',        ph: 'על מה? למשל: הבצק היום יצא מושלם' },
};
export const KIND_ORDER = ['note', 'handoff', 'urgent', 'missing', 'praise'];
export const HANDOFF_FIELDS = [
  { key: 'done',    emoji: '✅', label: 'מה הוכן / נשאר מוכן',     ph: 'למשל: 3 מגשי בולגרית במקרר, בצק בורקס תופח' },
  { key: 'missing', emoji: '📦', label: 'מה חסר / נגמר',           ph: 'למשל: ביצים, שמנת, שקיות קטנות' },
  { key: 'todo',    emoji: '➡️', label: 'מה לעשות במשמרת הבאה',    ph: 'למשל: להוציא פיתות מהמקפיא ב-5:00' },
  { key: 'issues',  emoji: '🔧', label: 'תקלות / ציוד',            ph: 'למשל: התנור השמאלי מחמם לאט' },
];
export const FILTERS = [
  { id: 'all', label: 'הכול' },
  { id: 'handoff', label: 'מסירות' },
  { id: 'urgent', label: 'דחוף' },
  { id: 'missing', label: 'חסרים' },
  { id: 'mine', label: 'שלי' },
];

export const ts = p => Date.parse(p.at || p._at) || 0;
export const byNewest = (a, b) => ts(b) - ts(a);
export const posts = ctx => ctx.store.list(COL);
export const ackers = p => (p.acks || []).filter(id => id && id !== p.byId);
export const splitList = txt => [...new Set(String(txt || '').split(/[,،\n;]+|\s+ו?גם\s+/).map(lines).filter(x => x && x.length <= 40))];
export const openMissing = (ctx, days = 14) => ctx.store.list(COL).filter(p => p.kind === 'missing' && !p.handled && ts(p) > Date.now() - days * DAY);

// the bakery is open until ~03:00, so before 05:00 still belongs to yesterday's work day
export const workDay = () => { const d = new Date(); return d.getHours() < 5 ? addDays(todayISO(), -1) : todayISO(); };
export const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';
export const lines = s => String(s || '').trim();
export const norm = s => lines(s).replace(/\s+/g, ' ').toLowerCase();
export function handoffText(v, shiftName) {
  const parts = HANDOFF_FIELDS.filter(f => lines(v[f.key])).map(f => `${f.emoji} ${f.label}:\n${lines(v[f.key])}`);
  return (shiftName ? `מסירת משמרת ${shiftName}\n` : '') + parts.join('\n\n');
}
export const missingText = (item, note) => `נגמר: ${lines(item)}${lines(note) ? '\n' + lines(note) : ''}`;

// ---------- what this person has already seen (on this phone) ----------
const seenKey = id => 'hg:board:seen:' + id;
export function getSeen(id) { const v = Number(localStorage.getItem(seenKey(id))); return isFinite(v) ? v : 0; }
export function markSeen(id) {
  try { localStorage.setItem(seenKey(id), String(Date.now())); } catch {}
  const b = document.querySelector('.bottom-nav .nav-item[data-id="board"] .nav-badge');
  if (b) { b.hidden = true; b.textContent = ''; }
}
export const onBoard = () => /^#\/board(\/|$)/.test(location.hash);
