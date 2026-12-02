# S4-P004-003: Semester dates may not be set in the past

- **Status:** MERGED to `main` on 2026-12-02 (merge 9c7c0c9) and deployed to prod the same day (Workers Builds success; the live bundle contains the new message, the API answers 401 without sign-in). No migration.
- **Reported by:** the product owner, 2026-12-02. The Semesters page accepted 2023/2024 Semester 2, dated 1 Jan to 6 Apr 2024, with a selection window in December 2023.
- **Root cause:** the semester date rules (S3-P004-051) check the academic year, overlaps and semester order. Nothing compared the dates with today, either in the shared rule or in the form's date pickers.

## Owner decision (2026-12-02)

Block **new** past dates. A date the admin adds or changes must be today or later: start, end, selection opens or selection closes. Dates left unchanged still save, so a semester that has already started can still have its limits edited. A semester cannot be created in, or moved to, an academic year that has ended (31 August). Ended semesters are not locked.

## What changed

- `packages/shared/src/admin/semester-rules.ts`:
  - `malaysiaToday(now)` gives today's date in Malaysia (UTC+8).
  - `semesterPastProblems(candidate, previous, now)` lists the past-date problems. It compares only the fields that changed, and compares selection times to the minute, because the form sends minutes only.
- **API:** `checkSemesterDates` in `apps/api/src/modules/admin/academic-routes.ts` blocks such a create or edit with 400 INVALID_REQUEST, before any write. `AcademicSetupDependencies.now` is an optional clock for tests.
- **Web:** `SemestersPage.tsx` runs the same rule before saving. The date and time pickers start at today, or at the saved date if it is earlier, so an unchanged semester can still be submitted. `Field.min` was added to `academic-ui.tsx`.
- **Tests:**
  - 7 shared rule tests and 1 route test.
  - 1 new admin UI check. `tools/admin/test-ui.mjs` now fixes the browser clock at 1 Nov 2026, so the existing checks that type November 2026 dates keep passing.

## Not changed

Existing rows already in the past, such as the 2023/2024 Semester 2 row in prod, stay as they are, and admins can still edit their other fields. Deleting such a row is a separate decision.

## Known, unrelated to this change (also failing on `main`)

`npm run test:ui:admin` has two failures that also happen on `main`:
- **Locale:** the "nullable current…" semester check expects British dates ("1 Sep 2027"), but the page uses the browser's locale and here shows "Sep 1, 2027".
- **Programmes:** the "Students by intake" check (`academic-ui-checks.mjs:276`) expects a "No students" label that the page doesn't show.

With the locale forced to en-GB, 66 checks pass before the second failure.
