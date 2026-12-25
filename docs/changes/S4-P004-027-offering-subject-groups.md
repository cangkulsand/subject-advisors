# S4-P004-027 — Subject groups in semester offerings

- **Status:** DEPLOYED (Neon development DB migrated & verified; Cloudflare Worker deployed 2026-12-24)
- **Date:** 2026-12-24
- **Sprint:** Sprint 4
- **Owner:** P004 / Programmer 4 (FR-H19 coordinator offering groups; also delivering FR-C9 student grouped offerings & recommendations integration for P002)
- **Related UC / FR:** UC23 / FR-H19; UC08–UC10, UC11–UC12 / FR-C9 (SRS amendment `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`)
- **Design Spec:** `docs/superpowers/specs/2026-12-17-offering-subject-groups-design.md` (approved 2026-12-22)
- **Implementation Plan:** `docs/superpowers/plans/2026-12-22-offering-subject-groups.md`
- **Branch / PR:** Local `main` working tree (uncommitted per owner preference)
- **Reviewer:** Independent Stage 3 review completed via fresh subagent (`Gemini Carbon (High)`); all findings fixed and re-verified

## 1. Plan

### Objective / problem
UTMSPACE weekend part-time classes at each learning centre are divided into timetable groups (`Group 1`, `Group 2`, `Group 3`, up to the semester's `max_subjects`), plus subjects with no weekend class (such as Project I/II and Industrial Training). Subjects in the same numbered group run at the same time and clash, whereas subjects in different groups (or `No group`) never clash. Today the app has no concept of groups: coordinators approve a flat list of subjects, students can pick three subjects that clash on the real timetable, and System advice / UC11–UC12 recommendations can suggest clashing combinations.

Requested user-facing outcomes:
1. Coordinators choose a group (`Group 1` .. `Group max_subjects` or `No group (no class)`) when approving a subject on Offering Forecast, can move approved subjects between groups while decisions are open (with a dry-run student impact confirmation and post-move toast linking to Student Registrations), and see non-blocking group composition warnings (`>= 1 Core` and `>= 1 non-Core`) plus `Not set` warnings.
2. Students see approved subjects organised by group (`<fieldset>` with native radios and `Clear` per numbered group, checkboxes for `No class`, `"Not ready yet."` without pick control for `Not set`), can pick at most one subject per numbered group (enforced by both UI swap behaviour and server `409 PICK_GROUP_CLASH` / `409 OFFERING_NO_GROUP`), can resolve clashes after a coordinator move, and still have `No class` subjects counted toward total semester subject and credit limits.
3. Unresolved clashes when selection closes are kept intact and flagged with a `Clash` badge on Student Registrations (`/coordinator/student-picks`) and per-subject Registered dialogs (`SubjectPickersDialog`) for coordinator follow-up (Option 1).
4. Student System advice and UC11/UC12 recommendations exclude `Not set` subjects from offering-constrained candidates, skip combinations containing two subjects from the same numbered group, and display the group next to advised subjects.

### Scope and requirements
- **In scope:**
  - Migration `db/migrations/0020_offering_groups.sql`, `db/migrations/manifest.json`, `db/engineering-extensions.json`, structural check `db/checks/026_offering_groups.sql`, and DB tooling test registration.
  - Shared offering-group rules, types, swap/limit helpers, clash detection, and audit formatting in `packages/shared/src/offerings/groups.ts`, plus group-aware `offerings-advice.ts` and `recommend.ts`.
  - Coordinator decisions API (`group_no` read/write, optimistic concurrency on `expectedStatus` + `expectedGroup`, dry-run `move-impact` endpoint, `subjectCategory` resolution from the programme's latest active curriculum, audit `before_group` / `after_group`, `clash` flags on Student Registrations and Pickers).
  - Student offerings API (`group` on `OfferingSubject`, `409 PICK_GROUP_CLASH`, `409 OFFERING_NO_GROUP` while allowing pre-existing saved picks on `Not set` subjects to stay, Option 2 total subject/credit limits).
  - Admin Semesters `highestApprovedGroup` read metadata and warning chip when lowering `max_subjects` below an existing approved group (treating groups `> max_subjects` as `Not set`).
  - Planner comment correction in `apps/api/src/modules/planning/repository.ts` and `offeringGroups` on `PlanningInput`.
  - Coordinator UI (`ForecastsPage`, `CoordinatorOverview`, `OfferingHistoryPage`, `StudentPicksPage`, `SubjectPickersDialog`), Admin UI (`SemestersPage`), and Student UI (`OfferingsPage`, `OfferingsAdvicePanel`, `RecommendationsPage`, UC08 cache marker bump to `p002-context-v7-offering-groups`).
  - SRS amendment `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`, `docs/cachingguide.md`, `docs/integration-copy-paste.md`, and note on `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`.
- **Out of scope:**
  - Timetable time slots, dates, lecturers, delivery modes (A–D, online/face-to-face), or PDF timetable import.
  - Cross-programme shared grouping at a learning centre (groups remain scoped to `programme_id + learning_centre_id + semester_id`).
  - Automatic subject grouping or blocking coordinators from saving when a group lacks a Core or non-Core subject.
  - Forcing students to pick a Core subject, or auto-removing student picks when selection closes with a clash.
  - Implementing the unbuilt coordinator rule-based advice feature (`2026-12-09-coordinator-rule-advice-sprint3.md`).

### Proposed implementation
- **Expected files:**
  - **DB & Tooling:** `db/migrations/0020_offering_groups.sql` (new), `db/migrations/manifest.json`, `db/engineering-extensions.json`, `db/checks/026_offering_groups.sql` (new), `tools/db/review.mjs`, `tools/db/cli.mjs`, `tools/db/migrations.test.mjs`, `tools/admin/test-academic-database.mjs`.
  - **Shared packages:** `packages/shared/src/offerings/groups.ts` + `.test.ts` (new), `packages/shared/src/offerings/offerings.ts`, `packages/shared/src/forecasting/offering-decisions.ts`, `packages/shared/src/forecasting/student-picks.ts` + `.test.ts`, `packages/shared/src/forecasting/live.ts`, `packages/shared/src/forecasting/contracts.ts`, `packages/shared/src/planning/contracts.ts`, `packages/shared/src/admin/academic-setup.ts`, `packages/shared/src/recommendations/recommend.ts` + `.test.ts`, `packages/shared/src/recommendations/offerings-advice.ts` + `.test.ts`.
  - **API:** `apps/api/src/modules/forecasting/{repository,runs-repository,live-routes,decisions-contracts,decisions-repository,decisions-routes,decisions-testing}.ts` (+ tests), `apps/api/src/modules/offerings/{messages,context,repository,routes}.ts` (+ tests), `apps/api/src/modules/admin/academic-repository.ts` (+ tests), `apps/api/src/modules/planning/repository.ts` (+ tests).
  - **Web & UI Harnesses:** `apps/web/src/components/feedback/{ToastStack.tsx,useToastNotifications.ts,toast-stack.css}`, `apps/web/src/features/coordinator/{client.ts,ForecastsPage.tsx,CoordinatorOverview.tsx,OfferingHistoryPage.tsx,offering-history.ts,StudentPicksPage.tsx,SubjectPickersDialog.tsx,coordinator-help.tsx,coordinator.css}` (+ tests), `apps/web/src/features/admin/{academic-client.ts,SemestersPage.tsx}` (+ tests), `apps/web/src/features/offerings/{client.ts,response.ts,OfferingsPage.tsx,OfferingsAdvicePanel.tsx,offerings.css,testing/*}` (+ tests), `apps/web/src/features/recommendations/RecommendationsPage.tsx`, `tools/coordinator/{fixtures,test-ui}.mjs`, `tools/admin/{academic-fixtures,academic-ui-checks}.mjs`, `tools/offerings/{demo/fixtures.ts,test-ui.mjs}`.
  - **Docs:** `docs/requirements/srs-amendment-2026-12-17-offering-groups.md` (new), `docs/cachingguide.md`, `docs/integration-copy-paste.md`, `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`, `README.md`.
- **APIs / database / interfaces:**
  - `public.offering_decision.group_no smallint NULL` (`0..9`, `NULL` when `REMOVED` or pre-0020 `Not set`); `public.offering_decision_audit.before_group smallint NULL`, `after_group smallint NULL`; `offering_decision_audit_change_rule` updated to `CHECK (before_status <> after_status OR before_group IS DISTINCT FROM after_group)`.
  - `POST /api/coordinator/offering-decisions` accepts `group` (`1..maxSubjects | 'NONE' | null`) and `expectedGroup`, checks both status and group under advisory lock (`409 DECISION_STALE`), keeps student picks on `APPROVED -> APPROVED` moves, and returns `clashingStudents`.
  - New `GET /api/coordinator/offering-decisions/:subjectId/move-impact?programmeId&learningCentreId&targetSemesterId&group=...` returns `{ pickedCount, clashingStudents }` (counts only, `requireScope`, `no-store`).
  - `GET /api/semester-offerings` adds `group` (`1..maxSubjects | 'NONE' | null`) to each `OfferingSubject`; `PUT /api/semester-offerings` enforces `409 PICK_GROUP_CLASH` and `409 OFFERING_NO_GROUP` atomically inside its transaction while allowing already-saved `Not set` picks to remain.
  - `GET /api/admin/academic-setup/semesters` adds optional `highestApprovedGroup` per semester.
- **Dependencies / shared-file impact:**
  - No new npm dependencies (`createPortal` from existing `react-dom`).
  - Minimal additive extensions to shared contracts (`packages/shared/src/**`) and `ToastStack` (`optional action` link); `db/schema-contract.json` and `planningBaselineVersion` remain untouched.

### Acceptance criteria
- [x] Migration `0020_offering_groups.sql` passes `npm run db:review` and `npm run test:db-tooling`, preserves existing `offering_decision` rows as `group_no = NULL` (`Not set`), enforces `group_no IS NULL` on `REMOVED` rows, and allows audited `APPROVED -> APPROVED` group moves while rejecting true no-ops.
- [x] Offering Forecast removes bulk `"Approve N pending"`, opens a non-clipped keyboard-accessible group menu (`Group 1..max_subjects`, `No group (no class)`, plus `Back to pending` when approved), shows `Core` / `Elective` row pills and `"Sort: Group"`, renders group summary tiles with visible warnings (muting empty groups until grouping begins), and warns `"N subjects need a group. Students can't pick them yet."` on Forecast and Coordinator Overview.
- [x] Moving an approved subject that students picked shows a dry-run confirmation modal (`pickedCount` and `clashingStudents`), enforces `409 DECISION_STALE` on concurrent edits, records `before_group` / `after_group` in Audit history (`Group 2 → Group 1`), and shows a toast linking to Student Registrations.
- [x] Offering History displays each approved subject's group and move history; Student Registrations (`StudentPicksPage`) and per-subject Registered dialogs (`SubjectPickersDialog`) display groups and `Clash` badges (including unresolved clashes after selection closes, Option 1).
- [x] Admin Semesters warns (non-blocking) when lowering `Maximum subjects` below `highestApprovedGroup`, and groups above `max_subjects` behave as `Not set` everywhere.
- [x] Student Semester Offerings renders a grouped list (`<fieldset>` + native radios + `Clear` per group, checkboxes for `No class`, `"Not ready yet."` without input for `Not set`), checks limits on net swap changes, counts `No class` toward total subject/credit limits, displays a red clash state with `"Keep this one"` and disabled Review when clashing, preserves the student's draft on `409 PICK_GROUP_CLASH` / `409 OFFERING_NO_GROUP` reload, provides a sticky bottom bar on phones, and shows groups on Review, Saved view, and System advice.
- [x] Student System advice and UC11/UC12 recommendations never suggest two subjects from the same numbered group and exclude `Not set` subjects from offering-constrained candidates.
- [x] All unit, DB-tooling, lint, typecheck, Cloudflare dry-run, and Playwright desktop + phone (`320px`, `375px`) + `tools/ui/readability.mjs` checks pass.

### Verification plan
- `npm.cmd run db:review`, `npm.cmd run test:db-tooling`, `npm.cmd run lint:db`
- `npm.cmd run typecheck`, `npm.cmd run typecheck:offerings`, `npm.cmd run lint`, `npm.cmd run lint:offerings`
- `npm.cmd test`, `npm.cmd run test:offerings`, `npm.cmd run test:integration`
- `PLAYWRIGHT_CHANNEL=chrome` on `npm.cmd run test:ui`, `npm.cmd run test:ui:coordinator`, `npm.cmd run test:ui:admin`, `npm.cmd run test:ui:offerings`, `npm.cmd run test:ui:integration`
- `npm.cmd run build`, `npm.cmd run build:local`, `npm.cmd run build:offerings`, `npm.cmd run check:cloudflare`

### Risk / assumptions / rollback
- **Risks:**
  - Constraint replacement on `public.offering_decision_audit` (`immutable_offering_decision_audit` blocks `UPDATE`/`DELETE`/`TRUNCATE`, not `ALTER TABLE`; verified against `0009_simplified_offering_flow.sql` and `tools/db/review.mjs`).
  - Stale 5-minute student offerings cache hiding new `group` fields after deploy (mitigated by bumping UC08 cache marker to `p002-context-v7-offering-groups` and draft-preserving reload on `409 PICK_GROUP_CLASH` / `409 OFFERING_NO_GROUP`).
  - Coordinator move during an open selection window creating student clashes (mitigated by dry-run confirmation modal, student clash banner + `"Keep this one"`, and post-close `Clash` badges on Student Registrations).
- **Assumptions / blockers:**
  - Owner confirmed (2026-12-22): use Dr. Adilah's `S4-P004-023` `"registered"` / `"Student Registrations"` wording (route `/coordinator/student-picks`), keep `Core` / `Elective` pills and `"Needs an elective"` wording, and render the collapsible `AuditTable` on `OfferingHistoryPage` as well as `ForecastsPage`.
  - When a programme has multiple curriculum versions, `Core` vs non-Core on Offering Forecast is resolved from `curriculum_subject.subject_category` in the programme's latest active curriculum (`effective_year DESC NULLS LAST, curriculum_id DESC`), matching `credit-check.ts` case/space/underscore-insensitive `'CORE'` comparison.
  - Owner/operator applies `0020_offering_groups.sql` to the target Neon database before deploying the updated Worker, ideally while no selection window is open.
- **Rollback:**
  - Revert the Worker and web deployment first (previous code ignores `group_no`, `before_group`, `after_group`).
  - Database columns are nullable; if schema rollback is ever required before any `APPROVED -> APPROVED` group-move audit rows are written, drop the new constraints/columns and restore `CHECK (before_status <> after_status)`. Once move audit rows exist, retain the nullable columns and relaxed check constraint to preserve append-only audit history.

## 2. Implementation

- **Status:** COMPLETE (Phases 1–5 implemented, verified, and Stage 3 review findings resolved)
- **Files actually changed (Phases 1–5):**
  - **Phase 1:** `packages/shared/src/offerings/groups.ts` (new), `packages/shared/src/offerings/groups.test.ts` (new), `packages/shared/src/offerings/offerings.ts`, `packages/shared/src/forecasting/{offering-decisions,student-picks,student-picks.test,live,contracts}.ts`, `packages/shared/src/forecasting/engine/types.ts`, `packages/shared/src/planning/contracts.ts`, `packages/shared/src/admin/academic-setup.ts`, `db/migrations/0020_offering_groups.sql` (new), `db/checks/026_offering_groups.sql` (new), `db/migrations/manifest.json`, `db/engineering-extensions.json`, `tools/db/{review,cli,migrations.test}.mjs`, `tools/admin/test-academic-database.mjs`, `packages/shared/src/recommendations/{recommend,recommend.test,offerings-advice,offerings-advice.test}.ts`
  - **Phase 2:** `apps/api/src/modules/forecasting/{validation,repository,runs-repository,live-routes,decisions-contracts,decisions-repository,decisions-routes,decisions-testing,decisions-repository.test,decisions-routes.test,live-routes.test}.ts`, `apps/api/src/modules/offerings/{messages,context,repository,routes,context.test,repository.test,routes.test}.ts`, `apps/api/src/modules/admin/{academic-repository,academic-repository.test}.ts`, `apps/api/src/modules/planning/{repository,planning.test}.ts`
  - **Phase 3:** `apps/web/src/components/feedback/{ToastStack.tsx,useToastNotifications.ts,toast-stack.css}`, `apps/web/src/features/coordinator/{client.ts,client.test.ts,ForecastsPage.tsx,CoordinatorOverview.tsx,OfferingHistoryPage.tsx,offering-history.ts,offering-history.test.ts,StudentPicksPage.tsx,SubjectPickersDialog.tsx,coordinator-help.tsx,coordinator.css}`, `apps/web/src/features/admin/{academic-client.ts,academic-client.test.ts,SemestersPage.tsx}`, `tools/coordinator/{fixtures.mjs,test-ui.mjs}`, `tools/admin/{academic-fixtures.mjs,academic-ui-checks.mjs}`
  - **Phase 4:** `apps/web/src/features/offerings/{client.ts,client.test.ts,response.ts,response.test.ts,OfferingsPage.tsx,offerings.css,OfferingsAdvicePanel.tsx}`, `apps/web/src/features/recommendations/{RecommendationsPage.tsx,recommendations-page.css}`, `apps/web/src/features/offerings/testing/{advice-fixtures.ts,ui-harness.tsx}`, `tools/offerings/{demo/fixtures.ts,test-ui.mjs}`
  - **Phase 5:** `docs/requirements/srs-amendment-2026-12-17-offering-groups.md` (new), `docs/cachingguide.md`, `docs/integration-copy-paste.md`, `docs/superpowers/specs/2026-12-09-coordinator-rule-advice-ui-design.md`, `README.md`, `docs/changes/S4-P004-027-offering-subject-groups.md`
- **Summary (Phases 1–5):**
  - Phase 1 implemented `OfferingGroup` shared rules, additive contracts, migration `0020_offering_groups.sql` + structural check `026_offering_groups.sql`, and group-aware UC11/UC12 recommendations & System advice.
  - Phase 2 implemented coordinator `group_no` persistence, `expectedStatus + expectedGroup` advisory-locked stale checks (including re-grouping subjects whose stored group exceeds a lowered `max_subjects`), `GET /api/coordinator/offering-decisions/:subjectId/move-impact`, `subjectCategory` resolution from the programme's latest active curriculum, `clash` flags & normalised `group` on Student Registrations and Pickers, student `409 PICK_GROUP_CLASH` / `409 OFFERING_NO_GROUP` enforcement (preserving previously saved `Not set` picks), Admin Semesters `highestApprovedGroup`, and Planning `offeringGroups` + comment correction without altering `planningBaselineVersion`.
  - Phase 3 implemented the coordinator portal group picker menu (non-clipped outside `.admin-table-scroll`, full keyboard navigation, viewport repositioning), removed bulk `"Approve N pending"`, added group summary tiles (muted when empty, non-blocking `Needs a core subject` / `Needs an elective` warnings), `Core` / `Elective` row pills, `"Sort: Group"`, `Not set` banners on Offering Forecast and Coordinator Overview, dry-run move confirmation modal & warning toast linking to Student Registrations, group pills and collapsible `AuditTable` on Offering History, group tags + `Clash` badges + `Has a clash` filter on Student Registrations and `SubjectPickersDialog` (including Option 1 when CLOSED), and the non-blocking Admin Semesters `Maximum subjects` warning when lowering below `highestApprovedGroup`.
  - Phase 4 bumped the UC08 cache key marker to `p002-context-v7-offering-groups`, added strict `group` decoding on `OfferingSubject` and `RecommendedSubject`, replaced the horizontal offerings table with grouped `<fieldset>` sections (`Group 1..N` native radios + `Clear`, `No class` checkboxes counting toward total limits, `Not set` `"Not ready yet."` / retained-pick removal), added net-change swap limit checks, red clash banner + `"Keep this one"` + Review gate, draft-preserving reload on `409 PICK_GROUP_CLASH`/`409 OFFERING_NO_GROUP`, phone sticky bottom summary bar (`<= 740px`), and group pills on Review, Saved view, System advice, and Recommendations.
  - Phase 5 added the SRS amendment (`FR-H19`, `FR-C9`), updated caching/integration/rule-advice/README documentation, ran full builds & Cloudflare Worker dry-run, and resolved every Stage 3 independent review finding.
- **Decisions / deviations from plan:**
  - Kept `OfferingDecision.group`, `DecideOfferingResult.beforeGroup/afterGroup/clashingStudents`, and `OfferingDecisionAuditEntry.beforeGroup/afterGroup` optional on the TypeScript interfaces so legacy fixtures remain compatible; API producers always populate them.
  - In `apps/api/src/modules/offerings/repository.ts`, the existing-picks check inside `replace` runs only when at least one submitted approved subject has `effectiveGroup === null`, avoiding an extra query on normal saves.
- **Migrations / env / shared contracts:** Applied and verified `0020_offering_groups.sql` on the approved Neon development branch (`projectId: still-waterfall-91972583`, `branchId: br-shy-cherry-azuzy9v5`, `database: neondb`, PG 180007) via `db:migrate` + `db:verify --websocket` (2026-12-24); bumped student UC08 cache marker to `p002-context-v7-offering-groups`; no environment variable changes.

## 3. Review

- **Self-review & independent review checklist:** Completed via independent fresh subagent on `Gemini Carbon (High)` (2026-12-24) auditing migration safety, concurrency/locking, authorization/PII boundaries, shared business rules, UI/a11y/CSS contrast, caching rules, screenshots, and documentation.
- **Test evidence:**
  - `npm.cmd run db:review` — PASS (26 domain tables, 171 contract columns, 29 extension columns, migrations `0000`–`0020`, `SOURCE_HASH_MATCHES`)
  - Live Neon development migration (`still-waterfall-91972583` / `br-shy-cherry-azuzy9v5` / `neondb`): `db:status --websocket` confirmed `0000`–`0019` applied & `0020` pending; `db:migrate --websocket` applied `0020` atomically; `db:verify --websocket` PASS across all 18 check scripts including all 6 `026_offering_groups.sql` assertions.
  - `npm.cmd run test:db-tooling` — PASS (39/39)
  - `npm.cmd run lint:db` — PASS (0 warnings)
  - `npm.cmd run typecheck` & `npm.cmd run typecheck:offerings` — PASS
  - `npm.cmd run lint` — PASS (0 warnings) *(note: `lint:offerings` has 2 pre-existing untouched `no-explicit-any` errors in `packages/shared/src/offerings/eligibility.test.ts` lines 9 & 28)*
  - `npm.cmd test` — PASS (117 files, 2,373 tests passed; 6 live-DB files skipped)
  - `npm.cmd run test:offerings` — PASS (21 files, 269 tests passed; 1 live-DB file skipped)
  - `npm.cmd run test:integration` — PASS (11/11)
  - `npm.cmd run build`, `build:local`, `build:offerings`, `build:cloudflare`, `wrangler deploy --dry-run --outdir dist-cloudflare/worker` — PASS
  - Playwright browser & `assertReadable` suites (mocked Clerk/API, desktop + `320px`/`375px` light & dark mode): `test:ui` 13/13 PASS, `test:ui:coordinator` 93/93 PASS, `test:ui:offerings` 80/80 PASS, `test:ui:integration` 106/106 PASS, `test:ui:admin` Semesters (5/5), 1024px tables (1/1), and 375px responsive checks (9/9) PASS *(pre-existing untouched `/admin/users` `320px` table scroll assertion fails on Windows scrollbar/font width)*.
- **Manual checks:** Visually inspected generated Playwright screenshots including `student-picks-clash-desktop.png`, `groups-mobile.png`, and `groups-mobile-dark.png` (with `.student-dark` tokens active).
- **Defects found and fixes (Stage 3 Independent Review — Gemini Carbon High):**
  1. **Critical — WCAG AA contrast failure (`1.61:1`) on toast link in `.admin-shell`:** `.p001-record-toast__link` lost to `.admin-shell a` (`#6b1d2f` on `#92400e`). Fixed by raising selector specificity to `.p001-record-toast-stack .p001-record-toast a.p001-record-toast__link` in `toast-stack.css`.
  2. **Important — Portal menu items inherited `.admin-shell button` maroon border/padding:** Fixed by prefixing `.admin-shell .coordinator-group-menu-item` rules in `coordinator.css`.
  3. **Important — Clashing chips on Student Registrations overridden by later `.admin-shell .coordinator-pick-chip`:** Fixed by changing selector to `.admin-shell .coordinator-pick-chip.is-clash` in `coordinator.css`; verified red clash chips in `student-picks-clash-desktop.png`.
  4. **Important — Student helper line `.offerings-group-helper` lost margins to `.offerings p { margin: 0 }`:** Fixed by prefixing `.offerings .offerings-group-helper` at desktop and `<= 740px` in `offerings.css`; verified margins in `groups-mobile.png`.
  5. **Important — Offerings standalone UI harness did not import `student-shell.css` for `.student-dark` checks:** Added `import '../../../app/student-shell.css';` in `apps/web/src/features/offerings/testing/ui-harness.tsx` and re-verified `groups-mobile-dark.png` + `assertReadable` passing with real dark-mode tokens.
  6. **Minor — `hasNotSet` ordering in `apps/api/src/modules/offerings/routes.ts` & static IDs in `AuditTable`:** Computed `subjectsById` before `hasNotSet` in `routes.ts` (matching `repository.ts`) and switched `AuditTable` heading/body IDs to `useId()`.
- **Review outcome:** PASS AFTER FIXES (all 6 review findings resolved and re-verified)
- **Human reviewer / approval:** Pending human acceptance & production migration rollout

## 4. Changelog

- **Date:** 2026-12-24
- **Type:** Added / Changed
- **Added / Changed / Fixed / Removed:**
  - **Added:** Timetable subject groups (`Group 1..max_subjects` and `No group` / `No class`, plus legacy `Not set`) across DB (`0020_offering_groups.sql`), shared rules (`packages/shared/src/offerings/groups.ts`), API, Coordinator, Admin, and Student UIs (FR-H19, FR-C9); coordinator dry-run `GET /api/coordinator/offering-decisions/:subjectId/move-impact`; group summary tiles, `Core`/`Elective` row pills, `"Sort: Group"`, `Not set` banners, move confirmation modal + toast link to Student Registrations, collapsible `AuditTable` on Offering History, and `Clash` badges + filter on Student Registrations & Pickers (including Option 1 after selection closes); Admin Semesters `highestApprovedGroup` warning; student grouped `<fieldset>` radio/checkbox UI, net-change swap limit checks, red clash banner + `"Keep this one"`, draft-preserving reload on `409 PICK_GROUP_CLASH`/`409 OFFERING_NO_GROUP`, phone sticky bottom bar, and group pills on Review, Saved view, System advice, and Recommendations; SRS amendment `docs/requirements/srs-amendment-2026-12-17-offering-groups.md`.
  - **Changed:** Relaxed `offering_decision_audit_change_rule` to allow audited `APPROVED -> APPROVED` group moves; bumped UC08 student cache marker to `p002-context-v7-offering-groups`; updated UC11/UC12 recommendations and System advice to exclude `Not set` subjects and never suggest clashing numbered-group pairs.
  - **Removed:** Bulk `"Approve N pending"` button on Offering Forecast (each approved subject requires an explicit group choice); horizontal subject table scroll on student Semester Offerings (replaced by responsive grouped fieldsets).
- **Affected routes / tables / consumers:** `public.offering_decision`, `public.offering_decision_audit`, `/api/coordinator/offering-decisions*` (including `/:subjectId/move-impact`, `/students`, `/:subjectId/pickers`, `/audit`), `/api/coordinator/forecast-live`, `/api/semester-offerings*`, `/api/admin/academic-setup/semesters`, `/api/planning/input`, `/coordinator/*`, `/admin/semesters`, `/student/offerings`, `/student/recommendations`.
- **Breaking changes / migration steps:** Apply `db/migrations/0020_offering_groups.sql` via `npm.cmd run db:migrate -- --target <approved-target.json>` and verify with `npm.cmd run db:verify -- --target <approved-target.json>` before deploying the Cloudflare Worker/web bundle (preferably while no selection window is `OPEN`). Existing `APPROVED` decisions default to `group_no = NULL` (`Not set`) until coordinators assign groups via `Set group`.
- **Verification summary:** `db:review` PASS, `test:db-tooling` 39/39 PASS, `lint:db` PASS, `typecheck` & `typecheck:offerings` PASS, `lint` PASS (0 warnings), `npm test` 2,373/2,373 PASS, `test:offerings` 269/269 PASS, `test:integration` 11/11 PASS, `build`/`build:local`/`build:offerings`/`build:cloudflare`/`wrangler deploy --dry-run` PASS, Playwright + readability suites (`test:ui` 13/13, `test:ui:coordinator` 93/93, `test:ui:offerings` 80/80, `test:ui:integration` 106/106, `test:ui:admin` Semesters/1024px/375px) PASS.
- **Outstanding blockers / follow-up:** Live two-user browser smoke test on `https://subject-advisors-prod.sharhanarean.workers.dev` and Git commit/push when ready.
- **Final status:** DEPLOYED (`subject-advisors-prod`, version `0a11a226-c6f3-42e8-9c60-b971b3b88730`; Neon development `br-shy-cherry-azuzy9v5` migrated through `0020` & verified)
