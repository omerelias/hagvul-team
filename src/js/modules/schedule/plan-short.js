// What the scheduler could not fill, in words: per shift, and for the whole week when there are simply not enough people.
const some = (n, one, many) => (n === 1 ? one : `${n} ${many}`);
const REASON = {
  day: n => some(n, 'אחד כבר עובד באותו יום', 'כבר עובדים באותו יום'), no: n => some(n, 'אחד ביקש לא', 'ביקשו לא'),
  job: n => some(n, 'אחד בלי התפקיד', 'בלי התפקיד'), max: n => some(n, 'אחד הגיע למקסימום', 'הגיעו למקסימום'), rest: n => some(n, 'אחד צריך 8 שעות מנוחה', 'צריכים 8 שעות מנוחה'),
};
// missing: [{date, st}] -> [{date, st, n, reason}], with the two biggest blockers: "5 כבר עובדים באותו יום · 3 הגיעו למקסימום"
export function explain(missing, cands, why, order) {
  const by = {};
  for (const m of missing) {
    const k = m.date + '|' + m.st.id;
    if (!by[k]) {
      const c = {};
      for (const e of cands) { const r = why(e, m.date, m.st); if (r) c[r] = (c[r] || 0) + 1; }
      const top = Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 2);
      by[k] = { date: m.date, st: m.st, n: 0, reason: !cands.length ? 'אין עובדים בצוות' : top.map(([r, n]) => REASON[r](n)).join(' · ') || 'אין מספיק אנשים' };
    }
    by[k].n++;
  }
  return Object.values(by).sort((a, b) => a.date.localeCompare(b.date) || order[a.st.id] - order[b.st.id]);
}
// The shortage is general when this team could not fill the week even without a single constraint: then the answer is more
// people, or fewer places. {need, have, people} or null. A new person is counted as five shifts in a full week.
export function shortage({ open, missing, room, days }) {
  return missing > 2 && room < open ? { need: open, have: open - missing, people: Math.ceil(missing / Math.max(1, Math.min(5, days))) } : null;
}
