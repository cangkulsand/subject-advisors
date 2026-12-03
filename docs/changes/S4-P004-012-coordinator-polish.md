# S4-P004-012: Forecast in one card, clearer decision buttons, coordinator polish

- **Status:** MERGED to `main` and deployed to prod on 2026-12-03.
- **Owner request (2026-12-03):**
  - Batch 3 polish.
  - Make the subject decision buttons more noticeable, with clearer borders.
  - Merge the programme and centre selection into the Subjects card.
  - Put AI advice above that card, shown only once the table has subjects.

## What changed

**Offering Forecast:**
- One card holds the scope fields, the state badge and the Subjects table.
- AI advice sits above the card and appears only when decisions are editable and the table has subjects.
- The Approved / Not offered buttons are separate buttons with a 2px border.
  - Approved is filled green when chosen; Not offered is filled grey.
- Motion fixes from the S4-P004-010 review:
  - only a saved move animates in, so a stale or locked answer doesn't flash;
  - the motion is cleared even if the reload fails;
  - the arrive animation runs once, on the cells.

**Students dialog:**
- The counts sit in the filter tabs ("Counted 46 · Near graduation 4 · Not counted 8").
- The separate count cards, and their info icons, are removed.

**Overview:** a card says **View** instead of Decide once decisions are locked.

**Other polish:**
- Curriculum: the "Discard changes?" dialog focuses Keep editing.
- Staff menu: the open and close buttons use icons, not the ☰ / × characters.
- The view-as banner is one compact row on phones.
- The AI advice "Why" is a larger tap target.
- Imports: "5 MiB" → "5 MB".

## Tests

New or updated coordinator checks:
- the decision button border;
- the one-card layout, with advice above it;
- no advice when there are no subjects;
- the counts in the tabs;
- View on a locked Overview card;
- Keep editing focused;
- the compact banner, the menu icon and the Why size.

Two fixes in the tests themselves:
- The curriculum menu check now waits for the options to load; it was timing-dependent.
- The admin top bar at 320px stays at most 84px tall. The menu icon is 16px and the button is now inline-flex.

Results:
- coordinator 81, admin 85, integration 83;
- `npm test` 2290;
- UC24 15, the same as before (it stops at the 200% zoom check, as on `main`);
- lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found no critical or important issues.

Not done in this batch:
- collapsing the audit table;
- the sort highlight at its default;
- moving the hard-coded colours to tokens;
- a shorter Filter/Sort row on phones.
