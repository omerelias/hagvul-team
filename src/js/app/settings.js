// Settings: me and my phones, the team and their links, installing, the menu, data.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';
import { ctx, me, isManager, employees, pickDemoPerson } from './context.js';
import { statusText } from './shell.js';
import { editEmployee, inviteSheet, devicesSheet, invites, maxText } from './team.js';
import { addTeam } from './team-add.js';
import { installPrompt, standalone, isIOS } from './install.js';
const { h, mount, toast, avatar, section, card, confirmDialog, formDialog, pill } = ui;

export function renderSettings(el, { setTitle }) {
  setTitle('הגדרות');
  const live = store.mode !== 'local';
  let joined = null; // who has a phone signed in; stays null when it can't be known now
  const paint = () => {
    const m = me(); if (!m) return;
    const mgr = isManager(), team = employees();
    const roleText = e => [e.role === 'manager' ? 'ניהול' : 'צוות', ...(e.jobs || [])].join(' · ');
    const managers = team.filter(e => e.role === 'manager'), staff = team.filter(e => e.role !== 'manager');
    const row = e => h('div', { class: 'line set-person' },
      h('div', { class: 'row' }, avatar(e.name, e.color),
        h('div', { class: 'grow' }, h('b', e.name, e.id === m.id ? h('span', { class: 'muted' }, ' (אני)') : null),
          h('div', { class: 'muted' }, [roleText(e), mgr && maxText(e)].filter(Boolean).join(' · ')),
          mgr && h('div', { class: 'set-pills' + (live && e.id !== m.id ? ' wait' : '') }, !ui.phoneOk(e.phone) && pill(e.phone ? 'הטלפון לא שלם' : 'חסר טלפון', 'warn'),
            e.id !== m.id && joined && (joined.has(e.id) ? pill('מחובר', 'ok') : pill('עוד לא באפליקציה')))),
        e.phone && e.id !== m.id && h('a', { class: 'icon-btn set-wa', href: ui.waLink(e.phone, ''), target: '_blank', rel: 'noopener', 'aria-label': `ווצאפ ל${e.name}` }, '💬')),
      mgr && e.id !== m.id && h('div', { class: 'row wrap set-acts' },
        live && h('button', { class: 'btn sm', onClick: () => inviteSheet(e) }, '🔗 קישור אישי'),
        live && h('button', { class: 'btn ghost sm', onClick: () => devicesSheet(e) }, 'מכשירים'),
        h('button', { class: 'btn ghost sm', onClick: () => editEmployee(e) }, 'עריכה')));
    let installEl;
    if (standalone()) installEl = h('p', { class: 'muted' }, '✓ האפליקציה מותקנת במכשיר הזה.');
    else if (installPrompt.ready) installEl = h('button', { class: 'btn primary', onClick: async () => { if (await installPrompt.show()) toast('מותקן! מחכה לך במסך הבית 🥖', { kind: 'ok' }); } }, '📲 התקנה במסך הבית');
    else if (isIOS()) installEl = h('div', h('p', { class: 'set-steps' }, 'באייפון: פותחים בספארי ← לוחצים על ', h('b', 'שיתוף ⬆️'), ' ← ', h('b', '"הוספה למסך הבית"'), '. בפתיחה הראשונה משם מקלידים קוד אישי פעם אחת.'),
      live && h('button', { class: 'btn', onClick: () => inviteSheet(m) }, 'הקוד שלי'));
    else installEl = h('p', { class: 'muted' }, 'בתפריט הדפדפן (⋮) בוחרים "התקנת אפליקציה" או "הוספה למסך הבית".');
    const n = store.pending;
    mount(el,
      section('אני',
        card(h('div', { class: 'row' }, avatar(m.name, m.color), h('div', { class: 'grow' }, h('b', m.name), h('div', { class: 'muted' }, roleText(m))),
          h('button', { class: 'btn ghost sm', onClick: () => editEmployee(m, { self: true }) }, 'הפרטים שלי')),
          h('div', { class: 'row wrap set-me-acts' }, live ? [
            h('button', { class: 'btn ghost sm', onClick: () => inviteSheet(m) }, '📱 חיבור מכשיר נוסף'),
            h('button', { class: 'btn ghost sm', onClick: () => devicesSheet(m) }, 'המכשירים שלי'),
            h('button', { class: 'btn ghost sm', onClick: async () => {
              if (await confirmDialog(n ? `יש ${n} שינויים שעוד לא נשלחו, ואם אין אינטרנט הם יימחקו. לצאת?` : 'לצאת מהמכשיר הזה? כדי לחזור צריך קוד אישי ממנהל.', { ok: 'יציאה', danger: !!n })) store.logout();
            } }, 'יציאה'),
          ] : h('button', { class: 'btn ghost sm', onClick: () => pickDemoPerson(null) }, '🔄 החלפת משתמש (הדגמה)')))),
      section(`הצוות · ${team.length}`,
        card(
          mgr && live && h('p', { class: 'muted', style: { marginBottom: '8px' } }, 'לכל אחד קישור אישי משלו: ככה יודעים מי עשה מה, ומי שעוזב מתנתק בלחיצה.'),
          managers.length ? [h('div', { class: 'set-sub' }, 'מנהלים'), managers.map(row)] : null,
          staff.length ? [h('div', { class: 'set-sub' }, 'צוות'), staff.map(row)] : null,
          mgr ? h('div', { class: 'row wrap set-adds' }, h('button', { class: 'btn primary set-add', onClick: () => editEmployee(null) }, '+ הוספה לצוות'),
            h('button', { class: 'btn ghost', onClick: () => addTeam() }, '+ כמה אנשים בבת אחת'))
            : h('p', { class: 'muted set-note' }, 'הוספה, עריכה וקישורים אישיים - אצל המנהלים.'))),
      section('במסך הבית של הטלפון', card(h('p', { class: 'muted' }, 'נפתחת בלחיצה, במסך מלא, וממשיכה לעבוד גם בלי אינטרנט.'), installEl)),
      mgr && section('פרטי המאפייה', card(h('p', { class: 'muted' }, 'מופיעים בדוחות ובתיק המסמכים. נשמרים בבסיס הנתונים ולא באתר.'), businessLine(),
        h('button', { class: 'btn ghost', onClick: editBusiness }, 'עריכה'))),
      section('המחירון בטלוויזיה',
        card(h('p', { class: 'muted' }, 'המחירים במסך ובתפריט בטלפון מגיעים מהגיליון.'),
          h('div', { class: 'row wrap' },
            mgr && h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/edit', target: '_blank', rel: 'noopener' }, 'עריכת מחירים'),
            h('a', { class: 'btn ghost', href: CONFIG.MENU_URL + '/m/', target: '_blank', rel: 'noopener' }, 'התפריט בטלפון')))),
      section('נתונים',
        card(h('p', { class: 'muted' }, statusText()[0] + '.'),
          h('div', { class: 'row wrap' },
            mgr && h('button', { class: 'btn ghost', onClick: () => { ui.download(`hagvul-backup-${ui.todayISO()}.json`, JSON.stringify(store.dump(), null, 1), 'application/json'); toast('קובץ הגיבוי ירד למכשיר', { kind: 'ok' }); } }, '💾 גיבוי לקובץ'),
            live && h('button', { class: 'btn ghost', onClick: async () => { toast('מסנכרן…'); await store.sync(); toast(statusText()[0], { kind: statusText()[1] === 'ok' ? 'ok' : 'warn' }); } }, 'סנכרון עכשיו')))),
      h('p', { class: 'set-foot muted' }, [CONFIG.BAKERY, ctx.business().address, 'נאפה באהבה 🥖'].filter(Boolean).join(' · ')),
    );
  };
  const off = [ui.live(store, ['employees', 'settings'], el, paint), store.on('status', paint), installPrompt.on(paint)];
  invites.connected().then(s => { joined = s; if (!s || !off.length) return; const y = window.scrollY; paint(); window.scrollTo(0, y); });
  return () => { off.forEach(f => f()); off.length = 0; };
}

const businessLine = () => {
  const b = ctx.business();
  return h('p', [b.address, b.licence && `רישיון יצרן ${b.licence}`, b.inspectionDate && `ביקורת אחרונה ${ui.fmtDate(b.inspectionDate, { day: 'numeric', month: 'numeric', year: 'numeric' })}`].filter(Boolean).join(' · ') || 'עוד לא הוזנו.');
};
async function editBusiness() {
  const b = ctx.business();
  const v = await formDialog('פרטי המאפייה', [
    { key: 'address', label: 'כתובת', value: b.address },
    { key: 'licence', label: 'מספר רישיון יצרן', value: b.licence, dir: 'ltr' },
    { key: 'inspectionDate', label: 'תאריך הביקורת האחרונה', type: 'date', value: b.inspectionDate, half: true },
    { key: 'inspectionOffice', label: 'הלשכה המפקחת', value: b.inspectionOffice, half: true },
  ]);
  if (!v) return;
  const patch = ui.changedFields(b, v);
  if (!store.update('settings', 'business', patch)) store.put('settings', { ...v, id: 'business' });
  toast('נשמר', { kind: 'ok' });
}
