# מאפיית הגבול · אפליקציית צוות — module contract

Mobile-first Hebrew (RTL) PWA for the staff of "מאפיית הגבול" — the famous 24h-ish sambousak
bakery at Yefet 262, Jaffa (on the Bat Yam border). Vanilla JS ES modules, no build step, no
framework. Phones first (360–430px wide), works on a desktop too. Day + night shifts; the bakery
is open until ~03:00, so a "work day" can cross midnight.

People: the owners/managers. **לידור, אריק וקובי** order the goods (raw materials) from suppliers.
Other staff: bakers (אופים), dough (בצקים), counter/cashier (קופה/דלפק), cleaning (ניקיון).

## Files (already written — read them before coding, do not edit unless your task says so)
- `js/store.js` — data store. `store.list(col)`, `store.get(col,id)`, `store.put(col, doc)` (create when no id / replace), `store.update(col,id,patch)` (shallow merge), `store.remove(col,id)`, `store.on(cols, cb) -> off`. Every doc returned has `id`, `_at` (ISO time of last write) and `_by` (name of last writer). Writes are instant locally and sync to all phones. **One document per list item** (never one big doc holding an array that several people edit). Never seed data from the client — the empty state must be handled (seed data is inserted server-side).
- `js/ui.js` — UI kit. Read it fully. Key: `h(tag, attrs, ...children)` (safe: strings become text), `mount`, `clear`, `modal`, `formDialog`, `form`, `confirmDialog`, `toast`, `stepper`, `tabs`, `section`, `card`, `pill`, `avatar`, `ring`, `empty`, `live(store, cols, root, render)` (re-render on change without killing focus), dates (`todayISO`, `addDays`, `weekStart`, `fmtDate`, `fmtDayDate`, `fmtTime`, `fmtDateTime`, `relTime`, `DAYS`, `DAYS_SHORT`, `daysBetween`, `parseISO`, `isoDate`), WhatsApp (`normPhone`, `waLink`, `openWhatsApp`, `shareText`), `download`, `haptic`, `fmtQty`, `colorFor`.
- `js/app.js` — shell, router, home dashboard, identity, settings. Owns the `employees` collection.
- `css/app.css` — design system. Reuse its classes: `.card`, `.card.framed|alert|warn|good`, `.card-head`, `.btn` (`primary|gold|wa|danger|ghost|sm|big|block`), `.fab`, `.chip(.on)`, `.chips`, `.pill(.ok|warn|bad|info|gold)`, `.tabs/.tab`, `.list/.li/.li-main/.li-title/.li-sub/.li-emoji`, `.check(.on)`, `.row(.wrap|.line)`, `.grow`, `.muted`, `.num`, `.kpis/.kpi`, `.search`, `.sec`, `.empty`, `.print-only`, `.no-print`. Your module may add its own CSS **only** by injecting one `<style id="css-<moduleid>">` on first render, with every selector prefixed by `.m-<moduleid>` (put that class on your root). Use the CSS variables (`--brown`, `--gold`, `--card`, `--line`, `--ok`, `--bad`...) so dark mode keeps working.

## A module file: `js/modules/<id>.js`
```js
export default {
  id: 'orders', title: 'הזמנות סחורה',
  // Draw the screen into root (already emptied). ctx.params = path parts after the id
  // (#/orders/suppliers -> ['suppliers']). Return a cleanup function (unsubscribe!).
  render(root, ctx) { ... return () => {...} },
  // Home-screen cards. Called on every data change, must be fast and never throw.
  // Return [] when there is nothing worth showing. order: lower = higher on the page (urgent ~10, normal ~50).
  widgets(ctx) { return [{ order: 20, el: ui.card(...) }] },
  // Big shortcut buttons on the home screen (keep to 1–2 per module).
  quick(ctx) { return [{ emoji: '🧺', label: 'להזמנה', run: ctx => ctx.nav('orders') }] },
  // Number badge on the bottom nav (or null).
  badge(ctx) { return null },
  // ...plus any functions other modules may call through ctx.module('<id>').
};
```
`ctx` = `{ store, ui, CONFIG, me(), isManager(), employees(), allEmployees(), empName(id), editEmployee(emp|null), nav(path), module(id), params, setTitle(text) }`.
`me()` → the current employee doc `{id, name, phone, role:'manager'|'staff', jobs:[...], color, maxShifts}`.
Import only `../store.js` and `../ui.js` if you need them directly (prefer ctx). **Never import app.js.**

Sub-navigation inside a module: use `ctx.nav('orders/suppliers')` (hash routes) or local tab state — either is fine, but the back button should feel natural.

## Rules
- All text Hebrew, warm and short, the voice of a family bakery. Numbers/phones in `.num` (LTR isolate).
- Untrusted data (names, notes) is set only through `h()` children / textContent — never `innerHTML` with data.
- Touch targets ≥ 40px. One-hand use. Everything reachable in ≤ 2 taps from the module root.
- Re-render with `ui.live(...)` or by patching; never lose a half-typed input.
- Managers (`ctx.isManager()`) can edit settings-like things (suppliers, shift types, templates). Everyone can do the daily work (add to the list, check a task, log a temperature, write a note).
- Handle the empty state beautifully (first day with no data) with a clear first action.
- No external libraries unless truly needed; if needed, dynamic `import()` from `https://cdn.jsdelivr.net/npm/...+esm` and degrade gracefully when offline.
- Dates: day strings are local `yyyy-mm-dd` (`ui.todayISO()`); timestamps ISO strings (`new Date().toISOString()`).

## Collections (all modules) — the source of truth for names
- `employees` (core): `{name, phone, role, jobs[], color, active, maxShifts}`
- orders: `suppliers {name, contact, phone, days:[0-6 order days], cutoff:'HH:MM', minOrder, note, emoji}`,
  `products {name, unit, supplierId, par (target stock), step, category, emoji}`,
  `cart` — the shared list, **doc id = productId** (or a generated id for free-text items): `{productId|null, name, unit, supplierId|null, qty, note, addedBy, addedAt}`,
  `orders` — history: `{supplierId, supplierName, lines:[{productId,name,qty,unit,note}], sentBy, sentAt, status:'sent'|'received'|'partial', receivedBy, receivedAt, issues}`
- schedule: `shiftTypes {name, start:'HH:MM', end:'HH:MM', color, need:[7 numbers, per weekday], jobs?:[], order}`,
  `assign` — doc id `${date}_${shiftTypeId}_${empId}`: `{date, shiftId, empId, job?}`,
  `avail` — doc id `${weekStartISO}_${empId}`: `{weekStart, empId, marks:{ '<date>|<shiftId>': 'no'|'prefer' }, note, submittedAt}`,
  `weeks` — doc id `${weekStartISO}`: `{published:bool, publishedAt, publishedBy, note}`,
  `swaps` — `{assignId, date, shiftId, fromEmp, toEmp|null, status:'open'|'taken'|'approved'|'cancelled', note}`
- safety: `checks {area, title, freq:'daily'|'weekly'|'monthly', when:'open'|'close'|'any', order, ref}`,
  `checkLogs` — doc id `${dateISO}_${checkId}` (weekly: `${weekStartISO}_${checkId}`, monthly: `${yyyy-mm}_${checkId}`): `{period, checkId, ok:true, by, at, note}`,
  `fridges {name, kind:'fridge'|'freezer', min, max, order}`, `temps {fridgeId, value, by, at, action}`,
  `pest {date, company, findings, nextDate, by}`, `actions {title, ref, due, status:'open'|'done', owner, doneAt, doneBy, note}`
- docs (scanned documents folder): `files {title, category, pages:[{path, w, h, mime}], docDate, expires, note, size, linkCol?, linkId?}` — the binary pages live in file storage via `store.uploadFile(blob, ext) -> path`, `store.fileUrl(path)`, `store.fileBlob(path)`, `store.deleteFile(path)`
- board: `posts {text, kind:'note'|'handoff'|'urgent'|'missing'|'praise', by, byId, at, pinned, acks:[empId], shiftDate}`

## Cross-module hooks
- `ctx.module('orders')?.addToCart(ctx, { name, qty, unit, productId?, supplierId?, note? })` → adds/merges into the shared list and toasts. Board uses it for "נגמר X".
- `ctx.module('schedule')?.shiftsOn(ctx, dateISO)` → `[{shift, emps:[employee]}]`, and `?.myNextShift(ctx)` → `{date, shift}|null`.
- `ctx.module('docs')?.openScan(ctx, { category, title, linkCol, linkId })` → opens the scanner prefilled (e.g. safety's pest visit attaches the pest-control report); `?.listFor(ctx, {category|linkCol,linkId})` → files docs.
- Safety links to the documents folder via `ctx.nav('docs')`; docs links back via `ctx.nav('safety')`.

## Real context worth using
Menu (TV board, prices from a Google Sheet): sambousak 24₪ (בולגרית, בולגרית וצהובה, צהובה ורוטב פיצה,
צהובה בצל ופטריות, תפוחי אדמה, תפו״א וחציל, תפו״א ופטריות, גבינה מותכת ופטריות, בולגרית ותרד), סמבוסק נוטלה 17,
פיצה 14, מאפה בצל ופטריות 16, בורקס טורקי 24, פיתה שומשום מתוק / זעתר 7, תוספות (ביצה, שמנת, בולגרית, טונה, זיתים, תירס,
פטריות, עגבניה, בצל), טוסט בהרכבה 37 (קטשופ, רוטב פיצה, קלמטה, אריסה, סחוג...), פרעצל 6, בייגל ירושלמי 7,
שתייה קלה 10, אייס קפה 18, מים 8, סודה 8, אספרסו 10, הפוך 12.

Health-ministry inspection (18/11/2026, Tel Aviv district) findings the bakery committed to fix — the safety
module exists to make sure the next inspection is spotless:
1.1.1 broken wall tiles in dry storage (fix by 30/1/2027) · 1.1.2 flour-room floor dirty (pests found in spilled flour) ·
1.2.1 unlabeled boxes of raw materials / in-process products, open unlabeled packs in the freezer, grated cheese & olives unlabeled
(cheese is grated for the same day only) · 1.2.4 cobwebs on raw materials (salt) in dry storage · 1.3.3 bag tied under the
cooling unit above the dough sheeter · 2.1.4 floors dirty in most departments (cleaner was absent 2 days — need a backup) ·
2.2.1 moldy / crumbling wooden dough trays (new ones ordered, by 30/1/2027) · 2.3.13 cleaning chemicals above the egg fridge
and on the dishwashing-room floor · 2.6.1 flies in the wash room — drains + pest control · 5.6 soap, paper and bin at the
toilet exit sink; toilet paper · 5.7 staff dining room dirty and used as storage · 8.29 pest-control file must be shown;
monthly pest reports uploaded to the food-service portal · since Aug 2026 every food manufacturer must run a self-quality
system based on HACCP principles (in progress, almost done).
