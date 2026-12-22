// Cropping a scanned photo: the photo with four corners to drag (or an edge by its middle), and a
// magnifying glass that shows what is under the finger.
import * as ui from '../../ui/index.js';
const { h, haptic } = ui;

const dpr = Math.min(2, window.devicePixelRatio || 1);
const SVG = 'http://www.w3.org/2000/svg';
const svgEl = (tag, cls) => { const e = document.createElementNS(SVG, tag); e.setAttribute('class', cls); return e; };

// stage: the area it lives in. current() -> {photo: {src: canvas, ver}, page: {corners, auto}} while cropping, else null
export function cropEditor(stage, current) {
  const srcCv = h('canvas', { class: 'dz-srccv' });
  const svg = svgEl('svg', 'dz-svg'), shade = svgEl('path', 'dz-shade'), poly = svgEl('polygon', 'dz-poly');
  shade.setAttribute('fill-rule', 'evenodd');
  svg.append(shade, poly);
  const handles = [0, 1, 2, 3].map(() => h('div', { class: 'dz-h' }));
  const mids = [0, 1, 2, 3].map(() => h('div', { class: 'dz-mid' }));
  const loupeCv = h('canvas', { width: 120 * dpr, height: 120 * dpr });
  const loupe = h('div', { class: 'dz-loupe', hidden: true }, loupeCv);
  const crop = h('div', { class: 'dz-crop' }, srcCv, svg, ...mids, ...handles);
  const hint = h('div', { class: 'dz-hint' });
  let disp = null; // the photo's size on the screen: {w, h, sc}

  function layout() {
    const now = current(); if (!now) return;
    const { src, ver } = now.photo;
    const r = stage.getBoundingClientRect();
    const pad = 28;
    const sc = Math.min((r.width - pad * 2) / src.width, (r.height - pad * 2) / src.height);
    const dw = Math.max(40, Math.round(src.width * sc)), dh = Math.max(40, Math.round(src.height * sc));
    crop.style.width = dw + 'px'; crop.style.height = dh + 'px';
    if (srcCv._for !== ver + ':' + dw) {
      srcCv.width = Math.round(dw * dpr); srcCv.height = Math.round(dh * dpr);
      const x = srcCv.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, srcCv.width, srcCv.height);
      srcCv._for = ver + ':' + dw;
    }
    disp = { w: dw, h: dh, sc };
    svg.setAttribute('viewBox', `0 0 ${dw} ${dh}`);
    drawQuad();
  }
  function drawQuad() {
    const now = current(); if (!now || !disp) return;
    const { w, h: hh } = disp;
    const pts = now.page.corners.map(([x, y]) => [x * w, y * hh]);
    shade.setAttribute('d', `M-2000 -2000H${w + 2000}V${hh + 2000}H-2000Z M${pts.map(q => q.join(' ')).join(' L')} Z`);
    poly.setAttribute('points', pts.map(q => q.join(',')).join(' '));
    pts.forEach(([x, y], i) => { handles[i].style.left = x + 'px'; handles[i].style.top = y + 'px'; });
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4];
      const m = mids[i];
      m.style.left = (a[0] + b[0]) / 2 + 'px'; m.style.top = (a[1] + b[1]) / 2 + 'px';
      m.style.transform = `translate(-50%,-50%) rotate(${Math.atan2(b[1] - a[1], b[0] - a[0])}rad)`;
    }
  }
  // corners glide to where the paper was found
  let glide = null; // {page, target}
  function animate(p, target, ms = 380) {
    const mine = glide = { page: p, target };
    const from = p.corners.map(c => [...c]), t0 = performance.now();
    const ease = t => 1 - Math.pow(1 - t, 3);
    const tick = now => {
      if (glide !== mine) return;
      const t = Math.min(1, Math.max(0, now - t0) / ms), e = ease(t);
      if (t >= 1) { settle(); drawQuad(); return; }
      p.corners = from.map((c, i) => [c[0] + (target[i][0] - c[0]) * e, c[1] + (target[i][1] - c[1]) * e]);
      drawQuad();
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  // someone didn't wait for the corners to arrive: put them in place now
  function settle() { if (glide) { glide.page.corners = glide.target.map(c => [...c]); glide = null; } }
  let hintT;
  function flashHint(t) { hint.textContent = t; hint.classList.add('on'); clearTimeout(hintT); hintT = setTimeout(() => hint.classList.remove('on'), 2600); }
  // drag: grab the nearest corner (big target) or an edge's middle
  let drag = null;
  crop.addEventListener('pointerdown', e => {
    const now = current(); if (!now || !disp) return;
    settle();
    const p = now.page;
    const r = crop.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const pts = p.corners.map(([x, y]) => [x * disp.w, y * disp.h]);
    let bi = -1, bd = 1e9;
    pts.forEach((q, i) => { const d = Math.hypot(q[0] - px, q[1] - py); if (d < bd) { bd = d; bi = i; } });
    let edge = -1;
    if (bd > 52) {
      let md = 1e9;
      for (let i = 0; i < 4; i++) { const a = pts[i], b = pts[(i + 1) % 4]; const d = Math.hypot((a[0] + b[0]) / 2 - px, (a[1] + b[1]) / 2 - py); if (d < md) { md = d; edge = i; } }
      if (md > 40) edge = -1;
      if (edge < 0) return;
    }
    e.preventDefault();
    crop.setPointerCapture(e.pointerId);
    drag = edge >= 0
      ? { edge, id: e.pointerId, sx: px, sy: py, start: p.corners.map(c => [...c]) }
      : { i: bi, id: e.pointerId, ox: pts[bi][0] - px, oy: pts[bi][1] - py };
    if (drag.i != null) handles[bi].classList.add('on'); else mids[edge].classList.add('on');
    haptic(6);
    moveDrag(e);
  });
  function moveDrag(e) {
    const now = current(); if (!drag || !now || e.pointerId !== drag.id) return;
    const p = now.page, r = crop.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    const cl = v => Math.min(1, Math.max(0, v));
    let lx, ly;
    if (drag.i != null) {
      p.corners[drag.i] = [cl((px + drag.ox) / disp.w), cl((py + drag.oy) / disp.h)];
      [lx, ly] = p.corners[drag.i];
    } else {
      const dx = (px - drag.sx) / disp.w, dy = (py - drag.sy) / disp.h;
      const a = drag.edge, b = (drag.edge + 1) % 4;
      p.corners[a] = [cl(drag.start[a][0] + dx), cl(drag.start[a][1] + dy)];
      p.corners[b] = [cl(drag.start[b][0] + dx), cl(drag.start[b][1] + dy)];
      lx = (p.corners[a][0] + p.corners[b][0]) / 2; ly = (p.corners[a][1] + p.corners[b][1]) / 2;
    }
    p.auto = false;
    drawQuad();
    drawLoupe(lx, ly, px);
  }
  crop.addEventListener('pointermove', moveDrag);
  const endDrag = e => {
    if (!drag || e.pointerId !== drag.id) return;
    handles.forEach(x => x.classList.remove('on')); mids.forEach(x => x.classList.remove('on'));
    drag = null; loupe.hidden = true;
  };
  crop.addEventListener('pointerup', endDrag);
  crop.addEventListener('pointercancel', endDrag);
  function drawLoupe(nx, ny, fingerX) {
    const { photo: { src }, page: p } = current();
    const L = 120, Z = 2.6;
    const lc = loupeCv.getContext('2d');
    const sw = src.width, sh = src.height;
    const r = (L / 2) / (disp.sc * Z); // source px radius
    const cx = nx * sw, cy = ny * sh;
    lc.fillStyle = '#000'; lc.fillRect(0, 0, loupeCv.width, loupeCv.height);
    lc.drawImage(src, cx - r, cy - r, 2 * r, 2 * r, 0, 0, loupeCv.width, loupeCv.height);
    const map = ([x, y]) => [((x * sw - (cx - r)) / (2 * r)) * loupeCv.width, ((y * sh - (cy - r)) / (2 * r)) * loupeCv.height];
    const pts = p.corners.map(map);
    lc.strokeStyle = '#e6c36f'; lc.lineWidth = 2 * dpr;
    lc.beginPath(); pts.forEach((q, i) => (i ? lc.lineTo(q[0], q[1]) : lc.moveTo(q[0], q[1]))); lc.closePath(); lc.stroke();
    const m = loupeCv.width / 2;
    lc.strokeStyle = 'rgba(255,255,255,.9)'; lc.lineWidth = 1.5 * dpr;
    lc.beginPath(); lc.moveTo(m - 10 * dpr, m); lc.lineTo(m + 10 * dpr, m); lc.moveTo(m, m - 10 * dpr); lc.lineTo(m, m + 10 * dpr); lc.stroke();
    const sr = stage.getBoundingClientRect(), cr = crop.getBoundingClientRect();
    const fingerAbs = cr.left + fingerX - sr.left;
    loupe.style.left = (fingerAbs < sr.width / 2 ? sr.width - L - 14 : 14) + 'px';
    loupe.hidden = false;
  }

  return { el: crop, loupe, hint, layout, animate, settle, flashHint, hideHint: () => hint.classList.remove('on') };
}
