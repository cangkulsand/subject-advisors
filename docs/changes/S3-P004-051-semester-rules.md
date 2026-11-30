# S3-P004-051: Semester rules (block date errors, warn on length and limits)

- **Status:** merged to `main` and deployed to dev and prod on 2026-11-30. No migration.
- **Owner:** P004, building Idham's review item. To be handed over to Idham.
- **Related:** the 21 Nov review: "Close the Sprint 2 Academic Semester item by confirming and applying university-wide rules for regular and short semesters, including duration, selection windows, and credit limits. Demonstrate that overlapping or invalid dates are blocked."

## Owner decision (2026-11-30)

Use the proposed numbers. Block the date rules, and only warn on the rest.

**Change from the proposal:** the academic year runs **1 September to 31 August**, not 1 August to 31 July, because the live 2026/2027 Semester 2 ends on 1 August 2027.

## Rules

`packages/shared/src/admin/semester-rules.ts` holds both functions.

**Block (`semesterDateProblems`).** These are checked on the page before sending, and again by the API on `POST /semesters` and `PATCH /semesters/{id}` (`academic-routes.ts`, `checkSemesterDates`), so a direct API call cannot skip them:
- **Academic year:** it must be two consecutive years, for example 2026/2027.
- **Inside the year:** start and end fall between 1 Sep of the first year and 31 Aug of the second.
- **No overlap:** the dates may not overlap any other semester ("These dates overlap 2026/2027 – Semester 2 (1 Mar 2027 to 1 Aug 2027).").
- **Order:** S1, S2, S3, then the next year's S1. A semester starts after the previous dated semester ends, and ends before the next one starts.
- **Selection window:** it must close before the semester starts.

**Warn only (`semesterWarnings`).** These are shown in the Add and Edit semester dialog while typing, with "You can still save":

| | Normal semester | Short semester |
| --- | --- | --- |
| Usual length | 14–20 weeks | 6–10 weeks |
| Usual limit | at most 7 subjects and 20 credits | at most 3 subjects and 10 credits |

**Already in force before this change:** a number and type that don't match, an end before the start, a selection window that closes before it opens, and a duplicate semester number in the same year.

## Existing data

The live semesters pass every blocking rule. 2026/2027 S2 (1 Mar to 1 Aug 2027, 22 weeks) shows the length warning when edited.

## Review

| Check | Result |
| --- | --- |
| `npm run typecheck` | PASS |
| `npm run lint` | PASS |
| `npm test` | 2179 passed, 67 skipped (7 new rule tests, new route tests) |
| `npm run test:ui:admin` | 82 PASS (new: overlap refused in the dialog, length warning still saves) |
| `npm run test:ui:coordinator` | 67 PASS |

## Follow-ups

- **Database:** the rules are enforced in the app (page and API), not by a database constraint. Concurrent edits by two admins could still overlap. A database exclusion constraint is possible later.
- **Changing the numbers:** the values are in `SEMESTER_GUIDE` in `semester-rules.ts`.
