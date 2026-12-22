// The cards the documents folder puts on the home screen: papers to renew, the monthly pest report, waiting scans.
import * as ui from '../../ui/index.js';
import { catOf, files, expiring, expiryInfo, fullDate, monthName, pestThisMonth, plural } from './folders.js';
import { openDoc } from './parts.js';
import { waiting, flushDrafts } from './drafts.js';
import { openScan } from './capture.js';
const { h, todayISO, addDays } = ui;

function expCard(ctx, exp) {
  const bad = exp.some(f => expiryInfo(f).kind === 'bad');
  return h('div', { class: 'card m-docs ' + (bad ? 'alert' : 'warn') },
    h('div', { class: 'card-head' }, h('h3', '⏳ מסמכים לחידוש'), h('span', { class: 'pill ' + (bad ? 'bad' : 'warn') }, exp.length)),
    h('div', { class: 'dz-rows' }, exp.slice(0, 4).map(f => {
      const ex = expiryInfo(f), c = catOf(f.category);
      return h('div', { class: 'dz-wrow' },
        h('button', { type: 'button', class: 'dz-wrow-main', onClick: () => openDoc(f.id) },
          h('span', { class: 'li-emoji' }, c.emoji),
          h('span', { class: 'grow' }, h('b', f.title), h('span', { class: 'dz-wrow-s' }, h('span', { class: 'pill ' + ex.kind }, ex.text), h('span', { class: 'muted num' }, fullDate(f.expires))))),
        h('button', { type: 'button', class: 'btn sm', onClick: () => openScan(ctx, { category: c.id, title: f.title, replaces: f.id }) }, '📷 חידוש'));
    })),
    exp.length > 4 ? h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('docs') }, `ועוד ${exp.length - 4} בתיקייה`) : null);
}
// The monthly pest-report reminder. Safety's visit log (when installed) times it: a visit logged without
// its report → scan that report, linked to the visit; a visit still ahead, or safety's own "the exterminator
// is due" card on the home screen → stay quiet (one pest card on the home screen, not two).
function pestReminder(ctx, list) {
  if (pestThisMonth(list)) return null;
  const m = todayISO().slice(0, 7);
  let safety = null, ps = null;
  try { safety = ctx.module && ctx.module('safety'); ps = safety && safety.pestStatus ? safety.pestStatus(ctx) : null; } catch { ps = null; }
  const visits = (ps && ps.visits) || [];
  const visit = visits.find(v => (v.date || '').slice(0, 7) === m && !list.some(f => f.linkCol === 'pest' && f.linkId === v.id));
  if (visit) return { visit };
  if (safety && safety.pestCardShown && safety.pestCardShown(ctx)) return null;
  if (ps && ps.next && ps.next.slice(0, 7) === m && ps.next > todayISO()) return null;
  return new Date().getDate() >= 20 ? {} : null;
}
function pestCard(ctx, { visit } = {}) {
  const t = visit ? `דוח הדברה ${fullDate(visit.date)}${visit.company ? ' · ' + visit.company : ''}` : '';
  return h('div', { class: 'card warn m-docs' },
    h('div', { class: 'card-head' }, h('h3', visit ? '🐜 לסרוק את דוח המדביר' : '🐜 עוד לא נסרק דוח הדברה החודש')),
    h('p', { class: 'muted' }, visit
      ? ['המדביר ביקר ', visit.date === todayISO() ? 'היום' : visit.date === addDays(todayISO(), -1) ? 'אתמול' : ['ב-', h('span', { class: 'num' }, fullDate(visit.date))],
        visit.company ? ` (${visit.company})` : '', '. סורקים את הדוח שהשאיר, והוא נכנס לתיק ההדברה לפקח.']
      : `בתיק ההדברה צריך דוח לכל חודש. סורקים את הדוח של ${monthName()} ושולחים לפורטל.`),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary', onClick: () => openScan(ctx, visit ? { category: 'pest', docDate: visit.date, title: t, linkCol: 'pest', linkId: visit.id } : { category: 'pest' }) }, '📷 סריקה'),
      h('button', { class: 'btn ghost', onClick: () => ctx.nav(visit ? 'safety/pest' : 'docs/c/pest') }, visit ? 'לביקור' : 'לתיק ההדברה')));
}
function draftsCard(ctx) {
  return h('div', { class: 'card warn m-docs' },
    h('div', { class: 'card-head' }, h('h3', `⏳ ${plural(waiting().length, 'סריקה ממתינה', 'סריקות ממתינות')} להעלאה`)),
    h('p', { class: 'muted' }, waiting().length === 1 ? 'היא שמורה בטלפון ותעלה לבד כשיהיה אינטרנט.' : 'הן שמורות בטלפון ויעלו לבד כשיהיה אינטרנט.'),
    h('div', { class: 'row wrap' },
      h('button', { class: 'btn primary sm', onClick: () => flushDrafts({ loud: true }) }, '🔄 לנסות עכשיו'),
      h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('docs') }, 'לתיקייה')));
}

export function homeCards(ctx) {
  const out = [], list = files(), exp = expiring(list);
  if (exp.length) out.push({ order: 22, el: expCard(ctx, exp) });
  const pr = pestReminder(ctx, list);
  if (pr) out.push({ order: 28, el: pestCard(ctx, pr) });
  if (waiting().length) out.push({ order: 15, el: draftsCard(ctx) });
  return out;
}
