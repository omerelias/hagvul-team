// The board's cards on the home screen: urgent messages, the handoff written for me, what ran out.
import * as ui from '../../ui/index.js';
import { DAY, ts, byNewest, posts, ackers, firstName } from './posts.js';
import { whoAvatar, myShiftNow } from './people.js';
import { orders, markHandled } from './supply.js';
import { toggleAck } from './actions.js';
import { handoffBody, ackNames } from './card.js';
import { toast } from './feedback.js';

const { h, relTime, fmtTime, haptic } = ui;

export function widgets(ctx) {
  const m = ctx.me(); if (!m) return [];
  const all = posts(ctx).sort(byNewest);
  const out = [];
  const now = Date.now();

  // (a) urgent, not acknowledged by me, last 24h
  const urgent = all.filter(p => p.kind === 'urgent' && p.byId !== m.id && ts(p) > now - DAY && !ackers(p).includes(m.id));
  if (urgent.length) {
    out.push({ order: 6, el: h('div', { class: 'card alert m-board bd-w bd-w-urgent' },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo bd-siren' }, '🚨'), h('h3', urgent.length > 1 ? `${urgent.length} הודעות דחופות` : 'הודעה דחופה'),
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/urgent') }, 'ללוח')),
      urgent.slice(0, 3).map(p => h('div', { class: 'bd-w-row' },
        whoAvatar(ctx, p, true),
        h('div', { class: 'bd-w-main' },
          h('div', { class: 'bd-w-meta' }, h('b', p.by || ''), ' · ', relTime(ts(p))),
          h('div', { class: 'bd-text clamp3' }, p.text || '')),
        h('button', { class: 'bd-ack', onClick: e => toggleAck(ctx, p, e) }, 'ראיתי 👍'))),
      urgent.length > 3 ? h('div', { class: 'muted' }, `ועוד ${urgent.length - 3} בלוח`) : null) });
  }

  // (b) the handoff written for me: since my shift started (minus a little), else last 12h
  const myShift = myShiftNow(ctx);
  const since = myShift ? myShift.start - 4 * 3600000 : now - 12 * 3600000;
  const hand = all.find(p => p.kind === 'handoff' && p.byId !== m.id && ts(p) >= since);
  if (hand) {
    const acked = ackers(hand).includes(m.id);
    out.push({ order: 12, el: h('div', { class: 'card framed m-board bd-w bd-w-hand' + (acked ? ' acked' : '') },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo' }, '🔄'),
        h('div', { class: 'grow' },
          h('h3', 'מסירת משמרת', hand.shiftName ? h('span', { class: 'bd-w-sub' }, hand.shiftName) : null),
          h('div', { class: 'bd-w-by' }, whoAvatar(ctx, hand, true), h('span', { class: 'bd-w-byname' }, firstName(hand.by)), h('span', '·'), h('span', { class: 'num' }, fmtTime(ts(hand))), h('span', `(${relTime(ts(hand))})`)))),
      handoffBody(ctx, hand),
      h('div', { class: 'bd-foot' },
        h('button', { class: 'bd-ack' + (acked ? ' on' : ''), onClick: e => toggleAck(ctx, hand, e) }, acked ? '✓ קיבלתי' : 'קיבלתי 👍'),
        ackers(hand).length ? h('span', { class: 'bd-stack-txt' }, 'ראו: ' + ackNames(ctx, ackers(hand))) : null,
        h('span', { class: 'grow' }),
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/handoffs') }, 'כל המסירות'))) });
  }

  // (c) open "missing" items
  const miss = all.filter(p => p.kind === 'missing' && !p.handled && ts(p) > now - 14 * DAY);
  if (miss.length) {
    const o = orders(ctx);
    out.push({ order: 35, el: h('div', { class: 'card m-board bd-w bd-w-miss' },
      h('div', { class: 'card-head' }, h('span', { class: 'bd-w-emo' }, '📦'),
        h('h3', 'נגמר במאפייה', h('span', { class: 'bd-w-sub2' }, ' · מחכה להזמנה')),
        h('span', { class: 'bd-w-big num' }, String(miss.length))),
      h('div', { class: 'bd-w-items' }, miss.slice(0, 8).map(p => h('span', { class: 'bd-w-item' }, p.item || p.text)), miss.length > 8 ? h('span', { class: 'bd-w-item more' }, `+${miss.length - 8}`) : null),
      h('div', { class: 'row wrap bd-w-acts' },
        o ? h('button', { class: 'btn gold sm', onClick: () => {
          miss.forEach(p => markHandled(ctx, p, true, { silent: miss.length > 1 }));
          if (miss.length > 1) toast(`${miss.length} פריטים עברו לרשימת ההזמנות 🧺`, { kind: 'ok', action: 'לרשימה', onAction: () => ctx.nav('orders') });
          haptic(20);
        } }, miss.length > 1 ? '🧺 הכול להזמנה' : '🧺 להזמנה') : null,
        h('button', { class: 'btn ghost sm', onClick: () => ctx.nav('board/missing') }, 'לרשימה'))) });
  }
  return out;
}
