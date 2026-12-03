# S4-P004-009: Forecast decisions — one-tap toggle, Approve all, state badge, phone cards

- **Status:** on branch `feat/forecast-decision-ux`; not merged or deployed yet.
- **Owner request (2026-12-03):** a fresh UI/UX review of the coordinator screens; the owner chose items 1–3 of Batch 1:
  1. Forecast unusable on phones;
  2. two clicks per decision and no bulk action;
  3. an unclear open/closed state.

## What changed (`apps/web/src/features/coordinator/ForecastsPage.tsx`, `coordinator.css`)

**Decisions:**
- The status dropdown is replaced by two toggle buttons per subject, **Approved** and **Not offered** (`aria-pressed`). Pressing the pressed one again sets the subject back to Pending.
- **Approve N pending** approves every pending, in-forecast subject the filters show (all pages), one request each.
  - It asks for confirmation when more than one subject is involved, shows progress ("Approving 3/12…"), stops at the first failure and reloads once.
- While a save runs, the buttons are `aria-disabled` and the table is `aria-busy`.
- **Withdraw confirmation:** while selection is open, taking away an approved subject that students picked asks first ("3 students picked it. They will see a note.").

**State:**
- A badge ("Not scheduled", "Opens …", "Open until …", "Closed …") with count chips ("2 pending · 2 approved · 1 not offered") and "Updated …".
- Once closed:
  - pending subjects count and are listed as **Not offered**, so the list and the chip agree;
  - the Pending tab is hidden;
  - the AI advice card is hidden.

**Text:**
- Removed: the yellow pending warning, the explanation lines under Subjects and Audit history, and the long page intro (now "Decide which subjects run next semester.").
- "Removed subjects" → **Not offered**, "Action" → **Decision**, and the toast "removed" → "not offered".

**Phones (≤760px):** each subject is a card with "Not taken yet", "Eligible" (opens the students list) and full-width decision buttons, so no sideways scrolling.

**Cleanup:** the old dropdown (`RadioMenu`) and its CSS were removed.

## Tests

`tools/coordinator/test-ui.mjs`:
- **New checks:**
  - state badge and chips;
  - Approve all, both filtered and with confirmation;
  - AI advice hidden when closed;
  - the closed list matching the chip;
  - the withdraw dialog, with Cancel sending nothing;
  - phone cards with the controls inside the viewport and at least 40px tall.
- Existing checks moved from the dropdown to the toggle.

Results:
- coordinator 76/76, admin 85/85, integration 83/83;
- `npm test` 2290;
- lint, typecheck and `check:cloudflare` pass.

## Review

A fresh reviewer found no critical issues. The four important findings were fixed test-first:
- the withdraw confirmation;
- progress and busy state while saving;
- confirmation for Approve all, leaving out subjects not in the forecast;
- the closed counts agreeing.

Deferred minors:
- A stale toast during a bulk run doesn't name the subject.
- Screen readers don't hear that pressing the pressed button sets the subject back to pending.
- The state bar's live region re-announces on every change.
- The hidden table header still has focusable help icons on phones.
- The numbers in phone cards are right-aligned.
- Switching scope during a bulk run keeps it running for the old scope.
