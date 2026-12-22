// לוח צוות + מסירת משמרת: the team board and shift handoffs. This file only connects the parts:
//   feed.js the screen · composer.js writing · card.js + sheets.js a post and what opens from it · widgets.js home cards
//   actions.js, supply.js what taps do · posts.js, people.js, feedback.js helpers
import { posts, ts, DAY, getSeen, onBoard } from './posts.js';
import { render } from './feed.js';
import { widgets } from './widgets.js';

export default {
  id: 'board',
  title: 'לוח צוות',
  render,
  widgets,
  quick(ctx) { return [{ emoji: 'clipboard', label: 'מסירת משמרת', run: c => (c || ctx).nav('board/handoff') }]; },
  badge(ctx) {
    const m = ctx.me(); if (!m || onBoard()) return null;
    const seen = getSeen(m.id), lim = Date.now() - 3 * DAY;
    let n = 0;
    for (const p of posts(ctx)) { const t = ts(p); if (p.byId !== m.id && t > seen && t > lim) n++; }
    return n ? (n > 9 ? '9+' : n) : null;
  },
};
