// When a supplier takes orders: order days, the closing hour, and the delivery days offered in the message.
import * as ui from '../../ui/index.js';

export const dowNow = () => new Date().getDay();
const ddmm = iso => { const d = ui.parseISO(iso); return `${d.getDate()}/${d.getMonth() + 1}`; };

export const isOrderDay = (sup, d = dowNow()) => !!sup && Array.isArray(sup.days) && sup.days.map(Number).includes(d);
export function daysUntilOrder(sup, from = 0) {
  if (!sup || !Array.isArray(sup.days) || !sup.days.length) return null;
  for (let i = from; i < from + 7; i++) if (isOrderDay(sup, (dowNow() + i) % 7)) return i;
  return null;
}
export const dayWord = d => (d === 0 ? 'היום' : d === 1 ? 'מחר' : d === 7 ? `יום ${ui.DAYS_SHORT[dowNow()]} הבא` : `יום ${ui.DAYS_SHORT[(dowNow() + d) % 7]}`);
export function minsToCutoff(sup) {
  if (!sup || !/^\d{1,2}:\d{2}$/.test(sup.cutoff || '')) return null;
  const [hh, mm] = sup.cutoff.split(':').map(Number);
  const d = new Date(); d.setHours(hh, mm, 0, 0);
  return Math.round((d - Date.now()) / 60000);
}
export const cutMin = sup => { const mm = /^(\d{1,2}):(\d{2})$/.exec((sup && sup.cutoff) || ''); return mm ? Number(mm[1]) * 60 + Number(mm[2]) : 1439; };
// today is an order day and the cutoff has not passed yet
export const openToday = sup => { if (!isOrderDay(sup)) return false; const m = minsToCutoff(sup); return m == null || m > 0; };
export function fmtDur(min) {
  if (min < 60) return `${min} דק׳`;
  const hr = Math.floor(min / 60), m = min % 60;
  const hs = hr === 1 ? 'שעה' : hr === 2 ? 'שעתיים' : `${hr} שע׳`;
  return m ? `${hs} ו-${m} דק׳` : hs;
}
export function nextOrderLabel(sup) {
  const d = daysUntilOrder(sup);
  return d == null ? '' : dayWord(d);
}

// delivery date choices for the message: after midnight "the morning" is today
export function deliveryOptions() {
  const t = ui.todayISO(), late = new Date().getHours() < 5;
  return [0, 1, 2, 3].map(i => {
    const iso = ui.addDays(t, i), dn = `יום ${ui.DAYS_SHORT[ui.dayOfWeek(iso)]} ${ddmm(iso)}`;
    const label = i === 0 ? (late ? 'הבוקר' : 'היום') : i === 1 ? 'מחר' : i === 2 ? 'מחרתיים' : `יום ${ui.DAYS_SHORT[ui.dayOfWeek(iso)]}`;
    const phrase = i === 0 ? (late ? `לבוקר, ${dn}` : `להיום, ${dn}`) : i === 1 ? `למחר, ${dn}` : i === 2 ? `למחרתיים, ${dn}` : `ל${dn}`;
    return { iso, label, phrase, date: ddmm(iso), def: late ? i === 0 : i === 1 };
  });
}
