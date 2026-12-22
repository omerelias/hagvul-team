// "דוח לפקח": the printed page, and the screen around it.
import * as ui from '../../ui/index.js';
import { S, wdOf, slotOf, monthName, fullDate, looseDate, deg, rangeEl, nowISO, areaOf, okLog, inRange } from './common.js';
import { countdown } from './status.js';
import { num } from './dom.js';
import { pestScans } from './pest.js';
import { correctionsSection, correctionsReady } from './corrections.js';
import { reportData, readiness, waSummary } from './report-data.js';
const { h, mount } = ui;

function buildReport(ctx, days) {
  const r = reportData(ctx, days);
  const me = ctx.me() || {}, biz = ctx.business();
  const T = (heads, rows, cls = '') => h('table', { class: 'rt ' + cls }, h('thead', h('tr', heads.map(x => h('th', x)))), h('tbody', rows));
  const pctTxt = p => p == null ? '' : Math.round(p * 100) + '%';
  const sec = (t, ...c) => h('section', { class: 'rs' }, h('h2', t), ...c);
  const doneTxt = l => okLog(l) ? `✓ ${l.by || ''} ${ui.fmtDateTime(l.at)}` : l && l.ok === false ? `✗ ${l.note || 'לא תקין'}` : '—';
  const scans = pestScans(ctx);
  return h('div', { class: 'rep' },
    h('header', { class: 'rh' },
      h('div', { class: 'rh-main' }, h('div', { class: 'rh-name' }, ctx.CONFIG.BAKERY || 'מאפיית הגבול'),
        h('div', { class: 'rh-sub' }, 'יומן מערכת איכות עצמית לפי עקרונות HACCP')),
      h('div', { class: 'rh-meta' },
        biz.address && h('div', biz.address), biz.licence && h('div', 'רישיון יצרן מס׳ ', num(biz.licence)),
        h('div', 'תקופה: ', num(`${fullDate(r.start)} – ${fullDate(r.end)}`)),
        h('div', { class: 'small' }, 'הופק ', num(ui.fmtDateTime(nowISO())), me.name ? ` · ${me.name}` : ''))),
    !r.first ? h('p', { class: 'rnote' }, 'אין עדיין נתונים בתקופה. ברגע שמתחילים לסמן בדיקות ולרשום טמפרטורות — היומן מתמלא לבד.') : null,
    r.first && r.first > ui.addDays(r.end, -(days - 1)) ? h('p', { class: 'rnote' }, 'המערכת הדיגיטלית פועלת מ-', num(fullDate(r.first)), '.') : null,
    h('div', { class: 'rk' },
      h('div', h('b', pctTxt(r.avg)), h('span', 'ביצוע בדיקות יומיות')),
      h('div', h('b', num(`${r.fullDays}/${r.closed.length || r.matrix.length}`)), h('span', 'ימים מלאים')),
      h('div', h('b', num(String(r.allT.length))), h('span', 'רישומי טמפ׳')),
      h('div', h('b', num(String(r.oor.length))), h('span', 'חריגות (מתועדות ' + r.oor.filter(t => t.action).length + ')')),
      h('div', h('b', num(`${r.actions.filter(a => a.status === 'done').length}/${r.actions.length}`)), h('span', 'ליקויים טופלו'))),
    sec('1. בדיקות ניקיון ותברואה יומיות',
      r.matrix.length ? T(['תאריך', ...r.areas.map(a => areaOf(a).short), 'סה״כ', 'לא בוצע / לא תקין'],
        r.matrix.map(x => h('tr', { class: x.total >= 1 ? 'full' : x.live ? 'live' : x.total === 0 ? 'zero' : '' },
          h('td', { class: 'nw' }, ui.DAYS_SHORT[ui.dayOfWeek(x.d)], ' ', num(ui.fmtDate(x.d))),
          x.cells.map(p => h('td', { class: 'c ' + (p == null ? '' : p >= 1 ? 'ok' : p === 0 ? 'no' : 'part') }, p == null ? '' : p >= 1 ? '✓' : pctTxt(p))),
          h('td', { class: 'c b' }, pctTxt(x.total)),
          h('td', { class: 'miss' }, x.live ? (x.total === 0 ? 'היום · המשמרת עוד לא סימנה' : `היום · בתהליך (נשארו ${x.missed.length})`) : x.total === 0 ? 'לא סומנו בדיקות' : [
            (m => m.length > 4 ? m.slice(0, 3).map(c => c.title).join(' · ') + ` ועוד ${m.length - 3}` : m.map(c => c.title).join(' · '))(x.missed.filter(c => !x.bad.some(b => b.c.id === c.id))),
            x.bad.length ? h('span', { class: 'badn' }, (x.missed.length > x.bad.length ? ' · ' : '') + x.bad.map(b => `✗ ${b.c.title}: ${b.l.note || ''}`).join(' · ')) : null,
          ]))), 'matrix') : h('p', { class: 'rnote' }, 'אין נתונים.')),
    r.periodic.length ? sec('2. בדיקות שבועיות וחודשיות',
      T(['תקופה', 'בדיקה', 'סעיף', 'ביצוע'], r.periodic.map(x => h('tr', { class: okLog(x.l) ? '' : 'zero' },
        h('td', { class: 'nw' }, x.c.freq === 'weekly' ? ['שבוע ', num(ui.fmtDate(x.p))] : monthName(x.p)),
        h('td', x.c.title), h('td', { class: 'num' }, x.c.ref || ''), h('td', doneTxt(x.l)))))) : null,
    sec('3. רישום טמפרטורות (בוקר / ערב)',
      r.fridges.length ? r.fridges.map(({ f, list, gone }) => {
        const days = [...new Set(list.map(t => wdOf(t.at)))];
        const cell = ts => ts.length ? ts.map((t, i) => {
          const bad = !inRange(f, t.value);
          return h('span', { class: 'tv' + (bad ? ' bad' : '') }, i ? h('br') : null, h('b', { class: 'num' }, (bad ? '⚠ ' : '') + deg(t.value)), ' ', h('span', { class: 'num' }, ui.fmtTime(t.at)), ' · ', t.by || '', t.savedAt ? h('span', { class: 'small' }, ' (נשמר ', num(ui.fmtDateTime(t.savedAt)), ')') : null);
        }) : '—';
        return h('div', { class: 'rf' },
          h('h3', `${f.name} `, h('small', '(תקין ', rangeEl(f), ` · ${list.length} רישומים${gone ? ' · הוסר מהרשימה' : ''})`)),
          days.length ? T(['תאריך', '☀ בוקר', '☾ ערב', 'חריגה — פעולה מתקנת'], days.map(d => {
            const ts = list.filter(t => wdOf(t.at) === d);
            const bad = ts.filter(t => !inRange(f, t.value));
            return h('tr', { class: bad.length ? 'oor' : '' },
              h('td', { class: 'nw' }, ui.DAYS_SHORT[ui.dayOfWeek(d)], ' ', num(ui.fmtDate(d))),
              h('td', cell(ts.filter(t => slotOf(t.at) === 'am'))),
              h('td', cell(ts.filter(t => slotOf(t.at) === 'pm'))),
              h('td', bad.map(t => `${deg(t.value)}: ${t.action || 'לא תועדה'}`).join(' · ')));
          }), 'temps') : h('p', { class: 'rnote' }, 'אין רישומים בתקופה.'));
      }) : h('p', { class: 'rnote' }, 'לא הוגדרו מקררים.')),
    sec(`4. ליקויים מביקורת משרד הבריאות${biz.inspectionDate ? ` (${looseDate(biz.inspectionDate)})` : ''} ופעולות מתקנות`,
      r.actions.length ? T(['סעיף', 'ליקוי / פעולה', 'יעד', 'אחראי', 'סטטוס'], r.actions.map(a => h('tr', { class: a.status === 'done' ? '' : countdown(a.due).d < 0 ? 'oor' : '' },
        h('td', { class: 'num' }, a.ref || ''), h('td', a.title, a.note ? h('div', { class: 'small' }, a.note) : null),
        h('td', { class: 'num nw' }, a.due ? fullDate(a.due) : ''), h('td', a.owner ? ctx.empName(a.owner) : ''),
        h('td', { class: 'nw' }, a.status === 'done' ? ['✓ בוצע', a.doneAt ? [' ', num(fullDate(a.doneAt))] : '', a.doneBy ? ` · ${a.doneBy}` : ''] : countdown(a.due).d < 0 ? 'באיחור' : 'בטיפול')))) : h('p', { class: 'rnote' }, 'אין ליקויים פתוחים.')),
    sec('5. הדברה',
      r.pest.length ? T(['תאריך', 'חברה', 'ממצאים', 'ביקור הבא', 'הועלה לפורטל', ...(scans ? ['דוח המדביר'] : [])], r.pest.map(v => h('tr', {},
        h('td', { class: 'num nw' }, fullDate(v.date)), h('td', v.company || ''), h('td', v.findings || ''),
        h('td', { class: 'num nw' }, v.nextDate ? fullDate(v.nextDate) : ''), h('td', v.portal ? '✓' : '✗'),
        scans ? h('td', { class: 'nw' }, scans(v) ? '✓ סרוק בתיק' : '—') : null))) : h('p', { class: 'rnote' }, 'לא נרשמו ביקורי הדברה.')),
    sec('6. תיקונים ביומן', h('p', { class: 'small' }, 'סימונים ורישומים שבוטלו או שונו אחרי שנרשמו, מתוך יומן השינויים שבשרת (אי אפשר לערוך אותו).'), correctionsSection(ctx, r.from)),
    docsSection(ctx, sec, T),
    h('footer', { class: 'rsig' },
      h('div', 'אחראי/ת בטיחות מזון: ', h('span', { class: 'ln' })),
      h('div', 'חתימה: ', h('span', { class: 'ln' })),
      h('div', 'תאריך: ', h('span', { class: 'ln sm' }))));
}

// 7. what's on file in the documents folder (licence, inspection, procedures...) with validity
function docsSection(ctx, sec, T) {
  const docs = ctx.module('docs');
  if (!docs || !docs.listFor) return null;
  const cats = [['license', 'רישוי'], ['health', 'משרד הבריאות'], ['haccp', 'HACCP ונהלים'], ['lab', 'מעבדה ומים'], ['staff', 'עובדים'], ['suppliers', 'ספקים']];
  const today = ui.todayISO();
  const rows = [];
  for (const [id, label] of cats) {
    let list = [];
    try { list = docs.listFor(ctx, { category: id }) || []; } catch { list = []; }
    for (const f of list) if (!f.replacedBy) rows.push({ f, label });
  }
  if (!rows.length) return null;
  return sec('7. מסמכים בתיק (סרוקים באפליקציה)',
    T(['תיקייה', 'מסמך', 'תאריך', 'בתוקף עד'], rows.map(({ f, label }) => {
      const exp = f.expires && f.expires < today;
      return h('tr', { class: exp ? 'oor' : '' },
        h('td', { class: 'nw' }, label), h('td', f.title || ''),
        h('td', { class: 'num nw' }, f.docDate ? fullDate(f.docDate) : ''),
        h('td', { class: 'nw' }, f.expires ? [num(fullDate(f.expires)), exp ? ' · פג תוקף' : ''] : '—'));
    })));
}

// the corrections arrive a moment after the rest: the paper waits for them, but not for long
async function printReport() { const wait = correctionsReady(); if (wait) await wait; window.print(); }

export function renderReport(el, ctx) {
  const rd = readiness(ctx);
  const sc = Math.round(rd.score * 100);
  const ready = h('div', { class: 'card ready no-print ' + (sc >= 85 ? 'good' : sc >= 60 ? '' : 'warn') },
    h('div', { class: 'row' }, ui.ring(rd.score, sc + '%', 76),
      h('div', { class: 'grow' }, h('b', { class: 'rd-t' }, 'אם הפקח מגיע מחר'),
        h('div', { class: 'muted' }, sc >= 85 ? 'אנחנו מוכנים 💪' : sc >= 60 ? 'כמעט שם — עוד קצת' : rd.has ? 'יש מה לסדר — הנה מה' : 'מתחילים לסמן, והדוח מתמלא לבד'))),
    h('div', { class: 'rd-items' }, rd.items.map(it => {
      const s = Math.max(0, Math.min(1, it.s));
      return h(it.go ? 'button' : 'div', { class: 'rd-i' + (it.go ? ' go' : ''), type: it.go ? 'button' : null, onClick: it.go ? () => ctx.nav(it.go) : null }, h('span', { class: 'rd-k' }, s >= 0.9 ? '✅' : s >= 0.6 ? '🟡' : '🔴', ' ', it.k),
        h('span', { class: 'rd-bar' }, h('i', { style: { width: (s * 100).toFixed(0) + '%' } })), h('span', { class: 'rd-tip muted' }, it.tip));
    })));
  const ctrl = h('div', { class: 'card no-print rep-ctrl' },
    h('div', { class: 'row wrap', style: { gap: '8px' } }, h('b', 'תקופה:'),
      [7, 14, 30].map(n => h('button', { class: 'chip' + (S.range === n ? ' on' : ''), onClick: () => { S.range = n; renderReport(el, ctx); } }, `${n} ימים`))),
    h('div', { class: 'row wrap', style: { gap: '8px', marginTop: '12px' } },
      h('button', { class: 'btn primary grow', onClick: printReport }, '🖨️ הדפסה / PDF'),
      h('button', { class: 'btn wa grow', onClick: () => ui.shareText(waSummary(ctx, S.range), 'סיכום בטיחות מזון') }, '📲 סיכום לווצאפ')),
    ctx.module('docs') ? h('button', { class: 'btn ghost block', style: { marginTop: '8px' }, onClick: () => ctx.nav('docs/pack') }, '🕵️ תיק מסמכים לפקח — PDF אחד') : null,
    h('p', { class: 'muted', style: { marginTop: '8px', fontSize: '13px' } }, 'בהדפסה בוחרים "שמירה כ-PDF" — ומקבלים קובץ מסודר לתת לפקח.'));
  // On a phone the A4 page is shown whole, like a sheet of paper; a tap enlarges it.
  const rep = buildReport(ctx, S.range);
  const wrapEl = h('div', { class: 'rep-wrap' + (S.repFull ? ' full' : '') }, rep);
  const zoomBtn = h('button', { class: 'chip zoom-t no-print', type: 'button', onClick: () => { S.repFull = !S.repFull; renderReport(el, ctx); } });
  const fit = () => {
    const w = wrapEl.clientWidth - 28;
    const small = w > 0 && w < 600;
    zoomBtn.hidden = !small;
    zoomBtn.textContent = S.repFull ? '↔ התאמה למסך' : '🔍 הגדלה';
    rep.style.zoom = small && !S.repFull ? (w / 600).toFixed(3) : '';
  };
  rep.addEventListener('click', () => { if (!zoomBtn.hidden) { S.repFull = !S.repFull; renderReport(el, ctx); } });
  mount(el, ready, ctrl, h('div', { class: 'rep-bar no-print' }, h('span', { class: 'muted' }, 'תצוגה מקדימה של הדף המודפס'), zoomBtn), wrapEl);
  fit(); requestAnimationFrame(fit); // the tab body may not be on the page yet on first paint
}
