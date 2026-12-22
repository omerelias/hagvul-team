// Everyone gets their own shifts on WhatsApp. WhatsApp has no free way to send to many people by itself, so it is a
// guided run: one card, one tap a person, and on coming back "was it sent?". Only a yes counts as told (knows.js).
import * as ui from '../../ui/index.js';
import { openAuto } from './auto.js';
import { buildData, getTypes, isPub, weekDoc } from './data.js';
import { iKnow, markPublished, markTold, restoreTold, toldNow, weekStatus } from './knows.js';
import { shortNames, smAvatar } from './parts.js';
import { ahead, countText, howText, personalText, preview, squares, words } from './personal-text.js';
import { firstName, plural } from './time.js';

const { h, icon, mount, modal, toast, empty, avatar } = ui;
const ORDER = { changed: 0, note: 1, new: 2, group: 3, told: 4, seen: 5 };

// The open question survives the phone closing the app while WhatsApp was in front.
// (hg2:draft: goes when the person changes, store.js)
const LS = 'hg2:draft:asked', HOLD = 12 * 3600e3;
const savedAsk = ws => { try { const a = JSON.parse(localStorage.getItem(LS)); return a && a.ws === ws && Date.now() - a.at < HOLD ? a : null; } catch { return null; } };
const saveAsk = a => { try { a ? localStorage.setItem(LS, JSON.stringify(a)) : localStorage.removeItem(LS); } catch { /* private mode */ } };

export function openPersonal(ctx, ws, { only } = {}) {
  const body = h('div', { class: 'm-schedule send-run' });
  const typed = new Map(), before = new Map(); // half-typed numbers; what was written before a "yes", for "not sent after all"
  const draft = !isPub(ctx, ws);
  let scope = only && only.length ? new Set(only) : null;
  let picked = null, later = [], ask = savedAsk(ws), showMsg = false, showKnown = false, phoneOf = null, inApp = null;
  let m = null, drawn = '', lastCard = '', waitBlur = false, timer = 0, sent = false, renewing = Promise.resolve();
  const short = id => shortNames(buildData(ctx, ws))[id] || firstName((ctx.store.get('employees', id) || {}).name);

  const status = () => {
    const s = weekStatus(ctx, ws), inScope = r => !scope || scope.has(r.e.id);
    const rows = s.rows.filter(inScope).sort((a, b) => ORDER[a.state] - ORDER[b.state] || a.e.name.localeCompare(b.e.name, 'he'));
    const waiting = rows.filter(r => r.waiting), reach = r => ui.phoneOk(r.e.phone);
    const turn = r => later.indexOf(r.e.id); // skipped people go to the end, in the order they were skipped
    return { ...s, all: s.rows, rows, waiting, queue: waiting.filter(reach).sort((a, b) => turn(a) - turn(b)), noPhone: waiting.filter(r => !reach(r)), more: s.waiting.filter(r => !inScope(r)).length };
  };
  const row = id => weekStatus(ctx, ws).rows.find(r => r.e.id === id); // as it is now, not as it was drawn
  // a way in goes only to the person's own number, and never to a manager: it opens everything they may see
  const away = e => !!inApp && !inApp.has(e.id);
  const invite = (e, bare) => (!bare && away(e) && e.role !== 'manager' && ui.phoneOk(e.phone) ? ctx.invites.link(e.id, 'schedule/week/' + ws) : null);
  const text = (r, bare) => personalText(ctx, ws, r, invite(r.e, bare));
  const prepare = ids => renewing.then(() => ctx.invites.prepare(ids)).then(() => { if (showMsg) refresh(true); }, () => {}); // only an open message shows it

  // ---------- what a tap does ----------
  // our own taps redraw at once (a half-typed number is kept in `typed`); up = back to the card
  const act = (fn, up = true) => () => { const f = document.activeElement; if (f && body.contains(f)) f.blur(); fn(); paint(); if (up) body.parentElement.scrollTop = 0; };
  const open = (id, bare) => {
    const r = row(id); if (!r) return;
    ui.openWhatsApp(bare ? '' : r.e.phone, text(r, bare)); // first of all: iPhones only allow it straight from the tap
    if (!isPub(ctx, ws)) markPublished(ctx, ws); // the link in the message has to show something
    const at = Date.now(); // a "got it" pressed from here on is newer than this message
    ask = { ws, id, at, said: { mark: r.mark, note: (weekDoc(ctx, ws) || {}).note, at }, again: !r.waiting, ready: false };
    saveAsk(ask);
    clearTimeout(timer); timer = setTimeout(() => { back(); }, 1300); // on a computer nobody "comes back"
  };
  const back = () => { if (ask && !ask.ready && !document.hidden && body.isConnected) { ask.ready = true; paint(); } };
  const settle = () => { ask = null; saveAsk(null); picked = null; showMsg = false; };
  const told = (id, said) => {
    const r = row(id), same = r && said && r.state === 'seen' && r.mark === said.mark; // "got it" says more than "sent"
    if (r && !same) { before.set(id, toldNow(ctx, ws, id)); markTold(ctx, ws, id, said); }
    sent = true; iKnow(ctx, ws); later = later.filter(x => x !== id); settle(); ui.haptic(12);
    if (r && !row(id)) toast(`סומן שנשלח ל${short(id)}`, { ms: 6000, action: 'ביטול', onAction: () => { notSent(id); refresh(true); } }); // no shifts any more: not in the list either
  };
  const notSent = id => { restoreTold(ctx, ws, id, before.get(id)); before.delete(id); pick(id); };
  const pick = id => { picked = id; later = later.filter(x => x !== id); showMsg = false; phoneOf = null; if (inApp && !inApp.has(id)) prepare([id]); };
  const skip = id => { later = [...later.filter(x => x !== id), id]; picked = null; showMsg = false; };

  // ---------- pieces ----------
  const phoneBox = r => {
    const e = r.e, err = h('p', { class: 'send-err', role: 'alert' });
    const inp = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', placeholder: '050-0000000', autocomplete: 'off', 'aria-label': `הטלפון של ${e.name}` });
    inp.value = typed.has(e.id) ? typed.get(e.id) : e.phone || '';
    inp.addEventListener('input', () => { typed.set(e.id, inp.value); err.textContent = ''; inp.classList.remove('bad'); });
    const save = () => {
      const v = inp.value.trim();
      if (!ui.phoneOk(v)) { err.textContent = v ? 'המספר לא נראה שלם' : 'צריך מספר טלפון'; inp.classList.add('bad'); inp.focus(); return; }
      act(() => {
        const was = e.phone; ctx.store.update('employees', e.id, { phone: v }); typed.delete(e.id);
        if (ctx.invites) renewing = ctx.invites.renew(e.id, was, v).then(gone => { if (gone && inApp) inApp.delete(e.id); }); // the old number may be a stranger's
        pick(e.id);
      })();
    };
    inp.addEventListener('keydown', ev => { if (ev.key === 'Enter') save(); });
    return h('div', { class: 'send-phone' }, h('div', { class: 'send-phone-row' }, inp, h('button', { class: 'btn primary', onClick: save }, 'שמירה')), err);
  };
  const contact = r => h('button', { class: 'btn ghost block send-contact', onClick: act(() => open(r.e.id, true)) }, 'לבחור איש קשר בווצאפ');
  const link = (label, fn, attrs) => h('button', { class: 'send-link', onClick: fn, ...attrs }, label);
  const who = (r, sub) => [smAvatar(r.e.name, r.e.color), h('span', { class: 'send-who' }, h('b', r.e.name), h('small', sub))];

  const personCard = (r, s) => {
    const e = r.e, id = e.id, name = short(id), asking = ask && ask.id === id, left = ahead(r.list);
    const others = s.waiting.filter(x => x.e.id !== id).length, reach = ui.phoneOk(e.phone), editing = !asking && (!reach || phoneOf === id);
    const el = h('section', { class: 'send-card' + (lastCard === id || !drawn ? '' : ' in'), dataset: { emp: id }, 'aria-label': e.name },
      h('div', { class: 'send-top' }, avatar(e.name, e.color),
        h('div', { class: 'grow' }, h('div', { class: 'send-name' }, h('b', e.name)),
          h('div', { class: 'send-count' }, left.length ? countText(left) : r.list.length ? 'כל המשמרות כבר היו' : 'בלי משמרות בשבוע הזה', away(e) && [' · ', h('span', 'עוד לא באפליקציה')]))),
      squares(ws, r),
      // the words and the question share one place, so the button under them never moves
      h('div', { class: 'send-say' + (asking && ask.ready ? ' asking' : '') }, h('p', { class: r.state === 'changed' ? 'chg' : '' }, !reach && !asking ? 'חסר מספר טלפון. כותבים אותו כאן פעם אחת, והוא נשמר.' : words(r)),
        h('p', { class: 'send-q', role: 'status' }, asking && ask.ready ? `נשלח ל${name}?` : '')),
      editing ? [phoneBox(r), !reach && contact(r)]
        : asking && ask.ready ? h('button', { class: 'btn primary big send-yes', onClick: act(() => told(id, ask.said)) }, others ? 'כן, לבא בתור' : 'כן, נשלח')
          : h('button', { class: 'btn wa big send-go', disabled: !!asking, onClick: act(() => open(id)) }, asking ? 'פותחים את ווצאפ…' : `לפתוח בווצאפ ל${name}`),
      h('div', { class: 'send-links' },
        asking ? ask.ready && link('עוד לא', act(() => { const again = ask.again; settle(); if (r.waiting || again) picked = id; }))
          : [link(showMsg ? 'להסתיר' : 'לראות את ההודעה', act(() => { showMsg = !showMsg; }, false), { 'aria-expanded': String(showMsg) }),
            r.waiting && r.state !== 'new' && link('כבר אמרתי', act(() => told(id))),
            (others > 0 || !r.waiting) && link('לדלג', act(() => skip(id)))]),
      showMsg && !asking && h('div', { class: 'send-see' }, preview(text(r, !reach)),
        reach && phoneOf !== id && h('p', { class: 'send-to' }, 'נשלח אל ', h('span', { class: 'num' }, e.phone), link('לתקן את המספר', act(() => { phoneOf = id; })))));
    lastCard = id;
    return el;
  };
  const doneCard = s => {
    lastCard = '';
    const names = scope && ctx.employees().filter(e => scope.has(e.id)).map(e => short(e.id));
    return h('section', { class: 'send-card send-done' }, h('div', { class: 'send-done-e' }, icon('ok')),
      s.more ? [h('h4', names.length < 5 ? `זהו, העדכון אצל ${names.join(', ').replace(/, ([^,]*)$/, ' ו$1')} ` : 'זהו, העדכון הגיע'),
        h('button', { class: 'btn wa big', onClick: act(() => { scope = null; }) }, `להמשיך לעוד ${plural(s.more, 'מישהו שמחכה', 'שמחכים')}`)]
        : !isPub(ctx, ws) ? [h('h4', 'כולם כבר יודעים'), h('p', { class: 'muted' }, 'אבל השבוע עוד טיוטה, והצוות לא רואה אותו באפליקציה.'), h('button', { class: 'btn primary big', onClick: act(() => markPublished(ctx, ws)) }, 'פרסום')]
        : [h('h4', 'כולם יודעים'), h('p', { class: 'muted' }, 'אם משהו ישתנה, רק מי שזה נוגע לו יופיע כאן.')]);
  };
  const groups = (s, cur) => {
    const wait = s.queue.filter(r => r !== cur), miss = s.noPhone.filter(r => r !== cur), known = s.rows.filter(r => !r.waiting && r !== cur);
    const busy = !!ask; // the open question comes first
    return [
      wait.length > 0 && h('section', { class: 'send-g' + (busy ? ' busy' : '') }, h('h4', `מחכים (${wait.length})`), wait.map(r => h('button', { class: 'send-p', disabled: busy, dataset: { emp: r.e.id }, onClick: act(() => pick(r.e.id)) },
        who(r, r.state !== 'changed' && ahead(r.list).length ? countText(ahead(r.list)) : words(r)), r.state !== 'new' && h('span', { class: 'send-new' }, r.state === 'note' ? 'הודעה לצוות חדשה' : 'השתנה'), icon('left', 'send-chev')))),
      miss.length > 0 && h('section', { class: 'send-g send-miss' + (busy ? ' busy' : '') }, h('h4', `חסר טלפון (${miss.length})`), miss.map(r => {
        const on = phoneOf === r.e.id;
        return h('div', { dataset: { emp: r.e.id } }, h('button', { class: 'send-p', disabled: busy, 'aria-expanded': String(on), onClick: () => {
          act(() => { phoneOf = on ? null : r.e.id; }, false)(); const i = body.querySelector('.send-miss input'); if (i) i.focus();
        } }, who(r, r.e.phone ? 'המספר לא שלם' : words(r)), h('span', { class: 'send-add' }, on ? 'סגירה' : r.e.phone ? 'לתקן' : '+ טלפון')), on && [phoneBox(r), contact(r)]);
      })),
      known.length > 0 && h('section', { class: 'send-g send-known' }, h('button', { class: 'send-fold', 'aria-expanded': String(showKnown), onClick: act(() => { showKnown = !showKnown; }, false) }, h('h4', `כבר יודעים (${known.length})`), icon('down', 'send-chev' + (showKnown ? ' on' : ''))),
        showKnown && known.map(r => h('div', { class: 'send-p', dataset: { emp: r.e.id } }, who(r, [howText(r), r.known && r.known.at ? ` · ${ui.relTime(r.known.at)}` : '']),
          !busy && h('span', { class: 'send-acts' }, link('לשלוח שוב', act(() => pick(r.e.id))), r.state === 'told' && r.known.by === 'told' && link('לא נשלח', act(() => notSent(r.e.id))))))),
    ];
  };

  // ---------- drawing ----------
  const paint = () => {
    const s = status(), y = body.parentElement ? body.parentElement.scrollTop : 0;
    if (!s.all.length && !sent || s.over) mount(body, s.over ? empty('calendar-check', 'השבוע הזה כבר מאחורינו, אין למי להזכיר.') : nobody());
    else {
      const find = id => id && s.rows.find(r => r.e.id === id);
      let cur = ask && find(ask.id);
      if (ask && !(cur && (cur.waiting || ask.again))) { if (cur || !scope) saveAsk(null); ask = null; cur = null; } // somebody else took care of it
      cur = cur || find(picked) || s.queue[0] || s.noPhone[0];
      const idle = ctx.employees().filter(e => e.id !== (ctx.me() || {}).id && !s.all.some(r => r.e.id === e.id));
      mount(body,
        s.total > 0 && h('div', { class: 'send-bar' }, h('span', `${s.heard} מתוך ${s.total} כבר יודעים`), h('div', { class: 'sch-bar', 'aria-hidden': 'true' }, h('i', { style: { width: s.heard / s.total * 100 + '%' } }))),
        draft && (cur || isPub(ctx, ws)) && h('p', { class: 'send-draft' + (isPub(ctx, ws) ? ' ok' : '') }, isPub(ctx, ws) ? 'הסידור פורסם, רואים אותו גם באפליקציה' : 'עוד טיוטה. ההודעה הראשונה גם מפרסמת'),
        cur ? personCard(cur, s) : doneCard(s), groups(s, cur),
        scope && s.more && cur ? h('button', { class: 'send-link send-all', onClick: act(() => { scope = null; }) }, `עוד ${plural(s.more, 'מישהו מחכה', 'מחכים')} · להציג את כולם`) : null,
        idle.length > 0 && !scope ? h('p', { class: 'muted send-idle' }, `בלי משמרות בשבוע הזה: ${idle.map(e => short(e.id)).join(', ')}`) : null);
    }
    if (body.parentElement) body.parentElement.scrollTop = y;
    const b = m && m.el.querySelector('.modal-actions .btn'), done = !s.waiting.length;
    if (b) { b.textContent = done ? 'סיום' : 'להמשיך אחר כך'; b.className = 'btn ' + (done ? 'primary' : 'ghost'); }
    drawn = look(s);
  };
  const nobody = () => {
    const go = fn => () => { m.close(); fn(); }, team = ctx.employees().length > 1;
    return empty('users', team ? 'אף אחד מהצוות עוד לא משובץ בשבוע הזה, אז אין עדיין מה לשלוח.' : 'עוד אין אנשים בצוות. מוסיפים אותם פעם אחת, וכל שבוע שולחים מכאן לכל אחד את הסידור.', h('div', { class: 'send-empty' },
      ctx.addTeam && h('button', { class: 'btn big ' + (team ? 'ghost' : 'primary'), onClick: go(() => ctx.addTeam()) }, 'להוסיף אנשים לצוות'),
      team && getTypes(ctx).length > 0 && h('button', { class: 'btn gold big', onClick: go(() => openAuto(ctx, ws)) }, 'שיבוץ אוטומטי')));
  };
  // Everything on the screen that comes from the data. The server's echo of our own change is no reason to redraw under a finger.
  const look = s => JSON.stringify([isPub(ctx, ws), (weekDoc(ctx, ws) || {}).note, s.over, s.more, s.all.map(r => [r.e.id, r.e.name, r.e.phone, r.e.color, r.e.role, r.state, r.mark, r.diff, r.known && r.known.at]), ctx.employees().length]);
  const refresh = force => {
    if (!body.isConnected || !force && look(status()) === drawn) return;
    // someone is typing a number: redrawing would close the keyboard, so it waits until they are done
    const f = document.activeElement;
    if (f && f.tagName === 'INPUT' && body.contains(f)) {
      if (!waitBlur) { waitBlur = true; f.addEventListener('blur', () => setTimeout(() => { waitBlur = false; refresh(force); }, 250), { once: true }); }
      return;
    }
    paint();
  };

  if (ask) ask.ready = true;
  if (scope && !status().rows.length) scope = null; // nobody of these has anything to hear
  if (scope && !status().waiting.length) picked = only.find(row) || null; // asked for by name: also when they already know
  const off = ctx.store.on(['weeks', 'assign', 'employees', 'shiftTypes', 'avail'], () => refresh());
  document.addEventListener('visibilitychange', back); window.addEventListener('pageshow', back);
  m = modal({ title: 'שליחה לכל אחד', body, actions: [{ label: 'סיום' }], onClose: () => { off(); clearTimeout(timer); document.removeEventListener('visibilitychange', back); window.removeEventListener('pageshow', back); } });
  paint();
  // who still needs a way into the app: prepared while the first message is being read, never in the way
  if (ctx.invites) ctx.invites.connected().then(set => {
    if (!set || !body.isConnected) return;
    inApp = set; refresh(true);
    const s = status(), ids = [...s.queue, ...s.noPhone].map(r => r.e.id).filter(id => !set.has(id));
    if (ids.length) prepare(ids);
  }).catch(() => {});
}
