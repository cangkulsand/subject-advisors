# S4-P004-013: Collapsible audit history, quieter default sort, colour tokens, one-row Filter/Sort on phones

- **Status:** On branch `feat/coordinator-minors`, not merged yet.
- **Owner request (2026-12-04):** "proceed with not done", meaning the four items left over from S4-P004-012.

## What changed

**Offering Forecast:**
- **Audit history** starts collapsed.
  - Its heading is a disclosure button (`aria-expanded`, `aria-controls`) with a chevron that turns when it opens.
  - The chevron's turn animation is off when reduced motion is set.

**Shared table toolbar** (`TableToolbar.tsx`, `table-toolbar.css`):
- **Default sort:** a sort menu at its default no longer gets the burgundy "changed" border. The default is the first option, or the new optional `defaultValue`. A changed sort, or any filter that is set, still gets the border.
- **Phones (≤640px):**
  - The "Sort: " prefix and the chevrons are visually hidden. The accessible name keeps "Sort: …".
  - An idle Filter button shows only its icon.
  - Filter and Sort now share one row, down to 320px.
- `docs/themeguide.md`: the Sort menu row is updated.

**Colours:** every hex colour in `coordinator.css` except `#fff` now comes from a `--coord-*` token, declared in one block at the top. The values are unchanged.

## Tests

New or updated coordinator checks:
- the audit is collapsed by default and opens from its heading;
- the default sort is not highlighted, and a chosen sort is;
- at 320 and 375px, Filter and Sort sit on one row, and Sort shows only its value;
- `coordinator.css` has no hex colour outside the token block, except `#fff`.

Results:
- coordinator 81 (80 on `main`, plus the token check), admin 84 (same as `main`), integration 83;
- `npm test` 2290;
- lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found no critical or important issues. It raised three minor ones, all fixed:
- the toolbar chevron can no longer shrink and get clipped;
- "Audit history" keeps the 17px card-heading size;
- `aria-controls` is set only while the audit is open.
