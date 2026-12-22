// The numbers behind the inspector's report: day by day, fridge by fridge, and "are we ready".
import * as ui from '../../ui/index.js';
import { wdOf, workDay, periodFor, areaOf, isDaily, okLog, fridgesAll, inRange, tempsByFridge, actionsAll, pestAll } from './common.js';
import { checksTimeline, activeOn, countdown, pestStatus } from './status.js';

function firstDataDay(store) {
  let first = null;
  for (const l of store.list('checkLogs')) { const p = String(l.period || ''); const d = l.at ? wdOf(l.at) : p.length === 10 ? p : null; if (d && (!first || d < first)) first = d; }
  for (const t of store.list('temps')) { const d = wdOf(t.at); if (!first || d < first) first = d; }
  return first;
}
export function reportData(ctx, days) {
  const store = ctx.store;
  const end = workDay();
  const want = ui.addDays(end, -(days - 1));
  const first = firstDataDay(store);
  const start = first && first > want ? first : want;
  const dates = [];
  if (first) for (let d = start; d <= end; d = ui.addDays(d, 1)) dates.push(d);
  const checks = checksTimeline(store);
  const allDaily = checks.filter(isDaily);
  const dailyOn = d => allDaily.filter(c => activeOn(c, d));
  const daily = dailyOn(end);
  const areas = [...new Set((dates.length ? dates : [end]).flatMap(d => dailyOn(d)).sort((a, b) => areaOf(a.area).i - areaOf(b.area).i).map(c => c.area || 'כללי'))];
  const matrix = dates.map(d => {
    const dl = dailyOn(d);
    const cells = areas.map(a => {
      const list = dl.filter(c => (c.area || 'כללי') === a);
      const ok = list.filter(c => okLog(store.get('checkLogs', `${d}_${c.id}`))).length;
      return list.length ? ok / list.length : null;
    });
    const logs = dl.map(c => ({ c, l: store.get('checkLogs', `${d}_${c.id}`) }));
    const missed = logs.filter(x => !okLog(x.l)).map(x => x.c);
    const bad = logs.filter(x => x.l && x.l.ok === false);
    const total = dl.length ? (dl.length - missed.length) / dl.length : 0;
    return { d, cells, missed, bad, total };
  });
  const byF = tempsByFridge(store);
  // fridges removed from the list keep their readings in the log for the days they were in use
  const liveF = new Set(fridgesAll(store).map(f => f.id));
  const fridges = store.list('fridges', { includeDeleted: true })
    .sort((a, b) => (liveF.has(b.id) - liveF.has(a.id)) || (a.order ?? 0) - (b.order ?? 0))
    .map(f => ({ f, gone: !liveF.has(f.id), list: (byF[f.id] || []).filter(t => { const d = wdOf(t.at); return d >= start && d <= end; }) }))
    .filter(x => !x.gone || x.list.length);
  const periodic = [];
  for (const c of checks.filter(c => !isDaily(c))) {
    const seen = new Set();
    for (const d of dates.length ? dates : [end]) {
      const p = periodFor(c.freq, d);
      if (seen.has(p) || !activeOn(c, d)) continue; seen.add(p);
      periodic.push({ c, p, l: store.get('checkLogs', `${p}_${c.id}`) });
    }
  }
  const pest = pestAll(store);
  const actions = actionsAll(store);
  matrix.forEach(r => { r.live = r.d === end && r.total < 1; });
  const closed = matrix.filter(r => !r.live);
  const avg = closed.length ? closed.reduce((s, r) => s + r.total, 0) / closed.length : matrix.length ? matrix[0].total : 0;
  const fullDays = closed.filter(r => r.total >= 1).length;
  const allT = fridges.flatMap(x => x.list.map(t => ({ ...t, f: x.f })));
  const oor = allT.filter(t => !inRange(t.f, t.value));
  return { from: want, start, end, dates, areas, matrix, closed, fridges, periodic, pest, actions, avg, fullDays, allT, oor, first, daily };
}

export function readiness(ctx) {
  const store = ctx.store;
  const r = reportData(ctx, 30);
  const past = r.matrix.filter(x => x.d < r.end);
  const rows = past.length ? past : r.matrix;
  const checksS = rows.length ? rows.reduce((s, x) => s + x.total, 0) / rows.length : 0;
  const fr = fridgesAll(store);
  const byF = tempsByFridge(store);
  let slots = 0, have = 0;
  for (const d of rows.map(x => x.d)) for (const f of fr) {
    slots++; if ((byF[f.id] || []).some(t => wdOf(t.at) === d)) have++;
  }
  const tempsS = slots ? have / slots : 0;
  const undocumented = r.oor.filter(t => !t.action).length;
  const acts = r.actions; const overdue = acts.filter(a => a.status !== 'done' && countdown(a.due).d < 0).length;
  const openN = acts.filter(a => a.status !== 'done').length;
  // an open item that is still on schedule is fine to show an inspector ("in progress, on time")
  const actS = acts.length ? Math.max(0, (acts.length - openN + (openN - overdue) * 0.8) / acts.length - overdue * 0.15) : 1;
  const ps = pestStatus(ctx);
  const pestS = !ps.last ? 0 : (ps.cd && ps.cd.d < 0 ? 0.4 : 1) * (ps.visits.length ? 1 - 0.5 * ps.notUploaded.length / ps.visits.length : 1);
  const items = [
    { k: 'בדיקות יומיות', s: checksS, go: 'safety', tip: !rows.length ? 'עוד אין סימונים — מתחילים היום' : checksS >= 0.9 ? `ממוצע ${Math.round(checksS * 100)}% — מעולה, ממשיכים ככה` : `ממוצע ${Math.round(checksS * 100)}% — כל משמרת מסמנת עד הסוף` },
    { k: 'רישום טמפרטורות', go: 'safety/temps', s: Math.max(0, tempsS - undocumented * 0.1), tip: !fr.length ? 'לא הוגדרו מקררים' : !have ? 'עוד אין רישומי טמפ׳' : undocumented ? `${undocumented} חריגות בלי פעולה מתקנת` : tempsS >= 0.9 ? 'כמעט כל הימים מתועדים' : `${slots - have} ימי-מקרר בלי רישום` },
    { k: 'ליקויים מהביקורת', s: actS, go: 'safety/actions', tip: overdue ? `${overdue} באיחור!` : openN ? `${openN} בטיפול, כולם בזמן` : acts.length ? 'הכול טופל 🏆' : 'אין ליקויים פתוחים' },
    { k: 'תיק הדברה', s: pestS, go: 'safety/pest', tip: !ps.last ? 'אין ביקור רשום' : ps.notUploaded.length ? (ps.notUploaded.length === 1 ? 'דוח אחד לא הועלה לפורטל' : `${ps.notUploaded.length} דוחות לא הועלו לפורטל`) : ps.cd && ps.cd.d < 0 ? 'ביקור באיחור' : 'מעודכן' },
  ];
  const docs = ctx.module('docs');
  let rd = null;
  try { rd = docs && docs.readiness ? docs.readiness(ctx) : null; } catch { rd = null; }
  if (Array.isArray(rd) && rd.length) {
    const miss = rd.filter(x => !x.ok);
    items.push({ k: 'תיק מסמכים', s: (rd.length - miss.length) / rd.length, go: 'docs',
      tip: !miss.length ? 'הכול סרוק ומוכן ✓' : `חסר: ${miss.slice(0, 2).map(x => x.label).join(', ')}${miss.length > 2 ? ` ועוד ${miss.length - 2}` : ''}` });
  }
  const score = items.reduce((s, x) => s + Math.min(1, Math.max(0, x.s)), 0) / items.length;
  return { score, items, has: !!r.first };
}

export function waSummary(ctx, days) {
  const r = reportData(ctx, days);
  const open = r.actions.filter(a => a.status !== 'done');
  const next = open[0];
  const ps = pestStatus(ctx);
  return [
    `🧼 ${ctx.CONFIG.BAKERY} · סיכום בטיחות מזון`,
    `תקופה: ${ui.fmtDate(r.start)}–${ui.fmtDate(r.end)}`,
    `✅ בדיקות יומיות: ${Math.round(r.avg * 100)}% בממוצע · ${r.fullDays}/${r.closed.length || r.matrix.length} ימים מלאים`,
    `🌡️ טמפרטורות: ${r.allT.length} רישומים · ${r.oor.length ? `${r.oor.length} חריגות (${r.oor.filter(t => t.action).length} מתועדות)` : 'בלי חריגות'}`,
    `🛠️ ליקויים: ${r.actions.length - open.length}/${r.actions.length} טופלו${next ? ` · הקרוב: ${next.title}${next.due ? ' עד ' + ui.fmtDate(next.due) : ''}` : ''}`,
    `🐜 הדברה: ${ps.last ? `ביקור אחרון ${ui.fmtDate(ps.last.date)}${ps.next ? ' · הבא ' + ui.fmtDate(ps.next) : ''}${ps.notUploaded.length ? ` · ${ps.notUploaded.length} לא הועלו לפורטל` : ''}` : 'לא נרשם ביקור'}`,
  ].join('\n');
}
