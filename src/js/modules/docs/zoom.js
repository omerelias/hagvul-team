// Pinch and double-tap zoom on one page of the viewer.
export function zoomable(box, img, carousel) {
  let s = 1, x = 0, y = 0, lastTap = 0, gesture = null;
  const pts = new Map();
  const apply = (anim) => {
    img.style.transition = anim ? 'transform .22s ease' : 'none';
    img.style.transform = `translate(${x}px,${y}px) scale(${s})`;
    const z = s > 1.02;
    box.classList.toggle('zoomed', z);
    carousel.classList.toggle('locked', z);
  };
  const center = () => { const r = box.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const clampPan = () => {
    const r = box.getBoundingClientRect();
    const mx = Math.max(0, (img.offsetWidth * s - r.width) / 2), my = Math.max(0, (img.offsetHeight * s - r.height) / 2);
    x = Math.max(-mx, Math.min(mx, x)); y = Math.max(-my, Math.min(my, y));
  };
  const zoomAt = (fx, fy, ns) => {
    const [cx, cy] = center();
    const px = fx - cx, py = fy - cy;
    x = px - (px - x) * ns / s; y = py - (py - y) * ns / s; s = ns;
    if (s <= 1.02) { s = 1; x = y = 0; }
    clampPan();
  };
  box.addEventListener('pointerdown', e => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), sx: e.clientX, sy: e.clientY });
    if (pts.size === 2 || s > 1) { try { box.setPointerCapture(e.pointerId); } catch {} }
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      gesture = { d0: Math.hypot(a.x - b.x, a.y - b.y), s0: s, x0: x, y0: y, m0: [(a.x + b.x) / 2, (a.y + b.y) / 2] };
    } else if (pts.size === 1) gesture = { pan: true, x0: x, y0: y, sx: e.clientX, sy: e.clientY };
  });
  box.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (pts.size === 2 && gesture && gesture.d0) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const ns = Math.max(1, Math.min(5, gesture.s0 * d / (gesture.d0 || 1)));
      const [cx, cy] = center();
      const m = [(a.x + b.x) / 2, (a.y + b.y) / 2];
      const qx = (gesture.m0[0] - cx - gesture.x0) / gesture.s0, qy = (gesture.m0[1] - cy - gesture.y0) / gesture.s0;
      s = ns; x = m[0] - cx - ns * qx; y = m[1] - cy - ns * qy;
      clampPan(); apply(false);
      e.preventDefault();
    } else if (pts.size === 1 && s > 1 && gesture && gesture.pan) {
      x = gesture.x0 + (e.clientX - gesture.sx); y = gesture.y0 + (e.clientY - gesture.sy);
      clampPan(); apply(false);
      e.preventDefault();
    }
  });
  const up = e => {
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size < 2 && gesture && gesture.d0) { gesture = null; if (s <= 1.02) { s = 1; x = y = 0; apply(true); } }
    if (!p || e.type === 'pointercancel') return;
    const now = performance.now();
    if (now - p.t < 280 && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 12) {
      if (now - lastTap < 320) { lastTap = 0; if (s > 1) { s = 1; x = y = 0; } else zoomAt(e.clientX, e.clientY, 2.6); apply(true); }
      else lastTap = now;
    }
  };
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
  box.addEventListener('wheel', e => { if (!e.ctrlKey) return; e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.max(1, Math.min(5, s * (e.deltaY < 0 ? 1.15 : 0.87)))); apply(false); }, { passive: false });
}
