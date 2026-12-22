// The scanner screen: photos in, straight clean pages out. Crop, improve, order the pages, save.
import { uid } from '../../core/store.js';
import * as ui from '../../ui/index.js';
import { catOf, plural } from './folders.js';
import { nav, openDoc } from './parts.js';
import { canvasEl, decodeImage, rotated, smallCanvas, toBlob } from './images.js';
import { FULL, INSET, aspectWH, detectQuad, dist, homography } from './detect.js';
import { giveUpWorker, job } from './pixels.js';
import { cropEditor } from './crop.js';
import { finishSheet } from './finish.js';
const { h, mount, toast, confirmDialog, haptic } = ui;

// meta: what the scan is for, see capture.js. openCamera: asks for one more photo. onEnd: the scanner closed.
export function createScanner(ctx, meta0, { openCamera, onEnd }) {
  const pages = [];
  let cur = -1, step = 'crop', A = null, busyCount = 0, histPushed = false, destroyed = false; // A: the photo that is open now
  const st = { meta: { ...meta0 }, pages };

  // ----- DOM -----
  const titleEl = h('div', { class: 'dz-stitle' });
  const btnClose = h('button', { class: 'dz-ibtn', 'aria-label': 'סגירה', onClick: () => requestClose() }, '✕');
  const top = h('div', { class: 'dz-stop' }, btnClose, titleEl, h('span', { class: 'dz-ibtn dz-ghost', 'aria-hidden': 'true' }));
  const result = h('div', { class: 'dz-result', hidden: true });
  const busyText = h('div', { class: 'dz-busy-t' });
  const busy = h('div', { class: 'dz-busy', hidden: true }, h('div', { class: 'dz-spin' }), busyText);
  const stage = h('div', { class: 'dz-stage' });
  const crop = cropEditor(stage, () => (step === 'crop' && A && page() && A.pid === page().id ? { photo: A, page: page() } : null));
  mount(stage, crop.el, result, crop.loupe, busy, crop.hint);
  const tools = h('div', { class: 'dz-tools' });
  const strip = h('div', { class: 'dz-strip' });
  const acts = h('div', { class: 'dz-acts' });
  const el = h('div', { class: 'm-docs dz-scan no-print', hidden: true, role: 'dialog', 'aria-label': 'סורק מסמכים' }, top, stage, tools, strip, acts);
  document.body.appendChild(el);

  const page = () => pages[cur];
  const setBusy = t => { busyCount += t ? 1 : -1; if (busyCount < 0) busyCount = 0; if (t) busyText.textContent = t; busy.hidden = busyCount === 0; };

  // ----- history: the phone's back button steps back instead of leaving -----
  const onPop = () => {
    if (destroyed || el.hidden) return;
    history.pushState({ dzScan: 1 }, '');
    const x = document.querySelector('.modal-back:last-of-type .modal-head .icon-btn');
    if (x) { x.click(); return; }
    if (step === 'crop' && page() && page().done) { step = 'enhance'; paint(); return; }
    requestClose();
  };
  const onKey = e => {
    if (el.hidden || document.querySelector('.modal-back')) return;
    if (e.key === 'Escape') requestClose();
    else if (e.key === 'Enter' && step === 'crop' && page()) process(page());
  };
  const onResize = () => { if (step === 'crop') crop.layout(); else { const x = result.firstChild; if (x && page()) fitResult(x, page()); } };
  window.addEventListener('popstate', onPop);
  document.addEventListener('keydown', onKey);
  window.addEventListener('resize', onResize);

  function show() {
    if (!el.hidden) return;
    el.hidden = false;
    if (!histPushed) { history.pushState({ dzScan: 1 }, ''); histPushed = true; }
  }
  function destroy({ then } = {}) {
    if (destroyed) return;
    destroyed = true;
    window.removeEventListener('popstate', onPop);
    document.removeEventListener('keydown', onKey);
    window.removeEventListener('resize', onResize);
    el.classList.add('out');
    setTimeout(() => el.remove(), 200);
    pages.forEach(p => { if (p.outUrl) setTimeout(() => URL.revokeObjectURL(p.outUrl), 30000); });
    job({ op: 'drop' }).catch(() => {});
    onEnd();
    if (histPushed && history.state && history.state.dzScan) {
      // the app may still be stepping over closed sheets' history entries: navigate only once it's done
      const go = () => {
        window.removeEventListener('popstate', go); clearTimeout(tm);
        if (then) ui.whenHistoryIdle(then);
      };
      const tm = setTimeout(go, 400);
      window.addEventListener('popstate', go);
      history.back();
    } else if (then) then();
  }
  async function requestClose() {
    if (busyCount) return;
    if (pages.length && !(await confirmDialog(`לצאת בלי לשמור? ${plural(pages.length, 'העמוד שצולם יימחק', 'העמודים שצולמו יימחקו')}.`, { ok: 'יציאה', danger: true, title: 'לצאת מהסריקה?' }))) return;
    destroy();
  }

  // ----- pages -----
  async function addFiles(fs, camera) {
    show();
    setBusy(fs.length > 1 ? `טוען ${fs.length} תמונות…` : 'מזהה את הדף…');
    let last = null;
    try {
      for (const f of fs) {
        try {
          const src = await decodeImage(f, 2400);
          const det = detectQuad(src);
          const p = {
            id: uid(), file: f, camera, corners: (fs.length === 1 ? FULL : (det || (camera ? INSET : FULL))).map(c => [...c]),
            target: det || (camera ? INSET : FULL), auto: !!det, filter: det || camera ? 'doc' : 'orig', rot: 0,
            done: false, out: null, outUrl: null, thumb: smallCanvas(src, 140).toDataURL('image/jpeg', 0.7), ow: 0, oh: 0,
          };
          pages.push(p);
          A = { pid: p.id, src, srcData: null, ver: uid(), fcanvas: null, warpKey: null, final: null };
          cur = pages.length - 1;
          last = p;
        } catch (e) {
          console.warn(e);
          toast('לא הצלחנו לפתוח את התמונה. נסו לצלם שוב', { kind: 'warn' });
        }
      }
    } finally { setBusy(null); }
    if (!pages.length) { destroy(); return; }
    step = 'crop';
    paint();
    if (last && fs.length === 1) {
      crop.el.classList.add('scanning');
      setTimeout(() => crop.el.classList.remove('scanning'), 900);
      crop.animate(last, last.target, 520);
      if (!last.auto && camera) crop.flashHint('לא זיהינו את הדף לגמרי - גררו את הפינות');
      else if (last.auto) crop.flashHint('✨ זיהינו את הדף. אפשר לגרור את הפינות');
    }
  }
  async function ensureActive(p) {
    if (A && A.pid === p.id) return A;
    setBusy('פותח את העמוד…');
    try {
      const src = await decodeImage(p.file, 2400);
      A = { pid: p.id, src, srcData: null, ver: uid(), fcanvas: null, warpKey: null, final: null };
      return A;
    } finally { setBusy(null); }
  }
  function outSize(p, src) {
    const q = p.corners.map(([x, y]) => [x * src.width, y * src.height]);
    let w = Math.max(dist(q[0], q[1]), dist(q[3], q[2])), hh;
    const ar = aspectWH(q, src.width, src.height);
    if (ar) hh = w / ar;
    else hh = w * (dist(q[0], q[3]) + dist(q[1], q[2])) / Math.max(1, dist(q[0], q[1]) + dist(q[3], q[2]));
    const r = hh / w;
    if (Math.abs(r - Math.SQRT2) / Math.SQRT2 < 0.1) hh = w * Math.SQRT2; // looks like A4: make it A4
    else if (Math.abs(r - 1 / Math.SQRT2) / (1 / Math.SQRT2) < 0.1) w = hh * Math.SQRT2;
    const k = Math.min(1.15, 2000 / Math.max(w, hh));
    return { q, ow: Math.max(32, Math.round(w * k)), oh: Math.max(32, Math.round(hh * k)) };
  }
  async function warpAndFilter(p) {
    crop.settle();
    const a = await ensureActive(p);
    const { q, ow, oh } = outSize(p, a.src);
    const M = homography([[0, 0], [ow, 0], [ow, oh], [0, oh]], q);
    const key = p.id + ':' + p.corners.flat().map(v => v.toFixed(4)).join(',') + ':' + ow + 'x' + oh;
    const msg = { op: 'warp', srcKey: a.ver, sw: a.src.width, sh: a.src.height, H: M, ow, oh, key, filter: p.filter };
    let r;
    for (let attempt = 0; ; attempt++) {
      try {
        r = await job(msg);
        if (r.need === 'src') {
          if (!a.srcData) a.srcData = a.src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, a.src.width, a.src.height);
          const buf = a.srcData.data.buffer.slice(0);
          r = await job({ ...msg, src: buf }, [buf]);
        }
        if (r.need) throw new Error('worker lost state');
        break;
      } catch (e) {
        if (attempt >= 1) throw e;
        giveUpWorker();
      }
    }
    a.warpKey = key;
    await takeResult(p, a, r);
  }
  async function refilter(p) {
    if (!(A && A.pid === p.id && A.warpKey)) return warpAndFilter(p);
    let r;
    try { r = await job({ op: 'filter', key: A.warpKey, filter: p.filter }); } catch { r = { need: 'warp' }; }
    if (r.need) return warpAndFilter(p);
    await takeResult(p, A, r);
  }
  async function takeResult(p, a, r) {
    const fc = canvasEl(r.w, r.h);
    fc.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.out), r.w, r.h), 0, 0);
    a.fcanvas = fc;
    await finalize(p, a);
  }
  async function finalize(p, a) {
    const fin = rotated(a.fcanvas, p.rot);
    a.final = fin;
    p.ow = fin.width; p.oh = fin.height;
    p.thumb = smallCanvas(fin, 140).toDataURL('image/jpeg', 0.75);
    p.out = await toBlob(fin, 'image/jpeg', 0.82);
    if (p.outUrl) URL.revokeObjectURL(p.outUrl);
    p.outUrl = URL.createObjectURL(p.out);
    p.done = true;
  }
  async function run(text, fn) {
    if (busyCount) return;
    setBusy(text);
    try { await fn(); } catch (e) { console.error(e); toast('משהו השתבש בעיבוד. נסו שוב', { kind: 'warn' }); }
    finally { setBusy(null); paint(); }
  }
  const process = p => run('מיישר ומחדד את הדף…', async () => { await warpAndFilter(p); step = 'enhance'; result.classList.add('fresh'); });
  const setFilter = (p, f) => { if (p.filter === f && p.done) return; p.filter = f; run('מחדד…', () => refilter(p)); };
  const rotate = p => run('מסובב…', async () => {
    p.rot = (p.rot + 1) % 4;
    if (A && A.pid === p.id && A.fcanvas) await finalize(p, A); else await warpAndFilter(p);
  });
  function select(i) {
    if (busyCount || i === cur) return;
    cur = i;
    const p = page();
    if (p.done) { step = 'enhance'; paint(); }
    else run('פותח את העמוד…', async () => { await ensureActive(p); step = 'crop'; });
  }
  function move(d) {
    const j = cur + d;
    if (j < 0 || j >= pages.length) return;
    [pages[cur], pages[j]] = [pages[j], pages[cur]];
    cur = j; haptic(8); paint();
  }
  function removePage() {
    const p = page(), at = cur;
    pages.splice(cur, 1);
    if (!pages.length) { cur = -1; destroy(); toast('הסריקה בוטלה'); return; }
    cur = Math.min(at, pages.length - 1);
    const q = page();
    if (q.done) { step = 'enhance'; paint(); } else run('פותח את העמוד…', async () => { await ensureActive(q); step = 'crop'; });
    toast('העמוד נמחק', { action: 'ביטול', onAction: () => { if (destroyed) return; pages.splice(at, 0, p); cur = at; step = p.done ? 'enhance' : 'crop'; if (p.done) paint(); else run('פותח…', () => ensureActive(p)); } });
  }
  function retake() {
    const p = page();
    pages.splice(cur, 1);
    cur = pages.length - 1;
    if (pages.length) { step = page().done ? 'enhance' : 'crop'; paint(); }
    if (p.outUrl) URL.revokeObjectURL(p.outUrl);
    openCamera();
  }
  async function finish() {
    if (busyCount) return;
    setBusy('מכין את העמודים…');
    try {
      for (let i = 0; i < pages.length; i++) {
        if (pages[i].done) continue;
        busyText.textContent = `מעבד עמוד ${i + 1} מתוך ${pages.length}…`;
        await warpAndFilter(pages[i]);
      }
    } catch (e) { console.error(e); setBusy(null); toast('משהו השתבש בעיבוד. נסו שוב', { kind: 'warn' }); paint(); return; }
    setBusy(null);
    paint();
    let thumbBlob = null;
    try {
      const im = await decodeImage(pages[0].out, 360);
      thumbBlob = await toBlob(im, 'image/jpeg', 0.72);
    } catch { /* no thumb, the list uses page 1 */ }
    const doc = await finishSheet(ctx, {
      pages: pages.map(p => ({ blob: p.out, w: p.ow, h: p.oh, mime: 'image/jpeg', ext: 'jpg' })),
      thumbBlob, thumbUrls: pages.map(p => p.thumb), meta: st.meta,
    });
    if (doc && doc.id) {
      const c = catOf(doc.category);
      if (st.meta.stay) destroy({ then: () => toast(`נשמר בתיקייה ${c.emoji} ${c.short} ✓`, { kind: 'ok', action: 'לצפייה', onAction: () => openDoc(doc.id) }) });
      else destroy({ then: () => { nav('docs/f/' + doc.id); toast(`נשמר בתיקייה ${c.emoji} ${c.short} ✓`, { kind: 'ok' }); } });
    } else if (doc === 'deferred') {
      destroy();
      toast('הסריקה שמורה בטלפון ותעלה לבד כשיהיה אינטרנט', { kind: 'ok' });
    }
  }
  function fitResult(elx, p) {
    const r = stage.getBoundingClientRect();
    const iw = p.ow || elx.width || 1, ih = p.oh || elx.height || 1;
    const k = Math.min((r.width - 32) / iw, (r.height - 28) / ih);
    elx.style.width = Math.max(20, Math.floor(iw * k)) + 'px';
    elx.style.height = Math.max(20, Math.floor(ih * k)) + 'px';
  }
  // ----- painting -----
  function chip(label, on, onClick, extra = '') { return h('button', { type: 'button', class: 'dz-chip' + (on ? ' on' : '') + extra, onClick }, label); }
  function tool(icon, label, onClick, disabled) { return h('button', { type: 'button', class: 'dz-tool', onClick, disabled: !!disabled }, h('span', { class: 'dz-tool-i' }, icon), h('span', label)); }
  function paint() {
    if (destroyed) return;
    const p = page();
    if (!p) return;
    mount(titleEl, h('b', step === 'crop' ? 'חיתוך הדף' : 'שיפור הסריקה'), pages.length > 1 ? h('span', { class: 'dz-scount' }, h('span', { class: 'num' }, `${cur + 1}/${pages.length}`)) : null);
    crop.el.hidden = step !== 'crop';
    result.hidden = step !== 'enhance';
    if (step !== 'crop') crop.hideHint();
    if (step === 'crop') {
      crop.layout();
      requestAnimationFrame(crop.layout);
      mount(tools,
        tool('✨', 'זיהוי אוטומטי', () => { const d = A && detectQuad(A.src); if (d) { p.auto = true; crop.animate(p, d); haptic(10); } else crop.flashHint('לא מצאנו דף ברור - גררו את הפינות ידנית'); }),
        tool('⬜', 'כל התמונה', () => crop.animate(p, FULL)),
        tool('📷', 'צילום מחדש', retake),
        p.done ? tool('↩︎', 'בלי שינוי', () => { step = 'enhance'; paint(); }) : null);
      mount(acts, h('button', { class: 'btn primary big', type: 'button', onClick: () => process(p) }, 'המשך ✓'));
    } else {
      const show = A && A.pid === p.id && A.final ? A.final : h('img', { src: p.outUrl, alt: 'העמוד הסרוק' });
      mount(result, show);
      fitResult(show, p);
      if (result.classList.contains('fresh')) { show.classList.add('dz-pop'); result.classList.remove('fresh'); }
      mount(tools,
        h('div', { class: 'dz-chips' },
          chip('📄 מסמך', p.filter === 'doc', () => setFilter(p, 'doc')),
          chip('🎨 צבע', p.filter === 'color', () => setFilter(p, 'color')),
          chip('⬛ שחור-לבן', p.filter === 'bw', () => setFilter(p, 'bw')),
          chip('🖼️ מקור', p.filter === 'orig', () => setFilter(p, 'orig'))),
        h('div', { class: 'dz-toolrow' },
          tool('↻', 'סיבוב', () => rotate(p)),
          tool('✂️', 'חיתוך', () => run('פותח…', async () => { await ensureActive(p); step = 'crop'; })),
          pages.length > 1 ? tool('→', 'לפני', () => move(-1), cur === 0) : null,
          pages.length > 1 ? tool('←', 'אחרי', () => move(1), cur === pages.length - 1) : null,
          tool('🗑️', 'מחיקה', removePage)));
      mount(acts,
        h('button', { class: 'btn ghost', type: 'button', onClick: openCamera }, '📷 עוד עמוד'),
        h('button', { class: 'btn primary', type: 'button', onClick: finish }, `סיום${pages.length > 1 ? ` · ${pages.length} עמ׳` : ''} ✓`));
    }
    mount(strip,
      pages.map((q, i) => h('button', { type: 'button', class: 'dz-sp' + (i === cur ? ' on' : ''), 'aria-label': `עמוד ${i + 1}`, onClick: () => select(i) },
        h('img', { src: q.thumb, alt: '' }), h('b', { class: 'num' }, i + 1), q.done ? null : h('i', { class: 'dz-sp-dot' }))),
      h('button', { type: 'button', class: 'dz-sp add', 'aria-label': 'עוד עמוד', onClick: openCamera }, '+'));
    const on = strip.querySelector('.dz-sp.on');
    on && on.scrollIntoView && on.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  Object.assign(st, { addFiles, destroy });
  return st;
}
