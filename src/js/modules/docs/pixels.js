// The heavy pixel work of a scan: flattening the page and cleaning it up. It runs in a Web Worker so the
// screen never freezes, and on the main thread when a worker can't start.

// The worker is made from this function's own source text, so it must not use anything from outside itself.
function pixels() {
  function warpRGBA(src, sw, sh, M, ow, oh) {
    const out = new Uint8ClampedArray(ow * oh * 4);
    const a = M[0], b = M[1], c = M[2], d = M[3], e = M[4], f = M[5], g = M[6], hh = M[7];
    const maxX = sw - 1.001, maxY = sh - 1.001, row = sw * 4;
    let o = 0;
    for (let v = 0; v < oh; v++) {
      const vy = v + 0.5;
      const bx = b * vy + c, ey = e * vy + f, hy = hh * vy + 1;
      for (let u = 0; u < ow; u++) {
        const ux = u + 0.5;
        const den = g * ux + hy;
        let x = (a * ux + bx) / den - 0.5, y = (d * ux + ey) / den - 0.5;
        if (x < 0) x = 0; else if (x > maxX) x = maxX;
        if (y < 0) y = 0; else if (y > maxY) y = maxY;
        const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
        const i00 = y0 * row + x0 * 4, i01 = i00 + row;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        out[o] = src[i00] * w00 + src[i00 + 4] * w10 + src[i01] * w01 + src[i01 + 4] * w11;
        out[o + 1] = src[i00 + 1] * w00 + src[i00 + 5] * w10 + src[i01 + 1] * w01 + src[i01 + 5] * w11;
        out[o + 2] = src[i00 + 2] * w00 + src[i00 + 6] * w10 + src[i01 + 2] * w01 + src[i01 + 6] * w11;
        out[o + 3] = 255;
        o += 4;
      }
    }
    return out;
  }
  // background (paper brightness) map: max-pool to a coarse grid (drops the text), widen, blur, upsample
  function bgMap(gray, w, hh) {
    const s = Math.max(2, Math.round(Math.max(w, hh) / 260));
    const bw = Math.ceil(w / s), bh = Math.ceil(hh / s);
    let A = new Float32Array(bw * bh);
    for (let y = 0; y < hh; y++) {
      const by = (y / s) | 0, ro = y * w;
      for (let x = 0; x < w; x++) {
        const k = by * bw + ((x / s) | 0), v = gray[ro + x];
        if (v > A[k]) A[k] = v;
      }
    }
    const maxf = (src, r) => {
      const t = new Float32Array(src.length), o = new Float32Array(src.length);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let m = 0; for (let k = -r; k <= r; k++) { const xx = Math.min(bw - 1, Math.max(0, x + k)); const v = src[y * bw + xx]; if (v > m) m = v; }
        t[y * bw + x] = m;
      }
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let m = 0; for (let k = -r; k <= r; k++) { const yy = Math.min(bh - 1, Math.max(0, y + k)); const v = t[yy * bw + x]; if (v > m) m = v; }
        o[y * bw + x] = m;
      }
      return o;
    };
    const blur = (src, r) => {
      const t = new Float32Array(src.length), o = new Float32Array(src.length);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let sum = 0, n = 0; for (let k = -r; k <= r; k++) { const xx = x + k; if (xx < 0 || xx >= bw) continue; sum += src[y * bw + xx]; n++; }
        t[y * bw + x] = sum / n;
      }
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) {
        let sum = 0, n = 0; for (let k = -r; k <= r; k++) { const yy = y + k; if (yy < 0 || yy >= bh) continue; sum += t[yy * bw + x]; n++; }
        o[y * bw + x] = sum / n;
      }
      return o;
    };
    // a big dark area (a logo, a black heading) is ink and not badly lit paper: without a floor it came out hollow
    const paper = Array.from(A).sort((a, b) => a - b)[Math.floor(A.length * 0.9)];
    for (let i = 0; i < A.length; i++) if (A[i] < paper * 0.4) A[i] = paper * 0.4;
    A = maxf(A, 2);
    A = blur(blur(A, 3), 3);
    const out = new Float32Array(w * hh);
    for (let y = 0; y < hh; y++) {
      let gy = (y + 0.5) / s - 0.5; if (gy < 0) gy = 0; if (gy > bh - 1) gy = bh - 1;
      const y0 = gy | 0, y1 = Math.min(bh - 1, y0 + 1), fy = gy - y0;
      for (let x = 0; x < w; x++) {
        let gx = (x + 0.5) / s - 0.5; if (gx < 0) gx = 0; if (gx > bw - 1) gx = bw - 1;
        const x0 = gx | 0, x1 = Math.min(bw - 1, x0 + 1), fx = gx - x0;
        const top = A[y0 * bw + x0] * (1 - fx) + A[y0 * bw + x1] * fx;
        const bot = A[y1 * bw + x0] * (1 - fx) + A[y1 * bw + x1] * fx;
        out[y * w + x] = top * (1 - fy) + bot * fy;
      }
    }
    return out;
  }
  function filterRGBA(src, w, hh, mode) {
    const n = w * hh, out = new Uint8ClampedArray(n * 4);
    if (mode === 'orig') { out.set(src); return out; }
    const gray = new Float32Array(n);
    for (let i = 0, j = 0; i < n; i++, j += 4) gray[i] = 0.299 * src[j] + 0.587 * src[j + 1] + 0.114 * src[j + 2];
    const bg = bgMap(gray, w, hh);
    for (let i = 0, j = 0; i < n; i++, j += 4) {
      const b = bg[i] < 24 ? 24 : bg[i];
      if (mode === 'color') {
        for (let k = 0; k < 3; k++) {
          let v = src[j + k] / b; v = (v - 0.12) / 0.83; if (v < 0) v = 0; if (v > 1) v = 1;
          out[j + k] = 255 * Math.pow(v, 1.15);
        }
        const m = (out[j] + out[j + 1] + out[j + 2]) / 3;
        for (let k = 0; k < 3; k++) out[j + k] = m + (out[j + k] - m) * 1.25;
      } else if (mode === 'bw') {
        let t = (gray[i] / b - 0.66) / 0.12; if (t < 0) t = 0; if (t > 1) t = 1;
        out[j] = out[j + 1] = out[j + 2] = 255 * t;
      } else { // 'doc'
        let t = (gray[i] / b - 0.32) / 0.58; if (t < 0) t = 0; if (t > 1) t = 1;
        t = t * t * (3 - 2 * t);
        out[j] = out[j + 1] = out[j + 2] = 255 * t;
      }
      out[j + 3] = 255;
    }
    return out;
  }
  function workerMain(st, m) {
    if (m.op === 'drop') { st.src = st.warp = null; st.srcKey = st.warpKey = null; return {}; }
    if (m.op === 'warp') {
      if (m.src) { st.srcKey = m.srcKey; st.src = new Uint8ClampedArray(m.src); st.sw = m.sw; st.sh = m.sh; }
      if (st.srcKey !== m.srcKey || !st.src) return { need: 'src' };
      st.warp = warpRGBA(st.src, st.sw, st.sh, m.H, m.ow, m.oh); st.warpKey = m.key; st.ow = m.ow; st.oh = m.oh;
    } else if (m.op === 'filter') {
      if (st.warpKey !== m.key || !st.warp) return { need: 'warp' };
    }
    const out = filterRGBA(st.warp, st.ow, st.oh, m.filter);
    return { out: out.buffer, w: st.ow, h: st.oh };
  }
  const st = {};
  return m => workerMain(st, m);
}
const WORKER_SRC = `const run=(${pixels})();` +
  'onmessage=e=>{const m=e.data;try{const r=run(m);postMessage(Object.assign({id:m.id,ok:true},r),r.out?[r.out]:[]);}catch(err){postMessage({id:m.id,ok:false,err:String(err&&err.message||err)});}};';
let W = null, wSeq = 0, here = null; // W: null = not started yet, false = doesn't work on this phone
const wPending = new Map();
function getWorker() {
  if (W !== null) return W;
  try {
    const url = URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' }));
    W = new Worker(url);
    W.onmessage = e => { const p = wPending.get(e.data.id); if (!p) return; wPending.delete(e.data.id); e.data.ok ? p.res(e.data) : p.rej(new Error(e.data.err)); };
    W.onerror = e => { e.preventDefault && e.preventDefault(); W = false; wPending.forEach(p => p.rej(new Error('worker failed'))); wPending.clear(); };
  } catch { W = false; }
  return W;
}
// the worker is unhappy: from now on the work is done here
export const giveUpWorker = () => { W = false; };
// one step for the worker: {op:'warp'|'filter'|'drop', ...} -> {out, w, h} or {need:'src'|'warp'} when it forgot
export function job(m, transfer = []) {
  const w = getWorker();
  if (!w) return new Promise((res, rej) => setTimeout(() => { try { res((here = here || pixels())(m)); } catch (e) { rej(e); } }, 20));
  const msg = { ...m, id: ++wSeq };
  return new Promise((res, rej) => { wPending.set(msg.id, { res, rej }); w.postMessage(msg, transfer); });
}
