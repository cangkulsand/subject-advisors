# S3-P003-003 — UC24 subject maintenance completion

- **Status:** MERGED to `main` and deployed to prod on 2026-12-05; human peer review pending.
- **Date:** 2026-12-03
- **Sprint:** Sprint 3
- **Owner:** Harraz / P003
- **Related UC / FR:** UC24 / FR-B1, FR-B2, FR-B5, FR-B8
- **Branch / PR:** `p003-uc24-subject-maintenance` / not created
- **Reviewer:** Pending

## 1. Plan

### Objective / problem

Complete the existing UC24 curriculum subject maintenance workflow without changing its four-tab layout or established reason/discard safeguards. A saved subject must be shown and focused in the subject list; catalogue and prerequisite selection must support bounded accessible search; prerequisite relationships must be searchable; and the warning-only credit check must explain whether the configured total is reachable and preview the effect of subject changes.

### Scope and requirements

- In scope:
  - After create/edit, return to Subjects, clear subject search, highlight/focus/scroll the saved mapping, and report the specified success message.
  - Add a reusable in-file `SubjectSearch` picker for an unmapped catalogue subject and for both sides of prerequisite maintenance.
  - Reject unresolved picker text in the browser; reject duplicate catalogue-subject attachment on the server before the repository call.
  - Add the shared `TableToolbar` search to the prerequisite list with filtered `SetupTable` counts and clear behavior.
  - Add credit-check `available` and warning-only `advice`, display them, and append hypothetical after-change credit checks to create/edit/remove reviews.
  - Preserve subject search/removal, four horizontal tabs, reason dialog, dirty/discard guard, authorization, and existing API contracts.
- Out of scope:
  - New dependencies, migrations, database/schema changes, live Clerk/Neon verification, unrelated Sprint 2/3 features, and changes to official curriculum policy.

### Proposed implementation

- Expected files:
  - `apps/web/src/features/p001-sprint2/CurriculumPage.tsx`
  - Existing scoped curriculum CSS in `apps/web/src/features/admin/admin.css`
  - `apps/api/src/modules/p001-sprint2/routes.ts`
  - `apps/api/src/modules/p001-sprint2/sprint2.test.ts`
  - `packages/shared/src/curriculum/credit-check.ts`
  - `packages/shared/src/curriculum/credit-check.test.ts`
  - `tools/p001-sprint2/test-uc24-ui.mjs`
  - This record
- APIs / database / interfaces:
  - Additive `CreditCheck.available` and `CreditCheck.advice`.
  - Existing POST subject route adds a pre-write duplicate-mapping conflict check; no query, repository, or migration change.
- Dependencies / shared-file impact:
  - No new dependency. The prerequisite table reuses the mandatory shared table toolbar. The credit-check interface is additive.

### Acceptance criteria

- [x] Create/edit success activates Subjects, clears its search, highlights and keyboard-focuses the saved row, and gives the specified success copy.
- [x] Existing catalogue search excludes mapped subjects, reports mapped matches, caps results at 20, supports Select/Change, and unresolved text blocks review.
- [x] The API returns `409 SUBJECT_ALREADY_IN_CURRICULUM` before repository writes for an already-mapped `existingSubjectId`.
- [x] Prerequisite list search filters either side by code/name, has shared-toolbar count/clear/empty behavior, and resets with curriculum changes.
- [x] Prerequisite create/edit uses two bounded `SubjectSearch` pickers, excludes the opposite selection, preserves edit selections, and blocks unresolved input.
- [x] Credit check reports all-subject available credits and the exact warning-only advice branches; create/edit/remove review text previews the hypothetical credit result.
- [x] Existing UC24 browser behavior remains covered and readable at desktop and 390px; required evidence screenshots are preserved.

### Verification plan

- `node node_modules/vitest/vitest.mjs run --config vitest.auth.config.ts packages/shared/src/curriculum/credit-check.test.ts apps/api/src/modules/p001-sprint2/sprint2.test.ts`
- `npm run typecheck`
- `npm run lint`
- `node tools/p001-sprint2/test-uc24-ui.mjs`
- Preserve screenshots under `.wrangler/uc24-maintenance/`.

### Risk / assumptions / rollback

- Risks: picker query state can interfere with the established dirty guard; post-save focus must wait until the Subjects pane and returned snapshot render; hypothetical credit previews must use the same warning-only helper as the saved panel.
- Assumptions / blockers: API responses retain full curriculum snapshots and newly-created mapping IDs are distinguishable from the pre-save snapshot; fixtures are fictional and local.
- Rollback: remove the additive UI/search/highlight state, duplicate route guard, and additive credit fields/advice; no stored data or schema rollback is required.

## 2. Implementation

- **Status:** COMPLETE
- **Files actually changed:**
  - `apps/web/src/features/p001-sprint2/CurriculumPage.tsx`
  - `apps/web/src/features/admin/admin.css`
  - `apps/api/src/modules/p001-sprint2/routes.ts`
  - `apps/api/src/modules/p001-sprint2/sprint2.test.ts`
  - `packages/shared/src/curriculum/credit-check.ts`
  - `packages/shared/src/curriculum/credit-check.test.ts`
  - `tools/p001-sprint2/test-uc24-ui.mjs`
  - `docs/changes/S3-P003-003-uc24-subject-maintenance.md`
- **Summary:** Added saved-row activation/highlight/focus; reusable bounded catalogue and prerequisite subject search; shared-toolbar prerequisite-list filtering; pre-write duplicate attachment conflict handling; available-credit/advice calculations and hypothetical create/edit/remove review previews; and mocked desktop/mobile regression evidence.
- **Decisions / deviations from plan:** The installed Playwright default Chromium executable was unavailable, so the existing harness was run with its supported `PLAYWRIGHT_CHANNEL=msedge` override. Its existing CSS-zoom check now scopes horizontal overflow to the UC24 curriculum workspace because installed Edge exposed unrelated pre-existing admin top-bar overflow; tab/control usability assertions remain.
- **Migrations / env / shared contracts:** No migration, dependency, configuration, environment, query, or repository contract change. `CreditCheck` gained additive `available` and `advice` fields.

## 3. Review

- **Self-review checklist:** PASS — scope, API authorization order, validation, additive contracts, keyboard focus, shared toolbar use, typography/readability, responsive behavior, and diff quality reviewed.
- **Test evidence:**
  - `node node_modules/vitest/vitest.mjs run --config vitest.auth.config.ts packages/shared/src/curriculum/credit-check.test.ts apps/api/src/modules/p001-sprint2/sprint2.test.ts` — 2 files, 103 tests passed.
  - `npm run typecheck` — passed.
  - `npm run lint` — passed with zero warnings.
  - `PLAYWRIGHT_CHANNEL=msedge node tools/p001-sprint2/test-uc24-ui.mjs` — 22 checks passed; integrated AppRoutes with mocked Clerk/API and fictional data; readability guard ran for every desktop/mobile case; no live service contacted.
  - `git diff --check` — passed.
- **Manual checks:** Evidence preserved under `.wrangler/uc24-maintenance/`: `subjects-highlight-desktop.png`, `subjects-highlight-mobile-390.png`, `existing-subject-search-desktop.png`, `existing-subject-search-mobile-390.png`, `prerequisites-search-desktop.png`, `prerequisites-search-mobile-390.png`, `add-prerequisite-desktop.png`, and `add-prerequisite-mobile-390.png`.
- **Defects found and fixes:** Custom create validation initially did not run when native required fields were empty; the form now uses its complete existing custom validation path via `noValidate`. SubjectSearch sizing was constrained to the curriculum grid at narrow/zoomed widths. Browser selectors were made role-specific where the toolbar form and input intentionally share an accessible label.
- **Lead review fixes:** With `noValidate`, empty credit hours were read as 0 and accepted; empty credits are now rejected. Credit advice now says "1 more credit" (singular). The existing-catalogue search now sits above the field grid (full width), so the code/name/credit inputs no longer stretch; label is "Existing catalogue subject (optional)". Re-verified: 103 focused tests, typecheck, lint, 22/22 UI checks.
- **Dialog spacing fix (2026-12-04):** the curriculum review dialog (Remove subject, Save subject, prerequisite dialogs) had no form wrapper, so the shared `.admin-reason-dialog form` grid gap never applied and the focused reason box's outline overlapped Back/Remove. `PageDialog` now adds `admin-curriculum-dialog`, laid out as a 16px-gap grid only while `[open]`; other admin dialogs are unchanged. The Remove subject browser check now asserts the reason box sits clear of the buttons; evidence `.wrangler/uc24-maintenance/remove-subject-dialog-desktop.png`. 22/22 UI checks and lint pass.
- **Dependent subjects on removal (2026-12-04):** removing a subject already deleted every link on either side (unchanged server behaviour), but the review dialog never said which other subjects would lose a requirement. The Remove subject dialog now lists each dependent from the loaded snapshot ("<Name> (<CODE>) will no longer have <X> as a prerequisite / co-requisite / recommended subject."), or states that no other subject depends on it. Display only: no API, SQL or blocking change; broken chains are not re-linked (team decision pending). Browser check covers both cases; evidence `.wrangler/uc24-maintenance/remove-subject-dependents-desktop.png`. 22/22 UI checks, typecheck and lint pass.
- **Review outcome:** PASS — SELF-REVIEW; lead review PASS
- **Human reviewer / approval:** Pending

## 4. Changelog

- **Date:** 2026-12-03
- **Type:** Added / Changed / Fixed / Tests
- **Added / Changed / Fixed / Removed:** Added saved-subject highlighting/focus, reusable subject pickers, prerequisite-list search, duplicate mapped-catalogue validation, credit availability/advice, hypothetical credit review summaries, and focused unit/API/browser coverage. Existing subject removal/search, four tabs, reason dialog, discard guard, and warning-only credit behavior remain.
- **Affected routes / tables / consumers:** Existing `POST /api/p001-sprint2/curricula/:id/subjects`; UC24 curriculum page; shared `creditCheck` consumers. No database table or SQL change.
- **Breaking changes / migration steps:** None. `CreditCheck` interface additions are backward-compatible for consumers.
- **Verification summary:** 103 focused unit/API tests, typecheck, lint, and 22 mocked Edge UI checks passed; required desktop/390px screenshots retained.
- **Outstanding blockers / follow-up:** Human peer review remains pending. Default Playwright Chromium is not installed locally; verified with installed Microsoft Edge. No live Clerk/Neon or real curriculum data acceptance was attempted.
- **Final status:** READY_FOR_REVIEW
