// The controls of the form of a kind of shift: a pair of times, a look, and the ready-made ideas.
import * as ui from '../../ui/index.js';
import { PALETTE } from './data.js';
import { clock } from './daybar.js';
import { withC } from './parts.js';
import { crosses, durH, fmtH, shiftEmoji, toMin } from './time.js';

const { h, mount } = ui;

export const JOBS = ['אופה', 'בצקים', 'קופה', 'דלפק', 'ניקיון', 'משלוחים', 'אחראי משמרת'];
const EMOJI = ['☀️', '🌇', '🌙', '🥖', '🥐', '🧁', '☕', '🚚', '🧹', '⭐'];
export const IDEAS = [
  { name: 'בוקר', start: '06:00', end: '14:00', emoji: '☀️' }, { name: 'ערב', start: '14:00', end: '22:00', emoji: '🌇' }, { name: 'לילה', start: '22:00', end: '03:00', emoji: '🌙' },
  { name: 'בצקים', start: '03:00', end: '09:00', emoji: '🥖' }, { name: 'משלוחים', start: '07:00', end: '12:00', emoji: '🚚' }, { name: 'תגבור', start: '10:00', end: '14:00', emoji: '⭐' }, { name: 'ניקיון', start: '20:00', end: '23:00', emoji: '🧹' },
];
export const okTime = v => /^([01]?\d|2[0-3]):[0-5]\d$/.test(v || '');
export const full = v => String(v).padStart(5, '0');

// Two big times side by side, half an hour less or more under each, and how long it is between them.
// onChange({start, end}) with whole times only. set() writes from outside and leaves a field someone is typing in alone.
export function timePair(v0, onChange, { ids = {}, of = '' } = {}) {
  const v = { ...v0 }, ins = {}, long = h('div', { class: 'kinds-long', 'aria-live': 'polite' }), next = h('span', { class: 'kinds-next' }, 'למחרת');
  const paint = () => {
    const whole = okTime(ins.start.value) && okTime(ins.end.value), H = durH(v), same = v.start === v.end;
    mount(long, h('b', !whole ? '?' : same ? 'אותה שעה' : fmtH(H)), whole && !same ? h('span', H === 1 ? 'שעה' : 'שעות') : null, h('i', { 'aria-hidden': 'true' }, '←'));
    long.classList.toggle('odd', !whole || same || H > 12);
    next.classList.toggle('show', whole && !same && crosses(v) && v.end !== '00:00');
  };
  const put = (k, t) => { v[k] = t; ins[k].value = t; ins[k].classList.remove('bad'); paint(); onChange({ ...v }); };
  const field = (k, label) => {
    ins[k] = h('input', { type: 'time', id: ids[k] || null, class: 'kinds-time', dir: 'ltr', value: v[k], 'aria-label': label + of, onInput: () => { if (okTime(ins[k].value)) { v[k] = full(ins[k].value); ins[k].classList.remove('bad'); onChange({ ...v }); } paint(); } });
    const step = m => h('button', { type: 'button', class: 'num kinds-step', 'aria-label': `${label}${of} חצי שעה ${m < 0 ? 'מוקדם' : 'מאוחר'} יותר`, onClick: () => { put(k, clock(toMin(v[k]) + m)); ui.haptic(6); } }, m < 0 ? '−30' : '+30');
    return h('div', { class: 'kinds-tf' }, h('div', { class: 'kinds-tf-l' }, label, k === 'end' ? next : null), ins[k], h('div', { class: 'kinds-steps' }, step(-30), step(30)));
  };
  const el = h('div', { class: 'kinds-pair' }, field('start', 'התחלה'), long, field('end', 'סיום'));
  paint();
  return {
    el,
    set(n) { for (const k of ['start', 'end']) if (ins[k] !== document.activeElement && n[k] !== v[k]) { v[k] = n[k]; ins[k].value = n[k]; } paint(); },
    // true when both are times and not the same; otherwise it shows where
    check() {
      const bad = ['start', 'end'].filter(k => !okTime(ins[k].value)); bad.forEach(k => ins[k].classList.add('bad'));
      if (bad.length) { ui.toast('חסרה שעה', { kind: 'warn' }); ins[bad[0]].scrollIntoView({ block: 'center' }); return false; }
      if (v.start === v.end) { ui.toast('ההתחלה והסיום באותה שעה', { kind: 'warn' }); ins.end.classList.add('bad'); ins.end.scrollIntoView({ block: 'center' }); return false; }
      return true;
    },
  };
}
// colour, sign and the jobs it needs. d = the draft; onChange after every tap
export function looks(d, onChange) {
  const el = h('div', { class: 'kinds-looks' });
  const paint = () => {
    const guess = shiftEmoji({ start: d.start }), sign = d.emoji || guess;
    const tap = fn => () => { fn(); paint(); onChange(); };
    mount(el,
      h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'סמל'), h('div', { class: 'kinds-pick' }, [...new Set([sign, ...EMOJI])].sort((a, b) => EMOJI.indexOf(a) - EMOJI.indexOf(b)).map(e =>
        h('button', { type: 'button', class: 'kinds-em' + (e === sign ? ' on' : ''), 'aria-label': `סמל ${e}`, 'aria-pressed': e === sign ? 'true' : 'false', onClick: tap(() => { d.emoji = e === guess ? '' : e; }) }, e)))),
      h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'צבע'), h('div', { class: 'kinds-pick' }, PALETTE.map((c, i) =>
        withC(h('button', { type: 'button', class: 'kinds-sw' + (c === d.color ? ' on' : ''), 'aria-label': `צבע ${i + 1}`, 'aria-pressed': c === d.color ? 'true' : 'false', onClick: tap(() => { d.color = c; }) }), c)))),
      h('div', { class: 'kinds-f' }, h('span', { class: 'field-label' }, 'רק למי שיש לו אחד מהתפקידים (לא חובה)'), h('div', { class: 'kinds-pick' }, [...new Set([...JOBS, ...d.jobs])].map(j =>
        h('button', { type: 'button', class: 'chip' + (d.jobs.includes(j) ? ' on' : ''), 'aria-pressed': d.jobs.includes(j) ? 'true' : 'false', onClick: tap(() => { d.jobs = d.jobs.includes(j) ? d.jobs.filter(x => x !== j) : [...d.jobs, j]; }) }, j)))));
  };
  paint();
  return { el, paint };
}
