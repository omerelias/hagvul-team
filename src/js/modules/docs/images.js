// Pictures as canvases: opening a photo, shrinking, turning, saving as JPEG.
export const canvasEl = (w, hh) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(hh)); return c; };
export const toBlob = (cv, type = 'image/jpeg', q = 0.82) => new Promise((res, rej) => cv.toBlob(b => b ? res(b) : rej(new Error('encode failed')), type, q));

export async function decodeImage(blob, maxSide = 2400) {
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = canvasEl(img.naturalWidth * sc, img.naturalHeight * sc);
    const x = c.getContext('2d');
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}
export function smallCanvas(src, maxW = 160) {
  const sc = Math.min(1, maxW / Math.max(src.width, src.height));
  const c = canvasEl(src.width * sc, src.height * sc);
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  return c;
}
export function rotated(cv, rot) {
  if (!rot) return cv;
  const odd = rot % 2;
  const c = canvasEl(odd ? cv.height : cv.width, odd ? cv.width : cv.height);
  const x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(rot * Math.PI / 2); x.drawImage(cv, -cv.width / 2, -cv.height / 2);
  return c;
}
