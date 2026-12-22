// One post on the board, by kind: text, shift handoff, "נגמר", praise.
import * as ui from '../../ui/index.js';
import { KINDS, HANDOFF_FIELDS, ts, ackers, posts, splitList, lines, firstName } from './posts.js';
import { whoAvatar, empAvatar } from './people.js';
import { orders, markHandled, unHandle, orderHandoffMissing } from './supply.js';
import { toggleAck } from './actions.js';
import { postMenu, seenSheet } from './sheets.js';

const { h, relTime, fmtDateTime } = ui;

const expanded = new Set(); // long posts opened with "להמשך קריאה", also after a repaint

export function postCard(ctx, p, { unread = false, isNew = false } = {}) {
  const m = ctx.me();
  const k = KINDS[p.kind] || KINDS.note;
  const kind = KINDS[p.kind] ? p.kind : 'note';
  const mine = p.byId === m.id;
  const acks = ackers(p);
  const ackedByMe = acks.includes(m.id);
  const cls = ['card', 'bd-post', 'k-' + kind];
  if (p.pinned) cls.push('pinned');
  if (unread) cls.push('unread');
  if (isNew) cls.push('bd-new');
  if (kind === 'urgent' && !mine && !ackedByMe) cls.push('needs-ack');
  if (kind === 'missing' && p.handled) cls.push('handled');

  const head = h('div', { class: 'bd-head' },
    whoAvatar(ctx, p),
    h('div', { class: 'bd-who' },
      h('div', { class: 'bd-name' }, p.by || 'מישהו מהצוות', mine ? h('span', { class: 'bd-me' }, ' (אני)') : null),
      h('div', { class: 'bd-meta' },
        kind !== 'note' ? h('span', { class: 'pill ' + k.pill }, `${k.emoji} ${k.short}`) : null,
        p.kind === 'handoff' && p.shiftName ? h('span', { class: 'bd-shiftname' }, p.shiftName) : null,
        h('time', { class: 'bd-time', title: fmtDateTime(ts(p)), datetime: p.at || '' }, relTime(ts(p))),
        p.editedAt ? h('span', { class: 'bd-edited' }, '· נערך' + (p.editedById && p.editedById !== p.byId ? ` ע״י ${firstName(p.editedBy)}` : '')) : null)),
    unread ? h('span', { class: 'bd-dot', title: 'חדש' }) : null,
    p.pinned ? h('span', { class: 'bd-pin', title: 'נעוץ' }, '📌') : null,
    h('button', { class: 'icon-btn bd-more', 'aria-label': 'אפשרויות', onClick: () => postMenu(ctx, p) }, '⋯'));

  let body;
  if (kind === 'handoff') body = handoffBody(ctx, p);
  else if (kind === 'missing') body = missingBody(ctx, p);
  else body = textBody(ctx, p);

  const stack = acks.length ? h('button', { class: 'bd-stack', 'aria-label': 'מי ראה', onClick: () => seenSheet(ctx, p) },
    acks.filter(id => ctx.store.get('employees', id)).slice(0, 5).map(id => empAvatar(ctx, id, true)),
    h('span', { class: 'bd-stack-txt' }, (mine ? 'ראו: ' : '') + ackNames(ctx, acks))) : null;
  const foot = h('div', { class: 'bd-foot' },
    mine
      ? (stack || (kind === 'missing' ? null : h('button', { class: 'bd-stack bd-stack-empty', onClick: () => seenSheet(ctx, p) }, '👀 עוד לא ראו')))
      : kind === 'missing' ? stack : h('button', {
        class: 'bd-ack' + (ackedByMe ? ' on' : ''), 'aria-pressed': ackedByMe ? 'true' : 'false',
        onClick: e => toggleAck(ctx, p, e),
      }, ackLabel(kind, ackedByMe, p.to === m.id)),
    mine || kind === 'missing' ? null : stack);

  return h('article', { class: cls.join(' '), dataset: { id: p.id } }, head, body, foot.childNodes.length ? foot : null);
}
function ackLabel(kind, on, toMe) {
  if (kind === 'handoff') return on ? '✓ קיבלתי' : 'קיבלתי 👍';
  if (kind === 'praise') return toMe ? (on ? '✓ תודה 💛' : 'תודה 💛') : (on ? '✓ פירגנתי' : '👏 גם אני');
  return on ? '✓ ראיתי' : 'ראיתי 👍';
}
export function ackNames(ctx, acks) {
  const names = acks.map(id => firstName(ctx.empName(id))).filter(n => n && n !== '—');
  if (!names.length) return '';
  return names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`;
}
function textBody(ctx, p) {
  const text = String(p.text || '');
  const long = text.length > 240 || text.split('\n').length > 6;
  const open = expanded.has(p.id);
  const wrap = h('div', { class: 'bd-body' });
  if (p.kind === 'praise' && p.to) {
    const e = ctx.store.get('employees', p.to);
    wrap.appendChild(h('div', { class: 'bd-praise-to' }, empAvatar(ctx, p.to), h('span', 'כל הכבוד ל', h('b', e ? e.name : (p.toName || '')), '!'), h('span', { class: 'bd-tw', 'aria-hidden': 'true' }, '✨')));
  }
  // a praise posted with only a name gets an automatic line; the header already says it
  const autoPraise = p.kind === 'praise' && p.to && /^כל הכבוד ל.+! 🌟$/.test(text.trim());
  if (text && !autoPraise) {
    const t = h('div', { class: 'bd-text' + (long && !open ? ' clamp' : '') }, text);
    wrap.appendChild(t);
    if (long) wrap.appendChild(h('button', { class: 'bd-more-txt', onClick: e => { const nowOpen = t.classList.toggle('clamp') === false; nowOpen ? expanded.add(p.id) : expanded.delete(p.id); e.currentTarget.textContent = nowOpen ? 'פחות' : 'להמשך קריאה…'; } }, open ? 'פחות' : 'להמשך קריאה…'));
  }
  return wrap;
}
export function handoffBody(ctx, p) {
  const secs = HANDOFF_FIELDS.filter(f => lines(p[f.key]));
  if (!secs.length) return h('div', { class: 'bd-body' }, h('div', { class: 'bd-text' }, p.text || ''));
  return h('div', { class: 'bd-body bd-hand' }, secs.map(f => h('div', { class: 'bd-hsec s-' + f.key },
    h('div', { class: 'bd-hlab' }, h('span', { class: 'bd-hemo' }, f.emoji), f.label),
    h('div', { class: 'bd-htxt' }, lines(p[f.key])),
    f.key === 'missing' ? handoffOrderAct(ctx, p) : null)));
}
// the "what's missing" line of a handoff goes to the order list in one tap (by whoever reads it first)
function handoffOrderAct(ctx, p) {
  const o = orders(ctx);
  const items = splitList(p.missing);
  if (!o || !items.length) return null;
  if (p.missingOrderedAt) return h('div', { class: 'bd-hact' }, h('span', { class: 'pill ok' }, `✓ ברשימת ההזמנות · ${firstName(p.missingOrderedBy)}`));
  // posted as "נגמר" items from this handoff and all of them already handled
  const kids = posts(ctx).filter(x => x.fromHandoff === p.id);
  if (kids.length && kids.every(x => x.handled)) return h('div', { class: 'bd-hact' }, h('span', { class: 'pill ok' }, '✓ טופל ברשימת החסרים'));
  return h('div', { class: 'bd-hact' }, h('button', { class: 'btn gold sm', type: 'button', onClick: () => orderHandoffMissing(ctx, p, items) },
    items.length === 1 ? '🧺 להוסיף להזמנה' : `🧺 להוסיף ${items.length} להזמנה`));
}
function missingBody(ctx, p) {
  const prod = p.productId ? ctx.store.get('products', p.productId) : null;
  const o = orders(ctx);
  const item = p.item || String(p.text || '').replace(/^נגמר:\s*/, '').split('\n')[0];
  let act;
  if (p.handled) {
    act = h('div', { class: 'bd-handled' },
      h('span', { class: 'pill ok' }, `✓ ${o ? 'בהזמנה' : 'טופל'} · ${firstName(p.handledBy)}`),
      p.handledAt ? h('span', { class: 'bd-time' }, relTime(p.handledAt)) : null,
      h('button', { class: 'bd-undo', onClick: () => unHandle(ctx, p), 'aria-label': 'ביטול סימון' }, '↺ ביטול'));
  } else {
    act = h('div', { class: 'bd-miss-acts' },
      o ? h('button', { class: 'btn gold sm', onClick: () => markHandled(ctx, p, true) }, '🧺 להוסיף להזמנה') : null,
      h('button', { class: 'btn ghost sm', onClick: () => markHandled(ctx, p, false) }, o ? 'הוספתי להזמנה ✓' : 'טופל ✓'));
  }
  return h('div', { class: 'bd-body' },
    h('div', { class: 'bd-miss' },
      h('span', { class: 'bd-miss-emo' }, (prod && prod.emoji) || '📦'),
      h('div', { class: 'bd-miss-main' },
        h('div', { class: 'bd-miss-item' }, h('span', { class: 'bd-miss-pre' }, 'נגמר: '), item),
        p.note ? h('div', { class: 'bd-miss-note' }, p.note) : null)),
    act);
}
