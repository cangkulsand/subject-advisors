# Coordinator Student Picks Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A read-only coordinator page, "Student Picks", listing every student in an assigned programme and learning centre with the subjects they picked for the target semester. It makes it easy to spot students who haven't picked and students near graduation.

**Architecture:**
- **Data:** one new GET endpoint returns the scope's student roster, each student with their picks (an empty list if none) and a near-graduation flag from the live engine.
- **Page:** the web page reuses `ScopeFields`, `StateBar`-style chips, the shared table toolbar and the coordinator phone-card pattern. Counts, sorting and filtering happen client-side, like Offering History.

**Tech Stack:**
- Cloudflare Worker API (`apps/api/src/modules/forecasting`), Neon Postgres (read-only queries, no migration);
- React web (`apps/web/src/features/coordinator`);
- shared contracts (`packages/shared/src/forecasting`);
- Playwright coordinator suite (`tools/coordinator`).

**Spec:**
- the owner's request (2026-12-04): "a screen where coordinator can see student subject semester offerings";
- the fable mock: `scratchpad/student-picks-mock/index.html`, `desktop.png`, `phone.png`, `notes.md`;
- the decisions below.

## Decisions (owner confirmed 2026-12-04: "own menu, for now picked and not picked..ok subject code")

| # | Question | Default |
|---|---|---|
| D1 | Where does it live? | Its own menu item, **Student Picks**, after Offering Forecast. |
| D2 | Which flags? | **Picked / Not picked only, for now.** No tiles and no near-graduation flag, so the endpoint needs no live engine. Over-limit stays as red `n / max` numbers. (Was: | **Not picked** and **Near graduation** only. A subject marked Not offered has its picks deleted (`decisions-repository.ts:73`), and the offerings API enforces pick limits on save, so "Not offered pick" cannot happen. "Over limit" can only happen if limits are lowered after picks. It is shown as red numbers on the row, not as a tile. |
| D3 | What do the chips show? | Subject codes on the row, names when the row is expanded, as in the mock. |
| D4 | Contact details? | Email shows only when the row is expanded, like the Picked by dialog. |
| D5 | Which semester? | The forecast's target semester (`resolveTarget`), the same as Offering Forecast. |

## Global Constraints

- **Copy:** short plain labels, no intro paragraphs or helper sentences (memory `ui-copy-style`). The page description is one line: "Who picked what for next semester."
- **Typography:** table cell primary text at least 14px (`--font-size-table`); the readability guard `tools/ui/readability.mjs` runs in every UI check.
- **Toolbar:** filtered or sorted tables use the shared toolbar (`TableToolbar`, `SegmentedFilter`, `FilterMenu`, `SearchField`).
- **Phones:** no sideways scroll at 320 and 375px; rows become cards (`coordinator-cards` pattern, `CellLabel`).
- **Colours:** new colours in `coordinator.css` go in the `--coord-*` token block (the token check fails otherwise).
- **Read-only:** the page has no write calls. A coordinator only sees scopes they are assigned to; the existing scope guard applies.
- **Privacy:** fictional DEMO data only in tests and fixtures. No student identity goes to AI.

## Review Focus

1. **Students with no picks must appear.** The list comes from the roster, LEFT JOINed to picks, not from picks alone.
2. **A student who changed programme or centre** after picking must not appear in the old scope. Use the same profile joins as `PICKS_FROM`.
3. **No assignment or no target semester** shows the same notices as Offering Forecast, not an empty table.
4. **Emails can't be read** (`emailsAvailable: false`): rows still show name and matric, without an error.
5. **300 students:** paging at 25 per page, and search over name, matric and subject code stays responsive.

---

### Task 1: Shared contract

**Files:**
- Create: `packages/shared/src/forecasting/student-picks.ts`
- Test: `packages/shared/src/forecasting/student-picks.test.ts`

**Interfaces (produces):**
```ts
export interface StudentPick { subjectId: number; subjectCode: string; subjectName: string; creditHours: number }
export interface StudentPicksRow { studentId: number; studentName: string; matricNo: string | null; email: string | null; nearGraduation: boolean; picks: StudentPick[] }
export interface StudentPicksList { scope: ForecastScope; calculatedAt: string; limits: OfferingPickLimits | null; emailsAvailable: boolean; students: StudentPicksRow[] }
export function pickTotals(row: StudentPicksRow): { subjects: number; credits: number }
export function overLimit(row: StudentPicksRow, limits: OfferingPickLimits | null): boolean
```

- [ ] Test: `pickTotals` sums the credits; `overLimit` is true for 8 subjects against a limit of 7, or 21 credits against 20, and false when `limits` is null.
- [ ] Implement, then run `npm test -- student-picks` and expect PASS.
- [ ] Commit.

### Task 2: API endpoint

**Files:**
- Modify: `apps/api/src/modules/forecasting/decisions-repository.ts`. Add `studentPicks(scope)`: the roster with LEFT JOIN `semester_offering` for `scope.targetSemesterId`, ordered by name.
- Modify: `live-routes.ts`, or a new `student-picks-routes.ts`. Add `GET /api/coordinator/student-picks?programmeId&learningCentreId`:
  - nearGraduation comes from `liveEngineRequest` and `isNearGraduation` (`engine/policy.ts`);
  - emails come from the same contact lookup as `withContacts`;
  - limits come from the target semester's `max_subjects` / `max_credits`, read the same way as `offerings/context.ts:113`.
- Modify: the router that dispatches coordinator routes (scope guard, GET only, `onlyParameters`).
- Test: `apps/api/src/modules/forecasting/student-picks-routes.test.ts`, using `decisions-testing.ts` fakes.

- [ ] Tests:
  - a student with no picks is listed with `picks: []`;
  - only the assigned scope is readable (403 otherwise);
  - POST returns 405;
  - an unknown parameter returns 400;
  - `emailsAvailable: false` still returns the rows;
  - the near-graduation flag follows the policy.
- [ ] Implement, then run `npm test` and expect PASS; also `npm run check:cloudflare`.
- [ ] Commit.

### Task 3: Web client and fixtures

**Files:**
- Modify: `apps/web/src/features/coordinator/client.ts`. Add `getStudentPicks(scope, signal): Promise<StudentPicksList>`, with a response guard like `decisionPickers`.
- Modify: `tools/coordinator/fixtures.mjs`. Add the route with 12 fictional students: 3 with no picks, 4 near graduation, and 1 over the limit (limits lowered).

- [ ] Client unit test for the guard.
- [ ] Commit.

### Task 4: Student Picks page

**Files:**
- Create: `apps/web/src/features/coordinator/StudentPicksPage.tsx`
- Modify: `CoordinatorRoutes.tsx`: route `/coordinator/student-picks`, menu item "Student Picks" after Offering Forecast, title "Student Picks".
- Modify: `coordinator.css`: tiles, chip row and phone cards, with tokens only.
- Test: `tools/coordinator/test-ui.mjs`

**Layout (from the mock):**
- **One card:** `ScopeFields`, then a state row with the phase badge and the "Max 7 subjects" / "Max 20 credits" chips.
- **Two tiles:** Not picked and Near graduation. They are one-tap filters, `aria-pressed`.
- **Toolbar:**
  - tabs All / Picked / Not picked, with counts;
  - a Filter menu with Near graduation;
  - Sort by Name, Credits or Subjects;
  - search over name, matric or subject.
- **Rows:** a table, with cards at 760px and below.
  - **Columns:** Student (name, matric, badges), Picked (code chips, or a "Not picked" pill), Subjects `n / max` and Credits `n / max` (red when over).
  - **Expand:** the row expands in place (`aria-expanded`) to show the email and each subject's name and credits.
- **Paging:** 25 per page.

- [ ] Write failing UI checks first:
  - lists every student, including the ones with no picks;
  - tile and tab filters and counts;
  - search by subject code;
  - sort by credits;
  - expand shows names and email;
  - over-limit numbers are red;
  - read-only: no POST/PUT/DELETE;
  - no-assignment and no-semester notices;
  - no sideways scroll at 320 and 375;
  - nav link order in the admin and integration suites that assert the coordinator menu.
- [ ] Implement until `PLAYWRIGHT_CHANNEL=chrome npm run test:ui:coordinator` passes, plus the admin and integration suites.
- [ ] Commit.

### Task 5: Finishing work

- [ ] Fresh opus review of the branch. Fix Critical and Important findings test-first.
- [ ] Change record `docs/changes/S4-P004-015-coordinator-student-picks.md`, plus a README row.
- [ ] Run lint, typecheck, `check:cloudflare`, all UI suites and unit tests.
