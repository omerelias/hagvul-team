// The sheet at the end of a scan or an upload: name, folder, dates - and then up to the server.
import { uid } from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { CATS, TITLE_SUGG, catOf, defaultTitle, fmtSize, plural } from './folders.js';
import { emitDrafts, keepDraft, uploadDraft } from './drafts.js';
const { h, mount, modal, toast, haptic, todayISO } = ui;

const LS_LASTCAT = 'hg:docs:lastCat';
export function finishSheet(ctx, { pages, thumbBlob, thumbUrls = [], meta = {}, heading = 'שמירת המסמך' }) {
  return new Promise(resolve => {
    let cat = catOf(meta.category || localStorage.getItem(LS_LASTCAT) || 'health').id;
    let touched = !!meta.title;
    let busy = false, draft = null, kept = true, settled = false;
    const docDate = h('input', { type: 'date', value: meta.docDate || todayISO(), id: 'dz_date' });
    const title = h('input', { type: 'text', id: 'dz_title', value: meta.title || defaultTitle(cat, docDate.value), autocomplete: 'off', placeholder: 'למשל: דוח הדברה דצמבר' });
    title.addEventListener('input', () => { touched = true; title.classList.remove('bad'); });
    const sugg = h('div', { class: 'dz-sugg' });
    const catWrap = h('div', { class: 'dz-cats' });
    const expires = h('input', { type: 'date', value: meta.expires || '', id: 'dz_exp' });
    const expChips = h('div', { class: 'dz-sugg' });
    const note = h('textarea', { rows: 2, id: 'dz_note', placeholder: 'למשל: נבדק ע״י המדביר, אין ממצאים' });
    note.value = meta.note || '';
    const bar = h('i'), prog = h('div', { class: 'dz-prog', hidden: true }, bar);
    const errBox = h('div', { class: 'dz-err', hidden: true });
    const size = pages.reduce((s, p) => s + (p.blob ? p.blob.size : 0), 0);

    const paintSugg = () => mount(sugg, (TITLE_SUGG[cat] || []).map(s => h('button', { type: 'button', class: 'chip', onClick: () => {
      title.value = s === 'דוח הדברה' ? defaultTitle('pest', docDate.value) : s; touched = true;
    } }, s)));
    const paintCats = () => mount(catWrap, CATS.map(c => h('button', {
      type: 'button', class: 'dz-cat' + (c.id === cat ? ' on' : ''), 'aria-pressed': c.id === cat ? 'true' : 'false',
      onClick: () => { cat = c.id; if (!touched) title.value = defaultTitle(cat, docDate.value); paintCats(); paintSugg(); },
    }, h('span', { class: 'dz-cat-e' }, c.emoji), h('span', c.short))));
    const setExp = months => {
      if (!months) { expires.value = ''; return; }
      const [y, m, d] = (docDate.value || todayISO()).split('-').map(Number);
      const dt = new Date(y, m - 1 + months, d);
      expires.value = ui.isoDate(dt);
    };
    mount(expChips, [['ללא', 0], ['חצי שנה', 6], ['שנה', 12], ['שנתיים', 24]].map(([l, mo]) => h('button', { type: 'button', class: 'chip sm', onClick: () => setExp(mo) }, l)));
    docDate.addEventListener('change', () => { if (!touched) title.value = defaultTitle(cat, docDate.value || todayISO()); });
    paintSugg(); paintCats();

    const body = h('div', { class: 'm-docs dz-finish' },
      thumbUrls.length ? h('div', { class: 'dz-fthumbs' }, thumbUrls.slice(0, 8).map((u, i) => h('div', { class: 'dz-fthumb' }, u ? h('img', { src: u, alt: '' }) : h('span', '📄'), h('b', { class: 'num' }, i + 1))),
        h('span', { class: 'muted' }, `${plural(pages.length, 'עמוד אחד', 'עמודים')}${size ? ' · ' + fmtSize(size) : ''}`)) : null,
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'שם המסמך'), title),
      sugg,
      h('div', { class: 'field' }, h('span', { class: 'field-label' }, 'תיקייה'), catWrap),
      h('div', { class: 'dz-two' },
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'תאריך המסמך'), docDate),
        h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'בתוקף עד (לא חובה)'), expires)),
      h('div', { class: 'dz-explabel' }, h('span', { class: 'muted' }, 'תוקף מהיר:'), expChips),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'הערה (לא חובה)'), note),
      prog, errBox);

    const finish = v => { if (settled) return; settled = true; resolve(v); };
    let close = () => {};
    const save = async () => {
      if (busy) return false;
      const t = title.value.trim();
      if (!t) { title.classList.add('bad'); title.focus(); toast('חסר שם למסמך', { kind: 'warn' }); return false; }
      busy = true;
      errBox.hidden = true;
      prog.hidden = false; bar.style.width = '4%';
      actionsEl().forEach(b => { b.disabled = true; });
      localStorage.setItem(LS_LASTCAT, cat);
      const me = ctx.me() || {};
      const m = { title: t, category: cat, docDate: docDate.value || todayISO(), expires: expires.value || '', note: note.value.trim(), linkCol: meta.linkCol, linkId: meta.linkId, replaces: meta.replaces };
      if (!draft) {
        draft = { id: 'd' + uid(), docId: uid(), createdAt: new Date().toISOString(), by: me.name || '', byId: me.id || '', meta: m,
          pages: pages.map(p => ({ blob: p.blob, w: p.w || 0, h: p.h || 0, mime: p.mime, ext: p.ext, path: null })), thumbBlob: thumbBlob || null };
      } else draft.meta = m;
      kept = await keepDraft(draft);
      try {
        const doc = await uploadDraft(draft, p => { bar.style.width = Math.max(4, Math.round(p * 100)) + '%'; });
        haptic(25);
        finish(doc);
        close();
        return true;
      } catch (e) {
        console.warn('upload failed', e);
        busy = false;
        actionsEl().forEach(b => { b.disabled = false; });
        prog.hidden = true;
        mount(errBox,
          h('b', '📶 לא הצלחנו להעלות עכשיו'),
          h('p', (e && e.kind === 'server' ? 'השרת לא קיבל את הקובץ. ' : 'כנראה אין אינטרנט. ')
            + (kept ? 'הסריקה שמורה בטלפון ולא תלך לאיבוד.' : 'בטלפון אין מקום פנוי, אז לא לסגור את האפליקציה עד שהסריקה עולה.')),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary sm', type: 'button', onClick: () => save() }, '🔄 לנסות שוב'),
            h('button', { class: 'btn ghost sm', type: 'button', onClick: () => { emitDrafts(); finish('deferred'); close(); } }, 'להעלות אחר כך')));
        errBox.hidden = false;
        return false;
      }
    };
    const mm = modal({
      title: heading, body,
      onClose: () => finish(draft ? 'deferred' : null),
      actions: [
        { label: 'חזרה', kind: 'ghost' },
        { label: '💾 שמירה לתיקייה', kind: 'primary', onClick: async () => { await save(); return false; } },
      ],
    });
    close = mm.close;
    const actionsEl = () => [...mm.el.querySelectorAll('.modal-actions .btn')];
  });
}
