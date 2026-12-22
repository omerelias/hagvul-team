// People: adding and editing, personal sign-in links, and the phones that are signed in.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';
import { ctx, me, isManager, employees } from './context.js';
const { h, toast, modal, formDialog, confirmDialog } = ui;

const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];

export async function editEmployee(e, { self = false } = {}) {
  // a staff member edits only their own name and phone; managers edit everything
  const full = isManager();
  const mine = !!(e && me() && e.id === me().id);
  const fields = [
    { key: 'name', label: 'שם', value: e && e.name, required: true, autofocus: !e },
    { key: 'phone', label: 'טלפון (לווצאפ)', type: 'tel', dir: 'ltr', value: e && e.phone, placeholder: '050-0000000' },
  ];
  if (full) fields.push(
    { key: 'role', label: 'הרשאה', type: 'select', value: e ? e.role : 'staff', options: [{ value: 'staff', label: 'צוות' }, { value: 'manager', label: 'מנהל/ת (סידור, ספקים, הגדרות)' }] },
    { key: 'jobs', label: 'תפקידים', type: 'chips', value: e ? e.jobs : [], options: JOBS.map(j => ({ value: j, label: j })) },
    { key: 'maxShifts', label: 'מקסימום משמרות בשבוע', type: 'number', value: e ? e.maxShifts ?? '' : '', half: true, hint: 'ריק = בלי הגבלה' });
  const v = await formDialog(self ? 'הפרטים שלי' : e ? 'עריכת עובד/ת' : 'עובד/ת חדש/ה', fields, {
    extra: e && full && !mine ? h('button', { class: 'btn danger ghost', onClick: async ev => {
      const sheetX = ev.currentTarget.closest('.modal').querySelector('.modal-head .icon-btn');
      if (await confirmDialog(`להסיר את ${e.name} מהצוות? הטלפון שלו/ה יתנתק מיד. ההיסטוריה נשמרת.`, { danger: true, ok: 'הסרה' })) {
        store.update('employees', e.id, { active: false }); forget(e.id); sheetX.click(); toast(`${e.name} הוסר/ה מהצוות`);
      }
    } }, 'הסרה מהצוות') : null,
  });
  if (!v) return null;
  // the last manager can't take away their own keys
  if (full && mine && v.role !== 'manager' && !employees().some(x => x.id !== e.id && x.role === 'manager')) { v.role = 'manager'; toast('נשאר/ת מנהל/ת: חייב להיות לפחות מנהל אחד', { kind: 'warn' }); }
  const saved = e ? store.update('employees', e.id, ui.changedFields(e, v)) : store.put('employees', { active: true, color: ui.colorFor(v.name), role: 'staff', jobs: [], ...v });
  if (!saved) { toast('העובד/ת כבר לא ברשימה', { kind: 'warn' }); return null; }
  toast(e ? 'נשמר' : `${saved.name} נוסף/ה לצוות 🎉`, { kind: 'ok' });
  if (!e && store.mode !== 'local') setTimeout(() => inviteSheet(saved), 250); // the natural next step
  return saved;
}

export const pretty = code => { const c = String(code), n = Math.ceil(c.length / 2); return c.length > 5 ? `${c.slice(0, n)}-${c.slice(n)}` : c; };
const joinUrl = (code, id, to) => `${location.origin}${location.pathname}#j=${code}&e=${encodeURIComponent(id)}${to ? '&to=' + to : ''}`;

// Personal links prepared in advance, for messages that also let the person in. A phone keeps the codes it made for
// ten days (they live 14) and uses them again: there are at most five live codes a person, and a new one each time
// would cancel the one that was sent.
const LS_CODES = 'hg2:codes', KEEP = 10 * 86400e3;
const codes = () => { try { return JSON.parse(localStorage.getItem(LS_CODES)) || {}; } catch { return {}; } };
const keepCodes = c => { try { localStorage.setItem(LS_CODES, JSON.stringify(c)); } catch { /* private mode */ } };
const forget = id => { const c = codes(); delete c[id]; keepCodes(c); };
store.on('status', () => { if (store.status === 'signed-out') { try { localStorage.removeItem(LS_CODES); } catch { /* private mode */ } } }); // they leave the phone with the person
export const invites = {
  // Who has a phone signed in: a Set of ids, or null when it can't be known now (offline, demo, not a manager).
  async connected() {
    if (store.mode === 'local' || !isManager()) return null;
    try { return new Set((await store.devices()).devices.map(d => d.emp)); } catch { return null; }
  },
  // Makes sure there is a code for each of these people. Never for managers: such a link opens everything.
  async prepare(ids) {
    const c = codes(), now = Date.now();
    await store.sync().catch(() => {});
    for (const id of ids) {
      const e = store.get('employees', id);
      if (!e || e.role === 'manager' || c[id] && now - c[id].at < KEEP) continue;
      try { const r = await store.invite(id); c[id] = { code: r.code, at: now }; keepCodes({ ...codes(), [id]: c[id] }); } catch { /* the message goes without it */ }
    }
  },
  // {url, code} for someone prepare() was called for, or null. `to` = the screen it opens, e.g. 'schedule/week/2026-12-27'
  link(id, to) { const x = codes()[id]; return x && Date.now() - x.at < KEEP ? { url: joinUrl(x.code, id, to), code: pretty(x.code) } : null; },
};

// A personal link for one person. Opening it signs that phone in as them.
export async function inviteSheet(e) {
  const mine = me() && e.id === me().id;
  const body = h('div', h('p', { class: 'muted' }, 'מכינים קישור…'));
  const m = modal({ title: mine ? 'חיבור מכשיר נוסף שלי' : `קישור אישי ל${e.name}`, body });
  try {
    await store.sync(); // a person who was added a moment ago has to reach the server first
    const { code, days } = await store.invite(e.id);
    const url = joinUrl(code, e.id);
    const text = `🥖 ${CONFIG.BAKERY} - אפליקציית הצוות\nהיי ${e.name.split(' ')[0]}, זה הקישור האישי שלך (לא להעביר הלאה):\n${url}\n\nאם מתבקש קוד: ${pretty(code)}`;
    ui.mount(body,
      h('p', mine ? 'פותחים את הקישור במכשיר השני, או מקלידים בו את הקוד:' : `מי שפותח את הקישור נכנס בתור ${e.name}. שולחים אותו רק אליו/ה.`),
      h('div', { class: 'code-big num' }, pretty(code)),
      h('p', { class: 'muted' }, `טוב ל-${days} ימים, גם ליותר ממכשיר אחד. אחרי הכניסה המכשיר נשאר מחובר.`),
      h('div', { class: 'row wrap' },
        !mine && h('button', { class: 'btn wa', onClick: () => ui.openWhatsApp(e.phone, text) }, e.phone ? `שליחה ל${e.name.split(' ')[0]} בווצאפ` : 'שליחה בווצאפ'),
        h('button', { class: 'btn ghost', onClick: async () => { try { await navigator.clipboard.writeText(url); toast('הקישור הועתק', { kind: 'ok' }); } catch { toast(url); } } }, 'העתקת הקישור')));
  } catch (err) {
    ui.mount(body, h('p', err.kind === 'offline' ? 'אין חיבור לאינטרנט. צריך חיבור כדי להכין קישור.' : `לא הצלחנו להכין קישור (${err.message}).`),
      h('button', { class: 'btn', onClick: () => { m.close(); setTimeout(() => inviteSheet(e), 200); } }, 'לנסות שוב'));
  }
}

// The phones someone is signed in on, each with a way to disconnect it.
export async function devicesSheet(e) {
  const mine = me() && e.id === me().id;
  const body = h('div', h('p', { class: 'muted' }, 'טוען…'));
  modal({ title: mine ? 'המכשירים שלי' : `המכשירים של ${e.name}`, body });
  const paint = async () => {
    try {
      const list = (await store.devices()).devices.filter(d => d.emp === e.id);
      ui.mount(body,
        list.length ? list.map(d => h('div', { class: 'row line' },
          h('span', { class: 'li-emoji', 'aria-hidden': 'true' }, /מחשב/.test(d.device) ? '💻' : '📱'),
          h('div', { class: 'grow' }, h('b', d.device || 'מכשיר'), d.current && h('span', { class: 'muted' }, ' (המכשיר הזה)'),
            h('div', { class: 'muted' }, `פעיל ${ui.relTime(d.seen)} · מחובר מ-${ui.fmtDateTime(d.since)}`)),
          !d.current && h('button', { class: 'btn ghost sm', onClick: async () => { try { await store.revoke({ sid: d.sid }); toast('המכשיר נותק', { kind: 'ok' }); } catch (x) { toast(x.message, { kind: 'warn' }); } paint(); } }, 'ניתוק')))
          : h('p', { class: 'muted' }, 'אין מכשיר מחובר.'),
        list.some(d => !d.current) && h('button', { class: 'btn danger ghost', style: { marginTop: '12px' }, onClick: async () => {
          if (!(await confirmDialog(mine ? 'לנתק את כל המכשירים האחרים שלך? גם קישורים שלא נוצלו יתבטלו.' : `לנתק את ${e.name} מכל המכשירים? גם קישורים שלא נוצלו יתבטלו.`, { danger: true, ok: 'ניתוק' }))) return;
          try { await store.revoke({ emp: e.id }); forget(e.id); toast('נותק', { kind: 'ok' }); } catch (x) { toast(x.message, { kind: 'warn' }); }
          paint();
        } }, 'ניתוק מכל המכשירים'));
    } catch (err) { ui.mount(body, h('p', err.kind === 'offline' ? 'אין חיבור לאינטרנט.' : err.message)); }
  };
  paint();
}

ctx.editEmployee = editEmployee;
ctx.invites = invites;
