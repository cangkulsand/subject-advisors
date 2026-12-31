# S4-P001-002 — UC29 CGPA Impact Simulator

- Owner: P001, M1, Sprint 4
- Status: READY_FOR_REVIEW. Peer review pending.
- Requirements: SRS/SDD v2.9 FR-A17–21, NFR-D9, D10 and U11

## 1. Plan

Student records show statuses and grades but the app has no reliable prior GPA denominator. Use the shared student calculator page and request current CGPA and GPA hours from the student. Show five grade outcomes for a course and a whole-semester scenario. Label the example scale, allow edits and require a policy and prior details for repeated subjects. Never infer GPA hours from earned credits or write predictions to actual results.

Edit apps/web/src/features/calculators, integrate through AppRoutes, StudentRoutes and StudentShell (shared, review with integration lead). Use existing dependencies and authenticated GETs only. Temporary inputs reset on exit. No API, schema, permission, or deployment changes.
Verify T29.1–4, including 3.20 over 60 hours, five grades, replacement vs both counted, incomplete grades and reset with Vitest and a mocked student browser session. Run typecheck, lint, build and the UI readability guard. Revert the feature commit to roll back the pair. Confirm institutional policies before using any example as an official value.

## 2. Implementation

Student > Calculators > CGPA impact takes the statement CGPA and GPA hours or a first-term flag. Optional cumulative quality points take precedence when consistent. Previous results from GET /api/academic-records flag repeat subjects. Unconfirmed retakes block affected projections. To replace a prior attempt the student must provide the GPA hours and quality points to deduct. The imported graduation-credit total cannot establish the GPA denominator.

CgpaSimulator.tsx uses cgpa.ts for both the single-subject table and the credit-weighted semester calculation. For each forecast add predicted points times credits to the adjusted previous points, then divide by the adjusted GPA hours plus the selected credits. The selected subject table holds every other prediction out. The semester view uses all predictions. Grade points default to an editable example (4/3/2/1/0). The starting totals, scale, scenarios and saved academic data remain separate. See S4-P001-001 for route and shared UI dependencies.

## 3. Review

Verified 3.20 and 60 hours with a new 3-credit subject projects 3.24 / 3.19 / 3.14 / 3.10 / 3.05. Replacement of a three-hour zero-point failure with A gives 3.40, counting both gives 3.24. Tested missing policy, grade edits, first semester and reset. Fixed the initial signed change display to round the B result to −0.01 and mark smaller changes only when they round to zero. Programme scale, rounding and retake treatment require institutional verification.

- npm run typecheck, npm run lint and npm run build:local passed.
- npm test — 2,406 passed, 67 skipped by the harness. Includes seven new calculator tests in calculators.test.ts.
- PLAYWRIGHT_CHANNEL=chrome node tools/integration/test-ui.mjs --installed — 115 checks passed with mock Clerk/API. tools/integration/test-ui.mjs exercises both calculators at 390 and 1440 px, including the shared readability guard, overflow, setup and navigation checks. The student calculator session made GET requests only.
- Self-review passed. Peer, live-account and supervisor acceptance pending. No production or database operations required.

## 4. Changelog

27 December 2026 | S4-P001-002 | P001 UC29 | Added, tests and docs | READY_FOR_REVIEW

Added grade comparisons and weighted semester scenarios, including configurable grade points and explicit retake handling. Integrated against main af8c52b. No migration, environment, registration or saved-grade changes. See verification and remaining decisions above.
