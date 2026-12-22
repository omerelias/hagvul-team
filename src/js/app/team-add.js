// "הצוות": adding several people at once, and completing the phones that are missing.
// Typed row by row, pasted as a list, or picked from the phone's contacts; everything is saved together.
import store from '../core/store.js';
import * as ui from '../ui/index.js';
import { ctx, isManager, employees } from './context.js';
import { bestPhone, cleanName, nicePhone, parsePeople, review } from './team-parse.js';
const { h, mount, toast, modal, avatar } = ui;

let draft = null; // what was typed and not saved: closing the sheet by accident loses nothing
store.on('status', () => { if (store.status === 'signed-out') draft = null; });

const about = r => r.kind === 'nameless' ? 'חסר שם' : r.kind === 'twice' ? 'מופיע כאן פעמיים'
  : r.kind === 'known' ? (r.warn === 'differs' ? `${r.e.name}: כבר בצוות, עם מספר אחר` : r.e.name === r.name ? 'כבר בצוות' : `כבר בצוות: ${r.e.name}`)
    : r.warn === 'short' ? 'המספר לא נראה שלם' : r.warn === 'taken' ? `אותו מספר כמו של ${r.other}`
      : r.kind === 'fill' ? `${r.e.name === r.name ? 'כבר' : r.e.name + ' כבר'} בצוות, נשלים את הטלפון` : '';
const tone = r => (r.kind === 'nameless' || r.kind === 'twice' || r.warn ? 'warn' : r.kind === 'fill' ? 'ok' : '');

// back = opened from another sheet: finishing returns there instead of offering the next step
export function addTeam({ back = false } = {}) {
  if (!isManager()) return;
  const d = draft || { rows: [{ name: '', phone: '' }, { name: '', phone: '' }], text: '', paste: false, phones: {} };
  let saved = false;
  const lines = []; // the rows on screen: {row, name, phone, note}
  const lacking = employees().filter(e => !ui.phoneOk(e.phone));
  // the team as it will be with the phones typed above, as it is known right now
  const team = () => employees().map(e => (d.phones[e.id] && !ui.phoneOk(e.phone) ? { ...e, phone: d.phones[e.id] } : e));
  const read = () => {
    const typed = d.rows.filter(r => r.name.trim() || r.phone.trim()), pasted = d.paste ? parsePeople(d.text) : [];
    const all = review([...typed, ...pasted], team());
    return { typed, all, pasted: all.slice(typed.length) };
  };

  const input = (row, key, attrs) => {
    const el = h('input', { autocomplete: 'off', enterkeyhint: 'next', ...attrs, value: row[key],
      onInput: () => { row[key] = el.value; row.calm = false; if (row === d.rows[d.rows.length - 1] && el.value.trim()) addRow(); refresh(); },
      onBlur: () => { row.calm = true; refresh(); },
      onPaste: ev => { // a whole list, or a contact, pasted into one field
        const text = (ev.clipboardData || { getData: () => '' }).getData('text'), list = parsePeople(text);
        if (list.length > 1) { ev.preventDefault(); d.text = [d.text.trim(), text].filter(Boolean).join('\n'); openPaste(); }
        else if (list.length && list[0].name && list[0].phone) { ev.preventDefault(); fill(row, list[0]); }
      } });
    return el;
  };
  const rowsEl = h('div', { class: 'tm-rows' });
  function addRow(row) {
    if (!row) d.rows.push(row = { name: '', phone: '' });
    const L = { row, note: h('small', { class: 'tm-note' }) };
    L.name = input(row, 'name', { type: 'text', placeholder: 'שם', 'aria-label': 'שם', autocapitalize: 'words', maxlength: 40 });
    L.phone = input(row, 'phone', { type: 'tel', inputmode: 'tel', dir: 'ltr', placeholder: '050-0000000', 'aria-label': 'טלפון' });
    L.name.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); L.phone.focus(); } });
    L.phone.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); if (L === lines[lines.length - 1]) addRow(); lines[lines.indexOf(L) + 1].name.focus(); } });
    lines.push(L);
    rowsEl.append(h('div', { class: 'tm-row' }, L.name, L.phone, L.note));
  }
  function fill(row, p) { // puts a person into this row, or into the first empty one
    const L = lines.find(x => (row ? x.row === row : !x.row.name.trim() && !x.row.phone.trim()));
    if (!L) { addRow(); return fill(null, p); }
    Object.assign(L.row, { name: p.name, phone: p.phone, calm: true }); L.name.value = p.name; L.phone.value = p.phone;
    if (L === lines[lines.length - 1]) addRow();
    refresh();
  }
  const pasteBox = h('textarea', { rows: 4, placeholder: 'אבי 050-1112233\nנועה 052-4445566\nטל', 'aria-label': 'רשימה להדבקה', onInput: () => { d.text = pasteBox.value; refresh(); } });
  const found = h('div', { class: 'tm-found', 'aria-live': 'polite' });
  const pasteEl = h('div', { class: 'tm-paste' }, h('div', { class: 'tm-k' }, 'רשימה מווצאפ, מפתק או מאנשי הקשר'),
    h('p', { class: 'muted' }, 'כל אחד בשורה, עם טלפון או בלי. הסדר לא חשוב.'), pasteBox, found);
  const pasteBtn = h('button', { class: 'btn ghost', onClick: () => { openPaste(); pasteBox.focus(); } }, '📋 הדבקת רשימה');
  function openPaste() { d.paste = true; pasteBox.value = d.text; refresh(); pasteEl.scrollIntoView({ block: 'nearest' }); }
  // only some phones can (Android); it has to be asked for inside the tap
  const contactsBtn = navigator.contacts && navigator.contacts.select && h('button', { class: 'btn ghost', onClick: async () => {
    let list = [];
    try { list = await navigator.contacts.select(['name', 'tel'], { multiple: true }); } catch { /* closed without choosing */ }
    for (const c of list || []) fill(null, { name: cleanName((c.name || [])[0]), phone: nicePhone(bestPhone(c.tel || [])) });
  } }, '👥 מאנשי הקשר');

  const missEl = lacking.length ? h('div', { class: 'tm-miss' }, h('div', { class: 'tm-k' }, `כבר בצוות, חסר טלפון · ${lacking.length}`), lacking.map(e => {
    const note = h('small', { class: 'tm-note' });
    const inp = h('input', { type: 'tel', inputmode: 'tel', dir: 'ltr', autocomplete: 'off', enterkeyhint: 'next', placeholder: '050-0000000', 'aria-label': `הטלפון של ${e.name}`, value: d.phones[e.id] ?? e.phone ?? '',
      onInput: () => { d.phones[e.id] = inp.value; note.textContent = ''; refresh(); },
      onBlur: () => { const n = ui.normPhone(inp.value), o = n && employees().find(x => x.id !== e.id && ui.normPhone(x.phone) === n);
        note.className = 'tm-note warn'; note.textContent = !n ? '' : !ui.phoneOk(inp.value) ? 'המספר לא נראה שלם' : o ? `אותו מספר כמו של ${o.name}` : ''; },
      onKeydown: ev => { if (ev.key === 'Enter') { ev.preventDefault(); const all = [...body.querySelectorAll('input')]; all[all.indexOf(inp) + 1].focus(); } } });
    return h('div', { class: 'tm-row' }, h('div', { class: 'tm-who' }, avatar(e.name, e.color), h('b', e.name)), inp, note);
  })) : null;

  const body = h('div', { class: 'm-team tm-add' }, missEl,
    h('div', { class: 'tm-k' }, 'אנשים חדשים'), rowsEl,
    h('div', { class: 'row wrap tm-more' }, pasteBtn, contactsBtn || null), pasteEl);
  d.rows.forEach(addRow); pasteBox.value = d.text;

  const phonesToSave = () => lacking.map(e => [store.get('employees', e.id), nicePhone(d.phones[e.id] || '')])
    .filter(([e, p]) => e && p && !ui.phoneOk(e.phone) && p !== e.phone); // completed by a colleague meanwhile? theirs stays
  function refresh() {
    const { typed, all, pasted } = read();
    for (const L of lines) {
      const r = all[typed.indexOf(L.row)], show = r && (L.row.calm || r.kind === 'fill' || r.kind === 'known');
      L.note.textContent = show ? about(r) : ''; L.note.className = 'tm-note ' + (show ? tone(r) : '');
    }
    pasteEl.hidden = !d.paste; pasteBtn.hidden = d.paste;
    mount(found, pasted.length ? pasted.map(r => h('div', { class: 'tm-p ' + (r.kind === 'new' || r.kind === 'fill' ? 'in' : '') },
      h('span', { class: 'tm-p-ic', 'aria-hidden': 'true' }, r.kind === 'new' || r.kind === 'fill' ? '✓' : r.kind === 'nameless' ? '?' : '·'),
      h('b', r.name || 'בלי שם'), h('span', { class: 'num' }, r.phone),
      h('small', { class: tone(r) }, r.kind === 'nameless' ? 'חסר שם, לא ייכנס' : about(r) || (r.phone ? '' : 'בלי טלפון בינתיים')))) : null);
    const n = all.filter(r => r.kind === 'new').length, f = all.filter(r => r.kind === 'fill').length + phonesToSave().length;
    if (okBtn && !saved) { okBtn.disabled = !n && !f && !all.some(r => r.kind === 'nameless'); okBtn.textContent = n > 1 ? `להוסיף ${n} אנשים` : n ? `להוסיף את ${all.find(r => r.kind === 'new').name.split(' ')[0]}` : 'שמירה'; }
  }

  const save = () => {
    const { typed, all } = read(), hole = typed.findIndex((r, i) => all[i].kind === 'nameless');
    if (hole >= 0) { const L = lines.find(x => x.row === typed[hole]); L.row.calm = true; refresh(); L.name.focus(); toast('חסר שם ליד המספר', { kind: 'warn' }); return false; }
    const added = all.filter(r => r.kind === 'new'), fills = [...phonesToSave().map(([e, phone]) => ({ e, phone })), ...all.filter(r => r.kind === 'fill')];
    if (!added.length && !fills.length) { toast('אין כאן מישהו חדש', { kind: 'warn' }); return false; }
    for (const r of fills) store.update('employees', r.e.id, { phone: r.phone });
    for (const r of added) store.put('employees', { active: true, color: ui.colorFor(r.name), role: 'staff', jobs: [], name: r.name, phone: r.phone });
    saved = true; draft = null;
    if (!added.length) { toast(fills.length === 1 ? 'הטלפון נשמר' : `נשמרו ${fills.length} טלפונים`, { kind: 'ok' }); return; }
    done(added, fills.length);
    return false;
  };
  function done(added, fills) {
    const left = employees().filter(e => !ui.phoneOk(e.phone)), ready = store.list('shiftTypes').length > 0;
    ui.haptic(20);
    mount(body, h('div', { class: 'tm-done' },
      h('div', { class: 'tm-done-e', 'aria-hidden': 'true' }, '🎉'),
      h('h3', added.length === 1 ? `${added[0].name} בצוות` : `${added.length} נוספו לצוות`),
      h('p', { class: 'tm-faces' }, added.slice(0, 8).map(r => avatar(r.name)), added.length > 8 ? h('b', `+${added.length - 8}`) : null),
      fills ? h('p', { class: 'muted' }, fills === 1 ? 'והושלם טלפון אחד.' : `והושלמו ${fills} טלפונים.`) : null,
      left.length ? h('p', { class: 'tm-left' }, `עוד צריך להשלים טלפון: ${left.slice(0, 4).map(e => e.name).join(', ')}${left.length > 4 ? ` ועוד ${left.length - 4}` : ''}.`) : null,
      back ? null : h('p', null, ready ? 'עכשיו אפשר לשבץ. הקישור לאפליקציה יגיע לכל אחד יחד עם המשמרות שלו.' : 'השלב הבא: לקבוע אילו משמרות יש ובאילו שעות.')));
    const go = () => { m.close(); ctx.nav(ready ? 'schedule/week/' + ui.addDays(ui.weekStart(), 7) : 'schedule/types'); };
    mount(m.el.querySelector('.modal-actions'), h('button', { class: 'btn ' + (back ? 'primary' : 'ghost'), onClick: () => m.close() }, back ? 'חזרה לשיבוץ' : 'סיום'),
      !back && h('button', { class: 'btn primary', onClick: go }, ready ? 'לסידור' : 'לסוגי המשמרות'));
  }
  let okBtn = null;
  const off = store.on(['employees'], () => { if (!saved) refresh(); });
  const m = modal({ title: 'הצוות', body, onClose: () => { off(); if (!saved) draft = d; }, actions: [{ label: 'ביטול', kind: 'ghost', onClick: () => { saved = true; draft = null; } }, { label: 'שמירה', kind: 'primary', onClick: save }] });
  okBtn = m.el.querySelector('.modal-actions .primary');
  refresh();
}
ctx.addTeam = addTeam;
