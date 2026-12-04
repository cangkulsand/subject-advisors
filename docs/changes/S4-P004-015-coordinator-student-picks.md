# S4-P004-015: Coordinator Student Picks

- **Status:** On branch `feat/coordinator-student-picks`, not merged yet.
- **Owner request (2026-12-04):** "next is a screen where coordinator can see student subject semester offerings..ask fable to mock a screen ui..then plan for implementation".
- **Owner choices on the mock:** "own menu, for now picked and not picked..ok subject code".
- **Plan:** `docs/superpowers/plans/2026-12-04-coordinator-student-picks.md`.

## What changed

**New page: Student Picks** (`/coordinator/student-picks`). It is its own menu item, after Offering Forecast, and is read-only.
- **Card:** one card, like Offering Forecast:
  - the programme, learning centre and target semester fields;
  - the selection badge, with "Max N subjects" / "Max N credits" chips;
  - "Students" with Refresh.
- **Toolbar:** the shared toolbar, with:
  - Show: All / Picked / Not picked, each with a count;
  - Sort: Name / Credits / Subjects;
  - search over name, matric number, subject code or subject name;
  - Clear filters.
- **Rows:** one per student:
  - name and matric number;
  - picked subjects as code chips, or a "Not picked" pill;
  - Subjects and Credits as `n / max`.
- **Over the limit:** a count is red and announced as "over limit". Picks are capped when a student saves, so this only happens if the limits were lowered later.
- **Details:** the chevron opens the row in place, showing the email and each subject's name, code and credits. Students with no picks have nothing to open.
- **Phones:** rows become cards with no sideways scrolling at 320 and 375px.
- **Paging:** 25 per page.
- **Dropped from the mock:**
  - "Not offered pick": marking a subject Not offered deletes its picks.
  - "Over limit" and "Near graduation" tiles: the owner chose Picked / Not picked only for now.

**API:** `GET /api/coordinator/offering-decisions/students?programmeId&learningCentreId&targetSemesterId`.
- **Students:** the roster comes from student profiles in the programme and centre, so students without picks are listed. Their picks come from `semester_offering` for the target semester.
- **Limits:** from `academic_semester`.
- **Emails:** merged the same way as the "Picked by" list. A failed lookup still returns the rows, with `emailsAvailable: false`.
- **Access:** coordinator-scoped (403 outside the assignment), GET only, exact query parameters, `no-store`. No migration.
- **SQL check:** run read-only on the Neon dev branch, printing counts only: 156 students in the largest scope, and the limits row found.

**Shared:**
- `packages/shared/src/forecasting/student-picks.ts`: `StudentPicksList`, `pickTotals` and `overLimit`.
- `phaseText` from Offering Forecast is now reused.

## Tests

- **Unit:**
  - `student-picks.test.ts`: totals and limits.
  - `decisions-routes.test.ts`:
    - the roster includes students without picks;
    - email lookup failure;
    - scope, method and parameter guards.
  - The client parse test.
- **Database:** `repository.database.test.ts` gains a roster case (students with and without picks; other centres excluded). It runs only with a disposable test database.
- **Coordinator UI, 7 new checks:**
  - list, chips, counts, limits and read-only;
  - tabs, search and sort;
  - expand;
  - no emails and no limits;
  - no assignment;
  - phone cards at 320 and 375.
- **Menu:** the menu lists now include Student Picks.

Results:
- <!-- results -->
