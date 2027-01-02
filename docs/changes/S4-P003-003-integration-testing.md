# S4-P003-003 — Integration testing of UC14–UC19 and UC24 on real PostgreSQL

- **Status:** Implemented, uncommitted.
- **Date:** 2026-12-08
- **Sprint:** Sprint 4
- **Owner:** P003 / Harraz
- **Related UC / FR:** UC14–UC19, UC24
- **Branch / PR:** `p003-sprint4-integration-testing` / not created
- **Reviewer:** Pending

## 1. Plan

### Objective / problem

The Sprint 4 plan assigns P003 "Integration testing of UC14–UC19 and UC24: Study Plan, pathway and subject creation." Until now these modules only had unit tests with fake data and mocked-browser checks. This change adds a real-PostgreSQL suite that drives the production repositories and the shared planning engine against one migrated database — proving Study Plan input, pathway graph, saved what-ifs and curriculum subject creation/removal agree with each other.

### Scope and requirements

- In scope:
  - `apps/api/src/modules/planning/p003-integration.database.test.ts`, gated by `P003_TEST_DATABASE_URL` (same loopback + `utm_db_foundation_*_test` name guard, dynamic `pg` import, per-test BEGIN/ROLLBACK and SAVEPOINT-based `Database.transaction` adapter as the existing database suites).
  - SQL fixtures seeded inside the test transaction: programme/curriculum + requirement, four subjects (A→B→C prerequisite chain plus a SHORT-only subject), semester rules, learning centre, `academic_semester` rows 2025/2026–2027/2028 with 2025/2026 S1 current, one student profile and one COMPLETED academic record for A.
  - Four integration tests covering UC14+UC17 agreement, UC24 creation flowing into plan and pathway (+ stale-revision 409), UC15/UC16 what-if save/load round-trip and replanning, UC24 removal cleaning saved what-if rows.
  - Wiring into `tools/integration/test-postgres-ci.mjs` (own migrated `p003` database family; suite added to the assertion list).
- Out of scope:
  - Product code changes (engine, API modules, web), schema or migration changes, UI checks.

### Proposed implementation

One `seed()` helper inserts all fixtures with SQL inside the rolled-back test transaction. Each `it` runs the real `createPlanningRepository`, `createScenarioRepository`, `createPathwayRepository`/`buildPathwayGraph` and `createSprint2Repository` against the same `pg` client, and the shared engine (`planBaseline`, `planScenario`, `comparePlans`, `validateChanges`, `toRows`/`fromSaved`, `planningBaselineVersion`) connects their outputs.

## 2. Implementation

### What changed

- **`apps/api/src/modules/planning/p003-integration.database.test.ts`** (new): the suite above.
  - *UC14+UC17:* planning `load` and pathway `load`+`buildPathwayGraph` for one student return the same curriculum subject set; A is passed in planning and COMPLETED in the graph (C LOCKED behind the unmet chain); `planBaseline` places B in 2025/2026 S2 and C strictly later (NORMAL subjects skip SHORT rows; the SHORT-only subject lands in a semester 3 row); MANDATORY graph edges equal the planning prerequisites.
  - *UC24 create:* `curriculum(id)` revision → `subject(id, null, …)` creates P3D105 with prerequisite C and NORMAL rules; the planning input then contains it (`prerequisites: [C]`, `semesterTypes: ['NORMAL']`), `planBaseline` schedules it after C, the pathway graph gains the node and C→D edge, and `planningBaselineVersion` changes; reusing the old revision throws 409 `STALE_CURRICULUM`.
  - *UC15+UC16:* a PLACE change built with the shared shapes passes `validateChanges`, round-trips through `replace`/`read`/`fromSaved`, and `planScenario` puts B in the chosen semester and pushes C later than baseline; `comparePlans` reports both moves; `remove` empties the scenario.
  - *UC24 remove:* with a saved what-if row on B, `removeSubject` returns `removed.scenarioRows >= 1` (and `prerequisiteLinks` 2); the planning input, the saved scenario and the pathway graph no longer contain B.
- **`tools/integration/test-postgres-ci.mjs`:** `P003_TEST_DATABASE_URL: 'p003'` added to `databaseForTests`, `planning/p003-integration.database.test.ts` added to `suites`, and the summary line now counts the suite list instead of hard-coding "six".

### Caveats / findings

- The seed honours the 0008 admin triggers: writes to `learning_centre`/`academic_semester` need `app.access_actor`/`app.access_reason`, and `is_current` is set via `public.db_set_current_semester` (direct `INSERT … is_current=true` is rejected by `ACADEMIC_SETUP:INVALID_REQUEST`) — the same pattern as `admin/student-programme.database.test.ts`.
- No product bugs surfaced: pathway's strict `typeof === 'number'` row checks accept real `pg` results (integer/smallint columns arrive as JS numbers), and plan and pathway agree without coercion.
- The suite skips entirely when `P003_TEST_DATABASE_URL` is unset, so `npm test` and non-DB runs are unaffected.

## 3. Verification

- Throwaway cluster: `initdb`/`pg_ctl` from `C:\Program Files\PostgreSQL\18\bin` on port 55432 (PostgreSQL 18.1, trust auth), then
  `CI_POSTGRES_URL=postgresql://postgres@127.0.0.1:55432/postgres node tools/integration/test-postgres-ci.mjs` → vitest **123 files / 2417 tests passed** and `Verified 71 passing tests across the 7 database suites.` All four new tests ran and passed (verified in the JSON report). The cluster was stopped and deleted afterwards.
- Re-verified after fast-forwarding the branch onto `origin/main` bb4a75f (2026-12-30): `npm.cmd ci`, fresh throwaway cluster, same harness → **130 files / 2539 passed, 2 failed** — both failures in `forecasting/repository.database.test.ts` (pre-existing on main: commit bb4a75f made `group` mandatory for APPROVED offering decisions and the P004 suite's seed POSTs do not send one; unrelated to this change). All four P003 tests passed against the migrated `p003` database.
- `npm.cmd run typecheck`: passed. `npm.cmd run lint`: passed, zero warnings.
- `npm.cmd test`: passes with the new suite skipping without the env var (123 files / 2467 passed, 74 skipped).
- `git diff --check`: passed.
