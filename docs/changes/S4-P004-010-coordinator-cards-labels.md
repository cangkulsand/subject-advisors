# S4-P004-010: Coordinator cards on phones, plain labels, Curriculum dialogs

- **Status:** on branch `feat/coordinator-cards-labels`; not merged or deployed yet.
- **Owner request (2026-12-03):** Batch 1 items 4–6 of the coordinator UI review:
  4. History and Imports unusable on phones;
  5. internal codes on screen;
  6. Curriculum's browser popups and an off-screen review.
- **Added mid-batch by the owner:**
  - keep the Not offered list on screen even when it is empty;
  - animate a subject moving to Not offered.

## What changed

**Offering History** (`OfferingHistoryPage.tsx`):
- Rows become cards on phones, labelled Credits, Decision and Picked by.
- The pick count is the button that opens the student list.
- "Removed" now reads "Not offered", the explanation line is gone, and the intro is "Past decisions and student picks."

**Data Imports** (`ImportsPage.tsx`):
- **Snapshot table:**
  - Rows become cards on phones, with labelled Roster / Forecast / Delete buttons.
  - The row header shows the accepted time, since snapshots often share a name. The same time is in the button names.
  - Column renames: "Source date" → "Data date", "Rejected rows" → "Skipped".
- **Labels:**
  - "Import #N" is removed everywhere.
  - Findings show plain field names (`subject_code` → "Subject code") and no internal issue codes.
  - "Corrective action" → "Fix", and cohort status in plain words (ACTIVE → Active).

**Offering Forecast** (`ForecastsPage.tsx`):
- **Not offered list:**
  - Always shown, with "No subjects" when empty.
  - Moving a subject animates: the row fades and slides out while it saves, then flashes as it arrives in the other list. Add back does the same in reverse.
  - The motion is off when reduced motion is set.
- **Audit history:** the Snapshot column is removed, and "(System Admin)" → "· Admin".

**Curriculum & Subjects** (`p001-sprint2/CurriculumPage.tsx`, shared by admin and coordinator):
- **Dialogs instead of popups:**
  - Every `window.confirm` is replaced by an in-page "Discard changes?" dialog (Keep editing / Discard).
  - The inline "Review change" block is now a modal dialog (Save subject / Remove subject / Save prerequisite / Remove prerequisite) with the reason box and Back / Save.
- **Tabs and headings:** tabs read Subjects · Add subject (Edit subject while editing) · Prerequisites · Add prerequisite, and headings have no UC codes.
- **Category:**
  - Category is a dropdown of plain names over the stored codes.
  - It also lists the curriculum's requirement groups and every category already in use, e.g. "Elective E1".
  - The table shows Core / Compulsory / Normal.
- **Labels:**
  - Relationship types are now Prerequisite / Co-requisite / Recommended.
  - Form labels are now Subject / Requires / Type.
  - The explanation paragraphs are removed.

## Tests

**Coordinator suite (77 checks).**
- New or extended checks cover:
  - History and snapshot cards on phones;
  - no internal codes or import numbers;
  - plain field names;
  - the Curriculum discard dialog and the review dialog on screen;
  - the category options;
  - the Not offered list staying when empty;
  - the arrive animation.
- The fixture's curriculum gained an `ELECTIVE_E1` requirement.

**`tools/p001-sprint2/test-uc24-ui.mjs`:** updated for the dialogs and labels.
- It passes 15 checks, as on `main` before this change.
- It then stops at the same check that fails on `main`: "UC24 workspace at 1024px with 200% zoom stays usable".

**Other suites:** admin 85, integration 83 and `npm test` 2290 pass, as do lint, typecheck and `check:cloudflare`.

## Review

A fresh reviewer found no critical issues. The three important findings were fixed:
- Focus after Discard now moves to the workspace heading after the dialog closes, and a dialog only returns focus to an opener that is still shown.
- Snapshots with the same name can be told apart.
- Category offers requirement groups and existing categories.

**Deferred minors:**
- After a stale or locked answer, the wrong row can flash.
- If a reload fails, the leaving fade can stick.
- The arrive animation runs on both the row and its cells.
- A second Escape while saving can close the review dialog early.
- The Discard dialog focuses the Discard button.
- Snapshot search still matches hidden import numbers.
- Card rows lose their table semantics on phones.
