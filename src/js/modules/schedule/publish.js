// Publishing a week is one decision: how the team hears about it. A message each, a picture to the group, or only in the app.
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { buildData, isPub, weekDoc } from './data.js';
import { groupText, livePicture, canShare, saveFile, sharesFiles, snapshot } from './group.js';
import { markPublished, saveNote, weekStatus } from './knows.js';
import { shiftIcon, toNames, withC } from './parts.js';
import { openPersonal } from './personal.js';
import { openPicker } from './shift-sheets.js';
import { dm, plural, weekLabel } from './time.js';
import { canCopy, copyPrev, missing } from './week-copy.js';

const { h, icon, mount, toast, modal } = ui;
// "Is it in the group?" survives the phone closing the app while WhatsApp was in front. (hg2:draft: goes when the person changes, store.js)
const LS = 'hg2:draft:group', HOLD = 12 * 3600e3;
const savedAsk = ws => { try { const a = JSON.parse(localStorage.getItem(LS)); return a && a.ws === ws && Date.now() - a.at < HOLD ? a : null; } catch { return null; } };
const saveAsk = a => { try { a ? localStorage.setItem(LS, JSON.stringify(a)) : localStorage.removeItem(LS); } catch { /* private mode */ } };

function openEmpty(ctx, ws) {
  const alone = ctx.employees().length < 2, last = ui.addDays(ws, 6) < ui.todayISO();
  const row = (sign, title, sub, fn) => h('button', { class: 'pub-opt', onClick: () => { m.close(); fn(); } },
    icon(sign, 'pub-opt-e'), h('span', { class: 'pub-opt-m' }, h('b', title), h('small', sub)), icon('left', 'pub-go'));
  const people = row('user-plus', 'הוספת אנשים לצוות', 'שם וטלפון', () => (ctx.addTeam ? ctx.addTeam() : ctx.editEmployee(null)));
  const m = modal({
    title: 'השבוע עוד ריק',
    body: h('div', { class: 'm-schedule' },
      h('p', { class: 'pub-line' }, last ? 'השבוע הזה כבר מאחורינו, ולא היו בו שיבוצים.' : alone ? 'קודם מוסיפים את הצוות, ואז משבצים.' : 'אין עדיין מה לפרסם. איך מתחילים?'),
      last ? null : h('div', { class: 'pub-opts' },
        alone ? people : null,
        alone ? null : row('sparkles', 'שיבוץ אוטומטי', 'ממלא את השבוע לפי האילוצים, ומראה לפני ששומרים', () => openAuto(ctx, ws)),
        canCopy(ctx, ws) ? row('copy', 'העתקה מהשבוע הקודם', 'אותם אנשים באותן משמרות', () => copyPrev(ctx, ws)) : null,
        alone ? null : people)),
  });
}

export function openPublish(ctx, ws, { how: first } = {}) {
  const st0 = weekStatus(ctx, ws);
  if (!buildData(ctx, ws).week.some(a => ctx.employees().some(e => e.id === a.empId)) && !st0.waiting.length) { openEmpty(ctx, ws); return; }
  let how = first || (st0.over ? 'app' : 'each'), asking = null, holes = false, busy = false, base = (weekDoc(ctx, ws) || {}).note || '';
  const files = sharesFiles();
  const note = h('textarea', { rows: 1, maxLength: 600, 'aria-label': 'הודעה לצוות', placeholder: 'לא חובה. למשל: ביום שישי סוגרים ב-15:00' });
  const grow = () => { note.style.height = 'auto'; note.style.height = Math.min(160, note.scrollHeight + 3) + 'px'; };
  note.value = base;
  const text = () => note.value.trim();
  const pic = livePicture(ctx, ws, { note: text });
  const top = h('div'), opts = h('div', { class: 'pub-opts', role: 'radiogroup', 'aria-label': 'איך מספרים לצוות?' }), more = h('div'), ask = h('div', { class: 'pub-ask', hidden: true });
  const main = h('div', top,
    h('label', { class: 'field pub-note' }, h('span', { class: 'field-label' }, 'הודעה לצוות'), note),
    h('div', { class: 'pub-q' }, 'איך מספרים לצוות?'), opts, more);

  // who hears it personally: after a change only whoever it touches, otherwise everybody
  const target = () => {
    const s = weekStatus(ctx, ws), part = (s.changed.length || s.heard) && s.waiting.length && s.waiting.length < s.total;
    return { s, only: part ? s.waiting.map(r => r.e.id) : null };
  };
  const status = () => {
    const D = buildData(ctx, ws), miss = missing(ctx, ws, D), n = miss.reduce((a, x) => a + x.n, 0), count = D.week.filter(a => D.activeIds.has(a.empId)).length;
    if (!n) holes = false;
    const { s } = target(), diff = s.changed.filter(r => r.state === 'changed'), fresh = s.published ? s.fresh : [];
    mount(top,
      h('div', { class: 'pub-stat' }, h('span', plural(count, 'שיבוץ אחד', 'שיבוצים')), ' · ',
        n ? h('button', { class: 'pub-miss', 'aria-expanded': holes ? 'true' : 'false', onClick: () => { holes = !holes; status(); } }, n === 1 ? 'חסר 1' : `חסרים ${n}`, icon(holes ? 'up' : 'down')) : h('span', { class: 'pub-full' }, 'הכול מאויש')),
      holes ? h('div', { class: 'pub-holes' }, D.days.filter(d => miss.some(x => x.date === d)).map(d => h('div', { class: 'pub-hole-day' },
        h('span', { class: 'pub-hole-d' }, ui.DAYS[ui.dayOfWeek(d)], ' ', h('span', { class: 'num' }, dm(d))),
        h('div', { class: 'pub-hole-s' }, miss.filter(x => x.date === d).map(x => withC(h('button', { class: 'pub-hole', onClick: () => { keepNote(); m.close(); openPicker(ctx, d, x.st); } }, shiftIcon(x.st), x.st.name, h('b', { class: 'num' }, x.n === 1 ? 'חסר 1' : `חסרים ${x.n}`)), x.st.color)))))) : null,
      s.published && diff.length ? h('div', { class: 'pub-news' }, `השתנה ${toNames(D, diff)}`) : null,
      s.published && s.heard && fresh.length ? h('div', { class: 'pub-news soft' }, `עוד לא נשלח ${toNames(D, fresh)}`) : null,
      s.published && s.total && !s.waiting.length && !s.over ? h('div', { class: 'pub-news ok' }, 'כולם כבר מעודכנים') : null,
      s.over ? h('div', { class: 'pub-news soft' }, 'השבוע הזה כבר נגמר') : null);
  };
  const pick = v => { if (how === v) return; how = v; ui.haptic(6); choices(); };
  const choices = () => {
    const { s, only } = target(), rows = only ? s.rows.filter(r => only.includes(r.e.id)) : [], pub = s.published;
    const opt = (v, sign, title, sub, tag) => h('button', { class: 'pub-opt' + (how === v ? ' on' : ''), role: 'radio', 'aria-checked': how === v ? 'true' : 'false', dataset: { how: v }, onClick: () => pick(v) },
      icon(sign, 'pub-opt-e'), h('span', { class: 'pub-opt-m' }, h('b', title, tag ? h('span', { class: 'pub-tag' }, tag) : null), h('small', sub)), h('span', { class: 'pub-dot', 'aria-hidden': 'true' }));
    const had = opts.contains(document.activeElement);
    mount(opts,
      only ? opt('each', 'message', `עדכון אישי ${toNames(buildData(ctx, ws), rows)}`, 'רק למי שעוד לא יודע, בווצאפ', 'מומלץ')
        : opt('each', 'message', 'הודעה אישית לכל אחד', 'בווצאפ, עם המשמרות של כל אחד', s.waiting.length ? 'מומלץ' : null),
      opt('group', 'image', 'תמונה לקבוצה', 'כל השבוע בתמונה אחת, לקבוצת הווצאפ'),
      opt('app', 'smartphone', 'רק באפליקציה', pub ? 'שומרים את ההודעה, בלי לשלוח כלום' : 'הצוות יראה כשייכנס. בלי לשלוח כלום'));
    if (had) opts.querySelector('.on').focus({ preventScroll: true });
    if (how === 'group' && !more.firstChild) mount(more, h('div', { class: 'pub-group' }, pic.el,
      h('button', { class: 'pub-link', onClick: () => { ui.openWhatsApp('', groupText(ctx, ws, text())); sentAs('text'); } }, 'לשלוח כטקסט במקום תמונה')));
    more.hidden = how !== 'group';
    buttons();
  };
  const buttons = () => {
    mainBtn.textContent = asking ? 'נשלח' : how === 'each' ? 'המשך לשליחה' : how === 'group' ? (files ? 'שליחת התמונה' : 'שמירת התמונה') : isPub(ctx, ws) ? 'שמירה' : 'פרסום';
    backBtn.hidden = !asking;
  };
  const keepNote = () => { if (text() !== base) { saveNote(ctx, ws, text()); base = text(); } };

  // ---------- the group ----------
  // The person says it went out, or the share sheet did. If a colleague changed the schedule in those moments, the group saw
  // something else: then it is published, but nobody counts as told.
  const wentOut = ({ snap, note: n }) => {
    const same = snap === snapshot(ctx, ws);
    saveAsk(null);
    markPublished(ctx, ws, { group: same, note: n });
    ui.haptic(20);
    toast(same ? 'הסידור פורסם ונשלח לקבוצה' : 'הסידור השתנה בזמן השליחה. כדאי לשלוח שוב', same ? { kind: 'ok' } : { kind: 'warn', ms: 6000 });
  };
  const sentAs = (kind, was) => {
    asking = was || { ws, kind, snap: snapshot(ctx, ws), note: text(), at: Date.now() }; saveAsk(asking);
    mount(ask, h('div', { class: 'pub-ask-e' }, icon(kind === 'text' ? 'message' : 'image')), h('b', 'זה כבר בקבוצה?'),
      h('p', { class: 'muted' }, kind === 'text' ? 'בווצאפ בוחרים את הקבוצה ושולחים. אחרי שנשלח, מסמנים כאן והסידור מתפרסם.' : 'התמונה נשמרה במכשיר. שולחים אותה לקבוצה, ואז מסמנים כאן והסידור מתפרסם.'));
    main.hidden = true; ask.hidden = false; buttons();
  };
  const notYet = () => { asking = null; saveAsk(null); main.hidden = false; ask.hidden = true; choices(); };
  const sendPicture = async () => {
    if (pic.failed()) pic.stale(0);
    const f = pic.now() || await pic.ready(); // ready long before the tap, unless something changed just now
    if (!f) { toast('התמונה לא מוכנה. אפשר לנסות שוב', { kind: 'warn' }); return false; }
    const sent = { snap: f.snap, note: text() };
    if (canShare([f])) {
      try { await navigator.share({ files: [f] }); wentOut(sent); return true; } catch (e) {
        if (e && e.name === 'AbortError') return false; // changed their mind: nothing was published
        if (e && e.name === 'NotAllowedError') { toast('התמונה מוכנה. עוד לחיצה אחת'); return false; }
        if (e && e.name === 'InvalidStateError') return false; // the share sheet is already open
      }
    }
    saveFile(f); sentAs('file'); return false;
  };
  const go = async () => {
    if (asking) { wentOut(asking); return true; }
    if (how === 'each') {
      keepNote();
      if (!isPub(ctx, ws) && !weekStatus(ctx, ws).waiting.length) { // back from being a draft, and nothing changed for anybody
        markPublished(ctx, ws); ui.haptic(20); toast('הסידור פורסם. כולם כבר יודעים', { kind: 'ok' }); return true;
      }
      const { only } = target(); // as it is now: a new note is news for everybody
      m.close(); openPersonal(ctx, ws, only ? { only } : {});
      return true;
    }
    if (how === 'group') { if (busy) return false; busy = true; try { return await sendPicture(); } finally { busy = false; } }
    const was = isPub(ctx, ws);
    markPublished(ctx, ws, { how: 'app', ...(text() === base ? {} : { note: text() }) }); ui.haptic(20);
    toast(was ? 'נשמר' : 'הסידור פורסם. רואים אותו באפליקציה', { kind: 'ok' });
    return true;
  };

  const syncNote = () => { // a colleague's note, unless one is being written here
    const now = (weekDoc(ctx, ws) || {}).note || '';
    if (now !== base && text() === base && document.activeElement !== note) { note.value = now; grow(); pic.stale(); }
    if (text() === now) base = now;
  };
  const repaint = () => { syncNote(); status(); if (!asking) choices(); };
  note.addEventListener('input', () => { grow(); pic.stale(500); });
  note.addEventListener('blur', syncNote);
  const off = ctx.store.on(['assign', 'employees', 'shiftTypes', 'weeks', 'avail'], repaint);
  const m = modal({
    title: `${isPub(ctx, ws) ? 'שליחת הסידור' : 'פרסום הסידור'}${weekLabel(ws) ? ` · ${weekLabel(ws)}` : ''}`,
    body: h('div', { class: 'm-schedule sch-pub pub' }, main, ask),
    onClose: () => { off(); pic.close(); },
    actions: [{ label: 'עוד לא', kind: 'ghost', onClick: () => { notYet(); return false; } }, { label: 'המשך', kind: 'primary', onClick: go }],
  });
  const [backBtn, mainBtn] = m.el.querySelectorAll('.modal-actions .btn');
  status(); choices(); requestAnimationFrame(grow);
  const open = savedAsk(ws);
  if (open) { how = 'group'; choices(); sentAs(open.kind, open); }
}
