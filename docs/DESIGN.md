# How it looks

Quiet and professional: a tool people read at five in the morning. The content (names, hours, quantities) is what stands out, the app around it is not.

- **Colour** only from the variables at the top of `css/app.css`. Neutral paper, white cards, one brown accent (`--gold-d` for links and the open tab, `--brand` for the one main button of a screen, `--tint` for a soft second button or "me").
  Green, amber and red mean something (done, look at this, wrong) and are used as text or a small mark before a filled area is. One coloured area on a screen is plenty; the same warning repeated in a list is plain coloured text.
- **No** gradients, glows, coloured or large shadows, double frames, dashed borders, tilted or bouncing things, full-width coloured cards. A card is white with a hairline (`--line`); what is inside a card is separated by hairlines, not by more cards.
- **Type**: Heebo only (`--name`, the serif, belongs to the bakery's name). Headings of a screen 18-24px/600, of a card 16-17px/600, body 15-16px/400, small 13px in `--muted`. 700 only for a number that is the point of the screen. Weights 400/500/600/700 are the only ones loaded.
- **Shape**: cards 14px, buttons, inputs and chips 10-12px, small tags 7-8px. Full circles only for people and check marks.
- **Icons**, not emoji: `ui.icon('truck')` (names in `ui/icons.js`), one per row at most, in `--muted`, `--gold-d` or the colour of the text; 16-20px, 24-28 on an empty screen. Most decorative emoji simply go: words that are clear alone get no icon.
  `ui.glyph(x)` shows data that holds an emoji (a supplier, a folder, a kind of shift; `shiftIcon(st)` in schedule/parts.js) as the matching line icon. `ui.iconed('🔁 text')` turns a leading emoji of the app's own words into an icon. Titles of sheets and sections, tabs, pills, action buttons of a sheet and toasts do that by themselves.
  `✓` `✕` `‹` `⋯` in the interface are icons as well (`check`, `x`, `left`, `more`).
- **Emoji stay** in WhatsApp messages, in what people write (board, notes) and in reactions people choose. A product keeps the emoji it was given, small.
- **Words**: calm. No exclamation marks, no cheering, no "🎉". Neutral, short Hebrew.
- **One main button** (`.btn.primary`) in view; the others are plain `.btn`, or a text link in `--gold-d`. `.btn.wa` only for what opens WhatsApp. Touch targets stay at least 42px.
- Light and dark both, 360px wide and up, and iPhones before iOS 16.2 (`color-mix()` always has a fallback in `@supports not`).
