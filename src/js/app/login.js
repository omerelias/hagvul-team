// Getting in: a personal link (#j=CODE&e=who) or the code typed by hand. Once per phone.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';
import { employees, pickDemoPerson, me } from './context.js';
import { wheat } from './shell.js';
import { isIOS, standalone, deviceName } from './install.js';
import { pretty } from './team.js';
const { h, mount, toast, modal, formDialog, avatar, confirmDialog } = ui;

const ERR = {
  bad_code: 'הקוד לא נכון, או שעבר הזמן שלו. אפשר לבקש ממנהל קישור חדש.',
  slow_down: 'היו יותר מדי ניסיונות. מחכים רבע שעה ומנסים שוב.',
  offline: 'אין חיבור לאינטרנט. בכניסה הראשונה צריך חיבור.',
};
const frame = (...kids) => h('div', { class: 'who' }, h('div', { class: 'who-logo' }, wheat()), h('h1', { class: 'who-title' }, CONFIG.BAKERY), h('p', { class: 'who-sub' }, 'אפליקציית הצוות'), ...kids);

// the code in the address, if we came through a personal link. It leaves the address once it was used.
export function linkCode() {
  const m = location.hash.match(/^#j=([^&]+)(?:&e=([^&]+))?(?:&to=([^&]+))?/);
  const plain = t => { try { return decodeURIComponent(t || ''); } catch { return t; } }; // (a link that was cut in the middle)
  return m ? { code: plain(m[1]), emp: plain(m[2]), to: plain(m[3]) } : null;
}
export const oldLink = () => /[#?&]k=/.test(location.href);
// where to go once inside: what the link was about, or the screen somebody tapped before they were signed in
const cleanUrl = to => {
  const at = /^#\/([\w/-]+)$/.exec(location.hash), go = /^[\w/-]+$/.test(to || '') ? to : at ? at[1] : 'home';
  history.replaceState(null, '', location.pathname + '#/' + go);
};

// Called at boot when the address holds a code. -> true when it took over the screen
export async function useLink(view, onIn) {
  const link = linkCode();
  if (!link || store.mode === 'local') { if (link) cleanUrl(link.to); return false; }
  const cur = me();
  if (cur) {
    if (link.emp === cur.id) { cleanUrl(link.to); return false; } // my own link, and I'm already in
    if (!(await confirmDialog(`המכשיר הזה מחובר בתור ${cur.name}. להחליף למי שהקישור שלו/ה?`, { title: 'החלפת משתמש', ok: 'החלפה' }))) { cleanUrl(); return false; }
  }
  loginScreen(view, onIn, { code: link.code, go: true, to: link.to });
  return true;
}

export function loginScreen(view, onIn, { code = '', go = false, to = '' } = {}) {
  document.body.classList.add('signed-out');
  const input = h('input', { type: 'text', dir: 'ltr', class: 'code-in', value: pretty(code), placeholder: 'XXXXX-XXXXX', maxlength: 14, autocomplete: 'one-time-code', autocapitalize: 'characters', autocorrect: 'off', spellcheck: 'false', 'aria-label': 'קוד אישי', enterkeyhint: 'go' });
  const msg = h('p', { class: 'who-msg', role: 'alert' });
  const btn = h('button', { class: 'btn primary big', type: 'submit' }, 'כניסה');
  const submit = async () => {
    const c = input.value.replace(/[^a-z0-9]/gi, '').toUpperCase();
    if (c.length < 10) { msg.textContent = 'בקוד יש 10 אותיות ומספרים.'; input.focus(); return; }
    btn.disabled = true; btn.textContent = 'רגע…'; msg.textContent = '';
    let r;
    try { r = await store.login(c, deviceName()); } catch (e) { r = { error: e.kind === 'offline' ? 'offline' : e.message }; }
    if (r.ok) { cleanUrl(to); onIn(r.me, c); return; }
    btn.disabled = false; btn.textContent = 'כניסה';
    msg.textContent = ERR[r.error] || `משהו השתבש (${r.error}).`;
  };
  mount(view, frame(
    h('p', { class: 'who-q' }, oldLink() ? 'הקישור הישן כבר לא בשימוש. עכשיו לכל אחד יש קישור אישי - אפשר לבקש ממנהל.' : 'נכנסים עם הקוד האישי. הוא מופיע בהודעה עם הקישור ששלח לך מנהל.'),
    h('form', { class: 'card who-form', onSubmit: e => { e.preventDefault(); submit(); } }, input, msg, btn),
    // came through a link while someone is already signed in here
    me() && h('button', { class: 'btn ghost', onClick: () => { cleanUrl(); location.reload(); } }, `להישאר בתור ${me().name}`)));
  if (go) submit();
}

// Just signed in on an iPhone, in Safari: the home-screen app there starts empty and asks for the code once.
export function welcome(person, code) {
  toast(`שלום ${person.name.split(' ')[0]} 👋`, { kind: 'ok' });
  if (standalone() || !isIOS() || !code) return;
  modal({ title: 'עוד צעד קטן', body: h('div',
    h('p', 'כדי שהאפליקציה תהיה במסך הבית של האייפון:'),
    h('ol', { class: 'steps' },
      h('li', 'לוחצים למטה על ', h('b', 'שיתוף ⬆️'), ' ואז ', h('b', '"הוספה למסך הבית"')),
      h('li', 'פותחים את האפליקציה מהמסך ומקלידים פעם אחת:')),
    h('div', { class: 'code-big num' }, pretty(code)),
    h('p', { class: 'muted' }, 'כדאי לצלם מסך. הקוד מופיע גם בהודעת הווצאפ.')),
  actions: [{ label: 'הבנתי', kind: 'primary' }] });
}

// waiting for the first full copy of the data
export function firstCopy(view) {
  const line = h('p', { class: 'who-q' });
  const again = h('button', { class: 'btn', hidden: true, onClick: () => store.sync() }, 'לנסות שוב');
  mount(view, frame(line, again));
  const paint = () => {
    const bad = store.status === 'offline' || store.status === 'error';
    line.textContent = bad ? 'אין חיבור לאינטרנט. בפעם הראשונה צריך חיבור כדי להביא את הנתונים.' : 'מביאים את הנתונים של המאפייה…';
    again.hidden = !bad;
  };
  paint();
  return store.on('status', paint);
}

// demo mode (localhost): pick a person
export function demoPicker(view, onIn) {
  document.body.classList.add('signed-out');
  const list = employees();
  const pick = id => { pickDemoPerson(id); onIn(store.get('employees', id)); };
  const add = async first => {
    const v = await formDialog(first ? 'נעים להכיר! מי את/ה?' : 'עובד/ת חדש/ה', [{ key: 'name', label: 'שם', required: true, autofocus: true }], { ok: 'כניסה' });
    if (v) pick(store.put('employees', { name: v.name, role: first ? 'manager' : 'staff', active: true, color: ui.colorFor(v.name), jobs: [] }).id);
  };
  mount(view, frame(h('p', { class: 'who-q' }, 'הדגמה: מי משתמש/ת?'),
    h('div', { class: 'who-grid' }, list.map(e => h('button', { class: 'who-btn', onClick: () => pick(e.id) }, avatar(e.name, e.color), h('span', e.name)))),
    h('button', { class: 'btn ghost', onClick: () => add(!list.length) }, '+ מישהו אחר')));
}
