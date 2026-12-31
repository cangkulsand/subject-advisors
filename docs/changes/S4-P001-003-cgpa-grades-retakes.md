# S4-P001-003 — CGPA grades and repeat subject selection

Sprint 4 | P001 | UC29 | 2026-12-31 | READY_FOR_REVIEW
Baseline is the supplied December 31 main snapshot. Peer review pending.

## 1. Plan

Offer the requested editable 13-grade scale in the simulator, including equal A+ and A points.
Use the existing curriculum and academic records for subject selection. Exclude completed and failed
subjects from normal search and bulk addition. Allow deliberate Retake / Retarget selection even when
there are no new subjects. Keep the budget independent and require explicit prior GPA treatment.
Use withdrawal-only subjects as new and exclude exemption-only subjects as a simulation default.
Verify projections, history combinations, reset, saved offerings, keyboard and narrow screens with
unit tests, integration browser checks and the readability guard. Run typecheck, lint and local build.
Policy assumptions are illustrative. Revert the UC29 commit to roll back.

## 2. Implementation

- Updated cgpa.ts and CgpaSimulator.tsx with 13 editable grades from A+ to E, matching the proposed
  hundredths. The default A+ and A share 4.00. The grade picker, advanced settings and impact table
  all consume the same list. All other adjacent pairs must descend.
- New subjects and saved offerings use the same eligibility filter. Completed or failed history takes
  precedence over withdrawal and routes each subject once to Retake / Retarget. A withdrawal alone
  starts with no earlier GPA attempt. Exemption-only subjects are excluded. The student chooses
  how an earlier attempt affects their projection. The manual repeat option covers missing history.
- Inputs.tsx accepts an optional dialog action for the second picker. The existing budget picker
  uses the original catalogue. Only calculator fixtures and checks changed in tools/integration/test-ui.mjs.
  Existing read-only requests, role checks, record storage and simulator reset behavior are preserved.

## 3. Review

Self-review complete. Checked scope, diff, record statuses, editable scale validation, duplicate attempts,
keyboard entry, reset, empty lists, mobile layout, retry and saved offerings. The test harness uses mock
accounts and records. No migration, new dependency, persistent write or service contract change.
Peer review and live account acceptance pending.

- npm run typecheck, npm run lint, npm run build:local and git diff --check passed.
- All 9 calculator unit tests passed. A Redis mock failed during the first full run and passed in
  isolation. npm test -- --maxWorkers=2 passed with 2,427 tests passed and 67 skipped.
- All 6 P001 calculator integration checks passed in Chrome, including the readability guard,
  320/390/768/1440 px, saved offerings, history filtering, explicit retakes, and dark mode.
  The final run disabled GPU and background throttling after browser timing failures.
- The proposed scale is a simulation example. Programme grade and repeat policies require confirmation.

## 4. Changelog

2026-12-31 | S4-P001-003 | P001 | UC29 | Changed, Tests, Docs | READY_FOR_REVIEW

Added intermediate grade projections and explicit repeat selection to Student → Calculators → CGPA impact.
Filtering uses the student's available records and curriculum. Estimates clear on exit.
