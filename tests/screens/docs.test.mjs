// The documents folder, the way people use it: scanning paper with the phone, keeping it up to date, and
// handing an inspector one file. Photos are drawn here: a white page on a dark table.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { bakery, until, nap } from '../harness.mjs';

const day = n => { const d = new Date(); d.setHours(12); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const doc = (id, data) => ({ col: 'files', id, data: { pages: [{ path: `seed/${id}.pdf`, w: 0, h: 0, mime: 'application/pdf' }], thumb: '', size: 900, addedAt: '2026-01-05T08:00:00.000Z', addedBy: 'דנה', addedById: 'emp-dana', note: '', expires: '', ...data } });
const SEED = [
  doc('licence', { title: 'רישיון יצרן', category: 'license', docDate: day(-200), expires: day(5) }),
  doc('water', { title: 'בדיקת מים', category: 'lab', docDate: day(-60), expires: day(300) }),
  doc('old', { title: 'נוהל ישן', category: 'haccp', docDate: day(-40), addedById: undefined }), // from before personal sign-in
];
const stored = async like => (await b.server.sql('select name from storage.objects where name like $1', [like])).map(r => r.name);
async function pdfBytes(pages) { const d = await PDFDocument.create(); for (let i = 0; i < pages; i++) d.addPage([400, 500]); return Buffer.from(await d.save()); }

let b, photo;
// an A4 page as a phone camera sees it from above, a little tilted and turned. mm on the page -> pixel in a 1200x1600 photo
function seen(mx, my) {
  let [x, y, z] = [mx - 105, my - 148.5, 0]; const turn = (a, b, deg) => { const r = deg * Math.PI / 180; return [a * Math.cos(r) - b * Math.sin(r), a * Math.sin(r) + b * Math.cos(r)]; };
  [x, y] = turn(x, y, 4); [y, z] = turn(y, z, 20); [x, z] = turn(x, z, 7); z += 330;
  return [600 + 1250 * x / z, 800 + 1250 * y / z];
}
const box = (x, y, w, h) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(p => seen(...p));
const PAGE = box(0, 0, 210, 297); // the paper's corners in the photo
before(async () => {
  b = await bakery({ rows: SEED });
  for (const s of SEED) await b.server.sql("insert into storage.objects (bucket_id, name, body, mime) values ('hagvul-files', $1, $2, 'application/pdf')", [`seed/${s.id}.pdf`, await pdfBytes(2)]);
  const pg = await b.browser.newPage();
  const ink = [box(25, 20, 40, 25), ...Array.from({ length: 12 }, (_, i) => box(25, 60 + i * 17, 130, 5))]; // a dark logo at the top left, lines of text
  photo = Buffer.from(await pg.evaluate(([page, marks]) => {
    const c = document.createElement('canvas'); c.width = 1200; c.height = 1600; const x = c.getContext('2d');
    x.fillStyle = '#3a2a20'; x.fillRect(0, 0, 1200, 1600);
    const fill = (q, color) => { x.fillStyle = color; x.beginPath(); q.forEach(([a, d], i) => (i ? x.lineTo(a, d) : x.moveTo(a, d))); x.closePath(); x.fill(); };
    fill(page, '#efeadf'); marks.forEach(m => fill(m, '#222'));
    return c.toDataURL('image/jpeg', 0.92).split(',')[1];
  }, [PAGE, ink]), 'base64');
  await pg.close();
});
after(() => b.close());

const pic = (name = 'photo.jpg') => ({ name, mimeType: 'image/jpeg', buffer: photo });
// taps something that opens the camera, and takes the picture
async function shoot(ph, button) {
  const chooser = ph.page.waitForEvent('filechooser');
  await (typeof button === 'string' ? ph.page.locator(button).first() : button).click();
  await (await chooser).setFiles(pic());
  await ph.page.waitForSelector('.dz-crop:visible');
}
const goOn = async ph => { await ph.page.click('.dz-acts .primary:has-text("המשך")'); await ph.page.waitForSelector('.dz-result canvas'); };
const finish = async ph => { await ph.page.click('.dz-acts .primary:has-text("סיום")'); await ph.page.waitForSelector('.dz-finish'); };
const save = ph => ph.page.click('.modal-actions >> text=שמירה לתיקייה');
const byTitle = async title => (await b.rows('files')).find(f => f.title === title);
const more = async ph => { await ph.page.click('.dz-vact:has-text("עוד")'); await ph.page.waitForSelector('.dz-more'); };
const vacts = ph => ph.page.locator('.dz-vacts').innerText();
// what a saved page looks like: size, and how bright it is at some places (0..1 of the width and height)
const look = async (ph, path, spots) => ph.page.evaluate(async ([p, at]) => {
  const im = await createImageBitmap(await window.hg.store.fileBlob(p)), c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const x = c.getContext('2d'); x.drawImage(im, 0, 0);
  return { w: im.width, h: im.height, bright: at.map(([u, v]) => { const d = x.getImageData(Math.round(u * (im.width - 1)), Math.round(v * (im.height - 1)), 1, 1).data; return Math.round((d[0] + d[1] + d[2]) / 3); }) };
}, [path, spots]);

test('a worker scans a paper from the home screen: camera inside the tap, corners found, clean page, on every phone', async () => {
  const boss = await b.phone('dana', { path: 'docs' });
  const loaded = []; // app files this phone asked for
  const y = await b.phone('yossi');
  y.page.on('request', r => { if (/assets\/.*\.js/.test(r.url())) loaded.push(r.url().split('/').pop()); });
  await y.page.reload(); await y.page.waitForSelector('.quick-btn:has-text("סריקת מסמך")'); await nap(300);
  assert.ok(loaded.length > 3 && !loaded.some(f => /^(scanner|viewer|pdf|pack|finish|es)-/.test(f)), 'the home screen stays light: ' + loaded);

  // iPhones open the camera only from inside the tap: the click on the input must come before anything is awaited
  await y.page.evaluate(() => { const real = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') window.__inTap = !!window.event && window.event.type === 'click'; return real.call(this); }; });
  await y.page.evaluate(() => { window.__worker = []; window.Worker = class extends Worker { constructor(u) { super(u); this.addEventListener('message', e => window.__worker.push(e.data.ok ? (e.data.out ? 'page' : 'needs ' + e.data.need) : e.data.err)); } }; });
  await shoot(y, '.quick-btn:has-text("סריקת מסמך")');
  assert.equal(await y.page.evaluate(() => window.__inTap), true);
  assert.equal(await y.page.getAttribute('#dz-cam', 'capture'), 'environment');
  assert.ok(loaded.some(f => /^scanner-/.test(f)));

  await y.page.waitForSelector('.dz-hint.on:has-text("זיהינו את הדף")');
  await nap(700); // the corners glide to their places
  const found = await y.page.evaluate(() => { const [,, w, h] = document.querySelector('.dz-svg').getAttribute('viewBox').split(' ').map(Number); return document.querySelector('.dz-poly').getAttribute('points').split(' ').map(p => { const [x, d] = p.split(',').map(Number); return [x / w, d / h]; }); });
  PAGE.forEach(([px, py], i) => assert.ok(Math.hypot(found[i][0] - px / 1200, found[i][1] - py / 1600) < 0.02, `corner ${i}: ${found[i]}`));

  await goOn(y); assert.deepEqual(await y.page.evaluate(() => window.__worker), ['needs src', 'page'], 'the pixel work runs in a worker'); await finish(y);
  await y.page.fill('#dz_title', 'דוח הדברה ראשון'); await y.page.click('.dz-cat:has-text("הדברה")'); await y.page.click('.dz-explabel >> text=חצי שנה');
  await save(y); await y.page.waitForSelector('.dz-viewer img.ok');
  const f = await until(() => byTitle('דוח הדברה ראשון'), 'the document on the server');
  assert.deepEqual([f.category, f.addedById, f.addedBy, f.docDate, f.pages.length], ['pest', 'emp-yossi', 'יוסי', day(0), 1]); assert.ok(f.expires > day(170)); assert.ok(f.thumb);
  // a flat A4 page again: white to the very edges, no table, the logo solid and in its place, the lines straight
  const p = await look(y, f.pages[0].path, [[0.02, 0.02], [0.98, 0.02], [0.98, 0.98], [0.02, 0.98], [45 / 210, 32 / 297], [27 / 210, 147.5 / 297], [153 / 210, 147.5 / 297]]);
  assert.deepEqual([p.w, p.h], [f.pages[0].w, f.pages[0].h]); assert.ok(Math.abs(p.h / p.w - Math.SQRT2) < 0.01, `${p.w}x${p.h}`);
  assert.ok(p.bright.slice(0, 4).every(v => v > 235), 'edges ' + p.bright); assert.ok(p.bright.slice(4).every(v => v < 60), 'ink ' + p.bright);

  await boss.page.waitForSelector('.dz-row:has-text("דוח הדברה ראשון")'); await boss.page.click('.dz-row:has-text("דוח הדברה ראשון")'); await boss.page.waitForSelector('.dz-viewer img.ok');
  // the PDF: one A4 page holding the very same picture
  await boss.page.evaluate(() => document.addEventListener('click', e => { if (e.target.download) window.__name = e.target.download; }, true));
  const dl = boss.page.waitForEvent('download'); await boss.page.click('.dz-vact:has-text("הורדה")'); const file = await dl;
  assert.equal(await boss.page.evaluate(() => window.__name), 'דוח הדברה ראשון.pdf');
  const bytes = readFileSync(await file.path()), pdf = await PDFDocument.load(bytes), size = pdf.getPage(0).getSize();
  assert.equal(pdf.getPageCount(), 1); assert.ok(Math.abs(size.width - 595) < 1 && Math.abs(size.height - 842) < 1); assert.equal(pdf.getTitle(), 'דוח הדברה ראשון');
  const jpg = Buffer.from((await b.server.sql('select body from storage.objects where name = $1', [f.pages[0].path]))[0].body); assert.ok(bytes.includes(jpg));
  await y.close(); await boss.close();
});

test('two pages: not waiting for the corners, black and white, order, deleting a page by mistake', async () => {
  const x = await b.phone('maya', { path: 'docs/c/haccp' });
  await shoot(x, 'text=סריקה לתיקייה'); await goOn(x); // at once, while the corners are still moving
  await x.page.click('.dz-chip:has-text("שחור-לבן")'); await x.page.waitForSelector('.dz-chip.on:has-text("שחור-לבן")');
  await shoot(x, '.dz-acts >> text=עוד עמוד'); await goOn(x); await x.page.click('.dz-tool:has-text("סיבוב")'); await x.page.waitForSelector('.dz-busy', { state: 'hidden' });
  await x.page.click('.dz-tool:has-text("לפני")'); await x.page.waitForSelector('.dz-scount:has-text("1/2")');
  await x.page.click('.dz-tool:has-text("מחיקה")'); await x.page.waitForFunction(() => document.querySelectorAll('.dz-sp').length === 2);
  await x.page.click('.toast-act:has-text("ביטול")'); await x.page.waitForFunction(() => document.querySelectorAll('.dz-sp').length === 3);
  await finish(x); assert.equal(await x.page.locator('.dz-cat.on').innerText().then(t => /HACCP/.test(t)), true);
  await x.page.fill('#dz_title', 'נוהל ניקיון'); await save(x); await x.page.waitForSelector('.dz-viewer');
  const f = await until(() => byTitle('נוהל ניקיון'), 'saved'); assert.equal(f.pages.length, 2);
  assert.ok(f.pages[0].w > f.pages[0].h, 'the turned page is first'); assert.ok(f.pages[1].h > f.pages[1].w);
  const p = await look(x, f.pages[1].path, [[0.02, 0.02], [0.98, 0.98], [0.02, 0.98]]); assert.ok(p.bright.every(v => v > 240), 'cropped to the paper: ' + p.bright);
  await x.page.click('.dz-vtop .dz-ibtn'); await x.page.waitForSelector('.dz-viewer', { state: 'detached' }); await x.close();
});

test('someone else\'s document: a worker sees and shares it, and is told who may change it; a manager may', async () => {
  const y = await b.phone('yossi', { path: 'docs/f/water' }); await y.page.waitForSelector('.dz-vtitle:has-text("בדיקת מים")');
  assert.match(await vacts(y), /שיתוף/); assert.ok(!/פרטים/.test(await vacts(y)));
  await more(y); const t = await y.text('.dz-more'); assert.ok(!/העברה|מחיקת/.test(t)); assert.match(t, /מי שהוסיף את המסמך \(דנה\) או מנהל/); assert.match(t, /סריקה והחלפה/); await y.close();
  const o = await b.phone('yossi', { path: 'docs/f/old' }); await o.page.waitForSelector('.dz-vtitle:has-text("נוהל ישן")'); assert.ok(!/פרטים/.test(await vacts(o))); await o.close();
  const d = await b.phone('dana', { path: 'docs/f/old' }); await d.page.click('.dz-vact:has-text("עוד")'); await d.page.click('text=העברה לתיקייה אחרת'); await d.page.click('.dz-cats.big .dz-cat:has-text("אחר")');
  await until(async () => (await b.row('files', 'old')).category === 'other', 'moved'); await d.close();
});

test('the one who added a document corrects its details, and does not undo what the manager changed meanwhile', async () => {
  const y = await b.phone('yossi'); const id = (await byTitle('דוח הדברה ראשון')).id; await y.go('docs/f/' + id);
  await y.page.click('.dz-vact:has-text("פרטים")'); await y.page.waitForSelector('#f_note');
  const d = await b.phone('dana', { path: 'docs/f/' + id }); await d.page.click('.dz-vact:has-text("פרטים")'); await d.page.fill('#f_note', 'נבדק'); await d.page.click('.modal-actions .primary');
  await until(() => y.app((hg, i) => hg.store.get('files', i).note === 'נבדק', id), 'the note on the first phone');
  await y.page.fill('#f_title', 'דוח הדברה מתוקן'); await y.page.click('.modal-actions .primary');
  await until(async () => { const r = await b.row('files', id); return r.title === 'דוח הדברה מתוקן' && r.note === 'נבדק'; }, 'both changes');
  await d.page.waitForSelector('.dz-vtitle:has-text("מתוקן")'); await y.close(); await d.close();
});

test('a new version replaces a document that someone else added; deleting it brings the old one back', async () => {
  const y = await b.phone('yossi', { path: 'docs/f/licence' }); await more(y); await shoot(y, 'text=סריקה והחלפה'); await goOn(y); await finish(y);
  assert.equal(await y.page.inputValue('#dz_title'), 'רישיון יצרן'); await y.page.fill('#dz_title', 'רישיון יצרן חדש'); await save(y); await y.page.waitForSelector('.dz-vtitle:has-text("חדש")');
  const f = await until(() => byTitle('רישיון יצרן חדש'), 'the new one'); await until(async () => (await b.row('files', 'licence')).replacedBy === f.id, 'the old one marked');
  const names = [...f.pages.map(p => p.path), f.thumb]; assert.equal((await b.server.sql('select 1 from storage.objects where name = any($1)', [names])).length, 2);
  // deleting: the document first, then its pages leave the server too
  await more(y); await y.page.click('text=מחיקת המסמך'); await y.page.click('.modal-actions .danger'); await y.page.waitForSelector('.dz-viewer', { state: 'detached' });
  await until(async () => !(await b.row('files', f.id)) && !(await b.server.sql('select 1 from storage.objects where name = any($1)', [names])).length, 'document and pages gone');
  assert.ok(!(await b.row('files', 'licence')).replacedBy); assert.equal((await stored('seed/licence.pdf')).length, 1); await y.close();
});

test('deleting without internet: gone here at once, and everywhere when the internet is back', async () => {
  const x = await b.phone('maya'); const f = await byTitle('נוהל ניקיון'); await x.go('docs/f/' + f.id); await x.page.waitForSelector('.dz-viewer img.ok');
  await x.online(false); await more(x); await x.page.click('text=מחיקת המסמך'); await x.page.click('.modal-actions .danger'); await x.page.waitForSelector('text=המסמך נמחק'); await nap(400);
  assert.ok(await b.row('files', f.id)); await x.online(true);
  await until(async () => !(await b.row('files', f.id)), 'the document to go'); await until(async () => !(await stored(f.pages[0].path)).length && !(await stored(f.thumb)).length, 'its pages to go'); await x.close();
});

test('no internet while saving: the scan waits on the phone, survives closing the app, belongs to its owner, and goes up later', async () => {
  const x = await b.phone('maya', { path: 'docs' }); await shoot(x, '.dz-scanbtn'); await goOn(x); await finish(x); await x.page.fill('#dz_title', 'תעודת משלוח');
  b.server.net.down = true;
  try {
    await save(x); await x.page.waitForSelector('.dz-err:has-text("שמורה בטלפון")'); await x.page.click('text=להעלות אחר כך'); await x.page.waitForSelector('.dz-row.draft:has-text("תעודת משלוח")');
    await x.page.reload(); await x.page.waitForSelector('.dz-row.draft:has-text("תעודת משלוח")'); assert.ok(await x.page.locator('.dz-row.draft .dz-thumb.ok').count());
    await x.go('home'); await x.page.waitForSelector('.card.warn:has-text("סריקה ממתינה")');
  } finally { b.server.net.down = false; }
  // another person signs in on this phone: the scan is not theirs to see or to send
  await x.app(hg => { hg.store.me = { id: 'emp-yossi', name: 'יוסי', role: 'staff' }; hg.store.touch('files'); }); await x.page.waitForSelector('.card.warn:has-text("סריקה ממתינה")', { state: 'detached' });
  await x.app(hg => { hg.store.me = { id: 'emp-maya', name: 'מאיה', role: 'staff' }; hg.store.touch('files'); });
  await x.page.click('.card.warn:has-text("סריקה ממתינה") >> text=לנסות עכשיו'); const f = await until(() => byTitle('תעודת משלוח'), 'the scan on the server');
  assert.equal(f.addedById, 'emp-maya'); await x.page.waitForSelector('.card.warn:has-text("סריקה ממתינה")', { state: 'detached' });
  assert.equal((await b.rows('files')).filter(r => r.title === 'תעודת משלוח').length, 1); await x.close();
});

test('the scanner file does not arrive: the photo is not lost, and trying again continues with it', async () => {
  const x = await b.phone('yossi'); let blocked = true;
  await x.context.route(/assets\/scanner-/, r => (blocked ? r.abort() : r.continue()));
  const chooser = x.page.waitForEvent('filechooser'); await x.page.click('.quick-btn:has-text("סריקת מסמך")'); await (await chooser).setFiles(pic());
  await x.page.waitForSelector('.modal:has-text("מחכה כאן")'); blocked = false; await x.page.click('.modal-actions .primary'); await x.page.waitForSelector('.dz-crop:visible');
  await x.page.click('.dz-stop .dz-ibtn'); await x.page.click('.modal-actions .danger'); await x.page.waitForSelector('.dz-scan', { state: 'detached' }); await x.close();
});

test('the exterminator\'s visit: scanning his report from the home screen links it to the visit and stays there', async () => {
  await b.server.sql("insert into public.hagvul_docs (col, id, data) values ('pest', 'v1', $1)", [JSON.stringify({ date: day(0), company: 'מדביר לדוגמה', by: 'דנה', byId: 'emp-dana' })]);
  const done = (await byTitle('דוח הדברה מתוקן')).id; await b.server.sql("update public.hagvul_docs set data = data || $1, rev = nextval('public.hagvul_rev') where id = $2", [JSON.stringify({ docDate: '2020-01-01', addedAt: '2020-01-01T08:00:00.000Z' }), done]);
  const d = await b.phone('dana'); await shoot(d, d.page.locator('.card:has-text("לסרוק את דוח המדביר") >> text=סריקה').last()); await goOn(d); await finish(d); await save(d);
  const f = await until(async () => (await b.rows('files')).find(r => r.linkId === 'v1'), 'the linked report'); assert.deepEqual([f.linkCol, f.category, f.docDate], ['pest', 'pest', day(0)]); assert.match(f.title, /מדביר לדוגמה/);
  await d.page.waitForSelector('.dz-scan', { state: 'detached' }); assert.ok(!/docs/.test(d.page.url())); await d.page.waitForSelector('.card:has-text("לסרוק את דוח המדביר")', { state: 'detached' });
  await d.close(); await b.server.sql("update public.hagvul_docs set deleted = true where id = 'v1'");
});

test('uploading a PDF, finding it, and the renewal card', async () => {
  const d = await b.phone('dana', { path: 'docs' }); const chooser = d.page.waitForEvent('filechooser'); await d.page.click('text=העלאת קובץ');
  await (await chooser).setFiles([{ name: 'kashrut_2026.pdf', mimeType: 'application/pdf', buffer: await pdfBytes(3) }]); await d.page.waitForSelector('.dz-finish'); assert.equal(await d.page.inputValue('#dz_title'), 'kashrut 2026');
  await d.page.fill('#dz_title', 'תעודת כשרות'); await d.page.click('.dz-cat:has-text("כשרות")'); await d.page.fill('#dz_exp', day(3)); await save(d); await d.page.waitForSelector('.dz-vpdf');
  const f = await until(() => byTitle('תעודת כשרות'), 'saved'); assert.equal(f.pages[0].mime, 'application/pdf');
  await d.page.click('.dz-vpdf .btn'); await until(async () => (await d.opened()).length === 1, 'the file to open');
  await d.go('docs'); await d.page.fill('.search input', 'כשרות דנה'); await d.page.waitForSelector('text=נמצא מסמך אחד'); await d.page.click('.dz-row:has-text("תעודת כשרות")'); await d.page.waitForSelector('.dz-viewer');
  await d.go('home'); await d.page.waitForSelector('.card:has-text("מסמכים לחידוש") .dz-wrow:has-text("תעודת כשרות") >> text=עוד 3 ימים'); await d.close();
});

test('the inspector pack: one PDF with a cover, contents, and uploaded PDFs inside; unknown facts are left out', async () => {
  const pack = async (ph, file) => {
    await ph.go('docs/pack'); await ph.page.click('.dz-preset:has-text("הכול")'); await ph.page.click('.dz-pbar .primary'); await ph.page.waitForSelector('.dz-ready', { timeout: 15000 });
    const dl = ph.page.waitForEvent('download'); await ph.page.click('.modal-actions >> text=הורדה'); return PDFDocument.load(readFileSync(await (await dl).path()));
  };
  const y = await b.phone('yossi'); await y.page.evaluate(() => { window.__drawn = []; const f = CanvasRenderingContext2D.prototype.fillText; CanvasRenderingContext2D.prototype.fillText = function (s, ...a) { window.__drawn.push(String(s)); return f.call(this, s, ...a); }; });
  const drawn = () => y.page.evaluate(() => window.__drawn.splice(0).join('\n'));
  const docs = (await b.rows('files')).filter(f => !f.replacedBy); let want = 1; for (const f of docs) for (const p of f.pages) want += p.mime !== 'application/pdf' ? 1 : /^seed/.test(p.path) ? 2 : 3;
  assert.equal((await pack(y)).getPageCount(), want);
  let t = await drawn(); assert.match(t, /רחוב הדוגמה 1/); assert.match(t, /רישיון יצרן מס׳ 000000/); assert.match(t, /תעודת כשרות/);
  await b.server.sql("update public.hagvul_docs set data = '{}', rev = nextval('public.hagvul_rev') where col = 'settings'"); await until(() => y.app(hg => !hg.ctx.business().address), 'the facts to go');
  await y.go('home'); await pack(y); t = await drawn(); assert.ok(!/undefined|רישיון יצרן מס׳|הדוגמה/.test(t), t.slice(0, 300)); assert.match(t, /מאפיית הגבול · עמוד 1 מתוך 1/); await y.close();
});

test('no errors along the way', () => assert.deepEqual(b.problems, []));
