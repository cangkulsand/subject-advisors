# S4-P003-001 — Study Plan comprehension and what-if guidance

- **Status:** MERGED to `main` and deployed to prod on 2026-12-05.
- **Date:** 2026-12-04
- **Sprint:** Sprint 4
- **Owner:** P003 / Harraz
- **Related UC / FR:** UC14–UC16
- **Branch / PR:** `p003-sprint4-study-plan-ux` / not created
- **Reviewer:** Pending

## 1. Plan

### Objective / problem

Students could use the Study Plan board but could not readily understand its estimated finish, remaining credits, semester sequence, simulation impact, card labels, or the consequences of each what-if action. Add a front-end-only comprehension layer without changing the planning engine, API, persistence, saving queue, board colours, recent page copy, or move/drag behavior.

### Scope and requirements

- In scope:
  - Pure headline, short-semester label, and timeline adapters with focused unit tests.
  - A Plan Overview showing an honest assessment-gated finish headline, credits meter, baseline/scenario timeline, and reliable comparison chip.
  - A persistent, accessible “How this plan works” guide.
  - A board legend built from the same icon/badge markup as real cards and semesters.
  - Explanatory second lines for Postpone, Fail, Withdraw, and Replace buttons.
  - Scoped responsive and dark-mode styling, mocked-browser assertions, and desktop/mobile/dark screenshots.
- Out of scope:
  - Planning-engine or shared planning policy changes, API/routes/contracts, scenario saving/lifecycle changes, drag/move validation behavior, database/live-service access, global theme/navigation redesign, or new dependencies.

### Proposed implementation

- Expected files:
  - `apps/web/src/features/planning/plan-view.ts`
  - `apps/web/src/features/planning/plan-view.test.ts`
  - `apps/web/src/features/planning/PlanOverview.tsx` (new)
  - `apps/web/src/features/planning/PlanningPage.tsx`
  - `apps/web/src/features/planning/PlanBoard.tsx`
  - `apps/web/src/features/planning/planning-page.css`
  - `apps/web/src/features/pathway/pathway.css`
  - Removed `apps/web/src/features/planning/PlanDependencies.tsx`
  - Removed `apps/web/src/features/planning/dependencies.ts`
  - Removed `apps/web/src/features/planning/dependencies.test.ts`
  - `tools/integration/test-ui.mjs`
  - This record
- APIs / database / interfaces: N/A; front-end presentation only.
- Dependencies / shared-file impact: No dependency or shared-engine change. Existing `GraduationPlan`, `PlanAssessment`, `comparePlans`, semester helpers, icons, and typography/theme tokens are reused.

### Acceptance criteria

- [x] All settled headline branches and timeline adapters match the required copy and semantics.
- [x] Plan Overview appears before the view toggle, gates confirmed finish/comparison by assessment completeness, and differentiates baseline from purple simulation using text as well as colour.
- [x] Credits and baseline/scenario timelines are accessible, static, aligned, locally scrollable on narrow screens, and hidden appropriately for DONE/outdated states.
- [x] The guide defaults open, persists open/closed state safely in localStorage, and is hidden for DONE plans.
- [x] The board legend uses real planning badge/icon classes and explains every settled label.
- [x] Move-dialog what-if buttons keep their existing leading labels and add the settled descriptions.
- [x] Existing board, copy, saving, drag/move, dependency, reset, and stale behavior remain covered.
- [x] No page overflow at 320/390; dark mode and typography pass the readability guard.

### Verification plan

- `npx vitest run apps/web/src/features/planning`
- `npm run typecheck`
- `npm run lint`
- `INTEGRATION_CHECK="Study Plan UX" PLAYWRIGHT_CHANNEL=msedge node tools/integration/test-ui.mjs`
- One final full `PLAYWRIGHT_CHANNEL=msedge node tools/integration/test-ui.mjs`
- `git diff --check`
- Preserve required screenshots under `.wrangler/plan-ux/`.

### Risk / assumptions / rollback

- Risks: duplicated summary semantics could contradict the existing comparison card; timeline width could create page-level overflow; localStorage can be unavailable; added button text can make existing exact-name selectors ambiguous.
- Assumptions / blockers: the mocked plan fixture remains the source for browser evidence; `completion.index` is the semester offset used by existing planning code; existing dark mode is controlled by `.student-dark`.
- Rollback: remove the new overview/guide/legend/descriptions and helper exports/CSS/tests. No stored academic data, API, engine, or schema rollback is needed.

## 2. Implementation

- **Status:** MERGED to `main` and deployed to prod on 2026-12-05.
- **Files actually changed:**
  - `apps/web/src/features/planning/plan-view.ts`
  - `apps/web/src/features/planning/plan-view.test.ts`
  - `apps/web/src/features/planning/PlanOverview.tsx` (new)
  - `apps/web/src/features/planning/PlanningPage.tsx`
  - `apps/web/src/features/planning/PlanBoard.tsx`
  - `apps/web/src/features/planning/planning-page.css`
  - `tools/integration/test-ui.mjs`
  - `docs/changes/S4-P003-001-study-plan-ux.md`
- **Summary:**
  - Added pure, assessment-aware headline and semester-timeline adapters.
  - Added an honest finish/credits/timeline overview with a text-labelled purple simulation row and reliable later/earlier/same comparison chip.
  - Compacted timeline labels and moved row headings above the segments so the finish remains visible at desktop widths; narrow timelines expose a measured overflow hint and continue scrolling locally.
  - Added a safe localStorage-backed “How this plan works” guide.
  - Added a board legend using the production card/semester badge and icon classes.
  - Added explanatory second lines to Postpone, Fail, Withdraw, and Replace while preserving the existing leading action labels and behavior.
  - Added scoped responsive, warning/success/simulation, and existing-dark-mode styles.
- **Decisions / deviations from plan:** No product-scope deviation. The existing integration assertion that the board starts within 500px was intentionally changed to assert that the new overview precedes the board, because A–C deliberately add content there. Existing exact what-if button-name assertions now use leading-label matching because the required descriptions extend accessible names. The failed-card text assertion is scoped to semester cards because the same production badge now also appears in the legend.
- **Migrations / env / shared contracts:** None. Planning engine, API, contracts, saving queue, persistence behavior, dependencies, and configuration are unchanged.

### Dependencies view removed (user decision 2026-12-05)

The Study Plan “Dependencies” view duplicated the dedicated Pathway page, so the plan-synced dependency view from S3-P003-002 is retired. `/student/plan` now always shows the semester board without a view toggle. `/student/pathway` remains the dependency view. The Study Plan-only adapter, component, tests, scoped styles, browser checks, and the planning-page additions to Pathway colour variables were removed; the Pathway feature and its browser checks remain.

### Semester subject limit (user request 2026-12-05)

Each configured semester now has a compact “Subjects to take” slider from zero through its configured maximum. A lower value recomputes the scenario without changing the baseline or planning engine; zero skips the semester. Limits participate in validation, so lowering a value below a student-pinned load is refused. Moving or dragging a subject into a semester that is blocked only by the student’s own limit raises that limit by exactly one and accepts the move atomically; reaching the configured maximum restores the full load. Move… shows this consequence on the available target, and an informational toast confirms the raised or restored load. Other prerequisite, credit, type, and calendar refusals remain unchanged. Reset and Refresh clear limits, and the changes bar lists each active limit.

Limits are stored only in browser localStorage under the current `baselineVersion`; invalid, out-of-range, or old-version entries are ignored. They are not sent to the server: current `simulation_subject` rows represent per-subject changes and cannot store semester limits without a migration, which remains a follow-up if cross-device/server persistence is required.

Scenario cards with no direct change are tagged **Postponed** when they appear later than in the baseline. This covers subjects displaced by a semester limit and knock-on dependants of other changes; explicit Postpone notes remain unchanged.

### Wording and toggles (user request 2026-12-05)

- "Reset to my plan" is now **Back to suggested plan** (the baseline is the planner's suggestion; "Optimise" was rejected because the action improves nothing). It still asks first: the dialog "Go back to the suggested plan?" says changes and semester limits will be removed.
- "How this plan works" and "What the labels mean" are styled as outlined buttons with a turning chevron, hover and focus states, so they read as clickable (light and dark mode).
- The user later renamed the button to **Reset and optimise plan**; the confirm dialog button and guide step follow that name. The dialog still asks first.
- **Postpone and Withdraw combined (user decision 2026-12-05):** Move… now offers one "Postpone or withdraw" choice (saved as POSTPONE) plus Fail. Both took the subject out of its semester and planned it later, so the plan is unchanged; Fail stays separate because its failed attempt still uses that semester's slot and credits. The engine, API and saved-data format still accept WITHDRAW, so older saved plans keep loading and showing "Withdraw from …". UC15 lists postpone, fail and withdraw separately: this narrows the UI and needs team/SRS agreement.
- Verified: full mocked browser harness 94/94 after the rename; Study Plan UX checks 6/6 and lint after the toggle styling.

## 3. Review

- **Self-review checklist:** PASS — scope, plan-vs-diff, assessment honesty, existing interaction behavior, semantic colour-plus-text, keyboard/details semantics, typography, dark mode, 320/390 containment, and diff quality reviewed.
- **Test evidence:**
  - `npx vitest run apps/web/src/features/planning` — 2 files, 16 tests passed after retiring the dependency adapter test.
  - `npm run typecheck` — passed.
  - `npm run lint` — passed with zero warnings; after the final harness-only selector edits, targeted ESLint for `tools/integration/test-ui.mjs` also passed.
  - `INTEGRATION_CHECK="Study Plan UX" PROGRESS_SHOTS=".wrangler/plan-ux" PLAYWRIGHT_CHANNEL=msedge node tools/integration/test-ui.mjs` — 6/6 focused mocked checks passed after the final first-segment correction, with `assertReadable`; baseline and 11-semester scenario finish segments are fully visible without local scrolling at 1440 and 1024, while 320/390 retain local scrolling and the visible overflow hint without page overflow. The first segment now also asserts that no sibling text box intersects its semester-label box.
  - `INTEGRATION_CHECK="Graduation plan" PLAYWRIGHT_CHANNEL=msedge node tools/integration/test-ui.mjs` — 4/4 focused mocked plan-page checks passed, including the assertion that no Dependencies toggle remains.
  - Final `PLAYWRIGHT_CHANNEL=msedge node tools/integration/test-ui.mjs` — 89/89 mocked checks passed; the two retired Study Plan Dependencies checks account for the lower total.
  - Semester-limit bump verification: `npx vitest run apps/web/src/features/planning` — 2 files / 19 tests passed; `INTEGRATION_CHECK="Plan semester"` mocked Edge run — 7/7 passed; `INTEGRATION_CHECK="Study Plan"` — 7/7 passed; final full mocked Edge run — 94/94 passed. Typecheck and lint passed.
  - `git diff --check` — passed.
- **Manual checks / screenshots:**
  - `.wrangler/plan-ux/plan-ux-baseline-desktop.png`
  - `.wrangler/plan-ux/plan-ux-changes-desktop.png`
  - `.wrangler/plan-ux/plan-ux-phone-390.png`
  - `.wrangler/plan-ux/plan-ux-dark.png`
  - `.wrangler/plan-ux/first-segment-crop.png`
  - `.wrangler/plan-ux/move-repro-chain-before.png`
  - `.wrangler/plan-ux/move-repro-chain-after-drag.png`
  - `.wrangler/plan-ux/move-repro-chain-after-dialog.png`
  - `.wrangler/plan-ux/move-repro-leaf-after.png`
  - `.wrangler/plan-ux/move-repro-picked-after.png`
  - `.wrangler/plan-ux/limit-desktop-limited.png`
  - `.wrangler/plan-ux/limit-desktop-skipped.png`
  - `.wrangler/plan-ux/limit-phone-390.png`
  - `.wrangler/plan-ux/limit-dark.png`
- **Defects found and fixes:** The first focused run exposed a controlled `<details>` toggle race that could rewrite the saved state as open; summary activation now deliberately updates React state and localStorage together. Early full runs exposed only intentional selector ambiguity/newline differences from the new descriptions and duplicated legend badge; selectors were narrowed without weakening behavioral assertions. Review then found that wide timeline segments hid the finish off-screen on desktop; labels are now compact, row headings sit above full-width aligned grids, desktop segments compress to remain visible, and a `ResizeObserver` exposes the scroll hint only when narrow layouts actually overflow. Final visual review found a subpixel overlap: the absolutely positioned marker ended at y=508.406 while the label began at y=507.812. Timeline cards now reserve a normal-flow marker grid row in every segment, keeping labels aligned and eliminating the 0.594px intersection. The final focused run, lint, and typecheck are green.
- **Review outcome:** PASS — SELF-REVIEW
- **Human reviewer / approval:** Pending

## 4. Changelog

- **Date:** 2026-12-04
- **Type:** Added / Changed / Tests / Docs
- **Added / Changed / Fixed / Removed:** Added the Plan Overview, credits meter, aligned baseline/simulation timeline, persistent guide, card-label legend, and what-if descriptions. Added pure adapters and focused unit/browser coverage. Removed the retired Study Plan Dependencies toggle/view/adapter/tests while preserving the dedicated Pathway page. Existing board colours, recent copy, engine output, drag/move/reset/stale flows, and scenario saving remain unchanged.
- **Affected routes / tables / consumers:** Front-end `/student/plan` only; no database tables or API consumers changed.
- **Breaking changes / migration steps:** None.
- **Verification summary:** Latest gate: 2 focused web-planning test files / 19 tests, typecheck, lint, 7 focused mocked semester-plan checks, 7 focused Study Plan checks, and 94 full mocked browser checks passed. Semester-limit desktop, skipped, phone, and dark evidence was recaptured.
- **Known limits / outstanding follow-up:** The overview explains the existing engine result and remains advice, not registration or official graduation confirmation. Timeline segments intentionally scroll inside their own region on phones. Guide preference is browser-local. No live account, API, Clerk, Neon, or real-student acceptance run was performed. PlanBoard and PlanningPage were last changed by P004 on 2026-12-04; coordinate before merge. Human review remains pending.
- **Final status:** READY_FOR_REVIEW
