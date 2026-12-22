// Getting in: a personal link (#j=CODE&e=who) or the code typed by hand. Once per phone.
import store from '../core/store.js';
import CONFIG from '../config.js';
import * as ui from '../ui/index.js';
import { ctx, employees, pickDemoPerson, me } from './context.js';
import { wheat } from './shell.js';
import { isIOS, standalone, deviceName } from './install.js';
import { pretty } from './team.js';
const { h, mount, toast, modal, formDialog, avatar, confirmDialog } = ui;

const ERR = {
  bad_code: 'הקוד לא נכון, או שעבר הזמן שלו. אפשר לבקש ממנהל קישור חדש.',
  slow_down: 'היו יותר מדי ניסיונות. מחכים רבע שעה ומנסים שוב.',
  offline: 'אין חיבור לאינטרנט. בכניסה הראשונה צריך חיבור.',
};
// a code, out of whatever was copied: the code itself, the link, or the whole message
const codeIn = t => { const m = /[#&]j=([a-z0-9-]{10,})/i.exec(t) || /(?:^|[^a-z0-9])([a-z0-9]{5}-[a-z0-9]{5})(?![a-z0-9])/i.exec(t) || /(?:^|[^a-z0-9])([a-z0-9]{10})(?![a-z0-9])/i.exec(t); return m ? m[1].replace(/-/g, '').toUpperCase() : ''; };
const NO_CODE = `היי 👋 אפשר לשלוח לי קישור אישי לאפליקציה של ${CONFIG.BAKERY}? 🙏\n(באפליקציה: הגדרות, "הצוות", ליד השם שלי: "קישור אישי")`;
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
    if (!(await confirmDialog(`המכשיר הזה מחובר בתור ${cur.name}, והקישור הוא של מישהו אחר. להחליף?`, { title: 'החלפת משתמש', ok: 'החלפה' }))) { cleanUrl(); return false; }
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
  const take = t => { const c = codeIn(t); if (c) { input.value = pretty(c); submit(); } else { msg.textContent = 'לא מצאנו קוד במה שהועתק. מעתיקים את ההודעה עם הקישור ומנסים שוב.'; } };
  input.addEventListener('paste', e => { const t = (e.clipboardData && e.clipboardData.getData('text')) || ''; if (codeIn(t)) { e.preventDefault(); take(t); } });
  const paste = navigator.clipboard && navigator.clipboard.readText && h('button', { class: 'btn ghost', type: 'button', onClick: async () => {
    let t; try { t = await navigator.clipboard.readText(); } catch { input.focus(); return; } // not allowed: by hand, or a long press
    take(t);
  } }, 'הדבקה');
  mount(view, frame(
    h('p', { class: 'who-q' }, oldLink() ? 'הקישור הישן כבר לא בשימוש. עכשיו לכל אחד יש קישור אישי, ואפשר לבקש אותו ממנהל.' : /^#\/schedule\//.test(location.hash) ? 'בדפדפן הזה עוד לא נכנסת. יש סמל של האפליקציה במסך הבית? פותחים משם. אם לא, מבקשים ממנהל קישור אישי.' : standalone() ? 'מקלידים כאן פעם אחת את הקוד האישי, ומעכשיו האפליקציה נפתחת ישר.' : 'נכנסים עם הקוד האישי. הוא מופיע בהודעה עם הקישור ששלח לך מנהל.'),
    h('form', { class: 'card who-form', onSubmit: e => { e.preventDefault(); submit(); } }, input, msg, btn, paste),
    h('button', { class: 'set-link who-nocode', onClick: () => ui.openWhatsApp('', NO_CODE) }, 'אין לי קוד'),
    // came through a link while someone is already signed in here
    me() && h('button', { class: 'set-link', onClick: () => { cleanUrl(); location.reload(); } }, `להישאר בתור ${me().name}`)));
  if (go) submit();
}

// ---------- the icon on an iPhone's home screen ----------
// The app there starts empty and asks for the code once, so the steps come with the code. A small card, never over the shifts.
let fresh = null; // the code of the sign-in that just happened (only until the page is reloaded)
export function welcome(person, code) {
  fresh = code ? { id: person.id, code } : null;
}
const LS_OFF = 'hg2:install:off';
const safari = () => isIOS() && /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios|opt\/|gsa\/|fban|fbav|instagram/i.test(navigator.userAgent);
export function installCard() {
  let off = false; try { off = !!localStorage.getItem(LS_OFF); } catch { /* private mode */ }
  if (off || standalone() || !safari() || store.mode === 'local' || !me()) return null;
  const el = h('div', { class: 'card m-schedule m-team mn-install' },
    h('button', { class: 'mn-install-main', onClick: installSteps }, ui.icon('smartphone', 'mn-install-e'),
      h('span', { class: 'grow' }, h('b', 'שהסידור יהיה תמיד במסך הבית'), h('span', { class: 'muted' }, 'איך מוסיפים? חצי דקה')), ui.icon('left', 'tm-chev')),
    h('button', { class: 'icon-btn mn-tap', 'aria-label': 'לא עכשיו', onClick: () => { try { localStorage.setItem(LS_OFF, '1'); } catch { /* private mode */ } el.remove(); toast('אפשר תמיד דרך ההגדרות'); } }, ui.icon('x')));
  return el;
}
function installSteps() {
  const box = h('div'), m = me();
  const show = code => mount(box, h('div', { class: 'code-big num' }, pretty(code)), h('button', { class: 'btn block', onClick: async () => {
    try { await navigator.clipboard.writeText(pretty(code)); toast('הקוד הועתק', { kind: 'ok' }); } catch { toast('לוחצים לחיצה ארוכה על הקוד כדי להעתיק'); }
  } }, 'העתקת הקוד'));
  const make = async () => {
    mount(box, h('p', { class: 'muted mn-code-wait' }, 'מכינים קוד…'));
    try { const { code } = await store.invite(m.id); fresh = { id: m.id, code }; show(code); } catch { mount(box, h('p', { class: 'muted' }, 'אין כרגע חיבור. הקוד מופיע גם בהודעה עם הקישור.'), h('button', { class: 'btn', onClick: make }, 'לנסות שוב')); }
  };
  modal({ title: 'במסך הבית של האייפון', body: h('div', { class: 'm-schedule mn-install-steps' },
    h('ol', { class: 'steps' },
      h('li', 'לוחצים על ', h('b', 'שיתוף'), ' ', shareIcon(), ' בתחתית המסך (לפעמים הוא בתוך ⋯)'),
      h('li', 'גוללים ובוחרים ', h('b', '"הוספה למסך הבית"')),
      h('li', 'פותחים את האפליקציה מהסמל החדש, ומדביקים פעם אחת את הקוד:')), box),
  actions: [{ label: 'הבנתי', kind: 'primary' }] });
  if (fresh && fresh.id === m.id) show(fresh.code); else make();
}
function shareIcon() {
  const s = h('span', { class: 'mn-share', role: 'img', 'aria-label': 'ריבוע עם חץ למעלה' });
  s.innerHTML = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3m0 0L8 7m4-4 4 4M7 10H5v11h14V10h-2"/></svg>'; // static markup, no data inside
  return s;
}
ctx.installCard = installCard;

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
    const v = await formDialog(first ? 'איך קוראים לך?' : 'מישהו חדש בצוות', [{ key: 'name', label: 'שם', required: true, autofocus: true }], { ok: 'כניסה' });
    if (v) pick(store.put('employees', { name: v.name, role: first ? 'manager' : 'staff', active: true, color: ui.colorFor(v.name), jobs: [] }).id);
  };
  mount(view, frame(h('p', { class: 'who-q' }, 'הדגמה: מי נכנס?'),
    h('div', { class: 'who-grid' }, list.map(e => h('button', { class: 'who-btn', onClick: () => pick(e.id) }, avatar(e.name, e.color), h('span', e.name)))),
    h('button', { class: 'btn ghost', onClick: () => add(!list.length) }, 'מישהו אחר')));
}
