// The number pad: a round of temperature readings, fridge after fridge, and what to do when one is out of range.
import * as ui from '../../ui/index.js';
import { TEMP_FIXES, fmtT, nowISO, rangeEl, fridgesAll, inRange, fridgeEmoji, change } from './common.js';
import { tempStatus } from './status.js';
import { num } from './dom.js';
const { h, mount, toast } = ui;

export function openPad(ctx, fridgeId) {
  const store = ctx.store;
  if (!fridgesAll(store).length) { toast('עוד אין מקררים ברשימה', { kind: 'warn' }); ctx.nav('safety/temps'); return; }
  const savedNow = new Set();
  const status = () => tempStatus(ctx);
  const nextMissing = exceptId => status().missing.map(r => r.f).find(f => f.id !== exceptId && !savedNow.has(f.id));
  let cur = fridgesAll(store).find(f => f.id === fridgeId) || nextMissing() || fridgesAll(store)[0];
  let buf = '';
  let mode = 'pad';
  let flash = '';
  const wrap = h('div', { class: 'm-safety padw' });
  const onKey = e => {
    if (mode !== 'pad') return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === '-' ) press('±');
    else if (e.key === '.' || e.key === ',') press('.');
    else if (e.key === 'Backspace') press('⌫');
    else if (e.key === 'Enter') { e.preventDefault(); save(); }
    else return;
    e.preventDefault();
  };
  const m = ui.modal({ title: '🌡️ רישום טמפרטורה', body: wrap, onClose: () => document.removeEventListener('keydown', onKey) });
  document.addEventListener('keydown', onKey);

  const setFridge = f => { cur = f; buf = f.kind === 'freezer' ? '-' : ''; mode = 'pad'; draw(); };
  const value = () => { const n = parseFloat(buf); return isNaN(n) ? null : n; };
  function press(k) {
    ui.haptic(6);
    if (k === '⌫') buf = buf.slice(0, -1);
    else if (k === '±') buf = buf.startsWith('-') ? buf.slice(1) : '-' + buf;
    else if (k === '.') { if (!buf.includes('.')) buf = (buf === '' || buf === '-' ? buf + '0' : buf) + '.'; }
    else {
      const dec = buf.split('.')[1];
      if (dec != null && dec.length >= 1) return;
      if (buf.replace('-', '').replace('.', '').length >= 3) return;
      buf = (buf === '0' ? '' : buf === '-0' ? '-' : buf) + k;
    }
    paintDisplay();
  }
  let disp, dispWrap;
  function paintDisplay() {
    const v = value();
    disp.textContent = (buf === '' || buf === '-' ? (buf ? '−' : '') + '?' : buf.replace('-', '−')) + '°';
    dispWrap.className = 'pad-disp' + (v == null ? ' empty' : inRange(cur, v) ? ' ok' : ' bad');
  }
  function draw() {
    const st = status();
    const row = st.rows.find(r => r.f.id === cur.id) || { list: [] };
    const last = row.last;
    disp = h('span', { class: 'num' });
    dispWrap = h('div', { class: 'pad-disp' }, disp);
    const chips = h('div', { class: 'pad-fr' }, st.rows.map(r => h('button', {
      class: 'chip' + (r.f.id === cur.id ? ' on' : '') + (savedNow.has(r.f.id) || !r.missingNow ? ' done' : ''),
      type: 'button', onClick: () => setFridge(r.f),
    }, fridgeEmoji(r.f) + ' ' + r.f.name, (savedNow.has(r.f.id) || !r.missingNow) ? ' ✓' : '')));
    const keys = h('div', { class: 'keys' }, ['1', '2', '3', '4', '5', '6', '7', '8', '9', '±', '0', '.'].map(k => h('button', {
      class: 'key' + (k === '±' ? ' minus' + (cur.kind === 'freezer' ? ' hot' : '') : ''), type: 'button', onClick: () => press(k),
    }, k === '±' ? '−/+' : k)));
    const fl = flash ? h('div', { class: 'pad-flash' }, flash, ' · עכשיו ', h('b', cur.name)) : null;
    flash = '';
    mount(wrap,
      fl,
      chips,
      h('div', { class: 'pad-top' },
        h('button', { class: 'bksp', type: 'button', 'aria-label': 'מחיקה', onClick: () => press('⌫') }, '⌫'),
        dispWrap,
        h('div', { class: 'pad-range' }, h('b', cur.name), h('span', 'תקין: ', rangeEl(cur)))),
      last ? h('button', { class: 'same', type: 'button', onClick: () => { buf = fmtT(last.value); paintDisplay(); } },
        'כמו בפעם הקודמת · ', num(fmtT(last.value) + '°'), h('span', { class: 'muted' }, ` (${ui.relTime(last.at)})`)) : h('div', { class: 'same ghost' }, 'רישום ראשון למקרר הזה ✨'),
      keys,
      h('button', { class: 'btn primary big', type: 'button', onClick: save }, 'שמירה'));
    paintDisplay();
  }
  function save() {
    const v = value();
    if (v == null) { dispWrap.classList.remove('shake'); void dispWrap.offsetWidth; dispWrap.classList.add('shake'); ui.haptic(40); return; }
    if (v < -45 || v > 40) { toast('המספר נראה לא הגיוני — בדקו שוב', { kind: 'warn' }); return; }
    const me = ctx.me() || {};
    const doc = store.put('temps', { fridgeId: cur.id, value: v, by: me.name || '', byId: me.id || '', at: nowISO(), action: '' });
    savedNow.add(cur.id);
    if (!inRange(cur, v)) { ui.haptic(60); drawAlert(doc); return; }
    ui.haptic(15);
    advance(`✓ ${cur.name}: ${fmtT(v)}°`);
  }
  function advance(msg) {
    const next = nextMissing(cur.id);
    if (next) { flash = msg; setFridge(next); }
    else {
      m.close();
      toast(savedNow.size > 1 ? `👏 סבב טמפרטורות הושלם (${savedNow.size})` : msg, { kind: 'ok' });
    }
  }
  function drawAlert(doc) {
    mode = 'alert';
    const f = cur;
    const ta = h('textarea', { rows: 2, placeholder: 'למשל: הועבר למקרר אחר, נמדד שוב אחרי 30 דק׳' });
    mount(wrap, h('div', { class: 'alertw' },
      h('div', { class: 'al-ico' }, '🚨'),
      h('div', { class: 'al-t' }, 'חריגה בטמפרטורה'),
      h('div', { class: 'al-v num' }, fmtT(doc.value).replace('-', '−') + '°'),
      h('div', { class: 'al-s' }, f.name, ' · תקין ', rangeEl(f)),
      h('p', { class: 'al-q' }, 'מה עשינו? זה נכנס ליומן לפקח'),
      h('div', { class: 'chips' }, TEMP_FIXES.map(t => h('button', { class: 'chip', type: 'button', onClick: e => {
        e.currentTarget.classList.toggle('on');
        const parts = ta.value.split(' · ').map(s => s.trim()).filter(Boolean);
        const i = parts.indexOf(t); i >= 0 ? parts.splice(i, 1) : parts.push(t);
        ta.value = parts.join(' · ');
      } }, t))),
      ta,
      h('div', { class: 'row', style: { marginTop: '12px' } },
        h('button', { class: 'btn ghost', type: 'button', onClick: () => { toast('נשמר בלי פעולה מתקנת — תופיע התראה', { kind: 'warn' }); advance(`${f.name}: ${fmtT(doc.value)}°`); } }, 'אחר כך'),
        h('button', { class: 'btn danger grow', type: 'button', onClick: () => {
          const a = ta.value.trim();
          if (!a) { ta.classList.add('bad'); ta.focus(); toast('בחרו או כתבו מה עשינו', { kind: 'warn' }); return; }
          advance(change(store, 'temps', doc.id, { action: a }) ? 'נרשמה פעולה מתקנת ✓' : `${f.name}: הרישום נמחק`);
        } }, 'שמירת הפעולה'))));
  }
  draw();
}
