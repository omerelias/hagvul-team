// What opens from a post: the ⋯ menu, and "מי ראה".
import * as ui from '../../ui/index.js';
import { KINDS, ackers, firstName } from './posts.js';
import { empAvatar } from './people.js';
import { canEdit, canPin, togglePin, editPost, sharePost, deletePost } from './actions.js';

const { h, modal, avatar } = ui;

export function postMenu(ctx, p) {
  let dlg;
  const item = (emoji, label, fn, cls = '') => h('button', { class: 'bd-menu-item ' + cls, onClick: () => { dlg.close(); fn(); } }, h('span', { class: 'bd-menu-emo' }, emoji), label);
  dlg = modal({
    title: (KINDS[p.kind] || KINDS.note).label + ' · ' + (p.by || ''),
    body: h('div', { class: 'm-board bd-menu' },
      canPin(ctx) ? item('📌', p.pinned ? 'לבטל נעיצה' : 'לנעוץ בראש הלוח', () => togglePin(ctx, p)) : null,
      p.kind !== 'missing' || ackers(p).length ? item('👀', 'מי ראה', () => seenSheet(ctx, p)) : null, // ("נגמר" has no "ראיתי" button)
      canEdit(ctx, p) ? item('✏️', 'עריכה', () => editPost(ctx, p)) : null,
      item('📤', 'לשתף בווצאפ', () => sharePost(ctx, p)),
      canEdit(ctx, p) ? item('🗑️', 'מחיקה', () => deletePost(ctx, p), 'danger') : null),
  });
}
export function seenSheet(ctx, p) {
  const acks = ackers(p);
  const seen = new Set(acks);
  const others = ctx.employees().filter(e => e.id !== p.byId && !seen.has(e.id));
  const what = p.kind === 'urgent' ? 'הודעה דחופה 🚨' : p.kind === 'handoff' ? 'מסירת משמרת 🔄' : 'הודעה';
  const excerpt = String(p.text || '').slice(0, 300);
  const remind = e => ui.openWhatsApp(e.phone, `היי ${firstName(e.name)}, יש ${what} בלוח הצוות:\n${excerpt}\n\nכשקראת - ללחוץ "ראיתי" באפליקציה 🙏`);
  const canRemind = ctx.isManager() || p.byId === ctx.me().id;
  const remindAll = () => ui.shareText(`יש ${what} בלוח הצוות (${p.by || ''}):\n${excerpt}\n\nמי שעוד לא ראה - להיכנס לאפליקציה וללחוץ "ראיתי" 🙏\nעוד לא ראו: ${others.map(e => firstName(e.name)).join(', ')}`, 'תזכורת');
  modal({
    title: 'מי ראה 👀',
    body: h('div', { class: 'm-board bd-seen' },
      acks.length ? h('div', { class: 'list' }, acks.map(id => {
        const e = ctx.store.get('employees', id);
        return h('div', { class: 'li' }, empAvatar(ctx, id), h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e ? e.name : 'מישהו שכבר לא בצוות')), h('span', { class: 'pill ok' }, '✓ ראה/תה'));
      })) : h('p', { class: 'muted bd-seen-none' }, 'עוד אף אחד לא סימן "ראיתי".'),
      others.length ? [
        h('div', { class: 'bd-seen-sub' }, `עוד לא ראו (${others.length})`),
        h('div', { class: 'list' }, others.map(e => h('div', { class: 'li' }, avatar(e.name, e.color),
          h('div', { class: 'li-main' }, h('div', { class: 'li-title' }, e.name), e.jobs && e.jobs.length ? h('div', { class: 'li-sub' }, e.jobs.join(' · ')) : null),
          e.phone && canRemind ? h('button', { class: 'btn wa sm', onClick: () => remind(e) }, 'להזכיר') : null))),
        canRemind ? h('button', { class: 'btn wa block bd-remind-all', onClick: remindAll }, '📣 תזכורת לקבוצת הווצאפ') : null,
      ] : h('p', { class: 'muted bd-seen-none' }, 'כל הצוות ראה 🙌')),
  });
}
