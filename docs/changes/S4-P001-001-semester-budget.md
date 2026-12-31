# S4-P001-001 — UC28 Semester Fee and Budget Calculator

- Owner: P001, M1, Sprint 4
- Status: READY_FOR_REVIEW. Peer review pending.
- Requirements: SRS/SDD v2.9 FR-A13–16, NFR-D9, D10 and U11

## 1. Plan

Students currently have to price semester picks separately. Add /student/calculators to the shared student shell behind the existing profile gate. Use read-only curriculum, offerings and record data via the existing clients. Compare two independent subject lists using one user-entered MYR rate, fixed fees and budget. Show the cost per subject, credit totals, balance and difference. Reject duplicate subjects, missing or negative amounts and invalid credits. No registration, payment, policy defaults or official billing.

Edit apps/web/src/features/calculators, integrate through AppRoutes, StudentRoutes and StudentShell (shared, review with integration lead). Use existing dependencies and authenticated GETs only. Temporary inputs reset on exit. No API, schema, permission, or deployment changes.
Verify T28.1–3, including RM 1,000 vs RM 1,300, exact match and reset with Vitest and a mocked student browser session. Run typecheck, lint, build and the UI readability guard. Revert the feature commit to roll back the pair. Confirm institutional policies before using any example as an official value.

## 2. Implementation

Student > Calculators > Semester budget opens the estimate for option A. Pick curriculum subjects, copy saved offerings, enter a budget and rate per credit, and add any named fixed charges. Copy A once and edit B independently. Both lists use the same inputs. Each subject contributes its catalogue hours times the rate. Each named row is counted once in each option. Totals and balances use integer sen. A reset removes both lists and all charges.

BudgetCalculator.tsx renders the two options; budget.ts validates and prices them. CalculatorsPage.tsx, Inputs.tsx, calculators.css and the protected route/menu are shared with S4-P001-002. GET /api/profile/options supplies subjects, GET /api/semester-offerings supplies optional saved picks, and GET /api/academic-records supports the sibling simulator. Missing picks still allow manual selection. Only an authenticated student with a completed profile can access this view. No new storage or service dependencies.

## 3. Review

Verified six credits at RM 150 plus RM 100 = RM 1,000. Adding a two-credit subject to B gives RM 1,300. Checked shortfall, exact budget, reset, saved-pick loading, duplicate and invalid inputs. Runtime manual checks still needed with a real profile and programme fee schedule.

- npm run typecheck, npm run lint and npm run build:local passed.
- npm test — 2,406 passed, 67 skipped by the harness. Includes seven new calculator tests in calculators.test.ts.
- PLAYWRIGHT_CHANNEL=chrome node tools/integration/test-ui.mjs --installed — 115 checks passed with mock Clerk/API. tools/integration/test-ui.mjs exercises both calculators at 390 and 1440 px, including the shared readability guard, overflow, setup and navigation checks. The student calculator session made GET requests only.
- Self-review passed. Peer, live-account and supervisor acceptance pending. No production or database operations required.

## 4. Changelog

27 December 2026 | S4-P001-001 | P001 UC28 | Added, tests and docs | READY_FOR_REVIEW

Added the student calculators menu entry, gated page, semester pricing, comparison and reset. Integrated against main af8c52b. No migration, environment, registration or saved-grade changes. See verification and remaining decisions above.
