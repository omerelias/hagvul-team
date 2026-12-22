// Finding the sheet of paper in a photo, and the geometry of flattening it.
//   detectQuad(canvas) -> its four corners   homography(dst, src) -> the matrix   aspectWH(corners) -> true width/height
import { canvasEl } from './images.js';

// homography that maps dst points (u,v) onto src points (x,y): solve the 8x8 system
export function homography(dst, src) {
  const A = [], B = [];
  for (let i = 0; i < 4; i++) {
    const [u, v] = dst[i], [x, y] = src[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x]); B.push(x);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y]); B.push(y);
  }
  const n = 8;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]];
    const d = A[c][c] || 1e-12;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = A[r][c] / d;
      if (!k) continue;
      for (let j = c; j < n; j++) A[r][j] -= k * A[c][j];
      B[r] -= k * B[c];
    }
  }
  return B.map((b, i) => b / (A[i][i] || 1e-12));
}

// True width/height of the photographed rectangle, undoing perspective (Zhang & He, "Whiteboard
// scanning"): estimates the camera focal length from the quad, principal point at the image centre.
// q = [TL, TR, BR, BL] in source pixels. Returns null when there's too little perspective to tell.
export function aspectWH(q, sw, sh) {
  const P = ([x, y]) => [x - sw / 2, y - sh / 2, 1];
  const m1 = P(q[0]), m2 = P(q[1]), m4 = P(q[2]), m3 = P(q[3]);
  const cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const c14 = cr(m1, m4);
  const k2 = dot(c14, m3) / dot(cr(m2, m4), m3), k3 = dot(c14, m2) / dot(cr(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]), n3 = m3.map((v, i) => k3 * v - m1[i]);
  const den = n2[2] * n3[2];
  if (!isFinite(den) || Math.abs(den) < 1e-6) return null;
  const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / den;
  const diag = Math.hypot(sw, sh);
  if (!(f2 > 0) || Math.sqrt(f2) < diag * 0.3 || Math.sqrt(f2) > diag * 8) return null;
  const r = Math.sqrt((n2[0] ** 2 + n2[1] ** 2 + f2 * n2[2] ** 2) / (n3[0] ** 2 + n3[1] ** 2 + f2 * n3[2] ** 2));
  return isFinite(r) && r > 0.2 && r < 5 ? r : null;
}

// ---------- paper detection ----------
export const FULL = [[0, 0], [1, 0], [1, 1], [0, 1]];
export const INSET = [[0.06, 0.06], [0.94, 0.06], [0.94, 0.94], [0.06, 0.94]];
const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
const triArea = (a, b, c) => Math.abs(cross(a, b, c)) / 2;
export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
function hull(pts) {
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const lo = [], up = [];
  for (const p of pts) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  lo.pop(); up.pop();
  return lo.concat(up);
}
function maxQuad(H) {
  let pts = H;
  if (pts.length > 90) { const k = pts.length / 90; pts = Array.from({ length: 90 }, (_, i) => pts[Math.floor(i * k)]); }
  const n = pts.length;
  if (n < 4) return null;
  let best = -1, bq = null;
  for (let i = 0; i < n; i++) for (let k = i + 2; k < n; k++) {
    let a1 = -1, j1 = -1, a2 = -1, j2 = -1;
    for (let j = i + 1; j < k; j++) { const a = triArea(pts[i], pts[j], pts[k]); if (a > a1) { a1 = a; j1 = j; } }
    for (let j = k + 1; j < n + i; j++) { const jj = j % n; const a = triArea(pts[i], pts[k], pts[jj]); if (a > a2) { a2 = a; j2 = jj; } }
    if (j1 < 0 || j2 < 0) continue;
    if (a1 + a2 > best) { best = a1 + a2; bq = [pts[i], pts[j1], pts[k], pts[j2]]; }
  }
  return bq && { quad: bq, area: best };
}
function orderCorners(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  const s = [...q].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let t = 0;
  for (let i = 1; i < 4; i++) if (s[i][0] + s[i][1] < s[t][0] + s[t][1]) t = i;
  return [0, 1, 2, 3].map(i => s[(t + i) % 4]); // TL, TR, BR, BL
}
// -> 4 normalized corners [TL,TR,BR,BL] or null
export function detectQuad(srcCanvas) {
  const S = 400, sc = S / Math.max(srcCanvas.width, srcCanvas.height);
  const w = Math.max(8, Math.round(srcCanvas.width * sc)), hh = Math.max(8, Math.round(srcCanvas.height * sc));
  const c = canvasEl(w, hh), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(srcCanvas, 0, 0, w, hh);
  const d = x.getImageData(0, 0, w, hh).data, N = w * hh;
  let g = new Float32Array(N);
  for (let i = 0, j = 0; i < N; i++, j += 4) g[i] = 0.299 * d[j] + 0.587 * d[j + 1] + 0.114 * d[j + 2];
  for (let pass = 0; pass < 2; pass++) { // 3x3 box blur twice
    const o = new Float32Array(N);
    for (let y = 0; y < hh; y++) for (let xx = 0; xx < w; xx++) {
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) { const yy = y + dy; if (yy < 0 || yy >= hh) continue; for (let dx = -1; dx <= 1; dx++) { const x2 = xx + dx; if (x2 < 0 || x2 >= w) continue; s += g[yy * w + x2]; n++; } }
      o[y * w + xx] = s / n;
    }
    g = o;
  }
  const hist = new Float64Array(256);
  for (let i = 0; i < N; i++) hist[g[i] | 0]++;
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wB += hist[t]; if (!wB) continue;
    const wF = N - wB; if (!wF) break;
    sB += t * hist[t];
    const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF);
    if (v > best) { best = v; thr = t; }
  }
  const mask = new Uint8Array(N);
  for (let i = 0; i < N; i++) mask[i] = g[i] > thr ? 1 : 0;
  // largest bright connected component
  const lab = new Int32Array(N), stack = new Int32Array(N);
  let cur = 0, bestLab = 0, bestCount = 0;
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lab[i]) continue;
    cur++; let sp = 0, count = 0; stack[sp++] = i; lab[i] = cur;
    while (sp) {
      const p = stack[--sp]; count++;
      const px = p % w, py = (p / w) | 0;
      if (px > 0 && mask[p - 1] && !lab[p - 1]) { lab[p - 1] = cur; stack[sp++] = p - 1; }
      if (px < w - 1 && mask[p + 1] && !lab[p + 1]) { lab[p + 1] = cur; stack[sp++] = p + 1; }
      if (py > 0 && mask[p - w] && !lab[p - w]) { lab[p - w] = cur; stack[sp++] = p - w; }
      if (py < hh - 1 && mask[p + w] && !lab[p + w]) { lab[p + w] = cur; stack[sp++] = p + w; }
    }
    if (count > bestCount) { bestCount = count; bestLab = cur; }
  }
  if (bestCount < 0.1 * N || bestCount > 0.97 * N) return null;
  const pts = [];
  for (let y = 0; y < hh; y++) {
    let a = -1, b = -1;
    for (let xx = 0; xx < w; xx++) if (lab[y * w + xx] === bestLab) { if (a < 0) a = xx; b = xx; }
    if (a >= 0) { pts.push([a, y]); if (b !== a) pts.push([b + 1, y]); }
  }
  const H = hull(pts);
  const mq = maxQuad(H);
  if (!mq || mq.area < 0.1 * N) return null;
  // the blob must really look like a sheet: the quad should fill most of its hull
  let hullArea = 0; for (let i = 0; i < H.length; i++) { const a = H[i], b = H[(i + 1) % H.length]; hullArea += a[0] * b[1] - b[0] * a[1]; }
  hullArea = Math.abs(hullArea) / 2;
  if (mq.area < 0.8 * hullArea) return null;
  const qd = orderCorners(mq.quad).map(([px, py]) => [px / w, (py + 0.5) / hh]);
  const cx = qd.reduce((a, c) => a + c[0], 0) / 4, cy = qd.reduce((a, c) => a + c[1], 0) / 4;
  return qd.map(([px, py]) => [Math.min(1, Math.max(0, px + (cx - px) * 0.009)), Math.min(1, Math.max(0, py + (cy - py) * 0.009))]);
}
