# S4-P004-008: Semester form fills dates and shows problems on the field

- **Status:** MERGED to `main` and deployed to prod on 2026-12-03.
- **Owner request (2026-12-03):** a hot fix after "2026/2027 – Semester 2 must start and end between 1 Sep 2026 and 31 Aug 2027" appeared for an end date of 1 Sep 2027.
  - The rule itself stays; the owner confirmed it's correct.
  - The form should show the problem on the date picker, fill the end date from the start date, and fill the selection window too.
- **Defaults chosen by the owner:** Normal semesters run 18 weeks and Short semesters 8 weeks. Selection opens 4 weeks before the start and closes 1 week before.

## What changed

**Shared rules** (`packages/shared/src/admin/semester-rules.ts`):
- `semesterAutoDates`:
  - End date = start + 18 (Normal) or 8 (Short) weeks − 1 day, never past 31 Aug of the academic year.
  - Selection opens 4 weeks before the start at 09:00 Malaysian time, or now if that time has passed.
  - Selection closes 1 week before the start at 23:59.
- `semesterDateLimits`: the allowed start and end dates, inside the academic year and not before today.
- `semesterLengthWeeks`: the semester length in weeks.
- `semesterProblemsByField`: each blocking problem tagged with its field. `semesterDateProblems` and `semesterPastProblems` return the same messages as before, and the API is unchanged.

**Admin form** (`SetupForm` in `academic-ui.tsx`):
- Optional field hooks: picker min/max, problems shown under their field (with `aria-invalid` and `aria-describedby`, and Save stays off), a note after a field, and filling other fields on change.

**Semesters page:**
- The Start and End pickers stop at the academic-year bounds, so 1 Sep 2027 can't be chosen for 2026/2027.
- Picking a start date fills the end date and the selection window. A field is only filled while it's empty or still holds the last automatic value, so a typed date is kept.
- Problems appear under the field as soon as a date changes:
  - overlap and order problems under Start or End;
  - the selection rule under Selection closes;
  - past dates under their own field;
  - an ended year under Academic year.
- The yellow notice became chips: "18 weeks", "22 weeks · longer than usual", and "Usually at most 7 subjects and 20 credits".
- The two explanation paragraphs were removed. The semester number options now read "1 · Regular", "2 · Regular" and "3 · Short".

## Tests

- 8 shared tests.
- A new admin browser check covers: filled dates, a typed date being kept, picker bounds, a problem under the field with Save disabled, and the saved body.
- Two existing checks were updated, because their errors now show before Save.
- The admin browser pages now use the Malaysia time zone and the en-GB locale. The checks read British dates, and the two failures that had been happening on `main` came from the browser locale.
- Results: the admin suite passes all 85 checks, integration 83, and `npm test` 2290.
