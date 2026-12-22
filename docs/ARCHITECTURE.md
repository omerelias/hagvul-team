# איך האפליקציה בנויה · How the app is built

Mobile-first Hebrew (RTL) PWA for a bakery team: goods orders over WhatsApp, shift schedule, food safety, scanned
documents, team board. Vanilla ES modules, bundled by esbuild. No framework.

**No facts about the bakery's inspections, licence, people, phones or suppliers in this repository.** They live in
the database (`settings/business`, the collections below). The built site is public: anyone can read its code.

## Layers
| | |
|---|---|
| `sql/schema.sql` | The server. Phones call functions, never tables. Sign-in, roles, stamping, history. **The rules live in `hagvul_rule`.** |
| `src/js/core/store.js` | Data as the screens see it. `ops.js` = what changed, `db.js` = IndexedDB, `api.js` = network. |
| `src/js/ui/index.js` | UI kit: `h()`, sheets, forms, toasts, dates, WhatsApp. |
| `src/js/app/` | Frame, home, sign-in, team & links, settings, install/update. `context.js` = the `ctx` every screen gets. |
| `src/js/modules/<id>/index.js` | One area of the app. Loaded as its own file. Other files of the module sit next to it. |
| `src/css/app.css`, `src/css/modules/<id>.css` | Design system; each module's own rules, all prefixed `.m-<id>`. |
| `tests/` | `unit/` = rules and sync arithmetic on the real schema (in-process Postgres). `screens/` = real phones (Playwright). |

## Data
`store.list(col, {includeDeleted})`, `get(col,id)`, `put(col, doc)`, `update(col,id,patch)`, `remove(col,id)`, `on(cols, cb) -> off`,
`touch(col)`, `changes(cols, {from,id,limit,fixes})` (async, `{changes, since}`: who changed what), files: `uploadFile/fileUrl/fileBlob/deleteFile`.
Documents come with `id`, `_at`, `_by`.

* Reads and writes are synchronous and work offline. Only changed fields are sent, so **keep one document per list item**
  and put separate facts in separate fields.
* `update` on a document that doesn't exist (deleted meanwhile) does nothing and returns `null`. `put` creates it.
* The server fills in who and when (`by/byId/at`, `sentBy/sentById/sentAt`, `addedBy/addedById`, `receivedBy`, `doneBy`,
  `handledBy`, `submittedBy`...). Screens may set the same fields for instant display; the server's value wins.
* The server may refuse a change. It then disappears from the screen and a toast explains. So a screen should not *offer*
  what the rules refuse: check `hagvul_rule` and mirror it in what is shown.
* After an edit form send only what the person changed: `store.update(col, id, ui.changedFields(before, values))`.
* Changes that belong together (a shift that moves) share `{grp}`; the first one carries `{if: {field: value}}`:
  `store.update(col, id, patch, {grp, if})`. If the server refuses it, the rest is refused too.
* Undo = `put` back the exact document that was removed (without `_at/_by`): the server recognises it and keeps the names.

## A module
```js
export default {
  id, title,
  render(root, ctx) { return cleanup },      // ctx.params = path parts after the id
  widgets(ctx) { return [{order, el}] },     // home cards; urgent < 10, normal ~50; fast, never throws
  quick(ctx) { return [{emoji, label, run}] },
  badge(ctx) { return number | null },
  // + functions other modules call through ctx.module('<id>')
};
```
`ctx = { store, ui, CONFIG, me(), isManager(), employees(), allEmployees(), empName(id), business(), editEmployee(e), nav(path), module(id), params, setTitle(t) }`.
`business()` = `{address, licence, inspectionDate, inspectionOffice}`, any of them may be missing: then leave the phrase out.
Modules import only `../../core/store.js`, `../../ui/index.js` and their own files; other modules only through `ctx.module()`.

Text is Hebrew, warm and short. Data reaches the page only as text through `h()`, never `innerHTML`. Touch targets ≥ 40px.
Repaint with `ui.live(...)`, which never takes away a half-typed input.

## Collections
- core: `employees {name, phone, role:'manager'|'staff', jobs[], color, active, maxShifts}`, `settings/business`
- orders: `suppliers`, `products`, `cart` (doc id = productId, or generated for free text), `orders`
  - free-text cart ids are made from the words (`t-...`). `sending_<supplierId>` `{kind:'sending', qty:0}` = someone has
    WhatsApp open for that supplier; so only lines with `qty > 0` are on the list. Order lines carry `from` (their list line).
  - two phones that add the same product without knowing of each other: one line, the larger amount.
- schedule: `shiftTypes`, `assign` (`<date>_<shiftTypeId>_<empId>`), `avail` (`<weekStart>_<empId>`; `seen` = "got it" from that person), `weeks` (`<weekStart>`), `swaps`
  - **hours**: a kind of shift can have other hours on a weekday (`h0`..`h6`), on one date (`on_<date>`), and had others before (`was`).
    Never read `start`/`end` of a kind for a date: `at(kind, date)` (`time.js`) does, `kinds.js` writes. Past weeks and the payroll file stay as they were.
  - **who knows what** (`weeks.pub`, `weeks.told_<empId>`, `avail.seen`): only through `knows.js`, which explains the form. `weekStatus(ctx, ws)` answers "who is still waiting to hear, and what changed for them"
  - **telling the team**: `publish.js` decides how, `personal.js` is the guided run (a message each; only "yes, sent" counts), `group.js` + `picture.js` the picture
    or text for the group, `print.js` the page for the wall. From anywhere: `openPersonal(ctx, ws, {only: [empIds]})`
  - **building it**: `plan.js` (the scheduler) under `auto.js`, `week-copy.js`, one shift in `picker.js` / `replace.js`, kinds in `types.js` + `kind-form.js` (`order` follows the start time, `emoji` is optional)
  - **looking at it**: `week.js` = the status line and four views (`mine.js`, `week-day.js`, `week-grid.js`, `week-people.js`); `home-manager.js` = the one next step on the home screen
  - **swaps**: `swaps.js` changes the data, `swap-sheet.js` says whom to tell at every step
  - nobody counts as told because WhatsApp was opened: only after "yes, sent". A question still open (`hg2:draft:asked`, `hg2:draft:group`) survives the phone closing the app, and goes when the person changes
  - `ctx.addTeam()` (`app/team-add.js`): several people at once; `ctx.invites` (`app/team.js`): personal sign-in links prepared ahead, for staff only
  - links: `#/schedule/week/<any date>` and `#/schedule/avail/<any date>` open that week; `#j=<code>&e=<who>&to=<screen>` signs in and goes there
- safety: `checks`, `checkLogs` (`<period>_<checkId>`), `fridges`, `temps`, `pest`, `actions`. `savedAt` on a mark or a reading = it reached the server more than an hour after its time
- docs: `files` (metadata; the pages are in file storage), board: `posts`

## Cross-module hooks
`orders.addToCart(ctx, {name, qty, unit, productId?, supplierId?, note?})` · `schedule.shiftsOn(ctx, dateISO)` → `[{shift, emps}]` ·
`schedule.myNextShift(ctx)` · `docs.openScan(ctx, {category, title, linkCol, linkId, replaces, docDate})` · `docs.listFor(ctx, {...})` ·
`docs.readiness(ctx)` · `safety.pestStatus(ctx)` · `safety.pestCardShown(ctx)`

## Food-safety marks, in short
* An "OK" from a phone that didn't know of a reported problem leaves the problem as it is. Closing it is a change made by someone who saw it.
* Words on someone else's mark are added after theirs with a name; nobody overwrites.
* `prev` (server only) = what a colleague had written before the answer changed. Cancelling the answer, by anyone, brings it back.
* `savedAt` (server only) = arrived more than an hour after `at`. The time to take something back counts from there.
* A phone goes on working before it hears where its "new" landed. Its next changes carry `after` (that change's id), and
  `hagvul_landed` tells the server where it went, so nothing meant for one's own mark or line touches a colleague's.
* An answer on a check whose mark was cancelled at the same moment counts as a new answer. A report is never lost.
