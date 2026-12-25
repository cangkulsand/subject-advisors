# S4-P004-028 — No-class subject group lock & unified Offering Forecast table

- **Status:** COMPLETED
- **Date:** 2026-12-26
- **Sprint:** Sprint 4
- **Owner:** P004 / Programmer 4
- **Related UC / FR:** UC23 / FR-H19 (follow-up to `S4-P004-027`); UC24 Curriculum & Subjects
- **Branch / PR:** Local `main` working tree (deployed live to `subject-advisors-prod`, Version ID `cc997411-3b1f-4a0d-9d9e-f4ce25739344`)
- **Reviewer:** Independent Stage 3 Code Reviewer (`Gemini Carbon (High)`)

## 1. Plan

### Objective / problem
1. **No-class subject group lock:** In `S4-P004-027`, coordinators can approve any subject into `Group 1..max_subjects` or `No group (no class)`. However, subjects without scheduled weekend classes — such as Project I, Project II, Industrial Training, and Industrial Training (Report), as well as similar subjects in future programmes — should never be placed into `Group 1`, `Group 2`, or `Group 3`.
2. **Simplify Offering Forecast layout:** Today `Not offered` subjects are moved into a separate `22rem` side table on the right of Offering Forecast, taking away width from the main Subjects table (which now also holds Core/Elective pills, group pickers, Requests, and Registered columns).

Requested outcomes:
1. Store a programme-agnostic flag `has_scheduled_class boolean NOT NULL DEFAULT true` on `public.subject` via migration `0021_no_class_subjects.sql`, backfilling `false` for the 8 existing Project I/II and Industrial Training / Report subjects (`SECJ3032`, `SECJ4134`, `SECJ4114`, `SECJ4118`, `SECR3032`, `SECR4134`, `SECR4114`, `SECR4118`).
2. Expose a `"No weekend class (Project / Industrial Training)"` checkbox in **Curriculum & Subjects** (both Admin and Coordinator, respecting the existing shared-subject lock `lockedBy` and `confirmSharedChanges` rules) so future programmes and subjects can be configured without code or SQL edits.
3. Enforce on the coordinator offering-decisions API (`POST /api/coordinator/offering-decisions`) that any subject with `has_scheduled_class = false` can only be approved with `group = 'NONE'` (rejecting numbered groups `1..9` with `400 INVALID_REQUEST`, while still allowing `REMOVED`, `PENDING`, or moving from a legacy group to `'NONE'`).
4. Update the Offering Forecast `DecisionToggle` menu so that when `hasScheduledClass === false`, clicking **Approve** opens the menu showing a short `"No weekend class"` note and only **No group (no class)** (plus **Back to pending** when already approved).
5. **Unified full-width Subjects table on Offering Forecast:**
   - Remove the right-hand `Not offered` side table so the main `Subjects` table uses the full card width.
   - Keep `Not offered` subjects inside the main table with subtle muted row styling (`is-not-offered`, WCAG AA compliant) and the same `Approve` / `Not offered` toggle (pressing `Not offered` again returns the row to `Pending`).
   - Add **`Not offered`** to the `Status` filter tabs (`All | Pending | Approved | Not offered` while editable; `All | Approved | Not offered` once closed, where `Not offered` includes closed `Pending` rows).
   - Always sort `Not offered` rows **at the bottom** of the main table (after active `Pending` / `Approved` rows, preserving the chosen sort order within each section).
   - Clicking any subject (including a `Not offered` one) in System advice searches for it in the main table directly.

### Scope and requirements
- **In scope:**
  - Migration `db/migrations/0021_no_class_subjects.sql`, `db/migrations/manifest.json`, `db/engineering-extensions.json` (bumping extension columns 29 → 30), structural check `db/checks/027_no_class_subjects.sql`, and DB tooling registration (`tools/db/review.mjs`, `tools/db/cli.mjs`, `tools/db/migrations.test.mjs`, `tools/admin/test-academic-database.mjs`).
  - Shared contracts: optional `hasScheduledClass?: boolean` (default `true`) on forecasting live/decision/catalogue subject types (`packages/shared/src/forecasting/{live,offering-decisions,contracts}.ts`, `packages/shared/src/forecasting/engine/types.ts`) and `apps/api/src/modules/p001-sprint2/contracts.ts`.
  - API:
    - `apps/api/src/modules/forecasting/{repository,runs-repository,live-routes,decisions-repository,decisions-routes}.ts`: read `s.has_scheduled_class`, return `hasScheduledClass` on live forecast subjects and offering decisions, and reject numbered `group` (`1..9`) when `!subject.hasScheduledClass`.
    - `apps/api/src/modules/p001-sprint2/{contracts,validation,repository,routes}.ts`: read/write `has_scheduled_class` on `public.subject` (defaulting to `true` when omitted), including shared-subject lock checks (`lockedBy`) and `confirmSharedChanges` enforcement.
  - Web UI:
    - `apps/web/src/features/coordinator/{client.ts,ForecastsPage.tsx,coordinator.css}`: pass `hasScheduledClass` onto `SubjectRow`, render the restricted `"No weekend class"` + `No group (no class)`-only menu in `DecisionToggle`, remove the right-hand `Not offered` side table so the main table spans full width, add the `Not offered` Status filter tab, sort `Not offered` rows to the bottom of the main table, and style `Not offered` rows with subtle muted shading.
    - `apps/web/src/features/p001-sprint2/CurriculumPage.tsx`: add the `"No weekend class (Project / Industrial Training)"` checkbox on Create/Edit subject (respecting `lockedBy` and shared confirmation) and show a `"No weekend class"` indicator on the subject list.
  - Fixtures & tests: unit tests (`decisions-routes.test.ts`, `sprint2.test.ts`, `migrations.test.mjs`) and Playwright checks (`tools/coordinator/fixtures.mjs`, `tools/coordinator/test-ui.mjs`).
  - Docs: update `docs/requirements/srs-amendment-2026-12-17-offering-groups.md` (note `has_scheduled_class` rule under FR-H19) and `README.md`.
- **Out of scope:**
  - Changing student pick limits (`No class` subjects continue to count toward `max_subjects` and `max_credits`, Option 2).
  - Auto-migrating any already-approved `offering_decision` rows (coordinators can move any existing row to `No group (no class)` directly).

### Verification plan
- `npm.cmd run db:review`, `npm.cmd run test:db-tooling`, `npm.cmd run lint:db`
- `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`
- `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:ui:coordinator`
- `npm.cmd run build:cloudflare`, then after approval apply `0021_no_class_subjects.sql` on Neon `development` (`db:migrate` + `db:verify --websocket`) and deploy (`deploy:cloudflare`).

### Risk / rollback
- **Risk:** Adding a `NOT NULL DEFAULT true` column on `public.subject` is safe and fast in PostgreSQL 17/18 without rewriting the table; existing queries/tests that omit `hasScheduledClass` default cleanly to `true`. `db_curriculum_audit` trigger on `public.subject` is a no-op during migration when `app.access_actor` is unset, and automatically audits subsequent UI edits.
- **Rollback:** Revert Worker/web deploy (previous code ignores `has_scheduled_class`); if DB rollback is needed, `ALTER TABLE public.subject DROP COLUMN IF EXISTS has_scheduled_class;`.

## 2. Implementation

- **Status:** COMPLETE
- **Key files added/updated:**
  - **Database & tooling:** `db/migrations/0021_no_class_subjects.sql`, `db/checks/027_no_class_subjects.sql`, `db/checks/001_schema_verification.sql`, `db/migrations/manifest.json`, `db/engineering-extensions.json` (extension columns 29 → 30), `tools/db/review.mjs`, `tools/db/cli.mjs`, `tools/db/migrations.test.mjs`, `tools/admin/test-academic-database.mjs`.
  - **Shared contracts & APIs:** `packages/shared/src/forecasting/{contracts,live,offering-decisions}.ts`, `apps/api/src/modules/forecasting/{validation,repository,runs-repository,live-routes,decisions-repository,decisions-routes,decisions-routes.test}.ts`, `apps/api/src/modules/p001-sprint2/{contracts,validation,repository,routes,sprint2.test}.ts`.
  - **Web UI & styles:** `apps/web/src/features/coordinator/{ForecastsPage.tsx,coordinator.css}`, `apps/web/src/features/p001-sprint2/CurriculumPage.tsx`.
  - **Fixtures, Playwright & docs:** `tools/coordinator/{fixtures.mjs,test-ui.mjs}`, `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`, `README.md`.
- **Verification evidence:**
  - `npm.cmd run db:review` — PASS (`engineeringExtensionColumns: 30`, `migrations: 0000..0021`).
  - `npm.cmd run test:db-tooling` — `41/41` passed.
  - `npm.cmd run lint:db` — PASS (0 warnings).
  - `npm.cmd run typecheck` — PASS.
  - `npm.cmd run lint` — PASS (0 warnings).
  - `npm.cmd test` — `117` test files, `2,378` passed (`0` failed; `67` live-DB tests skipped without `AUTH_TEST_DATABASE_URL`).
  - `PLAYWRIGHT_CHANNEL=chrome npm.cmd run test:ui:coordinator` — `94/94` passed (including desktop/mobile contrast `assertReadable` and `320px`/`375px` overflow checks).
  - `npm.cmd run build:cloudflare` — PASS (`dist-cloudflare/web/assets/index-bk3bti3P.css`, `index-CGMd1hIs.js`).
- **Live Neon `development` migration (`still-waterfall-91972583` / `br-shy-cherry-azuzy9v5` / `neondb`, Postgres 180007):**
  - `node tools/db/cli.mjs status --target .wrangler/db-foundation/target.json --websocket` — confirmed `pending: ["0021"]`.
  - `node tools/db/cli.mjs migrate --target .wrangler/db-foundation/target.json --websocket` — applied `0021_no_class_subjects.sql`.
  - `node tools/db/cli.mjs verify --target .wrangler/db-foundation/target.json --websocket` — all structural checks PASS (including `001_schema_verification.sql` and `027_no_class_subjects.sql`).
  - Confirmed 8 subjects flagged `has_scheduled_class = false` (`SECJ3032`, `SECJ4114`, `SECJ4118`, `SECJ4134`, `SECR3032`, `SECR4114`, `SECR4118`, `SECR4134`) and `0` legacy numbered `offering_decision` rows on them.
- **Cloudflare deployment:**
  - Deployed `subject-advisors-prod` to `https://subject-advisors-prod.sharhanarean.workers.dev` (Version ID `cc997411-3b1f-4a0d-9d9e-f4ce25739344`).

## 3. Review

- **Reviewer:** Independent Stage 3 Code Reviewer (`Gemini Carbon (High)`)
- **Review outcome:** **PASS** (0 Critical, 0 Important, 6 Minor observations)
- **Cleanups applied from review:**
  1. Wrapped the no-class portal menu option in `<div role="group" aria-label="No weekend class">` with `aria-hidden="true"` on the visual `<p>` note (valid WAI-ARIA 1.2 `role="menu"` ownership) and added `row.hasScheduledClass` to `DecisionToggle` effect dependency arrays (`ForecastsPage.tsx`).
  2. Added the matching `subject.hasScheduledClass === false && group !== 'NONE'` rejection (`400 INVALID_REQUEST`) to `GET /api/coordinator/offering-decisions/:subjectId/move-impact` with unit test coverage (`decisions-routes.ts`, `decisions-routes.test.ts`).
  3. Pruned unreferenced `.coordinator-removed*` CSS rules from `coordinator.css`.
  4. Verified on live Neon `development` that none of the 8 backfilled no-class subjects has an existing `group_no >= 1` approval.
- Re-verified after cleanups: `typecheck`, `lint`, `npm test` (`2,378` passed), `test:ui:coordinator` (`94/94` passed), and `build:cloudflare` all green.

## 4. Changelog

- **Final status:** COMPLETED
- **Summary of shipped changes (`S4-P004-028`):**
  - Added `public.subject.has_scheduled_class` (migration `0021_no_class_subjects.sql`, backfilled `false` for Project I/II and Industrial Training / Report across `SECJ` and `SECR`) and exposed `"No weekend class (Project / Industrial Training)"` in Curriculum & Subjects (Admin + Coordinator, respecting `lockedBy`).
  - Locked no-class subjects to `No group (no class)` in the Offering Forecast group menu and rejected numbered groups (`1..9`) in `POST /api/coordinator/offering-decisions` and `GET /api/coordinator/offering-decisions/:subjectId/move-impact`.
  - Removed the right-hand `Not offered` side table on Offering Forecast so the main Subjects table spans full width, kept `Not offered` rows muted and sorted at the bottom under every sort, and added a `Not offered` Status filter tab.
- **Documentation updated:** `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`, `README.md`, `docs/changes/S4-P004-028-no-class-subject-group-lock.md`.
